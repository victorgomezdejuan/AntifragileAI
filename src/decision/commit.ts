/**
 * Compromiso de un Dilema como Decisión (sin React). Desde un Dilema `evaluated`, crea en **una**
 * transacción la Decisión `active` con su Razonamiento Sellado (Hechos confirmados y Evaluación en
 * JSON con su `engineVersion`), sus Supuestos `intact` y su Revisión a Ciegas programada para el
 * día 30, y pasa el Dilema a `committed`. Dos vías públicas comparten esa transacción
 * (`sealDecision`): `commitCanicaDecision` (solo Canica) y `commitVentanaDecision` (solo Ventana,
 * con el gate de `commit-ventana-gate`: L_max acotada en los Hechos confirmados de la Opción
 * elegida, texto de L_max, Pre-mortem y Plan de Contención). Ambas vías sellan, si la Opción elegida
 * tiene Señal Barbell en la Evaluación recalculada, la estructura Barbell opcional
 * (`decision-barbell-structure`: parte segura y apuesta convexa, ambas o ninguna). Antes de validar,
 * todo texto libre pasa por el gate de crisis de `src/safety`. Funciona sin conexión y nunca registra contenido del
 * usuario.
 */
import {
  createAssumptionRepository,
  createBlindReviewRepository,
  createDecisionRepository,
  createDilemmaRepository,
  createOptionRepository,
  withTransaction,
  type AssumptionWeight,
  type DilemmaRecord,
  type OptionRecord,
  type SqlDatabase,
} from '@/db';
import { evaluate, type Boundedness, type Evaluation, type HechosExtraidos, type ReversibilityClass } from '@/engine';
import { loadConfirmedFacts } from '@/intake';
import { DAY_MS, type Clock } from '@/lib/clock';
import { CrisisSignalError, hasCrisisSignal } from '@/safety';

import { CommitValidationError, DecisionNotCommittableError, type CommitValidationCode } from './errors';

/** Horizonte fijo de la Revisión a Ciegas en el MVP (60/90 días quedan fuera). */
export const REVIEW_HORIZON_DAYS = 30;

/** Límites del formulario (fuente de verdad para la UI y el servicio). Longitudes tras `trim`. */
export const COMMIT_LIMITS = {
  criterion: 300,
  assumption: 200,
  minAssumptions: 2,
  maxAssumptions: 4,
  minConfidence: 0,
  maxConfidence: 100,
  /** Gate Ventana (D3, D4 de `commit-ventana-gate`); 200 = `FACTS_LIMITS.textMax`. */
  lMax: 200,
  preMortem: 600,
  containmentPlan: 600,
  /** Estructura Barbell opcional (D2 de `decision-barbell-structure`). */
  barbellSafe: 300,
  barbellBet: 300,
} as const;

export interface CommitAssumptionInput {
  text: string;
  weight: AssumptionWeight;
}

/** Estructura Barbell de la Decisión (D3): parte segura (~90) y apuesta convexa (~10), texto libre. */
export interface CommitBarbellInput {
  safe: string;
  bet: string;
}

export interface CommitInput {
  /** `null` = sin elegir. */
  chosenOptionId: number | null;
  successCriterion: string;
  /** Confianza Inicial del usuario (entero 0–100); `null` = sin escribir (no hay valor por defecto). */
  initialConfidence: number | null;
  assumptions: readonly CommitAssumptionInput[];
  /**
   * Estructura Barbell opcional (D3): solo si la Opción elegida tiene Señal Barbell. Ausente, `null`
   * o con ambas partes vacías = sin Barbell (`NULL`/`NULL`).
   */
  barbell?: CommitBarbellInput | null;
}

/** Entrada del compromiso de una Ventana: lo de una Canica más el gate (D3, D4, D6). */
export interface VentanaCommitInput extends CommitInput {
  /** L_max declarada de la Opción elegida (la UI la prerrellena con el texto de sus Hechos). */
  lMax: string;
  preMortem: string;
  containmentPlan: string;
}

/** Acotación de L_max de una Opción según los Hechos confirmados (lo que se sellará). */
export interface CommitOptionLMax {
  id: number;
  lMaxBoundedness: Boundedness | null;
}

const trimmed = (value: unknown): string => (typeof value === 'string' ? value.trim() : '');

