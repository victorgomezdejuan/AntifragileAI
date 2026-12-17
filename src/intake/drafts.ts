/**
 * Draft service (no React): creates, edits, loads and lists Dilemmas in `draft` status with their
 * Options. Content is only written to `antifragile.db`; it is never logged or included in
 * errors.
 */
import { createDilemmaRepository, createOptionRepository, withTransaction } from '@/db';
import type { DilemmaRecord, Language, OptionRecord, SqlDatabase } from '@/db';
import type { Clock } from '@/lib/clock';

import { isArchetype } from './archetypes';
import { DraftNotEditableError, DraftValidationError, type DraftValidationCode } from './errors';

/** Draft limits (source of truth for the UI and the service). Lengths after `trim`. */
export const DRAFT_LIMITS = {
  textMax: 2000,
  optionMax: 200,
  userOptionsMax: 5,
} as const;

/** Already-saved user Option (keeps its id and its Facts on save). */
export interface ExistingOptionInput {
  id: number;
  description: string;
}

/** One user Option of the input: text = new Option; `{ id, description }` = saved Option. */
export type DraftOptionInput = string | ExistingOptionInput;

export interface DraftInput {
  text: string;
  archetype: string | null;
  /** User Options in order; empty ones are dropped on normalization (clearing a row removes it). */
  options: readonly DraftOptionInput[];
}

export interface NormalizedDraftInput {
  text: string;
  archetype: string | null;
  options: DraftOptionInput[];
}

export interface NewDraftInput extends DraftInput {
  language: Language;
  /** Status quo text in the Dilemma's language (stored as data). */
  statusQuoLabel: string;
}

export interface LoadedDraft {
  dilemma: DilemmaRecord;
  statusQuo: OptionRecord | null;
  /** User Options by `position`. */
  options: OptionRecord[];
}

export interface DraftSummary {
  id: number;
  text: string;
  archetype: string | null;
  userOptionCount: number;
  updatedAt: number;
  /** The Draft's Facts are confirmed (and it has not been edited since). */
  factsConfirmed: boolean;
}

type OptionRepository = ReturnType<typeof createOptionRepository>;

// Reads do not use the clock; the repositories require one in their constructor.
const READ_ONLY_CLOCK: Clock = { now: () => new Date(0) };

export const optionDescription = (option: DraftOptionInput): string =>
  typeof option === 'string' ? option : option.description;

/** Trims text and Options (keeping the id of saved ones) and drops empty Options. */
export function normalizeDraftInput(input: DraftInput): NormalizedDraftInput {
  return {
    text: input.text.trim(),
    archetype: input.archetype,
    options: input.options
      .map((option) =>
        typeof option === 'string' ? option.trim() : { id: option.id, description: option.description.trim() },
      )
      .filter((option) => optionDescription(option).length > 0),
  };
}

const comparable = (value: string) => value.trim().toLowerCase();

/** Validates a Draft (normalizing first). Returns the first error code or `null`. Pure. */
export function validateDraftInput(input: DraftInput, statusQuoLabel: string): DraftValidationCode | null {
  const normalized = normalizeDraftInput(input);
  const { text, archetype } = normalized;
  const options = normalized.options.map(optionDescription);
  if (archetype !== null && !isArchetype(archetype)) return 'invalid_archetype';
  if (text.length === 0) return 'text_required';
  if (text.length > DRAFT_LIMITS.textMax) return 'text_too_long';
  if (options.length > DRAFT_LIMITS.userOptionsMax) return 'too_many_options';
  if (options.some((option) => option.length > DRAFT_LIMITS.optionMax)) return 'option_too_long';
  const seen = new Set<string>([comparable(statusQuoLabel)]);
  for (const option of options) {
    const key = comparable(option);
    if (seen.has(key)) return 'duplicate_option';
    seen.add(key);
  }
  return null;
}

function assertValid(input: DraftInput, statusQuoLabel: string): NormalizedDraftInput {
  const code = validateDraftInput(input, statusQuoLabel);
  if (code) throw new DraftValidationError(code);
  return normalizeDraftInput(input);
}

