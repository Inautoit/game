import * as THREE from 'three';
import { G } from './util.js';
// Llamarada sostenida del escape: burbujas de fuego a lo largo de cada cola (se ve bien desde cualquier lado, también de frente) y su resplandor en el suelo.
const N = 16, ADD = { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending };
export class Flare {
  constructor(scene) {
    const g = new THREE.BufferGeometry(), a = new Float32Array(4 * N * 3), P = new Float32Array(4 * N * 3); for (let p = 0; p < 4; p++) for (let i = 0; i < N; i++) a.set([p, (i + .5) / N, Math.random()], (p * N + i) * 3);
    g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setAttribute('aF', new THREE.BufferAttribute(a, 3)); const u = this.u = { k: { value: 0 }, h: { value: 800 }, uTime: G.uTime, pipe: { value: new THREE.Vector4() }, night: { value: 0 } };
    const pts = new THREE.Points(g, new THREE.ShaderMaterial({ ...ADD, uniforms: u,
      vertexShader: `attribute vec3 aF; uniform float k, h, uTime; uniform vec4 pipe; varying vec3 c; varying float s;
        void main() { float p = aF.x, t = uTime, w = .72 + .2 * sin(t * 31. + p * 2.4) + .13 * sin(t * 53. + p * 5.1) + .1 * sin(t * 97. + p), L = (.30 + .62 * k) * w * k; s = fract(aF.y + t * 5.5 + aF.z * .06);
          vec3 q = vec3((p < 2. ? 1. : -1.) * (mod(p, 2.) < .5 ? pipe.x : pipe.y), pipe.z, pipe.w); float e = s * s;
          q += vec3(sin(t * 40. + aF.z * 20. + s * 5.) * .045 * s, sin(t * 33. + aF.z * 31. + s * 4.) * .03 * s + .07 * e, -.02 - s * L);
          float r = mix(.052, .10, smoothstep(0., .35, s)) * (1. - .75 * e) * (.75 + .5 * aF.z) * (.55 + .45 * k);
          c = mix(vec3(.35, .75, 3.2), vec3(4.2, 2.1, .55), smoothstep(.02, .22, s)); c = mix(c, vec3(3.2, .75, .08), smoothstep(.35, .95, s)); c *= (1. - .85 * e) * min(1., k * 2.5) * w;
          vec4 v = modelViewMatrix * vec4(q, 1.); gl_Position = projectionMatrix * v; gl_PointSize = clamp(2. * r * h / -v.z, 1., 220.); if (k < .01) gl_Position = vec4(2., 2., 2., 1.); }`,
      fragmentShader: 'varying vec3 c; void main() { float d = length(gl_PointCoord - .5) * 2., a = max(0., 1. - d); gl_FragColor = vec4(c * a * a * 1.5, 1.); }' }));
    const fl = new THREE.Mesh(new THREE.PlaneGeometry(4.6, 4.6).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({ ...ADD, uniforms: u, vertexShader: 'varying vec2 q; uniform vec4 pipe; void main() { q = position.xz / 2.3; vec4 v = modelViewMatrix * vec4(position.x, .02, position.z + pipe.w - .55, 1.); v.xyz *= 1. - .45 / length(v.xyz); gl_Position = projectionMatrix * v; }',
      fragmentShader: 'varying vec2 q; uniform float k, uTime, night; void main() { float d = dot(q, q), a = pow(max(0., 1. - d), 3.) * k * (.75 + .25 * sin(uTime * 47.)) * mix(.05, .32, night); gl_FragColor = vec4(vec3(1., .42, .10) * a, 1.); }' }));
    this.o = new THREE.Group(); this.o.add(fl, pts); this.o.matrixAutoUpdate = false; fl.renderOrder = 4; pts.renderOrder = 7; fl.frustumCulled = pts.frustumCulled = false; scene.add(this.o);
  }
  update(dt, body, pipes, k, night, h) { this.o.visible = k > .01; if (!this.o.visible) return; const u = this.u; u.k.value = k; u.night.value = night; u.h.value = h; if (pipes) u.pipe.value.set(...pipes); this.o.matrix.copy(body); }
}
