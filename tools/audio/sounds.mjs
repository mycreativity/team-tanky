#!/usr/bin/env node
// Builds the game's sounds (assets/audio/) from the recipes in tools/audio/sounds.json.
// WARNING: every run overwrites assets/audio/manifest.json and assets/audio/candidates.json and re-encodes every .m4a that
// sounds.json lists. It deletes nothing: an .m4a no recipe makes is kept and reported as unused (it still shows in the ?admin
// Sounds section after `node tools/audio/catalogue.mjs`). Add sounds in sounds.json, never by hand; run catalogue.mjs afterwards.
//
//   node tools/audio/sounds.mjs            fetch what is missing, then rebuild assets/audio/
//   node tools/audio/sounds.mjs --check    rebuild into a temporary folder and compare every
//                                          file byte for byte with assets/audio/ (exit 1 on a difference)
//
// Needs Node 22 or later (global fetch) and ffmpeg/ffprobe on the PATH (ffmpeg 8 here).
//
// Sources: the recipes name freesound.org sounds under CC0 (art/sources/README.md lists every
// one with its page, author and licence). The files fetched are freesound's high-quality
// previews (128 kbps MP3): the original uploads need a login. They land in
// art/sources/freesound/<key>.mp3 (git-ignored) and are checked against the sha256 in the
// recipes; a file with a wrong hash is fetched again, and a download with a wrong hash is
// deleted and the run stops. The downloads are data only: ffmpeg decodes them, nothing runs.
//
// Per output file (a variant of a candidate of a sound):
//   1. ffmpeg cuts each layer from its source (at, len seconds), downmixes to mono 44.1 kHz and
//      applies the layer's filter (af); here each gets its level (gain dB) and delay (s) and the
//      layers are summed; then ffmpeg cuts
//      everything under 38 Hz (a phone cannot play it and it only eats headroom) and applies
//      the candidate's filter (af).
//   2. Here: the start is moved to the transient (the first sample within 24 dB of the peak,
//      with 1 ms before it), the end to where the level stays 60 dB under the peak (at most the
//      candidate's `max` seconds), with a 2 ms fade in (longer would soften the attack) and a
//      `fade` (default 0.12 s) fade out.
//   3. One fixed gain brings the integrated loudness (EBU R128) to its category's target
//      (`targets`, LUFS); no compressor or loudness filter, which would flatten the body. A
//      peak limiter at LIMIT dBFS (1 ms attack) then shaves only the first milliseconds of the
//      loudest cracks, so the file stays under -1 dBTP; the table shows how many dB it took off.
//      Encoded to mono AAC in .m4a (bit-exact flags, no metadata, so the output is identical
//      on every run with the same ffmpeg), measured again on the encoded file and the gain
//      corrected until it is within 0.2 dB.
// Loops (a sound with `loop: true`, a candidate with `loop: {len, xfade}`): no transient trim and no
// fades. The mix (at least len + xfade seconds long) is made seamless by crossfading its last
// `xfade` seconds into its first (equal power: the level holds for noise): out[i] = in[i] sin + in[len + i] cos
// over the first xfade, then the rest unchanged up to len, so the file played over and over has no jump.
// The table's `seam` column is the jump from the last sample to the first of the ENCODED file, as a
// multiple of the typical step between neighbouring samples (about 1 is seamless; the run fails above
// SEAM_MAX), and `dip` the level (dB) of the crossfade against the rest. The decoded length must equal
// len (the AAC edit list trims the encoder delay). `bitrate` on a sound overrides the default (80k).
// Synthesised sounds (the interface cues, task 05): a layer with `synth` {len, parts} instead of `src`
// is made by tools/audio/synth.mjs (tones and seeded noise; the layer's `af` filters it) and goes through
// the same path. A candidate with `keep: true` is not trimmed at the start (a phrase of several notes,
// whose first note is quieter than its last). A category target of {"peak": dBFS} instead of LUFS is
// for sounds shorter than EBU R128's 400 ms window (a click has no integrated loudness): the file's
// true peak is brought to that level, and the table's LUFS column is the (meaningless) R128 reading.
// A layer with `file` (a local file, with its `sha256`) instead of `src` is a voice take (tools/audio/voice.mjs; the recipe is
// "voice" in sounds.json); a layer with `after: true` starts where the layers before it end. A sound with `manifest: false`
// is only in candidates.json (the board), not in manifest.json (what the game loads).
// Then: assets/audio/manifest.json (each sound's picked candidate: what the game loads),
// assets/audio/candidates.json (every candidate, for the sound board under ?sounds, with the
// manifest line each would become and its measurements), a note on any .m4a no recipe makes (kept), and a
// table of the measurements. The run fails when a file misses its loudness target by more
// than 1 dB, peaks above -1 dBTP, or when a heavy gun candidate is not lower in pitch
// (spectral centroid) and longer than every light gun candidate.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { synthesize } from './synth.mjs';
import { voiceSoundsOnDisk } from './voice.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const SPEC = path.join(ROOT, 'tools', 'audio', 'sounds.json');
const CACHE = path.join(ROOT, 'art', 'sources', 'freesound');
const ASSETS = path.join(ROOT, 'assets', 'audio');
const SR = 44100;
const BITRATE = '80k';
const HIGHPASS = 38; // Hz
const START_DB = -24, END_DB = -60, LENGTH_DB = -40; // relative to the peak (10 ms RMS blocks for the end and the length)
const FADE_IN = 0.002, FADE_OUT = 0.12; // seconds
const RUN_TIMEOUT = 120000; // ms, one ffmpeg call
const SEAM_MAX = 4; // loops: the jump at the seam, in typical sample steps
const TOLERANCE = 1, AIM = 0.2, MAX_TP = -1, LIMIT = -3.5; // dB

