// Controls (#467, #480, A10): switches of the live game. What a player sees of them: art/brand-v2/screens J00d, J00e, J03j, J03k and J04r.
import { LEVELS } from '../net/levels.js';
import { KINDS } from '../sim/kinds.js';
import { unitName } from '../ui/names.js';
import { button, card, clock, esc, icon, meters, nothing, plural, share, unitPic, when } from './kit.js';
import { askWhy } from './publish_dialog.js';

const WAITS = [5, 10, 15, 20, 30, 45, 60, 90, 120], CAPS = [5, 10, 20, 40, 80, 150, 300];
const people = (n) => `${plural(n.online, 'player')} online, ${plural(n.battles, 'battle')} running${n.battles ? `, the longest ${clock(n.longest)}` : ''}${n.searching ? `, ${n.searching} searching` : ''}`;
const UNITS = Object.keys(KINDS).filter((k) => KINDS[k].level), TEXT_MAX = 120;
const ms = (text) => (text ? new Date(text).getTime() : null); // a field of the browser, in the owner's own time
const at = (t) => when(t, { time: true });
/** What players see now of a message. */
export function messageLine(m, now = Date.now()) {
  if (!m || (m.until && m.until <= now)) return 'Nothing is shown now';
  return `${m.from > now ? `Comes ${at(m.from)}` : 'Shown now'}${m.until ? `, until ${at(m.until)}` : ', until you take it away'}`;
}
/** How many players of this week have an older version than `id`; one that is not known counts as older. */
export const olderThan = (d, id) => { const least = d.releases.find((r) => r.id === id); return least ? d.versions.filter((v) => !v.at || new Date(v.at) < new Date(least.at)).reduce((a, v) => a + v.n, 0) : 0; };
export const capText = (v) => (v === null ? 'None' : String(v));

