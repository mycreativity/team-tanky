// The catch-up deploy picks the newest green main commit and never an untested, red or older one.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pickDeployCommit, TEST_CONTEXT, DEPLOY_CONTEXT } from '../tools/ci/pick_deploy_commit.js';

const sha = (n) => String(n).padStart(40, '0');
const st = (context, status) => ({ context, status });
const green = [st(TEST_CONTEXT, 'success')];

test('deploys the newest green commit when live is older', () => {
  const commits = [sha(4), sha(3), sha(2), sha(1)];
  const statuses = { [sha(4)]: [st(TEST_CONTEXT, 'pending')], [sha(3)]: [st(TEST_CONTEXT, 'failure')], [sha(2)]: green };
  assert.equal(pickDeployCommit({ commits, statuses, live: sha(1) }).sha, sha(2));
});

test('cancelled or missing test runs are never deployed', () => {
  const commits = [sha(3), sha(2), sha(1)];
  const statuses = { [sha(3)]: [st(TEST_CONTEXT, 'cancelled')], [sha(2)]: [] };
  assert.equal(pickDeployCommit({ commits, statuses, live: sha(1) }).sha, null);
});

test('a red head leaves the last green commit live', () => {
  const commits = [sha(3), sha(2)];
  const statuses = { [sha(3)]: [st(TEST_CONTEXT, 'failure')] };
  assert.equal(pickDeployCommit({ commits, statuses, live: sha(2) }).sha, null);
});

test('never rolls back to a green commit older than live', () => {
  const commits = [sha(3), sha(2), sha(1)];
  const statuses = { [sha(3)]: [st(TEST_CONTEXT, 'failure')], [sha(2)]: green, [sha(1)]: green };
  assert.equal(pickDeployCommit({ commits, statuses, live: sha(2) }).sha, null);
});

test('leaves a commit alone whose ci deploy job already asked Coolify', () => {
  const commits = [sha(2), sha(1)];
  for (const d of ['success', 'pending']) {
    const statuses = { [sha(2)]: [...green, st(DEPLOY_CONTEXT, d)] };
    assert.equal(pickDeployCommit({ commits, statuses, live: sha(1) }).sha, null, d);
  }
});

test('retries a commit whose ci deploy job failed or was skipped', () => {
  const commits = [sha(2), sha(1)];
  for (const d of ['failure', 'skipped', 'cancelled']) {
    const statuses = { [sha(2)]: [...green, st(DEPLOY_CONTEXT, d)] };
    assert.equal(pickDeployCommit({ commits, statuses, live: sha(1) }).sha, sha(2), d);
  }
});

test('live outside the window: newest green of the window', () => {
  const commits = [sha(3), sha(2)];
  const statuses = { [sha(3)]: [st(TEST_CONTEXT, 'failure')], [sha(2)]: green };
  assert.equal(pickDeployCommit({ commits, statuses, live: sha(99) }).sha, sha(2));
});
