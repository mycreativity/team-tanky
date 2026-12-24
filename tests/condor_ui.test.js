// The Condor's orders on the screen (issue #375; design J08l to J08q): the button, the choice of truck, the taps, the bend, when it disarms, the mark on the target
// also after a reconnect, and buying the next drone. Without a browser: the page's screen is a flat one, 4 px a metre.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SENT_S, createCondor, emptyTruck, keepBend } from '../src/ui/condor.js';
import { createAwareness } from '../src/ui/awareness.js';
import { RULES } from '../src/sim/rules.js';
import { routeLength } from '../src/sim/bomber.js';
import { createTank } from '../src/sim/drive.js';
import { encodeFull } from '../src/net/protocol.js';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadLevelFromDisk } from '../server/level_fs.js';
import { buildNavGrid } from '../src/world/navgrid.js';
import { createMatch } from '../src/sim/match.js';
import { createOnlineView } from '../src/net/online_view.js';
import { register } from 'node:module';
import { readFileSync } from 'node:fs';
import { createEdgeMarkers } from '../src/ui/edge_markers.js';

register('./helpers/three_loader.mjs', import.meta.url);
const { CAPACITY, createCondorMarks } = await import('../src/render/condor_marks.js');

const truck = (id, x, z, o = {}) => ({ id, side: 0, kind: 'bomber', x, z, heading: 0, hp: 100, aboard: 1, load: 0, launch: null, path: null, speed: 0, ...o });
const { reachMin: NEAR, reachMax: FAR } = RULES.bomber, MID = (NEAR + FAR) / 2; // tunable: no metres typed here
const PX = 4;
const env = { project(x, y, z, out) { out.x = x * PX; out.y = z * PX; return true; }, ground: (x, y) => ({ x: x / PX, z: y / PX }) };

/** The model on a column that records what it says; `tap(x, z)` a tap on the ground there. */
function page(units, { seen = () => true, answer = { ok: true }, front, money = 1e6 } = {}) {
  const log = { said: [], sent: [], loads: [], undone: 0, cues: [], red: [], hushed: 0, notes: [] };
  let t = 0, armed = false, shown = false;
  const c = createCondor({ level: null, visible: seen, launch: (o) => { log.sent.push(o); return answer; }, load: (id) => { log.loads.push(id); return answer; }, front, cue: (n) => log.cues.push(n), notice: (s) => { log.said.push(s); log.notes.push(s); }, refusedAt: (p) => log.red.push(p), now: () => t });
  const set = (on) => { if (on !== armed) { armed = on; c.strike.onArm(on); } };
  c.strikes = { say: (id, s) => { if (!s) log.hushed++; if (!shown || !s) return false; log.said.push(s); return true; }, disarm: () => set(false), bought: () => { log.undone++; } };
  c.env = env;
  const p = {
    c, log, units, money, drones: [], side: 0,
    get armed() { return armed; },
    frame(dt = 1 / 60) { t += dt; c.frame(p.units, p.side, p.drones); const b = c.button(p.money); shown = !!b; if (!b || b.price !== undefined || b.seconds !== undefined) set(false); c.look.rev; },
    arm() { set(true); p.frame(); },
    tap(x, z, all = p.units) { c.strike.tap({ x: x * PX, y: z * PX, units: all, side: 0, screenOf: (u) => ({ x: u.x * PX, y: u.z * PX, r: 10 }), ground: { x, z } }); p.frame(); },
  };
  p.frame();
  return p;
}

const PRICE = RULES.bomber.droneCost, LOAD = RULES.bomber.loadTime;
/** What the button shows, without what it does not. */
const shows = (p) => { const b = p.c.button(p.money); return b && Object.fromEntries(Object.entries(b).filter(([k, v]) => v !== undefined && v !== false && k !== 'total')); };

test('the button, one truck: ready, also driving; empty with the price, red without the money; loading; gone with the truck', () => {
  const p = page([]), t = truck(1, 0, 0, { path: [{ x: 9, z: 0 }], speed: 5 });
  assert.equal(shows(p), null);
  p.units = [t, truck(3, 20, 0, { side: 1 })]; p.frame();
  assert.deepEqual(shows(p), { loads: 0 });
  t.aboard = 0;
  assert.deepEqual(shows(p), { price: PRICE, loads: 0 });
  p.money = PRICE - 1;
  assert.deepEqual(shows(p), { price: PRICE, short: true, loads: 0 });
  t.load = 7.5;
  assert.deepEqual(shows(p), { seconds: 7.5, loads: 1 });
  assert.equal(p.c.button(0).total, LOAD);
  t.hp = 0;
  assert.equal(shows(p), null);
  t.hp = 100; p.side = null; p.frame();
  assert.equal(shows(p), null, 'none for an onlooker or after the end');
});

