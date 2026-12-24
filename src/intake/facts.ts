/**
 * Extracted Facts service (no React): the manual per-Option Facts form, its validation, the
 * confirmation and the read for the Heuristic Engine. Works offline: it only reads and writes
 * `antifragile.db`. Content (L_max and Upside texts) is never logged or included in errors.
 *
 * "I don't know" is an explicit answer (`'unknown'`) that reaches the Engine as `null`; an
 * unanswered question (`undefined`) blocks confirmation. Conditional questions (D5 of the spec)
 * are only asked when they can change the Engine output; when they do not apply they are stored as `null`.
 */
import {
  createDilemmaRepository,
  createLlmCrisisFlagRepository,
  createOptionFactsRepository,
  createOptionRepository,
  withTransaction,
  type DilemmaRecord,
  type NewOptionFacts,
  type OptionFactsRecord,
  type OptionRecord,
  type SqlDatabase,
} from '@/db';
import {
  BOUNDEDNESS_VALUES,
  LEVEL_VALUES,
  REVERSIBILITY_VALUES,
  RUIN_DOMAIN_VALUES,
  UPSIDE_MAGNITUDE_VALUES,
  UPSIDE_SHAPE_VALUES,
  evaluate,
  type Boundedness,
  type DilemmaFacts,
  type Level,
  type OptionFacts,
  type Reversibility,
  type RuinDomain,
  type UpsideMagnitude,
  type UpsideShape,
} from '@/engine';
import type { Clock } from '@/lib/clock';
import { crisisFingerprint, CrisisSignalError, hasCrisisSignal } from '@/safety';

import { DraftNotEditableError, FactsValidationError, type FactsValidationCode } from './errors';

/** Form limits (source of truth for the UI and the service). Lengths after `trim`. */
export const FACTS_LIMITS = {
  textMax: 200,
} as const;

/** Explicit "I don't know" answer: reaches the Engine as `null`. */
export const UNKNOWN = 'unknown' as const;
export type FactAnswer<T> = T | typeof UNKNOWN;

/** Answers for one Option. An `undefined` field = unanswered question. */
export interface OptionFactsAnswers {
  reversibility?: FactAnswer<Reversibility>;
  reversalCost?: FactAnswer<Level>;
  ruinRisk?: FactAnswer<boolean>;
  /** Optional; only stored if `ruinRisk === true`. */
  ruinDomains: RuinDomain[];
  /** Optional free text (user content; the Engine does not read it). */
  lMaxText: string;
  lMaxBoundedness?: FactAnswer<Boundedness>;
  lMaxMagnitude?: FactAnswer<Level>;
  harmAccelerates?: FactAnswer<boolean>;
  /** Optional free text (user content; the Engine does not read it). */
  upsideText: string;
  upsideShape?: FactAnswer<UpsideShape>;
  upsideMagnitude?: FactAnswer<UpsideMagnitude>;
  gainsFromVariability?: FactAnswer<boolean>;
  addsComplexity?: FactAnswer<boolean>;
  subtractiveAlternativeExists?: FactAnswer<boolean>;
  reliesOnUntestedNovelty?: FactAnswer<boolean>;
  longStandingAlternativeExists?: FactAnswer<boolean>;
  affectsOthers?: FactAnswer<boolean>;
  reliesOnAdviceWithoutSkin?: FactAnswer<boolean>;
  locksIn?: FactAnswer<boolean>;
  opensOptions?: FactAnswer<boolean>;
}

/** Single-choice questions read by the Engine, in order R1 → R7. */
export const FACT_FIELDS = [
  'reversibility',
  'reversalCost',
  'ruinRisk',
  'lMaxBoundedness',
  'lMaxMagnitude',
  'harmAccelerates',
  'upsideShape',
  'upsideMagnitude',
  'gainsFromVariability',
  'addsComplexity',
  'subtractiveAlternativeExists',
  'reliesOnUntestedNovelty',
  'longStandingAlternativeExists',
  'affectsOthers',
  'reliesOnAdviceWithoutSkin',
  'locksIn',
  'opensOptions',
] as const;

export type FactField = (typeof FACT_FIELDS)[number];

const BOOLEAN_VALUES = [true, false] as const;

