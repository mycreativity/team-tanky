// The small map (issue #390, #402; design J08ab, J08s, J08u): where things stand on it for both players, what it draws and when, how often, and what a tap does.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { REDRAW_MS, createSmallMap, drawMap, mapFrame, mapShape } from '../src/ui/small_map.js';
import { createOwl } from '../src/ui/owl.js';
import { viewYaw } from '../src/render/view_yaw.js';
import { baseOf } from '../src/sim/match.js';
import { beamAngle } from '../src/sim/radar.js';
import { RULES } from '../src/sim/rules.js';
import { OPPONENT, OWN, setViewer } from '../src/ui/sides.js';
import { LEVELS, levelMapPicture } from '../src/net/levels.js';
import { loadLevelFromDisk } from '../server/level_fs.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const levels = await Promise.all(LEVELS.map((l) => loadLevelFromDisk(ROOT, l.name)));
const [W, H] = [100, 120], TURN = RULES.radar.turn;

/** A canvas that keeps what is drawn: circles {x, y, r, fill or stroke, alpha}, squares and line ends, in CSS px. */
function recorder() {
  const log = [], stack = [];
  let dx = 0, dy = 0, path = [];
  const c = {
    log, globalAlpha: 1, clearRect() { log.length = 0; }, setTransform() {}, drawImage(...a) { log.push({ type: 'image', a }); },
    save() { stack.push([dx, dy, c.globalAlpha]); }, restore() { [dx, dy, c.globalAlpha] = stack.pop(); }, translate(x, y) { dx += x; dy += y; },
    beginPath() { path = []; }, closePath() {}, moveTo(x, y) { path.push({ type: 'move', x: x + dx, y: y + dy }); }, lineTo(x, y) { path.push({ type: 'line', x: x + dx, y: y + dy }); },
    arc(x, y, r, a, b) { path.push({ type: 'arc', x: x + dx, y: y + dy, r, a, b }); },
    fill() { log.push(...path.map((p) => ({ ...p, how: 'fill', colour: c.fillStyle, alpha: c.globalAlpha }))); },
    stroke() { log.push(...path.map((p) => ({ ...p, how: 'stroke', colour: c.strokeStyle, alpha: c.globalAlpha, width: c.lineWidth }))); },
    fillRect(x, y, w, h) { log.push({ type: 'rect', x: x + w / 2, y: y + h / 2, w, colour: c.fillStyle, alpha: c.globalAlpha }); },
  };
  return c;
}
const near = (a, b, by = 1e-6) => Math.abs(a - b) <= by;
const unit = (id, side, kind, x, z, o = {}) => ({ id, side, kind, x, z, hp: 50, deploy: 0, unfold: 0, path: null, ...o });
const up = { deploy: 2, unfold: 1 };

/** What the map is given on `level` for `side`: an Owl that works, a Mantis and a Viper that help, two buildings, an enemy in sight and three contacts. */
function scene(level, side, { mast = 2, t = 10 } = {}) {
  const own = baseOf(level, side), foe = baseOf(level, 1 - side), to = Math.sign(foe.z - own.z);
  const owl = createOwl({ level: null, send: () => ({ ok: true }) });
  const units = [unit(1, side, 'radar', own.x + 20, own.z + 30 * to, { deploy: mast, unfold: mast === 2 ? 1 : 0.4 }), unit(2, side, 'airdefence', own.x - 30, own.z + 40 * to, up), unit(3, side, 'atgm', own.x, own.z + 40 * to, up), unit(4, 1 - side, 'light', own.x, own.z + 80 * to)];
  const events = mast === 2 ? [[0, 100], [25, 110], [-20, 95]].map(([x, z]) => ({ type: 'contact', x: own.x + x, z: own.z + z * to })) : [];
  owl.frame({ units, side, events: [...events, { type: 'radarSeen', x: foe.x - 40, z: foe.z }], t, selected: () => false });
  const structures = [{ id: 1, side, kind: 'hq', x: own.x, z: own.z }, { id: 2, side: 1 - side, kind: 'hq', x: foe.x, z: foe.z }, { id: 3, side, kind: 'plant', x: own.x - 27, z: own.z }, { id: 4, side, kind: 'extWheeled', x: own.x + 8, z: own.z }, { id: 5, side, kind: 'gunTurret', x: own.x, z: own.z, ruin: true }];
  return { state: { side, owl: owl.map, units, structures, corners: null }, owl, units };
}
const draw = (level, state) => { const c = recorder(), f = mapFrame(level, viewYaw(level, state.side), W, H); drawMap(c, f, state); return { log: c.log, f }; };

