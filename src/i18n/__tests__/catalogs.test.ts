import { en } from '../locales/en';
import { es } from '../locales/es';

type Tree = { readonly [key: string]: string | Tree };

function flatten(tree: Tree, prefix = ''): Record<string, string> {
  return Object.entries(tree).reduce<Record<string, string>>((acc, [key, value]) => {
    const path = prefix ? `${prefix}.${key}` : key;
    return typeof value === 'string' ? { ...acc, [path]: value } : { ...acc, ...flatten(value, path) };
  }, {});
}

const placeholders = (text: string) => (text.match(/\{\{\s*[\w.]+\s*\}\}/g) ?? []).map((p) => p.replace(/\s/g, '')).sort();

const flatEs = flatten(es);
const flatEn = flatten(en);

describe('catálogos ES y EN', () => {
  it('tienen exactamente las mismas claves', () => {
    const esKeys = Object.keys(flatEs).sort();
    const enKeys = Object.keys(flatEn).sort();
    expect({ missingInEn: esKeys.filter((k) => !(k in flatEn)), missingInEs: enKeys.filter((k) => !(k in flatEs)) }).toEqual({
      missingInEn: [],
      missingInEs: [],
    });
    expect(esKeys.length).toBeGreaterThan(0);
  });

  it('ningún texto está vacío', () => {
    const empty = [
      ...Object.entries(flatEs).filter(([, v]) => v.trim() === '').map(([k]) => `es:${k}`),
      ...Object.entries(flatEn).filter(([, v]) => v.trim() === '').map(([k]) => `en:${k}`),
    ];
    expect(empty).toEqual([]);
  });

  it('cada clave usa los mismos placeholders {{x}} en ambos idiomas', () => {
    const mismatched = Object.keys(flatEs).filter(
      (key) => key in flatEn && placeholders(flatEs[key]).join() !== placeholders(flatEn[key]).join(),
    );
    expect(mismatched).toEqual([]);
  });
});
