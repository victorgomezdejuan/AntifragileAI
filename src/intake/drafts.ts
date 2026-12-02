/**
 * Servicio de Borradores (sin React): crea, edita, carga y lista Dilemas en estado `draft` con sus
 * Opciones. El contenido solo se escribe en `antifragile.db`; nunca se registra ni se incluye en
 * errores.
 */
import { createDilemmaRepository, createOptionRepository, withTransaction } from '@/db';
import type { DilemmaRecord, Language, OptionRecord, SqlDatabase } from '@/db';
import type { Clock } from '@/lib/clock';

import { isArchetype } from './archetypes';
import { DraftNotEditableError, DraftValidationError, type DraftValidationCode } from './errors';

/** Límites de un Borrador (fuente de verdad para la UI y el servicio). Longitudes tras `trim`. */
export const DRAFT_LIMITS = {
  textMax: 2000,
  optionMax: 200,
  userOptionsMax: 5,
} as const;

/** Opción propia ya guardada (conserva su id y sus Hechos al guardar). */
export interface ExistingOptionInput {
  id: number;
  description: string;
}

/** Una Opción propia de la entrada: texto = Opción nueva; `{ id, description }` = Opción guardada. */
export type DraftOptionInput = string | ExistingOptionInput;

export interface DraftInput {
  text: string;
  archetype: string | null;
  /** Opciones propias en orden; las vacías se descartan al normalizar (vaciar una fila la quita). */
  options: readonly DraftOptionInput[];
}

export interface NormalizedDraftInput {
  text: string;
  archetype: string | null;
  options: DraftOptionInput[];
}

export interface NewDraftInput extends DraftInput {
  language: Language;
  /** Texto del statu quo en el idioma del Dilema (se guarda como dato). */
  statusQuoLabel: string;
}

export interface LoadedDraft {
  dilemma: DilemmaRecord;
  statusQuo: OptionRecord | null;
  /** Opciones propias por `position`. */
  options: OptionRecord[];
}

export interface DraftSummary {
  id: number;
  text: string;
  archetype: string | null;
  userOptionCount: number;
  updatedAt: number;
  /** Los Hechos del Borrador están confirmados (y no se ha editado después). */
  factsConfirmed: boolean;
}

// Las lecturas no usan el reloj; los repositorios lo piden en su constructor.
const READ_ONLY_CLOCK: Clock = { now: () => new Date(0) };

export const optionDescription = (option: DraftOptionInput): string =>
  typeof option === 'string' ? option : option.description;

/** Recorta texto y Opciones (conservando el id de las guardadas) y descarta las Opciones vacías. */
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

/** Valida un Borrador (normaliza antes). Devuelve el primer código de error o `null`. Pura. */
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
 * Crea un Borrador: Dilema `draft` + Opción de statu quo (`position 0`, visible) + Opciones propias
 * (`position 1..n`), en una transacción. Devuelve el id del Dilema.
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
 * Guarda un Borrador existente, en una transacción: actualiza texto, arquetipo y `updated_at` (solo
 * si sigue en `draft`) y anula la confirmación de los Hechos; después actualiza **en sitio** las
 * Opciones propias que conserva (mismo id y Hechos; descripción y posición nuevas), borra las
 * quitadas (sus Hechos caen en cascada) e inserta las nuevas. El statu quo conserva su id (Q8).
 * Lanza `DraftNotEditableError` si no existe o no está en `draft`, y `DraftValidationError` si la
 * entrada no es válida (incluido `unknown_option`: un id que no es una Opción propia de este
 * Dilema, o repetido); en ambos casos no escribe nada.
 */
export async function saveDraft(db: SqlDatabase, clock: Clock, id: number, input: DraftInput): Promise<void> {
  const current = await loadDraft(db, id);
  if (!current) throw new DraftNotEditableError(id);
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
  const dilemmas = createDilemmaRepository(db, clock);
  const optionsRepo = createOptionRepository(db, clock);
  await withTransaction(db, async () => {
    const updated = await dilemmas.updateDraftContent(id, { text: draft.text, archetype: draft.archetype });
    if (!updated) throw new DraftNotEditableError(id);
    await optionsRepo.deleteUserOptionsExcept(id, keptIds);
    // Posiciones temporales negativas para no chocar con `UNIQUE (dilemma_id, position)` al reordenar.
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
  });
}

/** Carga un Borrador con su statu quo y sus Opciones propias; `null` si no existe o no es `draft`. */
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

/** Borradores del modificado más recientemente al más antiguo, con su número de Opciones propias. */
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
