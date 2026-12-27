"""Banco de sonido del Audi R8 V10, todo de dos grabaciones reales de Freesound.

Uso: python3 tools/build-sound-r8.py <carpeta con 429099.mp3 y 457733.mp3>
429099 (ikbenraar, CC BY): pasadas a fondo por el circuito de Zolder; de ahí, el motor con carga.
457733 (Jonas_Jocys, CC BY): micro junto al escape; ralentí, vueltas sostenidas, acelerones y petardazos.
Un V10 da 5 explosiones por vuelta, 2,5 por bancada: se siguen todos los medios órdenes a la vez.
Salida: assets/snd/r8.wav y assets/snd/r8.json
"""
from soundbank import *

Z, J = '429099', '457733'
def seg(i, a, b, pts, m=.07, n=6144, orden=5):
    """Vueltas cerca de un trazo [(segundo, rpm)...], por programación dinámica. Devuelve sonido y frecuencia del quinto orden."""
    x = load(i, a, b, 28); f, t, F = stft(x, SR, nperseg=n, noverlap=n - 256, nfft=32768); S = np.log(abs(F) + 1e-5); S -= uniform_filter1d(S, 121, axis=0); K = np.arange(3, 25); w = np.where(K % 5 == 0, 2., .6)
    g = np.interp(t + a, *zip(*pts)); r = np.linspace(1 - m, 1 + m, 57); c = np.outer(g, r) / 120; j = np.arange(len(t)); s = sum(q * S[np.round(k * c / f[1]).astype(int), j[:, None]] for k, q in zip(K, w)) / w.sum() - np.mean([S[np.round((k + .5) * c / f[1]).astype(int), j[:, None]] for k in K], 0)
    cost, back = s[0], []
    for q in s[1:]: C = cost[None] - 3 / m * abs(r[:, None] - r[None]); back.append(C.argmax(1)); cost = C.max(1) + q
    p = [int(cost.argmax())]
    for q in back[::-1]: p.append(int(q[p[-1]]))
    o = savgol_filter(g * r[p[::-1]], 31, 2); v = np.interp(np.arange(len(x)) / SR, t, o); print(f'{i} {a}-{b} s', 'rpm', *(int(q) for q in v[:: len(v) // 8])); return flat(x), v / 60 * orden
def pureza(y, r):
    q = np.tile(y, 6); P = abs(np.fft.rfft(q * np.hanning(len(q)))) ** 2; f = np.fft.rfftfreq(len(q), 1 / OUT); h = r / 120; m = (f > h * 2) & (f < 1500); return float(P[m & (abs(f / h - np.round(f / h)) < .08)].sum() / P[m].sum())
_put = put
def put(kind, y, r, rms=.16):
    """Realza medios y agudos y satura un poco, para que llegue también en altavoces pequeños."""
    print(f'{kind:4} {r:5} rpm  pureza {pureza(y, r):.2f}  {len(y) / OUT:.2f} s'); f = np.fft.rfftfreq(len(y), 1 / OUT); g = 10 ** ((15 if kind == 'idle' else 12) / 20 / (1 + (480 / np.maximum(f, 1)) ** 2)) / (1 + (45 / np.maximum(f, 1)) ** 4) / (1 + (f / 10000) ** 4); z = np.fft.irfft(np.fft.rfft(y) * g, len(y)); z /= np.sqrt((z * z).mean()); _put(kind, np.tanh(z * .75), r, rms)
def best(segs, r, d):
    """El tramo más limpio que pasa por esas vueltas; si es corto, acorta el bucle."""
    c = []
    for s in segs:
        for q in (d, d * .7, d * .5):
            try: c.append(loop(*s, r, q, 5)); break
            except AssertionError: pass
    return max(c, key=lambda y: pureza(y, r) + .15 * len(y) / OUT)

fijo = [seg(J, 17, 25, ((17, 1917), (18, 1860), (21, 1965), (24, 1910), (25, 2000)), .03), seg(J, 31.8, 36.5, ((31.8, 2520), (33.6, 2795), (36.5, 2795)), .03), seg(J, 41, 46, ((41, 2970), (44, 3244), (46, 3309)), .03), seg(J, 48.3, 53.2, ((48.3, 4110), (52, 4040), (53.2, 4150)), .03)]
gas = [seg(Z, .05, 2.1, ((0, 1230), (1, 1955), (2.1, 2700))), seg(Z, 2.6, 5.3, ((2.5, 1990), (4, 2580), (5.4, 3050))), seg(Z, 24.6, 26.95, ((24.6, 3565), (25.6, 4199), (26.9, 5250))), seg(Z, 27.7, 30.1, ((27.7, 4940), (30.1, 6040))),
       seg(Z, 165.35, 166.8, ((165.3, 2096), (166, 3937), (166.8, 6250))), seg(Z, 167.05, 168.08, ((167, 4569), (168.1, 6100))), seg(Z, 168.3, 169.75, ((168.2, 4778), (169.75, 6070))), seg(Z, 170, 172.3, ((169.9, 4947), (172.3, 6090))), seg(Z, 141.5, 143, ((141.4, 4960), (143, 5830))), seg(Z, 139.3, 139.95, ((139.2, 3530), (139.95, 6200))), seg(Z, 140.25, 141.25, ((140.2, 4780), (141.25, 6430))), seg(Z, 152.9, 156.1, ((152.9, 6215), (156.1, 6800))), seg(Z, 146.2, 148, ((146.2, 6350), (147.5, 7700), (148, 7800)), .05), seg(Z, 150, 152.2, ((150, 7680), (151, 8250), (151.7, 9080), (152.2, 9150)), .05)]
put('on', best(fijo, 1870, 1.), 1870)
for r, d in ((2200, .45), (2700, .5), (3300, .3), (3900, .4), (4500, .45), (5100, .5), (5700, .5), (6300, .7), (7000, .45), (7700, .5), (8400, .4), (9050, .4)): put('on', best(gas, r, d), r)
# acelerones en parado: la caída de vueltas al soltar
cae = [seg(J, 27.95, 29.4, ((27.9, 4400), (28.5, 3547), (29, 2607), (29.4, 2250))), seg(J, 86.95, 88.0, ((86.9, 6700), (87.2, 5096), (87.4, 3996), (87.7, 3133), (88, 2400))), seg(J, 82.7, 83.6, ((82.6, 5329), (82.8, 4849), (83.1, 3821), (83.3, 2923), (83.6, 2400))), seg(J, 81.1, 82, ((81.1, 5173), (81.3, 4241), (81.6, 3342), (81.8, 2469), (82, 2100))), seg(Z, 156.6, 159.4, ((156.6, 6564), (158, 6246), (158.7, 5741), (159.4, 5240)))]
for r, d in ((3000, .22), (3800, .22), (4600, .2), (5400, .3), (6200, .4)): put('off', best(cae, r, d), r)
for r, d in ((1900, 1.), (2700, .9), (3250, .9), (4090, .9)): put('exh', best(fijo, r, d), r)
i = seg(J, 89.8, 98, ((89.8, 860), (91, 832), (93, 805), (98, 775)), .05, 16384); put('idle', loop(*i, 805, 2.2, 5), 805)
# petardazos: los de este mismo coche, uno a uno; los más fuertes, enteros
P = load(J, 57, 84, 70); hf = sosfiltfilt(butter(4, 1500, 'hp', fs=SR, output='sos'), P); n = 221; e = np.sqrt(np.add.reduceat(hf ** 2, np.arange(0, len(hf), n)) / n); q = np.array([e[k] / (np.median(e[max(0, k - 16):k + 1]) + .004) if k else 0 for k in range(len(e))]); pk = []
for k in np.argsort(-q * np.sqrt(e)):
    if all(abs(k - j) > 14 for j in pk) and k < len(e) - 60: pk.append(int(k))
    if len(pk) >= 18: break
sig = lambda k: min([j - k for j in range(k + 8, min(len(q), k + 60)) if q[j] > 5] + [60]) * n / SR
pk = sorted(pk, key=lambda k: -sig(k)); gordos, resto = pk[:4], pk[4:]
for k in resto: _put('pop', cut(P, k * n - int(.006 * SR), min(.24, max(.06, sig(k) - .008))), peak=.9)
for k, d in zip(gordos[::-1], (.13, .16, .18, .29)): print('golpe', round(57 + k * n / SR, 2), 's, limpio', round(sig(k), 2)); _put('bang', cut(P, k * n - int(.006 * SR), min(d, sig(k) - .006)), peak=.95)
save('r8')
