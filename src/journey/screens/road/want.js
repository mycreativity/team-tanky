// Which stop the road goes to when it shows again (#453): the profile and the rewards set it and go back to the road that is already open below them.
let key = null;
export const want = (k) => { key = k; };
/** The wanted stop, once. */
export const wanted = () => { const k = key; key = null; return k; };
/** Opens the road at stop `k`, or goes back to it when it is right under the screen on top. */
export function toRoad(router, k = null) {
  if (router.stack.at(-2) === 'road') { want(k); router.back(); return Promise.resolve(true); }
  return router.open('road', k ? { key: k } : {});
}
