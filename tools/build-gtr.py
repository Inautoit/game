#!/usr/bin/env python3
"""Prepara el Nissan GT-R R35 para el juego: python3 tools/build-gtr.py gtr.glb
Misma salida que build-m4.py: assets/car/gtr.glb y gtr_atlas.jpg (neumático, disco y matrícula). El original trae casi todos los
materiales en blanco: aquí se les da color. Conserva su interior. Necesita numpy, scipy, pillow y meshoptimizer."""
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import connected_components
from PIL import ImageDraw, ImageFont
from carglb import *
from meshes import *

D = []
for r in g['scenes'][0]['nodes']:
    for name, p, M in walk(r, np.eye(4)):
        P = acc(p['attributes']['POSITION']) @ M[:3, :3].T + M[:3, 3]; N = acc(p['attributes']['NORMAL']) @ np.linalg.inv(M[:3, :3]); N /= np.linalg.norm(N, axis=1, keepdims=True) + 1e-12
        I = acc(p['indices']).reshape(-1, 3).astype(np.int64); u = 'TEXCOORD_0'; D.append([name, g['materials'][p['material']]['name'], P, N, I if np.linalg.det(M[:3, :3]) > 0 else I[:, ::-1], acc(p['attributes'][u]).astype(float) if u in p['attributes'] else np.zeros((len(P), 2))])
T = {k: next(d for d in D if d[0].startswith('Wheel.' + k) and d[1] == 'tirerubber')[2] for k in ('Ft.L', 'Ft.R', 'Bk.L', 'Bk.R')}; hub = {k: (P.min(0) + P.max(0)) / 2 for k, P in T.items()}; R = float(np.ptp(T['Ft.L'][:, 1]) / 2); low = hub['Ft.L'][1] - R
E = 4.71 / 4.78; cz = (hub['Ft.L'][2] + hub['Bk.L'][2]) / 2                 # 4,71 m de largo sin contar el alerón
groups = {}; Z = lambda P: np.zeros((len(P), 2), np.float32)
def put(grp, cl, mesh, n=1e9, col=(.5,) * 3, ro=.5, me=0., err=.002):
    k = len(mesh[2]); P, N, I = slim(*mesh, n, err); add(groups, grp, cl, P, N, Z(P), col, ro, me, I)
    if k > n: print('   ', grp, cl, k, '->', len(I))
def parts(P, I):
    """Piezas sueltas de una malla."""
    inv = np.unique(np.round(P, 3), axis=0, return_inverse=True)[1].reshape(-1); J = inv[I]; n = J.max() + 1; return connected_components(coo_matrix((np.ones(len(J) * 2), (np.r_[J[:, 0], J[:, 1]], np.r_[J[:, 1], J[:, 2]])), (n, n)), False)[1][J[:, 0]]

# --- textura: neumático, disco y matrícula ---
atlas = Image.new("RGB", (1024, 768))
tex = {m: g['materials'][i]['pbrMetallicRoughness']['baseColorTexture']['index'] for i, m in ((next(i for i, q in enumerate(g['materials']) if q['name'] == n), n) for n in ('disc', 'tirerubber', 'plate'))}
SLOT = {'tirerubber': (0, 0, 512, 512), 'disc': (512, 0, 512, 512), 'plate': (0, 512, 832, 181)}
for n, (x, y, w, h) in SLOT.items(): atlas.paste(image(tex[n]).resize((w, h), Image.LANCZOS), (x, y))
d = ImageDraw.Draw(atlas); d.rectangle((84, 524, 812, 680), fill=(226, 230, 236)); d.text((448, 602), 'R35 GTR', font=ImageFont.truetype('DejaVuSans-Bold.ttf', 128), fill=(12, 12, 14), anchor='mm')
def tex_put(grp, n, P, N, I, uv, n_max=1e9, ro=.8, me=0.):
    x, y, w, h = SLOT[n]; f = g['materials'][next(i for i, q in enumerate(g['materials']) if q['name'] == n)]['pbrMetallicRoughness']['baseColorTexture'].get('extensions', {}).get('KHR_texture_transform', {}); s, o = f.get('scale', [1, 1]), f.get('offset', [0, 0])
    U = uv * s + o; print('   ', n, 'uv', U.min(0).round(2), U.max(0).round(2), f); t = U[I]; t = t - np.floor(t.mean(1, keepdims=True)); V = I.ravel(); t = np.clip(t.reshape(-1, 2), 0, 1); add(groups, grp, 'atlas', P[V], N[V], np.stack([(x + 1 + t[:, 0] * (w - 2)) / 1024, (y + 1 + t[:, 1] * (h - 2)) / 768], 1), [1, 1, 1], ro, me, np.arange(len(V)).reshape(-1, 3))

