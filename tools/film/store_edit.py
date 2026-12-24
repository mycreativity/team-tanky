#!/usr/bin/env python3
"""The edit of the Play Store trailer (#488) in FilmCraft: the film, the title from 13.5 s on, the music under it; 17 s.

    python3 tools/film/store_edit.py <filmcraft-cli> <out folder> <film.mp4> <title.mov> <mix.wav> [name]

Writes <name>.fcproj (open it in the app to change it) and <name>.mp4 (H.264, AAC). The film's own size is the size of the trailer.
"""
import json, subprocess, sys
from pathlib import Path

CLI, OUT, FILM, TITLE, MIX = sys.argv[1], *(Path(p).resolve() for p in sys.argv[2:6]); NAME = sys.argv[6] if len(sys.argv) > 6 else 'trailer'
w, h = map(int, subprocess.run(['ffprobe', '-v', 'error', '-select_streams', 'v', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', FILM], capture_output=True, text=True, check=True).stdout.strip().strip(',').split(','))
steps = [('file.newProject', dict(name='Wolfram Valley trailer')),
         ('file.import', dict(paths=[str(FILM), str(TITLE), str(MIX)])), # items 1, 2 and 3
         ('file.newSequence', dict(name='Trailer', width=w, height=h, fps=30, sampleRate=48000, video=2, audio=1)),
         ('timeline.place', dict(item=1, track='V1', seconds=0, insert=False, audio=False)),
         ('timeline.place', dict(item=2, track='V2', seconds=13.5, insert=False, audio=False)),
         ('timeline.place', dict(item=3, track='A1', seconds=0, insert=False, video=False)),
         ('file.exportMedia', dict(path=str(OUT / f'{NAME}.mp4'), format='h264', width=w, height=h, fps=30, bitrateMode='vbr1Pass', bitrateKbps=16000 if h > 700 else 5000, wait=True))]
OUT.mkdir(parents=True, exist_ok=True); script = OUT / f'{NAME}.jsonl'; script.write_text(''.join(json.dumps(dict(id=i, params=p)) + '\n' for i, p in steps))
subprocess.run([CLI, 'run', str(script), '--save-as', str(OUT / f'{NAME}.fcproj')], check=True)
