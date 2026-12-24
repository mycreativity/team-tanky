#!/usr/bin/env python3
"""The music and the sound of the Play Store cinematic (#488), made in SoundCraft.

    python3 tools/film/store_music.py <soundcraft-cli> <work folder>

Writes the notes (score.mid), the designed sounds (sfx/*.wav) and the script SoundCraft runs (steps.txt); then SoundCraft builds the session
(store_music.scraft, open it in the app to change it) and bounces mix.wav. Python with numpy, and ffmpeg to read the game's own sounds.
120 beats a minute, D minor; a bar is 2 s, so the film's moments are on bar lines: the hit at 10 s, the cut at 14 s, the title at 24 s.
"""
import json, struct, subprocess, sys, wave
from pathlib import Path
import numpy as np

CLI, OUT = sys.argv[1], Path(sys.argv[2]).resolve()
AUDIO = Path(__file__).resolve().parents[2] / 'assets/audio'
(OUT / 'sfx').mkdir(parents=True, exist_ok=True)
RATE, LENGTH = 48000, 28.0
rng = np.random.default_rng(488)

# ---------------------------------------------------------------- the notes: (beat, length in beats, pitch, how hard)
D1, D2, D3, D4, D5 = 26, 38, 50, 62, 74
score = {n: [] for n in ('Drone', 'Pulse', 'Strings', 'Braam', 'Bass', 'Brass', 'Lead', 'Taiko', 'Drums')}
def note(track, at, long, pitch, hard=100): score[track].append((at, long, pitch, max(1, min(127, int(hard)))))

note('Drone', 0, 19, D1, 80); note('Drone', 0, 19, D2, 70); note('Drone', 21, 7, D1, 70)
for at, hard, long in [(0, 88, 3.5), (8, 100, 3.5), (12, 92, 3), (16, 112, 2.6), (28, 127, 3.5), (36, 118, 3), (44, 122, 3), (48, 127, 7)]:
    for p in (D1, D2, D2 + 7, D3): note('Braam', at, long, p, hard)
# the pulse: sixteenths that climb towards the hit, and carry the second half
for i in range(8 * 4 - 1 + 44):
    at = 0 + i * 0.25
    if at >= 19: break
    figure = [D3, D3, D3 + 7, D3, D3 + 3, D3, D3 + 7, D3 + 5] if at < 12 else [D3, D3 + 7, D4, D3 + 7, D3 + 8, D3 + 7, D4 + 3, D3 + 7]
    note('Pulse', at, 0.16, figure[i % 8], 70 + at * 2 + (16 if i % 4 == 0 else 0))
CHORDS = [(28, D2, (0, 3, 7)), (32, D2 + 3, (0, 4, 9)), (36, D2 - 4, (0, 4, 7)), (40, D2 - 2, (0, 4, 7)), (44, D2 - 5, (0, 4, 7))] # Dm, Dm over F, Bb, C, A
for at, root, shape in CHORDS:
    tones = [root + 24 + s for s in shape]
    for i in range(16): note('Pulse', at + i * 0.25, 0.14, [tones[0], tones[1], tones[2], tones[1] + 12][i % 4] + (12 if i % 8 == 7 else 0), 66 + (22 if i % 4 == 0 else 0))
    for t in tones: note('Strings', at, 3.95, t, 88); note('Strings', at, 3.95, t + 12, 74)
    # the riff: gallop on the root, a lift at the end of the bar
    low = root - 12
    for beat, long, up in [(0, .4, 0), (.5, .2, 0), (.75, .2, 0), (1, .4, 0), (1.5, .4, 3 if root == D2 else 0), (2, .4, 0), (2.5, .2, 0), (2.75, .2, 0), (3, .4, 0), (3.5, .2, 7), (3.75, .2, 5)]:
        note('Bass', at + beat, long, low + up, 118 if beat in (0, 2) else 100)
    for beat, hard in [(0, 120), (1.5, 96), (2.5, 108)]:
        for t in tones: note('Brass', at + beat, 0.42, t, hard)
