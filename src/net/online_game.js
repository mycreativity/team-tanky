// The default page: a duel against the other phone, run by the game server (server/main.js).
// createOnline gives main.js the same object as its ?sandbox (frame, tap, busy, selectAll,
// startView, restoreContext, tanks), so the render loop, the gestures and the [All] button
// work alike; there is no side switch (the server gives the side).
//
// - Connection: client.js connectGame to ws(s)://<host>/ws, reconnecting on its own; after a
//   server redeploy (close 1001) the page reloads once the server answers again.
// - Lobby: ui/play_overlay.js over the island ([Play], waiting, match in progress, the end
//   screen and [Rematch], which sends {type: 'rematch'}).
// - Picture: online_view.js turns the snapshots into units, shells, wrecks, craters, track
//   stamps, capture, clock, result and events, interpolated 100 ms behind (interp.js), and
//   this file hands them to tank_view.js (update with alpha 1, showRoutes for the selected),
//   the wear map (stampNew; restampAll after a full state, which also follows a reconnect)
//   and, when they exist, Task 7's combat view and match HUD (optional hooks below).
// - Orders: a tap with a selection sends move or attack at once and the ring shows at once
//   (white for a move, amber on an attacked tank); a 'refused' answer draws the red ring at
//   the refused point.
// - Camera: at the player's own base when the side is first known and at every new match
//   (the own tanks once they are there); a reconnect leaves it where it is, and so does
//   ?view the first time.
// - Drawing: busy() is true while the match is playing, so every frame is drawn (and counts
//   for the frame rate line and the adaptive resolution), and for SETTLE_S after the last
//   message otherwise, so the tanks come to rest where the server left them.
// - Craters: this file stamps them into the wear map, from the full state's list and from
//   the 'crater' events as they become due, counting how many of the match's craters it has
//   stamped, so a reconnect does not stamp one twice. A rematch clears the wear map
//   (wear.clear, Task 7) when the map has it.
// Spray is not drawn online: it needs the navigation grid's mud on the client.
//
// Optional hooks (Task 7, merged later): src/render/combat_view.js createCombatView(stage,
// level, {wear, terrain, tanks}) -> {update(shells, t), onEvents(events)} with t the render
// time in match seconds (what a shell's t0 counts in), and src/ui/match_hud.js
// createMatchHud({onRematch}) -> {element, update({time, capture, side, result})} with `time`
// the elapsed match time. They are loaded with a dynamic import; when a file is missing the
// hook does nothing (a console note), and when it loads but fails, a console warning says so.

import { createTankView } from '../render/tank_view.js';
import { createSelection } from '../input/selection.js';
import { baseOf } from '../sim/match.js';
import { connectGame, socketUrl } from './client.js';
import { createOnlineView } from './online_view.js';
import { createPlayOverlay } from '../ui/play_overlay.js';

const HIT_RADIUS_PX = 28; // as the sandbox (main.js)
const DOUBLE_TAP_MS = 350;
const START_VIEW_WIDTH = 130; // metres, as the sandbox's opening view
const SETTLE_S = 0.6; // seconds of drawing after the last message outside play

/** A module that may not exist yet: its exports, or null. */
async function optional(path) {
  try {
    return await import(path);
  } catch (err) {
    console.info(`Optional module ${path} not loaded (${err.message || err}); its hook does nothing.`);
    return null;
  }
}

/**
 * @param {object} level
 * @param {object} stage
 * @param {object} terrain
 * @param {Map} models the tank models (main.js loadTankModels)
 * @param {object} wear the wear map
 * @param {{focus(x, z, width): void, requestRender(): void, keepView?: boolean, url?: string}} env
 */
