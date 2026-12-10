// The t87 zoom sequence (no screen recording headless): the view widened in small steps through the
// impostor switch, a crop of each frame as a JPEG data URL, for `impostors` and for `models`
// (impostor distance Infinity) in the same page. Run by seq.sh.
(async () => {
  const [X, Z, W0, W1, STEP] = __ARGS__, CROP = __CROP__;
  const t = window.tanky, canvas = t.renderer.domElement;
  document.querySelectorAll('body > :not(canvas)').forEach((e) => { e.style.visibility = 'hidden'; });
  const frames = (n) => new Promise((r) => { let k = 0; const f = () => (++k >= n ? r() : requestAnimationFrame(f)); requestAnimationFrame(f); });
  const imp = t.props.impostorDistance;
  const c2 = document.createElement('canvas'); c2.width = CROP[2]; c2.height = CROP[3];
  const g = c2.getContext('2d');
  const out = { impostorDistance: imp, impostors: [], models: [] };
  for (const cfg of ['impostors', 'models']) {
    t.props.setImpostorDistance(cfg === 'models' ? Infinity : imp);
    for (let w = W0; w <= W1 + 1e-6; w += STEP) {
      t.rig.focus.x = X; t.rig.focus.z = Z; t.rig.viewWidth = w;
      t.render(); await frames(3);
      t.effects.render();
      g.drawImage(canvas, CROP[0], CROP[1], CROP[2], CROP[3], 0, 0, CROP[2], CROP[3]);
      out[cfg].push(c2.toDataURL('image/jpeg', 0.95));
    }
  }
  t.props.setImpostorDistance(imp);
  return out;
})()
