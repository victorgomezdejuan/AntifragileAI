/**
 * Exposure of a revealed Blind Review (`review-exposure-outcome`, D4/D5). Pure and without React.
 * The Downside Check compares the recorded Actual Loss with the size of the sealed L_max of the
 * chosen Option; it is derived on every read and **never persisted** (`CONSTRAINTS.md`). The sealed
 * Facts are `unknown` JSON: they are read defensively and any unknown shape gives `null` (never
 * throws). Nothing is imported from the Engine (the `src/review` boundary allows Engine types only
 * in `sealedEvaluation.ts`): the size scale is a local closed list equal to the Facts `Level`.
 */
import type { ActualLoss } from '@/db';

/** Actual Loss values in UI order (D3): same anchors as the Facts L_max size plus none and Ruin. */
export const ACTUAL_LOSS_VALUES = [
  'none',
  'small',
  'medium',
  'large',
  'unrecoverable',
] as const satisfies readonly ActualLoss[];

/** Size of the sealed L_max (`lMax.magnitude` of the Facts, same values as the Engine's `Level`). */
export type SealedLMaxMagnitude = 'low' | 'medium' | 'high';

/** Downside Check (D4): derived, never stored. */
export type DownsideCheck = 'held' | 'exceeded' | 'not_comparable';

const MAGNITUDES = ['low', 'medium', 'high'] as const satisfies readonly SealedLMaxMagnitude[];

const LOSS_RANK: Record<ActualLoss, number> = { none: 0, small: 1, medium: 2, large: 3, unrecoverable: 4 };
const MAGNITUDE_RANK: Record<SealedLMaxMagnitude, number> = { low: 1, medium: 2, high: 3 };

export const isActualLoss = (value: unknown): value is ActualLoss =>
  typeof value === 'string' && (ACTUAL_LOSS_VALUES as readonly string[]).includes(value);

/**
 * D4, rules in order: `unrecoverable` → `exceeded` (no committable L_max is unrecoverable: Ruin is
 * blocked at commit); `none` → `held`; unknown sealed size → `not_comparable`; otherwise `held`
 * iff the loss rank is ≤ the size rank.
 */
export function compareLossWithLMax(
  actualLoss: ActualLoss,
  sealedMagnitude: SealedLMaxMagnitude | null,
): DownsideCheck {
  if (actualLoss === 'unrecoverable') return 'exceeded';
  if (actualLoss === 'none') return 'held';
  if (sealedMagnitude === null) return 'not_comparable';
  return LOSS_RANK[actualLoss] <= MAGNITUDE_RANK[sealedMagnitude] ? 'held' : 'exceeded';
}

type Obj = Record<string, unknown>;

const isObject = (value: unknown): value is Obj => typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * D5: size of the sealed L_max of the chosen Option (`options[].lMax.magnitude` of the sealed Facts).
 * `null` for any unknown shape, a missing Option, a missing or unknown value, or an unbounded
 * L_max; never throws.
 */
export function sealedLMaxMagnitude(sealedFacts: unknown, chosenOptionId: number): SealedLMaxMagnitude | null {
  if (!isObject(sealedFacts) || !Array.isArray(sealedFacts.options)) return null;
  const option = sealedFacts.options.find((item) => isObject(item) && item.optionId === chosenOptionId);
  if (!isObject(option) || !isObject(option.lMax)) return null;
  if (option.lMax.boundedness === 'unbounded') return null;
  const magnitude = option.lMax.magnitude;
  return typeof magnitude === 'string' && (MAGNITUDES as readonly string[]).includes(magnitude)
    ? (magnitude as SealedLMaxMagnitude)
    : null;
}
