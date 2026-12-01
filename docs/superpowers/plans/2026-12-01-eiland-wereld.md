# Het eiland uit vakjes: bouwplan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A map of hexes becomes one continuous, scrollable 3D island in the look of the reference art board, with one tank that drives freely to any point you tap and leaves permanent tracks, running smoothly on a OnePlus 7 and an iPhone 16.

**Free driving, no grid in play (decided 2026-12-01):** hexes are only the building block of the level file and the generator. In play there is no grid: the tank drives to any point over a fine navigation grid derived from the landscape, and no hex lines are shown outside `?debug`.

**Architecture:** Drie lagen. `src/sim/` bevat de spelregels (raster, kaart, generator, route, tank) als pure JavaScript zonder Three.js, in vaste tijdstappen en met alle toeval uit de seed. `src/world/` leidt uit de kaart de vorm van de wereld af (hoogteraster, grondmenging, plaatsing van bomen en rotsen), ook puur en dus testbaar in Node. `src/render/` tekent dat met Three.js en leest de andere twee lagen alleen uit.

**Tech Stack:** Three.js r160 (meegeleverd in `vendor/`), WebGL 2, ES-modules met een importmap, geen bouwstap. Tests met de ingebouwde testrunner van Node (`node --test`, Node 26). Modellen uit Blender 5.2 via Python-scripts, als GLB.

**Spec:** `docs/superpowers/specs/2026-11-30-eiland-wereld-design.md`. De look staat in `art/LOOK_AND_FEEL.md`, het referentiebeeld is `art/boards/r2-B-gestileerd-warm_REFERENTIE.jpeg`.

**Visual targets:** `docs/superpowers/plans/2026-12-01-visual-targets.md` beschrijft genummerd (L1, G1, T1 enzovoort) wat het referentiebeeld laat zien. De art boards zijn het doel. Een taak die de look raakt is pas klaar als de genoemde doelen in een schermafbeelding naast het referentiebeeld kloppen.

