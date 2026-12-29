import * as THREE from 'three';

const base = new URL('../assets/', import.meta.url).href;
let done = 0, total = 0, report = () => {};
const track = (p) => { total++; return p.then((r) => { done++; report(done / total); return r; }); };
const get = async (u) => { const r = await fetch(base + u); if (!r.ok) throw new Error(`No se pudo cargar ${u} (${r.status})`); return r; };
const image = (u) => track(new Promise((ok, ko) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => ko(new Error('No se pudo cargar ' + u)); i.src = base + u; }));

// Lee los PNG de altura a mano: pasar por un canvas puede alterar los bytes.
async function heightPNG(u, n, hmax) {
  const b = new Uint8Array(await (await get(u)).arrayBuffer()), dv = new DataView(b.buffer), parts = [];
  for (let o = 8; o < b.length;) { const l = dv.getUint32(o); if (String.fromCharCode(...b.subarray(o + 4, o + 8)) === 'IDAT') parts.push(b.subarray(o + 8, o + 8 + l)); o += l + 12; }
  const raw = new Uint8Array(await new Response(new Blob(parts).stream().pipeThrough(new DecompressionStream('deflate'))).arrayBuffer());
  const out = new Float32Array(n * n), w = n * 3, prev = new Uint8Array(w);
  for (let y = 0; y < n; y++) { const o = y * (w + 1) + 1; for (let x = 0; x < w; x++) prev[x] += raw[o + x]; for (let x = 0; x < n; x++) out[y * n + x] = (prev[x * 3] * 256 + prev[x * 3 + 1]) / 65535 * hmax; }
  return out;
}

function tex(img, srgb = true, wrap = true) {
  const t = new THREE.Texture(img); if (srgb) t.colorSpace = THREE.SRGBColorSpace; if (wrap) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8; t.needsUpdate = true; return t;
}
function texArray(imgs, size, srgb) {
  const c = document.createElement('canvas'); c.width = c.height = size; const x = c.getContext('2d', { willReadFrequently: true }), d = new Uint8Array(size * size * 4 * imgs.length);
  imgs.forEach((im, i) => { x.drawImage(im, 0, 0, size, size); d.set(x.getImageData(0, 0, size, size).data, i * size * size * 4); });
  const t = new THREE.DataArrayTexture(d, size, size, imgs.length); t.format = THREE.RGBAFormat; if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.anisotropy = 8; t.needsUpdate = true; return t;
}

export async function loadAssets(onProgress, low) {
  report = onProgress; done = total = 0;
  const T = (n) => image(`tex/${n}.jpg`), W = (n) => image(`tex/${n}.webp`);
  const [roads, height, far, dif, nor, asp, aspN, bark, fir, leaves, tufts] = await Promise.all([
    track(get('map/roads.json').then((r) => r.json())), track(heightPNG('map/height.png', 1024, 1200)), track(heightPNG('map/far.png', 256, 1200)),
    Promise.all(['grass', 'forest', 'rock', 'snow', 'gravel'].map(T)), Promise.all(['grass_n', 'rock_n', 'gravel_n'].map(T)),
    T('asphalt'), T('asphalt_n'), T('bark'), W('fir'), W('leaves'), W('tufts'),
  ]);
  const s = low ? 512 : 1024;
  return {
    roads, height, far, ground: texArray(dif, s, true), groundN: texArray(nor, s, false),
    asphalt: tex(asp), asphaltN: tex(aspN, false), bark: tex(bark), fir: tex(fir, true, false), leaves: tex(leaves, true, false), tufts: tex(tufts, true, false),
  };
}
// Texturas del suelo a tamaño completo para la foto, si el juego va con las reducidas. Devuelve cómo deshacerlo
export async function fullGround(A) {
  if (A.ground.image.width >= 1024) return () => {}; const L = (l) => Promise.all(l.map((n) => image(`tex/${n}.jpg`))), [d, n] = await Promise.all([L(['grass', 'forest', 'rock', 'snow', 'gravel']), L(['grass_n', 'rock_n', 'gravel_n'])]), put = (t, i) => { t.dispose(); t.image = i; t.needsUpdate = true; }, a = A.ground.image, b = A.groundN.image;
  put(A.ground, texArray(d, 1024, true).image); put(A.groundN, texArray(n, 1024, false).image); return () => { put(A.ground, a); put(A.groundN, b); };
}
// Lo que necesita Tokio, y nada más
export async function loadCity(onProgress) {
  report = onProgress; done = total = 0; const M = (n) => image(`map/tokio/${n}.webp`), [asp, aspN, rotulos, senales, vinilos, coches, info] = await Promise.all([image('tex/asphalt.jpg'), image('tex/asphalt_n.jpg'), M('rotulos'), M('senales'), M('vinilos'), track(get('map/tokio/coches.bin').then((r) => r.arrayBuffer())), track(get('map/tokio/coches.json').then((r) => r.json()))]);
  return { asphalt: tex(asp), asphaltN: tex(aspN, false), rotulos: tex(rotulos, true, false), senales: tex(senales, true, false), vinilos: tex(vinilos, false, false), coches, info };
}
export const loadSky = async (n) => tex(await image(`tex/sky_${n}.jpg`), true, false);
