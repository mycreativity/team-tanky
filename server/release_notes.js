// What was in a release (#465): the commits between two of them, from Forgejo. Only when the server has a token that may read the repository
// (FORGEJO_TOKEN, README); without it the page links to Forgejo instead. Asked when the owner opens a release, never in a battle, and kept.
const REPO = 'https://git.home.mycreativity.nl/api/v1/repos/mycreativity/team-tanky';
const WAIT_MS = 4000, KEPT = 50;
const kept = new Map(); // 'from...to' -> notes

/** {commits: n, lines: [{issue, title}]} of `to`, or null when it is not known. */
export async function notesOf(from, to, { token = process.env.FORGEJO_TOKEN, fetchFn = fetch } = {}) {
  if (!token || ![from, to].every((x) => /^[0-9a-f]{7,40}$/.test(x))) return null;
  const key = `${from}...${to}`;
  if (kept.has(key)) return kept.get(key);
  try {
    const r = await fetchFn(`${REPO}/compare/${key}`, { headers: { Authorization: `token ${token}` }, signal: AbortSignal.timeout(WAIT_MS) });
    if (!r.ok) return null;
    const notes = linesOf((await r.json()).commits ?? []);
    if (kept.size >= KEPT) kept.delete(kept.keys().next().value);
    kept.set(key, notes);
    return notes;
  } catch { return null; }
}

/** One line an issue, with the first words said of it: "feat(#453): the rank road" -> {issue: 453, title: 'The rank road'}. */
export function linesOf(commits) {
  const of = new Map();
  for (const c of commits) {
    const m = /^\w+\(([^)]*#\d+[^)]*)\)!?:\s*(.+)/.exec(String(c?.commit?.message ?? '').split('\n')[0]);
    if (m) for (const [, n] of m[1].matchAll(/#(\d+)/g)) if (!of.has(n)) of.set(n, m[2]);
  }
  return { commits: commits.length, lines: [...of].map(([n, title]) => ({ issue: Number(n), title: (title[0].toUpperCase() + title.slice(1)).slice(0, 160) })) };
}
