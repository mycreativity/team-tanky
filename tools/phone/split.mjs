// Load one query, then time renders with each top-level scene child hidden in turn.
const [tabId, q] = process.argv.slice(2);
const list = await (await fetch('http://localhost:9333/json/list')).json();
const ws = new WebSocket(list.find((t) => t.id === tabId).webSocketDebuggerUrl);
await new Promise((r) => { ws.onopen = r; });
let id = 0; const w = new Map(); ws.onmessage = (e) => { const m = JSON.parse(e.data); if (w.has(m.id)) { w.get(m.id)(m); w.delete(m.id); } };
const send = (method, params = {}) => new Promise((r) => { const i = ++id; w.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async (e) => { const m = await send('Runtime.evaluate', { expression: e, awaitPromise: true, returnByValue: true }); if (m.result?.exceptionDetails) throw new Error(m.result.exceptionDetails.exception?.description); return m.result.result.value; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
await send('Page.navigate', { url: 'http://localhost:8189/?' + q });
for (let i = 0; i < 240; i++) { await sleep(500); try { if (await ev('document.documentElement.dataset.state') === 'ready') break; } catch {} }
await ev(`navigator.wakeLock.request('screen').then(() => 'lock', (e) => String(e))`).then((r) => console.error('wakelock', r));
await sleep(3000);
console.log(JSON.stringify(await ev(`(async () => {
  const t = window.wolfram; t.setPanel(false);
  const gl = t.renderer.getContext(), px = new Uint8Array(4);
  const draw = () => { t.effects ? t.effects.render() : t.renderer.render(t.scene, t.camera); gl.readPixels(0,0,1,1,gl.RGBA,gl.UNSIGNED_BYTE,px); };
  const time = () => { for (let i = 0; i < 3; i++) draw(); const r = []; for (let k = 0; k < 3; k++) { const s = performance.now(); for (let i = 0; i < 6; i++) draw(); r.push((performance.now()-s)/6); } r.sort((a,b)=>a-b); return +r[1].toFixed(1); };
  const out = { all: time() };
  const kids = t.scene.children.filter((c) => c.visible);
  const name = (c) => (c.name || c.type) + (c.isMesh ? ':' + (c.material?.name || c.material?.type) : '') + '#' + t.scene.children.indexOf(c);
  for (const c of kids) { c.visible = false; out['-' + name(c)] = time(); c.visible = true; }
  for (const c of kids) c.visible = false; out.none = time(); for (const c of kids) c.visible = true;
  return out; })()`)));
ws.close();
