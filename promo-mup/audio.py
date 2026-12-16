#!/usr/bin/env python3
"""Muzyka i efekty do obu filmów, syntetyzowane od zera (bez cudzych nagrań, bez licencji).

    python3 audio.py kierunki   -> out/kierunki_audio.wav
    python3 audio.py praktyka   -> out/praktyka_audio.wav

Cięcia i „wejścia” muzyki biorą czasy z edl.py, więc dźwięk zawsze trafia w montaż.
"""
import os, sys
import numpy as np
from scipy import signal

from edl import VIDEOS

SR = 48000
HERE = os.path.dirname(os.path.abspath(__file__))
rng = np.random.default_rng(11)


def midi(m): return 440.0 * 2 ** ((m - 69) / 12)
def n_(sec): return int(round(sec * SR))


class Bus:
    """Stereofoniczna ścieżka, do której dokłada się dźwięki w zadanym czasie."""

    def __init__(self, dur): self.x = np.zeros((2, n_(dur) + SR))

    def add(self, t, mono_or_st, gain=1.0, pan=0.0):
        s = np.atleast_2d(mono_or_st)
        if s.shape[0] == 1:
            s = np.vstack([s[0] * np.sqrt(0.5 * (1 - pan)), s[0] * np.sqrt(0.5 * (1 + pan))]) * np.sqrt(2)
        i = n_(t)
        if i >= self.x.shape[1] or i + s.shape[1] <= 0: return
        if i < 0: s, i = s[:, -i:], 0
        m = min(s.shape[1], self.x.shape[1] - i)
        self.x[:, i:i + m] += s[:, :m] * gain


def sos(kind, f, order=2):
    if kind == 'band': return signal.butter(order, f, 'bandpass', fs=SR, output='sos')
    return signal.butter(order, f, kind, fs=SR, output='sos')


def filt(x, kind, f, order=2): return signal.sosfilt(sos(kind, f, order), x, axis=-1)


def sweep_lp(x, f0, f1, block=1024):
    """Filtr dolnoprzepustowy, którego częstotliwość płynnie rośnie od f0 do f1."""
    out = np.zeros_like(x); zi = None
    nb = int(np.ceil(x.shape[-1] / block))
    for b in range(nb):
        f = f0 * (f1 / f0) ** (b / max(1, nb - 1))
        s = sos('low', min(f, SR / 2 - 100))
        if zi is None: zi = np.zeros((s.shape[0], 2)) if x.ndim == 1 else np.zeros((s.shape[0], x.shape[0], 2))
        seg = x[..., b * block:(b + 1) * block]
        y, zi = signal.sosfilt(s, seg, axis=-1, zi=zi)
        out[..., b * block:(b + 1) * block] = y
    return out


def blep_saw(f, n, phase=0.0):
    dt = f / SR
    ph = (phase + dt * np.arange(n)) % 1.0
    y = 2 * ph - 1
    m = ph < dt; x = ph[m] / dt; y[m] -= x + x - x * x - 1
    m = ph > 1 - dt; x = (ph[m] - 1) / dt; y[m] -= x * x + x + x + 1
    return y


def adsr(n, a, d, s, r):
    na, nd, nr = n_(a), n_(d), n_(r)
    ns = max(0, n - na - nd - nr)
    e = np.concatenate([np.linspace(0, 1, na, endpoint=False), np.linspace(1, s, nd, endpoint=False),
                        np.full(ns, s), np.linspace(s, 0, nr)])
    return np.pad(e, (0, max(0, n - len(e))))[:n]


# ---------- instrumenty ----------
def pad_chord(notes, dur, cutoff=2200, detune=0.11):
    n = n_(dur + 0.6)
    st = np.zeros((2, n))
    for m in notes:
        f = midi(m)
        for k, (c, ch) in enumerate([(-detune, 0), (detune, 1), (0.0, None)]):
            v = blep_saw(f * 2 ** (c / 12), n, rng.random())
            if ch is None: st += v * 0.5
            else: st[ch] += v
    st = filt(st, 'low', cutoff, 2)
    return st * adsr(n, 0.35, 0.4, 0.8, 0.6) / (len(notes) * 2.2)


