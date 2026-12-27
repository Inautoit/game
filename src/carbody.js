import * as THREE from 'three';
import { clamp, lerp, sstep, patch, GeoBuilder, vertexMat } from './util.js';

// Carrocerías modeladas como superficies implícitas: perfil lateral, planta y sección
// se cortan entre sí con radios suaves y se mallan con "surface nets". Cristales, faros,
// juntas y rejillas se dibujan en el shader sobre esa superficie, con bordes nítidos.
// Ejes: +z morro, +x izquierda, y=0 suelo.

const spline = (pts) => {
  const n = pts.length, m = pts.map((p, i) => { const a = pts[Math.max(0, i - 1)], b = pts[Math.min(n - 1, i + 1)]; const s0 = i ? (p[1] - a[1]) / (p[0] - a[0]) : 0, s1 = i < n - 1 ? (b[1] - p[1]) / (b[0] - p[0]) : 0; return i && i < n - 1 ? (s0 * s1 <= 0 ? (s0 + s1) * .25 : (s0 + s1) / 2) : (i ? s0 : s1); });
  return (x) => {
    if (x <= pts[0][0]) return pts[0][1] + m[0] * (x - pts[0][0]); if (x >= pts[n - 1][0]) return pts[n - 1][1] + m[n - 1] * (x - pts[n - 1][0]);
    let i = 0; while (pts[i + 1][0] < x) i++; const h = pts[i + 1][0] - pts[i][0], t = (x - pts[i][0]) / h, t2 = t * t, t3 = t2 * t;
    return pts[i][1] * (2 * t3 - 3 * t2 + 1) + m[i] * h * (t3 - 2 * t2 + t) + pts[i + 1][1] * (3 * t2 - 2 * t3) + m[i + 1] * h * (t3 - t2);
  };
};
const smax = (a, b, k) => { const h = Math.max(0, k - Math.abs(a - b)); return Math.max(a, b) + h * h / (4 * k); };
const smin = (a, b, k) => -smax(-a, -b, k);

