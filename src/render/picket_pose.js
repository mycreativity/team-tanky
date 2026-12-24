// The Armadillo in its hole (#431), pure (no Three.js) so the tests and the model script agree on it: how deep the hull sinks and how far the bank of earth is up.
//
// The bank is a part of the hull's mesh, _PART EARTH, stored RISE m under its place (tools/blender/kit/picket.py): the vehicle's shader lifts it by the
// digging, so it costs no draw call and lies under the ground while the unit drives. The sim keeps `unfold` 0 (driving) to 1 (dug in), dig.js.

export const EARTH = 17; // _PART of the bank (picket.py EARTH)
export const SINK = 0.55; // metres the hull sinks (picket.py SINK)
export const RISE = 1.7; // metres the bank comes up in the hull's frame (picket.py RISE)

/** How far it is dug in as drawn, 0..1, for the sim's `unfold`: slow at both ends. */
export const dugOf = (unfold) => { const k = Math.min(1, Math.max(0, unfold || 0)); return k * k * (3 - 2 * k); };
