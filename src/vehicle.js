import * as THREE from 'three';
import { clamp, lerp } from './util.js';

const V = () => new THREE.Vector3();
// Mecánica por defecto; cada coche de cars.js cambia lo que necesita. glide: automático de convertidor, que cambia sin soltar esa parte del par y deja resbalar las vueltas. lc: vueltas que sube al salir a fondo.
// down: doble embrague deportivo; al frenar reduce en cuanto la marcha de abajo cae por debajo de esas vueltas, con golpe de gas (blip). front: parte del par al eje delantero.
const SPEC = { m: 1550, I: [2450, 2750, 620], R: .345, zf: 1.42, zr: -1.4, xw: .8, zo: 0, gears: [3.6, 2.25, 1.58, 1.19, .94, .76], final: 3.7, rev: -3.4, idle: 850, red: 7000, up: 6700, front: .35, eff: .9, shiftT: .16, drag: .52, tc: .12, tcK: 3, grip: 1, gx: 1, gf: 1, glide: 0, lc: 1700, down: 0, vmax: 90, brake: [2900, 1500],
  torque: [[0, 150], [1000, 290], [1800, 450], [2600, 500], [5200, 500], [6200, 450], [7000, 370], [7600, 0]] };
const torqueAt = (TORQUE, r) => { for (let i = 1; i < TORQUE.length; i++) if (r < TORQUE[i][0]) { const [a, b] = TORQUE[i - 1], [c, d] = TORQUE[i]; return lerp(b, d, (r - a) / (c - a)); } return 0; };
const SURF = [{ mu: 1.02, rr: .012 }, { mu: .72, rr: .035 }, { mu: .58, rr: .07 }];   // asfalto, grava, campo

export class Vehicle {
  constructor(ground, spec = {}) {
    const S = SPEC;
    this.ground = ground;                                          // (x,z) -> altura; ground.kind indica la superficie
    this.m = S.m; this.I = V().set(...S.I); this.cg = .50;  // altura del centro de masas
    this.R = S.R; this.k = 46000; this.cB = 3600; this.cR = 4600; this.rest = .17; this.arb = 16000;
    this.pos = V(); this.q = new THREE.Quaternion(); this.v = V(); this.w = V();
    this.wheels = [[S.xw, S.zf], [-S.xw, S.zf], [S.xw, S.zr], [-S.xw, S.zr]].map(([x, z], i) => ({ l: V().set(x, -this.cg + this.R, z), front: i < 2, om: 0, spin: 0, c: 0, comp: 0, y: 0, steer: 0, load: 0, slip: 0, kind: 0, h: 0, n: V().set(0, 1, 0), on: false }));
    this.gear = 1; this.rpm = S.idle; this.shift = 0; this.steer = 0; this.thr = 0; this.auto = true; this.abs = this.tcs = false; this.impact = 0; this.g = V(); this.flip = 0;
    this.assist = true; this.cut = 0; this.thrIn = 0; this.setSpec(spec);
    this._ = { f: V(), l: V(), u: V(), F: V(), T: V(), r: V(), a: V(), b: V(), c: V(), qi: new THREE.Quaternion(), pv: V() };
  }
  setSpec(spec = {}) {                                             // cambia de coche sin perder la posición
    const S = this.s = { ...SPEC, ...spec }; this.m = S.m; this.I.set(...S.I); this.R = S.R; this.gear = 1; this.rpm = S.idle;
    [[S.xw, S.zf], [-S.xw, S.zf], [S.xw, S.zr], [-S.xw, S.zr]].forEach(([x, z], i) => this.wheels[i].l.set(x, S.R - this.cg, z));
  }
  reset(x, z, heading, speed = 0) { this.boost = 0;
    const y = this.ground(x, z); this.pos.set(x, y + this.cg + .03, z); this.q.setFromAxisAngle(this._.a.set(0, 1, 0), heading);
    const d = 1.4, hf = this.ground(x + Math.sin(heading) * d, z + Math.cos(heading) * d), hb = this.ground(x - Math.sin(heading) * d, z - Math.cos(heading) * d);
    this.q.multiply(new THREE.Quaternion().setFromAxisAngle(this._.a.set(1, 0, 0), -Math.atan2(hf - hb, 2 * d)));
    this.v.set(Math.sin(heading) * speed, 0, Math.cos(heading) * speed); this.w.set(0, 0, 0); this.gear = 1; this.steer = 0; this.flip = 0;
    for (const w of this.wheels) { w.om = speed / this.R; w.comp = .08; w.c = 0; w.b = undefined; w.jolt = 0; } this.rough = 0;
  }
  get speed() { return this.v.dot(this._.a.set(0, 0, 1).applyQuaternion(this.q)); }
  get heading() { const f = this._.a.set(0, 0, 1).applyQuaternion(this.q); return Math.atan2(f.x, f.z); }

