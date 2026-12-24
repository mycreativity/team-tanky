// The cinematic of the Play Store (#488) on Dry River: 17 seconds, cut on the bars of the music (tools/film/store_music.py, a bar is 1.5 s). A trailer: the places,
// the speed, the health and the moments are staged; the driving and the shooting are the game's.
//   node tools/film/film.mjs store_cinematic.js <folder> --cinema --blur 24 --size 960,540 --before 3 --from 0 --seconds 17 --quality 95 --mp4 <film.mp4> --query "preset=high&frames=1"
//  0    to  7.5 s: a fall out of the sky, then low and fast through the battle, between the player's tanks as they drive and fire; Foxes let their rockets go past the lens;
//                  the Condor overtakes the camera from the upper left and hits the other side (6 s); slow, through the fire, up over the wrecks
//  7.5  to 10.5 s: the other side's HQ: along a Rhino that fires, then Foxes that empty their launchers from a distance
// 10.5  to 17 s  : past the Geckos and the turrets, up and round the HQ to the valley as the other player sees it; the HQ goes up at 13.5 s, under the title
import * as THREE from 'three';
import { film, lead, path } from '/__film/cinema.js';
import { unitAt, placeNear } from '/src/sim/air_trial.js';
import { ROUTE_KNOTS } from '/src/sim/bomber.js';
import { RULES } from '/src/sim/rules.js';
import { extensionSpot, addStructure, footprint, structureMaxHp, hqOf } from '/src/sim/structures.js';
import { orderAttack, orderMove } from '/src/sim/match.js';
import { updatePower } from '/src/sim/power.js';
import { mulberry32 } from '/src/sim/rng.js';
import { loadKitModel } from '/src/render/props_view.js';
import { applyHaze } from '/src/render/stage.js';
import { sampleHeight } from '/src/world/level.js';

const m = globalThis.wolfram.sandbox.match, N = -Math.PI / 2, S = Math.PI / 2;
export const view = [105, 126, 120];
const HIT = 6, CUT = 7.5, FALL = 13.5, PACE = 1.25; // seconds of the film; how fast the battle runs
const BOOM = [105, 89], FLIGHT = 1.6, DIVE = 0.55; // where the Condor lands, how long it flies, and the last part of that in which its nose goes down

// ---- the camera: [seconds, x, y, z]; `lens`: [seconds, metres to what is sharp, how open]; `wide`: [seconds, degrees]
const SHOTS = [
  { from: 0,
    eye: path([[0, 62, 150, 285], [0.7, 90, 84, 246], [1.3, 116, 27, 211], [1.8, 109, 7.5, 188], [2.3, 104.5, 3.4, 174.5], [2.9, 106.5, 2.8, 160], [3.4, 108, 3, 148.5], [3.9, 106, 3.2, 138.5], [4.4, 104, 3.4, 129.5], [4.9, 103.5, 4, 121], [5.5, 104, 4.8, 111.5], [6, 105.5, 6, 104], [6.5, 109.5, 9, 97], [7, 116.5, 14.5, 90], [7.5, 126, 22, 83]]),
    aim: path([[0, 98, 0, 178], [0.7, 103, 0, 170], [1.3, 105, 2, 166], [1.8, 105, 3, 160], [2.3, 106, 3.6, 146], [2.9, 108, 3.6, 130], [3.4, 107, 4, 118], [3.9, 105, 4.6, 106], [4.9, 104, 7.2, 92], [5.4, 103, 11, 89], [5.7, 104, 9.5, 88], [6, 105, 6, 87], [6.5, 106, 3, 88], [7, 106, 1, 90], [7.5, 105, 0, 92]]),
    lens: path([[0, 140, 0.1], [1.3, 45, 0.12], [2.3, 14, 0.1], [3.9, 18, 0.1], [4.9, 22, 0.14], [6, 17, 0.14], [7.5, 24, 0.2]]), wide: path([[0, 46], [1.3, 60], [2.3, 68], [3.9, 68], [5, 56], [6, 48], [7.5, 56]]),
    roll: path([[0, 0.5], [0.7, 0.32], [1.3, -0.1], [1.9, -0.2], [2.5, 0.1], [3.1, 0.12], [3.7, -0.12], [4.4, -0.06], [5, 0], [6, 0], [6.8, 0.14], [7.5, 0.05]]) },
  { from: CUT, // along the Rhino's barrel
    eye: path([[7.5, 130, 2.4, 99], [8.2, 127.5, 2.2, 86], [9, 122, 4.2, 70]]), aim: path([[7.5, 119, 4.4, 79], [8.2, 113, 5.5, 66], [9, 104, 7, 50]]),
    lens: path([[7.5, 16, 0.12], [8.2, 14, 0.12], [9, 24, 0.14]]), wide: () => [60], roll: path([[7.5, 0.1], [9, -0.12]]) },
  { from: 9, // beside the Foxes
    eye: path([[9, 74, 1.9, 88], [9.7, 82, 2.4, 84.5], [10.5, 92, 6, 75]]), aim: path([[9, 86, 3.6, 84], [9.7, 95, 6, 68], [10.5, 104, 8, 52]]),
    lens: path([[9, 14, 0.12], [10.5, 30, 0.14]]), wide: () => [58], roll: path([[9, -0.12], [10.5, 0.1]]) },
  { from: 10.5,
    eye: path([[10.5, 143, 2.8, 86], [11.1, 137, 7, 71], [11.8, 138, 18, 47], [12.6, 127, 33, 17], [13.5, 109, 44, -2], [15, 105, 48, -8], [17, 102, 51, -11]]),
    aim: path([[10.5, 122, 4.6, 66], [11.1, 112, 6, 57], [11.8, 107, 5, 59], [12.6, 106, 2, 80], [13.5, 106, 0, 100], [17, 106, 0, 108]]),
    lens: path([[10.5, 20, 0.14], [11.8, 34, 0.16], [13.5, 105, 0.12], [15, 70, 0.4], [17, 60, 0.5]]), wide: path([[10.5, 62], [12, 56], [13.5, 48], [17, 46]]), roll: path([[10.5, 0.14], [11.4, 0.2], [12.4, 0.1], [13.5, 0], [17, 0]]) },
];
/** The ground under and round a place, smoothed: a camera that flies low rides over the rises. */
const ground = (x, z) => { let g = 0, top = -99; for (let i = 0; i < 12; i++) { const r = i < 6 ? 3 : 6, h = sampleHeight(m.level, x + r * Math.cos(i * 1.047), z + r * Math.sin(i * 1.047)); g += h / 12; top = Math.max(top, h); } return (g + top) / 2; };
const shot = (t) => { const s = SHOTS.findLast((k) => t >= k.from) ?? SHOTS[0], [sharp, lens] = s.lens(t), at = s.eye(t), to = s.aim(t);
  const over = at[1] - (ground(at[0], at[2]) + 1.7), up = (Math.sqrt(over * over + 1) - over) / 2; at[1] += up; to[1] += up * 0.8; // never under 1.7 m, and no jerk where that begins
  return { at, to, fov: s.wide(t)[0], roll: s.roll(t)[0], sharp, lens }; };

