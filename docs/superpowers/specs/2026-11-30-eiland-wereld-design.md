# Ontwerp: het eiland uit vakjes (stap 1 van het nieuwe spel)

Datum: 30 november 2026, herzien op 1 december 2026 (see the amendment below)

## Amendment, 1 December 2026: free driving, no grid in play

The owner decided that the hexes stay as the building block for levels but leave the game itself. This section overrides everything below that says otherwise; the affected sections are marked.

- **Hexes are level data only.** A level is still a map of hexes with a terrain type and a height level per hex. The generator and its rules (shape, base sites, trails, two routes, fairness) work on that map, and maps can still be saved, loaded and later edited hex by hex.
- **No grid in play.** The player never sees hexes. Hex lines exist only as a debug overlay behind `?debug`.
- **Free driving.** A tap sets a destination point anywhere on the island, not a hex. The tank finds the fastest way over a fine navigation grid (2 m cells) that follows from the landscape: the sea and deep water (a stream or gorge bed), slopes steeper than about 43 degrees, rock, trees, bushes and rock formations are closed; everything else is open, at the speed of the ground under the tank. Shallow standing water away from the sea (the mud pools of a mire) is open but slow, at most 2 m/s, and muddies the tank (3 December 2026: in the sea you get stuck, in a mud pool you crawl; src/world/navgrid.js).
- **What you see is what the tank feels.** Worn trails are fastest, then grass, then sand, then mud. Cliffs (two or more height levels between neighbouring hexes) are always closed and slopes of one level are always open.
- **Forest.** A tank can drive between loose trees. A dense forest stops it because the trees stand too close together. This replaces "forest hexes are impassable" and prepares for knocking trees over in step 3.
- **Tapping blocked ground.** A tap on blocked ground sends the tank to the nearest drivable point within 8 m. If there is none, or it cannot be reached, nothing happens and a red ring shows briefly at the tapped point.
- **Feedback instead of a grid.** While the tank drives, its route is shown as a line with a ring on the destination. The landscape itself has to show where you can drive.
- **Guarantee.** Every crossing between two hexes that the hex map allows is also drivable in the landscape, so the generator's rules about routes hold in the game.
- **Consequences for later steps.** Sight, cover and height advantage will follow from where the tank actually stands, not from a hex. Showing them clearly without a grid needs extra on-screen hints in steps 2 and 3. The computer opponent picks positions on the navigation grid.
- **Terrain is tactics** still holds in full.

### Order of the steps, changed on 1 December 2026

Destruction moves forward and becomes its own step, directly after the island: 1 the island, 2 destruction (`docs/superpowers/specs/2026-12-01-destruction-design.md`), 3 sight, 4 combat and damage to tanks, 5 bases and winning, 6 the computer opponent, 7 the real models, 8 playing against another player. Craters and falling trees are therefore no longer part of the combat step.

Sections below that are overridden in part: "Het spel waar dit een stap van is" (the honeycomb bullet), "Doelen" (the bullet about reading the terrain with the grid on), "Het level als kaart" (one tank per hex; forest impassable), "Het raster in beeld" (whole section: debug only), "De tank" (tap a hex, hex-to-hex driving) and the related lines under "Keuzes van de bouwer".

## Het spel waar dit een stap van is

Een real-time tactisch spel op een eiland, gezien van bovenaf. Twee facties beginnen aan weerszijden, elk met een thuisbasis en drie tanks: een langeafstandstank, een bombardeertank en een reparatietank. Je wint door alle tanks of de basis van de tegenstander te vernietigen.

- **Real-time, laag tempo.** Geen beurten. Het draait om positie kiezen, niet om snel tikken.
- **Honingraatraster (overridden by the amendment above: level data only, free driving).** Het eiland is opgebouwd uit zeshoekige vakjes die naadloos op elkaar aansluiten. Het raster bepaalt de regels (ondergrond, hoogte, zicht, route); tanks rijden vloeiend van vakje naar vakje.
- **Levels uit vakjes.** Een level is een kaart van vakjes. Levels worden gegenereerd, en het speelveld is groter dan het scherm: je schuift eroverheen en kunt altijd uitzoomen.
- **Terrein is tactiek.** Hoger staan geeft verder zicht en bereik. Achter bomen ben je slechter te zien. Gras en paden zijn snel, modder en kraters traag, in zee loop je vast.
- **Schade blijft.** Alle schade aan het landschap blijft het hele spel bestaan: sporen, kraters, omgevallen bomen, puin en wrakken. Niets vervaagt of wordt opgeruimd. Aan het eind van een lang gevecht kan het hele eiland in puin liggen.
- **Zicht.** Wat je nooit gezien hebt ligt onder een lichte wolkenwaas. Ontdekt gebied blijft zichtbaar. Je ziet via je tanks en via radar, die uit te breiden is.
- **Opdrachten per tank.** Positie innemen, standhouden en vuren op wat beweegt, verdedigen, en een aangewezen tegenstander actief aanvallen.
- **Tegenstander.** Eerst de computer, later een andere speler.

