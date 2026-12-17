// What a level's far bake (issue #213, levels/<name>/ground_far.tktx) was made from, as hashes:
// tools/textures/bake_ground_far.mjs writes them into the sidecar (ground_far.json `inputs`), and
// tests/ground_far.test.js computes them again and fails on a difference, so a changed paint mask,
// height, ground texture or albedo shader cannot ship with a stale bake.
//
// Hashed (everything the painted albedo reads, terrain_view.js ALBEDO_PAINTED):
//   height           height.u16: slope, normals, the view projection, rock's strata
//   ground_a/b       the paint masks
//   path_dir         the path-direction map (when the level has one)
//   decals           decals.json: the puddles that set the standing water and the wet rim
//   frame            the fields of level.json that place these grids (origin, size, grids), not the rest of it
//   water_field      src/render/water_field.js, the code that turns mud and puddles into water and wetness
//   textures         every assets/textures/*.jpg (the 15 ground layers, at the medium size)
//   albedoShader     terrain_view.js GROUND_ALBEDO_SOURCE: the bake's GLSL and the constants behind its uniforms
//   encoding         what code outside the GLSL does to the shader's inputs, by its results on fixed values, so that only a
//                    changed result counts: the size the ground layers are baked at (textures.js TEXTURE_SIZES.medium), the
//                    layers' colour scale (textures.js balance), the height texture (terrain_view.js heightOffsetOf, encodeHeights)
// Not hashed: how textures.js decodes and resizes the JPGs; the bake page and tool themselves, and GROUND_LITE / GROUND_LIGHT variants (the bake is the full path).
//
// Node only. The caller registers tests/helpers/three_loader.mjs first (terrain_view.js imports three).

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const sha = (data) => crypto.createHash('sha256').update(data).digest('hex');
/** Source text without comments and blank lines: an edited comment does not make the bake stale. */
const code = (text) => text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '').split('\n').map((l) => l.trim()).filter(Boolean).join('\n');

/** The `encoding` input (header): the results as text, 9 digits. */
export function encodingText({ TEXTURE_SIZES, balance, heightOffsetOf, encodeHeights }) {
  const range = { min: -6, max: 33.3 };
  const offset = heightOffsetOf(range);
  return JSON.stringify({
    size: TEXTURE_SIZES.medium,
    balance: balance([0.2, 0.4, 0.05], { r: 0.3, g: 0.1, b: 0.7 }).toArray().map((v) => v.toPrecision(9)),
    offset,
    heights: [...encodeHeights([range.min, -0.01, 0, 0.01, 1.23, 13.5, 26.07, range.max], offset)],
  });
}

/**
 * {name: sha256} of the far bake's inputs for levels/<name>/ under `root`. `modules`: the modules' values the hashes are
 * taken from, for the test (default: the game's own).
 */
export async function groundFarInputs(root, name, modules = null) {
  const { GROUND_ALBEDO_SOURCE, ...used } = modules ?? { ...await import('../../src/render/terrain_view.js'), ...await import('../../src/render/textures.js') };
  const dir = path.join(root, 'levels', name);
  const meta = JSON.parse(fs.readFileSync(path.join(dir, 'level.json'), 'utf8'));
  const file = (f) => sha(fs.readFileSync(path.join(dir, f)));
  const pick = ({ cell, nx, nz, min, step, channels }) => ({ cell, nx, nz, min, step, channels });
  const out = {
    height: file(meta.height.file),
    ground_a: file(meta.ground.files[0]),
    ground_b: file(meta.ground.files[1]),
    decals: file(meta.decals),
    frame: sha(JSON.stringify({ origin: meta.origin, size: meta.size, height: pick(meta.height), ground: pick(meta.ground), pathDir: meta.pathDir ? pick(meta.pathDir) : null })),
    water_field: sha(code(fs.readFileSync(path.join(root, 'src', 'render', 'water_field.js'), 'utf8'))),
    encoding: sha(encodingText(used)),
    albedoShader: sha([code(GROUND_ALBEDO_SOURCE.vertex), code(meta.camera ? GROUND_ALBEDO_SOURCE.turnedFragment : GROUND_ALBEDO_SOURCE.fragment), JSON.stringify(GROUND_ALBEDO_SOURCE.constants)].join('\n')),
  };
  if (meta.pathDir) out.path_dir = file(meta.pathDir.file);
  const tex = crypto.createHash('sha256');
  for (const f of fs.readdirSync(path.join(root, 'assets', 'textures')).filter((f) => f.endsWith('.jpg')).sort()) {
    tex.update(f + '\0').update(fs.readFileSync(path.join(root, 'assets', 'textures', f)));
  }
  out.textures = tex.digest('hex');
  return out;
}