// ---------- tipos de vehículo ----------
const base = { crown: .05, noseV: .34, noseY: .52, noseP: .2, tailV: .2, tailY: .78, tailP: .13, bottom: .19, tumble: .36, kS: .09, kE: .16, kR: .11, mid: .58, wR: .335, wW: .235, arch: .385, glassTop: .055, crease: 1 };
export const TYPES = {
  sport: { ...base, name: 'sport', L: 4.62, track: 1.6, zf: 1.42, zr: -1.4, res: .028,
    top: [[-2.31, .93], [-1.95, .985], [-1.4, .985], [-.5, .925], [.6, .915], [1.05, .905], [1.55, .85], [2.0, .745], [2.31, .62]],
    W: [[-2.31, .80], [-1.7, .925], [-1.2, .93], [-.4, .895], [.6, .895], [1.3, .925], [1.8, .905], [2.31, .79]],
    roof: [[-2.2, .84], [-1.75, 1.03], [-1.15, 1.25], [-.55, 1.375], [-.05, 1.41], [.3, 1.38], [.75, 1.16], [1.2, .92], [1.5, .74]],
    Wg: [[-2, .62], [-1.2, .725], [-.2, .775], [.7, .765], [1.3, .70]], wR: .345, wW: .255, arch: .392, bottom: .165,
    zH: .34, zRh: -.72, zB: -.28, zC: -1.32, cS: .55, doors: [.92, -.3, 9], hood: [1.14, .62], trunk: -1.72, hl: [.635, .652, .2, .052, .16], gr: [.40, .42, .085, .05], in: [.70, .37, .115, .075], tl: [.56, .80, .30, .043], bar: 1, black: .30, darkRoof: 1, twin: 1 },
  // BMW M2 (F87): 4,46 x 1,85 x 1,41 m, 2,69 m entre ejes
  m2: { ...base, name: 'm2', m2: 1, L: 4.461, track: 1.60, zf: 1.44, zr: -1.253, res: .026, bottom: .15, flare: .040, tailY: .72, tailV: .16, tailP: .12, noseY: .46, noseV: .26, noseP: .19, kE: .11, kS: .075, tumble: .40, glassTop: .05, mid: .56,
    top: [[-2.23, .965], [-2.05, .995], [-1.7, 1.005], [-1.2, .985], [-.5, .945], [.4, .94], [.95, .955], [1.4, .915], [1.8, .845], [2.05, .775], [2.23, .70]],
    W: [[-2.23, .775], [-1.9, .87], [-1.25, .915], [-.65, .872], [.3, .865], [.9, .882], [1.44, .905], [1.85, .872], [2.1, .80], [2.23, .72]],
    roof: [[-1.9, .92], [-1.64, 1.02], [-1.32, 1.195], [-.93, 1.35], [-.5, 1.41], [.0, 1.41], [.33, 1.352], [.78, 1.155], [1.12, .99], [1.4, .86]],
    Wg: [[-2, .60], [-1.3, .695], [-.4, .742], [.4, .742], [1.2, .67]], wR: .334, wW: .26, arch: .378,
    zH: .34, zRh: -.93, zB: -.46, zC: -1.15, cS: 0, doors: [.90, -.50, 9], hood: [1.12, .64], trunk: -1.62, hl: [.6, .68, .2, .06, 0], gr: [.45, .3, 0, .02], in: [9, 9, .1, .1], tl: [.7, .8, .3, .05], bar: 0, black: .205, darkRoof: 0, twin: 0 },
  sedan: { ...base, name: 'sedan', L: 4.7, track: 1.56, zf: 1.4, zr: -1.4, res: .06,
    top: [[-2.35, .98], [-2, 1.03], [-1.3, 1.01], [.6, .95], [1.1, .94], [1.7, .86], [2.1, .77], [2.35, .66]], W: [[-2.35, .77], [-1.6, .895], [0, .895], [1.4, .9], [2.0, .86], [2.35, .74]],
    roof: [[-2, .92], [-1.6, 1.1], [-1.05, 1.33], [-.5, 1.44], [0, 1.465], [.35, 1.43], [.85, 1.2], [1.3, .96], [1.6, .78]], Wg: [[-2, .62], [-1, .73], [0, .765], [.8, .755], [1.3, .7]],
    zH: .38, zRh: -.8, zB: -.2, zC: -1.35, cS: .5, doors: [.95, -.18, -1.02], hood: [1.2, .64], trunk: -1.75, hl: [.63, .69, .17, .06, .14], gr: [.55, .36, .10, .05], in: [.66, .36, .12, .05], tl: [.62, .86, .2, .07], bar: 0, black: .27, darkRoof: 0, twin: 0 },
  hatch: { ...base, name: 'hatch', L: 4.05, track: 1.5, zf: 1.28, zr: -1.27, res: .058, tailV: .12, tailY: .7, tailP: .1,
    top: [[-2.03, .95], [-1.6, 1.0], [0, .97], [.7, .95], [1.1, .93], [1.6, .82], [2.03, .67]], W: [[-2.03, .77], [-1.4, .875], [0, .87], [1.2, .88], [1.7, .85], [2.03, .72]],
    roof: [[-2.15, .82], [-1.95, 1.0], [-1.72, 1.3], [-1.45, 1.42], [-.6, 1.49], [0, 1.5], [.35, 1.46], [.85, 1.2], [1.25, .97], [1.6, .75]], Wg: [[-2, .66], [-1, .74], [0, .76], [.8, .74], [1.3, .68]], wR: .315, arch: .365,
    zH: .38, zRh: -1.5, zB: -.25, zC: -1.32, cS: .3, doors: [.88, -.2, -1.0], hood: [1.15, .62], trunk: 9, hl: [.61, .72, .15, .085, .2], gr: [.42, .40, .10, .05], in: [.64, .36, .10, .05], tl: [.70, .92, .09, .15], bar: 0, black: .28, darkRoof: 0, twin: 0 },
  suv: { ...base, name: 'suv', L: 4.6, track: 1.6, zf: 1.38, zr: -1.36, res: .062, bottom: .27, tailV: .1, tailY: .8, tailP: .1, mid: .72, noseY: .66,
    top: [[-2.3, 1.08], [-1.8, 1.13], [0, 1.1], [.7, 1.08], [1.15, 1.07], [1.8, 1.0], [2.3, .87]], W: [[-2.3, .82], [-1.6, .93], [0, .92], [1.4, .935], [1.95, .9], [2.3, .8]],
    roof: [[-2.4, 1.0], [-2.2, 1.2], [-1.98, 1.48], [-1.7, 1.61], [-.8, 1.685], [0, 1.7], [.4, 1.66], [.85, 1.42], [1.3, 1.1], [1.6, .9]], Wg: [[-2.2, .72], [-1, .79], [0, .8], [.8, .78], [1.3, .72]], wR: .365, wW: .25, arch: .425,
    zH: .42, zRh: -1.72, zB: -.2, zC: -1.75, cS: .15, doors: [.95, -.16, -1.0], hood: [1.2, .68], trunk: 9, hl: [.66, .90, .18, .055, .12], gr: [.76, .38, .13, .05], in: [.7, .5, .12, .06], tl: [.68, 1.0, .16, .10], bar: 0, black: .42, darkRoof: 0, twin: 0 },
  van: { ...base, name: 'van', L: 5.4, track: 1.7, zf: 1.75, zr: -1.6, res: .08, bottom: .26, tailV: .03, tailY: 1, tailP: .03, mid: .8, noseY: .75, noseV: .25, tumble: .1, kR: .16, crease: 0,
    top: [[-2.7, 1.2], [0, 1.2], [1.6, 1.17], [2.0, 1.13], [2.4, 1.02], [2.7, .9]], W: [[-2.7, .96], [0, .98], [1.8, .98], [2.3, .94], [2.7, .82]],
    roof: [[-2.75, 2.3], [-2.5, 2.38], [0, 2.42], [.75, 2.38], [1.1, 2.15], [1.7, 1.5], [2.1, 1.1], [2.3, .9]], Wg: [[-2.7, .93], [0, .945], [1.2, .93], [2, .86]], wR: .345, arch: .41, glassTop: .26,
    zH: 1.22, zRh: -9, zB: 9, zC: .5, cS: 0, doors: [1.62, .5, -.75], hood: [1.98, .7], trunk: 9, hl: [.72, .88, .12, .12, .3], gr: [.68, .46, .09, .04], in: [.7, .42, .1, .05], tl: [.87, 1.15, .06, .24], bar: 0, black: .46, darkRoof: 0, twin: 0 },
  truck: { ...base, name: 'truck', L: 8.2, track: 1.9, zf: 2.85, zr: -2.2, res: .09, bottom: .42, zTail: 1.75, tailV: 0, tailP: 0, noseV: .06, noseY: .9, noseP: .1, mid: 1, tumble: .06, kR: .2, kE: .22, crease: 0,
    top: [[1.7, 1.5], [3.4, 1.5], [3.9, 1.48], [4.1, 1.44]], W: [[1.7, 1.12], [3.6, 1.13], [4.1, 1.05]], roof: [[1.7, 2.78], [2.4, 2.86], [3.3, 2.82], [3.62, 2.66], [3.95, 1.7], [4.12, 1.2]], Wg: [[1.7, 1.09], [3.4, 1.09], [4.1, 1.0]], wR: .48, wW: .29, arch: .60, glassTop: .5,
    zH: 3.55, zRh: -9, zB: 9, zC: 2.45, cS: 0, doors: [3.5, 2.35, 9], hood: [9, 9], trunk: 9, hl: [.82, .72, .17, .085, 0], gr: [1.08, .74, .17, .04], in: [.3, .48, .3, .07], tl: [9, 9, .1, .1], bar: 0, black: .6, darkRoof: 0, twin: 0 },
  bus: { ...base, name: 'bus', L: 11, track: 2.05, zf: 3.1, zr: -2.6, res: .13, bottom: .32, tailV: .01, tailP: .02, noseV: .02, noseY: 1, noseP: .06, mid: 1, tumble: .02, kR: .22, kE: .25, crease: 0,
    top: [[-5.5, 1.35], [5.5, 1.3]], W: [[-5.5, 1.22], [5, 1.25], [5.5, 1.2]], roof: [[-5.5, 3.1], [-5, 3.2], [4.6, 3.2], [5.0, 3.08], [5.35, 1.7], [5.5, 1.2]], Wg: [[-5.5, 1.22], [5, 1.24], [5.5, 1.18]], wR: .48, wW: .29, arch: .60, glassTop: .48,
    zH: 4.9, zRh: -9, zB: 9, zC: -5.2, cS: 0, doors: [4.75, 3.85, 9], hood: [9, 9], trunk: 9, hl: [.95, .72, .17, .075, .1], gr: [.5, .7, .05, .03], in: [2.0, .1, .01, .01], tl: [1.08, 1.0, .07, .28], bar: 0, black: .45, darkRoof: 0, twin: 0, pillars: 1.35 },
};

