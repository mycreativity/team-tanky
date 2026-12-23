// The hourly check of alerts.js in a thread of its own, on a connection of its own: the battles in the server's thread never wait for it (#465).
import { parentPort, workerData } from 'node:worker_threads';
import { check } from './alerts.js';
import { openDb } from './db.js';

const db = openDb(workerData.url);
let answer;
try { answer = { open: await check(db) }; } catch (err) { answer = { error: { message: err.message, name: err.name, code: err.code, stack: err.stack } }; }
await db.close().catch(() => {});
parentPort.postMessage(answer);
