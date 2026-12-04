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
//   - Loops (sea, wind, bed, engines): a tap on a letter starts that candidate looping, a second tap
//     stops it. [Ambience at] plays the real soundscape (src/audio/soundscape.js, with the picked
//     candidates) for a camera on a beach, in a forest, on the Tableland or zoomed out over a shore;
//     [Drive] runs a light and a heavy tank through stand, start, cruise and stop, as the game does.
//   - Interface cues (cue_*): rows like the others. [Cues in turn] plays the picked candidates one after the
//     other, each with its haptic where the phone has one; [Tick] [Double] [Long] feel the three haptic
//     patterns alone (Android only: Safari on iPhone has no vibration API).
//   - Under the rows: the manifest lines of the picks, to keep, and [Copy]. The picks are kept
//     on this device (localStorage), so a reload keeps them.
// Plain DOM, styled with the tokens (style.css #sound-board); nothing is drawn on the canvas.

import { createAudio } from '../audio/engine.js';
import { eventSound } from '../audio/mix.js';
import { volley, manifestLines, VOLLEY_VIEW } from '../audio/board.js';
import { SETTING_DEFAULTS } from './settings.js';
import { CUES } from '../audio/cues.js';
import { createHaptics, PATTERNS } from './haptics.js';
import { createSoundscape } from '../audio/soundscape.js';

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
        if (c.line.loop) { toggleLoop(b.sound, c.key); return; }
        if (!audio.play(`${b.sound}/${c.key}`)) status.textContent = 'Still loading; tap again in a moment.';
      });
      return { key: c.key, button };
    });
    rows.push({ sound: b.sound, buttons });
    root.append(el('section', { className: 'sb-sound' },
      el('h2', {}, b.sound, el('span', {}, ` ${b.when}`)), el('div', { className: 'sb-cands' }, ...buttons.map((x) => x.button))));
  }
  // ---- loops, and the soundscape
  const loops = new Map(); // sound -> {key, handle}
  function toggleLoop(sound, key) {
    const cur = loops.get(sound);
    if (cur) { cur.handle.stop(); loops.delete(sound); }
    if (cur?.key !== key) {
      const handle = audio.loop(`${sound}/${key}`);
      handle.setGain(1);
      loops.set(sound, { key, handle });
    }
    for (const r of rows) for (const x of r.buttons) if (r.sound === sound) x.button.dataset.playing = String(loops.get(sound)?.key === x.key);
  }
  const SPOTS = { // what the camera looks at: a shore with the sea to the west, a forest floor, the 26 m plateau
    Beach: { x: 10, width: 80, heightAt: (x) => (x < 0 ? -3 : 1.5) },
    Forest: { x: 0, width: 80, heightAt: () => 8 },
    Tableland: { x: 0, width: 80, heightAt: () => 26 },
    'Zoomed out': { x: 60, width: 300, heightAt: (x) => (x < 0 ? -3 : 8) },
  };
  const spotRow = el('div', { className: 'sb-cands' });
  const spotButtons = {};
  let scape = null, spotName = null, demo = 0;
  const names = () => ({
    sea: `sea/${picks.sea ?? pickOf('sea')}`, wind: `wind/${picks.wind ?? pickOf('wind')}`, bed: `bed/${picks.bed ?? pickOf('bed')}`,
    idle: { light: `engine_idle_light/${picks.engine_idle_light ?? pickOf('engine_idle_light')}`, heavy: `engine_idle_heavy/${picks.engine_idle_heavy ?? pickOf('engine_idle_heavy')}` },
    drive: { light: `engine_drive_light/${picks.engine_drive_light ?? pickOf('engine_drive_light')}`, heavy: `engine_drive_heavy/${picks.engine_drive_heavy ?? pickOf('engine_drive_heavy')}` },
  });
  const focus = { x: 0, z: 0, width: 80 };
  function place(name) { // null: off
    start();
    if (scape) { scape.stop(); scape = null; }
    clearInterval(demo);
    demo = 0;
    spotName = name;
    for (const [n, b] of Object.entries(spotButtons)) b.setAttribute('aria-pressed', String(n === name));
    if (!name) return;
    const spot = SPOTS[name];
    scape = createSoundscape({ audio, heightAt: (x, z) => spot.heightAt(x, z), names: names() });
    focus.x = spot.x; focus.z = 0; focus.width = spot.width;
    scape.setFocus(focus);
    scape.frame(performance.now(), focus, [], false);
  }
  for (const n of [...Object.keys(SPOTS), 'Off']) {
    const b = el('button', { type: 'button', className: 'sb-cand' }, el('b', {}, n));
    b.addEventListener('click', () => place(n === 'Off' ? null : n));
    spotButtons[n] = b;
    spotRow.append(b);
  }
  const profile = (t) => (t < 2 ? 0 : t < 5 ? 8 * (t - 2) / 3 : t < 8 ? 8 : t < 11 ? 8 * (1 - (t - 8) / 3) : 0); // m/s: stand, start, cruise, stop
  function drive(kinds) {
    start();
    if (!scape) place(spotName ?? 'Forest');
    clearInterval(demo);
    const t0 = performance.now();
    const units = kinds.map((kind, i) => ({ id: i + 1, kind, x: -8 + 16 * i, z: 0, speed: 0, mud: 0, hp: 100 }));
    demo = setInterval(() => {
      const now = performance.now(), t = (now - t0) / 1000;
      units.forEach((u, i) => { u.speed = profile(t - i * 2.5); });
      scape.frame(now, focus, units, t < 16);
      if (t > 20) { clearInterval(demo); demo = 0; }
    }, 50);
  }
  const driveRow = el('div', { className: 'sb-cands' });
  for (const [label, kinds] of [['Light tank', ['light']], ['Heavy tank', ['heavy']], ['One of each', ['light', 'heavy']]]) {
    const b = el('button', { type: 'button', className: 'sb-cand' }, el('b', {}, label), el('small', {}, '20 s: stand, start, cruise, stop'));
    b.addEventListener('click', () => drive(kinds));
    driveRow.append(b);
  }
  // ---- interface cues and haptics
  const haptics = createHaptics({ vibrate: navigator.vibrate?.bind(navigator), getSetting: () => true });
  const cueRow = el('div', { className: 'sb-cands' });
  const inTurn = el('button', { type: 'button', className: 'sb-cand' }, el('b', {}, 'Cues in turn'), el('small', {}, 'every cue, 1.2 s apart (end phrases 3 s), with its haptic'));
  inTurn.addEventListener('click', () => {
    start();
    inTurn.disabled = true;
    let at = 0;
    for (const [name, cue] of Object.entries(CUES)) {
      setTimeout(() => {
        audio.play(`${cue.sound}/${picks[cue.sound] ?? pickOf(cue.sound)}`);
        if (cue.haptic) haptics.buzz(cue.haptic);
        status.textContent = name;
      }, at);
      at += ['win', 'lose', 'draw'].includes(name) ? 3000 : 1200;
    }
    setTimeout(() => { inTurn.disabled = false; }, at);
  });
  cueRow.append(inTurn);
  if (haptics.supported) {
    for (const name of Object.keys(PATTERNS)) {
      const b = el('button', { type: 'button', className: 'sb-cand' }, el('b', {}, name[0].toUpperCase() + name.slice(1)), el('small', {}, `haptic ${PATTERNS[name].join(' ')} ms`));
      b.addEventListener('click', () => haptics.buzz(name));
      cueRow.append(b);
    }
  }
  root.append(el('section', { className: 'sb-sound' }, el('h2', {}, 'Interface cues', el('span', {}, haptics.supported ? ' all cues in turn, and the haptic patterns alone' : ' all cues in turn (this browser has no vibration: sound only)')), cueRow));
  root.append(
    el('section', { className: 'sb-sound' }, el('h2', {}, 'Ambience at', el('span', {}, ' the real mix with the picked sea, wind and forest, as the camera would hear it')), spotRow),
    el('section', { className: 'sb-sound' }, el('h2', {}, 'Drive', el('span', {}, ' the picked engines through the game\'s speed, pitch and idle-to-drive mapping (best with a spot on)')), driveRow));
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
