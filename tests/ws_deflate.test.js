// Issue #134: snaps go over the wire deflated with context takeover (server/ws_deflate.js). Over a real WebSocket the page's
// side reads the same messages and the same decoded tank states as without compression, in about half the bytes of a fresh
// deflate per message.

import './helpers/old_opening.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import { WebSocket, WebSocketServer } from 'ws';
import { buildNavGrid } from '../src/world/navgrid.js';
import { createTank } from '../src/sim/drive.js';
import { drainEvents, orderMove, stepMatch } from '../src/sim/match.js';
import { createKnown, decodeSnap, encodeFull, encodeSnap } from '../src/net/protocol.js';
import { createFogMemory } from '../src/sim/fog_memory.js';
import { fixtureLevel } from '../tools/level_fixture.js';
import { WS_DEFLATE } from '../server/ws_deflate.js';
import { hqMatch } from './helpers/hq.js';

const level = fixtureLevel();

/** A server on a free port sending `messages`, and a client that has read them all: {got, bytes, extensions}. On 127.0.0.1 only: on all
 *  addresses the system may give a port that something else has on 127.0.0.1, and then the client waits for ever for the test database (#392). */
async function roundTrip(messages) {
  const wss = new WebSocketServer({ port: 0, host: '127.0.0.1', perMessageDeflate: { ...WS_DEFLATE } });
  await new Promise((r) => wss.on('listening', r));
  wss.on('connection', (ws) => { for (const m of messages) ws.send(m); });
  const ws = new WebSocket(`ws://127.0.0.1:${wss.address().port}`);
  const got = [];
  const done = new Promise((resolve, reject) => {
    ws.on('message', (d) => { got.push(d.toString('utf8')); if (got.length === messages.length) resolve(); });
    ws.on('error', reject);
  });
  await done;
  const out = { got, bytes: ws._socket.bytesRead, extensions: ws.extensions };
  ws.close();
  await new Promise((r) => wss.close(r));
  return out;
}

test('a snap sequence over a real WebSocket arrives whole and decodes to the same tank states, in fewer bytes', async () => {
  const nav = buildNavGrid(level);
  const m = hqMatch(level, nav, { mode: 'sandbox', seed: 1 });
  m.tanks = [];
  for (const side of [0, 1]) {
    for (let i = 0; i < 12; i++) m.tanks.push(createTank({ id: m.nextId++, side, kind: i % 3 === 2 ? 'heavy' : 'light', x: 215 + side * 50, z: 100 + i * 6, heading: side ? Math.PI : 0 }));
    orderMove(m, side, m.tanks.filter((t) => t.side === side).map((t) => t.id), 265 - side * 50, 140);
  }
  const mem = createFogMemory(0), known = createKnown();
  const sent = [], expected = [];
  let events = [], stamps = 0;
  sent.push(JSON.stringify(encodeFull(m, 0, 'playing', null, mem, { known })));
  for (let i = 0; i < 90; i++) {
    stepMatch(m);
    events.push(...drainEvents(m));
    if (i % 2 === 1) {
      mem.update(m);
      const snap = encodeSnap(m, events, stamps, 0, mem, known);
      stamps = mem.tracks.count;
      mem.settle();
      events = [];
      const json = JSON.stringify(snap);
      sent.push(json);
      expected.push(decodeSnap(JSON.parse(json)).tanks);
    }
  }
  assert.ok(expected.some((tanks) => tanks.length > 0), 'the sequence has tanks');
  const { got, bytes, extensions } = await roundTrip(sent);
  assert.match(extensions, /permessage-deflate/, 'deflate was negotiated');
  assert.doesNotMatch(extensions, /server_no_context_takeover/, 'the server keeps its window between messages');
  assert.deepEqual(got, sent, 'every message arrives byte for byte');
  assert.deepEqual(got.slice(1).map((j) => decodeSnap(JSON.parse(j)).tanks), expected);
  const raw = sent.reduce((a, j) => a + Buffer.byteLength(j), 0);
  const fresh = sent.reduce((a, j) => a + zlib.deflateRawSync(j).length, 0);
  assert.ok(bytes < raw, `deflated on the wire: ${bytes} of ${raw}`);
  assert.ok(bytes <= fresh, `context takeover is no bigger than a fresh deflate per message: ${bytes} of ${fresh}`);
});
