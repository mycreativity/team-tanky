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
