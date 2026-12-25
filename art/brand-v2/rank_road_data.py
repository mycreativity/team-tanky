#!/usr/bin/env python3
# The rank road (#453, #452): the one list of its stops. The design's script (rank_road_453.py) draws it and the wiki page
# Spec-2026-12-23-rank-road shows its tables, so the three never differ. Approved by the owner on
# 23 December 2026. The game has its own copy (src/, server/); this one is the design's.
#
# More stops and more looks later: add a line to STOPS (a small stop gives ONE thing: parts, an insignia or a camo), run the checks and the
# design's script. Every place on the road is worked out from the list; nothing else names a stop. A new camo needs its picture img/road/camo-<id>.webp.
#
#   python3 art/brand-v2/rank_road_data.py [rewards.json]     checks the list and prints the tables of the spec (Markdown)
#
# rewards.json: the rewards of real battles (an anonymous list of {vs, outcome, reason, rewards}); without it the means below count.
import json, os, statistics, subprocess, sys

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..')

# ---- the ranks: name, points, what the rank itself gives
RANKS = [  # name, points
    ('Rookie', 0), ('Gunner', 40), ('Corporal', 100), ('Sergeant', 350), ('Demolisher', 600), ('Marine', 900), ('Commander', 2000),
    ('Lieutenant', 3500), ('Ace', 4500), ('Captain', 5500), ('Spy', 8000), ('Major', 10000), ('Colonel', 12000), ('Brigadier', 14500), ('General', 17000)]
OLD_ID = {'Rookie': 1, 'Corporal': 2, 'Sergeant': 3, 'Marine': 4, 'Commander': 5, 'Lieutenant': 6, 'Captain': 7, 'Spy': 8, 'Colonel': 9, 'General': 10}
OLD_POINTS = {'Rookie': 0, 'Corporal': 100, 'Sergeant': 350, 'Marine': 900, 'Commander': 2000, 'Lieutenant': 3500, 'Captain': 5500, 'Spy': 8000, 'Colonel': 12000, 'General': 17000}

