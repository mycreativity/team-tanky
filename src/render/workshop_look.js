// What the Workshop model shows per level and upgrade (structure_view.js); apart from it so tests run without three.js.

/**
 * What a Workshop shows for structure `s` ({level, upgrade, built, ruin}): lvl2 and its cut (0..1), the crane arm and its swing, the yard
 * scaffold, and the Rocket rack (story 01, level 3: the upgrade from level 2 runs `upgrade` 0..1 again): `rack` 0 none, rising while it is
 * bought (at least 0.02), 1 at level 3. Level 3 keeps everything of level 2.
 */
export function workshopLook(s) {
  const up = !s.ruin && s.built >= 1 && s.upgrade > 0;
  const lvl2 = s.level >= 2 || up;
  const rack = s.level >= 3 ? 1 : s.level === 2 && up ? Math.max(0.02, Math.min(1, s.upgrade)) : 0;
  return { lvl2, cut: s.level >= 2 ? 1 : up ? Math.max(0.02, Math.min(1, s.upgrade)) : 0, arm: lvl2, swing: up, scaffold: up, rack };
}
