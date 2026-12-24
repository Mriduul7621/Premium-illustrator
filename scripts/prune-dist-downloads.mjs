#!/usr/bin/env node
/**
 * Prune published APKs from the web bundle before Capacitor sync.
 *
 * Why: the Android workflow publishes the signed APK into the repo
 * at public/downloads/premiumpulse-release.apk (Vercel serves it at
 * /downloads/). Vite copies all of public/ into dist/ on every
 * build, and `cap sync` then bundles dist/ into the next APK — so
 * each release recursively contained the previous release's APK and
 * grew by ~its own size every time (0.1.0 17.9MB -> 0.1.1 35.1MB
 * -> 0.1.2 51.0MB).
 *
 * This runs ONLY in the Android pipeline (wired into the
 * `android:assets` / `android:sync` npm scripts, which the Android
 * workflow invokes after `npm run build` and before
 * `npx cap sync android`). It must never run in the web build:
 * Vercel serves /downloads/premiumpulse-release.apk from the dist
 * it builds, so pruning there would break the website download.
 * public/ itself is never touched — only the dist copy.
 *
 * version.json is kept: it is tiny and the bundled copy is a
 * harmless fallback; only *.apk payloads are removed.
 */
import { existsSync, readdirSync, rmSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const downloadsDir = path.join(root, 'dist', 'downloads');

if (!existsSync(downloadsDir)) {
  console.log('prune-dist-downloads: no dist/downloads — nothing to prune');
  process.exit(0);
}

let pruned = 0;
for (const entry of readdirSync(downloadsDir)) {
  if (!entry.toLowerCase().endsWith('.apk')) continue;
  const file = path.join(downloadsDir, entry);
  const size = statSync(file).size;
  rmSync(file);
  pruned += 1;
  console.log(`prune-dist-downloads: removed dist/downloads/${entry} (${size} bytes)`);
}
if (pruned === 0) {
  console.log('prune-dist-downloads: no APK in dist/downloads — nothing to prune');
}
