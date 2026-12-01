// Seeded randomness and noise. All randomness in the game comes from here.

export const DEFAULT_SEED = 7;

/** Fast 32-bit seeded random source. Returns a function giving uniform values in [0, 1). */
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Deterministic hash of a seed and an integer lattice point, in [0, 1). */
export function hash2(seed, x, y) {
  let h = (seed >>> 0) ^ Math.imul(x | 0, 0x27d4eb2d) ^ Math.imul(y | 0, 0x165667b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

const smooth = (t) => t * t * (3 - 2 * t);

/** Smooth value noise in [0, 1]. */
export function valueNoise(seed, x, y) {
  const x0 = Math.floor(x), y0 = Math.floor(y);
  const fx = smooth(x - x0), fy = smooth(y - y0);
  const a = hash2(seed, x0, y0), b = hash2(seed, x0 + 1, y0);
  const c = hash2(seed, x0, y0 + 1), d = hash2(seed, x0 + 1, y0 + 1);
  return (a + (b - a) * fx) + ((c + (d - c) * fx) - (a + (b - a) * fx)) * fy;
}

/** Fractal noise in [0, 1]: several octaves of value noise, normalised. */
export function fbm(seed, x, y, octaves = 4) {
  let sum = 0, amp = 1, norm = 0, freq = 1;
  for (let i = 0; i < octaves; i++) {
    sum += amp * valueNoise(seed + i * 101, x * freq, y * freq);
    norm += amp;
    amp *= 0.5;
    freq *= 2;
  }
  return sum / norm;
}

function hashText(text) {
  // FNV-1a over UTF-16 code units
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/**
 * Turns the ?seed= value into an integer 0..2^32-1.
 * null or '' -> DEFAULT_SEED; plain decimal digits within range -> that number;
 * anything else (letters, negative, huge, emoji, text with whitespace) -> FNV-1a hash of the exact text.
 */
export function parseSeedParam(text) {
  if (text === null || text === undefined || text === '') return DEFAULT_SEED;
  if (/^[0-9]+$/.test(text)) {
    const n = Number(text);
    if (n <= 0xffffffff) return n;
  }
  return hashText(text);
}
