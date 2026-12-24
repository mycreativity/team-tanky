// The default page: a duel against the other phone, run by the game server (server/main.js).
// createOnline gives main.js the same object as its ?sandbox (frame, tap, busy, openMenu,
// startView, restoreContext, rematch, tanks, combat, hud, bars), so the render loop, the
// gestures and the building menus work alike; there is no side switch (the server gives the side).
//
// - Connection: client.js connectGame to ws(s)://<host>/ws, reconnecting on its own; after a
//   server redeploy (close 1001) the page reloads once the server answers again.
// - Lobby: the player journey (src/journey) takes the seat and lends `host.overlay`; the old start screen and its
//   waiting card are gone (#283). Without the journey (?journey=0, a page for tools) ui/play_overlay.js createLobbyMark
//   draws nothing: the page watches the island, and ?bot=now takes a seat against the computer ({type: 'playBot'}).
//   The end screen's [Rematch] sends {type: 'rematch'}.
// - Level (src/net/levels.js): the level a seat asks for (the old start screen's choice, gone
//   with #283), while the welcome's `level` is null (nobody has asked yet). It starts on the island this page
//   shows (`levelName`) when that is one of them, else on the device's last choice; a tap
//   remembers it (localStorage) and a seat sends it ({type: 'play', level}). When a welcome or
//   full state names another level than this page shows (the first player chose it, or this
//   player chose another island than the one behind the card), client.js calls onLevel: the
//   card says "Building the arena…" and the page reloads on that level (?level=, the rest of
//   the address kept but ?view; the token stays in localStorage, so a seated player is seated
//   again). Loading the island in place would mean rebuilding every view main.js makes from the
//   level; the reload is a few seconds on a phone and keeps main.js as it is.
//   On the end screen the same choice sits under [Rematch] (on Task 7's end card, or the
//   overlay's own), the current level pressed; [Rematch] sends {type: 'rematch', level}. The
//   first to ask decides: the 'ended' welcome's `nextLevel` then shows that level, greyed. When
//   the rematch starts on another level its welcome names it and the page moves as above (it
//   reloads while the server holds the new match, and is seated again by its token).
// - A moved page (levelHref's #moved) takes ?level and the hash out of its address at once
//   (a later refresh opens on the device's own choice); a token carried in the hash (storage
//   refused it) is handed to client.js. Only a level this player tapped is remembered.
// - Picture: online_view.js turns the snapshots into units, shells, scorch, craters, track
//   stamps, clock, result and events, interpolated 100 ms behind (interp.js), and
//   this file hands them to tank_view.js (update with alpha 1, showRoutes for the selected),
//   the wear map (stampNew; restampAll after a full state, which also follows a
//   reconnect), the combat view (render/combat_view.js), the match HUD (ui/match_hud.js) and
//   the health bars (ui/health_bars.js); main.js reads units, events and markSide for the edge markers.
// - Orders: a tap with a selection sends move or attack at once and the ring shows at once
//   (white for a move, amber on an attacked tank; red at once, at the point or on the attacked
//   tank, when the order could not be sent); a 'refused' answer draws the red ring at the
//   refused point. A buy button sends {type: 'buy', kind} (task 17) when the snapshot's money
//   and tanks say it can buy; a refused buy has only the refused cue.
// - Money and the building menu (ui/buy_panel.js, main.js sets play.buyPanel): fed every frame from
//   the newest snapshot's money and rate for this player's side. Story 15: a tap on the own HQ (selStructure its id)
//   or an own HQ extension opens its menu (menu()); a tap on the ground, a unit, [✕] or Escape closes it.
// - Camera: at the player's own base when the side is first known and at every new match
//   (the own tanks once they are there); a reconnect leaves it where it is. With ?view the
//   camera stays where ?view put it until the first match state has come (so the debug
//   panel's reload keeps its view). On a level seen from behind the own start the view turns
//   (env.turnView, render/view_yaw.js createSeatView) as that move begins, only when the seat
//   changed, and back to the onlooker's when the seat is gone; a snapshot never turns it.
// - Drawing: busy() is true while the match is playing, so every frame is drawn (and counts
//   for the frame rate line and the adaptive resolution), for SETTLE_S after the last message
//   otherwise (the tanks come to rest where the server left them), and while the combat
//   view's smoke lives.
// - Combat view (createCombatView(stage, level, {terrain, wear, kindOf: undefined for a shooter it does not know}), as the sandbox's):
//   every frame onEvents(the due events, 'crater' ones included: it stamps them into the wear
//   map), update(shells, t, undefined, camera) with t the render time in match seconds (what a
//   shell's t0 counts in), no shells once there is a result.
// - Craters (online_view.js createSceneSync, as the scorch): the combat view's ledger stamps each crater once, from the events
//   and from syncCraters(the snapshot's list), which runs after every full state and whenever
//   the list grows (a snapshot pushed out of online_view's queue hands out no events, but its
//   craters are in the list). A new match (a rematch, or the first full state) clears the wear
//   map (wear.clear: tracks and craters) and resets the combat view (smoke, shells, ring and
//   the ledger) before the new state is drawn. A reconnect into the same match keeps the wear
//   map's craters: restampAll replays the full state's track log with them in place, and
//   syncCraters adds the ones made while away.
// - Scorch (issue #294: a destroyed unit leaves no wreck): combat.syncScorch(the snapshot's whole list) after every full state and
//   whenever it grows (online_view.js createSceneSync); the 'exploded' event stamps it as it happens.
// - Building (issue #294): the HQ stands from the start; a tap on it opens the build sheet (menu 'hq'). [Build] sends {type: 'place',
//   kind, x, z, dir}: the server pays and starts it at once, and it rises by itself.
// - Match HUD: main.js sets play.hud (createMatchHud) and play.bars (createHealthBars).
//   hud.update({time: t, side, players, result, hq, hqHit}) with `time` the elapsed match time, `hq` the
//   HQs' hit points among the known structures (match_hud.js hqLeftInto). Shown only
//   to a seated player while playing or at the end; otherwise play_overlay.js syncMatchHud
//   puts its end screen away (an old result must not cover [Play] after the lobby reset), and
//   it gives the end screen's [Rematch] its "Waiting…" state once this player asked.
// - Health bars: unitBarInto(unit, out) decides which tanks get one (damaged, or ranked: issue #169), as in the sandbox.
// Spray is not drawn online: it needs the navigation grid's mud on the client.
// - The HQ extensions (issue #295): the buy panel gets the own queues by building (build) and which of them stand (levels). They are placed as any
//   building (issue #400), only their outline starts against the HQ (ui/placing.js outlineStart). The HQ
//   menu's line is the power sum and what stopped (options_bar.js hqStatus). An extension's door rolls from doorWanted's per-building flags.