// ---- who fights
const holds = (t, hp = 1e5) => { t.maxHp = hp; t.hp = hp; return t; };
/** A unit that drives from here to there (or stands). */
function sends(side, kind, x, z, to = null, heading = side ? S : N) { const t = holds(unitAt(m, side, kind, x, z, to ? Math.atan2(to[1] - z, to[0] - x) : heading)); if (to) orderMove(m, side, [t.id], to[0], to[1]); return t; }
let foes = [], foxes = [], doomed = [], drone = null, blown = Infinity; // blown: the moment the Condor went off; the slow motion, the flash and the shock wait for it
const CUES = []; // [seconds, what happens]
const at = (t, f) => CUES.push([t, f]);
/** A shell that comes down beside the camera: earth and smoke. */
const bursts = (x, z) => { m.events.push({ type: 'miss', shell: -1, x, y: sampleHeight(m.level, x, z), z, water: false, blast: 4 }, { type: 'crater', x, z, r: 1.6 }); };
const salvo = (list) => { for (const t of list) t.reload = 0; };

export async function setup() {
  Object.assign(RULES.heavy, { reload: 1.3 }); RULES.breaker.reload = 1.1; RULES.lynx.reload = 1;
  for (const k of ['heavy', 'light', 'lynx', 'raider', 'laser', 'breaker']) RULES[k].speedFactor *= 1.5;
  m.rng = mulberry32(488); m.tanks.length = 0; m.time = 245; m.money[0] = 186000;
  for (const side of [0, 1]) {
    const hq = hqOf(m, side), front = side === 0 ? -1 : 1;
    for (const k of ['extWheeled', 'extTracked']) {
      const p = extensionSpot(hq, k); if (!p) continue;
      const s = addStructure(m, side, k, p.squares ? p : footprint(m.level, k, p.x, p.z, p.dir ?? hq.dir ?? 0), { cost: 0, buildTime: 1 }); s.built = 1; s.hp = structureMaxHp(s);
    }
    for (const [k, x, z] of [['plant', 34, -8], ['plant', -34, -8], ['gunTurret', -24, 20], ['gunTurret', 26, 20], ['rocketTurret', 40, 10]]) placeNear(m, side, k, hq.x + x, hq.z + z * front);
  }
  updatePower(m);
  const style = document.head.appendChild(document.createElement('style'));
  style.textContent = '#stage ~ *, #hud, #match-hud, #match-end, #match-moments, #side-switch, #battle-log, #controls, #select-box, #menu-button, #hint, #hints, #edge-markers, #health-bars, #money, #power, #buy, #strike-buttons { visibility: hidden !important; }';
  globalThis.wolfram.scene.getObjectByName('condor marks').visible = false; // the yellow circle of the target
  globalThis.wolfram.sandbox.symbols?.setEnabled(false); // the small signs over the units
  // the player's side goes in, at different speeds and not in a row; the other side comes to meet it, and some cross
  const heavies = [['heavy', 92, 190, [96, 136]], ['heavy', 113, 180, [113, 122]], ['heavy', 131, 166, [126, 126]], ['heavy', 80, 172, [84, 128]]].map((u) => sends(0, ...u));
  sends(0, 'light', 100, 176, [92, 118]); sends(0, 'lynx', 108, 166, [101, 122]); sends(0, 'light', 140, 172, [138, 120]); sends(0, 'lynx', 66, 176, [66, 122]); sends(0, 'howitzer', 84, 206); sends(0, 'howitzer', 126, 208);
  foxes = [[98, 154, [98, 137]], [112, 154, [113, 139]], [121, 141, [121, 136]]].map(([x, z, to]) => { const t = sends(0, 'raider', x, z, to); t.reload = 99; return t; });
  foes = [['heavy', 94, 74, [95, 94]], ['heavy', 122, 70, [115, 92]], ['heavy', 134, 84, [128, 111]], ['light', 60, 104, [116, 118]], ['lynx', 160, 112, [122, 108]], ['light', 82, 88, [83, 117]], ['light', 150, 92, [142, 117]], ['raider', 78, 78, [84, 96]]].map((u) => sends(1, ...u));
  doomed = [foes[3], foes[5]];
  for (const [t, x, z] of [[0.9, 112, 150], [1.5, 96, 160], [1.95, 97.5, 168], [2.35, 110.5, 158], [2.7, 101.5, 148], [3.15, 112, 137], [3.6, 101, 127], [3.95, 111, 121]]) at(t, () => bursts(x, z));
  at(3.05, () => salvo(foxes.slice(0, 2))); at(3.2, () => salvo(foxes.slice(2)));
  at(2.8, () => { doomed[1].maxHp = 100; doomed[1].hp = 1; }); at(3.9, () => { doomed[0].maxHp = 100; doomed[0].hp = 1; });
  for (const [t, i] of [[1.6, 0], [2.4, 1], [2.9, 0], [3.9, 2], [4.2, 1]]) at(t, () => { heavies[i].reload = 0; });
  at(4.45, () => { for (const t of m.tanks) if (t.side === 0) t.reload = 99; }); // the guns fall silent, as the band does: only the Condor
  at(HIT - FLIGHT, condor);
  at(HIT - 0.25, () => { for (const t of foes) if (Math.hypot(t.x - BOOM[0], t.z - BOOM[1]) < 15) { t.maxHp = 200; t.hp = 90; } });

  film.rate = (t) => (t >= blown && t < CUT ? t < blown + 0.3 ? 0.35 : Math.min(2.2, 0.35 + (t - blown - 0.3) * 5) : t > FALL ? 0.85 : PACE);
  const kick = (t, at, size, fade) => (t > at ? size * Math.exp(-(t - at) * fade) : 0);
  film.shake = (t) => 0.035 + (t > 1.5 && t < 4.6 ? 0.05 : 0) + [1.95, 2.35, 2.7, 3.15, 3.6, 3.95, 7.55, 9.05, 10.6].reduce((s, k) => s + kick(t, k, 0.13, 8), 0) + kick(t, blown, 0.7, 2.6) + kick(t, FALL, 1.2, 2.4);
  film.flash = (t) => (t > blown && t < blown + 0.5 ? 0.38 * Math.exp(-(t - blown) * 12) : 0) + (t < CUT + 0.1 && t >= CUT ? 0.25 : 0);
  const { step: play } = globalThis.__film; lead(shot); film.t = -3;
  const hulks = await wrecks(), { step } = globalThis.__film; let cut = false;
  CUES.sort((a, b) => a[0] - b[0]);
  globalThis.__film.step = (ms) => {
    if (film.t < -0.5) for (const t of m.tanks) if (t.kind !== 'howitzer') Object.assign(t, t.start ??= { x: t.x, z: t.z, prevX: t.x, prevZ: t.z }); // on their marks until the film starts
    while (CUES.length && film.t >= CUES[0][0]) CUES.shift()[1]();
    if (drone && blown === Infinity && !m.drones.includes(drone)) blown = film.t;
    if (!hulks.visible && film.t > blown + 0.25) hulks.visible = true;
    if (!cut && film.t >= CUT) { cut = true; second(); for (let i = 0; i < 45; i++) { globalThis.wolfram.render(); play(1000 / 30); } salvo(foxes); } // the fight is on when the picture cuts to it
    if (cut) { const hq = hqOf(m, 1); if (hq && hq.hp > 0) hq.hp = film.t < FALL - 2 / PACE ? Math.max(hq.hp, 1500) : 1; } // the next beam brings it down, and 2 s of battle later it goes up, on the title's beat
    step(ms);
  };
  return `${m.tanks.length} units`;
}

