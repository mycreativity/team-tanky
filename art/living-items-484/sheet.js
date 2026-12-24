// The sheets for the owner (mock.html?s=sheet, ?s=medals, ?s=black): the items drawn live, the screens from shots/ (shoot.mjs makes them first).
const W = 2400, M = 40, D = 'shots/';
const css = `.h{font-family:BS;font-weight:900;text-transform:uppercase;letter-spacing:.02em;line-height:1} .c{position:absolute;text-align:center} .cap{font-size:25px;line-height:32px;color:#d9d5cb} .lab{font-family:BS;font-weight:800;font-size:33px;text-transform:uppercase;line-height:1} .dimm{color:#9aa0a4}`;
const txt = (x, y, w, html, cls = '', st = '') => S.append(el('div', `left:${x}px;top:${y}px;width:${w}px;${st}`, 'abs ' + cls, html));
const box = (x, y, w, h, st = '') => S.append(el('div', `left:${x}px;top:${y}px;width:${w}px;height:${h}px;${st}`, 'abs'));
const head = (n, y, t, sub) => { txt(M, y, 70, n, 'h', 'font-size:44px;color:#101316;background:#f5c400;text-align:center;padding:8px 0 6px'); txt(M + 88, y + 4, W, t, 'h', 'font-size:50px'); txt(M + 88, y + 60, W - 200, sub, 'cap'); };
const pic = (f, x, y, w, cap, ar = 390 / 844) => { S.append(img(D + f + '.jpg', `left:${x}px;top:${y}px;width:${w}px;height:${w * ar}px;outline:1px solid #4a5158`, 'abs')); if (cap) txt(x, y + w * ar + 10, w, cap, 'cap'); };
const LIVE = [];
const put = (id, x, y, h, o) => { const i = item(id, x, y, h, o); S.append(i.e); LIVE.push(i); return i; };
const start = () => { document.head.append(el('style', '', '', css)); S.style.background = '#14181b'; };
/** Seven ages in a row, true to their size on the versus screen, and the small growth between two of them. */
function ages(k, y, when, small, words, colour) {
  const row = 390, w = (W - 2 * M) / 7;
  box(M, y, W - 2 * M, row + 100, `background:linear-gradient(#262d33, #1b2024 ${row}px, #101316 ${row}px)`);
  for (let i = 0; i < 7; i++) { const x = M + w * (i + .5); put(`${k}-${i + 1}`, x, y + row - 8, TALL[k][i] * 1.78); txt(x - w / 2, y + row + 12, w, NAMES[k][i], 'lab', 'text-align:center'); txt(x - w / 2, y + row + 52, w, when[i], 'cap', `text-align:center;color:${colour}`); }
  const y2 = y + row + 116; txt(M, y2 + 46, 660, words, 'cap');
  small.forEach(([id, h, o, c], i) => { const x = M + 800 + i * 250; box(x - 110, y2, 220, 176, 'background:#1e2429'); put(id, x, y2 + 160, h, o); txt(x - 125, y2 + 180, 250, c, 'cap', 'text-align:center;font-size:22px'); if (i) txt(x - 148, y2 + 66, 46, '\u25b8', '', 'text-align:center;font-size:32px;color:#f5c400'); });
}
SC.sheet = () => {
  start(); txt(M, 34, W, 'An item that grows with you', 'h', 'font-size:92px;color:#f5c400'); txt(M, 130, 2200, 'It stands with you in the hangar and beside your name when the battle starts. The more you do in battle, the bigger and wilder it gets.', 'cap', 'font-size:32px;line-height:40px');
  let y = 210;
  head(1, y, 'Every player starts with this plate', '\u201cGrows when you get hit.\u201d Also in a battle you lose. Nothing to choose, nothing to read.');
  ages('iron', y + 112, ['new player', 'after battle 1', 'battle 5', 'battle 20', 'battle 100', 'battle 300', 'battle 800'],
    [['iron-2', 142, { dents: 1 }, 'battle 1'], ['iron-2', 142, { dents: 3 }, 'battle 2'], ['iron-2', 142, { dents: 5 }, 'battle 3'], ['iron-2', 142, { dents: 7 }, 'battle 4'], ['iron-3', 164, {}, 'battle 5: new shape']],
    'Every battle shows: new dents, and the newest still glow. When it is full of them, it changes shape.', '#f5c400');
  y += 850;
  head(2, y, 'After every battle', 'Beside the rewards that are there now. An ordinary battle: 2 taps today, 2 taps with this.');
  const w3 = (W - 2 * M - 40) / 3, h3 = w3 * 390 / 844;
  pic('e1', M, y + 112, w3, '1. Your rewards, and your plate beside them.'); pic('e2', M + w3 + 20, y + 112, w3, '2. The hits you took fly in again.'); pic('e3', M + 2 * w3 + 40, y + 112, w3, '3. New dents. One line says why.');
  y += 112 + h3 + 66;
  pic('b1', M, y, w3, 'Now and then a big step: it starts to shake...'); pic('b2', M + w3 + 20, y, w3, '... bursts open ...'); pic('b3', M + 2 * w3 + 40, y, w3, '... and is something new.');
  y += h3 + 84;
  head(3, y, 'After about 3 battles: the second one', 'It counted from your first battle on, so it does not start at zero. One extra tap, only this time.');
  const w4 = (W - 2 * M - 60) / 4, h4 = w4 * 390 / 844;
  pic('u1', M, y + 112, w3, '1. Something is there.'); pic('u2', M + w3 + 20, y + 112, w3, '2. It bursts out to where you already are.'); pic('u3', M + 2 * w3 + 40, y + 112, w3, '3. Pick one. Both keep growing.');
  y += 112 + h3 + 66;
  pic('ha', M, y, w3, 'It waits in the hangar. Tap it to change it.'); pic('ch', M + w3 + 20, y, w3, 'One tap. The dark one is still to come.'); pic('fr', M + 2 * w3 + 40, y, w3, 'Your friends see it too.');
  y += h3 + 84;
  head(4, y, 'Wreck things', '\u201cGrows when you wreck things.\u201d From about battle 3.');
  ages('beast', y + 112, ['1 wrecked', '10 wrecked', '100', '400', '1 500', '4 000', '10 000 wrecked'],
    [['beast-3', 118, { adds: 1 }, 'a gun barrel'], ['beast-3', 118, { adds: 2 }, 'a wheel'], ['beast-3', 118, { adds: 3 }, 'a track'], ['beast-3', 118, { adds: 4 }, 'another gun'], ['beast-4', 138, {}, 'new shape']],
    'Between two shapes it eats what you wreck, and the pieces stick in its back.', '#ff9a3c');
  y += 850;
  head(5, y, 'Win battles', '\u201cGrows when you win battles.\u201d From 2 250 RP, about battle 40.');
  ages('dragon', y + 112, ['1 win', '3 wins', '10 wins', '30 wins', '80 wins', '180 wins', '400 wins'],
    [['dragon-4', 128, { adds: 1 }, 'a ribbon'], ['dragon-4', 128, { adds: 2 }, 'a pennant'], ['dragon-4', 128, { adds: 3 }, 'a ribbon'], ['dragon-4', 128, { adds: 4 }, 'a pennant'], ['dragon-5', 146, {}, 'new shape']],
    'Every few wins a ribbon or a pennant more.', '#8fb8ff');
  y += 850;
  head(6, y, 'The meeting', 'Before the battle they drop in, land with a bang, and the biggest one roars. The battle never waits for it. The film shows it moving.');
  const w2 = (W - 2 * M - 20) / 2, h2 = w2 * 390 / 844;
  pic('vs2', M, y + 112, w2, 'You, after 20 battles. And then he drops in.'); pic('vs1', M + w2 + 20, y + 112, w2, 'Oh dear.');
  y += 112 + h2 + 66; const wb = 1010, hb = wb * 390 / 844, ws = hb * 667 / 375, xf = M + wb + 20 + ws + 24;
  pic('vsB', M, y, wb, 'Two veterans.'); pic('vsS', M + wb + 20, y, ws, 'The smallest phone, two names of 16 letters.', 375 / 667);
  S.append(img(D + 'first.jpg', `left:${xf}px;top:${y}px;width:${W - M - xf}px;outline:1px solid #4a5158`, 'abs')); txt(xf, y + 210, W - M - xf, 'For comparison: the name plate of the first try.', 'cap dimm');
  y += hb + 90; box(M, y, W - 2 * M, 2, 'background:#4a5158'); txt(M, y + 22, 400, 'Later, only sketches', 'h dimm', 'font-size:40px');
  [['engine', 'Grows when you build units.', [90, 190]], ['ball', 'Grows when you break HQs.', [120, 176]], ['shell', 'Grows when you win from behind.', [96, 180]]].forEach(([k, l, [a, b]], i) => { const x = M + 60 + i * 780; for (const [n, h, dx] of [['early', a, 60], ['late', b, 300]]) { const p = img(`img/web/${k}-${n}.webp`, `left:${x + dx}px;top:${y + 290 - h}px;height:${h}px;filter:drop-shadow(0 4px 4px #000)`, 'abs'); S.append(p); } txt(x, y + 300, 640, l, 'cap', 'text-align:center'); });
  document.title = 'h=' + (y + 370); return (t) => LIVE.forEach((i, n) => i.at(t + n * .37));
};
SC.medals = () => {
  start(); txt(M, 34, W, 'Medals', 'h', 'font-size:92px;color:#f5c400'); txt(M + 330, 62, 900, 'Later. The items are complete without them.', 'cap', 'font-size:32px;line-height:40px'); txt(M, 136, 2200, 'The item grows from everything you do. A medal is for one special feat in one battle, and then hangs on the item.', 'cap', 'font-size:32px;line-height:40px');
  const L = [['horseshoe', 'Not a scratch', 'Win without losing a unit.'], ['blitz', 'Blitz', 'Their HQ falls within 5 minutes.'], ['trap', 'Wrecking day', 'Wreck 25 units in one battle.'], ['hourglass', 'Last sand', 'Win when the time runs out.'], ['triple', 'Triple', 'Three units with one blast.'], ['hare', 'Giant killer', 'Wreck a Bison with a Hare.'], ['tags', 'Lone hero', 'One unit wrecks eight.'], ['arrow', 'Comeback', 'Win from far behind.']];
  const w = (W - 2 * M) / 8; box(M, 210, W - 2 * M, 400, 'background:#1e2429');
  L.forEach(([m, n, d], i) => { const x = M + i * w; S.append(img(`img/web/medal-${m}.webp`, `left:${x + w / 2 - 85}px;top:228px;width:170px;height:200px;object-fit:contain;filter:${TONE.silver} drop-shadow(0 5px 5px #000)`, 'abs')); txt(x, 446, w, n, 'lab', 'text-align:center;font-size:32px'); txt(x + 14, 488, w - 28, d, 'cap', 'text-align:center;font-size:23px;line-height:29px'); });
  txt(M, 640, 700, 'As small as they get: 20 pixels', 'lab'); L.forEach(([m], i) => S.append(img(`img/web/medal-${m}.webp`, `left:${M + 8 + i * 46}px;top:690px;width:26px;height:20px;object-fit:contain;filter:${TONE.silver}`, 'abs')));
  txt(1010, 640, 600, 'Do it again: 1, 5, 25 times', 'lab'); ['bronze', 'silver', 'gold'].forEach((c, i) => { S.append(img('img/web/medal-trap.webp', `left:${1010 + i * 170}px;top:684px;width:120px;height:110px;object-fit:contain;filter:${TONE[c]} drop-shadow(0 4px 4px #000)`, 'abs')); txt(1010 + i * 170 - 20, 800, 160, c, 'cap', 'text-align:center'); });
  const y = 870, w3 = (W - 2 * M) / 3; box(M, y, W - 2 * M, 480, 'background:linear-gradient(#262d33, #1b2024)');
  [[[], 'None'], [[['blitz', 'silver'], ['trap', 'bronze'], ['horseshoe', 'gold']], 'Three'], [L.map(([m], i) => [m, ['gold', 'silver', 'bronze', 'silver', 'bronze', 'gold', 'bronze', 'silver'][i]]), 'All eight']].forEach(([ms, c], i) => { put('iron-5', M + w3 * (i + .5), y + 410, 370, { medals: ms }); txt(M + w3 * i, y + 428, w3, c, 'lab', 'text-align:center'); });
  const wp = (W - 2 * M - 40) / 3, y2 = y + 520; txt(M, y2, W, 'The moment: no extra screen, no extra tap', 'lab', 'font-size:44px');
  pic('m1', M, y2 + 60, wp, '1. The medal comes down.'); pic('m2', M + wp + 20, y2 + 60, wp, '2. It turns in the light.'); pic('m3', M + 2 * wp + 40, y2 + 60, wp, '3. Clank. It hangs.');
  document.title = 'h=' + (y2 + 60 + wp * 390 / 844 + 70); return (t) => LIVE.forEach((i, n) => i.at(t + n * .3));
};
/** The outline test: every age solid black at the size of J07 (844 x 390). */
SC.black = () => { S.style.background = '#c9c6bf'; Object.keys(TALL).forEach((k, r) => { for (let i = 0; i < 7; i++) { const it = item(`${k}-${i + 1}`, 70 + i * 160, 215 + r * 215, TALL[k][i]); it.b.style.filter = 'brightness(0)'; it.g.style.display = 'none'; it.e.querySelectorAll('.puff,.ember').forEach((p) => p.remove()); S.append(it.e); } }); return () => {}; };
