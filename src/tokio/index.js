import * as THREE from 'three';
import { clamp, lerp, noise, rng, G } from '../util.js';
import { loadCity } from '../assets.js';
import { CityRoads, W, MED, LANES } from './ruta.js';
import { buildCalzada, lampAt } from './calzada.js';
import { buildCiudad } from './ciudad.js';
import { Pack, wardrobe } from './bandas.js';
import { CityTraffic } from './trafico.js';
import { buildQuedadas } from './quedada.js';
import { Paso } from './paso.js';

// Mapa de Tokio. Devuelve las mismas piezas que usa el juego en la montaña (carreteras, suelo, vida...), sin policía.
const SCALE = { low: { cars: 20, near: 23, city: 750, shade: false }, medium: { cars: 28, near: 30, city: 950, shade: false }, high: { cars: 36, near: 70, city: 1600 } };
// De noche, el cielo de la ciudad: casi sin estrellas y con el resplandor de las luces en el horizonte
const SKY = { night: { gain: .30, fog: 0x5a4b68, fogSun: 0x60506c, dens: .00020, amb: [.115, .11, .15], ambG: [.07, .055, .055], ground: 0x14121a, sunI: .55, exp: 1.2 }, sunset: { dens: .00030 }, day: { dens: .00026, fog: 0xb4c2d2 } };

