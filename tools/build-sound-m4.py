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
# ralentí del S55
i = load(M4, 20.5, 31.5, 30); m = int(SR * .5); I = np.fft.rfft(i, 2 ** 20); best = (-1,)
for s in range(int(SR * .2), int(SR * 5), int(SR * .05)):      # la unión, donde la onda más se parece a sí misma
    h = i[s:s + m]; c = np.fft.irfft(I * np.conj(np.fft.rfft(h, 2 ** 20)))[s + int(4.2 * SR):min(s + int(6 * SR), len(i) - m)]; q = c / (np.linalg.norm(h) ** 2); k = int(q.argmax()); best = max(best, (q[k], s, k + int(4.2 * SR)))
c, s, n = best; c = min(c, 1); w = np.linspace(0, 1, m); w = w * w * (3 - 2 * w); R = i[s:s + n].copy(); R[:m] = (i[s:s + m] * w + i[s + n:s + n + m] * (1 - w)) / np.sqrt(w * w + (1 - w) ** 2 + 2 * c * w * (1 - w))
f = np.fft.rfftfreq(len(R), 1 / SR); P = abs(np.fft.rfft(R)); g = np.arange(29, 56, .05); f3 = g[np.argmax([sum(P[abs(f - v * o) < .35].max() for o in (1, 2, 2.5, 3, 3.5)) for v in g])]; rpm = round(f3 * 20); print('ralentí %.2f s, unión %.2f, %d rpm' % (n / SR, c, rpm))
R = np.interp(np.arange(round(n * OUT / SR)) * SR / OUT, np.arange(n), R); put('idle', R, rpm); TR = timbre(R)
def hacia(y, k):
    """Acerca el timbre al del ralentí (k de 0 a 1), para que al caer de vueltas no salte de un escape a otro ni retumbe."""
    y = y / np.sqrt((y * y).mean()); f = np.fft.rfftfreq(len(y), 1 / OUT); T = timbre(y); g = TR(f) / T(f); g /= np.exp(np.mean(np.log(g[(f > 60) & (f < 3000)]))); g = np.clip(g ** k, .16, 5) / (1 + (42 / np.maximum(f, 1)) ** 4); return np.fft.irfft(np.fft.rfft(y) * g, len(y))

sal = seg(M3, 1.35, 2.25, ((1.3, 1720), (1.8, 1850), (2.2, 2150)), .06, 6144); B = loop(L, fl, 2150, .8)
for r in (1050, 1400): put('on', hacia(arriba(np.tile(B, 2), 2150, r), .75 if r < 1200 else .6), r, .15)
try: put('on', hacia(loop(*sal, 1800, .5), .45), 1800)
except AssertionError as e: print('salida', e); put('on', arriba(B, 2150, 1750), 1750)
for x, f, r, d in ((L, fl, 2150, .8), (M, fm, 2700, 1.5), (M, fm, 3200, 1.5), (T, ft, 3900, .8), (T, ft, 4700, .9), (T, ft, 5600, .9), (T, ft, 6400, .9), (T, ft, 7100, .8)): put('on', loop(x, f, r, d), r)
for x, f, r, d in ((D2, f2, 4300, .8), (D2, f2, 5000, .9), (D2, f2, 5600, .8), (D, fd, 6300, .8), (D, fd, 6900, .6)): put('off', loop(x, f, r, d), r)
# bajas vueltas: caídas largas del mismo M3, en parado con el escape cerca (57 y 61 s) y rodando en retención (20 s); y el arranque desde parado
ca = [seg(M3, 57.1, 59.15, ((57, 3750), (57.6, 2950), (58.2, 2250), (58.7, 1750), (59.2, 1300)), .07, 6144), seg(M3, 61.35, 63.95, ((61.3, 3500), (62, 2600), (62.6, 1950), (63.2, 1350), (63.9, 800)), .07, 6144), seg(M3, 20.4, 27.5, ((20.4, 3300), (22, 3000), (24, 2680), (26, 2300), (27.5, 2050)), .05)]
ex = load(M4, 184.12, 186.15, 35); fe = track(ex, 278, 4096, 128, .035, 1); print('escape', *(int(v * 20) for v in fe[:: len(fe) // 7])); E = flat(ex)
def mejor(segs, r, d):
    c = []
    for s in segs:
        for q in (d, d * .75, d * .5, d * .35):
            try: y = loop(*s, r, q); c.append((pureza(y, r) + .15 * len(y) / OUT, y)); break
            except AssertionError: pass
    y = max(c, key=lambda v: v[0])[1]; print(r, 'rpm  pureza %.2f  %.2f s' % (pureza(y, r), len(y) / OUT)); return y
for r, d in ((900, .7), (1200, .7), (1550, .8), (2000, .9), (2550, .9), (3200, .9)): put('exh', hacia(mejor(ca, r, d), {900: .85, 1200: .7, 1550: .55, 2000: .4, 2550: .2}.get(r, 0)), r, .15)
for r in (4000, 5000): put('exh', loop(E, fe, r, .42), r)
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
