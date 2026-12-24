// Issue #32 R5: a page whose server is on another protocol reloads at most once a minute, and within that minute shows the
// stop "New version" with [Reload] (#492) instead of nothing.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fakeDom } from './helpers/fake_dom.js';
import { onOutdated, outdatedReload, OUTDATED_KEY } from '../src/net/outdated.js';

const store = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v) }; };

test('the first outdated reloads; a second within the minute shows "New version" with a working [Reload]; after it, reloads again', () => {
  const storage = store();
  const { doc } = fakeDom();
  globalThis.document = doc; // ui/steel.js plate()
  const page = doc.getElementById('message');
  page.hidden = true;
  let reloads = 0;
  const reload = () => { reloads++; };
  assert.equal(onOutdated({ storage, nowMs: 1_000_000, doc, reload }), 'reload');
  assert.equal(reloads, 1);
  assert.equal(page.hidden, true);
  assert.equal(onOutdated({ storage, nowMs: 1_030_000, doc, reload }), 'stop');
  assert.equal(reloads, 1, 'no reload loop');
  assert.equal(page.hidden, false, 'a visible state, not nothing');
  assert.equal(page.getAttribute('role'), 'alert');
  assert.equal(page.find('stop-head').textContent, 'New version');
  assert.equal(page.find('stop-button').find('bs-plate-label').textContent, 'Reload');
  page.find('stop-button').click();
  assert.equal(reloads, 2, 'the button reloads');
  onOutdated({ storage, nowMs: 1_040_000, doc, reload });
  assert.equal(page.children.filter((c) => c.classList.contains('stop-button')).length, 1, 'one button, not one per call');
  assert.equal(onOutdated({ storage, nowMs: 1_100_001, doc, reload }), 'reload');
});

test('without storage (private mode) it reloads', () => {
  assert.equal(outdatedReload(null, 1_000_000), true);
  const throwing = { getItem() { throw new Error('no'); }, setItem() { throw new Error('no'); } };
  assert.equal(outdatedReload(throwing, 1_000_000), true);
  assert.equal(OUTDATED_KEY, 'wolfram.outdatedReload');
});
