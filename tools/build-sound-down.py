"""Reducciones reales: el golpe de gas al bajar de marcha, recortado de grabaciones en marcha. Se añade a un banco ya hecho (clave "down").

Uso: python3 tools/build-sound-down.py <carpeta> <coche>   (después de build-sound-<coche>.py)
m4: 415275_754558.mp3, el mismo BMW M3 del resto del banco, por carretera. r8: 429099.mp3, el R8 frenando en Zolder (con sus petardeos detrás).
golf: 268622_2273054.mp3, el DSG frenando en Kyalami. Cada recorte guarda las vueltas a las que acaba, para afinarlo con las del juego.
"""
import soundbank
from soundbank import *
# segundo en que empieza, duración, vueltas entre las que buscar el final, instante del pico
CORTES = {'m4': ('415275_754558', 3, 110, [(55.68, .62, (5600, 6700), 56.05), (111.13, .62, (5800, 7000), 111.5), (121.9, .5, (4900, 6000), 122.15), (139.03, .6, (5400, 6600), 139.35), (149.88, .5, (5400, 6600), 150.12), (30.42, .42, (3300, 4300), 30.65), (32.28, .45, (3300, 4400), 32.52)]),
          'r8': ('429099', 5, 70, [(61.93, .68, (2700, 3800), 62.1), (62.86, .62, (2900, 4100), 63.0), (122.46, .4, (2500, 4600), 122.62), (184.28, .72, (2700, 4200), 184.45), (185.57, .4, (2700, 4400), 185.75), (187.12, .95, (2500, 4200), 187.28)]),
          'golf': ('268622_2273054', 2, 50, [(121.7, .34, (2900, 3900), 121.95), (239.55, .34, (2700, 3900), 239.8), (266.05, .42, (2900, 4100), 266.3), (380.28, .32, (2700, 3900), 380.5)])}
# las mismas, llevadas a más vueltas con el timbre en su sitio: (cuál, a cuántas)
MAS = {'r8': [(1, 5000), (5, 5800), (0, 6700), (3, 7500)], 'golf': [(2, 4500), (0, 5400)]}
name = sys.argv[2]; i, orden, hp, C = CORTES[name]
def fin(x, a, r, orden):
    """Vueltas en el pico: el peine de medios órdenes que más energía recoge."""
    n = 6144; k = int(a * SR) - n // 2; f = np.fft.rfftfreq(65536, 1 / SR); S = np.log(abs(np.fft.rfft(x[k:k + n] * np.hanning(n), 65536)) + 1e-6); S -= uniform_filter1d(S, 400); K = np.arange(orden, 8 * orden + 1); w = np.where(K % (2 * orden) == 0, 2., np.where(K % orden == 0, 1.4 if orden == 5 else 1., .25)); g = np.arange(*r, 10); return int(g[np.argmax([(w * np.interp(K * v / 120, f, S)).sum() for v in g])])
def sin_ruido(x, fondo):
    """Resta el ruido parejo de carretera y viento, medido justo antes, sin tocar las rayas del motor."""
    _, _, N = stft(fondo, SR, nperseg=1024, noverlap=768); f, t, Z = stft(x, SR, nperseg=1024, noverlap=768); r = uniform_filter1d(np.median(abs(N), 1), 9)[:, None]; g = np.maximum(.12, 1 - (1.15 * r / (abs(Z) + 1e-9)) ** 1.5); g = uniform_filter1d(uniform_filter1d(g, 3, axis=0), 3, axis=1); from scipy.signal import istft; return istft(Z * g, SR, nperseg=1024, noverlap=768)[1]
j, w = f'{dst}/{name}.json', f'{dst}/{name}.wav'; info = json.load(open(j)); raw = np.frombuffer(open(w, 'rb').read()[44:], '<i2').astype(float) / 32767
if 'down' in info: raw = raw[:info['down'][0][0]]
at, out, info['down'], piezas = len(raw), [raw], [], []
for a, d, r, p in C:
    x = load(i, a - .5, a + d + .3, hp); r1 = fin(x, p - a + .5, r, orden); y = sin_ruido(x, x[:int(.45 * SR)])[int(.5 * SR):][:int(d * SR)]; t = np.arange(len(y)) / SR; y = y * np.minimum(1, t / .025) * np.minimum(1, (d - t) / (d * .35)); y = np.interp(np.arange(0, len(y), SR / OUT), np.arange(len(y)), y)
    piezas.append((y, r1)); print(f'{i} {a} s, {d} s, acaba a {r1} rpm')
for n, r in MAS.get(name, []): piezas.append((arriba(piezas[n][0], piezas[n][1], r, .75), r))
for y, r1 in piezas:
    e = np.sqrt(uniform_filter1d(y * y, int(.06 * OUT))); y = np.tanh(y * .26 / e.max()); info['down'].append([at, len(y), r1]); out.append(y); at += len(y)
info['down'].sort(key=lambda v: v[2])
b = np.concatenate(out); pcm = (np.clip(b, -1, 1) * 32767).astype('<i2').tobytes(); head = b'RIFF' + (36 + len(pcm)).to_bytes(4, 'little') + b'WAVEfmt ' + (16).to_bytes(4, 'little') + b'\1\0\1\0' + OUT.to_bytes(4, 'little') + (OUT * 2).to_bytes(4, 'little') + b'\2\0\x10\0data' + len(pcm).to_bytes(4, 'little'); open(w, 'wb').write(head + pcm); json.dump(info, open(j, 'w'))
