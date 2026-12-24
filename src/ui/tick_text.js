// A text that changes several times a second (the money, the scores, the clock): written into the text node that is there. A
// new `textContent` replaces the node, and the browser then works out the styles around it again (#356: 9 to 30 times a second).

/** Writes `text` in `el`, an element that holds nothing but text. */
export function tickText(el, text) {
  const node = el.firstChild;
  if (node && node.nodeType === 3 && !node.nextSibling) node.data = text;
  else el.textContent = text;
}
