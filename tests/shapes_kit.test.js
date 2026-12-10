// The shape blocks of the unit kit (tools/blender/kit/shapes.py: bevelled boxes, lofts, wheels,
// track runs, tubes) and the UVs in props.Geo, checked in Blender by
// tools/blender/kit/shapes_selftest.py on small synthetic pieces. Skipped with a note where
// Blender is not installed, as the game itself never needs it.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BLENDER = process.env.BLENDER ?? '/Applications/Blender.app/Contents/MacOS/Blender';
const skip = existsSync(BLENDER) ? false : `Blender is needed (${BLENDER} not found; set BLENDER)`;

function run() {
  const stdout = execFileSync(
    BLENDER,
    ['--background', '--factory-startup', '--python-exit-code', '1', '--python', path.join(ROOT, 'tools/blender/kit/shapes_selftest.py')],
    { cwd: ROOT, encoding: 'utf8', timeout: 180000, stdio: ['ignore', 'pipe', 'pipe'] },
  );
  const line = stdout.split('\n').find((l) => l.startsWith('SHAPES_SELFTEST '));
  assert.ok(line, `no SHAPES_SELFTEST line in Blender's output:\n${stdout}`);
  return JSON.parse(line.slice('SHAPES_SELFTEST '.length));
}

const out = skip ? {} : run();

test('bevel_box: 44 triangles, exact bounds, soft chamfers, closed', { skip }, () => {
  const b = out.bevel_box;
  assert.equal(b.tris, 44);
  assert.equal(b.returned, 44);
  assert.deepEqual(b.bounds, [[-1, -0.5, -0.5], [1, 0.5, 0.5]]);
  assert.equal(b.flat, 12, 'the six faces are flat');
  assert.equal(b.soft, 32, '12 edge and 8 corner chamfers are soft');
  assert.equal(b.chamfer_faces, 32, 'faces not along an axis are the chamfers');
  assert.ok(b.chamfer_soft, 'every chamfer face is soft');
  assert.ok(b.closed);
  assert.equal(b.facing_out, 1, 'every face faces out');
  assert.ok(b.volume > 0.97 * 2 && b.volume < 2, `volume just under the box's 2 m3 (${b.volume})`);
});

test('loft: crease None keeps every edge sharp, an empty set rounds every band, closed', { skip }, () => {
  const { none, empty, one, clockwise } = out.loft;
  assert.equal(none.tris, 2 * 4 * 2 + 2 * 4, 'two bands of four quads plus two capped ends');
  assert.equal(none.returned, none.tris);
  assert.deepEqual(none.nmodes, ['flat']);
  assert.equal(empty.round, 16, 'every side face round (ends flat)');
  assert.equal(one.round, 8, 'a crease at ring vertex 0 makes both faces beside it flat');
  for (const l of [none, empty, one, clockwise]) {
    assert.ok(l.closed);
    assert.equal(l.facing_out, 1, 'every face faces out');
  }
});

test('wheel: closed tread with radial normals, no inner face', { skip }, () => {
  const w = out.wheel;
  assert.equal(w.returned, w.tris);
  assert.equal(w.tread, 36, '18 quads round the tread');
  assert.equal(w.tread_once, 36, 'only the two rims of the tread are open edges');
  assert.equal(w.tread_other, 0);
  assert.ok(w.tread_twice >= 18, 'every edge across the tread is shared by two faces');
  assert.ok(w.tread_worst_deg < 5, `tread normals within 5 degrees of radial (worst ${w.tread_worst_deg.toFixed(2)})`);
  assert.equal(w.tread_facing_out, 1, 'the tread faces away from the axle');
  assert.equal(w.inner_faces, 0, 'no face looks along the axle inwards');
  assert.ok(out.wheel_bolts.tris_bolts > out.wheel_bolts.tris_plain, 'bolts add triangles');
});

test('wheel: face_only is the outer face alone, one flat disc facing along the axle', { skip }, () => {
  const w = out.wheel_face;
  assert.equal(w.returned, w.tris);
  assert.equal(w.tris, 8, 'a fan of 8 triangles');
  assert.equal(w.facing_out, 8, 'every triangle faces along +axis');
  assert.ok(Math.abs(w.y[0] - 0.15) < 1e-6 && Math.abs(w.y[1] - 0.15) < 1e-6, `the disc lies on the outer face (${w.y})`);
});

