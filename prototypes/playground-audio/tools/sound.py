"""Makes the candidate sounds of the lobby: the sounds of its controls, of the way in, of the air around it, and
of the steps of its resident.

    python tools/sound.py            everything
    python tools/sound.py ui boot    only those kinds (ui, boot, ambient, step)

Everything is computed here from sines and noise (numpy alone), so a sound can be made again, changed and
compared, and nothing is owed to anybody. The files go to sound/candidates/ (kept out of Git) with a list of
what was made (manifest.json), which the comparison page (sound.html) reads.

The sounds are written in B flat major, the key of the lobby's first track, on the notes B flat, C, D, F and G
only (its pentatonic scale). The lobby can then play them a little higher or lower to suit the track that is on.
Every sound of the controls is the same few gestures played by another voice, so that a set is heard as one set:
one note for a choice, two rising for something that opens or goes on, two falling for what closes or goes off,
three rising for a decision.
"""
import json
import pathlib
import sys
import wave

import numpy as np

SR = 48000
BB4 = 466.1638          # B flat above middle C
OUT = pathlib.Path(__file__).resolve().parent.parent / 'sound' / 'candidates'
rng = np.random.default_rng(2411)


def hz(semi):
    """The pitch `semi` semitones above B flat 4."""
    return BB4 * 2 ** (semi / 12)


def tt(seconds):
    return np.arange(int(round(seconds * SR))) / SR


def edge(x, attack=0.003, release=0.008):
    """Brings both ends to silence, so that nothing clicks."""
    y = x.copy()
    a, r = min(len(y), int(attack * SR)), min(len(y), int(release * SR))
    if a:
        y[:a] *= 0.5 - 0.5 * np.cos(np.pi * np.arange(a) / a)
    if r:
        y[-r:] *= 0.5 + 0.5 * np.cos(np.pi * np.arange(r) / r)
    return y


def shape(x, gain):
    """Multiplies the spectrum by gain(frequency): a filter without delay."""
    f = np.fft.rfftfreq(len(x), 1 / SR)
    return np.fft.irfft(np.fft.rfft(x) * gain(f), len(x))


def lp(x, cut, order=2):
    return shape(x, lambda f: 1 / np.sqrt(1 + (f / cut) ** (2 * order)))


def hp(x, cut, order=2):
    return shape(x, lambda f: 1 / np.sqrt(1 + (cut / np.maximum(f, 1e-6)) ** (2 * order)))


def band(x, low, high, order=2):
    return hp(lp(x, high, order), low, order)


def noise(seconds):
    return rng.standard_normal(int(round(seconds * SR)))


# ---------------------------------------------------------------- voices
def crystal(semi, d, bright=1.0):
    """Glass: a struck bar. The brightness is all in the first moments and the rest is nearly a pure tone."""
    f, x = hz(semi), tt(d)
    index = bright * (1.6 * np.exp(-x / 0.035) + 0.22 * np.exp(-x / 0.25))
    body = np.sin(2 * np.pi * f * x + index * np.sin(2 * np.pi * f * 3.52 * x)) * np.exp(-x / (d * 0.26))
    shimmer = 0.16 * np.sin(2 * np.pi * f * 2.76 * x) * np.exp(-x / (d * 0.11)) + 0.06 * np.sin(2 * np.pi * f * 5.4 * x) * np.exp(-x / (d * 0.05))
    return edge(lp(body + bright * shimmer, 9000), 0.002, 0.02)


def pop(semi, d, glide=5.0):
    """A round, soft blip whose pitch drops into place, like a bubble."""
    f, x = hz(semi), tt(d)
    phase = 2 * np.pi * np.cumsum(f * 2 ** (glide * np.exp(-x / 0.014) / 12)) / SR
    body = np.sin(phase) + 0.20 * np.sin(2 * phase) * np.exp(-x / 0.05) + 0.07 * np.sin(3 * phase) * np.exp(-x / 0.025)
    click = lp(rng.standard_normal(len(x)), 2500) * np.exp(-x / 0.0025) * 0.25
    return edge(body * np.exp(-x / (d * 0.30)) + click, 0.004, 0.012)


