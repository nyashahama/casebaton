"""Paint CaseBaton's dawn artwork procedurally.

Run with `python3 -I tools/paint.py` from `site/`. It writes the WebP
files in public/art/. Every pixel comes from seeded noise, so the
output is reproducible and owes nothing to any third-party image.
"""
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter

OUT = Path(__file__).resolve().parent.parent / "public" / "art"


def hexrgb(h):
    h = h.lstrip("#")
    return np.array([int(h[i:i + 2], 16) for i in (0, 2, 4)], dtype=np.float32) / 255


def ramp(t, stops):
    """Interpolate colour stops [(pos, '#hex'), ...] over array t."""
    t = np.clip(t, 0, 1)
    pos = np.array([p for p, _ in stops])
    cols = np.stack([hexrgb(c) for _, c in stops])
    out = np.empty(t.shape + (3,), np.float32)
    for ch in range(3):
        out[..., ch] = np.interp(t, pos, cols[:, ch])
    return out


def fbm(rng, w, h, base, octaves, stretch=1.0, gain=0.52):
    total = np.zeros((h, w), np.float32)
    amp, norm = 1.0, 0.0
    for o in range(octaves):
        cell = max(2, base / (2 ** o))
        gw = int(w / (cell * stretch)) + 3
        gh = int(h / cell) + 3
        grid = rng.random((gh, gw)).astype(np.float32)
        img = Image.fromarray((grid * 255).astype(np.uint8)).resize((w, h), Image.BICUBIC)
        total += amp * (np.asarray(img, np.float32) / 255)
        norm += amp
        amp *= gain
    return total / norm


def smooth(a, lo, hi):
    t = np.clip((a - lo) / (hi - lo), 0, 1)
    return t * t * (3 - 2 * t)


