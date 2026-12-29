import * as THREE from 'three';
import { GeoBuilder, G, rng, clamp, lerp, patch, canvasTex, vertexMat } from './util.js';
import { HW } from './roads.js';
import { lightPool } from './surfaces.js';

// Vida en los pueblos: gente que pasea y charla, bares con terraza y los carteles de entrada.
// Las personas son una sola malla por pueblo y se mueven en la tarjeta gráfica; fuera de su pueblo ni se dibujan ni se calculan.
const FAR = 260, WALK = 1.25;
export const SHIRT = [0xe8e6df, 0x24405f, 0x7d2a2c, 0x3d5a40, 0xc9a24b, 0x20242a, 0x8a96a3, 0xb5523a, 0x6b4f7a, 0xd8c7a8], LEGS = [0x1f2733, 0x2c3a52, 0x4a4034, 0x15171a, 0x6f6552, 0x39424d], HAIR = [0x17110d, 0x2e1d12, 0x5a3a1e, 0x8d8a86, 0xa07a45, 0x0d0c0c], SKIN = [0xe3b491, 0xd49f78, 0xc68a62, 0x8a5a3c];

// Persona de 1,72 m mirando a +z. aJ: articulación (muslo, espinilla, brazo y antebrazo de cada lado); aW: qué color lleva
export function person() {
  const p = [], n = [], j = [], w = [], idx = [], M = new THREE.Matrix4();
  const add = (g, m, J, W) => { const q = g.clone(); q.applyMatrix4(m); const o = p.length / 3, P = q.attributes.position, N = q.attributes.normal; for (let i = 0; i < P.count; i++) { p.push(P.getX(i), P.getY(i), P.getZ(i)); n.push(N.getX(i), N.getY(i), N.getZ(i)); j.push(J); w.push(W); } for (const i of q.index.array) idx.push(i + o); };
  const at = (x, y, z = 0, sx = 1, sy = 1, sz = 1) => M.makeScale(sx, sy, sz).setPosition(x, y, z).clone(), cyl = (a, b, h, s = 7) => new THREE.CylinderGeometry(a, b, h, s, 1), ball = (r, a = 8, b = 6) => new THREE.SphereGeometry(r, a, b);
  add(ball(.102, 10, 8), at(0, 1.60, .005, .92, 1.18, 1), 0, 0); add(new THREE.SphereGeometry(.108, 10, 5, 0, 6.3, 0, 1.55), at(0, 1.622, -.018, .95, 1.10, 1), 0, 3); add(cyl(.05, .06, .12), at(0, 1.47), 0, 0);
  add(cyl(.185, .145, .42, 9), at(0, 1.21, 0, 1, 1, .62), 0, 1); add(ball(.186, 9, 5), at(0, 1.41, 0, 1, .34, .60), 0, 1); add(cyl(.146, .160, .20, 9), at(0, .94, 0, 1, 1, .70), 0, 2);
  for (const [s, a] of [[1, 1], [-1, 3]]) { add(cyl(.082, .062, .45), at(.085 * s, .685), a, 2); add(cyl(.060, .044, .42), at(.085 * s, .26), a + 1, 2); add(new THREE.BoxGeometry(.088, .075, .25), at(.085 * s, .038, .045), a + 1, 4); }
  for (const [s, a] of [[1, 5], [-1, 7]]) { add(cyl(.052, .043, .30, 6), at(.215 * s, 1.27), a, 1); add(cyl(.041, .034, .26, 6), at(.215 * s, 1.0), a + 1, 1); add(ball(.042, 6, 4), at(.215 * s, .85), a + 1, 0); }
  const g = new THREE.InstancedBufferGeometry(); for (const [k, a, s] of [['position', p, 3], ['normal', n, 3], ['aJ', j, 1], ['aW', w, 1]]) g.setAttribute(k, new THREE.Float32BufferAttribute(a, s)); g.setIndex(idx); return g;
}
// Agente del control: se ve de cerca en la cinemática, así que lleva cara, manos y un torso que se dobla sin romperse
function officer() {
  const p = [], n = [], j = [], w = [], idx = [], M = new THREE.Matrix4();
  const add = (g, m, J, W) => { const q = g.clone(); q.applyMatrix4(m); const o = p.length / 3, P = q.attributes.position, N = q.attributes.normal; for (let i = 0; i < P.count; i++) { p.push(P.getX(i), P.getY(i), P.getZ(i)); n.push(N.getX(i), N.getY(i), N.getZ(i)); j.push(J); w.push(W); } for (const i of q.index.array) idx.push(i + o); };
  const at = (x, y, z = 0, sx = 1, sy = 1, sz = 1, rx = 0, rz = 0) => M.compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, 0, rz)), new THREE.Vector3(sx, sy, sz)).clone(), cyl = (a, b, h, s = 12) => new THREE.CylinderGeometry(a, b, h, s, 1), ball = (r, a = 14, b = 10) => new THREE.SphereGeometry(r, a, b), box = (a, b, c) => new THREE.BoxGeometry(a, b, c);
  // tubo por anillos [altura, ancho, fondo, adelante]; W es el color
  const tube = (R, J, W, k = 18) => { const g = new THREE.CylinderGeometry(1, 1, 1, k, R.length - 1, true), P = g.attributes.position; for (let i = 0; i < P.count; i++) { const [y, a, b, z = 0] = R[R.length - 1 - (i / (k + 1) | 0)], x = P.getX(i), c = P.getZ(i), q = 1 / Math.pow(Math.abs(x) ** 2.6 + Math.abs(c) ** 2.6, 1 / 2.6); P.setXYZ(i, x * a * q, y, c * b * q + z); } g.computeVertexNormals(); add(g, at(0, 0), J, W); };
  // cabeza
  add(ball(.1, 20, 16), at(0, 1.605, .004, .86, 1.16, 1.0), 0, 0); add(ball(.062, 14, 10), at(0, 1.535, .036, .95, .72, .86), 0, 0); add(cyl(.050, .060, .14, 14), at(0, 1.475, -.008), 0, 0); add(cyl(.066, .072, .045, 14), at(0, 1.452, -.004), 0, 2);
  add(cyl(.0085, .0165, .046, 8), at(0, 1.600, .104, 1, 1, 1, -.30), 0, 0); add(ball(.0165, 10, 8), at(0, 1.580, .112, 1.05, .78, .85), 0, 0);
  for (const s of [1, -1]) { add(ball(.0150, 10, 8), at(.034 * s, 1.620, .083, 1.15, .72, .7), 0, 7); add(ball(.0072, 8, 6), at(.034 * s, 1.620, .0915, 1, 1, .5), 0, 4); add(ball(.0165, 10, 6), at(.034 * s, 1.629, .082, 1.2, .55, .78), 0, 0); add(box(.036, .0075, .010), at(.035 * s, 1.643, .092, 1, 1, 1, 0, -.10 * s), 0, 8); add(ball(.021, 8, 8), at(.087 * s, 1.600, -.008, .42, 1.25, .85), 0, 0); add(ball(.05, 10, 8), at(.050 * s, 1.625, -.034, .82, 1.05, 1.05), 0, 8); }
  add(ball(.022, 10, 6), at(0, 1.5545, .0845, 1.05, .24, .5), 0, 9); add(ball(.024, 10, 6), at(0, 1.5475, .083, .85, .22, .5), 0, 9); add(ball(.028, 12, 6), at(0, 1.5655, .087, 1.0, .20, .45), 0, 8); add(ball(.078, 14, 10), at(0, 1.585, -.040, .98, .95, .86), 0, 8);
  // gorra
  add(cyl(.097, .094, .042, 22), at(0, 1.672, -.004, .97, 1, 1.12), 0, 3); add(cyl(.128, .098, .034, 22), at(0, 1.708, .002, 1, 1, 1.10), 0, 3); add(ball(.128, 22, 8), at(0, 1.722, .002, 1, .20, 1.10), 0, 3); add(cyl(.082, .086, .008, 20), at(0, 1.655, .072, 1.05, 1, .95, .24), 0, 4); add(ball(.015, 10, 8), at(0, 1.694, .117, 1, 1.15, .4), 0, 6);
  // torso: pantalón, cinturón, chaleco con dos bandas y hombros
  tube([[.835, .150, .110], [.90, .162, .118], [.965, .158, .112]], 0, 2); tube([[.955, .163, .117], [.995, .163, .117]], 0, 4); add(box(.042, .034, .012), at(0, .975, .118), 0, 6);
  const V = [[.985, .170, .122], [1.03, .170, .124], [1.08, .172, .126], [1.13, .178, .128, .002], [1.20, .188, .131, .004], [1.27, .196, .132, .004], [1.33, .200, .128, .002], [1.385, .192, .114], [1.425, .150, .092], [1.452, .085, .072]]; tube(V, 0, 1); for (const [a, b] of [[1.065, 1.110], [1.215, 1.260]]) { const q = (y) => { const i = V.findIndex((v) => v[0] >= y), A = V[i - 1], B = V[i], k = (y - A[0]) / (B[0] - A[0]); return [y, A[1] + (B[1] - A[1]) * k + .007, A[2] + (B[2] - A[2]) * k + .007, .003]; }; tube([q(a), q((a + b) / 2), q(b)], 0, 6); }
  for (const s of [1, -1]) add(box(.034, .15, .006), at(.092 * s, 1.335, .121, 1, 1, 1, -.10), 0, 6); add(box(.007, .40, .006), at(0, 1.19, .132), 0, 4); add(box(.05, .09, .035), at(.118, 1.33, .118), 0, 4); add(box(.09, .11, .045), at(-.165, .92, .0), 0, 4);
  for (const [s, a] of [[1, 1], [-1, 3]]) { add(cyl(.086, .064, .43), at(.083 * s, .69), a, 2); add(ball(.086), at(.083 * s, .895, 0, 1, .7, 1.05), a, 2); add(ball(.064), at(.083 * s, .47), a, 2); add(cyl(.063, .050, .40), at(.083 * s, .27), a + 1, 2); add(cyl(.054, .056, .10), at(.083 * s, .10, -.002), a + 1, 4); add(ball(.056, 14, 8), at(.083 * s, .045, .055, .86, .78, 1.75), a + 1, 4); add(box(.092, .022, .21), at(.083 * s, .011, .045), a + 1, 4); }
  for (const [s, a] of [[1, 5], [-1, 7]]) { const x = .215 * s; add(ball(.062), at(x * .97, 1.398, 0, 1, .95, 1), a, 1); add(cyl(.060, .049, .27), at(x, 1.265), a, 2); add(cyl(.0615, .058, .10), at(x, 1.355), a, 1); add(ball(.049), at(x, 1.13), a, 2); add(cyl(.047, .036, .22), at(x, 1.02), a + 1, 2); add(cyl(.039, .039, .022), at(x, .915), a + 1, 2); add(cyl(.026, .029, .05), at(x, .895), a + 1, 0);
    add(ball(.040), at(x, .855, .002, .50, 1.05, .95), a + 1, 0); for (let i = 0; i < 4; i++) { const z = -.026 + i * .0175; add(cyl(.0085, .0092, .045, 7), at(x, .803, z, 1, 1, 1, .02), a + 1, 0); add(ball(.0086, 7, 5), at(x, .780, z), a + 1, 0); } add(cyl(.0095, .011, .048, 7), at(x - .006 * s, .845, .044, 1, 1, 1, -.5), a + 1, 0); }
  add(cyl(.018, .018, .42, 10), at(-.215, .66), 8, 5);
  const g = new THREE.InstancedBufferGeometry(); for (const [k, a, s] of [['position', p, 3], ['normal', n, 3], ['aJ', j, 1], ['aW', w, 1]]) g.setAttribute(k, new THREE.Float32BufferAttribute(a, s)); g.setIndex(idx); return g;
}
// iS: modo (0 de pie, 1 andando, 2 sentado), fase del paso, semilla, cuánto gesticula
const POSE = `attribute float aJ, aW; attribute vec4 iS, iP; attribute vec3 iT, iL, iH, iK; uniform float uTime, uNight;
  vec2 rt(vec2 q, float a) { float c = cos(a), s = sin(a); return vec2(c * q.x - s * q.y, s * q.x + c * q.y); }
  void pose(inout vec3 p, inout vec3 n) {
    float walk = step(.5, iS.x) * step(iS.x, 1.5), sit = step(1.5, iS.x) * step(iS.x, 2.5), alto = step(2.5, iS.x) * step(iS.x, 3.5), pasa = step(3.5, iS.x) * step(iS.x, 4.5), t = uTime + iS.z * 40., J = aJ + .5;
    if (J > 1. && J < 5.) { float L = J < 3. ? 0. : 3.14159, ph = iS.y + L, hip = walk * .50 * sin(ph) + sit * 1.45, kn = walk * (.12 + .85 * max(0., cos(ph))) + sit * (1.45 + .25 * sin(iS.z * 90. + L));
      if (mod(J, 2.) < 1.) { p.yz = rt(p.yz - vec2(.47, 0.), kn) + vec2(.47, 0.); n.yz = rt(n.yz, kn); } p.yz = rt(p.yz - vec2(.90, 0.), -hip) + vec2(.90, 0.); n.yz = rt(n.yz, -hip); }
    else if (J > 5. && iP.w > 0.) {      // cinemática: ángulos del brazo medidos desde la vertical, no desde el torso inclinado
      float s = J < 7. ? 1. : -1., y = iP.z * step(s, 0.), sw = walk * s * -.38 * sin(iS.y), sh = mix(mix(.06 + .08 * iP.x, .50, iP.w), 1.32, y) + iP.y + sw, el = mix(mix(.16 + .16 * iP.x, 1.55, iP.w), .22, y) + walk * .2; if (aW > 4.5) p = vec3(-.215, .855, 0.);
      if (mod(J, 2.) < 1.) { p.yz = rt(p.yz - vec2(1.13, 0.), -el) + vec2(1.13, 0.); n.yz = rt(n.yz, -el); } p.yz = rt(p.yz - vec2(1.41, 0.), -sh) + vec2(1.41, 0.); n.yz = rt(n.yz, -sh); p.x -= s * .10 * iP.w * smoothstep(1.2, .85, position.y); }
    else if (J > 5.) { float s = J < 7. ? 1. : -1., g = iS.w * (s > 0. ? 1. : step(.5, fract(iS.z * 7.))), talk = sin(t * 2.1 + s) * sin(t * .83 + s * 2.), sh = walk * -s * .42 * sin(iS.y) + (1. - walk) * (.12 + g * (.35 + .22 * talk)) + sit * .55, el = .18 + walk * .35 + (1. - walk) * g * (1.35 + .45 * talk) + sit * .75 * (1. - g);
      if (s < 0.) { sh = mix(sh, 1.95, alto); el = mix(el, .08, alto); sh = mix(sh, 1.15 + .25 * sin(uTime * 4.), pasa); el = mix(el, .9 + .75 * sin(uTime * 4. + .6), pasa); }
      if (mod(J, 2.) < 1.) { p.yz = rt(p.yz - vec2(1.13, 0.), -el) + vec2(1.13, 0.); n.yz = rt(n.yz, -el); } p.yz = rt(p.yz - vec2(1.41, 0.), -sh) + vec2(1.41, 0.); n.yz = rt(n.yz, -sh); float o = s * .07; p.xy = rt(p.xy - vec2(.2 * s, 1.41), o) + vec2(.2 * s, 1.41); }
    if (iP.x > 0. && J > 1. && J < 5.) { float hip = 1.80 * iP.x, kn = 2.30 * iP.x; if (mod(J, 2.) < 1.) { p.yz = rt(p.yz - vec2(.47, 0.), kn) + vec2(.47, 0.); n.yz = rt(n.yz, kn); } p.yz = rt(p.yz - vec2(.90, 0.), -hip) + vec2(.90, 0.); n.yz = rt(n.yz, -hip); }
    if (J < 1. && iP.x < 0.) { float a = -.62 * iP.x * smoothstep(1.43, 1.51, p.y); p.yz = rt(p.yz - vec2(1.47, 0.), a) + vec2(1.47, 0.); n.yz = rt(n.yz, a); }      // de pie, mirando hacia abajo
    if (J < 1. && iP.y > 0.) { float a = iP.y * smoothstep(1.42, 1.50, p.y) * mix(.85, .25, min(1., iP.w)); p.yz = rt(p.yz - vec2(1.46, 0.), -a) + vec2(1.46, 0.); n.yz = rt(n.yz, -a); }      // la cabeza sigue mirando al frente
    if (p.y > 1.44 && J < 1.) { float a = (1. - walk) * .45 * sin(t * .37) * sin(t * .91 + 2.); p.xz = rt(p.xz, a); n.xz = rt(n.xz, a); }
    p.y += walk * .022 * abs(cos(iS.y)) - .46 * sit; p.x += (1. - walk) * (1. - sit) * .018 * sin(t * .7) * p.y;
    if (iP.y > 0. && (J < 1. || J > 5.)) { float a = iP.y * (J > 5. ? 1. : smoothstep(.86, 1.12, position.y)); p.yz = rt(p.yz - vec2(.92, 0.), a) + vec2(.92, 0.); n.yz = rt(n.yz, a); }      // agacharse e inclinarse
    if (iP.x > 0.) { float a = 1.80 * iP.x, b = a - 2.30 * iP.x; p.y -= .90 - (.43 * cos(a) + .47 * cos(b)); p.z -= .43 * sin(a) + .47 * sin(b); }
  }`;

