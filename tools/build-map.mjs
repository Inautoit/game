// Genera el mapa (sin dependencias): node tools/build-map.mjs
//  assets/map/height.png  relieve 1024x1024, 5 m por celda, altura en R*256+G (0..1200 m)
//  assets/map/far.png     relieve lejano 256x256, 100 m por celda
//  assets/map/roads.json  red de carreteras (nudos y tramos cada 4 m)
import fs from 'fs';
import zlib from 'zlib';

const N = 1024, CELL = 5, HALF = N * CELL / 2, HMAX = 1200, LAKE = 40;
const OUT = new URL('../assets/map/', import.meta.url).pathname;

// ---------- ruido ----------
let seed = 20261;
const rnd = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
const perm = new Uint8Array(512);
{ const p = [...Array(256).keys()]; for (let i = 255; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [p[i], p[j]] = [p[j], p[i]]; } for (let i = 0; i < 512; i++) perm[i] = p[i & 255]; }
const G = [...Array(16)].map((_, i) => [Math.cos(i * Math.PI / 8), Math.sin(i * Math.PI / 8)]);
function noise(x, y) {
  const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi;
  const g = (ix, iy, dx, dy) => { const v = G[perm[(ix & 255) + perm[iy & 255]] & 15]; return v[0] * dx + v[1] * dy; };
  const u = fx * fx * fx * (fx * (fx * 6 - 15) + 10), v = fy * fy * fy * (fy * (fy * 6 - 15) + 10);
  const a = g(xi, yi, fx, fy), b = g(xi + 1, yi, fx - 1, fy), c = g(xi, yi + 1, fx, fy - 1), d = g(xi + 1, yi + 1, fx - 1, fy - 1);
  return 1.5 * (a + (b - a) * u + (c - a + (a - b - c + d) * u) * v);
}
const fbm = (x, y, o) => { let s = 0, a = .5; for (let i = 0; i < o; i++) { s += a * noise(x, y); x = x * 2.03 + 17.1; y = y * 2.03 - 9.7; a *= .5; } return s; };
const ridged = (x, y, o) => { let s = 0, a = .5, w = 1; for (let i = 0; i < o; i++) { let n = 1 - Math.abs(noise(x, y)); n = n * n * w; s += a * n; w = Math.min(1, n * 1.6); x = x * 2.07 + 31.7; y = y * 2.07 + 11.3; a *= .5; } return s; };
const sstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

const valleyZ = x => 620 + 260 * Math.sin(x / 900) + 120 * Math.sin(x / 390 + 1);
function baseHeight(x, z) {
  const wx = x + 180 * fbm(x / 900, z / 900, 3), wz = z + 180 * fbm(x / 900 + 50, z / 900 + 50, 3);
  const d = Math.abs(wz - valleyZ(wx)) * .8;
  const m = sstep(90, 1250, d);                            // 0 en el valle, 1 en la sierra
  const mtn = ridged(wx / 2100 + 3.1, wz / 2100 + 7.7, 7);
  let h = 62 + 44 * (fbm(x / 420, z / 420, 4) + .25) + m * (70 + 600 * Math.pow(mtn, 1.45));
  h += 20 * sstep(150, 500, d);
  const e = Math.hypot(x / 2350, z / 2350);                 // la sierra se cierra en los bordes
  h += 240 * sstep(.8, 1.15, e) * (.5 + mtn);
  const lk = Math.hypot((x - 250) / 520, (z - valleyZ(250) - 10) / 210) + .25 * fbm(x / 160, z / 160, 3);
  h = h * sstep(.55, 1.35, lk) + (LAKE - 16) * (1 - sstep(.55, 1.35, lk));
  return Math.max(5, h);
}
console.time('relieve');
const H = new Float32Array(N * N);
for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) H[j * N + i] = baseHeight(i * CELL - HALF, j * CELL - HALF);
console.timeEnd('relieve');

