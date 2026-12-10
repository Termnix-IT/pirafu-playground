"""Measure the BGM candidates in bgm/candidates/ and write what was measured to analysis/.

    python tools/analyze.py            every candidate
    python tools/analyze.py A1 C2      only these ids (the part of the file name before the first underscore)

For each file it writes analysis/<id>.json (the figures), <id>_wave.png and <id>_spec.png (pictures for the
audition page), and analysis/summary.json (one line per file, for comparing).

It needs ffmpeg and ffprobe on the PATH, and numpy. Nothing here is a judgement of the music: these are figures
that can be measured from the file. What they cannot tell is written next to each of them (see NOTES).
"""
import json
import math
import re
import subprocess
import sys
from pathlib import Path

import numpy as np

HERE = Path(__file__).resolve().parent.parent
SOURCE = HERE / 'bgm' / 'candidates'
OUT = HERE / 'analysis'
EXTENSIONS = {'.mp3', '.wav', '.flac', '.m4a', '.ogg', '.opus'}

NOTES = {
    'tempo': 'Estimated from the rhythm of note onsets (autocorrelation of spectral flux). It can settle on half or '
             'double the felt tempo, and a piece with a free or changing tempo has no single value. Both best '
             'candidates are listed; trust the ear over the figure.',
    'loudness': 'Integrated loudness, loudness range and true peak as ffmpeg measures them (EBU R 128).',
    'silence': 'Head and tail are counted as silent below -50 dBFS (RMS over 50 ms).',
    'fade': 'The tail is called a fade when the level of the last 3 s falls steadily and ends 18 dB or more under '
            'the body of the piece. A reverb tail and a fade look alike here.',
    'loop': 'Pairs of moments whose surroundings sound alike (harmony and timbre over 6 s either side), a whole '
            'number of estimated bars apart. They are places to try by ear, not finished loop points: the exact '
            'sample, the reverb carried across the seam and any crossfade are decided when the loop is cut.',
    'bands': 'Share of the energy in five ranges, and the spectral centroid. A rough picture of the balance, not a '
             'measure of how tiring a sound is.',
}


def run(args):
    return subprocess.run(args, capture_output=True, text=True, encoding='utf-8', errors='replace')


def probe(path):
    out = run(['ffprobe', '-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', str(path)])
    data = json.loads(out.stdout)
    audio = next(s for s in data['streams'] if s['codec_type'] == 'audio')
    fmt = data['format']
    return {
        'container': fmt.get('format_name'),
        'codec': audio.get('codec_name'),
        'sampleRate': int(audio['sample_rate']),
        'channels': int(audio['channels']),
        'bitsPerSample': int(audio.get('bits_per_raw_sample') or audio.get('bits_per_sample') or 0) or None,
        'bitRate': int(fmt['bit_rate']) if fmt.get('bit_rate') else None,
        'duration': round(float(fmt['duration']), 3),
        'bytes': int(fmt['size']),
        'tags': {k.lower(): v for k, v in (fmt.get('tags') or {}).items()},
    }


def loudness(path):
    out = run(['ffmpeg', '-hide_banner', '-nostats', '-i', str(path), '-af', 'loudnorm=print_format=json', '-f', 'null', '-'])
    found = re.search(r'\{[^{}]*"input_i"[^{}]*\}', out.stderr, re.S)
    if not found:
        return None
    data = json.loads(found.group(0))
    return {'integratedLufs': float(data['input_i']), 'rangeLu': float(data['input_lra']), 'truePeakDbtp': float(data['input_tp'])}


def decode(path, rate, channels):
    out = subprocess.run(['ffmpeg', '-v', 'error', '-i', str(path), '-f', 'f32le', '-ac', str(channels), '-ar', str(rate), '-'],
                         capture_output=True)
    pcm = np.frombuffer(out.stdout, dtype=np.float32)
    return pcm.reshape(-1, channels) if channels > 1 else pcm


def db(x):
    return 20 * math.log10(max(float(x), 1e-9))


def frames_of(x, size, hop):
    count = 1 + (len(x) - size) // hop
    return np.lib.stride_tricks.as_strided(x, shape=(count, size), strides=(x.strides[0] * hop, x.strides[0]), writeable=False)


