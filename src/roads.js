import * as THREE from 'three';
import { WET } from './wet.js';
import { TLAMP, TW } from './tunnels.js';
import { clamp, lerp, sstep, noise, patch, GeoBuilder, vertexMat, canvasTex, rng } from './util.js';
import { BUMPS } from './bumps.js';

export const HW = 3.7;          // semiancho del asfalto
export const LANE = 1.72;       // centro del carril respecto al eje
const SH = 1.6;                 // arcén de grava
const CELL = 20;
const RJ = 22;                  // hasta aquí llega la influencia de un cruce

// Túneles: tramo, principio y fin en metros, nombre, luz (0 blanca, 1 anaranjada)
const TUNNELS = [
  [2, 1392, 1480, 'Túnel de la Fuente', 1], [2, 3040, 3220, 'Túnel del Puerto', 0], [6, 2460, 2920, 'Túnel de la Cara Este', 1],
  [0, 1482, 1572, 'Túnel del Lago', 0], [5, 2021, 2421, 'Túnel del Hayedo', 0], [7, 2050, 2160, 'Túnel del Barranco', 1],
  [0, 575, 675, 'Túnel de la Orilla', 1], [1, 910, 1010, 'Túnel del Valle', 0], [2, 2420, 2520, 'Túnel del Balcón', 0], [3, 900, 1420, 'Túnel de la Cima', 0],
  [4, 1370, 1475, 'Túnel del Collado', 1], [4, 2080, 2190, 'Túnel de la Peña', 0], [5, 700, 960, 'Túnel del Bosque', 1], [6, 1600, 1840, 'Túnel de la Umbría', 0],
  [7, 2400, 2760, 'Túnel del Refugio', 0], [8, 300, 590, 'Túnel de la Sierra', 1], [8, 1620, 1780, 'Túnel del Mirador', 0],
];

// Miradores: [tramo, metro, lado del valle (1 izquierda), nombre, lado desde el que se hace la foto]. Cada uno tiene su apartadero
const VIEWS = [
  [2, 3819, 1, 'Alto del Puerto', -1], [3, 1475, -1, 'La Cima', 1], [4, 2300, -1, 'Collado Sur', 1], [8, 235, -1, 'Refugio del Norte', 1], [0, 760, -1, 'Orilla del Lago', 1],
  [2, 2075, -1, 'Balcón del Pueblo', 1], [6, 1315, -1, 'Peña del Este', 1], [7, 1811, -1, 'Barranco', 1], [8, 1315, -1, 'Balcón de la Sierra', 1], [5, 459, -1, 'Claro del Bosque', 1],
];

// Suaviza la rasante: llana al llegar al cruce y sin cambios bruscos de pendiente (radio vertical mínimo de 650 m)
function profile(p, ya, yb) {
  const m = p.length / 3, y = new Float32Array(m), lim = 16 / 650; for (let i = 0; i < m; i++) y[i] = p[i * 3 + 1];
  for (let k = 0; k < 1500; k++) {
    for (let i = 0; i < 4; i++) { y[i] = ya; y[m - 1 - i] = yb; } let mx = 0;
    for (let q = 0; q < 2; q++) for (let i = 1 + q; i < m - 1; i += 2) { const d = y[i - 1] - 2 * y[i] + y[i + 1], o = Math.abs(d) - lim; if (o <= 0) continue; if (o > mx) mx = o; const c = Math.sign(d) * o / 6; y[i] += 2 * c; y[i - 1] -= c; y[i + 1] -= c; }
    if (mx < .002) break;
  }
  const out = p.slice(); for (let i = 0; i < m; i++) out[i * 3 + 1] = y[i]; return out;
}

// Pueblos: cruce, metros de travesía por cada rama y nombre. Dentro el límite es 50
const RADARS = [[0, 180, 1], [0, 1130, -1], [1, 560, 1], [2, 900, -1], [2, 3600, 1], [4, 700, 1], [5, 1450, -1], [6, 3700, 1], [7, 900, -1], [8, 950, 1]];      // tramo, sitio aproximado (se busca la recta) y lado
const TOWNS = [[0, 300, 'Villalago'], [1, 180, 'Fuentefría'], [2, 180, 'Robledal']];

