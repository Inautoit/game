// Petardazos: cuándo y cómo de fuertes. El sonido y las llamas los ponen audio.js y main.js.
// Un escape deportivo chasquea al soltar gas alto de vueltas (gasolina sin quemar en un colector caliente),
// da un golpe seco en cada subida de marcha a fondo y tabletea contra el corte de inyección.
// Con reprogramación (tuned), cada subida con gas corta el encendido y suelta una ráfaga cerrada: brap.
// Con cambio de convertidor (car.s.glide) no hay golpe al subir de marcha: así suena en la grabación del Challenger.
// Con doble embrague de serie (car.s.down) tampoco: el R8 y el 911 cortan y siguen, y el petardeo queda para soltar gas y reducir.
// car.s.crackle: 0 sin petardazos (el Challenger no los tiene en su grabación); 1 de serie; más alto, reprogramación con petardeo (antes, más rato y más fuerte).
// car.s.flare: turbo con mezcla rica (GT-R). Un solo chasquido seco al subir de marcha a fondo; al soltar gas alto de vueltas, petardazos
// y, si iba en una marcha larga, una llamarada que se queda encendida un rato (this.flame, 0..1) y los calla mientras dura.
// Dibujos del petardeo reprogramado: dado el golpe i de n (y dónde cae el distinto, m), si suena alto.
const DRAW = {
  bajos: () => false, altos: () => true,
  unAlto: (i, n, m) => i === m, unBajo: (i, n, m) => i !== m,
  altosBajos: (i, n, m) => i < m, bajosAltos: (i, n, m) => i >= m,
  tandas: (i, n, m, g) => (i / g | 0) % 2 === 0, alterna: (i) => i % 2 === 0,
};
const MOOD = [['bajos', 'bajos', 'bajos', 'unAlto'], ['tandas', 'alterna', 'altosBajos', 'bajosAltos', 'unAlto', 'unBajo'], ['altos', 'altos', 'unBajo', 'altosBajos', 'tandas']];   // pocas, medias y muchas vueltas
export class Exhaust {
  constructor(rnd = Math.random) { this.rnd = rnd; this.heat = 0; this.q = []; this.gear = 1; this.thr = 0; this.cool = this.rest = 0; this.out = []; this.tuned = true; this.flame = 0; this.fire = null; }
  // Devuelve los petardazos de este instante: [{size 0..1, bang, side}]
  update(dt, car) {
    const R = this.rnd, out = this.out; out.length = 0; this._burn(dt, car); const thr = car.thrIn ?? car.thr, r = car.rpm / car.s.red, K = car.s.crackle ?? 1; if (!K) { this.gear = car.gear; return car.s.corte ? this._late(dt, car, thr, r, this._limit(dt, car, thr)) : out; } this.cool -= dt; this.rest -= dt;
    this.heat += (Math.min(1, car.thr * r * 1.25) - this.heat) * (1 - Math.exp(-dt / (car.thr > .3 ? .7 : 1.6)));
    if (car.gear !== this.gear) {
      if (this.calm > 0 && car.gear < this.gear);      // con la llama encendida o recién apagada, reducir no petardea
      else if (car.s.flare && car.gear > this.gear && this.gear > 0) { if (this.tuned && car.thr > .6 && r > .6) this.q.push({ t: .035, size: .55 + .2 * R(), bang: true, dark: true }); }
      else if ((car.s.glide || car.s.down) && car.gear > this.gear); else if (this.tuned && car.gear > this.gear && this.gear > 0 && car.thr > .33 && r > .38) {
        const size = Math.min(1, .3 + .75 * car.thr * r + .1 * R()), len = .07 + .045 * size; this.q.push({ t: 0, size, bang: true, brap: len });   // solo sonido, sin llamas
      } else if (car.gear > this.gear && this.gear > 0 && car.thr > .55 && r > .55) { this.q.push({ t: .02, size: .65 + .35 * R(), bang: true }); if (R() < .55) this.q.push({ t: .10 + .05 * R(), size: .4 * R() + .2 }); }
      else if (!car.s.real && !car.s.golpe && car.gear < this.gear && car.gear > 0 && thr < .3 && r > .4 && this.heat > .12) for (let i = 0, n = 1 + (R() * 3 | 0); i < n; i++) this.q.push({ t: .06 + i * .07 + R() * .05, size: K > 1 ? (.15 + .85 * R()) * Math.min(1, r * 1.1) : .3 + .4 * R(), bang: K > 1 && R() < .25 });
      if (car.s.real && car.gear < this.gear && car.gear > 0 && thr < .4 && r > .36) for (let i = 0, n = 2 + (R() * 2.5 | 0), t = .2; i < n; i++, t += .05 + R() * .09) this.q.push({ t, size: (.35 + .45 * R()) * Math.min(1, r * 1.3), bang: false });      // reducción: tras el golpe de gas, petardeo corto
      this.gear = car.gear;
    }
    if (this.thr > .45 && thr < .15) this.armed = .35; this.thr += (thr - this.thr) * Math.min(1, dt * 9); if (this.armed > 0) this.armed -= dt;
    if (this.armed > 0 && thr < .15 && r > .42 / K ** .5 && this.heat > .28 / K && (car.s.flare ? this.rest : this.cool) <= 0) {
      this.armed = 0; this.cool = this.rest = .9; const len = (.35 + 1.5 * r * this.heat) * K; let t = .05 + .07 * R(); if (car.s.flare) this._flare(r, car.gear); else if (K > 1) this._crackle(r, len, t); else { if (R() < .5 * r + .1) this.q.push({ t, size: .8 + .2 * R(), bang: true });
      while (t < len) { const f = 1 - t / len; this.q.push({ t, size: (.25 + .75 * R() ** 1.6) * (.45 + .55 * f) }); if (R() < .3) this.q.push({ t: t + .028 + .02 * R(), size: .3 + .3 * R() }); t += (.035 + .13 * R() ** 1.4) / (.35 + .65 * f); } }
    }
    this.lim = car.cut > 0 ? (this.lim || 0) + dt : Math.max(0, (this.lim || 0) - dt * .5);          // solo si se queda contra el corte, no al rozarlo antes de cambiar
    if (car.cut > 0 && this.lim > .15 && thr > .6 && this.cool < .5) { this.cool = .58 + .06 * R(); this.q.push({ t: 0, size: .5 + .4 * R(), bang: R() < .3 }); }
    if (thr > .35) this.q = this.q.filter((p) => (p.bang && !p.lift) || p.t <= 0);
    for (const p of this.q) if ((p.t -= dt) <= 0) { p.side = R() < .5 ? 1 : -1; out.push(p); } if (out.length) this.q = this.q.filter((p) => p.t > 0); return out;
  }
  // GT-R al soltar: petardazos, y alguno con fogonazo. Solo en tercera o más y a punto de cambiar (hold): en uno se queda la llama y callan, solo se oye
  // el fuego; al apagarse quedan muy pocos. Cada vez distinto: cuántos antes, en cuál prende, cuánto aguanta y el ritmo.
  _flare(r, gear) {
    const R = this.rnd, c = (x) => Math.max(0, Math.min(1, x)), P = c((r - .5) / .4) * ([0, .3, .5][gear] ?? 1) * c(this.heat * 1.25), hold = gear > 2 && r > .93 && this.heat > .5, gap = .10 + .07 * R();
    const add = (t, size, bang, dark, amp = 1.2) => this.q.push({ t, size, bang, dark, amp, lift: true }), loose = (t, f) => { for (let i = R() * 2.4 | 0; i > 0; i--) add(t + .03 + .09 * R(), (.25 + .3 * R()) * f, false, true); };
    let t = .05; if (!hold) {      // sin llama: pocos, pero secos y claros (amp), y alguno con fogonazo
      for (let n = 2 + (R() * (1.5 + 2.5 * P) | 0), i = 0; n > 0; n--, i++, t += gap * (.9 + 1.5 * R())) { const fire = R() < .15 + .25 * P; add(t, (.72 + .28 * R()) * (1 - .06 * i), fire || R() < .35, !fire, 1.5); if (R() < .3) add(t + .04 + .05 * R(), .5, false, true, 1.3); } return; }
    for (let n = 2 + (R() * 6 | 0); n > 0; n--) { const fire = R() < .45; add(t, fire ? .75 + .25 * R() : .5 + .35 * R(), fire || R() < .3, !fire); if (n > 1) loose(t, 1); t += gap * (.7 + 1.1 * R()); }
    const len = (.45 + .9 * c((r - .93) / .07) + .35 * Math.min(2, gear - 3)) * (.35 + .65 * c((this.heat - .5) / .45)) * (.65 + .8 * R()); add(t, 1, true);      // más larga cuanto más arriba, más larga la marcha y más rato a fondo
    this.fire = { t: -t - .02, len, k: 1 }; t += len + .10 + .06 * R();      // el que prende la llama; mientras dura no hay petardazos
    for (let n = 1 + (R() * 3 | 0), f = .75; n > 0; n--, f *= .75, t += gap * (1 + 1.2 * R())) add(t, f * (.8 + .2 * R()), R() < .4, R() < .8);
  }
  // La llama que se queda: prende tras el primer estallido, aguanta y se va encogiendo; al volver a dar gas se apaga
  _burn(dt, car) {
    const f = this.fire; let to = 0; if (f) { f.t += dt; if (f.t > f.len || (car.thrIn ?? car.thr) > .35 || !car.s.flare) this.fire = null; else if (f.t > 0) to = f.k * Math.min(1, (1 - f.t / f.len) * 3.5); }
    this.calm = this.fire ? 1.6 : Math.max(0, (this.calm || 0) - dt);
    this.flame += (to - this.flame) * (1 - Math.exp(-dt * (to > this.flame ? 22 : 12))); if (this.flame < .004) this.flame = 0;
  }
  // Contra el corte (car.s.corte): un petardazo de escape por cada corte de inyección, «papapapapa», con fuerza desigual
  _limit(dt, car, thr) {
    const R = this.rnd, out = this.out, n = car.cuts || 0; if (n === this.cuts) return out; const first = this.cuts !== undefined; this.cuts = n;
    if (first && !car.shift && thr > .6) { const bang = R() < .22; out.push({ t: 0, amp: bang ? 1.4 : 1.75, size: bang ? .5 : .36 + .18 * R(), bang, dark: R() < .45, side: R() < .5 ? 1 : -1 }); }
    return out;
  }
  // Supra al soltar muy arriba: cuando acaba el stu-tu-tu, unos petarditos flojos y luego uno o dos gordos, secos y con chispazo. Al volver a dar gas se callan.
  _late(dt, car, thr, r, out) {
    const R = this.rnd; if (thr > .6 && r > .5 && !car.shift) this.push = Math.min(1, (this.push || 0) + dt * 2); else if (thr > .15) this.push = Math.max(0, (this.push || 0) - dt);
    if (thr > .3) this.q.length = 0;
    if (thr < .15 && this.push) { if (r > .88 && this.push > .6 && car.gear > 0) {
      let t = .42 + .1 * R(); for (let n = 3 + (R() * 4 | 0); n > 0; n--, t += .06 + .11 * R() ** 1.3) this.q.push({ t, size: .15 + .25 * R(), amp: .75, bang: false, dark: true });
      t += .1 + .25 * R(); this.q.push({ t, size: 1, amp: 3, bang: true, seco: true }); if (R() < .45) this.q.push({ t: t + .13 + .4 * R(), size: .9 + .1 * R(), amp: 2.8, bang: true, seco: true });
    } this.push = 0; }
    for (const p of this.q) if ((p.t -= dt) <= 0) { p.side = R() < .5 ? 1 : -1; out.push(p); } this.q = this.q.filter((p) => p.t > 0); return out;
  }
  // Petardeo al soltar gas: las vueltas deciden el carácter y el azar, el dibujo. Evita repetir el último.
  _crackle(r, len, t) {
    const R = this.rnd, L = Math.max(0, Math.min(1, (r - .4) / .55)), set = MOOD[L < .34 ? 0 : L < .7 ? 1 : 2], at = []; let d = set[R() * set.length | 0]; if (d === this.draw) d = set[R() * set.length | 0]; this.draw = d;
    while (t < len) { at.push(t); t += (.045 + .15 * R() ** 1.3) / (.45 + .55 * (1 - t / len)); }
    const n = at.length, m = Math.round(n * (.25 + .5 * R())), g = 2 + (R() * 3 | 0);
    at.forEach((t, i) => { const hi = DRAW[d](i, n, m, g); this.q.push({ t, size: hi ? (.62 + .38 * L) * (.85 + .15 * R()) : (.10 + .16 * L) * (.7 + .6 * R()), bang: hi && R() < .3, lift: true }); });
  }
}
