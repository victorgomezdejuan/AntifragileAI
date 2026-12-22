// local-data-export: from Settings the user exports all their data as a JSON file through the system
// share sheet (fake sink), with the sealed reasoning of unrevealed Decisions withheld, in ES and EN, and
// without any network call. In-memory database with real migrations; data seeded through the real
// services with a fixed clock; the screens read `systemClock`, pinned to 2030-01-15.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { fireEvent, renderRouter, screen, waitFor } from 'expo-router/testing-library';

import { getDatabase, initDatabase, MIGRATIONS, resetDatabaseForTests } from '@/db';
import { i18n } from '@/i18n';
import { LANGUAGE_PREFERENCE_KEY } from '@/i18n/preferenceStorage';
import { createFixedClock, systemClock } from '@/lib/clock';
import { INSTALLATION_TOKEN_KEY } from '@/llm';
import { saveDisclaimerAcceptance } from '@/onboarding';
import { setExportSink, WITHHELD_MARKER, type ExportDocumentV1 } from '@/privacy';
import { expoExportSink } from '@/privacy/expoExportSink';
import { createFakeExportSink, type FakeExportSink } from '@/privacy/testing/fakeExportSink';
import { EXPORT_TEXT, seedExportData, UNREVEALED_SEALED } from '@/privacy/testing/seedExportData';
import '@/navigation/testing/preloadRoutes';

const SEED_START = new Date('2029-12-01T09:00:00.000Z');
const NOW = new Date('2030-01-15T10:00:00.000Z');
const TOKEN = 'install_token_FLOW_00000000000_0001';

const realFetch = global.fetch;
let fetchMock: jest.Mock;
let sink: FakeExportSink;
const spies: jest.SpyInstance[] = [];

beforeEach(async () => {
  resetDatabaseForTests();
  await AsyncStorage.clear();
  await i18n.changeLanguage('es');
  fetchMock = jest.fn(() => Promise.reject(new Error('offline')));
  global.fetch = fetchMock;
  spies.push(jest.spyOn(systemClock, 'now').mockReturnValue(NOW));
  spies.push(jest.spyOn(console, 'info').mockImplementation(() => undefined));
  spies.push(jest.spyOn(console, 'warn').mockImplementation(() => undefined));
  sink = createFakeExportSink();
  setExportSink(sink);
});

afterEach(async () => {
  expect(fetchMock).not.toHaveBeenCalled();
  global.fetch = realFetch;
  spies.splice(0).forEach((spy) => spy.mockRestore());
  setExportSink(expoExportSink);
  await getDatabase()
    .close()
    .catch(() => undefined);
  resetDatabaseForTests();
  await i18n.changeLanguage('es');
});

async function seed(language: 'es' | 'en' | null) {
  await saveDisclaimerAcceptance(0);
  if (language) await AsyncStorage.setItem(LANGUAGE_PREFERENCE_KEY, language);
  await AsyncStorage.setItem(INSTALLATION_TOKEN_KEY, TOKEN);
  return seedExportData(await initDatabase(), createFixedClock(SEED_START));
}

async function openExport(linkName: string) {
  await renderRouter('./app', { initialUrl: '/settings' });
  await fireEvent.press(await screen.findByRole('link', { name: linkName }));
  expect(screen).toHavePathname('/export-data');
  expect(await screen.findByTestId('export-data-screen')).toBeTruthy();
}