def pluck(m, dur=0.55, bright=1.0):
    n = n_(dur); t = np.arange(n) / SR; f = midi(m)
    y = np.zeros(n)
    for h in range(1, 14):
        if f * h > 12000: break
        y += np.sin(2 * np.pi * f * h * t + rng.random()) / h ** 1.15 * np.exp(-t * (4 + 2.2 * h * h / bright))
    y *= np.minimum(1, t / 0.002)
    return y * 0.45


def bell(m, dur=1.6):
    n = n_(dur); t = np.arange(n) / SR; f = midi(m)
    y = (np.sin(2 * np.pi * f * t) + 0.35 * np.sin(2 * np.pi * f * 2.0 * t) * np.exp(-t * 3)
         + 0.18 * np.sin(2 * np.pi * f * 3.01 * t) * np.exp(-t * 6))
    return y * np.exp(-t * 2.2) * np.minimum(1, t / 0.003) * 0.3


def bass(m, dur, drive=1.6):
    n = n_(dur); t = np.arange(n) / SR; f = midi(m)
    y = np.sin(2 * np.pi * f * t) + 0.25 * np.sin(4 * np.pi * f * t)
    y = np.tanh(y * drive) / np.tanh(drive)
    return y * adsr(n, 0.005, 0.12, 0.75, 0.05) * 0.55


def kick():
    n = n_(0.5); t = np.arange(n) / SR
    f = 46 + 120 * np.exp(-t / 0.04)
    y = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t / 0.23)
    click = filt(rng.normal(size=n), 'high', 2500) * np.exp(-t / 0.003) * 0.25
    return np.tanh((y + click) * 1.8) * 0.9


def clap():
    n = n_(0.4); t = np.arange(n) / SR
    nz = filt(rng.normal(size=n), 'band', (900, 4200))
    env = sum(np.where(t >= o, np.exp(-(t - o) / 0.007), 0) for o in (0, 0.011, 0.022))
    env += np.where(t >= 0.03, np.exp(-(t - 0.03) / 0.11), 0) * 0.6
    body = np.sin(2 * np.pi * 210 * t) * np.exp(-t / 0.03) * 0.3
    return (nz * env * 0.5 + body) * 0.8


def hat(open_=False):
    n = n_(0.35 if open_ else 0.08); t = np.arange(n) / SR
    y = filt(rng.normal(size=n), 'high', 7500, 2) * np.exp(-t / (0.12 if open_ else 0.022))
    return y * 0.3


def shaker():
    n = n_(0.07); t = np.arange(n) / SR
    return filt(rng.normal(size=n), 'band', (4500, 11000)) * np.sin(np.pi * t / t[-1]) ** 2 * 0.12


def tick(high=True):
    n = n_(0.05); t = np.arange(n) / SR
    y = filt(rng.normal(size=n), 'band', (2600, 3400) if high else (1500, 2100), 2) * np.exp(-t / 0.004)
    return y * 0.9


def scribble(dur):
    n = n_(dur); t = np.arange(n) / SR
    nz = filt(rng.normal(size=n), 'band', (1800, 7000))
    strokes = 0.5 + 0.5 * np.sin(2 * np.pi * 7.3 * t + 2 * np.sin(2 * np.pi * 1.7 * t))
    return nz * strokes ** 3 * np.minimum(1, np.minimum(t, dur - t) / 0.05) * 0.06


def riser(dur):
    n = n_(dur); t = np.arange(n) / SR
    nz = rng.normal(size=(2, n))
    y = sweep_lp(nz, 300, 9000) * (t / dur) ** 2.2
    tone = np.sin(2 * np.pi * np.cumsum(180 * (6 ** (t / dur))) / SR) * (t / dur) ** 3 * 0.15
    return (y * 0.35 + tone) * 0.8


def whoosh(dur=0.5):
    n = n_(dur); t = np.arange(n) / SR
    nz = rng.normal(size=(2, n))
    up = sweep_lp(nz, 500, 7000)
    env = np.sin(np.pi * t / dur) ** 2
    return filt(up, 'high', 250) * env * 0.35