const check = process.argv.includes('--check');
const spec = JSON.parse(fs.readFileSync(SPEC, 'utf8'));
spec.sounds.push(...voiceSoundsOnDisk(spec.voice)); // the commander's takes, radio-treated (tools/audio/voice.mjs)
const out = check ? fs.mkdtempSync(path.join(os.tmpdir(), 'wolfram-audio-')) : ASSETS;

// ---- Sources

async function fetchSources() {
  fs.mkdirSync(CACHE, { recursive: true });
  for (const [key, s] of Object.entries(spec.sources)) {
    const file = path.join(CACHE, `${key}.mp3`);
    if (fs.existsSync(file) && sha256(fs.readFileSync(file)) === s.sha256) continue;
    console.log(`fetching ${key} from ${s.url}`);
    const res = await fetch(s.url);
    if (!res.ok) throw new Error(`${key}: HTTP ${res.status}`);
    const body = Buffer.from(await res.arrayBuffer());
    const hash = sha256(body);
    if (hash !== s.sha256) {
      throw new Error(`${key}: sha256 ${hash}, expected ${s.sha256}; not kept`);
    }
    fs.writeFileSync(file, body);
  }
}

const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');

// ---- Building

function build(dir) {
  const rows = [], problems = [], manifest = [], board = [], candidateSounds = [];
  const made = new Set();
  for (const sound of spec.sounds) {
    const target = spec.targets[sound.category];
    if (target === undefined) throw new Error(`${sound.name}: no target for category ${sound.category}`);
    const entry = { sound: sound.name, when: sound.when, pick: sound.pick, candidates: [] };
    for (const [key, cand] of Object.entries(sound.candidates)) {
      const files = [], measured = [];
      cand.variants.forEach((variant, i) => {
        const name = `${sound.name}_${key}${i + 1}.m4a`;
        const m = render(variant, cand, target, path.join(dir, name), sound.bitrate ?? BITRATE, !!sound.loop);
        made.add(name);
        files.push(name);
        measured.push(m);
        rows.push({ file: name, category: sound.category, target, ...m });
        if (typeof target === 'object') {
          if (Math.abs(m.tp - target.peak) > TOLERANCE) problems.push(`${name}: true peak ${m.tp} dBTP, target ${target.peak}`);
        } else if (Math.abs(m.lufs - target) > TOLERANCE) problems.push(`${name}: ${m.lufs} LUFS, target ${target}`);
        if (m.tp > MAX_TP) problems.push(`${name}: true peak ${m.tp} dBTP (lower the ${sound.category} target)`);
        if (sound.loop) {
          if (m.seam > SEAM_MAX) problems.push(`${name}: loop seam ${m.seam} sample steps (more than ${SEAM_MAX})`);
          if (Math.abs(m.len - cand.loop.len) > 0.03) problems.push(`${name}: decoded length ${m.len} s, expected ${cand.loop.len} s (encoder padding not trimmed)`);
        }
      });
      const line = { name: sound.name, files, bus: sound.bus, gain: sound.gain };
      if (sound.loop) line.loop = true;
      if (sound.late) line.late = true; // the game loads it after the other sounds (engine.js)
      if (sound.priority) line.priority = true; // never refused or evicted by the voice budget (mix.js)
      if (key === sound.pick && sound.manifest !== false) manifest.push(line);
      candidateSounds.push({ ...line, name: `${sound.name}/${key}` });
      entry.candidates.push({ key, label: cand.label, line, measured });
    }
    if (!sound.candidates[sound.pick]) problems.push(`${sound.name}: pick "${sound.pick}" is not a candidate`);
    board.push(entry);
  }
  problems.push(...gunOrder(board));
  writeJson(path.join(dir, 'manifest.json'), {
    note: 'Built by tools/audio/sounds.mjs from tools/audio/sounds.json (each sound\'s pick); do not edit by hand. files are the variants, under assets/audio/ (README "Sound").',
    sounds: manifest,
  });
  writeJson(path.join(dir, 'candidates.json'), {
    note: 'Every candidate of every sound, for the sound board (?sounds) only; not loaded by the game. Built by tools/audio/sounds.mjs.',
    sounds: candidateSounds,
    board,
  });
  // Never delete audio: a file no recipe makes stays on disk (and in the catalogue, as unused).
  const unused = fs.readdirSync(dir).filter((f) => f.endsWith('.m4a') && !made.has(f));
  if (unused.length) console.log(`kept, not made by any recipe (unused): ${unused.join(', ')}`);
  return { rows, problems };
}

