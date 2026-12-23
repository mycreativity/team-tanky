// The Android app (Capacitor) serves the page from https://localhost, so the game server's
// address cannot come from window.location there. Outside the app (window.Capacitor absent)
// every function here gives the browser's own answer.
import { socketUrl } from '../net/client.js';

export const APP_SERVER = 'https://wolfram-valley.home.mycreativity.nl';

export function isApp(g = globalThis) {
  return g.Capacitor?.isNativePlatform?.() === true;
}

/** The iOS app (Capacitor's getPlatform() is 'ios'); false in a browser and in the Android app. */
export function isIOSApp(g = globalThis) {
  return isApp(g) && g.Capacitor?.getPlatform?.() === 'ios';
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
