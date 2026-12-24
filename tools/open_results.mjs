#!/usr/bin/env node
// Opens the results that the server could not store before it stopped (#464): it writes them sealed to its log, as they hold players.
//   docker logs <container> 2>&1 | ADMIN_TOKEN=... node tools/open_results.mjs     prints each list of results as JSON, one per line
import { createInterface } from 'node:readline';
import { open } from '../server/seal.js';

if (!process.env.ADMIN_TOKEN) { console.error('Set ADMIN_TOKEN: the token the server ran with.'); process.exit(1); }
for await (const line of createInterface({ input: process.stdin })) {
  const word = /lost unless put back by hand \(node tools\/open_results\.mjs\): ([\w-]+)/.exec(line)?.[1];
  if (!word) continue;
  try { console.log(open(word, process.env.ADMIN_TOKEN)); } catch { console.error('One line was sealed with another token.'); process.exitCode = 1; }
}
