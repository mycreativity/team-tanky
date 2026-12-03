// The default page: a duel against the other phone, run by the game server (server/main.js).
// createOnline gives main.js the same object as its ?sandbox (frame, tap, busy, selectAll,
// startView, restoreContext, rematch, tanks, combat, hud, bars), so the render loop, the
// gestures and the [All] button work alike; there is no side switch (the server gives the side).
//
// - Connection: client.js connectGame to ws(s)://<host>/ws, reconnecting on its own; after a
//   server redeploy (close 1001) the page reloads once the server answers again.
// - Lobby: ui/play_overlay.js over the island ([Play], waiting, match in progress, the end
//   screen and [Rematch], which sends {type: 'rematch'}).
// - Picture: online_view.js turns the snapshots into units, shells, wrecks, craters, track
//   stamps, capture, clock, result and events, interpolated 100 ms behind (interp.js), and
//   this file hands them to tank_view.js (update with alpha 1, showRoutes for the selected,
//   setWrecks), the wear map (stampNew; restampAll after a full state, which also follows a
//   reconnect) and, when they exist, Task 7's combat view, match HUD and health bars.
// - Orders: a tap with a selection sends move or attack at once and the ring shows at once
//   (white for a move, amber on an attacked tank; red at once, at the point or on the attacked
//   tank, when the order could not be sent); a 'refused' answer draws the red ring at the
//   refused point.
// - Camera: at the player's own base when the side is first known and at every new match
//   (the own tanks once they are there); a reconnect leaves it where it is. With ?view the
//   camera stays where ?view put it until the first match state has come (so the debug
//   panel's reload keeps its view).
// - Drawing: busy() is true while the match is playing, so every frame is drawn (and counts
//   for the frame rate line and the adaptive resolution), for SETTLE_S after the last message
//   otherwise (the tanks come to rest where the server left them), and while the combat
//   view's smoke lives.
// - Craters: this file stamps every crater into the wear map, from the full state's list and
//   from the 'crater' events as they become due, counting how many of the match's craters it
//   has stamped, so a reconnect does not stamp one twice. The combat view gets the events
//   without the 'crater' ones, so it never stamps one as well. After a full state the wear
//   map is cleared (wear.clear) and drawn again; a map without clear() (before Task 7) keeps
//   the craters it had.
// Spray is not drawn online: it needs the navigation grid's mud on the client.
//
// Task 7's views (src/render/combat_view.js, src/ui/match_hud.js, src/ui/health_bars.js) are
// loaded with a dynamic import, so this file works without them (a console note each):
//   createCombatView(stage, level, {terrain, wear, kindOf}): update(shells, t, undefined,
//     camera) with t the render time in match seconds (what a shell's t0 counts in), no
//     shells once there is a result; onEvents(events); setCapture(capture); reset() at a new
//     match; `active` while its smoke lives. play.combat is a group (in the scene) from the
//     start, which the combat view's group joins, so main.js can hide it for the ?debug check.
//   play.hud: main.js may set it (createMatchHud), else it is made here; update({time: t,
//     capture, side, result}) with `time` the elapsed match time. Shown only to a seated
//     player while playing or at the end; otherwise play_overlay.js syncMatchHud puts its end
//     screen away (an old result must not cover [Play] after the lobby reset), and it gives
//     the end screen's [Rematch] its "Waiting…" state once this player asked.
//   play.bars: main.js may set it (createHealthBars); then healthBar(unit, selected) decides
//     which tanks get one, as in the sandbox.

import * as THREE from 'three';
import { createTankView } from '../render/tank_view.js';
import { createSelection } from '../input/selection.js';
import { baseOf } from '../sim/match.js';
import { connectGame, socketUrl } from './client.js';
import { createOnlineView } from './online_view.js';
import { createPlayOverlay, syncMatchHud } from '../ui/play_overlay.js';

