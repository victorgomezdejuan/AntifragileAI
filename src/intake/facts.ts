/**
 * Servicio de Hechos Extraídos (sin React): el formulario manual de Hechos por Opción, su
 * validación, la confirmación y la lectura para el Motor Heurístico. Funciona sin conexión: solo
 * lee y escribe `antifragile.db`. El contenido (textos de L_max y Upside) nunca se registra ni va
 * en errores.
 *
 * "No lo sé" es una respuesta explícita (`'unknown'`) que llega al Motor como `null`; una pregunta
 * sin responder (`undefined`) bloquea la confirmación. Las preguntas condicionales (D5 de la spec)
 * solo se piden cuando pueden cambiar la salida del Motor; si no aplican se guardan como `null`.
 */
import {
  createDilemmaRepository,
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
  UPSIDE_SHAPE_VALUES,
  evaluate,
  type Boundedness,
  type HechosExtraidos,
  type Level,
  type OptionFacts,
  type Reversibility,
  type RuinDomain,
  type UpsideShape,
} from '@/engine';
import type { Clock } from '@/lib/clock';
import { crisisFingerprint, CrisisSignalError, hasCrisisSignal, isLlmCrisisFlagged } from '@/safety';

import { DraftNotEditableError, FactsValidationError, type FactsValidationCode } from './errors';

/** Límites del formulario (fuente de verdad para la UI y el servicio). Longitudes tras `trim`. */
export const FACTS_LIMITS = {
  textMax: 200,
} as const;

/** Respuesta explícita "No lo sé": llega al Motor como `null`. */
export const UNKNOWN = 'unknown' as const;
export type FactAnswer<T> = T | typeof UNKNOWN;

/** Respuestas de una Opción. Un campo `undefined` = pregunta sin responder. */
export interface OptionFactsAnswers {
  reversibility?: FactAnswer<Reversibility>;
  reversalCost?: FactAnswer<Level>;
  ruinRisk?: FactAnswer<boolean>;
  /** Opcional; solo se guarda si `ruinRisk === true`. */
  ruinDomains: RuinDomain[];
  /** Texto libre opcional (contenido del usuario; el Motor no lo lee). */
  lMaxText: string;
  lMaxBoundedness?: FactAnswer<Boundedness>;
  lMaxMagnitude?: FactAnswer<Level>;
  /** Texto libre opcional (contenido del usuario; el Motor no lo lee). */
  upsideText: string;
  upsideShape?: FactAnswer<UpsideShape>;
  addsComplexity?: FactAnswer<boolean>;
  subtractiveAlternativeExists?: FactAnswer<boolean>;
  reliesOnUntestedNovelty?: FactAnswer<boolean>;
  longStandingAlternativeExists?: FactAnswer<boolean>;
  affectsOthers?: FactAnswer<boolean>;
  reliesOnAdviceWithoutSkin?: FactAnswer<boolean>;
}

/** Preguntas de opción única que lee el Motor, en orden R1 → R6. */
export const FACT_FIELDS = [
  'reversibility',
  'reversalCost',
  'ruinRisk',
  'lMaxBoundedness',
  'lMaxMagnitude',
  'upsideShape',
  'addsComplexity',
  'subtractiveAlternativeExists',
  'reliesOnUntestedNovelty',
  'longStandingAlternativeExists',
  'affectsOthers',
  'reliesOnAdviceWithoutSkin',
] as const;

export type FactField = (typeof FACT_FIELDS)[number];

const BOOLEAN_VALUES = [true, false] as const;

/** Valores declarables de cada pregunta (sin "No lo sé", que se añade siempre). */
export const FACT_FIELD_VALUES: {
  readonly [K in FactField]: readonly Exclude<NonNullable<OptionFactsAnswers[K]>, typeof UNKNOWN>[];
} = {
  reversibility: REVERSIBILITY_VALUES,
  reversalCost: LEVEL_VALUES,
  ruinRisk: BOOLEAN_VALUES,
  lMaxBoundedness: BOUNDEDNESS_VALUES,
  lMaxMagnitude: LEVEL_VALUES,
  upsideShape: UPSIDE_SHAPE_VALUES,
  addsComplexity: BOOLEAN_VALUES,
  subtractiveAlternativeExists: BOOLEAN_VALUES,
  reliesOnUntestedNovelty: BOOLEAN_VALUES,
  longStandingAlternativeExists: BOOLEAN_VALUES,
  affectsOthers: BOOLEAN_VALUES,
  reliesOnAdviceWithoutSkin: BOOLEAN_VALUES,
};

