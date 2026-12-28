"""Banco de sonido del Toyota Supra, de una grabación real de un Supra turbo en un banco de potencia.

Uso: python3 tools/build-sound-supra.py <carpeta con 496171.mp3 de Freesound>  (editboy23, CC0)
Tres acelerones de 2200 a 4400 rpm, una tirada larga a fondo de 3600 a más de 8000 y la caída al soltar gas. Seis en línea: 3 explosiones
por vuelta. Sin petardazos: en la grabación no los hay. El soplido de la descarga del turbo (bov) también sale de ella.
Salida: assets/snd/supra.wav y assets/snd/supra.json
"""
from soundbank import *

G = '496171'
bajo = seg(G, .6, 2.5, ((.6, 2200), (.9, 2153), (2.1, 2140), (2.5, 2300)), .05)
s1 = seg(G, 2.6, 4.2, ((2.6, 2230), (3, 2583), (3.3, 2960), (3.6, 3499), (3.9, 4037), (4.2, 4252)), .04, 4096); s2 = seg(G, 5.05, 7.2, ((5.1, 2799), (5.7, 3122), (6.3, 3714), (6.6, 3983), (7.2, 4360)), .04); s3 = seg(G, 8.3, 10.5, ((8.1, 3229), (8.7, 3260), (9.3, 3552), (9.9, 3929), (10.5, 4145)), .04)
sube = seg(G, 11.3, 25.4, ((11.1, 3190), (12.6, 3260), (14.7, 3430), (16.8, 3552), (18, 3630), (19.2, 3750), (20.4, 4145), (21.3, 4575), (22.2, 5167), (22.8, 5706), (23.4, 6460), (24, 7213), (24.6, 7751), (25.5, 8500)), .035, 6144)
cae = seg(G, 25.65, 29.1, ((25.5, 8400), (25.8, 7482), (26.1, 6567), (26.4, 5921), (26.7, 5383), (27, 4898), (27.3, 4306), (27.6, 3875), (27.9, 3445), (28.2, 2906), (28.5, 2422), (28.8, 2110), (29.1, 1850)), .04, 4096); ca2 = seg(G, 4.3, 5.05, ((4.2, 4252), (4.5, 3499), (4.8, 2960), (5.1, 2799)), .05, 4096); ca3 = seg(G, 7.25, 8.05, ((7.2, 4360), (7.5, 3822), (7.8, 3300), (8.1, 3200)), .05, 4096)
def limpia(y, r, k):
    """Baja a k lo que no gira con el motor: el ventilador y los rodillos del banco."""
    f = np.fft.rfftfreq(len(y), 1 / OUT); h = f / (r / 120); d = abs(h - np.round(h)); g = np.where((d < .14) | (len(y) / OUT * r / 120 < 3), 1, k); g = np.where(f > 2500, .55, g); return np.fft.irfft(np.fft.rfft(y) * g, len(y))
_put = put
def put(kind, y, r, rms=.16):
    """Realza medios y agudos y satura un poco, para que llegue también en altavoces pequeños."""
    if kind != 'on' or r < 2500: y = limpia(y, r, .12)
    print(f'{kind:4} {r:5} rpm  pureza {pureza(y, r):.2f}  {len(y) / OUT:.2f} s'); f = np.fft.rfftfreq(len(y), 1 / OUT); g = 10 ** ((15 if kind == 'idle' else 11) / 20 / (1 + (330 / np.maximum(f, 1)) ** 2)) / (1 + (48 / np.maximum(f, 1)) ** 4) / (1 + (f / 8500) ** 4); z = np.fft.irfft(np.fft.rfft(y) * g, len(y)); z /= np.sqrt((z * z).mean()); _put(kind, np.tanh(z * .75), r, rms)
def best(segs, r, d):
    """El tramo más limpio que pasa por esas vueltas; si es corto, acorta el bucle."""
    c = []
    for s in segs:
        for q in (d, d * .7, d * .5):
            try: c.append(loop(*s, r, q)); break
            except AssertionError: pass
    return max(c, key=lambda y: pureza(y, r) + .12 * len(y) / OUT)
B = best([bajo], 2220, 1.6); L = best([bajo], 2220, .9)
for r in (1150, 1600): put('on', arriba(B, 2220, r), r, .11)
put('on', B, 2220, .11)
for r, d in ((2700, .5), (3150, .6), (3650, .9), (4200, .9), (4900, .8), (5600, .7), (6300, .6), (7000, .6)): put('on', best([s1, s2, s3, sube], r, d), r, .12 if r < 3400 else .15)
for r, d in ((2600, .35), (3300, .35), (4100, .35), (5000, .3), (6000, .3), (6900, .3)): put('off', best([cae, ca2, ca3], r, d), r)
for r in (1150, 1600): put('exh', arriba(L, 2220, r), r)
for r, d in ((2220, .9), (3000, .4), (4200, .35)): put('exh', best([bajo] if r < 2500 else [cae], r, d), r)
put('idle', arriba(np.tile(L, 2), 2220, 780), 780)       # el ralentí no se oye limpio: es el tramo de 2200 rpm, bajado de vueltas
T = load(G, 25.5, 26.9, 60); T = sosfiltfilt(butter(4, 1400, 'hp', fs=SR, output='sos'), T); n = int(.7 * SR); y = T[int(.08 * SR):][:n]; t = np.arange(n) / SR; y = y * np.minimum(1, t / .012) * np.exp(-t * 5) * np.minimum(1, (.7 - t) / .15); info['bov'] = []; _put('bov', np.interp(np.arange(0, n, SR / OUT), np.arange(n), y), peak=.9)
save('supra')
