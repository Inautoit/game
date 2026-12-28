#!/usr/bin/env python3
"""Prepara el Toyota Supra MK4 de Harsh Wakchaure para el juego: python3 tools/build-supra.py supra_by_rogerharsh.glb
Misma salida que build-m4.py, assets/car/supra.glb y la matrícula en supra_atlas.jpg. El original está girado, y le falta medio capó, media luna y medio
cristal trasero, que aquí se completan por simetría. Tiene su salpicadero; asientos y volante, añadidos. Necesita numpy, pillow y meshoptimizer."""
from carglb import *
from meshes import *
from PIL import ImageDraw, ImageFont

D = []
for r in g['scenes'][0]['nodes']:
    for name, p, M in walk(r, np.eye(4)):
        P = acc(p['attributes']['POSITION']) @ M[:3, :3].T + M[:3, 3]; N = acc(p['attributes']['NORMAL']) @ np.linalg.inv(M[:3, :3]); N /= np.linalg.norm(N, axis=1, keepdims=True) + 1e-12
        D.append([name, g['materials'][p['material']]['name'].strip(), P, N, acc(p['indices']).reshape(-1, 3).astype(np.int64)])
tyre = {n: (P.min(0) + P.max(0)) / 2 for n, m, P, N, I in D if m.startswith('tyre1')}; C = np.array(list(tyre.values())); assert len(C) == 4
mid = lambda front: C[(C[:, 0] > 0) == front].mean(0)
f = mid(True) - mid(False); a = np.arctan2(f[2], f[0]); O = (mid(True) + mid(False)) / 2; print('girado', np.degrees(a).round(2), 'grados')
A = np.concatenate([d[2] for d in D if d[0].startswith(('MID', 'BUMPER', 'BACKTOP'))]); ex = np.array([np.cos(a), 0, np.sin(a)]); ez = np.array([-np.sin(a), 0, np.cos(a)]); B = np.stack([ez, [0, 1, 0], ex], 1)          # morro a +z, izquierda a +x
if np.linalg.det(B) < 0: B[:, 0] *= -1
E = 4.514 / np.ptp(A @ ex); low = min(d[2][:, 1].min() for d in D if d[1].startswith('tyre1')); O[1] = low
def orient(P, N, I):
    """Caras y normales, del mismo lado: varias piezas vienen reflejadas."""
    q = P[I]; F = np.cross(q[:, 1] - q[:, 0], q[:, 2] - q[:, 0]); return I[:, ::-1] if (F * N[I].sum(1)).sum() < 0 else I
for d in D: d[2] = (d[2] - O) @ B * E; d[3] = d[3] @ B; d[4] = orient(*d[2:5])
H = {('L' if q[0] > 0 else 'R') + ('' if q[2] > 0 else 'r'): q for q in (C - O) @ B * E}; R = float(np.ptp(next(d[2] for d in D if d[1].startswith('tyre1'))[:, 1]) / 2); print('ruedas', {k: v.round(3).tolist() for k, v in H.items()}, 'R', round(R, 3))
b = np.concatenate([d[2] for d in D if d[0].startswith('MID')]); print('centro de la carrocería', b.min(0).round(2), b.max(0).round(2))
groups = {}; Z = lambda P: np.zeros((len(P), 2), np.float32)
def put(grp, cl, mesh, n=1e9, col=(.5,) * 3, ro=.5, me=0., err=.002):
    k = len(mesh[2]); P, N, I = slim(*mesh, n, err); add(groups, grp, cl, P, N, Z(P), col, ro, me, I)
    if k > n: print('   ', grp, cl, k, '->', len(I))
