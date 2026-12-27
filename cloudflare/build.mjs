// Copia a dist/ solo lo que necesita el juego.
import { cpSync, rmSync } from 'node:fs';
const R = new URL('../', import.meta.url).pathname; rmSync(R + 'dist', { recursive: true, force: true });
for (const f of ['index.html', 'styles.css', 'src', 'vendor', 'assets/car', 'assets/map', 'assets/snd', 'assets/tex']) cpSync(R + f, R + 'dist/' + f, { recursive: true });