for (const [i, level] of levels.entries()) for (const side of [0, 1]) {
  test(`${LEVELS[i].name}, side ${side}: the own HQ is below the middle, the enemy's above it, and every place comes back from the map`, () => {
    const f = mapFrame(level, viewYaw(level, side), W, H), at = (p) => f.toMap(p.x, p.z);
    assert.ok(at(baseOf(level, side)).y > H / 2 + 10 && at(baseOf(level, 1 - side)).y < H / 2 - 10);
    for (const [x, z] of [[1, 2], [100.5, 77], [209, 250]]) { const m = f.toMap(x, z), p = f.toWorld(m.x, m.y); assert.ok(near(p.x, x) && near(p.z, z)); }
    const { minX, maxX, minZ, maxZ } = level.field, ends = [f.toMap(minX, minZ), f.toMap(maxX, maxZ)];
    assert.deepEqual([ends.map((p) => Math.round(p.x)).sort((a, b) => a - b), ends.map((p) => Math.round(p.y)).sort((a, b) => a - b)], [[0, W], [0, H]], 'the whole field, and no more');
    assert.ok(near(mapShape(level, viewYaw(level, side)), W / H));
  });

  test(`${LEVELS[i].name}, side ${side}: circles, the beam with the panel's time, one kind of dot for every enemy, the enemy's mast`, () => {
    setViewer(side); // on the player's own screen: blue on both sides of the map (#481)
    const { state } = scene(level, side), { log, f } = draw(level, state), you = OWN.mark, foe = OPPONENT.mark;
    setViewer(null);
    const rings = log.filter((e) => e.type === 'arc' && e.how === 'stroke' && e.colour === you);
    assert.deepEqual(rings.map((e) => Math.round(e.r / f.k)), [120, 60, 70]);
    assert.ok(rings[0].alpha > rings[1].alpha && rings[0].width > rings[1].width && rings[1].alpha === rings[2].alpha, 'the Owl\'s own circle is the clearest');
    const o = state.owl.radars[0], a = beamAngle(state.owl.t, TURN), tip = f.toMap(o.x + Math.cos(a) * o.r, o.z + Math.sin(a) * o.r);
    assert.ok(log.some((e) => e.type === 'line' && near(e.x, tip.x) && near(e.y, tip.y)), 'the beam points as the panel does');
    const enemies = log.filter((e) => e.type === 'arc' && e.how === 'fill' && e.colour === foe && e.r === 2.5);
    assert.equal(enemies.length, 4, 'one in sight and three contacts, all alike');
    assert.equal(log.filter((e) => e.type === 'rect' && e.colour === you).length, 2, 'the HQ and the Plant: no hall, no ruin');
    assert.equal(log.filter((e) => e.type === 'rect' && e.colour === foe).length, 1);
    assert.ok(log.some((e) => e.how === 'stroke' && e.colour === foe), 'the mast');
  });
}

test('mast down: no circles and no beam; the enemies in sight and the enemy\'s mast stay', () => {
  const { state } = scene(levels[0], 0, { mast: 1 }), { log } = draw(levels[0], state);
  assert.equal(log.filter((e) => e.how === 'stroke' && e.colour === OWN.mark).length, 0);
  assert.equal(log.filter((e) => e.type === 'arc' && e.colour === OPPONENT.mark && e.r === 2.5).length, 1);
  assert.ok(log.some((e) => e.how === 'stroke' && e.colour === OPPONENT.mark));
});

test('an enemy the side does not see is not on it (the sandbox hands over every unit)', () => {
  const { state } = scene(levels[0], 0);
  state.seen = () => false;
  assert.equal(draw(levels[0], state).log.filter((e) => e.type === 'arc' && e.colour === OPPONENT.mark && e.r === 2.5).length, 3, 'the contacts only');
});

