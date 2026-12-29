import * as THREE from 'three';
import { clamp, lerp, rng, G } from './util.js';
import { VehicleModel } from './carbody.js';
import { lightPool } from './surfaces.js';
import { LANE } from './roads.js';

const _t = new THREE.Matrix4(), J = 12;                                                       // distancia del cruce a la línea de detención
const MIX = [['hatch', .28], ['sedan', .27], ['suv', .2], ['van', .11], ['truck', .08], ['bus', .06]];
const PAINT = ['#e9eaec', '#e9eaec', '#15171a', '#15171a', '#8b9096', '#c3c6c9', '#4a4f55', '#7e1418', '#1c3c70', '#274b3b', '#b98f2c', '#5e3d2a', '#2d6f8e'];
const MASS = { hatch: 1200, sedan: 1500, suv: 1900, van: 2400, truck: 7500, bus: 11000 };

export class Traffic {
  constructor(scene, roads, terrain, count, glow, meshScale, extra = []) {
    this.roads = roads; this.t = terrain; this.r = rng(Date.now() & 0xffff); this.list = []; this.models = {};
    for (const e of roads.edges) {                                  // velocidad segura por punto y sentido
      const top = e.id < 2 ? 22 : 17, b = Float32Array.from(e.k, (k) => Math.min(top, Math.sqrt(2.6 / Math.max(1e-4, Math.abs(k))))); b[0] = b[e.n - 1] = 6; const f = b.slice(), g = b.slice();
      for (let i = e.n - 2; i >= 0; i--) f[i] = Math.min(f[i], Math.sqrt(f[i + 1] ** 2 + 3 * (e.s[i + 1] - e.s[i]))); for (let i = 1; i < e.n; i++) g[i] = Math.min(g[i], Math.sqrt(g[i - 1] ** 2 + 3 * (e.s[i] - e.s[i - 1]))); e.lim = [f, g];
    }
    for (const [type, w] of MIX) { const n = Math.max(1, Math.round(count * w)), m = this.models[type] = new VehicleModel(type, n, scene, meshScale); for (let i = 0; i < n; i++) { m.hide(i); this.list.push({ type, m, i, L: m.spec.L, hw: Math.max(...m.spec.W.map((p) => p[1])), wb: [m.spec.zf, m.spec.zr], mass: MASS[type], on: false, w: [0, 1, 2, 3].map(() => ({ y: 0, steer: 0, spin: 0 })) }); } }
    this.meshes = Object.values(this.models).flatMap((m) => m.parts); this.list.sort(() => this.r() - .5); this.list.push(...extra); this.active = count; this.a = {}; this.b = {}; this.M = new THREE.Matrix4(); this.hit = null; this.horn = null;
    // halos de faros y charcos de luz para la noche
    const n = this.list.length; this.pts = new THREE.BufferGeometry(); this.pts.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 6), 3)); this.pts.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * 6), 3));
    this.points = new THREE.Points(this.pts, new THREE.PointsMaterial({ map: glow, size: 2.2, vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false })); this.points.frustumCulled = false; scene.add(this.points);
    const pg = new THREE.PlaneGeometry(7, 17).rotateX(-Math.PI / 2).translate(0, .22, 11); this.pool = new THREE.InstancedMesh(pg, lightPool(glow, 0xdfe6ff, 9, { polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }), n); this.pool.frustumCulled = false; scene.add(this.pool);
  }
  _pick(v) {                                                        // elige la salida del próximo cruce
    const n = v.node = this.roads.nodes[v.dir > 0 ? v.e.b : v.e.a], o = n.edges.filter((q) => q.e !== v.e && this.roads.nodes[q.dir > 0 ? q.e.b : q.e.a].edges.length > 1); v.next = o[(this.r() * o.length) | 0];
    const A = this._lane(v.e, v.dir, v.e.len - J, {}), B = this._lane(v.next.e, v.next.dir, J, {}), c = A.fx * B.fz - A.fz * B.fx; v.turn = c > .5 ? 2 : c < -.5 ? 1 : 0;   // 1 izquierda, 2 derecha
  }
  _lane(e, dir, s, o) {                                             // punto del carril a distancia s en el sentido de marcha
    const q = this.roads.at(e, dir > 0 ? s : e.len - s, o), ex = s - clamp(s, 0, e.len); o.fx = q.tx * dir; o.fz = q.tz * dir; const l = Math.hypot(o.fx, o.fz); o.fx /= l; o.fz /= l;
    o.x = q.x - o.fz * LANE + o.fx * ex; o.z = q.z + o.fx * LANE + o.fz * ex; return o;
  }
  _conn(v) { const a = this._lane(v.e, v.dir, v.e.len - J, {}), b = this._lane(v.next.e, v.next.dir, J, {}), d = a.fx * b.fz - a.fz * b.fx; let cx, cz; if (Math.abs(d) > .15) { const t = ((b.x - a.x) * b.fz - (b.z - a.z) * b.fx) / d; const k = clamp(t, 2, 22); cx = a.x + a.fx * k; cz = a.z + a.fz * k; } else { cx = (a.x + b.x) / 2; cz = (a.z + b.z) / 2; }
    let L = 0, px = a.x, pz = a.z; for (let i = 1; i <= 8; i++) { const t = i / 8, x = (1 - t) ** 2 * a.x + 2 * t * (1 - t) * cx + t * t * b.x, z = (1 - t) ** 2 * a.z + 2 * t * (1 - t) * cz + t * t * b.z; L += Math.hypot(x - px, z - pz); px = x; pz = z; } v.conn = { a, b, cx, cz, L, s: 0 }; }
  _point(v, ds, o) {
    if (!v.conn) return this._lane(v.e, v.dir, v.s + ds, o);
    const c = v.conn, s = c.s + ds, t = clamp(s / c.L, 0, 1), ex = s - clamp(s, 0, c.L), u = 1 - t; o.fx = u * (c.cx - c.a.x) + t * (c.b.x - c.cx); o.fz = u * (c.cz - c.a.z) + t * (c.b.z - c.cz); const l = Math.hypot(o.fx, o.fz) || 1; o.fx /= l; o.fz /= l;
    o.x = u * u * c.a.x + 2 * t * u * c.cx + t * t * c.b.x + o.fx * ex; o.z = u * u * c.a.z + 2 * t * u * c.cz + t * t * c.b.z + o.fz * ex; return o;
  }
  _spawn(v, p, first, cam) {
    const R = this.roads;
    for (let k = 0; k < 6; k++) {
      const e = R.edges[(this.r() * R.edges.length) | 0]; if (R.nodes[e.a].edges.length < 2 || R.nodes[e.b].edges.length < 2) continue;
      const s = 30 + this.r() * (e.len - 60), dir = this.r() < .5 ? 1 : -1, q = this._lane(e, dir, s, this.a), d = Math.hypot(q.x - p.x, q.z - p.z); if (d > 720 || d < (first ? 45 : 260)) continue;
      if (!first && d < 420 && cam && (q.x - cam.x) * cam.fx + (q.z - cam.z) * cam.fz > 0) continue;
      if (this.list.some((o) => o.on && Math.hypot(o.x - q.x, o.z - q.z) < 30)) continue;
      Object.assign(v, { on: true, e, dir, s, conn: null, v: 8, acc: 0, ox: 0, oz: 0, oa: 0, cx: 0, cz: 0, ca: 0, crash: 0, wait: 0, x: q.x, z: q.z, h: Math.atan2(q.fx, q.fz), brake: 0, mood: .88 + this.r() * .24, blink: 0 }); this._pick(v); v.m.setColor(v.i, v.type === 'van' && this.r() < .6 ? '#f0f0ee' : v.type === 'bus' ? ['#e8e9e6', '#a51d22', '#1f5f8f'][(this.r() * 3) | 0] : PAINT[(this.r() * PAINT.length) | 0]); return true;
    }
    return false;
  }

  // P: jugador {x,z,h,v (vector),speed,veh}
  update(dt, P, cam, time) {
    const first = !this.started; this.started = true; this.horn = null; this.hit = null; let budget = first ? 1e9 : 1, n = 0;
    const pr = this.roads.nearest(P.x, P.z, 12, this.b2 ||= {}), night = G.uNight.value;
    for (const v of this.list) { if (v.on && Math.hypot(v.x - P.x, v.z - P.z) > 850) { v.on = false; v.m.hide(v.i); } if (v.on) n++; }
    for (const v of this.list) if (!v.on && n < this.active && budget-- > 0 && this._spawn(v, P, first, cam)) n++;
    const pos = this.pts.attributes.position.array, col = this.pts.attributes.color.array; let k = 0;
    for (const v of this.list) {
      const id = k++; if (!v.on) { pos[id * 6 + 1] = pos[id * 6 + 4] = -999; this.pool.setMatrixAt(id, this.M.makeScale(0, 0, 0)); this.cones?.setMatrixAt(id, this.M); continue; }
      // --- conductor (modelo IDM) ---
      let v0 = v.conn ? (v.turn ? 6.5 : 9) : v.e.lim[v.dir > 0 ? 0 : 1][clamp(Math.round((v.dir > 0 ? v.s : v.e.len - v.s) / v.e.len * (v.e.n - 1)), 0, v.e.n - 1)] * v.mood * (1 - .1 * G.uWet.value); if (v.type === 'truck' || v.type === 'bus') v0 *= .82;
      const Z = this.zone, U = this.siren; if (Z && !v.conn && v.e === Z.e && v.dir === Z.dir) { const q = Z.s - (v.dir > 0 ? v.s : v.e.len - v.s); if (q * Z.dir > -25 && q * Z.dir < 65) v0 = Math.min(v0, 8); }      // despacio en el control
      let aside = 0; if (U && Math.hypot(U.x - v.x, U.z - v.z) < 75) { v0 *= .4; aside = 1; } v.side = lerp(v.side || 0, aside * Math.max(0, 3.45 - LANE - v.hw), Math.min(1, dt * 1.6));      // la sirena se acerca: a la derecha y despacio
      let gap = 1e3, lv = 0; const see = (g, s) => { if (g < gap) { gap = g; lv = s; } };
      for (const o of this.list) {
        if (o === v || !o.on) continue; const hl = (o.L + v.L) / 2;
        if (!v.conn && !o.conn && o.e === v.e && o.dir === v.dir && o.s > v.s) see(o.s - v.s - hl, o.v);
        else if (v.conn && !o.conn && o.e === v.next.e && o.dir === v.next.dir) see(v.conn.L - v.conn.s + o.s - J - hl, o.v);
        else if (!v.conn && !o.conn && o.e === v.next.e && o.dir === v.next.dir && v.e.len - v.s < 60) see(v.e.len - v.s + o.s - hl, o.v);
        else if (!v.conn && o.conn && o.node === v.node && v.e.len - v.s < 45) see(v.e.len - J - v.s - v.L / 2 + 1, 0);
        else if (v.conn && o.conn && o.node === v.node && o.conn.b.x === v.conn.b.x && o.conn.s > v.conn.s) see(o.conn.s - v.conn.s - hl, o.v);
      }
      const dx = P.x - v.x, dz = P.z - v.z, fx = Math.sin(v.h), fz = Math.cos(v.h), pd = Math.hypot(dx, dz), ahead = dx * fx + dz * fz; let player = false;
      if (pd < 90 && ahead > 0) {
        let side = Math.abs(dx * fz - dz * fx), pv = P.v.x * fx + P.v.z * fz;
        if (pr && !v.conn && pr.e === v.e) side = Math.abs(pr.lat + LANE * v.dir); else if (pd > 28) side = 9;
        if (side < 1.05 + v.hw && (pr ? pr.dist < 5.5 : pd < 20)) { const g = ahead - v.L / 2 - 2.35; if (g < gap) { player = true; see(g, pv); } }
      }
      if (!v.conn && v.node && v.e.len - v.s < 40 && v.e.len - v.s > J && Math.hypot(P.x - v.node.x, P.z - v.node.z) < 14 && v.wait < 5) see(v.e.len - J - v.s - v.L / 2 + 1, 0);
      const dv = v.v - lv, ss = 2.6 + Math.max(0, v.v * 1.25 + v.v * dv / (2 * Math.sqrt(1.6 * 2.6))); let acc = 1.7 * (1 - (v.v / v0) ** 4 - (gap < 200 ? (ss / Math.max(.4, gap)) ** 2 : 0)); acc = clamp(acc, -8.5, 1.8);
      if (v.crash > 0) acc = -9; v.v = Math.max(0, v.v + acc * dt); v.brake = lerp(v.brake, acc < -.6 || v.v < .2 ? 1 : 0, Math.min(1, dt * 10));
      v.wait = v.v < .5 ? v.wait + dt : 0; if (player && gap < 14 && (v.wait > 3.5 && v.wait % 6 < .5 || (lv < -4 && gap < 30))) this.horn = v; if (player && lv < -4 && gap < 60) v.flash = .8; v.flash = Math.max(0, (v.flash || 0) - dt);
      if (v.wait > 25 && !player && gap < 1 && pd > 150) { v.on = false; v.m.hide(v.i); continue; }
      // --- avance ---
      const d = v.v * dt;
      if (v.conn) { v.conn.s += d; if (v.conn.s >= v.conn.L) { v.s = J + v.conn.s - v.conn.L; v.e = v.next.e; v.dir = v.next.dir; v.conn = null; this._pick(v); } } else { v.s += d; if (v.s > v.e.len - J) { const over = v.s - v.e.len + J; this._conn(v); v.conn.s = over; } }
      // --- estado de choque: desplazamiento libre respecto al carril y vuelta suave ---
      if (v.crash > 0) { v.crash -= dt; v.ox += v.cx * dt; v.oz += v.cz * dt; v.oa += v.ca * dt; const s = Math.hypot(v.cx, v.cz), f = Math.max(0, s - 7 * dt) / (s || 1); v.cx *= f; v.cz *= f; v.ca *= Math.exp(-2.5 * dt); if (s > .3) v.crash = Math.max(v.crash, 2.5); }
      else if (v.ox || v.oa) { const q = Math.exp(-dt * Math.min(1.2, .25 + v.v * .12)); v.ox *= q; v.oz *= q; v.oa = Math.atan2(Math.sin(v.oa), Math.cos(v.oa)) * q; if (Math.abs(v.ox) + Math.abs(v.oz) + Math.abs(v.oa) < .02) v.ox = v.oz = v.oa = 0; }
      // --- colocación por los dos ejes ---
      const A = this._point(v, v.wb[0], this.a), Ax = A.x, Az = A.z, Af = Math.atan2(A.fx, A.fz), B = this._point(v, v.wb[1], this.b), W = v.wb[0] - v.wb[1], h0 = Math.atan2(Ax - B.x, Az - B.z), kk = -v.wb[1] / W;
      v.x = lerp(B.x, Ax, kk) + v.ox; v.z = lerp(B.z, Az, kk) + v.oz; if (v.side > .01) { v.x -= Math.cos(h0) * v.side; v.z += Math.sin(h0) * v.side; } v.h = h0 + v.oa; const sh = Math.sin(v.h), ch = Math.cos(v.h), far = pd > 350;
      const g = (a, b) => this.t.ground(v.x + sh * a + ch * b, v.z + ch * a - sh * b), yf = g(v.wb[0], 0), yb = g(v.wb[1], 0), yl = far ? 0 : g(0, .8), yr = far ? 0 : g(0, -.8); v.y = lerp(yb, yf, kk);
      _f.set(sh * W, yf - yb, ch * W).normalize(); _l.set(ch * 1.6, yl - yr, -sh * 1.6).normalize(); const lean = clamp(acc * .004, -.03, .015); _f.y += lean; _u.crossVectors(_f, _l).normalize(); _l.crossVectors(_u, _f).normalize(); _f.crossVectors(_l, _u); this.M.makeBasis(_l, _u, _f).setPosition(v.x, v.y, v.z);
      const st = clamp(Math.atan2(Math.sin(Af - h0), Math.cos(Af - h0)) * 1.4, -.6, .6); v.w.forEach((w, i) => { w.spin = (w.spin + d / v.m.spec.wR) % 6.2832; w.steer = i < 2 ? st : 0; }); v.m.set(v.i, this.M, v.w);
      const near = v.conn || v.e.len - v.s < 55, on = time % .8 < .42; v.m.setLight(v.i, Math.max(night > .2 ? 1 : .15, v.flash > 0 && time % .3 < .15 ? 2 : 0), v.brake, v.crash > 0 ? (on ? 3 : 0) : near && on ? v.turn : 0, 0);
      // --- halos ---
      const cx = cam ? cam.x - v.x : 1, cz = cam ? cam.z - v.z : 0, cl = Math.hypot(cx, cz) || 1, fc = (cx * sh + cz * ch) / cl, a = Math.max(0, fc) ** 2 * (night > .2 ? clamp(pd / 90, .12, 1) : .0) + (v.flash > 0 && time % .3 < .15 ? .8 * Math.max(0, fc) : 0), b = Math.max(0, -fc) * (night > .2 ? .22 + v.brake * .4 : v.brake * .12), q = id * 6, y = v.y + v.m.spec.hl[1];
      const zf = v.L / 2 + .12; pos[q] = v.x + sh * zf; pos[q + 1] = y; pos[q + 2] = v.z + ch * zf; pos[q + 3] = v.x - sh * zf; pos[q + 4] = y + .1; pos[q + 5] = v.z - ch * zf; col[q] = a; col[q + 1] = a * .95; col[q + 2] = a * .85; col[q + 3] = b; col[q + 4] = b * .05; col[q + 5] = b * .03;
      if (night <= .2) this.M.makeScale(0, 0, 0); this.pool.setMatrixAt(id, this.M); this.cones?.setMatrixAt(id, this.M.multiply(_t.makeTranslation(0, v.m.spec.hl[1], v.L / 2)));
      if (pd < 12) this._collide(v, P);
    }
    this.pool.instanceMatrix.needsUpdate = true; if (this.cones) this.cones.instanceMatrix.needsUpdate = true; this.pool.material.uniforms.k.value = night; this.pts.attributes.position.needsUpdate = this.pts.attributes.color.needsUpdate = true; for (const t in this.models) this.models[t].flush();
  }
  _collide(v, P) {                                                  // cajas orientadas (SAT) con impulso
    const A = { x: P.x, z: P.z, s: Math.sin(P.h), c: Math.cos(P.h), hw: .93, hl: 2.28 }, B = { x: v.x, z: v.z, s: Math.sin(v.h), c: Math.cos(v.h), hw: v.hw, hl: v.L / 2 }, dx = A.x - B.x, dz = A.z - B.z; let best = 1e9, nx = 0, nz = 0;
    if (Math.abs(P.y - v.y) > 2.2) return;
    for (const [ax, az] of [[A.s, A.c], [A.c, -A.s], [B.s, B.c], [B.c, -B.s]]) { const ext = (o) => Math.abs(o.s * ax + o.c * az) * o.hl + Math.abs(o.c * ax - o.s * az) * o.hw, d = dx * ax + dz * az, pen = ext(A) + ext(B) - Math.abs(d); if (pen <= 0) return; if (pen < best) { best = pen; const g = d < 0 ? -1 : 1; nx = ax * g; nz = az * g; } }
    let px = 0, pz = 0, n = 0; for (const [o, q] of [[A, B], [B, A]]) for (const i of [-1, 1]) for (const j of [-1, 1]) { const x = o.x + o.s * o.hl * i + o.c * o.hw * j, z = o.z + o.c * o.hl * i - o.s * o.hw * j, rx = x - q.x, rz = z - q.z; if (Math.abs(rx * q.s + rz * q.c) < q.hl + .1 && Math.abs(rx * q.c - rz * q.s) < q.hw + .1) { px += x; pz += z; n++; } } if (n) { px /= n; pz /= n; } else { px = (A.x + B.x) / 2; pz = (A.z + B.z) / 2; }
    const c = P.veh, bvx = v.crash > 0 ? v.cx : B.s * v.v, bvz = v.crash > 0 ? v.cz : B.c * v.v, ra = [px - A.x, pz - A.z], rb = [px - B.x, pz - B.z], w = v.crash > 0 ? v.ca : 0, rvx = c.v.x + c.w.y * ra[1] - bvx - w * rb[1], rvz = c.v.z - c.w.y * ra[0] - bvz + w * rb[0], vn = rvx * nx + rvz * nz;
    c.pos.x += nx * best * .7; c.pos.z += nz * best * .7; v.ox -= nx * best * .3; v.oz -= nz * best * .3; if (vn >= -.05) return;
    const Ib = v.mass * (v.L * v.L + 3) / 12, ka = ra[1] * nx - ra[0] * nz, kb = rb[1] * nx - rb[0] * nz, j = -1.2 * vn / (1 / c.m + 1 / v.mass + ka * ka / c.I.y + kb * kb / Ib), tx = -nz, tz = nx, jt = clamp(-(rvx * tx + rvz * tz) * 500, -.3 * j, .3 * j), jx = nx * j + tx * jt, jz = nz * j + tz * jt;
    c.impulse(px, pz, jx, jz); c.impact = Math.max(c.impact, -vn);
    if (-vn > 1.2 || v.crash > 0) { if (!(v.crash > 0)) { v.cx = bvx; v.cz = bvz; v.ca = 0; v.v = 0; } v.cx -= jx / v.mass; v.cz -= jz / v.mass; v.ca = clamp(v.ca - ((rb[1] * jx - rb[0] * jz) / Ib), -3, 3); v.crash = 3.5; this.hit = v; }
  }
}
const _f = new THREE.Vector3(), _l = new THREE.Vector3(), _u = new THREE.Vector3();
