// Disclaimer acceptance state (onboarding). Module store + `useSyncExternalStore`, without a
// Provider (same pattern as the language preference in `@/i18n`).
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
 * Reads the stored acceptance and sets the state (at startup). Always overwrites the in-memory
 * state. Never throws: if reading fails, not accepted.
 */
export async function restoreDisclaimerAcceptance(): Promise<boolean> {
  const value = isAcceptanceCurrent(await loadDisclaimerAcceptance());
  setAccepted(value);
  return value;
}

/**
 * Accepts the disclaimer: enters the app immediately and persists `{version, acceptedAt}` with the
 * `Clock` time. If the write fails, the acceptance is valid for this session only.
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

/** `true` if there is a current acceptance (or one accepted in this session). */
export function useDisclaimerAccepted(): boolean {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}