// ---------- erosión hidráulica por gotas ----------
console.time('erosión');
{
  const R = 3, br = [];
  let ws = 0; for (let y = -R; y <= R; y++) for (let x = -R; x <= R; x++) { const w = Math.max(0, R - Math.hypot(x, y)); if (w) { br.push([x, y, w]); ws += w; } }
  br.forEach(b => b[2] /= ws);
  for (let k = 0; k < 420000; k++) {
    let x = 4 + rnd() * (N - 9), y = 4 + rnd() * (N - 9), dx = 0, dy = 0, v = 1, water = 1, sed = 0;
    for (let s = 0; s < 60; s++) {
      const ix = x | 0, iy = y | 0, fx = x - ix, fy = y - iy, o = iy * N + ix;
      const a = H[o], b = H[o + 1], c = H[o + N], d = H[o + N + 1];
      const gx = (b - a) * (1 - fy) + (d - c) * fy, gy = (c - a) * (1 - fx) + (d - b) * fx;
      const h0 = a * (1 - fx) * (1 - fy) + b * fx * (1 - fy) + c * (1 - fx) * fy + d * fx * fy;
      dx = dx * .08 - gx * .92; dy = dy * .08 - gy * .92;
      const l = Math.hypot(dx, dy); if (l < 1e-5) break; dx /= l; dy /= l;
      const nx = x + dx, ny = y + dy; if (nx < 4 || ny < 4 || nx > N - 5 || ny > N - 5) break;
      const jx = nx | 0, jy = ny | 0, ex = nx - jx, ey = ny - jy, q = jy * N + jx;
      const h1 = H[q] * (1 - ex) * (1 - ey) + H[q + 1] * ex * (1 - ey) + H[q + N] * (1 - ex) * ey + H[q + N + 1] * ex * ey;
      const dh = h1 - h0, cap = Math.max(-dh, .05) * v * water * 1.4;
      if (sed > cap || dh > 0) {
        const dep = dh > 0 ? Math.min(dh, sed) : (sed - cap) * .25; sed -= dep;
        H[o] += dep * (1 - fx) * (1 - fy); H[o + 1] += dep * fx * (1 - fy); H[o + N] += dep * (1 - fx) * fy; H[o + N + 1] += dep * fx * fy;
      } else {
        const er = Math.min((cap - sed) * .3, -dh); sed += er;
        for (const [bx, by, w] of br) H[(iy + by) * N + ix + bx] -= er * w;
      }
      v = Math.sqrt(Math.max(.01, v * v - dh * .4)); v = Math.min(v, 6); water *= .985; x = nx; y = ny;
    }
  }
}
console.timeEnd('erosión');
const hAt = (x, z) => {
  const u = Math.min(N - 1.001, Math.max(0, (x + HALF) / CELL)), v = Math.min(N - 1.001, Math.max(0, (z + HALF) / CELL)), i = u | 0, j = v | 0, fx = u - i, fy = v - j, o = j * N + i;
  return (H[o] * (1 - fx) + H[o + 1] * fx) * (1 - fy) + (H[o + N] * (1 - fx) + H[o + N + 1] * fx) * fy;
};

// ---------- trazado de carreteras: A* con pendiente y curvatura limitadas ----------
const RC = 10, RN = 512, DIRS = 16;
const MOVES = [[1, 0], [2, 1], [1, 1], [1, 2], [0, 1], [-1, 2], [-1, 1], [-2, 1], [-1, 0], [-2, -1], [-1, -1], [-1, -2], [0, -1], [1, -2], [1, -1], [2, -1]];
const rh = new Float32Array(RN * RN);
for (let j = 0; j < RN; j++) for (let i = 0; i < RN; i++) { let s = 0; for (let a = -2; a < 3; a++) for (let b = -2; b < 3; b++) s += hAt(i * RC - HALF + a * 9, j * RC - HALF + b * 9); rh[j * RN + i] = s / 25; }
const block = new Float32Array(RN * RN);                    // penalización por cercanía a otras carreteras
const toC = v => Math.round((v + HALF) / RC), toW = c => c * RC - HALF;

