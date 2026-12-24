#!/usr/bin/env node
// Films the game frame by frame in a headless Chrome and counts what the frames cost (Node only, no packages; ffmpeg for --mp4).
//   node tools/film/film.mjs <scene.js> <out dir> [options]
//   node tools/film/film.mjs hq_falls.js shots/hq --mp4 shots/hq.mp4
//   node tools/film/film.mjs real_battle.js shots/store --size 800,450 --scale 2.4 --hud   (1920 x 1080 for a store, #478)
//   node tools/film/film.mjs hq_falls.js shots/count --every 0 --count -0.2,1,2,3,4,5,6 --query preset=low --view 105,51,75
//
// The page runs on a clock of its own: every frame is drawn for exactly the next 1/30 s, with the same random numbers. So a film does not depend on how fast or
// how busy this computer is, and the same command gives the same film. That is also why the counts can be compared between two versions of the game.
//
// <scene.js>      a module in tools/film/ (or a path): `setup()` puts the scene in the sandbox, `go()` is the moment 0
// --root <dir>    film another checkout (the game before a change)
// --query <q>     added to ?sandbox&debug, such as preset=low or preset=medium&reduced=1 (default preset=medium)
// --view x,z,w    where the camera looks and how many metres wide (default: what the scene says in `view`)
// --before 3      seconds that play before moment 0; --seconds 6: seconds after it; --from -0.5: the first moment that is kept as a picture
// --every 1       keep every nth frame as <out dir>/f_0001.jpg …; 0 keeps none
// --quality 86    of those pictures (JPEG)
// --keep t,t,…    keep only the pictures at these moments (seconds), as <out dir>/t_0.10.jpg …
// --count t,t,…   at these moments (seconds): how often the see-through effects paint the whole screen (`layers`), the most over one spot (`most`), the part of the
//                 explosions in it (`film`), draw calls and triangles; to <out dir>/count.json. Rule 12 of AGENTS.md: layers are what a phone feels, so compare those
//                 with the game before the change. Milliseconds of a laptop say little about a phone and are not counted here.
// --cinema        for a film that is not the game as a player sees it (#488): the units wear their most detailed models (lod0, those of the hangar), no fog of war, and
//                 the scene may lead the camera itself (cinema.js). The files are changed on their way to the page only; the game does not know of it
// --blur 8        real motion blur: every picture is the mean of so many moments of the time the shutter is open; --shutter 0.5: its share of the frame; it also puts the
//                 finish of cinema.js over the picture (glow, colour, vignette, grain)
// --mp4 <file>    also makes a film of the pictures; --scale 2: pixels per CSS pixel of the screen; --size 844,390: the screen; --hud: with the buttons and bars of the game
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const FPS = 30;
const args = process.argv.slice(2);
const opt = (name, otherwise) => { const i = args.indexOf(`--${name}`); return i < 0 ? otherwise : args.splice(i, 2)[1]; };
const [WIDTH, HEIGHT] = opt('size', '844,390').split(',').map(Number), hud = args.includes('--hud') && args.splice(args.indexOf('--hud'), 1).length > 0;
const cinema = args.includes('--cinema') && args.splice(args.indexOf('--cinema'), 1).length > 0, blur = Number(opt('blur', 0)), shutter = Number(opt('shutter', 0.5));
const root = path.resolve(opt('root', path.join(HERE, '..', '..')));
const query = opt('query', 'preset=medium'), view = opt('view', ''), scale = Number(opt('scale', 2));
const before = Number(opt('before', 3)), seconds = Number(opt('seconds', 6)), from = Number(opt('from', -0.5)), quality = Number(opt('quality', 86)), every = Number(opt('every', 1));
const times = (name) => opt(name, '').split(',').filter(Boolean).map(Number), count = times('count'), keep = times('keep'), mp4 = opt('mp4', '');
const [sceneArg, out] = args;
if (!sceneArg || !out) { console.error('usage: node tools/film/film.mjs <scene.js> <out dir> [--root dir] [--query q] [--view x,z,width] [--before s] [--seconds s] [--from s] [--every n] [--keep t,t] [--count t,t] [--mp4 file] [--scale n]'); process.exit(2); }
const sceneFile = fs.existsSync(path.join(HERE, sceneArg)) ? path.join(HERE, sceneArg) : path.resolve(sceneArg);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---- the files of the checkout, and this folder under /__film/
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.jpg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.m4a': 'audio/mp4', '.woff2': 'font/woff2' };
const EDITS = { // --cinema: what the page gets in place of the game's own lines
  '/src/sim/vision.js': [['export function visibleTo(match, side, x, z, scale = 1) {', 'export function visibleTo(match, side, x, z, scale = 1) { return true;'], ['export function seesTank(match, side, tank) {', 'export function seesTank(match, side, tank) { return true;']],
  '/src/render/fog_view.js': [['FOG_STRENGTH = 0.9', 'FOG_STRENGTH = 0']],
};
const finest = (file) => { const f = file.replace(/(units\/[^/]+\/[^/]+)_lod1((?:_mask)?\.(?:glb|png))$/, '$1_lod0$2'); return cinema && f !== file && fs.existsSync(f) ? f : file; };
const server = http.createServer((req, res) => {
  const name = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  let file = name === '/__film/scene.js' ? sceneFile : name.startsWith('/__film/') ? path.join(HERE, path.basename(name)) : path.join(root, name.endsWith('/') ? `${name}index.html` : name);
  if (!name.startsWith('/__film/') && !file.startsWith(root + path.sep)) { res.writeHead(403).end(); return; }
  if (cinema && EDITS[name]) {
    let text = fs.readFileSync(file, 'utf8');
    for (const [a, b] of EDITS[name]) { if (!text.includes(a)) console.error(`--cinema: ${name} has no "${a}" any more`); text = text.replace(a, b); }
    res.writeHead(200, { 'content-type': TYPES['.js'], 'cache-control': 'no-store' }).end(text); return;
  }
  file = finest(file);
  fs.stat(file, (err, s) => {
    if (err || !s.isFile()) { res.writeHead(404).end(); return; }
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream', 'content-length': s.size, 'cache-control': 'no-store' });
    fs.createReadStream(file).pipe(res);
  });
});
await new Promise((ready) => server.listen(0, '127.0.0.1', ready));