/**
 * `true` si algún texto libre no vacío del compromiso (Criterio, Supuestos, partes del Barbell y, en
 * Ventana, L_max, Pre-mortem y Plan de Contención) tiene una Señal de crisis (D7; D4 de
 * `decision-barbell-structure`). Pura; nunca devuelve el fragmento.
 */
export function commitTextsHaveCrisisSignal(input: CommitInput | VentanaCommitInput): boolean {
  const ventana = input as Partial<VentanaCommitInput>;
  const assumptions = Array.isArray(input.assumptions) ? input.assumptions : [];
  const texts = [
    input.successCriterion,
    ...assumptions.map((assumption) => assumption.text),
    ventana.lMax,
    ventana.preMortem,
    ventana.containmentPlan,
    input.barbell?.safe,
    input.barbell?.bet,
  ]
    .map(trimmed)
    .filter((text) => text.length > 0);
  return hasCrisisSignal(texts);
}

/**
 * Texto del campo de Confianza -> entero 0–100, o `null` si está vacío o no es válido. Solo
 * dígitos (sin signo, decimales ni espacios internos), como mucho 3 y ≤ 100. Pura.
 */
export function parseConfidence(text: string): number | null {
  const value = text.trim();
  if (!/^\d{1,3}$/.test(value)) return null;
  const parsed = Number(value);
  return parsed <= COMMIT_LIMITS.maxConfidence ? parsed : null;
}

/**
 * Valida la entrada del compromiso contra las Opciones del Dilema. Devuelve el primer error (con
 * la posición del Supuesto si aplica) o `null`. Pura.
 */
export function validateCommitInput(
  optionIds: readonly number[],
  input: CommitInput,
): { code: CommitValidationCode; index?: number } | null {
  if (input.chosenOptionId === null || input.chosenOptionId === undefined) return { code: 'option_missing' };
  if (!optionIds.includes(input.chosenOptionId)) return { code: 'option_not_in_dilemma' };

  const criterion = typeof input.successCriterion === 'string' ? input.successCriterion.trim() : '';
  if (criterion.length === 0) return { code: 'criterion_empty' };
  if (criterion.length > COMMIT_LIMITS.criterion) return { code: 'criterion_too_long' };

  const confidence = input.initialConfidence;
  if (confidence === null || confidence === undefined) return { code: 'confidence_missing' };
  if (
    !Number.isInteger(confidence) ||
    confidence < COMMIT_LIMITS.minConfidence ||
    confidence > COMMIT_LIMITS.maxConfidence
  ) {
    return { code: 'confidence_invalid' };
  }

  const assumptions = Array.isArray(input.assumptions) ? input.assumptions : [];
  if (assumptions.length < COMMIT_LIMITS.minAssumptions || assumptions.length > COMMIT_LIMITS.maxAssumptions) {
    return { code: 'assumptions_count' };
  }
  for (const [index, assumption] of assumptions.entries()) {
    const text = typeof assumption.text === 'string' ? assumption.text.trim() : '';
    if (text.length === 0) return { code: 'assumption_empty', index };
    if (text.length > COMMIT_LIMITS.assumption) return { code: 'assumption_too_long', index };
  }
  if (!assumptions.some((assumption) => assumption.weight === 'key')) return { code: 'assumption_key_missing' };
  return null;
}

/**
 * Valida la entrada del compromiso de una Ventana (D5, orden en pantalla): Opción → L_max acotada
 * en los Hechos de la Opción elegida → texto de L_max → Pre-mortem → Plan de Contención y, después,
 * lo común con Canica (`validateCommitInput`, sin cambiar su contrato). Devuelve el primer error o
 * `null`. Pura.
 */
export function validateVentanaCommitInput(
  options: readonly CommitOptionLMax[],
  input: VentanaCommitInput,
): { code: CommitValidationCode; index?: number } | null {
  if (input.chosenOptionId === null || input.chosenOptionId === undefined) return { code: 'option_missing' };
  const chosen = options.find((option) => option.id === input.chosenOptionId);
  if (!chosen) return { code: 'option_not_in_dilemma' };

  // "No lo sé" no cuenta como acotada: ante la duda, se bloquea (D2).
  if (chosen.lMaxBoundedness === 'unbounded') return { code: 'l_max_not_bounded' };
  if (chosen.lMaxBoundedness !== 'bounded') return { code: 'l_max_unknown' };

  const lMax = trimmed(input.lMax);
  if (lMax.length === 0) return { code: 'l_max_empty' };
  if (lMax.length > COMMIT_LIMITS.lMax) return { code: 'l_max_too_long' };

  const preMortem = trimmed(input.preMortem);
  if (preMortem.length === 0) return { code: 'pre_mortem_empty' };
  if (preMortem.length > COMMIT_LIMITS.preMortem) return { code: 'pre_mortem_too_long' };

  const containment = trimmed(input.containmentPlan);
  if (containment.length === 0) return { code: 'containment_empty' };
  if (containment.length > COMMIT_LIMITS.containmentPlan) return { code: 'containment_too_long' };

  return validateCommitInput(
    options.map((option) => option.id),
    input,
  );
}

