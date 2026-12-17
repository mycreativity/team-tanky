// The player journey's boot (#267), in place of src/main.js when the switch in index.html is on (?journey=1, remembered).
// It puts up the layers (#journey), the store, the router and the hangar behind it, and opens the first screen. The battle
// (src/main.js) loads when it is first asked for, through host.js.
//
// In the address, for tests: &screen=J03a a made-up state (debug/states.js), without a server; &insets=T,R,B,L the unsafe edges in px;
// &reduced=1 no movement; &stage=placeholder the still hangar; &debug or &screen also give window.tankyJourney.

import { createStore, followLink } from './store.js';
import { createLink } from './link.js';
import { createTrip } from './trip.js';
import { createActions } from './actions.js';
import { createRouter } from './router.js';
import { createView } from './view.js';
import { createHost } from './host.js';
import { SCREENS } from './screens/index.js';
import { pickStage } from './stage/index.js';
import { hangarUnits, readLast, applyMadeStage } from './stage/parking.js';
import { PIXEL_RATIO_CAP } from '../render/quality.js';
import { h, strip, createToast } from './ui/index.js';
import * as ui from './ui/index.js';
import { createLoadingScreen } from '../ui/loading_screen.js';
import { createAndroidGuide } from '../ui/android_guide.js';
import { progress } from '../level/loading.js';
import { isKind } from '../sim/kinds.js';
import { defaultStorage } from '../net/client.js';
import { onOutdated } from '../net/outdated.js';
import { gameSocketUrl, isApp } from '../platform/app.js';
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
const BACK = { full: 'Another battle is on. Try again in a few minutes.', silent: 'The battle did not start. Try again.', lost: 'The connection to the battle was lost.' }; // trip.js
const PLAYER_RETRY_MS = 15000;
const AFTER_RESULT_MS = 3000; // provisional, see fight()

html.dataset.scene = 'hangar';
document.addEventListener('gesturestart', (e) => e.preventDefault()); // no Safari page zoom
params.get('insets')?.split(',').map(Number).forEach((px, i) => { if (Number.isFinite(px) && i < 4) html.style.setProperty(`--safe-${'trbl'[i]}`, `${px}px`); });

let host = null, loading = null; // made for the first battle
let fighting = false;
let held = false; // a server bundle that is broken, or on another protocol: no battle
let link = null;
let theStage = null;

