/**
 * Web-bundle version, baked at build time from package.json
 * (vite `define`). Inside the Android shell the APK's own
 * versionName wins for the force-update check — see
 * resolveInstalledVersion in appDownload.ts. Keep package.json
 * "version", android/app/build.gradle versionName and
 * public/downloads/version.json "version" in sync (pinned by
 * tests/appDownload.test.ts).
 */
export const APP_VERSION: string =
  typeof __APP_VERSION__ === 'string' && __APP_VERSION__ ? __APP_VERSION__ : '0.1.3';
