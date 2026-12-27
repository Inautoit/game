import * as THREE from 'three';
import { patch, rng, sstep, clamp, noise, G, AMBIENT, AMB_PARS } from './util.js';
import { HALF, SIZE } from './terrain.js';
import { HW } from './roads.js';

const CS = 80, CN = SIZE / CS, uRef = { value: new THREE.Vector3() }, uNear = { value: 110 };

function cardGeo() { return { p: [], n: [], u: [], c: [], i: [], tri(a, b, c) { this.i.push(a, b, c); }, v(x, y, z, nx, ny, nz, u, v, ao) { this.p.push(x, y, z); const l = Math.hypot(nx, ny, nz) || 1; this.n.push(nx / l, ny / l, nz / l); this.u.push(u, v); this.c.push(ao, ao, ao); return this.p.length / 3 - 1; },
  build() { const g = new THREE.BufferGeometry(); for (const [k, a, s] of [['position', this.p, 3], ['normal', this.n, 3], ['uv', this.u, 2], ['color', this.c, 3]]) g.setAttribute(k, new THREE.Float32BufferAttribute(a, s)); g.setIndex(this.i); return g; } }; }

// Abeto de altura 1: verticilos de ramas curvadas alrededor del tronco
function fir(seed, slim) {
  const r = rng(seed), g = cardGeo(), L = 18;
  for (let k = 0; k < L; k++) {
    const t = k / (L - 1), y = .07 + .86 * t ** .92, len = ((.215 * (1 - t) ** .8 + .035) * slim) * (.88 + r() * .24), n = t > .85 ? 4 : 7, off = r() * 6.28, droop = -.42 + t * 1.1;
    for (let q = 0; q < n; q++) {
      const a = off + q / n * 6.283 + (r() - .5) * .5, ca = Math.cos(a), sa = Math.sin(a), w = len * .44, roll = (r() - .5) * 1.1, cr = Math.cos(roll), sr = Math.sin(roll), id = [];
      for (let s = 0; s < 3; s++) { const f = s / 2, d = len * f, h = y + d * droop - len * .16 * f * f * (1 - t), ao = (.38 + .62 * f) * (.7 + .3 * t); for (const e of [-1, 1]) { const ww = e * w * cr, hh = e * w * sr; id.push(g.v(ca * d - sa * ww, h + hh, sa * d + ca * ww, ca * (.35 + f), .75 + t * .3, sa * (.35 + f), e * .5 + .5, f, ao)); } }
      for (let s = 0; s < 2; s++) { const o = s * 2; g.tri(id[o], id[o + 1], id[o + 2]); g.tri(id[o + 2], id[o + 1], id[o + 3]); }
    }
  }
  for (let q = 0; q < 2; q++) { const a = q * 1.57 + r(), c = Math.cos(a) * .17 * slim, s = Math.sin(a) * .17 * slim, o = [[-1, .06], [1, .06], [-1, 1], [1, 1]].map(([e, y]) => g.v(c * e, y, s * e, c * e * 2, .8, s * e * 2, e * .5 + .5, y < .5 ? .04 : 1, y < .5 ? .5 : .95)); g.tri(o[0], o[1], o[2]); g.tri(o[2], o[1], o[3]); }
  return g.build();
}
function broad(seed) {
  const r = rng(seed), g = cardGeo();
  for (let k = 0; k < 34; k++) {
    const u = r() * 2 - 1, a = r() * 6.283, q = Math.sqrt(1 - u * u), rad = .5 + r() * .5, x = Math.cos(a) * q * .23 * rad, z = Math.sin(a) * q * .23 * rad, y = .64 + u * .27 * rad, s = .115 + r() * .05;
    const e = new THREE.Euler(r() * 6, r() * 6, r() * 6), m = new THREE.Matrix4().makeRotationFromEuler(e), v = new THREE.Vector3(), ao = .5 + .5 * clamp(rad * .6 + u * .4, 0, 1);
    const o = [[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([p, t]) => { v.set(p * s, t * s, 0).applyMatrix4(m); return g.v(x + v.x, y + v.y, z + v.z, x * 3 + v.x, (y - .5) * 2.4 + v.y, z * 3 + v.z, p * .5 + .5, t * .5 + .5, ao); }); g.tri(o[0], o[1], o[2]); g.tri(o[2], o[1], o[3]);
  }
  return g.build();
}
function trunk(h, r0) { const g = new THREE.CylinderGeometry(r0 * .25, r0, h, 7, 1, true); g.translate(0, h / 2, 0); const c = g.attributes.position.count; g.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(c * 3).fill(.8), 3)); return g; }
function rock(seed) { const g = new THREE.IcosahedronGeometry(1, 3), p = g.attributes.position; for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i), n = .62 + .5 * noise(x * 1.3 + seed, y * 1.3 + z * 1.7) + .22 * Math.abs(noise(x * 3 + z * 2, y * 3 + seed) - .5); p.setXYZ(i, x * n, y * n * .75, z * n); } g.computeVertexNormals(); return g; }

