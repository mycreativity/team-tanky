// The player journey's boot (#267), in place of src/main.js when the switch in index.html is on (?journey=1, remembered).
// It puts up the layers (#journey), the store, the router and the hangar behind it, and opens the first screen. The battle
// (src/main.js) loads when it is first asked for, through host.js.
//
// In the address, for tests: &screen=J03a a made-up state (debug/states.js), without a server; &insets=T,R,B,L the unsafe edges in px;
// &reduced=1 no movement; &stage=placeholder the still hangar; &debug or &screen also give window.wolframJourney.

import { screen as trackScreen, trackBattles } from '../platform/analytics.js';
import { createStore, followLink } from './store.js';
import { followRules } from './rules.js';
import { createLink } from './link.js';
import { createTrip } from './trip.js';
import { createFriendsFlow } from './friends.js';
import { playHorn } from './horn.js';
import { setUnitPicture } from '../ui/unit_pictures.js';
import { createLostConnection } from '../ui/lost_connection.js';
import { warmSteel, JOURNEY_IMAGES } from '../ui/steel.js';
import { createActions } from './actions.js';
import { createRouter } from './router.js';
import { createView } from './view.js';
import { pageHistory } from '../platform/page_history.js';
import { createHost } from './host.js';
import { createEmoteService } from './emotes.js';
import { createEmotes } from '../ui/emotes.js';
import { SCREENS } from './screens/index.js';
import { createResultFlow } from './screens/result/flow.js';
import { view as versusView, picturesOf } from './screens/versus/model.js';
import { turntableUnit, arrival, TURNTABLE_KEY } from './screens/hangar/model.js';
import { pickStage } from './stage/index.js';
import { applyMadeStage } from './stage/made.js';
import { PIXEL_RATIO_CAP } from '../render/quality.js';
import { createHangarSpeed } from '../perf/hangar_speed.js';
import { createDeviceReader, pageVersion, versionAsked } from '../perf/page_facts.js';
import { createCrashWatch } from '../perf/crash_watch.js';
import { createCardProbe } from '../perf/card_probe.js';
import { WEBKIT } from '../render/gpu_update.js';
import { h } from './ui/index.js';
import { createNotices } from './notices.js';
import * as ui from './ui/index.js';
import { createOpening } from './screens/loading/loading.js';
import { ASK_MB, OLD_VIEW, closedView, tooOldView } from './screens/loading/model.js';
import { OLD_WORDS, switchesOf, wallOf } from './switches.js';
import { opening as decide } from './screens/start/model.js';
import { createAudio } from '../audio/engine.js';
import { ownFigure, figureFile, portraitFile } from './data/rank_looks.js';
import { createPictures } from './screens/result/pictures.js';
import { pageQuality } from '../render/preset_choice.js';
import { getSetting, onSettingChange } from '../ui/settings.js';
import { createAndroidGuide } from '../ui/android_guide.js';
import { progress } from '../level/loading.js';
import { isShown, SHOWN_KINDS } from '../sim/kinds.js';
import { defaultStorage } from '../net/client.js';
import { onOutdated } from '../net/outdated.js';
import { gameSocketUrl, isApp, isIOSApp, serverBase } from '../platform/app.js';
import { followLinks } from '../platform/app_links.js';
import { UPDATING_TEXT, appReload, createUpdateRetry, needsRestart, startLiveUpdates } from '../platform/live_update.js';
import { shouldShowAndroidGuide, isAndroidBrowser, rememberBrowserChoice } from '../platform/android_guide.js';

const params = new URLSearchParams(location.search);
const html = document.documentElement;
const storage = defaultStorage();
const ERRORS = {
  offline: 'No connection. Nothing changed.', timeout: 'The server did not answer. Try again.', maintenance: 'Back in a moment. We are working on the game.',
  rate: 'Too many tries. Wait a minute.', server: 'Something went wrong on the server. Try again in a minute.',
  closed: 'Closed for a moment. Try again later.', old: OLD_WORDS, 'ai-off': 'Fight the AI is off for now.', // #480
};
const FAILED = { route: 'Not ready yet.', files: 'This screen could not be loaded. Try again.', screen: 'This screen has a fault and cannot open.' }; // router.js onError
const SAY = { // trip.js ui.say
  load: 'The battle could not be loaded. Try again.', over: 'That battle is over.', restarting: 'The server is about to restart. Try again in a minute.',
  'in-battle': 'Your battle is still running.', 'no-player': 'Opening the hangar…',
};
const GOOD = new Set(['in-battle', 'no-player']); // these ask nothing and nothing went wrong: a yellow dot (#492)
const PLAY_PAGE = 'https://play.google.com/store/apps/details?id=nl.mycreativity.wolframvalley';
const APK = `${serverBase()}/downloads/wolfram-valley.apk`; // the newest app, as the invite page has it (server/invite_page.js)
const FADE_MS = 300; // J06 into J07: dark, then J07 (#279)
const OPENING_WAIT_MS = 2500; // the app's check for a new version may hold the opening this long (J00b instead of J00a)
const UPDATE_TRIES = 3; // a download that fails this often lets the player go on with the version there is: J00c is never a dead end

