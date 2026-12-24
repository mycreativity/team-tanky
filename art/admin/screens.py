# Every screen of the admin (#455), as a function that returns a frame. Example numbers are invented unless a note says otherwise.
import json, math, random, subprocess
from kit import *

W, H_ = 1440, 1024
X, CW = 232, 1176   # the content: left edge and width, right of the rail
UNITS = json.loads(subprocess.check_output(['node', '--input-type=module', '-e', '''
import { RULES as r } from './src/sim/rules.js'; import { UNIT_NAMES as n } from './src/ui/names.js';
console.log(JSON.stringify(Object.keys(r.cost).filter((k) => k !== 'dragonfly').map((k) => ({ kind: k, name: n[k], cost: r.cost[k], ...r[k] }))));'''], cwd=ROOT, text=True))
BY = {u['name']: u for u in UNITS}
RANKS = ['Rookie', 'Corporal', 'Sergeant', 'Marine', 'Commander', 'Lieutenant', 'Captain', 'Spy', 'Colonel', 'General']
POINTS = [0, 100, 350, 900, 2000, 3500, 5500, 8000, 12000, 17000]
def unit(name): return os.path.join(UI, 'units', BY[name]['kind'] + '.png')
def face(rank): return os.path.join(UI, 'journey', f'portrait-{rank.lower()}.webp')
def tile(x, y, w, h, name): return F(x, y, w, h, [P(w * .06, h * .06, w * .88, h * .88, unit(name))], 'steel', 5, name='Unit · ' + name)

NAV = [('WATCH', [('overview', 'Overview', 'A02a'), ('players', 'Players', 'A03a'), ('battles', 'Battles', 'A04'), ('balance', 'Balance', 'A05'), ('speed', 'Speed', 'A06'), ('alerts', 'Alerts', 'A07')]),
       ('STEER', [('rules', 'Rules', 'A08a'), ('progress', 'Progress', 'A09a'), ('controls', 'Controls', 'A10')]),
       ('TRACE', [('releases', 'Releases', 'A11'), ('logs', 'Logs', 'A12'), ('audit', 'Change log', 'A13')]),
       ('LIBRARY', [('sounds', 'Sounds', 'A14')])]
SHOWN = {}   # code -> frame
NOTES = {}

def rail(on, alerts=3, changes=0):
    out = [F(20, 22, 38, 38, [P(4, 4, 30, 30, os.path.join(ROOT, 'assets', 'icons', 'icon-192.png'))], name='Logo'),
           H(66, 20, 'WOLFRAM VALLEY', 21), T(66, 43, 'Control room', 13, 'ink-2', lh=18)]
    y = 88
    for group, items in NAV:
        out.append(T(24, y, group, 12, 'ink-3', 700, lh=16, spacing=1)); y += 24
        for icon, label, to in items:
            cur = icon == on
            n = alerts if icon == 'alerts' else changes if icon == 'rules' else 0
            out.append(F(12, y, 176, 38, [cur and R(0, 9, 3, 20, 'accent', name='Current'), I(icon, 14, 9, 20, 'accent' if cur else 'ink-2'), T(46, 9, label, 15, 'ink' if cur else 'ink-2', 700 if cur else 500, lh=20),
                n and F(142, 9, 24, 20, [T(0, 2, str(n), 12, 'dark', 700, w=24, align='center', lh=16)], 'alert' if icon == 'alerts' else 'accent', 4, name='Count')], 'raised' if cur else None, 7, name='Nav · ' + label, goto=to))
            y += 40
        y += 16
    out += [L(20, 908, 180, 908), O(29, 935, 4, 'good'), T(42, 925, 'Server is up', 13, 'ink-2', lh=18), M(42, 945, 'live 26ff2ea', 12, 'ink-3', lh=16),
            I('lock', 21, 975, 16, 'ink-2'), T(42, 973, 'Signed in', 13, 'ink-2', lh=18), T(132, 973, 'Sign out', 13, 'ink', 700, lh=18)]
    return F(0, 0, 200, H_, out, 'rail', name='Rail')

def screen(code, title, on, head, sub, body, note, right=(), **k):
    f = F(0, 0, W, H_, [rail(on, **k) if on else None, on and H(X, 24, head, 36), on and T(X, 66, sub, 14, 'ink-2', lh=20), *right, *body], 'ground', name=f'{code} · {title}', clip=True)
    SHOWN[code], NOTES[code] = f, f'{code} · {note}'
def from_right(items, y=30, gap=10, edge=X + CW):
    out = []
    for make in reversed(items):
        d = make(0, y); edge -= d['width']; d['x'] = edge; edge -= gap; out.append(d)
    return out
def kpi(x, y, w, label, value, delta, tone, vals, color='blue', sub=None, goto=None):
    vw = width(value, 40, 800, 'Big Shoulders Display')
    return F(x, y, w, 128, [T(18, 14, label, 14, 'ink-2', 600, lh=20), H(18, 38, value, 40), delta and T(round(18 + vw + 10), 56, delta, 13, tone, 700, lh=18),
        sub and T(18, 96, sub, 13, 'ink-3', lh=18), vals and spark(w - 104, 84, 84, 26, vals, color)], 'panel', 10, 'line', 'Number · ' + label, goto)

rnd = random.Random(455)
DAYS = 30
new = [max(1, round(4 + i * .28 + rnd.uniform(-2, 3) + (9 if i == 19 else 5 if i == 20 else 0))) for i in range(DAYS)]
_n = sum(new); new = [round(v * 214 / _n) for v in new]; new[15] += 214 - sum(new)   # 214 new players in all, on every screen
back = [round(8 + i * 1.25 + rnd.uniform(-3, 4) + (4 if i % 7 in (2, 3) else 0)) for i in range(DAYS)]
active = [a + b for a, b in zip(new, back)]
DATES = ['24 Nov', '1 Dec', '8 Dec', '15 Dec', '22 Dec']
DAT = [0, 7 / 29, 14 / 29, 21 / 29, 28 / 29]

# ---------------------------------------------------------------- A01 sign in
def signin(code, title, state, note):
    err = state == 'wrong'; off = state == 'off'
    box = [H(40, 36, 'SIGN IN', 38), T(40, 84, 'The control room is only for the owner of the game.', 15, 'ink-2', w=380, lh=22)]
    if off:
        box += [F(40, 130, 380, 96, [I('alert' + 's', 16, 16, 20, 'warn'), T(48, 14, 'The server has no admin token', 15, 'ink', 700, lh=20), T(48, 36, 'Set ADMIN_TOKEN (32 characters or more) in Coolify and restart the game.', 14, 'ink-2', w=316, lh=20)], 'warn-dim', 8, name='Message'),
                button(40, 250, 'Try again', 'go', 'refresh', w=380, h=46)]
    else:
        box += [T(40, 134, 'Admin token', 14, 'ink', 700, lh=20), field(40, 160, 380, '•' * 32 if err else 'Paste the token', 'alert' if err else 'accent', mono=err, h=46, hint=not err),
                err and T(40, 212, 'This token is not right. Copy the whole line and try again.', 14, 'alert', 600, w=380, lh=20),
                F(40, 246, 20, 20, [I('check', 2, 2, 16, 'dark', 2.6)], 'accent', 4, name='Check box'), T(70, 246, 'Stay signed in on this browser', 14, 'ink', lh=20),
                button(40, 286, 'Sign in', 'go', w=380, h=46, goto='A02a')]
    box += [L(40, 364, 420, 364), T(40, 382, 'Lost the token? The README of the game says where it is kept.', 14, 'ink-2', w=380, lh=20)]
    screen(code, title, None, '', '', [
        P(0, 0, W, H_, os.path.join(UI, 'keyart', 'forged.jpg'), 'Key art', 'fill'), R(0, 0, W, H_, 'ground', name='Shade', opacity=.45),
        F(490, 264, 460, 460, box, 'panel', 14, 'edge', 'Sign in'), P(686, 176, 68, 68, os.path.join(ROOT, 'assets', 'icons', 'icon-192.png'), 'Logo')], note)
signin('A01a', 'Sign in', 'new', 'One sign in for the whole admin, in place of a question per section (today: "The Dashboard needs the admin token"). Kept in this browser (localStorage, as now). The page is public, so it does not say where the token is. A link such as /admin#logs opens that page after signing in. Data: exists.')
signin('A01b', 'Sign in · wrong token', 'wrong', 'The server answered 401: the stored token is forgotten and the field says what to do. Data: exists.')
signin('A01c', 'Sign in · server without a token', 'off', 'The server answered 503: it has no ADMIN_TOKEN of 32 characters. Data: exists.')

# ---------------------------------------------------------------- A02 overview
def period(v='Last 30 days'): return lambda x, y: select(x, y, 'Period', v)
def need(y, tone, title, sub, to, w=360):
    return F(0, y, w, 66, [R(0, 0, 4, 66, tone, name='Tone'), T(18, 11, title, 14, 'ink', 700, lh=20), T(18, 33, sub, 13, 'ink-2', lh=18), I('right', w - 30, 23, 18, 'ink-2')], 'raised', 6, name='Alert · ' + title, goto=to)
def bignums(y, items, gap=16):
    w = (CW - gap * (len(items) - 1)) / len(items)
    return [kpi(round(X + i * (w + gap)), y, round(w), *it) for i, it in enumerate(items)]
def growth(x, y, w, h, title='Active players per day', to='A03a'):
    p = Plot(64, 92, w - 92, h - 136, 0, 60, (0, 20, 40, 60), n=DAYS).bars(list(zip(back, new)), ('blue', 'teal')).below(DATES, DAT)
    p.mark(18.5 / 30, '10 minutes').mark(26.5 / 30, 'Rank road')
    return card(x, y, w, h, title, None, [legend(20, 42, [('Came back', 'blue'), ('New', 'teal')]), p.out], goto=to)
durs = [2, 3, 5, 4, 6, 9, 13, 19, 26, 31, 58]
def enddur(x, y, w, h, title='How long a battle lasts', sub=None):
    left = [2, 3, 4, 2, 2, 1, 1, 1, 0, 0, 0]; hq = [0, 0, 1, 2, 4, 8, 12, 18, 26, 31, 9]; time = [0] * 10 + [49]
    p = Plot(56, 92, w - 80, h - 136, 0, 60, (0, 20, 40, 60)).bars(list(zip(hq, time, left)), ('blue', 'violet', 'alert'), .18).below(['0', '1', '2', '3', '4', '5', '6', '7', '8', '9', '10 min'])
    return card(x, y, w, h, title, None, [legend(20, 42, [('HQ destroyed', 'blue'), ('Time ran out', 'violet'), ('Player left', 'alert')]), p.out], goto='A04')

screen('A02a', 'Overview', 'overview', 'OVERVIEW', 'How the game is doing, compared with the 30 days before', [
    bignums(108, [('Active players', '298', '+38%', 'good', active, 'blue', '214 are new', 'A03a'), ('Come back within 7 days', '41%', '+6 pt', 'good', [30, 31, 33, 32, 35, 36, 38, 41], 'blue', 'of new players', 'A03a'),
        ('Battles', '1 284', '+52%', 'good', [a * 1.4 for a in active], 'blue', '43 per day', 'A04'), ('Usual battle length', '8:42', '-0:31', 'ink-2', [9.4, 9.3, 9.2, 9.1, 9.2, 8.9, 8.8, 8.7], 'blue', 'half last longer', 'A04'),
        ('Seconds under 30 fps', '0.8%', '+0.5 pt', 'alert', [.3, .3, .2, .3, .3, .4, .7, .8], 'alert', 'on all phones', 'A06')]),
    growth(X, 252, 776, 348),
    F(X + 792, 252, 384, 348, [T(20, 15, 'Needs your attention', 16, 'ink', 700, lh=22), T(20, 38, 'Three things are outside their normal range', 13, 'ink-2', lh=18),
        F(12, 70, 360, 214, [need(0, 'alert', 'Slower on the OnePlus 7', '57 to 49 fps since the Rank road', 'A07'), need(74, 'warn', 'The Condor wins too often', '66% of the sides with it won', 'A05'), need(148, 'warn', 'More players leave early', '9% to 16% in the last 3 days', 'A04')], name='List'),
        T(20, 306, 'All alerts', 14, 'accent', 700, lh=20)], 'panel', 10, 'line', 'Attention', 'A07'),
    enddur(X, 616, 480, 376),
    card(X + 496, 616, 280, 376, 'Playing now', 'Refreshed every 10 seconds', [H(20, 72, '14', 56), T(80, 100, 'players online', 14, 'ink-2', lh=20), L(20, 150, 260, 150),
        [[T(20, 164 + i * 32, a, 14, 'ink-2', lh=20), T(160, 164 + i * 32, b, 14, 'ink', 700, w=100, align='right', lh=20)] for i, (a, b) in enumerate([('In battle', '8'), ('In the hangar', '5'), ('Searching', '1'), ('Battles running', '5'), ('Longest search', '0:18')])],
        L(20, 330, 260, 330), O(27, 351, 4, 'good'), T(40, 342, 'Server has room to spare', 13, 'ink-2', lh=18)]),
    card(X + 792, 616, 384, 376, 'What changed last', 'Releases and published values', [
        [F(12, 70 + i * 72, 360, 66, [I(ic, 10, 12, 20, c), T(42, 10, a, 14, 'ink', 700, lh=20), T(42, 32, b, 13, 'ink-2', lh=18), T(238, 11, d, 13, 'ink-3', w=112, align='right', lh=18)], None, name='Change · ' + a)
         for i, (ic, c, a, b, d) in enumerate([('releases', 'accent', 'Hangar faster', 'Release 26ff2ea', 'today 18:40'), ('rules', 'blue', 'Jackal a bit stronger', '3 values, version 12', '22 Dec'), ('releases', 'accent', 'Rank road', 'Release 8415f0a', '20 Dec'), ('progress', 'blue', 'Bison cheaper', '1 value, version 4', '19 Dec')])]], goto='A13')],
    'The first page after signing in. Every block opens its own page. Yellow flags in a chart are releases. Example numbers. Data: battles and speed exist; active and returning players need a daily row per player (server); playing now exists in the server, not in the API yet.',
    from_right([period(), lambda x, y: select(x, y, 'Who', 'Two people'), lambda x, y: button(x, y, 'Refresh', 'plain', 'refresh')]))

f = json.loads(json.dumps(SHOWN['A02a'])); f['name'] = 'A02c · Overview · a part could not be read'
k = next(i for i, c in enumerate(f['children']) if c['name'] == 'Card · Active players per day')
f['children'][k] = card(X, 252, 776, 348, 'Active players per day', None, [F(358, 100, 60, 60, [I('alerts', 14, 14, 32, 'warn')], 'warn-dim', 12, name='Not read'), T(188, 176, 'This part could not be read', 16, 'ink', 700, w=400, align='center', lh=22), T(188, 202, 'The server answered 500. The rest of the page is right.', 14, 'ink-2', w=400, align='center', lh=20), button(323, 244, 'Try again', 'plain', 'refresh', w=130)])
SHOWN['A02c'], NOTES['A02c'] = f, 'A02c · One part fails, the others stand (as now). It says what the server answered and can be tried again by itself. No answer at all: the same block over the whole page. A 401 leads to signing in (A01b). Data: exists.'
# today's real numbers: 23 December 2026, read from the live database
real = [1, 9, 8, 6, 14, 15, 10, 7, 0, 10, 4, 7, 7, 1, 6, 5, 11, 4]
few = lambda x, y: chip(x, y, 'Few battles', 'warn')
screen('A02b', 'Overview · today, few players', 'overview', 'OVERVIEW', 'How the game is doing. There is still little to compare with', [
    F(X, 108, CW, 58, [I('info', 18, 18, 22, 'blue'), T(52, 10, 'The game is just starting: 3 players', 15, 'ink', 700, lh=20), T(52, 30, 'Numbers that rest on fewer than 20 battles have a yellow label. Alerts start by themselves once there is enough.', 14, 'ink-2', lh=20)], 'blue-dim', 8, name='Message'),
    bignums(182, [('Players', '3', None, None, None, 'blue', '2 seen in the last 7 days', 'A03a'), ('Battles', '125', None, None, None, 'blue', 'since 6 December', 'A04b'), ('Two people', '19', None, None, None, 'blue', 'the rest had the computer', 'A04'), ('Average length', '9:01', None, None, None, 'blue', 'two people, 19 battles', 'A04'), ('Average speed', '55 fps', None, None, None, 'blue', '7 battles on 2 phones', 'A06')]),
    (lambda p: card(X, 326, 776, 330, 'Battles per day', 'All battles, also against the computer', [p.out]))(Plot(64, 84, 684, 196, 0, 15, (0, 5, 10, 15)).bars([(v,) for v in real], ('blue',)).below(['6 Dec', '', '', '', '10 Dec', '', '', '', '14 Dec', '', '', '', '18 Dec', '', '', '', '', '23 Dec'])),
    card(X + 792, 326, 384, 330, 'Needs your attention', None, [F(162, 80, 60, 60, [I('check', 14, 14, 32, 'good', 2.4)], 'good-dim', 12, name='All well'), T(32, 156, 'Nothing stands out', 16, 'ink', 700, w=320, align='center', lh=22), T(32, 182, '7 checks are waiting for more battles. The first one needs 10 battles.', 14, 'ink-2', w=320, align='center', lh=20), T(32, 262, 'See what is checked', 14, 'accent', 700, w=320, align='center', lh=20)], goto='A07'),
    card(X, 672, 580, 320, 'How battles between two people end', '19 battles, all levels', [
        [[T(20, 88 + i * 58, a, 14, 'ink', 600, lh=20), T(440, 88 + i * 58, b, 14, 'ink', 700, w=120, align='right', lh=20), hbar(20, 114 + i * 58, 540, s, c)] for i, (a, b, s, c) in enumerate([('HQ destroyed', '12 of 19', 12 / 19, 'blue'), ('Time ran out', '7 of 19', 7 / 19, 'violet'), ('Player left', '0 of 19', 0, 'alert')])]], few(472, 16)),
    card(X + 596, 672, 580, 320, 'Bought most', 'valley_04, 3 battles between two people', [
        [F(20, 72 + i * 58, 540, 50, [tile(0, 0, 72, 48, n), T(88, 4, n, 15, 'ink', 700, lh=20), T(88, 25, s, 13, 'ink-2', lh=18), hbar(280, 20, 170, v / 56), T(462, 14, str(v), 15, 'ink', 700, w=70, align='right', lh=20)], name='Unit row · ' + n) for i, (n, v, s) in enumerate([('Jackal', 56, '35 of them lost'), ('Lynx', 29, '24 of them lost'), ('Hare', 8, '6 of them lost'), ('Gecko', 7, 'all of them lost')])]], few(472, 16), goto='A05')],
    'The same page with the real numbers of 23 December 2026: 3 players. One message at the top says that there is little data; a number gets a label only where it matters, in place of "too few to judge" on every line. Data: exists.',
    from_right([period('All'), lambda x, y: select(x, y, 'Who', 'Everyone'), lambda x, y: button(x, y, 'Refresh', 'plain', 'refresh')]), alerts=0)

