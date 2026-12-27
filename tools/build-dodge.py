#!/usr/bin/env python3
"""Aligera el Dodge Challenger SRT Hellcat 2015 de preslav.petkov0606 para el juego: python3 tools/build-dodge.py hellcat.glb
Misma salida que build-m4.py, sin texturas: assets/car/dodge.glb. El original no trae interior: aquí se añade uno sencillo
(grupo cabin) que se ve a través de los cristales; la cámara de conductor usa el de src/cockpit.js. Necesita numpy, pillow y meshoptimizer."""
import ctypes, meshoptimizer
from carglb import *

from meshoptimizer._loader import lib
_c = ctypes; lib.meshopt_simplifyWithAttributes.argtypes = [_c.POINTER(_c.c_uint)] * 2 + [_c.c_size_t, _c.POINTER(_c.c_float), _c.c_size_t, _c.c_size_t, _c.POINTER(_c.c_float), _c.c_size_t, _c.POINTER(_c.c_float), _c.c_size_t, _c.POINTER(_c.c_ubyte), _c.c_size_t, _c.c_float, _c.c_uint, _c.POINTER(_c.c_float)]
lib.meshopt_simplifyWithAttributes.restype = _c.c_size_t      # el paquete no declara estos tipos

# --- piezas: se juntan por material para simplificarlas sin costuras ---
D = {}
for r in g['scenes'][0]['nodes']:
    for name, p, M in walk(r, np.eye(4)):
        P = acc(p['attributes']['POSITION']) @ M[:3, :3].T + M[:3, 3]; N = acc(p['attributes']['NORMAL']) @ np.linalg.inv(M[:3, :3]); N /= np.linalg.norm(N, axis=1, keepdims=True) + 1e-12
        D.setdefault((p['material'], name if p['material'] in (4, 7, 6, 10, 16, 19, 20) else ''), []).append((P, N, acc(p['indices']).reshape(-1, 3).astype(np.int64)))
def join(L):
    o, V, W, I = 0, [], [], []
    for P, N, J in L: V.append(P); W.append(N); I.append(J + o); o += len(P)
    return np.concatenate(V), np.concatenate(W), np.concatenate(I)
def take(P, N, I, s): u, i = np.unique(I[s], return_inverse=True); return P[u], N[u], i.reshape(-1, 3)
def slim(P, N, I, n, err=.003):
    """Deja unos n triángulos sin mover vértices, para conservar las normales."""
    if len(I) <= n: return P, N, I
    pf = np.round(P, 5).astype(np.float32); _, f, inv = np.unique(np.concatenate([pf, np.round(N, 1)], 1), axis=0, return_index=True, return_inverse=True); J = inv.reshape(-1)[I]
    J = J[(J[:, 0] != J[:, 1]) & (J[:, 1] != J[:, 2]) & (J[:, 0] != J[:, 2])]; V = np.ascontiguousarray(pf[f]); A = np.ascontiguousarray(N[f].astype(np.float32)); src = J.astype(np.uint32).ravel(); dst = np.zeros(len(src), np.uint32); e = np.zeros(1, np.float32)
    m = meshoptimizer.simplify_with_attributes(dst, src, V, A, np.array([.4, .4, .4], np.float32), vertex_lock=np.zeros(len(V), np.uint8), target_index_count=n * 3, target_error=ctypes.c_float(err), result_error=e)
    return take(V.astype(float), A.astype(float), dst[:m].reshape(-1, 3).astype(np.int64), slice(None)) if m < n * 3.9 else melt(P, I, n, max(err, .012))
def melt(P, I, n, err, crease=.72):
    """Para piezas facetadas: une vértices por posición, simplifica y rehace las normales, con arista viva a partir de unos 44 grados."""
    _, f, inv = np.unique(np.round(P, 4), axis=0, return_index=True, return_inverse=True); V = np.ascontiguousarray(P[f].astype(np.float32)); J = inv.reshape(-1)[I]; J = J[(J[:, 0] != J[:, 1]) & (J[:, 1] != J[:, 2]) & (J[:, 0] != J[:, 2])]
    src = J.astype(np.uint32).ravel(); dst = np.zeros(len(src), np.uint32); e = np.zeros(1, np.float32); m = meshoptimizer.simplify(dst, src, V, target_index_count=n * 3, target_error=err, result_error=e); T = dst[:m].reshape(-1, 3).astype(np.int64)
    Q = V.astype(float)[T]; F = np.cross(Q[:, 1] - Q[:, 0], Q[:, 2] - Q[:, 0]); L = np.linalg.norm(F, axis=1); ok = L > 1e-12; T, Q, F = T[ok], Q[ok], F[ok]; U = F / L[ok][:, None]; at = {}
    for i, t in enumerate(T):
        for v in t: at.setdefault(int(v), []).append(i)
    N = np.zeros((len(T), 3, 3))
    for i, t in enumerate(T):
        for k, v in enumerate(t): q = np.array(at[int(v)]); N[i, k] = F[q[U[q] @ U[i] > crease]].sum(0)
    N = N.reshape(-1, 3); N /= np.linalg.norm(N, axis=1, keepdims=True) + 1e-12; return Q.reshape(-1, 3), N, np.arange(len(N)).reshape(-1, 3)

