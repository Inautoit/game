> **Nota:** el juego actual genera el coche por código y no carga `car.glb`. Lo que sigue describe el prototipo anterior.
> `map/` y `tex/` se generan con los scripts de `tools/`; texturas de Poly Haven (CC0).

# Assets 3D

Aquí van los modelos 3D que exportes (por ejemplo desde Claude).

## Formato recomendado

- **`.glb`** (preferido) o **`.gltf`** — es el estándar para web e incluye
  geometría, materiales, texturas y animaciones en un solo archivo.
- También acepto `.obj` / `.fbx` + texturas sueltas; los convierto yo.

## El coche

Coloca tu modelo de coche aquí como:

```
assets/car.glb
```

El juego lo detecta y lo usa automáticamente (si no existe, se ve un coche
de bloques de placeholder).

### Convenciones para que las ruedas giren solas (opcional)

Si el modelo tiene las ruedas como nodos separados, nómbralos incluyendo la
palabra `wheel` (o `rueda`). Para las delanteras añade `front` (o `delant`):

```
wheel_front_left
wheel_front_right
wheel_rear_left
wheel_rear_right
```

## Orientación y escala

- El coche debe "mirar" hacia **+Z** (el morro hacia adelante).
- Escala aproximada: un coche real mide ~4 m de largo, ~1.8 m de ancho.
- Origen (pivote) centrado en la base del coche.

Si algo no encaja al importarlo, no te preocupes: ajusto rotación y escala
en el código.

## Otros modelos que podemos añadir

- Edificios, farolas, semáforos, señales
- Árboles, vallas, bordillos
- Rampas, conos, obstáculos
- Otros vehículos (tráfico)

## Coche (`car/`)