# ---------------------------------------------------------------- A03 players
PTABS = {'Growth': 'A03a', 'New players': 'A03d', 'Leaving': 'A03f', 'Friends': 'A03g', 'Looks': 'A03e', 'All players': 'A03b'}
def strip(items, step=196): return [F(X + 588 + i * step, 100, step - 8, 48, [H(0, 4, v, 34), T(round(width(v, 34, 800, 'Big Shoulders Display')) + 10, 6, a, 13, 'ink', 700, lh=18), T(round(width(v, 34, 800, 'Big Shoulders Display')) + 10, 24, b, 13, c, 600, lh=18)], name='Number · ' + a) for i, (v, a, b, c) in enumerate(items)]
weeks = [('24 Nov', 31, [100, 48, 35, 29, 26]), ('1 Dec', 38, [100, 51, 37, 31]), ('8 Dec', 64, [100, 55, 42]), ('15 Dec', 47, [100, 58]), ('22 Dec', 34, [100])]
weeks = [(d, sum(new[i * 7:i * 7 + 7]), v) for i, (d, _, v) in enumerate(weeks)]
def cohort(x, y):
    out = [T(20, 74, 'Joined in the week of', 12, 'ink-3', w=140, lh=16)] + [T(150 + i * 78, 74, t, 12, 'ink-3', w=74, align='center', lh=16) for i, t in enumerate(['First week', 'Week 2', 'Week 3', 'Week 4', 'Week 5'])]
    for r, (d, n, vals) in enumerate(weeks):
        yy = 100 + r * 42
        out += [T(20, yy + 2, d, 14, 'ink', 700, lh=18), T(20, yy + 20, f'{n} players', 12, 'ink-3', lh=16)]
        for i, v in enumerate(vals):
            a = 1 if v == 100 else v / 100 * .8; mix = lambda lo, hi: round(lo + (hi - lo) * a)
            c = f'#{mix(0x1b, 0x38):02X}{mix(0x2b, 0xa6):02X}{mix(0x36, 0xee):02X}'
            d2 = F(150 + i * 78, yy, 74, 38, [T(0, 9, f'{v}%', 14, 'dark' if v > 70 else 'ink', 700, w=74, align='center', lh=20)], None, 3, name=f'{d} week {i + 1}'); d2['props']['fill'] = c; d2['_fill'] = c
            out.append(d2)
    return card(x, y, 572, 340, 'Do new players come back?', 'Share of each week\'s new players that played again', out)
ranksN = [79, 66, 53, 41, 26, 15, 9, 6, 2, 1]
def ladder(x, y, w=588, h=340):
    out = []; step = (w - 40) / 10
    for i, (r, n) in enumerate(zip(RANKS, ranksN)):
        cx = 20 + i * step; bh = n / 79 * 122
        out += [T(cx, 216 - bh - 22, str(n), 14, 'ink', 700, w=step, align='center', lh=18), R(round(cx + 8), round(216 - bh), round(step - 16), round(bh), 'blue', name='Bar'), P(cx + step / 2 - 19, 226, 38, 38, face(r), r, 'fill', 4), T(cx - 6, 272, str(i + 1), 13, 'ink-2', 700, w=step + 12, align='center', lh=16)]
    return card(x, y, w, h, 'Where players are on the ladder', 'Active players per rank, Rookie (1) to General (10)', out + [T(20, 304, 'Half of the players are Corporal or lower. Median time to Sergeant: 6 days.', 13, 'ink-2', lh=18)], goto='A09a')
def funnel(x, y):
    steps = [('Opened the game', 286), ('Chose a name', 214), ('Played a battle', 188), ('Played a second', 147), ('Came back another day', 98)]
    out = []
    for i, (s, n) in enumerate(steps):
        yy = 74 + i * 48
        out += [T(20, yy, s, 14, 'ink', 600, lh=18), hbar(200, yy + 3, 250, n / 286, h=14), T(462, yy, str(n), 14, 'ink', 700, w=40, align='right', lh=18), i and T(200, yy + 20, f'{round(100 * (1 - n / steps[i - 1][1]))}% stop here', 12, 'alert' if i == 4 else 'ink-3', 600, lh=16)]
    return card(x, y, 572, 332, 'The first days, step by step', 'Where new players stop', out)
def often(x, y):
    h = [12, 9, 7, 9, 10, 8, 5, 4]
    lab = ['1', '2', '3-4', '5-7', '8-12', '13-20', '21-30', '30+']
    n = [79, 47, 45, 41, 35, 25, 16, 10]
    p = Plot(60, 84, 500, 176, 0, 80, (0, 20, 40, 60, 80)).bars([(v,) for v in n], ('blue',)).below(lab)
    return card(x, y, 588, 332, 'How much people play', 'Players by the number of battles in this period', [p.out, T(20, 298, '8.6 battles a player, 0.7 more than before. 26 players play half of all battles.', 13, 'ink-2', lh=18)])
screen('A03a', 'Players · growth', 'players', 'PLAYERS', 'Who comes, who stays and how far they get', [
    tabs(X, 104, list(PTABS), 'Growth', PTABS),
    strip([('412', 'players in all', '+214 this period', 'good'), ('41%', 'back within 7 days', '+6 points', 'good'), ('26%', 'still here in week 5', 'first group only', 'ink-2')]),
    F(X, 160, CW, 0.5, [], name='Space'),
    cohort(X, 164), ladder(X + 588, 164), funnel(X, 660 - 140), often(X + 588, 660 - 140),
    card(X, 868, CW, 128, 'In words', None, [T(20, 44, 'The last group stays best so far: 58% came back in week 2, against 48% of the first group. Most players that stop, stop between their second battle and the next day.', 15, 'ink', w=780, lh=22), T(20, 96, 'Written by fixed rules from the numbers above.', 13, 'ink-3', lh=18), button(988, 45, 'See all players', 'plain', 'players', 'A03b', w=168)])],
    'Players as a group: retention per week of joining, the ladder, the first steps and how much people play. Example numbers. Data: ranks and names exist. Retention and activity need a row per player per day (server), because only the last 50 results of a player are kept. "Opened the game" comes from Umami.',
    from_right([period(), lambda x, y: select(x, y, 'Platform', 'All')]))

people = [('Saffier', 'Commander', 2790, 'today 18:54', 0, 55, 8.9, 'iPhone', None), ('Wolfram', 'Captain', 6120, 'today 18:53', 0, 61, 8.6, 'Android', None), ('Ironmole', 'Lieutenant', 3910, 'today 18:05', 0, 72, 6.1, 'Android', 'Wins unusually fast'),
          ('Mistral', 'Commander', 2210, 'today 17:58', 88, 50, 8.4, 'Android', None), ('Duinrat', 'Sergeant', 640, 'yesterday', 32, 47, 9.2, 'iPhone', None), ('Kapitein_K', 'Marine', 1480, 'yesterday', 66, 52, 9.0, 'Android', None), ('Brombeer', 'Corporal', 210, '21 Dec', 11, 36, 9.8, 'Android', None),
          ('Zandhaas', 'Rookie', 9, '20 Dec', 3, 0, 4.2, 'iPhone', 'Left 3 of 3 battles'), ('Oma_Truus', 'Corporal', 330, '12 Dec', 14, 43, 9.5, 'iPhone', 'Away for 11 days'), ('Staalmus', 'Sergeant', 810, '11 Dec', 29, 48, 9.1, 'Android', None)]
def plist():
    cols = [(20, 'Player'), (268, 'Rank'), (450, 'Last played'), (580, 'Battles'), (670, 'Won'), (790, 'Usual length'), (910, 'Phone'), (1000, 'Worth a look')]
    out = [[T(x, 14, t, 13, 'ink' if t == 'Last played' else 'ink-3', 700, lh=18) for x, t in cols], I('down', 532, 15, 14, 'ink'), row_line(44, CW, 0)]
    for i, (n, r, rp, last, b, won, d, ph, flag) in enumerate(people):
        y = 45 + i * 64; b = round(rp / (.2 * won + 3))   # 23 points a win, 3 a loss
        out.append(F(1, y, CW - 2, 63, [P(19, 11, 40, 40, face(r), r, 'fill', 5), T(72, 21, n, 15, 'ink', 700, lh=20), T(267, 12, r, 14, 'ink', 600, lh=18), T(267, 32, f'{nice(rp)} points', 13, 'ink-3', lh=18), T(449, 22, last, 14, 'ink-2', lh=20), T(579, 22, str(b), 14, 'ink', lh=20),
            T(669, 22, f'{won}%', 14, 'ink', 700, lh=20), hbar(711, 28, 56, won / 100, h=6), T(789, 22, f'{int(d)}:{round(d % 1 * 60):02d}', 14, 'ink', lh=20), T(909, 22, ph, 14, 'ink-2', lh=20), flag and chip(999, 20, flag, 'warn')], None, name='Player · ' + n, goto='A03c'))
        if i < 9: out.append(L(20, y + 63, CW - 20, y + 63))
    return F(X, 208, CW, 690, out, 'panel', 10, 'line', 'Players')
screen('A03b', 'Players · all', 'players', 'PLAYERS', '412 players, the last to play first', [tabs(X, 104, list(PTABS), 'All players', PTABS), field(X, 156, 360, 'Search a call sign  ( / )', mono=False, h=38, hint=True, icon='search'), select(X + 372, 156, 'Rank', 'All'), select(X + 372 + 122, 156, 'Phone', 'All'), select(X + 372 + 256, 156, 'Show', 'Everyone'), from_right([lambda x, y: button(x, y, 'Download', 'plain', 'download')], 156),
    plist(), T(X, 916, '1 to 10 of 412', 14, 'ink-2', lh=20), from_right([lambda x, y: button(x, y, 'Previous', 'off', 'left'), lambda x, y: button(x, y, 'Next', 'plain')], 908)],
    'Search, sort by a column, filter, open a player. "Worth a look" is filled by the alert rules. Example names. Data: exists (players, results), needs an address for reading in the admin API.')

def pdetail():
    rp = [0, 60, 130, 260, 410, 640, 900, 1180, 1520, 2010, 2380, 2760, 3190, 3910]
    p = Plot(64, 84, 660, 208, 0, 4000, (0, 1000, 2000, 3000, 4000), n=14).area(rp).line(rp).below(['10 Dec', '13 Dec', '16 Dec', '19 Dec', '23 Dec'], [0, 3 / 13, 6 / 13, 9 / 13, 1])
    ups = [(2, 'Corporal'), (4, 'Sergeant'), (6, 'Marine'), (9, 'Commander'), (12, 'Lieutenant')]
    marks = [P(p.u(i) - 15, p.v(rp[i]) - 44, 30, 30, face(r), r, 'fill', 4) for i, r in ups]
    rows = [('18:05', 'Won', 'HQ destroyed', '4:12', 'Grutto', '+23', 'alert'), ('17:58', 'Won', 'HQ destroyed', '5:03', 'Mistral', '+24', None), ('17:40', 'Lost', 'Time ran out', '10:00', 'Wolfram', '+4', None), ('17:21', 'Won', 'HQ destroyed', '4:48', 'Veldmuis', '+23', None), ('16:55', 'Won', 'Player left', '1:36', 'Ijsvogel', '+20', None)]
    return [F(X, 24, 90, 26, [I('left', 0, 4, 18, 'ink-2'), T(22, 3, 'Players', 14, 'ink-2', 700, lh=20)], name='Back', goto='A03b'),
        P(X, 60, 84, 84, face('Lieutenant'), 'Lieutenant', 'fill', 8), H(X + 104, 58, 'IRONMOLE', 40), T(X + 104, 104, 'Lieutenant, 3 910 points. Joined 10 December, played today 18:05. Signed in with Google, 4 friends', 15, 'ink-2', lh=22), chip(X + 104, 130, 'Wins unusually fast', 'warn'),
        [F(X + i * 238, 172, 224, 84, [T(16, 11, a, 13, 'ink-2', 600, lh=18), H(16, 32, b, 32), T(round(26 + width(b, 32, 800, 'Big Shoulders Display')), 45, c, 13, 'ink-3', lh=18)], 'panel', 8, 'line', 'Number · ' + a) for i, (a, b, c) in enumerate([('Battles', '225', '16 a day'), ('Won', '72%', 'usual 49%'), ('Usual length', '6:06', 'usual 8:42'), ('Left early', '1%', 'usual 9%'), ('Speed', '58 fps', 'OnePlus 7')])],
        card(X, 272, 760, 340, 'Rank points', 'With each new rank', [p.out, marks]),
        card(X + 776, 272, 400, 340, 'Takes into battle', 'Share of the battles, last 50', [[F(20, 72 + i * 50, 360, 44, [tile(0, 0, 64, 42, n), T(78, 11, n, 14, 'ink', 700, lh=20), hbar(170, 16, 130, s / 100), T(310, 11, f'{s}%', 14, 'ink', 700, w=50, align='right', lh=20)], name='Unit row · ' + n) for i, (n, s) in enumerate([('Hare', 96), ('Fox' if 'Fox' in BY else 'Gecko', 90), ('Jackal', 74), ('Viper', 52), ('Lynx', 30)])]]),
        card(X, 628, 760, 368, 'Last battles', None, [[T(x, 46, t, 13, 'ink-3', 700, lh=18) for x, t in [(20, 'Today'), (90, 'Result'), (170, 'How'), (310, 'Length'), (400, 'Against'), (640, 'Points')]],
            [[L(20, 72 + i * 56, 740, 72 + i * 56), T(20, 90 + i * 56, a, 14, 'ink-2', lh=20), T(90, 90 + i * 56, b, 14, 'good' if b == 'Won' else 'ink', 700, lh=20), T(170, 90 + i * 56, c, 14, 'ink', lh=20), T(310, 90 + i * 56, d, 14, 'ink', 700 if fl else 400, lh=20), T(400, 90 + i * 56, e, 14, 'ink', lh=20), T(640, 90 + i * 56, g, 14, 'ink', 700, lh=20)] for i, (a, b, c, d, e, g, fl) in enumerate(rows)]], T(630, 17, 'All battles', 14, 'accent', 700, w=110, align='right', lh=20), goto='A04b'),
        card(X + 776, 628, 400, 368, 'Actions', 'Every action asks for a reason and is kept', [
            [F(12, 68 + i * 58, 376, 54, [I(ic, 10, 17, 20, c), T(44, 8, a, 14, c, 700, lh=20), T(44, 28, b, 13, 'ink-2', lh=18), I('right', 346, 18, 18, 'ink-3')], 'raised' if i < 4 else 'alert-dim', 6, name='Action · ' + a) for i, (ic, c, a, b) in enumerate([('progress', 'ink', 'Correct rank points or parts', 'Now 3 910 points and 480 parts'), ('user', 'ink', 'Change the call sign', 'When a name is not acceptable'), ('download', 'ink', 'Download everything about this player', 'For a privacy request'), ('lock', 'ink', 'Pause this player', 'Not in battles with people until a date'), ('close', 'alert', 'Delete this player', 'Cannot be undone')])]], goto='A13')]
screen('A03c', 'Players · one player', 'players', '', '', pdetail(), 'One player: progress, habits, battles and actions. A number stands next to what is usual, so an odd one shows. Example. Data: results exist (last 50); the line of rank points can be read from them. Actions are new and need the server; each goes to the change log.')
SHOWN['A03c']['children'] = [c for c in SHOWN['A03c']['children'] if c.get('text') != '']

# ---- new players: the same 214 as in the weeks above
LOOKS = json.loads(subprocess.check_output(['node', '--input-type=module', '-e', '''
import { STICKERS, CAMOS } from './src/journey/data/looks.js'; console.log(JSON.stringify({ camo: CAMOS, sticker: STICKERS }));'''], cwd=ROOT, text=True))
joined = new
def newest(x, y):
    rows = [('Klaproos', 'today 18:31', 'iPhone', 'Won', 2, 'Store'), ('Tank_Tim', 'today 18:02', 'Android', 'Lost', 1, 'Invited by Wolfram'), ('Vos_82', 'today 17:26', 'Android', 'Not yet', 0, 'Store'), ('Bosuil', 'today 16:48', 'Android', 'Lost', 3, 'Store'), ('Regenpijp', 'today 15:10', 'iPhone', 'Left', 1, 'Store'), ('Snorhaan', 'today 13:37', 'Android', 'Won', 5, 'Invited by Saffier')]
    out = [T(a, 46, t, 13, 'ink-3', 700, lh=18) for a, t in [(20, 'Player'), (170, 'Joined'), (290, 'Phone'), (390, 'First battle'), (510, 'Battles'), (590, 'Came from')]]
    for i, (n, d, ph, f, b, src) in enumerate(rows):
        yy = 72 + i * 48
        out += [L(20, yy, 740, yy), F(20, yy + 4, 720, 40, [T(0, 10, n, 14, 'ink', 700, lh=20), T(150, 10, d, 14, 'ink-2', lh=20), T(270, 10, ph, 14, 'ink-2', lh=20), T(370, 10, f, 14, {'Won': 'good', 'Left': 'alert', 'Not yet': 'ink-3'}.get(f, 'ink'), 700, lh=20), T(490, 10, str(b), 14, 'ink', lh=20), T(570, 10, src, 14, 'ink-2', lh=20)], name='Player · ' + n, goto='A03c')]
    return card(x, y, 760, 376, 'The newest players', None, out, T(630, 17, 'All 214', 14, 'accent', 700, w=110, align='right', lh=20))
nd = Plot(60, 100, 680, 196, 0, 20, (0, 5, 10, 15, 20)).bars([(v,) for v in joined], ('teal',)).below(DATES, [(i + .5) / 30 for i in (0, 7, 14, 21, 28)]).mark(18.5 / 30, '10 minutes').mark(26.5 / 30, 'Rank road')
def shares(rows, total, color='blue', y0=78, step=60):
    return [[T(20, y0 + i * step, a, 14, 'ink', 600, lh=18), T(250, y0 + i * step, b, 14, 'ink', 700, w=130, align='right', lh=18), hbar(20, y0 + 26 + i * step, 360, v / total, c or color, 10)] for i, (a, v, b, c) in enumerate(rows)]
