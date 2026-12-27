#!/usr/bin/env python3
"""Aligera el Volkswagen Golf R 2019 de Ddiaz Design para el juego: python3 tools/build-golf.py volkswagen_golf_r.glb
Misma salida que build-m4.py: assets/car/golf.glb y sus texturas. Necesita numpy, pillow y meshoptimizer."""
import meshoptimizer
from carglb import *

parts = []
for r in g['scenes'][0]['nodes']:
    for name, p, M in walk(r, np.eye(4)):
        M = np.diag([100, 100, 100, 1.]) @ M; at = p['attributes']; P = acc(at['POSITION']) @ M[:3, :3].T + M[:3, 3]; N = acc(at['NORMAL']) @ np.linalg.inv(M[:3, :3]); N /= np.linalg.norm(N, axis=1, keepdims=True) + 1e-12
        parts.append([name, p['material'], P, N, acc(at['TEXCOORD_0']), acc(p['indices']).reshape(-1, 3).astype(np.int64), M[:3, 3]])

# --- atlas: textura -> hueco ---
tex_of = lambda m: g['materials'][m]['pbrMetallicRoughness'].get('baseColorTexture', {}).get('index')
SLOT = {0: (0, 0, 512, 512), 16: (0, 0, 512, 512), 2: (512, 0, 512, 512), 12: (0, 512, 256, 256), 13: (256, 512, 256, 256), 25: (512, 512, 256, 256)}
IMG = {t: image(t) for t in SLOT}; atlas = Image.new('RGB', (1024, 768))
for t, (x, y, w, h) in SLOT.items():
    if t != 16: atlas.paste(IMG[t].resize((w, h), Image.LANCZOS), (x, y))
carbon = image(21).resize((256, 256), Image.LANCZOS); LIN = {t: (np.asarray(i, np.float64) / 255) ** 2.2 for t, i in IMG.items()}

# --- materiales sin textura útil: color, rugosidad, metal ---
FIX = {4: ([.004] * 3, .15, 0), 5: ([.018] * 3, .85, 0), 7: ([.012] * 3, .6, 0), 8: ([.006] * 3, .12, .1), 16: ([.75] * 3, .03, 1), 17: ([.015] * 3, .8, 0), 19: ([.011] * 3, .88, 0)}
CLS = {12: 'paint', 10: 'glass', 9: 'lens', 3: 'rlens', 18: 'carbon'}; SKIP = {6}      # 6: el motor, que no se ve
ROUGH = {0: .75, 1: .92, 2: .35, 13: .45, 14: .6, 15: .5, 11: .5, 20: .3}
def finish(m, c):
    """Los originales marcan como metal hasta el cuero; aquí solo lo son los tonos claros."""
    v = max(c); s = v - min(c)
    if m == 13 and (v > .28 or s > .1): return [min(1, q * 1.1) for q in c], .18, 1
    if m == 20: return ([.42, .43, .45], .3, .9) if v > .4 else (c, .5, .2)
    if m == 11: return c, .45, .7
    if m in (0, 1, 14, 15) and v > .3 and s < .1: return [.55, .56, .58], .3, .9
    return [max(.006, q) for q in c], ROUGH.get(m, .5), 0

# --- ruedas y volante ---
WH = {'L': 'Golf:Golf:Golf:Golf:Ani_Wheel_Scale_FL85', 'R': 'Golf:Golf:Golf:Golf:Ani_Wheel_FR76'}; CAL = {'L': 'Golf:SK_Brake_101_mo_material_2', 'R': 'Golf:Ani_Wheel_Caliper_FR10'}; DISC = {'L': 'Golf:Ani_Disc_Scale_FL6', 'R': 'Golf:Ani_Disc_Scale_FR6'}
one = lambda k: [p for p in parts if p[0].startswith(k + '_')]; hubs = np.array([p[6] for p in parts if p[1] == 19])          # los nombres engañan: manda la posición
near = lambda O: hubs[np.argmin(np.linalg.norm(hubs - O, axis=1))]
H = {k: one(WH[k])[0][6] for k in WH}; assert H['L'][0] > 0 > H['R'][0]; F, B = (hubs[hubs[:, 2] * d > 0] for d in (1, -1)); K = 1.03; R = K * np.ptp(one(WH['L'])[0][2][:, 1]) / 2 if one(WH['L'])[0][1] == 19 else K * np.ptp(one(WH['L'])[1][2][:, 1]) / 2; ground = hubs[:, 1].mean() - R
print('bujes', hubs.round(3).tolist(), 'R', R, 'suelo', ground)
wheelish = ('Golf:Golf:Golf:Golf:Ani_Wheel', 'Golf:SK_Brake', 'Golf:Ani_')
sw = next(p for p in parts if 'Body_Bones_101_mo_material_1_' in p[0])[2]; c0 = sw.mean(0); far = sw[np.linalg.norm(sw - c0, axis=1) > .13]
ax = np.linalg.eigh(np.cov((far - far.mean(0)).T))[1][:, 0]; ax *= -np.sign(ax[2]); up = np.array([0, 1, 0]) - ax * ax[1]; up /= np.linalg.norm(up); SB = np.stack([np.cross(up, ax), up, ax], 1); q = far @ SB; sc = SB @ ((q.min(0) + q.max(0)) / 2)