/** Declarable values of each question (without "I don't know", which is always added). */
export const FACT_FIELD_VALUES: {
  readonly [K in FactField]: readonly Exclude<NonNullable<OptionFactsAnswers[K]>, typeof UNKNOWN>[];
} = {
  reversibility: REVERSIBILITY_VALUES,
  reversalCost: LEVEL_VALUES,
  ruinRisk: BOOLEAN_VALUES,
  lMaxBoundedness: BOUNDEDNESS_VALUES,
  lMaxMagnitude: LEVEL_VALUES,
  harmAccelerates: BOOLEAN_VALUES,
  upsideShape: UPSIDE_SHAPE_VALUES,
  upsideMagnitude: UPSIDE_MAGNITUDE_VALUES,
  gainsFromVariability: BOOLEAN_VALUES,
  addsComplexity: BOOLEAN_VALUES,
  subtractiveAlternativeExists: BOOLEAN_VALUES,
  reliesOnUntestedNovelty: BOOLEAN_VALUES,
  longStandingAlternativeExists: BOOLEAN_VALUES,
  affectsOthers: BOOLEAN_VALUES,
  reliesOnAdviceWithoutSkin: BOOLEAN_VALUES,
  locksIn: BOOLEAN_VALUES,
  opensOptions: BOOLEAN_VALUES,
};

/** Empty answers for one Option (every question unanswered). */
export const emptyAnswers = (): OptionFactsAnswers => ({ ruinDomains: [], lMaxText: '', upsideText: '' });

/**
 * Questions that apply to a set of answers (D5), in order. Conditional ones only appear when they
 * can change the Engine output. Pure.
 */
export function applicableFields(answers: OptionFactsAnswers): FactField[] {
  return FACT_FIELDS.filter((field) => {
    switch (field) {
      case 'reversalCost':
        // R1: with `no` the cost does not apply; with "I don't know" it is already a Ventana by doubt.
        return answers.reversibility === 'yes' || answers.reversibility === 'partial';
      case 'lMaxMagnitude':
        // R3: a `low` magnitude rules out Barbell even if the boundedness is unknown.
        return answers.lMaxBoundedness === 'bounded' || answers.lMaxBoundedness === UNKNOWN;
      case 'harmAccelerates':
        // R2 fragility test (0.8.0): only read with no Ruin and a bounded L_max.
        return answers.ruinRisk === false && answers.lMaxBoundedness === 'bounded';
      case 'upsideMagnitude':
        // R2 (U >> L): only read with no Ruin, bounded L_max, harm not accelerating, bounded Upside
        // and a small or unknown L_max magnitude (with medium/large it stays linear whatever the answer).
        return (
          answers.ruinRisk === false &&
          answers.lMaxBoundedness === 'bounded' &&
          answers.harmAccelerates === false &&
          answers.upsideShape === 'bounded' &&
          (answers.lMaxMagnitude === 'low' || answers.lMaxMagnitude === UNKNOWN)
        );
      case 'gainsFromVariability':
        // R2 (0.8.0): only read when the Upside step can still give convex (a convex candidate or
        // an Upside that is open by doubt); after a linear-firm Upside step it is not read.
        return (
          answers.ruinRisk === false &&
          answers.lMaxBoundedness === 'bounded' &&
          answers.harmAccelerates === false &&
          (answers.upsideShape === 'open' ||
            answers.upsideShape === UNKNOWN ||
            (answers.upsideShape === 'bounded' &&
              (answers.lMaxMagnitude === 'low' || answers.lMaxMagnitude === UNKNOWN) &&
              (answers.upsideMagnitude === 'much_larger' || answers.upsideMagnitude === UNKNOWN)))
        );
      case 'subtractiveAlternativeExists':
        // R4: `addsComplexity = false` already rules out the Signal.
        return answers.addsComplexity === true || answers.addsComplexity === UNKNOWN;
      case 'longStandingAlternativeExists':
        // R5: same.
        return answers.reliesOnUntestedNovelty === true || answers.reliesOnUntestedNovelty === UNKNOWN;
      case 'opensOptions':
        // R7 (0.9.0): `locksIn = false` is already an open posture whatever the answer.
        return answers.locksIn === true || answers.locksIn === UNKNOWN;
      default:
        return true;
    }
  });
}

