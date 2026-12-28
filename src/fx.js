import * as THREE from 'three';
import { Pass, FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { G, rng, GeoBuilder } from './util.js';
import { HW } from './roads.js';

const ADD = { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending };

// Sonda de reflexión en vivo: fotografía el entorno desde el coche, una cara del cubo por turno.
export class Probe {
  constructor(renderer, scene, size, every, far) {
    this.r = renderer; this.scene = scene; this.every = every; this.n = 0; this.face = 0; this.hide = []; this.was = [];
    this.rt = new THREE.WebGLCubeRenderTarget(size, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter }); this.cam = new THREE.CubeCamera(.3, far, this.rt); this.cam.coordinateSystem = renderer.coordinateSystem; this.cam.updateCoordinateSystem();
  }
  // hidden: objetos que no deben salir en el reflejo (el propio coche, partículas, tráfico...)
  update(pos, hidden, all = false) {
    if (!all && this.n++ % this.every) return; const r = this.r, sh = r.shadowMap.autoUpdate, was = hidden.map((o) => o.visible), old = r.getRenderTarget(); hidden.forEach((o) => { o.visible = false; });
    this.cam.position.copy(pos); this.cam.position.y += .35; this.cam.updateMatrixWorld(true); r.shadowMap.autoUpdate = false; G.uProbe.value = null; G.uProbeK.value = 0;      // no puede leerse mientras se dibuja
    for (let k = 0; k < (all ? 6 : 1); k++) { r.setRenderTarget(this.rt, this.face); r.clear(); r.render(this.scene, this.cam.children[this.face]); this.face = (this.face + 1) % 6; }
    G.uProbe.value = this.rt.texture; G.uProbeK.value = 1; r.setRenderTarget(old); r.shadowMap.autoUpdate = sh; hidden.forEach((o, i) => { o.visible = was[i]; });
  }
}

// Rayos de sol: desenfoque radial, a media resolución, de lo que brilla alrededor del sol
export class Shafts extends Pass {
  constructor(grade, steps) {
    super(); this.needsSwap = false; this.grade = grade; this.rt = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, depthBuffer: false }); this.k = 1; this.v = new THREE.Vector3(); this.f = new THREE.Vector3();
    this.m = new THREE.ShaderMaterial({ depthTest: false, depthWrite: false, uniforms: { t: { value: null }, s: { value: new THREE.Vector2() }, asp: { value: 1 } }, vertexShader: 'varying vec2 u; void main() { u = uv; gl_Position = vec4(position.xy, 0., 1.); }', fragmentShader: `varying vec2 u; uniform sampler2D t; uniform vec2 s; uniform float asp;
      void main() { float j = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715)))), a = 0.; vec3 c = vec3(0.);
        for (int i = 0; i < ${steps}; i++) { float k = (float(i) + j) / ${steps}.; vec2 p = mix(u, s, k * .92), d = (p - s) * vec2(asp, 1.); vec3 q = min(texture2D(t, clamp(p, .001, .999)).rgb, vec3(3.)); float l = max(q.r, max(q.g, q.b)); c += q * smoothstep(.75, 1.7, l) * exp(-dot(d, d) * 5.) * (1. - k * .55); }
        gl_FragColor = vec4(c / ${steps}., 1.); }` }); this.q = new FullScreenQuad(this.m); grade.uniforms.tShaft.value = this.rt.texture;
  }
  setSize(w, h) { this.rt.setSize(Math.max(2, w >> 1), Math.max(2, h >> 1)); this.m.uniforms.asp.value = w / h; }
  // color e intensidad según lo cerca que esté el sol del encuadre
  aim(cam, color, k) {
    const d = G.uSunDir.value, v = this.v.copy(d).multiplyScalar(1000).add(cam.position).project(cam), f = cam.getWorldDirection(this.f).dot(d), o = Math.max(Math.abs(v.x), Math.abs(v.y)); const a = f > 0 ? k * Math.max(0, Math.min(1, (2.1 - o) / 1.1)) : 0;
    this.m.uniforms.s.value.set(v.x * .5 + .5, v.y * .5 + .5); this.enabled = a > .01; this.grade.uniforms.shaft.value.set(color).multiplyScalar(a);
  }
  render(r, w, read) { this.m.uniforms.t.value = read.texture; r.setRenderTarget(this.rt); this.q.render(r); }
}

