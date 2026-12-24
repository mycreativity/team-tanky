// The pictures of a long list of looks (#472): all of them decoded together took some 37 MB (6 MB since the insignia have small ones, #486). Only the tiles in sight and AHEAD rows to each side
// have theirs; what goes out of that gives it back, and comes again from the browser's cache.
export const PER_ROW = 5, ROW = 54, AHEAD = 3; // first_look.css .look-grid: 48 px and a gap of 6

/** The first tile, and the one after the last, of `n` that have their picture when the list stands at `top` and shows `height` px (0: not on the page yet). */
export function nearTiles(top, height, n) {
  const first = Math.floor(Math.max(0, top) / ROW) - AHEAD, last = Math.ceil((Math.max(0, top) + (height || 5 * ROW)) / ROW) + AHEAD;
  return [Math.min(n, Math.max(0, first * PER_ROW)), Math.min(n, last * PER_ROW)];
}

/** For `grid` of lookTiles made with `later`: call the function that comes back after the tiles or the size changed; scrolling is followed. */
export function nearPictures(grid) {
  const show = () => {
    const [from, to] = nearTiles(grid.scrollTop || 0, grid.clientHeight, grid.children.length);
    [...grid.children].forEach((tile, i) => {
      const img = tile.querySelector('img'), on = i >= from && i < to;
      if (on === (img.getAttribute('src') != null)) return;
      if (on) img.setAttribute('src', img.getAttribute('data-src')); else img.removeAttribute('src');
    });
  };
  grid.addEventListener('scroll', show, { passive: true });
  return show;
}
