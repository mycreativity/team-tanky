// Friends, links and challenges on the page (#399): between the server's messages (src/net/journey_protocol.js, #393) and the screens
// (screens/friends). Pure: app.js gives it the store, the link, the router and what the page can do; tests/journey_friends_page.test.js steps it.
//
//   store.friends      null (not known yet) | [Friend + at: this page's clock when it came]
//   flow.front(on)     the app is on the screen or went to the back. Said to the server at every change and after every welcome: only a
//                      player who is there is ever put into a battle by a friend
//   flow.open(code)    somebody came in through a link. Kept on the device until the server has answered, so a new player first picks a name
//                      and a look, and a lost connection loses nothing
//   flow.check()       the question (J11c), when there is one and the page is free: never over a battle, a result or another question. It may take
//                      the place of J06: the search goes on, and app.js brings J06 back when `flow.asked` (what came of the question) is there
//   flow.hide()        a found battle takes the screen: the question goes unanswered and comes again after it
//   flow.shared()      the player sent the link (J11e, 12): back to the hangar with a word, said once the app is on the screen again
//   flow.challenge(friend), answer(friend, yes), remove(friend), renew(), link()      for the screens; each says what came of it
//
// A question comes once for every yes of the friend, also over a restart of the app (kept on the device). Put away without an answer it stays in
// the list and on the people button.

export const INVITE_KEY = 'wolfram.invite';
export const ASKED_KEY = 'wolfram.asked'; // {friend: the time of the yes that the question was put for}
const CODE = /^[A-Za-z0-9]{6,32}$/;
const SAME_MS = 10000; // two times of a yes this close are the same yes: the server says how long ago it was, in whole seconds

export const NEWS_MS = 6000;
export const RATE_MS = 20000; // a link that came too soon after others is tried again after this
export const SAY = {
  welcome: (n) => `You and ${n} are friends. ${n} has been challenged.`,
  asked: (n) => `${n} has been challenged.`,
  busy: (n) => `${n} is in a battle. You will hear when ${n} is free.`,
  told: (n) => `${n} will hear that you are ready.`,
  no: (n) => `${n} cannot play now.`,
  fell: () => 'The battle did not start. The challenge stays open.',
  'no-invite': () => 'This invite no longer works.',
  full: () => 'One of you has no room for more friends.',
  over: () => 'That challenge is over.',
  sent: () => 'Invite sent. You will be notified when your friend is in.',
};

const BAD = new Set(['no', 'fell', 'no-invite', 'full', 'over']); // it did not work: a red dot (#492)

/** How many friends wait for an answer: the number on the people button. */
export const asking = (friends) => (friends ?? []).filter((f) => f.challenge?.state === 'ask').length;

const BEGUN_MS = 5000;

