// Coches que puede llevar el jugador: modelo, mecánica y colores.
export const CARS = {
  m4: {
    name: 'BMW M4', sub: 'M4 Competition: S58 biturbo, 510 CV, propulsión trasera', glb: 'm4.glb', snd: 'm4', pops: 2.2, vol: 1.12, color: '#1466b8', eye: [.385, 1.145, -.17], pipes: [.31, .42, .32, -2.40],
    screens: [[.385, .922, .742, .08, 0, .30, .115], [-.03, .913, .588, .12, 0, .262, .085]],
    colors: [['#1466b8', 'Azul Portimao'], ['#e3c40a', 'Amarillo São Paulo'], ['#0b2f22', 'Verde Isla de Man'], ['#9b0f14', 'Rojo Toronto'], ['#eef0ef', 'Blanco Alpine'], ['#0a0c10', 'Negro Zafiro'], ['#4b5157', 'Gris Brooklyn']],
    phys: { m: 1800, I: [2850, 3150, 700], R: .344, zf: 1.376, zr: -1.479, xw: .818, zo: .166, gears: [5, 3.2, 2.143, 1.72, 1.313, 1, .823, .64], final: 3.154, rev: -3.478, idle: 700, red: 7200, up: 7000, front: 0, eff: .92, shiftT: .1, drag: .47, tc: .13, tcK: 3, grip: 1.09, gx: 1.8, vmax: 80.2, brake: [3700, 2000],
      torque: [[0, 160], [1000, 320], [1900, 500], [2750, 650], [5500, 650], [6250, 573], [7000, 490], [7250, 420], [7500, 0]] },
  },
  golf: {
    name: 'VW Golf R', sub: 'Golf R: 2.0 turbo, 310 CV, 4Motion y cambio DSG', glb: 'golf.glb', snd: 'golf', pops: 2.4, color: '#1257c4', eye: [.35, 1.17, -.07], pipes: [.5, .65, .27, -2.1],
    screens: [[.352, .888, .575, -.125, 0, .28, .104], [-.013, .8115, .4465, -.417, -.135, .236, .126]],
    colors: [['#1257c4', 'Azul Lapiz'], ['#eceeed', 'Blanco Puro'], ['#0b0c0f', 'Negro Perla'], ['#6b7075', 'Gris Indio'], ['#a50f16', 'Rojo Tornado'], ['#b9bdc0', 'Plata Reflex']],
    phys: { crackle: 1.7, m: 1510, I: [2250, 2450, 560], R: .3204, zf: 1.17, zr: -1.4627, xw: .779, zo: .0937, gears: [3.45, 2.19, 1.45, 1.08, .86, .7, .575], final: 4.2, rev: -3.6, idle: 800, red: 6800, up: 6600, front: .5, eff: .9, shiftT: .09, drag: .43, tc: .13, tcK: 3, grip: 1.03, gx: 1, vmax: 69.6, brake: [3000, 1500],
      torque: [[0, 120], [1000, 200], [1500, 300], [2000, 400], [5400, 400], [6200, 350], [6800, 310], [7200, 0]] },
  },
  dodge: {
    name: 'Dodge SRT', sub: 'Challenger SRT Hellcat: V8 6.2 con compresor, 717 CV, propulsión trasera', glb: 'dodge.glb', snd: 'dodge', vol: 1.38, color: '#b30d10', eye: [.4, 1.2, -.1], pipes: [.5, .6, .33, -2.4], cabin: [1.08, .08, 0],
    colors: [['#b30d10', 'Rojo TorRed'], ['#4b1c86', 'Morado Plum Crazy'], ['#e06a0c', 'Naranja Go Mango'], ['#0b0c0e', 'Negro Pitch'], ['#5c6166', 'Gris Destroyer'], ['#e9ebea', 'Blanco Knuckle'], ['#1d4fa8', 'Azul B5'], ['#5fae1b', 'Verde Sublime']],
    phys: { crackle: 0, m: 2020, I: [3500, 3850, 820], R: .36, zf: 1.35, zr: -1.6, xw: .787, zo: .186, gears: [4.71, 3.14, 2.1, 1.67, 1.29, 1, .84, .67], final: 2.7, rev: -3.3, idle: 780, red: 6200, up: 6000, front: 0, eff: .9, shiftT: .4, glide: .5, drag: .5, tc: .13, tcK: 3, grip: 1.07, gx: 2.05, vmax: 88.9, brake: [4100, 2100],
      torque: [[0, 200], [1000, 480], [2000, 690], [3000, 800], [4800, 881], [5500, 860], [6000, 840], [6400, 760], [6700, 0]] },
  },
  gt3rs: {
    name: 'Porsche GT3 RS', sub: '911 GT3 RS: bóxer 4.0 atmosférico, 500 CV a 8250 rpm, motor detrás y cambio PDK', glb: 'gt3rs.glb', snd: 'gt3rs', vol: 1.36, color: '#e2560a', eye: [.335, 1.07, -.17], pipes: [.05, .12, .3, -2.25],
    screens: [[.335, .838, .462, .3, 0, .25, .115], [0, .727, .392, .3, 0, .155, .088]],
    colors: [['#e2560a', 'Naranja Lava'], ['#eceeec', 'Blanco'], ['#4d1a78', 'Ultravioleta'], ['#5cb816', 'Verde Lagarto'], ['#0d4fb0', 'Azul Zafiro'], ['#c0101a', 'Rojo Guardia'], ['#0b0c0e', 'Negro'], ['#8d9398', 'Plata GT']],
    phys: { crackle: 0, m: 1500, I: [2150, 2350, 560], R: .3461, zf: 1.42, zr: -1.03, xw: .768, zo: -.179, gears: [3.75, 2.38, 1.72, 1.34, 1.11, .96, .84], final: 4.19, rev: -3.42, idle: 700, red: 8800, up: 8600, front: 0, eff: .93, shiftT: .06, lc: 3500, down: 8100, open: 7000, drag: .42, tc: .13, tcK: 3, grip: 1.12, gx: 1.5, vmax: 86.1, brake: [3500, 2400],
      torque: [[0, 120], [1000, 230], [2500, 340], [4000, 400], [5000, 430], [6250, 460], [7500, 440], [8250, 425], [8800, 380], [9100, 0]] },
  },
  r8: {
    name: 'Audi R8 V10', sub: 'R8 V10: 5.2 atmosférico, 525 CV a 8000 rpm, motor central, quattro y cambio S tronic', glb: 'r8.glb', snd: 'r8', pops: 1.8, vol: 1.3, color: '#a3121a', eye: [.36, 1.03, -.12], pipes: [.55, .7, .35, -2.15], cabin: [1, -.17, 0],
    colors: [['#a3121a', 'Rojo Brillante'], ['#eceeee', 'Blanco Ibis'], ['#0c0d10', 'Negro Phantom'], ['#9aa0a5', 'Plata Hielo'], ['#4a4f55', 'Gris Daytona'], ['#12409c', 'Azul Sepang'], ['#d9a80f', 'Amarillo Imola'], ['#c8500e', 'Naranja Samoa']],
    phys: { crackle: 1.25, m: 1700, I: [2350, 2550, 600], R: .3213, zf: 1.2018, zr: -1.4582, xw: .7982, zo: 0, gears: [3.9, 2.6, 1.9, 1.48, 1.2, 1, .84], final: 3.7, rev: -3.5, idle: 805, red: 8600, up: 8450, front: .3, eff: .85, shiftT: .1, lc: 1700, down: 7300, drag: .44, tc: .13, tcK: 3, grip: 1.09, gx: 1.1, vmax: 87.8, brake: [3700, 2300],
      torque: [[0, 150], [1000, 300], [2000, 390], [3500, 450], [5000, 500], [6500, 530], [7500, 490], [8000, 461], [8600, 415], [8900, 0]] },
  },
};
// Siguiente coche: pasa a CARS cuando esté su modelo (assets/car/i30n.glb). Ejes, ojo, escapes y colores se ajustan con él.
export const NEXT = {
  i30n: {
    name: 'Hyundai i30 N', sub: 'i30 N Performance: 2.0 turbo, 275 CV, tracción delantera con autoblocante', glb: 'i30n.glb', snd: 'i30n', pops: 2.4, color: '#7fb2d9',
    phys: { crackle: 1.9, m: 1480, I: [2200, 2400, 550], R: .3236, zf: 1.12, zr: -1.53, xw: .78, zo: 0, gears: [3.4, 2.1, 1.47, 1.1, .87, .72], final: 4.05, rev: -3.6, idle: 890, red: 6700, up: 6500, front: 1, eff: .92, shiftT: .12, drag: .43, tc: .13, tcK: 3, grip: 1.03, gx: 1, gf: 1.2, vmax: 69.5, brake: [3100, 1350],
      torque: [[0, 120], [1000, 200], [1450, 340], [1800, 372], [4700, 372], [6000, 326], [6700, 280], [7100, 0]] },
  },
};
