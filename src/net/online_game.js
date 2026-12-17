// The default page: a duel against the other phone, run by the game server (server/main.js).
// createOnline gives main.js the same object as its ?sandbox (frame, tap, busy, openMenu,
// startView, restoreContext, rematch, tanks, combat, hud, bars), so the render loop, the
// gestures and the building menus work alike; there is no side switch (the server gives the side).
//
// - Connection: client.js connectGame to ws(s)://<host>/ws, reconnecting on its own; after a
//   server redeploy (close 1001) the page reloads once the server answers again.
// - Lobby: ui/play_overlay.js over the island ([Play], waiting, match in progress, the end
//   screen and [Rematch], which sends {type: 'rematch'}). [Enter the arena] sends {type: 'play'},
//   [Play the computer] {type: 'playBot'} (a closed match, server/lobby.js; the README). ?bot=now
//   makes [Enter the arena] send playBot too (a test hook).
// - Level (src/net/levels.js): under [Play] the level choice (Large / Small / Tiny), while
//   the welcome's `level` is null (nobody has tapped Play). It starts on the island this page
//   shows (`levelName`) when that is one of them, else on the device's last choice; a tap
//   remembers it (localStorage) and [Play] sends it ({type: 'play', level}). When a welcome or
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
//   the newest snapshot's money and rate for this player's side. Story 15: a tap on the own HQ (selStructure its id, -1 - side)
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
//   picture's HQ hit points (also written into the HQ footprints for taps and bars). Shown only
//   to a seated player while playing or at the end; otherwise play_overlay.js syncMatchHud
//   puts its end screen away (an old result must not cover [Play] after the lobby reset), and
//   it gives the end screen's [Rematch] its "Waiting…" state once this player asked.
// - Health bars: unitBarInto(unit, out) decides which tanks get one (damaged, or ranked: issue #169), as in the sandbox;
//   hqBarInto the two HQ bars (damaged).
// Spray is not drawn online: it needs the navigation grid's mud on the client.
// - The Workshop (story 06): the buy panel gets the own Workshop's queue (buildWs) and level; a tap on a locked buy button flashes
//   [Build] (no Workshop) or selects the Workshop (one of too low a level), so [Upgrade · 200] shows in the options bar. A selected
//   own Workshop feeds the options bar (Upgrade, and its line: what it builds, or the upgrade's progress); [Upgrade] sends
//   {type: 'upgrade'} (a refusal answers {type: 'refused', upgrade}). Its doors roll from doorWanted's per-building flags.

import * as THREE from 'three';
import { createTankView } from '../render/tank_view.js';
import { createCombatView } from '../render/combat_view.js';
import { unitBarInto, smokePoints, hqBarInto, BAR_MAX, BAR_ABOVE, HQ_BAR_ABOVE } from '../ui/health_bars.js';
import { createSelection } from '../input/selection.js';
import { enemyInView, groundEvent, haveSalvage } from '../ui/hints.js';
import { ownHqHit } from '../ui/moments.js';
import { createSeatView, openingFocus } from '../render/view_yaw.js';
import { createHqs } from '../sim/hq.js';
import { sampleHeight } from '../world/level.js';
import { createOptionsBar } from '../ui/options_bar.js';
import { buyStateInto, liveOf, pendingOf } from '../ui/buy_panel.js';
import { RULES } from '../sim/rules.js';
import { KINDS, isManual } from '../sim/kinds.js';
import { createRulesSync } from './rules_sync.js';
import { connectGame, defaultStorage } from './client.js';
import { gameSocketUrl, isApp } from '../platform/app.js';
import { appReload } from '../platform/live_update.js';
import { showUpdateNotice } from '../platform/update_notice.js';
import { onOutdated as outdatedAction } from './outdated.js';
import { createOnlineView, createSceneSync } from './online_view.js';
import { createUnitFade } from '../render/unit_fade.js';
import { createPlayOverlay, endChoices, syncEndChoice, syncMatchHud } from '../ui/play_overlay.js';
import { workshopLeftInto } from '../ui/match_hud.js';
import { LEVELS, DEFAULT_LEVEL, arrival, isLevel, levelHref, readLevelChoice, writeLevelChoice } from './levels.js';
import { createStructureView } from '../render/structure_view.js';
import { upgradeCostAt } from '../sim/structures.js';
import { STRUCTURES, capCount, canPlace, candidateHexes, footprint, missingUnlock, syncPlacementGrid } from '../sim/structures.js';
import { buildNavGrid } from '../world/navgrid.js';
import { cardStateInto } from '../ui/build_mode.js';
import { ownBuildingHit, workshopNews } from '../ui/moments.js';
import { doorWanted, newDoorFlags } from '../sim/doors.js';
import { structureMaxHp } from '../sim/structures.js';
import { optionButtons, structureStatus } from '../ui/options_bar.js';
import { isLocked, ownedOf } from '../ui/buy_panel.js';
import { createProfileStore } from '../ui/profile_store.js';
import { AIM_NOTES, AIM_NOTE_S, aimRefusal, aimRings, createAimHexes } from '../ui/aim.js';

