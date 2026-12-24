// Route -> module of the player journey's screens (#267). Each part adds its line; a module loads when its screen is first opened.

export const SCREENS = {
  stage: () => import('../debug/stage_screen.js'),
  unit_texts: () => import('../debug/unit_texts.js'), // every unit's words together (#277, J04j), debug only // the hangar alone, for its pictures (#272, debug/states.js)
  hangar: () => import('./hangar/hangar.js'), // #274
  howto: () => import('./howto/howto.js'), // today's card, #274
  settings: () => import('./settings/settings.js'), // #274
  start: () => import('./start/start.js'), // #273: J01
  name: () => import('./name/name.js'), // #273: J02a, J02c
  first_look: () => import('./first_look/first_look.js'), // #273: J02b
  loadout: () => import('./loadout/loadout.js'), // #276: J04a to d, m, n
  unit: () => import('./unit/unit.js'), // #277: J04e to i, S3
  look: () => import('./look/look.js'), // #275: J05a to c
  camo_buy: () => import('./look/buy.js'), // #472: J05s, the question before buying
  profile: () => import('./profile/profile.js'), // #278: J05d
  road: () => import('./road/road.js'), // #453: J05h to J05k, J05m
  road_stop: () => import('./road/stop.js'), // #453: J05l, J05p, J05q
  road_news: () => import('./road/news.js'), // #453: J10f
  road_refund: () => import('./road/refund.js'), // #487: J10i
  result: () => import('./result/result.js'), // #281: J09a to c
  rewards: () => import('./rewards/rewards.js'), // #281: J10a to d
  search: () => import('./search/search.js'), // #279: J06
  versus: () => import('./versus/versus.js'), // #279: J07
  friends: () => import('./friends/friends.js'), // #399: J11a, J11b
  challenge: () => import('./friends/challenge.js'), // #399: J11c
  friend_ask: () => import('./friends/ask.js'), // #399: J11f
  running: () => import('./running/running.js'), // #279: J03f
};