def retro(semi, d, duty=0.25, cut=3200):
    """A warm pulse wave, as an old machine would make it, with its edge taken off."""
    f, x = hz(semi), tt(d)
    phase = 2 * np.pi * np.cumsum(f * (1 + 0.0035 * np.sin(2 * np.pi * 5.5 * x))) / SR
    y, k = np.zeros_like(x), 1
    while k * f < 7000:
        y += (2 / (k * np.pi)) * np.sin(np.pi * k * duty) * np.cos(k * phase) / (1 + (k * f / cut) ** 2)
        k += 1
    held = d * 0.45
    env = np.minimum(1, x / 0.003) * np.where(x < held, 1.0, np.exp(-(x - held) / (d * 0.16)))
    return edge(np.tanh(1.6 * y * env) / 1.2, 0.002, 0.008)


def keys(semi, d):
    """A soft electric piano, for the notes of a tune."""
    f, x = hz(semi), tt(d)
    index = 1.1 * np.exp(-x / 0.12) + 0.15
    body = np.sin(2 * np.pi * f * x + index * np.sin(2 * np.pi * f * x)) * np.exp(-x / (d * 0.33))
    ratio = max(2, min(14, int(6000 / f)))
    tine = 0.10 * np.sin(2 * np.pi * f * ratio * x) * np.exp(-x / 0.03)
    return edge(lp(body + tine, 7000), 0.004, 0.03)


def tone(freq, d, attack=0.01, decay=None):
    x = tt(d)
    env = np.minimum(1, x / attack) * (np.exp(-x / decay) if decay else 1)
    return edge(np.sin(2 * np.pi * freq * x) * env, 0.002, 0.03)


def thump(d=0.16, top=180.0, bottom=110.0):
    """A soft low knock: a switch being thrown."""
    x = tt(d)
    phase = 2 * np.pi * np.cumsum(bottom + (top - bottom) * np.exp(-x / 0.03)) / SR
    return edge(np.sin(phase) * np.exp(-x / (d * 0.3)), 0.003, 0.02)


def moving(d, f0, f1, octaves=0.9, curve=1.0):
    """Noise through a band that travels from f0 to f1: air moving."""
    n, size, hop = int(round(d * SR)), 2048, 512
    x, out, win = rng.standard_normal(n + size), np.zeros(n + size), np.hanning(size)
    logf = np.log2(np.maximum(np.fft.rfftfreq(size, 1 / SR), 20))
    for s in range(0, n, hop):
        centre = np.log2(f0) + (np.log2(f1) - np.log2(f0)) * (s / n) ** curve
        out[s:s + size] += np.fft.irfft(np.fft.rfft(x[s:s + size] * win) * np.exp(-0.5 * ((logf - centre) / (octaves / 2)) ** 2)) * win
    y = out[:n]
    return y / np.sqrt(np.mean(y ** 2))


def swell(x, rise=0.5):
    """Lets a sound come up and go down smoothly; `rise` is where its top is (0 to 1)."""
    p = np.arange(len(x)) / len(x)
    return x * np.where(p < rise, np.sin(0.5 * np.pi * p / rise) ** 2, np.cos(0.5 * np.pi * (p - rise) / (1 - rise)) ** 2)


# ---------------------------------------------------------------- putting sounds together
def seq(parts, tail=0.0):
    """parts: (seconds, sound) or (seconds, sound, dB)."""
    n = max(int(round(p[0] * SR)) + len(p[1]) for p in parts) + int(tail * SR)
    y = np.zeros(n)
    for p in parts:
        i = int(round(p[0] * SR))
        y[i:i + len(p[1])] += p[1] * 10 ** ((p[2] if len(p) > 2 else 0) / 20)
    return y


