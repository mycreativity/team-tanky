// Issues #390, #404: the Owl's pose (src/render/radar_pose.js), its twin numbers in tools/blender/kit/radar.py, and that nothing of its models
// passes through anything else over the whole travel of the mast.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { FOLD, HINGE_X, HINGE_Y, MAST_X, PIN_Z, STEP, TILT_BY, TILT_FOLDED, TILT_UP, TOP, TURNED, emptyPose, mastPose, radarPose } from '../src/render/radar_pose.js';
import { UNITS, matchLevels, modelName } from '../src/render/model_files.js';
import { beamAngle } from '../src/sim/radar.js';
import { SIM_DT } from '../src/sim/drive.js';
import { RULES } from '../src/sim/rules.js';
import { cross, nodeTriangles, readGlb } from './helpers/glb.js';

const kit = readFileSync(new URL('../tools/blender/kit/radar.py', import.meta.url), 'utf8');
const TIMES = RULES.radar; // turn, openTime, foldTime
const DEG = Math.PI / 180, TAU = 2 * Math.PI, dt = SIM_DT;
const near = (a, b, why, eps = 1e-9) => assert.ok(Math.abs(a - b) < eps, `${why}: ${a}, not ${b}`);
/** The difference of two angles, in [-pi, pi]. */
const apart = (a, b) => Math.atan2(Math.sin(a - b), Math.cos(a - b));
const FASTEST = 400 * DEG * dt; // a frame's turn above this is a jump (the beam's own: 4 degrees)

/** Frames of an Owl at `heading` whose `unfold` goes as `drive(u, i)` says (1 up, -1 down, 0 still), from match time `t0`: [{time, u, sink, tilt, wing, yaw}]. */
function film({ heading = 0, t0 = 0, u = 0, frames, drive }) {
  const pose = emptyPose(), out = [];
  for (let i = 0; i < frames; i++) {
    const time = t0 + i * dt;
    radarPose({ unfold: u, time, heading }, pose);
    out.push({ time, u, sink: pose.sink, tilt: pose.tilt, wing: pose.wing, yaw: pose.yaw });
    const d = drive(u, i);
    u = Math.min(1, Math.max(0, u + (d > 0 ? dt / TIMES.openTime : d < 0 ? -dt / TIMES.foldTime : 0)));
    if (1 - u < 1e-9) u = 1;
    if (u < 1e-9) u = 0;
  }
  return out;
}

test('the kit has the same numbers', () => {
  const n = (name) => Number(kit.match(new RegExp(`^${name} = ([-\\d.]+)`, 'm'))[1]);
  near(n('STEP'), STEP, 'STEP'); near(n('TOP'), TOP, 'TOP'); near(n('PIN_Z'), PIN_Z, 'PIN_Z'); near(n('MAST_X'), MAST_X, 'MAST_X'); near(n('TILT_BY'), TILT_BY, 'TILT_BY');
  const [up, folded] = kit.match(/^TILT_UP, TILT_FOLDED = ([\d.]+), ([\d.]+)/m).slice(1).map(Number);
  near(up * DEG, TILT_UP, 'TILT_UP'); near(folded * DEG, TILT_FOLDED, 'TILT_FOLDED');
  const [hx, hy] = kit.match(/^HINGE_X, HINGE_Y = ([\d.]+), ([\d.]+)/m).slice(1).map(Number);
  near(hx, HINGE_X, 'HINGE_X'); near(hy, HINGE_Y, 'HINGE_Y'); near(n('FOLD') * DEG, FOLD, 'FOLD');
  assert.equal(TURNED, 0.625);
  assert.equal((1 - TURNED) * TIMES.foldTime, 0.75, 'a quarter of the beam\'s turn');
});

test('folded flat on its posts, half-way, up: the panel lies back 90 degrees at the bottom and 15 at the top, the way in between never turns back', () => {
  const folded = mastPose(0), half = mastPose(TURNED / 2), up = mastPose(1);
  near(folded.sink, 1, 'down'); near(folded.tilt, TILT_FOLDED, 'flat');
  near(half.sink, 0.5, 'half the way'); assert.ok(half.tilt > TILT_UP && half.tilt < TILT_FOLDED);
  near(up.sink, 0, 'up'); near(up.tilt, TILT_UP, 'at work');
  near(mastPose(TURNED).sink, 0, 'up before the panel turns');
  for (let i = 1; i <= 100; i++) { const a = mastPose((i - 1) / 100), b = mastPose(i / 100); assert.ok(b.sink <= a.sink && b.tilt <= a.tilt); }
});

