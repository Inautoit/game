// Petardazos: cuándo y cómo de fuertes. El sonido y las llamas los ponen audio.js y main.js.
// Un escape deportivo chasquea al soltar gas alto de vueltas (gasolina sin quemar en un colector caliente),
// da un golpe seco en cada subida de marcha a fondo y tabletea contra el corte de inyección.
// Con reprogramación (tuned), cada subida con gas corta el encendido y suelta una ráfaga cerrada rematada con un estallido: brap.
// car.s.crackle: 1 de serie; más alto, reprogramación con petardeo (antes, más rato y más fuerte).
export class Exhaust {
  constructor(rnd = Math.random) { this.rnd = rnd; this.heat = 0; this.q = []; this.gear = 1; this.thr = 0; this.cool = 0; this.out = []; this.tuned = true; }
  // Devuelve los petardazos de este instante: [{size 0..1, bang, side}]
  update(dt, car) {
    const R = this.rnd, out = this.out; out.length = 0; const thr = car.thrIn ?? car.thr, r = car.rpm / car.s.red, K = car.s.crackle || 1; this.cool -= dt;
    this.heat += (Math.min(1, car.thr * r * 1.25) - this.heat) * (1 - Math.exp(-dt / (car.thr > .3 ? .7 : 1.6)));
    if (car.gear !== this.gear) {
      if (this.tuned && car.gear > this.gear && this.gear > 0 && car.thr > .33 && r > .38) {
        const size = Math.min(1, .3 + .75 * car.thr * r + .1 * R()), len = .07 + .045 * size; this.q.push({ t: 0, size, bang: true, brap: len });   // solo sonido, sin llamas
      } else if (car.gear > this.gear && this.gear > 0 && car.thr > .55 && r > .55) { this.q.push({ t: .02, size: .65 + .35 * R(), bang: true }); if (R() < .55) this.q.push({ t: .10 + .05 * R(), size: .4 * R() + .2 }); }
      else if (car.gear < this.gear && car.gear > 0 && thr < .3 && r > .4 && this.heat > .12) for (let i = 0, n = 1 + (R() * 3 | 0); i < n; i++) this.q.push({ t: .06 + i * .07 + R() * .05, size: Math.min(1, (.3 + .4 * R()) * K), bang: K > 1 && R() < .35 });
      this.gear = car.gear;
    }
    if (this.thr > .45 && thr < .15) this.armed = .35; this.thr += (thr - this.thr) * Math.min(1, dt * 9); if (this.armed > 0) this.armed -= dt;
    if (this.armed > 0 && thr < .15 && r > .42 / K ** .5 && this.heat > .28 / K && this.cool <= 0) {
      this.armed = 0; this.cool = .9; const len = (.35 + 1.5 * r * this.heat) * K; let t = .05 + .07 * R(); if (K > 1 || R() < .5 * r + .1) this.q.push({ t, size: .8 + .2 * R(), bang: true });
      while (t < len) { const f = 1 - t / len; this.q.push({ t, size: Math.min(1, (.25 + .75 * R() ** (1.6 / K)) * (.45 + .55 * f ** (1 / K)) * (K > 1 ? 1.15 : 1)), bang: K > 1 && R() < .22 }); if (R() < .3) this.q.push({ t: t + .028 + .02 * R(), size: .3 + .3 * R() }); t += (.035 + .13 * R() ** 1.4) / (.35 + .65 * f); }
    }
    if (car.cut > 0 && thr > .6 && this.cool < .5) { this.cool = .58 + .06 * R(); this.q.push({ t: 0, size: .5 + .4 * R(), bang: R() < .3 }); }
    if (thr > .35) this.q = this.q.filter((p) => p.bang || p.t < .03);
    for (const p of this.q) if ((p.t -= dt) <= 0) { p.side = R() < .5 ? 1 : -1; out.push(p); } if (out.length) this.q = this.q.filter((p) => p.t > 0); return out;
  }
}
