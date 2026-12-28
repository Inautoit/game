import * as THREE from 'three';
import { GeoBuilder, clamp, lerp, vertexMat } from './util.js';
import { LANE } from './roads.js';

// Cinemática del control. Es un guion (una función que avanza fotograma a fotograma): llega el coche, el agente lo para, mira ruedas
// y escape, pide la documentación y eliges. O solo te mira y te deja pasar. El coche lo conduce la propia escena.
const $ = (i) => document.getElementById(i), ease = (t) => t * t * (3 - 2 * t);
export class Cine {
  constructor(scene, car, police, audio, api) {
    Object.assign(this, { car, police, audio, api, on: false, inside: false, M: new THREE.Matrix4(), v: new THREE.Vector3(), w: new THREE.Vector3(), eye: new THREE.Vector3(), at: new THREE.Vector3(), fov: 45, run: null, pick: '', skip: false, hold: 0 });
    // brazo del conductor: manga, mano y carné, con el puño en el origen y los dedos hacia +z
    const g = new GeoBuilder(), skin = 0xc98f6b, R = (x, y, z, rx = 0, ry = 0, rz = 0) => new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz)).setPosition(x, y, z), C = (a, b, h) => new THREE.CylinderGeometry(a, b, h, 12, 1), S = (r) => new THREE.SphereGeometry(r, 12, 9);
    g.add(C(.040, .060, .46), R(0, -.005, -.27, Math.PI / 2), 0x20262e, .9).add(C(.043, .043, .03), R(0, -.003, -.045, Math.PI / 2), 0x161a20, .9).add(C(.027, .030, .07), R(0, 0, -.01, Math.PI / 2), skin, .6);
    const palm = R(0, 0, .055); palm.scale(new THREE.Vector3(1, .42, 1.15)); g.add(S(.046), palm, skin, .6);
    for (let i = 0; i < 4; i++) { const x = -.030 + i * .020, l = [.052, .064, .066, .056][i]; g.add(C(.0088, .0098, l), R(x, -.010, .098 + l * .32, Math.PI / 2 + .25), skin, .6).add(S(.0088), R(x, -.018, .098 + l * .80), skin, .6); }
    g.add(C(.0105, .012, .058), R(-.030, .014, .088, Math.PI / 2 - .1, 0, .35), skin, .6).add(S(.0105), R(-.021, .017, .116), skin, .6);
    const mat = vertexMat({ side: THREE.DoubleSide }); this.arm = new THREE.Mesh(g.build(), mat); const c = new GeoBuilder().box(.092, .0025, .062, 0, 0, 0, 0xe7c3c9, .35).box(.024, .0032, .030, -.028, 0, .004, 0x8e6a58, .5).box(.090, .0030, .009, 0, 0, -.023, 0x7b9cc4, .4); for (const z of [-.006, .004, .014]) c.box(.040, .0031, .003, .018, 0, z, 0x4a4f58, .5);
    this.card = new THREE.Mesh(c.build(), mat); for (const m of [this.arm, this.card]) { m.matrixAutoUpdate = false; m.frustumCulled = false; m.castShadow = true; m.matrix.makeScale(0, 0, 0); scene.add(m); }
    $('cgive').onclick = () => { this.pick = 'dar'; }; $('cflee').onclick = () => { this.pick = 'huir'; }; $('cskip').onclick = () => { this.skip = true; };
  }
  // Coordenadas del coche: x hacia el lado del conductor (en coches con volante a la derecha, a la derecha), z hacia delante
  loc(x, y, z, o = new THREE.Vector3()) { return o.set(x * this.side, y - this.car.cg, z - this.car.s.zo).applyQuaternion(this.car.q).add(this.car.pos); }
  shot(ex, ey, ez, ax, ay, az, fov = 42) { this.view = () => { this.loc(ex, ey, ez, this.eye); this.loc(ax, ay, az, this.at); this.fov = fov; }; }
  start(kind, C) {
    this.police.mark.position.y = -500; this.C = C; this.side = Math.sign(C.eye[0]) || 1; this.on = true; this.pick = ''; this.skip = this.taken = false; this.t = 0; this.ctl = null; this.inside = false; $('cskip').hidden = kind !== 'stop'; $('cpick').hidden = true; this.sub(''); document.body.classList.add('cine'); this.run = kind === 'stop' ? this.stop() : this.pass(); this.api.show('cine'); this.update(0);
  }
  end(st) { this.on = false; this.police.mark.position.y = 0; this.inside = false; this.run = null; for (const m of [this.arm, this.card]) m.matrix.makeScale(0, 0, 0); this.sub(''); $('cpick').hidden = true; this.police.resume(st); this.api.show('drive'); this.api.cut(); }
  sub(t) { $('csub').textContent = t; $('csub').hidden = !t; }
  *wait(t) { while (t > 0 && !this.skip) t -= yield; }
  *say(k, t) { this.sub(t); const d = this.audio.say(k); yield* this.wait(d + .25); this.sub(''); }
  // Lleva al agente por puntos en coordenadas del coche
  *walk(...P) { const a = this.police.man[0]; a.look = false; for (const [x, z] of P) { const p = this.loc(x, 0, z); a.tx = p.x; a.tz = p.z; if (this.skip) { a.x = p.x; a.z = p.z; continue; } let t = 6; while (Math.hypot(a.x - a.tx, a.z - a.tz) > .1 && t > 0 && !this.skip) t -= yield; if (this.skip) { a.x = a.tx; a.z = a.tz; } } }
  face(x, z) { const a = this.police.man[0], p = this.loc(x, 0, z); a.face = Math.atan2(p.x - a.tx, p.z - a.tz); }
  pose(o) { this.police.man[0].want = { c: 0, b: 0, r: 0, k: 0, ...o }; }

  *approach(goal, slow) { const p = this.police, c = p.c; for (let q = 0; q < 16;) { const d = p.ahead(); if (goal(d)) return; this.ctl = (o) => { const v = this.car.speed, w = slow(d); o.thr = v < w - .4 ? clamp((w - v) * .3, .12, .5) : 0; o.brk = v > w + .15 ? clamp((v - w) * .32, .05, .9) : 0; o.hand = false; return o; }; q += yield; } }      // con tope, por si hay un coche parado delante
  roadView(lat, u, h, tl, tu, th, fov) { this.view = () => { const p = this.police, c = p.c, a = p._lat(c.e, c.s + u * c.dir, c.dir, lat, {}); this.eye.set(a.x, p.t.ground(a.x, a.z) + h, a.z); const b = this.car.pos; this.at.set(b.x, b.y + th, b.z); this.fov = fov; }; }

  // Te mira y te deja pasar
  *pass() {
    const near = (v) => clamp((this.police.gap() - 9) * .7, 0, v), a = this.police.man[0]; a.look = true; a.mode = 0; this.roadView(HWR + 1.0, 4.2, 1.72, 0, 0, .35, 46); yield* this.approach((d) => d < 13, () => near(8.5)); a.mode = 4; let said = 0;
    yield* this.approach((d) => { if (!said && d < 9) { said = 1; this.sub('«Venga, pasa, pasa»'); this.audio.say('pasa'); } return d < -7; }, () => near(7.5)); this.end('pass');
  }
  *stop() {
    const p = this.police, a = p.man[0], Z = this.car.s, zf = Z.zf + Z.zo, zr = Z.zr + Z.zo, tail = this.C.pipes[3]; a.want = {}; a.look = true; a.want = null; a.mode = 3; p._to(0, 0, LANE); const late = p.ahead() < 3; this.audio.say('alto'); this.sub('«¡Alto! ¡Para el coche aquí!»');
    // 1. llega el coche
    this.roadView(LANE + 1.5, 3.6, 1.75, 0, 0, .3, 44); let t = 0; const stopAt = 6.4; yield* this.approach((d) => { t++; if (t === 78) this.sub(''); return this.car.speed < .35 && (late || d < stopAt + 2.5); }, (d) => late ? 0 : Math.min(13, Math.sqrt(Math.max(0, 2 * 3 * (d - stopAt))))); this.ctl = (o) => Object.assign(o, { thr: 0, brk: 0, steer: 0, hand: true }); this.sub(''); a.mode = 0; if (late) { const q = this.loc(1.9, 0, 6.5); a.x = a.tx = q.x; a.z = a.tz = q.z; } yield* this.wait(late ? .1 : .5);
    // 2. se acerca y mira la rueda delantera
    this.shot(2.9, 1.35, 6.6, .5, .75, 1.4, 44); yield* this.walk([1.75, 4.2]); this.face(.4, 1.5); const f = this.say('buenas', '«Muy buenas. Control de policía. Voy a echarle un vistazo al coche»'); yield* f;
    yield* this.walk([1.78, zf + .15]); this.shot(3.5, 1.15, zf + 2.9, 1.25, .92, zf + .1, 42); this.face(.3, zf); this.pose({ c: -1, b: .10 }); yield* this.wait(.9); yield* this.say('suspension', '«A ver esa suspensión… Uf. Esto va muy bajo»'); yield* this.wait(.9); this.pose({});
    // 3. va hacia atrás y mira el escape
    this.shot(3.9, 1.15, -4.6, .5, .55, -.9, 46); yield* this.wait(.35); yield* this.walk([1.85, zr - .1], [1.55, tail - .75], [.62, tail - .95]); this.face(.5, tail); this.shot(-2.0, .85, tail - 2.9, .35, .92, tail - .45, 45); this.pose({ c: -1, b: .10 }); yield* this.wait(.9); yield* this.say('escape', '«¿Y este escape? Madre mía, lo que tiene que sonar esto»'); yield* this.wait(.5); this.pose({});
    // 4. ventanilla: documentación o largarse
    this.shot(3.6, 1.3, -3.6, .6, .75, .4, 44); yield* this.wait(.3); const E = this.C.eye, wz = E[2] + .09, low = clamp((1.09 - E[1]) / .06, 0, 1), C0 = .5 + .15 * low; yield* this.walk([1.6, tail - .55], [1.62, zr], [1.86, wz]); this.face(0, wz); this.skip = false; $('cskip').hidden = true;
    const ex = Math.abs(E[0]); this.inside = true; this.pose({ b: 1.0, c: C0 }); this.shot(ex - .20, E[1] + .03 - .07 * low, E[2] - .02, 1.4, E[1] - .06, wz + .02, 43); yield* this.wait(.45); this.sub('«Venga, enséñame la documentación»'); this.audio.say('papeles'); $('cpick').hidden = false; $('cgive').focus({ preventScroll: true }); this.pick = '';
    while (!this.pick) yield; $('cpick').hidden = true; this.sub(''); if (this.pick === 'huir') { this.audio.say('eh'); return this.end('flee'); }
    // la mano saca la documentación, la coge, la mira y la devuelve
    const H = (k, card) => { const e = ease(clamp(k, 0, 1)), x = lerp(ex + .02, ex + .53, e), y = lerp(E[1] - .52, E[1] - .17, e), z = lerp(E[2] + .30, wz + .02, e); this.hand(x, y, z, this.arm, 0); if (card) this.hand(x + .165, y + .034, z + .004, this.card, .73); }, move = function* (a0, a1, T, card) { for (let q = 0; q < T; q += yield) H(lerp(a0, a1, q / T), card); H(a1, card); };
    yield* move(0, 1, .85, true); this.pose({ b: 1.0, c: C0, r: 1 }); yield* this.wait(.45); this.taken = true; yield* move(1, 0, .55, false); this.arm.matrix.makeScale(0, 0, 0); this.pose({ b: .85, c: C0, k: 1 }); yield* this.wait(.7);
    yield* this.say(p.count ? 'multas' : 'regla', p.count ? '«A ver… Uy, tienes multas de radar. A ver si levantamos el pie»' : '«A ver, a ver… Vale. Está todo en regla»'); this.pose({ b: 1.0, c: C0, r: 1 }); yield* move(0, 1, .6, false); yield* this.wait(.15); this.taken = false; yield* move(1, 0, .75, true); this.arm.matrix.makeScale(0, 0, 0); this.card.matrix.makeScale(0, 0, 0);
    this.pose({ b: 1.0, c: C0 }); yield* this.say('sigue', '«Puedes seguir, pero despacito. Y que no te escuche»'); this.pose({}); this.end('free');
  }
  hand(x, y, z, m, up) { this.M.makeRotationFromEuler(new THREE.Euler(-.10 - up, Math.PI / 2 * this.side, 0, 'YXZ')); this.loc(x, y, z, this.v); m.matrix.makeRotationFromQuaternion(this.car.q).multiply(this.M).setPosition(this.v); }
  update(dt) { this.t += dt; if (this.run) this.run.next(dt); if (this.taken && this.on) this.police.men.held(0, this.police.man[0], this.card); if (this.on) this.view?.(); }
}
const HWR = 3.7;
