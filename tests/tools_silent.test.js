// The measuring tools play battles nobody listens to: nothing of them reaches the speakers (#423).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';

const TOOLS = new URL('../tools/', import.meta.url);

test('every tool that starts a headless Chrome starts it without sound', () => {
  const files = readdirSync(TOOLS, { recursive: true }).map(String).filter((f) => /\.m?js$/.test(f));
  const starts = files.filter((f) => readFileSync(new URL(f, TOOLS), 'utf8').includes("'--headless=new'"));
  assert.ok(starts.length >= 5);
  for (const f of starts) assert.ok(readFileSync(new URL(f, TOOLS), 'utf8').includes("'--mute-audio'"), f);
});

test('the WebKit window: what goes to the speakers passes a gain of 0, the rest is connected as asked', () => {
  const links = [];
  class AudioNode { connect(to) { links.push([this, to]); return to; } }
  class AudioDestinationNode extends AudioNode {}
  const page = readFileSync(new URL('webkit/page.js', TOOLS), 'utf8'), at = page.indexOf('  const Audio = window.AudioNode'), part = page.slice(at, page.indexOf('\n  };\n', at) + 5);
  new Function('window', 'AudioDestinationNode', part)({ AudioNode }, AudioDestinationNode);
  const speakers = new AudioDestinationNode(), gains = [], a = new AudioNode(), b = new AudioNode();
  speakers.context = { createGain() { const g = new AudioNode(); g.gain = { value: 1 }; gains.push(g); return g; } };
  a.connect(b); assert.equal(b.connect(speakers), speakers); a.connect(speakers);
  assert.deepEqual(gains.map((g) => g.gain.value), [0]);
  assert.deepEqual(links, [[a, b], [gains[0], speakers], [b, gains[0]], [a, gains[0]]]);
});