test('the wings: folded until the mast is up, open at work; so they are in the 4 s up and the 2 s down', () => {
  for (const u of [0, 0.3, TURNED]) near(mastPose(u).wing, 0, `folded at ${u}`);
  near(mastPose(1).wing, 1, 'open');
  for (let i = 1; i <= 100; i++) assert.ok(mastPose(i / 100).wing >= mastPose((i - 1) / 100).wing, 'one way');
  const up = film({ frames: 140, drive: () => 1 }), down = film({ u: 1, frames: 70, drive: () => -1 });
  near(up.findIndex((p) => p.wing === 1) * dt, 4, 'open', 2 * dt); near(down.findIndex((p) => p.wing === 0) * dt, 0.75, 'closed before the mast sinks', dt);
  near(down.findIndex((p) => p.sink === 1) * dt, 2, 'folded', dt);
  for (const f of [up, down]) for (const p of f) assert.ok(p.wing === 0 || p.sink === 0, 'the mast never moves with open wings');
});

test('up: the panel points where the beam does, whatever way the Owl stands', () => {
  for (const heading of [0, 1.1, -2.4, 3]) for (let i = 0; i < 200; i++) {
    const p = radarPose({ unfold: 1, time: i * 0.117, heading });
    near(apart(p.yaw + heading, beamAngle(i * 0.117, TIMES.turn)), 0, `heading ${heading}`);
    near(p.sink, 0, 'up'); near(p.tilt, TILT_UP, 'tilt');
  }
});

test('folding: from the beam\'s direction the shortest way to lengthwise, at most a quarter turn, in 0.75 s; then the mast sinks; 2 s in all', () => {
  for (let k = 0; k < 90; k++) {
    const f = film({ heading: 0.7, t0: k / 30, u: 1, frames: 64, drive: (u, i) => (i < 2 ? 0 : -1) });
    const order = f[2], flat = f.findIndex((p) => p.u <= TURNED), end = f.findIndex((p) => p.u === 0);
    near(apart(order.yaw + 0.7, beamAngle(order.time, TIMES.turn)), 0, 'at the order');
    near((flat - 2) * dt, 0.75, 'lengthwise', dt); near((end - 2) * dt, 2, 'folded', dt);
    assert.ok(Math.abs(f[flat].yaw - order.yaw) <= 90 * DEG + 1e-9, 'at most a quarter turn');
    for (const p of f.slice(flat)) near(Math.abs(Math.sin(p.yaw)), 1, 'lengthwise all the way down');
    for (let i = 3; i <= flat; i++) { if (f[i].u >= TURNED) near(f[i].sink, 0, 'it does not sink before'); assert.ok((f[i].yaw - f[i - 1].yaw) * Math.sign(f[flat].yaw - order.yaw) >= -1e-9, 'one way'); }
  }
});

test('going up: 4 s, lengthwise until the mast is up, then it speeds up into the beam without a jump', () => {
  for (let k = 0; k < 90; k++) {
    const f = film({ heading: -1.3, t0: k / 30, frames: 140, drive: () => 1 }), up = f.findIndex((p) => p.u === 1);
    near(up * dt, 4, 'up', 2 * dt);
    for (const p of f) if (p.u <= TURNED) near(Math.abs(Math.sin(p.yaw)), 1, 'lengthwise on its way');
    for (let i = 2; i < f.length; i++) {
      const d = apart(f[i].yaw, f[i - 1].yaw);
      assert.ok(d < 300 * DEG * dt && d > -1e-6, `start ${k}, frame ${i}: ${(d / DEG).toFixed(1)} degrees`);
    }
    near(apart(f[up].yaw, f[up - 1].yaw) / dt, TAU / TIMES.turn, 'it arrives at the beam\'s pace', 0.35);
  }
});

