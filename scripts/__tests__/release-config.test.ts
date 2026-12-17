/// <reference types="node" />
// Release build guard (`release-build-config`): app identity, remote versioning, EAS profiles,
// development client, iOS privacy manifest coverage, export compliance, generated launcher/splash
// assets pinned to the theme tokens, and the native platform levels of the installed React Native.
// See `docs/release-builds.md` and `CONSTRAINTS.md`.
import { execFileSync } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { inflateSync } from 'zlib';

import { colors } from '@/theme';

type Json = Record<string, any>;

const ROOT = path.resolve(__dirname, '../..');
const NODE_MODULES = path.join(ROOT, 'node_modules');
const ASSETS_DIR = path.join(ROOT, 'assets', 'images');
const GENERATOR = path.join(ROOT, 'scripts', 'generate-app-assets.mjs');

const APP_ID = 'com.antifragileai.app';
const MIN_TARGET_SDK = 36; // Google Play target API level (SR-30).
const MIN_IOS_VERSION = 13; // App Store minimum deployment target (SR-26).
const MIN_XCODE_MAJOR = 26; // App Store build toolchain (SR-26).
const CATEGORY_PREFIX = 'NSPrivacyAccessedAPICategory';

/** Generated files: size (square, px) and PNG colour type (2 = RGB opaque, 6 = RGBA). */
const GENERATED_ASSETS: Record<string, { size: number; colorType: number }> = {
  'icon.png': { size: 1024, colorType: 2 },
  'android-icon-foreground.png': { size: 1024, colorType: 6 },
  'android-icon-monochrome.png': { size: 1024, colorType: 6 },
  'splash-icon.png': { size: 1024, colorType: 6 },
  'favicon.png': { size: 48, colorType: 2 },
};

function readJson(file: string): Json {
  return JSON.parse(fs.readFileSync(path.join(ROOT, file), 'utf8')) as Json;
}

const expo = (): Json => readJson('app.json').expo as Json;
const eas = (): Json => readJson('eas.json');

// ---------- PNG ----------

type Png = { width: number; height: number; colorType: number; header: Buffer; pixels: Buffer };

function readPng(file: string): Png {
  const bytes = fs.readFileSync(file);
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  if (!bytes.subarray(0, 8).equals(signature)) throw new Error(`${file} is not a PNG`);
  let offset = 8;
  let header: Buffer | null = null;
  const data: Buffer[] = [];
  while (offset < bytes.length) {
    const length = bytes.readUInt32BE(offset);
    const type = bytes.toString('ascii', offset + 4, offset + 8);
    const body = bytes.subarray(offset + 8, offset + 8 + length);
    if (type === 'IHDR') header = Buffer.from(body);
    if (type === 'IDAT') data.push(body);
    offset += 12 + length;
  }
  if (!header) throw new Error(`${file} has no IHDR`);
  return {
    width: header.readUInt32BE(0),
    height: header.readUInt32BE(4),
    colorType: header[9],
    header,
    pixels: inflateSync(Buffer.concat(data)),
  };
}

// ---------- Privacy manifests ----------

/** `Category/Reason` pairs declared in a `PrivacyInfo.xcprivacy` (innermost `<dict>` blocks). */
function manifestPairs(source: string): string[] {
  const pairs: string[] = [];
  for (const [, dict] of source.matchAll(/<dict>((?:(?!<dict>)[\s\S])*?)<\/dict>/g)) {
    const category = /<key>NSPrivacyAccessedAPIType<\/key>\s*<string>([^<]+)<\/string>/.exec(dict);
    const reasons = /<key>NSPrivacyAccessedAPITypeReasons<\/key>\s*<array>([\s\S]*?)<\/array>/.exec(
      dict,
    );
    if (!category || !reasons) continue;
    for (const [, reason] of reasons[1].matchAll(/<string>([^<]+)<\/string>/g)) {
      pairs.push(`${category[1].trim().replace(CATEGORY_PREFIX, '')}/${reason.trim()}`);
    }
  }
  return pairs;
}

