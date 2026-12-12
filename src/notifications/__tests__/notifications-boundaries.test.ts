/// <reference types="node" />
// Guarda de fronteras de las notificaciones locales (`checkin-reminders`, por texto como
// `llm-boundaries.test.ts`): `expo-notifications` solo se importa en el adaptador
// `src/notifications/expoNotificationScheduler.ts`; el resto de la app usa `NotificationScheduler`.
// Así `deleteAllData` (`cancelAll`) cubre toda notificación programada.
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

describe('fronteras de src/notifications', () => {
  const files = [...sourceFiles(path.join(ROOT, 'app')), ...sourceFiles(path.join(ROOT, 'src'))];

  it('escanea app/ y src/', () => {
    expect(files.length).toBeGreaterThan(50);
    expect(files).toContain(ADAPTER);
  });

  it('expo-notifications solo se importa en el adaptador', () => {
    const offenders = files
      .filter((file) => file !== ADAPTER)
      .filter((file) => importsOf(file).some((specifier) => specifier === 'expo-notifications' || specifier.startsWith('expo-notifications/')))
      .map((file) => path.relative(ROOT, file));
    expect(offenders).toEqual([]);
    expect(importsOf(ADAPTER)).toContain('expo-notifications');
  });

  it('el adaptador no pide tokens de push ni usa red', () => {
    const source = fs.readFileSync(ADAPTER, 'utf8');
    for (const forbidden of ['getExpoPushTokenAsync', 'getDevicePushTokenAsync', 'fetch(']) {
      expect(source).not.toContain(forbidden);
    }
  });
});
