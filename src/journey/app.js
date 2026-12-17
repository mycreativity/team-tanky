// The player journey's boot (#267), in place of src/main.js when the switch in index.html is on (?journey=1, remembered).
// It puts up the layers (#journey), the store, the router and the hangar behind it, and opens the first screen. The battle
// (src/main.js) loads when it is first asked for, through host.js.
//
// In the address, for tests: &screen=J03a a made-up state (debug/states.js), without a server; &insets=T,R,B,L the unsafe edges in px;
// &reduced=1 no movement; &stage=placeholder the still hangar; &debug or &screen also give window.tankyJourney.

import { createStore, followLink } from './store.js';
import { createActions } from './actions.js';
import { createRouter } from './router.js';
import { createView } from './view.js';
import { createHost } from './host.js';
import { SCREENS } from './screens/index.js';
import { pickStage } from './stage/index.js';
import { h, strip, createToast } from './ui/index.js';
import * as ui from './ui/index.js';
import { createLoadingScreen } from '../ui/loading_screen.js';
import { createAndroidGuide } from '../ui/android_guide.js';
import { progress } from '../level/loading.js';
import { isKind } from '../sim/kinds.js';
import { defaultStorage } from '../net/client.js';
import { isApp } from '../platform/app.js';
import { startLiveUpdates } from '../platform/live_update.js';
import { showUpdateNotice } from '../platform/update_notice.js';
import { shouldShowAndroidGuide, isAndroidBrowser, rememberBrowserChoice } from '../platform/android_guide.js';

const params = new URLSearchParams(location.search);
const html = document.documentElement;
const storage = defaultStorage();
const ERRORS = { offline: 'No connection. Nothing changed.', timeout: 'The server did not answer. Try again.', maintenance: 'Back in a moment. We are working on the game.' };
const AFTER_RESULT_MS = 3000; // provisional, see fight()

html.dataset.scene = 'hangar';
document.addEventListener('gesturestart', (e) => e.preventDefault()); // no Safari page zoom
params.get('insets')?.split(',').map(Number).forEach((px, i) => { if (Number.isFinite(px) && i < 4) html.style.setProperty(`--safe-${'trbl'[i]}`, `${px}px`); });

// The app: this bundle works as soon as its modules run. Said here and not after the first level, which may be minutes away: the
// plugin rolls a bundle back that stays silent (platform/live_update.js).
let host = null, loading = null; // made for the first battle
let fighting = false;
let held = false; // a broken server bundle: no battle
startLiveUpdates({
  getLobbyState: () => (host?.parked ?? true ? 'idle' : 'playing'),
  notice: (text) => showUpdateNotice(document, text), closeSocket: () => host?.battle?.play.closeSocket(), holdPlay: () => { held = true; },
}).catch((err) => console.warn('live update:', err));

const css = new Map(); // href -> Promise
function style(href) {
  if (!css.has(href)) css.set(href, new Promise((done, fail) => {
    const link = h('link', { rel: 'stylesheet', href });
    link.onload = done;
    link.onerror = () => { link.remove(); css.delete(href); fail(new Error(`no ${href}`)); };
    document.head.append(link);
  }));
  return css.get(href);
}
const here = (path) => new URL(path, import.meta.url).href;

const loadingEl = document.getElementById('loading');
/** #loading for the first battle (J07 takes its place, #279). */
function showLoading() {
  loadingEl.hidden = false;
  loadingEl.classList.remove('is-done');
  loading = createLoadingScreen(progress);
}

boot().catch((err) => {
  console.error(err);
  const line = document.getElementById('loading-line'), retry = document.getElementById('loading-retry');
  line.textContent = 'The game could not be loaded.';
  retry.hidden = false;
  retry.onclick = () => location.reload();
  html.dataset.state = 'error'; // tools/screenshot.sh waits for a state
});

