// What a line of the server's log may say (#464): a fixed list of events, each with its own fields and nothing else. HARD RULE of the owner:
// no personal information in the logs: no name, no player id, no address, no text somebody typed and no message of an error (it can hold
// what somebody typed). Of an error: its kind, its code and the place in our own files. The code of a battle stays (30 days, log_book.js).
// The sentence is made when it is read (textOf), so nothing has to be written in a battle.

const int = (max) => (v) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= max ? Math.round(v) : undefined);
const like = (re) => (v) => (typeof v === 'string' && re.test(v) ? v : undefined);
const word = (...words) => (v) => (words.includes(v) ? v : undefined);
/** Every field a line can have, and what is allowed in it. */
export const FIELDS = {
  seconds: int(86400), times: int(1e6), n: int(1e9), rank: int(99), version: int(1e6), from: int(1e6), to: int(1e6), port: int(65535), fps: int(1000), units: int(10000), winner: int(1), protocol: int(1e6),
  reason: word('buildings', 'time', 'left', 'server'), vs: word('person', 'stand-in', 'computer'), kind: word('rules', 'progress'), signal: word('SIGTERM', 'SIGINT'), sort: word('battle', 'hangar'),
  ask: like(/^[a-z]{1,20}\.[a-z]{1,20}$/i), part: like(/^[a-z]{1,20}(\/[a-z]{1,20})?$/), // names of asks and pages: the parsers know no others
  error: word('Error', 'TypeError', 'RangeError', 'ReferenceError', 'SyntaxError', 'AggregateError'), code: like(/^[A-Z0-9_]{1,40}$/), place: like(/^(server|src)\/[\w/]{1,80}\.js:\d{1,6}$/),
};
const FAULT = ['error', 'code', 'place', 'times'];

