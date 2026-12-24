/**
 * App download push + force update (Mahadi, 2026-12-24 — same
 * pattern as Agent Hub / Learning Hub):
 *
 * 1. Mobile-web download push: opening PremiumPulse in a mobile
 *    browser (not the installed app, not desktop) shows a
 *    center-screen card pushing the Android app download —
 *    EVERY visit. "Later" dismisses for that visit only
 *    (in-memory); there is no permanent opt-out.
 * 2. Force update: inside the installed app (Capacitor native
 *    or installed PWA), the app checks the remote version
 *    config at VERSION_CONFIG_URL on every launch. If the
 *    installed version is below the published floor, a
 *    BLOCKING bottom bar shows until the app is updated. On
 *    mobile web the download card already covers this — a
 *    fresh install is always the latest.
 *
 * The APK + version.json are published into the repo at
 * public/downloads/ by the Android workflow
 * (.github/workflows/android.yml); Vercel serves both. To
 * force an update, publishing a new APK is enough (the latest
 * published version is the floor); minVersion in version.json
 * can raise the floor further and is never touched by the
 * workflow.
 *
 * Safety: the config is validated before enforcing (shape,
 * semver-ish minVersion, sane download path) and every
 * failure — network, parse, typo — fails OPEN (no bar),
 * retrying on the next launch. A config typo can never lock
 * users out.
 *
 * The pure decision helpers live here so tests can pin the
 * logic without a browser; AppGateCards wires the real
 * signals.
 */
import { Capacitor } from '@capacitor/core';

/** Production origin (Capacitor config targets the same). */
export const APP_ORIGIN = 'https://premium-illustrator-mriduul7621s-projects.vercel.app';

/** Where the release APK is served from (published by CI). */
export const APK_URL = '/downloads/premiumpulse-release.apk';

/** Remote version config checked by installed apps each launch. */
export const VERSION_CONFIG_URL = `${APP_ORIGIN}/downloads/version.json`;

