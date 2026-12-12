/**
 * Registros de persistencia (camelCase, ids y fechas en epoch ms, booleanos `boolean`).
 * Los códigos guardados son ingleses salvo los nombres propios de Taleb (`ventana`/`canica`).
 * Validez, estado de Revisión e I_s son derivados: no se guardan.
 */

export type Language = 'es' | 'en';
export type DilemmaStatus = 'draft' | 'evaluated' | 'committed' | 'discarded';
export type ReversibilityClass = 'ventana' | 'canica';
export type DecisionStatus = 'active' | 'pending_review' | 'reviewed' | 'archived' | 'reverted';
export type AssumptionWeight = 'key' | 'secondary';
export type AssumptionState = 'intact' | 'weakened' | 'broken';
export type AssumptionChangeSource = 'checkin' | 'manual';
export type Fulfillment = 'met' | 'partial' | 'not_met';

export interface DilemmaRecord {
  id: number;
  text: string;
  archetype: string | null;
  language: Language;
  status: DilemmaStatus;
  replacesDecisionId: number | null;
  createdAt: number;
  updatedAt: number;
  /** Momento (Clock) en que el usuario confirmó los Hechos; `null` si no están confirmados. */
  factsConfirmedAt: number | null;
}

export interface NewDilemma {
  text: string;
  language: Language;
  archetype?: string | null;
  /** Por defecto `draft`. */
  status?: DilemmaStatus;
  replacesDecisionId?: number | null;
}

export interface OptionRecord {
  id: number;
  dilemmaId: number;
  position: number;
  description: string;
  isStatusQuo: boolean;
  hidden: boolean;
  createdAt: number;
}

export interface NewOption {
  dilemmaId: number;
  position: number;
  description: string;
  isStatusQuo: boolean;
  /** Por defecto `false`. */
  hidden?: boolean;
}

/**
 * Hechos Extraídos confirmados de una Opción (`option_facts`, v2). `null` = "No lo sé" o pregunta
 * no aplicable. Los códigos son los del Motor (`src/engine/facts.ts`); esta capa no los interpreta.
 * Los textos son contenido del usuario.
 */
export interface OptionFactsRecord {
  optionId: number;
  reversibility: 'yes' | 'partial' | 'no' | null;
  reversalCost: 'low' | 'medium' | 'high' | null;
  ruinRisk: boolean | null;
  ruinDomains: string[];
  lMaxText: string;
  lMaxBoundedness: 'bounded' | 'unbounded' | null;
  lMaxMagnitude: 'low' | 'medium' | 'high' | null;
  upsideText: string;
  upsideShape: 'open' | 'bounded' | null;
  affectsOthers: boolean | null;
  reliesOnAdviceWithoutSkin: boolean | null;
  reliesOnUntestedNovelty: boolean | null;
  longStandingAlternativeExists: boolean | null;
  addsComplexity: boolean | null;
  subtractiveAlternativeExists: boolean | null;
  /** Epoch ms (Clock) de la última confirmación. */
  updatedAt: number;
}

export type NewOptionFacts = Omit<OptionFactsRecord, 'updatedAt'>;

/** Decisión comprometida: todo salvo `status`/`updatedAt` es Razonamiento Sellado (inmutable). */
export interface DecisionRecord {
  id: number;
  dilemmaId: number;
  chosenOptionId: number;
  reversibilityClass: ReversibilityClass;
  successCriterion: string;
  /** Confianza Inicial del usuario, entero 0–100. */
  initialConfidence: number;
  lMax: string;
  preMortem: string | null;
  containmentPlan: string | null;
  barbellSafe: string | null;
  barbellBet: string | null;
  /** Copia sellada de los Hechos Extraídos (JSON opaco para esta capa). */
  sealedFacts: unknown;
  /** Copia sellada de la Evaluación (JSON opaco para esta capa). */
  sealedEvaluation: unknown;
  engineVersion: string;
  committedAt: number;
  status: DecisionStatus;
  updatedAt: number;
}

export type NewDecision = Omit<DecisionRecord, 'id' | 'committedAt' | 'updatedAt' | 'status'> & {
  /** Por defecto `active`. */
  status?: DecisionStatus;
};

export interface AssumptionRecord {
  id: number;
  decisionId: number;
  position: number;
  text: string;
  weight: AssumptionWeight;
  state: AssumptionState;
  createdAt: number;
  updatedAt: number;
}

export interface NewAssumption {
  decisionId: number;
  position: number;
  text: string;
  weight: AssumptionWeight;
  /** Por defecto `intact`. */
  state?: AssumptionState;
}

export interface AssumptionChangeRecord {
  id: number;
  assumptionId: number;
  fromState: AssumptionState;
  toState: AssumptionState;
  source: AssumptionChangeSource;
  changedAt: number;
}

export interface BlindReviewRecord {
  id: number;
  decisionId: number;
  scheduledFor: number;
  recordedAt: number | null;
  actualOutcome: string | null;
  fulfillment: Fulfillment | null;
  unforeseenShocks: unknown;
  revealedAt: number | null;
}

export interface NewBlindReview {
  decisionId: number;
  scheduledFor: number;
}

/** Registro del Resultado Real (`blind-review-record`): una sola vez, inmutable después. */
export interface BlindReviewRecording {
  /** Epoch ms (Clock) del registro; también tardío. */
  recordedAt: number;
  actualOutcome: string;
  fulfillment: Fulfillment;
  /** Shocks imprevistos ya recortados; `[]` = ninguno (nunca `NULL` tras registrar). */
  unforeseenShocks: string[];
}

/** Check-in completado (`checkin`, v4): append-only, también sin cambios (`changedCount = 0`). */
export interface CheckinRecord {
  id: number;
  decisionId: number;
  /** Epoch ms (Clock) en que se completó el Check-in. */
  completedAt: number;
  /** Supuestos que cambiaron de estado en ese Check-in (0 = "Todo sigue igual"). */
  changedCount: number;
}

export interface NewCheckin {
  decisionId: number;
  completedAt: number;
  changedCount: number;
}

/** Respuesta a la Alerta de Reevaluación (`reevaluation`, v5). */
export type ReevaluationAction = 'maintain' | 'revert' | 'reopen';

/** Fila del registro de Reevaluaciones (append-only). */
export interface ReevaluationRecord {
  id: number;
  decisionId: number;
  action: ReevaluationAction;
  /** Solo en `maintain` (contenido del usuario, no se muestra en la UI). */
  justification: string | null;
  /** Dilema vinculado de un `reopen`; `null` si se borró (descartado) o en otra acción. */
  dilemmaId: number | null;
  createdAt: number;
}

export type NewReevaluation = Omit<ReevaluationRecord, 'id'>;
