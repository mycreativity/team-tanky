// The way from the hangar into a battle and back (#279), in place of the provisional trip of #267. Pure: no DOM and no Three.js. app.js
// gives it the store, the link, the battle (`host`) and the screens (`ui`); tests/journey_trip.test.js steps it with stand-ins.
//
//   phase 'hangar'                 nothing runs. A battle that still runs without this page (store.battle 'running', link.battle null)
//                                  opens J03f once the connection is there: Back to battle, or Give up after a question.
//         'searching'  (J06)       search.start; Cancel (or back) at every moment, also in the second after `found`, before J07 shows.
//         'found'      (J07)       the horn, then J07: the level loads (host.start), then battle.ready; the countdown shows 3, 2, 1. The
//                                  battle comes on screen when the room says 'playing' (both pages hear it in the same step of the server)
//                                  and the level is there: a slow page holds nobody up, the server starts after LEVEL_GRACE anyway.
//         'rejoin'                 battle.back after J03f: J07 while the level loads (the first battle of the page), then the battle.
//         'battle'                 store.battle is 'running'. A connection that stays away LOST_MS, or the button of J08j (away()),
//                                  goes to the hangar; the battle runs on and J03f takes it up again. Lost while J07 shows: J08j too
//                                  (ui.lost), with the same rules: back by itself, or the hangar after LIMIT_MS or its button (away()).
//   A rematch (#354) is a `found` with `rematch`, often while J09 is still over the battle that was (the card closes itself): from 'over' or
//   the hangar straight into J07b.
//
//         'over'                   the result: the battlefield stays behind J09 for as long as that is open (#454); its Continue (#281) leads to the hangar (done()).
//                                  A battlefield without J09 is a dead end (#361), so while this lasts a timer always runs: no J09 after ui/battle_end.js
//                                  endTimes().leave, or none any more (two looks, STAY_MS apart: back puts it away for a moment), and it is the hangar.
//                                  ui.home() leaves the result and the rewards on screen: only the battle goes from under them.
//
// A reload that stays (a new version, another preset: mark() just before it) during found, rejoin or a battle goes straight back to the
// battle after the reload, without J03f: sessionStorage BACK_KEY holds {id, at} for BACK_MS (the plan: `sessionStorage['wolfram.back']`).
// Closing the app ends the session, so it opens on J03f, as the design says.
//
// #500: a page draws one level. A battle on another one than it has built (two people whose pages have different ones) is such a reload too.
//
// A late answer, a late `found` or a level that finishes loading after the player has gone elsewhere changes nothing (`token`).
// Nothing here knows whether the opponent is a person or the computer, and nothing may (#269): one path for both. The one exception is
// the player's own choice, Fight the AI (search({vs: 'computer'}), #283): no search to pretend (no J06, no horn), the server finds the
// computer at once, J07 says so (battle.vs) and the 3, 2, 1 follows.
//
// host: {built, elsewhere?(level) and reload(wanted) (#500; wanted(): whether this battle still is the one), start(level) -> Promise, warm?(), enter(), park(), preload?(), progress() -> 0..1}
// ui:   {search() -> Promise<'cancel' | null>, closeSearch(), horn(), meet?(battle) (its pictures, asked for before J07), versus(battle), home(), running(battle) -> Promise<'back' | 'giveup' | null>,
//        fade?() -> Promise (J06 fades out; Cancel still counts), closeRunning(), giveUp() -> Promise<boolean>, say(what), inHangar() -> boolean, lost?(on) (J08j over J07: on while the connection is away),
//        resultUp?() -> boolean (J09 is on the screen)}

import { AI_DIFFICULTIES } from '../ui/settings.js';
import { endTimes } from '../ui/battle_end.js';