const HIT_RADIUS_PX = 28; // as the sandbox (main.js)
const DOUBLE_TAP_MS = 350;
const START_VIEW_WIDTH = 130; // metres, as the sandbox's opening view
const SETTLE_S = 0.6; // seconds of drawing after the last message outside play
const HEX_EVERY = 0.5; // seconds between two colourings of the placement hexes (units move)
const REFUSED_FOR = 0.6; // seconds a refused ghost stays red
const isWs = (kind) => KINDS[kind]?.buyAt === 'workshop';
const NO_SHAPE = { length: 8, width: 8, height: 4 }; // a kind this page does not know (an older page): drawn as a box of this size

const CLIENT_DEFAULTS = structuredClone(RULES); // taken once at load, before any published diff changes RULES (createOnline may run again)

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
 *   unlocked by the tap on [Play] or [Rematch] and handed the same events as the combat view;
 *   turnView(side | null): the view from behind that side's start, or an onlooker's;
 *   hints: the first-match hints model (ui/hints.js), fed per frame and by taps; onHowToPlay: the Play card's [How to play]
 *   cues: the interface cues (src/audio/cues.js): a sound and a haptic for taps, orders, a refusal, point and
 *   tank events, the last minute and the end card; held: the app's live update holds Play from the start (a broken
 *   server bundle found before this ran; platform/live_update.js), see also play.holdPlay()
 */
