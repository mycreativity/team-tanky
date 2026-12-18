// The Mule's pose (#241), pure (no Three.js) so the tests can read it: its two robot arms (a welding torch on the left, a gripper on the right) and its
// cable reel. mule_view.js turns the model's nodes by it; tank_view.js steps it once a frame.
//
// What the rules give (muleInput): a unit's `job`, one of
//   'build'   it stands at a site and builds, finishes or mends: the arms work, the torch sparks
//   'cable'   it lays a cable: the reel turns with the metres driven
//   null      neither: the arms rest along the bed, the reel stands still
// `job` may be the word itself (what #236 can send over the wire, as `unit.job`) or be read from the sim's own list (`unit.jobs[0]`, {type, state}, #233).
// `aim`: where the site lies from the truck (world angle, as a heading: `unit.jobAt`, optional). The arm on that side reaches out to it and the other works a
// piece on the bed; without it, or with the site ahead or behind, both reach out. Towing needs no pose of the arms: the crane swings clear of them
// (tests/mule_pose.test.js).
//
// Angles in radians in the model's frame (x forward, y up, z right), as three.js rotations: `yaw` about y at the foot, `upper` and `fore` about z at the shoulder
// and the elbow, each 0 at rest (the pose the model is made in). The model's own nodes give the pivots, so sturdier arms (#242) need no change here.

export const BLEND_S = 0.9; // seconds from rest to work and back
export const REEL_STEP = Math.PI / 3; // the reel looks the same every sixth turn (six spokes): it coasts on to the next one, where the resting model stands
export const REEL_RADIUS = 0.52; // metres, the wound cable: metres driven / this = radians turned
const REEL_COAST = 1.6; // rad/s at which it comes to rest
export const WELD = { on: 1.5, off: 0.8 }; // seconds the torch burns and moves on

// The arm reaching out over its own side, and the arm at a piece on the bed. `yaw` is for the left (torch) arm; the right one is mirrored.
const OUT = { yaw: -1.5, upper: 0.72, fore: -0.86 };
const BED = { yaw: -0.16, upper: 0.1, fore: 0.03 };
const YAW_REACH = 0.5; // how far an arm turns from straight sideways towards the site

const JOBS = new Set(['build', 'continue', 'mend', 'repair', 'upgrade', 'remove']);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const smooth = (t) => t * t * (3 - 2 * t);
const ease = (v, to, step) => (v < to ? Math.min(to, v + step) : Math.max(to, v - step));

/** What unit `u` does, for the pose: {job: 'build' | 'cable' | null, aim: world angle | null}, written into `out`. Unknown or missing words mean rest. */
export function muleInput(u, out = {}) {
  let job = null;
  const list = u?.jobs;
  if (typeof u?.job === 'string') job = u.job;
  else if (Array.isArray(list) && list.length) job = list[0]?.state === 'work' ? list[0].type : list[0]?.state === 'lay' ? 'cable' : null; // 'lay': any job on the way of its cable
  out.job = job === 'cable' ? 'cable' : JOBS.has(job) ? 'build' : null;
  const at = u?.jobAt, j = list?.[0];
  out.aim = Number.isFinite(at) ? at : out.job === 'build' && Number.isFinite(j?.x) && Number.isFinite(j?.z) ? Math.atan2(j.z - u.z, j.x - u.x) : null;
  return out;
}

/** True when an upgraded Mule (#242; the sim's `upgraded`, repair.js, on the wire as the tank tuple's last field): its up_* pieces are drawn. `level` 2 is the older stand-in. */
export const isUpgraded = (u) => !!u?.upgraded || (u?.level ?? 1) > 1;

/** A Mule's pose, at rest. */
export function createMulePose() {
  return { build: 0, out: { torch: 1, gripper: 1 }, clock: 0, reel: 0, rest: true, spark: 0, torch: { yaw: 0, upper: 0, fore: 0 }, gripper: { yaw: 0, upper: 0, fore: 0 } };
}

function poseArm(arm, mirror, k, out, bias, t, phase) {
  // a slow walk along the seam, a small quick shake on top; no two arms in step
  const a = Math.sin(t * 0.9 + phase), b = Math.sin(t * 1.7 + phase * 2.3), c = Math.sin(t * 6.1 + phase) * 0.012;
  const yaw = (BED.yaw + (OUT.yaw + bias - BED.yaw) * out) + a * (0.1 + 0.16 * out);
  arm.yaw = mirror * yaw * k;
  arm.upper = (BED.upper + (OUT.upper - BED.upper) * out + b * 0.08 * (0.3 + out)) * k;
  arm.fore = (BED.fore + (OUT.fore - BED.fore) * out + (a * b * 0.16 + c) * (0.25 + out)) * k;
}

/**
 * Steps pose `p` on by `dt` seconds. `input` (muleInput), `heading` the hull's (for the aim), `moved` the metres driven in this step (the reel).
 * `rest` is true while every moving part stands as the model is made: the view then draws the truck as one piece.
 * `spark` 0..1: how hard the torch burns now.
 */
export function stepMule(p, input, heading, moved, dt) {
  const busy = input.job === 'build';
  if (p.rest && !busy && input.job !== 'cable') return p; // nothing to do: most Mules, most of the time
  let side = 0, bias = 0;
  if (busy && input.aim !== null) {
    const a = input.aim - heading, across = Math.sin(a), along = Math.cos(a); // across > 0: the site is on the right (z right, headings clockwise from above)
    if (Math.abs(across) > 0.5) { side = Math.sign(across); bias = clamp(Math.asin(clamp(along, -1, 1)), -YAW_REACH, YAW_REACH); }
  }
  const step = dt / BLEND_S;
  p.build = ease(p.build, busy ? 1 : 0, step);
  if (busy) {
    const torch = side > 0 ? 0 : 1, gripper = side < 0 ? 0 : 1;
    if (p.build <= step) { p.out.torch = torch; p.out.gripper = gripper; } // it starts in the right shape
    else { p.out.torch = ease(p.out.torch, torch, step); p.out.gripper = ease(p.out.gripper, gripper, step); }
  }
  if (p.build > 0) p.clock += dt; else p.clock = 0;
  const k = smooth(p.build);
  poseArm(p.torch, 1, k, smooth(p.out.torch), side < 0 ? -bias : 0, p.clock, 0.4);
  poseArm(p.gripper, -1, k, smooth(p.out.gripper), side > 0 ? -bias : 0, p.clock, 2.1);
  const t = p.clock % (WELD.on + WELD.off);
  p.spark = busy && p.build === 1 && t < WELD.on ? Math.min(1, t / 0.12, (WELD.on - t) / 0.12) : 0;
  if (input.job === 'cable') p.reel += Math.max(0, moved) / REEL_RADIUS;
  else if (p.reel > 0) { const to = Math.ceil(p.reel / REEL_STEP - 1e-6) * REEL_STEP; p.reel = Math.min(to, p.reel + REEL_COAST * dt); if (p.reel >= to - 1e-6) p.reel = 0; }
  if (p.reel > Math.PI * 2) p.reel %= Math.PI * 2;
  p.rest = p.build === 0 && p.reel === 0 && input.job !== 'cable';
  return p;
}

const SWING = [1.4, 2.1]; // rad of the crane from straight ahead: from here to there it may lower its jib
/** How far the jib may come down (0..1) with the crane turned `off` rad from the truck's front: not over the cab and the arms, fully once it has swung past them. */
export function jibRoom(off) {
  const a = Math.abs(Math.atan2(Math.sin(off), Math.cos(off)));
  return smooth(clamp((a - SWING[0]) / (SWING[1] - SWING[0]), 0, 1));
}