K = [.012] * 3
WH = (('tyre1', [.011] * 3, .9, 0, 5000), ('Tyre Text White', [.5] * 3, .8, 0, 700), ('Tyre Text', None, 0, 0, 0), ('Paint Black', [.025, .026, .028], .3, .7, 1700), ('Paint Orange', [.45, .2, .05], .35, .7, 400), ('stainless', [.2] * 3, .3, .9, 1500), ('Material.alloy satin', [.5] * 3, .35, .9, 500), ('Material.alloy', [.55] * 3, .25, 1, 700), ('Alu', [.45] * 3, .35, .9, 500), ('Material.copper', [.6, .33, .12], .3, .9, 400), ('Silver', [.6] * 3, .25, 1, 1500))
flip = np.array([-1, 1, 1])
for n, m, P, N, I in D:
    o = (P.min(0) + P.max(0)) / 2; k = min(H, key=lambda q: np.linalg.norm((H[q] - o)[1:]) + (9 if H[q][0] * o[0] < 0 else 0)); w = next((q for q in WH if m.startswith(q[0])), None)
    if w:
        if k.endswith('r') or not w[1]: continue                                 # las cuatro ruedas son iguales
        q = (P - H[k], N, I); r = np.hypot(q[0][:, 1], q[0][:, 2]); put('wheel' + k, 'solid', q, w[4], *w[1:4], err=.003); continue
    z = o[2]; q = (P, N, I)
    if n in ('HUD', 'frontglass', 'frontglass.001', 'Plane.006'): e = P[:, 0]; e = float(e.max() if e.mean() < 0 else e.min()); P = P.copy(); P[abs(P[:, 0] - e) < .014, 0] = e; q = (P, N, I); q = join([q, (P * flip + [2 * e, 0, 0], N * flip, I[:, ::-1])])
    if n.startswith(('FRONTSKIRT', 'SIDESKIRT')): q = melt(P, I, len(I), 1e-6)
    if n.startswith('DOOR'): s = np.sign(P[:, 0].mean()); V = P - [.035 * s, 0, 0]; put('body', 'solid', take(V, N, I, V[I][:, :, 1].max(1) < .93), 1500, [.016] * 3, .85)      # panel interior de la puerta
    if m == 'Material.003': put('body', 'paint', q, {'sidefender': 9000, 'MID-BODY': 26000, 'BUMPER': 15000}.get(n.split('.')[0], 1e9), err=.0012)
    elif m == 'Material.010' or m == 'Material.008' and n == 'frontglass.001': put('body', 'glass', q) if m == 'Material.010' else put('body', 'solid', q, 1e9, K, .4)
    elif m == 'Material.009': put('body', 'lens', q)
    elif m == 'glass': put('body', 'rlens', q)
    elif m in ('redlight', 'redem'):
        if m == 'redlight': put('body', 'tail', join([q, (P, -N, I[:, ::-1])]))
    elif m == 'Material.019': put('body', 'drl', join([q, (P, -N, I[:, ::-1])]))
    elif m.startswith('SUPRA_95_BODY.01') or m in ('Material.007', 'SUPRA_95_BODY.002'): put('body', 'solid', q, 1e9, *(([.6, .2, .03], .2, .1) if m in ('Material.007', 'SUPRA_95_BODY.002', 'SUPRA_95_BODY.014') else ([.55] * 3, .15, .6)))
    elif m in ('SUPRA_95_BODY.004', 'Material.021'): put('body', 'solid', q, 1e9, *(([.02] * 3, .35, .3) if m.startswith('S') else ([.6] * 3, .12, 1)))
    elif m.startswith('chrome'): put('body', 'solid', q, 1e9, [.75] * 3, .03, 1)
    elif m in ('Material.004', 'Material.005', 'Material.006', 'Material.014', 'Material.018'): put('body', 'solid', q, 1e9, [.55] * 3, .2, 1)
    elif m == 'Material.017': put('body', 'solid', q, 1e9, [.5] * 3, .2, 1)
    elif m == 'Material':                                            # matrícula
        lo, hi = P.min(0), P.max(0); add(groups, 'body', 'atlas', P, N, np.stack([.99 - .98 * (P[:, 0] - lo[0]) / (hi[0] - lo[0]), .01 + .98 * (hi[1] - P[:, 1]) / (hi[1] - lo[1])], 1), [1, 1, 1], .4, 0, I); print('matrícula', (hi - lo).round(3))
    else: put('body', 'solid', q, 1e9, *((K, .8, 0) if n == 'CHASSIS' else ([.01] * 3, .35, 0)))

