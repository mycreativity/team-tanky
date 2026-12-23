// The page a script plays a battle with (first_times.mjs), whichever engine draws it: all that needs no more than running
// code in the page, a tap and a picture. first_times.mjs opens it in Chrome, webkit/window.mjs in WebKit.
import fs from 'node:fs';
import path from 'node:path';

const KINDS_ON_SCREEN = 'button, [role=button], a';
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** `parts`: {name, out, errors, ev, tap, type, grab (a JPEG in base64, or null), throttle, opacity (find sees it)}. */
export function playPage({ name, out, errors, ev, tap, type, grab, throttle, opacity = true }) {
  const p = {
    name, errors, ev, tap, type, throttle,
    /** The middle of the first button on screen whose label matches `re`, or null. */
    find: (re) => ev(`(() => { const e = [...document.querySelectorAll('${KINDS_ON_SCREEN}')].find((k) => { const r = k.getBoundingClientRect(); return r.width > 4 && r.height > 4 && k.checkVisibility({ opacityProperty: ${opacity}, visibilityProperty: true }) && ${re}.test((k.getAttribute('aria-label') || k.textContent).trim()); }); if (!e) return null; const r = e.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()`),
    async press(re, ms = 20000) {
      for (const t0 = Date.now(); Date.now() - t0 < ms; await sleep(150)) { const at = await p.find(re); if (at) return p.tap(...at); }
      throw new Error(`${name}: no button ${re} after ${ms} ms`);
    },
    /** Waits until `code` is true in the page. Only yes or no comes back: WebKit cannot hand over an element. */
    async until(code, ms, what) {
      for (const t0 = Date.now(); Date.now() - t0 < ms; await sleep(100)) { if (await ev(`Boolean(${code})`).catch(() => false)) return; }
      await p.shot('stuck');
      throw new Error(`${name}: waited ${ms} ms for ${what}`);
    },
    async shot(file) { const jpg = await grab(); if (jpg) fs.writeFileSync(path.join(out, `${name}_${file}.jpg`), Buffer.from(jpg, 'base64')); },
    /** The camera on (x, z), `w` metres wide. */
    look: (x, z, w) => ev(`(() => { Object.assign(wolfram.rig.focus, { x: ${x}, z: ${z} }); wolfram.rig.viewWidth = ${w}; wolfram.rig.update(); wolfram.render(); })()`),
    /** A tap on the point (x, y, z) of the world. */
    async tapAt(x, y, z) { await p.tap(...await ev(`(() => { const c = wolfram.camera, v = c.position.clone().set(${x}, ${y}, ${z}).project(c); return [(v.x + 1) / 2 * innerWidth, (1 - v.y) / 2 * innerHeight]; })()`)); },
  };
  return p;
}
