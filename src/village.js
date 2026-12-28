import * as THREE from 'three';
import { GeoBuilder, rng, canvasTex } from './util.js';
import { HW } from './roads.js';
import { buildMat, lightPool } from './surfaces.js';

// Casas de montaña: zócalo de piedra, planta encalada, piso de madera y tejado a dos aguas.
function chalet(w, d, floors, wood) {
  const b = new GeoBuilder(), h = 2.7 * floors, r = rng(w * 100 + d), wall = 0xe9e3d6, tim = 0x5b3b22, roofC = 0x4a3a34, rise = w * .32;
  b.box(w + .3, 4.6, d + .3, 0, -1.6, 0, 0x8a857c, .95, -4); b.box(w, h, d, 0, .6 + h / 2, 0, wall, .9, -2);
  if (wood) b.box(w + .08, 2.6, d + .08, 0, .6 + h - 1.3, 0, tim, .85, -3);
  const g = new THREE.BufferGeometry(), y = .6 + h, q = w / 2, e = d / 2; g.setAttribute('position', new THREE.Float32BufferAttribute([-q, y, e, q, y, e, 0, y + rise, e, q, y, -e, -q, y, -e, 0, y + rise, -e], 3)); g.setIndex([0, 1, 2, 3, 4, 5]); g.computeVertexNormals(); b.add(g, null, wood ? tim : wall, .85, wood ? -3 : -2);
  const L = Math.hypot(q, rise), a = Math.atan2(rise, q); for (const s of [1, -1]) b.box(L + 1.15, .2, d + 1.9, s * (q / 2 + .33), y + rise / 2 - .16, 0, roofC, .82, -5, 0, 0, -s * a);
  b.box(.7, 1.9, .7, q * .45, y + rise * .9, -d * .2, 0x8f8a82, .95, -4); b.box(.86, .12, .86, q * .45, y + rise * .9 + .98, -d * .2, 0x555, .9);
  const win = (x, yy, z, ry) => { const c = Math.cos(ry), s = Math.sin(ry), P = (u, v) => [x + c * u + s * v, z - s * u + c * v]; let [px, pz] = P(0, .02); b.box(1.12, 1.32, .08, px, yy, pz, 0xf4f1ea, .6, 0, ry); [px, pz] = P(0, .05); b.box(.92, 1.12, .06, px, yy, pz, 0x1a2026, .08, -1, ry); [px, pz] = P(0, .07); b.box(.05, 1.12, .07, px, yy, pz, 0xf4f1ea, .6, 0, ry); for (const k of [-.86, .86]) { [px, pz] = P(k, .05); b.box(.5, 1.32, .06, px, yy, pz, wood ? 0x2f5a3c : 0x7a2e22, .7, 0, ry); } };
  for (let f = 0; f < floors; f++) { const yy = .6 + f * 2.7 + 1.45, nx = Math.floor(w / 3), nz = Math.floor(d / 3.2); for (let i = 0; i < nx; i++) for (const s of [0, 1]) if (!(f === 0 && s === 0 && i === (nx >> 1))) win(((i + .5) / nx - .5) * w, yy, (s ? -1 : 1) * (e + .04), s * Math.PI); for (let i = 0; i < nz; i++) for (const s of [1, -1]) win(s * (q + .04), yy, ((i + .5) / nz - .5) * d, s * Math.PI / 2); }
  b.box(1.1, 2.15, .12, ((Math.floor(w / 3) >> 1) + .5) / Math.floor(w / 3) * w - w / 2, .6 + 1.07, e + .05, 0x4b2d18, .6, -3);
  if (floors > 1) { b.box(w * .92, .12, 1.3, 0, .6 + 2.7 * (floors - 1) + .1, e + .6, tim, .8, -3); b.box(w * .92, .08, .08, 0, .6 + 2.7 * (floors - 1) + 1.1, e + 1.2, tim, .8, -3); for (let i = 0; i <= w * .92 / .32; i++) b.box(.09, .95, .035, -w * .46 + i * .32, .6 + 2.7 * (floors - 1) + .6, e + 1.2, 0x6b4729, .8, -3); b.box(w * .86, .2, .24, 0, .6 + 2.7 * (floors - 1) + .92, e + 1.32, 0xa3202c, .9); }
  return b.build();
}
function church() {
  const b = new GeoBuilder(), w = 9, d = 17; b.box(w, 8, d, 0, 2.6, 0, 0xece7da, .9, -2); b.box(w + .4, 4, d + .4, 0, -1.3, 0, 0x8a857c, .95, -4);
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-4.5, 6.6, 8.5, 4.5, 6.6, 8.5, 0, 11, 8.5, 4.5, 6.6, -8.5, -4.5, 6.6, -8.5, 0, 11, -8.5], 3)); g.setIndex([0, 1, 2, 3, 4, 5]); g.computeVertexNormals(); b.add(g, null, 0xece7da, .9, -2);
  for (const s of [1, -1]) b.box(7.1, .25, d + 1, s * 2.5, 8.75, 0, 0x3e3f44, .8, -5, 0, 0, -s * .774);
  b.box(4.6, 19, 4.6, 0, 7.5, 10, 0xe6e0d2, .9, -2); b.box(5, .4, 5, 0, 17.1, 10, 0x8a857c, .9, -4); b.add(new THREE.ConeGeometry(3.5, 10, 4), new THREE.Matrix4().makeRotationY(Math.PI / 4).setPosition(0, 22.2, 10), 0x35393f, .6, .3);
  for (const s of [0, 1, 2, 3]) { const a = s * Math.PI / 2, x = Math.sin(a) * 2.32, z = 10 + Math.cos(a) * 2.32; b.box(1.2, 2.2, .1, x, 14.6, z, 0x111417, .9, 0, a); b.add(new THREE.CylinderGeometry(.85, .85, .1, 24), new THREE.Matrix4().makeRotationX(Math.PI / 2).premultiply(new THREE.Matrix4().makeRotationY(a)).setPosition(x, 11.6, z), 0xf5f2e8, .6); }
  b.box(1.8, 3, .15, 0, .3, 12.33, 0x3d2413, .6, -3); for (const s of [1, -1]) for (let i = 0; i < 4; i++) b.box(.08, 3, 1, s * 4.52, 3.6, -6 + i * 3.8, 0x1a2026, .1, -1); return b.build();
}

