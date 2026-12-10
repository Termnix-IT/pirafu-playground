"""Where can a track of the lobby's music go round without a seam, and do the files the lobby plays do so?

    python tools/loops.py find [A1 C2 ...]     measure the WAV files in bgm/candidates/ and list places to loop
    python tools/loops.py check [A1 C2 ...]    measure the seam of each MP3 of the lobby, as the lobby plays it

A loop is a jump back: when the music reaches a moment E it goes on from an earlier moment S. It is not heard
when the music that leads to E is the music that leads to S (the same bars, a whole number of bars apart), when
the beat goes on in time, and when the waveform has no step. `find` looks for such pairs and measures all three
on the WAV. `check` decodes the MP3 files that prototypes/playground-lobby/scripts/bgm.mjs made from the pairs
written into prototypes/playground-lobby/bgm/tracks.json, and measures the seam they really have.

It needs ffmpeg on the PATH, numpy, and the figures of tools/analyze.py (analysis/<id>.json). Nothing here hears
the music. The figures say that two passages are alike and that nothing jumps at the seam; whether the join is
musical (the phrase that ends, the phrase that begins) is for the ear, and each row names the second to listen at.
"""
import json
import math
import subprocess
import sys
from pathlib import Path

import numpy as np

import analyze

HERE = Path(__file__).resolve().parent.parent
SOURCE = HERE / 'bgm' / 'candidates'
OUT = HERE / 'analysis'
LOBBY = HERE.parent / 'playground-lobby' / 'bgm'
RATE = 48000
# How the lobby's files are cut (scripts/bgm.mjs of the lobby does the cutting; the figures here must agree):
# the file is the piece up to the seam, where it fades over to the music before S within `fade` seconds; that
# fade is over PAD seconds before `end`, and the file goes on as the piece does after S for PAD seconds past it.
PAD = 0.1
# The onset envelope: one value every 128 samples (2.7 ms)
ONSET_SIZE, ONSET_HOP = 1024, 128
ONSET_FPS = RATE / ONSET_HOP
# The pitch spectrum: semitone bands from A1 (55 Hz) up, one frame every 1024 samples (21 ms)
PITCH_SIZE, PITCH_HOP = 8192, 1024
PITCH_FPS = RATE / PITCH_HOP
PITCH_LOW, PITCH_BANDS = 55.0, 84
# Where a join is judged by the starts of sound it adds, only the bands up to this many Hz are counted. The measure
# weighs faint bands as much as loud ones, and above this the music of these tracks is 40 dB and more under its
# level as a whole: there, what MP3 changes from one rendition of a passage to another would count as a start.
HEARD = 8000


def db(x):
    return 20 * math.log10(max(float(x), 1e-9))


def cosine(a, b):
    return float(np.dot(a, b) / max(np.linalg.norm(a) * np.linalg.norm(b), 1e-12))


def onset_time(i):
    return (i * ONSET_HOP + ONSET_SIZE / 2) / RATE


def onset_index(t):
    return int(round((t * RATE - ONSET_SIZE / 2) / ONSET_HOP))


def pitch_index(t):
    return int(round((t * RATE - PITCH_SIZE / 2) / PITCH_HOP))