/** True when running inside the Capacitor native shell. */
export function isNativeApp(): boolean {
  try {
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

/** True when the web app is running as an installed PWA. */
export function isStandalonePwa(): boolean {
  try {
    if (typeof window === 'undefined') return false;
    if (window.matchMedia?.('(display-mode: standalone)').matches) return true;
    // iOS Safari's non-standard flag.
    return (window.navigator as { standalone?: boolean }).standalone === true;
  } catch {
    return false;
  }
}

/** True for Android browsers (the APK only installs there). */
export function isAndroidUserAgent(userAgent: string): boolean {
  return /android/i.test(userAgent);
}

/* ------------------------------------------------------------------ */
/* Mobile-web download push card                                       */
/* ------------------------------------------------------------------ */

export interface DownloadCardSignals {
  /** Inside the Capacitor native shell. */
  isNative: boolean;
  /** Running as an installed PWA. */
  isStandalone: boolean;
  /** Narrow viewport (below the lg breakpoint, < 1024px). */
  isNarrowViewport: boolean;
  /** Touch-capable device (coarse pointer / touch points). */
  isTouch: boolean;
  /** Android browser (APK installable). */
  isAndroid: boolean;
  /** The browser offered a PWA install prompt. */
  hasInstallPrompt: boolean;
}

export type DownloadCardMode = 'apk' | 'pwa' | null;

/**
 * Which download card (if any) to show on this visit. Mobile
 * browser only — never inside the installed app, never on
 * desktop. APK is primary; the PWA install prompt is the
 * fallback where the browser offers it (non-Android). No
 * dismissal memory: the caller keeps "Later" in component
 * state, so the card returns on the next visit.
 */
export function downloadCardMode(s: DownloadCardSignals): DownloadCardMode {
  if (s.isNative || s.isStandalone) return null;
  if (!s.isNarrowViewport || !s.isTouch) return null;
  if (s.isAndroid) return 'apk';
  if (s.hasInstallPrompt) return 'pwa';
  return null;
}

/* ------------------------------------------------------------------ */
/* Force update                                                        */
/* ------------------------------------------------------------------ */

/**
 * Parse a semver-ish version ("0.1.0", "v1.2", "2") into numeric
 * parts. Returns null for anything else — callers fail open.
 */
export function parseVersion(raw: unknown): number[] | null {
  if (typeof raw !== 'string') return null;
  const m = /^v?(\d+)(?:\.(\d+))?(?:\.(\d+))?(?:[-+].*)?$/.exec(raw.trim());
  if (!m) return null;
  return [Number(m[1]), Number(m[2] ?? 0), Number(m[3] ?? 0)];
}

/**
 * Compare two versions: -1 when a < b, 0 when equal, 1 when
 * a > b, null when either is unparseable.
 */
export function compareVersions(a: string, b: string): -1 | 0 | 1 | null {
  const pa = parseVersion(a);
  const pb = parseVersion(b);
  if (!pa || !pb) return null;
  for (let i = 0; i < 3; i++) {
    if (pa[i] !== pb[i]) return pa[i] < pb[i] ? -1 : 1;
  }
  return 0;
}

export interface VersionConfig {
  minVersion: string;
  /** Latest published APK version, when present. */
  latestVersion?: string;
  /** Absolute https URL of the APK to download. */
  downloadUrl: string;
  /** Expected APK size from version.json, when published. */
  sizeBytes?: number;
  /** Expected APK SHA-256 (hex) from version.json, when published. */
  sha256?: string;
}

/**
 * Validate the remote version config before enforcing anything.
 * Expected shape (public/downloads/version.json):
 *   { "version": "0.1.0", "minVersion": "0.1.0",
 *     "apk": "/downloads/premiumpulse-release.apk" }
 * An explicit https "downloadUrl" wins over the "apk" path.
 * Anything malformed returns null — fail open, never lock out.
 */
export function parseVersionConfig(raw: unknown): VersionConfig | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const cfg = raw as Record<string, unknown>;
  if (parseVersion(cfg.minVersion) === null) return null;
  const minVersion = String(cfg.minVersion).trim().replace(/^v/, '');

  let downloadUrl: string | null = null;
  if (typeof cfg.downloadUrl === 'string' && /^https:\/\/[^\s]+$/.test(cfg.downloadUrl.trim())) {
    downloadUrl = cfg.downloadUrl.trim();
  } else if (
    typeof cfg.apk === 'string' &&
    /^\/downloads\/[A-Za-z0-9._-]+\.apk$/.test(cfg.apk.trim())
  ) {
    downloadUrl = `${APP_ORIGIN}${cfg.apk.trim()}`;
  }
  if (!downloadUrl) return null;
  // Cache-bust by version: the APK keeps one stable filename, so
  // a CDN edge can briefly serve the previous release's bytes
  // under the new version.json. ?v=<minVersion> makes each
  // release a fresh URL.
  downloadUrl = `${downloadUrl}${downloadUrl.includes('?') ? '&' : '?'}v=${minVersion}`;
  const sizeBytes =
    typeof cfg.sizeBytes === 'number' && cfg.sizeBytes > 0 ? cfg.sizeBytes : undefined;
  const sha256 =
    typeof cfg.sha256 === 'string' && /^[a-f0-9]{64}$/i.test(cfg.sha256.trim())
      ? cfg.sha256.trim().toLowerCase()
      : undefined;
  const latestVersion = parseVersion(cfg.version) !== null ? String(cfg.version).trim().replace(/^v/, '') : undefined;
  return { minVersion, latestVersion, downloadUrl, sizeBytes, sha256 };
}

/**
 * Which version counts as "installed" for the force-update
 * check. Inside the native shell the APK's own versionName
 * (AppUpdater plugin) is the truth and wins over the version
 * baked into the web bundle at build time (package.json via
 * __APP_VERSION__): the shell loads the live site, so the
 * baked version tracks the latest web deploy, not the
 * installed APK. Native wins in both directions — a newer
 * web deploy must not clear the bar for an old APK either.
 * Any missing/unparseable native version falls back to the
 * baked one; web/PWA always use the baked one.
 */
export function resolveInstalledVersion(s: {
  isNative: boolean;
  nativeVersion: string | null | undefined;
  bakedVersion: string;
}): string {
  if (s.isNative && parseVersion(s.nativeVersion) !== null) {
    return String(s.nativeVersion).trim().replace(/^v/, '');
  }
  return s.bakedVersion;
}

/**
 * Clear any stale cached version config before checking.
 * The service worker could pin version.json in Cache Storage,
 * so lowering minVersion would never reach the app. Delete
 * every cached version.json entry (any query string) and any
 * localStorage copy. Best-effort: failures never block.
 */
export async function clearStaleVersionConfigCache(deps?: {
  cacheStorage?: Pick<CacheStorage, 'keys' | 'open'>;
  storage?: Pick<Storage, 'removeItem'>;
}): Promise<void> {
  try {
    const storage = deps?.storage ?? (typeof localStorage !== 'undefined' ? localStorage : undefined);
    for (const key of ['premiumpulse-version-config', 'version-config']) {
      try { storage?.removeItem(key); } catch { /* best-effort */ }
    }
  } catch { /* best-effort */ }
  try {
    const cacheStorage = deps?.cacheStorage ?? (typeof caches !== 'undefined' ? caches : undefined);
    if (!cacheStorage) return;
    for (const name of await cacheStorage.keys()) {
      const cache = await cacheStorage.open(name);
      for (const request of await cache.keys()) {
        if (new URL(request.url).pathname === '/downloads/version.json') {
          await cache.delete(request);
        }
      }
    }
  } catch { /* best-effort */ }
}

/**
 * Fetch the version config FRESH every launch: cache-busted
 * URL + cache:'no-store' + no-cache headers, stale cached
 * copies cleared first. Any failure (network, non-OK, parse,
 * abort) returns null — the caller shows NO bar (fail open).
 * A cached config is never used as a fallback.
 */
export async function fetchVersionConfig(deps?: {
  fetchFn?: typeof fetch;
  signal?: AbortSignal;
  now?: number;
}): Promise<VersionConfig | null> {
  await clearStaleVersionConfigCache();
  try {
    const fetchFn = deps?.fetchFn ?? fetch;
    const res = await fetchFn(`${VERSION_CONFIG_URL}?t=${deps?.now ?? Date.now()}`, {
      cache: 'no-store',
      headers: { 'Cache-Control': 'no-cache', Pragma: 'no-cache' },
      signal: deps?.signal,
    });
    if (!res.ok) return null;
    return parseVersionConfig(await res.json());
  } catch {
    return null;
  }
}

/**
 * True when the installed app must block for an update: inside
 * the installed app only (mobile web gets the download card),
 * config valid, and installed version below the floor. The
 * floor is the latest PUBLISHED APK version (auto force
 * update — publishing is enough, no separate minVersion bump
 * after every release); minVersion still counts when higher.
 * An install already at/above the latest published version
 * NEVER blocks, whatever minVersion says.
 */
export function shouldForceUpdate(s: {
  isNative: boolean;
  isStandalone: boolean;
  currentVersion: string;
  config: VersionConfig | null;
}): boolean {
  if (!s.isNative && !s.isStandalone) return false;
  if (!s.config) return false;
  if (s.config.latestVersion) {
    const vsLatest = compareVersions(s.currentVersion, s.config.latestVersion);
    if (vsLatest !== null && vsLatest >= 0) return false;
  }
  const floor =
    s.config.latestVersion &&
    (compareVersions(s.config.latestVersion, s.config.minVersion) ?? 0) > 0
      ? s.config.latestVersion
      : s.config.minVersion;
  const cmp = compareVersions(s.currentVersion, floor);
  return cmp !== null && cmp < 0;
}
