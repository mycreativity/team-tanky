// The cinematic of the Play Store (#488), one take in two shots on Dry River. A trailer: the places, the health and the Condor's speed are staged; the shooting is the game's.
//   node tools/film/film.mjs store_cinematic.js <folder> --cinema --blur 24 --size 960,540 --before 3 --from 0 --seconds 28 --query "preset=high&frames=1"
// 0 to 14 s: down from the sky, low over the player's Bisons; the Condor overtakes the camera and hits the other side's; through the blast, up over the wrecks.
// 14 to 24 s: the HQ under fire of a Rhino and Geckos; up and round it, to the battlefield as the other player sees it. To 28 s: it drifts on and goes soft, under the title.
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
const CUT = 14, HIT = 10, FALL = 24; // seconds of the film
const BOOM = [109, 100];

const eye1 = path([[0, 34, 168, 262], [1.2, 64, 98, 238], [2.4, 88, 46, 206], [4.3, 103, 14, 178], [5.9, 108.5, 7.2, 158], [7.8, 109, 6.4, 137], [10, 109, 8, 122], [11, 111, 9.5, 109], [11.8, 119, 14, 97], [12.8, 127, 21, 92], [14, 129, 27, 88]]);
const aim1 = path([[0, 104, 0, 150], [1.2, 107, 0, 136], [2.4, 108, 2, 130], [4.3, 108, 3, 126], [5.9, 108.5, 4.2, 118], [7.8, 109, 7, 104], [10, 109, 5.4, 99], [11, 109, 3.5, 97], [11.8, 109, 2, 97], [12.8, 108, 1, 100], [14, 107, 0, 102]]);
const eye2 = path([[14, 145, 4.4, 94], [16, 149, 6.5, 83], [18.2, 150, 17, 60], [20.8, 134, 34, 24], [24, 106, 47, 0], [28, 100, 53, -10]]);
const aim2 = path([[14, 117, 7.6, 71], [16, 116, 7, 68], [18.2, 112, 5, 64], [20.8, 107, 3, 78], [24, 106, 0, 112], [28, 106, 0, 114]]);
// what is sharp (m) and how open the lens is: from the sky all of it; then the own Bisons, the pull to the other line, the wrecks; the Geckos and the Rhino; the valley
const lens = path([[0, 150, 0.1], [3, 70, 0.12], [4.6, 34, 0.2], [6.2, 17, 0.17], [7.4, 34, 0.17], [10, 24, 0.17], [11.8, 14, 0.14], [14, 32, 0.22]]);
const lens2 = path([[14, 26, 0.2], [16, 28, 0.2], [18.2, 42, 0.18], [20.8, 70, 0.16], [24, 105, 0.12], [28, 60, 0.5]]);
const shot = (t) => { const first = t < CUT, [sharp, open] = (first ? lens : lens2)(t); return first ? { at: eye1(t), to: aim1(t), fov: 44, roll: 0.05 * Math.sin(t * 0.9), sharp, lens: open } : { at: eye2(t), to: aim2(t), fov: 46, sharp, lens: open }; };

const holds = (t, hp = 1e5) => { t.maxHp = hp; t.hp = hp; return t; };
let foes = [], drone = null;
// The player's two Bisons beside the camera's way fire as it passes: [seconds, which]; the lens feels it
const SHOTS = [[4.7, 1], [5.35, 0], [6.0, 1], [6.45, 0], [7.1, 1]], KICK = SHOTS.map(([t]) => t);
const guns = [];

