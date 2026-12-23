// The install guide for Android browsers (#119): a card over the game with three steps,
// [Download the app] (the APK, served at /downloads/wolfram-valley.apk) and [Play in the browser]
// (closes the screen and is remembered on the device, platform/android_guide.js). The settings
// sheet has a row "Get the Android app" that opens it again. The layer covers the page and
// takes every tap, so nothing behind it (the journey's first screen) can be pressed meanwhile.
// The version line comes from downloads/app.json, written next to the APK.

import { versionLine } from '../platform/android_guide.js';

export const APK_URL = '/downloads/wolfram-valley.apk';
export const INFO_URL = '/downloads/app.json';

const STEPS = [
  'Download the app.',
  'Open the file and allow installing from your browser when Android asks.',
  'Open Wolfram Valley. It plays on the home network or VPN.',
];

function el(tag, className, text) {
  const e = document.createElement(tag);
  if (className) e.className = className;
  if (text) e.textContent = text;
  return e;
}

/**
 * @param {{ onBrowser: () => void, fetchInfo?: () => Promise<object|null> }} opts
 *   onBrowser runs when [Play in the browser] is pressed (the caller remembers the choice).
 */
export function createAndroidGuide({ onBrowser, fetchInfo = defaultFetchInfo }) {
  const root = el('div');
  root.id = 'android-guide';
  root.hidden = true;
  const card = el('div', 'guide-card');
  card.setAttribute('role', 'dialog');
  card.setAttribute('aria-modal', 'true');
  card.setAttribute('aria-labelledby', 'android-guide-title');
  const title = el('h2');
  title.id = 'android-guide-title';
  title.textContent = 'Get the Wolfram Valley app';
  const steps = el('ol', 'guide-steps');
  for (const text of STEPS) steps.append(el('li', '', text));
  const download = el('a', 'guide-download', 'Download the app');
  download.id = 'android-download';
  download.href = APK_URL;
  download.setAttribute('download', 'wolfram-valley.apk');
  const browser = el('button', 'guide-browser', 'Play in the browser');
  browser.id = 'android-browser';
  browser.type = 'button';
  const buttons = el('div', 'guide-buttons');
  buttons.append(download, browser);
  const version = el('p', 'guide-version');
  card.append(title, steps, buttons, version);
  root.append(card);

  let infoLoaded = false;
  const api = {
    element: root,
    isOpen: () => !root.hidden,
    open() {
      if (!root.hidden) return;
      root.hidden = false;
      download.focus({ preventScroll: true });
      if (!infoLoaded) {
        infoLoaded = true;
        Promise.resolve(fetchInfo()).then((info) => { version.textContent = versionLine(info); }).catch(() => { infoLoaded = false; });
      }
    },
    close() { root.hidden = true; },
  };
  browser.addEventListener('click', () => { api.close(); onBrowser(); });
  document.body.append(root);
  return api;
}

async function defaultFetchInfo() {
  const res = await fetch(INFO_URL, { cache: 'no-cache' });
  if (!res.ok) throw new Error(`app.json ${res.status}`);
  return res.json();
}