def impact():
    n = n_(2.0); t = np.arange(n) / SR
    boom = np.sin(2 * np.pi * np.cumsum(38 + 60 * np.exp(-t / 0.08)) / SR) * np.exp(-t / 0.5)
    crash = filt(rng.normal(size=(2, n)), 'high', 3000) * np.exp(-t / 0.9) * 0.18
    return np.tanh(boom * 1.5) * 0.8 + crash


def room_tone(dur):
    n = n_(dur)
    pink = signal.lfilter([0.049922035, -0.095993537, 0.050612699, -0.004408786],
                          [1, -2.494956002, 2.017265875, -0.522189400], rng.normal(size=(2, n)), axis=-1)
    return filt(pink, 'low', 900) * 0.05


def reverb_ir(sec=2.2):
    n = n_(sec); t = np.arange(n) / SR
    ir = rng.normal(size=(2, n)) * np.exp(-t * 6.9 / sec)
    ir = filt(ir, 'low', 6000)
    ir[:, :n_(0.018)] = 0
    return ir / np.sqrt((ir ** 2).sum(axis=1, keepdims=True))


def reverb(x, sec=2.2, wet=0.25):
    ir = reverb_ir(sec)
    mono = x.mean(axis=0)
    w = np.vstack([signal.fftconvolve(mono, ir[0])[:x.shape[1]], signal.fftconvolve(mono, ir[1])[:x.shape[1]]])
    return x + w * wet


def delay(x, sec, fb=0.35, taps=5, wet=0.3):
    out = x.copy(); d = n_(sec)
    for k in range(1, taps + 1):
        g = wet * fb ** (k - 1)
        ch = k % 2  # ping-pong
        out[ch, d * k:] += x.mean(axis=0)[:-d * k] * g
    return out


def duck(length, kicks, depth=0.55, rel=0.16):
    """Sidechain: przyciszenie padów i basu na każdym uderzeniu stopy (pompowanie)."""
    t = np.arange(length) / SR
    g = np.ones(length)
    for k in kicks:
        i = n_(k)
        if i >= length: continue
        seg = t[i:] - k
        g[i:] = np.minimum(g[i:], 1 - depth * np.exp(-seg / rel) * np.minimum(1, seg / 0.004 + 0.3))
    return g


# ---------- aranżacja ----------
def starts(name):
    t, out = 0.0, []
    for sc in VIDEOS[name]['scenes']:
        out.append((t, sc)); t += sc['dur']
    return out, t