test('the button, two trucks: the number loaded while one is; both empty the price; one loading the bar, and a tap buys for the other; both loading the first', () => {
  const a = truck(1, 0, 0), b = truck(2, 10, 0), p = page([a, b]);
  assert.deepEqual(shows(p), { count: 2, loads: 0 });
  a.aboard = 0;
  assert.deepEqual(shows(p), { count: 1, loads: 0 });
  a.load = 9;
  assert.deepEqual(shows(p), { count: 1, loads: 1 }, 'the loaded one fires');
  b.aboard = 0; a.load = 0;
  assert.deepEqual(shows(p), { price: PRICE, loads: 0 });
  b.load = 20;
  assert.deepEqual(shows(p), { price: PRICE, seconds: 20, more: true, loads: 1 });
  a.load = 12;
  assert.deepEqual(shows(p), { seconds: 12, loads: 2 });
});

test('a buy: for the empty truck nearest to the enemy\'s base, none that is loaded, loads or is lost; a refusal is said beside the button', () => {
  const units = [truck(1, 0, 0, { aboard: 0 }), truck(2, 50, 0, { aboard: 0 }), truck(3, 90, 0), truck(4, 80, 0, { aboard: 0, load: 3 }), truck(5, 85, 0, { aboard: 0, hp: 0 }), truck(6, 95, 0, { aboard: 0, side: 1 })];
  assert.equal(emptyTruck(units, 0, { x: 100, z: 0 }).id, 2);
  assert.equal(emptyTruck(units, 0).id, 1, 'without a base the first');
  assert.equal(emptyTruck([units[2]], 0), null);
  const p = page([truck(1, 0, 0, { aboard: 0 }), truck(2, 50, 0, { aboard: 0 })], { front: () => ({ x: 100, z: 0 }) });
  assert.equal(p.c.strike.buy(), true);
  assert.deepEqual(p.log.loads, [2]);
  p.c.notLoaded('money');
  assert.deepEqual([p.log.undone, p.log.said], [1, ['Not enough money']]);
  const q = page([truck(1, 0, 0, { aboard: 0 })], { answer: { ok: false, reason: 'offline' } });
  assert.equal(q.c.strike.buy(), false);
  assert.deepEqual(q.log.said, ['Not connected']);
});

test('armed: a ring round each loaded truck; the nearest one that reaches the place goes and only its ring stays', () => {
  const p = page([truck(1, 0, 0), truck(2, 15, 0), truck(3, 0, 50, { aboard: 0 })]);
  assert.equal(p.c.look.rings.length, 0);
  p.arm();
  assert.deepEqual(p.c.look.rings.map((r) => r.x), [0, 15]);
  p.tap(NEAR + 16, 0);
  assert.equal(p.c.plan.truck, 2, 'the nearer one');
  assert.deepEqual(p.c.look.rings.map((r) => r.x), [15]);
  p.tap(NEAR + 10, 0);
  assert.equal(p.c.plan.truck, 1, 'truck 2 is too near for this one');
  assert.equal(p.armed, true);
});

test('a tap on an enemy means the place where it stands then; it is not followed', () => {
  const p = page([truck(1, 0, 0)]), foe = { id: 9, side: 1, kind: 'light', x: 60, z: 5, hp: 90 };
  foe.x = MID;
  p.units.push(foe);
  p.arm();
  p.tap(MID + 1, 6);
  assert.deepEqual([p.c.plan.x, p.c.plan.z], [MID, 5]);
  foe.x = MID + 9; p.frame();
  assert.deepEqual([p.c.plan.x, p.c.plan.z], [MID, 5]);
  p.c.confirm();
  assert.deepEqual(p.log.sent, [{ x: MID, z: 5, bend: null, ids: [1] }]);
});

