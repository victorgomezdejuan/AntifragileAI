// Estado de la aceptación del aviso (onboarding). Store de módulo + `useSyncExternalStore`, sin
// Provider (mismo patrón que la preferencia de idioma en `@/i18n`).
import { useSyncExternalStore } from 'react';

import type { Clock } from '@/lib/clock';

import { isAcceptanceCurrent, loadDisclaimerAcceptance, saveDisclaimerAcceptance } from './disclaimerStorage';

export {
  DISCLAIMER_ACCEPTANCE_KEY,
  DISCLAIMER_VERSION,
  saveDisclaimerAcceptance,
  type DisclaimerAcceptance,
} from './disclaimerStorage';

let accepted = false;
const listeners = new Set<() => void>();

function setAccepted(value: boolean) {
  accepted = value;
  listeners.forEach((listener) => listener());
}

/**
 * Lee la aceptación guardada y fija el estado (al arrancar). Siempre sobrescribe el estado en
 * memoria. Nunca lanza: si falla la lectura, no aceptado.
 */
export async function restoreDisclaimerAcceptance(): Promise<boolean> {
  const value = isAcceptanceCurrent(await loadDisclaimerAcceptance());
  setAccepted(value);
  return value;
}

/**
 * Acepta el aviso: entra en la app al momento y persiste `{version, acceptedAt}` con la hora del
 * `Clock`. Si la escritura falla, la aceptación vale solo para esta sesión.
 */
export async function acceptDisclaimer(clock: Clock): Promise<void> {
  setAccepted(true);
  const saved = await saveDisclaimerAcceptance(clock.now().getTime());
  if (!saved && __DEV__) {
    console.warn('[onboarding] disclaimer acceptance not saved');
  }
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

const getSnapshot = () => accepted;

/** `true` si hay una aceptación vigente (o aceptada en esta sesión). */
export function useDisclaimerAccepted(): boolean {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}
