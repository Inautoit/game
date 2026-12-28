"""Voz del agente del control: español de España, generada con Piper (voz es_ES davefx, datos CC0).

Uso: python3 -m venv v; v/bin/pip install piper-tts scipy; v/bin/python tools/build-voz.py <carpeta con es_ES-davefx-medium.onnx y .json>
Salida: assets/snd/voz.wav y voz.json, con [inicio, muestras] de cada frase
"""
import difflib, json, os, re, sys, wave
import numpy as np
from scipy.signal import butter, sosfilt
from piper_tts import PiperVoice, SynthesisConfig
# clave: ([frases, cada una por separado y con su pausa], ritmo, volumen). Sin exclamaciones, muletillas ni comas: la voz no las entona bien
F = {
    'alto': (['Alto.', 'Para el coche aquí.'], 1.0, 1.15),
    'buenas': (['Buenas.', 'Esto es un control de policía.', 'Voy a mirar el coche.'], 1.02, 1),
    'suspension': (['Vamos a ver esa suspensión.'], 1.04, 1),
    'escape': (['Este escape suena demasiado.'], 1.02, 1),
    'papeles': (['Enséñame la documentación.'], 1.02, 1),
    'regla': (['Está todo en regla.'], 1.04, 1),
    'multas': (['Tienes multas de radar.', 'Levanta el pie.'], 1.04, 1),
    'sigue': (['Puedes seguir pero despacio.', 'Que no te escuche.'], 1.04, 1.05),
    'pasa': (['Venga pasa.'], 1.0, 1),
    'eh': (['Para el coche ahora mismo.'], .95, 1.25),
}
dst = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'assets', 'snd'); V = PiperVoice.load(os.path.join(sys.argv[1], 'es_ES-davefx-medium.onnx')); SR = V.config.sample_rate; info, out, pos = {'sr': SR}, [], 0
try:
    from faster_whisper import WhisperModel; W = WhisperModel('base', compute_type='int8')
except Exception: W = None
def toma(t, l):
    y = np.concatenate([c.audio_float_array for c in V.synthesize(t, SynthesisConfig(length_scale=l, noise_scale=.45, noise_w_scale=.3))]); a = np.where(abs(y) > .012)[0]; return y[max(0, a[0] - 300):a[-1] + 1100]
def nota(y, t):      # cuánto se entiende: parecido con lo transcrito y seguridad del transcriptor
    z = np.pad(np.interp(np.arange(0, len(y), SR / 16000), np.arange(len(y)), y).astype('float32'), 5000); q = list(W.transcribe(z, language='es', beam_size=1)[0]); f = lambda s: re.sub(r'[^a-záéíóúñü ]', '', s.lower()).strip(); d = ' '.join(f(x.text) for x in q); return difflib.SequenceMatcher(None, f(t), d).ratio() + .25 * (q[0].avg_logprob if q else -4), d
for k, (parts, l, vol) in F.items():
    L = []
    for t in parts:
        T = [toma(t, l * m) for m in ((.96, 1, 1, 1.04, 1.08) if W else (1,))]; N = [nota(y, t) for y in T] if W else [(0, '')]; i = max(range(len(T)), key=lambda j: N[j][0]); print('   ', t, '->', N[i][1], '%.2f' % N[i][0]); L += [T[i], np.zeros(int(SR * .24))]
    y = np.concatenate(L[:-1])
    y = sosfilt(butter(2, 110, 'hp', fs=SR, output='sos'), y); y = y / np.sqrt(np.mean(y[abs(y) > .02] ** 2)) * .17 * vol; y = np.tanh(y * 1.15) / 1.05; n = len(y); y[-900:] *= np.linspace(1, 0, 900)
    info[k] = [pos, n]; pos += n; out.append(y); print(k, '%.2f s' % (n / SR), 'pico %.2f' % abs(y).max())
y = np.concatenate(out)
with wave.open(os.path.join(dst, 'voz.wav'), 'wb') as w: w.setnchannels(1); w.setsampwidth(2); w.setframerate(SR); w.writeframes((np.clip(y, -1, 1) * 32767).astype('<i2').tobytes())
json.dump(info, open(os.path.join(dst, 'voz.json'), 'w')); print('total %.1f s, %d KB' % (pos / SR, pos * 2 // 1024))
