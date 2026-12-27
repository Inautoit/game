"""Banco de sonido del BMW M4 a partir de grabaciones reales de Freesound.

Uso: python3 tools/build-sound-m4.py <carpeta con los .mp3 (nombre: id_usuario.mp3)>
Sigue el tercer orden del seis en línea (3 explosiones por vuelta), endereza cada
subida o bajada de vueltas a rpm constantes y corta bucles de ciclos completos.
Salida: assets/snd/m4.wav (mono, 16 bit, 32 kHz) y assets/snd/m4.json (posiciones).
"""
from soundbank import *

M3 = '415276_754558'; M4 = '335345_3157579'
low = load(M3, 66.4, 69.35); mid = load(M3, 70.1, 78.0); top = load(M3, 78.0, 84.0); dec, de2 = load(M3, 88.8, 92.3), load(M3, 15.75, 19.75)
fl, fm, ft, fd = track(low, 98), track(mid, 112), track(top, 165), track(dec, 362, tol=.02, half=1.4)
f2 = track(de2, 290, tol=.03)
for n, f in (('baja', fl), ('media', fm), ('alta', ft), ('retención', fd), ('retención 2', f2)): print(n, 'rpm', *(int(v * 20) for v in f[:: len(f) // 7]))
L, M, T, D, D2 = map(flat, (low, mid, top, dec, de2))
for x, f, r, d in ((L, fl, 2150, .8), (M, fm, 2700, 1.5), (M, fm, 3200, 1.5), (T, ft, 3900, .8), (T, ft, 4700, .9), (T, ft, 5600, .9), (T, ft, 6400, .9), (T, ft, 7100, .8)): put('on', loop(x, f, r, d), r)
for x, f, r, d in ((D2, f2, 4300, .8), (D2, f2, 5000, .9), (D2, f2, 5600, .8), (D, fd, 6300, .8), (D, fd, 6900, .6)): put('off', loop(x, f, r, d), r)
# escape del S55: caída de vueltas de los acelerones en parado
ex = load(M4, 184.12, 186.15, 35); fe = track(ex, 278, 4096, 128, .035, 1); print('escape', *(int(v * 20) for v in fe[:: len(fe) // 7])); E = flat(ex)
for r in (2000, 2900, 4000, 5000): put('exh', loop(E, fe, r, .26), r)
# ralentí del S55
i = load(M4, 194.6, 198.6, 30); n0 = int(SR * 2.2); ac = [float(np.dot(i[:n0], i[k:k + n0])) for k in range(int(SR * .13), int(SR * .19))]; per = int(SR * .13) + int(np.argmax(ac)); print('ciclo de ralentí', round(per / SR, 4), 's ->', round(120 / per * SR), 'rpm')
per = per / SR; k = int(2.1 / per); put('idle', loop(i, np.full(len(i), 6 / per), 120 / per, k * per), round(120 / per))
# petardazos sueltos y golpes largos
P = load('457733_1900571', 57, 84, 70); hf = sosfiltfilt(butter(4, 1500, 'hp', fs=SR, output='sos'), P); n = 221; e = np.sqrt(np.add.reduceat(hf ** 2, np.arange(0, len(hf), n)) / n)
r = np.array([e[k] / (np.median(e[max(0, k - 16):k + 1]) + .004) if k else 0 for k in range(len(e))]); pk = []
for k in np.argsort(-r * np.sqrt(e)):
    if all(abs(k - j) > 14 for j in pk) and k < len(e) - 60: pk.append(int(k))
    if len(pk) >= 14: break
for k in pk:
    nxt = min([j - k for j in range(k + 8, min(len(r), k + 60)) if r[j] > 5] + [60]) * n / SR; put('pop', cut(P, k * n - int(.006 * SR), min(.24, max(.06, nxt - .008))), peak=.9)
G = load('873008_1648170', 4.0, 6.0, 60)
for t, d in ((.17, .11), (.29, .15), (.59, .15), (1.2, .5)): put('bang', cut(G, int(t * SR), d), peak=.95)
save('m4')