function snap(x, z, r, want = 0) {                      // busca el sitio más llano del entorno
  let best = 1e9, bx = 0, bz = 0;
  for (let j = toC(z - r); j <= toC(z + r); j++) for (let i = toC(x - r); i <= toC(x + r); i++) {
    if (i < 14 || j < 14 || i > RN - 15 || j > RN - 15) continue;
    const h = rh[j * RN + i]; if (h < LAKE + 6) continue;
    let mn = 1e9, mx = -1e9; for (const [a, b] of [[2, 0], [-2, 0], [0, 2], [0, -2], [1, 1], [-1, -1], [1, -1], [-1, 1]]) { const q = rh[(j + b) * RN + i + a]; mn = Math.min(mn, q); mx = Math.max(mx, q); }
    const c = (mx - mn) + (want ? Math.abs(h - want) * .06 : 0);
    if (c < best) { best = c; bx = i; bz = j; }
  }
  return { i: bx, j: bz, used: [] };
}
// Cerca de un nudo cada carretera tiene su propio sector: nadie entra en el de otra.
const sector = (n, i, j, lim) => { const a = Math.atan2(j - n.j, i - n.i), r = Math.hypot(i - n.i, j - n.j); return r === 0 ? n.home : r < 9 && n.used.some(u => Math.abs(Math.atan2(Math.sin(a - Math.atan2(MOVES[u][1], MOVES[u][0])), Math.cos(a - Math.atan2(MOVES[u][1], MOVES[u][0])))) < (r < 6 ? lim : lim * .6)); };
const angDiff = (a, b) => { const d = Math.abs(a - b) % DIRS; return Math.min(d, DIRS - d); };

function route(A, B, maxGrade) {
  A.home = true; B.home = false;
  const S = RN * RN * DIRS, g = new Float32Array(S).fill(1e9), from = new Int32Array(S).fill(-1), done = new Uint8Array(S);
  const hq = [], hf = [];
  const push = (n, f) => { let i = hq.length; hq.push(n); hf.push(f); while (i) { const p = (i - 1) >> 1; if (hf[p] <= f) break; hq[i] = hq[p]; hf[i] = hf[p]; i = p; } hq[i] = n; hf[i] = f; };
  const pop = () => { const r = hq[0], n = hq.pop(), f = hf.pop(), L = hq.length; if (L) { let i = 0; for (;;) { let c = 2 * i + 1; if (c >= L) break; if (c + 1 < L && hf[c + 1] < hf[c]) c++; if (hf[c] >= f) break; hq[i] = hq[c]; hf[i] = hf[c]; i = c; } hq[i] = n; hf[i] = f; } return r; };
  const hB = rh[B.j * RN + B.i];
  const heur = (i, j) => { const d = Math.hypot(i - B.i, j - B.j) * RC; return Math.max(d, Math.abs(rh[j * RN + i] - hB) / maxGrade); };
  for (let d = 0; d < DIRS; d++) { if (A.used.some(u => angDiff(u, d) < 3)) continue; const n = (A.j * RN + A.i) * DIRS + d; g[n] = 0; push(n, heur(A.i, A.j)); }
  let end = -1;
  while (hq.length) {
    const n = pop(); if (done[n]) continue; done[n] = 1;
    const d = n % DIRS, c = (n - d) / DIRS, i = c % RN, j = (c - i) / RN;
    if (i === B.i && j === B.j) { end = n; break; }
    for (let t = -2; t <= 2; t++) {
      if (g[n] === 0 && t) continue; if (t && (Math.hypot(i - A.i, j - A.j) < 3 || Math.hypot(i - B.i, j - B.j) < 3)) continue;
      const nd = (d + t + DIRS) % DIRS, [a, b] = MOVES[nd], ni = i + a, nj = j + b;
      if (ni < 12 || nj < 12 || ni > RN - 13 || nj > RN - 13) continue;
      const m = nj * RN + ni, nn = m * DIRS + nd; if (done[nn]) continue;
      if (ni === B.i && nj === B.j && B.used.some(u => angDiff(u, (nd + 8) % DIRS) < 3)) continue;
      if (rh[m] < LAKE + 3) continue;
      const len = Math.hypot(a, b) * RC, gr = Math.abs(rh[m] - rh[c]) / len; if (gr > maxGrade * 3) continue;
      const lx = Math.sign(-b), lz = Math.sign(a), cs = Math.abs(rh[(nj + lz) * RN + ni + lx] - rh[(nj - lz) * RN + ni - lx]) / (2 * RC * Math.hypot(lx, lz));   // desnivel transversal
      const near = Math.min(Math.hypot(ni - A.i, nj - A.j), Math.hypot(ni - B.i, nj - B.j));
      if (sector(A, ni, nj, .62) || sector(B, ni, nj, .62)) continue;
      const bl = near < 2.5 ? 0 : block[m]; if (bl > 6.5) continue;
      const over = Math.max(0, gr - maxGrade);
      const cost = len * (1 + 1.2 * (gr / maxGrade) ** 2 + 90 * over + .9 * Math.min(1.5, cs) + bl) + (Math.abs(t) === 1 ? 5 : t ? 22 : 0);
      if (g[n] + cost < g[nn]) { g[nn] = g[n] + cost; from[nn] = n; push(nn, g[nn] + heur(ni, nj)); }
    }
  }
  if (end < 0) return null;
  const path = []; for (let n = end; n >= 0; n = from[n]) { const c = Math.floor(n / DIRS); path.push([c % RN, Math.floor(c / RN), n % DIRS]); }
  path.reverse(); A.used.push(path[0][2]); B.used.push((path[path.length - 1][2] + 8) % DIRS);
  return path;
}