function field(s) {
  const top = spline(s.top), W = spline(s.W), roof = spline(s.roof), Wg = spline(s.Wg), L2 = s.L / 2, T = s.zTail ?? -L2;
  const o = { f: 0, r: 0, sd: 0, bt: 0 };
  return (x, y, z) => {
    x = Math.abs(x); const wz = W(z), tz = top(z), dy = y - s.mid;
    let side = wz - (dy < 0 ? .26 * dy * dy + .02 * -dy : .1 * dy * dy + .06 * Math.max(0, dy - .12)); 
    if (s.crease) { const c = (y - (tz - .14 - .012 * z)) / .05; side += (s.m2 ? .020 : .012) * Math.exp(-(c * c)) - .010 * Math.exp(-(((y - tz + .30) / .1) ** 2)); }
    for (const w of [s.zf, s.zr]) { const d = Math.hypot(z - w, y - s.wR) - s.arch - .02; if (d > -.2 && d < .4) side += (s.flare || .026) * Math.exp(-((d / .085) ** 2)) * (y > .2 ? 1 : 0); }
    let a = y - tz + s.crown * (x / wz) ** 2 * (z > s.zH ? 1 : .6), b = x - side;
    if (s.m2 && z > .75) { const xc = .27 + .13 * (2.2 - z), k = (x - xc) / .045; a -= .011 * Math.exp(-k * k) * sstep(.75, 1.1, z) + .008 * sstep(xc + .02, xc - .1, x) * sstep(.75, 1.1, z); }
    if (s.m2 && z < -1.95) a -= .022 * sstep(-1.95, -2.2, z);
    const end = Math.max(0, Math.abs(z) - L2 + .7), c = s.bottom + end * end * .12 - y;
    const ny = y - s.noseY, d = z - (L2 - s.noseP * x * x - (ny > 0 ? s.noseV * 1.5 * ny * ny : s.noseV * .7 * ny * ny)), ty = y - s.tailY, e = T - z + s.tailP * x * x + s.tailV * ty * ty;
    let f = smax(a, b, s.kS); f = smax(f, smax(d, e, .02), s.kE); f = smax(f, c, .07);
    // habitáculo
    const q = z > (s.zH + s.zRh) / 2 ? z + (s.zH > 0 ? .16 : 0) * x * x : z - .1 * x * x, rz = roof(q), sl = (roof(q + .02) - roof(q - .02)) / .04, nrm = 1 / Math.sqrt(1 + sl * sl);
    const r = (y - rz + .07 * x * x) * nrm, by = y - tz, sd = x - (Wg(z) - s.tumble * Math.max(-.1, by) - .1 * by * by);
    let g = smax(r, sd, s.kR); g = smax(g, e, .12); g = Math.max(g, tz - .16 - y);
    o.f = smin(f, g, .022); o.r = -r; o.sd = -sd; o.bt = f; return o;
  };
}

function meshBody(s) {
  const F = field(s), h = s.res, wm = Math.max(...s.W.map((p) => p[1])) + .08, ym = Math.max(...s.roof.map((p) => p[1])) + .1;
  const nx = Math.ceil(wm / h) * 2 + 1, cx = (nx - 1) / 2, ny = Math.ceil(ym / h) + 1, z0 = (s.zTail ?? -s.L / 2) - .1, nz = Math.ceil((s.L / 2 + .1 - z0) / h) + 1;
  const V = new Float32Array(nx * ny * nz), id = (i, j, k) => (k * ny + j) * nx + i;
  // muestreo grueso primero: solo se evalúa a fondo cerca de la superficie
  for (let k = 0; k < nz; k += 1) for (let j = 0; j < ny; j++) for (let i = cx; i < nx;) {
    const f = F((i - cx) * h, j * h, z0 + k * h).f, skip = Math.max(1, Math.floor(Math.abs(f) / h * .35) - 1);
    for (let q = 0; q < skip && i < nx; q++, i++) V[id(i, j, k)] = V[id(2 * cx - i, j, k)] = f;
  }
  const map = new Int32Array(nx * ny * nz).fill(-1), P = [], idx = [];
  for (let k = 0; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    const o = id(i, j, k); let m = 0; const v = []; for (let c = 0; c < 8; c++) { const q = V[o + (c & 1) + ((c >> 1) & 1) * nx + (c >> 2) * nx * ny]; v.push(q); if (q < 0) m |= 1 << c; }
    if (m === 0 || m === 255) continue; let x = 0, y = 0, z = 0, n = 0;
    for (let a = 0; a < 8; a++) for (const b of [1, 2, 4]) { if (a & b) continue; const p = v[a], q = v[a | b]; if ((p < 0) === (q < 0)) continue; const t = p / (p - q); x += (a & 1) + (b === 1 ? t : 0); y += ((a >> 1) & 1) + (b === 2 ? t : 0); z += (a >> 2) + (b === 4 ? t : 0); n++; }
    map[o] = P.length / 3; P.push((i - cx + x / n) * h, (j + y / n) * h, z0 + (k + z / n) * h);
  }
  const quad = (a, b, c, d, f) => { if (a < 0 || b < 0 || c < 0 || d < 0) return; f ? idx.push(a, b, c, a, c, d) : idx.push(a, c, b, a, d, c); };
  for (let k = 1; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
    const o = id(i, j, k), v = V[o] < 0, X = 1, Y = nx, Z = nx * ny;
    if (v !== V[o + X] < 0) quad(map[o - Y - Z], map[o - Z], map[o], map[o - Y], v);
    if (v !== V[o + Y] < 0) quad(map[o - X - Z], map[o - X], map[o], map[o - Z], v);
    if (v !== V[o + Z] < 0) quad(map[o - X - Y], map[o - Y], map[o], map[o - X], v);
  }
  const n = P.length / 3, N = new Float32Array(n * 3), C = new Float32Array(n * 3), E = h * .35;
  for (let i = 0; i < n; i++) {
    let x = P[i * 3], y = P[i * 3 + 1], z = P[i * 3 + 2], gx, gy, gz, l;
    for (let it = 0; it < 3; it++) {
      gx = F(x + E, y, z).f - F(x - E, y, z).f; gy = F(x, y + E, z).f - F(x, y - E, z).f; gz = F(x, y, z + E).f - F(x, y, z - E).f; l = Math.hypot(gx, gy, gz) || 1;
      if (it < 2) { const m = clamp(F(x, y, z).f / (l / (2 * E)), -h * .5, h * .5) / l; x -= gx * m; y -= gy * m; z -= gz * m; }
    }
    P[i * 3] = x; P[i * 3 + 1] = y; P[i * 3 + 2] = z; N[i * 3] = gx / l; N[i * 3 + 1] = gy / l; N[i * 3 + 2] = gz / l;
    const o = F(x, y, z); C[i * 3] = o.r; C[i * 3 + 1] = o.sd; C[i * 3 + 2] = o.bt;
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.BufferAttribute(N, 3)); g.setAttribute('aC', new THREE.BufferAttribute(C, 3)); g.setIndex(idx); return g;
}

// Cara y zaga del M2, dibujadas como polígonos sobre la chapa (u rodea la esquina)
const poly = (name, pts) => { const n = pts.length; return `float ${name}(vec2 q) { vec2 v[${n}] = vec2[${n}](${pts.map((p) => `vec2(${p[0].toFixed(3)}, ${p[1].toFixed(3)})`).join(', ')}); float d = dot(q - v[0], q - v[0]), s = 1.; for (int i = 0, j = ${n - 1}; i < ${n}; j = i, i++) { vec2 e = v[j] - v[i], w = q - v[i], b = w - e * clamp(dot(w, e) / dot(e, e), 0., 1.); d = min(d, dot(b, b)); bvec3 c = bvec3(q.y >= v[i].y, q.y < v[j].y, e.x * w.y > e.y * w.x); if (all(c) || all(not(c))) s = -s; } return s * sqrt(d); }\n`; };
const KID = [[.050, .575], [.040, .705], [.075, .728], [.285, .722], [.318, .690], [.268, .578], [.235, .560], [.075, .560]];
const M2_FN = poly('pHead', [[.375, .622], [.392, .700], [.62, .748], [.90, .790], [1.17, .822], [1.08, .748], [.93, .690], [.70, .640], [.56, .612]]) + poly('pKid', KID)
  + poly('pMid', [[.0, .205], [.0, .368], [.47, .368], [.545, .345], [.50, .205]]) + poly('pSide', [[.625, .222], [.660, .410], [.98, .472], [1.06, .420], [.99, .250], [.90, .215]])
  + poly('pTail', [[.415, .792], [.418, .868], [.72, .902], [1.03, .918], [1.10, .885], [1.02, .800], [.90, .722], [.745, .712], [.715, .780]]) + poly('pGill', [[.985, .500], [.975, .640], [.790, .662], [.835, .560]]);
