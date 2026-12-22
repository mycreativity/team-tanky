// The Condor's orders on the screen (issue #375; design J08l to J08q): the button, the choice of truck, the taps, the bend, when it disarms, the mark on the target
// also after a reconnect, and the truck's own bar. Without a browser: the page's screen is a flat one, 4 px a metre.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SENT_S, barTruck, createCondor, keepBend, truckBarInto } from '../src/ui/condor.js';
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

const truck = (id, x, z, o = {}) => ({ id, side: 0, kind: 'bomber', x, z, heading: 0, hp: 100, aboard: 1, load: 0, launch: null, path: null, speed: 0, ...o });
const { reachMin: NEAR, reachMax: FAR } = RULES.bomber, MID = (NEAR + FAR) / 2; // tunable: no metres typed here
const PX = 4;
const env = { project(x, y, z, out) { out.x = x * PX; out.y = z * PX; return true; }, ground: (x, y) => ({ x: x / PX, z: y / PX }) };

/** The model on a column that records what it says; `tap(x, z)` a tap on the ground there. */
function page(units, { seen = () => true, answer = { ok: true } } = {}) {
  const log = { said: [], sent: [], cues: [], red: [], hushed: 0, notes: [] };
  let t = 0, armed = false, shown = false;
  const c = createCondor({ level: null, visible: seen, launch: (o) => { log.sent.push(o); return answer; }, cue: (n) => log.cues.push(n), notice: (s) => { log.said.push(s); log.notes.push(s); }, refusedAt: (p) => log.red.push(p), now: () => t });
  const set = (on) => { if (on !== armed) { armed = on; c.strike.onArm(on); } };
  c.strikes = { say: (id, s) => { if (!s) log.hushed++; if (!shown || !s) return false; log.said.push(s); return true; }, disarm: () => set(false) };
  c.env = env;
  const p = {
    c, log, units, drones: [], side: 0,
    get armed() { return armed; },
    frame(dt = 1 / 60) { t += dt; c.frame(p.units, p.side, p.drones); const b = c.button; shown = !!b; if (!b) set(false); c.look.rev; },
    arm() { set(true); p.frame(); },
    tap(x, z, all = p.units) { c.strike.tap({ x: x * PX, y: z * PX, units: all, side: 0, screenOf: (u) => ({ x: u.x * PX, y: u.z * PX, r: 10 }), ground: { x, z } }); p.frame(); },
  };
  p.frame();
  return p;
}

test('the button: a loaded truck, also driving; the number from two on; gone when launched, lost or empty', () => {
  const p = page([]);
  assert.equal(p.c.button, null);
  p.units = [truck(1, 0, 0, { path: [{ x: 9, z: 0 }], speed: 5 })];
  p.frame();
  assert.deepEqual({ ...p.c.button }, { count: undefined });
  p.units.push(truck(2, 10, 0), truck(3, 20, 0, { side: 1 }), truck(4, 0, 9, { aboard: 0 }));
  p.frame();
  assert.equal(p.c.button.count, 2);
  p.units[0].hp = 0; p.units[1].aboard = 0;
  p.frame();
  assert.equal(p.c.button, null);
  p.units = [truck(1, 0, 0)]; p.side = null; p.frame();
  assert.equal(p.c.button, null, 'none for an onlooker or after the end');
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
  p.arm(); p.tap(80, 0);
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
  p.arm(); p.tap(80, 0);
  assert.equal(p.c.down(280, 0, 0), true); assert.equal(p.c.up(120), true);
  p.c.down(280, 0, 0); assert.equal(p.c.up(900), false);
  p.c.down(280, 0, 0); assert.equal(p.c.up(100, true), false);
  const h = p.c.look.handle;
  p.c.down(h.x * PX, h.z * PX, 0); assert.equal(p.c.up(100), false);
  assert.equal(p.c.holding, false);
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

test('over the wire: the page\'s units choose the truck, and a reconnect brings the waiting mark and the bar back', async () => {
  const t = createTank({ id: 5, side: 0, kind: 'bomber', x: 0, z: 0, heading: 0 });
  t.launch = { x: MID, z: 0, bend: null };
  const e = createTank({ id: 6, side: 0, kind: 'bomber', x: 5, z: 40, heading: 1 });
  e.aboard = 0; e.load = 4;
  const level = await loadLevelFromDisk(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), 'valley_03'), match = createMatch(level, buildNavGrid(level), { mode: 'duel' });
  match.tanks = [t, e];
  const view = createOnlineView();
  view.applyFull(JSON.parse(JSON.stringify(encodeFull(match, 0))), 1);
  const f = view.frame(1.2), p = page(f.units);
  assert.deepEqual({ ...p.c.button }, { count: undefined });
  assert.deepEqual(p.c.look.marks, [{ x: MID, z: 0 }]);
  p.arm(); p.tap(FAR - 2, 0);
  assert.equal(p.c.plan.truck, 5);
  assert.equal(f.units.find((u) => u.id === 6).load, 4);
});

test('the truck\'s own bar: every state of J08p', () => {
  const hq = { id: 100, kind: 'hq', side: 0, x: 0, z: 0, heading: 0, dir: 0, length: 20, width: 16, built: 1, ruin: false, hp: 1500 };
  const match = { structures: [hq] }, bar = (u, money = 1e6) => { const o = truckBarInto({}, match, u, money); return [o.state, +o.part.toFixed(2), o.seconds]; };
  assert.deepEqual(bar(truck(1, 20, 0)), ['loaded', 0, 0]);
  assert.deepEqual(bar(truck(1, 20, 0, { aboard: 0 })), ['hq', 0, 0]);
  assert.deepEqual(bar(truck(1, 20, 0, { aboard: 0 }), RULES.bomber.droneCost - 1), ['money', 0, 0]);
  assert.deepEqual(bar(truck(1, 60, 0, { aboard: 0 })), ['away', 0, 0]);
  assert.deepEqual(bar(truck(1, 20, 0, { aboard: 0, load: 3.6 })), ['loading', 0.64, 4]);
  assert.deepEqual(bar(truck(1, 20, 0, { aboard: 0, load: 3.6, path: [{ x: MID, z: 0 }], speed: 3 })), ['paused', 0.64, 4]);
  assert.deepEqual(bar(truck(1, 60, 0, { aboard: 0, load: 3.6 })), ['paused', 0.64, 4]);
  assert.equal(barTruck([truck(1, 0, 0)]).id, 1);
  assert.equal(barTruck([truck(1, 0, 0), truck(2, 0, 0)]), null);
  assert.equal(barTruck([{ id: 3, kind: 'heavy', hp: 5 }]), null);
});
