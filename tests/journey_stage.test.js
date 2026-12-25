// The live hangar's pure parts (#272, #407): the camera that goes round the unit and what it may do, its movements, and that every
// unit with a model stands on the lift (read from the model files themselves, as the stage does).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { KINDS, UNIT_KINDS } from '../src/sim/kinds.js';
import { UNITS, modelName } from '../src/render/model_files.js';
import { PLATE, TABLE, BAYS, toPlate, standing, backFor } from '../src/journey/stage/frames.js';
import { FRAMES, REACH, ROOM, PANEL, firstView, keep, eyeOf, edgeOf, between } from '../src/journey/stage/camera.js';
import { uavPose } from '../src/render/uav_pose.js';
import { DRIVE, LIFT, DOOR, driveAt, liftDown, liftUp, doorAt, runOut, swayAt, ease } from '../src/journey/stage/motion.js';

const root = new URL('../', import.meta.url);
const file = (p) => new URL(p, root);
const sizes = JSON.parse(fs.readFileSync(file('assets/sizes.json'), 'utf8')).files; // what models.js reads to find a lod0

// ---- a small glTF reader: every mesh's points in the model's frame, with the turret turned by `turretDeg`
function points(path, turretDeg = 0, only = null, open = null) {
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
    const t = node.translation ?? [0, 0, 0], s = node.scale ?? [1, 1, 1];
    const a = open?.[node.name]; // rad about x
    const q = a === undefined ? node.rotation ?? [0, 0, 0, 1] : [Math.sin(a / 2), 0, 0, Math.cos(a / 2)];
    const toWorld = (p) => { const r = rot(q, [p[0] * s[0], p[1] * s[1], p[2] * s[2]]); return toParent([r[0] + t[0], r[1] + t[1], r[2] + t[2]]); };
    const here = toWorld([0, 0, 0]);
    const turret = inTurret ?? (node.name === 'turret' ? here : null);
    if (node.mesh !== undefined && node.name !== 'muzzle' && (!only || node.name === only)) {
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

const modelled = UNIT_KINDS.filter((k) => KINDS[k].model !== false);
const glb = (kind, lod) => file(`assets/models/${modelName(UNITS, kind, lod)}.glb`);
const hasLod0 = (kind) => `assets/models/${modelName(UNITS, kind, 0)}.glb` in sizes;
/** Half the length and half the width of a unit round the place it stands on, as hangar.js measures it. */
function sizeOf(kind) {
  const xz = points(glb(kind, hasLod0(kind) ? 0 : 1), 0, null, kind === 'uav' ? uavPose({ unfold: 1 }) : null), back = backFor(xz);
  let l = 0, w = 0;
  for (let i = 0; i < xz.length; i += 2) { l = Math.max(l, Math.abs(xz[i] - back)); w = Math.max(w, Math.abs(xz[i + 1])); }
  return { l, w, h: 2.6 };
}
const sizesOf = new Map(modelled.map((k) => [k, sizeOf(k)]));
const LONG = new Set(['howitzer', 'airdefence', 'superheavy']); // 11 m, the Bear with its gun too (#433): the Heron's barrel, the Mantis's bumper and trailer's end (#394) reach over the lift's edge, the wheels stand on it
const WINGED = new Set(['uav']); // the Kestrel's open rack (#440) reaches over the edge, high above the floor: the truck stands on it

test('every unit with a model stands on the lift, its gun included', () => {
  assert.ok(modelled.length >= 6);
  for (const [kind, size] of sizesOf) {
    const w = WINGED.has(kind) ? Math.max(...points(glb(kind, hasLod0(kind) ? 0 : 1), 0, 'hull').filter((_, i) => i % 2).map(Math.abs)) : size.w;
    assert.ok(w > 1 && w <= TABLE.w, `${kind}: ${w.toFixed(2)} m to its side, the lift has ${TABLE.w}`);
    if (!LONG.has(kind)) assert.ok(size.l <= TABLE.l, `${kind}: ${size.l.toFixed(2)} m to its end, the lift has ${TABLE.l}`);
  }
});

test('the first view of the hub is the painted hall\'s: the eye where the painter stood, the lift and the bays in the picture', () => {
  const [x, y, z] = eyeOf(firstView('hub'));
  assert.ok(Math.hypot(x, z) < 1e-6 && y > 1.5 && y < 2, `${x}, ${y}, ${z}`);
  const [px, py] = toPlate(TABLE.x, 0, TABLE.z);
  assert.ok(Math.abs(px - 804.1) < 1 && Math.abs(py - 463.8) < 1, `the lift at ${px.toFixed(1)}, ${py.toFixed(1)}`);
  assert.deepEqual(firstView('dim'), firstView('hub'));
  for (const [bx, bz] of BAYS) { const [, by, depth] = toPlate(bx, 0, bz); assert.ok(depth > 0 && by > PLATE.h / 2 && by < PLATE.h * 1.1, `bay ${bx}, ${bz}`); }
});

test('wherever a finger takes the camera it stays in the hall, over the floor, under the crane and out of the unit', () => {
  for (const [kind, size] of sizesOf) {
    for (const name of Object.keys(FRAMES)) {
      const home = firstView(name, { size });
      for (let az = -180; az < 180; az += 12) for (const el of [-60, 0, 7, 25, 80]) for (const zoom of [0.1, 1, 3]) {
        const v = keep({ ...home, az: home.az + az, el, dist: home.dist * zoom }, name, home, size);
        const [x, y, z] = eyeOf(v), at = `${kind} ${name} ${az} ${el} ${zoom}: ${[x, y, z].map((n) => n.toFixed(2))}`;
        assert.ok([v.az, v.el, v.dist].every(Number.isFinite), at);
        assert.ok(x >= ROOM.x0 - 0.01 && x <= ROOM.x1 + 0.01 && z >= ROOM.z0 - 0.01 && z <= ROOM.z1 + 0.01, at);
        assert.ok(y >= ROOM.y0 - 0.01 && y <= ROOM.y1 + 0.01, at);
        const flat = Math.hypot(x - TABLE.x, z - TABLE.z);
        assert.ok(flat > edgeOf(size, v.az) || y > size.h, `in the unit: ${at}`);
      }
    }
  }
});

test('the hub lets a finger look a little aside; the unit page all the way round and closer', () => {
  const size = sizesOf.get('heavy');
  const hub = firstView('hub', { size }), unit = firstView('unit', { size });
  assert.equal(keep({ ...hub, az: hub.az + 90 }, 'hub', hub, size).az, hub.az + REACH.hub.round);
  assert.equal(keep({ ...hub, dist: 3 }, 'hub', hub, size).dist, hub.dist, 'no zoom in the hub');
  assert.equal(keep({ ...unit, az: unit.az + 170 }, 'unit', unit, size).az, unit.az + 170);
  assert.ok(keep({ ...unit, dist: 1 }, 'unit', unit, size).dist < unit.dist * 0.8);
  assert.ok(keep({ ...unit, el: 30 }, 'unit', unit, size).el > unit.el + 10, 'up');
});

test('a unit taller than the view (the Owl with its mast up, #404) is looked at from further off, its top and its wheels in the picture; the others are framed as before', () => {
  for (const name of ['unit', 'full']) for (const [width, height] of [[844, 390], [740, 360], [1180, 820]]) {
    for (const [kind, size] of [...sizesOf, ['the Mantis', { l: 5.68, w: 1.6, h: 4.08 }], ['the Jackal', { l: 3.02, w: 1.6, h: 3.83 }], ['the Beetle', { l: 3, w: 1.6, h: 3.92 }]] /* the tallest, with their aerials */) assert.ok(firstView(name, { width, height, size }).ty <= 1.5, `${kind} in ${name}`);
    const size = { l: 2.6, w: 1.6, h: 4.17 }, v = firstView(name, { width, height, size }), el = v.el * Math.PI / 180;
    const eye = [v.dist * Math.cos(el), v.ty + v.dist * Math.sin(el)]; // metres before the unit's middle, metres up
    const onScreen = (ahead, up) => { // its share of the screen from the top
      const f = eye[0] - ahead, u = up - eye[1], depth = f * Math.cos(el) - u * Math.sin(el);
      return v.at[1] - (u * Math.cos(el) + f * Math.sin(el)) / depth / v.tan / 2;
    };
    assert.ok(onScreen(0.4, size.h) > 0.03, `${name} ${width} x ${height}: the antenna's top at ${onScreen(0.4, size.h).toFixed(2)}`);
    assert.ok(onScreen(1.6, 0) < 0.99, `${name} ${width} x ${height}: the nearest wheel's foot at ${onScreen(1.6, 0).toFixed(2)}`);
  }
});

test('beside the panel the unit stands in the middle of what is left; the full screen has it in the middle', () => {
  for (const width of [740, 844, 932, 1180]) assert.ok(Math.abs(firstView('unit', { width }).at[0] * width - Math.max(width * 0.25, (width - PANEL) / 2)) < 1);
  assert.equal(firstView('full').at[0], 0.5);
});

test('a glide goes round the short way and ends on the view', () => {
  const a = firstView('hub'), b = { ...firstView('unit'), az: a.az + 350 };
  assert.ok(Math.abs(between(a, b, 0.5).az - (a.az - 5)) < 1e-9);
  assert.ok(Math.abs(between(a, b, 1).dist - b.dist) < 1e-9);
});

test('in the hub a turret looks a little aside, elsewhere straight ahead', () => {
  assert.deepEqual(standing('hub'), { turret: -14 });
  assert.deepEqual(standing('unit'), { turret: 0 });
});

test('the roller door: up and down in its time, from wherever it is', () => {
  assert.deepEqual([doorAt(0, 0, 1).open, doorAt(DOOR.up, 0, 1).open, doorAt(DOOR.down, 1, 0).open], [0, 1, 0]);
  assert.ok(doorAt(DOOR.up, 0, 1).done && !doorAt(DOOR.up - 50, 0, 1).done);
  assert.equal(doorAt(0, 0.4, 0).open, 0.4);
  assert.ok(doorAt(DOOR.up * 0.5, 0.5, 1).done && !doorAt(DOOR.up * 0.45, 0.5, 1).done, 'half the way takes half the time');
});

test('the drive-in: even speed to 1.6 s, brakes onto the lift by 2.2 s, then still', () => {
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
