#!/usr/bin/env python3
"""The film of the Play Store listing (#478): 30 seconds of the real game with a few words and the game's own sounds.

    python3 tools/film/store_film.py <folder with clash.mp4, siege.mp4, base.mp4, barrage.mp4> <out.mp4>      (needs ffmpeg and Pillow)

The clips come from tools/film/store_scenes.js. Google shows the first 30 seconds without sound, so the fight comes first and the words say enough.
"""
import subprocess, sys, tempfile
from pathlib import Path

from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[2]
code = (ROOT / 'tools/images/store_pictures.py').read_text().split('OUT.mkdir(')[0]  # its helpers, without writing the pictures
pics = {'__file__': str(ROOT / 'tools/images/store_pictures.py')}
exec(compile(code, 'store_pictures', 'exec'), pics)

clips, out = Path(sys.argv[1]), Path(sys.argv[2])
tmp = Path(tempfile.mkdtemp(prefix='wolfram-film-'))
W, H, FPS, A = 1920, 1080, 30, ROOT / 'assets/audio'
CARDS = ROOT / 'art/store/play/en-US'  # tools/images/store_pictures.py makes them
# (clip or picture, start in it, seconds, words)
PARTS = [('clash.mp4', 2.0, 5.5, ('Ten minutes.', 'One valley.')), ('base.mp4', 0, 4.0, ('Build your base,', 'pick your army')),
         ('barrage.mp4', 1.2, 4.2, ('Let the', 'big guns talk')), (CARDS / 'phone-4-hangar.jpg', 0, 2.6, None),
         (CARDS / 'phone-5-camo.jpg', 0, 2.6, None), ('siege.mp4', 0.6, 7.6, ('Take their HQ', 'before they take yours')), ('end', 0, 3.5, None)]


def words(ws, path):
    im = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    d, f = ImageDraw.Draw(im), pics['font'](104)
    w = pics['two'](None, (0, 0), ws, f, 26)
    x, y = (W - w) / 2, 950
    d.polygon([(x - 50, y - 74), (x + w + 34, y - 74), (x + w + 50, y - 58), (x + w + 50, y + 74), (x - 34, y + 74), (x - 50, y + 58)], fill=(16, 17, 18, 215))
    d.rectangle([x - 34, y + 70, x + w + 50, y + 74], fill=pics['YELLOW'])
    pics['two'](d, (x, y), ws, f, 26)
    im.save(path)


def end(path):
    art = Image.open(ROOT / 'assets/ui/keyart/forged.jpg').convert('RGB')
    art = art.resize((round(art.width * H / art.height), H), Image.LANCZOS)
    art = art.crop((art.width - W - 200, 0, art.width - 200, H))
    shade = Image.new('L', (W, 1))
    for x in range(W): shade.putpixel((x, 0), round(230 * max(0, 1 - x / 1250) ** 0.8))
    art.paste(Image.new('RGB', art.size, pics['DARK']), (0, 0), shade.resize(art.size))
    d, f = ImageDraw.Draw(art), pics['font'](200, 900)
    d.text((110, 400), 'WOLFRAM', font=f, fill=pics['LIGHT'], anchor='lm'); d.text((110, 595), 'VALLEY', font=f, fill=pics['YELLOW'], anchor='lm')
    d.text((116, 740), 'STEEL, SMOKE AND ONE VALLEY', font=pics['font'](54, 700), fill=pics['LIGHT'], anchor='lm')
    art.save(path)