test('track_run: links add triangles, both runs are closed loops at the given y', { skip }, () => {
  const { plain, links } = out.track_run;
  assert.equal(plain.returned, plain.tris);
  assert.equal(links.returned, links.tris);
  assert.ok(links.tris > plain.tris, `linked ${links.tris} > plain ${plain.tris}`);
  assert.ok(plain.closed, 'the plain belt is closed');
  assert.ok(links.closed, 'the linked belt is closed');
  assert.ok(plain.volume > 0 && links.volume > plain.volume, `faces out: volumes ${plain.volume}, ${links.volume}`);
  assert.ok(Math.abs(plain.y[0] - 0.95) < 1e-6 && Math.abs(plain.y[1] - 1.45) < 1e-6, `plain belt spans y 0.95..1.45 (${plain.y})`);
});

test('track_run: pads_below keeps the pads to the lower run (the upper run hides under skirts)', { skip }, () => {
  const { plain, links, lower } = out.track_run;
  assert.equal(lower.returned, lower.tris);
  assert.ok(lower.pads > 0 && lower.tris < links.tris, `${lower.pads} pads, ${lower.tris} < ${links.tris} triangles`);
  assert.equal((lower.tris - plain.tris) % 12, 0, 'whole pads of 12 triangles');
  // a pad centred just under the line reaches at most half a pad length and its height above it
  assert.ok(lower.pad_top < 0.3 + 0.1, `pads reach z ${lower.pad_top}`);
  assert.ok(lower.closed, 'belt and pads closed');
});

test('tube: smooth radial sides, capped', { skip }, () => {
  const t = out.tube;
  assert.equal(t.tris, 4 * 12);
  assert.equal(t.returned, t.tris);
  assert.equal(t.sides, 24);
  assert.ok(t.worst_deg < 1, `side normals radial (worst ${t.worst_deg.toFixed(2)})`);
  assert.ok(t.closed);
  assert.equal(t.facing_out, 1, 'every face faces out');
  assert.ok(Math.abs(t.volume - Math.PI * 0.01 * 2) < 0.01, `volume near pi r2 l (${t.volume})`);
});

test('Geo.uv and uv2: three per face after every block and after merge; a flip keeps each on its corner', { skip }, () => {
  for (const [name, ok] of out.uv.lengths) assert.ok(ok, `${name}: len(uv) == len(uv2) == 3 * len(f)`);
  const { faces, uv } = out.uv.flip;
  assert.deepEqual(uv.slice(0, 3), [[0, 0], [0, 0], [0, 0]], 'default uv is (0, 0)');
  assert.deepEqual(faces[1], [0, 2, 1], 'the second triangle was flipped');
  assert.deepEqual(uv.slice(3), [[0.1, 0.2], [0.5, 0.6], [0.3, 0.4]], 'uvs follow their corners');
  assert.deepEqual(out.uv.merged_tail, uv, 'merge copies uv');
  const { uv2 } = out.uv.flip;
  assert.deepEqual(uv2.slice(0, 3), [[-1, -1], [-1, -1], [-1, -1]], 'default uv2 is (-1, -1)');
  assert.deepEqual(uv2.slice(3), [[1, 0], [3, 1], [2, 0.5]], 'uv2s follow their corners');
  assert.deepEqual(out.uv.merged_tail2, uv2, 'merge copies uv2');
});

test('make_object: UVMap and UVMap2 (TEXCOORD_1, v flipped for Blender) only when some uv is non-zero, with the Geo\'s values', { skip }, () => {
  assert.deepEqual(out.make_object.plain_layers, []);
  assert.deepEqual(out.make_object.uv_layers, ['UVMap', 'UVMap2']);
  assert.ok(out.make_object.uv_match);
  assert.ok(out.make_object.uv2_match, 'UVMap2 holds (u, 1 - v) of Geo.uv2');
});
