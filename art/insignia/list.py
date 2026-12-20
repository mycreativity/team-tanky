"""The 100 insignia (#329): ids, names, subjects and unlock rules, in the order a player earns them.

    python3 art/insignia/list.py   ->  art/insignia/insignia.json, and prints the battle each opens at

The 30 stickers that exist keep their id, rule and number (players keep what they own; src/journey/data/looks.js); 70 are new,
numbered 31..100 in earning order. The rules use the existing kinds only. Opening battle for a player who wins half, earns 15 rank
points and destroys 17 units a battle (wiki Spec-2026-12-17-player-journey, "Rates, measured"). Tier = the finish of the patch:
1 simple, 2 more colours and a thicker edge, 3 rich with a silver thread edge, 4 gold thread."""
import json, os

RANK_AT = {1: 0, 2: 7, 3: 23, 4: 60, 5: 133, 6: 233, 7: 367, 8: 533, 9: 800, 10: 1133}

# (id, name, file number or None, rule or target battle, subject). A target int becomes a rule by the rotation below.
ITEMS = [
    ('anchor', 'Anchor', 1, {'start': True}, 'a heavy ship anchor with a coiled tow chain'),
    ('mountain', 'Mountain', 2, {'start': True}, 'a jagged mountain peak, mountain troops'),
    ('bolt', 'Bolt', 3, {'start': True}, 'a single jagged signal lightning bolt'),
    ('star', 'Star', 4, {'start': True}, 'a bold five-pointed star of steel grey with a riveted rim, the star not red'),
    ('crosshair', 'Crosshair', 5, {'start': True}, 'a gunsight crosshair reticle'),
    ('shield', 'Shield', 6, {'start': True}, 'a riveted armour-plate shield'),
    ('helmet', 'Helmet', None, 3, 'a dented steel-grey combat helmet with a chin strap'),
    ('flame', 'Flame', 8, {'battles': 5}, 'a roaring flamethrower flame'),
    ('chevrons', 'Chevrons', None, {'rank': 2}, 'three stacked rank chevrons'),
    ('skull', 'Skull', 7, {'destroyed': 200}, 'a realistic human skull seen from the front'),
    ('dogtags', 'Dog tags', None, 16, 'two blank dog tags on a ball chain'),
    ('paw', 'Paw', 9, {'won': 10}, 'a realistic wolf paw print with claws'),
    ('binoculars', 'Binoculars', None, {'rank': 3}, 'a pair of field binoculars'),
    ('hawk', 'Hawk', None, 30, 'a realistic hawk diving with wings folded back'),
    ('shell', 'Shell', None, 35, 'a tank shell standing upright'),
    ('swords', 'Swords', 11, {'battles': 40}, 'two crossed cavalry sabres'),
    ('jerrycan', 'Jerrycan', None, 48, 'a fuel jerrycan'),
    ('sandbags', 'Sandbags', None, 54, 'a stacked sandbag wall'),
    ('wolf', 'Wolf', 10, {'rank': 4}, 'a realistic snarling wolf head in profile'),
    ('gasmask', 'Gas mask', None, 66, 'a gas mask with round eye glasses and a filter'),
    ('bull', 'Bull', 13, {'destroyed': 1300}, 'a realistic charging bull head with long horns'),
    ('cannons', 'Crossed cannons', None, 85, 'two crossed field cannons'),
    ('jaguar', 'Jaguar', None, 92, 'a realistic snarling jaguar head'),
    ('wheel', 'Winged wheel', 18, {'battles': 100}, 'a tank drive wheel with wings'),
    ('radio', 'Radio', None, 110, 'a field radio pack with a whip antenna'),
    ('mine', 'Mine', None, 118, 'a round anti-tank mine with a pressure plate'),
    ('compass', 'Compass', None, 125, 'an open field compass'),
    ('scorpion', 'Scorpion', 20, {'rank': 5}, 'a realistic scorpion seen from above, tail raised'),
    ('drone', 'Drone', None, 140, 'a quad-rotor recon drone seen from above'),
    ('raven', 'Raven', 21, {'won': 75}, 'a realistic raven with spread wings'),
    ('wire', 'Barbed wire', None, 160, 'a coil of barbed wire'),
    ('mortar', 'Mortar', None, 170, 'a mortar tube on its bipod'),
    ('owl', 'Owl', None, 180, 'a realistic great horned owl with spread wings and talons out'),
    ('grenade', 'Grenade', 23, {'destroyed': 3200}, 'a pineapple hand grenade'),
    ('boot', 'Boot', None, 200, 'a laced combat boot'),
    ('hornet', 'Hornet', None, 210, 'a realistic hornet seen from above, sting forward'),
    ('turret', 'Turret', None, 220, 'a tank turret seen straight from the front, barrel pointing at you'),
    ('fist', 'Fist', 17, {'rank': 6}, 'an armoured gauntlet fist'),
    ('badger', 'Badger', None, 245, 'a realistic snarling honey badger'),
    ('wrench', 'Wrench', 24, {'battles': 260}, 'a heavy wrench crossed with a cog'),
    ('periscope', 'Periscope', None, 275, 'a tank periscope rising from a hatch'),
    ('bayonet', 'Bayonet', None, 285, 'a fixed bayonet blade pointing up'),
    ('shark', 'Shark', 15, {'won': 150}, 'a realistic great white shark attacking, jaws open'),
    ('bison', 'Bison', None, 315, 'a realistic charging bison'),
    ('rocket', 'Rocket', None, 325, 'a rocket with fins and a fire trail'),
    ('cobra', 'Cobra', 16, {'destroyed': 5800}, 'a realistic rearing cobra with its hood spread'),
    ('map', 'Battle map', None, 355, 'a folded battle map with a pin'),
    ('medal', 'Medal', None, {'rank': 7}, 'a star medal hanging from a plain ribbon of one solid colour, no stripes'),
    ('crocodile', 'Crocodile', None, 385, 'a realistic crocodile head with open jaws'),
    ('rhino', 'Rhino', 19, {'won': 200}, 'a realistic charging rhino'),
    ('radar', 'Radar', None, 415, 'a radar dish on a mast'),
    ('trident', 'Trident', None, 430, 'a trident crossed with a sword'),
    ('tank', 'Tank', 22, {'battles': 450}, 'a main battle tank seen from the front three-quarter, accurate and detailed'),
    ('howitzer', 'Howitzer', None, 470, 'a heavy howitzer firing'),
    ('barracuda', 'Barracuda', None, 490, 'a realistic barracuda striking, teeth bared'),
    ('parachute', 'Parachute', None, 510, 'an open parachute with a crate'),
    ('eagle', 'Eagle', 14, {'rank': 8}, 'a realistic bald eagle head in profile, beak open'),
    ('grizzly', 'Grizzly', None, 550, 'a realistic roaring grizzly bear head'),
    ('searchlight', 'Searchlight', None, 570, 'a searchlight with its beam'),
    ('vulture', 'Vulture', None, 585, 'a realistic vulture with spread wings'),
    ('mammoth', 'Mammoth', 27, {'won': 300}, 'a realistic woolly mammoth with long curved tusks'),
    ('hedgehog', 'Hedgehog', None, 620, 'a steel anti-tank hedgehog of three crossed beams'),
    ('ram', 'Ram', None, 635, 'a realistic bighorn ram head with curled horns'),
    ('moonwolf', 'Night wolf', 29, {'battles': 650}, 'a wolf howling at a crescent moon'),
    ('flaregun', 'Flare gun', None, 670, 'a wide-barrelled orange signal flare pistol firing a bright red flare'),
    ('bat', 'Bat', None, 690, 'a realistic bat with spread wings'),
    ('ammo', 'Ammo belt', None, 710, 'a curled belt of large rounds'),
    ('heavytank', 'Heavy tank', None, 730, 'a heavy tank in profile firing its main gun'),
    ('kraken', 'Kraken', 28, {'destroyed': 12750}, 'a giant kraken rising from the sea, tentacles curling'),
    ('goggles', 'Goggles', None, 770, 'a pair of tanker goggles'),
    ('swordshield', 'Sword and shield', None, 785, 'a sword driven through a battle-scarred shield'),
    ('lion', 'Lion', 30, {'rank': 9}, 'a realistic roaring lion head with a full mane'),
    ('dozer', 'Dozer', None, 820, 'an armoured bulldozer blade'),
    ('wolverine', 'Wolverine', None, 840, 'a realistic snarling wolverine'),
    ('buggy', 'Buggy', None, 860, 'a fast scout buggy with big wheels'),
    ('spearhead', 'Spearhead', None, 880, 'a steel spearhead breaking through a wall'),
    ('laurel', 'Laurel', None, 900, 'a tank inside a laurel wreath'),
    ('stag', 'Stag', None, 920, 'a realistic red stag head with large antlers'),
    ('gunship', 'Gunship', None, 950, 'an attack helicopter seen from the front'),
    ('lynx', 'Lynx', None, 975, 'a realistic snarling lynx head'),
    ('phoenix', 'Phoenix', 26, {'won': 500}, 'a phoenix rising from flames'),
    ('missile', 'Missile', None, 1030, 'a long missile in flight'),
    ('sabretooth', 'Sabre-tooth', None, 1060, 'a realistic sabre-tooth cat skull with long fangs'),
    ('anvil', 'Anvil', None, 1100, 'an anvil with a forge hammer'),
    ('crown', 'Crown', 12, {'rank': 10}, 'a crown of riveted steel'),
    ('warhorse', 'Warhorse', None, 1170, 'a rearing warhorse in armour'),
    ('blast', 'Blast', None, 1200, 'a shell explosion bursting outward with flying debris, a jagged starburst, no mushroom cloud'),
    ('axes', 'Battle axes', None, 1250, 'two crossed battle axes'),
    ('knight', 'Knight', None, 1300, 'a knight helm with a visor'),
    ('spartan', 'Spartan', None, 1350, 'a crested ancient warrior helmet'),
    ('samurai', 'Samurai', None, 1400, 'a samurai helmet with a horned crest'),
    ('boar', 'Boar', None, 1450, 'a realistic charging wild boar with tusks'),
    ('dragon', 'Dragon', 25, {'won': 750}, 'a roaring dragon head'),
    ('griffin', 'Griffin', None, 1600, 'a rampant heraldic griffin'),
    ('goldeagle', 'Golden eagle', None, 1700, 'a golden eagle with spread wings over two crossed cannons'),
    ('goldsword', 'Golden sword', None, 1800, 'a sword of shining gold thread through a laurel wreath of gold thread'),
    ('warlord', 'Warlord', None, 1900, 'a horned war helmet over two crossed axes'),
    ('titan', 'Titan', None, 2000, 'a stern armoured warrior face in a closed helmet'),
    ('valkyrie', 'Valkyrie', None, 2250, 'a winged helmet'),
    ('goldtank', 'Golden tank', None, 2500, 'a tank seen from the front embroidered entirely in shining gold thread, three gold stars above it'),
]

