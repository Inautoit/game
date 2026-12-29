import * as THREE from 'three';
import { G } from './util.js';
import { loadSky } from './assets.js';

// u = acimut del sol en la panorámica; elev en grados
export const TIMES = {
  day: { label: 'Mediodía', u: .5898, elev: 48, sun: 0xfff1dc, sunI: 3.5, env: .95, fog: 0xa9bfd8, fogSun: 0xdfe6ee, dens: .00016, gain: 1.05, ground: 0x39402c, exp: .92, night: 0, amb: [.42, .52, .70], ambG: [.20, .20, .14] },
  sunset: { label: 'Atardecer', u: .6, elev: 13, sun: 0xffb070, sunI: 3.6, env: .95, fog: 0x9c9fb2, fogSun: 0xffb877, dens: .00024, gain: 1.15, ground: 0x2b2622, exp: 1.0, night: .35, amb: [.30, .33, .42], ambG: [.15, .12, .09] },
  night: { label: 'Noche', u: .72, elev: 42, sun: 0x8fa9e0, sunI: 1.0, env: .9, fog: 0x18233c, fogSun: 0x22304f, dens: .00022, gain: .85, ground: 0x080b10, exp: 1.25, night: 1, amb: [.045, .062, .11], ambG: [.012, .014, .018] },
};
export class Sky {
  constructor(scene, renderer, q) {
    this.scene = scene; this.r = renderer; this.pm = new THREE.PMREMGenerator(renderer); this.cache = {};
    this.mat = new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, uniforms: { t: { value: null }, gain: { value: 1 }, sd: G.uSunDir, sc: { value: new THREE.Color() }, gr: { value: new THREE.Color() }, fg: { value: new THREE.Color() }, disc: { value: 1 }, env: { value: 0 } },
      vertexShader: 'varying vec3 v; void main() { v = position; vec4 p = projectionMatrix * vec4(mat3(modelViewMatrix) * position, 1.); gl_Position = p.xyww; }',
      fragmentShader: `uniform sampler2D t; uniform float gain, disc, env; uniform vec3 sd, sc, gr, fg; varying vec3 v;
        void main() { vec3 d = normalize(v); float a = atan(d.z, d.x); vec2 u = vec2(a / 6.2831853 + .5, 1. - (.5 - asin(clamp(d.y, -1., 1.)) / 3.14159265) / .5625);
          vec2 dx = dFdx(u), dy = dFdy(u); dx.x -= round(dx.x); dy.x -= round(dy.x); vec3 c = textureGrad(t, u, dx, dy).rgb; float m = max(c.r, max(c.g, c.b)); c = c / (1.08 - .78 * m) * gain;
          c = mix(c, fg, (1. - smoothstep(-.02, .16, d.y)) * .75);
          float s = max(dot(d, sd), 0.); c += sc * disc * (smoothstep(.99985, .99995, s) * 60. + pow(s, 900.) * 1.2 + pow(s, 60.) * .12);
          if (env > .5) c = mix(c, gr, smoothstep(.02, -.06, d.y));
          gl_FragColor = vec4(c, 1.); }` });
    this.dome = new THREE.Mesh(new THREE.SphereGeometry(1, 64, 40), this.mat); this.dome.frustumCulled = false; this.dome.renderOrder = -10; scene.add(this.dome);
    this.sun = new THREE.DirectionalLight(); this.sun.castShadow = q.shadow > 0; this.S = q.shadowRange; const c = this.sun.shadow.camera; c.left = c.bottom = -this.S; c.right = c.top = this.S; c.near = 1; c.far = 500; this.sun.shadow.mapSize.set(q.shadow || 512, q.shadow || 512); this.sun.shadow.bias = -.00035; this.sun.shadow.normalBias = .05; scene.add(this.sun, this.sun.target);
    scene.fog = new THREE.FogExp2(0xffffff, .0002);
  }
  async set(name) {
    const T = this.T = { ...TIMES[name], ...this.mod?.[name] }, tex = this.cache[name] ??= await loadSky(name), az = (T.u - .5) * Math.PI * 2, e = T.elev * Math.PI / 180;
    G.uSunDir.value.set(Math.cos(az) * Math.cos(e), Math.sin(e), Math.sin(az) * Math.cos(e)); G.uFogSun.value.set(T.fogSun); G.uNight.value = T.night; G.uAmb.value.setRGB(...T.amb); G.uAmbG.value.setRGB(...T.ambG);
    this.sun.color.set(T.sun); this.sun.intensity = T.sunI; this.scene.fog.color.set(T.fog); this.scene.fog.density = T.dens;
    const u = this.mat.uniforms; tex.wrapS = THREE.RepeatWrapping; u.t.value = tex; u.gain.value = T.gain; u.sc.value.set(T.sun).multiplyScalar(T.night === 1 ? .25 : 1); u.gr.value.set(T.ground); u.fg.value.set(T.fog);
    const s = new THREE.Scene(), d = new THREE.Mesh(this.dome.geometry, this.mat); d.frustumCulled = false; s.add(d); u.env.value = 1; u.disc.value = 0; const rt = this.pm.fromScene(s, 0, .1, 100); u.env.value = 0; u.disc.value = 1;
    this.rt?.dispose(); this.rt = rt; this.scene.environment = rt.texture; this.exposure = T.exp; this.night = T.night; this.envI = T.env;
  }
  update(p) {   // la sombra sigue al coche ajustada a téxeles para que no tiemble
    const d = G.uSunDir.value, s = this.sun, k = this.S * 2 / s.shadow.mapSize.x, r = _r.set(d.z, 0, -d.x).normalize(), u = _u.crossVectors(d, r), a = Math.round(p.dot(r) / k) * k, b = Math.round(p.dot(u) / k) * k, c = p.dot(d);
    s.target.position.set(0, 0, 0).addScaledVector(r, a).addScaledVector(u, b).addScaledVector(d, c); s.position.copy(s.target.position).addScaledVector(d, 250);
  }
}
const _r = new THREE.Vector3(), _u = new THREE.Vector3();
