#!/usr/bin/env python3
# The rank road (#453, #452): the one list of its stops. The design's script (rank_road_453.py) draws it and the wiki page
# Spec-2026-12-23-rank-road shows its tables, so the three never differ. A proposal until the owner approves it: the game does not read it.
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

# what a unit costs to unlock, in parts (0: given). The rule: up to Corporal every unit is free, because a beginner has no parts; after that a
# medium unit costs 600; of the heavy ones the Bison costs 500, as the first thing to buy, and the two dearest in a battle, the Rhino and the Scorpion, come with the rank.
PARTS = {'buggy': 0, 'light': 0, 'lynx': 0, 'mortar': 0, 'laser': 0, 'heavy': 500, 'breaker': 0, 'atgm': 600, 'airdefence': 600, 'howitzer': 600, 'uav': 600, 'radar': 600, 'bomber': 600, 'artillery': 0}
def node(js):
    r = os.path.abspath(ROOT); return json.loads(subprocess.check_output(['node', '--input-type=module', '-e', js.replace('ROOT', r)]))
# the game's own words and prices: kind -> name, type, hall, price in the battle in K, price in parts, level ('Light', 'Medium', 'Heavy'), level bars
UNITS = {k: (n, role, hall, cost, PARTS.get(k), level, bars) for k, n, role, hall, cost, level, bars in node("""
import { ROLES, LEVEL_NAMES, LEVEL_BARS } from 'ROOT/src/journey/screens/loadout/model.js'; import { KINDS, UNIT_KINDS } from 'ROOT/src/sim/kinds.js';
import { RULES } from 'ROOT/src/sim/rules.js'; import { unitName } from 'ROOT/src/ui/names.js';
console.log(JSON.stringify(UNIT_KINDS.map((k) => [k, unitName(k), ROLES[k], KINDS[k].buyAt === 'extWheeled' ? 'wheels' : 'tracks', RULES.cost[k] / 1000, LEVEL_NAMES[KINDS[k].level], LEVEL_BARS[KINDS[k].level]])));""")}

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
    (1250, ('parts', 200)),
    (1450, ('camo', 'dune')),
    (1650, ('parts', 200)),
    (1850, ('insignia', 'scorpion')),
    (2000, ('unit', 'airdefence'), ('camo', 'splinter')),
    (2250, ('parts', 250)),
    (2550, ('insignia', 'tank')),
    (2850, ('parts', 250)),
    (3150, ('insignia', 'fist')),
    (3500, ('unit', 'howitzer'), ('camo', 'arctic')),
    (3700, ('insignia', 'map')),
    (3950, ('parts', 250)),
    (4220, ('insignia', 'gunship')),
    (4500, ('unit', 'uav'), ('camo', 'glacier')),
    (4700, ('insignia', 'goggles')),
    (4960, ('parts', 300)),
    (5230, ('insignia', 'medal')),
    (5500, ('unit', 'radar'), ('camo', 'navy')),
    (5900, ('insignia', 'radar')),
    (6350, ('parts', 500)),
    (6800, ('camo', 'hive')),
    (7200, ('parts', 500)),
    (7600, ('insignia', 'eagle')),
    (8000, ('unit', 'bomber'), ('camo', 'carbon')),
    (8350, ('insignia', 'bat')),
    (8750, ('parts', 400)),
    (9150, ('insignia', 'moonwolf')),
    (9550, ('parts', 400)),
    (10000, ('parts', 1000), ('camo', 'tiger')),
    (10400, ('insignia', 'laurel')),
    (10800, ('parts', 400)),
    (11200, ('camo', 'lava')),
    (11600, ('insignia', 'lion')),
    (12000, ('unit', 'artillery'), ('camo', 'blood')),
    (12400, ('parts', 500)),
    (12800, ('insignia', 'knight')),
    (13200, ('parts', 500)),
    (13650, ('insignia', 'phoenix')),
    (14050, ('parts', 500)),
    (14500, ('parts', 1500), ('camo', 'royal')),
    (14900, ('insignia', 'griffin')),
    (15300, ('parts', 500)),
    (15700, ('insignia', 'samurai')),
    (16100, ('parts', 500)),
    (16550, ('insignia', 'crown')),
    (17000, ('parts', 2000), ('camo', 'gold'), ('insignia', 'goldeagle')),
]
LOOP_STEP, LOOP_PARTS = 300, 200  # after General: every 300 points 200 parts, without end
RATES = {'win': 50, 'draw': 30, 'loss': 20, 'rpPer': 100, 'partsPer': 30, 'lossFrom': 100}  # lossFrom: damage below which a defeat gives no 20

