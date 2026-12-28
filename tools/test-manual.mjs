// Prueba del cambio manual sin navegador: node tools/test-manual.mjs
import { register } from 'module';
register('data:text/javascript,' + encodeURIComponent(`export function resolve(s,c,n){return s==='three'?{url:'${new URL('../vendor/three.module.js', import.meta.url)}',shortCircuit:true}:n(s,c)}`), import.meta.url);
const { Vehicle } = await import('../src/vehicle.js'), { CARS } = await import('../src/cars.js'); let fail = 0;
for (const id in CARS) {
  const c = new Vehicle(Object.assign(() => 0, { kind: () => 0 }), CARS[id].phys), out = [], N = c.s.gears.length, ok = (n, g) => { if (!g) { fail++; out.push('MAL ' + n); } };
  const run = (t, f) => { let m = 0; for (let i = 0; i < t * 60; i++) { c.update(1 / 60, { thr: 0, brk: 0, steer: 0, hand: false, ...f }); m = Math.max(m, c.rpm); } return m; };
  c.reset(0, 0, 0); c.auto = false; run(1, {}); ok('en parado no entra segunda', !c.sel(1) && c.gear === 1);
  const lim = run(5, { thr: 1 }); ok('no sube sola: ' + lim, c.gear === 1 && lim < c.s.red + 450); let t = 0, en = 0, gg = 1;
  while (c.gear < N && t < 60) { run(1 / 60, { thr: 1 }); t += 1 / 60; en = c.gear === gg ? en + 1 / 60 : 0; gg = c.gear; if ((c.rpm > c.s.up || en > 7) && !c.shift) c.sel(1); } ok('llega a la última', c.gear === N); const v = Math.round(c.speed * 3.6);
  ok('baja una', c.sel(-1) || c._road() * c.s.gears[N - 2] > c.s.red); run(.3, { thr: .3 }); let no = 0; while (c.gear > 1 && c.sel(-1)) { run(.3, {}); no++; } ok('protege el motor', c.gear > 1);
  run(1.2, { brk: .7 }); while (c.speed > 9 && c._road() * c.s.gears[c.gear - 2] > c.s.red) run(1 / 60, { brk: .7 }); const r0 = c.rpm, g0 = c.gear; if (c.sel(-1)) { run(.35, { brk: .3 }); ok(`al reducir suben las vueltas ${r0 | 0} ${c.rpm | 0}`, c.gear === g0 - 1 && c.rpm > r0); } else ok('reducir frenando', false);
  let g = 9; run(1, {}); while (c.speed > .7) run(1 / 60, { brk: .5 }); ok('parado queda en primera: ' + c.gear, c.gear === 1); run(2, { brk: 1 }); ok('marcha atrás', c.gear === -1); run(3, { thr: 1 }); ok('y adelante', c.gear === 1);
  run(2, { thr: 1 }); c.sel(1); run(.5, { thr: 1 }); ok('segunda', c.gear === 2); c.auto = true; run(3, { thr: .2 }); ok('vuelve a automático', c.gear > 2); console.log(id.padEnd(6), out.length ? out.join(' | ') : `bien · corta a ${lim | 0} rpm, última a ${v} km/h`);
}
process.exit(fail ? 1 : 0);
