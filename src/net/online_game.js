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
// - Picture: online_view.js turns the snapshots into units, shells, wrecks, craters, track
//   stamps, clock, result and events, interpolated 100 ms behind (interp.js), and
//   this file hands them to tank_view.js (update with alpha 1, showRoutes for the selected,
//   setWrecks), the wear map (stampNew; restampAll after a full state, which also follows a
//   reconnect), the combat view (render/combat_view.js), the match HUD (ui/match_hud.js) and
//   the health bars (ui/health_bars.js); main.js reads units, events and markSide for the edge markers.
// - Orders: a tap with a selection sends move or attack at once and the ring shows at once
//   (white for a move, amber on an attacked tank; red at once, at the point or on the attacked
//   tank, when the order could not be sent); a 'refused' answer draws the red ring at the
//   refused point. A buy button sends {type: 'buy', kind} (task 17) when the snapshot's money
//   and tanks say it can buy; a refused buy has only the refused cue.
// - Money and the building menu (ui/buy_panel.js, main.js sets play.buyPanel): fed every frame from
//   the newest snapshot's money and rate for this player's side. Story 15: a tap on the own HQ (selStructure its id)
//   or the own Workshop opens its menu (menu()); a tap on the ground, a unit, [✕] or Escape closes it.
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
// - Combat view (createCombatView(stage, level, {terrain, wear, kindOf}), as the sandbox's):
//   every frame onEvents(the due events, 'crater' ones included: it stamps them into the wear
//   map), update(shells, t, undefined, camera) with t the render time in match seconds (what a
//   shell's t0 counts in), no shells once there is a result.
// - Craters (online_view.js createSceneSync, as wrecks): the combat view's ledger stamps each crater once, from the events
//   and from syncCraters(the snapshot's list), which runs after every full state and whenever
//   the list grows (a snapshot pushed out of online_view's queue hands out no events, but its
//   craters are in the list). A new match (a rematch, or the first full state) clears the wear
//   map (wear.clear: tracks and craters) and resets the combat view (smoke, shells, ring and
//   the ledger) before the new state is drawn. A reconnect into the same match keeps the wear
//   map's craters: restampAll replays the full state's track log with them in place, and
//   syncCraters adds the ones made while away.
// - Wrecks: tanks.setWrecks(the snapshot's wrecks) every frame (a no-op while the ids are the
//   same); a new match empties them first (wreck ids repeat across matches). A wreck from
//   before a reconnect does not smoke (its 'destroyed' event was not seen).
// - Match HUD: main.js sets play.hud (createMatchHud) and play.bars (createHealthBars).
//   hud.update({time: t, side, players, result, hq, hqHit}) with `time` the elapsed match time, `hq` the
//   HQs' hit points among the known structures (match_hud.js hqLeftInto). Shown only
//   to a seated player while playing or at the end; otherwise play_overlay.js syncMatchHud
//   puts its end screen away (an old result must not cover [Play] after the lobby reset), and
//   it gives the end screen's [Rematch] its "Waiting…" state once this player asked.
// - Health bars: unitBarInto(unit, out) decides which tanks get one (damaged, or ranked: issue #169), as in the sandbox.
// Spray is not drawn online: it needs the navigation grid's mud on the client.
// - The Workshop (story 06): the buy panel gets the own queues by building (build) and those buildings' levels; a tap on a locked buy button flashes
//   [Build] (no Workshop) or selects the Workshop (one of too low a level), so [Upgrade · 200] shows in the options bar. A selected
//   own Workshop feeds the options bar (Upgrade, and its line: what it builds, or the upgrade's progress); [Upgrade] sends
//   {type: 'upgrade'} (a refusal answers {type: 'refused', upgrade}). Its doors roll from doorWanted's per-building flags.

import * as THREE from 'three';
import { createTankView } from '../render/tank_view.js';
import { createCombatView } from '../render/combat_view.js';
import { createDroneView } from '../render/drone_view.js';
import { pickDroneTap } from '../ui/drone_button.js';
import { blackoutRefusal, droneRefusal } from '../ui/help.js';
import { createBlackoutView, darkSide, markDark } from '../render/blackout_view.js';
import { batState, pickBat } from '../ui/blackout_button.js';
import { unitBarInto, hiddenTag, revealedBy, smokePoints, BAR_MAX, BAR_ABOVE } from '../ui/health_bars.js';
import { createSelection } from '../input/selection.js';
import { anyAuto, enemyInView, groundEvent } from '../ui/hints.js';
import { ownHqHit } from '../ui/moments.js';
import { createSeatView, openingFocus } from '../render/view_yaw.js';
import { sampleHeight } from '../world/level.js';
import { createOptionsBar } from '../ui/options_bar.js';
import { createMuleHud } from '../ui/mule_hud.js';
import { REFUSALS, buildingTag, comes, createOpening, createPowerSampler, isMule, muleCounts, muleHeader, pickMule, startLine, workingInto } from '../ui/mule_ui.js';
import { createCableTool } from '../ui/cable_tool.js';
import { cableAction, cableAt } from '../ui/cable_tap.js';
import { buyStateInto, liveOf, pendingOf } from '../ui/buy_panel.js';
import { RULES } from '../sim/rules.js';
import { KINDS } from '../sim/kinds.js';
import { createRulesSync, RULES_DEFAULTS } from './rules_sync.js';
import { connectGame, defaultStorage } from './client.js';
import { gameSocketUrl, isApp } from '../platform/app.js';
import { appReload } from '../platform/live_update.js';
import { showUpdateNotice } from '../platform/update_notice.js';
import { onOutdated as outdatedAction } from './outdated.js';
import { createOnlineView, createSceneSync } from './online_view.js';
import { createUnitFade } from '../render/unit_fade.js';
import { createLobbyMark, endChoices, syncEndChoice, syncMatchHud } from '../ui/play_overlay.js';
import { hqLeftInto, workshopLeftInto } from '../ui/match_hud.js';
import { LEVELS, DEFAULT_LEVEL, arrival, isLevel, levelHref, readLevelChoice, writeLevelChoice } from './levels.js';
import { createStructureView } from '../render/structure_view.js';
import { createCableView } from '../render/cable_view.js';
import { createCableFeed } from '../render/cable_feed.js';
import { cablePreview, networkOf } from '../sim/power.js';
import { upgradeCostAt } from '../sim/structures.js';
import { createPlacing, orderState, powerKey } from '../ui/placing.js';
import { createPlaceScreen } from '../ui/place_screen.js';
import { baseOf } from '../sim/match.js';
import { MAX_IDS, decodePlanned } from './protocol.js';
import { STRUCTURES, everHq, footprint, capCount, canPlace, capOf, finishedOf, frontDir, placeTerms, syncPlacementGrid } from '../sim/structures.js';
import { buildNavGrid } from '../world/navgrid.js';
import { cardStateInto, missingFor } from '../ui/build_mode.js';
import { ownBuildingHit, workshopNews, ownAttacks } from '../ui/moments.js';
import { doorWanted } from '../sim/doors.js';
import { structureMaxHp } from '../sim/structures.js';
import { optionButtons, setBays, structureStatus } from '../ui/options_bar.js';
import { isLocked, isProducer, levelsInto, ownedOf } from '../ui/buy_panel.js';
import { createProfileStore } from '../ui/profile_store.js';

