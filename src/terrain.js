import * as THREE from 'three';
import { clamp, lerp, sstep, noise, fbm, patch, G, AMBIENT, AMB_PARS } from './util.js';
import { HW, TW } from './roads.js';
import { bump, rough } from './bumps.js';

export const N = 2048, C = 2.5, HALF = 2560, SIZE = 5120;
const LEAF = 32;

export class Terrain {
  constructor(A, roads) {
    this.lake = A.roads.lake; this.roads = roads;
    const src = A.height, H = this.H = new Float32Array(N * N), n = 1024;
    // 1) duplica la resolución con interpolación cúbica
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const o = j * n + i, r = (k) => src[j * n + clamp(k, 0, n - 1)]; H[j * 2 * N + i * 2] = src[o]; H[j * 2 * N + i * 2 + 1] = (-r(i - 1) + 9 * r(i) + 9 * r(i + 1) - r(i + 2)) / 16; }
    for (let j = 1; j < N; j += 2) { const r = (k) => clamp(k, 0, N - 2) * N, a = r(j - 3), b = r(j - 1), c = r(j + 1), d = r(j + 3); for (let i = 0; i < N; i++) H[j * N + i] = (-H[a + i] + 9 * H[b + i] + 9 * H[c + i] - H[d + i]) / 16; }
    // 2) relieve fino, mayor cuanto más pendiente
    for (let j = 1; j < N - 1; j++) for (let i = 1; i < N - 1; i++) { const o = j * N + i; if (H[o] < this.lake) continue; const s = Math.min(1.2, Math.abs(H[o + 1] - H[o]) + Math.abs(H[o + N] - H[o])); H[o] += (noise(i * .31, j * .31) - .5) * (.25 + s * 1.7) + (noise(i * .09, j * .09) - .5) * s * 3; }
    // 3) excava y rellena para asentar la carretera
    this._hills(roads);
    const cov = this.cov, wh = new Float32Array(N * N), w = new Float32Array(N * N), D = this.D = new Float32Array(N * N).fill(99), R = 23, rc = Math.ceil(R / C);
    const stamp = (x, y, z) => { const ci = Math.round((x + HALF) / C), cj = Math.round((z + HALF) / C); for (let j = Math.max(0, cj - rc); j <= Math.min(N - 1, cj + rc); j++) for (let i = Math.max(0, ci - rc); i <= Math.min(N - 1, ci + rc); i++) { const d2 = (i * C - HALF - x) ** 2 + (j * C - HALF - z) ** 2; if (d2 > R * R) continue; const o = j * N + i, q = 1 / (d2 * d2 + 1); wh[o] += y * q; w[o] += q; const d = Math.sqrt(d2); if (d < D[o]) D[o] = d; } };
    for (const e of roads.edges) for (let i = 0; i < e.n; i++) if (!roads.tunnel(e, e.s[i], -1)) stamp(e.x[i], e.y[i], e.z[i]);
    for (const v of roads.views) for (let u = -20; u <= 20; u += 2) { const o = roads.at(v.e, v.s + u, {}), w = roads.lay(v, u), y = o.y - o.bank * v.g * HW; for (let l = 2; l < w + 1.9; l += 2) { const q = Math.min(l, w); stamp(o.x + o.tz * v.g * q, y, o.z - o.tx * v.g * q); } }
    for (const nd of roads.nodes) for (let a = 0; a < 24; a++) for (let r = 3; r < 16; r += 2.5) { const x = nd.x + Math.cos(a * .2618) * r, z = nd.z + Math.sin(a * .2618) * r, j = roads.junction(x, z); if (j.d < HW + .3) stamp(x, j.y, z); }
    for (let o = 0; o < N * N; o++) if (D[o] < 90) { if (cov[o] === 1) { D[o] = 99; continue; } const r = wh[o] / w[o] - .3; H[o] = lerp(r, H[o], sstep(HW + 2.4, cov[o] ? cov[o] / 5 : 22, D[o])); }
    this._maps(); this._mesh(A); this._far(A); this._water();
  }

  // Monte sobre los túneles. cov: 1 cubierto (no se excava); otro valor, ancho del desmonte ante la boca (x5)
  _hills(roads) {
    const H = this.H, cov = this.cov = new Uint8Array(N * N), R = 62; this.holes = new Set(); this.mouths = [];
    for (const t of roads.tunnels) {
      const e = t.e, P = []; for (let s = t.a; s <= t.b + .01; s += (t.b - t.a) / Math.ceil((t.b - t.a) / 2)) P.push(roads.at(e, s, {})); t.P = P;
      const n = P.length, f = P[0], l = P[n - 1]; t.ends = [[f.x, f.y, f.z, f.tx, f.tz], [l.x, l.y, l.z, -l.tx, -l.tz]]; this.mouths.push(...t.ends);
      const x0 = Math.min(...P.map((p) => p.x)) - R, x1 = Math.max(...P.map((p) => p.x)) + R, z0 = Math.min(...P.map((p) => p.z)) - R, z1 = Math.max(...P.map((p) => p.z)) + R, ci = (v) => clamp(Math.round((v + HALF) / C), 1, N - 2);
      for (let j = ci(z0); j <= ci(z1); j++) for (let i = ci(x0); i <= ci(x1); i++) {
        const x = i * C - HALF, z = j * C - HALF, o = j * N + i; let b = 1e12, k = 0; for (let q = 0; q < n; q++) { const d = (P[q].x - x) ** 2 + (P[q].z - z) ** 2; if (d < b) { b = d; k = q; } }
        const d = Math.sqrt(b); if (d > R) continue; let along = 9; if (k < 2) along = (x - f.x) * f.tx + (z - f.z) * f.tz; else if (k > n - 3) along = (l.x - x) * l.tx + (l.z - z) * l.tz;
        const inn = along > 1, m = Math.min(k, n - 1 - k) * t.L / (n - 1), top = 9.4 + sstep(0, 16, m) * 2.4 + Math.min(9, t.L * .03) * sstep(8, 60, m) + (noise(x * .06, z * .06) - .5) * 5 * sstep(2, 14, m) + (noise(x * .2, z * .2) - .5) * 1.6;
        const T = P[k].y + top - Math.max(0, d - 11) * .62 - (inn ? 0 : -along * .25); H[o] = lerp(Math.max(H[o], T), H[o], sstep(R - 24, R, d));
        if (inn && d < 25) { cov[o] = 1; if (d < 13) H[o] = Math.max(H[o], P[k].y + 9); } else if (!inn && d < 40) cov[o] = Math.round(lerp(11, 22, sstep(5, 38, d)) * 5);
      }
    }
    // el escalón de cada boca queda detrás del muro: se quitan las celdas que cruzarían el hueco
    for (const [mx, , mz, tx, tz] of this.mouths) { const a = Math.round((mx + HALF) / C), b = Math.round((mz + HALF) / C); for (let j = b - 6; j <= b + 6; j++) for (let i = a - 6; i <= a + 6; i++) { const o = j * N + i, x = (i + .5) * C - HALF - mx, z = (j + .5) * C - HALF - mz; if (Math.abs(x * tz - z * tx) > TW + 2.6) continue; const c = (cov[o] === 1) + (cov[o + 1] === 1) + (cov[o + N] === 1) + (cov[o + N + 1] === 1); if (c && c < 4) this.holes.add(o); } }
  }

  // Altura del terreno (bilineal)
  h(x, z) {
    const u = clamp((x + HALF) / C, 0, N - 1.001), v = clamp((z + HALF) / C, 0, N - 1.001), i = u | 0, j = v | 0, fx = u - i, fy = v - j, o = j * N + i, H = this.H;
    return (H[o] * (1 - fx) + H[o + 1] * fx) * (1 - fy) + (H[o + N] * (1 - fx) + H[o + N + 1] * fx) * fy;
  }
  // Suelo por el que se conduce: asfalto, arcén o monte. Devuelve la altura; this.kind = 0 asfalto, 1 grava, 2 campo
  ground(x, z, y) {
    const r = this.roads.nearest(x, z, 16), t = this.h(x, z); this.kind = 2; this.near = r; if (!r) return t;
    if (r.tun) { if (y > r.y + 7 || r.dist > 12) return t; this.kind = 0; return r.y + sstep(HW + .1, HW + .4, r.dist) * .12; }
    const j = this.roads.junction(x, z); if (j) { r.dist = j.d; r.y = j.y; }
    if (r.e.lay && r.dist > HW - .1) r.dist = Math.max(0, r.dist - this.roads.bay(r));
    if (r.dist < HW) { this.kind = 0; return r.y; }
    if (r.dist < HW + 1.6) { this.kind = 1; return lerp(r.y, t, (r.dist - HW) / 1.6); }
    return t;
  }
  // Relieve fino del último punto consultado, el que solo notan las ruedas
  bump(x, z) { const r = this.near; if (this.kind || !r) return rough(x, z, this.kind); return bump(r.s, r.lat, r.tun, lerp(r.e.fade[r.i], r.e.fade[r.i + 1], r.t)); }
  slope(x, z) { const d = 4; return Math.hypot(this.h(x + d, z) - this.h(x - d, z), this.h(x, z + d) - this.h(x, z - d)) / (2 * d); }
  // Densidad de bosque 0..1
  forest(x, z) {
    const h = this.h(x, z); if (h < this.lake + 1.5) return 0;
    const n = fbm(x / 330 + 40, z / 330 + 7), line = 1 - sstep(300, 410, h + (n - .5) * 160);
    return sstep(.42, .56, n + sstep(90, 200, h) * .16) * line * (1 - sstep(.62, .95, this.slope(x, z)));
  }

  _maps() {
    const H = this.H, D = this.D, d = new Uint8Array(N * N * 4), F = new Float32Array(257 * 257);
    for (let j = 0; j < 257; j++) for (let i = 0; i < 257; i++) F[j * 257 + i] = this.forest(i * 20 - HALF, j * 20 - HALF);
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const o = j * N + i, l = H[i ? o - 1 : o], r = H[i < N - 1 ? o + 1 : o], u = H[j ? o - N : o], b = H[j < N - 1 ? o + N : o];
      const nx = (l - r) / (2 * C), nz = (u - b) / (2 * C), q = 1 / Math.sqrt(nx * nx + nz * nz + 1), a = i / 8, c = j / 8, ia = a | 0, ic = c | 0, fa = a - ia, fc = c - ic, p = ic * 257 + ia;
      d[o * 4] = (nx * q * .5 + .5) * 255; d[o * 4 + 1] = (nz * q * .5 + .5) * 255; d[o * 4 + 2] = 255 * (1 - clamp(D[o] / 16, 0, 1));
      d[o * 4 + 3] = 255 * ((F[p] * (1 - fa) + F[p + 1] * fa) * (1 - fc) + (F[p + 257] * (1 - fa) + F[p + 258] * fa) * fc);
    }
    const t = this.nmap = new THREE.DataTexture(d, N, N, THREE.RGBAFormat); t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true;
  }

  _mesh(A) {
    this.mat = patch(new THREE.MeshStandardMaterial({ roughness: 1 }), 'terrain', {
      uniforms: { tD: { value: A.ground }, tDN: { value: A.groundN }, tM: { value: this.nmap }, uLake: { value: this.lake } },
      vpars: 'varying vec3 vWP;', vert: [['#include <begin_vertex>', '#include <begin_vertex>\nvWP = position;']],
      fpars: `precision highp sampler2DArray; uniform sampler2DArray tD, tDN; uniform sampler2D tM; uniform float uLake, uWet; varying vec3 vWP; vec3 gN; float gR;
        vec3 two(float l, float s) { vec3 a = texture(tD, vec3(vWP.xz * s, l)).rgb, b = texture(tD, vec3(vWP.zx * s * .173, l)).rgb; return a * (b / max(.08, dot(b, vec3(.333)))) * .55 + a * b * 1.3 + b * .1; }`,
      frag: [
        ['#include <map_fragment>', `
          vec2 P = vWP.xz; vec4 nm = texture(tM, ((P + ${HALF}.) / ${C} + .5) / ${N}.); gN = vec3(nm.r * 2. - 1.0039, 0., nm.g * 2. - 1.0039); gN.y = sqrt(max(.05, 1. - dot(gN.xz, gN.xz))); gN = normalize(gN);
          float dist = length(vWP - cameraPosition), near = 1. - smoothstep(30., 130., dist);
          float n1 = texture(tD, vec3(P * .0041, 0.)).g / .28, n2 = texture(tD, vec3(P.yx * .021, 2.)).g / .42; float nn = (n1 + n2) * .5 - 1.;
          // capas
          vec3 grass = two(0., .24), wood = two(1., .2), gravel = two(4., .3);
          grass *= mix(vec3(.80, .82, .66), vec3(1.10, .90, .66), clamp(nn * .9 + .5 + smoothstep(220., 420., vWP.y) * .5, 0., 1.));
          vec3 bw = pow(abs(gN), vec3(4.)); bw /= bw.x + bw.y + bw.z;
          vec3 r1 = texture(tD, vec3(vWP.zy * .085, 2.)).rgb * bw.x + texture(tD, vec3(P * .085, 2.)).rgb * bw.y + texture(tD, vec3(vWP.xy * .085, 2.)).rgb * bw.z;
          vec3 r2 = texture(tD, vec3(vWP.zy * .017, 2.)).rgb * bw.x + texture(tD, vec3(P * .017, 2.)).rgb * bw.y + texture(tD, vec3(vWP.xy * .017, 2.)).rgb * bw.z;
          vec3 rock = r1 * r2 * 2.1 + r1 * .16; rock *= mix(vec3(.93, .97, 1.05), vec3(1.08, 1., .9), clamp(nn + .5, 0., 1.));
          vec3 snow = texture(tD, vec3(P * .06, 3.)).rgb;
          float wF = nm.a, wR = smoothstep(.83, .69, gN.y + nn * .1 + (r1.g - .4) * .12), wS = smoothstep(395., 480., vWP.y + nn * 80.) * smoothstep(.56, .74, gN.y + nn * .12);
          float wG = max(smoothstep(.62, .72, nm.b + nn * .1) , smoothstep(3.2, 1.2, vWP.y - uLake + nn * 2.));
          vec3 c = mix(grass, wood * .8, smoothstep(.15, .7, wF + nn * .25));
          c = mix(c, vec3(.030, .046, .017), wF * smoothstep(500., 1700., dist) * .85);                // a lo lejos, el bosque se lee como masa
          c = mix(c, gravel * .85, wG); c = mix(c, rock, wR); c = mix(c, snow, wS);
          c *= mix(1., .45, smoothstep(uLake + .4, uLake - 1., vWP.y));
          c *= 1. - .2 * uWet; diffuseColor.rgb = c; gR = mix(mix(.96, .7, wS), .5, uWet * (.35 + .5 * wR));
          vec3 dn = texture(tDN, vec3(P * .24, 0.)).xyz * (1. - max(wG, wR)) + texture(tDN, vec3(P * .3, 2.)).xyz * wG * (1. - wR);
          vec2 dt = (dn.xy * 2. - (1. - wR)) * (1. - wS * .8) * near * .7;
          vec3 rn = (texture(tDN, vec3(vWP.zy * .085, 1.)).xyz * 2. - 1.) * bw.x, rm = (texture(tDN, vec3(vWP.xy * .085, 1.)).xyz * 2. - 1.) * bw.z, rt = (texture(tDN, vec3(P * .085, 1.)).xyz * 2. - 1.) * bw.y;
          float rs = wR * (1. - wS * .7) * (1. - smoothstep(150., 700., dist)) * 1.1;
          gN = normalize(gN + vec3(dt.x, 0., -dt.y) + rs * (vec3(0., rn.y, rn.x) + vec3(rm.x, rm.y, 0.) + vec3(rt.x, 0., -rt.y)));`],
        ['#include <roughnessmap_fragment>', 'float roughnessFactor = gR;'],
        ['#include <normal_fragment_begin>', 'vec3 normal = normalize((viewMatrix * vec4(gN, 0.)).xyz); vec3 nonPerturbedNormal = normal;'],
      ],
    });
    this.group = new THREE.Group(); this.cache = new Map(); this.active = new Set();
    const g = LEAF + 1, idx = []; for (let j = 0; j < LEAF; j++) for (let i = 0; i < LEAF; i++) { const o = j * g + i; idx.push(o, o + g, o + 1, o + 1, o + g, o + g + 1); }
    const ring = []; for (let i = 0; i < LEAF; i++) ring.push(i); for (let j = 0; j < LEAF; j++) ring.push(j * g + LEAF); for (let i = LEAF; i > 0; i--) ring.push(LEAF * g + i); for (let j = LEAF; j > 0; j--) ring.push(j * g);
    this.ring = ring; const b = g * g, m = ring.length; for (let k = 0; k < m; k++) { const a = ring[k], c = ring[(k + 1) % m], d = b + k, e = b + (k + 1) % m; idx.push(a, c, d, d, c, e); }
    this.index = new THREE.BufferAttribute(new Uint16Array(idx), 1);
  }
  _cut(ci, cj, g) {                                                 // índice sin las celdas que taparían la boca de un túnel
    let A = null; for (let j = 0; j < LEAF; j++) for (let i = 0; i < LEAF; i++) if (this.holes.has((cj + j) * N + ci + i)) { A ??= Array.from(this.index.array); A.fill(0, (j * LEAF + i) * 6, (j * LEAF + i) * 6 + 6); }
    return A ? new THREE.BufferAttribute(new Uint16Array(A), 1) : this.index;
  }
  _node(ci, cj, step) {
    const key = step * 4e6 + (cj / LEAF) * 2000 + ci / LEAF; let m = this.cache.get(key); if (m) return m;
    const g = LEAF + 1, p = new Float32Array((g * g + this.ring.length) * 3), H = this.H, D = this.D; let mn = 1e9, mx = -1e9;
    for (let j = 0; j < g; j++) for (let i = 0; i < g; i++) {
      const a = Math.min(N - 1, ci + i * step), b = Math.min(N - 1, cj + j * step); let h = H[b * N + a];
      if (step > 1 && D[b * N + a] < step * C * 1.5 + HW + 2) { const r = Math.min(step, 8), q = Math.max(1, r >> 2); for (let v = -r; v <= r; v += q) for (let u = -r; u <= r; u += q) { const aa = clamp(a + u, 0, N - 1), bb = clamp(b + v, 0, N - 1), t = H[bb * N + aa]; if (D[bb * N + aa] < HW + 3 && t < h) h = t; } h -= .15 * step; }
      const o = (j * g + i) * 3; p[o] = a * C - HALF; p[o + 1] = h; p[o + 2] = b * C - HALF; if (h < mn) mn = h; if (h > mx) mx = h;
    }
    const drop = 1.5 + step * C * .9; this.ring.forEach((r, k) => { const o = (g * g + k) * 3; p[o] = p[r * 3]; p[o + 1] = p[r * 3 + 1] - (this.cov[Math.min(N - 1, cj + Math.floor(r / g) * step) * N + Math.min(N - 1, ci + r % g * step)] === 1 ? 1.2 : drop); p[o + 2] = p[r * 3 + 2]; });
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(p, 3)); geo.setIndex(step === 1 ? this._cut(ci, cj, g) : this.index);
    const s = LEAF * step * C / 2; geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(ci * C - HALF + s, (mn + mx) / 2, cj * C - HALF + s), Math.hypot(s * 1.42, (mx - mn) / 2 + drop));
    m = new THREE.Mesh(geo, this.mat); m.receiveShadow = true; m.matrixAutoUpdate = false; m.userData.key = key; this.cache.set(key, m); return m;
  }
  _mouth(ci, cj, s, x, z) { const a = ci * C - HALF, b = cj * C - HALF; for (const m of this.mouths) if (m[0] > a - 12 && m[0] < a + s + 12 && m[2] > b - 12 && m[2] < b + s + 12 && Math.hypot(m[0] - x, m[2] - z) < 620) return true; return false; }
  update(cam, detail = 1.7) {
    const next = new Set(), x = cam.x, z = cam.z;
    const go = (ci, cj, step) => {
      const s = LEAF * step * C, dx = Math.max(0, Math.abs(ci * C - HALF + s / 2 - x) - s / 2), dz = Math.max(0, Math.abs(cj * C - HALF + s / 2 - z) - s / 2);
      if (step > 1 && (Math.hypot(dx, dz) < s * detail * .62 || this._mouth(ci, cj, s, x, z))) { const h = step / 2, o = LEAF * h; go(ci, cj, h); go(ci + o, cj, h); go(ci, cj + o, h); go(ci + o, cj + o, h); } else next.add(this._node(ci, cj, step));
    };
    const top = 32, w = LEAF * top; for (let j = 0; j < N; j += w) for (let i = 0; i < N; i += w) go(i, j, top);
    for (const m of this.active) if (!next.has(m)) this.group.remove(m);
    for (const m of next) if (!this.active.has(m)) this.group.add(m);
    this.active = next;
    if (this.cache.size > 900) for (const [k, m] of this.cache) if (!next.has(m)) { m.geometry.dispose(); this.cache.delete(k); if (this.cache.size < 600) break; }
  }

  // Sierra lejana, fuera del mapa jugable
  // Sierra lejana: crestas quebradas, y roca, nieve y bosque pintados por píxel
  _far(A) {
    const at = (x, z) => { const u = clamp(x / 100 + 128, 0, 254.999), v = clamp(z / 100 + 128, 0, 254.999), i = u | 0, j = v | 0, a = u - i, b = v - j, o = j * 256 + i, F = A.far; return (F[o] * (1 - a) + F[o + 1] * a) * (1 - b) + (F[o + 256] * (1 - a) + F[o + 257] * a) * b; };
    const ridge = (x, z, s, k) => 1 - Math.abs(noise(x / s + k, z / s + k * 3) * 2 - 1), mat = patch(new THREE.MeshLambertMaterial(), 'farland', {
      uniforms: { tD: { value: A.ground }, tDN: { value: A.groundN } }, vpars: 'varying vec3 vWP, vWN;', vert: [['#include <begin_vertex>', '#include <begin_vertex>\nvWP = position; vWN = normal;']],
      fpars: 'precision highp sampler2DArray; uniform sampler2DArray tD, tDN; varying vec3 vWP, vWN; vec3 fN;' + AMB_PARS, frag: [AMBIENT, ['#include <map_fragment>', `
        vec3 n = normalize(vWN), bw = pow(abs(n), vec3(3.)); bw /= bw.x + bw.y + bw.z; vec3 r = vec3(0.), m = vec3(0.);
        for (int i = 0; i < 3; i++) { float s = i == 0 ? .0009 : i == 1 ? .0031 : .011, w = i == 0 ? .9 : i == 1 ? 1. : .55; r += (texture(tD, vec3(vWP.zy * s, 2.)).rgb * bw.x + texture(tD, vec3(vWP.xz * s, 2.)).rgb * bw.y + texture(tD, vec3(vWP.xy * s, 2.)).rgb * bw.z) * w / 2.45;
          vec3 a = texture(tDN, vec3(vWP.zy * s, 1.)).xyz * 2. - 1., b = texture(tDN, vec3(vWP.xz * s, 1.)).xyz * 2. - 1., c = texture(tDN, vec3(vWP.xy * s, 1.)).xyz * 2. - 1.; m += w * (vec3(0., a.y, a.x) * bw.x + vec3(b.x, 0., -b.y) * bw.y + vec3(c.x, c.y, 0.) * bw.z); }
        fN = normalize(n + m * .85); float k = (r.g - .4) * 2., h = vWP.y;
        vec3 rock = r * r * 1.5 + .02, wood = vec3(.040, .056, .024) * (.6 + r.g), c = mix(wood, rock, smoothstep(230., 330., h + k * 130.));
        c = mix(c, rock, smoothstep(.72, .55, n.y)); c = mix(c, vec3(.74, .78, .86), smoothstep(370., 470., h + k * 170.) * smoothstep(.50, .74, fN.y + k * .16)); diffuseColor.rgb = c;`],
        ['#include <normal_fragment_begin>', 'float faceDirection = 1.; vec3 normal = normalize((viewMatrix * vec4(fN, 0.)).xyz); vec3 nonPerturbedNormal = normal;']] });
    for (const [st, a, b, dy] of [[50, 2350, 7500, 0], [100, 7400, 12700, -25]]) {
      const n = Math.round(2 * b / st) + 1, p = new Float32Array(n * n * 3), idx = [], q = (o) => Math.max(Math.abs((o % n) * st - b), Math.abs((o / n | 0) * st - b)) < a;
      for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const x = i * st - b, z = j * st - b, o = j * n + i, e = Math.max(Math.abs(x), Math.abs(z)); let h = at(x, z); const w = sstep(190, 430, h) * sstep(2500, 3300, e); h += w * ((ridge(x, z, 520, 7) - .55) * 150 + (ridge(x, z, 210, 3) - .5) * 70); if (e < 2550) h -= 260; p[o * 3] = x; p[o * 3 + 1] = h + dy; p[o * 3 + 2] = z; if (i < n - 1 && j < n - 1 && !(q(o) && q(o + 1) && q(o + n) && q(o + n + 1))) idx.push(o, o + n, o + 1, o + 1, o + n, o + n + 1); }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p, 3)); g.setIndex(idx); g.computeVertexNormals(); this.group.add(new THREE.Mesh(g, mat));
    }
  }
  _water() {
    const g = new THREE.PlaneGeometry(1500, 900); g.rotateX(-Math.PI / 2);
    const m = patch(new THREE.MeshStandardMaterial({ color: 0x0b2a30, roughness: .06, metalness: 0, transparent: true, opacity: .93, envMapIntensity: 1.3 }), 'water', {
      vpars: 'varying vec3 vWP;', vert: [['#include <begin_vertex>', '#include <begin_vertex>\nvWP = (modelMatrix * vec4(position, 1.)).xyz;']],
      fpars: `uniform float uTime, uProbeK; uniform highp samplerCube uProbe; varying vec3 vWP;
        vec2 wv(vec2 p, vec2 d, float f, float s) { float a = dot(p, d) * f + uTime * s; return d * cos(a) * f; }`,
      frag: [['#include <normal_fragment_maps>', `vec2 q = vWP.xz, w = vec2(0.); q += sin(q.yx * .13 + uTime * .2) * 1.7;
        w += wv(q, vec2(.8, .6), .9, 1.1) * .03 + wv(q, vec2(-.5, .86), 1.7, 1.7) * .016 + wv(q, vec2(.95, -.3), 3.1, 2.3) * .008 + wv(q, vec2(.1, 1.), 5.3, 3.1) * .004;
        w *= 1. - smoothstep(60., 500., length(vWP - cameraPosition)) * .8; normal = normalize((viewMatrix * vec4(-w.x, 1., -w.y, 0.)).xyz);`],
        ['#include <lights_fragment_maps>', `#include <lights_fragment_maps>
          if (uProbeK > .5) radiance = mix(radiance, textureLod(uProbe, inverseTransformDirection(reflect(-geometryViewDir, geometryNormal), viewMatrix), 1.5).rgb, .7);`]],
    });
    const w = new THREE.Mesh(g, m); w.position.set(250, this.lake, 860); w.receiveShadow = true; this.group.add(w); this.water = w;
  }
}
