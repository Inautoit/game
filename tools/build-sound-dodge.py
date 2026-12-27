"""Banco de sonido del Challenger SRT, de una grabación real del coche: arranque, ralentí y acelerones en parado.

Uso: python3 tools/build-sound-dodge.py <carpeta con 760645_9961404-hq.mp3 de Freesound>  (JorisDJN, CC0)
El V8 se sigue por su cuarto orden (4 explosiones por vuelta). En parado no pasa de unas 3100 rpm: por encima se parte de esos
mismos bucles, subidos de vueltas y con el timbre del escape devuelto a su sitio. Los petardeos son los del banco del M4, más graves.
Salida: assets/snd/dodge.wav y assets/snd/dodge.json
"""
from soundbank import *

G = '760645_9961404-hq'
def seg(a, b, f0, n=4096): x = load(G, a, b, 30); f = track(x, f0, n); print(f'{a}-{b} s', 'rpm', *(int(v * 15) for v in f[:: len(f) // 8])); return flat(x), f
sube, baja, medio = seg(105.2, 111.35, 63, 8192), seg(159.4, 165.5, 192), seg(66.5, 71, 162)
def timbre(y):
    """Envolvente del espectro, a media octava."""
    f = np.fft.rfftfreq(len(y), 1 / OUT); S = abs(np.fft.rfft(y)) ** 2; g = np.geomspace(30, 15000, 80); c = np.concatenate([[0], np.cumsum(S)]); e = [np.mean(S[(f > q * .8) & (f < q * 1.25)]) + 1e-9 for q in g]; return lambda h: np.exp(np.interp(np.log(np.maximum(h, 30)), np.log(g), np.log(e)) / 2)
def arriba(y, r0, r, k=.6):
    """El mismo bucle a más vueltas: sube el tono de las explosiones, no del todo el del escape."""
    n = round(len(y) * r0 / r); F = np.fft.rfft(y); z = np.zeros(n // 2 + 1, complex); m = min(len(F), len(z)); z[:m] = F[:m]; f = np.arange(len(z)) * OUT / n; T = timbre(y); z *= (T(f) / T(f * r0 / r)) ** k; z[f > 14000] = 0; return np.fft.irfft(z, n)
_put = put
def put(kind, y, r):
    """Realza medios y agudos y satura un poco: la grabación es casi todo subgrave y en una tableta no se oiría."""
    f = np.fft.rfftfreq(len(y), 1 / OUT); a = 21 if kind == 'idle' else 14; g = 10 ** (a / 20 / (1 + (230 / np.maximum(f, 1)) ** 2)) / (1 + (55 / np.maximum(f, 1)) ** 4) / (1 + (f / 7500) ** 4)
    z = np.fft.irfft(np.fft.rfft(y) * g, len(y)); z /= np.sqrt((z * z).mean()); _put(kind, np.tanh(z * .75), r)
for r, d in ((1050, 1), (1350, .9), (1700, .9), (2150, .8), (2600, .6), (2950, .5)): put('on', loop(*sube, r, d, 4), r)
A, B = loop(*sube, 2950, .5, 4), loop(*sube, 2600, .6, 4)
for r, y, r0 in ((3500, A, 2950), (4200, B, 2600), (5000, A, 2950), (5800, B, 2600), (6400, A, 2950)): put('on', arriba(np.tile(y, 2), r0, r), r)
for r, d in ((1350, .7), (1700, .7), (2150, .7), (2650, .6)): y = loop(*baja, r, d, 4); put('off', y, r)
C = loop(*baja, 2650, .6, 4); D = loop(*medio, 2350, .7, 4)
for r, y, r0 in ((3500, C, 2650), (4500, D, 2350), (5800, C, 2650)): put('off', arriba(np.tile(y, 2), r0, r), r)
for r, d in ((1300, .8), (1900, .8), (2350, .8)): put('exh', loop(*medio, r, d, 4) if r > 1850 else loop(*baja, r, d, 4), r)
put('exh', arriba(np.tile(D, 2), 2350, 4200), 4200)
i = seg(42, 49, 52, 8192); put('idle', loop(*i, 740, 2.2, 4), 740)
j = json.load(open(f'{dst}/m4.json')); w = np.frombuffer(open(f'{dst}/m4.wav', 'rb').read()[44:], '<i2') / 32768
for k, v in (('pop', .8), ('bang', .76)):
    for a, n in j[k]: y = w[a:a + n]; y = np.interp(np.arange(0, n - 1, v), np.arange(n), y); info[k].append([sum(map(len, bank)), len(y)]); bank.append(y)
save('dodge')
