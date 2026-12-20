/**
 * Shared contract of the LLM-written explanations (proxy and app client).
 * Pure TypeScript: only imports from itself (`src/llm/explanation/`).
 *
 * The Heuristic Engine has already decided class, profile, Warnings and Signals; the app sends
 * those conclusions as data plus a closed list of slots (`items`). The LLM only returns text for
 * requested slots: it cannot add, remove or change conclusions, nor return numbers (D2–D3 of
 * `llm-explanations`). No numeric fields at any level.
 */

export const EXPLANATION_LANGUAGES = ['es', 'en'] as const;
export type ExplanationLanguage = (typeof EXPLANATION_LANGUAGES)[number];

/** Mirror of `SIGNAL_CODES` in `src/intake/evaluation.ts` (equality checked by a test). */
export const EXPLAINED_SIGNAL_CODES = [
  'barbell',
  'via_negativa',
  'lindy',
  'skin_in_the_game',
  'optionality',
  'iatrogenics',
] as const;
export type ExplainedSignalCode = (typeof EXPLAINED_SIGNAL_CODES)[number];

/** The Engine's only Warning today (rule 2). */
export const EXPLAINED_WARNING_CODES = ['concave_profile'] as const;
export type ExplainedWarningCode = (typeof EXPLAINED_WARNING_CODES)[number];

export const EXPLANATION_ITEM_KINDS = ['warning', 'signal'] as const;
export type ExplanationItemKind = (typeof EXPLANATION_ITEM_KINDS)[number];

export const EXPLAINED_CLASSES = ['ventana', 'canica'] as const;
export type ExplainedClass = (typeof EXPLAINED_CLASSES)[number];

export const EXPLAINED_PROFILES = ['convex', 'linear', 'concave'] as const;
export type ExplainedProfile = (typeof EXPLAINED_PROFILES)[number];

/** Option keys by presentation position (never the SQLite id). */
export const EXPLANATION_OPTION_KEYS = ['o1', 'o2', 'o3', 'o4', 'o5', 'o6'] as const;
export type ExplanationOptionKey = (typeof EXPLANATION_OPTION_KEYS)[number];

/** Request and response limits. Lengths after `trim`. */
export const EXPLANATION_LIMITS = {
  /** Mirror of `DRAFT_LIMITS.textMax`. */
  textMax: 2000,
  /** Mirror of `DRAFT_LIMITS.optionMax`. */
  optionMax: 200,
  /** Up to 5 user Options + the status quo. */
  optionsMax: 6,
  /** 6 Options x (1 Warning + 4 Signals). */
  itemsMax: 30,
  /** Maximum length of each explanation. */
  explanationMax: 600,
  /** Maximum size of the request body sent to the proxy. */
  bodyMaxBytes: 16 * 1024,
} as const;

/**
 * Characters forbidden in an explanation: digits and percent/per-mille signs (also their
 * full-width variants). Checkable guarantee of "never probabilities or numbers" (D3).
 */
export const FORBIDDEN_EXPLANATION_CHARS = /[0-9%‰٪０-９％﹪]/;

export interface ExplanationOption {
  readonly key: ExplanationOptionKey;
  /** Option description (user content). */
  readonly description: string;
  readonly isStatusQuo: boolean;
  /** Engine conclusions (input data; the LLM does not change them). */
  readonly class: ExplainedClass;
  readonly profile: ExplainedProfile;
}

export type ExplanationItem =
  | {
      readonly id: string;
      readonly kind: 'warning';
      readonly option: ExplanationOptionKey;
      readonly code: ExplainedWarningCode;
      readonly byDoubt: boolean;
    }
  | {
      readonly id: string;
      readonly kind: 'signal';
      readonly option: ExplanationOptionKey;
      readonly code: ExplainedSignalCode;
      readonly byDoubt: boolean;
    };

/** Request to the proxy: text, Options with their conclusions and slots to write. */
export interface ExplanationRequest {
  readonly language: ExplanationLanguage;
  readonly text: string;
  readonly options: readonly ExplanationOption[];
  readonly items: readonly ExplanationItem[];
}

export interface Explanation {
  /** One of the requested `id`s. */
  readonly id: string;
  /** 1–600 characters, no digits or `%`. */
  readonly text: string;
}

/** Validated result. Missing slots are valid (they use a template). */
export interface ExplanationResult {
  readonly explanations: readonly Explanation[];
}

/** `id` derived from a slot: `warning:o1`, `signal:o2:lindy`. */
export function explanationItemId(kind: ExplanationItemKind, option: ExplanationOptionKey, code: string): string {
  return kind === 'warning' ? `warning:${option}` : `signal:${option}:${code}`;
}

export type ExplanationRequestErrorCode =
  | 'not_object'
  | 'unknown_key'
  | 'missing_key'
  | 'invalid_language'
  | 'invalid_text'
  | 'text_too_long'
  | 'invalid_options'
  | 'too_many_options'
  | 'option_too_long'
  | 'invalid_items'
  | 'too_many_items'
  | 'invalid_item'
  | 'duplicate_item';

export type ExplanationResultErrorCode =
  | 'not_object'
  | 'unknown_key'
  | 'missing_key'
  | 'invalid_explanations'
  | 'too_many_explanations'
  | 'unknown_item'
  | 'duplicate_item'
  | 'invalid_text'
  | 'forbidden_number';

export type ExplanationParseResult<T, C extends string> = { ok: true; value: T } | { ok: false; code: C };
