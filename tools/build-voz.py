"""Voz del agente del control. Voz inventada por ordenador (no imita a nadie) con Qwen3-TTS (Apache 2.0).

tools/voz/escena.wav es la toma elegida, de Qwen3-TTS-12Hz-1.7B-VoiceDesign, con todo el diálogo seguido; aquí solo se corta por frases.
pasa.wav, multas.wav y eh.wav salen de Qwen3-TTS-12Hz-1.7B-Base usando esa toma como referencia, para que sea la misma voz.
Uso: python3 tools/build-voz.py   ->   assets/snd/voz.wav y voz.json, con [inicio, muestras] de cada frase
"""
import json, os, wave
import numpy as np
import soundfile as sf
A = os.path.dirname(os.path.abspath(__file__)); D = os.path.join(A, 'voz'); dst = os.path.join(A, '..', 'assets', 'snd')
C = {'alto': (1.02, 3.05), 'buenas': (3.60, 8.72), 'suspension': (9.24, 14.10), 'escape': (14.46, 17.78), 'papeles': (18.70, 21.20), 'regla': (21.52, 25.60), 'sigue': (26.30, 29.72)}      # segundos dentro de la toma
y, SR = sf.read(os.path.join(D, 'escena.wav')); ref = np.sqrt(np.mean(y[abs(y) > .02] ** 2)); G = .92 / abs(y).max(); info, out, pos = {'sr': SR}, [], 0
def add(k, x):
    global pos
    x = x.copy(); n = int(SR * .02); x[:n] *= np.linspace(0, 1, n); x[-n * 2:] *= np.linspace(1, 0, n * 2); info[k] = [pos, len(x)]; pos += len(x); out.append(x); print(k, '%.2f s' % (len(x) / SR), 'pico %.2f' % abs(x).max())
for k, (a, b) in C.items(): add(k, y[int(a * SR):int(b * SR)] * G)
for k, v in (('pasa', 1), ('multas', 1), ('eh', 1.25)):
    x, q = sf.read(os.path.join(D, k + '.wav')); assert q == SR; i = np.where(abs(x) > .015)[0]; x = x[max(0, i[0] - 900):i[-1] + 1800]; g = G * v * ref / np.sqrt(np.mean(x[abs(x) > .02] ** 2)); add(k, x * min(g, .97 / abs(x).max()))
y = np.concatenate(out)
with wave.open(os.path.join(dst, 'voz.wav'), 'wb') as w: w.setnchannels(1); w.setsampwidth(2); w.setframerate(SR); w.writeframes((np.clip(y, -1, 1) * 32767).astype('<i2').tobytes())
json.dump(info, open(os.path.join(dst, 'voz.json'), 'w')); print('total %.1f s, %d KB' % (pos / SR, pos * 2 // 1024))