# ---- the mark of each rank: 24 x 24, one path, fill-rule evenodd, in the style of RANK_MARKS (src/journey/data/ranks.js). The ten of now are unchanged.
MARKS = {
    'Rookie': 'M12 7.5L22 13.5L22 16.5L12 10.5L2 16.5L2 13.5Z',
    'Gunner': 'M12 4.5L22 10.5L22 13.5L12 7.5L2 13.5L2 10.5ZM2 16.5L22 16.5L22 19.5L2 19.5Z',  # new: a chevron over a bar
    'Corporal': 'M12 4.5L22 10.5L22 13.5L12 7.5L2 13.5L2 10.5ZM12 10L22 16L22 19L12 13L2 19L2 16Z',
    'Sergeant': 'M12 2L22 8L22 11L12 5L2 11L2 8ZM12 7.5L22 13.5L22 16.5L12 10.5L2 16.5L2 13.5ZM12 13L22 19L22 22L12 16L2 22L2 19Z',
    'Demolisher': 'M3 15A7.5 7.5 0 1 0 18 15A7.5 7.5 0 1 0 3 15ZM14.74 7.08L16.58 5.24L20.26 8.92L18.42 10.76ZM20.6 0.6L21.4 2.6L23.4 3.4L21.4 4.2L20.6 6.2L19.8 4.2L17.8 3.4L19.8 2.6Z',  # new: a bomb with a spark
    'Marine': 'M12 0.5L22 6.5L22 9.5L12 3.5L2 9.5L2 6.5ZM12 5.5L22 11.5L22 14.5L12 8.5L2 14.5L2 11.5ZM12 10.5L22 16.5L22 19.5L12 13.5L2 19.5L2 16.5ZM2 20.5L22 20.5L22 23.5L2 23.5Z',
    'Commander': 'M3 10L21 10L21 14L3 14Z',
    'Lieutenant': 'M3 6.5L21 6.5L21 10.5L3 10.5ZM3 13.5L21 13.5L21 17.5L3 17.5Z',
    'Ace': 'M9.9 12.1A2.1 2.1 0 1 0 14.1 12.1A2.1 2.1 0 1 0 9.9 12.1ZM9 9.8L0.3 6.4L1.5 9.5L3.6 10.1L4.3 12.2L6.2 12.6L7.2 14.5L9 14.5ZM15 14.5L16.8 14.5L17.8 12.6L19.7 12.2L20.4 10.1L22.5 9.5L23.7 6.4L15 9.8Z',  # new: a pair of wings
    'Captain': 'M3 3L21 3L21 7L3 7ZM3 10L21 10L21 14L3 14ZM3 17L21 17L21 21L3 21Z',
    'Spy': 'M1.5 12Q12 2.5 22.5 12Q12 21.5 1.5 12ZM7.4 12A4.6 4.6 0 1 0 16.6 12A4.6 4.6 0 1 0 7.4 12ZM10 12A2 2 0 1 0 14 12A2 2 0 1 0 10 12Z',
    'Major': 'M12 2L21 12L12 22L3 12ZM12 7.4L7.9 12L12 16.6L16.1 12Z',  # new: an open diamond
    'Colonel': 'M12 1.8L14.72 9.06L22.46 9.4L16.39 14.23L18.47 21.7L12 17.42L5.53 21.7L7.61 14.23L1.54 9.4L9.28 9.06Z',
    'Brigadier': 'M12 0.84L14.18 6.65L20.37 6.92L15.51 10.78L17.18 16.76L12 13.34L6.82 16.76L8.49 10.78L3.63 6.92L9.82 6.65ZM3 19.4L21 19.4L21 22.9L3 22.9Z',  # new: a star over a bar
    'General': 'M6.2 6.7L7.63 10.53L11.72 10.71L8.52 13.25L9.61 17.19L6.2 14.94L2.79 17.19L3.88 13.25L0.68 10.71L4.77 10.53ZM17.8 6.7L19.23 10.53L23.32 10.71L20.12 13.25L21.21 17.19L17.8 14.94L14.39 17.19L15.48 13.25L12.28 10.71L16.37 10.53Z',
}

PARTS = {}  # none since #487: a unit is given at its stop
def node(js):
    r = os.path.abspath(ROOT); return json.loads(subprocess.check_output(['node', '--input-type=module', '-e', js.replace('ROOT', r)]))
# the game's own words and prices: kind -> name, type, hall, price in the battle in K, price in parts, level ('Light', 'Medium', 'Heavy'), level bars
UNITS = {k: (n, role, hall, cost, PARTS.get(k, 0), level, bars) for k, n, role, hall, cost, level, bars in node("""
import { ROLES, LEVEL_NAMES, LEVEL_BARS } from 'ROOT/src/journey/screens/loadout/model.js'; import { KINDS, SHOWN_KINDS, levelOf } from 'ROOT/src/sim/kinds.js';
import { RULES } from 'ROOT/src/sim/rules.js'; import { unitName } from 'ROOT/src/ui/names.js';
console.log(JSON.stringify(SHOWN_KINDS.map((k) => [k, unitName(k), ROLES[k], KINDS[k]?.buyAt === 'extWheeled' ? 'wheels' : 'tracks', (RULES.cost[k] ?? 0) / 1000, LEVEL_NAMES[levelOf(k)], LEVEL_BARS[levelOf(k)]])));""")}

