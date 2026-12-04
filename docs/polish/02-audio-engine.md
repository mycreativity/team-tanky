# 02 Audio engine

**Model:** Opus 5.5. New architecture with browser quirks on two phone platforms and a pure, tested core.

**Story:** As a player, I want to hear the battle where it happens on my screen, so that the island feels alive and I notice fighting I am not looking at.

**Read first:** `docs/polish/README.md`, `src/net/online_view.js` (events are handed out when their snapshot is drawn, stale effects are dropped, and `combat.onEvents(f.events)` is called near line 267), `src/main.js` (the sandbox's `combat.onEvents(play.events)` near line 683), `src/net/online_game.js`, `src/sim/combat.js` (the event list near line 95), `src/render/camera_rig.js` (the focus point and the view width), `src/render/combat_fx.js` as an example of a pure, tested core under a view.

## Today

There is no audio code in the repository.

## Scope

This task builds the engine and proves it with one placeholder sound. Task 03 brings the real sounds.

1. **Pure core** `src/audio/mix.js`, with no Web Audio and with Node tests:
   - **Placement.** From an event's position, the camera's focus point and the view width: a gain and a stereo pan. The camera does not rotate, so pan follows the screen's x. A sound in view plays at full level; outside the view it falls off with distance but stays audible to several view widths, so a fight elsewhere is heard as distant.
   - **Zoom.** Zoomed far out, single sounds are quieter and duller than close up.
   - **Voice budget.** At most a fixed number of sounds at once (start with 16 on phones and 24 elsewhere). When the budget is full, the quietest or oldest voice gives way. The same sound is not started twice within a few tens of milliseconds, so a volley does not stack into one loud click.
   - **Variation.** A deterministic choice among the variants of a sound and a small pitch and level spread, from a seed, so tests can check it.
2. **Web Audio layer** `src/audio/engine.js`:
   - one `AudioContext`, made on the first tap on [Play] or [Rematch], because phones refuse audio before a tap;
   - buses for effects, ambience, interface and music, each with its own gain, under a master gain with a limiter, so many blasts at once do not clip;
   - the master follows the `sound` setting and the ambience bus the `ambience` setting, live;
   - the context is suspended when the page is hidden and resumed when it returns, and nothing queued while hidden plays on return;
   - sounds are loaded from a manifest `assets/audio/manifest.json` (name, files, bus, base gain, variants, loop), decoded once, in the background after the level is on screen. A sound that is not loaded yet is skipped without an error.
3. **API for the page:** `audio.play(name, {x, z})` for a sound in the world, `audio.play(name)` for an interface sound, `audio.loop(name)` returning a handle with `setGain` and `stop`, and `audio.setListener(focusX, focusZ, viewWidth)` called when the camera moves.
4. **Wiring.** The online game (`online_view.js`) and the sandbox (`main.js`) hand the same event lists to `audio.onEvents(events)` that they hand to the combat view. This task maps only `shot` to one placeholder sound to prove the path end to end.
5. **Debug.** With `?debug`, `tanky.audio` exposes the number of playing voices and a function to play any sound by name.

## Constraints

- Sounds never drive the frame loop: playing a sound must not request a canvas frame.
- No allocation per frame; per sound, only what Web Audio needs.
- File format: one that Safari on iOS and Chrome on Android both decode (AAC in `.m4a`, or MP3). Loops must be seamless: check the format's padding and crossfade in the engine if needed.
- All audio together stays under 3 MB, because the first load is already slow.
- An iPhone with its silent switch on plays no Web Audio. That is the platform's behaviour; note it in the README.

## Acceptance criteria

- [ ] Node tests cover placement (in view, far off, left and right), the zoom fall-off, the voice budget, the repeat guard and the variation.
- [ ] After tapping [Play], a tank's shot is heard on an iPhone and an Android phone, panned by where it is on screen and quieter when the camera is elsewhere.
- [ ] Before any tap there is no audio error in the console.
- [ ] Locking the phone and unlocking it does not replay missed sounds, and sound works again afterwards.
- [ ] The Sound slider at zero is silent; changes take effect at once.
- [ ] A full battle (all ten tanks of a duel firing) does not clip and does not lower the frame rate measurably. Record the measurement in `docs/cost-log.md`.

**Depends on:** 01 (the settings store).
