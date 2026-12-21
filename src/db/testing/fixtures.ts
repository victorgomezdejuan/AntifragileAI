// Test data shared by the tests in `src/db/__tests__/` (not a test itself).
import { createFixedClock, type FixedClock } from '@/lib/clock';

import { createAssumptionRepository } from '../assumptionRepository';
import { createBlindReviewRepository } from '../blindReviewRepository';
import { createDecisionRepository } from '../decisionRepository';
import { createDilemmaRepository } from '../dilemmaRepository';
import { runMigrations } from '../migrations';
import { createOptionRepository } from '../optionRepository';
import { createProcessReflectionRepository } from '../processReflectionRepository';
import type { NewDecision } from '../records';
import type { SqlDatabase } from '../types';
import { createNodeSqliteDatabase } from './nodeSqliteDatabase';

export const FIXED_NOW = new Date('2026-11-20T10:00:00.000Z');

export function repositories(db: SqlDatabase, clock: FixedClock) {
  return {
    dilemmas: createDilemmaRepository(db, clock),
    options: createOptionRepository(db, clock),
    decisions: createDecisionRepository(db, clock),
    assumptions: createAssumptionRepository(db, clock),
    reviews: createBlindReviewRepository(db, clock),
    reflections: createProcessReflectionRepository(db, clock),
  };
}

/** In-memory database migrated to the latest version, with a fixed clock. */
export async function migratedDatabase() {
  const db = await createNodeSqliteDatabase();
  await runMigrations(db);
  const clock = createFixedClock(FIXED_NOW);
  return { db, clock, repos: repositories(db, clock) };
}

export const canicaDecision = (dilemmaId: number, chosenOptionId: number): NewDecision => ({
  dilemmaId,
  chosenOptionId,
  reversibilityClass: 'canica',
  successCriterion: 'Seguir en el equipo nuevo dentro de 6 meses',
  initialConfidence: 70,
  lMax: 'Dos meses de adaptación',
  preMortem: null,
  containmentPlan: null,
  barbellSafe: null,
  barbellBet: null,
  sealedFacts: { options: [{ reversibility: 'yes' }] },
  sealedEvaluation: { classification: 'canica', signals: ['lindy'] },
  engineVersion: '0.0.0-test',
});

/** Committed Dilemma (Spanish-language sample) with two Options (one status quo) and its Canica Decision. */
export async function committedDecision(repos: ReturnType<typeof repositories>) {
  const dilemma = await repos.dilemmas.create({ text: '¿Cambio de equipo?', language: 'es', status: 'committed' });
  const statusQuo = await repos.options.create({
    dilemmaId: dilemma.id,
    position: 0,
    description: 'Quedarme',
    isStatusQuo: true,
  });
  const change = await repos.options.create({
    dilemmaId: dilemma.id,
    position: 1,
    description: 'Cambiar',
    isStatusQuo: false,
  });
  const decision = await repos.decisions.create(canicaDecision(dilemma.id, change.id));
  return { dilemma, statusQuo, change, decision };
}