// Red de carreteras. Convenio: tangente (tx,tz); lat > 0 es la izquierda de la marcha (tz,-tx).
export class Roads {
  constructor(data) {
    this.nodes = data.nodes.map((n, i) => ({ ...n, id: i, edges: [] }));
    this.edges = data.edges.map((e, id) => this._edge({ ...e, p: profile(e.p, data.nodes[e.a].y, data.nodes[e.b].y) }, id));
    this.tunnels = TUNNELS.map(([id, a, b, name, hue]) => { const t = { e: this.edges[id], a, b, name, hue, L: b - a }; t.e.tun.push(t); return t; });
    this.views = VIEWS.map(([id, s, g, name, d]) => { const e = this.edges[id], o = this.at(e, s, {}), l = HW + 4.2, v = { e, s, g, d, name, x: o.x + o.tz * g * l, y: o.y, z: o.z - o.tx * g * l }; (e.lay ||= []).push(v); return v; });
    this.edges.forEach((e) => { this.nodes[e.a].edges.push({ e, dir: 1 }); this.nodes[e.b].edges.push({ e, dir: -1 }); });
    this.towns = TOWNS.map(([id, r, name]) => ({ n: this.nodes[id], x: this.nodes[id].x, z: this.nodes[id].z, r, name })); this.grid = new Map();
    this.edges.forEach((e) => { for (let i = 0; i < e.n - 1; i++) { const k = this._key(e.x[i], e.z[i]); let l = this.grid.get(k); if (!l) this.grid.set(k, l = []); l.push(e, i); } });
    this.radars = RADARS.map(([id, s0, g]) => { const e = this.edges[id]; let best = 1e9, s = s0; for (let q = s0 - 130; q <= s0 + 130; q += 10) { if (this.tunnel(e, q, 150) || e.lay?.some((v) => Math.abs(v.s - q) < 40)) continue; let c = Math.abs(q - s0) * 2e-5; for (let u = -60; u <= 60; u += 10) c += Math.abs(this.at(e, q + u, {}).k); if (c < best) { best = c; s = q; } } const o = this.at(e, s, {}); return { e, s, g, lim: this.limit(e, s), x: o.x + o.tz * g * (HW + 1.7), z: o.z - o.tx * g * (HW + 1.7), y: o.y, a: Math.atan2(o.tx, o.tz) }; });
    this.hit = {}; this.jn = { d: 0, y: 0 };
    for (const n of this.nodes) n.arms = n.edges.map(({ e, dir }) => { const a = []; for (let i = 0; i < 24; i++) { const q = dir > 0 ? i : e.n - 1 - i; a.push(e.x[q], e.y[q], e.z[q]); } return a; });
  }
  // Superficie de los cruces: las ramas se funden en una sola, con las esquinas redondeadas. Da la distancia al eje y la altura
  junction(x, z) {
    for (const n of this.nodes) {
      const r = Math.hypot(x - n.x, z - n.z); if (r > RJ) continue; const D = [], far = 1 - sstep(13, 21, r); let mn = 1e9, w = 0, y = 0;
      for (const a of n.arms) { let b = 1e9, h = 0; for (let i = 0; i < a.length - 3; i += 3) { const dx = a[i + 3] - a[i], dz = a[i + 5] - a[i + 2], t = clamp(((x - a[i]) * dx + (z - a[i + 2]) * dz) / (dx * dx + dz * dz), 0, 1), d = Math.hypot(a[i] + dx * t - x, a[i + 2] + dz * t - z); if (d < b) { b = d; h = lerp(a[i + 1], a[i + 4], t); } } D.push([b, h]); mn = Math.min(mn, b); }
      for (const [b, h] of D) { const q = (b === mn ? 1 : far) / (b * b + 1) ** 2; w += q; y += h * q; }
      if (n.arms.length === 1) D.push([Math.max(0, r - 8), 0]);                 // final de carretera: sitio para dar la vuelta
      const k = 13 * (1 - sstep(8, 17, r)); D.sort((a, b) => a[0] - b[0]); let d = D[0][0]; if (k > .01) for (let i = 1; i < D.length; i++) { const b = D[i][0], h = Math.max(0, k - Math.abs(d - b)) / k; d = Math.min(d, b) - h * h * k / 4; }
      this.jn.d = Math.max(0, d); this.jn.y = y / w; this.jn.n = n; return this.jn;
    }
    return null;
  }
  // Fondo del apartadero de un mirador a u metros de su centro, y el que hay junto a un punto de nearest()
  lay(v, u) { return 8.4 * (1 - sstep(10, 20, Math.abs(u))); }
  bay(r, m = 0) { if (r.e.lay) for (const v of r.e.lay) { const u = r.s - v.s; if (Math.abs(u) < 20 + m && r.lat * v.g > 0) return this.lay(v, u); } return 0; }
  // Pueblo de un punto de la carretera, y límite de velocidad
  town(e, s, m = 0) { for (const t of this.towns) if ((e.a === t.n.id && s < t.r + m) || (e.b === t.n.id && s > e.len - t.r - m)) return t; return null; }
  limit(e, s) { return this.town(e, s) ? 50 : e.id < 2 ? 80 : 60; }
  tunnel(e, s, m = 0) { for (const t of e.tun) if (s >= t.a - m && s <= t.b + m) return t; return null; }
  _key(x, z) { return (Math.floor(x / CELL) + 500) * 1000 + Math.floor(z / CELL) + 500; }