/** The map on a page: `clicks` the places it asked for. */
function onPage(level) {
  const taps = [], made = [];
  const node = (tag) => {
    const el = { tag, children: [], attrs: {}, style: { props: {}, setProperty(k, v) { this.props[k] = v; } }, listeners: {}, hidden: false, offsetWidth: W, offsetHeight: H, setAttribute(k, v) { this.attrs[k] = v; },
      append(...c) { this.children.push(...c); }, appendChild(c) { this.children.push(c); }, addEventListener(t, f) { this.listeners[t] = f; }, getBoundingClientRect: () => ({ left: 12, top: 96 }) };
    if (tag === 'canvas') { const c = recorder(); let n = 0; const clear = c.clearRect; c.clearRect = () => { n++; clear(); }; el.getContext = () => c; Object.defineProperty(el, 'draws', { get: () => n }); }
    made.push(el);
    return el;
  };
  const parent = Object.assign(node('body'), { ownerDocument: { createElement: node } });
  globalThis.Image ??= class {};
  const map = createSmallMap({ level, name: LEVELS[0].name, onTap: (x, z) => taps.push([x, z]), parent });
  return { map, taps, el: map.element, canvas: map.element.children[1], tag: map.element.children[2] };
}

test('on the page: there exactly while an own Owl lives; "Setting up" while its mast is down', () => {
  const level = levels[0], p = onPage(level), { state, owl, units } = scene(level, 0);
  assert.equal(p.el.hidden, true);
  assert.equal(p.map.update(state, 0), true, 'it came: the edge markers go round it');
  assert.deepEqual([p.el.hidden, p.tag.hidden], [false, true]);
  units[0].deploy = 3; owl.frame({ units, side: 0, events: [], t: 11, selected: () => false });
  assert.equal(p.map.update(state, 200), false);
  assert.deepEqual([p.el.hidden, p.tag.hidden, p.tag.textContent], [false, false, 'Setting up']);
  units[0].hp = 0; owl.frame({ units, side: 0, events: [], t: 11.1, selected: () => false });
  assert.equal(p.map.update(state, 210), true, 'it went, at once');
  assert.equal(p.el.hidden, true);
  assert.equal(p.map.update(state, 400), false);
});

test('at most ten pictures a second, and none while nothing changed', () => {
  const level = levels[0], p = onPage(level), { state, owl, units } = scene(level, 0);
  const at = (ms) => { owl.frame({ units, side: 0, events: [], t: 10 + ms / 1000, selected: () => false }); p.map.update(state, ms); };
  for (let ms = 0; ms < 3000; ms += 1000 / 60) at(ms);
  assert.ok(p.canvas.draws <= 3000 / REDRAW_MS && p.canvas.draws > 20, `${p.canvas.draws} in 3 s while the beam turns`);
  units[0].deploy = 1; units[0].unfold = 0.1;
  for (let ms = 3000; ms < 8000; ms += 1000 / 60) at(ms); // the last contacts and the mast fade
  const still = p.canvas.draws;
  for (let ms = 8000; ms < 12000; ms += 1000 / 60) at(ms);
  assert.equal(p.canvas.draws, still, 'nothing moves: nothing is drawn');
  units[1].x += 5; at(12100);
  assert.equal(p.canvas.draws, still + 1);
});

test('a tap gives the place under the finger, for both sides, and nothing else', () => {
  for (const side of [0, 1]) {
    const level = levels[0], p = onPage(level), { state } = scene(level, side), f = mapFrame(level, viewYaw(level, side), W, H), hq = baseOf(level, 1 - side), m = f.toMap(hq.x, hq.z);
    p.map.update(state, 0);
    p.el.listeners.click({ detail: 1, clientX: 12 + m.x, clientY: 96 + m.y });
    assert.ok(near(p.taps[0][0], hq.x) && near(p.taps[0][1], hq.z));
    p.el.listeners.click({ detail: 0, clientX: 0, clientY: 0 });
    assert.equal(p.taps.length, 1, 'a key press has no place');
    assert.deepEqual(Object.keys(p.el.listeners), ['click']);
  }
});

test('every level that can be chosen has its ground, at most 20 KB', () => {
  for (const l of LEVELS) {
    const file = path.join(ROOT, levelMapPicture(l.name));
    assert.ok(fs.existsSync(file), `${levelMapPicture(l.name)}: node tools/level_pictures.mjs --map ${l.name}`);
    assert.ok(fs.statSync(file).size <= 20 * 1024, l.name);
  }
});