// The app (platform/live_update.js). A bundle that never says it works is rolled back by the plugin, so that is said only once the first
// screen shows (`shown`), never by a page that fails before it. With or without a connection, so well inside the plugin's 30 s.
let shown;
const firstScreen = new Promise((done) => { shown = done; });
const updates = {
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
const here = (path) => new URL(path, import.meta.url).href;

const loadingEl = document.getElementById('loading');
/** #loading for the first battle (J07 takes its place, #279). */
function showLoading() {
  loadingEl.hidden = false;
  loadingEl.classList.remove('is-done');
  loading = createLoadingScreen(progress);
}

await boot(); // what goes wrong here is told by the script in index.html, with [Try again]

async function boot() {
  await Promise.all(['./journey.css', './ui/ui.css', './stage/stage.css'].map((p) => style(here(p))));
  const root = h('div', { id: 'journey', 'data-journey-ui': '', class: params.get('reduced') === '1' ? 'is-reduced' : null },
    h('div', { class: 'j-stage' }), h('div', { class: 'j-screens' }), h('div', { class: 'j-over' }), h('div', { class: 'j-notes' }));
  document.body.append(root);

  const code = params.get('screen');
  const made = code ? (await import('./debug/states.js')).STATES[code] : null;
  if (code && !made) throw new Error(`no made-up state ${code} in debug/states.js`);

  const store = made ? createStore({ initial: made.state }) : createStore({ storage });
  const notes = root.querySelector('.j-notes');
  const toast = createToast(notes);
  link = made ? (await import('./debug/fake_link.js')).createFakeLink() : createLink({ url: gameSocketUrl(location), storage });
  if (!made) { // before anything else is waited for: the welcome must find its listeners
    followLink(store, link);
    link.on('restart', () => renew(false));
    link.on('outdated', () => renew(true));
  }
  const still = params.get('stage') === 'placeholder';
  if (!still && !host) { try { makeHost({ stage: null }); } catch (err) { console.warn('no renderer:', err); } } // the hangar draws with the battle's renderer (#272)
  const stage = await pickStage({
    root: root.querySelector('.j-stage'), pictureOf: (kind) => (isKind(kind) ? `assets/ui/units/${kind}.png` : null), still,
    renderer: host?.renderer, audio: host?.audio, reduced: params.get('reduced') === '1' || matchMedia('(prefers-reduced-motion: reduce)').matches,
    maxRatio: host ? PIXEL_RATIO_CAP[host.page.quality.resolution] ?? 2 : 2,
  });
  theStage = stage;
  const actions = createActions({ store, link, onError: (error) => toast(ERRORS[error] ?? 'That did not work. Try again.') });
  if (!made) newPlayers({ store, actions, toast });
  const router = createRouter({
    history, onPop: (fn) => addEventListener('popstate', (e) => fn(e.state)), view: createView({ root, store, stage }),
    async load(route) {
      if (!SCREENS[route]) throw new Error(`no screen ${route} yet`);
      const { default: module } = await SCREENS[route]();
      if (module.css) await style(module.css);
      return module;
    },
    context: { store, actions, stage, ui, battle: () => fight({ store, stage, toast }), retry: () => link.retry?.() },
    onError(err, route, part) { console.warn(`screen ${route}:`, err); toast(FAILED[SCREENS[route] ? part : 'route']); },
  });
  router.onChange((top) => { root.dataset.route = top?.route ?? ''; });
  store.on((s) => s, (s) => router.refresh(s));
  addEventListener('keydown', (e) => { if (e.key === 'Escape' && html.dataset.scene === 'hangar' && router.stack.length > 1) router.back(); });

  const lost = strip();
  lost.set(store.get().conn);
  store.on((s) => s.conn, lost.set);
  notes.append(lost);
  if (code || params.has('debug')) window.tankyJourney = { store, router, stage, link, actions, get host() { return host ?? makeHost({ stage }); } };

  const route = made?.route ?? 'hangar';
  if (!await router.start(route, made?.params)) throw new Error(`no first screen ${route}`);
  // Provisional until #274: the turntable and the bays from the loadout (stage/parking.js), the look from the player.
  const hangar = (s) => hangarUnits(s.player?.loadout ?? [], readLast());
  const first = made?.stage ?? null;
  const stageShown = first ? applyMadeStage(stage, first) : stage.show(hangar(store.get()).table, { by: 'drive' });
  if (!first) {
    stage.setParked(hangar(store.get()).parked);
    store.on((s) => hangar(s).parked.join(), () => stage.setParked(hangar(store.get()).parked));
    store.on((s) => hangar(s).table, (kind) => stage.show(kind, { by: 'stand' }));
    const lookOf = (s) => `${s.player?.sticker}|${s.player?.camo}`;
    const setLook = () => { const p = store.get().player; if (p) stage.setLook({ sticker: p.sticker, camo: p.camo }); };
    setLook();
    store.on(lookOf, setLook);
  }
  shown();
  if (made?.over) router.dialog(made.over.route, made.over.params);
  await Promise.all([...root.querySelectorAll('img')].map((i) => i.decode().catch(() => {})));
  if (made) await stageShown; // a picture of a made-up screen shows the units
  loadingEl.hidden = true;
  html.dataset.state = 'ready'; // tools/screenshot.sh waits for a state
  guideForAndroid(made);
}

/**
 * A token without a player gets one, under a free call sign of the server. PROVISIONAL: #273 asks for the name and the look first
 * (player.setup says how far it is); until then everybody goes on to the hangar.
 */
function newPlayers({ store, actions, toast }) {
  let timer = null;
  async function make() {
    timer = null;
    if (link.conn !== 'online' || store.get().player) return;
    const { error } = await actions.createPlayer();
    if (store.get().player || error === 'offline') return; // offline: the next welcome says it again
    if (error !== 'busy') toast(ERRORS[error] ?? 'That did not work. Trying again.');
    timer ??= setTimeout(make, PLAYER_RETRY_MS);
  }
  link.on('conn', make);
}

function makeHost({ stage }) {
  host = createHost({
    canvas: document.getElementById('view'), params,
    loading: { step: (t) => loading?.step(t), finish: () => loading?.finish(), fail: (m) => loading?.fail(m) ?? false, show: (t) => loading?.show(t) },
    // connect: link.connect  #269: the battle over the hangar's socket. Today's lobby only seats a connection of its own, so until then
    // the battle opens one (host.connect is not given: connectGame).
    onRestart: () => renew(false), onOutdated: () => renew(true),
    onResult: () => setTimeout(() => host.battle.play.leave(), AFTER_RESULT_MS),
  });
  host.back = () => { host.park(); (stage ?? theStage).resume(); };
  return host;
}

/** A battle against the computer and back. PROVISIONAL: trip.js; #279 makes J06 and J07 and #281 the result; host.js stays as it is. */
async function fight({ store, stage, toast }) {
  if (fighting || held) return;
  fighting = true;
  try {
    if (!host) makeHost({ stage });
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
