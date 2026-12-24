import type { CapacitorConfig } from '@capacitor/cli';

/**
 * PremiumPulse Android shell (Mahadi, 2026-12-24 — Agent Hub
 * pattern).
 *
 * The APK loads the live PremiumPulse site (server.url)
 * instead of the bundled dist: the illustration email share
 * calls the same-origin `/api/send-illustration`, so the
 * webview must share the production origin for it to work
 * with zero code changes — and the installed app then always
 * runs the latest deployed build. The dist is still synced
 * (webDir) so the shell has local assets if the URL is ever
 * dropped. The service worker keeps the shell usable offline
 * after first load.
 */
const config: CapacitorConfig = {
  appId: 'com.shantalife.premiumpulse',
  appName: 'PremiumPulse',
  webDir: 'dist',
  server: {
    url: 'https://premium-illustrator-mriduul7621s-projects.vercel.app',
    cleartext: false,
  },
  android: {
    allowMixedContent: false,
    // Release APKs are signed with the keystore in
    // ~/workspace/premiumpulse-signing/ (never in repo) via
    // android/keystore.properties (gitignored).
    buildOptions: {
      releaseType: 'APK',
    },
  },
};

export default config;
