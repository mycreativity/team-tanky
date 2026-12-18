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

/**
 * The unit page (#277): every unit's words fit the panel, both tabs, walking with the next button through all of them; the main button's
 * words, every 'Opens at <rank>' among them, and the names of the neighbours fit too. Run on ?screen=J04e (and with &insets for S3).
 * Returns {units, checked, wrong}.
 */
export async function measureUnitFit() {
  const { RANKS } = await import('../data/ranks.js');
  const { unitTable } = await import('../screens/loadout/model.js'); // every kind of the game with a level (src/sim/kinds.js): future ones too
  await document.fonts.ready;
  const page = document.querySelector('.unit:not([hidden])');
  const wrong = [];
  const frame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  const panel = page.querySelector('.un-panel'), body = page.querySelector('.un-body');
  const cut = (el) => el && (el.scrollWidth > el.clientWidth + 0.5 || el.scrollHeight > el.clientHeight + 0.5);
  const wide = (el) => el && el.scrollWidth > el.clientWidth + 0.5; // a one-line name: only its width (line-height 1 lets letters stick out a little)
  const inside = (el, box) => { const a = el.getBoundingClientRect(), b = box.getBoundingClientRect(); return a.bottom <= b.bottom + 0.5 && a.right <= b.right + 0.5 && a.left >= b.left - 0.5; };
  const total = Number(page.querySelector('.un-count').textContent.split(' of ')[1]);
  let checked = 0;
  const seen = new Set();
  for (let i = 0; i < total; i++) {
    const name = page.querySelector('.un-name').textContent;
    seen.add(name);
    for (const tab of ['numbers', 'field']) {
      page.querySelector(`.un-tabs [data-id="${tab}"]`).click();
      await frame();
      checked++;
      if (cut(body)) wrong.push(`${name} ${tab}: the words run out of the panel (${body.scrollHeight} > ${body.clientHeight} px)`);
      for (const el of body.querySelectorAll('p, li, .un-row, h2')) if (!inside(el, body)) wrong.push(`${name} ${tab}: "${el.textContent.slice(0, 30)}" outside the panel`);
      for (const el of body.querySelectorAll('.un-building, .un-value')) if (cut(el)) wrong.push(`${name} ${tab}: "${el.textContent}" is cut`);
      if (wide(page.querySelector('.un-name')) || !inside(page.querySelector('.un-head'), panel)) wrong.push(`${name}: the name does not fit`);
    }
    const label = page.querySelector('.un-main .plate-label');
    if (label && label.getBoundingClientRect().right > page.querySelector('.un-main').getBoundingClientRect().right - 8) wrong.push(`${name}: the button's words do not fit`);
    for (const n of page.querySelectorAll('.un-near')) if (wide(n)) wrong.push(`${name}: the neighbour ${n.textContent} is cut`);
    page.querySelector('.un-step-next button').click();
    await frame();
  }
  // every rank name on the locked plate
  const plate = page.querySelector('.un-main');
  const keep = plate.innerHTML;
  for (const r of RANKS) {
    const label = `Opens at ${r.name}`;
    plate.innerHTML = `<div class="plate plate-steel plate-l un-plate is-locked${label.length > 18 ? ' is-long' : ''}"><span class="plate-art"><i></i></span><span class="plate-face"><span class="j-icon" style="width:22px"></span><span class="plate-words"><span class="plate-label">${label}</span></span></span></div>`;
    await frame();
    const words = plate.querySelector('.plate-label');
    if (words.getBoundingClientRect().right > plate.getBoundingClientRect().right - 8) wrong.push(`"${label}" does not fit the button`);
  }
  plate.innerHTML = keep;
  for (const u of unitTable()) if (!seen.has(u.name)) wrong.push(`${u.name} (${u.kind}): no page was measured`); // #283: every unit kind, not only the design's
  return { units: total, checked, wrong };
}
