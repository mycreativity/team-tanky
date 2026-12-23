// Scene for tools/film/film.mjs: one explosion in the middle of the picture (#359), to look at every size from both sides of the valley.
//   node tools/film/film.mjs explosions.js <folder> --query 'preset=medium&boom=heavy&from=north' --view 0,0,50 --before 1 --seconds 2.6 --keep 0.1,0.3,0.6,1,1.6,2.5
// (of --view only the width counts: the scene has a place of its own, open ground out of reach of the other HQ)
// ?boom=   a kind of unit or building that is destroyed (heavy, buggy, gunTurret, plant, …), a kind of unit with `hit-` before it: its shell on a Bison
//          (hit-light, hit-mortar, hit-buggy: a whole burst), `wall-` its shell on a building, `miss-` its shell in the ground, `salvo-artillery` a Scorpion's
//          rockets round the Bison, `pair-` two of them side by side in the same moment, `rows`: every kind of unit, one after the other
// ?from=   north: from the other side, with the sun behind the camera (default south, looking into the sun)
// Nobody shoots: everything in the scene is on the side that looks.
const ask = new URLSearchParams(location.search), boom = ask.get('boom') ?? 'heavy', north = ask.get('from') === 'north', back = north ? -1 : 1, side = north ? 1 : 0;
const x = north ? 68 : 142, z = north ? 115 : 137; // open and flat on valley_02 and on valley_03, 20 m to the nearest rock or house
export const view = [x, z, 50];
const HIDE = '#match-hud, #match-end, #match-moments, #side-switch, #battle-log, #controls, #select-box, #menu-button, #hud, #hint, #edge-markers, #health-bars, #money, #power, #buy { visibility: hidden !important; }';
let S = null, m = null, victim = [], gun = null;

/** The gun's shell lands on `target` (or beside it) in the next step. */
function land(target, hit = true) {
  const rng = m.rng, far = { x: gun.x, z: gun.z };
  Object.assign(gun, { x: target.x - 12, z: target.z });
  const dice = hit ? [] : [1, 0.94, 0.4];
  m.rng = () => dice.shift() ?? 0;
  const shell = S.fireShell(m, gun, target);
  m.rng = rng; Object.assign(gun, far);
  shell.flight = 0.02; shell.t0 = m.time;
}
/** Rocket `k` of a Scorpion's salvo comes down, always at the same place: they are aimed at a point, never at a unit (artillery.js fireRocket). */
function rocket(k) {
  const rng = m.rng, dice = [[0.05, 0.3], [0.55, 0.5]][k % 2]; // which way from that point, and how far
  m.rng = () => dice.shift() ?? 0.5;
  const shell = S.fireRocket(m, gun, { x, z });
  m.rng = rng;
  shell.flight = 0.02; shell.t0 = m.time;
}
const { rig, sandbox } = globalThis.wolfram;

export async function setup() {
  S = { ...await import('/src/sim/air_trial.js'), ...await import('/src/sim/structures.js'), ...await import('/src/sim/combat.js'), ...await import('/src/sim/artillery.js'), ...await import('/src/sim/kinds.js'), ...await import('/src/sim/rules.js') };
  const width = rig.viewWidth, style = document.head.appendChild(document.createElement('style'));
  style.textContent = HIDE;
  if (north) sandbox.setSide(1);
  Object.assign(rig.focus, { x, z }); rig.viewWidth = width; rig.update();
  m = sandbox.match; m.tanks.length = 0;
  const face = -Math.PI / 2 * back, [what, kind] = boom.includes('-') ? boom.split('-') : ['', boom];
  const stand = (k, dx, dz) => S.unitAt(m, side, k, x + dx * back, z + dz * back, face); // dx to the right on the screen, dz towards the camera
  const build = (k) => { const s = S.addStructure(m, side, k, S.footprint(m.level, k, x, z, S.frontDir(m.level, side)), { cost: 0, buildTime: 1 }); s.built = 1; s.hp = S.structureMaxHp(s); return s; };
  if (kind === 'rows') victim = S.UNIT_KINDS.map((k, i) => stand(k, -21 + (i % 4) * 14, -12 + Math.floor(i / 4) * 12));
  else {
    stand('heavy', -13, 1); stand('light', 12, 5); stand('lynx', 2, -14); // for the size of it, and one that stands behind it
    victim = what === 'pair' ? [stand(kind, -4, 0), stand(kind, 4, 1)] : [what === 'wall' ? build('plant') : what ? stand('heavy', 0, 0) : S.STRUCTURES[kind] ? build(kind) : stand(kind, 0, 0)];
    if (what && what !== 'pair') victim[0].hp = 1e6;
  }
  gun = stand(what && what !== 'pair' ? kind : 'heavy', 0, 70);
  return `${boom} from the ${north ? 'north' : 'south'}, ${width} m wide`;
}

/** `f(k)` for k = 0 … n - 1, `gap` seconds apart, from now on. */
function every(n, gap, f) {
  const { step } = globalThis.__film;
  let t = 0, k = 0;
  globalThis.__film.step = (ms) => { while (k < n && t >= k * gap - 1e-6) f(k++); t += ms / 1000; step(ms); };
}
const kill = (v) => { if (v.built !== undefined) S.damageStructure(m, v, 1e9, null); else { v.hp = 0.01; land(v); } };

export async function go() {
  const [what] = boom.split('-');
  if (what === 'miss') land(victim[0], false);
  else if (what === 'salvo') every(S.salvoOf(gun.kind), S.salvoGapOf(gun.kind), rocket);
  else if (what === 'hit' || what === 'wall') every(S.salvoOf(gun.kind), S.salvoGapOf(gun.kind), () => land(victim[0]));
  else every(victim.length, boom === 'rows' ? 0.35 : 0, (k) => kill(victim[k]));
}
