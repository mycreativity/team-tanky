// node shoot.mjs <jobs.json>: one headless Chrome, one page after the other. A job: {url, out, w, h, scale} or with `film`: {from, to, fps, out: 'dir/f%04d.jpg'}. Stops its own Chrome.
import { spawn } from 'node:child_process'; import fs from 'node:fs'; import path from 'node:path'; import os from 'node:os'; import { pathToFileURL } from 'node:url';
const here = path.dirname(new URL(import.meta.url).pathname), jobs = JSON.parse(fs.readFileSync(process.argv[2])), sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'wolfram-484-'));
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', '--mute-audio', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--hide-scrollbars', '--no-first-run', '--allow-file-access-from-files', 'about:blank'], { stdio: 'ignore' });
process.on('exit', () => chrome.kill()); for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => process.exit(1));
let port; for (let i = 0; i < 900 && !port; i++) { await sleep(100); try { port = +fs.readFileSync(path.join(profile, 'DevToolsActivePort'), 'utf8').split('\n')[0]; } catch {} }
let target; for (let i = 0; i < 200 && !target; i++) { try { target = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((t) => t.type === 'page'); } catch {} if (!target) await sleep(100); }
const ws = new WebSocket(target.webSocketDebuggerUrl); await new Promise((r) => ws.addEventListener('open', r));
let id = 0; const wait = new Map(); ws.addEventListener('message', (e) => { const m = JSON.parse(e.data); wait.get(m.id)?.(m); wait.delete(m.id); if (m.method === 'Runtime.exceptionThrown') console.error('PAGE', m.params.exceptionDetails.exception?.description); if (m.method === 'Runtime.consoleAPICalled') console.error('LOG', m.params.args.map((a) => a.value).join(' ')); });
const send = (method, params = {}) => new Promise((r) => { const i = ++id; wait.set(i, (m) => { if (m.error) console.error(method, m.error.message); r(m.result); }); ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async (x) => (await send('Runtime.evaluate', { expression: x, awaitPromise: true, returnByValue: true }))?.result?.value;
await send('Runtime.enable'); await send('Page.enable');
for (const j of jobs) {
  await send('Emulation.setDeviceMetricsOverride', { width: j.w ?? 844, height: j.h ?? 390, deviceScaleFactor: j.scale ?? 2, mobile: false });
  const url = pathToFileURL(path.join(here, j.url.split('?')[0])).href + (j.url.includes('?') ? '?' + j.url.split('?')[1] : '');
  await send('Page.navigate', { url: 'about:blank' }); await send('Page.navigate', { url });
  for (let i = 0; i < 600; i++) { if (await ev('!!window.ready && window.ready') === true) break; await sleep(100); }
  const shot = async (f) => { const r = await send('Page.captureScreenshot', { format: /png$/.test(f) ? 'png' : 'jpeg', ...(!/png$/.test(f) && { quality: j.quality ?? 92 }) }); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, Buffer.from(r.data, 'base64')); };
  if (j.film) { const n = Math.round((j.film.to - j.film.from) * j.film.fps); for (let k = 0; k < n; k++) { await ev(`at(${j.film.from + k / j.film.fps})`); await shot(j.out.replace('%04d', String(k + (j.film.start ?? 0)).padStart(4, '0'))); } } else await shot(j.out);
  console.log(j.out, await ev('document.title'));
}
chrome.kill(); await sleep(500); fs.rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); process.exit(0);