/** Heavy gun candidates must be lower (centroid) and longer than every light gun candidate. */
function gunOrder(board) {
  const avg = (c, k) => c.measured.reduce((s, m) => s + m[k], 0) / c.measured.length;
  const light = board.find((b) => b.sound === 'shot_light'), heavy = board.find((b) => b.sound === 'shot_heavy');
  const problems = [];
  if (!light || !heavy) return problems;
  for (const h of heavy.candidates) {
    for (const l of light.candidates) {
      if (avg(h, 'centroid') >= avg(l, 'centroid')) problems.push(`shot_heavy/${h.key} is not lower than shot_light/${l.key} (${Math.round(avg(h, 'centroid'))} against ${Math.round(avg(l, 'centroid'))} Hz)`);
      if (avg(h, 'len') <= avg(l, 'len')) problems.push(`shot_heavy/${h.key} is not longer than shot_light/${l.key} (${avg(h, 'len').toFixed(2)} against ${avg(l, 'len').toFixed(2)} s)`);
    }
  }
  return problems;
}

function render(variant, cand, target, file, bitrate, loop) {
  const samples = mix(variant.layers, cand.af);
  const shaped = loop ? loopShape(samples, cand.loop) : shape(samples, cand.max ?? Infinity, cand.fade ?? FADE_OUT, cand.keep);
  const byPeak = typeof target === 'object';
  // how far the encoded file is from its target, in dB (a peak target: the true peak)
  const miss = (m) => (byPeak ? target.peak - m.tp : target - m.lufs);
  let gain = byPeak ? target.peak - 20 * Math.log10(shaped.reduce((a, v) => Math.max(a, Math.abs(v)), 0)) : target - loudness(rawInput(shaped)).lufs;
  let m, limited, best = null;
  for (let tries = 0; tries < 6; tries++) {
    limited = encode(shaped, gain, file, bitrate);
    m = loudness(['-i', file]);
    if (!best || Math.abs(miss(m)) < Math.abs(best.miss)) best = { gain, miss: miss(m), m, limited };
    if (Math.abs(miss(m)) <= AIM) break;
    gain += byPeak ? miss(m) / 2 : miss(m); // a peak is not linear in the gain after AAC (it can overshoot back and forth): damp it
  }
  if (best.gain !== gain && best.m !== m) { limited = encode(shaped, best.gain, file, bitrate); m = best.m; } // the best try, not the last
  const decoded = decode(['-i', file]);
  const r = { lufs: m.lufs, tp: m.tp, limited: round(limited, 1), len: loop ? round(decoded.length / SR, 2) : round(lengthOf(decoded), 2), centroid: Math.round(centroid(file)), kb: round(fs.statSync(file).size / 1024, 1) };
  if (loop) Object.assign(r, loopMeasure(decoded, cand.loop));
  return r;
}

