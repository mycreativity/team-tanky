// Which commit of main should be deployed? Pure logic, used by tools/ci/deploy_main.js.
//
// Input: the newest commits of main (newest first), the commit statuses Forgejo holds per commit,
// and the commit the live site runs (version.txt). Output: the newest commit whose `test` job
// succeeded, or null when there is nothing to do.
//
// Only commits NEWER than the live one are considered, so the schedule never rolls the site back.
// A commit whose ci `deploy` job already ran (or runs) has been sent to Coolify, so it is left alone:
// asking twice would only queue a second build of the same commit.

export const TEST_CONTEXT = 'ci / test (push)';
export const DEPLOY_CONTEXT = 'ci / deploy (push)';
// Written by tools/ci/deploy_main.js on the commit it sent to Coolify (the schedule's own record).
export const CATCHUP_CONTEXT = 'deploy / catch-up';
const PENDING_DEPLOY_MS = 15 * 60000; // a ci deploy still pending after this is stuck
const CATCHUP_COOLDOWN_MS = 30 * 60000; // Coolify gets this long to build before we ask again

// The log of main (newest first, API commit objects) also holds the side-branch commits of merges.
// Those were tested on their branch, not as part of main, so only the first-parent line may be
// deployed: main's head, its first parent, and so on.
export function firstParentChain(log) {
  const bySha = new Map(log.map((c) => [c.sha, c]));
  const chain = [];
  for (let c = log[0]; c; c = bySha.get(c.parents?.[0]?.sha)) chain.push(c.sha);
  return chain;
}

const find = (statuses, context) => statuses?.find((s) => s.context === context) ?? null;
const age = (status, now) => now - Date.parse(status.updated_at ?? status.created_at);

export function pickDeployCommit({ commits, statuses, live, now = Date.now() }) {
  const liveIndex = commits.indexOf(live);
  const candidates = liveIndex === -1 ? commits : commits.slice(0, liveIndex);
  for (const sha of candidates) {
    if (find(statuses[sha], TEST_CONTEXT)?.status !== 'success') continue;
    const short = sha.slice(0, 7);
    const deploy = find(statuses[sha], DEPLOY_CONTEXT);
    // Forgejo reports a deploy job skipped by a cancelled run as state "success", description
    // "Has been skipped": that job never asked Coolify. A real success is trusted for the cooldown
    // only; if live is still older after it, Coolify's build did not land and we ask again.
    const asked = deploy?.status === 'success' && !/skipped|cancelled/i.test(deploy.description ?? '')
      && !(age(deploy, now) >= CATCHUP_COOLDOWN_MS);
    if (asked || (deploy?.status === 'pending' && age(deploy, now) < PENDING_DEPLOY_MS)) {
      return { sha: null, reason: `${short} is green, its ci deploy job already asked Coolify (${deploy.status})` };
    }
    const catchUp = find(statuses[sha], CATCHUP_CONTEXT);
    if ((catchUp?.status === 'success' || catchUp?.status === 'pending') && age(catchUp, now) < CATCHUP_COOLDOWN_MS) {
      return { sha: null, reason: `${short} is green, a catch-up deploy asked Coolify less than 30 minutes ago` };
    }
    return { sha, reason: `${short} is the newest green commit of main` };
  }
  return { sha: null, reason: liveIndex === -1 ? 'no green commit among the latest commits' : 'live is the newest green commit' };
}
