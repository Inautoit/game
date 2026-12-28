"""Banco de sonido del Toyota Supra, de una grabación real de un Supra turbo en un banco de potencia.

Uso: python3 tools/build-sound-supra.py <carpeta con 496171.mp3 de Freesound>  (editboy23, CC0), 659544.mp3, 675723.mp3 y 478756.mp3
Tres acelerones de 2200 a 4400 rpm, una tirada larga a fondo de 3600 a más de 8000 y la caída al soltar gas. Seis en línea: 3 explosiones
por vuelta. En la grabación no hay petardazos: los que da
contra el corte son los del Golf R (golf.wav). El soplido de la descarga del turbo (bov) también sale de ella.
Salida: assets/snd/supra.wav y assets/snd/supra.json
"""
from soundbank import *

G = '496171'
bajo = seg(G, .6, 2.5, ((.6, 2200), (.9, 2153), (2.1, 2140), (2.5, 2300)), .05)
s1 = seg(G, 2.6, 4.2, ((2.6, 2230), (3, 2583), (3.3, 2960), (3.6, 3499), (3.9, 4037), (4.2, 4252)), .04, 4096); s2 = seg(G, 5.05, 7.2, ((5.1, 2799), (5.7, 3122), (6.3, 3714), (6.6, 3983), (7.2, 4360)), .04); s3 = seg(G, 8.3, 10.5, ((8.1, 3229), (8.7, 3260), (9.3, 3552), (9.9, 3929), (10.5, 4145)), .04)
sube = seg(G, 11.3, 25.4, ((11.1, 3190), (12.6, 3260), (14.7, 3430), (16.8, 3552), (18, 3630), (19.2, 3750), (20.4, 4145), (21.3, 4575), (22.2, 5167), (22.8, 5706), (23.4, 6460), (24, 7213), (24.6, 7751), (25.5, 8500)), .035, 6144)
cae = seg(G, 25.65, 29.1, ((25.5, 8400), (25.8, 7482), (26.1, 6567), (26.4, 5921), (26.7, 5383), (27, 4898), (27.3, 4306), (27.6, 3875), (27.9, 3445), (28.2, 2906), (28.5, 2422), (28.8, 2110), (29.1, 1850)), .04, 4096); ca2 = seg(G, 4.3, 5.05, ((4.2, 4252), (4.5, 3499), (4.8, 2960), (5.1, 2799)), .05, 4096); ca3 = seg(G, 7.25, 8.05, ((7.2, 4360), (7.5, 3822), (7.8, 3300), (8.1, 3200)), .05, 4096)
def limpia(y, r, k):
    """Baja a k lo que no gira con el motor: el ventilador y los rodillos del banco."""
    f = np.fft.rfftfreq(len(y), 1 / OUT); h = f / (r / 120); d = abs(h - np.round(h)); g = np.where((d < .14) | (len(y) / OUT * r / 120 < 3), 1, k); g = np.where(f > 2500, .55, g); return np.fft.irfft(np.fft.rfft(y) * g, len(y))
_put = put
def put(kind, y, r, rms=.16):
    """Realza medios y agudos y satura un poco, para que llegue también en altavoces pequeños."""
    if kind != 'on' or r < 2500: y = limpia(y, r, .12)
    print(f'{kind:4} {r:5} rpm  pureza {pureza(y, r):.2f}  {len(y) / OUT:.2f} s'); f = np.fft.rfftfreq(len(y), 1 / OUT); g = 10 ** ((15 if kind == 'idle' else 11) / 20 / (1 + (330 / np.maximum(f, 1)) ** 2)) / (1 + (48 / np.maximum(f, 1)) ** 4) / (1 + (f / (1700 if kind in ('off', 'exh') else 8500)) ** (2 if kind in ('off', 'exh') else 4));      # al soltar, fuera el siseo del ventilador del banco
    z = np.fft.irfft(np.fft.rfft(y) * g, len(y)); z /= np.sqrt((z * z).mean()); _put(kind, np.tanh(z * .75), r, rms)
