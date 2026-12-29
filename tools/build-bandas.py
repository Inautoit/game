"""Versiones ligeras de los coches reales para el tráfico, las bandas y la quedada de Tokio.

Sale de los GLB ya preparados en assets/car: se tira lo que no se ve desde fuera y se simplifica en dos niveles (cerca y lejos).
Uso: python3 tools/build-bandas.py   ->   assets/map/tokio/coches.bin y coches.json
Vértice, 16 bytes: posición int16 x3 (1/4096 m), tipo uint8, brillo uint8 | normal int8 x3, metal uint8 | color uint8 x3 + relleno
Tipos: 0 pieza, 1 chapa (se pinta), 2 cristal, 3 luz blanca, 4 piloto
"""
import json, os, struct, sys
from multiprocessing import Pool
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import meshes as ME
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'); OUT = os.path.join(ROOT, 'assets/map/tokio')
KIND = {'paint': 1, 'glass': 2, 'drl': 3, 'lens': 3, 'tail': 4, 'brake': 4, 'rlens': 4, 'solid': 0, 'atlas': 0, 'carbon': 0}
T = {5120: ('i1', 127), 5121: ('u1', 255), 5122: ('<i2', 32767), 5123: ('<u2', 65535), 5125: ('<u4', 1), 5126: ('<f4', 1)}; NC = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4}

def load(f):
    b = open(f, 'rb').read(); n = struct.unpack('<I', b[12:16])[0]; j = json.loads(b[20:20 + n]); B = b[28 + n:]
    def acc(i):
        a = j['accessors'][i]; v = j['bufferViews'][a['bufferView']]; t, q = T[a['componentType']]; c = NC[a['type']]; o = v.get('byteOffset', 0) + a.get('byteOffset', 0); sz = np.dtype(t).itemsize * c; st = v.get('byteStride') or sz
        r = np.frombuffer(B, np.uint8, st * (a['count'] - 1) + sz, o); r = np.lib.stride_tricks.as_strided(r, (a['count'], sz), (st, 1)).copy().view(t).reshape(a['count'], c); return r / q if a.get('normalized') else r
    parts, info = {}, None
    for x in j['nodes']:
        info = x.get('extras', info) if x.get('extras', {}).get('steer') else info
        if 'mesh' not in x: continue
        grp, mat = x['name'].rsplit('_', 1); p = j['meshes'][x['mesh']]['primitives'][0]; A = p['attributes']; P = acc(A['POSITION']).astype(float); N = acc(A['NORMAL']).astype(float); I = acc(p['indices']).reshape(-1, 3).astype(np.int64)
        C = acc(A['COLOR_0'])[:, :3].astype(float) if 'COLOR_0' in A else np.full((len(P), 3), {'paint': 1, 'glass': .01, 'tail': .30, 'brake': .30, 'rlens': .30}.get(mat, .5 if mat in ('drl', 'lens') else .05)); k = next((q for q in A if q.upper() == '_RM'), None); R = acc(A[k]).astype(float) if k else np.full((len(P), 2), [.35, 0.])
        parts.setdefault(grp, []).append((mat, P, N, I, C, R))
    return parts, info

def seen(L, res=.012, n=900_000):
    """Qué triángulos se ven desde fuera, mirando la carrocería desde 26 lados."""
    Q = np.concatenate([P[I] for _, P, _, I, *_ in L]); a = np.linalg.norm(np.cross(Q[:, 1] - Q[:, 0], Q[:, 2] - Q[:, 0]), axis=1) / 2; r = np.random.default_rng(3); m = np.maximum(1, np.minimum(400, a / a.sum() * n)).astype(int); t = np.repeat(np.arange(len(Q)), m); u, v = r.random(len(t)), r.random(len(t)); s = u + v > 1; u[s], v[s] = 1 - u[s], 1 - v[s]
    X = Q[t, 0] + (Q[t, 1] - Q[t, 0]) * u[:, None] + (Q[t, 2] - Q[t, 0]) * v[:, None]; ok = np.zeros(len(Q), bool)
    for d in [(x, y, z) for x in (-1, 0, 1) for y in (-.25, .35, 1) for z in (-1, 0, 1) if x or z or y == 1]:
        d = np.array(d, float); d /= np.linalg.norm(d); e = np.cross(d, [0, 1, 0] if abs(d[1]) < .9 else [1, 0, 0]); e /= np.linalg.norm(e); f = np.cross(d, e); i = ((X @ e + 4) / res).astype(int) * 4000 + ((X @ f + 4) / res).astype(int); z = X @ d; o = np.lexsort((-z, i)); j = i[o]; first = np.r_[True, j[1:] != j[:-1]]; top = z[o][first][np.cumsum(first) - 1]; ok[t[o][z[o] > top - .03]] = True
    out, p = [], 0
    for mat, P, N, I, C, R in L: out.append((mat, P, N, I[ok[p:p + len(I)]], C, R)); p += len(I)
    return out

