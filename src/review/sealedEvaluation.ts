/**
 * Defensive summary of the **sealed** Evaluation for the revealed Review (`blind-review-reveal`,
 * D5). Pure and without React. The sealed Evaluation is `unknown` JSON (it may come from an old
 * Engine version or not be an Evaluation at all): it is validated against local closed lists and,
 * for any unknown shape, `null` is returned (the UI shows "not available"); it never throws.
 * Never recomputes with the current Engine: only **types** are imported from the Engine (`import type`).
 * No reasons, no numbers: only codes and `byDoubt` for template chips.
 */
import type {
  AsymmetryProfile,
  BarbellSignal,
  IatrogenicsSignal,
  LindySignal,
  OptionalitySignal,
  ReversibilityClass,
  SkinInTheGameSignal,
  ViaNegativaSignal,
} from '@/engine';

const CLASSES = ['canica', 'ventana'] as const satisfies readonly ReversibilityClass[];
const PROFILES = ['convex', 'linear', 'concave'] as const satisfies readonly AsymmetryProfile[];

/**
 * Heuristic Signal codes in rule order (R3 → R8), with the Evaluation section that contains them
 * (same order as `SIGNAL_CODES` in `src/intake/evaluation.ts`).
 */
export const SEALED_SIGNAL_SOURCES = [
  { code: 'barbell', section: 'barbell' },
  { code: 'via_negativa', section: 'viaNegativa' },
  { code: 'lindy', section: 'lindy' },
  { code: 'skin_in_the_game', section: 'skinInTheGame' },
  // R7 (0.9.0); a missing section (Engine < 0.9.0) means no Optionality Signals.
  { code: 'optionality', section: 'optionality' },
  // R8 (0.10.0); a missing section (Engine < 0.10.0) means no Iatrogenics Signals.
  { code: 'iatrogenics', section: 'iatrogenics' },
] as const satisfies readonly {
  code: (
    | BarbellSignal
    | ViaNegativaSignal
    | LindySignal
    | SkinInTheGameSignal
    | OptionalitySignal
    | IatrogenicsSignal
  )['code'];
  section: string;
}[];

export type SealedSignalCode = (typeof SEALED_SIGNAL_SOURCES)[number]['code'];

/** Closed summary of the sealed Evaluation of the chosen Option (D5). */
export interface SealedEvaluationSummary {
  optionClass: ReversibilityClass;
  classByDoubt: boolean;
  profile: AsymmetryProfile;
  profileByDoubt: boolean;
  /** Sealed concave Warning for the chosen Option. */
  concaveWarning: boolean;
  warningByDoubt: boolean;
  /** Firm ones first, then by-doubt ones; within each group, R3 → R7. */
  signals: { code: SealedSignalCode; byDoubt: boolean }[];
}

type Obj = Record<string, unknown>;

const isObject = (value: unknown): value is Obj => typeof value === 'object' && value !== null && !Array.isArray(value);
const isOneOf = <T extends string>(list: readonly T[], value: unknown): value is T =>
  typeof value === 'string' && (list as readonly string[]).includes(value);

/** Entry of the chosen Option in `section.options`, or `null` if missing or malformed. */
function optionEntry(section: unknown, chosenOptionId: number): Obj | null {
  if (!isObject(section) || !Array.isArray(section.options)) return null;
  const found = section.options.find((item) => isObject(item) && item.optionId === chosenOptionId);
  return isObject(found) ? found : null;
}

/** Items of `section[key]` for the chosen Option; `null` if the list is malformed. */
function entriesFor(section: Obj, key: string, chosenOptionId: number): Obj[] | null {
  const list = section[key];
  if (!Array.isArray(list) || !list.every((item) => isObject(item) && typeof item.byDoubt === 'boolean')) return null;
  return (list as Obj[]).filter((item) => item.optionId === chosenOptionId);
}

/**
 * Summarizes the sealed Evaluation for the chosen Option. `null` if it is not a recognizable
 * Evaluation (missing class or profile sections, missing Option, unknown values, or malformed
 * Signals). A **missing** Signals section (Engine older than that rule) = no Signals.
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
