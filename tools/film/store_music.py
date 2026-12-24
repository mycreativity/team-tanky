#!/usr/bin/env python3
"""The music and the sound of the Play Store cinematic (#488): metal, put together in SoundCraft.

    python3 tools/film/store_music.py <soundcraft-cli> <work folder> <samples folder>

The band is played from recordings of real instruments, all CC0 (free, also for a commercial film), by Karoryfer Samples, github.com/sfzinstruments:
karoryfer.black-and-green-guitars, karoryfer.black-and-blue-basses and karoryfer.big-rusty-drums, each in a folder of its own name; `--get` as fourth
argument downloads the 546 files this needs (185 MB). This script plays the notes, runs the guitars through an amplifier and a cabinet, and writes a track per
instrument; SoundCraft mixes them with the game's own sounds (store_music.scraft, open it in the app to change it) and bounces mix.wav.
Python with numpy, and ffmpeg. 160 beats a minute, D minor, a bar is 1.5 s: the hit at 6 s, the cut at 7.5 s, the title at 13.5 s.
"""
import json, re, subprocess, sys, wave
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import numpy as np

CLI, OUT, SAMPLES = sys.argv[1], Path(sys.argv[2]).resolve(), Path(sys.argv[3]).resolve()
AUDIO = Path(__file__).resolve().parents[2] / 'assets/audio'
(OUT / 'sfx').mkdir(parents=True, exist_ok=True); (OUT / 'band').mkdir(exist_ok=True)
RATE, LENGTH, BAR = 48000, 17.0, 1.5
STEP, TOTAL = BAR / 16, int(LENGTH * RATE)
rng = np.random.default_rng(488)

# ---------------------------------------------------------------- the recordings
GUITARS, BASSES, DRUMS = 'karoryfer.black-and-green-guitars', 'karoryfer.black-and-blue-basses', 'karoryfer.big-rusty-drums'
NAMES = {n: i for i, n in enumerate(['c', 'db', 'd', 'eb', 'e', 'f', 'gb', 'g', 'ab', 'a', 'bb', 'b'])}
pitch_of = lambda s: 12 * int(s[-1]) + NAMES[s[:-1]] # the files are named an octave above what sounds
def needed(repo, p):
    if m := re.match(r'Samples/(?:black|green)/(ord/twang|stac/staccato)_([a-g]b?\d)(_f)?_rr(\d)\.wav$', p): return (m[1][0] == 'o' and m[3] and int(m[4]) <= 2 and 40 <= pitch_of(m[2]) <= 78) or (m[1][0] == 's' and 40 <= pitch_of(m[2]) <= 52)
    if m := re.match(r'Samples/darkblack/(?:reg|stac)/darkblack_([a-g]b?\d)_(?:f|stac)_rr[123]\.wav$', p): return 23 <= pitch_of(m[1]) <= 43
    return repo == DRUMS and re.match(r'Samples/(kick_24/kick/(kick|oh)/k_vl1[34]_rr\d|snare_14/rimshot/(top|btm|oh)/sn_rims_vl[56]_rr\d|tom_(14|15|18|22)/center/(cl|oh)/t\d\d_vl[567]_rr\d|china_18/cn/oh/cn_vl5_rr\d|crash_17/cr/oh/cr_vl[45]_rr\d|crash_sizzle_17/cr/oh/crs_vl6_rr\d|crash_17/choke/oh/.*|hihat_14/(open|cl)/oh/ht_(open|cl)_vl6_rr\d|ride_22/bl/oh/rd_bl_vl4_rr\d)\.flac$', p)
def download():
    want = [(r, x['path']) for r in (GUITARS, BASSES, DRUMS) for x in json.loads(subprocess.run(['curl', '-sfL', f'https://api.github.com/repos/sfzinstruments/{r}/git/trees/main?recursive=1'], capture_output=True, check=True).stdout)['tree'] if needed(r, x['path'])]
    def one(a):
        f = SAMPLES / a[0] / a[1]; f.parent.mkdir(parents=True, exist_ok=True)
        part = f.with_name(f.name + '.part')
        if not f.exists(): subprocess.run(['curl', '-sfL', '-o', part, f'https://raw.githubusercontent.com/sfzinstruments/{a[0]}/main/{a[1]}'], check=True); part.rename(f) # half a file is fetched again
    with ThreadPoolExecutor(12) as pool: list(pool.map(one, want))
