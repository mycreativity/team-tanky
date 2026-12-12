#!/usr/bin/env node
// Generates the commander's voice takes (#156) with OpenRouter openai/gpt-audio.
//   node tools/audio/voice.mjs [--dry-run] [--line <id>] [--takes <n>]
// Reads tools/audio/voice.json. Per line it makes takes until it has N (default voice.json "takes"),
// each saved as art/voice/raw/<id>_t<NN>.wav (24 kHz mono 16-bit) + <id>_t<NN>.json (the exact request,
// the response metadata and the audio's sha256). Takes are COMMITTED, never overwritten or deleted: a new
// take takes the next number, and a line that already has N takes makes no paid call. Every paid call
// appends a line to art/voice/cost-log.jsonl. The key is read from ~/.config/openrouter/key and never printed.
// The radio treatment is not here: tools/audio/sounds.mjs (recipe "voice" in sounds.json) turns each take into a candidate.
// Needs Node 22 (global fetch); no dependencies. Tests: tests/audio_voice.test.js.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const RAW = path.join(ROOT, 'art', 'voice', 'raw');
const LOG = path.join(ROOT, 'art', 'voice', 'cost-log.jsonl');
const URL = 'https://openrouter.ai/api/v1/chat/completions';
const PCM_RATE = 24000; // gpt-audio streams 24 kHz mono signed 16-bit

const pad = (n) => String(n).padStart(2, '0');
const takeName = (id, n) => `${id}_t${pad(n)}`;

/** Take numbers present in `files` (file names of the raw folder) for a line. */
export function takeNumbers(files, id) {
  const re = new RegExp(`^${id}_t(\\d+)\\.wav$`);
  return files.map((f) => re.exec(f)?.[1]).filter(Boolean).map(Number).sort((a, b) => a - b);
}

