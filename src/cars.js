// Coches que puede llevar el jugador: modelo, mecánica y colores.
export const CARS = {
  m2: {
    name: 'BMW M2', sub: 'S55 biturbo, 410 CV, propulsión trasera', model: 'm2', cowl: .940, color: '#1766a6',
    colors: [['#1766a6', 'Azul Long Beach'], ['#eef0ef', 'Blanco Alpine'], ['#0c0f14', 'Negro Zafiro'], ['#a9b0b6', 'Plata Hockenheim'], ['#c2410c', 'Naranja Sunset'], ['#8d1016', 'Rojo'], ['#3d454c', 'Gris mineral']],
    phys: { m: 1575, I: [2400, 2700, 600], R: .334, zf: 1.293, zr: -1.40, xw: .80, zo: .147, gears: [4.806, 2.593, 1.701, 1.277, 1, .844, .671], final: 3.462, rev: -4.17, idle: 750, red: 7400, up: 7150, front: 0, eff: .93, shiftT: .09, drag: .46, tc: .075, tcK: 6, grip: 1.07, gx: 1.38, vmax: 77.8, brake: [3100, 1700],
      torque: [[0, 140], [1000, 270], [1700, 430], [2350, 550], [5200, 550], [6250, 466], [7000, 412], [7450, 350], [7700, 0]] },
  },
  sport: {
    name: 'Deportivo', sub: 'Seis cilindros, tracción total', model: 'sport', cowl: .893, color: '#9c1016',
    colors: [['#9c1016', 'Rojo'], ['#1b3a6b', 'Azul'], ['#d8dadd', 'Plata'], ['#101215', 'Negro'], ['#f1f1ee', 'Blanco'], ['#1f4a38', 'Verde'], ['#c56a12', 'Naranja']], phys: {},
  },
};
