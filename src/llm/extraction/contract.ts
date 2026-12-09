/**
 * Contrato compartido de la extracción LLM (proxy y cliente de la app). TypeScript puro: solo
 * importa constantes de los Hechos del Motor. No contiene probabilidades ni campos numéricos:
 * el LLM solo extrae Hechos y Supuestos candidatos; nunca clasifica (Ventana, perfil, Señales).
 *
 * Un hecho `null` significa "el texto no lo dice"; no equivale al "No lo sé" del usuario
 * (ver `src/llm/mapping.ts`).
 */
import {
  BOUNDEDNESS_VALUES,
  LEVEL_VALUES,
  REVERSIBILITY_VALUES,
  RUIN_DOMAIN_VALUES,
  UPSIDE_SHAPE_VALUES,
  type Boundedness,
  type Level,
  type Reversibility,
  type RuinDomain,
  type UpsideShape,
} from '../../engine/facts';

export const EXTRACTION_LANGUAGES = ['es', 'en'] as const;
export type ExtractionLanguage = (typeof EXTRACTION_LANGUAGES)[number];

/** Límites de la petición y de la respuesta. Longitudes tras `trim`. */
export const EXTRACTION_LIMITS = {
  /** Espejo de `DRAFT_LIMITS.textMax`. */
  textMax: 2000,
  /** Espejo de `DRAFT_LIMITS.optionMax`. */
  optionMax: 200,
  /** Espejo de `DRAFT_LIMITS.userOptionsMax`. */
  userOptionsMax: 5,
  /** Espejo de `FACTS_LIMITS.textMax` (textos de L_max y Upside). */
  factTextMax: 200,
  /** Opciones devueltas: hasta 5 propias + el statu quo. */
  resultOptionsMax: 6,
  assumptionsMax: 5,
  assumptionMax: 200,
  /** Tamaño máximo del cuerpo de la petición al proxy. */
  bodyMaxBytes: 16 * 1024,
} as const;

/** Mismos campos y orden que `FACT_FIELDS` de `src/intake/facts.ts` (comprobado por test). */
export const EXTRACTED_FACT_FIELDS = [
  'reversibility',
  'reversalCost',
  'ruinRisk',
  'lMaxBoundedness',
  'lMaxMagnitude',
  'upsideShape',
  'addsComplexity',
  'subtractiveAlternativeExists',
  'reliesOnUntestedNovelty',
  'longStandingAlternativeExists',
  'affectsOthers',
  'reliesOnAdviceWithoutSkin',
] as const;

export type ExtractedFactField = (typeof EXTRACTED_FACT_FIELDS)[number];

const BOOLEAN_VALUES = [true, false] as const;

interface ExtractedFactValueMap {
  reversibility: Reversibility;
  reversalCost: Level;
  ruinRisk: boolean;
  lMaxBoundedness: Boundedness;
  lMaxMagnitude: Level;
  upsideShape: UpsideShape;
  addsComplexity: boolean;
  subtractiveAlternativeExists: boolean;
  reliesOnUntestedNovelty: boolean;
  longStandingAlternativeExists: boolean;
  affectsOthers: boolean;
  reliesOnAdviceWithoutSkin: boolean;
}

/** Valores permitidos de cada hecho (además de `null`). */
export const EXTRACTED_FACT_VALUES: {
  readonly [K in ExtractedFactField]: readonly ExtractedFactValueMap[K][];
} = {
  reversibility: REVERSIBILITY_VALUES,
  reversalCost: LEVEL_VALUES,
  ruinRisk: BOOLEAN_VALUES,
  lMaxBoundedness: BOUNDEDNESS_VALUES,
  lMaxMagnitude: LEVEL_VALUES,
  upsideShape: UPSIDE_SHAPE_VALUES,
  addsComplexity: BOOLEAN_VALUES,
  subtractiveAlternativeExists: BOOLEAN_VALUES,
  reliesOnUntestedNovelty: BOOLEAN_VALUES,
  longStandingAlternativeExists: BOOLEAN_VALUES,
  affectsOthers: BOOLEAN_VALUES,
  reliesOnAdviceWithoutSkin: BOOLEAN_VALUES,
};

export const EXTRACTED_RUIN_DOMAINS = RUIN_DOMAIN_VALUES;

/** Claves de texto de los Hechos de una Opción (contenido; el Motor no las lee). */
export const EXTRACTED_FACT_TEXT_FIELDS = ['lMaxText', 'upsideText'] as const;

export type ExtractedFacts = { readonly [K in ExtractedFactField]: ExtractedFactValueMap[K] | null } & {
  readonly ruinDomains: readonly RuinDomain[];
  readonly lMaxText: string;
  readonly upsideText: string;
};

export interface ExtractedOption {
  readonly description: string;
  readonly isStatusQuo: boolean;
  readonly facts: ExtractedFacts;
}

/** Resultado validado de una extracción. Sin claves extra en ningún nivel. */
export interface ExtractionResult {
  readonly options: readonly ExtractedOption[];
  readonly candidateAssumptions: readonly string[];
  readonly crisisSignal: boolean;
}

/** Petición al proxy. */
export interface ExtractionRequest {
  readonly language: ExtractionLanguage;
  readonly text: string;
  readonly options?: readonly string[];
}

/**
 * Token anónimo de instalación (cabecera `Authorization: Bearer`): lo genera la app
 * (`src/llm/installationToken.ts`) y lo valida el proxy (`proxy/handler.ts`). Una sola fuente.
 */
export const INSTALLATION_TOKEN_PATTERN = /^[A-Za-z0-9_-]{22,128}$/;

export type ExtractionRequestErrorCode =
  | 'not_object'
  | 'unknown_key'
  | 'invalid_language'
  | 'invalid_text'
  | 'text_too_long'
  | 'invalid_options'
  | 'too_many_options'
  | 'option_too_long';

export type ExtractionResultErrorCode =
  | 'not_object'
  | 'unknown_key'
  | 'missing_key'
  | 'invalid_options'
  | 'too_many_options'
  | 'too_many_status_quo'
  | 'too_many_user_options'
  | 'invalid_description'
  | 'invalid_fact'
  | 'invalid_ruin_domains'
  | 'invalid_fact_text'
  | 'invalid_assumptions'
  | 'invalid_crisis_signal';

export type ParseResult<T, C extends string> = { ok: true; value: T } | { ok: false; code: C };
