import { clamp, lerp, sstep } from '../util.js';

// Red de autopistas de Tokio: tres anillos de dos calzadas con tres carriles que se cruzan a distinta altura, ramales que los unen
// girando siempre a la izquierda y rampas que bajan a las calles. Se circula por la izquierda.
// Convenio, como en la montaña: lat > 0 es la izquierda de la marcha creciente. dir 1 va por lat > 0 y dir -1 por lat < 0. Los ramales son de sentido único.
export const MED = .55, IN = 1.6, LW = 3.5, LANES = [IN + LW / 2, IN + LW * 1.5, IN + LW * 2.5], W = 13.4, RW = 3.7;      // muro central, primera línea, carriles y medio ancho de autopista y de ramal
export const TH = 5.9, LGAP = 36, TGAP = 9, BL = 64, HX = 2560, SW = 4.7, SK = 6.3;      // túneles, farolas y luminarias; manzanas, medio mundo, media calle y acera
const DS = 6, CELL = 32, OV = 126;                                   // OV: metros en que el ramal va pegado a la autopista
const P1 = [[-1500, 1800], [-700, 1960], [200, 1960], [1100, 1900], [1760, 1560], [2060, 980], [2060, 380], [1900, -260], [1660, -860], [1330, -1420], [760, -1760], [160, -1660], [-120, -1230], [80, -800], [420, -470], [380, -60], [-20, 130], [-400, -60], [-560, -480], [-880, -780], [-1320, -760], [-1640, -1080], [-2010, -960], [-2160, -420], [-2110, 300], [-2060, 960], [-1920, 1480]];
const P2 = [[-1100, -770], [-1170, -330], [-1310, 180], [-1270, 760], [-930, 1220], [-330, 1420], [330, 1410], [820, 1240], [960, 900], [760, 590], [330, 400], [60, 130], [-60, -260], [-210, -640], [-450, -1020], [-780, -1260], [-1050, -1120]];
const P3 = [[-1560, 1610], [-1730, 1220], [-1740, 720], [-1590, 330], [-1290, 190], [-840, 250], [-330, 500], [160, 660], [380, 980], [370, 1390], [150, 1690], [-420, 1720], [-1080, 1700]];
export const SEA = { e: [900, -900, 470], s: 2210 };                 // bahía: x mayor que, entre dos z; y mar abierto al sur
export const sea = (x, z) => z > SEA.s || (x > SEA.e[0] && z > SEA.e[1] && z < SEA.e[2]);
// Rampas a la calle, elegidas con tools/tokio/rampas.mjs: autopista, punto, sentido, entrada (1) o salida (0), calle por x o por z, su línea, dónde acaba y hacia dónde
export const SPURS = [[2, 3232, -1, 0, 'z', 640, -404, -1], [2, 2240, -1, 1, 'z', 576, -300, 1], [1, 2080, 1, 0, 'z', 1280, -492, 1], [1, 2976, 1, 1, 'z', 1344, -660, -1], [1, 6784, -1, 0, 'x', -128, -556, 1], [1, 6720, 1, 1, 'x', -256, -428, 1], [1, 4704, -1, 0, 'x', 1152, 980, 1], [1, 4800, 1, 1, 'z', 896, 1044, 1],
  [0, 6560, 1, 0, 'z', -1600, 876, -1], [0, 9536, 1, 1, 'x', 448, -852, -1], [1, 2144, -1, 0, 'z', 1024, -1364, -1], [2, 128, -1, 1, 'x', -1664, 1004, -1], [0, 2304, -1, 0, 'z', 1984, 300, -1], [0, 1152, -1, 1, 'z', 1984, 148, 1]];