import * as THREE from 'three';
import { createTankView } from '../render/tank_view.js';
import { createCombatView } from '../render/combat_view.js';
import { beamsInto } from '../render/beam_look.js';
import { createAirstrikeView } from '../render/airstrike_view.js';
import { createDroneView } from '../render/drone_view.js';
import { createKestrel } from '../ui/kestrel.js';
import { setViewer, viewerSide } from '../ui/sides.js';
import { buildingBar, unitBarInto, hiddenTag, revealedBy, smokePoints, BAR_MAX, BAR_ABOVE } from '../ui/health_bars.js';
import { createSelection, foesOf, partDisc, ringOf } from '../input/selection.js';
import { enemyInView, groundEvent, tooCloseText } from '../ui/hints.js';
import { ownHqHit } from '../ui/moments.js';
import { createSeatView, openingFocus } from '../render/view_yaw.js';
import { sampleHeight } from '../world/level.js';
import { createOptionsBar } from '../ui/options_bar.js';
import { comes, createOpening, createPowerSampler } from '../ui/mule_ui.js';
import { buyStateInto, liveOf, pendingOf } from '../ui/buy_panel.js';
import { RULES } from '../sim/rules.js';
import { moneyFactor } from '../sim/final_phase.js';
import { told } from '../sim/aftermath.js';
import { fallAfter } from '../ui/battle_end.js';
import { KINDS, hasDrones } from '../sim/kinds.js';
import { createRulesSync, RULES_DEFAULTS } from './rules_sync.js';
import { connectGame, defaultStorage } from './client.js';
import { gameSocketUrl, isApp } from '../platform/app.js';
import { appReload } from '../platform/live_update.js';
import { showUpdateNotice } from '../platform/update_notice.js';
import { onOutdated as outdatedAction } from './outdated.js';
import { createOnlineView, createSceneSync } from './online_view.js';
import { createUnitFade } from '../render/unit_fade.js';
import { createLobbyMark, endChoices, syncEndChoice, syncMatchHud } from '../ui/play_overlay.js';
import { hqLeftInto } from '../ui/match_hud.js';
import { LEVELS, DEFAULT_LEVEL, arrival, isLevel, levelHref, readLevelChoice, writeLevelChoice } from './levels.js';
import { createStructureView } from '../render/structure_view.js';
import { networkOf } from '../sim/power.js';
import { createPlacing, orderState, outlineStart } from '../ui/placing.js';
import { createPlaceScreen } from '../ui/place_screen.js';
import { baseOf } from '../sim/match.js';
import { MAX_IDS, DIFFICULTIES } from './protocol.js';
import { STRUCTURES, capCount, canPlace, capOf, finishedOf, isExtension, placeTerms, syncPlacementGrid, isBuildingId } from '../sim/structures.js';
import { buildNavGrid } from '../world/navgrid.js';
import { cardStateInto, missingFor } from '../ui/build_mode.js';
import { ownBuildingHit, workshopNews, ownAttacks, leadIn } from '../ui/moments.js';
import { doorWanted } from '../sim/doors.js';
import { structureMaxHp } from '../sim/structures.js';
import { hallOffered } from '../journey/data/halls.js';
import { hqStatus, optionButtons, structureStatus } from '../ui/options_bar.js';
import { isLocked, isProducer, levelsInto, ownedOf } from '../ui/buy_panel.js';
import { createProfileStore } from '../ui/profile_store.js';
import { createCondor } from '../ui/condor.js';
import { createVulture } from '../ui/vulture.js';
import { createCondorMarks } from '../render/condor_marks.js';
import { createStrikeMarks } from '../render/strike_marks.js';
import { createOwl } from '../ui/owl.js';
import { createContactMarks } from '../render/contact_marks.js';
import { visibleTo } from '../sim/vision.js';
import { hqGap } from '../sim/hq.js';

const HIT_RADIUS_PX = 28; // as the sandbox (main.js)
const DOUBLE_TAP_MS = 350;
const START_VIEW_WIDTH = 130; // metres, as the sandbox's opening view
const SETTLE_S = 0.6; // seconds of drawing after the last message outside play
const NO_SHAPE = { length: 8, width: 8, height: 4 }; // a kind this page does not know (an older page): drawn as a box of this size

const CLIENT_DEFAULTS = RULES_DEFAULTS; // taken once, before any published diff changes RULES (createOnline may run again; the journey's hangar may have applied one first)

/**
 * @param {object} level
 * @param {object} stage
 * @param {object} terrain
 * @param {Map} models the tank models (main.js loadTankModels)
 * @param {object} wear the wear map
 * @param {{focus(x, z, width): void, requestRender(): void, keepView?: boolean, playBot?: boolean, url?: string, preset?: string,
 *   levelName?: string, storage?: Storage | null, moveTo?: (href: string) => void, audio?: object | null, cues?: object | null}} env
 *   preset: the quality preset's name, for the size of the combat effects (combat_view.js FX_SCALE);
 *   levelName: the level folder this page loaded; storage: for the remembered level choice;
 *   moveTo: opens the page on another level (location.replace); audio: the sound (src/audio/engine.js),
 *   unlocked by the first tap (the journey's, or the map's) and handed the same events as the combat view;
 *   turnView(side | null): the view from behind that side's start, or an onlooker's;
 *   hints: the first-match hints model (ui/hints.js), fed per frame and by taps
 *   cues: the interface cues (src/audio/cues.js): a sound and a haptic for taps, orders, a refusal, point and
 *   tank events, the last minute and the end card; held: the app's live update holds Play from the start (a broken
 *   server bundle found before this ran; platform/live_update.js), see also play.holdPlay()
 */
