// Five invented players and their battles, for the tests of the control room (#461, #462, #463).
import { createNumbers } from '../../server/admin_numbers.js';
import { createPlayers } from '../../server/journey/players.js';
import { catalogOf } from '../../src/journey/data/progress.js';
import { testDb } from './db.js';

export const TODAY = Date.UTC(2026, 11, 23, 17, 0, 0); // a Wednesday
const at = (daysAgo, hour = 12) => new Date(Date.UTC(2026, 11, 23 - daysAgo, hour, 0, 0));
/**
 * Ann (joined 40 days ago): 12 battles, the last today. Bob (20 days ago, by Ann's link): 3 battles, lost all, left the last, 16 days ago.
 * Cas (5 days ago): 1 battle on the day, one 2 days ago. Dee (today): nothing yet. Eve (30 days ago): 10 battles, the last 9 days ago.
 */
export async function world(t, { evil = null } = {}) {
  const db = await testDb(t), players = createPlayers(db), id = {};
  const points = catalogOf().ranks.map((r) => r.points);
  const join = async (name, daysAgo, { rp = 0, battles = 0, won = 0, by = null } = {}) => {
    id[name] = (await players.create({ token: `secret_token_of_${name}_`.padEnd(24, 'x'), name, setup: 'done' })).player.id;
    await db.query('UPDATE players SET created = $2, rp = $3, battles = $4, won = $5, invited_by = $6 WHERE id = $1', [id[name], at(daysAgo, 8), rp, battles, won, by && id[by]]);
  };
  await join('Ann', 40, { rp: points[2], battles: 12, won: 9 }); await join('Bob', 20, { battles: 3, by: 'Ann' }); await join('Cas', 5, { battles: 2, won: 1 }); await join('Dee', 0); await join('Eve', 30, { rp: points[1], battles: 10, won: 5 });
  let n = 0;
  /** One battle: sides [name or null, name or null], who won (0, 1, null). */
  const fight = async (daysAgo, sides, winner, { how = 'buildings', secs = 480, hour = 12, direct = false, waited = null, level = 'valley_04', slow = null } = {}) => {
    const battle = `battle_${++n}`, mode = sides.includes(null) ? 'auto-bot' : 'online', when = at(daysAgo, hour);
    await db.query('INSERT INTO games (ended, record, battle, release, rules) VALUES ($1, $2, $3, $4, 3)', [when, JSON.stringify({ level, mode, duration: secs, winner, reason: { buildings: 'base', time: 'damage' }[how] ?? how, sides: sides.map((s, i) => ({ player: s ? 'human' : 'bot', bought: { light: 2, heavy: i }, extensionAt: 20 + i * 10 })) }), battle, daysAgo > 3 ? 'aaaaaaa' : 'bbbbbbb']);
    for (const [side, name] of sides.entries()) if (name) {
      await db.query('INSERT INTO plays (player, battle, at, side, vs, outcome, reason, seconds, waited, direct, rp, points) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, 5)',
        [id[name], battle, when, side, mode === 'online' ? 'person' : 'stand-in', winner === null ? 'draw' : winner === side ? 'win' : 'loss', how, secs, waited, direct, name === 'Ann' ? points[2] : 0]);
      if (slow) await db.query("INSERT INTO speeds (battle, side, at, level, fps, under30, record) VALUES ($1, $2, $3, $4, 50, $5, $6)", [battle, side, when, level, slow, JSON.stringify({ speed: { fps: 50, secs: 100, under30: slow }, device: { system: name === 'Ann' ? 'iOS' : 'Android', model: 'X' } })]);
    }
    return battle;
  };
  for (const d of [19, 18]) await fight(d, ['Ann', 'Bob'], 0, { slow: 1 });
  await fight(16, ['Ann', 'Bob'], 0, { how: 'left', secs: 90, slow: 7, waited: 40 });
  for (let i = 0; i < 9; i++) await fight(17 - i, ['Eve', null], 1, { hour: 20 });
  await fight(9, ['Eve', null], 0, { hour: 19, how: 'time', secs: 600 });
  await fight(5, ['Cas', null], 0, { hour: 10 });
  await fight(2, ['Cas', 'Ann'], 1, { hour: 19, secs: 300, direct: true });
  await fight(0, ['Ann', null], null, { hour: 14, how: 'time', secs: 600, level: 'valley_03' });
  if (evil) { await db.query('UPDATE players SET name = $1', [evil]); await db.query("UPDATE games SET record = record || $1 WHERE true", [JSON.stringify({ level: evil, seed: 5 })]); }
  await db.query('INSERT INTO friends (player, friend, since) VALUES ($1, $2, $3), ($2, $1, $3)', [id.Ann, id.Bob, at(20)]);
  for (const [name, d, what, k] of [['Ann', 21, 'shared', 4], ['Bob', 20, 'accepted', 1], ['Ann', 2, 'challenge', 3], ['Ann', 45, 'shared', 9]]) await db.query('INSERT INTO player_days VALUES ($1, $2, $3, $4)', [id[name], at(d).toISOString().slice(0, 10), what, k]);
  await db.query('INSERT INTO releases (id, at) SELECT release, min(ended) FROM games WHERE release IS NOT NULL GROUP BY release');
  await db.query("INSERT INTO day_counts VALUES ('2026-12-03', 'link.opened', 2)");
  return { db, id, points, fight, numbers: createNumbers(db, { catalog: () => catalogOf(), now: () => TODAY, release: 'bbbbbbb' }) };
}

