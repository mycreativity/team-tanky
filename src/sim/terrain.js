// Terrain types of a hex and how fast a tank drives over them.

export const TERRAIN = Object.freeze({
  SEA: 0,
  SAND: 1,
  GRASS: 2,
  PATH: 3,
  MUD: 4,
  FOREST: 5,
  ROCK: 6,
});

/** Speed in m/s per terrain number. 0 means not passable. */
export const SPEED = [0, 5, 7, 9, 2.5, 0, 0];

export const TERRAIN_NAMES = ['Sea', 'Sand', 'Grass', 'Path', 'Mud', 'Forest', 'Rock'];

export function isPassable(terrain) {
  return SPEED[terrain] > 0;
}
