// The one table of unit kinds (pure data, no DOM). Adding a kind: add a row here, then make tests/kinds.test.js green.
// class: 'vehicle' (crushes infantry, triggers mines, uses repair doors) | 'infantry' (story 02)
// gun:   'cannon' | 'mg' | 'rockets' | null (salvage)
// buyAt: 'hq' | 'workshop' (story 06): which building queues, builds and repairs it
// needLevel: Workshop level that unlocks a kind bought there (1 or 2, story 06); 1 for 'hq' kinds (nothing needed)
// code:  track stamp code (1..15), never reused
// engine / shot: which engine loop pair / shot sound the kind uses (salvage has no loop: see soundscape.js)
// manual: true = the Scorpion: no gun in combat.js's sense; deployed it fires by itself or at a tapped target (artillery.js, issue #160)
// max: at most this many per side, alive or queued (match.js orderBuy refuses 'max'); none: only RULES.unitCap
// fells: true = it knocks over fellable pines on its route and its missed shells fell them (issue #33, src/sim/trees.js); only the Bison
// indirect: true = it fires in a high arc at a target it sees, not at one nearer than RULES minRange (the Beetle, issue #139)
// model: false = no art yet (tests/kinds.test.js skips the model files)
export const KINDS = {
  light:   { class: 'vehicle', gun: 'cannon', buyAt: 'hq', needLevel: 1, code: 1, engine: 'light', shot: 'light' },
  heavy:   { class: 'vehicle', gun: 'cannon', buyAt: 'workshop', needLevel: 1, code: 2, engine: 'heavy', shot: 'heavy', fells: true },
  salvage: { class: 'vehicle', gun: null,     buyAt: 'hq', needLevel: 1, code: 3, engine: 'salvage', shot: null },
  buggy:   { class: 'vehicle', gun: 'mg', buyAt: 'hq', needLevel: 1, code: 4, engine: 'light', shot: 'mg' },
  // The Scorpion (story 01, src/sim/artillery.js): rocket artillery. `manual`: combat.js's aiming skips it and it takes no attack
  // order (hasGun is false for it); deployed, it fires by itself (autoAim) or at the unit, building or ground point the player taps (issue #160).
  // The Beetle (issue #139): a mortar truck. `indirect`: it lobs shells over cover at a target it sees, never inside RULES.mortar.minRange (src/sim/combat.js).
  mortar:  { class: 'vehicle', gun: 'mortar', buyAt: 'hq', needLevel: 1, code: 6, engine: 'light', shot: 'mortar', indirect: true },
  // The Lynx (issue #150): a cheap tracked light tank from the HQ, the mini Bison. It does not fell pines.
  lynx:    { class: 'vehicle', gun: 'cannon', buyAt: 'hq', needLevel: 1, code: 7, engine: 'heavy', shot: 'light' },
  artillery: { class: 'vehicle', gun: 'rockets', buyAt: 'workshop', needLevel: 2, code: 5, engine: 'heavy', shot: 'rocket', manual: true, max: 1 }, // owner, 9 December 2026: one per side
};
// The shot sound of the structure kinds that fire (story 05): the gun turret the heavy shot a little higher (`rate`), the rocket turret its own `shot_rocket`.
export const STRUCTURE_SHOTS = { gunTurret: { shot: 'heavy', rate: 1.1 }, rocketTurret: { shot: 'rocket', rate: 1 } };
/** The shot sound of a unit or structure kind ('light', 'heavy', 'mg'), undefined when it has none. */
export const shotOf = (kind) => KINDS[kind]?.shot ?? STRUCTURE_SHOTS[kind]?.shot;
export const UNIT_KINDS = Object.keys(KINDS); // the buy-button order and the admin group order
export const isKind = (kind) => typeof kind === 'string' && Object.hasOwn(KINDS, kind);
export const isVehicle = (kind) => KINDS[kind]?.class === 'vehicle';
export const isInfantry = (kind) => KINDS[kind]?.class === 'infantry';
/** True for the Scorpion (story 01): it fires by its own rules (artillery.js: auto-fire or a tapped target, issue #160), not combat.js's. */
export const isManual = (kind) => KINDS[kind]?.manual === true;
/** True for a kind that fires in a high arc and has a minimum range (the Beetle, issue #139). */
export const isIndirect = (kind) => KINDS[kind]?.indirect === true;
