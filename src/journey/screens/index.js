// Route -> module of the player journey's screens (#267). Each part adds its line; a module loads when its screen is first opened.
const stand = (route) => () => import('./placeholder/placeholder.js').then((m) => ({ default: m.placeholderScreen(route) }));

export const SCREENS = {
  stage: () => import('../debug/stage_screen.js'), // the hangar alone, for its pictures (#272, debug/states.js)
  hangar: () => import('./hangar/hangar.js'), // #274
  howto: () => import('./howto/howto.js'), // today's card, #274
  settings: () => import('./settings/settings.js'), // #274
  start: () => import('./start/start.js'), // #273: J01
  name: () => import('./name/name.js'), // #273: J02a, J02c
  first_look: () => import('./first_look/first_look.js'), // #273: J02b
  loadout: () => import('./loadout/loadout.js'), // #276: J04a to d, m, n
  unit: stand('unit'), // a stand-in until #277 (the detail page, J04e to l)
  look: stand('look'), // a stand-in until #275
  profile: () => import('./profile/profile.js'), // #278: J05d
  search: () => import('./search/search.js'), // #279: J06
  versus: () => import('./versus/versus.js'), // #279: J07
  running: () => import('./running/running.js'), // #279: J03f
};
