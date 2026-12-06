// ?admin (polish task 22): a desktop page in place of the game to tweak every number of RULES
// and start an offline test match against the bot with them. The form is built by walking the
// RULES defaults, so a new number appears by itself. The changes live in localStorage as a diff
// (overrides.js); only the offline match (?sandbox) applies them, never online play or the server.
import { RULES } from '../sim/rules.js';
import { LEVELS, DEFAULT_LEVEL } from '../net/levels.js';
import { snapshot, numberPaths, applyDiff, diffOf, loadDiff, saveDiff, validValue } from './overrides.js';

const GROUPS = { light: 'Light tank', heavy: 'Heavy tank', salvage: 'Salvage tank', hq: 'Base' };
const BY_KEY = {
  income: 'Money and buying', startMoney: 'Money and buying', cost: 'Money and buying', unitCap: 'Money and buying',
  buildTime: 'Build queue', buildQueueMax: 'Build queue', doorTime: 'Build queue', exitSpeed: 'Build queue',
  movingDodge: 'Dodge and cover', dodgeSpeed: 'Dodge and cover', treeCover: 'Dodge and cover', heightBonusPerMetre: 'Dodge and cover', heightBonusMax: 'Dodge and cover',
  damageSlow: 'Damage', damageReload: 'Damage', damageSmoke: 'Damage',
  uphillMin: 'Slopes', reloadJitter: 'Match',
  soot: 'Wear', matchTime: 'Match', duelStart: 'Match', abandonTime: 'Match',
};
const groupOf = (key) => GROUPS[key] ?? BY_KEY[key] ?? 'Other';

export function openAdminPage({ storage }) {
  const defaults = snapshot(RULES);
  const rules = snapshot(RULES);
  applyDiff(rules, defaults, loadDiff(storage));

  document.title = 'team-tanky admin';
  document.documentElement.style.cssText = 'overflow:auto;height:auto';
  document.body.style.cssText = 'overflow:auto;height:auto;position:static;background:#f3efe6;color:#222;font:14px system-ui,sans-serif;touch-action:auto';
  document.getElementById('view')?.remove();
  const root = document.body.appendChild(document.createElement('main'));
  root.style.cssText = 'max-width:980px;margin:0 auto;padding:20px 24px 60px';
  root.innerHTML = `<style>
    .adm h1{margin:0 0 4px;font-size:22px} .adm p{margin:4px 0 14px;color:#555}
    .adm .bar{position:sticky;top:0;background:#f3efe6;padding:10px 0;display:flex;gap:10px;align-items:center;flex-wrap:wrap;border-bottom:1px solid #d6cfbf;z-index:1}
    .adm button,.adm select{font:inherit;padding:6px 12px;border:1px solid #888;border-radius:4px;background:#fff;cursor:pointer}
    .adm button.go{background:#2d6a4f;color:#fff;border-color:#2d6a4f}
    .adm .groups{display:grid;grid-template-columns:repeat(auto-fill,minmax(290px,1fr));gap:14px;margin-top:14px}
    .adm fieldset{border:1px solid #d6cfbf;border-radius:6px;background:#fbf9f4;padding:8px 12px 12px}
    .adm legend{font-weight:600;padding:0 6px}
    .adm label{display:grid;grid-template-columns:1fr 84px 70px;gap:6px;align-items:center;margin:4px 0}
    .adm input{width:100%;box-sizing:border-box;padding:3px 5px;font:inherit;border:1px solid #aaa;border-radius:3px}
    .adm input.changed{background:#fff1b8;border-color:#c79a00} .adm input.bad{background:#ffd6d6;border-color:#c00}
    .adm .def{color:#777;font-size:12px}
  </style><div class="adm"><h1>Balance values</h1>
  <p>Changes are kept in this browser and used only by the test match on this page (not online play, not the server).</p>
  <div class="bar"><select id="lvl"></select><button class="go" id="go">Test starten</button><button id="reset">Standaard terug</button><button id="copy">Kopieer</button><span id="note"></span></div>
  <div class="groups" id="groups"></div></div>`;

  const $ = (id) => root.querySelector(`#${id}`);
  const note = (t) => { $('note').textContent = t; };
  const sel = $('lvl');
  for (const l of LEVELS) sel.add(new Option(`${l.label} (${l.name})`, l.name));
  sel.value = DEFAULT_LEVEL;

  const fields = []; // {input, path, def}
  const groups = new Map();
  for (const [path, def] of numberPaths(defaults)) {
    const name = groupOf(path[0]);
    if (!groups.has(name)) {
      const fs = $('groups').appendChild(document.createElement('fieldset'));
      fs.innerHTML = `<legend>${name}</legend>`;
      groups.set(name, fs);
    }
    const label = groups.get(name).appendChild(document.createElement('label'));
    const input = document.createElement('input');
    input.type = 'text'; input.inputMode = 'decimal'; input.dataset.path = path.join('.');
    const text = document.createElement('span'); text.textContent = path.join(' ');
    const dflt = document.createElement('span'); dflt.className = 'def'; dflt.textContent = `default ${def}`;
    label.append(text, input, dflt);
    fields.push({ input, path, def });
  }
  const get = (path, o) => path.reduce((a, k) => a[k], o);
  const paint = () => { for (const f of fields) f.input.classList.toggle('changed', get(f.path, rules) !== f.def); };
  const show = () => { for (const f of fields) { f.input.value = String(get(f.path, rules)); f.input.classList.remove('bad'); } paint(); };
  show();

  for (const f of fields) {
    f.input.addEventListener('input', () => {
      const t = f.input.value.trim();
      const v = t === '' ? NaN : Number(t);
      const ok = validValue(v, f.def);
      f.input.classList.toggle('bad', !ok);
      if (!ok) { note(`${f.path.join(' ')}: needs a number${f.def > 0 ? ' that is not negative' : ''}`); return; }
      note('');
      let o = rules;
      for (const k of f.path.slice(0, -1)) o = o[k];
      o[f.path[f.path.length - 1]] = v;
      saveDiff(storage, diffOf(rules, defaults));
      paint();
    });
  }

  $('reset').onclick = () => { saveDiff(storage, {}); Object.assign(rules, snapshot(defaults)); show(); note('Defaults restored'); };
  $('copy').onclick = async () => {
    try { await navigator.clipboard.writeText(JSON.stringify(diffOf(rules, defaults), null, 2)); note('Copied'); } catch { note('Copy refused by the browser'); }
  };
  $('go').onclick = () => {
    if (root.querySelector('input.bad')) { note('Fix the red fields first'); return; }
    location.href = `${location.pathname}?sandbox&vsbot&level=${sel.value}`;
  };
}