# ---- the stops: points, then what they give: ('unit', kind) ('camo', id) ('insignia', id) ('parts', n). A rank's stop has the rank's points.
STOPS = [
    (0, ('unit', 'buggy'), ('unit', 'light'), ('unit', 'mortar'), ('camo', 'woodland')),  # and the six start insignia
    (20, ('parts', 100)),
    (40, ('unit', 'lynx'), ('camo', 'desert')),
    (70, ('insignia', 'chevrons')),
    (100, ('unit', 'laser'), ('camo', 'snow')),
    (150, ('parts', 150)),
    (200, ('insignia', 'shell')),
    (260, ('camo', 'swamp')),
    (310, ('insignia', 'binoculars')),
    (350, ('unit', 'heavy'), ('camo', 'city')),
    (410, ('parts', 150)),
    (470, ('insignia', 'cannons')),
    (530, ('parts', 200)),
    (600, ('unit', 'breaker'), ('camo', 'rust')),
    (660, ('insignia', 'grenade')),
    (740, ('camo', 'shadow')),
    (820, ('insignia', 'wolf')),
    (900, ('unit', 'atgm'), ('camo', 'fleck')),
    (1050, ('insignia', 'bayonet')),
    (1250, ('camo', 'drizzle')),
    (1350, ('unit', 'picket')),
    (1450, ('parts', 200)),
    (1650, ('camo', 'dune')),
    (1850, ('insignia', 'scorpion')),
    (2000, ('unit', 'airdefence'), ('camo', 'splinter')),
    (2250, ('parts', 250)),
    (2550, ('insignia', 'tank')),
    (2850, ('unit', 'raider')),
    (3070, ('camo', 'arrowhead')),
    (3290, ('insignia', 'fist')),
    (3500, ('unit', 'howitzer'), ('camo', 'arctic')),
    (3700, ('insignia', 'map')),
    (3950, ('camo', 'chart')),
    (4220, ('insignia', 'gunship')),
    (4500, ('unit', 'uav'), ('camo', 'glacier')),
    (4700, ('insignia', 'goggles')),
    (4960, ('camo', 'fjord')),
    (5230, ('insignia', 'medal')),
    (5500, ('unit', 'radar'), ('camo', 'navy')),
    (5900, ('insignia', 'radar')),
    (6350, ('camo', 'reptile')),
    (6800, ('insignia', 'owl')),
    (7200, ('camo', 'hive')),
    (7600, ('insignia', 'eagle')),
    (8000, ('unit', 'bomber'), ('camo', 'carbon')),
    (8350, ('insignia', 'bat')),
    (8750, ('camo', 'frostbite')),
    (9150, ('insignia', 'moonwolf')),
    (9550, ('camo', 'toxic')),
    (10000, ('unit', 'airstrike'), ('camo', 'tiger')),  # the Vulture (#437), in the place of 500 parts
    (10400, ('insignia', 'laurel')),
    (10800, ('camo', 'thunder')),
    (11200, ('insignia', 'lion')),
    (11600, ('camo', 'lava')),
    (12000, ('unit', 'artillery'), ('camo', 'blood')),
    (12400, ('camo', 'leopard')),
    (12800, ('insignia', 'knight')),
    (13200, ('camo', 'magma')),
    (13650, ('insignia', 'phoenix')),
    (14050, ('camo', 'dazzle')),
    (14500, ('unit', 'superheavy'), ('camo', 'royal'), ('parts', 750)),  # the Bear (#433); the parts stay, or a player at General would have too few for the camos
    (14900, ('insignia', 'griffin')),
    (15300, ('camo', 'ghostfire')),
    (15700, ('insignia', 'samurai')),
    (16100, ('camo', 'onyx')),
    (16550, ('insignia', 'crown')),
    (17000, ('parts', 1000), ('camo', 'gold'), ('insignia', 'goldeagle')),
]
LOOP_STEP, LOOP_PARTS = 300, 100  # after General: every 300 points 100 parts, without end (#487; it was 200)

# #487: a unit is given at its stop and never bought, so parts buy camos only. The camos for sale: parts, and the rank from which. Owl, Toxic, Leopard and
# Dazzle stand on the road and keep their deed as well: whichever comes first gives the look.
SALE = {'drybed': (150, 3), 'patchwork': (300, 4), 'burnt': (450, 5), 'rattler': (650, 6), 'patina': (900, 7), 'giraffe': (1100, 8), 'regatta': (1300, 9), 'nightfall': (1500, 10),
        'jade': (1800, 11), 'harlequin': (2100, 11), 'peacock': (2400, 12), 'koi': (2800, 13), 'galaxy': (3300, 13), 'hotrod': (4000, 14), 'wyvern': (6000, 15)}
