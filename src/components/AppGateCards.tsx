/**
 * App gate cards (Mahadi 2026-12-24 — Agent Hub pattern):
 *
 * 1. Mobile-web download push — center-screen card over a
 *    dimmed/blurred background, EVERY web visit; "Later"
 *    dismisses for that visit only (in-memory state, no
 *    permanent opt-out). Never inside the installed app,
 *    never on desktop.
 * 2. Force update — inside the installed app, when the
 *    published APK floor is above the installed version, a
 *    BLOCKING bottom bar (Messenger style) with no dismiss;
 *    it clears only after updating. Config fetch or
 *    validation failure fails open and retries next launch.
 *
 * Decision logic lives in src/lib/appDownload.ts
 * (unit-tested); this component wires the real browser
 * signals. Cards are MINIMAL: icon + title + button only —
 * no descriptive message, no subtitle. PremiumPulse is
 * English-only, so the copy is plain English.
 */
import { useEffect, useState } from 'react';
import { APP_VERSION } from '../lib/appVersion';
import {
  APK_URL,
  downloadCardMode,
  fetchVersionConfig,
  isAndroidUserAgent,
  isNativeApp,
  isStandalonePwa,
  shouldForceUpdate,
} from '../lib/appDownload';
import type { DownloadCardMode, VersionConfig } from '../lib/appDownload';
import {
  displayPercent,
  downloadUpdateWithFallback,
  inAppUpdateAvailable,
  installUpdate,
  installedAppVersion,
  openSystemDownload,
  updateErrorKind,
} from '../lib/inAppUpdate';
import type { DownloadProgress, UpdateErrorKind, UpdatePhase } from '../lib/inAppUpdate';

/**
 * Whether the mobile-web download card can be dismissed with
 * "Later" for that visit. Mahadi's decision (Agent Hub,
 * 2026-12-09): "Later" STAYS — dismiss for that visit only,
 * card returns next visit (iPhone users can't install the
 * APK, so no full block).
 */
export const DOWNLOAD_CARD_DISMISSIBLE = true;

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

function DownloadGlyph() {
  return (
    <svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M12 3v11" />
      <path d="m6.5 9.5 5.5 5.5 5.5-5.5" />
      <path d="M4.5 20.5h15" />
    </svg>
  );
}

function RefreshGlyph() {
  return (
    <svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M20 12a8 8 0 1 1-2.3-5.6" />
      <path d="M20 3v4.5h-4.5" />
    </svg>
  );
}

function CheckGlyph() {
  return (
    <svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <circle cx="12" cy="12" r="9" />
      <path d="m8.5 12.5 2.5 2.5 4.5-5" />
    </svg>
  );
}

const primaryBtnCls =
  'mt-5 flex min-h-14 w-full items-center justify-center rounded-2xl bg-[#F37021] px-6 text-base font-extrabold text-white transition-colors hover:bg-[#d95f14] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#F37021]';

export function AppGateCards() {
  const [mode, setMode] = useState<DownloadCardMode>(null);
  const [dismissed, setDismissed] = useState(false);
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [forceConfig, setForceConfig] = useState<VersionConfig | null>(null);

  // Download push signals (mobile web only).
  useEffect(() => {
    const evaluate = (hasPrompt: boolean) =>
      setMode(
        downloadCardMode({
          isNative: isNativeApp(),
          isStandalone: isStandalonePwa(),
          isNarrowViewport: window.matchMedia('(max-width: 1023.98px)').matches,
          isTouch:
            window.matchMedia('(pointer: coarse)').matches ||
            navigator.maxTouchPoints > 0,
          isAndroid: isAndroidUserAgent(window.navigator.userAgent),
          hasInstallPrompt: hasPrompt,
        }),
      );
    evaluate(false);
    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setInstallPrompt(e as BeforeInstallPromptEvent);
      evaluate(true);
    };
    const onInstalled = () => setMode(null);
    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  // Force-update check (installed app only, every launch).
  useEffect(() => {
    const isNative = isNativeApp();
    const isStandalone = isStandalonePwa();
    if (!isNative && !isStandalone) return;
    const check = () =>
      Promise.all([fetchVersionConfig(), installedAppVersion(APP_VERSION)])
        .then(([config, currentVersion]) => {
          setForceConfig(
            shouldForceUpdate({ isNative, isStandalone, currentVersion, config })
              ? config
              : null,
          );
        })
        .catch(() => {
          setForceConfig(null); /* fail open — no bar */
        });
    // Re-check when returning to the app: a lowered floor /
    // fresh config must clear a stale bar without reinstall.
    void check();
    const onVisible = () => { if (document.visibilityState === 'visible') void check(); };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', onVisible);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', onVisible);
    };
  }, []);

  if (forceConfig) {
    return <ForceUpdateBar config={forceConfig} />;
  }

  if (dismissed || mode === null) return null;

  const install = async () => {
    if (!installPrompt) return;
    await installPrompt.prompt();
    const choice = await installPrompt.userChoice.catch(() => null);
    setInstallPrompt(null);
    if (choice?.outcome === 'accepted') setMode(null);
    else setDismissed(true);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Get the PremiumPulse App"
      className="fixed inset-0 z-[55] flex items-center justify-center bg-black/55 px-4 backdrop-blur-sm"
    >
      <div className="w-full max-w-sm rounded-3xl border border-[#e5e8df] bg-white p-6 text-center shadow-2xl">
        <span
          aria-hidden
          className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-[#978C21] text-white"
        >
          <DownloadGlyph />
        </span>
        <h2 className="mt-4 text-[22px] font-extrabold leading-tight tracking-tight text-[#36403B]">
          Get the PremiumPulse App
        </h2>
        {mode === 'apk' ? (
          <a href={APK_URL} download className={primaryBtnCls}>
            Download App
          </a>
        ) : (
          <button type="button" onClick={() => void install()} className={primaryBtnCls}>
            Install App
          </button>
        )}
        {DOWNLOAD_CARD_DISMISSIBLE && (
          <button
            type="button"
            onClick={() => setDismissed(true)}
            className="mt-2 min-h-11 w-full rounded-2xl text-[15px] font-semibold text-[#6b7280] transition-colors hover:text-[#36403B] focus-visible:outline-2 focus-visible:outline-[#F37021]"
          >
            Later
          </button>
        )}
      </div>
    </div>
  );
}

