#!/usr/bin/env node
// Issue #415: does anything hang the first time it shows in a battle? Two pages (headless Chrome, 844 x 390 at ratio 2,
// as a phone) play a real battle against each other on a server of this process, and one thing after another happens
// for the first time: buildings rise, the outline, every unit, a selection, a fight, wrecks, a drone, the end of an HQ.
// Before it page `a` has every unit in the hangar once, from each of its views (#416).
//
//   node tools/first_times.mjs [--preset medium|low] [--level valley_05] [--slow 4] [--start] [--root <checkout>] [--out shots/first-times]
//        [--webkit [--cold] [--heavy]]
//
// --level: the battle on that level of the game; without it the server chooses one (#500).
// --slow: the pages' processor that many times slower; --start: only the first seconds of the battle (20 s, not 2 min);
// --root: play another checkout, for a before and after. It needs the test database of the README (or TEST_DATABASE_URL).
// Prints per stage the programs, textures and buffers that went to the graphics card in page `a` and its worst frame,
// writes the same with call stacks to <out>/a.json and b.json, and pictures to <out>. Exit 1 when a shader program is
// made in either page after the loading screen, or by the hangar after it opened. Run it after adding a unit, a
// building or an effect, and after a change to the hangar.
//
// --webkit (#417, macOS with swiftc): page `a` in a WebKit window (tools/webkit), the engine of the iPhone app, and the
// longest time it waited for the graphics process. --cold: shaders WebKit has never seen, as on a phone that sees them
// for the first time; without it they may come from the store an earlier run filled. It is this laptop's processor and
// Safari's version, not a phone's: compare two versions of the game with it. Its pictures hold the 3D view alone.
// Per stage it prints the frames a second and how long the graphics process went on with each frame (#418).
// --heavy: the battle at pixel ratio 5, every frame drawn, so that the chip is what holds the frames up, as on a phone.
// Exit 1 when the graphics process then waits for the chip in some stage: see src/render/gpu_update.js.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { createRequire } from 'node:module';
import { playPage, sleep } from './play_page.mjs';
import { openWebKit, waitsForChip, webkitMissing } from './webkit/window.mjs';

const HERE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const { values: opt } = parseArgs({ options: {
  preset: { type: 'string', default: 'medium' }, level: { type: 'string' }, slow: { type: 'string', default: '1' }, start: { type: 'boolean', default: false },
  root: { type: 'string', default: HERE }, out: { type: 'string', default: path.join(HERE, 'shots/first-times') },
  webkit: { type: 'boolean', default: false }, cold: { type: 'boolean', default: false }, heavy: { type: 'boolean', default: false },
} });
const refused = opt.webkit ? webkitMissing() : opt.cold ? '--cold goes with --webkit: Chrome starts with an empty profile'
  : opt.heavy ? '--heavy goes with --webkit: Chrome does not wait for the chip' : null;
if (refused) { console.log(refused); process.exit(2); } // before anything is made that would be left behind
const root = path.resolve(opt.root), out = path.resolve(opt.out), slow = Number(opt.slow);
const DB = process.env.TEST_DATABASE_URL || 'postgres://postgres:test@127.0.0.1:55433/tanky_test';
if (!new URL(DB).pathname.endsWith('_test')) throw new Error('TEST_DATABASE_URL must name a database that ends in _test: never the live one');
const PHONE = { width: 844, height: 390, deviceScaleFactor: 2, mobile: true, screenWidth: 844, screenHeight: 390, screenOrientation: { type: 'landscapePrimary', angle: 90 } };

const from = (f) => import(pathToFileURL(path.join(root, f)).href);
const { startServer } = await from('server/main.js'), { openDb } = await from('server/db.js'), { UNIT_KINDS: KINDS } = await from('src/sim/kinds.js');
const S = await from('src/sim/structures.js'), { unitAt } = await from('src/sim/air_trial.js'), { orderDrone } = await from('src/sim/uav.js');
const { fireShell } = await from('src/sim/combat.js'), { RULES } = await from('src/sim/rules.js'), { updatePower } = await from('src/sim/power.js'), { sampleHeight } = await from('src/world/level.js');
const pg = createRequire(path.join(HERE, 'server/db.js'))('pg');