def room(x, rt=0.5, wet=-16.0, pre=0.012, low=350, high=6000, seed=0):
    """Two channels: the sound itself in the middle, and a short, soft room around it."""
    r = np.random.default_rng(1000 + seed)
    n = int(rt * 1.3 * SR)
    out = []
    for _ in range(2):
        ir = band(r.standard_normal(n) * np.exp(-np.arange(n) / SR * 6.91 / rt), low, high)
        ir = np.concatenate([np.zeros(int(pre * SR)), ir])
        ir /= np.sqrt(np.sum(ir ** 2))
        m = len(x) + len(ir) - 1
        size = 1 << (m - 1).bit_length()
        tail = np.fft.irfft(np.fft.rfft(x, size) * np.fft.rfft(ir, size), size)[:m]
        dry = np.zeros(m)
        dry[:len(x)] = x
        out.append(dry + tail * 10 ** (wet / 20))
    return np.stack(out, axis=1)


def echo(x, delay=0.105, level=-15.0, cut=2200):
    """One quiet, duller repeat."""
    return seq([(0, x), (delay, lp(x, cut), level)])


def stereo(x):
    return x if x.ndim == 2 else np.stack([x, x], axis=1)


def trim(y, floor=-66.0):
    """Cuts the silence off the end, and closes what is left smoothly."""
    loud = np.nonzero(np.max(np.abs(y), axis=1) > 10 ** (floor / 20) * np.max(np.abs(y)))[0]
    y = y[:min(len(y), loud[-1] + int(0.01 * SR))].copy()
    r = min(len(y), int(0.012 * SR))
    y[-r:] *= (0.5 + 0.5 * np.cos(np.pi * np.arange(r) / r))[:, None]
    return y


# ---------------------------------------------------------------- measuring
def kweighted(x):
    """The weighting of ITU-R BS.1770 (how loud a frequency is to the ear), applied without delay."""
    z = np.exp(-2j * np.pi * np.fft.rfftfreq(len(x), 1 / SR) / SR)
    shelf = (1.53512485958697 - 2.69169618940638 * z + 1.19839281085285 * z ** 2) / (1 - 1.69065929318241 * z + 0.73248077421585 * z ** 2)
    high = (1 - 2 * z + z ** 2) / (1 - 1.99004745483398 * z + 0.99007225036621 * z ** 2)
    return np.fft.irfft(np.fft.rfft(x) * np.abs(shelf * high), len(x))


def loudest(y, window=0.05):
    """How loud the loudest moment is (dB): the weighted power of both channels over `window` seconds."""
    power = sum(kweighted(y[:, c]) ** 2 for c in range(2))
    n = min(len(power), int(window * SR))
    sums = np.cumsum(np.concatenate([[0.0], power]))
    return 10 * np.log10(np.max(sums[n:] - sums[:-n]) / n + 1e-20) - 0.691


def loudness(y):
    """The loudness of a steady sound as a whole (close to LUFS; nothing is gated out)."""
    return 10 * np.log10(sum(np.mean(kweighted(y[:, c]) ** 2) for c in range(2)) + 1e-20) - 0.691


def facts(y):
    mono = y.mean(axis=1)
    spec = np.abs(np.fft.rfft(mono)) ** 2
    f = np.fft.rfftfreq(len(mono), 1 / SR)
    return {
        'seconds': round(len(y) / SR, 3),
        'peakDb': round(float(20 * np.log10(np.max(np.abs(y)) + 1e-12)), 1),
        'loudestDb': round(float(loudest(y)), 1),
        'centroidHz': int(np.sum(f * spec) / np.sum(spec)),
        'above6kPercent': round(100 * float(np.sum(spec[f > 6000]) / np.sum(spec)), 2),
    }


def level(y, target, ceiling=-3.0, measure=loudest):
    y = y * 10 ** ((target - measure(y)) / 20)
    peak = 20 * np.log10(np.max(np.abs(y)))
    return y * 10 ** ((ceiling - peak) / 20) if peak > ceiling else y


def write(path, y):
    path.parent.mkdir(parents=True, exist_ok=True)
    data = np.clip(np.round(y * 32767), -32768, 32767).astype('<i2')
    with wave.open(str(path), 'wb') as w:
        w.setnchannels(2)
        w.setsampwidth(2)
        w.setframerate(SR)
        w.writeframes(data.tobytes())


