import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { makeGrade } from './grade.js';
import { Probe, Shafts, Lights, Air, buildDetails } from './fx.js';
import { G, clamp, lerp, sstep } from './util.js';
import { loadAssets } from './assets.js';
import { Rain, Reflections, puddle } from './rain.js';
import { buildTunnels, inside, GAP, HUES } from './tunnels.js';
import { Roads, HW, TW, LANE, buildRoadMeshes, buildRoadside } from './roads.js';
import { Terrain } from './terrain.js';
import { Vegetation } from './vegetation.js';
import { Sky, TIMES } from './sky.js';
import { buildVillage } from './village.js';
import { VehicleModel } from './carbody.js';
import { GltfCar } from './gltfcar.js';
import { Vehicle } from './vehicle.js';
import { Traffic } from './traffic.js';
import { CARS } from './cars.js';
import { Exhaust } from './exhaust.js';
import { Cockpit } from './cockpit.js';
import { Audio } from './audio.js';
import { Input } from './input.js';
import { Hud } from './hud.js';

const $ = (i) => document.getElementById(i), store = { get: (k, d) => { try { return JSON.parse(localStorage.getItem('od.' + k)) ?? d; } catch { return d; } }, set: (k, v) => { try { localStorage.setItem('od.' + k, JSON.stringify(v)); } catch { /* sin almacenamiento */ } } };
const qs = new URLSearchParams(location.search), touch = matchMedia('(pointer: coarse)').matches;
const QUALITY = {
  low: { px: 1, shadow: 1024, shadowRange: 45, bloom: .5, probe: 64, probeEvery: 3, shafts: 14, air: 350, blur: false, msaa: 0, trees: 55, nearMax: 220, treeStep: 11, farTrees: 1500, grass: 0, traffic: 14, mesh: 1.6, detail: 1.15, tex: true },
  medium: { rain: 4200, ssr: 24, px: 1.25, shadow: 2048, shadowRange: 60, bloom: 1, probe: 128, probeEvery: 2, shafts: 24, air: 900, blur: true, msaa: 2, trees: 85, nearMax: 420, treeStep: 9.5, farTrees: 2300, grass: 5000, grassStep: 1.15, traffic: 22, mesh: 1.2, detail: 1.5, tex: false },
  high: { rain: 8000, ssr: 36, px: 1.75, shadow: 4096, shadowRange: 85, bloom: 1, probe: 256, probeEvery: 1, shafts: 36, air: 1500, blur: true, msaa: 4, trees: 120, nearMax: 800, treeStep: 8.5, farTrees: 3400, grass: 9000, grassStep: .85, traffic: 28, mesh: 1, detail: 1.9, tex: false },
};
const qName = qs.get('q') || store.get('quality', touch || /\bTV\b|SmartTV|SMART-TV|Tizen|Web0S|webOS|BRAVIA|AFT[A-Z]|CrKey|HbbTV/i.test(navigator.userAgent) ? 'low' : 'medium'), Q = QUALITY[qName] || QUALITY.medium;

