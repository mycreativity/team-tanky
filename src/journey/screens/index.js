// Route -> module of the player journey's screens (#267). Each part adds its line; a module loads when its screen is first opened.
export const SCREENS = {
  hangar: () => import('./hangar/hangar.js'), // provisional: #274
  stage: () => import('../debug/stage_screen.js'), // the hangar alone, for its pictures (#272, debug/states.js)
};