def levels(stereo, rate):
    """Peak, RMS, silence at both ends and inside, and the shape of the tail."""
    mono = stereo.mean(axis=1)
    peak = float(np.abs(stereo).max())
    rms = float(np.sqrt(np.mean(mono ** 2)))
    win = int(rate * 0.05)
    env = np.sqrt(np.mean(frames_of(mono, win, win) ** 2, axis=1))            # 50 ms steps
    env_db = 20 * np.log10(np.maximum(env, 1e-9))
    loud = np.nonzero(env_db > -50)[0]
    head = float(loud[0] * 0.05) if len(loud) else None
    tail = float((len(env) - 1 - loud[-1]) * 0.05) if len(loud) else None
    gaps, start = [], None
    for i in range(loud[0] if len(loud) else 0, loud[-1] if len(loud) else 0):
        if env_db[i] <= -50 and start is None:
            start = i
        elif env_db[i] > -50 and start is not None:
            if (i - start) * 0.05 >= 0.4:
                gaps.append([round(start * 0.05, 2), round(i * 0.05, 2)])
            start = None
    second = int(1 / 0.05)
    per_second = np.array([db(np.sqrt(np.mean(env[i:i + second] ** 2))) for i in range(0, len(env) - second + 1, second)])
    body = float(np.median(per_second))
    last = per_second[-3:] if len(per_second) >= 3 else per_second
    fade = bool(len(last) == 3 and last[0] > last[1] > last[2] and last[2] < body - 18)
    return {
        'samplePeakDbfs': round(db(peak), 2), 'rmsDbfs': round(db(rms), 2), 'crestDb': round(db(peak) - db(rms), 2),
        'silenceHeadSec': None if head is None else round(head, 2), 'silenceTailSec': None if tail is None else round(tail, 2),
        'silentGaps': gaps,
        'bodyLevelDb': round(body, 1),
        'levelSpreadDb': round(float(np.percentile(per_second, 95) - np.percentile(per_second, 10)), 1),
        'first3sDb': [round(float(v), 1) for v in per_second[:3]], 'last3sDb': [round(float(v), 1) for v in last],
        'endsInFade': fade,
        'levelPerSecondDb': [round(float(v), 1) for v in per_second],
    }


def spectra(mono, rate, size, hop):
    """Magnitude spectra, frame by frame, without holding the whole complex transform in memory."""
    window = np.hanning(size).astype(np.float32)
    frames = frames_of(mono, size, hop)
    for i in range(0, len(frames), 2048):
        yield np.abs(np.fft.rfft(frames[i:i + 2048] * window, axis=1)).astype(np.float32)