args, graph, t, starts = ['ffmpeg', '-y', '-loglevel', 'error'], [], 0, []
end(tmp / 'end.png')
n = 0
for i, (src, at, secs, ws) in enumerate(PARTS):
    starts.append(t); t += secs
    still = src == 'end' or not str(src).endswith('.mp4')
    if still:
        args += ['-loop', '1', '-framerate', str(FPS), '-t', str(secs), '-i', str(tmp / 'end.png' if src == 'end' else src)]
        graph.append(f"[{n}:v]scale=3840:2160,zoompan=z='1+0.0006*on':x='iw/2-iw/zoom/2':y='ih/2-ih/zoom/2':d=1:s={W}x{H}:fps={FPS},setsar=1,format=yuv420p[b{i}]")
    else:
        args += ['-ss', str(at), '-t', str(secs), '-i', str(clips / src)]
        graph.append(f'[{n}:v]fps={FPS},scale={W}:{H},setsar=1,format=yuv420p[b{i}]')
    n += 1
    if ws:
        words(ws, tmp / f'w{i}.png')
        args += ['-loop', '1', '-framerate', str(FPS), '-t', str(secs), '-i', str(tmp / f'w{i}.png')]
        graph.append(f'[{n}:v]format=rgba,fade=in:st=0.25:d=0.25:alpha=1,fade=out:st={secs - 0.3}:d=0.25:alpha=1[w{i}];[b{i}][w{i}]overlay=0:0:shortest=1[v{i}]')
        n += 1
    else: graph.append(f'[b{i}]null[v{i}]')
graph.append(''.join(f'[v{i}]' for i in range(len(PARTS))) + f'concat=n={len(PARTS)}:v=1:a=0,fade=in:st=0:d=0.3,fade=out:st={t - 0.5}:d=0.5[v]')
# the sounds: (file, second in the film, loudness); a bed below it all
c, b, g, h, k, s, e = starts
HITS = [('shot_heavy_b1', c + .1, .8), ('destroyed_a1', c + .7, .7), ('shot_light_b1', c + 1.2, .6), ('shot_heavy_b2', c + 1.7, .8), ('destroyed_a2', c + 2.4, .8), ('shot_light_b2', c + 2.9, .5),
        ('hit_armour_a1', c + 3.3, .6), ('shot_heavy_b3', c + 3.8, .8), ('destroyed_a3', c + 4.6, .8), ('engine_drive_heavy_b1', b, .7), ('cue_button_a1', b + .3, .6), ('shot_howitzer_a1', g + .1, .9),
        ('shot_rocket_a1', g + .8, .8), ('destroyed_a1', g + 1.5, .8), ('shot_howitzer_a2', g + 2.2, .9), ('destroyed_a2', g + 3.1, .8), ('cue_draw_a1', h, .5), ('cue_select_a1', k + .2, .8),
        ('shot_heavy_b1', s + .1, .8), ('hq_blast_a1', s + .4, 1), ('destroyed_building_a1', s + 1.6, .9), ('destroyed_building_a2', s + 2.6, .9), ('shot_heavy_b2', s + 4.2, .7), ('destroyed_a3', s + 5.4, .7), ('cue_win_a1', e - .8, 1)]
args += ['-stream_loop', '-1', '-t', str(t), '-i', str(A / 'bed_b1.m4a')]
graph.append(f'[{n}:a]aresample=48000,volume=0.7[a0]'); bed = n; n += 1
for i, (name, at, vol) in enumerate(HITS, 1):
    args += ['-i', str(A / f'{name}.m4a')]
    graph.append(f'[{n}:a]aresample=48000,volume={vol},adelay={round(at * 1000)}:all=1[a{i}]'); n += 1
graph.append(''.join(f'[a{i}]' for i in range(len(HITS) + 1)) + f'amix=inputs={len(HITS) + 1}:duration=first:normalize=0,loudnorm=I=-16:TP=-1.5,aresample=48000,afade=out:st={t - 0.8}:d=0.8[a]')
args += ['-filter_complex', ';'.join(graph), '-map', '[v]', '-map', '[a]', '-t', str(t), '-c:v', 'libx264', '-preset', 'medium', '-crf', '22', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '192k', '-ac', '2', '-movflags', '+faststart', str(out)]
subprocess.run(args, check=True)
print(out, f'{t:.1f} s')
