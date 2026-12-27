import * as THREE from 'three';
import { clamp, lerp, sstep, noise, patch, GeoBuilder, vertexMat, canvasTex, rng } from './util.js';

export const HW = 3.7;          // semiancho del asfalto
export const LANE = 1.72;       // centro del carril respecto al eje
const SH = 1.6;                 // arcén de grava
const CELL = 20;

// Red de carreteras. Convenio: tangente (tx,tz); lat > 0 es la izquierda de la marcha (tz,-tx).
export class Roads {
  constructor(data) {
    this.nodes = data.nodes.map((n, i) => ({ ...n, id: i, edges: [] }));
    this.edges = data.edges.map((e, id) => this._edge(e, id));
    this.edges.forEach((e) => { this.nodes[e.a].edges.push({ e, dir: 1 }); this.nodes[e.b].edges.push({ e, dir: -1 }); });
    this.grid = new Map();
    this.edges.forEach((e) => { for (let i = 0; i < e.n - 1; i++) { const k = this._key(e.x[i], e.z[i]); let l = this.grid.get(k); if (!l) this.grid.set(k, l = []); l.push(e, i); } });
    this.hit = {};
  }
  _key(x, z) { return (Math.floor(x / CELL) + 500) * 1000 + Math.floor(z / CELL) + 500; }

