"""Banco de sonido del Nissan GT-R, de dos GT-R Nismo GT3 de carreras pasando por delante de la grada.

Uso: python3 tools/build-sound-gtr.py <carpeta con 556039.mp3, 478756, 797835, 778358, 675766 y 739475 de Freesound>  (Walking.With.Microphones, CC0: "Moscow Raceway GT Race sounds")
El autor da la lista de coches por orden: los números 14 y 15 son los GT-R, segundos 29 a 36. Se sigue el tono de cada uno (con su efecto Doppler) y
se aplana, y se quita lo que no gira con el motor: otros coches, viento, público. Real entre 4600 y 6900 rpm; por debajo, y para el ralentí y al
soltar gas, son esos mismos trozos bajados de vueltas y tapados, porque la grabación no trae otra cosa.
Petardazos: no son de un GT-R. Los chasquidos salen de un coche turbo con antilag (797835, modusmogulus, CC0) y los estallidos, de un deportivo que
echaba llamas por el escape (478756, richwise, CC0). El ritmo está copiado del antilag: un golpe cada 0,2 s y chasquidos sueltos entre medias.
Salida: assets/snd/gtr.wav y assets/snd/gtr.json
"""
import soundbank
from soundbank import *

def load(i, a, b, hp=45):
    r = subprocess.run([imageio_ffmpeg.get_ffmpeg_exe(), '-v', 'fatal', '-ss', str(a), '-t', str(b - a), '-i', f'{src}/{i[:-1]}.mp3', '-af', 'pan=mono|c0=' + {'L': 'c0', 'R': 'c1', 'M': '.5*c0+.5*c1'}[i[-1]], '-ar', str(SR), '-f', 'f32le', '-'], capture_output=True)
    return sosfiltfilt(butter(4, hp, 'hp', fs=SR, output='sos'), np.frombuffer(r.stdout, np.float32).astype(float))
soundbank.load = load
A = ((29, 4450), (29.5, 5160), (30, 5800), (30.5, 6360), (31, 6860), (31.4, 7020), (31.65, 6640), (31.85, 6480)); B = ((32, 6640), (32.15, 6620), (32.3, 6450), (32.6, 6060), (33, 6050), (33.5, 6560)); D = ((33.75, 5250), (34.5, 5480), (35, 5600), (36, 5840)); E = ((34.6, 4840), (36.3, 5010))
T = [seg('556039' + c, a, b, p, .03, n, hp=60) for c in 'LRM' for a, b, p, n in ((29.1, 31.8, A, 4096), (32.05, 33.45, B, 4096), (33.8, 36, D, 6144), (34.7, 36.3, E, 6144))]

def limpia(y, r, k=.14):
    """Deja lo que gira con el motor."""
    f = np.fft.rfftfreq(len(y), 1 / OUT); h = f / (r / 120); d = abs(h - np.round(h)); w = max(.12, 1.1 / (len(y) / OUT * r / 120)); g = np.where(d < w, 1, k); g = np.where(abs(h / 3 - np.round(h / 3)) * 3 < w, g, np.maximum(g * .3, .14)); g = np.where(f > 3000, np.maximum(g, .35), g); return np.fft.irfft(np.fft.rfft(y) * g, len(y))
def best(r, d):
    c = []
    for i, s in enumerate(T):
        for q in (d, d * .7, d * .5):
            try: y = loop(*s, r, q); c.append((pureza(y, r) + .15 * len(y) / OUT, i, y)); break
            except AssertionError: pass
    c.sort(key=lambda v: -v[0]); print(r, 'tramo', c[0][1], 'pureza en bruto %.2f' % pureza(c[0][2], r)); return limpia(c[0][2], r)
_put = put
def put(kind, y, r, rms=.16, lp=6500):
    """Cuerpo de escape de cerca: la grada queda lejos y se come los graves y los agudos."""
    f = np.fft.rfftfreq(len(y), 1 / OUT); h = np.maximum(f, 1); g = 10 ** (3 / 20 * np.exp(-np.log(h / 150) ** 2 / .5)) * 10 ** (13 / 20 / (1 + (420 / h) ** 2)) / (1 + (50 / h) ** 4) / (1 + (f / lp) ** 4); z = np.fft.irfft(np.fft.rfft(y) * g, len(y)); z /= np.sqrt((z * z).mean()); print(f'{kind:4} {r:5} rpm  pureza {pureza(z, r):.2f}  {len(y) / OUT:.2f} s'); _put(kind, np.tanh(z * .8), r, rms)
R = {r: best(r, .6) for r in (4850, 5400, 5900, 6400, 6900)}
def baja(r0, r, k=.8): return arriba(np.tile(R[r0], max(1, round(1.2 * r / r0 / (len(R[r0]) / OUT)))), r0, r, k)
for r, r0 in ((1100, 4850), (1600, 5400), (2100, 4850), (2700, 5400), (3300, 4850), (4000, 5400)): put('on', baja(r0, r), r, .145)
for r in R: put('on', R[r], r)
for r, r0 in ((1500, 5400), (2300, 4850), (3200, 5900), (4300, 5400), (5400, 5900), (6600, 6400)): put('off', baja(r0, r), r, lp=2600)
for r, r0 in ((1100, 4850), (1800, 5400), (2700, 4850), (3800, 5400)): put('exh', baja(r0, r), r, lp=3200)
put('idle', baja(4850, 760), 760, lp=2200)
def golpe(i, t, d, hp, a=.004):
    x = load(i + 'M', t - .12, t + d + .05, hp); k = int(.12 * SR); w = int(.03 * SR); n = k - w + int(np.argmax(abs(x[k - w:k + w]))); return cut(x, max(0, n - int(a * SR)), d)
for t, d in ((1.23, .09), (1.42, .08), (1.58, .12), (1.78, .12), (1.98, .12), (2.18, .10), (5.29, .12), (6.74, .12), (6.91, .09), (7.11, .12), (7.30, .09), (7.51, .11), (7.71, .10)): _put('pop', golpe('797835', t, d, 110), peak=.9)
for t, d in ((6.55, .11), (6.67, .15), (11.36, .16)): _put('bang', golpe('478756', t, d, 120), peak=.95)
_put('bang', golpe('478756', 6.67, .45, 50, .012), peak=.95)      # cuerpo grave de los fuertes
# Llamarada: fuego real, no de un coche. Cada toma guarda su encendido y luego un tramo sostenido que se repite sin costura: [inicio, largo, dónde empieza lo sostenido]
def fuego(i, a, b, fijo, hp=45, xf=.25):
    x = load(i + 'M', a - .3, b, hp)[int(.3 * SR):]; x = np.interp(np.arange(0, len(x), SR / OUT), np.arange(len(x)), x); m, k = int(xf * OUT), int(fijo * OUT); n = len(x) - m; w = np.sin(np.linspace(0, np.pi / 2, m)); y = x[:n].copy()
    y[n - m:] = x[n - m:n] * w[::-1] + x[k - m:k] * w; y[:32] *= np.linspace(0, 1, 32); at = sum(map(len, bank)); y = np.tanh(y * .17 / np.sqrt((y[k:] ** 2).mean())); info.setdefault('fire', []).append([at, n, k]); bank.append(y)
fuego('778358', 12.70, 15.4, .6); fuego('675766', 2.24, 4.15, .45); fuego('739475', 5.80, 7.70, .45, 90)
save('gtr')
