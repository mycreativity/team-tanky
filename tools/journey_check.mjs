#!/usr/bin/env node
// The player journey's checks that need a browser (#267). Against a running server:
//   PORT=8267 node server/main.js & pid=$!; PORT=8267 node tools/journey_check.mjs; kill $pid
// 1. ?kit=journey: every button at least 44 x 44 px; on the stages nothing to tap in the unsafe edge (852 x 393, 59 px left and right).
// 2. Every made-up screen of src/journey/debug/states.js (J00a to c: #loading), at 844 x 390 and at 852 x 393 with those edges: the same.
// 3. The journey is the game (#283): the plain address opens it; the tool pages (?journey=0, ?sandbox, ?sandbox&vsbot, ?kit, ?sounds,
//    ?admin) still load, and ask for no file of src/journey but its shared data/ (the battle's plates in assets/ui/journey are its own, #280;
//    ?kit has its Journey section).
// 4. The unit page (#277): every unit's words fit the panel, at 844 x 390 and with the edges of S3 (debug/measure.js measureUnitFit).
// `node tools/journey_check.mjs J04` checks only the made-up screens whose code starts with that; `tools` only part 3. Exit 1 when one fails. Pictures: shots/journey-check-*.png.
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { STATES } from '../src/journey/debug/states.js';

const shot = fileURLToPath(new URL('./screenshot.mjs', import.meta.url));
let failed = 0;
function run(name, query, size, code) {
  const r = spawnSync(process.execPath, [shot, query, `journey-check-${name}.png`, size, '--phone', '--scale', '1', '--eval', code], { encoding: 'utf8' });
  const line = r.stdout.split('\n').find((l) => l.startsWith('eval: '));
  let value = null;
  try { value = JSON.parse(line.slice(6)); } catch { /* below */ }
  if (!value) { failed++; console.log(`FAIL ${name}: no answer\n${r.stdout}${r.stderr}`); return null; }
  return value;
}
function report(name, wrong, text) {
  if (wrong.length) failed++;
  console.log(`${wrong.length ? 'FAIL' : 'ok  '} ${name}: ${text}${wrong.map((w) => `\n       ${w}`).join('')}`);
}

const tools = process.argv[2] === 'tools';
const only = tools ? 'none' : process.argv[2] ?? '';
const kit = only ? null : run('kit', 'kit=journey', '852,390', /* the widest stage: in a narrower window the kit draws it smaller */ "import('/src/journey/debug/measure.js').then((m) => m.measureKit())");
if (kit) { report('kit', kit.wrong, `${kit.parts} parts, ${kit.count} buttons`); for (const s of kit.stages) console.log(`       ${s}`); }
for (const code of Object.keys(STATES).filter((c) => c.startsWith(only))) {
  for (const [label, size, edges] of [['', '844,390', ''], [' with unsafe edges', '852,393', '&insets=0,59,21,59']]) {
    const m = run(`${code}${edges && '-edges'}`, `journey=1&screen=${code}&stage=placeholder&reduced=1${edges}`, size, "import('/src/journey/debug/measure.js').then((m) => m.measureTouch(document.getElementById('journey') ?? document.getElementById('loading')))" /* J00a to c are #loading itself: no #journey */);
    if (m) report(`${code}${label}`, m.wrong, `${m.count} buttons, edges ${Object.values(m.safe)}`);
  }
}
for (const [label, size, edges] of [['', '844,390', ''], [' with unsafe edges', '852,393', '&insets=0,59,21,59'], [' with unsafe edges at 844 x 390', '844,390', '&insets=0,59,21,59']]) {
  if (!'J04e'.startsWith(only)) break; // only J04e, J04, J0, J or nothing given
  const m = run(`unit-fit${edges && '-edges'}-${size}`, `journey=1&screen=J04e&reduced=1${edges}`, size, "import('/src/journey/debug/measure.js').then((m) => m.measureUnitFit())");
  if (m) report(`unit page texts${label}`, m.wrong, `${m.units} units, ${m.checked} tabs fit the panel`);
}
if (!only || tools) {
  const game = run('game', '', '844,390', "({ journey: 'journey' in document.documentElement.dataset, app: performance.getEntriesByType('resource').some((e) => e.name.endsWith('/src/journey/app.js')) })");
  if (game) report('the plain address', game.journey && game.app ? [] : [JSON.stringify(game)], 'opens the journey');
  const probe = "({ state: document.documentElement.dataset.state ?? null, title: document.title, journey: 'journey' in document.documentElement.dataset, files: performance.getEntriesByType('resource').map((e) => new URL(e.name).pathname).filter((p) => p.includes('/src/journey/') && !p.includes('/src/journey/data/')) })" /* data/ is shared with the server and /admin (Progress, #270) */;
  for (const query of ['journey=0', 'sandbox', 'sandbox&vsbot', 'kit', 'sounds', 'admin']) {
    const t = run(`tool-${query.replace('&', '-')}`, query, '1280,800', probe);
    const own = query === 'kit' ? [] : t?.files ?? []; // ?kit has its Journey section (the plan, section 10)
    const admin = query === 'sounds' || query === 'admin'; // the control room: no data-state, its own title (src/admin/admin_page.js)
    const shown = admin ? t?.title?.startsWith('Wolfram Valley control room') : t?.state === 'ready'; // a blank page passes neither
    if (t) report(`?${query}`, [...own, ...(t.journey ? ['data-journey is set'] : []), ...(shown ? [] : [`not shown: state ${t.state}, title ${t.title}`])], `the battle page or tool, ${admin ? `title ${t.title}` : `state ${t.state}`}${query === 'kit' ? '' : ', no journey file'}`);
  }
}
process.exit(failed ? 1 : 0);