test('an order that comes half-way, either way round: no jump in height, tilt or direction, and up it is with the beam again', () => {
  for (let turnAt = 3; turnAt < 175; turnAt += 4) for (const start of [0, 1]) for (const t0 of [0, 0.8, 1.9]) {
    const wait = start ? 4 : 1, back = 10 + (turnAt % 37);
    const f = film({ heading: 2, t0, u: start, frames: 420, drive: (u, i) => { const first = start ? -1 : 1; return i < turnAt ? first : i < turnAt + back ? -first : i < turnAt + back + wait ? 0 : 1; } });
    for (let i = 1; i < f.length; i++) {
      const jump = f[i - 1].u === 0 && f[i].u > 0 ? Math.min(Math.abs(apart(f[i].yaw, f[i - 1].yaw)), Math.abs(apart(f[i].yaw, f[i - 1].yaw + Math.PI))) : Math.abs(apart(f[i].yaw, f[i - 1].yaw)); // flat on its posts both ends are alike
      assert.ok(jump < FASTEST, `start ${start}, order at ${turnAt}, frame ${i}, unfold ${f[i].u.toFixed(3)}: ${(jump / DEG).toFixed(1)} degrees`);
      assert.ok(Math.abs(f[i].sink - f[i - 1].sink) < 0.05 && Math.abs(f[i].tilt - f[i - 1].tilt) < 6 * DEG && Math.abs(f[i].wing - f[i - 1].wing) < 0.08);
      if (f[i].sink > 1e-9) near(Math.abs(Math.sin(f[i].yaw)), 1, 'never down but lengthwise', 1e-6);
    }
    const last = f.at(-1);
    assert.equal(last.u, 1); near(apart(last.yaw + 2, beamAngle(last.time, TIMES.turn)), 0, 'with the beam');
  }
});

test('first seen half-way (out of the fog): folding as from the beam at the order; and one that is folded needs no time to be drawn', () => {
  const f = film({ u: 1, t0: 0.4, frames: 50, drive: () => -1 });
  for (const p of [f[10], f[15], f[30]]) { const q = radarPose({ unfold: p.u, time: p.time }, Object.assign(emptyPose(), { up: false })); near(Math.abs(apart(q.yaw, p.yaw)), 0, `unfold ${p.u}`, 1e-6); }
  near(Math.abs(Math.sin(radarPose({ unfold: 0 }).yaw)), 1, 'lengthwise');
});

// ---- the models ----

const CHAIN = ['hull', 'mast_1', 'mast_2', 'mast_3', 'mast_4', 'turn', 'panel'], NODES = [...CHAIN, 'wing_l', 'wing_r'];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
/** True when the segment p-q crosses triangle t. */
function crosses(p, q, [a, b, c]) {
  const d = sub(q, p), e1 = sub(b, a), e2 = sub(c, a), h = cross(d, e2), k = dot(e1, h);
  if (Math.abs(k) < 1e-12) return false;
  const s = sub(p, a), u = dot(s, h) / k;
  if (u < 0 || u > 1) return false;
  const w = cross(s, e1), v = dot(d, w) / k;
  if (v < 0 || u + v > 1) return false;
  const t = dot(e2, w) / k;
  return t >= 0 && t <= 1;
}
const boxOf = (t) => [0, 1, 2].map((k) => [Math.min(t[0][k], t[1][k], t[2][k]), Math.max(t[0][k], t[1][k], t[2][k])]);
const meet = (a, b) => [0, 1, 2].every((k) => a[k][0] <= b[k][1] && b[k][0] <= a[k][1]);
const withBoxes = (tris) => { const list = tris.map((t) => ({ t, box: boxOf(t) })); return { list, box: [0, 1, 2].map((k) => [Math.min(...list.map((q) => q.box[k][0])), Math.max(...list.map((q) => q.box[k][1]))]) }; };
function hit(A, B) {
  if (!meet(A.box, B.box)) return false;
  const near = B.list.filter((b) => meet(A.box, b.box));
  for (const a of A.list) if (meet(a.box, B.box)) for (const b of near) {
    if (!meet(a.box, b.box)) continue;
    for (let i = 0; i < 3; i++) if (crosses(a.t[i], a.t[(i + 1) % 3], b.t) || crosses(b.t[i], b.t[(i + 1) % 3], a.t)) return true;
  }
  return false;
}

