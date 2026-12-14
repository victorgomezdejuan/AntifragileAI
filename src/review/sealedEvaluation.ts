/**
 * Resumen defensivo de la Evaluación **sellada** para la Revisión revelada (`blind-review-reveal`,
 * D5). Puro y sin React. La Evaluación sellada es JSON `unknown` (puede venir de una versión
 * antigua del Motor o no ser una Evaluación): se valida con listas cerradas locales y, ante
 * cualquier forma desconocida, se devuelve `null` (la UI muestra "no disponible"), nunca lanza.
 * Nunca recalcula con el Motor actual: del Motor solo se importan **tipos** (`import type`).
 * Sin motivos, sin cifras: solo códigos y `byDoubt` para chips de plantilla.
 */
import type {
  AsymmetryProfile,
  BarbellSignal,
  LindySignal,
  ReversibilityClass,
  SkinInTheGameSignal,
  ViaNegativaSignal,
} from '@/engine';

const CLASSES = ['canica', 'ventana'] as const satisfies readonly ReversibilityClass[];
const PROFILES = ['convex', 'linear', 'concave'] as const satisfies readonly AsymmetryProfile[];

/**
 * Códigos de las Señales Heurísticas en orden de regla (R3 → R6), con la sección de la Evaluación
 * que las contiene (mismo orden que `SIGNAL_CODES` de `src/intake/evaluation.ts`).
 */
export const SEALED_SIGNAL_SOURCES = [
  { code: 'barbell', section: 'barbell' },
  { code: 'via_negativa', section: 'viaNegativa' },
  { code: 'lindy', section: 'lindy' },
  { code: 'skin_in_the_game', section: 'skinInTheGame' },
] as const satisfies readonly {
  code: (BarbellSignal | ViaNegativaSignal | LindySignal | SkinInTheGameSignal)['code'];
  section: string;
}[];

export type SealedSignalCode = (typeof SEALED_SIGNAL_SOURCES)[number]['code'];

/** Resumen cerrado de la Evaluación sellada de la Opción elegida (D5). */
export interface SealedEvaluationSummary {
  optionClass: ReversibilityClass;
  classByDoubt: boolean;
  profile: AsymmetryProfile;
  profileByDoubt: boolean;
  /** Aviso cóncavo sellado para la Opción elegida. */
  concaveWarning: boolean;
  warningByDoubt: boolean;
  /** Firmes primero y después por duda; dentro de cada grupo, R3 → R6. */
  signals: { code: SealedSignalCode; byDoubt: boolean }[];
}

type Obj = Record<string, unknown>;

const isObject = (value: unknown): value is Obj => typeof value === 'object' && value !== null && !Array.isArray(value);
const isOneOf = <T extends string>(list: readonly T[], value: unknown): value is T =>
  typeof value === 'string' && (list as readonly string[]).includes(value);

/** Entrada de la Opción elegida en `section.options`, o `null` si falta o está mal formada. */
function optionEntry(section: unknown, chosenOptionId: number): Obj | null {
  if (!isObject(section) || !Array.isArray(section.options)) return null;
  const found = section.options.find((item) => isObject(item) && item.optionId === chosenOptionId);
  return isObject(found) ? found : null;
}

/** Elementos de `section[key]` de la Opción elegida; `null` si la lista está mal formada. */
function entriesFor(section: Obj, key: string, chosenOptionId: number): Obj[] | null {
  const list = section[key];
  if (!Array.isArray(list) || !list.every((item) => isObject(item) && typeof item.byDoubt === 'boolean')) return null;
  return (list as Obj[]).filter((item) => item.optionId === chosenOptionId);
}

/**
 * Resume la Evaluación sellada para la Opción elegida. `null` si no es una Evaluación reconocible
 * (secciones de clase o perfil ausentes, Opción ausente, valores desconocidos o Señales mal
 * formadas). Una sección de Señales **ausente** (Motor anterior a esa regla) = sin Señales.
 */
export function summarizeSealedEvaluation(sealed: unknown, chosenOptionId: number): SealedEvaluationSummary | null {
  if (!isObject(sealed)) return null;
  const reversibility = optionEntry(sealed.reversibility, chosenOptionId);
  const asymmetry = optionEntry(sealed.asymmetry, chosenOptionId);
  if (!reversibility || !asymmetry) return null;
  if (!isOneOf(CLASSES, reversibility.class) || typeof reversibility.byDoubt !== 'boolean') return null;
  if (!isOneOf(PROFILES, asymmetry.profile) || typeof asymmetry.byDoubt !== 'boolean') return null;

  let concaveWarning = false;
  let warningByDoubt = false;
  const asymmetrySection = sealed.asymmetry as Obj;
  if (asymmetrySection.warnings !== undefined) {
    const warnings = entriesFor(asymmetrySection, 'warnings', chosenOptionId);
    if (!warnings) return null;
    const concave = warnings.find((warning) => warning.code === 'concave_profile');
    concaveWarning = concave !== undefined;
    warningByDoubt = concave?.byDoubt === true;
  }

  const signals: SealedEvaluationSummary['signals'] = [];
  for (const { code, section } of SEALED_SIGNAL_SOURCES) {
    const source = sealed[section];
    if (source === undefined) continue;
    if (!isObject(source)) return null;
    const entries = entriesFor(source, 'signals', chosenOptionId);
    if (!entries) return null;
    if (entries.some((entry) => entry.code !== code)) return null;
    entries.forEach((entry) => signals.push({ code, byDoubt: entry.byDoubt as boolean }));
  }

  return {
    optionClass: reversibility.class,
    classByDoubt: reversibility.byDoubt,
    profile: asymmetry.profile,
    profileByDoubt: asymmetry.byDoubt,
    concaveWarning,
    warningByDoubt,
    signals: [...signals.filter((s) => !s.byDoubt), ...signals.filter((s) => s.byDoubt)],
  };
}