// ---- a Chrome of our own, spoken to over the DevTools protocol (as tools/screenshot.mjs)
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'wolfram-film-'));
const chrome = spawn(CHROME, ['--headless=new', '--mute-audio', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--hide-scrollbars', '--no-first-run', '--disable-background-timer-throttling',
  '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding', `--window-size=${WIDTH},${HEIGHT}`, 'about:blank'], { stdio: 'ignore' });
const gone = new Promise((r) => chrome.once('exit', r));
process.on('exit', () => chrome.kill());
let port = 0;
for (let i = 0; i < 100 && !port; i++) { await sleep(100); try { port = Number(fs.readFileSync(path.join(profile, 'DevToolsActivePort'), 'utf8').split('\n')[0]); } catch { /* not up yet */ } }
const target = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' })).json();
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = no; });
let lastId = 0;
const waiting = new Map(), errors = [];
ws.onmessage = (e) => {
  const m = JSON.parse(e.data);
  if (m.id) { waiting.get(m.id)?.(m); waiting.delete(m.id); }
  if (m.method === 'Runtime.exceptionThrown') errors.push((m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text).slice(0, 300));
};
const send = (method, params = {}) => new Promise((ok, no) => { const id = ++lastId; waiting.set(id, (m) => (m.error ? no(new Error(`${method}: ${m.error.message}`)) : ok(m.result))); ws.send(JSON.stringify({ id, method, params })); });
const run = async (expression) => {
  const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
  return r.result.value;
};
const stop = async (code) => { ws.close(); chrome.kill(); server.close(); server.closeAllConnections(); await Promise.race([gone, sleep(3000)]); fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); process.exit(code); };

// Before the page's own scripts: a clock, timers, animation frames and random numbers that __film.step() moves. They are the browser's own until __film.on(), which
// waits for the frame the page had already asked of the browser: on a busy computer that one came in the middle of the film, with another clock's time, and the scene jumped.
const CLOCK = `(() => {
  const now = performance.now.bind(performance), raf = window.requestAnimationFrame.bind(window), st = window.setTimeout.bind(window), ct = window.clearTimeout.bind(window);
  let t = null, frames = [], timers = [], id = 1e6, seed = 7;
  performance.now = () => (t === null ? now() : t);
  window.requestAnimationFrame = (f) => { if (t === null) return raf((at) => { if (t === null) f(at); else frames.push(f); }); frames.push(f); return ++id; };
  window.setTimeout = (f, ms = 0, ...rest) => { if (t === null) return st(f, ms, ...rest); timers.push([++id, t + Number(ms || 0), () => f(...rest)]); return id; };
  window.clearTimeout = (i) => { timers = timers.filter((x) => x[0] !== i); ct(i); };
  window.__film = {
    on() { t = now(); Math.random = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; }; return new Promise((ok) => { raf(() => ok()); }); },
    step(ms) { t += ms; const due = timers.filter((x) => x[1] <= t); timers = timers.filter((x) => x[1] > t); for (const x of due) x[2](); const f = frames; frames = []; for (const draw of f) draw(t); },
  };
})()`;

