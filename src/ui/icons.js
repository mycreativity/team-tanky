// The interface's icons, in one place (wiki Art-Brand "Icons": 2 px strokes with round ends, drawn in
// currentColor, so a tile or a line gives them its colour). Each is inline SVG on a 24 x 24 grid; no
// emoji and no text glyph stands in for an icon anywhere. icon(name, size) returns the markup;
// ?kit shows them all (src/ui/kit.js).

const PATHS = {
  menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
  close: '<path d="M6 6l12 12M18 6L6 18"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  fullscreen: '<path d="M4 9V5a1 1 0 0 1 1-1h4M15 4h4a1 1 0 0 1 1 1v4M20 15v4a1 1 0 0 1-1 1h-4M9 20H5a1 1 0 0 1-1-1v-4"/>',
  sound: '<path d="M4 10v4h3l5 4V6L7 10zM15.5 9.5a3.5 3.5 0 0 1 0 5M18 7a7 7 0 0 1 0 10"/>',
  clock: '<circle cx="12" cy="13.5" r="7.5"/><path d="M12 13.5V9.5M9.5 3h5M12 3v3M18.2 6.6l1.3-1.3"/>',
  // a light tank from the side: a low hull, a small turret, a short gun
  tankLight: '<rect x="3" y="14" width="18" height="5.5" rx="2.75"/><path d="M6 14l1.6-3.2a1 1 0 0 1 .9-.6h5a1 1 0 0 1 .9.6L16 14M14.6 11.6l5.4-1.4"/>',
  // a heavy tank: a taller hull and turret, a long gun
  tankHeavy: '<rect x="2" y="14" width="20" height="6.5" rx="3.25"/><path d="M4.5 14l1.3-3a1 1 0 0 1 .9-.6h8.6a1 1 0 0 1 .9.6l1.3 3M8 10.4V7.6a1 1 0 0 1 1-1h4.4a1 1 0 0 1 1 1v2.8M14.4 8.2l7.6-1.2"/>',
  // the plateau: a flat-topped rise with a flag
  plateau: '<path d="M2 20h20M4.5 20l3-7h9l3 7M12 13V4.5M12 4.5l5.5 2-5.5 2.4"/>',
  alert: '<path d="M12 4.2L21 19.5H3z"/><path d="M12 10v4.4M12 17.1v.1"/>',
  lock: '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
  // the rotate-your-phone picture: a phone on its long side with a turning arrow
  rotate: '<rect x="3" y="12" width="14" height="8" rx="2"/><path d="M12 4a8 8 0 0 1 8 8M20 12l-2.6-2.2M20 12l2.2-2.6"/>',
};

export const ICON_NAMES = Object.keys(PATHS);

/**
 * The inline SVG of icon `name` at `size` CSS px (class "icon icon-<name>"; aria-hidden: the button or line
 * beside it carries the words). An unknown name gives ''.
 */
export function icon(name, size = 24) {
  const body = PATHS[name];
  if (!body) return '';
  return `<svg class="icon icon-${name}" viewBox="0 0 24 24" width="${size}" height="${size}" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;
}
