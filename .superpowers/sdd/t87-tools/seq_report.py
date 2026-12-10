# seq_report.py seq.json out_prefix w0 step: frame-to-frame change (mean absolute difference, 0..255) of the
# zoom sequence with impostors and with models, an animated GIF of each, and a sheet of the frames side by side.
import base64, io, json, sys
import numpy as np
from PIL import Image, ImageDraw
d = json.load(open(sys.argv[1])); pre = sys.argv[2]; w0 = float(sys.argv[3]); step = float(sys.argv[4])
dec = lambda s: Image.open(io.BytesIO(base64.b64decode(s.split(',')[1]))).convert('RGB')
seqs = {k: [dec(s) for s in d[k]] for k in ('impostors', 'models')}
print('impostor switch', d['impostorDistance'])
diffs = {}
for k, fr in seqs.items():
    a = [np.asarray(f).astype(float) for f in fr]
    diffs[k] = [float(np.abs(a[i + 1] - a[i]).mean()) for i in range(len(a) - 1)]
print('width   impostors  models   (mean |frame - previous frame|)')
for i in range(len(diffs['models'])):
    print(f"{w0 + (i + 1) * step:6.0f}  {diffs['impostors'][i]:8.2f}  {diffs['models'][i]:8.2f}")
print('max', max(diffs['impostors']), max(diffs['models']), 'mean', np.mean(diffs['impostors']), np.mean(diffs['models']))
# the impostors' sequence as a GIF at 50 %, every second step (the repository keeps it small), 150 ms a frame
small = [f.resize((int(f.width * 0.5), int(f.height * 0.5)), Image.LANCZOS) for f in seqs['impostors'][::2]]
small[0].save(f'{pre}_impostors.gif', save_all=True, append_images=small[1:], duration=150, loop=0)
