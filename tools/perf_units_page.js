// Issue #130: the render side of the unit-count measurement, run in the page by tools/perf_units_render.sh
// (tools/screenshot.mjs --eval "$(cat tools/perf_units_page.js)") on ?sandbox&debug&level=valley_01.
// For 10, 25, 50 and 100 tanks (half per side, two light to one heavy, in blocks on open ground west and
// east of the centre, every tank attacking the nearest enemy, hit points so high that none dies) it
// returns per count: the page's own frame time (median and p90 of the frame meter over 4 s, sim and
// all), draw calls and triangles of one frame, ms of one renderer.render() alone (CPU: the JavaScript
// side, three.js and WebGL calls) and with a 1-pixel read-back (CPU and GPU), and the GPU's name.
(async () => {
  const t = window.wolfram, s = t?.sandbox;
  if (!s) return 'needs ?sandbox&debug';
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const match = () => s.match ?? null;
  const live = (side) => t.sandbox.state(side);
  const FIGHT = [{ x: 140, z: 130, facing: 0 }, { x: 320, z: 140, facing: Math.PI }];
  const gl = t.renderer.getContext(), px = new Uint8Array(4);
  const ext = gl.getExtension('WEBGL_debug_renderer_info');
  const gpu = gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER);
  const median = (a, q = 0.5) => { const b = a.slice().sort((x, y) => x - y); return b[Math.min(b.length - 1, Math.floor(b.length * q))]; };
  const out = [];
  for (const n of [10, 25, 50, 100]) {
    for (const side of [0, 1]) {
      let have = live(side).length, i = have;
      while (have < n / 2) { s.spawn(side, i % 3 === 2 ? 'heavy' : 'light', FIGHT[side].x, FIGHT[side].z, FIGHT[side].facing); have++; i++; }
      const placed = s.place(side, FIGHT[side].x, FIGHT[side].z, FIGHT[side].facing);
      if (!placed.ok) return { error: 'place', side, n, placed };
      s.hurt(side, 1e9);
    }
    for (const side of [0, 1]) {
      const enemies = live(1 - side);
      for (const u of live(side)) {
        let best = null, bestD = Infinity;
        for (const e of enemies) { const d = Math.hypot(e.x - u.x, e.z - u.z); if (d < bestD) { best = e; bestD = d; } }
        if (best) s.attack(side, best.id, [u.id]);
      }
    }
    await sleep(2500); // they drive off and start firing
    const frames = [];
    const end = performance.now() + 4000;
    while (performance.now() < end) { await sleep(100); if (Number.isFinite(t.meter.ms)) frames.push(t.meter.ms); }
    t.renderer.render(t.scene, t.camera);
    const { calls, triangles } = t.renderer.info.render;
    let meshes = 0; t.scene.traverseVisible((o) => { if (o.isMesh) meshes++; });
    const time = (fn, k = 30) => { for (let j = 0; j < 5; j++) fn(); const r = []; for (let j = 0; j < 3; j++) { const a = performance.now(); for (let m = 0; m < k; m++) fn(); r.push((performance.now() - a) / k); } return median(r); };
    const cpu = time(() => t.renderer.render(t.scene, t.camera));
    const full = time(() => { t.renderer.render(t.scene, t.camera); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); });
    out.push({ tanks: live(0).length + live(1).length, frameMs: +median(frames).toFixed(1), frameP90: +median(frames, 0.9).toFixed(1),
      calls, triangles, meshes, renderCpuMs: +cpu.toFixed(2), renderGpuMs: +full.toFixed(2) });
  }
  return { gpu, buffer: `${gl.drawingBufferWidth}x${gl.drawingBufferHeight}`, ratio: t.renderer.getPixelRatio(), rows: out };
})()
