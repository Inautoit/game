import { clamp, lerp } from './util.js';

// Motor y escape: grabaciones reales de BMW (ver assets/README.md). Se cruzan bucles afinados a rpm fijas,
// con gas y en retención. Viento, rodadura, chirrido, golpes y claxon se sintetizan.
const FIRE = 1.4, WHIS = .3, VENT = 1.9, STU = 2, GORDO = 1.7;
export class EngineSound {
  constructor(c, wav, info, out, loud = 0, direct = out) {          // loud: petardeo reforzado, que además se salta el compresor por `direct`
    const pcm = new Int16Array(wav.slice(44)), cut = ([a, n]) => { const b = c.createBuffer(1, n, info.sr), d = b.getChannelData(0); for (let i = 0; i < n; i++) d[i] = pcm[a + i] / 32768; return b; };
    this.c = c; this.loud = loud; this.snaps = (info.snap || []).map(cut); this.braps = (info.brap || []).map(cut); this.fires = (info.fire || []).map((q) => ({ b: cut(q), at: q[2] / info.sr })); this.lit = null; this.pops = info.pop.map(cut); this.bangs = info.bang.map(cut); this.last = -1;
    const F = (type, f, g = 0, q = .7) => { const b = c.createBiquadFilter(); b.type = type; b.frequency.value = f; b.gain.value = g; b.Q.value = q; return b; };
    this.bus = c.createGain(); this.bus.gain.value = 1; this.low = F('lowshelf', 170, 5); this.lp = F('lowpass', 7000); const sh = c.createWaveShaper(), cu = new Float32Array(1024); for (let i = 0; i < 1024; i++) cu[i] = Math.tanh((i / 512 - 1) * 1.7) / 1.1; sh.curve = cu; sh.oversample = '2x';
    this.bus.connect(sh).connect(this.low).connect(this.lp).connect(this.duck = c.createGain()).connect(out);
    // petardazos y brap: directos y sin eco propio; en los túneles resuenan con el resto del coche
    this.pop = c.createGain(); this.popLp = F('lowpass', 9000); this.pop.gain.value = loud || 1; this.pop.connect(this.popLp).connect(direct); this.brapIn = c.createGain(); this.brapIn.gain.value = loud || 1; this.brapLp = F('lowpass', 9000); this.brapIn.connect(this.brapLp).connect(direct);
    const loop = (e) => { const s = c.createBufferSource(), g = c.createGain(); s.buffer = cut(e); s.loop = true; g.gain.value = 0; s.connect(g).connect(this.bus); s.start(0, Math.random() * s.buffer.duration); this.live = (this.live || []).concat(s); return { r: e[2], s, g: g.gain, v: 0 }; };
    this.bovs = (info.bov || []).map(cut);                             // soplido del turbo al soltar gas o cambiar, si el coche lo trae grabado
    this.stus = (info.stu || []).map(cut); this.gordos = (info.gordo || []).map(cut);
    if (info.turbo) { this.whOut = c.createGain(); this.whOut.connect(direct); this.whis = loop(info.turbo[0]); this.whis.s.disconnect(); const g = c.createGain(); g.gain.value = 0; this.whis.s.connect(g).connect(this.whOut); this.whis.g = g.gain; }
    this.downs = (info.down || []).map((e) => ({ b: cut(e), r: e[2] })); this.dn = c.createGain(); this.dn.connect(this.popLp);      // reducciones reales, si el coche las trae grabadas
    this.sets = {}; for (const k of ['idle', 'on', 'off', 'exh']) this.sets[k] = info[k].map(loop); const lo = Math.max(this.sets.exh[0].r, this.sets.on[0].r); this.k0 = lo < 1200 ? [0, 330] : [1000, 1100]; this.wob = 0;      // hasta dónde llega el ralentí: poco, si hay bucles propios a bajas vueltas
  }
  stop() { const t = this.c.currentTime; if (this.lit) this.flame(0, t, false); this.bus.gain.setTargetAtTime(0, t, .04); this.pop.gain.setTargetAtTime(0, t, .04); this.brapIn.gain.setTargetAtTime(0, t, .04); this.whOut?.gain.setTargetAtTime(0, t, .04); for (const s of this.live) s.stop(t + .3); }
  // Pesos de los dos bucles vecinos, a potencia constante
  _mix(set, rpm, amp) { const n = set.length; let i = 0; while (i < n - 1 && rpm > set[i + 1].r) i++; const t = i === n - 1 ? 0 : clamp(Math.log(rpm / set[i].r) / Math.log(set[i + 1].r / set[i].r), 0, 1); set.forEach((l, k) => { l.v = amp * (k === i ? Math.cos(t * 1.5708) : k === i + 1 ? Math.sin(t * 1.5708) : 0); }); }
  update(car, inside, t = this.c.currentTime) {
    const S = this.sets, r = car.rpm * (1 + (this.wob += (Math.random() - .5) * .006 - this.wob * .06) * clamp((3600 - car.rpm) / 2200, 0, 1)), k = clamp((r - (this.k0[0] || Math.min(1000, S.idle[0].r + 130, (car.s.idle || 800) + 130))) / this.k0[1], 0, 1), pdk = car.s.down, up2 = pdk && car.shift && !car.blip, real = this.downs.length, load = (this.load = lerp(this.load ?? 0, car.blip ? (real ? .4 : 1) : car.shift ? car.thr * (car.s.glide || .15) : car.cut ? (car.s.corte ? .8 * car.thr : .1) : car.thr, .35)), up = clamp((r - 1500) / 5500, 0, 1);
    if (real && car.gear < this.gr && car.gear > 0 && (car.thrIn ?? car.thr) < .4 && car.blip) this.reduce(car, inside, t); this.gr = car.gear;
    this._mix(S.idle, r, Math.sqrt(1 - k) * .5); this._mix(S.on, r, Math.sqrt(k * clamp(load * 1.15, 0, 1)) * (.75 + .55 * up)); const c = Math.sqrt(k * (1 - clamp(load * 1.05, 0, 1))), hi = clamp((r - 3300) / 1000, 0, 1);
    this._mix(S.off, r, c * Math.sqrt(hi) * .55); this._mix(S.exh, r, (inside ? .5 : 1) * (c * (.75 - .35 * hi) + k * load * .42));
    if (this.whis) this.turbo(car, inside, t);
    for (const n in S) for (const l of S[n]) { l.g.setTargetAtTime(l.v, t, .025); l.s.playbackRate.setTargetAtTime(clamp(r / l.r, .5, n === 'idle' ? 2.6 : 1.6), t, .012); }
    const gl = car.shift && car.s.glide; this.bus.gain.setTargetAtTime((inside ? .62 : .8) * (car.s.corte && car.atLim > 0 ? .6 : 1) * (gl ? .6 : up2 ? .72 : car.blip && !real ? 1.5 : 1), t, pdk || car.blip || car.atLim > 0 ? .016 : gl ? .04 : .07);      // doble embrague: corte seco al subir, golpe de gas al bajar
    this.lp.frequency.setTargetAtTime(car.s.open || (inside ? 1500 : 3800) + load * (inside ? 1700 : 5200), t, .05);      // open: filtro fijo, sin apagar el sonido por dentro ni al soltar gas
    for (const f of [this.popLp, this.brapLp]) f.frequency.setTargetAtTime(inside ? (this.loud ? 2800 : 1300) : 9500, t, .1); this.inside = inside;
  }
  // Turbo: el silbido sube con la presión; al soltar o cambiar, soplido de la descarga y el silbido se desploma: fiuuu
  turbo(car, inside, t) {
    const b = car.boost || 0, off = car.shift || car.thr < .25, c = this.c, v = inside ? .7 : 1; this.top = off ? Math.max(b, this.top || 0) : b;
    if (off && !this.vent && b > .3) { this.vent = true; this.rel = 1; if (this.stus.length) { const q = c.createBufferSource(), n = c.createGain(); q.buffer = this.stus[Math.random() * this.stus.length | 0]; q.playbackRate.value = 1.06 - .12 * b + Math.random() * .08; n.gain.value = STU * (.35 + .65 * b) * v; q.connect(n).connect(this.whOut); q.start(t + .025); }
      const s = c.createBufferSource(), f = c.createBiquadFilter(), a = c.createGain(), d = .35 + .35 * b; s.buffer = this.bovs[Math.random() * this.bovs.length | 0]; s.playbackRate.value = 1.1 - .2 * b + Math.random() * .1; f.type = 'bandpass'; f.Q.value = .9; f.frequency.setValueAtTime(4200 + 3200 * b, t); f.frequency.setTargetAtTime(1500, t + .03, d * .5); a.gain.value = VENT * b * b * v; s.connect(f).connect(a).connect(this.whOut); s.start(t); }
    if (!off) this.vent = false; this.rel = (this.rel || 0) * Math.exp(-(t - (this.rt ?? t)) / (off ? .6 : .1)); this.rt = t; const w = this.whis; w.s.playbackRate.setTargetAtTime((1900 + 6300 * b) / 6000, t, .02); w.g.setTargetAtTime(v * (off ? WHIS * 3 * this.rel * b ** .5 * Math.min(1, this.top * 1.3) : WHIS * b ** 2.2), t, off ? .02 : .06);
  }
  // Bajar de marcha sin gas: suena la reducción grabada más cercana en vueltas, afinada a las que va a tener el motor, y los bucles se apartan
  reduce(car, inside, t) {
    const to = clamp(car._road ? car._road() * car.s.gears[car.gear - 1] : car.rpm * 1.3, 1500, car.s.red), far = (d) => Math.abs(Math.log(to / d.r)) + (d === this.lastDn ? .12 : 0) + Math.random() * .06, d = this.lastDn = this.downs.reduce((a, b) => far(b) < far(a) ? b : a), k = clamp(to / d.r, .7, 1.3), len = d.b.duration / k;
    const s = this.c.createBufferSource(), a = this.c.createGain(), v = clamp((to - 1300) / 2200, .25, 1); s.buffer = d.b; s.playbackRate.value = k; a.gain.value = (inside ? 1.5 : 2.1) * v; s.connect(a).connect(this.dn); s.start(t);
    const q = this.duck.gain; q.cancelScheduledValues(t); q.setTargetAtTime(1 - .72 * v, t, .02); q.setTargetAtTime(1, t + len * .55, .07);
  }
  // Cambio reprogramado: el motor calla un instante, y el escape tabletea muy seguido, sin estallido final
  brap(p, t = this.c.currentTime) {
    const c = this.c, k = p.size, n = 3 + Math.round(k * 3), sp = p.brap / n, rec = this.braps.length, len = rec ? .1 : p.brap, d = this.duck.gain; d.cancelScheduledValues(t); d.setTargetAtTime(.05, t, .006); d.setTargetAtTime(1, t + len, rec ? .014 : .035);
    const q = !rec && this.loud ? .8 : 1, go = (b, r, g, at, len, to = this.pop) => { g *= q; const s = c.createBufferSource(), a = c.createGain(); s.buffer = b; s.playbackRate.value = r; a.gain.setValueAtTime(g, at); if (len) a.gain.setTargetAtTime(0, at + len * .3, len * .22); s.connect(a).connect(to); s.start(at); };
    if (rec) { let i = Math.random() * rec | 0; if (i === this.lb) i = (i + 1) % rec; this.lb = i; go(this.braps[i], .97 + Math.random() * .06, (.7 + 1.5 * k) * (this.loud ? 1.03 : 1), t, 0, this.brapIn); return; }      // ráfaga grabada del propio coche
    for (let i = 0; i < n; i++) go(this.bangs[i % 3], 1.25 + Math.random() * .25 - i * .04, (.9 + .9 * k) * (1 - .35 * i / n) * (.85 + Math.random() * .3), t + i * sp, sp);
  }
  // Llamarada sostenida: dos grabaciones de fuego real a la vez (una grave y otra que aletea), con su encendido. k: tamaño de la llama, 0..1
  flame(k, t, inside) {
    if (!this.fires.length) return; const c = this.c; let l = this.lit;
    if (!l) { if (k < .02) return; const R = Math.random, g = c.createGain(), f = c.createBiquadFilter(); f.type = 'lowpass'; f.Q.value = .5; f.frequency.value = 5000; g.gain.value = 0; f.connect(g).connect(this.popLp); const n = this.fires.length - 1, w = .35 + .4 * R();
      l = this.lit = { g, f, s: [[this.fires[R() * n | 0], 1, .78 + .3 * R()], [this.fires[n], w, .72 + .3 * R()]].map(([q, a, r]) => { const s = c.createBufferSource(), v = c.createGain(); s.buffer = q.b; s.loop = true; s.loopStart = q.at; s.loopEnd = q.b.duration; s.playbackRate.value = r; v.gain.value = a; s.connect(v).connect(f); s.start(t); return s; }) }; }
    l.g.gain.setTargetAtTime(k * (inside ? .6 : 1) * FIRE, t, .02); l.f.frequency.setTargetAtTime(700 + 5000 * k * k, t, .03);      // al menguar se vuelve sorda
    if (k < .01) { l.g.gain.setTargetAtTime(0, t, .03); for (const s of l.s) s.stop(t + .2); this.lit = null; }
  }
  fire(p, t = this.c.currentTime) {
    if (p.brap) return this.brap(p, t);
    if (p.seco && this.gordos.length) { const c = this.c, G = this.gordos, s = c.createBufferSource(), n = c.createGain(); let i = Math.random() * G.length | 0; if (i === this.lastG) i = (i + 1) % G.length; this.lastG = i; s.buffer = G[i]; s.playbackRate.value = .9 + Math.random() * .16; n.gain.value = GORDO * p.size; s.connect(n).connect(this.pop); s.start(t); const d = this.duck.gain; d.cancelScheduledValues(t); d.setTargetAtTime(.3, t, .004); d.setTargetAtTime(1, t + .16, .09); return; }      // un petardazo grabado entero; el motor se aparta un instante
    const c = this.c, set = p.bang ? this.bangs : this.pops; let i = Math.random() * set.length | 0; if (i === this.last) i = (i + 1) % set.length; this.last = i; const a = (p.bang ? 1.05 : .85) * (this.snaps.length ? .07 + .93 * p.size ** 1.35 : .25 + .75 * p.size) * (p.amp || 1), rate = (p.bang ? .72 : .82) + Math.random() * .3 - p.size * .06;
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
    this._space(c, master); this.carOut = carBus(c, this.dry); this._engine(); this._world(c); this._voz(c);
    const sr = c.sampleRate, rpm0 = 3000, cyc = 120 / rpm0, N = 12, len = Math.round(cyc * N * sr), mk = (bright) => { const b = c.createBuffer(1, len, sr), d = b.getChannelData(0), var6 = [1, .86, .97, .82, 1.04, .9]; for (let k = 0; k < N * 6; k++) { const t0 = k / 6 * cyc * sr, a = var6[k % 6] * (.93 + Math.random() * .14); for (let i = 0; i < sr * .05; i++) { const t = i / sr, s = a * (Math.sin(t * 6.283 * 92) * Math.exp(-t * 62) + .55 * Math.sin(t * 6.283 * 205 + .6) * Math.exp(-t * 95) + bright * .5 * Math.sin(t * 6.283 * 540) * Math.exp(-t * 190) + bright * .35 * (Math.random() * 2 - 1) * Math.exp(-t * 260)); d[Math.round(t0 + i) % len] += s * .4; } } return b; };
    const loop = (b, dest, g = 0) => { const s = c.createBufferSource(); s.buffer = b; s.loop = true; const n = c.createGain(); n.gain.value = g; s.connect(n).connect(dest); s.start(); return { s, g: n.gain }; };
    this.lp = c.createBiquadFilter(); this.lp.type = 'lowpass'; this.lp.frequency.value = 900; const sh = c.createWaveShaper(), cu = new Float32Array(512); for (let i = 0; i < 512; i++) cu[i] = Math.tanh((i / 256 - 1) * 2.2); sh.curve = cu; this.lp.connect(sh).connect(out); this.e1 = loop(mk(.15), this.lp); this.e2 = loop(mk(1), this.lp);
    const nb = c.createBuffer(1, sr * 2, sr), nd = nb.getChannelData(0); for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1; this.nb = nb;
    const band = (type, f, q) => { const b = c.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; b.connect(out); const n = loop(nb, b); n.f = b.frequency; return n; };
    this.hiss = band('highpass', 2100, .4); this.wind = band('bandpass', 500, .5); this.roll = band('lowpass', 260, .4); this.gravel = band('bandpass', 1500, .6); this.sq = band('bandpass', 820, 7); this.sq2 = band('bandpass', 1240, 10);
    this.pan = c.createPanner(); this.pan.panningModel = 'equalpower'; this.pan.distanceModel = 'inverse'; this.pan.refDistance = 6; this.pan.rolloffFactor = 1.6; this.pan.connect(out); const ps = c.createGain(); ps.gain.value = .5; this.pan.connect(ps).connect(this.send); const tf = c.createBiquadFilter(); tf.type = 'lowpass'; tf.frequency.value = 700; tf.connect(this.pan); this.tr = loop(nb, tf); this.te = loop(mk(.1), tf); this.te.s.playbackRate.value = .6;
  }
  // Sonidos grabados del mundo: sirena, terraza, campana y disparo del radar. Se bajan al empezar a conducir
  async _world(c) {
    try { const [w, info] = await Promise.all([fetch(`${this.base}mundo.wav`).then((r) => r.arrayBuffer()), fetch(`${this.base}mundo.json`).then((r) => r.json())]), pcm = new Int16Array(w.slice(44)), cut = ([a, n]) => { const b = c.createBuffer(1, n, info.sr), d = b.getChannelData(0); for (let i = 0; i < n; i++) d[i] = pcm[a + i] / 32768; return b; };
      const spot = (b, ref, roll) => { const p = c.createPanner(), f = c.createBiquadFilter(), g = c.createGain(), s = c.createBufferSource(); p.panningModel = 'equalpower'; p.distanceModel = 'inverse'; p.refDistance = ref; p.rolloffFactor = roll; f.type = 'lowpass'; f.frequency.value = 6000; g.gain.value = 0; s.buffer = b; s.loop = true; s.connect(g).connect(f).connect(p).connect(this.dry); s.start(0, Math.random() * b.duration); return { p, f, g: g.gain, s }; };
      this.world = { sir: spot(cut(info.sirena), 14, 1.1), bar: spot(cut(info.terraza), 7, 1.5), bell: cut(info.campana), foto: cut(info.foto) }; } catch (e) { console.warn('Sin sonidos del mundo', e); }
  }
  // Voz del agente. Devuelve lo que dura la frase
  async _voz(c) { try { const [w, info] = await Promise.all([fetch(`${this.base}voz.wav`).then((r) => r.arrayBuffer()), fetch(`${this.base}voz.json`).then((r) => r.json())]), pcm = new Int16Array(w.slice(44)); this.voz = {}; for (const k in info) if (k !== 'sr') { const [a, n] = info[k], b = c.createBuffer(1, n, info.sr), d = b.getChannelData(0); for (let i = 0; i < n; i++) d[i] = pcm[a + i] / 32768; this.voz[k] = b; } } catch (e) { console.warn('Sin voz', e); } }
  say(k) { const b = this.voz?.[k]; if (!b || !this.c) return 1.9; const c = this.c, s = c.createBufferSource(), g = c.createGain(); this.talk?.stop(); this.talk = s; s.buffer = b; g.gain.value = 1.9; s.connect(g).connect(this.dry); s.start(); if (this.eng) { const t = c.currentTime, d = this.carOut.gain; d.setTargetAtTime(.35, t, .06); d.setTargetAtTime(.8, t + b.duration, .2); } return b.duration; }
  once(k, v, lp = 9000) { const W = this.world; if (!W || !this.c) return; const c = this.c, s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain(); f.type = 'lowpass'; f.frequency.value = lp; g.gain.value = v; s.buffer = W[k]; s.connect(f).connect(g).connect(this.dry); s.start(); }
  // sir, bar: {x, z} respecto al coche con d y, en la sirena, dv (velocidad a la que se acerca)
  around(sir, bar, inside) {
    const W = this.world; if (!W) return; const t = this.c.currentTime, S = (p, v, k = .06) => p.setTargetAtTime(v, t, k), at = (o, q) => { if (o.p.positionX) { S(o.p.positionX, q.x); S(o.p.positionZ, q.z); } else o.p.setPosition(q.x, 0, q.z); };
    S(W.sir.g, sir ? .62 * (inside ? .6 : 1) : 0, sir ? .08 : .25); if (sir) { at(W.sir, sir); S(W.sir.s.playbackRate, clamp(1 + sir.dv / 343, .85, 1.2)); S(W.sir.f.frequency, (inside ? 1700 : 6500) / (1 + sir.d / 260)); }
    S(W.bar.g, bar ? .55 * (inside ? .5 : 1) : 0, .3); if (bar) { at(W.bar, bar); S(W.bar.f.frequency, (inside ? 1500 : 7000) / (1 + bar.d / 90)); }
  }
  // Reverberación, solo dentro de los túneles: corta en los cortos y larga en los largos
  _space(c, master) {
    this.dry = c.createGain(); this.dry.connect(master); const send = this.send = c.createGain(); this.dry.connect(send); const wet = this.wetLp = c.createBiquadFilter(); wet.type = 'lowpass'; wet.frequency.value = 12000; wet.connect(master);
    const G0 = (v = 0) => { const g = c.createGain(); g.gain.value = v; return g; }, F = (type, f, q = .7, v = 0) => { const b = c.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; b.gain.value = v; return b; }, sr = c.sampleRate;
    // respuesta de un tubo de hormigón: rebotes de pared a pared cada 29 ms, cola larga que pierde agudos y graves que retumban
    const tube = (T, end) => { const n = Math.round(sr * T * 1.1), b = c.createBuffer(2, n, sr); for (let ch = 0; ch < 2; ch++) { const d = b.getChannelData(ch); let a = 0, h = 0; for (let i = 0; i < n; i++) { const t = i / sr, w = Math.random() * 2 - 1, k = Math.exp(-t * 6.9 / T); a += (w - a) * (.10 + .75 * Math.exp(-t * 3.2)); h += (w - h) * .035; d[i] = (a * .55 + h * 1.5 * Math.min(1, t * 9)) * k * Math.min(1, t * 90); } for (let q = 1; q < 14; q++) { const o = Math.round(sr * (.0145 * q + (ch ? .0031 : 0) * (q % 3))), e = .9 * Math.pow(.78, q); for (let i = 0; i < 40; i++) d[o + i] += (Math.random() * 2 - 1) * e * Math.exp(-i / 14); } if (end) for (const [t, e] of [[.42, .16], [.81, .10], [1.3, .06]]) { const o = Math.round(sr * t); for (let i = 0; i < sr * .05; i++) d[o + i] += (Math.random() * 2 - 1) * e * Math.exp(-i / (sr * .016)); } } return b; };
    const conv = (T, end) => { const i = G0(), k = c.createConvolver(), g = G0(1), low = F('lowshelf', 180, .7, 5); k.buffer = tube(T, end); send.connect(i).connect(k).connect(low).connect(g).connect(wet); return i.gain; }; this.tShort = conv(1.3, false); this.tLong = conv(3.4, true);
  }
  _place(e, inside, t) {
    const S = (p, v, k = .12) => p.setTargetAtTime(v, t, k), k = e.tun, long = clamp((e.L - 90) / 200, 0, 1), q = inside ? .5 : 1; S(this.wetLp.frequency, inside ? 1900 : 12000);
    S(this.tShort, k * (1 - long * .8) * 1.3 * q); S(this.tLong, k * long * 1.6 * q);
  }
  splash(v) { if (!this.c) return; const c = this.c, t = c.currentTime, s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain(); s.buffer = this.nb; f.type = 'bandpass'; f.Q.value = .5; f.frequency.setValueAtTime(500 + 900 * v, t); f.frequency.exponentialRampToValueAtTime(2600, t + .28); g.gain.setValueAtTime(.001, t); g.gain.linearRampToValueAtTime(.75 * v, t + .025); g.gain.exponentialRampToValueAtTime(.001, t + .28 + .35 * v); s.connect(f).connect(g).connect(this.out); s.start(t, Math.random(), .8); }
  toggle() { this.on = !this.on; if (this.c) this.master.gain.setTargetAtTime(this.on ? 1 : 0, this.c.currentTime, .05); return this.on; }
  mute(m) { if (this.c) this.master.gain.setTargetAtTime(m || !this.on ? 0 : 1, this.c.currentTime, .08); }
  thump(v) { if (!this.c || this.c.currentTime - (this.lt || 0) < .12) return; const c = this.c, t = this.lt = c.currentTime, s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain(); s.buffer = this.nb; f.type = 'lowpass'; f.frequency.value = 300 + v * 160; g.gain.setValueAtTime(clamp(v * .12, .05, 1.1), t); g.gain.exponentialRampToValueAtTime(.001, t + .15 + clamp(v * .03, 0, .4)); s.connect(f).connect(g).connect(this.out); s.start(t, Math.random(), 1); }
  // Juntas, parches y socavones: un golpe sordo por rueda, primero el eje delantero y luego el trasero
  road(car, inside) {
    if (!this.c) return; const c = this.c, t = c.currentTime;
    car.wheels.forEach((w, i) => {
      if (!w.on || w.kind || w.jolt < .55 || t < (w.tap || 0)) return; w.tap = t + .075; const v = clamp((w.jolt - .2) / 2, .22, 1), s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain(), o = c.createOscillator(), og = c.createGain(), d = i > 1 ? .8 : 1;
      s.buffer = this.nb; f.type = 'lowpass'; f.frequency.setValueAtTime((inside ? 420 : 900) + 700 * v, t); f.frequency.exponentialRampToValueAtTime(140, t + .07); g.gain.setValueAtTime((inside ? .75 : 1.3) * v * d, t); g.gain.exponentialRampToValueAtTime(.0008, t + .08 + .05 * v); s.connect(f).connect(g).connect(this.out); s.start(t, Math.random(), .2);
      o.frequency.setValueAtTime(i > 1 ? 86 : 98, t); o.frequency.exponentialRampToValueAtTime(52, t + .09); og.gain.setValueAtTime((inside ? .8 : .9) * v * d, t); og.gain.exponentialRampToValueAtTime(.0008, t + .11); o.connect(og).connect(this.out); o.start(t); o.stop(t + .13);
    });
  }
  honk(far = 0, dur = .45) { if (!this.c || this.c.currentTime < (this.hb || 0)) return; const c = this.c, t = c.currentTime; this.hb = t + dur + .1; for (const f of [415, 520]) { const o = c.createOscillator(), g = c.createGain(), l = c.createBiquadFilter(); o.type = 'sawtooth'; o.frequency.value = f; l.type = 'lowpass'; l.frequency.value = 2200; const a = .13 / (1 + far * .06); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(a, t + .02); g.gain.setValueAtTime(a, t + dur); g.gain.linearRampToValueAtTime(0, t + dur + .06); o.connect(l).connect(g).connect(this.out); o.start(t); o.stop(t + dur + .1); } }
  update(car, near, inside, env) {
    if (!this.c) return; const t = this.c.currentTime, S = (p, v, k = .04) => p.setTargetAtTime(v, t, k), r = car.rpm / 3000, th = car.shift ? .1 : car.thr, v = car.v.length();
    this.eng?.flame(car.flame || 0, t, inside);
    if (env) { this._place(env, inside, t); S(this.hiss.g, env.wet * a0(car) * clamp((v - 2) / 55, 0, .32) * (inside ? .55 : 1)); }
    if (this.eng) this.eng.update(car, inside); const sy = this.eng ? 0 : 1; S(this.e1.s.playbackRate, r, .02); S(this.e2.s.playbackRate, r, .02); S(this.e1.g, sy * (.34 - th * .1)); S(this.e2.g, sy * (.05 + th * .36)); S(this.lp.frequency, lerp(420, 1500, clamp(r / 2.3, 0, 1)) * (1 + th * 1.4) * (inside ? .5 : 1));
    S(this.wind.g, clamp(v * v / 5200, 0, .5) * (inside ? .5 : 1)); S(this.wind.f, 320 + v * 14); const g = car.wheels.filter((w) => w.on && w.kind).length / 4, a = car.wheels.filter((w) => w.on && !w.kind).length / 4; const ro = clamp(car.rough || 0, 0, 2); S(this.roll.g, a * clamp(v / 60, 0, .5) * (.85 + .5 * ro) + g * clamp(v / 30, 0, .5)); S(this.roll.f, 230 + 60 * ro); S(this.gravel.g, g * clamp(v / 22, 0, .45));
    let sl = 0; for (const w of car.wheels) if (w.on && !w.kind) sl = Math.max(sl, clamp((w.rho - 1.05) * .8, 0, 1) * clamp(w.vs / 4, 0, 1)); S(this.sq.g, sl * .55, .05); S(this.sq2.g, sl * .3, .05); S(this.sq.f, 760 + v * 5); S(this.sq2.f, 1180 + v * 6);
    if (near) { const d = 1 / this.pan.refDistance; S(this.tr.g, clamp(near.v / 30, .02, .6)); S(this.te.g, .22); S(this.te.s.playbackRate, .4 + near.v / 30); if (this.pan.positionX) { S(this.pan.positionX, near.lx); S(this.pan.positionZ, near.lz); } else this.pan.setPosition(near.lx, 0, near.lz); } else { S(this.tr.g, 0); S(this.te.g, 0); }
  }
}
