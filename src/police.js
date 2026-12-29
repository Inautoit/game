import * as THREE from 'three';
import { GeoBuilder, G, clamp, lerp, patch, vertexMat, canvasTex } from './util.js';
import { VehicleModel } from './carbody.js';
import { agents } from './life.js';
import { lightPool } from './surfaces.js';
import { HW, LANE } from './roads.js';

// Radares fijos (foto y multa, nada más) y controles de policía. En el control, un agente te para o te deja pasar;
// si te saltas el alto, o al salir aceleras fuerte o metes ruido, el coche patrulla te persigue hasta que lo pierdas o te pare.
const FINES = { 50: [20, 30, 40, 50], 60: [30, 50, 60, 70], 80: [30, 50, 60, 70] }, EUR = [100, 300, 400, 500, 600], MARGIN = 7, CALM = 55, OUT = 150;
const PRUEBA = true, gap = (s) => PRUEBA ? 4 : s;      // PRUEBA: controles muy seguidos, alternando alto y paso. En false, frecuencia normal
const DUTY = [0x17234a, 0x141a2c, 0x131c38], _a = {}, _b = {}, _c = {}, _q = {}, UP = new THREE.Vector3(0, 1, 0);

export class Police {
  constructor(scene, roads, terrain, traffic, signs, glow, meshScale, say) {
    Object.assign(this, { roads, t: terrain, traffic, say, on: true, fines: 0, count: 0, wait: gap(45), c: null, siren: null, flash: 0, flashT: 0, prevS: null, text: '', M: new THREE.Matrix4(), Q: new THREE.Quaternion(), V: new THREE.Vector3(), one: new THREE.Vector3(1, 1, 1) });
    // coche patrulla: la berlina del tráfico, con su misma malla, rotulada y con puente de luces
    const m = this.model = new VehicleModel('sedan', 1, scene, meshScale, traffic.models.sedan), W = Math.max(...m.spec.W.map((p) => p[1])); m.setColor(0, '#f1f3f5'); m.hide(0);
    this.u = { on: false, type: 'police', m, i: 0, L: m.spec.L, hw: W, wb: [m.spec.zf, m.spec.zr], mass: 1650, x: 0, y: 0, z: 0, h: 0, v: 0, crash: 0, cx: 0, cz: 0, ca: 0, ox: 0, oz: 0, w: [0, 1, 2, 3].map(() => ({ y: 0, steer: 0, spin: 0 })), mode: '' };
    const g = new GeoBuilder().box(1.12, .035, .20, 0, 1.475, -.12, 0x15181c, .4, .3); for (const s of [1, -1]) g.box(.44, .095, .24, s * .33, 1.535, -.12, 0x2346d8, .15); g.box(.20, .09, .22, 0, 1.532, -.12, 0xdfe3e8, .3);
    this.blue = { value: new THREE.Vector2() }; const bm = patch(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .25 }), 'puente', { uniforms: { uBlue: this.blue }, vpars: 'varying vec3 vB;', vert: [['#include <begin_vertex>', '#include <begin_vertex>\nvB = position;']], fpars: 'uniform vec2 uBlue; varying vec3 vB;', frag: [['#include <emissivemap_fragment>', 'if (abs(vB.x) > .11 && vB.y > 1.49) totalEmissiveRadiance += vec3(.05, .20, 1.) * (vB.x > 0. ? uBlue.x : uBlue.y);']] });
    this.bar = new THREE.Mesh(g.build(), bm); this.bar.matrixAutoUpdate = false; this.bar.frustumCulled = false; scene.add(this.bar);
    this.hg = new THREE.BufferGeometry(); this.hg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(12), 3)); this.hg.setAttribute('color', new THREE.BufferAttribute(new Float32Array(12), 3)); this.halo = new THREE.Points(this.hg, new THREE.PointsMaterial({ map: glow, size: 3.2, vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false })); this.halo.frustumCulled = false; scene.add(this.halo);
    this.pool = new THREE.InstancedMesh(new THREE.PlaneGeometry(17, 17).rotateX(-Math.PI / 2).translate(0, .24, 0), lightPool(glow, 0x2f62ff, 9, { polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }), 1); this.pool.frustumCulled = false; scene.add(this.pool);
    // radares: caja gris sobre poste, una por sitio
    const rg = new GeoBuilder().box(.16, 1.5, .16, 0, .5, 0, 0x6f757a, .5, .7).box(.62, .95, .42, 0, 1.65, 0, 0xb9bfc4, .45, .5).box(.66, .05, .48, 0, 2.15, 0, 0x5b6166, .5, .6); for (const s of [1, -1]) { rg.box(.26, .26, .03, -.12, 1.8, s * .215, 0x0b0e12, .06, .2).box(.18, .18, .03, .17, 1.8, s * .215, 0xe9edf0, .1, .1).box(.44, .16, .02, 0, 1.4, s * .215, 0xf2c01e, .6); }
    this.box = new THREE.InstancedMesh(rg.build(), vertexMat(), roads.radars.length); this.box.castShadow = true; roads.radars.forEach((q, i) => { q.y = terrain.h(q.x, q.z); this.box.setMatrixAt(i, this.M.makeRotationY(q.a).setPosition(q.x, q.y, q.z)); }); this.box.computeBoundingSphere(); scene.add(this.box);
    // control: conos, cartel y dos agentes
    const cg = new GeoBuilder().box(.36, .035, .36, 0, .02, 0, 0x1b1d20, .9).add(new THREE.CylinderGeometry(.028, .135, .56, 10, 1), new THREE.Matrix4().makeTranslation(0, .32, 0), 0xc43d08, .7).add(new THREE.CylinderGeometry(.075, .097, .12, 10, 1), new THREE.Matrix4().makeTranslation(0, .36, 0), 0xc4c4c0, .6);
    this.cones = new THREE.InstancedMesh(cg.build(), vertexMat(), 10); this.cones.castShadow = true; this.cones.frustumCulled = false; scene.add(this.cones);
    const tex = canvasTex(512, 384, (x) => { x.fillStyle = '#ffd21e'; x.fillRect(0, 0, 512, 384); x.strokeStyle = '#111'; x.lineWidth = 14; x.strokeRect(14, 14, 484, 356); x.fillStyle = '#111'; x.textAlign = 'center'; x.font = '700 104px "Barlow Condensed", Arial'; x.fillText('CONTROL', 256, 140); x.fillText('POLICÍA', 256, 244); x.font = '600 62px "Barlow Condensed", Arial'; x.fillText('Modere velocidad', 256, 332); });
    this.board = new THREE.Mesh(new THREE.PlaneGeometry(1.15, .86).translate(0, .95, 0), new THREE.MeshStandardMaterial({ map: tex, roughness: .5, side: THREE.DoubleSide, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: .06 })); this.board.matrixAutoUpdate = false; this.board.castShadow = true; scene.add(this.board);
    // recuadro pintado en el carril: dónde hay que parar
    const st = canvasTex(256, 640, (x) => { x.clearRect(0, 0, 256, 640); x.fillStyle = 'rgba(30, 90, 255, .42)'; x.fillRect(0, 0, 256, 640); x.strokeStyle = '#fff'; x.lineWidth = 14; x.strokeRect(9, 9, 238, 622); x.fillStyle = '#fff'; x.fillRect(0, 0, 256, 46); x.textAlign = 'center'; x.font = '700 104px "Barlow Condensed", Arial'; x.save(); x.scale(1, 1.75); x.fillText('PARA', 128, 165); x.fillText('AQUÍ', 128, 285); x.restore(); });
    const sg = new THREE.PlaneGeometry(1, 1, 2, 8); this.mark = new THREE.Mesh(sg, new THREE.MeshBasicMaterial({ map: st, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -6, color: 0xc8c8c8 })); this.mark.frustumCulled = false; sg.attributes.position.array.fill(-999); scene.add(this.mark);
    const ft = canvasTex(256, 192, (x) => { x.clearRect(0, 0, 256, 192); x.fillStyle = '#1e5aff'; x.fillRect(6, 6, 244, 104); x.strokeStyle = '#fff'; x.lineWidth = 8; x.strokeRect(10, 10, 236, 96); x.beginPath(); x.moveTo(88, 122); x.lineTo(168, 122); x.lineTo(128, 180); x.closePath(); x.fill(); x.stroke(); x.fillStyle = '#fff'; x.textAlign = 'center'; x.font = '700 62px "Barlow Condensed", Arial'; x.fillText('PARA AQUÍ', 128, 80); });
    this.flag = new THREE.Sprite(new THREE.SpriteMaterial({ map: ft, transparent: true, depthTest: false, depthWrite: false, fog: false, color: 0xd8d8d8 })); this.flag.center.set(.5, 0); this.flag.renderOrder = 8; this.flag.frustumCulled = false; this.flag.scale.setScalar(0); scene.add(this.flag);
    this.men = agents(scene, 2, DUTY); this.man = [0, 1].map(() => ({ x: 0, z: 0, y: 0, a: 0, mode: 0, ph: 0, tx: 0, tz: 0, p: { c: 0, b: 0, r: 0, k: 0 }, want: null })); this.meshes = [...m.parts, this.bar, this.halo, this.pool, this.cones, this.board, this.mark, this.flag, this.men.mesh];
    this.hist = []; try { this.hist = JSON.parse(localStorage.getItem('altos')) || []; } catch { /* sin memoria */ } this.recent = []; try { this.recent = JSON.parse(localStorage.getItem('controles')) || []; } catch { /* sin memoria */ } this.spots = this._spots(signs); this.D = this._dist(); this._hide();
  }
  // Rectas despejadas donde cabe un control, para cada sentido
  _spots(signs) {
    const R = this.roads, out = [];
    for (const e of R.edges) for (let i = 80; i < e.n - 80; i += 20) for (const dir of [1, -1]) { const s = e.s[i] - 9.5 * dir; if (s < (PRUEBA ? 90 : 130) || s > e.len - (PRUEBA ? 90 : 130)) continue;      // el coche queda entre dos hitos
      let ok = !R.radars.some((q) => q.e === e && Math.abs(q.s - s) < (PRUEBA ? 60 : 170)) && !(e.lay || []).some((v) => Math.abs(v.s - s) < 60); for (let u = -75; ok && u <= 60; u += 15) { const p = s + u * dir; if (R.tunnel(e, p, 30) || R.town(e, p, 40) || Math.abs(R.at(e, p, _a).k) > 1 / (PRUEBA ? 85 : 130)) ok = false; }
      for (let u = 5; ok && u <= 14; u += 3) { const o = R.at(e, s + u * dir, _a), l = -dir * (HW + 1.75), x = o.x + o.tz * l, z = o.z - o.tx * l; if (e.rail[dir > 0 ? 1 : 0][o.i] || Math.abs(this.t.h(x, z) - o.y) > .55 || this.t.slope(x, z) > .3 || signs.some((q) => Math.hypot(q.x - x, q.z - z) < 3.4)) ok = false; }
      if (ok) out.push({ e, s, dir });
    }
    return out;
  }
  _dist() { const n = this.roads.nodes.length, D = Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => i === j ? 0 : 1e9)); for (const e of this.roads.edges) D[e.a][e.b] = D[e.b][e.a] = Math.min(D[e.a][e.b], e.len); for (let k = 0; k < n; k++) for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) D[i][j] = Math.min(D[i][j], D[i][k] + D[k][j]); return D; }
  _hide() { const Z = this.M.makeScale(0, 0, 0); for (let i = 0; i < 10; i++) this.cones.setMatrixAt(i, Z); this.cones.instanceMatrix.needsUpdate = true; this.board.matrix.copy(Z); this.men.hide(); this._mark(null); }
  _flag(on, d) { const c = this.c, k = on ? Math.max(1.6, d * .085) : 0; this.flag.scale.set(k * 1.33, k, 1); if (k) { const p = this._lat(c.e, c.s - 6.4 * c.dir, c.dir, LANE, _b); this.flag.position.set(p.x, this.t.ground(p.x, p.z) + 1.3, p.z); } }
  _mark(c) { this.flag?.scale.setScalar(0);  const P = this.mark.geometry.attributes.position; for (let i = 0; i < P.count; i++) { if (!c) { P.setXYZ(i, -999, -999, -999); continue; } const a = i % 3, b = i / 3 | 0, p = this._lat(c.e, c.s - (3.4 + b / 8 * 6.4) * c.dir, c.dir, LANE + (a - 1) * 1.25, _b); P.setXYZ(i, p.x, this.t.ground(p.x, p.z) + .035, p.z); } P.needsUpdate = true; }
  _off() { const u = this.u; u.on = false; u.mode = ''; u.m.hide(0); u.m.flush(); this.bar.matrix.makeScale(0, 0, 0); this.pool.setMatrixAt(0, this.bar.matrix); this.pool.instanceMatrix.needsUpdate = true; this.hg.attributes.position.array.fill(-999); this.hg.attributes.position.needsUpdate = true; }
  get chasing() { return this.u.mode === 'chase'; }
  clear(wait = 40) { this._hide(); this._off(); this.c = null; this.traffic.zone = null; this.traffic.siren = null; this.siren = null; this.text = ''; this.wait = wait; }
  _lat(e, s, dir, l, o) { this.roads.at(e, s, o); const x = o.x + o.tz * l * -dir, z = o.z - o.tx * l * -dir; o.x = x; o.z = z; o.fx = o.tx * dir; o.fz = o.tz * dir; return o; }      // l: metros a la derecha de la marcha
  fine(eur) { this.fines += eur; this.count++; }

  // ---------- radares ----------
  _radars(n, P, kmh) {
    this.flash = Math.max(0, this.flash - this.dt); const p = this.prevS; this.prevS = n ? { e: n.e, s: n.s } : null; if (!n || !p || p.e !== n.e || Math.abs(n.s - p.s) > 20 || kmh < 20 || n.dist > HW + 2) return;
    for (const q of this.roads.radars) if (q.e === n.e) { const d = n.s >= p.s ? 1 : -1, at = q.s - d * 9; if ((p.s - at) * d >= 0 || (n.s - at) * d < 0 || kmh <= q.lim + MARGIN) continue; const ex = kmh - q.lim, eur = EUR[FINES[q.lim].filter((l) => ex > l).length]; this.flash = .16; this.shot = q; this.sd = d; this.photo = true; this.fine(eur); this.say(`Foto a ${kmh} km/h`, `Límite ${q.lim}. Multa de ${eur} €`); }
  }

  // ---------- control ----------
  // Sitios por delante, también pasado el siguiente cruce: [sitio, metros]
  _ahead(e, s, dir, lo, hi) {
    const out = [], seen = new Set(), go = (e, s, dir, d, first) => {
      const key = e.id + '/' + dir; if (!first) { if (seen.has(key)) return; seen.add(key); }
      for (const q of this.spots) if (q.e === e && q.dir === dir) { const m = d + (q.s - s) * dir; if ((q.s - s) * dir > 0 && m > lo && m < hi) out.push([q, m]); }
      const rest = d + (dir > 0 ? e.len - s : s), k = dir > 0 ? e.b : e.a; if (rest < hi) for (const f of this.roads.edges) { if (f.a === k && f !== e) go(f, 0, 1, rest); if (f.b === k && f !== e) go(f, f.len, -1, rest); }
    }; go(e, s, dir, 0, true); return out;
  }
  // ¿Te paran o pasas? Al azar, pero nunca más de dos veces seguidas lo mismo; en pruebas, alternando. Cuenta el último control vivido, aunque se recargue la página
  _turn() { const h = this.hist; if (PRUEBA) return h[0] !== 1; if (h.length > 1 && h[0] === h[1]) return !h[0]; return Math.random() < .55; }
  _done(stop) { this.hist = [stop ? 1 : 0, ...this.hist].slice(0, 2); try { localStorage.setItem('altos', JSON.stringify(this.hist)); } catch { /* sin memoria */ } }
  // Metros por carretera entre dos puntos
  _road(e, s, f, t) { const D = this.D, end = (k) => Math.min(D[k][f.a] + t, D[k][f.b] + f.len - t); return Math.min(e === f ? Math.abs(s - t) : 1e9, s + end(e.a), e.len - s + end(e.b)); }
  _setup(n, P) {
    const d0 = n.tx * Math.sin(P.h) + n.tz * Math.cos(P.h) >= 0 ? 1 : -1, L = this._ahead(n.e, n.s, d0, 200, PRUEBA ? 1500 : 1900); if (!L.length) { this.wait = 3; return; }
    // al azar de verdad: primero se descartan los sitios cercanos a los últimos (se recuerdan entre partidas) y luego se sortea la distancia, no el sitio, para que las rectas largas no salgan siempre
    const R = this.recent, x0 = (q) => (q.x === undefined ? (this.roads.at(q.e, q.s, _a), q.x = _a.x, q.z = _a.z) : 0, q), old = (q) => { x0(q); let k = 99; for (let i = R.length - 1; i >= 0; i--) if (Math.hypot(R[i][0] - q.x, R[i][1] - q.z) < 350) { k = R.length - 1 - i; break; } return k; };
    const best = Math.max(...L.map(([q]) => Math.min(6, old(q)))); if (best < 2) { this.wait = 3; return; }      // antes nada que repetir uno de los dos últimos
    const M = L.filter(([q]) => Math.min(6, old(q)) === best), lo = Math.min(...M.map((m) => m[1])), hi = Math.max(...M.map((m) => m[1])), t = lo + Math.random() * (hi - lo), q = M.reduce((a, b) => Math.abs(b[1] - t) < Math.abs(a[1] - t) ? b : a)[0];
    R.push([Math.round(q.x), Math.round(q.z)]); if (R.length > 10) R.shift(); try { localStorage.setItem('controles', JSON.stringify(R)); } catch { /* sin memoria */ }
    const { e, s, dir } = q, c = this.c = { ...q, st: 'far', stop: this._turn(), t: 0, men: 1, pops: 0, rev: 0 }, u = this.u, o = this._lat(e, s + 9.5 * dir, dir, HW + 1.75, _a);
    Object.assign(u, { on: true, mode: 'park', x: o.x, z: o.z, h: Math.atan2(o.fx, o.fz), v: 0, crash: 0, cx: 0, cz: 0, ca: 0, lost: 0, near: 0 });
    c.cones = []; for (let i = 0; i < 10; i++) { const d = -26 + i * 4.6, p = this._lat(e, s + d * dir, dir, HW - .15 - .35 * clamp((d + 26) / 20, 0, 1), _b); c.cones.push({ x: p.x, z: p.z, up: true }); } c.cones.forEach((k, i) => this._cone(k, i));
    const b = this._lat(e, s - 62 * dir, dir, HW + 1.2, _b); this.board.matrix.makeRotationY(Math.atan2(-b.fx, -b.fz)).setPosition(b.x, this.t.h(b.x, b.z), b.z);
    const A = this.man; this._to(0, 0, HW - .2, true); this._to(1, 7.5, HW + .45, true); A[0].mode = A[1].mode = 0; A[0].face = A[1].face = Math.atan2(-o.fx, -o.fz); this.traffic.zone = c; this._mark(c);
  }
  _cone(k, i, a = 0) { this.cones.setMatrixAt(i, this.M.makeRotationFromEuler(new THREE.Euler(k.up ? 0 : 1.45, a, 0, 'YXZ')).setPosition(k.x, this.t.ground(k.x, k.z) + (k.up ? 0 : .12), k.z)); this.cones.instanceMatrix.needsUpdate = true; }
  // Hueco hasta el coche que va delante en tu carril
  gap() { const n = this.pn, c = this.c; let g = 1e3; if (n && n.e === c.e) for (const v of this.traffic.list) if (v.on && !v.conn && v.e === c.e && v.dir === c.dir) { const d = ((v.dir > 0 ? v.s : v.e.len - v.s) - n.s) * c.dir; if (d > 0 && d < g) g = d; } return g; }
  ahead() { const c = this.c, n = this.pn; return n && n.e === c.e ? (c.s - n.s) * c.dir : 1e3; }      // metros hasta el agente
  // Fin de la cinemática: 'free' vigilan cómo sales, 'pass' te dejan en paz, 'flee' persecución
  resume(st) { const A = this.man[0], c = this.c; A.want = null; if (st === 'flee') { this._chase('Te has largado del control'); return; } A.mode = 0; A.look = true; c.st = st === 'pass' ? 'done' : 'free'; c.t = 0; c.ok = st === 'pass'; c.rev = 0; c.gone = 0; c.pops = null; this.text = st === 'free' ? 'Sal despacio y sin hacer ruido' : ''; }
  _to(i, d, l, now) { const c = this.c, p = this._lat(c.e, c.s + d * c.dir, c.dir, l, _b), m = this.man[i]; m.tx = p.x; m.tz = p.z; if (now) { m.x = p.x; m.z = p.z; } }
  _men(dt, P) {
    const f = Math.sin(P.h), g = Math.cos(P.h), sp = Math.hypot(P.v.x, P.v.z);
    this.man.forEach((m, i) => {
      const dx = m.tx - m.x, dz = m.tz - m.z, d = Math.hypot(dx, dz); let walk = d > .08, v = m.run > 0 ? 6 : 1.7; m.run = Math.max(0, (m.run || 0) - dt); if (walk) { const k = Math.min(1, v * dt / d); m.x += dx * k; m.z += dz * k; m.a = Math.atan2(dx, dz); m.ph += dt * v * 4.4; } else { const w = m.look ? Math.atan2(P.x - m.x, P.z - m.z) : m.face; m.a += Math.atan2(Math.sin(w - m.a), Math.cos(w - m.a)) * Math.min(1, dt * 6); }
      // nadie se queda delante del coche
      const x = m.x - P.x, z = m.z - P.z, lz = x * f + z * g, lx = x * g - z * f; if (sp > 3 && lz > -2 && lz < 3 + sp * .75 && Math.abs(lx) < 1.7) { const s = Math.sign(lx || 1), e = 2.3 * s; m.tx = m.x + g * (e - lx); m.tz = m.z - f * (e - lx); m.run = 1; if (Math.abs(lz) < 2.8 && Math.abs(lx) < 1.3) { m.x += g * (1.4 * s - lx); m.z -= f * (1.4 * s - lx); } } else if (Math.abs(lz) < 2.65 && Math.abs(lx) < 1.25) { const s = Math.sign(lx || 1); m.x += g * (1.28 * s - lx); m.z -= f * (1.28 * s - lx); }
      for (const k in m.p) m.p[k] += ((walk ? 0 : m.want?.[k] || 0) - m.p[k]) * Math.min(1, dt * 5);
      m.y = this.t.ground(m.x, m.z); this.men.set(i, m, walk ? 1 : m.mode, m.ph);
    }); this.men.flush();
  }
  _control(dt, P, n, kmh, car, pops) {
    const c = this.c, u = this.u, A = this.man[0], on = n && n.e === c.e && n.dist < 14, d = on ? (c.s - n.s) * c.dir : 1e3, far = Math.hypot(P.x - u.x, P.z - u.z), fwd = on ? (n.tx * Math.sin(P.h) + n.tz * Math.cos(P.h)) * c.dir > 0 : false; c.t += dt;
    c.d = d; this._flag((c.st === 'far' || c.st === 'halt') && fwd && d < 240 && d > 7, d); if (c.st === 'cine') { this._men(dt, P); return; }
    const go = (st, t = '') => { c.st = st; c.t = 0; this.text = t; }, run = (why) => { this._chase(why); };
    c.cones.forEach((k, i) => { const x = k.x - P.x, z = k.z - P.z; if (!k.up || x * x + z * z > 9) return; const s = Math.sin(P.h), g = Math.cos(P.h), lx = x * g - z * s, lz = x * s + z * g; if (Math.abs(lx) < 1.05 && Math.abs(lz) < 2.4) { k.up = false; k.x += P.v.x * .12 + g * Math.sign(lx) * 1.2; k.z += P.v.z * .12 - s * Math.sign(lx) * 1.2; this._cone(k, i, Math.random() * 6); } });
    this._men(dt, P);
    if (c.st === 'far') {
      if (n && n.dist < 14) { const m = this._road(n.e, n.s, c.e, c.s); c.near = Math.min(c.near ?? 1e9, m); if (m > c.near + 120 && far > 160) { this.clear(gap(20)); return; } }      // te has desviado o has dado la vuelta: este se quita y se busca otro
      if (far > 1100 && !(n && c.near < 1e9) || (d < -40 && d > -900)) { if (far > 160) this.clear(gap(20)); return; }
      A.look = d < 95; this.text = d < 300 && d > 0 && fwd ? `Control de policía a ${Math.ceil(d / 10) * 10} m. Ve frenando` : ''; const need = clamp((kmh / 3.6) ** 2 / 9 + 16, 58, 130); if (d > need || d < 4 || !fwd) return; if (!PRUEBA && kmh > this.roads.limit(c.e, c.s) + 50) c.stop = true;
      const busy = this.traffic.list.some((v) => v.on && !v.conn && v.e === c.e && v.dir === c.dir && (c.s - (v.dir > 0 ? v.s : v.e.len - v.s)) * c.dir > -3 && (c.s - (v.dir > 0 ? v.s : v.e.len - v.s)) * c.dir < d); 
      if (busy && d > 58) return; if (busy) c.stop = false;      // hay coches de por medio: pasáis todos
      this._done(c.stop); if (!c.stop || c.stop && (kmh / 3.6) ** 2 / 9 < d - 12 && fwd) { this.want = c.stop ? 'stop' : 'pass'; go('cine'); return; }
      go('halt'); this.voice = 'alto'; A.mode = 3; this._to(0, 0, LANE);
    } else if (c.st === 'halt') {
      A.look = true; this.text = d > 10 ? `¡Alto! Para en el recuadro azul · ${Math.ceil(d / 5) * 5 - 5} m` : d > 2 ? 'Para aquí' : 'Te has pasado un poco. Para ya';
      // pasarse un poco no es huir: cuenta como huida seguir acelerando o no parar en 60 m
      c.go = d < -8 && car.thr > .3 ? (c.go || 0) + dt : 0; if (d < -60 && on || c.go > .9 || (!on && far > 70) || d > 150 && on) return run('Te has saltado el alto');
      if (kmh < 4 && far < 90) { c.w = (c.w || 0) + dt; if (c.w > .35) { this.want = 'stop'; go('cine'); } }
    }
    else if (c.st === 'free') {
      c.rev = clamp(c.rev + (car.thr > .6 && car.rpm > car.s.red * .7 ? dt : -dt * .5), 0, 2); const gone = c.gone = on ? Math.max(c.gone || 0, -d) : far > 40 ? (c.gone || 0) + dt * 20 : c.gone || 0;
      if (c.pops === null) c.pops = pops; if (c.t > .8) { if (kmh > CALM) return run('Has salido demasiado rápido'); if (c.rev > .55 || pops - c.pops >= 3) return run('Has salido haciendo ruido'); }
      if (c.t > 9) this.text = ''; if (gone > 6) { A.look = false; A.mode = 0; } if (gone > 12) this._to(0, 0, HW + .35); if (gone > OUT || c.t > 90) { this.won = true; go('done'); }
    } else if (c.st === 'done' && far > (PRUEBA ? 160 : 420)) this.clear(gap(80 + Math.random() * 80));
  }

  // ---------- persecución ----------
  _chase(why) { const u = this.u; this.c.st = 'gone'; this.c.t = 0; this.traffic.zone = null; Object.assign(u, { mode: 'chase', t: 0, lost: 0, near: 0, stuck: 0 }); this.why = why; this.text = ''; this.man.forEach((m, i) => { m.mode = 0; m.look = true; this._to(i, i * 7.5, HW + .6); }); if (this.man[0].run <= 0) this.man[0].run = 1; this.say('¡Te persiguen!', why); }
  // Sentido hacia el jugador por la carretera más corta, y ramal que toca al llegar al cruce
  _route(e, s, pe, ps) { const D = this.D, end = (k) => Math.min(D[k][pe.a] + ps, D[k][pe.b] + pe.len - ps), a = s + end(e.a), b = e.len - s + end(e.b), same = e === pe ? Math.abs(ps - s) : 1e9; return same <= Math.min(a, b) ? (ps > s ? 1 : -1) : a < b ? -1 : 1; }
  _after(e, dir, pe, ps) { const n = this.roads.nodes[dir > 0 ? e.b : e.a], end = (k) => Math.min(this.D[k][pe.a] + ps, this.D[k][pe.b] + pe.len - ps); let best = 1e9, r = null; for (const q of n.edges) { if (q.e === e) continue; const c = q.e === pe ? (q.dir > 0 ? ps : pe.len - ps) : q.e.len + end(q.dir > 0 ? q.e.b : q.e.a); if (c < best) { best = c; r = q; } } return r; }
  _drive(dt, P, kmh) {
    const u = this.u, R = this.roads, d = Math.hypot(P.x - u.x, P.z - u.z), n = R.nearest(u.x, u.z, 25, _q), pn = this.pn; this.d = d; u.t += dt;
    if (u.t < 1.1) { u.v = 0; return; }
    const direct = d < 24 || !n || !pn; let tx, tz, lim = 45, L = 8 + u.v * .42;      // 160 km/h de punta: en recta, los coches rápidos se van
    if (direct) { const k = clamp(d / 24, 0, 1), s = Math.sin(P.h), c = Math.cos(P.h); tx = P.x - s * 5 * k; tz = P.z - c * 5 * k; lim = Math.max(d > 60 ? 22 : 9, lim); L = Math.max(6, Math.min(d, L)); }
    else {
      let dir = this._route(n.e, n.s, pn.e, pn.s), left = dir > 0 ? n.e.len - n.s : n.s, side = LANE * .75, e = n.e, s = n.s + dir * L, nx = left < 95 ? this._after(e, dir, pn.e, pn.s) : null;
      for (const v of this.traffic.list) { if (!v.on) continue; const x = v.x - u.x, z = v.z - u.z, a = x * Math.sin(u.h) + z * Math.cos(u.h); if (a > -5 && a < 20 + u.v * 1.6 && Math.abs(x * Math.cos(u.h) - z * Math.sin(u.h)) < 7) side = 0; } u.side = lerp(u.side ?? side, side, Math.min(1, dt * 2.5));
      const at = (q, o) => { if (q <= left || !nx) return this._lat(e, n.s + dir * Math.min(q, left), dir, u.side, o); const w = q - left; return this._lat(nx.e, nx.dir > 0 ? w : nx.e.len - w, nx.dir, u.side, o); }, grip = 5 * (1 - .3 * clamp((u.t - 25) / 60, 0, 1));
      for (let q = 0; q < 90; q += 6) { let k = Math.abs(at(q, _a).k); if (nx && Math.abs(q - left) < 13) { const o = R.at(e, dir > 0 ? e.len : 0, _b), ax = o.tx * dir, az = o.tz * dir, w = R.at(nx.e, nx.dir > 0 ? 14 : nx.e.len - 14, _c), t = ax * w.tx * nx.dir + az * w.tz * nx.dir; if (t < .85) k = Math.max(k, .05); } lim = Math.min(lim, Math.sqrt(grip / Math.max(k, 1e-3) + 2 * 7 * q)); }
      const o = at(L, _a); tx = o.x; tz = o.z;
    }
    const fw = (P.v.x * Math.sin(u.h) + P.v.z * Math.cos(u.h)); lim = Math.min(lim, Math.max(0, fw) + Math.sqrt(2 * 5 * Math.max(0, d - 6.6)));
    for (const v of this.traffic.list) if (v.on) { const x = v.x - u.x, z = v.z - u.z, a = x * Math.sin(u.h) + z * Math.cos(u.h), b = Math.abs(x * Math.cos(u.h) - z * Math.sin(u.h)), g = a - (v.L + u.L) / 2; if (a > 0 && g < 45 && b < v.hw + u.hw + .1) lim = Math.min(lim, Math.max(0, v.v * Math.cos(v.h - u.h)) + Math.sqrt(12 * Math.max(0, g - 1.5))); }
    u.v = u.v < lim ? Math.min(lim, u.v + (u.v < 22 ? 4.6 : 4.6 * 22 / u.v) * dt) : Math.max(lim, u.v - 9.5 * dt); u.brake = u.v > lim + .5 || lim < 1 ? 1 : 0;
    const er = Math.atan2(tx - u.x, tz - u.z) - u.h, a = Math.atan2(Math.sin(er), Math.cos(er)), w = clamp(2 * u.v * Math.sin(clamp(a, -1.4, 1.4)) / L, -1.7, 1.7), wm = 13 / Math.max(4, u.v); u.wz = clamp(w, -wm, wm); u.h += u.wz * dt; u.x += Math.sin(u.h) * u.v * dt; u.z += Math.cos(u.h) * u.v * dt;
    if (n && (!direct || (pn && pn.dist < HW + .5))) { const m = R.junction(u.x, u.z) ? 9 : HW - .55, q = R.nearest(u.x, u.z, 25, _q); if (q && q.dist > m) { const k = (q.dist - m) * Math.min(1, dt * 5) * Math.sign(q.lat); u.x -= q.tz * k; u.z += q.tx * k; } }
    u.stuck = u.v < 1.5 && d > 30 ? u.stuck + dt : 0; if (u.stuck > 6) return this._lose();
    // perderlos o que te paren
    u.lost = d > 220 ? u.lost + dt * (d > 380 ? 2.5 : 1) : Math.max(0, u.lost - dt * 2); u.near = d < 13 && kmh < 6 ? u.near + dt : Math.max(0, u.near - dt); this.d = d;
    if (u.lost > 6) return this._lose(); if (u.near > 1.8) { const eur = 500; this.fine(eur); u.mode = 'caught'; u.t = 0; u.v = 0; this.say('Te han parado', `${this.why}. Multa de ${eur} €`); }
  }
  _lose() { this.say('Los has perdido', 'La policía ha dejado de seguirte'); this.clear(110 + Math.random() * 90); }

  // P: jugador, igual que en el tráfico. car: el vehículo. Devuelve si suena el disparo del radar
  update(dt, P, kmh, car, pops, time, cam) {
    this.dt = dt; this.photo = false; if (this.up !== this.u.on || this.cu !== !!this.c) { this.up = this.u.on; this.cu = !!this.c; for (const m of [...this.model.parts, this.bar, this.halo, this.pool]) m.visible = this.up; for (const m of [this.cones, this.board, this.men.mesh]) m.visible = this.cu; }      // lo que no está, ni se dibuja
    if (!this.on) return; const u = this.u, n = this.pn = this.roads.nearest(P.x, P.z, 25, this.pq ||= {}); this._radars(n, P, kmh);
    if (!this.c) { this.wait -= dt * (kmh > 15 ? 1 : .2); if (this.wait < 0 && n && n.dist < 8) this._setup(n, P); } else if (this.c.st !== 'gone') this._control(dt, P, n, kmh, car, pops);
    else { this.c.t += dt; if (this.men.mesh.visible) this._men(dt, P); }
    if (!u.on) { this.siren = this.traffic.siren = null; return; }
    if (u.crash > 0) { u.crash -= dt; u.x += u.cx * dt; u.z += u.cz * dt; u.h += u.ca * dt; const s = Math.hypot(u.cx, u.cz), f = Math.max(0, s - 7 * dt) / (s || 1); u.cx *= f; u.cz *= f; u.ca *= Math.exp(-2.5 * dt); u.v = 0; if (u.mode === 'park' && u.crash <= 0 && this.c && !this.c.ok) this._chase('Has chocado con la policía'); }
    else if (u.mode === 'chase') this._drive(dt, P, kmh);
    else if (u.mode === 'caught') { u.t += dt; if (u.t > 4 && !u.told) { u.told = true; this.text = '«Puedes seguir, pero despacito»'; this.voice = 'sigue'; } if (u.t > 9) this.text = ''; if (u.t > 9 && Math.hypot(P.x - u.x, P.z - u.z) > 200) { u.told = false; this.clear(gap(120 + Math.random() * 80)); } }
    if (!u.on) return; const pd = Math.hypot(P.x - u.x, P.z - u.z); if (pd < 12) { u.crashWas = u.crash; this.traffic._collide(u, P); if (u.crash > 1.2 && !(u.crashWas > 0)) u.crash = 1.2; u.x += u.ox; u.z += u.oz; u.ox = u.oz = 0; }
    // colocación
    const sh = Math.sin(u.h), ch = Math.cos(u.h), W = u.wb[0] - u.wb[1], g = (a, b) => this.t.ground(u.x + sh * a + ch * b, u.z + ch * a - sh * b), yf = g(u.wb[0], 0), yb = g(u.wb[1], 0), yl = g(0, .8), yr = g(0, -.8); u.y = lerp(yb, yf, -u.wb[1] / W);
    _f.set(sh * W, yf - yb, ch * W).normalize(); _l.set(ch * 1.6, yl - yr, -sh * 1.6).normalize(); _u.crossVectors(_f, _l).normalize(); _l.crossVectors(_u, _f).normalize(); this.M.makeBasis(_l, _u, _f).setPosition(u.x, u.y, u.z);
    const st = u.v > 1 ? clamp((u.wz || 0) * W / u.v * 1.2, -.5, .5) : 0; u.w.forEach((w, i) => { w.spin = (w.spin + u.v * dt / u.m.spec.wR) % 6.2832; w.steer = i < 2 ? st : 0; }); u.m.set(0, this.M, u.w); const night = G.uNight.value; u.m.setLight(0, night > .2 || u.mode === 'chase' ? 1 : .2, u.mode === 'park' ? 0 : u.brake || 0, 0, 0); u.m.flush(); this.bar.matrix.copy(this.M);
    // destellos azules: doble golpe alterno
    const hot = u.mode === 'chase', T = time * (hot ? 2.1 : 1.15), p = T % 1, b = (q) => (q % .5 < .11 || (q % .5 > .17 && q % .5 < .28)) ? 1 : 0, l = p < .5 ? b(p) : 0, r = p >= .5 ? b(p) : 0; this.blue.value.set(.35 + 22 * l, .35 + 22 * r);
    const pos = this.hg.attributes.position.array, col = this.hg.attributes.color.array, k = (night > .2 ? 1 : .6); [[.33, l], [-.33, r], [.33, l * .6], [-.33, r * .6]].forEach(([x, a], i) => { _l.set(x, 1.56, -.12 + (i > 1 ? .1 : 0)).applyMatrix4(this.M); _l.toArray(pos, i * 3); col[i * 3] = .05 * a * k; col[i * 3 + 1] = .22 * a * k; col[i * 3 + 2] = 1.3 * a * k; }); this.hg.attributes.position.needsUpdate = this.hg.attributes.color.needsUpdate = true;
    this.pool.setMatrixAt(0, this.M); this.pool.instanceMatrix.needsUpdate = true; this.pool.material.uniforms.k.value = Math.max(l, r) * night * .55; this.pool.visible = night > .2; this.siren = hot && u.t > .6 ? u : null; this.traffic.siren = this.siren;
  }
}
const _f = new THREE.Vector3(), _l = new THREE.Vector3(), _u = new THREE.Vector3();