async function boot() {
  const bar = $('bar'), msg = $('loadmsg'), step = async (t, p) => { msg.textContent = t; bar.style.transform = `scaleX(${p})`; await new Promise((r) => { const c = setTimeout(r, 60); requestAnimationFrame(() => { clearTimeout(c); setTimeout(r, 0); }); }); };
  const canvas = $('game'); let renderer;
  try { renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', stencil: false }); } catch { msg.textContent = 'Este navegador no puede mostrar gráficos 3D (WebGL 2). Prueba con otro o activa la aceleración por hardware.'; return; }
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap; renderer.toneMapping = THREE.NoToneMapping;
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(58, 1, .12, 14000);
  const A = await loadAssets((p) => { bar.style.transform = `scaleX(${p * .45})`; msg.textContent = 'Descargando el paisaje'; }, Q.tex);
  await step('Levantando las montañas', .5); const roads = new Roads(A.roads), terrain = new Terrain(A, roads); scene.add(terrain.group);
  const ground = (x, z, y) => terrain.ground(x, z, y); ground.kind = () => terrain.kind;
  await step('Asfaltando las carreteras', .62); const roadGroup = buildRoadMeshes(scene, roads, terrain, A); const signs = buildRoadside(scene, roads, terrain); buildTunnels(scene, roads, A);
  await step('Construyendo el pueblo', .7); const village = buildVillage(scene, roads, terrain);
  await step('Plantando el bosque', .74); Vegetation.prototype.block = (x, z) => village.houses.some((h) => Math.abs(h.x - x) < h.R + 3 && Math.abs(h.z - z) < h.R + 3); const veg = new Vegetation(scene, terrain, roads, A, renderer, Q);
  await step('Sacando el coche del garaje', .82); const car = new Vehicle(ground), models = {}, exhaust = new Exhaust(); let model = null;
  await step('Poniendo coches en la carretera', .88); const traffic = new Traffic(scene, roads, terrain, Q.traffic, village.glow, Q.mesh);
  const details = buildDetails(scene, roads, terrain, village, Q.air / 900), lights = new Lights(scene, village.lamps, traffic), air = new Air(scene, Q.air), probe = new Probe(renderer, scene, Q.probe, Q.probeEvery, Q.probeEvery > 2 ? 1500 : 9000);
  const cockpit = new Cockpit(); scene.add(cockpit.group); const head = new THREE.SpotLight(0xf3f1ff, 0, 130, .55, 1, 1.35); scene.add(head, head.target);
  const blob = new THREE.Mesh(new THREE.PlaneGeometry(2.7, 5.6).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: village.glow, color: 0x000000, transparent: true, opacity: .55, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 })); scene.add(blob);
  const sky = new Sky(scene, renderer, Q), audio = new Audio(), input = new Input(canvas);

  // ---------- miradores ----------
  const views = [], found = new Set(store.get('views', [])), addV = (name, x, z, y) => views.push({ name, x, z, y, found: found.has(name) });
  for (const [i, n] of [[3, 'Alto del Puerto'], [4, 'La Cima'], [5, 'Collado Sur'], [6, 'Refugio del Norte']]) { const q = roads.nodes[i]; addV(n, q.x, q.z, q.y); }
  for (const [id, n] of [[0, 'Orilla del Lago'], [2, 'Balcón del Pueblo'], [6, 'Peña del Este'], [7, 'Barranco'], [8, 'Balcón de la Sierra'], [5, 'Claro del Bosque']]) { const e = roads.edges[id]; let b = -1e9, k = 0; for (let i = 60; i < e.n - 60; i += 4) for (const g of [1, -1]) { const h = e.y[i] - terrain.h(e.x[i] + e.tz[i] * g * 70, e.z[i] - e.tx[i] * g * 70), v = id ? h : -Math.hypot(e.x[i] - 250, e.z[i] - 860); if (v > b) { b = v; k = i; } } addV(n, e.x[k], e.z[k], e.y[k]); }
  const beam = new THREE.InstancedMesh(new THREE.CylinderGeometry(HW + .6, HW + .6, 26, 40, 1, true).translate(0, 13, 0), new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, uniforms: G, vertexShader: 'varying vec2 u; void main() { u = uv; gl_Position = projectionMatrix * viewMatrix * instanceMatrix * vec4(position, 1.); }', fragmentShader: 'varying vec2 u; uniform float uTime; void main() { float a = pow(1. - u.y, 3.) * .28 + smoothstep(.02, .0, abs(u.y - fract(uTime * .25) * .5)) * .25 * (1. - u.y * 2.); gl_FragColor = vec4(vec3(.55, .8, 1.) * max(a, 0.), 1.); }' }), views.length); beam.frustumCulled = false; scene.add(beam);
  const setBeams = () => { const m = new THREE.Matrix4(); views.forEach((v, i) => beam.setMatrixAt(i, v.found ? m.makeScale(0, 0, 0) : m.makeTranslation(v.x, v.y - .5, v.z))); beam.instanceMatrix.needsUpdate = true; $('vcount').textContent = `Miradores ${views.filter((v) => v.found).length} de ${views.length}`; }; setBeams();
  const hud = new Hud(terrain, roads, village, views);

  // ---------- posprocesado ----------
  const comp = new EffectComposer(renderer, new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: Q.msaa, depthTexture: Q.ssr ? new THREE.DepthTexture(4, 4, THREE.UnsignedIntType) : null })); comp.addPass(new RenderPass(scene, camera)); const mirror = Q.ssr ? new Reflections(Q.ssr) : null, rain = Q.rain ? new Rain(scene, Q.rain) : null; if (mirror) { mirror.cam = camera; comp.addPass(mirror); } const grade = makeGrade(.55), shafts = new Shafts(grade, Q.shafts); comp.addPass(shafts);
  const bloom = new UnrealBloomPass(new THREE.Vector2(4, 4), .22, .55, 1.1), bs = bloom.setSize; bloom.setSize = (w, h) => bs.call(bloom, Math.max(64, w * Q.bloom | 0), Math.max(64, h * Q.bloom | 0)); comp.addPass(bloom); comp.addPass(grade);
  let scale = 1; const resize = () => { const w = innerWidth, h = innerHeight, p = Math.min(devicePixelRatio || 1, Q.px) * scale; renderer.setPixelRatio(p); renderer.setSize(w, h, false); comp.setPixelRatio(p); comp.setSize(w, h); camera.aspect = w / h; camera.updateProjectionMatrix(); grade.uniforms.asp.value = w / h; hud.fit(); }; addEventListener('resize', resize);

  // ---------- estado ----------
  const S = { mode: 'menu', cam: store.get('cam', 0), carId: CARS[qs.get('car')] ? qs.get('car') : CARS[store.get('coche')] ? store.get('coche') : Object.keys(CARS)[0], color: '', time: qs.get('t') || store.get('time', 'day'), lights: false, kmh: 0, road: '', p: car.pos, h: 0, car, traffic: traffic.list, dist: 0, wet: 0, top: 0 }; let T = 0, sunK = 1, fresh = true; const sunC = new THREE.Color();
  const setTime = async (t) => { S.time = TIMES[t] ? t : 'day'; await sky.set(S.time); store.set('time', S.time); renderer.toneMappingExposure = 1; grade.uniforms.ex.value = sky.exposure; village.setNight(sky.night); bloom.strength = [.2, .3, .36][sky.night > .9 ? 2 : sky.night > .2 ? 1 : 0]; bloom.threshold = sky.night > .9 ? 1.0 : 1.1; sunC.set(sky.T.fogSun); sunK = sky.night > .9 ? .12 : sky.night > .2 ? .42 : .3; fresh = true; S.lights = sky.night > .2; document.querySelectorAll('[data-time]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.time === S.time)); };
  const setColor = (c) => { S.color = c; model.setColor(0, c); store.set('color.' + S.carId, c); document.querySelectorAll('[data-color]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.color === c)); };
  let want = '';
  const setCar = async (id) => {
    const C = CARS[id]; want = id; if (!models[id]) { try { models[id] = C.glb ? await GltfCar.load(C.glb, scene) : new VehicleModel(C.model, 1, scene); } catch (e) { console.warn('No se pudo cargar el coche', e); if (want !== id) return; if (model) { hud.toast(C.name, 'No se ha podido descargar'); return; } C.glb = ''; C.model = 'sedan'; return setCar(id); } models[id].show(false); if (want !== id) return; }
    S.carId = id; store.set('coche', id); if (model) model.show(false); model = models[id]; model.show(true); cockpit.fit(C); car.setSpec(C.phys); audio.use(C.snd, C.pops, C.vol); S.pipes = C.pipes;
    $('colors').innerHTML = C.colors.map(([c, n]) => `<button data-color="${c}" aria-label="${n}" title="${n}" style="--c:${c}"></button>`).join(''); document.querySelectorAll('[data-color]').forEach((b) => { b.onclick = () => setColor(b.dataset.color); }); $('carsub').textContent = C.sub;
    document.querySelectorAll('[data-car]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.car === id)); setColor(store.get('color.' + id, C.color));
  };
  $('cars').innerHTML = Object.entries(CARS).map(([k, c]) => `<button data-car="${k}">${c.name}</button>`).join(''); $('cars').hidden = Object.keys(CARS).length < 2; document.querySelectorAll('[data-car]').forEach((b) => { b.onclick = () => setCar(b.dataset.car); });
  const place = (e, s, dir = 1) => { const o = roads.at(e, s, {}); car.reset(o.x - o.tz * LANE * dir, o.z + o.tx * LANE * dir, Math.atan2(o.tx * dir, o.tz * dir)); camInit = true; };
  const nearestRoad = (x, z) => { let b = 1e12, r = null; for (const e of roads.edges) for (let i = 0; i < e.n; i += 2) { const d = (e.x[i] - x) ** 2 + (e.z[i] - z) ** 2; if (d < b) { b = d; r = [e, e.s[i]]; } } return r; };
  const respawn = (x = car.pos.x, z = car.pos.z) => { const [e, s] = nearestRoad(x, z), o = roads.at(e, s, {}), dir = o.tx * Math.sin(car.heading) + o.tz * Math.cos(car.heading) >= 0 ? 1 : -1; for (const v of traffic.list) if (v.on && Math.hypot(v.x - o.x, v.z - o.z) < 14) { v.on = false; v.m.hide(v.i); } place(e, clamp(s, 16, e.len - 16), dir); S.wet = 0; };
  let camInit = true; if (qs.get('at')) { const [e, f, d] = qs.get('at').split(',').map(Number); place(roads.edges[e], roads.edges[e].len * f, d || 1); } else place(roads.edges[2], 150, 1);
  await step('Encendiendo el sol', .94); await setCar(S.carId); await setTime(S.time);

  // ---------- cámara ----------
  const cp = new THREE.Vector3(), ct = new THREE.Vector3(), v1 = new THREE.Vector3(), v2 = new THREE.Vector3(), up = new THREE.Vector3(), M = new THREE.Matrix4(), UP = new THREE.Vector3(0, 1, 0); let ch = 0, fov = 58, roll = 0; const CAMS = ['Persecución', 'Lejana', 'Capó', 'Conductor'];
  function cam(dt) {
    const sp = car.v.length(), L = input.look; up.set(0, 1, 0).applyQuaternion(car.q); let f = 58; cockpit.group.visible = S.mode === 'drive' && S.cam === 3; model.inside?.(cockpit.group.visible);
    if (S.mode === 'menu') { const a = car.heading + .62 + Math.sin(T * .12) * .35, port = innerWidth < innerHeight, d = port ? 8.4 : 6.3; cp.set(car.pos.x + Math.sin(a) * d, 0, car.pos.z + Math.cos(a) * d); cp.y = Math.max(ground(cp.x, cp.z) + .75, car.pos.y + .35); camera.position.copy(cp); camera.up.copy(UP); camera.lookAt(car.pos.x, car.pos.y + .35, car.pos.z); camera.setViewOffset(innerWidth, innerHeight, port ? 0 : -innerWidth * .17, port ? innerHeight * .22 : 0, innerWidth, innerHeight); f = 40; }
    else if (S.cam < 2) {
      camera.clearViewOffset(); const vh = sp > 4 && car.speed > 0 ? Math.atan2(car.v.x, car.v.z) : car.speed < -2 && S.rev > .8 ? car.heading + Math.PI : car.heading, k = 1 - Math.exp(-dt * (4.2 + sp * .05)); S.rev = car.speed < -1 ? (S.rev || 0) + dt : 0; const tgt = car.heading + Math.atan2(Math.sin(vh - car.heading), Math.cos(vh - car.heading)) * .55; ch += Math.atan2(Math.sin(tgt - ch), Math.cos(tgt - ch)) * k; if (camInit) ch = car.heading;
      const far = S.cam === 1, d = (far ? 8.6 : 5.6) + sp * .014 - clamp(car.g.dot(v1.set(0, 0, 1).applyQuaternion(car.q)), -1, 1) * .0, hgt = far ? 2.7 : 1.62, a = ch + L.x + Math.PI, pit = L.y, slope = -v1.set(0, 0, 1).applyQuaternion(car.q).y * .75; cp.set(car.pos.x + Math.sin(a) * d * Math.cos(pit), car.pos.y + hgt + Math.sin(pit) * d + slope * d * Math.cos(L.x), car.pos.z + Math.cos(a) * d * Math.cos(pit)); const gy = ground(cp.x, cp.z, car.pos.y) + .55; if (cp.y < gy) cp.y = gy; const q = roads.nearest(cp.x, cp.z, 14, hit3); if (q?.tun && car.pos.y < q.y + 7) { const o = Math.max(0, q.dist - TW + .6) * Math.sign(q.lat); cp.x -= q.tz * o; cp.z += q.tx * o; cp.y = Math.min(cp.y, q.y + 4.6 - Math.max(0, Math.abs(q.lat) - 3)); }
      if (camInit) camera.position.copy(cp); else { camera.position.x = cp.x; camera.position.z = cp.z; camera.position.y = lerp(camera.position.y, cp.y, 1 - Math.exp(-dt * 12)); } ct.set(car.pos.x - Math.sin(a) * 2, car.pos.y + (far ? .8 : .72), car.pos.z - Math.cos(a) * 2); camera.up.copy(UP); camera.lookAt(ct); f = 56 + clamp(sp / 65, 0, 1) * 20;
    } else {
      camera.clearViewOffset(); const inn = S.cam === 3; const eye = CARS[S.carId].eye; v1.set(inn ? eye[0] : 0, (inn ? eye[1] : 1.12) - .5, (inn ? eye[2] : 1.18) - car.s.zo).applyQuaternion(car.q).add(car.pos); camera.position.copy(v1); roll = lerp(roll, inn ? clamp(car.g.dot(v2.set(1, 0, 0).applyQuaternion(car.q)), -1, 1) * .02 : 0, 1 - Math.exp(-dt * 6)); const y = L.x + (inn ? car.steer * .45 : 0), p = -.055 - L.y * .8; v2.set(Math.sin(y) * Math.cos(p), Math.sin(p), Math.cos(y) * Math.cos(p)).applyQuaternion(car.q).add(v1); camera.up.copy(up); camera.lookAt(v2); camera.rotateZ(roll); f = (inn ? 66 : 62) + clamp(sp / 65, 0, 1) * 10;
    }
    if (sp > 25 && S.mode === 'drive') { const q = (sp - 25) * .00006; camera.rotateX((Math.random() - .5) * q); camera.rotateY((Math.random() - .5) * q); }
    if (innerWidth < innerHeight) f = Math.min(88, f * 1.28); fov = camInit ? f : lerp(fov, f, 1 - Math.exp(-dt * 4)); if (Math.abs(camera.fov - fov) > .01) { camera.fov = fov; camera.updateProjectionMatrix(); } camInit = false;
  }

  // ---------- choques con el entorno ----------
  const hit = {}, corners = [[.9, 2.2], [-.9, 2.2], [.9, -2.2], [-.9, -2.2], [.93, 0], [-.93, 0]];
  function collisions() {
    const p = car.pos, sh = Math.sin(car.heading), chh = Math.cos(car.heading); let imp = 0;
    for (const [a, b] of corners) { const x = p.x + sh * b + chh * a, z = p.z + chh * b - sh * a, r = roads.nearest(x, z, 8, hit); if (!r || Math.abs(r.lat) < HW + .78 || Math.abs(r.lat) > HW + 2.4 || !r.e.rail[r.lat > 0 ? 0 : 1][r.i] || p.y > r.y + 1.6) continue; const c = roads.nearest(p.x, p.z, 9, hit2); if (c && Math.sign(c.lat) === Math.sign(r.lat) && c.dist > HW + 1.6) continue; const g = -Math.sign(r.lat), nx = r.tz * g, nz = -r.tx * g; imp = Math.max(imp, car.collide(x, z, nx, nz, Math.abs(r.lat) - HW - .78, .12, .22)); if (car.v.length() > 6) sparks(x, r.y + .5, z, nx, nz); }
    const here = roads.nearest(p.x, p.z, 14, hit2), into = here?.tun && here.dist < TW;
    if (!(p.y > (here?.y ?? 1e9) + 7)) for (const [a, b] of corners) {      // paredes de los túneles y muro de las bocas
      const x = p.x + sh * b + chh * a, z = p.z + chh * b - sh * a, r = roads.nearest(x, z, 13, hit); if (!r || !r.tun || r.dist < TW - .12) continue; const g = -Math.sign(r.lat); if (into) { imp = Math.max(imp, car.collide(x, z, r.tz * g, -r.tx * g, r.dist - TW + .12, .12, .22)); if (car.v.length() > 6) sparks(x, r.y + .6, z, r.tz * g, -r.tx * g); }
      else { const d = r.s - r.tun.a < r.tun.b - r.s ? -1 : 1, q = d < 0 ? r.s - r.tun.a : r.tun.b - r.s; if (q < 3) imp = Math.max(imp, car.collide(x, z, r.tx * d, r.tz * d, q, .15, .3)); }
    }
    for (const t of veg.trees(p.x, p.z, 5)) { const dx = t.x - p.x, dz = t.z - p.z, lz = dx * sh + dz * chh, lx = dx * chh - dz * sh, qx = clamp(lx, -.92, .92), qz = clamp(lz, -2.28, 2.28), ex = lx - qx, ez = lz - qz, d = Math.hypot(ex, ez); if (d > t.r || p.y > t.y + t.s * .8 || p.y < t.y - 3) continue; let nx = d > .001 ? -ex / d : -Math.sign(lx), nz = d > .001 ? -ez / d : 0; const wx = nx * chh + nz * sh, wz = -nx * sh + nz * chh; imp = Math.max(imp, car.collide(t.x, t.z, wx, wz, t.r - d)); }
    for (const h of village.houses) { if (Math.hypot(h.x - p.x, h.z - p.z) > h.R + 4) continue; const s = Math.sin(h.a), c = Math.cos(h.a); for (const [a, b] of corners) { const x = p.x + sh * b + chh * a - h.x, z = p.z + chh * b - sh * a - h.z, lx = x * c - z * s, lz = x * s + z * c, px = h.w / 2 - Math.abs(lx), pz = h.d / 2 - Math.abs(lz); if (px < 0 || pz < 0) continue; const nx = px < pz ? Math.sign(lx) : 0, nz = px < pz ? 0 : Math.sign(lz); imp = Math.max(imp, car.collide(x + h.x, z + h.z, nx * c + nz * s, -nx * s + nz * c, Math.min(px, pz))); } }
    for (const l of village.lamps) { const dx = l.x - p.x, dz = l.z - p.z; if (dx * dx + dz * dz > 9) continue; const lz = dx * sh + dz * chh, lx = dx * chh - dz * sh, ex = lx - clamp(lx, -.92, .92), ez = lz - clamp(lz, -2.28, 2.28), d = Math.hypot(ex, ez); if (d < .12) imp = Math.max(imp, car.collide(l.x, l.z, -(ex * chh + ez * sh) / (d || 1), -(-ex * sh + ez * chh) / (d || 1), .12 - d)); }
    details.hit(p, sh, chh, car.v, (x, y, z) => { car.v.multiplyScalar(.97); imp = Math.max(imp, .8); for (let i = 0; i < 9; i++) emit(x, y + .6, z, car.v.x * .7 + (Math.random() - .5) * 5, 2 + Math.random() * 3, car.v.z * .7 + (Math.random() - .5) * 5, .8, .10, .07, .20, .12, .06, 1, 9); audio.thump(2); });
    for (const a of ['x', 'z']) if (Math.abs(p[a]) > 2490) { p[a] = Math.sign(p[a]) * 2490; car.v[a] *= -.3; }
  }
  const hit2 = {}, hit3 = {};

  // ---------- humo, polvo y chispas ----------
  const PN = 700, pp = new Float32Array(PN * 3), pc = new Float32Array(PN * 4), ps = new Float32Array(PN), P = Array.from({ length: PN }, () => ({ l: 0, x: 0, y: -999, z: 0, vx: 0, vy: 0, vz: 0 })), pg = new THREE.BufferGeometry(); let pi = 0; pg.setAttribute('position', new THREE.BufferAttribute(pp, 3)); pg.setAttribute('aC', new THREE.BufferAttribute(pc, 4)); pg.setAttribute('aS', new THREE.BufferAttribute(ps, 1));
  const pm = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { t: { value: village.glow }, h: { value: 800 } }, vertexShader: 'attribute vec4 aC; attribute float aS; varying vec4 c; uniform float h; void main() { c = aC; vec4 p = viewMatrix * vec4(position, 1.); gl_PointSize = aS * h / -p.z; gl_Position = projectionMatrix * p; if (aS > .3 && p.z < -1.5) { vec4 n = projectionMatrix * vec4(p.xy, p.z + min(aS * .5, -p.z - 1.), 1.); gl_Position.z = n.z / n.w * gl_Position.w; } }', fragmentShader: 'uniform sampler2D t; varying vec4 c; void main() { gl_FragColor = vec4(c.rgb, c.a * texture2D(t, gl_PointCoord).a); }' }), pts = new THREE.Points(pg, pm); pts.frustumCulled = false; pts.renderOrder = 5; scene.add(pts);
  const emit = (x, y, z, vx, vy, vz, l, s0, s1, r, g, b, a, gr = 0) => { const q = P[pi = (pi + 1) % PN]; Object.assign(q, { x, y, z, vx, vy, vz, l, L: l, s0, s1, r, g, b, a, gr }); };
  const sparks = (x, y, z, nx, nz) => { for (let i = 0; i < 2; i++) emit(x, y, z, car.v.x * .5 + nx * 2 + (Math.random() - .5) * 4, 1 + Math.random() * 3, car.v.z * .5 + nz * 2 + (Math.random() - .5) * 4, .35, .05, .03, 9, 5, 1.6, 1, 9); };
  function particles(dt) {
    const lum = lerp(.62, .05, G.uNight.value); if (S.mode === 'drive') for (const w of car.wheels) { if (!w.on) continue; const v = car.v.length(); if (w.kind === 0 && w.rho > 1.6 && w.vs > 4 && Math.random() < .6) emit(w.hx, w.h + .15, w.hz, car.v.x * .25, .5, car.v.z * .25, 1.1, .5, 2.6, lum, lum, lum * 1.02, .22); else if (w.kind > 0 && v > 5 && Math.random() < v * .018) emit(w.hx, w.h + .1, w.hz, car.v.x * .3 + (Math.random() - .5), .8 + Math.random(), car.v.z * .3 + (Math.random() - .5), 1.2, .4, 2.4, lum * .62, lum * .55, lum * .44, .2); }
    P.forEach((q, i) => { if (q.l > 0) { q.l -= dt; q.vy -= q.gr * dt; q.x += q.vx * dt; q.y += q.vy * dt; q.z += q.vz * dt; const f = 1 - q.l / q.L; q.gr || (q.vx *= 1 - dt * 1.5, q.vz *= 1 - dt * 1.5); pp[i * 3] = q.x; pp[i * 3 + 1] = q.y; pp[i * 3 + 2] = q.z; pc[i * 4] = q.r; pc[i * 4 + 1] = q.g; pc[i * 4 + 2] = q.b; pc[i * 4 + 3] = q.a * Math.min(1, f * 8) * (1 - f); ps[i] = lerp(q.s0, q.s1, f); } else pc[i * 4 + 3] = 0; }); for (const a of ['position', 'aC', 'aS']) pg.attributes[a].needsUpdate = true; pm.uniforms.h.value = renderer.domElement.height / (2 * Math.tan(camera.fov * Math.PI / 360));
  }
  // llamarada en las colas de escape: fogonazo, lengua de fuego y humo
  const _p = new THREE.Vector3(), _d = new THREE.Vector3();
  function flame(p) {
    const [x0, x1, y, z] = S.pipes, k = p.size, n = 3 + k * 5 | 0; _d.set(0, 0, -1).applyQuaternion(car.q); for (const x of p.bang ? [x0, x1, -x0, -x1] : [p.side * (Math.random() < .5 ? x0 : x1)]) {
      _p.set(x, y - car.cg, z - car.s.zo).applyQuaternion(car.q).add(car.pos); const vx = car.v.x, vy = car.v.y, vz = car.v.z; if (k > .3) emit(_p.x + _d.x * .06, _p.y, _p.z + _d.z * .06, vx, vy, vz, .06, .12 + k * .14, .06, 12, 7, 3, .8, .001);
      if (k > .42) for (let i = 0; i < n; i++) { const s = 1 + Math.random() * 4.5 * k, f = i / n; emit(_p.x, _p.y, _p.z, vx + _d.x * s, vy + (Math.random() - .3) * .5, vz + _d.z * s, .05 + .09 * Math.random() * (1 + k), .07 + .03 * k, .04 + .05 * k, 9 * (1 - f * .3), 3 - 2 * f, .5 + 3 * (f < .2), .6, .001); }
      if (Math.random() < .5) { const l = lerp(.35, .03, G.uNight.value); emit(_p.x, _p.y, _p.z, vx * .6 + _d.x, vy + .3, vz * .6 + _d.z, .6, .12, .7, l, l, l, .16); }
    }
  }
  // marcas de neumático
  const SK = 900, skp = new Float32Array(SK * 12), ska = new Float32Array(SK * 4), sg = new THREE.BufferGeometry(), si = []; for (let i = 0; i < SK; i++) { const o = i * 4; si.push(o, o + 2, o + 1, o + 1, o + 2, o + 3); } sg.setAttribute('position', new THREE.BufferAttribute(skp, 3)); sg.setAttribute('aA', new THREE.BufferAttribute(ska, 1)); sg.setIndex(si); const skid = new THREE.Mesh(sg, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3, side: THREE.DoubleSide, vertexShader: 'attribute float aA; varying float a; void main() { a = aA; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.); }', fragmentShader: 'varying float a; void main() { gl_FragColor = vec4(.008, .008, .009, a); }' })); skid.frustumCulled = false; scene.add(skid); let sk = 0;
  function skids() { let ch2 = false; for (const w of car.wheels) { const on = w.on && w.kind === 0 && w.rho > 1.25 && w.vs > 1.5, a = on ? clamp((w.rho - 1.1) * .4, 0, .55) : 0; if (on && w.sp && Math.hypot(w.hx - w.sp.x, w.hz - w.sp.z) > .25) { const dx = w.hx - w.sp.x, dz = w.hz - w.sp.z, l = Math.hypot(dx, dz), nx = dz / l * .11, nz = -dx / l * .11, o = sk * 12, y = w.h + .012; if (l < 4) { skp.set([w.sp.x + w.sp.nx, w.sp.y, w.sp.z + w.sp.nz, w.sp.x - w.sp.nx, w.sp.y, w.sp.z - w.sp.nz, w.hx + nx, y, w.hz + nz, w.hx - nx, y, w.hz - nz], o); ska.set([w.sp.a, w.sp.a, a, a], sk * 4); sk = (sk + 1) % SK; ch2 = true; } w.sp = { x: w.hx, y, z: w.hz, nx, nz, a }; } else if (!on) w.sp = null; else if (!w.sp) w.sp = { x: w.hx, y: w.h + .012, z: w.hz, nx: 0, nz: 0, a: 0 }; } if (ch2) { sg.attributes.position.needsUpdate = sg.attributes.aA.needsUpdate = true; } }

  // ---------- interfaz ----------
  const show = (m) => { S.mode = m; document.body.dataset.mode = m; input.live = m === 'drive'; audio.mute(m !== 'drive'); hud.open = m === 'map'; if (m === 'drive') canvas.focus?.(); };
  for (const e of ['keydown', 'pointerdown']) addEventListener(e, () => { if (audio.c?.state === 'suspended' && !document.hidden) audio.c.resume(); });          // con mando, el navegador no da sonido hasta tocar una tecla
  // Girar inclinando el aparato o con el dedo
  const setTilt = async (on) => {
    S.tilt = on; const r = await input.tilt(on); if (on !== S.tilt) return; if (r !== 'ok') { S.tilt = false; hud.toast('No se puede girar inclinando', window.self !== window.top ? 'Dentro de Claude no llega el sensor. Ábrelo con el enlace del juego en Safari' : r === 'no' ? 'Falta el permiso de movimiento. Cierra la pestaña, vuelve a entrar y acéptalo' : 'Aquí no llega el sensor de movimiento'); return; }
    store.set('tilt', on);
  };
  S.tilt = input.canTilt && store.get('tilt', false); $('btilt').hidden = $('senslab').hidden = !input.canTilt; $('btilt').onclick = () => setTilt(!S.tilt); input.sens = store.get('sens', .5); $('sens').value = input.sens * 100; $('sens').oninput = (e) => { input.sens = e.target.value / 100; store.set('sens', input.sens); };
  const start = () => { audio.start(); setTimeout(() => { if (audio.on && audio.c?.state === 'suspended') hud.toast('Sin sonido todavía', 'Pulsa una tecla o toca la pantalla para activarlo'); }, 1500); if (S.tilt) { if (input.tilting) input.zero = null; else setTilt(true); } show('drive'); camInit = true; if (!S.told) { S.told = true; hud.toast('Carretera libre', touch ? 'Toca el mapa para viajar a cualquier mirador' : 'Pulsa M para ver el mapa y C para cambiar de cámara'); } };
  $('start').onclick = start; $('resume').onclick = start; $('tomenu').onclick = () => { show('menu'); camInit = true; }; $('closemap').onclick = start; $('mini').onclick = () => input.fire('map'); $('bpause').onclick = () => input.fire('pause'); $('bcam').onclick = () => input.fire('camera'); $('breset').onclick = () => input.fire('reset'); $('preset').onclick = () => { respawn(); start(); };
  for (const el of document.querySelectorAll('.times')) el.innerHTML = Object.entries(TIMES).map(([k, t]) => `<button data-time="${k}">${t.label}</button>`).join(''); document.querySelectorAll('[data-time]').forEach((b) => { b.onclick = () => setTime(b.dataset.time); b.setAttribute('aria-pressed', b.dataset.time === S.time); });
  for (const s of document.querySelectorAll('.quality')) { s.value = qName; s.onchange = () => { store.set('quality', s.value); location.reload(); }; } const den = $('density'); den.value = store.get('density', 100); const setDen = () => { traffic.active = Math.round(Q.traffic * den.value / 100); store.set('density', +den.value); $('denval').textContent = den.value + ' %'; let n = 0; for (const v of traffic.list) if (v.on && ++n > traffic.active) { v.on = false; v.m.hide(v.i); } }; den.oninput = setDen; setDen(); const as = $('assist'); as.checked = store.get('assist', true); as.onchange = () => { car.assist = as.checked; store.set('assist', as.checked); }; car.assist = as.checked; const tu = $('tuned'); tu.checked = store.get('tuned', true); tu.onchange = () => { exhaust.tuned = tu.checked; store.set('tuned', tu.checked); }; exhaust.tuned = tu.checked; $('rainlab').hidden = !rain; $('rain').checked = S.rain; $('rain').onchange = () => { S.rain = $('rain').checked; store.set('rain', S.rain); }; const snd = $('sound'); snd.onchange = () => { if (snd.checked !== audio.on) audio.toggle(); };
  input.on('start', start); input.on('back', () => { if (S.mode !== 'menu') start(); });
  input.on('camera', () => { if (S.mode !== 'drive') return; S.cam = (S.cam + 1) % 4; store.set('cam', S.cam); camInit = true; hud.toast('Cámara', CAMS[S.cam]); }); input.on('reset', () => S.mode === 'drive' && respawn()); input.on('pause', () => { if (S.mode === 'drive') show('pause'); else if (S.mode === 'pause' || S.mode === 'map') start(); }); input.on('map', () => { if (S.mode === 'drive') show('map'); else if (S.mode === 'map') start(); }); input.on('horn', () => S.mode === 'drive' && audio.honk()); input.on('lights', () => { S.lights = !S.lights; }); input.on('mute', () => { snd.checked = audio.toggle(); hud.toast('Sonido', audio.on ? 'activado' : 'apagado'); }); input.on('time', () => { if (S.mode !== 'drive') return; const k = Object.keys(TIMES); setTime(k[(k.indexOf(S.time) + 1) % k.length]); });
  $('bigmap').onclick = (e) => { let q = hud.pick(e), b = 160; for (const v of views) { const d = Math.hypot(v.x - q.x, v.z - q.z); if (d < b) { b = d; q = v; } } respawn(q.x, q.z); start(); hud.toast(q.name || nearestRoad(car.pos.x, car.pos.z)[0].name, 'Has viajado hasta aquí'); };
  document.addEventListener('visibilitychange', () => { if (document.hidden && S.mode === 'drive' && !qs.has('auto')) show('pause'); });

  // ---------- bucle ----------
  const wheelsV = car.wheels.map(() => ({ y: 0, steer: 0, spin: 0 })), pq = new THREE.Quaternion(), pl = new THREE.Vector3(), ctl = { thr: 0, brk: 0, steer: 0, hand: false }, bodyM = new THREE.Matrix4(), auto = qs.has('auto'); let last = performance.now(), acc = 0, frames = 0, rt = 0;
  const pilot = () => { const n = roads.nearest(car.pos.x, car.pos.z, 25, hit2); if (!n) return ctl; const dir = n.tx * Math.sin(car.heading) + n.tz * Math.cos(car.heading) >= 0 ? 1 : -1, v = car.speed, q = roads.at(n.e, n.s + dir * (6 + v * .55), {}), tx = q.x - q.tz * LANE * dir, tz = q.z + q.tx * LANE * dir, a = Math.atan2(tx - car.pos.x, tz - car.pos.z) - car.heading, er = Math.atan2(Math.sin(a), Math.cos(a)); let lim = 26; for (let d = 0; d < 70; d += 5) { const k = Math.abs(roads.at(n.e, n.s + dir * d, {}).k); lim = Math.min(lim, Math.sqrt(4.5 / Math.max(k, 1e-3) + 2 * 4 * d)); } return Object.assign(ctl, { steer: clamp(er * 3.2, -1, 1), thr: v < lim ? .7 : 0, brk: v > lim + 1 ? .6 : 0, hand: false }); };
  function advance(dt) {
    T += dt; G.uTime.value = T; const drive = S.mode === 'drive';
    if (drive) {
      const c = auto ? pilot() : input.read(dt); const x0 = car.pos.x, z0 = car.pos.z; car.update(dt, c); collisions(); for (const p of exhaust.update(dt, car)) { audio.fire(p); if (!p.brap) flame(p); S.pops = (S.pops || 0) + 1; } S.dist += Math.hypot(car.pos.x - x0, car.pos.z - z0); S.h = car.heading; S.kmh = Math.round(Math.abs(car.speed) * 3.6); S.top = Math.max(S.top, S.kmh); skids();
      if (car.flip > 2.5) respawn(); S.wet = car.pos.y < terrain.lake + .35 && terrain.h(car.pos.x, car.pos.z) < terrain.lake - .1 ? S.wet + dt : 0; if (S.wet) car.v.multiplyScalar(1 - 1.6 * dt); if (S.wet > 1.6) { respawn(); hud.toast('Al agua', 'Has vuelto a la carretera'); }
      const n = roads.nearest(car.pos.x, car.pos.z, 14, hit2); S.road = n ? n.e.name : 'Campo a través';
      for (const v of views) if (!v.found && Math.hypot(v.x - car.pos.x, v.z - car.pos.z) < 9) { v.found = true; found.add(v.name); store.set('views', [...found]); setBeams(); const k = views.filter((q) => q.found).length; hud.toast(v.name, k === views.length ? '¡Has encontrado todos los miradores!' : `Mirador ${k} de ${views.length}, a ${Math.round(v.y + 900).toLocaleString('es-ES')} m`); }
    } else if (S.mode === 'menu') { S.kmh = 0; car.update(dt, { thr: 0, brk: 0, steer: 0, hand: true }); S.h = car.heading; }
    if (S.mode !== 'pause' && S.mode !== 'map') { v2.set(Math.sin(camera.rotation.y), 0, 0); camera.getWorldDirection(v2); traffic.update(dt, { x: car.pos.x, y: car.pos.y, z: car.pos.z, h: S.h, v: car.v, veh: car }, { x: camera.position.x, z: camera.position.z, fx: v2.x, fz: v2.z }, T); if (car.impact > 1.2 && drive) audio.thump(car.impact); if (traffic.horn && drive) audio.honk(Math.hypot(traffic.horn.x - car.pos.x, traffic.horn.z - car.pos.z), .3 + Math.random() * .5); spray(dt); particles(dt); }
    v1.set(0, -car.cg, -car.s.zo).applyQuaternion(car.q).add(car.pos); bodyM.compose(v1, car.q, _one); car.wheels.forEach((w, i) => { const o = wheelsV[i]; o.y = w.y; o.steer = w.steer; o.spin = w.spin; }); model.set(0, bodyM, wheelsV); model.setLight(0, S.lights || S.tun || G.uWet.value > .4 ? 1 : .2, car.brk > .05 || car.hand ? 1 : 0, 0, car.gear < 0 ? 1 : 0); model.flush(); cockpit.group.matrixAutoUpdate = false; cockpit.group.matrix.copy(bodyM); blob.matrixAutoUpdate = false; const w = car.wheels, gy = (w[0].h + w[1].h + w[2].h + w[3].h) / 4; blob.matrix.copy(bodyM).setPosition(v1.x, Math.min(v1.y, gy) + .03, v1.z); blob.material.opacity = .6 * (1 - clamp((v1.y - gy) * 1.2, 0, 1));
    gloom(dt); cam(dt); weather(dt); surround(dt); if (cockpit.group.visible) cockpit.update(dt, car, S.kmh, hud.map, S.h);
    const beamOn = S.lights || !!S.tun || G.uWet.value > .4; head.intensity = beamOn ? 3600 * (S.tun ? .05 + .22 * G.uNight.value : Math.max(.2, G.uNight.value)) : 0; head.visible = beamOn; head.position.set(0, .25, 2.3).applyQuaternion(car.q).add(car.pos); head.target.position.set(0, -.9, 24).applyQuaternion(car.q).add(car.pos); head.target.updateMatrixWorld();
    sky.update(v1.copy(car.pos).addScaledVector(v2.set(Math.sin(S.h), 0, Math.cos(S.h)), S.mode === 'menu' ? 0 : Q.shadowRange * .45)); terrain.update(camera.position, Q.detail); veg.update(camera.position); beam.visible = S.mode !== 'menu';
    for (const m of roadGroup.children) if (m.userData.far) { const s = m.geometry.boundingSphere || (m.geometry.computeBoundingSphere(), m.geometry.boundingSphere); m.visible = Math.hypot(s.center.x - camera.position.x, s.center.z - camera.position.z) < m.userData.far + s.radius; }
    grade.uniforms.blur.value = drive && Q.blur ? clamp((car.v.length() - 18) / 60, 0, 1) * .055 : 0; hud.update(dt, S);
    let nb = null, nd = 70; if (drive) for (const v of traffic.list) if (v.on) { const d = Math.hypot(v.x - car.pos.x, v.z - car.pos.z); if (d < nd) { nd = d; nb = v; } } if (nb) { const dx = nb.x - car.pos.x, dz = nb.z - car.pos.z, s = Math.sin(S.h), c = Math.cos(S.h); nb.lx = -(dx * c - dz * s); nb.lz = -(dx * s + dz * c); } audio.update(car, nb, S.cam === 3, env);
  }
  // Lluvia: sube y baja poco a poco; dentro de los túneles no llueve y el asfalto está seco
  const cz = {}, camV = new THREE.Vector3(), camP = new THREE.Vector3(), _m4 = new THREE.Matrix4(), _x = new THREE.Vector3(), _y = new THREE.Vector3(), _o = new THREE.Vector3(), _dir = new THREE.Vector3(), under = (x, z) => { const n = roads.nearest(x, z, 9, hit3); return n && (n.tun || (n.dist < HW && !roads.junction(x, z))) ? n.tun ? null : n.y : terrain.ground(x, z); };
  S.rain = !!rain && store.get('rain', false); if (rain && qs.has('rain')) S.rain = true; let bolt = 25, wipe = 0; const wetTime = { v: S.rain ? 1 : 0 };
  function weather(dt) {
    if (!rain) return; const w = wetTime.v = clamp(wetTime.v + (S.rain ? dt / 5 : -dt / 9), 0, 1); G.uWet.value = w; sky.rain(w); car.wet = w * G.uOpen.value; car.puddle = puddle; mirror.enabled = w > .02;
    inside(roads, camera.position.x, camera.position.z, camera.position.y, cz); const out = 1 - cz.k, inn = S.mode === 'drive' && S.cam === 3, c = Math.min(1, dt ? dt * 8 : 1); if (camInit || !dt) camV.copy(car.v); else camV.lerp(_x.copy(camera.position).sub(camP).divideScalar(dt), c); if (camV.length() > 110) camV.copy(car.v); camP.copy(camera.position);
    const fallK = S.rain ? sstep(0, .5, w) : sstep(.55, 1, w); S.fall = fallK * G.uOpen.value; _dir.set(0, 0, 1).applyQuaternion(car.q); rain.update(dt, fallK * out, camera, camV, renderer.domElement.height, under, inn, car.pos, _dir, S.lights ? G.uNight.value : 0);
    // relámpagos lejanos: destello y, al rato, el trueno
    if (fallK > .8 && S.mode === 'drive' && (bolt -= dt) < 0) { bolt = 35 + Math.random() * 60; const far = Math.random(); S.bolt = .5; S.boltK = 1 - far * .6; audio.thunder(1.2 + far * 5, 1 - far * .6); } S.bolt = Math.max(0, (S.bolt || 0) - dt); grade.uniforms.flash.value = S.bolt > 0 && out > .5 ? S.boltK * .22 * Math.max(0, Math.sin(S.bolt * 31)) * S.bolt * 2 * (.4 + G.uNight.value) : 0;
    // gotas y limpias
    const u = grade.uniforms, on = S.rain && w > .15; wipe = on || wipe % (Math.PI * 2) > .15 ? wipe + dt * 5.2 : 0; cockpit.wipe(on || wipe > 0, wipe); u.wet.value = fallK * lerp(.12, 1, out); u.inn.value = inn ? 1 : 0; u.tm.value = T; u.wp.value = wipe % (Math.PI * 2);
    if (inn) { const g = cockpit.glass(), V = _m4.multiplyMatrices(camera.matrixWorldInverse.copy(camera.matrixWorld).invert(), bodyM); _x.set(1, 0, 0).transformDirection(V); _y.set(...g.u).normalize().transformDirection(V); _o.set(...g.o).applyMatrix4(V); const t = Math.tan(camera.fov * Math.PI / 360); u.wm.value.set(_x.x, _y.x, _o.x, _x.y, _y.y, _o.y, _x.z, _y.z, _o.z).invert().multiply(_m3.set(t * camera.aspect, 0, 0, 0, t, 0, 0, 0, 1)); }
  }
  const _m3 = new THREE.Matrix3();
  // Agua que levantan las ruedas: neblina detrás y cortina al pisar un charco
  function spray(dt) {
    const w = car.wet || 0, lum = lerp(.55, .05, G.uNight.value), sp = car.v.length(); if (w < .05) return; _dir.set(0, 0, 1).applyQuaternion(car.q);
    car.wheels.forEach((q, i) => {
      if (!q.on || q.kind) return; const side = i % 2 ? -1 : 1, lx = _dir.z * side, lz = -_dir.x * side; if (sp > 7 && Math.random() < (sp - 5) * .014 * w * (i > 1 ? 1 : .4)) emit(q.hx - _dir.x * .3, q.h + .12, q.hz - _dir.z * .3, car.v.x * .45 + (Math.random() - .5) * 1.5 + lx * .5, .7 + Math.random() * sp * .03, car.v.z * .45 + (Math.random() - .5) * 1.5 + lz * .5, .75, .25, 1.3 + sp * .035, lum, lum * 1.02, lum * 1.05, Math.min(.2, .05 + sp * .004) * w);
      const pd = q.pud || 0; if (pd > .25 && sp > 3) {
        const n = Math.min(10, 2 + sp * .32 * pd); for (let k = 0; k < n; k++) { const s = sp * (.10 + Math.random() * .13), up = 1 + Math.random() * sp * .13, m = k % 3 === 0; emit(q.hx + lx * .15, q.h + .05, q.hz + lz * .15, car.v.x * .35 + lx * s, up, car.v.z * .35 + lz * s, .4 + up * .09, m ? .35 : .035, m ? 2.4 + sp * .04 : .06, lum * 1.05, lum * 1.08, lum * 1.12, m ? .11 : .5, 9); }
        if (!q.was) { audio.splash(clamp(sp / 26, .15, 1) * pd); q.was = .25; }
      } q.was = Math.max(0, (q.was || 0) - (pd > .25 ? 0 : dt));
    });
    for (const v of traffic.list) if (v.on && v.v > 6 && (v.x - car.pos.x) ** 2 + (v.z - car.pos.z) ** 2 < 3600 && Math.random() < .3) { const r = v.wb[1], n = roads.nearest(v.x, v.z, 9, hit3); if (n?.tun) continue; emit(v.x + Math.sin(v.h) * r, v.y + .25, v.z + Math.cos(v.h) * r, Math.sin(v.h) * v.v * .4, .8, Math.cos(v.h) * v.v * .4, .8, .4, 2, lum, lum, lum * 1.04, .11 * G.uWet.value); }
  }
  // Qué rodea al coche, para el eco: paredes a cada lado, laderas enfrentadas, arboleda y túnel
  const env = { l: 0, r: 0, far: [], tun: 0, L: 0, trees: 0, hue: 0 }; let envT = 0;
  function surround(dt) {
    env.tun = tz.k; env.L = tz.tun ? tz.tun.L : 0; env.fall = S.fall || 0; env.wet = car.wet || 0; if ((envT -= dt) > 0) return; envT = .2; const p = car.pos, h = car.heading;
    for (const [k, g] of [['l', 1], ['r', -1]]) { let d = 0; const x = Math.cos(h) * g, z = -Math.sin(h) * g; for (let q = 4; q < 48; q += 3) if (terrain.h(p.x + x * q, p.z + z * q) > p.y + 1 + q * .12) { d = q; break; } for (const o of village.houses) { const a = o.x - p.x, b = o.z - p.z, f = a * x + b * z, s = Math.abs(a * z - b * x); if (f > 0 && f < 50 && s < o.R) d = Math.min(d || 99, Math.max(3, f - o.R * .7)); } env[k] = d; }
    const F = []; for (let a = 0; a < 12; a++) { const x = Math.sin(a * .5236), z = Math.cos(a * .5236); for (let q = 60; q < 640; q += 25) if (terrain.h(p.x + x * q, p.z + z * q) > p.y + 10 + q * .16) { F.push(q); break; } } F.sort((a, b) => a - b); env.far = [F[0], F.find((q) => q > F[0] + 70)]; env.open = F.length / 12; env.trees = Math.min(1, [...veg.trees(p.x, p.z, 16)].filter((t) => Math.hypot(t.x - p.x, t.z - p.z) < 20).length / 8);
  }
  const _one = new THREE.Vector3(1, 1, 1), tz = {};
  // Túneles: luz sobre el coche al pasar bajo cada luminaria y ojo que se acostumbra a la penumbra
  function gloom(dt) {
    inside(roads, car.pos.x, car.pos.z, car.pos.y, tz); const k = tz.k; G.uOpen.value = 1 - k; S.tun = k > .5 ? tz : null;
    if (tz.tun) { const f = .5 + .5 * Math.cos((tz.s / GAP - .5) * Math.PI * 2), c = HUES[tz.tun.hue], a = k * (.8 + 2.6 * f * f); G.uLamp.value.setRGB(c[0] * a, c[1] * a, c[2] * a); } else G.uLamp.value.setRGB(0, 0, 0);
    const want = lerp(1, [1.9, 1.7, 1.15][sky.night > .9 ? 2 : sky.night > .2 ? 1 : 0], k); S.eye = camInit || !S.eye ? want : lerp(S.eye, want, 1 - Math.exp(-dt * (want > S.eye ? 1.1 : 1.7))); grade.uniforms.ex.value = sky.exposure * S.eye;
  }
  // Todo lo que se prepara justo antes de dibujar: sonda de reflejos, haces de luz y rayos de sol
  function effects() {
    camera.updateMatrixWorld(); const px = renderer.domElement.height; air.update(camera, px); details.size(px / (2 * Math.tan(camera.fov * Math.PI / 360))); lights.update(bodyM, S.lights, cockpit.group.visible); shafts.aim(camera, sunC, sunK * G.uOpen.value * (1 - G.uWet.value)); air.o.visible = G.uOpen.value > .4;
    const mine = model.group ? [model.group] : model.parts; probe.update(car.pos, [...mine, cockpit.group, blob, pts, beam, air.o, ...(rain ? [rain.o, rain.s] : []), lights.car, ...veg.near.flat(), ...details.objects, ...(Q.probeEvery > 2 ? traffic.meshes : [])], fresh); fresh = false;
  }
  function frame(now) {
    requestAnimationFrame(frame); const raw = (now - last) / 1000; last = now; if (S.mode !== 'drive') input.menu(clamp(raw, .001, .1)); if (S.mode === 'pause' || S.mode === 'map') { hud.t = 1; hud.update(0, S); if (S.mode === 'map') return; if (S.still) return; S.still = true; } else S.still = false; advance(clamp(raw, .001, .05)); effects(); comp.render();
    if (raw < .2 && !auto) { acc += raw; frames++; if (acc > 1.5) { const ms = acc / frames * 1000; let s = scale; if (ms > 25 && scale > .55) s = Math.max(.55, scale * .87); else if (ms < 14 && scale < 1) s = Math.min(1, scale * 1.08); if (s !== scale && ++rt < 40) { scale = s; resize(); } acc = frames = 0; } }
  }
  resize(); show('menu'); await step('Listo', 1); if (qs.has('auto')) { S.cam = +(qs.get('cam') || 0); show('drive'); }
  if (qs.has('shot')) window.G3 = { vmat: village.mat, village, S, details, probe, shafts, bloom, grade, flame, exhaust, audio, car, traffic, renderer, camera, scene, roads, terrain, veg, views, respawn, show, run: (t, dt = 1 / 30) => { for (let i = 0; i < t / dt; i++) advance(dt); }, draw: () => { renderer.info.autoReset = false; renderer.info.reset(); fresh = !S.live; effects(); comp.render(); return renderer.info.render; } }; else requestAnimationFrame((t) => { last = t; frame(t); });
  $('loading').classList.add('hidden'); window.ready = true;
}
boot().catch((e) => { console.error(e); $('loadmsg').textContent = 'No se ha podido cargar el juego: ' + e.message; });
