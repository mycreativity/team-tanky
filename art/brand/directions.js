// Fills the brand directions page (art/brand/index.html): #compare (start and match screens of
// the three directions side by side) and #directions (each direction in full). Every mockup is
// a .fit box around an 844 x 390 .screen; the styles are in directions.css (.a, .b, .c).
// When fonts and pictures are loaded and the checks are done, <html data-state="ready">.
'use strict';

const GROUND = { light: '#9c937b', dark: '#181b16' }; // the island's 98th and 2nd percentile, sampled from the screenshots
const GAME_SIDE = ['#6d8398', '#ad5f36']; // SIDE_COLOR in src/ui/sides.js: fleet, mountain
const TILE = { light: '#efece4', dark: '#181b16' }; // grounds the marks and wordmarks are shown on

// ---------------------------------------------------------------- colour maths (WCAG 2)
function rgb(hex) { const n = parseInt(hex.slice(1), 16); return [n >> 16, (n >> 8) & 255, n & 255]; }
function lum(hex) {
  const [r, g, b] = rgb(hex).map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function contrast(a, b) { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); }
function over(hex, alpha, ground) { // hex at alpha composited over ground
  const f = rgb(hex), g = rgb(ground);
  return '#' + f.map((v, i) => Math.round(v * alpha + g[i] * (1 - alpha)).toString(16).padStart(2, '0')).join('');
}
function hue(hex) {
  const [r, g, b] = rgb(hex).map((v) => v / 255), mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
  if (!d) return 0;
  const h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return (h * 60 + 360) % 360;
}
function grade(c) { return c >= 4.5 ? 'AA' : c >= 3 ? 'AA large / UI' : 'below 3'; }
function cell(c) { return `<td class="cr ${c >= 4.5 ? 'ok' : c >= 3 ? 'mid' : 'low'}">${(Math.floor(c * 10) / 10).toFixed(1)}<small> ${grade(c)}</small></td>`; }

// ---------------------------------------------------------------- icons (24 x 24 paths)
const ICON = {
  menu: 'M4 7h16M4 12h16M4 17h16',
  full: 'M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5',
  close: 'M6 6l12 12M18 6L6 18',
  sound: 'M4 9h4l5-4v14l-5-4H4zM16 9a4 4 0 0 1 0 6M18.5 6.5a7.5 7.5 0 0 1 0 11',
};
const ICON_A = { // stencil: the long strokes are cut by a bridge
  menu: 'M3 7h8M13 7h8M3 12h8M13 12h8M3 17h8M13 17h8',
  full: ICON.full,
  close: 'M6 6l5 5M13 13l5 5M18 6l-5 5M11 13l-5 5',
  sound: 'M4 9h4l5-4v14l-5-4H4zM16 9a4 4 0 0 1 0 6',
};
function icon(dir, name, size = 22) {
  const style = { a: 'stroke-width="3" stroke-linecap="butt" stroke-linejoin="miter"', b: 'stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"', c: 'stroke-width="2" stroke-linecap="round" stroke-linejoin="round"',
    d: 'stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"', g: 'stroke-width="2" stroke-linecap="round" stroke-linejoin="round"', h: 'stroke-width="2" stroke-linecap="round" stroke-linejoin="round"', e: 'stroke-width="2" stroke-linecap="square" stroke-linejoin="miter"', f: 'stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"' }[dir];
  const d = (dir === 'a' ? ICON_A : ICON)[name];
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" ${style}><path d="${d}"/></svg>`;
}

// ---------------------------------------------------------------- marks (180 x 180) and wordmarks
const MARK = {
  a: () => `
    <polygon points="22,0 180,0 180,158 158,180 0,180 0,22" fill="#2b2f24"/>
    <polygon points="28,8 172,8 172,152 152,172 8,172 8,28" fill="none" stroke="#ece4cf" stroke-opacity="0.35" stroke-width="2"/>
    <g fill="#ece4cf">
      <rect x="32" y="38" width="28" height="52"/><rect x="32" y="96" width="28" height="52"/>
      <rect x="120" y="38" width="28" height="52"/><rect x="120" y="96" width="28" height="52"/>
      <rect x="66" y="50" width="48" height="92"/>
    </g>
    <circle cx="90" cy="102" r="27" fill="#2b2f24"/>
    <circle cx="90" cy="102" r="20" fill="#ece4cf"/>
    <rect x="82" y="44" width="16" height="38" fill="#2b2f24"/>
    <rect x="85" y="22" width="10" height="62" fill="#ece4cf"/>
    <rect x="81" y="16" width="18" height="10" fill="#ece4cf"/>`,
  b: () => `
    <rect width="180" height="180" rx="40" fill="#2f5a5a"/>
    <circle cx="90" cy="90" r="76" fill="#efe6cf"/>
    <circle cx="90" cy="90" r="76" fill="none" stroke="#b08a3e" stroke-width="7"/>
    <circle cx="90" cy="90" r="66" fill="none" stroke="#2a2620" stroke-width="1.6"/>
    <path d="M90 34l5 13 13 5-13 5-5 13-5-13-13-5 13-5z" fill="#2a2620"/>
    <path d="M38 112L70 76h40l32 36z" fill="#2a2620"/>
    <path d="M42 126q12-9 24 0t24 0 24 0 24 0" fill="none" stroke="#2f5a5a" stroke-width="7" stroke-linecap="round"/>
    <path d="M54 142q9-7 18 0t18 0 18 0 18 0" fill="none" stroke="#2f5a5a" stroke-width="6" stroke-linecap="round"/>`,
  c: () => `
    <rect width="180" height="180" rx="40" fill="#171b1e"/>
    <path d="M28 132C34 104 52 72 70 66h16v66z" fill="#7a93ab"/>
    <path d="M94 66h22l18 30 18 36H94z" fill="#c26a3c"/>`,
};
function mark(dir, size) { return `<svg width="${size}" height="${size}" viewBox="0 0 180 180" role="img" aria-label="Mark">${MARK[dir]()}</svg>`; }

const WORDMARK = {
  a: (ink) => `<text class="wm-a" fill="${ink}">TEAM TANKY</text>`,
  b: (ink) => `<text class="wm-b" fill="${ink}">Tide <tspan fill="#b08a3e">&amp;</tspan> Tor</text>`,
  c: (ink) => `<text class="wm-c" fill="${ink}">TABLELAND</text>`,
};
// The viewBox is fitted to the text once the fonts are in (fitWordmarks).
function wordmark(dir, ink, height = 56, onDark = false) { return `<svg class="wm" data-h="${height}" height="${height}" width="400" viewBox="0 -60 400 80">${WORDMARK[dir](ink, onDark)}</svg>`; }
const WM_INK = { a: ['#2b2f24', '#ece4cf'], b: ['#2a2620', '#efe6cf'], c: ['#171b1e', '#f3f1ea'], d: ['#2a2240', '#fbf3e2'], e: ['#0d0e11', '#f2f2ec'], f: ['#121a24', '#eef0e8'], g: ['#0d0e11', '#f2f2ec'] };
const TITLE = { a: ['stencil', 'TEAM TANKY'], b: ['serif', 'Tide &amp; Tor'], c: ['wide', 'TABLELAND'], d: ['disp', 'Saucer Island'], e: ['disp', 'Prize Island'], f: ['disp', 'Strange Light'], g: ['disp', 'Arena Island'] };

// ---------------------------------------------------------------- the three directions
const STATS = [['Tanks destroyed', '5', '3'], ['Hit rate', '64%', '51%'], ['Time on the plateau', '3:12', '1:40']];

const DIRS = [
  {
    id: 'a', key: 'A', title: 'Field Issue',
    idea: 'Army issue. Stencil lettering on painted steel plates, all capitals, the way a crate or a field manual is marked. It says "tank game" at a glance and keeps the current name.',
    names: [
      ['Team Tanky (kept)', 'The name players already know. Capitals and a stencil take the toy edge off it, so it fits a serious game.'],
      ['Tanky', 'Shorter and fits under an app icon, but it sits even closer to "Tanky Tanks" and "Tanky.io".'],
    ],
    factions: [['The Fleet', 'came by sea and holds the west bay'], ['The Highlanders', 'hold the east massif']],
    factionWhy: 'Plain military names. Nobody has to learn a word.',
    fonts: [['Saira Stencil One', 'wordmark, titles, the clock', 'SIL Open Font License 1.1'], ['Barlow Condensed 500 and 600', 'all other text, capitals with 0.07 em spacing', 'SIL Open Font License 1.1']],
    clock: { cls: 'clock stencil', font: 'Saira Stencil One' },
    palette: [
      ['Panel', '#2b2f24', 'painted steel', 'the shadow of the island\'s grass'],
      ['On panel', '#ece4cf', 'text, primary plate', 'sun-bleached canvas'],
      ['Accent', '#d9a441', 'selection, titles', 'the ochre earth'],
      ['Alert', '#d9483b', 'losses, warnings', ''],
      ['Fleet', '#7189a0', 'side colour: bar, pips, marks', 'tank paint', 0],
      ['Highlanders', '#b5633a', 'side colour: bar, pips, marks', 'tank paint', 1],
      ['Fleet text', '#9fb3c6', 'side names and banners on the panel', 'the fleet colour, lighter', 0],
      ['Highlanders text', '#d98a5f', 'side names and banners on the panel', 'the mountain colour, lighter', 1],
    ],
    panel: '#2b2f24', fleet: '#7189a0', mount: '#b5633a', text: ['#9fb3c6', '#d98a5f'],
    paletteNote: 'Cream text over the light ground measures 2.4, so the wordmark and tagline on the start screen carry a dark shadow; everything else sits on a plate. The side colours are too dark for small text on the panel, hence the lighter text tints.',
    character: [
      ['Shape', 'Rectangular plates with two cut corners (top left, bottom right). One thin cream line inside the edge, like a painted border.'],
      ['Material', 'Matt painted steel, dark olive. The primary button is a cream plate with dark text, so it is the one bright thing on screen.'],
      ['HUD', 'One plate at the top centre with the stencil clock, a bar with tick marks, the side labels and the force as small bars.'],
      ['Motion', 'Snaps in within 120 ms, no easing, no fade, like a placard turned over. Selection is an accent bar along the bottom edge.'],
      ['Icons', 'Heavy 3 px strokes with square ends, cut by stencil bridges where a stroke is long.'],
    ],
    voice: {
      play: 'DEPLOY', sizes: 'SECTOR: LARGE / SMALL / TINY', waiting: 'AWAITING OPPONENT', win: 'VICTORY', lose: 'DEFEATED', draw: 'STALEMATE',
      destroyed: 'ALL ENEMY ARMOUR DESTROYED', taken: 'PLATEAU SECURED', lost: 'PLATEAU LOST', rematch: 'REMATCH', loading: 'LOADING TERRAIN',
      openFleet: 'THE FLEET · WEST BAY', openMount: 'THE HIGHLANDERS · EAST MASSIF', goal: 'DESTROY THE ENEMY OR HOLD THE PLATEAU',
      you: 'YOU', enemy: 'ENEMY', tagline: 'ISLAND DUEL · 2 PLAYERS',
    },
  },
  {
    id: 'b', key: 'B', title: 'Tide & Tor',
    idea: 'A sea chart and its brass instruments. Light paper cards with an ink line and a brass rim, a serif with carved capitals. The name is the two factions and the two ends of the island, so the game gets a world.',
    names: [
      ['Tide & Tor', 'Sea and hill, the two factions and the two ends of the island in one name. Nothing found under it.'],
      ['The Tableland', 'Names the plateau the match is fought over. Plainer, and one word to search for.'],
      ['Team Tanky', 'Possible, but a playful name under a chart-and-brass look reads as a mismatch.'],
    ],
    factions: [['The Tidewardens', 'came in from the sea, west bay'], ['The Torfolk', 'the hill people of the eastern tors']],
    factionWhy: 'People of a place, not armies. Each name holds one half of the title.',
    fonts: [['Marcellus', 'title, buttons, side names, the clock', 'SIL Open Font License 1.1'], ['Source Sans 3', 'all other text', 'SIL Open Font License 1.1']],
    clock: { cls: 'clock serif', font: 'Marcellus' },
    palette: [
      ['Paper', '#efe6cf', 'cards, the HUD strip', 'sand and sea foam'],
      ['Ink', '#2a2620', 'text, lines', 'wet rock'],
      ['Brass', '#b08a3e', 'rims, the bar frame', 'the ochre earth'],
      ['Sea green', '#2f5a5a', 'primary button', 'the blue-green sea'],
      ['Alert', '#b3372c', 'losses, warnings', ''],
      ['Tidewardens', '#5d7791', 'side colour: bar, dots, marks', 'tank paint', 0],
      ['Torfolk', '#a4532c', 'side colour: bar, dots, marks', 'tank paint', 1],
      ['Tidewardens ink', '#445d75', 'side names and banners on paper', 'the fleet colour, darker', 0],
      ['Torfolk ink', '#8a4322', 'side names and banners on paper', 'the mountain colour, darker', 1],
    ],
    panel: '#efe6cf', fleet: '#5d7791', mount: '#a4532c', text: ['#445d75', '#8a4322'],
    paletteNote: 'Brass is only a rim, the bar frame and the ampersand, never text. The side colours are too light for small text on paper, hence the darker ink tints. The paper itself measures 2.5 against the light ground, so every card keeps its ink line and shadow.',
    character: [
      ['Shape', 'Paper cards with 3 px corners: a fine ink line, a paper gap and a brass rim. Round paper buttons for the corners; the HUD is one paper pill.'],
      ['Material', 'Chart paper and brass. The primary button is sea green with a brass edge. Light cards carry their own ground, so text never depends on the picture behind it.'],
      ['HUD', 'One small paper strip at the top: serif clock, a brass-framed bar, the faction names and the force as dots.'],
      ['Motion', 'A 200 ms fade, as a card laid on the table. Nothing slides or bounces.'],
      ['Icons', 'Fine 1.4 px ink lines with round ends, like a drawing on the chart.'],
    ],
    voice: {
      play: 'Set out', sizes: 'Large, long roads / Small, an even fight / Tiny, at close quarters', waiting: 'Waiting for a rival to land…',
      win: 'The island is yours', lose: 'The island is lost', draw: 'Neither side prevails',
      destroyed: 'Every Torfolk tank lies burnt out.', taken: 'The Tableland is yours', lost: 'The Tableland has fallen',
      rematch: 'Play again', loading: 'Charting the island…',
      openFleet: 'The Tidewardens · the west bay', openMount: 'The Torfolk · the eastern tors', goal: 'Break their tanks, or hold the Tableland.',
      you: 'Tidewardens', enemy: 'Torfolk', youRow: 'Your faction\'s name, on the left', enemyRow: 'The other faction\'s name', tagline: 'A duel for the Tableland',
    },
  },
  {
    id: 'c', key: 'C', title: 'Tableland',
    idea: 'Quiet modern panels and the island does the talking. Dark solid shapes with round corners and no lines, one wide grotesque. The closest to a current mobile game and the cheapest to build.',
    names: [
      ['Tableland', 'The flat-topped hill the match is about. Quiet and searchable; no video game found under it.'],
      ['Highground', 'Says the goal outright, but "The High Ground" and "High Ground" exist.'],
      ['Team Tanky', 'If the name must stay, C carries it in the same type without changing anything else.'],
    ],
    factions: [['Coast', 'the fleet, west bay'], ['Crag', 'the mountain faction, east massif']],
    factionWhy: 'One syllable each, as short as a chip label. They name the ground, not the people.',
    fonts: [['Archivo', 'width 125 and weight 800 for the wordmark and titles; width 92 and weight 600 for text; tabular figures for the clock', 'SIL Open Font License 1.1']],
    clock: { cls: 'clock', font: 'Archivo' },
    palette: [
      ['Panel', '#171b1e', 'panels, pills (90 % opaque)', 'rock in shadow'],
      ['On panel', '#f3f1ea', 'text, primary pill', 'sunlit sand'],
      ['Accent', '#e9c46a', 'selection, the clock in the last minute', 'sunlit ochre'],
      ['Alert', '#e5533d', 'losses, warnings', ''],
      ['Coast', '#7a93ab', 'side colour: bar, dots, marks; titles at 20 px bold', 'tank paint', 0],
      ['Crag', '#c26a3c', 'side colour: bar, dots, marks; titles at 20 px bold', 'tank paint', 1],
    ],
    panel: '#171b1e', panelAlpha: 0.9, fleet: '#7a93ab', mount: '#c26a3c', text: ['#7a93ab', '#c26a3c'],
    paletteNote: 'Only light text and the side dots sit on the dark panels, and both pass. Light text straight over the island (the wordmark, the tagline) carries a dark shadow.',
    character: [
      ['Shape', 'Solid panels with 16 px corners and no lines; pill buttons; a segmented control for the island.'],
      ['Material', 'Nothing in particular: flat dark glass, 90 % opaque. The primary pill is light with dark text.'],
      ['HUD', 'No panel at all: a clock pill, a slim bar, and a chip per side with a colour dot and a count.'],
      ['Motion', 'A 200 ms fade with a short 8 px slide up. Taps darken the pill for 80 ms.'],
      ['Icons', '2 px strokes with round ends and corners, the common modern line set.'],
    ],
    voice: {
      play: 'Play', sizes: 'Large / Small / Tiny', waiting: 'Waiting for the other player…', win: 'You win', lose: 'You lose', draw: 'Draw',
      destroyed: 'Every enemy tank is destroyed.', taken: 'You hold the plateau', lost: 'The enemy holds the plateau', rematch: 'Rematch',
      loading: 'Loading the island', openFleet: 'Coast · west bay', openMount: 'Crag · east massif', goal: 'Destroy the enemy or hold the plateau.',
      you: 'You', enemy: 'Enemy', tagline: 'Hold the high ground.',
    },
  },
];