test('refusals: out of reach, too near, not seen; it stays armed and an earlier target stays', () => {
  const p = page([truck(1, 0, 0)], { seen: (x, z) => z < 20 });
  p.arm();
  p.tap(FAR + 5, 0); p.tap(NEAR - 5, 0); p.tap(MID, 30);
  assert.equal(p.log.said[0], 'Drive the Condor closer');
  assert.match(p.log.said[1], new RegExp(`^Too close: at least ${NEAR} m`));
  assert.equal(p.log.said[2], 'Only at a place you see');
  assert.equal(p.log.red.length, 3);
  assert.equal(p.c.plan, null);
  assert.equal(p.armed, true);
  p.tap(MID, 0); p.tap(FAR * 2, 0);
  assert.equal(p.c.plan.x, MID);
});

test('the line: a drag bends it, clamped at the longest route; the handle stays on the line; elsewhere the page pans', () => {
  const p = page([truck(1, 0, 0)]);
  p.arm(); p.tap(MID, 0);
  assert.equal(p.c.down(160, 200), false, 'beside the line: 50 m off');
  assert.equal(p.c.down(120, 21), true, 'within 22 px of the line');
  p.c.move(120, 27);
  p.frame();
  assert.equal(p.c.plan.shown, null, 'less than a drag');
  p.c.move(120, 121); p.frame(); p.c.up(900);
  assert.ok(Math.abs(p.c.plan.shown.x - 30) < 1 && Math.abs(p.c.plan.shown.z - 25) < 1, 'where the finger let go, less where it took the line');
  assert.equal(p.c.look.handle, p.c.plan.shown);
  const h = p.c.plan.shown;
  assert.equal(p.c.down(h.x * PX + 21, h.z * PX), true, 'the handle: 44 px');
  p.c.move(120, 900); p.frame();
  const len = routeLength(p.c.plan.from, p.c.plan, p.c.plan.shown);
  assert.ok(len <= RULES.bomber.routeMax && len > RULES.bomber.routeMax - 0.5, `${len} m`);
  p.c.up(2000);
  const kept = { ...p.c.plan.shown };
  p.units[0].x += 0.5; p.frame();
  assert.ok(Math.hypot(p.c.plan.shown.x - kept.x, p.c.plan.shown.z - kept.z) < 1.5, 'the bend does not jump back to the finger when the truck moves');
  p.c.confirm();
  assert.ok(p.log.sent[0].bend);
});

test('a short tap on the line is a tap; a hold, the handle or a lost pointer is not', () => {
  const p = page([truck(1, 0, 0)]);
  p.arm(); p.tap(MID, 0);
  assert.equal(p.c.down(280, 0, 0), true); assert.equal(p.c.up(120), true);
  p.c.down(280, 0, 0); assert.equal(p.c.up(900), false);
  p.c.down(280, 0, 0); assert.equal(p.c.up(100, true), false);
  const was = p.c.plan.bend;
  p.c.down(280, 0, 0); p.c.move(280, 120); p.frame(); assert.equal(p.c.up(100, true), false);
  assert.deepEqual(p.c.plan?.bend ?? null, was, 'taken away (a pinch): the line is as before');
  const h = p.c.look.handle;
  p.c.down(h.x * PX, h.z * PX, 0); assert.equal(p.c.up(100), false);
  assert.equal(p.c.holding, false);
});

const source = (f) => readFileSync(new URL(`../src/${f}`, import.meta.url), 'utf8');
/** What main.js gives the edge markers to ask of a page (its markIn), with `play` as the page: its own text, so that a wire cut there fails here. */
function wired(play) {
  const page = source('main.js'), at = page.indexOf('const markIn = {'), text = page.slice(at + 'const markIn = '.length, page.indexOf('\n  };', at) + 4);
  assert.ok(at > 0);
  const { selected, trucks } = new Function('play', 'viewProj', `return ${text}`)(play, { elements: null });
  return { selected, trucks };
}
/** A page's screen: 200 x 100 m round (x, z) from straight above, 800 x 400 px (as tests/awareness.test.js), and the markers on its edge. */
function edge(p) {
  const a = createAwareness(), m = (x, z) => { const k = new Array(16).fill(0); k[0] = 1 / 100; k[12] = -x / 100; k[9] = -1 / 50; k[13] = z / 50; k[15] = 1; return k; };
  let now = 0;
  return (x = 0, z = 0, events = [], picked = () => false) => {
    const n = a.update({ now: now += 0.1, side: 0, units: p.units, events, ...wired({ selection: { has: picked }, condor: p.c }), matrix: m(x, z), width: 800, height: 400, ring: { left: 30, top: 30, right: 770, bottom: 370 } });
    return a.markers.slice(0, n).map((k) => [k.kind, k.key, k.count]);
  };
}

