import * as THREE from 'three';
import { GeoBuilder, vertexMat, canvasTex } from './util.js';

// Interior visible solo desde la cámara de conductor.
export class Cockpit {
  constructor() {
    const all = this.group = new THREE.Group(), g = this.proc = new THREE.Group(), b = new GeoBuilder(), D = 0x2a2c31, S = 0x17181b, M = new THREE.Matrix4();
    const sh = new THREE.Shape(); sh.moveTo(.62, .50); sh.lineTo(.60, .74); sh.quadraticCurveTo(.62, .83, .74, .852); sh.lineTo(1.24, .80); sh.lineTo(1.24, .5); const dash = new THREE.ExtrudeGeometry(sh, { depth: 1.42, bevelEnabled: false, curveSegments: 10 }); dash.applyMatrix4(M.clone().makeRotationY(-Math.PI / 2)); dash.translate(.71, 0, 0); b.add(dash, null, D, .82);
    const hood = new THREE.CylinderGeometry(.21, .21, .22, 24, 1, false, 0, Math.PI); hood.rotateZ(Math.PI / 2); hood.rotateX(-Math.PI / 2); b.add(hood, M.clone().makeScale(1, .75, 1).setPosition(.37, .82, .87), S, .7);
    b.box(1.4, .012, .012, 0, .735, .597, 0xa8adb3, .25, .9); b.box(.34, .02, .34, 0, .56, .42, S, .5); b.box(.26, .16, .9, 0, .47, .2, D, .7); b.box(.035, .13, .035, 0, .60, .28, 0x8d9298, .3, .9); b.add(new THREE.SphereGeometry(.032, 14, 10), M.clone().makeTranslation(0, .67, .28), S, .35);
    for (const s of [1, -1]) {
      const p = (x0, y0, z0, x1, y1, z1, w, d) => { const a = new THREE.Vector3(x0, y0, z0), c = new THREE.Vector3(x1, y1, z1), l = a.distanceTo(c), q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), c.clone().sub(a).normalize()); b.add(new THREE.BoxGeometry(w, l, d), M.clone().compose(a.add(c).multiplyScalar(.5), q, new THREE.Vector3(1, 1, 1)), S, .85); };
      p(.71 * s, .86, 1.16, .555 * s, 1.335, .36, .055, .07); p(.555 * s, 1.335, .36, .55 * s, 1.35, -.9, .06, .05); p(.77 * s, .88, -.27, .56 * s, 1.34, -.33, .05, .12); b.box(.1, .42, 1.9, .79 * s, .67, .05, D, .8); b.box(.06, .03, 1.9, .745 * s, .885, .05, S, .5);
    }
    b.box(1.16, .02, 1.3, 0, 1.385, -.28, 0x1c1c20, .95); b.box(1.12, .05, .06, 0, 1.36, .37, S, .9); b.box(.24, .07, .025, 0, 1.285, .40, 0x050506, .3); b.box(.22, .055, .004, 0, 1.285, .386, 0x8b98a4, .03, 1); b.box(.02, .06, .02, 0, 1.34, .41, S, .5);
    for (const s of [1, -1]) { b.box(.5, .14, .5, .37 * s, .45, -.12, 0x1a1a1d, .7); b.box(.5, .62, .14, .37 * s, .75, -.46, 0x1a1a1d, .7, 0, 0, -.22); }
    const m = new THREE.Mesh(b.build(), vertexMat({ car: true, side: THREE.DoubleSide, envMapIntensity: .45 })); m.receiveShadow = true; g.add(m);
    const cs = new THREE.Shape(); cs.moveTo(-.74, -.5); cs.lineTo(-.74, -.055); cs.quadraticCurveTo(0, .055, .74, -.055); cs.lineTo(.74, -.5); this.cowl = new THREE.Mesh(new THREE.ShapeGeometry(cs, 16), new THREE.MeshBasicMaterial({ color: 0x050506, side: THREE.DoubleSide })); this.cowl.position.set(0, .93, 1.0); g.add(this.cowl);   // base del parabrisas
    // volante
    const w = this.wheel = new THREE.Group(), wb = new GeoBuilder(); wb.add(new THREE.TorusGeometry(.178, .0155, 12, 48), null, 0x0d0d0f, .55); wb.add(new THREE.CylinderGeometry(.055, .062, .035, 20), M.clone().makeRotationX(Math.PI / 2), 0x121214, .6);
    for (const [a, l] of [[0, .15], [Math.PI, .15], [-Math.PI / 2, .15]]) wb.box(l, .03, .014, Math.cos(a) * .1, Math.sin(a) * .1, 0, 0x2b2d31, .35, .6, 0, 0, a); wb.box(.012, .035, .034, 0, .178, 0, 0xb01820, .5);
    const wm = new THREE.Mesh(wb.build(), vertexMat({ car: true, envMapIntensity: .5 })); w.add(wm); const col = new THREE.Group(); col.position.set(.37, .815, .50); col.rotation.x = .38; col.add(w); g.add(col);
    // instrumentación y pantalla central
    this.tex = canvasTex(512, 256, () => {}); this.x = this.tex.image.getContext('2d'); const scr = new THREE.Mesh(new THREE.PlaneGeometry(.33, .15), new THREE.MeshBasicMaterial({ map: this.tex, toneMapped: true, fog: false })); scr.position.set(.37, .885, .625); scr.rotation.set(.3, Math.PI, 0, 'YXZ'); this.scr = scr; all.add(g, scr);
    this.nav = new THREE.Mesh(new THREE.PlaneGeometry(.27, .16), new THREE.MeshBasicMaterial({ map: this.ntex = canvasTex(320, 190, () => {}), color: 0xb0b0b0, fog: false })); this.nav.position.set(0, .845, .58); this.nav.rotation.set(.16, Math.PI - .2, 0, 'YXZ'); all.add(this.nav); all.visible = false;
    // limpiaparabrisas: solo con lluvia
    this.wipers = [.07, -.58].map((x) => { const p = new THREE.Group(), a = new THREE.Mesh(new GeoBuilder().box(.62, .007, .012, .33, .0, 0, 0x101113, .6).box(.46, .016, .006, .43, -.004, .004, 0x08080a, .8).build(), vertexMat({ car: true })); a.rotation.order = 'ZYX'; p.add(a); p.userData.a = a; p.visible = false; all.add(p); return p; }); this.t = 0;
  }
  // El cristal es un plano: origen en la base, x a la izquierda y u hacia arriba
  glass() { const k = this.at || [0, 0]; return { o: [0, .90 + k[0], 1.10 + k[1]], u: [0, .51, -.86] }; }
  wipe(on, ph) { const g = this.glass(); this.wipers.forEach((w, i) => { w.visible = on; if (!on) return; w.position.set(i ? -.58 : .07, g.o[1], g.o[2]); w.rotation.x = Math.atan2(g.u[2], g.u[1]); w.userData.a.rotation.z = .06 + 1.62 * (.5 - .5 * Math.cos(ph)); }); }
  // Los coches con interior propio solo usan de aquí las dos pantallas; con cabin [ancho, subir, adelantar] usan este interior ajustado: [x, y, z, inclinación, giro, ancho, alto]
  fit(C) {
    const k = C.cabin; this.at = k ? [k[1], k[2]] : C.glass || [0, 0]; this.proc.visible = !C.glb || !!k; this.proc.scale.set(k ? k[0] : 1, 1, 1); this.proc.position.set(0, k ? k[1] : 0, k ? k[2] : 0); if (C.cowl) this.cowl.position.y = C.cowl; const P = C.screens || [[.37, .885, .625, .3, 0, .33, .15], [0, .845, .58, .16, -.2, .27, .16]].map((p) => k ? [p[0] * k[0], p[1] + k[1], p[2] + k[2], ...p.slice(3)] : p);
    [this.scr, this.nav].forEach((m, i) => { const [x, y, z, rx, ry, w, h] = P[i], p = m.geometry.parameters; m.position.set(x, y, z); m.rotation.set(rx, Math.PI + ry, 0, 'YXZ'); m.scale.set(w / p.width, h / p.height, 1); });
  }
  update(dt, car, kmh, map, h) {
    this.wheel.rotation.z = car.steer * 6.2 * -1; if ((this.t += dt) < .06) return; this.t = 0; const x = this.x; x.fillStyle = '#06080b'; x.fillRect(0, 0, 512, 256); const r = Math.min(1, car.rpm / (car.s.red + 300)), a0 = Math.PI * .8, a1 = Math.PI * 2.2;
    x.lineWidth = 12; x.strokeStyle = '#23282e'; x.beginPath(); x.arc(256, 142, 104, a0, a1); x.stroke(); x.strokeStyle = car.rpm > car.s.red * .95 ? '#e5313a' : '#e8edf2'; x.beginPath(); x.arc(256, 142, 104, a0, a0 + (a1 - a0) * r); x.stroke();
    x.fillStyle = '#f4f7fa'; x.textAlign = 'center'; x.font = '600 84px "Barlow Condensed", Arial'; x.fillText(kmh, 256, 162); x.font = '500 26px "Barlow Condensed", Arial'; x.fillStyle = '#8d98a3'; x.fillText('km/h', 256, 194); x.font = '600 60px "Barlow Condensed", Arial'; x.fillStyle = '#f4f7fa'; x.fillText(car.gear < 0 ? 'R' : car.gear, 440, 150); x.font = '500 24px "Barlow Condensed", Arial'; x.fillStyle = '#8d98a3'; x.fillText((car.rpm / 1000).toFixed(1) + ' ×1000', 440, 186); x.fillText(car.tcs ? 'TC' : car.abs ? 'ABS' : '', 74, 150); this.tex.needsUpdate = true;
    if ((this.n = (this.n || 0) + 1) % 4 === 1) { const y = this.ntex.image.getContext('2d'); y.save(); y.fillStyle = '#c9cfc0'; y.fillRect(0, 0, 320, 190); y.translate(160, 125); y.rotate(h + Math.PI); y.scale(3.4, 3.4); y.translate(-(car.pos.x + 2560) / 5, -(car.pos.z + 2560) / 5); y.drawImage(map, 0, 0); y.restore(); y.fillStyle = '#d2232a'; y.strokeStyle = '#fff'; y.lineWidth = 3; y.beginPath(); y.moveTo(160, 110); y.lineTo(171, 138); y.lineTo(160, 131); y.lineTo(149, 138); y.closePath(); y.stroke(); y.fill(); this.ntex.needsUpdate = true; }
  }
}
