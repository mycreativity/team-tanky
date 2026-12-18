// Every unit's field advice together (#277, J04j): not a screen of the game, the design's sheet of all texts, made from data/advice.js with
// the numbers filled from RULES. Opened by the made-up state J04j only.
import { h, panel, levelBars } from '../ui/index.js';
import { unitTable } from '../screens/loadout/model.js';
import { view } from '../screens/unit/model.js';

export default {
  route: 'unit_texts', kind: 'screen', css: new URL('../screens/unit/unit.css', import.meta.url).href, stage: { frame: 'dim', quiet: true },
  create({ store, params = {} }) {
    const table = unitTable(params.units ?? []);
    const card = (u) => {
      const v = view(store.get(), { kind: u.kind, tab: 'field' }, table);
      if (v.empty) return null;
      return panel({ tone: 'glass', class: 'ut-card' },
        h('header', { class: 'un-head' }, h('h2', { class: 'un-name' }, v.name), v.draft && h('span', { class: 'un-draft' }, 'Draft')),
        h('p', { class: 'un-kind' }, levelBars(v.bars), h('span', {}, `${v.level} \u00b7 ${v.role}`)),
        ...v.field.map((f) => h('section', { class: `un-field un-field-${f.id}` }, h('h2', {}, f.title), h('p', {}, f.text))));
    };
    const el = h('section', { class: 'unit-texts', 'aria-label': 'Field advice of every unit' }, h('h1', { class: 'ut-title' }, 'In the field \u00b7 the text of every unit'), h('div', { class: 'ut-grid' }, ...table.map(card)));
    return { el, refresh() {} };
  },
};
