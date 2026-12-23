/**
 * Shared contract of LLM extraction (proxy and app client). Pure TypeScript: only imports the
 * Engine's Facts constants. Contains no probabilities or numeric fields: the LLM only extracts
 * Facts and candidate Assumptions; it never classifies (Ventana, profile, Signals).
 *
 * A `null` fact means "the text does not say"; it is not the user's "I don't know"
 * (see `src/llm/mapping.ts`).
 */
import {
  BOUNDEDNESS_VALUES,
  LEVEL_VALUES,
  REVERSIBILITY_VALUES,
  RUIN_DOMAIN_VALUES,
  UPSIDE_MAGNITUDE_VALUES,
  UPSIDE_SHAPE_VALUES,
  type Boundedness,
  type Level,
  type Reversibility,
  type RuinDomain,
  type UpsideMagnitude,
  type UpsideShape,
} from '../../engine/facts';

export const EXTRACTION_LANGUAGES = ['es', 'en'] as const;
export type ExtractionLanguage = (typeof EXTRACTION_LANGUAGES)[number];

/** Request and response limits. Lengths after `trim`. */
export const EXTRACTION_LIMITS = {
  /** Mirror of `DRAFT_LIMITS.textMax`. */
  textMax: 2000,
  /** Mirror of `DRAFT_LIMITS.optionMax`. */
  optionMax: 200,
  /** Mirror of `DRAFT_LIMITS.userOptionsMax`. */
  userOptionsMax: 5,
  /** Mirror of `FACTS_LIMITS.textMax` (L_max and Upside texts). */
  factTextMax: 200,
  /** Returned Options: up to 5 user Options + the status quo. */
  resultOptionsMax: 6,
  assumptionsMax: 5,
  assumptionMax: 200,
  /** Maximum size of the request body sent to the proxy. */
  bodyMaxBytes: 16 * 1024,
} as const;

/** Same fields and order as `FACT_FIELDS` in `src/intake/facts.ts` (checked by a test). */
export const EXTRACTED_FACT_FIELDS = [
  'reversibility',
  'reversalCost',
  'ruinRisk',
  'lMaxBoundedness',
  'lMaxMagnitude',
  'harmAccelerates',
  'upsideShape',
  'upsideMagnitude',
  'gainsFromVariability',
  'addsComplexity',
  'subtractiveAlternativeExists',
  'reliesOnUntestedNovelty',
  'longStandingAlternativeExists',
  'affectsOthers',
  'reliesOnAdviceWithoutSkin',
  'locksIn',
  'opensOptions',
] as const;

export type ExtractedFactField = (typeof EXTRACTED_FACT_FIELDS)[number];

const BOOLEAN_VALUES = [true, false] as const;

interface ExtractedFactValueMap {
  reversibility: Reversibility;
  reversalCost: Level;
  ruinRisk: boolean;
  lMaxBoundedness: Boundedness;
  lMaxMagnitude: Level;
  harmAccelerates: boolean;
  upsideShape: UpsideShape;
  upsideMagnitude: UpsideMagnitude;
  gainsFromVariability: boolean;
  addsComplexity: boolean;
  subtractiveAlternativeExists: boolean;
  reliesOnUntestedNovelty: boolean;
  longStandingAlternativeExists: boolean;
  affectsOthers: boolean;
  reliesOnAdviceWithoutSkin: boolean;
  locksIn: boolean;
  opensOptions: boolean;
}

/** Allowed values of each fact (besides `null`). */
export const EXTRACTED_FACT_VALUES: {
  readonly [K in ExtractedFactField]: readonly ExtractedFactValueMap[K][];
} = {
  reversibility: REVERSIBILITY_VALUES,
  reversalCost: LEVEL_VALUES,
  ruinRisk: BOOLEAN_VALUES,
  lMaxBoundedness: BOUNDEDNESS_VALUES,
  lMaxMagnitude: LEVEL_VALUES,
  harmAccelerates: BOOLEAN_VALUES,
  upsideShape: UPSIDE_SHAPE_VALUES,
  upsideMagnitude: UPSIDE_MAGNITUDE_VALUES,
  gainsFromVariability: BOOLEAN_VALUES,
  addsComplexity: BOOLEAN_VALUES,
  subtractiveAlternativeExists: BOOLEAN_VALUES,
  reliesOnUntestedNovelty: BOOLEAN_VALUES,
  longStandingAlternativeExists: BOOLEAN_VALUES,
  affectsOthers: BOOLEAN_VALUES,
  reliesOnAdviceWithoutSkin: BOOLEAN_VALUES,
  locksIn: BOOLEAN_VALUES,
  opensOptions: BOOLEAN_VALUES,
};

export const EXTRACTED_RUIN_DOMAINS = RUIN_DOMAIN_VALUES;

/** Text keys of an Option's Facts (content; the Engine does not read them). */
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

/** Validated extraction result. No extra keys at any level. */
export interface ExtractionResult {
  readonly options: readonly ExtractedOption[];
  readonly candidateAssumptions: readonly string[];
  readonly crisisSignal: boolean;
}

/** Request to the proxy. */
export interface ExtractionRequest {
  readonly language: ExtractionLanguage;
  readonly text: string;
  readonly options?: readonly string[];
}

/**
 * Anonymous installation token (`Authorization: Bearer` header), issued and signed by the proxy
 * (`proxy/worker/tokenAuthority.ts`) and stored by the app (`src/llm/installationToken.ts`). The app
 * can only check its shape. Single source.
 */
export const ISSUED_TOKEN_PATTERN = /^p1_[0-9a-f]{104}$/;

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
