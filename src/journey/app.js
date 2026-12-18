// The player journey's boot (#267), in place of src/main.js when the switch in index.html is on (?journey=1, remembered).
// It puts up the layers (#journey), the store, the router and the hangar behind it, and opens the first screen. The battle
// (src/main.js) loads when it is first asked for, through host.js.
//
// In the address, for tests: &screen=J03a a made-up state (debug/states.js), without a server; &insets=T,R,B,L the unsafe edges in px;
// &reduced=1 no movement; &stage=placeholder the still hangar; &debug or &screen also give window.tankyJourney.

import { createStore, followLink } from './store.js';
import { followRules } from './rules.js';
import { createLink } from './link.js';
import { createTrip } from './trip.js';
import { createActions } from './actions.js';
import { createRouter } from './router.js';
import { createView } from './view.js';
import { createHost } from './host.js';
import { SCREENS } from './screens/index.js';
import { createResultFlow } from './screens/result/flow.js';
import { turntableUnit, arrival, TURNTABLE_KEY } from './screens/hangar/model.js';
import { pickStage } from './stage/index.js';
import { applyMadeStage } from './stage/made.js';
import { PIXEL_RATIO_CAP } from '../render/quality.js';
import { h, strip, createToast } from './ui/index.js';
import * as ui from './ui/index.js';
import { createLoadingScreen } from '../ui/loading_screen.js';
import { createOpening } from './screens/loading/loading.js';
import { ASK_MB } from './screens/loading/model.js';
import { opening as decide } from './screens/start/model.js';
import { createAudio } from '../audio/engine.js';
import { pageQuality } from '../render/preset_choice.js';
import { getSetting, onSettingChange } from '../ui/settings.js';
import { createAndroidGuide } from '../ui/android_guide.js';
import { progress } from '../level/loading.js';
import { isKind } from '../sim/kinds.js';
import { defaultStorage } from '../net/client.js';
import { onOutdated } from '../net/outdated.js';
import { gameSocketUrl, isApp, isIOSApp } from '../platform/app.js';
import { appReload, startLiveUpdates } from '../platform/live_update.js';
import { showUpdateNotice } from '../platform/update_notice.js';
import { shouldShowAndroidGuide, isAndroidBrowser, rememberBrowserChoice } from '../platform/android_guide.js';

const params = new URLSearchParams(location.search);
const html = document.documentElement;
const storage = defaultStorage();
const ERRORS = {
  offline: 'No connection. Nothing changed.', timeout: 'The server did not answer. Try again.', maintenance: 'Back in a moment. We are working on the game.',
  rate: 'Too many tries. Wait a minute.', server: 'Something went wrong on the server. Try again in a minute.',
};
const FAILED = { route: 'Not ready yet.', files: 'This screen could not be loaded. Try again.', screen: 'This screen has a fault and cannot open.' }; // router.js onError
const BACK = { full: 'Another battle is on. Try again in a few minutes.', silent: 'The battle did not start. Try again.', lost: 'The connection to the battle was lost. Your battle is still running.' }; // trip.js
const OPENING_WAIT_MS = 2500; // the app's check for a new version may hold the opening this long (J00b instead of J00a)
const UPDATE_TRIES = 3; // a download that fails this often lets the player go on with the version there is: J00c is never a dead end
const AFTER_RESULT_MS = 3000; // provisional, see fight()

html.dataset.scene = 'hangar';
document.addEventListener('gesturestart', (e) => e.preventDefault()); // no Safari page zoom
params.get('insets')?.split(',').map(Number).forEach((px, i) => { if (Number.isFinite(px) && i < 4) html.style.setProperty(`--safe-${'trbl'[i]}`, `${px}px`); });

let root0 = null; // #journey
let host = null, loading = null; // made for the first battle
let fighting = false;
let sound = null; // the one AudioContext: the first tap unlocks it (so the drive-in after J02b is heard); the battle gets the same one
const audio = () => (sound ??= createAudio({ phone: pageQuality(params).phone, settings: { getSetting, onSettingChange } }));
function unlockOnFirstTap() {
  const types = ['pointerup', 'touchend', 'click'];
  const once = () => { audio().unlock(); for (const t of types) removeEventListener(t, once, true); };
  for (const t of types) addEventListener(t, once, { capture: true, passive: true });
}
let held = false; // a server bundle that is broken, or on another protocol: no battle
let link = null;
let after = null, leaving = 0; // #281: the result and the rewards (screens/result/flow.js); the battle's 3 s after its end
const leaveBattle = () => { clearTimeout(leaving); if (host?.battle && !host.parked) host.battle.play.leave(); };