export async function setup() {
  RULES.heavy.reload = 1.7; RULES.breaker.reload = 1.9; // more fire for the camera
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
  // the line of the player, wide apart, and the other one 50 m on
  for (const [k, x, z] of [['heavy', 101, 139], ['heavy', 118, 143], ['heavy', 80, 145], ['heavy', 141, 146], ['lynx', 62, 160], ['light', 156, 146], ['howitzer', 104, 184], ['howitzer', 128, 186]]) { const t = holds(unitAt(m, 0, k, x, z, N)); if (guns.length < 2) { t.reload = 99; guns.push(t); } }
  foes = [['heavy', 101, 103], ['heavy', 117, 101], ['heavy', 82, 101], ['heavy', 140, 104], ['lynx', 62, 108], ['light', 156, 98]].map(([k, x, z]) => holds(unitAt(m, 1, k, x, z, S)));
  for (const [i, k, x, z] of [[0, 'light', 46, 172], [0, 'light', 170, 160]]) { const t = holds(unitAt(m, i, k, x, z, N)); orderMove(m, i, [t.id], x < 100 ? 44 : 176, 122); }
  const style = document.head.appendChild(document.createElement('style'));
  style.textContent = '#stage ~ *, #hud, #match-hud, #match-end, #match-moments, #side-switch, #battle-log, #controls, #select-box, #menu-button, #hint, #hints, #edge-markers, #health-bars, #money, #power, #buy, #strike-buttons { visibility: hidden !important; }';
  globalThis.wolfram.scene.getObjectByName('condor marks').visible = false; // the yellow circle of the target
  globalThis.wolfram.sandbox.symbols?.setEnabled(false); // the small signs over the units
  film.rate = (t) => (t > HIT && t < HIT + 1 ? 0.4 : t < CUT && t >= HIT + 1 ? 1.25 : 1);
  film.shake = (t) => (t < CUT ? (t > HIT ? 0.55 * Math.exp(-(t - HIT) * 2.6) : 0.02 + KICK.reduce((s, k) => s + (t > k ? 0.09 * Math.exp(-(t - k) * 9) : 0), 0)) : 0.03);
  film.flash = (t) => (t > HIT && t < HIT + 0.5 ? 0.5 * Math.exp(-(t - HIT) * 9) : 0);
  const { step: play } = globalThis.__film; lead(shot); film.t = -3;
  const hulks = await wrecks(); let due = SHOTS.slice();
  const { step } = globalThis.__film; let cut = false, launched = false;
  globalThis.__film.step = (ms) => {
    while (due.length && film.t >= due[0][0]) { const g = guns[due.shift()[1]]; g.reload = 0; }
    for (const g of guns) if (g.reload > 0 && g.reload < 5) g.reload = 99; // it fired: quiet until its next moment
    if (!hulks.visible && film.t > HIT + 0.35 && film.t < CUT) hulks.visible = true;
    if (!launched && film.t >= HIT - 3.75) { launched = true; condor(); }
    if (!cut && film.t >= CUT) { cut = true; second(); for (let i = 0; i < 75; i++) { globalThis.wolfram.render(); play(1000 / 30); } } // the fight is on when the picture cuts to it
    if (drone && film.t > HIT - 0.3) { for (const t of foes) if (Math.hypot(t.x - BOOM[0], t.z - BOOM[1]) < 13 && t.hp > 1000) { t.maxHp = 200; t.hp = 90; } drone = null; }
    if (cut) { const hq = hqOf(m, 1); if (hq && hq.hp > 0) hq.hp = film.t < FALL - 2 ? Math.max(hq.hp, hq.maxHp * 0.3 || 1500) : 1; } // the next beam brings it down, and 2 s later it goes up, on the title's beat
    step(ms);
  };
  return `${m.tanks.length} units`;
}

/** The Condor comes from the upper left, over the camera's shoulder, and dives on the other line. */
function condor() {
  const way = path([[0, 78, 22, 160], [1, 88, 17, 148], [2, 97, 12.5, 135], [2.5, 101, 10.6, 125], [3, 104.5, 9.2, 115], [3.4, 107, 6.8, 107.5], [3.75, BOOM[0], 3, BOOM[1]]]), knots = [];
  for (let i = 0, s = 0, last = null; i <= ROUTE_KNOTS; i++) { const [x, y, z] = way((3.75 * i) / ROUTE_KNOTS); if (last) s += Math.hypot(x - last.x, z - last.z); knots.push(last = { x, y, z, s }); }
  const length = knots[ROUTE_KNOTS].s, flight = 3.75, a = knots[0];
  m.drones ??= [];
  m.drones.push(drone = { id: m.nextId++, kind: 'bomber', side: 0, truck: 0, mode: 'bomb', target: null, phase: 'fly', path: knots, from: null, to: { x: BOOM[0], y: 3, z: BOOM[1] }, speed: length / flight, t0: m.time, flight, flown: 0,
    x: a.x, y: a.y, z: a.z, prevX: a.x, prevY: a.y, prevZ: a.z, heading: -1, hits: 99, inbound: 0, downed: false, by: null });
}

/** What the blast leaves of the two Bisons: burnt out, the turret off. The game clears its wrecks away; the film lets the camera see them. */
async function wrecks() {
  const group = new THREE.Group(), model = await loadKitModel('units/heavy/heavy_lod1'), burnt = applyHaze(new THREE.MeshLambertMaterial({ color: '#1b1917' }));
  for (const [x, z, yaw, roll, off] of [[101.5, 101.5, 1.1, 0.1, [4.6, -0.4, 3.4]], [116.8, 99.5, -1.9, -0.13, [-3.8, -0.6, 4.4]]]) {
    const tank = new THREE.Group(), lid = new THREE.Group(); tank.position.set(x, sampleHeight(m.level, x, z) - 0.25, z); tank.rotation.set(roll, yaw, roll * 0.6);
    for (const p of model.parts) { if (p.name === 'muzzle' || !p.geometry) continue; const mesh = new THREE.Mesh(p.geometry, burnt); mesh.applyMatrix4(p.matrix); mesh.castShadow = true; (p.name === 'turret' || p.above?.includes('turret') ? lid : tank).add(mesh); }
    lid.position.set(...off); lid.rotation.set(0.35, 0.9, -0.28); tank.add(lid); group.add(tank);
  }
  group.visible = false; globalThis.wolfram.scene.add(group);
  return group;
}

/** The second shot's players: they come in at the cut. */
function second() {
  const hq = hqOf(m, 1); hq.hp *= 0.55;
  m.tanks = m.tanks.filter((t) => t.side === 0 || t.z < 96 || t.x < 70); // the other line of the first shot
  const crew = [['breaker', 121, 83], ['laser', 113, 73], ['laser', 133, 81], ['laser', 141, 74]].map(([k, x, z]) => holds(unitAt(m, 0, k, x, z, N)));
  orderAttack(m, 0, crew.map((t) => t.id), hq.id);
  // and the valley behind it goes on
  for (const [k, x, z] of [['heavy', 82, 106], ['heavy', 112, 108], ['lynx', 98, 101], ['light', 58, 110]]) holds(unitAt(m, 1, k, x, z, S));
}

export function go() {}