const M2_FACE = `
        if (p.z > 0.) {
          float u = ax + .75 * (sL.x - p.z), on = step(sL.x - .75, p.z); vec2 q = vec2(u, p.y);
          float d = pHead(q), m = cov(d) * on; vec2 e1 = q - vec2(.545, .676), e2 = q - vec2(.800, .722); float r1 = length(e1), r2 = length(e2), pr = min(r1, r2);
          vec3 hc = mix(vec3(.05, .055, .06), vec3(.012), smoothstep(-.03, 0., d)) + .035 * step(.6, fract(q.x * 30. + q.y * 8.)) * step(.05, pr); hc = mix(hc, vec3(.45), cov(pr - .046)); hc = mix(hc, vec3(.015), cov(pr - .038)); hc = mix(hc, vec3(.22, .25, .3), cov(length(min(r1, r2) == r1 ? e1 - vec2(-.008, .010) : e2 - vec2(-.008, .010)) - .010));
          float ring = cov(abs(pr - .043) - .0045), cut = step(-.030, min(r1, r2) == r1 ? e1.y : e2.y); ring *= cut; float ind = cov(abs(d + .014) - .004) * step(.90, u);
          c = mix(c, hc, m); bR = mix(bR, .06, m); bM = mix(bM, .25, m); bCC = mix(bCC, 1., m); bE += m * (vec3(1., .97, .9) * (ring * (2.2 + 2.2 * vLt.x) + cov(pr - .030) * vLt.x * 9.) + vec3(1., .42, .02) * ind * (p.x > 0. ? step(.5, mod(vLt.z, 2.)) : step(1.5, vLt.z)) * 7.);
          ln = max(ln, seam(d, .004) * on);
          float g = min(pKid(vec2(ax, p.y)), min(pMid(vec2(ax, p.y)), pSide(q))), gm = cov(g) * on * step(.0, n0.z + .35);
          vec2 h = vec2(u * sign(p.x), p.y) * vec2(38., 60.); h.x += .5 * mod(floor(h.y), 2.); float hole = smoothstep(.02, .16, max(abs(fract(h.x) - .5), abs(fract(h.y) - .5)) - .26); hole = mix(hole, .4, smoothstep(.15, .6, fwidth(h.y))) * step(p.y, .5);
          float dep = smoothstep(0., -.03, g); c = mix(c, vec3(.004) + .030 * hole * (1. - .5 * dep), gm); bR = mix(bR, .55, gm); bM = mix(bM, 0., gm); bCC *= 1. - gm; float rim = cov(abs(g - .004) - .005) * on; c = mix(c, vec3(.010), rim); bR = mix(bR, .2, rim);
          float lp = cov(max(p.y - .205, .0 - p.y)) * on; c = mix(c, vec3(.012), lp); bM = mix(bM, 0., lp); bR = mix(bR, .35, lp);
          float gl2 = cov(pGill(vec2(p.z, p.y))) * sideF; c = mix(c, vec3(.010), gl2); bM = mix(bM, 0., gl2); bR = mix(bR, .3, gl2); float st = cov(abs(p.y - .60 - (p.z - .88) * -.12) - .006) * gl2; c = mix(c, vec3(.6), st); bM = mix(bM, 1., st);
        } else {
          float u = ax + .75 * (p.z + sL.x), on = step(p.z, -sL.x + .7); vec2 q = vec2(u, p.y);
          float d = pTail(q), m = cov(d) * on, lit = cov(abs(d + .026) - .008), blk = cov(abs(d) - .004);
          vec3 tc = mix(vec3(.20, .005, .007), vec3(.05, .002, .003), smoothstep(-.012, -.04, d)); float rv = cov(rb(q - vec2(.53, .822), vec2(.06, .014), .008)); tc = mix(tc, vec3(.4), rv * .6);
          c = mix(c, tc, m); bR = mix(bR, .05, m); bM = mix(bM, 0., m); bCC = mix(bCC, 1., m); bE += m * (vec3(1., .015, .01) * (lit * (.45 + 2.6 * vLt.x) + vLt.y * (2.5 * smoothstep(-.02, -.035, d) + 4. * lit) * step(.70, u)) + vec3(1., .38, .02) * smoothstep(-.03, -.04, d) * step(.86, u) * (p.x > 0. ? step(.5, mod(vLt.z, 2.)) : step(1.5, vLt.z)) * 6. + vec3(1.) * rv * vLt.w * 4.);
          ln = max(ln, seam(d, .004) * on);
          float df = cov(max(p.y - .335 - .03 * smoothstep(.50, .60, ax), ax - .665)) * step(p.z, -sL.x + .35); c = mix(c, vec3(.011), df); bR = mix(bR, .42, df); bM = mix(bM, 0., df); bCC *= 1. - df;
          float rf = cov(rb(vec2(ax - .70, p.y - .425), vec2(.085, .012), .008)) * rear; c = mix(c, vec3(.25, .006, .008), rf); bE += rf * vec3(.10, .002, .002) * vLt.x;
          float rc = seam(abs(p.y - .775) < .085 ? ax - .32 : 9., .004) + seam(ax < .32 ? abs(p.y - .775) - .085 : 9., .004); ln = max(ln, min(rc, 1.) * rear); ln = max(ln, seam(p.y - .665, .0035) * rear * step(ax, .70));
        }
`;