const EXITS = ['Ginza', 'Ginza', 'Shinagawa', 'Shinagawa', 'Shibuya', 'Shibuya', 'Odaiba', 'Odaiba', 'Ueno', 'Ueno', 'Meguro', 'Meguro', 'Harumi', 'Harumi'];
// Manzanas con aparcamiento al aire libre (esquina, y calle de la entrada) y la del parking de pisos, que ocupa dos
export const LOTS = [['Parking Shinagawa', -448, 1216, 's'], ['Parking Shibuya', -192, -384, 'e'], ['Parking Odaiba', 1152, 1024, 'w'], ['Parking Ueno', 704, -1664, 's'], ['Parking Meguro', -1536, 960, 's'], ['Parking Harumi', 192, 1984, 'n']];
export const GARAGE = { name: 'Gran Parking Ginza', x: -448, z: 736, hu: 56.5, hw: 25.5, H: 4, n: 5, ramp: 18, rw: 4 };      // centro, medio largo y ancho, alto por planta, plantas y rampa

const F = (n) => new Float32Array(n);
function strip(id, name, kind, x, z, loop) {      // x, z: puntos ya repartidos cada DS metros
  const n = x.length, e = { id, name, kind, w: kind === 'ramp' ? RW : W, loop, n, x: Float32Array.from(x), z: Float32Array.from(z), y: F(n), s: F(n), tx: F(n), tz: F(n), k: F(n), bank: F(n), tun: [], outs: [] }, m = n - 1, w = loop ? (i) => ((i % m) + m) % m : (i) => clamp(i, 0, m);
  let S = 0; for (let i = 1; i < n; i++) e.s[i] = S += Math.hypot(e.x[i] - e.x[i - 1], e.z[i] - e.z[i - 1]); e.len = S; for (let i = 0; i < n; i++) e.s[i] = S * i / m;
  for (let i = 0; i < n; i++) { const u = w(i - 1), v = w(i + 1), dx = e.x[v] - e.x[u], dz = e.z[v] - e.z[u], l = Math.hypot(dx, dz); e.tx[i] = dx / l; e.tz[i] = dz / l; }
  const kr = F(n); for (let i = 0; i < n; i++) { const u = w(i - 3), v = w(i + 3); kr[i] = (e.tz[u] * e.tx[v] - e.tx[u] * e.tz[v]) / (6 * DS); } for (let i = 0; i < n; i++) { let q = 0; for (let o = -5; o <= 5; o++) q += kr[w(i + o)]; e.k[i] = q / 11; if (kind === 'auto') e.bank[i] = clamp(e.k[i] * 5, -.03, .03); } return e;
}
function even(raw, closed) {      // reparte los puntos a distancias iguales
  const S = [0], R = closed ? [...raw, raw[0]] : raw; for (let i = 1; i < R.length; i++) S.push(S[i - 1] + Math.hypot(R[i][0] - R[i - 1][0], R[i][1] - R[i - 1][1])); const len = S.at(-1), n = Math.round(len / DS) + 1, x = [], z = [];
  for (let i = 0, j = 0; i < n; i++) { const s = len * i / (n - 1); while (j < S.length - 2 && S[j + 1] < s) j++; const t = (s - S[j]) / (S[j + 1] - S[j]); x.push(lerp(R[j][0], R[j + 1][0], t)); z.push(lerp(R[j][1], R[j + 1][1], t)); } return [x, z];
}
function loop(P) {
  const N = P.length, raw = [], at = (i, c) => P[(i + N) % N][c]; for (let i = 0; i < N; i++) for (let k = 0; k < 60; k++) { const t = k / 60; raw.push([0, 1].map((c) => { const a = at(i - 1, c), b = at(i, c), d = at(i + 1, c), f = at(i + 2, c); return (a * (-t + 2 * t * t - t ** 3) + b * (2 - 5 * t * t + 3 * t ** 3) + d * (t + 4 * t * t - 3 * t ** 3) + f * (t ** 3 - t * t)) / 2; })); }
  for (let r = 0; r < 40; r++) { const c = raw.map((q) => q.slice()), m = raw.length; for (let i = 0; i < m; i++) for (const k of [0, 1]) raw[i][k] = (c[(i + m - 1) % m][k] + 2 * c[i][k] + c[(i + 1) % m][k]) / 4; } return even(raw, true);
}
function heights(e, Y) {      // Y: [s, alto]; se unen con rectas y se redondean
  Y = Y.map(([s, y]) => [((s % e.len) + e.len) % e.len, y]).sort((a, b) => a[0] - b[0]); Y = [[Y.at(-1)[0] - e.len, Y.at(-1)[1]], ...Y, [Y[0][0] + e.len, Y[0][1]]]; const m = e.n - 1;
  for (let i = 0; i < e.n; i++) { const s = e.s[i]; let q = 0; while (q < Y.length - 2 && Y[q + 1][0] < s) q++; e.y[i] = lerp(Y[q][1], Y[q + 1][1], clamp((s - Y[q][0]) / (Y[q + 1][0] - Y[q][0] || 1), 0, 1)); }
  for (let r = 0; r < 3; r++) { const c = e.y.slice(), h = 7, w = (i) => ((i % m) + m) % m; let a = 0; for (let o = -h; o <= h; o++) a += c[w(o)]; for (let i = 0; i < m; i++) { e.y[i] = a / (2 * h + 1); a += c[w(i + h + 1)] - c[w(i - h)]; } e.y[m] = e.y[0]; }
}