if '--get' in sys.argv: download()
cache = {}
def load(path, channels=1):
    if path not in cache:
        raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', path, '-f', 'f32le', '-ac', str(channels), '-ar', str(RATE), '-'], capture_output=True, check=True).stdout
        x = np.frombuffer(raw, '<f4').astype(float).reshape(-1, channels).T
        loud = np.abs(x).max(0); x = x[:, max(0, int(np.argmax(loud > loud.max() * 0.04)) - 40):] # from the stroke on
        cache[path] = x[0] if channels == 1 else x
    return cache[path]
def table(folder, form):
    out = {}
    for f in sorted((SAMPLES / folder).glob('*')):
        if m := re.match(form, f.name): out.setdefault(pitch_of(m[1]), []).append(f)
    return out
STRINGS = {(g, kind): table(f'{GUITARS}/Samples/{g}/{d}', form) for g in ('black', 'green') for kind, d, form in [('open', 'ord', r'twang_([a-g]b?\d)_f_rr'), ('mute', 'stac', r'staccato_([a-g]b?\d)_rr')]}
STRINGS |= {('bass', kind): table(f'{BASSES}/Samples/darkblack/{d}', form) for kind, d, form in [('open', 'reg', r'darkblack_([a-g]b?\d)_f_rr'), ('mute', 'stac', r'darkblack_([a-g]b?\d)_stac_rr')]}

def pluck(who, kind, pitch, seconds, take, vibrato=0.0):
    """One string: the nearest recording, turned to the pitch wanted, stopped after so many seconds."""
    notes = STRINGS[who, kind]; at = min(notes, key=lambda k: (abs(k - pitch), k)); files = notes[at]; x = load(files[take % len(files)])
    n = int(seconds * RATE); t = np.arange(n) / RATE; speed = 2 ** ((pitch - at + vibrato * np.sin(2 * np.pi * 5.6 * t) * np.clip((t - 0.18) * 4, 0, 1)) / 12)
    y = np.interp(np.cumsum(speed) - speed[0], np.arange(len(x)), x, right=0.0); y /= np.abs(x).max()
    end = min(n, 420); y[-end:] *= np.linspace(1, 0, end); return y

# ---------------------------------------------------------------- what they play: (step of a sixteenth, length, 'x' muted or 'o' open, root)
D, Eb, F, G, Ab, A, Bb, C = 38, 39, 41, 43, 44, 45, 46, 36
gallop = lambda root, steps: [(s, 0.9, 'x', root) for s in steps]
riff = {}
riff[0] = [(0, 15.5, 'o', D)]
riff[1] = gallop(D, (0, 2, 3, 4, 6, 7, 10, 11)) + [(8, 1.8, 'o', F), (12, 1.9, 'o', G), (14, 1.9, 'o', Ab)]
riff[2] = gallop(D, (0, 2, 3, 4, 6, 7, 10, 11)) + [(8, 1.8, 'o', F), (12, 1.9, 'o', Eb), (14, 1.9, 'o', C)]
riff[3] = [(0, 1.6, 'o', D)] # one blow, and then nothing: the Condor
riff[4] = [(0, 8, 'o', D), (8, 4, 'o', Bb), (12, 3.8, 'o', C)]
for bar, root in ((5, D), (6, Bb), (7, C)): riff[bar] = [(0, 3.8, 'o', root)] + gallop(root, (4, 6, 7, 8, 10, 11)) + [(12, 1.9, 'o', root), (14, 1.9, 'o', root)]
riff[8] = [(0, 3.8, 'o', F), (4, 3.8, 'o', G), (8, 3.8, 'o', A), (12, 1.3, 'o', A), (13.33, 1.3, 'o', A), (14.67, 1.3, 'o', A)]
riff[9] = [(0, 44, 'o', D)]
melody = [(5, 0, 6, 74, 70), (5, 6, 2, 72, 69), (5, 8, 8, 69, 65), (6, 0, 4, 70, 67), (6, 4, 4, 74, 70), (6, 8, 8, 77, 74), (7, 0, 6, 76, 72), (7, 6, 2, 74, 70), (7, 8, 4, 72, 67), (7, 12, 4, 76, 72), (8, 0, 4, 77, 74), (8, 4, 4, 79, 76), (8, 8, 8, 81, 73), (9, 0, 34, 86, 81)]

