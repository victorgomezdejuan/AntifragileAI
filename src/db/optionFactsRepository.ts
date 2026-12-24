import type { Clock } from '@/lib/clock';

import type { NewOptionFacts, OptionFactsRecord } from './records';
import type { SqlDatabase, SqlValue } from './types';

interface OptionFactsRow {
  option_id: number;
  reversibility: OptionFactsRecord['reversibility'];
  reversal_cost: OptionFactsRecord['reversalCost'];
  ruin_risk: number | null;
  ruin_domains_json: string;
  l_max_text: string;
  l_max_boundedness: OptionFactsRecord['lMaxBoundedness'];
  l_max_magnitude: OptionFactsRecord['lMaxMagnitude'];
  upside_text: string;
  upside_shape: OptionFactsRecord['upsideShape'];
  upside_magnitude: OptionFactsRecord['upsideMagnitude'];
  harm_accelerates: number | null;
  gains_from_variability: number | null;
  affects_others: number | null;
  relies_on_advice_without_skin: number | null;
  relies_on_untested_novelty: number | null;
  long_standing_alternative_exists: number | null;
  adds_complexity: number | null;
  subtractive_alternative_exists: number | null;
  locks_in: number | null;
  opens_options: number | null;
  updated_at: number;
}

const toBool = (value: number | null): boolean | null => (value === null ? null : value === 1);
const fromBool = (value: boolean | null): SqlValue => (value === null ? null : value ? 1 : 0);

const parseDomains = (json: string): string[] => {
  try {
    const parsed: unknown = JSON.parse(json);
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === 'string') : [];
  } catch {
    return [];
  }
};

const toRecord = (row: OptionFactsRow): OptionFactsRecord => ({
  optionId: row.option_id,
  reversibility: row.reversibility,
  reversalCost: row.reversal_cost,
  ruinRisk: toBool(row.ruin_risk),
  ruinDomains: parseDomains(row.ruin_domains_json),
  lMaxText: row.l_max_text,
  lMaxBoundedness: row.l_max_boundedness,
  lMaxMagnitude: row.l_max_magnitude,
  upsideText: row.upside_text,
  upsideShape: row.upside_shape,
  upsideMagnitude: row.upside_magnitude,
  harmAccelerates: toBool(row.harm_accelerates),
  gainsFromVariability: toBool(row.gains_from_variability),
  affectsOthers: toBool(row.affects_others),
  reliesOnAdviceWithoutSkin: toBool(row.relies_on_advice_without_skin),
  reliesOnUntestedNovelty: toBool(row.relies_on_untested_novelty),
  longStandingAlternativeExists: toBool(row.long_standing_alternative_exists),
  addsComplexity: toBool(row.adds_complexity),
  subtractiveAlternativeExists: toBool(row.subtractive_alternative_exists),
  locksIn: toBool(row.locks_in),
  opensOptions: toBool(row.opens_options),
  updatedAt: row.updated_at,
});

/**
 * Extracted Facts per Option (`option_facts`). One row per Option, written in full on confirmation;
 * it is cascade-deleted with its Option. The `option_facts_sealed_*` trigger prevents changing or
 * deleting it if the Dilemma is `committed`.
 */
export function createOptionFactsRepository(db: SqlDatabase, clock: Clock) {
  return {
    /** Inserts or replaces an Option's Facts (`updated_at` from the Clock). */
    async upsert(input: NewOptionFacts): Promise<void> {
      await db.run(
        `INSERT INTO option_facts (
           option_id, reversibility, reversal_cost, ruin_risk, ruin_domains_json, l_max_text,
           l_max_boundedness, l_max_magnitude, upside_text, upside_shape, affects_others,
           relies_on_advice_without_skin, relies_on_untested_novelty, long_standing_alternative_exists,
           adds_complexity, subtractive_alternative_exists, upside_magnitude, harm_accelerates,
           gains_from_variability, locks_in, opens_options, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (option_id) DO UPDATE SET
           reversibility = excluded.reversibility,
           reversal_cost = excluded.reversal_cost,
           ruin_risk = excluded.ruin_risk,
           ruin_domains_json = excluded.ruin_domains_json,
           l_max_text = excluded.l_max_text,
           l_max_boundedness = excluded.l_max_boundedness,
           l_max_magnitude = excluded.l_max_magnitude,
           upside_text = excluded.upside_text,
           upside_shape = excluded.upside_shape,
           affects_others = excluded.affects_others,
           relies_on_advice_without_skin = excluded.relies_on_advice_without_skin,
           relies_on_untested_novelty = excluded.relies_on_untested_novelty,
           long_standing_alternative_exists = excluded.long_standing_alternative_exists,
           adds_complexity = excluded.adds_complexity,
           subtractive_alternative_exists = excluded.subtractive_alternative_exists,
           upside_magnitude = excluded.upside_magnitude,
           harm_accelerates = excluded.harm_accelerates,
           gains_from_variability = excluded.gains_from_variability,
           locks_in = excluded.locks_in,
           opens_options = excluded.opens_options,
           updated_at = excluded.updated_at`,
        [
          input.optionId,
          input.reversibility,
          input.reversalCost,
          fromBool(input.ruinRisk),
          JSON.stringify(input.ruinDomains),
          input.lMaxText,
          input.lMaxBoundedness,
          input.lMaxMagnitude,
          input.upsideText,
          input.upsideShape,
          fromBool(input.affectsOthers),
          fromBool(input.reliesOnAdviceWithoutSkin),
          fromBool(input.reliesOnUntestedNovelty),
          fromBool(input.longStandingAlternativeExists),
          fromBool(input.addsComplexity),
          fromBool(input.subtractiveAlternativeExists),
          input.upsideMagnitude,
          fromBool(input.harmAccelerates),
          fromBool(input.gainsFromVariability),
          fromBool(input.locksIn),
          fromBool(input.opensOptions),
          clock.now().getTime(),
        ],
      );
    },
    /** Deletes an Option's Facts (the status quo the user chose not to compare). */
    async deleteByOption(optionId: number): Promise<void> {
      await db.run('DELETE FROM option_facts WHERE option_id = ?', [optionId]);
    },
    async getByOption(optionId: number): Promise<OptionFactsRecord | null> {
      const row = await db.getFirst<OptionFactsRow>('SELECT * FROM option_facts WHERE option_id = ?', [optionId]);
      return row ? toRecord(row) : null;
    },
    /** Facts of a Dilemma's Options, in `option.position` order. */
    async listByDilemma(dilemmaId: number): Promise<OptionFactsRecord[]> {
      const rows = await db.getAll<OptionFactsRow>(
        `SELECT f.* FROM option_facts f JOIN option o ON o.id = f.option_id
         WHERE o.dilemma_id = ? ORDER BY o.position`,
        [dilemmaId],
      );
      return rows.map(toRecord);
    },
  };
}

export type OptionFactsRepository = ReturnType<typeof createOptionFactsRepository>;