export function createFriendsFlow({ store, link, router, toast, free, onError = () => {}, storage = null, now = () => performance.now(), wall = Date.now, wait = setTimeout }) {
  let shown = true; // the app is on the screen
  let sent = false; // the link was sent, and the player is not back in the app yet
  let told = null; // what the server knows of that, on this connection
  const seen = new Map(putBefore()); // friend -> when (wall clock) the yes was that the question has been put for
  let card = null; // the friend the question is open for
  let asked = null; // while the question is open, and its answer on its way: a promise of that answer
  let opening = false;
  let sending = 0; // a yes or a challenge on its way to the server
  let begun = -Infinity; // the server said that a battle begins; its `found` comes with that
  let held = []; // news that waits: for the end of a battle, or for the one before it
  let saying = false;
  let again = -Infinity; // a link is not tried before this
  let fell = null; // the battle whose news was told: the server may send it once more after a new connection
  const offs = [];

  const online = () => { const s = store.get(); return s.conn === 'online' && !!s.player; };
  const say = (what, name) => toast(SAY[what](name), { news: true, good: !BAD.has(what) });
  const stamp = (f) => ({ ...f, at: now(), yes: f.challenge ? wall() - f.challenge.ago * 1000 : 0 });
  function putBefore() { try { return Object.entries(JSON.parse(storage?.getItem(ASKED_KEY)) ?? {}); } catch { return []; } }
  const remember = () => { try { storage?.setItem(ASKED_KEY, JSON.stringify(Object.fromEntries(seen))); } catch { /* no storage: this visit only */ } };
  const put = (friends) => {
    for (const id of seen.keys()) if (!friends.some((f) => f.id === id && f.challenge?.state === 'ask') && seen.delete(id)) remember(); // answered or over: the next yes is a new one, however soon
    store.set({ friends }); check();
  };

  let due = false;
  /** Once for a welcome, however many listeners hear of it. */
  function meet() { told = null; if (due) return; due = true; queueMicrotask(() => { due = false; hello(); }); }
  async function hello() {
    if (!online()) return;
    if (told !== shown) { told = shown; link.ask('app.front', { front: shown }); }
    const a = await link.ask('friends.get');
    if (a.ok && Array.isArray(a.friends)) put(a.friends.map(stamp)); // an older server says 'unknown-ask': the list stays unknown
    use();
  }

  // --- a link ---

  const kept = () => { try { return storage?.getItem(INVITE_KEY) ?? null; } catch { return null; } };
  const keep = (code) => { try { if (code) storage?.setItem(INVITE_KEY, code); else storage?.removeItem(INVITE_KEY); } catch { /* no storage: this visit only */ } };
  let code = kept();
  async function use() {
    if (!code || opening || !shown || now() < again || !online() || store.get().player.setup !== 'done' || !free.battle()) return;
    opening = true;
    const mine = code, a = await link.ask('invite.open', { code: mine });
    opening = false;
    if (!a.ok && ['offline', 'old', 'timeout', 'server', 'rate', 'setup', 'in-battle', 'no-player'].includes(a.error)) { if (a.error === 'rate') { onError(a.error); again = now() + RATE_MS; wait(use, RATE_MS); } return; } // tried again after the next welcome or battle
    if (code === mine) { code = null; keep(null); }
    if (a.ok) { if (a.state !== 'battle') say(a.fresh ? 'welcome' : a.state, a.friend.name); }
    else if (SAY[a.error]) say(a.error); // 'own': nothing, the app is open
    use(); // another one came meanwhile
  }

  // --- the question ---

  const open = () => (store.get().friends ?? []).filter((f) => f.challenge?.state === 'ask');
  function check() {
    if (held.length && !saying && free.battle() && free.dialog()) { const h = held.shift(); saying = true; wait(() => { saying = false; check(); }, NEWS_MS); say(h.what, h.name); }
    if (card) { // answered on another device, taken back, or over
      if (!open().some((f) => f.id === card)) { card = null; if (router.current?.route === 'challenge') router.back({ force: true }); }
      return;
    }
    if (asked || !free.battle() || !free.dialog()) return;
    const f = open().filter((x) => !(Math.abs((seen.get(x.id) ?? -Infinity) - x.yes) < SAME_MS)).sort((a, b) => b.yes - a.yes)[0]; // the newest first
    if (!f) return;
    seen.set(f.id, f.yes);
    remember();
    card = f.id;
    asked = router.dialog('challenge', { friend: f }).then((yes) => {
      if (card !== f.id) return null; // closed from here
      card = null;
      return yes === true || yes === false ? api.answer(f, yes) : null;
    }).then((out) => { asked = null; queueMicrotask(check); return out; }); // the next one
  }

  async function yes(what, friend, args = {}) {
    sending++;
    const a = await link.ask(what, { friend: friend.id, ...args }).finally(() => { sending--; });
    if (a.ok && a.state === 'battle') begun = now();
    if (a.ok) { if (a.state && a.state !== 'battle') say(a.state, friend.name); } else if (SAY[a.error]) say(a.error); else onError(a.error);
    return a;
  }

  const api = {
    front(on) {
      if (shown === !!on) return;
      shown = !!on;
      if (shown && sent) { sent = false; say('sent'); }
      if (online()) { told = shown; link.ask('app.front', { front: shown }); }
      use(); // a link that brought the app back: after the server knows that the player is there
    },
    open(value) {
      const c = String(value ?? '');
      if (!CODE.test(c)) return false;
      code = c;
      keep(c);
      use();
      return true;
    },
    check() { check(); use(); },
    challenge: (friend) => yes('challenge.send', friend),
    answer: (friend, on) => yes('challenge.answer', friend, { yes: !!on }),
    async remove(friend) { const a = await link.ask('friend.remove', { friend: friend.id }); if (!a.ok) onError(a.error); return a; },
    async renew() { const a = await link.ask('invite.renew'); if (!a.ok) onError(a.error); return a; },
    link: () => link.ask('invite.link'),
    shared() {
      link.ask('invite.shared'); // only counted (#460)
      if (router.current?.route === 'friends') router.home(); // else the player, or a question, went on already
      if (shown) say('sent'); else sent = true;
    },
    hide() {
      if (!card) return;
      seen.delete(card);
      remember();
      card = null;
      if (router.current?.route === 'challenge') router.back({ force: true });
    },
    get asked() { return asked; },
    /** Something a reload would throw away (#112): the question that is open, an answer on its way, a battle that is about to be found. */
    get busy() { return !!asked || opening || sending > 0 || now() - begun < BEGUN_MS; },
    get pending() { return code; },
    off() { for (const off of offs.splice(0)) off(); },
  };

  offs.push(
    store.on((s) => (s.conn === 'online' ? s.player?.id ?? null : null), () => meet()), // also a player made on this connection
    link.on('welcome', () => meet()), // a second welcome on a page that was online already
    store.on((s) => s.player?.setup, () => use()),
    store.on((s) => `${s.results.length}|${s.battle?.phase}`, () => api.check()), // the last result is seen, a battle is over
    link.on('friend', (m) => {
      const list = store.get().friends ?? [];
      if (m.gone !== undefined) { seen.delete(m.gone); put(list.filter((f) => f.id !== m.gone)); } else put([...list.filter((f) => f.id !== m.friend.id), stamp(m.friend)]);
    }),
    link.on('friend.news', (m) => { if (!SAY[m.what] || (m.battle && m.battle === fell)) return; fell = m.battle ?? fell; held.push({ what: m.what, name: m.name }); check(); }),
  );
  meet();
  return api;
}