/** Ruin domains (optional, informative) are only asked for when there is Ruin risk. */
export const showsRuinDomains = (answers: OptionFactsAnswers): boolean => answers.ruinRisk === true;

/** Applicable unanswered questions, in order. Pure. */
export function missingAnswers(answers: OptionFactsAnswers): FactField[] {
  return applicableFields(answers).filter((field) => answers[field] === undefined);
}

export type AnswersByOptionId = Readonly<Record<number, OptionFactsAnswers>>;

interface OptionRef {
  readonly id: number;
  readonly isStatusQuo: boolean;
}

const isValidAnswer = (field: FactField, value: unknown): boolean =>
  value === undefined ||
  value === UNKNOWN ||
  (FACT_FIELD_VALUES[field] as readonly unknown[]).includes(value);

/** Options with answers. The status quo is optional (`guided-dilemma-flow`): no entry = not compared. */
const answeredOptions = <T extends OptionRef>(options: readonly T[], answers: AnswersByOptionId): T[] =>
  options.filter((option) => !option.isStatusQuo || answers[option.id] !== undefined);

const sameIds = (options: readonly OptionRef[], answers: AnswersByOptionId): boolean => {
  const keys = Object.keys(answers).map(Number).sort((a, b) => a - b);
  const ids = answeredOptions(options, answers).map((option) => option.id).sort((a, b) => a - b);
  return keys.length === ids.length && keys.every((key, i) => key === ids[i]);
};

/**
 * Validates the answers of every user Option of the Dilemma and, only if it has an entry, of the
 * status quo. Returns the first error (with the affected Option, if any) or `null`. Pure.
 */
export function validateFactsInput(
  options: readonly OptionRef[],
  answersByOptionId: AnswersByOptionId,
): { code: FactsValidationCode; optionId?: number } | null {
  if (!options.some((option) => !option.isStatusQuo)) return { code: 'options_required' };
  if (!sameIds(options, answersByOptionId)) return { code: 'option_mismatch' };
  const answered = answeredOptions(options, answersByOptionId);
  for (const option of answered) {
    const answers = answersByOptionId[option.id];
    const validAnswers =
      FACT_FIELDS.every((field) => isValidAnswer(field, answers[field])) &&
      Array.isArray(answers.ruinDomains) &&
      answers.ruinDomains.every((domain) => (RUIN_DOMAIN_VALUES as readonly string[]).includes(domain)) &&
      typeof answers.lMaxText === 'string' &&
      typeof answers.upsideText === 'string';
    if (!validAnswers) return { code: 'invalid_answer', optionId: option.id };
    if (answers.lMaxText.trim().length > FACTS_LIMITS.textMax || answers.upsideText.trim().length > FACTS_LIMITS.textMax) {
      return { code: 'text_too_long', optionId: option.id };
    }
  }
  for (const option of answered) {
    if (missingAnswers(answersByOptionId[option.id]).length > 0) {
      return { code: 'answer_required', optionId: option.id };
    }
  }
  return null;
}

// "I don't know" and non-applicable questions are stored as NULL.
const toStored = <T>(answers: OptionFactsAnswers, applicable: readonly FactField[], field: FactField): T | null => {
  const value = answers[field];
  return applicable.includes(field) && value !== undefined && value !== UNKNOWN ? (value as T) : null;
};

