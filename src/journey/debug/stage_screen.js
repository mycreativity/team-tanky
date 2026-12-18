// The hangar alone, without buttons (#272): the made-up states *-stage of debug/states.js photograph the stage with it.
import { h } from '../ui/dom.js';

export default {
  route: 'stage', kind: 'screen', stage: { frame: 'hub', quiet: false },
  create() { return { el: h('section', { class: 'stage-only', 'aria-label': 'Hangar' }), refresh() {} }; },
};
