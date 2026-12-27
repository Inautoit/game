#!/usr/bin/env python3
"""Aligera el BMW M4 Competition de Ricy (@ngon_3d) para el juego: python3 tools/build-m4.py m4-competition.glb
Escala a metros (+z adelante, +x izquierda, y=0 el suelo), funde las 200 piezas en unas pocas mallas, separa
ruedas, pinzas y volante, y junta las texturas en un atlas. Escribe assets/car/m4.glb. Necesita numpy y pillow."""
from PIL import ImageDraw, ImageFont
from carglb import *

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
    add(groups, grp, c, P, N, uv, col, ro, me, I)

write('m4', groups, {'atlas': atlas, 'carbon': carbon}, {'R': round(float(R), 4), 'front': round(float(front), 4), 'rear': round(float((hubL[2] + hubR[2]) / 2), 4), 'track': [round(float((center('Rim')[0] - center('Rim002')[0]) / 2), 4), round(float((hubL[0] - hubR[0]) / 2), 4)], 'steer': sc.round(4).tolist(), 'steerAxes': SB.T.round(5).tolist()},
      {'title': '2021 BMW M4 Competition', 'author': 'Ricy (@ngon_3d)', 'source': 'https://sketchfab.com/3d-models/2021-bmw-m4-competition-d3f07b471d9f4a2c9a2acf79d88a3645', 'license': 'CC BY 4.0, según el archivo original', 'changes': 'escalado, piezas fundidas, materiales y texturas simplificados'})
