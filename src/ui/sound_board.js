// The sound board (?sounds): the owner picks each combat sound by ear, on a phone or a laptop.
// The page opens it instead of the game (main.js), so nothing else loads. It plays through the
// real engine (src/audio/engine.js) with every candidate of assets/audio/candidates.json
// loaded under the name "<sound>/<key>" (tools/audio/sounds.mjs writes that file).
//   - One row per sound, one button per candidate (its letter, label, variants and length).
//     A tap picks it and plays it; each tap plays the next variant. The first tap also starts
//     the sound (phones allow audio only from a tap) and the status line says when every
//     candidate is decoded.
//   - [Volley]: ten seconds of a firefight (src/audio/board.js volley) through the same event
//     mapping as the game (mix.js eventSound), with the picked candidates, placed for a camera
//     on (0, 0): most of it in view, some off screen and some far off.
//   - Under the rows: the manifest lines of the picks, to keep, and [Copy]. The picks are kept
//     on this device (localStorage), so a reload keeps them.
// Plain DOM, styled with the tokens (style.css #sound-board); nothing is drawn on the canvas.

import { createAudio } from '../audio/engine.js';
import { eventSound } from '../audio/mix.js';
import { volley, manifestLines, VOLLEY_VIEW } from '../audio/board.js';
import { SETTING_DEFAULTS } from './settings.js';

const CANDIDATES_URL = 'assets/audio/candidates.json';
const PICKS_KEY = 'tanky.soundPicks';
const VOLLEY_MS = 10000;

/** Opens the board in place of the game. */
export async function openSoundBoard({ phone }) {
  // the default level, not the player's setting: the board judges the sounds, not the slider
  const settings = { getSetting: (key) => SETTING_DEFAULTS[key], onSettingChange: () => () => {} };
  const audio = createAudio({ phone, settings, manifestUrl: CANDIDATES_URL });
  audio.load();
  const res = await fetch(CANDIDATES_URL);
  if (!res.ok) throw new Error(`Sound board: ${CANDIDATES_URL}: HTTP ${res.status}`);
  const { board } = await res.json();
  const picks = loadPicks();

  const root = el('div', { id: 'sound-board' });
  const status = el('p', { className: 'sb-status' }, 'Tap a letter to hear that candidate. The first tap starts the sound.');
  const volleyButton = el('button', { className: 'sb-volley', type: 'button' }, 'Volley (10 s)');
  root.append(el('header', {}, el('h1', {}, 'Sound board'), volleyButton), status);
  const rows = [];
  for (const b of board) {
    const buttons = b.candidates.map((c) => {
      const len = c.measured.reduce((s, m) => s + m.len, 0) / c.measured.length;
      const button = el('button', { type: 'button', className: 'sb-cand' },
        el('b', {}, c.key.toUpperCase()), el('span', {}, c.label),
        el('small', {}, `${c.measured.length} variant${c.measured.length > 1 ? 's' : ''}, ${len.toFixed(1)} s`));
      button.addEventListener('click', () => {
        start();
        picks[b.sound] = c.key;
        savePicks(picks);
        sync();
        if (!audio.play(`${b.sound}/${c.key}`)) status.textContent = 'Still loading; tap again in a moment.';
      });
      return { key: c.key, button };
    });
    rows.push({ sound: b.sound, buttons });
    root.append(el('section', { className: 'sb-sound' },
      el('h2', {}, b.sound, el('span', {}, ` ${b.when}`)), el('div', { className: 'sb-cands' }, ...buttons.map((x) => x.button))));
  }
  const lines = el('pre', { className: 'sb-lines' });
  const copy = el('button', { type: 'button', className: 'sb-copy' }, 'Copy');
  const pickText = el('p', {});
  root.append(el('section', { className: 'sb-out' },
    el('h2', {}, 'Manifest lines to keep'),
    el('p', {}, 'The "sounds" entries of assets/audio/manifest.json for the picks above. To make them stick, set each sound\'s "pick" in tools/audio/sounds.json and run node tools/audio/sounds.mjs:'),
    pickText, lines, copy));
  document.body.append(root);

  function sync() {
    for (const r of rows) for (const x of r.buttons) x.button.setAttribute('aria-pressed', String((picks[r.sound] ?? pickOf(r.sound)) === x.key));
    lines.textContent = manifestLines(board, picks);
    pickText.textContent = board.map((b) => `${b.sound}: ${picks[b.sound] ?? b.pick}`).join(', ');
  }
  const pickOf = (sound) => board.find((b) => b.sound === sound).pick;
  sync();

  let started = false;
  function start() { // inside the tap: the one AudioContext
    if (started) return;
    started = true;
    audio.unlock();
    const names = board.flatMap((b) => b.candidates.map((c) => `${b.sound}/${c.key}`));
    const timer = setInterval(() => {
      const ready = names.filter((n) => audio.has(n)).length;
      status.textContent = ready < names.length ? `Loading sounds: ${ready} of ${names.length}` : 'Ready. Each tap plays the next variant; the picked letter is highlighted.';
      if (ready === names.length) clearInterval(timer);
    }, 250);
  }

  volleyButton.addEventListener('click', () => {
    start();
    volleyButton.disabled = true;
    audio.setListener(0, 0, VOLLEY_VIEW);
    const { steps, kindOf } = volley(Math.floor(Math.random() * 1e6));
    const heard = { name: '', gain: 1, rate: 1 };
    for (const step of steps) {
      setTimeout(() => {
        step.events.forEach((e, k) => {
          if (eventSound(step.events, k, kindOf, heard)) audio.play(`${heard.name}/${picks[heard.name] ?? pickOf(heard.name)}`, e, heard);
        });
      }, step.t * 1000);
    }
    setTimeout(() => { volleyButton.disabled = false; }, VOLLEY_MS);
  });

  copy.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(lines.textContent);
      copy.textContent = 'Copied';
    } catch {
      getSelection().selectAllChildren(lines); // no clipboard (plain http on a phone): select it for a manual copy
      copy.textContent = 'Selected';
    }
  });

  document.documentElement.dataset.state = 'ready'; // tools/screenshot.sh
  return { audio, picks };
}

function loadPicks() {
  try { return JSON.parse(localStorage.getItem(PICKS_KEY)) || {}; } catch { return {}; }
}
function savePicks(picks) {
  try { localStorage.setItem(PICKS_KEY, JSON.stringify(picks)); } catch { /* private mode: picks last this visit */ }
}

function el(tag, props, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}