def render_song(name):
    v = VIDEOS[name]
    scenes, total = starts(name)
    beat = 60 / v['bpm']; bar = 4 * beat
    music, drums, fx = Bus(total), Bus(total), Bus(total)
    pads, basses = Bus(total), Bus(total)
    kicks = []

    if name == 'kierunki':
        prog = [  # D – A/C# – Bm – G, opadający bas D C# B G
            dict(pad=[62, 66, 69, 76], bass=38, arp=[74, 76, 78, 81, 86]),
            dict(pad=[61, 64, 69, 71], bass=37, arp=[73, 76, 81, 83, 85]),
            dict(pad=[62, 66, 69, 71], bass=35, arp=[74, 78, 81, 83, 86]),
            dict(pad=[59, 62, 67, 69], bass=31, arp=[74, 79, 81, 83, 86]),
        ]
        arp_pat = [0, 3, 2, 3, 1, 3, 2, 4]
        drop = scenes[2][0]                                     # wejście bitu z planszą uczelni
        life = next(t for t, s in scenes if s['type'] == 'chapter' and s['title'].startswith('A po'))
        bene = next(t for t, s in scenes if s['type'] == 'list')
        cta = next(t for t, s in scenes if s['type'] == 'cta')
        end_groove = cta + bar
        nbars = int(np.ceil(total / bar))
        for b in range(nbars):
            t0 = b * bar
            ch = prog[b % 4]
            last = t0 >= cta
            pads.add(t0, pad_chord(ch['pad'], bar * (2 if last else 1) + 0.1,
                                   cutoff=1200 if t0 < drop else 2600), gain=0.9)
            for k, idx in enumerate(arp_pat):
                tt = t0 + k * beat / 2
                if tt >= total - 0.6: break
                vel = 0.55 if t0 < drop else (0.8 if k % 2 == 0 else 0.6)
                music.add(tt, pluck(ch['arp'][idx], bright=0.6 if t0 < drop else 1.0), gain=vel,
                          pan=(-0.35 if k % 2 else 0.35))
            if t0 >= 27.5 and t0 < cta and b % 2 == 0:          # dzwonki w drugiej połowie
                music.add(t0, bell(ch['arp'][3] + 12), gain=0.5, pan=0.2)
                music.add(t0 + 1.5 * beat, bell(ch['arp'][2] + 12), gain=0.35, pan=-0.2)
            if drop <= t0 < end_groove:
                for k in range(4):
                    basses.add(t0 + k * beat, bass(ch['bass'], beat * 0.9), gain=0.9)
            # perkusja
            groove = drop <= t0 < end_groove
            breakdown = life <= t0 < bene - 0.01
            for step in range(16):
                tt = t0 + step * beat / 4
                if tt >= end_groove: break
                if not (groove or (life <= tt < bene)): continue
                in_break = life <= tt < bene
                if not in_break:
                    kpat = (0, 6, 8) if b % 2 == 0 else (0, 8, 11)
                    if step in kpat: drums.add(tt, kick(), gain=0.95); kicks.append(tt)
                    if step in (4, 12): drums.add(tt, clap(), gain=0.55)
                if step % 2 == 0:
                    acc = 0.9 if step % 4 == 2 else 0.5
                    drums.add(tt, hat(), gain=acc * (0.7 if in_break else 1.0), pan=0.25)
                if t0 >= 27.5 and step % 2 == 1:
                    drums.add(tt, shaker(), gain=0.8, pan=-0.3)
                if step == 14 and b % 2 == 1 and not in_break:
                    drums.add(tt, hat(True), gain=0.45, pan=0.25)
            _ = breakdown
        fx.add(drop - 2 * bar, riser(2 * bar), gain=0.7)
        fx.add(drop, impact(), gain=0.9)
        fx.add(bene - bar, riser(bar), gain=0.55)
        fx.add(bene, impact(), gain=0.45)
        fx.add(cta - bar, riser(bar), gain=0.6)
        fx.add(cta, impact(), gain=0.9)
        for i, (t, s) in enumerate(scenes):
            if s['type'] == 'chapter':
                fx.add(t - 0.12, whoosh(0.45), gain=0.6)
                fx.add(t + s['dur'] - 0.1, whoosh(0.35), gain=0.45)
        music.add(total - 2.6, bell(74 + 12, 2.5), gain=0.5)
    else:
        prog = [  # Em – C – G – D
            dict(pad=[64, 67, 71, 74], bass=40, arp=[76, 79, 83, 86]),
            dict(pad=[62, 64, 67, 72], bass=36, arp=[76, 79, 84, 86]),
            dict(pad=[62, 67, 71, 74], bass=43, arp=[74, 79, 83, 86]),
            dict(pad=[62, 66, 69, 74], bass=38, arp=[74, 78, 81, 86]),
        ]
        texts = [t for t, s in scenes if s['type'] == 'text']
        hook, punch = 0.0, scenes[1][0]
        brk, drop2 = texts[1], texts[2]
        cta = next(t for t, s in scenes if s['type'] == 'cta')
        end_groove = cta + 2 * bar
        nbars = int(np.ceil(total / bar))
        for b in range(nbars):
            t0 = b * bar; ch = prog[b % 4]
            playing = (punch <= t0 < brk) or (drop2 <= t0 < end_groove)
            if t0 >= punch:
                pads.add(t0, pad_chord(ch['pad'], bar * (3 if t0 >= end_groove else 1) + 0.1,
                                       cutoff=900 if brk <= t0 < drop2 else 3000), gain=0.75)
            if t0 >= end_groove + bar: continue
            for step in range(16):
                tt = t0 + step * beat / 4
                if playing:
                    if step % 4 == 0: drums.add(tt, kick(), gain=1.0); kicks.append(tt)
                    if step in (4, 12): drums.add(tt, clap(), gain=0.6)
                    if step % 4 == 2:
                        drums.add(tt, hat(), gain=0.85, pan=0.25)
                        basses.add(tt, bass(ch['bass'] + (12 if step == 14 else 0), beat * 0.45), gain=0.95)
                    if step % 2 == 1: drums.add(tt, shaker(), gain=0.9, pan=-0.3)
                    if step == 14 and b % 2: drums.add(tt, hat(True), gain=0.4, pan=0.25)
                    lead_on = (6 * bar <= t0 < brk) or (drop2 <= t0 < cta)
                    if lead_on:
                        m = ch['arp'][[0, 1, 2, 3, 2, 1, 2, 3][step % 8]]
                        music.add(tt, pluck(m + 12 * (step // 8 == 1 and step % 8 == 3), 0.3, bright=1.4),
                                  gain=0.42, pan=(-0.4 if step % 2 else 0.4))
                    elif step % 4 == 0:
                        music.add(tt, pluck(ch['arp'][step // 4 % 4], 0.5), gain=0.55, pan=0.2)
        for k in range(int(punch / beat)):                       # tykanie zegara w sali wykładowej
            fx.add(k * beat, tick(k % 2 == 0), gain=0.5)
        for k in range(int((drop2 - brk) / beat)):
            fx.add(brk + k * beat, tick(k % 2 == 0), gain=0.5)
        fx.add(0.25, scribble(1.2), gain=1.0)
        fx.add(0.0, room_tone(punch), gain=1.0)
        fx.add(punch - beat * 1.5, riser(beat * 1.5), gain=0.7)
        fx.add(punch, impact(), gain=0.9)
        fx.add(drop2 - bar, riser(bar), gain=0.7)
        fx.add(drop2, impact(), gain=0.9)
        fx.add(cta, impact(), gain=0.8)
        fx.add(cta - 0.15, whoosh(0.5), gain=0.5)
        music.add(total - 3.2, bell(76 + 12, 3.0), gain=0.5)

    L = music.x.shape[1]
    g = duck(L, kicks)
    pads_x = pads.x * g
    bass_x = filt(basses.x * duck(L, kicks, 0.7, 0.12), 'low', 900)
    music_x = delay(music.x, beat * 0.75, fb=0.4, wet=0.22) * (0.65 + 0.35 * g)
    mix = (reverb(pads_x, 2.6, 0.35) * 0.9 + reverb(music_x, 1.8, 0.3) * 0.85 + bass_x * 0.85
           + reverb(drums.x, 1.2, 0.08) * 0.9 + reverb(fx.x, 2.4, 0.3) * 0.8)
    # subbas poniżej ~40 Hz i tak nie zagra w telefonie, a zjada zapas głośności
    mix = filt(mix, 'high', 38, order=4)
    # korektor pod głośniki telefonu: mniej dudnienia i „pudła”, więcej czytelności 3-7 kHz
    low = filt(mix, 'low', 110)
    mid = filt(mix, 'band', (280, 520))
    presence = filt(mix, 'band', (3000, 7000))
    mix = mix - 0.3 * low - 0.18 * mid + 0.35 * presence
    mix = np.tanh(mix * 0.7) / 0.7   # łagodny limiter: ścina tylko szczyty stopy
    mix = mix[:, :n_(total)]
    fade = n_(VIDEOS[name].get('fade_out', 0.8) + 0.4)
    mix[:, -fade:] *= np.linspace(1, 0, fade) ** 1.5
    mix /= np.abs(mix).max() / 0.89
    return mix, total


def write_wav(path, x):
    from scipy.io import wavfile
    wavfile.write(path, SR, (x.T * 32767).astype(np.int16))


if __name__ == '__main__':
    name = sys.argv[1]
    mix, total = render_song(name)
    out = os.path.join(HERE, f'out/{name}_audio.wav')
    write_wav(out, mix)
    print(out, f'{total:.2f}s')
