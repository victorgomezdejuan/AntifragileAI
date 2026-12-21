// Local export of all data (`local-data-export`). No React, no network, no LLM, no telemetry (D8).
//
// Builds a versioned JSON document (D3) from a read-only database snapshot and the exported
// AsyncStorage keys (D4), withholding the Sealed Reasoning of Decisions not yet revealed (D1), and
// hands it to the export sink, which writes it to the app cache and opens the system share sheet.
import AsyncStorage from '@react-native-async-storage/async-storage';

import {
  countWithheldDecisions,
  EXPORT_TABLES,
  readExportSnapshot,
  type ExportRow,
  type ExportSnapshot,
  type ExportTableName,
  type SqlDatabase,
} from '@/db';
import type { Clock } from '@/lib/clock';

import { ExportDataError } from './errors';
import { getExportSink, type ExportSink } from './exportSink';

export const EXPORT_FORMAT = 'antifragileai-export';
/** Bump when the document shape changes (a new table or column, a renamed key, a new rule). */
export const EXPORT_FORMAT_VERSION = 1;
/** Marker of a Decision whose sealed columns were withheld (D1). */
export const WITHHELD_MARKER = 'withheld_until_reveal';

/** AsyncStorage keys exported raw (D4). */
export const EXPORTED_STORAGE_KEYS = [
  'antifragile.languagePreference',
  'antifragile.disclaimerAcceptance',
  'antifragile.betaEventsConsent',
] as const;

/** AsyncStorage keys never exported (D4): technical pseudonymous identifiers. */
export const EXCLUDED_STORAGE_KEYS = ['antifragile.installationToken', 'antifragile.betaEventsId'] as const;

export interface ExportSettings {
  languagePreference: string | null;
  disclaimerAcceptance: string | null;
  betaEventsConsent: string | null;
}

export type ExportedDecisionRow = ExportRow & {
  sealedReasoning: 'included' | typeof WITHHELD_MARKER;
};

export interface ExportDocumentV1 {
  format: typeof EXPORT_FORMAT;
  formatVersion: typeof EXPORT_FORMAT_VERSION;
  dbSchemaVersion: number;
  exportedAt: string;
  withheldDecisionCount: number;
  settings: ExportSettings;
  tables: Record<Exclude<ExportTableName, 'decision'>, ExportRow[]> & { decision: ExportedDecisionRow[] };
}

const specOf = (table: ExportTableName) => EXPORT_TABLES.find((spec) => spec.table === table)!;

function pick(row: ExportRow, columns: readonly string[]): ExportRow {
  const result: ExportRow = {};
  for (const column of columns) {
    result[column] = row[column] ?? null;
  }
  return result;
}

/**
 * Pure builder (D1/D3). For every Decision without a revealed Blind Review it omits the sealed
 * `decision` columns (and marks the row), drops the `option_facts` rows of its Dilemma (sealed Facts)
 * and nulls the `reevaluation.justification` of its rows. Every exported table key is present.
 */
