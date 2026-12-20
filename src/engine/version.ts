/**
 * Heuristic Engine version (semver). It is included in every output and sealed with the Decision
 * (`decision.engine_version`). Bump it if any rule's output changes for the same input
 * (minor also when adding a rule). 0.1.0: rule 1. 0.2.0: + rule 2 (Asymmetry).
 * 0.3.0: + rule 3 (Barbell). 0.4.0: + rule 4 (Via Negativa). 0.5.0: + rule 5 (Lindy).
 * 0.6.0: + rule 6 (Skin in the Game). 0.7.0: rule 2 reads the L_max magnitude and the Upside
 * magnitude (a bounded Upside far larger than a small L_max is convex, U >> L). 0.8.0: rule 2
 * reads the fragility test (harm that accelerates with the size of the setback -> concave, even
 * with a bounded L_max) and whether the Option gains from variability (needed for convex).
 * 0.9.0: + rule 7 (Optionality), the first rule that compares an Option with the other Options.
 * 0.10.0: + rule 8 (Iatrogenics), which compares each intervention with the status quo's R2 profile.
 */
export const ENGINE_VERSION = '0.10.0';
