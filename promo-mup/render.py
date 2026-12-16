#!/usr/bin/env python3
"""Nowy montaż dwóch filmów promocyjnych MUP Oświęcim z oryginalnych nagrań.

    python3 render.py kierunki land          # pełny render 1920x1080 -> out/
    python3 render.py praktyka port          # pełny render 1080x1920 -> out/
    python3 render.py kierunki land 3.1,9.4  # tylko klatki podglądu -> out/preview/

Stare napisy są wtopione w obraz źródłowy, więc z każdej sceny bierzemy tylko obszar bez
nakładek (prawa część kadru, pod paskiem z nazwą sali), a nowa typografia leży na panelu.
"""
import math, os, re, subprocess, sys
from functools import lru_cache

import numpy as np, cv2
from PIL import Image, ImageDraw, ImageFont

from edl import VIDEOS

FPS = 30
HERE = os.path.dirname(os.path.abspath(__file__))
FONTS = '/usr/share/fonts/opentype/inter/'

# Źródła: x0,y0,x1,y1 = piksele bez czarnych pasów; safe = domyślny obszar bez starych napisów.
SRC = {
    'A': dict(path='src/kierunki.mp4', W=896, H=512, valid=(0, 5, 896, 507), safe=(0.49, 0.0)),
    'B': dict(path='src/praktyka.mp4', W=1120, H=624, valid=(5, 0, 1115, 624), safe=(0.45, 0.13)),
}

NAVY_TOP, NAVY_BOT = np.array([13, 26, 62.]), np.array([7, 14, 36.])
NAVY = (10, 20, 48)
WHITE = (255, 255, 255)
SOFT = (196, 208, 240)
YELLOW = (255, 206, 60)
CAT = {
    'TECHNIKA': (52, 116, 255),
    'ZDROWIE': (18, 168, 118),
    'EDUKACJA, JĘZYKI I SPORT': (240, 120, 40),
    'SPOŁECZEŃSTWO, EKONOMIA I BEZPIECZEŃSTWO': (136, 92, 246),
    'ŻYCIE STUDENCKIE': (14, 165, 185),
    'OŚWIĘCIM': (52, 116, 255),
}

LAYOUT = {
    # split: panel z tekstem po lewej, nagranie po prawej (xf = krawędź nagrania)
    'land': dict(W=1920, H=1080, win=(880, 0, 1040, 1080), feather=170, tx=120, tw=690,
                 title=(92, 60), sub=38, chip=22, loc=25, big=118, hook=(112, 72), hookw=1500),
    # stack: tekst u góry, nagranie w karcie pod spodem (dół zasłania UI Reels/TikToka)
    'port': dict(W=1080, H=1920, win=(40, 820, 1000, 960), feather=0, tx=80, tw=920,
                 title=(100, 70), sub=44, chip=26, loc=28, big=124, hook=(118, 80), hookw=930),
}


# ---------- narzędzia ----------
def clamp01(x): return max(0.0, min(1.0, x))
def out_cubic(p): p = clamp01(p); return 1 - (1 - p) ** 3
def out_expo(p): p = clamp01(p); return 1.0 if p >= 1 else 1 - 2 ** (-10 * p)
def in_out(p): p = clamp01(p); return 3 * p * p - 2 * p * p * p


@lru_cache(None)
def font(name, size):
    return ImageFont.truetype(FONTS + name + '.otf', size, layout_engine=ImageFont.Layout.RAQM)


def over(dst, rgba, x, y, alpha=1.0, clip=None):
    """Nakłada sprite RGBA na dst (uint8 RGB) w (x, y), opcjonalnie przycięty do clip=(x0,y0,x1,y1)."""
    if alpha <= 0.003: return
    h, w = rgba.shape[:2]
    x, y = int(round(x)), int(round(y))
    cx0, cy0, cx1, cy1 = clip if clip else (0, 0, dst.shape[1], dst.shape[0])
    cx0, cy0 = max(cx0, 0), max(cy0, 0)
    cx1, cy1 = min(cx1, dst.shape[1]), min(cy1, dst.shape[0])
    x0, y0, x1, y1 = max(x, cx0), max(y, cy0), min(x + w, cx1), min(y + h, cy1)
    if x0 >= x1 or y0 >= y1: return
    s = rgba[y0 - y:y1 - y, x0 - x:x1 - x]
    a = s[..., 3:4].astype(np.float32) * (alpha / 255.0)
    d = dst[y0:y1, x0:x1]
    d[:] = (s[..., :3] * a + d * (1 - a)).astype(np.uint8)


def supersample(w, h, draw_fn, k=4):
    im = Image.new('RGBA', (w * k, h * k), (0, 0, 0, 0))
    draw_fn(ImageDraw.Draw(im), k)
    return np.array(im.resize((w, h), Image.LANCZOS))


