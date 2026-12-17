// The garage doors of a base building (t33 build, t34 salvage, t40 repair). Pure data and maths.
// Every door is a plane in the building's local frame (u along its heading, v across: (-sin h, cos h)),
// facing out along `face` radians from the heading; `width` is the opening, `inset` how far the roller
// mesh stands inside the plane (negative: proud of the wall). To add a door: one entry here, then a
// trip that sets tank.exit.door to its index (build.js stepExit moves it, doorWanted opens it).
//   build    the vehicle bay's front (tools/blender/kit/power_buildings.py: the bay's lane at v -4.9, its door plane 0.6 ahead)
//   salvage  the command block's outer side wall (v +7.6, the footprint is v +-8), near its back: wreck deliveries
//   repair   the vehicle bay's outer side wall (v -7.6), behind its front: damaged tanks (repair.js)
// The Workshop (story 06; tools/blender/kit/buildings.py: footprint 14 x 12, the hangar on v -6..+2, the yard strip v +2..+6):
//   build    the hangar's big front roller door (u +7, centred on the hangar at v -2, not v 0 as the story sketched: a door at
//            v 0 would run into the yard strip); a Bison or Scorpion bought at the Workshop drives out of it
//   repair   the hangar's outer side wall (v -6), behind the middle (u -2): damaged Bisons and Scorpions
// A tank passing a Workshop door has tank.exit.building = the structure id (null / absent: the HQ's doors).

export const BAY_V = -4.9; // metres, the bay lane's offset along the building's local z, the HQ model's yard (blender y 4.9)
export const BAY_FRONT = 0.6; // metres, the bay's door plane along the heading from the building centre
export const DOORS = [
  { name: 'build', u: BAY_FRONT, v: BAY_V, face: 0, width: 4.6, inset: 0.15 },
  { name: 'salvage', u: -3.4, v: 7.6, face: Math.PI / 2, width: 4, inset: -0.1 },
  { name: 'repair', u: -3, v: -7.6, face: -Math.PI / 2, width: 4, inset: -0.1 },
];
export const DOOR_COUNT = DOORS.length;
export const WORKSHOP_DOORS = [
  { name: 'build', u: 7, v: -2, face: 0, width: 5, inset: 0.15 },
  { name: 'repair', u: -2, v: -6, face: -Math.PI / 2, width: 5, inset: -0.1 },
];
/** The door list of a building type: 'hq' (the base building) or a structure kind with doors ('workshop'). */
export const DOORS_OF = { hq: DOORS, workshop: WORKSHOP_DOORS };
/** The index of the door `name` of building type `type`. */
export const doorIndex = (type, name) => DOORS_OF[type].findIndex((d) => d.name === name);

/** Door `i` of the building `site` {x, z, heading} (of type `type`) in the world: its centre {x, z}, outward unit (nx, nz) and the unit along the opening (tx, tz). */
export function doorPlane(site, i, type = 'hq') {
  const d = DOORS_OF[type][i], c = Math.cos(site.heading), s = Math.sin(site.heading), a = site.heading + d.face;
  return { x: site.x + c * d.u - s * d.v, z: site.z + s * d.u + c * d.v, nx: Math.cos(a), nz: Math.sin(a), tx: -Math.sin(a), tz: Math.cos(a) };
}

/**
 * Whether each side's HQ garage doors are wanted open (1) or shut (0), into `out` (index side * DOOR_COUNT + door): a unit is passing
 * the door and has not cleared it. `tanks` are tanks or decoded snapshot units. A unit passing a Workshop door (exit.building set)
 * opens that building's door in `byBuilding` (a Map structure id -> flags, one per door of its type) when given, never the HQ's.
 */
export function doorWanted(tanks, out, byBuilding = null) {
  out.fill(0);
  if (byBuilding) for (const f of byBuilding.values()) f.fill(0);
  for (let i = 0; i < tanks.length; i++) {
    const e = tanks[i].exit;
    if (!e || !(e.t < e.clear)) continue;
    if (e.building) {
      if (!byBuilding) continue;
      let f = byBuilding.get(e.building);
      if (!f) byBuilding.set(e.building, f = [0, 0]);
      f[e.door ?? 0] = 1;
    } else out[tanks[i].side * DOOR_COUNT + (e.door ?? 0)] = 1;
  }
  return out;
}

export const newDoorFlags = () => new Array(2 * DOOR_COUNT).fill(0);

