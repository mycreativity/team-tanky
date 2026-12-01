// Hexagon math. Pointy-top hexes in "odd-r" offset layout: rows run along X and
// odd rows are shifted half a hex towards +X. Hexes are level data only.
// Direction names: E is +X, N is towards -Z (row - 1), S is towards +Z (row + 1).

export const HEX_SIZE = 7; // centre to corner, metres
export const HEX_SPACING = HEX_SIZE * Math.sqrt(3); // between centres of neighbours
export const ROW_SPACING = HEX_SIZE * 1.5; // between rows

export function hexCenter(col, row) {
  return { x: (col + 0.5 * (row & 1)) * HEX_SPACING, z: row * ROW_SPACING };
}

/** The hex containing a world point (cube coordinates internally, then rounded). */
export function worldToHex(x, z) {
  const qf = ((Math.sqrt(3) / 3) * x - z / 3) / HEX_SIZE;
  const rf = ((2 / 3) * z) / HEX_SIZE;
  const sf = -qf - rf;
  let q = Math.round(qf), r = Math.round(rf), s = Math.round(sf);
  const dq = Math.abs(q - qf), dr = Math.abs(r - rf), ds = Math.abs(s - sf);
  if (dq > dr && dq > ds) q = -r - s;
  else if (dr > ds) r = -q - s;
  // "+ 0" turns -0 into 0
  return { col: q + (r - (r & 1)) / 2 + 0, row: r + 0 };
}

// Neighbour offsets in the fixed order E, NE, NW, W, SW, SE, for even and odd rows.
const EVEN = [[1, 0], [0, -1], [-1, -1], [-1, 0], [-1, 1], [0, 1]];
const ODD = [[1, 0], [1, -1], [0, -1], [-1, 0], [0, 1], [1, 1]];

/** The six neighbours in the order E, NE, NW, W, SW, SE. No bounds check. */
export function neighbors(col, row) {
  const d = row & 1 ? ODD : EVEN;
  return d.map(([dc, dr]) => ({ col: col + dc, row: row + dr }));
}

function toCube(col, row) {
  const q = col - (row - (row & 1)) / 2;
  return { q, r: row, s: -q - row };
}

/** Number of steps between two hexes. */
export function hexDistance(a, b) {
  const p = toCube(a.col, a.row), o = toCube(b.col, b.row);
  return Math.max(Math.abs(p.q - o.q), Math.abs(p.r - o.r), Math.abs(p.s - o.s));
}

/** Six corner points, starting at the top and going clockwise seen from above (+Y). */
export function hexCorners(col, row) {
  const c = hexCenter(col, row);
  const out = [];
  for (let i = 0; i < 6; i++) {
    const a = (Math.PI / 180) * (60 * i - 90);
    out.push({ x: c.x + HEX_SIZE * Math.cos(a), z: c.z + HEX_SIZE * Math.sin(a) });
  }
  return out;
}

/** Midpoint of the shared edge of two neighbouring hexes. */
export function edgeMidpoint(a, b) {
  const p = hexCenter(a.col, a.row), q = hexCenter(b.col, b.row);
  return { x: (p.x + q.x) / 2, z: (p.z + q.z) / 2 };
}