De look staat in `art/LOOK_AND_FEEL.md`. Het oude spel (één bully tegen een team) vervalt volledig.

## Volgorde van bouwen

Dit zijn aparte stappen, elk met een eigen ontwerp:

1. **Het eiland uit vakjes, met één rijdende tank** (dit document).
2. **Zicht:** wolkenwaas, zicht van tanks, het effect van hoogte en bomen, radar.
3. **Gevecht en schade:** schieten, de drie tanksoorten, opdrachten, schade aan tanks, kraters en omvallende bomen.
4. **Bases, winnen en verliezen, en uitbreidingen** zoals radar.
5. **De computertegenstander.**
6. **De echte modellen** van tanks en bases uit de boards.
7. **Later:** spelen tegen een andere speler.

## Waarom deze stap eerst

De eigenaar wil eerst de wereld zelf goed hebben. Deze stap bewijst drie dingen die nog niet bewezen zijn:

1. dat de gekozen look in de browser haalbaar is op een telefoon;
2. dat overzicht van bovenaf en zichtbare rupssporen samengaan;
3. dat een level uit zeshoekige vakjes een natuurlijk, naadloos landschap kan opleveren, op het detailniveau van de boards, zonder dat het een bordspel wordt.

## Wat er gebouwd wordt

Een systeem dat uit een kaart van zeshoekige vakjes een doorlopend landschap opbouwt, een generator die zulke kaarten maakt, en één pagina die het resultaat toont: een groot eiland met een camera die je kunt schuiven en zoomen, en één eenvoudige tank die je met een tik naar een vakje stuurt en die sporen achterlaat.

### Doelen

- Een schermafbeelding in het standaardbeeld (zie Camera), met het raster uit, laat naast `art/boards/r2-B-gestileerd-warm_REFERENTIE.jpeg` herkenbaar dezelfde wereld zien, op hetzelfde detailniveau: zelfde soort vormen, licht, kleuren, verhoudingen en rijkdom in grond, bomen en rotsen. Het board is een gegenereerd schilderij; het doel is er dicht bij komen, niet het exact kopiëren.
- Nergens is te zien waar het ene vakje ophoudt en het andere begint, behalve aan de rasterlijnen.
- Een andere seed geeft een ander, even geloofwaardig en speelbaar eiland.
- Met het raster aan is in één oogopslag te zien wat voor ondergrond elk vakje is, terwijl het landschap natuurlijk blijft ogen.
- Het draait vloeiend op de twee testtoestellen van de eigenaar, een OnePlus 7 in Chrome en een iPhone 16 in Safari: minimaal 30 beelden per seconde, ook tijdens schuiven en zoomen.
- De tank en zijn sporen zijn in het standaardbeeld duidelijk te zien.
- De wereld en de spelregels zijn zo opgezet dat de volgende stappen erop kunnen voortbouwen zonder herbouw.

### Niet in deze stap

Wolkenwaas en zicht, schieten, schade, kraters, omvallende bomen, opdrachten anders dan "rijd hierheen", bases, facties, meerdere tanks, een tegenstander, multiplayer, geluid, menu's, en de echte tankmodellen uit de boards.

### Wat het niet mag worden

- Het oude prototype met kegels en bollen als bomen en rotsen.
- Cartoonachtig of speels.
- Een bordspel met losse tegels: het landschap loopt door, het raster ligt eroverheen.
- Donker of nevelig; het licht is warm en helder.
- Een mooie wereld die op een telefoon schokt.
- Een wereld waarin de tank wegvalt tegen de ondergrond.

## Aanpakken die overwogen zijn

**Opbouw van de code**