function walkManifests(dir: string, found: string[]): void {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (entry.name === 'node_modules' || entry.name.startsWith('.')) continue;
      walkManifests(path.join(dir, entry.name), found);
    } else if (entry.name === 'PrivacyInfo.xcprivacy') {
      found.push(path.join(dir, entry.name));
    }
  }
}

/** Manifests of the installed iOS dependencies: `<pkg>/ios`, `@scope/<pkg>/ios`, React Native. */
function dependencyManifests(): string[] {
  const packages: string[] = [];
  for (const entry of fs.readdirSync(NODE_MODULES, { withFileTypes: true })) {
    if (!entry.isDirectory() || entry.name.startsWith('.')) continue;
    if (entry.name.startsWith('@')) {
      for (const scoped of fs.readdirSync(path.join(NODE_MODULES, entry.name))) {
        packages.push(path.join(NODE_MODULES, entry.name, scoped));
      }
    } else if (entry.name !== 'react-native') {
      packages.push(path.join(NODE_MODULES, entry.name));
    }
  }
  const found = packages
    .map((dir) => path.join(dir, 'ios', 'PrivacyInfo.xcprivacy'))
    .filter((file) => fs.existsSync(file));
  walkManifests(path.join(NODE_MODULES, 'react-native'), found);
  return found;
}

function declaredPairs(): string[] {
  const types = (expo().ios?.privacyManifests?.NSPrivacyAccessedAPITypes ?? []) as Json[];
  return types.flatMap((type) =>
    (type.NSPrivacyAccessedAPITypeReasons as string[]).map(
      (reason) => `${String(type.NSPrivacyAccessedAPIType).replace(CATEGORY_PREFIX, '')}/${reason}`,
    ),
  );
}

// ---------- EAS ----------

/** Profile with its `extends` chain merged (one level deep per platform, as EAS does). */
function resolveProfile(profiles: Json, name: string, seen: string[] = []): Json {
  const profile = profiles[name] as Json | undefined;
  if (!profile) throw new Error(`eas.json has no "${name}" build profile`);
  if (seen.includes(name)) throw new Error(`eas.json extends cycle at "${name}"`);
  const base = profile.extends ? resolveProfile(profiles, profile.extends, [...seen, name]) : {};
  return {
    ...base,
    ...profile,
    ios: { ...(base.ios ?? {}), ...(profile.ios ?? {}) },
    android: { ...(base.android ?? {}), ...(profile.android ?? {}) },
  };
}

function versionMajor(text: string): number {
  return Number.parseInt(text.split('.')[0], 10);
}

// ---------- Tests ----------

describe('app identity (D1)', () => {
  it('uses com.antifragileai.app as iOS bundle identifier and Android package', () => {
    expect(expo().ios?.bundleIdentifier).toBe(APP_ID);
    expect(expo().android?.package).toBe(APP_ID);
  });
});

describe('versioning (D2)', () => {
  it('keeps a semver marketing version and no local build numbers', () => {
    const config = expo();
    expect(config.version).toMatch(/^\d+\.\d+\.\d+$/);
    expect(config.ios?.buildNumber).toBeUndefined();
    expect(config.android?.versionCode).toBeUndefined();
    expect(config.runtimeVersion).toBeUndefined();
  });
});