  _edge({ a, b, name, p }, id) {
    const m = p.length / 3, n = (m - 1) * 2 + 1, F = () => new Float32Array(n), e = { id, a, b, name, n, x: F(), y: F(), z: F(), s: F(), tx: F(), tz: F(), k: F(), bank: F(), fade: F(), tun: [] };
    const at = (i, c) => p[clamp(i, 0, m - 1) * 3 + c];
    for (let i = 0; i < n; i++) for (const [arr, c] of [[e.x, 0], [e.y, 1], [e.z, 2]]) { const j = i >> 1; arr[i] = i & 1 ? (-at(j - 1, c) + 9 * at(j, c) + 9 * at(j + 1, c) - at(j + 2, c)) / 16 : at(j, c); }
    for (let i = 1; i < n; i++) e.s[i] = e.s[i - 1] + Math.hypot(e.x[i] - e.x[i - 1], e.z[i] - e.z[i - 1]);
    e.len = e.s[n - 1];
    for (let i = 0; i < n; i++) { const u = Math.max(0, i - 1), v = Math.min(n - 1, i + 1), dx = e.x[v] - e.x[u], dz = e.z[v] - e.z[u], l = Math.hypot(dx, dz); e.tx[i] = dx / l; e.tz[i] = dz / l; }
    const raw = F();                                                          // curvatura con signo (+ izquierda)
    for (let i = 3; i < n - 3; i++) raw[i] = (e.tz[i - 3] * e.tx[i + 3] - e.tx[i - 3] * e.tz[i + 3]) / (e.s[i + 3] - e.s[i - 3]);
    for (let i = 0; i < n; i++) { let q = 0, w = 0; for (let o = -5; o <= 5; o++) if (raw[i + o] !== undefined) { q += raw[i + o]; w++; } e.k[i] = q / w; }
    for (let i = 0; i < n; i++) { const d = Math.min(e.s[i], e.len - e.s[i]); e.fade[i] = sstep(11, 17, d); e.bank[i] = clamp(e.k[i] * 1.6, -.055, .055) * sstep(24, 50, d); }
    return e;
  }

  // Punto de la red más cercano (hasta ~20 m). Devuelve el mismo objeto reutilizado o null.
  nearest(x, z, max = 18, out = this.hit) {
    const cx = Math.floor(x / CELL), cz = Math.floor(z / CELL); let best = max * max, be = null, bi = 0, bt = 0;
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
      const l = this.grid.get((cx + a + 500) * 1000 + cz + b + 500); if (!l) continue;
      for (let q = 0; q < l.length; q += 2) {
        const e = l[q], i = l[q + 1], ax = e.x[i], az = e.z[i], dx = e.x[i + 1] - ax, dz = e.z[i + 1] - az;
        const t = clamp(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz), 0, 1), ex = ax + dx * t - x, ez = az + dz * t - z, d = ex * ex + ez * ez;
        if (d < best) { best = d; be = e; bi = i; bt = t; }
      }
    }
    if (!be) return null;
    const tx = lerp(be.tx[bi], be.tx[bi + 1], bt), tz = lerp(be.tz[bi], be.tz[bi + 1], bt);
    out.e = be; out.i = bi; out.t = bt; out.dist = Math.sqrt(best); out.tx = tx; out.tz = tz;
    out.lat = Math.sign((x - be.x[bi]) * tz - (z - be.z[bi]) * tx || 1) * out.dist; out.s = lerp(be.s[bi], be.s[bi + 1], bt);
    out.y = lerp(be.y[bi], be.y[bi + 1], bt) - lerp(be.bank[bi], be.bank[bi + 1], bt) * clamp(out.lat, -HW, HW);
    out.tun = be.tun.length ? this.tunnel(be, out.s) : null; return out;
  }
  // Interpola un punto del tramo. o = {x,y,z,tx,tz,k,bank}
  at(e, s, o) {
    s = clamp(s, 0, e.len); let i = Math.min(e.n - 2, Math.floor(s / e.len * (e.n - 1))); while (i > 0 && e.s[i] > s) i--; while (i < e.n - 2 && e.s[i + 1] < s) i++;
    const t = (s - e.s[i]) / (e.s[i + 1] - e.s[i]); for (const q of ['x', 'y', 'z', 'tx', 'tz', 'k', 'bank']) o[q] = lerp(e[q][i], e[q][i + 1], t); o.i = i; return o;
  }
}