export function createOnline(level, stage, terrain, models, wear, {
  focus, requestRender, keepView = false, playBot = false, url = gameSocketUrl(location), preset,
  bases = null, levelName = null, storage = defaultStorage(), moveTo = (href) => location.replace(href), audio = null, cues = null, hints = null, onHowToPlay = null,
  onSettings = null, glide = null, held = false, turnView = () => {},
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
  stage.scene.add(combat.group);
  const sync = createSceneSync({ wear, combat, tanks, bases, audio, kindOf, onEvents: cues ? (events) => { if (seated()) cues.onEvents(events, side); } : null });
  let lastFrame = 0; // the last drawn frame's time (ms), for the launcher's turn rate
  const selection = createSelection({ hitRadiusPx: HIT_RADIUS_PX, doubleTapMs: DOUBLE_TAP_MS });
  const view = createOnlineView();
  const fade = createUnitFade(); // enemies fade in when first seen (render/unit_fade.js)
  tanks.setFade(fade.alphaOf);
  const nowS = () => performance.now() / 1000;
  // Placed buildings (story 09): the known ones (the snapshot's, with their shapes), the build sheet, placement mode.
  const structView = createStructureView(level, stage, terrain);
  stage.scene.add(structView.group);
  let structures = [];
  let placing = null, ghost = null, badUntil = 0, selStructure = null;
  const optCtx = { aiming: false, aimNote: '' }; // the options bar's context, reused every frame (aimNote: why the last aimed tap was refused, ui/aim.js)
  let aimNoteUntil = 0; // performance.now() ms until which optCtx.aimNote shows
  const rings = [], aimed = [], noRings = []; // story 01: the min-range rings while aiming (ui/aim.js aimRings), the aimed Scorpions
  const aimHexes = createAimHexes(level), snapAt = { x: 0, z: 0 }; // story 01: the targetable hexes while aiming (grid_overlay.js aim mode)
  const aimSource = { level, tanks: null, hqs: null, structures: null }; // what the page knows, for vision.js (reused)
  let aimHexesShown = false;
  /** Story 01: the line says why an aimed tap was refused (ui/aim.js AIM_NOTES). */
  const aimNote = (reason) => { if (AIM_NOTES[reason]) { optCtx.aimNote = AIM_NOTES[reason]; aimNoteUntil = performance.now() + AIM_NOTE_S * 1000; } };
  let gridKey = null, hexesAt = -Infinity, pristine = null;
  const placeMatch = { level, nav: null, hqs: null, structures: [], tanks: [], wrecks: [] }; // what canPlace reads on the page (it runs no match)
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
  let state = null; // the lobby state of the last welcome
  let playHeld = held; // the app's live update holds Play (a broken server bundle, or "Updating…"): [Play] greyed and refused
  let connected = false;
  let joining = false;
  let rematch = null;
  let result = null;
  let units = [];
  let wrecks = []; // the picture's wrecks, for taps
  const selUnits = []; // the selected tanks, for the options bar, reused every frame
  let tracks = view.log;
  const hqs = createHqs(level); // the HQ footprints for taps and bars; hp is rewritten from the picture each frame
  let hud = null; // the match HUD (main.js sets play.hud)
  let settleUntil = 0;
  let focusedSide = null;
  let holdView = keepView; // ?view: no camera move until the first match state has come
  let choice = isLevel(levelName) ? levelName : readLevelChoice(storage) ?? DEFAULT_LEVEL; // the level [Play] asks for
  let matchLevel = null; // the welcome's level: the match's, once somebody tapped Play
  let loading = false; // on the way to the match's level
  let endChoice = null; // the end screen's level choice (the next match's level this player asks for)
  let nextLevel = null; // the 'ended' welcome's nextLevel: decided by the first rematch ask

  const overlay = createPlayOverlay({
    onPlay: () => join(playBot ? 'playBot' : 'play'), // ?bot=now: [Enter the arena] asks for the computer too
    onPlayBot: () => join('playBot'),
    onRematch: askRematch,
    onChoose: chooseLevel,
    onHowToPlay,
    onSettings,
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
  let fromStart = false; // the start screen was up when the match began: the camera glides to the base (task 13), it does not jump
  const inMatch = () => seated() && (state === 'playing' || state === 'ended');
  function showLobby() {
    const endLocked = nextLevel !== null;
    const shownEnd = endLocked ? nextLevel : endChoice;
    overlay.set({
      connected, state, joining, side, rematch, result, endHud: !!hud, levels: LEVELS, choice, locked: matchLevel !== null, matchLevel, loading,
      endChoice: shownEnd, endLocked, held: playHeld, profile: profileStore.get(),
    });
    syncMatchHud(hud, { seated: seated(), state, side, rematch, connected }); // also puts an old end card away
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
    if (glide && fromStart) glide(p.x, p.z, START_VIEW_WIDTH); // from the start screen: the camera glides to the base (task 13)
    else focus(p.x, p.z, START_VIEW_WIDTH);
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

  const client = connectGame({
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
      if (isApp()) appReload(appUpdate(false)); else location.reload();
    },
    onOutdated() { // a server on another protocol (issue #32, net/outdated.js): reload at most once a minute, else a visible [Reload]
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
        leavePlacement(); structView.reset(); selStructure = null; gridKey = null;
        selection.clear(); tanks.setSelection([]);
      }
      if (overlay.model?.start && seated() && (state === 'playing' || state === 'ended')) fromStart = true; // the start screen leaves now
      if (seated() && side !== focusedSide) focusOwn(null);
      else seatView(side); // the seat is gone (Leave match): the start screen's view; or taken again
      showLobby();
    },
    onFull(msg) {
      syncRules(msg);
      const { newMatch, lost } = view.applyFull(msg, nowS());
      if (lost) { client.reconnect(); return; } // stamps that do not follow on from the kept log: ask again, without a cursor
      settleUntil = nowS() + SETTLE_S;
      if (newMatch) {
        selection.clear();
        tanks.setSelection([]);
        if (holdView) holdView = false; // ?view kept until now; later matches start at the base again
        else focusOwn(msg.tanks.map((a) => ({ side: a[1], x: a[3], z: a[4] })));
        fromStart = false;
      }
      requestRender();
    },
    onSnap(msg) {
      view.applySnap(msg, nowS());
      settleUntil = nowS() + SETTLE_S;
      requestRender();
    },
    onRefused(msg) {
      if (msg.place) { // a placement the server refused: placement mode again, the ghost red where it stood
        cues?.fire('refused');
        if (STRUCTURES[msg.place]) { placing = msg.place; ghost = footprint(level, msg.place, msg.x, msg.z); badUntil = nowS() + REFUSED_FOR; hexesAt = -Infinity; }
        requestRender();
        return;
      }
      if (msg.buy || msg.upgrade) { cues?.fire('refused'); requestRender(); return; } // a buy or upgrade the server refused: no point to mark
      if (msg.fire) aimNote(msg.reason); // story 01: a refused fire point or target (off the island, in the fog, too close): the line says why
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
    if (on !== hinting) { hinting = on; if (on) hints.start(); else hints.stop(); }
    if (on && hints.remaining() > 0) {
      const ground = groundEvent(units, side, level); // no sight, or up a hill
      if (ground) hints.event(ground);
      hints.frame(now, selection.count(), enemyInView(units, side, viewRect), wrecks.length > 0, haveSalvage(units, side), matchT);
    }
  }
  const barItems = Array.from({ length: BAR_MAX }, () => ({ x: 0, y: 0, fill: 1, tone: 'ok', rank: 0, bar: true }));
  const hudArgs = { time: 0, side: 0, result: null, units: null, stats: null, hq: null, hqHit: false, buildingHit: null, ws: [null, null] }; // reused every frame
  const hqItems = [{ x: 0, y: 0, fill: 1, tone: 'ok' }, { x: 0, y: 0, fill: 1, tone: 'ok' }];
  const _hq = { visible: false, share: 1, low: false };
  let events = [], newMatch = false, matchT = 0; // the last frame's, for the edge markers
  let money = [0, 0];
  let build = null; // the own side's build queue (online_view.js)
  const buyArgs = { money: 0, rate: 0, side: 0, units: null, build: null, buildWs: null, wsLevel: 0, hqUp: true }; // reused every frame
  let buildWs = null; // the own Workshop's build queue (story 06)
  const doorFlags = newDoorFlags(), wsDoors = new Map(); // the Workshop doors wanted open, reused every frame
  /** The own finished, live Workshop on the picture, or null; its level (0 without one) for the buy buttons. */
  const ownWorkshop = () => structures.find((k) => k.side === side && k.kind === 'workshop' && k.built >= 1 && !k.ruin) ?? null;
  const wsLevel = () => ownWorkshop()?.level ?? 0;
  /** The open building menu (story 15): 'hq', 'workshop' or null. */
  const menu = () => (selStructure === null || placing ? null : selStructure === -1 - side ? 'hq' : structures.find((k) => k.id === selStructure)?.kind === 'workshop' ? 'workshop' : null);
  const _buy = { state: 'short', fill: 0 };
  const _v = new THREE.Vector3();

  /** Placement mode ends (no cost): the sheet, the hexes and the ghost go away. */
  function leavePlacement() {
    placing = null; ghost = null;
    terrain.setPlacement?.(null); structView.setGhost(null);
  }

  /** The ids of the felled pines that are down at the view's time `f.t` (their fall of RULES.trees.fallTime is over). */
  const fallenIds = (f) => (f.felled ?? []).filter((e) => e.t + RULES.trees.fallTime <= f.t).map((e) => e.id);

  /** While placing: the page's grid in step with the known buildings and wrecks, the hexes coloured every HEX_EVERY s. */
  function placementFrame(f) {
    if (!placeMatch.nav) { placeMatch.nav = buildNavGrid(level); pristine = Float32Array.from(placeMatch.nav.baseSpeed); }
    placeMatch.hqs = hqs; placeMatch.structures = structures; placeMatch.tanks = units; placeMatch.wrecks = f.wrecks;
    const down = fallenIds(f); // the pines felled by tanks and shells that are down (issue #33): their ground is open
    const key = structures.map((k) => k.id).join() + '|' + f.wrecks.map((w) => `${w.id}@${w.x},${w.z}`).join() + '|' + down.join();
    if (key !== gridKey) { gridKey = key; syncPlacementGrid(placeMatch.nav, pristine, structures, f.wrecks, level, down); hexesAt = -Infinity; }
    if (nowS() - hexesAt < HEX_EVERY) return;
    hexesAt = nowS();
    terrain.setPlacement?.(candidateHexes(placeMatch, side, placing).map((c) => ({ q: c.q, r: c.r, ok: canPlace(placeMatch, side, placing, c.x, c.z, { connect: false }) })));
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

  const _known = { structures: [] };
  const missingOf = (kind) => { _known.structures = structures; return missingUnlock(_known, side, kind); };
  const liveOfKind = (kind) => capCount(structures, side, kind); // counts the whole cap group (both turret kinds)
  const _card = { state: 'ready', note: '' };

  /** The health bars over damaged tanks (main.js gives play.bars), as the sandbox's. */
  function drawBars(camera, size) {
    if (!play.bars || !camera || !size) return;
    let n = 0;
    for (const s of structures) { // placed buildings: damaged, building up or upgrading
      const max = structureMaxHp(s) || s.hp;
      if (n >= BAR_MAX || s.ruin || !(max > 0) || (s.hp >= max && !(s.upgrade > 0 && s.side === side))) continue;
      _v.set(s.x, sampleHeight(level, s.x, s.z) + s.height + 2, s.z).project(camera);
      if (_v.z > 1 || _v.z < -1) continue;
      const x = ((_v.x + 1) / 2) * size.width, y = ((1 - _v.y) / 2) * size.height;
      if (x < 0 || x > size.width || y < 0 || y > size.height) continue;
      const it = barItems[n++];
      it.x = x; it.y = y; it.fill = Math.max(0, Math.min(1, s.hp / max)); it.tone = s.hp / max < 0.3 ? 'critical' : 'ok';
      it.progress = s.built < 1 ? s.built : s.upgrade > 0 && s.side === side ? s.upgrade : null; // construction, or the upgrade (story 06)
      it.rank = 0; it.bar = true; // the slot may have held a ranked unit's (issue #169)
    }
    for (const u of units) {
      if (n >= BAR_MAX) break;
      const it = barItems[n];
      it.progress = null; // the slot may have held a building's
      if (!unitBarInto(u, it)) continue; // fill, tone and rank (issue #169) straight into the slot
      const c = tanks.centreOf(u.id);
      if (!c) continue;
      _v.set(c.x, c.y + (BAR_ABOVE[u.kind] ?? BAR_ABOVE.light), c.z).project(camera);
      if (_v.z > 1 || _v.z < -1) continue;
      const x = ((_v.x + 1) / 2) * size.width, y = ((1 - _v.y) / 2) * size.height;
      if (x < 0 || x > size.width || y < 0 || y > size.height) continue;
      it.x = x; it.y = y;
      n++;
    }
    let h = 0;
    for (const hq of hqs) {
      hqBarInto(hq, _hq);
      if (!_hq.visible) continue;
      _v.set(hq.x, sampleHeight(level, hq.x, hq.z) + HQ_BAR_ABOVE, hq.z).project(camera);
      if (_v.z > 1 || _v.z < -1) continue;
      const x = ((_v.x + 1) / 2) * size.width, y = ((1 - _v.y) / 2) * size.height;
      if (x < 0 || x > size.width || y < 0 || y > size.height) continue;
      const it = hqItems[h++];
      it.x = x; it.y = y; it.fill = _hq.share; it.tone = _hq.low ? 'critical' : 'ok';
    }
    play.bars.update(barItems, n, hqItems, h);
  }

  const play = {
    tanks, structView, selection, view, client, combat,
    /** The match HUD (main.js sets it): shown or put away by the lobby state from then on. */
    get hud() { return hud; },
    set hud(h) { hud = h; showLobby(); },
    /** The health bars (main.js sets them). */
    bars: null,
    /** Money and the buy buttons (main.js sets them). */
    buyPanel: null,
    /** The options bar (main.js sets it). */
    optionsBar: null,
    /** The options bar's Automatic: sends {type: 'auto', ids, on}. */
    auto(ids, on) { if (seated() && state === 'playing' && !result) cues?.fire(client.send({ type: 'auto', ids, on }) ? 'move' : 'refused'); },
    /** The options bar's Upgrade (story 06): sends {type: 'upgrade'} when the picture says it can pay, else the refused cue. */
    upgrade() {
      if (!seated() || state !== 'playing' || result) return;
      const ok = (money[side] ?? 0) >= upgradeCostAt(wsLevel()) && client.send({ type: 'upgrade' }); // level 1: Upgrade, level 2: Rocket rack (story 01)
      cues?.fire(ok ? 'button' : 'refused');
    },
    /** The options bar's [Auto] (issue #160): sends {type: 'auto', ids, on: true}; the server puts the Scorpions back on auto-fire. */
    autoFire(ids) { if (seated() && state === 'playing' && !result) cues?.fire(client.send({ type: 'auto', ids, on: true }) ? 'button' : 'refused'); },
    /** True while a deploying or deployed Scorpion is selected (issue #160: a tap is its target; the hint line hides). */
    get aiming() { return optCtx.aiming && connected && state === 'playing'; }, // story 01: main.js zooms out while this holds
    /** The options bar's [Deploy] (story 01): sends {type: 'deploy', ids, on}. */
    deploy(ids, on) { if (seated() && state === 'playing' && !result) cues?.fire(client.send({ type: 'deploy', ids, on }) ? 'move' : 'refused'); },
    /** The options bar's Repair: sends {type: 'repair', ids}. */
    repair(ids) { if (seated() && state === 'playing' && !result) cues?.fire(client.send({ type: 'repair', ids }) ? 'move' : 'refused'); },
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
    /** The two HQs, for the fog. */
    get hqs() { return hqs; },
    /** The placed buildings this side knows of, for the edge markers. */
    get structures() { return structures; },
    /** The build sheet and placement controls (main.js sets them: ui/build_mode.js). */
    buildMode: null,
    /** Opens the building menu `which` ('hq' | 'workshop', when this side has it) or closes it (null), story 15. */
    openMenu(which) {
      if (!seated() || state !== 'playing' || result || placing) return;
      selStructure = which === 'hq' && hqs[side].hp > 0 ? -1 - side : which === 'workshop' ? ownWorkshop()?.id ?? null : null;
      if (selStructure !== null && selection.count()) { selection.clear(); showSelection(); }
      requestRender();
    },
    /** A card: placement mode for `kind` when it can be had now, else the refused cue. */
    buildPick(kind) {
      if (!seated() || state !== 'playing' || result) return;
      if (cardStateInto(kind, money[side] ?? 0, liveOfKind(kind), _card, missingOf(kind)).state !== 'ready') { cues?.fire('refused'); return; }
      placing = kind; ghost = null; hexesAt = -Infinity; selStructure = null; terrain?.setPlacementFocus?.(null);
      cues?.fire('button');
      requestRender();
    },
    /** [✓]: sends the placement; the server's refusal brings placement mode back (onRefused). */
    buildConfirm() {
      if (!placing || !ghost) return;
      const sent = client.send({ type: 'place', kind: placing, x: ghost.x, z: ghost.z });
      cues?.fire(sent ? 'move' : 'refused');
      if (sent) leavePlacement(); else badUntil = nowS() + REFUSED_FOR;
      requestRender();
    },
    /** [✗]: placement mode ends, no cost. */
    buildCancel() { leavePlacement(); requestRender(); },
    get events() { return events; },
    /** True when the last frame began a new match (tank ids repeat: the markers start over). */
    get newMatch() { return newMatch; },
    /** Whether the start screen is up (main.js drifts the camera behind it). */
    get startScreen() { return !!overlay.model?.start; },
    /** Resolves once the start screen's island pictures are decoded (main.js waits for it before the first frame). */
    pictures: () => overlay.pictures(),
    /** Whether this page holds a seat (the settings sheet shows [Leave match] only then). */
    get seated() { return seated(); },
    leave,
    /** The lobby state of the last welcome, or null before one (the app's live update switches only outside a match). */
    get lobbyState() { return state; },
    /** The app's live update: hold the Play card (a broken server bundle). */
    holdPlay,
    /** Closes the game's socket for good (the app's live update, before the WebView reloads into a new bundle). */
    closeSocket() { client.close(); },
    /** `fn` runs after every lobby change (a welcome, the connection, a tap). */
    onLobbyChange(fn) { lobbyListeners.push(fn); },
    /** Debug hook (?debug: tanky.lobby): the overlay set to any state, for screenshots of states that do not hold still. */
    showState(over) { overlay.set({ connected, state, joining, side, rematch, result, endHud: !!hud, levels: LEVELS, choice, locked: matchLevel !== null, matchLevel, loading, profile: profileStore.get(), ...over }); },
    /** For the battle log: the match seconds elapsed, and a unit's kind by id (undefined: never seen). */
    get matchTime() { return matchT; },
    unitKind(id) { return kinds.get(id); },
    /** For the battle log: the side while in a match, also after its result; null outside one. */
    get logSide() { return state === 'playing' && seated() && view.hasMatch ? side : null; },
    get markSide() { return state === 'playing' && seated() && view.hasMatch && !result ? side : null; },
    /** The opening view: none of its own (the level's, until the side is known). */
    startView() { return null; },
    busy() { return state === 'playing' || nowS() < settleUntil || tanks.animating || structView.animating || !!bases?.animating || fade.fading || !!stage.treesFalling?.(); },
    /** True while only ambient animation (smoke, fire) runs: drawn at ANIM_FPS, not every frame. */
    ambient() { return combat.active; },
    /** One drawn frame: `view` {x, z, radius}; `size` {width, height} CSS px (for the health bars). */
    frame(time, viewRect, camera, size) {
      const f = view.frame(nowS());
      tracks = f.tracks;
      const dt = lastFrame ? Math.min((time - lastFrame) / 1000, 0.1) : 0; lastFrame = time;
      sync.apply(f, dt); // wear map, effects, craters, wrecks (online_view.js createSceneSync)
      stage.setTreeFalls?.(f.felled, f.t); // the felled pines fall at the view's time (issue #33); a new match stands them up again
      if (f.result !== result) { result = f.result; showLobby(); }
      units = f.units;
      wrecks = f.wrecks;
      hqs[0].hp = f.hq[0]; hqs[1].hp = f.hq[1];
      events = f.events; newMatch = f.newMatch; matchT = f.t;
      if (f.newMatch) kinds.clear(); // ids repeat in a rematch; the log would name a killer by an old match's kind (the combat view only reads a kind for a unit it has just been given)
      for (const u of units) kinds.set(u.id, u.kind);
      routeUnits.length = 0;
      for (const u of units) if (selection.has(u.id)) routeUnits.push(u);
      tanks.showRoutes(routeUnits);
      if (f.newMatch) { fade.reset(); structView.reset(); leavePlacement(); selStructure = null; gridKey = null; }
      structures = shapedStructures(f.structures ?? NO_STRUCTURES);
      for (const s of structures) kinds.set(s.id, s.kind); // a turret's shot flash and sound
      if (selStructure !== null && (selStructure === -1 - side ? !(hqs[side].hp > 0) : !structures.some((k) => k.id === selStructure && !k.ruin))) selStructure = null; // the HQ (story 15) or the building fell
      doorWanted(units, doorFlags, wsDoors);
      structView.update(structures, selStructure, dt, wsDoors, selStructure === -1 - side ? hqs[side] : null);
      structView.onEvents(events); // a turret's shot kicks its head
      const canBuild = seated() && state === 'playing' && !f.result;
      if (!canBuild && placing) leavePlacement();
      if (!canBuild) selStructure = null;
      if (placing) placementFrame(f);
      structView.setGhost(placing && ghost ? ghost : null, side ?? 0, nowS() < badUntil);
      if (play.buildMode) {
        play.buildMode.update({ open: menu() === 'hq', placing, money: f.money?.[side] ?? 0, live: liveOfKind, missing: missingOf });
        let at = null;
        if (placing && ghost && camera && size) {
          _v.set(ghost.x, sampleHeight(level, ghost.x, ghost.z) + ghost.height / 2, ghost.z).project(camera);
          if (_v.z <= 1 && _v.z >= -1) at = { x: ((_v.x + 1) / 2) * size.width, y: ((1 - _v.y) / 2) * size.height };
        }
        play.buildMode.setConfirmAt(at);
      }
      const drawn = fade.update(units, inMatch() && !f.result && seated() ? side : null, dt, null, events); // the server sends no hidden enemy
      if (!f.result) for (const g of f.ghosts) drawn.push(g); // the remembered ones under the fog (story 14): drawn only, never tapped or counted
      tanks.update(drawn, 1, viewRect);
      combat.update(f.result ? null : f.shells, f.t, undefined, camera, f.result || !hud ? null : smokeUnits(units)); // units: only what the side sees, so no smoke from the fog
      if (hud && inMatch() && view.hasMatch) {
        hudArgs.time = f.t; hudArgs.side = side; hudArgs.players = players; hudArgs.result = f.result; hudArgs.units = units; hudArgs.stats = f.stats; hudArgs.hq = f.hq; hudArgs.hqHit = ownHqHit(events, side); hudArgs.buildingHit = ownBuildingHit(events, side, structures); hudArgs.news = workshopNews(events, side); workshopLeftInto(hudArgs.ws, f.hq, structures);
        hud.update(hudArgs);
      }
      money = f.money; build = f.build; buildWs = f.buildWs ?? null;
      if (play.optionsBar) {
        selUnits.length = 0;
        if (seated()) for (const u of units) if (selection.has(u.id)) selUnits.push(u);
        aimed.length = 0; // issue #160: aiming while a deploying or deployed Scorpion is selected (a tap on an enemy or the ground is its target)
        if (!f.result && connected && state === 'playing') for (const u of selUnits) if (u.side === side && u.hp > 0 && isManual(u.kind) && (u.deploy === 1 || u.deploy === 2)) aimed.push(u);
        optCtx.aiming = aimed.length > 0;
        if (optCtx.aimNote && performance.now() > aimNoteUntil) optCtx.aimNote = '';
        tanks.setAimRings(optCtx.aiming ? aimRings(aimed, rings) : noRings);
        if (optCtx.aiming) {
          aimSource.tanks = units; aimSource.hqs = hqs; aimSource.structures = structures;
          if (aimHexes.fill(aimSource, side, aimed, performance.now() / 1000)) { if (aimHexesShown) terrain?.refreshAimHexes?.(); else { terrain?.setAimHexes?.(aimHexes); aimHexesShown = true; } }
        } else if (aimHexesShown) { terrain?.setAimHexes?.(null); aimHexes.clear(); aimHexesShown = false; }
        const sel = selStructure === null ? null : structures.find((k) => k.id === selStructure && k.side === side);
        if (sel && sel.kind !== 'workshop') selUnits.push({ ...sel, building: true }); // a selected own turret: its line (the Workshop's [Upgrade] is in its menu, story 15)
        if (play.optionsBar.update(selUnits, money[side] ?? Infinity, sel && sel.kind !== 'workshop' ? structureStatus(sel, buildWs) : '', optCtx)) play.barChanged = true; // an edge-marker keep-out changed (main.js markFrame)
      }
      if (play.buyPanel && seated()) {
        buyArgs.money = f.money[side]; buyArgs.rate = f.rate[side]; buyArgs.side = side; buyArgs.units = units; buyArgs.build = build; buyArgs.buildWs = buildWs; buyArgs.wsLevel = wsLevel(); buyArgs.hqUp = hqs[side].hp > 0;
        const open = menu(), ws = open === 'workshop' ? ownWorkshop() : null; // story 15: the open menu and its header
        buyArgs.menu = open; buyArgs.status = open === 'hq' ? structureStatus({ kind: 'hq' }, build) : ws ? structureStatus(ws, buildWs) : '';
        buyArgs.options = ws ? optionButtons([{ ...ws, building: true }]) : [];
        play.buyPanel.update(buyArgs);
      }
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
      if (placing) { // placement mode: a tap picks the hex (the full check, connectivity too), nothing else
        if (!ground) return;
        const fp = footprint(level, placing, ground.x, ground.z);
        terrain?.setPlacementFocus?.(fp.x, fp.z); // the overlay is strongest where the finger is
        if (canPlace(placeMatch, side, placing, fp.x, fp.z)) { ghost = fp; badUntil = 0; cues?.fire('button'); }
        else { cues?.fire('refused'); if (ghost) badUntil = nowS() + REFUSED_FOR; }
        return;
      }
      const foes = result ? [] : structures.filter((k) => k.side !== side && !k.ruin).map((k) => ({ ...k, building: true })); // enemy buildings: attack targets, as the HQ
      const all = units.concat(result ? [] : hqs.filter((h) => h.hp > 0), foes);
      const screen = new Map(), wreckScreen = new Map();
      for (const u of all) {
        if (u.building) { screen.set(u.id, project({ x: u.x, y: sampleHeight(level, u.x, u.z) + u.height / 2, z: u.z }, Math.max(u.length, u.width) / 2)); continue; }
        if (u.kind === 'hq') { screen.set(u.id, project({ x: u.x, y: sampleHeight(level, u.x, u.z) + 2, z: u.z }, u.width / 2)); continue; }
        const p = tanks.centreOf(u.id);
        screen.set(u.id, p ? project({ x: p.x, y: p.y + 1.3, z: p.z }, tanks.lengthOf(u.id) / 2) : null);
      }
      for (const w of wrecks) wreckScreen.set(w.id, project({ x: w.x, y: sampleHeight(level, w.x, w.z) + 0.6, z: w.z }, 2));
      // An own finished building under the tap (and no own unit on it): selected (its outline and bar), the unit selection dropped.
      const hitAt = (p) => p && Math.hypot(p.x - x, p.y - y) <= p.r;
      const ownHq = hqs[side].hp > 0 && !result ? hqs[side] : null; // story 15: a tap on the own HQ opens its menu
      const own = units.some((u) => u.side === side && hitAt(screen.get(u.id))) ? null : structures.find((k) => k.side === side && !k.ruin && k.built >= 1
        && hitAt(project({ x: k.x, y: sampleHeight(level, k.x, k.z) + k.height / 2, z: k.z }, Math.max(k.length, k.width) / 2)))
        ?? (ownHq && hitAt(project({ x: ownHq.x, y: sampleHeight(level, ownHq.x, ownHq.z) + 2, z: ownHq.z }, ownHq.width / 2)) ? ownHq : null);
      if (own) {
        selStructure = selStructure === own.id ? null : own.id;
        if (selection.count()) { selection.clear(); showSelection(); }
        cues?.fire('button');
        return;
      }
      selStructure = null;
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
      if (r.fire) { // issue #160: a deploying or deployed Scorpion's manual target: only what its side sees now, minRange out (checked here from what the page knows, again by the server)
        const f = r.fire, t = f.target === undefined ? null : all.find((u) => u.id === f.target), at = t ? { x: t.x, z: t.z } : { x: f.x, z: f.z };
        const source = { level, tanks: units, hqs, structures }, own = units.filter((u) => u.side === side && f.ids.includes(u.id));
        let why = aimRefusal(source, side, own, at.x, at.z, !!t && !t.building && t.kind !== 'hq'); // a unit on the page is one the server says its side sees
        if (!t && why === 'fog' && aimHexes.snap(at.x, at.z, snapAt)) { at.x = snapAt.x; at.z = snapAt.z; why = aimRefusal(source, side, own, at.x, at.z); } // the fogged rim of a lit hex: its centre
        const sent = !why && client.send(t ? { type: 'fire', ids: f.ids, target: t.id } : { type: 'fire', ids: f.ids, x: at.x, z: at.z });
        cues?.fire(sent ? 'attack' : 'refused');
        if (why) aimNote(why);
        if (t && sent && !t.building && t.kind !== 'hq') tanks.showTarget(t.id); else tanks.showOrder({ x: at.x, z: at.z, ok: sent });
      }
      if (r.attack) {
        if (client.send({ type: 'attack', ids: r.attack.ids, target: r.attack.target })) {
          cues?.fire('attack'); hints?.event('attack');
          const hq = hqs.find((h) => h.id === r.attack.target) ?? foes.find((h) => h.id === r.attack.target);
          if (hq) tanks.showOrder({ x: hq.x, z: hq.z, ok: true }); else tanks.showTarget(r.attack.target);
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
      const lv = wsLevel();
      if (isLocked(kind, lv, hqs[side].hp > 0, ownedOf(kind, units, side, build, buildWs))) { cues?.fire('refused'); return; } // story 06, 01 (one Scorpion): the reason is on the button
      const queued = (isWs(kind) ? buildWs : build)?.queue.length ?? 0;
      const bought = buyStateInto(money[side], liveOf(units, side) + pendingOf(build, buildWs), kind, _buy, queued, lv, hqs[side].hp > 0).state;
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