def onsets(mono, top=None):
    """How much louder each band has become since the frame before, summed over the bands: high where a note starts.
    Also the same for the lowest bands alone (kick and bass). With `top`, only the bands below that many Hz count."""
    edges = np.unique(np.geomspace(2, ONSET_SIZE // 2, 41).astype(int))
    if top:
        edges = edges[edges * RATE / ONSET_SIZE <= top]
    low_bands = int(np.sum(edges[:-1] * RATE / ONSET_SIZE < 200))
    prev, flux, low = None, [], []
    for mag in analyze.spectra(mono, RATE, ONSET_SIZE, ONSET_HOP):
        bands = np.log1p(100 * np.add.reduceat(mag, edges[:-1], axis=1))
        stack = np.vstack([bands[:1], bands]) if prev is None else np.vstack([prev, bands])
        rise = np.maximum(np.diff(stack, axis=0), 0)
        flux.append(rise.sum(axis=1))
        low.append(rise[:, :low_bands].sum(axis=1))
        prev = bands[-1:]
    return np.concatenate(flux), np.concatenate(low)


def pitches(mono):
    """The level of each semitone from 55 Hz up, frame by frame: which notes are sounding."""
    freqs = np.fft.rfftfreq(PITCH_SIZE, 1 / RATE)
    band = np.full(len(freqs), -1)
    valid = freqs >= PITCH_LOW * 2 ** (-0.5 / 12)
    band[valid] = np.round(12 * np.log2(freqs[valid] / PITCH_LOW)).astype(int)
    band[band >= PITCH_BANDS] = -1
    out = []
    for mag in analyze.spectra(mono, RATE, PITCH_SIZE, PITCH_HOP):
        frame = np.zeros((len(mag), PITCH_BANDS), dtype=np.float32)
        for k in range(PITCH_BANDS):
            cols = band == k
            if cols.any():
                frame[:, k] = np.sqrt((mag[:, cols] ** 2).sum(axis=1))
        out.append(frame)
    return np.vstack(out)


def track_beats(env, bpm):
    """Beat times by dynamic programming (Ellis 2007): the path of onsets that keeps closest to the tempo."""
    period = 60 * ONSET_FPS / bpm
    second = int(ONSET_FPS)
    local = np.maximum(env - np.convolve(env, np.ones(second) / second, mode='same'), 0)
    sigma = period / 32
    reach = int(3 * sigma) + 1
    kernel = np.exp(-0.5 * (np.arange(-reach, reach + 1) / sigma) ** 2)
    local = np.convolve(local, kernel / kernel.sum(), mode='same')
    local /= max(local.std(), 1e-9)
    n = len(local)
    lo, hi = int(round(period / 2)), int(round(period * 2))
    window = np.arange(-hi, -lo + 1)
    cost = -100 * np.log(-window / period) ** 2
    score, back = local.copy(), np.full(n, -1)
    for i in range(hi, n):
        cand = score[i + window] + cost
        j = int(np.argmax(cand))
        score[i] = local[i] + cand[j]
        back[i] = i + window[j]
    i = n - int(period) + int(np.argmax(score[n - int(period):]))
    path = []
    while i >= 0:
        path.append(i)
        i = back[i]
    return np.array([onset_time(i) for i in reversed(path)])


def bar_phase(beats, chroma_at, low):
    """Which of every four beats is the first of the bar: where the harmony changes most and the low notes land."""
    change, weight = np.zeros(len(beats)), np.zeros(len(beats))
    for i in range(2, len(beats) - 2):
        change[i] = 1 - cosine(chroma_at(beats[i - 2], beats[i]), chroma_at(beats[i], beats[i + 2]))
        j = onset_index(beats[i])
        weight[i] = low[max(j - 12, 0):j + 13].max()
    change /= max(change.mean(), 1e-9)
    weight /= max(weight.mean(), 1e-9)
    scores = [float(change[p::4].mean() + weight[p::4].mean()) / 2 for p in range(4)]
    order = np.argsort(scores)[::-1]
    return int(order[0]), [round(s, 2) for s in scores]


def body_end(stereo):
    """The second after which the piece only dies away: the last one that is within 9 dB of the piece's own level."""
    second = stereo[:len(stereo) - len(stereo) % RATE].reshape(-1, RATE, 2)
    level = 10 * np.log10(np.maximum(np.mean(second.astype(np.float64) ** 2, axis=(1, 2)), 1e-12))
    return int(np.nonzero(level > np.median(level) - 9)[0][-1]) + 1


def refine(env, t_s, t_e, bar):
    """The distance between two moments, corrected by the shift (within 40 ms) at which the onsets of the two bars
    before them and of the beat after them agree best."""
    reach = int(0.04 * ONSET_FPS)
    a0, a1 = onset_index(t_e - 2 * bar), onset_index(t_e + bar / 4)
    b0 = onset_index(t_s - 2 * bar)
    a = env[a0:a1] - env[a0:a1].mean()
    scores = np.empty(2 * reach + 1)
    for k in range(-reach, reach + 1):
        b = env[b0 + k:b0 + k + len(a)]
        b = b - b.mean()
        scores[k + reach] = np.dot(a, b) / max(np.linalg.norm(a) * np.linalg.norm(b), 1e-12)
    k = int(np.argmax(scores))
    shift = 0.0
    if 0 < k < 2 * reach:
        y0, y1, y2 = scores[k - 1], scores[k], scores[k + 1]
        shift = 0.5 * (y0 - y2) / (y0 - 2 * y1 + y2) if (y0 - 2 * y1 + y2) != 0 else 0.0
    return (t_e - t_s) - (k - reach + shift) / ONSET_FPS, float(scores[k])


def crossfade(a, b, rho):
    """a fades out into b. The gains keep the loudness even for two signals that agree as much as `rho` says."""
    u = 0.5 - 0.5 * np.cos(np.pi * (np.arange(len(a)) + 0.5) / len(a))
    norm = np.sqrt((1 - u) ** 2 + u ** 2 + 2 * rho * u * (1 - u))
    shape = (-1, 1) if a.ndim == 2 else (-1,)
    return a * ((1 - u) / norm).reshape(shape) + b * (u / norm).reshape(shape)


def join_figures(mono, typical, end, length, fade):
    """What is heard where the music that leads to `end` (seconds) fades over, within `fade` seconds, to the music
    that leads to `end - length`, and goes on from there."""
    e1 = int(round(end * RATE))
    e0 = e1 - int(round(fade * RATE))
    lag = int(round(length * RATE))
    s0, s1 = e0 - lag, e1 - lag
    a, b = mono[e0:e1], mono[s0:s1]
    rho = float(np.clip(np.corrcoef(a, b)[0, 1], 0, 1))
    joined = crossfade(a, b, rho)
    # the level through the join, against the level the two passages have there
    level = db(np.sqrt(np.mean(joined ** 2))) - db(np.sqrt((np.mean(a ** 2) + np.mean(b ** 2)) / 2))
    # a second each side of the join as it would sound, and as the piece really goes there on each side:
    # the most by which the join stands out over both, in units of an ordinary beat of the piece
    # (the bands up to HEARD Hz: see `check`, which measures the same on the finished file)
    reach = RATE
    env = onsets(np.concatenate([mono[e0 - reach:e0], joined, mono[s1:s1 + reach]]), HEARD)[0]
    env_s = onsets(mono[s0 - reach:s1 + reach], HEARD)[0]
    env_e = onsets(mono[e0 - reach:e1 + reach], HEARD)[0]
    f0 = (reach - int(0.05 * RATE)) // ONSET_HOP
    f1 = (reach + (e1 - e0) + int(0.02 * RATE)) // ONSET_HOP
    excess = float(np.max(env[f0:f1] - np.maximum(env_s[f0:f1], env_e[f0:f1])))
    return {'rho': round(rho, 2), 'levelDb': round(level, 2), 'excess': round(excess / typical, 2)}


def quiet_spot(env, t, length, beat, fade):
    """Where to end the join: the stretch of `fade` seconds within the half beat before t in which the fewest
    notes start, on both sides taken together."""
    width = int(round(fade * ONSET_FPS))
    lag = length * ONSET_FPS
    best, best_end = None, None
    for i in range(onset_index(t - beat / 2), onset_index(t - 0.012) + 1):
        j = int(round(i - lag))
        cost = float(env[i - width:i + 3].sum() + env[j - width:j + 3].sum())
        if best is None or cost < best:
            best, best_end = cost, onset_time(i)
    return best_end


def tempo_asked(ident):
    record = json.loads((HERE / 'bgm' / 'generation.json').read_text(encoding='utf-8'))
    track = next(t for t in record['tracks'] if t['id'] == ident)
    return next(d for d in record['directions'] if d['key'] == track['direction']).get('targetBpm')


# What a pair of moments (S, E), each the first beat of a bar, must show before the jump from E back to S is taken
# for a loop. Each figure compares the E side with the S side.
RULES = {
    'tail': 0.85,        # the notes still sounding in the 0.4 s before the join are the same ones (1 = identical) ...
    'quietDb': -12,      # ... or both sides are this far under the level of the piece there
    'harmony': 0.9,      # the harmony of the two bars before, and of the two bars after, is the same
    'melody': 0.85,      # the notes of the bar before, or of the bar after, are the same
    'loudnessDb': 1.5,   # the bar before E is as loud as the bar before S
    'tempoPercent': 1.2,   # and as fast
    'bars': 16,          # nothing shorter is taken
    'phraseBars': 4,     # the loop is a whole number of phrases: in every track, bars 4 or 8 apart are more alike
                         # than bars at other distances (`barsAlikeByLag` in the figures of a track)
    # and of the join itself, once it is placed (the best of FADES):
    'excess': 0.25,      # no start of a sound that neither side has there, counted in ordinary beats of the piece
    'levelDb': 1.0,      # the level through the join stays this close to the level of the two sides
}
FADES = (0.04, 0.08, 0.16)
# Of the pairs that pass, the one that is most alike is taken among those at least this long, against the longest
NEAR_LONGEST = 0.8


def passes(p):
    return ((p['tail'] >= RULES['tail'] or max(p['quietDb']) <= RULES['quietDb'])
            and min(p['before'], p['after']) >= RULES['harmony'] and max(p['bar'], p['barAfter']) >= RULES['melody']
            and abs(p['loudnessDb']) <= RULES['loudnessDb'] and abs(p['tempoPercent']) <= RULES['tempoPercent']
            and p['bars'] >= RULES['bars'] and p['bars'] % RULES['phraseBars'] == 0)


def find(ident, path):
    measured = json.loads((OUT / f'{ident}.json').read_text(encoding='utf-8'))
    asked = tempo_asked(ident)
    cands = [c['bpm'] for c in measured['tempo']['candidates']]
    bpm = next((c for c in cands if asked and abs(c - asked) / asked < 0.04), cands[0])
    stereo = analyze.decode(path, RATE, 2)
    mono = stereo.mean(axis=1)
    env, low = onsets(mono)
    pitch = pitches(mono)
    beats = track_beats(env, bpm)
    beat = float(np.median(np.diff(beats)))
    bar = 4 * beat
    heard = onsets(mono, HEARD)[0]
    typical = float(np.median([heard[max(onset_index(b) - 8, 0):onset_index(b) + 9].max() for b in beats]))
    end_limit = body_end(stereo)
    body = db(np.sqrt(np.mean(mono[int(10 * RATE):int((end_limit - 10) * RATE)] ** 2)))

    def notes_at(t0, t1):
        rows = pitch[max(pitch_index(t0), 0):max(pitch_index(t1), pitch_index(t0) + 1)]
        return rows.mean(axis=0)

    def chroma_at(t0, t1):
        return notes_at(t0, t1).reshape(-1, 12).sum(axis=0)

    def level_at(t0, t1):
        return db(np.sqrt(np.mean(mono[int(t0 * RATE):int(t1 * RATE)] ** 2)))

    phase, phase_scores = bar_phase(beats, chroma_at, low)
    # every first beat of a bar, with what leads to it and what follows it
    downs = [j for j in range(len(beats)) if j % 4 == phase and beats[j] - 2 * bar > 0.5 and beats[j] + 2 * bar < len(mono) / RATE]
    unit = lambda v: v / max(np.linalg.norm(v), 1e-12)
    about = {j: {'t': float(beats[j]),
                 'tail': unit(notes_at(beats[j] - 0.4, beats[j] - 0.1)),          # the notes still sounding just before it
                 'quiet': level_at(beats[j] - 0.4, beats[j] - 0.02) - body,       # and how loud they are, against the piece
                 'bar': unit(notes_at(beats[j] - bar, beats[j] - 0.1)),           # the notes of the bar before it
                 'barAfter': unit(notes_at(beats[j] + 0.1, beats[j] + bar)),      # and of the bar after it
                 'before': unit(chroma_at(beats[j] - 2 * bar, beats[j])),         # the harmony of the two bars before it
                 'after': unit(chroma_at(beats[j], beats[j] + 2 * bar)),          # and of the two bars after it
                 'level': level_at(beats[j] - bar, beats[j]),
                 'tempo': 60 / float(np.median(np.diff(beats[max(j - 8, 0):j + 1])))} for j in downs}
    # how alike two bars are that lie so many bars apart, on average over the piece: where the phrases repeat
    whole_bars = [unit(notes_at(beats[j], beats[j + 4])) for j in downs if beats[j] > 2 and j + 4 < len(beats) and beats[j + 4] < end_limit]
    alike_by_lag = {lag: round(float(np.mean([whole_bars[i] @ whole_bars[i + lag] for i in range(len(whole_bars) - lag)])), 2) for lag in range(1, 17)}
    pairs = []
    for js in downs:
        for je in downs:
            s, e = about[js], about[je]
            if je <= js or s['t'] < 2 or e['t'] > end_limit - bar:
                continue
            pairs.append({'s': round(s['t'], 3), 'e': round(e['t'], 3), 'bars': (je - js) // 4,
                          'tail': round(float(s['tail'] @ e['tail']), 3), 'quietDb': [round(s['quiet'], 1), round(e['quiet'], 1)],
                          'bar': round(float(s['bar'] @ e['bar']), 3), 'barAfter': round(float(s['barAfter'] @ e['barAfter']), 3),
                          'before': round(float(s['before'] @ e['before']), 3), 'after': round(float(s['after'] @ e['after']), 3),
                          'loudnessDb': round(e['level'] - s['level'], 2), 'tempoPercent': round(100 * (e['tempo'] / s['tempo'] - 1), 2)})
    def on_grid(t):
        """A beat's time with the wobble of the single beat taken out: read from a line through the 8 beats before it."""
        j = int(np.argmin(np.abs(beats - t)))
        k = np.arange(max(j - 8, 0), j + 1)
        slope, offset = np.polyfit(k, beats[k], 1)
        return float(slope * j + offset)

    good = [p for p in pairs if passes(p)]
    for p in good:
        grid = on_grid(p['e']) - on_grid(p['s'])
        fine, agree = refine(env, p['e'] - grid, p['e'], bar)
        # the onsets say where exactly the two passages agree only when they agree clearly; else the beats decide
        length = fine if agree >= 0.4 else grid
        joins = []
        for fade in FADES:
            end = quiet_spot(env, p['e'], length, beat, fade)
            joins.append({'fade': fade, 'end': end, **join_figures(mono, typical, end, length, fade)})
        join = min(joins, key=lambda j: (j['excess'], abs(j['levelDb'])))
        p.update({'lengthSec': round(length, 5), 'gridSec': round(grid, 5), 'onsetShiftMs': round(1000 * (grid - fine), 1), 'onsetsAgree': round(agree, 2),
                  'joinEndsBeforeBarMs': round(1000 * (p['e'] - join['end']), 1), 'rho': join['rho'], 'levelDb': join['levelDb'], 'excess': join['excess'],
                  'alike': round(min(p['tail'], max(p['bar'], p['barAfter']), p['before'], p['after']), 3),
                  # as bgm/tracks.json of the lobby takes it
                  'loop': {'start': round(join['end'] + PAD - length, 4), 'end': round(join['end'] + PAD, 4), 'fade': join['fade']}})
    good = [p for p in good if p['excess'] <= RULES['excess'] and abs(p['levelDb']) <= RULES['levelDb']]
    good.sort(key=lambda p: (-p['bars'], -p['alike']))
    near = [p for p in good if p['bars'] >= NEAR_LONGEST * good[0]['bars']] if good else []
    chosen = max(near, key=lambda p: p['alike']) if near else None
    tails = np.array([p['tail'] for p in pairs])
    result = {'id': ident, 'bpm': round(60 / beat, 2), 'barSec': round(bar, 4), 'barPhase': phase, 'barPhaseScores': phase_scores,
              'tempoBy30s': [round(60 / float(np.median(np.diff(beats[(beats >= s) & (beats < s + 30)]))), 1) for s in range(0, int(beats[-1]) - 29, 30)],
              'bodyEndSec': end_limit, 'bodyLevelDbfs': round(body, 1), 'typicalOnset': round(typical, 2), 'rules': RULES,
              'pairsCompared': len(pairs), 'tailAlike': {'median': round(float(np.median(tails)), 2), 'top1Percent': round(float(np.percentile(tails, 99)), 2)},
              'barsAlikeByLag': alike_by_lag, 'passing': len(good), 'chosen': chosen, 'others': [p for p in good if p is not chosen][:12]}
    (OUT / f'loops_{ident}.json').write_text(json.dumps(result, ensure_ascii=False, indent=1), encoding='utf-8')
    print(f"{ident}  {result['bpm']} BPM (by 30 s: {result['tempoBy30s']})  bar {bar:.3f}s, phase {phase} {phase_scores}  body ends {end_limit}s  "
          f"{len(pairs)} pairs, tail alike: median {result['tailAlike']['median']}, top 1% {result['tailAlike']['top1Percent']}  passing: {len(good)}")
    print('    bars alike by the bars between them: ' + ' '.join(f'{lag}:{v:.2f}' for lag, v in alike_by_lag.items()))
    for p in ([chosen] if chosen else []) + result['others'][:5]:
        print(f" {'>>' if p is chosen else '  '} {p['bars']:3d} bars  {p['s']:7.2f} -> {p['e']:7.2f}  alike {p['alike']:.3f}: tail {p['tail']:.3f} (quiet {p['quietDb'][0]:+.0f}/{p['quietDb'][1]:+.0f} dB)  bar {p['bar']:.3f}/{p['barAfter']:.3f}"
              f"  harmony {p['before']:.3f}/{p['after']:.3f}  loud {p['loudnessDb']:+5.2f} dB  tempo {p['tempoPercent']:+5.2f}%"
              f"  onsets {p['onsetShiftMs']:+5.1f} ms (agree {p['onsetsAgree']:.2f})  join {p['loop']['fade']}s, ends {p['joinEndsBeforeBarMs']:.0f} ms before the bar:"
              f" excess {p['excess']:+.2f} level {p['levelDb']:+.2f} dB rho {p['rho']:.2f}   loop {p['loop']['start']} - {p['loop']['end']}")
    if not chosen:
        print('    no pair passes: this track is left to play to its end and begin again')
    return result


# How many samples a browser may be off when it decodes an MP3: none where the silence an encoder puts in front
# is taken away, 1105 (LAME's 576 and the decoder's 529) where it is kept, a frame more (1152) to be safe.
OFFSETS = (-2257, -1105, 0, 1105, 2257)


def check(ident, path, lobby_id, loop):
    """The seam of the lobby's MP3 as the lobby plays it: up to `end`, then on from `start`."""
    wav = analyze.decode(path, RATE, 2)
    made = analyze.decode(LOBBY / f'{lobby_id}.mp3', RATE, 2)
    S, E = int(round(loop['start'] * RATE)), int(round(loop['end'] * RATE))
    P, F, L = int(round(PAD * RATE)), int(round(loop['fade'] * RATE)), E - S
    # the MP3 against the WAV it was made from, over ten seconds of the part that was not touched:
    # how late it is (in samples) and how much quieter
    a0 = min(30 * RATE, (E - P - F) // 2)
    w, m = wav[a0:a0 + 10 * RATE].mean(axis=1), made.mean(axis=1)
    reach = 3000
    size = 1 << int(np.ceil(np.log2(2 * len(w) + 2 * reach)))
    corr = np.fft.irfft(np.fft.rfft(m[a0 - reach:a0 + len(w) + reach], size) * np.conj(np.fft.rfft(w, size)), size)[:2 * reach + 1]
    late = int(np.argmax(corr)) - reach
    gain = float(np.dot(w, m[a0 + late:a0 + late + len(w)]) / np.dot(w, w))
    # 1. the two sides of the seam are one sound: the copy around `end` against the music around `start`
    k = np.arange(-(P - 480), P - 480)
    apart = made[E + k] - made[S + k]
    music = np.sqrt(np.mean(made[S + k].astype(np.float64) ** 2))
    seam = db(np.sqrt(np.mean(apart.astype(np.float64) ** 2)) / music)
    # 2. the step from the last sample before the jump to the first after it, against the steps from one sample to
    #    the next that the music makes there anyway (their 99th percentile), for every offset a browser may add
    steps = {}
    for d in OFFSETS:
        step = float(np.abs(made[S + d] - made[E + d - 1]).max())
        usual = np.abs(np.diff(made[S + d - 2400:S + d + 2400], axis=0)).max(axis=1)
        steps[str(d)] = {'stepDbfs': round(db(step), 1), 'ofUsual99': round(step / float(np.percentile(usual, 99)), 2),
                         'percentile': round(float(np.mean(usual <= step)) * 100)}
    # 3. what is heard from a second before the join to a second after the jump, against what the piece does at
    #    the same places on the side of E and on the side of S. The piece is taken as an MP3 made the way the
    #    lobby's file is made, so that what MP3 does to the sound is on both sides of the comparison. The most by
    #    which a start of sound in what is heard stands out over both sides, in ordinary beats of the piece; and
    #    the same figure three seconds earlier, where nothing is joined (it shows what the comparison itself adds).
    #    Only the bands up to HEARD Hz are counted, as in `find`.
    whole_file = OUT / '_whole.mp3'
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', str(path), '-af', f'volume={db(gain):.2f}dB', '-c:a', 'libmp3lame', '-q:a', '4', str(whole_file)], check=True)
    piece = analyze.decode(whole_file, RATE, 2)
    whole_file.unlink()
    h0, h1 = E - P - F - RATE, E + RATE
    heard = np.concatenate([made[h0:E], made[S:S + RATE]]).mean(axis=1)
    side_e, side_s = piece[h0:h1].mean(axis=1), piece[h0 - L:h1 - L].mean(axis=1)
    env = onsets(heard, HEARD)[0]
    env_e, env_s = onsets(side_e, HEARD)[0], onsets(side_s, HEARD)[0]
    whole = onsets(made.mean(axis=1), HEARD)[0]
    found = json.loads((OUT / f'loops_{ident}.json').read_text(encoding='utf-8'))
    beats = track_beats(whole, found['bpm'])
    typical = float(np.median([whole[max(onset_index(b) - 8, 0):onset_index(b) + 9].max() for b in beats]))
    f0, f1 = (RATE - int(0.05 * RATE)) // ONSET_HOP, (RATE + F + P + int(0.05 * RATE)) // ONSET_HOP
    over = env[f0:f1] - np.maximum(env_e[f0:f1], env_s[f0:f1])
    excess = float(np.max(over)) / typical
    excess_at = (h0 + (f0 + int(np.argmax(over))) * ONSET_HOP + ONSET_SIZE / 2) / RATE - (E - P - F) / RATE     # seconds after the join begins
    c0 = h0 - 3 * RATE
    plain = float(np.max((onsets(made[c0:c0 + h1 - h0].mean(axis=1), HEARD)[0] - onsets(piece[c0:c0 + h1 - h0].mean(axis=1), HEARD)[0])[f0:f1])) / typical
    # the level through the join, against the level the two sides have there; and 10 ms by 10 ms from 0.1 s before
    # the join to 0.1 s after the jump, against the side of S (what the piece does on its way to `start`)
    join = slice(RATE, RATE + F)
    power = lambda x: float(np.mean(x.astype(np.float64) ** 2))
    level = db(math.sqrt(power(heard[join]))) - db(math.sqrt((power(side_e[join]) + power(side_s[join])) / 2))
    win = RATE // 100
    spans = range(RATE + F, RATE + F + P + RATE // 10 - win + 1, win)
    after = max(abs(db(math.sqrt(power(heard[i:i + win]))) - db(math.sqrt(power(side_s[i:i + win])))) for i in spans)
    chosen = found.get('chosen') or {}
    same = bool(chosen) and abs(chosen['loop']['start'] - loop['start']) < 1e-3 and abs(chosen['loop']['end'] - loop['end']) < 1e-3
    result = {'id': ident, 'track': lobby_id, 'loop': loop, 'lengthSec': round(L / RATE, 4),
              'bars': round(L / RATE / found['barSec'], 2), 'found': chosen if same else None,
              'mp3LateSamples': late, 'mp3GainDb': round(db(gain), 2),
              'seamDb': round(seam, 1), 'seamPeakDbfs': round(db(float(np.abs(apart).max())), 1), 'steps': steps,
              'joinLevelDb': round(level, 2), 'afterJoinLevelDb': round(after, 2), 'excess': round(excess, 2), 'excessAtSec': round(excess_at, 3), 'excessWhereNothingIsJoined': round(plain, 2),
              'listenAtSec': round((E - P - F / 2) / RATE, 1)}
    worst = max(steps.values(), key=lambda v: v['ofUsual99'])
    # the file holds what `find` asks of a join, and the jump makes no step larger than the music makes anyway
    result['passes'] = bool(excess <= RULES['excess'] and abs(level) <= RULES['levelDb'] and worst['ofUsual99'] <= 1 and seam <= -20)
    print(f"{ident} {lobby_id:24s} {loop['start']:8.3f} - {loop['end']:8.3f} s  {result['bars']:6.2f} bars  MP3 late {late} samples, {result['mp3GainDb']:+.2f} dB"
          f"  seam {seam:6.1f} dB under the music (peak {result['seamPeakDbfs']} dBFS)  largest step {worst['ofUsual99']:.2f} of the usual 99%"
          f"  join level {level:+.2f} dB, after it {after:.2f} dB  excess {excess:+.2f} at {excess_at:+.3f} s (unjoined {plain:+.2f})  listen at {result['listenAtSec']} s{'' if same else '   (not the pair find chose)'}{'' if result['passes'] else '   FAILS'}")
    return result


def main():
    if len(sys.argv) < 2 or sys.argv[1] not in ('find', 'check'):
        print(__doc__)
        return 1
    wanted = set(sys.argv[2:])
    files = sorted(p for p in SOURCE.glob('*.wav') if p.stem[0] in 'ABCDE' and (not wanted or p.stem.split('_')[0] in wanted))
    if not files:
        print(f'no WAV files in {SOURCE}')
        return 1
    OUT.mkdir(exist_ok=True)
    if sys.argv[1] == 'find':
        for path in files:
            find(path.stem.split('_')[0], path)
        return 0
    loops = json.loads((LOBBY / 'tracks.json').read_text(encoding='utf-8')).get('loops', {})
    rows = []
    for path in files:
        ident, slug = path.stem.split('_', 1)
        lobby_id = f'{slug}-{ident[1:]}'                          # "A1_ocean-atelier.wav" is the lobby's "ocean-atelier-1"
        if lobby_id in loops:
            rows.append(check(ident, path, lobby_id, loops[lobby_id]))
        else:
            print(f'{ident} {lobby_id:24s} no loop: plays to its end and begins again')
    if not wanted:
        (OUT / 'loops_check.json').write_text(json.dumps(rows, ensure_ascii=False, indent=1), encoding='utf-8')
    return 0 if all(row['passes'] for row in rows) else 1


if __name__ == '__main__':
    sys.exit(main())