/** The Condor comes from the upper left, over the camera's shoulder, and dives on the other line. */
function condor() {
  const back = (s, ...at) => [FLIGHT - s, ...at], way = path([back(FLIGHT, 45, 24, 177), back(1, 71, 17.5, 139), back(0.68, 84, 14.6, 119.5), back(0.5, 91.5, 12.4, 107.5), back(0.33, 97, 10, 100), back(0.16, 101.4, 6.4, 94.3), back(0, BOOM[0], 1.5, BOOM[1])]), knots = [];
  // The game flies a route at one speed, by the metres `s` of its points; here `s` is time, so that it gathers speed as it falls. The nose goes down over the last RULES.bomber.diveRun of `s`.
  const flight = FLIGHT * PACE, speed = RULES.bomber.diveRun / (DIVE * PACE);
  for (let i = 0; i <= ROUTE_KNOTS; i++) { const [x, y, z] = way((FLIGHT * i) / ROUTE_KNOTS); knots.push({ x, y, z, s: (speed * flight * i) / ROUTE_KNOTS }); }
  const a = knots[0];
  m.drones ??= [];
  m.drones.push(drone = { id: m.nextId++, kind: 'bomber', side: 0, truck: 0, mode: 'bomb', target: null, phase: 'fly', path: knots, from: null, to: { x: BOOM[0], y: 3, z: BOOM[1] }, speed, t0: m.time, flight, flown: 0,
    x: a.x, y: a.y, z: a.z, prevX: a.x, prevY: a.y, prevZ: a.z, heading: -1, hits: 99, inbound: 0, downed: false, by: null });
}