describe('EAS build profiles (eas.json, D2/D3)', () => {
  it('takes build numbers from EAS and pins a minimum eas-cli major', () => {
    expect(eas().cli?.appVersionSource).toBe('remote');
    expect(eas().cli?.version).toMatch(/^>= \d+\.0\.0$/);
  });

  it('has development, preview and production profiles as specified', () => {
    const profiles = eas().build as Json;
    const development = resolveProfile(profiles, 'development');
    expect(development.developmentClient).toBe(true);
    expect(development.distribution).toBe('internal');
    expect(development.android.buildType).toBe('apk');
    expect(development.ios.simulator).toBe(true);

    const device = resolveProfile(profiles, 'development-device');
    expect(device.developmentClient).toBe(true);
    expect(device.ios.simulator).toBe(false);

    const preview = resolveProfile(profiles, 'preview');
    expect(preview.distribution).toBe('internal');
    expect(preview.android.buildType).toBe('apk');

    const production = resolveProfile(profiles, 'production');
    expect(production.autoIncrement).toBe(true);
    expect(production.developmentClient).toBeUndefined();
    expect(production.distribution).toBeUndefined();
  });

  it(`builds every iOS profile with Xcode ${MIN_XCODE_MAJOR} or later (SR-26)`, () => {
    const profiles = eas().build as Json;
    for (const name of Object.keys(profiles)) {
      const image = resolveProfile(profiles, name).ios.image as string | undefined;
      const xcode = image ? /xcode-(\d+)/.exec(image) : null;
      const ok = image === 'latest' || (xcode !== null && Number(xcode[1]) >= MIN_XCODE_MAJOR);
      expect({ profile: name, image, ok }).toEqual({ profile: name, image, ok: true });
    }
  });

  it('holds no endpoints, secrets or env values', () => {
    const source = fs.readFileSync(path.join(ROOT, 'eas.json'), 'utf8');
    expect(source).not.toMatch(/https?:\/\//);
    for (const [name, profile] of Object.entries(eas().build as Json)) {
      expect({ profile: name, env: (profile as Json).env }).toEqual({ profile: name, env: undefined });
    }
  });
});

describe('development client (D4)', () => {
  it('has expo-dev-client as a dependency', () => {
    expect(readJson('package.json').dependencies?.['expo-dev-client']).toBeDefined();
  });
});

describe('iOS privacy manifest (D7, SR-10)', () => {
  it('declares no tracking', () => {
    const manifest = expo().ios?.privacyManifests as Json;
    expect(manifest?.NSPrivacyTracking).toBe(false);
    expect(manifest?.NSPrivacyTrackingDomains).toEqual([]);
  });

  it('finds the required-reason manifests of the installed iOS dependencies', () => {
    expect(dependencyManifests().length).toBeGreaterThan(0);
  });

  it('covers every required-reason API declared by the installed dependencies', () => {
    const declared = new Set(declaredPairs());
    const required = new Set(
      dependencyManifests().flatMap((file) => manifestPairs(fs.readFileSync(file, 'utf8'))),
    );
    expect(required.size).toBeGreaterThan(0);
    const missing = [...required].filter((pair) => !declared.has(pair)).sort();
    expect(missing).toEqual([]);
  });
});

describe('export compliance (D8, SR-25)', () => {
  it('declares no non-exempt encryption', () => {
    expect(expo().ios?.config?.usesNonExemptEncryption).toBe(false);
  });
});

describe('launcher and splash assets (D5/D6)', () => {
  function referencedAssets(value: unknown, found: string[] = []): string[] {
    if (typeof value === 'string' && value.startsWith('./assets/')) found.push(value);
    else if (Array.isArray(value)) value.forEach((item) => referencedAssets(item, found));
    else if (value && typeof value === 'object') {
      Object.values(value).forEach((item) => referencedAssets(item, found));
    }
    return found;
  }

  it('references only existing, generated files from app.json', () => {
    const referenced = referencedAssets(expo());
    expect(referenced.length).toBeGreaterThan(0);
    for (const ref of referenced) {
      const file = path.join(ROOT, ref);
      expect({ ref, exists: fs.existsSync(file) }).toEqual({ ref, exists: true });
      expect({ ref, generated: path.basename(ref) in GENERATED_ASSETS }).toEqual({
        ref,
        generated: true,
      });
    }
  });

  it('has the expected sizes and colour types', () => {
    for (const [file, expected] of Object.entries(GENERATED_ASSETS)) {
      const png = readPng(path.join(ASSETS_DIR, file));
      expect({ file, size: [png.width, png.height], colorType: png.colorType }).toEqual({
        file,
        size: [expected.size, expected.size],
        colorType: expected.colorType,
      });
    }
  });

  it('uses the theme background for the adaptive icon and no template leftovers', () => {
    const config = expo();
    expect(config.android?.adaptiveIcon?.backgroundColor).toBe(colors.background);
    expect(config.android?.adaptiveIcon?.backgroundImage).toBeUndefined();
    expect(JSON.stringify(config)).not.toMatch(/#E6F4FE/i);
    expect(fs.existsSync(path.join(ASSETS_DIR, 'android-icon-background.png'))).toBe(false);
  });

  it('pins the generator colours to the theme tokens', () => {
    const source = fs.readFileSync(GENERATOR, 'utf8');
    expect(/const BACKGROUND = '(#[0-9a-fA-F]{6})'/.exec(source)?.[1]).toBe(colors.background);
    expect(/const PRIMARY = '(#[0-9a-fA-F]{6})'/.exec(source)?.[1]).toBe(colors.primary);
  });

  // Compares the decoded image (IHDR + inflated scanlines), not the compressed bytes: Node bundles
  // Chromium's zlib, whose deflate output may differ between Node versions and CPUs, while the
  // pixels are exactly reproducible everywhere.
  it('matches a fresh run of the generator pixel for pixel', () => {
    const out = fs.mkdtempSync(path.join(os.tmpdir(), 'antifragile-assets-'));
    try {
      execFileSync(process.execPath, [GENERATOR, '--out', out], { stdio: 'pipe' });
      expect(fs.readdirSync(out).sort()).toEqual(Object.keys(GENERATED_ASSETS).sort());
      for (const file of Object.keys(GENERATED_ASSETS)) {
        const fresh = readPng(path.join(out, file));
        const committed = readPng(path.join(ASSETS_DIR, file));
        expect({ file, header: committed.header.equals(fresh.header) }).toEqual({
          file,
          header: true,
        });
        expect({ file, pixels: committed.pixels.equals(fresh.pixels) }).toEqual({
          file,
          pixels: true,
        });
      }
    } finally {
      fs.rmSync(out, { recursive: true, force: true });
    }
  });
});

describe('native platform levels (D9, SR-26/SR-30)', () => {
  it(`targets Android API ${MIN_TARGET_SDK} or later`, () => {
    const toml = fs.readFileSync(
      path.join(NODE_MODULES, 'react-native', 'gradle', 'libs.versions.toml'),
      'utf8',
    );
    const targetSdk = /^targetSdk\s*=\s*"(\d+)"/m.exec(toml)?.[1];
    expect(targetSdk).toBeDefined();
    expect(Number(targetSdk)).toBeGreaterThanOrEqual(MIN_TARGET_SDK);
  });

  it(`supports iOS ${MIN_IOS_VERSION} or later as minimum deployment target`, () => {
    const helpers = fs.readFileSync(
      path.join(NODE_MODULES, 'react-native', 'scripts', 'cocoapods', 'helpers.rb'),
      'utf8',
    );
    const minIos = /def self\.min_ios_version_supported\s+return '([\d.]+)'/.exec(helpers)?.[1];
    expect(minIos).toBeDefined();
    expect(versionMajor(minIos as string)).toBeGreaterThanOrEqual(MIN_IOS_VERSION);
  });

  it('does not lower the levels through expo-build-properties', () => {
    const plugin = (expo().plugins as unknown[]).find(
      (entry) =>
        entry === 'expo-build-properties' ||
        (Array.isArray(entry) && entry[0] === 'expo-build-properties'),
    );
    const options = (Array.isArray(plugin) ? plugin[1] : {}) as Json;
    const targetSdk = options.android?.targetSdkVersion as number | undefined;
    const deploymentTarget = options.ios?.deploymentTarget as string | undefined;
    if (targetSdk !== undefined) expect(targetSdk).toBeGreaterThanOrEqual(MIN_TARGET_SDK);
    if (deploymentTarget !== undefined) {
      expect(versionMajor(deploymentTarget)).toBeGreaterThanOrEqual(MIN_IOS_VERSION);
    }
  });
});
