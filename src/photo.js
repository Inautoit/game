import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { clamp } from './util.js';

// Foto del mirador. Se dibuja una sola vez todo el horizonte en láminas verticales, promediando muchas pasadas con la cámara
// y el sol movidos una pizca (bordes limpios y sombras suaves). Después solo se gira la vista sobre la foto ya hecha.
const TILES = 7, STEP = Math.PI / 6, T = Math.tan(STEP / 2), DOWN = Math.tan(29 * Math.PI / 180), UP = Math.tan(31 * Math.PI / 180), Y = new THREE.Vector3(0, 1, 0);
const VS = 'varying vec2 u; void main() { u = uv; gl_Position = vec4(position.xy, 0., 1.); }', halton = (i, b) => { let f = 1, r = 0; while (i > 0) { f /= b; r += f * (i % b); i = i / b | 0; } return r; };
const DEC = 'vec3 dec(vec3 v) { v = min(v * v, .985); return v / (1. - v); }';

export class Photo {
  constructor(renderer, scene, grade, shafts) {
    this.r = renderer; this.scene = scene; this.grade = grade; this.shafts = shafts; this.tiles = []; this.pano = new THREE.Scene(); this.cam = new THREE.PerspectiveCamera(42, 1, .01, 10); this.cam.rotation.order = 'YXZ'; this.yaw = this.pitch = this.ty = this.tp = 0;
    this.sum = new FullScreenQuad(new THREE.ShaderMaterial({ depthTest: false, depthWrite: false, transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, uniforms: { t: { value: null }, k: { value: 1 } }, vertexShader: VS, fragmentShader: 'varying vec2 u; uniform sampler2D t; uniform float k; void main() { vec3 c = texture2D(t, vec2(.5 + (u.x - .5) * k, u.y)).rgb; for (int i = 0; i < 3; i++) if (isnan(c[i]) || isinf(c[i])) c[i] = 0.; c = max(c, 0.); gl_FragColor = vec4(c / (1. + c), 1.); }' }));
    this.enc = new FullScreenQuad(new THREE.ShaderMaterial({ depthTest: false, depthWrite: false, uniforms: { t: { value: null }, n: { value: 1 } }, vertexShader: VS, fragmentShader: 'varying vec2 u; uniform sampler2D t; uniform float n; void main() { gl_FragColor = vec4(sqrt(texture2D(t, u).rgb / n) + (fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715)))) - .5) / 255., 1.); }' }));
  }
  // f: píxeles por unidad de tangente (nitidez); wet: pase de reflejos del asfalto mojado
  async take({ eye, yaw, f, samples, sun, mirror, onProgress, alive }) {
    const r = this.r, W = Math.round(2 * T * f), H = Math.round((UP + DOWN) * f), k = mirror ? 1.35 : 1.02, w = Math.round(W * k), HF = { type: THREE.HalfFloatType }; this.clear(); this.mid = yaw;
    const rt = new THREE.WebGLRenderTarget(w, H, { ...HF, depthTexture: mirror ? new THREE.DepthTexture(w, H, THREE.UnsignedIntType) : null }), rt2 = mirror ? new THREE.WebGLRenderTarget(w, H, { ...HF, depthBuffer: false }) : null, acc = new THREE.WebGLRenderTarget(W, H, { ...HF, depthBuffer: false }), c = new THREE.PerspectiveCamera(), sp = sun.position.clone(), old = mirror?.cam, ac = r.autoClear;
    const right = new THREE.Vector3().crossVectors(sun.position.clone().sub(sun.target.position).normalize(), Y).normalize(), up = new THREE.Vector3().crossVectors(right, sp.clone().sub(sun.target.position).normalize());
    c.position.copy(eye); c.far = 14000; const n = .15, N = TILES * samples; let done = 0, ok = true; if (mirror) { mirror.cam = c; mirror.setSize(w, H); }
    try {
      for (let i = 0; i < TILES && ok; i++) {
        const a = yaw + (i - (TILES - 1) / 2) * STEP; c.up.copy(Y); c.lookAt(eye.x + Math.sin(a), eye.y, eye.z + Math.cos(a)); c.updateMatrixWorld(true); r.setRenderTarget(acc); r.clear();
        for (let s = 0; s < samples && ok; s++) {
          const jx = (halton(s + 1, 2) - .5) / f * 1.3 * n, jy = (halton(s + 1, 3) - .5) / f * 1.3 * n, q = T * k * n, R = Math.sqrt((s + .5) / samples) * 1.7, A = s * 2.39996; c.projectionMatrix.makePerspective(-q + jx, q + jx, UP * n + jy, -DOWN * n + jy, n, c.far); c.projectionMatrixInverse.copy(c.projectionMatrix).invert();
          sun.position.copy(sp).addScaledVector(right, Math.cos(A) * R).addScaledVector(up, Math.sin(A) * R);                        // el sol no es un punto: penumbra
          r.setRenderTarget(rt); r.clear(); r.render(this.scene, c); if (mirror) mirror.render(r, rt2, rt); this.sum.material.uniforms.t.value = (mirror ? rt2 : rt).texture; this.sum.material.uniforms.k.value = 1 / k; r.autoClear = false; r.setRenderTarget(acc); this.sum.render(r); r.autoClear = ac;
          onProgress(++done / N); if (s % 2) { r.setRenderTarget(null); await new Promise((z) => { const t = setTimeout(z, 80); requestAnimationFrame(() => { clearTimeout(t); setTimeout(z, 0); }); }); ok = alive(); }
        }
        if (!ok) break; const out = new THREE.WebGLRenderTarget(W, H, { depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false }); this.enc.material.uniforms.t.value = acc.texture; this.enc.material.uniforms.n.value = samples; r.setRenderTarget(out); this.enc.render(r); this._tile(out, a);
      }
    } finally { r.setRenderTarget(null); sun.position.copy(sp); if (mirror) mirror.cam = old; rt.depthTexture?.dispose(); rt.dispose(); rt2?.dispose(); acc.dispose(); }
    return ok;
  }
  _tile(rt, a) {
    const dx = Math.sin(a), dz = Math.cos(a), P = [], g = new THREE.BufferGeometry(); for (const [x, y] of [[-T, -DOWN], [T, -DOWN], [T, UP], [-T, UP]]) P.push(dx - dz * x, y, dz + dx * x); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2)); g.setIndex([0, 1, 2, 0, 2, 3]);
    const G = this.grade.uniforms, U = { tT: { value: rt.texture }, tB: { value: null }, res: { value: new THREE.Vector2() }, tDiffuse: { value: null }, ex: G.ex, split: G.split, asp: G.asp, tShaft: G.tShaft, shaft: G.shaft, blur: { value: 0 } }, vs = 'varying vec2 q; void main() { q = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }', S = { depthTest: false, depthWrite: false, side: THREE.DoubleSide, vertexShader: vs };
    const fs = this.grade.material.fragmentShader.replace('varying vec2 u;', `varying vec2 q; uniform sampler2D tT, tB; uniform vec2 res; ${DEC}`).replace('void main() {', 'void main() { vec2 u = gl_FragCoord.xy / res;').replace('texture2D(tDiffuse, u).rgb;', 'dec(texture2D(tT, q).rgb) + texture2D(tB, u).rgb;');
    const m = new THREE.Mesh(g, null); m.frustumCulled = false; m.userData = { rt, hdr: new THREE.ShaderMaterial({ ...S, uniforms: { tT: U.tT }, fragmentShader: `varying vec2 q; uniform sampler2D tT; ${DEC} void main() { gl_FragColor = vec4(dec(texture2D(tT, q).rgb), 1.); }` }), fin: new THREE.ShaderMaterial({ ...S, uniforms: U, fragmentShader: fs }) }; m.material = m.userData.fin; this.pano.add(m); this.tiles.push(m);
  }
  // Ajusta la vista a la pantalla (w, h en píxeles reales)
  fit(w, h, strength, threshold) {
    this.w = w; this.h = h; const c = this.cam, port = w < h; c.aspect = w / h; c.fov = port ? 53 : 42; c.updateProjectionMatrix(); const q = Math.min(1, 900 / h), lw = Math.round(w * q), lh = Math.round(h * q); this.low?.dispose(); this.bloom?.dispose();
    this.low = new THREE.WebGLRenderTarget(lw, lh, { type: THREE.HalfFloatType, depthBuffer: false }); this.bloom = new UnrealBloomPass(new THREE.Vector2(lw, lh), strength, .55, threshold); this.shafts.setSize(lw, lh); this.grade.uniforms.asp.value = w / h; this.fv = c.fov * Math.PI / 360; this.fh = Math.atan(Math.tan(this.fv) * c.aspect); for (const m of this.tiles) m.userData.fin.uniforms.res.value.set(w, h);
  }
  look(yaw, pitch) { this.yaw = this.ty = yaw; this.pitch = this.tp = pitch; }
  // Arrastrar: la foto se mueve con el dedo
  drag(dx, dy, hpx) { const k = 2 * Math.tan(this.fv) / hpx; this.ty += dx * k; this.tp += dy * k; }
  draw(dt, aim) {
    const L = Math.max(0, TILES * STEP / 2 - this.fh / Math.cos(this.fv) - .02), m = this.mid; this.ty = clamp(this.ty, m - L, m + L); this.tp = clamp(this.tp, -Math.max(0, Math.atan(DOWN) - this.fv - .05), Math.max(0, Math.atan(UP) - this.fv - .05)); const e = 1 - Math.exp(-dt * 11); this.yaw += (this.ty - this.yaw) * e; this.pitch += (this.tp - this.pitch) * e;
    const r = this.r, c = this.cam; c.rotation.set(this.pitch, this.yaw + Math.PI, 0); c.updateMatrixWorld(); aim(c); const B = this.bloom.renderTargetsHorizontal[0].texture;
    for (const t of this.tiles) t.material = t.userData.hdr; r.setRenderTarget(this.low); r.clear(); r.render(this.pano, c); if (this.shafts.enabled) this.shafts.render(r, null, this.low); this.bloom.render(r, null, this.low, dt, false);
    for (const t of this.tiles) { t.material = t.userData.fin; t.material.uniforms.tB.value = B; } r.setRenderTarget(null); r.render(this.pano, c);
  }
  clear() { for (const m of this.tiles) { this.pano.remove(m); m.userData.rt.dispose(); m.userData.hdr.dispose(); m.userData.fin.dispose(); m.geometry.dispose(); } this.tiles = []; this.low?.dispose(); this.bloom?.dispose(); this.low = this.bloom = null; }
}
