// The catch-up deploy picks the newest green main commit and never an untested, red or older one.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pickDeployCommit, firstParentChain, TEST_CONTEXT, DEPLOY_CONTEXT, CATCHUP_CONTEXT } from '../tools/ci/pick_deploy_commit.js';

const sha = (n) => String(n).padStart(40, '0');
const st = (context, status) => ({ context, status });
const green = [st(TEST_CONTEXT, 'success')];
const NOW = Date.parse('2026-12-11T12:00:00Z');
const ago = (min, context, status) => ({ context, status, updated_at: new Date(NOW - min * 60000).toISOString() });
const pick = (args) => pickDeployCommit({ now: NOW, ...args });

test('deploys the newest green commit when live is older', () => {
  const commits = [sha(4), sha(3), sha(2), sha(1)];
  const statuses = { [sha(4)]: [st(TEST_CONTEXT, 'pending')], [sha(3)]: [st(TEST_CONTEXT, 'failure')], [sha(2)]: green };
  assert.equal(pick({ commits, statuses, live: sha(1) }).sha, sha(2));
});

test('cancelled or missing test runs are never deployed', () => {
  const commits = [sha(3), sha(2), sha(1)];
  const statuses = { [sha(3)]: [st(TEST_CONTEXT, 'cancelled')], [sha(2)]: [] };
  assert.equal(pick({ commits, statuses, live: sha(1) }).sha, null);
});

test('a red head leaves the last green commit live', () => {
  const commits = [sha(3), sha(2)];
  const statuses = { [sha(3)]: [st(TEST_CONTEXT, 'failure')] };
  assert.equal(pick({ commits, statuses, live: sha(2) }).sha, null);
});

test('never rolls back to a green commit older than live', () => {
  const commits = [sha(3), sha(2), sha(1)];
  const statuses = { [sha(3)]: [st(TEST_CONTEXT, 'failure')], [sha(2)]: green, [sha(1)]: green };
  assert.equal(pick({ commits, statuses, live: sha(2) }).sha, null);
});

test('leaves a commit alone whose ci deploy job already asked Coolify', () => {
  const commits = [sha(2), sha(1)];
  for (const d of ['success', 'pending']) {
    const statuses = { [sha(2)]: [...green, ago(1, DEPLOY_CONTEXT, d)] };
    assert.equal(pick({ commits, statuses, live: sha(1) }).sha, null, d);
  }
});

test('retries a commit whose ci deploy job failed or was skipped', () => {
  const commits = [sha(2), sha(1)];
  for (const d of ['failure', 'skipped', 'cancelled']) {
    const statuses = { [sha(2)]: [...green, st(DEPLOY_CONTEXT, d)] };
    assert.equal(pick({ commits, statuses, live: sha(1) }).sha, sha(2), d);
  }
});

test('a ci deploy job skipped because a newer push cancelled the run is retried (Forgejo marks it success)', () => {
  // Seen on 50ba5cc, 2026-12-11: `ci / deploy (push)` success, description "Has been skipped".
  const commits = [sha(2), sha(1)];
  const skipped = { ...ago(1, DEPLOY_CONTEXT, 'success'), description: 'Has been skipped' };
  const statuses = { [sha(2)]: [...green, skipped] };
  assert.equal(pick({ commits, statuses, live: sha(1) }).sha, sha(2));
});

test('a ci deploy that succeeded over 30 minutes ago while live is still older is retried', () => {
  const commits = [sha(2), sha(1)];
  const old = { ...ago(31, DEPLOY_CONTEXT, 'success'), description: 'Successful in 1s' };
  const statuses = { [sha(2)]: [...green, old] };
  assert.equal(pick({ commits, statuses, live: sha(1) }).sha, sha(2));
});

test('live outside the window: newest green of the window', () => {
  const commits = [sha(3), sha(2)];
  const statuses = { [sha(3)]: [st(TEST_CONTEXT, 'failure')], [sha(2)]: green };
  assert.equal(pick({ commits, statuses, live: sha(99) }).sha, sha(2));
});

test('first-parent chain skips the side commits of a merge', () => {
  // main: M (merge of B into A) -> A -> Z; B is a side commit whose parent is Z.
  const log = [
    { sha: 'M', parents: [{ sha: 'A' }, { sha: 'B' }] },
    { sha: 'B', parents: [{ sha: 'Z' }] },
    { sha: 'A', parents: [{ sha: 'Z' }] },
    { sha: 'Z', parents: [] },
  ];
  assert.deepEqual(firstParentChain(log), ['M', 'A', 'Z']);
});

test('a green side commit is not deployed while its merge is still testing', () => {
  const log = [
    { sha: 'M', parents: [{ sha: 'A' }, { sha: 'B' }] },
    { sha: 'B', parents: [{ sha: 'Z' }] },
    { sha: 'A', parents: [{ sha: 'Z' }] },
    { sha: 'Z', parents: [] },
  ];
  const statuses = { M: [st(TEST_CONTEXT, 'pending')], B: green, A: green };
  const r = pick({ commits: firstParentChain(log), statuses, live: 'Z' });
  assert.equal(r.sha, 'A');
  const red = { M: [st(TEST_CONTEXT, 'failure')], B: green, A: [] };
  assert.equal(pick({ commits: firstParentChain(log), statuses: red, live: 'Z' }).sha, null);
});

test('a recent catch-up status blocks a repeat, an old one allows a retry', () => {
  const commits = [sha(2), sha(1)];
  for (const status of ['success', 'pending']) {
    const fresh = { [sha(2)]: [...green, ago(10, CATCHUP_CONTEXT, status)] };
    assert.equal(pick({ commits, statuses: fresh, live: sha(1) }).sha, null, status);
    const old = { [sha(2)]: [...green, ago(45, CATCHUP_CONTEXT, status)] };
    assert.equal(pick({ commits, statuses: old, live: sha(1) }).sha, sha(2), status);
  }
  const failed = { [sha(2)]: [...green, ago(1, CATCHUP_CONTEXT, 'failure')] };
  assert.equal(pick({ commits, statuses: failed, live: sha(1) }).sha, sha(2));
});

test('a ci deploy stuck at pending blocks only for 15 minutes', () => {
  const commits = [sha(2), sha(1)];
  const fresh = { [sha(2)]: [...green, ago(5, DEPLOY_CONTEXT, 'pending')] };
  assert.equal(pick({ commits, statuses: fresh, live: sha(1) }).sha, null);
  const stuck = { [sha(2)]: [...green, ago(20, DEPLOY_CONTEXT, 'pending')] };
  assert.equal(pick({ commits, statuses: stuck, live: sha(1) }).sha, sha(2));
});