function resample(pts, step) {
  const out = [pts[0]]; let L = 0; const cum = [0];
  for (let i = 1; i < pts.length; i++) { L += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); cum.push(L); }
  const n = Math.max(2, Math.round(L / step)); let k = 0;
  for (let i = 1; i < n; i++) { const s = L * i / n; while (cum[k + 1] < s) k++; const t = (s - cum[k]) / (cum[k + 1] - cum[k]); out.push([pts[k][0] + (pts[k + 1][0] - pts[k][0]) * t, pts[k][1] + (pts[k + 1][1] - pts[k][1]) * t]); }
  out.push(pts[pts.length - 1]); return out;
}
function smoothXZ(pts, it, a = .5) { for (let k = 0; k < it; k++) { const q = pts.map(p => [...p]); for (let i = 1; i < pts.length - 1; i++) for (const c of [0, 1]) pts[i][c] = q[i][c] * (1 - a) + (q[i - 1][c] + q[i + 1][c]) * a / 2; } return pts; }
const radius = (a, b, c) => { const A = Math.hypot(b[0] - a[0], b[1] - a[1]), B = Math.hypot(c[0] - b[0], c[1] - b[1]), C = Math.hypot(c[0] - a[0], c[1] - a[1]), k = Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])) / 2; return k < 1e-6 ? 1e6 : A * B * C / (4 * k); };

