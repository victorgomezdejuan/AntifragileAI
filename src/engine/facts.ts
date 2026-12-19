/**
 * Extracted Facts: canonical input of the Heuristic Engine.
 * Pure TypeScript, no dependencies. Unknown = `null` ("not declared / I don't know"):
 * the Engine never replaces it with a default value.
 * All fields are stable: those of R1 (reversibility, cost, Ruin), those of R2
 * (`lMax.boundedness`, `upside.shape`, `upside.magnitude`; since 0.7.0 also `lMax.magnitude`;
 * since 0.8.0 also `harmAccelerates` and `gainsFromVariability`), that of R3 (`lMax.magnitude`),
 * those of R4 (`addsComplexity`,
 * `subtractiveAlternativeExists`), those of R5 (`reliesOnUntestedNovelty`,
 * `longStandingAlternativeExists`), those of R6 (`affectsOthers`, `reliesOnAdviceWithoutSkin`) and
 * those of R7 (`locksIn`, `opensOptions`, since 0.9.0). `ruinDomains` is informational.
 */

export const REVERSIBILITY_VALUES = ['yes', 'partial', 'no'] as const;
export const LEVEL_VALUES = ['low', 'medium', 'high'] as const;
export const RUIN_DOMAIN_VALUES = [
  'health',
  'finances',
  'reputation',
  'relationships',
  'legal',
] as const;
/** L_max bounded or not (R2). */
export const BOUNDEDNESS_VALUES = ['bounded', 'unbounded'] as const;
/** Upside open or bounded (R2). */
export const UPSIDE_SHAPE_VALUES = ['open', 'bounded'] as const;
/**
 * Bounded Upside compared with this Option's maximum loss (R2, since 0.7.0). Relational and
 * qualitative: there is no absolute Upside scale, no ratio and no figure.
 */
export const UPSIDE_MAGNITUDE_VALUES = ['much_larger', 'not_much_larger'] as const;

export type Reversibility = (typeof REVERSIBILITY_VALUES)[number];
export type Level = (typeof LEVEL_VALUES)[number];
export type RuinDomain = (typeof RUIN_DOMAIN_VALUES)[number];
/** L_max bounded or not. */
export type Boundedness = (typeof BOUNDEDNESS_VALUES)[number];
export type UpsideShape = (typeof UPSIDE_SHAPE_VALUES)[number];
/** Bounded Upside far larger than the maximum loss (U >> L) or not. */
export type UpsideMagnitude = (typeof UPSIDE_MAGNITUDE_VALUES)[number];

export interface OptionFacts {
  /** Option id (integer > 0, unique within the Dilemma). */
  readonly optionId: number;
  readonly isStatusQuo: boolean;
  /** R1. */
  readonly reversibility: Reversibility | null;
  /** R1. */
  readonly reversalCost: Level | null;
  /** R1 (and R2). */
  readonly ruinRisk: boolean | null;
  /** Informational: R1 validates it but does not use it to classify. */
  readonly ruinDomains: readonly RuinDomain[];
  /**
   * `boundedness`: R2 and R3 (stable). `magnitude`: R2 (U >> L, since 0.7.0) and R3 (stable,
   * Barbell); relative to the user's
   * situation: `low` = absorbed without relevant consequences, `medium` = hurts but is
   * recoverable, `high` = significant but bounded and recoverable.
   * `text` is user content: the Engine does not read it.
   */
  readonly lMax: {
    readonly text: string;
    readonly boundedness: Boundedness | null;
    readonly magnitude: Level | null;
  };
  /**
   * `shape`: R2 and R3 (stable). `magnitude`: R2 (stable, since 0.7.0): with a bounded Upside,
   * whether the gain is far larger than this Option's maximum loss (`much_larger`) or not
   * (`not_much_larger`); not declared or not applicable → `null`. `text` is user content: the
   * Engine does not read it.
   */
  readonly upside: {
    readonly text: string;
    readonly shape: UpsideShape | null;
    readonly magnitude: UpsideMagnitude | null;
  };
  /**
   * R2 (stable, since 0.8.0), the fragility test: if the setback were twice as bad, the harm would
   * be more than twice as big (`true`, harm accelerates with the size of the shock: concave even
   * with a bounded L_max), it grows at most in proportion (`false`), not declared or not
   * applicable (`null`). Qualitative: no figures, curves or ratios. Only read with no Ruin and a
   * bounded L_max.
   */
  readonly harmAccelerates: boolean | null;
  /**
   * R2 (stable, since 0.8.0): surprises, changes or variability can benefit the Option (`true`,
   * necessary but not sufficient for convex), they can only harm it or add nothing (`false`), not
   * declared or not applicable (`null`). Only read when the Option could otherwise be convex.
   */
  readonly gainsFromVariability: boolean | null;
  /**
   * R6 (stable): the Option's consequences fall on other people and the decision-maker does not
   * bear them to a comparable degree (decides for others or recommends without risking anything)
   * → `true`; the decision-maker bears the consequences they impose, or nobody else is affected
   * → `false`; not declared → `null`. The decision "affecting" others is not enough if the
   * decision-maker shares the risk.
   */
  readonly affectsOthers: boolean | null;
  /**
   * R6 (stable): the Option relies on advice or a recommendation from someone who bears no
   * consequences if it goes wrong (`true`), does not rely on such advice (`false`), not declared
   * (`null`). The Engine does not name the adviser.
   */
  readonly reliesOnAdviceWithoutSkin: boolean | null;
  /**
   * R5 (stable): the Option's outcome depends on something new (tool, method, provider, idea,
   * product) with no survival track record in comparable uses (`true`), does not depend on
   * anything like that (`false`), not declared (`null`). Qualitative: no age, years or dates.
   */
  readonly reliesOnUntestedNovelty: boolean | null;
  /**
   * R5 (stable): there is an equivalent long-standing practice (pursues the same goal and has
   * survived a long time in use) that the Option displaces or could replace. It is declared on the
   * Option that relies on novelty; the Engine does not look at other Options or the status quo.
   */
  readonly longStandingAlternativeExists: boolean | null;
  /**
   * R4 (stable): the Option adds complexity, commitments, dependencies or single points of failure
   * relative to the current situation (`true`), does not add them (`false`), not declared (`null`).
   */
  readonly addsComplexity: boolean | null;
  /**
   * R4 (stable): there is a subtractive path for this Option (removing an expense, dependency,
   * commitment or single point of failure that pursues the same goal or reduces vulnerability
   * before or instead of the Option), including "keep the status quo with a removal".
   * It is declared on the Option that adds complexity; the Engine does not look at other Options.
   */
  readonly subtractiveAlternativeExists: boolean | null;
  /**
   * R7 (stable, since 0.9.0): the Option ties the user down with commitments, lock-in periods,
   * exclusivities or costs that are hard to get back, which would stop them from taking other paths
   * later (`true`); they could change course without being trapped (`false`); not declared
   * (`null`). Qualitative: no durations, amounts or figures.
   */
  readonly locksIn: boolean | null;
  /**
   * R7 (stable, since 0.9.0): the Option opens new possibilities (contacts, skills, doors) the user
   * could take up later if they suit them, with no obligation (`true`, the right, not the
   * obligation); it does not (`false`); not declared or not applicable (`null`; not asked when
   * `locksIn` is `false`). `true` excludes the closing posture even with `locksIn = true`.
   */
  readonly opensOptions: boolean | null;
}

export interface DilemmaFacts {
  readonly options: readonly OptionFacts[];
  /** Candidate Assumptions (user text; the Engine does not read it). */
  readonly candidateAssumptions: readonly string[];
  readonly confirmedByUser: boolean;
}