export function buildExportDocument(snapshot: ExportSnapshot, settings: ExportSettings, now: Date): ExportDocumentV1 {
  const revealed = new Set(snapshot.revealedDecisionIds);
  const { rows } = snapshot;
  const decisionSpec = specOf('decision');
  const reevaluationSpec = specOf('reevaluation');

  const unrevealedDecisionIds = new Set(
    rows.decision.map((row) => row.id as number).filter((id) => !revealed.has(id)),
  );
  const revealedDilemmaIds = new Set(
    rows.decision.filter((row) => revealed.has(row.id as number)).map((row) => row.dilemma_id as number),
  );
  // A committed Dilemma keeps its Facts sealed until its Decision is revealed.
  const withheldDilemmaIds = new Set(
    rows.dilemma
      .filter((row) => row.status === 'committed' && !revealedDilemmaIds.has(row.id as number))
      .map((row) => row.id as number),
  );
  const dilemmaOfOption = new Map(rows.option.map((row) => [row.id as number, row.dilemma_id as number]));

  const raw = {} as Record<ExportTableName, ExportRow[]>;
  for (const spec of EXPORT_TABLES) {
    const all = [...spec.exported, ...spec.sealed];
    raw[spec.table] = rows[spec.table].map((row) => pick(row, all));
  }

  const tables: ExportDocumentV1['tables'] = {
    ...raw,
    decision: rows.decision.map((row): ExportedDecisionRow =>
      unrevealedDecisionIds.has(row.id as number)
        ? { ...pick(row, decisionSpec.exported), sealedReasoning: WITHHELD_MARKER }
        : { ...pick(row, [...decisionSpec.exported, ...decisionSpec.sealed]), sealedReasoning: 'included' },
    ),
    option_facts: raw.option_facts.filter(
      (row) => !withheldDilemmaIds.has(dilemmaOfOption.get(row.option_id as number) ?? -1),
    ),
    reevaluation: raw.reevaluation.map((row) => {
      if (!unrevealedDecisionIds.has(row.decision_id as number)) return row;
      const reduced: ExportRow = { ...row };
      for (const column of reevaluationSpec.sealed) reduced[column] = null;
      return reduced;
    }),
  };

  return {
    format: EXPORT_FORMAT,
    formatVersion: EXPORT_FORMAT_VERSION,
    dbSchemaVersion: snapshot.dbSchemaVersion,
    exportedAt: now.toISOString(),
    withheldDecisionCount: unrevealedDecisionIds.size,
    settings,
    tables,
  };
}

/** File name with the Clock's UTC date and no user content (D6). */
export function exportFileName(now: Date): string {
  return `antifragileai-export-${now.toISOString().slice(0, 10)}.json`;
}

/** What the confirmation screen needs before exporting (D7). */
export async function loadExportPreview(db: SqlDatabase): Promise<{ withheldDecisionCount: number }> {
  return { withheldDecisionCount: await countWithheldDecisions(db) };
}

async function loadExportSettings(): Promise<ExportSettings> {
  const entries = new Map(await AsyncStorage.multiGet([...EXPORTED_STORAGE_KEYS]));
  return {
    languagePreference: entries.get('antifragile.languagePreference') ?? null,
    disclaimerAcceptance: entries.get('antifragile.disclaimerAcceptance') ?? null,
    betaEventsConsent: entries.get('antifragile.betaEventsConsent') ?? null,
  };
}

function fail(code: 'share_unavailable' | 'export_failed'): never {
  if (__DEV__) {
    // Only the code: never the original error nor content.
    console.warn(`[privacy] export failed: ${code}`);
  }
  throw new ExportDataError(code);
}

export interface ExportAllDataInput {
  db: SqlDatabase;
  clock: Clock;
  /** Translated share-sheet title (`exportData.shareDialogTitle`). */
  dialogTitle: string;
  sink?: ExportSink;
}

/**
 * Exports everything on the user's explicit action: checks the share sheet is available
 * (`share_unavailable`, nothing is written), reads the snapshot and the settings, empties the export
 * directory and hands the file to the sink. Any other failure is `export_failed`, without content.
 */
export async function exportAllData({
  db,
  clock,
  dialogTitle,
  sink = getExportSink(),
}: ExportAllDataInput): Promise<{ fileName: string; withheldDecisionCount: number }> {
  let available = false;
  try {
    available = await sink.isAvailable();
  } catch {
    fail('export_failed');
  }
  if (!available) fail('share_unavailable');

  try {
    const now = clock.now();
    const snapshot = await readExportSnapshot(db);
    const document = buildExportDocument(snapshot, await loadExportSettings(), now);
    const fileName = exportFileName(now);
    const contents = JSON.stringify(document, null, 2);
    await sink.clear();
    await sink.share({ fileName, contents, mimeType: 'application/json', dialogTitle });
    return { fileName, withheldDecisionCount: document.withheldDecisionCount };
  } catch {
    return fail('export_failed');
  }
}
