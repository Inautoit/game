#!/usr/bin/env python3
"""Prepara el Audi R8 V10 de IPfuentes para el juego: python3 tools/build-r8.py audi_r8.glb
Misma salida que build-m4.py: assets/car/r8.glb y la matrícula en r8_atlas.jpg. El original no trae interior ni frenos: aquí se añaden
unos sencillos (el interior, en el grupo cabin); la cámara de conductor usa el de src/cockpit.js. Necesita numpy, pillow y meshoptimizer."""
from carglb import *
from meshes import *

D = []
for r in g['scenes'][0]['nodes']:
    for name, p, M in walk(r, np.eye(4)):
        P = acc(p['attributes']['POSITION']) @ M[:3, :3].T + M[:3, 3]; N = acc(p['attributes']['NORMAL']) @ np.linalg.inv(M[:3, :3]); N /= np.linalg.norm(N, axis=1, keepdims=True) + 1e-12
        D.append([name, p['material'], P, N, acc(p['indices']).reshape(-1, 3).astype(np.int64), acc(p['attributes']['TEXCOORD_0']) if 'TEXCOORD_0' in p['attributes'] else np.zeros((len(P), 2), np.float32)])
A = np.concatenate([d[2] for d in D]); lo, hi = A.min(0), A.max(0); E = 4.435 / (hi[2] - lo[2]); ground = min(d[2][:, 1].min() for d in D if d[1] == 0)          # 4,435 m de largo, el del coche real
for d in D: d[2] = (d[2] - [0, ground, 0]) * E
groups = {}; Z = lambda P: np.zeros((len(P), 2), np.float32)
def put(grp, cl, mesh, n=1e9, col=(.5,) * 3, ro=.5, me=0., err=.002):
    P, N, I = slim(*mesh, n, err); add(groups, grp, cl, P, N, Z(P), col, ro, me, I)
    if len(mesh[2]) > n: print('   ', grp, cl, len(mesh[2]), '->', len(I))

# --- ruedas: valen las delanteras para los dos ejes ---
T = {(a, b): next(d for d in D if d[0].startswith(f'{a}_{b}_wheel') and d[1] == 0)[2] for a in ('front', 'back') for b in ('left', 'right')}; hub = {k: (P.min(0) + P.max(0)) / 2 for k, P in T.items()}; R = float(np.ptp(T['front', 'left'][:, 1]) / 2)
def disc(R0, w, nu=48):
    """Disco con el eje en x."""
    u = np.arange(nu) * 2 * np.pi / nu; c = np.stack([0 * u, np.cos(u), np.sin(u)], 1); P, N, I = [], [], []
    for x, n in ((w, 1), (-w, -1)): o = sum(map(len, P)); P.append(np.concatenate([[[x, 0, 0]], c * R0 + [x, 0, 0]])); N.append(np.tile([n, 0., 0], (nu + 1, 1))); I.append([[o, o + 1 + i, o + 1 + (i + 1) % nu] for i in range(nu)])
    o = sum(map(len, P)); P += [c * R0 + [w, 0, 0], c * R0 - [w, 0, 0]]; N += [c, c]; I.append([q for i in range(nu) for q in ([o + i, o + nu + i, o + (i + 1) % nu], [o + (i + 1) % nu, o + nu + i, o + nu + (i + 1) % nu])]); return np.concatenate(P), np.concatenate(N), np.concatenate(I)
W = {0: ([.011] * 3, .9, 0, 1e9), 1: ([.4, .41, .43], .28, .9, 12000), 2: ([.75] * 3, .2, 1, 500), 3: ([.5] * 3, .3, .9, 700)}
for s, k, side in (('L', 1, 'left'), ('R', -1, 'right')):
    for n, m, P, N, I, _ in D:
        if n.startswith(f'front_{side}_wheel'): col, ro, me, t = W[m]; put('wheel' + s, 'solid', (P - hub['front', side], N, I), t, col, ro, me, .004)
    P, N, I = disc(.172, .014); put('wheel' + s, 'solid', (P + [.02 * k, 0, 0], N, I), 1e9, [.33] * 3, .35, .95); P, N, I = disc(.075, .03); put('wheel' + s, 'solid', (P + [.03 * k, 0, 0], N, I), 1e9, [.03] * 3, .5, .5)
    P, N, I = ball([.03 * k, .02, .142], [.05, .085, .038]); put('caliper' + s, 'solid', (P, N, I), 1e9, [.55, .01, .015], .35, .1)

