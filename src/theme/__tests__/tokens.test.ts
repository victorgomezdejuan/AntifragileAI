/// <reference types="node" />
// Parity between `src/theme/tokens.ts` and the DESIGN.md front matter (binding source).
// The test reads the real file: there is no hand-written copy of the tokens here.
import fs from 'fs';
import path from 'path';
import { parse } from 'yaml';

import { fontMap } from '../fonts';
import { colors, components, radii, semantic, spacing, typography } from '../tokens';

type Yaml = Record<string, any>;

function readFrontMatter(): Yaml {
  const source = fs.readFileSync(path.resolve(__dirname, '../../../DESIGN.md'), 'utf8');
  const match = source.replace(/\r\n/g, '\n').match(/^---\n([\s\S]*?)\n---\n/);
  if (!match) throw new Error('DESIGN.md has no YAML front matter');
  return parse(match[1]) as Yaml;
}

const design = readFrontMatter();

const camel = (key: string) => key.replace(/-([a-z])/g, (_, c: string) => c.toUpperCase());
const px = (value: string | number) => {
  if (typeof value === 'number') return value;
  const m = /^(-?\d+(?:\.\d+)?)px$/.exec(value);
  if (!m) throw new Error(`invalid px value: ${value}`);
  return Number(m[1]);
};
const normalize = (value: string) => value.toLowerCase().replace(/\s+/g, '');

/** Resolves `{group.key}` references against the front matter. */
function resolveRef(value: unknown): unknown {
  if (typeof value !== 'string') return value;
  const m = /^\{([a-z]+)\.([A-Za-z0-9-]+)\}$/.exec(value);
  if (!m) return value;
  const resolved = design[m[1]]?.[m[2]];
  if (resolved === undefined) throw new Error(`unresolved reference: ${value}`);
  return resolveRef(resolved);
}

const WEIGHT_NAMES: Record<number, string> = { 400: 'Regular', 500: 'Medium', 600: 'SemiBold', 700: 'Bold' };
const loadedFontFor = (family: string, weight: number) =>
  `${family.replace(/\s+/g, '')}_${weight}${WEIGHT_NAMES[weight]}`;