// ---------- material de carrocería ----------
function bodyMat(s) {
  const v = (a) => new THREE.Vector4(a[0], a[1], a[2] ?? 0, a[3] ?? 0);
  const u = { sL: v([s.L / 2, s.zf, s.zr, s.arch]), sG: v([s.zH, s.zRh, s.zB, s.zC]), sD: v([...s.doors, s.cS]), sH: v([...s.hood, s.trunk, s.black]), sHl: v(s.hl), sGr: v(s.gr), sIn: v(s.in), sTl: v(s.tl),
    sX: v([s.wR, s.hl[4], s.bar, s.darkRoof]), sY: v([s.glassTop, s.pillars || 0, s.W[Math.floor(s.W.length / 2)][1], s.twin]) };
  const uniforms = {}; for (const k in u) uniforms[k] = { value: u[k] };
  return patch(new THREE.MeshPhysicalMaterial({ color: 0xffffff, metalness: .5, roughness: .35, clearcoat: 1, clearcoatRoughness: .035, envMapIntensity: 1.15 }), s.m2 ? 'm2body' : 'carbody', {
    uniforms, vpars: 'attribute vec3 aC; attribute vec4 iLight; varying vec3 vC, vP, vN0; varying vec4 vLt;',
    vert: [['#include <begin_vertex>', '#include <begin_vertex>\nvC = aC; vP = position; vN0 = normal; vLt = iLight;']],
    fpars: `uniform vec4 sL, sG, sD, sH, sHl, sGr, sIn, sTl, sX, sY; uniform float uNight; varying vec3 vC, vP, vN0; varying vec4 vLt; float bR, bM, bCC; vec3 bE;
      float rb(vec2 p, vec2 b, float r) { vec2 q = abs(p) - b + r; return length(max(q, 0.)) + min(max(q.x, q.y), 0.) - r; }
      float cov(float d) { float w = fwidth(d) + 1e-5; return clamp(.5 - d / w, 0., 1.); }                // dentro = d < 0
      float seam(float d, float hw) { float w = max(fwidth(d), 1e-5); return clamp((hw + w * .5 - abs(d)) / w, 0., 1.) * min(1., 2. * hw / w); }
${s.m2 ? M2_FN : ''}`,
    frag: [
      ['#include <color_fragment>', `#include <color_fragment>
        vec3 p = vP, n0 = normalize(vN0); float ax = abs(p.x), r = vC.x, sd = vC.y, bt = vC.z;
        vec2 wf = vec2(p.z - sL.y, p.y - sX.x), wr = vec2(p.z - sL.z, p.y - sX.x); float dw = min(length(wf), length(wr)) - sL.w;
        float inner = sY.z - .34; if (ax > inner && dw < 0.) discard;
        vec3 paint = diffuseColor.rgb, c = paint; bR = .34; bM = .55; bCC = 1.; bE = vec3(0.);
        float front = step(0., p.z) * smoothstep(.05, .2, n0.z), rear = step(p.z, 0.) * smoothstep(.05, .2, -n0.z), sideF = smoothstep(.45, .6, abs(n0.x)), topF = smoothstep(.5, .65, n0.y);
        // --- plásticos bajos y pasos de rueda ---
        float low = p.y - sH.w; low = min(low, dw - .035 * step(.4, sH.w));
        float k = cov(low); if (sH.w < .4) k *= 1. - sideF * .0;
        c = mix(c, vec3(.018), k); bR = mix(bR, .62, k); bM = mix(bM, 0., k); bCC *= 1. - k;
        // --- juntas ---
        float ln = 0., yl = p.y - .75;
        for (int i = 0; i < 3; i++) { float zd = sD[i]; float d = p.z - zd - (i == 0 ? -.10 : .05) * yl * yl * 2.; if (i == 2) d = p.z - zd - .35 * max(0., .72 - p.y) * step(p.y, .72) ; ln = max(ln, seam(d, .0035) * sideF * step(sH.w + .02, p.y) * step(.0, dw)); }
        ln = max(ln, seam(p.y - sH.w - .06, .003) * sideF * step(p.z, sD.x) * step(sG.w, p.z) * step(0., dw) * step(bt, .02));
        float hx = ax - sH.y - (sL.x - p.z) * .06; ln = max(ln, seam(hx, .0035) * topF * step(sH.x - .12, p.z) * step(p.z, sL.x - .28));
        ln = max(ln, seam(p.z - sL.x + .27 + ax * ax * .22, .0035) * topF * step(ax, sH.y + .02) * step(sH.x, 8.));
        ln = max(ln, seam(p.z - sH.z + .0, .0035) * topF * step(ax, .66) * step(bt, .02)); ln = max(ln, seam(ax - .66, .0035) * topF * step(p.z, sH.z) * step(bt, .02));
        // --- manetas ---
        for (int i = 0; i < 2; i++) { float zh = sD[i + 1] + .16; if (sD[i + 1] > 8.) continue; vec2 q = vec2(p.z - zh, p.y - (sH.w * .55 + .66)); float d = rb(q, vec2(.10, .016), .014); float s = cov(d - .008) * sideF * step(bt, .02); c = mix(c, paint * .25, s * .7); c = mix(c, paint * 1.1 + .03, cov(d) * sideF * step(bt, .02)); }
        // --- cristales ---
        float cp = p.z - sG.w - sD.w * max(0., bt)${s.m2 ? ' - max(0., .10 - bt) * 1.9' : ''}; float gs = min(min(r - sY.x, bt - .028), cp);
        if (sG.z < 8.) gs = min(gs, abs(p.z - sG.z - .02) - .032); if (sY.y > 0.) gs = min(gs, abs(mod(p.z + 40.3, sY.y) - sY.y * .5) < .0 ? -1. : (sY.y * .5 - abs(mod(p.z + 40.3, sY.y) - sY.y * .5)) - .04);
        float gf = min(min(sd - .06, bt - .02), max(p.z - sG.x, sG.y - p.z)); gf = min(gf, .09 - r);
        float gl = max(gs * step(.0, sd > r ? -1. : 1.), gf), trim = max(min(min(r - sY.x + .022, bt - .008), cp + .02) * (sd > r ? -1. : 1.), gf + .02 + sX.w * .02);
        if (sX.w > .5) trim = max(trim, min(min(sd - .10, .12 - r), min(sG.x + .1 - p.z, p.z - sG.y + .1)));          // techo negro
        float tk = cov(-trim) * smoothstep(.0, .012, bt); c = mix(c, vec3(.008), tk); bR = mix(bR, .16, tk); bM = mix(bM, 0., tk);
        float gk = cov(-gl) * smoothstep(.0, .012, bt); vec3 gc = vec3(.010, .013, .014) * (1. + 1.6 * smoothstep(.1, .5, bt)); c = mix(c, gc, gk); bR = mix(bR, .03, gk); bM = mix(bM, 0., gk);
        // --- frontal ---
        ${s.m2 ? M2_FACE : `
        if (p.z > 0.) {
          vec2 q = vec2(ax - sHl.x, p.y - sHl.y - sX.y * (ax - sHl.x)); float d = rb(q, sHl.zw, min(sHl.w * .8, .05)), m = cov(d) * step(sL.x - .62, p.z);
          vec3 hc = vec3(.03) + .05 * step(.5, fract(q.x * 38.)); float pr = min(length(q - vec2(-sHl.z * .35, -.004)), length(q - vec2(sHl.z * .32, -.004))) - sHl.w * .55; hc = mix(hc, vec3(.35), cov(pr)); hc = mix(hc, vec3(.02), cov(pr + .012));
          float drl = cov(abs(q.y - sHl.w * .72) - .006) + cov(abs(q.x + sHl.z * .9) - .005) * step(-sHl.w * .6, q.y);
          c = mix(c, hc, m); bR = mix(bR, .08, m); bM = mix(bM, .3, m); bE += m * (vec3(1., .97, .9) * (min(drl, 1.) * (1.6 + 2. * vLt.x) + cov(pr + .01) * vLt.x * 9.) + vec3(1., .42, .02) * min(drl, 1.) * (p.x > 0. ? step(.5, mod(vLt.z, 2.)) : step(1.5, vLt.z)) * 6.);
          ln = max(ln, seam(d, .003) * step(sL.x - .62, p.z) * front);
          float g1 = rb(vec2(ax, p.y - sGr.x), sGr.yz, sGr.w), g2 = rb(vec2(ax - sIn.x, p.y - sIn.y), sIn.zw, .03), g = min(g1, g2); float gm = cov(g) * front;
          vec2 h = vec2(p.x, p.y) * vec2(34., 52.); h.x += .5 * mod(floor(h.y), 2.); float hole = smoothstep(.16, .30, max(abs(fract(h.x) - .5), abs(fract(h.y) - .5)) - .14); hole = mix(hole, .35, smoothstep(.15, .6, fwidth(h.y)));
          c = mix(c, vec3(.004) + .035 * hole, gm); bR = mix(bR, .5, gm); bM = mix(bM, 0., gm); bCC *= 1. - gm; float rim = cov(abs(g) - .006) * front; c = mix(c, vec3(.012), rim); bR = mix(bR, .2, rim);
          float lg = length(vec2(p.x, p.y - sHl.y - .012)) - .036; if (sX.w > .5) { float lk = cov(abs(lg) - .005) * front; c = mix(c, vec3(.7), lk); bM = mix(bM, 1., lk); bR = mix(bR, .15, lk); }
        } else {
        // --- trasera ---
          vec2 q = vec2(ax - sTl.x, p.y - sTl.y); float d = rb(q, sTl.zw, .03), m = cov(d) * step(p.z, -sL.x + .5); float bar = cov(max(abs(p.y - sTl.y) - .017, ax - sTl.x)) * sX.z * rear; m = max(m, bar); m *= 1. - tk;
          float led = cov(abs(abs(q.y) - sTl.w * .45) - sTl.w * .12) * cov(d + .012); led = max(led, bar);
          c = mix(c, vec3(.16, .004, .006), m); bR = mix(bR, .1, m); bM = mix(bM, .1, m); bE += m * (vec3(1., .015, .01) * (led * (.5 + 1.6 * vLt.x) + vLt.y * (3.5 + 3. * led)) + vec3(1., .38, .02) * cov(max(d + .01, sTl.z * .3 - q.x)) * (p.x > 0. ? step(.5, mod(vLt.z, 2.)) : step(1.5, vLt.z)) * 5. + vec3(1.) * vLt.w * cov(abs(q.x + sTl.z * .5) - .03) * 3.);
          float df = cov(max(p.y - sH.w - .13, ax - sY.z * .74)) * rear; c = mix(c, vec3(.014), df); bR = mix(bR, .5, df); bM = mix(bM, 0., df); bCC *= 1. - df;
          float ex = min(length(vec2(ax - .56, p.y - sH.w - .02)), sY.w > .5 ? length(vec2(ax - .43, p.y - sH.w - .02)) : 9.) - .045; if (sX.w > .5) { float ek = cov(ex) * rear; c = mix(c, vec3(.5), ek); bM = mix(bM, 1., ek); bR = mix(bR, .2, ek); c = mix(c, vec3(.003), cov(ex + .01) * rear); }
        }
        `}
        // --- matrícula ---
        float py = ${s.m2 ? 'p.z > 0. ? .455 : .775' : 'p.z > 0. ? sGr.x - sGr.z * .2 : (sX.w > .5 ? .60 : sTl.y - .17 - sTl.w * .4)'}; vec2 pq = vec2(p.x, p.y - py); float pd = rb(pq, vec2(.26, .056), .012), pm = cov(pd) * max(front, rear) * step(sL.x - .5, abs(p.z));
        vec2 tx = vec2(pq.x * (p.z > 0. ? 1. : -1.) + .19, pq.y) * vec2(17., 13.); float ch = fract(sin(floor(tx.x) * 91.7 + dot(paint, vec3(7., 3., 5.))) * 437.); vec2 tf = fract(tx) - .5; float gly = step(0., tx.x) * step(tx.x, 7.) * step(.5, abs(floor(tx.x) - 4.) ) * step(abs(tf.x), .33) * step(abs(pq.y), .036) * max(step(.17, abs(tf.x)), step(.6, fract(pq.y * 13. * (1. + ch) + ch)));
        vec3 pc = mix(vec3(.72), vec3(.02), gly); pc = mix(pc, vec3(.01, .06, .4), step(tx.x, -.35)); c = mix(c, pc, pm); bR = mix(bR, .4, pm); bM = mix(bM, 0., pm); bE *= 1. - pm; bE += pm * rear * vec3(.25) * vLt.x * pc;
        c *= 1. - ln * .93; bCC *= 1. - ln; bR = mix(bR, .8, ln);
        c *= mix(.35, 1., smoothstep(-.02, .10, dw)) ; c *= mix(.45, 1., smoothstep(-.9, -.1, n0.y));
        diffuseColor.rgb = c;`],
      ['#include <roughnessmap_fragment>', 'float roughnessFactor = bR;'], ['#include <metalnessmap_fragment>', 'float metalnessFactor = bM;'],
      ['#include <lights_physical_fragment>', '#include <lights_physical_fragment>\nmaterial.clearcoat *= clamp(bCC, 0., 1.);'],
      ['#include <emissivemap_fragment>', 'totalEmissiveRadiance += bE;'],
    ],
  });
}