BOTH = ('owl', 'toxic', 'leopard', 'dazzle')
RATES = {'win': 50, 'draw': 30, 'loss': 20, 'rpPer': 100, 'partsPer': 30, 'lossFrom': 100}  # lossFrom: damage below which a defeat gives no 20

# The looks that are not on the road are earned with a deed, as now, and are not sold (owner, 23 December 2026). Ten camos of #472 stand on it, each in
# place of parts; fifteen more are for sale for parts (src/journey/data/looks.js `price`).

# Units in the making: the stop where each would come. Not in the pictures.
LATER = [('Weasel', 260, 'on hold (#348)'), ('Porcupine', 3950, '#432; Chart moves one stop')]
ANSWERS = [  # what a unit brings, and the units that answer it
    ('heavy', ['light', 'mortar', 'atgm']), ('breaker', ['light', 'mortar', 'lynx', 'buggy']), ('atgm', ['buggy', 'light', 'lynx']), ('mortar', ['buggy', 'lynx']), ('lynx', ['light']), ('laser', ['light']),
    ('howitzer', ['buggy', 'light', 'airdefence']), ('uav', ['buggy', 'laser', 'airdefence']), ('bomber', ['airdefence', 'buggy']), ('radar', ['buggy', 'light']), ('raider', ['buggy', 'laser', 'lynx']), ('picket', ['mortar', 'heavy']), ('superheavy', ['mortar', 'atgm', 'light']), ('artillery', ['airdefence', 'buggy'])]

RANK_AT = {p: n for n, p in RANKS}
def rank_at(rp): return [n for n, p in RANKS if p <= rp][-1]
def looks():
    js = "import('%s/src/journey/data/looks.js').then(m=>console.log(JSON.stringify({insignia:m.STICKERS,camo:m.CAMOS})))" % os.path.abspath(ROOT)
    l = json.loads(subprocess.check_output(['node', '-e', js]))
    for x in l['camo']:
        if x['id'] in SALE: x['get'] = {'price': SALE[x['id']][0], 'from': SALE[x['id']][1]}
    return l
def deed_battles(get):  # as looks.js counts them: half won, 17 units destroyed a battle
    k, n = next(iter(get.items()))
    return {'battles': n, 'won': 2 * n, 'destroyed': n / 17, 'wonWith': 6 * n, 'hqs': 3 * n}.get(k, 1e6)  # #472: a unit's own deed about 30 battles, HQs a guess; a look for sale: last