/** Complete answers -> `option_facts` row (`null` = "I don't know" or not applicable). */
function toNewOptionFacts(optionId: number, answers: OptionFactsAnswers): NewOptionFacts {
  const applicable = applicableFields(answers);
  return {
    optionId,
    reversibility: toStored(answers, applicable, 'reversibility'),
    reversalCost: toStored(answers, applicable, 'reversalCost'),
    ruinRisk: toStored(answers, applicable, 'ruinRisk'),
    ruinDomains: showsRuinDomains(answers) ? [...new Set(answers.ruinDomains)] : [],
    lMaxText: answers.lMaxText.trim(),
    lMaxBoundedness: toStored(answers, applicable, 'lMaxBoundedness'),
    lMaxMagnitude: toStored(answers, applicable, 'lMaxMagnitude'),
    harmAccelerates: toStored(answers, applicable, 'harmAccelerates'),
    upsideText: answers.upsideText.trim(),
    upsideShape: toStored(answers, applicable, 'upsideShape'),
    upsideMagnitude: toStored(answers, applicable, 'upsideMagnitude'),
    gainsFromVariability: toStored(answers, applicable, 'gainsFromVariability'),
    addsComplexity: toStored(answers, applicable, 'addsComplexity'),
    subtractiveAlternativeExists: toStored(answers, applicable, 'subtractiveAlternativeExists'),
    reliesOnUntestedNovelty: toStored(answers, applicable, 'reliesOnUntestedNovelty'),
    longStandingAlternativeExists: toStored(answers, applicable, 'longStandingAlternativeExists'),
    affectsOthers: toStored(answers, applicable, 'affectsOthers'),
    reliesOnAdviceWithoutSkin: toStored(answers, applicable, 'reliesOnAdviceWithoutSkin'),
    locksIn: toStored(answers, applicable, 'locksIn'),
    opensOptions: toStored(answers, applicable, 'opensOptions'),
  };
}

const RECORD_FIELD: { readonly [K in FactField]: keyof OptionFactsRecord } = {
  reversibility: 'reversibility',
  reversalCost: 'reversalCost',
  ruinRisk: 'ruinRisk',
  lMaxBoundedness: 'lMaxBoundedness',
  lMaxMagnitude: 'lMaxMagnitude',
  harmAccelerates: 'harmAccelerates',
  upsideShape: 'upsideShape',
  upsideMagnitude: 'upsideMagnitude',
  gainsFromVariability: 'gainsFromVariability',
  addsComplexity: 'addsComplexity',
  subtractiveAlternativeExists: 'subtractiveAlternativeExists',
  reliesOnUntestedNovelty: 'reliesOnUntestedNovelty',
  longStandingAlternativeExists: 'longStandingAlternativeExists',
  affectsOthers: 'affectsOthers',
  reliesOnAdviceWithoutSkin: 'reliesOnAdviceWithoutSkin',
  locksIn: 'locksIn',
  opensOptions: 'opensOptions',
};

const isRuinDomain = (value: string): value is RuinDomain => (RUIN_DOMAIN_VALUES as readonly string[]).includes(value);

/** Stored row -> form answers: `NULL` in an applicable question = "I don't know". */
export function answersFromRecord(record: OptionFactsRecord): OptionFactsAnswers {
  const all: OptionFactsAnswers = {
    ruinDomains: record.ruinDomains.filter(isRuinDomain),
    lMaxText: record.lMaxText,
    upsideText: record.upsideText,
  };
  const writable = all as unknown as Record<FactField, unknown>;
  for (const field of FACT_FIELDS) {
    const value = record[RECORD_FIELD[field]];
    writable[field] = value === null ? UNKNOWN : value;
  }
  // Conditional questions depend only on earlier ones (`upsideMagnitude` also on `lMaxMagnitude`
  // and `harmAccelerates`; `gainsFromVariability` on all of those): non-applicable ones are
  // removed. A `NULL` `upside_magnitude` from before v7, or a `NULL` `harm_accelerates` /
  // `gains_from_variability` from before v8, reads as "I don't know" when it applies; with
  // `harmAccelerates` "I don't know", the questions that depend on it are hidden and removed.
  // `NULL` `locks_in` / `opens_options` from before v9 read as "I don't know" (both apply).
  const applicable = applicableFields(all);
  for (const field of FACT_FIELDS) {
    if (!applicable.includes(field)) delete writable[field];
  }
  return all;
}

export interface FactsFormOption {
  option: OptionRecord;
  answers: OptionFactsAnswers;
  /** It has stored Facts (for the status quo: the user chose to compare it). */
  stored: boolean;
}

export interface FactsForm {
  dilemma: DilemmaRecord;
  /** User Options by `position`, with the status quo last. */
  options: FactsFormOption[];
  /** `facts_confirmed_at`; `null` if the Facts are not confirmed. */
  confirmedAt: number | null;
}

// Reads do not use the clock; the repositories require one in their constructor.
const READ_ONLY_CLOCK: Clock = { now: () => new Date(0) };

