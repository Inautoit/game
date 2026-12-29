import { clamp, lerp } from '../util.js';
// Lo que suena cuando te pasan los que corren: grabaciones reales de cada coche, por el lado por el que van, con efecto Doppler. Tres a la vez como mucho.
export class Paso {
  constructor() { this.v = []; }
  async load(c, out) {
    this.busy = true; try { const b = new URL('../../assets/snd/', import.meta.url).href, [w, j] = await Promise.all([fetch(b + 'bandas.wav').then((r) => r.arrayBuffer()), fetch(b + 'bandas.json').then((r) => r.json())]), pcm = new Int16Array(w.slice(44)), cut = ([a, n, r]) => { const q = c.createBuffer(1, n, j.sr), d = q.getChannelData(0); for (let i = 0; i < n; i++) d[i] = pcm[a + i] / 32768; return { b: q, r }; }; this.B = {}; for (const k in j) if (k !== 'sr') { const q = j[k]; this.B[k] = { on: q.on.map(cut), off: q.off.map(cut), pop: q.pop.map(cut), bov: (q.bov || []).map(cut), top: q.top }; }
      for (let i = 0; i < 3; i++) { const p = c.createPanner(), f = c.createBiquadFilter(), g = c.createGain(); p.panningModel = 'equalpower'; p.distanceModel = 'inverse'; p.refDistance = 7; p.rolloffFactor = 1.25; f.type = 'lowpass'; f.frequency.value = 9000; g.gain.value = 0; g.connect(f).connect(p).connect(out); this.v.push({ p, f, g, who: null, L: [] }); } this.c = c; } catch (e) { console.warn('Sin sonido de paso', e); }
  }
  _take(v, car) { const c = this.c; for (const l of v.L) { l.g.gain.setTargetAtTime(0, c.currentTime, .05); l.s.stop(c.currentTime + .3); } v.L = []; v.who = car; if (!car) return; const B = this.B[car.c.model], add = (e, off) => { const s = c.createBufferSource(), g = c.createGain(); s.buffer = e.b; s.loop = true; g.gain.value = 0; s.connect(g).connect(v.g); s.start(0, Math.random() * e.b.duration); v.L.push({ s, g, r: e.r, off }); }; B.on.forEach((e) => add(e, 0)); B.off.forEach((e) => add(e, 1)); v.bang = car.bang || 0; v.ev = 0; }
  _one(v, e, vol, rate = 1) { const s = this.c.createBufferSource(), g = this.c.createGain(); s.buffer = e.b; s.playbackRate.value = rate; g.gain.value = vol; s.connect(g).connect(v.p); s.start(); }
  // cars: los que corren cerca; me: coche del jugador; rel: posición respecto a él
  update(cars, me, rel, inside, on) {
    const c = this.c; if (!c) return; const t = c.currentTime, S = (p, q, k = .035) => p.setTargetAtTime(q, t, k); for (const q of cars) { q.r = rel(q.x, q.z); q.rk = q.r.d - (this.v.some((v) => v.who === q) ? 14 : 0); } const L = on ? cars.sort((a, b) => a.rk - b.rk).slice(0, 3) : [];
    for (const v of this.v) if (v.who && !L.includes(v.who)) { this._take(v, null); S(v.g.gain, 0); } for (const q of L) if (!this.v.some((v) => v.who === q)) { const v = this.v.find((o) => !o.who); if (v) this._take(v, q); }
    for (const v of this.v) { const q = v.who; if (!q) continue; const B = this.B[q.c.model], d = Math.max(1, q.r.d), ux = (q.x - me.pos.x) / d, uz = (q.z - me.pos.z) / d, dv = (Math.sin(q.h) * q.v - me.v.x) * ux + (Math.cos(q.h) * q.v - me.v.z) * uz, dop = clamp(343 / (343 + dv), .8, 1.25), rpm = B.top * lerp(.38, 1.01, clamp((q.rev - .35) / .65, 0, 1)), n = v.L.length - 1;
      if (v.p.positionX) { S(v.p.positionX, q.r.x); S(v.p.positionZ, q.r.z); } else v.p.setPosition(q.r.x, 0, q.r.z); let i = 0; while (i < n - 2 && rpm > v.L[i + 1].r) i++; const k = clamp(Math.log(rpm / v.L[i].r) / Math.log(v.L[i + 1].r / v.L[i].r), 0, 1), th = clamp(q.thr, 0, 1);
      v.L.forEach((l, j) => { S(l.s.playbackRate, clamp(rpm / l.r, .5, 2) * dop); S(l.g.gain, l.off ? Math.sqrt(1 - th) * .8 : Math.sqrt(th) * (j === i ? Math.cos(k * 1.5708) : j === i + 1 ? Math.sin(k * 1.5708) : 0)); }); S(v.g.gain, 1.5 * (.6 + .5 * th) * (inside ? .62 : 1), .05); S(v.f.frequency, (inside ? 2600 : 11000) / (1 + d / 130));
      if ((q.bang || 0) > v.bang) { v.bang = q.bang; if (B.pop.length) this._one(v, B.pop[Math.random() * B.pop.length | 0], (inside ? .9 : 1.6) * (.6 + Math.random() * .7), .92 + Math.random() * .16); }
      if (q.ev) { if (q.ev === 'cambio' && B.bov.length && d < 80) this._one(v, B.bov[0], .9); q.ev = ''; } }
  }
}