def tempo(mono, rate):
    size, hop = 1024, 128                                                     # 172 onset frames a second at 22050 Hz
    fps = rate / hop
    edges = np.unique(np.geomspace(2, size // 2, 41).astype(int))
    prev, flux = None, []
    for mag in spectra(mono, rate, size, hop):
        bands = np.log1p(100 * np.add.reduceat(mag, edges[:-1], axis=1))
        stack = bands if prev is None else np.vstack([prev, bands])
        flux.append(np.maximum(np.diff(stack, axis=0), 0).sum(axis=1))
        prev = bands[-1:]
    onset = np.concatenate(flux)
    onset = onset - np.convolve(onset, np.ones(int(fps)) / int(fps), mode='same')   # take the slow swell out
    onset = np.maximum(onset, 0)

    def estimate(part):
        n = 1 << int(math.ceil(math.log2(2 * len(part))))
        spec = np.fft.rfft(part - part.mean(), n)
        acf = np.fft.irfft(spec * np.conj(spec))[:len(part)]
        acf /= max(acf[0], 1e-9)
        lags = np.arange(int(fps * 60 / 200), int(fps * 60 / 45))
        bpm = 60 * fps / lags
        # a gentle preference for the middle of the range, so that half and double time do not win by chance
        weight = np.exp(-0.5 * (np.log2(bpm / 95) / 0.9) ** 2)
        score = acf[lags] * weight
        picks = []
        for i in np.argsort(score)[::-1]:
            if 0 < i < len(lags) - 1 and score[i] >= score[i - 1] and score[i] >= score[i + 1]:
                a, b, c = acf[lags[i] - 1], acf[lags[i]], acf[lags[i] + 1]
                shift = 0.5 * (a - c) / (a - 2 * b + c) if (a - 2 * b + c) != 0 else 0.0
                value = 60 * fps / (lags[i] + shift)
                if all(abs(value - p['bpm']) > 3 for p in picks):
                    picks.append({'bpm': round(float(value), 1), 'strength': round(float(b), 3)})
            if len(picks) == 3:
                break
        return picks

    whole = estimate(onset)
    step = int(fps * 30)
    by_part = [estimate(onset[i:i + step])[:1] for i in range(0, len(onset) - step + 1, step)]
    return {'candidates': whole, 'per30s': [p[0]['bpm'] if p else None for p in by_part]}


def bands_and_features(mono, rate):
    """Energy by range, the centroid, and the harmony-and-timbre features the loop search compares."""
    size, hop = 4096, 2048                                                    # about 10.8 frames a second
    freqs = np.fft.rfftfreq(size, 1 / rate)
    ranges = {'sub': (20, 60), 'low': (60, 250), 'mid': (250, 2000), 'presence': (2000, 6000), 'air': (6000, rate / 2)}
    energy = dict.fromkeys(ranges, 0.0)
    centroid_sum = weight_sum = 0.0
    valid = (freqs >= 55) & (freqs <= 5000)
    pitch = np.zeros(len(freqs), dtype=int)
    pitch[valid] = np.round(12 * np.log2(freqs[valid] / 440.0)).astype(int) % 12
    timbre_edges = np.unique(np.geomspace(3, size // 2, 13).astype(int))
    feats = []
    for mag in spectra(mono, rate, size, hop):
        power = mag ** 2
        for name, (lo, hi) in ranges.items():
            energy[name] += float(power[:, (freqs >= lo) & (freqs < hi)].sum())
        centroid_sum += float((power * freqs).sum())
        weight_sum += float(power.sum())
        chroma = np.zeros((len(mag), 12), dtype=np.float32)
        for k in range(12):
            chroma[:, k] = mag[:, valid & (pitch == k)].sum(axis=1)
        chroma /= np.maximum(np.linalg.norm(chroma, axis=1, keepdims=True), 1e-9)
        timbre = np.log1p(np.add.reduceat(mag, timbre_edges[:-1], axis=1))
        timbre -= timbre.mean(axis=1, keepdims=True)
        timbre /= np.maximum(np.linalg.norm(timbre, axis=1, keepdims=True), 1e-9)
        feats.append(np.hstack([chroma, 0.6 * timbre]))
    total = sum(energy.values()) or 1.0
    balance = {name: round(100 * value / total, 1) for name, value in energy.items()}
    feats = np.vstack(feats)
    feats /= np.maximum(np.linalg.norm(feats, axis=1, keepdims=True), 1e-9)
    return {'sharePercent': balance, 'centroidHz': round(centroid_sum / max(weight_sum, 1e-9))}, feats, rate / hop


def loops(feats, fps, duration, bpm):
    """Pairs of moments that sound alike over 6 s either side: where a jump back would be least heard."""
    n = len(feats)
    sim = feats @ feats.T
    half = int(6 * fps)
    kernel = np.ones(2 * half + 1) / (2 * half + 1)
    bar = 4 * 60 / bpm if bpm else None
    found = []
    min_lag = int(max(30.0, duration * 0.3) * fps)
    for lag in range(min_lag, n - 2 * half):
        diagonal = np.diagonal(sim, offset=lag)
        if len(diagonal) < 2 * half + 1:
            break
        smooth = np.convolve(diagonal, kernel, mode='valid')                  # mean likeness around each pair
        i = int(np.argmax(smooth))
        start = (i + half) / fps
        length = lag / fps
        bars = length / bar if bar else None
        on_bar = None if bars is None else abs(bars - round(bars))
        score = float(smooth[i]) - (0.0 if on_bar is None else 0.08 * min(on_bar, 0.5) * 2)
        found.append((score, start, start + length, length, bars, float(smooth[i])))
    found.sort(reverse=True)
    picks = []
    for score, start, end, length, bars, likeness in found:
        if all(abs(start - p['startSec']) > 4 or abs(end - p['endSec']) > 4 for p in picks):
            picks.append({'startSec': round(start, 2), 'endSec': round(end, 2), 'lengthSec': round(length, 2),
                          'bars': None if bars is None else round(bars, 2), 'likeness': round(likeness, 3)})
        if len(picks) == 3:
            break
    edge = int(4 * fps)
    ends_alike = float(np.mean(np.sum(feats[:edge] * feats[-edge:], axis=1))) if n > 2 * edge else None
    return {'candidates': picks, 'headTailLikeness': None if ends_alike is None else round(ends_alike, 3)}


def pictures(path, ident):
    wave, spec = OUT / f'{ident}_wave.png', OUT / f'{ident}_spec.png'
    run(['ffmpeg', '-v', 'error', '-y', '-i', str(path), '-filter_complex',
         'aformat=channel_layouts=mono,showwavespic=s=1600x200:colors=0xb9e7ff', '-frames:v', '1', str(wave)])
    run(['ffmpeg', '-v', 'error', '-y', '-i', str(path), '-lavfi',
         'showspectrumpic=s=1600x400:legend=0:scale=log:fscale=log', '-frames:v', '1', str(spec)])
    return wave.name, spec.name


def analyse(path):
    ident = path.stem.split('_')[0]
    info = probe(path)
    stereo = decode(path, info['sampleRate'], 2)
    mono = decode(path, 22050, 1)
    result = {'id': ident, 'file': path.name, 'format': info, 'loudness': loudness(path), 'levels': levels(stereo, info['sampleRate'])}
    result['tempo'] = tempo(mono, 22050)
    best = result['tempo']['candidates'][0]['bpm'] if result['tempo']['candidates'] else None
    result['bands'], feats, fps = bands_and_features(mono, 22050)
    result['loop'] = loops(feats, fps, info['duration'], best)
    result['pictures'] = dict(zip(('wave', 'spectrogram'), pictures(path, ident)))
    result['notes'] = NOTES
    (OUT / f'{ident}.json').write_text(json.dumps(result, ensure_ascii=False, indent=1), encoding='utf-8')
    return result


def main():
    wanted = set(sys.argv[1:])
    files = sorted(p for p in SOURCE.iterdir() if p.suffix.lower() in EXTENSIONS) if SOURCE.exists() else []
    if wanted:
        files = [p for p in files if p.stem.split('_')[0] in wanted]
    if not files:
        print(f'no audio files in {SOURCE}')
        return 1
    OUT.mkdir(exist_ok=True)
    for path in files:
        r = analyse(path)
        f, lo, lv, t = r['format'], r['loudness'] or {}, r['levels'], r['tempo']['candidates']
        print(f"{r['id']:>4}  {f['duration']:7.1f}s  {f['codec']} {f['sampleRate']}Hz {f['channels']}ch  "
              f"{lo.get('integratedLufs', float('nan')):6.1f} LUFS  TP {lo.get('truePeakDbtp', float('nan')):5.1f}  "
              f"LRA {lo.get('rangeLu', float('nan')):4.1f}  ~{t[0]['bpm'] if t else '?'} BPM  "
              f"head {lv['silenceHeadSec']}s tail {lv['silenceTailSec']}s  fade {lv['endsInFade']}")
    # the summary always covers every analysed file, also after a run for a few ids
    rows = []
    for item in sorted(OUT.glob('*.json')):
        r = json.loads(item.read_text(encoding='utf-8'))
        if not isinstance(r, dict) or 'id' not in r:              # the summary itself, and what tools/stems.py wrote
            continue
        rows.append({'id': r['id'], 'file': r['file'], 'duration': r['format']['duration'], 'codec': r['format']['codec'],
                     'sampleRate': r['format']['sampleRate'], 'channels': r['format']['channels'], 'bytes': r['format']['bytes'],
                     'loudness': r['loudness'], 'samplePeakDbfs': r['levels']['samplePeakDbfs'],
                     'silenceHeadSec': r['levels']['silenceHeadSec'], 'silenceTailSec': r['levels']['silenceTailSec'],
                     'endsInFade': r['levels']['endsInFade'], 'levelSpreadDb': r['levels']['levelSpreadDb'],
                     'tempo': r['tempo']['candidates'], 'bands': r['bands'], 'loop': r['loop'], 'pictures': r['pictures']})
    (OUT / 'summary.json').write_text(json.dumps(rows, ensure_ascii=False, indent=1), encoding='utf-8')
    return 0


if __name__ == '__main__':
    sys.exit(main())
