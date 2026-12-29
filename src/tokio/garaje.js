import * as THREE from 'three';
import { GeoBuilder, patch, clamp, G } from '../util.js';
import { GARAGE } from './ruta.js';

// Parking de cinco plantas con rampa recta en el centro: se entra por la calle, se sube planta a planta y arriba está la azotea.
// Coordenadas propias: u a lo largo (este), w a lo ancho (sur). La planta k tiene el suelo a k * H.
const { x: X0, z: Z0, hu: HU, hw: HV, H, n: N, ramp: RL, rw: RW } = GARAGE, DOOR = 5.2, COL = [-49.5, -36, -21.5, 21.5, 36, 49.5], CW = [-18.7, -9.9, 9.9, 18.7];
export const inGarage = (x, z, m = 0) => Math.abs(x - X0) < HU + m && Math.abs(z - Z0) < HV + m;
export const level = (y) => clamp(Math.floor((y + .9) / H), 0, N - 1);
// Altura del suelo para quien está a la altura y (del centro del coche)
export function floorAt(x, z, y = 0) { const u = x - X0, w = z - Z0; if (Math.abs(u) > HU + .4 || Math.abs(w) > HV + .4) return 0; const top = y + .9; if (Math.abs(w) < RW && Math.abs(u) < RL) { const t = (u + RL) / (2 * RL) * H; for (let k = N - 2; k >= 0; k--) if (k * H + t <= top) return k * H + t + .03; return t < 1 ? t + .03 : .03; } return clamp(Math.floor(top / H), 0, N - 1) * H + .03; }
// Luz de cada planta: blanco frío, cian, magenta, ámbar; la azotea queda al aire
export const LUZ = [[.95, 1, .92], [.55, .85, 1], [1, .45, .85], [1, .78, .48], [.8, .88, 1]];
// Obstáculos: [x, z, medio ancho, medio fondo, desde, hasta]
export const walls = (() => { const L = [], add = (u, w, a, b, y0 = -9, y1 = 99) => L.push([X0 + u, Z0 + w, a, b, y0, y1]); for (const g of [1, -1]) { add(g * (HU - .1), 0, .3, HV); add(g * (HU + DOOR) / 2, -HV + .1, (HU - DOOR) / 2, .3); add(-g * (HU + DOOR) / 2, HV - .1, (HU - DOOR) / 2, .3); add(0, g * (HV - .1), DOOR, .3, H - 1.2, 99); add(0, g * (RW + .25), RL, .22); } add(RL + .1, 0, .25, RW + .4, -9, H - 1.2); add(-RL - .1, 0, .25, RW + .4, (N - 1) * H - 1, 99); for (const u of COL) for (const w of CW) add(u, w, .34, .34, -9, (N - 1) * H - 1); return L; })();

