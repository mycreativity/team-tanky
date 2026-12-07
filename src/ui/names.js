// The names players read for the units and the base defence: the one place they live. The code keeps
// the kinds ('light', 'heavy', 'salvage', RULES.hq.defence); only what is shown on screen (buttons,
// hints, How to play, the end card, the ?admin page) comes from here.
export const UNIT_NAMES = { light: 'Jackal', heavy: 'Bison', salvage: 'Mule', buggy: 'Hare' };
export const DEFENCE_NAME = 'Hornet';

/** The on-screen name of a unit kind; an unknown kind comes back as it is. */
export const unitName = (kind) => UNIT_NAMES[kind] ?? kind;