1. **Opnieuw beginnen in losse onderdelen (gekozen).** Het oude spel wordt verwijderd. De eigenaar heeft bevestigd dat het oude volledig weg mag.
2. **Een nieuwe wereld naast het oude spel.** Niet meer nodig nu het oude weg mag.
3. **Het bestaande bestand ombouwen.** Afgevallen: één bestand van 975 regels waarin alles door elkaar staat.

**Real-time of om beurten**

De eigenaar neigde naar real-time en heeft daarvoor gekozen. Om beurten spelen is overwogen omdat het tegen een andere speler technisch veel eenvoudiger is, maar de opdrachten die de eigenaar beschrijft ("blijf staan en schiet op alles wat beweegt") passen alleen bij real-time, en drie tanks zijn op een telefoon goed te overzien.

**Hoe vakjes een landschap worden**

1. **Een vakje is een los 3D-bouwblok.** Een set zeshoekige modellen met passende randen die je aan elkaar klikt. Afgevallen: er zijn veel blokken nodig, iemand moet ze met exact passende randen modelleren, je ziet herhaling, en het oogt als tegels.
2. **Een vakje is een regel, en het landschap groeit eruit.** De kaart zegt per vakje alleen de ondergrond en de hoogte; daaruit wordt één doorlopend landschap gebouwd. Naadloos zonder moeite, maar het detail moet ergens anders vandaan komen.
3. **Manier 2, aangevuld met losse modellen (gekozen door de eigenaar).** De grond groeit uit de kaart. Daarbovenop komen kant-en-klare modellen die niet op elkaar hoeven aan te sluiten: bomen, rotspartijen en later bases. Het detail komt uit die modellen en uit geschilderde grondtexturen.

**Engine**

Three.js in de browser, zonder bouwstap. De scène is klein, testen op de telefoon is een link openen, en alles is code. Godot en Unity zijn overwogen en afgewezen voor deze omvang.

## Randvoorwaarden

- **Three.js r160**, zoals nu meegeleverd in `vendor/three.module.js`, met WebGL 2. Geen bouwstap, geen pakketbeheer: gewone ES-modules en een importmap, zodat het als statische site draait.
- **Schaal:** 1 eenheid is 1 meter.
- **Spelregels gescheiden van beeld.** De toestand van het spel (raster, tank, route, slijtage) staat los van het tekenen en loopt in vaste tijdstappen, met alle toeval uit de seed. Reden: later moet een computertegenstander dezelfde regels gebruiken, en nog later moet een server het spel kunnen draaien voor twee spelers.
- **Three.js-onderdelen die niet in de kern zitten** (zoals het inladen van modellen) worden op dezelfde manier meegeleverd in `vendor/`, in dezelfde versie.
- **Geen zware nabewerking** (gloed, schaduw in hoekjes en dergelijke).
- **Voorbereid op de volgende stappen:**
  - De hoogte van het terrein staat in een raster dat tijdens het spel aangepast kan worden (kraters).
  - Elke boom is afzonderlijk aan te wijzen en te vervangen (omvallen).
  - De ondergrond van een vakje kan tijdens het spel veranderen (bos wordt open terrein, gras wordt krater).
  - Per vakje is ruimte voor zichtgegevens (nooit gezien, ontdekt, nu zichtbaar).
  - De slijtagekaart (zie Sporen) kan later ook schroeiplekken opnemen.
  - **Geen grens aan schade.** Omdat alle schade blijft, mag er nergens een maximum of een vervaltijd in zitten. De slijtagekaart dekt het hele eiland, het hoogteraster is overal aan te passen, en elke boom en rots kan vervangen worden. De snelheid mag niet merkbaar dalen als het hele eiland omgewoeld is. Elke blijvende verandering wordt ook als spelgegeven bijgehouden en niet alleen als beeld, zodat het beeld opnieuw opgebouwd kan worden.

## Het level als kaart

- **Een level is een gegevensbestand.** Het bevat per vakje de ondergrond en het hoogteniveau, plus de plek van de twee basisterreinen en de seed voor de aankleding. Het landschap, de bomen en de rotsen volgen daar volledig uit: dezelfde kaart geeft altijd exact hetzelfde eiland.
- **Opslaan en inladen.** Een kaart kan als bestand bewaard en weer ingeladen worden. Reden: later wil de eigenaar levels kunnen bewerken, en bij twee spelers hoeft alleen de kaart verstuurd te worden. Een bewerkscherm zit niet in deze stap.
- **Vakjes:** zeshoeken van ongeveer 12 meter doorsnee. Er past één tank in een vakje.
- **Grootte:** ongeveer 80 bij 50 vakjes, ruwweg een kilometer lang. Het eiland vult die rechthoek niet; eromheen is zee.
- **Ondergrond per vakje.** Elk vakje heeft precies één soort:

| Ondergrond | Rijden | Wat je ziet |
|---|---|---|
| Pad | Snelst | Kale, platgereden aarde |
| Gras | Snel | Gras en lage begroeiing |
| Zand | Normaal | Strand langs de kust |
| Modder | Traag | Natte, donkere aarde met plassen |
| Bos | Niet begaanbaar in deze stap | Bomen dicht op elkaar |
| Rots | Niet begaanbaar | Rotspartij |
| Zee | Niet begaanbaar | Water |

- **Bos wordt later begaanbaar.** In het uiteindelijke spel kan een tank met moeite door bos, waarbij bomen omgaan. Omdat omvallende bomen pas in stap 3 komen, is bos nu dicht.
- **Hoogte per vakje.** Elk vakje heeft een hoogteniveau; één niveau is een paar meter. Tussen buren met één niveau verschil ligt een berijdbare helling. Bij twee of meer niveaus verschil ligt er een steile rotswand waar een tank niet overheen kan. Verder doet hoogte in deze stap nog niets; het is er voor zicht en bereik in latere stappen.

## De generator

Maakt uit een seed een kaart. Er is één vaste standaardseed; met `?seed=` in de adresbalk krijg je een ander eiland.

Een gegenereerde kaart voldoet aan deze regels:

- **Vorm:** één langgerekt eiland met een grillige kust, omringd door zee.
- **Basisterreinen:** aan beide uiteinden een vlak, open terrein van ongeveer zeven vakjes doorsnee. In deze stap blijft dat leeg.
- **Opbouw:** heuvels met meerdere hoogteniveaus, rotswanden, modderige laagtes, bos in aaneengesloten groepen met open terrein ertussen, en strand langs de kust. Niet gelijkmatig verspreid, maar in herkenbare gebieden.
- **Paden:** minstens één pad tussen de twee basisterreinen, met vertakkingen. Paden kronkelen met het landschap mee.
- **Bereikbaarheid:** vanaf elk basisterrein is het andere te bereiken, langs meer dan één route.
- **Gelijkwaardig:** beide kanten hebben vergelijkbaar terrein rond hun basis en een vergelijkbare afstand tot het midden.

De hoogtegeneratie uit het oude spel (ruis in lagen) mag als basis dienen.

## Van kaart naar landschap

- **Eén doorlopend oppervlak.** De grond is geen verzameling tegels. Hoogtes lopen vloeiend over tussen buurvakjes, met kleine oneffenheden erbovenop, zodat nergens een zeshoek in het reliëf te herkennen is.
- **Zachte overgangen.** Gras loopt onregelmatig over in modder, zand of aarde; de grens volgt niet de rand van het vakje.
- **Grondtexturen.** Naadloos herhalende, geschilderde texturen voor gras, aarde, modder, rots en zand, in de stijl van het referentiebeeld. De eigenaar genereert ze; de bouwer levert de prompts en zegt wat er nodig is. Herhaling mag niet opvallen.
- **Bomen:** naaldbomen van 12 tot 18 meter, in minstens drie varianten, in de vereenvoudigde, gefacetteerde stijl van het referentiebeeld. Ook lage struiken. Bomen staan in bosvakjes; losse bomen en struiken mogen als aankleding in begaanbare vakjes staan, zolang een tank er zichtbaar langs kan.
- **Rotsen:** gefacetteerde rotspartijen van 3 tot 10 meter in rotsvakjes en als rotswand bij grote hoogteverschillen, plus losse stenen als aankleding.
- **Variatie:** elke boom en rots krijgt een eigen draaiing, grootte en plek binnen zijn vakje, zodat geen twee vakjes gelijk zijn.
- **Waar de modellen vandaan komen.** In deze stap bouwt de bouwer bomen, struiken en rotsen zelf in Blender, via scripts. Ze zijn zo ingericht dat ze later vervangen kunnen worden door gegenereerde of handgemaakte modellen, zonder iets anders aan te passen.
- **Zee:** blauwgroen, lichter in ondiep water, met schuim langs de kust en glinstering van de zon.
- **Licht:** één lage, warme zon met lange schaduwen, zacht omgevingslicht, en een lichte waas in de verte. De lucht is een rustig verloop, geen wolkenlucht.