test('J08ai: armed, each loaded truck outside the view has the edge marker; with a target only the one that goes; none without', () => {
  const p = page([truck(1, 0, 0), truck(2, 0, 200), truck(3, 0, -200, { aboard: 0 }), truck(4, 0, 220, { aboard: 0, load: 5 }), truck(5, 300, 0, { side: 1 })]), at = edge(p);
  const AWAY = [400, 0]; // a view with none of them in it
  assert.deepEqual(at(...AWAY), [], 'not armed');
  p.arm();
  assert.deepEqual(at(...AWAY).map((k) => k[1]).sort(), [1, 2], 'the loaded ones; none for an empty one, one that loads or the enemy\'s');
  assert.deepEqual(at(0, 0), [['truck', 2, 1]], 'none for one in view');
  p.tap(MID, 0);
  assert.equal(p.c.plan.truck, 1);
  assert.deepEqual(at(...AWAY), [['truck', 1, 1]], 'the one that goes');
  p.c.strike.tap({ x: 0, y: 0, units: [], side: 0, screenOf: () => null, ground: { x: 0, z: 200 + MID } }); p.frame();
  assert.deepEqual([p.c.plan.truck, at(...AWAY)], [2, [['truck', 2, 1]]], 'another target, another truck');
  assert.deepEqual(at(...AWAY, [{ type: 'hit', id: 2, side: 0 }]), [['hit', 2, 1]], 'under fire comes first, one marker a truck');
  p.c.cancel(); p.frame();
  assert.equal(at(...AWAY).filter((k) => k[0] === 'truck').length, 0, 'cancelled');
  assert.deepEqual(at(...AWAY, [], (id) => id === 1).filter((k) => k[1] === 1), [['selected', 1, 1]], 'a selected one keeps the marker of its own');
  p.arm(); p.tap(MID, 0); p.c.confirm(); p.frame();
  assert.equal(p.c.pointsAt(1) || p.c.pointsAt(2), false, 'launched');
});

test('J08ai: the marker goes with its truck: dead, or its drone away', () => {
  const p = page([truck(1, 0, 0), truck(2, 0, 20)]);
  p.arm(); p.tap(MID, 0);
  p.units[0].hp = 0; p.frame();
  assert.deepEqual([p.c.pointsAt(1), p.c.pointsAt(2)], [false, true], 'the next truck takes over, and its marker with it');
  p.units[1].aboard = 0; p.frame();
  assert.equal(p.c.pointsAt(2), false);
  const q = page([truck(1, 0, 0, { side: 1 })]); q.side = 1; q.frame(); q.arm();
  assert.equal(q.c.pointsAt(1), true, 'side 1 the same');
});

test('J08ai: both pages hand their Condor to the markers, keep it up to date every frame, and have the markers measure again when the dock comes or goes', () => {
  const body = (f, a, b) => { const s = source(f), i = s.indexOf(a); assert.ok(i > 0, `${f}: ${a}`); return s.slice(i, s.indexOf(b, i)); };
  assert.match(body('main.js', 'function markFrame()', '\n  }'), /awareness\.update\(markIn\)/);
  for (const [f, frame] of [['main.js', /\bcondor\.frame\(match\.tanks, match\.result \? null : side, match\.drones\)/], ['net/online_game.js', /\bcondor\.frame\(units, canBuild \? side : null, flying\)/]]) {
    const s = source(f);
    assert.match(s, /^    condor, kestrel, owl\b/m, `${f}: play.condor`);
    assert.match(s, frame, `${f}: every frame`);
    assert.match(s, /play\.launchDock\.set\(condor\.plan \? 'condor' : vulture\.plan \? 'vulture' : null\)\) play\.barChanged = true/, f);
  }
});

/** Just enough of a page for ui/edge_markers.js: elements with the boxes of `boxes` ({selector: [left, top, right, bottom]}). */
function fakePage(boxes, W, H) {
  const rect = ([left, top, right, bottom]) => ({ left, top, right, bottom });
  const make = () => { const el = { dataset: {}, attrs: {}, style: { setProperty() {} }, append() {}, appendChild() {}, addEventListener() {}, setAttribute(k, v) { el.attrs[k] = v; }, getBoundingClientRect: () => rect([8, 8, W - 8, H - 8]) }; return el; };
  const body = make(), made = [];
  return { made, document: { body, createElement: (tag) => { const el = make(); el.tag = tag; made.push(el); return el; }, querySelector: (s) => (boxes[s] ? { hidden: false, getBoundingClientRect: () => rect(boxes[s]) } : null) } };
}