export class CityRoads {
  constructor(spurs = SPURS) {
    const E = this.edges = [['Anillo C1', P1], ['Ruta 3 Shibuya', P2], ['Ruta 1 Haneda', P3]].map(([name, P], i) => { const [x, z] = loop(P); x[x.length - 1] = x[0]; z[z.length - 1] = z[0]; return strip(i, name, 'auto', x, z, true); }), [a, b, c] = E;
    this.nodes = []; this.towns = []; this.radars = []; this.views = []; this.lane = -LANES[1]; this.y = undefined; this.hit = {}; this.pool = Array.from({ length: 12 }, () => ({}));
    const near = (e, x, z) => { let q = 1e12, s = 0; for (let i = 0; i < e.n - 1; i++) { const d = (e.x[i] - x) ** 2 + (e.z[i] - z) ** 2; if (d < q) { q = d; s = e.s[i]; } } return s; };
    const M = this.mark = { b0: near(a, 2020, 440), b1: near(a, 1645, -890), tun: near(a, -1560, -980), t2: near(a, -520, -330) - 190, t3: near(a, 600, -1750) - 130 }, T = M.tun, U = T + 2150, mid = (M.b0 + M.b1) / 2;
    heights(a, [[0, 11], [M.b0 - 1300, 11], [M.b0, 20], [mid - 260, 41], [mid + 260, 41], [M.b1 + 120, 20], [M.b1 + 420, 13], [M.t3 + 500, 16], [M.t2 - 700, 12], [M.t2 + 600, 13], [T - 330, 13], [T - 40, .6], [U + 60, .6], [U + 420, 12], [a.len - 1, 11]]);
    // cruces: el segundo anillo pasa por encima del primero y el tercero por encima del segundo
    this.cross = [...this._meet(b, a), ...this._meet(c, b)]; const up = (e) => { const L = this.cross.filter((q) => q.A === e), Y = []; for (const q of L) { const y = this._y(q.B, q.sB) + 9.1; Y.push([q.sA - 95, y], [q.sA + 95, y], [q.sA - 400, 12.5], [q.sA + 400, 12.5]); } heights(e, Y); }; up(b); up(c);
    this.tunnels = [['Túnel del Puerto', M.tun, 2150, 1], ['Túnel de Chiyoda', M.t2, 380, 0], ['Túnel de Aoyama', M.t3, 260, 1]].map(([name, s, L, hue], i) => ({ e: a, a: s, b: s + L, L, name, hue, under: !i })); a.tun.push(...this.tunnels);
    for (const q of this.cross) for (const [A, sA, B, sB] of [[q.A, q.sA, q.B, q.sB], [q.B, q.sB, q.A, q.sA]]) for (const d of [1, -1]) this._link(A, sA, d, B, sB);
    this.spurs = spurs.map((q, i) => { const r = this.spur(q); r.name = `${q[3] ? 'Entrada' : 'Salida'} ${EXITS[i] || ''}`; r.town = EXITS[i]; return r; }); for (const r of this.spurs) { E.push(r); r.id = E.length - 1; }
    this.grid = new Map(); E.forEach((e, id) => { for (let i = 0; i < e.n - 1; i++) { const m = e.w + 9, x0 = Math.floor((Math.min(e.x[i], e.x[i + 1]) - m) / CELL), x1 = Math.floor((Math.max(e.x[i], e.x[i + 1]) + m) / CELL), z0 = Math.floor((Math.min(e.z[i], e.z[i + 1]) - m) / CELL), z1 = Math.floor((Math.max(e.z[i], e.z[i + 1]) + m) / CELL); for (let gx = x0; gx <= x1; gx++) for (let gz = z0; gz <= z1; gz++) { const k = this._key(gx, gz); let l = this.grid.get(k); if (!l) this.grid.set(k, l = []); l.push(id * 8192 + i); } } });
    this._mouths(); this._paths();
  }
  _key(a, b) { return (a + 500) * 1000 + b + 500; }
  _y(e, s) { return this.at(e, s, this.o1 ||= {}).y; }
  _meet(A, B) { const out = []; for (let i = 0; i < A.n - 1; i++) for (let j = 0; j < B.n - 1; j++) { if (Math.abs(A.x[i] - B.x[j]) > 9 || Math.abs(A.z[i] - B.z[j]) > 9) continue; const ax = A.x[i + 1] - A.x[i], az = A.z[i + 1] - A.z[i], bx = B.x[j + 1] - B.x[j], bz = B.z[j + 1] - B.z[j], D = ax * bz - az * bx; if (Math.abs(D) < 1e-6) continue; const cx = B.x[j] - A.x[i], cz = B.z[j] - A.z[i], t = (cx * bz - cz * bx) / D, u = (cx * az - cz * ax) / D; if (t >= 0 && t < 1 && u >= 0 && u < 1) out.push({ A, B, sA: lerp(A.s[i], A.s[i + 1], t), sB: lerp(B.s[j], B.s[j + 1], u), x: A.x[i] + ax * t, z: A.z[i] + az * t }); } return out; }
  // Tramo pegado a la autopista: desde s, moviéndose en mv por el lado g. Devuelve [x, z, y, lat]
  _along(e, s, mv, g) { const L = [], o = {}; for (let u = 0; u <= OV; u += 6) { this.at(e, s + mv * u, o); const l = g * lerp(LANES[2], W + RW + 1.1, sstep(0, OV, u)); L.push([o.x + o.tz * l, o.z - o.tx * l, o.y - o.bank * g * W, Math.abs(l)]); } return L; }
  _curve(p, q, tp, tq, k = 1) { const d = Math.hypot(q[0] - p[0], q[1] - p[1]) * k, L = [], n = Math.max(8, Math.round(d / 3)); for (let i = 1; i < n; i++) { const t = i / n, a = 2 * t ** 3 - 3 * t * t + 1, b = t ** 3 - 2 * t * t + t, c = -2 * t ** 3 + 3 * t * t, f = t ** 3 - t * t; L.push([a * p[0] + b * d * tp[0] + c * q[0] + f * d * tq[0], a * p[1] + b * d * tp[1] + c * q[1] + f * d * tq[1]]); } return L; }
  _ramp(name, X, Y) {      // X: puntos [x, z]; Y: [distancia, alto] en los extremos pegados; entre medias, suave
    const [x, z] = even(X, false), e = strip(this.edges.length, name, 'ramp', x, z, false); for (let i = 0; i < e.n; i++) e.y[i] = Y(e.s[i], e.len); return e;
  }
  _link(A, sA, d, B, sB) {
    const o = this.at(A, sA, {}), p = this.at(B, sB, {}), db = Math.sign((p.tx * o.tz - p.tz * o.tx) * d), D = 350, a = this._along(A, sA - d * D, d, d), b = this._along(B, sB + db * D, -db, db).reverse(), dir = (u, v) => { const l = Math.hypot(v[0] - u[0], v[1] - u[1]); return [(v[0] - u[0]) / l, (v[1] - u[1]) / l]; }, tp = dir(a.at(-2), a.at(-1)), tq = dir(b[0], b[1]), X = [...a, ...this._curve(a.at(-1), b[0], tp, tq, 1.12), ...b];
    const ya = a.map((q) => q[2]), yb = b.map((q) => q[2]), sa = (ya.at(-1) - ya.at(-3)) / 12, sb = (yb[2] - yb[0]) / 12, pick = (l, u) => { const q = clamp(u / 6, 0, l.length - 1), i = Math.min(l.length - 2, Math.floor(q)); return lerp(l[i], l[i + 1], q - i); };
    const r = this._ramp(`${B.name}`, X, (s, L) => { const u = L - s; if (s <= OV) return pick(ya, s); if (u <= OV) return pick(yb, OV - u); const T = L - 2 * OV, t = (s - OV) / T; return (2 * t ** 3 - 3 * t * t + 1) * ya.at(-1) + (t ** 3 - 2 * t * t + t) * T * sa + (-2 * t ** 3 + 3 * t * t) * yb[0] + (t ** 3 - t * t) * T * sb; });
    r.from = { e: A, dir: d, s: this.wrap(A, sA - d * D), lat: a.map((q) => q[3]) }; r.to = { e: B, dir: db, s: this.wrap(B, sB + db * D), lat: b.map((q) => q[3]) }; this.edges.push(r); return r;
  }
  // Rampa a la calle. q: [autopista, s, sentido, entrada, eje ('x' o 'z'), línea, final, hacia]
  spur([id, s, d, inn, ax, line, end, hd]) {
    const e = this.edges[id], mv = inn ? -d : d, a = this._along(e, s, mv, d), t = ax === 'x' ? [0, hd] : [hd, 0], left = [t[1], -t[0]], k = (inn ? -1 : 1) * 2.35, c = ax === 'x' ? [line + left[0] * k, end] : [end, line + left[1] * k], f = [c[0] - t[0] * 34, c[1] - t[1] * 34], l = Math.hypot(a.at(-1)[0] - a.at(-2)[0], a.at(-1)[1] - a.at(-2)[1]), tp = [(a.at(-1)[0] - a.at(-2)[0]) / l, (a.at(-1)[1] - a.at(-2)[1]) / l], X = [...a, ...this._curve(a.at(-1), f, tp, t, 1.05), f, c], ya = a.map((q) => q[2]), sa = (ya.at(-1) - ya.at(-3)) / 12;
    const prof = (u, L) => { if (u <= OV) { const q = clamp(u / 6, 0, ya.length - 1), i = Math.min(ya.length - 2, Math.floor(q)); return lerp(ya[i], ya[i + 1], q - i); } const T = L - 30 - OV, t = clamp((u - OV) / T, 0, 1), y0 = ya.at(-1), q = .16, h = t < q ? t * t / (2 * q) : t > 1 - q ? 1 - q - (1 - t) ** 2 / (2 * q) : t - q / 2; return lerp(y0 + sa * T * t * (1 - t) ** 4, .02, clamp(h / (1 - q), 0, 1)); };
    const r = this._ramp(inn ? `Entrada ${e.name}` : 'Salida', inn ? X.reverse() : X, (u, L) => prof(inn ? L - u : u, L)); r.spur = true; r.inn = inn; r.street = { x: c[0], z: c[1], hx: t[0] * (inn ? -1 : 1), hz: t[1] * (inn ? -1 : 1) }; const lat = a.map((q) => q[3]); if (inn) r.to = { e, dir: d, s: this.wrap(e, s), lat: lat.reverse() }; else r.from = { e, dir: d, s: this.wrap(e, s), lat }; return r;
  }
  // Tramos en los que un ramal se come la línea de fuera de la autopista
  _mouths() { for (const r of this.edges) for (const [q, mv] of [[r.from, 1], [r.to, -1]]) if (q) (q.e.mouth ||= []).push({ s: q.s + mv * q.dir * (OV * .5 - 6), g: q.dir, h: OV * .5 - 6, r, inn: mv < 0 }); }
  mouth(e, s, g, m = 0) { if (e.mouth) for (const q of e.mouth) if (q.g * g > 0 && Math.abs(this.diff(e, s, q.s)) < q.h + m) return q; return null; }
  diff(e, a, b) { let d = a - b; if (e.loop) { d %= e.len; if (d > e.len / 2) d -= e.len; else if (d < -e.len / 2) d += e.len; } return d; }
  // Recorridos de los coches: cada calzada y cada ramal en su sentido de marcha
  _paths() {
    this.paths = []; for (const e of this.edges) { if (e.kind === 'ramp') { e.path = { e, dir: 1, len: e.len, loop: false, lanes: [0], ramp: true, spur: e.spur }; this.paths.push(e.path); } else e.dirs = { 1: this._pt(e, 1), '-1': this._pt(e, -1) }; }
    for (const r of this.edges) if (r.kind === 'ramp') { const q = (o) => o.dir > 0 ? o.s : o.e.len - o.s; if (r.from) { const p = r.from.e.dirs[r.from.dir]; r.path.from = { p, q: q(r.from), lat: r.from.lat }; p.outs.push({ q: q(r.from), to: r.path }); } if (r.to) { const p = r.to.e.dirs[r.to.dir]; r.path.join = { p, q: q(r.to), lat: r.to.lat }; } } for (const p of this.paths) p.outs?.sort((a, b) => a.q - b.q);
  }
  _pt(e, dir) { const p = { e, dir, len: e.len, loop: true, lanes: LANES, outs: [] }; this.paths.push(p); return p; }
  static OV = OV;
  wrap(e, s) { return e.loop ? ((s % e.len) + e.len) % e.len : clamp(s, 0, e.len); }
  tunnel(e, s, m = 0) { for (const t of e.tun) if (s >= t.a - m && s <= t.b + m) return t; return null; }
  town() { return null; } limit() { return 80; } junction() { return null; } bay() { return 0; }
  zone(n) { const e = n.e, s = n.s, M = this.mark, t = this.tunnel(e, s); if (t) return t.name; if (e.kind === 'ramp') return e.spur ? e.name : `Enlace ${e.name}`; if (e.id) return e.name; return s > M.b0 && s < M.b1 ? 'Puente de la Bahía' : s < M.b0 || s > M.tun + 2150 ? 'Autopista Bayshore' : s < M.t2 - 900 ? 'Anillo C1 · Ginza' : s < M.t2 + 500 ? 'Anillo C1 · Chiyoda' : 'Anillo C1 · Shinjuku'; }
  // Todas las calzadas que pasan por un punto o cerca: { e, i, t, lat, s, y, ex (metros fuera del asfalto) }
  query(x, z) {
    const l = this.grid.get(this._key(Math.floor(x / CELL), Math.floor(z / CELL))), P = this.pool; let n = 0; if (l) for (let c = 0; c < l.length;) { const id = l[c] >> 13, e = this.edges[id]; let best = 1e12, bi = 0, bt = 0; for (; c < l.length && l[c] >> 13 === id; c++) { const i = l[c] & 8191, ax = e.x[i], az = e.z[i], dx = e.x[i + 1] - ax, dz = e.z[i + 1] - az, t = clamp(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz), 0, 1), ex = ax + dx * t - x, ez = az + dz * t - z, d = ex * ex + ez * ez; if (d < best) { best = d; bi = i; bt = t; } }
      if (n >= P.length) P.push({}); const h = P[n], tx = lerp(e.tx[bi], e.tx[bi + 1], bt), tz = lerp(e.tz[bi], e.tz[bi + 1], bt); h.dist = Math.sqrt(best); if (h.dist > e.w + 9) continue; if (!e.loop && (bi === 0 && bt === 0 || bi === e.n - 2 && bt === 1)) { const al = (x - e.x[bi + bt]) * tx + (z - e.z[bi + bt]) * tz; if (Math.abs(al) > .3) continue; }
      h.e = e; h.i = bi; h.t = bt; h.tx = tx; h.tz = tz; h.lat = Math.sign((x - e.x[bi]) * tz - (z - e.z[bi]) * tx || 1) * h.dist; h.s = lerp(e.s[bi], e.s[bi + 1], bt); h.y = lerp(e.y[bi], e.y[bi + 1], bt) - lerp(e.bank[bi], e.bank[bi + 1], bt) * clamp(h.lat, -W, W); h.ex = h.dist - e.w; n++; } this.count = n; return P;
  }
  // La calzada en la que se está, a la altura y (o a la última conocida del jugador)
  nearest(x, z, max = 18, out = this.hit, y = this.y) { const P = this.query(x, z); let b = null, bs = 1e9; for (let i = 0; i < this.count; i++) { const h = P[i], dy = y === undefined ? 0 : Math.abs(h.y - y); if (dy > 7) continue; const sc = (h.ex < 0 ? 0 : 1 + h.ex) + Math.max(0, dy - 1.3) * 3 + (h.e.kind === 'ramp' ? .2 : 0) + (h.ex < 0 ? h.dist / h.e.w * .1 : 0); if (sc < bs) { bs = sc; b = h; } } if (!b || b.ex > (y < 3 && b.y < 3 ? .9 : 3)) return null; Object.assign(out, b); out.tun = this.tunnel(out.e, out.s); return out; }
  // Lo que estorba a pie de calle: muros de rampa, túnel y calzadas demasiado bajas para pasar por debajo
  low(x, z, m = 0, top = 5.4) { const P = this.query(x, z); let b = null; for (let i = 0; i < this.count; i++) { const h = P[i]; if (h.ex < .45 + m && h.y < top && !(h.e.spur && h.y < .9)) { if (!b || h.ex < b.ex) b = h; } } return b; }
  // ¿Se puede circular por esta calle entre dos cruces? ax: 'x' si la línea es x = line; k: manzana
  street(ax, line, k) { const key = `${ax}${line}/${k}`, M2 = this.st ||= new Map(); let v = M2.get(key); if (v !== undefined) return v; v = Math.abs(line) < 2400 && Math.abs(k * BL) < 2400; if (v && ax === 'x' && line === GARAGE.x && k * BL === GARAGE.z - 32) v = false; for (let u = 0; v && u <= BL; u += 4) for (const l of [-4, 0, 4]) { const x = ax === 'x' ? line + l : k * BL + u, z = ax === 'x' ? k * BL + u : line + l; if (sea(x + 14 * (x > 0 ? 1 : 0), z + 14) || sea(x, z - 14) || sea(x, z) || this.low(x, z, .5) || this.query(x, z).slice(0, this.count).some((h) => h.e.spur && h.y < 5 && h.ex < 0)) { v = false; break; } } M2.set(key, v); return v; }
  at(e, s, o) { s = this.wrap(e, s); const q = s / e.len * (e.n - 1), i = Math.min(e.n - 2, Math.floor(q)), t = q - i; o.x = lerp(e.x[i], e.x[i + 1], t); o.y = lerp(e.y[i], e.y[i + 1], t); o.z = lerp(e.z[i], e.z[i + 1], t); o.tx = lerp(e.tx[i], e.tx[i + 1], t); o.tz = lerp(e.tz[i], e.tz[i + 1], t); o.k = lerp(e.k[i], e.k[i + 1], t); o.bank = lerp(e.bank[i], e.bank[i + 1], t); o.i = i; return o; }
}