/**
 * Valida la estructura Barbell opcional (D2, D3 de `decision-barbell-structure`) tras la validación
 * común o Ventana (la Opción elegida ya es válida). Sin `barbell` o con ambas partes vacías tras
 * `trim`: `null` (sin Barbell). Con contenido: la Opción elegida debe estar en `signaledOptionIds`
 * (`barbell_not_signaled`), ambas partes rellenas (`barbell_incomplete`) y dentro del límite. Pura.
 */
export function validateBarbellInput(
  signaledOptionIds: readonly number[],
  input: Pick<CommitInput, 'chosenOptionId' | 'barbell'>,
): { code: CommitValidationCode } | null {
  const safe = trimmed(input.barbell?.safe);
  const bet = trimmed(input.barbell?.bet);
  if (safe.length === 0 && bet.length === 0) return null;
  if (input.chosenOptionId === null || !signaledOptionIds.includes(input.chosenOptionId)) {
    return { code: 'barbell_not_signaled' };
  }
  if (safe.length === 0 || bet.length === 0) return { code: 'barbell_incomplete' };
  if (safe.length > COMMIT_LIMITS.barbellSafe) return { code: 'barbell_safe_too_long' };
  if (bet.length > COMMIT_LIMITS.barbellBet) return { code: 'barbell_bet_too_long' };
  return null;
}

/** Partes del Barbell a sellar, ya validadas: recortadas, o `null`/`null` si no hay (nunca `''`). */
function barbellToSeal(input: CommitInput): { barbellSafe: string | null; barbellBet: string | null } {
  const safe = trimmed(input.barbell?.safe);
  const bet = trimmed(input.barbell?.bet);
  return safe.length > 0 && bet.length > 0
    ? { barbellSafe: safe, barbellBet: bet }
    : { barbellSafe: null, barbellBet: null };
}

/** Ids de las Opciones con Señal Barbell (firme o por duda) en una Evaluación (D1). */
const barbellSignaledIds = (evaluation: Evaluation): number[] =>
  evaluation.barbell.signals.map((signal) => signal.optionId);

export interface CommitForm {
  dilemma: DilemmaRecord;
  /** Propias por `position` y el statu quo al final. */
  options: OptionRecord[];
  /** Clase del Dilema según la Evaluación recalculada (D1): decide si se aplica el gate Ventana. */
  dilemmaClass: ReversibilityClass;
  /** L_max de los Hechos confirmados por id de Opción (solo para la UI del gate; nada se muestra tras comprometer). */
  lMaxByOption: Record<number, { boundedness: Boundedness | null; text: string }>;
  /**
   * Opciones con Señal Barbell en la Evaluación recalculada (D6 de `decision-barbell-structure`):
   * la sección Barbell solo se ofrece si la Opción elegida está aquí; `byDoubt` cambia el copy.
   */
  barbellSignalByOption: Record<number, { byDoubt: boolean }>;
}

// Las lecturas no usan el reloj; los repositorios lo piden en su constructor.
const READ_ONLY_CLOCK: Clock = { now: () => new Date(0) };

const formOrder = (options: readonly OptionRecord[]): OptionRecord[] => [
  ...options.filter((option) => !option.isStatusQuo),
  ...options.filter((option) => option.isStatusQuo),
];

interface CommittableState {
  dilemma: DilemmaRecord;
  factsConfirmedAt: number;
  hechos: HechosExtraidos;
  evaluation: Evaluation;
  dilemmaClass: ReversibilityClass;
}

/**
 * Lee el Dilema, sus Hechos confirmados y recalcula la Evaluación. Lanza si no es comprometible;
 * devuelve la clase y cada vía pública comprueba la suya (D6).
 */
