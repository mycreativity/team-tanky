// The garage doors of the buildings (t33; the salvage door went with the Mule in #294). Pure data and maths.
// Every door is a plane in the building's local frame (u along its heading, v across: (-sin h, cos h)),
// facing out along `face` radians from the heading; `width` is the opening, `inset` how far the roller
// mesh stands inside the plane (negative: proud of the wall). To add a door: one entry here, then a
// trip that sets tank.exit.door to its index and tank.exit.building to the structure's id (build.js stepExit moves it, doorWanted opens it).
// The HQ (footprint 12 x 16):
//   build    the vehicle bay's front (tools/blender/kit/power_buildings.py: the bay's lane at v -4.9, its door plane 0.6 ahead)
// The HQ extensions (issue #295; tools/sculta/buildings/ext_wheeled, ext_tracked: footprint 10 x 8, front +u):
//   build    the roller door in the middle of the front wall (u +5, v 0, 5 m wide); every unit bought there drives out of it

export const BAY_V = -4.9; // metres, the bay lane's offset along the building's local z, the HQ model's yard (blender y 4.9)
export const BAY_FRONT = 0.6; // metres, the bay's door plane along the heading from the building centre
export const DOORS = [
  { name: 'build', u: BAY_FRONT, v: BAY_V, face: 0, width: 4.6, inset: 0.15 },
];
export const EXTENSION_DOORS = [
  { name: 'build', u: 5, v: 0, face: 0, width: 5, inset: 0.22 },
];
/** The door list of each structure kind with doors. */
export const DOORS_OF = { hq: DOORS, extWheeled: EXTENSION_DOORS, extTracked: EXTENSION_DOORS };
/** The doors of structure kind `kind` that units drive out of, whose way out a building may not close (structures.js canPlace): not the HQ's, its extensions make every unit since #295 (#400). */
export const exitsOf = (kind) => (kind === 'hq' ? [] : DOORS_OF[kind] ?? []);
/** The index of the door `name` of structure kind `kind`. */
export const doorIndex = (kind, name) => DOORS_OF[kind].findIndex((d) => d.name === name);

/** Door `i` of the building `site` {kind, x, z, heading} in the world: its centre {x, z}, outward unit (nx, nz) and the unit along the opening (tx, tz). */
export function doorPlane(site, i) {
  const d = DOORS_OF[site.kind][i], c = Math.cos(site.heading), s = Math.sin(site.heading), a = site.heading + d.face;
  return { x: site.x + c * d.u - s * d.v, z: site.z + s * d.u + c * d.v, nx: Math.cos(a), nz: Math.sin(a), tx: -Math.sin(a), tz: Math.cos(a) };
}

/**
 * Whether the garage doors are wanted open (1) or shut (0), into `out` (a Map structure id -> flags, one per door of its kind; a
 * building nobody passed yet has none): a unit is passing the door and has not cleared it. `tanks` are tanks or decoded snapshot units.
 */
export function doorWanted(tanks, out) {
  for (const f of out.values()) f.fill(0);
  for (let i = 0; i < tanks.length; i++) {
    const e = tanks[i].exit;
    if (!e || !(e.t < e.clear)) continue;
    let f = out.get(e.building);
    if (!f) out.set(e.building, f = [0, 0, 0]);
    f[e.door ?? 0] = 1;
  }
  return out;
}