# ---------------------------------------------------------------- the sounds of the controls
# what a control does, how loud it is beside a choice in the dock (dB), and what it is for
ROLES = {
    'nav': (0, 'ナビゲーションの選択'),
    'open': (-1, 'パネルが開く'),
    'close': (-3, 'パネルが閉じる'),
    'item': (-3, '作品の選択・切り替え'),
    'confirm': (1, '作品を開くなどの決定'),
    'change': (-3, '設定の変更'),
    'on': (-2, '機能をオンにする'),
    'off': (-3, '機能をオフにする'),
    'tick': (-7, '最新トピックの手動切り替え・タブの切り替え'),
    'out': (0, 'X・YouTubeなど外部へのリンク'),
    'hover': (-13, 'ホバー（採用しない案）'),
    'camera': (-9, 'カメラの移動（採用しない案）'),
}
UI_LEVEL = -13.0   # the loudest 50 ms of a choice in the dock


def gestures(v, gap, long):
    """The same few gestures for every voice. v(semitones, seconds) plays a note; `long` stretches the notes."""
    return {
        'nav': v(7, 0.14 * long),
        'item': v(16, 0.08 * long),
        'change': v(14, 0.09 * long),
        'tick': v(9, 0.055 * long),
        'hover': v(12, 0.035 * long),
        'open': seq([(0, v(7, 0.12 * long)), (gap * 1.4, v(12, 0.22 * long))]),
        'close': seq([(0, v(12, 0.10 * long)), (gap * 1.4, v(7, 0.16 * long), -2)]),
        'on': seq([(0, v(4, 0.07 * long)), (gap, v(9, 0.12 * long))]),
        'off': seq([(0, v(9, 0.07 * long)), (gap, v(4, 0.12 * long), -2)]),
        'confirm': seq([(0, v(7, 0.10 * long)), (gap * 1.2, v(12, 0.10 * long)), (gap * 2.4, v(16, 0.30 * long))]),
        'out': seq([(0, v(9, 0.10 * long)), (gap * 1.4, v(14, 0.34 * long))]),
    }


def ui_sets():
    air = swell(lp(moving(0.45, 320, 1500), 3000), 0.55)
    sets = {}
    # A: glass, with a short room around it
    g = gestures(crystal, 0.07, 2.2)
    g['open'] = seq([(0, g['open']), (0, swell(moving(0.30, 900, 3200, 0.8), 0.7), -26)])
    sets['crystal'] = {k: room(x, rt=0.45, wet=-15, seed=i) for i, (k, x) in enumerate(g.items())}
    sets['crystal']['camera'] = room(air, rt=0.4, wet=-18, seed=40)
    # B: round blips, nearly dry
    g = gestures(pop, 0.055, 1.0)
    sets['pop'] = {k: room(x, rt=0.12, wet=-24, low=500, seed=50 + i) for i, (k, x) in enumerate(g.items())}
    sets['pop']['camera'] = stereo(air)
    # C: a warm pulse wave with one quiet repeat
    g = gestures(retro, 0.06, 0.9)
    sets['retro'] = {k: stereo(echo(x, level=-17 if k in ('nav', 'item', 'change', 'tick', 'hover') else -14)) for k, x in g.items()}
    sets['retro']['camera'] = stereo(air)
    return sets


UI_SETS = {
    'crystal': ('A Crystal Interface', 'ガラスを軽く叩いたような、透明で余韻のある音'),
    'pop': ('B Pop Digital', '丸くて軽い、音程がすっと落ち着く音'),
    'retro': ('C Retro Future', '角を落とした温かい電子音'),
}


# ---------------------------------------------------------------- the way in
# The moments the intro gives (src/intro/system.js), in the order they come:
#   power   the point becomes the horizon          ring    the ring is drawn
#   name    the name rises out of the line         icons   the six entries come up
#   open    the porthole opens (waits for the room: may come late)
#   expand  the porthole grows                     land    everything is in its place
# The brief version (a later visit) has only power, open and land.
def boot_minimal():
    pip = seq([(0, thump(0.14), -6), (0.01, retro(7, 0.07))])
    opening = seq([(0, retro(7, 0.09)), (0.085, retro(12, 0.16))])
    landed = seq([(0, crystal(12, 0.7)), (0, tone(hz(-12), 0.6, 0.04, 0.25), -10)])
    full = {'power': stereo(pip), 'open': stereo(echo(opening, level=-16)), 'land': room(landed, rt=0.6, wet=-14, seed=60)}
    return full, {'power': full['power'], 'land': full['land']}


