// A text that changes several times a second (the money, the scores, the clock): written into the text node that is there. A new
// `textContent` replaces the node, which costs the browser more work on the styles around it: in the busy fight of #356 (CPU
// slowed 4 times) about 105 ms of it a second, and 38 this way.

/** Writes `text` in `el`, an element that holds nothing but text. */
export function tickText(el, text) {
  const node = el.firstChild;
  if (node && node.nodeType === 3 && !node.nextSibling) node.data = text;
  else el.textContent = text;
}