/** Respuestas vacías de una Opción (todas las preguntas sin responder). */
export const emptyAnswers = (): OptionFactsAnswers => ({ ruinDomains: [], lMaxText: '', upsideText: '' });

/**
 * Preguntas que aplican a unas respuestas (D5), en orden. Las condicionales solo aparecen cuando
 * pueden cambiar la salida del Motor. Pura.
 */
export function applicableFields(answers: OptionFactsAnswers): FactField[] {
  return FACT_FIELDS.filter((field) => {
    switch (field) {
      case 'reversalCost':
        // R1: con `no` el coste no aplica; con "No lo sé" ya es Ventana por duda.
        return answers.reversibility === 'yes' || answers.reversibility === 'partial';
      case 'lMaxMagnitude':
        // R3: una magnitud `low` excluye Barbell aunque la acotación sea desconocida.
        return answers.lMaxBoundedness === 'bounded' || answers.lMaxBoundedness === UNKNOWN;
      case 'subtractiveAlternativeExists':
        // R4: `addsComplexity = false` ya excluye la Señal.
        return answers.addsComplexity === true || answers.addsComplexity === UNKNOWN;
      case 'longStandingAlternativeExists':
        // R5: igual.
        return answers.reliesOnUntestedNovelty === true || answers.reliesOnUntestedNovelty === UNKNOWN;
      default:
        return true;
    }
  });
}

/** Los ámbitos de Ruina (opcionales, informativos) solo se piden si hay riesgo de Ruina. */
export const showsRuinDomains = (answers: OptionFactsAnswers): boolean => answers.ruinRisk === true;

/** Preguntas aplicables sin responder, en orden. Pura. */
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

const sameIds = (options: readonly OptionRef[], answers: AnswersByOptionId): boolean => {
  const keys = Object.keys(answers).map(Number).sort((a, b) => a - b);
  const ids = options.map((option) => option.id).sort((a, b) => a - b);
  return keys.length === ids.length && keys.every((key, i) => key === ids[i]);
};

/**
 * Valida las respuestas de todas las Opciones del Dilema. Devuelve el primer error (con la Opción
 * afectada si aplica) o `null`. Pura.
 */
export function validateFactsInput(
  options: readonly OptionRef[],
  answersByOptionId: AnswersByOptionId,
): { code: FactsValidationCode; optionId?: number } | null {
  if (!options.some((option) => !option.isStatusQuo)) return { code: 'options_required' };
  if (!sameIds(options, answersByOptionId)) return { code: 'option_mismatch' };
  for (const option of options) {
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
  for (const option of options) {
    if (missingAnswers(answersByOptionId[option.id]).length > 0) {
      return { code: 'answer_required', optionId: option.id };
    }
  }
  return null;
}

// "No lo sé" y las preguntas que no aplican se guardan como NULL.
const toStored = <T>(answers: OptionFactsAnswers, applicable: readonly FactField[], field: FactField): T | null => {
  const value = answers[field];
  return applicable.includes(field) && value !== undefined && value !== UNKNOWN ? (value as T) : null;
};

/** Respuestas completas -> fila de `option_facts` (`null` = "No lo sé" o no aplica). */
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
    upsideText: answers.upsideText.trim(),
    upsideShape: toStored(answers, applicable, 'upsideShape'),
    addsComplexity: toStored(answers, applicable, 'addsComplexity'),
    subtractiveAlternativeExists: toStored(answers, applicable, 'subtractiveAlternativeExists'),
    reliesOnUntestedNovelty: toStored(answers, applicable, 'reliesOnUntestedNovelty'),
    longStandingAlternativeExists: toStored(answers, applicable, 'longStandingAlternativeExists'),
    affectsOthers: toStored(answers, applicable, 'affectsOthers'),
    reliesOnAdviceWithoutSkin: toStored(answers, applicable, 'reliesOnAdviceWithoutSkin'),
  };
}

