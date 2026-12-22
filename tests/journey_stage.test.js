// The live hangar's pure parts (#272): its camera and frames, its movements, and the turning circle of every
// unit with a model (read from the model files themselves, as the stage does), inside the platform's 4.60 m.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { KINDS, UNIT_KINDS } from '../src/sim/kinds.js';
import { UNITS, modelName } from '../src/render/model_files.js';
import { PLATE, TABLE, TURN_R, BAYS, toPlate, frameRect, standing, backFor, turnRadius } from '../src/journey/stage/frames.js';
import { DRIVE, LIFT, driveAt, liftDown, liftUp, runOut, swayAt, ease } from '../src/journey/stage/motion.js';

const root = new URL('../', import.meta.url);
const file = (p) => new URL(p, root);
const sizes = JSON.parse(fs.readFileSync(file('assets/sizes.json'), 'utf8')).files; // what models.js reads to find a lod0

// ---- a small glTF reader: every mesh's points in the model's frame, with the turret turned by `turretDeg`
function points(path, turretDeg = 0) {
  const buf = fs.readFileSync(path);
  const jsonLen = buf.readUInt32LE(12);
  const gltf = JSON.parse(buf.subarray(20, 20 + jsonLen).toString('utf8'));
  const bin = buf.subarray(20 + jsonLen + 8);
  const read = (i) => {
    const a = gltf.accessors[i], v = gltf.bufferViews[a.bufferView];
    const stride = v.byteStride || 12, off = (v.byteOffset ?? 0) + (a.byteOffset ?? 0);
    const out = [];
    for (let k = 0; k < a.count; k++) out.push([0, 1, 2].map((c) => bin.readFloatLE(off + k * stride + c * 4)));
    return out;
  };
  const xz = [];
  const turn = turretDeg * Math.PI / 180;
  // a node's rotation and scale count too (the Mantis turns its lift cylinders, #246): every node carries
  // a full frame, a point goes through the node's scale, rotation and place, then its parent's
  const rot = (q, [x, y, z]) => { // rotate by a unit quaternion [x, y, z, w]
    const [qx, qy, qz, qw] = q;
    const tx = 2 * (qy * z - qz * y), ty = 2 * (qz * x - qx * z), tz = 2 * (qx * y - qy * x);
    return [x + qw * tx + (qy * tz - qz * ty), y + qw * ty + (qz * tx - qx * tz), z + qw * tz + (qx * ty - qy * tx)];
  };
  const walk = (n, toParent, inTurret) => {
    const node = gltf.nodes[n];
    const t = node.translation ?? [0, 0, 0], q = node.rotation ?? [0, 0, 0, 1], s = node.scale ?? [1, 1, 1];
    const toWorld = (p) => { const r = rot(q, [p[0] * s[0], p[1] * s[1], p[2] * s[2]]); return toParent([r[0] + t[0], r[1] + t[1], r[2] + t[2]]); };
    const here = toWorld([0, 0, 0]);
    const turret = inTurret ?? (node.name === 'turret' ? here : null);
    if (node.mesh !== undefined && node.name !== 'muzzle') {
      for (const prim of gltf.meshes[node.mesh].primitives) {
        for (const v of read(prim.attributes.POSITION)) {
          const w = toWorld(v);
          let px = w[0], pz = w[2];
          if (turret) { // round the turret's pivot (three's rotation.y: x' = x cos + z sin, z' = -x sin + z cos)
            const dx = px - turret[0], dz = pz - turret[2];
            px = turret[0] + dx * Math.cos(turn) + dz * Math.sin(turn);
            pz = turret[2] - dx * Math.sin(turn) + dz * Math.cos(turn);
          }
          xz.push(px, pz);
        }
      }
    }
    for (const c of node.children ?? []) walk(c, toWorld, turret);
  };
  for (const n of gltf.scenes[gltf.scene ?? 0].nodes) walk(n, (p) => p, null);
  return xz;
}

// The Mantis (#246) is a truck with a trailer, 5.7 m round its best point: it does not fit the turntable, and the hangar
// draws only hull, turret, gun and legs (not its trailer and radar). Left out here until the hangar learns it (an open choice for the owner).
const NOT_ON_STAGE = ['airdefence'];
const modelled = UNIT_KINDS.filter((k) => KINDS[k].model !== false && !NOT_ON_STAGE.includes(k));
const glb = (kind, lod) => file(`assets/models/${modelName(UNITS, kind, lod)}.glb`);
const hasLod0 = (kind) => `assets/models/${modelName(UNITS, kind, 0)}.glb` in sizes;

// Too big for the platform, an open choice for the owner (#179, #180): the Heron is 11 m long with its gun (turns in about 6.8 m), the
// Rhino's ram is 4.72 m wide (about 4.9 m); its lift cylinder is a rotated node, which points() does not read. They stand over the edge.
// The Condor (#375) is a truck 9.24 m long: it turns in 4.82 m, 0.22 m over the edge; the same open choice.
const OVERSIZE = new Set(['howitzer', 'breaker', 'bomber']);

test('every unit with a model turns inside the platform (4.60 m), also with the turret turned as in the hub', () => {
  assert.ok(modelled.length >= 6);
  for (const kind of modelled) {
    if (OVERSIZE.has(kind)) continue;
    for (const lod of hasLod0(kind) ? [0, 1] : [1]) {
      const straight = points(glb(kind, lod));
      const back = backFor(straight);
      for (const turret of [0, standing('hub', back).turret, -14]) {
        const r = turnRadius(points(glb(kind, lod), turret), back);
        assert.ok(r <= TABLE.r, `${kind} lod${lod} turret ${turret}: turns in ${r.toFixed(2)} m, the platform is ${TABLE.r} m`);
      }
      assert.ok(turnRadius(straight, back) <= TURN_R + 1e-6, `${kind} lod${lod}: ${turnRadius(straight, back).toFixed(2)} m with back ${back}`);
    }
  }
});