async function loadCommittable(db: SqlDatabase, dilemmaId: number): Promise<CommittableState> {
  const dilemma = await createDilemmaRepository(db, READ_ONLY_CLOCK).getById(dilemmaId);
  if (!dilemma || dilemma.status !== 'evaluated' || dilemma.factsConfirmedAt === null) {
    throw new DecisionNotCommittableError(dilemmaId, 'not_evaluated');
  }
  const hechos = await loadConfirmedFacts(db, dilemmaId);
  if (!hechos) throw new DecisionNotCommittableError(dilemmaId, 'not_evaluated');
  const evaluation = evaluate(hechos);
  // Dilema Canica = todas sus Opciones Canica; con alguna Ventana el Dilema es Ventana (R1, D1).
  return {
    dilemma,
    factsConfirmedAt: dilemma.factsConfirmedAt,
    hechos,
    evaluation,
    dilemmaClass: evaluation.reversibility.class,
  };
}

/**
 * Carga el formulario de compromiso (Canica o Ventana): `null` si el Dilema no existe, no está
 * `evaluated` o sus Hechos no están confirmados o completos.
 */
export async function loadCommitForm(db: SqlDatabase, dilemmaId: number): Promise<CommitForm | null> {
  try {
    const { dilemma, hechos, evaluation, dilemmaClass } = await loadCommittable(db, dilemmaId);
    const options = formOrder(await createOptionRepository(db, READ_ONLY_CLOCK).listByDilemma(dilemmaId));
    const lMaxByOption: CommitForm['lMaxByOption'] = {};
    for (const option of hechos.options) {
      lMaxByOption[option.optionId] = { boundedness: option.lMax.boundedness, text: option.lMax.text.trim() };
    }
    const barbellSignalByOption: CommitForm['barbellSignalByOption'] = {};
    for (const signal of evaluation.barbell.signals) {
      barbellSignalByOption[signal.optionId] = { byDoubt: signal.byDoubt };
    }
    return { dilemma, options, dilemmaClass, lMaxByOption, barbellSignalByOption };
  } catch (error) {
    if (error instanceof DecisionNotCommittableError) return null;
    throw error;
  }
}

interface SealParams {
  dilemmaId: number;
  factsConfirmedAt: number;
  hechos: HechosExtraidos;
  evaluation: Evaluation;
  reversibilityClass: ReversibilityClass;
  chosenOptionId: number;
  successCriterion: string;
  initialConfidence: number;
  assumptions: readonly CommitAssumptionInput[];
  lMax: string;
  preMortem: string | null;
  containmentPlan: string | null;
  /** Ambas o ninguna (CHECK de la tabla); nunca `''`. */
  barbellSafe: string | null;
  barbellBet: string | null;
}

/**
 * Núcleo compartido (D6): en una única transacción, `markCommitted` (estado y `facts_confirmed_at`
 * en el `WHERE`, primero), Decisión, Supuestos y Revisión a Ciegas (`scheduled_for = committed_at
 * + 30 días` en ms fijos). Recibe la entrada ya validada.
 */
function sealDecision(db: SqlDatabase, clock: Clock, params: SealParams): Promise<{ decisionId: number }> {
  const { dilemmaId } = params;
  const dilemmas = createDilemmaRepository(db, clock);
  const decisions = createDecisionRepository(db, clock);
  const assumptions = createAssumptionRepository(db, clock);
  const reviews = createBlindReviewRepository(db, clock);
  return withTransaction(db, async () => {
    // El estado y la confirmación se comprueban en el propio UPDATE antes de crear nada.
    const marked = await dilemmas.markCommitted(dilemmaId, params.factsConfirmedAt);
    if (!marked) throw new DecisionNotCommittableError(dilemmaId, 'not_evaluated');
    const decision = await decisions.create({
      dilemmaId,
      chosenOptionId: params.chosenOptionId,
      reversibilityClass: params.reversibilityClass,
      successCriterion: params.successCriterion,
      initialConfidence: params.initialConfidence,
      lMax: params.lMax,
      preMortem: params.preMortem,
      containmentPlan: params.containmentPlan,
      barbellSafe: params.barbellSafe,
      barbellBet: params.barbellBet,
      sealedFacts: params.hechos,
      sealedEvaluation: params.evaluation,
      engineVersion: params.evaluation.engineVersion,
    });
    for (const [position, assumption] of params.assumptions.entries()) {
      await assumptions.create({
        decisionId: decision.id,
        position,
        text: assumption.text.trim(),
        weight: assumption.weight,
        state: 'intact',
      });
    }
    await reviews.create({
      decisionId: decision.id,
      scheduledFor: decision.committedAt + REVIEW_HORIZON_DAYS * DAY_MS,
    });
    return { decisionId: decision.id };
  });
}