const HIT_RADIUS_PX = 28; // as the sandbox (main.js)
const DOUBLE_TAP_MS = 350;
const START_VIEW_WIDTH = 130; // metres, as the sandbox's opening view
const SETTLE_S = 0.6; // seconds of drawing after the last message outside play
const BAR_ABOVE = { light: 3.0, heavy: 3.6 }; // metres above a tank's centre for its health bar
const BAR_MAX = 24;
const NO_SHELLS = [];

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
  const combatRoot = new THREE.Group();
  combatRoot.name = 'combat (online)';
  stage.scene.add(combatRoot);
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
  const kinds = new Map(); // id -> kind, for the combat view's flashes
  let tracks = view.log;
  let craterCursor = 0; // craters of this match stamped into the wear map
  let wreckCount = -1;
  let settleUntil = 0;
  let focusedSide = null;
  let holdView = keepView; // ?view: no camera move until the first match state has come

  // Task 7's views, when their files exist.
  let combat = null;
  let healthBar = null;
  optional('../render/combat_view.js').then((m) => {
    if (!m?.createCombatView) return;
    try {
      combat = m.createCombatView(stage, level, { terrain, wear, kindOf: (id) => kinds.get(id) ?? 'light' });
      combatRoot.add(combat.group);
    } catch (err) { console.warn('combat view hook failed:', err); combat = null; }
  });
  optional('../ui/match_hud.js').then((m) => {
    if (play.hud || !m?.createMatchHud) return; // main.js made one
    try {
      play.hud = m.createMatchHud({ onRematch: askRematch });
      if (play.hud.element && !play.hud.element.isConnected) document.body.appendChild(play.hud.element);
      showLobby();
    } catch (err) { console.warn('match HUD hook failed:', err); }
  });
  optional('../ui/health_bars.js').then((m) => { healthBar = m?.healthBar ?? null; });

  const overlay = createPlayOverlay({
    onPlay() {
      if (client.send({ type: 'play' })) { joining = true; client.keepAwake(); showLobby(); } // the tap is a user gesture
    },
    onRematch: askRematch,
  });

  function askRematch() {
    if (!client.send({ type: 'rematch' })) return;
    client.keepAwake(); // the tap is a user gesture; the wake lock may have timed out on the end screen
    if (side === 0 || side === 1) { rematch = rematch ? [...rematch] : [false, false]; rematch[side] = true; }
    showLobby();
  }

  const seated = () => side === 0 || side === 1;
  const inMatch = () => seated() && (state === 'playing' || state === 'ended');
  function showLobby() {
    overlay.set({ connected, state, joining, side, rematch, result, endHud: !!play.hud });
    syncMatchHud(play.hud, { seated: seated(), state, side, rematch, connected }); // also puts an old end card away
    requestRender();
  }

  /** The camera to the own base, or to the own tanks when given. */
  function focusOwn(ownTanks) {
    if (!seated()) return;
    focusedSide = side;
    if (holdView) return;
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
      if (!inMatch() && view.hasMatch) { view.clear(); result = null; } // the match is gone (the lobby reset, or no seat)
      if (seated() && side !== focusedSide) focusOwn(null);
      showLobby();
    },
    onFull(msg) {
      const { newMatch } = view.applyFull(msg, nowS());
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
      tanks.showOrder({ x: msg.x, z: msg.z, ok: false });
      requestRender();
    },
  });

  const showSelection = () => tanks.setSelection(selection.ids());
  const barItems = Array.from({ length: BAR_MAX }, () => ({ x: 0, y: 0, fill: 1, tone: 'ok' }));
  const _v = new THREE.Vector3();

  /** Task 7's health bars over damaged and selected tanks (when main.js gave play.bars). */
  function drawBars(camera, size) {
    if (!play.bars || !healthBar || !camera || !size) return;
    let n = 0;
    const ids = selection.ids();
    for (const u of units) {
      if (n >= BAR_MAX) break;
      const bar = healthBar(u, ids.includes(u.id));
      if (!bar) continue;
      const c = tanks.centreOf(u.id);
      if (!c) continue;
      _v.set(c.x, c.y + (BAR_ABOVE[u.kind] ?? BAR_ABOVE.light), c.z).project(camera);
      if (_v.z > 1 || _v.z < -1) continue;
      const x = ((_v.x + 1) / 2) * size.width, y = ((1 - _v.y) / 2) * size.height;
      if (x < 0 || x > size.width || y < 0 || y > size.height) continue;
      const it = barItems[n++];
      it.x = x; it.y = y; it.fill = bar.fill; it.tone = bar.tone;
    }
    play.bars.update(barItems, n);
  }

  const play = {
    tanks, selection, view, client,
    /** Task 7's match HUD and health bars: main.js may set them; the HUD is made here otherwise. */
    hud: null,
    bars: null,
    /** The combat view (Task 7) once loaded; until then its group, already in the scene. */
    get combat() { return combat ?? { group: combatRoot, active: false }; },
    get side() { return side; },
    get state() { return state; },
    /** The opening view: none of its own (the level's, until the side is known). */
    startView() { return null; },
    busy() { return state === 'playing' || nowS() < settleUntil || tanks.animating || !!combat?.active; },
    /** One drawn frame: `view` {x, z, radius}; `size` {width, height} CSS px (for the health bars). */
    frame(time, viewRect, camera, size) {
      const f = view.frame(nowS());
      tracks = f.tracks;
      if (f.rebuild) {
        if (wear.clear) { wear.clear(); craterCursor = 0; } else if (f.newMatch) craterCursor = 0;
        if (f.newMatch) combat?.reset?.();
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
      for (const u of units) kinds.set(u.id, u.kind);
      const ids = new Set(selection.ids());
      tanks.showRoutes(units.filter((u) => ids.has(u.id)));
      tanks.update(units, 1, viewRect);
      if (combat) {
        try {
          if (f.events.length) {
            const events = f.events.filter((e) => e.type !== 'crater'); // craters: stamped above
            if (events.length) combat.onEvents(events);
          }
          combat.update(f.result ? NO_SHELLS : f.shells, f.t, undefined, camera);
          combat.setCapture?.(f.capture);
        } catch (err) { console.warn('combat view hook failed:', err); combatRoot.remove(combat.group); combat = null; }
      }
      if (play.hud && inMatch() && view.hasMatch) {
        try { play.hud.update({ time: f.t, capture: f.capture, side, result: f.result }); } catch (err) { console.warn('match HUD hook failed:', err); play.hud = null; }
      }
      drawBars(camera, size);
    },
    /** After a lost WebGL context: the wear map draws the whole track log again. */
    restoreContext() { wear.restampAll(tracks); },
    /** [Rematch] on the end screen. */
    rematch: askRematch,
    /** A tap (as the sandbox's): select, or order the selected tanks at once. */
    tap(x, y, now, project, ground) {
      if (!seated() || state !== 'playing') return;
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
        const sent = client.send({ type: 'move', ids: r.move.ids, x: r.move.x, z: r.move.z });
        tanks.showOrder({ x: r.move.x, z: r.move.z, ok: sent }); // before any answer; 'refused' adds the red ring
      }
      if (r.attack) {
        if (client.send({ type: 'attack', ids: r.attack.ids, target: r.attack.target })) tanks.showTarget(r.attack.target);
        else { // not sent (connection lost): the red ring on the target, as for a move
          const t = units.find((u) => u.id === r.attack.target);
          if (t) tanks.showOrder({ x: t.x, z: t.z, ok: false });
        }
      }
    },
    selectAll() {
      if (!seated()) return;
      selection.all(units, side);
      showSelection();
    },
  };
  overlay.set({ connected, state, joining, side, rematch, result, endHud: false }); // no frame request yet: main.js is still setting up
  return play;
}
