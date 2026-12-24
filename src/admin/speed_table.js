// What a speed record says of its phone (#384), for the Speed page of the control room.

// Screen in points and pixel ratio -> the iPhones with exactly that screen.
const IPHONES = {
  '375x667@2': 'iPhone 8 or SE (2nd or 3rd)', '375x812@3': 'iPhone X, XS, 11 Pro, 12 mini or 13 mini', '414x896@2': 'iPhone XR or 11',
  '414x896@3': 'iPhone XS Max or 11 Pro Max', '390x844@3': 'iPhone 12, 13, 14 or 16e', '428x926@3': 'iPhone 12 or 13 Pro Max, or 14 Plus',
  '393x852@3': 'iPhone 14 Pro, 15 or 16', '430x932@3': 'iPhone 14 Pro Max, 15 Plus, 15 Pro Max or 16 Plus', '402x874@3': 'iPhone 16 Pro, 17 or 17 Pro',
  '440x956@3': 'iPhone 16 Pro Max or 17 Pro Max', '420x912@3': 'iPhone Air',
};

/** What the record says of the device: the model, or for an iPhone the likely ones by its screen. */
export function deviceName(d = {}) {
  const system = `${d.system ?? '?'} ${d.version ?? ''}`.trim();
  let model = d.model;
  if (model === 'iPhone' && d.screenW && d.screenH) {
    const likely = IPHONES[`${Math.min(d.screenW, d.screenH)}x${Math.max(d.screenW, d.screenH)}@${d.dpr}`];
    if (likely) model = `likely ${likely}`;
  }
  return `${model ? `${model}, ` : ''}${system}, ${d.browser ?? '?'}`;
}