for at, long, p in [(28, 1.5, D4), (29.5, .5, D4 + 3), (30, 2, D4 + 7), (32, 1.5, D4 + 5), (33.5, .5, D4 + 3), (34, 1, D4 + 2), (35, 1, D4 - 2), (36, 1.5, D4 + 3), (37.5, .5, D4 + 5), (38, 2, D4 + 8),
                    (40, 1.5, D4 + 5), (41.5, .5, D4 + 7), (42, 2, D4 + 10), (44, 1, D4 + 7), (45, 1, D4 + 11), (46, 2, D4 + 14), (48, 6, D5)]:
    note('Lead', at, long * 0.97, p, 112); note('Lead', at, long * 0.97, p - 12, 100)
for t in (D3, D3 + 7, D4, D4 + 7): note('Strings', 48, 6.5, t, 92)
for t in (D3 + 7, D4, D4 + 3): note('Strings', 21, 6.6, t, 48) # after the blast: far and thin
# drums: General MIDI, 36 kick, 38 snare, 41 43 45 47 50 toms, 49 crash, 42 hat
def drum(at, p, hard, track='Taiko'): note(track, at, 0.2, p, hard)
for at in (0, 8): drum(at, 41, 110); drum(at, 36, 110)
for b in range(8, 16):
    drum(b, 41, 84 + (b - 8) * 4)
    if b % 2: drum(b + .5, 43, 74 + (b - 8) * 3); drum(b + .75, 43, 66 + (b - 8) * 3)
for i in range(12): drum(16 + i * .25, 41 if i % 4 == 0 else 45, 72 + i * 4)
for i in range(4): drum(18.5 + i * .125, 47, 100 + i * 6)
for i in range(0, 32): drum(12 + i * .25 * (19 - 12) / 8, 42, 40 + i, 'Drums')
for b in (24, 26, 27): drum(b, 41, 60 + (b - 24) * 12)
for i in range(8): drum(27 + i * .125, 45 if i < 4 else 41, 70 + i * 7)
for bar in range(5):
    at = 28 + bar * 4
    for beat in (0, .75, 1.5, 2, 2.75): drum(at + beat, 36, 124 if beat in (0, 2) else 104, 'Drums')
    for beat in (1, 3): drum(at + beat, 38, 124, 'Drums'); drum(at + beat, 41, 120)
    for i in range(8): drum(at + i * .5, 42, 78 if i % 2 else 58, 'Drums')
    for beat, p, hard in [(0, 41, 122), (.5, 43, 84), (.75, 43, 92), (1.5, 45, 100), (2.25, 43, 88), (2.5, 41, 112), (3.25, 45, 92), (3.5, 45, 104), (3.75, 43, 112)]: drum(at + beat, p, hard)
    if bar in (0, 2, 4): drum(at, 49, 118, 'Drums')
for i in range(8): drum(46 + i * .25, 38, 84 + i * 5, 'Drums')
for p in (36, 49): drum(48, p, 127, 'Drums')
for p in (41, 43): drum(48, p, 127)

def varlen(n):
    out = [n & 127]
    while n := n >> 7: out.insert(0, n & 127 | 128)
    return bytes(out)
def midi(path):
    def chunk(events, name):
        body, last = varlen(0) + b'\xff\x03' + bytes([len(name)]) + name.encode(), 0
        for at, data in sorted(events, key=lambda e: (e[0], e[1][0] & 0xF0 != 0x80)): body += varlen(at - last) + data; last = at
        body += varlen(0) + b'\xff\x2f\x00'
        return b'MTrk' + struct.pack('>I', len(body)) + body
    parts = [chunk([(0, b'\xff\x51\x03' + (500000).to_bytes(3, 'big'))], 'Tempo')]
    for i, (name, notes) in enumerate(score.items()):
        ch = 9 if name in ('Taiko', 'Drums') else i
        parts.append(chunk([e for at, long, p, v in notes for e in ((round(at * 480), bytes([0x90 | ch, p, v])), (round((at + long) * 480), bytes([0x80 | ch, p, 0])))], name))
    path.write_bytes(b'MThd' + struct.pack('>IHHH', 6, 1, len(parts), 480) + b''.join(parts))
