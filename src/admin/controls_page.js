// Controls (#467, A10): switches of the live game. What a player would see something new of waits for its own design (AGENTS.md rule 13).
import { LEVELS } from '../net/levels.js';
import { button, card, chip, clock, esc, icon, meters, nothing, plural, share } from './kit.js';
import { askWhy } from './publish_dialog.js';

const WAITS = [5, 10, 15, 20, 30, 45, 60, 90, 120], CAPS = [5, 10, 20, 40, 80, 150, 300];
/** What needs a picture for players that the owner approved, before it can be switched. */
const LATER = [['Close for maintenance', 'Nobody starts a battle, everybody reads why'], ['Message to players', 'In the hangar, from and until a time'], ['Units that can be used', 'Off: nobody can take it into a new battle'], ['Play against the computer', 'The button in the hangar'], ['Oldest version that may play', 'Older apps get "Update the game" first']];
const people = (n) => `${plural(n.online, 'player')} online, ${plural(n.battles, 'battle')} running${n.battles ? `, the longest ${clock(n.longest)}` : ''}${n.searching ? `, ${n.searching} searching` : ''}`;
export const capText = (v) => (v === null ? 'None' : String(v));

export async function controlsPage({ draw, read, wrap, act, again, live, alive }) {
  const head = { title: 'Controls', sub: 'Switches of the live game. They work at once, without a release', right: '' };
  const [d, now] = await Promise.all([read('/admin/api/controls/all', head), read('/admin/api/now', head)]);
  if (!d || !now || !alive()) return;
  const c = now.controls, row = (title, text, right) => `<li><span><b>${title}</b><small>${esc(text)}</small></span>${right}</li>`;
  const of = d.versions.reduce((a, v) => a + v.n, 0), named = (v, i) => (v.id ? `${i === 0 && v.id === now.release ? 'Newest, ' : ''}${v.id}` : 'Not known');
  if (!draw(head, `<section class="card state"><i class="dot"></i><div><h2 class="big">The game is open</h2><p id="people">${esc(people(now))}</p></div></section>
    <div class="grid"><div class="s6">${card('Battles', 'They count for new battles. What runs is played to its end', `<ul class="sets">
        ${row('Computer steps in', 'When no person is found', button(`After ${c.wait} s`, { attrs: 'data-set="wait"' }))}
        ${row('Most battles at once', 'An emergency brake for the server', button(`Limit: ${capText(c.cap)}`, { attrs: 'data-set="cap"' }))}
        ${row('Levels in turn', LEVELS.length === 1 ? 'The only valley in the game' : 'Which valleys a battle can take place in', `<b>${esc(LEVELS.map((l) => l.title).join(', '))}</b>`)}
        ${row('Logs and crash reports', 'What the pages Logs and Alerts read', `<button type="button" class="switch${c.logs ? ' on' : ''}" role="switch" aria-checked="${c.logs}" aria-label="Logs and crash reports" data-set="logs"><i></i></button>`)}</ul>`)}</div>
      <div class="s6">${card('App versions', 'Players per version, in their last measured battle of this week', of ? meters(d.versions.map((v, i) => ({ label: named(v, i), n: v.n, of, value: share({ n: v.n, of }), tone: i === 0 ? 'blue' : 'steel' }))) : nothing('No battle was measured this week'))}</div>
      <div class="s12">${card('Not here yet', 'A player sees something new of these. They are built when you approved the pictures for players', `<ul class="sets two">${LATER.map(([t, s]) => row(esc(t), s, chip('Waits for your approval', 'warn'))).join('')}</ul>`)}</div></div>`)) return;
  live((n) => { const el = wrap.querySelector('#people'); if (el) el.textContent = people(n); });

  const ask = (o, key, value) => askWhy(wrap, { ...o, run: async (reason, form) => { const wrong = await act({ do: 'control', reason, set: { [key]: value(form) } }); if (!wrong) again(); return wrong; } });
  const options = (list, now_, name) => [...new Set([...list, now_])].sort((a, b) => (a ?? Infinity) - (b ?? Infinity)).map((v) => `<option value="${v ?? ''}"${v === now_ ? ' selected' : ''}>${esc(name(v))}</option>`).join('');
  const field = (label, sub, html) => `<label>${label}<span>${sub}</span><span class="pick"><select name="v">${html}</select>${icon('down', 16)}</span></label>`;
  const doers = {
    wait: () => ask({ title: 'When the computer steps in', text: 'For who starts searching from now on. The computer comes after this time and up to 10 seconds more, so that nobody can tell.', body: field('After', 'Shorter: less waiting, but fewer battles between people', options(WAITS, c.wait, (v) => `${v} seconds`)), go: 'Change it' }, 'wait', (f) => Number(f.elements.v.value)),
    cap: () => ask({ title: 'Most battles at once', text: 'When it is full, who searches waits in line for a place. Battles that run go on, also when there are more. Battles between friends are not held back.', body: field('Limit', `${plural(now.battles, 'battle')} running now`, options([...CAPS, null], c.cap, capText)), go: 'Change it' }, 'cap', (f) => (f.elements.v.value ? Number(f.elements.v.value) : null)),
    logs: () => ask({ title: c.logs ? 'Turn the logs off' : 'Turn the logs on', text: c.logs ? 'No line and no crash report is kept from now on, and Alerts does not see errors. The game itself does not change. What is kept already stays until it is 30 days old.' : 'Lines and crash reports are kept again, without personal information, for 30 days.', go: c.logs ? 'Turn off' : 'Turn on', danger: c.logs }, 'logs', () => !c.logs),
  };
  for (const b of wrap.querySelectorAll('[data-set]')) b.onclick = doers[b.dataset.set];
}
