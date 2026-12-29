import * as THREE from 'three';

// ---------- números ----------
export const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
export const lerp = (a, b, t) => a + (b - a) * t;
export const sstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
export function rng(seed) { return () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; }; }

const P = new Uint8Array(512);
{ const r = rng(77), p = [...Array(256).keys()]; for (let i = 255; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [p[i], p[j]] = [p[j], p[i]]; } for (let i = 0; i < 512; i++) P[i] = p[i & 255]; }
export function noise(x, y) {                       // ruido de valor suave, 0..1
  const i = Math.floor(x), j = Math.floor(y); let u = x - i, v = y - j; u = u * u * (3 - 2 * u); v = v * v * (3 - 2 * v);
  const a = P[(i & 255) + P[j & 255]], b = P[((i + 1) & 255) + P[j & 255]], c = P[(i & 255) + P[(j + 1) & 255]], d = P[((i + 1) & 255) + P[(j + 1) & 255]];
  return (a + (b - a) * u + (c - a + (a - b - c + d) * u) * v) / 255;
}
export const fbm = (x, y) => noise(x, y) * .55 + noise(x * 2.1 + 9, y * 2.1 + 4) * .3 + noise(x * 4.3 + 3, y * 4.3 + 8) * .15;

export const FX = { ultra: false };      // calidad Ultra: la fija main.js antes de construir nada
// ---------- uniformes compartidos por todos los materiales ----------
export const G = {
  uTime: { value: 0 }, uSunDir: { value: new THREE.Vector3(0, 1, 0) }, uFogSun: { value: new THREE.Color(1, .9, .7) },
  uNight: { value: 0 }, uOpen: { value: 1 }, uLamp: { value: new THREE.Color(0, 0, 0) }, uWet: { value: 0 }, uRing: { value: Array.from({ length: 6 }, () => new THREE.Vector4(0, 0, -99, 0)) }, uAmb: { value: new THREE.Color() }, uAmbG: { value: new THREE.Color() }, uProbe: { value: null }, uProbeK: { value: 0 },
};

// Niebla atmosférica: densidad que baja con la altura y se tiñe hacia el sol.
THREE.ShaderChunk.fog_pars_vertex = `#ifdef USE_FOG
varying vec3 vFogW;
#endif`;
THREE.ShaderChunk.fog_vertex = `#ifdef USE_FOG
vFogW = transpose(mat3(viewMatrix)) * mvPosition.xyz;
#endif`;
THREE.ShaderChunk.fog_pars_fragment = `#ifdef USE_FOG
uniform vec3 fogColor, uFogSun, uSunDir; uniform float fogDensity; varying vec3 vFogW;
vec3 applyFog(vec3 c) {
  float d = length(vFogW); vec3 v = vFogW / d; const float b = 1. / 420.;
  float k = v.y * b; k = abs(k) < 1e-5 ? 1e-5 : k;
  float a = fogDensity * exp(-max(cameraPosition.y - 60., 0.) * b) * (1. - exp(-clamp(d * k, -20., 20.))) / k;
  float s = pow(max(dot(v, uSunDir), 0.), 5.);
  return mix(c, mix(fogColor, uFogSun, s * .7), 1. - exp(-a));
}
#endif`;
THREE.ShaderChunk.fog_fragment = `#ifdef USE_FOG
gl_FragColor.rgb = applyFog(gl_FragColor.rgb);
#endif`;
// Interior de los túneles: gOpen apaga sol y cielo; gLamp es la luz de las luminarias. Los coches (CAR_OPEN) usan la del jugador.
THREE.ShaderChunk.common += `
float gOpen = 1.; vec3 gLamp = vec3(0.);
#ifdef CAR_OPEN
uniform float uOpen; uniform vec3 uLamp;
#endif`;
THREE.ShaderChunk.clipping_planes_fragment += `
#ifdef CAR_OPEN
gOpen = uOpen; gLamp = uLamp;
#endif`;
THREE.ShaderChunk.lights_fragment_begin = THREE.ShaderChunk.lights_fragment_begin.replace('getDirectionalLightInfo( directionalLight, directLight );', 'getDirectionalLightInfo( directionalLight, directLight ); directLight.color *= gOpen;');
THREE.ShaderChunk.lights_fragment_maps = THREE.ShaderChunk.lights_fragment_maps.replace('iblIrradiance += getIBLIrradiance( geometryNormal );', 'iblIrradiance += getIBLIrradiance( geometryNormal ) * gOpen + gLamp;').replace('radiance += getIBLRadiance( geometryViewDir, geometryNormal, material.roughness );', 'radiance += getIBLRadiance( geometryViewDir, geometryNormal, material.roughness ) * gOpen + gLamp * .12;');
// Tope de luz por píxel: un valor infinito o no numérico en un solo punto se extendería con el brillo por media pantalla
THREE.ShaderChunk.opaque_fragment = `for (int i = 0; i < 3; i++) if (isnan(outgoingLight[i]) || isinf(outgoingLight[i])) outgoingLight[i] = 0.;
outgoingLight = clamp(outgoingLight, 0., 24.);
` + THREE.ShaderChunk.opaque_fragment;
THREE.Material.prototype.onBeforeCompile = function (s) { Object.assign(s.uniforms, G); };

