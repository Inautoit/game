// Prepara la subida: cloudflare/dist/manifest.js (ruta -> archivo, va dentro del Worker) y tandas para KV, con cada archivo guardado por su huella.
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
const R = new URL('../', import.meta.url).pathname, OUT = R + 'cloudflare/dist/', map = {}, seen = new Set(), sets = [[]]; let size = 0;
const TYPE = { html: 'text/html; charset=utf-8', css: 'text/css; charset=utf-8', js: 'text/javascript; charset=utf-8', json: 'application/json', jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp', wav: 'audio/wav', glb: 'model/gltf-binary', txt: 'text/plain; charset=utf-8' };
const walk = (p) => statSync(R + p).isDirectory() ? readdirSync(R + p).flatMap((f) => walk(p + '/' + f)) : [p];
for (const p of ['index.html', 'styles.css', 'src', 'vendor', 'assets/car', 'assets/map', 'assets/snd', 'assets/tex'].flatMap(walk)) {
  const b = readFileSync(R + p), h = createHash('sha256').update(b).digest('hex').slice(0, 32); map['/' + p] = [h, TYPE[p.split('.').pop()] || TYPE.txt]; if (seen.has(h)) continue; seen.add(h);
  if (size + b.length > 6e6 && size) { sets.push([]); size = 0; } size += b.length; sets.at(-1).push({ key: h, value: b.toString('base64'), base64: true });
}
map['/'] = map['/index.html']; rmSync(OUT, { recursive: true, force: true }); mkdirSync(OUT);
writeFileSync(OUT + 'manifest.js', 'export default ' + JSON.stringify(map) + ';\n'); sets.forEach((s, i) => writeFileSync(OUT + `kv-${i}.json`, JSON.stringify(s))); console.log(seen.size, 'archivos en', sets.length, 'tandas');
