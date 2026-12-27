import { clamp, lerp } from './util.js';

// Todo el sonido se sintetiza: motor de seis cilindros, viento, rodadura, chirrido, golpes y claxon.
export class Audio {
  constructor() { this.on = true; }
  start() {
    if (this.c) { this.c.resume(); return; } const C = window.AudioContext || window.webkitAudioContext; if (!C) return; const c = this.c = new C(), out = this.out = c.createGain(); out.gain.value = this.on ? .8 : 0;
    const comp = c.createDynamicsCompressor(); comp.threshold.value = -14; out.connect(comp).connect(c.destination);
    const sr = c.sampleRate, rpm0 = 3000, cyc = 120 / rpm0, N = 12, len = Math.round(cyc * N * sr), mk = (bright) => { const b = c.createBuffer(1, len, sr), d = b.getChannelData(0), var6 = [1, .86, .97, .82, 1.04, .9]; for (let k = 0; k < N * 6; k++) { const t0 = k / 6 * cyc * sr, a = var6[k % 6] * (.93 + Math.random() * .14); for (let i = 0; i < sr * .05; i++) { const t = i / sr, s = a * (Math.sin(t * 6.283 * 92) * Math.exp(-t * 62) + .55 * Math.sin(t * 6.283 * 205 + .6) * Math.exp(-t * 95) + bright * .5 * Math.sin(t * 6.283 * 540) * Math.exp(-t * 190) + bright * .35 * (Math.random() * 2 - 1) * Math.exp(-t * 260)); d[Math.round(t0 + i) % len] += s * .4; } } return b; };
    const loop = (b, dest, g = 0) => { const s = c.createBufferSource(); s.buffer = b; s.loop = true; const n = c.createGain(); n.gain.value = g; s.connect(n).connect(dest); s.start(); return { s, g: n.gain }; };
    this.lp = c.createBiquadFilter(); this.lp.type = 'lowpass'; this.lp.frequency.value = 900; const sh = c.createWaveShaper(), cu = new Float32Array(512); for (let i = 0; i < 512; i++) cu[i] = Math.tanh((i / 256 - 1) * 2.2); sh.curve = cu; this.lp.connect(sh).connect(out); this.e1 = loop(mk(.15), this.lp); this.e2 = loop(mk(1), this.lp);
    const nb = c.createBuffer(1, sr * 2, sr), nd = nb.getChannelData(0); for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1; this.nb = nb;
    const band = (type, f, q) => { const b = c.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; b.connect(out); const n = loop(nb, b); n.f = b.frequency; return n; };
    this.wind = band('bandpass', 500, .5); this.roll = band('lowpass', 260, .4); this.gravel = band('bandpass', 1500, .6); this.sq = band('bandpass', 820, 7); this.sq2 = band('bandpass', 1240, 10);
    this.pan = c.createPanner(); this.pan.panningModel = 'equalpower'; this.pan.distanceModel = 'inverse'; this.pan.refDistance = 6; this.pan.rolloffFactor = 1.6; this.pan.connect(out); const tf = c.createBiquadFilter(); tf.type = 'lowpass'; tf.frequency.value = 700; tf.connect(this.pan); this.tr = loop(nb, tf); this.te = loop(mk(.1), tf); this.te.s.playbackRate.value = .6;
  }
  toggle() { this.on = !this.on; if (this.c) this.out.gain.setTargetAtTime(this.on ? .8 : 0, this.c.currentTime, .05); return this.on; }
  mute(m) { if (this.c) this.out.gain.setTargetAtTime(m || !this.on ? 0 : .8, this.c.currentTime, .08); }
  thump(v) { if (!this.c || this.c.currentTime - (this.lt || 0) < .12) return; const c = this.c, t = this.lt = c.currentTime, s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain(); s.buffer = this.nb; f.type = 'lowpass'; f.frequency.value = 300 + v * 160; g.gain.setValueAtTime(clamp(v * .12, .05, 1.1), t); g.gain.exponentialRampToValueAtTime(.001, t + .15 + clamp(v * .03, 0, .4)); s.connect(f).connect(g).connect(this.out); s.start(t, Math.random(), 1); }
  honk(far = 0, dur = .45) { if (!this.c || this.c.currentTime < (this.hb || 0)) return; const c = this.c, t = c.currentTime; this.hb = t + dur + .1; for (const f of [415, 520]) { const o = c.createOscillator(), g = c.createGain(), l = c.createBiquadFilter(); o.type = 'sawtooth'; o.frequency.value = f; l.type = 'lowpass'; l.frequency.value = 2200; const a = .13 / (1 + far * .06); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(a, t + .02); g.gain.setValueAtTime(a, t + dur); g.gain.linearRampToValueAtTime(0, t + dur + .06); o.connect(l).connect(g).connect(this.out); o.start(t); o.stop(t + dur + .1); } }
  update(car, near, inside) {
    if (!this.c) return; const t = this.c.currentTime, S = (p, v, k = .04) => p.setTargetAtTime(v, t, k), r = car.rpm / 3000, th = car.shift ? .1 : car.thr, v = car.v.length();
    S(this.e1.s.playbackRate, r, .02); S(this.e2.s.playbackRate, r, .02); S(this.e1.g, .34 - th * .1); S(this.e2.g, .05 + th * .36); S(this.lp.frequency, lerp(420, 1500, clamp(r / 2.3, 0, 1)) * (1 + th * 1.4) * (inside ? .5 : 1));
    S(this.wind.g, clamp(v * v / 5200, 0, .5) * (inside ? .5 : 1)); S(this.wind.f, 320 + v * 14); const g = car.wheels.filter((w) => w.on && w.kind).length / 4, a = car.wheels.filter((w) => w.on && !w.kind).length / 4; S(this.roll.g, a * clamp(v / 60, 0, .5)); S(this.gravel.g, g * clamp(v / 22, 0, .45));
    let sl = 0; for (const w of car.wheels) if (w.on && !w.kind) sl = Math.max(sl, clamp((w.rho - 1.05) * .8, 0, 1) * clamp(w.vs / 4, 0, 1)); S(this.sq.g, sl * .55, .05); S(this.sq2.g, sl * .3, .05); S(this.sq.f, 760 + v * 5); S(this.sq2.f, 1180 + v * 6);
    if (near) { const d = 1 / this.pan.refDistance; S(this.tr.g, clamp(near.v / 30, .02, .6)); S(this.te.g, .22); S(this.te.s.playbackRate, .4 + near.v / 30); if (this.pan.positionX) { S(this.pan.positionX, near.lx); S(this.pan.positionZ, near.lz); } else this.pan.setPosition(near.lx, 0, near.lz); } else { S(this.tr.g, 0); S(this.te.g, 0); }
  }
}