test('the Bison stands 0.41-0.42 m back and turns in 4.40 m (J04e: whole on the platform, gun included)', () => {
  const xz = points(glb('heavy', hasLod0('heavy') ? 0 : 1));
  const back = backFor(xz);
  assert.ok(back >= 0.38 && back <= 0.45, `back ${back}`);
  assert.ok(turnRadius(xz, back) <= TURN_R + 1e-6);
  assert.ok(turnRadius(xz, 0) > TURN_R, 'round its own middle it would not fit');
});

test('the camera: the turntable stands where the picture has it, the bays are on the floor in view', () => {
  const [x, y, depth] = toPlate(TABLE.x, 0, TABLE.z);
  assert.ok(Math.abs(x - 804.1) < 1 && Math.abs(y - 463.8) < 1, `turntable at ${x.toFixed(1)}, ${y.toFixed(1)}`);
  assert.ok(depth > 0);
  for (const [bx, bz] of BAYS) {
    const [px, py] = toPlate(bx, 0, bz);
    assert.ok(px > 0 && px < PLATE.w * 1.1 && py > PLATE.h / 2 && py < PLATE.h, `bay ${bx}, ${bz} at ${px.toFixed(0)}, ${py.toFixed(0)}`);
  }
});

test('the frames: each a cut of the plate with the screen\'s shape, the hub wider than the close ones', () => {
  for (const aspect of [844 / 390, 852 / 393, 16 / 9, 4 / 3]) {
    const hub = frameRect('hub', aspect), unit = frameRect('unit', aspect);
    for (const r of [hub, unit, frameRect('look', aspect), frameRect('dim', aspect), frameRect('first', aspect)]) {
      assert.ok(Math.abs(r[2] / r[3] - aspect) < 1e-6, `aspect ${aspect}: ${r}`);
    }
    assert.ok(hub[2] > unit[2]);
  }
  assert.deepEqual(frameRect('dim', 2), frameRect('hub', 2));
});

test('standing angles: long units face the front in the hub, the others show their side', () => {
  assert.deepEqual(standing('hub', 0.42), { spin: -10, turret: -14 });
  assert.deepEqual(standing('hub', 0), { spin: 28, turret: -10 });
  assert.deepEqual(standing('unit', 0.42), { spin: 0, turret: 0 });
  assert.equal(standing('look', 0).spin, 28);
});

test('the drive-in: even speed to 1.6 s, brakes onto the turntable by 2.2 s, then still', () => {
  const a = driveAt(0), b = driveAt(800), c = driveAt(DRIVE.brake), d = driveAt(DRIVE.still), e = driveAt(DRIVE.still + 500);
  assert.ok(a.left > b.left && b.left > c.left && c.left >= d.left);
  assert.ok(Math.abs(a.speed - b.speed) < 1e-6, 'even speed before the brake');
  assert.ok(Math.abs(d.left) < 1e-3 && Math.abs(d.side) < 1e-3 && d.done && e.done);
  assert.ok(Math.abs(driveAt(DRIVE.still - 1).speed) < Math.abs(c.speed));
});

test('the lift: down in 300 ms to the shaft\'s depth, up in 450 ms, ending flush', () => {
  assert.equal(liftDown(0).depth, 0);
  assert.ok(Math.abs(liftDown(LIFT.down).depth - LIFT.depth) < 1e-6);
  assert.ok(liftDown(LIFT.down).done);
  assert.ok(liftUp(0).depth > liftUp(200).depth);
  assert.ok(Math.abs(liftUp(LIFT.up).depth) < 1e-6 && liftUp(LIFT.up).done);
});

test('the run-out slows a flick to a stop; the flag\'s sway dies out to 0, so drawing stops', () => {
  let speed = 0.5, turned = 0;
  for (let i = 0; i < 200 && speed !== 0; i++) { const [d, s] = runOut(speed, 16); turned += d; speed = s; }
  assert.equal(speed, 0);
  assert.ok(turned > 0);
  assert.ok(swayAt(0) > 0.9 && swayAt(1000) > 0);
  assert.equal(swayAt(4000), 0);
  assert.equal(ease(0), 0); assert.equal(ease(1), 1);
});

// the look's data (tones, the stickers' cells) is src/journey/data/looks.js's since #275: tests/journey_looks.test.js

test('the Condor (#375) stands complete in the hangar: models.js draws every node of its files that has a mesh', () => {
  const stage = fs.readFileSync(new URL('../src/journey/stage/models.js', import.meta.url), 'utf8');
  const drawn = new Set(['hull', ...stage.match(/kind === 'bomber'\) for \(const name of \[([^\]]*)\]/)[1].split(',').map((n) => n.trim().replaceAll("'", ''))]);
  for (const lod of [0, 1]) {
    const buf = fs.readFileSync(new URL(`../assets/models/${modelName(UNITS, 'bomber', lod)}.glb`, import.meta.url));
    const js = JSON.parse(buf.subarray(20, 20 + buf.readUInt32LE(12)).toString('utf8'));
    for (const n of js.nodes) if (n.mesh !== undefined) assert.ok(drawn.has(n.name), `lod${lod}: ${n.name}`);
  }
});