const RECORD_FIELD: { readonly [K in FactField]: keyof OptionFactsRecord } = {
  reversibility: 'reversibility',
  reversalCost: 'reversalCost',
  ruinRisk: 'ruinRisk',
  lMaxBoundedness: 'lMaxBoundedness',
  lMaxMagnitude: 'lMaxMagnitude',
  upsideShape: 'upsideShape',
  addsComplexity: 'addsComplexity',
  subtractiveAlternativeExists: 'subtractiveAlternativeExists',
  reliesOnUntestedNovelty: 'reliesOnUntestedNovelty',
  longStandingAlternativeExists: 'longStandingAlternativeExists',
  affectsOthers: 'affectsOthers',
  reliesOnAdviceWithoutSkin: 'reliesOnAdviceWithoutSkin',
};

const isRuinDomain = (value: string): value is RuinDomain => (RUIN_DOMAIN_VALUES as readonly string[]).includes(value);

/** Fila guardada -> respuestas del formulario: `NULL` en una pregunta aplicable = "No lo sé". */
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
  // Las condicionales dependen solo de preguntas siempre visibles: se quitan las que no aplican.
  const applicable = applicableFields(all);
  for (const field of FACT_FIELDS) {
    if (!applicable.includes(field)) delete writable[field];
  }
  return all;
}

export interface FactsFormOption {
  option: OptionRecord;
  answers: OptionFactsAnswers;
}

export interface FactsForm {
  dilemma: DilemmaRecord;
  /** Opciones propias por `position` y el statu quo al final. */
  options: FactsFormOption[];
  /** `facts_confirmed_at`; `null` si los Hechos no están confirmados. */
  confirmedAt: number | null;
}

// Las lecturas no usan el reloj; los repositorios lo piden en su constructor.
const READ_ONLY_CLOCK: Clock = { now: () => new Date(0) };

const formOrder = (options: readonly OptionRecord[]): OptionRecord[] => [
  ...options.filter((option) => !option.isStatusQuo),
  ...options.filter((option) => option.isStatusQuo),
];

/** Estados en los que se pueden (re)confirmar los Hechos: Borrador o Evaluado ("Corregir Hechos"). */
const FACTS_EDITABLE_STATUSES: readonly DilemmaRecord['status'][] = ['draft', 'evaluated'];

/**
 * Carga el formulario de Hechos de un Dilema `draft` o `evaluated`: sus Opciones con las respuestas
 * guardadas (vacías si nunca se confirmaron). `null` si no existe o está `committed`/`discarded`.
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
      return { option, answers: record ? answersFromRecord(record) : emptyAnswers() };
    }),
    confirmedAt: dilemma.factsConfirmedAt,
  };
}

/**
 * Contenido de un Dilema para la detección de crisis y su huella (`crisis-signal-interruption`): su
 * texto y las descripciones de todas sus Opciones, en el orden del formulario.
 */
export const dilemmaContentTexts = (form: FactsForm): string[] => [
  form.dilemma.text,
  ...form.options.map(({ option }) => option.description),
];

/** Fila (guardada o por guardar) de `option_facts` -> Hechos de una Opción para el Motor. */
const toOptionFacts = (option: OptionRecord, record: NewOptionFacts): OptionFacts => ({
  optionId: option.id,
  isStatusQuo: option.isStatusQuo,
  reversibility: record.reversibility,
  reversalCost: record.reversalCost,
  ruinRisk: record.ruinRisk,
  ruinDomains: record.ruinDomains.filter(isRuinDomain),
  lMax: { text: record.lMaxText, boundedness: record.lMaxBoundedness, magnitude: record.lMaxMagnitude },
  upside: { text: record.upsideText, shape: record.upsideShape },
  affectsOthers: record.affectsOthers,
  reliesOnAdviceWithoutSkin: record.reliesOnAdviceWithoutSkin,
  reliesOnUntestedNovelty: record.reliesOnUntestedNovelty,
  longStandingAlternativeExists: record.longStandingAlternativeExists,
  addsComplexity: record.addsComplexity,
  subtractiveAlternativeExists: record.subtractiveAlternativeExists,
});