const schema = `t_first_times_${process.pid}`;
const admin = async (sql) => { const c = new pg.Client({ connectionString: DB }); await c.connect(); try { await c.query(sql); } finally { await c.end(); } };

/** A DevTools connection to `url`. */
async function rpc(url) {
  const ws = new WebSocket(url);
  await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = no; });
  let id = 0;
  const wait = new Map(), on = [];
  ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id) { wait.get(m.id)?.(m); wait.delete(m.id); } else for (const f of on) f(m); };
  return {
    on: (f) => on.push(f),
    send: (method, params = {}) => new Promise((ok, no) => { const i = ++id; wait.set(i, (m) => (m.error ? no(new Error(`${method}: ${m.error.message}`)) : ok(m.result))); ws.send(JSON.stringify({ id: i, method, params })); }),
  };
}

/** A page of its own (own storage) with a phone's screen and touch, the recorder first (first_times_page.js). */
async function openPage(browser, devtools, name, url) {
  const { browserContextId } = await browser.send('Target.createBrowserContext');
  const { targetId } = await browser.send('Target.createTarget', { url: 'about:blank', browserContextId, width: PHONE.width, height: PHONE.height });
  const c = await rpc(`ws://127.0.0.1:${devtools}/devtools/page/${targetId}`), errors = [];
  c.on((m) => {
    if (m.method === 'Runtime.exceptionThrown') errors.push((m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text).slice(0, 300));
    if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') errors.push(m.params.args.map((a) => a.value ?? a.description).join(' ').slice(0, 300));
  });
  await c.send('Runtime.enable');
  await c.send('Page.enable');
  await c.send('Emulation.setDeviceMetricsOverride', PHONE);
  await c.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  const ev = async (expression) => {
    const r = await c.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
    return r.result.value;
  };
  const touch = (type, touchPoints) => c.send('Input.dispatchTouchEvent', { type, touchPoints });
  const p = playPage({
    name, out, errors, ev,
    async tap(x, y) { await touch('touchStart', [{ x, y }]); await sleep(50); await touch('touchEnd', []); },
    type: (text) => c.send('Input.insertText', { text }),
    grab: async () => (await c.send('Page.captureScreenshot', { format: 'jpeg', quality: 86 })).data,
    throttle: (rate) => c.send('Emulation.setCPUThrottlingRate', { rate }),
  });
  await c.send('Page.addScriptToEvaluateOnNewDocument', { source: fs.readFileSync(path.join(HERE, 'tools/first_times_page.js'), 'utf8') });
  await c.send('Page.navigate', { url });
  return p;
}

/** A new player: the first screens up to the hangar. */
async function signUp(p, name) {
  await p.press('/start the game/i', 40000);
  await p.until(`document.querySelector('input')`, 10000, 'the name field');
  await sleep(400);
  await p.ev(`(() => { const i = document.querySelector('input'); i.focus(); i.value = ''; })()`);
  await p.type(name);
  await sleep(900);
  await p.press('/^next$|continue/i');
  await sleep(700);
  await p.press('/hangar/i');
  await sleep(900);
}

/** Page `p` in the hangar: every unit stands there once, and the camera takes each of its views (#416). */
async function throughHangar(p) {
  await p.until(`document.querySelector('.stage-hangar.is-gone') && wolframJourney.stage.kind && !wolframJourney.stage.busy`, 40000, 'the hangar with its unit');
  await p.ev(`(async () => {
    const s = wolframJourney.stage, was = s.kind, drawn = () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
    for (const kind of ${JSON.stringify(KINDS)}) { await s.show(kind, { by: 'stand' }); await drawn(); }
    for (const view of ['unit', 'look', 'full', 'hub']) { s.frame(view, { now: true }); await drawn(); }
    await s.show(was, { by: 'stand' });
    return 1;
  })()`);
}

/** The programs the hangar (src/journey/stage) made after it had opened; null when it never opened. */
function lateInHangar(log) {
  const opened = log.findIndex((e) => e.what === 'hangar'), battle = log.findIndex((e) => e.what === 'mark' && e.name === 'battle');
  return opened < 0 ? null : log.slice(opened, battle < 0 ? undefined : battle).filter((e) => e.what === 'program' && /@(hangar|hall|flag|shadow|cards|programs)\.js/.test(e.by));
}

