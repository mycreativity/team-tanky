// Reads levels/<name>/ from disk the way the page does (level.json, then the files it names),
// for tests on the exported level folders. Not a test file itself.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { decodePng } from '../../src/world/png.js';
import { buildLevel, parseLevelJson } from '../../src/world/level.js';
import { inflateNode } from '../../tools/png_node.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

/** {meta, files, level} of levels/<name>/. */
export async function loadLevelFolder(name) {
  const dir = path.join(ROOT, 'levels', name);
  const read = (file) => new Uint8Array(fs.readFileSync(path.join(dir, file)));
  const meta = parseLevelJson(fs.readFileSync(path.join(dir, 'level.json'), 'utf8'));
  const png = (file) => decodePng(read(file), inflateNode);
  const files = {
    height: read(meta.height.file),
    groundA: await png(meta.ground.files[0]),
    groundB: await png(meta.ground.files[1]),
    bake: await png(meta.bake.file),
    shore: await png(meta.shore.file),
    props: JSON.parse(fs.readFileSync(path.join(dir, meta.props), 'utf8')),
    decals: JSON.parse(fs.readFileSync(path.join(dir, meta.decals), 'utf8')),
  };
  if (meta.pathDir) files.pathDir = await png(meta.pathDir.file);
  // The base buildings, as the page and the server read them (level.js; optional: the test levels have none).
  const sites = path.join(dir, 'base_sites.json');
  if (fs.existsSync(sites)) files.baseSites = JSON.parse(fs.readFileSync(sites, 'utf8'));
  return { meta, files, level: buildLevel(meta, files) };
}