const VOICE_ROWS = [
  ['play', 'Play'], ['sizes', 'Large / Small / Tiny'], ['waiting', 'Waiting for the other player…'],
  ['win', 'You win'], ['lose', 'You lose'], ['draw', 'Draw'], ['destroyed', 'Every enemy tank is destroyed.'],
  ['taken', 'Plateau taken (new)'], ['lost', 'Plateau lost (new)'], ['rematch', 'Rematch'], ['loading', 'Loading the island…'],
  ['openFleet', 'Opening banner, fleet (task 08)'], ['openMount', 'Opening banner, mountain (task 08)'], ['goal', 'Destroy the enemy or hold the plateau'],
  ['you', 'You'], ['enemy', 'Enemy'], ['tagline', 'Tagline (new)'], ['strays', 'Strays awake (future, round 3 only)'],
];

// ---------------------------------------------------------------- mockup helpers
function fit(d, inner, { s = 1, bg = null, ground = null, label = '' } = {}) {
  const back = bg ? `background-image:url(./img/${bg}.jpg)` : `background:${ground}`;
  return `<figure><div class="fit ${d.cls || d.id}" style="--s:${s}"><div class="screen" style="${back}">${inner}</div></div>${label ? `<figcaption>${label}</figcaption>` : ''}</figure>`;
}
function pips(color, light, heavy, lostLight = 0, lostHeavy = 0) {
  let out = '';
  for (let i = 0; i < light; i++) out += `<b style="background:${color}" class="${i >= light - lostLight ? 'lost' : ''}"></b>`;
  for (let i = 0; i < heavy; i++) out += `<b style="background:${color}" class="h ${i >= heavy - lostHeavy ? 'lost' : ''}"></b>`;
  return `<span class="pips">${out}</span>`;
}
function seatColors(d, seat) { return seat === 'mount' ? [d.mount, d.fleet] : [d.fleet, d.mount]; }
function seatText(d, seat) { return seat === 'mount' ? [d.text[1], d.text[0]] : d.text; }
const CENTER = 'left:50%;transform:translateX(-50%);';

// ---------------------------------------------------------------- A: Field Issue
const A = {
  start(d) {
    const v = d.voice;
    return `
      <div class="plate" style="left:48px;top:18px;width:44px;height:44px">${icon('a', 'menu')}</div>
      <div class="stencil wordmark">TEAM TANKY</div>
      <div class="sub">${v.tagline}</div>
      <div style="left:48px;bottom:21px;width:270px;display:flex;flex-direction:column;gap:7px">
        <div class="label">Sector</div>
        <div style="display:flex;gap:6px">
          <div class="plate on" style="flex:1;height:44px;font-size:15px">Large</div>
          <div class="plate" style="flex:1;height:44px;font-size:15px">Small</div>
          <div class="plate" style="flex:1;height:44px;font-size:15px">Tiny</div>
        </div>
        <div class="plate primary stencil" style="height:54px;font-size:28px;letter-spacing:0.12em">${v.play}</div>
      </div>
      <div class="plate" style="right:48px;bottom:21px;height:44px;padding:0 16px;font-size:14px">Field manual</div>`;
  },
  match(d, seat) {
    const v = d.voice, [yours, theirs] = seatColors(d, seat), [tYours, tTheirs] = seatText(d, seat);
    const banner = seat === 'mount'
      ? `<div class="plate" style="${CENTER}top:86px;padding:9px 20px;flex-direction:column;gap:3px;box-shadow:inset 0 -3px 0 ${yours}, inset 0 0 0 1px rgba(236,228,207,0.28)">
           <span class="stencil" style="font-size:20px;color:${tYours}">${v.openMount}</span><span style="font-size:12px">${v.goal}</span></div>`
      : `<div class="plate" style="${CENTER}top:84px;padding:6px 16px;font-size:14px;gap:8px"><i style="display:block;width:8px;height:8px;background:${yours}"></i>${v.taken}</div>
         <div style="right:52px;top:186px;display:flex;align-items:center;gap:3px;color:${theirs};font-size:13px;text-shadow:0 1px 3px #000">
           <svg width="14" height="18" viewBox="0 0 14 18"><path d="M0 0l14 9-14 9z" fill="${theirs}" stroke="#171a13" stroke-width="1.5"/></svg><b style="color:var(--on)">2</b></div>`;
    return `
      <div class="plate" style="left:48px;top:12px;width:44px;height:44px">${icon('a', 'menu')}</div>
      <div class="plate hudplate" style="height:64px">
        <div class="clock stencil">07:42</div>
        <div style="display:flex;align-items:center;gap:8px">
          <div class="side" style="color:${tYours}">${v.you}<br>${pips(yours, 3, 2)}</div>
          <div class="bar"><i style="left:0;width:34%;background:${yours}"></i><i class="mid"></i></div>
          <div class="side" style="color:${tTheirs}">${v.enemy}<br>${pips(theirs, 3, 2, 1, 0)}</div>
        </div>
      </div>
      ${banner}
      <div class="plate" style="left:48px;bottom:21px;width:72px;height:44px;font-size:15px">All</div>
      <div class="plate" style="right:48px;bottom:21px;width:44px;height:44px">${icon('a', 'full')}</div>`;
  },
  end(d) {
    const v = d.voice;
    return `
      <div class="plate card" style="top:16px;height:354px;padding:16px 24px">
        <div class="stencil" style="font-size:40px;line-height:1;color:var(--accent)">${v.win}</div>
        <div style="font-size:13px;margin-top:6px">${v.destroyed}</div>
        <table><tr><td style="border:0;opacity:.7;font-size:12px"></td><td style="border:0;opacity:.7;font-size:12px">${v.you}</td><td style="border:0;opacity:.7;font-size:12px">${v.enemy}</td></tr>
          ${STATS.map(([k, a, b]) => `<tr><td>${k}</td><td>${a}</td><td>${b}</td></tr>`).join('')}</table>
        <div class="plate primary stencil" style="width:100%;height:46px;font-size:22px;letter-spacing:0.12em">${v.rematch}</div>
        <div style="display:flex;gap:6px;width:100%;margin-top:8px">
          <div class="plate on" style="flex:1;height:44px;font-size:14px">Large</div>
          <div class="plate" style="flex:1;height:44px;font-size:14px">Small</div>
          <div class="plate" style="flex:1;height:44px;font-size:14px">Tiny</div>
        </div>
      </div>`;
  },
  loading(d) {
    let blocks = '';
    for (let i = 0; i < 12; i++) blocks += `<i style="display:block;width:16px;height:10px;background:${i < 8 ? 'var(--on)' : 'rgba(236,228,207,0.18)'}"></i>`;
    return `
      <div style="left:0;right:0;top:0;bottom:0;background:repeating-linear-gradient(135deg, rgba(0,0,0,0.06) 0 18px, transparent 18px 36px)"></div>
      <div style="${CENTER}top:104px">${mark('a', 64)}</div>
      <div class="stencil" style="left:0;right:0;top:182px;text-align:center;font-size:44px;line-height:1">TEAM TANKY</div>
      <div style="${CENTER}top:244px;display:flex;gap:4px">${blocks}</div>
      <div class="label" style="left:0;right:0;top:266px;text-align:center">${d.voice.loading}</div>`;
  },
};

// ---------------------------------------------------------------- B: Tide & Tor
const B = {
  start(d) {
    const v = d.voice;
    const tile = (n, s, on) => `<div class="btn tile ${on ? 'on' : ''}" style="flex:1;height:52px"><span>${n}</span><small>${s}</small></div>`;
    return `
      <div class="round paper" style="left:48px;top:16px;width:44px;height:44px">${icon('b', 'menu')}</div>
      <div class="title serif">Tide <span style="color:#d9b467">&amp;</span> Tor</div>
      <div class="tag">${v.tagline}</div>
      <div class="paper" style="left:242px;top:206px;width:360px;height:150px;padding:14px 16px;display:flex;flex-direction:column;gap:10px">
        <div style="display:flex;gap:8px">${tile('Large', 'long roads', true)}${tile('Small', 'an even fight')}${tile('Tiny', 'close quarters')}</div>
        <div class="btn primary" style="height:50px;font-size:22px">${v.play}</div>
      </div>
      <div class="link" style="left:48px;bottom:21px">How to play</div>`;
  },
  match(d, seat) {
    const v = d.voice, [yours, theirs] = seatColors(d, seat), [tYours, tTheirs] = seatText(d, seat);
    const [nameY, nameT] = seat === 'mount' ? [v.enemy, v.you] : [v.you, v.enemy];
    const banner = seat === 'mount'
      ? `<div class="paper" style="${CENTER}top:88px;padding:10px 24px;text-align:center;white-space:nowrap">
           <div class="serif" style="font-size:20px;color:${tYours}">${v.openMount}</div><div style="font-size:13px">${v.goal}</div></div>`
      : `<div class="paper ribbon serif" style="${CENTER}top:84px;display:flex;align-items:center;gap:8px"><i style="display:block;width:8px;height:8px;border-radius:50%;background:${yours}"></i>${v.taken}</div>
         <div style="right:52px;top:184px;display:flex;align-items:center;gap:4px">
           <svg width="20" height="20" viewBox="0 0 20 20"><path d="M10 1l9 9-9 9-9-9z" fill="#efe6cf" stroke="#2a2620"/><circle cx="10" cy="10" r="4" fill="${theirs}"/></svg>
           <b style="color:#efe6cf;text-shadow:0 1px 3px #000;font-size:14px">2</b></div>`;
    return `
      <div class="round paper" style="left:48px;top:12px;width:44px;height:44px">${icon('b', 'menu')}</div>
      <div class="paper strip" style="left:232px;width:380px;height:56px;border-radius:28px">
        <div class="clock serif">07:42</div>
        <div style="display:flex;align-items:center;gap:8px">
          <div class="side" style="color:${tYours}">${nameY}<br>${pips(yours, 3, 2)}</div>
          <div class="bar"><i style="left:0;width:34%;background:${yours}"></i><i class="mid"></i></div>
          <div class="side" style="color:${tTheirs}">${nameT}<br>${pips(theirs, 3, 2, 1, 0)}</div>
        </div>
      </div>
      ${banner}
      <div class="round paper" style="left:48px;bottom:21px">All</div>
      <div class="round paper" style="right:48px;bottom:21px;width:44px;height:44px">${icon('b', 'full')}</div>`;
  },
  end(d) {
    const v = d.voice;
    const tile = (n, on) => `<div class="btn tile ${on ? 'on' : ''}" style="flex:1;height:44px">${n}</div>`;
    return `
      <div class="paper card" style="top:22px;height:346px;padding:16px 26px">
        <div class="serif" style="font-size:30px;line-height:1.1">${v.win}</div>
        <div style="font-size:14px;margin-top:4px">${v.destroyed}</div>
        <table><tr><td style="border:0"></td><th>${v.you}</th><th>${v.enemy}</th></tr>
          ${STATS.map(([k, a, b]) => `<tr><td>${k.replace('the plateau', 'the Tableland')}</td><td>${a}</td><td>${b}</td></tr>`).join('')}</table>
        <div class="btn primary" style="height:46px;font-size:19px">${v.rematch}</div>
        <div style="display:flex;gap:8px;margin-top:8px">${tile('Large', true)}${tile('Small')}${tile('Tiny')}</div>
      </div>`;
  },
  loading(d) {
    return `
      <div style="${CENTER}top:92px">${mark('b', 72)}</div>
      <div class="serif" style="left:0;right:0;top:180px;text-align:center;font-size:48px;line-height:1;color:var(--ink)">Tide <span style="color:var(--brass)">&amp;</span> Tor</div>
      <div class="bar" style="${CENTER}top:250px;width:240px;height:3px;border-radius:2px;box-shadow:none;background:rgba(42,38,32,0.15)"><i style="left:0;width:62%;background:var(--brass)"></i></div>
      <div style="left:0;right:0;top:264px;text-align:center;font-size:14px;font-style:italic">${d.voice.loading}</div>`;
  },
};