def boot_cinematic():
    power = seq([(0, thump(0.18), -3), (0.02, swell(moving(0.42, 260, 2600, 0.8, 1.4), 0.8), -14)])
    x = tt(0.40)
    ring = edge(np.sin(2 * np.pi * np.cumsum(420 + 420 * (x / 0.40) ** 1.5) / SR) * (1 + 0.25 * np.sin(2 * np.pi * 14 * x)), 0.03, 0.08)
    ticks = seq([(i * 0.012, retro([12, 16, 19, 14, 21][i % 5], 0.02), -6 * (i / 21)) for i in range(21)])
    icons = seq([(i * 0.038, pop(s + 12, 0.11)) for i, s in enumerate([0, 2, 4, 7, 9, 12])])
    opening = seq([(0, swell(moving(0.36, 500, 3400, 1.0), 0.35), -10), (0.03, retro(7, 0.08)), (0.11, retro(14, 0.15))])
    pad = sum(tone(hz(s), 0.80, 0.45) for s in (-12, -5, 2)) / 3
    expand = swell(pad + 0.35 * lp(moving(0.80, 300, 2400, 1.2), 4000), 0.82)
    landed = seq([(0, crystal(12, 0.9)), (0.025, crystal(16, 0.9), -2), (0.05, crystal(19, 0.9), -3), (0, tone(hz(-12), 0.7, 0.03, 0.3), -9)])
    full = {
        'power': stereo(power), 'ring': stereo(ring * 0.5), 'name': stereo(ticks * 0.5), 'icons': room(icons, rt=0.15, wet=-22, seed=61),
        'open': room(opening, rt=0.3, wet=-18, seed=62), 'expand': room(expand, rt=0.4, wet=-18, seed=63), 'land': room(landed, rt=0.9, wet=-12, seed=64),
    }
    return full, {'power': full['power'], 'open': full['open'], 'land': full['land']}


def boot_musical():
    def note(semi, d=0.9):
        return keys(semi, d)
    full = {
        'power': room(seq([(0, note(-12, 1.2)), (0, tone(hz(-24), 0.5, 0.03, 0.2), -8)]), rt=0.8, wet=-13, seed=65),
        'ring': room(note(-5), rt=0.8, wet=-13, seed=66),
        'name': room(note(2), rt=0.8, wet=-13, seed=67),
        'icons': room(seq([(0, note(4, 0.5)), (0.115, note(7, 1.0))]), rt=0.8, wet=-13, seed=68),
        'open': room(note(9, 1.0), rt=0.8, wet=-13, seed=69),
        'land': room(seq([(0, note(12, 1.6)), (0, note(-12, 1.6), -6), (0.02, note(-5, 1.6), -8), (0.04, note(4, 1.6), -8)]), rt=1.1, wet=-11, seed=70),
    }
    short = {
        'power': room(seq([(0, note(-5, 0.8)), (0.09, note(2, 0.8))]), rt=0.8, wet=-13, seed=71),
        'land': full['land'],
    }
    return full, short


BOOTS = {
    'minimal': ('A Minimal System', '電源の小さな音、窓が開く2音、着地の1音だけを鳴らします。', boot_minimal),
    'cinematic': ('B Cinematic System', '線・輪・文字・アイコン・窓の動きに、それぞれ短い音が連なります。', boot_cinematic),
    'musical': ('C Musical Signature', 'B♭メジャーの短い旋律を、画面の動きに1音ずつ割り当てます。', boot_musical),
}
# how loud each moment is beside the last one (dB)
BOOT_BALANCE = {'power': -4, 'ring': -10, 'name': -12, 'icons': -5, 'open': -3, 'expand': -8, 'land': 0}
BOOT_LEVEL = -12.0