describe('theme tokens vs DESIGN.md', () => {
  it('colors: same keys and values', () => {
    const expected = Object.fromEntries(
      Object.entries(design.colors as Record<string, string>).map(([k, v]) => [camel(k), normalize(v)]),
    );
    const actual = Object.fromEntries(Object.entries(colors).map(([k, v]) => [k, normalize(v)]));
    expect(actual).toEqual(expected);
  });

  it('semantic: resolved references', () => {
    const expected = Object.fromEntries(
      Object.entries(design.semantic as Record<string, string>).map(([k, v]) => [
        camel(k),
        normalize(resolveRef(v) as string),
      ]),
    );
    expect(Object.fromEntries(Object.entries(semantic).map(([k, v]) => [k, normalize(v)]))).toEqual(expected);
    expect(semantic).toEqual({ convex: '#4edea3', heuristic: '#ffb95f', ruin: '#ffb3ad' });
  });

  it('typography: same styles', () => {
    const designStyles = design.typography as Record<string, Yaml>;
    expect(Object.keys(typography).sort()).toEqual(Object.keys(designStyles).map(camel).sort());

    for (const [key, spec] of Object.entries(designStyles)) {
      const token = typography[camel(key) as keyof typeof typography];
      const fontSize = px(spec.fontSize);
      const em = spec.letterSpacing === undefined ? 0 : Number(/^(-?[\d.]+)em$/.exec(spec.letterSpacing)![1]);
      const expectedFont = loadedFontFor(spec.fontFamily, Number(spec.fontWeight));

      expect({ key, fontSize: token.fontSize, lineHeight: token.lineHeight, fontFamily: token.fontFamily }).toEqual({
        key,
        fontSize,
        lineHeight: px(spec.lineHeight),
        fontFamily: expectedFont,
      });
      expect(token.letterSpacing).toBeCloseTo(em * fontSize, 5);
      expect(Object.keys(fontMap)).toContain(expectedFont);
      // The weight lives in the family; never `fontWeight` together with a custom family.
      expect(token).not.toHaveProperty('fontWeight');
    }
  });

  it('monospaced labels use tabular-nums', () => {
    expect(typography.labelLg.fontVariant).toEqual(['tabular-nums']);
    expect(typography.labelMd.fontVariant).toEqual(['tabular-nums']);
  });

  it('rounded and spacing: equal numbers', () => {
    const expectedRadii = Object.fromEntries(
      Object.entries(design.rounded as Record<string, string>).map(([k, v]) => [camel(k), px(v)]),
    );
    const expectedSpacing = Object.fromEntries(
      Object.entries(design.spacing as Record<string, string>).map(([k, v]) => [camel(k), px(v)]),
    );
    expect(radii).toEqual(expectedRadii);
    expect(spacing).toEqual(expectedSpacing);
  });

  it('components: resolved references', () => {
    const designComponents = design.components as Record<string, Yaml>;
    expect(Object.keys(components).sort()).toEqual(Object.keys(designComponents).map(camel).sort());

    for (const [key, spec] of Object.entries(designComponents)) {
      const token = components[camel(key) as keyof typeof components] as Record<string, unknown>;
      for (const prop of ['backgroundColor', 'borderColor', 'textColor'] as const) {
        if (spec[prop] !== undefined) {
          expect({ key, prop, value: normalize(String(token[prop])) }).toEqual({
            key,
            prop,
            value: normalize(String(resolveRef(spec[prop]))),
          });
        }
      }
      if (spec.rounded !== undefined) {
        expect({ key, borderRadius: token.borderRadius }).toEqual({ key, borderRadius: px(resolveRef(spec.rounded) as string) });
      }
      if (spec.confirm !== undefined) {
        expect(token.confirmMs).toBe(Number(/(\d+)ms$/.exec(spec.confirm)![1]));
      }
      if (spec.fontStyle !== undefined) {
        const ref = /^\{typography\.([a-z-]+)\}$/.exec(spec.fontStyle)![1];
        expect(token.typography).toBe(typography[camel(ref) as keyof typeof typography]);
      }
      if (spec.fill !== undefined) {
        expect(token.fillOpacity).toBe(Number(/(\d+)%/.exec(spec.fill)![1]) / 100);
      }
      if (spec.stroke !== undefined) {
        expect(token.strokeOpacity).toBe(Number(/(\d+)%/.exec(spec.stroke)![1]) / 100);
      }
    }
    expect(components.chip.fillOpacity).toBe(0.12);
    expect(components.chip.strokeOpacity).toBe(0.25);
    expect(components.buttonVentana.confirmMs).toBe(1200);
  });
});

describe('theme accessibility', () => {
  it('no typography style goes below 11px', () => {
    for (const style of Object.values(typography)) {
      expect(style.fontSize).toBeGreaterThanOrEqual(11);
    }
  });

  const luminance = (hex: string) => {
    const channels = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
    const [r, g, b] = channels.map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const contrast = (a: string, b: string) => {
    const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
    return (hi + 0.05) / (lo + 0.05);
  };

  const pairs: [keyof typeof colors, keyof typeof colors][] = [
    ['onSurface', 'background'],
    ['onSurface', 'surfaceContainer'],
    ['onSurface', 'surfaceContainerHigh'],
    ['onSurfaceVariant', 'background'],
    ['onSurfaceVariant', 'surfaceContainer'],
    ['onSurfaceVariant', 'surfaceContainerHigh'],
    ['primary', 'background'],
    ['secondary', 'background'],
    ['tertiary', 'background'],
    ['onPrimary', 'primary'],
  ];

  it.each(pairs)('%s on %s has WCAG contrast >= 4.5:1', (fg, bg) => {
    expect(contrast(colors[fg], colors[bg])).toBeGreaterThanOrEqual(4.5);
  });
});
