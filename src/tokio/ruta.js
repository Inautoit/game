import { clamp, lerp, sstep } from '../util.js';

// Autopista de Tokio: un anillo cerrado de dos calzadas con tres carriles cada una, separadas por muro. Se circula por la izquierda.
// Convenio, como en la montaña: lat > 0 es la izquierda de la marcha creciente. dir 1 va por lat > 0 y dir -1 por lat < 0.
export const MED = .55, IN = 1.6, LW = 3.5, LANES = [IN + LW / 2, IN + LW * 1.5, IN + LW * 2.5], W = 13.4;      // muro central, primera línea, carriles y borde del asfalto
export const TH = 5.9, LGAP = 36, TGAP = 9;                          // alto de los túneles; separación entre farolas y entre luminarias
const CELL = 64, DS = 6;
const P = [[-1500, 1800], [-700, 1960], [200, 1960], [1100, 1900], [1760, 1560], [2060, 980], [2060, 380], [1900, -260], [1660, -860], [1330, -1420], [760, -1760], [160, -1660], [-120, -1230], [80, -800], [420, -470], [380, -60], [-20, 130], [-400, -60], [-560, -480], [-880, -780], [-1320, -760], [-1640, -1080], [-2010, -960], [-2160, -420], [-2110, 300], [-2060, 960], [-1920, 1480]];
export const SEA = { e: [900, -900, 470], s: 2210 };                 // bahía: x mayor que, entre dos z; y mar abierto al sur
const EST = { long: 2150 };