// ---------------------------------------------------------------- C: Tableland
const C = {
  seg(on = 0, w = 260) {
    return `<div class="seg" style="width:${w}px;height:48px">${['Large', 'Small', 'Tiny'].map((n, i) => `<span class="${i === on ? 'on' : ''}">${n}</span>`).join('')}</div>`;
  },
  start(d) {
    const v = d.voice;
    return `
      <div class="panel pill" style="left:48px;top:16px;width:44px;height:44px">${icon('c', 'menu')}</div>
      <div class="panel pill" style="right:48px;top:16px;height:44px;padding:0 18px;font-size:14px">How to play</div>
      <div class="wide wordmark">Tableland</div>
      <div class="tag">${v.tagline}</div>
      <div style="right:48px;bottom:84px">${C.seg()}</div>
      <div class="pill primary" style="right:48px;bottom:21px;width:260px;height:54px;font-size:20px">${v.play}</div>`;
  },
  match(d, seat) {
    const v = d.voice, [yours, theirs] = seatColors(d, seat), [tYours, tTheirs] = seatText(d, seat);
    const banner = seat === 'mount'
      ? `<div class="panel" style="${CENTER}top:90px;padding:12px 26px;text-align:center;white-space:nowrap">
           <div class="wide" style="font-size:20px;color:${yours}">${v.openMount}</div><div style="font-size:13px;font-weight:500;opacity:.85">${v.goal}</div></div>`
      : `<div class="panel pill chip" style="${CENTER}top:68px;height:30px;padding:0 14px"><i style="background:${yours}"></i>${v.taken}</div>
         <div class="panel pill" style="right:52px;top:180px;height:30px;padding:0 10px;gap:6px;font-size:13px"><i style="display:block;width:9px;height:9px;border-radius:50%;background:${theirs}"></i>2</div>`;
    return `
      <div class="panel pill" style="left:48px;top:12px;width:44px;height:44px">${icon('c', 'menu')}</div>
      <div style="${CENTER}top:12px;display:flex;gap:8px;align-items:center">
        <div class="pill chip"><i style="background:${yours}"></i>${v.you} 5</div>
        <div class="panel pill" style="height:32px;padding:0 14px"><span class="clock">07:42</span></div>
        <div class="pill chip"><i style="background:${theirs}"></i>${v.enemy} 4</div>
      </div>
      <div class="bar" style="${CENTER}top:52px"><i style="left:0;width:34%;background:${yours}"></i><i class="mid"></i></div>
      ${banner}
      <div class="panel pill" style="left:48px;bottom:21px;height:44px;padding:0 20px;font-size:15px">All</div>
      <div class="panel pill" style="right:48px;bottom:21px;width:44px;height:44px">${icon('c', 'full')}</div>`;
  },
  end(d) {
    const v = d.voice;
    return `
      <div class="panel card" style="top:56px;height:270px;padding:22px 30px">
        <div class="wide" style="font-size:34px;line-height:1">${v.win}</div>
        <div style="font-size:14px;font-weight:500;margin-top:6px;opacity:.85">${v.destroyed}</div>
        <div style="display:flex;gap:16px;margin:18px 0 20px">
          ${STATS.map(([k, a, b]) => `<div class="stat"><b>${a} <span style="font-size:18px;opacity:.55">/ ${b}</span></b><span>${k}</span></div>`).join('')}
        </div>
        <div style="display:flex;gap:12px">
          <div class="pill primary" style="width:160px;height:48px;font-size:17px">${v.rematch}</div>${C.seg(0, 300)}
        </div>
      </div>`;
  },
  loading(d) {
    return `
      <div class="wide" style="left:0;right:0;top:150px;text-align:center;font-size:48px;line-height:1">Tableland</div>
      <div class="bar" style="${CENTER}top:222px;width:240px;height:4px;background:rgba(243,241,234,0.15)"><i style="left:0;width:62%;background:var(--on)"></i></div>
      <div style="left:0;right:0;top:238px;text-align:center;font-size:14px;font-weight:500;opacity:.7">${d.voice.loading}</div>`;
  },
};

// ================================================================ Round 2: the visitors left
// The owner asked for more: something futuristic, dystopian and cheerful at once, as if Earth
// was invaded by aliens who already left things behind. Three directions: D, E, F.

Object.assign(MARK, {
  d: () => `
    <rect width="180" height="180" rx="40" fill="#2a2240"/>
    <path d="M72 96L50 156h80L108 96z" fill="#3ddbb0" opacity="0.38"/>
    <g transform="rotate(-10 90 84)">
      <path d="M60 80a30 28 0 0 1 60 0z" fill="#3ddbb0"/>
      <ellipse cx="90" cy="86" rx="66" ry="18" fill="#fbf3e2"/>
      <circle cx="52" cy="88" r="6" fill="#ffc94a"/><circle cx="90" cy="94" r="6" fill="#ffc94a"/><circle cx="128" cy="88" r="6" fill="#ffc94a"/>
    </g>`,
  e: () => `
    <rect width="180" height="180" rx="40" fill="#0d0e11"/>
    <circle cx="90" cy="80" r="46" fill="none" stroke="#c8f03c" stroke-width="12"/>
    <circle cx="90" cy="80" r="16" fill="#c8f03c"/>
    <path d="M56 138q34 22 68 0" fill="none" stroke="#c8f03c" stroke-width="10" stroke-linecap="round"/>`,
  f: () => `
    <defs><linearGradient id="fbeam" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#5cf0dc" stop-opacity="0"/><stop offset="1" stop-color="#5cf0dc" stop-opacity="0.9"/></linearGradient></defs>
    <rect width="180" height="180" rx="40" fill="#121a24"/>
    <path d="M80 0h20l16 114H64z" fill="url(#fbeam)"/>
    <path d="M28 148l36-36h52l36 36z" fill="#e0a84a"/>
    <path d="M90 90l9 11-9 11-9-11z" fill="#5cf0dc"/>`,
});
Object.assign(WORDMARK, {
  d: (ink) => `<text class="wm-d" fill="${ink}">Saucer Island</text>`,
  e: (ink, dark) => `<text class="wm-e" fill="${ink}">PRIZE <tspan fill="${dark ? '#c8f03c' : '#5f7a0c'}">ISLAND</tspan></text>`,
  f: (ink, dark) => `<text class="wm-f" fill="${ink}">STRANGE <tspan fill="${dark ? '#5cf0dc' : '#14786c'}">LIGHT</tspan></text>`,
});

// Invented alien glyphs for F: ornaments and separators only, never text to read.
const GLYPHS = ['M2 2v10M2 7l6-5', 'M1 12L5 2l4 10M3 8h4', 'M5 1v12M1 4h8M2 10h6', 'M1 2h8v4H1zM5 6v7', 'M2 12V2l6 10V2', 'M5 3a4 4 0 1 0 .01 0M5 1v2', 'M1 2l8 10M9 2L5 7'];
function glyphs(n, h = 12, start = 0) {
  let p = '';
  for (let i = 0; i < n; i++) p += `<path transform="translate(${i * 14} 0)" d="${GLYPHS[(i + start) % GLYPHS.length]}"/>`;
  return `<svg class="glyphs" height="${h}" viewBox="0 0 ${n * 14} 14" width="${(h * n * 14) / 14}" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round">${p}</svg>`;
}
function stats(word) { return STATS.map(([k, a, b]) => [k.replace('the plateau', word), a, b]); }

const DIRS2 = [
  {
    id: 'd', key: 'D', title: 'Saucer Island', tone: 'cheerful 70 / dystopian 30',
    idea: 'The visitors left in a hurry and their stuff is worth a fortune. A cheerful salvage race over the ruins of an invasion: cream enamel, mint glow, a round space-age face.',
    story: 'One summer the visitors came. They hovered, took some cows, rearranged a few fields and left in a hurry, leaving their things behind. The things still hum and glow and are worth a fortune. Two salvage crews want them; the biggest prize, a crashed saucer, lies on the plateau. Dystopian underneath (an invasion happened, nobody knows why they left or whether they come back), cheerful on top (people turned it into a treasure hunt).',
    leftovers: [
      ['The saucer', 'a tilted, half-buried saucer hull on the plateau, cream enamel and dull steel, its rim lights still blinking slowly; it is the thing to hold, where the capture ring is now'],
      ['Glow pods', 'mint-glowing pods the size of a barrel, half sunk in grass and sand across the island'],
      ['Flattened rings', 'rings pressed into the grass like crop circles, a pale pattern seen from the game camera'],
    ],
    bends: [
      '<b>"Serious, but a game; not playful or cartoonish":</b> bent the most of the three. The voice jokes and the shapes are rounded and friendly.',
      '<b>"The fort is from the same era as the tanks":</b> the saucer and the pods come from somewhere else, on purpose.',
      '<b>Kept:</b> stylised realism in the world (the saucer is real metal, not a toy), the warm low sun, no comic flashes, a quiet HUD.',
    ],
    names: [
      ['Saucer Island', 'The thing that came down and the place it came down on, in two words. Nothing found under it.'],
      ['Team Tanky', 'The original playful name fits this direction again, as a crew name under the saucer.'],
      ['Finders Keepers', 'The salvage rule as a title; but "Finders Keepers" is a 1985 home-computer game, so not for a store.'],
    ],
    factions: [['The Beachcombers', 'the fleet: they came by sea and take whatever washes up'], ['The Magpies', 'the mountain faction: they hoard anything that shines']],
    factionWhy: 'Nicknames, not armies: two crews after the same loot, neither one evil.',
    fonts: [['Unbounded', 'wordmark, titles and the clock', 'SIL Open Font License 1.1'], ['Nunito', 'all other text', 'SIL Open Font License 1.1']],
    clock: { cls: 'clock', font: 'Unbounded' },
    palette: [
      ['Cream', '#fbf3e2', 'cards, pills, the HUD', 'sunlit sand'],
      ['Plum ink', '#2a2240', 'text, selected toggles', 'the night the visitors came'],
      ['Glow mint', '#3ddbb0', 'primary button (plum text), salvage glow', 'the alien leftovers'],
      ['Sunflower', '#ffc94a', 'saucer lights, small highlights', 'the ochre earth, brightened'],
      ['Alert', '#e5407a', 'losses, warnings', ''],
      ['Beachcombers', '#607e9a', 'side colour: bar, dots, marks', 'tank paint', 0],
      ['Magpies', '#b0592f', 'side colour: bar, dots, marks', 'tank paint', 1],
      ['Beachcombers ink', '#46627d', 'side names and banners on cream', 'the fleet colour, darker', 0],
      ['Magpies ink', '#8c4220', 'side names and banners on cream', 'the mountain colour, darker', 1],
    ],
    panel: '#fbf3e2', fleet: '#607e9a', mount: '#b0592f', text: ['#46627d', '#8c4220'], word: 'the saucer',
    paletteNote: 'Mint and sunflower are never text on cream; the mint button carries plum text (8.5 : 1). Cream measures low against the light ground, so every card keeps its plum drop edge and shadow.',
    character: [
      ['Shape', 'Fat rounded cards (22 px corners) and pills, like a kitchen appliance from a 1960s future.'],
      ['Material', 'Cream enamel with a soft plum drop edge. The one glowing thing on screen is the mint button: the salvage glow.'],
      ['HUD', 'One cream pill at the top: a round clock, a soft bar, and a badge per side with a dot per tank.'],
      ['Motion', '220 ms ease-out. The primary button\'s glow swells once when it becomes active, then stays still. Nothing bounces or loops.'],
      ['Icons', 'Chunky 2.5 px rounded strokes, friendly.'],
    ],
    voice: {
      play: 'Go salvage', sizes: 'Large / Small / Tiny', waiting: 'Scanning the sky for another crew…', win: 'Finders keepers!', lose: 'Losers weepers.', draw: 'Nobody keeps anything',
      destroyed: 'Every rival tank is scrap now.', taken: 'The saucer is yours', lost: 'They have the saucer', rematch: 'Again!', loading: 'Warming up the island…',
      openFleet: 'The Beachcombers · west bay', openMount: 'The Magpies · east massif', goal: 'Scrap their tanks or keep the saucer.',
      you: 'You', enemy: 'Them', tagline: 'They left. We stayed. Finders keepers.',
    },
  },
  {
    id: 'e', key: 'E', title: 'Prize Island', tone: 'cheerful 50 / dystopian 50',
    idea: 'The visitors left one machine running: a polite eye that stages the duel as a TV show. Studio black, acid lime and lower thirds; the friendliest voice in the game is the most sinister one.',
    story: 'The visitors left one thing behind on purpose: the Host, a polite floating eye that still runs the island as a show for an audience nobody has ever seen. It picks two crews, names them Team Blue and Team Rust, and pays the winner in alien technology. Whoever holds the Podium, a black monolith on the plateau, when the time runs out wins. Nobody chose to play. Everybody smiles.',
    leftovers: [
      ['The Podium', 'a black glass monolith on the plateau, about 6 m high, with a lime ring of light around its top that brightens for the side holding it'],
      ['Broadcast pylons', 'thin black masts on the ridges, each with a single lime lens turned towards the fight'],
      ['The Host', 'a floating eye the size of a car, matt white shell, lime iris; in the interface it appears as an avatar when it speaks'],
    ],
    bends: [
      '<b>"Serious, but a game":</b> the menace is real and serious, but it is spoken as a game show.',
      '<b>"Interface colours drawn from the island":</b> broken on purpose. Studio black and acid lime are the Host\'s colours, not the island\'s.',
      '<b>"The fort is from the same era as the tanks":</b> the Podium and the pylons are alien.',
      '<b>Kept:</b> stylised realism and the warm sun in the world, a small HUD, no flashing (the live dot is steady).',
    ],
    names: [
      ['Prize Island', 'Cheerful on the poster, sinister once you know who hands out the prize. Nothing found under it.'],
      ['The Host\'s Game', 'Puts the villain in the title; longer, and harder to fit under an icon. Not checked.'],
      ['Team Tanky', 'Possible as the show\'s own name for the contest, said by the Host.'],
    ],
    factions: [['Team Blue', 'the fleet, as the Host calls them'], ['Team Rust', 'the mountain faction, as the Host calls them']],
    factionWhy: 'The Host names them by their paint. That they lost their own names is the dystopian joke.',
    fonts: [['Space Grotesk', 'wordmark, titles and all text', 'SIL Open Font License 1.1'], ['Space Mono Bold', 'the clock and every number (monospaced)', 'SIL Open Font License 1.1']],
    clock: { cls: 'clock', font: 'Space Mono' },
    palette: [
      ['Glass', '#0d0e11', 'panels and lower thirds (92 % opaque)', 'none: the Host\'s studio black'],
      ['On glass', '#f2f2ec', 'text', 'sun-bleached sand'],
      ['Host lime', '#c8f03c', 'the Host, primary button (black text), live values', 'the alien leftovers'],
      ['Alert', '#ff5c6c', 'losses, the live dot', ''],
      ['Team Blue', '#8aa4bd', 'side colour and side names', 'tank paint', 0],
      ['Team Rust', '#d4784a', 'side colour and side names', 'tank paint', 1],
    ],
    panel: '#0d0e11', panelAlpha: 0.92, fleet: '#8aa4bd', mount: '#d4784a', text: ['#8aa4bd', '#d4784a'], word: 'the Podium',
    paletteNote: 'Lime is used as a fill with black text, as a bar and as text on black; all pass. Over the light ground the 92 % glass stays dark enough for every text colour.',
    character: [
      ['Shape', 'Sharp rectangles: TV lower thirds with a lime bar on the left, square buttons.'],
      ['Material', 'Studio black glass, 92 % opaque, with lime hairlines. The Host\'s eye appears as an avatar whenever it speaks.'],
      ['HUD', 'A black strip at the top: team names, a monospaced clock and a flat bar with a lime centre tick. Plateau events come as lower thirds, spoken by the Host.'],
      ['Motion', 'Lower thirds wipe in from the left in 180 ms, linear, like broadcast graphics, and leave the same way. Nothing flashes or blinks; the live dot is steady.'],
      ['Icons', '2 px square-ended outlines, broadcast style.'],
    ],
    voice: {
      play: 'Enter the arena', sizes: 'Arena: Large / Small / Tiny', waiting: 'Finding you a worthy opponent…', win: 'A winner!', lose: 'Eliminated', draw: 'Nobody wins tonight',
      destroyed: 'Every rival tank is out of the show.', taken: 'You hold the Podium! The crowd is delighted.', lost: 'The Podium changes hands. How exciting.',
      rematch: 'Play again?', loading: 'Preparing the arena…', openFleet: 'Team Blue · west bay', openMount: 'Team Rust · east massif',
      goal: 'Destroy the other team or hold the Podium. The Host is watching.', you: 'Team Blue', enemy: 'Team Rust',
      youRow: 'Your team\'s name (Team Blue or Team Rust), on the left', enemyRow: 'The other team\'s name', tagline: 'The visitors left. The show goes on.',
    },
  },
  {
    id: 'f', key: 'F', title: 'Strange Light', tone: 'cheerful 30 / dystopian 70',
    idea: 'The visitors left a light on the plateau, and the hill people came back from it changed. Night-blue instruments, a teal glow and alien glyphs, with dry human humour against it.',
    story: 'The visitors never landed. They left a light: one evening a beam came down on the plateau, and it never went out. The hill people went up to it and came back changed; their lanterns burn teal now and they call themselves the Kindled. The fleet stayed away and holds out on the coast. Both want the light, for opposite reasons. The cheer is in the people: dry jokes, warm ochre, the stubbornness of the Holdouts.',
    leftovers: [
      ['The light', 'a soft teal column of light standing on the plateau from the sky to the ground, faint by day; it is the thing to hold, where the capture ring is now'],
      ['Glass growths', 'teal crystal growths in rock crevices and on the old stone tower, spreading outwards from the plateau'],
      ['Teal lanterns', 'the mountain tanks\' hanging lanterns glow teal instead of warm yellow (a change to the tank models, for a later task)'],
    ],
    bends: [
      '<b>"Light: no dark mood":</b> the world stays sunlit, but the interface is night-blue and the story is the darkest of the three.',
      '<b>"Stylised realism":</b> a beam of light and glowing crystal are not realistic; they stay soft and few.',
      '<b>The factions:</b> the mountain people are no longer just a hill people; they are the Kindled, touched by the light.',
      '<b>Kept:</b> the warm island, a readable HUD, no flashes; the glow settles once and never pulses.',
    ],
    names: [
      ['Strange Light', 'Short and a little uneasy; says what came down. Close to "The Strange Lights", a 2026 indie horror game.'],
      ['Kindled', 'The mountain faction\'s name as the title. One word. Not checked.'],
      ['The Light on the Hill', 'Plain and story-like; long for an icon. Not checked.'],
    ],
    factions: [['The Holdouts', 'the fleet, who stayed away from the light'], ['The Kindled', 'the mountain faction, changed by it']],
    factionWhy: 'One side resists, one side has been touched. The name tells you which side of the story you are on.',
    fonts: [['Syne 800', 'wordmark and titles', 'SIL Open Font License 1.1'], ['IBM Plex Sans', 'all text and the clock (tabular figures)', 'SIL Open Font License 1.1']],
    clock: { cls: 'clock', font: 'IBM Plex Sans' },
    palette: [
      ['Night', '#121a24', 'panels (90 % opaque)', 'the sea at dusk'],
      ['On night', '#eef0e8', 'text', 'sea foam'],
      ['Strange teal', '#5cf0dc', 'the light: primary button, plateau, corner ticks', 'the alien leftovers'],
      ['Ochre', '#e0a84a', 'the clock in the last minute, warmth', 'the ochre earth'],
      ['Alert', '#ff6a4d', 'losses, warnings', ''],
      ['Holdouts', '#8ba5bd', 'side colour and side names', 'tank paint', 0],
      ['Kindled', '#d0794a', 'side colour and side names', 'tank paint', 1],
    ],
    panel: '#121a24', panelAlpha: 0.9, fleet: '#8ba5bd', mount: '#d0794a', text: ['#8ba5bd', '#d0794a'], word: 'the light',
    paletteNote: 'Teal is the only glow and is used for lines, the button outline and short labels; it passes as text on night. Light text straight over the island (the title) carries a dark shadow.',
    character: [
      ['Shape', 'Night-blue panels with teal corner ticks, like a scope; buttons with one cut corner.'],
      ['Material', 'Dark instrument glass. The alien light is the only glow, on the primary button and the plateau. Invented alien glyphs serve as ornaments and separators, never as text you must read.'],
      ['HUD', 'A night panel at the top: the clock in tabular figures, a thin bar with a glowing centre, side names with diamond pips.'],
      ['Motion', '300 ms fade; the teal glow settles in once over 600 ms. Nothing slides or pulses.'],
      ['Icons', '1.5 px outlines with round ends, teal on night.'],
    ],
    voice: {
      play: 'Into the light', sizes: 'Large / Small / Tiny', waiting: 'Watching the sky for another player…', win: 'The light is ours', lose: 'The light is theirs', draw: 'The light burns on',
      destroyed: 'Their last tank has gone dark.', taken: 'We hold the light', lost: 'They hold the light', rematch: 'Again, before dark', loading: 'Following the light…',
      openFleet: 'The Holdouts · west bay', openMount: 'The Kindled · east massif', goal: 'Break their tanks, or hold the light.',
      you: 'Holdouts', enemy: 'Kindled', youRow: 'Your faction\'s name, on the left', enemyRow: 'The other faction\'s name', tagline: 'Something left a light on.',
    },
  },
];

