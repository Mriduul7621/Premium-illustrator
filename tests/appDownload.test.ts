import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import {
  APK_URL,
  APP_ORIGIN,
  compareVersions,
  downloadCardMode,
  isAndroidUserAgent,
  parseVersion,
  parseVersionConfig,
  resolveInstalledVersion,
  shouldForceUpdate,
} from '../src/lib/appDownload';
import {
  displayPercent,
  downloadUpdateWithFallback,
  isPluginMissingError,
  openSystemDownload,
  shouldFallbackToSystemDownload,
  updateErrorKind,
} from '../src/lib/inAppUpdate';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// Mahadi 2026-12-24: PremiumPulse Android app + mobile-web
// download push like Agent Hub; forced in-app update bottom
// bar. Decision logic pinned here.

const mobileWeb = {
  isNative: false,
  isStandalone: false,
  isNarrowViewport: true,
  isTouch: true,
  isAndroid: true,
  hasInstallPrompt: false,
};

test('download card: Android mobile web gets the APK card every visit', () => {
  assert.equal(downloadCardMode(mobileWeb), 'apk');
});

test('download card: never inside the installed app or PWA', () => {
  assert.equal(downloadCardMode({ ...mobileWeb, isNative: true }), null);
  assert.equal(downloadCardMode({ ...mobileWeb, isStandalone: true }), null);
});

test('download card: never on desktop (wide or non-touch)', () => {
  assert.equal(downloadCardMode({ ...mobileWeb, isNarrowViewport: false }), null);
  assert.equal(downloadCardMode({ ...mobileWeb, isTouch: false }), null);
});

test('download card: non-Android mobile falls back to PWA prompt only when offered', () => {
  assert.equal(downloadCardMode({ ...mobileWeb, isAndroid: false }), null);
  assert.equal(
    downloadCardMode({ ...mobileWeb, isAndroid: false, hasInstallPrompt: true }),
    'pwa',
  );
});

test('isAndroidUserAgent', () => {
  assert.equal(isAndroidUserAgent('Mozilla/5.0 (Linux; Android 14; Pixel 8)'), true);
  assert.equal(isAndroidUserAgent('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0)'), false);
  assert.equal(isAndroidUserAgent('Mozilla/5.0 (Windows NT 10.0; Win64; x64)'), false);
});

test('parseVersion / compareVersions fail open on garbage', () => {
  assert.deepEqual(parseVersion('0.1.0'), [0, 1, 0]);
  assert.deepEqual(parseVersion('v1.2'), [1, 2, 0]);
  assert.equal(parseVersion('latest'), null);
  assert.equal(parseVersion(12), null);
  assert.equal(compareVersions('0.1.0', '0.2.0'), -1);
  assert.equal(compareVersions('0.2.0', '0.2.0'), 0);
  assert.equal(compareVersions('1.0.0', '0.9.9'), 1);
  assert.equal(compareVersions('x', '0.1.0'), null);
});

test('parseVersionConfig validates shape and builds cache-busted URL', () => {
  const cfg = parseVersionConfig({
    apk: '/downloads/premiumpulse-release.apk',
    version: '0.2.0',
    minVersion: '0.1.0',
    sizeBytes: 12345,
    sha256: 'a'.repeat(64),
  });
  assert.ok(cfg);
  assert.equal(cfg.minVersion, '0.1.0');
  assert.equal(cfg.latestVersion, '0.2.0');
  assert.equal(
    cfg.downloadUrl,
    `${APP_ORIGIN}/downloads/premiumpulse-release.apk?v=0.1.0`,
  );
  assert.equal(cfg.sizeBytes, 12345);
  assert.equal(cfg.sha256, 'a'.repeat(64));
});

test('parseVersionConfig rejects malformed configs (fail open)', () => {
  assert.equal(parseVersionConfig(null), null);
  assert.equal(parseVersionConfig({}), null);
  assert.equal(parseVersionConfig({ minVersion: 'soon', apk: '/downloads/x.apk' }), null);
  assert.equal(parseVersionConfig({ minVersion: '0.1.0', apk: 'https://evil.example/x.apk' }), null);
  assert.equal(parseVersionConfig({ minVersion: '0.1.0', apk: '/downloads/../secret.apk' }), null);
  assert.equal(parseVersionConfig({ minVersion: '0.1.0', downloadUrl: 'http://x.example/a.apk' }), null);
});

test('resolveInstalledVersion: native versionName wins over baked', () => {
  assert.equal(
    resolveInstalledVersion({ isNative: true, nativeVersion: '0.1.0', bakedVersion: '0.3.0' }),
    '0.1.0',
  );
  assert.equal(
    resolveInstalledVersion({ isNative: true, nativeVersion: null, bakedVersion: '0.3.0' }),
    '0.3.0',
  );
  assert.equal(
    resolveInstalledVersion({ isNative: false, nativeVersion: '0.1.0', bakedVersion: '0.3.0' }),
    '0.3.0',
  );
});

const cfg = (version: string, minVersion: string) =>
  parseVersionConfig({ apk: APK_URL, version, minVersion });