const formOrder = (options: readonly OptionRecord[]): OptionRecord[] => [
  ...options.filter((option) => !option.isStatusQuo),
  ...options.filter((option) => option.isStatusQuo),
];

/** Statuses in which Facts can be (re)confirmed: Draft or Evaluated ("Correct Facts"). */
const FACTS_EDITABLE_STATUSES: readonly DilemmaRecord['status'][] = ['draft', 'evaluated'];

/**
 * Loads the Facts form of a `draft` or `evaluated` Dilemma: its Options with the stored answers
 * (empty if never confirmed). `null` if it does not exist or is `committed`/`discarded`.
 */
export async function loadFactsForm(db: SqlDatabase, dilemmaId: number): Promise<FactsForm | null> {
  const dilemma = await createDilemmaRepository(db, READ_ONLY_CLOCK).getById(dilemmaId);
  if (!dilemma || !FACTS_EDITABLE_STATUSES.includes(dilemma.status)) return null;
  const options = formOrder(await createOptionRepository(db, READ_ONLY_CLOCK).listByDilemma(dilemmaId));
  const records = await createOptionFactsRepository(db, READ_ONLY_CLOCK).listByDilemma(dilemmaId);
  return {
    dilemma,
    options: options.map((option) => {
      const record = records.find((r) => r.optionId === option.id);
      return { option, answers: record ? answersFromRecord(record) : emptyAnswers(), stored: record !== undefined };
    }),
    confirmedAt: dilemma.factsConfirmedAt,
  };
}

/**
 * A Dilemma's content for crisis detection and its fingerprint (`crisis-signal-interruption`): its
 * text and the descriptions of all its Options, in form order.
 */
export const dilemmaContentTexts = (form: FactsForm): string[] => [
  form.dilemma.text,
  ...form.options.map(({ option }) => option.description),
];

/**
 * `true` if the LLM flagged this Dilemma's **current** content (`persist-llm-crisis-flag`, D4): reads
 * the persisted `llm_crisis_flag` (v6) with the fingerprint of `dilemmaContentTexts(form)`, so the
 * content order is the same at the write point (`requestPrefill`) and every read point
 * (`confirmFacts`, `requestPrefill` before the gateway, both commit paths). Survives app restarts.
 */
export async function isLlmCrisisFlagged(db: SqlDatabase, form: FactsForm): Promise<boolean> {
  return createLlmCrisisFlagRepository(db).isFlagged(form.dilemma.id, crisisFingerprint(dilemmaContentTexts(form)));
}

/** `option_facts` row (stored or about to be stored) -> one Option's Facts for the Engine. */
const toOptionFacts = (option: OptionRecord, record: NewOptionFacts): OptionFacts => ({
  optionId: option.id,
  isStatusQuo: option.isStatusQuo,
  reversibility: record.reversibility,
  reversalCost: record.reversalCost,
  ruinRisk: record.ruinRisk,
  ruinDomains: record.ruinDomains.filter(isRuinDomain),
  lMax: { text: record.lMaxText, boundedness: record.lMaxBoundedness, magnitude: record.lMaxMagnitude },
  upside: { text: record.upsideText, shape: record.upsideShape, magnitude: record.upsideMagnitude },
  harmAccelerates: record.harmAccelerates,
  gainsFromVariability: record.gainsFromVariability,
  affectsOthers: record.affectsOthers,
  reliesOnAdviceWithoutSkin: record.reliesOnAdviceWithoutSkin,
  reliesOnUntestedNovelty: record.reliesOnUntestedNovelty,
  longStandingAlternativeExists: record.longStandingAlternativeExists,
  addsComplexity: record.addsComplexity,
  subtractiveAlternativeExists: record.subtractiveAlternativeExists,
  locksIn: record.locksIn,
  opensOptions: record.opensOptions,
});

