// The [Drone] button (issue #263; wiki Spec-2026-12-17-viper-and-kestrel-design, "Orders on a phone: two taps each"): it stays at the right
// edge of the screen while an own Kestrel has a drone ready, and shows how many ("2"). Tap it, then tap the ground: a watch drone flies there;
// tap it, then tap an enemy: a strike drone dives on it. No truck needs to be selected (the sim picks the nearest truck that can send it).
// A second tap on the button puts it away. The page's tap handlers ask `armed` first and hand the tap to pickDroneTap.
//
//   const button = createDroneButton(parent, { onArm(on) });   // parent: the controls element
//   button.update(ready);                                      // every frame: drones the side can send now (0 hides it and disarms)
//   button.armed; button.disarm();

/**
 * What a tap at (x, y) CSS px means for an armed [Drone]: {target: id} for the enemy (unit or known building, `units` as the selection's,
 * with `screenOf(u)` -> {x, y, r} | null) nearest under it, else {x, z} for `ground` ({x, z} or null), else null. Pure.
 */
export function pickDroneTap(x, y, units, side, screenOf, ground) {
  let best = null, bestD = Infinity;
  for (const u of units) {
    if (u.side === side || u.side === null || u.side === undefined || !(u.hp > 0 || u.building)) continue;
    const p = screenOf(u);
    if (!p) continue;
    const d = Math.hypot(p.x - x, p.y - y);
    if (d <= Math.max(p.r ?? 0, 22) && d < bestD) { best = u; bestD = d; }
  }
  if (best) return { target: best.id };
  return ground ? { x: ground.x, z: ground.z } : null;
}

export function createDroneButton(parent, { onArm = () => {} } = {}) {
  const el = document.createElement('button');
  el.type = 'button';
  el.id = 'drone-button';
  el.className = 'drone-button';
  el.hidden = true;
  el.setAttribute('aria-pressed', 'false');
  el.innerHTML = '<span class="drone-icon" aria-hidden="true"></span><span class="drone-label">Drone</span><span class="drone-count"></span>';
  const count = el.querySelector('.drone-count');
  parent.append(el);
  let armed = false, shown = -1;
  const set = (on) => {
    if (armed === on) return;
    armed = on;
    el.classList.toggle('armed', on);
    el.setAttribute('aria-pressed', on ? 'true' : 'false');
    el.title = on ? 'Tap the ground to watch it, or an enemy to strike it' : 'Send a drone';
    onArm(on);
  };
  el.addEventListener('click', (e) => { e.stopPropagation(); set(!armed); });
  el.addEventListener('pointerdown', (e) => e.stopPropagation());
  return {
    element: el,
    update(ready) {
      const n = Math.max(0, ready | 0);
      if (n === shown) return;
      shown = n;
      el.hidden = n === 0;
      count.textContent = String(n);
      if (n === 0) set(false);
    },
    get armed() { return armed; },
    disarm() { set(false); },
  };
}