def main():
    if len(sys.argv) > 1:
        rows = [r for r in json.load(open(sys.argv[1])) if r['reason'] != 'left' and r['outcome'] != 'draw']
    else:
        rows = [{'outcome': 'win', 'rewards': {'damage': 3236}}, {'outcome': 'loss', 'rewards': {'damage': 1035}}]
    dmg = {o: [r['rewards']['damage'] for r in rows if r['outcome'] == o] for o in ('win', 'loss')}
    mean = statistics.mean
    def rates(win, loss, per, floor):
        return mean(win + d // per for d in dmg['win']), mean((loss if d >= floor else 0) + d // per for d in dmg['loss'])
    now, new = rates(20, 0, 900, 0), rates(RATES['win'], RATES['loss'], RATES['rpPer'], RATES['lossFrom'])
    parts = tuple(mean(d // 30 for d in dmg[o]) for o in ('win', 'loss'))
    per = lambda w, r: w * r[0] + (1 - w) * r[1]
    print(f"battles measured: {len(dmg['win'])} won, {len(dmg['loss'])} lost. Points a win / a loss: now {now[0]:.1f} / {now[1]:.1f}; new {new[0]:.1f} / {new[1]:.1f}. Parts {parts[0]:.0f} / {parts[1]:.0f}\n")
    n = lambda rp, w, r=new: rp / per(w, r)
    L = looks(); bad = []; own = lambda ok, text: ok or bad.append(text)
    pts = [s[0] for s in STOPS]; given = [g for s in STOPS for g in s[1:]]
    # the checks
    own(pts == sorted(set(pts)), 'the points rise'); own(all(p in pts for _, p in RANKS), 'every rank has a stop')
    own(all(dict(RANKS)[k] <= p for k, p in OLD_POINTS.items()), 'a rank of now asks for more points')
    where = lambda what, i: next((s[0] for s in STOPS if (what, i) in s[1:]), None)
    js = "import('%s/src/sim/kinds.js').then(m=>console.log(JSON.stringify(m.SHOWN_KINDS)))" % os.path.abspath(ROOT)
    own(sorted(json.loads(subprocess.check_output(['node', '-e', js]))) == sorted(i for w, i in given if w == 'unit') == sorted(UNITS), 'every unit once')
    road = {w: [i for k, i in given if k == w] for w in ('camo', 'insignia')}
    for w in road:
        own(len(set(road[w])) == len(road[w]) and set(road[w]) <= {x['id'] for x in L[w]}, f'{w}: one twice, or one the game does not have')
        own(all(x['id'] in road[w] for x in L[w] if 'rank' in x['get']), f'{w}: a look of a rank is not on the road')
    own(list(MARKS) == [n for n, _ in RANKS], 'a mark for every rank, in their order')
    own(all(len(s) == 2 for s in STOPS if s[0] not in RANK_AT), 'a small stop gives one thing')
    names = {w: {x['id']: x['name'] for x in L[w]} for w in L}
    for w in L:
        for x in L[w]:
            at = where(w, x['id'])
            if 'rank' in x['get']:
                own(at is not None and at <= OLD_POINTS[next(k for k, v in OLD_ID.items() if v == x['get']['rank'])], f"{x['id']} opens later than now")
            elif at and 'start' not in x['get'] and 'road' not in x['get']: own(round(n(at, .3)) <= deed_battles(x['get']), f"{x['id']} comes later on the road ({n(at, .3):.0f} battles) than its deed ({deed_battles(x['get']):.0f})")
    kind = lambda s: 'rank' if s[0] in RANK_AT else s[1][0]
    for a, b in zip(STOPS, STOPS[1:]): own(kind(a) != kind(b), f'two of a kind in a row at {b[0]}')
    for s in STOPS:  # a unit that is given is worth at least as much in a battle as each one that could be bought before
        for g in s[1:]:
            if g[0] == 'unit' and not UNITS[g[1]][4]:
                shop = [k for k in UNITS if UNITS[k][4] and where('unit', k) < s[0]]
                own(all(UNITS[k][3] <= UNITS[g[1]][3] for k in shop), f'{g[1]} is free but worth less than what was for sale')
    for unit, by in ANSWERS: own(any(where('unit', k) <= where('unit', unit) for k in by), f'{unit} has no answer in time')
    own(where('unit', 'airdefence') <= min(where('unit', k) for k in ('uav', 'bomber', 'artillery')), 'the Mantis after what it stops')
    for p in pts:
        halls = {UNITS[k][2] for k in UNITS if where('unit', k) <= p}
        own(halls == {'wheels', 'tracks'} or p < 40, f'one hall only at {p}')  # the start is all wheels (owner, 23 December 2026); the Lynx brings the other hall
    have = 0; bills = 0; money = []
    for s in STOPS:  # a player who wins 30 % can pay each unit when its stop comes, when every unit before was bought
        have = n(s[0], .3) * per(.3, parts) + sum(g[1] for t in STOPS if t[0] <= s[0] for g in t[1:] if g[0] == 'parts')
        for g in s[1:]:
            if g[0] == 'unit': bills += UNITS[g[1]][4]
        own(have >= bills, f'too few parts at {s[0]}: {have:.0f} of {bills}')
        if s[0] in RANK_AT: money.append((RANK_AT[s[0]], s[0], bills))
    print('CHECKS:', 'all pass' if not bad else bad, '\n')
    gap = max((b - a, a) for a, b in zip(pts, pts[1:])); u = [s[0] for s in STOPS if any(g[0] == 'unit' for g in s[1:])] + [17000]
    print(f"stops {len(STOPS)}; longest way between two: {gap[0]} points, {n(gap[0], .5):.1f} battles at 50 %. Between two units at most {max(n(b - a, .5) for a, b in zip(u, u[1:])):.0f} battles\n")

    print('PACE\n| Rank | Points | Battles now, 30 / 50 / 70 % won | On the road, 30 / 50 / 70 % won |\n|---|---|---|---|')
    for name, p in RANKS: print(f"| {name}{'' if name in OLD_ID else ' (new)'} | {p:,} | {' / '.join(f'{p / per(w, now):.0f}' for w in (.3, .5, .7))} | {' / '.join(f'{n(p, w):.0f}' for w in (.3, .5, .7))} |".replace(',', ' '))
    print('\nSTOPS\n| Points | Battle (50 %) | Rank | Gives | Size |\n|---|---|---|---|---|')
    def say(g):
        w, i = g
        if w == 'unit': return f"**{UNITS[i][0]}**" + (f" for sale, {UNITS[i][4]} parts" if UNITS[i][4] else '')
        return f'{i} parts' if w == 'parts' else f"{names[w][i]} {w}"
    for s in STOPS:
        r = RANK_AT.get(s[0]); print(f"| {s[0]} | {n(s[0], .5):.0f} | {'**' + r + '**' if r else ''} | {', '.join(map(say, s[1:]))}{', six insignia' if s[0] == 0 else ''} | {'big' if r else 'camo' if s[1][0] == 'camo' else 'small'} |")
    print('\nUNITS\n| Rank | Points | Battle 30 / 50 / 70 % | Unit | Type | To unlock (parts) | In a battle | Hall | Halls so far, wheels / tracks |\n|---|---|---|---|---|---|---|---|---|'); c = {'wheels': 0, 'tracks': 0}
    for s in STOPS:
        for g in s[1:]:
            if g[0] == 'unit':
                v = UNITS[g[1]]; c[v[2]] += 1
                print(f"| {rank_at(s[0])} | {s[0]} | {' / '.join(f'{n(s[0], w):.0f}' for w in (.3, .5, .7))} | **{v[0]}** | {v[5]} · {v[1]} | {v[4] or 'free'} | {v[3]:.0f}K | {v[2]} | {c['wheels']} / {c['tracks']} |")
    deeds = [x for x in L['insignia'] if x['id'] not in road['insignia'] and 'start' not in x['get']]
    units = sum(v[4] for v in UNITS.values())
    print(f'\nto buy: camos {sum(p for p, _ in SALE.values())}\n')
    print('MONEY\n| Rank | From battles, 50 % won | From the road | Together | Camos for sale so far |\n|---|---|---|---|---|')
    for r, p, b in money:
        f = n(p, .5) * per(.5, parts); g = sum(x[1] for t in STOPS if t[0] <= p for x in t[1:] if x[0] == 'parts')
        print(f'| {r} | {f:.0f} | {g} | {f + g:.0f} | {sum(q for q, k in SALE.values() if RANKS[k - 1][1] <= p)} |')
    lp = n(LOOP_STEP, .5)
    print(f'\nloop: a stop every {lp:.1f} battles (50 %), {per(.5, parts) + LOOP_PARTS / lp:.0f} parts a battle')
    print('\nMOVED from deeds to the road'); 
    for w in ('camo', 'insignia'): print(f'{w}:', ', '.join(f"{x['name']} (was {next(iter(x['get'].items()))[1]} {next(iter(x['get']))}, now {where(w, x['id'])} points)" for x in sorted((x for x in L[w] if where(w, x['id']) and not {'rank', 'start', 'road'} & set(x['get'])), key=lambda x: where(w, x['id']))))
    print(f"\ncamos: 1 start, {len(road['camo']) - 1} road, {len(L['camo']) - len(road['camo'])} deeds. insignia: 6 start, {len(road['insignia'])} road, {len(deeds)} deeds")
    if bad: sys.exit(1)

if __name__ == '__main__': main()
