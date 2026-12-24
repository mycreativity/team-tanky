// The Vulture's order on the screen (issue #437; design screens J08ad to J08ag; wiki Spec-2026-12-23-vulture-design): the model behind [Vulture] in the strike
// column (ui/strike_buttons.js), for the sandbox and the online page alike. No DOM and no Three.js (tests/vulture_ui.test.js): the cross and the tick are
// ui/launch_dock.js, the strip on the ground render/strike_marks.js.
//
//   the button there from the start with a Vulture in the loadout: a meter that the fighting fills (sim/airstrike.js); full, it says so once and waits as long as the player likes.
//   armed      nothing is sent. One finger draws: pressed where the strip begins, dragged the way it must fly (down, move, up: input/gestures.js claim); a second finger
//              takes it back and the two pinch. The length is fixed (sim/airstrike.js stripOf), and a strip that would leave the field moves inwards.
//   planned    the finger is up: the strip lies there with the cross and the tick, and a new drag replaces it. Red while its side does not see the middle.
//   the tick   sends it; the column is disarmed. The cross, Escape or the button again: the meter stays full.
//   sent       the own strip stays until its last bomb, from what the match says; so it is there after a reconnect too. The button is grey that long, then
//              gone for the rest of the match: there is one flight in it.
//
// frame() runs every frame; `look.rev` counts the changes the ground must be drawn again for.

import { allows } from '../sim/loadout.js';
import { stripOf } from '../sim/airstrike.js';
import { strikeRefusal } from './help.js';
import { strikeIcon } from './strike_buttons.js';

const SLOP_PX = 10; // as input/gestures.js: less is no direction yet
export const SENT_S = 1.5; // seconds a sent strip stays without a word of the match (online)
const NEAR = 0.1; // metres: the match rounds what it says

/** The bomber from above, nose up, after its model: swept wings, four engines and one fin (art/brand-v2/airstrike_437.py). */
const VULTURE_ICON = strikeIcon('<g stroke="none"><path class="ink" d="M27.7 16.1h2.6v4.9h-2.6zM13.7 16.1h2.6v4.9h-2.6zM33.6 18.8h2.6v4.9h-2.6zM7.8 18.8h2.6v4.9H7.8z"/>'
  + '<path class="ink" d="M22 15.6L43 24.9v2.4L27.6 24.2H16.4L1 27.3v-2.4zM22 32.4l7.3 3v2L22 36.6l-7.3.8v-2z" fill-opacity=".72"/></g>'
  + '<path class="ink edge" d="M22 6.6l1.3 1.3.7 2.3.2 13.2-.2 5.6-1.3 8.4h-1.4L20 29l-.2-5.6.2-13.2.7-2.3z" stroke-width="1.2"/><path class="gap" d="M21.4 31h1.2v6.4h-1.2z"/>');

/**
 * @param {{level: object|null, visible(x, z): boolean, send(o: {x, z, heading}): {ok, reason?}, stripFor?(f): object|null, cue?(name): void, notice?(text): void, now?(): number}} o
 *   visible: whether the side may aim there (bomber.js maySeePlace); stripFor: the strip {x, z, heading} flight `f` still drops bombs on, else null;
 *   notice: a line for when the button is not on the screen; now: seconds
 */