K = [.012] * 3; WHEEL = ([.30, .17, .05], .3, .9)                         # llanta en bronce
MAT = {'gloassywhitemat': ([.5] * 3, .2, 0, 4000), 'whitemat': ([.7] * 3, .25, .2, 3000), 'CarpaintGlossBlack': ([.008] * 3, .2, .1, 14000), 'CarpaintMetallicDarkGrey': ([.09, .092, .1], .3, .8, 12000), 'chrome_a': ([.62] * 3, .12, 1, 14000), 'chrome_b': ([.5] * 3, .16, 1, 12000),
       'redg': ([.32, .004, .006], .2, 0, 9000), 'blackmatt2b': (K, .75, 0, 18000), 'goldstripe': ([.55, .012, .016], .32, .1, 9000), 'redlogo': ([.6, .01, .012], .25, .2, 9000), 'redlogob': ([.6, .01, .012], .25, .2, 5000), 'CarpaintMatteBlack': ([.009] * 3, .5, .2, 22000), 'Leather_all': ([.022, .022, .024], .82, 0, 1e9),
       'CarbonFiberBlack': ([.016, .017, .019], .22, .3, 20000), 'CarbonFiberBlackmatte': ([.02] * 3, .5, .2, 1e9), 'PianoBlack': ([.006] * 3, .1, 0, 1e9), 'gloassygreyishblackmat': (K, .15, 0, 1e9), 'mattblack': ([.004] * 3, .9, 0, 1e9), 'brakedisc': ([.55, .01, .015], .35, .1, 1e9), 'blackglossmat': (K, .3, .3, 1e9)}
