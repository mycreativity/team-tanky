// The game's static files over HTTP, in place of nginx (deploy/nginx.conf until the Node
// server; its rules moved here):
//   - Only what the browser loads (and downloads/, the Android app and its app.json, #119): index.html (also for / and /admin, the admin app; /admin/ redirects to /admin), style.css, version.txt and the
//     files under src/, vendor/, assets/ and levels/. Never server/, tests/, package files or
//     any dotfile; a path with a '.' or '..' segment (also percent-encoded), a backslash or a
//     NUL is refused, and a file whose real path (symlinks resolved) leaves the root too.
//     (src/sim/bot.js is served since task 22: the ?admin test match loads it for ?vsbot.)
//     Everything refused is a 404, like a file that is not there. Directories are 404 too
//     (nginx's try_files found no index file in them either). Only GET and HEAD.
//   - MIME types: nginx's mime.types lacked .glb and .u16, so they were set per location;
//     here every type the game uses is in MIME below. A .js file must be text/javascript
//     (served as octet-stream, browsers refuse the ES modules).
//   - Caching: the game has no build step, so files change in place on every deploy. Browsers
//     may keep them but always revalidate: Cache-Control: no-cache on every response, a
//     strong ETag from the file's content (not its mtime: Coolify clones afresh on every
//     deploy, and an mtime tag would make every phone fetch all 50 MB again), and 304 when
//     If-None-Match names it.
//   - gzip (nginx: gzip_types ... gzip_min_length 1024) for HTML, JavaScript, CSS, JSON, SVG,
//     .u16, .glb and .tktx of 1024 bytes or more when the request accepts gzip. Compressed once, in
//     the background (zlib.gzip, not the sync call: height.u16 is 5 MB), and kept in memory;
//     concurrent first requests share the one compression. The gzip body has its own ETag
//     (a strong tag names one byte sequence), and these responses carry Vary: Accept-Encoding.
//     Exception: a plain (not gzipped) file over 8 MB, the Android APK, gets a weak W/"size-mtime" tag so
//     the first request does not read it whole into memory.
// The plain bodies are streamed from disk; only ETags and gzip bodies are cached, per file,
// and computed again when the file's size or mtime changes.

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { promisify } from 'node:util';
import { pipeline } from 'node:stream';

const gzip = promisify(zlib.gzip);

const TOP_FILES = new Set(['index.html', 'style.css', 'version.txt']);
const TOP_DIRS = new Set(['src', 'vendor', 'assets', 'levels', 'downloads']);
const AI_FILES = new Set(['ai/rts_bot.onnx', 'ai/ai_schema.json']); // story 12: the bot's model and schema only (not the training or Unity sources)
const SERVER_ONLY = new Set(); // under src/ but never loaded by the page (none now)
const GZIP_MIN = 1024; // bytes
const HASH_MAX = 8 * 1024 * 1024; // a file above this gets a weak size-mtime ETag: never read whole into memory (the Android APK, 43 MB)

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json', // the web app manifest (polish task 12); under GZIP_MIN, so never gzipped
  '.txt': 'text/plain; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.glb': 'model/gltf-binary',
  '.u16': 'application/octet-stream',
  '.tktx': 'application/octet-stream', // ASTC textures (#135, src/render/astc_container.js); gzip takes about 13 % (ground) to 42 % (atlas) off
  '.bin': 'application/octet-stream',
  '.wasm': 'application/wasm',
  '.onnx': 'application/octet-stream', // the bot's macro model (story 12)
  '.m4a': 'audio/mp4', // sound (AAC), not gzipped: already compressed
  '.mp3': 'audio/mpeg',
  '.apk': 'application/vnd.android.package-archive', // the Android app (#119), served as an attachment, never gzipped
  '.woff2': 'font/woff2', // the interface's fonts (assets/fonts), not gzipped: already compressed
};
const COMPRESSIBLE = new Set(['.html', '.js', '.mjs', '.css', '.json', '.svg', '.u16', '.glb', '.tktx']);

const cache = new Map(); // absolute path -> Promise<{size, mtimeMs, etag, gz: Promise<{body, etag}> | null}>
const realRoots = new Map(); // root -> Promise<real path of root>

/**
 * Answers `req` from the files under `root` (see the header). Always ends the response;
 * resolves when it has been handed off.
 */