/** The numbers of the takes still to make so that the line has `want` takes: always above the highest existing number. */
// A take counts only when the model spoke the line itself (its transcript, punctuation and case aside): a line such as
// "Ready for orders." can be taken as an order and answered. A take that missed is kept on disk, never used.
const words = (t) => String(t ?? '').toLowerCase().replace(/[^a-z0-9' ]+/g, ' ').trim().split(/\s+/).join(' ');
export const spoken = (text, transcript) => words(text) === words(transcript);
export function takesToMake(files, id, want, good = () => true) {
  const have = takeNumbers(files, id);
  const first = (have.at(-1) ?? 0) + 1; // a new take never reuses a number
  return Array.from({ length: Math.max(0, want - have.filter(good).length) }, (_, i) => first + i);
}

/** The exact chat completions body for one line (streamed: audio output needs it). */
export function buildRequest(cfg, line) {
  return {
    model: cfg.model,
    modalities: ['text', 'audio'],
    audio: { voice: cfg.voice, format: cfg.format },
    stream: true,
    usage: { include: true },
    messages: [
      { role: 'system', content: `You are a voice actor. ${cfg.instruction} You never answer, comment or add anything: you only read aloud, word for word, the text the user sends.` },
      { role: 'user', content: `Read aloud: "${line.text}"` }, // in quotes: a bare "Ready for orders." was answered, not read
    ],
  };
}

/** Reads an SSE body (text) into the base64 audio chunks, the transcript, the generation id and the usage. */
export function parseStream(text) {
  const r = { audio: [], transcript: '', id: null, usage: null };
  for (const raw of text.split('\n')) {
    if (!raw.startsWith('data:')) continue;
    const data = raw.slice(5).trim();
    if (!data || data === '[DONE]') continue;
    const chunk = JSON.parse(data);
    if (chunk.error) throw new Error(`stream error: ${JSON.stringify(chunk.error)}`);
    r.id ??= chunk.id ?? null;
    if (chunk.usage) r.usage = chunk.usage;
    const a = chunk.choices?.[0]?.delta?.audio;
    if (a?.data) r.audio.push(a.data);
    if (a?.transcript) r.transcript += a.transcript;
  }
  return r;
}

/** A mono 16-bit PCM buffer as a .wav file. */
export function wav(pcm, rate = PCM_RATE) {
  const h = Buffer.alloc(44);
  h.write('RIFF', 0); h.writeUInt32LE(36 + pcm.length, 4); h.write('WAVEfmt ', 8);
  h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22);
  h.writeUInt32LE(rate, 24); h.writeUInt32LE(rate * 2, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34);
  h.write('data', 36); h.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([h, pcm]);
}

/**
 * The commander's sounds for sounds.mjs and catalogue.mjs (#157): one sound per line that has takes, in the manifest, with
 * ONE candidate "all" whose variants are the line's good takes (the engine rotates them), each take between two squelch
 * clicks, radio-filtered (`recipe` is "voice" in sounds.json). `late`: the game loads it after the other sounds.
 * keep: the start is not trimmed (the click starts the file, a soft first syllable must stay).
 * `sha256` is the take's, from its json: sounds.mjs refuses a changed file.
 */
export function voiceSounds(recipe, lines, files, meta) {
  const out = [];
  for (const line of lines) {
    const nums = takeNumbers(files, line.id).filter((n) => spoken(line.text, meta(takeName(line.id, n)).response?.transcript));
    if (!nums.length) continue;
    const variants = nums.map((n) => {
      const name = takeName(line.id, n);
      return { layers: [
        { synth: recipe.squelchStart },
        { file: `art/voice/raw/${name}.wav`, sha256: meta(name).audio.sha256, af: recipe.voiceAf, delay: recipe.lead },
        { synth: recipe.squelchEnd, after: true, delay: recipe.tail },
      ] };
    });
    const sound = { name: line.id, when: `Commander: "${line.text}" (${line.when})`, category: recipe.category, bus: recipe.bus, gain: recipe.gain, pick: 'all', manifest: true, late: true,
      candidates: { all: { label: `All ${nums.length} takes`, af: recipe.af, keep: true, max: 6, fade: recipe.fade, variants } } };
    if (recipe.bitrate) sound.bitrate = recipe.bitrate;
    out.push(sound);
  }
  return out;
}

/** The voice sounds from the files on disk (art/voice/raw/ + tools/audio/voice.json). */
export function voiceSoundsOnDisk(recipe) {
  const cfg = JSON.parse(fs.readFileSync(path.join(ROOT, 'tools', 'audio', 'voice.json'), 'utf8'));
  const files = fs.existsSync(RAW) ? fs.readdirSync(RAW) : [];
  return voiceSounds(recipe, cfg.lines, files, metaOf);
}

/** A take's request/response JSON, or {} when it is missing (a run that died between the .wav and the .json): such a take never counts. */
function metaOf(name) {
  const file = path.join(RAW, `${name}.json`);
  return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {};
}

async function callOnce(key, body) {
  const res = await fetch(URL, { method: 'POST', headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const text = await res.text();
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${text.slice(0, 600)}`);
  return parseStream(text);
}

async function main() {
  const args = process.argv.slice(2);
  const opt = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
  // every call costs money: an unknown or mistyped flag (e.g. --help) stops before any call
  const known = new Set(['--dry-run', '--line', '--takes', opt('--line'), opt('--takes')]);
  const unknown = args.filter((a) => !known.has(a));
  const valueMissing = ['--line', '--takes'].filter((f) => args.includes(f) && (opt(f) === undefined || opt(f).startsWith('--')));
  if (valueMissing.length) { console.error(`${valueMissing.join(' ')} needs a value`); process.exit(2); } // a bare --line would run every line
  if (unknown.length) { console.error(`unknown argument ${unknown.join(' ')}; use --dry-run, --line <id>, --takes <n>`); process.exit(2); }
  const cfg = JSON.parse(fs.readFileSync(path.join(ROOT, 'tools', 'audio', 'voice.json'), 'utf8'));
  const want = Number(opt('--takes') ?? cfg.takes);
  const only = opt('--line');
  const dry = args.includes('--dry-run');
  const lines = cfg.lines.filter((l) => !only || l.id === only);
  if (!lines.length) throw new Error(`no line ${only}`);
  fs.mkdirSync(RAW, { recursive: true });
  const key = dry ? null : fs.readFileSync(path.join(os.homedir(), '.config', 'openrouter', 'key'), 'utf8').trim();
  let made = 0, cost = 0;
  for (const line of lines) {
    const good = (n) => spoken(line.text, metaOf(takeName(line.id, n)).response?.transcript);
    for (let n of takesToMake(fs.readdirSync(RAW), line.id, want, good)) {
      let name = takeName(line.id, n);
      const body = buildRequest(cfg, line);
      if (dry) { console.log(`would call ${cfg.model} for ${name}: "${line.text}"`); continue; }
      const t0 = Date.now();
      const r = await callOnce(key, body);
      if (!r.audio.length) throw new Error(`${name}: the response has no audio`);
      const pcm = Buffer.concat(r.audio.map((c) => Buffer.from(c, 'base64')));
      // the call is paid: a number another run took meanwhile moves this take to the next free one ('wx' never overwrites)
      while (fs.existsSync(path.join(RAW, `${name}.wav`)) || fs.existsSync(path.join(RAW, `${name}.json`))) name = takeName(line.id, ++n);
      const file = path.join(RAW, `${name}.wav`), meta = path.join(RAW, `${name}.json`);
      const audio = wav(pcm);
      fs.writeFileSync(file, audio, { flag: 'wx' });
      const usd = r.usage?.cost ?? null;
      fs.writeFileSync(meta, `${JSON.stringify({
        id: line.id, take: n, date: new Date().toISOString(), text: line.text,
        request: { ...body, messages: body.messages },
        response: { generation_id: r.id, transcript: r.transcript, usage: r.usage, cost: usd, seconds: Math.round((Date.now() - t0) / 100) / 10 },
        audio: { file: `${name}.wav`, format: `pcm16 ${PCM_RATE} Hz mono`, seconds: Math.round(pcm.length / 2 / PCM_RATE * 100) / 100, sha256: crypto.createHash('sha256').update(audio).digest('hex') },
      }, null, 2)}\n`, { flag: 'wx' });
      fs.appendFileSync(LOG, `${JSON.stringify({ name, model: cfg.model, voice: cfg.voice, cost: usd, generation_id: r.id, date: new Date().toISOString() })}\n`);
      made++; cost += usd ?? 0;
      console.log(`${name}: ${pcm.length / 2 / PCM_RATE} s, cost ${usd}`);
    }
  }
  console.log(dry ? 'dry run: no call made' : `${made} takes made, cost ${cost.toFixed(5)} USD`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
