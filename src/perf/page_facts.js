// What a speed record says about the page itself (#384, #445): the version of the game and the device. Shared by the battle
// (src/main.js) and the hangar (src/journey/app.js), which has them before a battle was ever loaded.
import { gpuOf, readDevice, refineDevice } from './device.js';
import { runningBundle } from '../platform/live_update.js';
import { isApp } from '../platform/app.js';

let asked = null, found; // one question a page
/** Asks for the version once; the returned function gives it, undefined while it is not known. */
export function pageVersion() {
  // the commit; the app has no version.txt, there it is the id of its files (#422)
  asked ??= (isApp() ? runningBundle().then((id) => id && `app ${id.slice(0, 7)}`)
    : fetch('version.txt', { cache: 'no-store' }).then((r) => (r.ok ? r.text() : '')).then((t) => (/^[0-9a-f]{7,40}\s*$/.test(t) ? t.slice(0, 7) : 'dev'))
  ).then((v) => { found = v ?? undefined; }).catch(() => {});
  return () => found;
}
/** When the question of pageVersion() has its answer, whatever that is. */
export const versionAsked = () => { pageVersion(); return asked; };

/** The unsafe edges [top, right, bottom, left] in CSS pixels. */
function safeEdges() {
  const probe = document.body.appendChild(document.createElement('div'));
  probe.style.cssText = 'position:fixed;visibility:hidden;pointer-events:none;padding:env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left)';
  const s = getComputedStyle(probe), edges = [s.paddingTop, s.paddingRight, s.paddingBottom, s.paddingLeft].map((v) => parseFloat(v) || 0);
  probe.remove();
  return edges;
}

const pageEnv = () => ({
  app: isApp(), platform: isApp() ? globalThis.Capacitor?.getPlatform?.() ?? null : null, nav: navigator, screen: window.screen,
  width: window.innerWidth, height: window.innerHeight, dpr: window.devicePixelRatio || 1, safe: safeEdges,
});

/**
 * read(withChip = true): the record's `device`, read once. `withChip` false leaves the graphics chip for later: asking the graphics
 * card waits for what it has still to do (#415). `env` as device.js takes it, without `gl`.
 */
export function createDeviceReader(gl, env = pageEnv) {
  let device = null, chip = false;
  return (withChip = true) => {
    if (!device) {
      const e = env();
      device = readDevice(e);
      refineDevice(device, e.nav); // the Android model comes a moment later, long before a record is sent
    }
    if (withChip && !chip && gl) {
      chip = true;
      const name = gpuOf(gl);
      if (name !== undefined) device.gpu = name;
    }
    return device;
  };
}