def split(I, uv, t):
    """Triángulos que solo usan la textura como paleta: se pasan a color de vértice. Devuelve (índice de color o -1, colores)."""
    im = LIN[t]; h, w = im.shape[:2]; T = uv[I]; T = T - np.floor(T.mean(1, keepdims=True)); s = np.concatenate([T, T.mean(1, keepdims=True), (T + T.mean(1, keepdims=True)) / 2], 1)
    c = im[np.clip((s[..., 1] * h).astype(int), 0, h - 1), np.clip((s[..., 0] * w).astype(int), 0, w - 1)]; flat = np.ptp(c, axis=1).max(1) < .03; m = np.round(np.median(c, 1) * 40).astype(int); u, i = np.unique(m, axis=0, return_inverse=True)
    return np.where(flat, i.reshape(-1), -1), u / 40, s.mean(1)
def compact(P, N, uv, I):
    u, i = np.unique(I, return_inverse=True); return P[u], N[u], uv[u], i.reshape(-1, 3)
def simplify(P, N, uv, I, keep, err):
    """Quita triángulos sin mover vértices, así se conservan normales y dibujo."""
    pf = np.round(P, 5).astype(np.float32); _, f, inv = np.unique(np.concatenate([pf, np.round(N, 2)], 1), axis=0, return_index=True, return_inverse=True); inv = inv.reshape(-1); J = inv[I]; V = pf[f]
    J = J[(J[:, 0] != J[:, 1]) & (J[:, 1] != J[:, 2]) & (J[:, 0] != J[:, 2])]; src = J.astype(np.uint32).ravel(); dst = np.zeros(len(src), np.uint32); e = np.zeros(1, np.float32)
    n = meshoptimizer.simplify(dst, src, np.ascontiguousarray(V), target_index_count=int(len(src) * keep) // 3 * 3, target_error=err, result_error=e); return compact(P[f], N[f], uv[f], dst[:n].reshape(-1, 3).astype(np.int64))

groups = {}
for name, m, P, N, uv, I, O in parts:
    if m in SKIP: continue
    grp = 'body'; P = P - [0, ground, 0]
    if name.startswith(wheelish):
        grp = None
        for s in 'LR':
            if name.startswith(WH[s] + '_') or name.startswith(DISC[s] + '_'): grp = 'wheel' + s
            if name.startswith(CAL[s] + '_'): grp = 'caliper' + s
        if not grp: continue
        P = (P + [0, ground, 0] - near(O)) * K
    if 'Body_Bones_101' in name: grp = 'steer'; P = (P + [0, ground, 0] - sc) @ SB; N = N @ SB
    t = tex_of(m); c = CLS.get(m)
    if c or m in FIX:
        col, ro, me = FIX.get(m, ([.75] * 3, .3, .3)); P, N, uv, I = compact(P, N, uv, I); add(groups, grp, c or 'solid', P, N, uv, col, ro, me, I); continue
    k, cols, mid = split(I, uv, t)
    if m == 2: k[P[I].mean(1)[:, 2] < 0] = -1          # los pilotos van enteros con su dibujo
    x, y, w, h = SLOT[t]
    for j in np.unique(k):
        J = I[k == j]
        if j < 0:
            sub = [('atlas', np.ones(len(J), bool))]
            if m == 2:
                u, v = mid[k == j].T; z = P[J].mean(1)[:, 2]; led = (z > 0) & (u > .85) & (v > .33); red = (z < 0) & (P[J].mean(1)[:, 1] > .65); sub = [('drl', led), ('tail', red), ('atlas', ~led & ~red)]
            for cl, s in sub:
                if not s.any(): continue
                T = uv[J[s]]; T = T - np.floor(T.mean(1, keepdims=True)); T = np.clip(T, 0, 1).reshape(-1, 2); V = J[s].ravel()
                add(groups, grp, cl, P[V], N[V], np.stack([(x + 1 + T[:, 0] * (w - 2)) / 1024, (y + 1 + T[:, 1] * (h - 2)) / 768], 1), [1, 1, 1], ROUGH.get(m, .5), .7 if m == 11 else 0, np.arange(len(V)).reshape(-1, 3))
        else:
            q = compact(P, N, uv, J); q = simplify(*q, .5, .002) if len(J) > 300 and grp in ('body', 'steer') else q; add(groups, grp, 'solid', q[0], q[1], q[2], *finish(m, cols[j].tolist()), q[3])
for k, p in {p[0]: p for p in parts if p[1] == 4}.items():
    J = p[5]; V = p[2]; a = V[J].mean(1)[:, 0] > .12
    for s in (a, ~a): q = V[np.unique(J[s])] - [0, ground, 0]; print('pantalla', q.min(0).round(3), q.max(0).round(3))
sc = sc - [0, ground, 0]; print('pinzas', [(p[0][:40], p[6].round(2).tolist()) for p in parts if 'Brake' in p[0] or 'Caliper' in p[0]])
write('golf', groups, {'atlas': atlas, 'carbon': carbon}, {'R': round(float(R), 4), 'front': round(float(F[:, 2].mean()), 4), 'rear': round(float(B[:, 2].mean()), 4), 'track': [round(float(abs(q[:, 0]).mean()), 4) for q in (F, B)], 'steer': sc.round(4).tolist(), 'steerAxes': SB.T.round(5).tolist()},
      {'title': '2019 Volkswagen Golf R', 'author': 'Ddiaz Design (https://sketchfab.com/ddiaz-design)', 'source': 'https://sketchfab.com/3d-models/2019-volkswagen-golf-r-ae63f9a1b236480588bd2e8dcce7b7b2', 'license': 'CC BY-NC-SA 4.0', 'changes': 'escalado, sin motor, piezas fundidas y simplificadas, materiales y texturas rehechos'},
      {'drl': 'atlas', 'tail': 'atlas'})