# ---------------------------------------------------------------- the air around the lobby
def periodic(n, gain, seed):
    """Noise of a given colour that comes round to its beginning exactly: it can be played in a ring."""
    f = np.fft.rfftfreq(n, 1 / SR)
    y = np.fft.irfft(np.fft.rfft(np.random.default_rng(seed).standard_normal(n)) * gain(f), n)
    return y / np.sqrt(np.mean(y ** 2))


def slow(n, cycles, depth, seed):
    """A slow rise and fall that also comes round exactly: so many whole waves in the length of the sound."""
    r = np.random.default_rng(seed)
    p = np.arange(n) / n
    s = sum(r.uniform(0.6, 1.0) * np.sin(2 * np.pi * (c * p + r.uniform())) for c in cycles) / np.sqrt(len(cycles))
    return np.exp(depth * s)


def between(f, low, high, tilt=0.0, order=3):
    f = np.maximum(f, 1e-6)
    return (f / low) ** tilt / np.sqrt((1 + (low / f) ** (2 * order)) * (1 + (f / high) ** (2 * order)))


def sea(seconds=48):
    """The open sea from above: a low, wide wash that swells slowly, with a little foam after each swell."""
    n = seconds * SR
    wave_ = slow(n, [4, 5, 7, 9], 0.55, 1)
    foam = np.roll(wave_, int(0.7 * SR)) ** 1.6
    chans = []
    for c in range(2):
        low = periodic(n, lambda f: between(f, 60, 350, -0.3), 10 + c) * slow(n, [3, 5], 0.30, 20)
        mid = periodic(n, lambda f: between(f, 250, 1800, -0.7), 12 + c) * wave_ * slow(n, [11, 13], 0.15, 30 + c)
        hiss = periodic(n, lambda f: between(f, 1800, 7000, -0.9), 14 + c) * foam
        chans.append(low + 0.8 * mid / np.sqrt(np.mean(wave_ ** 2)) + 0.22 * hiss / np.sqrt(np.mean(foam ** 2)))
    return np.stack(chans, axis=1)


def wind(seconds=40):
    """A light wind: several soft bands of air that come and go on their own."""
    n = seconds * SR
    layers = [(260, 0, [2, 3, 5]), (480, -2, [3, 4, 7]), (850, -5, [2, 5, 9]), (1500, -10, [4, 7, 11])]
    chans = []
    for c in range(2):
        y = np.zeros(n)
        for i, (centre, db, cycles) in enumerate(layers):
            def gain(f, centre=centre):
                return np.exp(-0.5 * ((np.log2(np.maximum(f, 20)) - np.log2(centre)) / 0.55) ** 2)
            env = slow(n, cycles, 0.6, 40 + i) * slow(n, [13 + i, 17 + i], 0.12, 50 + 10 * c + i)
            y += periodic(n, gain, 60 + 10 * c + i) * env / np.sqrt(np.mean(env ** 2)) * 10 ** (db / 20)
        chans.append(y)
    return np.stack(chans, axis=1)


def hum(seconds=20):
    """A terminal at work, close by: a low, steady tone with a breath of air. No fan."""
    n = seconds * SR
    x = np.arange(n) / SR
    whole = lambda f: round(f * seconds) / seconds   # a whole number of waves, so that it comes round exactly
    chans = []
    for c in range(2):
        f1 = whole(hz(-24)) + c / seconds   # the two sides drift apart and back once in the length of the sound
        y = np.sin(2 * np.pi * f1 * x) + 0.5 * np.sin(2 * np.pi * 2 * f1 * x + 0.3) + 0.25 * np.sin(2 * np.pi * 3 * f1 * x) + 0.35 * np.sin(2 * np.pi * whole(hz(-17)) * x)
        y *= 1 + 0.15 * np.sin(2 * np.pi * 3 * x / seconds) + 0.08 * np.sin(2 * np.pi * 7 * x / seconds + 1)
        air = periodic(n, lambda f: between(f, 900, 2600, -0.5), 80 + c) * slow(n, [3, 4], 0.3, 90)
        chans.append(y / np.sqrt(np.mean(y ** 2)) + air * 10 ** (-22 / 20))
    return np.stack(chans, axis=1)


