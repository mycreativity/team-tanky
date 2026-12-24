// Players (#463, A03a to A03g): who comes, who stays, who leaves, what they wear; the list of everybody and one player.
import { CAMOS, STICKERS } from '../journey/data/looks.js';
import { RANKS, rankInfo } from '../journey/data/ranks.js';
import { unitName } from '../ui/names.js';
import { pager } from './battles_page.js';
import { marksOf } from './overview_page.js';
import { MIN_JUDGE, PERIOD, PHONE, bars, button, card, chip, clock, dayName, daysOf, enough, esc, face, hrefOf, icon, kpi, legend, lines, message, meters, nothing, pairs, pick, plural, share, some, table, tabs, unitPic, when, whole, csv, saveFile } from './kit.js';
import { askWhy } from './publish_dialog.js';

const PARTS = [['', 'Growth', 'Who comes, who stays and how far they get'], ['new', 'New players', 'Who is new, how they came in and what their first battle did'], ['leaving', 'Leaving', 'How many stop, when they stop and what happened before'], ['friends', 'Friends', 'Who invites and who has friends'], ['looks', 'Looks', 'Which camos and insignia players wear'], ['all', 'All players', '']];
const fact = (value, title, sub, tone = '') => `<div class="fact"><b>${esc(value)}</b><span><strong>${esc(title)}</strong><span class="${tone}">${esc(sub)}</span></span></div>`;
const portrait = (rank, cls) => face(rankInfo(rank).portrait, cls), player = (id) => hrefOf('players/one', { player: id });
const points = (a, b) => { if (!enough(a) || !enough(b)) return null; return Math.round(100 * (a.n / a.of - b.n / b.of)); };
const signed = (n) => `${n > 0 ? '+' : ''}${n}`;
const both = (n, of) => (enough({ n, of }) ? `${whole(n)}, ${share({ n, of })}` : whole(n));
const FIRST = { win: ['Won', 'good'], loss: ['Lost', ''], left: ['Left', 'bad'], draw: ['Draw', ''] };
const LOOK = { fast: () => 'Wins unusually fast', left: (r) => `Left ${r.walked} of ${plural(r.kept, 'battle')}`, quiet: (r) => `Away for ${plural(r.quiet, 'day')}` };
const REASON = { buildings: 'HQ destroyed', time: 'Time ran out', left: 'Player left', server: 'Server stopped' };
const SHOW = [['', 'Everyone'], ['active', 'Active'], ['new', 'New'], ['quiet', 'Quiet, 7 to 13 days'], ['gone', 'Gone, 14 days or more'], ['invited', 'Invited by a player'], ['look', 'Worth a look']];
const SINCE = (since) => (since ? `Counted since ${dayName(since)}.` : 'Counting starts with the first visit.');

export function playersPage(ctx) {
  const { route } = ctx, query = route.query, part = route.part, days = Number(query.get('days') ?? 30), phone = query.get('phone') ?? '';
  if (part === 'one') return onePlayer(ctx);
  const [id, , sub] = PARTS.find(([p]) => p === part) ?? PARTS[0], keep = { days: query.get('days'), phone };
  const head = { title: 'Players', sub, right: pick('Period', 'days', PERIOD, days) + pick('Platform', 'phone', PHONE, phone) };
  const strip = (facts = '') => `<div class="bar2">${tabs(PARTS.map(([p, name]) => [hrefOf(p ? `players/${p}` : 'players', keep), name, p === id]))}<div class="facts">${facts}</div></div>${phone && id !== 'looks' ? '<p class="dim">A phone is known from the first battle that was measured on it: who never played is not counted here.</p>' : ''}`;
  const params = new URLSearchParams({ days, ...(phone && { phone }) });
  return { '': growth, new: fresh, leaving, friends, looks, all: everybody }[id]({ ...ctx, query, days, phone, head, strip, params, keep });
}

