"""Checks whether the stems of a piece can be layered: do they line up with the mix, and do they add up to it?

    python tools/stems.py bgm/candidates/A1_ocean-atelier.wav bgm/candidates/stems-A1

Time-of-day arrangements are planned as layers of one recording (piano and bells in the morning, the rhythm added
at noon ...). That only works if every stem starts on the same sample as the mix and if the stems together are
the mix. This measures both, and how much each stem carries. It cannot tell how clean a stem sounds: an
instrument that leaks into another stem is heard, not measured here.
"""
import json
import subprocess
import sys
from pathlib import Path

import numpy as np

RATE = 48000
OUT = Path(__file__).resolve().parent.parent / 'analysis'


def decode(path):
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', str(path), '-f', 'f32le', '-ac', '2', '-ar', str(RATE), '-'],
                         capture_output=True, check=True).stdout
    return np.frombuffer(raw, dtype=np.float32).reshape(-1, 2)


def db(x):
    return round(float(20 * np.log10(max(x, 1e-9))), 1)


def rms(x):
    return float(np.sqrt(np.mean(np.square(x, dtype=np.float64))))


def offset_of(a, b, reach=1.0, step=12):
    """How many samples b is late against a (negative: early), searched within +-reach seconds."""
    x, y = a[::step], b[::step]                                  # a coarse look at 4 kHz, then the exact sample
    n = min(len(x), len(y), 60 * RATE // step)
    x, y = x[:n] - x[:n].mean(), y[:n] - y[:n].mean()
    size = 1 << int(np.ceil(np.log2(2 * n)))
    corr = np.fft.irfft(np.fft.rfft(y, size) * np.conj(np.fft.rfft(x, size)), size)
    lags = int(reach * RATE / step)
    window = np.concatenate([corr[-lags:], corr[:lags + 1]])
    coarse = (int(np.argmax(window)) - lags) * step
    n = min(len(a), len(b)) - 2 * RATE
    best, best_lag = -np.inf, 0
    for lag in range(coarse - step, coarse + step + 1):
        s = float(np.dot(a[RATE:RATE + 20 * RATE], b[RATE + lag:RATE + lag + 20 * RATE])) if RATE + lag >= 0 and n > 21 * RATE else -np.inf
        if s > best:
            best, best_lag = s, lag
    return best_lag


def main():
    mix_path, folder = Path(sys.argv[1]), Path(sys.argv[2])
    mix = decode(mix_path)
    mono = mix.mean(axis=1)
    rows, total = [], np.zeros_like(mix, dtype=np.float64)
    for path in sorted(folder.glob('*.wav')):
        stem = decode(path)
        lag = offset_of(mono, stem.mean(axis=1))
        n = min(len(mix), len(stem))
        total[:n] += stem[:n]
        seconds = stem[:n - n % RATE].reshape(-1, RATE, 2)
        level = np.sqrt(np.mean(np.square(seconds, dtype=np.float64), axis=(1, 2)))
        rows.append({'file': path.name, 'durationSec': round(len(stem) / RATE, 2), 'rmsDbfs': db(rms(stem)), 'peakDbfs': db(float(np.abs(stem).max())),
                     'soundingPercent': round(100 * float(np.mean(level > 10 ** (-50 / 20)))), 'offsetSamples': lag})
    n = min(len(mix), len(total))
    body = slice(RATE, n - 5 * RATE)                              # the ends are left out: lengths differ by a few frames
    energy = sum(10 ** (r['rmsDbfs'] / 10) for r in rows)
    for r in rows:
        r['sharePercent'] = round(100 * 10 ** (r['rmsDbfs'] / 10) / energy, 1)
    gain = float(np.sum(mix[body] * total[body]) / np.sum(total[body] ** 2))
    result = {
        'mix': mix_path.name, 'mixDurationSec': round(len(mix) / RATE, 2), 'mixRmsDbfs': db(rms(mix)), 'stems': rows,
        'sum': {'rmsDbfs': db(rms(total[body])), 'bestGain': round(gain, 3),
                'residualDb': round(db(rms(mix[body] - total[body])) - db(rms(mix[body])), 1),
                'residualAfterGainDb': round(db(rms(mix[body] - gain * total[body])) - db(rms(mix[body])), 1),
                'correlation': round(float(np.corrcoef(mix[body].mean(axis=1), total[body].mean(axis=1))[0, 1]), 4)},
        'notes': {'offsetSamples': 'How late the stem is against the mix, in samples at 48 kHz. 0 for every stem means they can be layered as they are.',
                  'residualDb': 'The level of (mix - sum of stems) under the mix. Near 0 dB: the stems do not add up to the mix; -20 dB and lower: they nearly do.',
                  'soundingPercent': 'The share of seconds in which the stem is above -50 dBFS.'},
    }
    OUT.mkdir(exist_ok=True)
    (OUT / f'stems_{mix_path.stem.split("_")[0]}.json').write_text(json.dumps(result, ensure_ascii=False, indent=1), encoding='utf-8')
    print(f"mix   {result['mixDurationSec']}s  {result['mixRmsDbfs']} dBFS")
    for r in rows:
        print(f"  {r['file']:28s} {r['durationSec']}s  rms {r['rmsDbfs']:6.1f}  peak {r['peakDbfs']:6.1f}  share {r['sharePercent']:5.1f}%  sounding {r['soundingPercent']:3d}%  offset {r['offsetSamples']}")
    s = result['sum']
    print(f"sum   rms {s['rmsDbfs']}  residual {s['residualDb']} dB (after gain {s['bestGain']}: {s['residualAfterGainDb']} dB)  correlation {s['correlation']}")


if __name__ == '__main__':
    main()