# --- discos y pinzas ---
def disc(R0, w, nu=48):
    """Disco con el eje en x."""
    u = np.arange(nu) * 2 * np.pi / nu; c = np.stack([0 * u, np.cos(u), np.sin(u)], 1); P, N, I = [], [], []
    for x, n in ((w, 1), (-w, -1)): o = sum(map(len, P)); P.append(np.concatenate([[[x, 0, 0]], c * R0 + [x, 0, 0]])); N.append(np.tile([n, 0., 0], (nu + 1, 1))); I.append([[o, o + 1 + i, o + 1 + (i + 1) % nu] for i in range(nu)])
    o = sum(map(len, P)); P += [c * R0 + [w, 0, 0], c * R0 - [w, 0, 0]]; N += [c, c]; I.append([q for i in range(nu) for q in ([o + i, o + nu + i, o + (i + 1) % nu], [o + (i + 1) % nu, o + nu + i, o + nu + (i + 1) % nu])]); return np.concatenate(P), np.concatenate(N), np.concatenate(I)
for s, k in (('L', 1), ('R', -1)):
    put('wheel' + s, 'solid', disc(.165, .013), 1e9, [.33] * 3, .35, .95); put('caliper' + s, 'solid', ball([.015 * k, .02, .135], [.05, .08, .036]), 1e9, [.02] * 3, .35, .1)

# --- interior a la vista desde fuera; volante a la derecha: es un coche japonés ---
G2 = [.03] * 3
for x in (.35, -.35):
    for c, r, t in (([x, .30, -.10], [.24, .09, .27], 0), ([x, .59, -.44], [.235, .33, .085], -.32), ([x, .90, -.56], [.12, .085, .05], -.28)): put('body', 'solid', ball(c, r, a=t), 1e9, K, .75)
    put('body', 'solid', ball([x, .60, -.395], [.12, .25, .08], a=-.32), 1e9, [.09] * 3, .85)
SC = np.array([-.35, .73, .24]); a = .4; SB = np.stack([[-1, 0, 0], [0, np.cos(a), np.sin(a)], [0, np.sin(a), -np.cos(a)]], 1).astype(float)
put('steer', 'solid', ring(.18, .017), 1e9, K, .55); put('steer', 'solid', ball([0, 0, -.01], [.07, .06, .025]), 1e9, K, .6)
for q in (0, np.pi, -np.pi / 2): put('steer', 'solid', ball([np.cos(q) * .11, np.sin(q) * .11, 0], [.09, .018, .008] if q != -np.pi / 2 else [.018, .09, .008]), 1e9, G2, .4)
q = np.linspace(-.56, .56, 25); P = np.concatenate([np.stack([q, 1.176 - .19 * q * q, 0 * q - .06], 1), np.stack([q, 1.143 - .15 * q * q, .088 - .10 * q * q], 1)]); i = np.arange(24)      # remate del techo: había una rendija sobre el parabrisas
put('body', 'solid', (P, np.tile([0., -1, 0], (50, 1)), np.concatenate([np.stack([i, i + 1, i + 25], 1), np.stack([i + 1, i + 26, i + 25], 1)])), 1e9, K, .9)
for s in (1, -1):
    for z in (H['L'][2], H['Lr'][2]): put('body', 'solid', arch(.52 * s, .86 * s, R, float(z), .385), 1e9, [.006] * 3, .95)
plate = Image.new('RGB', (512, 256), (228, 231, 234)); d = ImageDraw.Draw(plate); d.rounded_rectangle((8, 8, 503, 247), 18, outline=(20, 70, 50), width=6); F = lambda n: ImageFont.truetype('DejaVuSans-Bold.ttf', n); d.text((256, 62), 'ALTA MONTAÑA', font=F(36), fill=(20, 70, 50), anchor='mm'); d.text((256, 155), '2JZ-94', font=F(116), fill=(20, 70, 50), anchor='mm')
write('supra', groups, {'atlas': plate}, {'R': round(R, 4), 'front': round(float((H['L'] + H['R'])[2] / 2), 4), 'rear': round(float((H['Lr'] + H['Rr'])[2] / 2), 4), 'track': [round(float((H['L' + e][0] - H['R' + e][0]) / 2), 4) for e in ('', 'r')], 'steer': SC.tolist(), 'steerAxes': SB.T.round(5).tolist()},
      {'title': 'Supra', 'author': 'Harsh Wakchaure (rogerharsh_w)', 'license': 'por confirmar', 'changes': 'enderezado y escalado, piezas fundidas y simplificadas, capó y cristales completados, materiales rehechos, asientos, volante y frenos añadidos'})
