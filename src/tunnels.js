import * as THREE from 'three';
import { patch, canvasTex, G, clamp } from './util.js';

export const TW = 4.95;                                             // semiancho interior

export const GAP = 9;                                               // separación entre luminarias
export const HUES = [[.80, .93, 1], [1, .56, .20]];                 // blanca y anaranjada
// Luz de las luminarias (dos filas) más la claridad que entra por la boca. s: metros de tramo, dp: distancia a la boca
export const TLAMP = `uniform vec3 uAmb;
vec3 tunLamp(float s, float lat, float h, float dp, float hue) {
  float a = 0., q = mod(s, ${GAP}.) - ${GAP / 2}; for (int i = -1; i < 2; i++) { float d = q + float(i) * ${GAP}., b = .55 + d * d * .26 + (h - 5.1) * (h - 5.1) * .16; a += 1. / (b + (lat - 2.6) * (lat - 2.6) * .22) + 1. / (b + (lat + 2.6) * (lat + 2.6) * .22); }
  return mix(vec3(${HUES[0]}), vec3(${HUES[1]}), hue) * (a * 1.15 + .12) + uAmb * (2.6 * exp(-max(dp, 0.) * .16) + .5 * exp(-max(dp, 0.) * .04)); }`;

// Sección del hueco: acera, hastial recto y bóveda
const SEC = (() => { const p = [[3.82, -.12], [3.82, .16], [TW, .16], [TW, 1.4], [TW, 2.75]]; for (let i = 1; i <= 8; i++) { const a = i / 8 * Math.PI / 2; p.push([Math.cos(a) * TW, 2.75 + Math.sin(a) * 3]); } return p; })();