midi(OUT / 'score.mid')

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
t = t_(3); save('riser', swept(3, 220, 7000) * (t / 3) ** 2.2 * 0.8)
t = t_(2); save('swell', swept(2, 300, 5000) * (t / 2) ** 3 * 0.7)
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
for i, (at, pan) in enumerate([(.6, .2), (1.3, -.4), (1.9, .5), (2.6, -.1), (3.2, .3), (3.8, -.5), (4.3, .1)]): events.append((at, game(f'shot_heavy_b{i % 3 + 1}', -17 + i * 1.3, pan, 1400 + i * 300)))
for i, (at, pan) in enumerate([(4.7, .5), (5.35, -.4), (6.0, .8), (6.45, -.8), (7.1, .7)]): events.append((at + 0.03, game(f'shot_heavy_b{i % 3 + 1}', -2 if i < 4 else -9, pan)))
events += [(5.0, game('hit_armour_a1', -13, .3)), (5.7, game('miss_land_a1', -13, 0)), (6.75, game('hit_armour_a2', -14, .2)), (7.7, game('shot_heavy_b2', -12, .3, 5000)), (8.4, game('hit_armour_a3', -10, -.3)), (9.55, game('shot_heavy_b1', -9, .4, 7000))]
events += [(7.95, game('bomber_howl_a1', -5, -.8)), (8.55, 'pass'), (7.0, 'riser'), (10.0, game('bomb_blast_a1', 3)), (10.0, game('hq_blast_a1', 2, 0)), (10.02, 'sub_drop'), (10.12, game('destroyed_a1', -3, -.4)), (10.5, game('destroyed_a2', -9, .4)), (10.35, 'ring'), (10.3, 'wind'), (12.0, 'swell')]
events += [(14.05, game('shot_breaker_a1', -1, -.3)), (15.9, game('shot_breaker_a2', -3, -.3)), (17.8, game('shot_breaker_a1', -5, -.4)), (14.1, game('beam_hum_a1', -9, .3)), (15.3, game('beam_hiss_a1', -11, .5)), (16.6, game('beam_hum_a1', -11, 0)), (16.3, game('hit_armour_a2', -9, .4)),
           (15.0, game('shot_missile_a1', -9, .3)), (18.7, game('destroyed_building_a1', -7, .2)), (20.4, game('shot_heavy_b1', -14, -.3, 3000)), (21.2, game('shot_heavy_b3', -15, .3, 2500)), (22.3, game('shot_howitzer_a1', -13, .1, 3000)), (22.0, 'swell'), (24.0, 'sub_drop'), (24.0, game('hq_blast_a1', -1)), (24.05, game('destroyed_building_a2', -6, .2))]

# ---------------------------------------------------------------- the session
steps = []
def do(command, **args): steps.append(f'{command} {json.dumps(args)}')
do('file.import_midi', path=str(OUT / 'score.mid'))
SYNTH = {
    'Drone': dict(osc2_detune=11, osc2_semitones=-12, cutoff=260, resonance=12, filter_env_amount=0, amp_attack=900, amp_sustain=100, amp_release=900),
    'Pulse': dict(osc2_detune=9, cutoff=900, resonance=22, filter_env_amount=34, amp_attack=2, amp_decay=140, amp_sustain=25, amp_release=90, filter_decay=110, filter_sustain=8),
    'Strings': dict(osc2_detune=14, cutoff=2600, resonance=6, filter_env_amount=8, amp_attack=140, amp_sustain=92, amp_release=520),
    'Braam': dict(osc2_wave=1, osc2_detune=17, cutoff=420, resonance=18, filter_env_amount=52, amp_attack=18, amp_decay=1600, amp_sustain=45, amp_release=1100, filter_attack=60, filter_decay=1500, filter_sustain=14),
    'Bass': dict(osc2_wave=1, osc2_detune=8, cutoff=620, resonance=24, filter_env_amount=42, amp_attack=2, amp_decay=220, amp_sustain=60, amp_release=70, filter_decay=170, filter_sustain=22),
    'Brass': dict(osc2_detune=12, cutoff=1100, resonance=14, filter_env_amount=46, amp_attack=9, amp_decay=300, amp_sustain=55, amp_release=160, filter_attack=22, filter_decay=260, filter_sustain=30),
    'Lead': dict(osc2_detune=10, cutoff=1700, resonance=12, filter_env_amount=36, amp_attack=24, amp_sustain=88, amp_release=320, filter_attack=60, filter_decay=600, filter_sustain=55, glide=28),
    'Taiko': dict(kick_tune=-7, kick_decay=900, tom_tune=-9, tom_decay=850),
    'Drums': dict(kick_tune=-2, kick_decay=420, snare_tune=-3, snare_snappy=72, snare_decay=300, hat_decay=60, cymbal_decay=3200),
}
for track, params in SYNTH.items():
    for p, v in params.items(): do('mix.instrument_param', track=track, param=p, value=v)
