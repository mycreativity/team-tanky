// The Android app (Capacitor) serves the page from https://localhost, so the game server's
// address cannot come from window.location there. Outside the app (window.Capacitor absent)
// every function here gives the browser's own answer.
import { socketUrl } from '../net/client.js';

export const APP_SERVER = 'https://team-tanky.home.mycreativity.nl';

export function isApp(g = globalThis) {
  return g.Capacitor?.isNativePlatform?.() === true;
}

export function plugin(name, g = globalThis) {
  return g.Capacitor?.Plugins?.[name] ?? null;
}

export function serverBase(g = globalThis) {
  return isApp(g) ? APP_SERVER : '';
}

export function gameSocketUrl(loc, g = globalThis) {
  return isApp(g) ? `wss://${new URL(APP_SERVER).host}/ws` : socketUrl(loc);
}
