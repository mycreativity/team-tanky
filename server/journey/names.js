// Names of players (#268): the words that are refused, and free names to offer. This file never leaves the server (server/static.js
// serves nothing under server/). The form of a name (2 to 16 letters, digits, _) is in src/net/journey_protocol.js checkName.

import { NAME_MAX, checkName } from '../../src/net/journey_protocol.js';
import { randomProfile } from '../../src/net/profile.js';

// Refused anywhere in a name, also with digits for letters and with _ in between (English and Dutch). Only words that are not a part
// of an ordinary one; the others are in WHOLE.
const ANYWHERE = [
  'fuck', 'shit', 'cunt', 'bitch', 'whore', 'slut', 'faggot', 'nigger', 'nigga', 'retard', 'wanker', 'asshole', 'dickhead', 'motherf', 'pussy', 'penis',
  'vagina', 'blowjob', 'porn', 'hentai', 'rapist', 'pedophil', 'paedophil', 'molest', 'hitler', 'nazi', 'holocaust', 'heilh', 'siegheil', 'kukluxklan',
  'whitepower', 'jihad', 'killyourself', 'tranny', 'gaskamer', 'kanker', 'tyfus', 'klootzak', 'hoeren', 'neuken', 'neuker', 'mongool', 'flikker',
  'kutwijf', 'kutkind', 'godver', 'pedofiel', 'verkracht',
];
// Refused as a word of its own: between _, digits, capitals of CamelCase, or as the whole name.
const WHOLE = [
  'ass', 'arse', 'cock', 'dick', 'cum', 'tit', 'tits', 'sex', 'anal', 'anus', 'rape', 'raper', 'fag', 'dyke', 'homo', 'kike', 'spic', 'chink', 'gook', 'coon',
  'paki', 'pedo', 'isis', 'kkk', 'ss', 'kys', 'twat', 'prick', 'kut', 'lul', 'hoer', 'pik', 'eikel', 'teef', 'slet', 'nsb', 'neger', 'jap', 'tering',
  // nobody is the game itself
  'admin', 'administrator', 'moderator', 'mod', 'system', 'server', 'official', 'support', 'staff', 'wolframvalley', 'teamtanky', 'tanky', 'developer', 'null', 'undefined',
];
const REFUSED_NAMES = new Set(WHOLE);
const LETTERS = { 0: 'o', 1: 'i', 3: 'e', 4: 'a', 5: 's', 7: 't', 8: 'b', 9: 'g' };
const plain = (s) => s.toLowerCase().replace(/[0-9]/g, (d) => LETTERS[d] ?? d);
// Every letter may be repeated ("fuuuck"), but a double one must be double at least (so that Niger is a fine name).
const ANYWHERE_RE = new RegExp(ANYWHERE.map((w) => w.replace(/(.)\1*/g, (run) => `${run[0]}{${run.length},}`)).join('|'));

/** Whether a name (of the right form) holds a refused word. */
export function refused(name) {
  const joined = name.replace(/_/g, '');
  for (const s of new Set([plain(joined), plain(joined).replace(/i/g, 'l'), joined.toLowerCase().replace(/[0-9]/g, '')])) {
    if (ANYWHERE_RE.test(s)) return true;
  }
  if (REFUSED_NAMES.has(plain(joined)) || REFUSED_NAMES.has(joined.toLowerCase())) return true;
  const words = [...name.split(/[_0-9]+/), ...name.split('_').map(plain), ...name.split(/[_0-9]+|(?<=[a-z])(?=[A-Z])/)];
  return words.some((w) => REFUSED_NAMES.has(w.toLowerCase()));
}

/** {name} cleaned, or {error: 'short' | 'long' | 'chars' | 'refused'}. Whether it is free is for the store. */
export function judge(text) {
  const out = checkName(text);
  return out.name && refused(out.name) ? { error: 'refused' } : out;
}

