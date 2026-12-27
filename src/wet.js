import * as THREE from 'three';
import { Pass, FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { G, sstep } from './util.js';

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

// Agua en movimiento: cada partícula vuela sola en la tarjeta gráfica. Tipos: 0 gota, 1 neblina, 2 lámina que se desgarra
export class Water {
  constructor(scene, n) {
    this.n = n; this.i = 0; const g = new THREE.InstancedBufferGeometry(), A = (k) => { const b = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4); b.setUsage(THREE.DynamicDrawUsage); g.setAttribute(k, b); return b; };
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]); this.b = ['a0', 'a1', 'a2'].map(A); [this.a0, this.a1, this.a2] = this.b.map((b) => b.array); for (let i = 0; i < n; i++) this.a0[i * 4 + 3] = -99; g.instanceCount = n;
    this.u = { uTime: G.uTime, uAmb: G.uAmb, cv: { value: new THREE.Vector3() }, h: { value: 800 } };
    this.o = new THREE.Mesh(g, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: this.u,
      vertexShader: `attribute vec4 a0, a1, a2; uniform float uTime, h; uniform vec3 cv; varying vec2 q; varying vec4 v;
        void main() { float t = uTime - a0.w, f = t / a1.w; q = position.xy; v = vec4(f, a2.y, a2.z, a2.w); if (t < 0. || f > 1.) { gl_Position = vec4(0., 0., 9., 1.); return; }
          bool mist = a2.y > .5 && a2.y < 1.5, sheet = a2.y > 1.5; float kd = mist ? 2.4 : sheet ? 1.1 : .55, gr = mist ? .5 : 9.8, e = exp(-kd * t); vec3 p = a0.xyz + a1.xyz * (1. - e) / kd - vec3(0., .5 * gr * t * t, 0.), vel = a1.xyz * e - vec3(0., gr * t, 0.);
          if (!mist && p.y < a0.y - .06) { gl_Position = vec4(0., 0., 9., 1.); return; } vec3 c = p - cameraPosition; float D = length(c); c /= D;
          if (mist) { float s = a2.x * (1. + t * 3.2), r = a2.z * 6.28; vec3 X = normalize(cross(c, vec3(0., 1., 0.))), Y = cross(X, c); vec2 o = mat2(cos(r), sin(r), -sin(r), cos(r)) * position.xy * s; p += X * o.x + Y * o.y; p.y = max(p.y, a0.y - .1); v.w *= smoothstep(.6, 2.2, D); }
          else { vec3 rv = sheet ? vel : vel - cv; float L = length(rv) + .01; vec3 d = rv / L, X = normalize(cross(d, c)); float s = a2.x * (sheet ? 1. + t * 4. : 1.), w = sheet ? s : max(s, D * .7 / h), l = sheet ? s * 2.3 : s + min(L * .0075, .16); if (!sheet) v.w *= pow(s / w, .8); p += X * position.x * w + d * position.y * l; }
          vec4 m = viewMatrix * vec4(p, 1.); gl_Position = projectionMatrix * m; if (mist && m.z < -1.5) { vec4 n = projectionMatrix * vec4(m.xy, m.z + min(.5, -m.z - 1.), 1.); gl_Position.z = n.z / n.w * gl_Position.w; } }`,
      fragmentShader: `varying vec2 q; varying vec4 v; uniform vec3 uAmb;
        float h2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); } float ns(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(h2(i), h2(i + vec2(1., 0.)), f.x), mix(h2(i + vec2(0., 1.)), h2(i + vec2(1., 1.)), f.x), f.y); }
        void main() { float a, l = 1.; float r = dot(q, q); if (r > 1.) discard;
          if (v.y < .5) { a = exp(-q.x * q.x * 3.) * (1. - q.y * q.y); l = .75 + .7 * exp(-dot(q - vec2(-.2, .3), q - vec2(-.2, .3)) * 5.); }
          else if (v.y < 1.5) { vec2 s = q * 1.7 + v.z * 41.; float n = ns(s) * .55 + ns(s * 2.3) * .3 + ns(s * 5.1) * .15; a = (1. - r) * smoothstep(.22 + v.x * .30, .75 + v.x * .2, n * (1.35 - .5 * r)) * smoothstep(0., .08, v.x) * (1. - v.x); a *= 1.6; }
          else { vec2 s = vec2(q.x * 7.5 + sin(q.y * 3. + v.z * 40.) * .5, q.y * 1.7 - v.x * .8) + v.z * 57.; float n = ns(s) * .45 + ns(s * vec2(2.3, 2.9)) * .33 + ns(s * vec2(4.6, 7.)) * .22, th = .30 + v.x * .34; a = smoothstep(th, th + .30, n) * smoothstep(1., .25, r) * (1. - v.x) * 1.15; l = .85 + .35 * n; }      // hilos de agua que se van abriendo
          a *= v.w; if (a < .008) discard; gl_FragColor = vec4((uAmb * 1.75 + .012) * l, min(a, .85)); }` })); this.o.frustumCulled = false; this.o.renderOrder = 6; this.o.visible = false; scene.add(this.o); this.dirty = false; this.last = -99; this.rk = 0;
  }
  add(x, y, z, vx, vy, vz, life, size, type, alpha) { const o = this.i * 4; this.i = (this.i + 1) % this.n; this.a0.set([x, y, z, G.uTime.value - Math.random() * .016], o); this.a1.set([vx, vy, vz, life], o); this.a2.set([size, type, Math.random(), alpha], o); this.dirty = true; }
  ring(x, z, k) { G.uRing.value[this.rk = (this.rk + 1) % 6].set(x, z, G.uTime.value, k); }       // ola que se abre en el charco
  update(cv, h) { const T = G.uTime.value; if (this.dirty) { for (const b of this.b) b.needsUpdate = true; this.dirty = false; this.last = T; } this.o.visible = T - this.last < 3; this.u.cv.value.copy(cv); this.u.h.value = h; }
}

// Ondas de las gotas sobre el agua, charcos y brillo del asfalto (para el material de la carretera)
export const WET = `
  uniform vec4 uRing[6]; vec2 waves(vec2 p, float t) { vec2 o = vec2(0.); for (int i = 0; i < 6; i++) { float a = t - uRing[i].z; if (a > 2.2) continue; vec2 d = p - uRing[i].xy; float r = length(d) + 1e-3, k = r - .3 - a * 1.5; o += d / r * sin(k * 17.) * exp(-k * k * 9.) * uRing[i].w * (1. - a / 2.2); } return o; }
  float pudF(vec2 p) { return sin(p.x * .19 + 1.3 * sin(p.y * .13)) + sin(p.y * .21 + 1.1 * sin(p.x * .15)) + .5 * sin(p.x * .53 - p.y * .47); }`;
