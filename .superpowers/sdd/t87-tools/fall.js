// The t87 hand-over check: pines at the impostor switch (inside its band and just beyond it) fall
// (setFalls, issue #33) and one breaks (setPartMask with only the trunk bits, as #81 would); crops
// round them before, while falling and at rest, as PNG data URLs. Run by fall.sh.
(async () => {
  const t = window.tanky, canvas = t.renderer.domElement, cam = t.camera;
  document.querySelectorAll('body > :not(canvas)').forEach((e) => { e.style.visibility = 'hidden'; });
  const frames = (n) => new Promise((r) => { let k = 0; const f = () => (++k >= n ? r() : requestAnimationFrame(f)); requestAnimationFrame(f); });
  t.render(); await frames(5);
  const imp = t.props.impostorDistance, BAND = 20;
  const v = new cam.position.constructor();
  const pines = t.level.props.filter((p) => p.kind.startsWith('pine_') && !p.detail);
  const pick = (lo, hi, avoid) => pines.find((p) => {
    v.set(p.x, p.y + 6, p.z);
    const d = Math.hypot(p.x - cam.position.x, p.y - cam.position.y, p.z - cam.position.z);
    if (d < lo || d > hi || avoid.some((q) => Math.hypot(q.x - p.x, q.z - p.z) < 30)) return false;
    if (pines.some((q) => q !== p && Math.hypot(q.x - p.x, q.z - p.z) < 9)) return false; // a pine on its own, to see it
    v.project(cam);
    return Math.abs(v.x) < 0.9 && Math.abs(v.y) < 0.9;
  });
  const chosen = [];
  for (const [lo, hi] of [[imp + 1, imp + 19], [imp + BAND + 3, imp + BAND + 60], [imp + BAND + 3, imp + BAND + 400]]) {
    const p = pick(lo, hi, chosen);
    if (p) chosen.push(p);
  }
  const W = canvas.width, H = canvas.height, S = Math.round(H * (window.FALL_CROP || 0.07));
  const c2 = document.createElement('canvas'); c2.width = S; c2.height = S;
  const g = c2.getContext('2d');
  const crop = (p) => {
    v.set(p.x, p.y + 5, p.z).project(cam);
    const x = Math.round((v.x * 0.5 + 0.5) * W - S / 2), y = Math.round((0.5 - v.y * 0.5) * H - S / 2);
    g.drawImage(canvas, x, y, S, S, 0, 0, S, S);
    return c2.toDataURL('image/png');
  };
  const shoot = () => { t.effects.render(); return chosen.map(crop); };
  const dist = chosen.map((p) => +Math.hypot(p.x - cam.position.x, p.y - cam.position.y, p.z - cam.position.z).toFixed(1));
  const out = { impostorDistance: imp, ids: chosen.map((p) => p.id), dist, frames: [] };
  out.frames.push({ label: 'standing', shots: shoot() });
  // the first two fall, the third breaks
  const fallTime = 1.5, now0 = 100; // RULES.trees.fallTime
  const list = chosen.slice(0, 2).map((p, i) => ({ id: p.id, t: now0, dx: i ? -0.6 : 0.8, dz: i ? 0.8 : 0.6 }));
  const setFalls = t.props.setFalls;
  t.stage.setTreeFalls = () => {}; // the page's own frames (no match here) would clear the list
  for (const u of [0.01, 0.4, 0.8, 1.0, 1.5]) {
    setFalls(list, now0 + u * fallTime);
    t.render(); await frames(3);
    out.frames.push({ label: `fall u=${u}`, shots: shoot() });
  }
  if (chosen[2]) { t.props.setPartMask(chosen[2].id, 1 | (1 << 15)); t.render(); await frames(3); }
  out.frames.push({ label: 'third broken (trunk only)', shots: shoot() });
  out.fell = t.props.group.children.filter((m) => m.name.startsWith('felled')).length;
  return out;
})()
