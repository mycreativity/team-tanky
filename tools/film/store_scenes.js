// Scenes for tools/film/film.mjs: the battle pictures of the Play Store (#478, #488), as a player sees them, on the live level. Few units with room between them, each on
// its own way, and every scene from another height. They drive, aim and hit by the rules of the game; only their places at the start are chosen, and they have more health.
// In the query: scene=clash | siege | base | barrage;  zoom=<m>;  at=<x>,<z>: where the camera looks;  clock=<s of the battle>;  seed=<n>
//   node tools/film/film.mjs store_scenes.js <folder> --size 800,450 --scale 2.4 --hud --seconds 6 --query "preset=high&scene=clash"
import { unitAt, placeNear } from '/src/sim/air_trial.js';
import { extensionSpot, addStructure, footprint, structureMaxHp, hqOf } from '/src/sim/structures.js';
import { orderMove } from '/src/sim/match.js';
import { updatePower } from '/src/sim/power.js';
import { mulberry32 } from '/src/sim/rng.js';

const q = new URLSearchParams(location.search), num = (k, d) => Number(q.get(k) ?? d), scene = q.get('scene') ?? 'clash';
const { sandbox, rig } = globalThis.wolfram, m = sandbox.match;
const N = -Math.PI / 2, S = Math.PI / 2; // looking north (away from the player) and south
// [kind, x, z, [x, z] it drives to]; without the last it stands. `doomed`: [which of the other side, s]: it goes up at its first hit after that moment
const SCENES = {
  clash: { zoom: 88, look: [106, 127], hp: 2, doomed: [3, 1.2], // they meet in the river bed
    0: [['heavy', 92, 150, [94, 129]], ['heavy', 124, 148, [119, 130]], ['lynx', 108, 156, [107, 138]], ['light', 140, 146, [135, 122]], ['raider', 78, 148, [80, 138]]],
    1: [['heavy', 98, 88, [99, 106]], ['heavy', 128, 94, [124, 107]], ['light', 78, 96, [84, 114]], ['lynx', 114, 95, [112, 116]]] },
  siege: { zoom: 72, look: [105, 66], hp: 2.4,
    0: [['breaker', 104, 92, [105, 78]], ['heavy', 128, 100, [125, 82]], ['laser', 84, 92, [89, 76]], ['raider', 78, 104, [80, 87]]],
    1: [['light', 138, 62, [132, 66]], ['heavy', 78, 54, [80, 63]]] },
  base: { zoom: 120, look: [105, 180], hp: 1,
    0: [['heavy', 105, 178, [103, 150]], ['heavy', 118, 184, [114, 158]], ['light', 88, 172, [80, 146]], ['raider', 130, 188, [128, 164]], ['airdefence', 74, 190], ['howitzer', 142, 196, [144, 180]]],
    1: [] },
  barrage: { zoom: 64, look: [111, 131], hp: 1.5, // the Heron and the Scorpion fire at moment 0; the Bison sees for them
    0: [['howitzer', 104, 143], ['artillery', 115, 145], ['heavy', 129, 142, [126, 130]]],
    1: [['heavy', 99, 100, [101, 112]], ['light', 119, 98, [116, 112]]] },
};
const at = SCENES[scene], zoom = num('zoom', at.zoom);
const look = q.get('at')?.split(',').map(Number) ?? at.look;
export const view = [...look, zoom];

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
    for (const [kind, x, z, to] of at[side]) {
      const t = unitAt(m, side, kind, x, z, to ? Math.atan2(to[1] - z, to[0] - x) : side === 0 ? N : S); t.hp *= at.hp; t.maxHp *= at.hp;
      if (to) orderMove(m, side, [t.id], ...to);
    }
  }
  updatePower(m);
  if (scene === 'siege') hqOf(m, 1).hp *= 0.35;
  const style = document.createElement('style');
  style.textContent = '#match-end, #hint, #hints, #side-switch, #battle-log { display: none !important; }';
  document.head.append(style);
  return `${scene}: ${m.tanks.length} units`;
}

export function go() {
  for (const t of m.tanks) if (['raider', 'howitzer', 'artillery'].includes(t.kind)) t.reload = 0;
  if (at.doomed) { const [i, s] = at.doomed, t = m.tanks.filter((u) => u.side === 1)[i]; setTimeout(() => { t.hp = 1; }, s * 1000); } // the next hit is the last
}
