/**
 * Contrato compartido de las explicaciones redactadas por el LLM (proxy y cliente de la app).
 * TypeScript puro: solo importa de sí mismo (`src/llm/explanation/`).
 *
 * El Motor Heurístico ya ha decidido clase, perfil, Avisos y Señales; la app manda esas
 * conclusiones como datos y una lista cerrada de huecos (`items`). El LLM solo devuelve texto para
 * huecos pedidos: no puede añadir, quitar ni cambiar conclusiones, ni devolver cifras (D2–D3 de
 * `llm-explanations`). Sin campos numéricos en ningún nivel.
 */

export const EXPLANATION_LANGUAGES = ['es', 'en'] as const;
export type ExplanationLanguage = (typeof EXPLANATION_LANGUAGES)[number];

/** Espejo de `SIGNAL_CODES` de `src/intake/evaluation.ts` (igualdad comprobada por test). */
export const EXPLAINED_SIGNAL_CODES = ['barbell', 'via_negativa', 'lindy', 'skin_in_the_game'] as const;
export type ExplainedSignalCode = (typeof EXPLAINED_SIGNAL_CODES)[number];

/** Único Aviso del Motor hoy (regla 2). */
export const EXPLAINED_WARNING_CODES = ['concave_profile'] as const;
export type ExplainedWarningCode = (typeof EXPLAINED_WARNING_CODES)[number];

export const EXPLANATION_ITEM_KINDS = ['warning', 'signal'] as const;
export type ExplanationItemKind = (typeof EXPLANATION_ITEM_KINDS)[number];

export const EXPLAINED_CLASSES = ['ventana', 'canica'] as const;
export type ExplainedClass = (typeof EXPLAINED_CLASSES)[number];

export const EXPLAINED_PROFILES = ['convex', 'linear', 'concave'] as const;
export type ExplainedProfile = (typeof EXPLAINED_PROFILES)[number];

/** Claves de Opción por posición de presentación (nunca el id de SQLite). */
export const EXPLANATION_OPTION_KEYS = ['o1', 'o2', 'o3', 'o4', 'o5', 'o6'] as const;
export type ExplanationOptionKey = (typeof EXPLANATION_OPTION_KEYS)[number];

/** Límites de la petición y de la respuesta. Longitudes tras `trim`. */
export const EXPLANATION_LIMITS = {
  /** Espejo de `DRAFT_LIMITS.textMax`. */
  textMax: 2000,
  /** Espejo de `DRAFT_LIMITS.optionMax`. */
  optionMax: 200,
  /** Hasta 5 propias + el statu quo. */
  optionsMax: 6,
  /** 6 Opciones x (1 Aviso + 4 Señales). */
  itemsMax: 30,
  /** Longitud máxima de cada explicación. */
  explanationMax: 600,
  /** Tamaño máximo del cuerpo de la petición al proxy. */
  bodyMaxBytes: 16 * 1024,
} as const;

/**
 * Caracteres prohibidos en una explicación: dígitos y signos de porcentaje/por mil (también sus
 * variantes de ancho completo). Garantía comprobable de "nunca probabilidades ni cifras" (D3).
 */
export const FORBIDDEN_EXPLANATION_CHARS = /[0-9%‰٪０-９％﹪]/;

export interface ExplanationOption {
  readonly key: ExplanationOptionKey;
  /** Descripción de la Opción (contenido del usuario). */
  readonly description: string;
  readonly isStatusQuo: boolean;
  /** Conclusiones del Motor (dato de entrada; el LLM no las cambia). */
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

/** Petición al proxy: texto, Opciones con sus conclusiones y huecos a redactar. */
export interface ExplanationRequest {
  readonly language: ExplanationLanguage;
  readonly text: string;
  readonly options: readonly ExplanationOption[];
  readonly items: readonly ExplanationItem[];
}

export interface Explanation {
  /** Uno de los `id` pedidos. */
  readonly id: string;
  /** 1–600 caracteres, sin dígitos ni `%`. */
  readonly text: string;
}

/** Resultado validado. Faltar huecos es válido (usan plantilla). */
export interface ExplanationResult {
  readonly explanations: readonly Explanation[];
}

/** `id` derivado de un hueco: `warning:o1`, `signal:o2:lindy`. */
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