def countries():
    rows = [('Netherlands', 131, '48% came back'), ('Belgium', 34, '47% came back'), ('Germany', 21, '43% came back'), ('United Kingdom', 11, 'too few to judge'), ('United States', 8, 'too few to judge'), ('Other', 9, '5 countries')]
    return card(X, 912, CW, 100, 'Countries', None, [[T(20 + i * 192, 44, n, 14, 'ink', 600, lh=18), T(20 + i * 192, 44, f'{v}, {round(100 * v / 214)}%', 14, 'ink', 700, w=172, align='right', lh=18), hbar(20 + i * 192, 66, 172, v / 131, h=8), T(20 + i * 192, 78, b, 12, 'ink-3', lh=16)] for i, (n, v, b) in enumerate(rows)])
screen('A03d', 'Players · new', 'players', 'PLAYERS', 'Who is new, how they came in and what their first battle did', [tabs(X, 104, list(PTABS), 'New players', PTABS),
    strip([(str(joined[-1]), 'new today', f'{joined[-2]} yesterday', 'ink-2'), ('88%', 'played a battle', '188 of 214', 'ink-2'), ('46%', 'came another day', '98 of 214', 'ink-2')]),
    card(X, 164, 760, 340, 'New players per day', 'The day they chose a name', [nd.out]),
    card(X + 776, 164, 400, 340, 'What the first battle does', 'Share that came back another day', [shares([('Won it', 64, '64% of 81', 'good'), ('Lost it', 48, '48% of 83', None), ('Left it', 25, '25% of 24', 'alert')], 100), T(20, 268, 'A first battle that is lost costs players. Leaving it costs more.', 13, 'ink-2', w=360, lh=18)]),
    newest(X, 520),
    card(X + 776, 520, 400, 376, 'How they found the game', '214 new players', [shares([('Google Play', 121, '121, 57%', None), ('App Store', 46, '46, 21%', None), ('Invited by a player', 47, '47, 22%', 'teal')], 214), L(20, 268, 380, 268), T(20, 284, 'Invited players stay longer', 14, 'ink', 700, lh=20), T(20, 306, '62% came back another day, against 41% of the others.', 14, 'ink-2', w=360, lh=20)]), countries()],
    'New players on their own: how many a day, what the first battle does, the newest names and where they came from. Example numbers. Data: the day of joining and invitations exist (players.created, invites). First battle and coming back need results that are kept (now the last 50) and a row per player per day. The store follows from the app, which must send it. Country: Umami can show it for visits, not per player; for this card the server looks it up from the address at the first visit and keeps only the country, never the address.',
    from_right([period(), lambda x, y: select(x, y, 'Platform', 'All')]))

# ---- leaving: drop-off (when they stop) and churn (how many stop)
churn = [27, 26, 28, 25, 24, 24, 23, 21, 19, 18]   # per week of the last battle; the last two weeks cannot be known yet
def leaving():
    p = Plot(60, 84, 664, 172, 0, 40, (0, 10, 20, 30, 40), lambda v: f'{v}%', n=12)
    u = p.u(9.5); p.out.append(F(u, 84, round(724 - u, 1), 172, [T(0, 76, 'Not known yet', 13, 'ink-2', 600, w=round(724 - u), align='center', lh=18)], 'raised', name='Not known yet'))
    p.line(churn + [None, None], 'alert').below(['29 Sep', '20 Oct', '10 Nov', '1 Dec', '15 Dec'], [0, 3 / 11, 6 / 11, 9 / 11, 1])
    q = Plot(60, 84, 492, 172, 0, 100, (0, 25, 50, 75, 100), lambda v: f'{v}%', n=8)
    still = [100, 78, 69, 58, 47, 44, 33, 21]
    q.area(still).line(still).below(['1', '2', '3', '5', '8', '10', '20', '50'], [i / 7 for i in range(8)])
    q.out += [O(q.u(1), q.v(78), 5, 'alert', 'panel'), T(q.u(1) + 14, q.v(78) - 22, '22% stop after one battle', 13, 'alert', 700, lh=18)]
    why = [('Left the battle early', 31, 9), ('Lost three in a row', 28, 12), ('Seconds under 30 fps', 14, 4), ('Searched over 30 s', 11, 6)]
    wr = [[T(20, 82 + i * 42, a, 14, 'ink', 600, lh=20), hbar(190, 82 + i * 42, 250, b / 40, 'alert', 8), hbar(190, 94 + i * 42, 250, c / 40, 'steel', 6), T(450, 82 + i * 42, f'{b}%', 14, 'ink', 700, w=44, align='right', lh=20), T(500, 83 + i * 42, f'usual {c}%', 13, 'ink-3', w=68, align='right', lh=18)] for i, (a, b, c) in enumerate(why)]
    risk = [('Staalmus', 'Sergeant', 64, 'every day', '12 days'), ('Oma_Truus', 'Corporal', 28, 'every 2 days', '11 days'), ('Koperwiek', 'Marine', 87, 'every day', '8 days')]
    rl = [T(a, 46, t, 13, 'ink-3', 700, lh=18) for a, t in [(20, 'Player'), (220, 'Battles'), (310, 'Played'), (440, 'Quiet for')]]
    for i, (n, rk, b, ev, q2) in enumerate(risk):
        yy = 70 + i * 44; rl += [L(20, yy, 552, yy), F(20, yy + 3, 532, 40, [P(0, 2, 34, 34, face(rk), rk, 'fill', 4), T(46, 9, n, 14, 'ink', 700, lh=20), T(200, 9, str(b), 14, 'ink', lh=20), T(290, 9, ev, 14, 'ink-2', lh=20), T(420, 9, q2, 14, 'warn', 700, lh=20)], name='Player · ' + n, goto='A03c')]
    gone = [96, 44, 21, 11, 5, 2]; g = []
    for i, n in enumerate(gone):
        cx = 20 + i * 91; bh = max(2, n / 96 * 70)
        g += [T(cx, 166 - bh - 20, str(n), 14, 'ink', 700, w=91, align='center', lh=18), R(cx + 14, round(166 - bh), 63, round(bh), 'alert', name='Bar'), T(cx - 4, 172, RANKS[i], 12, 'ink-2', w=99, align='center', lh=16)]
    return [card(X, 164, 760, 292, 'Players who stop, per week', 'Of the players of that week: the share that never played again. Gone means 14 days without a battle', [p.out]),
        card(X + 776, 164, 400, 292, 'Where everybody is now', '412 players', [shares([('Played this week', 171, '171, 42%', 'good'), ('Quiet for 7 to 13 days', 62, '62, 15%', 'warn'), ('Gone, 14 days or more', 179, '179, 43%', 'alert')], 412, step=66)]),
        card(X, 472, 572, 292, 'After how many battles they stop', 'Share of new players that plays on after so many battles', [q.out]),
        card(X + 588, 472, 588, 292, 'What happened just before', 'Last day of players who left (red) against a usual day (grey)', [wr, T(20, 256, 'These go together. That does not prove the cause.', 13, 'ink-3', lh=18)]),
        card(X, 780, 572, 212, 'Regular players going quiet', None, rl, T(442, 17, 'All 14', 14, 'accent', 700, w=110, align='right', lh=20)),
        card(X + 588, 780, 588, 212, 'At which rank they stopped', 'All 179 players who are gone', g)]
screen('A03f', 'Players · leaving', 'players', 'PLAYERS', 'How many stop, when they stop and what happened before', [tabs(X, 104, list(PTABS), 'Leaving', PTABS),
    strip([('18%', 'stop per week', '6 points better', 'good'), ('62', 'quiet now', '7 to 13 days', 'warn'), ('23', 'came back', 'after 14 days away', 'good')]), leaving()],
    'Churn (how many stop in a week) and drop-off (after which battle, at which rank). Somebody is gone after 14 days without a battle, so the last two weeks stay open instead of looking good. Example numbers. Data: ranks and the last change of a player exist. The rest needs a row per player per day and results that are kept (now the last 50). The 14 days can be changed at the limits of Alerts.',
    from_right([period(), lambda x, y: select(x, y, 'Platform', 'All')]))

# ---- friends: signed in or not, invitations, friends
def versus(rows, a, b, top):
    out = [legend(20, 62, [(a, 'blue'), (b, 'steel')])]
    for i, (t, u, v, tu, tv) in enumerate(rows):
        yy = 94 + i * 46
        out += [T(20, yy, t, 14, 'ink', 600, lh=20), hbar(200, yy, 270, u / top[i], 'blue', 9), hbar(200, yy + 13, 270, v / top[i], 'steel', 9), T(476, yy - 5, tu, 13, 'ink', 700, w=76, align='right', lh=18), T(476, yy + 11, tv, 13, 'ink-2', w=76, align='right', lh=18)]
    return out
def friends():
    steps = [('Link shared', 340, 'by 96 players'), ('Link opened', 183, '54% of the links'), ('Accepted', 76, '42% of those'), ('New in the game', 47, 'the other 29 played already'), ('Played together', 41, '54% of those who accepted')]
    fn = [[T(20, 72 + i * 42, a, 14, 'ink', 600, lh=18), hbar(170, 75 + i * 42, 330, n / 340, 'teal' if i == 3 else 'blue', 12), T(508, 72 + i * 42, str(n), 14, 'ink', 700, w=44, align='right', lh=18), T(170, 90 + i * 42, b, 12, 'ink-3', lh=16)] for i, (a, n, b) in enumerate(steps)]
    many = Plot(60, 84, 508, 158, 0, 200, (0, 50, 100, 150, 200)).bars([(v,) for v in (168, 71, 52, 41, 38, 29, 13)], ('blue',)).below(['none', '1', '2', '3', '4-5', '6-10', '11+'])
    inv = [('Saffier', 'Commander', 31, 9, 14), ('Wolfram', 'Captain', 22, 6, 17), ('Mistral', 'Commander', 18, 4, 8)]
    il = [T(a, 46, t, 13, 'ink-3', 700, lh=18) for a, t in [(20, 'Player'), (220, 'Shared'), (320, 'New players'), (450, 'Friends')]]
    for i, (n, rk, a, b, c) in enumerate(inv):
        yy = 70 + i * 44; il += [L(20, yy, 552, yy), F(20, yy + 3, 532, 40, [P(0, 2, 34, 34, face(rk), rk, 'fill', 4), T(46, 9, n, 14, 'ink', 700, lh=20), T(200, 9, str(a), 14, 'ink', lh=20), T(300, 9, str(b), 14, 'good', 700, lh=20), T(430, 9, str(c), 14, 'ink', lh=20)], name='Player · ' + n, goto='A03c')]
    sg = Plot(60, 74, 500, 100, 0, 50, (0, 25, 50), lambda v: f'{v}%', n=5); sg.area([12, 19, 27, 33, 38]).line([12, 19, 27, 33, 38]).below(['24 Nov', '1 Dec', '8 Dec', '15 Dec', '22 Dec'], [i / 4 for i in range(5)])
    return [card(X, 164, 572, 292, 'Signed in or not', '157 of 412 players signed in: 99 with Google, 58 with Apple', [versus([('Back in week 2', 71, 44, '71%', '44%'), ('Battles a player', 13, 5.2, '13', '5.2'), ('Gone for 14 days', 22, 57, '22%', '57%')], 'Signed in', 'Not signed in', (100, 20, 100)), T(20, 244, '255 players lose their rank when they lose their phone.', 14, 'warn', 700, lh=20)]),
        card(X + 588, 164, 588, 292, 'How many friends players have', 'On average 2.3. Of the players with friends: 3.9', [many.out]),
        card(X, 472, 572, 292, 'From invitation to friend', 'Last 30 days', fn),
        card(X + 588, 472, 588, 292, 'What friends do', '244 players have a friend, 168 have none', [versus([('Back in week 2', 68, 39, '68%', '39%'), ('Battles a player', 11.4, 4.6, '11.4', '4.6')], 'With friends', 'Without', (100, 20)), L(20, 194, 568, 194),
            [[H(20 + i * 184, 208, v, 32), T(20 + i * 184, 250, t, 13, 'ink-2', lh=18)] for i, (v, t) in enumerate([('231', 'challenges sent'), ('164', 'accepted and played'), ('22%', 'of battles are of friends')])]]),
        card(X, 780, 572, 212, 'Who invites most', None, il, T(442, 17, 'All 96', 14, 'accent', 700, w=110, align='right', lh=20)),
        card(X + 588, 780, 588, 212, 'Share of players that signed in', 'Per week', [sg.out])]
screen('A03g', 'Players · friends', 'players', 'PLAYERS', 'Who signed in, who invites and who has friends', [tabs(X, 104, list(PTABS), 'Friends', PTABS),
    strip([('38%', 'signed in', '157 of 412', 'ink-2'), ('340', 'links shared', 'by 96 players', 'ink-2'), ('2.3', 'friends a player', '+0.6', 'good')]), friends()],
    'Signed in or not, invitations and friends. Example numbers. Data: friends, who is friends since when, and one link per player exist (#393). NOT there yet: signing in (#389; players.account is empty for everybody), a count of links shared, opened and accepted, and of challenges sent. The app only knows that the share sheet was used, not whether the message was sent, so the screen says "shared".',
    from_right([period(), lambda x, y: select(x, y, 'Platform', 'All')]))

# ---- looks: what players wear now, and what they could wear
LOOK = {k: {l['name']: l for l in v} for k, v in LOOKS.items()}
def lookpic(kind, n, w, h):
    f = os.path.join(UI, 'journey', LOOK[kind][n]['file'])
    return P(0, 0, w, h, f, n, 'fill', 5) if kind == 'camo' else F(0, 0, w, h, [P(w / 2 - h / 2 + 3, 3, h - 6, h - 6, f, n)], 'raised', 5, name='Insignia · ' + n)
def toplist(x, y, kind, title, rows):
    out = [T(a, 46, t, 13, 'ink-3', 700, w=w, align='right' if w else 'left', lh=18) for a, t, w in [(20, 'Look', None), (330, 'Worn by', 60), (404, 'Of those who have it', 156)]]
    for i, (n, worn, have) in enumerate(rows):
        yy = 72 + i * 60; pic = lookpic(kind, n, 72, 48); pic['x'], pic['y'] = 20, yy + 6
        out += [L(20, yy, 560, yy), pic, T(106, yy + 20, n, 15, 'ink', 700, lh=20), hbar(222, yy + 25, 104, worn / rows[0][1]), T(330, yy + 20, str(worn), 14, 'ink', 700, w=60, align='right', lh=20), T(418, yy + 20, f'of {have}', 13, 'ink-3', w=68, align='right', lh=20), T(500, yy + 20, f'{round(100 * worn / have)}%', 14, 'good' if round(100 * worn / have) >= 25 else 'ink', 700, w=60, align='right', lh=20)]
    return card(x, y, 580 if kind == 'camo' else 580, 564, title, None, out)
CT = [('Woodland', 74, 298), ('Ocean', 46, 178), ('Jungle', 31, 141), ('Desert', 28, 219), ('Snow', 24, 153), ('Zebra', 19, 62), ('Night', 14, 71), ('Swamp', 11, 100)]
ST = [('Skull', 52, 184), ('Star', 38, 298), ('Wolf', 34, 100), ('Bolt', 29, 298), ('Crosshair', 27, 298), ('Flame', 23, 236), ('Shield', 17, 298), ('Hawk', 12, 143)]
HARD = [('camo', 'Fleck', 2, 165), ('camo', 'City', 3, 115), ('camo', 'Urban', 3, 92), ('sticker', 'Sandbags', 0, 108), ('sticker', 'Jerrycan', 1, 116), ('sticker', 'Binoculars', 2, 153)]
def hardly():
    out = []
    for i, (k, n, a, b) in enumerate(HARD):
        pic = lookpic(k, n, 60, 40); pic['x'], pic['y'] = 0, 2
        out.append(F(20 + i * 191, 74, 182, 44, [pic, T(70, 2, n, 14, 'ink', 700, lh=20), T(70, 23, f'{a} of {b}', 13, 'ink-2', lh=18)], name='Look · ' + n))
    return card(X, 744, CW, 138, 'Hardly worn', 'Many players have these and almost nobody picks them', out)
screen('A03e', 'Players · looks', 'players', 'PLAYERS', 'Which camos and insignia players wear', [tabs(X, 104, list(PTABS), 'Looks', PTABS),
    strip([(str(len(LOOKS['camo'])), 'camos', '31 worn now', 'ink-2'), (str(len(LOOKS['sticker'])), 'insignia', '54 worn now', 'ink-2'), ('75%', 'changed the camo', 'not Woodland', 'ink-2')]),
    toplist(X, 164, 'camo', 'Most used camos', CT), toplist(X + 596, 164, 'sticker', 'Most used insignia', ST), hardly(), T(X, 902, 'Green: a quarter or more of the players who have it, wear it. That says more than the number alone: everybody starts with Woodland.', 13, 'ink-3', lh=18)],
    'The most used camos and insignia (stickers in the code), also as a share of the players who have them open, and the ones nobody picks. The names, pictures and numbers of looks are real, the counts are examples. Data: exists (players.camo, players.sticker, owned) for what is worn now. A line over time needs a count per day.',
    from_right([lambda x, y: select(x, y, 'Sort', 'Worn by most'), lambda x, y: select(x, y, 'Rank', 'All'), lambda x, y: select(x, y, 'Show', 'Active players')]))

# ---------------------------------------------------------------- A04 battles
def heat(x, y, w, h):
    out = []; d = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']; cw = (w - 84) / 24
    for r in range(7):
        out.append(T(20, 76 + r * 30, d[r], 13, 'ink-2', lh=18))
        for c in range(24):
            v = math.exp(-((c - 20) / 2.6) ** 2) + (.75 * math.exp(-((c - 15) / 3.2) ** 2) if r > 4 or r == 2 else .15 * math.exp(-((c - 13) / 2) ** 2))
            v = min(1, v * (1.1 if r > 3 else .8) * rnd.uniform(.8, 1.1)); mix = lambda lo, hi: round(lo + (hi - lo) * v)
            out.append(R(round(64 + c * cw, 1), 72 + r * 30, round(cw - 2, 1), 27, f'#{mix(0x22, 0x38):02X}{mix(0x28, 0xa6):02X}{mix(0x2d, 0xee):02X}', 2, name=f'{d[r]} {c}:00'))
    out += [T(round(64 + c * cw - 20), 288, f'{c}:00', 12, 'ink-3', w=round(cw + 40), align='center', lh=16) for c in (0, 6, 12, 18, 23)]
    return card(x, y, w, h, 'When people play', 'Battles per hour of the week, Dutch time', out)
def trend(x, y, w, h):
    med = [9.4, 9.5, 9.3, 9.2, 9.3, 9.1, 9.2, 9.0, 9.1, 8.9, 8.8, 8.7, 8.8, 8.6, 8.7]; lo = [m - 2.1 for m in med]; hi = [min(10, m + .9) for m in med]
    p = Plot(56, 92, w - 84, h - 140, 4, 10, (4, 6, 8, 10), lambda v: f'{v:g}:00', n=15).area(hi, 'blue', .16, lo).line(med).below(DATES, DAT).mark(18 / 29, '10 minutes').mark(26 / 29, 'Rank road')
    return card(x, y, w, h, 'Battle length over time', None, [legend(20, 42, [('Usual length', 'blue'), ('Half of all battles', 'blue-dim')]), p.out])
