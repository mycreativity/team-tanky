// What the Tank Works and the Plant show (#240): which of their nodes are drawn and how they move, per state. Apart from the view so tests run
// without three.js, as workshop_look.js. Nothing in the game uses it yet: the power task wires the two kinds into structure_view.js.
//
// The models (tools/blender/kit/power_buildings.py): assets/models/buildings/<id>/<id>_lod1.glb, _lod2.glb, _lod3.glb and <id>_lod1_mask.png. Nodes:
//   base           the static caster
//   door_build, door_repair   (Tank Works, lod1 and lod2) as the Workshop's roller doors, the same pivots and sizes
//   crane_bridge, crane_trolley (Tank Works, lod1 and lod2; at rest in lod3's base): flat in the file, moved by craneAt
//   lights         the lit glass and the lamps: hidden without power. Draw it unlit (MeshBasicMaterial with vertexColors, hazed) so it reads as light
//                  in the shade too; no shadow
//   flag           a mover (stage.addMover), never a static caster: the stage sets a static caster's `visible` itself. The pole's cloth in the player's colour with the player's sticker on both sides: its material needs the emblem atlas
//                  (createTankMaterial's `emblems`, loadTankEmblems); without it the cloth is plain. Let it receive no shadow (a thin double sheet).
// Rising, damaged and ruin are the Workshop's: the rising cut over HEIGHT, the damage smoke, uChar with the sink and the tilt. A ruin shows no lights and
// no flag, and the Tank Works' hull has come down (RUIN_DROP).

/** Per model: `height` (metres over the floor: the rising cut must reach it, so the kind's `height` in the sim's table is at least this, or the view
 * cuts at this one instead), `roof` (where the damage smoke comes from; not from the stack's top), and `steam`: the points the game's smoke system feeds
 * while the building has power: {u, v} in the sim's frame (u along the heading, v to its right), `y` over the floor, `r` the opening's radius,
 * `tone` steam (white, thin, gone after about 6 m) or smoke (grey), `rate` puffs a second, `size` a puff's first radius. combat_fx.js's 'wisp' does for both
 * until they get a kind of their own (the sheets of #240 use it). */
export const POWER_MODELS = {
  tank_works: {
    height: 12.8, roof: 7.6,
    steam: [{ u: -5.65, v: -4.65, y: 12, r: 0.66, tone: 'smoke', rate: 3, size: 0.6 }],
  },
  plant: {
    height: 9.8, roof: 5.2,
    steam: [{ u: -2.75, v: 2.75, y: 6.1, r: 1.35, tone: 'steam', rate: 4, size: 1.2 }],
  },
};

/** Where the crane may go from its rest, metres: the bridge (and the trolley with it) along u, the trolley along v. */
export const CRANE = { from: -5.2, to: 0.2, sway: 0.09, speed: 0.7, pause: 4 };
/** Metres the hull on the crane hangs lower in a ruin (it lies on the pad). */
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

/** What a power building shows for structure `s` ({built, ruin, powered}): `lights`, `moving` (the crane's clock runs, the steam points are fed),
 * `flag`, and `drop` (metres the crane's trolley hangs lower). `powered` left out counts as with power. */
export function powerLook(s) {
  const done = !s.ruin && (s.built ?? 1) >= 1, on = done && s.powered !== false;
  return { lights: on, moving: on, flag: !s.ruin, drop: s.ruin ? RUIN_DROP : 0 };
}