// Material de haz de luz: suave en los bordes y con humedad en suspensión
const coneMat = (color, gain, far) => new THREE.ShaderMaterial({ ...ADD, side: THREE.DoubleSide, uniforms: { c: { value: new THREE.Color(color).multiplyScalar(gain) }, k: { value: 0 }, uTime: G.uTime },
  vertexShader: 'varying float y; varying vec3 w, n; void main() { y = uv.y; mat4 m = modelMatrix;\n#ifdef USE_INSTANCING\nm = m * instanceMatrix;\n#endif\nvec4 p = m * vec4(position, 1.); w = p.xyz; n = mat3(m) * normal; gl_Position = projectionMatrix * viewMatrix * p; }',
  fragmentShader: `varying float y; varying vec3 w, n; uniform vec3 c; uniform float k, uTime;
    float h(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
    float ns(vec3 p) { vec3 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(mix(h(i), h(i + vec3(1, 0, 0)), f.x), mix(h(i + vec3(0, 1, 0)), h(i + vec3(1, 1, 0)), f.x), f.y), mix(mix(h(i + vec3(0, 0, 1)), h(i + vec3(1, 0, 1)), f.x), mix(h(i + vec3(0, 1, 1)), h(i + vec3(1, 1, 1)), f.x), f.y), f.z); }
    void main() { vec3 v = cameraPosition - w; float d = length(v), e = abs(dot(normalize(n), v / d)); float a = e * e * y * y * smoothstep(.0, .25, y) * k * smoothstep(1., 5., d) * (1. - smoothstep(${(far * .6).toFixed(1)}, ${far.toFixed(1)}, d)); a *= .5 + .8 * ns(w * .9 + vec3(uTime * .25, -uTime * .1, uTime * .18)); gl_FragColor = vec4(c * a, 1.); }` });
// Cono con el vértice en el origen, abierto hacia +z
export function headCone(len = 17, r = 2.3) { return new THREE.CylinderGeometry(.10, r, len, 28, 1, true).translate(0, -len / 2, 0).rotateX(-Math.PI / 2).rotateX(.035); }

export class Lights {
  constructor(scene, lamps, traffic) {
    const M = new THREE.Matrix4(), T = new THREE.Matrix4();
    this.car = new THREE.Group(); this.carMat = coneMat(0xdfe8ff, .20, 90); const g = headCone(); for (const s of [1, -1]) { const m = new THREE.Mesh(g, this.carMat); m.position.set(.66 * s, .68, 2.05); m.frustumCulled = false; this.car.add(m); } this.car.matrixAutoUpdate = false; scene.add(this.car);
    this.trMat = coneMat(0xe6ebff, .24, 260); this.tr = new THREE.InstancedMesh(headCone(15, 2.6).translate(0, .72, 0), this.trMat, traffic.list.length); this.tr.frustumCulled = false; scene.add(this.tr); traffic.cones = this.tr;
    this.lampMat = coneMat(0xffbd74, .34, 240); const lg = new THREE.CylinderGeometry(.16, 3.0, 5.9, 32, 1, true).translate(0, -2.95, 0); this.lamp = new THREE.InstancedMesh(lg, this.lampMat, lamps.length);
    lamps.forEach((l, i) => this.lamp.setMatrixAt(i, M.makeRotationY(l.a).setPosition(l.x, l.y, l.z).multiply(T.makeTranslation(0, 5.75, 1.6)))); this.lamp.computeBoundingSphere(); scene.add(this.lamp); this.all = [this.car, this.tr, this.lamp]; for (const o of this.all) o.traverse((q) => { q.renderOrder = 4; });
  }
  update(carM, on, inside) { const n = G.uNight.value, a = Math.min(1, n * 1.1); this.car.matrix.copy(carM); this.car.visible = on && n > .2 && !inside; this.carMat.uniforms.k.value = a; this.tr.visible = this.lamp.visible = n > .2; this.trMat.uniforms.k.value = a; this.lampMat.uniforms.k.value = a; }
}