/**
 * Confirma los Hechos y evalúa el Dilema (D1 de `evaluation-screen`): valida las respuestas y
 * ejecuta el Motor Heurístico (`evaluate`, puro) **antes** de escribir; después, en una única
 * transacción, pasa el Dilema a `evaluated` (`markEvaluated`, solo desde `draft`/`evaluated`) y
 * guarda una fila completa por Opción. La Evaluación no se persiste: se recalcula al mostrarla.
 * Lanza `DraftNotEditableError` si no existe o está `committed`/`discarded`, `FactsValidationError`
 * si las respuestas no son válidas o no corresponden a las Opciones actuales, `CrisisSignalError` si
 * el texto, las Opciones o los textos libres tienen una Señal de crisis (o el LLM señaló este mismo
 * contenido en la sesión) y `EngineInputError` si el Motor rechaza los Hechos; en todos los casos no
 * escribe nada.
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
  // Gate de crisis (`crisis-signal-interruption`, D1c/D4): antes del Motor y de abrir la transacción.
  const content = dilemmaContentTexts(form);
  const freeTexts = form.options.flatMap(({ option }) => [
    answersByOptionId[option.id].lMaxText,
    answersByOptionId[option.id].upsideText,
  ]);
  if (hasCrisisSignal([...content, ...freeTexts])) throw new CrisisSignalError('local');
  if (isLlmCrisisFlagged(dilemmaId, crisisFingerprint(content))) throw new CrisisSignalError('llm');
  // El Motor se ejecuta sobre exactamente lo que se va a guardar; si lanza, no se escribe nada.
  evaluate({
    options: form.options.map(({ option }) =>
      toOptionFacts(option, toNewOptionFacts(option.id, answersByOptionId[option.id])),
    ),
    candidateAssumptions: [],
    confirmedByUser: true,
  });

  const dilemmas = createDilemmaRepository(db, clock);
  const optionsRepo = createOptionRepository(db, clock);
  const factsRepo = createOptionFactsRepository(db, clock);
  await withTransaction(db, async () => {
    // El estado se comprueba en el propio UPDATE antes de tocar `option_facts` (D10).
    const marked = await dilemmas.markEvaluated(dilemmaId);
    if (!marked) throw new DraftNotEditableError(dilemmaId);
    // Las Opciones pueden haber cambiado entre la carga y la transacción.
    const current = await optionsRepo.listByDilemma(dilemmaId);
    if (!sameIds(current, answersByOptionId)) throw new FactsValidationError('option_mismatch');
    for (const option of current) {
      await factsRepo.upsert(toNewOptionFacts(option.id, answersByOptionId[option.id]));
    }
  });
}

/**
 * Hechos Extraídos confirmados de un Dilema, listos para el Motor (los lee `evaluation.ts`): "No lo
 * sé" y lo que no aplica llegan como `null`, `confirmedByUser: true`, sin Supuestos candidatos. `null` si no existe, si los Hechos no están confirmados o si alguna
 * Opción no tiene fila (estado incoherente: se pide confirmar de nuevo).
 */
export async function loadConfirmedFacts(db: SqlDatabase, dilemmaId: number): Promise<HechosExtraidos | null> {
  const dilemma = await createDilemmaRepository(db, READ_ONLY_CLOCK).getById(dilemmaId);
  if (!dilemma || dilemma.factsConfirmedAt === null) return null;
  const options = formOrder(await createOptionRepository(db, READ_ONLY_CLOCK).listByDilemma(dilemmaId));
  const records = await createOptionFactsRepository(db, READ_ONLY_CLOCK).listByDilemma(dilemmaId);
  const facts: OptionFacts[] = [];
  for (const option of options) {
    const record = records.find((r) => r.optionId === option.id);
    if (!record) return null;
    facts.push(toOptionFacts(option, record));
  }
  return { options: facts, candidateAssumptions: [], confirmedByUser: true };
}