// ---------- ruedas ----------
function lathe(pts, seg = 40) { const g = new THREE.LatheGeometry(pts.map(([r, x]) => new THREE.Vector2(r, x)), seg); g.rotateZ(-Math.PI / 2); return g; }  // eje en X; +x es la cara exterior
export function makeWheel(R, w, sport, seg = 36) {
  const b = new GeoBuilder(), h = w / 2, ri = R * (sport ? .74 : .66), I = new THREE.Matrix4();
  b.add(lathe([[ri, -h * .9], [ri + .012, -h * .98], [R * .9, -h], [R * .965, -h * .86], [R, -h * .62], [R, h * .62], [R * .965, h * .86], [R * .9, h], [ri + .012, h * .98], [ri, h * .9]], seg), I, 0x0b0b0c, .88, 0);
  for (const q of [-.34, 0, .34]) b.add(lathe([[R + .0008, h * (q - .035)], [R + .0008, h * (q + .035)]], seg), I, 0x020202, 1, 0);
  const rim = sport ? 0x8d9299 : 0x9ca0a4;
  b.add(lathe([[ri + .006, h * .9], [ri + .006, h * .97], [ri - .012, h * .97], [ri - .028, h * .8], [ri - .035, -h * .2], [ri - .02, -h * .9]].reverse(), seg), I, rim, .28, .9);
  b.add(lathe([[.001, h * .1], [ri * .8, h * .1]], 28), I, 0x4d4d50, .35, .9);                    // disco de freno
  b.add(lathe([[.001, -h * .5], [ri, -h * .5]], 24), I, 0x040404, 1, 0);
  if (sport === 'm2') return m2Rim(b, R, h, ri);
  const N = sport ? 5 : 7, sh = new THREE.Shape(), a = .055, c = ri * .42; sh.moveTo(-a * .62, .03); sh.lineTo(-c * .16, ri * .55); sh.lineTo(-c * .34, ri - .02); sh.lineTo(-c * .16, ri - .012); sh.lineTo(-c * .02, ri * .6); if (sport) { sh.lineTo(c * .02, ri * .6); sh.lineTo(c * .16, ri - .012); } else sh.lineTo(c * .12, ri - .012); sh.lineTo(c * .34, ri - .02); sh.lineTo(c * .16, ri * .55); sh.lineTo(a * .62, .03);
  const sp = new THREE.ExtrudeGeometry(sh, { depth: .022, bevelEnabled: true, bevelThickness: .007, bevelSize: .006, bevelSegments: 1 });
  for (let i = 0; i < N; i++) b.add(sp, new THREE.Matrix4().makeRotationY(Math.PI / 2).premultiply(new THREE.Matrix4().makeRotationX(i * Math.PI * 2 / N)).setPosition(h * .62, 0, 0), rim, .26, .92);
  b.add(lathe([[.001, h * .98], [.05, h * .96], [.062, h * .6]].reverse(), 20), I, rim, .3, .9);
  for (let i = 0; i < 5; i++) b.add(new THREE.CylinderGeometry(.007, .007, .02, 6), new THREE.Matrix4().makeRotationZ(Math.PI / 2).setPosition(h * .9, Math.cos(i * 1.2566) * .04, Math.sin(i * 1.2566) * .04), 0x222222, .4, .8);
  return b.build();
}

