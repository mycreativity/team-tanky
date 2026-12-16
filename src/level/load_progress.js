// The loading progress as a pure model (no DOM, no fetch): the files to fetch with their
// announced sizes, the bytes received per file, and from that one fraction that only goes up.
//
//   - The download is DOWNLOAD_SHARE of the bar. The work after the last byte (decoding, building
//     the meshes) is the rest, in STEPS marked steps (step()), so the bar does not sit at 100 %
//     while a phone still works. Only finish() (the first frame) makes it 1.
//   - A file's size is its size on disk (the manifests, tools/write_sizes.mjs): the stream gives
//     the decoded bytes, also when the server gzips. A file without a size weighs the mean of the
//     known ones; with no size at all every file weighs the same and counts when it is done.
//   - A file that arrives bigger than announced counts as what arrived. A retry that starts its
//     byte count again keeps the largest count. A file registered late grows the total; the
//     fraction then waits instead of going back.
//   - stalled(): no byte, file or step for STALL_MS while the download is not complete.

export const DOWNLOAD_SHARE = 0.85;
export const STEPS = 3; // marked steps after the download (main.js)
export const STALL_MS = 15000;
const GROUPS = ['level', 'models', 'ground']; // the order the line names them in

/** The group a file belongs to, by its path: what the line says is loading. */
export function groupOf(path) {
  if (/^levels\/[^/]+\/ground_far\./.test(path)) return 'ground'; // the far bake (#213): main.js fetches it with the ground, load_level.js does not know it
  if (path.startsWith('levels/')) return 'level';
  if (path.startsWith('assets/models/')) return 'models';
  if (path.startsWith('assets/textures/') || path.startsWith('assets/decals/') || path.startsWith('assets/compressed/')) return 'ground';
  return 'other';
}

/** `now` (ms) is for the tests. */
export function createProgress({ now = () => Date.now() } = {}) {
  const files = new Map(); // path -> {size|null, got, done, group}
  let steps = 0, stepText = '', finished = false, peak = 0, last = now();
  const touch = () => { last = now(); };

  function entry(path, size) {
    let f = files.get(path);
    if (!f) files.set(path, (f = { size: null, got: 0, done: false, group: groupOf(path) }));
    if (typeof size === 'number' && size >= 0) f.size = size;
    return f;
  }

  function download() {
    let known = 0, knownBytes = 0, unknown = 0;
    for (const f of files.values()) if (f.size !== null) { known++; knownBytes += Math.max(f.size, f.got); } else unknown++;
    if (known + unknown === 0) return 0;
    // no sizes at all: one weight each, counted when done; else unknown files weigh the mean of the known
    const guess = known ? knownBytes / known : 1;
    let total = 0, loaded = 0;
    for (const f of files.values()) {
      const w = f.size !== null ? Math.max(f.size, f.got) : known ? Math.max(guess, f.got) : 1;
      total += w;
      loaded += f.done ? w : f.size !== null || known ? Math.min(f.got, w * (f.size !== null ? 1 : 0.95)) : 0;
    }
    return total ? loaded / total : 0;
  }

  return {
    /** A file to fetch, with its size when known. Keeps what it has already received. */
    expect(path, size) { entry(path, size); },
    /** The file's bytes so far in this try. */
    bytes(path, n) { const f = entry(path); if (n > f.got) f.got = n; touch(); },
    done(path) { entry(path).done = true; touch(); },
    drop(path) { files.delete(path); },
    /** Keeps only `paths` of `group`: the page does not fetch the others. */
    only(group, paths) {
      const keep = new Set(paths);
      for (const [p, f] of files) if (f.group === group && !keep.has(p)) files.delete(p);
    },
    /** Every file of `group` counts as done (the group failed and the page goes on without it). */
    settle(group) { for (const f of files.values()) if (f.group === group) f.done = true; touch(); },
    /** A processing step starts (the previous ones are done); `text` is its line. */
    step(text) { steps = Math.min(STEPS, steps + 1); stepText = text; touch(); },
    finish() { finished = true; },
    /** 0..1, never going down; 1 only after finish(). */
    fraction() {
      if (finished) return (peak = 1);
      const f = DOWNLOAD_SHARE * download() + (1 - DOWNLOAD_SHARE) * (steps / STEPS);
      peak = Math.max(peak, Math.min(f, 0.999));
      return peak;
    },
    /** The first group with a file not done yet ('level', 'models', 'ground'), or null. */
    line() {
      for (const g of GROUPS) for (const f of files.values()) if (f.group === g && !f.done) return g;
      return null;
    },
    stepText: () => stepText,
    stalled: () => !finished && download() < 1 && now() - last > STALL_MS,
    get finished() { return finished; },
    get hasFiles() { return files.size > 0; },
  };
}