// The app (platform/live_update.js). A bundle that never says it works is rolled back by the plugin, so that is said only once the first
// screen shows (`shown`), never by a page that fails before it. With or without a connection, so well inside the plugin's 30 s.
let shown;
const firstScreen = new Promise((done) => { shown = done; });
let decided; // the check for a new version has an answer (app only; the opening waits for it a moment, J00b)
const checked = new Promise((done) => { decided = done; });
let updateFailed = 0, began = false;
const update = { // J00b (#273): platform/live_update.js tells, screens/loading/loading.js shows
  askAbove: ASK_MB * 1e6, decided: () => decided(), confirm: (bytes) => opening.ask(bytes),
  begin: ({ total }) => { began = true; opening.update({ done: 0, total }); }, progress: (p) => opening.update(p),
  end(how) {
    if (how === 'declined') { opening.hide(); return; }
    if (how !== 'failed') return; // done: the app reloads, or on iOS the screen says to close and open the game
    if (++updateFailed >= UPDATE_TRIES) { opening.hide(); return; }
    opening.offline('offline'); // J00c: it tries the download again by itself
  },
};
const updates = {
  update,
  getLobbyState: () => (host?.parked ?? true ? 'idle' : 'playing'),
  notice: (text) => showUpdateNotice(document, text), holdPlay: () => { held = true; },
  closeSocket: () => { link?.close?.(); host?.battle?.play.closeSocket(); },
};
firstScreen.then(() => startLiveUpdates(updates)).catch((err) => console.warn('live update:', err));

let renewing = false;
/** The server came back from an update, or is on another protocol (`outdated`): new files, as in src/net/online_game.js. */
async function renew(outdated) {
  if (renewing) return; // the hangar's socket and the battle's both say it
  renewing = true;
  await firstScreen; // the check would call the bundle good
  if (isApp()) { await appReload({ ...updates, outdated }); renewing = false; return; }
  if (!outdated) { location.reload(); return; }
  let session = null;
  try { session = sessionStorage; } catch { /* private mode */ }
  onOutdated({ storage: session, nowMs: Date.now(), doc: document, reload: () => location.reload() });
}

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
const lastOnTurntable = () => { try { return localStorage.getItem(TURNTABLE_KEY); } catch { return null; } };
const calmNow = () => root0?.classList.contains('is-reduced') || !!matchMedia?.('(prefers-reduced-motion: reduce)').matches;
const here = (path) => new URL(path, import.meta.url).href;

const loadingEl = document.getElementById('loading');
/** #loading for the first battle (J07 takes its place, #279). */
function showLoading() {
  opening.reset();
  loadingEl.hidden = false;
  loadingEl.classList.remove('is-done');
  loading = createLoadingScreen(progress);
}

/** J00c after a failed download tries the download again. Whatever the retry ends in, it leads on: a new download shows J00b, anything else lets the player go on with this version. */
async function retryUpdate() {
  began = false;
  try { await startLiveUpdates(updates); } catch (err) { console.warn('live update:', err); }
  if (!began) { updateFailed = 0; opening.hide(); } // none, store, broken, ready() false, no network for the check: not a dead end
}
const opening = createOpening({ ios: isIOSApp(), retry: () => (updateFailed ? retryUpdate() : link?.retry?.()) }); // J00a to c on #loading
style(here('./screens/loading/loading.css')).catch(() => {});
await boot(); // what goes wrong here is told by the script in index.html, with [Try again]

