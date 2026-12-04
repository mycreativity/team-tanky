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
  const style = { a: 'stroke-width="3" stroke-linecap="butt" stroke-linejoin="miter"', b: 'stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"', c: 'stroke-width="2" stroke-linecap="round" stroke-linejoin="round"' }[dir];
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
function wordmark(dir, ink, height = 56) { return `<svg class="wm" data-h="${height}" height="${height}" width="400" viewBox="0 -60 400 80">${WORDMARK[dir](ink)}</svg>`; }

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
  ['you', 'You'], ['enemy', 'Enemy'], ['tagline', 'Tagline (new)'],
];

// ---------------------------------------------------------------- mockup helpers
function fit(d, inner, { s = 1, bg = null, ground = null, label = '' } = {}) {
  const back = bg ? `background-image:url(./img/${bg}.jpg)` : `background:${ground}`;
  return `<figure><div class="fit ${d.id}" style="--s:${s}"><div class="screen" style="${back}">${inner}</div></div>${label ? `<figcaption>${label}</figcaption>` : ''}</figure>`;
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

const BUILD = { a: A, b: B, c: C };
const LOAD_GROUND = { a: '#2b2f24', b: '#efe6cf', c: '#121518' };

// ---------------------------------------------------------------- page sections
function compare() {
  const col = (d) => `<div><h3>${d.key}: ${d.title}</h3>
      ${fit(d, BUILD[d.id].start(d), { s: 0.48, bg: 'bg-wide' })}
      ${fit(d, BUILD[d.id].match(d, 'fleet'), { s: 0.48, bg: 'bg-fight' })}
      ${fit(d, BUILD[d.id].end(d), { s: 0.48, bg: 'bg-after' })}
      <p class="small">${d.idea}</p></div>`;
  const voice = `<h3 style="margin-top:28px">The voice, side by side</h3>
    <table class="plain voice"><tr><th>Today</th>${DIRS.map((d) => `<th>${d.key}: ${d.title}</th>`).join('')}</tr>
    ${VOICE_ROWS.map(([k, today]) => `<tr><td>${today}</td>${DIRS.map((d) => `<td>${d.voice[k + 'Row'] ?? d.voice[k]}</td>`).join('')}</tr>`).join('')}</table>`;
  document.getElementById('compare').innerHTML = DIRS.map(col).join('');
  document.getElementById('compare').insertAdjacentHTML('afterend', voice);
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
  const wm = (ground) => `<div class="tile wmtile" style="background:${TILE[ground]}">${wordmark(d.id, ground === 'light' ? (d.id === 'a' ? '#2b2f24' : d.id === 'b' ? '#2a2620' : '#171b1e') : (d.id === 'b' ? '#efe6cf' : d.id === 'a' ? '#ece4cf' : '#f3f1ea'))}</div>`;
  return `<div class="identity">
      ${tile('light', 180)}${tile('dark', 180)}
      <div class="smallmarks">${tile('light', 32)}${tile('dark', 32)}<span class="small">32 px, actual size</span></div>
      <div class="wms">${wm('light')}${wm('dark')}</div>
    </div>`;
}

function direction(d) {
  const b = BUILD[d.id];
  const specimen = d.fonts.map(([f]) => f);
  const typeHtml = `<div class="specimen ${d.id}">
      <div class="big ${d.id === 'a' ? 'stencil' : d.id === 'b' ? 'serif' : 'wide'}" style="${d.id === 'c' ? 'font-size:30px' : ''}">${d.id === 'b' ? 'Tide &amp; Tor' : d.id === 'a' ? 'TEAM TANKY' : 'TABLELAND'}</div>
      <div class="num ${d.clock.cls.replace('clock', '')}">10:00 07:42 01:59</div>
      <div style="font-size:16px">${d.voice.waiting}<br>${d.voice.destroyed}</div>
      <p class="small clockcheck" data-dir="${d.id}"></p>
    </div>
    <ul class="small">${d.fonts.map(([f, use, lic]) => `<li><b>${f}</b>: ${use}. ${lic}, self-hosted from <code>art/brand/fonts/</code>.</li>`).join('')}</ul>`;
  return `<section class="dir" id="dir-${d.id}">
    <h2>${d.key}: ${d.title}</h2>
    <p>${d.idea}</p>
    <div class="facts">
      <div><h3>Name</h3>${d.names.map(([n, why]) => `<p><b>${n}</b>: ${why}</p>`).join('')}</div>
      <div><h3>Factions</h3>${d.factions.map(([n, w]) => `<p><b>${n}</b>: ${w}.</p>`).join('')}<p class="small">${d.factionWhy}</p></div>
    </div>
    <h3>Mockups (844 x 390, shown at 74 %)</h3>
    <div class="mocks">
      ${fit(d, b.start(d), { s: 0.74, bg: 'bg-wide', label: 'Start screen with the Play card' })}
      ${fit(d, b.match(d, 'fleet'), { s: 0.74, bg: 'bg-fight', label: 'Match HUD, fleet seat: a plateau line and an edge marker' })}
      ${fit(d, b.match(d, 'mount'), { s: 0.74, bg: 'bg-fight', label: 'Match HUD, mountain seat: yours is rust; the opening banner' })}
      ${fit(d, b.end(d), { s: 0.74, bg: 'bg-after', label: 'End card' })}
      ${fit(d, b.loading(d), { s: 0.74, ground: LOAD_GROUND[d.id], label: 'Loading screen' })}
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
    <table class="plain"><tr><th>Today</th><th>${d.title}</th></tr>${VOICE_ROWS.map(([k, t]) => `<tr><td>${t}</td><td>${d.voice[k + 'Row'] ?? d.voice[k]}</td></tr>`).join('')}</table>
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
  for (const d of DIRS) {
    const host = document.createElement('div');
    host.className = `fit ${d.id}`;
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
  compare();
  document.getElementById('directions').innerHTML = DIRS.map(direction).join('');
  const pictures = ['bg-wide', 'bg-fight', 'bg-after'].map((n) => { const i = new Image(); i.src = `./img/${n}.jpg`; return i.decode(); });
  const faces = ['24px "Saira Stencil One"', '500 24px "Barlow Condensed"', '600 24px "Barlow Condensed"', '24px Marcellus', '500 24px "Source Sans 3"', '800 24px Archivo', '600 24px Archivo'];
  await Promise.all([...faces.map((f) => document.fonts.load(f)), ...pictures]);
  await document.fonts.ready;
  fitWordmarks();
  checkClocks();
  document.documentElement.dataset.state = 'ready';
}
main().catch((e) => { console.error(e); document.documentElement.dataset.state = 'error'; });