@lru_cache(None)
def pill(w, h, color, alpha=255):
    return supersample(w, h, lambda d, k: d.rounded_rectangle((0, 0, w * k - 1, h * k - 1), radius=h * k // 2,
                                                             fill=tuple(color) + (alpha,)))


@lru_cache(None)
def rounded_mask(w, h, r):
    return supersample(w, h, lambda d, k: d.rounded_rectangle((0, 0, w * k - 1, h * k - 1), radius=r * k,
                                                             fill=(255, 255, 255, 255)))[..., 3]


@lru_cache(None)
def pin_icon(size, color):
    def draw(d, k):
        s = size * k; r = s * 0.36; cx, cy = s / 2, r + s * 0.04
        d.ellipse((cx - r, cy - r, cx + r, cy + r), fill=color + (255,))
        d.polygon([(cx - r * 0.78, cy + r * 0.55), (cx + r * 0.78, cy + r * 0.55), (cx, s * 0.98)], fill=color + (255,))
        d.ellipse((cx - r * 0.42, cy - r * 0.42, cx + r * 0.42, cy + r * 0.42), fill=(0, 0, 0, 0))
    return supersample(size, size, draw)


@lru_cache(None)
def check_icon(size, color):
    def draw(d, k):
        s = size * k
        d.ellipse((0, 0, s - 1, s - 1), fill=color + (255,))
        d.line([(s * 0.28, s * 0.52), (s * 0.44, s * 0.68), (s * 0.73, s * 0.35)], fill=(10, 20, 48, 255),
               width=int(s * 0.11), joint='curve')
    return supersample(size, size, draw)


# ---------- tekst ----------
def parse_spans(line, base, accent):
    """'Tu *robisz*' -> [(tekst, kolor)]; gwiazdki oznaczają wyróżnienie."""
    out, on = [], False
    for i, part in enumerate(line.split('*')):
        if part: out.append((part, accent if on else base))
        on = not on
    return out