def sloppy(P, N, I, n):
    """Último recurso: agrupa vértices cercanos aunque se pierda algo de forma. Se queda con vértices originales, así que las normales valen."""
    import meshoptimizer; V = np.ascontiguousarray(P.astype(np.float32)); src = I.astype(np.uint32).ravel(); dst = np.zeros(len(src), np.uint32); e = np.zeros(1, np.float32); m = meshoptimizer.simplify_sloppy(dst, src, V, target_index_count=n * 3, target_error=.2, result_error=e); return ME.take(P, N, dst[:m].reshape(-1, 3).astype(np.int64), slice(None))

def reduce(L, total, share, err):
    out = []
    for mat, P, N, I, C, R in L:
        if not len(I): continue
        want = share.get(mat, .03) * total; c = np.round(C[I[:, 0]] * 6).astype(int); key = c[:, 0] * 100 + c[:, 1] * 10 + c[:, 2]
        q = P[I]; ar = np.linalg.norm(np.cross(q[:, 1] - q[:, 0], q[:, 2] - q[:, 0]), axis=1); ks = sorted({*key}, key=lambda k: -ar[key == k].sum())[:5]; tot = sum(ar[key == k].sum() for k in ks)
        for k in ks:
            s = key == k; w = ar[s].sum() / tot; J = I[s]; n = max(12, int(want * w)); cc = np.median(C[J].reshape(-1, 3), 0); rr = np.median(R[J].reshape(-1, 2), 0)
            if w < .01: continue
            u, ii = np.unique(J, return_inverse=True); p, no, i = ME.slim(P[u], N[u], ii.reshape(-1, 3), n, err)
            if len(i) > n * 1.5: p, no, i = ME.melt(np.round(P[u], 3), ii.reshape(-1, 3), n, .05)
            if len(i) > n * 1.5: p, no, i = sloppy(P[u], N[u], ii.reshape(-1, 3), n)
            out.append((KIND[mat], p, no, i, cc, rr))
    return out

def pack(L):
    V, I, o = [], [], 0
    for k, P, N, J, c, r in L:
        a = np.zeros(len(P), np.dtype([('p', '<i2', 3), ('k', 'u1'), ('r', 'u1'), ('n', 'i1', 3), ('m', 'u1'), ('c', 'u1', 4)])); a['p'] = np.round(np.clip(P, -7.9, 7.9) * 4096); a['k'] = k; a['r'] = min(255, r[0] * 255); a['m'] = min(255, r[1] * 255); a['n'] = np.round(N * 127); a['c'][:, :3] = np.round(np.clip(c, 0, 1) ** (1 / 2.2) * 255); V.append(a); I.append(J + o); o += len(P)
    V = np.concatenate(V); I = np.concatenate(I).ravel(); u, inv = np.unique(V, return_inverse=True); I = inv.ravel()[I]; assert len(u) < 65536; return u.tobytes(), I.astype('<u2').tobytes(), len(u), len(I)

def make(car):
    parts, info = load(os.path.join(ROOT, 'assets/car', car + '.glb')); body = seen(parts['body']); wr = seen(parts['wheelL'], .006, 200_000); q = np.concatenate([P[I.ravel()] for _, P, _, I, *_ in body])
    near = reduce(body, 9500, {'paint': .46, 'solid': .33, 'glass': .06, 'tail': .05, 'drl': .04, 'rlens': .03}, .004); far = reduce([b for b in body if b[0] not in ('lens', 'atlas', 'carbon', 'brake')], 900, {'paint': .55, 'solid': .28, 'glass': .10, 'tail': .05, 'drl': .04}, .05); wheel = reduce(wr, {'supra': 1500}.get(car, 1000), {'solid': 1}, .006); WF = reduce(wr, 90, {'solid': 1}, .08)
    for i in range(4):
        g = -1 if i % 2 else 1; off = np.array([g * info['track'][i // 2], info.get('Rr', info['R']) if i > 1 else info['R'], info['front'] if i < 2 else info['rear']]); far += [(k, p * [g, 1, 1] + off, n * [g, 1, 1], t if g > 0 else t[:, ::-1], c, r) for k, p, n, t, c, r in WF]
    print(car, 'visto', sum(len(b[3]) for b in body), 'de', sum(len(b[3]) for b in parts['body']), '| tri', *[sum(len(x[3]) for x in L) for L in (near, far, wheel)], flush=True)
    return car, [pack(x) for x in (near, far, wheel)], {'R': info['R'], 'Rr': info.get('Rr', info['R']), 'zf': info['front'], 'zr': info['rear'], 'track': info['track'], 'z': [round(float(q[:, 2].min()), 3), round(float(q[:, 2].max()), 3)], 'w': round(float(abs(q[:, 0]).max()), 3)}

if __name__ == '__main__':
    os.makedirs(OUT, exist_ok=True); blob, J = b'', {}
    with Pool(min(4, os.cpu_count())) as pool: res = pool.map(make, ['supra', 'gtr', 'm4', 'r8', 'gt3rs', 'golf', 'dodge'], 1)
    for car, L, info in res:
        J[car] = info
        for k, (v, i, nv, ni) in zip(('near', 'far', 'wheel'), L): info[k] = [len(blob), nv, ni]; blob += v + i; blob += b'\0' * (-len(blob) % 4)
    open(os.path.join(OUT, 'coches.bin'), 'wb').write(blob); json.dump(J, open(os.path.join(OUT, 'coches.json'), 'w'), separators=(',', ':')); print(len(blob) // 1024, 'KB')