/**
 * Confirms the Facts and evaluates the Dilemma (D1 of `evaluation-screen`): validates the answers and
 * runs the Heuristic Engine (`evaluate`, pure) **before** writing; then, in a single transaction,
 * moves the Dilemma to `evaluated` (`markEvaluated`, only from `draft`/`evaluated`) and stores one
 * complete row per answered Option. A status quo without answers is not compared: it is left out of
 * the Engine input and any earlier row of it is deleted. The Evaluation is not persisted: it is
 * recomputed when shown.
 * Throws `DraftNotEditableError` if it does not exist or is `committed`/`discarded`,
 * `FactsValidationError` if the answers are invalid or do not match the current Options,
 * `CrisisSignalError` if the text, the Options or the free texts contain a crisis signal (or the LLM
 * flagged this same content, persisted across restarts) and `EngineInputError` if the Engine rejects the Facts;
 * in every case it writes nothing.
 */
export async function confirmFacts(
  db: SqlDatabase,
  clock: Clock,
  dilemmaId: number,
  answersByOptionId: AnswersByOptionId,
): Promise<void> {
  const form = await loadFactsForm(db, dilemmaId);
  if (!form) throw new DraftNotEditableError(dilemmaId);
  const refs = form.options.map(({ option }) => option);
  const invalid = validateFactsInput(refs, answersByOptionId);
  if (invalid) throw new FactsValidationError(invalid.code, invalid.optionId);
  // Crisis gate (`crisis-signal-interruption` D1c, `persist-llm-crisis-flag` D4): before the Engine
  // and before opening the transaction.
  const content = dilemmaContentTexts(form);
  const answered = answeredOptions(refs, answersByOptionId);
  const freeTexts = answered.flatMap((option) => [
    answersByOptionId[option.id].lMaxText,
    answersByOptionId[option.id].upsideText,
  ]);
  if (hasCrisisSignal([...content, ...freeTexts])) throw new CrisisSignalError('local');
  if (await isLlmCrisisFlagged(db, form)) throw new CrisisSignalError('llm');
  // The Engine runs on exactly what is about to be stored; if it throws, nothing is written.
  evaluate({
    options: answered.map((option) =>
      toOptionFacts(option, toNewOptionFacts(option.id, answersByOptionId[option.id])),
    ),
    candidateAssumptions: [],
    confirmedByUser: true,
  });

  const dilemmas = createDilemmaRepository(db, clock);
  const optionsRepo = createOptionRepository(db, clock);
  const factsRepo = createOptionFactsRepository(db, clock);
  await withTransaction(db, async () => {
    // The status is checked in the UPDATE itself before touching `option_facts` (D10).
    const marked = await dilemmas.markEvaluated(dilemmaId);
    if (!marked) throw new DraftNotEditableError(dilemmaId);
    // The Options may have changed between the load and the transaction.
    const current = await optionsRepo.listByDilemma(dilemmaId);
    if (!sameIds(current, answersByOptionId)) throw new FactsValidationError('option_mismatch');
    for (const option of current) {
      const answers = answersByOptionId[option.id];
      if (answers) await factsRepo.upsert(toNewOptionFacts(option.id, answers));
      else await factsRepo.deleteByOption(option.id);
    }
  });
}

/**
 * A Dilemma's confirmed Extracted Facts, ready for the Engine (read by `evaluation.ts`): "I don't
 * know" and non-applicable answers arrive as `null`, `confirmedByUser: true`, with no candidate
 * Assumptions. The status quo is left out if it has no row (the user chose not to compare it).
 * `null` if it does not exist, if the Facts are not confirmed or if some user Option has no row
 * (inconsistent state: the user is asked to confirm again).
 */
export async function loadConfirmedFacts(db: SqlDatabase, dilemmaId: number): Promise<DilemmaFacts | null> {
  const dilemma = await createDilemmaRepository(db, READ_ONLY_CLOCK).getById(dilemmaId);
  if (!dilemma || dilemma.factsConfirmedAt === null) return null;
  const options = formOrder(await createOptionRepository(db, READ_ONLY_CLOCK).listByDilemma(dilemmaId));
  const records = await createOptionFactsRepository(db, READ_ONLY_CLOCK).listByDilemma(dilemmaId);
  const facts: OptionFacts[] = [];
  for (const option of options) {
    const record = records.find((r) => r.optionId === option.id);
    if (!record) {
      if (option.isStatusQuo) continue;
      return null;
    }
    facts.push(toOptionFacts(option, record));
  }
  return { options: facts, candidateAssumptions: [], confirmedByUser: true };
}