for name, m, P, N, I, uv in D:
    if name.startswith('Wheel.Bk') or name.startswith('WheelBrake.Bk') or (m == 'disc' and P[:, 2].mean() < 0): continue      # valen las delanteras para los dos ejes
    if m in ('disc', 'tirerubber') or name.startswith('Wheel'):
        s = 'L' if P[:, 0].mean() > 0 else 'R'; Q = (P - hub['Ft.' + s]) * E; grp = ('caliper' if name.startswith('WheelBrake') else 'wheel') + s
        if m == 'disc': tex_put(grp, m, Q, N, I, uv, ro=.35, me=.8)
        elif m == 'tirerubber':
            r = np.hypot(Q[:, 1], Q[:, 2])[I].mean(1); out = (abs(P[I].mean(1)[:, 0]) > abs(hub['Ft.' + s][0]) + .02) & (r > .22 * E) & (r < .345 * E); print('   flanco', out.sum(), 'resto', (~out).sum())      # solo el flanco de fuera lleva dibujo
            u, i = np.unique(I[out], return_inverse=True); V = np.c_[Q[u], uv[u]]; q = slim(Q, N, I[~out], 9000, .002); add(groups, grp, 'solid', q[0], q[1], Z(q[0]), [.011] * 3, .9, 0, q[2])
            import meshoptimizer; J = np.unique(np.round(np.c_[Q[u], uv[u]], 4), axis=0, return_index=True, return_inverse=True); f, inv = J[1], J[2].reshape(-1); src = inv[i.reshape(-1, 3)].astype(np.uint32).ravel(); dst = np.zeros(len(src), np.uint32); e = np.zeros(1, np.float32); n = meshoptimizer.simplify(dst, src, np.ascontiguousarray(Q[u][f].astype(np.float32)), target_index_count=9000, target_error=.004, result_error=e)
            print('   flanco ->', n // 3); tex_put(grp, m, Q[u][f], N[u][f], dst[:n].reshape(-1, 3).astype(np.int64), uv[u][f], ro=.85)
        elif 'GoldenYell' in m: put(grp, 'solid', (Q, N, I), 9000, *WHEEL)
        elif m == 'chrome_a': put(grp, 'solid', (Q, N, I), 1500, [.5] * 3, .2, 1)
        else: put(grp, 'solid', (Q, N, I), *(lambda c: (c[3], *c[:3]))(MAT[m]))
        continue
    P = (P - [0, low, cz]) * E; c = P[I].mean(1)
    if m not in ('Leather_all', 'CarbonFiberBlack'):                 # el alerón, de fibra entero: el original trae cada punta de un color
        w = (c[:, 1] > 1.06) & (c[:, 2] < -1.72)
        if w.any(): put('body', 'solid', take(P, N, I, w), 6000, *MAT['CarbonFiberBlack'][:3])
        if w.all(): continue
        P, N, I, uv = (lambda u, i: (P[u], N[u], i.reshape(-1, 3), uv[u]))(*np.unique(I[~w], return_inverse=True)); c = P[I].mean(1)
    if m == 'Leather_all':
        l = parts(P, I); k = next(q for q in np.unique(l) if (l == q).sum() > 2000 and abs(P[I[l == q]].reshape(-1, 3).mean(0)[0] - .345) < .06 and P[I[l == q]].reshape(-1, 3).min(0)[1] > .7); S = take(P, N, I, l == k); rim = S[0]; o = (rim.min(0) + rim.max(0)) / 2
        far = rim[np.linalg.norm(rim - rim.mean(0), axis=1) > .13]; ax = np.linalg.eigh(np.cov((far - far.mean(0)).T))[1][:, 0]; ax[0] = 0; ax /= np.linalg.norm(ax); ax *= -np.sign(ax[2]); up = np.array([0, 1., 0]) - ax * ax[1]; up /= np.linalg.norm(up); SB = np.stack([np.cross(up, ax), up, ax], 1); q = far @ SB; SC = SB @ ((q.min(0) + q.max(0)) / 2); print('volante', SC.round(3), 'eje', ax.round(2), 'r', np.ptp(q, 0).round(3))
        near = lambda V, J: np.linalg.norm((V[J].mean(1) - SC) @ SB * [1, 1, 1.6], axis=1) < .2
        put('steer', 'solid', ((S[0] - SC) @ SB, S[1] @ SB, S[2]), 1e9, *MAT[m][:3]); put('body', 'solid', take(P, N, I, l != k), 1e9, *MAT[m][:3])
    elif m == 'CarpaintMetallicBlack': put('body', 'paint', (P, N, I), 62000, err=.0015)
    elif m == 'PlasticGlassWhitewindshield': put('body', 'glass', (P, N, I), 6000)
    elif m == 'PlasticGlassWhite':
        for s, cl in ((c[:, 2] > 0, 'lens'), (c[:, 2] <= 0, 'rlens')): put('body', cl, take(P, N, I, s), 5000)
    elif m == 'PlasticGlassRed': put('body', 'rlens', (P, N, I), 6000)
    elif m == 'headlight': put('body', 'drl', (P, N, I))
    elif m == 'taillight': put('body', 'tail', (P, N, I))
    elif m == 'plate': tex_put('body', m, P, N, I, uv, ro=.4)
    else: put('body', 'solid', (P, N, I), *(lambda q: (q[3], *q[:3]))(MAT[m]), err=.004)
h = {k: (v - [0, low, cz]) * E for k, v in hub.items()}
for s in (1, -1):
    for e, x in (('Ft', .9), ('Bk', .96)): put('body', 'solid', arch(.6 * s, x * s, R * E, float(h[e + '.L'][2]), .405), 1e9, [.006] * 3, .95)
write('gtr', groups, {'atlas': atlas}, {'R': round(R * E, 4), 'front': round(float(h['Ft.L'][2]), 4), 'rear': round(float(h['Bk.L'][2]), 4), 'track': [round(float((h[k + '.L'][0] - h[k + '.R'][0]) / 2), 4) for k in ('Ft', 'Bk')], 'steer': SC.round(4).tolist(), 'steerAxes': SB.T.round(5).tolist()},
      {'title': 'Nissan GT-R R35', 'author': 'sin identificar en el archivo', 'license': 'por confirmar', 'changes': 'escalado, piezas fundidas y simplificadas, colores, materiales y matrícula rehechos'})
