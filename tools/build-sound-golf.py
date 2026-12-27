"""Banco de sonido del Golf R, entero de una sola grabación: una vuelta a Kyalami con el micro junto al escape.

Uso: python3 tools/build-sound-golf.py <carpeta con 268622_2273054.mp3 de Freesound>
El cuatro cilindros se sigue por su segundo orden (2 explosiones por vuelta). Las ráfagas del cambio DSG se recortan tal cual.
Salida: assets/snd/golf.wav y assets/snd/golf.json
"""
from soundbank import *

G = '268622_2273054'; info['brap'] = []
def seg(a, b, f0, **k): x = load(G, a, b); f = track(x, f0, **k); print(f'{a}-{b} s', 'rpm', *(int(v * 30) for v in f[:: len(f) // 8])); return flat(x), f
def guided(a, b, pts, n=8192, m=.05):
    """Retención: el segundo orden apenas asoma, así que se busca cerca de un trazo leído en el espectro."""
    x = load(G, a, b); f, t, Z = stft(x, SR, nperseg=n, noverlap=n - 256, nfft=65536); S = np.log(abs(Z) + 1e-6); S -= S.mean(0); g = np.interp(t + a, *zip(*pts)); r = np.linspace(1 - m, 1 + m, 41); cost, back = np.zeros(41), []
    for k in range(S.shape[1]):
        c = g[k] * r; s = sum(w * np.interp(c * h, f, S[:, k]) for h, w in ((1, 1), (.5, 1), (.25, .5), (1.5, .4), (2, .4))); J = cost[None] - 2 / m * np.abs(r[:, None] - r[None]); back.append(J.argmax(1)); cost = J.max(1) + s
    p = [int(cost.argmax())]
    for q in back[:0:-1]: p.append(int(q[p[-1]]))
    o = savgol_filter(g * r[p[::-1]], 41, 2); f = np.interp(np.arange(len(x)) / SR, t, o); print(f'{a}-{b} s', 'rpm', *(int(v * 30) for v in f[:: len(f) // 8])); return flat(x), f
up = seg(31.5, 41.1, 112); low = guided(467.5, 474.2, ((467.2, 41), (469.3, 63), (471.7, 81), (474.1, 93)), 16384, .14)
decs = [guided(*q) for q in ((59.4, 62.3, ((59.0, 230), (62.4, 122))), (131.5, 134, ((131.2, 204), (134.1, 146))), (424.8, 429.4, ((424.2, 116), (429.8, 79)), 16384, .1), (444.3, 448.2, ((444, 113), (448.4, 82)), 16384, .1), (462.7, 466.8, ((462.4, 97), (463, 88), (465.4, 46), (466.9, 40)), 16384, .14))]
def pureza(y, r):
    """Parte de la energía que cae en múltiplos del medio orden: baja si el viento tapa el motor o el trazo está mal."""
    z = np.tile(y, 6); S = abs(np.fft.rfft(z * np.hanning(len(z)))) ** 2; f = np.fft.rfftfreq(len(z), 1 / OUT); h = r / 120; m = (f > h * .7) & (f < 600); return S[m & (abs(f / h - np.round(f / h)) < .06)].sum() / S[m].sum()
def best(r, d):
    """El tramo de retención más limpio que pasa por esas vueltas."""
    c = [loop(*s, r, d, 2) for s in decs if s[1].min() * 30 < r * 1.04 and s[1].max() * 30 > r * .96]; p = [pureza(y, r) for y in c]; print('retención', r, [round(float(q), 2) for q in p]); return c[int(np.argmax(p))]
for s, r, d in ((low, 1600, .9), (low, 2100, .9), (low, 2650, .9), (up, 3400, .9), (up, 4000, .9), (up, 4700, .9), (up, 5500, .9), (up, 6200, .9), (up, 6800, .7)): y = loop(*s, r, d, 2); print('gas', r, round(float(pureza(y, r)), 2)); put('on', y, r)
for r, d in ((4500, .4), (5000, .45), (5600, .45), (6300, .4)): put('off', best(r, d), r)
for r, d in ((1700, .4), (2400, .4), (3000, .4), (4500, .4)): put('exh', best(r, d), r)
i = load(G, 494, 502, 22); n0 = int(SR * 2.2); lo, hi = int(SR * .135), int(SR * .155); ac = [float(np.dot(i[:n0], i[k:k + n0])) for k in range(lo, hi)]; per = (lo + int(np.argmax(ac))) / SR; print('ralentí', round(120 / per), 'rpm')
k = int(2.1 / per); put('idle', loop(i, np.full(len(i), 4 / per), 120 / per, k * per, 2), round(120 / per))
# ráfagas del DSG en las subidas a fondo: desde el primer estallido hasta el último
for t in (41.27, 87.98, 107.57, 150.89, 155.2, 190.02):
    x = load(G, t - .25, t + .35, 30); n = 220; h = sosfiltfilt(butter(4, 1500, 'hp', fs=SR, output='sos'), x); e = np.sqrt(np.add.reduceat(h * h, np.arange(0, len(x), n))); on = np.where(e > .42 * e.max())[0]; a, b = on[0] * n - int(.003 * SR), on[-1] * n + int(.03 * SR)
    y = x[a:b].copy(); m = int(.022 * SR); y[-m:] *= np.linspace(1, 0, m) ** 2; y[:100] *= np.linspace(0, 1, 100); print('brap', t, round(len(y) / SR, 3), 's'); put('brap', np.interp(np.arange(0, len(y), SR / OUT), np.arange(len(y)), y), peak=1.6)
# petardazos sueltos: los primeros golpes de cada ráfaga, uno a uno
for t in (41.27, 87.98, 107.57, 150.89, 155.2, 190.02):
    x = load(G, t - .25, t + .35, 60); h = np.abs(sosfiltfilt(butter(4, 1500, 'hp', fs=SR, output='sos'), x)); a = int(np.argmax(h > .6 * h.max())); p = int(.0098 * SR)
    for j, d in ((0, .0095), (2, .0195), (5, .029)): y = cut(x, a + j * p - 60, d); put('pop' if d < .025 else 'bang', y, peak=.95)
# cuerpo: los estallidos sueltos del banco del M4 (escapes con petardeo de verdad); los del Golf, muy secos, ponen el chasquido
j = json.load(open(f'{dst}/m4.json')); w = np.frombuffer(open(f'{dst}/m4.wav', 'rb').read()[44:], '<i2') / 32768; info['snap'] = info['pop']; info['pop'] = []; info['bang'] = []
for k in ('pop', 'bang'):
    for a, n in j[k]: info[k].append([sum(map(len, bank)), n]); bank.append(w[a:a + n])
save('golf')