/**
 * Compromete una Canica. Orden: Dilema `evaluated` → Hechos confirmados → `evaluate()` → clase
 * Canica → gate de crisis (D7 de `commit-ventana-gate`) → validación → Barbell (con la Señal de la
 * Evaluación recalculada, nunca de la UI) → `sealDecision`. Lanza
 * `DecisionNotCommittableError`, `CrisisSignalError` o `CommitValidationError`; en todos los casos
 * no escribe nada.
 */
export async function commitCanicaDecision(
  db: SqlDatabase,
  clock: Clock,
  dilemmaId: number,
  input: CommitInput,
): Promise<{ decisionId: number }> {
  const { factsConfirmedAt, hechos, evaluation, dilemmaClass } = await loadCommittable(db, dilemmaId);
  // El servicio no se fía de la UI: una Ventana solo se compromete con su gate.
  if (dilemmaClass !== 'canica') throw new DecisionNotCommittableError(dilemmaId, 'not_canica');
  if (commitTextsHaveCrisisSignal(input)) throw new CrisisSignalError('local');
  const optionIds = hechos.options.map((option) => option.optionId);
  const invalid = validateCommitInput(optionIds, input);
  if (invalid) throw new CommitValidationError(invalid.code, invalid.index);
  const invalidBarbell = validateBarbellInput(barbellSignaledIds(evaluation), input);
  if (invalidBarbell) throw new CommitValidationError(invalidBarbell.code);
  const chosenOptionId = input.chosenOptionId as number;
  const chosen = hechos.options.find((option) => option.optionId === chosenOptionId)!;
  return sealDecision(db, clock, {
    dilemmaId,
    factsConfirmedAt,
    hechos,
    evaluation,
    reversibilityClass: 'canica',
    chosenOptionId,
    successCriterion: input.successCriterion.trim(),
    initialConfidence: input.initialConfidence as number,
    assumptions: input.assumptions,
    lMax: chosen.lMax.text.trim(),
    preMortem: null,
    containmentPlan: null,
    ...barbellToSeal(input),
  });
}

/**
 * Compromete una Ventana (`commit-ventana-gate`). Orden: Dilema `evaluated` → Hechos confirmados →
 * `evaluate()` → clase Ventana (D1) → gate de crisis (D7) → gate Ventana y validación común (D5) →
 * Barbell → `sealDecision`. La acotación de L_max sale de los Hechos confirmados que se sellan (D2), nunca
 * de la UI. Lanza `DecisionNotCommittableError`, `CrisisSignalError` o `CommitValidationError`; en
 * todos los casos no escribe nada.
 */
export async function commitVentanaDecision(
  db: SqlDatabase,
  clock: Clock,
  dilemmaId: number,
  input: VentanaCommitInput,
): Promise<{ decisionId: number }> {
  const { factsConfirmedAt, hechos, evaluation, dilemmaClass } = await loadCommittable(db, dilemmaId);
  if (dilemmaClass !== 'ventana') throw new DecisionNotCommittableError(dilemmaId, 'not_ventana');
  if (commitTextsHaveCrisisSignal(input)) throw new CrisisSignalError('local');
  const invalid = validateVentanaCommitInput(
    hechos.options.map((option) => ({ id: option.optionId, lMaxBoundedness: option.lMax.boundedness })),
    input,
  );
  if (invalid) throw new CommitValidationError(invalid.code, invalid.index);
  const invalidBarbell = validateBarbellInput(barbellSignaledIds(evaluation), input);
  if (invalidBarbell) throw new CommitValidationError(invalidBarbell.code);
  return sealDecision(db, clock, {
    dilemmaId,
    factsConfirmedAt,
    hechos,
    evaluation,
    reversibilityClass: 'ventana',
    chosenOptionId: input.chosenOptionId as number,
    successCriterion: input.successCriterion.trim(),
    initialConfidence: input.initialConfidence as number,
    assumptions: input.assumptions,
    lMax: input.lMax.trim(),
    preMortem: input.preMortem.trim(),
    containmentPlan: input.containmentPlan.trim(),
    ...barbellToSeal(input),
  });
}