// Llanta M 437: diez radios finos agrupados de dos en dos
function m2Rim(b, R, h, ri) {
  const I = new THREE.Matrix4(), dk = 0x2b2d31, sh = new THREE.Shape(); sh.moveTo(-.017, .03); sh.lineTo(-.0125, ri * .55); sh.lineTo(-.021, ri - .012); sh.lineTo(.021, ri - .012); sh.lineTo(.0125, ri * .55); sh.lineTo(.017, .03);
  const sp = new THREE.ExtrudeGeometry(sh, { depth: .020, bevelEnabled: true, bevelThickness: .008, bevelSize: .005, bevelSegments: 2 }), face = new THREE.ShapeGeometry(sh);
  for (let i = 0; i < 5; i++) for (const o of [-.19, .19]) { const R1 = new THREE.Matrix4().makeRotationX(i * Math.PI * .4 + o).multiply(new THREE.Matrix4().makeRotationY(Math.PI / 2)); const t = new THREE.Matrix4().makeShear(0, 0, 0, .10, 0, 0); b.add(sp, R1.clone().setPosition(h * .60, 0, 0), dk, .25, .85); b.add(face, R1.clone().setPosition(h * .60 + .0295, 0, 0), 0x9ba0a6, .22, .95); }
  b.add(lathe([[.001, h * .92], [.032, h * .91], [.038, h * .84], [.066, h * .80], [.075, h * .55]].reverse(), 24), I, dk, .3, .8);
  for (let i = 0; i < 5; i++) b.add(new THREE.CylinderGeometry(.008, .008, .02, 8), new THREE.Matrix4().makeRotationZ(Math.PI / 2).setPosition(h * .82, Math.cos(i * 1.2566) * .054, Math.sin(i * 1.2566) * .054), 0x101010, .4, .8);
  return b.build();
}
// Pinza de freno azul: acompaña a la dirección pero no gira con la rueda
function caliper(R, w) { const b = new GeoBuilder(), h = w / 2, r1 = R * .74 * .8; for (const [x0, x1, c, a] of [[-h * .25, h * .42, 0x15439c, .95]]) b.add(new THREE.LatheGeometry([[r1 * .60, x0], [r1 * 1.10, x0], [r1 * 1.10, x1 - .012], [r1 * 1.03, x1], [r1 * .66, x1], [r1 * .60, x1 - .012], [r1 * .60, x0]].map(([a2, y]) => new THREE.Vector2(a2, y)), 14, -a / 2, a).rotateZ(-Math.PI / 2), new THREE.Matrix4(), c, .3, .2); return b.build(); }

// Relieve del M2: riñones, difusor, escapes y alerón, apoyados sobre la superficie real
function m2Trims(s, b, mt) {
  const F = field(s), M = new THREE.Matrix4(), I = new THREE.Matrix4();
  const hitZ = (x, y, dir) => { let z = dir * (s.L / 2 + .25), a = z; for (let i = 0; i < 90; i++) { if (F(x, y, z).f < 0) break; a = z; z -= dir * .01; } for (let i = 0; i < 9; i++) { const m = (a + z) / 2; F(x, y, m).f < 0 ? z = m : a = m; } return z; };
  const hitY = (x, z) => { let y = 1.3, a = y; for (let i = 0; i < 100; i++) { if (F(x, y, z).bt < 0) break; a = y; y -= .01; } for (let i = 0; i < 9; i++) { const m = (a + y) / 2; F(x, m, z).bt < 0 ? y = m : a = m; } return y; };
  const drape = (g, dir) => { const P = g.attributes.position; for (let i = 0; i < P.count; i++) P.setZ(i, hitZ(P.getX(i), P.getY(i), dir) + dir * P.getZ(i)); g.computeVertexNormals(); return g; };
  for (const g of [1, -1]) {
    const mk = (k, o) => { const cx = .178, cy = .645, q = KID.map(([x, y]) => new THREE.Vector2((cx + (x - cx) * k) * g, cy + (y - cy) * k)); if (g < 0) q.reverse(); return o ? new THREE.Path(q) : new THREE.Shape(q); };
    const f = mk(1.05); f.holes.push(mk(.90, 1)); b.add(drape(new THREE.ExtrudeGeometry(f, { depth: .022, bevelEnabled: true, bevelThickness: .005, bevelSize: .003, bevelSegments: 2 }), 1), I, 0x08090a, .16, .3);
    for (let i = 0; i < 8; i++) { const x = .072 + i * .0275, y1 = x > .27 ? .62 : .572; b.add(drape(new THREE.BoxGeometry(.009, .716 - y1, .026, 1, 6, 1).translate(x * g, (.716 + y1) / 2, .001), 1), I, 0x0b0c0e, .22, .3); }
    for (const x of [.405, .525]) { const z = hitZ(x * g, .262, -1); mt.add(lathe([[.036, -.10], [.036, .055], [.040, .060], [.044, .055], [.044, -.10]], 28).rotateY(Math.PI / 2), M.clone().makeTranslation(x * g, .262, z + .015), 0xb4b7bb, .16, 1); mt.add(new THREE.CircleGeometry(.036, 24).rotateY(Math.PI), M.clone().makeTranslation(x * g, .262, z + .06), 0x020202, 1, 0); }
    b.box(.012, .09, .16, .13 * g, .215, -s.L / 2 + .10, 0x0a0a0b, .4, 0); b.box(.012, .09, .16, .28 * g, .215, -s.L / 2 + .11, 0x0a0a0b, .4, 0);
    b.box(.02, .035, 1.75, (spline(s.W)(0) - .03) * g, .175, .08, 0x0b0b0c, .35, 0);
  }
  { const g = new THREE.BoxGeometry(1.36, .012, .075, 34, 1, 5), P = g.attributes.position; for (let i = 0; i < P.count; i++) { const x = P.getX(i), t = P.getZ(i) / .075 + .5, z = -s.L / 2 + .185 + P.getZ(i) - .075 + .10 * x * x; P.setXYZ(i, x, hitY(x, z) + P.getY(i) + .003 + .020 * Math.max(0, 1 - t) ** 1.5 * (1 - (x / .70) ** 6), z); } g.computeVertexNormals(); b.add(g, I, 0x090a0b, .18, .2); }
  { const g = drape(new THREE.BoxGeometry(1.30, .014, .05, 34, 1, 1).translate(0, .172, .012), 1); b.add(g, I, 0x0a0a0b, .3, 0); }
  { const g = new THREE.SphereGeometry(1, 14, 10).scale(.018, .05, .075), z = -.80; b.add(g, M.clone().makeRotationX(-.32).setPosition(0, spline(s.roof)(z) + .005, z), 0x0a0a0b, .2, .2); }
}

