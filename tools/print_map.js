// Prints a generated map as text, one character per hex, to judge its shape without 3D.
// Usage: node tools/print_map.js [seed]
// ~ sea  . sand  , grass  = path  % mud  T forest  # rock  A B base sites
// Hexes are separated by spaces and odd rows are indented one space, so the rows
// interlock like the hexes do. The second block shows height levels (sea blank).

import { generateMapDetailed, checkRules } from '../src/sim/generator.js';
import { DEFAULT_SEED, parseSeedParam } from '../src/sim/rng.js';
import { indexOf } from '../src/sim/hexmap.js';

const CHARS = ['~', '.', ',', '=', '%', 'T', '#'];

const seed = parseSeedParam(process.argv[2] ?? String(DEFAULT_SEED));
const { map, attempts, fallback } = generateMapDetailed(seed);

const lines = [];
const levels = [];
for (let r = 0; r < map.rows; r++) {
  const row = [], lev = [];
  for (let c = 0; c < map.cols; c++) {
    const i = indexOf(map, c, r);
    let ch = CHARS[map.terrain[i]];
    if (c === map.bases[0].col && r === map.bases[0].row) ch = 'A';
    if (c === map.bases[1].col && r === map.bases[1].row) ch = 'B';
    row.push(ch);
    lev.push(map.terrain[i] === 0 ? ' ' : String(map.level[i]));
  }
  const indent = r & 1 ? ' ' : '';
  lines.push(indent + row.join(' '));
  levels.push(indent + lev.join(' '));
}

const counts = new Array(7).fill(0);
let land = 0;
for (const t of map.terrain) { counts[t]++; if (t) land++; }
const pct = (k) => `${((100 * counts[k]) / land).toFixed(1)}%`;
const broken = checkRules(map);

console.log(`seed ${seed}  ${map.cols} x ${map.rows}  attempts ${attempts}${fallback ? '  FALLBACK' : ''}`);
console.log(`bases A ${map.bases[0].col},${map.bases[0].row}  B ${map.bases[1].col},${map.bases[1].row}  rules: ${broken.length ? broken.join(', ') : 'all met'}`);
console.log(`land ${((100 * land) / map.terrain.length).toFixed(1)}%  of land: sand ${pct(1)} grass ${pct(2)} path ${pct(3)} mud ${pct(4)} forest ${pct(5)} rock ${pct(6)}`);
console.log('');
console.log(lines.join('\n'));
console.log('');
console.log('Height levels:');
console.log(levels.join('\n'));
