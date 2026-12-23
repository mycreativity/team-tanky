// Issue #401: the Owl's panel, as the page draws it, points along the one beam the rules use: the direction of the drawn panel is the angle at which the
// server counts a contact. For both sides, in the sandbox and online (the page's time lies between two messages), and on a page that came back.
import './helpers/old_opening.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { readFileSync } from 'node:fs';
import { createTank, SIM_DT } from '../src/sim/drive.js';
import { drainEvents, stepMatch } from '../src/sim/match.js';
import { RULES } from '../src/sim/rules.js';
import { seesTank } from '../src/sim/vision.js';
import { UNITS, matchModelNames } from '../src/render/model_files.js';
import { createKnown, encodeFull, encodeSnap } from '../src/net/protocol.js';
import { buildNavGrid } from '../src/world/navgrid.js';
import { fixtureLevel } from '../tools/level_fixture.js';
import { hqMatch, hqOf } from './helpers/hq.js';

register('./helpers/three_loader.mjs', import.meta.url);
const THREE = await import('three');
const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js');
const { createTankView } = await import('../src/render/tank_view.js');
const { createOnlineView } = await import('../src/net/online_view.js');

const level = fixtureLevel({ shape: (x, z, h) => Math.max(h, 1.5) }), nav = buildNavGrid(level); // flat
const { turn: TURN, openTime: OPEN } = RULES.radar, TAU = 2 * Math.PI;
const STEP = (TAU / TURN) * SIM_DT; // rad the beam turns in a step
const OWL = { x: 100, z: 100 };
const wire = (msg) => JSON.parse(JSON.stringify(msg));
const apart = (a, b) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));
const bearing = (p) => Math.atan2(p.z - OWL.z, p.x - OWL.x);

async function model(name) {
  const buf = readFileSync(new URL(`../assets/models/${name}.glb`, import.meta.url));
  const gltf = await new Promise((ok, no) => new GLTFLoader().parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), '', ok, no));
  gltf.scene.updateMatrixWorld(true);
  const parts = [];
  gltf.scene.traverse((o) => { if (o.isMesh) parts.push({ name: o.name, geometry: o.geometry, matrix: o.matrixWorld.clone() }); });
  return { parts };
}
console.warn = () => {}; // the other kinds' models are left out: "drawn as boxes"
const models = new Map(await Promise.all(matchModelNames(UNITS, 'radar').map(async (n) => [n, await model(n)])));

/** The game's own drawing of units. `panel(units, alpha, time)`: the direction in the world the one Owl's panel is drawn in. */
function drawing() {
  const view = createTankView({ shadows: 'off', addMover: () => () => {}, invalidateShadow() {}, staticCaster() {} }, level, models, {});
  const m = new THREE.Matrix4(), v = new THREE.Vector3();
  return {
    view,
    panel(units, alpha, time) {
      view.update(units.filter((u) => u.kind === 'radar'), alpha, undefined, time);
      const drawn = view.group.children.filter((o) => o.isInstancedMesh && o.visible && !o.name.endsWith('caster')).sort((a, b) => a.name.localeCompare(b.name, 'en', { numeric: true }));
      v.set(1, 0, 0).transformDirection(m.fromArray(drawn.at(-2).instanceMatrix.array, 0)); // the last pool is the wings, the one before it the panel; its front is +x
      return Math.atan2(v.z, v.x);
    },
  };
}

/** A match with an Owl of `side` that stands at `heading` and enemies out of sight all round it; nobody aims. */
function field(side, heading, { up = true } = {}) {
  const m = hqMatch(level, nav, { mode: 'sandbox', seed: 5, combat: false });
  for (const s of [0, 1]) Object.assign(hqOf(m, s), { x: -1000 * (s + 1), z: -1000 });
  const place = (id, s, kind, x, z, h) => Object.assign(createTank({ id, side: s, kind, x, z, heading: h }), { reload: 1e9 });
  m.tanks = [place(500, side, 'radar', OWL.x, OWL.z, heading), ...[20, 95, 170, 250, 335].map((deg, i) => { const a = (deg * Math.PI) / 180; return place(501 + i, 1 - side, 'light', OWL.x + 60 * Math.cos(a), OWL.z + 60 * Math.sin(a), 0); })];
  m.nextId = 600;
  if (up) Object.assign(m.tanks[0], { deploy: 2, unfold: 1 });
  m.events.length = 0;
  return m;
}

