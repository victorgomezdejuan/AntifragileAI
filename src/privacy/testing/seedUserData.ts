// Datos de usuario de ejemplo para los tests de `delete-all-data`. Solo tests: nunca se importa
// desde código de la app (usa `src/db/testing/`).
import type { SqlDatabase } from '@/db';
import { committedDecision, FIXED_NOW, repositories } from '@/db/testing/fixtures';
import { confirmFacts, createDraft, emptyAnswers, loadDraft, type OptionFactsAnswers } from '@/intake';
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
 * Un Dilema con Hechos confirmados (queda `evaluated` desde `evaluation-screen`) y un Dilema `committed` con Decisión, Supuesto y Revisión a
 * Ciegas (filas en las tablas selladas: el borrado no puede hacerse fila a fila).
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

  const repos = repositories(db, clock);
  const { decision } = await committedDecision(repos);
  await repos.assumptions.create({ decisionId: decision.id, position: 0, text: 'Mi pareja apoya', weight: 'key' });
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