// ---------------------------------------------------------------- D: Saucer Island
const D = {
  tog(on = 0, h = 44, col = false) {
    return ['Large', 'Small', 'Tiny'].map((n, i) => `<div class="pill tog ${i === on ? 'on' : ''}" style="${col ? '' : 'flex:1;'}height:${h}px">${n}</div>`).join('');
  },
  start(d) {
    const v = d.voice;
    return `
      <div class="cream pill" style="left:48px;top:16px;width:44px;height:44px">${icon('d', 'menu')}</div>
      <div class="disp" style="left:106px;top:14px;font-size:36px;line-height:1.05;color:var(--cream);text-shadow:0 2px 0 rgba(42,34,64,0.7),0 4px 14px rgba(0,0,0,0.5)">Saucer Island</div>
      <div style="left:108px;top:58px;font-size:15px;color:var(--cream);text-shadow:0 1px 4px rgba(0,0,0,0.85)">${v.tagline}</div>
      <div class="cream" style="right:48px;top:92px;width:280px;height:277px;padding:14px 18px 18px;display:flex;flex-direction:column;gap:8px">
        <div style="font-size:13px;opacity:0.7;display:flex;align-items:center;gap:6px"><span class="glowdot"></span>Pick an island</div>
        ${D.tog(0, 44, true)}
        <div class="pill go" style="height:56px;font-size:19px;margin-top:6px">${v.play}</div>
      </div>
      <div class="cream pill" style="left:48px;bottom:21px;height:44px;padding:0 18px;font-size:15px">How to play</div>`;
  },
  match(d, seat) {
    const v = d.voice, [yours, theirs] = seatColors(d, seat), [tYours, tTheirs] = seatText(d, seat);
    const banner = seat === 'mount'
      ? `<div class="cream" style="${CENTER}top:80px;padding:10px 22px;text-align:center;white-space:nowrap;border-radius:18px">
           <div class="disp" style="font-size:17px;color:${tYours}">${v.openMount}</div><div style="font-size:13px">${v.goal}</div></div>`
      : `<div class="cream pill" style="${CENTER}top:76px;height:32px;padding:0 14px;gap:8px;font-size:14px;border-radius:16px"><span class="glowdot"></span>${v.taken}</div>
         <div class="cream pill" style="right:52px;top:180px;height:30px;padding:0 10px;gap:6px;font-size:13px;border-radius:15px"><i style="display:block;width:10px;height:10px;border-radius:50%;background:${theirs}"></i>2</div>`;
    return `
      <div class="cream pill" style="left:48px;top:12px;width:44px;height:44px">${icon('d', 'menu')}</div>
      <div class="cream" style="${CENTER}top:10px;height:58px;padding:0 16px;border-radius:29px;display:flex;align-items:center;gap:12px">
        <div style="text-align:center;font-size:12px;line-height:1.5;color:${tYours}">${v.you}<br>${pips(yours, 3, 2)}</div>
        <div style="display:flex;flex-direction:column;align-items:center;gap:6px"><div class="clock">07:42</div><div class="bar"><i style="left:0;width:34%;background:${yours}"></i><i class="mid"></i></div></div>
        <div style="text-align:center;font-size:12px;line-height:1.5;color:${tTheirs}">${v.enemy}<br>${pips(theirs, 3, 2, 1, 0)}</div>
      </div>
      ${banner}
      <div class="cream pill" style="left:48px;bottom:21px;height:44px;padding:0 20px;font-size:15px">All</div>
      <div class="cream pill" style="right:48px;bottom:21px;width:44px;height:44px">${icon('d', 'full')}</div>`;
  },
  end(d) {
    const v = d.voice;
    return `
      <div class="cream" style="left:202px;top:24px;width:440px;height:342px;padding:18px 24px;text-align:center;border-radius:28px">
        <div class="disp" style="font-size:30px;line-height:1.1">${v.win}</div>
        <div style="font-size:14px;margin-top:4px">${v.destroyed}</div>
        <div style="display:flex;gap:8px;margin:14px 0">${stats(d.word).map(([k, a, b]) => `<div style="flex:1;background:rgba(42,34,64,0.07);border-radius:14px;padding:8px 4px">
          <div class="disp" style="font-size:20px">${a}<span style="opacity:0.45;font-size:13px"> / ${b}</span></div><div style="font-size:11px;opacity:0.75">${k}</div></div>`).join('')}</div>
        <div class="pill go" style="height:50px;font-size:18px">${v.rematch}</div>
        <div style="display:flex;gap:6px;margin-top:10px">${D.tog()}</div>
      </div>`;
  },
  loading(d) {
    let dots = '';
    for (let i = 0; i < 10; i++) dots += `<i style="display:block;width:10px;height:10px;border-radius:50%;background:${i < 6 ? 'var(--mint)' : 'rgba(251,243,226,0.2)'}"></i>`;
    return `
      <div style="left:0;right:0;top:0;bottom:0;background:radial-gradient(circle at 50% 36%, rgba(61,219,176,0.25), transparent 42%)"></div>
      <div style="${CENTER}top:70px">${mark('d', 80)}</div>
      <div class="disp" style="left:0;right:0;top:170px;text-align:center;font-size:38px;line-height:1;color:var(--cream)">Saucer Island</div>
      <div style="${CENTER}top:234px;display:flex;gap:7px">${dots}</div>
      <div style="left:0;right:0;top:256px;text-align:center;font-size:15px;color:var(--cream);opacity:0.85">${d.voice.loading}</div>`;
  },
};

// ---------------------------------------------------------------- E: Prize Island
const E = {
  sq(on = 0, w = 84, h = 48) {
    return ['Large', 'Small', 'Tiny'].map((n, i) => `<div class="btn sq ${i === on ? 'on' : ''}" style="${w ? `width:${w}px;` : 'flex:1;'}height:${h}px">${n}</div>`).join('');
  },
  host(text, extra = '') {
    return `<div class="glass" style="display:flex;align-items:center;gap:10px;padding:6px 14px 6px 6px;height:44px;${extra}">${mark('e', 32)}<span style="font-size:14px">${text}</span></div>`;
  },
  start(d) {
    const v = d.voice;
    return `
      <div class="glass btn" style="left:48px;top:16px;width:44px;height:44px">${icon('e', 'menu')}</div>
      <div class="live" style="left:106px;top:30px;text-shadow:0 1px 3px #000"><i></i>Live from the island</div>
      <div style="right:48px;top:16px">${E.host('“Welcome back, contestant.”')}</div>
      <div class="glass line" style="left:48px;bottom:92px;padding:10px 18px 12px">
        <div class="disp" style="font-size:42px;line-height:1">Prize <span style="color:var(--lime)">Island</span></div>
        <div style="font-size:14px;margin-top:4px">${v.tagline}</div>
      </div>
      <div style="left:48px;bottom:21px;display:flex;gap:6px">${E.sq()}</div>
      <div class="btn lime" style="right:48px;bottom:21px;width:270px;height:56px;font-size:18px">${v.play}</div>`;
  },
  match(d, seat) {
    const v = d.voice, [yours, theirs] = seatColors(d, seat), [tYours, tTheirs] = seatText(d, seat);
    const [nY, nT] = seat === 'mount' ? [v.enemy, v.you] : [v.you, v.enemy];
    const banner = seat === 'mount'
      ? `<div class="third" style="${CENTER}bottom:21px;white-space:nowrap;border-left-color:${yours}"><small>Tonight's contestants</small>
           <div class="disp" style="font-size:20px;color:${tYours}">${v.openMount}</div><div style="font-size:13px">${v.goal}</div></div>`
      : `<div class="third" style="${CENTER}bottom:21px;white-space:nowrap;display:flex;align-items:center;gap:10px">${mark('e', 28)}<div><small>The Host</small><span style="font-size:15px">${v.taken}</span></div></div>
         <div style="right:52px;top:180px;display:flex;align-items:center;gap:5px"><i style="display:block;width:14px;height:14px;background:${theirs};box-shadow:0 0 0 2px #0d0e11, 0 0 0 3.5px var(--lime)"></i><b class="mono" style="font-size:14px;text-shadow:0 1px 3px #000">2</b></div>`;
    return `
      <div class="glass btn" style="left:48px;top:12px;width:44px;height:44px">${icon('e', 'menu')}</div>
      <div class="glass line" style="${CENTER}top:10px;padding:8px 16px 11px;display:flex;flex-direction:column;align-items:center;gap:7px">
        <div style="display:flex;align-items:center;gap:14px">
          <span style="display:flex;align-items:center;gap:7px;font-size:12px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;color:${tYours}">${nY} ${pips(yours, 3, 2)}</span>
          <span class="clock">07:42</span>
          <span style="display:flex;align-items:center;gap:7px;font-size:12px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;color:${tTheirs}">${pips(theirs, 3, 2, 1, 0)} ${nT}</span>
        </div>
        <div class="bar"><i style="left:0;width:34%;background:${yours}"></i><i class="mid"></i></div>
      </div>
      ${banner}
      <div class="btn sq" style="left:48px;bottom:21px;width:72px;height:44px">All</div>
      <div class="glass btn" style="right:48px;bottom:21px;width:44px;height:44px">${icon('e', 'full')}</div>`;
  },
  end(d) {
    const v = d.voice;
    return `
      <div class="glass" style="left:162px;top:24px;width:520px;height:342px;padding:14px 26px;box-shadow:inset 0 3px 0 var(--lime)">
        <div class="live" style="color:var(--lime)">Results · Arena Large</div>
        <div class="disp" style="font-size:40px;line-height:1.05;color:var(--lime);margin-top:6px">${v.win}</div>
        <div style="font-size:14px">${v.destroyed}</div>
        <table style="width:100%;border-collapse:collapse;font-size:14px;margin:10px 0 14px">
          <tr><td></td><td class="mono" style="text-align:right;font-size:11px;color:${d.text[0]}">TEAM BLUE</td><td class="mono" style="text-align:right;font-size:11px;color:${d.text[1]}">TEAM RUST</td></tr>
          ${stats(d.word).map(([k, a, b]) => `<tr style="border-top:1px solid rgba(242,242,236,0.18)"><td style="padding:4px 0">${k}</td><td class="mono" style="text-align:right">${a}</td><td class="mono" style="text-align:right;width:96px">${b}</td></tr>`).join('')}
        </table>
        <div class="btn lime" style="height:48px;font-size:17px">${v.rematch}</div>
        <div style="display:flex;gap:6px;margin-top:8px">${E.sq(0, 0, 44)}</div>
      </div>`;
  },
  loading(d) {
    return `
      <div class="live" style="left:48px;top:24px"><i></i>Live from the island</div>
      <div style="${CENTER}top:66px">${mark('e', 84)}</div>
      <div class="disp" style="left:0;right:0;top:170px;text-align:center;font-size:40px;line-height:1">Prize <span style="color:var(--lime)">Island</span></div>
      <div class="bar" style="${CENTER}top:228px;width:240px;height:4px"><i style="left:0;width:62%;background:var(--lime)"></i></div>
      <div class="mono" style="left:0;right:0;top:244px;text-align:center;font-size:14px">${d.voice.loading}</div>
      <div style="left:0;right:0;top:268px;text-align:center;font-size:13px;opacity:0.6">Stay tuned.</div>`;
  },
};

