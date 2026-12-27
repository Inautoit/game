import { clamp, lerp } from './util.js';

// Motor y escape: grabaciones reales de BMW (ver assets/README.md). Se cruzan bucles afinados a rpm fijas,
// con gas y en retención. Viento, rodadura, chirrido, golpes y claxon se sintetizan.
export class EngineSound {
  constructor(c, wav, info, out, loud = 0, direct = out) {          // loud: petardeo reforzado, que además se salta el compresor por `direct`
    const pcm = new Int16Array(wav.slice(44)), cut = ([a, n]) => { const b = c.createBuffer(1, n, info.sr), d = b.getChannelData(0); for (let i = 0; i < n; i++) d[i] = pcm[a + i] / 32768; return b; };
    this.c = c; this.loud = loud; this.snaps = (info.snap || []).map(cut); this.braps = (info.brap || []).map(cut); this.pops = info.pop.map(cut); this.bangs = info.bang.map(cut); this.last = -1;
    const F = (type, f, g = 0, q = .7) => { const b = c.createBiquadFilter(); b.type = type; b.frequency.value = f; b.gain.value = g; b.Q.value = q; return b; };
    this.bus = c.createGain(); this.bus.gain.value = 1; this.low = F('lowshelf', 170, 5); this.lp = F('lowpass', 7000); const sh = c.createWaveShaper(), cu = new Float32Array(1024); for (let i = 0; i < 1024; i++) cu[i] = Math.tanh((i / 512 - 1) * 1.7) / 1.1; sh.curve = cu; sh.oversample = '2x';
    this.bus.connect(sh).connect(this.low).connect(this.lp).connect(this.duck = c.createGain()).connect(out);
    // petardazos: directo más un rebote breve en la montaña
    this.pop = c.createGain(); this.popLp = F('lowpass', 9000); this.pop.gain.value = loud || 1; this.pop.connect(this.popLp).connect(direct); const dl = c.createDelay(1), dg = c.createGain(), df = F('lowpass', 1500); dl.delayTime.value = .21; dg.gain.value = .22; this.brapIn = c.createGain(); this.brapIn.gain.value = loud || 1; this.brapLp = F('lowpass', 9000); this.brapIn.connect(this.brapLp).connect(direct);      // el brap grabado lleva su propio volumen y va sin eco: repetido parecía otro cambio
    this.popLp.connect(dl).connect(df).connect(dg).connect(out); const d2 = c.createDelay(1), g2 = c.createGain(); d2.delayTime.value = .17; g2.gain.value = .5; dg.connect(d2).connect(g2).connect(out);
    const loop = (e) => { const s = c.createBufferSource(), g = c.createGain(); s.buffer = cut(e); s.loop = true; g.gain.value = 0; s.connect(g).connect(this.bus); s.start(0, Math.random() * s.buffer.duration); this.live = (this.live || []).concat(s); return { r: e[2], s, g: g.gain, v: 0 }; };
    this.sets = {}; for (const k of ['idle', 'on', 'off', 'exh']) this.sets[k] = info[k].map(loop);
  }
  stop() { const t = this.c.currentTime; this.bus.gain.setTargetAtTime(0, t, .04); this.pop.gain.setTargetAtTime(0, t, .04); this.brapIn.gain.setTargetAtTime(0, t, .04); for (const s of this.live) s.stop(t + .3); }
  // Pesos de los dos bucles vecinos, a potencia constante
  _mix(set, rpm, amp) { const n = set.length; let i = 0; while (i < n - 1 && rpm > set[i + 1].r) i++; const t = i === n - 1 ? 0 : clamp(Math.log(rpm / set[i].r) / Math.log(set[i + 1].r / set[i].r), 0, 1); set.forEach((l, k) => { l.v = amp * (k === i ? Math.cos(t * 1.5708) : k === i + 1 ? Math.sin(t * 1.5708) : 0); }); }
  update(car, inside, t = this.c.currentTime) {
    const S = this.sets, r = car.rpm, k = clamp((r - 1000) / 1100, 0, 1), pdk = car.s.down, up2 = pdk && car.shift && !car.blip, load = (this.load = lerp(this.load ?? 0, car.blip ? 1 : car.shift ? car.thr * (car.s.glide || .15) : car.cut ? .1 : car.thr, .35)), up = clamp((r - 1500) / 5500, 0, 1);
    this._mix(S.idle, r, Math.sqrt(1 - k) * .5); this._mix(S.on, r, Math.sqrt(k * clamp(load * 1.15, 0, 1)) * (.75 + .55 * up)); const c = Math.sqrt(k * (1 - clamp(load * 1.05, 0, 1))), hi = clamp((r - 3300) / 1000, 0, 1);
    this._mix(S.off, r, c * Math.sqrt(hi) * .55); this._mix(S.exh, r, (inside ? .5 : 1) * (c * (.75 - .35 * hi) + k * load * .42));
    for (const n in S) for (const l of S[n]) { l.g.setTargetAtTime(l.v, t, .025); l.s.playbackRate.setTargetAtTime(clamp(r / l.r, .5, 1.6), t, .012); }
    const gl = car.shift && car.s.glide; this.bus.gain.setTargetAtTime((inside ? .62 : .8) * (gl ? .6 : up2 ? .72 : car.blip ? 1.5 : 1), t, pdk ? .016 : gl ? .04 : .07);      // doble embrague: corte seco al subir, golpe de gas al bajar
    this.lp.frequency.setTargetAtTime(car.s.open || (inside ? 1500 : 3800) + load * (inside ? 1700 : 5200), t, .05);      // open: filtro fijo, sin apagar el sonido por dentro ni al soltar gas
    for (const f of [this.popLp, this.brapLp]) f.frequency.setTargetAtTime(inside ? (this.loud ? 2800 : 1300) : 9500, t, .1); this.inside = inside;
  }
  // Cambio reprogramado: el motor calla un instante, el escape tabletea muy seguido y remata con un estallido
  brap(p, t = this.c.currentTime) {
    const c = this.c, k = p.size, n = 3 + Math.round(k * 3), sp = p.brap / n, rec = this.braps.length, len = rec ? .1 : p.brap + .06, d = this.duck.gain; d.cancelScheduledValues(t); d.setTargetAtTime(.05, t, .006); d.setTargetAtTime(1, t + len, rec ? .014 : .035);
    const q = !rec && this.loud ? .8 : 1, go = (b, r, g, at, len, to = this.pop) => { g *= q; const s = c.createBufferSource(), a = c.createGain(); s.buffer = b; s.playbackRate.value = r; a.gain.setValueAtTime(g, at); if (len) a.gain.setTargetAtTime(0, at + len * .3, len * .22); s.connect(a).connect(to); s.start(at); };
    if (rec) { let i = Math.random() * rec | 0; if (i === this.lb) i = (i + 1) % rec; this.lb = i; go(this.braps[i], .97 + Math.random() * .06, (.7 + 1.5 * k) * (this.loud ? 1.03 : 1), t, 0, this.brapIn); return; }      // ráfaga grabada del propio coche
    for (let i = 0; i < n; i++) go(this.bangs[i % 3], 1.25 + Math.random() * .25 - i * .04, (.9 + .9 * k) * (1 - .35 * i / n) * (.85 + Math.random() * .3), t + i * sp, sp);
    const e = t + p.brap; go(this.bangs[Math.random() * 3 | 0], .74 + Math.random() * .08, 1.3 + 1.9 * k, e); go(this.bangs[3], .55 + Math.random() * .06, .7 + 1.4 * k, e); if (k > .7) go(this.pops[0], .9, .5 * k, e + .055 + Math.random() * .02);
  }
  fire(p, t = this.c.currentTime) {
    if (p.brap) return this.brap(p, t);
    const c = this.c, set = p.bang ? this.bangs : this.pops; let i = Math.random() * set.length | 0; if (i === this.last) i = (i + 1) % set.length; this.last = i; const a = (p.bang ? 1.05 : .85) * (this.snaps.length ? .07 + .93 * p.size ** 1.35 : .25 + .75 * p.size), rate = (p.bang ? .72 : .82) + Math.random() * .3 - p.size * .06;
    const go = (b, r, g) => { const s = c.createBufferSource(), n = c.createGain(); s.buffer = b; s.playbackRate.value = r; n.gain.value = g; s.connect(n).connect(this.pop); s.start(t); }; go(set[i], rate, a); if (p.size > .55) go(this.bangs[3], .5 + Math.random() * .1, a * .55);      // cuerpo grave de los fuertes
    if (this.loud) {                                                 // chasquido propio encima y el motor se aparta un instante
      if (this.snaps.length) go(this.snaps[Math.random() * this.snaps.length | 0], .8 + Math.random() * .3, a * .8); const d = this.duck.gain; d.cancelScheduledValues(t); d.setTargetAtTime(1 - .6 * p.size, t, .004); d.setTargetAtTime(1, t + .04, .03);
    }
  }
}

