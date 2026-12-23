// Scene for tools/film/film.mjs: the busiest fight there can be (#359), 15 against 15 at 16 m from each other, on open ground before the south's HQ. Everybody shoots; from
// moment 0 on a unit dies every half second, now of one side, now of the other, sixteen in all. A third of the units is badly hurt and a third is hurt, so they smoke.
// The match has dice of its own with a fixed start, and nobody drives: two versions of the game play the same fight.
//   node tools/film/film.mjs busy_fight.js <folder> --every 0 --seconds 9 --count 0.5,1,1.5,2,2.5,3,4,5,6,7,8 --query preset=low --view 105,158,75
export const view = [105, 158, 75];
const SIDE = ['heavy', 'lynx', 'buggy', 'light', 'heavy', 'lynx', 'light', 'breaker', 'lynx', 'heavy', 'mortar', 'atgm', 'howitzer', 'laser', 'mortar']; // three rows of five, the first in front
const DIE = [2, 7, 0, 5, 3, 11, 9, 13]; // who dies, by place in SIDE: light, heavy and medium armour in turn
const GAP = 0.5, m = globalThis.wolfram.sandbox.match, places = [];

export async function setup() {
  const { unitAt } = await import('/src/sim/air_trial.js'), { mulberry32 } = await import('/src/sim/rng.js');
  m.rng = mulberry32(359);
  m.tanks.length = 0;
  for (const side of [0, 1]) SIDE.forEach((kind, i) => {
    const out = side === 0 ? 1 : -1, x = 105 + (i % 5 - 2) * 8.5 * out + (i % 2), z = 158 + out * (8 + Math.floor(i / 5) * 7.5);
    const t = unitAt(m, side, kind, x, z, -out * Math.PI / 2);
    t.reload = 0.4 + 0.13 * i; // not all at once
    t.maxHp = 1e5; t.hp = 1e5 * [1, 0.45, 0.2][(i + side) % 3]; // so many that only the ones that have to die do
    places.push({ t, x, z, hp: t.hp });
  });
  const style = document.createElement('style');
  style.textContent = '#match-end, #hint { display: none !important; }';
  document.head.append(style);
  const { step } = globalThis.__film;
  globalThis.__film.step = (ms) => { for (const p of places) if (p.t.hp > 0 && !p.dying) Object.assign(p.t, { hp: p.hp, x: p.x, z: p.z, path: null, dest: null, chase: null, speed: 0 }); step(ms); };
  return `in the scene: ${m.tanks.length} units`;
}

export async function go() {
  const { fireShell } = await import('/src/sim/combat.js'), { step } = globalThis.__film;
  let t = 0, k = 0;
  globalThis.__film.step = (ms) => {
    for (; k < 2 * DIE.length && t >= k * GAP - 1e-6; k++) {
      const side = k % 2, p = places[side * SIDE.length + DIE[k >> 1]], by = places.find((q) => q.t.side !== side && q.t.hp > 0 && q.t.kind === 'heavy');
      p.dying = true; p.t.hp = 0.01;
      const dice = m.rng; m.rng = () => 0; // it hits
      const shell = fireShell(m, by.t, p.t);
      m.rng = dice; shell.flight = 0.02; shell.t0 = m.time;
    }
    t += ms / 1000;
    step(ms);
  };
}