// The boxes as measured in the game with a launch planned: the strike button, the dock and the line above it.
const SCREENS = [
  [667, 375, { '#strike-condor': [607, 148, 655, 196], '#launch-dock': [490, 300, 667, 375], '#launch-dock .launch-hint': [520, 279, 661, 295] }],
  [844, 390, { '#strike-condor': [784, 148, 832, 196], '#launch-dock': [667, 315, 844, 390], '#launch-dock .launch-hint': [697, 294, 838, 310] }],
];
test('J08ai: the marker keeps clear of "Drag the line to bend it" on both screens, and is called what it is', () => {
  for (const [W, H, boxes] of SCREENS) {
    const { made, document } = fakePage(boxes, W, H), was = [globalThis.document, globalThis.addEventListener];
    Object.assign(globalThis, { document, addEventListener() {} });
    try {
      const marks = createEdgeMarkers({ onTap() {} }), lay = marks.layout(), a = createAwareness(), k = new Array(16).fill(0), hint = boxes['#launch-dock .launch-hint'];
      Object.assign(k, { 0: 1 / 100, 9: -1 / 50, 15: 1 });
      for (let deg = 0; deg < 360; deg++) {
        const u = { id: 1, side: 0, hp: 1, x: 400 * Math.cos(deg * Math.PI / 180), z: 400 * Math.sin(deg * Math.PI / 180) };
        const n = a.update({ now: 1, side: 0, units: [u], trucks: () => true, matrix: k, width: W, height: H, ...lay }), m = a.markers[0];
        assert.equal(n, 1);
        for (const [name, b] of Object.entries(boxes)) assert.ok(m.x + 22 <= b[0] || m.x - 22 >= b[2] || m.y + 22 <= b[1] || m.y - 22 >= b[3], `${W} x ${H}, ${deg} degrees: on ${name} at ${m.x}, ${m.y}`);
        marks.update(a.markers, n, 0);
      }
      assert.ok(hint[2] > hint[0]);
      const button = made.find((el) => el.tag === 'button');
      assert.deepEqual([button.dataset.kind, button.attrs['aria-label']], ['truck', 'Your Condor with a drone']);
    } finally { [globalThis.document, globalThis.addEventListener] = was; }
  }
});

test('the marks have room for both trucks\' rings and every blast, and for the longest route', () => {
  const u = new Proxy({}, { get: () => ({ value: null }) }), marks = createCondorMarks({ heights: null }, u), mesh = marks.group.children[0];
  const drawn = (look) => { marks.update({ rev: Math.random(), dim: false, rings: [], route: null, handle: null, target: null, marks: [], ...look }); return mesh.geometry.drawRange.count; };
  const ring = drawn({ rings: [{ x: 0, z: 0 }] }), blast = drawn({ marks: [{ x: 0, z: 0 }] }), four = Array.from({ length: 4 }, (_, i) => ({ x: i * 9, z: 0 }));
  assert.ok(ring > 0 && blast > 0);
  assert.equal(drawn({ rings: four.slice(0, 2), marks: four }), 2 * ring + 4 * blast, `nothing left out of ${CAPACITY} vertices`);
});

test('another target keeps the bend only while it lies on the way', () => {
  assert.deepEqual(keepBend({ x: 0, z: 0 }, { x: 80, z: 0 }, { x: 40, z: 20 }), { x: 40, z: 20 });
  assert.equal(keepBend({ x: 0, z: 0 }, { x: -80, z: 0 }, { x: 40, z: 20 }), null);
  assert.equal(keepBend({ x: 0, z: 0 }, { x: 80, z: 0 }, null), null);
});

test('the truck that goes is lost or drives out of reach: the next one, else a line and no plan', () => {
  const p = page([truck(1, 0, 0), truck(2, 0, 20)]);
  p.arm(); p.tap(MID, 0);
  assert.equal(p.c.plan.truck, 1);
  p.units[1].z = 1; p.units[1].x = 2; p.frame();
  assert.equal(p.c.plan.truck, 1, 'a nearer one does not take it over');
  p.units.shift(); p.frame();
  assert.equal(p.c.plan.truck, 2);
  p.units[0].x = -40; p.frame();
  assert.equal(p.c.plan, null);
  assert.equal(p.log.said.at(-1), 'Drive the Condor closer');
  assert.equal(p.armed, true);
  p.units[0].x = 0; p.tap(MID, 0); p.units = []; p.frame();
  assert.equal(p.log.said.at(-1), 'No Condor with a drone');
  assert.equal(p.armed, false);
});

