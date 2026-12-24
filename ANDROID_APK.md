# PremiumPulse: Web + Android App

Mahadi, 2026-12-24 — same pattern as Agent Hub.

- **Web** stays on Vercel (premium-illustrator). Opening the link
  in a mobile browser shows the minimal download card (icon +
  "Get the PremiumPulse App" + "Download App", small "Later"
  dismisses for that visit only; the card returns next visit).
  Never inside the installed app, never on desktop.
- **Android app** (`com.shantalife.premiumpulse`) is a Capacitor
  shell that loads the live production site, so the illustration
  email share (`/api/send-illustration`, same-origin) works and
  the app always runs the latest web build. PDF save/share uses
  the native Filesystem + share sheet.
- **Force update**: inside the installed app, a blocking bottom
  bar appears when a newer APK is published (Update →
  downloading % → Install). Publishing a new APK is enough; the
  latest published version is the floor. `minVersion` in
  `public/downloads/version.json` can raise the floor further
  and is never touched by the workflow.

## How a release is published

1. Bump the version in **three** places (test-pinned):
   `package.json` `version`, `android/app/build.gradle`
   `versionName` (+ `versionCode` +1), and
   `public/downloads/version.json` `version`.
2. Merge to `main`.
3. GitHub → **Actions** → **Android release APK** → **Run
   workflow** (manual dispatch only).
4. The workflow builds the signed release APK, verifies the
   signer, and commits `public/downloads/premiumpulse-release.apk`
   + updated `version.json` (sha256/size) to `main`. Vercel then
   serves both; the download card and in-app update read them.

## One-time setup (Mahadi)

1. **Workflow file**: `.github/workflows/android.yml` cannot be
   pushed by the Muse GitHub App (403). Upload it once via
   github.com → Add file → Upload files, keeping the exact path
   `.github/workflows/android.yml`.
2. **Signing secrets** (repo → Settings → Secrets and variables
   → Actions): `PP_KEYSTORE_B64`, `PP_KEYSTORE_PASSWORD`,
   `PP_KEY_ALIAS`, `PP_KEY_PASSWORD`. Values are in
   `~/workspace/premiumpulse-signing/SECRETS.txt`; the keystore
   is `~/workspace/premiumpulse-signing/premiumpulse-release.jks`
   (alias `premiumpulse`). **Back both up** — phones refuse
   updates signed with any other key, and a lost keystore means
   users must uninstall/reinstall. Never commit either file.
3. Run the workflow once from `main` to publish the first APK.
   Until then the download card's APK link 404s.

## Local development

`npm install`, `npm run build`, `npx cap sync android`,
`npm run android:assets` (launcher icons + splash from
`public/premium-pulse-app-icon.png`; generated PNGs are never
committed), then build with Gradle 8.14.3 + JDK 21:
`gradle -p android :app:assembleRelease`. Signing reads
`android/keystore.properties` (gitignored):

```
storeFile=/home/hatch/workspace/premiumpulse-signing/premiumpulse-release.jks
storePassword=<from SECRETS.txt>
keyAlias=premiumpulse
keyPassword=<from SECRETS.txt>
```

Without that file the release build is unsigned (CI fails fast
instead). The Gradle wrapper jar is a binary and is not
committed; CI installs Gradle via `gradle/actions/setup-gradle`.