export class Vegetation {
  constructor(scene, terrain, roads, A, renderer, q) {
    this.t = terrain; this.scene = scene; this.q = q; this.A = A; uNear.value = q.trees; const r = rng(99);
    // ---- reparto ----
    this.cells = Array.from({ length: CN * CN }, () => []); this.rocks = Array.from({ length: CN * CN }, () => []);
    const put = (arr, x, z, o) => arr[Math.min(CN - 1, Math.floor((z + HALF) / CS)) * CN + Math.min(CN - 1, Math.floor((x + HALF) / CS))].push(o), S = q.treeStep, tmp = {};
    let count = 0;
    for (let j = 1; j < SIZE / S - 1; j++) for (let i = 1; i < SIZE / S - 1; i++) {
      const x = (i + r() * .9) * S - HALF, z = (j + r() * .9) * S - HALF, k = r(), u = r(), v = r(), f = terrain.forest(x, z), h = terrain.h(x, z);
      if (h < terrain.lake + 1.6) continue; const d = Math.min(terrain.D[Math.round((z + HALF) / 2.5) * 2048 + Math.round((x + HALF) / 2.5)] ?? 99, 99); if (d < HW + 4.2) continue;
      if (this.block && this.block(x, z)) continue;
      const low = h < 210, p = f * .9 + (h < 330 ? .025 : .006); if (k > p) continue;
      const bl = low && noise(x / 120, z / 120 + 9) * (1 - f * .45) > .5, H = bl ? 7 + u * 7 : (9 + u * 13) * (1 - .45 * sstep(260, 430, h));
      put(this.cells, x, z, { x, y: h - .25, z, s: H, a: v * 6.28, k: bl ? 3 : (v * 2.99) | 0, t: .75 + .5 * r(), r: H * .016 + .08 }); count++;
    }
    this.count = count;
    for (let i = 0; i < 9000; i++) { const x = (r() - .5) * (SIZE - 60), z = (r() - .5) * (SIZE - 60), s = terrain.slope(x, z), h = terrain.h(x, z); if (h < terrain.lake - 1 || r() > .12 + s * 1.2) continue; const d = terrain.D[Math.round((z + HALF) / 2.5) * 2048 + Math.round((x + HALF) / 2.5)]; if (d < HW + 5) continue; const sz = .35 + r() ** 3 * 2.6; put(this.rocks, x, z, { x, y: h - sz * .12, z, s: sz, a: r() * 6.28, k: i & 1 }); }
    // ---- materiales ----
    const leaf = (map, key) => patch(new THREE.MeshLambertMaterial({ map, alphaTest: .42, side: THREE.DoubleSide, vertexColors: true, color: new THREE.Color(1.42, 1.32, 1.36) }), key, {
      vpars: 'uniform float uTime;', vert: [['#include <begin_vertex>', `#include <begin_vertex>
        #ifdef USE_INSTANCING
        float ph = instanceMatrix[3].x * .3 + instanceMatrix[3].z * .2; transformed.x += sin(uTime * 1.3 + ph + position.y * 3.) * .006 * position.y; transformed.z += cos(uTime * 1.1 + ph + position.x * 9.) * .005 * position.y;
        #endif`]],
      fpars: AMB_PARS, frag: [AMBIENT, ['#include <normal_fragment_begin>', 'float faceDirection = 1.; vec3 normal = normalize(vNormal); vec3 nonPerturbedNormal = normal;'], ['#include <alphatest_fragment>', 'diffuseColor.a *= 1. + min(1.5, fwidth(vMapUv.x) * 60.);\n#include <alphatest_fragment>']],
    });
    const mf = leaf(A.fir, 'leaf'), ml = leaf(A.leaves, 'leaf'), mt = patch(new THREE.MeshLambertMaterial({ map: A.bark, vertexColors: true }), 'trunk', { fpars: AMB_PARS, frag: [AMBIENT] });
    const kinds = [[fir(1, 1), mf], [fir(2, .82), mf], [fir(3, 1.15), mf], [broad(4), ml]], trunks = [trunk(.95, .016), trunk(.95, .015), trunk(.95, .018), trunk(.62, .017)];
    this._bake(renderer, kinds, trunks, A);
    const mk = (g, m, n, sh = true) => { const x = new THREE.InstancedMesh(g, m, n); x.frustumCulled = false; x.castShadow = sh; x.receiveShadow = true; x.count = 0; x.instanceMatrix.setUsage(THREE.DynamicDrawUsage); scene.add(x); return x; };
    const M = this.max = q.nearMax; this.near = kinds.map(([g, m], i) => { const o = [mk(g, m, M), mk(trunks[i], mt, M)]; o[0].instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(M * 3), 3); return o; });
    const rm = patch(new THREE.MeshStandardMaterial({ roughness: .95 }), 'rock', { uniforms: { tD: { value: A.ground } }, vpars: 'varying vec3 vL, vNl;', vert: [['#include <begin_vertex>', '#include <begin_vertex>\nvL = (instanceMatrix * vec4(position, 1.)).xyz; vNl = mat3(instanceMatrix) * normal;']], fpars: 'precision highp sampler2DArray; uniform sampler2DArray tD; varying vec3 vL, vNl;',
      frag: [['#include <map_fragment>', 'vec3 w = pow(abs(normalize(vNl)), vec3(3.)); w /= w.x + w.y + w.z; diffuseColor.rgb = (texture(tD, vec3(vL.zy * .4, 2.)).rgb * w.x + texture(tD, vec3(vL.xz * .4, 2.)).rgb * w.y + texture(tD, vec3(vL.xy * .4, 2.)).rgb * w.z) * .9; diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.07, .085, .03), .5 * smoothstep(.5, .9, normalize(vNl).y));']] });
    this.rock = [mk(rock(3), rm, 500), mk(rock(8), rm, 500)];
    this._far(q); if (q.grass) this._grass(A, q);
    this.ref = new THREE.Vector3(1e9, 0, 0); this._m = new THREE.Matrix4(); this._Q = new THREE.Quaternion(); this._p = new THREE.Vector3(); this._s = new THREE.Vector3(); this._y = new THREE.Vector3(0, 1, 0);
  }

  // Fotografía cada árbol en un atlas para dibujarlo a lo lejos como cartel
  _bake(renderer, kinds, trunks, A) {
    const W = 256, H = 512, rt = this.atlas = new THREE.WebGLRenderTarget(W * 4, H, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, anisotropy: 4 });
    const s = new THREE.Scene(), c = new THREE.OrthographicCamera(-.25, .25, 1.0, 0, .1, 10); c.position.z = 4; const old = renderer.getClearColor(new THREE.Color()), oa = renderer.getClearAlpha(), ac = renderer.autoClear; renderer.setClearColor(0, 0); renderer.setRenderTarget(rt); renderer.clear(); renderer.autoClear = false;
    kinds.forEach(([g, m], i) => {
      s.clear(); s.add(new THREE.Mesh(g, new THREE.MeshBasicMaterial({ map: m.map, alphaTest: .4, side: THREE.DoubleSide, vertexColors: true })), new THREE.Mesh(trunks[i], new THREE.MeshBasicMaterial({ map: A.bark, vertexColors: true })));
      rt.viewport.set(i * W, 0, W, H); rt.scissor.set(i * W, 0, W, H); rt.scissorTest = true; renderer.setRenderTarget(rt); renderer.render(s, c);
    });
    rt.viewport.set(0, 0, W * 4, H); rt.scissorTest = false; renderer.setRenderTarget(null); renderer.setClearColor(old, oa); renderer.autoClear = ac;
  }
  _far(q) {
    const mat = patch(new THREE.MeshLambertMaterial({ map: this.atlas.texture, alphaTest: .5 }), 'treefar', {
      uniforms: { uRef, uNear }, vpars: 'attribute vec4 aT; attribute vec2 aK; uniform vec3 uRef; uniform float uNear; varying float vTi;',
      vert: [['#include <uv_vertex>', '#include <uv_vertex>\nvMapUv = vec2((uv.x + aK.x) * .25, uv.y); vTi = aK.y;'],
        ['#include <beginnormal_vertex>', 'vec3 toC = cameraPosition - aT.xyz; toC.y = 0.; toC = normalize(toC); vec3 rgt = vec3(toC.z, 0., -toC.x); vec3 objectNormal = normalize(toC * .5 + rgt * (uv.x - .5) * 1.9 + vec3(0., .55 + uv.y * .3, 0.));'],
        ['#include <begin_vertex>', 'float vis = step(uNear, distance(aT.xz, uRef.xz)); vec3 transformed = aT.xyz + (rgt * (uv.x - .5) * .5 + vec3(0., uv.y, 0.)) * aT.w * vis;']],
      fpars: 'varying float vTi;' + AMB_PARS, frag: [AMBIENT, ['#include <map_fragment>', 'vec4 tx = texture2D(map, vMapUv); diffuseColor.rgb = tx.rgb / max(tx.a, .05) * vTi * vec3(1.42, 1.32, 1.36); diffuseColor.a = tx.a * (1. + min(1.2, fwidth(vMapUv.y) * 90.));'], ['#include <normal_fragment_begin>', 'float faceDirection = 1.; vec3 normal = normalize(vNormal); vec3 nonPerturbedNormal = normal;']],
    });
    const base = new THREE.PlaneGeometry(1, 1), B = 4, n = CN / B; this.far = [];
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const l = []; for (let a = 0; a < B; a++) for (let b = 0; b < B; b++) l.push(...this.cells[(j * B + a) * CN + i * B + b]); if (!l.length) continue;
      const g = new THREE.InstancedBufferGeometry(); g.index = base.index; g.attributes.position = base.attributes.position; g.attributes.normal = base.attributes.normal; g.attributes.uv = base.attributes.uv;
      const T = new Float32Array(l.length * 4), K = new Float32Array(l.length * 2); let mn = 1e9, mx = -1e9; l.forEach((t, k) => { T.set([t.x, t.y, t.z, t.s], k * 4); K.set([t.k, t.t], k * 2); mn = Math.min(mn, t.y); mx = Math.max(mx, t.y + 20); });
      g.setAttribute('aT', new THREE.InstancedBufferAttribute(T, 4)); g.setAttribute('aK', new THREE.InstancedBufferAttribute(K, 2)); g.instanceCount = l.length;
      const w = B * CS, x = i * w - HALF + w / 2, z = j * w - HALF + w / 2; g.boundingSphere = new THREE.Sphere(new THREE.Vector3(x, (mn + mx) / 2, z), Math.hypot(w * .75, (mx - mn) / 2)); const m = new THREE.Mesh(g, mat); m.matrixAutoUpdate = false; m.userData.c = [x, z]; this.scene.add(m); this.far.push(m);
    }
  }
  _grass(A, q) {
    const g = cardGeo(); for (let k = 0; k < 2; k++) { const a = k * 1.57, c = Math.cos(a) * .5, s = Math.sin(a) * .5, o = [[-1, 0], [1, 0], [-1, 1], [1, 1]].map(([e, y]) => g.v(c * e, y * .62, s * e, 0, 1, 0, e * .5 + .5, y, y ? 1 : .8)); g.tri(o[0], o[1], o[2]); g.tri(o[2], o[1], o[3]); }
    const geo = g.build(); this.gA = new THREE.InstancedBufferAttribute(new Float32Array(q.grass * 4), 4); this.gA.setUsage(THREE.DynamicDrawUsage); geo.setAttribute('aG', this.gA);
    const mat = patch(new THREE.MeshLambertMaterial({ map: A.tufts, alphaTest: .35, side: THREE.DoubleSide, vertexColors: true }), 'grass', {
      vpars: 'attribute vec4 aG; uniform float uTime; varying float vTi;', vert: [['#include <uv_vertex>', '#include <uv_vertex>\nfloat h1 = fract(aG.x * 7.31 + aG.z * 3.17); vMapUv = vec2((uv.x + floor(h1 * 4.)) * .25, uv.y); vTi = .7 + h1 * .5;'],
        ['#include <begin_vertex>', 'float an = h1 * 40.; float dd = distance(aG.xyz, cameraPosition); float sz = aG.w * (1. - smoothstep(26., 44., dd)); vec3 transformed = vec3(position.x * cos(an) - position.z * sin(an), position.y, position.x * sin(an) + position.z * cos(an)) * sz; transformed.x += sin(uTime * 2. + aG.x) * .06 * position.y; transformed += aG.xyz;']],
      fpars: 'varying float vTi;' + AMB_PARS, frag: [AMBIENT, ['#include <color_fragment>', '#include <color_fragment>\nfloat lu = dot(diffuseColor.rgb, vec3(.3, .6, .1)); diffuseColor.rgb = mix(vec3(lu), diffuseColor.rgb, .7) * vec3(1.25, 1.15, .8) * vTi;'], ['#include <normal_fragment_begin>', 'float faceDirection = 1.; vec3 normal = normalize(vNormal); vec3 nonPerturbedNormal = normal;']],
    });
    const m = this.grass = new THREE.InstancedMesh(geo, mat, q.grass); const id = new THREE.Matrix4(); for (let i = 0; i < q.grass; i++) m.setMatrixAt(i, id); m.frustumCulled = false; m.receiveShadow = true; this.scene.add(m); this.gref = new THREE.Vector3(1e9, 0, 0);
  }
  *around(list, x, z, R) { const a = Math.max(0, Math.floor((x - R + HALF) / CS)), b = Math.min(CN - 1, Math.floor((x + R + HALF) / CS)), c = Math.max(0, Math.floor((z - R + HALF) / CS)), d = Math.min(CN - 1, Math.floor((z + R + HALF) / CS)); for (let j = c; j <= d; j++) for (let i = a; i <= b; i++) yield* list[j * CN + i]; }
  trees(x, z, R) { return this.around(this.cells, x, z, R); }

  // Para la foto: árboles completos hasta mucho más lejos y hierba tupida, en cualquier aparato
  boost(on) {
    if (on) {
      this.keep = { near: this.near, max: this.max, R: uNear.value, q: this.q, grass: this.grass, gA: this.gA }; const M = this.max = 2600; uNear.value = 300; for (const o of this.near.flat()) o.visible = false; if (this.grass) this.grass.visible = false;
      this.near = this.near.map((o) => { const n = o.map((s) => { const x = new THREE.InstancedMesh(s.geometry, s.material, M); x.frustumCulled = false; x.castShadow = x.receiveShadow = true; this.scene.add(x); return x; }); n[0].instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(M * 3), 3); return n; });
      this.q = { ...this.q, grass: 26000, grassStep: .52, farTrees: 9e3 }; this._grass(this.A, this.q);
    } else if (this.keep) { const k = this.keep; for (const o of this.near.flat()) { this.scene.remove(o); o.dispose(); } this.scene.remove(this.grass); this.grass.geometry.dispose(); this.grass.dispose(); this.near = k.near; this.max = k.max; uNear.value = k.R; this.q = k.q; this.grass = k.grass; this.gA = k.gA; for (const o of this.near.flat()) o.visible = true; if (this.grass) this.grass.visible = true; this.keep = null; }
    this.ref.set(1e9, 0, 0); this.gref?.set(1e9, 0, 0);
  }
  update(p) {
    const { _m: m, _Q: Q, _p: P, _s: S, _y: Y } = this;
    if (p.distanceToSquared(this.ref) > 64) {
      this.ref.copy(p); uRef.value.copy(p); const R = uNear.value, n = [0, 0, 0, 0], nr = [0, 0]; const all = [];
      for (const t of this.around(this.cells, p.x, p.z, R)) { const d = (t.x - p.x) ** 2 + (t.z - p.z) ** 2; if (d < R * R) all.push(t); }
      for (const t of all) { const o = this.near[t.k]; if (n[t.k] >= this.max) continue; const i = n[t.k]++; m.compose(P.set(t.x, t.y, t.z), Q.setFromAxisAngle(Y, t.a), S.setScalar(t.s)); o[0].setMatrixAt(i, m); o[1].setMatrixAt(i, m); o[0].instanceColor.setXYZ(i, t.t, t.t, t.t * .97); }
      this.near.forEach((o, k) => { for (const x of o) { x.count = n[k]; x.instanceMatrix.needsUpdate = true; } o[0].instanceColor.needsUpdate = true; });
      for (const t of this.around(this.rocks, p.x, p.z, 260)) { if (nr[t.k] >= 500) continue; this.rock[t.k].setMatrixAt(nr[t.k]++, m.compose(P.set(t.x, t.y, t.z), Q.setFromAxisAngle(Y, t.a), S.setScalar(t.s))); } this.rock.forEach((r, k) => { r.count = nr[k]; r.instanceMatrix.needsUpdate = true; });
      for (const f of this.far) f.visible = Math.hypot(f.userData.c[0] - p.x, f.userData.c[1] - p.z) < this.q.farTrees;
    }
    if (this.grass && p.distanceToSquared(this.gref) > 16) {
      this.gref.copy(p); let n = 0; const st = this.q.grassStep, R = 44, A = this.gA.array, t = this.t, cx = Math.round(p.x / st), cz = Math.round(p.z / st), k = Math.ceil(R / st);
      for (let j = -k; j <= k && n < this.q.grass; j++) for (let i = -k; i <= k && n < this.q.grass; i++) {
        if ((i * i + j * j) * st * st > R * R) continue; const a = cx + i, b = cz + j, h1 = Math.abs(Math.sin(a * 127.1 + b * 311.7) * 43758.5) % 1, h2 = Math.abs(Math.sin(a * 269.5 + b * 183.3) * 43758.5) % 1, x = (a + h1) * st, z = (b + h2) * st, o = Math.round((z + HALF) / 2.5) * 2048 + Math.round((x + HALF) / 2.5);
        if (t.D[o] < HW + 2.6 + h1 * 1.5) continue; const y = t.h(x, z); if (y < t.lake + 1.5 || y > 400 + h2 * 40 || t.nmap.image.data[o * 4 + 3] > 120 + h1 * 120) continue; const nx = t.nmap.image.data[o * 4] - 127, nz = t.nmap.image.data[o * 4 + 1] - 127; if (nx * nx + nz * nz > 4200) continue;
        A[n * 4] = x; A[n * 4 + 1] = y - .05; A[n * 4 + 2] = z; A[n * 4 + 3] = .55 + h2 * .7; n++;
      }
      this.grass.count = n; this.gA.needsUpdate = true;
    }
  }
}
