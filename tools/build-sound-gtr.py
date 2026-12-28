"""Banco de sonido del Nissan GT-R. NO es un GT-R: no hay grabación libre de su motor. Es un V6 real de 3,2 litros a 60 grados, como el suyo.

Uso: python3 tools/build-sound-gtr.py <carpeta con 754775.mp3 y 754776.mp3 de Freesound>  (EvanBoyerman, CC BY)
Micro sobre el escape: a fondo hasta 5150 rpm con sus cambios, y por ciudad. De ahí a 7000 se extiende con esos mismos bucles. El V6 biturbo
del GT-R suena más grave y más tapado de agudos por los turbos: se ecualiza hacia ahí. Sin petardazos: en las grabaciones no los hay.
Salida: assets/snd/gtr.wav y assets/snd/gtr.json
"""
from soundbank import *

F, C = '754775', '754776'
a0 = seg(F, 1.2, 6.9, ((1, 1508), (2.5, 1724), (4.5, 2195), (6.5, 2609), (7, 2720)), .06); a1 = seg(F, 7.1, 11.3, ((7, 3431), (8, 3845), (9, 4316), (10, 4786), (11, 5144), (11.4, 5200)), .06); a2 = seg(F, 11.65, 15.8, ((11.5, 3618), (13, 3907), (15.5, 4321), (16, 4400)), .06); a3 = seg(F, 16.3, 22.3, ((16, 3005), (17, 3048), (19, 3170), (21, 3298), (22.4, 3360)), .05)
c1 = seg(C, 1., 3.8, ((1, 1452), (2, 1888), (3, 2291), (3.8, 2560)), .06); r1 = seg(F, 25.1, 26.8, ((25, 2461), (25.5, 2359), (26, 2291), (27, 2300)), .05); r2 = seg(C, 7.4, 9., ((7.3, 2376), (7.6, 2130), (8, 1830), (9, 1800)), .06); c2 = seg(C, 11., 13.9, ((11, 1531), (12, 1508), (14, 1590)), .05)
_put = put
def put(kind, y, r, rms=.16):
    """Más cuerpo entre 90 y 260 Hz y menos agudos, como un biturbo; y saturación suave para altavoces pequeños."""
    print(f'{kind:4} {r:5} rpm  pureza {pureza(y, r):.2f}  {len(y) / OUT:.2f} s'); f = np.fft.rfftfreq(len(y), 1 / OUT); h = np.maximum(f, 1); g = 10 ** ((13 if kind == 'idle' else 9) / 20 / (1 + (300 / h) ** 2)) * 10 ** (4 / 20 * np.exp(-np.log(h / 155) ** 2 / .35)) / (1 + (48 / h) ** 4) / (1 + (f / 5200) ** 2); z = np.fft.irfft(np.fft.rfft(y) * g, len(y)); z /= np.sqrt((z * z).mean()); _put(kind, np.tanh(z * .85), r, rms)
def best(segs, r, d):
    """El tramo más limpio que pasa por esas vueltas; si es corto, acorta el bucle."""
    c = []
    for s in segs:
        for q in (d, d * .7, d * .5):
            try: c.append(loop(*s, r, q)); break
            except AssertionError: pass
    return max(c, key=lambda y: pureza(y, r) + .12 * len(y) / OUT)
Q = best([c2], 1530, 1.2); put('on', arriba(Q, 1530, 1100), 1100)
for r, d in ((1600, .9), (2000, .9), (2500, .9), (3150, 1.4), (3700, .8), (4200, .9), (4700, .8), (5050, .6)): put('on', best([a0, a1, a2, a3, c1], r, d), r)
X, Y, V = best([a1], 5000, .7), best([a1], 4700, .8), best([a1], 4400, .8)
for r, y, r0 in ((5600, X, 5000), (6200, Y, 4700), (6900, V, 4400)): put('on', arriba(np.tile(y, 2), r0, r), r)
A, B = best([r1], 2320, .9), best([r2], 1810, .5); put('off', B, 1810); put('off', A, 2320)
for r, y, r0 in ((3000, A, 2320), (3900, B, 1810), (5000, A, 2320), (6500, B, 1810)): put('off', arriba(np.tile(y, 3), r0, r), r)
put('exh', arriba(Q, 1530, 1100), 1100); put('exh', Q, 1530); put('exh', A, 2320); put('exh', arriba(np.tile(A, 2), 2320, 3400), 3400); put('exh', best([a2], 4000, .8), 4000); put('idle', arriba(np.tile(Q, 2), 1530, 760), 760)
save('gtr')