  // c: {thr 0..1, brk 0..1, steer -1..1 (+ izquierda), hand}
  update(dt, c) {
    const n = Math.max(1, Math.ceil(dt / .0022)), h = dt / n; this.impact = 0; this.pv = this._.pv.copy(this.v); for (const w of this.wheels) w.jolt = 0;
    this.cut = 0; this._controls(dt, c);
    for (let i = 0; i < n; i++) { if (i % 3 === 0) this._contacts(h * 3); this._step(h); }
    this.g.subVectors(this.v, this.pv).divideScalar(dt * 9.81);
    let j = 0; for (const w of this.wheels) j += w.jolt * .25; this.rough = lerp(this.rough || 0, j, 1 - Math.exp(-dt * 9));      // lo movido que va el suelo, en m/s
    for (const w of this.wheels) w.spin = (w.spin + w.om * dt) % 6.283185;
    this.flip = this._.u.y < .35 && this.v.length() < 3 ? this.flip + dt : 0;
    if (!isFinite(this.pos.x + this.v.x + this.w.x + this.q.x)) this.reset(this.safe?.x || 0, this.safe?.z || 0, 0); else if (this._.u.y > .8) this.safe = { x: this.pos.x, z: this.pos.z };
  }
  _controls(dt, c) {
    const v = this.speed, av = Math.abs(v), _ = this._;
    // dirección: ángulo máximo según velocidad, con ayuda de contravolante
    const max = lerp(.60, .075, clamp(av / 48, 0, 1) ** .62), left = _.l.set(1, 0, 0).applyQuaternion(this.q), beta = av > 4 ? Math.atan2(this.v.dot(left), av) : 0;
    let tgt = c.steer * max; if (this.assist && v > 6) tgt += clamp(beta * .75, -.32, .32) - clamp(this.w.y * .012, -.05, .05);
    const rate = (Math.abs(tgt) < Math.abs(this.steer) ? 3.4 : 2.1) * dt * (c.analog ? 2 : 1); this.steer += clamp(tgt - this.steer, -rate, rate);
    // marcha atrás automática: ya parado, al volver a pisar el freno o si se mantiene un segundo; si no, metería marcha atrás frenando
    let thr = c.thr, brk = c.brk;
    if (brk < .1) this.halt = 0; else if (this.halt < 0) { if (Math.abs(v) < .25) this.halt = Math.min(0, this.halt + dt) || 9; } else if (!this.halt) this.halt = Math.abs(v) < .6 ? 9 : -1;
    if (this.gear > 0 && v < .6 && brk > .1 && thr < .1 && this.halt > 0) this.gear = -1; else if (this.gear < 0 && v > -.6 && thr > .1) this.gear = 1;
    if (this.gear < 0) [thr, brk] = [brk, thr];
    this.thrIn = thr; this.brk = brk; this.hand = c.hand ? 1 : 0; this.thr += clamp(thr - this.thr, -8 * dt, 6 * dt);
    // cambio automático
    this.shift = Math.max(0, this.shift - dt); this.blip = Math.max(0, (this.blip || 0) - dt); if (this.s.down && brk > .4) this.sport = Math.max(this.sport || 0, 1.8); this.hold = Math.max(0, (this.hold || 0) - dt);
    if (thr > .5) this.sport = 2.6; else if (thr < .15) this.sport = Math.max(0, (this.sport || 0) - dt);           // tras ir a fondo aguanta la marcha en retención
    if (!this.auto && this.gear > 0) {
      if (this.pend && (this.pendT -= dt) <= 0) this.pend = 0;
      if (!this.shift) { if (this.pend) { const d = this.pend; this.pend = 0; this.sel(d); } else if (this.gear > 1 && this._road() * this.s.gears[this.gear - 1] < 1000) this._to(this.gear - 1); }      // casi parado baja sola, para no calarse
    }
    if (this.auto && this.gear > 0 && !this.shift && this.wheels[2].on) {
      const S = this.s, GEARS = S.gears, up = lerp(2500, S.up, clamp(this.thr * 1.1, 0, 1)), g = this.gear, road = av / this.R * S.final * 9.549;
      // S.corte: a fondo en las primeras marchas no cambia al llegar: se queda un instante contra el corte y entonces sube
      const wait = g <= S.corte && thr > .85 && !this.hand && road * GEARS[g - 1] > S.up * .97; if (wait) { this.limT = (this.limT || 0) + dt * (this.atLim > 0 ? 1 : .2); if (!this.limGo) this.limGo = .45 + .2 * Math.random(); } else this.limT = this.limGo = 0;
      if (!(wait && this.limT < this.limGo) && g < GEARS.length && road * GEARS[g - 1] > (thr < .15 && this.sport > 0 ? S.up : up) && !this.hold && Math.abs(beta) < .2) { this.gear++; this.from = this.rpm; this.shift = this.shLen = S.shiftT; this.hold = .6; this.limT = this.limGo = 0; }
      else if (g > 1 && road * GEARS[g - 2] < (g === 2 && !S.down && this.thr < .5 ? lerp(1300, 2300, brk) : lerp(g === 2 ? 1300 : 1650, S.down ? g === 2 ? 4800 : S.down : 5200, Math.max(this.thr, S.down ? Math.min(1, brk * 1.6) : brk * .7))) && !this.hold) { this.gear--; this.from = this.rpm; this.shift = this.shLen = S.glide ? .24 : S.down ? .1 : .14; this.hold = S.down ? .24 : .35; if ((S.down || S.real || S.golpe) && road * GEARS[this.gear - 1] > 2700) this.blip = .17; }
    }
  }
  _road() { return Math.abs(this.speed) / this.R * this.s.final * 9.549; }
  _to(g) { const S = this.s, dn = g < this.gear; this.gear = g; this.from = this.rpm; this.shift = this.shLen = !dn ? S.shiftT : S.glide ? .24 : S.down ? .1 : .14; this.hold = .6; if (dn && (S.down || S.real || S.golpe) && this._road() * S.gears[g - 1] > 2700) this.blip = .17; }
  // Cambio manual, d: 1 sube, -1 baja. Devuelve false si el motor se pasaría de vueltas o se ahogaría
  sel(d) {
    const S = this.s, g = this.gear + d; if (this.auto || this.gear < 1 || g < 1 || g > S.gears.length) return false; if (this.shift) { this.pend = d; this.pendT = .4; return true; }
    const r = this._road() * S.gears[g - 1]; if (d < 0 ? r > S.red + 50 : r < 1200) return false; this._to(g); return true;
  }
  _contacts(dt = .0066) {
    const _ = this._, e = .45;
    for (const w of this.wheels) {
      _.r.copy(w.l).applyQuaternion(this.q).add(this.pos); const x = _.r.x, z = _.r.z;
      const Y = this.pos.y; const h0 = this.ground(x, z, Y); w.kind = this.ground.kind(); const b0 = this.ground.bump ? this.ground.bump(x, z) : 0; w.pud = this.wet > .05 && !w.kind ? this.puddle(x, z) * this.wet : 0; w.hx = x; w.hz = z; const a = this.ground(x + e, z, Y), b = this.ground(x, z + e, Y);
      w.n.set(-(a - h0) / e, 1, -(b - h0) / e); if (w.on) w.jolt = Math.max(w.jolt, Math.min(4, Math.abs(b0 - (w.b ?? b0)) / dt)); w.b = b0; w.h = h0 + b0; if (w.n.lengthSq() > 3) w.n.set(0, 1, 0); w.n.normalize();
    }
  }
  _step(h) {
    const S = this.s, IDLE = S.idle, _ = this._, u = _.u.set(0, 1, 0).applyQuaternion(this.q), F = _.F.set(0, -9.81 * this.m, 0), T = _.T.set(0, 0, 0), fwd = _.f.set(0, 0, 1).applyQuaternion(this.q), W = this.wheels;
    const sp = this.v.length(); F.addScaledVector(this.v, -S.drag * sp); const down = .55 * sp * sp; F.addScaledVector(u, -down);
    // motor
    const ratio = (this.gear > 0 ? S.gears[this.gear - 1] : S.rev) * S.final, drv = (W[0].om + W[1].om) * .5 * S.front + (W[2].om + W[3].om) * .5 * (1 - S.front), wr = drv * ratio * 9.549;
    const launch = this.thr > .05 ? 1300 + (this.gear === 1 ? S.lc : 1700) * this.thr : IDLE, tr = clamp(Math.max(wr, launch), IDLE, S.red + 400); const gl = this.shift ? 1 - this.shift / this.shLen : 1; if ((S.glide || this.blip > 0) && gl < 1) this.rpm = lerp(this.from, tr * (S.glide ? 1 : 1.03), gl * gl * (3 - 2 * gl)); else this.rpm += (tr - this.rpm) * Math.min(1, h * (this.shift ? 10 : 22));
    // Turbo (S.turbo): la presión tarda en llegar, menos cuanto más arriba, y se pierde al soltar o cambiar. Sin soplar empuja menos.
    if (S.turbo) { const b = this.boost || 0, to = (this.shift || this.gear < 1 ? 0 : this.thr) * clamp((this.rpm - 1500) / 2400, 0, 1), up = clamp((this.rpm - 2000) / 3500, 0, 1); this.boost = b + (to - b) * (1 - Math.exp(-h / (to > b ? lerp(1.1, .4, up) : lerp(.65, .27, b)))); }
    // Corte de inyección con S.corte: corta y devuelve unas once veces por segundo y la aguja rebota; sin él, corta y ya
    let bite = false; if (S.corte) { this.atLim = Math.max(0, (this.atLim || 0) - h); this.cutT = Math.max(0, (this.cutT || 0) - h); if (wr > S.red - (this.atLim > 0 ? 260 : 0) && !this.shift && this.thr > .3 && !this.cutT) { this.cutL = this.cutT = .078 + .026 * Math.random(); this.atLim = .2; this.cuts = (this.cuts || 0) + 1; } bite = this.cutT > this.cutL * .5; if (bite) { this.rpm -= (this.rpm - wr + 420) * Math.min(1, h * 26); this.cut = .06; } }
    let te = (this.shift ? S.glide || 0 : 1) * torqueAt(S.torque, this.rpm) * this.thr * (S.turbo ? 1 - S.turbo * (1 - Math.min(1, (this.boost || 0) * 1.15)) : 1); if (bite || wr > S.red + 100) { te = 0; this.cut = .06; } if (this.thr < .04 && wr > IDLE + 200) te = -32 - wr * .007;
    const spin = Math.max(W[2].slip, W[3].slip, S.front ? W[0].slip : 0, S.front ? W[1].slip : 0); this.tcs = false; if (this.assist && this.thr > .1 && spin > S.tc && !this.hand) { te *= clamp(1 - (spin - S.tc) * S.tcK, .10, 1); this.tcs = true; }
    if (sp > S.vmax) te = Math.min(te, 0);
    const axle = te * ratio * S.eff; this.load = te;
    // ruedas
    for (let i = 0; i < 4; i++) {
      const w = W[i], o = W[i ^ 1], p = _.r.copy(w.l).applyQuaternion(this.q), px = p.x + this.pos.x, py = p.y + this.pos.y, pz = p.z + this.pos.z;
      const d = ((px - w.hx) * w.n.x + (py - w.h) * w.n.y + (pz - w.hz) * w.n.z) / Math.max(.35, u.dot(w.n)), comp = this.R + this.rest * .5 - d;   // compresión del muelle
      const om0 = w.om; w.on = comp > 0; let tq = axle * (w.front ? S.front : 1 - S.front) * .5;
      const brakeT = S.brake[w.front ? 0 : 1] * this.brk + (w.front ? 0 : 3600 * this.hand); w.steer = w.front ? this.steer * (1 + ((this.steer > 0) === (i === 0) ? .06 : -.03)) : 0;
      let Fx = 0;
      if (w.on) {
        const rate = clamp((comp - w.comp) / h, -3, 3); let N = this.k * comp + (rate > 0 ? this.cB : this.cR) * rate + (comp - (o.on ? o.comp : 0)) * this.arb * .5; if (comp > this.rest) N += (comp - this.rest) * 240000; N = clamp(N, 0, 28000); w.load = N;
        // velocidad del punto de contacto
        const cp = _.a.copy(p).addScaledVector(u, -d), vel = _.b.crossVectors(this.w, cp).add(this.v), cs = Math.cos(w.steer), sn = Math.sin(w.steer);
        const lf = _.l.set(1, 0, 0).applyQuaternion(this.q), dir = _.c.set(fwd.x * cs + lf.x * sn, fwd.y * cs + lf.y * sn, fwd.z * cs + lf.z * sn); dir.addScaledVector(w.n, -dir.dot(w.n)).normalize();
        const lat = lf.crossVectors(w.n, dir), vx = vel.dot(dir), vy = vel.dot(lat), ref = Math.max(Math.abs(vx), 3.2), s = SURF[w.kind];
        const sx = (w.om * this.R - vx) / ref, sy = -vy / ref, rx = sx / .085, ry = sy / .115, rho = Math.hypot(rx, ry), aq = w.pud ? w.pud * clamp(Math.abs(vx) / 32, 0, 1) : 0, mu = s.mu * (this.wet && !w.kind ? 1 - .24 * this.wet - .32 * aq : 1) * (1.08 - .08 * N / 4000) * (this.hand && !w.front ? .82 : w.front ? 1 : S.grip);
        const curve = rho < 1 ? rho * (1.5 - .5 * rho * rho) : Math.max(.80, 1 - (rho - 1) * .035), f = mu * N * curve / Math.max(rho, 1e-4); Fx = f * rx * (tq > 0 ? w.front ? S.gf : S.gx : 1); const Fy = f * ry; w.slip = Math.abs(sx); w.rho = rho; w.vs = Math.hypot(w.om * this.R - vx, vy);
        const rr = (s.rr + aq * .085) * N * clamp(vx, -1, 1); _.pw = _.pw || V(); const Fw = _.pw.copy(dir).multiplyScalar(Fx - rr).addScaledVector(lat, Fy).addScaledVector(w.n, N); F.add(Fw); T.add(lf.crossVectors(cp, Fw));
        // ABS
        let bt = brakeT; if (this.assist && this.brk > .1 && !this.hand && Math.abs(vx) > 3 && w.om * this.R < vx * .88) { bt *= .15; this.abs = true; }
        w.om += (tq - Fx * this.R) / 1.5 * h; const db = bt / 1.5 * h; w.om = Math.abs(w.om) <= db ? 0 : w.om - Math.sign(w.om) * db;
        // evita que la integración explícita sobrepase el equilibrio de rodadura pura
        const free = vx / this.R; if ((om0 - free) * (w.om - free) < 0 && Math.abs(tq) < 60 && bt < 5) w.om = free;
      } else { w.load = 0; w.slip = 0; w.rho = 0; w.vs = 0; w.om += (tq - w.om * 1.5) / 1.5 * h; const db = brakeT / 1.5 * h; w.om = Math.abs(w.om) <= db ? 0 : w.om - Math.sign(w.om) * db; }
      w.comp = Math.max(0, comp); w.y = clamp(comp - .075, -.10, .12); w.om = clamp(w.om, -80, 260);
    }
    if (this.brk < .05) this.abs = false;
    // control de estabilidad: frena la guiñada que excede lo pedido
    if (this.assist && !this.hand && sp > 9 && W[0].on) { const v = this.v.dot(fwd), want = clamp(v * Math.tan(this.steer) / (S.zf - S.zr), -9 / sp, 9 / sp), ex = this.w.y - want; if (Math.abs(ex) > .12) T.y -= (ex - Math.sign(ex) * .12) * 5200; }
    // carrocería contra el suelo
    for (const [x, y, z] of HULL) {
      const p = _.r.set(x, y - this.cg, z).applyQuaternion(this.q), px = p.x + this.pos.x, pz = p.z + this.pos.z, gy = y < .5 ? this._hg(px, pz) : this.ground(px, pz, this.pos.y), pen = gy - (p.y + this.pos.y);
      if (pen > 0) { const vel = _.b.crossVectors(this.w, p).add(this.v), N = clamp(pen * 160000 - vel.y * 7000, 0, 60000), t = Math.hypot(vel.x, vel.z) + .1, fr = .45 * N / t; const Fw = _.c.set(-vel.x * fr, N, -vel.z * fr); F.add(Fw); T.add(_.a.crossVectors(p, Fw)); if (vel.y < -1.2) this.impact = Math.max(this.impact, -vel.y); }
    }
    // integración
    this.v.addScaledVector(F, h / this.m); const qi = _.qi.copy(this.q).invert(); T.applyQuaternion(qi); T.set(T.x / this.I.x, T.y / this.I.y, T.z / this.I.z).applyQuaternion(this.q); this.w.addScaledVector(T, h).multiplyScalar(1 - .12 * h);
    if (this.brk > .2 || this.hand || this.thr < .02) { const s = this.v.length(); if (s < .25 && this.thr < .02 && W[0].on && W[3].on) { this.v.x *= .9; this.v.z *= .9; this.v.y *= .97; this.w.multiplyScalar(.93); } }
    this.pos.addScaledVector(this.v, h); const w = this.w, q = this.q, hx = w.x * h / 2, hy = w.y * h / 2, hz = w.z * h / 2, x = q.x, y = q.y, z = q.z, s = q.w;
    q.set(x + hx * s + hy * z - hz * y, y + hy * s + hz * x - hx * z, z + hz * s + hx * y - hy * x, s - hx * x - hy * y - hz * z).normalize();
  }
  _hg(x, z) { // altura rápida a partir del plano de la rueda más próxima
    let b = 1e9, r = null; for (const w of this.wheels) { const d = (w.hx - x) ** 2 + (w.hz - z) ** 2; if (d < b) { b = d; r = w; } } return r.h - ((x - r.hx) * r.n.x + (z - r.hz) * r.n.z) / r.n.y;
  }
  // Impulso horizontal en un punto del mundo
  impulse(px, pz, jx, jz) { this.v.x += jx / this.m; this.v.z += jz / this.m; this.w.y += ((pz - this.pos.z) * jx - (px - this.pos.x) * jz) / this.I.y; }
  // Choque contra algo fijo: punto, normal unitaria (hacia el coche) y penetración
  collide(px, pz, nx, nz, pen, rest = .25, fr = .35) {
    this.pos.x += nx * pen; this.pos.z += nz * pen; const rx = px - this.pos.x, rz = pz - this.pos.z, vx = this.v.x + this.w.y * rz, vz = this.v.z - this.w.y * rx, vn = vx * nx + vz * nz; if (vn >= 0) return 0;
    const rn = rz * nx - rx * nz, j = -(1 + rest) * vn / (1 / this.m + rn * rn / this.I.y), tx = -nz, tz = nx, vt = vx * tx + vz * tz, jt = clamp(-vt * this.m * .4, -fr * j, fr * j);
    this.impulse(px, pz, nx * j + tx * jt, nz * j + tz * jt); this.impact = Math.max(this.impact, -vn); return -vn;
  }
}
const HULL = [[.8, .2, 2.15], [-.8, .2, 2.15], [.8, .2, -2.2], [-.8, .2, -2.2], [.62, 1.35, .3], [-.62, 1.35, .3], [.62, 1.3, -.8], [-.62, 1.3, -.8], [.9, .8, 0], [-.9, .8, 0]];
