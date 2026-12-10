// Copies the game's browser files (the live-update bundle, server/app_bundle.js) into app/www/,
// the built-in bundle that Capacitor packs into the APK. Next to them goes the bundle's manifest,
// byte for byte the text the server serves: the game hashes that file to know its own bundle id
// (src/platform/live_update.js), and the plugin copies unchanged files from it on the first update
// instead of downloading them.
//
//   node scripts/copy-web.mjs        (npm run copy)

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { listBundleFiles, buildManifest, MANIFEST_FILE } from '../../server/app_bundle.js';

const appDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const repoRoot = path.resolve(appDir, '..');
const www = path.join(appDir, 'www');

const files = await listBundleFiles(repoRoot);
const manifest = await buildManifest(repoRoot);
if (manifest.items.length !== files.length) throw new Error('the bundle changed while it was being read; run again');

await fs.promises.rm(www, { recursive: true, force: true });
let bytes = 0;
for (const href of files) {
  const from = path.join(repoRoot, ...href.split('/'));
  const to = path.join(www, ...href.split('/'));
  await fs.promises.mkdir(path.dirname(to), { recursive: true });
  await fs.promises.copyFile(from, to);
  bytes += (await fs.promises.stat(to)).size;
}
const manifestPath = path.join(www, MANIFEST_FILE);
await fs.promises.writeFile(manifestPath, manifest.text);

// The game computes its id from the file as written: it must be the server's.
const written = await fs.promises.readFile(manifestPath);
const ownId = crypto.createHash('sha256').update(written).digest('hex').slice(0, 16);
if (ownId !== manifest.bundleId) throw new Error(`the written manifest hashes to ${ownId}, not ${manifest.bundleId}`);

console.log(`app/www: ${files.length} files, ${(bytes / 1e6).toFixed(1)} MB, bundleId ${manifest.bundleId}`);