export function createOnline(level, stage, terrain, models, wear, {
  focus, requestRender, keepView = false, playBot = false, difficulty, url = gameSocketUrl(location), preset,
  bases = null, levelName = null, storage = defaultStorage(), moveTo = (href) => location.replace(href), audio = null, cues = null, hints = null,
  held = false, turnView = () => {},
  inView = null, // (x, z) -> true when the world point is on screen: an attack alert (#280) shows only for what is not
  host = null, // the player journey's (#267, main.js): its screens and socket in place of ours, and it decides on a reload
}) {
  const seatView = createSeatView(turnView); // the view from behind the own start (#226): turned once when the seat is known
  const syncRules = createRulesSync(RULES, CLIENT_DEFAULTS); // the server's published values, applied before the match's first message is used

  const arrived = arrival(location.href);
  if (arrived.cleanHref) { try { history.replaceState(history.state, '', arrived.cleanHref); } catch { /* keep the address */ } }
  const tanks = createTankView(stage, level, models, { terrain, buildings: () => structures, preset });
  stage.scene.add(tanks.group);
  const kinds = new Map(); // id -> kind, for the combat view's flashes and shells and the guns' sounds: filled by the scene sync, before it hands out a frame's events
  const sides = new Map(); // unit id -> side, kept as `kinds`: a Condor's truck may be gone when its drone lands (the battle log)
  const knownKind = (id) => kinds.get(id), kindOf = (id) => knownKind(id) ?? 'light';
  const combat = createCombatView(stage, level, { terrain, wear, kindOf: knownKind, preset, partsOf: tanks.wreckParts });
  const beamList = []; // the Geckos' beams drawn this frame (#349)
  const condorMarks = createCondorMarks(level, terrain.uniforms); // a Condor's reach, route and target (#375)
  stage.scene.add(condorMarks.group);
  const strikeMarks = createStrikeMarks(terrain.uniforms); // a Vulture's strips (#437)
  stage.scene.add(strikeMarks.group);
  const contactMarks = createContactMarks(level); // what an Owl's radar finds, and the enemy's Owl (#390)
  stage.scene.add(contactMarks.group);
  const drones = createDroneView(stage, models); // the Kestrels' drones in the air (issue #263): only those the server sends this seat
  const aircraft = createAirstrikeView(stage, models, (x, z) => sampleHeight(level, x, z)); // the Vultures (#437): everybody's
  stage.scene.add(combat.group);
  const sync = createSceneSync({ wear, combat, tanks, audio, kindOf, kinds, onEvents: cues ? (events) => { if (seated()) cues.onEvents(events, side); } : null });
  let lastFrame = 0; // the last drawn frame's time (ms), for the launcher's turn rate
  const selection = createSelection({ hitRadiusPx: HIT_RADIUS_PX, doubleTapMs: DOUBLE_TAP_MS });
  const view = createOnlineView({ adapt: true });
  const fade = createUnitFade(); // enemies fade in when first seen (render/unit_fade.js)
  tanks.setFade(fade.alphaOf);
  const nowS = () => performance.now() / 1000;
  // Placed buildings (story 09): the known ones (the snapshot's, with their shapes), the build sheet, placement mode.
  const structView = createStructureView(level, stage, terrain);
  stage.scene.add(structView.group);
  let structures = [];
  let selStructure = null, wantKind = null, penv = null; // wantKind: a card picked, the outline starts in the next frame (it needs the page's grid); penv: the screen (main.js)
  let placeMatch = null; // set below
  const spot = createPlacing({ level, check: (kind, x, z, dir, connect) => canPlace(placeMatch, side, kind, x, z, dir, { connect }) });
  const placeScreen = createPlaceScreen(spot, structView);
  let gridKey = null, pristine = null, gridChanged = false;
  placeMatch = { level, nav: null, structures: [], tanks: [] }; // what canPlace reads on the page (it runs no match)
  const withShape = (s) => ({ ...s, ...(STRUCTURES[s.kind] ?? NO_SHAPE), ...{ x: s.x, z: s.z } });
  // Issue #118: the buildings with their shape, rebuilt only when the view hands out a new object for one (a message brought it);
  // between messages the same object stays and only `built` and `hp` (the view's easing, online_view.js) are copied. One array, reused.
  const shaped = new Map(), shapedOut = [], routeUnits = []; // id -> {src, o}
  const NO_STRUCTURES = [];
  function shapedStructures(list) {
    shapedOut.length = 0;
    for (const s of list) {
      let e = shaped.get(s.id);
      if (!e) { e = { src: null, o: null }; shaped.set(s.id, e); }
      if (e.src !== s) { e.src = s; e.o = withShape(s); }
      else { e.o.built = s.built; e.o.hp = s.hp; }
      shapedOut.push(e.o);
    }
    if (shaped.size > list.length) { const live = new Set(list.map((s) => s.id)); for (const id of shaped.keys()) if (!live.has(id)) shaped.delete(id); }
    return shapedOut;
  }

  let side = null;
  let matchId = null; // the match of the last full state
  let state = null; // the lobby state of the last welcome
  let playHeld = held; // the app's live update holds Play (a broken server bundle, or "Updating…"): a seat is refused
  let connected = false;
  let away = false; // J08j on the battle page alone (?journey=0): watching after 60 s without a connection; cleared by the next welcome
  let joining = false;
  let rematch = null;
  let result = null;
  let units = [];
  const selUnits = []; // the selected tanks, for the options bar, reused every frame
  let tracks = view.log, scorch = [], craters = [];
  let hud = null; // the match HUD (main.js sets play.hud)
  let settleUntil = 0;
  let focusedSide = null;
  let holdView = keepView; // ?view: no camera move until the first match state has come
  let choice = isLevel(levelName) ? levelName : readLevelChoice(storage) ?? DEFAULT_LEVEL; // the level a seat asks for
  let matchLevel = null; // the welcome's level: the match's, once somebody tapped Play
  let loading = false; // on the way to the match's level
  let endChoice = null; // the end screen's level choice (the next match's level this player asks for)
  let nextLevel = null; // the 'ended' welcome's nextLevel: decided by the first rematch ask

  const overlay = (host?.overlay ?? ((asks) => createLobbyMark(asks, { autoPlay: playBot })))({ // #283: no start screen; the journey, or a page for tools
    onPlay: () => join(playBot ? 'playBot' : 'play'), // ?bot=now: [Enter the arena] asks for the computer too
    onPlayBot: () => join('playBot'),
    onRematch: askRematch,
    onChoose: chooseLevel,
  });

  /** [Enter the arena] ('play') or [Play the computer] ('playBot'). */
  function join(type) {
    if (playHeld) return;
    audio?.unlock(); // the tap is a user gesture: phones allow audio from here on
    if (client.send({ type, level: choice, ...(type === 'playBot' && DIFFICULTIES.includes(difficulty) && { difficulty }) })) { joining = true; client.keepAwake(); showLobby(); }
  }

  /**
   * An island card on the start screen, or a level button on the end screen. On the start
   * screen the background island follows the card: the page moves there (the loading screen
   * of task 09, then the start screen over the new island); remembered on this device.
   */
  function chooseLevel(name) {
    if (!isLevel(name)) return;
    writeLevelChoice(storage, name);
    if (state === 'ended') { endChoice = name; showLobby(); return; }
    choice = name;
    if (name !== levelName && matchLevel === null && !joining) {
      loading = true;
      showLobby();
      try { moveTo(levelHref(location.href, name)); } catch (err) {
        console.warn('could not open the page on the chosen island:', err);
        loading = false;
      }
    }
    showLobby();
  }

  /**
   * The settings sheet's [Leave match] (polish task 13): {type: 'leave'} gives up this player's
   * seat (server/lobby.js `leave`: against a person the computer takes the side over and the
   * match goes on and this player cannot return to it; alone, or against the computer, the
   * lobby is cleared). The welcome that answers brings the start screen back.
   * @returns {'sent' | 'not-seated' | 'offline'} 'not-seated': the seat was gone already (the
   *   lobby reset meanwhile); 'offline': the message could not be sent
   */
  function leave() {
    if (!seated()) return 'not-seated';
    if (!client.send({ type: 'leave' })) return 'offline';
    cues?.fadePhrases();
    joining = false;
    rematch = null;
    showLobby();
    return 'sent';
  }
  const lobbyListeners = []; // main.js: the settings sheet's Leave row follows the lobby (seated or not)
  const profileStore = createProfileStore(); // issue #109: this player's name and avatar, sent in every hello
  let players = null; // the welcome's [side 0, side 1] {name, avatar} | null (issue #109), null before one

  function askRematch() {
    if (playHeld) return;
    audio?.unlock(); // a user gesture, as [Play]
    cues?.fadePhrases(); // the end phrase fades out, it is not cut
    const level = nextLevel ?? endChoice;
    if (!client.send(isLevel(level) ? { type: 'rematch', level } : { type: 'rematch' })) return;
    client.keepAwake(); // the tap is a user gesture; the wake lock may have timed out on the end screen
    if (side === 0 || side === 1) { rematch = rematch ? [...rematch] : [false, false]; rematch[side] = true; }
    showLobby();
  }

  const seated = () => side === 0 || side === 1;
  const inMatch = () => seated() && (state === 'playing' || state === 'ended');
  function showLobby() {
    const endLocked = nextLevel !== null;
    const shownEnd = endLocked ? nextLevel : endChoice;
    const shown = away ? 'idle' : state; // #280: the player went to the start screen from a lost connection (J08j); it stays so until the next welcome
    overlay.set({
      connected, state: shown, joining, side, rematch, result, endHud: !!hud, levels: LEVELS, choice, locked: matchLevel !== null, matchLevel, loading,
      endChoice: shownEnd, endLocked, held: playHeld, profile: profileStore.get(),
    });
    syncMatchHud(hud, { seated: seated() && !away, state: shown, side, rematch, connected }); // also puts an old end card away
    for (const fn of lobbyListeners) fn();
    const asked = seated() && !!rematch?.[side];
    syncEndChoice(hud, state === 'ended' && seated() ? endChoices({ levels: LEVELS, endChoice: shownEnd, endLocked, asked, connected }) : null, chooseLevel);
    requestRender();
  }

  /** The camera to the own base, or to the own tanks when given. */
  function focusOwn(ownTanks) {
    if (!seated()) return;
    focusedSide = side;
    seatView(side); // also under ?view, which fixes only the focus and the width
    if (holdView) return;
    const mine = (ownTanks ?? []).filter((t) => t.side === side);
    const p = mine.length
      ? { x: mine.reduce((a, t) => a + t.x, 0) / mine.length, z: mine.reduce((a, t) => a + t.z, 0) / mine.length }
      : openingFocus(level, side, START_VIEW_WIDTH);
    if (!p) return;
    focus(p.x, p.z, START_VIEW_WIDTH);
  }

  /** The Play card held (the app's live update): greyed and refused until the page reloads. */
  function holdPlay() {
    if (playHeld) return;
    playHeld = true;
    showLobby();
  }
  /** appReload's arguments (platform/live_update.js) for a redeploy or (`outdated`) a server on another protocol. */
  const appUpdate = (outdated) => ({
    getLobbyState: () => state, notice: (text) => showUpdateNotice(document, text), closeSocket: () => client.close(), holdPlay, outdated,
  });

  const client = (host?.connect ?? connectGame)({
    url,
    level: levelName,
    token: arrived.token,
    resume: () => view.cursor, // a reconnect into the same match gets only the track stamps made while away (issue #114)
    profile: () => profileStore.get(),
    onLevel(name, { token, stored } = {}) { // the match is on another island: open the page there (see the header)
      if (!isLevel(name)) { console.warn(`the server's level ${name} is not one this page knows`); return false; }
      loading = true;
      showLobby();
      try {
        moveTo(levelHref(location.href, name, { token: stored ? null : token }));
      } catch (err) {
        console.warn('could not open the page on the match\'s level:', err);
        loading = false;
        showLobby();
        return false;
      }
      return true;
    },
    onRestart() { // a redeploy: new files, and the old match is gone; in the app the new files are a live update
      if (host?.onRestart) { host.onRestart(); return; }
      if (isApp()) appReload(appUpdate(false)).catch((err) => console.warn('live update:', err)); else location.reload();
    },
    onOutdated() { // a server on another protocol (issue #32, net/outdated.js): reload at most once a minute, else a visible [Reload]
      if (host?.onOutdated) { host.onOutdated(); return; }
      if (isApp()) { appReload(appUpdate(true)).catch((err) => console.warn('live update:', err)); return; } // the app: the server's new bundle, else "Updating…" (platform/live_update.js)
      let storage = null;
      try { storage = sessionStorage; } catch { /* private mode */ }
      outdatedAction({ storage, nowMs: Date.now(), doc: document, reload: () => location.reload() });
    },
    onConnection(open) {
      connected = open;
      showLobby();
    },
    onWelcome(msg) {
      away = false;
      syncRules(msg);
      side = msg.side ?? null;
      players = Array.isArray(msg.players) ? msg.players : null;
      if (msg.state === 'ended' && state !== 'ended') endChoice = isLevel(msg.level) ? msg.level : levelName; // the current level pressed
      state = msg.state ?? null;
      nextLevel = state === 'ended' && isLevel(msg.nextLevel) ? msg.nextLevel : null;
      rematch = msg.rematch ?? null;
      matchLevel = msg.level ?? null;
      joining = false;
      if (!inMatch() && view.hasMatch) { // the match is gone (the lobby reset, no seat, or Leave match): nothing of it stays on the start screen
        view.clear(); result = null;
        leavePlacement(); structView.reset(); bases?.reset(); combat.reset(); selStructure = null; gridKey = null; // the fires of a fallen HQ go with it (#355)
        selection.clear(); tanks.setSelection([]);
      }
      if (!view.hasMatch) setViewer(side); // a battle still on screen keeps its colours until the new one is there (onFull): a rematch may change the sides (#481)
      if (seated() && side !== focusedSide) focusOwn(null);
      else seatView(side); // the seat is gone (Leave match): an onlooker's view; or taken again
      showLobby();
    },
    onFull(msg) {
      syncRules(msg);
      matchId = msg.match ?? null;
      const { newMatch, lost } = view.applyFull(msg, nowS());
      if (lost) { client.reconnect(); return; } // stamps that do not follow on from the kept log: ask again, without a cursor
      setViewer(side);
      buyArgs.loadout = msg.loadout ?? null; // #271: the units this seat may buy (journey battles); none: every unit
      if (msg.looks || looksOn) { looksOn = !!msg.looks; import('../render/battle_looks.js').then((m) => m.applyLooks(msg.looks ?? null, requestRender)); } // #275: only a journey battle sends looks
      settleUntil = nowS() + SETTLE_S;
      if (newMatch) {
        selection.clear();
        tanks.setSelection([]);
        if (holdView) holdView = false; // ?view kept until now; later matches start at the base again
        else focusOwn(msg.tanks.map((a) => ({ side: a[1], x: a[3], z: a[4] })));
      }
      requestRender();
    },
    onSnap(msg) {
      view.applySnap(msg, nowS());
      settleUntil = nowS() + SETTLE_S;
      requestRender();
    },
    onRefused(msg) {
      if (msg.place) { // a placement the server refused: placement mode again, the outline where it stood, with the reason
        cues?.fire('refused');
        if (STRUCTURES[msg.place] && placeMatch.nav) { spot.start(msg.place, msg.x, msg.z, msg.dir, nowS(), isExtension(msg.place)); spot.refused(msg.reason, stateNow()); }
        requestRender();
        return;
      }
      if (msg.buy && msg.reason === 'loadout') flash('Not in your loadout'); // #271: a tile the panel hides; only a stale page gets here
      if (msg.buy) { cues?.fire('refused'); requestRender(); return; } // a buy the server refused: no point to mark
      if (msg.drone) { cues?.fire('refused'); kestrel.refused(msg.reason); if (msg.x !== undefined) tanks.showOrder({ x: msg.x, z: msg.z, ok: false }); requestRender(); return; } // issue #263
      if (msg.launch || msg.load) { cues?.fire('refused'); if (msg.launch) condor.refused(msg.reason); else if (hasDrones(kinds.get(msg.load))) kestrel.notLoaded(msg.reason); else condor.notLoaded(msg.reason); if (msg.x !== undefined) tanks.showOrder({ x: msg.x, z: msg.z, ok: false }); requestRender(); return; } // issue #375
      if (msg.strike) { cues?.fire('refused'); vulture.refused(msg.reason); requestRender(); return; } // issue #437
      if (msg.contact) { owl.refused(msg.reason); requestRender(); return; } // a missile at a radar contact (issue #390)
      cues?.fire('refused'); // the move cue played at the tap; the server's answer comes later
      hints?.event('refused');
      if (msg.x !== undefined) tanks.showOrder({ x: msg.x, z: msg.z, ok: false });
      requestRender();
    },
  });

  const showSelection = () => tanks.setSelection(selection.ids());
  // First-match hints (ui/hints.js): on while this player plays a running match; the model is fed once per frame.
  let hinting = false;
  const hintSelect = (ids) => { if (hints && ids.length) hints.event(ids.length === 1 ? 'select' : 'selectMany'); };
  function hintFrame(now, viewRect, matchT) {
    const on = state === 'playing' && seated() && view.hasMatch && !result;
    if (on !== hinting) { hinting = on; if (on) { opening.reset(); hints.start(); } else hints.stop(); }
    if (on && hints.busy) {
      const ground = groundEvent(units, side, level); // no sight, or up a hill
      if (ground) hints.event(ground);
      const g = opening.update({ units, structures, side, build, selected: selection.has, hqNet: (powerNow.read(known, side, nowS()), powerNow.hq), owl: owl.guide });
      hints.frame(now, selection.count(), enemyInView(units, side, viewRect), matchT, g);
    }
  }
  const barItems = Array.from({ length: BAR_MAX }, () => ({ x: 0, y: 0, fill: 1, tone: 'ok', rank: 0, bar: true }));
  const hudArgs = { time: 0, side: 0, result: null, stats: null, score: null, lead: null, hq: [null, null], hqHit: false, buildingHit: null }; // reused every frame
  let events = [], newMatch = false, matchT = 0, rest = false; // the last frame's, for the edge markers and the sounds
  const shotAt = new Map(); // unit id -> match time of its last shot event (issue #262: the "Hidden" sign waits out a Viper's reveal)
  let money = [0, 0];
  let build = null; // the own side's build queues by building (online_view.js)
  const yard = { side: 0, build: null }; // bases.update: the own HQ's build record
  const buyArgs = { money: 0, rate: 0, side: 0, units: null, build: null, levels: {}, loadout: null }; // reused every frame
  let looksOn = false; // #275: the sides wear the looks of a journey battle (full.looks)
  const doors = new Map(); // the garage doors wanted open (doors.js doorWanted), reused every frame
  const known = { structures: [] }; // the known buildings as structures.js and power.js read them from a match
  /** The own finished building of `kind` on the picture, or null. */
  const own = (kind) => finishedOf(known, side, kind);
  /** Whether the HQ menu has a tile for `kind`: a hall only when it makes something of the loadout, or stands already (J08ak). */
  const offered = (kind) => !isExtension(kind) || hallOffered(kind, buyArgs.loadout, known.structures, side);
  const flash = (text) => hints?.event('refusal', text); // a refusal in words
  const powerNow = createPowerSampler(), opening = createOpening();
  const comesNow = (kind) => comes(structures, side, kind);
  /**
   * The open menu (story 15): the kind of the selected own building that makes units ('hq': the build sheet, #294), or null.
   */
  const menu = () => {
    if (spot.active || wantKind || !seated() || state !== 'playing' || result || !view.hasMatch || selStructure === null) return null;
    const kind = structures.find((k) => k.id === selStructure)?.kind;
    return kind && isProducer(kind) ? kind : null;
  };
  const _buy = { state: 'short', fill: 0 };
  const _v = new THREE.Vector3();

  /** Placement mode ends (no cost): the sheet and the ghost go away. */
  function leavePlacement() {
    placeScreen.ended(performance.now());
    spot.stop(); wantKind = null;
    structView.setGhost(null);
  }

  /** The ids of the felled pines that are down at the view's time `f.t` (their fall of RULES.trees.fallTime is over). */
  const fallenIds = (f) => (f.felled ?? []).filter((e) => e.t + RULES.trees.fallTime <= f.t).map((e) => e.id);

  /** The page's own grid for canPlace, built once (prewarm, so that the first outline does not wait for it). */
  function placeGrid() {
    if (!placeMatch.nav) { placeMatch.nav = buildNavGrid(level); pristine = Float32Array.from(placeMatch.nav.baseSpeed); }
  }

  /** While placing: the page's grid in step with the known buildings, for canPlace. */
  function placementFrame(f) {
    placeGrid();
    placeMatch.structures = structures; placeMatch.tanks = units;
    const down = fallenIds(f); // the pines felled by tanks and shells that are down (issue #33): their ground is open
    const key = structures.map((k) => k.id).join() + '|' + down.join();
    if (key !== gridKey) { gridKey = key; syncPlacementGrid(placeMatch.nav, pristine, structures, level, down); gridChanged = true; }
  }

  const _smoke = [], _hurt = [];
  const maxHpOf = (kind, s) => structureMaxHp(s);
  /** The units that may smoke, and 2 or 3 roof points per damaged building (health_bars.js smokePoints). */
  function smokeUnits(list) {
    if (!structures.length) return list;
    smokePoints(structures, maxHpOf, _hurt);
    _smoke.length = 0;
    for (const u of list) _smoke.push(u);
    for (const p of _hurt) _smoke.push(p);
    return _smoke;
  }

  const missingOf = (kind) => { const need = STRUCTURES[kind]?.needs; return missingFor(kind, need && !comesNow(need) ? need : null); }; // what it needs standing or rising
  const costOf = (kind) => placeTerms(known, side, kind).cost;
  const liveOfKind = (kind) => capCount(structures, side, kind); // counts the whole cap group (both turret kinds)
  /** What an order's refusal depends on, now (placing.js orderState): the refusal goes when the money is back. */
  const stateNow = () => orderState((money[side] ?? 0) >= costOf(spot.kind), liveOfKind(spot.kind) < capOf(spot.kind), !missingOf(spot.kind));
  const _card = { state: 'ready', note: '' };

  /** The health bars over damaged tanks (main.js gives play.bars), as the sandbox's. */
  function drawBars(camera, size) {
    if (!play.bars || !camera || !size) return;
    if (result) { play.bars.update(barItems, 0); return; } // decided: the picture is the explosion's
    let n = 0;
    for (const s of structures) { // placed buildings: damaged or building up, or without power (health_bars.js buildingBar)
      const look = n < BAR_MAX ? buildingBar(s, side) : null;
      if (!look) continue;
      _v.set(s.x, sampleHeight(level, s.x, s.z) + s.height + 2, s.z).project(camera);
      if (_v.z > 1 || _v.z < -1) continue;
      const x = ((_v.x + 1) / 2) * size.width, y = ((1 - _v.y) / 2) * size.height;
      if (x < 0 || x > size.width || y < 0 || y > size.height) continue;
      const it = barItems[n++];
      it.x = x; it.y = y; it.rank = 0; // the slot may have held a ranked unit's (issue #169)
      Object.assign(it, look);
    }
    for (const u of units) {
      if (n >= BAR_MAX) break;
      const it = barItems[n];
      it.progress = null; it.wide = false; it.tag = null; // the slot may have held a building's
      it.tag = hiddenTag(u, side, revealedBy(u, shotAt.get(u.id), matchT)); // issue #262: an own Viper set up and not revealed by a shot shows "Hidden", also at full health
      if (!unitBarInto(u, it) && !it.tag) continue; // fill, tone and rank (issue #169) straight into the slot
      const c = tanks.centreOf(u.id);
      if (!c) continue;
      _v.set(c.x, c.y + (BAR_ABOVE[u.kind] ?? BAR_ABOVE.light), c.z).project(camera);
      if (_v.z > 1 || _v.z < -1) continue;
      const x = ((_v.x + 1) / 2) * size.width, y = ((1 - _v.y) / 2) * size.height;
      if (x < 0 || x > size.width || y < 0 || y > size.height) continue;
      it.x = x; it.y = y;
      n++;
    }
    play.bars.update(barItems, n);
    if (play.symbols?.live) { _symCamera = camera; _symSize = size; play.symbols.draw(units, null, symbolPlace); } // #260: `units` is only what the side sees (no ghosts, no hidden enemy)
  }
  let _symCamera = null, _symSize = null;
  /** The bar's screen point of unit `u` for the unit symbols (the same point the bar uses). */
  const symbolPlace = (u, o) => {
    const c = tanks.centreOf(u.id);
    if (!c) return false;
    _v.set(c.x, c.y + (BAR_ABOVE[u.kind] ?? BAR_ABOVE.light), c.z).project(_symCamera);
    if (_v.z > 1 || _v.z < -1) return false;
    o.x = ((_v.x + 1) / 2) * _symSize.width; o.y = ((1 - _v.y) / 2) * _symSize.height;
    return o.x >= 0 && o.x <= _symSize.width && o.y >= 0 && o.y <= _symSize.height;
  };

  // The Condor's button and plan (#375, ui/condor.js), as the sandbox's.
  const sightOf = { level, tanks: null, structures: null, drones: null }; // what vision.js reads of a match
  /** As bomber.js maySeePlace, on what the page knows; the server decides. */
  function seesPlace(x, z) {
    sightOf.tanks = units; sightOf.structures = structures; sightOf.drones = flying;
    return visibleTo(sightOf, side, x, z) || structures.some((s) => s.side !== side && hqGap(s, x, z) <= 1e-6);
  }
  const condor = createCondor({
    level, visible: seesPlace, launch: (o) => play.launch(o), load: (id) => play.load(id), front: (own) => baseOf(level, 1 - own), cue: (name) => cues?.fire(name), notice: (text) => flash(text), refusedAt: tanks.showOrder,
  });
  // The Vulture's button and strip (#437, ui/vulture.js), as the sandbox's.
  const vulture = createVulture({ level, visible: seesPlace, send: (o) => play.strike(o), cue: (name) => cues?.fire(name), notice: (text) => flash(text) });
  let flying = []; // the drones of the last frame
  // The Kestrel's button, its taps and its marks (#396, #397, ui/kestrel.js), as the sandbox's.
  const kestrel = createKestrel({
    send: (o) => play.drone(o), load: (id) => play.load(id), front: (own) => baseOf(level, 1 - own), cue: (name) => cues?.fire(name), notice: (text) => flash(text), refusedAt: tanks.showOrder,
  });
  tanks.showAims(kestrel.aims);
  // The Owl's contacts, the order on one and what the small map shows (#390, ui/owl.js), as the sandbox's. The server answers a refusal.
  const owl = createOwl({
    level, send: (ids, x, z) => (client.send({ type: 'attackContact', ids: ids.slice(0, MAX_IDS), x, z }) ? { ok: true } : { ok: false, reason: 'offline' }),
    cue: (name) => cues?.fire(name), say: (text) => hints?.event('line', text), tapped: () => hints?.event('target'),
  });
  tanks.setReach(owl.reachOf);
  /** What the side sees now under `id`: a unit the server sends, or a building it knows. */
  const seenFoe = (id) => { if (isBuildingId(id)) { const k = structures.find((s) => s.id === id && !s.ruin); return k && { building: true, x: k.x, z: k.z, length: k.length, width: k.width }; } return units.find((u) => u.id === id && u.hp > 0); };

  const play = {
    condor, kestrel, owl, vulture,
    launchDock: null, // the cross and the tick (main.js sets it: ui/launch_dock.js)
    tanks, structView, aircraft, selection, view, client, combat,
    /**
     * What the loading screen makes ready for a battle (#415; main.js prepare, once structView.ready has settled): `once` and
     * `textures` are prewarm.js's, for every kind of unit and building there is; the placing grid is built now too.
     */
    prewarm() {
      placeGrid();
      return {
        once: [combat.group, combat.prewarmPieces(tanks.kinds), ...drones.prewarm(), ...aircraft.prewarm(), condorMarks.group, strikeMarks.group, contactMarks.group, ...structView.prewarm(), ...tanks.prewarmOnce()].filter(Boolean),
        textures: [...tanks.prewarmTextures(), ...aircraft.prewarmTextures(), ...structView.prewarmTextures()],
      };
    },
    /** The match HUD (main.js sets it): shown or put away by the lobby state from then on. */
    get hud() { return hud; },
    set hud(h) { hud = h; showLobby(); },
    /** The health bars (main.js sets them). */
    bars: null,
    /** The unit symbols when zoomed out (main.js sets them, #260). */
    symbols: null,
    /** Money and the buy buttons (main.js sets them). */
    buyPanel: null,
    /** A Condor's drone (issue #375): {target} or {x, z}, with a `bend` {x, z}; `ids` the Condors that may send it. The server answers a refusal. */
    launch(o) {
      if (!seated() || state !== 'playing' || result) return { ok: false, reason: 'offline' };
      const msg = o.target != null ? { type: 'launch', target: o.target } : { type: 'launch', x: o.x, z: o.z };
      if (o.bend) msg.bend = { x: o.bend.x, z: o.bend.z };
      if (o.ids?.length) msg.ids = o.ids.slice(0, MAX_IDS);
      const ok = client.send(msg);
      cues?.fire(ok ? 'attack' : 'refused');
      return { ok, reason: ok ? null : 'offline' };
    },
    /** A Vulture (issue #437): its strip from (x, z) in the direction `heading`. The server answers a refusal. */
    strike(o) {
      const ok = seated() && state === 'playing' && !result && client.send({ type: 'strike', x: o.x, z: o.z, heading: o.heading });
      cues?.fire(ok ? 'attack' : 'refused');
      return { ok, reason: ok ? null : 'offline' };
    },
    /** New drones for the empty Condor or Kestrel `id` (issues #375 and #396). The server answers a refusal. */
    load(id) {
      const ok = seated() && state === 'playing' && !result && client.send({ type: 'load', id });
      cues?.fire(ok ? 'buy' : 'refused');
      return { ok, reason: ok ? null : 'offline' };
    },
    /** The options bar (main.js sets it). */
    optionsBar: null,
    /** The options bar's [Deploy] (story 01): sends {type: 'deploy', ids, on}. */
    deploy(ids, on) { if (seated() && state === 'playing' && !result) cues?.fire(client.send({ type: 'deploy', ids, on }) ? 'move' : 'refused'); },
    /** A Kestrel's drone (issue #263): {target} a strike, {x, z} a watch; `ids` the Kestrels that may send it. The server answers a refusal. */
    drone(o) {
      if (!seated() || state !== 'playing' || result) return;
      const msg = o.target != null ? { type: 'drone', target: o.target } : { type: 'drone', x: o.x, z: o.z };
      if (o.ids?.length) msg.ids = o.ids.slice(0, MAX_IDS);
      const sent = client.send(msg);
      cues?.fire(sent ? (o.target != null ? 'attack' : 'move') : 'refused');
      if (o.target == null) { tanks.showOrder({ x: o.x, z: o.z, ok: sent }); return; }
      const b = foesOf(structures, side).find((k) => k.id === o.target);
      if (sent) tanks.showTarget(o.target, b && ringOf(b));
    },
    get side() { return side; },
    /** issue #109: [side 0, side 1] each seat's {name, avatar} or null (the latest welcome's), null before one. */
    get players() { return players; },
    /** issue #109: this player's own {name, avatar} (stored on the device). */
    get profile() { return profileStore.get(); },
    /** issue #109: a new name or avatar: stored, and sent when connected; null when invalid. */
    setProfile(p) {
      const clean = profileStore.set(p);
      if (clean) { client.send({ type: 'profile', profile: clean }); showLobby(); }
      return clean;
    },
    get state() { return state; },
    /** The live tanks for the engine sounds (main.js soundscape): null outside a match, and once nothing moves any more after it (#355). */
    get engineUnits() { return inMatch() && view.hasMatch && !rest ? units : null; },
    inSight: { units: [], drones: [], flights: [] }, // for the Condors' sounds (#375): what the server shows this side
    /** For the edge markers (main.js markFrame), as the sandbox's: the last frame's tanks and events, and the side
     *  to mark for (null unless this player plays a running match). */
    get units() { return units; },
    /** The placed buildings this side knows of, for the edge markers. */
    get structures() { return structures; },
    /** What the battle left (#454, behind the result): the buildings (`ruin`: a destroyed one), the burnt-out spots of units, the craters. */
    get marks() { return { structures, scorch, craters }; },
    /** The build sheet and placement controls (main.js sets them: ui/build_mode.js). */
    buildMode: null,
    /** Opens the building menu `which` (a building that makes units, when this side has it) or closes it (null), story 15. */
    openMenu(which) {
      if (!seated() || state !== 'playing' || result || spot.active || wantKind) return;
      selStructure = which ? own(which)?.id ?? null : null;
      if (selStructure !== null && selection.count()) { selection.clear(); showSelection(); }
      requestRender();
    },
    powerHud: null, // the power readout (main.js sets it: ui/mule_hud.js createPowerHud)
    /** A tile of the HQ's menu: placement mode for `kind` (every kind, the extensions too: #400) when it can be had now, else the refused cue. */
    buildPick(kind) {
      if (!seated() || state !== 'playing' || result) return;
      if (cardStateInto(kind, money[side] ?? 0, liveOfKind(kind), _card, missingOf(kind), costOf(kind)).state !== 'ready') { cues?.fire('refused'); return; }
      wantKind = kind; selStructure = null;
      cues?.fire('button');
      requestRender();
    },
    /** [Build]: sends the placement; the server's refusal brings placement mode back (onRefused). */
    buildConfirm() {
      if (!spot.active) return;
      if (!spot.confirmable()) { cues?.fire('refused'); requestRender(); return; } // the full check; its reason stands beside the outline
      const sent = client.send({ type: 'place', kind: spot.kind, x: spot.fp.x, z: spot.fp.z, dir: spot.fp.dir });
      cues?.fire(sent ? 'move' : 'refused');
      if (sent) leavePlacement(); else spot.refused('offline', stateNow());
      requestRender();
    },
    /** [Turn] and the R key: a quarter turn. */
    buildTurn() { if (spot.turn()) cues?.fire('button'); requestRender(); },
    /** The screen for placing (ui/placing.js env), set by main.js. */
    set env(e) { penv = e; },
    /** The outline is grabbed / dragged / let go (input/gestures.js claim). */
    placeDown(x, y) { return !!penv && spot.down(x, y, penv); },
    placeMove(x, y) { if (penv) { spot.move(x, y, penv); requestRender(); } },
    placeUp() { spot.up(); },
    /** [Cancel]: placement mode ends, no cost. */
    buildCancel() { leavePlacement(); requestRender(); },
    /** A tap at (x, y) at `now` ms that falls on the place of the bar that has just gone is not a tap on the map (true: ignore it). */
    placeSwallow(x, y, now) { return placeScreen.swallows(x, y, now); },
    get events() { return events; },
    /** #384, for the speed record: the battle on screen for this seat (also after its result), and its result; else null. */
    get battleId() { return seated() && view.hasMatch && (state === 'playing' || state === 'ended') ? matchId : null; },
    get battleResult() { return result; },
    /** True when the last frame began a new match (tank ids repeat: the markers start over). */
    get newMatch() { return newMatch; },
    /** Whether this page holds a seat (the settings sheet shows [Leave match] only then). */
    get seated() { return seated(); },
    leave,
    /** The lobby state of the last welcome, or null before one (the app's live update switches only outside a match). */
    get lobbyState() { return joining ? 'waiting' : state; },
    /** The socket is open right now (#280: the lost-connection question of J08j). */
    get connected() { return connected; },
    /** The app's live update: hold the Play card (a broken server bundle). */
    holdPlay,
    /** Closes the game's socket for good (the app's live update, before the WebView reloads into a new bundle). */
    closeSocket() { client.close(); },
    /** `fn` runs after every lobby change (a welcome, the connection, a tap). */
    onLobbyChange(fn) { lobbyListeners.push(fn); },
    /** J08j (old page): watching in place of the battle until the next welcome (a reconnect attempt must not draw the battle again). */
    goAway() { away = true; showLobby(); },
    get away() { return away; },
    /** For the battle log: the match seconds elapsed, and a unit's kind by id (undefined: never seen). */
    get matchTime() { return matchT; },
    unitKind(id) { return kinds.get(id); },
    unitSide(id) { return sides.get(id); },
    /** For the battle log: the side while in a match, also after its result; null outside one. */
    get logSide() { return state === 'playing' && seated() && view.hasMatch ? side : null; },
    get markSide() { return state === 'playing' && seated() && view.hasMatch && !result ? side : null; },
    /** The opening view: none of its own (the level's, until the side is known). */
    startView() { return null; },
    busy() { return state === 'playing' || combat.filming || nowS() < settleUntil || tanks.animating || drones.animating || aircraft.animating || structView.animating || !!bases?.animating || fade.fading || !!stage.treesFalling?.(); },
    /** True while only ambient animation (smoke, fire) runs: drawn at ANIM_FPS, not every frame. */
    ambient() { return combat.active; },
    /** One drawn frame: `view` {x, z, radius}; `size` {width, height} CSS px (for the health bars). */
    frame(time, viewRect, camera, size) {
      const f = view.frame(nowS());
      tracks = f.tracks; scorch = f.scorch; craters = f.craters;
      const dt = lastFrame ? Math.min((time - lastFrame) / 1000, 0.1) : 0; lastFrame = time;
      sync.apply(f); // wear map, effects, craters, scorch (online_view.js createSceneSync)
      stage.setTreeFalls?.(f.felled, f.t); // the felled pines fall at the view's time (issue #33); a new match stands them up again
      rest = f.rest;
      if (f.result !== result) {
        result = f.result;
        if (result && selection.count()) { selection.clear(); showSelection(); } // no orders any more
        showLobby();
        if (result) host?.onResult?.(result, side);
      }
      units = f.units;
      events = f.events; newMatch = f.newMatch; matchT = f.clock;
      if (f.newMatch) shotAt.clear();
      for (const e of events) if (e.type === 'shot' && e.id !== undefined) shotAt.set(e.id, f.t);
      if (f.newMatch) sides.clear(); // as `kinds` in the scene sync: ids repeat in a rematch
      for (const u of units) sides.set(u.id, u.side);
      routeUnits.length = 0;
      for (const u of units) if (selection.has(u.id)) routeUnits.push(u);
      tanks.showRoutes(routeUnits);
      if (f.newMatch) { fade.reset(); structView.reset(); bases?.reset(); leavePlacement(); selStructure = null; gridKey = null; }
      structures = known.structures = shapedStructures(f.structures ?? NO_STRUCTURES);
      if (selStructure !== null && !structures.some((k) => k.id === selStructure && !k.ruin)) selStructure = null; // it fell
      doorWanted(units, doors);
      structView.update(structures, selStructure, dt, doors);
      structView.dress(combat, camera); // steam, lamps and falls of the Plants and HQ extensions (issue #234)
      bases?.onEvents(events); // an HQ's shot snaps its launcher onto the target and kicks it
      yard.side = side; yard.build = build?.hq ?? null;
      bases?.update(structures, dt, doors, units, yard);
      bases?.dress(combat); // the fall of an HQ (#255)
      structView.onEvents(events); // a turret's shot kicks its head
      const canBuild = seated() && state === 'playing' && !f.result;
      if (!canBuild && (spot.active || wantKind)) leavePlacement();
      if (!canBuild) selStructure = null;
      if (spot.active || wantKind) {
        placementFrame(f);
        if (wantKind) { // a tile was tapped: the outline appears
          const at = outlineStart(placeMatch, side, wantKind);
          spot.start(wantKind, at.x, at.z, at.dir, nowS(), at.hold);
          wantKind = null;
        }
      }
      structView.setGhost(spot.active ? spot.fp : null, side ?? 0);
      if (spot.active && gridChanged) { gridChanged = false; spot.recheck(); }
      if (spot.active) spot.syncRefusal(stateNow());
      placeScreen.frame(nowS(), penv, play.buildMode);
      const shownMenu = menu();
      play.buildMode?.update({ open: shownMenu === 'hq', placing: spot.kind ?? wantKind, money: f.money?.[side] ?? 0, live: liveOfKind, missing: missingOf, cost: costOf, offered });
      const drawn = fade.update(units, inMatch() && !f.result && seated() ? side : null, dt, null, events); // the server sends no hidden enemy
      if (!f.result) for (const g of f.ghosts) drawn.push(g); // the remembered ones under the fog (story 14): drawn only, never tapped or counted
      kestrel.frame(units, canBuild ? side : null, f.orders, f.aimed, f.ghosts, seenFoe);
      if (f.newMatch) owl.reset();
      owl.frame({ units, side: canBuild ? side : null, events, t: f.t, selected: selection.has });
      contactMarks.update(owl.look);
      tanks.update(drawn, 1, viewRect, f.t);
      play.inSight.units = units; play.inSight.drones = f.drones ?? [];
      drones.update(play.inSight.drones, nowS());
      if (f.newMatch) aircraft.reset();
      play.inSight.flights = f.aircraft ?? [];
      aircraft.update(play.inSight.flights, nowS(), dt, camera);
      if (play.strikes) { // the column's buttons (#378): what the server says of each own truck
        flying = f.drones ?? [];
        if (f.newMatch) { play.strikes.disarm(); vulture.reset(); } // ids repeat
        condor.frame(units, canBuild ? side : null, flying);
        if (play.strikes.update('condor', condor.button(money[side] ?? 0))) play.barChanged = true;
        vulture.frame(canBuild ? side : null, f.strike, f.flights);
        if (play.strikes.update('vulture', vulture.button(buyArgs.loadout, client.connected))) play.barChanged = true;
        if (play.launchDock.set(condor.plan ? 'condor' : vulture.plan ? 'vulture' : null)) play.barChanged = true;
        condorMarks.update(condor.look);
        strikeMarks.update(vulture.look);
        for (const e of events) if (e.type === 'launchDropped' && e.side === side) condor.dropped(); else if (e.type === 'droneDropped' && e.side === side) kestrel.refused(e.reason);
        if (play.strikes.update('drone', kestrel.button(money[side] ?? 0))) play.barChanged = true;
      }
      combat.update(rest ? null : f.shells, f.t, undefined, camera, rest || !hud ? null : smokeUnits(units), rest ? null : beamsInto(units, structures, (x, z) => sampleHeight(level, x, z), beamList, f.drones), f.drones, f.aircraft); // units: only what the side sees, so no smoke from the fog
      if (hud && inMatch() && view.hasMatch && viewerSide() === side) { // not while the last battle is on screen and the seat is the next one's
        const news = told(events); // without what happened after the result (#355)
        hudArgs.time = f.clock; hudArgs.side = side; hudArgs.players = players; hudArgs.result = f.result; hudArgs.stats = f.stats; hudArgs.hqHit = ownHqHit(news, side); hudArgs.buildingHit = ownBuildingHit(news, side, structures); hudArgs.news = workshopNews(news, side);
        if (!(fallAfter(f.result) > 0)) hqLeftInto(hudArgs.hq, structures); // an HQ that only falls after the result keeps its meter
        hudArgs.attacks = ownAttacks(news, side, structures, inView); // #280: only what is out of view
        hudArgs.score = f.score; hudArgs.lead = leadIn(news); // #356
        if (hud.update(hudArgs)) play.barChanged = true;
        hints?.hold(hud.alerting); // a new hint waits while an attack is announced
        if (hud.moments.fired) cues?.fire('hq_hit'); // J08f: sound and a buzz for the alert, per building at most every 10 s
        if (hud.moments.led) cues?.fire('lead'); // J08x
      }
      money = f.money; build = f.build;
      if (play.optionsBar) {
        selUnits.length = 0;
        if (seated()) for (const u of units) if (selection.has(u.id)) selUnits.push(u);
        const sel = selStructure === null ? null : structures.find((k) => k.id === selStructure && k.side === side);
        const line = sel && !isProducer(sel.kind);
        if (line) selUnits.push({ ...sel, building: true }); // a selected own turret: its line (a building that makes units has its menu, story 15)
        if (play.optionsBar.update(selUnits, money[side] ?? Infinity, line ? structureStatus(sel, null, networkOf(known, sel)) : '')) play.barChanged = true; // an edge-marker keep-out changed (main.js markFrame)
      }
      if (play.buyPanel && seated()) {
        buyArgs.money = f.money[side]; buyArgs.rate = f.rate[side]; buyArgs.factor = moneyFactor(f.clock); buyArgs.side = side; buyArgs.units = units; buyArgs.build = build; levelsInto(buyArgs.levels, own);
        const open = menu(), s = open && own(open); // story 15: the open menu and its header
        buyArgs.menu = open; buyArgs.status = !s ? '' : open === 'hq' ? hqStatus(known.structures, side) : structureStatus(s, build?.[open], networkOf(known, s)); // issue #295: the HQ's line is the power sum
        buyArgs.options = s ? optionButtons([{ ...s, building: true }]) : [];
        play.buyPanel.update(buyArgs);
      }
      if (play.powerHud && seated()) play.powerHud.update(result || state !== 'playing' ? null : powerNow.read(known, side, nowS()));
      if (hints) hintFrame(time, viewRect, f.t);
      if (cues && inMatch() && view.hasMatch) cues.clock(f.clock, f.result, side); // the last minute, and the end phrase
      drawBars(camera, size);
    },
    /** After a lost WebGL context: the wear map draws the whole track log again. */
    restoreContext() { wear.restampAll(tracks); },
    /** [Rematch] on the end screen. */
    rematch: askRematch,
    /** A tap (as the sandbox's): select, or order the selected tanks at once. */
    tap(x, y, now, project, ground) {
      if (!seated() || state !== 'playing') return;
      if (spot.active) { // placement mode: a tap puts the outline there, whether it fits or not (the squares say why)
        if (ground && placeMatch.nav) spot.tapAim(ground.x, ground.z);
        return;
      }
      if (wantKind) return;
      const foes = result ? [] : foesOf(structures, side); // enemy buildings: attack targets, the base as one
      const all = units.concat(foes);
      const screen = new Map();
      const bScreen = (k) => project({ x: k.x, y: sampleHeight(level, k.x, k.z) + k.height / 2, z: k.z }, Math.max(k.length, k.width) / 2);
      for (const u of all) {
        if (u.building) { screen.set(u.id, partDisc(u, x, y, bScreen)); continue; } // the base: the part of it under the tap
        const p = tanks.centreOf(u.id);
        screen.set(u.id, p ? project({ x: p.x, y: p.y + 1.3, z: p.z }, tanks.lengthOf(u.id) / 2) : null);
      }
      const lost = result ? [] : kestrel.lost(); // enemies just gone into the fog (#397)
      for (const g of lost) { const p = tanks.centreOf(g.id); screen.set(g.id, p ? project({ x: p.x, y: p.y + 1.3, z: p.z }, tanks.lengthOf(g.id) / 2) : null); }
      // An armed strike button takes the tap (#378), as in the sandbox: before an own building is selected.
      if (!result && this.strikes?.tap({ x, y, units: all, side, screenOf: (u) => screen.get(u.id), ground, lost })) return;
      // An own finished building under the tap (and no own unit on it): selected (its outline and bar), the unit selection dropped.
      const hitAt = (p) => p && Math.hypot(p.x - x, p.y - y) <= p.r;
      const tapped = units.some((u) => u.side === side && hitAt(screen.get(u.id))) ? null : structures.find((k) => k.side === side && !k.ruin && hitAt(bScreen(k)));
      if (tapped && !result) {
        selStructure = selStructure === tapped.id ? null : tapped.id;
        if (selection.count()) { selection.clear(); showSelection(); }
        cues?.fire('button');
        return;
      }
      selStructure = null;
      const visibleIds = units.filter((u) => screen.get(u.id)?.onScreen).map((u) => u.id);
      const r = selection.tap({ x, y, units: all, side, screenOf: (u) => screen.get(u.id), visibleIds, ground, now, lost, contact: owl.contactAt(x, y, project) });
      if (!r) return;
      if (r.contact) owl.fire(r.contact); // selected Vipers: a missile at what the radar found (#390)
      if (r.lost) { kestrel.lostTap(r.lost); return; } // selected Kestrels only: the tap meant that enemy
      if (r.select) { showSelection(); cues?.select(r.select); hintSelect(r.select); }
      if (r.move) {
        const sent = client.send({ type: 'move', ids: r.move.ids, x: r.move.x, z: r.move.z });
        cues?.fire(sent ? 'move' : 'refused'); // at the tap, not when the server answers
        hints?.event(sent ? 'move' : 'refused');
        tanks.showOrder({ x: r.move.x, z: r.move.z, ok: sent }); // before any answer; 'refused' adds the red ring
      }
      if (r.strike) this.drone({ target: r.strike.target, ids: r.strike.ids }); // a selected Kestrel: a drone dives on it (issue #263)
      if (r.attack) {
        if (client.send({ type: 'attack', ids: r.attack.ids, target: r.attack.target })) {
          cues?.fire('attack'); hints?.event('attack');
          const aim = all.find((u) => u.id === r.attack.target), line = aim && tooCloseText(r.attack.ids, aim, all); // #346: a Viper, Beetle or Heron ordered at a target inside its minimum range
          if (line) hints?.event('tooClose', line);
          tanks.showTarget(r.attack.target, aim?.building && ringOf(aim)); // round the whole base (#385)
        }
        else {
          cues?.fire('refused'); // not sent (connection lost): the red ring on the target, as for a move
          hints?.event('refused');
          const t = all.find((u) => u.id === r.attack.target);
          if (t) tanks.showOrder({ ...(t.building ? ringOf(t) : { x: t.x, z: t.z }), ok: false });
        }
      }
    },
    /**
     * A buy button: sends {type: 'buy', kind} when the picture says it can buy (the buy cue at once,
     * as a move's); otherwise, or when it could not be sent, the refused cue. The server may
     * still refuse (a blocked spawn spot): then its answer gives the refused cue.
     */
    buy(kind) {
      if (!seated() || state !== 'playing' || result) return;
      const levels = levelsInto(buyArgs.levels, own);
      if (isLocked(kind, levels, ownedOf(kind, units, side, build))) { cues?.fire('refused'); return; } // story 06, 01 (one Scorpion): the reason is on the button
      const queued = build?.[KINDS[kind].buyAt]?.queue.length ?? 0;
      const bought = buyStateInto(money[side], liveOf(units, side) + pendingOf(build), kind, _buy, queued, levels).state;
      const ok = bought === 'ready' && client.send({ type: 'buy', kind });
      cues?.fire(ok ? 'buy' : 'refused');
      if (bought === 'short') cues?.voice?.say('funds_low'); // not enough money (the other refusals explain themselves on the button)
    },
    /** Nothing selected: no unit, no own building (a strike button is armed, #457). Local only: orders given go on. */
    deselect() {
      selStructure = null;
      selection.clear();
      showSelection();
    },
    /** A dragged rectangle {x0, y0, x1, y1}: selects own tanks whose centre is in it (local only). */
    box(r, project) {
      if (!seated() || state !== 'playing') return;
      const res = selection.box({ ...r, units, side, screenOf: (u) => { const p = tanks.centreOf(u.id); return p && project({ x: p.x, y: p.y + 1.3, z: p.z }, 0); } });
      if (res) { selStructure = null; showSelection(); cues?.select(res.select); hintSelect(res.select); } // a box closes the building menu (story 15)
    },
  };
  overlay.set({ connected, state, joining, side, rematch, result, endHud: false, levels: LEVELS, choice, locked: false, matchLevel, loading, profile: profileStore.get() }); // no frame request yet: main.js is still setting up
  return play;
}