def put(track, at, y, gain=1.0):
    i = int(at * RATE); j = min(track.shape[-1], i + y.shape[-1])
    if i < j: track[..., i:j] += y[..., :j - i] * gain
def lp(x, hz): f = np.fft.rfft(x); q = np.fft.rfftfreq(x.shape[-1], 1 / RATE); return np.fft.irfft(f / (1 + (q / hz) ** 4), x.shape[-1])

def rhythm(who, seed):
    """The rhythm guitar once through; another seed is another take, a few milliseconds and a few strokes different."""
    r, x = np.random.default_rng(seed), np.zeros(TOTAL); count = seed
    for bar, notes in riff.items():
        for s, long, kind, root in notes:
            at = max(0, bar * BAR + s * STEP + r.normal(0, 0.0035)); count += 1
            for k, up in enumerate((0, 7, 12) if kind == 'o' else (0, 7)):
                y = pluck(who, 'open' if kind == 'o' else 'mute', root + up, long * STEP, count + k)
                if kind == 'x': t = np.arange(len(y)) / RATE; y = lp(y, 1500) * np.exp(-t * 16) * 1.5 # the palm on the strings
                put(x, at + k * r.uniform(0.001, 0.004), y, [1, 0.85, 0.6][k])
    return x

def curve(points, n, rate):
    """A cabinet or a tone knob, as (Hz, dB): a filter without delay before the stroke (minimum phase)."""
    hz = np.fft.rfftfreq(n, 1 / rate); db = np.interp(np.log(np.maximum(hz, 1)), np.log([p[0] for p in points]), [p[1] for p in points]); c = np.fft.irfft(db / 20 * np.log(10), n)
    c[1:n // 2] *= 2; c[n // 2 + 1:] = 0; return np.exp(np.fft.rfft(c))
def through(x, points, rate=RATE): n = 2 ** int(np.ceil(np.log2(len(x) + 8192))); return np.fft.irfft(np.fft.rfft(x, n) * curve(points, n, rate), n)[:len(x)]
PEDAL = [(20, -40), (90, -14), (180, -4), (500, 2), (900, 5), (1800, 4), (4000, 0), (9000, -12), (20000, -40)]
CABINET = [(20, -40), (55, -16), (85, -1), (115, 4), (180, 1), (350, -4), (550, -5), (900, -3), (1500, 1), (2400, 7), (3600, 9), (4600, 5), (5600, -5), (6800, -19), (9000, -42), (20000, -70)]
def amplifier(x, drive=34):
    """A pedal that tightens the low end, two valves that clip (at four times the rate, or it hisses), and a cabinet with four 12 inch speakers."""
    x = through(x / np.percentile(np.abs(x[x != 0]), 99), PEDAL); n = len(x); up = np.fft.irfft(np.fft.rfft(x), n * 4) * 4
    up = np.tanh(drive * 0.22 * up); up = np.tanh(drive * 0.16 * (up + 0.12)) - np.tanh(drive * 0.16 * 0.12)
    f = np.fft.rfft(up); y = np.fft.irfft(f[:n // 2 + 1], n) / 4; return through(y, CABINET)

def write(name, x, folder='band'):
    x = np.atleast_2d(x); x = np.vstack([x, x]) if x.shape[0] == 1 else x
    with wave.open(str(OUT / folder / f'{name}.wav'), 'wb') as w: w.setnchannels(2); w.setsampwidth(2); w.setframerate(RATE); w.writeframes((np.clip(x.T, -1, 1) * 32767).astype('<i2').tobytes())
def level(x, peak=0.7): return x / np.abs(x).max() * peak
sides = lambda x, pan: np.vstack([x * np.cos((pan + 1) * np.pi / 4), x * np.sin((pan + 1) * np.pi / 4)])

def play_guitars():
    takes = [('black', 1, -1.0, 1), ('green', 2, 1.0, 1), ('green', 3, -0.7, 0.6), ('black', 4, 0.7, 0.6)]
    write('Guitars', level(sum(sides(level(amplifier(rhythm(who, seed), 30 if seed < 3 else 44)), pan) * gain for who, seed, pan, gain in takes)))
    high, low = np.zeros(TOTAL), np.zeros(TOTAL)
    for i, (bar, s, long, up, under) in enumerate(melody):
        for x, p, who in ((high, up, 'black'), (low, under, 'green')): put(x, bar * BAR + s * STEP, pluck(who, 'open', p, long * STEP * 1.02, i, 0.32 if long >= 6 else 0.1))
    lead = sides(level(amplifier(high, 26)), -0.28) + sides(level(amplifier(low, 26)), 0.32) * 0.8
    echo = np.zeros_like(lead); gap = int(3 * STEP * RATE)
    for k in (1, 2, 3): echo[:, gap * k:] += (lead if k % 2 == 0 else lead[::-1])[:, :-gap * k] * 0.32 ** k
    write('Lead', level(lead + echo))
def play_bass():
    x = np.zeros(TOTAL); n = 0
    for bar, notes in riff.items():
        for s, long, kind, root in notes: n += 1; put(x, bar * BAR + s * STEP, pluck('bass', 'open' if kind == 'o' or long > 1 else 'mute', root - 12, long * STEP, n))
    dirt = np.tanh(9 * through(x, [(20, -30), (120, -10), (400, 0), (1500, 4), (4000, -4), (8000, -30), (20000, -60)])); write('Bass', level(level(lp(x, 420)) + 0.42 * level(lp(dirt, 3800))))

hits = {'kick': [], 'snare': [], 'toms': [], 'cymbals': []} # (seconds, what, how hard)
def hit(part, bar, s, what, hard=1.0): hits[part].append((bar * BAR + s * STEP, what, hard))
hit('kick', 0, 0, 'kick'); hit('cymbals', 0, 0, 'crash'); hit('cymbals', 0, 0, 'china', 0.8)
for i, s in enumerate((8, 9, 10, 11, 12, 12.67, 13.33, 14, 14.67, 15.33)): hit('snare' if i % 3 != 2 else 'toms', 0, s, 'snare' if i % 3 != 2 else 't18', 0.55 + i * 0.05); hit('kick', 0, s, 'kick', 0.8)
for bar in (1, 2):
    for s in (0, 2, 3, 6, 7, 8, 10, 11, 14, 15): hit('kick', bar, s, 'kick', 1 if s in (0, 8) else 0.86)
    for s in (4, 12): hit('snare', bar, s, 'snare')
    for s in range(0, 16, 2): hit('cymbals', bar, s, 'hat', 0.75 if s % 4 else 1)
    hit('cymbals', bar, 0, 'crash')
hit('cymbals', 2, 12, 'china'); hit('cymbals', 2, 14, 'crash')
for part, what in (('kick', 'kick'), ('snare', 'snare'), ('cymbals', 'choke')): hit(part, 3, 0, what)
for part, what in (('kick', 'kick'), ('snare', 'snare'), ('cymbals', 'crash'), ('cymbals', 'sizzle'), ('cymbals', 'china')): hit(part, 4, 0, what)
hit('kick', 4, 8, 'kick'); hit('snare', 4, 8, 'snare'); hit('cymbals', 4, 8, 'china')
for i, (s, t) in enumerate([(12, 't14'), (12.67, 't14'), (13.33, 't15'), (14, 't18'), (14.67, 't18'), (15.33, 't22')]): hit('toms', 4, s, t); hit('kick', 4, s, 'kick', 0.8)
for bar in (5, 6, 7):
    for s in range(16): hit('kick', bar, s, 'kick', 1 if s % 4 == 0 else 0.84) # both feet
    for s in (4, 12): hit('snare', bar, s, 'snare')
    for s in range(0, 16, 2): hit('cymbals', bar, s, 'bell' if bar < 7 else 'china', 0.9 if s % 4 == 0 else 0.6)
    hit('cymbals', bar, 0, 'crash')
hit('snare', 7, 14, 'snare', .8); hit('snare', 7, 15, 'snare', .9)
for s in (0, 4, 8, 12, 13.33, 14.67): hit('kick', 8, s, 'kick'); hit('snare', 8, s, 'snare'); hit('cymbals', 8, s, 'crash' if s < 12 else 'china')
for s, t in ((2, 't14'), (3, 't15'), (6, 't15'), (7, 't18'), (10, 't18'), (11, 't22')): hit('toms', 8, s, t); hit('kick', 8, s, 'kick', .8)
for part, what in (('kick', 'kick'), ('snare', 'snare'), ('toms', 't22'), ('cymbals', 'crash'), ('cymbals', 'sizzle'), ('cymbals', 'china')): hit(part, 9, 0, what)
KIT = {'kick': [('kick_24/kick/kick/k_vl14*', 1), ('kick_24/kick/oh/k_vl14*', .35)], 'snare': [('snare_14/rimshot/top/sn_rims_vl6*', 1), ('snare_14/rimshot/btm/sn_rims_vl6*', .5), ('snare_14/rimshot/oh/sn_rims_vl6*', .8)],
       **{t: [(f'tom_{t[1:]}/center/cl/{t}_vl[567]*', 1), (f'tom_{t[1:]}/center/oh/{t}_vl[567]*', .5)] for t in ('t14', 't15', 't18', 't22')},
       'crash': [('crash_17/cr/oh/cr_vl5*', 1)], 'sizzle': [('crash_sizzle_17/cr/oh/crs_vl6*', 1)], 'china': [('china_18/cn/oh/cn_vl5*', .9)], 'choke': [('crash_17/choke/oh/*', 1)], 'hat': [('hihat_14/open/oh/ht_open_vl6*', .7)], 'bell': [('ride_22/bl/oh/rd_bl_vl4*', .9)]}
SHAPE = {'kick': [(20, -12), (45, 3), (70, 6), (120, 0), (350, -11), (900, -5), (2500, 3), (4500, 10), (8000, 5), (20000, -6)], 'snare': [(20, -30), (120, -6), (200, 4), (450, -4), (1200, 0), (3500, 4), (7000, 6), (20000, 2)],
         'toms': [(20, -14), (70, 3), (110, 4), (400, -8), (1500, 0), (4000, 6), (9000, 2), (20000, -4)], 'cymbals': [(20, -50), (250, -18), (500, -4), (3000, 0), (9000, 3), (20000, 2)]}
PAN = {'t14': -0.45, 't15': -0.15, 't18': 0.25, 't22': 0.55, 'crash': -0.5, 'sizzle': 0.55, 'china': 0.45, 'hat': 0.35, 'bell': 0.3, 'choke': -0.3}
def play_drums(part):
    x, count = np.zeros((2, TOTAL)), {}
    for at, what, hard in hits[part]:
        k = count[what] = count.get(what, -1) + 1
        for glob, gain in KIT[what]:
            files = sorted((SAMPLES / DRUMS / 'Samples').glob(glob + '.flac')); y = load(files[k % len(files)], 2); y = y / np.abs(y).max(); p = PAN.get(what, 0)
            put(x, max(0, at + rng.normal(0, 0.0015)), y * np.array([[1 - max(0, p)], [1 + min(0, p)]]), gain * hard)
    x = np.vstack([through(c, SHAPE[part]) for c in x]); x = level(x, 1)
    if part != 'cymbals': x = np.tanh(x * (2.4 if part == 'snare' else 1.9))
    write(part.capitalize(), level(x))
play_guitars(); play_bass()
for part in hits: play_drums(part)
BAND = ['Guitars', 'Lead', 'Bass', 'Kick', 'Snare', 'Toms', 'Cymbals']

# ---------------------------------------------------------------- the sounds
def save(name, x):
    x = np.atleast_2d(x); x = np.vstack([x, x]) if x.shape[0] == 1 else x
    with wave.open(str(OUT / 'sfx' / f'{name}.wav'), 'wb') as w: w.setnchannels(2); w.setsampwidth(2); w.setframerate(RATE); w.writeframes((np.clip(x.T, -1, 1) * 32767).astype('<i2').tobytes())
def band(x, lo, hi):
    f = np.fft.rfft(x); hz = np.fft.rfftfreq(x.shape[-1], 1 / RATE); return np.fft.irfft(f / (1 + (lo / np.maximum(hz, 1)) ** 4) / (1 + (hz / hi) ** 4), x.shape[-1])
def swept(sec, f0, f1, curve=2):
    """Noise whose band climbs (or falls) from f0 to f1 Hz."""
    n = int(sec * RATE); x = rng.standard_normal((2, n)); out = np.zeros((2, n)); steps = 14
    for k in range(steps): # crossfaded bands
        c = f0 * (f1 / f0) ** (k / (steps - 1)); w = np.clip(1 - np.abs(np.linspace(0, 1, n) * (steps - 1) - k), 0, 1); out += band(x, c * 0.6, c * 1.6) * w * np.sqrt(500 / c)
    return out / np.abs(out).max()
def t_(sec): return np.arange(int(sec * RATE)) / RATE
t = t_(1.4); save('swell', swept(1.4, 300, 6000) * (t / 1.4) ** 3 * 0.7)
t = t_(1.6); save('dive', swept(1.6, 300, 1800) * (0.25 + 0.75 * t / 1.6) * np.minimum(1, (1.6 - t) * 8) * 0.55)
t = t_(1.3); save('pass', swept(1.3, 2600, 260) * np.exp(-((t - 0.45) / 0.22) ** 2) * np.vstack([np.linspace(1, .35, len(t)), np.linspace(.35, 1, len(t))]))
t = t_(3.2); phase = 2 * np.pi * np.cumsum(30 + 75 * np.exp(-t * 5)) / RATE; save('sub_drop', np.tanh(1.8 * np.sin(phase)) * np.exp(-t * 1.25) * 0.9)
t = t_(3.6); save('ring', np.sin(2 * np.pi * 3150 * t) * np.exp(-t * 1.4) * 0.12 * np.minimum(1, t * 6)) # the ears after the blast
t = t_(4.6); save('wind', swept(4.6, 260, 420) * np.sin(np.pi * t / 4.6) * 0.12)

def game(name, gain=0, pan=0, low=20000):
    """One of the game's own sounds: louder or softer (dB), to a side (-1..1), dulled by the distance (Hz)."""
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', AUDIO / f'{name}.m4a', '-f', 'f32le', '-ac', '1', '-ar', str(RATE), '-'], capture_output=True, check=True).stdout
    x = np.frombuffer(raw, '<f4').astype(float); x = band(x, 25, low) if low < 20000 else x; a = (pan + 1) * np.pi / 4
    y = np.vstack([np.cos(a) * x, np.sin(a) * x]) * 10 ** (gain / 20) * 1.2; y[:, -480:] *= np.linspace(1, 0, 480)
    label = f'{name}_{round(gain)}_{round(pan * 10)}_{low}'.replace('-', 'm'); save(label, y); return label
events = [] # (seconds, the sound)
def many(rows):
    for at, name, *how in rows: events.append((at, name if name in ('swell', 'dive', 'pass', 'sub_drop', 'ring', 'wind') else game(name, *how)))
many([(0, 'sub_drop'), (0, 'dive'), (.35, 'shot_howitzer_a1', -12, .2, 5000), (.8, 'shot_heavy_b1', -11, -.4, 4000)]) # the fall out of the sky
many([(1.5, 'pass'), (1.62, 'shot_heavy_b2', -3, -.7), (2.1, 'miss_land_a1', -4, .6), (2.45, 'shot_heavy_b3', -3, .7), (2.8, 'destroyed_a3', -5, -.6), (3.1, 'shot_rocket_a1', -2, -.5), (3.2, 'shot_rocket_a2', -2, .5), (3.35, 'shot_rocket_a1', -3, .2), (3.5, 'shot_rocket_a2', -3, -.2),
      (3.7, 'miss_land_a1', -5, -.5), (3.95, 'shot_heavy_b1', -2, .8), (4.2, 'destroyed_a1', -5, .4)]) # through the battle
many([(4.7, 'bomber_howl_a1', -2, -.7), (5.02, 'pass'), (4.6, 'swell'), (6, 'bomb_blast_a1', 3), (6, 'hq_blast_a1', 2), (6, 'sub_drop'), (6.1, 'destroyed_a2', -3, .4), (6.25, 'ring')]) # the Condor
many([(7.55, 'shot_breaker_a1', 0, -.3), (8.3, 'hit_armour_a1', -6, .4), (8.75, 'destroyed_building_a1', -7, .2), (9.05, 'shot_rocket_a1', -1, -.6), (9.18, 'shot_rocket_a2', -1, -.2), (9.31, 'shot_rocket_a1', -2, .2), (9.44, 'shot_rocket_a2', -2, .5), (10.2, 'destroyed_building_a2', -7, .3),
      (10.5, 'beam_hum_a1', -4, .3), (10.55, 'pass'), (11.3, 'shot_breaker_a2', -5, -.4), (12.1, 'shot_heavy_b2', -9, -.3, 5000), (12.1, 'swell'), (13.5, 'hq_blast_a1', 2), (13.5, 'sub_drop'), (13.55, 'destroyed_building_a2', -4, .2)]) # the HQ

# ---------------------------------------------------------------- the session
steps = []
def do(command, **args): steps.append(f'{command} {json.dumps(args)}')
do('track.new', rows=[dict(kind='audio', format='stereo', name=n) for n in BAND])
for n in BAND: do('file.import_audio', path=str(OUT / 'band' / f'{n}.wav'), track=n, at={'seconds': 0}, new_tracks=False)
CHAIN = {
    'Guitars': [('eq_7band', dict(hpf_on=1, hpf_freq=85, low_mid_freq=300, low_mid_gain=-1.5, high_mid_freq=2800, high_mid_gain=1.5)), ('compressor', dict(threshold=-14, ratio=2, attack=20, release=120))],
    'Lead': [('eq_7band', dict(hpf_on=1, hpf_freq=260, high_mid_freq=2500, high_mid_gain=2))],
    'Bass': [('compressor', dict(threshold=-20, ratio=6, attack=8, release=90, makeup=4))],
    'Kick': [('compressor', dict(threshold=-14, ratio=4, attack=12, release=60, makeup=2))],
    'Snare': [('compressor', dict(threshold=-16, ratio=4, attack=9, release=80, makeup=3))],
    'Toms': [('compressor', dict(threshold=-16, ratio=3, attack=12, release=110, makeup=2))],
}
for track, chain in CHAIN.items():
    for slot, (plugin, params) in enumerate(chain): do('mix.insert', track=track, slot=slot, plugin=plugin, params=params)
for track, db in {'Guitars': -4, 'Lead': -8.5, 'Bass': -6.5, 'Kick': -6, 'Snare': 1.5, 'Toms': 0, 'Cymbals': -3}.items(): do('mix.volume', tracks=[track], db=db)
do('mix.new_bus', name='Hall', format='stereo'); do('track.new', kind='aux', format='stereo', name='Hall'); do('track.input', tracks=['Hall'], input='Hall')
do('mix.insert', track='Hall', slot=0, plugin='plate_reverb', params=dict(mix=100, decay=2.2, pre_delay=24, damping=7500, low_cut=260))
for track, db in {'Guitars': -24, 'Lead': -13, 'Snare': -13, 'Toms': -14, 'Cymbals': -22}.items(): do('mix.send', track=track, slot=0, bus='Hall', level_db=db)
# the sounds: as many tracks as sound at once
lanes = []
for at, name in sorted(events):
    with wave.open(str(OUT / 'sfx' / f'{name}.wav')) as w: end = at + w.getnframes() / RATE
    lane = next((l for l in lanes if l['end'] <= at), None)
    if not lane: lane = {'name': f'Sound {len(lanes) + 1}', 'clips': []}; lanes.append(lane)
    lane['end'] = end; lane['clips'].append((at, name))
do('track.new', rows=[dict(kind='audio', format='stereo', name=l['name']) for l in lanes])
for l in lanes:
    for at, name in l['clips']: do('file.import_audio', path=str(OUT / 'sfx' / f'{name}.wav'), track=l['name'], at={'seconds': at}, new_tracks=False)
    do('mix.volume', tracks=[l['name']], db=-2)
do('track.new', kind='master', format='stereo')
do('mix.insert', track='Master 1', slot=0, plugin='compressor', params=dict(threshold=-9, ratio=1.8, attack=30, release=160, makeup=0))
do('mix.insert', track='Master 1', slot=1, plugin='maximizer', params=dict(threshold=-4, ceiling=-2, release=80))
(OUT / 'steps.txt').write_text('\n'.join(steps) + '\n')
subprocess.run([CLI, 'script', str(OUT / 'steps.txt'), '--bounce', str(OUT / 'mix.wav'), '--start', '0', '--end', str(LENGTH), '--save', str(OUT / 'store_music.scraft')], check=True, stdout=subprocess.DEVNULL)
print(OUT / 'mix.wav')