/**
 * The layers mixed, mono, 44.1 kHz, as float samples. Each layer is decoded on its own and the
 * sum is made here: ffmpeg's amix is not deterministic with inputs of different lengths.
 */
function mix(layers, af) {
  let end = 0; // where the layers so far end: a layer with `after` starts there (plus its delay)
  const parts = layers.map((l) => {
    const g = 10 ** ((l.gain ?? 0) / 20);
    let x;
    if (l.synth) x = filterRaw(synthesize(l.synth, SR), l.af);
    else if (l.file) { // a local file (a voice take): its sha256 must match
      const file = path.join(ROOT, l.file);
      if (sha256(fs.readFileSync(file)) !== l.sha256) throw new Error(`${l.file}: sha256 differs from its json; takes are never changed`);
      x = decode(['-i', file, '-af', `aformat=sample_fmts=fltp:channel_layouts=mono,aresample=${SR},${l.af ?? 'anull'}`]);
    } else {
      if (!spec.sources[l.src]) throw new Error(`unknown source ${l.src}`);
      x = decode(['-ss', String(l.at), '-t', String(l.len), '-i', path.join(CACHE, `${l.src}.mp3`),
        '-af', `aformat=sample_fmts=fltp:channel_layouts=mono,aresample=${SR},${l.af ?? 'anull'}`]);
    }
    const at = (l.after ? end : 0) + Math.round((l.delay ?? 0) * SR);
    end = Math.max(end, at + x.length);
    return { x, g, at };
  });
  const sum = new Float32Array(Math.max(...parts.map((p) => p.at + p.x.length)));
  for (const p of parts) for (let i = 0; i < p.x.length; i++) sum[p.at + i] += p.x[i] * p.g;
  const { args, input } = rawInput(sum);
  return toFloats(run('ffmpeg', ['-v', 'error', ...args, '-af', `highpass=f=${HIGHPASS},${af ?? 'anull'}`,
    '-ac', '1', '-ar', String(SR), '-f', 'f32le', '-'], input).stdout);
}

/** `x` through ffmpeg's filter `af` (none: as it is); mono, 44.1 kHz. */
function filterRaw(x, af) {
  if (!af) return x;
  const { args, input } = rawInput(x);
  return toFloats(run('ffmpeg', ['-v', 'error', ...args, '-af', af, '-ac', '1', '-ar', String(SR), '-f', 'f32le', '-'], input).stdout);
}

/** A seamless loop of `loop.len` seconds: the mix's last `xfade` seconds crossfaded into its first. */
function loopShape(x, { len, xfade }) {
  const n = Math.round(len * SR), f = Math.round(xfade * SR);
  if (x.length < n + f) throw new Error(`loop needs ${len + xfade} s of mix, has ${(x.length / SR).toFixed(2)} s`);
  const y = x.slice(0, n);
  for (let i = 0; i < f; i++) {
    const a = (i + 0.5) / f * Math.PI / 2;
    y[i] = x[i] * Math.sin(a) + x[n + i] * Math.cos(a);
  }
  return y;
}

/** Of a decoded loop: the jump at the seam in typical sample steps, and the crossfade's level against the rest (dB). */
function loopMeasure(x, { xfade }) {
  let step = 0;
  for (let i = 1; i < x.length; i++) step += (x[i] - x[i - 1]) ** 2;
  step = Math.sqrt(step / (x.length - 1));
  const f = Math.round(xfade * SR);
  const rms = (a, b) => { let t = 0; for (let i = a; i < b; i++) t += x[i] * x[i]; return Math.sqrt(t / (b - a)); };
  return { seam: round(Math.abs(x[0] - x[x.length - 1]) / step, 2), dip: round(20 * Math.log10(rms(0, f) / rms(f, x.length)), 1) };
}

