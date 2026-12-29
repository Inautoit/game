import * as THREE from 'three';
import { G, FX, rng, noise, fbm, vertexMat } from './util.js';
import { ROOM } from './ultra.js';

// Materiales PBR generados por código: cada capa guarda normal (rg), tono (b) y rugosidad (a).
const N = 256, T = 6.2831853;
function layers() {
  const out = new Uint8Array(N * N * 4 * 4), per = (x, y, f) => { const u = x / N, v = y / N, a = noise(u * f, v * f), b = noise((u - 1) * f + 64, v * f), c = noise(u * f, (v - 1) * f + 64), d = noise((u - 1) * f + 64, (v - 1) * f + 64); return (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v; };
  const r = rng(5), stones = []; { const rows = 6; for (let j = 0; j < rows; j++) { const n = 3 + (r() * 2 | 0), cut = [...Array(n)].map((_, i) => (i + (r() - .5) * .5) / n).map((x) => (x + 1) % 1).sort((a, b) => a - b); stones.push({ y0: j / rows, y1: (j + 1) / rows, cut, tone: cut.map(() => r()) }); } }
  const plank = [...Array(12)].map(() => r()), tile = [...Array(97)].map(() => r());
  const F = [
    (x, y) => { const h = per(x, y, 9) * .5 + per(x, y, 30) * .35 + per(x, y, 70) * .3; return [h * 1.1, .86 + per(x, y, 5) * .22, .9]; },                                                      // revoco
    (x, y) => { const p = y / N * 10, i = Math.floor(p), f = p - i, e = Math.min(f, 1 - f), g = noise(x / N * 5 + i * 9, y * .55) * .6 + noise(x / N * 14 + i * 5, y * 1.3) * .4, sm = x < 24 ? x / 24 : 1, gg = g * sm + .5 * (1 - sm); return [Math.min(1, e * 9) * 2 + gg * .55, (.62 + plank[i] * .4) * (.72 + gg * .5) * (e < .05 ? .45 : 1), .62 + gg * .25]; },   // tablas
    (x, y) => { const u = x / N, v = y / N, s = stones[Math.min(5, v * 6 | 0)]; let k = 0, d = 1; s.cut.forEach((c, i) => { let q = u - c; q -= Math.floor(q); const nx = s.cut[(i + 1) % s.cut.length]; let w = nx - c; if (w <= 0) w += 1; if (q < w) { k = i; d = Math.min(q, w - q); } }); d = Math.min(d, (v - s.y0) * .9, (s.y1 - v) * .9) * N; const n = per(x, y, 14), m = Math.min(1, Math.max(0, (d + n * 5 - 4) / 7)); return [m * 3.2 + n * 1.5 * m + per(x, y, 50) * .4, m ? .55 + .45 * m * (.55 + s.tone[k] * .75) * (.8 + n * .4) : .72, .95 - m * .2]; },   // mampostería
    (x, y) => { const v = y / N * 6, j = Math.floor(v), f = v - j, u = x / N * 8 + (j % 2) * .5, i = Math.floor(u) % 8, g = u - Math.floor(u), e = Math.min(g, 1 - g), t = tile[(i + j * 13) % 97]; return [(1 - f) * 2.6 + Math.min(1, e * 14) * 1.2 + t * .5 + per(x, y, 40) * .3, (.6 + t * .6) * (e < .05 || f > .93 ? .5 : 1), .6 + t * .3]; },   // tejas de madera
  ];
  F.forEach((f, l) => { const H = new Float32Array(N * N), C = new Float32Array(N * N * 2); for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const [h, c, q] = f(x, y), i = y * N + x; H[i] = h; C[i * 2] = c; C[i * 2 + 1] = q; }
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const i = y * N + x, dx = H[y * N + (x + 1) % N] - H[y * N + (x + N - 1) % N], dy = H[((y + 1) % N) * N + x] - H[((y + N - 1) % N) * N + x], o = (l * N * N + i) * 4; out[o] = Math.max(0, Math.min(255, 128 - dx * 80)); out[o + 1] = Math.max(0, Math.min(255, 128 - dy * 80)); out[o + 2] = Math.min(255, C[i * 2] * 160); out[o + 3] = Math.min(255, C[i * 2 + 1] * 255); } });
  const t = new THREE.DataArrayTexture(out, N, N, 4); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 8; t.needsUpdate = true; return t;
}
// El canal de metal del vértice elige el material cuando es negativo: -1 cristal, -2 revoco, -3 madera, -4 piedra, -5 tejado, -6 luminaria, -7 cristalera de bar (siempre encendida de noche).
let cached;
export function buildMat() {
  if (cached) return cached; const m = cached = vertexMat({ side: THREE.DoubleSide }), old = m.onBeforeCompile, tex = layers();
  const put = (s, a, b) => { if (!s.includes(a)) console.warn('casa', a); return s.replace(a, b); };
  m.onBeforeCompile = (s) => {
    old(s); s.uniforms.tS = { value: tex }; let v = s.vertexShader, f = s.fragmentShader;
    v = put(v, 'varying vec2 vRM;', 'varying vec2 vRM; varying vec3 vWh, vO, vOn;'); v = put(v, 'vRM = aRM;', 'vRM = aRM; vO = position; vOn = normal; vWh = vec3(instanceMatrix[3].xz * .37 + floor(position.xy / vec2(3., 2.7)) + floor(position.z / 3.), 0.);');
    f = put(f, 'varying vec2 vRM;', 'precision highp sampler2DArray; uniform sampler2DArray tS; uniform float uNight, uTime; varying vec2 vRM; varying vec3 vWh, vO, vOn; vec4 sf; vec2 sU; float sK;');
    f = put(f, '#include <color_fragment>', `#include <color_fragment>
      sK = floor(-vRM.y + .5); vec3 an = abs(vOn); sU = an.y > .6 ? vO.xz : an.x > an.z ? vO.zy : vO.xy; float la = sK - 2.;
      if (sK > 4.5) sU = vec2(vO.z, -abs(vO.x) * 1.2) * .42; else if (sK > 3.5) sU *= .5; else if (sK > 2.5) sU *= .5; else sU *= .45;
      sf = sK > 1.5 && sK < 5.5 ? texture(tS, vec3(sU, la)) : vec4(.5, .5, .625, 1.);
      diffuseColor.rgb *= sf.b * 1.6; if (sK > 1.5 && sK < 2.5) diffuseColor.rgb *= mix(vec3(.70, .66, .58), vec3(1.), smoothstep(-.2, 2.2, vO.y + (sf.b - .6) * 3.));`);
    f = put(f, 'float roughnessFactor = vRM.x;', 'float roughnessFactor = sK > 1.5 && sK < 5.5 ? sf.a : vRM.x;');
    f = put(f, 'float metalnessFactor = vRM.y;', 'float metalnessFactor = max(vRM.y, 0.); if (sK == 1. || sK == 7.) { metalnessFactor = .7; diffuseColor.rgb = vec3(.42, .47, .52); roughnessFactor = .06; }');
    f = put(f, '#include <normal_fragment_maps>', `if (sK > 1.5 && sK < 5.5) { vec3 q0 = dFdx(-vViewPosition), q1 = dFdy(-vViewPosition); vec2 s0 = dFdx(sU), s1 = dFdy(sU); vec3 a1 = cross(q1, normal), a0 = cross(normal, q0), Tt = a1 * s0.x + a0 * s1.x, Bt = a1 * s0.y + a0 * s1.y; float dd = max(dot(Tt, Tt), dot(Bt, Bt)), sc = dd == 0. ? 0. : inversesqrt(dd); vec2 nq = (sf.rg * 2. - 1.) * 1.1; normal = normalize(normal + (Tt * nq.x + Bt * nq.y) * sc * faceDirection); }`);
    f = put(f, '#include <emissivemap_fragment>', `if (sK == 1.) { float id = fract(sin(floor(vWh.x) * 12.9 + floor(vWh.y) * 7.7) * 4375.5); float who = fract(id * 57.3 + floor(uTime / 70. + id * 9.) * .381), tv = step(.90, fract(id * 23.)), lz = fract((vO.y - .6) / 2.7), lamp = .45 + .75 * exp(-pow((lz - .72) * 5., 2.));      // cada cierto rato alguien apaga una luz y otro la enciende
        vec3 lc = mix(mix(vec3(1., .50, .17), vec3(1., .74, .42), fract(id * 7.)), vec3(.32, .52, 1.) * (.5 + .5 * sin(floor(uTime * 5. + id * 40.) * 2.4)), tv); totalEmissiveRadiance += lc * pow(uNight, 1.3) * 2.1 * step(.32, who) * lamp; }
      if (sK > 6.5) totalEmissiveRadiance += vec3(1., .62, .27) * (.05 + 1.7 * uNight) * (.55 + .45 * step(.12, fract(vO.x * 1.3))) * smoothstep(.2, 1.6, vO.y);
      else if (sK > 5.5) totalEmissiveRadiance += vec3(1., .72, .36) * uNight * 6.;`);
    if (FX.ultra) {      // cristal con habitación detrás y reflejo del entorno; revoco, madera y piedra con más grano de cerca
      v = put(v, 'varying vec3 vWh, vO, vOn;', 'varying vec3 vWh, vO, vOn, vL; flat varying vec4 vI;'); v = put(v, 'vOn = normal;', 'vOn = normal; { vec3 X = normalize(instanceMatrix[0].xyz), Y = normalize(instanceMatrix[1].xyz), Z = normalize(instanceMatrix[2].xyz), w = (modelMatrix * instanceMatrix * vec4(position, 1.)).xyz - cameraPosition; vL = vec3(dot(w, X), dot(w, Y), dot(w, Z)); vI = vec4(X.x, X.z, fract(instanceMatrix[3].xz * .137)); }');
      f = put(f, 'varying vec3 vWh, vO, vOn;', `varying vec3 vWh, vO, vOn, vL; flat varying vec4 vI; uniform highp samplerCube uProbe; uniform float uProbeK; uniform vec3 uAmb; ${ROOM} vec3 uE; float uG;`); f = put(f, 'sf = sK > 1.5', 'uG = step(1.9, vColor.r) * float(sK == 1.); uE = vec3(0.); sf = sK > 1.5');
      f = put(f, 'diffuseColor.rgb *= sf.b * 1.6;', 'if (sK > 1.5 && sK < 5.5) { float cl = 1. - smoothstep(14., 60., length(vViewPosition)); vec4 s2 = texture(tS, vec3(sU * (sK > 2.5 && sK < 3.5 ? 2.3 : 4.1) + .37, sK == 3. ? 1. : 0.)), s3 = texture(tS, vec3(sU * .13, 0.)); sf.rg += (s2.rg - .5) * .55 * cl; sf.b *= mix(1., s2.b * 1.6, .45 * cl) * mix(.82, 1.12, clamp((s3.b - .45) * 3., 0., 1.)); } diffuseColor.rgb *= sf.b * 1.6;');
      f = put(f, 'metalnessFactor = .7; diffuseColor.rgb = vec3(.42, .47, .52); roughnessFactor = .06; }', 'metalnessFactor = .7; diffuseColor.rgb = vec3(.42, .47, .52); roughnessFactor = .06; if (uG > .5) { metalnessFactor = 0.; diffuseColor.rgb = vec3(.012); } }');
      f = put(f, 'if (sK == 1.) { float id', `if (uG > .5) { vec2 w = vec2((vColor.r - 2.) * .92, vColor.g * 1.12); vec3 N = vOn, T = abs(N.z) > .5 ? vec3(sign(N.z), 0., 0.) : vec3(0., 0., -sign(N.x)), L = normalize(vL), vw = vec3(dot(L, T), L.y, max(-dot(L, N), .03)); float wi = floor(vColor.b * 100. + .5); vec2 sd = vI.zw * 91. + wi * .57; float id = rh(sd), who = fract(id * 57.3 + floor(uTime / 70. + id * 9.) * .381), on = step(.32, who), tv = step(.90, fract(id * 23.));
        vec3 r = room(w + vec2(1.05, .82), vec2(3.1, 2.5), 3.8, vw, sd, 0.), lc = mix(vec3(1., .60, .28), vec3(1., .78, .50), fract(id * 7.)); float g = w.x / .92, ap = .30 + .22 * fract(id * 13.), fd = .72 + .28 * sin(w.x * 70. + sin(w.y * 3.) * .8), vis = step(1. - ap, abs(g - .5) * 2.), low = step(w.y, .34) * step(.4, fract(id * 31.)); vec3 cc = mix(vec3(.88, .84, .76), mix(vec3(.62, .22, .18), vec3(.30, .42, .34), fract(id * 5.)), step(.5, fract(id * 3.))) * fd;
        vec3 day = uAmb * .5 * (1. - uNight), ni = lc * pow(uNight, 1.3) * on * 1.5; uE = r * (day * .55 + ni); uE = mix(uE, vec3(.9) * fd * (day * .9 + ni * .6), low * .75); uE = mix(uE, cc * (day * 1.2 + ni * .55), vis); uE += r * vec3(.3, .5, 1.) * tv * uNight * (.4 + .3 * sin(floor(uTime * 5. + id * 40.) * 2.4)); totalEmissiveRadiance += uE; }
      else if (sK == 1.) { float id`);
      f = put(f, '#include <opaque_fragment>', `if (uG > .5) { vec3 L = normalize(vL), N = normalize(vOn + vec3(rh(vec2(floor(vColor.b * 100. + .5), 1.)) - .5, rh(vec2(floor(vColor.b * 100. + .5), 2.)) - .5, rh(vec2(floor(vColor.b * 100. + .5), 3.)) - .5) * .03), q = reflect(L, N), w = vec3(q.x * vI.x - q.z * vI.y, q.y, q.x * vI.y + q.z * vI.x); float fr = .045 + .955 * pow(1. - clamp(-dot(L, N), 0., 1.), 5.); vec3 c = uProbeK > .5 ? min(textureLod(uProbe, w, 1.).rgb, vec3(6.)) : uAmb; outgoingLight = mix(outgoingLight, c, clamp(fr * 1.7 + .07, 0., 1.)); }
      #include <opaque_fragment>`);
    }
    s.vertexShader = v; s.fragmentShader = f;
  };
  m.customProgramCacheKey = () => FX.ultra ? 'houseU' : 'house'; return m;
}
// Charco de luz que ilumina lo que hay debajo: multiplica el color del suelo en vez de pintarle encima.
export function lightPool(map, color, gain, opts) {
  return new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.DstColorFactor, blendDst: THREE.OneFactor, ...opts, uniforms: { t: { value: map }, c: { value: new THREE.Color(color).multiplyScalar(gain) }, k: { value: 1 } },
    vertexShader: 'varying vec2 u; void main() { u = uv; gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.); }', fragmentShader: 'uniform sampler2D t; uniform vec3 c; uniform float k; varying vec2 u; void main() { float a = texture2D(t, u).a; gl_FragColor = vec4(c * a * k, 0.); }' });
}