/** The battle: `m` the server's match, `side` page a's. Everything a battle can show for the first time, one thing after another. */
async function play([a, b], m, side) {
  const enemy = 1 - side, own = S.hqOf(m, side), mark = async (what) => { for (const p of [a, b]) await p.ev(`globalThis.__mark(${JSON.stringify(what)})`); };
  /** Metres (ahead, across) of page a's HQ, in the world. */
  const spot = (u, v) => ({ x: own.x + Math.cos(own.heading) * u - Math.sin(own.heading) * v, z: own.z + Math.sin(own.heading) * u + Math.cos(own.heading) * v });
  const height = (x, z) => sampleHeight(m.level, x, z), fwd = own.heading;
  const add = (who, kind, at, heading) => { const t = unitAt(m, who, kind, at.x, at.z, heading); t.hold = true; t.hp *= 50; return t; };
  m.money = [9e9, 9e9];
  m.tanks.length = 0; // nobody else on the field: only what this script does
  for (const p of [a, b]) await p.look(spot(20, 0).x, spot(20, 0).z, 80);
  await sleep(1500);
  // one unit of each side stands by for the whole battle
  await mark('own Jackal and an enemy Jackal');
  const eye = add(side, 'light', spot(44, 14), fwd), spy = add(enemy, 'light', spot(60, -20), fwd + Math.PI);
  await sleep(2500);
  // every building: it rises, and is finished
  const places = { plant: [0, 34], gunTurret: [26, 20], rocketTurret: [26, -20] };
  for (const [kind, shape] of Object.entries(S.STRUCTURES)) {
    if (kind === 'hq') continue;
    let fp = null;
    if (shape.extension) { const p = S.extensionSpot(own, kind); fp = p.squares ? p : S.footprint(m.level, kind, p.x, p.z, p.dir ?? own.dir ?? 0); }
    const [u, v] = places[kind] ?? [-24, 0];
    for (let r = 0; r < 14 && !fp; r++) for (let k = 0; k < 12 && !fp; k++) {
      const q = spot(u + r * 3 * Math.cos(k * 0.52), v + r * 3 * Math.sin(k * 0.52));
      if (S.canPlace(m, side, kind, q.x, q.z, own.dir ?? 0, { connect: false }).ok) fp = S.footprint(m.level, kind, q.x, q.z, own.dir ?? 0);
    }
    if (!fp) { console.log(`no place for ${kind}`); continue; }
    await mark(`${kind} rises`);
    S.addStructure(m, side, kind, fp, { cost: 0, buildTime: 2.4 });
    await sleep(1500);
    await a.shot(`rising_${kind}`);
    await mark(`${kind} is finished`);
    await sleep(2300);
    updatePower(m);
  }
  await mark('the HQ is tapped');
  await a.look(spot(8, 0).x, spot(8, 0).z, 80); // on valley_04 its middle was below the screen
  await sleep(700);
  await a.tapAt(own.x, height(own.x, own.z) + 3, own.z);
  await sleep(1500);
  await a.shot('menu');
  await mark('the outline of a building');
  await a.press('/badger/i', 4000);
  await sleep(2000);
  await a.shot('outline');
  await a.press('/cancel/i', 3000).catch(() => {});
  await sleep(700);
  // every kind of unit comes (the two that stand by are light ones)
  const kinds = KINDS.filter((k) => k !== 'light'), mine = {}, theirs = {};
  for (const [i, kind] of kinds.entries()) {
    await mark(`own ${kind}`);
    mine[kind] = add(side, kind, spot(24 + (i % 4) * 9, (Math.floor(i / 4) - 1) * 11), fwd);
    await sleep(1100);
  }
  await a.shot('units');
  await mark('a unit is tapped');
  const tapped = mine.heavy;
  await a.tapAt(tapped.x, height(tapped.x, tapped.z) + 1.3, tapped.z);
  await sleep(1200);
  await a.shot('selected');
  await mark('it drives');
  const to = spot(52, 4);
  await a.tapAt(to.x, height(to.x, to.z), to.z);
  await sleep(2500);
  for (const [i, kind] of kinds.entries()) theirs[kind] = add(enemy, kind, spot(62 + (i % 4) * 8, (Math.floor(i / 4) - 1) * 11 + 4), fwd + Math.PI);
  await mark('the enemies come, everybody shoots');
  for (const p of [a, b]) await p.look(spot(48, 0).x, spot(48, 0).z, 95);
  await sleep(9000);
  await a.shot('fight');
  await mark('hurt units smoke');
  for (const t of [...Object.values(mine), ...Object.values(theirs)]) t.hp = 0.2 * RULES[t.kind].hp;
  await sleep(400);
  for (const [kind, t] of Object.entries(mine)) {
    if (!m.tanks.includes(t)) continue;
    await mark(`own ${kind} dies`);
    t.hp = 0.01;
    const dice = m.rng; // the shell that kills it does not miss
    m.rng = () => 0;
    const shell = fireShell(m, m.tanks.find((x) => x.side === enemy && x.kind === 'heavy') ?? spy, t);
    m.rng = dice;
    shell.flight = 0.02;
    shell.t0 = m.time;
    await sleep(900);
  }
  await a.shot('wrecks');
  m.tanks = m.tanks.filter((t) => t === eye || t === spy);
  await sleep(300);
  add(side, 'uav', spot(20, 10), fwd);
  await sleep(4000);
  await mark('a drone goes');
  orderDrone(m, side, { x: spy.x, z: spy.z, target: spy.id });
  await sleep(9000);
  if (KINDS.includes('bomber')) { // the Condor (#375): its plan, its winged drone and the blast; an older --root has none
    const { orderLaunch } = await from('src/sim/bomber.js');
    add(side, 'bomber', spot(-4, -34), fwd);
    await sleep(6000); // its rail goes up
    await mark('a Condor launches');
    const sent = orderLaunch(m, side, spot(80, 0)); // 90 m from the truck (its nearest reach is 80, #446), in sight of `eye`
    if (!sent.ok) throw new Error(`the Condor did not launch: ${sent.reason}`);
    await sleep(3000);
    await a.shot('condor');
    await mark('its drone strikes');
    await sleep(9000);
  }
  if (RULES.airstrike) { // the Vulture (#437): one drops its strip, one is shot down; an older --root has none
    const { hitFlight, orderAirstrike } = await from('src/sim/airstrike.js');
    const at = spot(44, 0), send = (who) => {
      if (m.loadouts) m.loadouts = m.loadouts.map((l) => l && [...l, 'airstrike']);
      m.strikeCharge[who] = RULES.airstrike.fill; m.strikeUsed[who] = false;
      const sent = orderAirstrike(m, who, { x: at.x, z: at.z, heading: fwd + Math.PI / 2 });
      if (!sent.ok) throw new Error(`the Vulture was not sent: ${sent.reason}`);
      return m.flights.find((f) => f.id === sent.id);
    };
    await mark('a Vulture comes');
    for (const p of [a, b]) await p.look(at.x, at.z, 110);
    send(side);
    await sleep(8500);
    await mark('its bombs fall');
    await sleep(2200);
    await a.shot('vulture');
    await sleep(6000);
    await mark('an enemy Vulture is shot down');
    const f = send(enemy);
    await sleep(6500);
    for (let k = 0; k < 3; k++) { hitFlight(m, f, spy.id); await sleep(500); }
    await a.shot('vulture_down');
    await sleep(4000);
  }
  await mark('no power');
  for (const s of m.structures) if (s.side === side && s.kind === 'plant') S.damageStructure(m, s, 1e9, null);
  await sleep(2500);
  await mark('a building burns');
  for (const s of m.structures) if (s.side === side && (s.kind === 'gunTurret' || s.kind === 'hq')) s.hp = 0.3 * S.structureMaxHp(s);
  await sleep(2500);
  await mark('the HQ falls');
  S.damageStructure(m, own, 1e9, null);
  await sleep(6500);
  await a.shot('end');
}