// ---------------------------------------------------------------- F: Strange Light
const F = {
  chips(on = 0, w = 86, h = 48) {
    return ['Large', 'Small', 'Tiny'].map((n, i) => `<div class="btn chip cut ${i === on ? 'on' : ''}" style="${w ? `width:${w}px;` : 'flex:1;'}height:${h}px">${n}</div>`).join('');
  },
  start(d) {
    const v = d.voice;
    return `
      <div class="night cut btn" style="left:48px;top:16px;width:44px;height:44px">${icon('f', 'menu')}</div>
      <div class="night cut btn" style="right:48px;top:16px;height:44px;padding:0 16px;font-size:14px">How to play</div>
      <div class="disp" style="left:0;right:0;top:24px;text-align:center;font-size:32px;line-height:1;text-shadow:0 0 18px rgba(92,240,220,0.5),0 2px 10px rgba(0,0,0,0.75)">Strange <span style="color:var(--teal)">Light</span></div>
      <div style="left:0;right:0;top:64px;text-align:center;font-size:15px;text-shadow:0 1px 5px rgba(0,0,0,0.9)">${v.tagline}</div>
      <div style="${CENTER}top:90px;filter:drop-shadow(0 1px 2px #000)">${glyphs(7, 11)}</div>
      <div class="night" style="${CENTER}bottom:21px;width:580px;height:76px;padding:14px 16px;display:flex;gap:8px;align-items:center">
        ${F.chips()}<span style="margin:0 6px">${glyphs(1, 14, 5)}</span>
        <div class="btn light cut" style="flex:1;height:48px;font-size:16px">${v.play}</div>
      </div>`;
  },
  match(d, seat) {
    const v = d.voice, [yours, theirs] = seatColors(d, seat), [tYours, tTheirs] = seatText(d, seat);
    const [nY, nT] = seat === 'mount' ? [v.enemy, v.you] : [v.you, v.enemy];
    const banner = seat === 'mount'
      ? `<div class="night" style="${CENTER}top:84px;padding:12px 26px;text-align:center;white-space:nowrap">
           <div class="disp" style="font-size:15px;color:${tYours}">${v.openMount}</div><div style="font-size:13px;margin:3px 0 5px">${v.goal}</div>${glyphs(5, 9, 2)}</div>`
      : `<div class="night" style="${CENTER}top:80px;padding:7px 16px;display:flex;align-items:center;gap:8px;font-size:14px"><i style="display:block;width:8px;height:8px;transform:rotate(45deg);background:var(--teal);box-shadow:0 0 6px var(--teal)"></i>${v.taken}</div>
         <div style="right:52px;top:180px;display:flex;align-items:center;gap:6px"><i style="display:block;width:13px;height:13px;transform:rotate(45deg);background:${theirs};box-shadow:0 0 0 2px #121a24, 0 0 0 3px var(--teal)"></i><b style="font-size:14px;text-shadow:0 1px 3px #000">2</b></div>`;
    return `
      <div class="night cut btn" style="left:48px;top:12px;width:44px;height:44px">${icon('f', 'menu')}</div>
      <div class="night" style="${CENTER}top:10px;padding:8px 14px;display:flex;align-items:center;gap:10px">
        <div class="side" style="color:${tYours}">${nY}<br>${pips(yours, 3, 2)}</div>
        <div style="display:flex;flex-direction:column;align-items:center;gap:7px"><div class="clock">07:42</div><div class="bar"><i style="left:0;width:34%;background:${yours}"></i><i class="mid"></i></div></div>
        <div class="side" style="color:${tTheirs}">${nT}<br>${pips(theirs, 3, 2, 1, 0)}</div>
      </div>
      ${banner}
      <div class="btn chip cut" style="left:48px;bottom:21px;width:72px;height:44px">All</div>
      <div class="night cut btn" style="right:48px;bottom:21px;width:44px;height:44px">${icon('f', 'full')}</div>`;
  },
  end(d) {
    const v = d.voice;
    return `
      <div class="night" style="left:192px;top:22px;width:460px;height:346px;padding:14px 26px;text-align:center">
        ${glyphs(7, 10, 1)}
        <div class="disp" style="font-size:24px;line-height:1.2;margin-top:8px">${v.win}</div>
        <div style="font-size:14px">${v.destroyed}</div>
        <table style="width:100%;border-collapse:collapse;font-size:14px;margin:10px 0 14px;text-align:left;font-variant-numeric:tabular-nums">
          <tr><td></td><td style="text-align:right;font-size:11px;letter-spacing:0.1em;color:${d.text[0]}">HOLDOUTS</td><td style="text-align:right;font-size:11px;letter-spacing:0.1em;color:${d.text[1]}">KINDLED</td></tr>
          ${stats(d.word).map(([k, a, b]) => `<tr style="border-top:1px solid rgba(238,240,232,0.18)"><td style="padding:4px 0">${k}</td><td style="text-align:right">${a}</td><td style="text-align:right;width:90px">${b}</td></tr>`).join('')}
        </table>
        <div class="btn light cut" style="height:48px;font-size:15px">${v.rematch}</div>
        <div style="display:flex;gap:6px;margin-top:8px">${F.chips(0, 0, 44)}</div>
      </div>`;
  },
  loading(d) {
    return `
      <div style="left:404px;top:0;width:36px;height:300px;background:linear-gradient(rgba(92,240,220,0), rgba(92,240,220,0.55));filter:blur(5px)"></div>
      <div style="left:322px;top:298px;width:200px;height:0;border-bottom:48px solid #2c2a22;border-left:44px solid transparent;border-right:44px solid transparent"></div>
      <div class="disp" style="left:0;right:0;top:132px;text-align:center;font-size:32px;line-height:1;text-shadow:0 2px 12px rgba(0,0,0,0.9)">Strange <span style="color:var(--teal)">Light</span></div>
      <div class="bar" style="${CENTER}top:190px;width:240px;height:3px"><i style="left:0;width:62%;background:var(--teal)"></i></div>
      <div style="left:0;right:0;top:204px;text-align:center;font-size:14px;text-shadow:0 1px 6px #000">${d.voice.loading}</div>`;
  },
};

// ================================================================ Round 3: the chosen mix (G)
// The owner's mix: E's colours, F's glow, D's rounded shapes, hand-made touches, and the island
// as the arena. Factions (owner, round 3): the humans in the blue tanks against aggressive alien
// invaders, plus a third, neutral faction: the Strays.

const RING = 'M82.2 35.6 L87.0 34.8 L92.0 34.7 L96.9 35.2 L101.7 36.4 L106.3 38.1 L110.6 40.4 L114.6 43.1 L118.3 46.2 L121.7 49.7 L124.7 53.4 L127.4 57.3 L129.7 61.5 L131.7 65.8 L133.4 70.4 L134.6 75.1 L135.3 80.0 L135.5 85.0 L135.1 90.0 L134.1 95.0 L132.4 99.8 L130.1 104.4 L127.2 108.6 L123.8 112.4 L120.0 115.7 L115.7 118.5 L111.2 120.8 L106.6 122.6 L101.8 123.9 L96.9 124.8 L92.0 125.3 L87.0 125.3 L82.1 124.9 L77.1 124.1 L72.3 122.8 L67.5 121.1 L62.9 118.8 L58.5 115.9 L54.5 112.5 L51.0 108.6 L48.0 104.3 L45.6 99.6 L43.8 94.6 L42.7 89.4 L42.2 84.2 L42.3 79.0 L43.0 73.8 L44.2 68.8 L45.9 63.9 L47.9 59.3 L50.4 54.8 L53.2 50.5 L56.4 46.4 L60.0 42.7 L64.0 39.2 L68.4 36.2 L73.1 33.7 L78.2 31.8 L83.5 30.5 L88.9 29.9 L94.4 30.0';
const EYE = `<path d="${RING}" fill="none" stroke="#c8f03c" stroke-width="11" stroke-linecap="round" stroke-linejoin="round"/>
    <ellipse cx="91" cy="80" rx="16" ry="15" transform="rotate(-12 91 80)" fill="#c8f03c"/>
    <path d="M52 146c14 9 26 13 39 12s24-6 37-16" fill="none" stroke="#c8f03c" stroke-width="10" stroke-linecap="round"/>`;
MARK.g = () => `
    <rect width="180" height="180" rx="40" fill="#0d0e11"/>
    <g opacity="0.55" style="filter:blur(5px)">${EYE}</g>${EYE}`;
WORDMARK.g = (ink, dark) => `<text class="wm-g" fill="${ink}">ARENA <tspan fill="${dark ? '#c8f03c' : '#56700a'}">ISLAND</tspan></text>`;

// Hand-drawn marks: a marker circle that overshoots its start, an underline stroke.
function scribble(w, h, color = '#c8f03c') {
  let d = '';
  for (let i = 0; i <= 40; i++) {
    const t = i / 40, a = (200 + t * 385) * Math.PI / 180, rx = w / 2 + 2 + t * 4, ry = h / 2 + 1 + t * 3;
    d += `${i ? 'L' : 'M'}${(w / 2 + 6 + rx * Math.cos(a)).toFixed(1)} ${(h / 2 + 6 + ry * Math.sin(a) + Math.sin(a * 3) * 0.8).toFixed(1)}`;
  }
  return `<svg width="${w + 12}" height="${h + 12}"><path d="${d}" fill="none" stroke="${color}" stroke-width="2.5" stroke-linecap="round"/></svg>`;
}
function underline(w, color = '#c8f03c') {
  return `<svg width="${w}" height="12" style="overflow:visible"><path d="M2 8C${w * 0.3} 2 ${w * 0.62} 11 ${w - 2} 4" fill="none" stroke="${color}" stroke-width="4" stroke-linecap="round"/></svg>`;
}

const G = {
  seg(on = 0, w = 300, h = 50) {
    return `<div class="seg" style="width:${w}px;height:${h}px">${['Large', 'Small', 'Tiny'].map((n, i) => `<span class="${i === on ? 'on' : ''}">${n}${i === on ? scribble((w - 16) / 3 - 4, h - 8) : ''}</span>`).join('')}</div>`;
  },
  host(text, size = 32) { return `<div class="bubble">${mark('g', size)}<span style="font-size:14px">${text}</span></div>`; },
  start(d) {
    const v = d.voice;
    return `
      <div class="glass pill" style="left:48px;top:16px;width:44px;height:44px;border-radius:14px">${icon('g', 'menu')}</div>
      <div class="sticker" style="left:106px;top:22px;transform:rotate(-4deg);display:flex;align-items:center;gap:6px"><i style="display:block;width:9px;height:9px;border-radius:50%;background:var(--alert)"></i>live from the arena</div>
      <div style="right:48px;top:16px">${G.host(d.hello || '“Welcome back, Home Team!”')}</div>
      <div class="disp" style="left:48px;bottom:118px;font-size:54px;line-height:0.95;text-shadow:0 3px 14px rgba(0,0,0,0.7)">${(d.t || ['Arena', 'Island'])[0]}<br><span style="color:var(--lime);text-shadow:0 0 18px rgba(200,240,60,0.55),0 3px 14px rgba(0,0,0,0.6)">${(d.t || ['Arena', 'Island'])[1]}</span></div>
      <div class="hand" style="left:52px;bottom:86px;font-size:22px;transform:rotate(-2deg);text-shadow:0 1px 4px #000">${v.tagline}</div>
      <div style="left:50px;bottom:78px">${underline(170)}</div>
      <div style="left:48px;bottom:21px">${G.seg()}</div>
      <div class="pill go" style="right:48px;bottom:21px;width:280px;height:56px;font-size:22px">${v.play}</div>`;
  },
  match(d, seat) {
    const v = d.voice, s = d.seats?.[seat];
    const [yours, theirs] = s ? [s[0][1], s[1][1]] : seatColors(d, seat);
    const [nY, nT] = s ? [s[0][0], s[1][0]] : seat === 'mount' ? ['Away', 'Home'] : ['Home', 'Away'];
    const glowT = s ? s[0][2] : 'rgba(255,122,61,0.5)';
    const banner = seat === 'mount'
      ? `<div class="glass" style="${CENTER}top:86px;padding:12px 26px 10px;text-align:center;white-space:nowrap;border-radius:20px;box-shadow:0 0 0 1.5px ${yours}, 0 0 20px ${glowT}">
           <div class="disp" style="font-size:24px;color:${yours};text-shadow:0 0 14px ${glowT}">${v.openMount}</div>
           <div style="font-size:14px">${v.goal}</div><div class="hand" style="font-size:18px;color:var(--lime);margin-top:2px">the crowd is watching…</div></div>`
      : `<div style="${CENTER}bottom:21px;white-space:nowrap">${G.host(v.taken, 30)}</div>
         <div class="hand" style="left:540px;bottom:58px;font-size:22px;color:var(--lime);transform:rotate(-8deg);text-shadow:0 1px 3px #000">ooh!</div>
         <div class="glass pill" style="right:52px;top:178px;height:32px;padding:0 11px;gap:6px;font-size:13px;box-shadow:0 0 12px rgba(255,122,61,0.45)"><i style="display:block;width:10px;height:10px;border-radius:50%;background:${theirs};box-shadow:0 0 6px ${theirs}"></i><span class="mono">2</span></div>
         ${d.seats ? '' : `<div class="pill" style="left:52px;top:196px;height:32px;padding:0 12px;gap:6px;background:rgba(236,230,214,0.92);color:#0d0e11;font-size:13px"><span class="hand" style="font-size:18px">zzz</span> Stray</div>`}`;
    return `
      <div class="glass pill" style="left:48px;top:12px;width:44px;height:44px;border-radius:14px">${icon('g', 'menu')}</div>
      <div class="glass hair" style="${CENTER}top:10px;padding:8px 16px 10px;border-radius:22px;display:flex;flex-direction:column;align-items:center;gap:7px">
        <div style="display:flex;align-items:center;gap:14px">
          <span style="display:flex;align-items:center;gap:7px;font-size:12px;font-weight:800;letter-spacing:0.08em;text-transform:uppercase;color:${yours}">${nY} ${d.pipsFor ? d.pipsFor(nY, yours, 0) : pips(yours, 3, 2)}</span>
          <span class="clock">07:42</span>
          <span style="display:flex;align-items:center;gap:7px;font-size:12px;font-weight:800;letter-spacing:0.08em;text-transform:uppercase;color:${theirs}">${d.pipsFor ? d.pipsFor(nT, theirs, 1) : pips(theirs, 3, 2, 1, 0)} ${nT}</span>
        </div>
        <div class="bar"><i style="left:0;width:34%;background:${yours};box-shadow:0 0 8px ${yours}"></i><i class="mid"></i></div>
      </div>
      ${banner}
      <div class="glass pill" style="left:48px;bottom:21px;height:44px;padding:0 20px;font-size:15px">All</div>
      <div class="glass pill" style="right:48px;bottom:21px;width:44px;height:44px;border-radius:14px">${icon('g', 'full')}</div>`;
  },
  end(d) {
    const v = d.voice;
    return `
      <div class="glass" style="left:162px;top:22px;width:520px;height:346px;padding:16px 26px;border-radius:26px;box-shadow:var(--glow)">
        <div class="sticker" style="position:absolute;right:22px;top:-10px;transform:rotate(5deg)">results!</div>
        <div class="disp" style="font-size:44px;line-height:1;color:var(--lime);text-shadow:0 0 16px rgba(200,240,60,0.5)">${v.win}</div>
        <div style="font-size:14px;margin-top:4px">${v.destroyed}</div>
        <table style="width:100%;border-collapse:collapse;font-size:14px;margin:10px 0 14px">
          <tr><td></td>${(d.endCols || [['HOME', 'var(--home)'], ['AWAY', 'var(--away)']]).map(([n, c]) => `<td class="mono" style="text-align:right;font-size:11px;color:${c}">${n}</td>`).join('')}</tr>
          ${stats(d.word).map(([k, a, b]) => `<tr style="border-top:1px solid rgba(242,242,236,0.16)"><td style="padding:4px 0">${k}</td><td class="mono" style="text-align:right">${a}</td><td class="mono" style="text-align:right;width:90px">${b}</td></tr>`).join('')}
        </table>
        <div class="pill go" style="height:50px;font-size:20px">${v.rematch}</div>
        <div style="margin-top:10px">${G.seg(0, 468, 46)}</div>
      </div>`;
  },
  loading(d) {
    return `
      <div class="sticker" style="left:48px;top:20px;transform:rotate(-4deg);display:flex;align-items:center;gap:6px"><i style="display:block;width:9px;height:9px;border-radius:50%;background:var(--alert)"></i>live from the arena</div>
      <div style="${CENTER}top:60px">${mark(d.id, 88)}</div>
      <div class="disp" style="left:0;right:0;top:166px;text-align:center;font-size:44px;line-height:1">${(d.t || ['Arena', 'Island'])[0]} <span style="color:var(--lime);text-shadow:0 0 16px rgba(200,240,60,0.5)">${(d.t || ['Arena', 'Island'])[1]}</span></div>
      <div class="bar" style="${CENTER}top:226px;width:240px;height:6px"><i style="left:0;width:62%;background:var(--lime);box-shadow:0 0 10px var(--lime)"></i></div>
      <div class="hand" style="left:0;right:0;top:240px;text-align:center;font-size:22px">${d.voice.loading}</div>
      <div style="left:0;right:0;top:272px;text-align:center;font-size:13px;opacity:0.6">Stay tuned.</div>`;
  },
};

