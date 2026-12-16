// The page's one loading progress (load_progress.js) and the counter the fetchers pass their
// responses through, so the bar sees the bytes as they arrive.

import { createProgress } from './load_progress.js';

export const progress = createProgress();

/**
 * `response` with its body counted into the progress under `path` (the file's path from the
 * site's root, as in the manifests). It reads like the original (headers, status, blob, text).
 * A response without a body (a test double) or an HTTP error is returned as it is.
 */
export function track(response, path) {
  if (!response.body || !response.ok) return response;
  const id = path.replace(/^\.\//, '');
  const reader = response.body.getReader();
  let n = 0;
  const body = new ReadableStream({
    async pull(controller) {
      const { done, value } = await reader.read(); // a failure here fails the body, as before
      if (done) { progress.done(id); controller.close(); return; }
      n += value.byteLength;
      progress.bytes(id, n);
      controller.enqueue(value);
    },
    cancel: (reason) => reader.cancel(reason),
  });
  return new Response(body, { status: response.status, statusText: response.statusText, headers: response.headers });
}

/**
 * Registers what the page will fetch, with the sizes from the size lists (levels/<name>/sizes.json,
 * assets/sizes.json; tools/write_sizes.mjs), before the first byte. `textures`: whether the painted
 * ground loads (not with textures:low); `compressed`: as ASTC (#135: assets/compressed/ and the
 * atlas.json, not the JPG/PNG); `groundFar`: whether the level's far bake loads (#213, ground_far.*, when the
 * level has one). A missing or broken list registers nothing for that part:
 * the files then count as they start (an equal weight each), and the page loads all the same.
 */
export async function expectSizes(levelName, { textures = true, compressed = false, groundFar = false, fetchFn = globalThis.fetch.bind(globalThis), into = progress } = {}) {
  const list = async (url) => {
    try {
      const r = await fetchFn(url);
      return r.ok ? await r.json() : null;
    } catch {
      return null;
    }
  };
  const [level, assets] = await Promise.all([list(`levels/${levelName}/sizes.json`), list('assets/sizes.json')]);
  if (level?.files) for (const [path, n] of Object.entries(level.files)) if (groundFar || !/\/ground_far\.\w+$/.test(path)) into.expect(path, n);
  if (assets?.files) {
    for (const [path, n] of Object.entries(assets.files)) {
      const ground = compressed
        ? path.startsWith('assets/compressed/') || path === 'assets/decals/atlas.json'
        : path.startsWith('assets/textures/') || path.startsWith('assets/decals/');
      // the tanks' models, masks and digit atlas, the level's kit models, every paint mask and the impostor atlas (main.js keeps the ones it loads: progress.only)
      const own = path.startsWith('assets/models/units/') || path.startsWith('assets/models/buildings/') || path.startsWith('assets/models/pines_impostor')
        || (level?.models ?? []).some((m) => `assets/models/${m}.glb` === path);
      if ((ground && textures) || own) into.expect(path, n);
    }
  }
  return !!(level?.files || assets?.files);
}
