// Loads a level folder (levels/<name>/) from disk into the Level of src/world/level.js, for
// the server: the same files and checks as the page's src/level/load_level.js, read with
// node:fs, the PNGs decoded by src/world/png.js with zlib.inflateSync as its inflate.
// Errors as there: 'Could not load level <name>: ...' for a bad name or a missing file,
// 'Invalid level: ...' for a file that is there but wrong.

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { decodePng } from '../src/world/png.js';
import { buildLevel, parseLevelJson, CAPTURE_POINTS, BASE_SITES } from '../src/world/level.js';

const inflate = async (bytes) => new Uint8Array(zlib.inflateSync(bytes));

/** Loads <root>/levels/<name>/. Returns a Promise of the Level. */
export async function loadLevelFromDisk(root, name) {
  if (typeof name !== 'string' || !/^[A-Za-z0-9_-]+$/.test(name)) throw new Error(`Could not load level ${name}: not a level name`);
  const dir = path.join(root, 'levels', name);
  const read = async (file) => {
    try {
      return await fs.promises.readFile(path.join(dir, file));
    } catch (err) {
      throw new Error(`Could not load level ${name}: ${file}: ${err.message}`);
    }
  };
  const bytes = async (file) => new Uint8Array(await read(file));
  const png = async (file) => {
    const data = await bytes(file);
    try {
      return await decodePng(data, inflate);
    } catch (err) {
      throw new Error(`Invalid level: ${file}: ${err.message}`);
    }
  };
  const json = async (file) => {
    const text = (await read(file)).toString('utf8');
    try {
      return JSON.parse(text);
    } catch (err) {
      throw new Error(`Invalid level: ${file} is not JSON (${err.message})`);
    }
  };

  const optionalJson = async (file) => {
    if (!fs.existsSync(path.join(dir, file))) return null; // no small points, no base buildings (level.js)
    return json(file);
  };

  const meta = parseLevelJson((await read('level.json')).toString('utf8'));
  const [height, groundA, groundB, bake, shore, props, decals, pathDir, capturePoints, baseSites] = await Promise.all([
    bytes(meta.height.file),
    png(meta.ground.files[0]),
    png(meta.ground.files[1]),
    png(meta.bake.file),
    png(meta.shore.file),
    json(meta.props),
    json(meta.decals),
    meta.pathDir ? png(meta.pathDir.file) : undefined,
    optionalJson(CAPTURE_POINTS),
    optionalJson(BASE_SITES),
  ]);
  return buildLevel(meta, { height, groundA, groundB, bake, shore, props, decals, pathDir, capturePoints, baseSites });
}