De precieze kleuren komen uit het referentiebeeld.

## Het raster in beeld

> Overridden by the amendment above: there is no grid in play; hex lines are a debug overlay only.

- Dunne, rustige lijnen over het landschap, die met het terrein meelopen.
- In het standaardbeeld zichtbaar maar ondergeschikt aan het landschap; verder uitgezoomd vervagen ze.
- Het vakje onder de vinger of muis, het vakje van de tank en de gekozen route lichten duidelijk op.
- Het raster is aan en uit te zetten, en de sterkte van de lijnen is instelbaar, zodat de eigenaar kan kiezen wat hij mooi vindt.

## Camera

- Schuin overzicht van bovenaf, ongeveer 50 graden, met een vaste kijkrichting. De camera draait niet.
- **Schuiven:** slepen met één vinger, of met de muis.
- **Zoomen:** knijpen met twee vingers, of het muiswiel. Van dichtbij (één tank met omgeving beeldvullend, sporen en modder goed te zien) tot veraf (het hele eiland in beeld).
- **Standaardbeeld:** dezelfde uitsnede als het referentiebeeld, ongeveer 130 meter breed, waarin de tank ruwweg 6% van de beeldbreedte beslaat. Dit is "overzichtshoogte" in dit document. De schermafbeelding voor de vergelijking wordt in dit beeld gemaakt, en hier moeten de tank en zijn sporen duidelijk te zien zijn.
- **Verst uitgezoomd:** de tank moet nog te vinden zijn. Sporen mogen daar vervagen; in modder blijven ze als lijn zichtbaar, op gras hoeft dat niet.
- Het eiland is groter dan het scherm; de camera blijft erboven.
- De pagina staat liggend en schermvullend, zoals het oude spel.

## De tank

> Partly overridden by the amendment above: the tank drives freely to a tapped point, not from hex to hex.

Een plaatshouder uit basisvormen: romp, toren, loop en twee rupsbanden. Ongeveer 7 meter lang, in een kleur die duidelijk afsteekt tegen gras en modder.

- **Besturen:** een tik (of klik) op een vakje geeft een bestemming. Slepen is schuiven, tikken is sturen.
- **Route:** de tank zoekt zelf de snelste weg over begaanbare vakjes, rekening houdend met de snelheid per ondergrond. De route is zichtbaar zolang de tank onderweg is. Een tik op een onbegaanbaar of onbereikbaar vakje doet niets, met een korte zichtbare afwijzing.
- **Rijden:** de tank rijdt vloeiend van vakje naar vakje, in bochten en niet met hoekige knikken. Hij volgt de hoogte van het terrein en helt mee met de helling. Een nieuwe tik onderweg verlegt de route.
- **Snelheid:** volgt de ondergrond van het vakje, zoals in de tabel.
- **Modder op de tank:** rijden door modder maakt de onderkant van de tank geleidelijk modderkleurig. Dit hoeft in deze stap niet weer te verdwijnen.

## Sporen

- De tank laat twee rupssporen achter, op elke ondergrond waar hij rijdt.
- Sporen blijven de hele sessie liggen.
- In modder zijn ze donker en glanzen ze in het zonlicht. Op gras en aarde zijn ze duidelijk zichtbaar als donkere, platgereden banen; ze worden daar bewust sterker aangezet dan in de boards.
- Techniek: één slijtagekaart over het hele eiland waarin de sporen gestempeld worden en die het terrein bij het tekenen uitleest. De resolutie moet hoog genoeg zijn dat een enkel rupsspoor van dichtbij als twee losse banen leest.

## Snelheid

