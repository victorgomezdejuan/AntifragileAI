/**
 * Recursos de ayuda por región del dispositivo (D6 de `crisis-signal-interruption`). Solo datos:
 * nombres y descripciones van por i18n (`crisis.resources.<id>`), aquí solo números y URL.
 *
 * REVISIÓN HUMANA PENDIENTE: números y recursos sin verificar por una persona (ver
 * `docs/risks-and-open-questions.md` y `PROGRESS.md`). Añadir LatAm (MX, AR, CO…) es ampliación futura.
 */

export const CRISIS_RESOURCE_IDS = [
  'es024',
  'es112',
  'us988',
  'us911',
  'gbSamaritans',
  'gb999',
  'localEmergency',
  'findAHelpline',
] as const;
export type CrisisResourceId = (typeof CRISIS_RESOURCE_IDS)[number];

export interface CrisisResource {
  readonly id: CrisisResourceId;
  /** Solo dígitos, para `tel:`. Sin `phone` no hay botón de llamada. */
  readonly phone?: string;
  /** Número tal como se muestra (p. ej. "116 123"). */
  readonly displayNumber?: string;
  /** Enlace `https://` (botón "Abrir"). */
  readonly url?: string;
}

// REVISIÓN HUMANA PENDIENTE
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
};

// REVISIÓN HUMANA PENDIENTE: región desconocida o sin recursos propios (incluida LatAm).
export const FALLBACK_RESOURCES: readonly CrisisResource[] = [
  { id: 'localEmergency' },
  { id: 'findAHelpline', url: 'https://findahelpline.com' },
];

/** Recursos para la región del dispositivo (`getLocales()[0]?.regionCode`); fallback si no hay. */
export function resourcesForRegion(region?: string | null): readonly CrisisResource[] {
  const key = region?.trim().toUpperCase() ?? '';
  return BY_REGION[key] ?? FALLBACK_RESOURCES;
}