KINDS = ['battles', 'won', 'destroyed']


def opens(get):
    k, v = next(iter(get.items()))
    return {'start': 0, 'rank': RANK_AT[v] if k == 'rank' else 0, 'battles': v, 'won': v * 2, 'destroyed': v / 17}[k] if k != 'rank' else RANK_AT[v]


def main():
    out, nxt, rot = [], 31, 0
    for id_, name, num, rule, subject in ITEMS:
        if isinstance(rule, int):
            kind = KINDS[rot % 3]; rot += 1
            rule = {'battles': {'battles': rule}, 'won': {'won': round(rule / 2)}, 'destroyed': {'destroyed': round(rule * 17 / 50) * 50}}[kind]
        if num is None: num, nxt = nxt, nxt + 1
        at = opens(rule)
        tier = 1 if at < 150 else 2 if at < 600 else 3 if at < 1500 else 4
        out.append({'n': num, 'id': id_, 'name': name, 'get': rule, 'at': round(at), 'tier': tier, 'subject': subject})
    ids, names, nums = [o['id'] for o in out], [o['name'] for o in out], sorted(o['n'] for o in out)
    assert len(out) == 100 and len(set(ids)) == 100 and len(set(names)) == 100 and nums == list(range(1, 101)), 'unique ids, names, numbers 1..100'
    ats = [o['at'] for o in out]
    assert ats == sorted(ats), [(o['id'], o['at']) for a, o in zip([0] + ats, out) if o['at'] < a]
    json.dump(out, open(os.path.join(os.path.dirname(__file__), 'insignia.json'), 'w'), indent=1)
    for o in out: print(f"{o['n']:3} {o['id']:12} {o['at']:5}  tier {o['tier']}  {o['get']}")


main()
