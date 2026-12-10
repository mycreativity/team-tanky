#!/usr/bin/env node
// Builds art/brand-v2/figcraft/team-tanky-brand-v2.figcraft from directions.mjs (issue #94) with FigCraft's CLI,
// then renders every page to art/brand-v2/renders/. No dependencies: the script writes a command script
// (out/build.run.json) and runs `figcraft-cli run` on it.
//
//   node art/brand-v2/build.mjs            build and render
//   node art/brand-v2/build.mjs --no-render
//
// The fonts must be installed (art/brand-v2/fonts/*.ttf into ~/Library/Fonts) for renders and the app.
import { writeFileSync, mkdirSync, existsSync, renameSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DIRECTIONS } from './directions.mjs';
import { createDoc } from './lib/doc.mjs';
import { atomsPage } from './lib/atoms.mjs';
import { componentsPage } from './lib/components.mjs';
import { screensPage, hudStatesPage, sheetsPage } from './lib/screens.mjs';
import { smallScreensPage } from './lib/responsive.mjs';
import { overviewPage } from './lib/overview.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const CLI = process.env.FIGCRAFT_CLI ?? '/Applications/FigCraft.app/Contents/MacOS/figcraft-cli';
const OUT = join(HERE, 'out');
const FILE = join(HERE, 'figcraft', 'team-tanky-brand-v2.figcraft');
const RENDERS = join(HERE, 'renders');
for (const d of [OUT, dirname(FILE), RENDERS]) mkdirSync(d, { recursive: true });

const doc = createDoc(HERE);
const pages = [];
// The owner chose B (Forged) on 10 December 2026 and asked to clear A and C out of the file. Their data, key art and
// renders stay in the repository; FULL=1 builds the old three-way comparison with its overview again.
const FULL = process.env.FULL === '1';
if (FULL) pages.push(['Overview', () => overviewPage(doc, DIRECTIONS)]);
for (const dir of DIRECTIONS.filter((d) => FULL || d.id === 'b')) {
  pages.push([`${dir.id.toUpperCase()} · ${dir.name} · Atoms`, () => atomsPage(doc, dir)]);
  pages.push([`${dir.id.toUpperCase()} · ${dir.name} · Components`, () => componentsPage(doc, dir)]);
  pages.push([`${dir.id.toUpperCase()} · ${dir.name} · Screens`, () => screensPage(doc, dir)]);
  pages.push([`${dir.id.toUpperCase()} · ${dir.name} · HUD states`, () => hudStatesPage(doc, dir)]);
  if (dir.id === 'b') pages.push([`${dir.id.toUpperCase()} · ${dir.name} · Settings and debug`, () => sheetsPage(doc, dir)]);
  if (dir.id === 'b') pages.push([`${dir.id.toUpperCase()} · ${dir.name} · Small screens`, () => smallScreensPage(doc, dir)]);
}
const only = process.argv.find((a) => a.startsWith('--only='))?.slice(7);
let first = true;
for (const [name, build] of pages) {
  if (only && !name.toLowerCase().includes(only.toLowerCase()) && name !== 'Overview') continue;
  doc.page(name, first);
  first = false;
  build();
}

const script = join(OUT, 'build.run.json');
writeFileSync(script, JSON.stringify(doc.steps, null, 1));
console.log(`${doc.steps.length} steps → ${script}`);
// Write next to the file and move it over, so an open FigCraft window sees one complete save.
const tmp = FILE.replace(/\.figcraft$/, '.tmp.figcraft');
try {
  execFileSync(CLI, ['run', script, '--out', tmp], { stdio: ['ignore', 'pipe', 'inherit'], maxBuffer: 1 << 28 });
} catch (e) {
  const lines = String(e.stdout ?? '').trim().split('\n');
  console.error(lines.slice(-3).join('\n'));
  process.exit(1);
}
renameSync(tmp, FILE);
console.log(`wrote ${FILE}`);

if (!process.argv.includes('--no-render')) {
  const info = JSON.parse(execFileSync(CLI, ['info', FILE, '--json'], { maxBuffer: 1 << 26 }));
  if (info.missingFonts?.length) console.warn('missing fonts:', info.missingFonts.map((f) => f.family).join(', '));
  for (const p of info.pages ?? []) {
    const slug = p.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    try {
      execFileSync(CLI, ['render', FILE, '-o', join(RENDERS, `${slug}.png`), '--page', p.name], { stdio: 'ignore' });
      console.log(`render ${slug}.png`);
    } catch { console.log(`skip ${slug} (empty)`); }
  }
  for (const f of doc.exports) {
    execFileSync(CLI, ['export', FILE, '-o', join(RENDERS, f.file), '--node', f.node, '--scale', String(f.scale ?? 2)], { stdio: 'ignore' });
    console.log(`export ${f.file}`);
  }
}
