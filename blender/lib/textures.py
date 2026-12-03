"""Procedural, seamlessly tiling PBR texture generation (NumPy only).

All arrays are (H, W) or (H, W, C) float32 in 0..1 with row 0 = bottom (v = 0),
matching Blender's image pixel order. Noise is synthesised in the frequency
domain, so every map tiles perfectly without seams.
"""
import os
import numpy as np


def _rng(seed):
    return np.random.default_rng(seed)


def fbm(size, seed, beta=2.0, scale=(1.0, 1.0), low_cut=1.0, high_cut=None):
    """Periodic fractal noise with a 1/f^beta power spectrum.

    scale stretches frequencies per axis (x, y): scale=(1, 0.1) gives vertical streaks.
    """
    rng = _rng(seed)
    white = rng.standard_normal((size, size))
    fy = np.fft.fftfreq(size)[:, None] * size * scale[1]
    fx = np.fft.fftfreq(size)[None, :] * size * scale[0]
    k = np.sqrt(fx * fx + fy * fy)
    k[0, 0] = 1.0
    amp = k ** (-beta / 2.0)
    amp[k < low_cut] = 0.0
    if high_cut is not None:
        amp *= np.exp(-((k / high_cut) ** 2))
    out = np.real(np.fft.ifft2(np.fft.fft2(white) * amp))
    out -= out.min()
    out /= max(out.max(), 1e-8)
    return out.astype(np.float32)


def smoothstep(e0, e1, x):
    t = np.clip((x - e0) / (e1 - e0), 0.0, 1.0)
    return t * t * (3.0 - 2.0 * t)


def scratches(size, seed, count=120, max_len=0.25, angle_jitter=np.pi):
    """Thin wrapped line scratches; returns a 0..1 mask."""
    rng = _rng(seed)
    mask = np.zeros((size, size), np.float32)
    base_angle = rng.uniform(0, np.pi)
    for _ in range(count):
        x0, y0 = rng.uniform(0, size, 2)
        ang = base_angle + rng.uniform(-angle_jitter, angle_jitter) * 0.5
        length = rng.uniform(0.02, max_len) * size
        n = max(int(length * 1.5), 2)
        t = np.linspace(0, 1, n)
        wobble = np.sin(t * rng.uniform(2, 6)) * rng.uniform(0, 3)
        xs = (x0 + np.cos(ang) * length * t - np.sin(ang) * wobble).astype(int) % size
        ys = (y0 + np.sin(ang) * length * t + np.cos(ang) * wobble).astype(int) % size
        strength = rng.uniform(0.3, 1.0)
        np.maximum.at(mask, (ys, xs), strength)
    # Slight blur so scratches survive mip-mapping.
    blur = (mask + np.roll(mask, 1, 0) + np.roll(mask, -1, 0) + np.roll(mask, 1, 1) + np.roll(mask, -1, 1)) / 5
    return np.clip(np.maximum(mask * 0.8, blur), 0, 1)


def speckles(size, seed, density=0.002, radius=2.0):
    """Random small round spots (pebbles, pores) with wrap; returns height-like mask."""
    rng = _rng(seed)
    count = int(size * size * density)
    mask = np.zeros((size, size), np.float32)
    r = int(np.ceil(radius * 2))
    yy, xx = np.mgrid[-r:r + 1, -r:r + 1]
    for _ in range(count):
        cx, cy = rng.integers(0, size, 2)
        rad = rng.uniform(0.5, 1.0) * radius
        blob = np.clip(1 - (xx * xx + yy * yy) / (rad * rad), 0, 1) ** 0.7 * rng.uniform(0.5, 1.0)
        ys = (cy + yy) % size
        xs = (cx + xx) % size
        np.maximum.at(mask, (ys, xs), blob)
    return mask