describe('local data export', () => {
  it('scenarios 1, 2 and 8 (EN): explains the file, shows the withheld note and shares the versioned JSON without network', async () => {
    const ids = await seed('en');
    await openExport('Export my data');

    expect(screen.getByText('A JSON file will be created with what AntifragileAI keeps on this device:')).toBeTruthy();
    expect(screen.getByText('Your Dilemmas, Options, Facts, Decisions, Assumptions and Reviews.')).toBeTruthy();
    expect(screen.getByText('Your Check-ins, Assumption changes and Reevaluations.')).toBeTruthy();
    expect(screen.getByText('Your language, the notice acceptance and your choice about anonymous events.')).toBeTruthy();
    expect(screen.getByText(/readable, unencrypted text\. The app does not upload it anywhere/)).toBeTruthy();
    expect(await screen.findByTestId('export-data-withheld')).toHaveTextContent(
      '1 Decision not revealed yet: its sealed reasoning is not included so the Blind Review stays blind.',
    );
    const confirm = screen.getByRole('button', { name: 'Export' });
    expect(confirm.props.accessibilityHint).toBe('Creates the file and opens the share menu');

    await fireEvent.press(confirm);

    expect(await screen.findByTestId('export-data-done')).toHaveTextContent('Done. If you saved it, the file is where you chose.');
    expect(screen).toHavePathname('/export-data');
    expect(sink.shared).toHaveLength(1);
    const file = sink.shared[0];
    expect(file).toMatchObject({
      fileName: 'antifragileai-export-2030-01-15.json',
      mimeType: 'application/json',
      dialogTitle: 'Export my AntifragileAI data',
    });
    const doc = JSON.parse(file.contents) as ExportDocumentV1;
    expect(doc).toMatchObject({
      format: 'antifragileai-export',
      formatVersion: 1,
      dbSchemaVersion: MIGRATIONS.length,
      exportedAt: NOW.toISOString(),
      withheldDecisionCount: 1,
    });
    for (const text of Object.values(EXPORT_TEXT)) {
      expect(file.contents).toContain(text);
    }
    for (const text of Object.values(UNREVEALED_SEALED)) {
      expect(file.contents).not.toContain(text);
    }
    expect(doc.tables.decision.find((row) => row.id === ids.unrevealedDecisionId)!.sealedReasoning).toBe(WITHHELD_MARKER);
    expect(doc.tables.decision.find((row) => row.id === ids.revealedDecisionId)).toMatchObject({
      sealedReasoning: 'included',
      success_criterion: EXPORT_TEXT.revealedCriterion,
    });
    expect(doc.tables.reevaluation).toEqual([expect.objectContaining({ action: 'maintain', justification: null })]);
    expect(doc.settings.languagePreference).toBe('en');
    expect(file.contents).not.toContain(TOKEN);
  });

  it('scenario 8 (ES): screen, button, note and share-sheet title in Spanish', async () => {
    await seed(null);
    await openExport('Exportar mis datos');

    expect(screen.getByText('Se creará un archivo JSON con lo que AntifragileAI guarda en este dispositivo:')).toBeTruthy();
    expect(await screen.findByTestId('export-data-withheld')).toHaveTextContent(
      '1 Decisión aún no revelada: su razonamiento sellado no se incluye para no romper la Revisión a ciegas.',
    );

    await fireEvent.press(screen.getByRole('button', { name: 'Exportar' }));

    expect(await screen.findByTestId('export-data-done')).toHaveTextContent('Listo. Si lo guardaste, el archivo está donde elegiste.');
    expect(sink.shared[0].dialogTitle).toBe('Exportar mis datos de AntifragileAI');
    expect((JSON.parse(sink.shared[0].contents) as ExportDocumentV1).settings.languagePreference).toBeNull();
  });

  it('scenario 2: without unrevealed Decisions there is no withheld note', async () => {
    await saveDisclaimerAcceptance(0);
    await initDatabase();
    await openExport('Exportar mis datos');

    await waitFor(() => expect(screen.getByRole('button', { name: 'Exportar' })).toBeEnabled());
    expect(screen.queryByTestId('export-data-withheld')).toBeNull();

    await fireEvent.press(screen.getByRole('button', { name: 'Exportar' }));
    await screen.findByTestId('export-data-done');
    expect((JSON.parse(sink.shared[0].contents) as ExportDocumentV1).withheldDecisionCount).toBe(0);
  });

  it('scenario 3: sharing unavailable -> message with live region, nothing written, button enabled again', async () => {
    await seed('en');
    sink.setAvailable(false);
    await openExport('Export my data');

    await fireEvent.press(screen.getByRole('button', { name: 'Export' }));

    const error = await screen.findByTestId('export-data-error');
    expect(error).toHaveTextContent('Sharing is not available on this device.');
    expect(error.props.accessibilityLiveRegion).toBe('polite');
    expect(sink.shared).toEqual([]);
    expect(sink.cleared()).toBe(0);
    expect(screen.getByTestId('export-data-confirm')).toBeEnabled();
  });

  it('scenario 4: failure while sharing -> generic error without content', async () => {
    await seed('en');
    spies.push(jest.spyOn(sink, 'share').mockRejectedValueOnce(new Error(`disk ${EXPORT_TEXT.revealedDilemma}`)));
    const warn = spies[2];
    await openExport('Export my data');

    await fireEvent.press(screen.getByRole('button', { name: 'Export' }));

    const error = await screen.findByTestId('export-data-error');
    expect(error).toHaveTextContent('Could not export. Try again.');
    expect(error).not.toHaveTextContent(/EXPORT-|disk/);
    expect(JSON.stringify(warn.mock.calls)).not.toContain('EXPORT-');
    expect(screen.getByTestId('export-data-confirm')).toBeEnabled();
  });

  it('cancel returns to Settings without exporting', async () => {
    await seed('en');
    await openExport('Export my data');

    await fireEvent.press(screen.getByRole('button', { name: 'Cancel' }));

    expect(screen).toHavePathname('/settings');
    expect(sink.shared).toEqual([]);
  });

  it('scenario 7: deep link to /export-data without an accepted disclaimer -> onboarding', async () => {
    await renderRouter('./app', { initialUrl: '/export-data' });

    expect(screen).toHavePathname('/onboarding');
    expect(screen.queryByTestId('export-data-screen')).toBeNull();
  });
});