export async function serveStatic(req, res, root) {
  try {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, { Allow: 'GET, HEAD', 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-cache' });
      res.end('Method not allowed\n');
      return;
    }
    if (/^\/admin\/(?:[?#]|$)/.test(req.url ?? '')) { // the page's files are relative to /, so /admin/ moves to /admin
      res.writeHead(301, { Location: `/admin${req.url.slice(7)}`, 'Cache-Control': 'no-cache' });
      res.end();
      return;
    }
    const rel = allowedPath(req.url);
    if (!rel) return notFound(res);
    const file = path.join(root, ...rel);
    let realRoot = realRoots.get(root);
    if (!realRoot) realRoots.set(root, (realRoot = fs.promises.realpath(root)));
    let real, stat;
    try {
      real = await fs.promises.realpath(file);
      stat = await fs.promises.stat(real);
    } catch {
      return notFound(res);
    }
    if (!stat.isFile() || !real.startsWith((await realRoot) + path.sep)) return notFound(res);

    const ext = path.extname(real).toLowerCase();
    const entry = await entryOf(real, stat, COMPRESSIBLE.has(ext) && stat.size >= GZIP_MIN);
    const headers = {
      'Content-Type': MIME[ext] ?? 'application/octet-stream',
      'Cache-Control': 'no-cache',
      'X-Content-Type-Options': 'nosniff',
    };
    if (ext === '.apk') headers['Content-Disposition'] = 'attachment; filename="wolfram-valley.apk"';
    if (entry.gz) headers.Vary = 'Accept-Encoding';
    const gz = entry.gz && acceptsGzip(req.headers['accept-encoding']) ? await entry.gz : null;
    headers.ETag = gz ? gz.etag : entry.etag;
    if (matches(req.headers['if-none-match'], headers.ETag)) {
      delete headers['Content-Type'];
      res.writeHead(304, headers);
      res.end();
      return;
    }
    if (gz) {
      headers['Content-Encoding'] = 'gzip';
      headers['Content-Length'] = gz.body.length;
      res.writeHead(200, headers);
      res.end(req.method === 'HEAD' ? undefined : gz.body);
      return;
    }
    headers['Content-Length'] = entry.size;
    res.writeHead(200, headers);
    if (req.method === 'HEAD') return void res.end();
    // pipeline closes the file when the client goes away mid-download (pipe would leak it).
    pipeline(fs.createReadStream(real), res, () => {});
  } catch {
    if (!res.headersSent) {
      res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-cache' });
      res.end('Server error\n');
    } else res.destroy();
  }
}

/**
 * The path segments of an allowed request target (query dropped, percent-decoded, empty
 * segments merged, '/' as index.html), or null when it is not one the browser may load.
 */
export function allowedPath(url) {
  if (typeof url !== 'string' || !url.startsWith('/')) return null;
  const raw = url.split(/[?#]/, 1)[0];
  let decoded;
  try {
    decoded = decodeURIComponent(raw);
  } catch {
    return null;
  }
  if (/[\0\\]/.test(decoded)) return null;
  const parts = decoded.split('/').filter((p) => p !== '');
  if (parts.some((p) => p.startsWith('.'))) return null; // '.', '..' and dotfiles
  if (parts.length === 0) return ['index.html'];
  if (parts.length === 1 && parts[0] === 'admin') return ['index.html']; // the admin app (src/main.js opens it for this path)
  if (parts.length === 1) return TOP_FILES.has(parts[0]) ? parts : null;
  if (SERVER_ONLY.has(parts.join('/'))) return null;
  if (parts[0] === 'ai') return AI_FILES.has(parts.join('/')) ? parts : null;
  return TOP_DIRS.has(parts[0]) ? parts : null;
}

/** The cached ETag (and gzip body) of a file, made again when it changed on disk. */
async function entryOf(file, stat, compress) {
  const hit = cache.get(file);
  if (hit) {
    const e = await hit.catch(() => null);
    if (e && e.size === stat.size && e.mtimeMs === stat.mtimeMs) return e;
  }
  const made = (async () => {
    if (stat.size > HASH_MAX && !compress) { // large and not compressed: the tag names size and mtime, the file is only streamed
      return { size: stat.size, mtimeMs: stat.mtimeMs, etag: `W/"${stat.size.toString(36)}-${Math.floor(stat.mtimeMs).toString(36)}"`, gz: null };
    }
    const body = await fs.promises.readFile(file);
    const hash = crypto.createHash('sha256').update(body).digest('base64url').slice(0, 27);
    const e = { size: body.length, mtimeMs: stat.mtimeMs, etag: `"${hash}"`, gz: null };
    if (compress) {
      e.gz = gzip(body, { level: 9 }).then((z) => ({ body: z, etag: `"${hash}-gz"` }));
      e.gz.catch(() => cache.delete(file)); // try again next time
    }
    return e;
  })();
  cache.set(file, made);
  made.catch(() => cache.delete(file));
  return made;
}

/** True when an Accept-Encoding header allows gzip (not with q=0). */
function acceptsGzip(header) {
  if (typeof header !== 'string') return false;
  for (const part of header.split(',')) {
    const [name, ...params] = part.trim().toLowerCase().split(';');
    if (name.trim() !== 'gzip' && name.trim() !== '*') continue;
    const q = params.map((p) => p.trim()).find((p) => p.startsWith('q='));
    return !q || Number(q.slice(2)) > 0;
  }
  return false;
}

/** True when If-None-Match names `etag` (weak comparison, as RFC 9110 asks for this header). */
function matches(header, etag) {
  if (typeof header !== 'string') return false;
  if (header.trim() === '*') return true;
  return header.split(',').some((t) => t.trim().replace(/^W\//, '') === etag.replace(/^W\//, ''));
}

function notFound(res) {
  res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-cache' });
  res.end('Not found\n');
}