for (const lod of matchLevels(UNITS, 'radar')) {
  test(`lod${lod}: the nodes hang in one chain at the pose's pivots, and nothing goes through anything while the mast moves, the wings open or the panel turns`, () => {
    const name = modelName(UNITS, 'radar', lod), js = readGlb(name).json;
    const by = Object.fromEntries(js.nodes.map((n) => [n.name, n])), at = { hull: [0, 0, 0] };
    CHAIN.slice(1).forEach((n, i) => {
      assert.ok((by[CHAIN[i]].children ?? []).some((c) => js.nodes[c].name === n), `${n} on ${CHAIN[i]}`);
      at[n] = (by[n].translation ?? [0, 0, 0]).map((v, k) => v + at[CHAIN[i]][k]);
    });
    for (let k = 1; k <= 4; k++) { near(at[`mast_${k}`][0], MAST_X, 'mast x', 1e-4); near(at[`mast_${k}`][1], TOP + k * STEP, `mast_${k}`, 1e-4); }
    for (const n of ['turn', 'panel']) { near(at[n][0], MAST_X, `${n} x`, 1e-4); near(at[n][1], PIN_Z, `${n} y`, 1e-4); near(at[n][2], 0, `${n} z`, 1e-4); }
    for (const [n, z] of [['wing_l', -HINGE_Y], ['wing_r', HINGE_Y]]) {
      assert.ok(by.panel.children.some((c) => js.nodes[c].name === n), `${n} on the panel`);
      by[n].translation.forEach((v, k) => near(v, [HINGE_X, 0, z][k], `${n} hinge`, 1e-4));
      at[n] = [MAST_X + HINGE_X, PIN_Z, z];
    }
    assert.equal(by.wing_l.mesh, by.wing_r.mesh, 'both wings are one mesh: one draw call');
    assert.deepEqual((by.wing_r.rotation ?? []).map((v) => Math.round(Math.abs(v))), [1, 0, 0, 0], 'the right one turned half round about the forward axis');
    const CARRIED = [[], ['mast_1', 'mast_3', 'turn'], ['mast_1', 'mast_2', 'mast_3', 'turn']][lod - 1]; // empty nodes: their shape is on another tube, to save draw calls
    assert.deepEqual(NODES.filter((n) => by[n].mesh === undefined), CARRIED, 'the empty nodes');
    const drawn = NODES.filter((n) => !CARRIED.includes(n));
    const local = Object.fromEntries(drawn.map((n) => [n, nodeTriangles(name, n).map((t) => t.p)])); // in the node's own frame
    const posed = (sink, tilt, yaw, wing) => {
      const [ct, st, cy, sy] = [Math.cos(tilt), Math.sin(tilt), Math.cos(-yaw), Math.sin(-yaw)], turn = -FOLD * (1 - wing), [cw, sw] = [Math.cos(turn), Math.sin(turn)];
      return drawn.map((n) => {
        const low = n === 'hull' ? 0 : STEP * sink * (n.startsWith('mast_') ? Number(n[5]) : 4), folds = n === 'panel' || n.startsWith('wing_'), o = at[folds ? 'panel' : n];
        return withBoxes(local[n].map((t) => t.map(([x, y, z]) => {
          if (n.startsWith('wing_')) { // about its hinge, the right one then turned half round (radar_view.js buildRadar)
            [x, z] = [x * cw + z * sw + HINGE_X, -x * sw + z * cw - HINGE_Y];
            if (n === 'wing_r') [y, z] = [-y, -z];
          }
          if (folds) [x, y] = [x * ct - y * st, x * st + y * ct];
          if (folds || n === 'turn') [x, z] = [x * cy + z * sy, -x * sy + z * cy];
          return [x + o[0], y + o[1] - low, z + o[2]];
        })));
      });
    };
    const check = (sink, tilt, yaw, wing, what) => {
      const g = posed(sink, tilt, yaw, wing);
      for (let i = 0; i < g.length; i++) for (let j = i + 1; j < g.length; j++) assert.ok(!hit(g[i], g[j]), `${what}: ${drawn[i]} and ${drawn[j]}`);
      return g;
    };
    for (let i = 0; i <= 50; i++) for (const yaw of [90, -90]) { const p = mastPose((TURNED * i) / 50); check(p.sink, p.tilt, yaw * DEG, p.wing, `unfold ${((TURNED * i) / 50).toFixed(3)}, yaw ${yaw}`); }
    for (let yaw = 0; yaw < 360; yaw += 15) check(0, TILT_UP, yaw * DEG, 1, `up, yaw ${yaw}`);
    for (let i = 0; i <= 40; i++) for (const yaw of [0, 45, 90, 180, 270]) { const u = TURNED + ((1 - TURNED) * i) / 40; check(0, TILT_UP, yaw * DEG, mastPose(u).wing, `wings at unfold ${u.toFixed(3)}, yaw ${yaw}`); }
    assert.ok(hit(posed(1, TILT_FOLDED, 90 * DEG, 1)[0], posed(1, TILT_FOLDED, 90 * DEG, 1).at(-1)), 'the check sees a wing: folded with its wings open the antenna goes through the hull');
    const folded = check(1, TILT_FOLDED, 90 * DEG, 0, 'folded'), hull = folded[0].box;
    for (const { box: panel } of folded.slice(drawn.indexOf('panel'))) assert.ok(panel[0][0] >= hull[0][0] && panel[0][1] <= hull[0][1] && panel[2][0] >= hull[2][0] && panel[2][1] <= hull[2][1], 'folded, the panel lies within the hull\'s outline');
    near(Math.max(...folded.map((g) => g.box[1][1])), 1.78, 'folded height', 0.03);
  });
}