**Stories:** elke taak is een GitHub-issue met hetzelfde nummer (Task 1 is #1, tot en met Task 17 is #17) in de mijlpaal "Step 1: Island from hex tiles". De issues zijn in het Engels en bevatten het verhaal en de acceptatiecriteria; dit plan bevat de exacte interfaces, waarden en testcode.

## Global Constraints

- Three.js r160 uit `vendor/three.module.js`. Extra onderdelen (GLTFLoader) komen uit dezelfde versie, in `vendor/addons/`.
- Geen bouwstap en geen afhankelijkheden. `package.json` bevat alleen `"type": "module"`, `"private": true` en het testscript; er komt geen `node_modules`.
- 1 eenheid is 1 meter. Y is omhoog. De camera kijkt naar -Z en draait niet.
- `src/sim/` en `src/world/` importeren nooit Three.js en raken nooit `window` of `document` aan.
- Alle toeval komt uit de seed via `src/sim/rng.js`. Nergens `Math.random()` of `Date.now()` in `src/sim/` of `src/world/`.
- De spelregels lopen in vaste stappen van 1/30 seconde.
- Blijvende veranderingen aan de wereld hebben geen maximum en geen vervaltijd, en staan als gegeven in de speltoestand, niet alleen in beeld.
- Voorbereid op latere stappen, zonder er nu functies voor te bouwen: de kaart bestaat uit losse rijen per eigenschap (een rij voor zicht kan er later naast), en het hoogteraster, de grondmenging en de soort per vakje zijn gewone gegevensrijen die na een wijziging opnieuw naar de grafische kaart gestuurd kunnen worden.
- Geen nabewerking over het hele beeld (gloed, schaduw in hoekjes, scherptediepte).
- Minimaal 30 beelden per seconde op de OnePlus 7. De pixelverhouding zakt nooit onder 1.
- Alles wat op schijf komt is Engels: bestandsnamen, code, commentaar, testnamen, commitberichten, foutmeldingen, tekst in beeld, de README en nieuwe documenten. De testnamen en commitberichten in dit plan staan nog in het Nederlands; schrijf ze bij het uitvoeren in het Engels, met dezelfde betekenis.
- Werk op de branch `feat/eiland-wereld`, nooit rechtstreeks op `main`. Niet pushen zonder dat de eigenaar erom vraagt.
- Webserver voor testen: `python3 -m http.server 8080 --bind 0.0.0.0` vanuit de hoofdmap.
- Beeld controleren: `tools/screenshot.sh` (Task 7) maakt een schermafbeelding met Chrome zonder venster. Bekijk het resultaat met het leesgereedschap voor afbeeldingen. Levert dat een leeg of zwart beeld op, vraag dan de eigenaar om een schermafbeelding en ga niet op de gok verder.

## Vaste waarden

Deze waarden gelden in alle taken.

| Naam | Waarde | Betekenis |
|---|---|---|
| `HEX_SIZE` | 7 | Midden tot hoekpunt, in meters |
| `HEX_SPACING` | `HEX_SIZE * Math.sqrt(3)` (12,124) | Afstand tussen middens van buren |
| `ROW_SPACING` | `HEX_SIZE * 1.5` (10,5) | Afstand tussen rijen |
| Oriëntatie | punt naar boven | Rijen lopen langs X; oneven rijen zijn een half vakje naar +X verschoven |
| Kaartgrootte | 80 kolommen, 50 rijen | Ongeveer 970 bij 525 m |
| `MAX_LEVEL` | 6 | Hoogteniveaus 1 tot en met 6 voor land; zee is 0 |
| `LEVEL_HEIGHT` | 4 | Meters per niveau |
| Hoogte van een vakje | zee: -3, of -1,5 als het aan land grenst; land: `1.2 + (level - 1) * 4` | Het water ligt op y = 0; de ondiepe rand geeft een flauw strand |
| `NAV_CELL` | 2 | Cell size of the navigation grid in metres, aligned with the heightfield |
| `TANK_RADIUS` | 1.9 | The tank as a circle for navigation, in metres |
| `MAX_SLOPE_TAN` | 0.95 | Steepest drivable slope (about 43 degrees), measured on the smooth base surface |
| `HF_CELL` | 2 | Maaswijdte van het hoogteraster, in meters |
| `SIM_DT` | 1/30 | Tijdstap van de spelregels, in seconden |
| `TRACK_SPACING` | 0.5 | Afstand tussen twee spoorstempels, in meters |
| Tank | 7 lang, 3,4 breed, rupsen 0,6 breed op ±1,4 van het midden | Meters |

Ondergronden en snelheden (`TERRAIN` en `SPEED` in `src/sim/terrain.js`):

| Naam | Nummer | Snelheid in m/s |
|---|---|---|
| `SEA` | 0 | 0 (niet begaanbaar) |
| `SAND` | 1 | 5 |
| `GRASS` | 2 | 7 |
| `PATH` | 3 | 9 |
| `MUD` | 4 | 2,5 |
| `FOREST` | 5 | 0 (niet begaanbaar) |
| `ROCK` | 6 | 0 (niet begaanbaar) |

## Bestanden

| Bestand | Verantwoordelijkheid |
|---|---|
| `src/sim/rng.js` | Toeval uit een seed, ruis, seed uit de adresbalk |
| `src/sim/hex.js` | Rekenen met zeshoeken |
| `src/sim/terrain.js` | Ondergronden en snelheden |
| `src/sim/hexmap.js` | De kaart, opslaan en inladen |
| `src/sim/pathfind.js` | Route over vakjes, alleen voor de regelcontrole van de generator |
| `src/world/navgrid.js` | Navigation grid: where the tank can drive and how fast |
| `src/sim/navpath.js` | Fastest free route over the navigation grid |
| `src/sim/generator.js` | Kaart uit een seed, en de regelcontrole |
| `src/sim/game.js` | Speltoestand, tank, sporenlogboek, vaste tijdstappen |
| `src/world/heightfield.js` | Hoogteraster uit de kaart, hoogte opvragen, straal op terrein |
| `src/world/groundmap.js` | Menging van ondergronden als beeldgegevens |
| `src/world/scatter.js` | Plaatsing van bomen, struiken en rotsen |
| `src/world/groundcover.js` | Lage begroeiing per stuk terrein |
| `src/render/stage.js` | Renderer, licht, lucht, waas, schaduw |
| `src/render/adaptive.js` | Aanpasbare resolutie |
| `src/render/camera_rig.js` | Camera: schuiven, zoomen, standaardbeeld |
| `src/render/terrain_view.js` | Grondoppervlak en zijn shader (texturen, sporen, debug-overlay) |
| `src/render/ground_textures.js` | Grondtexturen laden, met gegenereerde noodversie |
| `src/render/water_view.js` | Zee |
| `src/render/props_view.js` | Bomen en rotsen als instanties |
| `src/render/wear_map.js` | Slijtagekaart |
| `src/render/groundcover_view.js` | Lage begroeiing tekenen |
| `src/render/spray_view.js` | Opspattende modder en stof |
| `src/render/tank_view.js` | Plaatshoudertank met modder |
| `src/render/overlay_view.js` | Route, destination marker, rejection |
| `src/input/gestures.js` | Tik, slepen en knijpen uit aanwijzergebeurtenissen |
| `src/ui/debug_panel.js` | Teller en schakelaars bij `?debug` |
| `src/main.js` | Alles aan elkaar knopen |
| `tools/blender/make_props.py` | Bomen, struiken en rotsen genereren |
| `tools/blender/make_tileable.py` | Een gegenereerde textuur naadloos maken |
| `tools/screenshot.sh` | Schermafbeelding zonder venster |
| `art/prompts/ground-textures.md` | Prompts voor de eigenaar |
| `tests/*.test.js` | Tests voor `sim`, `world`, `adaptive` en `gestures` |

## Review Focus

1. **Onzin in `?seed=`** (leeg, tekst, negatief, enorm getal): de pagina toont altijd een geldig eiland, en dezelfde invoer geeft hetzelfde eiland. Test in Task 1.
2. **Een kapot of verkeerd kaartbestand** (geen JSON, verkeerde versie, rijen van verkeerde lengte, onbekende ondergrond): een duidelijke foutmelding, nooit een half eiland. Test in Task 3.
3. **Een seed waarvoor de eerste poging de regels niet haalt:** de generator levert toch een geldige kaart en gooit geen fout. Test over 200 seeds in Task 5.
4. **Tikken terwijl de tank rijdt**, ook op de eigen plek, snel achter elkaar, of op een plek die net onbereikbaar is: de tank blijft nooit hangen en springt niet. Test in Task 6.
5. **De pagina komt terug uit de achtergrond** of het toestel wordt gedraaid: de tank schiet niet vooruit en de sporen krijgen geen gat of streep. Test in Task 6 (begrensde inhaalslag).

---

### Task 1: Fundament: branch, testopzet, toeval en ruis

**Files:**
- Create: `package.json`, `src/sim/rng.js`, `tests/rng.test.js`
- Modify: `.gitignore`

**Interfaces:**
- Produces:
  - `mulberry32(seed: number) -> () => number` (uniform in [0,1))
  - `hash2(seed: number, x: number, y: number) -> number` (in [0,1), voor gehele x en y)
  - `valueNoise(seed, x, y) -> number` (in [0,1], vloeiend)
  - `fbm(seed, x, y, octaves = 4) -> number` (in [0,1])
  - `DEFAULT_SEED = 7`
  - `parseSeedParam(text: string | null) -> number` (geheel getal, 0 tot 2^32 - 1)

- [ ] **Step 1: Branch en opzet.** `git checkout -b feat/eiland-wereld`. Maak `package.json` met `"type": "module"`, `"private": true` en `"scripts": {"test": "node --test tests/"}`. Voeg aan `.gitignore` toe: `art/boards/*_afgevallen*`, `art/boards/*_verkeerd-licht*`, `*.blend1`, `shots/`.

- [ ] **Step 2: Schrijf de falende tests** in `tests/rng.test.js`:

```js
test('zelfde seed geeft zelfde reeks', () => {
  const a = mulberry32(42), b = mulberry32(42);
  for (let i = 0; i < 100; i++) assert.equal(a(), b());
});
test('fbm blijft tussen 0 en 1 en is vloeiend', () => {
  for (let i = 0; i < 500; i++) {
    const v = fbm(3, i * 0.37, i * 0.11);
    assert.ok(v >= 0 && v <= 1);
    assert.ok(Math.abs(v - fbm(3, i * 0.37 + 0.01, i * 0.11)) < 0.05);
  }
});
test('seed uit de adresbalk is altijd geldig', () => {
  assert.equal(parseSeedParam(null), DEFAULT_SEED);
  assert.equal(parseSeedParam(''), DEFAULT_SEED);
  assert.equal(parseSeedParam('123'), 123);
  for (const s of ['abc', '-5', '1e99', '4294967296', ' 12 ', '🙂']) {
    const v = parseSeedParam(s);
    assert.ok(Number.isInteger(v) && v >= 0 && v <= 0xffffffff);
    assert.equal(v, parseSeedParam(s));
  }
  assert.notEqual(parseSeedParam('abc'), parseSeedParam('abd'));
});
```

- [ ] **Step 3: Draai `npm test`.** Verwacht: FAIL, module niet gevonden.
- [ ] **Step 4: Schrijf `src/sim/rng.js`.** Een tekst die geen geheel getal van 0 tot 2^32 - 1 is, wordt met een teksthash (FNV-1a) omgezet naar zo'n getal.
- [ ] **Step 5: Draai `npm test`.** Verwacht: PASS.
- [ ] **Step 6: Commit** `package.json`, `.gitignore`, `src/sim/rng.js`, `tests/rng.test.js`, `docs/` en `art/` (de afgevallen boards vallen onder `.gitignore`): `chore: testopzet, toeval uit seed, ontwerp en art boards`.

### Task 2: Rekenen met zeshoeken en ondergronden

**Files:**
- Create: `src/sim/hex.js`, `src/sim/terrain.js`, `tests/hex.test.js`

**Interfaces:**
- Produces (`hex.js`):
  - `HEX_SIZE`, `HEX_SPACING`, `ROW_SPACING`
  - `hexCenter(col, row) -> {x, z}`: `x = (col + 0.5 * (row & 1)) * HEX_SPACING`, `z = row * ROW_SPACING`
  - `worldToHex(x, z) -> {col, row}`
  - `neighbors(col, row) -> {col, row}[6]` in de vaste volgorde O, NO, NW, W, ZW, ZO, zonder controle op de kaartrand
  - `hexDistance(a, b) -> number` (aantal stappen)
  - `hexCorners(col, row) -> {x, z}[6]`
  - `edgeMidpoint(a, b) -> {x, z}`
- Produces (`terrain.js`): `TERRAIN`, `SPEED: number[7]`, `isPassable(terrain) -> boolean`, `TERRAIN_NAMES: string[7]` (`'Sea'`, `'Sand'`, `'Grass'`, `'Path'`, `'Mud'`, `'Forest'`, `'Rock'`)

- [ ] **Step 1: Schrijf de falende tests:**

```js
test('heen en terug: midden van elk vakje hoort bij dat vakje', () => {
  for (let row = 0; row < 50; row++) for (let col = 0; col < 80; col++) {
    const c = hexCenter(col, row);
    assert.deepEqual(worldToHex(c.x, c.z), { col, row });
    assert.deepEqual(worldToHex(c.x + 3, c.z - 3), { col, row });
  }
});
test('zes buren op precies één vakje afstand', () => {
  for (const [col, row] of [[10, 10], [10, 11], [0, 0]]) {
    const c = hexCenter(col, row);
    const ns = neighbors(col, row);
    assert.equal(ns.length, 6);
    for (const n of ns) {
      const p = hexCenter(n.col, n.row);
      assert.ok(Math.abs(Math.hypot(p.x - c.x, p.z - c.z) - HEX_SPACING) < 1e-9);
      assert.equal(hexDistance({ col, row }, n), 1);
    }
  }
});
test('afstand over meerdere vakjes', () => {
  assert.equal(hexDistance({ col: 0, row: 0 }, { col: 5, row: 0 }), 5);
  assert.equal(hexDistance({ col: 0, row: 0 }, { col: 0, row: 4 }), 4);
});
test('hoekpunten liggen op HEX_SIZE van het midden', () => {
  const c = hexCenter(4, 7);
  for (const p of hexCorners(4, 7)) assert.ok(Math.abs(Math.hypot(p.x - c.x, p.z - c.z) - HEX_SIZE) < 1e-9);
});
test('volgorde van snelheden klopt met het ontwerp', () => {
  assert.ok(SPEED[TERRAIN.PATH] > SPEED[TERRAIN.GRASS]);
  assert.ok(SPEED[TERRAIN.GRASS] > SPEED[TERRAIN.SAND]);
  assert.ok(SPEED[TERRAIN.SAND] > SPEED[TERRAIN.MUD]);
  for (const t of [TERRAIN.SEA, TERRAIN.FOREST, TERRAIN.ROCK]) assert.equal(isPassable(t), false);
});
```

- [ ] **Step 2: Draai `npm test`.** Verwacht: FAIL.
- [ ] **Step 3: Schrijf `hex.js` en `terrain.js`.** Reken intern met kubuscoördinaten en rond daarop af.
- [ ] **Step 4: Draai `npm test`.** Verwacht: PASS.
- [ ] **Step 5: Commit:** `feat: rekenen met zeshoeken en ondergronden`.

### Task 3: De kaart, opslaan en inladen

**Files:**
- Create: `src/sim/hexmap.js`, `tests/hexmap.test.js`

**Interfaces:**
- Consumes: `hex.js`, `terrain.js`
- Produces:
  - `MAX_LEVEL`, `LEVEL_HEIGHT`, `MAP_FORMAT = 'team-tanky-map'`, `MAP_VERSION = 1`
  - `createMap(cols, rows, seed) -> HexMap` met `{cols, rows, seed, terrain: Uint8Array, level: Uint8Array, bases: [{col,row},{col,row}]}`; alles begint als zee op niveau 0
  - `inBounds(map, col, row) -> boolean`, `indexOf(map, col, row) -> number` (`row * cols + col`)
  - `terrainAt(map, col, row) -> number` (buiten de kaart: `SEA`), `levelAt(map, col, row) -> number` (buiten de kaart: 0)
  - `elevationOf(map, col, row) -> number` (zie Vaste waarden)
  - `canCross(map, a, b) -> boolean`: buren, beide binnen de kaart, beide begaanbaar, hoogteverschil hoogstens 1
  - `serializeMap(map) -> string`, `parseMap(text) -> HexMap`

Het bestandsformaat is JSON dat met de hand te lezen en te bewerken is:

```json
{ "format": "team-tanky-map", "version": 1, "cols": 80, "rows": 50, "seed": 7,
  "bases": [[9, 25], [70, 24]],
  "terrain": ["000011222...", "..."],
  "level":   ["000011223...", "..."] }
```

`terrain` en `level` zijn elk een lijst van `rows` teksten van `cols` cijfers.

- [ ] **Step 1: Schrijf de falende tests:**

```js
test('opslaan en inladen geeft dezelfde kaart', () => {
  const m = createMap(8, 6, 99);
  m.terrain[indexOf(m, 3, 2)] = TERRAIN.MUD; m.level[indexOf(m, 3, 2)] = 2;
  m.bases = [{ col: 1, row: 1 }, { col: 6, row: 4 }];
  const back = parseMap(serializeMap(m));
  assert.deepEqual([...back.terrain], [...m.terrain]);
  assert.deepEqual([...back.level], [...m.level]);
  assert.deepEqual(back.bases, m.bases);
  assert.equal(back.seed, 99);
});
test('rotswand: twee niveaus verschil is niet over te steken', () => {
  const m = createMap(4, 4, 1);
  for (const [c, l] of [[0, 1], [1, 2], [2, 4]]) { m.terrain[indexOf(m, c, 0)] = TERRAIN.GRASS; m.level[indexOf(m, c, 0)] = l; }
  assert.equal(canCross(m, { col: 0, row: 0 }, { col: 1, row: 0 }), true);
  assert.equal(canCross(m, { col: 1, row: 0 }, { col: 2, row: 0 }), false);
  assert.equal(canCross(m, { col: 2, row: 0 }, { col: 3, row: 0 }), false); // zee
  assert.equal(canCross(m, { col: 0, row: 0 }, { col: 2, row: 0 }), false); // geen buren
});
test('kapotte kaarten geven een duidelijke fout', () => {
  const good = JSON.parse(serializeMap(createMap(4, 3, 1)));
  const cases = [
    'geen json',
    JSON.stringify({ ...good, format: 'iets anders' }),
    JSON.stringify({ ...good, version: 2 }),
    JSON.stringify({ ...good, terrain: good.terrain.slice(1) }),
    JSON.stringify({ ...good, terrain: ['00', ...good.terrain.slice(1)] }),
    JSON.stringify({ ...good, terrain: ['9000', ...good.terrain.slice(1)] }),
    JSON.stringify({ ...good, level: ['7000', ...good.level.slice(1)] }),
    JSON.stringify({ ...good, bases: [[0, 0]] }),
    JSON.stringify({ ...good, bases: [[0, 0], [99, 99]] }),
  ];
  for (const text of cases) assert.throws(() => parseMap(text), /^Error: Invalid map: /);
});
```

- [ ] **Step 2: Draai `npm test`.** Verwacht: FAIL.
- [ ] **Step 3: Schrijf `hexmap.js`.** Elke fout uit `parseMap` begint met `Invalid map: ` gevolgd door wat er mis is en waar (bijvoorbeeld het rijnummer).
- [ ] **Step 4: Draai `npm test`.** Verwacht: PASS.
- [ ] **Step 5: Commit:** `feat: kaart van vakjes met opslaan en inladen`.

### Task 4: Route over vakjes (voor de generator)

> With free driving this module is no longer used to steer the tank. The generator and `checkRules` use it to prove that the bases are connected, that there are two routes, and that both sides are fair. The tank's own route finding is `src/sim/navpath.js` in Task 6.

**Files:**
- Create: `src/sim/pathfind.js`, `tests/pathfind.test.js`

**Interfaces:**
- Consumes: `canCross`, `terrainAt`, `indexOf`, `neighbors`, `SPEED`, `HEX_SPACING`
- Produces:
  - `stepCost(map, a, b) -> number`: rijtijd in seconden, `(HEX_SPACING / 2) / SPEED[terrein a] + (HEX_SPACING / 2) / SPEED[terrein b]`
  - `findPath(map, from, to, opts = {}) -> {hexes: {col,row}[], cost: number} | null`. `hexes` begint met `from` en eindigt met `to`. `opts.blocked` is een `Set` van vakjesnummers die niet betreden mogen worden. Geeft `null` als `to` niet begaanbaar of niet bereikbaar is. Is `from` gelijk aan `to`, dan `{hexes: [from], cost: 0}`.

- [ ] **Step 1: Schrijf de falende tests.** Gebruik een hulpfunctie `mapFrom(rows: string[], levels?: string[])` in het testbestand die een kleine kaart uit cijferteksten bouwt.

```js
test('kiest de snelste weg, niet de kortste', () => {
  // rechte lijn door modder (4), omweg over pad (3)
  const m = mapFrom(['2444442', '2333332', '0000000']);
  const p = findPath(m, { col: 0, row: 0 }, { col: 6, row: 0 });
  assert.ok(p.hexes.some(h => h.row === 1));
  assert.ok(p.hexes.every(h => terrainAt(m, h.col, h.row) !== TERRAIN.MUD));
});
test('gaat om een rotswand heen', () => {
  const m = mapFrom(['222', '222', '222'], ['141', '111', '111']);
  const p = findPath(m, { col: 0, row: 0 }, { col: 2, row: 0 });
  assert.ok(p.hexes.every(h => !(h.col === 1 && h.row === 0)));
});
test('onbereikbaar en onbegaanbaar geven null', () => {
  const m = mapFrom(['20002', '20002']);
  assert.equal(findPath(m, { col: 0, row: 0 }, { col: 4, row: 0 }), null);
  assert.equal(findPath(m, { col: 0, row: 0 }, { col: 2, row: 0 }), null);
  assert.equal(findPath(m, { col: 0, row: 0 }, { col: 40, row: 0 }), null);
});
test('kosten zijn de som van de stappen', () => {
  const m = mapFrom(['2222']);
  const p = findPath(m, { col: 0, row: 0 }, { col: 3, row: 0 });
  assert.ok(Math.abs(p.cost - 3 * HEX_SPACING / SPEED[TERRAIN.GRASS]) < 1e-9);
});
test('geblokkeerde vakjes worden vermeden', () => {
  const m = mapFrom(['222', '222']);
  const p = findPath(m, { col: 0, row: 0 }, { col: 2, row: 0 }, { blocked: new Set([indexOf(m, 1, 0)]) });
  assert.ok(p.hexes.every(h => !(h.col === 1 && h.row === 0)));
});
```

- [ ] **Step 2: Draai `npm test`.** Verwacht: FAIL.
- [ ] **Step 3: Schrijf `pathfind.js`.** A* met een binaire hoop; de schatting is `hexDistance * HEX_SPACING / 9` (de hoogste snelheid).
- [ ] **Step 4: Draai `npm test`.** Verwacht: PASS.
- [ ] **Step 5: Commit:** `feat: snelste route over vakjes`.

### Task 5: De generator

**Files:**
- Create: `src/sim/generator.js`, `tests/generator.test.js`, `tools/print_map.js`

**Interfaces:**
- Consumes: alles uit Task 1 tot en met 4
- Produces:
  - `generateMap(seed, opts = {cols: 80, rows: 50}) -> HexMap` (gooit nooit)
  - `checkRules(map) -> string[]`: de namen van geschonden regels; leeg betekent in orde

De regels die `checkRules` controleert:

| Naam | Regel |
|---|---|
| `sea-border` | De buitenste twee ringen van de rechthoek zijn zee. |
| `one-island` | Al het land hangt aan elkaar. Land beslaat 30 tot 60% van de vakjes. De omhullende rechthoek van het land is in meters minstens 1,6 keer zo lang als breed. |
| `bases` | `bases[0].col < cols * 0.25` en `bases[1].col > cols * 0.75`. Alle vakjes binnen afstand 3 van een basis zijn `GRASS` op hetzelfde niveau. |
| `path` | Er loopt een aaneengesloten keten van `PATH`-vakjes van binnen afstand 4 van basis 0 tot binnen afstand 4 van basis 1. Minstens twee `PATH`-vakjes hebben drie of meer `PATH`-buren (vertakkingen). |
| `two-routes` | Neem de snelste route tussen de bases en blokkeer daarvan alle vakjes die verder dan afstand 3 van beide bases liggen. Er is dan nog steeds een route. |
| `fair` | De rijtijd van elke basis naar het dichtstbijzijnde vakje in de middelste kolom scheelt hoogstens een factor 1,25. Het aandeel begaanbare vakjes binnen afstand 8 van elke basis scheelt hoogstens 0,15. |
| `variety` | Van het land is 12 tot 35% bos, minstens 3% modder, minstens 2% rots en minstens 5% zand. Er zijn minstens vier verschillende niveaus in gebruik, en minstens tien paren landburen met twee of meer niveaus verschil. |

- [ ] **Step 1: Schrijf de falende tests:**

```js
test('zelfde seed geeft exact dezelfde kaart', () => {
  assert.equal(serializeMap(generateMap(7)), serializeMap(generateMap(7)));
  assert.notEqual(serializeMap(generateMap(7)), serializeMap(generateMap(8)));
});
test('standaardgrootte', () => {
  const m = generateMap(7);
  assert.equal(m.cols, 80); assert.equal(m.rows, 50); assert.equal(m.seed, 7);
});
test('200 seeds voldoen aan alle regels', () => {
  for (let seed = 0; seed < 200; seed++) assert.deepEqual(checkRules(generateMap(seed)), [], `seed ${seed}`);
});
test('checkRules ziet een kapotte kaart', () => {
  const m = generateMap(7);
  m.terrain[indexOf(m, m.bases[0].col, m.bases[0].row)] = TERRAIN.ROCK;
  assert.ok(checkRules(m).includes('bases'));
  assert.ok(checkRules(createMap(80, 50, 1)).includes('one-island'));
});
```

- [ ] **Step 2: Draai `npm test`.** Verwacht: FAIL.

- [ ] **Step 3: Schrijf `checkRules`** volgens de tabel.

- [ ] **Step 4: Schrijf `generateMap`** in deze stappen. Drempels zijn vrij, zolang de tests slagen.

  1. **Kustlijn:** een langgerekte ellips (halve lengte 36 kolommen, halve breedte 17 rijen, in meters gerekend) waarvan de rand met `fbm` verstoord wordt. Houd alleen het grootste aaneengesloten stuk land; ingesloten water wordt land.
  2. **Afstand tot de kust** per landvakje, in stappen.
  3. **Hoogte:** `fbm` maal een factor die van 0 aan de kust naar 1 op vier vakjes landinwaarts loopt, afgerond naar niveau 1 tot 4. Tel daarna op plekken waar een tweede, grovere ruis boven een drempel komt 2 niveaus op (plateaus, begrensd op 6). Dat geeft de rotswanden.
  4. **Basisterreinen:** zoek aan elk uiteinde het landvakje het dichtst bij 12% en 88% van de lengte op de middelste rij, met minstens vier vakjes tot de kust. Maak alles binnen afstand 3 `GRASS` op het niveau van het midden, en trek de ring op afstand 4 naar hoogstens één niveau verschil.
  5. **Ondergrond:** zand op niveau 1 direct aan de kust; rots waar een rotsruis hoog is en op kustvakjes van niveau 3 of hoger; modder in aaneengesloten vlekken op niveau 1 en 2, minstens twee vakjes van de kust; bos waar een grove bosruis hoog is; de rest gras. Basisterreinen blijven gras.
  6. **Hoofdpad:** een route tussen de bases met een eigen kostenfunctie die bos en rots duur maakt in plaats van verboden, en die met grove ruis verstoord is zodat het pad kronkelt. Elk vakje op de route wordt `PATH`; waar twee opeenvolgende vakjes meer dan één niveau schelen, wordt het tweede naar één niveau verschil getrokken.
  7. **Tweede route:** dezelfde zoektocht met het middendeel van het hoofdpad en de vakjes binnen afstand 3 daarvan zes keer zo duur. Ook `PATH`.
  8. **Zijpaden:** twee tot vier aftakkingen vanaf het hoofdpad naar een grasvakje op minstens acht vakjes afstand, verdeeld over beide helften.
  9. **Controle:** `checkRules`. Bij een schending opnieuw vanaf stap 1 met een afgeleide seed (`hash` van seed en pogingnummer), hoogstens 40 pogingen. `map.seed` blijft de gevraagde seed. Lukt het na 40 pogingen niet, geef dan de poging met de minste schendingen terug.

- [ ] **Step 5: Schrijf `tools/print_map.js`:** `node tools/print_map.js [seed]` drukt de kaart af als tekst, één teken per vakje (`~` zee, `.` zand, `,` gras, `=` pad, `%` modder, `T` bos, `#` rots, `A` en `B` voor de bases), oneven rijen één spatie ingesprongen. Bedoeld om de vorm van het eiland te beoordelen zonder 3D.
- [ ] **Step 6: Draai `npm test`.** Verwacht: PASS, en de test over 200 seeds duurt minder dan 30 seconden. Slaagt een seed pas bij de laatste noodgreep uit stap 9 niet, stel dan de drempels bij tot alle 200 slagen.
- [ ] **Step 7: Bekijk `node tools/print_map.js 7`, `8` en `9`.** Controleer met het oog: één grillig eiland, bos en modder in groepen, paden die kronkelen. Stel drempels bij als het niet klopt.
- [ ] **Step 8: Commit:** `feat: eilandgenerator met regelcontrole`.

### Task 6: Navigation grid, free route finding and the driving tank

> Do this task after Task 7: it needs the heightfield and the ground map.

**Files:**
- Create: `src/world/navgrid.js`, `src/sim/navpath.js`, `src/sim/game.js`, `tests/nav.test.js`, `tests/game.test.js`

**Interfaces:**
- Consumes: `buildHeightfield`, `buildGroundMap`, `sampleHeight`, `hexCenter`, `canCross`
- Produces (`navgrid.js`):
  - `NAV_CELL`, `TANK_RADIUS`, `MAX_SLOPE_TAN`
  - `buildNavGrid(map, hf, groundMap) -> NavGrid` with `{minX, minZ, cell, nx, nz, speed: Float32Array, mud: Uint8Array, region: Int32Array}`. One cell per heightfield node, centred on that node. `speed` is in m/s and 0 means blocked. `mud` is the mud weight (0 to 255). `region` numbers connected drivable areas from 1; blocked cells are 0.
  - `blockCircle(nav, x, z, radius)`: blocks every cell whose centre lies within `radius`.
  - `relabelRegions(nav)`: recomputes `region` (four-connected flood fill).
  - `speedAt(nav, x, z) -> number` (0 outside the grid), `mudAt(nav, x, z) -> number`, `regionAt(nav, x, z) -> number`
  - `segmentClear(nav, a, b) -> boolean`: every cell under the segment, sampled every 0.5 m, is drivable.
  - `nearestDrivable(nav, x, z, maxDist, region = 0) -> {x, z} | null`: the centre of the closest drivable cell within `maxDist`; with `region` set, only cells of that region.
- Produces (`navpath.js`):
  - `findNavPath(nav, from, to) -> {points: {x, z}[], cost: number} | null`. `points` starts at `from` and ends at `to` exactly. `cost` is travel time in seconds. `null` when either end is blocked or they lie in different regions.
- Produces (`game.js`):
  - `SIM_DT`, `TRACK_SPACING`, `MAX_CATCHUP_STEPS = 5`
  - `createGame(map, nav) -> Game` with `{map, nav, time, tank, tankPrev, tracks}`. The tank starts at the centre of `map.bases[0]`, facing +X.
  - `tank: {x, z, heading, speed, mud, path, dest}`. `heading` in radians, 0 is +X, positive turns towards +Z. `mud` runs from 0 to 1. `path` is `null` or the points still ahead, ending with `dest`.
  - `tankPrev: {x, z, heading}`: the pose before the last step, for smooth drawing.
  - `tracks: {count, data: Float32Array}`, four numbers per stamp: `x, z, heading, wet` (`wet` is 1 when the mud weight under the tank is above 127). Storage grows by doubling and has no maximum.
  - `orderMove(game, x, z) -> {ok: true, dest: {x, z}} | {ok: false, reason: 'blocked' | 'unreachable'}`
  - `stepGame(game)` (one step of `SIM_DT`)
  - `createClock() -> {advance(game, elapsedSeconds) -> alpha}`: runs at most `MAX_CATCHUP_STEPS` steps per call and drops the rest of the backlog; `alpha` (0 to 1) is how far the picture is between the previous and the current step.

How a navigation cell gets its value:

- Blocked when the ground is lower than 0.3 m (water), when the slope of `hf.base` is steeper than `MAX_SLOPE_TAN`, or when the rock weight in the ground map is above 127.
- Otherwise `speed` is the weighted mean of: earth 9, grass 7, sand 5, mud 2.5, using the ground-map weights at the cell. So what the player sees is what the tank feels: worn trails are fastest, mud is slowest.
- Trees, rocks and bushes are added as obstacles in Task 10.

How the route is found:

- A* over the cells with eight neighbours; a diagonal step is allowed only when both orthogonal cells beside it are drivable. Step cost is distance divided by the mean speed of the two cells. The estimate is straight-line distance divided by 9.
- Smoothing: replace a run of points by one straight segment when `segmentClear` holds and the straight segment is not slower than the run (travel time sampled every metre with `speedAt`). Repeat until nothing changes. On open ground a route is a single straight line.

How an order is handled:

- If the tapped point is not drivable, use `nearestDrivable` within 8 m. None: `{ok: false, reason: 'blocked'}`.
- If that point is in another region than the tank, use `nearestDrivable` within 8 m restricted to the tank's region. None: `{ok: false, reason: 'unreachable'}`.
- An order to a point within 0.5 m of a tank that stands still is `{ok: true}` and changes nothing.
- A new order while driving plans from the tank's current position. The position never jumps.

How the tank drives (not determined by the signatures):

- It steers towards a point 3 m ahead on its path. The nose turns at most 1.6 rad/s.
- The wanted speed is `speedAt` under the tank, scaled down as the heading error grows, and zero when the error is above 0.8 rad: the tank then turns on the spot.
- Speed changes by at most 4 m/s² in both directions, and the tank brakes in time to stop at the destination (`v <= sqrt(2 * 4 * remaining)`).
- It has arrived when it is within 0.3 m of `dest`: speed 0, `path` null.
- If a step would put the centre of the tank in a blocked cell, the tank does not move that step and only turns.
- `mud` rises by 0.15 per second while the tank moves over ground with a mud weight above 127, and does not go down in this step.
- Every 0.5 m driven adds a stamp. Turning on the spot adds one stamp per 0.2 rad.

- [ ] **Step 1: Write the failing navigation tests** in `tests/nav.test.js`. Helper `worldFrom(map)` returns `{map, hf, gm, nav}`; helper `mapFrom(rows, levels)` builds a small map from digit strings as in Task 4.

```js
const w = worldFrom(generateMap(7));
test('every crossing the hex map allows can be driven', () => {
  forEachNeighbourPair(w.map, (a, b) => {
    if (canCross(w.map, a, b)) assert.ok(segmentClear(w.nav, hexCenter(a.col, a.row), hexCenter(b.col, b.row)), `${a.col},${a.row}`);
  });
});
test('cliffs, sea and rock are blocked', () => {
  forEachNeighbourPair(w.map, (a, b) => {
    const land = t => t !== TERRAIN.SEA;
    if (land(terrainAt(w.map, a.col, a.row)) && land(terrainAt(w.map, b.col, b.row)) && Math.abs(levelAt(w.map, a.col, a.row) - levelAt(w.map, b.col, b.row)) >= 2)
      assert.equal(segmentClear(w.nav, hexCenter(a.col, a.row), hexCenter(b.col, b.row)), false);
  });
  for (let i = 0; i < w.map.terrain.length; i++) {
    const c = hexCenter(i % w.map.cols, (i / w.map.cols) | 0);
    if (w.map.terrain[i] === TERRAIN.SEA || w.map.terrain[i] === TERRAIN.ROCK) assert.equal(speedAt(w.nav, c.x, c.z), 0);
  }
});
test('speed follows the ground: trail > grass > sand > mud', () => {
  const m = mapFrom(['3333333', '3333333', '2222222', '2222222', '2222222', '1111111', '1111111', '1111111', '4444444', '4444444', '4444444'].map(r => r + r));
  const n = worldFrom(m).nav, at = row => { const c = hexCenter(7, row); return speedAt(n, c.x, c.z); };
  assert.ok(at(0) > at(3) && at(3) > at(6) && at(6) > at(9) && at(9) > 0);
});
test('open ground gives one straight segment', () => {
  const n = worldFrom(grassMap()).nav;
  const p = findNavPath(n, hexCenter(3, 6), hexCenter(16, 6));
  assert.equal(p.points.length, 2);
});
test('takes the faster way round mud, and goes round an obstacle', () => {
  const n = worldFrom(grassMap()).nav;
  const a = hexCenter(3, 6), b = hexCenter(16, 6), mid = hexCenter(10, 6);
  blockCircle(n, mid.x, mid.z, 12); relabelRegions(n);
  const p = findNavPath(n, a, b);
  for (let i = 1; i < p.points.length; i++) assert.ok(segmentClear(n, p.points[i - 1], p.points[i]));
  assert.ok(p.points.length > 2);
  assert.ok(p.cost < 1.4 * Math.hypot(b.x - a.x, b.z - a.z) / 7);
});
test('no route across the sea', () => {
  const m = mapFrom(['2222000002222', '2222000002222', '2222000002222', '2222000002222']);
  const n = worldFrom(m).nav;
  assert.equal(findNavPath(n, hexCenter(1, 1), hexCenter(11, 1)), null);
  assert.notEqual(regionAt(n, hexCenter(1, 1).x, hexCenter(1, 1).z), regionAt(n, hexCenter(11, 1).x, hexCenter(11, 1).z));
});
test('base to base is found quickly', () => {
  const a = hexCenter(w.map.bases[0].col, w.map.bases[0].row), b = hexCenter(w.map.bases[1].col, w.map.bases[1].row);
  const t0 = performance.now(); const p = findNavPath(w.nav, a, b); const ms = performance.now() - t0;
  assert.ok(p && p.points.length >= 2);
  assert.ok(ms < 120);
});
```

- [ ] **Step 2: Run `npm test`.** Expected: FAIL.
- [ ] **Step 3: Write `navgrid.js` and `navpath.js`.** Run `npm test`. Expected: the navigation tests PASS.

- [ ] **Step 4: Write the failing game tests** in `tests/game.test.js`. Helpers: `run(game, seconds)` calls `stepGame` `seconds * 30` times; `flat()` returns a game on `grassMap()` (20 by 12 hexes, all grass at level 1, bases at (3, 6) and (16, 6)).

```js
test('drives to the tapped point and stops there', () => {
  const g = flat(); const goal = { x: g.tank.x + 70, z: g.tank.z + 13 };
  assert.equal(orderMove(g, goal.x, goal.z).ok, true);
  run(g, 60);
  assert.ok(Math.hypot(g.tank.x - goal.x, g.tank.z - goal.z) < 0.3);
  assert.equal(g.tank.path, null); assert.equal(g.tank.speed, 0);
});
test('moves smoothly: no jumps, no kinks', () => {
  const g = flat(); orderMove(g, g.tank.x + 40, g.tank.z + 30);
  let px = g.tank.x, pz = g.tank.z, ph = g.tank.heading;
  for (let i = 0; i < 1800; i++) {
    stepGame(g);
    assert.ok(Math.hypot(g.tank.x - px, g.tank.z - pz) <= 9 * SIM_DT + 1e-6);
    const dh = Math.abs(Math.atan2(Math.sin(g.tank.heading - ph), Math.cos(g.tank.heading - ph)));
    assert.ok(dh <= 1.6 * SIM_DT + 1e-6);
    px = g.tank.x; pz = g.tank.z; ph = g.tank.heading;
  }
});
test('never leaves drivable ground on a real island', () => {
  const w = worldFrom(generateMap(7)); const g = createGame(w.map, w.nav);
  const b = hexCenter(w.map.bases[1].col, w.map.bases[1].row);
  assert.equal(orderMove(g, b.x, b.z).ok, true);
  for (let i = 0; i < 30 * 900 && g.tank.path; i++) { stepGame(g); assert.ok(speedAt(g.nav, g.tank.x, g.tank.z) > 0); }
  assert.equal(g.tank.path, null);
  assert.ok(Math.hypot(g.tank.x - b.x, g.tank.z - b.z) < 0.3);
});
test('rejections and snapping', () => {
  const w = worldFrom(generateMap(7)); const g = createGame(w.map, w.nav);
  assert.deepEqual(orderMove(g, w.hf.minX + 5, w.hf.minZ + 5), { ok: false, reason: 'blocked' }); // far out at sea
  assert.deepEqual(orderMove(g, 1e6, 1e6), { ok: false, reason: 'blocked' });
  const x = g.tank.x; run(g, 1); assert.equal(g.tank.x, x);
  const two = worldFrom(mapFrom(['2222000002222', '2222000002222', '2222000002222', '2222000002222']));
  two.map.bases = [{ col: 1, row: 1 }, { col: 11, row: 1 }];
  const g2 = createGame(two.map, two.nav), far = hexCenter(11, 1);
  assert.deepEqual(orderMove(g2, far.x, far.z), { ok: false, reason: 'unreachable' });
});
test('a tap just off drivable ground goes to the nearest drivable point', () => {
  const w = worldFrom(generateMap(7)); const g = createGame(w.map, w.nav);
  const shore = findShorePointInWater(w, 4); // helper: a point in the water at most 4 m from drivable land in the tank's region
  const r = orderMove(g, shore.x, shore.z);
  assert.equal(r.ok, true); assert.ok(speedAt(w.nav, r.dest.x, r.dest.z) > 0);
  assert.ok(Math.hypot(r.dest.x - shore.x, r.dest.z - shore.z) <= 8);
});
test('new orders while driving: no jump, arrives at the last one', () => {
  const g = flat(); const home = { x: g.tank.x, z: g.tank.z };
  orderMove(g, home.x + 70, home.z); run(g, 3);
  const x = g.tank.x, z = g.tank.z;
  for (let i = 0; i < 20; i++) orderMove(g, home.x + (i % 2) * 20, home.z + 20); // rapid taps
  assert.equal(g.tank.x, x); assert.equal(g.tank.z, z);
  orderMove(g, home.x, home.z); run(g, 60);
  assert.ok(Math.hypot(g.tank.x - home.x, g.tank.z - home.z) < 0.3);
});
test('an order to its own position changes nothing', () => {
  const g = flat(); assert.equal(orderMove(g, g.tank.x + 0.2, g.tank.z).ok, true);
  run(g, 1); assert.equal(g.tracks.count, 0);
});
test('tracks: one stamp per half metre, without a maximum', () => {
  const g = flat(); orderMove(g, g.tank.x + 70, g.tank.z); run(g, 60);
  const expected = 70 / TRACK_SPACING;
  assert.ok(g.tracks.count > expected * 0.9 && g.tracks.count < expected * 1.3);
  for (let i = 0; i < 400; i++) { orderMove(g, g.tank.x + (i % 2 ? -36 : 36), g.tank.z); run(g, 20); }
  assert.ok(g.tracks.count > 20000);
  assert.ok(g.tracks.data.length >= g.tracks.count * 4);
});
test('mud makes the tank dirty and it stays dirty', () => {
  const m = grassMap(); for (let d = 1; d <= 5; d++) for (const r of [5, 6, 7]) m.terrain[indexOf(m, 3 + d, r)] = TERRAIN.MUD;
  const w = worldFrom(m); const g = createGame(w.map, w.nav); const far = hexCenter(8, 6);
  orderMove(g, far.x, far.z); run(g, 90);
  assert.ok(g.tank.mud > 0.5 && g.tank.mud <= 1);
  assert.ok(g.tracks.data[(g.tracks.count - 20) * 4 + 3] === 1);
  const mud = g.tank.mud; const home = hexCenter(3, 6);
  orderMove(g, home.x, home.z); run(g, 90); assert.ok(g.tank.mud >= mud);
});
test('back from the background: bounded catch-up', () => {
  const g = flat(); const clock = createClock();
  orderMove(g, g.tank.x + 70, g.tank.z);
  clock.advance(g, 0.11); // three steps
  const x = g.tank.x; const alpha = clock.advance(g, 600); // ten minutes away
  assert.ok(g.tank.x - x <= 9 * SIM_DT * MAX_CATCHUP_STEPS + 1e-6);
  assert.ok(alpha >= 0 && alpha <= 1);
  assert.ok(Math.abs(g.time - (3 + MAX_CATCHUP_STEPS) * SIM_DT) < 1e-9);
});
```

- [ ] **Step 5: Run `npm test`.** Expected: FAIL.
- [ ] **Step 6: Write `game.js`.**
- [ ] **Step 7: Run `npm test`.** Expected: PASS.
- [ ] **Step 8: Commit:** `feat: navigation grid, free route finding and driving tank`.

### Task 7: De vorm van de wereld: hoogteraster en grondmenging

**Files:**
- Create: `src/world/heightfield.js`, `src/world/groundmap.js`, `tests/world.test.js`

**Interfaces:**
- Consumes: `hexmap.js`, `hex.js`, `rng.js`
- Produces (`heightfield.js`):
  - `HF_CELL`
  - `worldBounds(map) -> {minX, minZ, maxX, maxZ}`: alle vakjes plus 60 m zee eromheen, afgerond op `HF_CELL`
  - `buildHeightfield(map) -> Heightfield` met `{minX, minZ, cell, nx, nz, data: Float32Array, base: Float32Array}`; `data[iz * nx + ix]` is de hoogte op `(minX + ix * cell, minZ + iz * cell)`. `base` is hetzelfde oppervlak zonder glooiing en oneffenheid (alleen het gewogen gemiddelde van de vakjes); de navigatie meet daarop de helling, zodat een rotswand altijd dicht is en een helling van één niveau altijd open.
  - `sampleHeight(hf, x, z) -> number` (bilineair; buiten het raster -3)
  - `sampleNormal(hf, x, z) -> {x, y, z}` (genormaliseerd)
  - `raycastHeightfield(hf, origin, dir, maxDist) -> {x, y, z} | null`: eerste snijpunt van een straal met het terrein of met het water (y = 0), wat het eerst komt
- Produces (`groundmap.js`):
  - `buildGroundMap(map) -> {minX, minZ, texel: 1, width, height, data: Uint8Array}`: RGBA per vierkante meter over dezelfde `worldBounds`. R is aarde, G is modder, B is rots, A is zand; gras is wat overblijft tot 255.

Hoe hoogte uit de kaart volgt:

- Voor een punt: neem het vakje waar het in ligt en zijn zes buren. Elk telt mee met gewicht `(1 - min(d / HEX_SPACING, 1))²`, met `d` de afstand tot het midden van dat vakje. De hoogte is het gewogen gemiddelde van `elevationOf`. Dat is overal doorlopend, en in het midden van een vakje precies de hoogte van dat vakje.
- Tel daar glooiing bij op (doel R1): `(fbm(seed + 1, x / 30, z / 30, 2) - 0.5) * 2 * 0.6`, maal het gewogen aandeel gras, bos en zand.
- Tel daar oneffenheid bij op: `(fbm(seed, x / 9, z / 9) - 0.5) * 2 * A`, met `A` het op dezelfde manier gewogen gemiddelde van: zee 0, pad 0,1, modder 0,1, zand 0,15, gras 0,35, bos 0,5, rots 1,2.
- In moddervakjes ligt de grond 0,4 m lager, op dezelfde manier gewogen.

Hoe de menging volgt: verschuif het punt eerst met ruis (`fbm`, tot 3,5 m opzij, golflengte ongeveer 15 m), bepaal dan met dezelfde gewichten als hierboven het aandeel per ondergrond, en scherp aan (elk aandeel tot de derde macht, daarna normaliseren). Pad geeft aarde. Bos geeft 45% aarde en 55% gras. Zee geeft zand.

- [ ] **Step 1: Schrijf de falende tests:**

```js
const map = generateMap(7); const hf = buildHeightfield(map);
test('midden van een vakje ligt op de hoogte van dat vakje', () => {
  for (let row = 3; row < 47; row += 2) for (let col = 3; col < 77; col += 3) {
    const c = hexCenter(col, row);
    const t = terrainAt(map, col, row);
    const dip = t === TERRAIN.MUD ? 0.4 : 0;
    assert.ok(Math.abs(sampleHeight(hf, c.x, c.z) - (elevationOf(map, col, row) - dip)) < 1.6, `${col},${row}`);
  }
});
test('zee ligt onder water, land erboven', () => {
  for (let i = 0; i < map.terrain.length; i++) {
    const col = i % map.cols, row = (i / map.cols) | 0, c = hexCenter(col, row);
    const h = sampleHeight(hf, c.x, c.z);
    if (map.terrain[i] === TERRAIN.SEA) assert.ok(h < 0); else assert.ok(h > 0.3);
  }
});
test('het oppervlak is doorlopend: geen sprongen op vakjesgrenzen', () => {
  const b = worldBounds(map);
  for (let z = b.minZ + 1; z < b.maxZ - 1; z += 3.1) for (let x = b.minX + 1; x < b.maxX - 1; x += 0.5)
    assert.ok(Math.abs(sampleHeight(hf, x, z) - sampleHeight(hf, x + 0.5, z)) < 1.5);
});
test('straal van boven raakt het terrein op de juiste plek', () => {
  const c = hexCenter(map.bases[0].col, map.bases[0].row);
  const hit = raycastHeightfield(hf, { x: c.x, y: 200, z: c.z + 150 }, norm({ x: 0, y: -200, z: -150 }), 1000);
  assert.ok(Math.hypot(hit.x - c.x, hit.z - c.z) < 1.5);
  assert.ok(Math.abs(hit.y - sampleHeight(hf, hit.x, hit.z)) < 0.2);
  assert.equal(raycastHeightfield(hf, { x: c.x, y: 200, z: c.z }, { x: 0, y: 1, z: 0 }, 1000), null);
  const sea = raycastHeightfield(hf, { x: hf.minX + 10, y: 100, z: hf.minZ + 10 }, { x: 0, y: -1, z: 0 }, 1000);
  assert.ok(Math.abs(sea.y) < 1e-6);
});
test('grondmenging: het midden van een vakje toont zijn eigen ondergrond', () => {
  const gm = buildGroundMap(map);
  const at = (x, z, ch) => gm.data[(Math.round(z - gm.minZ) * gm.width + Math.round(x - gm.minX)) * 4 + ch];
  let checked = 0;
  for (let i = 0; i < map.terrain.length; i++) {
    const col = i % map.cols, row = (i / map.cols) | 0, c = hexCenter(col, row);
    const same = neighbors(col, row).every(n => terrainAt(map, n.col, n.row) === map.terrain[i]);
    if (!same) continue; checked++;
    if (map.terrain[i] === TERRAIN.MUD) assert.ok(at(c.x, c.z, 1) > 200);
    if (map.terrain[i] === TERRAIN.ROCK) assert.ok(at(c.x, c.z, 2) > 200);
    if (map.terrain[i] === TERRAIN.GRASS) assert.ok(at(c.x, c.z, 0) + at(c.x, c.z, 1) + at(c.x, c.z, 2) + at(c.x, c.z, 3) < 55);
  }
  assert.ok(checked > 200);
});
test('zelfde kaart geeft exact dezelfde wereld', () => {
  assert.deepEqual(buildHeightfield(generateMap(7)).data, hf.data);
});
```

- [ ] **Step 2: Draai `npm test`.** Verwacht: FAIL.
- [ ] **Step 3: Schrijf `heightfield.js` en `groundmap.js`.** De straal loopt in stappen van 2 m en verfijnt het snijpunt daarna door te halveren.
- [ ] **Step 4: Draai `npm test`.** Verwacht: PASS. Het bouwen van hoogteraster en menging samen duurt minder dan 1,5 seconde in Node.
- [ ] **Step 5: Commit:** `feat: hoogteraster en grondmenging uit de kaart`.

### Task 8: Oude spel weg, nieuwe pagina, kaal eiland met licht en camera

**Files:**
- Delete: de volledige inhoud van `src/main.js`, `style.css` en `index.html` (alle drie worden opnieuw geschreven)
- Create: `src/render/stage.js`, `src/render/camera_rig.js`, `src/render/terrain_view.js`, `src/input/gestures.js`, `tools/screenshot.sh`, `tests/gestures.test.js`
- Modify: `index.html`, `style.css`, `src/main.js`, `GAME_DESIGN.md`

**Interfaces:**
- Consumes: `generateMap`, `parseSeedParam`, `parseMap`, `buildHeightfield`, `buildGroundMap`, `worldBounds`, `raycastHeightfield`
- Produces:
  - `gestures.js`: `createGestures({onPan(dxPx, dyPx), onZoom(factor, xPx, yPx), onTap(xPx, yPx), onHover(xPx, yPx)}) -> {pointerDown(id, x, y, timeMs), pointerMove(id, x, y, timeMs), pointerUp(id, x, y, timeMs), pointerCancel(id), wheel(deltaY, x, y)}`. Een tik is: één aanwijzer, minder dan 10 beeldpunten verplaatst, korter dan 500 ms, en er is tijdens die aanraking nooit een tweede vinger geweest.
  - `stage.js`: `createStage(canvas) -> {renderer, scene, sun, setShadowFocus(center: {x,z}, radius), setHazeDistance(d), resize()}`
  - `camera_rig.js`: `createCameraRig(aspect, bounds) -> {camera, focus: {x, z}, viewWidth, setAspect(a), panByPixels(dx, dy, viewportW, viewportH), zoomAt(factor, groundPoint | null), screenRay(xPx, yPx, w, h) -> {origin, dir}, update()}`. `viewWidth` is de breedte in meters van wat er op de hoogte van het brandpunt in beeld is.
  - `terrain_view.js`: `createTerrainView(hf, groundMap, map) -> {group, material, uniforms}`

Vaste keuzes:

- Camera: perspectief met een verticale kijkhoek van 30 graden, 50 graden omlaag gekanteld, kijkend naar -Z.
- `viewWidth` staat standaard op 130. Kleinst 40. Grootst: zo veel als nodig is om de hele `worldBounds` van het land in beeld te krijgen bij de huidige beeldverhouding.
- Het brandpunt blijft binnen de omhullende rechthoek van het land.
- Zoomen houdt het punt onder de vingers of muis op zijn plek.
- Het grondoppervlak is verdeeld in stukken van 64 bij 64 meter (32 mazen), elk een eigen mesh met een eigen omhullende bol, zodat Three.js alleen tekent wat in beeld is.
- In deze taak kleurt het oppervlak nog met vlakke kleuren per ondergrond uit de grondmenging, zonder texturen. Kleuren (startwaarden, later bijstellen tegen het referentiebeeld): gras `#7a8f3a`, aarde `#a5814f`, modder `#4f3d2a`, rots `#8d8a84`, zand `#d4be8c`.
- Zon (doelen L1 en L2): richting naar de zon `normalize(0.62, 0.40, -0.67)`, dus laag en rechtsachter, zodat schaduwen naar linksonder in beeld vallen en twee tot drie keer zo lang zijn als het voorwerp hoog is. Kleur `#ffe0b0`, sterkte 2,6. Omgevingslicht: `HemisphereLight('#bcd4e6', '#6b5a3c', 0.9)`, zodat schaduw koeler is en de grond erin leesbaar blijft.
- Lucht: een verloop van `#d9d2bc` aan de horizon bij de zon naar `#8fb6d6` boven.
- Waas (doel L4): geen standaard `Fog`. Elke shader mengt op afstand naar een waaskleur die van de kijkrichting afhangt: bleek en warm (`#d9d2bc`) en dichter richting de zon, helder en dun van de zon af. Begin op 1,2 keer de camera-afstand, vol op 4 keer.
- Vignet (doel L6): een vaste laag over de pagina met een zacht donker verloop naar de hoeken, hoogstens 18% donker. Geen renderstap.
- Schaduw (doel L3): één schaduwkaart van 2048, `PCFSoftShadowMap`, met zachte randen. Het schaduwgebied volgt het brandpunt en is zo groot als wat in beeld is, begrensd op 500 m. Is er meer in beeld, dan gaan schaduwen uit.
- Pagina: `<html lang="en">`, titel `team-tanky`, `viewport-fit=cover`, `apple-mobile-web-app-capable`, `touch-action: none` op het canvas, en `gesturestart` tegengehouden zodat Safari de pagina niet zelf zoomt. Een knop voor schermvullend die alleen bestaat als `document.fullscreenEnabled` waar is. Staat het scherm rechtop, dan ligt er een laag over het beeld met de tekst `Rotate your device`.
- `?seed=` kiest het eiland. `?map=pad/naar/kaart.json` laadt een kaartbestand; mislukt dat, dan staat de foutmelding van `parseMap` in beeld en verschijnt er geen eiland.
- `?view=overview` begint helemaal uitgezoomd. `?view=x,z,breedte` begint op dat brandpunt. Voor schermafbeeldingen.
- `tools/screenshot.sh <query> <uitvoer.png>` start Chrome zonder venster op `http://localhost:8080/?<query>` met een venster van 1600 bij 900 en schrijft naar `shots/`. Chrome staat op `/Applications/Google Chrome.app/Contents/MacOS/Google Chrome`; gebruik `--headless=new --screenshot=… --window-size=1600,900 --virtual-time-budget=8000 --enable-unsafe-swiftshader`.
- `GAME_DESIGN.md` krijgt bovenaan: `> **Verouderd.** Dit beschrijft het eerste concept (één bully tegen een team). Het huidige ontwerp staat in docs/superpowers/specs/. De ideeën over dekking en camouflage kunnen later nog van pas komen.`

- [ ] **Step 1: Schrijf de falende tests voor gebaren:**

```js
function rec() { const log = []; return { log, g: createGestures({
  onPan: (dx, dy) => log.push(['pan', dx, dy]), onZoom: (f) => log.push(['zoom', f]),
  onTap: (x, y) => log.push(['tap', x, y]), onHover: () => {} }) }; }
test('korte aanraking zonder beweging is een tik', () => {
  const { log, g } = rec(); g.pointerDown(1, 100, 100, 0); g.pointerUp(1, 102, 101, 120);
  assert.deepEqual(log, [['tap', 102, 101]]);
});
test('slepen is schuiven en nooit een tik', () => {
  const { log, g } = rec(); g.pointerDown(1, 100, 100, 0); g.pointerMove(1, 140, 100, 50); g.pointerUp(1, 140, 100, 90);
  assert.ok(log.some(e => e[0] === 'pan')); assert.ok(!log.some(e => e[0] === 'tap'));
});
test('lang vasthouden is geen tik', () => {
  const { log, g } = rec(); g.pointerDown(1, 100, 100, 0); g.pointerUp(1, 100, 100, 800);
  assert.deepEqual(log, []);
});
test('knijpen zoomt en geeft na afloop geen tik', () => {
  const { log, g } = rec();
  g.pointerDown(1, 100, 100, 0); g.pointerDown(2, 200, 100, 10);
  g.pointerMove(2, 300, 100, 50);
  g.pointerUp(2, 300, 100, 60); g.pointerUp(1, 100, 100, 70);
  const z = log.filter(e => e[0] === 'zoom');
  assert.ok(z.length > 0 && z.every(e => e[1] > 1));
  assert.ok(!log.some(e => e[0] === 'tap'));
});
test('afgebroken aanraking laat geen toestand achter', () => {
  const { log, g } = rec(); g.pointerDown(1, 100, 100, 0); g.pointerCancel(1);
  g.pointerDown(2, 50, 50, 1000); g.pointerUp(2, 50, 50, 1100);
  assert.deepEqual(log, [['tap', 50, 50]]);
});
```

- [ ] **Step 2: Draai `npm test`.** Verwacht: FAIL.
- [ ] **Step 3: Schrijf `gestures.js`** en draai `npm test`. Verwacht: PASS.
- [ ] **Step 4: Verwijder het oude spel.** Leeg `src/main.js`, `index.html` en `style.css`, en zet de melding in `GAME_DESIGN.md`.
- [ ] **Step 5: Schrijf de pagina, `stage.js`, `camera_rig.js`, `terrain_view.js`, `tools/screenshot.sh` en de nieuwe `main.js`** volgens de vaste keuzes.
- [ ] **Step 6: Controleer in beeld.** Start de webserver. Draai `tools/screenshot.sh "seed=7&view=overview" overzicht.png` en `tools/screenshot.sh "seed=7" standaard.png` en bekijk beide. Verwacht: een langgerekt eiland met gekleurde ondergronden en zichtbaar reliëf met schaduw; in het standaardbeeld nergens een zeshoek in het reliëf of in de kleurgrenzen te herkennen. Draai ook `seed=8`: een ander eiland.
- [ ] **Step 7: Controleer de foutpaden in de browser:** `?seed=abc` geeft een eiland; `?map=bestaat-niet.json` geeft een melding en geen eiland.
- [ ] **Step 8: Commit:** `feat: nieuw begin, kaal eiland met licht, schaduw en camera` (dit verwijdert het oude spel).

### Task 9: Bomen en rotsen: modellen uit Blender

**Files:**
- Create: `tools/blender/make_props.py`, `assets/models/*.glb` (uitvoer), `vendor/addons/loaders/GLTFLoader.js`, `vendor/addons/utils/BufferGeometryUtils.js`
- Modify: `index.html` (importmap)

**Interfaces:**
- Produces: per soort twee bestanden, `assets/models/<kind>.glb` en `assets/models/<kind>_far.glb`, voor de soorten `pine_a`, `pine_b`, `pine_c`, `pine_d`, `pine_e`, `shrub_a`, `shrub_b`, `rock_a`, `rock_b`, `rock_c`, `stone_a`, `stone_b`. Daarnaast `tuft_a.glb` en `tuft_b.glb`.

Eisen aan elk model:

- Eén mesh, één materiaal, kleur per hoekpunt (attribuut `COLOR_0`), geen texturen, vlakke facetten.
- Y omhoog, de voet op y = 0 in het midden, afmetingen in meters.
- Naaldbomen (doelen T1 tot en met T4, T6): 15 m hoog bij schaal 1 (het spel schaalt van 0,8 tot 1,2). De kroon bestaat uit acht tot veertien losse, hoekige, onregelmatige plukken naalden met gaten ertussen, nooit uit gestapelde kegels of één bol. `pine_a`, `pine_b` en `pine_c` zijn spitse dennen met plukken in lagen; `pine_d` en `pine_e` zijn bredere dennen met een ronde, open kroon. De stam is dun, donker (`#3a2c22`) en over een kwart tot een derde van de hoogte zichtbaar; bij twee varianten staat hij licht scheef.
- Kleur in de hoekpunten gebakken: elke pluk loopt van `#4f6a34` bovenop naar `#2f4426` aan de onderkant, en de onderste hoekpunten van stam en kroon zijn 30% donkerder (doel L5).
- Struiken: 1 tot 2 m, rond en laag, `#51682f`.
- Rotsen (doelen K1 en K2): `rock_*` zijn 6 m hoog bij schaal 1 (geschaald 0,5 tot 1,7). Elke rotspartij is een stapel van vier tot negen afgeronde, gefacetteerde keien van verschillende grootte die tegen elkaar leunen, breder dan hoog, en steekt 0,8 m onder y = 0 door zodat hij op hellingen niet zweeft. `stone_*` zijn losse keien van 0,8 m. Kleur in de hoekpunten gebakken: koel grijs `#9a9690`, bovenvlakken warmer (`#a89c86`), en spleten tussen de keien en de voet 35% donkerder.
- Driehoeken, dichtbij en veraf: naaldboom hoogstens 520 en 60, struik 90 en 20, rots 360 en 48, steen 40 en 12.
- Ook `tuft_a` en `tuft_b`: een pol lang gras van 0,5 m uit drie tot vijf smalle, omgebogen vlakken, `#b0a85a`, hoogstens 16 driehoeken, zonder versie voor veraf.
- Built for breaking (required by `docs/superpowers/specs/2026-12-01-destruction-design.md`, so the models do not have to be rebuilt in step 2):
  - Every pine GLB holds two meshes, `stump` (the lowest 1.2 to 1.8 m of the trunk) and `upper` (the rest of the trunk and the crown). The origin of `upper` is the break point, so it can hinge there when the tree falls. In step 1 the two are drawn together and look like one tree.
  - Both parts end in a jagged, splintered break surface of pale wood (`#d8c08a`) that sits inside the trunk and is invisible while the tree is whole.
  - Every vertex carries a float attribute `_PART`: 0 for trunk, 1 to 14 for the clumps of the crown (one number per clump), 15 for the break surface. The far version has the same attribute with clumps merged into at most four numbers.
  - Every rock formation carries `_PART` per boulder (1 to 9). There are two extra models, `rubble_a` and `rubble_b`: a low field of 20 to 30 mixed stones spread over a 6 m circle, at most 260 triangles.
  - `props_view` in Task 10 must keep `_PART` in its geometry and reserve one per-instance float (`aPartMask`, all parts visible in step 1). Nothing in step 1 uses it yet.
- Het script is deterministisch: vaste seed per soort, dus opnieuw draaien geeft dezelfde bestanden.

- [ ] **Step 1: Haal de laadcode binnen** uit dezelfde Three.js-versie: `https://unpkg.com/three@0.160.0/examples/jsm/loaders/GLTFLoader.js` naar `vendor/addons/loaders/` en `https://unpkg.com/three@0.160.0/examples/jsm/utils/BufferGeometryUtils.js` naar `vendor/addons/utils/`. Voeg aan de importmap toe: `"three/addons/": "./vendor/addons/"`.
- [ ] **Step 2: Schrijf `make_props.py`.** Het script bouwt elke soort, exporteert de twee GLB-bestanden, en rendert per soort een controlebeeld naar `shots/props/<kind>.png` (schuin van boven, met een zon van opzij). Aan het eind drukt het per bestand het aantal driehoeken en de hoogte af.
- [ ] **Step 3: Draai het:** `/Applications/Blender.app/Contents/MacOS/Blender --background --python tools/blender/make_props.py`. Verwacht: achtentwintig GLB-bestanden (inclusief `rubble_a` en `rubble_b`), en in de uitvoer geen soort boven zijn maximum.
- [ ] **Step 4: Bekijk de controlebeelden** naast het referentiebeeld. Loop de doelen T1 tot en met T4, K1 en K2 één voor één langs, en de lijst "What to avoid". Leg een controlebeeld van een groepje van zeven bomen en een rotspartij naast een uitsnede van het board. Pas het script aan en draai opnieuw tot dat klopt.
- [ ] **Step 5: Commit:** `feat: bomen, struiken en rotsen uit Blender`.

### Task 10: Bomen en rotsen plaatsen en tekenen

**Files:**
- Create: `src/world/scatter.js`, `src/render/props_view.js`, `tests/scatter.test.js`
- Modify: `src/main.js`

**Interfaces:**
- Consumes: `HexMap`, `Heightfield`, `sampleHeight`, `NavGrid`, `blockCircle`, `relabelRegions`, `TANK_RADIUS`, de GLB-bestanden uit Task 9
- Produces:
  - `scatterProps(map, hf) -> Prop[]` met `Prop = {id, kind, col, row, x, y, z, rot, scale, radius, blocks}`. `id` is de plek in de lijst. `radius` is de straal van het obstakel in meters na schalen (stam van een boom 0,5; struik 0,7; rots de straal van de voet). `blocks` is waar voor bomen, struiken en rotsen en onwaar voor losse stenen.
  - `applyObstacles(nav, props)` (in `src/world/navgrid.js`): `blockCircle` met `radius + TANK_RADIUS` voor elk voorwerp dat blokkeert, daarna `relabelRegions`. A tank can therefore drive between loose trees, and a dense forest stops it.
  - `PROP_KINDS: string[]`
  - `createPropsView(props, bounds) -> Promise<{group, setHidden(id, hidden: boolean), update(camera)}>`

Plaatsingsregels:

- Bosvakje: vijf tot acht naaldbomen binnen 5,5 m van het midden, onderling minstens 2,5 m uit elkaar, plus nul tot twee struiken. Een bosgroep kiest per groep één overheersende familie (spits of breed). Bomen in vakjes midden in een groep zijn groter (schaal 1,0 tot 1,2) dan aan de rand (0,8 tot 1,0), en randvakjes krijgen struiken aan de buitenkant (doel T5).
- Elke boom krijgt een eigen tint: helderheid 0,85 tot 1,1 en een kleine verschuiving naar geel of blauw, als kleur per instantie (doel T4).
- Rotsvakje: één tot drie `rock_*` binnen 3,5 m van het midden, samen niet buiten 5,5 m van het midden, met drie tot acht losse stenen eromheen (doel K4). Grenst het vakje aan zee, dan liggen er één of twee keien in het ondiepe water ernaast (doel K5); dit is de enige uitzondering op de regel dat niets in zee staat.
- Rotswand (twee landburen met twee of meer niveaus verschil): één of twee `rock_*` op de gedeelde rand, half in de helling.
- Open terrain (targets C1, T5, K4): loose trees, bushes in clusters of two to five, and stones, placed anywhere by a coarse density noise so they gather near forest and rock and leave other areas open. No pattern tied to the hexes. More on grass than on sand; only stones on trails and mud. Nothing within distance 3 of a base.
- Guarantee for the generator's rules: after placement, remove every blocking prop outside forest and rock hexes that lies closer than `radius + TANK_RADIUS + 0.6` to the straight line between the centres of two hexes that `canCross` allows. Every crossing the hex map allows therefore stays drivable.
- Elk voorwerp krijgt een eigen draaiing en schaal uit `hash2` van seed en vakje.

Tekenen: de wereld is verdeeld in stukken van 128 bij 128 meter. Per stuk en per soort één `InstancedMesh` met een eigen omhullende bol (voor een boom twee: `stump` en `upper`). The geometry keeps the `_PART` attribute and every instance has an `aPartMask` float, set to "all visible"; step 2 uses these to strip clumps from single trees. `update(camera)` wisselt per stuk tussen het model voor dichtbij en dat voor veraf: veraf als het stuk verder dan 350 m van de camera ligt. Alles werpt schaduw; alleen de grond ontvangt schaduw. `setHidden` zet de schaal van één instantie op nul; dat is de voorbereiding op omvallende bomen.

- [ ] **Step 1: Schrijf de falende tests:**

```js
const map = generateMap(7), hf = buildHeightfield(map), props = scatterProps(map, hf);
test('zelfde kaart geeft dezelfde plaatsing, met oplopende ids', () => {
  assert.deepEqual(scatterProps(map, hf), props);
  props.forEach((p, i) => assert.equal(p.id, i));
});
test('elk bosvakje heeft vijf tot acht naaldbomen', () => {
  for (let i = 0; i < map.terrain.length; i++) if (map.terrain[i] === TERRAIN.FOREST) {
    const n = props.filter(p => p.col === i % map.cols && p.row === ((i / map.cols) | 0) && p.kind.startsWith('pine')).length;
    assert.ok(n >= 5 && n <= 8);
  }
});
test('niets zweeft; alleen keien bij een rotskust staan in het water', () => {
  for (const p of props) {
    assert.ok(Math.abs(p.y - sampleHeight(hf, p.x, p.z)) < 0.01);
    if (p.y > 0) continue;
    assert.ok(p.kind.startsWith('stone') || p.kind.startsWith('rock'));
    assert.ok(p.y > -1.5);
    assert.ok(neighbors(p.col, p.row).some(n => terrainAt(map, n.col, n.row) === TERRAIN.ROCK) || terrainAt(map, p.col, p.row) === TERRAIN.ROCK);
  }
});
test('with obstacles, every crossing the hex map allows can still be driven', () => {
  const nav = buildNavGrid(map, hf, buildGroundMap(map)); applyObstacles(nav, props);
  forEachNeighbourPair(map, (a, b) => {
    if (canCross(map, a, b)) assert.ok(segmentClear(nav, hexCenter(a.col, a.row), hexCenter(b.col, b.row)), `${a.col},${a.row}`);
  });
  const p = findNavPath(nav, hexCenter(map.bases[0].col, map.bases[0].row), hexCenter(map.bases[1].col, map.bases[1].row));
  assert.ok(p);
});
test('a dense forest stops the tank, loose trees do not', () => {
  const nav = buildNavGrid(map, hf, buildGroundMap(map)); applyObstacles(nav, props);
  let inner = 0;
  for (let i = 0; i < map.terrain.length; i++) {
    const a = { col: i % map.cols, row: (i / map.cols) | 0 };
    if (map.terrain[i] !== TERRAIN.FOREST || !neighbors(a.col, a.row).every(n => terrainAt(map, n.col, n.row) === TERRAIN.FOREST)) continue;
    inner++; const c = hexCenter(a.col, a.row);
    assert.equal(findNavPath(nav, hexCenter(map.bases[0].col, map.bases[0].row), c), null);
  }
  assert.ok(inner > 0);
});
test('open terrain has bushes in clusters and no hex pattern', () => {
  const shrubs = props.filter(p => p.kind.startsWith('shrub') && terrainAt(map, p.col, p.row) === TERRAIN.GRASS);
  assert.ok(shrubs.length > 150);
  // decoration is not tied to hex corners or centres: distances to the own hex centre are spread out
  const d = shrubs.map(p => { const c = hexCenter(p.col, p.row); return Math.hypot(p.x - c.x, p.z - c.z); });
  assert.ok(d.filter(v => v < 3).length > shrubs.length * 0.1);
  assert.ok(d.filter(v => v > 5).length > shrubs.length * 0.1);
});
test('basisterreinen zijn leeg', () => {
  for (const base of map.bases) for (const p of props) assert.ok(hexDistance(base, p) > 3);
});
test('aantallen blijven binnen wat een telefoon aankan', () => {
  assert.ok(props.length > 1500 && props.length < 12000);
});
```

  `forEachNeighbourPair` is een hulpfunctie in het testbestand.

- [ ] **Step 2: Draai `npm test`.** Verwacht: FAIL.
- [ ] **Step 3: Schrijf `scatter.js`** en draai `npm test`. Verwacht: PASS.
- [ ] **Step 4: Schrijf `props_view.js`** en sluit het aan in `main.js`. Ontbreekt een modelbestand, dan komt er een melding in de console en verschijnt de rest van de wereld gewoon.
- [ ] **Step 5: Controleer in beeld** met `tools/screenshot.sh "seed=7" bomen.png` en `"seed=7&view=overview" bomen-ver.png`. Verwacht: bos in groepen met lange schaduwen op de grond, rotspartijen, rotsen langs steile wanden; van veraf geen zichtbare sprong tussen de twee detailniveaus.
- [ ] **Step 6: Commit:** `feat: bomen en rotsen geplaatst en getekend als instanties`.

### Task 11: Teller, aanpasbare resolutie en de eerste meting op de telefoons

**Files:**
- Create: `src/render/adaptive.js`, `src/ui/debug_panel.js`, `tests/adaptive.test.js`
- Modify: `src/main.js`, `README.md`

**Interfaces:**
- Produces:
  - `createAdaptiveResolution({min = 1, max, start}) -> {ratio, sample(frameMs) -> number | null}`. `sample` geeft een nieuwe verhouding terug als die verandert, anders `null`.
  - `createDebugPanel({onToggleHexes, onToggleBlocked, onDownloadMap}) -> {setStats({fps, ratio, drawCalls, triangles})}`

Regels voor de resolutie: begin op `min(devicePixelRatio, 2)`. Beoordeel per venster van 60 beelden het gemiddelde. Boven 33 ms: een stap van 0,25 omlaag, nooit onder `min`. Onder 20 ms in drie vensters achter elkaar: een stap van 0,25 omhoog, nooit boven `max`. Een enkel beeld van meer dan 250 ms telt niet mee (terug uit de achtergrond).

- [ ] **Step 1: Schrijf de falende tests:**

```js
const feed = (a, ms, n) => { let last = null; for (let i = 0; i < n; i++) last = a.sample(ms) ?? last; return last; };
test('zakt bij trage beelden, maar nooit onder 1', () => {
  const a = createAdaptiveResolution({ min: 1, max: 2, start: 2 });
  feed(a, 45, 60); assert.equal(a.ratio, 1.75);
  feed(a, 45, 6000); assert.equal(a.ratio, 1);
});
test('stijgt pas na drie snelle vensters, nooit boven max', () => {
  const a = createAdaptiveResolution({ min: 1, max: 2, start: 1 });
  feed(a, 12, 120); assert.equal(a.ratio, 1);
  feed(a, 12, 60); assert.equal(a.ratio, 1.25);
  feed(a, 12, 6000); assert.equal(a.ratio, 2);
});
test('blijft staan tussen 20 en 33 ms', () => {
  const a = createAdaptiveResolution({ min: 1, max: 2, start: 1.5 });
  assert.equal(feed(a, 25, 600), null); assert.equal(a.ratio, 1.5);
});
test('een hapering van een seconde telt niet mee', () => {
  const a = createAdaptiveResolution({ min: 1, max: 2, start: 2 });
  for (let i = 0; i < 59; i++) a.sample(16); a.sample(1000);
  assert.equal(a.ratio, 2);
});
```

- [ ] **Step 2: Draai `npm test`.** Verwacht: FAIL. **Step 3: Schrijf `adaptive.js`.** **Step 4: Draai `npm test`.** Verwacht: PASS.
- [ ] **Step 5: Schrijf `debug_panel.js`.** Het paneel verschijnt alleen bij `?debug`: beelden per seconde, pixelverhouding, aantal tekenopdrachten en driehoeken, een knop `Download map` (schrijft `serializeMap` naar een bestand `island-<seed>.json`), and two switches, `Hexes` and `Blocked ground` (they do something from Task 14 on). The choices are remembered in `localStorage`; the page also works when `localStorage` is unavailable.
- [ ] **Step 6: Herschrijf `README.md`** voor het nieuwe spel: wat het is, hoe je het start (`python3 -m http.server 8080 --bind 0.0.0.0`), hoe je het op een telefoon in hetzelfde netwerk opent (het adres van de Mac uit `ipconfig getifaddr en0`, poort 8080), de adresbalkopties (`seed`, `map`, `debug`, `view`), hoe je de tests draait en hoe je de modellen opnieuw genereert.
- [ ] **Step 7: Commit:** `feat: teller, aanpasbare resolutie en nieuwe README`.
- [ ] **Step 8: MEETPUNT, wacht op de eigenaar.** Vraag de eigenaar om op de OnePlus 7 en de iPhone 16 `http://<adres-van-de-mac>:8080/?debug` te openen en per toestel door te geven: beelden per seconde en pixelverhouding in het standaardbeeld, tijdens schuiven, en helemaal uitgezoomd. Ga pas verder met Task 12 als die getallen er zijn.
  - Minstens 30 op de OnePlus bij verhouding 1 of hoger: ga door.
  - Lager: verlaag eerst in deze volgorde en meet opnieuw: schaduwkaart naar 1024, de afstand voor het verre model naar 200 m, de maaswijdte van stukken ver van de camera naar 4 m, het aantal bomen per bosvakje. Leg vast wat er veranderd is.

### Task 12: Grondtexturen

**Files:**
- Create: `art/prompts/ground-textures.md`, `tools/blender/make_tileable.py`, `src/render/ground_textures.js`, `assets/textures/*.jpg`
- Modify: `src/render/terrain_view.js`

**Interfaces:**
- Produces: `loadGroundTextures(renderer) -> Promise<{grass, earth, mud, rock, sand}>` (elk een `THREE.Texture` met herhaling en mipmaps). Ontbreekt een bestand, dan komt er een gegenereerde noodtextuur voor in de plaats (ruis in de kleur uit Task 8) en een melding in de console.

- [ ] **Step 1: Schrijf `art/prompts/ground-textures.md`** met vijf volledige, op zichzelf staande prompts in het Engels (gras, kale aarde, modder, rots, zand), elk met dezelfde vaste eisen: recht van boven gezien, vlak en gelijkmatig belicht zonder schaduwen of lichtrichting, naadloos herhalend, vierkant, geen voorwerpen of horizon, geschilderd en vereenvoudigd in de stijl van het referentiebeeld (dat de eigenaar meestuurt), met zichtbare penseelvormen op de schaal van een tank en zonder fotografische ruis (doel G6), en een oppervlak van ongeveer 8 bij 8 meter. Vraag gras in twee versies (geelolijf en dieper groen) en aarde met kleine steentjes. Zet erbij hoe de bestanden moeten heten (`grass`, `earth`, `mud`, `rock`, `sand`) en dat ze in `art/textures-src/` komen.
- [ ] **Step 2: Geef de prompts aan de eigenaar** en bouw ondertussen door op de noodtexturen.
- [ ] **Step 3: Schrijf `make_tileable.py`:** `Blender --background --python tools/blender/make_tileable.py -- <in> <uit.jpg>` schaalt naar 1024 bij 1024, verschuift het beeld een half formaat, mengt de naden weg met een zacht masker, en haalt grote helderheidsverschillen eruit (trek een sterk vervaagde versie van het beeld af), zodat herhaling niet als vlekkenpatroon opvalt. Schrijft JPEG op kwaliteit 88 naar `assets/textures/`.
- [ ] **Step 4: Schrijf `ground_textures.js`** en breid de shader in `terrain_view.js` uit:
  - Elke textuur ligt op 8 m per herhaling. Elke textuur wordt twee keer gelezen, de tweede keer 2,7 keer zo groot en 37 graden gedraaid; een grove ruis mengt de twee, zodat herhaling niet opvalt.
  - De vijf texturen worden gemengd met de gewichten uit de grondmenging. Op de overgang wint de textuur die daar het lichtst is (menging op helderheid), zodat grenzen rafelig zijn en niet wollig.
  - Lappendeken (doel G1): binnen gras komt kale aarde door in onregelmatige vlekken van 3 tot 20 m, uit twee lagen ruis, tot ongeveer een derde van het open land. Gras zelf varieert van geelolijf `#9a9548` tot dieper groen `#6f7d38`.
  - Hellingen (doelen G5 en R3): vanaf ongeveer 18 graden neemt kale aarde toe; op de steilste stukken van een grashelling verschijnen korte, donkerdere aarden randen. Steiler dan ongeveer 40 graden komt rots, ongeacht de ondergrond. Dat tekent de rotswanden, en op grote rotspartijen laat het gras over de bovenkant lopen (doel K3).
  - Paden (doel G3): de rand van een pad rafelt met ruis, de breedte wisselt, en gras kruipt er van opzij in.
  - Modder en plassen (doelen G4 en R4): modder is donker (`#5a4a3a`) en nat. Waar het moddergewicht hoog is en de grond het laagst, ligt een plas: vlak, met een scherpe grillige omtrek, in de kleur van de lucht (`#8f9aa3`), sterker onder een vlakke kijkhoek, en met felle glinstering naar de zon.
  - Natte kust (doel S1): zand wordt binnen 1,2 m boven het water donker en nat (`#6b5a45`).
  - Voet van bomen en rotsen (doel L5): een textuur van één beeldpunt per meter met een zachte donkere vlek onder elk voorwerp, uit de plaatsingslijst gebakken, maakt de grond daar tot 35% donkerder.
  - Een heel grove kleurvariatie over het eiland (tot 8% lichter of donkerder, warmer of koeler) breekt grote vlakken.
- [ ] **Step 5: Controleer in beeld** met de noodtexturen: `tools/screenshot.sh "seed=7" grond.png`. Loop de doelen G1 tot en met G6, R3, R4 en L5 één voor één langs naast het referentiebeeld. Verwacht ook: overgangen die niet de vakjesrand volgen.
- [ ] **Step 6: Zodra de eigenaar de beelden heeft aangeleverd:** draai `make_tileable.py` voor alle vijf, bekijk elk resultaat vier keer naast elkaar gelegd op naden, en maak opnieuw de schermafbeelding. Is een textuur niet bruikbaar (zichtbare naad, schaduwen, te fotografisch), vraag dan met een aangescherpte prompt om een nieuwe.
- [ ] **Step 7: Commit:** `feat: geschilderde grondtexturen met zachte overgangen`.

### Task 13: Lage begroeiing: graspollen en stenen

**Files:**
- Create: `src/world/groundcover.js`, `src/render/groundcover_view.js`, `tests/groundcover.test.js`
- Modify: `src/main.js`

**Interfaces:**
- Consumes: `HexMap`, `Heightfield`, `buildGroundMap`, `sampleHeight`, `sampleNormal`, `tuft_*.glb`, `stone_*.glb`
- Produces:
  - `COVER_CHUNK = 64`
  - `coverForChunk(map, hf, groundMap, cx, cz) -> Float32Array`: de begroeiing van het stuk van 64 bij 64 meter met stuknummer `(cx, cz)`, zes getallen per voorwerp: `x, y, z, rot, scale, kind` (`kind` 0 en 1 graspol, 2 en 3 steen)
  - `createGroundCoverView(map, hf, groundMap) -> Promise<{group, update(camera, viewWidth)}>`

Dit zijn de doelen C2, C3 en C4. Bushes (C1) are props from Task 10, because the tank has to drive around them. Lage begroeiing is alleen beeld: ze staat niet in de speltoestand, houdt de tank niet tegen en krijgt geen id; de tank rijdt eroverheen.

Regels:

- Per stuk worden kandidaatplekken getrokken uit `hash2` van seed en stuknummer, dus hetzelfde stuk geeft altijd hetzelfde resultaat, ongeacht de volgorde van opvragen.
- Graspollen: op gras, het dichtst langs de randen van aardevlekken en in geelolijf gras; ongeveer 6 per 100 m². Niet op pad, modder, zand of rots.
- Stenen: op aarde, pad en zand, en dicht bij rotsvakjes; ongeveer 1,5 per 100 m².
- Niets op een helling steiler dan 35 graden, niets onder y = 0,3, niets binnen afstand 3 van een basis.
- Tekenen: een stuk wordt pas opgebouwd als het in beeld komt, en weer vrijgegeven als het lang uit beeld is; er staan hoogstens 60 stukken tegelijk in het geheugen. Per stuk één `InstancedMesh` per soort. Geen schaduw van graspollen en stenen.
- Afstand: graspollen en stenen zijn zichtbaar tot een `viewWidth` van 220 en doven tussen 160 en 220 uit door te krimpen. Zo kost het overzicht niets.

- [ ] **Step 1: Schrijf de falende tests:**

```js
const map = generateMap(7), hf = buildHeightfield(map), gm = buildGroundMap(map);
const all = []; // alle stukken van het eiland
test('zelfde stuk geeft hetzelfde resultaat, in elke volgorde', () => {
  const a = coverForChunk(map, hf, gm, 5, 3); coverForChunk(map, hf, gm, 9, 9);
  assert.deepEqual(coverForChunk(map, hf, gm, 5, 3), a);
});
test('niets in zee, niets zwevend, niets op steile hellingen', () => {
  for (const c of items(all)) {
    assert.ok(c.y >= 0.3);
    assert.ok(Math.abs(c.y - sampleHeight(hf, c.x, c.z)) < 0.01);
    assert.ok(sampleNormal(hf, c.x, c.z).y > Math.cos(35 * Math.PI / 180));
  }
});
test('graspollen alleen op gras', () => {
  for (const c of items(all).filter(c => c.kind < 2)) {
    const h = worldToHex(c.x, c.z);
    assert.equal(terrainAt(map, h.col, h.row), TERRAIN.GRASS);
  }
});
test('dichtheid: genoeg detail, maar begrensd', () => {
  const landArea = [...map.terrain].filter(t => t !== TERRAIN.SEA).length * 127.3; // m2 per vakje
  const n = items(all).length;
  assert.ok(n / landArea > 0.02 && n / landArea < 0.09);
});
test('geen leeg open terrein', () => {
  // elk vierkant van 20 bij 20 m dat volledig in gras- of aardevakjes ligt, bevat minstens drie voorwerpen
});
```

  `items` zet de getallenrijen om in voorwerpen. Werk de test met alleen een beschrijving uit volgens die beschrijving.

- [ ] **Step 2: Draai `npm test`.** Verwacht: FAIL.
- [ ] **Step 3: Schrijf `groundcover.js`** en draai `npm test`. Verwacht: PASS, en het opbouwen van één stuk duurt minder dan 4 ms.
- [ ] **Step 4: Schrijf `groundcover_view.js`** en sluit het aan. Bouw hoogstens twee nieuwe stukken per beeld op, zodat schuiven niet hapert.
- [ ] **Step 5: Controleer in beeld** in het standaardbeeld en van dichtbij: doelen C1 tot en met C4 naast het referentiebeeld, geen zichtbaar patroon, geen plotseling verschijnen tijdens schuiven of zoomen.
- [ ] **Step 6: Meet opnieuw** met `?debug` in de browser en vraag de eigenaar om de beelden per seconde op de OnePlus 7 in het standaardbeeld en tijdens schuiven. Onder de 30: verlaag eerst de dichtheid van graspollen.
- [ ] **Step 7: Commit:** `feat: ground cover of grass tufts and stones`.

### Task 14: The sea, and a debug overlay

**Files:**
- Create: `src/render/water_view.js`
- Modify: `src/render/terrain_view.js`, `src/main.js`

**Interfaces:**
- Produces:
  - `createWaterView(hf, sunDir) -> {mesh, update(timeSeconds)}`
  - on `terrain_view`: `setDebugOverlay({hexes: boolean, blocked: boolean})` and `setNavGrid(nav)`

Fixed choices:

- **Sea (targets S2 to S5):** one plane at y = 0 that runs far beyond the world into the haze. The shader reads the depth and the distance to the shore from a texture baked from the heightfield.
  - Colour: deep water is a muted blue `#3f6f8f`; in the first 2 m of depth it turns greener and lighter (`#5f9a9a`) and the seabed shows through.
  - Surf: three to four broken white foam lines parallel to the shore that move slowly towards it and fade there, plus a ragged foam edge at the waterline and around boulders in the water.
  - Waves: a fine directional wave pattern over the whole sea from two moving layers, visible in colour and in gloss.
  - Sun: towards the sun the water sparkles and washes out into the pale haze of L4.
  - No reflection of the world, no refraction.
- **No grid in play.** Nothing in the normal picture shows the hexes.
- **Debug overlay (only with `?debug`):** two switches in the debug panel.
  - `Hexes`: thin lines along the hex borders, drawn in the terrain shader from the world position so they follow the terrain, with a soft inner band per hex in the colour of its terrain type. The type per hex comes from a texture of 80 by 50 texels.
  - `Blocked ground`: a red tint over every blocked navigation cell, from a texture of the navigation grid that is uploaded again when the grid changes.
- Both are off by default and cost nothing when off.

- [ ] **Step 1: Write `water_view.js`** and connect it.
- [ ] **Step 2: Add the two debug overlays** to the terrain shader and connect the switches.
- [ ] **Step 3: Check on screen:** `"seed=7"` and `"seed=7&view=overview"` for targets S1 to S5 next to the reference; `"seed=7&debug&overlay=hexes,blocked"` (add that URL option) to check that hex lines sit where the terrain changes, that cliffs, water, rocks and trees are red, and that slopes of one level are not.
- [ ] **Step 4: Commit:** `feat: sea with surf, waves and sun glint; debug overlay for hexes and blocked ground`.

### Task 15: De tank in beeld, tikken om vrij te rijden

**Files:**
- Create: `src/render/tank_view.js`, `src/render/overlay_view.js`
- Modify: `src/main.js`

**Interfaces:**
- Consumes: `buildNavGrid`, `applyObstacles`, `createGame`, `orderMove`, `createClock`, `raycastHeightfield`, `sampleHeight`
- Produces:
  - `createTankView() -> {group, update(pose: {x, z, heading}, hf, mud)}`
  - `createOverlayView(hf) -> {group, setRoute(points | null), flashReject(point), update(dtSeconds)}`

Vaste keuzes:

- **Tank:** romp (7 bij 3,4 bij 1,1), toren, loop naar voren, twee rupsen. Kleur `#c8452c` (rood-oranje), rupsen bijna zwart. In het referentiebeeld is de tank olijfgroen en valt hij weg tegen het gras; het ontwerp vraagt daarom bewust een afstekende kleur. Hij werpt een lange schaduw en staat op de grond zonder te zweven (doel P5).
- **Hoogte en helling:** de tank staat op de gemiddelde hoogte van vier punten onder de hoeken van de rupsen en helt mee met die vier punten.
- **Modder:** het materiaal van romp en rupsen mengt naar modderkleur `#4f3d2a` van onderaf: bij `mud` 0 niets, bij `mud` 1 tot 0,9 m hoogte, met een rafelige grens uit ruis.
- **Vloeiend:** het beeld tekent de tank tussen `tankPrev` en `tank` met de `alpha` van de klok.
- **Tap:** the ray through the tapped pixel gives a point on the terrain through `raycastHeightfield`; that point goes to `orderMove(game, x, z)`. `main.js` builds the navigation grid once at start: `buildNavGrid`, then `applyObstacles` with the props, then `createGame(map, nav)`.
- **Route:** a light line along the points still ahead of the tank, with a ring on the destination that `orderMove` returned (which can be up to 8 m from the tap). Everything lies 0.2 m above the terrain and follows it. No hexes are shown.
- **Rejection:** on `{ok: false}` a red ring at the tapped point shows for 0.4 seconds and fades. A tap in the sea shows it on the water.
- **Vindbaar van veraf:** boven een `viewWidth` van 300 staat er een lichte ring om de tank die op het scherm even groot blijft, zodat hij ook in het overzicht te vinden is.
- Bij het begin staat het brandpunt van de camera op de tank.

- [ ] **Step 1: Schrijf `tank_view.js` en `overlay_view.js`** en sluit ze met de klok en de gebaren aan in `main.js`.
- [ ] **Step 2: Controleer in beeld.** Voeg de adresbalkoptie `?goto=x,z` toe (wereldpunt in meters), die bij het laden één opdracht geeft, en `?t=seconden`, die de spelregels zoveel seconden vooruit draait voor het eerste beeld. Maak `tools/screenshot.sh "seed=7&goto=<punt 70 m verder>&t=4" drive.png`. Verwacht: de tank onderweg, schuin op de helling, met de route voor zich.
- [ ] **Step 3: Check by hand in the browser:** a tap steers to exactly that point; a drag pans without steering; a tap just inside the water or on a rock sends the tank to the nearest drivable point; a tap far out at sea or in the middle of a dense forest gives the red ring; a new tap while driving changes the route without a jump; the tank drives between loose trees and around bushes and rocks.
- [ ] **Step 4: Commit:** `feat: tank on screen, tap a point to drive there, route and rejection`.

### Task 16: Sporen

**Files:**
- Create: `src/render/wear_map.js`, `src/render/spray_view.js`
- Modify: `src/render/terrain_view.js`, `src/main.js`

**Interfaces:**
- Consumes: `game.tracks`, `worldBounds`
- Produces: `createWearMap(renderer, landBounds) -> {texture, texelsPerMeter, stampNew(tracks), restampAll(tracks)}`

Vaste keuzes:

- Eén rendertarget over de omhullende rechthoek van het land plus 10 m, met `texelsPerMeter = min(4, 4096 / breedteInMeters)`. Formaat `RG8`: R is spoor, G is nat spoor. De overige ruimte is voor schroeiplekken in een latere stap.
- `stampNew` tekent voor elke stempel die sinds de vorige aanroep in `game.tracks` is bijgekomen twee rechthoekjes (0,6 bij 0,7 m, op ±1,4 m van het midden, gedraaid naar de rijrichting) in het rendertarget, met een dwarsribbel als profiel. Het mengt met het maximum, zodat sporen over elkaar heen niet eindeloos donkerder worden. Niets wordt ooit gewist of zwakker.
- `restampAll` tekent het hele logboek opnieuw. Dat gebeurt als de browser de grafische context kwijt is geweest (`webglcontextrestored`).
- In de shader van de grond: op gras, aarde en zand maakt een spoor de grond 45% donkerder en mengt hij naar aardekleur, sterker dan in de boards. In modder is het spoor donkerder dan de modder en glanst het in de zon.
- Bij `viewWidth` boven 400 vervaagt het spoor op gras naar 30% en blijft het natte spoor volledig.
- Ribbels (doel P1): elk spoor is een band met een duidelijk dwarsribbelpatroon, met onaangeroerde grond tussen de twee banden.
- Nat spoor (doel P2): in modder staat water in de geulen dat glinstert naar de zon.
- Omgewoelde grond (doel P3): stempels van draaien op de plaats zijn 1,5 keer zo breed en rommeliger.
- Opspattende modder en stof (doel P4): `src/render/spray_view.js` tekent achter de rupsen hoogstens 120 deeltjes als één puntenwolk: bruine kluiten en spatten in modder, een lichte stofwolk op droge aarde, niets bij stilstand. De hoeveelheid volgt de snelheid. Dit is alleen beeld en staat niet in de speltoestand.
- De kosten per beeld hangen niet af van hoeveel sporen er liggen.

- [ ] **Step 1: Schrijf `wear_map.js`** en lees de textuur uit in de shader van de grond.
- [ ] **Step 2: Controleer in beeld:** `tools/screenshot.sh "seed=7&goto=<punt 100 m verder door modder>&t=30" tracks.png` in het standaardbeeld, en dezelfde met `view=<x>,<z>,45` van dichtbij. Verwacht: in het standaardbeeld een duidelijk spoor over gras; van dichtbij twee losse banen; in modder donker en glanzend. Loop P1 tot en met P5 langs naast het referentiebeeld.
- [ ] **Step 3: Controleer dat sporen de snelheid niet drukken.** Draai met `?debug&t=3600&goto=<andere basis>` en vergelijk het aantal beelden per seconde met een verse pagina.
- [ ] **Step 4: Commit:** `feat: blijvende rupssporen in een slijtagekaart`.

### Task 17: Vergelijken met het referentiebeeld en afmaken

**Files:**
- Modify: wat de vergelijking aanwijst (`stage.js`, `terrain_view.js`, `make_props.py`, `scatter.js`, `generator.js`), `src/sim/rng.js` (alleen `DEFAULT_SEED`), `README.md`

- [ ] **Step 1: Kies de standaardseed.** Maak overzichten van tien seeds en kies het eiland met de mooiste vorm en afwisseling. Zet die in `DEFAULT_SEED` en pas de tests aan die een vaste seed noemen als dat nodig is.
- [ ] **Step 2: Kies het vergelijkingsbeeld.** Zoek op dat eiland een plek met dezelfde ingrediënten als het referentiebeeld (kust, een groep bomen, een rotspartij, een modderige laagte) en leg de adresbalkopties vast in de README als "vergelijkingsbeeld".
- [ ] **Step 3: Leg de schermafbeelding naast `art/boards/r2-B-gestileerd-warm_REFERENTIE.jpeg`** en loop elk doel uit `2026-12-01-visual-targets.md` langs, van L1 tot en met P5, en de lijst "What to avoid". Noteer per doel: gehaald, bijna, of niet. Stel bij en herhaal tot alles gehaald is, of leg aan de eigenaar voor welk doel omwille van de snelheid is teruggebracht. Let daarnaast op:
  - Kleur en warmte van het zonlicht, lengte en richting van de schaduwen.
  - Kleuren van gras, aarde, modder, rots en zee.
  - Verhouding tussen tank, bomen en rotsen.
  - Rijkdom van de grond: geen grote egale vlakken.
  - De waas in de verte: licht, niet nevelig.
  - De tank steekt duidelijk af en zijn sporen zijn te volgen.
  - Nergens een zeshoek te herkennen in reliëf, grondkleur of plaatsing van bomen.
- [ ] **Step 4: Loop de lijst "Wat het niet mag worden" uit het ontwerp langs** met het vergelijkingsbeeld en het overzicht ernaast.
- [ ] **Step 5: Draai `npm test`.** Verwacht: PASS.
- [ ] **Step 6: Commit:** `feat: look bijgesteld tegen het referentiebeeld`.
- [ ] **Step 7: EINDMETING, door de eigenaar.** Vraag de eigenaar om op beide toestellen met `?debug` te melden: beelden per seconde in het standaardbeeld, tijdens schuiven en zoomen, en uitgezoomd; of tikken, slepen en knijpen goed voelen; en of het vergelijkingsbeeld naast het board goed genoeg is. De eigenaar heeft het laatste woord over de look. Verwerk wat terugkomt.
