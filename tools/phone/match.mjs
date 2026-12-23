// A real match on the device: ?sandbox&vsbot, both sides buy tanks, the page's own loop draws every
// frame; samples the page's frame meter every 2 s and prints the median, the measured display rate and
// the frame cap's divisor (#117: 1 on a 60 Hz screen).
//   node match.mjs <tabId> "<query>" [seconds=60]
const [tabId, q, secs = '60'] = process.argv.slice(2);
const list = await (await fetch('http://localhost:9333/json/list')).json();
const ws = new WebSocket(list.find((t) => t.id === tabId).webSocketDebuggerUrl);
await new Promise((r) => { ws.onopen = r; });
let id = 0; const w = new Map(); ws.onmessage = (e) => { const m = JSON.parse(e.data); if (w.has(m.id)) { w.get(m.id)(m); w.delete(m.id); } };
const send = (method, params = {}) => new Promise((r) => { const i = ++id; w.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async (e) => { const m = await send('Runtime.evaluate', { expression: e, awaitPromise: true, returnByValue: true });
  if (m.result?.exceptionDetails) throw new Error(m.result.exceptionDetails.exception?.description ?? m.result.exceptionDetails.text); return m.result.result.value; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
await send('Page.navigate', { url: 'http://localhost:8189/?' + q });
for (let i = 0; i < 240; i++) { await sleep(500); try { if (await ev('document.documentElement.dataset.state') === 'ready') break; } catch {} }
await ev(`navigator.wakeLock.request('screen').then(() => 1, () => 0)`);
await sleep(2000);
console.error('buy:', JSON.stringify(await ev(`(() => { const s = window.wolfram.sandbox; s.setMoney(0, 1e6); const r = [];
  for (const k of ['light', 'light', 'heavy', 'light', 'heavy']) r.push(s.buy(k, 0)); return r.map((x) => x?.ok ?? x); })()`)));
const samples = [];
const end = Date.now() + Number(secs) * 1000;
while (Date.now() < end) {
  await sleep(2000);
  const s = await ev(`(() => { const t = window.wolfram, i = t.renderer.info.render, g = t.renderer.getContext();
    return { ms: t.meter.ms, fps: t.meter.fps, ratio: t.renderer.getPixelRatio(), calls: i.calls, buf: g.drawingBufferWidth + 'x' + g.drawingBufferHeight,
      hz: t.frameCap?.hz, divisor: t.frameCap?.divisor }; })()`);
  samples.push(s);
}
const ms = samples.map((s) => s.ms).filter(Number.isFinite).sort((a, b) => a - b);
const last = samples.at(-1);
console.log(JSON.stringify({ q, n: ms.length, medianMs: ms[ms.length >> 1]?.toFixed(1), fps: (1000 / ms[ms.length >> 1]).toFixed(1),
  p90Ms: ms[Math.floor(ms.length * 0.9)]?.toFixed(1), ratio: last?.ratio, buf: last?.buf, calls: last?.calls,
  displayHz: last?.hz?.toFixed(1), divisor: last?.divisor })); // #117: the measured refresh rate and the frame cap's divisor
ws.close();