async function boot() {
  await Promise.all(['./journey.css', './ui/ui.css', './stage/stage.css', './screens/loading/loading.css'].map((p) => style(here(p))));
  opening.step('files');
  const code = params.get('screen');
  const made = code ? (await import('./debug/states.js')).STATES[code] : null;
  if (code && !made) throw new Error(`no made-up state ${code} in debug/states.js`);
  if (made?.loading) { madeLoading(made.loading); return; } // J00a to c are #loading itself: no screen, no router
  const root = h('div', { id: 'journey', 'data-journey-ui': '', class: params.get('reduced') === '1' ? 'is-reduced' : null },
    h('div', { class: 'j-stage' }), h('div', { class: 'j-screens' }), h('div', { class: 'j-over' }), h('div', { class: 'j-notes' }));
  document.body.append(root);
  root0 = root;


  const store = made ? createStore({ initial: made.state }) : createStore({ storage });
  const notes = root.querySelector('.j-notes');
  const toast = createToast(notes);
  link = made ? (await import('./debug/fake_link.js')).createFakeLink(made.answers) : createLink({ url: gameSocketUrl(location), storage });
  if (!made) { // before anything else is waited for: the welcome must find its listeners
    followLink(store, link);
    followRules(store, link); // #277: the published rules in the hangar too
    link.on('restart', () => renew(false));
    link.on('outdated', () => renew(true));
  }
  const still = params.get('stage') === 'placeholder';
  if (!still && !host) { try { makeHost({ stage: null }); } catch (err) { console.warn('no renderer:', err); } } // the hangar draws with the battle's renderer (#272)
  const stage = await pickStage({
    root: root.querySelector('.j-stage'), pictureOf: (kind) => (isKind(kind) ? `assets/ui/units/${kind}.png` : null), still,
    renderer: host?.renderer, audio: host?.audio, reduced: params.get('reduced') === '1', // the system's setting the stage follows itself
    maxRatio: host ? PIXEL_RATIO_CAP[host.page.quality.resolution] ?? 2 : 2,
  });
  const actions = createActions({ store, link, onError: (error) => toast(ERRORS[error] ?? 'That did not work. Try again.') });
  opening.step('hangar');
  if (!made) {
    unlockOnFirstTap();
    store.on((s) => s.conn, (conn) => { if (conn === 'online') opening.step('server'); });
    if (store.get().conn === 'online') opening.step('server');
  }
  const router = createRouter({
    history, onPop: (fn) => addEventListener('popstate', (e) => fn(e.state)), view: createView({ root, store, stage }),
    async load(route) {
      if (!SCREENS[route]) throw new Error(`no screen ${route} yet`);
      const { default: module } = await SCREENS[route]();
      if (module.css) await style(module.css);
      return module;
    },
    context: { store, actions, stage, ui, toast, get sound() { return audio(); }, battle: (opts) => fight({ store, stage, toast, ...opts }), retry: () => link.retry?.() },
    onError(err, route, part) { console.warn(`screen ${route}:`, err); toast(FAILED[SCREENS[route] ? part : 'route']); },
  });
  router.onChange((top) => { root.dataset.route = top?.route ?? ''; });
  store.on((s) => s, (s) => router.refresh(s));
  addEventListener('keydown', (e) => { if (e.key === 'Escape' && html.dataset.scene === 'hangar' && router.stack.length > 1) router.back(); });

  const lost = strip();
  lost.set(store.get().conn);
  store.on((s) => s.conn, lost.set);
  notes.append(lost);
  if (code || params.has('debug')) window.tankyJourney = { store, router, stage, link, actions, get host() { return host ?? makeHost({ stage, store }); } };

  shown(); // the page has drawn: #loading shows J00a, or J00c below. The live update's ready() waits for no server
  const route = made?.route ?? await firstRoute(store); // J00a goes on, or J00c shows, until the server has said who this is
  if (!await router.start(route, made?.params)) throw new Error(`no first screen ${route}`);
  opening.step('screen');
  if (!made) after = createResultFlow({ store, router, actions, storage, inBattle: () => html.dataset.scene === 'battle', toHangar: leaveBattle });
  if (window.tankyJourney) window.tankyJourney.after = after; // ?debug
  const stageShown = made?.stage ? applyMadeStage(stage, made.stage) : null; // a picture of a made-up screen (#272)
  store.on((s) => s.conn === 'online' && !s.player, (gone) => { if (gone && !['start', 'name', 'first_look'].includes(router.current?.route)) router.replace('start'); }); // the server has no player for this device (after a reset of its store)
  if (made?.over) router.dialog(made.over.route, made.over.params);
  await Promise.all([...root.querySelectorAll('img')].map((i) => i.decode().catch(() => {})));
  if (stageShown) await stageShown; // it shows the units
  if (isApp() && !made) await Promise.race([checked, new Promise((done) => setTimeout(done, OPENING_WAIT_MS))]); // a new version: J00b, not the hangar for a moment
  if (!['update', 'ask'].includes(opening.mode)) opening.hide({ now: !!made }); // J00b stays until the app has reloaded
  html.dataset.state = 'ready'; // tools/screenshot.sh waits for a state
  guideForAndroid(made);
}