// Aire: motas al sol, luciérnagas de noche y nieve en las cumbres, siempre alrededor de la cámara
export class Air {
  constructor(scene, count) {
    const r = rng(9), a = new Float32Array(count * 4).map(() => r()), g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3)); g.setAttribute('aR', new THREE.BufferAttribute(a, 4));
    this.m = new THREE.ShaderMaterial({ ...ADD, uniforms: { uTime: G.uTime, uNight: G.uNight, snow: { value: 0 }, sun: { value: 0 }, h: { value: 500 }, wind: { value: new THREE.Vector3() } },
      vertexShader: `attribute vec4 aR; uniform float uTime, uNight, snow, sun, h; varying vec4 c;
        void main() { vec3 B = vec3(44., 20., 44.); float t = uTime; bool sn = aR.w < snow, ff = !sn && aR.w > .86; vec3 q = aR.xyz * B; q += sn ? vec3(t * (.8 + aR.x), -t * (1.4 + aR.y), t * .5) + sin(vec3(t * .9, 0., t * .7) + aR.zxy * 40.) * .5 : sin(vec3(.31, .23, .27) * t * (.5 + aR.x) + aR.yzx * 40.) * vec3(1.6, .7, 1.6) + vec3(t * .15, 0., 0.);
          q = mod(q - cameraPosition, B) - B * .5; float d = length(q); vec3 w = q + cameraPosition; float nt = smoothstep(.5, 1., uNight), bl = pow(max(0., sin(t * (.8 + aR.x) + aR.y * 40.)), 3.);
          c = sn ? vec4(vec3(mix(.9, .16, nt)), .75) : ff ? vec4(.75, 1., .22, nt * bl * 1.6 * step(q.y, .5)) : vec4(1., .86, .6, sun * (.25 + .75 * aR.x) * (1. - nt)); c.a *= smoothstep(22., 14., d) * smoothstep(.6, 2., d);
          gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.); gl_PointSize = clamp((sn ? .045 : ff ? .10 : .028) * h / d, 1., 14.); }`,
      fragmentShader: 'varying vec4 c; void main() { float d = length(gl_PointCoord - .5) * 2.; gl_FragColor = vec4(c.rgb * c.a * smoothstep(1., .1, d), 1.); }' });
    this.o = new THREE.Points(g, this.m); this.o.frustumCulled = false; this.o.renderOrder = 6; scene.add(this.o);
  }
  update(cam, px) { const u = this.m.uniforms, s = Math.max(0, Math.min(1, (cam.position.y - 250) / 120)); u.snow.value = s * .9; u.h.value = px / (2 * Math.tan(cam.fov * Math.PI / 360)); u.sun.value = G.uNight.value > .1 && G.uNight.value < .9 ? .5 : .14; }
}