export async function controlsPage({ draw, read, wrap, act, again, live, alive }) {
  const head = { title: 'Controls', sub: 'Switches of the live game. They work at once, without a release', right: '' };
  const [d, now] = await Promise.all([read('/admin/api/controls/all', head), read('/admin/api/now', head)]);
  if (!d || !now || !alive()) return;
  const c = now.controls, row = (title, text, right) => `<li><span><b>${title}</b><small>${esc(text)}</small></span>${right}</li>`;
  const of = d.versions.reduce((a, v) => a + v.n, 0), named = (v, i) => (v.id ? `${i === 0 && v.id === now.release ? 'Newest, ' : ''}${v.id}` : 'Not known');
  const flip = (on, name, attrs) => `<button type="button" class="switch${on ? ' on' : ''}" role="switch" aria-checked="${on}" aria-label="${esc(name)}" ${attrs}><i></i></button>`;
  const showing = c.message && !(c.message.until && c.message.until <= Date.now()), older = olderThan(d, c.oldest);
  if (!draw(head, `<section class="card state${c.closed ? ' shut' : ''}"><i class="dot"></i><div><h2 class="big">${c.closed ? 'The game is closed' : 'The game is open'}</h2><p id="people">${esc(people(now))}</p>${c.closed ? `<p>${esc(c.closed.at ? `Players read: open again at about ${at(c.closed.at)}. It opens when you open it` : 'Players read that it is closed for a moment. It opens when you open it')}</p>` : ''}</div>
      <div class="acts"><button type="button" class="btn" id="tomessage"><span>Send a message</span></button>${c.closed ? button('Open the game', { kind: 'go', attrs: 'data-set="open"' }) : button('Close for maintenance', { kind: 'danger', ic: 'lock', attrs: 'data-set="closed"' })}</div></section>
    <div class="grid"><div class="s6">${card('Battles', 'They count for new battles. What runs is played to its end', `<ul class="sets">
        ${row('Computer steps in', 'When no person is found', button(`After ${c.wait} s`, { attrs: 'data-set="wait"' }))}
        ${row('Play against the computer', 'Fight the AI, in the settings of the hangar', flip(c.ai, 'Play against the computer', 'data-set="ai"'))}
        ${row('Most battles at once', 'An emergency brake for the server', button(`Limit: ${capText(c.cap)}`, { attrs: 'data-set="cap"' }))}
        ${row('Levels in turn', LEVELS.length === 1 ? 'The only valley in the game' : 'Which valleys a battle can take place in', `<b>${esc(LEVELS.map((l) => l.title).join(', '))}</b>`)}
        ${row('Logs and crash reports', 'What the pages Logs and Alerts read', flip(c.logs, 'Logs and crash reports', 'data-set="logs"'))}</ul>`)}</div>
      <div class="s6">${card('Units that can be used', 'Off: nobody can take it into a new battle. Players keep it', `<ul class="useunits">${UNITS.map((k) => { const on = !c.off.includes(k); return `<li class="${on ? '' : 'off'}">${unitPic(k)}<b>${esc(unitName(k))}</b>${flip(on, unitName(k), `data-unit="${k}"`)}</li>`; }).join('')}</ul>`)}</div>
      <div class="s6">${card('App versions', 'Players per version, in their last measured battle of this week', `${of ? meters(d.versions.map((v, i) => ({ label: named(v, i), n: v.n, of, value: share({ n: v.n, of }), tone: i === 0 ? 'blue' : 'steel' }))) : nothing('No battle was measured this week')}<ul class="sets oldest">${row('Oldest version that may play', 'Older ones get "Update the game" first, never during a battle', button(c.oldest ? `From ${c.oldest}` : 'Any version', { attrs: 'data-set="oldest"' }))}</ul>${older ? `<p class="warnline">${plural(older, 'player')} of this week ${older === 1 ? 'has' : 'have'} to update</p>` : ''}`)}</div>
      <div class="s6">${card('Message to players', 'Shows in the hangar of every player', `<form id="message"><textarea name="text" maxlength="${TEXT_MAX}" aria-label="The message" placeholder="Tonight at 22:00 the game is closed for ten minutes.">${esc(showing ? c.message.text : '')}</textarea><small class="count"></small>
        <div class="times"><label>From<span>Empty: now</span><input class="num" type="datetime-local" name="from"></label><label>Until<span>Empty: until you take it away</span><input class="num" type="datetime-local" name="until"></label></div><p class="err" role="alert"></p>
        <div class="acts"><span class="left soft">${esc(messageLine(c.message))}</span>${showing ? button('Take it away', { attrs: 'data-set="unsay"' }) : ''}<button type="submit" class="btn go">Show it</button></div></form>`)}</div></div>`)) return;
  live((n) => { const el = wrap.querySelector('#people'); if (el) el.textContent = people(n); });

  const ask = (o, key, value) => askWhy(wrap, { ...o, run: async (reason, form) => { const wrong = await act({ do: 'control', reason, set: { [key]: value(form) } }); if (!wrong) again(); return wrong; } });
  const options = (list, now_, name) => [...new Set([...list, now_])].sort((a, b) => (a ?? Infinity) - (b ?? Infinity)).map((v) => `<option value="${v ?? ''}"${v === now_ ? ' selected' : ''}>${esc(name(v))}</option>`).join('');
  const field = (label, sub, html) => `<label>${label}<span>${sub}</span><span class="pick"><select name="v">${html}</select>${icon('down', 16)}</span></label>`;
  const doers = {
    wait: () => ask({ title: 'When the computer steps in', text: 'For who starts searching from now on. The computer comes after this time and up to 10 seconds more, so that nobody can tell.', body: field('After', 'Shorter: less waiting, but fewer battles between people', options(WAITS, c.wait, (v) => `${v} seconds`)), go: 'Change it' }, 'wait', (f) => Number(f.elements.v.value)),
    cap: () => ask({ title: 'Most battles at once', text: 'When it is full, who searches waits in line for a place. Battles that run go on, also when there are more. Battles between friends are not held back.', body: field('Limit', `${plural(now.battles, 'battle')} running now`, options([...CAPS, null], c.cap, capText)), go: 'Change it' }, 'cap', (f) => (f.elements.v.value ? Number(f.elements.v.value) : null)),
    logs: () => ask({ title: c.logs ? 'Turn the logs off' : 'Turn the logs on', text: c.logs ? 'No line and no crash report is kept from now on, and Alerts does not see errors. The game itself does not change. What is kept already stays until it is 30 days old.' : 'Lines and crash reports are kept again, without personal information, for 30 days.', go: c.logs ? 'Turn off' : 'Turn on', danger: c.logs }, 'logs', () => !c.logs),
    closed: () => ask({ title: 'Close the game', text: `Nobody starts a battle from now on, and who searches is sent back to the hangar. ${now.battles ? `${plural(now.battles, 'battle')} ${now.battles === 1 ? 'runs' : 'run'} on to the end.` : 'No battle runs now.'} The game stays closed until you open it.`, body: '<label>Open again at about<span>Players read this time. Empty: they read "Closed for a moment"</span><input class="num" type="datetime-local" name="at"></label>', go: 'Close the game', danger: true }, 'closed', (f) => ({ at: ms(f.elements.at.value) })),
    open: () => ask({ title: 'Open the game', text: 'Players can start battles again at once.', go: 'Open the game' }, 'closed', () => null),
    ai: () => ask({ title: c.ai ? 'Turn Fight the AI off' : 'Turn Fight the AI on', text: c.ai ? 'The row leaves the settings of the hangar, with its difficulty. The computer still steps in for who finds nobody.' : 'The row is back in the settings of the hangar.', go: c.ai ? 'Turn off' : 'Turn on', danger: c.ai }, 'ai', () => !c.ai),
    unsay: () => ask({ title: 'Take the message away', text: 'It leaves the hangar of every player at once.', go: 'Take it away' }, 'message', () => null),
    oldest: () => ask({ title: 'Oldest version that may play', text: 'Who has an older one reads "Update the game" in the hangar, and cannot play before it is done.', body: field('From', 'Players of this week who have to update stand behind it', `<option value="">Any version</option>${d.releases.map((r) => `<option value="${esc(r.id)}"${r.id === c.oldest ? ' selected' : ''}>${esc(`${r.id}, ${at(r.at)} (${plural(olderThan(d, r.id), 'player')})`)}</option>`).join('')}`), go: 'Change it' }, 'oldest', (f) => f.elements.v.value || null),
  };
  for (const b of wrap.querySelectorAll('[data-unit]')) b.onclick = () => {
    const k = b.dataset.unit, on = !c.off.includes(k), name = unitName(k);
    ask({ title: `Turn the ${name} ${on ? 'off' : 'on'}`, text: on ? 'Nobody can take it into a new battle, the computer too. Players keep it, and its place in their loadout says OFF. Battles that run go on with it.' : 'It is in new battles again, in the places it had.', go: on ? 'Turn off' : 'Turn on', danger: on }, 'off', () => (on ? [...c.off, k] : c.off.filter((x) => x !== k)));
  };
  const form = wrap.querySelector('#message'), text = form.elements.text, count = () => { form.querySelector('.count').textContent = `${text.value.length} of ${TEXT_MAX}`; };
  text.oninput = count; count();
  wrap.querySelector('#tomessage').onclick = () => { form.scrollIntoView({ block: 'center' }); text.focus(); };
  form.onsubmit = (e) => {
    e.preventDefault();
    const say = text.value.trim(), from = ms(form.elements.from.value), until = ms(form.elements.until.value), wrong = !say ? 'Write a message first' : until && until <= Math.max(Date.now(), from ?? 0) ? 'It would be over before it starts' : '';
    form.querySelector('.err').textContent = wrong;
    if (!wrong) ask({ title: 'Show this message', text: `"${say}" ${messageLine({ from, until }).toLowerCase()}. Every player reads it in the hangar until they take it away.`, go: 'Show it' }, 'message', () => ({ text: say, from, until }));
  };
  for (const b of wrap.querySelectorAll('[data-set]')) b.onclick = doers[b.dataset.set];
}
