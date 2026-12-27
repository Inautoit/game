"""Prepara las texturas del juego a partir de los originales CC0 de Poly Haven.
Uso: python3 tools/prepare_textures.py <carpeta con los originales>
"""
import sys, math, random, os
import numpy as np
from PIL import Image, ImageEnhance
Image.MAX_IMAGE_PIXELS = None
SRC = sys.argv[1]; OUT = os.path.join(os.path.dirname(__file__), '..', 'assets', 'tex'); os.makedirs(OUT, exist_ok=True)
src = lambda f: Image.open(os.path.join(SRC, f))
def grade(im, sat=1, mul=(1, 1, 1), con=1):
    a = np.asarray(im.convert('RGB')).astype(float) / 255
    g = a.mean(2, keepdims=True); a = g + (a - g) * sat; a = a * np.array(mul); m = a.mean((0, 1)); a = m + (a - m) * con
    return Image.fromarray((np.clip(a, 0, 1) * 255).astype('uint8'))
def save(im, n, q=84, size=None):
    if size: im = im.resize(size, Image.LANCZOS)
    im.convert('RGB').save(f'{OUT}/{n}.jpg', quality=q, optimize=True); print(n, os.path.getsize(f'{OUT}/{n}.jpg') // 1024, 'KB')

# --- terreno: 0 hierba, 1 suelo de bosque, 2 roca, 3 nieve, 4 grava ---
save(grade(src('tx_leafy_grass_diff.jpg'), .95, (.62, .78, .45), 1.05), 'grass')
save(grade(src('tx_forest_ground_04_diff.jpg'), .9, (.72, .74, .6)), 'forest')
save(grade(src('tx_rock_face_03_diff.jpg'), .28, (1.02, 1.0, .98), 1.1), 'rock')
save(grade(src('tx_snow_02_diff.jpg'), .4, (1.28, 1.3, 1.34), .55), 'snow')
save(grade(src('tx_grass_path_2_diff.jpg'), .6, (.86, .84, .8)), 'gravel')
for a, b in (('leafy_grass', 'grass'), ('rock_face_03', 'rock'), ('grass_path_2', 'gravel')): save(src(f'tx_{a}_nor_gl.jpg'), b + '_n', 86)
save(grade(src('tx_asphalt_04_diff.jpg'), .3, (.47, .475, .49), 1.25), 'asphalt', 88)
save(src('tx_asphalt_04_nor_gl.jpg'), 'asphalt_n', 88)
save(grade(src('fir_tree_01__bark_diff.jpg'), .8, (1.5, 1.4, 1.3)), 'bark', 80, (512, 512))

# --- cielos: hemisferio superior y una franja bajo el horizonte ---
for n in ('day', 'sunset', 'night'):
    im = src(f'sky_{n}.jpg').convert('RGB'); w, h = im.size
    im = im.crop((0, 0, w, h * 9 // 16)).resize((4096, 1152), Image.LANCZOS)
    if n == 'night':
        a = np.asarray(im).astype(float); g = a.mean(2, keepdims=True); y = np.linspace(0, 1, a.shape[0])[:, None, None]
        glow = np.clip((y - .45) / .4, 0, 1); a = g + (a - g) * .5; a = a * (1 - glow) + a.mean((0, 1)) * .55 * glow; a *= np.array([.42, .52, .8]); im = Image.fromarray(np.clip(a, 0, 255).astype('uint8'))
    save(im, 'sky_' + n, 86)

# --- ramas de abeto compuestas con las ramitas reales ---
random.seed(4)
def cut(name_d, name_a, box, gain=(1, 1, 1)):
    d = src(name_d).convert('RGB'); a = src(name_a); a = np.asarray(a).astype(float); a = a[..., 0] if a.ndim == 3 else a
    if a.max() > 255: a = a / 257
    b = [int(v * d.size[0] / 230) for v in box]
    d = np.clip(np.asarray(d).astype(float) * np.array(gain), 0, 255); im = Image.fromarray(np.dstack([d, a]).astype('uint8'), 'RGBA').crop(b); return im.crop(im.getchannel('A').point(lambda v: 255 * (v > 40)).getbbox())
G = (.92, .98, .86)
twigs = [cut('fir_tree_01__twig_diff.jpg', 'fir_tree_01__twig_alpha.png', b, G) for b in ((72, 92, 148, 178), (148, 108, 220, 192), (150, 5, 218, 84), (44, 8, 98, 72))]
def paste(c, im, x, y, ang, size):   # im apunta hacia arriba, con la base en (x, y)
    s = size / im.height; im = im.resize((max(1, int(im.width * s)), max(1, int(size))), Image.LANCZOS)
    R = int(math.hypot(im.width, im.height)) + 2; t = Image.new('RGBA', (2 * R, 2 * R)); t.paste(im, (R - im.width // 2, R - im.height)); t = t.rotate(-ang, Image.BICUBIC)
    c.alpha_composite(t, (max(0, int(x - R)), max(0, int(y - R)))) if x - R >= 0 and y - R >= 0 else c.alpha_composite(t.crop((max(0, int(R - x)), max(0, int(R - y)), 2 * R, 2 * R)), (max(0, int(x - R)), max(0, int(y - R))))
def bough(S=1024):                   # rama completa: tronco abajo, punta arriba
    c = Image.new('RGBA', (S, S)); px = np.asarray(c).copy(); w = S / 2
    for y in range(int(S * .06), S): t = y / S; hw = 1 + 6 * t; px[y, int(w - hw):int(w + hw)] = (74, 58, 42, 255)
    c = Image.fromarray(px, 'RGBA'); n = 15
    for i in range(n):
        t = i / (n - 1); y = S * (.97 - .80 * t); L = S * (.40 * (1 - t) ** .75 + .13) * (.7 if i == 0 else 1)
        for sd in (-1, 1): paste(c, random.choice(twigs[:3]), w, y + random.uniform(-10, 10), sd * (62 - 22 * t + random.uniform(-6, 6)), L)
        if i % 2: paste(c, random.choice(twigs), w, y, random.uniform(-14, 14), L * .7)
    paste(c, twigs[0], w, S * .24, 0, S * .22); return c
def bleed(im):                       # extiende el color bajo el alfa para evitar halos
    a = np.asarray(im).astype(float); al = a[..., 3:] / 255; rgb, w = a[..., :3] * al, al.copy()
    out = np.where(al > .5, a[..., :3], 0); acc, aw = rgb, w
    for _ in range(9):
        acc = sum(np.roll(acc, s, x) for s, x in ((1, 0), (-1, 0), (1, 1), (-1, 1))) + acc; aw = sum(np.roll(aw, s, x) for s, x in ((1, 0), (-1, 0), (1, 1), (-1, 1))) + aw
        m = aw.max() or 1; acc, aw = acc / m, aw / m
    mean = rgb.sum((0, 1)) / max(1e-6, w.sum()); f = np.where(aw > 1e-5, acc / np.maximum(aw, 1e-9), mean)
    out = a[..., :3] * al + f * (1 - al); return Image.fromarray(np.dstack([out, a[..., 3]]).clip(0, 255).astype('uint8'), 'RGBA')
def savep(im, n): bleed(im).save(f'{OUT}/{n}.webp', quality=86, exact=True, method=6); print(n, os.path.getsize(f'{OUT}/{n}.webp') // 1024, 'KB')
savep(bough().resize((512, 512), Image.LANCZOS), 'fir')

# --- hojas: cúmulo para árboles de hoja ancha y arbustos ---
leaves = [cut('shrub_03__Diffuse.jpg', 'shrub_03__Alpha.png', b, (.8, .92, .7)) for b in ((6, 70, 72, 142), (64, 26, 108, 82), (100, 88, 130, 134), (6, 150, 60, 212), (118, 138, 176, 206))]
c = Image.new('RGBA', (1024, 1024))
for i in range(230):
    r = 400 * math.sqrt(random.random()); an = random.uniform(0, 6.283); paste(c, ImageEnhance.Brightness(random.choice(leaves)).enhance(.55 + .5 * i / 230), 512 + r * math.cos(an), 530 + r * math.sin(an), random.uniform(0, 360), random.uniform(60, 110))
savep(c.resize((512, 512), Image.LANCZOS), 'leaves')

# --- matas de hierba en una tira de 4 ---
c = Image.new('RGBA', (1024, 256))
for i, b in enumerate(((38, 173, 97, 201), (130, 174, 175, 198), (50, 206, 106, 227), (134, 204, 169, 228))):
    t = cut('grass_medium_01__Diffuse.jpg', 'grass_medium_01__Alpha.png', b, (1.25, 1.45, 1.0)); s = min(250 / t.width, 250 / t.height); t = t.resize((int(t.width * s), int(t.height * s)), Image.LANCZOS); t = t.crop((0, 0, t.width, int(t.height * .95))); c.alpha_composite(t, (i * 256 + 128 - t.width // 2, 256 - t.height))
savep(c, 'tufts')