export function createVulture({ level, visible, send, stripFor = (f) => f.strip, cue = () => {}, notice = () => {}, now = () => performance.now() / 1000 }) {
  let side = null, fill = null, flying = false, armed = false, strikes = null, env = null;
  let plan = null; // the strip drawn (stripOf)
  let grab = null; // {x, y, start: {x, z}, moved, was: the plan before it}
  let sent = null; // {strip, until}: asked, the match has not said it yet
  let red = false;
  const known = new Map(); // flight id -> {x, z, heading, strip}
  const state = { level: 0, place: 0, reason: '', hint: '' };
  const look = { rev: 0, strips: [] }; // [{strip, red}]

  const say = (text) => { if (!strikes?.say('vulture', text)) notice(text); };
  function refuse(reason) { cue('refused'); say(strikeRefusal(reason, fill)); }
  const clear = () => { plan = null; grab = null; };

  let shown = 0, changed = false;
  function show(strip, isRed) {
    const s = look.strips[shown];
    if (!s || s.strip !== strip || s.red !== isRed) { look.strips[shown] = { strip, red: isRed }; changed = true; }
    shown++;
  }
  /** The strip of own flight `id` from what the match says of it; the same object while that stays the same. */
  function stripNow(id, s) {
    const k = known.get(id);
    if (k && k.x === s.x && k.z === s.z && k.heading === s.heading) return k.strip;
    const strip = stripOf(level, s.x, s.z, s.heading);
    known.set(id, { x: s.x, z: s.z, heading: s.heading, strip });
    return strip;
  }

  const api = {
    /** The button of the column (strike_buttons.js createStrikeButtons `buttons`). Its place is in button()'s state. */
    strike: {
      id: 'vulture', name: 'Vulture', icon: VULTURE_ICON, place: 2, title: 'Send the Vulture', help: 'strike:airstrike', armedTitle: 'Drag over the ground, the way the Vulture must fly',
      onArm(on) { armed = on; clear(); },
      tap: () => true, // the map's fingers are its own while it is armed (down)
    },
    /** The column, set by main.js; and the screen (main.js placeEnv: ground). */
    set strikes(s) { strikes = s; },
    set env(e) { env = e; },
    get armed() { return armed; },
    /** The strip that lies there with the finger up, or null: the cross and the tick show. */
    get plan() { return grab?.moved ? null : plan; },
    look,
    /** What the button shows (strike_buttons.js update): null when `loadout` has no Vulture, or once it was sent and its last bomb fell. `online` false: no connection. The same object each time. */
    button(loadout = null, online = true) {
      if ((side !== 0 && side !== 1) || !allows(loadout, 'airstrike') || (fill < 0 && !flying)) return null;
      const away = sent !== null || fill < 0;
      state.level = away ? 0 : fill;
      state.place = allows(loadout, 'uav') || allows(loadout, 'bomber') ? 2 : 0; // the third; alone it stands in the upper one
      state.reason = !online ? strikeRefusal('offline') : !away && fill < 100 ? strikeRefusal('filling', fill) : '';
      state.hint = armed && (!plan || grab?.moved) ? 'Drag the way it must fly' : '';
      return state;
    },
    /** One frame: the side the page plays (null: none, or the match is over), how full its meter is (sim/airstrike.js strikeFill) and the flights in the air. Before the column's update. */
    frame(own, full, flights) {
      if (own !== side) { side = own; clear(); sent = null; fill = null; }
      if (full === 100 && fill !== null && fill >= 0 && fill < 100) strikes?.announce('vulture', 'Vulture ready'); // not on a page that comes back to a full one
      fill = full; flying = false;
      shown = 0; changed = false;
      if (side === 0 || side === 1) {
        for (const f of flights) {
          const s = f.side === side ? stripFor(f) : null;
          if (!s) continue;
          const strip = stripNow(f.id, s);
          if (sent && Math.hypot(sent.strip.x - strip.x, sent.strip.z - strip.z) < NEAR) sent = null; // the match has it
          show(strip, false); flying = true;
        }
        if (sent && now() > sent.until) sent = null;
        if (sent) show(sent.strip, false);
        if (plan) { red = !visible(plan.middle.x, plan.middle.z); show(plan, red); }
      }
      if (!flights.length) known.clear();
      if (look.strips.length !== shown) { look.strips.length = shown; changed = true; }
      if (changed) look.rev++;
    },
    /** A pointer went down at (x, y): true while armed, the page does not pan with it. */
    down(x, y) {
      if (!armed || !env || grab) return false;
      const g = env.ground(x, y);
      grab = { x, y, start: g ? { x: g.x, z: g.z } : null, moved: false, was: plan };
      return true;
    },
    /** That pointer moved: the strip turns with it. */
    move(x, y) {
      if (!grab?.start || (!grab.moved && Math.hypot(x - grab.x, y - grab.y) < SLOP_PX)) return;
      const g = env.ground(x, y), s = grab.start;
      if (!g || Math.hypot(g.x - s.x, g.z - s.z) < 1) return; // no direction
      grab.moved = true;
      plan = stripOf(level, s.x, s.z, Math.atan2(g.z - s.z, g.x - s.x));
    },
    /** It was lifted: the strip stays. `lost`: the pointer was taken away, or a second finger makes it a pinch: the strip is as before. */
    up(lost = false) {
      const g = grab;
      grab = null;
      if (!g?.moved) return;
      if (lost) plan = g.was; else { strikes?.say('vulture', ''); cue('button'); } // what an earlier strip was refused for goes
    },
    get holding() { return grab !== null; },
    /** The tick. */
    confirm() {
      if (!plan || grab) return false;
      if (!visible(plan.middle.x, plan.middle.z)) { refuse('seen'); return false; }
      const strip = plan, r = send({ x: strip.x, z: strip.z, heading: strip.heading });
      if (!r?.ok) { say(strikeRefusal(r?.reason, fill)); return false; }
      sent = { strip, until: now() + SENT_S };
      if (strikes) strikes.disarm(); else api.strike.onArm(false);
      return true;
    },
    /** The cross and Escape: nothing is sent. */
    cancel() { if (armed) { if (strikes) strikes.disarm(); else api.strike.onArm(false); } },
    /** The match refused the flight (online, after the tick). */
    refused(reason) { sent = null; say(strikeRefusal(reason, fill)); },
    /** A new match: its ids repeat. */
    reset() { clear(); sent = null; fill = null; known.clear(); },
  };
  return api;
}
