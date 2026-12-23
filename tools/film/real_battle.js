// Scene for tools/film/film.mjs: a real battle, two computers against each other on the live level by the rules of the game (#478, the pictures and the film of the store).
// In the query: seed=<n> another battle; at=<s> the time in the battle of moment 0; zoom=<m> how wide the view is; scout=1 tells what happens when, and films nothing useful.
// The camera follows the fight: the middle of the units that shot or were hit last, nearer to the south's, and moves slowly.
import { createBot, createBotDriver } from '/src/sim/bot.js';
import { mulberry32 } from '/src/sim/rng.js';

const q = new URLSearchParams(location.search), num = (k, d) => Number(q.get(k) ?? d);
const { sandbox, rig } = globalThis.wolfram, m = sandbox.match, STEP = 1 / 30, zoom = num('zoom', 70);
export const view = [105, 120, zoom];
m.rng = mulberry32(num('seed', 1));
const drivers = [0, 1].map((side) => createBotDriver(createBot(side, { seed: num('seed', 1) * 10 + side, difficulty: 'hard' })));
const hot = { x: 105, z: 120, w: 0 }, hp = new Map(), log = [];

function look() { // where it hurts
  for (const t of m.tanks) {
    const was = hp.get(t.id) ?? t.hp;
    if (t.hp < was) { const k = Math.min(0.35, (was - t.hp) / 60); hot.x += (t.x - hot.x) * k; hot.z += (t.z - hot.z) * k; hot.w = 1; log.push([m.time, t.kind, Math.round(t.x), Math.round(t.z), t.hp <= 0]); }
    hp.set(t.id, t.hp);
  }
}
const think = () => { for (const d of drivers) d.step(m); };

export async function setup() {
  const at = num('at', 150) - num('before', 3);
  while (m.time < at && !m.result) { think(); sandbox.skip(STEP); look(); }
  const style = document.createElement('style');
  style.textContent = '#match-end, #hint, #hints, #side-switch { display: none !important; }';
  document.head.append(style);
  const cam = { x: hot.x, z: hot.z }, { step } = globalThis.__film;
  globalThis.__film.step = (ms) => {
    think(); look();
    cam.x += (hot.x - cam.x) * 0.02; cam.z += (hot.z - cam.z) * 0.02;
    Object.assign(rig.focus, { x: cam.x, z: cam.z }); rig.viewWidth = zoom; rig.update();
    step(ms);
  };
  if (!q.has('scout')) return `at ${m.time.toFixed(0)} s, ${m.tanks.filter((t) => t.hp > 0).length} units, result ${JSON.stringify(m.result)}`;
  const bins = {};
  for (const [t, , x, z, dead] of log) { const b = (bins[Math.floor(t / 10) * 10] ??= { hits: 0, dead: 0, x: 0, z: 0 }); b.hits++; b.dead += dead; b.x += x; b.z += z; }
  return Object.entries(bins).map(([t, b]) => `${t}s hits ${b.hits} dead ${b.dead} at ${Math.round(b.x / b.hits)},${Math.round(b.z / b.hits)}`).join('\n') + `\nend ${m.time.toFixed(0)} ${JSON.stringify(m.result)}`;
}

export function go() {}
