// Scheduled catch-up deploy (.forgejo/workflows/deploy.yml). Deploys the newest main commit whose
// `test` job succeeded when the live site runs something else. Same signed push event to Coolify
// as the deploy job in ci.yml. Environment: API (repo API base), TOKEN, LIVE_URL, WEBHOOK_SECRET,
// REPOSITORY, optional DRY_RUN=true (decide and print, send nothing).
import { createHmac } from 'node:crypto';
import { pickDeployCommit } from './pick_deploy_commit.js';

const { API, TOKEN, LIVE_URL, WEBHOOK_SECRET, REPOSITORY, DRY_RUN } = process.env;
const COOLIFY = 'http://192.168.0.11:8000/webhooks/source/gitea/events/manual';

async function get(url, parse) {
  const response = await fetch(url, { headers: { Authorization: `token ${TOKEN}` } });
  if (!response.ok) throw new Error(`${url} answered ${response.status}`);
  return parse(response);
}

const live = (await fetch(LIVE_URL, { cache: 'no-store' }).then((r) => {
  if (!r.ok) throw new Error(`${LIVE_URL} answered ${r.status}`);
  return r.text();
})).trim();
if (!/^[0-9a-f]{40}$/.test(live)) throw new Error(`live version is not a commit hash: ${live.slice(0, 60)}`);

const list = await get(`${API}/commits?sha=main&limit=30&stat=false&verification=false&files=false`, (r) => r.json());
const commits = list.map((c) => c.sha);
const statuses = {};
for (const sha of commits) {
  if (sha === live) break; // older commits are never candidates
  statuses[sha] = (await get(`${API}/commits/${sha}/status`, (r) => r.json())).statuses;
}

const { sha, reason } = pickDeployCommit({ commits, statuses, live });
console.log(`live ${live.slice(0, 7)}: ${reason}`);
if (!sha) process.exit(0);
if (DRY_RUN === 'true') {
  console.log(`dry run: would deploy ${sha}`);
  process.exit(0);
}

if (!WEBHOOK_SECRET) throw new Error('secret COOLIFY_WEBHOOK_SECRET is not set');
const body = JSON.stringify({ ref: 'refs/heads/main', after: sha, repository: { full_name: REPOSITORY } });
const signature = createHmac('sha256', WEBHOOK_SECRET).update(body).digest('hex');
const response = await fetch(COOLIFY, {
  method: 'POST',
  headers: {
    'Content-Type': 'application/json', // compared literally by Coolify
    'X-Gitea-Event': 'push',
    'X-Hub-Signature-256': `sha256=${signature}`,
  },
  body,
});
const text = await response.text();
console.log(response.status, text);
if (!response.ok || !text.includes('Deployment queued')) throw new Error('Coolify did not queue a deployment');
