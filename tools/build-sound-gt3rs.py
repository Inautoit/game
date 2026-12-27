"""Banco de sonido del Porsche 911 GT3 RS, de dos grabaciones reales de 911 (bóxer de seis cilindros).

Uso: python3 tools/build-sound-gt3rs.py <carpeta con los mp3 de Freesound 772802 y 148780>
772802 (jerry.berumen, CC BY): por fuera, ralentí y acelerones hasta unas 3300 rpm. 148780 (mrpeet, CC BY-NC): Carrera S de 2011 a fondo
en autopista, por dentro, de 2900 a 7450 rpm; se ecualiza para que suene como la de fuera. De ahí a 8800 se extiende con esos mismos bucles.
Sin petardazos ni golpe al cambiar: en las grabaciones no los hay. Salida: assets/snd/gt3rs.wav y assets/snd/gt3rs.json
"""
from soundbank import *

F, A = '772802', '148780'
def seg(i, a, b, f0, n=4096, **k): x = load(i, a, b, 25); f = track(x, f0, n, **k); print(f'{i} {a}-{b} s', 'rpm', *(int(v * 20) for v in f[:: len(f) // 8])); return flat(x), f
sube, medio, baja = seg(F, 27, 29.85, 35, 8192), seg(F, 31.6, 35.1, 77, 8192), seg(F, 39.4, 40.95, 158)
a1, a2, a3 = seg(A, .3, 4.1, 150, 8192), seg(A, 21.35, 25.45, 275, 8192), seg(A, 18.6, 21.1, 270, 8192)
def timbre(y, w=1.25):
    """Envolvente del espectro."""
    f = np.fft.rfftfreq(len(y), 1 / OUT); P = abs(np.fft.rfft(y)) ** 2; q = np.geomspace(30, 15000, 80); e = [np.mean(P[(f > v / w) & (f < v * w)]) + 1e-9 for v in q]; return lambda h: np.exp(np.interp(np.log(np.maximum(h, 1)), np.log(q), np.log(np.sqrt(e))))
def arriba(y, r0, r, k=.6):
    """El mismo bucle a más vueltas: sube el tono de las explosiones, no del todo el del escape."""
    n = round(len(y) * r0 / r); Y = np.fft.rfft(y); z = np.zeros(n // 2 + 1, complex); m = min(len(Y), len(z)); z[:m] = Y[:m]; f = np.arange(len(z)) * OUT / n; T = timbre(y); z *= (T(f) / T(f * r0 / r)) ** k; z[f > 14000] = 0; return np.fft.irfft(z, n)
E1, E2 = timbre(loop(*sube, 3100, .4), 1.6), timbre(loop(*a1, 3200, .6), 1.6)
def fuera(y):
    """La grabación de dentro, con el color de la de fuera (a lo sumo 15 dB por banda)."""
    f = np.fft.rfftfreq(len(y), 1 / OUT); g = 20 * np.log10(E1(f) / E2(f)); g -= np.interp(400, f, g); return np.fft.irfft(np.fft.rfft(y) * 10 ** (np.clip(g, -15, 15) / 20), len(y))
_put = put
def put(kind, y, r):
    """Realza medios y agudos y satura un poco, para que llegue también en altavoces pequeños."""
    f = np.fft.rfftfreq(len(y), 1 / OUT); g = 10 ** ((14 if kind == 'idle' else 9) / 20 / (1 + (260 / np.maximum(f, 1)) ** 2)) / (1 + (50 / np.maximum(f, 1)) ** 4) / (1 + (f / 9000) ** 4)
    z = np.fft.irfft(np.fft.rfft(y) * g, len(y)); z /= np.sqrt((z * z).mean()); _put(kind, np.tanh(z * .75), r, .1 if kind == 'on' and 3400 < r < 4800 else .16)      # el tramo medio, más bajo: destaca de más
def auto(s, r, d): return fuera(loop(*s, r, d))
for r, d in ((1000, .6), (1300, .5)): put('on', loop(*sube, r, d), r)
for r, d in ((1600, .7), (2000, 1.), (2500, .5)): put('on', loop(*medio, r, d), r)
put('on', loop(*sube, 3050, .45), 3050)
for r, d in ((3500, .8), (4100, .6)): put('on', auto(a1, r, d), r)
put('on', arriba(np.tile(auto(a1, 4100, .6), 2), 4100, 4750), 4750); put('on', auto(a3, 5450, .4), 5450)
for r, d in ((6000, .7), (6600, .8), (7250, .8)): put('on', auto(a2, r, d), r)
X, Y = auto(a2, 7250, .8), auto(a2, 6900, .8); put('on', arriba(np.tile(X, 2), 7250, 7950), 7950); put('on', arriba(np.tile(Y, 2), 6900, 8700), 8700)
for r, d in ((1300, .3), (1700, .35), (2200, .35), (2800, .35)): put('off', loop(*baja, r, d), r)
C, D = loop(*baja, 2800, .35), loop(*baja, 2400, .35)
for r, y, r0 in ((3700, C, 2800), (4900, D, 2400), (6300, C, 2800), (8000, D, 2400)): put('off', arriba(np.tile(y, 3), r0, r), r)
for r, d in ((1300, .5), (1900, .8), (2600, .4)): put('exh', loop(*(sube if r < 1500 else medio), r, d), r)
put('exh', arriba(np.tile(loop(*medio, 2600, .4), 3), 2600, 4300), 4300); put('exh', arriba(np.tile(X, 2), 7250, 7000), 7000)
i = seg(F, 3, 8.6, 35, 8192); put('idle', loop(*i, 700, 2.2), 700)
save('gt3rs')