const clock = (s) => `${Math.floor(s / 60)}:${String(Math.round(s) % 60).padStart(2, '0')}`;
const HOW = { buildings: 'HQ destroyed', time: 'time ran out', left: 'a player left', server: 'ended by the server' };
const KIND = { rules: 'Rules', progress: 'Progress' };
const more = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`;

/** what -> [level, part, its fields, its sentence]. */
export const EVENTS = {
  'server.start': ['info', 'server', ['port'], (d) => `Listening on port ${d.port}`],
  'server.stop': ['info', 'server', ['signal'], (d) => `${d.signal ?? 'Asked to stop'}: closing`],
  'server.failed': ['error', 'server', FAULT, () => 'A part of the server failed'],
  'server.send': ['error', 'net', FAULT, () => 'A message could not be sent'],
  'page.old': ['info', 'net', ['protocol'], (d) => `A page of an older version (protocol ${d.protocol}) was asked to reload`],
  'battle.away': ['info', 'net', [], () => 'A player lost the connection'],
  'battle.back': ['info', 'net', ['seconds'], (d) => `A player is back after ${d.seconds} s`],
  'search.start': ['info', 'match', ['vs'], (d) => (d.vs === 'computer' ? 'The computer was asked for' : 'Search started')],
  'search.stop': ['info', 'match', ['seconds'], (d) => `Search stopped after ${d.seconds} s`],
  'search.found': ['info', 'match', ['vs', 'seconds'], (d) => ({ person: `Two people found each other after ${d.seconds} s`, 'stand-in': `Nobody there after ${d.seconds} s: the computer plays`, computer: 'A battle against the computer' })[d.vs] ?? 'People found each other, or the computer plays'],
  'search.failed': ['error', 'match', FAULT, () => 'The search failed'],
  'battle.start': ['info', 'battle', ['vs'], (d) => `Battle started, ${{ person: 'two people', 'stand-in': 'the computer filled in', computer: 'against the computer' }[d.vs]}`],
  'battle.end': ['info', 'battle', ['reason', 'seconds', 'winner'], (d) => `Battle ended: ${HOW[d.reason]} after ${clock(d.seconds ?? 0)}, ${d.winner === undefined ? 'a draw' : `side ${d.winner + 1} won`}`],
  'battle.failed': ['error', 'battle', FAULT, () => 'A battle failed and was ended'],
  'battle.after': ['error', 'battle', FAULT, () => 'The seconds after a battle failed'],
  'battle.bot': ['error', 'battle', FAULT, () => 'The computer player stopped'],
  'battle.log': ['error', 'battle', FAULT, () => 'A battle is not in the list of battles'],
  'battle.slow': ['warning', 'speed', ['fps', 'units', 'seconds'], (d) => `${more(d.seconds, 'second')} under 30 fps${d.fps === undefined ? '' : `, the slowest ${d.fps}`}${d.units === undefined ? '' : ` with ${more(d.units, 'unit')} in view`}`],
  'result.waits': ['error', 'battle', [...FAULT, 'n'], () => 'A result is not stored yet, tried again'],
  'result.lost': ['error', 'battle', ['n'], (d) => `The server stopped before ${more(d.n, 'result')} could be stored`],
  'result.uncounted': ['error', 'battle', FAULT, () => 'A battle is not in the numbers of the control room'],
  'player.rank': ['info', 'player', ['rank'], (d) => `A player rose to rank ${d.rank}`],
  'player.new': ['info', 'player', [], () => 'A new player'],
  'ask.failed': ['error', 'journey', [...FAULT, 'ask'], (d) => `${d.ask ?? 'A question of the app'} failed`],
  'hello.failed': ['error', 'journey', FAULT, () => 'A player could not come in'],
  'journey.failed': ['error', 'journey', FAULT, () => 'Something after a message failed'],
  'friends.failed': ['error', 'friends', FAULT, () => 'Something with friends failed'],
  'invite.failed': ['error', 'friends', FAULT, () => 'The page behind an invitation could not be made'],
  'speed.lost': ['error', 'speed', [...FAULT, 'sort'], (d) => `The speed of a ${d.sort === 'hangar' ? 'visit to the hangar' : 'battle'} is not stored`],
  'crash.lost': ['error', 'speed', FAULT, () => 'A crash report is not stored'],
  'published': ['info', 'rules', ['kind', 'version'], (d) => `${KIND[d.kind]} version ${d.version} is live`],
  'published.failed': ['error', 'rules', [...FAULT, 'kind'], (d) => `${KIND[d.kind]}: a version could not be saved`],
  'published.unread': ['error', 'rules', [...FAULT, 'kind'], (d) => `${KIND[d.kind]}: the versions could not be read, tried again`],
  'published.changed': ['warning', 'rules', ['kind', 'version'], (d) => `${KIND[d.kind]} version ${d.version} holds values the game no longer has`],
  'alerts.failed': ['error', 'server', FAULT, () => 'The hourly check of the alerts did not work'],
  'admin.failed': ['error', 'server', [...FAULT, 'part'], () => 'A page of the control room could not be read'],
  'database.lost': ['error', 'database', FAULT, () => 'A connection was lost'],
  'database.schema': ['info', 'database', ['from', 'to'], (d) => `The tables went from version ${d.from} to ${d.to}`],
  'database.prune': ['error', 'database', FAULT, () => 'Old lines could not be removed'],
  'counts.waits': ['warning', 'database', FAULT, () => 'Counts are not stored yet'],
  'counts.dropped': ['warning', 'database', ['n'], (d) => `${more(d.n, 'count')} dropped: too many were waiting`],
  'logs.dropped': ['warning', 'server', ['n'], (d) => `${more(d.n, 'line')} of this log dropped: too many were waiting`],
};
export const LEVELS = ['info', 'warning', 'error'];
export const PARTS = [...new Set(Object.values(EVENTS).map((e) => e[1]))];

/** What of an error may be kept: {error, code, place}. */
export function faultOf(err) {
  const place = /[/(]((?:server|src)\/[\w/]+\.js:\d+)/.exec(String(err?.stack ?? '').split('\n').filter((l) => /^\s+at /.test(l) && !l.includes('node_modules')).join('\n'))?.[1];
  return { error: Object.hasOwn(FIELDS, 'error') && FIELDS.error(err?.name) ? err.name : 'Error', code: typeof err?.code === 'string' ? err.code : undefined, place };
}

/** An error for the console, without its message: that can repeat what a player typed or a value the database refused. */
export const errorText = (err) => { const f = faultOf(err); return `${f.code ?? f.error}${f.place ? ` at ${f.place}` : ''}`; };

/** The line that is kept of `what` with `more` {battle, err, ...fields}: {level, part, what, battle, data}, or null for no known event. A field that is not listed, or holds something else, is left out. */
export function lineOf(what, { battle = null, err = null, ...fields } = {}) {
  if (!Object.hasOwn(EVENTS, what)) return null;
  const [level, part, allowed] = EVENTS[what], from = { ...fields, ...(err && faultOf(err)) }, data = {};
  for (const key of allowed) { const v = from[key] === undefined ? undefined : FIELDS[key](from[key]); if (v !== undefined) data[key] = v; }
  return { level, part, what, battle: /^[\w-]{1,64}$/.test(battle ?? '') ? battle : null, data };
}

/** The sentence of a stored line. */
export function textOf({ what, data }) {
  if (!Object.hasOwn(EVENTS, what)) return what; // an older version's
  const tail = [data.error !== 'Error' && data.error, data.code].filter(Boolean).join(' ');
  return `${EVENTS[what][3](data)}${tail ? `: ${tail}` : ''}${data.times > 1 ? ` (${data.times} times)` : ''}`;
}
/** The fields that choose the words of a sentence, and what they can hold. */
const CHOICES = { reason: Object.keys(HOW), vs: ['person', 'stand-in', 'computer'], kind: Object.keys(KIND), sort: ['battle', 'hangar'], signal: ['SIGTERM', 'SIGINT'], winner: [0, 1] };
const PICKS = Object.keys(CHOICES);
/** The SQL of what tells the sentences of line `l` apart: its event and those fields. */
export const SENTENCE = `concat_ws('|', l.what, ${PICKS.map((k) => `coalesce(l.data->>'${k}', '')`).join(', ')})`;
/** The sentences (as SENTENCE) that hold `text`: what a search in the log looks for. The numbers in them are not searched. */
export function sentencesWith(text) {
  const t = text.toLowerCase(), out = [];
  for (const [what, [, , fields]] of Object.entries(EVENTS)) {
    let all = [{}];
    for (const k of PICKS) if (fields.includes(k)) all = all.flatMap((d) => [d, ...CHOICES[k].map((v) => ({ ...d, [k]: v }))]);
    for (const data of all) if (what.includes(t) || textOf({ what, data }).replaceAll('undefined', '').toLowerCase().includes(t)) out.push([what, ...PICKS.map((k) => data[k] ?? '')].join('|'));
  }
  return out;
}
