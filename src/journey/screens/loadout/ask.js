// The unit page asks the loadout for a place (#277, J04m): 'Put in loadout' with a full rack goes back to the loadout, whose six places
// then pulse. The loadout screen stays open under the unit page, so the kind is handed over here and taken when it shows again.
let asked = null;
/** The unit page: this kind wants a place. */
export const askPlace = (kind) => { asked = kind; };
/** The loadout, when it shows again: the kind that wants a place, once; null when none. */
export const takePlace = () => { const k = asked; asked = null; return k; };