export class CityRoads {
  constructor() {
    const e = this._loop(); this.edges = [e]; this.nodes = []; this.towns = []; this.radars = []; this.views = []; this.loop = true; this.lane = -LANES[1]; this.hit = {};
    this.tunnels = [['Túnel del Puerto', this.mark.tun, EST.long, 1], ['Túnel de Chiyoda', this.mark.t2, 420, 0], ['Túnel de Aoyama', this.mark.t3, 260, 1]].map(([name, a, L, hue], i) => ({ e, a, b: a + L, L, name, hue, under: !i })); e.tun.push(...this.tunnels);
    this.bays = [{ s: this.mark.pa1, g: 1, name: 'Minato PA', D: 46, l: 88 }, { s: this.mark.pa2, g: -1, name: 'Shibaura PA', D: 38, l: 62 }];
    this.grid = new Map(); for (let i = 0; i < e.n - 1; i++) { const k = this._key(Math.floor(e.x[i] / CELL), Math.floor(e.z[i] / CELL)); let l = this.grid.get(k); if (!l) this.grid.set(k, l = []); l.push(i); }
  }
  _key(a, b) { return (a + 500) * 1000 + b + 500; }
  _loop() {
    const N = P.length, raw = [], at = (i, c) => P[(i + N) % N][c];
    for (let i = 0; i < N; i++) for (let k = 0; k < 60; k++) { const t = k / 60, q = [0, 1].map((c) => { const a = at(i - 1, c), b = at(i, c), d = at(i + 1, c), f = at(i + 2, c); return (a * (-t + 2 * t * t - t ** 3) + b * (2 - 5 * t * t + 3 * t ** 3) + d * (t + 4 * t * t - 3 * t ** 3) + f * (t ** 3 - t * t)) / 2; }); raw.push(q); }
    for (let r = 0; r < 40; r++) { const c = raw.map((q) => q.slice()), m = raw.length; for (let i = 0; i < m; i++) for (const k of [0, 1]) raw[i][k] = (c[(i + m - 1) % m][k] + 2 * c[i][k] + c[(i + 1) % m][k]) / 4; }
    const S = [0]; for (let i = 1; i <= raw.length; i++) { const a = raw[i - 1], b = raw[i % raw.length]; S.push(S[i - 1] + Math.hypot(b[0] - a[0], b[1] - a[1])); }
    const len = S[S.length - 1], n = Math.round(len / DS) + 1, F = () => new Float32Array(n), e = { id: 0, a: 0, b: 0, name: 'Shuto', n, len, x: F(), y: F(), z: F(), s: F(), tx: F(), tz: F(), k: F(), bank: F(), fade: F().fill(1), tun: [], rail: [new Uint8Array(n), new Uint8Array(n)] };
    for (let i = 0, j = 0; i < n; i++) { const s = i === n - 1 ? 0 : len * i / (n - 1); if (i === n - 1) j = 0; while (S[j + 1] < s) j++; const t = (s - S[j]) / (S[j + 1] - S[j]), a = raw[j], b = raw[(j + 1) % raw.length]; e.x[i] = lerp(a[0], b[0], t); e.z[i] = lerp(a[1], b[1], t); e.s[i] = len * i / (n - 1); }
    const m = n - 1, w = (i) => ((i % m) + m) % m;
    for (let i = 0; i < n; i++) { const u = w(i - 1), v = w(i + 1), dx = e.x[v] - e.x[u], dz = e.z[v] - e.z[u], l = Math.hypot(dx, dz); e.tx[i] = dx / l; e.tz[i] = dz / l; }
    const kr = F(); for (let i = 0; i < m; i++) { const u = w(i - 3), v = w(i + 3); kr[i] = (e.tz[u] * e.tx[v] - e.tx[u] * e.tz[v]) / (6 * DS); } for (let i = 0; i < n; i++) { let q = 0; for (let o = -5; o <= 5; o++) q += kr[w(i + o)]; e.k[i] = q / 11; } for (let i = 0; i < n; i++) e.bank[i] = clamp(e.k[i] * 5, -.03, .03);
    // Sitios fijos, por el punto del trazado más cercano a unas coordenadas
    const near = (x, z) => { let b = 1e12, s = 0; for (let i = 0; i < m; i++) { const d = (e.x[i] - x) ** 2 + (e.z[i] - z) ** 2; if (d < b) { b = d; s = e.s[i]; } } return s; };
    const M = this.mark = { pa1: near(-250, 1960), pa2: near(2060, 700), b0: near(2020, 440), b1: near(1645, -890), tun: near(-1500, -900), t2: near(-60, 130) - 210, t3: near(600, -1750) - 130 };
    const T = M.tun, U = T + EST.long, mid = (M.b0 + M.b1) / 2, Y = [[0, 11], [M.pa1, 11], [M.pa2 + 60, 13], [M.b0, 20], [mid - 260, 41], [mid + 260, 41], [M.b1 + 120, 20], [M.b1 + 420, 13], [M.t3 + 500, 17], [M.t2 - 400, 12], [M.t2 + 700, 15], [T - 420, 13], [T - 60, .6], [U + 60, .6], [U + 420, 12], [len, 11]].sort((a, b) => a[0] - b[0]);
    for (let i = 0; i < n; i++) { const s = e.s[i]; let q = 0; while (q < Y.length - 2 && Y[q + 1][0] < s) q++; e.y[i] = lerp(Y[q][1], Y[q + 1][1], clamp((s - Y[q][0]) / (Y[q + 1][0] - Y[q][0]), 0, 1)); }
    for (let r = 0; r < 3; r++) { const c = e.y.slice(), h = 8; let a = 0; for (let o = -h; o <= h; o++) a += c[w(o)]; for (let i = 0; i < m; i++) { e.y[i] = a / (2 * h + 1); a += c[w(i + h + 1)] - c[w(i - h)]; } e.y[m] = e.y[0]; }
    return e;
  }
  wrap(s) { const L = this.edges[0].len; return ((s % L) + L) % L; }
  tunnel(e, s, m = 0) { for (const t of e.tun) if (s >= t.a - m && s <= t.b + m) return t; return null; }
  town() { return null; } limit() { return 80; } junction() { return null; }
  // Metros de aparcamiento más allá del asfalto. raw: sin contar el muro que lo separa de los carriles
  bay(r) { for (const b of this.bays) if (r.lat * b.g > 0) { const u = Math.abs(r.s - b.s); if (u < b.l + 62) return b.D * (1 - sstep(b.l, b.l + 62, u)); } return 0; }
  lot(s, lat, m = 0) { for (const b of this.bays) if (lat * b.g > 0 && Math.abs(s - b.s) < b.l + 62 + m) return b; return null; }
  zone(s) { const M = this.mark, t = this.tunnel(this.edges[0], s); if (t) return t.name; for (const b of this.bays) if (Math.abs(s - b.s) < 150) return `Bayshore · ${b.name}`; return s > M.b0 && s < M.b1 ? 'Puente de la Bahía' : s < M.b0 || s > this.edges[0].len - 200 ? 'Autopista Bayshore' : s < M.t2 - 900 ? 'Anillo C1 · Ginza' : s < M.t2 + 700 ? 'Anillo C1 · Shibuya' : 'Anillo C1 · Shinjuku'; }
  nearest(x, z, max = 18, out = this.hit) {
    const e = this.edges[0], cx = Math.floor(x / CELL), cz = Math.floor(z / CELL); let best = Math.max(max, 70) ** 2, bi = -1, bt = 0;
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) { const l = this.grid.get(this._key(cx + a, cz + b)); if (l) for (const i of l) { const ax = e.x[i], az = e.z[i], dx = e.x[i + 1] - ax, dz = e.z[i + 1] - az, t = clamp(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz), 0, 1), ex = ax + dx * t - x, ez = az + dz * t - z, d = ex * ex + ez * ez; if (d < best) { best = d; bi = i; bt = t; } } }
    if (bi < 0) return null; const i = bi, t = bt, tx = lerp(e.tx[i], e.tx[i + 1], t), tz = lerp(e.tz[i], e.tz[i + 1], t);
    out.e = e; out.i = i; out.t = t; out.dist = Math.sqrt(best); out.tx = tx; out.tz = tz; out.lat = Math.sign((x - e.x[i]) * tz - (z - e.z[i]) * tx || 1) * out.dist; out.s = lerp(e.s[i], e.s[i + 1], t); out.y = lerp(e.y[i], e.y[i + 1], t) - lerp(e.bank[i], e.bank[i + 1], t) * clamp(out.lat, -W, W); out.tun = this.tunnel(e, out.s); return out;
  }
  at(e, s, o) { s = this.wrap(s); const q = s / e.len * (e.n - 1), i = Math.min(e.n - 2, Math.floor(q)), t = q - i; for (const k of ['x', 'y', 'z', 'tx', 'tz', 'k', 'bank']) o[k] = lerp(e[k][i], e[k][i + 1], t); o.i = i; return o; }
}
// Mar o tierra
export const sea = (x, z) => z > SEA.s || (x > SEA.e[0] && z > SEA.e[1] && z < SEA.e[2]);