def best(segs, r, d):
    """El tramo más limpio que pasa por esas vueltas; si es corto, acorta el bucle."""
    c = []
    for s in segs:
        for q in (d, d * .7, d * .5):
            try: c.append(loop(*s, r, q)); break
            except AssertionError: pass
    return max(c, key=lambda y: pureza(y, r) + .12 * len(y) / OUT)
B = best([bajo], 2220, 1.6); L = best([bajo], 2220, .9)
for r in (1150, 1600): put('on', arriba(B, 2220, r), r, .11)
put('on', B, 2220, .11)
for r, d in ((2700, .5), (3150, .6), (3650, .9), (4200, .9), (4900, .8), (5600, .7), (6300, .6), (7000, .6)): put('on', best([s1, s2, s3, sube], r, d), r, .12 if r < 3400 else .15)
for r, d in ((2600, .35), (3300, .35), (4100, .35), (5000, .3), (6000, .3), (6900, .3)): put('off', best([cae, ca2, ca3], r, d), r)
for r in (1150, 1600): put('exh', arriba(L, 2220, r), r)
for r, d in ((2220, .9), (3000, .4), (4200, .35)): put('exh', best([bajo] if r < 2500 else [cae], r, d), r)
put('idle', arriba(np.tile(L, 2), 2220, 780), 780)       # el ralentí no se oye limpio: es el tramo de 2200 rpm, bajado de vueltas
# Turbo. La grabación trae su silbido: sube de 2,5 a 10,3 kHz al cargar y se desploma a la mitad en 0,3 s al soltar. Se sigue su tono, se deja quieto a 6 kHz
# (conserva el temblor real) y se guarda en bucle; el juego lo sube y lo baja con la presión.
from scipy.signal import hilbert
a, b = 22.75, 25.4; x = load(G, a, b, 1500); f, t, Z = stft(x, SR, nperseg=2048, noverlap=2048 - 256, nfft=8192); L = np.log(abs(Z) + 1e-7); L -= uniform_filter1d(L, 81, axis=0); g = np.interp(t + a, (22.5, 22.9, 23.3, 24, 25.5), (7000, 9000, 9600, 10200, 10350))
c = savgol_filter([f[m][np.argmax(L[m, k])] for k in range(len(t)) for m in [abs(f - g[k]) < 700]], 41, 2); w = np.exp(-2j * np.pi * np.cumsum(np.interp(np.arange(len(x)) / SR, t, c)) / SR); z = hilbert(x) * w; q = butter(4, 90, 'lp', fs=SR, output='sos'); z = sosfiltfilt(q, z.real) + 1j * sosfiltfilt(q, z.imag)
e = np.sqrt(uniform_filter1d(abs(z) ** 2, int(.25 * SR))); z = (z / e)[int(.05 * SR):-int(.05 * SR)]; m = int(.3 * SR); n = len(z) - m; v = np.linspace(0, np.pi / 2, m); y = z[:n].copy(); y[:m] = z[:m] * np.sin(v) + z[n:n + m] * np.cos(v)
n6 = round(6000 * n / SR); y = (y * np.exp(2j * np.pi * n6 * np.arange(n) / n)).real; info['turbo'] = []; _put('turbo', np.interp(np.arange(round(n * OUT / SR)) * SR / OUT, np.arange(n), y), 6000, .2)
# Soplido de la descarga: el aire de la misma grabación justo después de soltar, cuando el silbido ya ha caído
T = load(G, 25.8, 27.2, 60); T = sosfiltfilt(butter(4, 900, 'hp', fs=SR, output='sos'), T); T = T / np.sqrt(uniform_filter1d(T * T, int(.2 * SR)) + 1e-9); n = int(1.1 * SR); T = T[:n]; s = np.arange(n) / SR; T *= np.minimum(1, s / .015) * np.exp(-s * 3.2) * np.minimum(1, (1.1 - s) / .2); info['bov'] = []; _put('bov', np.interp(np.arange(0, n, SR / OUT), np.arange(n), T), peak=.9)
# Petardazos contra el corte: los de escape del Golf R (golf.wav, ya montado), los cortos y secos. Los de antilag (797835) eran un «pa» grave que se confundía con el motor
import wave
B = os.path.join(dst, 'golf'); J = json.load(open(B + '.json')); W = wave.open(B + '.wav'); G = np.frombuffer(W.readframes(W.getnframes()), '<i2') / 32768
for q in J['pop']:
    if q[1] / OUT < .125: _put('pop', G[q[0]:q[0] + q[1]], peak=.9)
