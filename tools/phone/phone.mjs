// Drive the game in Chrome on an Android phone over adb-forwarded DevTools (port 9333) and time frames.
//   node phone.mjs <tabId> "<query>" [more queries...]   (each query is loaded in turn and measured)
//   node phone.mjs <tabId> --info "<query>"             GPU / WebGL info
const [tabId, ...rest] = process.argv.slice(2);
const info = rest[0] === '--info';
const queries = info ? rest.slice(1) : rest;
const BASE = 'http://localhost:8189/';
const COOL = Number(process.env.COOL ?? 8000);

const list = await (await fetch('http://localhost:9333/json/list')).json();
const tab = list.find((t) => t.id === tabId);
if (!tab) throw new Error('no tab ' + tabId);
const ws = new WebSocket(tab.webSocketDebuggerUrl);
await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
let id = 0; const waiting = new Map();
ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m); waiting.delete(m.id); }
  if (m.method === 'Runtime.exceptionThrown') console.error('exception:', m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
  if (m.method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(m.params.type)) console.error(m.params.type + ':', m.params.args.map((a) => a.value ?? a.description).join(' ').slice(0, 300)); };
const send = (method, params = {}) => new Promise((r) => { const i = ++id; waiting.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async (expression) => { const m = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (m.result?.exceptionDetails) throw new Error(m.result.exceptionDetails.exception?.description ?? 'eval failed'); return m.result?.result?.value; };
await send('Runtime.enable'); await send('Page.enable');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function load(q) {
  await send('Page.navigate', { url: BASE + '?' + q });
  const t0 = Date.now();
  for (;;) { await sleep(500); let s; try { s = await ev('document.documentElement.dataset.state || ""'); } catch { s = ''; }
    if (s === 'ready' || s === 'error') return { state: s, loadMs: Date.now() - t0 }; if (Date.now() - t0 > 120000) return { state: 'timeout' }; }
}

const MEASURE = `(async () => {
  const t = window.wolfram; if (!t) return 'needs ?debug';
  t.setPanel && t.setPanel(false);
  const gl = t.renderer.getContext(), px = new Uint8Array(4);
  const draw = () => { if (t.effects) t.effects.render(); else t.renderer.render(t.scene, t.camera); };
  const sync = () => { draw(); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); };
  for (let i = 0; i < 5; i++) sync();
  const runs = []; for (let k = 0; k < 5; k++) { const s = performance.now(); for (let i = 0; i < 10; i++) sync(); runs.push((performance.now() - s) / 10); }
  runs.sort((a, b) => a - b);
  // CPU only: time spent in draw() without waiting for the GPU (sampled inside rAF frames)
  const cpu = []; const raf = [];
  await new Promise((res) => { let last = 0, n = 0; const f = (time) => { const s = performance.now(); draw(); cpu.push(performance.now() - s);
    if (last) raf.push(time - last); last = time; if (++n < 90) requestAnimationFrame(f); else res(); }; requestAnimationFrame(f); });
  const med = (a) => { const b = [...a].sort((x, y) => x - y); return b[Math.floor(b.length / 2)]; };
  const info = t.renderer.info.render;
  return { sync: +runs[2].toFixed(1), cpu: +med(cpu).toFixed(1), raf: +med(raf).toFixed(1), fps: +(1000 / med(raf)).toFixed(1),
    buf: gl.drawingBufferWidth + 'x' + gl.drawingBufferHeight, ratio: t.renderer.getPixelRatio(), calls: info.calls, tris: info.triangles,
    preset: t.preset?.name, q: JSON.stringify(t.quality) };
})()`;

const INFO = `(() => { const gl = window.wolfram.renderer.getContext(); const d = gl.getExtension('WEBGL_debug_renderer_info');
  return { vendor: d && gl.getParameter(d.UNMASKED_VENDOR_WEBGL), renderer: d && gl.getParameter(d.UNMASKED_RENDERER_WEBGL),
    version: gl.getParameter(gl.VERSION), glsl: gl.getParameter(gl.SHADING_LANGUAGE_VERSION), maxTex: gl.getParameter(gl.MAX_TEXTURE_SIZE),
    maxArrayLayers: gl.getParameter(gl.MAX_ARRAY_TEXTURE_LAYERS), maxSamples: gl.getParameter(gl.MAX_SAMPLES),
    fragHighp: gl.getShaderPrecisionFormat(gl.FRAGMENT_SHADER, gl.HIGH_FLOAT).precision,
    ext: gl.getSupportedExtensions().join(' '), dpr: devicePixelRatio, w: innerWidth, h: innerHeight, mem: navigator.deviceMemory }; })()`;

for (const q of queries) {
  const l = await load(q);
  if (l.state !== 'ready') { console.log(JSON.stringify({ q, ...l })); continue; }
  await ev(`navigator.wakeLock.request('screen').then(() => 'lock', (e) => String(e))`);
  await sleep(3000);
  const r = await ev(info ? INFO : MEASURE);
  console.log(JSON.stringify({ q, loadMs: l.loadMs, ...r }));
  if (!info) await sleep(COOL);
}
ws.close();
