import { Color } from 'three';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';

// Acabado final: ACES, contraste suave, viñeta y, con split, sombras frías y luces cálidas.
export const makeGrade = (split = 0) => new ShaderPass({ uniforms: { tDiffuse: { value: null }, ex: { value: 1 }, blur: { value: 0 }, asp: { value: 1 }, split: { value: split }, tShaft: { value: null }, shaft: { value: new Color(0, 0, 0) } }, vertexShader: 'varying vec2 u; void main() { u = uv; gl_Position = vec4(position.xy, 0., 1.); }',
  fragmentShader: `varying vec2 u; uniform sampler2D tDiffuse, tShaft; uniform vec3 shaft; uniform float ex, blur, asp, split;
      vec3 aces(vec3 v) { v = mat3(.59719, .07600, .02840, .35458, .90834, .13383, .04823, .01566, .83777) * v; vec3 a = v * (v + .0245786) - .000090537, b = v * (.983729 * v + .4329510) + .238081; return clamp(mat3(1.60475, -.10208, -.00327, -.53108, 1.10813, -.07276, -.07367, -.00605, 1.07602) * (a / b), 0., 1.); }
      void main() { vec2 d = u - vec2(.5, .52); float r = dot(d, d); vec3 c = texture2D(tDiffuse, u).rgb;
        if (blur > .001) { float k = blur * smoothstep(.06, .4, r); for (int i = 1; i < 6; i++) c += min(texture2D(tDiffuse, u - d * k * float(i) / 5.).rgb, vec3(20.)); c /= 6.; }
        if (shaft.r + shaft.b > .001) { vec2 q = 1. / vec2(textureSize(tShaft, 0)); vec3 r3 = vec3(0.); for (int i = -1; i < 3; i++) for (int j = -1; j < 3; j++) r3 += texture2D(tShaft, u + (vec2(i, j) - .5) * q).rgb; c += r3 / 16. * shaft; }                    // rayos de sol
        c = aces(c * ex * 1.55); float l = dot(c, vec3(.2126, .7152, .0722)); c = mix(vec3(l), c, 1.08); c = mix(c, c * mix(vec3(.66, .92, 1.42), vec3(1.06, 1., .90), smoothstep(.01, .42, l)), split); c = mix(c, c * c * (3. - 2. * c), .16); c = pow(c, vec3(1. / 2.2)); c *= 1. - .34 * smoothstep(.12, .62, r * (.6 + .4 * asp / 1.78));
        gl_FragColor = vec4(c + (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5) - .5) / 255., 1.); }` });
