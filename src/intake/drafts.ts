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

export interface DraftInput {
  text: string;
  archetype: string | null;
  /** Opciones propias en orden; las vacías se descartan al normalizar. */
  options: readonly string[];
}

export interface NormalizedDraftInput {
  text: string;
  archetype: string | null;
  options: string[];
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
}

// Las lecturas no usan el reloj; los repositorios lo piden en su constructor.
const READ_ONLY_CLOCK: Clock = { now: () => new Date(0) };

/** Recorta texto y Opciones y descarta las Opciones vacías. */
export function normalizeDraftInput(input: DraftInput): NormalizedDraftInput {
  return {
    text: input.text.trim(),
    archetype: input.archetype,
    options: input.options.map((option) => option.trim()).filter((option) => option.length > 0),
  };
}

const comparable = (value: string) => value.trim().toLowerCase();

/** Valida un Borrador (normaliza antes). Devuelve el primer código de error o `null`. Pura. */
export function validateDraftInput(input: DraftInput, statusQuoLabel: string): DraftValidationCode | null {
  const { text, archetype, options } = normalizeDraftInput(input);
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
    for (const [index, description] of draft.options.entries()) {
      await optionsRepo.create({ dilemmaId: dilemma.id, position: index + 1, description, isStatusQuo: false });
    }
    return dilemma.id;
  });
}

/**
 * Guarda un Borrador existente: actualiza texto, arquetipo y `updated_at` (solo si sigue en `draft`)
 * y reemplaza las Opciones propias (ids nuevos); el statu quo conserva su id.
 * Lanza `DraftNotEditableError` si no existe o no está en `draft`, y `DraftValidationError` si la
 * entrada no es válida; en ambos casos no escribe nada.
 */
export async function saveDraft(db: SqlDatabase, clock: Clock, id: number, input: DraftInput): Promise<void> {
  const current = await loadDraft(db, id);
  if (!current) throw new DraftNotEditableError(id);
  const draft = assertValid(input, current.statusQuo?.description ?? '');
  const dilemmas = createDilemmaRepository(db, clock);
  const optionsRepo = createOptionRepository(db, clock);
  await withTransaction(db, async () => {
    const updated = await dilemmas.updateDraftContent(id, { text: draft.text, archetype: draft.archetype });
    if (!updated) throw new DraftNotEditableError(id);
    await optionsRepo.deleteUserOptionsByDilemma(id);
    for (const [index, description] of draft.options.entries()) {
      await optionsRepo.create({ dilemmaId: id, position: index + 1, description, isStatusQuo: false });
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
    })),
  );
}