  _edge({ a, b, name, p }, id) {
    const m = p.length / 3, n = (m - 1) * 2 + 1, F = () => new Float32Array(n), e = { id, a, b, name, n, x: F(), y: F(), z: F(), s: F(), tx: F(), tz: F(), k: F(), bank: F(), fade: F() };
    const at = (i, c) => p[clamp(i, 0, m - 1) * 3 + c];
    for (let i = 0; i < n; i++) for (const [arr, c] of [[e.x, 0], [e.y, 1], [e.z, 2]]) { const j = i >> 1; arr[i] = i & 1 ? (-at(j - 1, c) + 9 * at(j, c) + 9 * at(j + 1, c) - at(j + 2, c)) / 16 : at(j, c); }
    for (let i = 1; i < n; i++) e.s[i] = e.s[i - 1] + Math.hypot(e.x[i] - e.x[i - 1], e.z[i] - e.z[i - 1]);
    e.len = e.s[n - 1];
    for (let i = 0; i < n; i++) { const u = Math.max(0, i - 1), v = Math.min(n - 1, i + 1), dx = e.x[v] - e.x[u], dz = e.z[v] - e.z[u], l = Math.hypot(dx, dz); e.tx[i] = dx / l; e.tz[i] = dz / l; }
    const raw = F();                                                          // curvatura con signo (+ izquierda)
    for (let i = 3; i < n - 3; i++) raw[i] = (e.tz[i - 3] * e.tx[i + 3] - e.tx[i - 3] * e.tz[i + 3]) / (e.s[i + 3] - e.s[i - 3]);
    for (let i = 0; i < n; i++) { let q = 0, w = 0; for (let o = -5; o <= 5; o++) if (raw[i + o] !== undefined) { q += raw[i + o]; w++; } e.k[i] = q / w; }
    for (let i = 0; i < n; i++) { const d = Math.min(e.s[i], e.len - e.s[i]); e.fade[i] = sstep(11, 17, d); e.bank[i] = clamp(e.k[i] * 1.6, -.055, .055) * sstep(18, 45, d); }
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
    return out;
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
    vpars: 'attribute vec4 aR; varying vec4 vR; varying vec3 vWP;',
    vert: [['#include <begin_vertex>', '#include <begin_vertex>\nvR = aR; vWP = (modelMatrix * vec4(position, 1.)).xyz;']],
    fpars: `precision highp sampler2DArray; uniform sampler2D tA, tN; uniform sampler2DArray tG; varying vec4 vR; varying vec3 vWP; float wetR;
      float band(float d, float hw) { float a = fwidth(d) * .75 + .004; return 1. - smoothstep(hw - a, hw + a, abs(d)); }`,
    frag: [
      ['#include <map_fragment>', `
        vec2 uv = vWP.xz * .21; float lat = vR.x, al = abs(lat);
        vec3 a = texture(tA, uv).rgb, big = texture(tA, vWP.xz * .023).rgb;
        float wear = .5 + .5 * cos((al - 1.72) * 6.2832 / 1.55);                       // rodadas pulidas
        wear *= step(.9, al) * step(al, 2.6);
        vec3 c = a * (.72 + 1.05 * big.g / .3 * .3) * (1. - .16 * wear);
        float patchN = texture(tA, vWP.xz * .0061).g; c *= 1. - .22 * smoothstep(.33, .36, patchN);
        float wornN = texture(tA, vWP.xz * .11).g + texture(tA, vWP.zx * .45).g; float keep = smoothstep(.72, .52, wornN) * .35 + .6;
        float edge = band(al - 3.3, .055);
        float dash = smoothstep(.0, .06, abs(mod(vR.y, 12.) - 6.) - 3.7);
        float solid = max(band(lat - .10, .042), band(lat + .10, .042));
        float mid = mix(band(lat, .055) * dash, solid, step(.5, vR.z));
        float ln = max(edge, mid) * vR.w * keep;
        c = mix(c, vec3(.74, .73, .69), ln);
        float g = smoothstep(${HW - .16}, ${HW + .1}, al + (big.g - .3) * 1.6 + (a.g - .3) * .5);     // borde roto hacia la grava
        c = mix(c, texture(tG, vec3(vWP.xz * .3, 4.)).rgb * .8, g);
        diffuseColor.rgb = c; wetR = mix(mix(.88, .74, wear), .55, ln) + g * .1;`],
      ['#include <roughnessmap_fragment>', 'float roughnessFactor = wetR;'],
      ['#include <normal_fragment_maps>', `vec3 nT = texture(tN, vWP.xz * .21).xyz * 2. - 1.;
        normal = normalize(normal + (viewMatrix * vec4(nT.x, 0., -nT.y, 0.)).xyz * .55);`],
    ],
  });
  mat.polygonOffset = true; mat.polygonOffsetFactor = -1; mat.polygonOffsetUnits = -1;
  const steel = vertexMat({ side: THREE.DoubleSide }), RAIL = [[.0, .42], [.07, .49], [.0, .57], [.07, .66], [.0, .74]];
  const tmp = {};
  for (const e of roads.edges) {
    e.rail = [new Uint8Array(e.n), new Uint8Array(e.n)];                      // [izquierda, derecha]
    for (let i = 0; i < e.n; i++) {
      const d = Math.min(e.s[i], e.len - e.s[i]); if (d < 24) continue;
      for (const sd of [0, 1]) {
        const g = sd ? -1 : 1, X = (l) => e.x[i] + e.tz[i] * g * l, Z = (l) => e.z[i] - e.tx[i] * g * l;
        const h = Math.min(terrain.h(X(9), Z(9)), terrain.h(X(14), Z(14)) + 1.2);
        if (e.y[i] - h > 1.9 || (Math.abs(e.k[i]) > .03 && Math.sign(e.k[i]) !== g && e.y[i] - h > .7)) e.rail[sd][i] = 1;
      }
    }
    for (const r of e.rail) {                                                 // junta huecos y quita trozos sueltos
      for (let i = 0; i < e.n; i++) if (r[i]) { let j = i + 1; while (j < e.n && !r[j] && j - i < 16) j++; if (j < e.n && r[j]) for (let q = i; q < j; q++) r[q] = 1; }
      for (let i = 0; i < e.n;) { if (!r[i]) { i++; continue; } let j = i; while (j < e.n && r[j]) j++; if (j - i < 12) r.fill(0, i, j); i = j; }
      for (let i = 0; i < e.n; i++) if (r[i]) for (const sd of r === e.rail[0] ? [1] : [-1]) { const q = roads.nearest(e.x[i] + e.tz[i] * sd * (HW + .9), e.z[i] - e.tx[i] * sd * (HW + .9), 18, tmp); if (q && q.dist < HW + .6) r[i] = 0; }
    }
    const solid = new Uint8Array(e.n);
    for (let i = 0; i < e.n; i++) for (let o = -26; o <= 26; o += 2) if (Math.abs(e.k[i + o] || 0) > .0075) { solid[i] = 1; break; }
    const STEP = 100;
    for (let c = 0; c < e.n - 1; c += STEP) {
      const end = Math.min(e.n - 1, c + STEP), pos = [], nor = [], ar = [], idx = [], rp = [], rn = [], rc = [], rm = [], ri = [], posts = new GeoBuilder();
      const L = [-(HW + SH + 1.6), -(HW + SH), -HW, 0, HW, HW + SH, HW + SH + 1.6];
      for (let i = c; i <= end; i++) {
        const lx = e.tz[i], lz = -e.tx[i];
        L.forEach((l, q) => {
          const x = e.x[i] + lx * l, z = e.z[i] + lz * l, al = Math.abs(l); let y = e.y[i] - e.bank[i] * clamp(l, -HW, HW);
          if (al > HW + .1) y = al > HW + SH + .1 ? Math.min(y - .4, terrain.h(x, z)) - 1.4 : Math.min(y - .1, terrain.h(x, z) - .04);
          pos.push(x, y, z); const b = e.bank[i]; nor.push(lx * b, 1, lz * b); ar.push(l, e.s[i], solid[i], e.fade[i]);
          if (i < end && q < 6) { const o = (i - c) * 7 + q; idx.push(o, o + 7, o + 1, o + 1, o + 7, o + 8); }
        });
        for (const sd of [0, 1]) {
          if (!e.rail[sd][i]) continue; const g = sd ? -1 : 1, bx = e.x[i] + lx * g * (HW + .95), bz = e.z[i] + lz * g * (HW + .95), y = e.y[i] - e.bank[i] * g * HW - .04;
          const cont = i < end && e.rail[sd][i + 1], o = rp.length / 3;
          RAIL.forEach(([d, h], q) => { rp.push(bx - lx * g * d, y + h, bz - lz * g * d); const up = q % 2 ? 0 : (q === 0 ? -.7 : q === 4 ? .7 : 0); rn.push(-lx * g, up, -lz * g); const v = .5 + .1 * noise(i * .3, q); rc.push(v, v, v * 1.02); rm.push(.42, .85); if (cont && q < 4) ri.push(o + q, o + q + 5, o + q + 1, o + q + 1, o + q + 5, o + q + 6); });
          if (i % 2 === 0) posts.box(.1, 1.1, .06, bx + lx * g * .06, y + .1, bz + lz * g * .06, 0x7c8084, .55, .7, Math.atan2(e.tx[i], e.tz[i]));
        }
      }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('aR', new THREE.Float32BufferAttribute(ar, 4)); g.setIndex(idx);
      const m = new THREE.Mesh(g, mat); m.receiveShadow = true; group.add(m);
      // el raíl continúa aunque solo un extremo esté marcado: se filtran los índices fuera de rango
      const nV = rp.length / 3, good = []; for (let q = 0; q < ri.length; q += 3) if (Math.max(ri[q], ri[q + 1], ri[q + 2]) < nV) good.push(ri[q], ri[q + 1], ri[q + 2]);
      if (good.length) {
        const r = new THREE.BufferGeometry(); r.setAttribute('position', new THREE.Float32BufferAttribute(rp, 3)); r.setAttribute('normal', new THREE.Float32BufferAttribute(rn, 3)); r.setAttribute('color', new THREE.Float32BufferAttribute(rc, 3)); r.setAttribute('aRM', new THREE.Float32BufferAttribute(rm, 2)); r.setIndex(good);
        const rmesh = new THREE.Mesh(r, steel); rmesh.castShadow = rmesh.receiveShadow = true; group.add(rmesh); const pm = new THREE.Mesh(posts.build(), steel); pm.castShadow = true; group.add(pm); rmesh.userData.far = pm.userData.far = 420;
      }
    }
  }
  // Explanada de cada cruce
  for (const n of roads.nodes) {
    const R = n.edges.length === 1 ? 13 : 10.5, g = new THREE.CircleGeometry(R, 40); g.rotateX(-Math.PI / 2); g.translate(n.x, n.y - .012, n.z);
    const k = g.attributes.position.count; g.setAttribute('aR', new THREE.Float32BufferAttribute(new Float32Array(k * 4), 4)); const m = new THREE.Mesh(g, mat); m.receiveShadow = true; group.add(m);
  }
  group.children.forEach((m) => { m.matrixAutoUpdate = false; });
  return group;
}