AMBIENT = {
    'sea': ('海', '上から聞く、広くて低い波のうねり（合成・48秒でひと回り）', sea),
    'wind': ('風', 'やわらかい空気の流れ（合成・40秒でひと回り）', wind),
    'hum': ('端末', '端末のそばで聞こえる、低く小さな動作音（合成・20秒でひと回り）', hum),
}
AMBIENT_LEVEL = -24.0


# ---------------------------------------------------------------- the steps of the resident
# Somebody light, in soft shoes, on the glazed ceramic floor of a large quiet room, heard from some metres away.
# A step is the heel coming down (a short low knock, and a breath of the sole against the glaze) and, a moment
# later, the rest of the foot (softer and duller). No two steps of a walk are the same: a set is several steps,
# each made with its own numbers, drawn around those of the set. The lobby plays them in no fixed order, a little
# faster or slower each time, and quieter the further away she walks (its src/footsteps.js).
def footfall(r, low, knock, sole, decay, roll, heel_db=0.0, sole_db=-8.0, roll_db=-7.0, attack=0.002, tick=None):
    """One step. r: the numbers of this step.  low: the pitch the heel's knock settles on (Hz, a range);
    knock: how long it rings (s);  sole: the band of the sole's breath (Hz), decay: how long it lasts (s);
    roll: when the rest of the foot comes down (s, a range), and how loud beside the heel (dB);
    attack: how fast the breath comes up (s);  tick: a short dry note of the hard floor (Hz, a range), if any."""
    x = tt(0.34)
    lo, hi = sole[0] * r.uniform(0.85, 1.15), sole[1] * r.uniform(0.85, 1.15)

    def breath(seconds, start=0.0):
        n = band(r.standard_normal(len(x)), lo, hi)
        t = np.maximum(x - start, 0)
        return n / np.sqrt(np.mean(n ** 2)) / 3 * np.where(x >= start, (1 - np.exp(-t / attack)) * np.exp(-t / seconds), 0)

    f = r.uniform(*low)
    phase = 2 * np.pi * np.cumsum(f * (1 + 0.6 * np.exp(-x / 0.012))) / SR
    y = 10 ** ((heel_db + r.uniform(-1.5, 1.5)) / 20) * np.sin(phase) * np.exp(-x / (knock * r.uniform(0.85, 1.2)))
    y += 10 ** (sole_db / 20) * breath(decay * r.uniform(0.8, 1.25))
    if tick:
        y += 10 ** (heel_db / 20) * np.sin(2 * np.pi * r.uniform(*tick) * x) * np.exp(-x / 0.004)
    y += 10 ** ((sole_db + roll_db + r.uniform(-2, 2)) / 20) * breath(decay * 1.6, r.uniform(*roll))
    return edge(y, 0.001, 0.02)


def step_soft(r, i):
    y = footfall(r, low=(120, 170), knock=0.020, sole=(220, 1400), decay=0.016, roll=(0.07, 0.11), heel_db=-6, sole_db=4, roll_db=-6)
    return room(lp(y, 1800), rt=0.40, wet=-19, low=250, high=3000, seed=200 + i)


def step_tap(r, i):
    y = footfall(r, low=(150, 210), knock=0.012, sole=(450, 3200), decay=0.009, roll=(0.06, 0.10), heel_db=-8, sole_db=5, roll_db=-9, attack=0.001, tick=(900, 1500))
    return room(lp(y, 4500), rt=0.45, wet=-17, low=300, high=5000, seed=220 + i)


def step_hush(r, i):
    y = footfall(r, low=(110, 150), knock=0.016, sole=(300, 1100), decay=0.018, roll=(0.07, 0.11), heel_db=-14, sole_db=2, roll_db=-3, attack=0.006)
    return room(lp(y, 1400), rt=0.45, wet=-16, low=250, high=2500, seed=240 + i)


