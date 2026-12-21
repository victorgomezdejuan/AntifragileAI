/// <reference types="node" />
// local-data-export: export service (node:sqlite with real migrations, data seeded through the real
// services, in-memory AsyncStorage, fake export sink, fixed Clock). D1 (withheld Sealed Reasoning),
// D3 (versioned document), D4 (storage keys), D6 (file name, clear before share), D7 (error codes).
import AsyncStorage from '@react-native-async-storage/async-storage';
import fs from 'fs';
import path from 'path';

import { DATABASE_NAME, EXPORT_TABLES, MIGRATIONS, readExportSnapshot, runMigrations, type SqlDatabase } from '@/db';
import { createNodeSqliteDatabase } from '@/db/testing/nodeSqliteDatabase';
import { LANGUAGE_PREFERENCE_KEY } from '@/i18n/preferenceStorage';
import { createFixedClock, type FixedClock } from '@/lib/clock';
import { INSTALLATION_TOKEN_KEY } from '@/llm';
import { recordBlindReview } from '@/review';
import { DISCLAIMER_ACCEPTANCE_KEY, saveDisclaimerAcceptance } from '@/onboarding';
import { BETA_EVENTS_CONSENT_KEY, BETA_EVENTS_ID_KEY } from '@/telemetry';

import {
  buildExportDocument,
  EXCLUDED_STORAGE_KEYS,
  EXPORT_FORMAT_VERSION,
  EXPORTED_STORAGE_KEYS,
  exportAllData,
  ExportDataError,
  exportFileName,
  loadExportPreview,
  WITHHELD_MARKER,
  type ExportDocumentV1,
} from '..';
import { createFakeExportSink, type FakeExportSink } from '../testing/fakeExportSink';
import { EXPORT_TEXT, seedExportData, UNREVEALED_SEALED } from '../testing/seedExportData';

const START = new Date('2029-12-01T09:00:00.000Z');
const EXPORT_AT = new Date('2030-01-15T10:00:00.000Z');
const TOKEN = 'install_token_EXPORT_0000000000_0001';
const BETA_ID = 'beta_id_EXPORT_0001';

let db: SqlDatabase;
let clock: FixedClock;
let sink: FakeExportSink;
const spies: jest.SpyInstance[] = [];

beforeEach(async () => {
  await AsyncStorage.clear();
  db = await createNodeSqliteDatabase(':memory:');
  await runMigrations(db);
  clock = createFixedClock(START);
  sink = createFakeExportSink();
  spies.push(jest.spyOn(console, 'warn').mockImplementation(() => undefined));
});

afterEach(async () => {
  spies.splice(0).forEach((spy) => spy.mockRestore());
  await db.close();
});

async function seedSettings() {
  await AsyncStorage.setItem(LANGUAGE_PREFERENCE_KEY, 'en');
  await saveDisclaimerAcceptance(0);
  await AsyncStorage.setItem(BETA_EVENTS_CONSENT_KEY, 'granted-test');
  await AsyncStorage.setItem(INSTALLATION_TOKEN_KEY, TOKEN);
  await AsyncStorage.setItem(BETA_EVENTS_ID_KEY, BETA_ID);
}

async function exportNow(): Promise<{ doc: ExportDocumentV1; contents: string }> {
  clock.set(EXPORT_AT);
  await exportAllData({ db, clock, sink, dialogTitle: 'Export my AntifragileAI data' });
  expect(sink.shared).toHaveLength(1);
  const { contents } = sink.shared[0];
  return { doc: JSON.parse(contents) as ExportDocumentV1, contents };
}

