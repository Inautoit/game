#!/usr/bin/env python3
"""Aligera el BMW M4 Competition de Ricy (@ngon_3d) para el juego: python3 -I tools/build-m4.py m4-competition.glb
Escala a metros (+z adelante, +x izquierda, y=0 el suelo), funde las 200 piezas en unas pocas mallas, separa
ruedas, pinzas y volante, y junta las texturas en un atlas. Escribe assets/car/m4.glb. Necesita numpy y pillow."""
import io, json, os, struct, sys
import numpy as np
from PIL import Image, ImageDraw, ImageFont

CT = {5120: np.int8, 5121: np.uint8, 5122: np.int16, 5123: np.uint16, 5125: np.uint32, 5126: np.float32}
NC = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4}
raw = open(sys.argv[1], 'rb').read(); jl = struct.unpack('<I', raw[12:16])[0]; g = json.loads(raw[20:20 + jl]); buf = raw[28 + jl:]
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'assets', 'car', 'm4.glb')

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

parts = []
for r in g['scenes'][0]['nodes']:
    for name, p, M in walk(r, np.eye(4)):
        P = acc(p['attributes']['POSITION']) @ M[:3, :3].T + M[:3, 3]; N = acc(p['attributes']['NORMAL']) @ np.linalg.inv(M[:3, :3]); N /= np.linalg.norm(N, axis=1, keepdims=True) + 1e-12
        uv = acc(p['attributes']['TEXCOORD_0']) if 'TEXCOORD_0' in p['attributes'] else np.zeros((len(P), 2), np.float32)
        parts.append([name, int(g['materials'][p['material']]['name'].split('_')[1]), P, N, uv, acc(p['indices']).reshape(-1, 3).astype(np.int64)])
A = np.concatenate([p[2] for p in parts]); lo, hi = A.min(0), A.max(0); k = 4.794 / (hi[2] - lo[2]); mid = np.array([(lo[0] + hi[0]) / 2, lo[1], (lo[2] + hi[2]) / 2])
for p in parts: p[2] = (p[2] - mid) * k
center = lambda *names: (lambda a: (a.min(0) + a.max(0)) / 2)(np.concatenate([p[2] for p in parts if p[0] in names]))

# --- atlas ---
def plate():
    im = Image.new('RGB', (512, 256), '#eceff0'); d = ImageDraw.Draw(im); d.rounded_rectangle((6, 6, 505, 249), 22, outline='#15181c', width=7); d.rectangle((14, 34, 62, 222), fill='#123a8f')
    try: f = ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf', 104)
    except OSError: f = ImageFont.load_default()
    d.text((286, 128), 'M4 ALTA', fill='#15181c', font=f, anchor='mm', stroke_width=0) if d.textlength('M4 ALTA', f) < 425 else d.text((286, 128), 'M4', fill='#15181c', font=f, anchor='mm')
    return im.transpose(Image.FLIP_TOP_BOTTOM)
SLOT = {6: (0, 0, 512, 512), 5: (512, 0, 256, 256), 7: (768, 0, 128, 64), 8: (512, 256, 512, 256), 12: (0, 512, 256, 256), 13: (256, 512, 128, 256), 14: (512, 512, 512, 64), 17: (384, 512, 128, 128)}
atlas = Image.new('RGB', (1024, 768))
for t, (x, y, w, h) in SLOT.items(): atlas.paste((plate() if t == 8 else image(t)).resize((w, h), Image.LANCZOS), (x, y))
carbon = image(1).resize((256, 256), Image.LANCZOS)
def jpg(im): b = io.BytesIO(); im.save(b, 'JPEG', quality=88, subsampling=0); return b.getvalue()

# --- materiales: cada pieza va a una malla y lleva color, rugosidad y metal en el vértice ---
MAT = {int(m['name'].split('_')[1]): m for m in g['materials']}
CLS = {692: 'paint', 699: 'glass', 775: 'lens', 161: 'drl', 739: 'tail', 740: 'brake', 698: 'carbon', 1522: None, 1548: None}
FIX = {697: ([.004] * 3, .95, 0), 694: ([.012] * 3, .42, .1), 706: ([.030] * 3, .72, 0), 849: ([.36, .355, .345], .62, 0), 847: ([.02] * 3, .7, 0), 848: ([.05] * 3, .85, 0), 850: ([.016] * 3, .9, 0), 1015: ([.03] * 3, .9, 0), 1860: ([.05] * 3, .8, 0), 279: ([.03, .004, .004], .3, 0), 718: ([.16] * 3, .5, .3),
       751: ([.018] * 3, .86, 0), 752: ([.013] * 3, .93, 0), 753: ([.02] * 3, .28, .75), 701: ([.8] * 3, .12, 1), 717: ([.5] * 3, .25, 1), 716: ([.75] * 3, .3, .2), 776: ([.7] * 3, .3, .3), 773: ([.35, .012, .012], .3, .3), 932: ([.75] * 3, .03, 1), 999: ([.75] * 3, .03, 1), 700: ([.55] * 3, .3, 1), 695: ([.3] * 3, .25, 1)}