/** One line per stage of a page's log, in the order they came; the first is the loading. */
function stages(log) {
  const rows = [];
  let row = null;
  const open = (name) => rows.push(row = { name, program: [], texture: [], buffer: [], frame: [], wait: [], busy: [] });
  open('behind the loading screen');
  for (const e of log) {
    if (e.what === 'mark') open(e.name === 'battle' ? 'the battle comes on screen' : e.name);
    else row[e.what]?.push(e);
  }
  return rows;
}

const worst = (list) => list.reduce((n, e) => Math.max(n, e.ms), 0), mean = (list) => list.reduce((n, e) => n + e.ms, 0) / Math.max(1, list.length);

function print(rows, webkit) {
  const mb = (list) => (list.reduce((n, e) => n + e.kb, 0) / 1024).toFixed(1);
  console.log(`${'stage'.padEnd(38)}programs  textures MB  buffers MB  worst frame ms${webkit ? '  frames/s  graphics process ms, worst' : ''}`);
  for (const r of rows) {
    const rate = r.busy.length > 1 ? 1000 * (r.busy.length - 1) / (r.busy.at(-1).t - r.busy[0].t) : 0;
    const after = webkit ? `${rate.toFixed(1).padStart(10)}${mean(r.busy).toFixed(2).padStart(14)}${worst(r.busy).toFixed(1).padStart(14)}` : '';
    console.log(`${r.name.slice(0, 37).padEnd(38)}${String(r.program.length).padStart(8)}${mb(r.texture).padStart(13)}${mb(r.buffer).padStart(12)}${worst(r.frame).toFixed(1).padStart(16)}${after}`);
  }
}

