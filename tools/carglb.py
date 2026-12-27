"""Piezas comunes para aligerar un coche GLB: lectura, mallas fundidas y escritura cuantizada. El GLB de partida es el primer argumento."""
import json, io, os, struct, sys
import numpy as np
from PIL import Image

CT = {5120: np.int8, 5121: np.uint8, 5122: np.int16, 5123: np.uint16, 5125: np.uint32, 5126: np.float32}
NC = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4}
raw = open(sys.argv[1], 'rb').read(); jl = struct.unpack('<I', raw[12:16])[0]; g = json.loads(raw[20:20 + jl]); buf = raw[28 + jl:]
DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'assets', 'car')

def acc(i):
    a = g['accessors'][i]; v = g['bufferViews'][a['bufferView']]; t = CT[a['componentType']]; c = NC[a['type']]
    o = v.get('byteOffset', 0) + a.get('byteOffset', 0); st = v.get('byteStride') or t().itemsize * c
    return np.ndarray((a['count'], c), t, buf, o, (st, t().itemsize)).copy()
def image(t):
    v = g['bufferViews'][g['images'][g['textures'][t]['source']]['bufferView']]; o = v.get('byteOffset', 0)
    return Image.open(io.BytesIO(buf[o:o + v['byteLength']])).convert('RGB')
def local(n):
    if 'matrix' in n: return np.array(n['matrix']).reshape(4, 4).T
    x, y, z, w = n.get('rotation', [0, 0, 0, 1]); M = np.eye(4)
    R = np.array([[1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)], [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)], [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)]])
    M[:3, :3] = R * np.array(n.get('scale', [1, 1, 1])); M[:3, 3] = n.get('translation', [0, 0, 0]); return M
def walk(i, P):
    n = g['nodes'][i]; M = P @ local(n)
    if 'mesh' in n:
        for p in g['meshes'][n['mesh']]['primitives']: yield n['name'].split('_Material')[0].replace(' ', '_'), p, M
    for c in n.get('children', []): yield from walk(c, M)

def add(groups, grp, c, P, N, uv, col, ro, me, I):
    """Suma una pieza a su malla. col, ro y me: un valor para toda la pieza."""
    n = len(P); q = groups.setdefault((grp, c), [[], [], [], [], [], 0]); q[0].append(P); q[1].append(N); q[2].append(uv); q[3].append(np.tile(np.array([*col, 1.]), (n, 1))); q[4].append(I + q[5]); q[5] += n; q.append((n, ro, me))

