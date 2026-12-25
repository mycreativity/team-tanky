// J09 taken away before the trip goes home (#505): J07 is kept under the card (#279) and has no way back of its own, so it must never be what is left.
// The real router, result flow and store on a browser's history; the trip's `ui.home()` is after.home(), as app.js has it.
import nodeTest from 'node:test';
import assert from 'node:assert/strict';
import { createRouter } from '../src/journey/router.js';
import { createResultFlow } from '../src/journey/screens/result/flow.js';
import { createStore } from '../src/journey/store.js';
import { createPageHistory } from '../src/platform/page_history.js';
import { browserHistory } from './helpers/browser_history.js';

const settle = () => new Promise((r) => setTimeout(r, 15));

for (const safari of [false, true]) nodeTest(`back the moment the card comes over the battle, then the trip goes home: no J07 left, J09 over the hangar (${safari ? 'Safari' : 'Chrome'})`, async () => {
  const history = browserHistory({ safari });
  const load = async (route) => ({ route, kind: route === 'result' ? 'dialog' : 'screen', create: () => ({ el: route, ...(route === 'versus' && { back: () => true }) }) });
  const view = { add() {}, show() {}, hide() {}, remove() {} };
  const router = createRouter({ history: createPageHistory(history, history.listen), load, view });
  const store = createStore();
  let scene = 'hangar', clock = 0;
  const after = createResultFlow({ store, router, actions: {}, inBattle: () => scene === 'battle', current: () => (scene === 'battle' ? 'a' : null), now: () => clock, setTimeout: (fn) => fn() });
  await router.start('hangar');
  await router.open('versus');
  scene = 'battle';
  store.set({ results: [{ id: 'a', outcome: 'win', reason: 'buildings' }] });
  await settle();
  assert.deepEqual(router.stack, ['hangar', 'versus', 'result']);
  history.press(); // before FAST_MS: the flow does not put the card back over the battle
  await settle();
  assert.deepEqual(router.stack, ['hangar', 'versus']);
  scene = 'hangar'; // trip.js home(): the battle goes, then ui.home()
  after.home();
  await settle(); await settle();
  assert.deepEqual(router.stack, ['hangar', 'result']);
  assert.equal(history.at, 1);
});
