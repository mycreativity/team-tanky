// The t87 measurement, run in the page by shot.sh/screenshot.mjs --eval (needs ?debug and trees:impostors):
// per view, interleaved rounds of three configurations in the same page: `models` (impostor distance
// Infinity: today's far pines), `impostors` (the distance main.js set), `none` (impostors set but not
// drawn: the frame without far pines, so models - none is the far pines' cost). Per configuration and
// round 20 renders through tanky.effects.render() with one read-back at the end (the cost-log method),
// once with the cached sun map and once redrawing it every render; median and minimum over the rounds
// (on a busy machine the minimum is the steadier figure).
(async () => {
  const VIEWS = __VIEWS__, ROUNDS = __ROUNDS__, N = 20;
  const t = window.tanky, gl = t.renderer.getContext(), px = new Uint8Array(4);
  document.querySelectorAll('body > :not(canvas)').forEach((e) => { e.style.visibility = 'hidden'; });
  const frames = (n) => new Promise((r) => { let k = 0; const f = () => (++k >= n ? r() : requestAnimationFrame(f)); requestAnimationFrame(f); });
  const ab = typeof t.props.setImpostorDistance === 'function'; // the build before #87 has only its models
  const imp = ab ? t.props.impostorDistance : Infinity;
  const impMeshes = t.props.group.children.filter((m) => m.name.startsWith('pine impostors'));
  const set = async (cfg) => {
    if (ab) t.props.setImpostorDistance(cfg === 'models' ? Infinity : imp);
    for (const m of impMeshes) m.material.visible = cfg !== 'none';
    t.render(); await frames(4);
  };
  const time = (redraw) => {
    const s = performance.now();
    for (let i = 0; i < N; i++) { if (redraw) t.stage.sun.shadow.needsUpdate = true; t.effects.render(); }
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
    return (performance.now() - s) / N;
  };
  const median = (a) => { const b = [...a].sort((x, y) => x - y); return b[b.length >> 1]; };
  const out = [];
  for (const v of VIEWS) {
    if (v === 'overview') { t.rig.focus.x = t.level.minX + t.level.width / 2; t.rig.focus.z = t.level.minZ + t.level.depth / 2; t.rig.viewWidth = 1e6; }
    else { t.rig.focus.x = v[0]; t.rig.focus.z = v[1]; t.rig.viewWidth = v[2]; }
    t.render(); await frames(10);
    const r = { view: v === 'overview' ? 'overview' : v[2], width: Math.round(t.rig.viewWidth) };
    const acc = {};
    for (let k = 0; k < ROUNDS; k++) {
      const order = !ab ? ['models'] : k % 2 ? ['none', 'impostors', 'models'] : ['models', 'impostors', 'none'];
      for (const cfg of order) {
        await set(cfg);
        acc[cfg] ??= { cached: [], redraw: [] };
        t.effects.render();
        acc[cfg].calls = t.renderer.info.render.calls; acc[cfg].tris = t.renderer.info.render.triangles;
        time(false); // warm
        acc[cfg].cached.push(time(false));
        acc[cfg].redraw.push(time(true));
        t.stage.sun.shadow.needsUpdate = true; t.effects.render(); // leave the map as the configuration draws it
      }
    }
    const min = (x) => Math.min(...x);
    for (const [cfg, a] of Object.entries(acc)) {
      r[cfg] = { calls: a.calls, tris: a.tris, cached: +median(a.cached).toFixed(2), redraw: +median(a.redraw).toFixed(2), cachedMin: +min(a.cached).toFixed(2), redrawMin: +min(a.redraw).toFixed(2) };
    }
    out.push(r);
  }
  if (ab) await set('impostors');
  return { buffer: [gl.drawingBufferWidth, gl.drawingBufferHeight], impostorDistance: imp, views: out };
})()
