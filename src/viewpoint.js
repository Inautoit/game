import * as THREE from 'three';
import { GeoBuilder, patch, canvasTex, rng, clamp } from './util.js';
import { HW } from './roads.js';

// Apartadero de cada mirador: murete de piedra que sigue el borde, banco y cartel con el nombre.
export function buildViewpoints(scene, roads, terrain, A) {
  const r = rng(63), wall = new GeoBuilder(), wood = new GeoBuilder(), P = (v, u, l) => { const o = roads.at(v.e, v.s + u, {}); return { x: o.x + o.tz * v.g * l, z: o.z - o.tx * v.g * l, y: o.y - o.bank * v.g * HW, a: Math.atan2(o.tx, o.tz) }; };
  for (const v of roads.views) {
    for (let c = 0; c < 3; c++) for (let u = -15.5 + (c & 1) * .35; u < 15.5;) {      // tres hiladas a matajunta y losas de remate
      const L = c < 2 ? .5 + r() * .5 : 1.1 + r() * .3, n = Math.min(15.6, u + L), a = P(v, u, HW + roads.lay(v, u) - .3), b = P(v, n, HW + roads.lay(v, n) - .3), dx = b.x - a.x, dz = b.z - a.z, d = Math.hypot(dx, dz), s = .95 + r() * .6, col = new THREE.Color(s * (1 + r() * .08), s, s * (.92 + r() * .08));
      wall.box(c < 2 ? .40 + r() * .05 : .52, c < 2 ? .285 : .09, d - .016, (a.x + b.x) / 2, (a.y + b.y) / 2 + [.12, .41, .60][c], (a.z + b.z) / 2, col, .95, 0, Math.atan2(dx, dz), -Math.atan2(b.y - a.y, d), (r() - .5) * .02); u = n;
    }
    for (let u = -15.5; u < 15.5; u++) { const a = P(v, u, HW + roads.lay(v, u) - .3), b = P(v, u + 1, HW + roads.lay(v, u + 1) - .3), dx = b.x - a.x, dz = b.z - a.z, d = Math.hypot(dx, dz); wall.box(.34, .56, d + .06, (a.x + b.x) / 2, (a.y + b.y) / 2 + .27, (a.z + b.z) / 2, 0x3a3834, .95, 0, Math.atan2(dx, dz), -Math.atan2(b.y - a.y, d)); }      // núcleo: entre las piedras no pasa luz
    const b = P(v, 9.5, HW + 6.9), m = (g, lx, y, lz, w, h, d, c, q = .8, k = 0) => { const s = Math.sin(b.a), t = Math.cos(b.a); g.box(w, h, d, b.x + lx * t + lz * s, b.y + y, b.z - lx * s + lz * t, c, q, 0, b.a, 0, k); };
    for (const z of [-.7, .7]) m(wall, 0, .21, z, .42, .42, .14, 0xb8b4aa); for (let i = 0; i < 4; i++) m(wood, -.18 + i * .12, .45, 0, .105, .045, 1.9, 0x9a6b42);                // banco
    // cartel con el nombre, de cara a la carretera
    const q = P(v, -10, HW + 7.1), f = q.a - v.g * Math.PI / 2, s = Math.sin(f), t = Math.cos(f); for (const k of [-.72, .72]) wood.box(.1, 1.75, .1, q.x + t * k, q.y + .75, q.z - s * k, 0x6e4a2e, .9, 0, f);
    const pl = new THREE.Mesh(new THREE.BoxGeometry(1.7, .62, .05), [0, 1, 2, 3, 4, 5].map((i) => i === 4 ? new THREE.MeshStandardMaterial({ roughness: .6, map: canvasTex(1024, 374, (x, W, H) => { x.fillStyle = '#4a3020'; x.fillRect(0, 0, W, H); x.strokeStyle = '#efe6d2'; x.lineWidth = 10; x.strokeRect(20, 20, W - 40, H - 40); x.fillStyle = '#efe6d2'; x.textAlign = 'center'; let z = 150; x.font = `700 ${z}px "Barlow Condensed", Arial`; while (x.measureText(v.name).width > W - 110) x.font = `700 ${z -= 6}px "Barlow Condensed", Arial`; x.fillText(v.name, W / 2, 190); x.font = '500 84px "Barlow Condensed", Arial'; x.fillText(`Mirador · ${Math.round(q.y + 900).toLocaleString('es-ES')} m`, W / 2, 305); }) }) : WOOD));
    pl.position.set(q.x + s * .08, q.y + 1.3, q.z + t * .08); pl.rotation.y = f; pl.castShadow = pl.receiveShadow = true; pl.updateMatrix(); pl.matrixAutoUpdate = false; scene.add(pl);
  }
  const tri = (layer, gain) => patch(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .95 }), 'stone' + layer, { uniforms: { tD: { value: A.ground } }, vpars: 'varying vec3 vL, vNl;', vert: [['#include <begin_vertex>', '#include <begin_vertex>\nvL = position; vNl = normal;']], fpars: 'precision highp sampler2DArray; uniform sampler2DArray tD; varying vec3 vL, vNl;',
    frag: [['#include <color_fragment>', `vec3 w = pow(abs(normalize(vNl)), vec3(3.)); w /= w.x + w.y + w.z; diffuseColor.rgb = vColor * (texture(tD, vec3(vL.zy * .5, ${layer}.)).rgb * w.x + texture(tD, vec3(vL.xz * .5, ${layer}.)).rgb * w.y + texture(tD, vec3(vL.xy * .5, ${layer}.)).rgb * w.z) * ${gain};`]] });
  for (const [g, m] of [[wall, tri(2, '1.25')], [wood, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .8 })]]) { const o = new THREE.Mesh(g.build(), m); o.castShadow = o.receiveShadow = true; o.frustumCulled = false; o.matrixAutoUpdate = false; scene.add(o); }
}
const WOOD = new THREE.MeshStandardMaterial({ color: 0x4a3020, roughness: .9 });

// Árboles que taparían el horizonte desde un mirador
export function blocksView(roads, terrain, x, z) {
  for (const v of roads.views) { const dx = x - v.x, dz = z - v.z, d = Math.hypot(dx, dz); if (d > 170) continue; const o = v.o ||= roads.at(v.e, v.s, {}), c = (dx * o.tz * v.g - dz * o.tx * v.g) / (d || 1); if ((c > .3 || d < 22) && terrain.h(x, z) + 15 > v.y + 2 + d * .035) return true; }
  return false;
}

// Dónde se deja el coche y desde dónde se mira. d: hacia qué lado de la carretera queda la cámara
export function pose(roads, v) {
  const at = (u, l) => { const o = roads.at(v.e, v.s + u, {}); return { x: o.x + o.tz * v.g * l, z: o.z - o.tx * v.g * l, y: o.y, tx: o.tx, tz: o.tz }; }, c = at(-1.5 * v.d, HW + 4.1), e = at(5.7 * v.d, 2.2), o = at(0, 0), out = Math.atan2(o.tz * v.g, -o.tx * v.g), along = Math.atan2(o.tx * v.d, o.tz * v.d);
  const turn = Math.atan2(Math.sin(out - along), Math.cos(out - along)), toCar = Math.atan2(c.x - e.x, c.z - e.z), off = Math.atan2(Math.sin(toCar - out), Math.cos(toCar - out));
  return { x: c.x, z: c.z, h: along + turn * .32, ex: e.x, ey: e.y + 1.4, ez: e.z, out: out + off * .35, look: out + off * .72 };
}
