// FigCraft first (AGENTS.md rule 13, issue #409): the check itself, on made-up commits and a small repository, and then this branch.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SINCE, advice, checkBranch, offenders } from '../tools/design_first.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const T = Date.parse(SINCE) + 1000, UIC = 'a'.repeat(40), D = 'd'.repeat(40);
const commit = (message, { files = ['src/ui/hud.js'], time = T, hash = UIC } = {}) => ({ hash, time, message, files });
const isDesign = (h) => D.startsWith(h);
const bad = (...commits) => offenders(commits, isDesign).length;

test('an interface change needs a design commit or a reason', () => {
  assert.equal(bad(commit('feat: a button')), 1);
  assert.equal(bad(commit(`feat: a button\n\nDesign: ${D.slice(0, 8)}`)), 0);
  assert.equal(bad(commit('feat: a button\n\nDesign: 1234567')), 1, 'not a design commit');
  assert.equal(bad(commit('perf: fewer writes\n\nDesign: none, the same picture')), 0);
  assert.equal(bad(commit('perf: fewer writes\n\nDesign: none')), 1, 'no reason');
});
test('other files and commits from before the rule are left alone', () => {
  assert.equal(bad(commit('feat: a rule', { files: ['src/sim/rules.js', 'src/uint.js'] })), 0);
  assert.equal(bad(commit('feat: a button', { time: Date.parse(SINCE) - 1000 })), 0);
  for (const f of ['style.css', 'src/input/selection.js', 'src/journey/screens/hangar/view.js']) assert.equal(bad(commit('feat: x', { files: [f] })), 1, f);
});
test('a later commit can give the line a pushed one forgot', () => {
  const later = (line) => commit(`docs: the design\n\n${line}`, { files: [], hash: 'b'.repeat(40) });
  assert.equal(bad(commit('feat: a button'), later(`Design for aaaaaaaa: ${D.slice(0, 9)}`)), 0);
  assert.equal(bad(commit('feat: a button'), later('Design for aaaaaaaa: none, a typo in a comment')), 0);
  assert.equal(bad(commit('feat: a button'), later('Design for cccccccc: none, another one')), 1);
});
test('on a real repository: the design commit must come first', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'design-first-'));
  try {
    const g = (...a) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', ...a], { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], env: { ...process.env, GIT_AUTHOR_DATE: new Date(T).toISOString(), GIT_COMMITTER_DATE: new Date(T).toISOString() } }).trim();
    const put = (file, message) => { fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true }); fs.appendFileSync(path.join(dir, file), 'x\n'); g('add', '-A'); g('commit', '-qm', message); return g('rev-parse', 'HEAD'); };
    g('init', '-q'); put('README.md', 'start');
    assert.equal(checkBranch(dir), null, 'no origin/main');
    g('update-ref', 'refs/remotes/origin/main', 'HEAD');
    const design = put('art/brand-v2/a.txt', 'design: a button');
    put('src/ui/a.js', `feat: a button\n\nDesign: ${design.slice(0, 10)}`);
    assert.deepEqual(checkBranch(dir), []);
    const wrong = put('src/ui/b.js', `feat: b\n\nDesign: ${g('rev-parse', 'origin/main').slice(0, 10)}`);
    assert.deepEqual(checkBranch(dir).map((o) => o.hash), [wrong], 'that commit changes no design');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
test('this branch follows the rule', (t) => {
  const list = checkBranch(ROOT);
  if (list === null) return t.skip('no origin/main to compare with');
  assert.equal(list.length, 0, `\n${advice(list)}`);
});