def sides(x, y, w, h):
    out = []
    for i, (l, a, b, n, tone) in enumerate([('valley_04', 52, 48, 744, None), ('valley_03', 47, 53, 311, None), ('valley_02', 61, 39, 128, 'warn'), ('island_04', 50, 50, 101, None)]):
        yy = 82 + i * 56
        out += [T(20, yy, l, 14, 'ink', 700, lh=18), T(20, yy + 18, f'{n} battles', 12, 'ink-3', lh=16), T(130, yy + 7, f'{a}%', 14, tone or 'ink', 700, w=44, align='right', lh=20), R(184, yy + 10, round((w - 268) * a / 100) - 1, 14, tone or 'blue', 2, name='Side 1'), R(184 + round((w - 268) * a / 100) + 1, yy + 10, round((w - 268) * b / 100) - 1, 14, 'steel', 2, name='Side 2'), T(w - 74, yy + 7, f'{b}%', 14, 'ink', 700, w=54, align='right', lh=20)]
    mid = 184 + (w - 268) / 2
    return card(x, y, w, h, 'Is each level fair?', None, [legend(20, 42, [('Side 1 wins', 'blue'), ('Side 2 wins', 'steel')]), out, L(mid, 74, mid, 296, 'ink-3', 1, [3, 3])])
def mode(x, y, w, h):
    share = [(.58, 'blue', 'Two people', '744'), (.27, 'violet', 'Computer filled in', '347'), (.15, 'steel', 'Chose the computer', '193')]
    out = []; a = -math.pi / 2; cx, cy, r = 96, 178, 58
    for s, c, *_ in share:
        b = a + s * 2 * math.pi - .05; big = 1 if s > .5 else 0
        out.append(V(f'M{cx + r * math.cos(a):.2f} {cy + r * math.sin(a):.2f}A{r} {r} 0 {big} 1 {cx + r * math.cos(b):.2f} {cy + r * math.sin(b):.2f}', c, 20, name='Part')); out[-1]['props']['strokeCap'] = 'none'
        a += s * 2 * math.pi
    out += [T(cx - 40, cy - 14, '58%', 20, 'ink', 700, w=80, align='center', lh=28)]
    out += [[R(196, 108 + i * 50 + 5, 10, 10, c, 2, name='Key'), T(214, 108 + i * 50, n, 14, 'ink', 600, lh=20), T(214, 128 + i * 50, f'{v} battles, {round(s * 100)}%', 13, 'ink-2', lh=18)] for i, (s, c, n, v) in enumerate(share)]
    return card(x, y, w, h, 'Who they play against', 'A person was found within 11 s, usually', out)
BT = {'Charts': 'A04', 'All battles': 'A04b'}
screen('A04', 'Battles', 'battles', 'BATTLES', 'How long battles last, how they end and when they are played', [
    bignums(108, [('Battles', '1 284', '+52%', 'good', [a * 1.4 for a in active], 'blue', '43 per day'), ('Usual length', '8:42', '-0:31', 'ink-2', [9.4, 9.3, 9.2, 9.1, 9.2, 8.9, 8.8, 8.7], 'blue', 'half last longer'), ('Ended with an HQ', '61%', '+7 pt', 'good', [50, 52, 53, 55, 58, 61], 'blue', '28% on time'), ('Left early', '9%', '+3 pt', 'alert', [6, 6, 5, 6, 7, 9], 'alert', '16% in 3 days', 'A07'), ('First extension after', '0:21', None, None, [24, 23, 23, 22, 21, 21], 'blue', 'usual start')]),
    enddur(X, 252, 580, 352), trend(X + 596, 252, 580, 352),
    sides(X, 620, 400, 332), mode(X + 416, 620, 368, 332), heat(X + 800, 620, 376, 332), F(X, 966, CW, 34, [T(0, 7, 'Every chart opens the battles behind it. Hover a bar for its number.', 14, 'ink-3', lh=20)], name='Hint')],
    'Game duration first: the length of every battle coloured by how it ended, and the usual length over time with releases marked. Example numbers. Data: exists (table games); hour of the day exists; time to find a person needs one more field.',
    from_right([lambda x, y: tabs(x, y, list(BT), 'Charts', BT), period(), lambda x, y: select(x, y, 'Level', 'All'), lambda x, y: select(x, y, 'Who', 'Two people')]))

BL = [('today 18:53', 'Wolfram', 'Saffier', 1, 'HQ destroyed', '7:44'), ('today 18:05', 'Ironmole', 'Grutto', 0, 'HQ destroyed', '4:12'), ('today 17:58', 'Ironmole', 'Mistral', 0, 'HQ destroyed', '5:03'), ('today 17:40', 'Ironmole', 'Wolfram', 1, 'Time ran out', '10:00'), ('today 17:21', 'Veldmuis', 'Ironmole', 1, 'HQ destroyed', '4:48'), ('today 16:55', 'Ironmole', 'Ijsvogel', 0, 'Player left', '1:36'), ('today 16:31', 'Mistral', 'Saffier', 0, 'Time ran out', '10:00'), ('today 16:02', 'Grutto', 'Veldmuis', 0, 'HQ destroyed', '8:51'), ('today 15:40', 'Wolfram', 'Mistral', None, 'Draw', '10:00'), ('today 15:12', 'Saffier', 'Grutto', 0, 'HQ destroyed', '9:20')]
def blist():
    out = [[T(x, 14, t, 13, 'ink-3', 700, lh=18) for x, t in [(20, 'Ended'), (130, 'Side 1'), (250, 'Side 2'), (370, 'How'), (500, 'Length')]]]
    for i, (t, a, b, win, how, d) in enumerate(BL):
        cur = i == 0; share = (int(d.split(':')[0]) * 60 + int(d.split(':')[1])) / 600
        out.append(F(1, 44 + i * 76, 678, 76, [L(19, 0, 659, 0), cur and R(0, 1, 3, 74, 'accent', name='Current'), T(19, 28, t, 14, 'ink-2', lh=20)] + [[T(x, 28, n, 14, 'ink' if win == k else 'ink-2', 700 if win == k else 400, lh=20), win == k and T(x, 48, 'won', 12, 'good', 700, lh=16)] for k, (x, n) in enumerate([(129, a), (249, b)])] + [T(369, 28, how, 14, 'alert' if how == 'Player left' else 'ink', lh=20), T(499, 28, d, 14, 'ink', 700, lh=20), hbar(549, 34, 108, share, {'Time ran out': 'violet', 'Draw': 'violet', 'Player left': 'alert'}.get(how, 'blue'), 8)], 'raised' if cur else None, name='Battle · ' + t))
    return F(X, 108, 680, 820, out, 'panel', 10, 'line', 'Battles')
def bdetail():
    out = [T(20, 16, 'Wolfram against Saffier', 20, 'ink', 700, lh=26), T(20, 44, 'Today 18:46 to 18:53 on valley_04. Saffier won', 14, 'ink-2', lh=20), [F(20 + i * 148, 78, 140, 66, [T(12, 8, a, 12, 'ink-2', 600, lh=16), H(12, 28, b, 26)], 'raised', 6, name='Number · ' + a) for i, (a, b) in enumerate([('Length', '7:44'), ('Release', '26ff2ea'), ('Rules', 'VERSION 12')])]]
    for k, (n, r, x) in enumerate([('Wolfram', 'Captain', 20), ('Saffier', 'Commander', 248)]):
        out += [P(x, 164, 44, 44, face(r), r, 'fill', 5), T(x + 54, 165, n, 15, 'ink', 700, lh=20), T(x + 54, 186, 'Side 1, lost' if k == 0 else 'Side 2, won', 13, 'good' if k else 'ink-2', 600, lh=18)]
        out += [[T(x, 226 + i * 26, a, 14, 'ink-2', lh=20), T(x + 110, 226 + i * 26, b[k], 14, 'ink', 700, w=94, align='right', lh=20)] for i, (a, b) in enumerate([('HQ left', ('0%', '62%')), ('Spent', ('4.1M', '4.3M')), ('First extension', ('0:19', '0:24')), ('Speed', ('49 fps', '53 fps'))])]
        out += [T(x, 344, 'Bought and lost', 13, 'ink-3', 700, lh=18)]
        for i, (u, bo, lo) in enumerate([[('Jackal', 11, 9), ('Lynx', 6, 6), ('Viper', 3, 2), ('Hare', 3, 3)], [('Jackal', 9, 5), ('Condor', 3, 0), ('Bison', 4, 2), ('Gecko', 5, 4)]][k]): out += [tile(x, 370 + i * 48, 58, 39, u), T(x + 68, 378 + i * 48, u, 14, 'ink', 600, lh=20), T(x + 124, 378 + i * 48, f'{bo}, {lo} lost', 13, 'ink-2', w=80, align='right', lh=20)]
    out += [L(234, 164, 234, 556), T(20, 578, 'Seconds under 30 fps', 14, 'ink', 700, lh=20), T(20, 600, 'Wolfram: 1, in the fight at 3:33. Saffier: none.', 14, 'ink-2', lh=20), L(20, 640, 460, 640), button(20, 660, 'Logs of this battle', 'go', 'logs', 'A12', w=214), button(246, 660, 'Copy the seed', 'plain', 'copy', w=214), T(20, 716, 'With the seed the same map is played again in a test. A battle itself cannot be watched back: orders are not kept.', 13, 'ink-3', w=440, lh=18)]
    return F(X + 696, 108, 480, 820, out, 'panel', 10, 'line', 'Battle')
screen('A04b', 'Battles · one by one', 'battles', 'BATTLES', '1 284 battles, the newest first', [blist(), bdetail(), T(X, 948, '1 to 10 of 1 284', 14, 'ink-2', lh=20), from_right([lambda x, y: button(x, y, 'Previous', 'off', 'left'), lambda x, y: button(x, y, 'Next')], 940)],
    'The battles behind every chart: a chart, an alert and a log line open this list already filtered. One battle shows both sides, what they bought and lost, and the way to its logs. Example. Data: exists (games, results, speeds) but the release and the rules version, which the table games must keep.',
    from_right([lambda x, y: tabs(x, y, list(BT), 'All battles', BT), period(), lambda x, y: select(x, y, 'Level', 'All'), lambda x, y: select(x, y, 'Who', 'Two people')]))

# ---------------------------------------------------------------- A05 balance
bal = {'Jackal': (71, 52), 'Bison': (44, 49), 'Hare': (52, 55), 'Beetle': (21, 45), 'Lynx': (58, 51), 'Scorpion': (12, 56), 'Heron': (31, 47), 'Rhino': (8, 41), 'Mantis': (34, 53), 'Viper': (39, 58), 'Kestrel': (24, 38), 'Gecko': (63, 46), 'Condor': (27, 66)}
def scatter(x, y, w, h):
    px, py, pw, ph = 64, 92, w - 96, h - 148
    vx = lambda v: px + v / 80 * pw; vy = lambda v: py + ph - (v - 32) / 40 * ph
    out = [R(px, vy(57), pw, vy(43) - vy(57), 'good-dim', name='Fair band', opacity=.55), T(px + pw - 150, vy(57) + 6, 'Fair: 43 to 57% won', 12, 'good', 700, w=140, align='right', lh=16)]
    out += [[L(px, vy(t), px + pw, vy(t)), T(px - 50, vy(t) - 8, f'{t}%', 12, 'ink-3', w=42, align='right', lh=16)] for t in (40, 50, 60, 70)]
    out += [T(vx(t) - 30, py + ph + 8, f'{t}%', 12, 'ink-3', w=60, align='center', lh=16) for t in (0, 20, 40, 60, 80)]
    for n, (b, v) in bal.items():
        tone = 'warn' if not 43 <= v <= 57 else None
        nw = round(width(n, 12, 700) + 4)
        t = tile(vx(b) - 25, vy(v) - 17, 50, 34, n)
        if tone: t['props'].update(stroke=col(tone), strokeWeight=2, strokeAlign='outside')
        out += [t, F(vx(b) - nw / 2, vy(v) + 19, nw, 16, [T(0, 0, n, 12, tone or 'ink', 700, w=nw, align='center', lh=16)], name='Label · ' + n)]
    return card(x, y, w, h, 'Popular against strong', 'Right: taken by more sides. Up: those sides win more often', out + [T(px, h - 30, 'Share of sides that bought it', 12, 'ink-2', 600, w=pw, align='center', lh=16)])
LOST = {'Jackal': 63, 'Bison': 66, 'Hare': 75, 'Beetle': 52, 'Lynx': 71, 'Scorpion': 39, 'Heron': 47, 'Rhino': 77, 'Mantis': 44, 'Viper': 70, 'Kestrel': 61, 'Gecko': 72, 'Condor': 33}
def btable(x, y, w, h):
    cols = [(20, 'Unit'), (150, 'Won'), (222, 'Bought by'), (310, 'Lost')]
    out = [[T(a, 46, t, 13, 'ink' if t == 'Won' else 'ink-3', 700, lh=18) for a, t in cols], L(20, 70, w - 20, 70)]
    for i, (n, (b, v)) in enumerate(sorted(bal.items(), key=lambda k: -k[1][1])):
        yy = 74 + i * 41; tone = 'warn' if not 43 <= v <= 57 else 'ink'
        out += [tile(20, yy + 2, 50, 34, n), T(80, yy + 9, n, 14, 'ink', 600, lh=20), T(150, yy + 9, f'{v}%', 14, tone, 700, lh=20), T(222, yy + 9, f'{b}%', 14, 'ink', lh=20), T(310, yy + 9, f'{LOST[n]}%', 14, 'ink', lh=20)]
    return card(x, y, w, h, 'All units', None, out)
screen('A05', 'Balance', 'balance', 'BALANCE', 'Which units are used, which win and what they cost', [
    scatter(X, 108, 792, 620), btable(X + 808, 108, 368, 620),
    card(X, 744, 792, 250, 'The Condor wins too often', '66% of 340 sides with it won, since its release on 18 December', [
        tile(20, 76, 150, 100, 'Condor'), T(190, 76, 'What it does in a battle', 14, 'ink', 700, lh=20),
        [[T(190, 104 + i * 26, a, 14, 'ink-2', lh=20), T(390, 104 + i * 26, b, 14, 'ink', 700, lh=20), T(480, 104 + i * 26, c, 13, 'ink-3', lh=20)] for i, (a, b, c) in enumerate([('Cost', '200K', 'usual 142K'), ('Bought per battle', '1.4', 'usual 2.6'), ('Lost, of those bought', '33%', 'usual 58%'), ('Sides that bought it', '27%', 'usual 37%')])],
        button(612, 76, 'Open its values', 'go', 'rules', 'A08a', w=160), button(612, 124, 'See battles', 'plain', 'battles', 'A04b', w=160)], chip(725, 16, 'Alert', 'warn')),
    card(X + 808, 744, 368, 250, 'Buildings', 'Share of sides that built it', [[F(20, 70 + i * 42, 328, 38, [T(0, 9, n, 14, 'ink', 600, lh=20), hbar(150, 14, 116, s / 100), T(276, 9, f'{s}%', 14, 'ink', 700, w=52, align='right', lh=20)], name='Building · ' + n) for i, (n, s) in enumerate([('Wheeled extension', 88), ('Tracked extension', 81), ('Badger turret', 46), ('Hornet turret', 29)])]])],
    'Every unit as a picture on one chart; outside the green band it gets an orange edge. A tap on a unit shows it below, with the way to its values. Example numbers. Data: exists (table games). A win can come from more than the unit: the page says "won with it", never "won because of it".',
    from_right([period(), lambda x, y: select(x, y, 'Level', 'valley_04'), lambda x, y: select(x, y, 'Who', 'Two people')]))

# ---------------------------------------------------------------- A06 speed
rel = ['7 Dec', '9 Dec', '12 Dec', '15 Dec', '18 Dec', '20 Dec', '22 Dec', '23 Dec']
series = [('iPhone 14 Pro to 16', 'blue', [53, 53, 54, 52, 53, 52, 52, 52]), ('OnePlus 7', 'warn', [57, 58, 57, 57, 57, 50, 49, 49]), ('Pixel 8', 'teal', [59, 59, 60, 59, 60, 59, 59, 59]), ('Galaxy A54', 'violet', [44, 45, 44, 46, 46, 43, 42, 42])]
def phones(x, y, w, h):
    p = Plot(56, 92, w - 84, h - 140, 20, 60, (20, 30, 40, 50, 60), n=8)
    for n, c, v in series: p.line(v, c)
    p.below(rel)
    for t in p.out:
        if t['name'] in rel: i = rel.index(t['name']); t['x'] = p.u(i) - 45
    p.out += [L(p.x, p.v(30), p.x + p.w, p.v(30), 'alert', 1.5, [5, 4], 'Floor'), T(p.x + 6, p.v(30) + 4, 'Floor: 30 fps', 12, 'alert', 700, lh=16)]
    p.mark(5 / 7, 'Rank road')
    return card(x, y, w, h, 'Speed per phone, release by release', None, [legend(20, 42, [(n, c) for n, c, _ in series]), p.out])
rowsP = [('Galaxy A54', 86, 42, 19, '4.1%', 31, 'Graphics chip', 'alert'), ('OnePlus 7', 214, 49, 27, '1.2%', 38, 'Script', 'warn'), ('iPhone 14 Pro to 16', 402, 52, 28, '0.2%', 44, 'No one cause', None), ('Pixel 8', 131, 59, 47, '0%', 56, 'Nothing', None)]
def ptable(x, y, w, h):
    cols = [(20, 'Phone'), (210, 'Battles'), (290, 'Usual speed'), (400, 'Slowest second'), (520, 'Under 30 fps'), (622, 'HQ explosion'), (724, 'Waits for')]
    out = [[T(a, 46, t, 13, 'ink-3', 700, lh=18) for a, t in cols]]
    for i, (n, b, f, lo, u, boom, why, tone) in enumerate(rowsP):
        yy = 74 + i * 52
        out += [L(20, yy, w - 20, yy), T(20, yy + 16, n, 14, 'ink', 700, lh=20), T(210, yy + 16, str(b), 14, 'ink-2', lh=20), T(290, yy + 16, f'{f} fps', 14, 'ink', 700, lh=20), T(400, yy + 16, f'{lo} fps', 14, 'alert' if lo < 30 else 'ink', lh=20), T(520, yy + 16, u, 14, tone or 'ink', 700, lh=20), T(622, yy + 16, f'{boom} fps', 14, 'ink', lh=20), T(724, yy + 16, why, 14, 'ink-2', lh=20)]
    return card(x, y, w, h, 'Phones, the slowest first', None, out)