export function buildGaraje(scene, tex) {
  const g = new GeoBuilder(), group = new THREE.Group(), con = 0x8b8c8a, B = (w, h, d, u, y, v, c = con, kind = 0, rz = 0) => g.box(w, h, d, X0 + u, y, Z0 + v, c, .7, kind, 0, 0, rz);      // kind: 0 hormigón, 1 suelo, 2 columna, 3 muro pintado
  B(HU * 2, .3, HV * 2, 0, -.12, 0, 0x55585a, 1);
  for (let k = 1; k < N; k++) { const y = k * H - .17; for (const s of [1, -1]) { B(HU - RL, .4, HV * 2, s * (HU + RL) / 2, y, 0, 0x55585a, 1); B(RL * 2, .4, HV - RW, 0, y, s * (HV + RW) / 2, 0x55585a, 1); } }
  for (let k = 0; k < N - 1; k++) { const L = Math.hypot(2 * RL, H), a = Math.atan2(H, 2 * RL); B(L + .3, .3, RW * 2, 0, (k + .5) * H - .12, 0, 0x55585a, 1, a); for (const s of [1, -1]) B(L, 1, .35, 0, (k + .5) * H + .5, s * (RW + .22), 0xb9bab6, 3, a); }
  for (let k = 0; k < N; k++) { const y = k * H; for (const s of [1, -1]) { B(.35, 1.15, HV * 2, s * HU, y + .55, 0, 0xb9bab6, 3); if (k) B(HU * 2, 1.15, .35, 0, y + .55, s * HV, 0xb9bab6, 3); else B(HU - DOOR, 3.8, .35, (HU + DOOR) / 2, 1.9, s * HV, 0xb9bab6, 3), B(HU - DOOR, 3.8, .35, -(HU + DOOR) / 2, 1.9, s * HV, 0xb9bab6, 3); if (k) B(RL * 2, .95, .3, 0, y + .47, s * (RW + .24), 0xb9bab6, 3); } if (k < N - 1) for (const u of COL) for (const w of CW) B(.66, H - .2, .66, u, y + H / 2, w, 0xb4b4b0, 2); }
  B(.3, 2.6, RW * 2, RL + .1, 1.3, 0, 0xb9bab6, 3); B(.3, 1, RW * 2 + .8, -RL - .1, (N - 1) * H + .5, 0, 0xb9bab6, 3);
  // lamas de la fachada y casetas de escalera en la azotea
  for (let k = 1; k < N; k++) for (const s of [1, -1]) for (let u = -HU + 2; u < HU; u += 3.1) B(.10, 1.9, .3, u, k * H - 1.35 - .3, s * (HV + .1), 0x3c4146, 0);
  for (const s of [1, -1]) B(6, 3.2, 5, s * (HU - 3.4), (N - 1) * H + 1.6, s * (HV - 2.9), 0xb9bab6, 0);
  for (const s of [1, -1]) { B(DOOR * 2, .28, .28, 0, 2.75, s * (HV + .5), 0xe8b90c, 0); B(DOOR * 2 + .8, 1, .4, 0, H - .55, s * HV, 0xb9bab6, 0); }
  const F = (v) => Number.isInteger(v) ? v + '.' : '' + v;
  const mat = patch(new THREE.MeshStandardMaterial({ vertexColors: true }), 'garaje', {
    uniforms: { tA: { value: tex.asphalt } }, vpars: 'attribute vec2 aRM; varying float vKd; varying vec3 vW, vNw;', vert: [['#include <begin_vertex>', '#include <begin_vertex>\nvKd = aRM.y; vW = position; vNw = normal;']],
    fpars: `uniform sampler2D tA; uniform float uNight, uProbeK, uTime; uniform highp samplerCube uProbe; varying float vKd; varying vec3 vW, vNw; vec3 gE; float gR;
      const vec3 LZ[5] = vec3[5](${LUZ.map((c) => `vec3(${c.map((v) => v.toFixed(2))})`)});
      float gb(float d, float w) { float a = fwidth(d) + .004; return 1. - smoothstep(w, w + a, abs(d)); }
      float hexa(vec2 p) { p.x *= 1.1547; p.y += mod(floor(p.x), 2.) * .5; p = abs(fract(p) - .5); return abs(max(p.x * 1.5 + p.y, p.y * 2.) - 1.); }`,
    frag: [['#include <color_fragment>', `#include <color_fragment>
      vec3 p = vW - vec3(${F(X0)}, 0., ${F(Z0)}); float yy = p.y + (vNw.y > .5 ? .25 : vNw.y < -.5 ? -.25 : 0.), k = clamp(floor(yy / ${F(H)}), 0., 4.), h = p.y - k * ${F(H)}, roof = step(3.5, k), inn = step(abs(p.x), ${F(HU)} - .01) * step(abs(p.z), ${F(HV)} - .01); gOpen = mix(1., roof, inn); gE = vec3(0.); gR = .85; vec3 lz = LZ[int(k)];
      float n1 = texture(tA, p.xz * .07 + p.y * .11).g, n2 = texture(tA, (abs(vNw.y) > .5 ? p.xz : vec2(p.x + p.z, p.y)) * .31).g; diffuseColor.rgb *= .72 + .7 * n1 * (.5 + n2);
      { float du = mod(p.x, 7.2) - 3.6, a = 0.; for (int i = -1; i < 2; i++) { float d = du + float(i) * 7.2, dh = h - 3.5, dw = abs(p.z) - 14.2; a += 1. / (1.6 + d * d * .10 + dh * dh * .16 + dw * dw * .05); } gLamp = lz * (a * 1.5 + .6) * inn * (1. - roof) * (.8 + .4 * uNight); if (roof > .5) { vec2 q = vec2(mod(p.x + 14., 28.) - 14., abs(p.z) - 14.); gLamp = vec3(.86, .94, 1.) * 26. / (8. + dot(q, q) * .16) * uNight * inn; } }
      if (vKd > .5 && vKd < 1.5 && vNw.y > .5) { float au = abs(p.x), aw = abs(p.z), rampa = step(aw, ${F(RW)}) * step(au, ${F(RL)} + .2), ln = 0.; diffuseColor.rgb *= mix(vec3(.62, .66, .64), vec3(.8), roof);
        float slot = gb(mod(p.x, 2.9) - 1.45, .05); ln = max(ln, slot * step(19.2, aw) * step(au, 46.5)); ln = max(ln, slot * step(4.6, aw) * step(aw, 9.7) * step(au, 16.2)); ln = max(ln, gb(aw - 19.2, .05) * step(au, 46.5)); ln = max(ln, gb(aw - 14.4, .06) * step(.5, fract(p.x / 4.)) * step(au, 46.)); if (rampa > .5) { ln = gb(p.z, .06); diffuseColor.rgb *= .75 + .25 * step(.5, fract(p.x * 1.4)); }
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.72, .72, .66), ln * .85); gR = mix(.24 + .3 * n2, .7, max(ln, roof)); diffuseColor.rgb *= 1. - .35 * smoothstep(.3, .5, n1) * (1. - ln); }
      else if (vNw.y < -.5) { diffuseColor.rgb *= 1.1; float tb = gb(mod(p.x, 7.2) - 3.6, .75) * gb(abs(p.z) - 14.2, .07) * inn; gE = lz * tb * 3.; gLamp = lz * (.45 + .9 * exp(-abs(abs(p.z) - 14.2) * .35)) * inn;
        // techo de leds en hexágonos sobre los coches estrella
        if (k > .5 && k < 2.5 && inn > .5) { float zn = step(29.5, abs(p.x)) * step(abs(p.x), 46.) * step(abs(p.z), 8.4), hx = 1. - smoothstep(.03, .03 + fwidth(p.x) * 1.4 + .01, hexa(p.xz * .36)); vec3 hc = k < 1.5 ? vec3(.8, .95, 1.) : mix(vec3(1., .25, .8), vec3(.3, .6, 1.), .5 + .5 * sin(p.x * .3 + uTime * .7)); gE += hc * hx * zn * 4.5; } }
      else if (vKd > 1.5 && vKd < 2.5) { float b = step(h, 1.1); diffuseColor.rgb = mix(diffuseColor.rgb, mix(vec3(.02), vec3(.75, .52, .02), step(.5, fract((h + p.x + p.z) * 2.2))), b * .92); float nb = step(1.45, h) * step(h, 2.3); diffuseColor.rgb = mix(diffuseColor.rgb, lz * lz * .55, nb); }
      else if (vKd > 2.5) { float b = gb(h - .62, .10); diffuseColor.rgb = mix(diffuseColor.rgb, lz * lz * .6, b); if (k > .5 && k < 3.5) gE += lz * gb(h - 1.05, .025) * 1.6 * uNight; }
      gE += lz * (1. - inn) * exp(-abs(h - 3.4) * 1.3) * .10 * uNight * step(k, 3.5);`],
      ['#include <roughnessmap_fragment>', 'float roughnessFactor = gR;'], ['#include <metalnessmap_fragment>', 'float metalnessFactor = 0.;'], ['#include <emissivemap_fragment>', 'totalEmissiveRadiance += gE;'],
      ['#include <lights_fragment_maps>', `#include <lights_fragment_maps>
        if (uProbeK > .5 && vNw.y > .5 && inn > .5) { float ml = log2(float(textureSize(uProbe, 0).x)); vec3 rv = inverseTransformDirection(reflect(-geometryViewDir, geometryNormal), viewMatrix); radiance = mix(radiance, textureLod(uProbe, rv, min(ml, sqrt(material.roughness) * ml * .75)).rgb, .55 * (1. - roof)); }`]] });
  const m = new THREE.Mesh(g.build(), mat); m.castShadow = m.receiveShadow = true; m.matrixAutoUpdate = false; group.add(m);
  // rótulo grande con la P, por las cuatro caras
  const c = document.createElement('canvas'); c.width = 512; c.height = 256; const x = c.getContext('2d'); x.fillStyle = '#0a3fae'; x.fillRect(0, 0, 512, 256); x.strokeStyle = '#fff'; x.lineWidth = 10; x.strokeRect(12, 12, 488, 232); x.fillStyle = '#fff'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.font = '900 220px Arial'; x.fillText('P', 128, 138); x.font = '900 104px Arial'; x.fillText('24h', 346, 92); x.fillStyle = '#7dff6a'; x.font = '900 62px Arial'; x.fillText('ABIERTO'.length ? 'OPEN' : '', 346, 184); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  const sm = new THREE.InstancedMesh(new THREE.PlaneGeometry(9, 4.5), new THREE.MeshBasicMaterial({ map: t, color: 0xdddddd }), 4), M = new THREE.Matrix4(); [[14, HV + .5, 0], [-14, -HV - .5, Math.PI], [HU + .5, 0, Math.PI / 2], [-HU - .5, 0, -Math.PI / 2]].forEach(([a, b, r], i) => sm.setMatrixAt(i, M.makeRotationY(r).setPosition(X0 + (i < 2 ? a : a), N * H - .6, Z0 + b))); sm.computeBoundingSphere(); group.add(sm); scene.add(group);
  return { group, mesh: m };
}
