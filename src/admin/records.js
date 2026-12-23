// The game log and the speed records for the pages Overview, Balance and Speed (#462): read once, kept for a minute.
const KEEP = 60000;
const list = (v) => (Array.isArray(v) ? v.filter((x) => x && typeof x === 'object') : []);
const kept = new Map(); // path -> {at, out}

async function get(ctx, path, shape, fresh) {
  const old = kept.get(path);
  if (!fresh && old && Date.now() - old.at < KEEP) return old.out;
  const r = await ctx.call(path), out = { status: r.status, data: r.ok ? shape(r.data) : null };
  if (r.ok) kept.set(path, { at: Date.now(), out });
  return out;
}
/** {status, data: the games, oldest first | null}. */
export const readGames = (ctx, fresh = false) => get(ctx, '/admin/api/games?dash', (d) => list(d.games), fresh);
/** {status, data: {speeds, hangar (the newest 50, whole), all, allHangar (slim)} | null}. */
export const readSpeeds = (ctx, fresh = false) => get(ctx, '/admin/api/speeds?all', (d) => Object.fromEntries(['speeds', 'hangar', 'all', 'allHangar'].map((k) => [k, list(d[k])])), fresh);
/** After signing out nothing stays in memory. */
export const forgetRecords = () => kept.clear();
export const MODE = { person: 'online', 'stand-in': 'auto-bot', computer: 'computer' };
/** The choice "Level" from the records: ['all', 'All'], then every level there is. */
export const levelsOf = (...lists) => [['all', 'All'], ...[...new Set(lists.flat().map((x) => x.level).filter((l) => typeof l === 'string' && l))].sort().reverse().map((l) => [l, l])];
