"""Sonidos de los coches que te adelantan en Tokio: trozos de las mismas grabaciones reales que usan los coches del jugador, en un solo archivo.
Uso: python3 tools/build-sound-bandas.py   ->   assets/snd/bandas.wav y bandas.json"""
import json, os, wave
import numpy as np
D = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'assets', 'snd'); SR = 24000; J, out, pos = {'sr': SR}, [], 0
def read(c): return np.frombuffer(open(os.path.join(D, c + '.wav'), 'rb').read()[44:], '<i2').astype(float) / 32768, json.load(open(os.path.join(D, c + '.json')))
def down(x, sr, loop):
    n = int(round(len(x) * SR / sr)); X = np.fft.rfft(x if loop else np.r_[x, np.zeros(len(x))]); m = n if loop else 2 * n; Y = np.zeros(m // 2 + 1, complex); k = min(len(Y), len(X)); Y[:k] = X[:k]; return np.fft.irfft(Y, m)[:n] * m / (len(x) * (1 if loop else 2))
def put(x, r=0):
    global pos; e = [pos, len(x), r]; out.append(x); pos += len(x); return e
fuente = {c: read(c) for c in ('supra', 'gtr', 'm4', 'r8', 'gt3rs', 'golf', 'dodge')}
for c, (x, j) in fuente.items():
    top = j['on'][-1][2]; near = lambda L, r: min(L, key=lambda e: abs(np.log(e[2] / r))); g = lambda e: x[e[0]:e[0] + e[1]]; rms = np.sqrt(np.mean(g(near(j['on'], top * .8)) ** 2)); k = .16 / rms; q = {'on': [], 'off': [], 'pop': [], 'top': top}
    for f in (.42, .60, .80, 1): e = near(j['on'], top * f); q['on'].append(put(down(g(e) * k, j['sr'], True), e[2]))
    e = near(j['off'], top * .72); q['off'].append(put(down(g(e) * k, j['sr'], True), e[2]))
    if c not in ('dodge', 'gt3rs'):      # estos dos no petardean
        L = sorted(j['pop'], key=lambda e: -np.abs(g(e)).max())[:4] + j['bang'][-3:]
        for e in L: y = g(e); q['pop'].append(put(down(y / max(1e-6, abs(y).max()) * .8, j['sr'], False)))
    if 'bov' in j: q['bov'] = [put(down(g(j['bov'][0]), j['sr'], False))]
    J[c] = q
y = np.concatenate(out); y = np.tanh(y * 1.1) / 1.1
with wave.open(os.path.join(D, 'bandas.wav'), 'wb') as w: w.setnchannels(1); w.setsampwidth(2); w.setframerate(SR); w.writeframes((np.clip(y, -1, 1) * 32767).astype('<i2').tobytes())
json.dump(J, open(os.path.join(D, 'bandas.json'), 'w'), separators=(',', ':')); print('%.1f s, %d KB' % (pos / SR, pos * 2 // 1024))