def write(name, groups, tex, info, extras, textured={}):
    """groups: {(grupo, material): datos de add}. tex: atlas y carbon. textured: materiales que además usan una de esas texturas."""
    G2 = {'asset': {'version': '2.0', 'generator': f'tools/build-{name}.py', 'extras': extras},
          'extensionsUsed': ['KHR_mesh_quantization'], 'extensionsRequired': ['KHR_mesh_quantization'], 'scene': 0, 'scenes': [{'nodes': [0]}], 'nodes': [{'name': name, 'children': []}], 'meshes': [], 'materials': [], 'accessors': [], 'bufferViews': [], 'buffers': [{}],
          'images': [], 'textures': [], 'samplers': [{'wrapS': 10497, 'wrapT': 10497, 'minFilter': 9987, 'magFilter': 9729}]}
    blob = bytearray()
    def view(b, target=None, stride=None):
        while len(blob) % 4: blob.append(0)
        v = {'buffer': 0, 'byteOffset': len(blob), 'byteLength': len(b)}; blob.extend(b)
        if target: v['target'] = target
        if stride: v['byteStride'] = stride
        G2['bufferViews'].append(v); return len(G2['bufferViews']) - 1
    def put(a, ct, ty, norm=False, idx=False, mm=False):
        a = np.ascontiguousarray(a); n = NC[ty]; d = {'bufferView': view(a.tobytes(), 34963 if idx else 34962, None if idx else a.itemsize * a.shape[1]), 'componentType': ct, 'count': a.size if idx else len(a), 'type': ty}
        if norm: d['normalized'] = True
        if mm: d['min'] = a.min(0).tolist(); d['max'] = a.max(0).tolist()
        G2['accessors'].append(d); return len(G2['accessors']) - 1
    os.makedirs(DIR, exist_ok=True); images = [n for n in ('atlas', 'carbon') if n in tex]
    for n in images:   # sueltas: las incrustadas necesitan URL blob:, que algunas páginas bloquean
        tex[n].save(f'{DIR}/{name}_{n}.jpg', 'JPEG', quality=88, subsampling=0); G2['images'].append({'uri': f'{name}_{n}.jpg'}); G2['textures'].append({'source': len(G2['images']) - 1, 'sampler': 0})
    mats = {}; nodes = {}; tris = verts = 0
    for (grp, c), q in sorted(groups.items()):
        P, N, U, C = (np.concatenate(q[i]).astype(np.float64) for i in range(4)); I = np.concatenate(q[4]); rm = np.concatenate([np.tile([ro, me], (n, 1)) for n, ro, me in q[6:]])
        pi = np.round(P, 5).astype(np.float32); ni = np.pad(np.round(N * 32767).clip(-32767, 32767).astype(np.int16), ((0, 0), (0, 1))); ci = np.round(C * 65535).astype(np.uint16); ri = np.round(rm * 65535).astype(np.uint16); ui = U.astype(np.float32)
        T = c if c in tex else textured.get(c)
        if not T: ui[:] = 0
        key = np.concatenate([x.view(np.uint8).reshape(len(P), -1) for x in (pi, ni, ci, ri, ui)], 1); key = np.ascontiguousarray(key).view(np.dtype((np.void, key.shape[1]))).ravel(); _, first, inv = np.unique(key, return_index=True, return_inverse=True)
        I = inv.reshape(-1)[I]; I = I[(I[:, 0] != I[:, 1]) & (I[:, 1] != I[:, 2]) & (I[:, 0] != I[:, 2])]; order = np.full(len(first), -1); u, f = np.unique(I.ravel(), return_index=True); u = u[np.argsort(f)]; order[u] = np.arange(len(u)); I = order[I]; sel = first[u]
        n = len(sel); tris += len(I); verts += n; at = {'POSITION': put(pi[sel], 5126, 'VEC3', mm=True)}
        G2['accessors'].append({'bufferView': view(ni[sel].tobytes(), 34962, 8), 'componentType': 5122, 'count': n, 'type': 'VEC3', 'normalized': True}); at['NORMAL'] = len(G2['accessors']) - 1
        if c in ('solid', 'atlas', 'carbon'): at['COLOR_0'] = put(ci[sel], 5123, 'VEC4', True); at['_RM'] = put(ri[sel], 5123, 'VEC2', True)
        if T: at['TEXCOORD_0'] = put(ui[sel], 5126, 'VEC2')
        if c not in mats:
            mats[c] = len(G2['materials']); m = {'name': c, 'doubleSided': True, 'pbrMetallicRoughness': {}}
            if T: m['pbrMetallicRoughness']['baseColorTexture'] = {'index': images.index(T)}
            G2['materials'].append(m)
        small = n < 65536; G2['meshes'].append({'name': f'{grp}_{c}', 'primitives': [{'attributes': at, 'indices': put(I.astype(np.uint16 if small else np.uint32).ravel(), 5123 if small else 5125, 'SCALAR', idx=True), 'material': mats[c]}]})
        if grp not in nodes: nodes[grp] = len(G2['nodes']); G2['nodes'].append({'name': grp, 'children': []}); G2['nodes'][0]['children'].append(nodes[grp])
        G2['nodes'].append({'name': f'{grp}_{c}', 'mesh': len(G2['meshes']) - 1}); G2['nodes'][nodes[grp]]['children'].append(len(G2['nodes']) - 1)
        print(f'{grp:9} {c:7} {len(I):6} triángulos {n:6} vértices')
    G2['nodes'][0]['extras'] = info
    if not images: [G2.pop(k) for k in ('images', 'textures', 'samplers')]
    print(G2['nodes'][0]['extras'])
    while len(blob) % 4: blob.append(0)
    G2['buffers'][0]['byteLength'] = len(blob); j = json.dumps(G2, ensure_ascii=False, separators=(',', ':')).encode(); j += b' ' * (-len(j) % 4)
    OUT = f'{DIR}/{name}.glb'
    with open(OUT, 'wb') as f: f.write(struct.pack('<4sII', b'glTF', 2, 28 + len(j) + len(blob)) + struct.pack('<I4s', len(j), b'JSON') + j + struct.pack('<I4s', len(blob), b'BIN\0') + blob)
    print(tris, 'triángulos,', verts, 'vértices,', os.path.getsize(OUT) // 1024, 'KB')
