#!/usr/bin/env python3
"""Prepara el Porsche 911 GT3 RS (991) de ChevroletSS para el juego: python3 tools/build-gt3rs.py porsche_911_gt3.glb
Misma salida que build-m4.py, sin texturas: assets/car/gt3rs.glb. Conserva el interior completo del original. Las ruedas traseras,
más anchas y altas, van en grupos aparte (wheelLr, caliperLr...). Necesita numpy y pillow."""
from carglb import *

D = []
for r in g['scenes'][0]['nodes']:
    for name, p, M in walk(r, np.eye(4)):
        P = acc(p['attributes']['POSITION']) @ M[:3, :3].T + M[:3, 3]; N = acc(p['attributes']['NORMAL']) @ np.linalg.inv(M[:3, :3]); N /= np.linalg.norm(N, axis=1, keepdims=True) + 1e-12
        D.append((int(name.split('_')[1]), p['material'], P, N, acc(p['indices']).reshape(-1, 3).astype(np.int64)))
tires = [d for d in D if d[1] == 6]; low = min(d[2][:, 1].min() for d in tires)
for d in D: d[2][:, 1] -= low                                        # el suelo, a cero
groups = {}
def put(grp, cl, P, N, I, col=(.5,) * 3, ro=.5, me=0.): add(groups, grp, cl, P, N, np.zeros((len(P), 2), np.float32), col, ro, me, I)

# --- ruedas, discos y pinzas ---
hub, size = {}, {}
for _, _, P, _, _ in tires: k = ('L' if P[:, 0].mean() > 0 else 'R') + ('' if P[:, 2].mean() > 0 else 'r'); hub[k] = (P.min(0) + P.max(0)) / 2; size[k] = np.ptp(P[:, 1]) / 2
W = {5: ('wheel', [.02, .021, .023], .32, .85), 6: ('wheel', [.011] * 3, .9, 0), 40: ('wheel', [.4] * 3, .35, .95), 2: ('caliper', [.6, .012, .015], .35, .1), 3: ('caliper', [.75] * 3, .4, 0)}
# --- volante: gira aparte, con el origen en su centro ---
STEER = set(range(100, 125, 2)); rim = next(d for d in D if d[0] == 110)[2]; SC = (rim.min(0) + rim.max(0)) / 2; q = rim - SC; q = q[abs(q[:, 1]) > .1]; a = float(np.arctan(np.polyfit(q[:, 1], q[:, 2], 1)[0]))
SB = np.stack([[-1, 0, 0], [0, np.cos(a), np.sin(a)], [0, np.sin(a), -np.cos(a)]], 1).astype(float); print('volante', SC.round(3), 'inclinación', round(a, 3))
# --- materiales: color, rugosidad y metal ---
K, SAT = [.012] * 3, [.02] * 3
MAT = {1: (K, .7, 0), 4: ([.008] * 3, .6, 0), 7: ([.7] * 3, .3, .6), 8: ([.02] * 3, .6, 0), 9: (K, .65, 0), 10: ([.3] * 3, .3, .9), 11: (K, .75, 0), 12: ([.5] * 3, .5, .5), 13: ([.1] * 3, .5, 0), 14: ([.3] * 3, .7, 0), 15: ([.004] * 3, .85, 0), 16: ([.045] * 3, .9, 0),
       17: ([.05, .05, .053], .85, 0), 18: ([.02] * 3, .95, 0), 19: ([.05] * 3, .85, 0), 20: ([.12] * 3, .6, .3), 21: (K, .74, 0), 22: ([.03] * 3, .3, .1), 23: (SAT, .8, 0), 25: ([.028] * 3, .8, 0), 27: ([.09] * 3, .5, .6), 28: ([.7, .5, .15], .4, .6), 29: ([.03] * 3, .8, 0),
       30: ([.75] * 3, .03, 1), 32: ([.4] * 3, .8, 0), 36: ([.3, .01, .012], .85, 0), 37: ([.03] * 3, .95, 0), 38: ([.022] * 3, .95, 0), 39: ([.02] * 3, .6, 0), 42: ([.014] * 3, .5, 0), 46: ([.13] * 3, .1, 0), 47: ([.6] * 3, .18, 1), 48: ([.014] * 3, .4, .2), 49: ([.5, .49, .47], .22, 1), 50: ([.6, .4, .08], .35, .8), 51: ([.3, .008, .01], .3, 0), 54: ([.008] * 3, .3, 0), 55: ([.02] * 3, .9, 0)}
SKIP = {26, 31, 34, 35, 53}                                          # rótulos sin textura y cristales repetidos
for i, m, P, N, I in D:
    if i == 20: continue                                             # llanta duplicada
    z = P[:, 2].mean()
    if m in W:
        grp, *c = W[m]; k = ('L' if P[:, 0].mean() > 0 else 'R') + ('' if z > 0 else 'r'); put(grp + k, 'solid', P - hub[k], N, I, *c)
    elif i in STEER:
        c = ([.5, .33, .01], .7, 0) if i == 122 else MAT[m]; put('steer', 'solid', (P - SC) @ SB, N @ SB, I, *c)
    elif m in SKIP: continue
    elif m in (43, 24, 33): put('body', 'paint', P, N, I)             # chapa y jaula, del color del coche
    elif m == 52: put('body', 'glass', P, N, I)
    elif m == 41: put('body', 'lens' if z > 0 else 'rlens', P, N, I)
    elif m == 44: put('body', 'tail', P, N, I)
    elif m == 45: put('body', 'brake', P, N, I)
    elif m == 0:                                                     # luces: diurnas delante, piloto y freno detrás
        for f, cl in ((True, 'drl'), (False, 'brake' if P[:, 1].mean() > .8 else 'tail')):
            s = (P[I].mean(1)[:, 2] > 0) == f
            if s.any(): put('body', cl, P, N, I[s])
    else: put('body', 'solid', P, N, I, *MAT[m])
write('gt3rs', groups, {}, {'R': round(float(size['L']), 4), 'Rr': round(float(size['Lr']), 4), 'front': round(float(hub['L'][2]), 4), 'rear': round(float(hub['Lr'][2]), 4), 'track': [round(float((hub['L' + e][0] - hub['R' + e][0]) / 2), 4) for e in ('', 'r')], 'steer': SC.round(4).tolist(), 'steerAxes': SB.T.round(5).tolist()},
      {'title': 'Porsche 911 GT3', 'author': 'ChevroletSS (https://sketchfab.com/ChevroletSS)', 'source': 'https://sketchfab.com/3d-models/porsche-911-gt3-78d5c47ab2554c2592b7e499179a0792', 'license': 'CC BY 4.0', 'changes': 'piezas fundidas por material, materiales rehechos y rótulos sin textura quitados'})