def normal_from_height(height, strength=2.0):
    """Tangent-space normal map (OpenGL / glTF convention, +Y = +v)."""
    dx = (np.roll(height, -1, 1) - np.roll(height, 1, 1)) * 0.5
    dy = (np.roll(height, -1, 0) - np.roll(height, 1, 0)) * 0.5
    size = height.shape[0]
    s = strength * size / 256.0
    n = np.stack([-dx * s, -dy * s, np.ones_like(height)], -1)
    n /= np.linalg.norm(n, axis=-1, keepdims=True)
    return (n * 0.5 + 0.5).astype(np.float32)


def hex_rgb(h):
    h = h.lstrip('#')
    return np.array([int(h[i:i + 2], 16) / 255.0 for i in (0, 2, 4)], np.float32)


def lerp(a, b, t):
    t = t[..., None] if np.ndim(t) == 2 else t
    return a * (1 - t) + b * t


# --------------------------------------------------------------------------- material recipes
# Each recipe returns dict(color=HxWx3, rough=HxW, metal=HxW, normal=HxWx3).

def weathered_paint(size, seed, paint_hex, rust_amount=0.35, grime_amount=0.5, dust_hex='#a89274',
                    extra_height=None, normal_strength=1.2, gloss=0.0):
    """Industrial enamel weathered by desert exposure: dust film, sun-faded patches,
    sparse chips and rust blooms. Streaks are kept faint so the paint never reads as wood.
    `extra_height` adds formed relief (e.g. cladding ribs) to the normal map."""
    paint = hex_rgb(paint_hex)
    variation = fbm(size, seed + 1, beta=2.6, low_cut=1)
    grime = fbm(size, seed + 2, beta=2.2, scale=(1.0, 0.35), low_cut=1)
    rust_n = fbm(size, seed + 3, beta=1.8, low_cut=3)
    fine = fbm(size, seed + 4, beta=0.8, low_cut=8)
    chips_n = fbm(size, seed + 6, beta=1.2, low_cut=6)
    scr = scratches(size, seed + 5, count=int(size * 0.04)) * 0.6

    rust_mask = smoothstep(1 - rust_amount * 0.42, 1 - rust_amount * 0.3, rust_n * 0.8 + fine * 0.2)
    chips = smoothstep(0.82, 0.86, chips_n * 0.85 + fine * 0.15) * (1 - rust_mask)
    dust_mask = smoothstep(0.3, 0.9, grime) * grime_amount

    col = paint * (0.93 + 0.1 * variation[..., None])
    col = lerp(col, col * 1.08 + 0.03, smoothstep(0.55, 0.9, variation) * 0.5)  # sun-faded
    col = lerp(col, hex_rgb(dust_hex), dust_mask * 0.45)
    rust_col = lerp(hex_rgb('#4e2a16'), hex_rgb('#8a4a22'), fine)
    col = lerp(col, rust_col, rust_mask)
    primer = hex_rgb('#5d5a52')
    col = lerp(col, primer, chips * 0.85)
    bare = hex_rgb('#8e8f8c') * (0.9 + 0.2 * fine[..., None])
    col = lerp(col, bare, scr * (1 - rust_mask))

    rough = 0.48 - gloss + 0.1 * variation + 0.3 * dust_mask
    rough = rough * (1 - rust_mask) + (0.85 + 0.1 * fine) * rust_mask
    rough = rough * (1 - chips) + 0.7 * chips
    rough = rough * (1 - scr) + 0.35 * scr
    metal = np.clip(scr * (1 - rust_mask), 0, 1) * 0.9

    height = 0.35 * fine + 0.6 * rust_mask * (0.5 + fine) - 0.5 * chips - 0.3 * scr + 0.1 * variation
    if extra_height is not None:
        height = height + extra_height
    return dict(color=np.clip(col, 0, 1), rough=np.clip(rough, 0.05, 1), metal=metal,
                normal=normal_from_height(height, normal_strength))


def ribs(size, pitch_px, flat=0.45):
    """Trapezoidal sheet-metal ribs varying along u (columns), constant along v."""
    u = (np.arange(size) % pitch_px) / pitch_px
    tri = np.abs(u - 0.5) * 2
    prof = smoothstep(flat * 0.5, flat * 0.5 + 0.25, 1 - tri)
    return np.repeat(prof[None, :], size, 0).astype(np.float32) * 2.5


