// Loads a level folder (levels/<name>/, exported by tools/blender/build_level.py) into the
// in-memory Level of src/world/level.js: level.json first, then the files it names, all in
// parallel. The PNGs are decoded by png.js with the browser's DecompressionStream as inflate.
//
// Errors, never half a level:
//   - a file that cannot be fetched (network, HTTP 404, a download that breaks off...):
//     Error('Could not load level <name>: <file>: <reason>')
//   - a level name other than letters, digits, '_' and '-' (only folders directly in levels/):
//     Error('Could not load level <name>: not a level name')
//   - capture_points.json and base_sites.json are optional: HTTP 404 means the level has none (level.js)
//   - a file that is there but wrong: Error('Invalid level: <what>'), from level.js, or
//     'Invalid level: <file>: <reason>' for a PNG or JSON file that does not decode.

import { parseLevelJson, buildLevel, CAPTURE_POINTS, BASE_SITES } from '../world/level.js';
import { decodePng } from '../world/png.js';
import { progress, track } from './loading.js';

const FETCH_ATTEMPTS = 4;
const FETCH_TIMEOUT_MS = 120000; // generous: jarvis serves over WiFi at a few hundred KB/s
const RETRY_DELAY_MS = 250; // times the attempt number: a busy dev server drops connections

/** zlib data in, raw bytes out: what decodePng needs, from the browser's DecompressionStream. */
export async function inflate(bytes) {
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/**
 * Loads levels/<name>/. `opts.fetch`, `opts.base` (default 'levels/') and `opts.retryDelay`
 * (ms, default RETRY_DELAY_MS) are there for the tests; the page uses none of them. Returns a Promise of the Level.
 */
export async function loadLevel(name, opts = {}) {
  const fetchFn = opts.fetch ?? globalThis.fetch.bind(globalThis);
  const base = opts.base ?? 'levels/';
  const retryDelay = opts.retryDelay ?? RETRY_DELAY_MS;
  if (typeof name !== 'string' || name === '') throw new Error('Could not load level: no level name');
  if (!/^[A-Za-z0-9_-]+$/.test(name)) throw new Error(`Could not load level ${name}: not a level name`);
  const dir = `${base}${name}/`;

  async function get(file, optional = false) {
    let response;
    for (let attempt = 1; !response; attempt++) {
      try {
        // A stalled request counts as a network error after FETCH_TIMEOUT_MS.
        response = await fetchFn(dir + file, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
      } catch (err) {
        // A network error (not an HTTP error) is tried again, a little later each time: a
        // dropped connection while many files load at once should not cost the whole level.
        if (attempt < FETCH_ATTEMPTS) {
          await new Promise((r) => setTimeout(r, retryDelay * attempt));
          continue;
        }
        throw new Error(`Could not load level ${name}: ${file}: ${err && err.message ? err.message : err}`);
      }
    }
    if (optional && response.status === 404) { progress.done(dir + file); return null; } // an optional file that is not there
    if (!response.ok) {
      throw new Error(`Could not load level ${name}: ${file}: HTTP ${response.status} ${response.statusText || ''}`.trim());
    }
    return track(response, dir + file); // the loading bar counts its bytes
  }
  // The body can still fail after the headers arrived (a dropped connection mid-download).
  async function body(file, read) {
    const response = await get(file);
    try {
      return await read(response);
    } catch (err) {
      throw new Error(`Could not load level ${name}: ${file}: ${err && err.message ? err.message : err}`);
    }
  }
  const bytes = (file) => body(file, async (r) => new Uint8Array(await r.arrayBuffer()));
  const text = (file) => body(file, (r) => r.text());
  const png = async (file) => {
    const data = await bytes(file);
    try {
      return await decodePng(data, inflate);
    } catch (err) {
      throw new Error(`Invalid level: ${file}: ${err.message}`);
    }
  };
  const json = async (file) => {
    const t = await text(file);
    try {
      return JSON.parse(t);
    } catch (err) {
      throw new Error(`Invalid level: ${file} is not JSON (${err.message})`);
    }
  };

  const optionalJson = async (file) => {
    const response = await get(file, true);
    if (!response) return null;
    let t;
    try { t = await response.text(); } catch (err) { throw new Error(`Could not load level ${name}: ${file}: ${err && err.message ? err.message : err}`); }
    try { return JSON.parse(t); } catch (err) { throw new Error(`Invalid level: ${file} is not JSON (${err.message})`); }
  };

  const meta = parseLevelJson(await text('level.json')); // throws 'Invalid level: ...'
  // the size list may name files this level does not fetch (path_dir.png): they leave the total
  progress.only('level', ['level.json', meta.height.file, ...meta.ground.files, meta.bake.file, meta.shore.file, meta.props, meta.decals,
    ...(meta.pathDir ? [meta.pathDir.file] : []), CAPTURE_POINTS, BASE_SITES].map((f) => dir + f));
  const [height, groundA, groundB, bake, shore, props, decals, pathDir, capturePoints, baseSites] = await Promise.all([
    bytes(meta.height.file),
    png(meta.ground.files[0]),
    png(meta.ground.files[1]),
    png(meta.bake.file),
    png(meta.shore.file),
    json(meta.props),
    json(meta.decals),
    meta.pathDir ? png(meta.pathDir.file) : undefined, // optional: only when level.json names it
    optionalJson(CAPTURE_POINTS), // optional: a 404 is no file (the single-point rule)
    optionalJson(BASE_SITES), // optional: a 404 is no file (no base buildings)
  ]);
  return buildLevel(meta, { height, groundA, groundB, bake, shore, props, decals, pathDir, capturePoints, baseSites });
}
