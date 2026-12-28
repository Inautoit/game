import { clamp, noise } from './util.js';
// Lo que hace que el asfalto no sea un cristal: parches, juntas, socavones y ondulación. El dibujo de la carretera (GLSL) y la suspensión (JS)
// salen de la misma cuenta, con números enteros para que coincidan al milímetro: lo que se ve es lo que se nota.
const CELL = 16, SLAB = 7;                                           // un defecto como mucho cada 16 m; losas de hormigón de 7 m en los túneles
const rd = (n, k) => { let x = Math.imul(n * 8 + k + 1, 0x9E3779B1) >>> 0; x = Math.imul(x ^ x >>> 15, 0x85EBCA6B) >>> 0; x = Math.imul(x ^ x >>> 13, 0xC2B2AE35) >>> 0; return ((x ^ x >>> 16) & 0xffff) / 65536; };
const ramp = (d, w) => clamp(.5 - d / w, 0, 1);                      // la goma redondea los cantos: unos centímetros de rampa
// Altura (m) en el punto s, lat del tramo
export function bump(s, lat, tun, fade) {
  let h = (noise(s * .055, 3.5) - .5) * .026 + (noise(s * .17 + lat * .11, 9.5 + lat * .22) - .5) * .015 + (noise(s * .6, 20 + lat * .8) - .5) * .005;
  if (tun) return h * .5 - .007 * ramp(Math.abs(s - Math.round(s / SLAB) * SLAB) - .05, .07);
  const n = Math.floor(s / CELL), t = rd(n, 0); if (t > .74 || fade < .5) return h;
  const u = s - n * CELL - 5 - rd(n, 1) * 6, a = rd(n, 2), g = rd(n, 3) < .5 ? -1 : 1, b = rd(n, 4);
  if (t < .3) h += (rd(n, 5) < .6 ? .011 : -.009) * ramp(Math.max(Math.abs(u) - .8 - a * 2.4, Math.abs(lat - g * 1.75) - .55 - b * .95), .1);
  else if (t < .64) { if (a < .5 || lat * g > 0) h += (b < .5 ? .010 : -.012) * ramp(Math.abs(u - lat * (rd(n, 5) - .5) * .3) - .06, .09); }
  else h -= .032 * ramp(Math.hypot(u, lat - g * (1.72 + (b < .5 ? -.78 : .78))) - .2 - a * .1, .14);
  return h;
}
// Fuera del asfalto: 1 grava del arcén, 2 campo
export const rough = (x, z, kind) => kind === 1 ? (noise(x * 2.3, z * 2.3) - .5) * .030 + (noise(x * .7, z * .7) - .5) * .03 : (noise(x * 1.5, z * 1.5) - .5) * .05 + (noise(x * .45, z * .45) - .5) * .09;

export const BUMPS = `float rd(int n, int k) { uint x = uint(n * 8 + k + 1) * 0x9E3779B1u; x = (x ^ (x >> 15)) * 0x85EBCA6Bu; x = (x ^ (x >> 13)) * 0xC2B2AE35u; return float((x ^ (x >> 16)) & 0xffffu) / 65536.; }
// x: brea de las juntas y los bordes, y: parche (tono en w), z: socavón
vec4 bumps(float s, float lat, float tun, float fade, float grit) {
  float aa = fwidth(s) + fwidth(lat) + .004; if (aa > .5) return vec4(0.);
  if (tun > .5) return vec4((1. - smoothstep(.02, .02 + aa, abs(s - floor(s / ${SLAB}. + .5) * ${SLAB}.))) * .7, 0., 0., 0.);
  int n = int(floor(s / ${CELL}.)); float t = rd(n, 0); if (t > .74 || fade < .5) return vec4(0.);
  float u = s - float(n) * ${CELL}. - 5. - rd(n, 1) * 6., a = rd(n, 2), g = rd(n, 3) < .5 ? -1. : 1., b = rd(n, 4);
  if (t < .3) { float d = max(abs(u) - .8 - a * 2.4, abs(lat - g * 1.75) - .55 - b * .95) + (grit - .3) * .05; return vec4((1. - smoothstep(.022, .022 + aa, abs(d))) * .8, 1. - smoothstep(-aa, aa, d), 0., rd(n, 5) < .6 ? .48 : 1.55); }
  if (t < .64) { if (a >= .5 && lat * g < 0.) return vec4(0.); float d = u - lat * (rd(n, 5) - .5) * .3 + .05 * sin(lat * 2.7 + b * 40.) + (grit - .3) * .16; return vec4(1. - smoothstep(.024, .024 + aa, abs(d)), 0., 0., 0.); }
  vec2 q = vec2(u, lat - g * (1.72 + (b < .5 ? -.78 : .78))); float w = atan(q.y, q.x) + b * 30., r = length(q) - .25 - a * .1 + .045 * sin(w * 3.) + .03 * sin(w * 7. + a * 9.) + (grit - .3) * .4; return vec4((1. - smoothstep(.0, .09, abs(r))) * .8, 0., 1. - smoothstep(-.03, aa, r), 0.);
}`;
