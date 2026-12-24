// Issue #299: no player-facing text of the new game (small valley, fast match, #292) names what it dropped: the Mule, scrap,
// salvage, repair, cables, the Workshop, the Tank Works, or an upgrade or level of a building. The test reads every string literal
// of src/ui, src/journey and src/admin (comments cut off) and fails on one of those words.
// ALLOW lists the unavoidable ones, file by file, each with its reason.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIRS = ['src/ui', 'src/journey', 'src/admin'];
const BANNED = /\b(mules?|scrap(?:yard)?|salvag\w*|repair\w*|cables?|workshops?|tank ?works|upgrad\w*|building levels?|level [23])\b/i;

// file -> [the whole string literal that may hold a banned word, why]
const ALLOW = {
  // the id of a hint is saved in the player's "seen" list (profile and local storage); renaming it would show the hint again to everybody. Never shown.
  'src/ui/hints.js': ['workshop', 'the saved id of the "buy an extension" hint'],
};

function strip(src) { // cuts block comments and line comments (a `//` after whitespace, outside quotes)
  src = src.replace(/\/\*[\s\S]*?\*\//g, '');
  return src.split('\n').map((line) => {
    let q = null;
    for (let i = 0; i < line.length; i++) {
      const c = line[i];
      if (q) { if (c === '\\') i++; else if (c === q) q = null; continue; }
      if (c === "'" || c === '"' || c === '`') q = c;
      else if (c === '/' && line[i + 1] === '/' && (i === 0 || /[\s;,)}\]]/.test(line[i - 1]))) return line.slice(0, i);
    }
    return line;
  }).join('\n');
}
function files(dir) {
  return fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? files(path.join(dir, e.name)) : e.name.endsWith('.js') ? [path.join(dir, e.name)] : []);
}
const STRING = /'((?:[^'\\\n]|\\.)*)'|"((?:[^"\\\n]|\\.)*)"|`((?:[^`\\]|\\.)*)`/g;

test('player text: no Mule, scrap, salvage, repair, cable, Workshop, Tank Works, upgrade or building level', () => {
  const found = [];
  for (const dir of DIRS) for (const file of files(dir)) {
    const code = strip(fs.readFileSync(path.join(ROOT, file), 'utf8'));
    for (const m of code.matchAll(STRING)) {
      const text = m[1] ?? m[2] ?? m[3];
      if (BANNED.test(text) && !(ALLOW[file] && ALLOW[file][0] === text)) found.push(`${file}: ${text.slice(0, 100)}`);
    }
  }
  assert.deepEqual(found, [], 'player text names a retired thing (#292)');
});

test('player text: the scan itself sees a banned word in a string and ignores one in a comment', () => {
  const code = strip("const a = 'Tap your Mule'; // the Mule went\n/* Workshop */ const b = 'ok';");
  assert.equal([...code.matchAll(STRING)].filter((m) => BANNED.test(m[1] ?? m[2] ?? m[3])).length, 1);
});

// #487: the rank road is called Tour of Duty wherever a player reads it. Files, fields and comments may keep the old name; the strings may not.
const OLD_ROAD = /\brank[ -]roads?\b|\b(?:on|along|of|to) (?:the|your) road\b|\byour road\b|\bthe road (?:goes|gives|brings)\b/i;
const NO_PLAYER = ['src/journey/data/progress.js: ${where} must be a stop of the road']; // what /admin says about a change that cannot be
const TREES = ['src/ui', 'src/journey', 'src/net', 'src/data'];

test('player text: the rank road is called Tour of Duty (#487)', () => {
  const found = [];
  let tour = 0;
  for (const dir of TREES.filter((d) => fs.existsSync(path.join(ROOT, d)))) for (const file of files(dir)) {
    for (const m of strip(fs.readFileSync(path.join(ROOT, file), 'utf8')).matchAll(STRING)) {
      const text = m[1] ?? m[2] ?? m[3];
      const line = `${file}: ${text.slice(0, 100)}`;
      if (OLD_ROAD.test(text) && !NO_PLAYER.includes(line)) found.push(line);
      if (/Tour of Duty/.test(text)) tour++;
    }
  }
  const page = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8').replace(/<!--[\s\S]*?-->/g, '');
  if (/\brank road\b/i.test(page)) found.push('index.html');
  assert.deepEqual(found, [], 'a player reads "Tour of Duty"');
  assert.ok(tour > 8, 'the scan reads the texts of the screens');
  for (const old of ['On the rank road at 820 RP', 'Your rank road', 'To the road', 'The road goes on without end']) assert.ok(OLD_ROAD.test(old), old);
  for (const fine of ['The road beside the river', 'On your Tour at 9 550 RP']) assert.ok(!OLD_ROAD.test(fine), fine);
});
