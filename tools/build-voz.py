"""Voz del agente del control: español de España, generada con Piper (voz es_ES davefx, datos CC0).

Uso: python3 -m venv v; v/bin/pip install piper-tts scipy; v/bin/python tools/build-voz.py <carpeta con es_ES-davefx-medium.onnx y .json>
Salida: assets/snd/voz.wav y voz.json, con [inicio, muestras] de cada frase
"""
import json, os, sys, wave
import numpy as np
from scipy.signal import butter, sosfilt
from piper_tts import PiperVoice, SynthesisConfig
F = {
    'alto': [('¡Alto! ¡Para aquí!', .92, 1.15)],
    'buenas': [('Buenas. Control de policía. Voy a echarle un vistazo al coche.', 1.0, 1)],
    'suspension': [('A ver esa suspensión.', 1.05, .9)],
    'escape': [('¿Y este escape? Suena mucho, ¿eh?', 1.0, 1)],
    'papeles': [('Documentación, por favor.', 1.05, 1)],
    'regla': [('A ver... Vale. Todo en regla.', 1.08, .95)],
    'multas': [('A ver... Tienes multas de radar. Levanta el pie.', 1.05, 1)],
    'sigue': [('Sigue, pero despacio. Que no te escuche.', 1.05, 1.05)],
    'pasa': [('Venga, pasa, pasa.', 1.0, 1)],
    'eh': [('¡Eh! ¡Alto! ¡Para el coche!', .85, 1.3)],
}
dst = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'assets', 'snd'); V = PiperVoice.load(os.path.join(sys.argv[1], 'es_ES-davefx-medium.onnx')); SR = V.config.sample_rate; info, out, pos = {'sr': SR}, [], 0
for k, parts in F.items():
    y = np.concatenate([np.concatenate([c.audio_float_array for c in V.synthesize(t, SynthesisConfig(length_scale=l, noise_scale=.5, noise_w_scale=.333))]) for t, l, _ in parts]); a = np.where(abs(y) > .012)[0]; y = y[max(0, a[0] - 400):a[-1] + 1600]
    y = sosfilt(butter(2, 110, 'hp', fs=SR, output='sos'), y); y = y / np.sqrt(np.mean(y[abs(y) > .02] ** 2)) * .17 * parts[0][2]; y = np.tanh(y * 1.15) / 1.05; n = len(y); y[-900:] *= np.linspace(1, 0, 900)
    info[k] = [pos, n]; pos += n; out.append(y); print(k, '%.2f s' % (n / SR), 'pico %.2f' % abs(y).max())
y = np.concatenate(out)
with wave.open(os.path.join(dst, 'voz.wav'), 'wb') as w: w.setnchannels(1); w.setsampwidth(2); w.setframerate(SR); w.writeframes((np.clip(y, -1, 1) * 32767).astype('<i2').tobytes())
json.dump(info, open(os.path.join(dst, 'voz.json'), 'w')); print('total %.1f s, %d KB' % (pos / SR, pos * 2 // 1024))