/** Three names like `name` that `isFree` (may be async) says are free, at most NAME_MAX long: "Marten_77", "MartenTanks", "Iron_Marten". */
export async function suggest(name, isFree, random = Math.random) {
  const out = [];
  const number = (digits) => String(Math.floor((1 + 9 * random()) * 10 ** (digits - 1)));
  const tryName = async (before, after) => {
    const n = before + name.slice(0, NAME_MAX - before.length - after.length).replace(/_+$/, '') + after;
    if (out.some((o) => o.toLowerCase() === n.toLowerCase()) || judge(n).name !== n || !await isFree(n)) return false;
    out.push(n);
    return true;
  };
  const shapes = [() => tryName('', `_${number(2)}`), () => tryName('', 'Tanks'), () => tryName('Iron_', '')];
  for (const shape of shapes) await shape();
  for (let digits = 2, i = 0; out.length < 3 && i < 60; i++) await tryName('', `_${number(digits + Math.floor(i / 12))}`);
  while (out.length < 3) { const n = await callSign(isFree, random); if (!out.includes(n)) out.push(n); }
  return out;
}

/** A free call sign such as "Kestrel_77" that judge() accepts (never _55: #482), for a player who has not chosen a name yet. */
export async function callSign(isFree, random = Math.random) {
  for (let i = 0; ; i++) {
    const name = randomProfile(random).name + (i < 20 ? '' : Math.floor(random() * 10 ** Math.min(5, 1 + Math.floor(i / 20))));
    if (judge(name).name === name && await isFree(name)) return name;
    if (i > 500) throw new Error('no free call sign found');
  }
}

// Words for names the computer's people take (results.js): animals, weather, things and moods, as people pick them.
const WORDS = ['kestrel', 'marten', 'lynx', 'wolf', 'mako', 'badger', 'viper', 'falcon', 'raven', 'otter', 'heron', 'osprey', 'stoat', 'hornet', 'cobra', 'puma', 'gale',
  'flint', 'ember', 'squall', 'tusk', 'rook', 'wren', 'pike', 'storm', 'frost', 'thunder', 'shadow', 'blaze', 'steel', 'iron', 'rusty', 'dusty',
  'muddy', 'lucky', 'grumpy', 'sneaky', 'happy', 'big', 'tiny', 'mad', 'red', 'blue', 'dark', 'silver', 'night', 'tank', 'track', 'shell', 'bolt',
  'gear', 'mole', 'fox', 'bear', 'hawk', 'shark', 'tiger', 'bull', 'moose', 'goose', 'duck', 'potato', 'pickle', 'noodle', 'sergio', 'jan', 'kim',
  'max', 'sam', 'lotte', 'bram', 'noor', 'finn', 'tess', 'daan', 'mila', 'luuk', 'sven', 'joep', 'ruby', 'otto', 'boris', 'nina', 'kees'];

export const KEPT_SIGN = 0.6; // the share of people who keep the call sign the game gave them (src/net/profile.js randomProfile)

/**
 * A name a person could have chosen: mostly the game's own call sign ("Lynx_42"), else one of many forms ("bram2011", "Grumpy_Moose",
 * "DARKFOX", "tess_k"); always a valid one. Never a space or '-': a journey name cannot have them (checkName; nameFromProfile makes them _).
 */
export function personaName(random = Math.random) {
  if (random() < KEPT_SIGN) for (;;) { const { name } = randomProfile(random); if (judge(name).name === name) return name; } // not _55: refused
  const any = (list) => list[Math.floor(random() * list.length)];
  const cap = (w) => w[0].toUpperCase() + w.slice(1);
  const digits = () => String(Math.floor(random() * [10, 100, 1000, 10000][Math.floor(random() * 4)]));
  const year = () => String(1975 + Math.floor(random() * 40));
  const a = any(WORDS), b = any(WORDS);
  const forms = [
    () => cap(a), () => a, () => `${cap(a)}_${digits()}`, () => `${a}${digits()}`, () => `${cap(a)}${digits()}`, () => `${a}${year()}`,
    () => `${cap(a)}${cap(b)}`, () => `${cap(a)}_${cap(b)}`, () => `${a}_${b}`, () => `${a}${b}`, () => (a + b).toUpperCase(), () => a.toUpperCase(),
    () => `${a}_${b[0]}`, () => `x${cap(a)}x`, () => `${cap(a)}_${cap(b)}${digits()}`, () => `the_${a}`, () => `${cap(a)}__${digits()}`,
  ];
  for (let i = 0; i < 50; i++) {
    const name = any(forms)().slice(0, NAME_MAX).replace(/_+$/, '');
    if (judge(name).name === name) return name;
  }
  return cap(any(WORDS)); // hardly ever
}
