#!/usr/bin/env node
// Writes assets/audio/catalogue.json: every sound file we have, with a readable name and a stable id,
// for the ?admin Sounds section (src/admin/sounds_section.js). Nothing here changes a sound file.
//   node tools/audio/catalogue.mjs           write assets/audio/catalogue.json
//   node tools/audio/catalogue.mjs --check   exit 1 when the file on disk is out of date
// Reads tools/audio/sounds.json (recipes, sources, licences), assets/audio/manifest.json (what the game
// loads), assets/audio/candidates.json (measured lengths) and the .m4a files on disk. A file on disk that
// no recipe makes is kept and listed as unused ("unlisted.<file>"), never dropped. Needs ffprobe only for
// such files (their length).
//
// Id: the sound's name with dots, the candidate letter and the variant: shot_heavy, candidate b, variant 1
// is `shot.heavy.b1` (the file shot_heavy_b1.m4a). It follows the file name, so it stays put when picks change.

import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { unitName } from '../../src/ui/names.js';
import { voiceSoundsOnDisk } from './voice.mjs';
import { CUES } from '../../src/audio/cues.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const ASSETS = path.join(ROOT, 'assets', 'audio');
const readJson = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));

const J = unitName('light'), B = unitName('heavy');
/** Readable titles, in the on-screen unit names. */
export const TITLES = {
  emote_salute: 'Emote, Salute', emote_locked: 'Emote, Locked on', emote_crushed: 'Emote, Crushed', emote_skull: 'Emote, Iron skull',
  shot_light: `Shot, ${J}`, shot_mg: `Shot, ${unitName('buggy')}`, shot_rocket: 'Shot, rocket (Hornet turret, Scorpion)', shot_missile: `Shot, missile (${unitName('atgm')})`, shot_mortar: `Shot, ${unitName('mortar')}`, deploy_servo: 'Scorpion unfolds or folds', shot_heavy: `Shot, ${B}`, shot_howitzer: `Shot, ${unitName('howitzer')}`, shot_breaker: `Shot, ${unitName('breaker')}`, beam_hum: `Beam, ${unitName('laser')} (loop)`, beam_stop: `Beam breaks, ${unitName('laser')}`, beam_hiss: `Overheats, ${unitName('laser')}`, hit_armour: 'Hit with damage', hit_wreck: 'Hit on a wreck', wreck_scrape: 'Wreck pushed aside',
  miss_land: 'Miss on land', miss_water: 'Miss in the water', destroyed: 'Unit destroyed', destroyed_building: 'Building destroyed', hq_blast: 'HQ explosion', bomb_blast: `Explosion, ${unitName('bomber')}`, bomber_launch: `Launch, ${unitName('bomber')}`, bomber_rail: `Rail, ${unitName('bomber')}, and mast, ${unitName('radar')} (loop)`, bomber_prop: `Drone in the air, ${unitName('bomber')} (loop)`, bomber_howl: `Drone dives, ${unitName('bomber')} (loop)`, bomber_loaded: `Drone loaded, ${unitName('bomber')}`,
  vulture_jets: `Jets, ${unitName('airstrike')} (loop)`, vulture_whistle: `Falling bombs, ${unitName('airstrike')}`,
  sea: 'Sea surf (loop)', wind: 'Wind (loop)', bed: 'Pine forest bed (loop)',
  engine_idle_light: `Engine idle, ${J} (loop)`, engine_drive_light: `Engine driving, ${J} (loop)`,
  engine_idle_heavy: `Engine idle, ${B} (loop)`, engine_drive_heavy: `Engine driving, ${B} (loop)`,
  cue_select: 'Select', cue_move: 'Move order', cue_attack: 'Attack order', cue_refused: 'Order refused', cue_button: 'Button',
  cue_plateau_lost: 'Base hit (plateau lost)', cue_tank_lost: 'Tank lost',
  cue_last_minute: 'Last minute', cue_contact: `Radar contact, ${unitName('radar')}`, cue_win: 'You win', cue_lose: 'You lose', cue_draw: 'Draw',
};
const groupOf = (name, bus) => (name.startsWith('vo_') ? 'Voice' : name.startsWith('cue_') ? 'Interface cues' : name.startsWith('engine_') ? 'Engines' : bus === 'ambience' ? 'Ambience' : 'Combat');
const named = (t) => t.replace(/\blight tank\b/g, J).replace(/\bheavy tank\b/g, B);