// Malla con una persona por fila de colores [camisa, pantalón, pelo, piel]
export function crowd(scene, base, rows) {
  const n = rows.length, geo = new THREE.InstancedBufferGeometry(), col = new THREE.Color(); geo.index = base.index; for (const a in base.attributes) geo.setAttribute(a, base.attributes[a]);
  const S = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4); S.setUsage(THREE.DynamicDrawUsage); geo.setAttribute('iS', S); ['iT', 'iL', 'iH', 'iK'].forEach((a, k) => { const c = new Float32Array(n * 3); rows.forEach((q, i) => col.set(q[k]).toArray(c, i * 3)); geo.setAttribute(a, new THREE.InstancedBufferAttribute(c, 3)); });
  const PP = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4); PP.setUsage(THREE.DynamicDrawUsage); geo.setAttribute('iP', PP);      // agachado, inclinado, brazo tendido, leyendo
  const V0 = [['#include <begin_vertex>', 'vec3 transformed = vec3(position), nn = vec3(0.); pose(transformed, nn);']];
  mat ??= patch(new THREE.MeshStandardMaterial({ roughness: .85 }), 'gente', { vpars: POSE + ' varying vec3 vCo; varying float vWm;', vert: [['#include <beginnormal_vertex>', 'vec3 objectNormal = vec3(normal); { vec3 pp = vec3(position); pose(pp, objectNormal); } vWm = step(1.5, iS.x) * step(iS.x, 2.5) > .5 ? .5 : iP.w > 0. ? .32 : iS.w > .85 && iS.w < .95 ? .45 : .08; vCo = aW < .5 ? iK : aW < 1.5 ? iT : aW < 2.5 ? iL : aW < 3.5 ? iH : aW < 4.5 ? vec3(.02) : aW < 5.5 ? vec3(1.6, .07, .03) * (1. + 4. * uNight)   : aW < 6.5 ? vec3(.7) : aW < 7.5 ? vec3(.62) : aW < 8.5 ? vec3(.022, .014, .010) : iK * vec3(.72, .42, .40);'], ...V0], fpars: '#define CAR_OPEN\nvarying vec3 vCo; varying float vWm; uniform float uNight;', frag: [['#include <color_fragment>', 'diffuseColor.rgb = min(vCo, vec3(1.));'], ['#include <emissivemap_fragment>', 'totalEmissiveRadiance += max(vCo - 1., 0.) + diffuseColor.rgb * vec3(1., .62, .30) * uNight * vWm;']] });
  depth ??= patch(new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking }), 'gentesombra', { vpars: POSE, vert: V0 });
  const m = new THREE.InstancedMesh(geo, mat, n); m.S = S; m.P = PP; m.customDepthMaterial = depth; m.castShadow = m.receiveShadow = true; m.frustumCulled = false; m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); scene.add(m); return m;
}
// Agentes del control: chaleco amarillo, uniforme oscuro, gorra y bastón luminoso
export function agents(scene, n, [cap, legs]) {
  const m = crowd(scene, officer(), Array.from({ length: n }, (_, i) => [0x9db416, legs, cap, SKIN[i % 4]])), M = new THREE.Matrix4();
  const v = new THREE.Vector3(), e = new THREE.Euler();
  // Documentación en las manos del agente: delante del pecho, inclinada hacia su cara
  const held = (i, a, card) => { const { b, r, k } = a.p, c = Math.max(0, a.p.c), q = r, sh = lerp(lerp(.06, .50, k), 1.32, q), el = lerp(lerp(.16, 1.55, k), .22, q), t = sh + el, dr = .90 - (.43 * Math.cos(1.8 * c) + .47 * Math.cos(.5 * c)), dz = .43 * Math.sin(1.8 * c) - .47 * Math.sin(.5 * c);
    const y = .92 + .49 * Math.cos(b) - .28 * Math.cos(sh) - .37 * Math.cos(t) - dr, z = .49 * Math.sin(b) + .28 * Math.sin(sh) + .37 * Math.sin(t) - dz; v.set(lerp(-.09, -.215, q), y + .012, z).applyMatrix4(M.makeRotationY(a.a).setPosition(a.x, a.y, a.z)); card.matrix.makeRotationFromEuler(e.set(lerp(1.05, .5, q), a.a + Math.PI, 0, 'YXZ')).setPosition(v); };
  return { mesh: m, held, set: (i, a, mode, ph) => { m.P.setXYZW(i, a.p.c, a.p.b, a.p.r, a.want ? Math.max(.002, a.p.k) : 0); m.setMatrixAt(i, M.makeRotationY(a.a).setPosition(a.x, a.y, a.z)); m.S.setXYZW(i, mode > 4.5 ? 0 : mode, ph, .3 + i * .37, mode > 4.5 ? 1 : .15); }, hide: () => { for (let i = 0; i < n; i++) m.setMatrixAt(i, M.makeScale(0, 0, 0)); m.instanceMatrix.needsUpdate = true; }, flush: () => { m.instanceMatrix.needsUpdate = m.S.needsUpdate = m.P.needsUpdate = true; } };
}

