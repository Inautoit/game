"""Banco de sonido del M2 a partir de grabaciones reales de Freesound.

Uso: python3 tools/build-sounds.py <carpeta con los .mp3 (nombre: id_usuario.mp3)>
Sigue el tercer orden del seis en línea (3 explosiones por vuelta), endereza cada
subida o bajada de vueltas a rpm constantes y corta bucles de ciclos completos.
Salida: assets/snd/m2.wav (mono, 16 bit, 32 kHz) y assets/snd/m2.json (posiciones).
"""
import json, os, subprocess, sys
import numpy as np, imageio_ffmpeg
from scipy.signal import butter, sosfiltfilt, savgol_filter, stft
from scipy.ndimage import uniform_filter1d
SR, OUT = 44100, 32000
src, dst = sys.argv[1], os.path.join(os.path.dirname(__file__), '..', 'assets', 'snd')

def load(i, a, b, hp=45):
    r = subprocess.run([imageio_ffmpeg.get_ffmpeg_exe(), '-v', 'fatal', '-ss', str(a), '-t', str(b - a), '-i', f'{src}/{i}.mp3', '-ac', '1', '-ar', str(SR), '-f', 'f32le', '-'], capture_output=True)
    return sosfiltfilt(butter(4, hp, 'hp', fs=SR, output='sos'), np.frombuffer(r.stdout, np.float32).astype(float))

def track(x, f0, n=4096, hop=256, tol=.05, half=.4):
    """Frecuencia del tercer orden en cada muestra, siguiendo la cresta desde f0."""
    f, t, Z = stft(x, SR, nperseg=n, noverlap=n - hop, nfft=16384); S = np.log(abs(Z) + 1e-6); cur, o = f0, []
    for k in range(S.shape[1]):
        c = cur * np.linspace(1 - tol, 1 + tol, 61); s = np.interp(c, f, S[:, k]) + .5 * np.interp(c * 2, f, S[:, k]) + half * np.interp(c * .5, f, S[:, k]) + .3 * np.interp(c * 1.5, f, S[:, k]) - 6 * ((c / cur - 1) / tol) ** 2 * .1
        cur = c[np.argmax(s)]; o.append(cur)
    o = savgol_filter(o, 31, 2); return np.interp(np.arange(len(x)) / SR, t, o)

def flat(x):
    e = np.sqrt(uniform_filter1d(x * x, int(SR * .18))); return x / (e + .02 * e.max())

def loop(x, f, rpm, dur):
    """Bucle a rpm fijas alrededor del instante en que la grabación pasa por ellas."""
    f0 = rpm / 20; ph = np.cumsum(f) / SR; ciclos = max(4, round(dur * f0 / 6)); per = ciclos * 6; xf = max(6, round(per * .28 / 6) * 6)
    c = ph[np.argmin(abs(f - f0))]; a = np.clip(c - (per + xf) / 2, ph[0], max(ph[0], ph[-1] - per - xf)); n = round(per / f0 * OUT); m = round(xf / f0 * OUT)
    q = a + np.arange(n + m) * f0 / OUT; assert q[-1] <= ph[-1] + 1e-6, (rpm, 'tramo corto', q[-1] - ph[-1])
    y = np.interp(np.interp(q, ph, np.arange(len(x))), np.arange(len(x)), x); w = np.linspace(0, 1, m); w = np.sin(w * np.pi / 2)
    z = y[:n].copy(); z[:m] = y[:m] * w + y[n:n + m] * np.sqrt(1 - w * w); return z

bank, info = [], {'sr': OUT, 'on': [], 'off': [], 'exh': [], 'idle': [], 'pop': [], 'bang': []}
def put(kind, y, rpm=0, rms=.16, peak=None):
    y = y * (peak / abs(y).max() if peak else rms / np.sqrt((y * y).mean())); y = np.tanh(y * 1.02) ; at = sum(map(len, bank)); info[kind].append([at, len(y)] + ([rpm] if rpm else [])); bank.append(y)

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
def cut(x, a, d): y = x[a:a + int(d * SR)].copy(); m = int(.003 * SR); y[:m] *= np.linspace(0, 1, m); t = np.arange(len(y)) / SR; y *= np.minimum(1, (d - t) / (d * .6)) * np.exp(-t * 3 / d); return np.interp(np.arange(0, len(y), SR / OUT), np.arange(len(y)), y)
for k in pk:
    nxt = min([j - k for j in range(k + 8, min(len(r), k + 60)) if r[j] > 5] + [60]) * n / SR; put('pop', cut(P, k * n - int(.006 * SR), min(.24, max(.06, nxt - .008))), peak=.9)
G = load('873008_1648170', 4.0, 6.0, 60)
for t, d in ((.17, .11), (.29, .15), (.59, .15), (1.2, .5)): put('bang', cut(G, int(t * SR), d), peak=.95)
a = np.concatenate(bank); pcm = (np.clip(a, -1, 1) * 32767).astype('<i2').tobytes(); os.makedirs(dst, exist_ok=True)
head = b'RIFF' + (36 + len(pcm)).to_bytes(4, 'little') + b'WAVEfmt ' + (16).to_bytes(4, 'little') + b'\1\0\1\0' + OUT.to_bytes(4, 'little') + (OUT * 2).to_bytes(4, 'little') + b'\2\0\x10\0data' + len(pcm).to_bytes(4, 'little')
open(f'{dst}/m2.wav', 'wb').write(head + pcm); json.dump(info, open(f'{dst}/m2.json', 'w')); print('total', round(len(a) / OUT, 1), 's', len(pcm) // 1024, 'KB', {k: len(v) for k, v in info.items() if k != 'sr'})