/** Pure: the catalogue from the recipes, the manifest, the measured lengths and the file names on disk. */
export function buildCatalogue({ spec, manifest, candidates, files, cues = CUES, probe = () => null }) {
  const picked = new Set(manifest.sounds.flatMap((s) => s.files));
  const len = new Map();
  for (const e of candidates.board) for (const c of e.candidates) c.line.files.forEach((f, i) => len.set(f, c.measured[i]?.len));
  const cueUse = new Map(); // sound name -> the cue names that play it
  for (const [cue, { sound }] of Object.entries(cues)) cueUse.set(sound, [...(cueUse.get(sound) ?? []), cue]);
  const out = [], seen = new Set();
  for (const s of spec.sounds) {
    for (const [key, cand] of Object.entries(s.candidates)) {
      cand.variants.forEach((variant, i) => {
        const file = `${s.name}_${key}${i + 1}.m4a`;
        seen.add(file);
        const layers = (Array.isArray(variant) ? variant : variant.layers ?? []).map((l) => l.src).filter(Boolean);
        const srcs = [...new Set(layers)].map((k) => spec.sources[k]).filter(Boolean);
        const used = picked.has(file);
        const title = TITLES[s.name] ?? s.name;
        const cuesOf = cueUse.get(s.name) ?? [];
        out.push({
          id: `${s.name.replace(/_/g, '.')}.${key}${i + 1}`,
          name: `${title}: ${cand.label}${cand.variants.length > 1 ? ` (variant ${i + 1})` : ''}`,
          group: groupOf(s.name, s.bus), category: s.category, sound: s.name, candidate: key, file,
          duration: len.get(file) ?? probe(file),
          bus: s.bus, loop: !!s.loop,
          used, usedBy: used ? [named(s.when), ...cuesOf.map((c) => `cue "${c}"`)] : [],
          source: s.category === 'voice' ? 'generated by openai/gpt-audio (tools/audio/voice.mjs), no third-party material' : srcs.length ? srcs.map((x) => ({ title: x.title, author: x.author, licence: x.licence, page: x.page })) : 'synthesised by tools/audio/synth.mjs (no third-party material)',
        });
      });
    }
  }
  for (const file of files.filter((f) => !seen.has(f)).sort()) {
    out.push({ id: `unlisted.${file.replace(/\.m4a$/, '').replace(/[_]/g, '.')}`, name: `Unlisted file ${file}`, group: 'Unlisted', category: 'unlisted', sound: null, candidate: null, file, duration: probe(file), bus: null, loop: false, used: false, usedBy: [], source: 'no recipe in tools/audio/sounds.json; licence unknown' });
  }
  return { note: 'Built by tools/audio/catalogue.mjs; do not edit by hand. id is stable (it follows the file name), used is true for the files the game loads (manifest.json).', sounds: out };
}

function ffprobeLen(file) {
  const r = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', path.join(ASSETS, file)], { encoding: 'utf8' });
  const d = parseFloat(r.stdout);
  return Number.isFinite(d) ? Math.round(d * 100) / 100 : null;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const spec = readJson(path.join(ROOT, 'tools', 'audio', 'sounds.json'));
  spec.sounds.push(...voiceSoundsOnDisk(spec.voice));
  const cat = buildCatalogue({
    spec,
    manifest: readJson(path.join(ASSETS, 'manifest.json')),
    candidates: readJson(path.join(ASSETS, 'candidates.json')),
    files: fs.readdirSync(ASSETS).filter((f) => f.endsWith('.m4a')),
    probe: ffprobeLen,
  });
  const text = `${JSON.stringify(cat, null, 2)}\n`;
  const file = path.join(ASSETS, 'catalogue.json');
  if (process.argv.includes('--check')) {
    const same = fs.existsSync(file) && fs.readFileSync(file, 'utf8') === text;
    console.log(same ? `catalogue.json is up to date (${cat.sounds.length} sounds)` : 'catalogue.json is out of date: run node tools/audio/catalogue.mjs');
    process.exit(same ? 0 : 1);
  }
  fs.writeFileSync(file, text);
  console.log(`wrote ${path.relative(ROOT, file)}: ${cat.sounds.length} sounds, ${cat.sounds.filter((s) => s.used).length} used by the game`);
}