export const LOST_MS = 60000; // #280 (J08j): a connection that stays away this long in a battle leads to the hangar; the battle goes on
export const BACK_KEY = 'wolfram.back'; // sessionStorage: {id, at} of the battle a reload left
export const BACK_MS = 120000; // older than this, the mark counts for nothing: J03f asks
export const QUEUE_MS = 1000; // Fight the AI: no `found` this long (every place taken, BATTLE_CAP) opens J06 after all, with its place and Cancel
export const STAY_MS = 1000; // how often it is looked at whether J09 is still there over the battlefield
export const HORN_MS = 900; // found: the horn, then J06 fades into J07 (the plan's decision 5: no doors)

/** The Person of the player itself, as `found` has it for both. */
export const personOf = (p) => (p ? { name: p.name, rank: p.rank, sticker: p.sticker, camo: p.camo } : null);

export function createTrip({
  store, link, host, ui, now = () => performance.now(),
  setTimeout: later = globalThis.setTimeout.bind(globalThis), clearTimeout: cancel = globalThis.clearTimeout.bind(globalThis),
  afterResultMs = (result) => endTimes(result).leave, lostMs = LOST_MS, hornMs = HORN_MS, queueMs = QUEUE_MS,
  session = null, wall = () => Date.now(), // sessionStorage (null: none, private mode) and a clock that goes on over a reload
}) {
  let phase = 'hangar';
  let b = null; // {id, me, foe, side, level}: the battle this page goes to, or is in
  let token = 0; // one more every time a battle or search is left: what an older one finishes is not used
  let loaded = false, playing = false, shown = false;
  let stopping = 0; // search.stop asks on their way: a `found` meanwhile is the server's to undo
  let lastFound = null;
  let lostTimer = null, overTimer = null;
  let overAt = 0; // when the battle was over
  let sid = 0; // one more for every J06 that opens
  let asking = null; // the id J03f is open for
  let quietFor = null; // J03f was put away for this battle: not again until the next welcome or a tap on Into battle
  let askedDifficulty;
  let vs = 'any'; // what the last search asked for: 'any', or 'computer' (Fight the AI)
  const offs = [];

  const clear = (t) => { if (t !== null) cancel(t); return null; };
  const battleOf = (m) => ({ id: m.battle ?? m.id, me: m.me, foe: m.foe, side: m.side, level: m.level, looks: m.looks, entered: true, ...(m.score && { score: m.score }), ...(m.rematch && { rematch: m.rematch }), ...(vs === 'computer' ? { vs, ...(askedDifficulty && { difficulty: askedDifficulty }) } : {}) }); // entered (#332): this page took the battle through the trip, so analytics counts it

  // --- searching ---

  function openSearch() {
    store.set({ search: { state: 'searching', elapsed: 0, at: now() } });
    const mine = ++sid;
    ui.search().then(() => { if (sid === mine && (phase === 'searching' || (phase === 'found' && !shown))) stop(); }); // Cancel, back, or a tap beside it
  }

  /** Into battle (`vs` 'any'), or Fight the AI (`vs` 'computer': no J06, the server finds it at once). */
  function search({ vs: asked = 'any', difficulty } = {}) {
    if (phase !== 'hangar') return;
    phase = 'searching';
    quietFor = null;
    vs = asked === 'computer' ? 'computer' : 'any';
    askedDifficulty = vs === 'computer' && AI_DIFFICULTIES.includes(difficulty) ? difficulty : undefined; // #332: rides on the battle record
    host.preload?.();
    const mine = token;
    if (vs === 'any') openSearch();
    else later(() => { if (token === mine && phase === 'searching') openSearch(); }, queueMs); // waiting for a place: J06 says so, with Cancel
    link.ask('search.start', { vs, ...(vs === 'computer' && AI_DIFFICULTIES.includes(difficulty) && { difficulty }) }).then((a) => {
      if (a.ok || token !== mine || phase !== 'searching') return;
      if (a.error === 'offline' || a.error === 'old' || a.error === 'timeout') return; // the link asks again by itself when the connection is back
      toHangar();
      if (a.error === 'in-battle' && a.battle) store.set({ battle: { ...a.battle, phase: 'running', at: now() } }); // J03f (check)
      else ui.say(a.error);
      check();
    });
  }

  /** Cancel: back to the hangar at once; the server is told. Too late (the countdown runs): into the battle after all. */
  function stop() {
    if (phase !== 'searching' && !(phase === 'found' && !shown)) return;
    toHangar();
    stopping++;
    link.ask('search.stop').then((a) => {
      stopping--;
      if (phase === 'hangar' && store.get().battle && store.get().battle.phase !== 'running') store.set({ battle: null });
      if (!a.ok && a.error === 'started' && lastFound && phase === 'hangar') follow(lastFound, false);
    });
  }

  /** Out of a search or a J07 that has not started, without a word. */
  function toHangar() {
    const was = phase;
    vs = 'any';
    token++;
    phase = 'hangar';
    b = null;
    store.set({ search: null, battle: null });
    ui.lost?.(false);
    if (was === 'searching' || !shown) ui.closeSearch(); else ui.home();
    shown = false;
  }

  // --- found, loading, the countdown ---

  function follow(m, fromSearch) {
    b = battleOf(m);
    const mine = ++token;
    phase = 'found';
    loaded = playing = shown = false;
    if (store.get().battle?.id !== b.id) store.set({ search: null, battle: { ...b, phase: 'found' } }); // after a stop that came too late the store was emptied
    try { ui.meet?.(b); } catch (err) { console.warn('the pictures of J07:', err); } // #456: nothing waits for them
    const show = () => {
      if (token !== mine) return;
      shown = true; // first: J07 takes J06's place, which then answers null
      const up = ui.versus(b);
      loading();
      load(mine, up);
    };
    const fade = () => { if (token !== mine) return; const f = ui.fade?.(); if (f) f.then(show); else show(); }; // J06 and Cancel stay through the fade; the level loads after it
    if (fromSearch) { ui.horn(); later(fade, hornMs); } else show();
  }

  /** `up`: J07 on its way up. */
  function load(mine, up = null) {
    if (host.elsewhere?.(b.level)) { // #500: the page was built for the other valley; the new one goes straight back here
      const go = () => { if (token === mine) { mark(); host.reload(() => token === mine); } };
      Promise.resolve(up).then(go, go); // not before J07 is up: J06 going takes a step back in the history, and that step cancels a reload
      return;
    }
    let started;
    try { started = Promise.resolve(host.start(b.level)); } catch (err) { started = Promise.reject(err); }
    started.then(() => {
      if (token !== mine) return;
      loaded = true;
      try { host.warm?.(); } catch (err) { console.warn('warm:', err); } // one frame under J07: the first one of the battle is not late
      if (phase === 'found') link.ask('battle.ready', { battle: b.id }); // only now: the whole 3, 2, 1 shows on a page that can play
      enterIfReady();
    }, (err) => {
      if (token !== mine) return;
      console.error('the battle could not be loaded:', err);
      if (phase === 'found') link.ask('search.stop');
      link.leaveBattle();
      toHangar();
      ui.say('load');
    });
  }

  /** J08j over J07 while the connection is away (the battle's own J08j takes over once it is on screen). */
  const loading = () => ui.lost?.(shown && (phase === 'found' || phase === 'rejoin') && store.get().conn !== 'online');

  function enterIfReady() {
    if (!loaded || !playing || (phase !== 'found' && phase !== 'rejoin')) return;
    phase = 'battle';
    ui.lost?.(false);
    const was = store.get().battle, same = was?.id === b.id;
    store.set({ battle: { ...b, ...(same ? was : null), phase: 'running', ...(same && was.elapsed !== undefined ? null : { elapsed: 0, at: now() }) } });
    host.enter();
  }

  // --- the end, and away ---

  /**
   * `result`: the server's record of the battle, null while only its room has said that it ended: until then an HQ may be going up. `quick`: nothing of the
   * end is on screen (it ended while the page was away).
   */
  function over(result, quick = false) {
    if (phase !== 'over') { overAt = phase === 'battle' && !quick ? now() : -Infinity; phase = 'over'; lostTimer = clear(lostTimer); } else if (!result) return;
    overTimer = clear(overTimer);
    let seen = false; // J09 was there at the last look
    const look = () => {
      const up = !!ui.resultUp?.();
      if (up || seen) { seen = up; overTimer = later(look, STAY_MS); return; }
      overTimer = null;
      home();
    };
    overTimer = later(look, Math.max(0, overAt + afterResultMs(result ?? { reason: 'buildings' }) - now()));
  }

  function home() {
    token++;
    vs = 'any'; // a battle that comes back without a search (another device, J07 after a reload) is not labelled the computer
    b = null;
    phase = 'hangar';
    shown = false;
    ui.lost?.(false);
    host.park();
    ui.home();
    check();
  }

  /** The result's Continue (#281): the end of the battle has been seen, so the hangar now. Only in 'over'. */
  function done() {
    if (phase !== 'over') return;
    overTimer = clear(overTimer);
    home();
  }

  /** J08j: the connection stayed away LOST_MS, or its button; in a battle, or over J07. The battle runs on (the server starts it after
   *  LEVEL_GRACE without this page); J03f takes it up again, or `found` brings J07 back when it has not started yet. */
  function away() {
    if (phase !== 'battle' && !(shown && (phase === 'found' || phase === 'rejoin'))) return;
    lostTimer = clear(lostTimer);
    link.leaveBattle();
    home();
  }

  // --- a reload that stays ---

  /** Just before a reload that stays: after it the page goes straight back into this battle. */
  function mark() {
    if (!b || (phase !== 'found' && phase !== 'rejoin' && phase !== 'battle')) return;
    try { session?.setItem(BACK_KEY, JSON.stringify({ id: b.id, at: wall() })); } catch { /* full or blocked: J03f asks */ }
  }

  /** Whether a reload left battle `id` just now; the mark is used up either way. */
  function marked(id) {
    let m = null;
    try { m = JSON.parse(session?.getItem(BACK_KEY) ?? 'null'); session?.removeItem(BACK_KEY); } catch { return false; }
    return !!m && m.id === id && wall() - m.at >= 0 && wall() - m.at < BACK_MS;
  }

  // --- J03f ---

  function check() {
    const s = store.get(), bt = s.battle;
    if (asking === 'question') return;
    if (asking !== null && (bt?.id !== asking || phase !== 'hangar')) { asking = null; ui.closeRunning(); }
    if (asking !== null || phase !== 'hangar' || s.conn !== 'online' || bt?.phase !== 'running' || link.battle || quietFor === bt.id || !ui.inHangar()) return;
    if (marked(bt.id)) { rejoin(bt); return; } // a reload that stays: straight back, no question
    const id = asking = bt.id;
    ui.running(bt).then(async (answer) => {
      if (asking !== id) return; // closed from here
      asking = null;
      if (answer === 'back') { rejoin(store.get().battle ?? bt); return; }
      if (answer !== 'giveup') { quietFor = id; return; }
      asking = 'question'; // J03f must not come back over its own question
      const yes = await ui.giveUp();
      asking = null;
      if (!yes) { check(); return; } // no: J03f again
      const a = await link.ask('battle.giveUp', { battle: id });
      if (a.ok || a.error === 'over') { quietFor = id; return; } // the result comes, and takes store.battle with it
      ui.say(a.error);
      check();
    });
  }

  function rejoin(bt) {
    if (phase !== 'hangar' || !bt) return;
    const mine = ++token;
    phase = 'rejoin';
    loaded = playing = shown = false;
    b = { id: bt.id, me: personOf(store.get().player), foe: bt.foe, side: bt.side, level: bt.level, looks: bt.looks };
    link.ask('battle.back', { battle: bt.id }).then((a) => {
      if (token !== mine) return;
      if (!a.ok) {
        token++;
        phase = 'hangar';
        b = null;
        if (a.error === 'over') store.set({ battle: null });
        ui.say(a.error === 'over' ? 'over' : a.error);
        check();
        return;
      }
      let up = null;
      if (!host.built) { shown = true; up = ui.versus(b); loading(); } // the first battle of this page: J07 while it loads
      load(mine, up);
    });
  }

  // --- what the server says ---

  offs.push(link.on('found', (m) => {
    lastFound = m;
    if (stopping) { if (phase === 'hangar') store.set({ battle: null }); return; } // ours is being undone
    if (b?.id === m.battle) return; // ours is being undone; or the same battle again (a break, a new connection): the same J07
    if (m.rematch) {
      if (phase === 'over' || phase === 'battle') { // the battle that was goes from under J07b
        overTimer = clear(overTimer);
        lostTimer = clear(lostTimer);
        phase = 'hangar';
        b = null;
        host.park();
      }
      vs = m.rematch.computer ? 'computer' : 'any'; // the computer by choice stays that on J07b
      askedDifficulty = AI_DIFFICULTIES.includes(m.rematch.difficulty) ? m.rematch.difficulty : undefined;
    }
    if (phase === 'hangar' || phase === 'searching') follow(m, phase === 'searching' && vs !== 'computer'); // the computer by choice: J07 at once
  }));
  offs.push(link.on('search', (m) => {
    if (stopping) return;
    if (m.state === 'stopped') { if (phase === 'searching' || phase === 'found') { toHangar(); check(); } return; } // taken over, the server going down, a found that fell through
    if (phase === 'found') { // the other one left before the countdown: the search goes on, and so does J06
      const open = !shown; // still in the second of the horn: J06 is up
      token++;
      b = null;
      phase = 'searching';
      store.set({ battle: null });
      if (open) return;
      shown = false;
      ui.home();
      openSearch();
    }
  }));
  offs.push(link.on('room', (m) => {
    if (m.state === 'playing' && (phase === 'found' || phase === 'rejoin')) { playing = true; enterIfReady(); }
    else if (m.state === 'ended' && phase === 'battle') over(null);
  }));
  offs.push(link.on('result', (m) => {
    const r = m.result ?? m;
    if (b?.id === r.id && (phase === 'battle' || phase === 'found' || phase === 'rejoin' || phase === 'over')) over(r);
  }));
  offs.push(link.on('welcome', (m) => {
    quietFor = null;
    if ((phase === 'battle' || phase === 'rejoin') && m.battle?.id !== b?.id) { link.leaveBattle(); over(null, true); } // it ended while the page was away
    check();
  }));
  offs.push(store.on((s) => s.conn, (conn) => {
    if (phase === 'found' || phase === 'rejoin') { loading(); return; }
    if (phase !== 'battle') return;
    if (conn === 'online') lostTimer = clear(lostTimer);
    else lostTimer ??= later(() => { lostTimer = null; away(); }, lostMs);
  }));
  offs.push(store.on((s) => `${s.conn}|${s.battle?.id ?? ''}|${s.battle?.phase ?? ''}`, () => check()));

  // A page that opens in found or countdown (a reload in J07): the store has it from the `found` after the welcome.
  const was = store.get().battle;
  if (was && was.phase !== 'running') { marked(null); follow(was, false); } // the mark is used up: that battle is back
  else check(); // a page that opens while its battle runs: the welcome came before this

  return {
    get phase() { return phase; },
    get battle() { return b; },
    /** J07's bar: the real loading of the battle, full once it is there. */
    progress: () => (loaded ? 1 : host.built ? 0.99 : host.progress()),
    search, stop, away, done, check, mark,
    off() { for (const off of offs.splice(0)) off(); lostTimer = clear(lostTimer); overTimer = clear(overTimer); },
  };
}
