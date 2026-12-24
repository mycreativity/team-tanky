// Scene for tools/film/film.mjs: the Condor's effects (#375), at the moment 0.
//   node tools/film/film.mjs condor.js <folder> --query 'preset=medium&do=blast' --view 0,0,130 --before 1 --seconds 5.2
//   node tools/film/film.mjs condor.js <folder> --every 0 --seconds 6 --count 0.05,0.1,0.3,0.8,1.5,2,3,4,5 --query 'preset=low&do=four' --view 0,0,75
// (of --view only the width counts: the scene looks for its own place, open ground)
// ?do=     blast: one explosion with a Bison, a Jackal and a Lynx round it; four: four at once in a fight of twelve, some of which go with them; truck: a loaded truck that
//          is destroyed; launch: a truck launches; hits: a drone over the picture is hit at 0, 1 and 2 s and falls
// ?from=   north: from the other side, with the sun behind the camera (default south, looking into the sun)
// In a checkout from before the Condor's effects `do=blast` and `do=four` show nothing but the craters and the units that go.
const ask = new URLSearchParams(location.search), what = ask.get('do') ?? 'blast', north = ask.get('from') === 'north', back = north ? -1 : 1, side = north ? 1 : 0;
const x = north ? 105 : 104, z = north ? 97 : 168, m = globalThis.wolfram.sandbox.match, { rig, sandbox } = globalThis.wolfram;
export const view = [x, z, 130];
let S = null, truck = null;

const bomb = (dx, dz) => (m.bombs ??= []).push({ id: m.nextId++, side, x: x + dx * back, z: z + dz * back });

export async function setup() {
  S = { ...await import('/src/sim/air_trial.js'), ...await import('/src/sim/combat.js'), ...await import('/src/sim/rules.js') };
  const width = rig.viewWidth, style = document.head.appendChild(document.createElement('style'));
  style.textContent = '#match-hud, #match-end, #match-moments, #side-switch, #battle-log, #controls, #select-box, #menu-button, #hud, #hint, #edge-markers, #health-bars, #money, #power, #buy, #strike-buttons { visibility: hidden !important; }';
  if (north) sandbox.setSide(1);
  Object.assign(rig.focus, { x, z }); rig.viewWidth = width; rig.update();
  m.tanks.length = 0;
  const stand = (k, dx, dz, hp = 1e6, s = side, turn = 0) => { const t = S.unitAt(m, s, k, x + dx * back, z + dz * back, -Math.PI / 2 * back + turn); t.hp = hp; if (hp > 1e5) t.maxHp = hp; return t; };
  if (what === 'four') { // twelve that fight: the ones in the middle of a blast go with it
    const kinds = ['light', 'heavy', 'lynx', 'buggy', 'light', 'lynx'];
    for (const s of [0, 1]) kinds.forEach((k, i) => stand(k, -22 + i * 9, s === side ? 13 : -13, i % 2 ? 1e6 : RULES_HP(k), s, s === side ? 0 : Math.PI));
  } else if (what === 'truck') { truck = stand('bomber', 0, 0, 100, side, Math.PI / 4); stand('heavy', -19, 3); } else if (what === 'launch') { truck = stand('bomber', -8, 6, 100, side, Math.PI / 3); truck.deploy = 2; truck.unfold = 1; stand('heavy', 14, 6); } else if (what === 'hits') { truck = stand('bomber', -44, 0, 100, side, Math.PI / 2 * back); truck.deploy = 2; truck.unfold = 1; stand('heavy', 10, 8); } else { stand('heavy', -17, 2); stand('light', 17, 6); stand('lynx', 3, -18); }
  const { step } = globalThis.__film, first = m.tanks.map((t) => ({ t, x: t.x, z: t.z }));
  globalThis.__film.step = (ms) => { if (what !== 'launch' && what !== 'hits') for (const p of first) if (p.t.hp > 0) Object.assign(p.t, { x: p.x, z: p.z, path: null, dest: null, chase: null, speed: 0 }); step(ms); };
  return `${what} from the ${north ? 'north' : 'south'}, ${width} m wide, ${m.tanks.length} units`;
}
const RULES_HP = (k) => S.RULES[k].hp;

export async function go() {
  if (what === 'blast') bomb(0, 0);
  if (what === 'four') for (const [dx, dz] of [[-20, 11], [4, 13], [-8, -12], [18, -11]]) bomb(dx, dz);
  if (what === 'truck') { const { step } = globalThis.__film; truck.hp = 0.01; let fired = false; const gun = S.unitAt(m, side, 'heavy', x, z + 60 * back, 0); globalThis.__film.step = (ms) => { if (!fired) { fired = true; const rng = m.rng; m.rng = () => 0; Object.assign(gun, { x: truck.x - 12, z: truck.z }); const shell = S.fireShell(m, gun, truck); m.rng = rng; Object.assign(gun, { x, z: z + 60 * back }); shell.flight = 0.02; shell.t0 = m.time; } step(ms); }; }
  if (what === 'launch' || what === 'hits') {
    truck.launch = what === 'hits' ? { x: x + 40 * back, z, bend: null } : { x: x + 42, z: z - 62 * back, bend: null };
    if (what === 'hits') {
      const { hitBomber } = await import('/src/sim/bomber.js'), { step } = globalThis.__film;
      let t = 0, k = 0;
      globalThis.__film.step = (ms) => { t += ms / 1000; const d = m.drones?.[0]; if (d && k < 3 && t > 2.5 + k * 1.1) { hitBomber(m, d, truck.id); k++; } step(ms); };
    }
  }
}