/**
 * Creates a Draft: `draft` Dilemma + status quo Option (`position 0`, visible) + user Options
 * (`position 1..n`), in one transaction. Returns the Dilemma id.
 */
export async function createDraft(db: SqlDatabase, clock: Clock, input: NewDraftInput): Promise<number> {
  const draft = assertValid(input, input.statusQuoLabel);
  const dilemmas = createDilemmaRepository(db, clock);
  const optionsRepo = createOptionRepository(db, clock);
  return withTransaction(db, async () => {
    const dilemma = await dilemmas.create({
      text: draft.text,
      archetype: draft.archetype,
      language: input.language,
      status: 'draft',
    });
    await optionsRepo.create({
      dilemmaId: dilemma.id,
      position: 0,
      description: input.statusQuoLabel,
      isStatusQuo: true,
      hidden: false,
    });
    for (const [index, option] of draft.options.entries()) {
      await optionsRepo.create({
        dilemmaId: dilemma.id,
        position: index + 1,
        description: optionDescription(option),
        isStatusQuo: false,
      });
    }
    return dilemma.id;
  });
}

/**
 * Saves an existing Draft, in one transaction: updates text, archetype and `updated_at` (only if
 * still `draft`) and clears the Facts confirmation; then updates **in place** the user Options it
 * keeps (same id and Facts; new description and position), deletes the removed ones (their Facts
 * cascade) and inserts the new ones. The status quo keeps its id (Q8).
 * Throws `DraftNotEditableError` if it does not exist or is not `draft`, and `DraftValidationError`
 * if the input is invalid (including `unknown_option`: an id that is not a user Option of this
 * Dilemma, or a repeated one); in both cases it writes nothing.
 */
export async function saveDraft(db: SqlDatabase, clock: Clock, id: number, input: DraftInput): Promise<void> {
  const current = await loadDraft(db, id);
  if (!current) throw new DraftNotEditableError(id);
  const { draft, keptIds } = validateAgainst(current, input);
  const dilemmas = createDilemmaRepository(db, clock);
  const optionsRepo = createOptionRepository(db, clock);
  await withTransaction(db, async () => {
    const updated = await dilemmas.updateDraftContent(id, { text: draft.text, archetype: draft.archetype });
    if (!updated) throw new DraftNotEditableError(id);
    await writeUserOptions(optionsRepo, id, draft, keptIds);
  });
}

/**
 * Edits an Evaluated Dilemma (`evaluated-dilemma-edit`, D1/D3), in one transaction: first returns it
 * to `draft` with the new text and archetype and clears `facts_confirmed_at` (guarded
 * `returnEvaluatedToDraft`, only if still `evaluated`); then writes the user Options exactly like
 * `saveDraft` (kept ones in place with their Facts, removed ones deleted with their Facts, new ones
 * inserted). It never re-evaluates: the Facts must be confirmed again with `confirmFacts`.
 * Throws `DraftNotEditableError` if it does not exist or is not `evaluated` (ROLLBACK, nothing
 * written) and `DraftValidationError` if the input is invalid (nothing written).
 */
export async function editEvaluatedDilemma(db: SqlDatabase, clock: Clock, id: number, input: DraftInput): Promise<void> {
  const current = await loadEditableDilemma(db, id);
  if (!current || current.dilemma.status !== 'evaluated') throw new DraftNotEditableError(id);
  const { draft, keptIds } = validateAgainst(current, input);
  const dilemmas = createDilemmaRepository(db, clock);
  const optionsRepo = createOptionRepository(db, clock);
  await withTransaction(db, async () => {
    const updated = await dilemmas.returnEvaluatedToDraft(id, { text: draft.text, archetype: draft.archetype });
    if (!updated) throw new DraftNotEditableError(id);
    await writeUserOptions(optionsRepo, id, draft, keptIds);
  });
}