async function growth({ read, draw, head, strip, params, days, keep }) {
  const d = await read(`/admin/api/players/growth?${params}`, head);
  if (!d) return;
  const { steps, much } = d, cols = Math.max(2, ...d.weeks.map((_, i) => d.weeks.length - i)), list = d.weeks, move = points(d.back, d.backBefore);
  const oldest = list[0], old = oldest && { n: oldest.back[list.length - 1] ?? 0, of: oldest.players };
  const grid = `<div class="cohort" style="--n:${cols}"><small>Joined in the week of</small>${Array.from({ length: cols }, (_, k) => `<small>${k ? `Week ${k + 1}` : 'First week'}</small>`).join('')}${list.map((w, i) => `<div><b>${dayName(w.week)}</b><small>${plural(w.players, 'player')}</small></div>${Array.from({ length: cols }, (_, k) => { const x = { n: w.back[k] ?? 0, of: w.players }; return k < list.length - i ? `<span style="--k:${x.of ? x.n / x.of : 0}" class="${x.of && x.n / x.of > 0.6 ? 'full' : ''}">${share(x)}</span>` : '<i></i>'; }).join('')}`).join('')}</div>`;
  const rows = [['Chose a name', steps.named], ['Finished the start', steps.looked], ['Played a battle', steps.played], ['Played a second', steps.second], ['Came back another day', steps.later]];
  const stops = rows.map(([, n], i) => (i ? { n: rows[i - 1][1] - n, of: rows[i - 1][1] } : null)), most = stops.reduce((a, s, i) => (s && s.of && (a < 0 || s.n / s.of > stops[a].n / stops[a].of) ? i : a), -1);
  const ladder = RANKS.map((r) => d.ladder.find((x) => x.rank === r.id)?.n ?? 0), playing = ladder.reduce((a, b) => a + b, 0);
  let half = 0; for (let sum = 0; half < ladder.length && sum * 2 < playing; half++) sum += ladder[half];
  const each = much.players ? much.battles / much.players : 0, eachBefore = much.before.players ? much.before.battles / much.before.players : null;
  const second = list.filter((w, i) => i < list.length - 1), a = second[0], b = second.at(-1), of2 = (w) => ({ n: w.back[1] ?? 0, of: w.players });
  const words = [a && b && a !== b && enough(of2(a), 10) && enough(of2(b), 10) ? `Of the players who joined in the week of ${dayName(b.week)}, ${share(of2(b))} came back in week 2, against ${share(of2(a))} of those of ${dayName(a.week)}.` : 'There are too few new players a week to compare the weeks.', most > 0 && stops[most].n ? `Most players who stop, stop between "${rows[most - 1][0].toLowerCase()}" and "${rows[most][0].toLowerCase()}".` : ''].join(' ');
  draw(head, `${strip(fact(whole(d.total), 'players in all', `${signed(d.joined)} this period`, d.joined ? 'good' : '') + fact(share(d.back), 'back within 7 days', move === null ? 'of new players' : `${signed(move)} ${Math.abs(move) === 1 ? 'point' : 'points'}`, move > 0 ? 'good' : move < 0 ? 'bad' : '') + (old?.of ? fact(share(old), `still here in week ${list.length}`, 'first group only') : ''))}
    <div class="grid"><div class="s6">${card('Do new players come back?', "Share of each week's new players that played again", list.length ? grid : nothing('Nobody joined in the last weeks'))}</div>
    <div class="s6">${card('Where players are on the ladder', `Active players per rank, Rookie (1) to General (${RANKS.length})`, `<div class="ranked">${ladder.map((n, i) => `<a href="${esc(hrefOf('players/all', { ...keep, rank: i + 1, show: 'active' }))}" title="${esc(`${RANKS[i].name}: ${plural(n, 'player')}`)}"><b>${n || ''}</b><i style="height:${100 * n / Math.max(1, ...ladder)}%"></i></a>`).join('')}${RANKS.map((r) => `<div>${portrait(r.id)}<small>${r.id}</small></div>`).join('')}</div>${playing ? `<p class="note">Half of the players are ${esc(rankInfo(half).name)}${half > 1 ? ' or lower' : ''}.${d.sergeant.n ? ` Usual time to Sergeant: ${plural(Number(some(d.sergeant.days, 0)), 'day')}.` : ''}</p>` : ''}`)}</div>
    <div class="s6">${card('The first days, step by step', 'Where new players stop', meters(rows.map(([label, n], i) => ({ label, n, of: Math.max(1, rows[0][1]), note: stops[i]?.n ? `${share(stops[i])} stop here` : '', noteTone: i === most ? 'bad' : '' }))))}</div>
    <div class="s6">${card('How much people play', 'Players by the number of battles in this period', bars(much.plays.map((x, i) => { const from = i ? much.plays[i - 1].to + 1 : 1; return x.to === null ? `${from}+` : from === x.to ? String(from) : `${from}-${x.to}`; }), [{ name: 'Players', tone: 'blue', values: much.plays.map((x) => x.n) }], { most: 9, h: 250, label: 'Players by battles' }) + `<p class="note">${some(each)} battles a player${eachBefore === null ? '' : `, ${some(Math.abs(each - eachBefore))} ${each >= eachBefore ? 'more' : 'less'} than before`}. ${much.half ? `${plural(much.half, 'player')} ${much.half === 1 ? 'plays' : 'play'} half of all battles.` : ''}</p>`)}</div>
    <div class="s12">${card('In words', '', `<div class="bar2"><p class="grow">${esc(words)}</p><a class="btn" href="${esc(hrefOf('players/all', keep))}">${icon('players', 18)}See all players</a></div><p class="dim">Written by fixed rules from the numbers above.</p>`)}</div></div>`);
}

