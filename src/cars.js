// Coches que puede llevar el jugador: modelo, mecánica y colores.
export const CARS = {
  m4: {
    name: 'BMW M4', sub: 'M4 Competition: S58 biturbo, 510 CV, propulsión trasera', glb: 'm4.glb', snd: 'm4', color: '#1466b8', eye: [.385, 1.145, -.17], pipes: [.31, .42, .32, -2.40],
    screens: [[.385, .922, .742, .08, 0, .30, .115], [-.03, .913, .588, .12, 0, .262, .085]],
    colors: [['#1466b8', 'Azul Portimao'], ['#e3c40a', 'Amarillo São Paulo'], ['#0b2f22', 'Verde Isla de Man'], ['#9b0f14', 'Rojo Toronto'], ['#eef0ef', 'Blanco Alpine'], ['#0a0c10', 'Negro Zafiro'], ['#4b5157', 'Gris Brooklyn']],
    phys: { m: 1800, I: [2850, 3150, 700], R: .344, zf: 1.376, zr: -1.479, xw: .818, zo: .166, gears: [5, 3.2, 2.143, 1.72, 1.313, 1, .823, .64], final: 3.154, rev: -3.478, idle: 700, red: 7200, up: 7000, front: 0, eff: .92, shiftT: .1, drag: .47, tc: .13, tcK: 3, grip: 1.09, gx: 1.8, vmax: 80.2, brake: [3700, 2000],
      torque: [[0, 160], [1000, 320], [1900, 500], [2750, 650], [5500, 650], [6250, 573], [7000, 490], [7250, 420], [7500, 0]] },
  },
  // Golf R 7.5. Con `off` no sale en el menú: falta su modelo 3D (assets/car/golf.glb).
  golf: {
    off: true, name: 'VW Golf R', sub: 'Golf R: 2.0 turbo, 310 CV, 4Motion y cambio DSG', glb: 'golf.glb', snd: 'golf', color: '#1257c4', eye: [.37, 1.2, -.05], pipes: [.44, .56, .30, -2.12],
    colors: [['#1257c4', 'Azul Lapiz'], ['#eceeed', 'Blanco Puro'], ['#0b0c0f', 'Negro Perla'], ['#6b7075', 'Gris Indio'], ['#a50f16', 'Rojo Tornado'], ['#b9bdc0', 'Plata Reflex']],
    phys: { m: 1510, I: [2250, 2450, 560], R: .324, zf: 1.13, zr: -1.5, xw: .765, zo: 0, gears: [3.45, 2.19, 1.45, 1.08, .86, .7, .575], final: 4.2, rev: -3.6, idle: 800, red: 6800, up: 6600, front: .5, eff: .9, shiftT: .09, drag: .43, tc: .13, tcK: 3, grip: 1.03, gx: 1, vmax: 69.6, brake: [3000, 1500],
      torque: [[0, 120], [1000, 200], [1500, 300], [2000, 400], [5400, 400], [6200, 350], [6800, 310], [7200, 0]] },
  },
};