export function buildLife(scene, roads, terrain, village, q) {
  const props = [], r = rng(53), bars = [], towns = roads.towns.map((T) => ({ T, folk: [] })), local = (o, x, z) => ({ x: o.x + x * Math.cos(o.a) + z * Math.sin(o.a), z: o.z - x * Math.sin(o.a) + z * Math.cos(o.a) });
  // ---------- bares: la casa con más sitio delante, cerca del cruce ----------
  const W = 9.6, D = 5.4, NAMES = [['Bar La Plaza', 'Bar El Puerto'], ['Bar Casa Lola'], ['Bar Los Pinos']];
  roads.towns.forEach((T, k) => {
    const L = []; for (const h of village.houses) {
      const d = Math.hypot(h.x - T.x, h.z - T.z); if (d > T.r || h === village.tower || h.w > 11) continue; const c = local(h, 0, h.d / 2 + D / 2 + .1), hs = []; let ok = true, near = 99;
      for (const u of [-1, 0, 1]) for (const v of [-1, 0, 1]) { const p = local({ ...c, a: h.a }, u * W / 2, v * D / 2), n = roads.nearest(p.x, p.z, 18, {}); near = Math.min(near, n ? n.dist : 18); hs.push(terrain.h(p.x, p.z)); }
      if (near < HW + 3.3) ok = false; for (const o of village.houses) if (o !== h && Math.hypot(o.x - c.x, o.z - c.z) < o.R * .8 + 5.4) ok = false; const hi = Math.max(...hs), lo = Math.min(...hs); if (hi - h.y > .75 || hi - lo > 2) ok = false; if (ok) L.push({ h, c, y: Math.max(hi + .06, h.y + .22), s: d + near * 6 });
    }
    L.sort((a, b) => a.s - b.s); for (const name of NAMES[k]) { const b = L.find((o) => !bars.some((p) => Math.hypot(p.x - o.c.x, p.z - o.c.z) < 40)); if (b) bars.push({ x: b.c.x, z: b.c.z, y: b.y, a: b.h.a, name, k, h: b.h }); }
  });
  for (const b of bars) village.houses.push({ x: b.x, z: b.z, a: b.a, y: b.y, w: W + .3, d: D, R: 5.6, deck: true });      // sólido, sin vallas ni árboles encima
  const wood = 0x8a6a48, g = new GeoBuilder(), tables = [[-3.3, .9], [0, 1.15], [3.3, .9], [-1.7, -1.0], [1.7, -1.0]];
  g.box(W, 2.6, D, 0, -1.3, 0, 0x9d978c, .95, -4); g.box(W - .1, .04, D - .1, 0, .015, 0, 0xb9a184, .85, -3);
  for (const s of [1, -1]) { g.box(3.6, .46, .42, s * 2.95, .23, D / 2 - .25, wood, .85, -3); g.box(.42, .46, D - .7, s * (W / 2 - .25), .23, -.1, wood, .85, -3); for (let i = 0; i < 9; i++) g.add(new THREE.IcosahedronGeometry(.24, 0), new THREE.Matrix4().makeRotationY(i * 1.3).setPosition(s * (1.35 + i * .4), .55, D / 2 - .25), i % 3 ? 0x3c5f2c : 0x4f7a35, .9); for (let i = 0; i < 10; i++) g.add(new THREE.IcosahedronGeometry(.23, 0), new THREE.Matrix4().makeRotationY(i).setPosition(s * (W / 2 - .25), .55, -D / 2 + .6 + i * .46), i % 4 ? 0x3c5f2c : 0xc23b4e, .9); }
  for (const [x, z] of tables) { g.add(new THREE.CylinderGeometry(.40, .40, .035, 14), new THREE.Matrix4().makeTranslation(x, .74, z), 0xd9d5cc, .35, .2); g.box(.06, .72, .06, x, .37, z, 0x33373b, .5, .8); g.box(.42, .03, .42, x, .03, z, 0x33373b, .5, .8); for (const [u, c] of [[-.12, 0xd99a2b], [.13, 0xc9d6da]]) g.add(new THREE.CylinderGeometry(.032, .027, .13, 7), new THREE.Matrix4().makeTranslation(x + u, .82, z + u * .8), c, .15);
    for (const s of [1, -1]) { const X = x + s * .72; g.box(.42, .04, .42, X, .45, z, 0xa8482f, .6); g.box(.04, .46, .42, X + s * .21, .68, z, 0xa8482f, .6); for (const [u, v] of [[.18, .18], [.18, -.18], [-.18, .18], [-.18, -.18]]) g.box(.03, .45, .03, X + u, .22, z + v, 0x2e3236, .5, .8); } }
  for (const [x, z] of [tables[0], tables[2]]) { g.box(.05, 2.5, .05, x, 1.25, z, 0xe8e2d4, .6); g.add(new THREE.ConeGeometry(1.45, .5, 8, 1, true), new THREE.Matrix4().makeRotationY(.39).setPosition(x, 2.45, z), 0xf0e9da, .9); }
  // fachada: puerta, dos cristaleras, toldo a rayas y luces colgadas
  const F = -D / 2 - .1; for (const s of [1, -1]) { g.box(2.3, 1.75, .10, s * 2.25, 1.35, F + .10, 0x4b2d18, .6, -3); g.box(2.1, 1.55, .06, s * 2.25, 1.35, F + .15, 0x2a2016, .1, -7); g.box(.06, 1.55, .08, s * 2.25, 1.35, F + .17, 0x4b2d18, .6); } g.box(1.15, 2.2, .10, 0, 1.1, F + .12, 0x5b2016, .55, -3); g.box(.8, 1.2, .06, 0, 1.45, F + .17, 0x2a2016, .1, -7);
  for (let i = 0; i < 14; i++) g.box(.52, .03, 1.5, (i - 6.5) * .52, 2.72, F + .75, i % 2 ? 0xf3efe4 : 0xa81f2b, .9, 0, 0, .28); for (let i = 0; i < 14; i++) g.box(.52, .2, .02, (i - 6.5) * .52, 2.42, F + 1.47, i % 2 ? 0xf3efe4 : 0xa81f2b, .9);
  for (const s of [1, -1]) g.box(.07, 3, .07, s * (W / 2 - .25), 1.5, D / 2 - .25, 0x3a2c1e, .8, -3); const bulb = (a, b) => { for (let i = 0; i <= 11; i++) { const t = i / 11, y = lerp(a[1], b[1], t) - Math.sin(t * Math.PI) * .45, x = lerp(a[0], b[0], t), z = lerp(a[2], b[2], t); g.add(new THREE.OctahedronGeometry(.055), new THREE.Matrix4().makeTranslation(x, y - .06, z), 0xffe6b0, .3, -6); if (i) { const v = (i - 1) / 11, X = lerp(a[0], b[0], v), Y = lerp(a[1], b[1], v) - Math.sin(v * Math.PI) * .45, Z = lerp(a[2], b[2], v), l = Math.hypot(x - X, y - Y, z - Z); g.add(new THREE.BoxGeometry(.012, .012, l), new THREE.Matrix4().lookAt(new THREE.Vector3(X, Y, Z), new THREE.Vector3(x, y, z), new THREE.Vector3(0, 1, 0)).setPosition((x + X) / 2, (y + Y) / 2, (z + Z) / 2), 0x15171a, .9); } } };
  const P = W / 2 - .25; bulb([-P, 3, D / 2 - .25], [P, 3, D / 2 - .25]); bulb([-P, 3, D / 2 - .25], [-2, 3.1, F + .1]); bulb([P, 3, D / 2 - .25], [2, 3.1, F + .1]);
  const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), Y = new THREE.Vector3(0, 1, 0), O = new THREE.Vector3(1, 1, 1), V = new THREE.Vector3(), place = (o, y) => M.compose(V.set(o.x, y, o.z), Q.setFromAxisAngle(Y, o.a), O);
  const bg = g.build(); for (const b of bars) { const m = new THREE.InstancedMesh(bg, village.mat, 1); m.setMatrixAt(0, place(b, b.y)); m.computeBoundingSphere(); m.castShadow = m.receiveShadow = true; scene.add(m); props.push(m); }
  const warm = new THREE.InstancedMesh(new THREE.PlaneGeometry(W * 1.5, D * 1.9).rotateX(-Math.PI / 2), lightPool(village.glow, 0xffa04a, 9, { polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }), bars.length); bars.forEach((b, i) => warm.setMatrixAt(i, place(b, b.y + .06))); warm.computeBoundingSphere(); scene.add(warm);      // la luz del bar sobre la terraza

  // ---------- carteles: entrada y salida de cada pueblo y rótulo de los bares, todo en una textura y una malla ----------
  const txt = [...roads.towns.map((t) => t.name), ...bars.map((b) => b.name)], tex = canvasTex(1024, 1024, (x) => { x.textAlign = 'center'; x.textBaseline = 'middle'; const fit = (t, c, y) => { let z = 88; x.font = `700 ${z}px "Barlow Condensed", Arial`; while (x.measureText(t).width > 440) x.font = `700 ${z -= 2}px "Barlow Condensed", Arial`; x.fillText(t, c, y); };
    txt.forEach((t, i) => { const y = i * 128, town = i < roads.towns.length; x.fillStyle = town ? '#f4f3ee' : '#43160f'; x.fillRect(0, y, 1024, 128); x.lineWidth = 8; x.strokeStyle = town ? '#121212' : '#e9c77c'; for (const c of [0, 512]) x.strokeRect(c + 12, y + 10, 488, 108); x.fillStyle = town ? '#121212' : '#f6dfa4'; fit(t, 256, y + 67); fit(t, 768, y + 67); if (town) { x.strokeStyle = '#c3161c'; x.lineWidth = 12; x.beginPath(); x.moveTo(530, y + 108); x.lineTo(1006, y + 20); x.stroke(); } }); });
  const sp = [], sn = [], su = [], se = [], si = [], poles = new GeoBuilder(), panel = (o, y, w, h, row, half, glow) => { const s = Math.sin(o.a), c = Math.cos(o.a), b = sp.length / 3; for (const [u, v] of [[-1, 1], [1, 1], [-1, -1], [1, -1]]) { sp.push(o.x + u * w / 2 * c, y + v * h / 2, o.z - u * w / 2 * s); sn.push(s, 0, c); su.push(half * .5 + (u + 1) * .25 * .98 + .005, 1 - (row + (1 - v) / 2 * .98 + .01) / 8); se.push(glow); } si.push(b, b + 2, b + 1, b + 1, b + 2, b + 3); };
  roads.towns.forEach((T, k) => { for (const { e, dir } of T.n.edges) for (const d of [-1, 1]) {      // d: -1 entrando, 1 saliendo
    const s = clamp(T.r + (d > 0 ? 1 : -4), 0, e.len), at = dir > 0 ? s : e.len - s; if (roads.tunnel(e, at, 4)) continue; const go = d * dir, o = roads.at(e, at, {}), l = HW + 2.6, x = o.x - o.tz * go * l, z = o.z + o.tx * go * l, y = terrain.h(x, z), p = { x, z, a: Math.atan2(-o.tx * go, -o.tz * go) };
    panel({ ...p, x: x + Math.sin(p.a) * .06, z: z + Math.cos(p.a) * .06 }, y + 1.75, 2.0, .5, k, d > 0 ? 1 : 0, .04); poles.box(2.0, .5, .03, x, y + 1.75, z, 0x8b8f93, .5, .7, p.a); for (const u of [-.8, .8]) { const w = local(p, u, -.05); poles.box(.06, 2.6, .06, w.x, y + .72, w.z, 0x8b8f93, .5, .7, p.a); } } });
  bars.forEach((b, i) => { const o = local(b, 0, F + .16); panel({ ...o, a: b.a }, b.y + 3.12, 2.6, .62, roads.towns.length + i, 0, 1); });
  const sg = new THREE.BufferGeometry(); for (const [k, a, n] of [['position', sp, 3], ['normal', sn, 3], ['uv', su, 2], ['aE', se, 1]]) sg.setAttribute(k, new THREE.Float32BufferAttribute(a, n)); sg.setIndex(si);
  const signs = new THREE.Mesh(sg, patch(new THREE.MeshStandardMaterial({ map: tex, roughness: .5 }), 'carteles', { vpars: 'attribute float aE; varying float vE;', vert: [['#include <begin_vertex>', '#include <begin_vertex>\nvE = aE;']], fpars: 'varying float vE; uniform float uNight;', frag: [['#include <emissivemap_fragment>', 'totalEmissiveRadiance += diffuseColor.rgb * mix(.04, 2.4 * uNight, step(.5, vE));']] })), pm = new THREE.Mesh(poles.build(), vertexMat()); for (const m of [signs, pm]) { m.matrixAutoUpdate = false; scene.add(m); props.push(m); }

  // ---------- gente ----------
  const pick = (a) => a[r() * a.length | 0], base = person();
  const walkers = (t, n) => { for (let i = 0, k = 0; i < n && k < n * 8; k++) { const { e, dir } = t.T.n.edges[k % t.T.n.edges.length], s = 24 + r() * Math.min(150, t.T.r - 40), g2 = r() < .5 ? 1 : -1; if (roads.tunnel(e, dir > 0 ? s : e.len - s, 30)) continue; i++; t.folk.push({ mode: 1, e, dir, s, lat: g2 * (HW + 2.55 + r() * .35), go: r() < .5 ? 1 : -1, v: WALK * (.8 + r() * .4), ph: r() * 6, ox: 0, oz: 0, wait: 0, max: Math.min(200, t.T.r - 12) }); } };
  towns.forEach((t, k) => {
    const many = q.folk; for (const b of bars.filter((o) => o.k === k)) {
      tables.forEach(([x, z], i) => { for (const s of [1, -1]) { if (r() > (many > .8 ? .86 : .6)) continue; const o = local(b, x + s * .70, z); t.folk.push({ mode: 2, x: o.x, y: b.y, z: o.z, a: b.a - s * Math.PI / 2, g: r() < .7 ? 1 : .25 }); } });
      for (const [x, z, a] of [[.5, -2.0, 2.6], [-.45, -1.85, -.4]]) { const o = local(b, x, z); t.folk.push({ mode: 0, x: o.x, y: b.y, z: o.z, a: b.a + a, g: .9 }); }
    }
    // corrillos junto a las casas
    let c = 0; for (const h of village.houses) { if (c >= (k ? 2 : 4) * many + 1 || h.deck || r() > .4 || Math.hypot(h.x - t.T.x, h.z - t.T.z) > t.T.r * .7) continue; const o = local(h, (r() - .5) * 4, h.d / 2 + 2.6), y = terrain.h(o.x, o.z), n = roads.nearest(o.x, o.z, 12, {}); if ((n && n.dist < HW + 2.2) || village.houses.some((p) => p !== h && Math.hypot(p.x - o.x, p.z - o.z) < p.R + 1) || Math.abs(y - h.y) > 2) continue; c++; const m = 2 + (r() * 2 | 0); for (let i = 0; i < m; i++) { const a = i / m * 6.28 + r(); t.folk.push({ mode: 0, x: o.x + Math.sin(a) * .62, z: o.z + Math.cos(a) * .62, a: a + Math.PI, g: r(), ox: 0, oz: 0, free: true }); } }
    walkers(t, Math.round((k ? 9 : 20) * many));
    const F = t.folk, n = F.length, m = crowd(scene, base, F.map((f) => [pick(SHIRT), pick(LEGS), pick(HAIR), pick(SKIN)])), S = m.S; t.S = S; t.mesh = m;
    F.forEach((f, i) => { f.k = .93 + r() * .11; S.setXYZW(i, f.mode, f.ph || 0, r(), f.g ?? .1); if (f.free) f.y = terrain.h(f.x, f.z); });
    F.forEach((f, i) => put(t, f, i));
  });
  function put(t, f, i) {      // coloca a uno
    if (f.mode === 1) { const s = f.dir > 0 ? f.s : f.e.len - f.s, o = roads.at(f.e, s, _o), g2 = f.dir * f.go; f.x = o.x + o.tz * f.lat + f.ox; f.z = o.z - o.tx * f.lat + f.oz; f.y = terrain.h(f.x, f.z); f.a = f.run > 0 ? f.ra : Math.atan2(o.tx * g2, o.tz * g2); }
    const y = f.y, px = f.mode === 1 ? f.x : f.x + (f.ox || 0), pz = f.mode === 1 ? f.z : f.z + (f.oz || 0); t.mesh.setMatrixAt(i, M.compose(V.set(px, y, pz), Q.setFromAxisAngle(Y, f.a), _s.setScalar(f.k)));
  }
  let bell = 20;
  return {
    towns, bars, props, meshes: towns.map((t) => t.mesh), here: null, bell: false,
    // P: coche {x, z, h, v}. Nadie se queda delante: quien esté en la trayectoria se aparta
    update(dt, P, C) {
      this.here = null; this.bell = false; warm.visible = G.uNight.value > .2; warm.material.uniforms.k.value = G.uNight.value; const sh = Math.sin(P.h), ch = Math.cos(P.h), sp = Math.hypot(P.v.x, P.v.z), vx = sp > 1 ? P.v.x / sp : sh, vz = sp > 1 ? P.v.z / sp : ch;
      for (const t of towns) {
        const d = Math.hypot(C.x - t.T.x, C.z - t.T.z); if (d < t.T.r + 40) this.here = t; t.mesh.visible = d < t.T.r + FAR; if (!t.mesh.visible) continue; let ch2 = false;
        t.folk.forEach((f, i) => {
          if (f.mode === 2 || (f.mode === 0 && !f.free)) return; const X = f.mode === 1 ? f.x : f.x + f.ox, Z = f.mode === 1 ? f.z : f.z + f.oz, dx = X - P.x, dz = Z - P.z; if (dx * dx + dz * dz > 3600 && f.mode === 0) return;
          const al = dx * vx + dz * vz, side = dx * vz - dz * vx, danger = al > -4 && al < 6 + sp * 1.1 && Math.abs(side) < 1.9 && Math.hypot(dx, dz) < 45, rest = Math.exp(-dt * .5);
          if (danger) { const u = Math.sign(side || 1), w = Math.max(5, sp * .35) * dt, lx = dx * ch - dz * sh, lz = dx * sh + dz * ch, inb = Math.abs(lz) < 2.7 && Math.abs(lx) < 1.35, jump = inb ? 1.4 - Math.abs(lx) : 0, su = Math.sign(lx || 1); f.ox += vz * u * w + ch * su * jump; f.oz += -vx * u * w - sh * su * jump; f.run = .5; f.ra = Math.atan2(vz * u, -vx * u); }
          else if (f.run > 0) f.run -= dt; else { f.ox *= rest; f.oz *= rest; }
          if (f.mode === 1) { if (f.run > 0) f.ph += dt * 13; else if (f.wait > 0) f.wait -= dt; else { f.s += f.go * f.v * dt; f.ph += dt * f.v * 4.4; if (f.s > f.max || f.s < 22) { f.s = clamp(f.s, 22, f.max); f.go *= -1; } if (r() < dt * .012) f.wait = 3 + r() * 6; } t.S.setXYZW(i, f.run > 0 || f.wait <= 0 ? 1 : 0, f.ph, t.S.getZ(i), .1); put(t, f, i); ch2 = true; }
          else if (f.run > 0 || Math.abs(f.ox) + Math.abs(f.oz) > .02) { t.S.setX(i, f.run > 0 ? 1 : 0); t.S.setY(i, t.S.getY(i) + dt * 12); put(t, f, i); ch2 = true; }
        });
        if (ch2) t.mesh.instanceMatrix.needsUpdate = t.S.needsUpdate = true;
      }
      if (this.here && (bell -= dt) < 0) { bell = 150; this.bell = true; }
    },
  };
}
let mat, depth; const _o = {}, _s = new THREE.Vector3();