/**
 * The first screen (screens/start/model.js `opening`): the hangar for a player kept on the device, J01 for a device without one, a step of the
 * first start where it stopped. Until the server has said, J00a goes on; without a connection J00c shows, and the game goes on by itself when
 * the server is back (the link tries again; J00c counts the seconds and also asks it).
 */
function firstRoute(store) {
  return new Promise((resolve) => {
    const check = () => {
      const o = decide(store.get());
      if (o.route) { off(); resolve(o.route); } else if (o.wait !== 'loading') { opening.offline(o.wait); html.dataset.state ??= 'ready'; } // J00c is a settled view (tools/screenshot.sh waits for a state)
    };
    const off = store.on((s) => `${s.conn}|${s.player?.id ?? ''}|${s.player?.setup ?? ''}`, check);
    check();
  });
}

/** ?screen=J00a to J00c: #loading in the shape of the code, held still. */
function madeLoading(l) {
  if (l.mode === 'start') { for (const [name, value] of Object.entries(l.steps)) opening.step(name, value); opening.start(); }
  else if (l.mode === 'update') opening.update({ ios: l.ios ?? false, done: l.done, total: l.total });
  else if (l.mode === 'ask') opening.ask(l.bytes);
  else opening.offline(l.conn, { seconds: l.seconds, still: true });
  html.dataset.state = 'ready';
}

function makeHost({ stage, store }) {
  host = createHost({
    canvas: document.getElementById('view'), params, audio: audio(), // the one the first tap unlocked
    loading: { step: (t) => loading?.step(t), finish: () => loading?.finish(), fail: (m) => loading?.fail(m) ?? false, show: (t) => loading?.show(t) },
    // connect: link.connect  #269: the battle over the hangar's socket. Today's lobby only seats a connection of its own, so until then
    // the battle opens one (host.connect is not given: connectGame).
    onRestart: () => renew(false), onOutdated: () => renew(true),
    onResult: () => { after?.ended(); leaving = setTimeout(leaveBattle, AFTER_RESULT_MS); }, // J09 over the battle (#281)
    toHangar: () => host.trip?.hangar(), // J08j: the connection stayed away for 60 s, or the button
  });
  host.back = () => { host.park(); stage.resume(); stage.show(turntableUnit(store.get().player, lastOnTurntable()), { by: arrival.afterBattle(calmNow()) }); }; // the hangar again: the unit drives in (J03d)
  return host;
}

/** A battle against the computer and back. PROVISIONAL: trip.js; #279 makes J06 and J07 and #281 the result; host.js stays as it is. */
async function fight({ store, stage, toast }) {
  if (fighting || held) return;
  fighting = true;
  try {
    if (!host) makeHost({ stage, store });
    const first = !host.battle;
    if (first) showLoading();
    const battle = await host.start();
    stage.suspend();
    host.enter();
    const trip = createTrip({
      ask: () => host.asks.onPlayBot(), leave: () => battle.play.leave(),
      back(why) { host.back(); if (why) toast(BACK[why]); },
    });
    if (first) {
      battle.play.onLobbyChange(() => host.trip?.lobby(battle.play.lobbyState));
      store.on((s) => s.conn, (conn) => host.trip?.connection(conn === 'online')); // the hangar's socket goes down with the battle's
    }
    host.trip = trip;
    trip.lobby(battle.play.lobbyState);
  } catch (err) {
    console.error(err);
    loadingEl.hidden = true;
    toast('The battle could not be loaded. Try again.');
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
