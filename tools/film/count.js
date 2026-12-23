// What one frame costs a phone (tools/film/film.mjs --count): runs in the page, needs ?debug.
// `layers`: how many times the see-through effects of the battle (particles and explosions) paint the whole screen; `most`: the same over the worst spot, on a grid
// of 32 x 15; `film`: the part of the explosions in `layers`; `by`: the part of each kind of particle (render/combat_fx.js KINDS) and of the explosions, the largest first; `n`: how many
// pictures; with the draw calls and triangles of the whole frame.
const NX = 32, NY = 15, PITCH = Math.sin(50 * Math.PI / 180); // a wave lies on the ground and is seen 50 degrees from above

export async function count() {
  const { KINDS } = await import('/src/render/combat_fx.js'), by = {};
  const { renderer, scene, camera, effects, sandbox } = globalThis.wolfram;
  const V = camera.matrixWorldInverse.elements, P = camera.projectionMatrix.elements, W = renderer.domElement.width, H = renderer.domElement.height;
  const grid = new Float64Array(NX * NY), cw = W / NX, ch = H / NY;
  let total = 0, film = 0, n = 0;
  const depth = (x, y, z) => -(V[2] * x + V[6] * y + V[10] * z + V[14]);
  const screenX = (x, y, z, d) => (P[0] * (V[0] * x + V[4] * y + V[8] * z + V[12]) / d + 1) * W / 2;
  const screenY = (x, y, z, d) => (1 - P[5] * (V[1] * x + V[5] * y + V[9] * z + V[13]) / d) * H / 2;
  const paint = (x0, x1, y0, y1) => { // the part of a rectangle that is on the screen, in pixels
    const l = Math.max(0, x0), r = Math.min(W, x1), t = Math.max(0, y0), b = Math.min(H, y1);
    if (r <= l || b <= t) return 0;
    n++; total += (r - l) * (b - t);
    for (let cx = Math.floor(l / cw); cx < Math.min(NX, Math.ceil(r / cw)); cx++) {
      for (let cy = Math.floor(t / ch); cy < Math.min(NY, Math.ceil(b / ch)); cy++) grid[cy * NX + cx] += Math.max(0, Math.min(r, (cx + 1) * cw) - Math.max(l, cx * cw)) * Math.max(0, Math.min(b, (cy + 1) * ch) - Math.max(t, cy * ch)) / (cw * ch);
    }
    return (r - l) * (b - t);
  };
  for (const o of sandbox.combat.group.children) {
    if (!o.visible) continue;
    if (o.isPoints) { // the particles (render/combat_fx.js, combat_view.js)
      const at = o.geometry.attributes.position.array, look = o.geometry.attributes.aParams.array, u = o.material.uniforms;
      for (let i = 0; i * 3 < at.length; i++) {
        const [x, y, z] = [at[i * 3], at[i * 3 + 1], at[i * 3 + 2]], size = look[i * 4], d = depth(x, y, z);
        if (!(size > 0 && look[i * 4 + 1] > 0 && d > 0)) continue;
        const half = Math.min(u.uMaxPx.value, Math.max(1.5, size * u.uScale.value / d)) / 2, sx = screenX(x, y, z, d), sy = screenY(x, y, z, d);
        by[KINDS[look[i * 4 + 2]]] = (by[KINDS[look[i * 4 + 2]]] ?? 0) + paint(sx - half, sx + half, sy - half, sy + half);
      }
    } else if (o.name === 'explosions') { // the films and their waves (render/blast_film_view.js)
      const { aAt, aLook, aBox, aMore } = o.geometry.attributes, mirrors = o.material.vertexShader.includes('mirrored: '); // before #359 a mirrored picture was not drawn
      for (let i = 0; i < o.geometry.instanceCount; i++) {
        const [x, y, z, age] = aAt.array.subarray(i * 4, i * 4 + 4), d = depth(x, y, z), px = aLook.array[i * 4] * P[5] * H / 2 / d, tall = age < 0 ? PITCH : aMore.array[i * aMore.itemSize + 1];
        if (age >= 0 && aLook.array[i * 4 + 2] < 0 && !mirrors) continue;
        const [l, t, r, b] = aBox.array.subarray(i * 4, i * 4 + 4), sx = screenX(x, y, z, d), sy = screenY(x, y, z, d);
        const part = paint(sx + (l - 0.5) * px, sx + (r - 0.5) * px, sy + (t - 0.5) * px * tall, sy + (b - 0.5) * px * tall), what = age < 0 ? 'film: rings of dust' : 'film: fire and smoke';
        film += part; by[what] = (by[what] ?? 0) + part;
      }
    }
  }
  const { info } = renderer;
  info.autoReset = false; info.reset();
  if (effects) effects.render(); else renderer.render(scene, camera);
  const { calls, triangles } = info.render;
  info.autoReset = true;
  const screen = W * H, share = (v) => +(v / screen).toFixed(2);
  return { layers: share(total), film: share(film), most: +Math.max(...grid).toFixed(1), n, calls, triangles, by: Object.fromEntries(Object.entries(by).filter(([, v]) => v / screen >= 0.05).sort((a, b) => b[1] - a[1]).map(([k, v]) => [k, share(v)])) };
}