async function fresh({ read, draw, head, strip, params, days, keep }) {
  const d = await read(`/admin/api/players/new?${params}`, head);
  if (!d) return;
  const all = daysOf(d.period.first, d.period.today), of = new Map(d.days.map((x) => [x.day, x.n])), values = all.map((x) => of.get(x) ?? 0), yesterday = daysOf(new Date(Date.parse(`${d.period.today}T12:00:00Z`) - 86400000).toISOString().slice(0, 10), d.period.today)[0];
  const f = (k) => d.first.find((x) => x.first === k), inv = d.invited.find((x) => x.invited), not = d.invited.find((x) => !x.invited), n = d.all.of, won = f('win'), lost = f('loss');
  const stay = inv && not && enough(inv) && enough(not) ? [inv.n / inv.of > not.n / not.of ? 'Invited players stay longer' : 'Invited players do not stay longer', `${share(inv)} came back another day, against ${share(not)} of the others.`] : ['Do invited players stay longer?', `Known from ${MIN_JUDGE} of each. Now ${inv?.of ?? 0} invited and ${not?.of ?? 0} others.`];
  draw(head, `${strip(fact(whole(of.get(d.period.today) ?? 0), 'new today', `${of.get(yesterday) ?? 0} yesterday`) + fact(share({ n: d.all.played, of: n }), 'played a battle', `${whole(d.all.played)} of ${whole(n)}`) + fact(share({ n: d.all.later, of: d.all.known }), 'came another day', `${whole(d.all.later)} of ${whole(d.all.known)}, without today`))}
    <div class="grid"><div class="s8">${card('New players per day', 'The day they chose a name', bars(all.map(dayName), [{ name: 'New', tone: 'teal', values }], { h: 290, label: 'New players per day' }))}</div>
    <div class="s4">${card('What the first battle does', 'Share that came back another day', d.first.length ? meters([['win', 'Won it', 'green'], ['loss', 'Lost it', 'blue'], ['left', 'Left it', 'red'], ['draw', 'Draw', 'steel']].filter(([k]) => f(k)).map(([k, label, tone]) => ({ label, tone, n: f(k).n, of: f(k).of, value: enough(f(k)) ? `${share(f(k))} of ${whole(f(k).of)}` : share(f(k)) })), { cls: 'tall' }) + (won && lost && enough(won) && enough(lost) ? `<p class="note">${won.n / won.of - lost.n / lost.of > 0.05 ? 'A first battle that is lost costs players.' : 'Winning or losing the first battle makes little difference.'}</p>` : '') : '<p class="soft">Nobody has played yet.</p>')}</div>
    <div class="s8">${card('The newest players', '', d.newest.length ? table([['Player'], ['Joined'], ['Phone'], ['First battle'], ['Battles', 'r'], ['Came from']], d.newest.map((p) => ({ href: player(p.id), cells: [`<b>${esc(p.name)}</b>`, esc(when(p.joined)), esc(p.phone ?? 'Not known yet'), p.first ? `<b class="${FIRST[p.first]?.[1] ?? ''}">${FIRST[p.first]?.[0] ?? '-'}</b>` : '<span class="dim">Not yet</span>', whole(p.battles), p.inviter ? `Invited by ${esc(p.inviter)}` : 'By themselves'] }))) : nothing('Nobody is new in this period'), { right: n > d.newest.length ? `<a class="link" href="${esc(hrefOf('players/all', { ...keep, show: 'new', sort: 'joined' }))}">All ${whole(n)}</a>` : '' })}</div>
    <div class="s4">${card('How they found the game', plural(n, 'new player'), meters([{ label: 'By themselves', n: not?.players ?? 0, of: Math.max(1, n), value: both(not?.players ?? 0, n) }, { label: 'Invited by a player', n: inv?.players ?? 0, of: Math.max(1, n), value: both(inv?.players ?? 0, n), tone: 'teal' }], { cls: 'tall' }) + `<div class="rule"><b>${stay[0]}</b><p class="soft">${stay[1]}</p></div><p class="note">Invitations are ${SINCE(d.since).replace(/^C/, 'c').replace('counting starts', 'counted')} The country and the store come with #468.</p>`)}</div></div>`);
}

async function leaving({ read, draw, head, strip, params, keep }) {
  const d = await read(`/admin/api/players/leaving?${params}`, head);
  if (!d) return;
  const known = d.weeks.filter((w) => w.known), last = known.at(-1), first = known.length > 4 ? known.at(-5) : null, n = d.now, better = last && first ? points(first, last) : null;
  const open = d.weeks.length - known.length, stop = d.stops.filter((s) => s.of), biggest = stop.slice(1).map((s, i) => [s, stop[i].n / stop[i].of - s.n / s.of, stop[i]]).sort((a, b) => b[1] / (b[0].battles - b[2].battles) - a[1] / (a[0].battles - a[2].battles))[0]; // the steepest a battle
  const gone = d.before.find((x) => x.last), usual = d.before.find((x) => !x.last), row = (label, k, of = 'of', min) => { const x = { n: gone?.[k] ?? 0, of: gone?.[of] ?? 0 }, y = { n: usual?.[k] ?? 0, of: usual?.[of] ?? 0 }; return { label, a: x.of ? x.n / x.of : 0, b: y.of ? y.n / y.of : 0, as: share(x, min), bs: `usual ${share(y, min)}` }; };
  const every = (r) => { const k = r.span / Math.max(1, r.days); return k < 1.5 ? 'every day' : `every ${plural(Math.round(k), 'day')}`; };
  draw(head, `${strip(fact(last ? share(last) : '-', 'stop per week', better === null ? 'of the players of a week' : `${plural(Math.abs(better), 'point')} ${better >= 0 ? 'better' : 'worse'}`, better === null ? '' : better >= 0 ? 'good' : 'bad') + fact(whole(n.quiet), 'quiet now', '7 to 13 days', n.quiet ? 'warn' : '') + fact(whole(d.returned), 'came back', 'after 14 days away', d.returned ? 'good' : ''))}
    <div class="grid"><div class="s8">${card('Players who stop, per week', 'Of the players of that week: the share that never played again. Gone means 14 days without a battle', known.length ? lines(d.weeks.map((w) => dayName(w.week)), [{ name: 'Stopped', tone: 'red', values: d.weeks.map((w) => (w.known && w.of ? 100 * w.n / w.of : null)) }], { format: (v) => `${Math.round(v)}%`, open, h: 250, label: 'Share of players that stopped per week' }) : nothing('Not known yet', 'The first week is known 14 days after it ended.'))}</div>
    <div class="s4">${card('Where everybody is now', plural(n.all, 'player'), meters([['Played this week', n.week, 'green'], ['Quiet for 7 to 13 days', n.quiet, 'amber', 'quiet'], ['Gone, 14 days or more', n.gone, 'red', 'gone'], ['Never played', n.never, 'steel']].map(([label, k, tone, show]) => ({ label, n: k, of: Math.max(1, n.all), value: both(k, n.all), tone, href: show ? hrefOf('players/all', { ...keep, show }) : '' })), { cls: 'tall' }))}</div>
    <div class="s6">${card('After how many battles they stop', 'Share of new players that plays on to so many battles', stop.length ? lines(stop.map((s) => String(s.battles)), [{ name: 'Still playing', tone: 'blue', values: stop.map((s) => 100 * s.n / s.of) }], { format: (v) => `${Math.round(v)}%`, scale: [0, 25, 50, 75, 100], area: true, h: 250, most: 8, label: 'Share that plays on' }) + (biggest?.[1] > 0 && enough(stop[0]) ? `<p class="note bad">${Math.round(100 * biggest[1])}% stop between battle ${biggest[2].battles} and ${biggest[0].battles}.</p>` : '') : nothing('Nobody has played yet'))}</div>
    <div class="s6">${card('What happened just before', 'Last day of players who left (red) against a usual day (grey)', gone ? pairs([row('Left the battle early', 'left'), row('Lost three in a row', 'lost'), row('Seconds under 30 fps', 'slow', 'secs', 60), row('Searched over 30 s', 'waited', 'waits')], ['red', 'steel']) + '<p class="note">These go together. That does not prove the cause.</p>' : nothing('Nobody is gone yet'))}</div>
    <div class="s6">${card('Regular players going quiet', '10 battles or more, away for 7 to 13 days', d.regulars.length ? table([['Player'], ['Battles', 'r'], ['Played'], ['Quiet for']], d.regulars.map((r) => ({ href: player(r.id), cells: [`<span class="cellunit">${portrait(r.rank)}${esc(r.name)}</span>`, whole(r.battles), every(r), `<b class="warn">${plural(r.quiet, 'day')}</b>`] }))) : nothing('No regular player is quiet', '', { ic: 'check', tone: 'good' }), { right: d.regulars[0]?.total > 3 ? `<a class="link" href="${esc(hrefOf('players/all', { ...keep, show: 'quiet', sort: 'battles' }))}">All ${d.regulars[0].total}</a>` : '' })}</div>
    <div class="s6">${card('At which rank they stopped', n.gone ? `All ${plural(n.gone, 'player')} who ${n.gone === 1 ? 'is' : 'are'} gone` : '', d.ranks.length ? bars(d.ranks.map((r) => rankInfo(r.rank).name), [{ name: 'Gone', tone: 'red', values: d.ranks.map((r) => r.n) }], { numbers: true, most: 10, h: 230, label: 'Players who are gone per rank' }) : nothing('Nobody is gone yet'))}</div></div>`);
}

async function friends({ read, draw, head, strip, params, days, phone }) {
  const d = await read(`/admin/api/players/friends?${params}`, head);
  if (!d) return;
  const w = d.friends.find((x) => x.yes), o = d.friends.find((x) => !x.yes), sum = (k) => (w?.[k] ?? 0) + (o?.[k] ?? 0), all = sum('players'), ties = d.many.reduce((a, m) => a + m.k * m.n, 0), avg = all ? ties / all : 0, was = d.manyBefore.players ? d.manyBefore.friends / d.manyBefore.players : null;
  const tops = [0, 1, 2, 3, 5, 10, Infinity], names = ['none', '1', '2', '3', '4-5', '6-10', '11+'], hist = tops.map((t, i) => d.many.filter((m) => m.k <= t && m.k > (i ? tops[i - 1] : -1)).reduce((a, m) => a + m.n, 0));
  const each = (g) => (g?.players ? g.battles / g.players : 0), high = Math.max(each(w), each(o), 1), second = (g) => ({ n: g?.second ?? 0, of: g?.of ?? 0 }), gone = (g) => ({ n: g?.gone ?? 0, of: g?.played ?? 0 }), r = (x) => (x.of ? x.n / x.of : 0);
  const step = (label, n, note, tone) => ({ label, n, of: Math.max(1, d.shared.n, d.opened), note, tone }), si = d.signed.find((x) => x.yes)?.players ?? 0;
  draw(head, `${strip(fact(whole(d.shared.n), 'links shared', `by ${plural(d.shared.players, 'player')}`) + fact(whole(d.fresh), 'new players', 'through a link', d.fresh ? 'good' : '') + fact(some(avg), 'friends a player', was === null ? '' : `${signed(Number(some(avg - was)))} this period`, avg > was ? 'good' : ''))}
    <div class="grid"><div class="s6">${card('From invitation to friend', `Last ${plural(days, 'day')}`, meters([step('Link shared', d.shared.n, `by ${plural(d.shared.players, 'player')}`), step('Link opened', d.opened, phone ? 'on all phones: a link says nothing of the phone' : 'one link can be opened more often'), step('Accepted', d.accepted.n, d.opened ? `${share({ n: d.accepted.n, of: Math.max(d.opened, d.accepted.n) })} of those` : ''), step('New in the game', d.fresh, `the other ${Math.max(0, d.accepted.n - d.fresh)} played already`, 'teal'), step('Played together', d.together, 'players, after they accepted')]) + `<p class="note">${SINCE(d.since)}</p>`)}</div>
    <div class="s6">${card('How many friends players have', `On average ${some(avg)}.${w ? ` Of the players with friends: ${some(ties / w.players)}` : ''}`, bars(names, [{ name: 'Players', tone: 'blue', values: hist }], { most: 7, h: 250, label: 'Players by number of friends' }))}</div>
    <div class="s6">${card('What friends do', `${plural(w?.players ?? 0, 'player')} ${w?.players === 1 ? 'has' : 'have'} a friend, ${whole(o?.players ?? 0)} ${o?.players === 1 ? 'has' : 'have'} none`, legend([['With friends', 'blue'], ['Without', 'steel']]) + pairs([{ label: 'Back in week 2', a: r(second(w)), b: r(second(o)), as: share(second(w)), bs: share(second(o)) }, { label: 'Battles a player', a: each(w) / high, b: each(o) / high, as: some(each(w)), bs: some(each(o)) }, { label: 'Gone for 14 days', a: r(gone(w)), b: r(gone(o)), as: share(gone(w)), bs: share(gone(o)) }]) + `<div class="trio"><p><b>${whole(d.challenges.n)}</b>challenges sent</p><p><b>${whole(d.direct)}</b>accepted and played</p><p><b>${share({ n: d.direct, of: d.battles })}</b>of battles are of friends</p></div>`)}</div>
    <div class="s6">${card('Who invites most', '', d.inviters.length ? table([['Player'], ['Shared', 'r'], ['New players', 'r'], ['Friends', 'r']], d.inviters.map((p) => ({ href: player(p.id), cells: [`<span class="cellunit">${portrait(p.rank)}${esc(p.name)}</span>`, whole(p.shared), `<b class="${p.fresh ? 'good' : ''}">${whole(p.fresh)}</b>`, whole(p.friends)] }))) : nothing('Nobody shared a link in this period', SINCE(d.since)))}</div>
    <div class="s12">${message(si ? `${plural(si, 'player')} of ${whole(all)} signed in` : 'Signing in does not exist yet', si ? 'The others lose their rank when they lose their phone.' : `All ${plural(all, 'player')} lose their rank when they lose their phone. How many sign in shows here once #282 is live.`, { tone: 'warn', ic: 'alerts' })}</div></div>`);
}

const LOOKS = { camo: CAMOS, sticker: STICKERS };
async function looks({ read, draw, head, strip, params, query, set }) {
  const rank = query.get('rank') ?? '', show = query.get('show') ?? 'active', sort = query.get('sort') ?? 'n', more = query.get('more') ?? '';
  head.right = pick('Sort', 'sort', [['n', 'Worn by most'], ['share', 'Largest share']], sort) + pick('Rank', 'rank', [['', 'All'], ...RANKS.map((r) => [r.id, r.name])], rank) + pick('Show', 'show', [['active', 'Active players'], ['all', 'Everyone']], show);
  if (rank) params.set('rank', rank);
  if (show === 'active') params.set('show', 'active');
  const d = await read(`/admin/api/players/looks?${params}`, head);
  if (!d) return;
  const of = (what) => LOOKS[what].map((l) => { const r = d.looks.find((x) => x.what === what && x.id === l.id); return { ...l, n: r?.n ?? 0, of: r?.of ?? 0 }; }), rate = (l) => (l.of ? l.n / l.of : 0);
  const order = sort === 'share' ? (a, b) => (b.of >= 5) - (a.of >= 5) || rate(b) - rate(a) || b.n - a.n : (a, b) => b.n - a.n || b.of - a.of;
  const camos = of('camo').sort(order), stickers = of('sticker').sort(order), pic = (l) => `<img class="look" src="assets/ui/journey/${esc(l.file)}" alt="" loading="lazy">`;
  const list = (title, key, all) => { const worn = all.filter((l) => l.n), top = Math.max(1, ...all.map((l) => l.n)), shown = more === key ? all.filter((l) => l.of) : worn.slice(0, 8); return card(title, '', shown.length ? table([['Look'], ['Worn by', 'r'], ['Of who has it', 'r']], shown.map((l) => ({ cells: [`<span class="cellunit">${pic(l)}${esc(l.name)}</span>`, `<span class="len back"><span class="bar"><i class="blue" style="width:${100 * l.n / top}%"></i></span><b>${whole(l.n)}</b></span>`, `<span class="dim">of ${whole(l.of)}</span> <b class="${enough(l) && rate(l) >= 0.25 ? 'good' : ''}">${enough(l) ? share(l) : ''}</b>`] }))) : nothing('Nobody plays yet'), { right: more === key ? `<a class="link" href="${esc(set({ more: '' }))}">Fewer</a>` : `<a class="link" href="${esc(set({ more: key }))}">All ${all.filter((l) => l.of).length}</a>` }); };
  const plain = camos.find((c) => c.id === CAMOS[0].id)?.n ?? 0, hardly = [...camos, ...stickers].filter((l) => l.of >= MIN_JUDGE && rate(l) <= 0.03).sort((a, b) => rate(a) - rate(b) || b.of - a.of).slice(0, 6);
  draw(head, `${strip(fact(CAMOS.length, 'camos', `${camos.filter((c) => c.n).length} worn now`) + fact(STICKERS.length, 'insignia', `${stickers.filter((c) => c.n).length} worn now`) + fact(share({ n: d.players - plain, of: d.players }), 'changed the camo', `not ${CAMOS[0].name}`))}
    <div class="grid"><div class="s6">${list('Most used camos', 'camo', camos)}</div><div class="s6">${list('Most used insignia', 'sticker', stickers)}</div>
    <div class="s12">${card('Hardly worn', 'Many players have these and almost nobody picks them', hardly.length ? `<ul class="hardly">${hardly.map((l) => `<li>${pic(l)}<div><b>${esc(l.name)}</b><small>${l.n} of ${whole(l.of)}</small></div></li>`).join('')}</ul>` : `<p class="soft">None yet. A look counts here from ${MIN_JUDGE} players who have it.</p>`)}</div></div><p class="dim">Green: a quarter or more of the players who have it, wear it. That says more than the number alone: everybody starts with ${CAMOS[0].name}.</p>`);
}

let find = null; // the timer of the search field
async function everybody(ctx) {
  const { read, draw, head, strip, params, query, set, wrap, phone, call, toast, keep } = ctx, sort = query.get('sort') ?? 'last', up = query.get('up') === '1';
  for (const k of ['rank', 'show', 'sort', 'up', 'find', 'page']) if (query.get(k)) params.set(k, query.get(k));
  head.right = pick('Period', 'days', PERIOD, ctx.days);
  const d = await read(`/admin/api/players/all?${params}`, head);
  if (!d) return;
  head.sub = `${plural(d.total, 'player')}${d.total === d.all ? '' : ` of ${whole(d.all)}`}, ${{ last: 'the last to play first', name: 'by name', rp: 'by points', battles: 'by battles', won: 'by share won', length: 'by usual length', joined: 'the newest first' }[sort]}`;
  const th = (key, text) => `<a href="${esc(set({ sort: key, up: sort === key ? (up ? '' : 1) : key === 'name' ? 1 : '', page: '' }))}" class="${sort === key ? 'on' : ''}">${text}${sort === key ? icon('down', 14, up ? 'up' : '') : ''}</a>`;
  const field = document.activeElement?.id === 'q' ? document.activeElement : null, typed = field?.value, typing = field?.selectionStart ?? null; // typed on while this was read: it stays
  if (!draw(head, `${strip()}<div class="bar2"><span class="field" style="flex:0 1 330px">${icon('search', 16)}<input type="search" id="q" placeholder="Search a call sign ( / )" aria-label="Search a call sign" value="${esc(query.get('find') ?? '')}"></span>${pick('Rank', 'rank', [['', 'All'], ...RANKS.map((r) => [r.id, r.name])], query.get('rank') ?? '')}${pick('Phone', 'phone', PHONE, phone)}${pick('Show', 'show', SHOW, query.get('show') ?? '')}<span class="narrow">${pick('Sort', 'sort', [['last', 'Last played'], ['name', 'Name'], ['rp', 'Points'], ['battles', 'Battles'], ['won', 'Share won'], ['length', 'Usual length'], ['joined', 'Joined']], sort)}</span><span class="grow"></span>${button('Download', { id: 'csv', ic: 'download', attrs: d.total ? '' : 'disabled' })}</div>
    <section class="card">${d.rows.length ? table([[th('name', 'Player')], [th('rp', 'Rank')], [th('last', 'Last played')], [th('battles', 'Battles'), 'r'], [th('won', 'Won'), 'r'], [th('length', 'Usual length'), 'r'], ['Phone'], ['Worth a look']], d.rows.map((p) => ({ href: player(p.id), cells: [`<span class="cellunit">${portrait(p.rank)}${esc(p.name)}</span>`, `<b>${esc(rankInfo(p.rank).name)}</b><small>${plural(p.rp, 'point')}</small>`, p.last ? esc(when(p.last)) : '<span class="dim">Never</span>', whole(p.battles), p.kept ? `<b>${share({ n: p.won, of: p.kept }, 1)}</b>` : '-', clock(p.length), esc(p.phone ?? '-'), p.look ? chip(LOOK[p.look](p), 'warn') : ''] })), { cls: 'edge' }) : nothing('No player with these choices', 'Try another name or show everyone.', { ic: 'search' })}</section>${pager(d, set)}`)) return;
  const q = wrap.querySelector('#q');
  q.oninput = () => { clearTimeout(find); find = setTimeout(() => { if (q.isConnected) location.hash = set({ find: q.value.trim(), page: '' }); }, 300); };
  if (field) { q.value = typed; q.focus(); q.setSelectionRange(typing, typing); if (typed.trim() !== (query.get('find') ?? '')) q.oninput(); }
  wrap.querySelector('#csv').onclick = async (e) => { // the whole selection, page after page
    const b = e.target.closest('button'), rows = [];
    b.disabled = true;
    const p = new URLSearchParams(params); p.set('size', 100);
    for (let i = 0; i * 100 < d.total; i++) { p.set('page', i); const r = await call(`/admin/api/players/all?${p}`); if (!ctx.alive()) return; if (!r.ok) { toast('The list could not be read'); b.disabled = false; return; } rows.push(...r.data.rows); }
    saveFile('players.csv', 'text/csv', csv([['name', 'rank', 'points', 'last played', 'joined', 'battles', 'battles counted', 'won of those', 'usual length (s)', 'phone'], ...rows.map((r) => [r.name, rankInfo(r.rank).name, r.rp, r.last, r.joined, r.battles, r.kept, r.won, r.length === null ? '' : Math.round(r.length), r.phone])]));
    b.disabled = false; toast(`${plural(rows.length, 'player')} in players.csv. It holds call signs: do not share it`);
  };
}

/** What the owner can do for one player: [id, icon, name, what it says under it]. */
const DOES = [
  ['points', 'progress', 'Correct rank points or parts', (p) => `Now ${whole(p.rp)} points and ${whole(p.parts ?? 0)} parts`],
  ['name', 'person', 'Change the call sign', () => 'When a name is not acceptable'],
  ['download', 'download', 'Download everything about this player', () => 'For a privacy request'],
  ['pause', 'lock', (p) => (p.paused ? 'End the pause' : 'Pause this player'), (p) => (p.paused ? `Not in battles with people until ${when(p.paused, { time: true })}` : 'Not in battles with people until a date')],
  ['delete', 'close', 'Delete this player', () => 'Cannot be undone'],
];
/** Asks why, with what the action needs, and does it. */
function does({ wrap, act, again, go }, id, p, ranks) {
  const ask = (o, args, then = again) => askWhy(wrap, { ...o, run: async (reason, form) => { let got = null; const wrong = await act({ do: `player.${id}`, reason, player: p.id, ...args(form) }, (d) => { got = d; }); if (!wrong) then(got); return wrong; } });
  const number = (name, label, n, most = 1000000) => `<label>${label}<span>${whole(n)} now; it can only go up</span><input class="num" type="number" name="${name}" min="${n}" max="${most}" step="1" value="${n}" required></label>`;
  if (id === 'points') { const el = ask({ title: 'Correct points or parts', text: `${p.name} keeps everything. The stops of the Tour of Duty up to the new points give their units, looks and parts at once, the parts on top of what you fill in. That cannot be taken back.`, body: number('rp', 'Rank points', p.rp, p.rp + ranks.at(-1)) + number('parts', 'Parts', p.parts ?? 0), go: 'Correct it' }, (f) => ({ rp: Number(f.elements.rp.value), parts: Number(f.elements.parts.value), was: { rp: p.rp, parts: p.parts ?? 0 } }));
    el.addEventListener('close', () => { if (el.querySelector('.err').textContent) again(); }); // refused: the page shows the numbers of now
  }
  if (id === 'name') ask({ title: 'Change the call sign', text: `${p.name} sees the new name at once, and so does everybody else.`, body: '<label>New call sign<span>2 to 16 letters, digits or _</span><input name="name" maxlength="16" autocomplete="off" required></label>', go: 'Change it' }, (f) => ({ name: f.elements.name.value }));
  if (id === 'download') ask({ title: 'Download everything', text: 'One file with all that is kept about this player, and nothing of others. It also has what you did for this player and the reasons you wrote: read it before you send it, and only to the player.', go: 'Download' }, () => ({}), (d) => saveFile(`player-${p.name}.json`, 'application/json', JSON.stringify(d.file, null, 2)));
  if (id === 'pause' && p.paused) ask({ title: 'End the pause', text: `${p.name} meets people again from the next search.`, go: 'End it' }, () => ({ days: null }));
  else if (id === 'pause') ask({ title: 'Pause this player', text: `${p.name} gets the computer as opponent, and no battles with friends. A battle that runs is played to its end. The player is not told.`, body: '<label>For how many days<span>1 to 365</span><input class="num" type="number" name="days" min="1" max="365" step="1" value="7" required></label>', go: 'Pause' }, (f) => ({ days: Number(f.elements.days.value) }));
  if (id === 'delete') ask({ title: `Delete ${p.name}`, text: 'The rank, the units, the friends and the battles of this player are gone for good, and the name goes out of the change log. On the same phone the player begins again as a new one.', word: p.name, danger: true, go: 'Delete for good' }, () => ({}), () => go('#players/all'));
}

async function onePlayer(ctx) {
  const { call, draw, route, alive } = ctx, id = route.query.get('player') ?? '', back = `<a class="back" href="#players/all">${icon('left', 16)}Players</a>`;
  const r = await call(`/admin/api/players/one?player=${encodeURIComponent(id)}`);
  if (!alive() || r.status === 401) return;
  if (!r.ok) { draw({ title: 'Players', sub: '', back }, `<section class="card">${r.status === 404 ? nothing('This player is not there', 'The player was deleted, or the link is wrong.') : nothing('This player could not be read', r.status ? `The server answered ${r.status}.` : 'The server did not answer.', { ic: 'alerts', tone: 'warn' })}</section>`); return; }
  const { player: p, own, usual, speed, ranks, line, units, last } = r.data, info = rankInfo(p.rank), next = ranks[p.rank], of = (x, k) => ({ n: x[k], of: x.n });
  const small = (label, value, sub) => `<div class="card mini"><span>${label}</span><p><b class="big">${esc(value)}</b><small>${esc(sub)}</small></p></div>`;
  const all = line.length ? daysOf(line[0].day, line.at(-1).day) : []; let rp = null;
  const at = new Map(line.map((l) => [l.day, l.rp])), values = all.map((x) => (rp = at.get(x) ?? rp));
  const outcome = { win: ['Won', 'good'], loss: ['Lost', 'bad'], draw: ['Draw', 'soft'] };
  if (!draw({ title: p.name, back, pic: portrait(p.rank, 'l'), sub: `${info.name}, ${plural(p.rp, 'point')}${next ? `, ${whole(next - p.rp)} to ${rankInfo(p.rank + 1).name}` : ''}. ${plural(p.parts ?? 0, 'part')}. Joined ${when(p.joined)}, played ${own.last ? when(own.last) : 'never'}. ${p.signed ? 'Signed in' : 'Not signed in'}, ${plural(p.friends, 'friend')}${p.inviter ? `, invited by ${p.inviter}` : ''}${p.paused ? `. Paused until ${when(p.paused, { time: true })}` : ''}` },
    `<div class="kpis five">${small('Battles', whole(p.battles), `${some(p.battles / Math.max(1, p.span))} a day`)}${small('Won', share(of(own, 'won')), `usual ${share(of(usual, 'won'))}`)}${small('Usual length', clock(own.length), `usual ${clock(usual.length)}`)}${small('Left early', share(of(own, 'walked')), `usual ${share(of(usual, 'walked'))}`)}${small('Speed', speed.n ? `${Math.round(speed.fps)} fps` : '-', speed.model ?? speed.phone ?? 'not measured')}</div>
    <div class="kpis">${small('Units wrecked', whole(p.destroyed), 'since the first battle')}${small('Units built', whole(p.built), 'ordered, since 24 December')}${small('Hits landed', whole(p.hits), 'direct hits and beams')}${small('Hits taken', whole(p.hitsTaken), 'direct hits and beams')}</div>
    <div class="grid"><div class="s8">${card('Rank points', 'After the last battle of each day', values.length > 1 ? lines(all.map(dayName), [{ name: 'Points', tone: 'blue', values }], { area: true, h: 280, label: 'Rank points per day' }) : nothing('One day of battles is no line yet'))}</div>
    <div class="s4">${card('Takes into battle', units.length ? `Share of the last ${plural(units[0].of, 'battle')}` : '', units.length ? meters(units.slice(0, 6).map((u) => ({ pic: unitPic(u.id), label: unitName(u.id), n: u.n, of: u.of, value: share(u) }))) : nothing('Nothing yet'))}</div>
    <div class="s8">${card('Last battles', '', last.length ? table([['Ended'], ['Result'], ['How'], ['Length', 'r'], ['Against'], ['Points', 'r']], last.map((b) => ({ href: hrefOf('battles/all', { battle: b.battle, vs: 'all', player: p.id, days: 365 }), cells: [esc(when(b.at)), `<b class="${outcome[b.outcome]?.[1] ?? ''}">${outcome[b.outcome]?.[0] ?? '-'}</b>`, REASON[b.reason] ?? '-', `<b>${clock(b.seconds)}</b>`, esc(b.foe ?? (b.vs === 'person' ? 'A player who is gone' : 'Computer')), b.points === null ? '-' : `<b>${signed(b.points)}</b>`] }))) : nothing('No battle yet'), { right: last.length ? `<a class="link" href="${esc(hrefOf('battles/all', { player: p.id, vs: 'all', days: 365 }))}">All battles</a>` : '' })}</div>
    <div class="s4">${card('Actions', 'Every action asks for a reason and is kept', `<ul class="does">${DOES.map(([id, ic, name, sub]) => `<li><button type="button" data-does="${id}"${id === 'delete' ? ' class="last"' : ''}>${icon(ic, 22)}<span><b>${esc(typeof name === 'function' ? name(p) : name)}</b><small>${esc(sub(p))}</small></span>${icon('right', 18)}</button></li>`).join('')}</ul>`)}</div></div>`)) return;
  for (const b of ctx.wrap.querySelectorAll('[data-does]')) b.onclick = () => does(ctx, b.dataset.does, p, ranks);
}
