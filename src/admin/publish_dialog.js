// The question before a publish (#462, A08d and A09b), and the drawer with the versions there were. Shared by Rules and Progress.
import { button, chip, esc, icon, nothing, plural, when } from './kit.js';

/** Opens a dialog in `root` with the HTML of `body`; returns it. Escape and [data-close] close it. */
export function dialog(root, body, { label = '' } = {}) {
  const el = root.appendChild(document.createElement('dialog'));
  el.setAttribute('aria-label', label);
  el.innerHTML = body;
  el.addEventListener('close', () => el.remove());
  el.addEventListener('click', (e) => { if (e.target.closest('[data-close]')) el.close(); });
  el.showModal();
  return el;
}

/**
 * Asks why, and publishes. `changes` [{pic, title, sub, from, to, by}]; `gift` {title, text, word} for a change that cannot be taken back: the word must be typed.
 * `publish(note)` returns null when it is done, or what went wrong. `test()`: a match with these values first.
 */
export function askPublish(root, { title, sub, changes, extra = '', gift = null, test = null, publish }) {
  const el = dialog(root, `<form method="dialog"><div>${gift ? `<div style="display:flex;gap:18px;align-items:center"><span class="mark bad" style="margin:0">${icon('alerts', 28)}</span><div><h1>${esc(gift.title)}</h1><p class="soft">${esc(gift.text)}</p></div></div>` : `<h1>${esc(title)}</h1><p class="soft">${esc(sub)}</p>`}</div>
    <ul class="diffs">${changes.map((c) => `<li>${c.pic ?? '<span></span>'}<span><b>${esc(c.title)}</b><small>${esc(c.sub)}</small></span><span class="soft">${esc(c.from)}</span>${icon('right', 16)}<span class="to">${esc(c.to)}</span><span class="d">${esc(c.by ?? '')}</span></li>`).join('')}</ul>${extra}
    <label><span><b>Why?</b> You read this back in the history</span><textarea name="note" maxlength="200" required></textarea></label>
    ${gift ? `<label>Type ${esc(gift.word)} to go on<span class="field"><input name="word" autocomplete="off" class="mono"></span></label>` : ''}<p class="err" role="alert"></p>
    <div class="acts">${test ? button('Test first', { id: 'dtest', ic: 'battles' }) : ''}<span class="left"></span>${button('Back', { kind: 'quiet', attrs: 'data-close' })}<button class="btn go" type="submit">${gift ? 'Give and publish' : 'Publish now'}</button></div></form>`, { label: gift?.title ?? title });
  const form = el.querySelector('form'), go = form.querySelector('[type=submit]'), err = el.querySelector('.err');
  let busy = false;
  const ready = () => { go.disabled = busy || !form.elements.note.value.trim() || (gift && form.elements.word.value.trim().toUpperCase() !== gift.word); };
  form.oninput = ready; ready();
  form.elements.note.focus();
  if (test) el.querySelector('#dtest').onclick = test;
  form.onsubmit = async (e) => {
    e.preventDefault();
    if (go.disabled) return;
    busy = go.disabled = true; err.textContent = '';
    const wrong = await publish(form.elements.note.value.trim());
    busy = false;
    if (wrong) { err.textContent = wrong; ready(); } else el.close();
  };
}

/** The versions there were: `lines(v)` the changes of one in words, `load(v)` puts it in the form. */
export function showHistory(root, { history, current, lines, load }) {
  const el = dialog(root, `<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:16px"><h1>History</h1>${button('Close', { attrs: 'data-close' })}</div>
    ${history.length ? `<ul class="versions">${[...history, { id: 0, note: 'the defaults of the game', diff: {} }].map((v) => { const list = lines(v); return `<li class="${v.id === current ? 'live' : ''}"><b>${v.id ? `Version ${v.id}: ` : 'Without any change: '}${esc(v.note || 'no reason given')}</b> ${v.id === (current ?? 0) ? chip('Live', 'good', true) : ''}${v.id ? `<p>${esc(when(v.time, { time: true }))}, ${list.length ? plural(list.length, 'value') : 'the defaults'}</p>` : ''}
      ${list.length ? `<details><summary class="link">What it changed from the defaults</summary><pre>${esc(list.join('\n'))}</pre></details>` : ''}<div class="acts">${button('Put in the form', { attrs: `data-load="${v.id}"` })}</div></li>`; }).join('')}</ul>
      <p class="soft" style="margin-top:14px">To go back: put a version in the form, look at it, and publish it.</p>` : nothing('Nothing published yet', 'The game uses the defaults.')}`, { label: 'History' });
  for (const b of el.querySelectorAll('[data-load]')) b.onclick = () => { load(history.find((v) => String(v.id) === b.dataset.load) ?? { id: 0, diff: {} }); el.close(); };
}
export const byShare = (from, to) => { if (!from) return ''; const p = Math.round(100 * (to - from) / from); return `${p > 0 ? '+' : ''}${p}%`; };
/** The bar under a page with changes. */
export const changeBar = ({ n, text, bad = '', right }) => `<div class="pub"${n ? '' : ' hidden'}><span class="n">${n}</span><div class="t"><b>${plural(n, 'value')} changed, only in this browser</b><p class="${bad ? 'bad' : ''}">${esc(bad || text)}</p></div>${right}</div>`;

/** Asks why, and does it. `body` HTML of more fields; `word`: must be typed; `run(reason, form)` returns null when it is done, or what went wrong. */
export function askWhy(root, { title, text, body = '', go = 'Do it', danger = false, word = '', run }) {
  const el = dialog(root, `<form method="dialog"><div><h1>${esc(title)}</h1><p class="soft">${esc(text)}</p></div>${body}
    <label><span><b>Why?</b> You read this back in the change log</span><textarea name="reason" maxlength="200" required></textarea></label>
    ${word ? `<label>Type ${esc(word)} to go on<span class="field"><input name="word" autocomplete="off" class="mono"></span></label>` : ''}<p class="err" role="alert"></p>
    <div class="acts"><span class="left"></span>${button('Back', { kind: 'quiet', attrs: 'data-close' })}<button class="btn ${danger ? 'danger' : 'go'}" type="submit">${esc(go)}</button></div></form>`, { label: title });
  const form = el.querySelector('form'), b = form.querySelector('[type=submit]'), err = el.querySelector('.err');
  let busy = false;
  const ready = () => { b.disabled = busy || !form.elements.reason.value.trim() || (!!word && form.elements.word.value.trim().toUpperCase() !== word.toUpperCase()); };
  form.oninput = ready; ready();
  (form.querySelector('input, select') ?? form.elements.reason).focus();
  form.onsubmit = async (e) => {
    e.preventDefault();
    if (b.disabled) return;
    busy = b.disabled = true; err.textContent = '';
    const wrong = await run(form.elements.reason.value.trim(), form);
    busy = false;
    if (wrong) { err.textContent = wrong; ready(); } else el.close();
  };
  return el;
}

/** Brings the parts of `el` that match `selector` up to `html`, one by one; everything else, such as a field or what is being clicked, stays. */
export function redo(el, html, selector) {
  const t = document.createElement('template'); t.innerHTML = html;
  const now = [...el.querySelectorAll(selector)], next = [...t.content.querySelectorAll(selector)];
  if (now.length !== next.length) { el.innerHTML = html; return; }
  now.forEach((a, i) => { const b = next[i]; if (a.className !== b.className) a.className = b.className; if (a.innerHTML !== b.innerHTML) a.innerHTML = b.innerHTML; });
}