html.dataset.scene = 'hangar';
document.addEventListener('gesturestart', (e) => e.preventDefault()); // no Safari page zoom
params.get('insets')?.split(',').map(Number).forEach((px, i) => { if (Number.isFinite(px) && i < 4) html.style.setProperty(`--safe-${'trbl'[i]}`, `${px}px`); });

let root0 = null; // #journey
const lit = new Map(); // file -> Image: what a new look brought, held once it has come (#484)
let host = null; // the battle's side (host.js), made before the hangar draws
let trip = null; // trip.js: J06, J07, J03f and the way into a battle and back
let sound = null; // the one AudioContext: the first tap unlocks it (so the drive-in after J02b is heard); the battle gets the same one
const audio = () => (sound ??= createAudio({ phone: pageQuality(params).phone, settings: { getSetting, onSettingChange } }));
function unlockOnFirstTap() {
  const types = ['pointerup', 'touchend', 'click'];
  const once = () => { audio().unlock(); for (const t of types) removeEventListener(t, once, true); };
  for (const t of types) addEventListener(t, once, { capture: true, passive: true });
}
let held = false; // a server bundle that is broken, or on another protocol: no battle
let link = null;
let friends = null; // friends.js (#399)
let emotes = null; // emotes.js (#503): the battle, the end screen and the Tour of Duty play them
let crash = null; // perf/crash_watch.js (#464)
let after = null; // #281: the result and the rewards (screens/result/flow.js)

// The app (platform/live_update.js). A bundle that never says it works is rolled back by the plugin, so that is said only once the first
// screen shows (`shown`), never by a page that fails before it. With or without a connection, so well inside the plugin's 30 s.
let shown;
const firstScreen = new Promise((done) => { shown = done; });
let decided; // the check for a new version has an answer (app only; the opening waits for it a moment, J00b)
const checked = new Promise((done) => { decided = done; });
let updateFailed = 0, began = false, restart = false; // restart: this download applies only at the next start (iOS, #304)
/** A reload would throw this away (#112): a search, a found battle, the battle, its result, or a challenge being answered. Not against a server on another protocol: nothing can be played there. */
const busy = () => link?.conn !== 'old' && ((!!trip && trip.phase !== 'hangar') || !!friends?.busy);
let agreed = null; // the big download the player said yes to
const update = { // J00b (#273): platform/live_update.js tells, screens/loading/loading.js shows
  askAbove: ASK_MB * 1e6, decided: () => decided(),
  confirm: async (bytes, id) => { // iOS downloads without asking (#304)
    const yes = isIOSApp() || (!busy() && await opening.ask(bytes));
    if (yes) agreed = id;
    return yes;
  },
  begin({ total, bundleId }) { began = true; restart = needsRestart(bundleId); this.progress({ done: 0, total }); },
  progress(p) { if (!busy()) opening.update({ ...p, restart }); else if (opening.shown && opening.mode === 'update') leaveOpening(); }, // never over a search or a battle (#112)
  end(how) {
    if (how === 'declined') { leaveOpening(); return; }
    if (busy()) { if (opening.shown && opening.mode === 'update') leaveOpening(); return; }
    if (how !== 'failed') return; // done: the app reloads into it, or (`restart`) the screen says to close and open the game
    if (link?.conn === 'old') { leaveOpening(); return; } // the server is there: J00f, or the hangar with the update text, never No connection (#498)
    if (++updateFailed >= UPDATE_TRIES) { leaveOpening(); return; }
    opening.offline('offline'); // J00c: it tries the download again by itself
  },
};
let messages = null, updateLine = null; // notices.js; the app's line may come before the page is there
const updates = {
  update,
  getLobbyState: () => ((trip && trip.phase !== 'hangar') || friends?.busy ? 'playing' : 'idle'), // from the search to the result: no reload
  busy,
  notice: (text) => { updateLine = text; messages?.update(text); wall(); }, holdPlay: () => { held = true; },
  closeSocket: () => { link?.close?.(); host?.battle?.play.closeSocket(); },
};
firstScreen.then(() => startLiveUpdates(updates)).catch((err) => console.warn('live update:', err));