def tint(m):
    if m in FIX: return FIX[m]
    q = MAT[m]['pbrMetallicRoughness']; return q.get('baseColorFactor', [1, 1, 1, 1])[:3], max(.12, q.get('roughnessFactor', 1)), q.get('metallicFactor', 1)
WHEEL = {'L': ('tire009', 'Rim001', 'tire008', 'brake_disc001'), 'R': ('tire011', 'Rim003', 'tire010', 'brake_disc003')}
CAL = {'L': ('Brake001',), 'R': ('Brake003',)}; SKIP = {'tire07', 'Rim', 'tire06', 'brake_disc', 'Brake', 'tire013', 'Rim002', 'tire012', 'brake_disc002', 'Brake002'}
hubL, hubR = center('Rim001'), center('Rim003'); front = (center('Rim')[2] + center('Rim002')[2]) / 2; R = np.ptp(np.concatenate([p[2] for p in parts if p[0] == 'tire009'])[:, 1]) / 2
rim = np.concatenate([p[2] for p in parts if p[0] == 'Steering_Wheel' and p[1] == 706]); sc = center('Steering_Wheel')
ax = np.linalg.eigh(np.cov((rim - rim.mean(0)).T))[1][:, 0]; ax *= -np.sign(ax[2]); up = np.array([0, 1, 0]) - ax * ax[1]; up /= np.linalg.norm(up); SB = np.stack([np.cross(up, ax), up, ax], 1)   # eje z hacia el conductor
groups = {}
for name, m, P, N, uv, I in parts:
    c = CLS.get(m, 'solid')
    if name in SKIP or c is None: continue
    grp = 'body'
    for s, h in (('L', hubL), ('R', hubR)):
        if name in WHEEL[s]: grp = 'wheel' + s; P = P - h
        if name in CAL[s]: grp = 'caliper' + s; P = P - h
    if name == 'Steering_Wheel': grp = 'steer'; P = (P - sc) @ SB; N = N @ SB
    t = MAT[m]['pbrMetallicRoughness'].get('baseColorTexture', {}).get('index')
    if t in SLOT:
        c = 'atlas'; x, y, w, h = SLOT[t]; u = np.clip(uv, 0, 1); uv = np.stack([(x + 1 + u[:, 0] * (w - 2)) / 1024, (y + 1 + u[:, 1] * (h - 2)) / 768], 1)
    if c == 'atlas': col, ro, me = [1, 1, 1], .35 if t in (5, 6) else .6, .8 if t == 6 else 0
    elif c == 'carbon': col, ro, me = [.75] * 3, .3, .3
    else: col, ro, me = tint(m)
    n = len(P); q = groups.setdefault((grp, c), [[], [], [], [], [], 0]); q[0].append(P); q[1].append(N); q[2].append(uv); q[3].append(np.tile(np.array([*col, 1.]), (n, 1))); q[4].append(I + q[5]); q[5] += n
    q.append((n, ro, me))

