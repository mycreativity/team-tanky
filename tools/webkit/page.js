// webkit/window.mjs puts this in the page before anything else runs, with `options` ({cold}) in front of it. It gives the
// page a clock of its own, passes its errors on, notes every call to the graphics card that holds it up and how long the
// graphics process is busy with every frame, and with `cold` makes every shader one that WebKit has never seen.
(() => {
  const P = WebGL2RenderingContext.prototype;

  // A frame WebKit shows goes to the chip at once, and the chip is three frames behind at most. A page nobody sees is never
  // shown, so both are done here: without them a frame waited longer for the chip than it does on a phone (#418).
  const own = Object.fromEntries(['flush', 'getError', 'fenceSync', 'getSyncParameter', 'deleteSync'].map((name) => [name, P[name]])); // not noted below
  const getContext = HTMLCanvasElement.prototype.getContext;
  let view = null, asked = 0; // view: what the battle is drawn with
  const behind = []; // a fence after every frame the chip has not finished
  HTMLCanvasElement.prototype.getContext = function (...a) {
    const gl = getContext.apply(this, a);
    if (this.id === 'view' && gl !== view) {
      view = gl;
      this.addEventListener('webglcontextlost', () => { behind.length = 0; });
    }
    return gl;
  };
  const mayDraw = (t) => {
    if (behind.length < 3) return true;
    if (t - asked < 0.4) return false; // asking keeps the graphics process busy too
    asked = t;
    while (behind.length && own.getSyncParameter.call(view, behind[0], 0x9114) === 0x9119) own.deleteSync.call(view, behind.shift()); // SYNC_STATUS, SIGNALED
    return behind.length < 3;
  };
  const show = () => {
    if (view.isContextLost()) return; // a fence of a lost context is never reached
    const t = performance.now(), code = own.getError.call(view); // answers when the graphics process has done all the page asked
    globalThis.__busy?.(t, performance.now() - t); // before the fence, which waits for that too
    if (code) tell(`WebGL error 0x${code.toString(16)}`);
    behind.push(own.fenceSync.call(view, 0x9117, 0)); // SYNC_GPU_COMMANDS_COMPLETE
    own.flush.call(view);
  };

  // a page of a locked screen gets no animation frames and slow timers: both run from a message loop here, 60 frames a
  // second at most, or with __heavy (first_times.mjs --heavy) as many as the chip can draw
  Object.defineProperty(document, 'hidden', { get: () => false, configurable: true });
  Object.defineProperty(document, 'visibilityState', { get: () => 'visible', configurable: true });
  document.addEventListener('visibilitychange', (e) => e.stopImmediatePropagation(), true);
  const tell = (text) => window.webkit?.messageHandlers?.error?.postMessage(String(text).slice(0, 300));
  let frames = [], id = 0, last = performance.now();
  const timers = new Map(), loop = new MessageChannel();
  const run = (f, ...a) => { try { typeof f === 'function' ? f(...a) : (0, eval)(f); } catch (e) { console.error(e); } };
  loop.port1.onmessage = () => {
    const t = performance.now();
    for (const [k, o] of [...timers]) if (timers.has(k) && t >= o.at) { if (o.every === null) timers.delete(k); else o.at = t + Math.max(4, o.every); run(o.f, ...o.a); }
    if (t - last >= (globalThis.__heavy ? 0 : 16) && mayDraw(t)) {
      last = t;
      const go = frames;
      frames = [];
      for (const [, f] of go) run(f, t);
      if (view && go.length) show();
      // a picture can only be taken straight after the page drew: whoever wants one waits in __want
      if (globalThis.__want && go.length) { const want = globalThis.__want; globalThis.__want = null; want(document.getElementById('view')?.toDataURL('image/jpeg', 0.86) ?? null); }
    }
    loop.port2.postMessage(0);
  };
  loop.port2.postMessage(0);
  window.requestAnimationFrame = (f) => { frames.push([++id, f]); return id; };
  window.cancelAnimationFrame = (k) => { frames = frames.filter(([i]) => i !== k); };
  window.setTimeout = (f, ms = 0, ...a) => { timers.set(++id, { f, a, at: performance.now() + (Number(ms) || 0), every: null }); return id; };
  window.setInterval = (f, ms = 0, ...a) => { timers.set(++id, { f, a, at: performance.now() + (Number(ms) || 0), every: Number(ms) || 0 }); return id; };
  window.clearTimeout = window.clearInterval = (k) => { timers.delete(k); };

  // nobody plays this battle: its sound is made as ever, but passes a gain of 0 on its way to the speakers (#423)
  const Audio = window.AudioNode?.prototype, connect = Audio?.connect, silent = new WeakMap();
  if (Audio) Audio.connect = function (to, ...a) {
    if (!(to instanceof AudioDestinationNode)) return connect.call(this, to, ...a);
    let off = silent.get(to);
    if (!off) { off = to.context.createGain(); off.gain.value = 0; connect.call(off, to); silent.set(to, off); }
    connect.call(this, off, ...a);
    return to;
  };

  // as in Chrome: what the page logs as an error and what it does not catch
  const text = (x) => (x instanceof Error ? `${x.name}: ${x.message}\n${x.stack}` : String(x));
  addEventListener('error', (e) => tell(`${e.message} ${e.filename}:${e.lineno}`));
  addEventListener('unhandledrejection', (e) => tell(`rejection: ${text(e.reason)}`));
  const error = console.error.bind(console);
  console.error = (...a) => { tell(a.map(text).join(' ')); error(...a); };

  // every call that takes 4 ms or more goes to the recorder (first_times_page.js, loaded after this): the page waits for
  // the graphics process there. All calls, because which one WebKit stands still in cannot be told beforehand.
  for (const name of Object.getOwnPropertyNames(P)) {
    const call = Object.getOwnPropertyDescriptor(P, name).value;
    if (typeof call !== 'function' || name === 'constructor') continue;
    P[name] = function (...a) {
      const t0 = performance.now(), r = call.apply(this, a), ms = performance.now() - t0;
      if (ms >= 4) globalThis.__wait?.(name, t0, ms);
      return r;
    };
  }

  // a number of the run's own in every shader: none can come from WebKit's store of translated shaders
  const { cold } = options;
  if (!cold) return;
  const make = P.createShader, source = P.shaderSource, types = new WeakMap();
  P.createShader = function (type) { const s = make.call(this, type); types.set(s, type); return s; };
  P.shaderSource = function (shader, code) {
    const never = types.get(shader) === 0x8B30 // a fragment shader
      ? `if (gl_FragCoord.w == -${cold}.5) discard;` : `if (gl_VertexID == -${cold}) { gl_Position = vec4(0.0); return; }`;
    return source.call(this, shader, code.replace(/void\s+main\s*\(\s*(void)?\s*\)\s*\{/, (main) => `${main} ${never}`));
  };
})();
