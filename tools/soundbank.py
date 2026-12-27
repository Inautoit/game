"""Piezas comunes para convertir grabaciones de motor en bucles a rpm fijas."""
import json, os, subprocess, sys
import numpy as np, imageio_ffmpeg
from scipy.signal import butter, sosfiltfilt, savgol_filter, stft
from scipy.ndimage import uniform_filter1d
SR, OUT = 44100, 32000
src, dst = sys.argv[1], os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'assets', 'snd')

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

def loop(x, f, rpm, dur, orden=3):
    """Bucle a rpm fijas alrededor del instante en que la grabación pasa por ellas."""
    f0 = rpm / 60 * orden; C = orden * 2; ph = np.cumsum(f) / SR; ciclos = max(4, round(dur * f0 / C)); per = ciclos * C; xf = max(C, round(per * .28 / C) * C)
    c = ph[np.argmin(abs(f - f0))]; a = np.clip(c - (per + xf) / 2, ph[0], max(ph[0], ph[-1] - per - xf)); n = round(per / f0 * OUT); m = round(xf / f0 * OUT)
    q = a + np.arange(n + m) * f0 / OUT; assert q[-1] <= ph[-1] + 1e-6, (rpm, 'tramo corto', q[-1] - ph[-1])
    y = np.interp(np.interp(q, ph, np.arange(len(x))), np.arange(len(x)), x); w = np.linspace(0, 1, m); w = np.sin(w * np.pi / 2)
    z = y[:n].copy(); z[:m] = y[:m] * w + y[n:n + m] * np.sqrt(1 - w * w); return z

bank, info = [], {'sr': OUT, 'on': [], 'off': [], 'exh': [], 'idle': [], 'pop': [], 'bang': []}
def put(kind, y, rpm=0, rms=.16, peak=None):
    y = y * (peak / abs(y).max() if peak else rms / np.sqrt((y * y).mean())); y = np.tanh(y * 1.02) ; at = sum(map(len, bank)); info[kind].append([at, len(y)] + ([rpm] if rpm else [])); bank.append(y)
def cut(x, a, d): y = x[a:a + int(d * SR)].copy(); m = int(.003 * SR); y[:m] *= np.linspace(0, 1, m); t = np.arange(len(y)) / SR; y *= np.minimum(1, (d - t) / (d * .6)) * np.exp(-t * 3 / d); return np.interp(np.arange(0, len(y), SR / OUT), np.arange(len(y)), y)
def save(name):
    """Escribe el banco: <name>.wav y <name>.json"""
    a = np.concatenate(bank); pcm = (np.clip(a, -1, 1) * 32767).astype('<i2').tobytes(); os.makedirs(dst, exist_ok=True)
    head = b'RIFF' + (36 + len(pcm)).to_bytes(4, 'little') + b'WAVEfmt ' + (16).to_bytes(4, 'little') + b'\1\0\1\0' + OUT.to_bytes(4, 'little') + (OUT * 2).to_bytes(4, 'little') + b'\2\0\x10\0data' + len(pcm).to_bytes(4, 'little')
    open(f'{dst}/{name}.wav', 'wb').write(head + pcm); json.dump(info, open(f'{dst}/{name}.json', 'w')); print('total', round(len(a) / OUT, 1), 's', len(pcm) // 1024, 'KB', {k: len(v) for k, v in info.items() if k != 'sr'})