async function boot() {
  await Promise.all(['./journey.css', './ui/ui.css', './stage/stage.css'].map((p) => style(here(p))));
  const root = h('div', { id: 'journey', 'data-journey-ui': '', class: params.get('reduced') === '1' ? 'is-reduced' : null },
    h('div', { class: 'j-stage' }), h('div', { class: 'j-screens' }), h('div', { class: 'j-over' }), h('div', { class: 'j-notes' }));
  document.body.append(root);

  const code = params.get('screen');
  const made = code ? (await import('./debug/states.js')).STATES[code] : null;
  if (code && !made) throw new Error(`no made-up state ${code} in debug/states.js`);

  const store = made ? createStore({ initial: made.state }) : createStore({ storage });
  const link = await createLink(made);
  const notes = root.querySelector('.j-notes');
  const toast = createToast(notes);
  const stage = await pickStage({ root: root.querySelector('.j-stage'), pictureOf: (kind) => (isKind(kind) ? `assets/ui/units/${kind}.png` : null), still: params.get('stage') === 'placeholder' });
  const actions = createActions({ store, link, onError: (error) => toast(ERRORS[error] ?? 'That did not work. Try again.') });
  const router = createRouter({
    history, onPop: (fn) => addEventListener('popstate', (e) => fn(e.state)), view: createView({ root, store, stage }),
    async load(route) {
      if (!SCREENS[route]) throw new Error(`no screen ${route} yet`);
      const { default: module } = await SCREENS[route]();
      if (module.css) await style(module.css);
      return module;
    },
    context: { store, actions, stage, ui, battle: () => fight({ stage, toast }) },
    onError(err, route) { console.warn(`screen ${route}:`, err); toast(SCREENS[route] ? ERRORS.offline : 'Not ready yet.'); },
  });
  router.onChange((top) => { root.dataset.route = top?.route ?? ''; });
  store.on((s) => s, (s) => router.refresh(s));
  addEventListener('keydown', (e) => { if (e.key === 'Escape' && html.dataset.scene === 'hangar' && router.stack.length > 1) router.back(); });

  const lost = strip();
  lost.set(store.get().conn);
  store.on((s) => s.conn, lost.set);
  notes.append(lost);
  if (!made) followLink(store, link);
  if (code || params.has('debug')) window.tankyJourney = { store, router, stage, link, actions, get host() { return host ?? makeHost({ stage }); } };

  stage.show(store.get().player?.loadout.find(Boolean) ?? 'light', { by: 'stand' });
  const route = made?.route ?? 'hangar';
  if (!await router.start(route, made?.params)) throw new Error(`no first screen ${route}`);
  if (made?.over) router.dialog(made.over.route, made.over.params);
  await Promise.all([...root.querySelectorAll('img')].map((i) => i.decode().catch(() => {})));
  loadingEl.hidden = true;
  html.dataset.state = 'ready'; // tools/screenshot.sh waits for a state
  guideForAndroid(made);
}

/**
 * Where the player comes from. PROVISIONAL: link.js is made in #268; then this is `made ? fake : createLink({url, storage})`, and the host gets
 * its `connect`. Until then the page runs on a made-up new player and the battle uses its own socket.
 */
async function createLink(made) {
  const { createFakeLink } = await import('./debug/fake_link.js');
  const link = createFakeLink();
  if (!made) {
    const { ROOKIE, CATALOG } = await import('./debug/states.js');
    setTimeout(() => link.say('welcome', { state: 'hub', player: ROOKIE, catalog: CATALOG, battle: null, results: [] }));
  }
  return link;
}

function makeHost({ stage }) {
  host = createHost({
    canvas: document.getElementById('view'), params,
    loading: { step: (t) => loading?.step(t), finish: () => loading?.finish(), fail: (m) => loading?.fail(m) ?? false, show: (t) => loading?.show(t) },
    onResult: () => setTimeout(() => host.battle.play.leave(), AFTER_RESULT_MS),
  });
  host.back = () => { host.park(); stage.resume(); };
  return host;
}

/** A battle against the computer and back. PROVISIONAL: #279 makes J06 and J07 and #281 the result; host.js stays as it is. */
async function fight({ stage, toast }) {
  if (fighting || held) return;
  fighting = true;
  try {
    if (!host) makeHost({ stage });
    const first = !host.battle;
    if (first) showLoading();
    const battle = await host.start();
    stage.suspend();
    host.enter();
    let phase = 'arriving'; // then 'asked', 'on', 'over'
    const follow = () => {
      const state = battle.play.lobbyState;
      if (phase === 'arriving' && state === 'idle') { phase = 'asked'; host.asks.onPlayBot(); } // the phase first: asking calls this again
      else if (phase !== 'over' && state === 'playing') phase = 'on';
      else if (phase === 'on' && state === 'idle') { phase = 'over'; host.back(); }
    };
    if (first) battle.play.onLobbyChange(() => host.follow?.());
    host.follow = follow;
    follow();
  } catch (err) {
    console.error(err);
    loadingEl.hidden = true;
    toast(ERRORS.offline);
  } finally {
    fighting = false;
  }
}

/** Android browsers: the install guide (#119), as in src/main.js. */
function guideForAndroid(made) {
  if (made || isApp() || !isAndroidBrowser(navigator.userAgent)) return;
  const guide = createAndroidGuide({ onBrowser: () => rememberBrowserChoice(storage ?? undefined) });
  if (shouldShowAndroidGuide({ userAgent: navigator.userAgent, isApp: false, storage: storage ?? undefined })) guide.open();
}
