// Petardazos: cuándo y cómo de fuertes. El sonido y las llamas los ponen audio.js y main.js.
// Un escape deportivo chasquea al soltar gas alto de vueltas (gasolina sin quemar en un colector caliente),
// da un golpe seco en cada subida de marcha a fondo y tabletea contra el corte de inyección.
// Con reprogramación (tuned), cada subida con gas corta el encendido y suelta una ráfaga cerrada: brap.
// Con cambio de convertidor (car.s.glide) no hay golpe al subir de marcha: así suena en la grabación del Challenger.
// Con doble embrague de serie (car.s.down) tampoco: el R8 y el 911 cortan y siguen, y el petardeo queda para soltar gas y reducir.
// car.s.crackle: 0 sin petardazos (el Challenger no los tiene en su grabación); 1 de serie; más alto, reprogramación con petardeo (antes, más rato y más fuerte).
// Dibujos del petardeo reprogramado: dado el golpe i de n (y dónde cae el distinto, m), si suena alto.
const DRAW = {
  bajos: () => false, altos: () => true,
  unAlto: (i, n, m) => i === m, unBajo: (i, n, m) => i !== m,
  altosBajos: (i, n, m) => i < m, bajosAltos: (i, n, m) => i >= m,
  tandas: (i, n, m, g) => (i / g | 0) % 2 === 0, alterna: (i) => i % 2 === 0,
};
const MOOD = [['bajos', 'bajos', 'bajos', 'unAlto'], ['tandas', 'alterna', 'altosBajos', 'bajosAltos', 'unAlto', 'unBajo'], ['altos', 'altos', 'unBajo', 'altosBajos', 'tandas']];   // pocas, medias y muchas vueltas
export class Exhaust {
  constructor(rnd = Math.random) { this.rnd = rnd; this.heat = 0; this.q = []; this.gear = 1; this.thr = 0; this.cool = 0; this.out = []; this.tuned = true; }
  // Devuelve los petardazos de este instante: [{size 0..1, bang, side}]
  update(dt, car) {
    const R = this.rnd, out = this.out; out.length = 0; const thr = car.thrIn ?? car.thr, r = car.rpm / car.s.red, K = car.s.crackle ?? 1; if (!K) { this.q.length = 0; this.gear = car.gear; return out; } this.cool -= dt;
    this.heat += (Math.min(1, car.thr * r * 1.25) - this.heat) * (1 - Math.exp(-dt / (car.thr > .3 ? .7 : 1.6)));
    if (car.gear !== this.gear) {
      if ((car.s.glide || car.s.down) && car.gear > this.gear); else if (this.tuned && car.gear > this.gear && this.gear > 0 && car.thr > .33 && r > .38) {
        const size = Math.min(1, .3 + .75 * car.thr * r + .1 * R()), len = .07 + .045 * size; this.q.push({ t: 0, size, bang: true, brap: len });   // solo sonido, sin llamas
      } else if (car.gear > this.gear && this.gear > 0 && car.thr > .55 && r > .55) { this.q.push({ t: .02, size: .65 + .35 * R(), bang: true }); if (R() < .55) this.q.push({ t: .10 + .05 * R(), size: .4 * R() + .2 }); }
      else if (!car.s.real && !car.s.golpe && car.gear < this.gear && car.gear > 0 && thr < .3 && r > .4 && this.heat > .12) for (let i = 0, n = 1 + (R() * 3 | 0); i < n; i++) this.q.push({ t: .06 + i * .07 + R() * .05, size: K > 1 ? (.15 + .85 * R()) * Math.min(1, r * 1.1) : .3 + .4 * R(), bang: K > 1 && R() < .25 });
      if (car.s.real && car.gear < this.gear && car.gear > 0 && thr < .4 && r > .36) for (let i = 0, n = 2 + (R() * 2.5 | 0), t = .2; i < n; i++, t += .05 + R() * .09) this.q.push({ t, size: (.35 + .45 * R()) * Math.min(1, r * 1.3), bang: false });      // reducción: tras el golpe de gas, petardeo corto
      this.gear = car.gear;
    }
    if (this.thr > .45 && thr < .15) this.armed = .35; this.thr += (thr - this.thr) * Math.min(1, dt * 9); if (this.armed > 0) this.armed -= dt;
    if (this.armed > 0 && thr < .15 && r > .42 / K ** .5 && this.heat > .28 / K && this.cool <= 0) {
      this.armed = 0; this.cool = .9; const len = (.35 + 1.5 * r * this.heat) * K; let t = .05 + .07 * R(); if (K > 1) this._crackle(r, len, t); else { if (R() < .5 * r + .1) this.q.push({ t, size: .8 + .2 * R(), bang: true });
      while (t < len) { const f = 1 - t / len; this.q.push({ t, size: (.25 + .75 * R() ** 1.6) * (.45 + .55 * f) }); if (R() < .3) this.q.push({ t: t + .028 + .02 * R(), size: .3 + .3 * R() }); t += (.035 + .13 * R() ** 1.4) / (.35 + .65 * f); } }
    }
    this.lim = car.cut > 0 ? (this.lim || 0) + dt : Math.max(0, (this.lim || 0) - dt * .5);          // solo si se queda contra el corte, no al rozarlo antes de cambiar
    if (car.cut > 0 && this.lim > .15 && thr > .6 && this.cool < .5) { this.cool = .58 + .06 * R(); this.q.push({ t: 0, size: .5 + .4 * R(), bang: R() < .3 }); }
    if (thr > .35) this.q = this.q.filter((p) => (p.bang && !p.lift) || p.t <= 0);
    for (const p of this.q) if ((p.t -= dt) <= 0) { p.side = R() < .5 ? 1 : -1; out.push(p); } if (out.length) this.q = this.q.filter((p) => p.t > 0); return out;
  }
  // Petardeo al soltar gas: las vueltas deciden el carácter y el azar, el dibujo. Evita repetir el último.
  _crackle(r, len, t) {
    const R = this.rnd, L = Math.max(0, Math.min(1, (r - .4) / .55)), set = MOOD[L < .34 ? 0 : L < .7 ? 1 : 2], at = []; let d = set[R() * set.length | 0]; if (d === this.draw) d = set[R() * set.length | 0]; this.draw = d;
    while (t < len) { at.push(t); t += (.045 + .15 * R() ** 1.3) / (.45 + .55 * (1 - t / len)); }
    const n = at.length, m = Math.round(n * (.25 + .5 * R())), g = 2 + (R() * 3 | 0);
    at.forEach((t, i) => { const hi = DRAW[d](i, n, m, g); this.q.push({ t, size: hi ? (.62 + .38 * L) * (.85 + .15 * R()) : (.10 + .16 * L) * (.7 + .6 * R()), bang: hi && R() < .3, lift: true }); });
  }
}