@lru_cache(None)
def text_sprite(line, fname, size, color=WHITE, accent=YELLOW, tracking=0.0):
    f = font(fname, size)
    asc, desc = f.getmetrics()
    pad = 6 + size // 6
    spans = parse_spans(line, color, accent)
    if tracking:
        chars = [(c, col) for t, col in spans for c in t]
        w = sum(f.getlength(c) for c, _ in chars) + tracking * size * (len(chars) - 1)
    else:
        w = sum(f.getlength(t) for t, _ in spans)
    im = Image.new('RGBA', (int(math.ceil(w)) + 2 * pad, asc + desc + 2 * pad), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    x = pad
    if tracking:
        for c, col in chars:
            d.text((x, pad), c, font=f, fill=col + (255,)); x += f.getlength(c) + tracking * size
    else:
        for t, col in spans:
            d.text((x, pad), t, font=f, fill=col + (255,)); x += f.getlength(t)
    return np.array(im), pad, asc, w


def wrap(text, fname, size, maxw):
    f = font(fname, size)
    text = re.sub(r'(?<!\S)([aiouwzAIOUWZ]) ', '\\1\u00a0', text)  # bez "sierotek" na końcu wiersza
    lines = []
    for para in text.split('\n'):
        cur = ''
        for word in para.split(' '):
            test = (cur + ' ' + word).strip()
            if f.getlength(test.replace('*', '')) <= maxw or not cur: cur = test
            else: lines.append(cur); cur = word
        lines.append(cur)
    # gwiazdka otwarta w jednej linii, zamknięta w następnej: domknij i otwórz ponownie
    fixed, carry = [], False
    for ln in lines:
        ln = ('*' if carry else '') + ln
        carry = ln.count('*') % 2 == 1
        fixed.append(ln + ('*' if carry else ''))
    return fixed


def fit(text, fname, sizes, maxw, max_lines):
    hi, lo = sizes
    for size in range(hi, lo - 1, -2):
        lines = wrap(text, fname, size, maxw)
        if len(lines) <= max_lines: return size, lines
    return lo, wrap(text, fname, lo, maxw)


class Block:
    """Wielowierszowy tekst z animacją wjazdu linia po linii (maska od dołu) i wyjazdu."""

    def __init__(self, text, fname, size, x, y, maxw=None, color=WHITE, accent=YELLOW, lh=1.08, align='left',
                 tracking=0.0, lines=None):
        self.lines = lines or (wrap(text, fname, size, maxw) if maxw else text.split('\n'))
        self.size, self.lh = size, lh
        self.items = []
        yy = y
        for ln in self.lines:
            spr, pad, asc, w = text_sprite(ln, fname, size, color, accent, tracking)
            lx = x - w / 2 if align == 'center' else x
            self.items.append((spr, lx - pad, yy - pad, w))
            yy += size * lh
        self.top, self.bottom = y, y + size * lh * (len(self.lines) - 1) + size * 1.0

    @property
    def height(self): return self.bottom - self.top

    def draw(self, dst, t, t_in=0.0, dur_in=0.5, stagger=0.07, t_out=None, dur_out=0.2, alpha=1.0):
        for k, (spr, x, y, w) in enumerate(self.items):
            p = out_expo((t - t_in - k * stagger) / dur_in)
            if p <= 0: continue
            rise = self.size * 0.75
            dy, a = (1 - p) * rise, min(1.0, p * 1.6)
            clip = (0, int(y), dst.shape[1], int(y + spr.shape[0]))
            if t_out is not None and t > t_out:
                q = in_out((t - t_out) / dur_out)
                dy, a = -q * rise * 0.6, a * (1 - q)
            over(dst, spr, x, y + dy, a * alpha, clip)


# ---------- źródła wideo ----------
@lru_cache(maxsize=6)
def decode(src, t0, n):
    s = SRC[src]
    cmd = ['ffmpeg', '-v', 'error', '-ss', f'{t0:.3f}', '-i', os.path.join(HERE, s['path']),
           '-frames:v', str(n), '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-']
    raw = subprocess.run(cmd, capture_output=True, check=True).stdout
    return depin(np.frombuffer(raw, np.uint8).reshape(-1, s['H'], s['W'], 3))


# Stare „pinezki” AR (biała kropka, pulsujący pierścień, kreska do karty z opisem) wymazujemy retuszem.
_DISK = cv2.circle(np.zeros((25, 25), np.float32), (12, 12), 4, 1, -1)
_ANN = cv2.circle(np.zeros((25, 25), np.float32), (12, 12), 8, 1, 2)
_DISK, _ANN = _DISK / _DISK.sum(), _ANN / _ANN.sum()
_TH = np.radians(np.arange(95, 265.01, 0.25))[:, None]
_S = np.arange(10, 170, 1.0)[None, :]


def find_pins(Y):
    """Zwraca [(cx, cy, kąt kreski)] dla pinezek w klatce (Y: jasność, float32)."""
    dm, am = cv2.filter2D(Y, -1, _DISK), cv2.filter2D(Y, -1, _ANN)
    m = (dm > 236) & (dm - am > 22)
    m[:int(0.12 * Y.shape[0])] = 0; m[:, :int(0.42 * Y.shape[1])] = 0   # lewa kolumna to stare napisy, nie pinezki
    n, lab, st, cen = cv2.connectedComponentsWithStats(m.astype(np.uint8))
    pins = []
    for k in range(1, n):
        cx, cy = cen[k]
        if not (9 <= cx < Y.shape[1] - 9 and 9 <= cy < Y.shape[0] - 9): continue
        ang = np.linspace(0, 2 * math.pi, 16, endpoint=False)
        at = lambda r: Y[np.round(cy + r * np.sin(ang)).astype(int), np.round(cx + r * np.cos(ang)).astype(int)]
        core = Y[int(round(cy)) - 2:int(round(cy)) + 3, int(round(cx)) - 2:int(round(cx)) + 3]
        # pinezka to ostra, pełna biała kropka r~5.5 px; jasne plamy w kadrze są większe albo rozmyte
        if core.min() < 236 or (at(3.5) < 225).sum() > 2 or (at(8.5) > core.mean() - 45).sum() > 3: continue
        dx, dy = np.cos(_TH), np.sin(_TH)
        px, py = (cx + dx * _S).astype(np.float32), (cy + dy * _S).astype(np.float32)
        smp = lambda ox, oy: cv2.remap(Y, (px + ox).astype(np.float32), (py + oy).astype(np.float32),
                                       cv2.INTER_LINEAR, borderMode=cv2.BORDER_REFLECT)
        ridge = smp(0, 0) - 0.5 * (smp(-2 * dy, 2 * dx) + smp(2 * dy, -2 * dx))
        score = np.clip(ridge, -30, 80).mean(1)
        b = int(np.argmax(score))
        if score[b] > 15: pins.append((cx, cy, float(_TH[b, 0])))
    return pins


def erase_pins(f, Y, pins):
    mask = np.zeros(Y.shape, np.uint8)
    hi = (Y - cv2.medianBlur(f.min(2), 5)) > 8          # jasne cienkie rzeczy (pierścień)
    yy, xx = np.mgrid[:Y.shape[0], :Y.shape[1]]
    for cx, cy, th in pins:
        r = np.hypot(xx - cx, yy - cy)
        mask[r <= 8.5] = 1
        mask[(r > 8.5) & (r < 22) & hi] = 1
        L = 2 * Y.shape[1]
        cv2.line(mask, (int(round(cx)), int(round(cy))),
                 (int(round(cx + L * math.cos(th))), int(round(cy + L * math.sin(th)))), 1, 3)
    mask = cv2.dilate(mask, np.ones((3, 3), np.uint8))
    return cv2.inpaint(np.ascontiguousarray(f), mask, 3, cv2.INPAINT_TELEA)


def depin(frames):
    """Usuwa pinezki z ciągu klatek; luki w wykryciu (kropka na jasnym tle) łata z sąsiednich klatek."""
    Ys = [cv2.cvtColor(f, cv2.COLOR_RGB2GRAY).astype(np.float32) for f in frames]
    det = [find_pins(Y) for Y in Ys]
    hit = [i for i, d in enumerate(det) if d]
    out = []
    for i, f in enumerate(frames):
        pins = det[i]
        if not pins and hit:
            a = max((j for j in hit if j < i), default=None)
            b = min((j for j in hit if j > i), default=None)
            if a is not None and b is not None and b - a <= 12:
                w = (i - a) / (b - a)
                near = lambda p: min(det[b], key=lambda q: abs(q[0] - p[0]) + abs(q[1] - p[1]))
                pins = [tuple(u + (v - u) * w for u, v in zip(p, near(p))) for p in det[a]]
            elif a is not None and i - a <= 6: pins = det[a]
            elif b is not None and b - i <= 6: pins = det[b]
        out.append(erase_pins(f, Ys[i], pins) if pins else f)
    return np.stack(out)


def safe_rect(shot):
    s = SRC[shot['src']]
    vx0, vy0, vx1, vy1 = s['valid']
    x0 = max(vx0, shot.get('x0', s['safe'][0]) * s['W'])
    y0 = max(vy0, shot.get('y0', s['safe'][1]) * s['H'])
    return x0, y0, vx1, vy1


def footage(shot, i, n, ww, wh):
    """Klatka i z n ujęcia, przeskalowana tak, by obszar bez starych napisów pokrył okno ww x wh."""
    sp = shot.get('speed', 1.25)
    frames = decode(shot['src'], shot['t'], int(math.ceil(n * sp)) + 2)
    f = frames[min(int(round(i * sp)), len(frames) - 1)]
    rx0, ry0, rx1, ry1 = safe_rect(shot)
    s0 = max(ww / (rx1 - rx0), wh / (ry1 - ry0))
    sx = rx0 + shot.get('fx', 0.5) * ((rx1 - rx0) - ww / s0)
    sy = ry0 + shot.get('fy', 0.5) * ((ry1 - ry0) - wh / s0)
    z = 1 + shot.get('zoom', 0.06) * (i / max(1, n - 1))  # tylko najazd: stare napisy zostają poza kadrem
    ax, ay = shot.get('ax', 0.6) * ww, shot.get('ay', 0.5) * wh
    a = s0 * z
    M = np.float32([[a, 0, ax + (-sx * s0 - ax) * z], [0, a, ay + (-sy * s0 - ay) * z]])
    return cv2.warpAffine(f, M, (ww, wh), flags=cv2.INTER_CUBIC, borderMode=cv2.BORDER_REPLICATE)


_curve = np.arange(256) / 255.0
_curve = _curve + 0.22 * (_curve * _curve * (3 - 2 * _curve) - _curve)  # łagodna krzywa S
LUT = np.stack([np.clip(_curve * 255 * m + o, 0, 255) for m, o in ((1.02, 1), (1.0, 0), (0.97, 2))], -1)
LUT = LUT.astype(np.uint8).reshape(256, 1, 3)
RNG = np.random.default_rng(7)
GRAIN = [RNG.normal(0, 2.2, (1080, 1080)).astype(np.float32) for _ in range(6)]


def grade(img, k, sat=1.12, gray=0.0):
    img = cv2.LUT(img, LUT)
    f = img.astype(np.float32)
    g = f @ np.float32([0.299, 0.587, 0.114])
    f = g[..., None] + (f - g[..., None]) * (sat * (1 - gray))
    blur = cv2.GaussianBlur(f, (0, 0), 1.25)
    f = f * 1.6 - blur * 0.6
    h, w = f.shape[:2]
    gr = GRAIN[k % len(GRAIN)]
    f += np.tile(gr, (math.ceil(h / 1080), math.ceil(w / 1080)))[:h, :w, None]
    return np.clip(f, 0, 255).astype(np.uint8)


# ---------- tło i panel ----------
@lru_cache(None)
def base_canvas(fmt):
    L = LAYOUT[fmt]; W, H = L['W'], L['H']
    yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
    t = (yy / H)[..., None]
    img = NAVY_TOP * (1 - t) + NAVY_BOT * t
    glow = np.exp(-(((xx - W * 0.15) / (W * 0.55)) ** 2 + ((yy - H * 0.1) / (H * 0.6)) ** 2))[..., None]
    img = img + glow * np.array([10, 22, 52.])
    img += RNG.normal(0, 1.2, img.shape)  # dither przeciw bandingowi
    return np.clip(img, 0, 255).astype(np.uint8)


@lru_cache(None)
def feather_strip(fmt):
    L = LAYOUT[fmt]; base = base_canvas(fmt)
    x0, F = L['win'][0], L['feather']
    t = np.linspace(0, 1, F)
    a = (1 - (t * t * (3 - 2 * t))) * 255
    strip = np.zeros((L['H'], F, 4), np.uint8)
    strip[..., :3] = base[:, x0 - 1:x0][:, :, :]
    strip[..., 3] = a[None, :]
    return strip


@lru_cache(None)
def vignette(w, h, strength=0.22):
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    d = ((xx / w - 0.55) ** 2 * 1.4 + (yy / h - 0.5) ** 2 * 1.2)
    return (1 - strength * np.clip(d / 0.5, 0, 1) ** 1.5)[..., None].astype(np.float32)


@lru_cache(None)
def card_shadow(fmt):
    L = LAYOUT[fmt]; x, y, w, h = L['win']
    pad = 60
    m = np.zeros((h + 2 * pad, w + 2 * pad), np.float32)
    m[pad + 18:pad + h + 18, pad:pad + w] = 1
    m = cv2.GaussianBlur(m, (0, 0), 26)
    spr = np.zeros(m.shape + (4,), np.uint8)
    spr[..., 3] = (m * 150).astype(np.uint8)
    return spr, x - pad, y - pad


def draw_window(frame, fmt, shot, i, n, gray=0.0):
    L = LAYOUT[fmt]; x, y, w, h = L['win']
    img = grade(footage(shot, i, n, w, h), i, gray=gray)
    img = (img * vignette(w, h)).astype(np.uint8)
    if fmt == 'land':
        frame[y:y + h, x:x + w] = img
        over(frame, feather_strip(fmt), x, 0)
    else:
        spr, sx, sy = card_shadow(fmt)
        over(frame, spr, sx, sy)
        m = rounded_mask(w, h, 34)[..., None].astype(np.float32) / 255
        d = frame[y:y + h, x:x + w]
        d[:] = (img * m + d * (1 - m)).astype(np.uint8)


def blurred_bg(frame, fmt, shot, i, n, dark=0.58, gray=0.0, blur=7.0):
    L = LAYOUT[fmt]; W, H = L['W'], L['H']
    small = footage(dict(shot, zoom=shot.get('zoom', 0.08)), i, n, W // 4, H // 4).astype(np.float32)
    small = cv2.GaussianBlur(small, (0, 0), blur)
    g = small @ np.float32([0.299, 0.587, 0.114])
    small = g[..., None] + (small - g[..., None]) * (1.15 * (1 - gray))
    big = cv2.resize(small, (W, H), interpolation=cv2.INTER_LINEAR)
    frame[:] = np.clip(big * (1 - dark) + np.array(NAVY, np.float32) * dark, 0, 255).astype(np.uint8)


# ---------- sceny ----------
def brand_line(frame, fmt, t, alpha=1.0):
    L = LAYOUT[fmt]
    if fmt == 'land':
        spr, pad, asc, w = text_sprite('MAŁOPOLSKA UCZELNIA PAŃSTWOWA · OŚWIĘCIM', 'Inter-SemiBold', 17, SOFT,
                                       tracking=0.14)
        over(frame, spr, L['tx'] - pad, 1008 - pad - asc, 0.55 * alpha)
    else:
        spr, pad, asc, w = text_sprite('uczelniaoswiecim.edu.pl', 'Inter-SemiBold', 26, SOFT)
        over(frame, spr, L['tx'] - pad, 150 - pad, 0.6 * alpha)


def seg_split(frame, fmt, sc, t, dur, i, n, prev, nxt):
    L = LAYOUT[fmt]
    frame[:] = base_canvas(fmt)
    draw_window(frame, fmt, sc['shot'], i, n)
    tx, tw = L['tx'], L['tw']
    t_out = dur - 0.2
    # duży numer w tle panelu
    if sc.get('num') and fmt == 'land':
        spr, pad, asc, w = text_sprite(sc['num'], 'InterDisplay-Black', 300, WHITE)
        p = out_cubic(t / 0.8)
        over(frame, spr, tx - pad - 10, 40 - pad + (1 - p) * 30, 0.05 * p)
    # układ pionowy: chip, tytuł, podpis, sala
    title_font = 'InterDisplay-ExtraBold'
    tsize, tlines = fit(sc['title'], title_font, L['title'], tw, 3)
    sub_lines = wrap(sc['sub'], 'Inter-Medium', L['sub'], tw) if sc.get('sub') else []
    chip_h = L['chip'] + 22
    h = (chip_h + 30 if sc.get('chip') or sc.get('counter') else 0) + tsize * 1.04 * len(tlines) \
        + (24 + L['sub'] * 1.3 * len(sub_lines) if sub_lines else 0) + (46 + L['loc'] if sc.get('loc') else 0)
    if fmt == 'land':
        y = (L['H'] - h) / 2 - 10
    else:
        y = 250 + (L['win'][1] - 290 - h) / 2
    if sc.get('chip') or sc.get('counter'):
        cx = tx
        if sc.get('chip'):
            col = CAT[sc['chip']]
            spr, pad, asc, w = text_sprite(sc['chip'], 'Inter-Bold', L['chip'], WHITE, tracking=0.08)
            pw = int(w + 2 * (L['chip'] * 0.9))
            same = prev is not None and prev.get('chip') == sc['chip'] and prev['type'] == 'split'
            p = 1.0 if same else out_cubic(t / 0.35)
            leaving = nxt is None or nxt.get('chip') != sc['chip'] or nxt['type'] != 'split'
            a = p * (1 - in_out((t - t_out) / 0.2) if leaving and t > t_out else 1)
            over(frame, pill(pw, chip_h, col), cx, y, a)
            over(frame, spr, cx + (pw - w) / 2 - pad, y + (chip_h - L['chip']) / 2 - pad - L['chip'] * 0.12, a)
            cx += pw + 18
        if sc.get('counter'):
            Block(sc['counter'], 'Inter-SemiBold', L['chip'] + 2, cx, y + (chip_h - L['chip']) / 2 - 2,
                  color=SOFT, accent=WHITE).draw(frame, t, 0.05, t_out=t_out)
        y += chip_h + 30
    if not (sc.get('chip') or sc.get('counter')):
        p = out_expo(t / 0.5)
        a = 1 - in_out((t - t_out) / 0.2) if t > t_out else 1
        bw = int(84 * p)
        if bw > 0: frame[int(y - 34):int(y - 26), tx:tx + bw] = np.array(YELLOW, np.uint8) if a >= 1 else \
            (np.array(YELLOW) * a + frame[int(y - 34):int(y - 26), tx:tx + bw] * (1 - a)).astype(np.uint8)
    tb = Block(None, title_font, tsize, tx, y, lines=tlines, lh=1.04)
    tb.draw(frame, t, 0.08, t_out=t_out)
    y = tb.bottom + (24 if sub_lines else 40)
    if sub_lines:
        sb = Block(None, 'Inter-Medium', L['sub'], tx, y, lines=sub_lines, color=SOFT, lh=1.3)
        sb.draw(frame, t, 0.26, t_out=t_out)
        y = sb.bottom + 46
    if sc.get('loc'):
        p = out_cubic((t - 0.42) / 0.45)
        a = p * (1 - in_out((t - t_out) / 0.2) if t > t_out else 1)
        isz = int(L['loc'] * 1.15)
        over(frame, pin_icon(isz, YELLOW), tx + (1 - p) * -20, y - 2, a)
        lb = Block(sc['loc'], 'Inter-Medium', L['loc'], tx + isz + 12, y, maxw=tw - isz - 12, color=SOFT)
        for spr, x, yy, w in lb.items:
            over(frame, spr, x + (1 - p) * -20, yy, a * 0.9)
    brand_line(frame, fmt, t)


def seg_text(frame, fmt, sc, t, dur, i, n, prev, nxt):
    """Pełnoekranowy tekst na rozmytym tle (hook, puenta)."""
    L = LAYOUT[fmt]
    bgs = sc['bg'] if isinstance(sc['bg'], list) else [sc['bg']]
    k = min(int(t / sc.get('bg_step', dur)), len(bgs) - 1)
    blurred_bg(frame, fmt, bgs[k], i, n, dark=sc.get('dark', 0.6), gray=sc.get('gray', 0.0),
               blur=sc.get('blur', 7.0))
    W, H = L['W'], L['H']
    blocks, y = [], 0
    for part in sc['lines']:
        txt, rel = part if isinstance(part, tuple) else (part, 1.0)
        size = int(L['hook'][0] * rel)
        lines = wrap(txt, 'InterDisplay-Black', size, L['hookw'])
        blocks.append((lines, size)); y += size * 1.06 * len(lines) + size * 0.25
    y = (H - y) / 2 + (40 if fmt == 'port' else 0)
    t_in = 0.05
    for lines, size in blocks:
        b = Block(None, 'InterDisplay-Black', size, W / 2, y, lines=lines, lh=1.06, align='center')
        b.draw(frame, t, t_in, dur_in=0.55, stagger=0.09, t_out=None if sc.get('hold') else dur - 0.18)
        t_in += sc.get('step', 0.22) * len(lines)
        y = b.bottom + size * 0.25


def seg_chapter(frame, fmt, sc, t, dur, i, n, prev, nxt):
    L = LAYOUT[fmt]; W, H = L['W'], L['H']
    col = np.array(CAT[sc['chip']], np.float32)
    yy = np.linspace(0, 1, H, dtype=np.float32)[:, None, None]
    frame[:] = np.clip(col * (1.08 - 0.3 * yy), 0, 255).astype(np.uint8)
    tw = L['tw'] if fmt == 'port' else 1400
    size, lines = fit(sc['title'], 'InterDisplay-Black', (150, 84) if fmt == 'land' else (130, 80), tw, 2)
    small = 30 if fmt == 'land' else 34
    total = small * 1.6 + size * 1.02 * len(lines) + (small * 2.0 if sc.get('sub') else 0)
    x = L['tx'] if fmt == 'land' else L['tx']
    y = (H - total) / 2
    Block(sc.get('kicker', ''), 'Inter-SemiBold', small, x, y, color=(255, 255, 255), tracking=0.12).draw(
        frame, t, 0.02, alpha=0.8)
    y += small * 1.6
    b = Block(None, 'InterDisplay-Black', size, x, y, lines=lines, lh=1.02)
    b.draw(frame, t, 0.06, dur_in=0.45, stagger=0.06)
    if sc.get('sub'):
        Block(sc['sub'], 'Inter-Medium', small + 4, x, b.bottom + small * 0.9, color=(255, 255, 255)).draw(
            frame, t, 0.2, alpha=0.85)


def seg_list(frame, fmt, sc, t, dur, i, n, prev, nxt):
    L = LAYOUT[fmt]; W, H = L['W'], L['H']
    blurred_bg(frame, fmt, sc['bg'], i, n, dark=0.66)
    size = 64 if fmt == 'land' else 60
    isz = int(size * 0.95)
    maxw = 1400 if fmt == 'land' else L['tw'] - isz - 28
    rows = [wrap(it, 'InterDisplay-Bold', size, maxw) for it in sc['items']]
    widest = max(font('InterDisplay-Bold', size).getlength(ln) for r in rows for ln in r)
    x = (W - (isz + 30 + widest)) / 2 if fmt == 'land' else L['tx']
    tsz = 44 if fmt == 'land' else 46
    total = tsz * 2.2 + sum(size * 1.12 * len(r) + size * 0.55 for r in rows)
    y = (H - total) / 2
    Block(sc['title'], 'Inter-SemiBold', tsz, x, y, color=YELLOW, tracking=0.04).draw(frame, t, 0.02)
    y += tsz * 2.2
    for k, lines in enumerate(rows):
        t0 = sc.get('first', 0.35) + k * sc.get('every', 0.625)
        p = out_expo((t - t0) / 0.4)
        if p > 0:
            ic = check_icon(isz, YELLOW)
            s = 0.6 + 0.4 * p
            icr = cv2.resize(ic, (max(1, int(isz * s)),) * 2, interpolation=cv2.INTER_AREA)
            over(frame, icr, x + (isz - icr.shape[1]) / 2, y + size * 0.08 + (isz - icr.shape[0]) / 2, min(1, p * 1.5))
        b = Block(None, 'InterDisplay-Bold', size, x + isz + 30, y, lines=lines, lh=1.12)
        b.draw(frame, t, t0 + 0.06, dur_in=0.45)
        y += size * 1.12 * len(lines) + size * 0.55


def seg_cta(frame, fmt, sc, t, dur, i, n, prev, nxt):
    L = LAYOUT[fmt]; W, H = L['W'], L['H']
    blurred_bg(frame, fmt, sc['bg'], i, n, dark=0.7)
    big = 132 if fmt == 'land' else 128
    lines = wrap(sc['title'], 'InterDisplay-Black', big, 1600 if fmt == 'land' else 920)
    name_sz = 40 if fmt == 'land' else 42
    name_lines = sum((wrap(part, 'Inter-SemiBold', name_sz, 1400 if fmt == 'land' else 900)
                      for part in sc['name'].split('\n')), [])
    url_sz = 44 if fmt == 'land' else 46
    total = big * 1.05 * len(lines) + 40 + name_sz * 1.35 * len(name_lines) + 70 + 30 + 18 + url_sz * 2.1
    y = (H - total) / 2
    tb = Block(None, 'InterDisplay-Black', big, W / 2, y, lines=lines, lh=1.05, align='center')
    tb.draw(frame, t, 0.05, dur_in=0.6)
    y = tb.bottom + 40
    nb = Block(None, 'Inter-SemiBold', name_sz, W / 2, y, lines=name_lines, color=SOFT, lh=1.35, align='center')
    nb.draw(frame, t, 0.35)
    y = nb.bottom + 70
    Block(sc['label'], 'Inter-SemiBold', 26, W / 2, y, color=YELLOW, align='center', tracking=0.1).draw(frame, t, 0.6)
    y += 30 + 18
    spr, pad, asc, w = text_sprite(sc['url'], 'InterDisplay-Bold', url_sz, NAVY)
    pw, ph = int(w + url_sz * 1.6), int(url_sz * 2.1)
    p = out_expo((t - 0.75) / 0.5)
    if p > 0:
        s = 0.92 + 0.08 * p
        pl = cv2.resize(pill(pw, ph, WHITE), (int(pw * s), int(ph * s)), interpolation=cv2.INTER_AREA)
        over(frame, pl, (W - pl.shape[1]) / 2, y + (ph - pl.shape[0]) / 2, p)
        over(frame, spr, (W - w) / 2 - pad, y + (ph - url_sz) / 2 - pad - url_sz * 0.1, p)


RENDER = {'split': seg_split, 'text': seg_text, 'chapter': seg_chapter, 'list': seg_list, 'cta': seg_cta}


def transitions(frame, fmt, sc, t, dur, prev):
    """Wejście sceny: odjazd koloru rozdziału albo krótki błysk."""
    W = LAYOUT[fmt]['W']
    if prev is not None and prev['type'] == 'chapter' and t < 0.32:
        p = out_cubic(t / 0.32)
        col = np.array(CAT[prev['chip']], np.float32)
        x0 = int(W * p)
        if x0 < W:
            frame[:, x0:] = np.clip(col * 0.9, 0, 255).astype(np.uint8)
    if sc.get('flash') and t < 0.25:
        a = (1 - t / 0.25) ** 2 * 0.55
        frame[:] = np.clip(frame * (1 - a) + 255 * a, 0, 255).astype(np.uint8)


def timeline(name):
    scenes = VIDEOS[name]['scenes']
    t = 0.0
    for sc in scenes:
        sc['start'] = t; t += sc['dur']
    return scenes, t


def render_frame(name, fmt, scenes, k, total):
    t = k / FPS
    idx = max(j for j, s in enumerate(scenes) if s['start'] <= t + 1e-6)
    sc = scenes[idx]
    prev = scenes[idx - 1] if idx > 0 else None
    nxt = scenes[idx + 1] if idx + 1 < len(scenes) else None
    lt = t - sc['start']
    i = int(round(lt * FPS)); n = int(round(sc['dur'] * FPS))
    L = LAYOUT[fmt]
    frame = np.zeros((L['H'], L['W'], 3), np.uint8)
    RENDER[sc['type']](frame, fmt, sc, lt, sc['dur'], i, n, prev, nxt)
    transitions(frame, fmt, sc, lt, sc['dur'], prev)
    fade_in, fade_out = 0.35, VIDEOS[name].get('fade_out', 0.8)
    a = min(1.0, t / fade_in) if t < fade_in else min(1.0, (total - t) / fade_out)
    if a < 1: frame = (frame * a).astype(np.uint8)
    return frame


def selftest():
    """Sztuczna pinezka na zaszumionym tle ma zostać wykryta i wymazana; duża biała plama nie."""
    rng = np.random.default_rng(0)
    f = np.clip(rng.normal(90, 12, (624, 1120, 3)), 0, 255).astype(np.uint8)
    cv2.rectangle(f, (900, 450), (960, 500), (250, 250, 250), -1)
    cv2.line(f, (300, 340), (800, 300), (240, 240, 240), 1, cv2.LINE_AA)
    cv2.circle(f, (800, 300), 13, (200, 200, 200), 1, cv2.LINE_AA)
    cv2.circle(f, (800, 300), 5, (255, 255, 255), -1, cv2.LINE_AA)
    pins = find_pins(cv2.cvtColor(f, cv2.COLOR_RGB2GRAY).astype(np.float32))
    assert len(pins) == 1 and abs(pins[0][0] - 800) < 2 and abs(pins[0][1] - 300) < 2, pins
    g = depin(f[None])[0]
    assert g[290:311, 790:811].max() < 160 and g[312:320, 600:620].max() < 160, 'pinezka nie wymazana'
    assert g[455:495, 905:955].min() > 240, 'retusz ruszył białą plamę'
    print('selftest ok')


def main():
    if sys.argv[1] == 'test': return selftest()
    name, fmt = sys.argv[1], sys.argv[2]
    scenes, total = timeline(name)
    L = LAYOUT[fmt]
    if len(sys.argv) > 3:
        os.makedirs(os.path.join(HERE, 'out/preview'), exist_ok=True)
        for ts in sys.argv[3].split(','):
            fr = render_frame(name, fmt, scenes, int(round(float(ts) * FPS)), total)
            p = os.path.join(HERE, f'out/preview/{name}_{fmt}_{float(ts):05.2f}.png')
            Image.fromarray(fr).save(p); print(p)
        return
    out = os.path.join(HERE, f'out/{name}_{fmt}_video.mp4')
    enc = subprocess.Popen(['ffmpeg', '-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgb24',
                            '-s', f"{L['W']}x{L['H']}", '-r', str(FPS), '-i', '-',
                            '-c:v', 'libx264', '-preset', 'slow', '-crf', '18', '-maxrate', '10M', '-bufsize', '20M', '-pix_fmt', 'yuv420p',
                            '-movflags', '+faststart', out], stdin=subprocess.PIPE)
    nf = int(round(total * FPS))
    for k in range(nf):
        enc.stdin.write(render_frame(name, fmt, scenes, k, total).tobytes())
        if k % 150 == 0: print(f'{name} {fmt}: {k}/{nf}', flush=True)
    enc.stdin.close(); enc.wait()
    print(out, f'{total:.2f}s')


if __name__ == '__main__':
    main()