// ---------- señales, hitos y paneles ----------
const SIGN = { curveL: 0, curveR: 1, lim40: 2, lim60: 3, lim80: 4, chevL: 5, chevR: 6, snow: 7, deer: 8, bends: 9 };
function signAtlas() {
  return canvasTex(1024, 512, (x, W) => {
    const S = 204; x.clearRect(0, 0, W, 512);
    const cell = (i, f) => { x.save(); x.translate((i % 5) * S + S / 2, Math.floor(i / 5) * S + S / 2); f(); x.restore(); };
    const tri = (f) => () => { x.lineJoin = 'round'; x.beginPath(); x.moveTo(0, -78); x.lineTo(84, 66); x.lineTo(-84, 66); x.closePath(); x.lineWidth = 26; x.strokeStyle = '#c3161c'; x.stroke(); x.fillStyle = '#f4f3ee'; x.fill(); x.strokeStyle = x.fillStyle = '#121212'; x.lineWidth = 13; x.lineCap = 'round'; f(); };
    const lim = (n) => () => { x.beginPath(); x.arc(0, 0, 92, 0, 7); x.fillStyle = '#c3161c'; x.fill(); x.beginPath(); x.arc(0, 0, 70, 0, 7); x.fillStyle = '#f4f3ee'; x.fill(); x.fillStyle = '#121212'; x.font = '700 82px Arial'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(n, 0, 6); };
    const chev = (d) => () => { x.fillStyle = '#10131a'; x.fillRect(-98, -98, 196, 196); x.fillStyle = '#f2f2ee'; x.beginPath(); x.moveTo(-60 * d, -86); x.lineTo(0, -86); x.lineTo(62 * d, 0); x.lineTo(0, 86); x.lineTo(-60 * d, 86); x.lineTo(2 * d, 0); x.fill(); };
    const curve = (d) => tri(() => { x.beginPath(); x.moveTo(16 * d, 48); x.quadraticCurveTo(18 * d, 4, -18 * d, -14); x.stroke(); x.beginPath(); x.moveTo(-34 * d, -24); x.lineTo(-4 * d, -34); x.lineTo(-14 * d, 4); x.fill(); });
    [curve(1), curve(-1), lim('40'), lim('60'), lim('80'), chev(-1), chev(1),
      tri(() => { x.lineWidth = 8; for (let i = 0; i < 3; i++) { x.rotate(Math.PI / 3); x.beginPath(); x.moveTo(0, -30); x.lineTo(0, 30); x.stroke(); } }),
      tri(() => { x.beginPath(); x.ellipse(0, 14, 28, 13, -.3, 0, 7); x.fill(); x.lineWidth = 7; for (const q of [-18, -8, 12, 22]) { x.beginPath(); x.moveTo(q, 18); x.lineTo(q - 4, 48); x.stroke(); } x.beginPath(); x.moveTo(22, 4); x.lineTo(34, -22); x.lineTo(26, -44); x.moveTo(34, -22); x.lineTo(46, -40); x.stroke(); }),
      tri(() => { x.beginPath(); x.moveTo(12, 50); x.bezierCurveTo(-40, 20, 40, 4, -6, -32); x.stroke(); }),
    ].forEach((f, i) => cell(i, f));
  });
}
export function buildRoadside(scene, roads, terrain) {
  const spots = [], hitos = [], r = rng(5);
  const put = (e, i, dir, type, size = .8, h = 1.9, off = 1.75) => { const g = -dir; spots.push({ x: e.x[i] + e.tz[i] * g * (HW + off), z: e.z[i] - e.tx[i] * g * (HW + off), a: Math.atan2(-e.tx[i] * dir, -e.tz[i] * dir), type, size, h }); };
  for (const e of roads.edges) {
    for (let i = 10; i < e.n - 10; i += 20) for (const g of [1, -1]) { const x = e.x[i] + e.tz[i] * g * (HW + .75), z = e.z[i] - e.tx[i] * g * (HW + .75); hitos.push([x, terrain.h(x, z), z, Math.atan2(e.tx[i], e.tz[i])]); }
    let last = -99;
    for (let i = 60; i < e.n - 40; i++) {
      const R = 1 / Math.max(1e-6, Math.abs(e.k[i])); if (R > 45 || i - last < 45 || Math.abs(e.k[i]) < Math.abs(e.k[i + 1])) continue; last = i;
      const left = e.k[i] > 0;
      put(e, i - 34, 1, left ? SIGN.curveL : SIGN.curveR); if (i + 34 < e.n - 10) put(e, i + 34, -1, left ? SIGN.curveR : SIGN.curveL);
      if (R < 34) for (let o = -8; o <= 8; o += 4) { const g = left ? -1 : 1, q = i + o, x = e.x[q] + e.tz[q] * g * (HW + 1.7), z = e.z[q] - e.tx[q] * g * (HW + 1.7); for (const f of [1, -1]) spots.push({ x, z, a: Math.atan2(-e.tx[q] * f, -e.tz[q] * f) + (left ? .35 : -.35) * f, type: (f > 0) === left ? SIGN.chevL : SIGN.chevR, size: .75, h: .95 }); }
    }
    for (let i = 130; i < e.n - 60; i += 420) { put(e, i, 1, e.id < 2 ? SIGN.lim80 : SIGN.lim60); put(e, e.n - i, -1, e.id < 2 ? SIGN.lim80 : SIGN.lim60); }
    for (const d of [1, -1]) { const i = d > 0 ? 30 : e.n - 31; if (e.id > 1) put(e, i, d, r() < .5 ? SIGN.bends : SIGN.snow); else put(e, i, d, SIGN.deer); }
  }
  // Placas: un único InstancedMesh con celda del atlas por instancia
  const plate = new THREE.PlaneGeometry(1, 1), cells = new Float32Array(spots.length), im = (g, m, n) => { const q = new THREE.InstancedMesh(g, m, n); q.castShadow = true; q.frustumCulled = false; scene.add(q); return q; };
  const pm = patch(new THREE.MeshStandardMaterial({ map: signAtlas(), alphaTest: .5, roughness: .45, side: THREE.DoubleSide }), 'sign', {
    vpars: 'attribute float aCell; varying vec2 vSg;', vert: [['#include <begin_vertex>', '#include <begin_vertex>\nvSg = (vec2(mod(aCell, 5.), floor(aCell / 5.)) + vec2(uv.x, 1. - uv.y)) * vec2(204. / 1024., 204. / 512.);']],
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
