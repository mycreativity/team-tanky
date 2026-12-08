// What the Workshop model shows per level and upgrade (structure_view.js); apart from it so tests run without three.js.

/** What a Workshop shows for structure `s` ({level, upgrade, built, ruin}): lvl2 and its cut (0..1), the crane arm and its swing, the yard scaffold. */
export function workshopLook(s) {
  const up = !s.ruin && s.built >= 1 && s.upgrade > 0;
  const lvl2 = s.level >= 2 || up;
  return { lvl2, cut: s.level >= 2 ? 1 : up ? Math.max(0.02, Math.min(1, s.upgrade)) : 0, arm: lvl2, swing: up, scaffold: up };
}