// Ojos de gato en los bordes del asfalto y flores en los prados: todo repetido y colocado por código
export function buildDetails(scene, roads, terrain, village, density) {
  const out = [], r = rng(41), em = new THREE.ShaderMaterial({ ...ADD, uniforms: { uNight: G.uNight, h: { value: 500 } }, vertexShader: 'attribute vec3 aC; varying vec3 c; uniform float uNight, h; void main() { vec4 p = modelViewMatrix * vec4(position, 1.); float d = -p.z; c = aC * uNight * smoothstep(170., 25., d) * 2.6; gl_PointSize = clamp(.085 * h / d, 1.2, 9.); gl_Position = projectionMatrix * p; }', fragmentShader: 'varying vec3 c; void main() { float d = length(gl_PointCoord - .5) * 2.; gl_FragColor = vec4(c * smoothstep(1., .2, d), 1.); }' });
  const fg = new THREE.CircleGeometry(.055, 6), stem = new THREE.PlaneGeometry(.012, .26).translate(0, -.13, 0); fg.rotateX(-1.05); const P = [], I = [], C = [], add = (g, c) => { const o = P.length / 3, a = g.attributes.position; for (let i = 0; i < a.count; i++) { P.push(a.getX(i), a.getY(i) + .26, a.getZ(i)); C.push(...(i === 0 && c ? [1, .75, .1] : c || [.10, .22, .05])); } for (const i of g.index.array) I.push(i + o); }; add(fg, [1, 1, 1]); add(stem, null);
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); geo.setAttribute('color', new THREE.Float32BufferAttribute(C, 3)); geo.setAttribute('normal', new THREE.Float32BufferAttribute(P.map((_, i) => i % 3 === 1 ? 1 : 0), 3)); geo.setIndex(I);
  const fm = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .8, side: THREE.DoubleSide }), COL = [0xffffff, 0xf4d21c, 0x8a55c8, 0xe0455e, 0x5f86ea].map((c) => new THREE.Color(c)), M = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(), V = new THREE.Vector3(), S = new THREE.Vector3(); let nf = 0;
  for (const e of roads.edges) {
    const p = [], c = []; for (let s = 6; s < e.len - 6; s += 9) { const o = roads.at(e, s, {}), i = Math.min(e.n - 1, Math.round(s / e.len * (e.n - 1))); for (const g of [1, -1]) { p.push(o.x + o.tz * g * 3.52, e.y[i] - e.bank[i] * g * 3.52 + .035, o.z - o.tx * g * 3.52); c.push(...(g > 0 ? [1, .82, .45] : [1, .12, .06])); } }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('aC', new THREE.Float32BufferAttribute(c, 3)); const o = new THREE.Points(g, em); o.renderOrder = 3; scene.add(o); out.push(o);
    const list = []; for (let i = 20; i < e.n - 20; i += 5) for (const g2 of [1, -1]) { if (r() > .30 * density) continue; const l = HW + 2.4 + r() * 9, cx = e.x[i] + e.tz[i] * g2 * l, cz = e.z[i] - e.tx[i] * g2 * l, col = COL[r() * COL.length | 0]; for (let k = 0, n = 5 + r() * 9 | 0; k < n; k++) { const x = cx + (r() - .5) * 3.4, z = cz + (r() - .5) * 3.4, y = terrain.h(x, z), q = roads.nearest(x, z, 12, {}); if (y < terrain.lake + 1.5 || y > 330 || terrain.slope(x, z) > .42 || terrain.forest(x, z) > .25 || (q && Math.abs(q.lat) - roads.bay(q, 3) < HW + 1.6)) continue; list.push([x, y, z, col, .7 + r() * .9, r() * 6.28]); } }
    if (list.length) { const m = new THREE.InstancedMesh(geo, fm, list.length); list.forEach(([x, y, z, cl, s, a], i) => { m.setMatrixAt(i, M.compose(V.set(x, y - .02, z), Q.setFromEuler(E.set((r() - .5) * .4, a, (r() - .5) * .4)), S.setScalar(s))); m.setColorAt(i, cl); }); m.receiveShadow = true; m.computeBoundingSphere(); scene.add(m); out.push(m); nf += list.length; }
  }
  // Vallas de madera en los prados y pilas de leña junto a las casas
  const wood = 0xa88560, fb = new GeoBuilder(); for (const h of [.42, .82]) fb.box(.05, .13, 3.1, 0, h, 0, wood, .8, -3, 0, 0, .05); fb.box(.13, 1.35, .13, 0, .42, 1.5, 0x8a6a4a, .8, -3); const segs = [], lb = new GeoBuilder();
  for (const e of roads.edges) for (let i = 30; i < e.n - 60; i += 34) for (const g of [1, -1]) {
    if (r() > .34) continue; const len = 5 + r() * 8 | 0; let prev = null;
    for (let k = 0; k <= len; k++) { const o = roads.at(e, i * e.len / (e.n - 1) + k * 3, {}), l = (HW + 3.6) * g, x = o.x + o.tz * l, z = o.z - o.tx * l, y = terrain.h(x, z), q = roads.nearest(x, z, 14, {}), ok = !(q && (Math.abs(q.lat) < HW + 3 || roads.bay(q, 4))) && !e.lay?.some((v) => v.g === g && Math.abs(o.x - v.x) + Math.abs(o.z - v.z) < 40) && y < 330 && y > terrain.lake + 2 && terrain.forest(x, z) < .3 && !village.houses.some((h) => Math.hypot(h.x - x, h.z - z) < h.R + 1) && !e.rail[g > 0 ? 0 : 1][Math.min(e.n - 1, i + k)];
      if (ok && prev) { const dx = x - prev[0], dz = z - prev[2], dy = y - prev[1], d = Math.hypot(dx, dz); if (Math.abs(dy) < d * .5) segs.push({ x: (x + prev[0]) / 2, y: (y + prev[1]) / 2, z: (z + prev[2]) / 2, a: Math.atan2(dx, dz), p: -Math.atan2(dy, d), s: Math.hypot(d, dy) / 3.0, up: true }); } prev = ok ? [x, y, z] : null; } }
  const fence = new THREE.InstancedMesh(fb.build(), village.mat, Math.max(1, segs.length)), lay = (s, i, roll) => fence.setMatrixAt(i, M.compose(V.set(s.x, s.y + (roll ? .12 : 0), s.z), Q.setFromEuler(E.set(s.p, s.a, roll, 'YXZ')), S.set(1, 1, s.s))); segs.forEach((s, i) => lay(s, i, 0)); fence.castShadow = fence.receiveShadow = true; fence.frustumCulled = false; scene.add(fence);
  for (let j = 0; j < 5; j++) for (let i = 0; i < 13 - (j % 2); i++) { const R = .10 + r() * .025, m = new THREE.Matrix4().makeRotationX(Math.PI / 2).setPosition(-1.3 + (i + (j % 2) * .5) * .215, .12 + j * .19, (r() - .5) * .08); lb.add(new THREE.CylinderGeometry(R, R, .9, 5, 1, true), m, 0x4b3522, .9, -3); lb.add(new THREE.CircleGeometry(R, 6), new THREE.Matrix4().makeTranslation(-1.3 + (i + (j % 2) * .5) * .215, .12 + j * .19, .46), r() < .5 ? 0xc79a62 : 0xb58450, .85); }
  const logs = village.houses.filter((h) => h.w < 12 && h.d < 14 && !h.deck), lg = lb.build(), stacks = [];
  for (let q = -1; q < roads.towns.length; q++) {      // por pueblos: de lejos no se ven y no se dibujan
    const L = logs.filter((h) => roads.towns.findIndex((t) => Math.hypot(h.x - t.x, h.z - t.z) < t.r + 90) === q); for (let part = 0; part < 2; part++) { const l = L.filter((h) => q < 0 || (h.x > roads.towns[q].x) === !!part); if (!l.length || (q < 0 && part)) continue; const stack = new THREE.InstancedMesh(lg, village.mat, l.length);
      l.forEach((h, i) => { const c = Math.cos(h.a), s = Math.sin(h.a), lx = h.w / 2 + .55, lz = -h.d * .12, x = h.x + lx * c + lz * s, z = h.z - lx * s + lz * c; stack.setMatrixAt(i, M.compose(V.set(x, Math.max(h.y + .02, terrain.h(x, z) - .05), z), Q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), h.a + Math.PI / 2), S.setScalar(1))); }); stack.receiveShadow = true; stack.computeBoundingSphere(); scene.add(stack); stacks.push(stack); out.push(stack); } }
  // El coche derriba la valla que toque
  const hit = (p, sh, ch, v, cb) => { for (let i = 0; i < segs.length; i++) { const s = segs[i]; if (!s.up) continue; const dx = s.x - p.x, dz = s.z - p.z; if (dx * dx + dz * dz > 16 || Math.abs(p.y - s.y) > 1.6) continue; for (const k of [-1.3, -.6, 0, .6, 1.3]) { const x = dx + Math.sin(s.a) * k, z = dz + Math.cos(s.a) * k; if (Math.abs(x * ch - z * sh) < .98 && Math.abs(x * sh + z * ch) < 2.35) { s.up = false; lay(s, i, (v.x * Math.cos(s.a) - v.z * Math.sin(s.a) > 0 ? -1 : 1) * 1.5); fence.instanceMatrix.needsUpdate = true; cb(s.x, s.y, s.z); break; } } } };
  return { objects: out, fences: segs.length, logs: logs.length, hit, flowers: nf, near: (p) => { for (const m of stacks) { const b = m.boundingSphere; m.visible = b.radius > 900 || Math.hypot(b.center.x - p.x, b.center.z - p.z) < b.radius + 220; } }, size: (h) => { em.uniforms.h.value = h; } };
}