// Los materiales Lambert ignoran el mapa de entorno: esta es su luz ambiental.
export const AMBIENT = ['#include <emissivemap_fragment>', 'totalEmissiveRadiance += diffuseColor.rgb * mix(uAmbG, uAmb, .5 + .5 * (transpose(mat3(viewMatrix)) * normal).y);'];
export const AMB_PARS = 'uniform vec3 uAmb, uAmbG;';

// Reflejo del entorno real: sustituye el cielo genérico por la sonda que viaja con el coche.
export const PROBE_PARS = '#define CAR_OPEN\nuniform highp samplerCube uProbe; uniform float uProbeK;';
export const PROBE = ['#include <lights_fragment_maps>', `#include <lights_fragment_maps>
  if (uProbeK > .5) { float ml = log2(float(textureSize(uProbe, 0).x));
    radiance = textureLod(uProbe, inverseTransformDirection(reflect(-geometryViewDir, geometryNormal), viewMatrix), min(ml, sqrt(material.roughness) * ml * .95)).rgb * envMapIntensity;
    #ifdef USE_CLEARCOAT
    clearcoatRadiance = textureLod(uProbe, inverseTransformDirection(reflect(-geometryViewDir, geometryClearcoatNormal), viewMatrix), .3).rgb * envMapIntensity;
    #endif
  }`];

// Parchea un material estándar. rep: [[texto, sustituto], ...] para cada etapa.
export function patch(mat, key, { uniforms = {}, vert = [], frag = [], vpars = '', fpars = '' }) {
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, G, uniforms);
    const app = (src, list) => list.reduce((t, [a, b]) => { if (!t.includes(a)) console.warn('patch', key, a); return t.replace(a, b); }, src);
    s.vertexShader = vpars + '\n' + app(s.vertexShader, vert);
    s.fragmentShader = fpars + '\n' + app(s.fragmentShader, frag);
  };
  mat.customProgramCacheKey = () => key;
  return mat;
}

// ---------- geometría ----------
export class GeoBuilder {                           // acumula triángulos con color y material por vértice
  constructor() { this.p = []; this.n = []; this.c = []; this.m = []; this.i = []; }
  add(geo, matrix, color = 0xffffff, rough = .8, metal = 0) {
    const g = geo.clone(); if (matrix) g.applyMatrix4(matrix);
    const o = this.p.length / 3, col = new THREE.Color(color), P = g.attributes.position, N = g.attributes.normal;
    for (let k = 0; k < P.count; k++) { this.p.push(P.getX(k), P.getY(k), P.getZ(k)); this.n.push(N.getX(k), N.getY(k), N.getZ(k)); this.c.push(col.r, col.g, col.b); this.m.push(rough, metal); }
    if (g.index) for (const v of g.index.array) this.i.push(v + o); else for (let k = 0; k < P.count; k++) this.i.push(k + o);
    return this;
  }
  box(w, h, d, x, y, z, color, rough, metal, ry = 0, rx = 0, rz = 0) {
    return this.add(new THREE.BoxGeometry(w, h, d), new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ')).setPosition(x, y, z), color, rough, metal);
  }
  build() {
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3)); g.setAttribute('aRM', new THREE.Float32BufferAttribute(this.m, 2)); g.setIndex(this.i); return g;
  }
}
// Material único para piezas hechas con GeoBuilder: rugosidad y metal salen del vértice.
export function vertexMat({ car, ...opts } = {}) {                    // car: se oscurece con el coche del jugador al entrar en un túnel
  return patch(new THREE.MeshStandardMaterial({ vertexColors: true, ...opts }), car ? 'vertexMatCar' : 'vertexMat', {
    vpars: 'attribute vec2 aRM; varying vec2 vRM;', vert: [['#include <begin_vertex>', '#include <begin_vertex>\nvRM = aRM;']],
    fpars: (car ? '#define CAR_OPEN\n' : '') + 'varying vec2 vRM;', frag: [['#include <roughnessmap_fragment>', 'float roughnessFactor = vRM.x;'], ['#include <metalnessmap_fragment>', 'float metalnessFactor = vRM.y;']],
  });
}
export function canvasTex(w, h, draw, srgb = true) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}
