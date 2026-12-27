"""Banco de sonido del Hyundai i30 N. No hay grabación libre de un i30 N: el ralentí es de un Hyundai Elantra Sport
(1.6 turbo, Freesound 874840 de loganzsound, CC0) y el resto sale del banco del Golf R con otro escape, más ronco y abierto.

Uso: python3 tools/build-sound-i30n.py <carpeta con 874840_16682330-hq.mp3>
Los bucles se filtran en frecuencia de forma circular, así siguen cerrando sin salto y a las mismas rpm.
Salida: assets/snd/i30n.wav y assets/snd/i30n.json
"""
import json, os, subprocess, sys
import numpy as np, imageio_ffmpeg
D = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'assets', 'snd')
J = json.load(open(f'{D}/golf.json')); SR = J['sr']; W = np.frombuffer(open(f'{D}/golf.wav', 'rb').read()[44:], '<i2') / 32768
bell = lambda f, c, w, db: 10 ** (db / 20 * np.exp(-(np.log2(np.maximum(f, 1) / c) / w) ** 2))
def eq(f): return bell(f, 120, .6, 3) * bell(f, 330, .45, 5) * bell(f, 800, .4, -4) * bell(f, 1900, .6, 7) / (1 + (f / 7000) ** 2) ** .5
def circ(y, rpm):
    f = np.fft.rfftfreq(len(y), 1 / SR); g = eq(f)
    if rpm: h = f / (rpm / 120); k = np.round(h); g = g * np.where((k % 4 != 0) & (k < 24) & (abs(h - k) < .2), 1.8, 1)     # órdenes intermedios más fuertes: ronquera de escape abierto
    z = np.fft.irfft(np.fft.rfft(y) * g, len(y)); return z * np.sqrt((y * y).mean() / (z * z).mean())
def shot(y, v):
    y = np.interp(np.arange(0, len(y) - 1, v), np.arange(len(y)), y); p = 2 * len(y); z = np.fft.irfft(np.fft.rfft(y, p) * eq(np.fft.rfftfreq(p, 1 / SR)), p)[:len(y)]
    m = min(200, len(z) // 5); z[-m:] *= np.linspace(1, 0, m); return z
def idle():
    raw = subprocess.run([imageio_ffmpeg.get_ffmpeg_exe(), '-v', 'fatal', '-ss', '10', '-t', '12', '-i', f'{sys.argv[1]}/874840_16682330-hq.mp3', '-ac', '1', '-ar', str(SR), '-f', 'f32le', '-'], capture_output=True).stdout
    x = np.frombuffer(raw, '<f4').astype(float); F = np.fft.rfft(x); F[np.fft.rfftfreq(len(x), 1 / SR) < 35] = 0; x = np.fft.irfft(F, len(x)); m = SR * 2
    lo, hi = int(SR * .128), int(SR * .143); c = [np.dot(x[:m], x[k:k + m]) for k in range(lo, hi)]; per = lo + int(np.argmax(c)); print('ralentí', round(120 * SR / per), 'rpm')      # dos vueltas de cigüeñal
    n = max(range(per * 14, per * 18, per), key=lambda q: np.dot(x[:m], x[q:q + m])); xf = per * 3; w = np.linspace(0, 1, xf); z = x[:n].copy(); z[:xf] = x[:xf] * np.sqrt(w) + x[n:n + xf] * np.sqrt(1 - w); return z * .16 / np.sqrt((z * z).mean()), round(120 * SR / per)
bank, info, n = [], {'sr': SR}, 0
for k, L in J.items():
    if k == 'sr': continue
    info[k] = []
    if k == 'idle': z, r = idle(); z = np.clip(z, -.98, .98); info[k].append([n, len(z), r]); bank.append(z); n += len(z); continue
    for e in L:
        y = W[e[0]:e[0] + e[1]]; loop = k in ('on', 'off', 'exh', 'idle'); z = circ(y, e[2]) if loop else shot(y, .93 if k == 'brap' else .9)
        if not loop: z = z * min(abs(y).max() / abs(z).max(), 1.35)
        z = np.clip(z, -.98, .98); info[k].append([n, len(z)] + ([e[2]] if loop else [])); bank.append(z); n += len(z)
pcm = (np.concatenate(bank) * 32767).astype('<i2').tobytes()
head = b'RIFF' + (36 + len(pcm)).to_bytes(4, 'little') + b'WAVEfmt ' + (16).to_bytes(4, 'little') + b'\1\0\1\0' + SR.to_bytes(4, 'little') + (SR * 2).to_bytes(4, 'little') + b'\2\0\x10\0data' + len(pcm).to_bytes(4, 'little')
open(f'{D}/i30n.wav', 'wb').write(head + pcm); json.dump(info, open(f'{D}/i30n.json', 'w')); print(len(pcm) // 1024, 'KB', {k: len(v) for k, v in info.items() if k != 'sr'})
