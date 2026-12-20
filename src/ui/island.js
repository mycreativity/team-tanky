// The side of the phone's camera island or notch (#324): <html data-island="left|right">, which sets --island-l or --island-r (style.css).
// An iPhone in landscape reports the same unsafe edge left and right, so only the rotation tells the side. An Android phone reports its own side.

const MIN = 40; // px: an iPhone's edge beside a notch or an island (44 to 62); an iPhone without one, an iPad and a computer report 0

/** @returns {'left'|'right'|null} `left`, `right`: the unsafe edges in px; `angle`: 90 is turned anticlockwise (the phone's top at the left), -90 or 270 clockwise */
export function islandSide({ left, right, angle }) {
  if (left > 0 && !(right > 0)) return 'left';
  if (right > 0 && !(left > 0)) return 'right';
  if (!(Math.min(left, right) >= MIN)) return null;
  return angle === 90 ? 'left' : angle === -90 || angle === 270 ? 'right' : null;
}

/** Keeps data-island right while the page is open. `&island=left|right` in the address fixes it, for tests. */
export function followIsland(win = window) {
  const html = win.document.documentElement;
  const set = (side) => { if (side) html.dataset.island = side; else delete html.dataset.island; };
  const fixed = new URLSearchParams(win.location.search).get('island');
  if (fixed === 'left' || fixed === 'right') { set(fixed); return; }
  const probe = win.document.createElement('i');
  probe.style.cssText = 'position:fixed;visibility:hidden;pointer-events:none;padding:0 env(safe-area-inset-right) 0 env(safe-area-inset-left)';
  win.document.body.append(probe);
  const read = () => {
    const s = win.getComputedStyle(probe);
    set(islandSide({ left: parseFloat(s.paddingLeft) || 0, right: parseFloat(s.paddingRight) || 0, angle: win.orientation ?? win.screen.orientation?.angle }));
  };
  read();
  win.addEventListener('resize', read);
  win.addEventListener('orientationchange', read); // half a turn changes no size
}
