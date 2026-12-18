// The blackout veil (issue #264; wiki Spec-2026-12-17-viper-and-kestrel-design, "What the players see"): while one of the side's own buildings
// stands in a Bat's dark circle, the screen's edges go blue-black and the HUD flickers once, as if the power dipped. One element with a CSS
// gradient (no blur, no per-frame work): the page sets it on and off when that changes.
//
//   const veil = createBlackoutVeil(parent);   // parent: the controls element
//   veil.set(on);                              // every frame; only a change touches the page

export function createBlackoutVeil(parent) {
  const el = document.createElement('div');
  el.className = 'blackout-veil';
  el.setAttribute('aria-hidden', 'true');
  el.hidden = true;
  parent.append(el);
  let on = false;
  return {
    element: el,
    set(want) {
      want = !!want;
      if (want === on) return;
      on = want;
      el.hidden = !on;
      document.documentElement.classList.toggle('blackout-hit', on);
    },
  };
}
