# Alta Montaña

Juego web 3D de mundo abierto: carreteras de montaña, tráfico y un coche con física realista.
Funciona en ordenador, móvil y mando. Hecho con [Three.js](https://threejs.org/), sin compilación.

## Controles

| Tecla | Acción |
|---|---|
| `W A S D` o flechas | Conducir |
| `Espacio` | Freno de mano |
| `C` | Cambiar de cámara (persecución, lejana, capó, conductor) |
| `M` | Mapa y viaje rápido |
| `R` | Volver a la carretera |
| `H` / `L` / `T` / `N` | Claxon / luces / hora del día / sonido |
| `Esc` | Pausa y ajustes |

En pantallas táctiles aparecen el volante y los pedales. Arrastrar gira la vista.

## Ejecutar en local

```bash
python3 -m http.server 8000
```

Abre <http://localhost:8000>. Parámetros útiles: `?q=low|medium|high`, `?t=day|sunset|night`, `?auto` (piloto automático).

## Estructura

```
src/main.js        arranque, cámaras, choques, bucle e interfaz
src/vehicle.js     física: suspensión, neumáticos, motor, cambio, ABS/TC/ESC
src/carbody.js     carrocerías procedurales del jugador y del tráfico
src/cars.js        coches del jugador: mecánica y colores 
src/gltfcar.js     coche del jugador a partir de un modelo GLB (BMW M4)
src/exhaust.js     petardazos: cuándo suenan y con qué fuerza
src/audio.js       motor con grabaciones reales y resto de sonidos
src/traffic.js     conductores: distancia, curvas, cruces, luces
src/terrain.js     terreno con nivel de detalle y lago
src/roads.js       red de carreteras, quitamiedos y señales
src/vegetation.js  bosque y hierba
src/fx.js          reflejos en vivo, haces de luz, rayos de sol, aire, vallas y flores
src/surfaces.js    materiales PBR de casas y madera, y charcos de luz
src/grade.js       acabado final: ACES, contraste, tonos y viñeta
src/village.js  src/sky.js  src/cockpit.js  src/hud.js  src/input.js
tools/build-map.mjs         genera assets/map (relieve, erosión y carreteras)
tools/prepare_textures.py   genera assets/tex
tools/test-physics.mjs      pruebas de la física: node tools/test-physics.mjs m4|golf
tools/build-m4.py           aligera el modelo original del M4 y escribe assets/car/m4.glb
tools/build-sound-*.py       genera assets/snd
```

`src/car.js` y `src/world.js` son del prototipo de ciudad anterior y ya no se usan.

## Créditos

Texturas y cielos de [Poly Haven](https://polyhaven.com) (CC0). Three.js, licencia MIT.
Sonidos reales de Freesound: ikbenraar, Jonas_Jocys y klankbeeld (CC BY), Andreabarata y EverydaySounds (CC0). Detalle en [`assets/README.md`](assets/README.md).

## Cloudflare

Versión en Workers, abierta a todo el mundo: `const ABIERTO = true` en `cloudflare/worker.js`. Con `false` vuelve a pedir un código y sin él no sirve ningún archivo; el código es el secreto `CODE` del Worker y no se guarda en el repositorio.

```
node cloudflare/build.mjs
for f in cloudflare/dist/kv-*.json; do npx wrangler kv bulk put $f --binding FILES --remote -c cloudflare/wrangler.jsonc; done
npx wrangler deploy -c cloudflare/wrangler.jsonc
npx wrangler secret put CODE -c cloudflare/wrangler.jsonc   # solo la primera vez
```
