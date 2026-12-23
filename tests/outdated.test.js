// Issue #32 R5: a page whose server is on another protocol reloads at most once a minute, and within that minute shows a visible
// "New version" line with [Reload] instead of nothing.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { onOutdated, outdatedReload, OUTDATED_KEY, NOTICE_ID } from '../src/net/outdated.js';

function fakeDoc() {
  const byId = new Map();
  const make = (tag) => {
    const el = { tag, children: [], attrs: {}, textContent: '', setAttribute(k, v) { this.attrs[k] = v; }, append(...c) { this.children.push(...c); for (const x of c) if (x.id) byId.set(x.id, x); } };
    return el;
  };
  const body = make('body');
  return { body, createElement: make, getElementById: (id) => byId.get(id) ?? null };
}
const store = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v) }; };

test('the first outdated reloads; a second within the minute shows "New version" with a working [Reload]; after it, reloads again', () => {
  const storage = store();
  const doc = fakeDoc();
  let reloads = 0;
  const reload = () => { reloads++; };
  assert.equal(onOutdated({ storage, nowMs: 1_000_000, doc, reload }), 'reload');
  assert.equal(reloads, 1);
  assert.equal(doc.getElementById(NOTICE_ID), null);
  assert.equal(onOutdated({ storage, nowMs: 1_030_000, doc, reload }), 'notice');
  assert.equal(reloads, 1, 'no reload loop');
  const el = doc.getElementById(NOTICE_ID);
  assert.ok(el, 'a visible state, not nothing');
  assert.equal(el.attrs.role, 'alert');
  assert.equal(el.children[0].textContent, 'New version');
  const button = el.children[1];
  assert.equal(button.textContent, 'Reload');
  button.onclick();
  assert.equal(reloads, 2, 'the button reloads');
  onOutdated({ storage, nowMs: 1_040_000, doc, reload });
  assert.equal(doc.body.children.length, 1, 'one notice, not one per call');
  assert.equal(onOutdated({ storage, nowMs: 1_100_001, doc, reload }), 'reload');
});

test('without storage (private mode) it reloads', () => {
  assert.equal(outdatedReload(null, 1_000_000), true);
  const throwing = { getItem() { throw new Error('no'); }, setItem() { throw new Error('no'); } };
  assert.equal(outdatedReload(throwing, 1_000_000), true);
  assert.equal(OUTDATED_KEY, 'wolfram.outdatedReload');
});