export async function buildTokio(scene, progress, step, Q, q) {
  const X = SCALE[q] || SCALE.medium, A = await loadCity(progress); await step('Levantando la autopista', .5);
  const roads = new CityRoads(), road = buildCalzada(scene, roads, A, A), e = roads.edges[0]; await step('Encendiendo la ciudad', .62); const city = buildCiudad(scene, roads, A, A, { near: X.city, shade: X.shade });
  await step('Preparando las bandas', .72); const dress = wardrobe(rng(4242)), pack = new Pack(scene, A.coches, A.info, A.vinilos, 34, X.near), meet = buildQuedadas(scene, roads, road, pack, dress, A, { folk: Q.folk });
  const glow = (() => { const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d'), g = x.createRadialGradient(32, 32, 0, 32, 32, 32); g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(.4, 'rgba(255,255,255,.35)'); g.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = g; x.fillRect(0, 0, 64, 64); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t; })();
  for (const b of roads.bays) { const o = roads.at(e, b.s, {}); roads.towns.push({ name: b.name, x: o.x + o.tz * b.g * (W + 24), z: o.z - o.tx * b.g * (W + 24), b }); }
  const near = {}, terrain = {
    group: new THREE.Group(), lake: -50, kind: 0, near: null, h: () => 0, update() {},
    ground(x, z, y) { const r = roads.nearest(x, z, 70, near); this.kind = 0; this.near = r; if (!r) return 0; const a = Math.abs(r.lat); return a < W + 3 || a < W + roads.bay(r) + 3 || r.tun ? r.y : y !== undefined && y > r.y - 3 && a < W + 60 ? Math.min(r.y - 2, 0) : 0; },
    // juntas del viaducto cada 40 m y un firme bastante más liso que el de la montaña
    bump(x, z) { const r = this.near; if (!r) return 0; const s = r.s, h = (noise(s * .05, 3.5) - .5) * .014 + (noise(s * .16 + r.lat * .1, 9.5) - .5) * .007 + (noise(s * .6, 20 + r.lat * .8) - .5) * .003, d = Math.abs(((s + 20) % 40) - 20); return r.tun ? h * .7 : h - .008 * clamp(.5 - (Math.abs(d) - .1) / .09, 0, 1); },
    plan() { const c = document.createElement('canvas'), n = 1024, k = n / 5120, P = (v) => (v + 2560) * k; c.width = c.height = n; const x = c.getContext('2d'); x.fillStyle = '#262c36'; x.fillRect(0, 0, n, n); x.strokeStyle = '#343c49'; x.lineWidth = 1; for (let i = -2560; i < 2560; i += 128) { x.beginPath(); x.moveTo(P(i), 0); x.lineTo(P(i), n); x.moveTo(0, P(i)); x.lineTo(n, P(i)); x.stroke(); } x.fillStyle = '#16303f'; x.fillRect(P(900), P(-900), P(3200) - P(900), P(470) - P(-900)); x.fillRect(0, P(2210), n, n);
      const line = (w, s, a = 0, b = e.n - 1) => { x.lineWidth = w; x.strokeStyle = s; x.beginPath(); for (let i = a; i <= b; i++) x.lineTo(P(e.x[i]), P(e.z[i])); x.stroke(); }; x.lineJoin = x.lineCap = 'round'; line(9, '#0d1116'); line(6, '#ff8a3c'); line(1.4, '#5a2c10'); x.lineCap = 'butt'; for (const t of roads.tunnels) { const a = Math.round(t.a / e.len * (e.n - 1)), b = Math.round(t.b / e.len * (e.n - 1)); line(7, '#0d1116', a, b); x.setLineDash([4, 3]); line(4, '#ffc23d', a, b); x.setLineDash([]); }
      x.fillStyle = '#2f7de0'; for (const t of roads.towns) { x.beginPath(); x.roundRect(P(t.x) - 7, P(t.z) - 7, 14, 14, 3); x.fill(); } x.fillStyle = '#fff'; x.font = '700 12px Arial'; x.textAlign = 'center'; x.textBaseline = 'middle'; for (const t of roads.towns) x.fillText('P', P(t.x), P(t.z) + 1); return c; },
  };
  let last = performance.now(); const tn = {}, veg = { near: [], keep: null, trees: () => [], boost() {}, update(p) { const now = performance.now(), dt = Math.min(.05, (now - last) / 1000); last = now; const r = roads.nearest(p.x, p.z, 70, tn), t = r?.tun; this.cam && pack.see(this.cam); city.update(p, !!t && t.under && Math.min(r.s - t.a, t.b - r.s) > 45, dt); road.update?.(p); pack.flush(p); } };
  const paso = new Paso(), none = { on: false, u: { on: false }, meshes: [], box: new THREE.Object3D(), siren: null, c: null, update() {}, clear() {}, set() {} };
  return {
    A, roads, terrain, veg, sky: SKY, group: road.group, life: meet, police: none, cine: { on: false, ctl: null, inside: false, start() {}, update() {} }, paso, pack, city,
    village: { houses: meet.solids, lamps: [], meshes: [], glow, mat: null, setNight() {} }, details: { objects: [], hit() {}, near() {}, size() {} },
    traffic: () => new CityTraffic(scene, roads, terrain, X.cars, glow, Math.max(Q.mesh, q === 'high' ? 1.2 : 1.6), pack, dress), cars: X.cars,
    // salida dentro del aparcamiento de la quedada, mirando hacia la autopista
    start: { s: roads.bays[0].s - 62, lat: W + 6.2, dir: 1 }, lot: (t) => ({ s: t.b.s - t.b.g * 40, lat: t.b.g * (W + 6.2), dir: t.b.g }),
    lamp(p, out) { const r = roads.nearest(p.x, p.z, 70, near); if (!r) return out.setRGB(0, 0, 0); const a = Math.abs(r.lat); lampAt(r.s, a, road.hueAt(r.s), out); if (a > W) { const k = 1.5 * G.uNight.value; out.r += .86 * k; out.g += .94 * k; out.b += k; } return out; },
    // cámara de persecución: nunca atraviesa los muros
    keep(cp, p) { const c = roads.nearest(p.x, p.z, 70, near); if (!c) return; const g = Math.sign(c.lat), tun = !!c.tun, own = Math.abs(c.lat), r = roads.nearest(cp.x, cp.z, 70, tn); if (!r) return; const a = r.lat * g, lo = tun || r.tun ? MED + .45 : -W, hi = W + (own > W ? roads.bay(r) : 0) - .35, k = clamp(a, lo, hi) - a; if (k) { cp.x += r.tz * g * k; cp.z -= r.tx * g * k; } if (r.tun) cp.y = Math.min(cp.y, r.y + 4.9); },
    collide(car, corners, sparks) {
      const p = car.pos, sh = Math.sin(car.heading), ch = Math.cos(car.heading), c = roads.nearest(p.x, p.z, 70, {}); let imp = 0; if (!c) return 0; const g = Math.sign(c.lat), own = Math.abs(c.lat), lim = W + roads.bay(c);
      if (own > lim + .4) { p.x -= c.tz * g * (own - lim + .6); p.z += c.tx * g * (own - lim + .6); }
      for (const [a, b] of corners) { const x = p.x + sh * b + ch * a, z = p.z + ch * b - sh * a, r = roads.nearest(x, z, 70, tn); if (!r) continue; const l = r.lat * g, w = roads.bay(r), lot = w > .5 && roads.lot(r.s, g); let n = 0, pen = 0; if (l < MED + .03) { n = 1; pen = MED + .03 - l; } else if (l > W + w - .05) { n = -1; pen = l - W - w + .05; } else if (lot && Math.abs(r.s - lot.s) < lot.l - 6 && l > W + .28 && l < W + .92) { n = own > W + .6 ? 1 : -1; pen = n > 0 ? W + .92 - l : l - W - .28; }
        if (!n) continue; const nx = r.tz * g * n, nz = -r.tx * g * n; imp = Math.max(imp, car.collide(x, z, nx, nz, Math.min(pen, 1.2), .12, .2)); if (car.v.length() > 6) sparks(x, r.y + .5, z, nx, nz); }
      if (own > W) for (const h of meet.solids) { if (h.R > 5 || Math.hypot(h.x - p.x, h.z - p.z) > 6) continue; const s = Math.sin(h.a), k = Math.cos(h.a); for (const [u, v] of [[1, 1], [-1, 1], [1, -1], [-1, -1], [1, 0], [-1, 0]]) { const x = h.x + k * u * h.w / 2 + s * v * h.d / 2, z = h.z - s * u * h.w / 2 + k * v * h.d / 2, dx = x - p.x, dz = z - p.z, lx = dx * ch - dz * sh, lz = dx * sh + dz * ch, px = .92 - Math.abs(lx), pz = 2.28 - Math.abs(lz); if (px < 0 || pz < 0) continue; const qx = px < pz ? -Math.sign(lx) : 0, qz = px < pz ? 0 : -Math.sign(lz); imp = Math.max(imp, car.collide(x, z, qx * ch + qz * sh, -qx * sh + qz * ch, Math.min(px, pz))); } }
      return imp;
    },
  };
}
