// Coches que puede llevar el jugador: modelo, mecánica y colores.
export const CARS = {
  m4: {
    name: 'BMW M4', sub: 'M4 Competition: S58 biturbo, 510 CV, propulsión trasera', glb: 'm4.glb', color: '#1466b8', eye: [.385, 1.145, -.17], pipes: [.31, .42, .32, -2.40],
    screens: [[.385, .922, .742, .08, 0, .30, .115], [-.03, .913, .588, .12, 0, .262, .085]],
    colors: [['#1466b8', 'Azul Portimao'], ['#e3c40a', 'Amarillo São Paulo'], ['#0b2f22', 'Verde Isla de Man'], ['#9b0f14', 'Rojo Toronto'], ['#eef0ef', 'Blanco Alpine'], ['#0a0c10', 'Negro Zafiro'], ['#4b5157', 'Gris Brooklyn']],
    phys: { m: 1800, I: [2850, 3150, 700], R: .344, zf: 1.376, zr: -1.479, xw: .818, zo: .166, gears: [5, 3.2, 2.143, 1.72, 1.313, 1, .823, .64], final: 3.154, rev: -3.478, idle: 700, red: 7200, up: 7000, front: 0, eff: .92, shiftT: .1, drag: .47, tc: .13, tcK: 3, grip: 1.09, gx: 1.8, vmax: 80.2, brake: [3700, 2000],
      torque: [[0, 160], [1000, 320], [1900, 500], [2750, 650], [5500, 650], [6250, 573], [7000, 490], [7250, 420], [7500, 0]] },
  },
  m2: {
    name: 'BMW M2', sub: 'S55 biturbo, 410 CV, propulsión trasera', model: 'm2', cowl: .940, eye: [.37, 1.15, -.12], pipes: [.405, .525, .262, -2.29], color: '#1766a6',
    colors: [['#1766a6', 'Azul Long Beach'], ['#eef0ef', 'Blanco Alpine'], ['#0c0f14', 'Negro Zafiro'], ['#a9b0b6', 'Plata Hockenheim'], ['#c2410c', 'Naranja Sunset'], ['#8d1016', 'Rojo'], ['#3d454c', 'Gris mineral']],
    phys: { m: 1575, I: [2400, 2700, 600], R: .334, zf: 1.293, zr: -1.40, xw: .80, zo: .147, gears: [4.806, 2.593, 1.701, 1.277, 1, .844, .671], final: 3.462, rev: -4.17, idle: 750, red: 7400, up: 7150, front: 0, eff: .93, shiftT: .09, drag: .46, tc: .075, tcK: 6, grip: 1.07, gx: 1.38, vmax: 77.8, brake: [3100, 1700],
      torque: [[0, 140], [1000, 270], [1700, 430], [2350, 550], [5200, 550], [6250, 466], [7000, 412], [7450, 350], [7700, 0]] },
  },
  sport: {
    name: 'Deportivo', sub: 'Seis cilindros, tracción total', model: 'sport', cowl: .893, eye: [.37, 1.15, -.12], pipes: [.43, .56, .32, -2.33], color: '#9c1016',
    colors: [['#9c1016', 'Rojo'], ['#1b3a6b', 'Azul'], ['#d8dadd', 'Plata'], ['#101215', 'Negro'], ['#f1f1ee', 'Blanco'], ['#1f4a38', 'Verde'], ['#c56a12', 'Naranja']], phys: {},
  },
};