/** Trimmed to the transient and the tail, faded. */
function shape(x, max, fade, keep) {
  let peak = 0;
  for (let i = 0; i < x.length; i++) peak = Math.max(peak, Math.abs(x[i]));
  if (peak === 0) throw new Error('silent layer mix');
  const startLevel = peak * 10 ** (START_DB / 20);
  let start = 0;
  while (!keep && start < x.length && Math.abs(x[start]) < startLevel) start++;
  start = Math.max(0, start - Math.round(0.001 * SR));
  const blocks = rmsBlocks(x);
  const peakRms = Math.max(...blocks);
  let endBlock = blocks.length - 1;
  while (endBlock > 0 && blocks[endBlock] < peakRms * 10 ** (END_DB / 20)) endBlock--;
  const end = Math.min(x.length, (endBlock + 1) * BLOCK, start + Math.round(max * SR));
  const y = x.slice(start, end);
  const fin = Math.round(FADE_IN * SR), fout = Math.min(y.length, Math.round(fade * SR));
  for (let i = 0; i < fin && i < y.length; i++) y[i] *= i / fin;
  for (let i = 0; i < fout; i++) y[y.length - 1 - i] *= 0.5 - 0.5 * Math.cos(Math.PI * i / fout);
  return y;
}

const BLOCK = Math.round(0.01 * SR);
function rmsBlocks(x) {
  const out = [];
  for (let b = 0; b + BLOCK <= x.length; b += BLOCK) {
    let s = 0;
    for (let i = b; i < b + BLOCK; i++) s += x[i] * x[i];
    out.push(Math.sqrt(s / BLOCK));
  }
  return out;
}

/** Seconds from the start until the level stays LENGTH_DB under the loudest 10 ms. */
function lengthOf(x) {
  const blocks = rmsBlocks(x);
  const limit = Math.max(...blocks) * 10 ** (LENGTH_DB / 20);
  let last = 0;
  blocks.forEach((v, i) => { if (v >= limit) last = i; });
  return (last + 1) * BLOCK / SR;
}

/** Encodes x with the gain and the peak limiter; returns the dB the limiter took off the highest peak. */
function encode(x, gainDb, file, bitrate) {
  const g = 10 ** (gainDb / 20);
  const y = new Float32Array(x.length);
  let peak = 0;
  for (let i = 0; i < x.length; i++) { y[i] = x[i] * g; peak = Math.max(peak, Math.abs(y[i])); }
  run('ffmpeg', ['-v', 'error', '-y', '-f', 'f32le', '-ar', String(SR), '-ac', '1', '-i', '-',
    '-af', `alimiter=limit=${10 ** (LIMIT / 20)}:attack=1:release=40:level=0`, '-c:a', 'aac', '-b:a', bitrate, '-fflags', '+bitexact', '-flags:a', '+bitexact', '-map_metadata', '-1', file],
  Buffer.from(y.buffer));
  return Math.max(0, 20 * Math.log10(peak) - LIMIT);
}

const rawInput = (x) => ({ args: ['-f', 'f32le', '-ar', String(SR), '-ac', '1', '-i', '-'], input: Buffer.from(x.buffer, x.byteOffset, x.byteLength) });

/** Integrated loudness (LUFS) and true peak (dBTP), ffmpeg's ebur128. */
function loudness(src) {
  const { args, input } = Array.isArray(src) ? { args: src, input: undefined } : src;
  const r = run('ffmpeg', ['-nostats', '-hide_banner', ...args, '-af', 'ebur128=peak=true:framelog=quiet', '-f', 'null', '-'], input);
  const text = r.stderr.toString();
  const lufs = Number(/I:\s+(-?[\d.]+) LUFS/.exec(text)?.[1]);
  const tp = Number(/Peak:\s+(-?[\d.inf]+) dBFS/.exec(text.slice(text.lastIndexOf('True peak')))?.[1]);
  if (!Number.isFinite(lufs)) throw new Error('no loudness measured');
  return { lufs, tp };
}