for (const side of [0, 1]) for (const heading of [0, 1.1, -2.4]) {
  test(`sandbox, side ${side}, the Owl at ${heading} rad: at the step that counts a contact the drawn panel points at it`, () => {
    const m = field(side, heading), d = drawing();
    let seen = 0;
    for (let i = 0; i < Math.round((2 * TURN) / SIM_DT); i++) {
      stepMatch(m);
      const alpha = (i % 4) / 4; // as src/main.js: between the last two steps
      for (const e of drainEvents(m)) if (e.type === 'contact') { seen++; assert.ok(apart(d.panel(m.tanks, 1, m.time), bearing(e)) < STEP + 0.02, `contact ${e.x}, ${e.z}`); } // 0.02: whole metres at 60 m
      assert.ok(apart(d.panel(m.tanks, alpha, m.time - (1 - alpha) * SIM_DT), (TAU * (m.time - (1 - alpha) * SIM_DT)) / TURN) < 1e-5, 'between two steps too');
    }
    assert.equal(seen, 10, 'five enemies, two turns');
    d.view.dispose();
  });
}

/** The page of `seat` (null: an onlooker): messages come at 30 a second, its frames at 50, so its time lies between two of them. */
function page(m, seat) {
  const view = createOnlineView(), d = drawing(), p = {
    contacts: 0,
    full: (now) => { view.applyFull(wire(encodeFull(m, seat)), now); },
    snap: (msg, now) => view.applySnap(msg, now),
    /** Draws a frame. Up, the panel has the beam's direction at the page's time; a contact is told when the panel is there. */
    frame(now) {
      const f = view.frame(now), owl = f.units.find((t) => t.kind === 'radar');
      if (!owl) return null;
      const at = d.panel(f.units, 1, f.t);
      if (owl.deploy === 2 && owl.unfold === 1) {
        assert.ok(apart(at, (TAU * f.t) / TURN) < 1e-4, `at ${f.t}: ${at}`);
        for (const e of f.events) if (e.type === 'contact') { p.contacts++; assert.ok(apart(at, bearing(e)) < STEP + (TAU / TURN) * 0.02 + 0.02, `contact ${e.x}, ${e.z} at ${f.t}`); }
      }
      return { t: f.t, at, unfold: owl.unfold }; // the units are pooled
    },
    dispose: () => d.view.dispose(),
  };
  return p;
}

for (const side of [0, 1]) {
  test(`online, side ${side}: the panel points at a contact when the page tells it, also on a page that came back half-way a turn`, () => {
    const m = field(side, 0.7);
    m.time = 247.3; // late in a match
    let now = 50, next = now, p = page(m, side);
    const old = p;
    p.full(now);
    const play = (seconds) => {
      for (const end = now + seconds; now < end;) {
        stepMatch(m); now += SIM_DT;
        const msg = wire(encodeSnap(m, drainEvents(m), 0, side));
        p.snap(msg, now);
        for (; next < now; next += 0.02) p.frame(next);
      }
    };
    play(2 * TURN + 0.5);
    assert.ok(p.contacts >= 10, `${p.contacts} contacts`);
    const before = p.frame(next).t;
    play(1.1);
    p = page(m, side); p.full(now); // it reconnects: a new page, a new full message
    const first = p.frame(now);
    assert.ok(first.t > before, 'the match went on');
    play(2 * TURN + 0.5);
    assert.ok(p.contacts >= 10, `${p.contacts} contacts after it came back`);
    old.dispose(); p.dispose();
  });
}

test('online: the mast comes up on the page and its panel joins the beam without a jump, for a page that watched and for one that came half-way', () => {
  const m = field(0, 2, { up: false }), early = page(m, 0);
  let now = 50, next = now, late = null;
  early.full(now);
  const last = new Map();
  for (let i = 0; i < Math.round((OPEN + 2) / SIM_DT); i++) {
    stepMatch(m); now += SIM_DT;
    const msg = wire(encodeSnap(m, drainEvents(m), 0, 0));
    early.snap(msg, now); late?.snap(msg, now);
    if (!late && m.tanks[0].unfold > 0.8) { late = page(m, 0); late.full(now); }
    for (; next < now; next += 0.02) for (const p of [early, late]) {
      const f = p?.frame(next);
      if (!f) continue;
      const was = last.get(p);
      if (was && was.unfold > 0) assert.ok(apart(f.at, was.at) < 0.14, `unfold ${f.unfold}: ${was.at} to ${f.at}`); // 400 degrees/s over 0.02 s
      last.set(p, f);
    }
  }
  assert.deepEqual([last.get(early).unfold, last.get(late).unfold], [1, 1]);
  assert.ok(apart(last.get(early).at, last.get(late).at) < 1e-4, 'both alike');
  early.dispose(); late.dispose();
});