describe('exportAllData', () => {
  it('scenario 1: versioned document with every table, revealed reasoning included and unrevealed reasoning withheld (D1)', async () => {
    const ids = await seedExportData(db, clock);
    await seedSettings();

    const { doc, contents } = await exportNow();

    expect(sink.shared[0]).toEqual({
      fileName: 'antifragileai-export-2030-01-15.json',
      contents,
      mimeType: 'application/json',
      dialogTitle: 'Export my AntifragileAI data',
    });
    expect(doc).toMatchObject({
      format: 'antifragileai-export',
      formatVersion: 1,
      dbSchemaVersion: MIGRATIONS.length,
      exportedAt: '2030-01-15T10:00:00.000Z',
      withheldDecisionCount: 1,
    });
    expect(Object.keys(doc.tables).sort()).toEqual(EXPORT_TABLES.map((spec) => spec.table).sort());
    // Every Dilemma and Option, the revealed reasoning, the Actual Outcome and the reflection.
    for (const text of Object.values(EXPORT_TEXT)) {
      expect(contents).toContain(text);
    }
    // Nothing sealed of the unrevealed Decision: criterion, Facts (L_max, Upside), Experiment, justification.
    for (const text of Object.values(UNREVEALED_SEALED)) {
      expect(contents).not.toContain(text);
    }

    const revealed = doc.tables.decision.find((row) => row.id === ids.revealedDecisionId)!;
    expect(revealed).toMatchObject({ sealedReasoning: 'included', success_criterion: EXPORT_TEXT.revealedCriterion, initial_confidence: 70 });
    expect(typeof revealed.sealed_facts_json).toBe('string');
    expect(typeof revealed.sealed_evaluation_json).toBe('string');

    const unrevealed = doc.tables.decision.find((row) => row.id === ids.unrevealedDecisionId)!;
    expect(unrevealed.sealedReasoning).toBe(WITHHELD_MARKER);
    for (const column of EXPORT_TABLES.find((spec) => spec.table === 'decision')!.sealed) {
      expect(unrevealed).not.toHaveProperty(column);
    }
    expect(unrevealed).toMatchObject({ dilemma_id: ids.unrevealedDilemmaId, reversibility_class: 'canica' });

    // No option_facts rows for the unrevealed Dilemma; the evaluated and revealed Dilemmas keep theirs.
    const optionDilemma = new Map(doc.tables.option.map((row) => [row.id, row.dilemma_id]));
    const factsDilemmas = new Set(doc.tables.option_facts.map((row) => optionDilemma.get(row.option_id)));
    expect(factsDilemmas.has(ids.unrevealedDilemmaId)).toBe(false);
    expect(factsDilemmas.has(ids.evaluatedId)).toBe(true);
    expect(contents).toContain(EXPORT_TEXT.evaluatedLMax);
    expect(contents).toContain(EXPORT_TEXT.revealedLMax);

    // D2: Assumptions and logs of the unrevealed Decision are exported; the justification is nulled.
    expect(doc.tables.assumption.map((row) => row.text)).toContain(EXPORT_TEXT.unrevealedAssumption);
    expect(doc.tables.assumption_change).toEqual([expect.objectContaining({ from_state: 'intact', to_state: 'broken', source: 'checkin' })]);
    expect(doc.tables.checkin).toEqual([expect.objectContaining({ decision_id: ids.unrevealedDecisionId, changed_count: 1 })]);
    expect(doc.tables.reevaluation).toEqual([
      expect.objectContaining({ decision_id: ids.unrevealedDecisionId, action: 'maintain', justification: null }),
    ]);
    expect(doc.tables.process_reflection).toEqual([
      expect.objectContaining({ decision_id: ids.revealedDecisionId, alternatives: EXPORT_TEXT.revealedReflection, attribution: 'mixed' }),
    ]);
    expect(doc.tables.dilemma.map((row) => row.status).sort()).toEqual(['committed', 'committed', 'draft', 'evaluated']);

    // D4: settings exported raw; technical identifiers never.
    expect(doc.settings).toEqual({
      languagePreference: 'en',
      disclaimerAcceptance: await AsyncStorage.getItem(DISCLAIMER_ACCEPTANCE_KEY),
      betaEventsConsent: 'granted-test',
    });
    expect(contents).not.toContain(TOKEN);
    expect(contents).not.toContain(BETA_ID);
    expect(contents).not.toContain('installationToken');
    expect(contents).not.toContain('betaEventsId');

    // D6: the export directory is emptied before sharing; the file stays afterwards.
    expect(sink.cleared()).toBe(1);
    expect(sink.stored().map((file) => file.fileName)).toEqual(['antifragileai-export-2030-01-15.json']);
  });

  it('D1 by reveal, not by recording: a recorded but unrevealed Review keeps the reasoning withheld; the snapshot writes nothing', async () => {
    const ids = await seedExportData(db, clock);
    await recordBlindReview(db, clock, ids.unrevealedDecisionId, {
      actualOutcome: 'Recorded but not revealed',
      fulfillment: 'partial',
      actualLoss: 'none',
      unexpectedGain: true,
      shocks: [],
    });
    const before = await db.getAll('SELECT * FROM decision ORDER BY id');

    const { doc } = await exportNow();

    expect(doc.tables.decision.find((row) => row.id === ids.unrevealedDecisionId)!.sealedReasoning).toBe(WITHHELD_MARKER);
    expect(doc.withheldDecisionCount).toBe(1);
    expect(doc.tables.blind_review.find((row) => row.decision_id === ids.unrevealedDecisionId)).toMatchObject({
      actual_outcome: 'Recorded but not revealed',
      revealed_at: null,
    });
    expect(await db.getAll('SELECT * FROM decision ORDER BY id')).toEqual(before);
  });

  it('the JSON round-trips and uses DB column names with raw values', async () => {
    await seedExportData(db, clock);

    const { doc, contents } = await exportNow();

    expect(JSON.stringify(doc, null, 2)).toBe(contents);
    expect(doc.formatVersion).toBe(EXPORT_FORMAT_VERSION);
    expect(typeof doc.tables.dilemma[0].created_at).toBe('number');
    expect(Object.keys(doc.tables.option[0]).sort()).toEqual(
      [...EXPORT_TABLES.find((spec) => spec.table === 'option')!.exported].sort(),
    );
  });

  it('scenario 5: empty database: every table key with an empty array, no withheld Decisions', async () => {
    const { doc } = await exportNow();

    expect(doc.withheldDecisionCount).toBe(0);
    expect(Object.keys(doc.tables).sort()).toEqual(EXPORT_TABLES.map((spec) => spec.table).sort());
    expect(Object.values(doc.tables).every((rows) => Array.isArray(rows) && rows.length === 0)).toBe(true);
    expect(doc.settings).toEqual({ languagePreference: null, disclaimerAcceptance: null, betaEventsConsent: null });
    await expect(loadExportPreview(db)).resolves.toEqual({ withheldDecisionCount: 0 });
  });

  it('scenario 3: sharing unavailable -> share_unavailable, nothing written or cleared', async () => {
    await seedExportData(db, clock);
    sink.setAvailable(false);

    const error = await exportAllData({ db, clock, sink, dialogTitle: 'x' }).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(ExportDataError);
    expect(error).toMatchObject({ code: 'share_unavailable', message: 'share_unavailable' });
    expect(sink.shared).toEqual([]);
    expect(sink.cleared()).toBe(0);
  });

  it.each([
    ['share', (s: FakeExportSink) => jest.spyOn(s, 'share').mockRejectedValueOnce(new Error(`disk ${EXPORT_TEXT.revealedDilemma}`))],
    ['clear', (s: FakeExportSink) => jest.spyOn(s, 'clear').mockRejectedValueOnce(new Error(`disk ${EXPORT_TEXT.revealedDilemma}`))],
    ['isAvailable', (s: FakeExportSink) => jest.spyOn(s, 'isAvailable').mockRejectedValueOnce(new Error(`disk ${EXPORT_TEXT.revealedDilemma}`))],
  ] as const)('scenario 4: if %s throws -> export_failed with no content in the error or the log', async (_name, breakSink) => {
    await seedExportData(db, clock);
    spies.push(breakSink(sink));
    const warn = spies[0];

    const error = (await exportAllData({ db, clock, sink, dialogTitle: 'x' }).catch((e: unknown) => e)) as ExportDataError;

    expect(error).toBeInstanceOf(ExportDataError);
    expect(error.code).toBe('export_failed');
    const serialized = `${error.message} ${String(error)} ${JSON.stringify(error)} ${error.stack ?? ''} ${JSON.stringify(warn.mock.calls)}`;
    expect(serialized).not.toContain('EXPORT-');
    expect(serialized).not.toContain('disk');
    expect(error.message).toBe('export_failed');
  });

  it('Clock: exportedAt and the file name come from the injected clock', async () => {
    clock.set(new Date('2031-06-30T23:59:59.000Z'));
    await exportAllData({ db, clock, sink, dialogTitle: 'x' });

    expect(sink.shared[0].fileName).toBe('antifragileai-export-2031-06-30.json');
    expect((JSON.parse(sink.shared[0].contents) as ExportDocumentV1).exportedAt).toBe('2031-06-30T23:59:59.000Z');
    expect(exportFileName(new Date('2030-01-15T00:00:00.000Z'))).toBe('antifragileai-export-2030-01-15.json');
  });

  it('loadExportPreview counts the Decisions whose reasoning is withheld', async () => {
    await seedExportData(db, clock);
    await expect(loadExportPreview(db)).resolves.toEqual({ withheldDecisionCount: 1 });
  });

  it('buildExportDocument is pure and filters by the reveal set', async () => {
    const ids = await seedExportData(db, clock);
    const snapshot = await readExportSnapshot(db);
    const settings = { languagePreference: null, disclaimerAcceptance: null, betaEventsConsent: null };

    const allRevealed = buildExportDocument(
      { ...snapshot, revealedDecisionIds: [ids.revealedDecisionId, ids.unrevealedDecisionId] },
      settings,
      EXPORT_AT,
    );
    expect(allRevealed.withheldDecisionCount).toBe(0);
    expect(JSON.stringify(allRevealed)).toContain(UNREVEALED_SEALED.criterion);
    expect(buildExportDocument(snapshot, settings, EXPORT_AT)).toEqual(buildExportDocument(snapshot, settings, EXPORT_AT));
  });
});