test('shouldForceUpdate: only inside installed app, below published floor', () => {
  const config = cfg('0.2.0', '0.1.0');
  assert.equal(
    shouldForceUpdate({ isNative: true, isStandalone: false, currentVersion: '0.1.0', config }),
    true,
    'auto floor = latest published version',
  );
  assert.equal(
    shouldForceUpdate({ isNative: false, isStandalone: true, currentVersion: '0.1.0', config }),
    true,
  );
  assert.equal(
    shouldForceUpdate({ isNative: false, isStandalone: false, currentVersion: '0.1.0', config }),
    false,
    'mobile web gets the download card, never the force bar',
  );
  assert.equal(
    shouldForceUpdate({ isNative: true, isStandalone: false, currentVersion: '0.2.0', config }),
    false,
    'already at latest published — never blocks',
  );
  assert.equal(
    shouldForceUpdate({ isNative: true, isStandalone: false, currentVersion: '0.1.0', config: null }),
    false,
    'config failure fails open',
  );
});

test('shouldForceUpdate: minVersion above published still counts, latest guard wins', () => {
  const config = cfg('0.2.0', '0.3.0');
  assert.equal(
    shouldForceUpdate({ isNative: true, isStandalone: false, currentVersion: '0.1.0', config }),
    true,
  );
  assert.equal(
    shouldForceUpdate({ isNative: true, isStandalone: false, currentVersion: '0.2.0', config }),
    false,
    'at latest published APK there is nothing newer to install',
  );
});

test('in-app update helpers: percent, error kinds, plugin-missing', () => {
  assert.equal(displayPercent({ downloaded: 1, total: 2, percent: 49.6 }), 50);
  assert.equal(displayPercent({ downloaded: 1, total: 0, percent: -1 }), null);
  assert.equal(displayPercent(null), null);
  assert.equal(updateErrorKind(new Error('NETWORK: down')), 'network');
  assert.equal(updateErrorKind(new Error('HTTP_404: nope')), 'server');
  assert.equal(updateErrorKind(new Error('CHECKSUM: bad')), 'checksum');
  assert.equal(updateErrorKind(new Error('SAVE: full')), 'save');
  assert.equal(updateErrorKind(new Error('whatever')), 'unknown');
  assert.equal(isPluginMissingError(new Error('AppUpdater plugin is not implemented')), true);
  assert.equal(shouldFallbackToSystemDownload(new Error('NETWORK'), 5), true);
});

test('openSystemDownload only opens https and reports the route', () => {
  assert.equal(openSystemDownload('http://x.example/a.apk'), false);
  let opened = '';
  assert.equal(
    openSystemDownload('https://x.example/a.apk', {
      openWindow: (u) => { opened = u; return {}; },
    }),
    true,
  );
  assert.equal(opened, 'https://x.example/a.apk');
  let clicked = '';
  assert.equal(
    openSystemDownload('https://x.example/a.apk', {
      openWindow: () => null,
      clickAnchor: (u) => { clicked = u; },
    }),
    true,
  );
  assert.equal(clicked, 'https://x.example/a.apk');
});

test('downloadUpdateWithFallback falls back to system download on native failure', async () => {
  let systemUrl = '';
  const route = await downloadUpdateWithFallback(
    'https://x.example/a.apk',
    () => undefined,
    undefined,
    {
      nativeDownload: async () => { throw new Error('NETWORK: instant reject'); },
      openWindow: (u) => { systemUrl = u; return {}; },
    },
  );
  assert.equal(route, 'system');
  assert.equal(systemUrl, 'https://x.example/a.apk');
});

test('version sync pin: package.json == build.gradle == version.json', () => {
  const pkg = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'));
  const gradle = readFileSync(path.join(root, 'android/app/build.gradle'), 'utf8');
  const versionJson = JSON.parse(
    readFileSync(path.join(root, 'public/downloads/version.json'), 'utf8'),
  );
  const gradleName = /versionName\s+"([^"]+)"/.exec(gradle)?.[1];
  assert.equal(gradleName, pkg.version, 'android versionName must match package.json version');
  assert.equal(versionJson.version, pkg.version, 'version.json version must match package.json');
  assert.ok(parseVersion(versionJson.minVersion), 'minVersion must be a valid version');
  assert.equal(versionJson.apk, APK_URL);
});

test('capacitor config pins app id, name and production origin', () => {
  const config = readFileSync(path.join(root, 'capacitor.config.ts'), 'utf8');
  assert.ok(config.includes("appId: 'com.shantalife.premiumpulse'"));
  assert.ok(config.includes("appName: 'PremiumPulse'"));
  assert.ok(config.includes(`url: '${APP_ORIGIN}'`));
});

test('service worker never caches the download channel', () => {
  const sw = readFileSync(path.join(root, 'public/sw.js'), 'utf8');
  assert.ok(sw.includes("url.pathname.startsWith('/downloads/')"));
});

test('APK prune wired into Android pipeline only, never web build', () => {
  // Regression pin (2026-12-24): published APK in public/downloads
  // was copied by vite into dist and bundled by cap sync into the
  // next APK, ballooning 17.9MB -> 35.1MB -> 51.0MB. The prune
  // must run in the Android workflow's steps (android:assets runs
  // after build, before cap sync) and in android:sync, but never
  // in `build` — Vercel serves /downloads/*.apk from its dist.
  const pkg = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'));
  assert.ok(pkg.scripts['android:assets'].includes('prune-dist-downloads'));
  assert.ok(pkg.scripts['android:sync'].includes('prune-dist-downloads'));
  assert.ok(!pkg.scripts.build.includes('prune-dist-downloads'));
  const prune = readFileSync(
    path.join(root, 'scripts/prune-dist-downloads.mjs'),
    'utf8',
  );
  // Only dist copy, only .apk payloads; public/ + version.json kept.
  assert.ok(prune.includes("path.join(root, 'dist', 'downloads')"));
  assert.ok(prune.includes("endsWith('.apk')"));
  assert.ok(!prune.includes("'public'"));
});
