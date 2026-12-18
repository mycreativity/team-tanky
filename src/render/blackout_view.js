// The Bat's blackout on the page (issue #264; wiki Spec-2026-12-17-viper-and-kestrel-design, "The Bat", "What the players see"): the rings of
// match.blackouts (the sandbox) or of the snapshot's `blackouts` (online, protocol.js decodeBlackout), drawn on the ground, both sides alike:
//   charge  a pale-blue ring at the circle's edge that breathes, a bright arc that fills clockwise as the charge runs (the clock), and soft rings
//           that run inward (the shimmer); for the enemy of an unseen Bat (its `bat` is null) also a faint disc where the signal comes from (hx, hz);
//   pulse   a white shock ring sweeps from the middle to the edge in SHOCK s, and behind it the ground turns blue-black;
//   dark    the blue-black disc, a dim edge and an arc that empties as the 12 s run out; it fades back over FADE s at the end.
// While [Blackout] is armed (aim), the reach of each own Bat that can fire is a ring round it.
// One draw call (a ground-marks mesh of its own, tank_view.js createGroundMarks), hidden and not rebuilt while there is nothing to draw; while a
// ring shows it is rebuilt every drawn frame (a few hundred vertices: the animation lives in the vertices).
//
// markDark(structures, blackouts) sets `dark` on the page's own structure objects (online: the decoded tuples) inside a dark circle: lamps, lit
// glass and working looks go out (power_look.js, structure_view.js) and a turret's head sinks. The sandbox's structures carry the sim's own
// `dark` (power.js). darkSide(...) says whether a side's own building is dark now: the HUD's blackout veil (ui/blackout_veil.js).

import { createGroundMarks } from './tank_view.js';
import { RULES } from '../sim/rules.js';

export const SHOCK = 0.4; // s the shock ring takes from the middle to the edge
export const FADE = 1; // s the dark fades back at the end
export const HINT_R = 10; // m: the shimmer is 20 m wide (the spec), its middle within hintRadius of an unseen Bat
const CHARGE = '#58c4ff', CLOCK = '#f2fbff', SHOCK_HEX = '#ffffff', DARK = '#04070d', EDGE = '#2f5a88', REACH = '#9fd8ff';
const TAU = Math.PI * 2, TOP = -Math.PI / 2; // arcs start at the top of the circle as the camera looks (north)
const MARK_VERTS = 6000;

/** Whether (x, z) lies in a dark circle of `blackouts`. */
export function inDark(blackouts, x, z) {
  if (!blackouts?.length) return false;
  for (const b of blackouts) {
    if (b.state !== 'dark') continue;
    const dx = x - b.x, dz = z - b.z;
    if (dx * dx + dz * dz <= b.r * b.r) return true;
  }
  return false;
}

/** Sets `dark` on every structure of `list` (the page's own objects, never the sim's) inside a dark circle; returns how many. */
export function markDark(list, blackouts) {
  let n = 0;
  for (const s of list) {
    const d = !s.ruin && inDark(blackouts, s.x, s.z);
    if (d) { s.dark = true; n++; } else if (s.dark) s.dark = false;
  }
  return n;
}

/** Whether a building of `side` in `list` is dark now (the veil on its screen). */
export function darkSide(list, side) {
  if (side !== 0 && side !== 1) return false;
  for (const s of list) if (s.dark && s.side === side && !s.ruin) return true;
  return false;
}

/** The blackout rings, drawn on the ground. `terrainUniforms` as tank_view's marks; add `view.mesh` to the scene. */
export function createBlackoutView(terrainUniforms) {
  const marks = createGroundMarks(terrainUniforms, MARK_VERTS);
  marks.mesh.name = 'blackout marks';
  marks.mesh.visible = false;
  let drawn = false;
  const m = marks.builder;

  function one(b, t, side) {
    const { x, z, r } = b;
    if (b.state !== 'dark' && t < b.pulse) { // the charge
      const k = Math.min(1, Math.max(0, (t - b.start) / Math.max(1e-3, b.pulse - b.start))), left = b.pulse - t;
      const breath = left < 1 && left > 0.3 ? Math.sin((Math.PI * (1 - left)) / 0.7) : 0; // the ring pulls in by a metre, like a breath
      m.ring(x, z, r - breath, 0, 2.4, CHARGE, 0.55 + 0.25 * Math.sin(t * TAU * (1 + k)));
      if (k > 0) m.arc(x, z, r, 0, 3.2, CLOCK, 0.95, TOP, TOP + k * TAU);
      for (let i = 0; i < 3; i++) {
        const f = (t * 0.6 + i / 3) % 1; // inward
        m.ring(x, z, r * (1 - f), 0, 1.2, CHARGE, 0.28 * f * (0.4 + 0.6 * k));
      }
      if (b.bat == null && b.side !== side && Number.isFinite(b.hx)) { // where the signal comes from: never the unseen Bat's own place
        const h = HINT_R;
        m.fillDisc(b.hx, b.hz, h, 0, CHARGE, 0.1 + 0.06 * Math.sin(t * TAU * 2), 3);
        m.ring(b.hx, b.hz, h, 0, 1, CHARGE, 0.35);
      }
      return;
    }
    const since = t - b.pulse, left = b.end - t;
    const shock = Math.min(1, Math.max(0, since / SHOCK));
    const fade = Math.min(1, Math.max(0, left / FADE));
    const reach = r * (shock < 1 ? 1 - (1 - shock) * (1 - shock) : 1); // eases out
    if (reach > 0.5) m.fillDisc(x, z, reach, 0, DARK, 0.5 * fade, 8);
    m.ring(x, z, r, 0, 1.4, EDGE, 0.7 * fade);
    if (shock < 1) m.ring(x, z, reach, 0, 4 - 2 * shock, SHOCK_HEX, 1 - 0.6 * shock);
    const rest = Math.min(1, Math.max(0, left / Math.max(1e-3, b.end - b.pulse)));
    if (rest > 0) m.arc(x, z, r + 1.5, 0, 2, CHARGE, 0.8 * fade, TOP, TOP + rest * TAU);
  }

  return {
    mesh: marks.mesh,
    /** Whether something shows (the page keeps drawing frames while it does). */
    get animating() { return drawn; },
    /**
     * The rings of `blackouts` at match time `t` for `side` (the viewer: an unseen enemy Bat's hint disc), and `aim` ({bats: [{x, z}]}, or null)
     * the reach of the own Bats that can fire while [Blackout] is armed.
     */
    update(blackouts, t, side, aim = null) {
      const any = !!(blackouts?.length || aim?.bats?.length);
      if (!any) { if (drawn) { m.begin(); m.end(); drawn = false; } return; }
      m.begin();
      if (blackouts) for (const b of blackouts) one(b, t, side);
      if (aim?.bats) for (const p of aim.bats) m.ring(p.x, p.z, RULES.jammer.reach, 0, 2, REACH, 0.6 + 0.2 * Math.sin(t * TAU));
      m.end();
      drawn = true;
    },
  };
}
