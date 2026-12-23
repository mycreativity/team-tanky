// The live-update manifest for the Android app (a Capacitor shell, @capawesome/capacitor-live-update
// in "manifest" mode): the app downloads the game's browser files one by one from /app/*.
//
//   GET /app/latest.json        { bundleId, protocol, minShell, url }: what the app compares with what it has.
//   GET /app/files?href=<path>  one bundle file, with X-Checksum (SHA-256 hex) for the plugin to verify;
//                               href=capawesome-live-update-manifest.json is the manifest itself:
//                               a JSON array of { href, checksum, sizeInBytes }.
//
// The bundle: index.html, style.css, src/, vendor/, assets/ and levels/<name>/ of every level of src/net/levels.js LEVELS.
// Not the /admin page (src/admin/, #448): an app never opens it. Its overrides.js goes: src/main.js imports it.
// Not version.txt (it changes on every commit, so every bundle would), not ai/, not other levels.
// bundleId is the first 16 hex characters of the SHA-256 of the manifest text, so an unchanged set
// of files keeps its id across deploys. The manifest is built once, lazily, on the first /app/*
// request, and kept for the life of the process: the files only change by redeploy.
// APP_MIN_SHELL is the lowest app versionCode that can run this bundle: raise it by hand in the
// same commit as a game change that needs a new native plugin.

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { pipeline } from 'node:stream';
import { allowedPath } from './static.js';
import { LEVELS } from '../src/net/levels.js';

export const BUNDLE_FILES = ['index.html', 'style.css'];
export const BUNDLE_DIRS = ['src', 'vendor', 'assets', ...LEVELS.map((l) => `levels/${l.name}`)];
export const ADMIN_DIR = 'src/admin/', ADMIN_SHARED = ['src/admin/overrides.js'];
export const MANIFEST_FILE = 'capawesome-live-update-manifest.json';
export const APP_MIN_SHELL = 1;

const sha256 = (data) => crypto.createHash('sha256').update(data).digest('hex');

/** Sorted, '/'-separated paths (relative to `root`) of the bundle's files; dotfiles and dot folders left out. */
export async function listBundleFiles(root) {
  const out = [];
  const walk = async (rel) => {
    let entries;
    try {
      entries = await fs.promises.readdir(path.join(root, ...rel.split('/')), { withFileTypes: true });
    } catch (err) {
      if (err.code === 'ENOENT') return;
      throw err;
    }
    for (const e of entries) {
      if (e.name.startsWith('.')) continue;
      const child = `${rel}/${e.name}`;
      if (e.isDirectory()) await walk(child);
      else if (e.isFile() && (!child.startsWith(ADMIN_DIR) || ADMIN_SHARED.includes(child))) out.push(child);
    }
  };
  for (const f of BUNDLE_FILES) {
    if (fs.existsSync(path.join(root, f))) out.push(f);
  }
  for (const d of BUNDLE_DIRS) await walk(d);
  return out.sort();
}

/** {items: [{href, checksum, sizeInBytes}], text: JSON of items, bundleId} of the bundle under `root`. */
export async function buildManifest(root) {
  const items = [];
  for (const href of await listBundleFiles(root)) {
    const data = await fs.promises.readFile(path.join(root, ...href.split('/')));
    items.push({ href, checksum: sha256(data), sizeInBytes: data.length });
  }
  const text = JSON.stringify(items);
  return { items, text, bundleId: sha256(text).slice(0, 16) };
}

/** A manifest() for handleAppRequest: built on the first call, the one promise shared and kept (a failure is not). */
export function lazyManifest(root) {
  let promise = null;
  return () => promise ??= buildManifest(root).catch((err) => { promise = null; throw err; });
}

const headers = (extra = {}) => ({ 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-cache', ...extra });

function send(res, status, body, extra) {
  res.writeHead(status, headers({ 'Content-Type': 'text/plain; charset=utf-8', ...extra }));
  res.end(body);
}

async function answer(req, res, url, { manifest, root, protocol }) {
  const m = await manifest();
  if (url.pathname === '/app/latest.json') {
    const proto = String(req.headers['x-forwarded-proto'] ?? '').split(',')[0].trim() === 'https' ? 'https' : 'http';
    const body = JSON.stringify({ bundleId: m.bundleId, protocol, minShell: APP_MIN_SHELL, url: `${proto}://${req.headers.host ?? 'localhost'}/app/files` });
    res.writeHead(200, headers({ 'Content-Type': 'application/json' }));
    res.end(body);
    return;
  }
  if (url.pathname !== '/app/files') return send(res, 404, 'Not found\n');
  const href = url.searchParams.get('href');
  if (href === MANIFEST_FILE) {
    res.writeHead(200, headers({ 'Content-Type': 'application/json', 'X-Checksum': sha256(m.text) }));
    res.end(m.text);
    return;
  }
  const item = href ? m.items.find((i) => i.href === href) : null;
  const rel = item ? allowedPath(`/${href}`) : null;
  if (!rel) return send(res, 404, 'Not found\n');
  const stream = fs.createReadStream(path.join(root, ...rel));
  stream.on('error', () => { if (!res.headersSent) send(res, 404, 'Not found\n'); else res.destroy(); });
  stream.on('open', () => {
    res.writeHead(200, headers({ 'Content-Type': 'application/octet-stream', 'Content-Length': item.sizeInBytes, 'X-Checksum': item.checksum }));
    pipeline(stream, res, () => {}); // closes the file when the client goes away mid-download (pipe would leak it)
  });
}

/**
 * Answers the /app/* routes (see the header); false for any other path. `ctx`: manifest() resolves
 * the manifest ({items, text, bundleId}), `root` the repository, `protocol` the net PROTOCOL_VERSION.
 */
export function handleAppRequest(req, res, ctx) {
  let url;
  try {
    url = new URL(req.url ?? '', 'http://localhost');
  } catch {
    return false;
  }
  if (!url.pathname.startsWith('/app/')) return false;
  if (req.method !== 'GET') {
    send(res, 405, 'Method not allowed\n', { Allow: 'GET' });
    return true;
  }
  answer(req, res, url, ctx).catch(() => { if (!res.headersSent) send(res, 500, 'Server error\n'); else res.destroy(); });
  return true;
}
