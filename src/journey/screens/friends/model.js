// What the friends' screens show (J11a to J11f, #399), without DOM. A Friend: src/net/journey_protocol.js, with `at`: the page's clock when it came.
import { rankInfo } from '../../data/ranks.js';

const many = (n, what) => `${n} ${what}${n === 1 ? '' : 's'} ago`;
/** Seconds as words: 'just now', '5 minutes ago', '3 hours ago', '2 days ago'. */
export function agoText(seconds) {
  const m = Math.floor(seconds / 60);
  return m < 1 ? 'just now' : m < 60 ? many(m, 'minute') : m < 1440 ? many(Math.floor(m / 60), 'hour') : many(Math.floor(m / 1440), 'day');
}

const order = (f) => (f.challenge?.state === 'ask' ? 0 : { hangar: 1, battle: 2 }[f.state] ?? 3);

/** The list: {empty, offline, rows: [{id, name, rank, portrait, tone: 'free' | 'busy' | 'away', ready, line, action: 'play' | 'challenge' | null}]}. */
export function view(state, now) {
  const friends = state.friends ?? [];
  const seen = (f) => f.seen + (now - f.at) / 1000;
  const rows = [...friends].sort((a, b) => order(a) - order(b) || (order(a) === 3 ? seen(a) - seen(b) : 0) || a.name.localeCompare(b.name)).map((f) => {
    const ask = f.challenge?.state === 'ask', ready = ask && f.challenge.now, r = rankInfo(f.rank);
    return {
      id: f.id, name: f.name, rank: r.name, portrait: r.portrait, ready,
      tone: f.state === 'hangar' ? 'free' : f.state === 'battle' ? 'busy' : 'away',
      line: ready ? 'Ready to play now' : f.state === 'hangar' ? 'In the hangar' : f.state === 'battle' ? 'In a battle' : `Last seen ${agoText(seen(f))}`,
      action: ask ? 'play' : f.challenge ? null : 'challenge',
    };
  });
  return { known: Array.isArray(state.friends), empty: Array.isArray(state.friends) && !rows.length, offline: state.conn !== 'online', rows };
}

/** The question J11c: {title, name, portrait, line, ready}. `wall`: the time of day now, in ms; `now`: the page's clock. */
export function question(f, { now, wall }) {
  const r = rankInfo(f.rank), c = f.challenge ?? {};
  const at = new Date(wall - (c.ago ?? 0) * 1000 - (now - f.at));
  const two = (n) => String(n).padStart(2, '0');
  return {
    title: c.first ? 'You are challenged' : 'Ready to play', name: f.name, portrait: r.portrait, ready: !!c.now,
    line: `${r.name} · ${c.now ? 'ready to play now' : `was ready at ${two(at.getHours())}:${two(at.getMinutes())}`}`,
  };
}

export const REMOVE = (name) => ({ title: `Remove ${name}?`, text: `You are no longer friends, and ${name} cannot come back through your link.`, yes: 'Remove' });
export const RENEW = { title: 'Make a new link?', text: 'The link you sent before stops working. Your friends stay your friends.', yes: 'New link' };
export const KEEP = 'Keep';
export const NOBODY = { title: 'Play somebody you know', text: 'Send your link. Whoever opens it becomes your friend and challenges you at once.' };
