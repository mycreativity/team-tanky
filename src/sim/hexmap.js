// The hex map: the level file. One terrain type and one height level per hex,
// stored as flat rows per property, plus two base sites and the seed.

import { neighbors } from './hex.js';
import { TERRAIN, isPassable } from './terrain.js';

export const MAX_LEVEL = 6; // land levels 1..6, sea is 0
export const LEVEL_HEIGHT = 4; // metres per level
export const MAP_FORMAT = 'team-tanky-map';
export const MAP_VERSION = 1;

const DEEP_SEA = -3;
const SHALLOW_SEA = -1.5;
const LAND_BASE = 1.2;

export function createMap(cols, rows, seed) {
  return {
    cols,
    rows,
    seed,
    terrain: new Uint8Array(cols * rows), // 0 = SEA
    level: new Uint8Array(cols * rows),
    bases: [{ col: 0, row: 0 }, { col: 0, row: 0 }],
  };
}

export function inBounds(map, col, row) {
  return Number.isInteger(col) && Number.isInteger(row) &&
    col >= 0 && col < map.cols && row >= 0 && row < map.rows;
}

export function indexOf(map, col, row) {
  return row * map.cols + col;
}

/** Terrain number; outside the map it is sea. */
export function terrainAt(map, col, row) {
  return inBounds(map, col, row) ? map.terrain[indexOf(map, col, row)] : TERRAIN.SEA;
}

/** Height level; outside the map it is 0. */
export function levelAt(map, col, row) {
  return inBounds(map, col, row) ? map.level[indexOf(map, col, row)] : 0;
}

/** Height of the hex in metres. Water lies at y = 0. */
export function elevationOf(map, col, row) {
  if (terrainAt(map, col, row) === TERRAIN.SEA) {
    const touchesLand = neighbors(col, row).some((n) => terrainAt(map, n.col, n.row) !== TERRAIN.SEA);
    return touchesLand ? SHALLOW_SEA : DEEP_SEA;
  }
  return LAND_BASE + (levelAt(map, col, row) - 1) * LEVEL_HEIGHT;
}

/** True when a and b are neighbours inside the map, both passable and at most one level apart. */
export function canCross(map, a, b) {
  if (!inBounds(map, a.col, a.row) || !inBounds(map, b.col, b.row)) return false;
  if (!neighbors(a.col, a.row).some((n) => n.col === b.col && n.row === b.row)) return false;
  if (!isPassable(terrainAt(map, a.col, a.row)) || !isPassable(terrainAt(map, b.col, b.row))) return false;
  return Math.abs(levelAt(map, a.col, a.row) - levelAt(map, b.col, b.row)) <= 1;
}

export function serializeMap(map) {
  const rowsOf = (data) => {
    const out = [];
    for (let r = 0; r < map.rows; r++) {
      out.push(Array.from(data.subarray(r * map.cols, (r + 1) * map.cols)).join(''));
    }
    return out;
  };
  return JSON.stringify({
    format: MAP_FORMAT,
    version: MAP_VERSION,
    cols: map.cols,
    rows: map.rows,
    seed: map.seed,
    bases: map.bases.map((b) => [b.col, b.row]),
    terrain: rowsOf(map.terrain),
    level: rowsOf(map.level),
  }, null, 1);
}

function fail(message) {
  throw new Error(`Invalid map: ${message}`);
}

function readRows(data, name, cols, rows, maxDigit) {
  if (!Array.isArray(data)) fail(`${name} must be a list of ${rows} rows`);
  if (data.length !== rows) fail(`${name} has ${data.length} rows, expected ${rows}`);
  // Allocate only once row 0 is known to have `cols` digits, so absurd cols/rows cannot allocate.
  let out = null;
  for (let r = 0; r < rows; r++) {
    const text = data[r];
    if (typeof text !== 'string') fail(`${name} row ${r} must be a string`);
    if (text.length !== cols) fail(`${name} row ${r} has ${text.length} digits, expected ${cols}`);
    out ??= new Uint8Array(cols * rows);
    for (let c = 0; c < cols; c++) {
      const d = text.charCodeAt(c) - 48;
      if (d < 0 || d > maxDigit) fail(`${name} row ${r}, column ${c}: '${text[c]}' is not a digit from 0 to ${maxDigit}`);
      out[r * cols + c] = d;
    }
  }
  return out;
}

/** Parses a map file. Validates everything first, so it never returns a half-loaded map. */
export function parseMap(text) {
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    fail('not valid JSON');
  }
  if (data === null || typeof data !== 'object' || Array.isArray(data)) fail('expected a JSON object');
  if (data.format !== MAP_FORMAT) fail(`format must be '${MAP_FORMAT}'`);
  if (data.version !== MAP_VERSION) fail(`unsupported version ${data.version}, expected ${MAP_VERSION}`);
  const { cols, rows, seed } = data;
  if (!Number.isInteger(cols) || cols < 1) fail('cols must be a positive integer');
  if (!Number.isInteger(rows) || rows < 1) fail('rows must be a positive integer');
  if (!Number.isInteger(seed) || seed < 0) fail('seed must be a non-negative integer');
  const terrain = readRows(data.terrain, 'terrain', cols, rows, TERRAIN.ROCK);
  const level = readRows(data.level, 'level', cols, rows, MAX_LEVEL);
  if (!Array.isArray(data.bases) || data.bases.length !== 2) fail('bases must be a list of exactly 2 positions');
  const bases = data.bases.map((b, i) => {
    if (!Array.isArray(b) || b.length !== 2 || !Number.isInteger(b[0]) || !Number.isInteger(b[1])) {
      fail(`base ${i} must be [col, row]`);
    }
    const base = { col: b[0], row: b[1] };
    if (!inBounds({ cols, rows }, base.col, base.row)) fail(`base ${i} at [${b[0]}, ${b[1]}] is outside the map`);
    return base;
  });
  return { cols, rows, seed, terrain, level, bases };
}
