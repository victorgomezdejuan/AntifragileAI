/**
 * Heuristic Engine Evaluation: composition of rules R1–R8 over the same Extracted Facts. It only
 * groups the full outputs of each rule (same Option order as the input); it derives no new data,
 * so it does not change `ENGINE_VERSION`. This is the shape that will be sealed with the Decision.
 * Pure and deterministic: does not mutate the input, no clock, randomness or IO. Each rule validates
 * the input and throws `EngineInputError` if it is invalid.
 */
import { classifyAsymmetry, type AsymmetryEvaluation } from './asymmetry';
import { classifyBarbell, type BarbellEvaluation } from './barbell';
import type { DilemmaFacts } from './facts';
import { classifyIatrogenics, type IatrogenicsEvaluation } from './iatrogenics';
import { classifyLindy, type LindyEvaluation } from './lindy';
import { classifyOptionality, type OptionalityEvaluation } from './optionality';
import { classifyReversibility, type ReversibilityEvaluation } from './reversibility';
import { classifySkinInTheGame, type SkinInTheGameEvaluation } from './skinInTheGame';
import { ENGINE_VERSION } from './version';
import { classifyViaNegativa, type ViaNegativaEvaluation } from './viaNegativa';

export interface Evaluation {
  readonly engineVersion: string;
  /** R1: Ventana/Canica class of the Dilemma and of each Option. */
  readonly reversibility: ReversibilityEvaluation;
  /** R2: Asymmetry Profile per Option and concave Warnings. */
  readonly asymmetry: AsymmetryEvaluation;
  /** R3. */
  readonly barbell: BarbellEvaluation;
  /** R4. */
  readonly viaNegativa: ViaNegativaEvaluation;
  /** R5. */
  readonly lindy: LindyEvaluation;
  /** R6. */
  readonly skinInTheGame: SkinInTheGameEvaluation;
  /** R7. */
  readonly optionality: OptionalityEvaluation;
  /** R8. */
  readonly iatrogenics: IatrogenicsEvaluation;
}

/** Runs R1–R8 over the confirmed Facts and returns a single Evaluation. */
export function evaluate(facts: DilemmaFacts): Evaluation {
  return {
    engineVersion: ENGINE_VERSION,
    reversibility: classifyReversibility(facts),
    asymmetry: classifyAsymmetry(facts),
    barbell: classifyBarbell(facts),
    viaNegativa: classifyViaNegativa(facts),
    lindy: classifyLindy(facts),
    skinInTheGame: classifySkinInTheGame(facts),
    optionality: classifyOptionality(facts),
    iatrogenics: classifyIatrogenics(facts),
  };
}
