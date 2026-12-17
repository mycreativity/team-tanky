// Measures what can be tapped (#267): every button at least 44 x 44 px, inside the safe edges, and not under something else.
// Used by tools/journey_check.mjs on ?kit=journey and on every made-up screen.

const MIN = 44;

/** [what is wrong] for the buttons in `root`. `box`: the element that fills the screen (its --safe-* are the edges). */
export function measureTouch(root, box = root) {
  const wrong = [];
  const probe = document.createElement('i'); // resolves env() and max() to px
  box.append(probe);
  const edge = (side) => { probe.style.cssText = `position:absolute;width:var(--safe-${side})`; return parseFloat(getComputedStyle(probe).width) || 0; };
  const safe = { t: edge('t'), r: edge('r'), b: edge('b'), l: edge('l') };
  probe.remove();
  let count = 0;
  for (const b of root.querySelectorAll('button, a[href], [role="button"], input')) {
    if (!b.getClientRects().length || getComputedStyle(b).visibility === 'hidden' || b.closest('[inert]')) continue;
    count++;
    b.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
    const frame = box.getBoundingClientRect(), r = b.getBoundingClientRect(), name = `${b.getAttribute('aria-label') || b.textContent.trim() || b.className} (${Math.round(r.width)} x ${Math.round(r.height)})`;
    if (r.width < MIN - 0.01 || r.height < MIN - 0.01) wrong.push(`too small: ${name}`);
    if (box !== document.body && (r.left < frame.left + safe.l - 0.5 || r.right > frame.right - safe.r + 0.5 || r.top < frame.top + safe.t - 0.5 || r.bottom > frame.bottom - safe.b + 0.5)) wrong.push(`in the unsafe edge: ${name}`);
    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    if (hit && !b.contains(hit)) wrong.push(`under ${hit.className || hit.id || hit.tagName}: ${name}`); // its middle belongs to something else
  }
  return { count, safe, wrong };
}

/** ?kit=journey: every component, and the stages with their own edges. */
export function measureKit() {
  const kit = document.getElementById('journey-kit');
  const all = measureTouch(kit, document.body);
  const stages = [...kit.querySelectorAll('.jk-stage')].map((s) => ({ part: s.dataset.part, size: `${s.clientWidth} x ${s.clientHeight}`, ...measureTouch(s) }));
  const parts = [...kit.querySelectorAll('[data-part]')].map((p) => p.dataset.part);
  return { parts: parts.length, count: all.count, wrong: [...all.wrong, ...stages.flatMap((s) => s.wrong.map((w) => `${s.part}: ${w}`))], stages: stages.map((s) => `${s.part} ${s.size} edges ${Object.values(s.safe)}: ${s.count} buttons`) };
}