/** What the blast leaves of two Bisons: burnt out, the turret off. The game clears its wrecks away; the film lets the camera see them. */
async function wrecks() {
  const group = new THREE.Group(), model = await loadKitModel('units/heavy/heavy_lod1'), burnt = applyHaze(new THREE.MeshLambertMaterial({ color: '#1b1917' }));
  for (const [x, z, yaw, roll, off] of [[98, 92.5, 1.1, 0.1, [4.6, -0.4, 3.4]], [112, 88.5, -1.9, -0.13, [-3.8, -0.6, 4.4]]]) {
    const tank = new THREE.Group(), lid = new THREE.Group(); tank.position.set(x, sampleHeight(m.level, x, z) - 0.25, z); tank.rotation.set(roll, yaw, roll * 0.6);
    for (const p of model.parts) { if (p.name === 'muzzle' || !p.geometry) continue; const mesh = new THREE.Mesh(p.geometry, burnt); mesh.applyMatrix4(p.matrix); mesh.castShadow = true; (p.name === 'turret' || p.above?.includes('turret') ? lid : tank).add(mesh); }
    lid.position.set(...off); lid.rotation.set(0.35, 0.9, -0.28); tank.add(lid); group.add(tank);
  }
  group.visible = false; globalThis.wolfram.scene.add(group);
  return group;
}

/** The siege: its players come in at the cut, and the valley behind them goes on. */
function second() {
  const hq = hqOf(m, 1);
  m.tanks = m.tanks.filter((t) => (t.side === 0 ? t.z > 112 : t.z > 104 || t.x < 70));
  const crew = [['breaker', 122, 88], ['laser', 113, 72], ['laser', 134, 82], ['laser', 141, 75]].map(([k, x, z]) => sends(0, k, x, z));
  foxes = [[84, 78], [91, 87], [97, 77]].map(([x, z]) => { const t = sends(0, 'raider', x, z); t.reload = 99; return t; });
  orderAttack(m, 0, [...crew, ...foxes].map((t) => t.id), hq.id);
  for (const t of foxes) t.reload = 99;
  at(9.02, () => salvo(foxes.slice(0, 1))); at(9.25, () => salvo(foxes.slice(1)));
  for (const u of [['heavy', 82, 104, [84, 122]], ['heavy', 112, 104, [110, 124]], ['lynx', 60, 100, [96, 112]], ['light', 150, 104, [118, 116]]]) sends(1, ...u);
  for (const u of [['heavy', 100, 168, [102, 130]], ['light', 70, 150, [126, 128]], ['raider', 118, 160, [118, 138]]]) sends(0, ...u);
}

export function go() {}