try {
  fs.mkdirSync(out, { recursive: true });
  for (const f of fs.readdirSync(out)) if (/^[ft]_[\d.-]+\.jpg$/.test(f)) fs.rmSync(path.join(out, f)); // the pictures of the film before this one
  await send('Runtime.enable'); await send('Page.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: WIDTH, height: HEIGHT, deviceScaleFactor: scale, mobile: true, screenWidth: WIDTH, screenHeight: HEIGHT, screenOrientation: { type: 'landscapePrimary', angle: 90 } });
  await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  if (/\breduced=1\b/.test(query)) await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
  await send('Page.addScriptToEvaluateOnNewDocument', { source: CLOCK });
  await send('Page.navigate', { url: `http://127.0.0.1:${server.address().port}/?sandbox&debug&${query}` });
  let state = '';
  for (let i = 0; i < 700 && !/ready|error/.test(state); i++) { await sleep(120); state = await run('document.documentElement.dataset.state || ""').catch(() => ''); }
  if (state !== 'ready') { console.error('the page is', state || 'not ready', errors); await stop(1); }
  await sleep(2500); // the textures, the far models and the film itself come after the first frame
  const at = view ? view.split(',').map(Number) : await run(`import('/__film/scene.js').then((s) => s.view)`);
  await run(`(() => { wolfram.setPanel?.(false); for (const e of document.querySelectorAll('${hud ? '#hud, .side-switch, #side-switch, #sides' : '#hud, .side-switch, #sides'}')) e.hidden = true; Object.assign(wolfram.rig.focus, { x: ${at[0]}, z: ${at[1]} }); wolfram.rig.viewWidth = ${at[2]}; wolfram.rig.update(); wolfram.render(); })()`);
  await sleep(800);
  await run('__film.on()'); // the clock stands still while the scene is made
  console.log(await run(`import('/__film/scene.js').then((s) => s.setup())`) ?? '');
  const counts = [];
  let n = 0;
  const picture = async (name) => fs.writeFileSync(path.join(out, name), Buffer.from((await send('Page.captureScreenshot', { format: 'jpeg', quality })).data, 'base64'));
  const step = async (moment) => {
    const kept = !keep.length || keep.some((t) => Math.abs(t - moment) < 0.5 / FPS);
    if (blur > 1 && kept && moment >= from) await run(`import('/__film/cinema.js').then((c) => c.exposure(${1000 / FPS}, ${blur}, ${shutter}))`);
    else await run(`wolfram.render(); __film.step(${1000 / FPS})`);
    const due = (list) => list.find((t) => Math.abs(t - moment) < 0.5 / FPS);
    if (due(count) !== undefined) { counts.push({ at: +moment.toFixed(2), ...(await run(`import('/__film/count.js').then((c) => c.count())`)) }); console.log(JSON.stringify(counts.at(-1))); }
    if (keep.length) { if (due(keep) !== undefined) await picture(`t_${due(keep).toFixed(2)}.jpg`); }
    else if (every && moment >= from && n++ % every === 0) await picture(`f_${String(n).padStart(4, '0')}.jpg`);
  };
  for (let i = Math.round(-before * FPS); i < 0; i++) await step(i / FPS);
  await run(`import('/__film/scene.js').then((s) => s.go())`);
  for (let i = 0; i < Math.round(seconds * FPS); i++) await step(i / FPS);
  if (counts.length) fs.writeFileSync(path.join(out, 'count.json'), JSON.stringify(counts, null, 1));
  if (mp4 && every) {
    const r = spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', String(FPS / every), '-pattern_type', 'glob', '-i', path.join(out, 'f_*.jpg'), '-c:v', 'libx264', '-crf', '20', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', mp4], { stdio: 'inherit' });
    console.log(r.status === 0 ? mp4 : 'no film: is ffmpeg there?');
  }
  if (errors.length) console.log('errors of the page:', errors);
  await stop(errors.length ? 1 : 0);
} catch (err) { console.error(err); await stop(1); }
