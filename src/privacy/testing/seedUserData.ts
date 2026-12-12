// Datos de usuario de ejemplo para los tests de `delete-all-data`. Solo tests: nunca se importa
// desde código de la app (usa `src/db/testing/`).
import { createCheckinRepository, createExplanationRepository, type SqlDatabase } from '@/db';
import { committedDecision, FIXED_NOW, repositories } from '@/db/testing/fixtures';
import { ENGINE_VERSION } from '@/engine';
import { confirmFacts, createDraft, emptyAnswers, loadDraft, loadEvaluation, type OptionFactsAnswers } from '@/intake';
import { createFixedClock } from '@/lib/clock';

/** Texto sembrado: ningún error ni log del borrado debe contenerlo. */
export const SEEDED_SECRET = 'CONTENIDO-PRIVADO ¿Acepto la oferta de Lisboa?';

const fullAnswers = (): OptionFactsAnswers => ({
  ...emptyAnswers(),
  reversibility: 'no',
  ruinRisk: false,
  lMaxBoundedness: 'unbounded',
  upsideShape: 'bounded',
  addsComplexity: false,
  reliesOnUntestedNovelty: false,
  affectsOthers: false,
  reliesOnAdviceWithoutSkin: false,
});

/**
 * Un Dilema con Hechos confirmados (queda `evaluated` desde `evaluation-screen`) con su explicación LLM
 * en caché (`evaluation_explanation`, `llm-explanations`) y un Dilema `committed` con Decisión, Supuesto (con
 * un cambio de estado de Check-in en `assumption_change` y su fila en `checkin`) y Revisión a Ciegas (filas en las tablas selladas: el borrado no puede hacerse fila a fila).
 */
export async function seedUserData(db: SqlDatabase): Promise<void> {
  const clock = createFixedClock(FIXED_NOW);
  const draftId = await createDraft(db, clock, {
    text: SEEDED_SECRET,
    archetype: null,
    options: ['Mudarme a Lisboa'],
    language: 'es',
    statusQuoLabel: 'No actuar / mantener la situación actual',
  });
  const draft = (await loadDraft(db, draftId))!;
  await confirmFacts(db, clock, draftId, {
    [draft.options[0].id]: fullAnswers(),
    [draft.statusQuo!.id]: fullAnswers(),
  });

  const evaluated = await loadEvaluation(db, draftId);
  const explanations = createExplanationRepository(db, clock);
  await explanations.markRequested(draftId, evaluated!.dilemma.factsConfirmedAt!, 'es', ENGINE_VERSION);
  await explanations.markReady(
    draftId,
    evaluated!.dilemma.factsConfirmedAt!,
    JSON.stringify({ items: [], explanations: [{ id: 'warning:o1', text: SEEDED_SECRET }] }),
  );

  const repos = repositories(db, clock);
  const { decision } = await committedDecision(repos);
  const assumption = await repos.assumptions.create({
    decisionId: decision.id,
    position: 0,
    text: 'Mi pareja apoya',
    weight: 'key',
  });
  // Historial de un Check-in (`assumption-checkin`): el borrado también debe vaciar `assumption_change`.
  await repos.assumptions.changeState({
    assumptionId: assumption.id,
    decisionId: decision.id,
    from: 'intact',
    to: 'weakened',
    source: 'checkin',
    changedAt: FIXED_NOW.getTime() + 14 * 86_400_000,
  });
  // Registro del Check-in (`checkin-reminders`, tabla `checkin`): el borrado también debe vaciarlo.
  await createCheckinRepository(db, clock).insert({
    decisionId: decision.id,
    completedAt: FIXED_NOW.getTime() + 14 * 86_400_000,
    changedCount: 1,
  });
  await repos.reviews.create({ decisionId: decision.id, scheduledFor: FIXED_NOW.getTime() + 30 * 86_400_000 });
}

/** Tablas de usuario (sin las internas de SQLite) que tienen alguna fila. */
export async function nonEmptyTables(db: SqlDatabase): Promise<string[]> {
  const tables = await db.getAll<{ name: string }>(
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name",
  );
  const result: string[] = [];
  for (const { name } of tables) {
    const row = await db.getFirst<{ n: number }>(`SELECT COUNT(*) AS n FROM "${name}"`);
    if ((row?.n ?? 0) > 0) result.push(name);
  }
  return result;
}
