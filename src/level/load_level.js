// Loads a level folder (levels/<name>/, exported by tools/blender/build_level.py) into the
// in-memory Level of src/world/level.js: level.json first, then the files it names, all in
// parallel. The PNGs are decoded by png.js with the browser's DecompressionStream as inflate.
//
// Errors, never half a level:
//   - a file that cannot be fetched (network, HTTP 404, a download that breaks off...):
//     Error('Could not load level <name>: <file>: <reason>')
//   - a level name with '/', a backslash or '..' in it (only folders directly in levels/ are levels):
//     Error('Could not load level <name>: not a level name')
//   - a file that is there but wrong: Error('Invalid level: <what>'), from level.js, or
//     'Invalid level: <file>: <reason>' for a PNG or JSON file that does not decode.

import { parseLevelJson, buildLevel } from '../world/level.js';
import { decodePng } from '../world/png.js';

const FETCH_ATTEMPTS = 2;

/** zlib data in, raw bytes out: what decodePng needs, from the browser's DecompressionStream. */
export async function inflate(bytes) {
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/**
 * Loads levels/<name>/. `opts.fetch` and `opts.base` (default 'levels/') are there for the
 * tests; the page uses neither. Returns a Promise of the Level.
 */
export async function loadLevel(name, opts = {}) {
  const fetchFn = opts.fetch ?? globalThis.fetch.bind(globalThis);
  const base = opts.base ?? 'levels/';
  if (typeof name !== 'string' || name === '') throw new Error('Could not load level: no level name');
  if (/[\\/]|\.\./.test(name)) throw new Error(`Could not load level ${name}: not a level name`);
  const dir = `${base}${name}/`;

  async function get(file) {
    let response;
    for (let attempt = 1; !response; attempt++) {
      try {
        response = await fetchFn(dir + file);
      } catch (err) {
        // A network error (not an HTTP error) is tried once more: a dropped connection
        // while seven files load at once should not cost the whole level.
        if (attempt < FETCH_ATTEMPTS) continue;
        throw new Error(`Could not load level ${name}: ${file}: ${err && err.message ? err.message : err}`);
      }
    }
    if (!response.ok) {
      throw new Error(`Could not load level ${name}: ${file}: HTTP ${response.status} ${response.statusText || ''}`.trim());
    }
    return response;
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

  const meta = parseLevelJson(await text('level.json')); // throws 'Invalid level: ...'
  const [height, groundA, groundB, bake, shore, props, decals] = await Promise.all([
    bytes(meta.height.file),
    png(meta.ground.files[0]),
    png(meta.ground.files[1]),
    png(meta.bake.file),
    png(meta.shore.file),
    json(meta.props),
    json(meta.decals),
  ]);
  return buildLevel(meta, { height, groundA, groundB, bake, shore, props, decals });
}
