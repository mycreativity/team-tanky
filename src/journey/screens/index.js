// Route -> module of the player journey's screens (#267). Each part adds its line; a module loads when its screen is first opened.
const stand = (route) => () => import('./placeholder/placeholder.js').then((m) => ({ default: m.placeholderScreen(route) }));

export const SCREENS = {
  hangar: () => import('./hangar/hangar.js'), // #274
  howto: () => import('./howto/howto.js'), // today's card, #274
  settings: () => import('./settings/settings.js'), // #274
  start: () => import('./start/start.js'), // #273: J01
  name: () => import('./name/name.js'), // #273: J02a, J02c
  first_look: () => import('./first_look/first_look.js'), // #273: J02b
  loadout: stand('loadout'), // a stand-in until #276
  look: stand('look'), // a stand-in until #275
  profile: stand('profile'), // a stand-in until #278
};
