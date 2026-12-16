/**
 * Heuristic Engine version (semver). It is included in every output and sealed with the Decision
 * (`decision.engine_version`). Bump it if any rule's output changes for the same input
 * (minor also when adding a rule). 0.1.0: rule 1. 0.2.0: + rule 2 (Asymmetry).
 * 0.3.0: + rule 3 (Barbell). 0.4.0: + rule 4 (Via Negativa). 0.5.0: + rule 5 (Lindy).
 * 0.6.0: + rule 6 (Skin in the Game).
 */
export const ENGINE_VERSION = '0.6.0';
