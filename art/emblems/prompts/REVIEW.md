# Review: emblems (issue #111, logos; the owner allowed generated emblem art)

## emblems-sheet
- Call: 16:9, 1K, no references (plain silhouettes; nothing of the game's own to match).
- Prediction: a 4 x 2 grid of white squares on magenta, each with a black flat silhouette: anchor, mountain peak with
  white snow zigzag, star, lightning bolt; wolf head, crossed swords, skull, eagle. Likely deviations: some thin strokes
  (sword blades, anchor arms), the eagle too detailed, maybe a grey edge or slight shading. They will be thresholded,
  cut and cleaned to single-colour masks (or redrawn procedurally where a shape does not read at 32 px).
- Guarded against: text (exclusion line), magenta inside cells (black on white only), real insignia (original,
  "not a real nation's or army's insignia", no shields or roundels), thin detail (minimum stroke stated).

### emblems-sheet: result against prediction
- As predicted: eight clean black silhouettes on white in a 4 x 2 magenta grid, no text. Deviations: the star's top point
  is clipped flat, the swords are drawn as two half blades (the crossing hidden), the eagle is a detailed heraldic
  spread eagle (thin feathers), the mountain's snow cap is a thin outline. At 10-20 px the anchor, star, bolt, skull and
  swords read; the eagle's feathers and the mountain's outline blur. Superseded by the owner's list of 24 emblems
  (sheets a, b, c); this sheet stays as a record.

## emblems-a, emblems-b, emblems-c (the owner's 24 emblems; the owner allowed generated emblem art for #111)
- Call: three sheets, 16:9, 1K each, no references.
- Prediction: per sheet a 4 x 2 grid of black silhouettes on white squares with magenta gutters, in the listed order.
  a: anchor with chain, howling wolf, skull in a tank helmet, winged star / coiled dragon, scorpion, shark jaws, kraken.
  b: phoenix, cobra, rhino, bull head / owl, raven, wrenches over cog, flaming grenade.
  c: ace of spades, crown, mammoth, claw slashes / peak, bolt, swords, eagle (second takes of four from the first sheet).
  Likely deviations: the dragon, kraken and phoenix come out busy (thin spikes, small suckers); the ace may grow a card
  or letter; the chain links may be thin. Cleanup: threshold, close small gaps, drop specks, and redraw procedurally
  where a shape does not read at 16 px.
- Guarded against: text ("no letters", "no card" for the ace), real insignia ("not a real nation's, army's or company's
  insignia", no shields or roundels), magenta inside cells (black on white only), thin detail (minimum stroke and at
  most three cut-outs stated).

### emblems-a, b, c: result against prediction
- As predicted: three clean 4 x 2 sheets of black silhouettes on white, magenta gutters, no text, in the listed order.
- Deviations: the chained anchor's chain is thin (noise at the game's size; the atlas uses the first sheet's plain
  anchor instead), the howling wolf has thin fur cut-outs, the dragon and kraken are busier than asked (small suckers,
  spikes), the scorpion's legs are thin, the eagle (sheet c) is a heraldic spread eagle with its head turned (generic,
  no crown or shield, but the closest of the set to a state emblem). The ace came out as a plain spade without a card
  or letters, as asked.
- Cleanup (tools/images/emblem_atlas.py): threshold, a closing then an opening at 3 % of the emblem's size (1.2-5 %
  per emblem where needed) so thin gaps and spikes melt, fit to a 64 px cell with a 5 px keyline ring. No emblem was
  redrawn procedurally.
- Cost: emblems-sheet $0.039, emblems-a $0.047, emblems-b $0.039, emblems-c $0.039; total $0.164 (credit left about $1.24: sheets a, b and c ran at the same time, so the log's `credit_left` of $1.37 on all three is the credit before any of them was charged; $1.37 - $0.126 = $1.24).