- Doel: minimaal 30 beelden per seconde op de telefoon van de eigenaar.
- De resolutie schaalt automatisch terug als het doel niet gehaald wordt, maar niet verder dan één beeldpunt per schermpunt (pixelverhouding 1). Lager telt niet als gehaald.
- **Toestellen:** een OnePlus 7 (2019, destijds een topmodel; Chrome) en een iPhone 16 (2024; Safari). De OnePlus is het traagste van de twee en dus het meettoestel voor de 30 beelden per seconde. Het is niet bekend of het de gewone 7 of de 7 Pro is; de Pro heeft een scherper scherm, maar door de aanpasbare resolutie maakt dat voor het ontwerp geen verschil.
- **iPhone:** Safari op de iPhone kan een pagina niet schermvullend maken. Daar blijft de adresbalk in beeld, tenzij de eigenaar de pagina aan het beginscherm toevoegt; de pagina is daarop voorbereid. De knop voor schermvullend verschijnt alleen waar het werkt. Staat het toestel rechtop, dan vraagt de pagina om het te draaien.
- **Testen op de telefoon:** via het thuisnetwerk. De Mac draait een eenvoudige webserver en de telefoon opent het adres van de Mac. Er hoeft niets gepubliceerd of naar `main` gepusht te worden om te testen.
- **Eerst meten, dan verfraaien:** de eerste mijlpaal is een kaal eiland met licht, schaduw en bomen op de telefoon, om de snelheid te meten. De eigenaar meldt dan de beelden per seconde terug. Pas daarna wordt de look verfijnd binnen wat de telefoon aankan.
- Bomen, struiken en rotsen worden per soort in één keer getekend.
- Alleen wat in beeld is wordt getekend, zodat de grootte van het eiland weinig snelheid kost.
- Met `?debug` in de adresbalk verschijnt een teller met beelden per seconde, plus de schakelaars voor het raster.

## Opruimen

- Het oude spel wordt verwijderd: de inhoud van `src/main.js`, de HUD, de naamkeuze bij het begin, de besturing met twee sticks en de bijbehorende opmaak.
- `README.md` wordt herschreven voor het nieuwe spel.
- `GAME_DESIGN.md` blijft staan met bovenaan de melding dat het een verouderd concept beschrijft. Er staan ideeën in over dekking en camouflage die bij de latere stappen nog van pas kunnen komen.

## Hoe we weten dat het klaar is

- De spelregels en rekenkundige onderdelen hebben geautomatiseerde tests: de regels van de generator (vorm, basisterreinen, paden, bereikbaarheid, gelijkwaardigheid), de route (snelste weg, onbereikbare bestemming, rotswand), opslaan en inladen van een kaart, en dat dezelfde seed dezelfde kaart geeft.
- De look wordt beoordeeld door een schermafbeelding naast het referentiebeeld te leggen. De eigenaar heeft het laatste woord.
- De eigenaar test op zijn telefoon en meldt de beelden per seconde terug.

## Keuzes van de bouwer, niet van de eigenaar

Deze punten heeft de eigenaar niet zelf beslist. Ze zijn zo ingevuld en mogen bijgesteld worden:

- De volgorde van de bouwstappen.
- De grootte van het level (ongeveer 80 bij 50 vakjes) en van de basisterreinen.
- Vakjes van ongeveer 12 meter, met één tank per vakje.
- De zeven soorten ondergrond en hun snelheden, en dat bos in deze stap dicht is.
- Dat twee of meer hoogteniveaus verschil een onbegaanbare rotswand geeft.
- Dat de bouwer bomen en rotsen in deze stap zelf in Blender bouwt, en de eigenaar de grondtexturen genereert.
- Dat een kaart opgeslagen en ingeladen kan worden, zonder bewerkscherm.
- Hoe het raster in beeld komt: dunne lijnen, instelbaar.
- Vaste kijkrichting van de camera, zonder draaien.
- `GAME_DESIGN.md` bewaren met een melding in plaats van verwijderen.
- Modder op de tank zit in deze stap, als eenvoudige versie.
- Het standaardbeeld is de uitsnede van het referentiebeeld; verst uitgezoomd mogen sporen op gras vervagen.
- De ondergrens voor de resolutie en het testen via het thuisnetwerk.
- De scheiding tussen spelregels en beeld, met vaste tijdstappen.

## Vrij voor de bouwer

- De indeling in bestanden en modules.
- De oriëntatie van de zeshoeken en hoe vakjes genummerd worden.
- Het aantal hoogteniveaus en de hoogte van één niveau.
- Het bestandsformaat van een kaart.
- Hoe de generator zijn regels haalt.
- De fijnheid van het grondoppervlak en van de slijtagekaart, het aantal bomen en rotsen, en de precieze schaduwinstellingen, zolang look en snelheid gehaald worden.
- Hoe de shaders de ondergronden en texturen mengen en de rasterlijnen tekenen.
- De precieze rijsnelheden en draaisnelheid van de tank, zolang de volgorde uit de tabel klopt.
- Welk testgereedschap gebruikt wordt, zolang er geen bouwstap nodig is om het spel te draaien.
