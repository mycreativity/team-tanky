// What the Tank Works and the Plant show (#240): which of their nodes are drawn and how they move, per state. Apart from the view so tests run
// without three.js, as workshop_look.js. Nothing in the game uses it yet: the power task wires the two kinds into structure_view.js.
//
// The models (tools/blender/kit/power_buildings.py): assets/models/buildings/<id>/<id>_lod1.glb, _lod2.glb, _lod3.glb and <id>_lod1_mask.png. Nodes:
//   base           the static caster
//   door_build, door_repair   (Tank Works, lod1 and lod2) as the Workshop's roller doors, the same pivots and sizes
//   crane_bridge, crane_trolley (Tank Works, lod1 and lod2; at rest in lod3's base): flat in the file, moved by craneAt
//   lights         the lit glass and the lamps: hidden while the building does not work. Draw it unlit (MeshBasicMaterial with vertexColors, hazed) so it reads as light
//                  in the shade too; no shadow
//   flag           a mover (stage.addMover), never a static caster: the stage sets a static caster's `visible` itself. The pole's cloth in the player's colour with the player's sticker on both sides: its material needs the emblem atlas
//                  (createTankMaterial's `emblems`, loadTankEmblems); without it the cloth is plain. Let it receive no shadow (a thin double sheet).
// Rising and damaged are the Workshop's: the rising cut over HEIGHT, the damage smoke. The ruin is a model of its own (#255, ruin_fall.js); until it is
// loaded the old one stands in: the standing model burnt (uChar), sunk and tilted, without lights and flag, the Tank Works' hull down (RUIN_DROP).

/** Per model: `height` (metres over the floor: the rising cut must reach it, so the kind's `height` in the sim's table is at least this, or the view
 * cuts at this one instead), `roof` (where the damage smoke comes from; not from the stack's top), and what shows that it works (powerLook `works`):
 * `chimney` the mouth that gives off steam or smoke (combat_fx.js emitChimney): {u, v} in the sim's frame (u along the heading, v to its right), `y`
 * over the floor, `r` the opening's radius, `tone`; and `lamp`, the green glass signal_lamps.js lights. Both stand where all four sides see them. */
export const POWER_MODELS = {
  tank_works: {
    height: 12.8, roof: 7.6,
    chimney: { u: -5.65, v: -4.65, y: 12, r: 0.66, tone: 'stack' },
    lamp: { u: 6.95, v: 0.85, y: 6.75 },
  },
  plant: {
    height: 9.8, roof: 5.2,
    chimney: { u: -2.75, v: 2.75, y: 6.1, r: 1.35, tone: 'steam' },
    lamp: { u: 1.5, v: -1.5, y: 9.07 },
  },
};

/** The Workshop's green lamp (#241), on its front gable: it burns while the Workshop has power, as POWER_MODELS' `lamp`. */
export const WORKSHOP_LAMP = { u: 6.95, v: -1.95, y: 7.02 };

/** The point `p` ({u, v, y}) of a building {x, z, heading} standing on `floor`, in world metres: {x, y, z}. */
export function worldOf(p, s, floor) {
  const c = Math.cos(s.heading), n = Math.sin(s.heading);
  return { x: s.x + p.u * c - p.v * n, y: floor + p.y, z: s.z + p.u * n + p.v * c };
}

/** Seconds of the working lamp's slow pulse, and how dark it gets between two. */
export const LAMP = { period: 2, low: 0.25 };
/** The working lamp's level (LAMP.low..1) at wall time `t` seconds; `seed` (the building's id) keeps two lamps from pulsing as one. */
export const lampPulse = (t, seed = 0) => LAMP.low + (1 - LAMP.low) * (0.5 + 0.5 * Math.sin((t / LAMP.period + seed * 0.37) * Math.PI * 2)) ** 1.5;

/** Where the crane may go from its rest, metres: the bridge (and the trolley with it) along u, the trolley along v. */
export const CRANE = { from: -5.2, to: 0.2, sway: 0.09, speed: 0.7, pause: 4 };
/** Metres the hull on the crane hangs lower in the old, burnt ruin (it lies on the pad). */
export const RUIN_DROP = 1.9;

/** The crane after `seconds` of work: {u, v} offsets from the rest. It rolls back along the yard, waits, rolls out again and waits. Count the seconds only
 * while the building has power, so it stops where it is and goes on from there. */
export function craneAt(seconds) {
  const way = CRANE.to - CRANE.from, go = way / CRANE.speed, round = 2 * (go + CRANE.pause);
  const t = ((seconds % round) + round) % round;
  const ease = (x) => x * x * (3 - 2 * x);
  const back = t < go ? ease(t / go) : t < go + CRANE.pause ? 1 : t < 2 * go + CRANE.pause ? 1 - ease((t - go - CRANE.pause) / go) : 0;
  const moving = t < go || (t >= go + CRANE.pause && t < 2 * go + CRANE.pause);
  return { u: CRANE.to - way * back, v: moving ? CRANE.sway * Math.sin(t * 1.3) : 0 };
}

/** The flag's swing about its pole, radians, at wall time `t` (the wind blows with or without power). */
export const flagSwing = (t, seed = 0) => 0.16 * Math.sin(t * 0.9 + seed) + 0.07 * Math.sin(t * 2.3 + seed * 1.7);

/** What the power building `id` ('plant' | 'tank_works') shows for structure `s` ({built, ruin, and from the power task (#234): `feeds`, how many buildings a
 * Plant feeds through a whole cable now, or `powered`, whether a Tank Works gets power}): `works` (the steam or smoke, the green lamp, the crane's
 * clock), `lights` (the lit glass), `flag`, and `drop` (metres the crane's trolley hangs lower). A Plant without a cable, or with a cut one, feeds
 * nobody and looks dead. Left out, both count as not working: a missing input shows. In a Bat's dark circle (`dark`, issue #264) it looks dead too:
 * a Plant there still feeds the buildings outside, but its own lights are out. */
export function powerLook(id, s) {
  const works = !s.ruin && !s.dark && (s.built ?? 1) >= 1 && (id === 'plant' ? s.feeds > 0 : s.powered === true);
  return { works, lights: works, flag: !s.ruin, drop: s.ruin ? RUIN_DROP : 0 };
}
