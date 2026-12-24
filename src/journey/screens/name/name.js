// J02a and J02c: your name (#273). The name is checked while typing (model.js: a pause, the last answer wins); Next works when the text is
// free; a taken name brings three free ones, one tap away. The field, the message and Next sit in the top half, because the phone's
// keyboard covers the rest. The player exists already (J01 made it, with a call sign of the server): the field starts with a name
// from today's game ('wolfram.profile'), else with that call sign.

import { h, plate, iconButton, glyph } from '../../ui/index.js';
import { icon } from '../../../ui/icons.js';
import { createNameField, nameFromStorage, HELP } from './model.js';
import { after, errorWords } from '../start/model.js';

const MARK = { free: ['FREE', 'check'], taken: ['TAKEN', 'close'] };
const small = (name, size) => h('span', { class: 'j-icon', 'aria-hidden': 'true', html: icon(name, size) });

export default {
  route: 'name', kind: 'screen', css: new URL('./name.css', import.meta.url).href, stage: { frame: 'dim', quiet: true },
  create({ router, store, actions, toast, params }) {
    const input = h('input', {
      class: 'name-input', type: 'text', maxlength: 32, autocomplete: 'off', autocapitalize: 'off', autocorrect: 'off', spellcheck: 'false',
      enterkeyhint: 'next', 'aria-label': 'Your name', 'aria-describedby': 'name-message',
    });
    const status = h('span', { class: 'name-status', 'aria-hidden': 'true' });
    const message = h('p', { class: 'name-message', id: 'name-message', role: 'status', 'aria-live': 'polite' }, HELP);
    const suggest = h('div', { class: 'name-suggest' });
    const next = plate({ label: 'Next', tone: 'yellow', onTap: submit });
    const grey = plate({ label: 'Next', tone: 'steel', disabled: true });
    const field = h('div', { class: 'name-field j-frame' }, input, status);
    const el = h('section', { class: 'name', 'aria-label': 'Your name' },
      h('div', { class: 'name-ground' }),
      h('img', { class: 'name-figure', src: 'assets/ui/journey/figure-rookie.webp', alt: '' }),
      h('div', { class: 'j-safe' },
        h('h1', { class: 'name-title' }, 'What do they call you?'),
        h('p', { class: 'name-lead' }, 'Other players see this name. It is yours alone.'),
        field, message, suggest,
        h('div', { class: 'name-next' }, next, grey)));

    const field$ = createNameField({
      check: (name) => actions.checkName(name),
      onChange(s) {
        el.dataset.status = s.status;
        const lost = s.status === 'trouble' && store.get().conn !== 'online'; // the notice says so already (#492, J02d)
        field.classList.toggle('is-bad', s.status === 'taken' || s.status === 'form' || (s.status === 'trouble' && !lost));
        field.classList.toggle('is-free', s.status === 'free');
        message.textContent = (!lost && s.message) || HELP;
        message.classList.toggle('is-bad', !lost && !!s.message);
        const [word, glyphName] = MARK[s.status] ?? [];
        status.replaceChildren(...(word ? [small(glyphName, 18), word] : []));
        suggest.replaceChildren(...s.names.map((name) => h('button', { type: 'button', class: 'name-pick j-frame', onclick: () => pick(name) }, name)));
        if (s.status !== 'checking') { const go = wantNext && s.canNext; wantNext = false; if (go) submit(); }
        draw();
      },
    });

    function draw() {
      const ok = field$.state.canNext && store.get().busy !== 'name';
      next.hidden = !ok;
      grey.hidden = ok;
      next.classList.toggle('is-busy', store.get().busy === 'name');
    }
    function pick(name) { input.value = name; field$.input(name, { now: true }); input.focus({ preventScroll: true }); }

    let wantNext = false; // Enter while the name is still being checked: go on when it is free
    async function submit() {
      const name = field$.name;
      if (!name || store.get().busy) return;
      if (field$.state.status === 'checking') { wantNext = true; return; }
      if (!field$.state.canNext) return;
      let answer = await actions.setName(name);
      if (answer.error === 'busy') return;
      if (answer.error === 'no-player') answer = await actions.createPlayer(name); // the server's store was reset: make the player again, with this name
      if (answer.error === 'busy') return;
      if (answer.ok || (answer.error === 'exists' && store.get().player)) { router.replace(after(store.get().player)); return; }
      if (['offline', 'timeout', 'maintenance', 'server', 'old'].includes(answer.error)) toast(errorWords(answer.error));
      field$.apply(answer.error, answer, name);
    }

    input.addEventListener('input', () => { wantNext = false; field$.input(input.value); });
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); submit(); } }); // not while a keyboard is still composing letters
    let off = null;
    return {
      el,
      mount() {
        const own = store.get().player; // a first name: today's game's name, else the call sign; back from J02b: the name it has now
        const start = params?.name ?? (own?.setup === 'name' ? nameFromStorage(globalThis.localStorage) ?? own.name : own?.name) ?? '';
        input.value = start;
        field$.input(start, { now: true });
        off = store.on((s) => s.conn, (conn) => { if (conn === 'online') field$.recheck(); });
        if (!params?.name) input.focus({ preventScroll: true });
      },
      refresh() { draw(); },
      unmount() { off?.(); field$.destroy(); },
    };
  },
};
