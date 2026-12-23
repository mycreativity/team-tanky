// Page `a` of first_times.mjs in a WebKit window (#417): the engine of the iPhone app, on this laptop. It needs macOS and
// the Swift compiler of its command line tools; window.swift is built on first use, outside the repository.
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { playPage, sleep } from '../play_page.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const read = (file) => fs.readFileSync(path.join(HERE, file), 'utf8');

/** Why there can be no window on this machine, in one line, or null. */
export function webkitMissing(platform = process.platform, env = process.env) {
  if (platform === 'darwin' && spawnSync('swiftc', ['--version'], { env }).status === 0) return null;
  return '--webkit needs macOS and swiftc (the command line tools: xcode-select --install)';
}

/** What runs in the page before its own code: the clock first, then the recorder, which keeps the clock's frames. */
export function pageScript({ cold = 0 } = {}) {
  // in a block: `options` must not be a name of the page's own
  return `{ const options = ${JSON.stringify({ cold })};\n${read('page.js')} }\n${read('../first_times_page.js')}`;
}

/**
 * With --heavy: the stages of a battle in which the graphics process waited for the chip, `rows` as first_times.mjs stages().
 * After a frame it goes on for 1 ms, 2 at most; a wait lasts as long as the chip needs, 10 ms and more. One long frame can
 * be this computer's doing; three in a stage, or 3 ms in every frame, are a wait (what changes 4 times a second waits that often).
 */
export function waitsForChip(rows) {
  return rows.map(({ name, busy }) => ({ name, mean: busy.reduce((n, e) => n + e.ms, 0) / Math.max(1, busy.length), long: busy.filter((e) => e.ms >= 8).length }))
    .filter((r) => r.mean > 3 || r.long >= 3);
}

/** The window's program, compiled once for each state of its source. */
function build() {
  const source = path.join(HERE, 'window.swift'), dir = path.join(os.tmpdir(), 'wolfram-webkit');
  const bin = path.join(dir, `window-${crypto.createHash('sha256').update(read('window.swift')).digest('hex').slice(0, 12)}`);
  if (fs.existsSync(bin)) return bin;
  fs.mkdirSync(dir, { recursive: true });
  const made = `${bin}.${process.pid}`, r = spawnSync('swiftc', ['-O', '-o', made, source], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`window.swift does not build:\n${r.stderr}`);
  fs.renameSync(made, bin); // whole or not at all: another run may be looking
  return bin;
}

/** The page at `url` in a window of `width` x `height`, at the ratio of this screen; the same object as Chrome's page. */
export async function openWebKit(name, url, { out, width, height, cold = 0 }) {
  const bin = build(), tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wolfram-webkit-page-')), script = path.join(tmp, 'page.js');
  fs.writeFileSync(script, pageScript({ cold }));
  const win = spawn(bin, [url, String(width), String(height), script], { stdio: ['pipe', 'pipe', 'inherit'] });
  const kill = () => win.kill();
  process.on('exit', kill);

  const errors = [], wait = new Map();
  let id = 0, buf = '', dead = null, loaded, failed;
  const ready = new Promise((ok, no) => { loaded = ok; failed = no; });
  const die = (why) => {
    dead ??= new Error(`${name}: ${why}`);
    failed(dead);
    for (const w of wait.values()) w.no(dead);
    wait.clear();
  };
  win.on('error', (e) => die(e.message));
  win.on('exit', (code, signal) => die(`the window is gone (${code ?? signal})`));
  win.stdin.on('error', () => {}); // its exit says it
  win.stdout.setEncoding('utf8');
  win.stdout.on('data', (d) => {
    buf += d;
    for (let i; (i = buf.indexOf('\n')) >= 0;) {
      const m = JSON.parse(buf.slice(0, i));
      buf = buf.slice(i + 1);
      if (m.id) { const w = wait.get(m.id); wait.delete(m.id); if ('e' in m) w?.no(new Error(String(m.e).slice(0, 500))); else w?.ok(m.v); }
      else if (m.error) errors.push(m.error);
      else if (m.failed) die(m.failed);
      else loaded();
    }
  });
  const ev = (code) => new Promise((ok, no) => {
    if (dead) return no(dead);
    const i = ++id, late = setTimeout(() => { wait.delete(i); no(new Error(`${name}: the page does not answer`)); }, 90000);
    wait.set(i, { ok: (v) => { clearTimeout(late); ok(v); }, no: (e) => { clearTimeout(late); no(e); } });
    win.stdin.write(`${JSON.stringify({ id: i, code })}\n`);
  });

  const page = playPage({
    name, out, errors, ev,
    opacity: false, // a fade does not run on in a window nobody sees
    // made in the page: a locked screen lets no real tap through
    tap: (x, y) => ev(`(async () => { const x = ${x}, y = ${y}, e = document.elementFromPoint(x, y); if (!e) return;
      const o = { bubbles: true, cancelable: true, composed: true, clientX: x, clientY: y, pointerId: 1, pointerType: 'mouse', isPrimary: true, button: 0 };
      e.dispatchEvent(new PointerEvent('pointerdown', { ...o, buttons: 1 })); e.dispatchEvent(new MouseEvent('mousedown', { ...o, buttons: 1 }));
      await new Promise((r) => setTimeout(r, 50));
      e.dispatchEvent(new PointerEvent('pointerup', o)); e.dispatchEvent(new MouseEvent('mouseup', o));
      (e.closest('button, a, [role=button]') ?? e).dispatchEvent(new MouseEvent('click', { ...o, detail: 1 })); })()`),
    type: (text) => ev(`(() => { const i = document.activeElement, v = ${JSON.stringify(text)}; i.value = v; i.dispatchEvent(new InputEvent('input', { bubbles: true, data: v, inputType: 'insertText' })); })()`),
    // the canvas alone: the panels of the page are not in the picture
    grab: () => ev(`new Promise((ok) => { globalThis.__want = ok; globalThis.wolfram?.render?.(); setTimeout(() => ok(null), 4000); })`)
      .then((url) => url?.split(',')[1] ?? null, (e) => { console.log(`${name}: no picture: ${e.message.slice(0, 120)}`); return null; }),
    throttle: () => console.log(`--slow does not slow page ${name}: WebKit cannot be throttled`),
  });
  page.close = async () => {
    win.stdin.end();
    for (let i = 0; i < 30 && !dead; i++) await sleep(100);
    kill();
    fs.rmSync(tmp, { recursive: true, force: true });
  };
  try { await ready; } catch (e) { await page.close(); throw e; }
  return page;
}
