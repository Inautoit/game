import * as THREE from 'three';
import { Pass, FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { G, sstep } from './util.js';

// Dónde se acumula el agua: misma fórmula en el sombreador del asfalto y en la física (0 seco .. 1 charco)
const field = (x, z) => Math.sin(x * .19 + 1.3 * Math.sin(z * .13)) + Math.sin(z * .21 + 1.1 * Math.sin(x * .15)) + .5 * Math.sin(x * .53 - z * .47);
export const puddle = (x, z) => sstep(1.12, 1.5, field(x, z));

// Reflejos en el agua: por cada píxel de asfalto mojado (lo marca en el alfa) sigue el rayo reflejado por la imagen
export class Reflections extends Pass {
  constructor(steps, fine) {      // fine (Ultra): sin tramado, con más pasos
    super(); this.enabled = false; this.m = new THREE.ShaderMaterial({ depthTest: false, depthWrite: false, uniforms: { t: { value: null }, d: { value: null }, P: { value: new THREE.Matrix4() }, I: { value: new THREE.Matrix4() }, px: { value: new THREE.Vector2() } }, vertexShader: 'varying vec2 u; void main() { u = uv; gl_Position = vec4(position.xy, 0., 1.); }',
      fragmentShader: `varying vec2 u; uniform sampler2D t; uniform highp sampler2D d; uniform highp mat4 P, I; uniform vec2 px;
        highp vec3 at(vec2 q) { highp vec4 v = I * vec4(vec3(q, texture2D(d, q).r) * 2. - 1., 1.); return v.xyz / v.w; }
        vec3 near(vec3 a, vec3 b, vec3 c) { vec3 e = b - a, f = a - c; return abs(e.z) < abs(f.z) ? e : f; }
        void main() { vec4 c = texture2D(t, u); float m = 1. - c.a; if (m < .012) { gl_FragColor = vec4(c.rgb, 1.); return; }
          highp vec3 p = at(u); vec3 n = normalize(cross(near(p, at(u + vec2(px.x, 0.)), at(u - vec2(px.x, 0.))), near(p, at(u + vec2(0., px.y)), at(u - vec2(0., px.y))))), r = reflect(normalize(p), n);
          float j = ${fine ? '.5' : 'fract(52.98 * fract(dot(gl_FragCoord.xy, vec2(.06711, .00584))))'}, s = .18 * (1. + .3 * j), last = 0.; vec2 q = u; float ok = 0.;
          for (int i = 0; i < ${steps}; i++) { highp vec3 w = p + r * s; highp vec4 k = P * vec4(w, 1.); if (k.w < .05) break; q = k.xy / k.w * .5 + .5; if (q.x < 0. || q.y < 0. || q.x > 1. || q.y > 1.) break;
            float g = at(q).z - w.z; if (g > .02 + s * .004 && g < .5 + s * .22 && texture2D(t, q).a > .985) { float a = last, b = s; for (int o = 0; o < 5; o++) { float h = (a + b) * .5; vec3 y = p + r * h; vec4 e = P * vec4(y, 1.); vec2 f = e.xy / e.w * .5 + .5; if (at(f).z > y.z) { b = h; q = f; } else a = h; } s = b; ok = 1.; break; }
            last = s; s *= ${Math.pow(70 / .18, 1 / steps).toFixed(4)}; }
          if (ok > .5) { vec2 e = min(q, 1. - q); ok = smoothstep(0., .07, e.x) * smoothstep(0., .05, e.y) * (1. - smoothstep(35., 68., s)); float b = min(s * .0016, .016); vec3 h = vec3(0.); float tw = 0.; for (int i = -${fine ? 6 : 3}; i < ${fine ? 7 : 4}; i++) { float f = float(i)${fine ? ' * .5' : ' + (j - .5)'}, w = exp(-f * f * .16); h += min(texture2D(t, q + vec2(b * .12 * f, b * f)).rgb, vec3(12.)) * w; tw += w; } c.rgb = mix(c.rgb, h / tw, m * ok); }
          gl_FragColor = vec4(c.rgb, 1.); }` }); this.q = new FullScreenQuad(this.m);
  }
  setSize(w, h) { this.m.uniforms.px.value.set(1 / w, 1 / h); }
  render(r, w, read) { const u = this.m.uniforms; u.t.value = read.texture; u.d.value = read.depthTexture; u.P.value.copy(this.cam.projectionMatrix); u.I.value.copy(this.cam.projectionMatrixInverse); r.setRenderTarget(this.renderToScreen ? null : w); this.q.render(r); }
}

// Agua en movimiento, copiada de vídeos a cámara lenta: cada paquete es un trozo de lámina que se rompe en M gotas.
// Todo el vuelo se calcula en la tarjeta gráfica: las gotas finas frenan antes, las gordas llegan más lejos y al caer dejan un anillo.
export class Water {
  constructor(scene, n, M) {
    this.n = n; this.i = 0; const g = new THREE.InstancedBufferGeometry(), A = (k) => { const b = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4); b.setUsage(THREE.DynamicDrawUsage); g.setAttribute(k, b); return b; }, p = [], ix = [];
    for (let k = 0; k < M; k++) { p.push(-1, -1, k, 1, -1, k, 1, 1, k, -1, 1, k); const o = k * 4; ix.push(o, o + 1, o + 2, o, o + 2, o + 3); }
    g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setIndex(ix); this.b = ['a0', 'a1', 'a2'].map(A); [this.a0, this.a1, this.a2] = this.b.map((b) => b.array); for (let i = 0; i < n; i++) this.a0[i * 4 + 3] = -99; g.instanceCount = n;
    this.u = { uTime: G.uTime, uAmb: G.uAmb, uAmbG: G.uAmbG, uSunDir: G.uSunDir, uFogSun: G.uFogSun, uNight: G.uNight, uProbe: G.uProbe, uProbeK: G.uProbeK, cv: { value: new THREE.Vector3() }, h: { value: 800 } };
    this.o = new THREE.Mesh(g, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: this.u,
      // a0: origen y hora; a1: velocidad y tamaño; a2: dispersión, parte de gotas activas, semilla, opacidad
      vertexShader: `attribute vec4 a0, a1, a2; uniform float uTime, h; uniform vec3 cv; varying vec2 q; varying vec3 vX, vY, vC; varying vec4 v;
        vec4 h4(vec2 p) { vec4 r = fract(vec4(p.xyxy) * vec4(.1031, .1030, .0973, .1099)); r += dot(r, r.wzxy + 33.33); return fract((r.xxyz + r.yzzw) * r.zywx); }
        void main() { float k = position.z, t = uTime - a0.w; q = position.xy; gl_Position = vec4(0., 0., 9., 1.); vec4 r = h4(vec2(k * 7.13 + 1.7, a2.z * 971.)), z = h4(vec2(k * 3.71 + 9.1, a2.z * 613.)); if (t < 0. || t > 1.6 || r.w > a2.y) return;
          float s = a1.w * (.45 + .5 * z.x + 2.6 * pow(z.y, 7.)), c = k / ${M.toFixed(1)} - .5;                                      // muchas finas y alguna gorda
          vec3 w = r.xyz * 2. - 1., v0 = a1.xyz * (1. + c * .16 + (z.z - .5) * .10) + (w * abs(w) * 1.5 + w * .25) * a2.x; float kd = clamp(.0032 / s, .25, 2.6), e = exp(-kd * t);
          vec3 p = a0.xyz + w * .02; p.xz += v0.xz * (1. - e) / kd; p.y += v0.y * t - 4.9 * t * t; vec3 vel = vec3(v0.x * e, v0.y - 9.8 * t, v0.z * e);
          float land = (v0.y + sqrt(max(0., v0.y * v0.y + 19.6 * (.03 + w.y * .02)))) / 9.8, after = t - land; vec3 cam = p - cameraPosition; float D = length(cam); cam /= D; vC = cam; float px = D / h;
          if (after > 0.) { if (after > .16 || z.w > .4) return; e = exp(-kd * land); p.xz = a0.xz + w.xz * .02 + v0.xz * (1. - e) / kd; float R = s * 1.5 + after * .22; p.y = a0.y - .012; p.xz += q * R; v = vec4(1., a2.w * (1. - after / .16) * .28, px / R, 0.); vX = vec3(1., 0., 0.); vY = vec3(0., 0., 1.); }
          else { vec3 rv = vel - cv; float L = length(rv) + .01; vec3 d = rv / L, X = normalize(cross(d, cam)), Y = normalize(cross(cam, X)); float web = exp(-t * 13.), ws = s * (.75 + .5 * z.w), wd = max(ws, px * .62), l = max(s * (1. + web * 5. * z.x), px * .62) + min(L * .0022, .022);
            p += X * q.x * wd + Y * q.y * l; v = vec4(0., a2.w * pow(ws / wd, 1.25) * smoothstep(0., .015, t), z.w, z.z); vX = X; vY = Y; }
          gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.); }`,
      fragmentShader: `precision highp samplerCube; varying vec2 q; varying vec3 vX, vY, vC; varying vec4 v; uniform vec3 uAmb, uAmbG, uSunDir, uFogSun; uniform float uNight, uProbeK; uniform samplerCube uProbe;
        vec3 env(vec3 d, float l) { return uProbeK > .5 ? textureLod(uProbe, d, l).rgb : mix(uAmbG, uAmb * 1.6, smoothstep(-.3, .4, d.y)); }
        void main() { float r = length(q); if (r > 1.) discard; vec3 V = normalize(vC);
          if (v.x > .5) { float w = max(.16, v.z), a = exp(-pow((r - .78) / w, 2.)) * v.y; if (a < .01) discard; gl_FragColor = vec4(env(vec3(V.x, abs(V.y) + .1, V.z), 2.) * .9, a); return; }
          float an = atan(q.y, q.x), R = .80 + .13 * sin(an * 2. + v.z * 40.) + .07 * sin(an * 3. + v.w * 50.); r /= R; if (r > 1.) discard; vec2 m = q / R;      // contorno irregular
          vec3 n = normalize(vX * m.x + vY * m.y - V * sqrt(max(0., 1. - r * r)));
          vec3 thr = normalize(V - n * (dot(V, n) * -.0 + .95) * r), rf = reflect(V, n); float F = .03 + .97 * pow(1. - max(0., dot(-V, n)), 4.);      // la gota es una lente: enseña el paisaje del revés y refleja el cielo en el borde
          vec3 c = mix(env(thr, 2.) * .92, env(rf, 1.), clamp(F, 0., 1.)); float sun = (1. - uNight) * smoothstep(-.02, .08, uSunDir.y);
          float back = pow(max(0., dot(V, uSunDir)), 6.), gl = pow(max(0., dot(rf, uSunDir)), 40.); c += mix(uFogSun, vec3(1.), .55) * sun * (back * (.22 + 1.1 * v.w * v.w) + gl * 4. * v.w + .10);      // a contraluz las gotas se encienden
          float a = v.y * smoothstep(1., .72, r) * (.62 + .38 * r); if (a < .01) discard; c *= 1. - .6 * uNight; gl_FragColor = vec4(min(c, vec3(9.)), min(a, .95)); }` })); this.o.frustumCulled = false; this.o.renderOrder = 6; this.o.visible = false; scene.add(this.o); this.dirty = false; this.last = -99; this.rk = 0;
  }
  // back: segundos que hace que salió (reparte los paquetes a lo largo del fotograma)
  add(x, y, z, vx, vy, vz, size, spread, part, alpha, back = 0) { const o = this.i * 4; this.i = (this.i + 1) % this.n; this.a0.set([x, y, z, G.uTime.value - back], o); this.a1.set([vx, vy, vz, size], o); this.a2.set([spread, part, Math.random(), alpha], o); this.dirty = true; }
  ring(x, z, k) { G.uRing.value[this.rk = (this.rk + 1) % 6].set(x, z, G.uTime.value, k); }       // ola que se abre en el charco
  update(cv, h) { const T = G.uTime.value; if (this.dirty) { for (const b of this.b) b.needsUpdate = true; this.dirty = false; this.last = T; } this.o.visible = T - this.last < 2; this.u.cv.value.copy(cv); this.u.h.value = h; }
}
// Ondas de las gotas sobre el agua, charcos y brillo del asfalto (para el material de la carretera)
export const WET = `
  uniform vec4 uRing[6]; vec2 waves(vec2 p, float t) { vec2 o = vec2(0.); for (int i = 0; i < 6; i++) { float a = t - uRing[i].z; if (a > 2.2) continue; vec2 d = p - uRing[i].xy; float r = length(d) + 1e-3, k = r - .3 - a * 1.5; o += d / r * sin(k * 17.) * exp(-k * k * 9.) * uRing[i].w * (1. - a / 2.2); } return o; }
  float pudF(vec2 p) { return sin(p.x * .19 + 1.3 * sin(p.y * .13)) + sin(p.y * .21 + 1.1 * sin(p.x * .15)) + .5 * sin(p.x * .53 - p.y * .47); }`;