export function buildTunnels(scene, roads, A) {
  const pos = [], nor = [], al = [], ak = [], idx = [], lamps = [], group = new THREE.Group(); scene.add(group); const o = {}, v = new THREE.Vector3(), M = new THREE.Matrix4(), X = new THREE.Vector3(), Y = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3();
  const mat = patch(new THREE.MeshStandardMaterial({ roughness: .8, side: THREE.DoubleSide }), 'tunnel', {
    uniforms: { tA: { value: A.asphalt }, tG: { value: A.ground } }, vpars: 'attribute vec4 aL; attribute vec2 aK; centroid varying vec4 vL; centroid varying vec2 vK;', vert: [['#include <begin_vertex>', '#include <begin_vertex>\nvL = aL; vK = aK;']],
    fpars: `precision highp sampler2DArray; uniform sampler2D tA; uniform sampler2DArray tG; centroid varying vec4 vL; centroid varying vec2 vK; float tR; vec3 tE; ${TLAMP}
      float ln(float x, float w) { float a = fwidth(x) + .001; return 1. - smoothstep(w, w + a, abs(x)); }
      vec3 stone(vec2 p, vec2 b) { float row = floor(p.y / b.y); p.x += mod(row, 2.) * b.x * .5; vec2 f = abs(fract(p / b) - .5) * b; float m = max(ln(b.x * .5 - f.x, .018), ln(b.y * .5 - f.y, .018)), h = fract(sin(dot(vec2(floor(p.x / b.x), row), vec2(12.9, 78.2))) * 43758.5); vec3 r = texture(tG, vec3(p * .22, 2.)).rgb; return mix((r * .75 + .10) * (.75 + .45 * h) * vec3(1.02, 1., .95), vec3(.13), m * .75); }`,
    frag: [['#include <map_fragment>', `float s = vL.x, h = vL.z, kd = vK.x; tE = vec3(0.); tR = .85; vec3 c; float n1 = texture(tA, vec2(s * .043, vL.y * .06 + h * .05)).g, n2 = texture(tA, vec2(s * .31, h * .035)).g, n3 = texture(tA, vec2(s, h + vL.y) * .4).g;
        if (kd < .5) {                                              // interior
          gOpen = 0.; gLamp = tunLamp(s, vL.y, h, vL.w, vK.y);
          vec3 con = vec3(.40, .395, .38) * (.55 + 1.1 * n1) * (.72 + .7 * n3); con *= 1. - .4 * smoothstep(.34, .52, n2); con *= 1. - .55 * ln(mod(s, 4.5) - 2.25, .02);
          vec3 pan = vec3(.62, .62, .58) * (.72 + .5 * n1); pan *= 1. - .35 * max(ln(mod(s, 1.5) - .75, .008), ln(mod(h - .16, .85) - .42, .008)); pan *= mix(.42, 1., smoothstep(.1, 1.5, h + n2 * .9)); pan = mix(pan, mix(vec3(.05, .16, .34), vec3(.42, .07, .04), vK.y), ln(h - 2.55, .11));
          float w = smoothstep(2.74, 2.78, h); c = mix(pan, con, w); tR = mix(.38, .92, w); if (h < .17) { c = vec3(.30) * (.6 + 1. * n3); if (abs(vL.y) < 3.9) c = mix(vec3(.55, .42, .06), vec3(.08), step(.5, fract(s * .5))); }
        } else if (kd < 1.5) c = stone(vL.yz, vec2(1.15, .52));      // muro de la boca
        else if (kd < 2.5) { c = vec3(.46, .45, .42) * (.6 + 1. * n3); c *= 1. - .4 * smoothstep(.30, .5, n1); }      // arco de hormigón
        else { gOpen = 0.; gLamp = tunLamp(s, vL.y, min(h, 4.2), vL.w, vK.y); if (kd < 3.5) { c = vec3(.35, .36, .37); tR = .45; } else if (kd < 4.5) { c = vec3(.01, .3, .1); tE = vec3(.03, .9, .30) * 1.1; } else { c = vec3(.8, .22, .02); tE = vec3(.5, .12, .01); } }
        diffuseColor.rgb = c;`], ['#include <roughnessmap_fragment>', 'float roughnessFactor = tR;'], ['#include <emissivemap_fragment>', 'totalEmissiveRadiance += tE;']] });
  const put = (geo, m, l, kd, hue) => { const g = geo.index ? geo : geo, b = pos.length / 3, P = g.attributes.position, N = g.attributes.normal, nm = new THREE.Matrix3().getNormalMatrix(m); for (let i = 0; i < P.count; i++) { v.fromBufferAttribute(P, i); const q = l(v); v.applyMatrix4(m); pos.push(v.x, v.y, v.z); v.fromBufferAttribute(N, i).applyMatrix3(nm).normalize(); nor.push(v.x, v.y, v.z); al.push(...q); ak.push(kd, hue); } if (g.index) for (const i of g.index.array) idx.push(i + b); else for (let i = 0; i < P.count; i++) idx.push(i + b); };
  const flush = (cast) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('aL', new THREE.Float32BufferAttribute(al, 4)); g.setAttribute('aK', new THREE.Float32BufferAttribute(ak, 2)); g.setIndex(idx.slice()); const m = new THREE.Mesh(g, mat); m.castShadow = cast; m.receiveShadow = true; m.matrixAutoUpdate = false; group.add(m); for (const a of [pos, nor, al, ak, idx]) a.length = 0; };
  const frame = (s, e, dir = 1) => { roads.at(e, s, o); Z.set(o.tx * dir, 0, o.tz * dir).normalize(); X.crossVectors(Y, Z); return M.makeBasis(X, Y, Z).setPosition(o.x, o.y, o.z); };      // X es la izquierda de la marcha
  const RING = [...SEC.map(([l, h]) => [l, h]), ...SEC.slice(0, -1).reverse().map(([l, h]) => [-l, h])], K = RING.length;
  for (const t of roads.tunnels) {
    const e = t.e, n = Math.ceil(t.L / 2), dp = (s) => Math.max(0, Math.min(s - t.a, t.b - s));
    for (let i = 0; i <= n; i++) {
      const s = t.a + t.L * i / n; roads.at(e, s, o); const l = Math.hypot(o.tx, o.tz), lx = o.tz / l, lz = -o.tx / l, b = pos.length / 3 - i * 0;
      RING.forEach(([a, h], k) => { const p = RING[Math.max(0, k - 1)], q = RING[Math.min(K - 1, k + 1)], hd = k > 3 && k < K - 4; let nx = -(q[1] - p[1]), ny = q[0] - p[0]; if (!hd) { nx = Math.abs(a) > 3.9 ? 0 : -Math.sign(a); ny = nx ? 0 : 1; if (Math.abs(a) > 4 && h > .5) { nx = -Math.sign(a); ny = 0; } } else { const r = Math.hypot(nx, ny); nx /= r; ny /= r; if (nx * a + ny * (h - 2) > 0) { nx = -nx; ny = -ny; } }
        pos.push(o.x + lx * a, o.y + h - o.bank * clamp(a, -3.7, 3.7) * (h < .5 ? 1 : 0), o.z + lz * a); nor.push(lx * nx, ny, lz * nx); al.push(s, a, h, dp(s)); ak.push(0, t.hue); if (i < n && k < K - 1) idx.push(b + k, b + k + K, b + k + 1, b + k + 1, b + k + K, b + k + K + 1); });
    }
    const lay = (geo, s, kd) => { const m = frame(s, e); put(geo, m, (p) => [s + p.z, p.x, p.y, dp(s)], kd, t.hue); };
    for (let s = Math.ceil(t.a / GAP) * GAP + GAP / 2; s < t.b - 2; s += GAP) for (const g of [1, -1]) lamps.push([frame(s, e).clone().multiply(new THREE.Matrix4().makeTranslation(2.6 * g, 5.15, 0)), t.hue]);
    for (const g of [1, -1]) for (let s = t.a + 24; s < t.b - 15; s += 48) { lay(new THREE.BoxGeometry(.05, .3, .75).translate(g * (TW - .06), 1.15, 0), s, 4); if (t.L > 150) lay(new THREE.BoxGeometry(.22, 1, .6).translate(g * (TW - .12), 1.3, 0), s + 8, 5); }
    if (t.L > 150) for (let s = t.a + 45; s < t.b - 40; s += 85) for (const g of [1, -1]) { lay(new THREE.CylinderGeometry(.36, .36, 2.6, 14, 1, true).rotateX(Math.PI / 2).translate(g * .55, 5.02, 0), s, 3); lay(new THREE.BoxGeometry(.06, .5, .06).translate(g * .55, 5.5, 0), s, 3); }
    flush(true);
    for (const [s, d] of [[t.a, 1], [t.b, -1]]) {                   // bocas: muro de piedra, arco y rótulo
      const w = new THREE.Shape(), W = 11.5; w.moveTo(-W, -2); w.lineTo(-W, 6.6); w.lineTo(-7.2, 8.6); w.lineTo(-7.2, 9.7); w.lineTo(7.2, 9.7); w.lineTo(7.2, 8.6); w.lineTo(W, 6.6); w.lineTo(W, -2); w.closePath(); const hole = new THREE.Path(); hole.moveTo(-TW, -1.9); RING.slice(2, K - 2).reverse().forEach(([a, h]) => hole.lineTo(a, h)); hole.lineTo(TW, -1.9); hole.closePath(); w.holes.push(hole);
      const m = frame(s, e, d).clone(), loc = (p) => [p.z, p.x + p.z, p.y, 0]; put(new THREE.ExtrudeGeometry(w, { depth: 1, bevelEnabled: false }).translate(0, 0, -.9), m, loc, 1, 0); put(new THREE.BoxGeometry(15.2, .35, 1.4).translate(0, 9.85, -.5), m, loc, 2, 0);
      const arc = new THREE.Shape(), out = RING.slice(2, K - 2).map(([a, h]) => { const c = h > 2.75 ? Math.hypot(a / TW, (h - 2.75) / 3) : 1; return h > 2.75 ? [a * (1 + .62 / TW) / c, 2.75 + (h - 2.75) * (1 + .62 / 3) / c] : [a + Math.sign(a) * .62, h]; }); arc.moveTo(out[0][0], -2); out.forEach(([a, h]) => arc.lineTo(a, h)); arc.lineTo(out[out.length - 1][0], -2); arc.lineTo(-TW, -2); RING.slice(2, K - 2).reverse().forEach(([a, h]) => arc.lineTo(a, h)); arc.lineTo(TW, -2); arc.closePath(); put(new THREE.ExtrudeGeometry(arc, { depth: .5, bevelEnabled: false }).translate(0, 0, -1.35), m, loc, 2, 0);
      const pl = new THREE.Mesh(new THREE.PlaneGeometry(7, .95), new THREE.MeshStandardMaterial({ roughness: .5, map: canvasTex(896, 122, (x, w2, h2) => { x.fillStyle = '#23262a'; x.fillRect(0, 0, w2, h2); x.strokeStyle = '#d8d4c8'; x.lineWidth = 5; x.strokeRect(9, 9, w2 - 18, h2 - 18); x.fillStyle = '#ece8dc'; x.font = '600 58px "Barlow Condensed", Arial'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(`${t.name.toUpperCase()}  ·  ${Math.round(t.L)} m`, w2 / 2, h2 / 2 + 3, w2 - 60); }) })); pl.matrixAutoUpdate = false; pl.matrix.copy(m).multiply(new THREE.Matrix4().makeRotationY(Math.PI).setPosition(0, 7.95, -.93)); group.add(pl);
      flush(true);
    }
  }
  const lm = new THREE.InstancedMesh(new THREE.BoxGeometry(.34, .1, 1.7), new THREE.MeshBasicMaterial({ color: 0xffffff, fog: false }), lamps.length), c = new THREE.Color(); lamps.forEach(([m, h], i) => { lm.setMatrixAt(i, m); lm.setColorAt(i, c.setRGB(...HUES[h]).multiplyScalar(5)); }); lm.computeBoundingSphere(); group.add(lm);
  return group;
}

// Cuánto hay de túnel en un punto: {k: 0 fuera..1 dentro, tun, dp: metros hasta la boca más cercana}
export function inside(roads, x, z, y, out = {}) {
  out.k = 0; out.tun = null; out.dp = 0; const n = roads.nearest(x, z, 9, out.n ||= {}); if (!n) return out; const t = roads.tunnel(n.e, n.s, 6); if (!t || y > n.y + 7) return out;
  const m = Math.min(n.s - t.a, t.b - n.s); out.tun = t; out.dp = Math.max(0, m); out.k = clamp((m + 1.5) / 6, 0, 1); out.s = n.s; return out;
}
