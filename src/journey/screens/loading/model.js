// What J00a, J00b and J00c say (#273), without DOM. The numbers and the words; loading.js draws them on #loading.

import { openLine } from '../../switches.js';
import { BROKEN_TEXT, RESTART_TEXT, STORE_TEXT, STORE_TEXT_IOS, UPDATING_TEXT } from '../../../platform/live_update.js';

export const RETRY_S = 10; // J00c tries again by itself this often
export const ASK_MB = 20; // J00b asks before a download of more than this, on every kind of connection (the plan: the kind cannot be read)
export const LINE = 'Building the arena…'; // J00a's status line (the spec's words)
export const ASIDE = 'Steel, smoke and one valley.';

export const mb = (bytes) => (Math.max(0, bytes) / 1e6).toFixed(1);
export const percent = (fraction) => Math.round(Math.min(1, Math.max(0, fraction || 0)) * 100);

/** J00a: the bar's fraction from the steps of the start. `steps` {name: 0..1}; each name has its weight. */
export const WEIGHTS = { files: 0.25, hangar: 0.2, server: 0.4, screen: 0.15 };
export function startFraction(done = {}) {
  return Object.entries(WEIGHTS).reduce((sum, [name, w]) => sum + w * Math.min(1, Math.max(0, done[name] ?? 0)), 0);
}

/** J00b: the download. `done` and `total` in bytes (total 0 until it is known); `restart`: the game cannot switch by itself (iOS, after a switch that rolled back, #304). */
export function updateView({ done = 0, total = 0, restart = false } = {}) {
  const fraction = total > 0 ? Math.min(1, done / total) : 0;
  return {
    head: 'A new version is ready', fraction, percent: percent(fraction),
    line: total > 0 ? `Downloading new assets · ${mb(done)} of ${mb(total)} MB` : 'Downloading new assets…',
    foot: restart ? 'When the download is done, close the game and open it again.' : 'The game starts by itself when the download is done.',
  };
}

/** The question before a big download. */
export const askView = (bytes) => ({ head: 'A new version is ready', line: bytes === null ? 'It may be a big download. Download it now?' : `It is ${mb(bytes)} MB. Download it now?`, yes: 'Download', no: 'Not now' });
export const needsAsk = (bytes) => bytes > ASK_MB * 1e6;

/** J00d (#480): the owner closed the game. `closed` {at}: about when it is open again, or null. */
export const closedView = (closed, time) => ({ head: 'Closed for a moment', line: ['We are working on the game.', openLine(closed, time)].filter(Boolean).join(' '), button: 'Try again', foot: 'The game opens by itself when we are done.' });
/** J00e (#480): older than the oldest version that may play. */
export const OLD_VIEW = Object.freeze({ head: 'Update the game', line: 'This version is too old to play with others.', button: 'Update', foot: 'You keep your rank, your units and your look.' });

/** J00f (#498): the server answers on another protocol and there is no player to show. `text`: the app's line, what it found (platform/live_update.js). `get`: the button downloads the app itself. */
export function tooOldView(text) {
  const head = 'Update the game', again = 'Try again';
  if (text === BROKEN_TEXT) return { head, line: 'The server has a broken update. Try again later.', button: again, foot: '' };
  if (text === STORE_TEXT) return { head, line: 'This app is too old. Download the new one and open it to install.', button: 'Download', foot: '', get: true };
  if (text === STORE_TEXT_IOS) return { head, line: 'This app is too old. Install a new build.', button: again, foot: '' };
  if (text === RESTART_TEXT) return { head, line: 'The update is ready. Close the game and open it again.', button: again, foot: '' };
  return { head, line: text === UPDATING_TEXT ? UPDATING_TEXT : 'This version is too old for the server.', button: 'Update', foot: 'Does it not work? Close the game and open it again.' };
}

/** J00c: `conn` 'offline' | 'maintenance'; `seconds` until the next try. */
export function offlineView({ conn = 'offline', seconds = RETRY_S } = {}) {
  const maintenance = conn === 'maintenance';
  return {
    head: maintenance ? 'Maintenance' : 'No connection',
    line: maintenance ? 'Back in a moment. We are working on the game.' : 'The game needs the internet to play.',
    foot: `It tries again by itself in ${seconds} ${seconds === 1 ? 'second' : 'seconds'}.`,
  };
}