# ---- the looks that stay deeds are for sale as well, from a rank on (camo: this list; insignia: by their place in the deeds' order)
SHOP_CAMOS = [('Corporal', 300, ['meadow', 'savanna', 'forest', 'harbour']),
              ('Commander', 500, ['ocean', 'jungle', 'urban', 'brush', 'ice', 'storm', 'night']),
              ('Captain', 800, ['zebra', 'brick', 'leopard', 'crimson', 'dazzle', 'reef', 'mars', 'toxic', 'snowleopard']),
              ('Colonel', 1500, ['neon', 'wasp', 'panther', 'violet', 'sunset'])]
SHOP_INSIGNIA = [('Corporal', 100, 150), ('Commander', 200, 700), ('Captain', 300, 1250), ('Colonel', 600, 1e9)]  # rank, parts, up to the deed's number of battles

# Units in the making: the stop where each would come. Not in the pictures.
LATER = [('Weasel', 260, 'on hold (#348)'), ('Armadillo', 1450, '#431'), ('Fox', 2850, '#429'), ('Porcupine', 3950, '#432'), ('Vulture', 10000, '#437'), ('Bear', 14500, '#433')]
ANSWERS = [  # what a unit brings, and the units that answer it
    ('heavy', ['light', 'mortar', 'atgm']), ('breaker', ['light', 'mortar', 'lynx', 'buggy']), ('atgm', ['buggy', 'light', 'lynx']), ('mortar', ['buggy', 'lynx']), ('lynx', ['light']), ('laser', ['light']),
    ('howitzer', ['buggy', 'light', 'airdefence']), ('uav', ['buggy', 'laser', 'airdefence']), ('bomber', ['airdefence', 'buggy']), ('radar', ['buggy', 'light']), ('artillery', ['airdefence', 'buggy'])]

RANK_AT = {p: n for n, p in RANKS}
def rank_at(rp): return [n for n, p in RANKS if p <= rp][-1]
def looks():
    js = "import('%s/src/journey/data/looks.js').then(m=>console.log(JSON.stringify({insignia:m.STICKERS,camo:m.CAMOS})))" % os.path.abspath(ROOT)
    return json.loads(subprocess.check_output(['node', '-e', js]))