/** Validates the input against the stored status quo and the Dilemma's own user Option ids. */
function validateAgainst(current: LoadedDraft, input: DraftInput): { draft: NormalizedDraftInput; keptIds: number[] } {
  const draft = assertValid(input, current.statusQuo?.description ?? '');
  const ownIds = new Set(current.options.map((option) => option.id));
  const keptIds: number[] = [];
  for (const option of draft.options) {
    if (typeof option === 'string') continue;
    if (!ownIds.has(option.id) || keptIds.includes(option.id)) {
      throw new DraftValidationError('unknown_option');
    }
    keptIds.push(option.id);
  }
  return { draft, keptIds };
}

/**
 * User Option writes inside the caller's transaction: deletes the removed Options (their Facts
 * cascade), updates the kept ones **in place** (same id and Facts; new description and position)
 * and inserts the new ones. The status quo is never touched (Q8).
 */
async function writeUserOptions(
  optionsRepo: OptionRepository,
  id: number,
  draft: NormalizedDraftInput,
  keptIds: readonly number[],
): Promise<void> {
  await optionsRepo.deleteUserOptionsExcept(id, keptIds);
  // Temporary negative positions to avoid clashing with `UNIQUE (dilemma_id, position)` when reordering.
  const kept = draft.options
    .map((option, index) => ({ option, position: index + 1 }))
    .filter((entry): entry is { option: ExistingOptionInput; position: number } => typeof entry.option !== 'string');
  for (const [i, { option }] of kept.entries()) {
    await optionsRepo.updateUserOption(option.id, { description: option.description, position: -(i + 1) });
  }
  for (const { option, position } of kept) {
    await optionsRepo.updateUserOption(option.id, { description: option.description, position });
  }
  for (const [index, option] of draft.options.entries()) {
    if (typeof option !== 'string') continue;
    await optionsRepo.create({ dilemmaId: id, position: index + 1, description: option, isStatusQuo: false });
  }
}

/** Loads a Draft with its status quo and its user Options; `null` if it does not exist or is not `draft`. */
export async function loadDraft(db: SqlDatabase, id: number): Promise<LoadedDraft | null> {
  const dilemma = await createDilemmaRepository(db, READ_ONLY_CLOCK).getById(id);
  if (!dilemma || dilemma.status !== 'draft') return null;
  const all = await createOptionRepository(db, READ_ONLY_CLOCK).listByDilemma(id);
  return {
    dilemma,
    statusQuo: all.find((option) => option.isStatusQuo) ?? null,
    options: all.filter((option) => !option.isStatusQuo),
  };
}

/**
 * Loads a Dilemma the editor may change (`evaluated-dilemma-edit`, D4): `draft` or `evaluated`, with
 * its status quo and user Options; `null` otherwise. `loadDraft` stays `draft`-only.
 */
export async function loadEditableDilemma(db: SqlDatabase, id: number): Promise<LoadedDraft | null> {
  const dilemma = await createDilemmaRepository(db, READ_ONLY_CLOCK).getById(id);
  if (!dilemma || (dilemma.status !== 'draft' && dilemma.status !== 'evaluated')) return null;
  const all = await createOptionRepository(db, READ_ONLY_CLOCK).listByDilemma(id);
  return {
    dilemma,
    statusQuo: all.find((option) => option.isStatusQuo) ?? null,
    options: all.filter((option) => !option.isStatusQuo),
  };
}

/** Drafts from most recently modified to oldest, with their user Option count. */
export async function listDrafts(db: SqlDatabase): Promise<DraftSummary[]> {
  const optionsRepo = createOptionRepository(db, READ_ONLY_CLOCK);
  const drafts = await createDilemmaRepository(db, READ_ONLY_CLOCK).listByStatus('draft');
  return Promise.all(
    drafts.map(async (dilemma) => ({
      id: dilemma.id,
      text: dilemma.text,
      archetype: dilemma.archetype,
      userOptionCount: (await optionsRepo.listByDilemma(dilemma.id)).filter((option) => !option.isStatusQuo).length,
      updatedAt: dilemma.updatedAt,
      factsConfirmed: dilemma.factsConfirmedAt !== null,
    })),
  );
}