`m4.glb` lo genera `tools/build-m4.py` a partir de [2021 BMW M4 Competition](https://sketchfab.com/3d-models/2021-bmw-m4-competition-d3f07b471d9f4a2c9a2acf79d88a3645) de Ricy (@ngon_3d), descargado del repositorio público [bnbong/aMBiW](https://github.com/bnbong/aMBiW). Cambios: escala, piezas fundidas, materiales, texturas y matrícula.

**Licencia por aclarar antes de publicar:** el archivo y ese repositorio indican CC BY 4.0, pero la página de Sketchfab muestra ahora CC BY-NC y el autor pide uso educativo. Hay que pedirle permiso antes de abrir el juego al público o ganar dinero con él.

`golf.glb` lo genera `tools/build-golf.py` a partir de [2019 Volkswagen Golf R](https://sketchfab.com/3d-models/2019-volkswagen-golf-r-ae63f9a1b236480588bd2e8dcce7b7b2) de Ddiaz Design, descargado del repositorio público [NikolaDackovic/Car-multimedia-VW-Golf-VII](https://github.com/NikolaDackovic/Car-multimedia-VW-Golf-VII). Licencia [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/): citar al autor, sin uso comercial, y `golf.glb` con sus texturas se comparte con esa misma licencia. Cambios: escala, sin motor, piezas fundidas y simplificadas, materiales y texturas.

## Sonido (`snd/`)

Cada coche tiene su banco, hecho con grabaciones reales de [Freesound](https://freesound.org).

### BMW M4: `m4.wav`, `tools/build-sound-m4.py`

| Uso | Grabación | Autor | Licencia |
|---|---|---|---|
| Motor a fondo, en retención y a bajas vueltas | [BMWM3_01](https://freesound.org/people/ikbenraar/sounds/415276/) | ikbenraar | CC BY 4.0 |
| Ralentí y escape | [AUDIO M4 WAV](https://freesound.org/people/Andreabarata/sounds/335345/) | Andreabarata | CC0 |
| Petardazos | [Audi R8 Idling Reving Backfire](https://freesound.org/people/Jonas_Jocys/sounds/457733/) | Jonas_Jocys | CC BY |
| Golpes de escape | [car pass by, afterfire crackle-tune](https://freesound.org/people/klankbeeld/sounds/873008/) | klankbeeld | CC BY 4.0 |

### Volkswagen Golf R: `golf.wav`, `tools/build-sound-golf.py`

Todo, incluidas las ráfagas del cambio DSG, sale de [VW Golf R (Zoom H1, OST Lav)](https://freesound.org/people/EverydaySounds/sounds/268622/) de EverydaySounds, CC0: una vuelta a Kyalami con el micro junto al escape. El cuerpo de los petardazos al soltar gas viene de las mismas grabaciones de Jonas_Jocys y klankbeeld que usa el M4.

Se han recortado, afinado y mezclado. «BMW» y «M4» son marcas de BMW AG, sin relación con este proyecto.

`dodge.glb` lo genera `tools/build-dodge.py` a partir de [Dodge Challenger SRT Hellcat 2015](https://sketchfab.com/3d-models/dodge-challenger-srt-hellcat-2015-94208b77d32a4934afd88f52615fd4b8) de preslav.petkov0606, descargado de la colección pública [Objaverse](https://huggingface.co/datasets/allenai/objaverse). Licencia [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/): citar al autor. Cambios: piezas fundidas y simplificadas, materiales rehechos e interior añadido. Su sonido sale de [Dodge Challenger SRT](https://freesound.org/people/JorisDJN/sounds/760645/) de JorisDJN (CC0); en parado llega a unas 3100 rpm y por encima se extiende por síntesis.
`snd/i30n.*` es el banco del próximo coche (Hyundai i30 N), a falta de modelo: ralentí de loganzsound (Freesound 874840, CC0) y el resto a partir del Golf R.

`gt3rs.glb` lo genera `tools/build-gt3rs.py` a partir de [Porsche 911 GT3](https://sketchfab.com/3d-models/porsche-911-gt3-78d5c47ab2554c2592b7e499179a0792) de ChevroletSS (Objaverse). Licencia [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/): citar al autor. Cambios: piezas fundidas por material, materiales rehechos y rótulos sin textura quitados.
`snd/gt3rs.*` lo genera `tools/build-sound-gt3rs.py` con [vehicle car porsche 911 revving](https://freesound.org/people/jerry.berumen/sounds/772802/) de jerry.berumen (CC BY 4.0) y [porsche 911 carrera s autobahn](https://freesound.org/people/mrpeet/sounds/148780/) de mrpeet (**CC BY-NC: solo uso no comercial**). Por encima de 7450 rpm se extiende por síntesis.

`r8.glb` y `r8_atlas.jpg` los genera `tools/build-r8.py` a partir de [Audi R8 3D model](https://sketchfab.com/3d-models/audi-r8-3d-model-d999506c52cf4313aad5220f4af2da6c) de IPfuentes (Objaverse). Licencia [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/): citar al autor. Cambios: escalado, piezas fundidas y simplificadas, materiales rehechos, interior y frenos añadidos.
`snd/r8.*` lo genera `tools/build-sound-r8.py` con las grabaciones de Freesound 429099 de ikbenraar (Audi R8 en el circuito de Zolder, motor con carga) y 457733 de Jonas_Jocys (Audi R8 en parado: ralentí, retención y petardazos), ambas CC BY.

`supra.glb` y `supra_atlas.jpg` los genera `tools/build-supra.py` a partir de un Supra MK4 de Harsh Wakchaure (rogerharsh_w), aportado por el dueño del proyecto. **Licencia por confirmar antes de abrir el juego a todo el mundo.** Volante a la derecha, como el original.
`snd/supra.*` lo genera `tools/build-sound-supra.py` con [Import car revs on Chassis Dyno with Turbo](https://freesound.org/people/editboy23/sounds/496171/) de editboy23 (CC0): un Supra turbo en banco de potencia. De ahí salen también el silbido del turbo y el soplido de la descarga; la forma en que cae al soltar se ajustó mirando vídeos de otros Supra, sin usar su audio. El «stu-tu-tu» es de otro turbo ([Turbo Spooling and Blow Off](https://freesound.org/people/EwanPenman11/sounds/659544/), EwanPenman11, CC0) y los petardazos contra el corte, los de escape del banco del Golf R (hay que tener `golf.wav` montado antes). Los petardos gordos al soltar son petardazos reales de un coche ([Car backfires](https://freesound.org/people/craigsmith/sounds/675723/), craigsmith, CC0) con la reverberación recortada y el chasquido inicial de richwise (478756, CC0). El ralentí se saca del tramo de 2200 rpm.

`gtr.glb` y `gtr_atlas.jpg` los genera `tools/build-gtr.py` a partir de un Nissan GT-R R35 aportado por el dueño del proyecto. **Autor y licencia por confirmar antes de abrir el juego a todo el mundo.**
`snd/gtr.*` lo genera `tools/build-sound-gtr.py` con [Moscow Raceway GT Race sounds](https://freesound.org/people/Walking.With.Microphones/sounds/556039/) de Walking.With.Microphones (CC0): dos GT-R Nismo GT3 de carreras (coches 14 y 15 de su lista). Real de unas 4600 a 6900 rpm; el ralentí, las bajas vueltas y el sonido al soltar gas son esos mismos trozos bajados de tono. Los petardazos no son de un GT-R: chasquidos de [Car Antilag](https://freesound.org/people/modusmogulus/sounds/797835/) de modusmogulus (CC0) y estallidos de [Supercar rev](https://freesound.org/people/richwise/sounds/478756/) de richwise (CC0), un deportivo que echaba llamas. El fuego de la llamarada es real pero no de un coche: [quemador de globo](https://freesound.org/people/YannSauvin/sounds/778358/) de YannSauvin, [chorros de gas](https://freesound.org/people/craigsmith/sounds/675766/) de craigsmith y [llama de aerosol](https://freesound.org/people/Sadiquecat/sounds/739475/) de Sadiquecat (los tres CC0).

Reducciones: `tools/build-sound-down.py` añade a los bancos del R8 y del Golf golpes de gas reales al bajar de marcha (clave `down`): 429099 (R8 en Zolder) y 268622 (Golf R en Kyalami). Los agudos del R8 y del Golf son esas mismas, subidas de vueltas. El petardeo de detrás sale de las grabaciones que ya usaba cada coche. Hay que ejecutarlo después de `build-sound-<coche>.py`.

`snd/mundo.*` lo genera `tools/build-sound-mundo.py` con grabaciones reales de Freesound, todas CC0: sirena de un [coche de policía que se acerca](https://freesound.org/s/744777/) de Halbwachs, [terraza de bar llena en Barcelona](https://freesound.org/s/830808/) de JORDI77RS, [reloj de campanario de pueblo](https://freesound.org/s/560741/) de Cinetony y [obturador de cámara](https://freesound.org/s/520684/) de Tonik1105.

`snd/voz.*` es la voz del agente del control, **generada por ordenador** con [Qwen3-TTS](https://github.com/QwenLM/Qwen3-TTS) (Apache 2.0). Es una voz inventada a partir de una descripción, no imita a nadie. Las tomas están en `tools/voz/` y las corta `tools/build-voz.py`.
