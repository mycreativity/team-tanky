// Writes the size lists the loading screen counts bytes with (src/level/load_progress.js):
//   node tools/write_sizes.mjs
//   levels/<name>/sizes.json   {files: {path: bytes} of the files the page fetches for the level
//                               (ground_far.* only with groundFar:baked),
//                               models: the model names its props use (the most: with the _mid trees)}
//   assets/sizes.json          {files: {path: bytes}} of assets/models, assets/textures, assets/decals, assets/compressed
// Paths are from the site's root; sizes are on disk (the page counts decoded bytes, also when the
// server gzips). Run it again after a level is rebuilt or an asset changes: tests/load_sizes.test.js
// fails until it has been. The page works without these files (then without a known total).
// Not the Blender build: a plain Node script over the files that are there.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseLevelJson, BASE_SITES, SCRAP_FILE } from '../src/world/level.js';
import { kitModelNames } from '../src/render/props_layout.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const size = (rel) => fs.statSync(path.join(ROOT, rel)).size;
const sorted = (o) => Object.fromEntries(Object.entries(o).sort(([a], [b]) => a.localeCompare(b)));

/** The sizes.json content of levels/<name>/ (the files load_level.js fetches). */
export function levelSizes(name) {
  const dir = `levels/${name}/`;
  const meta = parseLevelJson(fs.readFileSync(path.join(ROOT, dir, 'level.json'), 'utf8'));
  const names = ['level.json', meta.height.file, ...meta.ground.files, meta.bake.file, meta.shore.file, meta.props, meta.decals];
  if (meta.pathDir) names.push(meta.pathDir.file);
  // ground_far.*: the far bake (#213, tools/textures/bake_ground_far.mjs), fetched with groundFar:baked
  for (const f of [BASE_SITES, SCRAP_FILE, 'ground_far.json', 'ground_far.tktx']) if (fs.existsSync(path.join(ROOT, dir, f))) names.push(f);
  const props = JSON.parse(fs.readFileSync(path.join(ROOT, dir, meta.props), 'utf8'));
  const list = Array.isArray(props) ? props : props.props ?? [];
  return {
    files: sorted(Object.fromEntries(names.map((f) => [dir + f, size(dir + f)]))),
    models: kitModelNames({ props: list }, { mid: true }),
  };
}

/** The sizes.json content of assets/. */
export function assetSizes() {
  const files = {};
  for (const d of ['models', 'textures', 'decals', 'compressed']) {
    // models/ has folders (units/<id>/, buildings/<id>/, units/_shared/; src/render/model_files.js): walk them
    const walk = (rel) => {
      for (const e of fs.readdirSync(path.join(ROOT, rel), { withFileTypes: true })) {
        if (e.isDirectory()) walk(`${rel}/${e.name}`);
        else if (/\.(glb|jpg|png|json|tktx)$/.test(e.name)) files[`${rel}/${e.name}`] = size(`${rel}/${e.name}`);
      }
    };
    walk(`assets/${d}`);
  }
  return { files: sorted(files) };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const write = (rel, data) => fs.writeFileSync(path.join(ROOT, rel), JSON.stringify(data) + '\n');
  write('assets/sizes.json', assetSizes());
  for (const name of fs.readdirSync(path.join(ROOT, 'levels'))) {
    if (!fs.existsSync(path.join(ROOT, 'levels', name, 'level.json'))) continue;
    write(`levels/${name}/sizes.json`, levelSizes(name));
    console.log(`levels/${name}/sizes.json`);
  }
  console.log('assets/sizes.json');
}