// Piezas añadidas: retrovisores, pasos de rueda, caja del camión...
function trims(s, mt) {
  const b = new GeoBuilder(), M = new THREE.Matrix4(), hw = (z) => spline(s.W)(z), top = spline(s.top);
  for (const g of [1, -1]) {
    const big = s.L > 5, zm = big ? s.zH + (s.name === 'bus' ? .55 : .35) : s.zH + .38, ym = top(zm) + (big ? .5 : .1), xm = (big ? hw(zm) + .16 : spline(s.Wg)(zm) + .16) * g;
    const mg = new THREE.SphereGeometry(1, 22, 16); if (!big) { const P = mg.attributes.position, f = (v) => Math.sign(v) * Math.abs(v) ** .72 * .92; for (let i = 0; i < P.count; i++) P.setXYZ(i, f(P.getX(i)), f(P.getY(i)), f(P.getZ(i))); mg.computeVertexNormals(); }
    b.add(mg, M.clone().makeScale(big ? .07 : .105, big ? .2 : .068, big ? .05 : .062).setPosition(xm, ym, zm), big ? 0x0a0a0a : 0xffffff, .3, .4);
    b.add(new THREE.CircleGeometry(1, 18), new THREE.Matrix4().makeScale(big ? .058 : .088, big ? .18 : .052, 1).premultiply(new THREE.Matrix4().makeRotationY(Math.PI)).setPosition(xm, ym, zm - (big ? .051 : .063)), 0x9aa4ad, .04, 1);
    b.box(.12, .03, .05, xm - g * .1, ym - (big ? .0 : .05), zm, 0x070707, .5, 0);
    for (const z of [s.zf, s.zr]) { if (s.name === 'truck' && z === s.zr) continue; const R = s.arch + .02, g1 = new THREE.CylinderGeometry(R, R, .42, 28, 1, true); g1.rotateZ(Math.PI / 2); const x = (hw(z) - .235) * g, g2 = new THREE.CircleGeometry(R, 28); g2.rotateY(Math.PI / 2 * g); for (const q of [g1, g2]) { const P = q.attributes.position; for (let i = 0; i < P.count; i++) P.setY(i, Math.max(P.getY(i), s.bottom + .05 - s.wR)); } b.add(g1, M.clone().makeTranslation(x, s.wR, z), 0x050505, 1, 0); b.add(g2, M.clone().makeTranslation(x - g * .2, s.wR, z), 0x040404, 1, 0); }
  }
  if (s.name === 'truck') {
    b.box(2.44, 2.35, 5.65, 0, 2.2, -1.25, 0xffffff, .5, .1); b.box(2.46, .1, 5.67, 0, 1.02, -1.25, 0x333333, .6, .5); b.box(.9, .24, 6.6, 0, .82, -.6, 0x111111, .8, .3); b.box(2.3, .1, .1, 0, .5, -4.02, 0x222222, .6, .4);
    for (const g of [1, -1]) { b.box(.5, .5, 1, g * .85, .72, .6, 0x555555, .5, .6); b.box(.04, .3, 2.5, g * 1.18, .75, -.4, 0x8a8a8a, .5, .5); b.box(.3, .14, .04, g * .95, .72, -4.1, 0x5c0406, .3, 0); b.box(.5, .7, .02, g * .9, .5, -2.95, 0x050505, .9, 0); }
  }
  if (s.m2) m2Trims(s, b, mt);
  if (s.name === 'bus') for (const g of [1, -1]) b.box(.02, .12, 9, g * 1.245, 1.12, 0, 0x101820, .3, .2);
  return b.build();
}

// Un tipo de vehículo listo para dibujar `count` unidades
export class VehicleModel {
  constructor(type, count, scene, scale = 1) {
    const s = this.spec = { ...TYPES[type] }; if (scale > 1 && type !== 'sport' && type !== 'm2') s.res *= scale; this.count = count;
    const g = meshBody(s); this.light = new THREE.InstancedBufferAttribute(new Float32Array(count * 4), 4); this.light.setUsage(THREE.DynamicDrawUsage); g.setAttribute('iLight', this.light);
    const mt = new GeoBuilder(); this.body = new THREE.InstancedMesh(g, bodyMat(s), count); this.trim = new THREE.InstancedMesh(trims(s, mt), VehicleModel.trimMat ??= vertexMat({ side: THREE.DoubleSide }), count);
    this.wheel = new THREE.InstancedMesh(makeWheel(s.wR, s.wW, s.m2 ? 'm2' : !!s.twin, s.m2 || type === 'sport' ? 56 : 26), VehicleModel.wheelMat ??= vertexMat({}), count * 4);
    this.parts = [this.body, this.trim, this.wheel]; if (s.m2) this.parts.push(this.cal = new THREE.InstancedMesh(caliper(s.wR, s.wW), VehicleModel.wheelMat, count * 4), this.metal = new THREE.InstancedMesh(mt.build(), VehicleModel.wheelMat, count));
    for (const m of this.parts) { m.castShadow = m.receiveShadow = true; m.frustumCulled = false; m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); scene.add(m); }
    this.wheelPos = [[1, s.zf], [-1, s.zf], [1, s.zr], [-1, s.zr]].map(([g2, z]) => new THREE.Vector3(g2 * s.track / 2, s.wR, z));
  }
  setColor(i, c) { const k = new THREE.Color(c); this.body.setColorAt(i, k); this.trim.setColorAt(i, k); this.body.instanceColor.needsUpdate = this.trim.instanceColor.needsUpdate = true; }
  hide(i) { const z = _z.makeScale(0, 0, 0); this.body.setMatrixAt(i, z); this.trim.setMatrixAt(i, z); for (let k = 0; k < 4; k++) this.wheel.setMatrixAt(i * 4 + k, z); }
  // m: matriz del vehículo; wheels: [{y, steer, spin}]
  set(i, m, wheels) {
    this.body.setMatrixAt(i, m); this.trim.setMatrixAt(i, m); this.metal?.setMatrixAt(i, m);
    for (let k = 0; k < 4; k++) { const w = wheels[k], p = this.wheelPos[k]; _e.set(p.x > 0 ? w.spin : -w.spin, w.steer + (p.x > 0 ? 0 : Math.PI), 0, 'YXZ'); _m.makeRotationFromEuler(_e).setPosition(p.x, p.y + (w.y || 0), p.z); this.wheel.setMatrixAt(i * 4 + k, _m.premultiply(m)); if (this.cal) { _e.set((p.z > 0) === (p.x > 0) ? Math.PI : 0, w.steer + (p.x > 0 ? 0 : Math.PI), 0, 'YXZ'); _m.makeRotationFromEuler(_e).setPosition(p.x, p.y + (w.y || 0), p.z); this.cal.setMatrixAt(i * 4 + k, _m.premultiply(m)); } }
  }
  setLight(i, a, b, c, d) { this.light.setXYZW(i, a, b, c, d); }
  show(v) { for (const m of this.parts) m.visible = v; }
  flush() { for (const m of this.parts) m.instanceMatrix.needsUpdate = true; this.light.needsUpdate = true; }
}
const _m = new THREE.Matrix4(), _z = new THREE.Matrix4(), _e = new THREE.Euler();