const nodes = {
  pueblo: snap(-420, valleyZ(-420) - 150, 120), este: snap(1350, valleyZ(1350) - 40, 160), oeste: snap(-1750, valleyZ(-1750), 160),
  puerto: snap(150, -900, 420, 330), cima: snap(750, -1500, 420, 500), collado: snap(150, 1700, 380, 300), norte: snap(-1500, -900, 400, 300),
};
const list = [
  ['pueblo', 'este', .06, 'Carretera del Lago'], ['pueblo', 'oeste', .06, 'Carretera del Valle'], ['pueblo', 'puerto', .1, 'Subida al Puerto'],
  ['puerto', 'cima', .115, 'Camino de la Cima'], ['este', 'collado', .1, 'Collado Sur'], ['collado', 'oeste', .1, 'Carretera del Bosque'],
  ['este', 'puerto', .1, 'Cara Este'], ['oeste', 'norte', .1, 'Barranco del Norte'], ['norte', 'puerto', .1, 'Balcón de la Sierra'],
];
const names = Object.keys(nodes), edges = [];
console.time('carreteras');
for (const [a, b, mg, name] of list) {
  const p = route(nodes[a], nodes[b], mg); if (!p) { console.log('SIN RUTA', a, b, nodes[a], nodes[b], rh[nodes[a].j * RN + nodes[a].i], rh[nodes[b].j * RN + nodes[b].i]); continue; }
  let pts = p.map(([i, j]) => [toW(i), toW(j)]);
  pts = resample(smoothXZ(resample(pts, 4), 26), 4);
  for (let k = 0; k < 1500; k++) {                          // abre las curvas demasiado cerradas
    let bad = 0; const q = pts.map(v => [...v]);
    for (let i = 3; i < pts.length - 3; i++) if (radius(pts[i - 3], pts[i], pts[i + 3]) < 14.5) { bad++; for (let o = -5; o <= 5; o++) { const m = i + o; if (m > 0 && m < pts.length - 1) for (const c of [0, 1]) q[m][c] += ((pts[m - 1][c] + pts[m + 1][c]) / 2 - pts[m][c]) * .22; } }
    pts = q; if (!bad) break;
  }
  pts = resample(pts, 4);
  for (const [x, z] of pts) { const ci = toC(x), cj = toC(z); for (let y = -6; y <= 6; y++) for (let q = -6; q <= 6; q++) { const d = Math.hypot(q, y) * RC; if (d < 60) { const o = (cj + y) * RN + ci + q; block[o] = Math.max(block[o], 8 * (1 - d / 60) + 1); } } }
  edges.push({ a: names.indexOf(a), b: names.indexOf(b), name, mg, pts });
}
console.timeEnd('carreteras');

// ---------- perfil de alturas ----------
const nodeH = names.map(n => rh[nodes[n].j * RN + nodes[n].i]);
for (const e of edges) {
  const n = e.pts.length; let y = e.pts.map(([x, z]) => Math.max(LAKE + 3, hAt(x, z)));
  const FL = 5;
  const pin = () => { for (let i = 0; i <= FL; i++) { y[i] = nodeH[e.a]; y[n - 1 - i] = nodeH[e.b]; } };
  for (let k = 0; k < 160; k++) { pin(); const q = y.slice(); for (let i = 1; i < n - 1; i++) y[i] = q[i] * .5 + (q[i - 1] + q[i + 1]) * .25; }
  const md = (e.mg + .015) * 4;
  for (let k = 0; k < 900; k++) { pin(); let mx = 0; for (let i = 1; i < n; i++) { const d = y[i] - y[i - 1], o = Math.abs(d) - md; if (o > 0) { mx = Math.max(mx, o); const c = Math.sign(d) * o / 2; y[i] -= c; y[i - 1] += c; } } if (mx < .004) break; }
  for (let k = 0; k < 14; k++) { pin(); const q = y.slice(); for (let i = 1; i < n - 1; i++) y[i] = q[i] * .5 + (q[i - 1] + q[i + 1]) * .25; }
  pin(); e.y = y;
  let mg = 0, mr = 1e9, cut = 0; for (let i = 1; i < n; i++) { mg = Math.max(mg, Math.abs(y[i] - y[i - 1]) / 4); cut = Math.max(cut, Math.abs(y[i] - hAt(...e.pts[i]))); } for (let i = 3; i < n - 3; i++) mr = Math.min(mr, radius(e.pts[i - 3], e.pts[i], e.pts[i + 3]));
  console.log(e.name.padEnd(24), (n * 4 / 1000).toFixed(2) + ' km', 'pend', (mg * 100).toFixed(1) + '%', 'Rmin', mr.toFixed(1), 'desmonte', cut.toFixed(1), 'alt', y[0].toFixed(0), '→', y[n - 1].toFixed(0));
}

