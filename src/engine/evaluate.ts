/**
 * Evaluación del Motor Heurístico: composición de las reglas R1–R6 sobre los mismos Hechos
 * Extraídos. Solo agrupa las salidas íntegras de cada regla (mismo orden de Opciones que la
 * entrada); no deriva datos nuevos, por eso no cambia `ENGINE_VERSION`. Es la forma que se sellará
 * con la Decisión. Pura y determinista: no muta la entrada, sin reloj, azar ni IO. Cada regla valida
 * la entrada y lanza `EngineInputError` si no es válida.
 */
import { classifyAsymmetry, type AsymmetryEvaluation } from './asymmetry';
import { classifyBarbell, type BarbellEvaluation } from './barbell';
import type { HechosExtraidos } from './facts';
import { classifyLindy, type LindyEvaluation } from './lindy';
import { classifyReversibility, type ReversibilityEvaluation } from './reversibility';
import { classifySkinInTheGame, type SkinInTheGameEvaluation } from './skinInTheGame';
import { ENGINE_VERSION } from './version';
import { classifyViaNegativa, type ViaNegativaEvaluation } from './viaNegativa';

export interface Evaluation {
  readonly engineVersion: string;
  /** R1: clase Ventana/Canica del Dilema y de cada Opción. */
  readonly reversibility: ReversibilityEvaluation;
  /** R2: Perfil de Asimetría por Opción y Avisos cóncavos. */
  readonly asymmetry: AsymmetryEvaluation;
  /** R3. */
  readonly barbell: BarbellEvaluation;
  /** R4. */
  readonly viaNegativa: ViaNegativaEvaluation;
  /** R5. */
  readonly lindy: LindyEvaluation;
  /** R6. */
  readonly skinInTheGame: SkinInTheGameEvaluation;
}

/** Ejecuta R1–R6 sobre los Hechos confirmados y devuelve una única Evaluación. */
export function evaluate(hechos: HechosExtraidos): Evaluation {
  return {
    engineVersion: ENGINE_VERSION,
    reversibility: classifyReversibility(hechos),
    asymmetry: classifyAsymmetry(hechos),
    barbell: classifyBarbell(hechos),
    viaNegativa: classifyViaNegativa(hechos),
    lindy: classifyLindy(hechos),
    skinInTheGame: classifySkinInTheGame(hechos),
  };
}