/** Where WebKit stands still: the most one frame (or one call between frames) waited for the graphics process, with what that still had to do after the frame. */
function printWait([loading, battle]) {
  const say = (row) => {
    const waits = new Map(); // by frame: several calls in one frame are one standstill
    for (const w of [...row.wait, ...row.busy.filter((e) => e.ms >= 4).map((e) => ({ ...e, name: 'the work after the frame' }))]) {
      const frame = row.frame.find((f) => w.t >= f.t && w.t <= f.t + f.ms + 1) ?? w, had = waits.get(frame) ?? { ms: 0, longest: w };
      waits.set(frame, { ms: had.ms + w.ms, longest: w.ms > had.longest.ms ? w : had.longest });
    }
    const most = [...waits.values()].sort((a, b) => b.ms - a.ms)[0];
    return most ? `${Math.round(most.ms)} ms (${Math.round(most.longest.ms)} of it in ${most.longest.name})` : 'under 4 ms';
  };
  console.log(`longest wait for the graphics process as the battle came on screen: ${say(battle)}; behind the loading screen: ${say(loading)}`);
}

fs.mkdirSync(out, { recursive: true });
await admin(`CREATE SCHEMA ${schema}`);
const db = openDb(`${DB}?options=${encodeURIComponent(`-c search_path=${schema}`)}`);
const played = opt.level && { levelName: opt.level, levels: new Map([[opt.level, await (await from('server/level_fs.js')).loadLevelFromDisk(root, opt.level)]]) }; // that one alone (#500)
const server = await startServer({ port: 0, host: '127.0.0.1', root, db, log: () => {}, ...played });
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'wolfram-first-times-'));
const chrome = spawn(process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', '--mute-audio', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--hide-scrollbars', '--no-first-run', '--mute-audio',
  '--disable-background-timer-throttling', '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding', 'about:blank'], { stdio: 'ignore' });