/** Spectral centroid (Hz) averaged over 2048-sample frames, weighted by each frame's energy. */
function centroid(file) {
  const r = run('ffmpeg', ['-v', 'error', '-i', file, '-af',
    'asetnsamples=n=2048:p=1,astats=metadata=1:reset=1:measure_perchannel=RMS_level:measure_overall=none,aspectralstats=win_size=2048:overlap=0:measure=centroid,ametadata=mode=print:file=-',
    '-f', 'null', '-']);
  let sum = 0, weight = 0, rms = null;
  for (const line of r.stdout.toString().split('\n')) {
    const a = /astats\.1\.RMS_level=(-?[\d.inf]+)/.exec(line);
    if (a) rms = Number(a[1]);
    const c = /aspectralstats\.1\.centroid=([\d.]+)/.exec(line);
    if (c && Number.isFinite(rms)) {
      const w = 10 ** (rms / 10); // energy
      sum += w * Number(c[1]);
      weight += w;
      rms = null;
    }
  }
  return weight ? sum / weight : 0;
}

const decode = (args) => toFloats(run('ffmpeg', ['-v', 'error', ...args, '-ac', '1', '-ar', String(SR), '-f', 'f32le', '-']).stdout);
const toFloats = (buf) => new Float32Array(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength - (buf.byteLength % 4)));

function run(cmd, args, input) {
  // ffmpeg reading from a stdin pipe once hung for good mid-run (#156, 0 % CPU): a call that takes over RUN_TIMEOUT is killed and tried once more
  let r = spawnSync(cmd, args, { input, maxBuffer: 1 << 28, timeout: RUN_TIMEOUT });
  if (r.error?.code === 'ETIMEDOUT') { console.warn(`${cmd} timed out, trying again`); r = spawnSync(cmd, args, { input, maxBuffer: 1 << 28, timeout: RUN_TIMEOUT }); }
  if (r.error) throw new Error(`${cmd}: ${r.error.message} (is ffmpeg installed?)`);
  if (r.status !== 0) throw new Error(`${cmd} ${args.join(' ')}\n${r.stderr}`);
  return r;
}

// ---- Output

function writeJson(file, obj) { fs.writeFileSync(file, `${JSON.stringify(obj, null, 2)}\n`); }

const round = (v, n) => Math.round(v * 10 ** n) / 10 ** n;

function printTable(rows) {
  console.log('file                       category   target  LUFS-I   dBTP  limiter dB  len s  centroid Hz   KB  seam  dip dB');
  for (const r of rows) {
    console.log(`${r.file.padEnd(26)} ${r.category.padEnd(9)} ${(typeof r.target === 'object' ? `pk${r.target.peak}` : String(r.target)).padStart(6)} ${r.lufs.toFixed(1).padStart(7)} ${r.tp.toFixed(1).padStart(6)} ${r.limited.toFixed(1).padStart(11)} ${r.len.toFixed(2).padStart(6)} ${String(r.centroid).padStart(11)} ${r.kb.toFixed(1).padStart(6)}${r.seam === undefined ? '' : `${r.seam.toFixed(2).padStart(6)} ${r.dip.toFixed(1).padStart(6)}`}`);
  }
  const kb = (list) => list.reduce((s, r) => s + r.kb, 0).toFixed(0);
  const picked = new Set(JSON.parse(fs.readFileSync(path.join(out, 'manifest.json'), 'utf8')).sounds.flatMap((s) => s.files));
  console.log(`shipped (manifest): ${kb(rows.filter((r) => picked.has(r.file)))} KB; candidates only: ${kb(rows.filter((r) => !picked.has(r.file)))} KB`);
}

function compare(a, b) {
  const problems = [];
  // Only what the rebuild makes counts: a file only in assets/audio (kept, no recipe; catalogue.json) is not a difference.
  const names = new Set(fs.readdirSync(a).filter((f) => /\.(m4a|json)$/.test(f)));
  for (const f of names) {
    const fa = path.join(a, f), fb = path.join(b, f);
    if (!fs.existsSync(fa) || !fs.existsSync(fb)) problems.push(`${f}: only in the rebuild`);
    else if (sha256(fs.readFileSync(fa)) !== sha256(fs.readFileSync(fb))) problems.push(`${f}: differs from assets/audio`);
  }
  if (!problems.length) console.log(`identical: ${names.size} files`);
  return problems;
}

// ---- Run (last, so every helper above is defined)

await fetchSources();
const { rows, problems } = build(out);
printTable(rows);
if (check) problems.push(...compare(out, ASSETS));
for (const p of problems) console.error(`PROBLEM: ${p}`);
if (check) fs.rmSync(out, { recursive: true, force: true });
process.exit(problems.length ? 1 : 0);
