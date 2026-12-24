# Prompt reviews, issue #484, second direction: the rank figure grows

Both calls: 16:9, 2K, one reference: `img/ref/three.png`, three copies of today's Commander on magenta, already on their places. An edit of a
layout keeps pose and size better than "draw this man again", and three figures share one paid call at the size the game needs (about 1300 px high).
Expected: the same man three times with other gear. The head will drift a little: afterwards today's own head is laid back over it, so the face is
the original, pixel for pixel. Risks: gore (said: unharmed, no blood), glow on magenta (left out of the air, added as layers), the Winner looking
like the General (said what he does not wear), figures touching (a gap is asked).

## Third direction: real equipment only (`commander-brute.txt`)
The owner: more realistic, lean on ammunition and grenades, a change of clothes, the standard Commander who becomes more and more brutal. 16:9, 2K,
two references: `img/ref/three.png` (who he is, place, size) and today's General (`ranks-final-general-2.png`, only the way of painting).
Expected: three credible soldiers, the last with a long coat and a tank shell on his shoulder. Risks: the General's face or gold slips in
(said: take nothing else), the coat reads as the General's (leather, singed, worn over a plate carrier), fantasy again (ruled out by name),
the shell covers the head (upright on the shoulder), figures touch because of coat and shell.

Result of `commander-brute`: equipment right and real, the same man, today's head size kept; but his look is the same in all three, and the last one is no
broader than the middle one. The owner added one word: "evil".
`commander-evil.txt`: an edit of that sheet, 16:9, 2K, one reference. Expected: the same outfits, a look that turns from cold to wicked, fire light from below.
Risks: a demon or cartoon villain (ruled out), another person (features named), magenta light on the edges.

Result of `commander-evil`: as predicted, the same man, a clear climb from cold to wicked, no costume. The right man is wider by coat and shell, his head is not
lowered. In the hangar (`evil.json`, `shots/ha-e2..4.jpg`) all three fit; the tip of the shell goes behind the two buttons at the top left. The fire light is painted
on him, so a dying fire needs the calm light too: `commander-brute` has the same clothes in that light. Both calls together $0.12.

The owner on `commander-evil`: too little colour, the red-orange glow is far too strong, the long coat is no good; the headset may go.
`commander-colour.txt`: an edit of `commander-brute` (calm light), 16:9, 2K, one reference. Expected: daylight, camouflage, brass and yellow as accents, no headset,
the last one short-jacketed and broader, the shell on the free side of his head (in the hangar the left side is under two buttons).
Risks: a bodybuilder cartoon (realistic painting kept), the evil look lost with the light (said per man), the shell too tall for the sheet.

Result of `commander-colour`: colour, daylight, no headset, no coat; the last one is clearly the most massive. Different from the prediction: the shell still lies
across behind his head (so he stands 24 px further right in the hangar), a thin orange rim was left on the middle man (taken out in `colour.py`), and the grin is
more cheerful than wicked. $0.06.

The owner on `commander-colour`: better, not there yet; it need not be so colourful, dark clothes are fine; tattoos; perhaps an emblem.
`commander-dark.txt`: an edit of that sheet, 16:9, 1K (the credit is nearly gone; the final needs 2K), one reference. The emblem is a blank patch: the player's own
insignia is laid on it as a layer. Expected: black and charcoal, brass as the only accent, ink on the arms, a snarl. Risks: letters in the ink, a filled patch,
a belt over the patch, dark cloth that goes flat.

Result of `commander-dark`: dark cloth, believable ink, a real snarl. Wrong: the right man lost his eye patch and kept two belts, over the emblem patch. Repaired by
hand in `dark.py` (eye patch from `commander-colour`, chest from the middle man). `dark_cut.py` lays an insignia of the game on the blank patch. $0.04.
The credit is now $0.99, just under the $1.00 that was to be kept: the log lags one call behind. No more calls until the owner tops up.
For the final at 2K: ask again for the eye patch and one belt, and lighter edges on the black cloth.

The owner on `commander-dark`: "yes, this is him". Credit topped up.
Finals: `commander-final.txt` (16:9, 2K, reference `img/ref/dark-repaired-2k.png`: a redraw of the approved sheet; changes only the middle face and the edge light)
and `commander-first.txt` (9:16, 2K, reference `img/ref/one.png`: today's Commander without headset, with the blank patch).
Risks: drift from what was approved, the eye patch or second belt again, a filled patch.

Finals: as approved, sharper; the middle face is cold now. `commander-final` left the patch off the last man: `final_cut.py` copies it from the middle man, cuts all four
and writes `img/final/look1..4.png` and `looks.json` (place of the patch). Both calls together $0.11.
