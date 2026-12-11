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

const stateOf = (statuses, context) => statuses?.find((s) => s.context === context)?.status ?? null;

export function pickDeployCommit({ commits, statuses, live }) {
  const liveIndex = commits.indexOf(live);
  const candidates = liveIndex === -1 ? commits : commits.slice(0, liveIndex);
  for (const sha of candidates) {
    if (stateOf(statuses[sha], TEST_CONTEXT) !== 'success') continue;
    const deploy = stateOf(statuses[sha], DEPLOY_CONTEXT);
    if (deploy === 'success' || deploy === 'pending') {
      return { sha: null, reason: `${sha.slice(0, 7)} is green, its ci deploy job already asked Coolify (${deploy})` };
    }
    return { sha, reason: `${sha.slice(0, 7)} is the newest green commit of main` };
  }
  return { sha: null, reason: liveIndex === -1 ? 'no green commit among the latest commits' : 'live is the newest green commit' };
}