/**
 * Force-update prompt: Messenger/Facebook style slim bottom
 * bar — not a big center card. Update text + action on one
 * row; download progress fills the bar; then the action
 * becomes Install. Blocking: the bar sits over a dimmed app
 * and cannot be dismissed; it clears only after updating.
 * Web/PWA keeps the browser download link.
 */
function ForceUpdateBar({ config }: { config: VersionConfig }) {
  const [phase, setPhase] = useState<UpdatePhase>('idle');
  const [progress, setProgress] = useState<DownloadProgress | null>(null);
  const [errorKind, setErrorKind] = useState<UpdateErrorKind>('unknown');
  const native = inAppUpdateAvailable();
  const pct = displayPercent(progress);

  const startDownload = async () => {
    setPhase('downloading');
    setProgress(null);
    try {
      const route = await downloadUpdateWithFallback(config.downloadUrl, setProgress, {
        sizeBytes: config.sizeBytes,
        sha256: config.sha256,
      });
      setPhase(route === 'system' ? 'system' : 'ready');
    } catch (error) {
      setErrorKind(updateErrorKind(error));
      setPhase('error');
    }
  };

  const startInstall = async () => {
    try {
      const res = await installUpdate();
      setPhase(res === 'needs-permission' ? 'needs-permission' : 'installing');
    } catch {
      // Native installer unavailable (old APK) — system download.
      setPhase(openSystemDownload(config.downloadUrl) ? 'system' : 'error');
    }
  };

  const actionCls =
    'shrink-0 rounded-xl bg-[#F37021] px-6 py-3 text-[15px] font-extrabold text-white transition-colors hover:bg-[#d95f14] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#F37021]';

  return (
    <div
      role="alertdialog"
      aria-modal="true"
      aria-label="Update Required"
      className="fixed inset-0 z-[70] bg-black/45 backdrop-blur-[2px]"
    >
      <div className="absolute inset-x-0 bottom-0 px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-6">
        <div className="mx-auto w-full max-w-xl rounded-[20px] border border-[#e5e8df] bg-white shadow-2xl">
          <div className="flex items-center gap-3 px-3 py-3">
            <span
              aria-hidden
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#978C21] text-white [&>svg]:h-6 [&>svg]:w-6"
            >
              {phase === 'ready' || phase === 'needs-permission' || phase === 'installing' ? (
                <CheckGlyph />
              ) : (
                <RefreshGlyph />
              )}
            </span>
            <div className="min-w-0 flex-1 text-left">
              <p className="truncate text-[15px] font-semibold leading-tight text-[#36403B]">
                {phase === 'downloading'
                  ? `Downloading update${pct !== null ? ` ${pct}%` : ''}`
                  : phase === 'ready' || phase === 'installing'
                    ? 'Update downloaded'
                    : 'Update Required'}
              </p>
              {phase === 'downloading' ? (
                <div
                  role="progressbar"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={pct ?? undefined}
                  className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[#e5e8df]"
                >
                  <div
                    className="h-full rounded-full bg-[#F37021] transition-[width] duration-300"
                    style={{ width: pct === null ? '35%' : `${pct}%` }}
                  />
                </div>
              ) : phase === 'system' ? (
                <p className="mt-0.5 text-[13px] font-semibold leading-snug text-[#6b7280]">
                  Download started — open the downloaded file to install.
                </p>
              ) : phase === 'needs-permission' ? (
                <p className="mt-0.5 text-[13px] font-semibold leading-snug text-[#6b7280]">
                  Allow install for PremiumPulse, then tap Install again.
                </p>
              ) : phase === 'error' ? (
                <p className="mt-0.5 text-[13px] font-semibold leading-snug text-[#6b7280]">
                  {errorKind === 'server'
                    ? 'Update file not found on server. Please try again later.'
                    : errorKind === 'checksum'
                      ? 'Download did not match. Please try again.'
                      : 'Download failed. Check connection and try again.'}
                </p>
              ) : null}
            </div>
            {!native ? (
              <a href={config.downloadUrl} className={actionCls}>
                Update
              </a>
            ) : phase === 'downloading' ? null : phase === 'ready' ||
              phase === 'needs-permission' ||
              phase === 'installing' ? (
              <button type="button" onClick={() => void startInstall()} className={actionCls}>
                Install
              </button>
            ) : (
              <button type="button" onClick={() => void startDownload()} className={actionCls}>
                {phase === 'error' ? 'Retry' : 'Update'}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