STEPS = {
    'soft': ('A Soft Sole', 'やわらかい靴底が床に触れる、低くて丸い音', step_soft),
    'tap': ('B Light Tap', '床の硬さが少し聞こえる、軽くて乾いた音', step_tap),
    'hush': ('C Hush', '靴底が床をなでる、ごく小さくてこもった音', step_hush),
}
STEP_COUNT = 5       # the steps of a set: a, b, c ...
STEP_LEVEL = -24.0   # the loudest 50 ms of a step at full level (the lobby turns it down with her distance)


# ---------------------------------------------------------------- making the files
def main(kinds):
    OUT.mkdir(parents=True, exist_ok=True)
    listed = OUT / 'manifest.json'
    manifest = json.loads(listed.read_text(encoding='utf-8')) if listed.exists() else {}
    manifest.update({'key': 'B flat major', 'sampleRate': SR})
    if 'ui' in kinds:
        sets, made = ui_sets(), {}
        for name, sounds in sets.items():
            made[name] = {'title': UI_SETS[name][0], 'about': UI_SETS[name][1], 'sounds': {}}
            for role, y in sounds.items():
                y = level(trim(stereo(y)), UI_LEVEL + ROLES[role][0])
                write(OUT / 'ui' / name / f'{role}.wav', y)
                made[name]['sounds'][role] = {'file': f'ui/{name}/{role}.wav', **facts(y)}
                print(f"ui    {name:8s} {role:8s} {made[name]['sounds'][role]}")
        manifest['ui'] = {'roles': {k: {'offsetDb': v[0], 'label': v[1]} for k, v in ROLES.items()}, 'sets': made}
    if 'boot' in kinds:
        made = {}
        for name, (title, about, build) in BOOTS.items():
            full, short = build()
            made[name] = {'title': title, 'about': about, 'full': {}, 'short': {}}
            for kind, sounds in (('full', full), ('short', short)):
                for cue, y in sounds.items():
                    y = level(trim(stereo(y)), BOOT_LEVEL + BOOT_BALANCE[cue])
                    write(OUT / 'boot' / name / f'{kind}-{cue}.wav', y)
                    made[name][kind][cue] = {'file': f'boot/{name}/{kind}-{cue}.wav', **facts(y)}
                    print(f"boot  {name:9s} {kind:5s} {cue:6s} {made[name][kind][cue]}")
        manifest['boot'] = made
    if 'ambient' in kinds:
        made = {}
        for name, (title, about, build) in AMBIENT.items():
            y = level(build(), AMBIENT_LEVEL, ceiling=-6.0, measure=loudness)
            write(OUT / 'ambient' / f'{name}.wav', y)
            seam = float(np.max(np.abs(y[0] - y[-1])))
            usual = float(np.percentile(np.abs(np.diff(y, axis=0)), 99))
            made[name] = {'title': title, 'about': about, 'file': f'ambient/{name}.wav', 'loudnessDb': round(float(loudness(y)), 1), 'seamStepOfUsual': round(seam / usual, 2), **facts(y)}
            print(f"ambient {name:5s} {made[name]}")
        manifest['ambient'] = made
    if 'step' in kinds:
        made = {}
        for n, (name, (title, about, build)) in enumerate(STEPS.items()):
            # (numbers of their own, so that the other kinds stay what they were, whichever kinds are asked for)
            r = np.random.default_rng(7600 + n)
            made[name] = {'title': title, 'about': about, 'sounds': {}}
            for i in range(STEP_COUNT):
                key = 'abcdefgh'[i]
                y = level(trim(build(r, i)), STEP_LEVEL)
                write(OUT / 'step' / name / f'{key}.wav', y)
                made[name]['sounds'][key] = {'file': f'step/{name}/{key}.wav', **facts(y)}
                print(f"step  {name:5s} {key} {made[name]['sounds'][key]}")
        manifest['step'] = {'sets': made}
    listed.write_text(json.dumps(manifest, ensure_ascii=False, indent=1), encoding='utf-8')


KINDS = ('ui', 'boot', 'ambient', 'step')
if __name__ == '__main__':
    asked = [a for a in sys.argv[1:] if a in KINDS]
    main(asked or list(KINDS))