export function buildVillage(scene, roads, terrain) {
  const kinds = [[chalet(9, 11, 2, true), 9, 11], [chalet(8, 9, 1, false), 8, 9], [chalet(10.5, 12, 3, true), 10.5, 12], [chalet(7.5, 10, 2, false), 7.5, 10]], lists = kinds.map(() => []), meshes = [], houses = [], lamps = [], r = rng(31), t = {};
  const free = (x, z, R) => { for (const h of houses) if (Math.hypot(h.x - x, h.z - z) < h.R + R + 2) return false; for (const [a, b] of [[0, 0], [R, 0], [-R, 0], [0, R], [0, -R], [R * .7, R * .7], [-R * .7, -R * .7], [R * .7, -R * .7], [-R * .7, R * .7]]) { const q = roads.nearest(x + a, z + b, 18, t); if (q && q.dist < HW + 3.2) return false; } return true; };
  const V = roads.nodes[0];
  for (const e of roads.edges) for (let i = 12; i < e.n - 12; i += 7) for (const g of [1, -1]) {
    const dv = Math.hypot(e.x[i] - V.x, e.z[i] - V.z), big = dv < 330, p = big ? .8 : (e.y[i] < 130 ? .035 : .006); if (r() > p) continue;
    const k = big && r() < .3 ? 2 : (r() * 4) | 0, [, w, d] = kinds[k], off = HW + 5 + d / 2 + r() * 5 + (big && r() < .35 ? 16 : 0), x = e.x[i] + e.tz[i] * g * off, z = e.z[i] - e.tx[i] * g * off, R = Math.hypot(w, d) / 2;
    if (terrain.slope(x, z) > .3 || terrain.h(x, z) < terrain.lake + 3 || !free(x, z, R * .85)) continue;
    const a = Math.atan2(-e.tz[i] * g, e.tx[i] * g) + (r() - .5) * .16; let y = 1e9, my = -1e9; for (const [u, v] of [[1, 1], [1, -1], [-1, 1], [-1, -1], [0, 0]]) { const h = terrain.h(x + u * w * .4, z + v * d * .4); y = Math.min(y, h); my = Math.max(my, h); } y = Math.max(y, my - 1.6);
    const h = { x, z, a, y, w: w + .3, d: d + .3, R }; houses.push(h); lists[k].push(h);
  }
  // Los otros dos pueblos, más pequeños y con su propio sorteo: el primero queda como estaba
  { const r = rng(77); for (const T of roads.towns.slice(1)) for (const { e, dir } of T.n.edges) for (let s = 24; s < T.r - 6; s += 13) for (const g of [1, -1]) {
    if (r() > .72) continue; const o = roads.at(e, dir > 0 ? s : e.len - s, {}); if (roads.tunnel(e, dir > 0 ? s : e.len - s, 20)) continue; const k = (r() * 4) | 0, [, w, d] = kinds[k], off = HW + 5 + d / 2 + r() * 4 + (r() < .3 ? 12 : 0), x = o.x + o.tz * g * off, z = o.z - o.tx * g * off, R = Math.hypot(w, d) / 2;
    if (terrain.slope(x, z) > .3 || terrain.h(x, z) < terrain.lake + 3 || !free(x, z, R * .85)) continue; let y = 1e9, my = -1e9; for (const [u, v] of [[1, 1], [1, -1], [-1, 1], [-1, -1], [0, 0]]) { const h = terrain.h(x + u * w * .4, z + v * d * .4); y = Math.min(y, h); my = Math.max(my, h); }
    const h = { x, z, a: Math.atan2(-o.tz * g, o.tx * g) + (r() - .5) * .16, y: Math.max(y, my - 1.6), w: w + .3, d: d + .3, R }; houses.push(h); lists[k].push(h); } }
  let tower = null; { let best = null; for (let i = 0; i < 900 && !best; i++) { const a = r() * 6.28, d = 45 + r() * 110, x = V.x + Math.cos(a) * d, z = V.z + Math.sin(a) * d; if (terrain.slope(x, z) < .16 && free(x, z, 13)) best = { x, z, a: Math.atan2(V.x - x, V.z - z), y: terrain.h(x, z), w: 9.5, d: 26, R: 14 }; } if (best) { tower = best; houses.push(best); kinds.push([church()]); lists.push([best]); } }
  const mat = buildMat();
  const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), Y = new THREE.Vector3(0, 1, 0), O = new THREE.Vector3(1, 1, 1);
  // Una malla por pueblo y tipo: las casas que no están en el encuadre no se dibujan
  const zone = (h) => roads.towns.findIndex((t) => Math.hypot(h.x - t.x, h.z - t.z) < t.r + 90); lists.forEach((all, k) => { for (let q = -1; q < roads.towns.length; q++) { const l = all.filter((h) => zone(h) === q); if (!l.length) continue; const m = new THREE.InstancedMesh(kinds[k][0], mat, l.length); l.forEach((h, i) => m.setMatrixAt(i, M.compose(new THREE.Vector3(h.x, h.y, h.z), Q.setFromAxisAngle(Y, h.a), O))); m.castShadow = m.receiveShadow = true; m.computeBoundingSphere(); scene.add(m); meshes.push(m); } });
  // farolas de los pueblos
  for (const T of roads.towns) for (const { e, dir } of T.n.edges) for (let i = 9; i < T.r / 2; i += 14) { const q = dir > 0 ? i : e.n - 1 - i, g = (i / 14 | 0) % 2 ? 1 : -1; lamps.push({ x: e.x[q] + e.tz[q] * g * (HW + 1.9), z: e.z[q] - e.tx[q] * g * (HW + 1.9), a: Math.atan2(-e.tz[q] * g, e.tx[q] * g) }); }
  const lg = new GeoBuilder().add(new THREE.CylinderGeometry(.05, .09, 6, 8), new THREE.Matrix4().makeTranslation(0, 2.9, 0), 0x2c3033, .34, .96).box(.07, .07, 1.7, 0, 5.85, .8, 0x2c3033, .34, .96).box(.2, .08, .6, 0, 5.8, 1.6, 0x3a3f42, .34, .96).box(.16, .03, .5, 0, 5.75, 1.6, 0xfff0d0, .3, -6).build();
  const lm = new THREE.InstancedMesh(lg, mat, lamps.length), glow = canvasTex(64, 64, (x) => { const g = x.createRadialGradient(32, 32, 0, 32, 32, 32); g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(.4, 'rgba(255,255,255,.35)'); g.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = g; x.fillRect(0, 0, 64, 64); });
  const pool = new THREE.InstancedMesh(new THREE.PlaneGeometry(15, 15).rotateX(-Math.PI / 2), lightPool(glow, 0xffb266, 11, { polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }), lamps.length);
  lamps.forEach((l, i) => { l.y = terrain.h(l.x, l.z); lm.setMatrixAt(i, M.compose(new THREE.Vector3(l.x, l.y, l.z), Q.setFromAxisAngle(Y, l.a), O)); pool.setMatrixAt(i, M.compose(new THREE.Vector3(l.x + Math.sin(l.a) * 1.8, l.y + .5, l.z + Math.cos(l.a) * 1.8), Q, O)); });
  lm.castShadow = true; lm.computeBoundingSphere(); pool.computeBoundingSphere(); scene.add(lm, pool);
  return { houses, meshes, tower, lamps, glow, mat, setNight: (n) => { pool.visible = n > .2; pool.material.uniforms.k.value = n; } };
}