const DIR_G = {
  id: 'g', key: 'Round 3', title: 'Arena Island', mockScale: 1,
  promptsNote: 'Image prompts for the owner: <code>art/prompts/arena-factions.md</code> (alien units, Strays, a salvage cache, the improved Home Team) and <code>art/prompts/alien-leftovers.md</code>, section E (the Podium, the pylons, the Host).', tone: 'cheerful 50 / dystopian 50, friendlier',
  idea: 'The chosen mix. E\'s colours (studio black glass, show lime), F\'s glow on edges and lights, D\'s rounded shapes, and hand-made touches: worn rounded lettering, marker scribbles, stickers. The island itself is the arena, and the invaders broadcast the fight home as a show.',
  story: 'They came from another planet, and they did not leave. The invaders fenced off the island, set up their cameras and turned it into an arena: the war for Earth, broadcast home as a show. The Host, their polite floating eye, presents it to both sides with the same cheerful voice; it does not care who wins, only that the crowd keeps watching. The humans are the Home Team: ordinary people whose machines grew better over the years, fighting for their own ground. The invaders are the Away Team. And between them roam the Strays: machines and creatures the first wave left behind, gone feral, asleep on the salvage until somebody comes close. Dystopian, because it is a real invasion; cheerful, because everybody is on television.',
  leftovers: [
    ['The Podium', 'a black glass monolith on the plateau with a ring of light that glows in the colour of the side holding it; the plateau rule is now the arena\'s rule'],
    ['Broadcast pylons', 'black masts on the ridges and the coast, one lime lens each; they mark the edge of the arena'],
    ['The Host', 'the invaders\' presenter, a floating eye the size of a car; in the interface it speaks in a bubble with its eye as avatar'],
    ['Salvage caches', 'crates and pods from the first wave, half buried around the island, each guarded by sleeping Strays (a future game-design step)'],
  ],
  bends: [
    '<b>"Serious, but a game; not playful":</b> bent. The Host\'s voice is a game show, the shapes are rounded and friendly, and there are scribbles and stickers.',
    '<b>"Stylised realism", for the interface:</b> bent. Titles are worn hand-made lettering and some notes are handwritten; HUD numbers and small text stay clean and readable.',
    '<b>"Interface colours drawn from the island":</b> broken on purpose. Studio black and show lime are the arena\'s colours, not the island\'s.',
    '<b>"The two factions" (the fleet and the mountain people):</b> replaced. The fleet becomes the Home Team (humans, still the blue tanks). The mountain faction becomes the Away Team (alien invaders, with their own units in a future step). A third, neutral faction is added: the Strays.',
    '<b>"The fort is from the same era as the tanks":</b> the Podium, the pylons, the Host and every alien unit come from elsewhere.',
    '<b>Kept:</b> the warm sunlit island and its stylised realism, the low sun, no comic flashes, no bouncing, a quiet HUD that frames the battle.',
  ],
  names: [
    ['Arena Island (recommended)', 'Says the owner\'s idea in two words: the island is the arena. Nothing found under that exact title; "Tank Islands" and "Arenas of Tanks" exist nearby.'],
    ['Prize Island', 'From round 2: the island itself is the prize. Cheerful on the poster, sinister underneath. Nothing found.'],
    ['Home Ground', 'The humans\' side of the story: defending home ground against the Away Team. Not checked.'],
  ],
  factions: [
    ['Home Team', 'the humans, in the blue tanks: ordinary people whose machines grew better over the years; west bay'],
    ['Away Team', 'the alien invaders, aggressive and spreading, with units that walk, scuttle and lob instead of driving; east massif'],
    ['The Strays', 'feral leftovers of the first wave: round, almost cute machines and creatures that sleep on the salvage and turn nasty when woken; neutral, in a duel the hazard and the prize'],
  ],
  factionWhy: 'Home and Away are the show\'s words, and they say at once who is defending and who invaded. "The Strays" kept the controller\'s name: a stray belongs to nobody and is cute until it bites. Considered and dropped: Wildcards (sounds like cards), Ferals (loses the cute half), Leftovers (a food joke).',
  fonts: [
    ['Rubik Dirt', 'wordmark, titles and the primary button: rounded, heavy and worn', 'SIL Open Font License 1.1'],
    ['Caveat Brush', 'handwritten notes and stickers: the show crew\'s scribbles', 'SIL Open Font License 1.1'],
    ['Nunito', 'all other text, rounded and friendly', 'SIL Open Font License 1.1'],
    ['Space Mono Bold', 'the clock and every number (monospaced)', 'SIL Open Font License 1.1'],
  ],
  clock: { cls: 'clock', font: 'Space Mono' },
  palette: [
    ['Glass', '#0d0e11', 'panels, bubbles, the HUD (92 % opaque)', 'the arena\'s studio black'],
    ['On glass', '#f2f2ec', 'text', 'sun-bleached sand'],
    ['Show lime', '#c8f03c', 'the Host, primary button, glow, scribbles', 'the arena'],
    ['Alert', '#ff5c8a', 'losses and the live dot, always with words', ''],
    ['Home Team', '#8aa4bd', 'side colour: bar, pips, names, marks', 'the blue tank paint', 0],
    ['Away Team', '#ff7a3d', 'side colour and alien glow', 'the rust tank paint, heated', 1],
    ['Strays', '#ece6d6', 'neutral units and their markers (future)', 'bone: unclaimed'],
  ],
  panel: '#0d0e11', panelAlpha: 0.92, fleet: '#8aa4bd', mount: '#ff7a3d', text: ['#8aa4bd', '#ff7a3d'], word: 'the Podium',
  paletteNote: 'Every colour passes as text on the glass. The two sides are blue against orange, the pair that stays apart for every common colour-vision deficiency (see the simulation below); Home and Away have the same lightness (1.0 : 1), so they are never told apart by colour alone: your side is always on the left and the future alien units have their own shapes. The Strays are near-white, so they differ from both by lightness as well as hue. Lime belongs to the show and never marks a side.',
  character: [
    ['Shape', 'Rounded glass: 16 px corners on panels, 22 to 26 px on bubbles and the end card, pills for buttons and the island choice. Friendlier than E, still dark.'],
    ['Material', 'Studio black glass, 92 % opaque, with a faint lime hairline and glow (the glow from F). The primary button is lime and glows; side elements glow in their side colour.'],
    ['Hand-made', 'Titles in worn rounded lettering; handwritten notes in lime ("ooh!", "results!"); a marker circle around the selected island; a paper sticker for "live". Never on HUD numbers, side names or anything you must read fast.'],
    ['HUD', 'One rounded glass strip at the top: HOME and AWAY with pips, a monospaced clock, a soft bar with a glowing lime centre. The Host speaks in a bubble at the bottom.'],
    ['Motion', '200 ms fade with a short 8 px rise; glows settle in once over 400 ms and never pulse. Stickers and scribbles appear with the card, they do not animate.'],
    ['Icons', '2 px rounded strokes in lime on glass tiles with 14 px corners.'],
  ],
  voice: {
    play: 'Enter the arena', sizes: 'Arena: Large / Small / Tiny', waiting: 'Finding you an opponent… the crowd is restless.', win: 'A winner!', lose: 'Knocked out', draw: 'Nobody wins tonight',
    destroyed: 'Every rival unit is out of the arena.', taken: 'You hold the Podium! The crowd goes wild.', lost: 'The Podium changes hands!', rematch: 'Rematch!', loading: 'Building the arena…',
    openFleet: 'Home Team · west bay', openMount: 'Away Team · east massif', goal: 'Knock them out, or hold the Podium.', you: 'Home', enemy: 'Away',
    youRow: 'HOME or AWAY, your own on the left', enemyRow: 'the other one', tagline: 'The island is the arena.', strays: 'Strays are awake! Mind the salvage.',
  },
};