const HIT_RADIUS_PX = 28; // as the sandbox (main.js)
const DOUBLE_TAP_MS = 350;
const START_VIEW_WIDTH = 130; // metres, as the sandbox's opening view
const SETTLE_S = 0.6; // seconds of drawing after the last message outside play
const AHEAD = 12; // metres in front of the own Mule (or the start point) the outline first appears (#235)
const POWER_EVERY = 0.15; // seconds between looks at what the cable of an outline depends on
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
  focus, requestRender, keepView = false, playBot = false, url = gameSocketUrl(location), preset,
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
  const kinds = new Map(); // id -> kind, for the combat view's flashes and the guns' sounds
  const kindOf = (id) => kinds.get(id) ?? 'light';
  const combat = createCombatView(stage, level, { terrain, wear, kindOf, preset });
  const drones = createDroneView(stage, models); // the Kestrels' drones in the air (issue #263): only those the server sends this seat
  const blackoutView = createBlackoutView(terrain.uniforms), bats = { count: 0, ready: 0, wait: 0, bats: [] }, aimBats = { bats: null }; // the Bats' rings (issue #264)
  stage.scene.add(blackoutView.mesh);
  combat.setWelds(tanks.welds); // a Mule's torch sparks while it builds (#241)
  stage.scene.add(combat.group);
  const sync = createSceneSync({ wear, combat, tanks, audio, kindOf, onEvents: cues ? (events) => { if (seated()) cues.onEvents(events, side); } : null });
  let lastFrame = 0; // the last drawn frame's time (ms), for the launcher's turn rate
  const selection = createSelection({ hitRadiusPx: HIT_RADIUS_PX, doubleTapMs: DOUBLE_TAP_MS });
  const view = createOnlineView();
  const fade = createUnitFade(); // enemies fade in when first seen (render/unit_fade.js)
  tanks.setFade(fade.alphaOf);
  const nowS = () => performance.now() / 1000;
  // Placed buildings (story 09): the known ones (the snapshot's, with their shapes), the build sheet, placement mode.
  const structView = createStructureView(level, stage, terrain);
  stage.scene.add(structView.group);
  const cables = createCableView(level), cableFeed = createCableFeed(cables); // the power cables (issue #234)
  stage.scene.add(cables.group);
  let structures = [];
  let selStructure = null, wantKind = null, penv = null; // wantKind: a card picked, the outline starts in the next frame (it needs the page's grid); penv: the screen (main.js)
  let placeMatch = null; // set below
  const spot = createPlacing({ level, check: (kind, x, z, dir, connect) => canPlace(placeMatch, side, kind, x, z, dir, { connect, planned: plannedFps }),
    cable: (kind, fp, whole) => cablePreview(placeMatch, side, kind, fp, plannedFps, whole), cost: (kind) => costOf(kind) });
  const placeScreen = createPlaceScreen(spot, structView);
  let gridKey = null, pristine = null, gridChanged = false;
  placeMatch = { level, nav: null, structures: [], cables: [], tanks: [], wrecks: [] }; // what canPlace and cablePreview read on the page (it runs no match)
  const withShape = (s) => ({ ...s, ...(STRUCTURES[s.kind] ?? NO_SHAPE), ...{ x: s.x, z: s.z } });
  // Issue #118: the buildings with their shape, rebuilt only when the view hands out a new object for one (a message brought it);
  // between messages the same object stays and only `built` and `hp` (the view's easing, online_view.js) are copied. One array, reused.
  const shaped = new Map(), shapedOut = [], routeUnits = []; // id -> {src, o}
  const NO_STRUCTURES = [];
  // The own ordered places as footprints, made again only when the server's list (the same array until it changes) is another.
  let plannedFrom = null, plannedFps = NO_STRUCTURES;
  const plannedFootprints = (list, result) => {
    if (!list || result) return NO_STRUCTURES;
    if (list !== plannedFrom) { plannedFrom = list; plannedFps = decodePlanned(level, list); }
    return plannedFps;
  };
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
  let state = null; // the lobby state of the last welcome
  let playHeld = held; // the app's live update holds Play (a broken server bundle, or "Updating…"): a seat is refused
  let connected = false;
  let away = false; // J08j on the battle page alone (?journey=0): watching after 60 s without a connection; cleared by the next welcome
  let joining = false;
  let rematch = null;
  let result = null;
  let units = [];
  let wrecks = []; // the picture's wrecks, for taps
  const selUnits = []; // the selected tanks, for the options bar, reused every frame
  let tracks = view.log;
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
    if (client.send({ type, level: choice })) { joining = true; client.keepAwake(); showLobby(); }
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
  let cablesSeen = 0, powerSeen = '', powerAt = 0; // counts the cable lists the server sent; placing.js powerKey of the last check (issue #234)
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
      if (isApp()) appReload(appUpdate(false)); else location.reload();
    },
    onOutdated() { // a server on another protocol (issue #32, net/outdated.js): reload at most once a minute, else a visible [Reload]
      if (host?.onOutdated) { host.onOutdated(); return; }
      if (isApp()) { appReload(appUpdate(true)); return; } // the app: the server's new bundle, else "Updating…" (platform/live_update.js)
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
        leavePlacement(); structView.reset(); cableFeed.reset(); bases?.reset(); selStructure = null; gridKey = null;
        selection.clear(); tanks.setSelection([]);
      }
      if (seated() && side !== focusedSide) focusOwn(null);
      else seatView(side); // the seat is gone (Leave match): an onlooker's view; or taken again
      showLobby();
    },
    onFull(msg) {
      syncRules(msg);
      const { newMatch, lost } = view.applyFull(msg, nowS());
      if (lost) { client.reconnect(); return; } // stamps that do not follow on from the kept log: ask again, without a cursor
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
        if (STRUCTURES[msg.place] && placeMatch.nav) { spot.start(msg.place, msg.x, msg.z, msg.dir, nowS()); spot.refused(msg.reason, stateNow()); }
        requestRender();
        return;
      }
      if (msg.join || msg.mend) { cues?.fire('refused'); flash((msg.join ? REFUSALS.join : REFUSALS.mend)[msg.reason] ?? 'That cannot be done'); requestRender(); return; } // issue #236: no ring, no "No route there"
      if (msg.buy && msg.reason === 'loadout') flash('Not in your loadout'); // #271: a tile the panel hides; only a stale page gets here
      if (msg.buy || msg.upgrade) { cues?.fire('refused'); requestRender(); return; } // a buy or upgrade the server refused: no point to mark
      if (msg.blackout !== undefined) { cues?.fire('refused'); flash(blackoutRefusal(msg.reason)); if (msg.x !== undefined) tanks.showOrder({ x: msg.x, z: msg.z, ok: false }); requestRender(); return; } // issue #264
      if (msg.drone) { cues?.fire('refused'); flash(droneRefusal(msg.reason)); if (msg.x !== undefined) tanks.showOrder({ x: msg.x, z: msg.z, ok: false }); requestRender(); return; } // issue #263
      if (msg.repair || msg.upgradeMule) { cues?.fire('refused'); flash(msg.reason === 'bay' ? 'Needs a repair bay' : msg.reason === 'money' ? 'Not enough money' : msg.reason === 'done' ? 'Already upgraded' : 'That cannot be done'); requestRender(); return; } // issue #242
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
    if (on && hints.remaining() > 0) {
      const ground = groundEvent(units, side, level); // no sight, or up a hill
      if (ground) hints.event(ground);
      const g = opening.update({ units, structures, planned: plannedFps, side, build, selected: selection.has, hqNet: (powerNow.read(known, side, nowS()), powerNow.hq) });
      hints.frame(now, selection.count(), enemyInView(units, side, viewRect), wrecks.length > 0, anyAuto(units, side), matchT, g);
    }
  }
  const barItems = Array.from({ length: BAR_MAX }, () => ({ x: 0, y: 0, fill: 1, tone: 'ok', rank: 0, bar: true }));
  const hudArgs = { time: 0, side: 0, result: null, units: null, stats: null, hq: [null, null], hqHit: false, buildingHit: null, ws: [null, null] }; // reused every frame
  let events = [], newMatch = false, matchT = 0; // the last frame's, for the edge markers
  const shotAt = new Map(); // unit id -> match time of its last shot event (issue #262: the "Hidden" sign waits out a Viper's reveal)
  let money = [0, 0];
  let build = null; // the own side's build queues by building (online_view.js)
  const yard = { side: 0, build: null }; // bases.update: the own HQ's build record
  const buyArgs = { money: 0, rate: 0, side: 0, units: null, build: null, levels: {}, loadout: null }; // reused every frame
  let looksOn = false; // #275: the sides wear the looks of a journey battle (full.looks)
  const doors = new Map(); // the garage doors wanted open (doors.js doorWanted), reused every frame
  const known = { structures: [], cables: [] }; // the known buildings and runs of cable as structures.js and power.js read them from a match
  /** The own finished building of `kind` on the picture, or null. */
  const own = (kind) => finishedOf(known, side, kind);
  const tool = createCableTool(); // the Cable tile (issue #236)
  let notice = '', noticeUntil = 0; // a refusal in words, for a few seconds
  const flash = (text) => { notice = text; noticeUntil = nowS() + 3.5; };
  const working = new Set(), _mc = { total: 0, free: 0 }, powerNow = createPowerSampler(), opening = createOpening();
  const comesNow = (kind) => comes(structures, plannedFps, side, kind);
  const selectedUnits = () => units.filter((u) => u.side === side && u.hp > 0 && selection.has(u.id));
  const muleSelection = () => selectedUnits().every(isMule);
  const ownBuildings = () => structures.filter((k) => k.side === side && !k.ruin);
  /**
   * The open menu (story 15, issue #236): 'start' while the side has no HQ standing, rising or ordered and the selection is empty or only Mules (the one large
   * HQ tile and why nothing else can be bought); 'mule' while only Mules are selected (the buildings and the Cable tile); else the kind of the selected own
   * building that makes units, or null.
   */
  const menu = () => {
    if (spot.active || wantKind || !seated() || state !== 'playing' || result || !view.hasMatch) return null;
    if (selStructure === null) {
      if (!comesNow('hq') && muleSelection()) return 'start';
      return selectedUnits().length && muleSelection() ? 'mule' : null;
    }
    const kind = structures.find((k) => k.id === selStructure)?.kind;
    return kind && isProducer(kind) ? kind : null;
  };
  const _buy = { state: 'short', fill: 0 };
  const _v = new THREE.Vector3();

  /** Placement mode ends (no cost): the sheet and the ghost go away. */
  function leavePlacement() {
    placeScreen.ended(performance.now());
    spot.stop(); wantKind = null; tool.cancel();
    structView.setGhost(null);
  }

  /** The ids of the felled pines that are down at the view's time `f.t` (their fall of RULES.trees.fallTime is over). */
  const fallenIds = (f) => (f.felled ?? []).filter((e) => e.t + RULES.trees.fallTime <= f.t).map((e) => e.id);

  /** While placing: the page's grid in step with the known buildings and wrecks, for canPlace. */
  function placementFrame(f) {
    if (!placeMatch.nav) { placeMatch.nav = buildNavGrid(level); pristine = Float32Array.from(placeMatch.nav.baseSpeed); }
    if (placeMatch.cables !== known.cables) { placeMatch.cables = known.cables; cablesSeen++; }
    placeMatch.structures = structures; placeMatch.tanks = units; placeMatch.wrecks = f.wrecks;
    const down = fallenIds(f); // the pines felled by tanks and shells that are down (issue #33): their ground is open
    const key = structures.map((k) => k.id).join() + '|' + f.wrecks.map((w) => `${w.id}@${w.x},${w.z}`).join() + '|' + down.join();
    if (key !== gridKey) { gridKey = key; syncPlacementGrid(placeMatch.nav, pristine, structures, f.wrecks, level, down); placeMatch.navS = null; gridChanged = true; } // navS: the grid without wrecks (salvage.js), made again for the next cable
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

  const missingOf = (kind) => { const need = STRUCTURES[kind]?.needs; return missingFor(kind, need && !comesNow(need) ? need : null, units, side); }; // the HQ ordered or rising is enough (jobs.js orderBuild); a turret needs an upgraded Mule (issue #242)
  const costOf = (kind) => placeTerms(known, side, kind).cost;
  const liveOfKind = (kind) => capCount(structures, side, kind); // counts the whole cap group (both turret kinds)
  /** What an order's refusal depends on, now (placing.js orderState): the refusal goes when the money is back. */
  const stateNow = () => orderState((money[side] ?? 0) >= costOf(spot.kind), liveOfKind(spot.kind) < capOf(spot.kind), !missingOf(spot.kind), units.some((u) => u.side === side && u.kind === 'salvage' && u.hp > 0));
  const _card = { state: 'ready', note: '' };

  /** The health bars over damaged tanks (main.js gives play.bars), as the sandbox's. */
  function drawBars(camera, size) {
    if (!play.bars || !camera || !size) return;
    workingInto(units, side, working);
    let n = 0;
    for (const s of structures) { // placed buildings: damaged, building up or upgrading
      const max = structureMaxHp(s) || s.hp;
      const tag = buildingTag(s, side, working); // "Paused", "No power" (issue #236)
      if (n >= BAR_MAX || s.ruin || !(max > 0) || (s.hp >= max && !(s.upgrade > 0 && s.side === side) && !tag)) continue;
      _v.set(s.x, sampleHeight(level, s.x, s.z) + s.height + 2, s.z).project(camera);
      if (_v.z > 1 || _v.z < -1) continue;
      const x = ((_v.x + 1) / 2) * size.width, y = ((1 - _v.y) / 2) * size.height;
      if (x < 0 || x > size.width || y < 0 || y > size.height) continue;
      const it = barItems[n++];
      it.x = x; it.y = y; it.fill = Math.max(0, Math.min(1, s.hp / max)); it.tone = s.hp / max < 0.3 ? 'critical' : 'ok';
      it.progress = s.built < 1 ? s.built : s.upgrade > 0 && s.side === side ? s.upgrade : null; // construction, or the upgrade (story 06)
      it.rank = 0; it.bar = true; it.wide = s.kind === 'hq'; it.tag = tag; // the slot may have held a ranked unit's (issue #169)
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
    if (play.symbols?.live && !result) { _symCamera = camera; _symSize = size; play.symbols.draw(units, null, symbolPlace); } // #260: `units` is only what the side sees (no ghosts, no hidden enemy)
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

  const play = {
    tanks, structView, selection, view, client, combat,
    /** The match HUD (main.js sets it): shown or put away by the lobby state from then on. */
    get hud() { return hud; },
    set hud(h) { hud = h; showLobby(); },
    /** The health bars (main.js sets them). */
    bars: null,
    /** The unit symbols when zoomed out (main.js sets them, #260). */
    symbols: null,
    /** Money and the buy buttons (main.js sets them). */
    buyPanel: null,
    /** The options bar (main.js sets it). */
    optionsBar: null,
    /** The options bar's Automatic: sends {type: 'auto', ids, on}. */
    auto(ids, on) { if (seated() && state === 'playing' && !result) cues?.fire(client.send({ type: 'auto', ids, on }) ? 'move' : 'refused'); },
    /** The options bar's Upgrade (story 06): sends {type: 'upgrade'} when the picture says it can pay, else the refused cue. */
    upgrade() {
      if (!seated() || state !== 'playing' || result) return;
      const ok = (money[side] ?? 0) >= upgradeCostAt(own('workshop')?.level ?? 0) && client.send({ type: 'upgrade' }); // level 1: Upgrade, level 2: Rocket rack (story 01)
      cues?.fire(ok ? 'button' : 'refused');
    },
    /** The options bar's [Deploy] (story 01): sends {type: 'deploy', ids, on}. */
    deploy(ids, on) { if (seated() && state === 'playing' && !result) cues?.fire(client.send({ type: 'deploy', ids, on }) ? 'move' : 'refused'); },
    /** The options bar's Repair: sends {type: 'repair', ids}. */
    repair(ids) { if (seated() && state === 'playing' && !result) cues?.fire(client.send({ type: 'repair', ids }) ? 'move' : 'refused'); },
    upgradeMule(ids) { if (seated() && state === 'playing' && !result) cues?.fire(client.send({ type: 'upgradeMule', ids }) ? 'move' : 'refused'); }, // issue #242
    /** A Bat's blackout at (x, z) (issue #264): sends {type: 'blackout', id, x, z}; the server answers a refusal. */
    blackout(id, x, z) {
      if (!seated() || state !== 'playing' || result) return;
      const sent = client.send({ type: 'blackout', id, x: Math.round(x * 100) / 100, z: Math.round(z * 100) / 100 });
      cues?.fire(sent ? 'attack' : 'refused');
      tanks.showOrder({ x, z, ok: sent });
    },
    /** A Kestrel's drone (issue #263): {target} a strike, {x, z} a watch; `ids` the Kestrels that may send it. The server answers a refusal. */
    drone(o) {
      if (!seated() || state !== 'playing' || result) return;
      const msg = o.target != null ? { type: 'drone', target: o.target } : { type: 'drone', x: o.x, z: o.z };
      if (o.ids?.length) msg.ids = o.ids.slice(0, MAX_IDS);
      const sent = client.send(msg);
      cues?.fire(sent ? (o.target != null ? 'attack' : 'move') : 'refused');
      if (o.target == null) tanks.showOrder({ x: o.x, z: o.z, ok: sent }); else if (sent) tanks.showTarget(o.target);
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
    /** The live tanks for the engine sounds (main.js soundscape): null outside a running match. */
    get engineUnits() { return state === 'playing' && !result && seated() ? units : null; },
    /** For the edge markers (main.js markFrame), as the sandbox's: the last frame's tanks and events, and the side
     *  to mark for (null unless this player plays a running match). */
    get units() { return units; },
    /** The placed buildings this side knows of, for the edge markers. */
    get structures() { return structures; },
    /** The runs of cable it knows of (cable_feed.js); hook for #236. */
    get cables() { return known.cables; },
    /** The build sheet and placement controls (main.js sets them: ui/build_mode.js). */
    buildMode: null,
    /** Opens the building menu `which` (a building that makes units, when this side has it) or closes it (null), story 15. */
    openMenu(which) {
      if (!seated() || state !== 'playing' || result || spot.active || wantKind) return;
      selStructure = which ? own(which)?.id ?? null : null;
      if (selStructure !== null && selection.count()) { selection.clear(); showSelection(); }
      requestRender();
    },
    /** The Cable tile (issue #236): on, then two own buildings are joined by a Mule ({type: 'join'}). */
    cable() {
      if (!seated() || state !== 'playing' || result) return false;
      if (ownBuildings().length < 2) { cues?.fire('refused'); flash('Build two buildings first'); return false; }
      cues?.fire('button');
      return tool.toggle();
    },
    muleHud: null, // the Mule button and the power readout (main.js sets it)
    /** The Mule button: selects the Mule mule_ui.js pickMule names; its place, or null without a Mule. */
    muleJump() {
      if (!seated() || state !== 'playing' || result) return null;
      const u = pickMule(units, side, (id) => selection.has(id));
      if (!u) return null;
      selStructure = null; selection.set([u.id]); showSelection(); hintSelect([u.id]); cues?.fire('button');
      return { x: u.x, z: u.z };
    },
    /** A card: placement mode for `kind` when it can be had now, else the refused cue. */
    buildPick(kind) {
      if (!seated() || state !== 'playing' || result) return;
      if (cardStateInto(kind, money[side] ?? 0, liveOfKind(kind), _card, missingOf(kind), costOf(kind)).state !== 'ready') { cues?.fire('refused'); return; }
      wantKind = kind; selStructure = null;
      cues?.fire('button');
      requestRender();
    },
    /** [✓]: sends the placement; the server's refusal brings placement mode back (onRefused). */
    buildConfirm() {
      if (!spot.active) return;
      if (!spot.confirmable()) { cues?.fire('refused'); requestRender(); return; } // the full check; its reason is on the dock
      const ids = units.filter((u) => u.side === side && u.kind === 'salvage' && u.hp > 0 && selection.has(u.id)).map((u) => u.id).slice(0, MAX_IDS); // the selected Mules do the job; none selected: any
      const sent = client.send({ type: 'place', kind: spot.kind, x: spot.fp.x, z: spot.fp.z, dir: spot.fp.dir, ...(ids.length && { ids }) });
      cues?.fire(sent ? 'move' : 'refused');
      if (sent) leavePlacement(); else spot.refused('offline', stateNow());
      requestRender();
    },
    /** [turn] and the R key: a quarter turn. */
    buildTurn() { if (spot.turn()) cues?.fire('button'); requestRender(); },
    /** The screen for placing (ui/placing.js env), set by main.js. */
    set env(e) { penv = e; },
    /** The outline is grabbed / dragged / let go (input/gestures.js claim). */
    placeDown(x, y, type, t = nowS()) { return !!penv && spot.down(x, y, type, penv, t); },
    placeMove(x, y, t = nowS()) { if (penv) { spot.move(x, y, penv, t); requestRender(); } },
    placeUp() { spot.up(); },
    /** [✗]: placement mode ends, no cost. */
    buildCancel() { leavePlacement(); requestRender(); },
    /** A tap at (x, y) at `now` ms that falls on the place of the dock that has just gone is not a tap on the map (true: ignore it). */
    placeSwallow(x, y, now) { return placeScreen.swallows(x, y, now); },
    get events() { return events; },
    /** True when the last frame began a new match (tank ids repeat: the markers start over). */
    get newMatch() { return newMatch; },
    /** Whether this page holds a seat (the settings sheet shows [Leave match] only then). */
    get seated() { return seated(); },
    leave,
    /** The lobby state of the last welcome, or null before one (the app's live update switches only outside a match). */
    get lobbyState() { return state; },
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
    /** For the battle log: the side while in a match, also after its result; null outside one. */
    get logSide() { return state === 'playing' && seated() && view.hasMatch ? side : null; },
    get markSide() { return state === 'playing' && seated() && view.hasMatch && !result ? side : null; },
    /** The opening view: none of its own (the level's, until the side is known). */
    startView() { return null; },
    busy() { return state === 'playing' || nowS() < settleUntil || tanks.animating || drones.animating || blackoutView.animating || structView.animating || !!bases?.animating || fade.fading || !!stage.treesFalling?.(); },
    /** True while only ambient animation (smoke, fire) runs: drawn at ANIM_FPS, not every frame. */
    ambient() { return combat.active || cables.animating; },
    /** One drawn frame: `view` {x, z, radius}; `size` {width, height} CSS px (for the health bars). */
    frame(time, viewRect, camera, size) {
      const f = view.frame(nowS());
      tracks = f.tracks;
      const dt = lastFrame ? Math.min((time - lastFrame) / 1000, 0.1) : 0; lastFrame = time;
      sync.apply(f); // wear map, effects, craters, wrecks (online_view.js createSceneSync)
      stage.setTreeFalls?.(f.felled, f.t); // the felled pines fall at the view's time (issue #33); a new match stands them up again
      if (f.result !== result) { result = f.result; showLobby(); if (result) host?.onResult?.(result, side); }
      units = f.units;
      wrecks = f.wrecks;
      events = f.events; newMatch = f.newMatch; matchT = f.t;
      if (f.newMatch) shotAt.clear();
      for (const e of events) if (e.type === 'shot' && e.id !== undefined) shotAt.set(e.id, f.t);
      if (f.newMatch) kinds.clear(); // ids repeat in a rematch; the log would name a killer by an old match's kind (the combat view only reads a kind for a unit it has just been given)
      for (const u of units) kinds.set(u.id, u.kind);
      routeUnits.length = 0;
      for (const u of units) if (selection.has(u.id)) routeUnits.push(u);
      tanks.showRoutes(routeUnits);
      if (f.newMatch) { fade.reset(); structView.reset(); cableFeed.reset(); bases?.reset(); leavePlacement(); selStructure = null; gridKey = null; tool.cancel(); }
      structures = known.structures = shapedStructures(f.structures ?? NO_STRUCTURES);
      known.cables = f.cables ?? NO_STRUCTURES;
      for (const s of structures) kinds.set(s.id, s.kind); // a turret's shot flash and sound
      if (selStructure !== null && !structures.some((k) => k.id === selStructure && !k.ruin)) selStructure = null; // it fell
      doorWanted(units, doors);
      markDark(structures, f.blackouts); // issue #264: lamps out and turret heads down in a dark circle (the rings are public)
      structView.update(structures, selStructure ?? tool.first, dt, doors, units); // the first end of a cable stands out like a selected building
      structView.dress(combat, camera); // steam, lamps and falls of the Plants and Tank Works (issue #234)
      cableFeed.update(known.cables);
      cables.update(dt);
      structView.setPlanned(plannedFootprints(f.planned, f.result)); // the own ordered places no Mule has begun; the server tells the own side's only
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
        if (wantKind) { // a card was picked: the outline starts a little in front of the own Mule, the front to the enemy
          const dir = frontDir(level, side), h = dir * Math.PI / 2, mule = units.find((u) => u.side === side && u.kind === 'salvage' && u.hp > 0) ?? baseOf(level, side);
          spot.start(wantKind, mule.x + Math.cos(h) * AHEAD, mule.z + Math.sin(h) * AHEAD, dir, nowS());
          wantKind = null;
        }
      }
      structView.setGhost(spot.active ? spot.fp : null, side ?? 0);
      if (spot.active) {
        let again = gridChanged;
        if (nowS() - powerAt >= POWER_EVERY) { // a Plant came, a cable was cut: the outline's cable again
          powerAt = nowS();
          const key = powerKey(cablesSeen, structures, side, plannedFps);
          if (key !== powerSeen) { powerSeen = key; again = true; }
        }
        if (again) { gridChanged = false; spot.recheck(); }
      }
      if (spot.active) spot.syncRefusal(stateNow());
      placeScreen.frame(nowS(), penv, play.buildMode);
      const shownMenu = menu();
      if (tool.on && shownMenu !== 'mule') tool.cancel(); // the Mule was let go, or an HQ ordered meanwhile: the tool goes
      play.buildMode?.update({ open: shownMenu === 'start' || shownMenu === 'mule', start: shownMenu === 'start', cableOn: tool.on, buildings: ownBuildings().length, toolLine: nowS() < noticeUntil ? notice : tool.line, placing: spot.kind ?? wantKind, hint: !spot.touched, money: f.money?.[side] ?? 0, live: liveOfKind, missing: missingOf, cost: costOf });
      const drawn = fade.update(units, inMatch() && !f.result && seated() ? side : null, dt, null, events); // the server sends no hidden enemy
      if (!f.result) for (const g of f.ghosts) drawn.push(g); // the remembered ones under the fog (story 14): drawn only, never tapped or counted
      tanks.update(drawn, 1, viewRect);
      drones.update(f.drones ?? [], nowS());
      if (play.droneButton) { let ready = 0; if (!f.result && seated()) for (const u of units) if (u.side === side && u.drones) ready += u.drones; play.droneButton.update(ready); }
      if (play.blackoutButton) { // issue #264
        batState(!f.result && seated() ? units : NO_STRUCTURES, side, bats);
        play.blackoutButton.update(bats);
        aimBats.bats = play.blackoutButton.armed ? bats.bats : null;
        play.blackoutVeil.set(!f.result && seated() && darkSide(structures, side));
      }
      tanks.setBlackouts(f.result ? null : f.blackouts, f.t); // issue #264: a Mantis in a dark circle stops its radar, a charging Bat's coils glow (next frame)
      blackoutView.update(f.result ? null : f.blackouts, f.t, seated() ? side : null, aimBats);
      combat.update(f.result ? null : f.shells, f.t, undefined, camera, f.result || !hud ? null : smokeUnits(units)); // units: only what the side sees, so no smoke from the fog
      if (hud && inMatch() && view.hasMatch) {
        hudArgs.time = f.t; hudArgs.side = side; hudArgs.players = players; hudArgs.result = f.result; hudArgs.units = units; hudArgs.stats = f.stats; hudArgs.hqHit = ownHqHit(events, side); hudArgs.buildingHit = ownBuildingHit(events, side, structures); hudArgs.news = workshopNews(events, side); workshopLeftInto(hudArgs.ws, hqLeftInto(hudArgs.hq, structures), structures);
        hudArgs.attacks = ownAttacks(events, side, structures, inView); // #280: only what is out of view
        hud.update(hudArgs);
        if (hud.moments.fired) cues?.fire('hq_hit'); // J08f: sound and a buzz for the alert, per building at most every 10 s
      }
      money = f.money; build = f.build;
      setBays(structures.some((s) => s.side === side && s.kind === 'repairBay' && !s.ruin && s.built >= 1)); // issue #242: Repair and the Mule's Upgrade need one
      if (play.optionsBar) {
        selUnits.length = 0;
        if (seated()) for (const u of units) if (selection.has(u.id)) selUnits.push(u);
        const sel = selStructure === null ? null : structures.find((k) => k.id === selStructure && k.side === side);
        const line = sel && !isProducer(sel.kind);
        if (line) selUnits.push({ ...sel, building: true }); // a selected own turret: its line (a building that makes units has its menu, story 15)
        if (play.optionsBar.update(selUnits, money[side] ?? Infinity, line ? structureStatus(sel, null, networkOf(known, sel)) : '')) play.barChanged = true; // an edge-marker keep-out changed (main.js markFrame)
      }
      if (play.buyPanel && seated()) {
        buyArgs.money = f.money[side]; buyArgs.rate = f.rate[side]; buyArgs.side = side; buyArgs.units = units; buyArgs.build = build; levelsInto(buyArgs.levels, own);
        const open = menu(), s = open && own(open); // story 15: the open menu and its header
        buyArgs.menu = open; buyArgs.status = s ? structureStatus(s, build?.[open], networkOf(known, s)) : '';
        buyArgs.options = s ? optionButtons([{ ...s, building: true }]) : [];
        if (open === 'start') { buyArgs.status = startLine(!everHq(known, side)); buyArgs.options = []; } // issue #236
        else if (open === 'mule') muleHeader(selectedUnits(), buyArgs);
        play.buyPanel.update(buyArgs);
      }
      if (play.muleHud && seated()) play.muleHud.update(muleCounts(units, side, _mc), result || state !== 'playing' ? null : powerNow.read(known, side, nowS()));
      if (hints) hintFrame(time, viewRect, f.t);
      if (cues && inMatch() && view.hasMatch) cues.clock(f.t, f.result, side); // the last minute, and the end phrase with the end card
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
      const foes = result ? [] : structures.filter((k) => k.side !== side && !k.ruin).map((k) => ({ ...k, building: true })); // enemy buildings: attack targets
      const all = units.concat(foes);
      const screen = new Map(), wreckScreen = new Map();
      for (const u of all) {
        if (u.building) { screen.set(u.id, project({ x: u.x, y: sampleHeight(level, u.x, u.z) + u.height / 2, z: u.z }, Math.max(u.length, u.width) / 2)); continue; }
        const p = tanks.centreOf(u.id);
        screen.set(u.id, p ? project({ x: p.x, y: p.y + 1.3, z: p.z }, tanks.lengthOf(u.id) / 2) : null);
      }
      for (const w of wrecks) wreckScreen.set(w.id, project({ x: w.x, y: sampleHeight(level, w.x, w.z) + 0.6, z: w.z }, 2));
      // An own finished building under the tap (and no own unit on it): selected (its outline and bar), the unit selection dropped.
      const hitAt = (p) => p && Math.hypot(p.x - x, p.y - y) <= p.r;
      const tapped = units.some((u) => u.side === side && hitAt(screen.get(u.id))) ? null : structures.find((k) => k.side === side && !k.ruin
        && hitAt(project({ x: k.x, y: sampleHeight(level, k.x, k.z) + k.height / 2, z: k.z }, Math.max(k.length, k.width) / 2)));
      if (tool.on && !result) { // the Cable tile is on: a tap on one of the own buildings is its first or second end (issue #236)
        const end = !units.some((u) => u.side === side && hitAt(screen.get(u.id))) && structures.find((k) => k.side === side && !k.ruin
          && hitAt(project({ x: k.x, y: sampleHeight(level, k.x, k.z) + k.height / 2, z: k.z }, Math.max(k.length, k.width) / 2)));
        if (end) {
          const r = tool.tap(end.id);
          if (r?.join) {
            const ids = selectedUnits().filter(isMule).map((u) => u.id).slice(0, MAX_IDS);
            const sent = client.send({ type: 'join', a: r.join[0], b: r.join[1], ...(ids.length && { ids }) });
            cues?.fire(sent ? 'move' : 'refused');
          } else cues?.fire('button');
          return;
        }
        tool.cancel(); // a tap elsewhere puts it away; the tap itself goes on as any tap
      }
      if (tapped && !result && tapped.built < 1) { // an unfinished one: a selected Mule goes on with it (#233)
        const ids = units.filter((u) => u.side === side && u.kind === 'salvage' && selection.has(u.id)).map((u) => u.id);
        if (ids.length) { cues?.fire(client.send({ type: 'continue', id: tapped.id, ids }) ? 'move' : 'refused'); return; }
      } else if (tapped && !result) {
        selStructure = selStructure === tapped.id ? null : tapped.id;
        if (selection.count()) { selection.clear(); showSelection(); }
        cues?.fire('button');
        return;
      }
      selStructure = null;
      if (!result) { // a piece of cable: mend it, or attack it (issue #236)
        const q = (p) => project({ x: p.x, y: sampleHeight(level, p.x, p.z), z: p.z }, 0);
        const act = cableAction(cableAt(known.cables, x, y, q, all.some((u) => hitAt(screen.get(u.id))) || !!tapped), side);
        if (act?.mend) {
          const ids = selectedUnits().filter(isMule).map((u) => u.id).slice(0, MAX_IDS);
          cues?.fire(client.send({ type: 'mend', piece: act.mend, ...(ids.length && { ids }) }) ? 'move' : 'refused');
          return;
        }
        const gunners = act?.attack ? selectedUnits().filter((u) => !isMule(u)).map((u) => u.id).slice(0, MAX_IDS) : [];
        if (gunners.length) { cues?.fire(client.send({ type: 'attack', ids: gunners, target: act.attack }) ? 'attack' : 'refused'); return; }
      }
      if (this.droneButton?.armed && !result) { // [Drone], then a tap: a strike on an enemy, else a watch at the ground (issue #263)
        const pick = pickDroneTap(x, y, all, side, (u) => screen.get(u.id), ground);
        this.droneButton.disarm();
        if (pick) this.drone(pick);
        return;
      }
      if (this.blackoutButton?.armed && !result) { // [Blackout], then a tap on the ground (issue #264)
        const bat = ground ? pickBat(bats.bats, ground.x, ground.z, selection) : null;
        this.blackoutButton.disarm();
        if (bat) this.blackout(bat.id, ground.x, ground.z);
        return;
      }
      const visibleIds = units.filter((u) => screen.get(u.id)?.onScreen).map((u) => u.id);
      const r = selection.tap({ x, y, units: all, side, screenOf: (u) => screen.get(u.id), visibleIds, ground, now, wrecks, wreckScreenOf: (w) => wreckScreen.get(w.id) });
      if (!r) return;
      if (r.select) { showSelection(); cues?.select(r.select); hintSelect(r.select); }
      if (r.move) {
        const sent = client.send({ type: 'move', ids: r.move.ids, x: r.move.x, z: r.move.z });
        cues?.fire(sent ? 'move' : 'refused'); // at the tap, not when the server answers
        hints?.event(sent ? 'move' : 'refused');
        tanks.showOrder({ x: r.move.x, z: r.move.z, ok: sent }); // before any answer; 'refused' adds the red ring
      }
      if (r.salvage) {
        const sent = client.send({ type: 'salvage', ids: r.salvage.ids, wreck: r.salvage.wreck });
        cues?.fire(sent ? 'move' : 'refused');
        hints?.event(sent ? 'move' : 'refused');
        const w = wrecks.find((x) => x.id === r.salvage.wreck);
        if (w) tanks.showOrder({ x: w.x, z: w.z, ok: sent });
      }
      if (r.strike) this.drone({ target: r.strike.target, ids: r.strike.ids }); // a selected Kestrel: a drone dives on it (issue #263)
      if (r.attack) {
        if (client.send({ type: 'attack', ids: r.attack.ids, target: r.attack.target })) {
          cues?.fire('attack'); hints?.event('attack');
          const b = foes.find((k) => k.id === r.attack.target);
          if (b) tanks.showOrder({ x: b.x, z: b.z, ok: true }); else tanks.showTarget(r.attack.target);
        }
        else {
          cues?.fire('refused'); // not sent (connection lost): the red ring on the target, as for a move
          hints?.event('refused');
          const t = all.find((u) => u.id === r.attack.target);
          if (t) tanks.showOrder({ x: t.x, z: t.z, ok: false });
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
