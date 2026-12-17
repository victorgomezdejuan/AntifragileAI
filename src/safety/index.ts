export { CRISIS_CATEGORIES, type CrisisCategory } from './crisisPatterns';
export { detectCrisisCategories, hasCrisisSignal, normalizeForDetection } from './detection';
export { CrisisSignalError, type CrisisSignalSource } from './errors';
export { crisisFingerprint } from './fingerprint';
export {
  CRISIS_RESOURCE_IDS,
  FALLBACK_RESOURCES,
  resourcesForRegion,
  type CrisisResource,
  type CrisisResourceId,
} from './resources';
