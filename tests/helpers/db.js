// A PostgreSQL of its own for the tests (#333): TEST_DATABASE_URL, or the local container of the README. Every test gets a schema of its own.
import crypto from 'node:crypto';
import net from 'node:net';
import pg from 'pg';
import { openDb } from '../../server/db.js';

const BASE = process.env.TEST_DATABASE_URL || 'postgres://postgres:test@127.0.0.1:55433/tanky_test';
if (!new URL(BASE).pathname.endsWith('_test')) throw new Error('TEST_DATABASE_URL must name a database that ends in _test: never the live one');

async function admin(sql) {
  const client = new pg.Client({ connectionString: BASE, connectionTimeoutMillis: 5000 });
  try { await client.connect(); } catch (err) { throw new Error(`The tests need a PostgreSQL (README, Tests): ${err.message || err.code}`); }
  try { await client.query(sql); } finally { await client.end(); }
}

/** An empty schema until the test `t` is over: {url, open(opts)}; what was opened is closed then. */
export async function testSchema(t) {
  const name = `t_${crypto.randomBytes(8).toString('hex')}`, open = [];
  await admin(`CREATE SCHEMA ${name}`);
  t.after(async () => { for (const db of open) await db.close(); await admin(`DROP SCHEMA ${name} CASCADE`); });
  const url = `${BASE}?options=${encodeURIComponent(`-c search_path=${name}`)}`;
  return { name, url, open: (opts) => { const db = openDb(url, opts); open.push(db); return db; } };
}

/** An open database for the test `t`. */
export const testDb = async (t, opts) => (await testSchema(t)).open(opts);

/** `url` through a wire that can be cut (the database is gone) and mended: {url, cut(), mend()}. */
export async function cable(t, url) {
  const to = new URL(url), ends = new Set();
  const server = net.createServer((near) => {
    const far = net.connect(Number(to.port || 5432), to.hostname);
    for (const [x, y] of [[near, far], [far, near]]) { ends.add(x); x.pipe(y); x.on('error', () => {}); x.on('close', () => { ends.delete(x); y.destroy(); }); }
  });
  const listen = (port) => new Promise((resolve) => server.listen(port, '127.0.0.1', resolve));
  const cut = async () => { if (!server.listening) return; const closed = new Promise((r) => server.close(r)); for (const e of ends) e.destroy(); await closed; };
  await listen(0);
  const { port } = server.address(), through = new URL(url);
  Object.assign(through, { hostname: '127.0.0.1', port: String(port) });
  t.after(cut);
  return { url: through.href, cut, mend: () => listen(port) };
}
