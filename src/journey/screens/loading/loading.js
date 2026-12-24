// J00a, J00b and J00c (#273), J00d and J00e (#480): the page's own #loading (index.html: it shows before any script has run, and the battle's first load uses it
// too) in the shapes of the design. The words and numbers: model.js. The old file src/ui/loading_screen.js keeps the battle's
// load; this one only changes what #loading says, and gives it back (`reset`) before that load.
//
//   const opening = createOpening({retry})
//   opening.step(name)         J00a: a step of the start is done ('files' | 'hangar' | 'server' | 'screen'); the bar follows
//   opening.update(view)       J00b: the download {done, total, restart}
//   opening.ask(bytes)         J00b: the question before a big download; Promise of true (download) or false
//   opening.offline(conn)      J00c: 'offline' | 'maintenance'; tries again every RETRY_S seconds by itself, and at a tap
//   opening.wall(mode, view)   J00d 'closed': asks again every RETRY_S seconds, and at a tap. J00e and J00f 'old': a tap updates (`renew`)
//   opening.shown              whether it is on the screen
//   opening.hide()             the screen goes (it fades), opening.reset() gives #loading back to the battle's load
//   opening.mode               'start' | 'update' | 'ask' | 'offline' | 'closed' | 'old'

import { h, plate } from '../../ui/index.js';
import { RETRY_S, LINE, startFraction, updateView, askView, offlineView, percent } from './model.js';

const FADE_MS = 450; // the fade of #loading in style.css

export function createOpening({ doc = document, retry = () => {}, renew = () => {}, timers = { set: (fn, ms) => setInterval(fn, ms), clear: (id) => clearInterval(id) } } = {}) {
  const root = doc.getElementById('loading');
  if (!root) return { step() {}, update() {}, ask: async () => true, offline() {}, wall() {}, hide() {}, reset() {}, mode: 'start', shown: false };
  root.setAttribute('data-journey-ui', '');
  const $ = (id) => doc.getElementById(id);
  const fill = $('loading-fill'), line = $('loading-line');
  const head = h('h2', { id: 'loading-head' });
  const number = h('p', { id: 'loading-percent' });
  const foot = h('p', { id: 'loading-foot' });
  const again = plate({ label: 'Try again', tone: 'yellow', onTap: () => { if (mode === 'old') { renew(); return; } if (mode === 'offline') clock(); retry(); } });
  again.id = 'loading-again';
  const yes = plate({ label: 'Download', tone: 'yellow' }), no = plate({ label: 'Not now', tone: 'steel' });
  const question = h('div', { id: 'loading-ask' }, yes, no);
  // #303: key art behind the update and ask screens (loading.css shows it, crossfades it); the first picture is the one that stays when motion is reduced
  const art = h('div', { id: 'loading-art', 'aria-hidden': 'true' }, ...['forged.jpg', 'scorpion.webp', 'ridge.webp', 'convoy.webp'].map((f) => h('img', { src: `assets/ui/keyart/${f}`, alt: '', decoding: 'async' })));
  if (new URLSearchParams(doc.defaultView?.location?.search).get('reduced') === '1') root.classList.add('is-calm'); // the game's own reduced setting (app.js: &reduced=1)
  root.append(art, head, number, foot, again, question);

  const done = {};
  let mode = 'start', ticking = null, left = RETRY_S, answer = null;
  const label = (plateEl, text) => { plateEl.querySelector('.plate-label').textContent = text; };
  const set = (m) => { mode = root.dataset.mode = m; root.hidden = false; root.classList.remove('is-done', 'is-error', 'is-moving'); };
  const bar = (fraction) => { fill.style.transform = `scaleX(${fraction})`; root.setAttribute('aria-valuenow', String(percent(fraction))); number.textContent = `${percent(fraction)}%`; };
  const stop = () => { if (ticking !== null) { timers.clear(ticking); ticking = null; } };

  /** J00c's countdown: every second one less; at zero it tries again and starts over. */
  function clock() {
    left = RETRY_S;
    show();
    stop();
    ticking = timers.set(() => {
      left -= 1;
      if (left <= 0) { left = RETRY_S; retry(); }
      show();
    }, 1000);
  }
  const lastConn = { v: 'offline' };
  function show() { const v = offlineView({ conn: lastConn.v, seconds: left }); head.textContent = v.head; line.textContent = v.line; foot.textContent = v.foot; }

  yes.addEventListener('click', () => answer?.(true));
  no.addEventListener('click', () => answer?.(false));

  const api = {
    get mode() { return mode; },
    get shown() { return !root.hidden && !root.classList.contains('is-done'); },
    step(name, value = 1) {
      if (mode !== 'start') return;
      done[name] = value;
      bar(startFraction(done));
    },
    start() { stop(); set('start'); head.textContent = ''; line.textContent = LINE; bar(startFraction(done)); },
    update(state) {
      stop();
      const v = updateView(state);
      if (mode !== 'update') set('update');
      head.textContent = v.head; line.textContent = v.line; foot.textContent = v.foot; bar(v.fraction);
    },
    ask(bytes) {
      stop();
      const v = askView(bytes);
      set('ask');
      head.textContent = v.head; line.textContent = v.line; label(yes, v.yes); label(no, v.no);
      return new Promise((resolve) => { answer = (ok) => { answer = null; resolve(ok); }; });
    },
    /** `still` and `seconds`: no countdown, for the made-up state. */
    offline(conn = 'offline', { seconds = null, still = false } = {}) {
      lastConn.v = conn;
      label(again, 'Try again');
      if (still) { stop(); set('offline'); left = seconds ?? RETRY_S; show(); return; }
      if (mode === 'offline') { show(); return; }
      set('offline');
      clock();
    },
    wall(m, v) {
      head.textContent = v.head; line.textContent = v.line; foot.textContent = v.foot; label(again, v.button);
      if (mode === m && api.shown) return; // only its words
      stop();
      set(m);
      if (m === 'closed') ticking = timers.set(retry, RETRY_S * 1000);
    },
    hide({ now = false } = {}) {
      stop();
      if (root.hidden) return;
      if (now) { root.hidden = true; return; } // a made-up state: a picture is taken at once
      root.classList.add('is-done');
      setTimeout(() => { if (root.classList.contains('is-done')) root.hidden = true; }, FADE_MS);
    },
    /** The battle's first load (src/ui/loading_screen.js) wants #loading as it was in index.html. */
    reset() {
      stop();
      delete root.dataset.mode; mode = 'start';
      head.textContent = ''; foot.textContent = '';
      line.textContent = LINE;
    },
  };
  api.start();
  return api;
}
