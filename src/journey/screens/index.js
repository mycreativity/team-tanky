// Route -> module of the player journey's screens (#267). Each part adds its line; a module loads when its screen is first opened.
export const SCREENS = {
  hangar: () => import('./hangar/hangar.js'), // provisional: #274
};
