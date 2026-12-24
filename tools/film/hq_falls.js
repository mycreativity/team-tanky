// Scene for tools/film/film.mjs: the HQ falls in a full fight (#355). Ten units of side 0 shoot at the HQ of side 1, which has both its extensions, a Plant, a Hornet
// and six defenders; at moment 0 the HQ loses its last point, and its extensions go up after it (#385). The match has dice of its own with a fixed start: two versions of
// the game play the same fight. `halls=1` or `halls=0` in the query: only the wheeled extension, or none; `free` (with `halls` or without): they stand away from the HQ,
// as far as a player may place them (#400), the wheeled one in front of it and the tracked one beside it with its door sideways.
export const view = [105, 51, 75];

export async function setup() {
  const { unitAt, placeNear } = await import('/src/sim/air_trial.js');
  const { extensionSpot, addStructure, footprint, structureMaxHp, hqOf } = await import('/src/sim/structures.js');
  const { updatePower } = await import('/src/sim/power.js'), { mulberry32 } = await import('/src/sim/rng.js');
  const m = globalThis.wolfram.sandbox.match, hq = hqOf(m, 1), built = [];
  m.rng = mulberry32(355);
  m.tanks.length = 0;
  const query = new URLSearchParams(location.search), away = { extWheeled: [8, 22, 1], extTracked: [-22, 4, 2] }; // side 1's HQ looks along +z (dir 1)
  for (const kind of ['extWheeled', 'extTracked'].slice(0, Number(query.get('halls') ?? 2))) {
    if (query.has('free')) { if (placeNear(m, 1, kind, hq.x + away[kind][0], hq.z + away[kind][1], away[kind][2])) built.push(`${kind} standing free`); continue; }
    const p = extensionSpot(hq, kind);
    if (!p) continue;
    const s = addStructure(m, 1, kind, p.squares ? p : footprint(m.level, kind, p.x, p.z, p.dir ?? hq.dir ?? 0), { cost: 0, buildTime: 1 });
    s.built = 1; s.hp = structureMaxHp(s); built.push(kind);
  }
  for (const [kind, x, z] of [['plant', 24, -22], ['rocketTurret', -16, 22]]) if (placeNear(m, 1, kind, hq.x + x, hq.z + z)) built.push(kind);
  updatePower(m);
  const force = [['heavy', -14, 40], ['heavy', 4, 43], ['heavy', 20, 38], ['lynx', -24, 34], ['lynx', -5, 33], ['lynx', 12, 32], ['light', 28, 30], ['light', -32, 28], ['mortar', 0, 55], ['howitzer', 14, 58]];
  const guard = [['heavy', -20, 14], ['lynx', 18, 16], ['light', 26, 8], ['lynx', -10, 18], ['mortar', 8, -16], ['light', -28, 4]];
  for (const [kind, x, z] of force) unitAt(m, 0, kind, hq.x + x, hq.z + z, -Math.PI / 2);
  for (const [kind, x, z] of guard) unitAt(m, 1, kind, hq.x + x, hq.z + z, Math.PI / 2);
  for (const t of m.tanks) t.hp *= 1.6; // so the fight lasts through the film
  const style = document.createElement('style');
  style.textContent = '#match-end { display: none !important; }'; // the card of the result would cover the ruin
  document.head.append(style);
  return `in the scene: ${built.join(', ')}, ${m.tanks.length} units`;
}

export async function go() {
  const { damageStructure, hqOf } = await import('/src/sim/structures.js');
  const m = globalThis.wolfram.sandbox.match;
  damageStructure(m, hqOf(m, 1), 1e9, null);
}