const gone = new Promise((r) => chrome.once('exit', r));
process.on('exit', () => chrome.kill());
let code = 0, webkit = null;
try {
  let devtools = null;
  for (let i = 0; i < 100 && !devtools; i++) { await sleep(100); try { devtools = fs.readFileSync(path.join(profile, 'DevToolsActivePort'), 'utf8').trim().split('\n'); } catch { /* not yet */ } }
  const browser = await rpc(`ws://127.0.0.1:${devtools[0]}${devtools[1]}`);
  const url = `http://127.0.0.1:${server.port}/?debug&preset=${opt.preset}`;
  const cold = opt.cold ? 1000 + Math.floor(Math.random() * 1e7) : 0;
  if (opt.webkit) console.log(cold ? 'page a in WebKit, cold: no shader comes from its store' : 'page a in WebKit, warm: shaders may come from the store an earlier run filled');
  const pages = await Promise.all(['a', 'b'].map(async (name) => (name === 'a' && opt.webkit
    ? (webkit = await openWebKit(name, url, { out, width: PHONE.width, height: PHONE.height, cold }))
    : openPage(browser, devtools[0], name, url))));
  await Promise.all(pages.map((p, i) => signUp(p, ['Marten', 'Raven'][i])));
  await throughHangar(pages[0]);
  if (slow > 1) for (const p of pages) await p.throttle(slow);
  await Promise.all(pages.map(async (p) => {
    await p.until(`[...document.querySelectorAll('button')].some((b) => /into battle/i.test(b.getAttribute('aria-label') || b.textContent))`, 30000, 'the hangar');
    for (let i = 0; i < 25; i++) { const at = await p.find('/into battle/i'); if (!at) break; await p.tap(...at); await sleep(1300); }
  }));
  let battle = null;
  for (let i = 0; i < 400 && !battle; i++) { await sleep(100); battle = server.journey.battles.battles.find((x) => x.stage === 'running' && x.lobby?.match); }
  if (!battle) throw new Error('no battle');
  await Promise.all(pages.map((p) => p.until(`wolfram.sandbox?.state === 'playing' && wolfram.sandbox.structures.length > 0`, 60000 * slow, 'the battle')));
  await Promise.all(pages.map((p) => p.ev(`wolfram.setPanel?.(false)`)));
  await sleep(opt.start ? 3000 : 5000); // the opening banner
  await pages[0].shot('start');
  const side = battle.seats.find((s) => s.person.name === 'Marten').side;
  console.log(`page a plays side ${side}`); // the seat is drawn: compare pictures of runs with the same side
  if (opt.heavy) await pages[0].ev(`(() => { const r = wolfram.renderer, set = r.setPixelRatio.bind(r); r.setPixelRatio = () => set(5); // past what the game would choose
    wolfram.resolution.frame = () => null; wolfram.frameCap.draw = () => true; r.setPixelRatio(); wolfram.effects.resize(); wolfram.render(); globalThis.__heavy = true; })()`);
  if (!opt.start) await play(pages, battle.lobby.match, side);
  const late = [];
  for (const p of pages) {
    const log = await p.ev('globalThis.__gpu');
    fs.writeFileSync(path.join(out, `${p.name}.json`), JSON.stringify(log));
    const rows = stages(log);
    if (p.name === 'a') { print(rows, opt.webkit); console.log(`preparing took ${Math.round(await p.ev('wolfram.prewarm?.ms ?? 0'))} ms`); }
    if (rows.length < 2) throw new Error(`${p.name}: the battle never came on screen`);
    if (p.name === 'a' && opt.webkit) printWait(rows);
    if (p.name === 'a' && opt.webkit && rows.slice(1).every((r) => !r.busy.length)) { console.log('FAIL: no frame of the battle was measured'); code = 1; }
    const held = p.name === 'a' && opt.heavy ? waitsForChip(rows.slice(1)) : [];
    if (held.length) { console.log(`FAIL: the graphics process waits for the chip (src/render/gpu_update.js):\n  ${held.map((r) => `${r.name}: ${r.mean.toFixed(1)} ms a frame, ${r.long} frames of 8 ms or more`).join('\n  ')}`); code = 1; }
    const hangar = p.name === 'a' ? lateInHangar(log) : [];
    if (!hangar || hangar.length) { console.log(hangar ? `FAIL: the hangar made ${hangar.length} programs after it had opened (src/journey/stage/programs.js)\n  ${hangar.map((e) => `${e.name} | ${e.by}`).join('\n  ')}` : 'FAIL: the hangar never opened'); code = 1; } else if (p.name === 'a') console.log('ok: the hangar made no program after it had opened');
    for (const r of rows.slice(1)) for (const e of r.program) late.push(`${p.name}, ${r.name}: ${e.name} | ${e.by}`);
    if (p.errors.length) { console.log(`${p.name} errors:`, [...new Set(p.errors)].slice(0, 8)); code = 1; }
  }
  if (late.length) { console.log(`FAIL: ${late.length} programs made after the loading screen\n  ${late.join('\n  ')}`); code = 1; } else console.log('ok: no program was made after the loading screen');
} catch (err) {
  console.error(err);
  code = 1;
}
await webkit?.close();
chrome.kill();
await Promise.race([gone, sleep(3000)]);
fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
await server.close().catch(() => {});
await db.close?.();
await admin(`DROP SCHEMA ${schema} CASCADE`);
process.exit(code);