def cladding(size, seed, paint_hex='#d9d3c3'):
    """Ribbed, painted steel sheet for portable cabins and shade roofs."""
    return weathered_paint(size, seed, paint_hex, rust_amount=0.12, grime_amount=0.75,
                           extra_height=ribs(size, size // 8), normal_strength=1.6)


def galvanized(size, seed):
    """Hot-dip galvanized steel: spangle mottling, dull zinc, dusty."""
    spangle = fbm(size, seed + 1, beta=0.9, low_cut=12)
    var = fbm(size, seed + 2, beta=2.2, low_cut=2)
    dust = smoothstep(0.45, 0.9, fbm(size, seed + 3, beta=2.0, scale=(1.0, 0.4), low_cut=1))
    col = hex_rgb('#9ea2a3') * (0.85 + 0.18 * spangle[..., None] + 0.08 * var[..., None])
    col = lerp(col, hex_rgb('#a89274'), dust * 0.35)
    rough = 0.42 + 0.18 * spangle + 0.25 * dust
    metal = 0.85 - 0.4 * dust
    height = 0.2 * spangle + 0.1 * var
    return dict(color=np.clip(col, 0, 1), rough=np.clip(rough, 0, 1), metal=np.clip(metal, 0, 1),
                normal=normal_from_height(height, 0.5))


def dark_steel(size, seed):
    var = fbm(size, seed + 1, beta=2.2, low_cut=2)
    oil = smoothstep(0.55, 0.85, fbm(size, seed + 2, beta=2.6, low_cut=1))
    fine = fbm(size, seed + 3, beta=0.6, low_cut=16)
    brushed = fbm(size, seed + 4, beta=1.0, scale=(0.05, 1.0), low_cut=4)
    col = hex_rgb('#55575a') * (0.85 + 0.25 * var[..., None])
    col = lerp(col, hex_rgb('#2a2824'), oil * 0.45)
    rough = 0.42 + 0.15 * var + 0.1 * brushed - 0.25 * oil
    metal = np.full_like(var, 0.92)
    height = 0.3 * fine + 0.3 * brushed
    return dict(color=np.clip(col, 0, 1), rough=np.clip(rough, 0.05, 1), metal=metal,
                normal=normal_from_height(height, 0.6))


def concrete(size, seed):
    var = fbm(size, seed + 1, beta=2.2, low_cut=2)
    stain = smoothstep(0.5, 0.95, fbm(size, seed + 2, beta=2.4, low_cut=1))
    fine = fbm(size, seed + 3, beta=0.5, low_cut=24)
    pores = speckles(size, seed + 4, density=0.0025, radius=1.6)
    col = hex_rgb('#b2a998') * (0.85 + 0.25 * var[..., None]) * (0.92 + 0.12 * fine[..., None])
    col = lerp(col, hex_rgb('#6f6559'), stain * 0.55)
    col = col * (1 - 0.35 * pores[..., None])
    rough = 0.82 + 0.12 * fine - 0.1 * stain
    metal = np.zeros_like(var)
    height = 0.5 * fine + 0.2 * var - 0.8 * pores
    return dict(color=np.clip(col, 0, 1), rough=np.clip(rough, 0, 1), metal=metal,
                normal=normal_from_height(height, 1.5))


def desert_sand(size, seed):
    """Kuwait-style pale sand with fine grit, ripples and scattered small pebbles."""
    macro = fbm(size, seed + 1, beta=2.6, low_cut=1)
    mid = fbm(size, seed + 2, beta=1.6, low_cut=4)
    grit = fbm(size, seed + 3, beta=0.2, low_cut=64)
    ripples_n = fbm(size, seed + 4, beta=1.2, scale=(0.15, 1.0), low_cut=6, high_cut=60)
    dark_peb = speckles(size, seed + 5, density=0.0012, radius=1.5)
    light_peb = speckles(size, seed + 6, density=0.0009, radius=1.9)
    col = lerp(hex_rgb('#c2a57a'), hex_rgb('#e6d4b2'), macro * 0.6 + mid * 0.4)
    col = col * (0.86 + 0.26 * grit[..., None])
    col = lerp(col, col * np.array([1.06, 1.02, 0.96]), smoothstep(0.4, 0.8, ripples_n))
    col = lerp(col, lerp(hex_rgb('#7d6a52'), hex_rgb('#9c8466'), mid), smoothstep(0.2, 0.7, dark_peb) * 0.75)
    col = lerp(col, hex_rgb('#efe4cf'), smoothstep(0.2, 0.7, light_peb) * 0.6)
    rough = 0.92 + 0.06 * grit
    height = 0.7 * ripples_n + 0.3 * grit + 0.8 * dark_peb + 0.6 * light_peb + 0.2 * mid
    return dict(color=np.clip(col, 0, 1), rough=np.clip(rough, 0, 1), metal=np.zeros_like(macro),
                normal=normal_from_height(height, 1.4))


def compacted_gravel(size, seed):
    """Caliche/gravel for the well pad and access road."""
    macro = fbm(size, seed + 1, beta=2.4, low_cut=1)
    grit = fbm(size, seed + 2, beta=0.3, low_cut=48)
    stones = speckles(size, seed + 3, density=0.0022, radius=2.6)
    small = speckles(size, seed + 4, density=0.005, radius=1.2)
    col = lerp(hex_rgb('#b7a181'), hex_rgb('#d0bc98'), macro)
    col = col * (0.92 + 0.12 * grit[..., None])
    stone_col = lerp(hex_rgb('#8a7a64'), hex_rgb('#d8ccb6'), fbm(size, seed + 5, beta=0.1, low_cut=40))
    col = lerp(col, stone_col, smoothstep(0.15, 0.5, np.maximum(stones, small * 0.7)) * 0.8)
    rough = 0.9 + 0.06 * grit
    height = 0.25 * grit + 0.8 * stones + 0.35 * small + 0.2 * macro
    return dict(color=np.clip(col, 0, 1), rough=np.clip(rough, 0, 1), metal=np.zeros_like(macro),
                normal=normal_from_height(height, 1.0))


# --------------------------------------------------------------------------- image IO

def to_blender_image(name, rgb, colorspace='sRGB'):
    import bpy
    h, w = rgb.shape[:2]
    img = bpy.data.images.get(name)
    if img is not None:
        bpy.data.images.remove(img)
    img = bpy.data.images.new(name, w, h, alpha=False)
    # Must precede the pixel write: changing colorspace regenerates the buffer.
    img.colorspace_settings.name = colorspace
    rgba = np.ones((h, w, 4), np.float32)
    rgba[..., :3] = rgb if rgb.ndim == 3 else rgb[..., None]
    img.pixels.foreach_set(rgba.ravel())
    img.update()
    return img


def save_image(img, path, file_format='PNG', quality=92):
    """Write the raw pixel buffer (no view transform) and relink the image to the file."""
    os.makedirs(os.path.dirname(path), exist_ok=True)
    img.filepath_raw = path
    img.file_format = file_format
    img.save(filepath=path, quality=quality)
    img.filepath = path
    img.source = 'FILE'
    img.reload()
    return img


def downsample(img, f):
    """Box-filter by an integer factor (keeps tiling: sizes are powers of two)."""
    if f <= 1:
        return img
    h, w = img.shape[:2]
    return img.reshape(h // f, f, w // f, f, *img.shape[2:]).mean(axis=(1, 3)).astype(np.float32)


def downsample_normal(nmap, f):
    if f <= 1:
        return nmap
    n = downsample(nmap * 2.0 - 1.0, f)
    n /= np.maximum(np.linalg.norm(n, axis=-1, keepdims=True), 1e-6)
    return (n * 0.5 + 0.5).astype(np.float32)


def orm(tex):
    """glTF metallicRoughness packing: R = occlusion (1), G = roughness, B = metallic."""
    return np.stack([np.ones_like(tex['rough']), tex['rough'], tex['metal']], -1)
