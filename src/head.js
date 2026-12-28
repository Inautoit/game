import * as THREE from 'three';
import { clamp, lerp } from './util.js';
// La cabeza del conductor: un peso sobre un muelle (el cuello) que se va adelante al frenar, atrás al acelerar y hacia fuera en las curvas,
// da un respingo en los baches y busca con la vista la salida de la curva.
const K = 95, D = 11, KY = 420, DY = 19;                              // el cuello cede despacio; de arriba abajo, el asiento es más duro
export class Head {
  constructor() { this.on = true; this.p = new THREE.Vector3(); this.v = new THREE.Vector3(); this.a = new THREE.Vector3(); this.reset(); this._ = new THREE.Vector3(); }
  reset() { this.p.set(0, 0, 0); this.v.set(0, 0, 0); this.yaw = this.nod = this.roll = this.sx = this.sy = this.amp = 0; this.pit = null; this.t = 0; }
  // turn: ángulo hasta el punto de la carretera al que mira el conductor
  update(dt, car, turn) {
    if (!dt) return; const _ = this._, g = car.g, ax = (x, y, z) => clamp(g.dot(_.set(x, y, z).applyQuaternion(car.q)), -2.5, 2.5), k = 1 - Math.exp(-dt * 14), a = this.a, sp = car.v.length();
    a.x = lerp(a.x, ax(1, 0, 0), k); a.y = lerp(a.y, ax(0, 1, 0), 1 - Math.exp(-dt * 45)); a.z = lerp(a.z, ax(0, 0, 1), k);
    const n = Math.ceil(dt / .006), h = dt / n, p = this.p, v = this.v; for (let i = 0; i < n; i++) { v.x += ((-a.x * .042 - p.x) * K - v.x * D) * h; v.z += ((-a.z * .062 - p.z) * K - v.z * D) * h; v.y += ((-a.y * .022 - p.y) * KY - v.y * DY) * h; p.addScaledVector(v, h); }
    p.x = clamp(p.x, -.08, .08); p.y = clamp(p.y, -.045, .035); p.z = clamp(p.z, -.10, .10);
    this.nod = p.z * -.42 + p.y * .25; this.roll = -p.x * .55;
    // el cuello compensa parte del cabeceo de la carrocería y deja el horizonte más quieto
    const pit = Math.asin(clamp(_.set(0, 0, 1).applyQuaternion(car.q).y, -1, 1)); this.pit = this.pit === null ? pit : lerp(this.pit, pit, 1 - Math.exp(-dt * 5)); this.level = clamp((this.pit - pit) * .6, -.03, .03);
    this.yaw = lerp(this.yaw, sp > 2 && car.gear > 0 ? clamp(turn, -.42, .42) : 0, 1 - Math.exp(-dt * 4.5));
    // vibración: crece con la velocidad y con lo roto que esté el suelo
    const q = clamp((sp - 24) / 46, 0, 1); this.amp = lerp(this.amp, q * q * .0016 + clamp(car.rough, 0, 2) * .0023 * clamp(sp / 8, 0, 1), 1 - Math.exp(-dt * 10)); const t = this.t += dt * (1 + q * .25);
    this.sx = (Math.sin(t * 71) + .7 * Math.sin(t * 103 + 1.3) + .5 * Math.sin(t * 47 + 4)) * this.amp; this.sy = (Math.sin(t * 61 + 2) + .6 * Math.sin(t * 89)) * this.amp * .6;
  }
}
