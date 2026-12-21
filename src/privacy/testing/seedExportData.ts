// Sample data for the `local-data-export` tests, seeded through the real services. Tests only: never
// imported from app code. Every text is unique so a test can assert exactly what reaches the file.
import { createAssumptionRepository, type SqlDatabase } from '@/db';
import { commitCanicaDecision } from '@/decision';
import { confirmFacts, createDraft, emptyAnswers, loadDraft, type OptionFactsAnswers } from '@/intake';
import { DAY_MS, type FixedClock } from '@/lib/clock';
import { recordBlindReview, revealBlindReview, saveProcessReflection } from '@/review';
import { maintainDecision, saveCheckin } from '@/tracking';

const SQ_LABEL = 'No actuar / mantener la situación actual';

/** Seeded texts. `UNREVEALED_SEALED` must never appear in an export while that Decision is unrevealed. */
export const EXPORT_TEXT = {
  draft: 'EXPORT-DRAFT ¿Aprendo a tocar el piano?',
  evaluated: 'EXPORT-EVALUATED ¿Cambio de gimnasio?',
  evaluatedLMax: 'EXPORT-EVALUATED-LMAX treinta euros',
  revealedDilemma: 'EXPORT-REVEALED ¿Pruebo un taller de cerámica?',
  revealedOption: 'EXPORT-REVEALED-OPTION Apuntarme al taller',
  revealedCriterion: 'EXPORT-REVEALED-CRITERION terminar el taller',
  revealedLMax: 'EXPORT-REVEALED-LMAX veinte euros',
  revealedOutcome: 'EXPORT-REVEALED-OUTCOME lo terminé y me gustó',
  revealedReflection: 'EXPORT-REVEALED-REFLECTION pudo salir peor',
  unrevealedDilemma: 'EXPORT-UNREVEALED ¿Monto un huerto en la terraza?',
  unrevealedOption: 'EXPORT-UNREVEALED-OPTION Comprar las jardineras',
  unrevealedAssumption: 'EXPORT-UNREVEALED-ASSUMPTION la terraza tiene sol',
} as const;

export const UNREVEALED_SEALED = {
  criterion: 'SEALED-CRITERION cosechar tomates en agosto',
  lMaxFact: 'SEALED-LMAX-FACT cuarenta euros en tierra',
  upsideFact: 'SEALED-UPSIDE-FACT verdura propia',
  learning: 'SEALED-LEARNING si tengo constancia',
  costCap: 'SEALED-COSTCAP cincuenta euros',
  stopRule: 'SEALED-STOPRULE paro si se secan dos veces',
  justification: 'SEALED-JUSTIFICATION aún compensa',
} as const;

const canicaFacts = (overrides: Partial<OptionFactsAnswers> = {}): OptionFactsAnswers => ({
  ...emptyAnswers(),
  reversibility: 'yes',
  reversalCost: 'low',
  ruinRisk: false,
  lMaxBoundedness: 'bounded',
  lMaxMagnitude: 'low',
  lMaxText: 'Poco',
  harmAccelerates: false,
  upsideShape: 'open',
  gainsFromVariability: true,
  addsComplexity: false,
  reliesOnUntestedNovelty: false,
  affectsOthers: false,
  reliesOnAdviceWithoutSkin: false,
  locksIn: false,
  ...overrides,
});

async function evaluatedDilemma(db: SqlDatabase, clock: FixedClock, text: string, option: string, own: Partial<OptionFactsAnswers>) {
  const id = await createDraft(db, clock, { text, archetype: null, options: [option], language: 'es', statusQuoLabel: SQ_LABEL });
  const draft = (await loadDraft(db, id))!;
  clock.advanceBy(1000);
  await confirmFacts(db, clock, id, { [draft.options[0].id]: canicaFacts(own), [draft.statusQuo!.id]: canicaFacts() });
  clock.advanceBy(1000);
  return { id, optionId: draft.options[0].id };
}

/**
 * A Draft, an evaluated Dilemma with Facts, a revealed Canica Decision (with Process Reflection) and
 * an unrevealed Canica Decision with Experiment, a key Assumption broken in a Check-in and a
 * `maintain` Reevaluation with justification. Moves `clock` 31 days forward.
 */
export async function seedExportData(db: SqlDatabase, clock: FixedClock) {
  const draftId = await createDraft(db, clock, {
    text: EXPORT_TEXT.draft,
    archetype: null,
    options: ['Apuntarme a clases'],
    language: 'es',
    statusQuoLabel: SQ_LABEL,
  });
  const evaluated = await evaluatedDilemma(db, clock, EXPORT_TEXT.evaluated, 'Cambiarme', { lMaxText: EXPORT_TEXT.evaluatedLMax });

  const revealed = await evaluatedDilemma(db, clock, EXPORT_TEXT.revealedDilemma, EXPORT_TEXT.revealedOption, {
    lMaxText: EXPORT_TEXT.revealedLMax,
  });
  const { decisionId: revealedDecisionId } = await commitCanicaDecision(db, clock, revealed.id, {
    chosenOptionId: revealed.optionId,
    successCriterion: EXPORT_TEXT.revealedCriterion,
    initialConfidence: 70,
    assumptions: [
      { text: 'Tengo tardes libres', weight: 'key' },
      { text: 'El taller es bueno', weight: 'secondary' },
    ],
  });

  const unrevealed = await evaluatedDilemma(db, clock, EXPORT_TEXT.unrevealedDilemma, EXPORT_TEXT.unrevealedOption, {
    lMaxText: UNREVEALED_SEALED.lMaxFact,
    upsideText: UNREVEALED_SEALED.upsideFact,
  });
  const { decisionId: unrevealedDecisionId } = await commitCanicaDecision(db, clock, unrevealed.id, {
    chosenOptionId: unrevealed.optionId,
    successCriterion: UNREVEALED_SEALED.criterion,
    initialConfidence: 55,
    assumptions: [
      { text: EXPORT_TEXT.unrevealedAssumption, weight: 'key' },
      { text: 'Tengo tiempo para regar', weight: 'secondary' },
    ],
    experiment: { learning: UNREVEALED_SEALED.learning, costCap: UNREVEALED_SEALED.costCap, stopRule: UNREVEALED_SEALED.stopRule },
  });

  clock.advanceBy(14 * DAY_MS);
  const [assumption] = await createAssumptionRepository(db, clock).listByDecision(unrevealedDecisionId);
  await saveCheckin(db, clock, unrevealedDecisionId, [{ assumptionId: assumption.id, state: 'broken' }]);
  clock.advanceBy(1000);
  await maintainDecision(db, clock, unrevealedDecisionId, UNREVEALED_SEALED.justification);

  clock.advanceBy(17 * DAY_MS);
  await recordBlindReview(db, clock, revealedDecisionId, {
    actualOutcome: EXPORT_TEXT.revealedOutcome,
    fulfillment: 'met',
    actualLoss: 'small',
    unexpectedGain: false,
    shocks: [],
  });
  clock.advanceBy(1000);
  await revealBlindReview(db, clock, revealedDecisionId);
  clock.advanceBy(1000);
  await saveProcessReflection(db, clock, revealedDecisionId, {
    alternatives: EXPORT_TEXT.revealedReflection,
    attribution: 'mixed',
    nextTime: null,
  });

  return { draftId, evaluatedId: evaluated.id, revealedDecisionId, unrevealedDecisionId, unrevealedDilemmaId: unrevealed.id };
}