def zones(x, y, w, h):
    d = [('Fight', 46, 'warn'), ('HQ explosion', 41, 'warn'), ('Widest view', 48, 'blue'), ('Quiet', 57, 'blue'), ('Hangar', 55, 'blue'), ('Hangar opens', 38, 'warn')]
    return card(x, y, w, h, 'Which moment is slow', 'Usual speed on all phones', [[T(20, 74 + i * 34, a, 14, 'ink', lh=20), hbar(140, 79 + i * 34, w - 226, v / 60, c), T(w - 80, 74 + i * 34, f'{v} fps', 14, 'ink', 700, w=60, align='right', lh=20)] for i, (a, v, c) in enumerate(d)])
screen('A06', 'Speed', 'speed', 'SPEED', 'How smoothly the game runs on real phones', [
    phones(X, 108, 776, 396), zones(X + 792, 108, 384, 396 - 100),
    F(X + 792, 420, 384, 84, [R(0, 0, 4, 84, 'alert', name='Tone'), T(20, 12, 'OnePlus 7 lost 8 fps on 20 December', 15, 'ink', 700, lh=20), T(20, 34, 'In the release "Rank road"', 14, 'ink-2', lh=20), T(20, 56, 'Compare the two releases', 14, 'accent', 700, lh=20)], 'panel', 8, 'line', 'Finding', 'A11'),
    ptable(X, 520, 848, 300),
    card(X + 864, 520, 312, 300, 'What slow phones wait for', 'Seconds under 45 fps', [[T(20, 78 + i * 52, a, 14, 'ink', 600, lh=20), T(232, 78 + i * 52, f'{s}%', 14, 'ink', 700, w=60, align='right', lh=20), hbar(20, 104 + i * 52, 272, s / 100, c)] for i, (a, s, c) in enumerate([('Graphics chip', 48, 'blue'), ('Script', 31, 'violet'), ('Graphics process', 9, 'teal'), ('No single cause', 12, 'steel')])]),
    card(X, 836, CW, 158, 'Single battles', 'Newest first. A row opens the five slowest seconds', [[T(a, 66, t, 13, 'ink-3', 700, lh=18) for a, t in [(20, 'Time'), (150, 'Phone'), (380, 'Setting'), (500, 'Drawn at'), (640, 'Speed'), (740, 'Slowest second'), (890, 'Release')]],
        [[L(20, 88 + i * 34, CW - 20, 88 + i * 34)] + [T(a, 95 + i * 34, t, 14, c, lh=20) for a, t, c in zip((20, 150, 380, 500, 640, 740, 890), r, ('ink-2', 'ink', 'ink', 'ink', 'ink', 'ink', 'ink-2'))] for i, r in enumerate([('23 Dec 18:54', 'iPhone 14 Pro to 16', 'medium', '1278 x 589', '48 fps', '28 fps', 'aa9066b'), ('23 Dec 18:48', 'OnePlus 7', 'low', '1138 x 534', '59 fps', '52 fps', 'f8920fa')])]], T(1036, 17, 'All 833 battles', 14, 'accent', 700, w=120, align='right', lh=20))],
    'Real phones only: one line per phone against the floor of 30 fps, with releases on the axis. Everything of today\'s Speed part is here: per phone, per version, what the phone waited for, single battles, and the hangar (in "Which moment"). Mostly example numbers; the last table shows real ones. Data: exists (speeds, hangar_speeds).',
    from_right([period(), lambda x, y: select(x, y, 'Level', 'All'), lambda x, y: select(x, y, 'Where', 'Battles and hangar')]))

# ---------------------------------------------------------------- A07 alerts
AL = [('alert', 'Slower on the OnePlus 7', '57 to 49 fps since the Rank road', 'Speed', '2 h ago'), ('warn', 'The Condor wins too often', '66% of the sides with it won', 'Balance', 'yesterday'), ('warn', 'More players leave early', '9% to 16% in the last 3 days', 'Battles', 'yesterday')]
def alist():
    out = [T(20, 15, 'Open', 16, 'ink', 700, lh=22), T(20, 38, '3 alerts', 13, 'ink-2', lh=18)]
    for i, (c, a, b, k, t) in enumerate(AL):
        out.append(F(12, 68 + i * 92, 376, 84, [R(0, 0, 4, 84, c, name='Tone'), T(20, 11, a, 15, 'ink', 700, lh=20), T(20, 33, b, 13, 'ink-2', lh=18), T(20, 56, k, 13, 'ink-3', 700, lh=18), T(256, 56, t, 13, 'ink-3', w=106, align='right', lh=18)], 'raised' if i == 2 else None, 6, 'accent' if i == 2 else 'line', 'Alert · ' + a))
    out += [T(20, 362, 'Solved this month', 16, 'ink', 700, lh=22)]
    for i, (a, b) in enumerate([('valley_02 favoured side 1', 'Fixed in the release of 15 December'), ('Server restarted 4 times in an hour', 'Solved by itself, 14 December'), ('Hare hardly bought', 'Muted by you until 1 January')]):
        out += [L(20, 394 + i * 56, 380, 394 + i * 56), I('check', 20, 412 + i * 56, 18, 'good'), T(50, 402 + i * 56, a, 14, 'ink', 600, lh=20), T(50, 422 + i * 56, b, 13, 'ink-2', lh=18)]
    return F(X, 108, 400, 576, out, 'panel', 10, 'line', 'Alerts')
def leftline():
    v = [8, 7, 9, 8, 10, 9, 8, 9, 7, 8, 10, 9, 9, 8, 10, 9, 8, 9, 13, 16, 18]
    lo = [5] * 21; hi = [12] * 21
    p = Plot(56, 118, 672, 230, 0, 20, (0, 5, 10, 15, 20), lambda t: f'{t}%', n=21)
    p.out.append(R(p.x, p.v(12), p.w, p.v(5) - p.v(12), 'good-dim', name='Normal range', opacity=.7)); p.out.append(T(p.x + 8, p.v(12) + 5, 'Normal range', 12, 'good', 700, lh=16))
    p.line(v); p.out += [O(p.u(i), p.v(v[i]), 5, 'warn', 'panel') for i in (18, 19, 20)]
    p.below(['3 Dec', '8 Dec', '13 Dec', '18 Dec', '23 Dec'], [0, .25, .5, .75, 1]).mark(17 / 20, 'Rank road')
    return F(X + 416, 108, 760, 576, [T(20, 16, 'More players leave early', 20, 'ink', 700, lh=26), T(20, 44, 'Share of battles that a player left before the end, per day', 14, 'ink-2', lh=20), p.out,
        T(20, 392, 'What we know', 15, 'ink', 700, lh=20), [[O(26, 428 + i * 26, 3, 'ink-2'), T(40, 418 + i * 26, s, 14, 'ink', lh=20)] for i, s in enumerate(['It started on 21 December, one day after the release "Rank road".', 'Most leave in the first 2 minutes, 7 of 10 on the Galaxy A54.', 'Battles against the computer do not show it.'])],
        L(20, 508, 740, 508), button(20, 522, 'See the 41 battles', 'go', 'battles', 'A04b'), button(210, 522, 'See the logs', 'plain', 'logs', 'A12'), button(364, 522, 'Mute for a week'), button(630, 522, 'Solved', 'plain', 'check', w=110)], 'panel', 10, 'line', 'Alert')