// A server on another protocol and nothing newer to be had: the app looks again by itself, and nothing shows meanwhile (#112)
const retry = createUpdateRetry({ waiting: () => link?.conn === 'old', busy: () => busy() || ['found', 'rejoin', 'battle', 'over'].includes(trip?.phase), askAbove: update.askAbove, agreed: (id) => isIOSApp() || id === agreed, notice: updates.notice, closeSocket: updates.closeSocket });
const lookAgain = (how) => { if (how === 'none') retry.start(); else retry.stop(); };

let renewing = false, missed = false; // missed: the server came back while the search for its other version still ran
/** The server came back from an update, or is on another protocol (`outdated`): new files, as in src/net/online_game.js. */
async function renew(outdated) {
  if (renewing) { missed ||= !outdated; return; } // the hangar's socket and the battle's both say it
  renewing = true;
  trip?.mark(); // a reload that stays: from a battle straight back into it (trip.js BACK_KEY)
  await firstScreen; // the check would call the bundle good
  if (isApp()) {
    try {
      const how = await appReload({ ...updates, outdated, reload() { trip?.mark(); location.reload(); }, ...(outdated && onlyOld()) });
      if (outdated) lookAgain(how);
    } catch (err) { console.warn('live update:', err); }
    renewing = false;
    if (missed) { missed = false; renew(false); }
    return;
  }
  if (!outdated) { location.reload(); return; }
  let session = null;
  try { session = sessionStorage; } catch { /* private mode */ }
  if (onOutdated({ storage: session, nowMs: Date.now(), doc: document, reload: () => location.reload() }) === 'stop') renewing = false; // the server may come back on this version
}
/** What the app says and holds back for a server on another protocol: only as long as it is (#498). */
const onlyOld = () => ({ notice: (text) => { if (link?.conn === 'old') updates.notice(text); }, holdPlay: () => { if (link?.conn === 'old') held = true; } });
/** The server is on this version again: the text, the hold and the browser's stop go. */
function notOldAnymore() {
  held = false;
  retry.stop();
  updates.notice(null);
  document.getElementById('message').hidden = true;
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

const nextPaint = () => new Promise((r) => { requestAnimationFrame(() => setTimeout(r)); setTimeout(r, 100); });
/** The battle's loading steps (main.js) move J07's bar (#279), in place of #loading: the real progress, downloads and steps. */
const battleLoading = {
  step(text) { progress.step(text); return nextPaint(); }, // after a paint, so the bar moves before the heavy work blocks the thread
  finish() {}, show() {},
  fail(message) { console.warn('the battle failed to load:', message); return true; }, // trip.js says it on J07's way back
};

/** J00c after a failed download tries the download again. Whatever the retry ends in, it leads on: a new download shows J00b, anything else lets the player go on with this version. */
async function retryUpdate() {
  began = false;
  try { await startLiveUpdates(updates); } catch (err) { console.warn('live update:', err); }
  if (!began) { updateFailed = 0; leaveOpening(); } // none, store, broken, ready() false, no network for the check: not a dead end
}
// #480: J00d and J00e in front of the game (switches.js wallOf), on #loading as J00a to c.
let wall = () => {}; // looks whether one has to stand there, once the first screen is there (boot)
const leaveOpening = () => { opening.hide(); wall(); };
let updating = false;
/** J00e's button: the app downloads (J00b), or opens its store page when it is too old for that itself; in a browser a new page is enough. */
async function updateNow() {
  if (updating) return;
  updating = true;
  trip?.mark();
  try {
    if (!isApp()) { location.reload(); return; }
    if (link?.conn === 'old') { // J00f: look again; when only a newer app can load it, that app (it is not in the Play Store yet)
      if (tooOldView(updateLine).get) window.open(APK, '_blank'); else lookAgain(await appReload({ ...updates, outdated: true, ...onlyOld() }));
      return;
    }
    const how = await appReload({ ...updates, outdated: true, notice() {}, holdPlay() {} }); // without a new version J00e stays, and the server says when it may play again
    if (how === 'store' && !isIOSApp()) window.open(PLAY_PAGE, '_blank');
  } catch (err) { console.warn('live update:', err); } finally { updating = false; }
}
/** J00d asks again, by itself and at a tap. */
const askOpen = () => { if (link?.conn === 'online') link.ask('switches.get').then((a) => { if (a.ok) wall(a.switches); }); else link?.retry?.(); };
const opening = createOpening({ retry: () => (opening.mode === 'closed' ? askOpen() : updateFailed ? retryUpdate() : link?.retry?.()), renew: updateNow }); // J00a to e on #loading
style(here('./screens/loading/loading.css')).catch(() => {});
await boot(); // what goes wrong here is told by the script in index.html, with [Try again]

async function boot() {
  await Promise.all(['./journey.css', './ui/ui.css', './stage/stage.css', './screens/loading/loading.css'].map((p) => style(here(p))));
  opening.step('files');
  const code = params.get('screen');
  const made = code ? (await import('./debug/states.js')).STATES[code] : null;
  if (code && !made) throw new Error(`no made-up state ${code} in debug/states.js`);
  if (made?.loading) { madeLoading(made.loading); return; } // J00a to c are #loading itself: no screen, no router
  const root = h('div', { id: 'journey', 'data-journey-ui': '', class: params.get('reduced') === '1' ? 'is-reduced' : null, 'data-preset': pageQuality(params).preset.name },
    h('div', { class: 'j-stage' }), h('div', { class: 'j-screens' }), h('div', { class: 'j-over' }), h('div', { class: 'j-notes' }));
  document.body.append(root);
  root0 = root;


  const store = made ? createStore({ initial: made.state }) : createStore({ storage });
  messages = createNotices({ root, store, storage });
  if (updateLine) messages.update(updateLine);
  const { toast } = messages;
  const version = pageVersion();
  let said = ''; // the version in the last hello
  link = made ? (await import('./debug/fake_link.js')).createFakeLink(made.answers) : createLink({ url: gameSocketUrl(location), storage, app: () => (said = version() ?? ''), built: () => host?.level ?? null });
  emotes = createEmoteService({ link, store, art: createEmotes({ sound: (id) => audio().play(`emote_${id}`) }), wants: () => getSetting('foeEmotes'), calm: calmNow });
  if (!made) { // before anything else is waited for: the welcome must find its listeners
    followLink(store, link);
    followRules(store, link); // #277: the published rules in the hangar too
    const tell = () => { if (!said && version() && link.conn === 'online' && !link.battle) { said = version(); link.ask('app.version', { v: said }).then((a) => { if (a.ok) store.set({ switches: a.switches }); }); } }; // #480: it was not known yet at the hello
    link.on('conn', tell);
    versionAsked().then(tell);
    link.on('restart', () => renew(false));
    link.on('outdated', () => renew(true));
    let old = false;
    link.on('conn', (conn) => { if (conn === 'old') old = true; else if (conn === 'online' && old) { old = false; notOldAnymore(); } });
    crash = watchCrashes(store);
  }
  const still = params.get('stage') === 'placeholder';
  if (!still && !host) { try { makeHost(); } catch (err) { console.warn('no renderer:', err); } } // the hangar draws with the battle's renderer (#272)
  const stage = await pickStage({
    root: root.querySelector('.j-stage'), pictureOf: (kind) => (isShown(kind) ? `assets/ui/units/${kind}.png` : null), still,
    renderer: host?.renderer, audio: host?.audio, reduced: params.get('reduced') === '1', // the system's setting the stage follows itself
    fine: !host || host.page.quality.textures === 'high', // the hall's pictures at full size
    maxRatio: host ? PIXEL_RATIO_CAP[host.page.quality.resolution] ?? 2 : 2,
    speed: host && !made && !still ? hangarSpeed() : null,
  });
  const actions = createActions({ store, link, onError: (error) => toast(ERRORS[error] ?? 'That did not work. Try again.') });
  opening.step('hangar');
  if (!made) {
    unlockOnFirstTap();
    store.on((s) => s.conn, (conn) => { if (conn === 'online') opening.step('server'); });
    if (store.get().conn === 'online') opening.step('server');
  }
  let lastRoute; // #332: the last screen sent
  const router = createRouter({
    history: pageHistory(), view: createView({ root, store, stage }),
    async load(route) {
      if (!SCREENS[route]) throw new Error(`no screen ${route} yet`);
      const { default: module } = await SCREENS[route]();
      if (module.css) await style(module.css);
      return module;
    },
    context: { store, actions, emotes, friends: { link: () => friends?.link() ?? link.ask('invite.link'), renew: () => friends?.renew(), shared: () => friends?.shared(), remove: (f) => friends?.remove(f), challenge: (f) => friends?.challenge(f), answer: (f, yes) => friends?.answer(f, yes) }, stage, ui, toast, get sound() { return audio(); }, battle: (o) => trip?.search(o), retry: () => link.retry?.() },
    onError(err, route, part) { console.warn(`screen ${route}:`, err); toast(FAILED[SCREENS[route] ? part : 'route']); },
  });
  router.onChange((top) => { root.dataset.route = top?.route ?? ''; if (top && (top.kind !== 'dialog' || top.route === 'result')) root.dataset.place = top.route; messages.check(); trip?.check(); friends?.check(); wall(); if (top?.route !== lastRoute) trackScreen(lastRoute = top?.route); });
  trackBattles(store);
  store.on((s) => s, (s) => router.refresh(s));
  addEventListener('keydown', (e) => { if (e.key === 'Escape' && html.dataset.scene === 'hangar' && router.stack.length > 1) router.back(); });

  if (code || params.has('debug')) window.wolframJourney = window.tankyJourney = { store, router, stage, link, actions, get trip() { return trip; }, get host() { return host ?? makeHost(); } };

  shown(); // the page has drawn: #loading shows J00a, or J00c below. The live update's ready() waits for no server
  const route = made?.route ?? await firstRoute(store); // J00a goes on, or J00c shows, until the server has said who this is
  if (!await router.start(route, made?.params)) throw new Error(`no first screen ${route}`);
  opening.step('screen');
  crash?.hangar();
  let stopCards = () => {};
  const drawCards = () => { // every unit's picture in the look the player wears (#322), the loadout's first: a battle may start soon
    const { player } = store.get();
    stopCards();
    if (player) stopCards = stage.cards([...new Set([...player.loadout.filter(Boolean), ...SHOWN_KINDS])], { sticker: player.sticker, camo: player.camo }, setUnitPicture);
  };
  store.on((s) => `${s.player?.sticker}|${s.player?.camo}`, drawCards);
  drawCards();
  if (!made) after = createResultFlow({ store, router, actions, storage, pictures: createPictures({ load: (f) => { const i = new Image(); i.src = f; lit.set(f, i); return i.decode(); } }), inBattle: () => html.dataset.scene === 'battle', current: () => trip?.battle?.id ?? null, toHangar: () => trip?.done(), beside: (from, to) => host?.battle?.beside?.(from, to) }); // J09's Continue: the battle goes now
  if (window.wolframJourney) window.wolframJourney.after = after; // ?debug
  const stageShown = made?.stage ? applyMadeStage(stage, made.stage) : null; // a picture of a made-up screen (#272)
  store.on((s) => s.conn === 'online' && !s.player, (gone) => { if (gone && !['start', 'name', 'first_look'].includes(router.current?.route)) router.replace('start'); }); // the server has no player for this device (after a reset of its store)
  if (made?.over) router.dialog(made.over.route, made.over.params);
  if (made?.update) messages.update(made.update);
  if (made?.say) toast(...made.say); // #492
  if (!made) { // #399: before the trip, so a `found` that comes with the first answers finds the page told
    const inSearch = () => trip?.phase === 'searching' && router.current?.route === 'search'; // J06: the question may take its place
    const busy = ['versus', 'result', 'rewards', 'running', 'start', 'name', 'first_look'];
    friends = createFriendsFlow({
      store, link, router, toast, storage, onError: (error) => toast(ERRORS[error] ?? 'That did not work. Try again.'),
      free: {
        battle: () => html.dataset.scene === 'hangar' && (!trip || trip.phase === 'hangar' || inSearch()) && !after?.busy && !store.get().results.length && store.get().battle?.phase !== 'running' && !router.stack.some((r) => busy.includes(r)),
        dialog: () => !root.classList.contains('has-over') || inSearch(),
      },
    });
    friends.front(document.visibilityState !== 'hidden');
    document.addEventListener('visibilitychange', () => friends.front(document.visibilityState !== 'hidden'));
    followLinks((c) => friends.open(c)); // #412
    const invite = params.get('invite'); // the same without the app, for tests
    if (invite) { friends.open(invite); const url = new URL(location.href); url.searchParams.delete('invite'); history.replaceState(history.state, '', url); }
    if (window.wolframJourney) window.wolframJourney.friends = friends;
  }
  if (!made) trip = makeTrip({ root, store, stage, router, toast }); // after the first screen: a battle that still runs opens J03f over it
  if (!made) setTimeout(() => { // the player's own figure as it is now, never all of them (#484); what a result changes comes with its card (screens/result/pictures.js)
    warmScreens();
    const warm = (files) => warmSteel(files.map((f) => f.split('/').pop().replace('.webp', '')));
    const own = ({ rank, look }) => (rank ? [figureFile(rank, look), portraitFile(rank, look)] : []);
    warmSteel(JOURNEY_IMAGES);
    warm(own(ownFigure(store.get().player, Date.now())));
    store.on((s) => { const f = ownFigure(s.player, 0); return s.player ? `${f.rank}|${f.look}` : ''; }, (_, s) => { if (s.player && !s.results.length && html.dataset.scene !== 'battle') warm(own(ownFigure(s.player, 0))); });
  }, 1500); // #283: every screen in memory soon after the start, so a server that goes away later takes none of them with it
  const drawn = Promise.all([...root.querySelectorAll('img')].map((i) => i.decode().catch(() => {})));
  await (made ? Promise.race([drawn, new Promise((done) => setTimeout(done, 3000))]) : drawn); // a made-up look screen scrolls its grid: a picture that leaves it is never decoded
  if (stageShown) await stageShown; // it shows the units
  if (isApp() && !made) await Promise.race([checked, new Promise((done) => setTimeout(done, OPENING_WAIT_MS))]); // a new version: J00b, not the hangar for a moment
  if (made) opening.hide({ now: true }); else watchWall(store);
  html.dataset.state = 'ready'; // tools/screenshot.sh waits for a state
  guideForAndroid(made);
}

/** #480: J00d while the game is closed at the start, J00e at any time but round a battle. J00b stays until the app has reloaded, and J00c after a failed download goes on. */
function watchWall(store) {
  let start = true; // until the server has said what is switched and the hangar was free, or a battle began; a result that is shown first does not end it
  const free = () => (!trip || trip.phase === 'hangar') && html.dataset.scene === 'hangar' && !after?.busy && !store.get().results.length;
  wall = (switches) => {
    if (switches) store.set({ switches }); // comes back here when it is another
    if (opening.shown && (['update', 'ask'].includes(opening.mode) || (opening.mode === 'offline' && updateFailed && store.get().conn !== 'old'))) return;
    const state = store.get(), idle = free(), what = wallOf(state, { start, free: idle });
    if (what) opening.wall(what, what === 'closed' ? closedView(switchesOf(state).closed) : OLD_VIEW);
    else if (opening.shown) opening.hide();
    if (what !== 'closed' && ((idle && state.conn === 'online') || state.battle || (trip && trip.phase !== 'hangar'))) start = false;
    if (switchesOf(state).old && trip?.phase === 'searching') trip.stop(); // too old for the battle it looks for
  };
  store.on((s) => s, () => wall());
  wall();
}

/**
 * The first screen (screens/start/model.js `opening`): the hangar for a player kept on the device, J01 for a device without one, a step of the
 * first start where it stopped. Until the server has said, J00a goes on; without a connection J00c shows, and the game goes on by itself when
 * the server is back (the link tries again; J00c counts the seconds and also asks it). A server on another protocol answers, so that is no J00c:
 * in the app J00f says so, once it has looked for the new version (#498); a browser has reloaded, or shows the stop of src/net/outdated.js.
 */
function firstRoute(store) {
  return new Promise((resolve) => {
    let waited = false, timer = null;
    const check = () => {
      const o = decide(store.get());
      if (o.route) { off(); clearTimeout(timer); wall = () => {}; resolve(o.route); return; }
      if (o.wait === 'old' && isApp()) {
        if (opening.shown && ['update', 'ask'].includes(opening.mode)) return; // J00b goes on; after it this comes back here
        if (waited || opening.mode !== 'start' || (updateLine && updateLine !== UPDATING_TEXT)) { opening.wall('old', tooOldView(updateLine)); html.dataset.state ??= 'ready'; return; }
        timer ??= setTimeout(() => { waited = true; check(); }, OPENING_WAIT_MS); // J00a while it looks, not a stop for a moment
      }
      if (o.wait === 'loading' || o.wait === 'old') { if (!opening.shown) opening.start(); } // after a download that failed or was put off
      else { opening.offline(o.wait); html.dataset.state ??= 'ready'; } // J00c is a settled view (tools/screenshot.sh waits for a state)
    };
    const off = store.on((s) => `${s.conn}|${s.player?.id ?? ''}|${s.player?.setup ?? ''}`, check);
    wall = check;
    check();
  });
}

/** ?screen=J00a to J00c: #loading in the shape of the code, held still. */
function madeLoading(l) {
  if (l.mode === 'start') { for (const [name, value] of Object.entries(l.steps)) opening.step(name, value); opening.start(); }
  else if (l.mode === 'update') opening.update({ restart: l.restart ?? false, done: l.done, total: l.total });
  else if (l.mode === 'ask') opening.ask(l.bytes);
  else if (l.mode === 'closed') opening.wall('closed', closedView(l.closed));
  else if (l.mode === 'old') opening.wall('old', 'text' in l ? tooOldView(l.text) : OLD_VIEW);
  else opening.offline(l.conn, { seconds: l.seconds, still: true });
  html.dataset.state = 'ready';
}

/** The speed records of this page's visits to the hangar (#445, perf/hangar_speed.js); they go as the battles' do, any answer will do. */
function hangarSpeed() {
  try {
    const gl = host.renderer.getContext(), { preset, quality } = host.page;
    return createHangarSpeed({
      send: (speed) => link.ask('hangar.speed', { speed }), version: pageVersion(), device: createDeviceReader(gl),
      display: () => ({ preset: preset.name, chosen: preset.source === 'auto' ? 'game' : 'player', layers: { ...quality } }),
      probe: createCardProbe(gl, { timed: WEBKIT }),
    });
  } catch (err) { console.warn('the hangar is not measured:', err); return null; }
}

/** What goes wrong on this page (#464): told in the hangar, never in or near a battle. */
function watchCrashes(store) {
  try {
    const read = createDeviceReader(null), version = pageVersion();
    let told = false;
    const open = () => { if (!told && store.get().conn === 'online' && store.get().player) { told = true; link.ask('app.open'); } };
    store.on((s) => `${s.conn}|${!!s.player}`, open);
    open();
    return createCrashWatch({
      win: window, doc: document, canvas: document.getElementById('view'), storage, app: isApp(),
      send: (report, battle) => link.ask('app.crash', { crash: report, ...(battle && { battle }) }),
      free: () => (!trip || trip.phase === 'hangar') && html.dataset.scene !== 'battle' && store.get().conn === 'online' && !!store.get().player,
      look: () => host?.battle?.look?.() ?? null,
      about: () => ({ v: version(), preset: host?.page.preset.name, device: read(false) }),
    });
  } catch (err) { console.warn('crashes are not watched:', err); return null; }
}

function makeHost() {
  host = createHost({
    canvas: document.getElementById('view'), params, audio: audio(), // the one the first tap unlocked
    loading: battleLoading, connect: (opts) => link.connect(opts), // the battle over the hangar's socket: its room's messages only (link.js)
    onRestart: () => renew(false), onOutdated: () => renew(true),
    onResult: (result) => after?.ended(result), // J09 over the battle (#281)
    emotes,
    onSpeed: (battle, speed) => link.ask('battle.speed', { battle, speed }), // #384: any answer will do; an older server says 'unknown-ask'
    toHangar: () => trip?.away(), // J08j: the connection stayed away for 60 s, or the button
    beforeReload: () => trip?.mark(), // another preset or quality in the battle's settings: straight back after the reload
  });
  return host;
}

/**
 * The way into a battle and back (trip.js), on this page: J06 over the hangar, the horn and a fade, J07 in the hangar's place, the battle on
 * the same canvas, the hangar again with the unit driving in. Nothing on this way knows whether the other one is the computer (#269).
 */
/** Every screen's module and style, loaded once in the background: the router opens it from memory later, also while the server is away
 *  (a restart: the hangar and J09 must still open). Debug screens are left out. */
function warmScreens() {
  for (const [route, load] of Object.entries(SCREENS)) {
    if (route === 'stage' || route === 'unit_texts') continue;
    load().then(({ default: m }) => (m.css ? style(m.css) : null)).catch(() => {}); // not there now: the router tries again when it is opened
  }
}

function makeTrip({ root, store, stage, router, toast }) {
  const fader = h('div', { class: 'j-fade', 'aria-hidden': 'true' });
  root.querySelector('.j-notes').prepend(fader);
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  let away = false; // the stage gave the canvas to the battle
  let lost = null; // J08j over J07 (ui/lost_connection.js, the battle's own rules), made when first needed
  let met = []; // held until J07 goes, so that the browser keeps them
  const top = () => router.current?.route;
  const ui = {
    /** J06. A friend's question (J11c) takes its place while the search goes on; after it J06 is back, unless the search is over or became a battle. */
    async search() {
      for (;;) {
        const out = await friends?.asked;
        if (out?.state === 'battle' || trip.phase !== 'searching') return new Promise(() => {}); // no Cancel
        const answer = await router.dialog('search');
        if (answer !== null || !friends?.asked) return answer;
      }
    },
    closeSearch() { fader.classList.remove('is-on'); if (top() === 'search') router.back(); },
    horn: () => playHorn(audio()),
    /** J07's pictures (both camos, figures and insignia, #456), asked for during the horn. Nothing waits for them: a half shows its camo's base tone until then. */
    meet(battle) { met = picturesOf(versusView({ battle, player: store.get().player })).map((src) => Object.assign(new Image(), { src })); },
    async fade() { if (!calmNow()) { fader.classList.add('is-on'); await wait(FADE_MS); } }, // J06 and its Cancel stay under it (trip.js)
    async versus(battle) {
      crash?.battle(battle.id); // before the battle: in it nothing is stored
      friends?.hide();
      warmSteel(); // J08j's pictures, while the connection is there
      stage.doorBack?.({ now: true }); // under the fade: the roller door as the player left it, no sound under J07
      if (top() === 'search') router.back(); // J06 goes (it answers null: J07 is shown, so that is no Cancel)
      if (router.stack.includes('versus')) await router.home(); // a rematch (#354): the J07 of the battle that was stayed under J09
      // A step above the hangar, not in its place: back on J07 comes to versus.js back(), which keeps the step, so back does nothing here
      // (at depth 0 the browser's back would leave the page). router.home() takes it away with the battle.
      await router.open('versus', { battle, progress: () => trip.progress() });
      stage.suspend(); // J07 covers it: the hangar frees its target and its lod0 models for the battle, and gives the canvas up
      away = true;
      fader.classList.remove('is-on');
    },
    home() {
      met = [];
      fader.classList.remove('is-on');
      crash?.hangar();
      if (after) after.home(); else router.home(); // the result and the rewards (#281) stay: the battle goes from under them
      if (!away) return;
      away = false;
      stage.resume();
      stage.show(turntableUnit(store.get().player, lastOnTurntable()), { by: arrival.afterBattle(calmNow()) }); // the unit drives in (J03d)
    },
    running: (battle) => router.dialog('running', { battle }),
    closeRunning() { if (top() === 'running') router.back({ force: true }); }, // J03f keeps a player's back (#283), not ours
    giveUp: () => router.dialog('running', { mode: 'giveup' }).then((yes) => yes === true),
    say: (what) => toast(SAY[what] ?? ERRORS[what] ?? 'That did not work. Try again.', { good: GOOD.has(what) }),
    resultUp: () => top() === 'result' && !!router.current.screen, // J09 over the battlefield (#454)
    inHangar: () => router.stack.length === 1 && top() === 'hangar',
    lost(on) {
      if (!on && !lost) return;
      lost ??= createLostConnection({ hangar: true, toHangar: () => trip?.away() });
      lost.set(!on);
    },
  };
  const battle = {
    get built() { return !!host?.battle; },
    preload: () => { if (!held) (host ?? makeHost()).preload(); },
    /** Whether this page has built another level than `level` (#500): only a reload changes it. */
    elsewhere: (level) => !!host?.level && !!level && level !== host.level,
    reload(wanted) { // a step of the history cancels a reload: it waits for ours, and asks again after one of the player's (the back button in that instant)
      const go = () => pageHistory().still().then(() => { if (wanted()) location.reload(); });
      window.addEventListener('popstate', go);
      return go();
    },
    start(level) {
      if (held) return Promise.reject(new Error('held: the server bundle is broken or on another protocol'));
      return (host ?? makeHost()).start(level);
    },
    progress: () => progress.fraction(),
    warm() { host.battle?.warm?.(); },
    enter() { stage.suspend(); away = true; host.enter(); },
    park() { host?.park(); },
  };
  let session = null;
  try { session = sessionStorage; } catch { /* private mode: J03f after every reload */ }
  return createTrip({ store, link, host: battle, ui, session });
}

/** Android browsers: the install guide (#119), as in src/main.js. */
function guideForAndroid(made) {
  if (made || isApp() || !isAndroidBrowser(navigator.userAgent)) return;
  const guide = createAndroidGuide({ onBrowser: () => rememberBrowserChoice(storage ?? undefined) });
  if (shouldShowAndroidGuide({ userAgent: navigator.userAgent, isApp: false, storage: storage ?? undefined })) guide.open();
}
