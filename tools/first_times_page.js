// tools/first_times.mjs puts this in the page before anything else runs: it notes every shader program, texture and buffer
// that goes to the graphics card, the page's own time in every animation frame, and the marks of the script. The first
// frame of the battle sets the mark 'battle': all before it happened behind a loading screen. 'hangar' is noted when the
// painted picture over the hangar goes (#416): from then on the player sees what the graphics card has to wait for.
(() => {
  Error.stackTraceLimit = 60;
  const P = WebGL2RenderingContext.prototype, log = globalThis.__gpu = [], src = new WeakMap(), parts = new WeakMap();
  const now = () => +performance.now().toFixed(1);
  globalThis.__mark = (name) => log.push({ t: now(), what: 'mark', name });
  const wrap = (name, before, after) => {
    const was = P[name];
    P[name] = function (...a) { before?.(a); const r = was.apply(this, a); after?.(a); return r; };
  };
  // a frame is `at name (url:line:column)` in Chrome and `name@url:line:column` in WebKit
  const stack = () => new Error().stack.split('\n').slice(2).map((l) => (/^\s*(?:at (?:async )?)?([\w$.<>]+)?(?: ?\(|@| )?.*\/([\w.]+:\d+)/.exec(l) ?? []).slice(1).join('@'))
    .filter((s) => s && !/three|first_times/.test(s)).slice(0, 4).join(' < ');
  // webkit/page.js calls this for a call that held the page up
  globalThis.__wait = (name, t0, ms) => log.push({ t: +t0.toFixed(1), what: 'wait', name, ms, by: stack() });
  // and this after every frame: how long the graphics process went on with it
  globalThis.__busy = (t0, ms) => log.push({ t: +t0.toFixed(1), what: 'busy', ms: +ms.toFixed(2) });
  wrap('shaderSource', ([s, text]) => src.set(s, text));
  wrap('attachShader', ([p, s]) => { if (!parts.has(p)) parts.set(p, []); parts.get(p).push(s); });
  wrap('linkProgram', ([p]) => {
    const text = (parts.get(p) ?? []).map((s) => src.get(s) ?? '').join('\n');
    const defines = [...new Set([...text.matchAll(/^\s*#define (\w+)/gm)].map((m) => m[1]).filter((d) => /^(USE_|DEPTH|FLIP|DOUBLE|SHADER_TYPE|NUM_CLIP)/.test(d)))];
    log.push({ t: now(), what: 'program', name: `${/#define SHADER_TYPE (\w+)/.exec(text)?.[1] ?? 'shader'} ${defines.join(' ')}`, by: stack() });
  });
  wrap('bufferData', null, (a) => { const bytes = typeof a[1] === 'number' ? a[1] : a[4] ? a[4] * a[1].BYTES_PER_ELEMENT : a[1]?.byteLength ?? 0; if (bytes > 30000) log.push({ t: now(), what: 'buffer', kb: bytes / 1024, by: stack() }); });
  const texture = (kb) => (a) => { const k = kb(a); if (k > 60) log.push({ t: now(), what: 'texture', kb: k, by: stack() }); };
  wrap('texImage2D', null, texture((a) => (a.length >= 9 ? a[8]?.byteLength ?? a[3] * a[4] * 4 : (a[5]?.width ?? 0) * (a[5]?.height ?? 0) * 4) / 1024));
  wrap('texSubImage2D', null, texture((a) => (a.length >= 9 ? a[8]?.byteLength ?? a[4] * a[5] * 4 : (a[6]?.width ?? 0) * (a[6]?.height ?? 0) * 4) / 1024));
  wrap('compressedTexImage2D', null, texture((a) => (a[6]?.byteLength ?? 0) / 1024));
  wrap('compressedTexSubImage2D', null, texture((a) => (a[7]?.byteLength ?? 0) / 1024));
  const raf = window.requestAnimationFrame.bind(window);
  let battle = false, hangar = false;
  window.requestAnimationFrame = (f) => raf((at) => {
    if (!battle && globalThis.wolfram?.sandbox?.state === 'playing') { battle = true; globalThis.__mark('battle'); }
    if (!hangar && document.querySelector?.('.stage-hangar.is-gone')) { hangar = true; log.push({ t: now(), what: 'hangar' }); }
    const t0 = performance.now();
    f(at);
    const ms = performance.now() - t0;
    if (ms > 1) log.push({ t: +t0.toFixed(1), what: 'frame', ms });
  });
})();