def deed_battles(get):  # as looks.js counts them: half won, 17 units destroyed a battle
    k, n = next(iter(get.items()))
    return {'battles': n, 'won': 2 * n, 'destroyed': n / 17}.get(k)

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
    print(f"battles measured: {len(dmg['win'])} won, {len(dmg['loss'])} lost. Points a win / a loss: now {now[0]:.1f} / {now[1]:.1f}, proposed {new[0]:.1f} / {new[1]:.1f}. Parts {parts[0]:.0f} / {parts[1]:.0f}\n")
    n = lambda rp, w, r=new: rp / per(w, r)
    L = looks(); bad = []; own = lambda ok, text: ok or bad.append(text)
    pts = [s[0] for s in STOPS]; given = [g for s in STOPS for g in s[1:]]
    # the checks
    own(pts == sorted(set(pts)), 'the points rise'); own(all(p in pts for _, p in RANKS), 'every rank has a stop')
    own(all(dict(RANKS)[k] <= p for k, p in OLD_POINTS.items()), 'a rank of now asks for more points')
    where = lambda what, i: next((s[0] for s in STOPS if (what, i) in s[1:]), None)
    js = "import('%s/src/sim/kinds.js').then(m=>console.log(JSON.stringify(m.UNIT_KINDS)))" % os.path.abspath(ROOT)
    own(sorted(json.loads(subprocess.check_output(['node', '-e', js]))) == sorted(i for w, i in given if w == 'unit') == sorted(UNITS), 'every unit once')
    shop_c = [c for _, _, l in SHOP_CAMOS for c in l]
    road = {w: [i for k, i in given if k == w] for w in ('camo', 'insignia')}
    own(sorted(road['camo'] + shop_c) == sorted(c['id'] for c in L['camo']), 'every camo once: on the road or a deed with a price')
    own(len(set(road['insignia'])) == len(road['insignia']), 'an insignia twice')
    names = {w: {x['id']: x['name'] for x in L[w]} for w in L}
    for w in L:
        for x in L[w]:
            at = where(w, x['id'])
            if 'rank' in x['get']:
                own(at is not None and at <= OLD_POINTS[next(k for k, v in OLD_ID.items() if v == x['get']['rank'])], f"{x['id']} opens later than now")
            elif at and 'start' not in x['get']: own(round(n(at, .3)) <= deed_battles(x['get']), f"{x['id']} comes later on the road ({n(at, .3):.0f} battles) than its deed ({deed_battles(x['get']):.0f})")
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

    print('PACE\n| Rank | Points | Battles now, 30 / 50 / 70 % won | Proposed, 30 / 50 / 70 % won |\n|---|---|---|---|')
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
    shop = {}
    for x in deeds:
        r, price, _ = next(t for t in SHOP_INSIGNIA if deed_battles(x['get']) <= t[2]); shop.setdefault((r, price), []).append(x)
    total_c = sum(p * len(l) for _, p, l in SHOP_CAMOS); total_i = sum(p * len(l) for (_, p), l in shop.items()); units = sum(v[4] for v in UNITS.values())
    print('\nSHOP\n| From rank | Camos (price each) | Insignia (price each) |\n|---|---|---|')
    for (r, p, l), ((_, q), k) in zip(SHOP_CAMOS, shop.items()): print(f"| {r} | {', '.join(names['camo'][c] for c in l)} ({p}) | {', '.join(x['name'] for x in k)} ({q}) |")
    print(f'\nto buy: units {units}, camos {total_c}, insignia {total_i}, together {units + total_c + total_i}\n')
    print('MONEY\n| Rank | From battles, 50 % won | From the road | Together | Units to buy so far | Looks for sale so far |\n|---|---|---|---|---|---|')
    order = [r for r, _ in RANKS]
    for r, p, b in money:
        f = n(p, .5) * per(.5, parts); g = sum(x[1] for t in STOPS if t[0] <= p for x in t[1:] if x[0] == 'parts')
        look = sum(q * len(l) for k, q, l in SHOP_CAMOS if order.index(k) <= order.index(r)) + sum(q * len(l) for (k, q), l in shop.items() if order.index(k) <= order.index(r))
        print(f'| {r} | {f:.0f} | {g} | {f + g:.0f} | {b} | {look} |')
    lp = n(LOOP_STEP, .5); end = f + g; left = units + total_c + total_i - end
    print(f'\nloop: a stop every {lp:.1f} battles (50 %), {per(.5, parts) + LOOP_PARTS / lp:.0f} parts a battle; all bought {left / (per(.5, parts) + LOOP_PARTS / lp):.0f} battles after General at the latest (no deed done)')
    print('\nMOVED from deeds to the road'); 
    for w in ('camo', 'insignia'): print(f'{w}:', ', '.join(f"{x['name']} (was {next(iter(x['get'].items()))[1]} {next(iter(x['get']))}, now {where(w, x['id'])} points)" for x in sorted((x for x in L[w] if where(w, x['id']) and 'rank' not in x['get'] and 'start' not in x['get']), key=lambda x: where(w, x['id']))))
    print(f"\ncamos: 1 start, {len(road['camo']) - 1} road, {len(shop_c)} deeds. insignia: 6 start, {len(road['insignia'])} road, {len(deeds)} deeds")
    if bad: sys.exit(1)

if __name__ == '__main__': main()
