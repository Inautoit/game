"""Sonidos del mundo: sirena de policía, terraza de bar, campana del reloj y disparo del radar.

Uso: python3 tools/build-sound-mundo.py <carpeta con 744777.mp3, 830808.mp3, 560741.mp3 y 520684.mp3 de Freesound>  (todos CC0)
  744777 Halbwachs: coche de policía de verdad que se acerca con la sirena puesta (bucle de ciclos completos, antes de que pase)
  830808 JORDI77RS: terraza de bar llena, de noche, en Barcelona
  560741 Cinetony: reloj del campanario de un pueblo
  520684 Tonik1105: obturador de una cámara
Salida: assets/snd/mundo.wav y mundo.json, con [inicio, muestras] de cada pieza
"""
from soundbank import *
import wave
RATE = 24000; data, info, pos = [], {'sr': RATE}, 0

def put(k, x, rms=None, peak=.9):
    global pos
    y = np.interp(np.arange(0, len(x), SR / RATE), np.arange(len(x)), x); y = y / np.sqrt(np.mean(y * y)) * rms if rms else y / abs(y).max() * peak
    y = np.tanh(y * 1.02) if abs(y).max() > .97 else y; info[k] = [pos, len(y)]; data.append(y); pos += len(y); print(k, '%.2f s' % (len(y) / RATE), 'pico %.2f' % abs(y).max())

def cinta(x, n, m):                                   # bucle de n muestras con fundido de m
    w = np.sin(np.linspace(0, np.pi / 2, m)); y = x[:n].copy(); y[:m] = x[:m] * w + x[n:n + m] * np.cos(np.linspace(0, np.pi / 2, m)); return y

def tono(x):                                          # envolvente aplanada: el acercamiento lo pone el juego
    e = np.sqrt(uniform_filter1d(x * x, int(SR * .35))); return x / (e + .1 * e.max())
x = load('744777', 4.0, 10.0, 260); x = sosfiltfilt(butter(4, 6500, 'lp', fs=SR, output='sos'), x)
f, t, Z = stft(x, SR, nperseg=2048, noverlap=2048 - 256); P = abs(Z); a = P[(f > 820) & (f < 960)].sum(0) - P[(f > 600) & (f < 740)].sum(0); a = a - a.mean(); c = np.correlate(a, a, 'full')[len(a) - 1:]; dt = t[1]; lo, hi = int(.7 / dt), int(1.8 / dt); T = (lo + np.argmax(c[lo:hi])) * dt
best = None
for q in np.arange(T - .02, T + .02, .0004):          # periodo fino: el que mejor hace coincidir la onda consigo misma, tres ciclos después
    n = int(3 * q * SR); k = int(.25 * SR); v = np.corrcoef(x[k:k + 9000], x[k + n:k + n + 9000])[0, 1]; best = max(best or (v, q), (v, q))
print('sirena: ciclo %.3f s, parecido %.2f' % (best[1], best[0])); n = int(3 * best[1] * SR); put('sirena', cinta(tono(x)[int(.2 * SR):], n, int(.03 * SR)), rms=.24)
x = load('830808', 20, 36, 140); put('terraza', cinta(tono(x) * .5 + x / abs(x).max(), 13 * SR, int(1.5 * SR)), rms=.15)
x = load('560741', 0, 60, 120); e = np.sqrt(uniform_filter1d(x * x, 900)); on = [i for i in range(SR, len(x) - 3 * SR, 220) if e[i] > 2.2 * e[i - 1800] and e[i] > .04]
g = [on[0]] if on else [];
for i in on:
    if i - g[-1] > SR // 3: g.append(i)
d = [(g[i + 1] - g[i], g[i]) for i in range(len(g) - 1)]; L, k = max(d); print('campana en %.2f s, %.2f s limpios' % (k / SR, L / SR)); y = x[k - 1400:k + min(L, int(3.2 * SR)) - 2500]; s = np.arange(len(y)) / SR; y = y * np.minimum(1, s / .004) * np.minimum(1, (s[-1] - s) / (.6 * s[-1])); put('campana', y)
x = load('520684', .3, 1.6, 200); k = int(np.argmax(abs(x))); y = x[max(0, k - 900):k + int(.28 * SR)]; put('foto', y * np.minimum(1, np.arange(len(y))[::-1] / 2000))
y = np.concatenate(data)
with wave.open(os.path.join(dst, 'mundo.wav'), 'wb') as w: w.setnchannels(1); w.setsampwidth(2); w.setframerate(RATE); w.writeframes((np.clip(y, -1, 1) * 32767).astype('<i2').tobytes())
json.dump(info, open(os.path.join(dst, 'mundo.json'), 'w')); print('total %.1f s, %d KB' % (len(y) / RATE, len(y) * 2 // 1024))
