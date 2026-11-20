/// <reference types="node" />
// Guarda: ningún texto de UI literal en `app/` y `src/` fuera de `src/i18n/`.
// Todo texto visible o accesible sale de `t('clave')` con la clave en `es.ts` y `en.ts`.
//
// Es una heurística por línea. Detecta:
//   (a) texto JSX entre etiquetas en la misma línea con alguna letra: `<Text>Hola</Text>`;
//   (b) literales de cadena con letras asignados a props/opciones de UI conocidas
//       (`title`, `label`, `headerTitle`, `tabBarLabel`, `accessibilityLabel`,
//       `accessibilityHint`, `placeholder`): `title: 'Activas'`, `label="Hola"`.
// Límites conocidos: no ve texto JSX partido en varias líneas, cadenas pasadas a props con
// otros nombres, ni plantillas construidas en variables. Los comentarios `//` y ` * ` se ignoran.
import fs from 'fs';
import path from 'path';

const ROOT = path.resolve(__dirname, '../../..');
const SCANNED_DIRS = ['app', 'src'];
const EXCLUDED = [path.join(ROOT, 'src', 'i18n')];

// (a) `>` que cierra una etiqueta (no `=>`), texto sin llaves ni etiquetas con una letra, y `<`.
const JSX_TEXT = /(?<![=-])>[^<>{}]*\p{L}[^<>{}]*</u;
// (b) prop/opción de UI con un literal de cadena que contiene letras.
const UI_PROP_LITERAL =
  /\b(title|label|headerTitle|tabBarLabel|accessibilityLabel|accessibilityHint|placeholder)\s*[:=]\s*\{?\s*['"`][^'"`]*\p{L}/u;
const COMMENT_LINE = /^\s*(\/\/|\*|\/\*)/;

function sourceFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === '__tests__' || EXCLUDED.includes(full)) return [];
      return sourceFiles(full);
    }
    return /\.tsx?$/.test(entry.name) ? [full] : [];
  });
}

function findHardcodedUiStrings(files: string[]): string[] {
  return files.flatMap((file) =>
    fs
      .readFileSync(file, 'utf8')
      .split(/\r?\n/)
      .flatMap((line, i) =>
        !COMMENT_LINE.test(line) && (JSX_TEXT.test(line) || UI_PROP_LITERAL.test(line))
          ? [`${path.relative(ROOT, file)}:${i + 1}: ${line.trim()}`]
          : [],
      ),
  );
}

describe('texto de UI literal', () => {
  it('no hay texto de UI literal en app/ y src/ fuera de src/i18n/', () => {
    const files = SCANNED_DIRS.flatMap((dir) => sourceFiles(path.join(ROOT, dir)));
    expect(files.length).toBeGreaterThan(0);
    expect(findHardcodedUiStrings(files)).toEqual([]);
  });

  it.each([
    ['<Text>Hola</Text>', true],
    ["title: 'Activas',", true],
    ['<PrimaryButton label="Plantear" />', true],
    ["accessibilityLabel={'Cerrar'}", true],
    ["<Text>{t('placeholder.body')}</Text>", false],
    ["options={{ title: t('settings.title') }}", false],
    ['const noIcon = () => <View />;', false],
    ["// <Text>Comentario</Text>", false],
  ])('heurística: %s -> %s', (line, flagged) => {
    expect(!COMMENT_LINE.test(line) && (JSX_TEXT.test(line) || UI_PROP_LITERAL.test(line))).toBe(flagged);
  });
});