tire = {s: join([(P, N, I) for P, N, I in D[(23, '')] if P[:, 2].mean() > 0 and P[:, 0].mean() * k > 0]) for s, k in (('L', 1), ('R', -1))}
hub = {s: (t[0].min(0) + t[0].max(0)) / 2 for s, t in tire.items()}; R = np.ptp(tire['L'][0][:, 1]) / 2; back = np.concatenate([P for P, _, _ in D[(23, '')] if P[:, 2].mean() < 0]); rear = (back[:, 2].min() + back[:, 2].max()) / 2; bx = back[back[:, 0] > 0][:, 0]
groups = {}; Z = lambda P: np.zeros((len(P), 2), np.float32)
def put(grp, cl, mesh, n, col=(.5,) * 3, ro=.5, me=0., err=.003):
    P, N, I = slim(*mesh, n, err); print('   ', grp, cl, len(mesh[2]), '->', len(I)); add(groups, grp, cl, P, N, Z(P), col, ro, me, I)

# --- ruedas, discos y pinzas: valen las delanteras para los dos ejes ---
for s, k in (('L', 1), ('R', -1)):
    def pick(key):
        P, N, I = join(D[key]); c = P[I].mean(1); P, N, I = take(P, N, I, (c[:, 0] * k > 0) & (c[:, 2] > .5)); return P - hub[s], N, I
    T = tire[s]; put('wheel' + s, 'solid', (T[0] - hub[s], T[1], T[2]), 6500, [.011] * 3, .9)
    W = join([q for (m, n), L in D.items() if m == 16 for q in L if q[0][:, 2].mean() > .5 and q[0][:, 0].mean() * k > 0 and q[0][:, 1].mean() < .6]); put('wheel' + s, 'solid', (W[0] - hub[s], W[1], W[2]), 9000, [.035, .036, .039], .3, .85)
    put('wheel' + s, 'solid', pick((3, '')), 2500, [.42] * 3, .35, .95); put('wheel' + s, 'solid', pick((21, '')), 750, [.02] * 3, .35, .3); put('wheel' + s, 'solid', pick((22, '')), 500, [.7] * 3, .25, 1)
    put('caliper' + s, 'solid', pick((1, '')), 3000, [.62, .015, .02], .35, .1); put('caliper' + s, 'solid', pick((2, '')), 400, [.02] * 3, .7); put('caliper' + s, 'solid', pick((0, '')), 500, [.75] * 3, .4)

# --- carrocería ---
body = lambda m, *names: join([q for (k, n), L in D.items() if k == m and (not names or n in names) for q in L])
put('body', 'paint', body(10), 52000, err=.0015)
put('body', 'glass', body(11), 5000); put('body', 'solid', body(13), 24000, [.013] * 3, .5)
put('body', 'solid', body(12), 1500, [.008] * 3, .95); put('body', 'solid', body(20, 'Object_94'), 400, [.006] * 3, .95); put('cabin', 'solid', body(20, 'Object_96'), 400, [.006] * 3, .95); put('body', 'solid', body(5), 700, [.006] * 3, .9)
put('body', 'solid', body(16, 'Object_67'), 900, [.012] * 3, .35); put('body', 'solid', body(17), 1200, [.75] * 3, .03, 1)
for n, k, col, ro, me in (('Object_34', 4500, [.008] * 3, .5, 0), ('Object_88', 4500, [.008] * 3, .5, 0), ('Object_65', 3000, [.012] * 3, .3, 0), ('Object_74', 5000, [.02] * 3, .3, .4), ('Object_84', 4500, [.01] * 3, .5, 0), ('Object_86', 1500, [.012] * 3, .5, 0)): put('body', 'solid', body(4, n), k, col, ro, me, .02)
for n, k in (('Object_76', 463), ('Object_78', 3500), ('Object_80', 463), ('Object_82', 3500), ('Object_92', 2500)): put('body', 'solid', body(19, n), k, [.72, .73, .75], .22, 1, .02)
# faros, pilotos y escape
put('body', 'lens', body(6, 'Object_38', 'Object_44'), 2600); put('body', 'drl', join([*D[(8, '')]]), 1500); put('body', 'drl', body(9), 700)
put('body', 'solid', body(7, 'Object_39', 'Object_42'), 5000, [.12] * 3, .3, .8); put('body', 'solid', body(7, 'Object_58'), 5000, [.5, .5, .51], .22, 1); put('body', 'solid', body(7, 'Object_98'), 600, [.1] * 3, .5, .8)
put('body', 'solid', body(15), 2500, [.01] * 3, .3); put('body', 'tail', body(14), 7000); put('body', 'rlens', body(6, 'Object_59'), 3000)
P, N, I = body(18); f = P[I].mean(1)[:, 2] > 0; put('body', 'solid', take(P, N, I, f), 1500, [.85, .2, .01], .35); put('body', 'tail', take(P, N, I, ~f), 1500)

