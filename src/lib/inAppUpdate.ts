/**
 * In-app update flow (Mahadi, 2026-12-24 — like Agent Hub /
 * Messenger): Update downloads the APK inside the app with a
 * progress bar; when complete the button becomes Install and
 * tapping it opens the Android system installer.
 *
 * Native side: AppUpdaterPlugin
 * (android/.../AppUpdaterPlugin.java) — download with progress
 * events + FileProvider install intent, and the APK's own
 * versionName for the force-update check. Android always
 * shows its own install confirmation, and the first time the
 * user must allow "install unknown apps" for PremiumPulse;
 * the plugin opens that setting and the bar explains.
 *
 * Web/PWA keeps the plain browser download (no in-app install
 * exists there). Any native download failure falls back to
 * the Android system/browser download of the same APK URL, so
 * an old APK with a broken plugin can never strand the user.
 * Pure helpers here so tests can pin the logic.
 */
import { Capacitor, registerPlugin } from '@capacitor/core';
import { isNativeApp, resolveInstalledVersion } from './appDownload';

export interface DownloadProgress {
  downloaded: number;
  total: number;
  /** 0–100, or -1 when the server sent no Content-Length. */
  percent: number;
}

interface AppUpdaterPlugin {
  getState(): Promise<{
    canInstall: boolean;
    downloaded: boolean;
    sizeBytes: number;
    versionName: string;
    versionCode: number;
  }>;
  download(options: { url: string; expectedSize?: number; expectedSha256?: string }): Promise<{ sizeBytes: number }>;
  install(): Promise<{ needsPermission: boolean }>;
  addListener(
    eventName: 'downloadProgress',
    listenerFunc: (event: DownloadProgress) => void,
  ): Promise<{ remove: () => Promise<void> }>;
}

const AppUpdater = registerPlugin<AppUpdaterPlugin>('AppUpdater');

/** True when the native in-app updater can run (Android shell). */
export function inAppUpdateAvailable(): boolean {
  try {
    return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
  } catch {
    return false;
  }
}

/**
 * Installed version for the force-update check: the APK's own
 * versionName from the native plugin inside the shell,
 * otherwise (and on any bridge failure) the baked
 * web-bundle version.
 */
export async function installedAppVersion(bakedVersion: string): Promise<string> {
  if (!isNativeApp()) return bakedVersion;
  try {
    const state = await AppUpdater.getState();
    return resolveInstalledVersion({
      isNative: true,
      nativeVersion: state.versionName,
      bakedVersion,
    });
  } catch {
    return bakedVersion;
  }
}

export type UpdatePhase =
  | 'idle'
  | 'downloading'
  | 'ready'
  | 'needs-permission'
  | 'installing'
  | 'system'
  | 'error';

/** Clamp a progress percent for display (unknown total → null). */
export function displayPercent(p: DownloadProgress | null): number | null {
  if (!p || p.percent < 0) return null;
  return Math.min(100, Math.max(0, Math.round(p.percent)));
}

/** Human size like "3.4 MB" for the progress line. */
export function formatMb(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 MB';
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** Download the APK in-app, reporting progress. Throws on failure. */
export async function downloadUpdate(
  url: string,
  onProgress: (p: DownloadProgress) => void,
  expected?: { sizeBytes?: number; sha256?: string },
): Promise<void> {
  const handle = await AppUpdater.addListener('downloadProgress', onProgress);
  try {
    await AppUpdater.download({
      url,
      expectedSize: expected?.sizeBytes ?? 0,
      expectedSha256: expected?.sha256 ?? '',
    });
  } finally {
    await handle.remove().catch(() => undefined);
  }
}

/**
 * Honest failure kind from the native reject code prefix
 * (NETWORK / HTTP_nnn / SIZE_MISMATCH / CHECKSUM / SAVE), so
 * the bar stops blaming the connection for every failure.
 */
export type UpdateErrorKind = 'network' | 'server' | 'checksum' | 'save' | 'unknown';
export function updateErrorKind(error: unknown): UpdateErrorKind {
  const msg = error instanceof Error ? error.message : String(error ?? '');
  if (/^NETWORK\b/.test(msg)) return 'network';
  if (/^HTTP_\d+/.test(msg)) return 'server';
  if (/^(CHECKSUM|SIZE_MISMATCH)\b/.test(msg)) return 'checksum';
  if (/^SAVE\b/.test(msg)) return 'save';
  return 'unknown';
}

/** True when the native plugin itself is absent/unimplemented. */
export function isPluginMissingError(error: unknown): boolean {
  const msg = error instanceof Error ? error.message : String(error ?? '');
  return /not implemented|not available|no such plugin|plugin.*not found|unimplemented/i.test(msg);
}

/**
 * Whether a native download failure should fall back to the
 * system download. Always yes: an instant reject means the
 * plugin is broken/missing in that APK, and a late reject
 * means the in-app path failed anyway — either way the user
 * must still get the update without a browser hunt.
 */
export function shouldFallbackToSystemDownload(
  _error: unknown,
  _elapsedMs: number,
): boolean {
  return true;
}

export interface SystemDownloadDeps {
  openWindow?: (url: string, target: string) => unknown;
  clickAnchor?: (url: string) => void;
}

/**
 * Open the APK URL in the Android system/browser download
 * manager. `_system` target leaves the WebView (Capacitor
 * hands it to the OS); an anchor click is the fallback.
 * Returns true when a route was triggered.
 */
export function openSystemDownload(url: string, deps?: SystemDownloadDeps): boolean {
  if (!/^https:\/\//.test(url)) return false;
  const clickAnchor =
    deps?.clickAnchor ??
    ((u: string) => {
      const a = document.createElement('a');
      a.href = u;
      a.target = '_system';
      a.rel = 'noopener';
      a.download = 'premiumpulse-release.apk';
      document.body.appendChild(a);
      a.click();
      a.remove();
    });
  const openWindow =
    deps?.openWindow ??
    ((u: string, target: string) =>
      typeof window !== 'undefined' ? window.open(u, target) : null);
  try {
    const opened = openWindow(url, '_system');
    if (opened) return true;
  } catch { /* fall through to anchor */ }
  try {
    clickAnchor(url);
    return true;
  } catch {
    return false;
  }
}

/**
 * Download the update: native in-app first (progress bar),
 * system/browser download on ANY native failure — including
 * the instant reject from old APKs whose plugin is broken or
 * missing. Returns which route delivered the download.
 * Throws only when both routes fail.
 */
export async function downloadUpdateWithFallback(
  url: string,
  onProgress: (p: DownloadProgress) => void,
  expected?: { sizeBytes?: number; sha256?: string },
  deps?: SystemDownloadDeps & {
    nativeDownload?: typeof downloadUpdate;
    now?: () => number;
  },
): Promise<'native' | 'system'> {
  const started = (deps?.now ?? Date.now)();
  try {
    await (deps?.nativeDownload ?? downloadUpdate)(url, onProgress, expected);
    return 'native';
  } catch (error) {
    const elapsed = (deps?.now ?? Date.now)() - started;
    if (shouldFallbackToSystemDownload(error, elapsed) && openSystemDownload(url, deps)) {
      return 'system';
    }
    throw error;
  }
}

/**
 * Trigger the system installer. Returns 'needs-permission'
 * when Android sent the user to the install-unknown-apps
 * setting first (they tap Install again after allowing).
 */
export async function installUpdate(): Promise<'installing' | 'needs-permission'> {
  const res = await AppUpdater.install();
  return res.needsPermission ? 'needs-permission' : 'installing';
}