# --- escritura ---
G2 = {'asset': {'version': '2.0', 'generator': 'tools/build-m4.py', 'extras': {'title': '2021 BMW M4 Competition', 'author': 'Ricy (@ngon_3d)', 'source': 'https://sketchfab.com/3d-models/2021-bmw-m4-competition-d3f07b471d9f4a2c9a2acf79d88a3645', 'license': 'CC BY 4.0, según el archivo original', 'changes': 'escalado, piezas fundidas, materiales y texturas simplificados'}},
      'extensionsUsed': ['KHR_mesh_quantization'], 'extensionsRequired': ['KHR_mesh_quantization'], 'scene': 0, 'scenes': [{'nodes': [0]}], 'nodes': [{'name': 'm4', 'children': []}], 'meshes': [], 'materials': [], 'accessors': [], 'bufferViews': [], 'buffers': [{}],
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
os.makedirs(os.path.dirname(OUT), exist_ok=True)
for im, name in ((atlas, 'm4_atlas.jpg'), (carbon, 'm4_carbon.jpg')):   # sueltas: las incrustadas necesitan URL blob:, que algunas páginas bloquean
    open(os.path.join(os.path.dirname(OUT), name), 'wb').write(jpg(im)); G2['images'].append({'uri': name}); G2['textures'].append({'source': len(G2['images']) - 1, 'sampler': 0})
mats = {}; nodes = {}; tris = verts = 0
place = {'wheelL': [hubL[0], R, hubL[2]], 'wheelR': [hubR[0], R, hubR[2]], 'steer': sc.tolist()}
for (grp, c), q in sorted(groups.items()):
    P, N, U, C = (np.concatenate(q[i]).astype(np.float64) for i in range(4)); I = np.concatenate(q[4]); rm = np.concatenate([np.tile([ro, me], (n, 1)) for n, ro, me in q[6:]])
    pi = np.round(P, 5).astype(np.float32); ni = np.pad(np.round(N * 32767).clip(-32767, 32767).astype(np.int16), ((0, 0), (0, 1))); ci = np.round(C * 65535).astype(np.uint16); ri = np.round(rm * 65535).astype(np.uint16); ui = U.astype(np.float32)
    if c not in ('atlas', 'carbon'): ui[:] = 0
    key = np.concatenate([x.view(np.uint8).reshape(len(P), -1) for x in (pi, ni, ci, ri, ui)], 1); key = np.ascontiguousarray(key).view(np.dtype((np.void, key.shape[1]))).ravel(); _, first, inv = np.unique(key, return_index=True, return_inverse=True)
    I = inv.reshape(-1)[I]; I = I[(I[:, 0] != I[:, 1]) & (I[:, 1] != I[:, 2]) & (I[:, 0] != I[:, 2])]; order = np.full(len(first), -1); u, f = np.unique(I.ravel(), return_index=True); u = u[np.argsort(f)]; order[u] = np.arange(len(u)); I = order[I]; sel = first[u]
    n = len(sel); tris += len(I); verts += n; at = {'POSITION': put(pi[sel], 5126, 'VEC3', mm=True)}
    G2['accessors'].append({'bufferView': view(ni[sel].tobytes(), 34962, 8), 'componentType': 5122, 'count': n, 'type': 'VEC3', 'normalized': True}); at['NORMAL'] = len(G2['accessors']) - 1
    if c in ('solid', 'atlas', 'carbon'): at['COLOR_0'] = put(ci[sel], 5123, 'VEC4', True); at['_RM'] = put(ri[sel], 5123, 'VEC2', True)
    if c in ('atlas', 'carbon'): at['TEXCOORD_0'] = put(ui[sel], 5126, 'VEC2')
    if c not in mats:
        mats[c] = len(G2['materials']); m = {'name': c, 'doubleSided': True, 'pbrMetallicRoughness': {}}
        if c in ('atlas', 'carbon'): m['pbrMetallicRoughness']['baseColorTexture'] = {'index': 0 if c == 'atlas' else 1}
        G2['materials'].append(m)
    small = n < 65536; G2['meshes'].append({'name': f'{grp}_{c}', 'primitives': [{'attributes': at, 'indices': put(I.astype(np.uint16 if small else np.uint32).ravel(), 5123 if small else 5125, 'SCALAR', idx=True), 'material': mats[c]}]})
    if grp not in nodes: nodes[grp] = len(G2['nodes']); G2['nodes'].append({'name': grp, 'children': []}); G2['nodes'][0]['children'].append(nodes[grp])
    G2['nodes'].append({'name': f'{grp}_{c}', 'mesh': len(G2['meshes']) - 1}); G2['nodes'][nodes[grp]]['children'].append(len(G2['nodes']) - 1)
    print(f'{grp:9} {c:7} {len(I):6} triángulos {n:6} vértices')
G2['nodes'][0]['extras'] = {'R': round(float(R), 4), 'front': round(float(front), 4), 'rear': round(float((hubL[2] + hubR[2]) / 2), 4), 'track': [round(float((center('Rim')[0] - center('Rim002')[0]) / 2), 4), round(float((hubL[0] - hubR[0]) / 2), 4)], 'steer': sc.round(4).tolist(), 'steerAxes': SB.T.round(5).tolist()}
print(G2['nodes'][0]['extras'])
while len(blob) % 4: blob.append(0)
G2['buffers'][0]['byteLength'] = len(blob); j = json.dumps(G2, ensure_ascii=False, separators=(',', ':')).encode(); j += b' ' * (-len(j) % 4)
os.makedirs(os.path.dirname(OUT), exist_ok=True)
with open(OUT, 'wb') as f: f.write(struct.pack('<4sII', b'glTF', 2, 28 + len(j) + len(blob)) + struct.pack('<I4s', len(j), b'JSON') + j + struct.pack('<I4s', len(blob), b'BIN\0') + blob)
print(tris, 'triángulos,', verts, 'vértices,', os.path.getsize(OUT) // 1024, 'KB')