// ---------- salida ----------
function png(w, h, rgb) {
  const raw = Buffer.alloc(h * (w * 3 + 1));
  for (let y = 0; y < h; y++) { const o = y * (w * 3 + 1); raw[o] = 2; for (let x = 0; x < w * 3; x++) raw[o + 1 + x] = (rgb[y * w * 3 + x] - (y ? rgb[(y - 1) * w * 3 + x] : 0)) & 255; }
  const T = [...Array(256)].map((_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
  const crc = b => { let c = ~0 >>> 0; for (const v of b) c = T[(c ^ v) & 255] ^ (c >>> 8); return ~c >>> 0; };
  const chunk = (t, d) => { const b = Buffer.concat([Buffer.from(t), d]), l = Buffer.alloc(4), c = Buffer.alloc(4); l.writeUInt32BE(d.length); c.writeUInt32BE(crc(b)); return Buffer.concat([l, b, c]); };
  const ih = Buffer.alloc(13); ih.writeUInt32BE(w, 0); ih.writeUInt32BE(h, 4); ih[8] = 8; ih[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ih), chunk('IDAT', zlib.deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}
const enc = (arr, n) => { const b = Buffer.alloc(n * n * 3); arr.forEach((h, i) => { const v = Math.round(Math.min(HMAX, Math.max(0, h)) / HMAX * 65535); b[i * 3] = v >> 8; b[i * 3 + 1] = v & 255; }); return png(n, n, b); };
fs.writeFileSync(OUT + 'height.png', enc(H, N));
const F = new Float32Array(256 * 256); for (let j = 0; j < 256; j++) for (let i = 0; i < 256; i++) F[j * 256 + i] = baseHeight((i - 128) * 100, (j - 128) * 100);
fs.writeFileSync(OUT + 'far.png', enc(F, 256));
const r2 = v => Math.round(v * 100) / 100;
fs.writeFileSync(OUT + 'roads.json', JSON.stringify({
  size: N, cell: CELL, hmax: HMAX, lake: LAKE,
  nodes: names.map((n, i) => ({ name: n, x: toW(nodes[n].i), z: toW(nodes[n].j), y: r2(nodeH[i]) })),
  edges: edges.map(e => ({ a: e.a, b: e.b, name: e.name, p: e.pts.flatMap(([x, z], i) => [r2(x), r2(e.y[i]), r2(z)]) })),
}));
if (process.argv[2]) {                                      // vista previa sombreada
  const b = Buffer.alloc(N * N * 3);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const o = j * N + i, dx = H[o] - H[j * N + Math.min(N - 1, i + 1)], dy = H[o] - H[Math.min(N - 1, j + 1) * N + i], s = Math.min(1, Math.max(0, .55 + (dx + dy) * .07)), h = H[o]; const c = h < LAKE ? [40, 90, 150] : h > 620 ? [240, 240, 250] : h > 420 ? [150, 140, 130] : [90, 130, 70]; for (let k = 0; k < 3; k++) b[o * 3 + k] = c[k] * (.35 + .65 * s); }
  for (const e of edges) for (const [x, z] of e.pts) { const i = Math.round((x + HALF) / CELL), j = Math.round((z + HALF) / CELL); for (let a = 0; a < 2; a++) for (let c = 0; c < 2; c++) { const o = ((j + a) * N + i + c) * 3; b[o] = 255; b[o + 1] = 40; b[o + 2] = 30; } }
  fs.writeFileSync(process.argv[2], png(N, N, b));
}
