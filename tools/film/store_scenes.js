// Scenes for tools/film/film.mjs: the pictures and the film of the Play Store (#478). Full armies (at most 15 a side, as in a battle) on the live level; the units
// drive, aim and hit by the rules of the game, only their places at the start are chosen and they have more health, so a fight lasts through a film.
// In the query: scene=clash | siege | base | barrage;  zoom=<m>;  clock=<s of the battle>;  fall=1: the enemy's HQ falls at moment 0 (siege)
//   node tools/film/film.mjs store_scenes.js <folder> --size 800,450 --scale 2.4 --hud --seconds 6 --query "preset=high&scene=clash"
import { unitAt, placeNear } from '/src/sim/air_trial.js';
import { extensionSpot, addStructure, footprint, structureMaxHp, damageStructure, hqOf } from '/src/sim/structures.js';
import { orderMove } from '/src/sim/match.js';
import { updatePower } from '/src/sim/power.js';
import { mulberry32 } from '/src/sim/rng.js';

const q = new URLSearchParams(location.search), num = (k, d) => Number(q.get(k) ?? d), scene = q.get('scene') ?? 'clash';
const { sandbox, rig } = globalThis.wolfram, m = sandbox.match;
const N = -Math.PI / 2, S = Math.PI / 2; // looking north (away from the player) and south
// [kind, x, z]; `go`: where the whole side drives to
const SCENES = {
  clash: { zoom: 62, pan: [105, 133, 105, 121], hp: 2.2,
    0: [['heavy', 92, 150], ['heavy', 104, 153], ['heavy', 117, 150], ['lynx', 84, 145], ['lynx', 98, 143], ['light', 111, 143], ['light', 125, 146], ['light', 78, 152], ['laser', 105, 162], ['howitzer', 96, 168], ['mortar', 114, 168]],
    1: [['heavy', 95, 103], ['heavy', 109, 100], ['lynx', 86, 106], ['lynx', 102, 109], ['light', 116, 107], ['light', 124, 102], ['light', 80, 100], ['heavy', 121, 95], ['mortar', 104, 90]],
    go: [[105, 122], [105, 132]] },
  siege: { zoom: 80, pan: [105, 74, 105, 58], hp: 2.4, halls: 1,
    0: [['heavy', 93, 92], ['heavy', 107, 95], ['heavy', 121, 92], ['breaker', 100, 86], ['lynx', 84, 88], ['lynx', 114, 86], ['light', 129, 86], ['light', 78, 82], ['howitzer', 97, 106], ['mortar', 113, 106], ['light', 136, 92]],
    1: [['heavy', 88, 66], ['lynx', 122, 67], ['light', 130, 60], ['lynx', 98, 70], ['light', 80, 58], ['heavy', 112, 71]],
    go: [[105, 72], null] },
  base: { zoom: 78, pan: [105, 186, 105, 172], hp: 1, halls: 0,
    0: [['heavy', 96, 172], ['heavy', 114, 172], ['lynx', 86, 176], ['lynx', 124, 176], ['light', 78, 183], ['light', 132, 183], ['artillery', 92, 184], ['airdefence', 118, 184], ['buggy', 105, 164], ['howitzer', 105, 180]],
    1: [], go: [[105, 150], null] },
  barrage: { zoom: 70, pan: [108, 128, 105, 112], hp: 1.5,
    0: [['artillery', 104, 160], ['howitzer', 92, 158], ['howitzer', 118, 158], ['mortar', 98, 150], ['mortar', 112, 150], ['heavy', 90, 142], ['heavy', 120, 142], ['lynx', 105, 140], ['uav', 84, 160]],
    1: [['heavy', 92, 98], ['heavy', 106, 96], ['lynx', 99, 104], ['light', 114, 103], ['light', 122, 97], ['lynx', 85, 103], ['light', 110, 90]],
    go: [null, [105, 126]] },
};
const at = SCENES[scene], zoom = num('zoom', at.zoom);
export const view = [at.pan[0], at.pan[1], zoom];

function hall(side, kind) {
  const hq = hqOf(m, side), p = extensionSpot(hq, kind);
  if (!p) return;
  const s = addStructure(m, side, kind, p.squares ? p : footprint(m.level, kind, p.x, p.z, p.dir ?? hq.dir ?? 0), { cost: 0, buildTime: 1 });
  s.built = 1; s.hp = structureMaxHp(s);
}

export async function setup() {
  m.rng = mulberry32(num('seed', 5));
  m.tanks.length = 0; m.time = num('clock', 245); m.money[0] = 186000;
  for (const side of [0, 1]) {
    const hq = hqOf(m, side), front = side === 0 ? -1 : 1;
    for (const k of ['extWheeled', 'extTracked']) hall(side, k);
    for (const [k, x, z] of [['plant', 24, 18], ['plant', -24, 18], ['rocketTurret', -18, -14], ['gunTurret', 18, -14]]) placeNear(m, side, k, hq.x + x, hq.z + z * -front);
    for (const [kind, x, z] of at[side]) { const t = unitAt(m, side, kind, x, z, side === 0 ? N : S); t.hp *= at.hp; t.maxHp *= at.hp; }
  }
  updatePower(m);
  if (scene === 'siege') hqOf(m, 1).hp *= 0.35;
  const style = document.createElement('style');
  style.textContent = '#match-end, #hint, #hints, #side-switch, #battle-log { display: none !important; }';
  document.head.append(style);
  for (const side of [0, 1]) if (at.go[side]) orderMove(m, side, m.tanks.filter((t) => t.side === side && !['howitzer', 'mortar', 'artillery', 'uav', 'airdefence'].includes(t.kind)).map((t) => t.id), ...at.go[side]);
  const { step } = globalThis.__film, [x0, z0, x1, z1] = at.pan, whole = num('pan', 9);
  let t = 0;
  globalThis.__film.step = (ms) => {
    const k = Math.min(1, t / whole), e = k * k * (3 - 2 * k); t += ms / 1000;
    Object.assign(rig.focus, { x: x0 + (x1 - x0) * e, z: z0 + (z1 - z0) * e }); rig.viewWidth = zoom - 6 * e; rig.update();
    step(ms);
  };
  return `${scene}: ${m.tanks.length} units`;
}

export function go() { if (q.has('fall')) damageStructure(m, hqOf(m, 1), 1e9, null); }
