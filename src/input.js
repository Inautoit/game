import { clamp } from './util.js';

// Teclado, mando y táctil reunidos en un único estado analógico.
const KEYS = { ArrowUp: 'up', KeyW: 'up', ArrowDown: 'down', KeyS: 'down', ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right', Space: 'hand' };
const PRESS = { KeyC: 'camera', KeyR: 'reset', KeyM: 'map', Escape: 'pause', KeyP: 'pause', KeyH: 'horn', KeyL: 'lights', KeyN: 'mute', KeyT: 'time' };

export class Input {
  constructor(canvas) {
    this.k = {}; this.t = { steer: 0, thr: 0, brk: 0, hand: false }; this.handlers = {}; this.look = { x: 0, y: 0, idle: 9 }; this.gpPrev = [];
    this.touch = matchMedia('(pointer: coarse)').matches; document.body.classList.toggle('touch', this.touch);
    addEventListener('keydown', (e) => { if (e.target.matches?.('input,select,textarea') || e.ctrlKey || e.metaKey) return; const a = KEYS[e.code], p = PRESS[e.code]; if (a) { this.k[a] = true; if (this.live) e.preventDefault(); } if (p && !e.repeat) this.fire(p); });
    addEventListener('keyup', (e) => { const a = KEYS[e.code]; if (a) this.k[a] = false; });
    addEventListener('blur', () => { this.k = {}; this.t = { steer: 0, thr: 0, brk: 0, hand: false }; });
    let id = null, lx = 0, ly = 0;                                                    // arrastrar para mirar alrededor
    canvas.addEventListener('pointerdown', (e) => { if (id !== null) return; id = e.pointerId; lx = e.clientX; ly = e.clientY; canvas.setPointerCapture(id); });
    canvas.addEventListener('pointermove', (e) => { if (e.pointerId !== id) return; this.look.x -= (e.clientX - lx) * .006; this.look.y = clamp(this.look.y + (e.clientY - ly) * .004, -.35, .8); lx = e.clientX; ly = e.clientY; this.look.idle = 0; });
    const end = (e) => { if (e.pointerId === id) id = null; }; canvas.addEventListener('pointerup', end); canvas.addEventListener('pointercancel', end); this.dragging = () => id !== null;
    const pad = document.getElementById('steer'), knob = document.getElementById('knob'); let sid = null; const mv = (e) => { const r = pad.getBoundingClientRect(), v = clamp((e.clientX - r.left - r.width / 2) / (r.width * .38), -1, 1); this.t.steer = -Math.sign(v) * Math.abs(v) ** 1.4; knob.style.transform = `translateX(${v * r.width * .34}px)`; };
    pad.addEventListener('pointerdown', (e) => { sid = e.pointerId; pad.setPointerCapture(sid); mv(e); }); pad.addEventListener('pointermove', (e) => { if (e.pointerId === sid) mv(e); }); const up = (e) => { if (e.pointerId === sid) { sid = null; this.t.steer = 0; knob.style.transform = ''; } }; pad.addEventListener('pointerup', up); pad.addEventListener('pointercancel', up);
    for (const [n, k, on, off] of [['gas', 'thr', 1, 0], ['brake', 'brk', 1, 0], ['hbrake', 'hand', true, false]]) { const b = document.getElementById(n), s = (v) => (e) => { e.preventDefault(); this.t[k] = v; b.classList.toggle('on', !!v); }; b.addEventListener('pointerdown', s(on)); for (const q of ['pointerup', 'pointercancel', 'pointerleave']) b.addEventListener(q, s(off)); }
    addEventListener('contextmenu', (e) => { if (this.live) e.preventDefault(); });
  }
  on(n, f) { this.handlers[n] = f; } fire(n) { this.handlers[n]?.(); }
  read(dt) {
    const k = this.k, t = this.t, o = this.out ||= {}; let st = (k.left ? 1 : 0) - (k.right ? 1 : 0), thr = k.up ? 1 : 0, brk = k.down ? 1 : 0, hand = !!k.hand, analog = false;
    if (t.steer) { st = t.steer; analog = true; } thr = Math.max(thr, t.thr); brk = Math.max(brk, t.brk); hand = hand || t.hand;
    const g = [...(navigator.getGamepads?.() || [])].find((p) => p && p.connected); if (g) { const x = g.axes[0] || 0; if (Math.abs(x) > .1) { st = -Math.sign(x) * ((Math.abs(x) - .1) / .9) ** 1.5; analog = true; } const b = (i) => g.buttons[i]?.value || 0; thr = Math.max(thr, b(7)); brk = Math.max(brk, b(6)); hand = hand || b(0) > .5; const map = { 3: 'camera', 1: 'horn', 9: 'pause', 8: 'map', 2: 'reset', 12: 'lights' }; for (const i in map) { const d = b(i) > .5; if (d && !this.gpPrev[i]) this.fire(map[i]); this.gpPrev[i] = d; } const rx = g.axes[2] || 0, ry = g.axes[3] || 0; if (Math.hypot(rx, ry) > .2) { this.look.x = -rx * 2.4; this.look.y = ry * .5; this.look.idle = 0; } }
    this.look.idle += dt; if (this.look.idle > 1.6 && !this.dragging()) { const q = Math.exp(-dt * 3.5); this.look.x *= q; this.look.y *= q; }
    o.steer = st; o.thr = thr; o.brk = brk; o.hand = hand; o.analog = analog; return o;
  }
}
