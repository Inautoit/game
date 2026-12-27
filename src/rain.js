import * as THREE from 'three';
import { Pass, FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { G, rng, sstep } from './util.js';

// Dónde se acumula el agua: misma fórmula en el sombreador del asfalto y en la física (0 seco .. 1 charco)
const field = (x, z) => Math.sin(x * .19 + 1.3 * Math.sin(z * .13)) + Math.sin(z * .21 + 1.1 * Math.sin(x * .15)) + .5 * Math.sin(x * .53 - z * .47);
export const puddle = (x, z) => sstep(1.12, 1.5, field(x, z));

// Reflejos en el agua: por cada píxel de asfalto mojado (lo marca en el alfa) sigue el rayo reflejado por la imagen
export class Reflections extends Pass {
  constructor(steps) {
    super(); this.enabled = false; this.m = new THREE.ShaderMaterial({ depthTest: false, depthWrite: false, uniforms: { t: { value: null }, d: { value: null }, P: { value: new THREE.Matrix4() }, I: { value: new THREE.Matrix4() }, px: { value: new THREE.Vector2() } }, vertexShader: 'varying vec2 u; void main() { u = uv; gl_Position = vec4(position.xy, 0., 1.); }',
      fragmentShader: `varying vec2 u; uniform sampler2D t; uniform highp sampler2D d; uniform highp mat4 P, I; uniform vec2 px;
        highp vec3 at(vec2 q) { highp vec4 v = I * vec4(vec3(q, texture2D(d, q).r) * 2. - 1., 1.); return v.xyz / v.w; }
        vec3 near(vec3 a, vec3 b, vec3 c) { vec3 e = b - a, f = a - c; return abs(e.z) < abs(f.z) ? e : f; }
        void main() { vec4 c = texture2D(t, u); float m = 1. - c.a; if (m < .012) { gl_FragColor = vec4(c.rgb, 1.); return; }
          highp vec3 p = at(u); vec3 n = normalize(cross(near(p, at(u + vec2(px.x, 0.)), at(u - vec2(px.x, 0.))), near(p, at(u + vec2(0., px.y)), at(u - vec2(0., px.y))))), r = reflect(normalize(p), n);
          float j = fract(52.98 * fract(dot(gl_FragCoord.xy, vec2(.06711, .00584)))), s = .18 * (1. + .3 * j), last = 0.; vec2 q = u; float ok = 0.;
          for (int i = 0; i < ${steps}; i++) { highp vec3 w = p + r * s; highp vec4 k = P * vec4(w, 1.); if (k.w < .05) break; q = k.xy / k.w * .5 + .5; if (q.x < 0. || q.y < 0. || q.x > 1. || q.y > 1.) break;
            float g = at(q).z - w.z; if (g > .02 + s * .004 && g < .5 + s * .22 && texture2D(t, q).a > .985) { float a = last, b = s; for (int o = 0; o < 5; o++) { float h = (a + b) * .5; vec3 y = p + r * h; vec4 e = P * vec4(y, 1.); vec2 f = e.xy / e.w * .5 + .5; if (at(f).z > y.z) { b = h; q = f; } else a = h; } s = b; ok = 1.; break; }
            last = s; s *= ${Math.pow(70 / .18, 1 / steps).toFixed(4)}; }
          if (ok > .5) { vec2 e = min(q, 1. - q); ok = smoothstep(0., .07, e.x) * smoothstep(0., .05, e.y) * (1. - smoothstep(35., 68., s)); float b = min(s * .0016, .016); vec3 h = vec3(0.); float tw = 0.; for (int i = -3; i < 4; i++) { float f = float(i) + (j - .5), w = exp(-f * f * .16); h += min(texture2D(t, q + vec2(b * .12 * f, b * f)).rgb, vec3(12.)) * w; tw += w; } c.rgb = mix(c.rgb, h / tw, m * ok); }
          gl_FragColor = vec4(c.rgb, 1.); }` }); this.q = new FullScreenQuad(this.m);
  }
  setSize(w, h) { this.m.uniforms.px.value.set(1 / w, 1 / h); }
  render(r, w, read) { const u = this.m.uniforms; u.t.value = read.texture; u.d.value = read.depthTexture; u.P.value.copy(this.cam.projectionMatrix); u.I.value.copy(this.cam.projectionMatrixInverse); r.setRenderTarget(this.renderToScreen ? null : w); this.q.render(r); }
}

// Gotas cayendo alrededor de la cámara y salpicaduras en el suelo
export class Rain {
  constructor(scene, count) {
    const r = rng(31), g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]); g.setAttribute('aR', new THREE.InstancedBufferAttribute(new Float32Array(count * 4).map(() => r()), 4)); g.instanceCount = count;
    this.u = { uTime: G.uTime, uAmb: G.uAmb, k: { value: 0 }, fall: { value: new THREE.Vector3() }, cv: { value: new THREE.Vector3() }, min: { value: .9 }, car: { value: new THREE.Vector4() }, hd: { value: new THREE.Vector3() } };
    const mat = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: this.u,
      vertexShader: `attribute vec4 aR; uniform float uTime, k, min; uniform vec3 fall, cv, hd, uAmb; uniform vec4 car; varying vec4 c; varying vec2 q;
        void main() { vec3 B = vec3(30., 16., 30.); vec3 w = mod(aR.xyz * B + fall - cameraPosition, B) - B * .5 + cameraPosition; vec3 v = vec3(1.1, -9. - aR.w * 2., .5) - cv; float L = length(v); vec3 d = v / L; float D = length(w - cameraPosition); vec3 sd = normalize(cross(d, w - cameraPosition));
          vec3 p = w + d * position.y * min2(L * .028) + sd * position.x * (.0021 + D * .0005); q = position.xy; vec3 f = w - car.xyz; float a = dot(f, hd), o = length(f - hd * a); float lit = car.w * smoothstep(.2, 2., a) * smoothstep(a * .28 + 1.4, a * .12, o) * exp(-a * .06);
          c = vec4(uAmb * 1.7 + .012 + vec3(1., 1.02, 1.1) * lit * 1.6, k * step(aR.w, k) * smoothstep(min, min + .7, D) * smoothstep(15., 8., D) * (.42 + .5 * lit)); gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.); }`.replace('min2(', 'min3(').replace('void main()', 'float min3(float a) { return a < .75 ? a : .75; }\n        void main()'),
      fragmentShader: 'varying vec4 c; varying vec2 q; void main() { gl_FragColor = vec4(c.rgb, c.a * max(0., 1. - q.x * q.x) * smoothstep(0., .25, q.y) * smoothstep(1., .7, q.y)); }' });
    this.o = new THREE.Mesh(g, mat); this.o.frustumCulled = false; this.o.renderOrder = 7; this.o.visible = false; scene.add(this.o);
    const n = this.n = Math.round(count / 11), sg = new THREE.BufferGeometry(); this.sp = new THREE.BufferAttribute(new Float32Array(n * 4).fill(-99), 4); sg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3)); sg.setAttribute('aS', this.sp);
    this.su = { uTime: G.uTime, uAmb: G.uAmb, h: { value: 800 }, k: this.u.k }; this.s = new THREE.Points(sg, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: this.su, vertexShader: 'attribute vec4 aS; uniform float uTime, h; varying float a; void main() { a = (uTime - aS.w) / .26; vec4 p = viewMatrix * vec4(aS.x, aS.y + .035, aS.z, 1.); gl_PointSize = a > 1. ? 0. : clamp(.085 * h / -p.z, 0., 60.); gl_Position = a > 1. || a < 0. ? vec4(0., 0., 9., 1.) : projectionMatrix * p; }',
      fragmentShader: 'varying float a; uniform vec3 uAmb; uniform float k; void main() { vec2 p = gl_PointCoord * 2. - 1.; p.y = -p.y; float w = .2 + a * .75, y = p.y + .55; float crown = smoothstep(w * .9, .0, abs(p.x)) * smoothstep(-.05, .15, y) * smoothstep(1.2 * (1. - a * .4), .0, y) * .7, ring = smoothstep(.09, .0, abs(length(vec2(p.x, y * 3.2)) - w)); float al = max(crown, ring * .8) * (1. - a) * k * .55; if (al < .01) discard; gl_FragColor = vec4(uAmb * 2.2 + .02, al); }' })); this.s.frustumCulled = false; this.s.renderOrder = 5; this.s.visible = false; scene.add(this.s); this.i = 0; this.acc = 0;
  }
  // k: intensidad de lluvia donde está la cámara
  update(dt, k, cam, vel, px, ground, inside, car, dir, light) {
    this.o.visible = this.s.visible = k > .01; if (k <= .01) return; const u = this.u; u.k.value = k; u.fall.value.add(_v.set(1.1, -9, .5).multiplyScalar(dt)); for (const [a, B] of [['x', 30], ['y', 16], ['z', 30]]) u.fall.value[a] %= B; u.cv.value.copy(vel); u.min.value = inside ? 2.0 : .7; u.car.value.set(car.x, car.y, car.z, light); u.hd.value.copy(dir); this.su.h.value = px / (2 * Math.tan(cam.fov * Math.PI / 360));
    this.acc = Math.min(40, this.acc + dt * this.n * 3.4 * k); cam.getWorldDirection(_v); const A = Math.atan2(_v.x, _v.z), a = this.sp.array;
    while (this.acc >= 1) { this.acc--; const r = 1.5 + Math.random() ** 1.6 * 24, b = A + (Math.random() - .5) * 2.2, x = cam.position.x + Math.sin(b) * r, z = cam.position.z + Math.cos(b) * r, y = ground(x, z), o = (this.i = (this.i + 1) % this.n) * 4; if (y === null) continue; a[o] = x; a[o + 1] = y; a[o + 2] = z; a[o + 3] = G.uTime.value - Math.random() * dt; }
    this.sp.needsUpdate = true;
  }
}
const _v = new THREE.Vector3();

// Ondas de las gotas sobre el agua, charcos y brillo del asfalto (para el material de la carretera)
export const WET = `
  float pudF(vec2 p) { return sin(p.x * .19 + 1.3 * sin(p.y * .13)) + sin(p.y * .21 + 1.1 * sin(p.x * .15)) + .5 * sin(p.x * .53 - p.y * .47); }
  vec2 rip(vec2 p, float t) { vec2 i = floor(p), f = fract(p) - .5; vec3 h = fract(sin(vec3(dot(i, vec2(127.1, 311.7)), dot(i, vec2(269.5, 183.3)), dot(i, vec2(419.2, 371.9)))) * 43758.5); t = fract(t + h.z); f -= (h.xy - .5) * .5; float d = length(f) + 1e-4, k = d - t * .42; return f / d * sin(k * 60.) * smoothstep(.07, 0., abs(k)) * (1. - t); }`;
