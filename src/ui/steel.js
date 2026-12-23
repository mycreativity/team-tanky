// The steel look of the battle's questions (#280, J08i and J08j): a steel plate button and a dialog with four rivets, in the look of the
// player journey (assets/ui/journey, style: src/ui/battle_steel.css). The journey's own components are not used here: the battle goes live for
// everybody and loads nothing from src/journey. DOM only; the texts and rules live in the modules that call it.

function el(tag, className, text) {
  const e = document.createElement(tag);
  if (className) e.className = className;
  if (text !== undefined) e.textContent = text;
  return e;
}

/** A steel button. tone 'yellow' (the main action, and the safe one) | 'steel'. */
export function plate({ label, tone = 'steel', onTap = null }) {
  const b = el('button', `bs-plate bs-plate-${tone}`);
  b.type = 'button';
  const art = el('span', 'bs-plate-art');
  art.setAttribute('aria-hidden', 'true');
  art.append(el('i'));
  const face = el('span', 'bs-plate-face');
  face.append(el('span', 'bs-plate-label', label));
  b.append(art, face);
  if (onTap) b.addEventListener('click', onTap);
  return b;
}

let ids = 0;
/**
 * A question over the battle. `actions`: plates, the main one first. `body`: an element between the text and the plates.
 * A tap beside the box and Escape call `onClose` when there is one (the wrong tap is cheap: closing keeps the battle).
 * @returns {{element: HTMLElement, text: HTMLElement, close(): void}}
 */
export function dialog({ title, text = null, body = null, actions = [], onClose = null, root = document.body }) {
  const id = `bs-title-${++ids}`;
  const wrap = el('div', 'bs-dialog');
  wrap.setAttribute('role', 'dialog');
  wrap.setAttribute('aria-modal', 'true');
  wrap.setAttribute('aria-labelledby', id);
  const box = el('div', 'bs-box');
  for (let i = 0; i < 4; i++) { const r = el('i', 'bs-rivet'); r.setAttribute('aria-hidden', 'true'); box.append(r); }
  const h = el('h2', 'bs-title', title);
  h.id = id;
  const p = el('p', 'bs-text', text ?? '');
  p.hidden = !text;
  const bar = el('div', 'bs-actions');
  bar.append(...actions);
  bar.hidden = actions.length === 0;
  box.append(h, p);
  if (body) box.append(body);
  box.append(bar);
  wrap.append(box);
  let gone = false;
  const close = () => { if (gone) return; gone = true; document.removeEventListener('keydown', onKey); wrap.remove(); };
  function onKey(e) { if (e.key === 'Escape' && onClose) { e.preventDefault(); onClose(); } }
  if (onClose) {
    wrap.addEventListener('click', (e) => { if (e.target === wrap) onClose(); });
    document.addEventListener('keydown', onKey);
  }
  root.append(wrap);
  actions[0]?.focus({ preventScroll: true });
  return { element: wrap, text: p, close };
}

const IMAGES = ['plate-steel-s', 'plate-steel-m', 'plate-steel-l', 'plate-steel-bolts', 'plate-steel-face', 'plate-yellow-s', 'plate-yellow-l', 'plate-yellow-bolts', 'plate-yellow-face', 'part-frame', 'plate-gunmetal', 'part-strap'];
/** The journey's own pictures besides the plates: the hangar's hazard bay and lamp, the hall, and J09's pictures (warmSteel(JOURNEY_IMAGES)). */
export const JOURNEY_IMAGES = ['part-hazard', 'part-lamp', 'part-coin', 'part-backplate', 'part-weld', 'hangar', 'end-victory', 'end-defeat', 'match-wide'];
const kept = new Map(); // name -> Image, decoded and held: the browser keeps them in memory, so a plate still draws after the server has gone (#283)
/** Fetches the plates' pictures once (and `more`, names under assets/ui/journey/ without .webp), while there is a connection: a question over a
 *  lost connection has to draw without one (J08j). The battle page calls it when a battle runs, never at page start; the journey when its
 *  first screen is up (it shows plates anyway), with its own pictures and the figures of the player's rank and the next. */
export function warmSteel(more = []) {
  if (typeof Image === 'undefined') return;
  for (const n of [...IMAGES, ...more]) {
    if (kept.has(n)) continue;
    const i = new Image(); i.decoding = 'async'; i.src = new URL(`../../assets/ui/journey/${n}.webp`, import.meta.url).href; i.decode?.().catch(() => {}); kept.set(n, i);
  }
}