def paint(name, seed, w, h, horizon, sun_x, warmth, cloud_band, cloud_amount, building=None):
    rng = np.random.default_rng(seed)
    y = np.linspace(0, 1, h, dtype=np.float32)[:, None] * np.ones((1, w), np.float32)
    x = np.ones((h, 1), np.float32) * np.linspace(0, 1, w, dtype=np.float32)[None, :]

    # Sky: deep slate-teal overhead, warming to apricot at the horizon.
    sky_t = smooth(y / horizon, 0.0, 1.0) ** 1.35
    sky = ramp(sky_t, [
        (0.00, "#1d3340"), (0.30, "#36596a"), (0.58, "#7d97a0"),
        (0.80, "#d9a98c"), (0.93, "#f4c39c"), (1.00, "#ffe2bf"),
    ])

    # Sun glow sitting just under the horizon.
    dx, dy = (x - sun_x) * (w / h), (y - horizon)
    glow = np.exp(-(dx ** 2 * 3.2 + dy ** 2 * 26))
    halo = np.exp(-(dx ** 2 * 0.9 + dy ** 2 * 5.5))
    sky += hexrgb("#ffd2a1") * (glow[..., None] * 0.55 * warmth)
    sky += hexrgb("#f0a37f") * (halo[..., None] * 0.22 * warmth)

    # Clouds: wind-stretched fbm, thresholded into separate banks. The
    # band only thins them toward the zenith and the horizon.
    n = fbm(rng, w, h, base=h * 0.42, octaves=8, stretch=2.4, gain=0.55)
    n = (n - n.mean()) / n.std()
    d = fbm(rng, w, h, base=h * 0.06, octaves=6, stretch=1.8, gain=0.6)
    d = (d - d.mean()) / d.std()
    n = n + d * 0.38
    band_lo, band_hi = cloud_band
    band = smooth(y, band_lo - 0.15, band_lo + 0.05) * (1 - smooth(y, band_hi - 0.05, band_hi + 0.04))
    field = n + (band - 1) * 2.2
    dens = smooth(field, cloud_amount, cloud_amount + 1.1) ** 1.2

    # Light from below: the underside of each bank catches the sun, the
    # tops sit in the cool shadow of the sky above.
    blur = lambda a, r: np.asarray(Image.fromarray((np.clip(a, 0, 1) * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(r)), np.float32) / 255
    soft = blur(dens, h * 0.01)
    shift = max(2, int(h * 0.018))
    lit = np.clip((soft - np.roll(soft, -shift, axis=0)) * 2.2 + 0.22 + d * 0.12, 0, 1)
    lit = blur(lit, h * 0.004)
    sun_side = np.exp(-((x - sun_x) * 1.5) ** 2)
    cloud_shadow = ramp(y / horizon, [(0, "#22343e"), (0.55, "#4f6670"), (1, "#8a7f80")])
    cloud_light = ramp(y / horizon, [(0, "#b9a6a6"), (0.55, "#efb494"), (1, "#ffd6ae")])
    cloud = cloud_shadow * (1 - lit[..., None]) + cloud_light * lit[..., None]
    cloud += hexrgb("#ffc890") * (lit * sun_side)[..., None] * 0.3 * warmth
    cloud *= (0.9 + 0.1 * d)[..., None]
    a = (dens * 0.94)[..., None]
    img = sky * (1 - a) + cloud * a

    # Ground: a long, low plain that drops into the page background.
    ground_t = smooth(y, horizon - 0.002, horizon + 0.004)
    grass = fbm(rng, w, h, base=h * 0.02, octaves=4, stretch=4.0)
    depth = np.clip((y - horizon) / (1 - horizon), 0, 1)
    ground = ramp(depth, [(0, "#6f6a4c"), (0.12, "#3c3f2c"), (0.45, "#16180f"), (1, "#070707")])
    ground *= (0.82 + 0.3 * grass[..., None])
    rim = np.exp(-((y - horizon) / 0.012) ** 2) * (0.5 + 0.5 * np.exp(-((x - sun_x) * 2.2) ** 2))
    ground += hexrgb("#f6b98a") * rim[..., None] * 0.35 * warmth
    img = img * (1 - ground_t[..., None]) + ground * ground_t[..., None]

    # A distant hospital on the horizon, its first theatre lights on.
    # Drawn at 4x and averaged down, so edges and windows stay fine.
    if building is not None:
        bx, scale = building
        k = 4
        unit = h * 0.0075 * scale * k          # one storey, in supersampled px
        hz = int(horizon * h)
        # (left, right, storeys) in storey units: low wing, ward tower,
        # theatre block, service wing. Hospitals read as long and regular.
        blocks = [(-16, -5, 2.0), (-5, 3, 5.0), (3, 14, 3.0), (14, 19, 1.6)]
        left = int(bx * w * k + min(b[0] for b in blocks) * unit) - 4
        right = int(bx * w * k + max(b[1] for b in blocks) * unit) + 4
        top = int(hz * k - 6.2 * unit) - 4
        H, W = hz * k - top + 1, right - left
        sil = np.zeros((H, W), np.float32)
        lit = np.zeros((H, W), np.float32)
        lrng = np.random.default_rng(seed + 1)
        def X(u): return int(bx * w * k + u * unit) - left
        def Y(st): return int(H - 1 - st * unit)
        for x0, x1, storeys in blocks:
            sil[Y(storeys):, X(x0):X(x1)] = 1
            # Window bands: one per storey, a regular grid with a few lit.
            for st in range(int(storeys)):
                r0 = Y(st + 0.62); r1 = Y(st + 0.38)
                c = X(x0) + int(unit * 0.35)
                while c + int(unit * 0.3) < X(x1) - int(unit * 0.2):
                    if lrng.random() < (0.34 if storeys >= 3 else 0.18):
                        lit[r0:r1, c:c + int(unit * 0.3)] = lrng.uniform(0.55, 1.0)
                    c += int(unit * 0.62)
        # Rooftop plant and a mast on the ward tower.
        sil[Y(5.5):Y(5.0), X(-3.5):X(-0.5)] = 1
        sil[Y(6.2):Y(5.5), X(1.6):X(1.75)] = 1
        def down(a):
            a = a[: H - H % k, : W - W % k]
            return a.reshape(a.shape[0] // k, k, a.shape[1] // k, k).mean(axis=(1, 3))
        s_small, l_small = down(sil), down(lit)
        y0, x0p = (top + (H % k)) // k, left // k
        hh, ww = s_small.shape
        S = np.zeros((h, w), np.float32); L = np.zeros((h, w), np.float32)
        S[y0:y0 + hh, x0p:x0p + ww] = s_small
        L[y0:y0 + hh, x0p:x0p + ww] = l_small
        # Distance haze: the silhouette takes some of the glow behind it.
        far = ramp(np.full((h, w), 0.0), [(0, "#2b2924"), (1, "#2b2924")])
        img = img * (1 - S[..., None] * 0.8) + (far * 0.75 + img * 0.25) * S[..., None] * 0.8
        img += hexrgb("#ffc78a") * (blur(L, 1.2) * 1.6 + L).clip(0, 1.1)[..., None] * 0.8

    # Atmosphere, vignette and a fine film grain.
    haze = np.exp(-((y - horizon) / 0.05) ** 2)[..., None]
    img = img * (1 - haze * 0.25) + hexrgb("#f1c6a6") * haze * 0.25 * warmth
    vig = 1 - 0.38 * (((x - 0.5) * 1.25) ** 2 + ((y - 0.45) * 0.9) ** 2)
    img *= vig[..., None]
    img += (rng.standard_normal((h, w, 1)).astype(np.float32) * 0.012)

    out = Image.fromarray((np.clip(img, 0, 1) * 255).astype(np.uint8))
    out = out.filter(ImageFilter.GaussianBlur(0.4))
    OUT.mkdir(parents=True, exist_ok=True)
    out.save(OUT / f"{name}.webp", quality=82, method=6)
    out.resize((w // 2, h // 2), Image.LANCZOS).save(OUT / f"{name}-small.webp", quality=80, method=6)
    print(name, out.size)


if __name__ == "__main__":
    which = sys.argv[1:] or ["dawn", "noon", "dusk"]
    if "dawn" in which:
        paint("dawn", 7, 2560, 1440, horizon=0.74, sun_x=0.62, warmth=1.0, cloud_band=(0.16, 0.64), cloud_amount=-0.6, building=(0.3, 0.9))
    if "noon" in which:
        paint("noon", 21, 2560, 1440, horizon=0.78, sun_x=0.35, warmth=0.7, cloud_band=(0.1, 0.7), cloud_amount=-0.2, building=(0.72, 0.75))
    if "dusk" in which:
        paint("dusk", 42, 1600, 1600, horizon=0.7, sun_x=0.5, warmth=1.25, cloud_band=(0.18, 0.6), cloud_amount=-0.5)