for q in J['bang']: _put('bang', G[q[0]:q[0] + q[1]], peak=.95)
# Petardo gordo al soltar muy arriba: petardazos reales de un coche (675723, craigsmith, CC0), enteros. Se grabaron en un sitio con mucho eco:
# se deja el golpe y la cola cae en un cuarto de segundo. El chasquido del arranque lo refuerza otro estallido de escape (478756, richwise, CC0)
def gordo(t, cola, crack):
    x = load('675723', t - .06, t + .75, 60); e = np.sqrt(uniform_filter1d(x * x, 90)); k = int(np.argmax(e[:int(.1 * SR)] > .35 * e[:int(.12 * SR)].max())); x = x[max(0, k - 60):][:int(.62 * SR)]; s = np.arange(len(x)) / SR
    y = x / np.sqrt(np.mean(x[:int(.05 * SR)] ** 2)) * (.68 * np.exp(-s / .055) + .32 * np.exp(-s / cola)); f = np.fft.rfftfreq(len(y), 1 / SR)
    y = np.fft.irfft(np.fft.rfft(y) * 10 ** ((9 * np.exp(-np.log(np.maximum(f, 1) / 130) ** 2 / .5) + 3 * np.exp(-np.log(np.maximum(f, 1) / 2600) ** 2 / .5)) / 20), len(y))
    c = load('478756', 6.62, 6.76, 200); m = int(np.argmax(abs(c))); c = c[m - 90:m + int(.03 * SR)]; c = c / abs(c).max() * np.exp(-np.maximum(0, np.arange(len(c)) - 90) / SR / .007); y[:len(c)] += c * crack * abs(y).max()
    y = np.tanh(y / abs(y).max() * 1.7) * np.minimum(1, (s[-1] - s) / .06) * np.minimum(1, s / .0008); return np.interp(np.arange(0, len(y), SR / OUT), np.arange(len(y)), y)
info['gordo'] = []
for t, cola, crack in ((1.834, .10, .55), (4.036, .085, .6), (5.097, .075, .5), (5.847, .11, .6)): _put('gordo', gordo(t, cola, crack), peak=.95)
# Stu-tu-tu: el aire que rebota contra el turbo al cerrar gas. Siete golpes seguidos, uno cada 0,05 s, de otro coche (659544, EwanPenman11, CC0); entre golpe y golpe se baja el ruido del coche que pasa
def aleteo(a, b):
    x = load('659544', a - .1, b + .1, 1900); e = np.sqrt(uniform_filter1d(x * x, int(.009 * SR))); k = e / (uniform_filter1d(e, int(.055 * SR)) + 1e-9); x = (x * np.clip((k - .62) / .7, .04, 1) / (uniform_filter1d(e, int(.12 * SR)) + 1e-9) ** .6)[int(.1 * SR):int((b - a + .1) * SR)]
    s = np.arange(len(x)) / SR; D = s[-1]; x = x * np.minimum(1, s / .004) * np.minimum(1, (D - s) / .04) * np.exp(-s * 1.2)
    x = np.interp(np.arange(0, len(x), .72 * SR / OUT), np.arange(len(x)), x); f = np.maximum(np.fft.rfftfreq(len(x), 1 / OUT), 1)      # más grave y con cuerpo entre 2 y 4 kHz: el micrófono estaba lejos y solo quedaba el siseo
    return np.fft.irfft(np.fft.rfft(x) * 10 ** (10 / 20 * np.exp(-np.log(f / 2900) ** 2 / .5)) / (1 + (f / 7500) ** 4), len(x))
info['stu'] = []
for a, b in ((.922, 1.29), (.972, 1.29), (.922, 1.18)): _put('stu', aleteo(a, b), peak=.95)
save('supra')
