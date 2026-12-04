# 07 Battle awareness

**Model:** Opus 5.5. Screen-space geometry, per-frame cost on phones and judgement about how much to show.

**Story:** As a player, I want to know what is happening outside my view, so that I do not lose tanks to a fight I never saw.

**Read first:** `docs/polish/README.md`, `docs/superpowers/specs/2026-12-03-gameplay-demo-design.md` (the anti-goal on readability), `src/ui/health_bars.js` (the pattern for DOM marks that follow world positions with no per-frame allocation), `src/ui/match_hud.js`, `src/render/camera_rig.js`, `src/net/online_view.js` (the frame's units and events).

## Today

- On a phone the view is at most 350 m wide and the large island is about three times that, so most of a battle is off screen.
- The HUD shows the clock and the plateau bar. It does not show how many tanks each side has left.
- Nothing marks a fight outside the view.

## Scope

1. **Force count.** In the match HUD, next to each side's end of the plateau bar: the tanks left, as small pips or a number per kind (light, heavy), in the side's colour. A pip that is lost fades out over a moment so the loss is noticed.
2. **Edge markers.** For things outside the view, a small marker on the screen's edge in the direction of the thing:
   - one of your tanks under fire (a `hit` on it in the last few seconds): a marker in the alert colour that pulses once per hit;
   - one of your tanks destroyed: a marker that lingers a few seconds;
   - the plateau, while the enemy is taking or holding it and it is out of view.
   Markers that would overlap merge into one with a count. At most five on screen. A tap on a marker moves the camera there with a short glide.
3. **Selected tanks out of view.** A quiet marker per selected group in your colour, so you can find the tanks you are ordering. A tap glides to them.
4. **Pure core** `src/ui/awareness.js`: from the units, the recent events, the camera's view rectangle on the ground and the screen size, the list of markers with edge positions, merged and capped. Node tests.
5. **View:** pooled DOM elements moved with transforms, written only when a marker changes, inside the safe area and clear of the HUD, the buttons and the menu button.

## Constraints

- The markers are small and calm: a shape and a colour, no text, no icons that need learning beyond "yours" and "alert".
- Enemy positions are already visible to both players (there is no fog of war), but this task marks only your own tanks and the plateau. It must not become a radar for hunting the enemy.
- No per-frame allocation, and no layout reads in the frame.
- Use the style tokens; task 11 restyles them.

## Acceptance criteria

- [ ] The force count is right at the start, after each loss and after a reconnect in the middle of a match.
- [ ] A tank hit outside the view produces a marker at the right edge position within one frame of the hit's effect, and it goes a few seconds after the last hit.
- [ ] Three tanks under fire close together show as one marker with a count.
- [ ] A tap on a marker glides the camera to the spot and does not also order the selected tanks there.
- [ ] Nothing shows for things inside the view.
- [ ] Node tests cover the edge position for each side and corner of the screen, merging, the cap and expiry.
- [ ] The frame time with five markers active is measured on a phone preset and recorded in `docs/cost-log.md`.
- [ ] Screenshots at phone and laptop size with markers on each edge.

**Depends on:** 01 (tokens).
