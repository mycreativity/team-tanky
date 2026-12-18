// The made-up screens' stage (#272, debug/states.js): which units the live hangar shows normally is #274's (screens/hangar/model.js).

// a picture's unit in its finest model: wait (at most 3 s) for a lod0 that is on its way
async function finest(stage) {
  for (let t = 0; t < 60 && stage.debug?.current && stage.debug.current.lod !== 0; t++) await new Promise((r) => setTimeout(r, 50));
}

/**
 * A made-up state's stage (debug/states.js `stage`): {show, by, frame, from, parked, look: {sticker, camo}, at}. Without `show` the screen
 * shows its own unit. `at`: the clock of the drive-in or the lift stands still that many ms after it started. Resolves when the unit is there.
 */
export async function applyMadeStage(stage, s) {
  if (s.frame) stage.frame(s.frame, { now: true });
  if (s.look) stage.setLook(s.look);
  if (s.parked) await stage.setParked(s.parked);
  if (s.from) { await stage.show(s.from, { by: 'stand' }); await finest(stage); }
  const shown = s.show ? stage.show(s.show, { by: s.by ?? 'stand' }) : Promise.resolve('screen'); // without `show` the screen shows its unit
  if (s.at !== undefined) { await new Promise((r) => setTimeout(r, 30)); stage.hold?.(s.at); await new Promise((r) => setTimeout(r, 400)); return 'held'; }
  const how = await shown;
  if (s.angle !== undefined) stage.setAngle(s.angle);
  return how;
}
