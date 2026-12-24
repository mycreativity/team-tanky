// Friends (J11a, J11b; #399): one row a friend with where they are and one button, and the player's own link. model.js says what is drawn;
// a row is made again only when something in it changed, so a push never moves the list under a finger or takes the focus away.

import { h, plate, iconButton, panel } from '../../ui/index.js';
import { shareLink } from '../../../platform/share.js';
import { SAY } from '../hangar/model.js';
import { whyNot } from '../../switches.js';
import { view, NOBODY } from './model.js';

const AGAIN_MS = 30000; // 'Last seen 5 minutes ago' goes on

export default {
  route: 'friends', kind: 'screen', css: new URL('./friends.css', import.meta.url).href, stage: { frame: 'dim', quiet: true },
  create({ router, store, friends, toast = () => {} }) {
    const invite = () => plate({ label: 'Invite a friend', tone: 'yellow', onTap: () => share() });
    const list = h('div', { class: 'fr-list' });
    const foot = h('div', { class: 'fr-row fr-foot' }, h('div', { class: 'fr-link' }, h('span', {}, 'Your link stays the same'), h('small', {}, 'With the wrong people? Make a new one.')),
      h('button', { type: 'button', class: 'fr-new', onclick: () => { if (ready()) router.dialog('friend_ask', { what: 'renew' }).then(async (yes) => { if (yes !== true) return; const a = await friends.renew(); if (a.ok) { code = a.code; toast('Your new link is ready.'); } }); } }, 'New link'));
    const box = panel({ tone: 'glass', class: 'fr-panel' }, h('div', { class: 'fr-scroll' }, list, foot));
    const top = h('div', { class: 'fr-invite' }, invite());
    const none = panel({ tone: 'steel', class: 'fr-none' }, h('h2', { class: 'dialog-title' }, NOBODY.title), h('p', { class: 'dialog-text' }, NOBODY.text), h('div', { class: 'dialog-actions' }, invite()));
    const wait = h('p', { class: 'fr-wait' });
    const el = h('section', { class: 'friends', 'aria-label': 'Friends' }, h('div', { class: 'j-safe' },
      h('div', { class: 'fr-back' }, iconButton({ name: 'prev', label: 'Back', onTap: () => router.back() })),
      h('h1', { class: 'fr-title' }, 'Friends'), top, box, h('div', { class: 'fr-middle' }, none, wait)));
    const rows = new Map(); // id -> {key, el}
    let code = null, timer = 0;

    /** Whether the server is there; else a line that says it is not. */
    function ready() {
      const { conn } = store.get();
      if (conn !== 'online') toast(SAY[whyNot(conn)]);
      return conn === 'online';
    }
    async function share() {
      if (!ready()) return;
      code ??= (await friends.link()).code ?? null; // here already as a rule: a phone opens its share sheet only straight from a tap
      if (!code) { toast('That did not work. Try again.'); return; }
      const how = await shareLink(code);
      if (how === 'shared') friends.shared();
      else if (how === 'copied') toast('Your link is copied. Paste it in a message.', { good: true });
      else if (how === 'failed') toast('That did not work. Try again.');
    }
    const friendOf = (id) => store.get().friends?.find((f) => f.id === id);
    function act(id, action, b) {
      const f = friendOf(id);
      if (!f || !ready() || b.getAttribute('aria-busy') === 'true') return;
      b.setAttribute('aria-busy', 'true');
      Promise.resolve(action === 'play' ? friends.answer(f, true) : friends.challenge(f)).finally(() => b.removeAttribute('aria-busy'));
    }
    function make(r) {
      const b = r.action && plate({ label: r.action === 'play' ? 'Play now' : 'Challenge', size: 's', tone: r.action === 'play' ? 'yellow' : 'steel', onTap: (e) => act(r.id, r.action, e.currentTarget) });
      b?.setAttribute('aria-label', `${r.action === 'play' ? 'Play now with' : 'Challenge'} ${r.name}`);
      return h('div', { class: 'fr-row', role: 'listitem' },
        h('img', { class: 'fr-face', src: r.portrait, alt: '', loading: 'lazy' }),
        h('div', { class: 'fr-who' }, h('span', { class: 'fr-name' }, r.name), h('span', { class: 'fr-rank' }, r.rank)),
        h('span', { class: `fr-line is-${r.tone}${r.ready ? ' is-ready' : ''}` }, h('i', { 'aria-hidden': 'true' }), r.line),
        h('div', { class: 'fr-act' }, b || h('span', { class: 'fr-asked' }, 'Challenged')),
        h('button', { type: 'button', class: 'fr-more', 'aria-label': `Remove ${r.name}`, onclick: () => remove(r.id) }, h('i'), h('i'), h('i')));
    }
    function remove(id) {
      const f = friendOf(id);
      if (f && ready()) router.dialog('friend_ask', { what: 'remove', name: f.name }).then((yes) => { if (yes === true) friends.remove(f); });
    }
    function draw(state) {
      const v = view(state, performance.now());
      box.hidden = top.hidden = !v.rows.length;
      none.hidden = !v.empty;
      wait.hidden = v.known;
      wait.textContent = v.offline ? 'No connection. Trying again…' : 'Looking for your friends…';
      el.classList.toggle('is-offline', v.offline);
      const old = new Set(rows.keys());
      v.rows.forEach((r, i) => {
        const key = JSON.stringify(r), had = rows.get(r.id);
        old.delete(r.id);
        if (had?.key !== key) { const row = { key, el: make(r) }; if (had) had.el.replaceWith(row.el); rows.set(r.id, row); }
        const row = rows.get(r.id).el;
        if (list.children[i] !== row) list.insertBefore(row, list.children[i] ?? null);
      });
      for (const id of old) { rows.get(id).el.remove(); rows.delete(id); }
    }
    return {
      el, refresh: draw,
      mount() {
        if (store.get().conn === 'online') friends.link().then((a) => { code ??= a.code ?? null; });
        timer = setInterval(() => { if (!el.hidden) draw(store.get()); }, AGAIN_MS);
      },
      unmount() { clearInterval(timer); },
    };
  },
};