# --- carrocería: color, rugosidad y metal de cada material ---
K = [.012] * 3; FIX = {7: ([.8] * 3, .1, .5), 8: ([.55] * 3, .15, .9), 9: ([.75] * 3, .05, 1), 10: ([.014, .014, .016], .28, .2), 13: ([.008] * 3, .45, .4), 17: ([.75, .16, .01], .35, 0), 21: ([.6] * 3, .2, 1), 22: ([.75] * 3, .03, 1), 24: (K, .75, 0), 2: ([.78] * 3, .15, 1)}
LIM = {'front_left_glass_lights': 1500, 'front_right_glass_lights': 1500, 'light_nets': 16000, 'back_bottom_net': 5000, 'audi_': 1200, 'net_front': 4000}
plate = image(g['materials'][23]['pbrMetallicRoughness']['baseColorTexture']['index']); at = []
for n, m, P, N, I, uv in D:
    if '_wheel_' in n: continue
    lim = next((v for k, v in LIM.items() if n.startswith(k)), 1e9); z = P[:, 2].mean(); q = (P, N, I)
    if m == 4: put('body', 'paint', q)
    elif m == 5: put('body', 'glass', q)
    elif m in (11, 12): put('body', 'lens', q)
    elif m == 6: put('body', 'drl', q)
    elif m in (14, 20): put('body', 'rlens', q)
    elif m == 16: put('body', 'brake', q)
    elif m in (15, 18, 19): put('body', 'tail', q)
    elif m == 23: add(groups, 'body', 'atlas', P, N, uv, [.75] * 3, .4, 0, I)
    else: col, ro, me = FIX[m]; put('body', 'solid', q, lim, *((([.05] * 3, .25, .9)) if n.startswith('front_plate_metal') else (col, ro, me)), err=.006)

# --- interior a la vista desde fuera ---
G2 = [.03] * 3
for x in (.36, -.36):
    for c, r, a in (([x, .34, .02], [.24, .09, .27], 0), ([x, .63, -.33], [.235, .33, .085], -.32), ([x, .95, -.45], [.12, .085, .05], -.28)): put('cabin', 'solid', ball(c, r, a=a), 1e9, K, .75)
    put('cabin', 'solid', ball([x, .64, -.285], [.12, .25, .08], a=-.32), 1e9, [.09] * 3, .85)
put('cabin', 'solid', ball([0, .66, .78], [.74, .1, .3]), 1e9, K, .85); put('cabin', 'solid', ball([0, .42, .2], [.11, .14, .6]), 1e9, G2, .6); put('cabin', 'solid', ball([0, .55, -.66], [.74, .32, .05], a=-.15), 1e9, K, .9)
SC = np.array([.36, .72, .44]); a = .4; SB = np.stack([[-1, 0, 0], [0, np.cos(a), np.sin(a)], [0, np.sin(a), -np.cos(a)]], 1).astype(float)
put('steer', 'solid', ring(.18, .017), 1e9, K, .55); put('steer', 'solid', ball([0, 0, -.01], [.07, .06, .025]), 1e9, K, .6)
for q in (0, np.pi, -np.pi / 2): put('steer', 'solid', ball([np.cos(q) * .11, np.sin(q) * .11, 0], [.09, .018, .008] if q != -np.pi / 2 else [.018, .09, .008]), 1e9, G2, .4)
write('r8', groups, {'atlas': plate}, {'R': round(R, 4), 'front': round(float(hub['front', 'left'][2]), 4), 'rear': round(float(hub['back', 'left'][2]), 4), 'track': [round(float((hub[e, 'left'][0] - hub[e, 'right'][0]) / 2), 4) for e in ('front', 'back')], 'steer': SC.tolist(), 'steerAxes': SB.T.round(5).tolist()},
      {'title': 'Audi R8 3D model', 'author': 'IPfuentes (https://sketchfab.com/IPfuentes)', 'source': 'https://sketchfab.com/3d-models/audi-r8-3d-model-d999506c52cf4313aad5220f4af2da6c', 'license': 'CC BY 4.0', 'changes': 'escalado, piezas fundidas y simplificadas, materiales rehechos, interior y frenos añadidos'})