export function createOnline(level, stage, terrain, models, wear, { focus, requestRender, keepView = false, url = socketUrl(location) }) {
  const tanks = createTankView(stage, level, models, { terrain });
  stage.scene.add(tanks.group);
  const selection = createSelection({ hitRadiusPx: HIT_RADIUS_PX, doubleTapMs: DOUBLE_TAP_MS });
  const view = createOnlineView();
  const nowS = () => performance.now() / 1000;

  let side = null;
  let state = null; // the lobby state of the last welcome
  let connected = false;
  let joining = false;
  let rematch = null;
  let result = null;
  let units = [];
  let tracks = view.log;
  let craterCursor = 0; // craters of this match stamped into the wear map
  let wreckCount = -1;
  let settleUntil = 0;
  let focusedSide = null;
  let skipFocus = keepView; // ?view: the first camera move is left out

  // Task 7's views, when their files exist.
  let combat = null;
  let matchHud = null;
  optional('../render/combat_view.js').then((m) => {
    if (!m?.createCombatView) return;
    try { combat = m.createCombatView(stage, level, { wear, terrain, tanks }); } catch (err) { console.warn('combat view hook failed:', err); }
  });
  optional('../ui/match_hud.js').then((m) => {
    if (!m?.createMatchHud) return;
    try {
      matchHud = m.createMatchHud({ onRematch: askRematch });
      if (matchHud.element && !matchHud.element.isConnected) document.body.appendChild(matchHud.element);
      showLobby();
    } catch (err) { console.warn('match HUD hook failed:', err); }
  });

  const overlay = createPlayOverlay({
    onPlay() {
      if (client.send({ type: 'play' })) { joining = true; showLobby(); }
    },
    onRematch: askRematch,
  });

  function askRematch() {
    if (!client.send({ type: 'rematch' })) return;
    if (side === 0 || side === 1) { rematch = rematch ? [...rematch] : [false, false]; rematch[side] = true; }
    showLobby();
  }

  function showLobby() {
    overlay.set({ connected, state, joining, side, rematch, result, endHud: !!matchHud });
    if (matchHud?.element) matchHud.element.hidden = !(side === 0 || side === 1) || (state !== 'playing' && state !== 'ended');
    requestRender();
  }

  /** The camera to the own base, or to the own tanks when given. */
  function focusOwn(ownTanks) {
    if (side !== 0 && side !== 1) return;
    focusedSide = side;
    if (skipFocus) { skipFocus = false; return; }
    const mine = (ownTanks ?? []).filter((t) => t.side === side);
    const p = mine.length
      ? { x: mine.reduce((a, t) => a + t.x, 0) / mine.length, z: mine.reduce((a, t) => a + t.z, 0) / mine.length }
      : baseOf(level, side);
    if (p) focus(p.x, p.z, START_VIEW_WIDTH);
  }

  const client = connectGame({
    url,
    onRestart() { location.reload(); }, // a redeploy: new files, and the old match is gone
    onConnection(open) {
      connected = open;
      showLobby();
    },
    onWelcome(msg) {
      side = msg.side ?? null;
      state = msg.state ?? null;
      rematch = msg.rematch ?? null;
      joining = false;
      if ((state === 'idle' || state === 'full') && view.hasMatch) { view.clear(); result = null; }
      if ((side === 0 || side === 1) && side !== focusedSide) focusOwn(null);
      showLobby();
    },
    onFull(msg) {
      const { newMatch } = view.applyFull(msg, nowS());
      settleUntil = nowS() + SETTLE_S;
      if (newMatch) {
        selection.clear();
        tanks.setSelection([]);
        focusOwn(msg.tanks.map((a) => ({ side: a[1], x: a[3], z: a[4] })));
      }
      requestRender();
    },
    onSnap(msg) {
      view.applySnap(msg, nowS());
      settleUntil = nowS() + SETTLE_S;
      requestRender();
    },
    onRefused(msg) {
      tanks.showOrder({ x: msg.x, z: msg.z, ok: false });
      requestRender();
    },
  });

  const showSelection = () => tanks.setSelection(selection.ids());

  const play = {
    tanks, selection, view, client,
    get side() { return side; },
    get state() { return state; },
    /** The opening view: none of its own (the level's, until the side is known). */
    startView() { return null; },
    busy() { return state === 'playing' || nowS() < settleUntil || tanks.animating; },
    frame(time, viewRect) {
      const f = view.frame(nowS());
      tracks = f.tracks;
      if (f.rebuild) {
        if (wear.clear) { wear.clear(); craterCursor = 0; } else if (f.newMatch) craterCursor = 0;
        wear.restampAll(f.tracks);
      } else {
        wear.stampNew(f.tracks);
      }
      while (craterCursor < f.craters.length) {
        const c = f.craters[craterCursor++];
        wear.stampCrater(c.x, c.z, c.r);
      }
      if (f.rebuild || f.wrecks.length !== wreckCount) { wreckCount = f.wrecks.length; tanks.setWrecks?.(f.wrecks); }
      if (f.result !== result) { result = f.result; showLobby(); }
      units = f.units;
      const ids = new Set(selection.ids());
      tanks.showRoutes(units.filter((u) => ids.has(u.id)));
      tanks.update(units, 1, viewRect);
      if (combat) {
        try {
          combat.update(f.shells, f.t);
          if (f.events.length) combat.onEvents(f.events);
        } catch (err) { console.warn('combat view hook failed:', err); combat = null; }
      }
      if (matchHud && (side === 0 || side === 1) && view.hasMatch) {
        try { matchHud.update({ time: f.t, capture: f.capture, side, result: f.result }); } catch (err) { console.warn('match HUD hook failed:', err); matchHud = null; }
      }
    },
    /** After a lost WebGL context: the wear map draws the whole track log again. */
    restoreContext() { wear.restampAll(tracks); },
    /** A tap (as the sandbox's): select, or order the selected tanks at once. */
    tap(x, y, now, project, ground) {
      if ((side !== 0 && side !== 1) || state !== 'playing') return;
      const screen = new Map();
      for (const u of units) {
        const p = tanks.centreOf(u.id);
        screen.set(u.id, p ? project({ x: p.x, y: p.y + 1.3, z: p.z }, tanks.lengthOf(u.id) / 2) : null);
      }
      const visibleIds = units.filter((u) => screen.get(u.id)?.onScreen).map((u) => u.id);
      const r = selection.tap({ x, y, units, side, screenOf: (u) => screen.get(u.id), visibleIds, ground, now });
      if (!r) return;
      if (r.select) showSelection();
      if (r.move) {
        client.send({ type: 'move', ids: r.move.ids, x: r.move.x, z: r.move.z });
        tanks.showOrder({ x: r.move.x, z: r.move.z, ok: true }); // before any answer; 'refused' adds the red ring
      }
      if (r.attack) {
        client.send({ type: 'attack', ids: r.attack.ids, target: r.attack.target });
        tanks.showTarget(r.attack.target);
      }
    },
    selectAll() {
      if (side !== 0 && side !== 1) return;
      selection.all(units, side);
      showSelection();
    },
  };
  overlay.set({ connected, state, joining, side, rematch, result, endHud: false }); // no frame request yet: main.js is still setting up
  return play;
}
