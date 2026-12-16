/// <reference types="node" />
// Boundary guard for local notifications (`checkin-reminders`, text-based like
// `llm-boundaries.test.ts`): `expo-notifications` is only imported in the adapter
// `src/notifications/expoNotificationScheduler.ts`; the rest of the app uses `NotificationScheduler`.
// This way `deleteAllData` (`cancelAll`) covers every scheduled notification.
import fs from 'fs';
import path from 'path';

const ROOT = path.resolve(__dirname, '../../..');
const ADAPTER = path.join(ROOT, 'src', 'notifications', 'expoNotificationScheduler.ts');

const IMPORT_SPECIFIER =
  /(?:\bimport\s[^'"]*?from\s*|\bimport\s*\(\s*|\bimport\s+|\bexport\s[^'"]*?from\s*|\brequire\s*\(\s*)['"]([^'"]+)['"]/g;

function sourceFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === '__tests__' || entry.name === 'node_modules' ? [] : sourceFiles(full);
    return /\.tsx?$/.test(entry.name) ? [full] : [];
  });
}

const importsOf = (file: string): string[] =>
  [...fs.readFileSync(file, 'utf8').matchAll(IMPORT_SPECIFIER)].map((match) => match[1]);

describe('src/notifications boundaries', () => {
  const files = [...sourceFiles(path.join(ROOT, 'app')), ...sourceFiles(path.join(ROOT, 'src'))];

  it('scans app/ and src/', () => {
    expect(files.length).toBeGreaterThan(50);
    expect(files).toContain(ADAPTER);
  });

  it('expo-notifications is only imported in the adapter', () => {
    const offenders = files
      .filter((file) => file !== ADAPTER)
      .filter((file) => importsOf(file).some((specifier) => specifier === 'expo-notifications' || specifier.startsWith('expo-notifications/')))
      .map((file) => path.relative(ROOT, file));
    expect(offenders).toEqual([]);
    expect(importsOf(ADAPTER)).toContain('expo-notifications');
  });

  it('the adapter does not request push tokens or use the network', () => {
    const source = fs.readFileSync(ADAPTER, 'utf8');
    for (const forbidden of ['getExpoPushTokenAsync', 'getDevicePushTokenAsync', 'fetch(']) {
      expect(source).not.toContain(forbidden);
    }
  });
});
