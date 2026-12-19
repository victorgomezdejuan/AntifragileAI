// Sample user data (Spanish-language Dilemmas) for the `delete-all-data` tests. Tests only: never
// imported from app code (it uses `src/db/testing/`).
import { createCheckinRepository, createExplanationRepository, createLlmCrisisFlagRepository, type SqlDatabase } from '@/db';
import { committedDecision, FIXED_NOW, repositories } from '@/db/testing/fixtures';
import { ENGINE_VERSION } from '@/engine';
import { confirmFacts, createDraft, emptyAnswers, loadDraft, loadEvaluation, type OptionFactsAnswers } from '@/intake';
import { createFixedClock } from '@/lib/clock';

/** Seeded text: no error or log from the deletion may contain it. */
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
  locksIn: false,
});

/**
 * A Dilemma with confirmed Facts (left `evaluated` since `evaluation-screen`) with its LLM explanation
 * cached (`evaluation_explanation`, `llm-explanations`) and an LLM crisis flag for a previous version of its
 * content (`llm_crisis_flag`, `persist-llm-crisis-flag`; it does not block the current content), and a `committed` Dilemma with a Decision, an Assumption (with
 * a Check-in state change in `assumption_change` and its row in `checkin`) and a Blind Review (rows in the sealed tables: the deletion cannot be done row by row).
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

  // A fingerprint that does not match the current content: a row to delete without blocking the Dilemma.
  await createLlmCrisisFlagRepository(db).flag(draftId, 'seededfingerprint');

  const repos = repositories(db, clock);
  const { decision } = await committedDecision(repos);
  const assumption = await repos.assumptions.create({
    decisionId: decision.id,
    position: 0,
    text: 'Mi pareja apoya',
    weight: 'key',
  });
  // History of a Check-in (`assumption-checkin`): the deletion must also empty `assumption_change`.
  await repos.assumptions.changeState({
    assumptionId: assumption.id,
    decisionId: decision.id,
    from: 'intact',
    to: 'weakened',
    source: 'checkin',
    changedAt: FIXED_NOW.getTime() + 14 * 86_400_000,
  });
  // Check-in log row (`checkin-reminders`, table `checkin`): the deletion must also empty it.
  await createCheckinRepository(db, clock).insert({
    decisionId: decision.id,
    completedAt: FIXED_NOW.getTime() + 14 * 86_400_000,
    changedCount: 1,
  });
  await repos.reviews.create({ decisionId: decision.id, scheduledFor: FIXED_NOW.getTime() + 30 * 86_400_000 });
}

/** User tables (excluding SQLite's internal ones) that have any row. */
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