test('an Owl remembered under the fog stands still: its panel keeps the direction it was last seen in', () => {
  const m = field(0, 0.4), d = drawing(), owl = m.tanks[0];
  const seen = d.panel([owl], 1, 10), ghost = { ...owl, memory: true };
  for (const t of [10.5, 11, 40]) assert.ok(apart(d.panel([ghost], 1, t), seen) < 1e-6, `at ${t}`);
  assert.equal(d.view.animating, false, 'and asks for no frames');
  assert.ok(apart(d.panel([owl], 1, 41), (TAU * 41) / TURN) < 1e-5, 'in sight again it turns');
  d.view.dispose();
});

test('a Viper\'s page is told that its launcher is busy, once when it fires and once when it is loaded; nobody else is told', () => {
  const m = field(0, 0), viper = Object.assign(createTank({ id: 520, side: 0, kind: 'atgm', x: 90, z: 90, heading: 0 }), { deploy: 2, unfold: 1, reload: 0 });
  m.tanks.push(viper);
  const pages = [0, 1, null].map((seat) => { const view = createOnlineView(), known = createKnown(); view.applyFull(wire(encodeFull(m, seat)), 0); return { seat, view, known }; });
  const sent = [];
  const round = (now) => {
    for (const p of pages) {
      const msg = wire(encodeSnap(m, [], 0, p.seat, null, p.known));
      if (p.seat === 0) sent.push(!!msg.routesChanged?.[520] || !!msg.routes?.[520]);
      else assert.doesNotMatch(JSON.stringify(msg), /busy/, `seat ${p.seat}`);
      p.view.applySnap(msg, now);
    }
    return pages[0].view.frame(now + 0.2).units.find((u) => u.id === 520).busy;
  };
  let now = 1;
  const step = () => { stepMatch(m); drainEvents(m); return round(now += SIM_DT); };
  for (let i = 0; i < 12; i++) step();
  assert.equal(step(), undefined, 'loaded');
  viper.reload = 1; sent.length = 0;
  const told = []; for (let i = 0; i < 45; i++) { viper.reload = Math.max(0, viper.reload - SIM_DT); told.push(!!step()); } // this match has no combat: its launcher is loaded by hand
  assert.equal(told.filter((v, i) => i && v !== told[i - 1]).length + (told[0] ? 1 : 0), 2, 'busy, then loaded');
  assert.ok(sent.filter(Boolean).length <= 2, `its route went out ${sent.filter(Boolean).length} times: not with every message`);
  for (const p of pages) assert.doesNotMatch(JSON.stringify(encodeFull(m, p.seat).tanks), /busy/);
});

test('a Viper after a target that left the sight of its side: its route tells only that the launcher is busy, and the page says so too (#402)', () => {
  const m = field(0, 0), viper = Object.assign(createTank({ id: 520, side: 0, kind: 'atgm', x: 90, z: 90, heading: 0 }), { deploy: 2, unfold: 1, reload: 5 });
  const foe = createTank({ id: 521, side: 1, kind: 'light', x: 235, z: 185, heading: 0 });
  m.tanks.push(viper, foe);
  stepMatch(m); drainEvents(m);
  assert.ok(!seesTank(m, 0, foe), 'in the fog');
  const nothing = { dest: null, path: null, target: null, sight: null };
  const chases = { 'it lives in the fog': () => { viper.target = 521; }, 'pinned: it may be dead': () => { foe.hp = 0; viper.target = 521; viper.lost = { id: 521, x: 200, z: 150 }; } };
  for (const [name, chase] of Object.entries(chases)) {
    chase();
    for (const [reload, extra] of [[5, { busy: 1 }], [0, {}]]) {
      viper.reload = reload;
      const full = wire(encodeFull(m, 0)), view = createOnlineView();
      assert.deepEqual(full.routes[520], { ...nothing, ...extra }, `${name}, ${reload} s to load`);
      view.applyFull(full, 0);
      assert.equal(view.frame(0.2).units.find((u) => u.id === 520).busy, reload > 0 || undefined, name);
    }
  }
});
