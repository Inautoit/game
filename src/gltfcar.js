import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { patch, vertexMat, PROBE, PROBE_PARS } from './util.js';

// Coche del jugador hecho a partir de un modelo GLB preparado con tools/build-m4.py o tools/build-golf.py.
// Ofrece las mismas funciones que VehicleModel, para una sola unidad.
// Gotas que quedan sobre la chapa y los cristales
const BEADS = `
varying vec3 vBP; uniform float uWet;
float bd(vec2 p) { vec2 i = floor(p), f = fract(p) - .5; vec3 h = fract(sin(vec3(dot(i, vec2(127.1, 311.7)), dot(i, vec2(269.5, 183.3)), dot(i, vec2(419.2, 371.9)))) * 43758.5); f -= (h.xy - .5) * .45; float r = .12 + .26 * h.z * h.z; return h.x > .3 ? sqrt(max(0., 1. - dot(f, f) / (r * r))) * r : 0.; }`;
const BEAD_N = `if (uWet > .01) { vec3 a = abs(cross(dFdx(vBP), dFdy(vBP))); vec2 q = a.y > a.x && a.y > a.z ? vBP.xz : a.x > a.z ? vBP.zy : vBP.xy; float fw = length(fwidth(q)) * 80.; if (fw < .8) {
  float H = (bd(q * 80.) / 80. + bd(q * 145. + 3.7) / 145.) * uWet * (1. - smoothstep(.35, .8, fw)); vec3 sx = dFdx(-vViewPosition), sy = dFdy(-vViewPosition), R1 = cross(sy, normal), R2 = cross(normal, sx); float dt = dot(sx, R1); vec3 gr = sign(dt) * (dFdx(H) * R1 + dFdy(H) * R2); normal = normalize(abs(dt) * normal - gr * .35);
  #ifdef USE_CLEARCOAT
  clearcoatNormal = normalize(abs(dt) * clearcoatNormal - gr * .5);
  #endif
} }`;
export class GltfCar {
  static async load(file, scene) {
    const g = await new GLTFLoader().loadAsync(new URL('../assets/car/' + file, import.meta.url).href); return new GltfCar(g.scene, scene);
  }
  constructor(root, scene) {
    const maps = {}, phys = (o, k) => patch(new THREE.MeshPhysicalMaterial(o), k, { vpars: 'varying vec3 vBP;', vert: [['#include <begin_vertex>', '#include <begin_vertex>\nvBP = position;']], fpars: PROBE_PARS + BEADS, frag: [PROBE, ['#include <clearcoat_normal_fragment_maps>', '#include <clearcoat_normal_fragment_maps>\n' + BEAD_N]] }); let info = null;
    root.traverse((o) => { if (o.userData.steer) info = o.userData; if (o.isMesh && o.material.map) { maps[o.material.name] = o.material.map; o.material.map.anisotropy = 8; } });
    const M = this.mat = {
      paint: phys({ metalness: .45, roughness: .32, clearcoat: 1, clearcoatRoughness: .03, envMapIntensity: 1.15, side: THREE.DoubleSide }, 'gpaint'),
      solid: vertexMat({ car: true, side: THREE.DoubleSide }), atlas: vertexMat({ car: true, map: maps.atlas || null, side: THREE.DoubleSide }), carbon: vertexMat({ car: true, map: maps.carbon || null, side: THREE.DoubleSide }),
      glass: phys({ color: 0x050607, metalness: 0, roughness: .03, transparent: true, opacity: .62, depthWrite: false, side: THREE.DoubleSide, envMapIntensity: 1.2 }, 'gglass'),
      lens: phys({ color: 0x08090a, metalness: 0, roughness: .03, transparent: true, opacity: .22, depthWrite: false, envMapIntensity: 1 }, 'gglass'),
      rlens: phys({ color: 0x5a0306, metalness: 0, roughness: .04, transparent: true, opacity: .28, depthWrite: false, envMapIntensity: 1 }, 'gglass'),
      drl: new THREE.MeshStandardMaterial({ color: 0x999999, emissive: 0xdfeaff, roughness: .4 }), tail: new THREE.MeshStandardMaterial({ color: 0x500404, emissive: 0xff1206, roughness: .4 }), brake: new THREE.MeshStandardMaterial({ color: 0x500404, emissive: 0xff1a08, roughness: .4 }),
    };
    for (const k of ['drl', 'tail', 'brake']) if (maps[k]) { M[k].map = M[k].emissiveMap = maps[k]; M[k].color.set(0xffffff); }          // luces con dibujo
    root.traverse((o) => {
      if (!o.isMesh) return; const k = o.material.name; o.material = M[k]; if (o.geometry.attributes._rm) o.geometry.setAttribute('aRM', o.geometry.attributes._rm);
      o.frustumCulled = false; o.receiveShadow = true; o.castShadow = !/glass|lens/.test(k); if (k === 'glass') o.renderOrder = 3; if (/lens/.test(k)) o.renderOrder = 2;
    });
    const N = (n) => root.getObjectByName(n), g = this.group = new THREE.Group(); g.matrixAutoUpdate = false; g.add(N('body')); this.info = info; this.cabin = N('cabin'); if (this.cabin) g.add(this.cabin);                   // interior sencillo, solo para verlo desde fuera
    this.steer = new THREE.Group(); const [x, y, z] = info.steerAxes.map((a) => new THREE.Vector3(...a)); this.steer.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z)); this.steer.position.set(...info.steer); this.rim = N('steer'); this.steer.add(this.rim); g.add(this.steer);
    const P = (n, i) => (i > 1 && N(n + 'r')) || N(n);                 // traseras propias, si el modelo las trae
    this.wheels = [0, 1, 2, 3].map((i) => {                         // orden: delantera izq., delantera der., trasera izq., trasera der.
      const s = i % 2 ? 'R' : 'L', hub = new THREE.Group(), roll = P('wheel' + s, i).clone(); hub.rotation.order = 'YXZ'; hub.add(roll, P('caliper' + s, i).clone()); hub.position.set((i % 2 ? -1 : 1) * info.track[i < 2 ? 0 : 1], this.y0(i), i < 2 ? info.front : info.rear); g.add(hub); return { hub, roll };
    });
    scene.add(g);
  }
  y0(i) { return i > 1 && this.info.Rr || this.info.R; }           // altura del eje
  setColor(i, c) { this.mat.paint.color.set(c); }
  set(i, m, w) { this.group.matrix.copy(m); this.wheels.forEach((q, k) => { q.hub.position.y = this.y0(k) + (w[k].y || 0); q.hub.rotation.y = w[k].steer; q.roll.rotation.x = w[k].spin; }); this.rim.rotation.z = w[0].steer * 6.2; }
  setLight(i, on, brake) { this.mat.drl.emissiveIntensity = on > .5 ? 5 : 2.2; this.mat.tail.emissiveIntensity = brake ? 5 : on > .5 ? 1.8 : .25; this.mat.brake.emissiveIntensity = brake ? 6 : on > .5 ? .5 : 0; }
  inside(v) { this.mat.glass.opacity = v ? .1 : .62; if (!this.cabin || v === this.in) return; this.in = v; this.cabin.visible = this.steer.visible = !v; this.mat.paint.side = v ? THREE.FrontSide : THREE.DoubleSide; this.mat.paint.needsUpdate = true; }     // dentro, la chapa no se ve del revés
  show(v) { this.group.visible = v; }
  flush() {}
}
