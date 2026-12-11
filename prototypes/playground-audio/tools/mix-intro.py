"""Lays a candidate of the way in's sound under a film of the way in (tools/record-intro.mjs).

    python tools/mix-intro.py <folder of the film> <candidate> <out.wav> [slider 0-100]

Each sound is put where its moment came in the film, at the level the comparison page plays it (the slider,
squared; 60 unless given). A moment the film was cut short at ("skip") ends every sound within 0.15 s, as the
page does.
"""
import json
import pathlib
import sys
import wave

import numpy as np

SR = 48000
folder, name, out = pathlib.Path(sys.argv[1]), sys.argv[2], pathlib.Path(sys.argv[3])
slider = float(sys.argv[4]) if len(sys.argv) > 4 else 60.0
root = pathlib.Path(__file__).resolve().parent.parent / 'sound' / 'candidates'
manifest = json.loads((root / 'manifest.json').read_text(encoding='utf-8'))
film = json.loads((folder / 'cues.json').read_text(encoding='utf-8'))
sounds = manifest['boot'][name]['short' if film['kind'] == 'short' else 'full']

# The lobby is told two things by the page, that the way in has begun and that the porthole opens, and sets the
# other sounds by the clock of the sound from those two (as sound/sound.js does): a page that is busy drawing the
# room tells its moments late, while what is seen keeps time.
AFTER = {'full': {'power': {'ring': 0.22, 'name': 0.46, 'icons': 0.78}, 'open': {'expand': 0.439, 'land': 1.099}}, 'short': {'power': {}, 'open': {'land': 0.539}}}
told = dict(film['cues'])
cues = []
for anchor, others in AFTER['short' if film['kind'] == 'short' else 'full'].items():
    if anchor in told:
        cues += [(anchor, told[anchor])] + [(cue, told[anchor] + after) for cue, after in others.items()]
if 'skip' in told:
    cues = sorted([c for c in cues if c[1] < told['skip']] + [('skip', told['skip'])], key=lambda c: c[1])

mix = np.zeros((int((film['seconds'] + 4) * SR), 2))
for cue, at in cues:
    if cue == 'skip':
        i, n = int(at * SR), int(0.15 * SR)
        mix[i:i + n] *= np.exp(-np.arange(n) / (n / 4))[:, None]
        mix[i + n:] = 0
        break
    if cue not in sounds:
        continue
    with wave.open(str(root / sounds[cue]['file'])) as w:
        data = np.frombuffer(w.readframes(w.getnframes()), dtype='<i2').reshape(-1, 2) / 32768
    i = int(at * SR)
    mix[i:i + len(data)] += data[:len(mix) - i]
mix *= (slider / 100) ** 2
mix = mix[:int(film['seconds'] * SR)]
peak = float(np.max(np.abs(mix)))
print(f"{name} on {folder.name}: {len(mix) / SR:.2f} s, peak {20 * np.log10(peak + 1e-12):.1f} dBFS")
out.parent.mkdir(parents=True, exist_ok=True)
with wave.open(str(out), 'wb') as w:
    w.setnchannels(2)
    w.setsampwidth(2)
    w.setframerate(SR)
    w.writeframes(np.clip(np.round(mix * 32767), -32768, 32767).astype('<i2').tobytes())
