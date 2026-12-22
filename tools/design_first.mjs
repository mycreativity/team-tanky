#!/usr/bin/env node
// FigCraft first (AGENTS.md rule 13, issue #409): a commit that changes the interface names the design commit it follows.
//
//   node tools/design_first.mjs            checks the commits of this branch that are not on origin/main (tests/design_first.test.js does the same)
//
// A commit that touches one of UI below needs one of these lines in its message:
//   Design: <hash>             the commit that made this change in the design (art/brand-v2), already in the history
//   Design: none, <reason>     a player sees and feels no difference
// Forgotten in a commit that is already pushed? Add the line for it in a later commit (never rewrite a pushed one):
//   Design for <hash of the interface commit>: <hash of the design commit>     or     none, <reason>

import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const SINCE = '2026-12-22T22:30:00+01:00'; // the rule's start: older commits are left alone
export const UI = ['style.css', 'src/ui/', 'src/input/', 'src/journey/journey.css', 'src/journey/screens/', 'src/journey/ui/'];
export const DESIGN = 'art/brand-v2/';

const ANSWER = /^(?:none,\s*(\S.*)|([0-9a-f]{7,40}))$/i;
export const isUi = (file) => UI.some((p) => (p.endsWith('/') ? file.startsWith(p) : file === p));

/** What is wrong with `answer` ('<hash>' or 'none, <reason>'), or null. `isDesign(hash)`: a commit in the history that changes the design. */
function fault(answer, isDesign) {
  const m = ANSWER.exec(answer.trim());
  if (!m) return `"${answer.trim()}" is not a commit hash and not "none, <reason>"`;
  return m[1] || isDesign(m[2]) ? null : `${m[2]} is no earlier commit that changes ${DESIGN}`;
}

/**
 * The commits that break the rule: [{hash, subject, why}]. `commits` [{hash, time (ms), message, files}], `isDesign(designHash, commitHash)` whether the
 * first is an ancestor of the second that changes the design.
 */
export function offenders(commits, isDesign, since = Date.parse(SINCE)) {
  const later = commits.flatMap((c) => [...c.message.matchAll(/^Design for ([0-9a-f]{7,40}):(.*)$/gim)].map((m) => ({ of: m[1].toLowerCase(), answer: m[2], by: c.hash })));
  const out = [];
  for (const c of commits) {
    if (c.time < since || !c.files.some(isUi)) continue;
    const own = /^Design:(.*)$/im.exec(c.message), fix = later.find((l) => c.hash.startsWith(l.of));
    const said = fix ? { answer: fix.answer, by: fix.by } : own && { answer: own[1], by: c.hash };
    const why = said ? fault(said.answer, (h) => isDesign(h, said.by)) : 'no "Design:" line';
    if (why) out.push({ hash: c.hash, subject: c.message.split('\n')[0], why });
  }
  return out;
}

export const advice = (list) => `FigCraft first (AGENTS.md rule 13). These commits change the interface:\n${list.map((o) => `  ${o.hash.slice(0, 8)} ${o.subject}\n           ${o.why}`).join('\n')}
Make the change in the design first (art/brand-v2) and name that commit: "Design: <hash>".
Does a player see no difference? "Design: none, <reason>".
Already pushed? In a later commit: "Design for <hash>: <design hash>" or "Design for <hash>: none, <reason>".`;

const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 1 << 26 });
const ok = (cwd, ...args) => { try { git(cwd, ...args); return true; } catch { return false; } };

/** The offenders among the commits of `cwd` that are not on origin/main; null when that cannot be told (no git, no origin/main: a CI checkout). */
export function checkBranch(cwd) {
  if (!ok(cwd, 'rev-parse', '--verify', 'origin/main') || !ok(cwd, 'merge-base', 'origin/main', 'HEAD')) return null;
  const raw = git(cwd, 'log', '--no-merges', '--name-only', '--format=%x1e%H%x1f%ct%x1f%B%x1f', 'origin/main..HEAD');
  const commits = raw.split('\x1e').slice(1).map((r) => {
    const [hash, time, message, files] = r.split('\x1f');
    return { hash, time: Number(time) * 1000, message: message.trim(), files: files.trim().split('\n').filter(Boolean) };
  });
  return offenders(commits, (design, by) => ok(cwd, 'merge-base', '--is-ancestor', design, by) && git(cwd, 'show', '-m', '--name-only', '--format=', design).split('\n').some((f) => f.startsWith(DESIGN)));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const list = checkBranch(process.cwd());
  if (list?.length) { console.error(advice(list)); process.exitCode = 1; } else console.log(list ? 'FigCraft first: fine' : 'FigCraft first: nothing to compare with (no origin/main)');
}
