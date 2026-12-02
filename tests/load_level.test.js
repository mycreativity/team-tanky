// The page's level loader (src/level/load_level.js) on the real test_patch folder, with a
// fetch that reads from disk, and on broken copies of it: every failure is a clear message.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadLevel } from '../src/level/load_level.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** A fetch over the repository folder; `change(file, bytes)` may alter or drop (null) a file. */
function diskFetch(change = (file, bytes) => bytes) {
  return async (url) => {
    const file = path.join(ROOT, url);
    let bytes = fs.existsSync(file) ? new Uint8Array(fs.readFileSync(file)) : null;
    bytes = bytes && change(path.basename(file), bytes);
    if (!bytes) return new Response('File not found', { status: 404, statusText: 'File not found' });
    return new Response(bytes, { status: 200 });
  };
}

test('loadLevel reads test_patch the way the page does', async () => {
  const level = await loadLevel('test_patch', { fetch: diskFetch() });
  assert.equal(level.name, 'test_patch');
  assert.equal(level.height.data.length, level.height.nx * level.height.nz);
  assert.equal(level.bake.data.length, level.bake.nx * level.bake.nz * 4);
  assert.ok(level.props.length > 0);
});

test('a level that does not exist: "Could not load level <name>: ..."', async () => {
  await assert.rejects(loadLevel('nope', { fetch: diskFetch() }), /^Error: Could not load level nope: level\.json: HTTP 404/);
});

test('a network failure: "Could not load level <name>: ..."', async () => {
  const fetch = async () => { throw new TypeError('Failed to fetch'); };
  await assert.rejects(loadLevel('test_patch', { fetch, retryDelay: 0 }), /^Error: Could not load level test_patch: level\.json: Failed to fetch/);
});

test('one dropped connection is tried again', async () => {
  const disk = diskFetch();
  let failed = false;
  const fetch = async (url) => {
    if (!failed && url.endsWith('props.json')) { failed = true; throw new TypeError('Failed to fetch'); }
    return disk(url);
  };
  const level = await loadLevel('test_patch', { fetch });
  assert.ok(failed);
  assert.ok(level.props.length > 0);
});

test('a missing file named by level.json: "Could not load level <name>: <file>: ..."', async () => {
  const fetch = diskFetch((file, bytes) => (file === 'bake.png' ? null : bytes));
  await assert.rejects(loadLevel('test_patch', { fetch }), /^Error: Could not load level test_patch: bake\.png: HTTP 404/);
});

test('a truncated height file: "Invalid level: ..."', async () => {
  const fetch = diskFetch((file, bytes) => (file === 'height.u16' ? bytes.subarray(0, bytes.length - 100) : bytes));
  await assert.rejects(loadLevel('test_patch', { fetch }), /^Error: Invalid level: height\.u16 has \d+ bytes, expected/);
});

test('a broken PNG: "Invalid level: <file>: ..."', async () => {
  const fetch = diskFetch((file, bytes) => (file === 'ground_a.png' ? bytes.subarray(0, 60) : bytes));
  await assert.rejects(loadLevel('test_patch', { fetch }), /^Error: Invalid level: ground_a\.png: Unsupported PNG/);
});

test('malformed level.json and props.json: "Invalid level: ..."', async () => {
  const badMeta = diskFetch((file, bytes) => (file === 'level.json' ? bytes.subarray(0, 40) : bytes));
  await assert.rejects(loadLevel('test_patch', { fetch: badMeta }), /^Error: Invalid level: level\.json is not JSON/);
  const badProps = diskFetch((file, bytes) => (file === 'props.json' ? new TextEncoder().encode('{"props": [') : bytes));
  await assert.rejects(loadLevel('test_patch', { fetch: badProps }), /^Error: Invalid level: props\.json is not JSON/);
});

test('a download that breaks off after the headers: "Could not load level <name>: <file>: ..."', async () => {
  const disk = diskFetch();
  const fetch = async (url) => {
    if (!url.endsWith('ground_b.png')) return disk(url);
    const stream = new ReadableStream({
      start(controller) {
        controller.enqueue(new Uint8Array([137, 80, 78, 71]));
        controller.error(new TypeError('network error'));
      },
    });
    return new Response(stream, { status: 200 });
  };
  await assert.rejects(loadLevel('test_patch', { fetch }), /^Error: Could not load level test_patch: ground_b\.png: network error/);
});

test('level names other than letters, digits, "_" and "-" are refused before anything is fetched', async () => {
  let fetched = 0;
  const fetch = async () => { fetched++; return new Response('', { status: 404 }); };
  for (const name of ['../shots/x', 'a/b', '..', 'a\\b', 'x..y', 'a b', 'x.json', '%2e%2e']) {
    await assert.rejects(loadLevel(name, { fetch }), (err) => err.message === `Could not load level ${name}: not a level name`);
  }
  assert.equal(fetched, 0);
});