// Salida propia del coche: compresor, algo de presencia (los altavoces pequeños no dan graves) y volumen, sin pelearse con viento y ruedas
export function carBus(c, dest) {
  const i = c.createGain(), k = c.createDynamicsCompressor(), p = c.createBiquadFilter(), g = c.createGain(); i.gain.value = .8; k.threshold.value = -14; p.type = 'peaking'; p.frequency.value = 2000; p.Q.value = .6; p.gain.value = 4; g.gain.value = 1.5;
  i.connect(k).connect(p).connect(g).connect(dest); i.level = (v = 1) => { g.gain.value = 1.5 * v; return i; }; return i;
}

const a0 = (car) => car.wheels.filter((w) => w.on && !w.kind).length / 4;
export class Audio {
  constructor() { this.on = true; this.base = new URL('../assets/snd/', import.meta.url).href; this.bank = {}; }
  // Cada coche trae su grabación: <nombre>.wav y <nombre>.json
  use(name, loud, vol) {
    if (this.name === name) return; this.name = name; this.loud = loud; this.vol = vol;
    const p = this.bank[name] ??= Promise.all([fetch(`${this.base}${name}.wav`).then((r) => r.arrayBuffer()), fetch(`${this.base}${name}.json`).then((r) => r.json())]).catch((e) => { console.warn('Sin grabaciones de motor, se usa el sintetizado', e); delete this.bank[name]; return null; });
    p.then(() => this._engine());
  }
  async _engine() { if (!this.c || !this.name || this.playing === this.name) return; const n = this.name, d = await this.bank[n]; if (n !== this.name || this.playing === n) return; this.eng?.stop(); this.eng = d ? new EngineSound(this.c, d[0], d[1], this.carOut.level(this.vol), this.loud, this.dry) : null; this.playing = d ? n : ''; }
  fire(p) { if (this.c && this.eng) this.eng.fire(p); }
  start() {
    if (this.c) { this.c.resume(); return; } const C = window.AudioContext || window.webkitAudioContext; if (!C) return; const c = this.c = new C(), out = this.out = c.createGain(); out.gain.value = .65; const master = this.master = c.createGain(); master.gain.value = this.on ? 1 : 0;
    const comp = c.createDynamicsCompressor(); comp.threshold.value = -14; const lim = c.createWaveShaper(), lc = new Float32Array(2049); for (let i = 0; i < 2049; i++) { const x = i / 1024 - 1, a = Math.abs(x); lc[i] = Math.sign(x) * (a < .7 ? a : .7 + .27 * Math.tanh((a - .7) / .27)); } lim.curve = lc; out.connect(comp).connect(master).connect(lim).connect(c.destination);   // el limitador evita que los estallidos saturen
    this._space(c, master); this.carOut = carBus(c, this.dry); this._engine();
    const sr = c.sampleRate, rpm0 = 3000, cyc = 120 / rpm0, N = 12, len = Math.round(cyc * N * sr), mk = (bright) => { const b = c.createBuffer(1, len, sr), d = b.getChannelData(0), var6 = [1, .86, .97, .82, 1.04, .9]; for (let k = 0; k < N * 6; k++) { const t0 = k / 6 * cyc * sr, a = var6[k % 6] * (.93 + Math.random() * .14); for (let i = 0; i < sr * .05; i++) { const t = i / sr, s = a * (Math.sin(t * 6.283 * 92) * Math.exp(-t * 62) + .55 * Math.sin(t * 6.283 * 205 + .6) * Math.exp(-t * 95) + bright * .5 * Math.sin(t * 6.283 * 540) * Math.exp(-t * 190) + bright * .35 * (Math.random() * 2 - 1) * Math.exp(-t * 260)); d[Math.round(t0 + i) % len] += s * .4; } } return b; };
    const loop = (b, dest, g = 0) => { const s = c.createBufferSource(); s.buffer = b; s.loop = true; const n = c.createGain(); n.gain.value = g; s.connect(n).connect(dest); s.start(); return { s, g: n.gain }; };
    this.lp = c.createBiquadFilter(); this.lp.type = 'lowpass'; this.lp.frequency.value = 900; const sh = c.createWaveShaper(), cu = new Float32Array(512); for (let i = 0; i < 512; i++) cu[i] = Math.tanh((i / 256 - 1) * 2.2); sh.curve = cu; this.lp.connect(sh).connect(out); this.e1 = loop(mk(.15), this.lp); this.e2 = loop(mk(1), this.lp);
    const nb = c.createBuffer(1, sr * 2, sr), nd = nb.getChannelData(0); for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1; this.nb = nb;
    const band = (type, f, q) => { const b = c.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; b.connect(out); const n = loop(nb, b); n.f = b.frequency; return n; };
    const dr = c.createBuffer(2, sr * 3, sr); for (let ch = 0; ch < 2; ch++) { const d = dr.getChannelData(ch); for (let k = 0; k < 1500; k++) { const o = Math.random() * d.length | 0, a = .05 + .3 * Math.random() ** 4, f = 500 + Math.random() * 1500; for (let i = 0; i < sr * .012; i++) d[(o + i) % d.length] += a * Math.sin(i / sr * 6.283 * f) * Math.exp(-i / sr * 420); } }
    this.rainA = band('bandpass', 3400, .35); this.rainB = loop(dr, out); this.hiss = band('highpass', 2100, .4); this.wind = band('bandpass', 500, .5); this.roll = band('lowpass', 260, .4); this.gravel = band('bandpass', 1500, .6); this.sq = band('bandpass', 820, 7); this.sq2 = band('bandpass', 1240, 10);
    this.pan = c.createPanner(); this.pan.panningModel = 'equalpower'; this.pan.distanceModel = 'inverse'; this.pan.refDistance = 6; this.pan.rolloffFactor = 1.6; this.pan.connect(out); const ps = c.createGain(); ps.gain.value = .5; this.pan.connect(ps).connect(this.send); const tf = c.createBiquadFilter(); tf.type = 'lowpass'; tf.frequency.value = 700; tf.connect(this.pan); this.tr = loop(nb, tf); this.te = loop(mk(.1), tf); this.te.s.playbackRate.value = .6;
  }
  // El sitio devuelve el sonido: túnel (reverberación), paredes a los lados, laderas del valle y arboleda
  _space(c, master) {
    this.dry = c.createGain(); this.dry.connect(master); const send = this.send = c.createGain(); this.dry.connect(send); const wet = this.wetLp = c.createBiquadFilter(); wet.type = 'lowpass'; wet.frequency.value = 12000; wet.connect(master);
    const G0 = (v = 0) => { const g = c.createGain(); g.gain.value = v; return g; }, F = (type, f, q = .7, v = 0) => { const b = c.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; b.gain.value = v; return b; }, sr = c.sampleRate;
    // respuesta de un tubo de hormigón: rebotes de pared a pared cada 29 ms, cola larga que pierde agudos y graves que retumban
    const tube = (T, end) => { const n = Math.round(sr * T * 1.1), b = c.createBuffer(2, n, sr); for (let ch = 0; ch < 2; ch++) { const d = b.getChannelData(ch); let a = 0, h = 0; for (let i = 0; i < n; i++) { const t = i / sr, w = Math.random() * 2 - 1, k = Math.exp(-t * 6.9 / T); a += (w - a) * (.10 + .75 * Math.exp(-t * 3.2)); h += (w - h) * .035; d[i] = (a * .55 + h * 1.5 * Math.min(1, t * 9)) * k * Math.min(1, t * 90); } for (let q = 1; q < 14; q++) { const o = Math.round(sr * (.0145 * q + (ch ? .0031 : 0) * (q % 3))), e = .9 * Math.pow(.78, q); for (let i = 0; i < 40; i++) d[o + i] += (Math.random() * 2 - 1) * e * Math.exp(-i / 14); } if (end) for (const [t, e] of [[.42, .16], [.81, .10], [1.3, .06]]) { const o = Math.round(sr * t); for (let i = 0; i < sr * .05; i++) d[o + i] += (Math.random() * 2 - 1) * e * Math.exp(-i / (sr * .016)); } } return b; };
    const conv = (T, end) => { const i = G0(), k = c.createConvolver(), g = G0(1), low = F('lowshelf', 180, .7, 5); k.buffer = tube(T, end); send.connect(i).connect(k).connect(low).connect(g).connect(wet); return i.gain; }; this.tShort = conv(1.3, false); this.tLong = conv(3.4, true);
    const side = (p) => { const i = G0(), d = c.createDelay(.4), f = F('lowpass', 4200), s = c.createStereoPanner ? c.createStereoPanner() : G0(1); if (s.pan) s.pan.value = p; send.connect(i).connect(d).connect(f).connect(s).connect(wet); return { g: i.gain, d: d.delayTime }; }; this.wall = { l: side(-.85), r: side(.85) };
    const far = (p) => { const i = G0(), d = c.createDelay(4), f = F('lowpass', 1150), h = F('highpass', 130), s = c.createStereoPanner ? c.createStereoPanner() : G0(1); if (s.pan) s.pan.value = p; send.connect(i).connect(d).connect(f).connect(h).connect(s).connect(wet); const d2 = c.createDelay(1), g2 = G0(.45); d2.delayTime.value = .13; h.connect(d2).connect(g2).connect(s); return { g: i.gain, d: d.delayTime, v: 0 }; }; this.hills = [far(-.5), far(.55)]; this.thIn = this.hills;
    const ti = this.tr2 = G0(); let q = send; for (const [d, p] of [[.031, -.6], [.047, .6], [.071, -.3]]) { const x = c.createDelay(.2), f = F('lowpass', 2300), s = c.createStereoPanner ? c.createStereoPanner() : G0(1); x.delayTime.value = d; if (s.pan) s.pan.value = p; ti.connect(x).connect(f).connect(s).connect(wet); } q.connect(ti);
  }
  _place(e, inside, t) {
    const S = (p, v, k = .12) => p.setTargetAtTime(v, t, k), k = e.tun, o = 1 - k, long = clamp((e.L - 90) / 200, 0, 1), q = inside ? .5 : 1; S(this.wetLp.frequency, inside ? 1900 : 12000);
    S(this.tShort, k * (1 - long * .8) * 1.3 * q); S(this.tLong, k * long * 1.6 * q);
    for (const n of ['l', 'r']) { const d = e[n], w = this.wall[n]; if (d) S(w.d, clamp(2 * d / 343, .012, .35), .35); S(w.g, d ? o * .6 * q * clamp(1.15 - d / 48, 0, 1) : 0, .25); }
    e.far.forEach((d, i) => { const w = this.hills[i]; if (d && Math.abs(d - (w.v || -999)) > 45) { w.v = d; } if (w.v) S(w.d, Math.min(3.9, 2 * w.v / 343), 1.4); S(w.g, d ? o * .5 * q * (1 - .55 * e.trees) * clamp(1.25 - d / 620, .2, 1) : 0, .6); }); S(this.tr2.gain, o * e.trees * .16 * q, .4);
    // lluvia: aire, chapa y ruedas sobre mojado
    S(this.rainA.g, e.fall * (inside ? .05 : .13), .1); S(this.rainB.g, e.fall * (inside ? 1.1 : .22), .08);
  }
  splash(v) { if (!this.c) return; const c = this.c, t = c.currentTime, s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain(); s.buffer = this.nb; f.type = 'bandpass'; f.Q.value = .5; f.frequency.setValueAtTime(500 + 900 * v, t); f.frequency.exponentialRampToValueAtTime(2600, t + .28); g.gain.setValueAtTime(.001, t); g.gain.linearRampToValueAtTime(.75 * v, t + .025); g.gain.exponentialRampToValueAtTime(.001, t + .28 + .35 * v); s.connect(f).connect(g).connect(this.out); s.start(t, Math.random(), .8); }
  thunder(wait, k) { if (!this.c) return; const c = this.c, t = c.currentTime + wait, s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain(); s.buffer = this.nb; s.loop = true; s.playbackRate.value = .5; f.type = 'lowpass'; f.frequency.setValueAtTime(260 + 700 * k, t); f.frequency.exponentialRampToValueAtTime(90, t + 3); g.gain.setValueAtTime(0, t); let q = t; const n = 6 + Math.random() * 5 | 0; for (let i = 0; i < n; i++) { q += .08 + Math.random() * .5; g.gain.linearRampToValueAtTime(k * (.35 + Math.random() * .75) * (1 - i / (n + 1)), q); } g.gain.linearRampToValueAtTime(0, q + 2.2); s.connect(f).connect(g).connect(this.out); s.start(t); s.stop(q + 2.4); }
  toggle() { this.on = !this.on; if (this.c) this.master.gain.setTargetAtTime(this.on ? 1 : 0, this.c.currentTime, .05); return this.on; }
  mute(m) { if (this.c) this.master.gain.setTargetAtTime(m || !this.on ? 0 : 1, this.c.currentTime, .08); }
  thump(v) { if (!this.c || this.c.currentTime - (this.lt || 0) < .12) return; const c = this.c, t = this.lt = c.currentTime, s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain(); s.buffer = this.nb; f.type = 'lowpass'; f.frequency.value = 300 + v * 160; g.gain.setValueAtTime(clamp(v * .12, .05, 1.1), t); g.gain.exponentialRampToValueAtTime(.001, t + .15 + clamp(v * .03, 0, .4)); s.connect(f).connect(g).connect(this.out); s.start(t, Math.random(), 1); }
  honk(far = 0, dur = .45) { if (!this.c || this.c.currentTime < (this.hb || 0)) return; const c = this.c, t = c.currentTime; this.hb = t + dur + .1; for (const f of [415, 520]) { const o = c.createOscillator(), g = c.createGain(), l = c.createBiquadFilter(); o.type = 'sawtooth'; o.frequency.value = f; l.type = 'lowpass'; l.frequency.value = 2200; const a = .13 / (1 + far * .06); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(a, t + .02); g.gain.setValueAtTime(a, t + dur); g.gain.linearRampToValueAtTime(0, t + dur + .06); o.connect(l).connect(g).connect(this.out); o.start(t); o.stop(t + dur + .1); } }
  update(car, near, inside, env) {
    if (!this.c) return; const t = this.c.currentTime, S = (p, v, k = .04) => p.setTargetAtTime(v, t, k), r = car.rpm / 3000, th = car.shift ? .1 : car.thr, v = car.v.length();
    if (env) { this._place(env, inside, t); S(this.hiss.g, env.wet * a0(car) * clamp((v - 2) / 55, 0, .32) * (inside ? .55 : 1)); }
    if (this.eng) this.eng.update(car, inside); const sy = this.eng ? 0 : 1; S(this.e1.s.playbackRate, r, .02); S(this.e2.s.playbackRate, r, .02); S(this.e1.g, sy * (.34 - th * .1)); S(this.e2.g, sy * (.05 + th * .36)); S(this.lp.frequency, lerp(420, 1500, clamp(r / 2.3, 0, 1)) * (1 + th * 1.4) * (inside ? .5 : 1));
    S(this.wind.g, clamp(v * v / 5200, 0, .5) * (inside ? .5 : 1)); S(this.wind.f, 320 + v * 14); const g = car.wheels.filter((w) => w.on && w.kind).length / 4, a = car.wheels.filter((w) => w.on && !w.kind).length / 4; S(this.roll.g, a * clamp(v / 60, 0, .5)); S(this.gravel.g, g * clamp(v / 22, 0, .45));
    let sl = 0; for (const w of car.wheels) if (w.on && !w.kind) sl = Math.max(sl, clamp((w.rho - 1.05) * .8, 0, 1) * clamp(w.vs / 4, 0, 1)); S(this.sq.g, sl * .55, .05); S(this.sq2.g, sl * .3, .05); S(this.sq.f, 760 + v * 5); S(this.sq2.f, 1180 + v * 6);
    if (near) { const d = 1 / this.pan.refDistance; S(this.tr.g, clamp(near.v / 30, .02, .6)); S(this.te.g, .22); S(this.te.s.playbackRate, .4 + near.v / 30); if (this.pan.positionX) { S(this.pan.positionX, near.lx); S(this.pan.positionZ, near.lz); } else this.pan.setPosition(near.lx, 0, near.lz); } else { S(this.tr.g, 0); S(this.te.g, 0); }
  }
}