# --- interior a la vista desde fuera ---
def ball(c, r, p=.35, a=0., nu=18, nv=12):
    """Superelipsoide: una caja de cantos redondos. a: inclinación hacia atrás."""
    u, v = np.meshgrid(np.linspace(-np.pi, np.pi, nu + 1), np.linspace(-np.pi / 2, np.pi / 2, nv + 1)); sp = lambda x, e: np.sign(x) * abs(x) ** e
    P = np.stack([sp(np.cos(v), p) * sp(np.cos(u), p), sp(np.sin(v), p), sp(np.cos(v), p) * sp(np.sin(u), p)], -1).reshape(-1, 3); N = np.stack([sp(np.cos(v), 2 - p) * sp(np.cos(u), 2 - p) / r[0], sp(np.sin(v), 2 - p) / r[1], sp(np.cos(v), 2 - p) * sp(np.sin(u), 2 - p) / r[2]], -1).reshape(-1, 3); N /= np.linalg.norm(N, axis=1, keepdims=True) + 1e-9
    q = np.array([[1, 0, 0], [0, np.cos(a), -np.sin(a)], [0, np.sin(a), np.cos(a)]]); i = np.arange(nv)[:, None] * (nu + 1) + np.arange(nu); i = i.ravel(); I = np.concatenate([np.stack([i, i + nu + 1, i + 1], 1), np.stack([i + 1, i + nu + 1, i + nu + 2], 1)]); return (P * r) @ q.T + c, N @ q.T, I
def ring(R0, r, nu=40, nv=10):
    u, v = (a.ravel() for a in np.meshgrid(np.arange(nu + 1) * 2 * np.pi / nu, np.arange(nv + 1) * 2 * np.pi / nv)); N = np.stack([np.cos(v) * np.cos(u), np.cos(v) * np.sin(u), np.sin(v)], 1); i = (np.arange(nv)[:, None] * (nu + 1) + np.arange(nu)).ravel()
    return N * r + np.stack([np.cos(u), np.sin(u), 0 * u], 1) * R0, N, np.concatenate([np.stack([i, i + 1, i + nu + 1], 1), np.stack([i + 1, i + nu + 2, i + nu + 1], 1)])
K, G2, RED = [.012] * 3, [.03] * 3, [.3, .012, .015]
for x in (.38, -.38):
    put('cabin', 'solid', ball([x, .5, .1], [.26, .1, .28]), 1e9, K, .75); put('cabin', 'solid', ball([x, .82, -.24], [.25, .36, .09], a=-.3), 1e9, K, .75); put('cabin', 'solid', ball([x, 1.16, -.36], [.13, .09, .05], a=-.25), 1e9, K, .75); put('cabin', 'solid', ball([x, .85, -.19], [.11, .26, .085], a=-.3), 1e9, RED, .8)
    put('cabin', 'solid', ball([x * .9, .7, -.98], [.3, .3, .09], a=-.35), 1e9, K, .8)
put('cabin', 'solid', ball([0, .84, 1.02], [.78, .12, .32]), 1e9, K, .85); put('cabin', 'solid', ball([0, .55, .45], [.13, .16, .7]), 1e9, G2, .6)
SC = np.array([.38, .87, .62]); a = .4; SB = np.array([[1, 0, 0], [0, np.cos(a), np.sin(a)], [0, -np.sin(a), np.cos(a)]])       # columnas: ejes del volante, z hacia el conductor
SB = np.stack([[-1, 0, 0], [0, np.cos(a), np.sin(a)], [0, np.sin(a), -np.cos(a)]], 1).astype(float)
put('steer', 'solid', ring(.185, .017), 1e9, K, .55); put('steer', 'solid', ball([0, 0, -.01], [.07, .06, .025]), 1e9, K, .6)
for q in (0, np.pi, -np.pi / 2): put('steer', 'solid', ball([np.cos(q) * .11, np.sin(q) * .11, 0], [.09, .018, .008] if q != -np.pi / 2 else [.018, .09, .008]), 1e9, G2, .4)

OFF = .2836                                                          # centra el coche entre sus dos parachoques
for (grp, c), q in groups.items():
    if grp in ('body', 'cabin'): q[0] = [P - [0, 0, OFF] for P in q[0]]
SC[2] -= OFF; hub['L'][2] -= OFF; rear -= OFF
write('dodge', groups, {}, {'R': round(float(R), 4), 'front': round(float(hub['L'][2]), 4), 'rear': round(float(rear), 4), 'track': [round(float((hub['L'][0] - hub['R'][0]) / 2), 4), round(float((bx.min() + bx.max()) / 2), 4)], 'steer': SC.tolist(), 'steerAxes': SB.T.round(5).tolist()},
      {'title': 'Dodge Challenger SRT Hellcat 2015', 'author': 'preslav.petkov0606 (https://sketchfab.com/preslav.petkov0606)', 'source': 'https://sketchfab.com/3d-models/dodge-challenger-srt-hellcat-2015-94208b77d32a4934afd88f52615fd4b8', 'license': 'CC BY 4.0', 'changes': 'piezas fundidas y simplificadas, materiales rehechos, interior añadido'})