// ---------- mallas ----------
export function buildRoadMeshes(scene, roads, terrain, A, low) {
  const group = new THREE.Group(); scene.add(group);
  const mat = patch(new THREE.MeshStandardMaterial({ roughness: .9 }), 'road', {
    uniforms: { tA: { value: A.asphalt }, tN: { value: A.asphaltN }, tG: { value: A.ground } },
    vpars: 'attribute vec4 aR; attribute vec3 aT; varying vec4 vR; varying vec3 vWP; centroid varying vec3 vT;',
    vert: [['#include <begin_vertex>', '#include <begin_vertex>\nvR = aR; vT = aT; vWP = (modelMatrix * vec4(position, 1.)).xyz;']],
    fpars: `precision highp sampler2DArray; uniform sampler2D tA, tN; uniform sampler2DArray tG; varying vec4 vR; varying vec3 vWP; centroid varying vec3 vT; float wetR; uniform float uWet; uniform highp samplerCube uProbe; uniform float uProbeK, uTime; float pud, wetK;
      ${WET}
      ${TLAMP}
      ${BUMPS}
      float band(float d, float hw) { float a = fwidth(d) * .75 + .004; return 1. - smoothstep(hw - a, hw + a, abs(d)); }`,
    frag: [
      ['#include <map_fragment>', `gOpen = clamp(1. - vT.x, 0., 1.); gLamp = tunLamp(vR.y, vR.x, 0., vT.y, vT.z) * vT.x * 1.7;
        vec2 uv = vWP.xz * .21; float lat = vR.x, al = abs(lat);
        vec3 a = texture(tA, uv).rgb, big = texture(tA, vWP.xz * .023).rgb;
        float wear = .5 + .5 * cos((al - 1.72) * 6.2832 / 1.55);                       // rodadas pulidas
        wear *= step(.9, al) * step(al, 2.6);
        vec3 c = a * (.72 + 1.05 * big.g / .3 * .3) * (1. - .16 * wear);
        float patchN = texture(tA, vWP.xz * .0061).g; c *= 1. - .22 * smoothstep(.33, .36, patchN);
        float wornN = texture(tA, vWP.xz * .11).g + texture(tA, vWP.zx * .45).g; float keep = smoothstep(.72, .52, wornN) * .35 + .6;
        vec4 bp = bumps(vR.y, lat, vT.x, vR.w, a.g); c = mix(c, a * bp.w * (.8 + .5 * big.g), bp.y * .9);
        float edge = band(al - 3.3, .055);
        float dash = smoothstep(.0, .06, abs(mod(vR.y, 12.) - 6.) - 3.7);
        float solid = max(band(lat - .10, .042), band(lat + .10, .042));
        float mid = mix(band(lat, .055) * dash, solid, step(.5, vR.z));
        float ln = max(edge, mid) * vR.w * keep;
        c = mix(c, vec3(.74, .73, .69), ln); c = mix(c, a * .22, bp.x * .85); c = mix(c, texture(tG, vec3(vWP.xz * .5, 4.)).rgb * .17, bp.z);
        float g = smoothstep(${HW - .16}, ${HW + .1}, al + (big.g - .3) * 1.6 + (a.g - .3) * .5);     // borde roto hacia la grava
        c = mix(c, texture(tG, vec3(vWP.xz * .3, 4.)).rgb * .8, g);
        diffuseColor.rgb = c; wetR = mix(mix(.86, .66, wear), .55, ln) + g * .1; wetR = mix(wetR, .5, bp.x * .7);
        pud = 0.; wetK = uWet * (1. - vT.x * smoothstep(0., 9., vT.y));
        if (wetK > .001) { pud = smoothstep(1.12, 1.5, pudF(vWP.xz) + (big.g - .3) * .9 + (a.g - .3) * .35 + .12 * wear) * (1. - .85 * g) * smoothstep(.25, .9, wetK); pud = max(pud, bp.z * smoothstep(.25, .9, wetK)); wetK *= 1. - .42 * wear * (1. - pud) * smoothstep(.15, .5, big.g + a.g * .3); diffuseColor.rgb *= mix(1., mix(.50, .30, pud), wetK); wetR = mix(wetR, mix(mix(.34, .2, wear), .03, pud) + g * .3, wetK); }`],
      ['#include <roughnessmap_fragment>', 'float roughnessFactor = wetR;'],
      ['#include <normal_fragment_maps>', `vec3 nT = texture(tN, vWP.xz * .21).xyz * 2. - 1.;
        if (wetK > .001) { nT.xy *= 1. - wetK * mix(.55, .97, pud); if (pud > .1 && length(vViewPosition) < 40.) { vec2 rr = waves(vWP.xz, uTime); nT.xy += vec2(rr.x, -rr.y) * .22 * pud; } }
        normal = normalize(normal + (viewMatrix * vec4(nT.x, 0., -nT.y, 0.)).xyz * .55);`],
      ['#include <lights_fragment_maps>', `#include <lights_fragment_maps>
        if (wetK > .001 && uProbeK > .5) { float ml = log2(float(textureSize(uProbe, 0).x)); vec3 rv = inverseTransformDirection(reflect(-geometryViewDir, geometryNormal), viewMatrix); rv.y = abs(rv.y) + .02; radiance = mix(radiance, textureLod(uProbe, rv, min(ml, sqrt(material.roughness) * ml * .8)).rgb, wetK); }`],
      ['#include <dithering_fragment>', `#include <dithering_fragment>
        gl_FragColor.a = 1.; if (wetK > .001) { float fr = 1. - clamp(dot(normalize(vViewPosition), normal), 0., 1.); gl_FragColor.a = 1. - clamp((.04 + .96 * pow(fr, mix(3.6, 2.8, pud))) * wetK * mix(.72, 1., pud) * (1. - smoothstep(${HW - .1}, ${HW + .4}, abs(vR.x))), 0., .97); }`],
    ],
  });
  mat.polygonOffset = true; mat.polygonOffsetFactor = -1; mat.polygonOffsetUnits = -1;
  const steel = vertexMat({ side: THREE.DoubleSide }), RAIL = [[.0, .42], [.07, .49], [.0, .57], [.07, .66], [.0, .74]];
  const tmp = {};
  for (const e of roads.edges) {
    e.rail = [new Uint8Array(e.n), new Uint8Array(e.n)];                      // [izquierda, derecha]
    for (let i = 0; i < e.n; i++) {
      const d = Math.min(e.s[i], e.len - e.s[i]); if (d < 24 || roads.tunnel(e, e.s[i], 1)) continue;
      for (const sd of [0, 1]) {
        if (e.lay?.some((v) => (v.g < 0) == sd && Math.abs(e.s[i] - v.s) < 20)) continue;
        const g = sd ? -1 : 1, X = (l) => e.x[i] + e.tz[i] * g * l, Z = (l) => e.z[i] - e.tx[i] * g * l;
        const h = Math.min(terrain.h(X(9), Z(9)), terrain.h(X(14), Z(14)) + 1.2);
        if (e.y[i] - h > 1.9 || (Math.abs(e.k[i]) > .03 && Math.sign(e.k[i]) !== g && e.y[i] - h > .7)) e.rail[sd][i] = 1;
      }
    }
    for (const r of e.rail) {                                                 // junta huecos y quita trozos sueltos
      for (let i = 0; i < e.n; i++) if (r[i]) { let j = i + 1; while (j < e.n && !r[j] && j - i < 16) j++; if (j < e.n && r[j] && !e.lay?.some((v) => (v.g < 0) == (r === e.rail[1]) && Math.abs(e.s[i] - v.s) < 26)) for (let q = i; q < j; q++) r[q] = 1; }
      for (let i = 0; i < e.n;) { if (!r[i]) { i++; continue; } let j = i; while (j < e.n && r[j]) j++; if (j - i < 12) r.fill(0, i, j); i = j; }
      for (let i = 0; i < e.n; i++) if (r[i]) for (const sd of r === e.rail[0] ? [1] : [-1]) { const q = roads.nearest(e.x[i] + e.tz[i] * sd * (HW + .9), e.z[i] - e.tx[i] * sd * (HW + .9), 18, tmp); if (q && q.dist < HW + .6) r[i] = 0; }
    }
    const solid = new Uint8Array(e.n);
    for (let i = 0; i < e.n; i++) for (let o = -26; o <= 26; o += 2) if (Math.abs(e.k[i + o] || 0) > .0075) { solid[i] = 1; break; } for (let i = 0; i < e.n; i++) if (roads.tunnel(e, e.s[i], 40)) solid[i] = 1;
    const STEP = 100;
    const i0 = 7, i1 = e.n - 1 - (roads.nodes[e.b] ? 7 : 0);
    for (let c = i0; c < i1; c += STEP) {
      const end = Math.min(i1, c + STEP), pos = [], nor = [], ar = [], at = [], idx = [], rp = [], rn = [], rc = [], rm = [], ri = [], posts = new GeoBuilder();
      const L = [-(HW + SH + 1.6), -(HW + SH), -HW, 0, HW, HW + SH, HW + SH + 1.6];
      for (let i = c; i <= end; i++) {
        const lx = e.tz[i], lz = -e.tx[i], T = roads.tunnel(e, e.s[i]), near = e.tun.find((t) => e.s[i] > t.a - 40 && e.s[i] < t.b + 40);
        L.forEach((l, q) => {
          const x = e.x[i] + lx * l, z = e.z[i] + lz * l, al = Math.abs(l); let y = e.y[i] - e.bank[i] * clamp(l, -HW, HW);
          if (al > HW + .1) y = al > HW + SH + .1 ? Math.min(y - .4, terrain.h(x, z)) - 1.4 : Math.min(y - .1, terrain.h(x, z) - .04);
          if (T && al > HW + .1) y = e.y[i] - .1;
          at.push(T ? 1 : 0, near ? Math.min(Math.abs(e.s[i] - near.a), Math.abs(near.b - e.s[i])) : 0, near ? near.hue : 0);
          pos.push(x, y, z); const b = e.bank[i]; nor.push(lx * b, 1, lz * b); ar.push(l, e.s[i], solid[i], e.fade[i]);
          if (i < end && q < 6) { const o = (i - c) * 7 + q; idx.push(o, o + 7, o + 1, o + 1, o + 7, o + 8); }
        });
        for (const sd of [0, 1]) {
          if (!e.rail[sd][i]) continue; const g = sd ? -1 : 1, bx = e.x[i] + lx * g * (HW + .95), bz = e.z[i] + lz * g * (HW + .95), y = e.y[i] - e.bank[i] * g * HW - .04;
          const cont = i < end && e.rail[sd][i + 1], o = rp.length / 3;
          RAIL.forEach(([d, h], q) => { rp.push(bx - lx * g * d, y + h, bz - lz * g * d); const up = q % 2 ? 0 : (q === 0 ? -.7 : q === 4 ? .7 : 0); rn.push(-lx * g, up, -lz * g); const v = .5 + .1 * noise(i * .3, q); rc.push(v, v, v * 1.02); rm.push(.3, .97); if (cont && q < 4) ri.push(o + q, o + q + 5, o + q + 1, o + q + 1, o + q + 5, o + q + 6); });
          if (i % 2 === 0) posts.box(.1, 1.1, .06, bx + lx * g * .06, y + .1, bz + lz * g * .06, 0x8c9094, .4, .95, Math.atan2(e.tx[i], e.tz[i]));
        }
      }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('aR', new THREE.Float32BufferAttribute(ar, 4)); g.setAttribute('aT', new THREE.Float32BufferAttribute(at, 3)); g.setIndex(idx);
      const m = new THREE.Mesh(g, mat); m.receiveShadow = true; group.add(m);
      // el raíl continúa aunque solo un extremo esté marcado: se filtran los índices fuera de rango
      const nV = rp.length / 3, good = []; for (let q = 0; q < ri.length; q += 3) if (Math.max(ri[q], ri[q + 1], ri[q + 2]) < nV) good.push(ri[q], ri[q + 1], ri[q + 2]);
      if (good.length) {
        const r = new THREE.BufferGeometry(); r.setAttribute('position', new THREE.Float32BufferAttribute(rp, 3)); r.setAttribute('normal', new THREE.Float32BufferAttribute(rn, 3)); r.setAttribute('color', new THREE.Float32BufferAttribute(rc, 3)); r.setAttribute('aRM', new THREE.Float32BufferAttribute(rm, 2)); r.setIndex(good);
        const rmesh = new THREE.Mesh(r, steel); rmesh.castShadow = rmesh.receiveShadow = true; group.add(rmesh); const pm = new THREE.Mesh(posts.build(), steel); pm.castShadow = true; group.add(pm); rmesh.userData.far = pm.userData.far = 420;
      }
    }
  }
  // Apartaderos: prolongan el asfalto hacia el valle, con el mismo borde roto de grava
  for (const v of roads.views) {
    const pos = [], ar = [], idx = [], K = 9, W = K + 2, U = 20; for (let i = 0; i <= U * 2; i++) {
      const u = i - U, o = roads.at(v.e, v.s + u, {}), w = roads.lay(v, u), y = o.y - o.bank * v.g * HW;
      for (let k = 0; k < W; k++) { const l = k < K ? HW - .4 + (w + .5) * k / (K - 1) : HW + w + (k === K ? SH : SH + 1.6), x = o.x + o.tz * v.g * l, z = o.z - o.tx * v.g * l; pos.push(x, k < K ? y + .006 : k === K ? Math.min(y - .1, terrain.h(x, z) - .04) : y - 1.8, z); ar.push(k < K ? clamp(l - w, 0, HW + .1) : l - w, v.s + u, 0, 0); if (i < U * 2 && k < W - 1) { const a = i * W + k, b = a + W; v.g > 0 ? idx.push(a, b, a + 1, a + 1, b, b + 1) : idx.push(a, a + 1, b, a + 1, b + 1, b); } }
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('aR', new THREE.Float32BufferAttribute(ar, 4)); g.setAttribute('aT', new THREE.Float32BufferAttribute(new Float32Array(pos.length), 3)); g.setIndex(idx); g.computeVertexNormals();
    const m = new THREE.Mesh(g, mat); m.receiveShadow = true; group.add(m);
  }
  // Asfalto de cada cruce: misma altura que pisan las ruedas y esquinas redondeadas hasta el borde de cada rama
  for (const n of roads.nodes) {
    const A = 120, K = 7, RP = 17, pos = [], ar = [], idx = [], J = (x, z) => roads.junction(x, z), W = K + 3;
    for (let a = 0; a < A; a++) {
      const cx = Math.cos(a / A * Math.PI * 2), cz = Math.sin(a / A * Math.PI * 2), edge = (lim) => { let r = 1; while (r < RP && J(n.x + cx * r, n.z + cz * r).d < lim) r += .1; return Math.min(r, RP); };
      const r0 = edge(HW), r1 = Math.max(r0, edge(HW + SH)), r2 = r1 < RP ? r1 + 1.6 : r1;
      for (let k = 0; k < W; k++) {
        const r = k <= K ? r0 * k / K : k === K + 1 ? r1 : r2, x = n.x + cx * r, z = n.z + cz * r, j = J(x, z), y = k <= K ? j.y - .012 : k === K + 1 ? Math.min(j.y - (r0 < RP ? .1 : .012), r0 < RP ? terrain.h(x, z) - .04 : 1e9) : j.y - (r1 < RP ? 1.8 : .012);
        pos.push(x, y, z); ar.push(k <= K ? Math.min(j.d, HW) : k === K + 1 ? Math.max(j.d, r0 < RP ? HW + .2 : 0) : HW + SH + 1.6, 0, 0, 0);
        const p = a * W + k, q = ((a + 1) % A) * W + k; if (k < W - 1) idx.push(p, q, p + 1, p + 1, q, q + 1);
      }
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('aR', new THREE.Float32BufferAttribute(ar, 4)); g.setAttribute('aT', new THREE.Float32BufferAttribute(new Float32Array(pos.length), 3)); g.setIndex(idx); g.computeVertexNormals();
    const m = new THREE.Mesh(g, mat); m.receiveShadow = true; group.add(m);
  }
  group.children.forEach((m) => { m.matrixAutoUpdate = false; });
  return group;
}

// ---------- señales, hitos y paneles ----------
const SIGN = { curveL: 0, curveR: 1, lim40: 2, lim60: 3, lim80: 4, chevL: 5, chevR: 6, snow: 7, deer: 8, bends: 9, lim50: 10, radar: 11 };
function signAtlas() {
  return canvasTex(1024, 1024, (x, W) => {
    const S = 204; x.clearRect(0, 0, W, W);
    const cell = (i, f) => { x.save(); x.translate((i % 5) * S + S / 2, Math.floor(i / 5) * S + S / 2); f(); x.restore(); };
    const tri = (f) => () => { x.lineJoin = 'round'; x.beginPath(); x.moveTo(0, -78); x.lineTo(84, 66); x.lineTo(-84, 66); x.closePath(); x.lineWidth = 26; x.strokeStyle = '#c3161c'; x.stroke(); x.fillStyle = '#f4f3ee'; x.fill(); x.strokeStyle = x.fillStyle = '#121212'; x.lineWidth = 13; x.lineCap = 'round'; f(); };
    const lim = (n) => () => { x.beginPath(); x.arc(0, 0, 92, 0, 7); x.fillStyle = '#c3161c'; x.fill(); x.beginPath(); x.arc(0, 0, 70, 0, 7); x.fillStyle = '#f4f3ee'; x.fill(); x.fillStyle = '#121212'; x.font = '700 82px Arial'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(n, 0, 6); };
    const chev = (d) => () => { x.fillStyle = '#10131a'; x.fillRect(-98, -98, 196, 196); x.fillStyle = '#f2f2ee'; x.beginPath(); x.moveTo(-60 * d, -86); x.lineTo(0, -86); x.lineTo(62 * d, 0); x.lineTo(0, 86); x.lineTo(-60 * d, 86); x.lineTo(2 * d, 0); x.fill(); };
    const curve = (d) => tri(() => { x.beginPath(); x.moveTo(16 * d, 48); x.quadraticCurveTo(18 * d, 4, -18 * d, -14); x.stroke(); x.beginPath(); x.moveTo(-34 * d, -24); x.lineTo(-4 * d, -34); x.lineTo(-14 * d, 4); x.fill(); });
    [curve(1), curve(-1), lim('40'), lim('60'), lim('80'), chev(-1), chev(1),
      tri(() => { x.lineWidth = 8; for (let i = 0; i < 3; i++) { x.rotate(Math.PI / 3); x.beginPath(); x.moveTo(0, -30); x.lineTo(0, 30); x.stroke(); } }),
      tri(() => { x.beginPath(); x.ellipse(0, 14, 28, 13, -.3, 0, 7); x.fill(); x.lineWidth = 7; for (const q of [-18, -8, 12, 22]) { x.beginPath(); x.moveTo(q, 18); x.lineTo(q - 4, 48); x.stroke(); } x.beginPath(); x.moveTo(22, 4); x.lineTo(34, -22); x.lineTo(26, -44); x.moveTo(34, -22); x.lineTo(46, -40); x.stroke(); }),
      tri(() => { x.beginPath(); x.moveTo(12, 50); x.bezierCurveTo(-40, 20, 40, 4, -6, -32); x.stroke(); }), lim('50'),
      () => { x.fillStyle = '#f4f3ee'; x.fillRect(-94, -94, 188, 188); x.lineWidth = 9; x.strokeStyle = '#121212'; x.strokeRect(-84, -84, 168, 168); x.fillStyle = '#121212'; x.fillRect(-58, -34, 64, 44); x.beginPath(); x.moveTo(4, -22); x.lineTo(24, -34); x.lineTo(24, 10); x.lineTo(4, -2); x.fill(); x.lineWidth = 8; for (const k of [18, 34, 50]) { x.beginPath(); x.arc(22, -12, k, -.6, .6); x.stroke(); } x.font = '700 38px Arial'; x.textAlign = 'center'; x.fillText('RADAR', 0, 58); },
    ].forEach((f, i) => cell(i, f));
  });
}
export function buildRoadside(scene, roads, terrain) {
  const spots = [], hitos = [], r = rng(5);
  const put = (e, i, dir, type, size = .8, h = 1.9, off = 1.75) => { if (roads.tunnel(e, e.s[i], 3)) return; const g = -dir; if (roads.bay({ e, s: e.s[i], lat: g }, 3)) return; spots.push({ x: e.x[i] + e.tz[i] * g * (HW + off), z: e.z[i] - e.tx[i] * g * (HW + off), a: Math.atan2(-e.tx[i] * dir, -e.tz[i] * dir), type, size, h }); };
  for (const e of roads.edges) {
    for (let i = 10; i < e.n - 10; i += 20) if (!roads.tunnel(e, e.s[i], 2)) for (const g of [1, -1]) { if (roads.bay({ e, s: e.s[i], lat: g }) > .4) continue; const x = e.x[i] + e.tz[i] * g * (HW + .75), z = e.z[i] - e.tx[i] * g * (HW + .75); hitos.push([x, terrain.h(x, z), z, Math.atan2(e.tx[i], e.tz[i])]); }
    let last = -99;
    for (let i = 60; i < e.n - 40; i++) {
      const R = 1 / Math.max(1e-6, Math.abs(e.k[i])); if (R > 45 || i - last < 45 || Math.abs(e.k[i]) < Math.abs(e.k[i + 1])) continue; last = i;
      const left = e.k[i] > 0;
      put(e, i - 34, 1, left ? SIGN.curveL : SIGN.curveR); if (i + 34 < e.n - 10) put(e, i + 34, -1, left ? SIGN.curveR : SIGN.curveL);
      if (R < 34) for (let o = -8; o <= 8; o += 4) { const g = left ? -1 : 1, q = i + o; if (roads.tunnel(e, e.s[q], 3) || roads.bay({ e, s: e.s[q], lat: g }, 3)) continue; const x = e.x[q] + e.tz[q] * g * (HW + 1.7), z = e.z[q] - e.tx[q] * g * (HW + 1.7); for (const f of [1, -1]) spots.push({ x, z, a: Math.atan2(-e.tx[q] * f, -e.tz[q] * f) + (left ? .35 : -.35) * f, type: (f > 0) === left ? SIGN.chevL : SIGN.chevR, size: .75, h: .95 }); }
    }
    for (let i = 130; i < e.n - 60; i += 420) { const l = e.id < 2 ? SIGN.lim80 : SIGN.lim60; if (!roads.town(e, e.s[i], 30)) put(e, i, 1, l); if (!roads.town(e, e.s[e.n - i], 30)) put(e, e.n - i, -1, l); }
    const ix = (s) => clamp(Math.round(s / e.len * (e.n - 1)), 0, e.n - 1), town = (d, s) => { put(e, ix(s + d * 14), d, e.id < 2 ? SIGN.lim80 : SIGN.lim60); put(e, ix(s + d * 8), -d, SIGN.lim50); };      // entrada y salida de los pueblos
    for (const t of roads.towns) { if (e.a === t.n.id) town(1, t.r); if (e.b === t.n.id) town(-1, e.len - t.r); }
    for (const q of roads.radars) if (q.e === e) for (const d of [1, -1]) { put(e, ix(q.s - d * 120), d, SIGN.radar, .8, 1.35); put(e, ix(q.s - d * 120), d, { 50: SIGN.lim50, 60: SIGN.lim60, 80: SIGN.lim80 }[q.lim], .8, 2.2); }
    for (const d of [1, -1]) { const i = d > 0 ? 30 : e.n - 31; if (e.id > 1) put(e, i, d, r() < .5 ? SIGN.bends : SIGN.snow); else put(e, i, d, SIGN.deer); }
  }
  // Placas: un único InstancedMesh con celda del atlas por instancia
  const plate = new THREE.PlaneGeometry(1, 1), cells = new Float32Array(spots.length), im = (g, m, n) => { const q = new THREE.InstancedMesh(g, m, n); q.castShadow = true; q.frustumCulled = false; scene.add(q); return q; };
  const pm = patch(new THREE.MeshStandardMaterial({ map: signAtlas(), alphaTest: .5, roughness: .45, side: THREE.DoubleSide }), 'sign', {
    vpars: 'attribute float aCell; varying vec2 vSg;', vert: [['#include <begin_vertex>', '#include <begin_vertex>\nvSg = (vec2(mod(aCell, 5.), floor(aCell / 5.)) + vec2(uv.x, 1. - uv.y)) * vec2(204. / 1024.);']],
    fpars: 'varying vec2 vSg;', frag: [['#include <map_fragment>', 'vec4 sg = texture2D(map, vec2(vSg.x, 1. - vSg.y)); if (!gl_FrontFacing) sg.rgb = vec3(.32); diffuseColor = sg;'], ['#include <emissivemap_fragment>', 'if (gl_FrontFacing) totalEmissiveRadiance += diffuseColor.rgb * .05;']],
  });
  const plates = im(plate, pm, spots.length), pole = new GeoBuilder().box(.06, 1, .06, 0, .5, 0, 0x8b8f93, .5, .7).build(), poles = im(pole, vertexMat(), spots.length), M = new THREE.Matrix4(), Q = new THREE.Quaternion(), Y = new THREE.Vector3(0, 1, 0), V = new THREE.Vector3(), S3 = new THREE.Vector3();
  spots.forEach((s, i) => {
    const y = terrain.h(s.x, s.z); Q.setFromAxisAngle(Y, s.a); cells[i] = s.type; s.y = y;
    plates.setMatrixAt(i, M.compose(V.set(s.x + Math.sin(s.a) * .05, y + s.h, s.z + Math.cos(s.a) * .05), Q, S3.setScalar(s.size))); poles.setMatrixAt(i, M.compose(V.set(s.x, y - .3, s.z), Q, S3.set(1, s.h + .3 + s.size * .35, 1)));
  });
  plate.setAttribute('aCell', new THREE.InstancedBufferAttribute(cells, 1));
  const hg = new GeoBuilder().box(.12, 1.25, .1, 0, .4, 0, 0xe8e8e2, .6, 0).box(.124, .2, .104, 0, .78, 0, 0x111111, .5, 0).box(.07, .1, .11, 0, .78, 0, 0xffa030, .2, .2).build(), hm = im(hg, vertexMat(), hitos.length);
  hitos.forEach(([x, y, z, a], i) => hm.setMatrixAt(i, M.compose(V.set(x, y, z), Q.setFromAxisAngle(Y, a), S3.setScalar(1))));
  return spots;
}
export { TW };