test('the tick disarms and leaves the mark until the drone lands; the cross sends nothing', () => {
  const p = page([truck(1, 0, 0)]), t = p.units[0];
  p.arm(); p.tap(MID, 0); p.c.cancel(); p.frame();
  assert.equal(p.armed, false); assert.equal(p.c.plan, null); assert.equal(p.log.sent.length, 0);
  assert.equal(p.c.look.marks.length, 0);
  p.arm(); p.tap(MID, 0); p.c.confirm(); p.frame();
  assert.equal(p.armed, false);
  assert.equal(p.c.look.rings.length, 0);
  assert.deepEqual(p.c.look.marks, [{ x: MID, z: 0 }], 'before the match knows (online)');
  t.launch = { x: MID, z: 0, bend: null }; p.frame(SENT_S + 1);
  assert.equal(p.c.look.marks.length, 1);
  t.launch = null; t.aboard = 0; p.frame(0.1);
  assert.equal(p.c.look.marks.length, 1, 'the drone is shown a moment later');
  p.drones = [{ side: 0, kind: 'bomber', aim: { x: MID, z: 0 } }]; p.frame(0.1); p.frame(3);
  assert.equal(p.c.look.marks.length, 1);
  const rev = p.c.look.rev; p.frame(); p.frame();
  assert.equal(p.c.look.rev, rev, 'nothing changed: nothing is drawn again');
  p.drones = []; p.frame();
  assert.equal(p.c.look.marks.length, 0);
  p.drones = [{ side: 1, kind: 'bomber', aim: null }]; p.frame();
  assert.equal(p.c.look.marks.length, 0, 'none for the enemy\'s');
});

test('a tick that cannot be sent keeps the plan; one the server refuses takes the mark away and says why', () => {
  const p = page([truck(1, 0, 0)], { answer: { ok: false, reason: 'offline' } });
  p.arm(); p.tap(MID, 0);
  assert.equal(p.c.confirm(), false);
  assert.ok(p.c.plan); assert.equal(p.log.said.at(-1), 'Not connected');
  const q = page([truck(1, 0, 0)]);
  q.arm(); q.tap(MID, 0); q.c.confirm(); q.frame(); q.c.refused('seen'); q.frame();
  assert.equal(q.c.look.marks.length, 0);
  assert.equal(q.log.said.at(-1), 'Only at a place you see');
});

test('a good tap takes the refusal away; the last truck lost while planning is said beside the column, whose button goes', () => {
  const p = page([truck(1, 0, 0)]);
  p.arm(); p.tap(NEAR - 5, 0);
  assert.equal(p.log.hushed, 0);
  p.tap(MID, 0);
  assert.equal(p.log.hushed, 1);
  assert.deepEqual(p.log.notes, []);
  p.units[0].hp = 0; p.frame();
  assert.equal(p.c.plan, null); assert.equal(p.armed, false);
  assert.deepEqual(p.log.notes, ['No Condor with a drone']);
});

test('over the wire: the page\'s units choose the truck, and a reconnect brings the waiting mark and the loading back', async () => {
  const t = createTank({ id: 5, side: 0, kind: 'bomber', x: 0, z: 0, heading: 0 });
  t.launch = { x: MID, z: 0, bend: null };
  const e = createTank({ id: 6, side: 0, kind: 'bomber', x: 5, z: 40, heading: 1 });
  e.aboard = 0; e.load = 4;
  const level = await loadLevelFromDisk(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), 'valley_03'), match = createMatch(level, buildNavGrid(level), { mode: 'duel' });
  match.tanks = [t, e];
  const view = createOnlineView();
  view.applyFull(JSON.parse(JSON.stringify(encodeFull(match, 0))), 1);
  const f = view.frame(1.2), p = page(f.units);
  assert.deepEqual(shows(p), { count: 1, loads: 1 });
  assert.deepEqual(p.c.look.marks, [{ x: MID, z: 0 }]);
  p.arm(); p.tap(FAR - 2, 0);
  assert.equal(p.c.plan.truck, 5);
  t.aboard = 0; t.launch = null;
  const again = createOnlineView();
  again.applyFull(JSON.parse(JSON.stringify(encodeFull(match, 0))), 1);
  assert.deepEqual(shows(page(again.frame(1.2).units)), { price: PRICE, seconds: 4, more: true, loads: 1 });
});