def arules():
    rs = [('Speed falls after a release', '5 fps or more', True), ('Under the floor of 30 fps', '1% of the seconds', True), ('Unit outside the fair band', '43 to 57% won', True), ('One side of a level wins', '60% or more', True), ('Players leave early', 'outside the normal range', True), ('A player wins unusually fast', '3 times the usual', True), ('Errors or crashes', '10 in an hour', True), ('Fewer players than normal', '30% under the usual', False)]
    out = []
    for i, (a, b, on) in enumerate(rs):
        cx, cy = 20 + (i % 2) * 584, 66 + (i // 2) * 52
        out += [T(cx, cy + 4, a, 14, 'ink', 600, lh=20), T(cx, cy + 24, 'Speaks at: ' + b, 13, 'ink-2', lh=18), switch(cx + 508, cy + 11, on)]
    return card(X, 700, CW, 292, 'What is checked', 'Every hour, by fixed rules. A rule waits until there is enough to judge', out, T(1016, 17, 'Change the limits', 14, 'accent', 700, w=140, align='right', lh=20))
screen('A07', 'Alerts', 'alerts', 'ALERTS', 'What is outside its normal range, and since when', [alist(), leftline(), arules()],
    'Anomalies: a list, one opened with its normal range and what is known, and the rules with a switch each. The rules of today\'s "What stands out" are here with their limits; new ones: normal range from the days before, odd players, server errors. "What we know" compares the same number per release, phone and mode. Example. Data: rules can run on what exists; keeping, muting and the hourly check need the server.',
    from_right([lambda x, y: chip(x, y + 8, 'Last check 18:00', 'good', True), lambda x, y: button(x, y, 'Check now', 'plain', 'refresh')]))

# ---------------------------------------------------------------- A08 rules
CH = {'hp': 145, 'reload': .9}
def strip(x, y, w, key, val, new=None):
    vals = [u[key] for u in UNITS if isinstance(u.get(key), (int, float)) and u[key]]
    lo, hi = min(vals + [val, new or val]), max(vals + [val, new or val]); q = lambda v: round(x + 6 + (w - 12) * ((v - lo) / (hi - lo)) ** .6, 1)
    out = [R(x, y + 8, w, 4, 'raised', 2, name='Scale')] + [R(q(v) - 1, y + 4, 2, 12, 'ink-3', name='Other unit') for v in sorted(set(vals)) if v != val]
    out.append(O(q(val), y + 10, 6, 'ink', 'panel'))
    if new is not None: out.append(O(q(new), y + 10, 7, 'accent', 'panel'))
    return out
def groups(on='Jackal'):
    out = [field(12, 12, 236, 'Search a value  ( / )', mono=False, hint=True, icon='search'), T(20, 62, 'UNITS', 12, 'ink-3', 700, lh=16, spacing=1)]
    for i, u in enumerate(UNITS):
        n = u['name']; y = 84 + i * 40; cur = n == on
        out.append(F(8, y, 244, 38, [cur and R(0, 9, 3, 20, 'accent', name='Current'), tile(12, 4, 44, 30, n), T(68, 9, n, 14, 'ink' if cur else 'ink-2', 700 if cur else 500, lh=20), n == 'Jackal' and F(206, 9, 26, 20, [T(0, 2, '2', 12, 'dark', 700, w=26, align='center', lh=16)], 'accent', 4, name='Changed'), n == 'Bison' and F(206, 9, 26, 20, [T(0, 2, '1', 12, 'dark', 700, w=26, align='center', lh=16)], 'accent', 4, name='Changed')], 'raised' if cur else None, 6, name='Group · ' + n))
    y = 84 + len(UNITS) * 40 + 10
    out.append(T(20, y, 'THE BATTLE', 12, 'ink-3', 700, lh=16, spacing=1))
    for i, (n, c) in enumerate([('Match and money', 0), ('Buildings and power', 0), ('Ground and vision', 0), ('Computer player', 0)]): out.append(F(8, y + 22 + i * 36, 244, 34, [T(12, 7, n, 14, 'ink-2', 500, lh=20), I('right', 214, 8, 18, 'ink-3')], name='Group · ' + n))
    return F(X, 108, 260, 800, out, 'panel', 10, 'line', 'Groups')
def vrow(y, label, why, key, unit_, val, new=None, bad=None, w=900):
    f = nice(new if new is not None else val)
    return [T(20, y + 10, label, 15, 'ink', 700, lh=20), T(20, y + 32, why, 13, 'ink-2', lh=18), strip(380, y + 20, 240, key, val, new),
        field(650, y + 13, 92, bad or f, 'alert' if bad else 'accent' if new is not None else None), T(752, y + 21, unit_, 13, 'ink-2', lh=18),
        new is not None and [T(822, y + 12, f'was {nice(val)}', 13, 'ink-2', w=58, align='right', lh=18), F(842, y + 32, 38, 20, [T(0, 1, 'Undo', 13, 'accent', 700, w=38, align='right', lh=18)], name='Undo')]]
def sect(x, y, h, title, right, rows): return F(x, y, 900, h, [T(20, 14, title, 16, 'ink', 700, lh=22), right and T(516, 16, right, 13, 'ink-3', w=364, align='right', lh=18), [[row_line(46 + i * 66, 900), vrow(47 + i * 66, *r)] for i, r in enumerate(rows)]], 'panel', 10, 'line', 'Values · ' + title)
def tray(n=3, bad=False):
    return F(X, 924, CW, 72, [F(16, 18, 36, 36, [T(0, 7, str(n), 17, 'dark', 700, w=36, align='center', lh=22)], 'accent', 6, name='Count'), T(66, 14, f'{n} values changed, only in this browser', 15, 'ink', 700, lh=20),
        T(66, 36, 'One value is not allowed: fix the red field first' if bad else 'Jackal health, Jackal reload, Bison price', 14, 'alert' if bad else 'ink-2', lh=20),
        button(560, 17, 'Undo all', 'quiet', 'undo'), select(690, 17, 'Level', 'Small (valley_04)', 216), button(914, 17, 'Test', 'plain', 'battles'), button(1012, 17, 'Review and publish', 'off' if bad else 'go', goto='A08d', w=148)], 'raised', 10, 'accent', 'Changes')
def uhead(name='Jackal'):
    u = BY[name]
    guns = [q for q in UNITS if q.get('range')]
    place = lambda k, us=UNITS: (lambda n: f'{n}{"th" if 10 < n < 14 else {1: "st", 2: "nd", 3: "rd"}.get(n % 10, "th")} of {len(us)}')(1 + sum(q[k] > u[k] for q in us))
    big = [('Health', '145', 'was 130'), ('Damage per s', '11.1', 'was 10'), ('Range', '35 m', place('range', guns)), ('Top speed', '9.1 m/s', place('speedFactor')), ('Price', '100K', place('cost'))]
    return F(X + 276, 108, 900, 124, [F(0, 0, 900, 116, [tile(16, 13, 138, 90, name), H(172, 14, name.upper(), 34), T(172, 54, 'Light, 8 wheels', 14, 'ink-2', lh=20), T(172, 78, '29 values', 13, 'ink-3', lh=18),
        [[L(284 + i * 120, 22, 284 + i * 120, 94), T(298 + i * 120, 20, a, 12, 'ink-2', 600, lh=16), H(298 + i * 120, 40, b, 28, 'accent' if c.startswith('was') else 'ink'), T(298 + i * 120, 78, c, 13, 'ink-3', lh=18)] for i, (a, b, c) in enumerate(big)]], 'panel', 10, 'line', 'Unit')], name='Head')
J = BY['Jackal']
RT = {'One by one': 'A08a', 'Side by side': 'A08c'}
rright = lambda on: from_right([lambda x, y: chip(x, y + 8, 'Live: version 11', 'good', True), lambda x, y: tabs(x, y, list(RT), on, RT), lambda x, y: button(x, y, 'Copy changes', 'plain', 'copy'), lambda x, y: button(x, y, 'History', 'plain', 'audit', 'A13')])
screen('A08a', 'Rules · one unit', 'rules', 'RULES', 'Every number of a battle', [groups(), uhead(),
    sect(X + 276, 240, 246, 'Survive', 'White: live now. Yellow: your change. Lines: the other units', [('Health', 'Higher: it survives more hits', 'hp', 'points', J['hp'], 145), ('Size', 'Lower: harder to hit', 'size', 'times', J['size']), ('Slower when damaged', 'Speed it loses near the end', 'damageSlow', 'share', J['damageSlow'])]),
    sect(X + 276, 498, 246, 'Shoot', '11 more', [('Damage', 'Health one hit takes away', 'damage', 'points', J['damage']), ('Reload', 'Lower: it fires faster', 'reload', 's', J['reload'], .9), ('Range', 'How far it reaches on level ground', 'range', 'm', J['range'])]),
    F(X + 276, 756, 900, 46, [I('down', 16, 13, 18, 'ink-2'), T(46, 12, 'Move', 16, 'ink', 700, lh=22), T(100, 14, 'Speed, turning, hills and water', 14, 'ink-2', lh=20), T(780, 14, '7 values', 13, 'ink-3', w=100, align='right', lh=18)], 'panel', 8, 'line', 'Values · Move'),
    F(X + 276, 810, 900, 46, [I('down', 16, 13, 18, 'ink-2'), T(46, 12, 'Hide and be seen', 16, 'ink', 700, lh=22), T(182, 14, 'Stealth and muzzle flash', 14, 'ink-2', lh=20), T(780, 14, '2 values', 13, 'ink-3', w=100, align='right', lh=18)], 'panel', 8, 'line', 'Values · Hide'),
    F(X + 276, 864, 900, 46, [I('down', 16, 13, 18, 'ink-2'), T(46, 12, 'Only looks', 16, 'ink', 700, lh=22), T(134, 14, 'Muzzle place and craters. They change nothing in a battle', 14, 'ink-2', lh=20), T(780, 14, '3 values', 13, 'ink-3', w=100, align='right', lh=18)], 'panel', 8, 'line', 'Values · Looks'), tray()],
    'In place of one list of 2 600 lines: pick a unit, see what it is worth, change a number. Names in plain words; the code name (light.hp) shows on hover and is found by search. The scale shows the unit among the others. The bar below keeps every change until it is published; "Test" starts the offline battle against the computer as now. Live values are the real ones of 23 December 2026; the version number is an example. Data: exists.',
    rright('One by one'), changes=3)
screen('A08b', 'Rules · search and a wrong value', 'rules', 'RULES', 'Every number of a battle', [
    F(X, 108, CW, 62, [field(12, 11, 420, 'reload', 'accent', mono=False, h=40, icon='search'), T(450, 21, 'Found in units, turrets and the base', 14, 'ink-2', lh=20), T(1010, 21, 'Clear  ( Esc )', 14, 'accent', 700, w=146, align='right', lh=20)], 'panel', 10, 'line', 'Search'),
    F(X, 186, CW, 722, [[[i and row_line(i * 90, CW), tile(20, i * 90 + 21, 72, 48, n), T(110, i * 90 + 16, f'{n}: reload', 15, 'ink', 700, lh=20), M(110, i * 90 + 38, f'{BY[n]["kind"]}.reload', 13, 'ink-3', lh=18), T(110, i * 90 + 58, 'Allowed: at least 0.1. Default ' + nice(BY[n]['reload']), 13, 'ink-2', lh=18), strip(460, i * 90 + 35, 330, 'reload', BY[n]['reload'], .9 if n == 'Jackal' else None),
        field(830, i * 90 + 27, 110, '0' if n == 'Bison' else '0.9' if n == 'Jackal' else nice(BY[n]['reload']), 'alert' if n == 'Bison' else 'accent' if n == 'Jackal' else None), T(952, i * 90 + 35, 's', 13, 'ink-2', lh=18), n == 'Bison' and T(980, i * 90 + 26, 'Must be 0.1 or more. Without a pause it would fire forever.', 13, 'alert', 600, w=180, lh=18), n == 'Jackal' and T(980, i * 90 + 35, 'was 1', 13, 'ink-2', lh=18)] for i, n in enumerate(['Jackal', 'Bison', 'Hare', 'Beetle', 'Lynx', 'Scorpion', 'Heron', 'Rhino'])]], 'panel', 10, 'line', 'Found'), tray(4, True)],
    'Search goes through names, code names and explanations, over all groups. A value that is not allowed says why beside the field, and publishing waits. Data: exists (rules_limits.js).', rright('One by one'), changes=4)
def matrix():
    cols = [('Health', 'hp'), ('Damage', 'damage'), ('Reload', 'reload'), ('A second', None), ('Range', 'range'), ('Speed', 'speedFactor'), ('Price', 'cost'), ('Aim', 'accuracy'), ('Size', 'size')]
    cw = 108; out = [T(20, 16, 'Unit', 13, 'ink-3', 700, lh=18)]
    out += [T(180 + i * cw, 16, a, 13, 'ink' if a == 'Price' else 'ink-3', 700, w=cw - 16, align='right', lh=18) for i, (a, _) in enumerate(cols)]
    dps = lambda u: round(u['damage'] * (u.get('salvo') or 1) / u['reload'], 1) if u.get('reload') else 0
    for r, u in enumerate(sorted(UNITS, key=lambda u: u['cost'])):
        y = 46 + r * 53; out += [row_line(y, CW), tile(20, y + 7, 58, 39, u['name']), T(90, y + 16, u['name'], 14, 'ink', 700, lh=20)]
        for i, (a, k) in enumerate(cols):
            v = dps(u) if k is None else u.get(k); ch = {('Jackal', None): 11.1, ('Jackal', 'hp'): 145, ('Jackal', 'reload'): .9, ('Bison', 'cost'): 200000}.get((u['name'], k))
            if k and not v: s = '-'
            else: s = f'{(ch or v) // 1000}K' if k == 'cost' else nice(ch or v) if v else '-'
            mx = max((dps(q) if k is None else q.get(k) or 0) for q in UNITS); x = 180 + i * cw
            out.append(F(x, y + 5, cw - 8, 44, [T(0, 6, s, 14, 'accent' if ch else 'ink' if s != '-' else 'ink-3', 700, w=cw - 16, align='right', lh=20), v and hbar(cw - 16 - 72, 31, 72, (ch or v) / mx, 'accent' if ch else 'blue' if k else 'steel', 4)], 'accent-dim' if ch else None, 4, name=f'{u["name"]} · {a}'))
    return F(X, 108, CW, 800, out, 'panel', 10, 'line', 'Side by side')
screen('A08c', 'Rules · side by side', 'rules', 'RULES', 'All units next to each other', [matrix(), tray()], 'New: all units in one table, sorted by any column, to judge balance at a glance. A tap on a number changes it in place. "A second" is damage times shots over reload, worked out by the page. Live values are the real ones of 23 December 2026, the yellow ones an example. Data: exists.', rright('Side by side'), changes=3)

def dialog(code, title, base, x, y, w, h, kids, note):
    f = json.loads(json.dumps(SHOWN[base])); f['name'] = f'{code} · {title}'
    def dead(d):
        d['_goto'] = None; d['_skip'] = True
        for k in d.get('children', []): dead(k)
    dead(f); f['_skip'] = False
    f['children'] += [R(0, 0, W, H_, 'rail', name='Shade', opacity=.72), F(x, y, w, h, kids, 'panel', 14, 'edge', 'Dialog')]
    SHOWN[code], NOTES[code] = f, f'{code} · {note}'
def change(y, name, what, a, b, d, w):
    return F(28, y, w - 56, 58, [tile(10, 8, 62, 42, name), T(86, 9, name, 15, 'ink', 700, lh=20), T(86, 30, what, 13, 'ink-2', lh=18), T(300, 18, a, 15, 'ink-2', w=70, align='right', lh=22), I('right', 384, 20, 18, 'ink-3'), T(414, 18, b, 15, 'accent', 700, lh=22), T(w - 56 - 110, 19, d, 14, 'ink-2', w=96, align='right', lh=20)], 'raised', 7, name='Change · ' + name)
dialog('A08d', 'Rules · review and publish', 'A08a', 400, 176, 640, 672, [
    H(28, 24, 'PUBLISH 3 CHANGES', 32), T(28, 66, 'They become version 12, for every new battle. Running battles do not change.', 15, 'ink-2', lh=22), change(108, 'Jackal', 'Health', '130', '145', '+12%', 640), change(174, 'Jackal', 'Reload', '1 s', '0.9 s', '-10%', 640), change(240, 'Bison', 'Price', '220K', '200K', '-9%', 640),
    F(28, 314, 584, 72, [I('info', 16, 14, 20, 'blue'), T(48, 13, 'Check: the Jackal is already bought most', 14, 'ink', 700, lh=20), T(48, 35, '71% of the sides take it and 52% of them win.', 14, 'ink-2', lh=20)], 'blue-dim', 7, name='Check'),
    T(28, 406, 'Why?', 14, 'ink', 700, lh=20), T(70, 406, 'You read this back in the change log', 14, 'ink-3', lh=20), F(28, 432, 584, 76, [T(14, 11, 'Jackals died too fast against the Gecko', 15, 'ink', w=550, lh=22)], 'field', 6, 'accent', 'Reason', sw=2),
    T(28, 530, 'After 50 battles you get a report: before against after.', 14, 'ink-2', lh=20), switch(568, 528, True), L(28, 572, 612, 572), button(28, 594, 'Test first', 'plain', 'battles', h=46), button(326, 594, 'Back', 'quiet', h=46, w=90, goto='A08a'), button(424, 594, 'Publish now', 'go', h=46, w=188, goto='A13')],
    'Publishing always goes through this: what changes, from what to what, and why. In place of the one yellow button that went live at once. The check uses the numbers of Balance. A setting from an older version that no longer exists is listed here as "left out". Data: exists; the report needs the rules version in the table games.')

# ---------------------------------------------------------------- A09 progress
opens = {3: ['Rhino'], 1: ['Hare', 'Beetle', 'Lynx', 'Jackal', 'Gecko', 'Bison', 'Heron', 'Mantis', 'Viper', 'Kestrel', 'Condor'], 5: ['Scorpion']}
prices = {'Bison': 1000, 'Heron': 600, 'Mantis': 600, 'Viper': 600, 'Kestrel': 600, 'Condor': 600}
def lad():
    step = (CW - 40) / 10; out = []
    out.append(L(20 + step / 2, 113, CW - 20 - step / 2, 113, 'edge', 3))
    for i, r in enumerate(RANKS):
        x = 20 + i * step; c = x + step / 2; ch = i == 3
        out += [P(c - 33, 80, 66, 66, face(r), r, 'fill', 7), T(x, 154, r, 14, 'ink', 700, w=step, align='center', lh=20), F(c - 42, 180, 84, 34, [M(0, 7, nice(800 if ch else POINTS[i]), 14, 'ink', w=84, align='center', lh=20, weight=600)], 'field', 6, 'accent' if ch else 'edge', 'Field · ' + r, sw=2 if ch else 1), T(x, 220, 'was 900' if ch else ('start' if not i else f'{nice(round(POINTS[i] / 13))} battles'), 12, 'accent' if ch else 'ink-3', 600, w=step, align='center', lh=16)]
    return card(X, 108, CW, 252, 'The ladder', 'Points needed for each rank. Under it: battles it takes at the usual 13 points a battle', out)
def unlock():
    out = [L(20, 72, CW - 20, 72)]
    out += [T(20, 84, 'From the start', 14, 'ink-2', 700, lh=20), T(916, 84, 'Sergeant', 14, 'ink-2', 700, lh=20), T(1040, 84, 'Commander', 14, 'ink-2', 700, lh=20), L(898, 84, 898, 382)]
    def cell(x, y, n, w=138):
        p = prices.get(n); ch = n == 'Rhino'
        return F(x, y, w, 132, [tile(8, 8, w - 16, 66, n), T(10, 80, n, 14, 'ink', 700, lh=20), T(10, 101, 'was rank 5' if ch else f'{nice(p)} parts' if p else 'Free', 13, 'accent' if ch else 'ink-2', 600, lh=18)], 'raised', 7, 'accent' if ch else None, 'Unit · ' + n)
    out += [cell(20 + (i % 6) * 145, 112 + (i // 6) * 140, n) for i, n in enumerate(opens[1])] + [cell(916, 112, 'Rhino', 116), cell(1040, 112, 'Scorpion', 116)]
    out += [R(916, 252, 240, 132, None, 7, 'edge', 'Drop place', chamfer=True, dash=[5, 5]), T(932, 298, 'Drag a unit here to open it at another rank', 13, 'ink-2', w=208, align='center', lh=18)]
    return card(X, 376, CW, 400, 'Units and their price', 'Drag a unit to another rank, tap it to change its price', out)
def rewards():
    it = [('Win', '20', 'rank points'), ('Draw', '10', 'rank points'), ('Damage for 1 point', '900', 'damage'), ('Damage for 1 part', '30', 'damage')]
    return card(X, 792, CW, 116, 'What a battle gives', None, [[T(20 + i * 285, 46, a, 13, 'ink-2', 600, lh=18), field(20 + i * 285, 68, 90, b), T(120 + i * 285, 76, c, 13, 'ink-3', lh=18)] for i, (a, b, c) in enumerate(it)], T(540, 17, 'A usual win: 23 points and 87 parts', 14, 'ink', 600, w=616, align='right', lh=20))
def ptray(): return F(X, 924, CW, 72, [F(16, 18, 36, 36, [T(0, 7, '2', 17, 'dark', 700, w=36, align='center', lh=22)], 'accent', 6, name='Count'), T(66, 14, '2 values changed, only in this browser', 15, 'ink', 700, lh=20), T(66, 36, 'Marine from 800 points, Rhino from Sergeant', 14, 'ink-2', lh=20), button(884, 17, 'Undo all', 'quiet', 'undo'), button(1012, 17, 'Review and publish', 'go', w=148, goto='A09b')], 'raised', 10, 'accent', 'Changes')
screen('A09a', 'Progress', 'progress', 'PROGRESS', 'What players earn, when they rise and what that opens', [lad(), unlock(), rewards(), ptray()],
    'The whole way of a player on one page: ladder, units with their price, rewards. In place of four lists of numbers. The values are the real ones of 23 December 2026 with two example changes; battles per rank is worked out by the page. A unit that is not in the game yet stands apart with "not in the game yet". When #452 lands, the ladder scrolls sideways with 15 ranks. Data: exists.',
    from_right([lambda x, y: chip(x, y + 8, 'Live: version 4', 'good', True), lambda x, y: button(x, y, 'History', 'plain', 'audit', 'A13')]))
dialog('A09b', 'Progress · this cannot be taken back', 'A09a', 420, 232, 600, 560, [
    F(28, 28, 52, 52, [I('alerts', 12, 12, 28, 'alert')], 'alert-dim', 10, name='Warning'), H(98, 28, 'THIS GIVES UNITS AWAY FOR GOOD', 28), T(98, 62, 'A unit that a player has got can never be taken back.', 15, 'ink-2', lh=22),
    F(28, 108, 544, 70, [tile(12, 10, 76, 50, 'Rhino'), T(104, 13, 'Rhino', 15, 'ink', 700, lh=20), T(104, 35, 'From Commander (5) to Sergeant (3)', 14, 'ink-2', lh=20), T(408, 24, '94 players', 15, 'accent', 700, w=120, align='right', lh=22)], 'raised', 7, name='Unit'),
    T(28, 198, '94 players are between these ranks. They get the Rhino at once.', 15, 'ink', w=544, lh=22), T(28, 240, 'Why?', 14, 'ink', 700, lh=20), F(28, 266, 544, 60, [T(14, 11, 'The Rhino is hardly used; more players should try it', 15, 'ink', w=510, lh=22)], 'field', 6, 'edge', 'Reason'),
    T(28, 350, 'Type RHINO to go on', 14, 'ink', 700, lh=20), field(28, 376, 544, 'RHINO', 'accent', h=44), L(28, 446, 572, 446), button(28, 474, 'Back', 'quiet', h=46, goto='A09a'), button(362, 474, 'Give and publish', 'go', h=46, w=210, goto='A13')],
    'Only for a change that opens a unit at another rank, which can never be undone. It says how many players it reaches. In place of the browser\'s confirm. Data: the rule exists; the number of players needs the API.')

# ---------------------------------------------------------------- A10 controls
def control(y, title, sub, right, h=74, tone=None): return F(12, y, 556, h, [T(16, 14, title, 15, 'ink', 700, lh=20), T(16, 36, sub, 13, 'ink-2', w=350, lh=18), *right], 'raised', 7, tone, 'Control · ' + title)
screen('A10', 'Controls', 'controls', 'CONTROLS', 'Switches of the live game. They work at once, without a release', [
    F(X, 108, CW, 92, [O(38, 46, 9, 'good'), H(64, 18, 'THE GAME IS OPEN', 28), T(64, 52, '14 players online, 5 battles running', 14, 'ink-2', lh=20), *from_right([lambda x, y: button(x, y, 'Send a message'), lambda x, y: button(x, y, 'Close for maintenance', 'danger', 'lock')], 27, 12, CW - 20)], 'panel', 10, 'line', 'State'),
    card(X, 216, 580, 420, 'Battles', None, [control(52, 'Computer steps in', 'When no person is found', from_right([lambda x, y: select(x, y, 'After', '15 s')], 18, edge=540)), control(134, 'Play against the computer', 'The button in the hangar', [switch(496, 25, True)]), control(216, 'Most battles at once', 'An emergency brake for the server', from_right([lambda x, y: select(x, y, 'Limit', 'None')], 18, edge=540)), control(298, 'Levels in turn', 'Which valleys a battle can take place in', [T(400, 27, '1 of 6', 14, 'ink', 700, w=100, align='right', lh=20), I('right', 512, 27, 20, 'ink-2')])]),
    card(X + 596, 216, 580, 420, 'Units that can be used', 'Off: nobody can take it into a new battle. Players keep it', [
        [F(20 + (i % 5) * 109, 68 + (i // 5) * 114, 102, 106, [tile(6, 6, 90, 50, u['name']), T(8, 60, u['name'], 13, 'ink', 700, lh=18), (lambda s: (s.update(x=8), s)[1])(switch(8, 79, u['name'] != 'Condor'))], 'raised' if u['name'] != 'Condor' else 'warn-dim', 6, name='Unit · ' + u['name']) for i, u in enumerate(UNITS)]]),
    card(X, 652, 580, 342, 'App versions', 'Players per version, today', [[T(20, 74 + i * 40, a, 14, 'ink', 700, lh=20), M(20 + 90, 75 + i * 40, b, 13, 'ink-2', lh=18), hbar(220, 79 + i * 40, 250, s, c), T(484, 74 + i * 40, f'{round(s * 100)}%', 14, 'ink', 700, w=76, align='right', lh=20)] for i, (a, b, s, c) in enumerate([('Newest', 'aa9066b', .71, 'blue'), ('One older', 'f8920fa', .22, 'blue'), ('Older', '', .07, 'warn')])] + [L(20, 204, 560, 204), T(20, 220, 'Oldest version that may play', 15, 'ink', 700, lh=20), T(20, 242, 'Older apps get "Update the game" first', 13, 'ink-2', lh=18), select(390, 220, 'From', 'f8920fa', 170), T(20, 292, '21 players would have to update now', 14, 'warn', 600, lh=20)]),
    card(X + 596, 652, 580, 342, 'Message to players', 'Shows in the hangar of every player', [F(20, 72, 540, 84, [T(14, 12, 'Tonight at 22:00 the game is closed for ten minutes.', 15, 'ink', w=510, lh=22)], 'field', 6, 'edge', 'Message'), T(500, 162, '52 of 120', 12, 'ink-3', w=60, align='right', lh=16), select(20, 190, 'From', 'now', 130), select(162, 190, 'Until', 'today 22:15', 190), L(20, 248, 560, 248), T(20, 276, 'Nothing is shown now', 14, 'ink-2', lh=20), button(424, 268, 'Show it', 'go', w=136)])],
    'New: the switches of the live game in one place. Each asks to confirm with a reason and lands in the change log. Turning a unit off is the quick answer to a bug, without a release. Example. Data: the wait for the computer and the limit exist as server settings (BOT_WAIT, BATTLE_CAP); all switches need the server.')

# ---------------------------------------------------------------- A11 releases
RL = [('Hangar faster', '26ff2ea', 'today 18:40', 'plain', 'Too early to say'), ('Rules version 12', 'values', '22 Dec 20:15', 'good', 'Better'), ('Rank road', '8415f0a', '20 Dec 18:40', 'alert', '2 alerts'), ('Progress version 4', 'values', '19 Dec 12:08', 'plain', 'No change'), ('The Condor', 'c526253', '18 Dec 16:02', 'warn', '1 alert'), ('Turning circle', 'a5697ee', '15 Dec 11:30', 'good', 'Better'), ('Ten-minute battle', '58ec1b8', '12 Dec 19:44', 'good', 'Better')]
def rlist():
    out = [T(20, 15, 'All releases', 16, 'ink', 700, lh=22), T(20, 38, 'Code and published values', 13, 'ink-2', lh=18), L(31, 90, 31, 90 + 6 * 88 + 20, 'edge', 2)]
    for i, (n, h, d, tone, s) in enumerate(RL):
        y = 70 + i * 88; cur = i == 2
        out.append(F(48, y, 320, 80, [T(14, 9, n, 15, 'ink', 700, lh=20), M(14, 31, h, 12, 'ink-3', lh=16), T(86, 30, d, 13, 'ink-2', lh=18), chip(14, 52, s, tone)], 'raised' if cur else None, 7, 'accent' if cur else 'line', 'Release · ' + n))
        out.append(O(31, y + 24, 7, 'accent' if h != 'values' else 'blue', 'panel', 3))
    return F(X, 108, 384, 720, out, 'panel', 10, 'line', 'Releases')
MET = [('Speed, OnePlus 7', '57 fps', '49 fps', '-8', 'alert', 62), ('Speed, iPhone', '53 fps', '52 fps', '-1', 'ink-2', 118), ('Usual battle length', '8:49', '8:42', '-0:07', 'ink-2', 212), ('Ended with an HQ', '58%', '61%', '+3 pt', 'good', 212), ('Left early', '9%', '16%', '+7 pt', 'alert', 212), ('Back the next day', '34%', '39%', '+5 pt', 'good', 88), ('Server errors a day', '3', '2', '-1', 'good', 0)]
def versus():
    out = [H(20, 14, 'RANK ROAD', 30), T(20, 50, 'Released on 20 December. Compared: 3 days before and after', 14, 'ink-2', lh=20), [T(x, 92, t, 13, 'ink-3', 700, w=w, align='right', lh=18) for x, w, t in [(230, 90, 'Before'), (330, 90, 'After'), (434, 80, 'Change')]], T(540, 92, 'Per day', 13, 'ink-3', 700, lh=18)]
    for i, (n, a, b, d, c, k) in enumerate(MET):
        y = 116 + i * 48; r2 = random.Random(i); base = [10 + r2.uniform(-1, 1) for _ in range(7)] + [10 + {'alert': -5 if 'Speed' in n else 6, 'good': -3 if 'errors' in n else 3, 'ink-2': -.3}[c] + r2.uniform(-1, 1) for _ in range(4)]
        out += [row_line(y, 776), T(20, y + 14, n, 14, 'ink', 600, lh=20), T(230, y + 14, a, 14, 'ink-2', w=90, align='right', lh=20), T(330, y + 14, b, 14, 'ink', 700, w=90, align='right', lh=20), T(434, y + 14, d, 14, c, 700, w=80, align='right', lh=20)]
        p = Plot(540, y + 10, 210, 28, 0 if min(base) > 2 else min(base), 18, n=11).line(base, c if c != 'ink-2' else 'steel', 2); out += [L(p.u(6.5), y + 6, p.u(6.5), y + 42, 'accent', 1.2, [3, 3], 'Release')] + p.out
    return F(X + 400, 108, 776, 464, out, 'panel', 10, 'line', 'Before and after')
screen('A11', 'Releases', 'releases', 'RELEASES', 'What each release did to the game', [rlist(), versus(),
    card(X + 400, 588, 380, 240, 'What was in it', '14 changes, 3 issues', [[T(20, 72 + i * 38, f'#{a}', 14, 'accent', 700, lh=20), T(68, 72 + i * 38, b, 14, 'ink', lh=20)] for i, (a, b) in enumerate([(453, 'The rank road from Rookie to General'), (451, 'New pictures for the ranks'), (450, 'New signs for the ranks')])] + [T(20, 200, 'All changes in Forgejo', 14, 'accent', 700, lh=20)]),
    card(X + 796, 588, 380, 240, 'Is it out everywhere?', 'Players on this version', [H(20, 70, '93%', 44), T(108, 92, 'after 3 days', 14, 'ink-2', lh=20), hbar(20, 134, 340, .93, h=12), T(20, 160, 'Website: at once. App: at the next start.', 14, 'ink-2', lh=20), O(27, 207, 4, 'good'), T(40, 198, 'Tests and deploy succeeded', 14, 'ink-2', lh=20)]),
    F(X, 844, CW, 150, [T(20, 15, 'Speed on all phones, with every release', 16, 'ink', 700, lh=22), Plot(64, 72, CW - 100, 50, 40, 60, (40, 50, 60), n=23).line([53 + 1.5 * math.sin(i) + (-5 if i > 19 else 0) for i in range(23)]).mark(11 / 22, '12 Dec').mark(14 / 22, '15 Dec').mark(17 / 22, '18 Dec').mark(19 / 22, '20 Dec').out, T(64, 126, '1 December', 12, 'ink-3', lh=16), T(CW - 136, 126, 'today', 12, 'ink-3', w=100, align='right', lh=16)], 'panel', 10, 'line', 'Line')],
    'Every release and every published change of values on one line, with the same numbers before and after. A red number opens the alert. Example; the names of releases are the titles of their issues. Data: speed knows its version already; the table games needs the version of the code and of the rules (server). Releases come from Forgejo.',
    from_right([lambda x, y: select(x, y, 'Show', 'Code and values'), lambda x, y: button(x, y, 'Compare two', 'plain')]))

# ---------------------------------------------------------------- A12 logs
LG = [('18:54:12.408', 'error', 'journey', 'battle.speed failed: the battle is not known any more', '9e7a2'), ('18:53:58.120', 'info', 'battle', 'Battle ended: HQ destroyed after 7:44, side 2 won', '9f31c'), ('18:53:41.007', 'warn', 'net', 'Connection lost, back after 6.2 s', '9f2d8'), ('18:49:47.300', 'warn', 'speed', 'A second under 30 fps: 27, 41 units in view', '9f31c'), ('18:47:10.022', 'info', 'player', 'A player rose to Sergeant', ''), ('18:46:14.551', 'info', 'match', 'Two people found each other after 9 s', '9f31c'), ('18:46:05.913', 'info', 'match', 'Search started', ''), ('18:44:20.101', 'info', 'database', 'Connected again', ''), ('18:44:19.764', 'error', 'database', 'A connection was lost: timeout', ''), ('18:40:06.310', 'info', 'server', 'Listening on port 8080, version 26ff2ea', ''), ('18:40:01.027', 'info', 'server', 'SIGTERM: closing', '')]
def logs():
    p = Plot(56, 20, CW - 90, 66, 0, 60, (0, 60), n=48).bars([(20 + 14 * math.sin(i / 6) + rnd.uniform(0, 8), 3 if i % 9 == 4 else 0, 9 if i == 45 else 2 if i == 46 else 0) for i in range(48)], ('blue', 'warn', 'alert'), .2).below(['11:00', '13:00', '15:00', '17:00', '19:00'], [.01, .25, .5, .75, .985])
    out = [F(X, 156, CW, 120, [p.out], 'panel', 10, 'line', 'Lines per 10 minutes')]
    rows = [[T(x, 12, t, 13, 'ink-3', 700, lh=18) for x, t in [(20, 'Time'), (130, 'Level'), (212, 'Part'), (300, 'What happened'), (700, 'Battle')]]]
    for i, (t, l, k, s, w) in enumerate(LG):
        y = 38 + i * 60; s1 = s if width(s, 14) < 380 else s
        rows.append(F(1, y, 820, 60, [L(19, 0, 801, 0), i == 0 and R(0, 1, 3, 58, 'accent', name='Current'), M(19, 21, t[:8], 13, 'ink-2', lh=18), chip(129, 19, {'error': 'Error', 'warn': 'Warning', 'info': 'Info'}[l], {'error': 'alert', 'warn': 'warn', 'info': 'plain'}[l]), T(211, 20, k, 14, 'ink-2', lh=20), T(299, 20 if width(s, 14) < 380 else 10, s, 14, 'ink', w=385, lh=20), w and M(699, 21, w, 13, 'ink', lh=18)], 'raised' if i == 0 else None, name='Line · ' + t))
    out.append(F(X, 292, 822, 702, rows, 'panel', 10, 'line', 'Lines', clip=True))
    e = LG[0]
    out.append(F(X + 838, 292, 338, 702, [chip(20, 18, 'Error', 'alert'), I('close', 300, 18, 18, 'ink-2'), T(20, 52, 'battle.speed failed', 18, 'ink', 700, lh=24), T(20, 80, 'The battle is not known any more', 14, 'ink-2', lh=20),
        [[T(20, 122 + i * 30, a, 13, 'ink-3', lh=18), (M if mono else T)(110, 121 + i * 30, b, 13 if mono else 14, 'ink', lh=20)] for i, (a, b, mono) in enumerate([('Time', '23 Dec 18:54:12.408', 1), ('Battle', '9e7a2', 1), ('Phone', 'iPhone 14 Pro to 16', 0), ('Release', '26ff2ea', 1), ('Kept until', '22 Jan 2027', 0)])],
        L(20, 282, 318, 282), T(20, 296, 'How often', 14, 'ink', 700, lh=20), T(20, 318, '12 times today, 9 of them within 10 minutes of the restart at 18:40', 14, 'ink-2', w=298, lh=20),
        T(20, 376, 'Around it', 14, 'ink', 700, lh=20), F(20, 402, 298, 150, [M(12, 10, '18:40:01 server closing\n18:40:06 server is back\n18:54:12 battle.speed\n  no battle 9e7a2\n  it ended at 18:40:01', 13, 'ink', w=276, lh=25)], 'field', 6, 'line', 'Lines'),
        button(20, 574, 'This battle', 'plain', 'battles', 'A04b', w=298), button(20, 622, 'Make an issue of it', 'go', w=298)], 'panel', 10, 'line', 'Line'))
    return out
LT = {'Server': 'A12', 'App crashes': 'A12b'}
screen('A12', 'Logs · server', 'logs', 'LOGS', 'What the server saw, line by line', [field(X, 104, 380, 'Search text or battle  ( / )', mono=False, h=38, hint=True, icon='search'), select(X + 392, 104, 'Level', 'All'), select(X + 516, 104, 'Part', 'All'), select(X + 632, 104, 'Release', 'All'), T(X + 800, 113, '2 911 lines, 14 errors', 14, 'ink-2', lh=20), logs()],
    'Search and filter the server\'s own lines, see them over time and open one with everything around it. From a line to the battle, or to a new Forgejo issue. No line holds a player: no name, no player id, no address. Example. Data: new. The server writes to the console only; it needs a table with level, part, battle and release, deleted after 30 days. The code of a battle still leads to its players through the tables of the game, so by the letter of the GDPR it stays personal data: hence the 30 days. HARD RULE of the owner: logging never touches the game. The server never waits for a log line; when it is busy, lines are dropped, never battles.',
    from_right([lambda x, y: tabs(x, y, list(LT), 'Server', LT), lambda x, y: select(x, y, 'Period', 'Today'), lambda x, y: F(x, y, 104, 38, [switch(0, 7, True), T(54, 9, 'Live', 14, 'ink', 700, lh=20)], name='Live'), lambda x, y: button(x, y, 'Download', 'plain', 'download')]))

CR = [('Picture lost: the graphics chip stopped', 9, 7, 'Galaxy A54', 'Rank road', None), ('Closed by the phone: out of memory', 6, 5, 'OnePlus 7', 'The Condor', None), ('Script error in the hangar', 3, 0, 'iPhone 14 Pro to 16', 'Hangar faster', 'New'), ('A texture did not load', 1, 0, 'Pixel 8', 'Turning circle', None)]
def crashes():
    lost, mem, scr = [0] * 30, [0] * 30, [0] * 30
    lost[26:30] = [2, 3, 2, 2]; mem[24:30] = [1] * 6; scr[21] = 1; scr[29] = 3
    p = Plot(56, 104, 696, 118, 0, 8, (0, 4, 8)).bars(list(zip(lost, mem, scr)), ('alert', 'warn', 'violet')).below(DATES, [(i + .5) / 30 for i in (0, 7, 14, 21, 28)]).mark(18.5 / 30, '10 minutes').mark(26.5 / 30, 'Rank road')
    out = [card(X, 252, 776, 260, 'Crashes per day', None, [legend(20, 42, [('Picture lost', 'alert'), ('Out of memory', 'warn'), ('Other', 'violet')]), p.out]),
        card(X + 792, 252, 384, 260, 'Which phones', '19 crashes', [[T(20, 72 + i * 44, n, 14, 'ink', 600, lh=18), T(204, 72 + i * 44, f'{c}, in {b} battles', 14, 'ink', 700, w=160, align='right', lh=18), hbar(20, 95 + i * 44, 344, c / 9, 'alert' if i == 0 else 'blue', 8)] for i, (n, c, b) in enumerate([('Galaxy A54', 9, 86), ('OnePlus 7', 6, 214), ('iPhone 14 Pro to 16', 3, 402), ('Pixel 8', 1, 131)])])]
    rows = [[T(x, 46, t, 13, 'ink-3', 700, lh=18) for x, t in [(20, 'What'), (400, 'Times'), (470, 'Broke off'), (560, 'Since release')]]]
    for i, (n, c, pl, ph, rel, new_) in enumerate(CR):
        cur = i == 0
        rows.append(F(1, 72 + i * 84, 774, 84, [L(19, 0, 755, 0), cur and R(0, 1, 3, 82, 'accent', name='Current'), T(19, 20, n, 15, 'ink', 700, lh=20), T(19, 44, 'Mostly on the ' + ph, 13, 'ink-2', lh=18), T(399, 31, str(c), 15, 'ink', 700, lh=20), T(469, 31, str(pl), 14, 'ink', lh=20), T(559, 31, rel, 14, 'ink', lh=20), new_ and chip(710, 30, new_, 'warn')], 'raised' if cur else None, name='Crash · ' + n))
    out.append(card(X, 528, 776, 420, 'What goes wrong', None, rows))
    out.append(F(X + 792, 528, 384, 466, [T(20, 16, 'Picture lost', 18, 'ink', 700, lh=24), T(20, 42, 'The screen turned black in a battle. 7 of the 9 left it.', 14, 'ink-2', w=344, lh=20),
        [[T(20, 96 + i * 26, a, 13, 'ink-3', lh=18), T(120, 95 + i * 26, b, 14, 'ink', lh=20)] for i, (a, b) in enumerate([('First seen', '20 December 19:12'), ('Last seen', 'today 17:34'), ('Phone', 'Galaxy A54, Android 16'), ('Setting', 'medium, 41 units in view')])],
        L(20, 208, 364, 208), T(20, 220, 'Just before it', 14, 'ink', 700, lh=20), F(20, 246, 344, 104, [M(12, 8, '17:33:58 battle, 3:12 in\n17:34:06 HQ explosion\n17:34:07 24 fps\n17:34:08 picture lost', 13, 'ink', w=320, lh=22)], 'field', 6, 'line', 'Lines'),
        button(20, 366, 'See the battles', 'plain', 'battles', 'A04b', w=167), button(197, 366, 'Solved', 'plain', 'check', w=167), button(20, 414, 'Make an issue of it', 'go', w=344)], 'panel', 10, 'line', 'Crash'))
    return out + [T(X, 962, 'The same crash is counted as one line, so one broken phone does not fill the list.', 13, 'ink-3', lh=18)]
screen('A12b', 'Logs · app crashes', 'logs', 'LOGS', 'What went wrong on the phones of players', [
    bignums(108, [('Sessions without a crash', '99.2%', '-0.4 pt', 'alert', None, 'blue', '2 361 of 2 380'), ('Crashes', '19', '+11', 'alert', None, 'blue', 'in 30 days'), ('Battles broken off', '12', None, None, None, 'blue', '0.9% of all battles'), ('Kinds', '4', '1 new', 'warn', None, 'blue', 'since today 18:40'), ('Solved', '2', None, None, None, 'blue', 'in 30 days')]), crashes()],
    'Crashes on the phones, grouped by cause, with the phone, the release and the last steps. Example. Data: new, the app reports nothing now. Three things have to be caught: a script error, the picture that is lost (WebGL context), and an app the phone closed, which the app only notices at its next start. Full reports of the native shell stay in the Play Console and Xcode. A report holds the kind of phone, the release, the level and the last steps. No name, no player id, no address, so crashes are counted per session, not per player. HARD RULE of the owner: logging never touches the game. In a battle the app only notes a few steps in memory; it sends them afterwards.',
    from_right([lambda x, y: tabs(x, y, list(LT), 'App crashes', LT), period(), lambda x, y: select(x, y, 'Platform', 'All'), lambda x, y: select(x, y, 'Release', 'All')]))

# ---------------------------------------------------------------- A13 change log
AU = [('Today 18:55', 'controls', 'Condor turned off', 'Its drone flies through the hill', '1 switch', 'on'), ('Today 18:40', 'releases', 'Release "Hangar faster"', '6 changes from Forgejo', '26ff2ea', 'on'), ('22 Dec 20:15', 'rules', 'Rules version 12', 'Jackals died too fast against the Gecko', '3 values', 'on'), ('21 Dec 16:12', 'players', 'Rank points corrected: Duinrat', 'Lost a battle by a server restart', '620 to 640', None), ('20 Dec 18:40', 'releases', 'Release "Rank road"', '14 changes from Forgejo', '8415f0a', None), ('19 Dec 12:08', 'progress', 'Progress version 4', 'Bison was too far away for new players', '1 value', 'on'), ('18 Dec 09:31', 'alerts', 'Alert muted: Hare hardly bought', 'New units come first, look again in January', 'until 1 Jan', None), ('16 Dec 20:15', 'rules', 'Rules version 11', 'Heron and Rhino to their specs', '6 values', None)]
def audit():
    out = []
    for i, (t, ic, a, b, n, live) in enumerate(AU):
        y = 14 + i * 86; cur = i == 2
        out.append(F(12, y, 720, 78, [I(ic, 18, 27, 22, 'accent' if cur else 'ink-2'), T(58, 12, a, 15, 'ink', 700, lh=20), live and chip(round(70 + width(a, 15, 700)), 11, 'Live', 'good'), T(58, 34, b, 14, 'ink-2', lh=20), T(58, 55, t, 12, 'ink-3', lh=16), T(560, 28, n, 14, 'ink', 600, w=120, align='right', lh=20), I('right', 690, 29, 18, 'ink-3')], 'raised' if cur else None, 7, 'accent' if cur else 'line', 'Change · ' + a))
    return F(X, 156, 744, 716, out, 'panel', 10, 'line', 'Changes')
screen('A13', 'Change log', 'audit', 'CHANGE LOG', 'Everything that was changed, when, why, and how to go back', [
    tabs(X, 104, ['Everything', 'Rules', 'Progress', 'Controls', 'Players', 'Releases'], 'Everything'), audit(),
    F(X + 760, 156, 416, 716, [T(20, 16, 'Rules version 12', 20, 'ink', 700, lh=26), T(20, 44, '22 December 20:15, from this browser', 14, 'ink-2', lh=20), F(20, 78, 376, 62, [T(14, 9, 'Why', 12, 'ink-3', 700, lh=16), T(14, 29, 'Jackals died too fast against the Gecko', 14, 'ink', lh=20)], 'raised', 6, name='Reason'),
        [[L(20, 156 + i * 52, 396, 156 + i * 52), tile(20, 165 + i * 52, 52, 35, n), T(84, 172 + i * 52, f'{n} {w}', 14, 'ink', 600, lh=20), T(230, 172 + i * 52, a, 14, 'ink-2', w=60, align='right', lh=20), I('right', 300, 174 + i * 52, 16, 'ink-3'), T(326, 172 + i * 52, b, 14, 'accent', 700, w=70, align='right', lh=20)] for i, (n, w, a, b) in enumerate([('Jackal', 'health', '130', '145'), ('Jackal', 'reload', '1 s', '0.9 s'), ('Bison', 'price', '220K', '200K')])], L(20, 312, 396, 312),
        T(20, 328, 'What it did', 15, 'ink', 700, lh=20), T(20, 350, '31 of the 50 battles for the report are played', 14, 'ink-2', lh=20), hbar(20, 380, 376, .62, 'accent'),
        [[T(20, 408 + i * 32, a, 14, 'ink', lh=20), T(196, 408 + i * 32, b, 14, 'ink-2', w=70, align='right', lh=20), T(276, 408 + i * 32, c, 14, 'ink', 700, w=120, align='right', lh=20)] for i, (a, b, c) in enumerate([('Won with a Jackal', '52%', '54% so far'), ('Lost, of those bought', '63%', '57% so far')])],
        L(20, 490, 396, 490), button(20, 510, 'Load these values in Rules', 'plain', 'rules', 'A08a', w=376, h=44), button(20, 564, 'Go back to version 11', 'plain', 'undo', w=376, h=44),
        L(20, 632, 396, 632), button(20, 650, 'Publish the defaults', 'danger', w=180, h=40), T(212, 652, 'Live for everybody.\nAsks to confirm', 13, 'ink-2', w=184, lh=18)], 'panel', 10, 'line', 'Version 12'),
    F(X, 888, CW, 44, [I('lock', 0, 12, 18, 'ink-3'), T(28, 11, 'Lines cannot be changed or removed. They stay as long as the game exists.', 14, 'ink-3', lh=20)], name='Hint')],
    'Governance: one log of all changes to the game, in place of a history per page. Everything of today\'s history is here: what changed, load into the form, go back, defaults. "Publish the defaults" goes live and stands apart from "Undo all" in Rules, which only clears your own browser. Example. Data: rules and progress versions exist (table published); controls, players and alerts need a table for actions.',
    from_right([period(), lambda x, y: button(x, y, 'Download', 'plain', 'download')]))

# ---------------------------------------------------------------- A14 sounds
SN = [('Jackal, long echo', 'shot.light.b', 3, 'When a Jackal shoots', '2.0 s', 1, 'CC0'), ('Hare, burst of three', 'shot.mg.a', 2, 'When a Hare shoots', '0.4 s', 1, 'CC0'), ('Rocket launch', 'shot.rocket.a', 2, 'Hornet turret and Scorpion', '1.6 s', 1, 'CC0'), ('Missile launch', 'shot.missile.a', 2, 'When a Viper shoots', '1.8 s', 1, 'CC0'), ('Beetle, hollow thunk', 'shot.mortar.a', 1, 'When a Beetle shoots', '1.0 s', 1, 'CC0')]
def wave(x, y, w, h, seed, share=0, color='ink-3'):
    r = random.Random(seed); n = int(w // 5); out = []
    for i in range(n):
        a = max(.08, math.exp(-i / n * 3.2) * r.uniform(.45, 1)) if i > 1 else .3
        out.append(R(x + i * 5, round(y + h / 2 - a * h / 2, 1), 3, round(a * h, 1), 'accent' if i / n < share else color, name='Wave'))
    return out
def sounds():
    out = [T(20, 15, 'Combat', 16, 'ink', 700, lh=22), T(88, 17, '45 sounds', 14, 'ink-3', lh=20)]
    for i, (n, k, v, use, d, on, lic) in enumerate(SN):
        y = 52 + i * 112; cur = i == 0
        out.append(F(12, y, CW - 24 - 216, 104, [F(16, 28, 48, 48, [PLAY(18, 15, 15, 'dark' if cur else 'ink')] if not cur else [R(16, 15, 5, 18, 'dark', name='Pause'), R(27, 15, 5, 18, 'dark', name='Pause')], 'accent' if cur else 'field', 9, None if cur else 'edge', 'Play'),
            T(80, 14, n, 15, 'ink', 700, lh=20), T(80, 36, use, 14, 'ink-2', lh=20), F(80, 64, round(width(k + '1', 13, font='Chivo Mono') + 40), 26, [M(8, 4, k + '1', 13, 'ink-2', lh=18), I('copy', round(width(k + '1', 13, font='Chivo Mono') + 16), 5, 15, 'ink-3')], 'field', 4, name='Copy the id'),
            wave(330, 30, 300, 44, i, .4 if cur else 0), M(646, 43, d, 13, 'ink-2', lh=18), [F(700 + j * 36, 35, 32, 32, [T(0, 6, str(j + 1), 14, 'dark' if cur and j == 0 else 'ink-2', 700, w=32, align='center', lh=20)], 'ink' if cur and j == 0 else 'field', 5, None if cur and j == 0 else 'edge', f'Variant {j + 1}') for j in range(v)],
            chip(824, 40, 'In the game', 'good')], 'raised' if cur else None, 7, 'accent' if cur else 'line', 'Sound · ' + n))
    return F(X + 216, 156, CW - 216, 640, out, 'panel', 10, 'line', 'Sounds')
def cats(): return F(X, 156, 200, 640, [[F(8, 10 + i * 40, 184, 38, [cur and R(0, 9, 3, 20, 'accent', name='Current'), T(14, 9, a, 14, 'ink' if cur else 'ink-2', 700 if cur else 500, lh=20), T(130, 9, str(n), 13, 'ink-3', w=42, align='right', lh=20)], 'raised' if cur else None, 6, name='Kind · ' + a) for i, (a, n, cur) in enumerate([('All', 185, 0), ('Combat', 45, 1), ('Voice', 111, 0), ('Interface', 22, 0), ('Engines', 4, 0), ('Ambience', 3, 0)])], L(16, 268, 184, 268), T(22, 284, 'Show', 13, 'ink-3', 700, lh=18), [[F(22, 312 + i * 32, 18, 18, [i == 0 and O(9, 9, 5, 'accent')], 'field', 4, 'edge', 'Choice'), T(50, 311 + i * 32, a, 14, 'ink', lh=20)] for i, a in enumerate(['All', 'In the game', 'Spare'])]], 'panel', 10, 'line', 'Kinds')
screen('A14', 'Sounds', 'sounds', 'SOUNDS', '185 sounds, 172 of them in the game', [field(X, 104, 420, 'Search name, id, use or source  ( / )', mono=False, h=38, hint=True, icon='search'), cats(), sounds(),
    F(X, 812, CW, 184, [F(20, 24, 56, 56, [R(19, 18, 6, 20, 'dark', name='Pause'), R(31, 18, 6, 20, 'dark', name='Pause')], 'accent', 10, name='Pause'), T(94, 26, 'Jackal, long echo, variant 1', 17, 'ink', 700, lh=24), T(94, 52, 'shot_light_b1.m4a, effects channel', 14, 'ink-2', lh=20), wave(400, 24, 500, 56, 0, .4, 'edge'), M(916, 43, '0.8 / 2.0 s', 13, 'ink', w=110, align='center', lh=18), button(1048, 33, 'Stop all', 'plain', w=108),
        L(20, 104, CW - 20, 104), button(20, 126, 'Repeat', 'plain', 'loop'), T(146, 135, 'Volume, only for listening here', 14, 'ink-2', lh=20), R(360, 143, 160, 4, 'raised', 2, name='Volume'), R(360, 143, 120, 4, 'ink', 2, name='Volume'), O(480, 145, 8, 'ink'), T(560, 116, 'Source', 13, 'ink-3', 700, lh=18), T(560, 138, 'S20-48 A squad firing 37mm anti tank guns.wav', 14, 'accent', 600, lh=20), T(900, 138, 'by craigsmith, free to use (CC0 1.0)', 14, 'ink-2', lh=20)], 'panel', 10, 'accent', 'Playing')],
    'Variants of one sound sit on one line (today three lines). The bar below holds what belongs to the sound that plays: place, repeat, volume, file and source with its licence. Several sounds can still play at once; "Stop all" stops them. The names are shorter than in the catalogue; the full one is in the bar\'s hover. Data: exists; the waves are drawn from the files by the page.')

# ---------------------------------------------------------------- P01 to P05 on a phone (#471): 390 x 844, under 900 px wide. One column; the rail is a menu
PW, PH = 390, 844
def pbar(title, count=0, open_=False):
    return F(0, 0, PW, 56, [P(14, 14, 28, 28, os.path.join(ROOT, 'assets', 'icons', 'icon-192.png'), 'Logo'), H(54, 15, title, 24),
        F(334, 6, 44, 44, [I('close' if open_ else 'menu', 11, 11, 22)], 'raised' if open_ else None, 7, name='Button · Menu', goto='P02' if open_ else 'P01'),
        count and F(312, 18, 22, 20, [T(0, 2, str(count), 12, 'dark', 700, w=22, align='center', lh=16)], 'accent', 4, name='Count'), L(0, 55.5, PW, 55.5)], 'rail', name='Top bar')
def pscreen(code, title, kids, note):
    SHOWN[code], NOTES[code] = F(0, 0, PW, PH, kids, 'ground', name=f'{code} · {title}', clip=True), f'{code} · {note}'
def pmenu():
    out, y = [], 72
    for group, items in NAV:
        out.append(T(24, y, group, 12, 'ink-3', 700, lh=16, spacing=1)); y += 22
        for k, (icon, label, _) in enumerate(items):
            cur = icon == 'overview'; x = 12 + (k % 2) * 185
            out.append(F(x, y + k // 2 * 52, 181, 48, [cur and R(0, 12, 3, 24, 'accent', name='Current'), I(icon, 14, 14, 20, 'accent' if cur else 'ink-2'), T(46, 13, label, 16, 'ink' if cur else 'ink-2', 700 if cur else 500, lh=22)], 'raised' if cur else 'panel', 7, name='Nav · ' + label))
        y += math.ceil(len(items) / 2) * 52 + 18
    return out + [L(20, 740, 370, 740), O(29, 767, 4, 'good'), T(42, 758, 'Server is up', 13, 'ink-2', lh=18), M(42, 778, 'live 26ff2ea', 12, 'ink-3', lh=16), button(270, 754, 'Sign out', h=44, w=100)]
def pkpi(x, y, label, value, delta, tone, sub, w=175):
    vw = width(value, 34, 800, 'Big Shoulders Display')
    return F(x, y, w, 100, [T(14, 11, label, 13, 'ink-2', 600, lh=18), H(14, 32, value, 34), T(round(24 + vw), 47, delta, 13, tone, 700, lh=18), T(14, 74, sub, 13, 'ink-3', lh=18)], 'panel', 10, 'line', 'Number · ' + label)
pscreen('P01', 'Phone · menu', [pbar('MENU', 0, True), *pmenu()], 'The rail as a menu over the page: two columns, 48 px high. The button top right opens and closes it; choosing a page closes it.')
pscreen('P02', 'Phone · Overview', [pbar('OVERVIEW', 2), select(14, 68, 'Period', 'Last 30 days', 196), select(218, 68, 'Who', 'Two people', 158),
    pkpi(14, 118, 'Active players', '298', '+38%', 'good', '214 are new'), pkpi(201, 118, 'Back within 7 days', '41%', '+6 pt', 'good', 'of new players'),
    pkpi(14, 230, 'Battles', '1 284', '+52%', 'good', '43 per day'), pkpi(201, 230, 'Usual length', '8:42', '-0:31', 'ink-2', 'half last longer'),
    F(14, 342, 362, 286, [T(16, 13, 'Active players per day', 16, 'ink', 700, lh=22), *legend(16, 40, [('Came back', 'blue'), ('New', 'teal')]),
        Plot(50, 82, 296, 168, 0, 60, (0, 20, 40, 60)).bars(list(zip(back, new)), ('blue', 'teal')).below(['1 Dec', '8 Dec', '15 Dec', '22 Dec'], [a - .02 for a in DAT[1:]]).out], 'panel', 10, 'line', 'Card · Active players per day'),
    F(14, 640, 362, 190, [T(16, 13, 'Needs your attention', 16, 'ink', 700, lh=22),
        [F(16, 46 + i * 68, 330, 60, [R(0, 0, 4, 60, c, name='Tone'), T(16, 9, a, 14, 'ink', 700, lh=20), T(16, 31, b, 13, 'ink-2', lh=18), I('right', 300, 21, 18, 'ink-2')], 'raised', 6, name='Alert · ' + a) for i, (a, b, c) in enumerate([('Slower on the OnePlus 7', '57 to 49 fps since the Rank road', 'alert'), ('The Condor wins too often', '66% of the sides with it won', 'warn')])]], 'panel', 10, 'line', 'Card · Needs your attention')],
    'Under 900 px everything is one column, the big numbers stay two next to each other. Charts are drawn for this width: the text stays 12 px, there are fewer names under them. Data: exists.')
def prow(y, name, rank, pts, last, battles, won, phone, look=None):
    h = 128 if look else 100
    return F(14, y, 362, h, [P(14, 14, 44, 44, face(rank), 'Portrait', r=5), T(70, 13, name, 16, 'ink', 700, lh=22), T(70, 36, f'{rank}, {pts} points', 13, 'ink-2', lh=18), I('right', 330, 26, 18, 'ink-3'),
        [[T(14 + i * 86, 63, a, 12, 'ink-3', lh=16), T(14 + i * 86, 78, b, 13, 'ink', 600, lh=18)] for i, (a, b) in enumerate([('Last played', last), ('Battles', battles), ('Won', won), ('Phone', phone)])], look and chip(14, 100, look, 'warn')], 'panel', 10, 'line', 'Player · ' + name)
pscreen('P03', 'Phone · All players', [pbar('PLAYERS', 2), F(0, 56, PW, 54, [T(14 + dx, 17, a, 14, 'accent' if a == 'All players' else 'ink-2', 700, lh=20) for a, dx in (('Friends', 0), ('Looks', 74), ('All players', 136))] + [R(150, 48, width('All players', 14, 700), 3, 'accent', name='Current'), L(0, 53, PW, 53)], 'ground', name='Parts, slide sideways'),
    field(14, 122, 362, 'Search a call sign', mono=False, h=44, hint=True, icon='search'), select(14, 176, 'Rank', 'All', 94), select(114, 176, 'Phone', 'All', 104), select(224, 176, 'Show', 'Everyone', 152),
    prow(226, 'Saffier', 'Commander', '2 790', 'today 18:54', '199', '55%', 'iPhone'), prow(334, 'Wolfram', 'Captain', '6 120', 'today 18:53', '403', '61%', 'Android'),
    prow(442, 'Ironmole', 'Lieutenant', '3 910', 'today 18:05', '225', '72%', 'Android', 'Wins unusually fast'), prow(578, 'Mistral', 'Commander', '2 210', 'today 17:58', '170', '50%', 'Android'), prow(686, 'Duinrat', 'Sergeant', '640', 'yesterday', '52', '47%', 'iPhone')],
    'A table becomes one card a row: who it is on top, the other columns with their name under it. The parts of a page slide sideways. Data: exists.')
def pval(y, name, why, key, val, new=None):
    vals = sorted(u.get(key, 0) for u in UNITS if u.get(key)); lo, hi = vals[0], vals[-1]; at = lambda v: 16 + 190 * (v - lo) / ((hi - lo) or 1)
    return F(0, y, 362, 104, [T(16, 10, name, 15, 'ink', 600, lh=20), T(16, 31, why, 13, 'ink-2', w=220, lh=18), field(258, 14, 88, str(new or val), 'accent' if new else None, h=44),
        R(16, 78, 190, 4, 'raised', 2, name='Track'), [R(at(v) - 1, 74, 2, 12, 'ink-3', name='Other unit') for v in vals], O(at(val), 80, 6, 'ink', name='Live'), new and O(at(new), 80, 7, 'accent', name='Changed'),
        new and T(258, 66, f'was {val}', 13, 'ink-2', lh=18), new and T(312, 66, 'Undo', 13, 'accent', 700, lh=18), L(16, 103.5, 346, 103.5)], name='Value · ' + name)
J = BY['Jackal']
pscreen('P04', 'Phone · Rules', [pbar('RULES', 1), chip(14, 70, 'Live: version 11', 'good', True), select(14, 104, 'Unit', 'Jackal, 1 changed', 362),
    F(14, 154, 362, 116, [tile(14, 14, 132, 88, 'Jackal'), H(162, 16, 'JACKAL', 28), T(162, 52, f"Health {J['hp']}, range {J['range']} m", 13, 'ink-2', lh=18), T(162, 72, f"Price {J['cost'] // 1000}K", 13, 'ink-2', lh=18)], 'panel', 10, 'line', 'Unit'),
    F(14, 282, 362, 460, [I('down', 14, 14, 18, 'ink-2'), T(42, 12, 'Shoot', 16, 'ink', 700, lh=22), chip(268, 12, '1 changed', 'accent'), L(16, 45, 346, 45),
        pval(46, 'Damage', 'Hit points a hit takes away', 'damage', J['damage'], J['damage'] + 4), pval(150, 'Reload', 'Seconds between two shots', 'reload', J['reload']), pval(254, 'Range', 'How far it shoots', 'range', J['range']), pval(358, 'Aim', 'Share of the shots that hit', 'accuracy', J['accuracy'])], 'panel', 10, 'line', 'Values · Shoot'),
    F(0, 746, PW, 98, [L(0, 0, PW, 0, 'accent'), T(14, 10, '1 value changed, only in this browser', 14, 'ink', 700, lh=20), button(14, 40, 'Undo', 'plain', h=44, w=82), button(104, 40, 'Test', 'plain', h=44, w=74), button(186, 40, 'Review and publish', 'go', h=44, w=190, goto='P05')], 'raised', name='Changes')],
    'The list of units and groups is one select. A value stands under its name, the field on the right is 44 px high. The bar with changes stays at the bottom of the screen. Data: exists.')
pscreen('P05', 'Phone · publish', [H(20, 24, 'PUBLISH 1 CHANGE', 30), T(20, 64, 'It becomes version 12, for every new battle. Running battles do not change.', 14, 'ink-2', w=350, lh=20),
    F(20, 120, 350, 76, [tile(12, 14, 72, 48, 'Jackal'), T(98, 16, 'Jackal', 15, 'ink', 700, lh=20), T(98, 38, 'Damage', 13, 'ink-2', lh=18), T(200, 28, str(J['damage']), 14, 'ink-2', lh=20), I('right', 232, 30, 16, 'ink-2'), T(258, 28, str(J['damage'] + 4), 15, 'accent', 700, lh=20)], 'raised', 8, name='Change · Jackal'),
    T(20, 218, 'Why?', 14, 'ink', 700, lh=20), T(64, 218, 'You read this back in the history', 14, 'ink-2', lh=20), F(20, 246, 350, 96, [T(14, 11, 'Loses too often against the Bison', 16, 'ink', lh=22)], 'field', 6, 'accent', 'Field · Why', sw=2),
    button(20, 676, 'Publish now', 'go', h=48, w=350, goto='P04'), button(20, 732, 'Test first', 'plain', 'battles', h=48, w=171), button(199, 732, 'Back', 'plain', h=48, w=171, goto='P04')],
    'A dialog fills the screen; the buttons are at the bottom, under the thumb. Text fields are 16 px, so the iPhone does not zoom in. Data: exists.')