/** `'antifragile.<name>'` literals in production code of `src/` and `app/` (tests and helpers excluded). */
function storageKeyLiterals(): Map<string, string[]> {
  const root = path.resolve(__dirname, '../../..');
  const found = new Map<string, string[]>();
  const walk = (dir: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (entry.name === '__tests__' || entry.name === 'testing') continue;
        walk(full);
      } else if (/\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name)) {
        const source = fs.readFileSync(full, 'utf8');
        for (const match of source.matchAll(/['"`](antifragile\.[A-Za-z]+)['"`]/g)) {
          found.set(match[1], [...(found.get(match[1]) ?? []), path.relative(root, full)]);
        }
      }
    }
  };
  walk(path.join(root, 'src'));
  walk(path.join(root, 'app'));
  return found;
}

describe('storage keys (D4)', () => {
  it('every antifragile.* key literal in production code is exported or excluded, exactly once', () => {
    const keys = [...storageKeyLiterals().keys()].filter((key) => key !== DATABASE_NAME).sort();
    const exported: readonly string[] = EXPORTED_STORAGE_KEYS;
    const excluded: readonly string[] = EXCLUDED_STORAGE_KEYS;

    expect(keys.length).toBeGreaterThanOrEqual(5);
    for (const key of keys) {
      expect({ key, lists: Number(exported.includes(key)) + Number(excluded.includes(key)) }).toEqual({ key, lists: 1 });
    }
    expect([...exported, ...excluded].sort()).toEqual(keys);
  });

  it('the lists match the keys owned by each module', () => {
    expect(EXPORTED_STORAGE_KEYS).toEqual([LANGUAGE_PREFERENCE_KEY, DISCLAIMER_ACCEPTANCE_KEY, BETA_EVENTS_CONSENT_KEY]);
    expect(EXCLUDED_STORAGE_KEYS).toEqual([INSTALLATION_TOKEN_KEY, BETA_EVENTS_ID_KEY]);
  });
});