// Colour-vision simulation (Machado, Oliveira and Fernandes 2009, severity 1) on linear sRGB.
const CVD = {
  'Normal vision': null,
  'Protanopia': [[0.152286, 1.052583, -0.204868], [0.114503, 0.786281, 0.099216], [-0.003882, -0.048116, 1.051998]],
  'Deuteranopia': [[0.367322, 0.860646, -0.227968], [0.280085, 0.672501, 0.047413], [-0.011820, 0.042940, 0.968881]],
  'Tritanopia': [[1.255528, -0.076749, -0.178779], [-0.078411, 0.930809, 0.147602], [0.004733, 0.691367, 0.303900]],
};
function simulate(hex, m) {
  if (!m) return hex;
  const lin = rgb(hex).map((v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
  return '#' + m.map((row) => {
    const v = Math.min(1, Math.max(0, row[0] * lin[0] + row[1] * lin[1] + row[2] * lin[2]));
    return Math.round(255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055)).toString(16).padStart(2, '0');
  }).join('');
}
function cvdBlock(colors) {
  return `<div class="cvd">${Object.entries(CVD).map(([name, m]) => `<div>${name}<div class="row">${colors.map((c) => `<i style="background:${simulate(c, m)}" title="${c}"></i>`).join('')}</div></div>`).join('')}</div>
    <p class="small">Home Team, Away Team and Strays, simulated for the three common colour-vision deficiencies. The sides never depend on colour alone: the Home side is always on the left, and the future alien units have their own shapes.</p>`;
}

function roundThree() {
  const d = DIR_G;
  const units = d.unitsHtml || `<h3>The factions in detail</h3><div class="units">
      <div><p><b>Home Team (humans).</b> The blue tanks as they are: rounded naval steel, brass, rivets. Near-future, not chrome: the same machines improved over years of war, with extra armour plates, antennas and a drone rack here and there. They move on tracks and leave tracks.</p></div>
      <div><p><b>Away Team (alien invaders).</b> No tanks: organic machines that walk and crawl, with hot orange light in their seams. Three kinds, each a clear silhouette from the game camera:
        <br>· <b>Skitter</b> (light): a low, wide six-legged walker like a crab, fast and twitchy; at phone size a spiky oval with legs.
        <br>· <b>Lobber</b> (heavy): a tall bulb on three thick legs that lobs glowing blobs in a high arc; at phone size a tall drop with a bright tip.
        <br>· <b>Creeper</b> (support): a slow sliding slug that leaves orange creep on the ground and heals other invaders standing on it; at phone size a long rounded slab with a glowing trail.
        <br>They leave scorch marks and creep instead of tracks. Today's screens still show them as the rust tanks.</p></div>
      <div><p><b>The Strays (neutral).</b> Round, almost cute: bone-white shells, one big closed eye, stubby legs or a hover glow underneath. Two kinds: the <b>Puff</b>, a floating drone the size of a sheep that sleeps with its shell shut and zaps when woken, and the <b>Trundle</b>, a pill-bug crawler that sleeps rolled into a ball and rams when it unrolls. They sleep on the salvage caches and wake when any unit comes close; they attack whoever woke them. In a duel they are the hazard around the prize.</p></div>
    </div>
    <p class="small"><b>Today versus later:</b> the game today shows two tank sides. The alien units and the Strays are a future game-design step; until then the Away Team is drawn as the rust tanks and wears the orange side colour, so this brand works on today's screens as they are. Image prompts for the units, the Strays and the arena: <code>art/prompts/arena-factions.md</code>.</p>
    <h3>Colour-vision check of the three factions</h3>${cvdBlock([d.fleet, d.mount, '#ece6d6'])}
    <p class="small">Round 3's files were replaced in round 4: the Arena Island wordmark is gone, and its mark, the Host's eye, lives on as <code>host.svg</code> (shown with the round-4 files above). Round 3's rules are in the git history of <code>art/BRAND.md</code>.</p>`;
  document.getElementById('round3').innerHTML = `<div class="row3 r3small">${['start', 'match', 'end'].map((k, i) => fit(d, G[k](d, 'fleet'), { s: 0.48, bg: ['bg-wide', 'bg-fight', 'bg-after'][i] })).join('')}</div>
    <details class="r1"><summary>Show round 3 in full</summary>${direction(d).replace('<div class="facts">', `${units}<div class="facts">`)}</details>`;
}

// ================================================================ Round 4: Team Tanky (H)
// Owner, round 4: the name stays Team Tanky; every player chooses one of three factions, each
// with its own tanks; visuals matter, and the owner makes the images from prompts. The round-3
// look stays (E's colours, F's glow, D's rounded shapes, hand-made touches, the island as arena).

// The mark: a rounded tank seen from the front, its barrel looking straight at you like an eye.
const TANK_MARK = (L, D) => `<rect x="20" y="112" width="140" height="42" rx="21" fill="${L}"/>
    <g fill="${D}"><circle cx="44" cy="133" r="8"/><circle cx="74" cy="133" r="8"/><circle cx="106" cy="133" r="8"/><circle cx="136" cy="133" r="8"/></g>
    <path d="M34 106L48 84Q51 80 56 80H124Q129 80 132 84L146 106Z" fill="${L}"/>
    <path d="M56 75Q56 40 90 40Q124 40 124 75Z" fill="${L}"/>
    <circle cx="90" cy="62" r="15" fill="${D}"/><circle cx="90" cy="62" r="6" fill="${L}"/>
    <path d="M112 46L123 20" stroke="${L}" stroke-width="5" stroke-linecap="round"/><path d="M123 20l15 5-12 7z" fill="${L}"/>
    <path d="M30 167C70 160 110 171 150 162" fill="none" stroke="${L}" stroke-width="5" stroke-linecap="round"/>`;
MARK.h = () => `
    <rect width="180" height="180" rx="40" fill="#0d0e11"/>
    <g opacity="0.5" style="filter:blur(5px)">${TANK_MARK('#c8f03c', '#c8f03c')}</g>${TANK_MARK('#c8f03c', '#0d0e11')}`;
WORDMARK.h = (ink, dark) => `<text class="wm-g" fill="${ink}">TEAM <tspan fill="${dark ? '#c8f03c' : '#56700a'}">TANKY</tspan></text>`;
WM_INK.h = WM_INK.g;
TITLE.h = ['disp', 'Team Tanky'];

// Faction emblems (24 grid) and tank silhouettes (120 x 50), drawn in the faction colour.
const EMBLEM = {
  blue: '<circle cx="12" cy="4.5" r="2" fill="none" stroke="currentColor" stroke-width="2"/><path d="M12 6.5V20M7.5 9.5h9M4.5 14c0 4 3.4 6 7.5 6s7.5-2 7.5-6" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>',
  brood: '<circle cx="7.5" cy="9" r="3.2" fill="currentColor"/><circle cx="16.5" cy="9" r="3.2" fill="currentColor"/><circle cx="12" cy="16.5" r="3.6" fill="currentColor"/>',
  stray: '<rect x="3.5" y="5" width="17" height="15" rx="7" fill="none" stroke="currentColor" stroke-width="2.2"/><circle cx="12" cy="12.5" r="3" fill="currentColor"/><path d="M12 5V2" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>',
};
function emblem(k, size = 20, color = 'currentColor') { return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" style="color:${color}">${EMBLEM[k]}</svg>`; }
const SILHOUETTE = {
  blue: `<rect x="8" y="34" width="104" height="14" rx="7"/><path d="M14 34L22 22H98L106 34Z"/><path d="M40 22Q42 9 60 9Q78 9 80 22Z"/><rect x="76" y="12" width="40" height="5" rx="2"/>
    <path d="M47 9L42 0" stroke="currentColor" stroke-width="2"/><path d="M42 0l8 3-7 3z"/><g fill="#0d0e11"><circle cx="22" cy="41" r="3.5"/><circle cx="40" cy="41" r="3.5"/><circle cx="58" cy="41" r="3.5"/><circle cx="76" cy="41" r="3.5"/><circle cx="94" cy="41" r="3.5"/></g>`,
  brood: `<path d="M10 37Q12 7 58 7Q104 7 108 37Z"/><path d="M30 10l4-8 4 8M54 7l4-7 4 7M78 10l4-8 4 8"/><g stroke="currentColor" stroke-width="4" stroke-linecap="round" fill="none"><path d="M22 36l-6 12M40 37l-3 11M58 37v11M76 37l3 11M94 36l6 12"/></g>
    <path d="M30 22Q58 14 86 22" fill="none" stroke="#0d0e11" stroke-width="2"/><circle cx="104" cy="27" r="7" fill="#0d0e11"/><circle cx="104" cy="27" r="3.5"/>`,
  stray: `<ellipse cx="56" cy="25" rx="32" ry="19"/><g fill="currentColor"><circle cx="30" cy="42" r="7.5"/><circle cx="56" cy="44" r="5.5"/><circle cx="82" cy="42" r="8.5"/></g><g fill="#0d0e11"><circle cx="30" cy="42" r="3"/><circle cx="82" cy="42" r="3.5"/></g>
    <circle cx="50" cy="22" r="8" fill="#0d0e11"/><circle cx="50" cy="22" r="3.5"/><path d="M86 18l20-6 2 6-20 6z"/><path d="M64 7l6-7" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"/><circle cx="71" cy="0" r="3"/>
    <path d="M30 14h10M30 18h6" stroke="#0d0e11" stroke-width="1.5"/>`,
};
function silhouette(k, color, w = 120) { return `<svg width="${w}" height="${(w * 50) / 120}" viewBox="0 -3 120 53" fill="currentColor" style="color:${color};overflow:visible">${SILHOUETTE[k]}</svg>`; }

// One shape of pip per faction, so the force count never depends on colour alone.
const FACTION = {
  Bluejackets: { k: 'blue', c: '#8aa4bd', glow: 'rgba(138,164,189,0.55)', pip: 'border-radius:50%' },
  Brood: { k: 'brood', c: '#ff7a3d', glow: 'rgba(255,122,61,0.5)', pip: 'transform:rotate(45deg);border-radius:1px' },
  Strays: { k: 'stray', c: '#bf7cff', glow: 'rgba(191,124,255,0.5)', pip: 'border-radius:2px' },
};
function factionPips(name, color, lostSide) {
  const f = FACTION[name];
  let out = '';
  for (let i = 0; i < 5; i++) {
    const heavy = i >= 3, lost = lostSide && i === 2, sz = heavy ? 10 : 7;
    out += `<b style="display:block;width:${sz}px;height:${sz}px;${f.pip};${lost ? `box-shadow:inset 0 0 0 1.5px ${color};opacity:0.5` : `background:${color}`}"></b>`;
  }
  return `<span class="pips" style="gap:4px">${out}</span>`;
}

const H = {
  start(d) {
    const v = d.voice;
    const card = (name, line, on) => {
      const f = FACTION[name];
      return `<div class="glass" style="flex:1;height:150px;padding:10px 12px;border-radius:20px;display:flex;flex-direction:column;align-items:center;position:relative;${on ? `box-shadow:0 0 0 2px ${f.c}, 0 0 22px ${f.glow}` : 'box-shadow:inset 0 0 0 1px rgba(242,242,236,0.15)'}">
        ${on ? '<div class="sticker" style="position:absolute;right:-6px;top:-12px;transform:rotate(6deg);font-size:17px">you!</div>' : ''}
        <div style="height:56px;display:flex;align-items:flex-end">${silhouette(f.k, f.c, 118)}</div>
        <div class="disp" style="font-size:20px;color:${f.c};margin-top:8px;display:flex;align-items:center;gap:6px;${on ? `text-shadow:0 0 12px ${f.glow}` : ''}">${emblem(f.k, 18, f.c)}${name}</div>
        <div style="font-size:12px;font-weight:600;opacity:0.85;text-align:center;line-height:1.3;margin-top:2px">${line}</div></div>`;
    };
    return `
      <div class="glass pill" style="left:48px;top:16px;width:44px;height:44px;border-radius:14px">${icon('g', 'menu')}</div>
      <div class="disp" style="left:106px;top:12px;font-size:40px;line-height:1;text-shadow:0 3px 14px rgba(0,0,0,0.7)">Team <span style="color:var(--lime);text-shadow:0 0 18px rgba(200,240,60,0.55),0 3px 14px rgba(0,0,0,0.6)">Tanky</span></div>
      <div class="hand" style="left:110px;top:52px;font-size:20px;transform:rotate(-2deg);text-shadow:0 1px 4px #000">${v.tagline}</div>
      <div style="right:48px;top:16px">${G.host(d.hello)}</div>
      <div style="left:48px;right:48px;top:96px;display:flex;gap:12px">
        ${card('Bluejackets', 'People of the island. Steel, brass and grit.', true)}${card('Brood', 'The invaders. Grown, not built.', false)}${card('Strays', 'Left-behind machines. Patched up and proud.', false)}
      </div>
      <div style="left:48px;bottom:21px">${G.seg()}</div>
      <div class="pill go" style="right:48px;bottom:21px;width:280px;height:56px;font-size:22px">${v.play}</div>`;
  },
  match: (d, seat) => G.match(d, seat),
  end: (d) => G.end(d),
  loading: (d) => G.loading(d),
};

const DIR_H = {
  id: 'h', cls: 'g h', key: 'Round 4', title: 'Team Tanky', mockScale: 1, tone: 'cheerful 60 / dystopian 40', t: ['Team', 'Tanky'],
  hello: '“Pick your team, contestant!”',
  seats: {
    fleet: [['Bluejackets', '#8aa4bd', 'rgba(138,164,189,0.55)'], ['Brood', '#ff7a3d', 'rgba(255,122,61,0.5)']],
    mount: [['Strays', '#bf7cff', 'rgba(191,124,255,0.5)'], ['Bluejackets', '#8aa4bd', 'rgba(138,164,189,0.55)']],
  },
  pipsFor: (name, color, side) => factionPips(name, color, side),
  endCols: [['BLUEJACKETS', '#8aa4bd'], ['BROOD', '#ff7a3d']],
  promptsNote: 'Image prompts for the owner (Gemini): <code>art/prompts/team-tanky-key-art.md</code>: a character sheet and a tank line-up per faction, the team photo, the start-screen key art, the app icon and the logo.',
  idea: 'Team Tanky, in the round-3 look: studio black glass and show lime, a soft glow, rounded shapes, worn hand-made lettering, stickers and scribbles. Every player picks one of three factions, and each faction has its own tanks: the people of the island, the alien invaders, and the machines the invasion left behind. The island is the arena; the Host presents the fight.',
  story: 'The invasion came, and then it turned into something stranger: a show. A floating eye nobody admits to building, the Host, fenced off the island, set up its cameras and declared it the arena. Now three teams fight there for the crowd. The Bluejackets are the people of the island in tanks grown from today\'s. The Brood are the invaders, in tanks they grew instead of built. The Strays are the machines the first wave left behind, who woke up, patched themselves together and joined in. Dystopian, because it all started with an invasion; cheerful, because everybody is on television and everybody wants to win. Together, on the poster, they are Team Tanky.',
  leftovers: [
    ['The Podium', 'a black glass monolith on the plateau whose ring of light takes the colour of the team holding it; holding it is the arena\'s rule'],
    ['Broadcast pylons', 'black masts with one lime lens each on the ridges and the coast; they mark the edge of the arena'],
    ['The Host', 'a floating eye the size of a car that presents the fight to all three teams in the same cheerful voice; in the interface it speaks in a bubble'],
    ['Scrap', 'wrecks of the first wave half buried across the island: the Strays come from it, and build their tanks out of it'],
  ],
  bends: [
    '<b>"Serious, but a game; not playful or cartoonish":</b> bent. The characters may be appealing and expressive (the owner: "it is a game, visuals are important"), the voice is a game show, the interface has scribbles and stickers. The tanks and the island stay stylised-realistic: real materials, real weight.',
    '<b>"Interface colours drawn from the island":</b> broken on purpose. Studio black and show lime are the arena\'s colours.',
    '<b>"The two factions":</b> replaced by three playable factions. The fleet tanks become the Bluejackets. The rust mountain tanks stand in for the Brood until the Brood tanks exist. The Strays are new.',
    '<b>"The fort is from the same era as the tanks":</b> the Brood, the Strays, the Podium and the Host come from elsewhere.',
    '<b>Kept:</b> the warm sunlit island, the low sun, no comic flashes, no bouncing, a quiet HUD that frames the battle.',
  ],
  names: [
    ['Team Tanky (the owner\'s choice)', 'The name stays. It now also says what the poster shows: three teams, one cast, all tanks.'],
  ],
  factions: [
    ['Bluejackets', 'the people of the island, in blue naval tanks grown from today\'s; emblem: an anchor'],
    ['Brood', 'the alien invaders, aggressive and spreading, in grown biomech tanks on legs and a loud orange flying saucer; emblem: three eyes'],
    ['Strays', 'the machines the first wave left behind, now a team of their own, in patchwork tanks; emblem: a round shell with one eye'],
  ],
  factionWhy: '"Bluejackets" is old slang for sailors and carries the blue. "Brood" is something that hatches and spreads, which is what an invasion does. "Strays" stays from round 3: a stray belongs to nobody and is cute until it bites, which fits a faction of feral machines that adopted each other. Considered: Harbour Guard (too formal), the Swarm (too common), Scrappers (says what they do, not who they are).',
  fonts: DIR_G.fonts,
  clock: DIR_G.clock,
  palette: [
    ['Glass', '#0d0e11', 'panels, bubbles, the HUD (92 % opaque)', 'the arena\'s studio black'],
    ['On glass', '#f2f2ec', 'text', 'sun-bleached sand'],
    ['Show lime', '#c8f03c', 'the Host, primary button, glow, scribbles; never a team', 'the arena'],
    ['Alert', '#ff5c8a', 'losses and the live dot, always with words', ''],
    ['Bluejackets', '#8aa4bd', 'team colour: bar, pips (round), names, marks', 'the blue tank paint', 0],
    ['Brood', '#ff7a3d', 'team colour: bar, pips (diamonds), names, alien glow', 'the rust tank paint, heated', 1],
    ['Strays', '#bf7cff', 'team colour: bar, pips (squares), names, eye glow', 'new: the glow of the Strays\' eyes'],
  ],
  panel: '#0d0e11', panelAlpha: 0.92, fleet: '#8aa4bd', mount: '#ff7a3d', text: ['#8aa4bd', '#ff7a3d'], word: 'the Podium',
  paletteNote: 'Three team colours that stay apart for normal vision and the three common colour-vision deficiencies: blue, orange and violet. The violet was chosen by measuring candidates (pink, mint, peach, pale yellow, bone white and several violets) for the smallest difference to blue and orange under each simulation; #bf7cff keeps a CIELAB difference of at least 33 to blue and 58 to orange in all four, and stays clear of the lime and the text colour. The pips have one shape per team (round, diamond, square), so a team is never told by colour alone.',
  character: DIR_G.character,
  voice: {
    play: 'Enter the arena', sizes: 'Arena: Large / Small / Tiny', waiting: 'Finding you an opponent… the crowd is restless.', win: 'A winner!', lose: 'Knocked out', draw: 'Nobody wins tonight',
    destroyed: 'Every rival tank is out of the arena.', taken: 'You hold the Podium! The crowd goes wild.', lost: 'The Podium changes hands!', rematch: 'Rematch!', loading: 'Building the arena…',
    openFleet: 'Bluejackets · west bay', openMount: 'Strays · east massif', goal: 'Knock them out, or hold the Podium.', you: 'Bluejackets', enemy: 'Brood',
    youRow: 'your team\'s name, on the left', enemyRow: 'the other team\'s name', tagline: 'The island is the arena.', strays: 'Pick your team, contestant!',
  },
};

function roundFour() {
  const d = DIR_H;
  const team = (name, tanks, crew, moves, extra) => { const f = FACTION[name]; return `<div class="team" style="border-top:4px solid ${f.c}">
      <div class="teamhead">${silhouette(f.k, f.c, 120)}<h4 style="color:${f.c === '#8aa4bd' ? '#4f6a84' : f.c === '#ff7a3d' ? '#b8501f' : '#7d45c4'}">${emblem(f.k, 20)} ${name}</h4></div>
      <p><b>Tanks.</b> ${tanks}</p><p><b>Crew.</b> ${crew}</p><p><b>How they move.</b> ${moves}</p><p><b>Not a tank.</b> ${extra}</p></div>`; };
  const units = d.unitsHtml || `<h3>The three teams</h3><div class="teams">
      ${team('Bluejackets', 'The blue naval tanks of today, a few years on: low, rounded ship steel, rivets and brass, extra welded plates, an antenna with a small dish, a drone rack on the rear deck. <b>Skipper</b> (light, fast), <b>Anchor</b> (heavy, long gun), <b>Lifeboat</b> (repair, crane arm). They read as rounded hulls with round turrets.', 'Ordinary people of the island, every age and kind: padded navy jackets with brass buttons, knitted caps, headsets, rolled sleeves, stickers on helmets. Tired, stubborn, quick to grin. A ship\'s cat rides along.', 'Heavy and steady on proper tracks: they grind, rock back when they fire and leave deep ruts. The most "real" of the three.', '<b>Gull</b>: a small quadcopter scout drone in the same blue paint.')}
      ${team('Brood', 'Grown, not built: ridged carapace shells on segmented legs or muscle-like belts, no rivets, no straight lines, hot orange light in the seams. <b>Grubber</b> (light, low beetle shell, fast), <b>Behemaw</b> (heavy, a swollen shell with a maw cannon that spits glowing blobs), <b>Spitter</b> (artillery, a tall sac that lobs). They read as domed shells with legs and one glowing mouth.', 'Stocky four-armed aliens about 1.6 m tall: smooth deep teal-grey skin with orange glowing freckles, big glossy black eyes with orange irises, a wide grin of small teeth, a head crest that lights up when they get excited. Chitin plates and harness straps. Loud, competitive, sure they will win.', 'Nothing rolls: the tanks scuttle on legs or ripple on muscle belts, low and fast, and they hover over water for a moment. Twitchy, never still.', '<b>Saucer</b>: a small flying saucer, glossy hot orange with a glowing ring underneath, the loudest thing on the island and meant to be; it scouts and blinds. <b>Skitter</b>: a crab-like six-legged scout.')}
      ${team('Strays', 'Patchwork: round bone-white shells from the first wave on mismatched wheels and half-tracks salvaged from all sides, crooked barrels, welded patches, paint and stickers. <b>Junkbug</b> (light, a round shell on three odd wheels), <b>Bigshell</b> (heavy, a huge rolled-up shell on tracks), <b>Hoover</b> (support, a magnet crane that drags wrecks). They read as round bodies on uneven wheels with one violet eye.', 'Round little robots the size of a child: bone-white shells with dark seams, one big violet eye-screen that shows their mood, stubby arms, an antenna; covered in stickers and patches from both other teams. Cheerful, curious, a bit chaotic; they adopted each other.', 'Wobbly: odd wheels at different heights, so every Stray bounces, leans and rattles; when hit they fold into a ball and roll. Clumsy but quick to get back up.', '<b>Puff</b>: a floating scout drone that sleeps with its shell shut.')}
    </div>
    <h3>Three teams that never look alike</h3>
    <p class="small">The owner asked for factions that are clearly different. They differ on every axis at once, so a team reads even in grey, at phone size, or for a colour-blind player:</p>
    <table class="plain"><tr><th></th><th>Bluejackets</th><th>Brood</th><th>Strays</th></tr>
      <tr><td>Shape</td><td>long, low hull, turret, straight barrel</td><td>domed shell, no turret, legs, a mouth</td><td>round ball body, crooked barrel, odd wheels</td></tr>
      <tr><td>Material</td><td>painted steel, rivets, brass</td><td>glossy wet chitin, glowing seams</td><td>white plastic shell, scrap patches, stickers</td></tr>
      <tr><td>Lightness in the art</td><td>mid (cobalt #2f6db5)</td><td>dark (chitin #1d2b2e) with blazing orange light</td><td>light (bone #ece6d6) with violet</td></tr>
      <tr><td>Team colour on screen</td><td>blue #8aa4bd, round pips</td><td>orange #ff7a3d, diamond pips</td><td>violet #bf7cff, square pips</td></tr>
      <tr><td>Movement</td><td>tracks: steady, heavy</td><td>legs and hover: twitchy, fast</td><td>wobble and roll: bouncy, clumsy</td></tr>
      <tr><td>Crew</td><td>people in navy jackets</td><td>four-armed teal aliens</td><td>child-sized robots</td></tr></table>
    <p class="small"><b>Louder colour, measured:</b> a stronger blue on screen was tried (#4da3ff, #5ea8ff, #6f9fe0, #7fa6d6); every one of them falls together with the violet for red-green colour blindness (CIELAB difference 1 to 32), so the screen colours stay as they are. The extra contrast comes from the art instead: dark Brood, mid Bluejackets, light Strays, which survives every colour-vision type. The hot orange saucer (#ff6a1f) stands apart from all three island ground samples by at least 40 in every simulation.</p>
    <p class="small"><b>Today versus later:</b> the game today has two tank sides. The blue tanks are the Bluejackets; the rust tanks stand in for the Brood; the Strays and all new tanks are a future game-design step. The interface already works for any pair of the three teams.</p>
    <h3>Colour-vision check of the three teams</h3>${cvdBlock(['#8aa4bd', '#ff7a3d', '#bf7cff'])}
    <h3>Final files (draft)</h3>
    <div class="files">
      <figure class="dark"><img class="sq" src="./mark.svg" alt="Mark" /><figcaption>mark.svg</figcaption></figure>
      <figure class="dark"><img src="./mark.svg" alt="Mark at 32 px" style="height:32px" /><figcaption>mark.svg at 32 px</figcaption></figure>
      <figure><img class="sq" src="./mark-glyph.svg" alt="Mark glyph" style="height:48px" /><figcaption>mark-glyph.svg</figcaption></figure>
      <figure class="dark"><img class="sq" src="./host.svg" alt="The Host" style="height:64px" /><figcaption>host.svg</figcaption></figure>
      <figure class="dark"><img src="./wordmark-dark.svg" alt="Wordmark on dark" /><figcaption>wordmark-dark.svg</figcaption></figure>
      <figure><img src="./wordmark-light.svg" alt="Wordmark on light" /><figcaption>wordmark-light.svg</figcaption></figure>
    </div>
    <p class="small">The wordmarks are outlined from Rubik Dirt. The full rules, tokens and string table are in <code>art/BRAND.md</code> (draft until the owner confirms).</p>`;
  document.getElementById('round4').innerHTML = direction(d).replace('<div class="facts">', `${units}<div class="facts">`);
}

const BUILD = { a: A, b: B, c: C, d: D, e: E, f: F, g: G, h: H };
const LOAD_GROUND = { a: '#2b2f24', b: '#efe6cf', c: '#121518', d: '#2a2240', e: '#0d0e11', f: '#0b1118', g: '#0d0e11', h: '#0d0e11' };

// ---------------------------------------------------------------- page sections
function compare(id, dirs, s = 0.48) {
  const col = (d) => `<div><h3>${d.key}: ${d.title}</h3>
      ${fit(d, BUILD[d.id].start(d), { s, bg: 'bg-wide' })}
      ${fit(d, BUILD[d.id].match(d, 'fleet'), { s, bg: 'bg-fight' })}
      ${fit(d, BUILD[d.id].end(d), { s, bg: 'bg-after' })}
      <p class="small">${d.idea}</p></div>`;
  const voice = `<h3 style="margin-top:28px">The voice, side by side</h3>
    <table class="plain voice"><tr><th>Today</th>${dirs.map((d) => `<th>${d.key}: ${d.title}</th>`).join('')}</tr>
    ${VOICE_ROWS.map(([k, today]) => `<tr><td>${today}</td>${dirs.map((d) => `<td>${d.voice[k + 'Row'] ?? d.voice[k] ?? '–'}</td>`).join('')}</tr>`).join('')}</table>`;
  document.getElementById(id).innerHTML = dirs.map(col).join('');
  document.getElementById(id).insertAdjacentHTML('afterend', voice);
}

function paletteTable(d) {
  const rows = d.palette.map(([name, hex, role, from]) => `<tr>
      <td><span class="chipsw" style="background:${hex}"></span></td><td><b>${name}</b><br><code>${hex}</code></td><td>${role}${from ? `<br><small>from ${from}</small>` : ''}</td>
      ${hex === d.panel ? '<td>–</td>' : cell(contrast(hex, d.panel))}${cell(contrast(hex, GROUND.light))}${cell(contrast(hex, GROUND.dark))}</tr>`).join('');
  const panelName = d.palette.find((p) => p[1] === d.panel)[0].toLowerCase();
  let note = '';
  if (d.panelAlpha) {
    const worst = over(d.panel, d.panelAlpha, GROUND.light), text = d.palette[1][1];
    note = `<p class="small">The panels are ${Math.round(d.panelAlpha * 100)} % opaque. Over the lightest ground the panel becomes <code>${worst}</code>; text on it then measures ${contrast(text, worst).toFixed(1)} : 1.</p>`;
  }
  const hues = d.palette.filter((p) => p[4] !== undefined).map(([n, a, , , i]) => {
    const g = GAME_SIDE[i], dh = Math.abs(((hue(a) - hue(g) + 540) % 360) - 180);
    return `${n} <code>${a}</code> ${hue(a).toFixed(0)}° against the game's <code>${g}</code> ${hue(g).toFixed(0)}°, a shift of ${dh.toFixed(0)}°`;
  }).join('; ');
  return `<table class="plain pal"><tr><th></th><th>Colour</th><th>Role</th><th>on ${panelName}</th><th>on light ground<br><code>${GROUND.light}</code></th><th>on dark ground<br><code>${GROUND.dark}</code></th></tr>${rows}</table>
    ${note}<p class="small">Contrast ratio (WCAG 2): 4.5 for text, 3 for large text and interface shapes; shown rounded down. The ground columns are for anything drawn straight over the island without a panel. Hue of each side colour: ${hues}. Tint, not hue. ${d.paletteNote}</p>`;
}

function marks(d) {
  const tile = (ground, size) => `<div class="tile" style="background:${TILE[ground]}">${mark(d.id, size)}</div>`;
  const wm = (ground) => `<div class="tile wmtile" style="background:${TILE[ground]}">${wordmark(d.id, WM_INK[d.id][ground === 'light' ? 0 : 1], 56, ground === 'dark')}</div>`;
  return `<div class="identity">
      ${tile('light', 180)}${tile('dark', 180)}
      <div class="smallmarks">${tile('light', 32)}${tile('dark', 32)}<span class="small">32 px, actual size</span></div>
      <div class="wms">${wm('light')}${wm('dark')}</div>
    </div>`;
}

function direction(d) {
  const b = BUILD[d.id];
  const specimen = d.fonts.map(([f]) => f);
  const typeHtml = `<div class="specimen ${d.cls || d.id}">
      <div class="big ${TITLE[d.id][0]}" style="${'cdfgh'.includes(d.id) ? 'font-size:30px' : ''}">${TITLE[d.id][1]}</div>
      <div class="num"><span class="${d.clock.cls}" style="font-size:30px;line-height:1.3">10:00 07:42 01:59</span></div>
      <div style="font-size:16px">${d.voice.waiting}<br>${d.voice.destroyed}</div>
      <p class="small clockcheck" data-dir="${d.id}"></p>
    </div>
    <ul class="small">${d.fonts.map(([f, use, lic]) => `<li><b>${f}</b>: ${use}. ${lic}, self-hosted from <code>art/brand/fonts/</code>.</li>`).join('')}</ul>`;
  return `<section class="dir" id="dir-${d.id}">
    <h2>${d.id === 'h' ? 'Round 4: Team Tanky, three teams' : d.id === 'g' ? 'Round 3, the chosen mix: Arena Island' : `${d.key}: ${d.title}`}</h2>
    <p>${d.idea}${d.tone ? `<span class="tone">${d.tone}</span>` : ''}</p>
    ${d.story ? `<div class="story"><h3>Story</h3><p>${d.story}</p>
      <h3>What the visitors left</h3><ul>${d.leftovers.map(([n, t]) => `<li><b>${n}</b>: ${t}.</li>`).join('')}</ul>
      <p class="small">These live in the story and the interface only; the island and tanks on screen stay as they are. ${d.promptsNote || `Image and model prompts for the owner: <code>art/prompts/alien-leftovers.md</code>, section ${d.key}.`}</p>
      <h3>Which look-and-feel rules it bends</h3><ul class="bends">${d.bends.map((t) => `<li>${t}</li>`).join('')}</ul></div>` : ''}
    <div class="facts">
      <div><h3>Name</h3>${d.names.map(([n, why]) => `<p><b>${n}</b>: ${why}</p>`).join('')}</div>
      <div><h3>Factions</h3>${d.factions.map(([n, w]) => `<p><b>${n}</b>: ${w}.</p>`).join('')}<p class="small">${d.factionWhy}</p></div>
    </div>
    <h3>Mockups (844 x 390, shown at ${Math.round((d.mockScale || 0.74) * 100)} %)</h3>
    <div class="mocks${d.mockScale === 1 ? ' big' : ''}">
      ${fit(d, b.start(d), { s: d.mockScale || 0.74, bg: 'bg-wide', label: d.id === 'h' ? 'Start screen: pick your team, pick the arena, enter' : 'Start screen with the Play card' })}
      ${fit(d, b.match(d, 'fleet'), { s: d.mockScale || 0.74, bg: 'bg-fight', label: d.id === 'h' ? 'Match HUD, Bluejackets against Brood: the Host on the Podium, an edge marker' : d.id === 'g' ? 'Match HUD, Home Team seat: the Host on the Podium, an edge marker, a sleeping Stray (future)' : 'Match HUD, fleet seat: a plateau line and an edge marker' })}
      ${fit(d, b.match(d, 'mount'), { s: d.mockScale || 0.74, bg: 'bg-fight', label: d.id === 'h' ? 'Match HUD, Strays against Bluejackets: yours is violet; the opening banner' : d.id === 'g' ? 'Match HUD, Away Team seat: yours is orange; the opening banner' : 'Match HUD, mountain seat: yours is rust; the opening banner' })}
      ${fit(d, b.end(d), { s: d.mockScale || 0.74, bg: 'bg-after', label: 'End card' })}
      ${fit(d, b.loading(d), { s: d.mockScale || 0.74, ground: LOAD_GROUND[d.id], label: 'Loading screen' })}
    </div>
    <h3>Wordmark and mark (180 px and 32 px, light and dark ground)</h3>
    ${marks(d)}
    <h3>Palette and contrast</h3>
    ${paletteTable(d)}
    <h3>Type</h3>
    ${typeHtml}
    <h3>Interface character</h3>
    <div class="facts">${d.character.map(([k, t]) => `<p><b>${k}.</b> ${t}</p>`).join('')}</div>
    <div class="icons ${d.id}">${['menu', 'full', 'close', 'sound'].map((n) => `<span class="ic ${d.id}">${icon(d.id, n, 26)}</span>`).join('')}<span class="small">menu, fullscreen, close, sound</span></div>
    <h3>Voice</h3>
    <table class="plain"><tr><th>Today</th><th>${d.title}</th></tr>${VOICE_ROWS.map(([k, t]) => `<tr><td>${t}</td><td>${d.voice[k + 'Row'] ?? d.voice[k] ?? '–'}</td></tr>`).join('')}</table>
  </section>`;
}

// ---------------------------------------------------------------- checks after the fonts are in
function fitWordmarks() {
  for (const svg of document.querySelectorAll('svg.wm')) {
    const box = svg.querySelector('text').getBBox(), pad = 2, h = Number(svg.dataset.h);
    svg.setAttribute('viewBox', `${box.x - pad} ${box.y - pad} ${box.width + 2 * pad} ${box.height + 2 * pad}`);
    svg.setAttribute('width', Math.round((h * (box.width + 2 * pad)) / (box.height + 2 * pad)));
  }
}
function checkClocks() { // do the digits of each clock font have one width, so the clock never shifts?
  for (const d of [...DIRS, ...DIRS2, DIR_G, DIR_H]) {
    const host = document.createElement('div');
    host.className = `fit ${d.cls || d.id}`;
    host.style.cssText = 'position:absolute;left:-9999px;top:0';
    host.innerHTML = '0123456789'.split('').map((n) => `<span class="${d.clock.cls}" style="position:static;display:inline-block">${n}</span>`).join('');
    document.body.appendChild(host);
    const w = [...host.children].map((s) => s.getBoundingClientRect().width);
    host.remove();
    const lo = Math.min(...w), hi = Math.max(...w);
    const out = document.querySelector(`.clockcheck[data-dir="${d.id}"]`);
    out.textContent = hi - lo < 0.05
      ? `Clock digits checked in this page: all ten are ${lo.toFixed(1)} px wide at the HUD size, so the clock never shifts.`
      : `Clock digits checked in this page: ${d.clock.font} has proportional digits (${lo.toFixed(1)} to ${hi.toFixed(1)} px at the HUD size), so the clock would shift each second. Task 11 sets each digit in a fixed-width box.`;
  }
}

async function main() {
  roundFour();
  roundThree();
  compare('compare', DIRS2);
  document.getElementById('directions').innerHTML = DIRS2.map(direction).join('');
  compare('compare1', DIRS, 0.48);
  document.getElementById('directions1').innerHTML = DIRS.map(direction).join('');
  const pictures = ['bg-wide', 'bg-fight', 'bg-after'].map((n) => { const i = new Image(); i.src = `./img/${n}.jpg`; return i.decode(); });
  const faces = ['24px "Saira Stencil One"', '500 24px "Barlow Condensed"', '600 24px "Barlow Condensed"', '24px Marcellus', '500 24px "Source Sans 3"', '800 24px Archivo', '600 24px Archivo',
    '700 24px Unbounded', '600 24px Unbounded', '700 24px Nunito', '700 24px "Space Grotesk"', '500 24px "Space Grotesk"', '700 24px "Space Mono"', '800 24px Syne', '24px "Rubik Dirt"', '24px "Caveat Brush"', '800 24px Nunito', '500 24px "IBM Plex Sans"', '600 24px "IBM Plex Sans"'];
  await Promise.all([...faces.map((f) => document.fonts.load(f)), ...pictures]);
  await document.fonts.ready;
  fitWordmarks();
  checkClocks();
  document.documentElement.dataset.state = 'ready';
}
main().catch((e) => { console.error(e); document.documentElement.dataset.state = 'error'; });