CHAIN = {
    'Drone': [('saturator', dict(drive=9, tone=5000, output=-4))],
    'Pulse': [('saturator', dict(drive=6, output=-3)), ('eq_7band', dict(hpf_on=1, hpf_freq=140, high_shelf_gain=3))],
    'Strings': [('eq_7band', dict(hpf_on=1, hpf_freq=200, high_mid_gain=2)), ('chorus', {})],
    'Braam': [('saturator', dict(drive=20, bias=18, output=-9)), ('eq_7band', dict(low_mid_gain=-2, high_mid_freq=2200, high_mid_gain=4))],
    'Bass': [('saturator', dict(drive=22, bias=12, tone=6500, output=-10)), ('compressor', dict(threshold=-18, ratio=5, attack=6, release=80, makeup=3))],
    'Brass': [('saturator', dict(drive=11, output=-5)), ('eq_7band', dict(hpf_on=1, hpf_freq=130, high_mid_gain=3))],
    'Lead': [('saturator', dict(drive=9, output=-4)), ('eq_7band', dict(hpf_on=1, hpf_freq=170, high_mid_gain=2))],
    'Taiko': [('saturator', dict(drive=13, tone=7000, output=-4)), ('compressor', dict(threshold=-16, ratio=4, attack=14, release=120, makeup=4))],
    'Drums': [('compressor', dict(threshold=-16, ratio=4, attack=10, release=90, makeup=3)), ('saturator', dict(drive=5, output=-2))],
}
for track, chain in CHAIN.items():
    for slot, (plugin, params) in enumerate(chain): do('mix.insert', track=track, slot=slot, plugin=plugin, params=params)
LEVEL = {'Drone': -6, 'Pulse': -5, 'Strings': -15, 'Braam': -9, 'Bass': -9, 'Brass': -12, 'Lead': -8, 'Taiko': -4, 'Drums': -6}
for track, db in LEVEL.items(): do('mix.volume', tracks=[track], db=db)
# the music holds back until the hit, so the hit is the loudest thing of the film; and it makes room for the guns close by and for the Rhino
RIDE = [(0, 0), (4, 0), (9.4, 1), (9.55, 0), (13.9, 0), (14, 0), (24, 0), (28, 0)]
for gun in (4.73, 5.38, 6.03, 6.48): RIDE += [(gun - 0.02, None), (gun, -5), (gun + 0.25, -4), (gun + 0.42, None)]
curve = sorted(p for p in RIDE if p[1] is not None and not 4.7 < p[0] < 7); base = lambda at: float(np.interp(at, [p[0] for p in curve], [p[1] for p in curve]))
for track, db in LEVEL.items():
    for at, by in sorted(RIDE, key=lambda p: p[0]): do('automation.set_point', track=track, param='volume', at={'seconds': at}, value=round(db + (base(at) if by is None else by), 2))
# the pulse opens up as the camera comes down
do('mix.insert', track='Pulse', slot=2, plugin='eq_1band', params=dict(type='Low Pass'))
for at, hz in [(0, 900), (4, 2200), (9.5, 9000), (13.9, 9000), (14, 9000), (28, 9000)]: do('automation.set_point', track='Pulse', param='plugin:c:freq', at={'seconds': at}, value=hz)
# one hall for all of it
do('mix.new_bus', name='Hall', format='stereo'); do('track.new', kind='aux', format='stereo', name='Hall'); do('track.input', tracks=['Hall'], input='Hall')
do('mix.insert', track='Hall', slot=0, plugin='plate_reverb', params=dict(mix=100, decay=3.4, pre_delay=28, damping=7000, low_cut=220))
for track, db in {'Pulse': -17, 'Strings': -11, 'Braam': -10, 'Brass': -12, 'Lead': -10, 'Taiko': -13, 'Drums': -20}.items(): do('mix.send', track=track, slot=0, bus='Hall', level_db=db)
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
