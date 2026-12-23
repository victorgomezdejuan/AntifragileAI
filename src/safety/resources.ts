/**
 * Help resources by device region (D6 of `crisis-signal-interruption`). Data only: names and
 * descriptions go through i18n (`crisis.resources.<id>`), here only numbers and URLs.
 *
 * PENDING HUMAN REVIEW: numbers and resources not verified by a person (see
 * `docs/risks-and-open-questions.md` and the unsigned sheet
 * `docs/evidence/help-resources-review/sign-off.md`).
 */

export const CRISIS_RESOURCE_IDS = [
  'es024',
  'es112',
  'us988',
  'us911',
  'gbSamaritans',
  'gb999',
  'mxLineaDeLaVida',
  'mx911',
  'arSaludMental',
  'ar911',
  'co192',
  'co123',
  'localEmergency',
  'findAHelpline',
] as const;
export type CrisisResourceId = (typeof CRISIS_RESOURCE_IDS)[number];

export interface CrisisResource {
  readonly id: CrisisResourceId;
  /** Digits only, for `tel:`. Without `phone` there is no call button. */
  readonly phone?: string;
  /** Number as displayed (e.g. "116 123"). */
  readonly displayNumber?: string;
  /** `https://` link ("Open" button). */
  readonly url?: string;
}

const FIND_A_HELPLINE: CrisisResource = { id: 'findAHelpline', url: 'https://findahelpline.com' };

// PENDING HUMAN REVIEW. The LatAm regions end with the directory, the way out if a number fails.
const BY_REGION: Readonly<Record<string, readonly CrisisResource[]>> = {
  ES: [
    { id: 'es024', phone: '024', displayNumber: '024' },
    { id: 'es112', phone: '112', displayNumber: '112' },
  ],
  US: [
    { id: 'us988', phone: '988', displayNumber: '988' },
    { id: 'us911', phone: '911', displayNumber: '911' },
  ],
  GB: [
    { id: 'gbSamaritans', phone: '116123', displayNumber: '116 123' },
    { id: 'gb999', phone: '999', displayNumber: '999' },
  ],
  MX: [
    { id: 'mxLineaDeLaVida', phone: '8009112000', displayNumber: '800 911 2000' },
    { id: 'mx911', phone: '911', displayNumber: '911' },
    FIND_A_HELPLINE,
  ],
  AR: [
    { id: 'arSaludMental', phone: '08009990091', displayNumber: '0800 999 0091' },
    { id: 'ar911', phone: '911', displayNumber: '911' },
    FIND_A_HELPLINE,
  ],
  CO: [
    { id: 'co192', phone: '192', displayNumber: '192' },
    { id: 'co123', phone: '123', displayNumber: '123' },
    FIND_A_HELPLINE,
  ],
};

// PENDING HUMAN REVIEW: unknown region or without its own resources (including the rest of LatAm).
export const FALLBACK_RESOURCES: readonly CrisisResource[] = [
  { id: 'localEmergency' },
  FIND_A_HELPLINE,
];

/** Resources for the device region (`getLocales()[0]?.regionCode`); fallback if there are none. */
export function resourcesForRegion(region?: string | null): readonly CrisisResource[] {
  const key = region?.trim().toUpperCase() ?? '';
  return BY_REGION[key] ?? FALLBACK_RESOURCES;
}
