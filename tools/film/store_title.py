#!/usr/bin/env python3
"""The title of the Play Store cinematic (#488), made in EffectCraft: 3.5 seconds with a see-through ground, laid over the last shot by store_edit.py.

    python3 tools/film/store_title.py <effectcraft-cli> <work folder> [half]

Writes title.jsonl (what EffectCraft runs), store_title.ecproj (open it in the app to change it) and title.mov (ProRes 4444).
Needs the font Big Shoulders Display on the machine (art/brand-v2/fonts).
"""
import json, math, subprocess, sys
from pathlib import Path

CLI, OUT = sys.argv[1], Path(sys.argv[2]).resolve(); OUT.mkdir(parents=True, exist_ok=True)
LONG, FPS, steps = 3.5, 30, []; SIZE = ['--resolution', sys.argv[3]] if len(sys.argv) > 3 else [] # half: for a preview
def do(command, **params): steps.append({'command': command, 'params': params})
def keys(path, f, until):
    """A key on each frame until this moment; f gives the value."""
    for i in range(round(until * FPS) + 1): do('prop.addKey', path=path, time=i / FPS, value=f(i / FPS))
out = lambda t, speed: math.exp(-t * speed) # fast at first, then it settles

do('file.newProject'); do('comp.new', name='Title', width=1920, height=1080, frameRate=FPS, duration=LONG, background='#000000', shutterAngle=220)
do('layer.newSolid', name='Shade', color='#0B0C0D'); keys('transform/opacity', lambda t: 56 * min(1, t / 0.7), 0.7)
for name, x, justify, fill, side in [('WOLFRAM', 1070, 'right', '#F4EFE4', -1), ('VALLEY', 1126, 'left', '#F5C400', 1)]:
    do('layer.newText', text=name, font='Big Shoulders Display', style='Black', size=240, fill=fill, justify=justify, position=[x, 600])
    do('layer.setSwitch', switch='motionBlur', value=True)
    # it lands with the blow, from the sides, and creeps on for as long as it stands
    keys('transform/position', lambda t: [x + side * 620 * out(t, 13) + side * 5 * t, 600, 0], 0.7); do('prop.addKey', path='transform/position', time=LONG, value=[x + side * 5 * LONG, 600, 0])
    keys('transform/scale', lambda t: [100 + 60 * out(t, 12) + 0.8 * t] * 2 + [100], 0.7); do('prop.addKey', path='transform/scale', time=LONG, value=[100 + 0.8 * LONG] * 2 + [100])
    do('effect.apply', effect='ec.blur.gaussian'); keys('effects/#1/blurriness', lambda t: 60 * out(t, 14), 0.6)
    do('effect.apply', effect='ec.generate.cclightsweep')
    for p, v in dict(direction=-28, width=130, sweepIntensity=85, edgeIntensity=20).items(): do('prop.set', path=f'effects/#2/{p}', value=v)
    for t, at in [(0.9, -300), (1.9, 2220)]: do('prop.addKey', path='effects/#2/center', time=t, value=[at, 540])
do('layer.newText', text='TANK RTS', font='Big Shoulders Display', style='Bold', size=70, fill='#F4EFE4', justify='center', tracking=300, position=[970, 728])
keys('transform/opacity', lambda t: 100 * max(0, min(1, (t - 0.5) / 0.35)), 0.9)
for name, x0, x1 in [('Rule left', 700, 460), ('Rule right', 1220, 1460)]:
    do('layer.newSolid', name=name, color='#F5C400', width=240, height=6); do('prop.set', path='transform/position', value=[(x0 + x1) / 2, 704, 0])
    keys('transform/scale', lambda t: [100 * (1 - out(max(0, t - 0.45), 9)), 100, 100], 1.1)
do('layer.newSolid', name='Flash', color='#FFF3DC'); keys('transform/opacity', lambda t: 82 * out(t, 10) if t < 0.5 else 0, 0.5)
do('comp.setSwitch', switch='motionBlur', value=True)
do('file.saveAs', path=str(OUT / 'store_title.ecproj'))
(OUT / 'title.jsonl').write_text('\n'.join(map(json.dumps, steps)) + '\n')
run = lambda *a: subprocess.run([CLI, *a], check=True, stdout=subprocess.DEVNULL, cwd=OUT)
run('run', '--commands', str(OUT / 'title.jsonl'))
# without a graphics card a second takes 40 s: three parts at the same time
CUTS = [0, 1.0, 2.2, LONG]; parts = [OUT / f'part_{i}' / 'title.mov' for i in range(3)] # a folder each: EffectCraft runs one export per folder
for p in parts: p.parent.mkdir(exist_ok=True)
jobs = [subprocess.Popen([CLI, '--project', str(OUT / 'store_title.ecproj'), 'render', '--comp', 'Title', '--start', str(CUTS[i]), '--end', str(CUTS[i + 1]), *SIZE, '--out', str(p), '--format', 'prores', '--prores', '4444', '--channels', 'rgba'], stdout=subprocess.DEVNULL, stderr=open(OUT / f'render_{i}.log', 'w'), cwd=OUT) for i, p in enumerate(parts)]
if any(j.wait() for j in jobs): sys.exit('EffectCraft could not render the title')
(OUT / 'parts.txt').write_text(''.join(f"file '{p.relative_to(OUT)}'\n" for p in parts))
subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'concat', '-i', 'parts.txt', '-c', 'copy', 'title.mov'], check=True, cwd=OUT)
print(OUT / 'title.mov')
