import { calcular, delDia, parseFecha, rangoPorDefecto, isoDia, clasificarUpsell, porFranja, franjaDe, sumaDiaria, clasificarSA, clasificarTO } from './calc.js';
import { leerColumnasXlsx } from './xlsxstream.js';

const $ = (id) => document.getElementById(id);
const fmt = (n, d = 0) => Number(n).toLocaleString('es-ES', { maximumFractionDigits: d, minimumFractionDigits: d });
const pct = (a, b) => (b ? fmt((100 * a) / b, 1) + ' %' : '–');

let bbdd = null; // {mes, campanas: {nombre: [ids]}}
let carga = null;
let resultados = {};
let cacheComp = {};
let ultimo = null;
// Informe activo: '' = principal, 'sa' = Second Attempt (sus propias BBDD, mismos commlogs).
// Dos dashboards con datos separados: Winback (/) y Upsell (/upsell), cada uno con sus
// propias BBDD y commlogs. Dentro de cada uno, cada pestaña es un informe (PROG).
const ESP = location.pathname.replace(/\/+$/, '') === '/upsell' ? 'up' : '';
const progDeHash = () => (ESP === 'up' ? 'ven' : ({ '#sa': 'sa', '#to': 'to' })[location.hash] || '');
let PROG = progDeHash();
const conEsp = (qs) => [qs, ESP && 'esp=' + ESP].filter(Boolean).join('&');
const urlBbdd = (qs = '', prog = PROG) => { const q = conEsp([qs, prog && 'prog=' + prog].filter(Boolean).join('&')); return '/api/bbdd' + (q ? '?' + q : ''); };
const urlLogs = (qs = '', esp = ESP) => { const q = [qs, esp && 'esp=' + esp].filter(Boolean).join('&'); return '/api/commlogs' + (q ? '?' + q : ''); };
const kp = (k) => (PROG ? k + '.' + PROG : k); // claves de localStorage por informe

// ---------- utilidades ----------
function store(k, v) { try { localStorage.setItem('vueltas.' + k, v); } catch {} }
function load(k) { try { return localStorage.getItem('vueltas.' + k) || ''; } catch { return ''; } }

const normCol = (c) => String(c ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
const esCabeceraLogs = (fila) => {
  const n = fila.map(normCol);
  return n.some((c) => c === 'insno' || c.endsWith('insno')) && n.some((c) => c === 'key4' || c.endsWith('key4'));
};

async function leerFichero(file) {
  const buf = await file.arrayBuffer();
  const cab = new Uint8Array(buf.slice(0, 4));
  // Un .xlsx normal es un ZIP (PK). Si empieza por D0 CF 11 E0 está cifrado
  // (etiqueta de confidencialidad / contraseña) y no se puede leer en el navegador.
  if (/\.xlsx$/i.test(file.name) && cab[0] === 0xd0 && cab[1] === 0xcf) {
    throw new Error('el Excel está protegido (etiqueta de confidencialidad o contraseña). Ábrelo y guárdalo como CSV, o quita la protección, y súbelo de nuevo');
  }
  // En CSV se leen las celdas como texto: SheetJS interpretaría dd/mm/aaaa como mm/dd/aaaa.
  const csv = /\.(csv|txt)$/i.test(file.name);
  const wb = XLSX.read(buf, { cellDates: true, dense: true, raw: csv });
  // El libro de commlogs puede tener varias pestañas: se usa la que tiene las columnas
  // ins_no y key4 (la Query), mirando las primeras filas por si la cabecera no está en la 1.
  const nombres = [...wb.SheetNames].sort((a, b) => /query/i.test(b) - /query/i.test(a));
  const vistas = [];
  for (const nombre of nombres) {
    const ws = wb.Sheets[nombre];
    if (!ws || !ws['!ref']) { vistas.push(`${nombre} (vacía)`); continue; }
    const primeras = XLSX.utils.sheet_to_json(ws, { header: 1, defval: '', raw: true, blankrows: true }).slice(0, 30);
    const fila = primeras.findIndex(esCabeceraLogs);
    if (fila >= 0) {
      const rango = XLSX.utils.decode_range(ws['!ref']);
      rango.s.r += fila;
      return XLSX.utils.sheet_to_json(ws, { defval: '', raw: true, range: rango });
    }
    const cabecera = primeras.find((r) => r.some((c) => String(c).trim())) || [];
    vistas.push(`${nombre} (${cabecera.slice(0, 6).map((c) => String(c).trim()).join(', ') || 'sin datos'}${cabecera.length > 6 ? '…' : ''})`);
  }
  // Para la BBDD u otros ficheros: primera pestaña tal cual.
  const filas = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { defval: '', raw: true });
  filas.pestanasVistas = vistas;
  return filas;
}

const P_ID = [/^ins_no$/i, /^insno$/i, /insno$/i, /^numero_de_instalacion$/i, /^id[_ ]?inst/i, /instalaci/i, /installation/i, /^inst/i, /^id$/i];
const P_FECHA = [/^fecha$/i, /fecha/i, /date/i, /creat/i];
const P_KEY4 = [/^key4$/i, /key4$/i];

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function actualizarBoton() {
  $('btnCalc').disabled = !bbdd;
}

// ---------- BBDD fijas (guardadas en Cloudflare) ----------
async function api(path, opts) {
  const res = await fetch(path, opts);
  if (res.status === 401) { location.reload(); throw new Error('Sesión caducada'); }
  if (!res.ok) throw new Error(`${res.status}: ${await res.text()}`);
  return res.json();
}

const nombreMes = (m) => {
  const [y, mm] = m.split('-').map(Number);
  return new Date(y, mm - 1, 1).toLocaleDateString('es-ES', { month: 'long', year: 'numeric' });
};

// Una BBDD se identifica por AAAA-MM o AAAA-MM-sufijo (BBDD extra de un mes, p. ej.
// una segmentación). Puede tener nombre propio y una fecha "desde" para los commlogs.
let indiceBbdd = {};
const mesBase = (id) => id.slice(0, 7);

// Campañas que salen de otra durante unos tramos: las instalaciones que están en las dos cuentan para «camp»
// dentro de los tramos [de, a) y para «de» fuera de ellos. Noviembre 2026: «Tmk 400» (sin OPC) se empezó el
// jueves 05/11 a las 15:00 con instalaciones de «TMK» sin contactar o sin tratar, y el martes 10/11 desde
// las 16:00 todo se volvió a emitir por TMK (93, con OPC).
const CORTES = [{ mes: '2026-11', camp: 'Tmk 400', de: 'TMK', tramos: [['2026-11-05 15:00', '2026-11-10 16:00']] }];
// [desdePorId, fueraPorId, grupos] para calcular() de un conjunto de campañas de la BBDD (incluye la carga de
// TakeOver). En TakeOver las campañas de Cesión solo cuentan commlogs de Cesión (key2 R_LEA007 / R_SEG007) y las de
// Referido, de Referido (R_LEA008 / R_SEG008); juntas, los dos.
const grupoTO = (c) => (/^\s*CESI[OÓ]N/i.test(c) ? 'cesion' : /^\s*REFERIDO/i.test(c) ? 'referido' : '');
function ventanas(bb, nombres) {
  // Una fecha de carga absurda (celda vacía leída como 1899) no limita nada.
  const desde = Object.fromEntries(Object.entries(bb.cargas || {}).filter(([, d]) => d >= '2000')), fuera = {};
  const gr = PROG === 'to' ? new Set(nombres.map(grupoTO).filter(Boolean)) : null;
  for (const k of CORTES) {
    if (mesBase(bb.mes || '') !== k.mes || !bb.campanas[k.camp] || !bb.campanas[k.de]) continue;
    const conNueva = nombres.includes(k.camp), conVieja = nombres.includes(k.de);
    if (conNueva === conVieja) continue; // las dos juntas: cuentan todos sus commlogs
    const ambas = new Set(bb.campanas[k.de]);
    // La nueva: fuera todo lo que no está en sus tramos. La vieja: fuera sus tramos.
    const huecos = [];
    let ini = '';
    for (const [de, a] of k.tramos) { huecos.push([ini, de]); ini = a; }
    huecos.push([ini, '']);
    const f = conNueva ? huecos : k.tramos;
    for (const id of bb.campanas[k.camp]) if (conNueva || ambas.has(id)) fuera[id] = f;
  }
  return [desde, fuera, gr && gr.size ? gr : undefined];
}
// Campañas de la BBDD que forman una entrada de campanasComp (una campaña o un grupo «juntas»).
function nombresDe(bb, etiqueta, ids) {
  if (bb.campanas[etiqueta]) return [etiqueta];
  const s = new Set(ids);
  return Object.keys(bb.campanas).filter((c) => bb.campanas[c].every((id) => s.has(id)));
}
const nombreBbdd = (id) => indiceBbdd[id]?.nombre || nombreMes(mesBase(id));
const ayerIso = () => { const d = new Date(); d.setDate(d.getDate() - 1); return isoDia(d); };
function rangoBbdd(id, hoy) {
  // TakeOver (hastaHoy): desde el día 1 del mes de carga hasta ayer, sin cortar a fin de mes;
  // además cada instalación solo cuenta desde su propio día de carga (bbdd.cargas).
  const d0 = indiceBbdd[id]?.desde >= sumarDias(mesBase(id) + '-01', -62) ? indiceBbdd[id].desde : '';
  if (indiceBbdd[id]?.hastaHoy) return { desde: d0 || mesBase(id) + '-01', hasta: ayerIso() };
  const r = rangoPorDefecto(mesBase(id), hoy);
  const desde = d0;
  if (desde) r.desde = desde;
  return r;
}
const finMesBbdd = (id) => (indiceBbdd[id]?.hastaHoy ? ayerIso() : rangoPorDefecto(mesBase(id), new Date(2999, 0, 1)).hasta);

async function cargarIndice(preferido) {
  try {
    const idx = await api(urlBbdd());
    if (!idx.length) {
      $('mes').innerHTML = '';
      $('stBbdd').textContent = 'Sin BBDD guardadas';
      return;
    }
    indiceBbdd = Object.fromEntries(idx.map((i) => [i.mes, i]));
    $('mes').innerHTML = idx.map((i) => `<option value="${i.mes}">${escapeHtml(nombreBbdd(i.mes))}</option>`).join('');
    // En Upsell no se ve el selector de BBDD: siempre la más reciente (cada día usa además la de su mes).
    const sel = ESP === 'up' ? '' : preferido || load(kp('mes'));
    $('mes').value = idx.some((i) => i.mes === sel) ? sel : idx[idx.length - 1].mes;
    await cambiarMes();
  } catch (err) {
    $('stBbdd').textContent = 'Error cargando BBDD: ' + err.message;
  }
}

async function cambiarMes() {
  const mes = $('mes').value;
  store(kp('mes'), mes);
  aplicarRango();
  $('stBbdd').textContent = 'Cargando BBDD…';
  bbdd = normBb(await api(urlBbdd('mes=' + encodeURIComponent(mes))));
  const camps = Object.keys(bbdd.campanas);
  $('campana').innerHTML = camps.map((c) => `<option>${escapeHtml(c)}</option>`).join('');
  if (camps.includes(load(kp('campana')))) $('campana').value = load(kp('campana'));
  const tot = camps.reduce((a, c) => a + bbdd.campanas[c].length, 0);
  $('stBbdd').textContent = `BBDD ${nombreBbdd(mes)}: ${fmt(tot)} instalaciones en ${camps.length} campañas`;
  actualizarBoton();
  await logsListos;
  recalcular();
}
$('mes').addEventListener('change', () => cambiarMes().catch((e) => ($('stBbdd').textContent = 'Error: ' + e.message)));
$('campana').addEventListener('change', () => {
  store(kp('campana'), $('campana').value);
  if (resultados[$('campana').value]) pintarCampana();
});

const MESES = { enero: 1, febrero: 2, marzo: 3, abril: 4, mayo: 5, junio: 6, julio: 7, agosto: 8,
  septiembre: 9, setiembre: 9, octubre: 10, noviembre: 11, diciembre: 12 };
// Mes a partir del nombre del fichero. Tolera abreviaturas y erratas ("NOVIEMBE", "Sept")
// porque basta con las 3 primeras letras, y si no hay año toma el más cercano a hoy.
const ABREV = { ene: 1, feb: 2, mar: 3, abr: 4, may: 5, jun: 6, jul: 7, ago: 8, sep: 9, set: 9, oct: 10, nov: 11, dic: 12 };
function mesDeNombre(nombre) {
  const m = nombre.match(/(?:^|[^a-záéíóúñ])(ene|feb|mar|abr|may|jun|jul|ago|sep|set|oct|nov|dic)[a-záéíóúñ]*[ _-]?(\d{2,4})?/i);
  if (!m) return '';
  const mes = ABREV[m[1].toLowerCase()];
  let anyo = m[2] && m[2].length !== 3 ? m[2] : (nombre.match(/20\d{2}/) || [''])[0];
  if (!anyo) {
    // Sin año: el del mes más cercano a hoy (en octubre, "noviembre" es este año y "enero" el siguiente).
    const hoy = new Date(), y0 = hoy.getFullYear();
    anyo = [y0 - 1, y0, y0 + 1].reduce((best, y) =>
      Math.abs(new Date(y, mes - 1, 15) - hoy) < Math.abs(new Date(best, mes - 1, 15) - hoy) ? y : best, y0);
  }
  const y = +anyo < 100 ? 2000 + +anyo : +anyo;
  return `${y}-${String(mes).padStart(2, '0')}`;
}

// Second Attempt: solo estas hojas, cada una con su columna de instalación.
// Pestañas de Second Attempt y su columna de instalación ('' = se busca sola).
const HOJAS_SA = { 'BBDD WELCOME': 'INS_NO', CLOSED: 'Installation Original', 'NO ACEPTAS': 'Numero_de_Instalacion', 'BBDD PROSPECTOS MES': 'Old Inst', 'BBDD_PROSP_NO TOCAR': '' };
const normHoja = (n) => String(n).trim().toUpperCase().replace(/[\s_]+/g, ' ');
const hojaSa = (n) => Object.keys(HOJAS_SA).find((h) => normHoja(h) === normHoja(n));
function colSa(nombre, cols) {
  const fija = HOJAS_SA[hojaSa(nombre)];
  const conocidas = Object.values(HOJAS_SA).filter(Boolean);
  return (fija && cols.find((c) => c.trim() === fija)) ||
    cols.find((c) => conocidas.some((k) => normCol(k) === normCol(c))) ||
    cols.find((c) => P_ID.some((p) => p.test(c.trim())));
}

// Lee las pestañas del Excel: cada pestaña es una campaña.
$('progCarga').addEventListener('change', () => $('fBbdd').files[0] && $('fBbdd').dispatchEvent(new Event('change')));
// TakeOver: un único Excel acumulado; se separa por mes de Fecha_Carga y se guarda
// la fecha de carga de cada instalación (Ins_no_padre), desde la que cuentan sus commlogs.
let cargaTO = null;
// Excel de avisos de TakeOver (pestañas BENEFINA, BENEFIOK y BBDD TAKOS VACÍA): una BBDD con
//   Cesión · BENEFINA (Ins No, desde Fecha apertura), Cesión · BBDD TAKOS VACÍA (Ins_no_padre, desde Fecha_Carga),
//   Cesión (BENEFINA + TAKOS VACÍA) y Referido · BENEFIOK (Ins No, desde Fecha apertura).
// Cada instalación cuenta desde su fecha (si está en varias pestañas, la primera).
const TO_AVISOS = [
  { hoja: /^\s*BENEFINA\s*$/i, camp: 'Cesión · BENEFINA', id: 'insno', fecha: 'fechaapertura' },
  { hoja: /^\s*BBDD\s*TAKOS/i, camp: 'Cesión · BBDD TAKOS VACÍA', id: 'insnopadre', id2: 'insno', fecha: 'fechacarga' },
  { hoja: /^\s*BENEFIOK\s*$/i, camp: 'Referido · BENEFIOK', id: 'insno', fecha: 'fechaapertura' },
];
const TO_CESION = 'Cesión (BENEFINA + TAKOS VACÍA)';
// Duplicados: una instalación de TAKOS VACÍA que también está en BENEFINA o en BENEFIOK cuenta solo en esa
// (no en VACÍA), y «Cesión» juntas = BENEFINA + VACÍA sin esos duplicados. Vale para Sets (al leer el Excel)
// y para arrays (BBDD ya guardadas, que se ajustan al cargarlas).
function dedupTO(campanas) {
  const [NA, VA, OK] = TO_AVISOS.map((a) => campanas[a.camp]);
  if (!VA || (!NA && !OK)) return campanas;
  const otras = new Set([...(NA || []), ...(OK || [])].map((x) => String(x).trim().replace(/^0+/, '')));
  const limpia = [...VA].filter((x) => !otras.has(String(x).trim().replace(/^0+/, '')));
  campanas[TO_AVISOS[1].camp] = VA instanceof Set ? new Set(limpia) : limpia;
  if (NA) campanas[TO_CESION] = VA instanceof Set ? new Set([...NA, ...limpia]) : [...new Set([...NA, ...limpia])];
  return campanas;
}
const normBb = (bb) => { if (PROG === 'to' && bb?.campanas) dedupTO(bb.campanas); return bb; };
function leerAvisosTO(wb, nombreFichero) {
  const campanas = {}, cargas = {}, info = [];
  let min = '', max = '';
  for (const a of TO_AVISOS) {
    const hoja = wb.SheetNames.find((n) => a.hoja.test(n));
    if (!hoja) continue;
    const rows = XLSX.utils.sheet_to_json(wb.Sheets[hoja], { defval: '', raw: true });
    const cols = Object.keys(rows[0] || {});
    const ci = cols.find((c) => normCol(c) === a.id), cf = cols.find((c) => normCol(c) === a.fecha);
    const ci2 = a.id2 && cols.find((c) => normCol(c) === a.id2);   // sin Ins_no_padre, el Ins_no
    if (!ci || !cf) throw new Error(`en la pestaña ${hoja} no encuentro las columnas de instalación y fecha`);
    const ids = new Set();
    let filas = 0, sinFecha = 0;
    for (const r of rows) {
      const limpio = (v) => String(v ?? '').replace(/\u00a0/g, '').trim().replace(/\.0+$/, '');
      const id = limpio(r[ci]) || (ci2 ? limpio(r[ci2]) : ''), d = parseFecha(r[cf]);
      if (!id) continue;
      filas++;
      ids.add(id);   // sin fecha también entra: cuenta desde el inicio de la BBDD
      if (!d || d.getFullYear() < 2000) { sinFecha++; continue; } // fecha vacía (Excel la da como 30/12/1899)
      const dia = isoDia(d);
      if (!cargas[id] || dia < cargas[id]) cargas[id] = dia;
      if (!min || dia < min) min = dia;
      if (dia > max) max = dia;
    }
    campanas[a.camp] = ids;
    info.push(`${hoja}: ${fmt(filas)} filas, ${fmt(ids.size)} instalaciones${filas > ids.size ? ` (${fmt(filas - ids.size)} repetidas)` : ''}${sinFecha ? `, ${fmt(sinFecha)} sin fecha` : ''}`);
  }
  if (!Object.keys(campanas).length) return null;
  if (campanas[TO_AVISOS[0].camp] && campanas[TO_AVISOS[1].camp]) {
    campanas[TO_CESION] = new Set([...campanas[TO_AVISOS[0].camp], ...campanas[TO_AVISOS[1].camp]]);
  }
  dedupTO(campanas);
  // Mes de la BBDD: el del nombre del fichero (AvisosOctubre…) o el de la última fecha.
  const mes = mesDeNombre(String(nombreFichero).replace(/avisos/i, ' ')) || max.slice(0, 7);
  const todas = new Set(Object.values(campanas).flatMap((x) => [...x]));
  return { [mes]: { ids: todas, cargas, desde: min, nombre: `${nombreMes(mes)} (avisos ${fDia(min).slice(0, 5)}–${fDia(max).slice(0, 5)})`,
    campanas: Object.fromEntries(Object.entries(campanas).map(([c, x]) => [c, [...x]])),
    info: info.join(' · ') + ` · ${fmt([...(campanas[TO_AVISOS[1].camp] || [])].length)} de TAKOS VACÍA tras quitar las que están en BENEFINA o BENEFIOK` } };
}
async function leerTakeOver(f) {
  const wb = XLSX.read(await f.arrayBuffer(), { dense: true, cellDates: true });
  const avisos = leerAvisosTO(wb, f.name);
  if (avisos) return avisos;
  for (const nombre of wb.SheetNames) {
    const rows = XLSX.utils.sheet_to_json(wb.Sheets[nombre], { defval: '', raw: true });
    const cols = Object.keys(rows[0] || {});
    const ci = cols.find((c) => normCol(c) === 'insnopadre'), cf = cols.find((c) => normCol(c) === 'fechacarga');
    if (!ci || !cf) continue;
    const porMes = {};
    for (const r of rows) {
      const id = String(r[ci] ?? '').trim().replace(/\.0+$/, ''), d = parseFecha(r[cf]);
      if (!id || !d || d.getFullYear() < 2000) continue; // fecha vacía (Excel la da como 30/12/1899)
      const dia = isoDia(d), m = (porMes[dia.slice(0, 7)] ||= { ids: new Set(), cargas: {} });
      m.ids.add(id);
      if (!m.cargas[id] || dia < m.cargas[id]) m.cargas[id] = dia; // primera carga del mes
    }
    return porMes;
  }
  throw new Error('no encuentro las pestañas BENEFINA / BENEFIOK / BBDD TAKOS VACÍA ni las columnas Ins_no_padre y Fecha_Carga');
}

$('fBbdd').addEventListener('change', async (e) => {
  const f = e.target.files[0];
  const sa = $('progCarga').value === 'sa';
  const ven = $('progCarga').value === 'ven';
  cargaTO = null;
  if (f && $('progCarga').value === 'to') {
    carga = null;
    $('btnGuardar').disabled = true;
    $('stCarga').textContent = 'Leyendo…';
    try {
      cargaTO = await leerTakeOver(f);
      $('stCarga').textContent = (Object.values(cargaTO).some((x) => x.campanas)
        ? `Sustituirá la BBDD de TakeOver de ${Object.keys(cargaTO).map(nombreMes).join(', ')} (los demás meses se quedan): `
        : 'Sustituirá todo TakeOver con una BBDD por mes de carga: ') +
        Object.entries(cargaTO).sort().map(([m, x]) => `${x.nombre || nombreMes(m)} ${x.campanas
          ? Object.entries(x.campanas).map(([c, v]) => `${c} ${fmt(v.length)}`).join(', ') + (x.info ? ` (${x.info})` : '') : fmt(x.ids.size)}`).join(' · ');
      $('btnGuardar').disabled = false;
    } catch (err) {
      $('stCarga').textContent = 'Error leyendo el fichero: ' + err.message;
    }
    return;
  }
  carga = null;
  $('btnGuardar').disabled = true;
  if (!f) return;
  $('stCarga').textContent = 'Leyendo…';
  try {
    const buf = await f.arrayBuffer();
    // Second Attempt: sus 4 hojas. Upsell Vencimiento: solo la hoja "BBDD VENCIMIENTO".
    const todas = sa || ven ? XLSX.read(buf, { bookSheets: true }).SheetNames : null;
    const nombresSa = sa ? todas.filter((n) => hojaSa(n)) : ven ? todas.filter((n) => /vencimiento/i.test(n)) : null;
    if (sa && !nombresSa.length) throw new Error(`no encuentro ninguna de las hojas ${Object.keys(HOJAS_SA).join(', ')}`);
    if (ven && !nombresSa.length) throw new Error(`no encuentro la hoja BBDD VENCIMIENTO (hojas: ${todas.join(', ')})`);
    const wb = XLSX.read(buf, { dense: true, ...(nombresSa ? { sheets: nombresSa } : {}) });
    const campanas = {};
    for (const nombre of nombresSa || wb.SheetNames) {
      const rows = XLSX.utils.sheet_to_json(wb.Sheets[nombre], { defval: '', raw: true });
      const col = sa ? colSa(nombre, Object.keys(rows[0] || {})) :
        Object.keys(rows[0] || {}).find((c) => /numero_de_instalacion/i.test(c)) ||
        Object.keys(rows[0] || {}).find((c) => P_ID.some((p) => p.test(c)));
      if (!col) continue;
      // Vencimiento: si Tipo_BBDD (o, si no está, la primera columna) pone 4 PRO es la campaña 4PRO;
      // el resto (Extensions, Upgrade…) es Vencimiento.
      const cabs = Object.keys(rows[0] || {});
      const primera = cabs.find((c) => normCol(c) === 'tipobbdd') || cabs[0];
      const campDe = (r) => !ven ? nombre.trim() : /4\s*pro/i.test(String(r[primera] ?? '')) ? '4PRO' : 'Vencimiento';
      const porCamp = {};
      for (const r of rows) {
        const v = String(r[col] ?? '').trim().replace(/\.0+$/, '');
        if (v) (porCamp[campDe(r)] ||= new Set()).add(v);
      }
      for (const [c, ids] of Object.entries(porCamp)) campanas[c] = [...new Set([...(campanas[c] || []), ...ids])];
    }
    if (!Object.keys(campanas).length) throw new Error('No encuentro la columna Numero_de_Instalacion en ninguna pestaña');
    carga = campanas;
    $('mesCarga').value = mesDeNombre(f.name) || $('mesCarga').value;
    $('stCarga').textContent = Object.entries(campanas).map(([c, v]) => `${c}: ${fmt(v.length)}`).join(' · ') +
      (mesDeNombre(f.name) ? '' : ' — no detecto el mes en el nombre, elígelo a mano');
    $('btnGuardar').disabled = false;
  } catch (err) {
    $('stCarga').textContent = 'Error leyendo el fichero: ' + err.message;
  }
});

// Conexiones de los gestores (Access, tabla «BBDD agent 30 minutos»): se suma el Total Time
// por día y franja de media hora y solo se guarda esa suma. El Access es un acumulado del año:
// cada subida sustituye los días que trae y deja el resto.
let accDb = null, conexAcc = null;
// Upsell: en «Añadir orígenes» solo se sube el CSV de llamadas de Vencimiento y 4PRO.
if (ESP === 'up') {
  $('cardDet').classList.remove('hidden');
  for (const el of $('vistaOrig').querySelectorAll('section.card')) if (el.id !== 'cardDet') el.classList.add('oculto-up');
}
if (ESP === 'up') {
  for (const el of $('res').children) if (!['detTit', 'detCard'].includes(el.id)) el.classList.add('oculto-up');
  $('campana').closest('.filters')?.classList.add('oculto-up');
}
// Dos tarjetas, una por Access: conexiones («BBDD agent 30 minutos») e informe de llamadas («agent skill 30 minutes»).
// Comparten los controles, que se mueven a la tarjeta del fichero elegido.
let accForzado = 'con';
for (const [inp, tipo, slot] of [['fAccess', 'con', 'accSlotCon'], ['fAccessLl', 'llam', 'accSlotLl']]) {
  $(inp).addEventListener('change', (e) => {
    conexAcc = null;
    accForzado = tipo;
    $(slot).appendChild($('accZona'));
    $('btnGuardarAcc').disabled = true;
    $('accBox').classList.add('hidden');
    $('stAcc').textContent = '';
    if (e.target.files[0]) leerAccess(e.target.files[0]);
  });
}
async function leerAccess(f) {
  const mb = Math.round(f.size / 1048576);
  const paso = (t) => new Promise((r) => { $('stAcc').textContent = t; setTimeout(r, 30); });
  try {
    if (f.size > 1800 * 1048576) {
      throw new Error(`pesa ${fmt(mb)} MB y el navegador no puede abrir un Access tan grande. Copia solo la tabla a un Access nuevo (o expórtala a Excel) y sube ese`);
    }
    await paso(`1/3 · Cargando ${f.name} (${fmt(mb)} MB) en el navegador… con un Access grande puede tardar varios minutos`);
    const buf = await f.arrayBuffer();
    if (/\.xlsx?$/i.test(f.name)) {
      // También vale un Excel con la misma tabla (cada pestaña hace de tabla).
      await paso('2/3 · Abriendo el Excel…');
      const wb = XLSX.read(buf, { dense: true, cellDates: true });
      const filasDe = (n) => XLSX.utils.sheet_to_json(wb.Sheets[n], { defval: '', raw: true });
      accDb = {
        getTableNames: () => wb.SheetNames,
        getTable: (n) => ({ getColumnNames: () => Object.keys(filasDe(n)[0] || {}), getData: () => filasDe(n) }),
      };
    } else {
      const { MDBReader, Buffer } = await import('/vendor/mdb-reader.js');
      await paso('2/3 · Abriendo el Access…');
      accDb = new MDBReader(Buffer.from(buf));
    }
    await paso('3/3 · Buscando las tablas…');
    // Solo los nombres: contar las filas de todas las tablas es lento en un Access grande.
    const tablas = accDb.getTableNames();
    if (!tablas.length) throw new Error('el Access no tiene tablas (las consultas no se pueden leer: guárdala como tabla)');
    $('accTabla').innerHTML = '<option value="">— Elige la tabla —</option>' +
      tablas.map((n) => `<option value="${escapeHtml(n)}">${escapeHtml(n)}</option>`).join('');
    $('accBox').classList.remove('hidden');
    $('stAcc').textContent = `${tablas.length} tablas en ${f.name}. Elige la ${accForzado === 'llam' ? 'del informe de llamadas («agent skill 30 minutes»)' : 'de las conexiones («BBDD agent 30 minutos»)'}.`;
    // Informe de llamadas: la tabla de OUTBOUND (llamadas que hacen los gestores).
    const fija = accForzado === 'llam' ? (tablas.find((n) => /outbound/i.test(n)) || tablas.find((n) => /skill.*30/i.test(n)))
      : tablas.find((n) => /agent.*30\s*min/i.test(n) && !/skill/i.test(n));
    if (fija) {
      $('accTabla').value = fija;
      $('accTabla').dispatchEvent(new Event('change'));
    }
  } catch (err) {
    accDb = null;
    $('stAcc').textContent = 'Error leyendo el Access: ' + err.message;
  }
}

// El Access devuelve las fechas en UTC con la hora de reloj; las horas sueltas van sobre el 30/12/1899.
const EPOCH_ACC = Date.UTC(1899, 11, 30);
function diaAcc(v) {
  if (v instanceof Date) return isNaN(v) ? '' : v.toISOString().slice(0, 10);
  if (typeof v === 'number') return new Date(EPOCH_ACC + Math.round(v * 86400000)).toISOString().slice(0, 10);
  const d = parseFecha(v);
  return d ? isoDia(d) : '';
}
// Minutos desde las 00:00 de la franja (o de una fecha con hora).
function minAcc(v) {
  if (v instanceof Date) return isNaN(v) ? null : v.getUTCHours() * 60 + v.getUTCMinutes();
  if (typeof v === 'number') return v > 24 || v < 1 ? Math.round((v % 1) * 1440) % 1440 : Math.round(v * 60);
  const m = String(v ?? '').match(/(\d{1,2}):(\d{2})/);
  return m ? +m[1] * 60 + +m[2] : null;
}
// Segundos del Total Time: hora (00:25:30), texto hh:mm:ss / mm:ss o número en la unidad elegida.
const UNIDADES = { s: 1, min: 60, h: 3600, d: 86400 };
function segAcc(v, uni) {
  if (v == null || v === '') return 0;
  if (v instanceof Date) {
    const s = (v.getTime() - EPOCH_ACC) / 1000;
    return s >= 0 && s < 86400 ? s : v.getUTCHours() * 3600 + v.getUTCMinutes() * 60 + v.getUTCSeconds();
  }
  if (typeof v === 'string') {
    const m = v.match(/^\s*(\d+):(\d{2})(?::(\d{2}))?/);
    if (m) return m[3] != null ? +m[1] * 3600 + +m[2] * 60 + +m[3] : +m[1] * 60 + +m[2];
    v = Number(v.replace(',', '.'));
  }
  return Number.isFinite(v) && v > 0 ? v * UNIDADES[uni] : 0;
}

$('accTabla').addEventListener('change', () => {
  const n = $('accTabla').value;
  if (!accDb || !n) return;
  const cols = accDb.getTable(n).getColumnNames();
  const busca = (re, no) => cols.find((c) => re.test(c) && !(no && no.test(c))) || '';
  const tt = busca(/total.?time|tiempo.?total/i);
  const dia = busca(/fecha|date|d[ií]a\b|day/i, /total/i);
  // Antes la columna de media hora («30 minutes», «Intervalo»…) que la de la hora suelta («Hour» no trae los minutos).
  const hora = busca(/30\s*min|franja|interval|slot|tramo|periodo/i, /total/i) || busca(/hora|hour|time/i, /total/i) || dia;
  const ops = (sel) => cols.map((c) => `<option value="${escapeHtml(c)}"${c === sel ? ' selected' : ''}>${escapeHtml(c)}</option>`).join('');
  $('accDia').innerHTML = ops(dia);
  $('accHora').innerHTML = ops(hora);
  $('accTT').innerHTML = ops(tt);
  $('accTipo').value = accForzado;
  // Informe de llamadas: las columnas «… - N …» son números y las «… - T …» tiempos; las llamadas emitidas son
  // una «N … Outbound …». El servicio va en «Service Outbound Call».
  const esN = /(^|[\s-])N\s/;
  // En la pestaña OUTBOUND las llamadas emitidas son «N Dialing» (marcadas); si no está, una «N … Outbound».
  const llamCol = cols.find((c) => esN.test(c) && /dialing|emitid|marcad/i.test(c)) ||
    cols.find((c) => esN.test(c) && /outbound|salient|dialed/i.test(c) && /call|llamad/i.test(c)) ||
    cols.find((c) => esN.test(c) && /outbound|salient|emitid/i.test(c)) ||
    cols.find((c) => esN.test(c) && /call|llamad/i.test(c)) ||
    busca(/llamad|calls|handled|atendid|contestad|salient|dialed|marcad/i, /(^|[\s-])T\s|service|servicio/i);
  $('accLlam').innerHTML = '<option value="">(contar filas)</option>' + ops(llamCol);
  $('accSkill').innerHTML = '<option value="">(todas)</option>' + ops(busca(/service|servicio|skill/i, /(^|[\s-])[NT]\s/));
  // Gestor: mejor el identificador (Employee ID / matrícula), que es lo que suele venir en los commlogs (cre_us).
  const sinNT = /(^|[\s-])[NT]\s|service|servicio/i;
  $('accAgente').innerHTML = '<option value="">(ninguna)</option>' +
    ops(busca(/employee|empleado|matr[ií]cula|id[\s_]*agent/i, sinNT) || busca(/agent|agente|gestor|usuario|user/i, sinNT));
  // Nombre del gestor (para verlo en el ranking): «Agent Name», «Nombre»…
  $('accNombre').innerHTML = '<option value="">(ninguna)</option>' +
    ops(busca(/agent.?name|nombre|name/i, /employee|empleado|matr[ií]cula|(^|[\s_])id([\s_]|$)|service|servicio|(^|[\s-])[NT]\s/i));
  tipoAccess();
  pintarSkills();
  prepararAccess();
});
function tipoAccess() {
  const llam = $('accTipo').value === 'llam';
  document.querySelectorAll('.accCon').forEach((e) => e.classList.toggle('hidden', llam));
  document.querySelectorAll('.accLlam').forEach((e) => e.classList.toggle('hidden', !llam));
  $('btnGuardarAcc').textContent = llam ? 'Guardar llamadas' : 'Guardar conexiones';
}
// Valores del skill para elegir cuáles cuentan (por defecto los de Upsell, si se reconocen; si no, todos).
function pintarSkills() {
  const n = $('accTabla').value, cs = $('accSkill').value;
  if (!accDb || !n || !cs || $('accTipo').value !== 'llam') { $('accSkillVals').innerHTML = ''; return; }
  const cuenta = {};
  for (const r of accDb.getTable(n).getData({ columns: [cs] })) { const v = String(r[cs] ?? '').trim(); cuenta[v] = (cuenta[v] || 0) + 1; }
  const vals = Object.keys(cuenta).sort();
  if (vals.length > 80) { $('accSkillVals').textContent = `La columna ${cs} tiene ${fmt(vals.length)} valores distintos: no parece de skill.`; return; }
  // Skills de Upsell: Upselling_Técnicos y Vencimiento_Generico (si no aparecen, los que lo parezcan).
  const sinTilde = (v) => v.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  // En el informe vienen como «Upselling_tecnicos» y «Vencimiento_gen?rico» (la tilde llega rota): se aceptan las dos formas.
  let up = vals.filter((v) => /^\s*(upselling[\s_]*t.{0,2}cnicos|vencimiento[\s_]*gen.{0,2}rico)\s*$/i.test(sinTilde(v)));
  if (!up.length) up = vals.filter((v) => /upsell|venc|4\s*pro/i.test(v));
  $('accSkillVals').innerHTML = '<b style="width:100%">Skills que cuentan:</b>' + vals.map((v) =>
    `<label style="display:inline-flex; gap:4px; align-items:center; font-weight:400"><input type="checkbox" value="${escapeHtml(v)}"${!up.length || up.includes(v) ? ' checked' : ''}> ${escapeHtml(v || '(vacío)')} <span style="color:var(--muted)">(${fmt(cuenta[v])})</span></label>`).join('');
  $('accSkillVals').querySelectorAll('input').forEach((i) => i.addEventListener('change', prepararAccess));
}
for (const id of ['accDia', 'accHora', 'accTT', 'accUni', 'accLlam', 'accAgente', 'accNombre']) $(id).addEventListener('change', prepararAccess);
$('accTipo').addEventListener('change', () => { tipoAccess(); pintarSkills(); prepararAccess(); });
$('accSkill').addEventListener('change', () => { pintarSkills(); prepararAccess(); });
function prepararAccess() {
  conexAcc = null;
  $('btnGuardarAcc').disabled = true;
  const n = $('accTabla').value, cd = $('accDia').value, ch = $('accHora').value, ct = $('accTT').value;
  if ($('accTipo').value === 'llam') return prepararLlamadas();
  if (!accDb || !n || !cd || !ch || !ct) return;
  $('stAcc').textContent = `Leyendo la tabla ${n}…`;
  try {
    const filas = accDb.getTable(n).getData({ columns: [...new Set([cd, ch, ct])] });
    // Unidad automática para un Total Time numérico: en una franja de 30 min un gestor suma como mucho 1.800 s.
    let uni = $('accUni').value;
    if (uni === 'auto') {
      const nums = filas.map((r) => r[ct]).filter((v) => typeof v === 'number');
      const max = nums.length ? Math.max(...nums.slice(0, 50000)) : 0;
      uni = max <= 1 ? 'd' : max <= 60 ? 'min' : 's';
    }
    const dias = {};
    let malas = 0;
    for (const r of filas) {
      const d = diaAcc(r[cd]), m = minAcc(r[ch]), seg = segAcc(r[ct], uni);
      if (!d || m == null) { malas++; continue; }
      if (!seg) continue;
      const f = franjaDe(m);
      (dias[d] ||= {})[f] = ((dias[d] ||= {})[f] || 0) + seg;
    }
    const lista = Object.keys(dias).sort();
    if (!lista.length) throw new Error(`no saco ningún día con tiempo de las columnas elegidas (${fmt(malas)} filas sin día u hora válidos)`);
    conexAcc = { tipo: 'con', dias };
    const tot = lista.reduce((s, d) => s + Object.values(dias[d]).reduce((a, b) => a + b, 0), 0);
    const porFr = {};
    for (const d of lista) for (const [f, seg] of Object.entries(dias[d])) porFr[f] = (porFr[f] || 0) + seg;
    const [fPunta, sPunta] = Object.entries(porFr).sort((a, b) => b[1] - a[1])[0];
    const nomUni = { s: 'segundos', min: 'minutos', h: 'horas', d: 'fracción de día' }[uni];
    $('stAcc').textContent = `${fmt(lista.length)} días (${fDia(lista[0])} – ${fDia(lista.at(-1))}) · ${fmt(tot / 3600, 1)} h conectadas` +
      ` (${fmt(tot / 3600 / lista.length, 1)} h al día). Franja con más horas: ${fPunta} con ${fmt(sPunta / 1800 / lista.length, 1)} gestores de media.` +
      (typeof filas[0]?.[ct] === 'number' ? ` Total Time leído en ${nomUni}: si las horas no cuadran, cambia la unidad.` : '') +
      (malas ? ` (${fmt(malas)} filas sin día u hora ignoradas)` : '');
    $('btnGuardarAcc').disabled = false;
  } catch (err) {
    $('stAcc').textContent = 'Error leyendo la tabla: ' + err.message;
  }
}
// Campaña de cada servicio del informe de llamadas: Vencimiento_genérico llama a 4PRO y Upselling_tecnicos a Vencimiento.
const campDeSkill = (v) => {
  const t = String(v).normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  return /venc/i.test(t) ? '4PRO' : /upsell|tecnic/i.test(t) ? 'Vencimiento' : null;
};
// Informe de llamadas («agent skill 30 minutes»): se suman las llamadas por día y franja (solo los skills marcados),
// en total y separadas por campaña según el skill.
function prepararLlamadas() {
  const n = $('accTabla').value, cd = $('accDia').value, ch = $('accHora').value, cl = $('accLlam').value, cs = $('accSkill').value;
  const ca = $('accAgente').value, cn = $('accNombre').value;
  if (!accDb || !n || !cd || !ch) return;
  $('stAcc').textContent = `Leyendo la tabla ${n}…`;
  try {
    const marcados = cs ? new Set([...$('accSkillVals').querySelectorAll('input:checked')].map((i) => i.value)) : null;
    const filas = accDb.getTable(n).getData({ columns: [...new Set([cd, ch, cl, cs, ca, cn].filter(Boolean))] });
    const dias = {}, porCamp = { Vencimiento: {}, '4PRO': {} }, porGestor = {};
    let malas = 0, fuera = 0;
    for (const r of filas) {
      if (marcados && !marcados.has(String(r[cs] ?? '').trim())) { fuera++; continue; }
      const camp = cs ? campDeSkill(r[cs] ?? '') : null;
      const d = diaAcc(r[cd]), m = minAcc(r[ch]);
      if (!d || m == null) { malas++; continue; }
      const v = cl ? Number(String(r[cl] ?? '').replace(',', '.')) || 0 : 1;
      if (!v) continue;
      const f = franjaDe(m);
      (dias[d] ||= {})[f] = ((dias[d] ||= {})[f] || 0) + v;
      if (camp) (porCamp[camp][d] ||= {})[f] = (porCamp[camp][d][f] || 0) + v;
      // Clave del gestor: «matrícula · nombre» (si se eligió la columna del nombre).
      // «Apellidos, Nombre (matrícula)» -> «Apellidos, Nombre»
      const nom = cn && cn !== ca ? String(r[cn] ?? '').trim().replace(/\s*\([^)]*\)\s*$/, '') : '';
      const g = ca ? String(r[ca] ?? '').trim().replace(/\.0+$/, '') + (nom ? ' · ' + nom : '') : '';
      if (g) (porGestor[d] ||= {})[g] = (porGestor[d][g] || 0) + v;
    }
    const lista = Object.keys(dias).sort();
    if (!lista.length) throw new Error(`no saco ninguna llamada de las columnas elegidas (${fmt(malas)} filas sin día u hora válidos${fuera ? `, ${fmt(fuera)} de otros skills` : ''})`);
    const sumaDias = (x) => Object.values(x).reduce((s, fr) => s + Object.values(fr).reduce((a, b) => a + b, 0), 0);
    conexAcc = { tipo: 'llam', dias, extra: [...(cs ? [['llamv', porCamp.Vencimiento], ['llam4', porCamp['4PRO']]] : []), ...(ca ? [['llamg', porGestor]] : [])] };
    const nGest = new Set(Object.values(porGestor).flatMap((x) => Object.keys(x))).size;
    const tot = sumaDias(dias);
    const porFr = {};
    for (const d of lista) for (const [f, v] of Object.entries(dias[d])) porFr[f] = (porFr[f] || 0) + v;
    const [fPunta, vPunta] = Object.entries(porFr).sort((a, b) => b[1] - a[1])[0];
    $('stAcc').textContent = `${fmt(lista.length)} días (${fDia(lista[0])} – ${fDia(lista.at(-1))}) · ${fmt(tot)} llamadas (${fmt(tot / lista.length)} al día).` +
      ` Franja con más llamadas: ${fPunta} con ${fmt(vPunta / lista.length)} de media.` +
      (cs ? ` Por campaña: Vencimiento ${fmt(sumaDias(porCamp.Vencimiento))} · 4PRO ${fmt(sumaDias(porCamp['4PRO']))}.` : ' (Sin columna de skill no se pueden separar por campaña.)') +
      (ca ? ` ${fmt(nGest)} gestores.` : ' (Sin columna de gestor no sale el ranking por gestor.)') +
      (fuera ? ` (${fmt(fuera)} filas de otros skills fuera)` : '') + (malas ? ` (${fmt(malas)} filas sin día u hora ignoradas)` : '');
    $('btnGuardarAcc').disabled = false;
  } catch (err) {
    $('stAcc').textContent = 'Error leyendo la tabla: ' + err.message;
  }
}
$('btnGuardarAcc').addEventListener('click', async () => {
  if (!conexAcc) return;
  $('btnGuardarAcc').disabled = true;
  const { tipo, dias, extra = [] } = conexAcc;
  try {
    const meses = [...new Set(Object.keys(dias).map((d) => d.slice(0, 7)))].sort();
    for (const [t, ds] of [[tipo, dias], ...extra]) {
      const porMes = {};
      for (const [d, fr] of Object.entries(ds)) (porMes[d.slice(0, 7)] ||= {})[d] = fr;
      // Los meses sin llamadas de esa campaña también se guardan (vacíos) para que sustituyan a lo anterior.
      for (const [i, m] of meses.entries()) {
        $('stAcc').textContent = `Guardando ${t === 'con' ? 'conexiones' : 'llamadas'} de ${nombreMes(m)} (${i + 1}/${meses.length})…`;
        const diasMes = porMes[m] || {};
        if (t !== tipo) for (const d of Object.keys(dias)) if (d.startsWith(m) && !diasMes[d]) diasMes[d] = {};
        await api(`/api/conexiones?tipo=${t}&mes=${m}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ dias: diasMes }) });
        if (t === 'con') delete cacheConex[m]; else delete cacheLlam[t + '|' + m];
      }
    }
    $('stAcc').textContent = `Guardadas las ${tipo === 'llam' ? 'llamadas' : 'conexiones'} de ${meses.length} ${meses.length === 1 ? 'mes' : 'meses'} (${nombreMes(meses[0])} – ${nombreMes(meses.at(-1))}).`;
    conexAcc = null;
    recalcular();
  } catch (err) {
    $('stAcc').textContent = 'Error guardando: ' + err.message;
    $('btnGuardarAcc').disabled = false;
  }
});

// ---------- productividad por franja (Upsell) ----------
const cacheConex = {};
const conexDeMes = (m) => (cacheConex[m] ||= api('/api/conexiones?mes=' + m).catch(() => ({})));
const cacheLlam = {};
const llamDeMes = (m, tipo = 'llam') => (cacheLlam[tipo + '|' + m] ||= api(`/api/conexiones?tipo=${tipo}&mes=${m}`).catch(() => ({})));
// Filtros de la sección: acumulado del rango del dashboard, un día o comparar dos días;
// y campaña: las dos juntas, solo 4PRO o solo Vencimiento.
// frMed: 'trat' = contacto en base a tratado (cada commlog); 'inst' = instalaciones contactadas ÷ tratadas por franja.
let frModo = 'acum', frCamp = '', frGraf = 'pctl', frMed = 'trat', frArgs = null;
const repintarFr = () => frArgs && pintarFranjas(...frArgs);
for (const [btn, m] of [['frAcum', 'acum'], ['frUno', 'dia'], ['frComp', 'comp']]) {
  $(btn).addEventListener('click', () => { frModo = m; repintarFr(); });
}
for (const [btn, c] of [['frCampJ', ''], ['frCamp4', '4PRO'], ['frCampV', 'Vencimiento']]) {
  $(btn).addEventListener('click', () => { frCamp = c; repintarFr(); });
}
for (const [btn, g] of [['frGPctL', 'pctl'], ['frGPct', 'pct']]) {
  $(btn).addEventListener('click', () => { frGraf = g; repintarFr(); });
}
for (const [btn, m] of [['frMedT', 'trat'], ['frMedI', 'inst']]) $(btn).addEventListener('click', () => { frMed = m; repintarFr(); });
$('frDia').addEventListener('change', repintarFr);
$('frDesde').addEventListener('change', repintarFr);
$('frHasta').addEventListener('change', repintarFr);
// El rango del acumulado empieza con el del dashboard y luego es independiente.
let frRangoDash = '';
$('frDiaB').addEventListener('change', repintarFr);
addEventListener('resize', () => { clearTimeout(pintarFranjas.t); pintarFranjas.t = setTimeout(repintarFr, 200); });

const tramo = (fr) => { const [hh, mm] = fr.split(':').map(Number); const fin = franjaDe(hh * 60 + mm + 30); return `${fr}–${fin === '00:00' ? '24:00' : fin}`; };
const hm = (seg) => `${Math.floor(seg / 3600)}:${String(Math.round((seg % 3600) / 60)).padStart(2, '0')} h`;
// Paso del eje: 1, 2, 5 o 10 (y 25, 250… solo cuando no deja decimales).
const pasoBonito = (max) => { const m = Math.max(1e-9, max) / 4, p = 10 ** Math.floor(Math.log10(m)); return [1, 2, ...(p >= 10 ? [2.5] : []), 5, 10].map((k) => k * p).find((k) => k >= m); };

// Barras (apiladas si hay varias series) por franja, en SVG. Cada franja tiene su zona de hover.
// ymax fija la escala (para que dos días se comparen con la misma).
// linea: {valor, color, ymax} -> una línea con su propio eje a la derecha (p. ej. nº de intentos).
function graficaFranjas(el, franjas, series, { valor, tooltip, marca, ymax: yfija, fmtEje = (v) => fmt(v), linea, etiqueta }) {
  const W = Math.max(320, el.clientWidth || 900), H = 210, ml = 40, mr = linea ? 44 : 6, mt = 18, mb = 26;
  const n = Math.max(1, franjas.length), bw = (W - ml - mr) / n, w = Math.max(3, Math.min(28, bw * 0.68));
  const tot = franjas.map((f) => series.reduce((s, se) => s + (valor(f, se) || 0), 0));
  const top0 = yfija || Math.max(1, ...tot);
  const paso = pasoBonito(top0);
  const ymax = paso * Math.max(1, Math.ceil(top0 / paso - 1e-9));
  const y = (v) => mt + (H - mt - mb) * (1 - Math.min(v, ymax) / ymax);
  let g = '';
  for (let v = 0; v <= ymax + 1e-9; v += paso) {
    g += `<line x1="${ml}" x2="${W - mr}" y1="${y(v)}" y2="${y(v)}" stroke="var(--border)" stroke-width="1"/>` +
      `<text x="${ml - 6}" y="${y(v) + 4}" text-anchor="end" font-size="11" fill="var(--muted)">${fmtEje(v)}</text>`;
  }
  const r = 3;
  franjas.forEach((f, i) => {
    const x = ml + bw * i + (bw - w) / 2;
    let base = 0;
    const segs = series.map((se) => ({ se, v: valor(f, se) || 0 })).filter((x) => x.v > 0);
    segs.forEach(({ se, v }, k) => {
      const y1 = y(base + v), h = Math.max(0, y(base) - y1 - (k ? 2 : 0));   // 2px entre tramos apilados
      g += k === segs.length - 1 && h > r
        ? `<path d="M${x},${y1 + h} V${y1 + r} Q${x},${y1} ${x + r},${y1} H${x + w - r} Q${x + w},${y1} ${x + w},${y1 + r} V${y1 + h} Z" fill="${se.color}"/>`
        : `<rect x="${x}" y="${y1}" width="${w}" height="${h}" fill="${se.color}"/>`;
      base += v;
    });
    if (marca && marca(f)) g += `<text x="${x + w / 2}" y="${y(tot[i]) - 6}" text-anchor="middle" font-size="12" font-weight="600" fill="var(--text)">★ ${fmtEje(tot[i])}</text>`;
    // Valor encima de la barra (si cabe: con barras muy estrechas, p. ej. en el móvil, solo en el tooltip).
    else if (etiqueta && tot[i] > 0 && bw >= 22) {
      const txt = etiqueta(f);
      if (txt) g += `<text x="${x + w / 2}" y="${Math.max(11, y(tot[i]) - 4)}" text-anchor="middle" font-size="${bw >= 30 ? 10.5 : 9}" font-weight="600" fill="var(--text)">${txt}</text>`;
    }
    if (f.franja.endsWith(':00') && (n <= 24 || +f.franja.slice(0, 2) % 2 === 0)) {
      g += `<text x="${ml + bw * i + bw / 2}" y="${H - 8}" text-anchor="middle" font-size="11" fill="var(--muted)">${f.franja}</text>`;
    }
  });
  if (linea) {
    const top1 = linea.ymax || Math.max(1, ...franjas.map((f) => linea.valor(f) || 0));
    const p1 = pasoBonito(top1), y1max = p1 * Math.max(1, Math.ceil(top1 / p1 - 1e-9));
    const yl = (v) => mt + (H - mt - mb) * (1 - Math.min(v, y1max) / y1max);
    for (let v = 0; v <= y1max + 1e-9; v += p1) {
      g += `<text x="${W - mr + 6}" y="${yl(v) + 4}" font-size="11" fill="${linea.color}">${fmt(v)}</text>`;
    }
    const pts = franjas.map((f, i) => [ml + bw * i + bw / 2, yl(linea.valor(f) || 0)]);
    g += `<polyline points="${pts.map((p) => p.join(',')).join(' ')}" fill="none" stroke="${linea.color}" stroke-width="2" stroke-linejoin="round"/>`;
    g += pts.map(([x, yy]) => `<circle cx="${x}" cy="${yy}" r="3.5" fill="${linea.color}" stroke="var(--surface)" stroke-width="1.5"/>`).join('');
  }
  franjas.forEach((f, i) => {
    g += `<rect class="hit" data-i="${i}" tabindex="0" x="${ml + bw * i}" y="${mt}" width="${bw}" height="${H - mt - mb}"/>`;
  });
  el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Gráfica por franja de media hora">${g}</svg>`;
  el.querySelectorAll('.hit').forEach((h) => {
    const t = (e) => tip(tooltip(franjas[+h.dataset.i]), e);
    h.addEventListener('pointermove', t);
    h.addEventListener('pointerleave', () => tip(''));
    h.addEventListener('focus', () => { const b = h.getBoundingClientRect(); t({ clientX: b.right, clientY: b.top }); });
    h.addEventListener('blur', () => tip(''));
  });
}

async function pintarFranjas(desde, hasta, logs) {
  frArgs = [desde, hasta, logs];
  if (frRangoDash !== desde + hasta || !$('frDesde').value || !$('frHasta').value) {
    frRangoDash = desde + hasta;
    $('frDesde').value = desde;
    $('frHasta').value = hasta;
  }
  if ($('frDesde').value > $('frHasta').value) $('frHasta').value = $('frDesde').value;
  const rd = $('frDesde').value, rh = $('frHasta').value;
  // Se puede elegir cualquier día o rango con conexiones, también fuera del rango del dashboard.
  const mesesCon = (await api('/api/conexiones').catch(() => [])).map((i) => i.mes);
  const meses = frModo === 'acum' ? mesesEntre(rd, rh) : mesesCon;
  const conex = Object.assign({}, ...(await Promise.all(meses.map(conexDeMes))));
  // Llamadas del informe de llamadas (otro Access): para el % de contactación = contactos ÷ llamadas.
  // Con una sola campaña se usan las llamadas de su skill (si se guardaron separadas); con «Juntas», todas.
  const idxLl = (t) => api('/api/conexiones?tipo=' + t).catch(() => []);
  let tipoLl = frCamp === '4PRO' ? 'llam4' : frCamp === 'Vencimiento' ? 'llamv' : 'llam';
  let indLl = await idxLl(tipoLl);
  const llSeparadas = tipoLl === 'llam' || indLl.length > 0;
  if (!llSeparadas) { tipoLl = 'llam'; indLl = await idxLl('llam'); }
  const mesesLl = frModo === 'acum' ? meses : indLl.map((i) => i.mes);
  const llamInf = Object.assign({}, ...(await Promise.all(mesesLl.map((m) => llamDeMes(m, tipoLl)))));
  const diasCon = Object.keys(conex).filter((d) => frModo !== 'acum' || (d >= rd && d <= rh)).sort();
  // Último día con commlogs: por defecto se elige un día que tenga conexiones y commlogs.
  const ultLog = ((await api(urlLogs()).catch(() => [])).map((i) => i.max).sort().pop() || '').slice(0, 10);
  const diasBuenos = diasCon.filter((d) => !ultLog || d <= ultLog);
  for (const [btn, m] of [['frAcum', 'acum'], ['frUno', 'dia'], ['frComp', 'comp']]) $(btn).classList.toggle('sec', frModo !== m);
  for (const [btn, c] of [['frCampJ', ''], ['frCamp4', '4PRO'], ['frCampV', 'Vencimiento']]) $(btn).classList.toggle('sec', frCamp !== c);
  for (const [btn, g] of [['frGPctL', 'pctl'], ['frGPct', 'pct']]) $(btn).classList.toggle('sec', frGraf !== g);
  for (const [btn, m] of [['frMedT', 'trat'], ['frMedI', 'inst']]) $(btn).classList.toggle('sec', frMed !== m);
  $('frGSeg').classList.toggle('hidden', frMed === 'inst');
  $('frDiaLbl').classList.toggle('hidden', frModo === 'acum');
  $('frDesdeLbl').classList.toggle('hidden', frModo !== 'acum');
  $('frHastaLbl').classList.toggle('hidden', frModo !== 'acum');
  $('frDiaBLbl').classList.toggle('hidden', frModo !== 'comp');
  $('frDiaTxt').textContent = frModo === 'comp' ? 'Día A' : 'Día';
  $('frTit').classList.remove('hidden');
  $('frCard').classList.remove('hidden');
  for (const id of ['frDia', 'frDiaB']) if (diasCon.length) { $(id).min = diasCon[0]; $(id).max = diasCon.at(-1); }
  const porDefecto = diasBuenos.length ? diasBuenos : diasCon;
  if (frModo !== 'acum' && !diasCon.includes($('frDia').value)) $('frDia').value = porDefecto.at(-1) || '';
  if (frModo === 'comp' && !diasCon.includes($('frDiaB').value)) $('frDiaB').value = porDefecto.at(-2) || porDefecto.at(-1) || '';
  if (!diasCon.length) {
    $('frPaneles').innerHTML = '';
    $('stFr').textContent = '';
    $('frNota').innerHTML = 'No hay conexiones de gestores para estas fechas. Cambia el rango o súbelas desde el Access en <a href="#origenes" style="color:var(--brand)">＋ Añadir orígenes</a>.';
    return;
  }

  // Commlogs de los meses que hagan falta para los días elegidos (pueden estar fuera del rango del dashboard).
  let todosLogs = logs;
  const necesarios = frModo === 'acum' ? mesesEntre(rd, rh)
    : [...new Set([$('frDia').value, $('frDiaB').value].filter(Boolean).map((d) => d.slice(0, 7)))];
  const faltan = necesarios.filter((m) => !mesesEntre(desde, hasta).includes(m));
  if (faltan.length) todosLogs = logs.concat(...(await Promise.all(faltan.map(logsParseados))));
  const camps = Object.keys(bbdd.campanas).filter((c) => !frCamp || c === frCamp);
  const suma = (f, k) => camps.reduce((s, c) => s + (f.porCamp[c]?.[k] || 0), 0);
  const cont = (f) => suma(f, 'contactos'), llam = (f) => suma(f, 'contactos') + suma(f, 'iloc');
  const pctInt = (f) => (llam(f) ? (100 * cont(f)) / llam(f) : null);
  // Contactación por franja = contactos de la franja ÷ horas logadas de la franja (suma del Total Time).
  const horasLog = (f) => f.segundos / 3600;
  const pct = (f) => (f.segundos ? cont(f) / horasLog(f) : null);
  const fmtR = (x) => fmt(x, 2);

  const vistas = frModo === 'acum' ? [{ etq: '', d0: rd, d1: rh }]
    : frModo === 'dia' ? [{ etq: '', d0: $('frDia').value, d1: $('frDia').value }]
      : [{ etq: 'Día A', d0: $('frDia').value, d1: $('frDia').value }, { etq: 'Día B', d0: $('frDiaB').value, d1: $('frDiaB').value }];
  // En un día suelto se usa la BBDD del mes de ese día (si existe): sus instalaciones son las que se llaman ese día.
  // Cada día se cruza con la BBDD de su mes: las llamadas y las conexiones de un día son de la BBDD que se
  // llama ese día. En el acumulado el rango se parte por meses y se suma; los meses sin BBDD no cuentan.
  const tramosDe = async (d0, d1) => {
    if (!d0 || !d1) return [];
    if (frModo !== 'acum') {
      const m = d0.slice(0, 7);
      return [{ d0, d1, bb: m !== bbdd.mes && indiceBbdd[m] ? await bbddDe(m).catch(() => bbdd) : bbdd }];
    }
    const out = [];
    for (const m of mesesEntre(d0, d1)) {
      if (m !== bbdd.mes && !indiceBbdd[m]) continue;
      const [y, mm] = m.split('-').map(Number);
      const a = d0 > m + '-01' ? d0 : m + '-01', fin = isoDia(new Date(y, mm, 0)), z = d1 < fin ? d1 : fin;
      out.push({ d0: a, d1: z, bb: m === bbdd.mes ? bbdd : await bbddDe(m).catch(() => null) });
    }
    return out.filter((t) => t.bb);
  };
  const sumaFranjas = (rs) => {
    const fr = {}, dias = [];
    for (const r of rs) {
      dias.push(...r.dias);
      for (const f of r.franjas) {
        const x = (fr[f.franja] ||= { franja: f.franja, segundos: 0, commlogs: 0, contactos: 0, iloc: 0, excl: 0, instTrat: 0, instCont: 0, porCamp: {} });
        for (const k of ['segundos', 'commlogs', 'contactos', 'iloc', 'excl', 'instTrat', 'instCont']) x[k] += f[k];
        for (const [c, pc] of Object.entries(f.porCamp)) {
          const y = (x.porCamp[c] ||= { commlogs: 0, contactos: 0, iloc: 0, excl: 0, instTrat: 0, instCont: 0 });
          for (const k of Object.keys(y)) y[k] += pc[k] || 0;
        }
      }
    }
    return { dias: dias.sort(), franjas: Object.values(fr).sort((a, b) => (a.franja < b.franja ? -1 : 1)) };
  };
  for (const v of vistas) {
    const tramos = await tramosDe(v.d0, v.d1);
    v.bb = tramos[0]?.bb || bbdd;
    v.idsBbdd = new Set(tramos.flatMap((t) => Object.values(t.bb.campanas).flat()).map((x) => String(x).trim().replace(/^0+/, '')));
    v.mesesSinBbdd = frModo === 'acum' && v.d0 && v.d1 ? mesesEntre(v.d0, v.d1).filter((m) => m !== bbdd.mes && !indiceBbdd[m]) : [];
    Object.assign(v, sumaFranjas(tramos.map((t) => porFranja(t.bb.campanas, todosLogs, conex, t.d0, t.d1))));
    v.nLogs = v.franjas.reduce((n, f) => n + f.commlogs, 0);
    // Contacto único sobre tratado único: cada instalación de la BBDD una sola vez en todo el periodo
    // (todos los días del rango, tengan o no conexiones). Con varios meses, cada mes con su BBDD.
    v.uni = {};
    for (const t of tramos) for (const [c, ids] of Object.entries(t.bb.campanas)) {
      const r = calcular(ids, todosLogs, t.d0, t.d1), x = (v.uni[c] ||= { total: 0, excl: 0, cont: 0, noc: 0, sin: 0, det: [], enIntento: [0, 0, 0, 0, 0] });
      r.contactoEnIntento.forEach((b, k) => { x.enIntento[k] += b.n; });
      x.total += r.resumen.total; x.excl += r.resumen.excluidas; x.cont += r.resumen.contactadas;
      x.noc += r.resumen.ilocalizadas; x.sin += r.resumen.sinIntentos;
      for (const d of r.detalle) x.det.push([c, d.id, d.estado, d.intentos, d.primerContacto, d.ultimoLog, t.bb.mes]);
    }
    // Mismo cálculo con las llamadas del informe en lugar del tiempo: solo cuentan los días que tienen llamadas.
    const inf = sumaFranjas(tramos.map((t) => porFranja(t.bb.campanas, todosLogs, llamInf, t.d0, t.d1)));
    v.diasLlam = inf.dias;
    v.inf = Object.fromEntries(inf.franjas.map((f) => [f.franja, f]));
  }
  // Llamadas por gestor (informe de llamadas, si se subió con la columna del gestor) y commlogs de Upsell por gestor (cre_us).
  // Gestores: un mes entero (por defecto el último mes completo), elijas lo que elijas arriba.
  const hoyG = isoDia(new Date());
  const mesesConG = (await api('/api/conexiones?tipo=llamg').catch(() => [])).filter((i) => i.dias > 0).map((i) => i.mes);
  const mesAnt = (() => { const d = new Date(); d.setDate(0); return isoDia(d).slice(0, 7); })();
  const mesG = frGestMes && (mesesConG.includes(frGestMes) || frGestMes === hoyG.slice(0, 7)) ? frGestMes : mesAnt;
  const d0G = mesG + '-01';
  const finG = (() => { const [y, m] = mesG.split('-').map(Number); return isoDia(new Date(y, m, 0)); })();
  const [llamG, llamTot, logsMes] = await Promise.all([llamDeMes(mesG, 'llamg'), llamDeMes(mesG, 'llam'), logsParseados(mesG).catch(() => [])]);
  const bbG = bbdd.mes === mesG ? bbdd : indiceBbdd[mesG] ? await bbddDe(mesG).catch(() => bbdd) : bbdd;
  const idsG = new Set(Object.values(bbG.campanas).flat().map((x) => String(x).trim().replace(/^0+/, '')));
  const d1G = finG < hoyG ? finG : hoyG;
  const gest = { ...porGestor(d0G, d1G, logsMes, llamG, llamTot, idsG), d0: d0G, d1: d1G, mes: mesG, bbMes: bbG.mes,
    meses: [...new Set([...mesesConG, mesAnt, hoyG.slice(0, 7)])].sort().reverse() };
  // Mismas franjas (eje X) y misma escala en los dos días para poder compararlos.
  const nombres = [...new Set(vistas.flatMap((v) => [...v.franjas.filter((f) => f.segundos || f.commlogs).map((f) => f.franja),
    ...Object.values(v.inf).filter((f) => f.segundos).map((f) => f.franja)]))].sort();
  for (const v of vistas) {
    const por = Object.fromEntries(v.franjas.map((f) => [f.franja, f]));
    v.filas = nombres.map((n) => ({ ...(por[n] || { franja: n, segundos: 0, commlogs: 0, contactos: 0, iloc: 0, excl: 0, instTrat: 0, instCont: 0, porCamp: {} }), inf: v.inf[n] || null }));
    const totSeg = v.filas.reduce((s, f) => s + f.segundos, 0);
    v.mejor = v.filas.filter((f) => f.segundos >= totSeg * 0.02 && cont(f)).sort((a, b) => pct(b) - pct(a))[0];
  }
  const maxLlam = Math.max(1, ...vistas.flatMap((v) => v.filas.map(llam)));
  // % contactación = contactos ÷ llamadas del informe de llamadas en la franja (en el campo «segundos» del informe van las llamadas).
  const llamI = (f) => f.inf?.segundos || 0;
  const contI = (f) => camps.reduce((s, c) => s + (f.inf?.porCamp[c]?.contactos || 0), 0);
  const pctL = (f) => (llamI(f) ? (100 * contI(f)) / llamI(f) : null);
  const maxLlamI = Math.max(1, ...vistas.flatMap((v) => v.filas.map(llamI)));
  // La escala no tiene en cuenta las franjas con muy pocas llamadas o horas (menos del 5 % de la que más tiene),
  // como las 21:00, donde se tipifican contactos de llamadas ya terminadas: su barra se corta arriba.
  const maxSeg = Math.max(1, ...vistas.flatMap((v) => v.filas.map((f) => f.segundos)));
  const maxPctL = Math.max(1, ...vistas.flatMap((v) => v.filas.filter((f) => llamI(f) >= maxLlamI * 0.05).map((f) => pctL(f) || 0)));
  const lineaI = { valor: llamI, color: 'var(--text-2)', ymax: maxLlamI };
  const keyLineaI = '<span><i style="background:var(--text-2); height:2px; width:14px; vertical-align:3px"></i>Llamadas del informe · eje derecho</span>';
  const maxPct = Math.max(0.1, ...vistas.flatMap((v) => v.filas.filter((f) => f.segundos >= maxSeg * 0.05).map((f) => pct(f) || 0)));
  // Línea de intentos (contactos + ilocalizados) en el eje derecho, igual en todas las gráficas.
  const linea = { valor: llam, color: 'var(--text-2)', ymax: maxLlam };
  const keyLinea = '<span><i style="background:var(--text-2); height:2px; width:14px; vertical-align:3px"></i>Intentos (contactos + ilocalizados) · eje derecho</span>';

  // Instalaciones contactadas ÷ tratadas en la franja (cada instalación una vez por día y franja).
  const iTrat = (f) => suma(f, 'instTrat'), iCont = (f) => suma(f, 'instCont');
  const pctI = (f) => (iTrat(f) ? (100 * iCont(f)) / iTrat(f) : null);
  const maxITrat = Math.max(1, ...vistas.flatMap((v) => v.filas.map(iTrat)));
  const maxPctI = Math.max(1, ...vistas.flatMap((v) => v.filas.filter((f) => iTrat(f) >= maxITrat * 0.05).map((f) => pctI(f) || 0)));
  const lineaInst = { valor: iTrat, color: 'var(--text-2)', ymax: maxITrat };
  const keyLineaInst = '<span><i style="background:var(--text-2); height:2px; width:14px; vertical-align:3px"></i>Instalaciones tratadas · eje derecho</span>';
  const juntas = camps.length > 1;
  $('frPaneles').innerHTML = vistas.map((v, i) => `<div class="fr-panel">
      ${frModo !== 'acum' ? `<h3 class="dia">${v.etq ? v.etq + ' · ' : ''}${v.d0 ? fDia(v.d0) : '—'} · BBDD ${escapeHtml(nombreBbdd(v.bb.mes))}${v.dias.length ? '' : ' · sin conexiones'}</h3>` : ''}
      ${v.dias.length && v.nLogs < 30 ? `<p class="status">Ojo: ese día solo hay ${fmt(v.nLogs)} commlogs de instalaciones de esta BBDD${ultLog && v.d1 > ultLog ? ` (los commlogs de Upsell llegan hasta el ${fDia(ultLog)})` : ''}, por eso salen tan pocas franjas.</p>` : ''}
      ${tablaUnico(v, i, camps)}
      ${frMed === 'inst' ? `<h3 class="chart-t">% instalaciones contactadas por franja <small>· instalaciones contactadas ÷ instalaciones tratadas en la franja (cada una una vez, da igual los intentos)</small></h3>
      <div class="leyenda"><span><i style="background:var(--c3)"></i>% instalaciones contactadas · eje izquierdo</span>${keyLineaInst}</div>
      <div class="chart" id="frC5_${i}"></div>` : ''}
      ${frMed === 'trat' && frGraf === 'pctl' ? `<h3 class="chart-t">% contactación por franja <small>· contactos ÷ llamadas del informe de llamadas</small></h3>
      ${v.diasLlam.length ? `${juntas ? '' : llSeparadas ? `<p class="status">Llamadas solo del servicio de ${escapeHtml(frCamp)} (${frCamp === '4PRO' ? 'Vencimiento_genérico' : 'Upselling_tecnicos'}).</p>`
        : '<p class="status">Ojo: las llamadas guardadas no están separadas por skill (vuelve a subir el informe de llamadas), así que con una sola campaña el % sale más bajo.</p>'}
      <div class="leyenda"><span><i style="background:var(--c3)"></i>% contactación · eje izquierdo</span>${keyLineaI}</div>
      <div class="chart" id="frC4_${i}"></div>` : '<p class="status">No hay llamadas del informe de llamadas para estas fechas. Súbelo en <a href="#origenes" style="color:var(--brand)">＋ Añadir orígenes</a> (Access con la tabla «agent skill 30 minutes»).</p>'}` : ''}
      ${frMed === 'trat' && frGraf === 'pct' ? `<h3 class="chart-t">Contactación por franja <small>· contactos ÷ horas logadas en la franja</small></h3>
      ${juntas ? '' : '<p class="status">Ojo: las horas logadas son de todos los gestores (el tiempo no se separa por campaña), así que con una sola campaña sale más bajo.</p>'}
      <div class="leyenda"><span><i style="background:var(--c3)"></i>Contactos por hora logada · eje izquierdo</span>${keyLinea}</div>
      <div class="chart" id="frC2_${i}"></div>` : ''}
      <details style="margin-top:10px"><summary style="cursor:pointer; font-size:13px; color:var(--text-2)">Ver tabla por franja</summary>
        <div class="tablewrap"><table id="frT_${i}"></table></div></details>
      ${bloqueIntentos(v, camps)}
    </div>`).join('');

  frVistas = vistas;
  $('frGest').innerHTML = bloqueGestores(gest, 0);
  vistas.forEach((v, i) => {
    if (!v.dias.length) return;
    const gest = (f) => f.segundos / 1800 / v.dias.length;
    if (frMed === 'inst') graficaFranjas($('frC5_' + i), v.filas, [{ c: 'inst', color: 'var(--c3)' }], {
      valor: (f) => pctI(f) || 0, ymax: maxPctI, fmtEje: (x) => fmt(x) + ' %', linea: lineaInst,
      etiqueta: (f) => (pctI(f) == null ? '' : fmt(pctI(f), pctI(f) < 10 ? 1 : 0) + '%'),
      tooltip: (f) => `${tramo(f.franja)}\n${pctI(f) == null ? 'Sin instalaciones tratadas' : fmt(pctI(f), 1) + ' % de instalaciones contactadas'}\n${fmt(iCont(f))} contactadas ÷ ${fmt(iTrat(f))} tratadas`,
    });
    if (frMed === 'trat' && frGraf === 'pctl' && v.diasLlam.length) graficaFranjas($('frC4_' + i), v.filas, [{ c: 'pctl', color: 'var(--c3)' }], {
      valor: (f) => pctL(f) || 0, ymax: maxPctL, fmtEje: (x) => fmt(x) + ' %', linea: lineaI,
      etiqueta: (f) => (pctL(f) == null ? '' : fmt(pctL(f), pctL(f) < 10 ? 1 : 0) + '%'),
      tooltip: (f) => `${tramo(f.franja)}\n${pctL(f) == null ? 'Sin llamadas en el informe' : fmt(pctL(f), 1) + ' % de contactación'}\n${fmt(contI(f))} contactos ÷ ${fmt(llamI(f))} llamadas`,
    });
    if (frMed === 'trat' && frGraf === 'pct') graficaFranjas($('frC2_' + i), v.filas, [{ c: 'pct', color: 'var(--c3)' }], {
      valor: (f) => pct(f) || 0, ymax: maxPct, fmtEje: (x) => fmt(x, x % 1 ? 2 : 0), linea, marca: (f) => f === v.mejor,
      etiqueta: (f) => (pct(f) == null ? '' : fmt(pct(f), 1)),
      tooltip: (f) => `${tramo(f.franja)}\n${pct(f) == null ? 'Sin gestores logados' : fmtR(pct(f)) + ' contactos por hora logada'}\n${fmt(cont(f))} contactos ÷ ${fmt(horasLog(f), 1)} h logadas` +
        `\n${fmt(llam(f))} intentos: ${fmt(cont(f))} contactos + ${fmt(suma(f, 'iloc'))} ilocalizados`,
    });
    $('frT_' + i).innerHTML = `<thead><tr><th>Franja</th><th class="n">Tiempo conectado</th><th class="n">Gestores de media</th>
      <th class="n">Llamadas</th><th class="n">Contactos</th>${juntas ? camps.map((c) => `<th class="n">Contactos ${escapeHtml(c)}</th>`).join('') : ''}
      <th class="n">Llamadas (informe)</th><th class="n">% contactación (÷ llamadas)</th><th class="n">Horas logadas</th><th class="n">Contactación (contactos ÷ h logadas)</th><th class="n">% sobre intentos</th><th class="n">Instalaciones tratadas</th><th class="n">Instalaciones contactadas</th><th class="n">% instalaciones contactadas</th></tr></thead><tbody>` + v.filas.map((f) => `<tr${f === v.mejor ? ' class="sel"' : ''}>
        <td>${f === v.mejor ? '★ ' : ''}${tramo(f.franja)}</td><td class="n">${hm(f.segundos)}</td><td class="n">${fmt(gest(f), 1)}</td>
        <td class="n">${fmt(llam(f))}</td><td class="n">${fmt(cont(f))}</td>
        ${juntas ? camps.map((c) => `<td class="n">${fmt(f.porCamp[c]?.contactos || 0)}</td>`).join('') : ''}
        <td class="n">${f.inf ? fmt(llamI(f)) : '—'}</td><td class="n"><b>${pctL(f) == null ? '—' : fmt(pctL(f), 1) + ' %'}</b></td>
        <td class="n">${fmt(horasLog(f), 1)}</td><td class="n"><b>${pct(f) == null ? '—' : fmtR(pct(f))}</b></td>
        <td class="n">${pctInt(f) == null ? '—' : fmt(pctInt(f), 1) + ' %'}</td>
        <td class="n">${fmt(iTrat(f))}</td><td class="n">${fmt(iCont(f))}</td><td class="n"><b>${pctI(f) == null ? '—' : fmt(pctI(f), 1) + ' %'}</b></td></tr>`).join('') + '</tbody>';
  });

  const v0 = vistas[0];
  $('stFr').textContent = (frCamp ? frCamp + ' · ' : '') + (frModo === 'acum'
    ? `Acumulado de ${fmt(v0.dias.length)} ${v0.dias.length === 1 ? 'día' : 'días'} con conexiones` + (v0.dias.length ? ` (${fDia(v0.dias[0])} – ${fDia(v0.dias.at(-1))})` : '')
    : vistas.map((v) => (v.etq ? v.etq + ' ' : 'Día ') + (v.d0 ? fDia(v.d0) : '—')).join(' · '));
  $('frNota').innerHTML = (vistas[0].mesesSinBbdd?.length ? `<b>Ojo:</b> no cuentan los días de ${vistas[0].mesesSinBbdd.map(nombreMes).join(', ')} porque no hay BBDD de ese mes. ` : '') +
    (frModo === 'acum' ? 'En el acumulado cada día se cruza con la BBDD de su mes. ' : '') +
    (frMed === 'inst' ? '<b>Instalaciones contactadas:</b> en cada franja, instalaciones con algún contacto ÷ instalaciones llamadas (con contacto o ilocalizado); cada instalación cuenta una vez por día y franja, da igual los intentos. '
      : '<b>Contacto en base a tratado:</b> cuenta cada commlog de contacto. ') +
    vistas.filter((v) => v.mejor).map((v) => `<b>${v.etq ? v.etq + ': f' : 'F'}ranja más productiva ${tramo(v.mejor.franja)}</b> (${fmtR(pct(v.mejor))} contactos por hora logada). `).join('') +
    '% contactación = contactos de la franja ÷ llamadas de la franja según el informe de llamadas (agent skill 30 minutes). ' +
    'Contactos por hora logada = contactos de la franja ÷ horas logadas de la franja (suma del Total Time de los gestores), así se comparan igual franjas con 2 o con 10 gestores. ' +
    'Solo cuentan los días con conexiones y las instalaciones de la BBDD elegida.' +
    (frModo === 'comp' ? ' Los dos días usan la misma escala para poder compararlos.' : '');
}

// Contactadas según el intento del primer contacto (como en RBE), por campaña: cada instalación una vez.
function bloqueIntentos(v, camps) {
  const filas = camps.filter((c) => v.uni[c]).map((c) => [c, v.uni[c].enIntento, v.uni[c].cont]);
  if (!filas.length) return '';
  if (filas.length > 1) filas.push(['Total', filas.reduce((a, [, e]) => a.map((x, k) => x + e[k]), [0, 0, 0, 0, 0]), filas.reduce((s, f) => s + f[2], 0)]);
  const tot = filas.at(-1);
  const pc = (a, b) => (b ? fmt((100 * a) / b, 1) + ' %' : '—');
  const tarjetas = [['1er intento', tot[1][0], 'a la primera llamada'], ['2º intento', tot[1][1], 'tras 1 ilocalizado'],
    ['3er intento o más', tot[1][2] + tot[1][3] + tot[1][4], 'tras 2 o más ilocalizados']];
  return `<h3 class="chart-t" style="margin-top:18px">¿En qué intento contactamos? <small>· instalaciones contactadas según el intento del primer contacto (cada una una vez)</small></h3>
    <div class="hero" style="margin:6px 0 10px">${tarjetas.map(([l, n, sub]) => `<div class="hk"><div class="l">Contactadas en el ${l}</div>
      <div class="v">${fmt(n)}</div><div class="s">${pc(n, tot[2])} de las contactadas · ${sub}</div>
      <div class="meter"><i style="width:${tot[2] ? (100 * n) / tot[2] : 0}%"></i></div></div>`).join('')}</div>
    <div class="tablewrap"><table><thead><tr><th>Campaña</th><th class="n">Contactadas</th>${['1º', '2º', '3º', '4º', '5º o más'].map((x) => `<th class="n">${x} intento</th>`).join('')}</tr></thead><tbody>` +
    filas.map(([c, e, n]) => `<tr${c === 'Total' ? ' style="font-weight:600"' : ''}><td>${escapeHtml(c)}</td><td class="n">${fmt(n)}</td>${
      e.map((x) => `<td class="n">${fmt(x)} <small style="color:var(--muted)">${pc(x, n)}</small></td>`).join('')}</tr>`).join('') + '</tbody></table></div>';
}

// Llamadas y commlogs por gestor en [d0, d1]: total y ranking (los que menos codifican primero).
const normGestor = (g) => String(g ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toUpperCase().replace(/\s+/g, ' ').replace(/\.0+$/, '');
// Solo commlogs de instalaciones de la BBDD y, si hay informe de llamadas, solo los días que lo tienen
// (así commlogs y llamadas son de los mismos días).
// Con llamadas por gestor, solo cuentan los gestores del informe de llamadas (los de Upsell), con todos sus commlogs.
function porGestor(d0, d1, logs, llamG, llamTot, ids) {
  const diasLl = new Set(Object.keys(llamTot).filter((d) => Object.keys(llamTot[d]).length));
  const gestLl = new Set();
  for (const [d, ag] of Object.entries(llamG)) if (d >= d0 && d <= d1) for (const g of Object.keys(ag)) gestLl.add(normGestor(g.split(' · ')[0]));
  if (gestLl.size) ids = null;
  const enRango = (d) => d0 && d1 && d >= d0 && d <= d1 && (!diasLl.size || diasLl.has(d));
  const g = {}, fila = (k, nombre) => (g[k] ||= { nombre, llamadas: 0, commlogs: 0, contactos: 0 });
  let commlogs = 0, conGestor = 0, llamadas = 0, diasLlamG = 0, hayGestor = false;
  for (const c of logs) {
    if (!c.fecha || c.tipo === 'ignorar') continue;
    if (!enRango(isoDia(c.fecha)) || (ids && !ids.has(String(c.id).trim().replace(/^0+/, '')))) continue;
    if (c.gestor) hayGestor = true;
    if (gestLl.size && !gestLl.has(normGestor(c.gestor))) continue;
    commlogs++;
    if (!c.gestor) continue;
    conGestor++;
    const x = fila(normGestor(c.gestor), String(c.gestor).trim());
    x.commlogs++;
    if (c.tipo === 'contacto') x.contactos++;
  }
  for (const [d, fr] of Object.entries(llamTot)) if (enRango(d)) llamadas += Object.values(fr).reduce((a, b) => a + b, 0);
  for (const [d, ag] of Object.entries(llamG)) {
    if (!enRango(d)) continue;
    diasLlamG++;
    for (const [clave, n] of Object.entries(ag)) {
      const [mat, ...resto] = clave.split(' · ');
      const x = fila(normGestor(mat), mat);
      x.llamadas += n;
      if (resto.length) x.nom = resto.join(' · ').replace(/\s*\([^)]*\)\s*$/, '');
    }
  }
  const lista = Object.values(g).map((x) => ({ ...x, pct: x.llamadas ? (100 * x.commlogs) / x.llamadas : null }));
  const dias = new Set();
  for (const d of diasLl) if (enRango(d)) dias.add(d);
  return { commlogs, conGestor, llamadas, diasLlamG, lista, nDias: dias.size, porGestorLl: gestLl.size > 0, hayGestor };
}
let frGestOrden = 'pct', frGestMes = (() => { try { return localStorage.getItem('vueltas.gest.mes') || ''; } catch { return ''; } })();
$('frGest').addEventListener('change', (e) => { if (e.target.id === 'frGestMes') { frGestMes = e.target.value; store('gest.mes', frGestMes); repintarFr(); } });
function bloqueGestores(v, i) {
  const G = v;
  if (!G) return '';
  const pc = (a, b) => (b ? fmt((100 * a) / b, 1) + ' %' : '—');
  const hayLlamG = G.diasLlamG > 0, hayGest = G.hayGestor;
  const orden = { pct: (a, b) => (a.pct ?? Infinity) - (b.pct ?? Infinity) || b.llamadas - a.llamadas,
    commlogs: (a, b) => a.commlogs - b.commlogs, llamadas: (a, b) => b.llamadas - a.llamadas }[hayLlamG ? frGestOrden : 'commlogs'];
  const lista = [...G.lista].sort(orden);
  const th = (k, txt) => `<th class="n"${hayLlamG ? ` data-gord="${k}" style="cursor:pointer"` : ''}>${txt}${frGestOrden === k && hayLlamG ? ' ▾' : ''}</th>`;
  return `<div style="display:flex; flex-wrap:wrap; align-items:center; gap:10px; margin-top:22px">
      <h3 class="chart-t" style="margin:0">Llamadas y commlogs por gestor <small>· todo Upsell (4PRO y Vencimiento), del ${fDia(v.d0)} al ${fDia(v.d1)}</small></h3>
      <label style="font-size:13px">Mes <select id="frGestMes">${v.meses.map((m) => `<option value="${m}"${m === v.mes ? ' selected' : ''}>${escapeHtml(nombreMes(m))}</option>`).join('')}</select></label></div>
    <div class="hero" style="margin:6px 0 10px">
      <div class="hk"><div class="l">Llamadas emitidas</div><div class="v">${G.llamadas ? fmt(G.llamadas) : '—'}</div><div class="s">informe de llamadas (skills de Upsell)</div></div>
      <div class="hk"><div class="l">Commlogs de Upsell</div><div class="v">${fmt(G.commlogs)}</div><div class="s">${G.porGestorLl ? 'de los gestores del informe de llamadas' : `de instalaciones de la BBDD de ${escapeHtml(nombreMes(v.bbMes))}`}${G.nDias ? `, los ${fmt(G.nDias)} días con informe de llamadas` : ''}</div></div>
      <div class="hk"><div class="l">Commlogs ÷ llamadas</div><div class="v">${pc(G.commlogs, G.llamadas)}</div><div class="s">qué parte de las llamadas se ha codificado</div></div>
    </div>
    ${!hayGest ? '<p class="status">Los commlogs guardados no traen el gestor: vuelve a subir el Excel de commlogs (con la columna cre_us) y saldrá el ranking.</p>' : ''}
    ${!hayLlamG ? `<p class="status">No hay llamadas por gestor de ${escapeHtml(nombreMes(v.mes))}: sube el informe de llamadas de este mes eligiendo la «Columna del gestor» (la matrícula). Mientras, el ranking es solo por commlogs de las instalaciones de la BBDD.</p>` : ''}
    ${lista.length ? `<div class="tablewrap" style="max-height:420px; overflow:auto"><table id="frG_${i}"><thead><tr><th>#</th><th>Matrícula</th><th>Nombre</th>${th('llamadas', 'Llamadas')}${th('commlogs', 'Commlogs')}
      ${th('pct', 'Commlogs ÷ llamadas')}<th class="n">Contactos</th><th class="n">% contacto (÷ commlogs)</th></tr></thead><tbody>` +
      lista.map((x, k) => `<tr><td>${k + 1}</td><td>${escapeHtml(x.nombre)}</td><td>${escapeHtml(x.nom || '—')}</td><td class="n">${x.llamadas ? fmt(x.llamadas) : '—'}</td><td class="n">${fmt(x.commlogs)}</td>
        <td class="n"><b>${x.pct == null ? '—' : fmt(x.pct, 1) + ' %'}</b></td><td class="n">${fmt(x.contactos)}</td><td class="n">${pc(x.contactos, x.commlogs)}</td></tr>`).join('') +
      '</tbody></table></div>' : ''}
    <p class="status" style="margin:4px 0 0">${hayLlamG ? 'Ordenado por commlogs ÷ llamadas, de menos a más: arriba los que menos codifican. Pulsa en una cabecera para cambiar el orden.' : 'Ordenado por commlogs, de menos a más.'}
      El gestor del commlog es cre_us; el de las llamadas, la columna elegida del informe. Si un gestor sale en dos filas (una con llamadas y otra con commlogs), es que no se llama igual en los dos ficheros.</p>`;
}
$('frGest').addEventListener('click', (e) => {
  const th = e.target.closest('th[data-gord]');
  if (th) { frGestOrden = th.dataset.gord; repintarFr(); }
});

// Cuadro «contacto único sobre tratado único» de una vista: de las instalaciones de la BBDD, cuántas se han
// tratado (al menos un intento), cuántas se han contactado y cuántas no, con el listado para descargar.
let frVistas = [];
const ESTADO_UNI = { contactada: 'Contactada', ilocalizada: 'Tratada sin contacto', sin_intentos: 'Sin tratar', excluida: 'Excluida' };
function tablaUnico(v, i, camps) {
  const filas = camps.filter((c) => v.uni[c]).map((c) => [c, v.uni[c]]);
  if (!filas.length) return '';
  if (filas.length > 1) {
    const t = { total: 0, excl: 0, cont: 0, noc: 0, sin: 0 };
    for (const [, x] of filas) for (const k of Object.keys(t)) t[k] += x[k];
    filas.push(['Total', t]);
  }
  const pc = (a, b) => (b ? fmt((100 * a) / b, 1) + ' %' : '—');
  const periodo = v.d0 === v.d1 ? 'el ' + fDia(v.d0) : `del ${fDia(v.d0)} al ${fDia(v.d1)}`;
  return `<h3 class="chart-t">Instalaciones contactadas <small>· cada instalación de la BBDD cuenta una vez, da igual los intentos, ${periodo}</small></h3>
    <div class="tablewrap"><table class="tUni"><thead><tr><th>Campaña</th><th class="n">Instalaciones BBDD</th><th class="n">Excluidas</th>
      <th class="n">Tratadas</th><th class="n">Contactadas</th><th class="n">Tratadas sin contacto</th><th class="n">Sin tratar</th>
      <th class="n">% contactadas<br><small>contactadas ÷ tratadas</small></th><th class="n">% BBDD contactada<br><small>contactadas ÷ gestionables</small></th></tr></thead><tbody>` +
    filas.map(([c, x]) => {
      const trat = x.cont + x.noc, gest = x.total - x.excl;
      return `<tr${c === 'Total' ? ' style="font-weight:600"' : ''}><td>${escapeHtml(c)}</td><td class="n">${fmt(x.total)}</td><td class="n">${fmt(x.excl)}</td>
        <td class="n">${fmt(trat)}</td><td class="n">${fmt(x.cont)}</td><td class="n">${fmt(x.noc)}</td><td class="n">${fmt(x.sin)}</td>
        <td class="n"><b>${pc(x.cont, trat)}</b></td><td class="n">${pc(x.cont, gest)}</td></tr>`;
    }).join('') + '</tbody></table></div>' +
    `<div style="display:flex; flex-wrap:wrap; margin:8px 0 4px; gap:6px; align-items:center"><span class="status">Descargar listado de instalaciones (CSV):</span>${
      filas.map(([c]) => `<button class="sec" data-uni="${i}" data-camp="${escapeHtml(c)}">${escapeHtml(c === 'Total' ? 'Todas' : c)}</button>`).join('')}</div>` +
    '<p class="status" style="margin:0 0 10px">Tratada = al menos un commlog de contacto o de ilocalizado en el periodo. El listado trae cada instalación con su estado: contactada, tratada sin contacto, sin tratar o excluida.</p>';
}
// Descarga del listado de instalaciones de una campaña (o de todas con «Total»).
$('frPaneles').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-uni]');
  if (!b) return;
  const v = frVistas[+b.dataset.uni], c = b.dataset.camp;
  if (!v) return;
  const det = Object.entries(v.uni).filter(([k]) => c === 'Total' || k === c).flatMap(([, x]) => x.det);
  const lines = ['Campaña;Instalación;Estado;Intentos;Primer contacto;Último commlog;BBDD',
    ...det.map((d) => [d[0], d[1], ESTADO_UNI[d[2]] || d[2], d[3], d[4], d[5], nombreBbdd(d[6])].join(';'))];
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob(['\ufeff' + lines.join('\n')], { type: 'text/csv' }));
  a.download = `instalaciones_contactadas_${c.replace(/\W+/g, '_')}_${v.d0}_${v.d1}.csv`;
  a.click();
});

// ---------- reporte de contactación (RBE): el cuadro que se reporta ----------
// Cada BBDD empieza a llamarse el último lunes del mes anterior; la semana k va de ese lunes + 7·(k-1)
// al viernes. Dos formas de contar: en base a tratado (suma de cada día, como el reporte diario) y contacto único.
const REP_FILAS = [
  ['csin', 'COMPE sin OPC'], ['ccon', 'COMPE con OPC'], ['cmix', 'COMPE con y sin OPC (sin separar)'], ['ctot', 'Total COMPETENCIA', true],
  ['tcon', 'TMK con OPC'], ['tsin', 'TMK sin OPC'], ['tmix', 'TMK con y sin OPC (sin separar)'], ['ttot', 'Total TMK', true],
];
// Con/sin OPC por el nombre: «SIN_OCP» o «400» = sin OPC; «CON_OCP» o «93» = con OPC.
function grupoRep(nombre) {
  const n = String(nombre).toUpperCase();
  const mundo = /COMPE/.test(n) && !/TMK/.test(n) ? 'c' : /TMK/.test(n) ? 't' : '';
  if (!mundo) return '';
  const sin = /(^|[^A-Z])SIN[\s_]*O[PC][PC]/.test(n) || /(^|\D)400(\D|$)/.test(n);
  const con = /(^|[^A-Z])CON[\s_]*O[PC][PC]/.test(n) || /(^|\D)93(\D|$)/.test(n);
  return mundo + (sin ? 'sin' : con ? 'con' : 'mix');
}
// Si en una BBDD un mundo tiene una campaña marcada con/sin OPC y otra sin marcar, la sin marcar es la otra
// (p. ej. noviembre: «Tmk 400» es sin OPC y «TMK» la de con OPC).
function gruposRep(campanas) {
  const g = Object.fromEntries(Object.keys(campanas).map((c) => [c, grupoRep(c)]));
  for (const m of ['c', 't']) {
    const de = Object.values(g).filter((x) => x[0] === m);
    const tiene = (k) => de.includes(m + k);
    if (tiene('mix') && tiene('sin') && !tiene('con')) for (const c in g) if (g[c] === m + 'mix') g[c] = m + 'con';
    if (tiene('mix') && tiene('con') && !tiene('sin')) for (const c in g) if (g[c] === m + 'mix') g[c] = m + 'sin';
  }
  return g;
}
// Grupos del reporte de una BBDD: {clave: [campañas]}. RBE: con/sin OPC por mundo y sus totales.
// TakeOver: cada campaña por separado y el total.
function gruposDeBb(bb) {
  const out = {};
  if (PROG === 'to' || PROG === 'sa') {
    for (const c of Object.keys(bb.campanas)) out['k:' + c] = [c];
    out.tot = Object.keys(bb.campanas);
    return out;
  }
  const grupoDe = gruposRep(bb.campanas);
  for (const c of Object.keys(bb.campanas)) {
    const g = grupoDe[c];
    if (g) for (const k of [g, g[0] + 'tot']) (out[k] ||= []).push(c);
  }
  return out;
}
const filasRep = (campsTO) => (PROG === 'to' || PROG === 'sa'
  ? [...campsTO.map((c) => ['k:' + c, c]), ['tot', PROG === 'sa' ? 'Total Second Attempt' : 'Total TakeOver', true]] : REP_FILAS);
function inicioBbdd(mes) {
  const [y, m] = mes.split('-').map(Number);
  const d = new Date(y, m - 1, 0);
  while (d.getDay() !== 1) d.setDate(d.getDate() - 1);
  return isoDia(d);
}
const leerLs = (k, def) => { try { return localStorage.getItem('vueltas.' + k) ?? def; } catch { return def; } };
let repModo = leerLs('rep.modo', 'acum'), repBloques = [];
// Qué enseña cada casilla: el % (por defecto) o el N (contactadas / tratadas).
let repVer = leerLs('rep.ver', 'pct');
$('repVer').addEventListener('click', () => { repVer = repVer === 'pct' ? 'n' : 'pct'; store('rep.ver', repVer); pintarReporte(); });
for (const [btn, m] of [['repAcum', 'acum'], ['repSemanas', 'semanas'], ['repDias', 'dias']]) $(btn).addEventListener('click', () => { repModo = m; store('rep.modo', m); pintarReporte(); });
$('repSem').value = leerLs('rep.sem', '1');
$('repN').value = leerLs('rep.n', '5');
$('repSem').addEventListener('change', () => { store('rep.sem', $('repSem').value); pintarReporte(); });
$('repN').addEventListener('change', () => { store('rep.n', $('repN').value); pintarReporte(); });
$('repCopiar').addEventListener('click', async () => {
  // Se copia como tabla HTML (Excel la pega celda a celda, con los % como número) y como texto con tabuladores.
  const pctTxt = (v) => fmt(100 * v, 1) + '%';
  const tsv = repBloques.map((b) => [b.titulo, b.cab.join('\t'), ...b.filas.map((f) => f.celdas.map((c) => ('pct' in c ? pctTxt(c.pct) : c.txt)).join('\t'))].join('\n')).join('\n\n');
  const td = (c, neg) => ('pct' in c
    ? `<td style="mso-number-format:'0\\.0%';text-align:right${neg ? ';font-weight:bold' : ''}">${pctTxt(c.pct)}</td>`
    : `<td style="mso-number-format:'\\@'${neg ? ';font-weight:bold' : ''}">${escapeHtml(c.txt)}</td>`);
  const html = '<html><head><meta charset="utf-8"></head><body>' + repBloques.map((b) => `<table border="1" style="border-collapse:collapse">
    <tr><td colspan="${b.cab.length}" style="font-weight:bold">${escapeHtml(b.titulo)}</td></tr>
    <tr>${b.cab.map((h) => `<td style="font-weight:bold;background:#e4002b;color:#ffffff">${escapeHtml(h)}</td>`).join('')}</tr>
    ${b.filas.map((f) => `<tr>${f.celdas.map((c) => td(c, f.neg)).join('')}</tr>`).join('')}</table><br>`).join('') + '</body></html>';
  let ok = false;
  try {
    if (window.ClipboardItem && navigator.clipboard?.write) {
      await navigator.clipboard.write([new ClipboardItem({ 'text/html': new Blob([html], { type: 'text/html' }), 'text/plain': new Blob([tsv], { type: 'text/plain' }) })]);
      ok = true;
    }
  } catch {}
  if (!ok) {
    // Alternativa para navegadores que no dejan usar el portapapeles: copiar una selección.
    const div = document.createElement('div');
    div.style.cssText = 'position:fixed;left:-9999px;top:0';
    div.innerHTML = html;
    document.body.appendChild(div);
    const sel = getSelection(), rango = document.createRange();
    rango.selectNodeContents(div); sel.removeAllRanges(); sel.addRange(rango);
    try { ok = document.execCommand('copy'); } catch {}
    sel.removeAllRanges(); div.remove();
  }
  if (!ok) { try { await navigator.clipboard.writeText(tsv); ok = true; } catch {} }
  $('repCopiar').textContent = ok ? 'Copiado ✓' : 'No se pudo copiar';
  setTimeout(() => { $('repCopiar').textContent = 'Copiar para Excel'; }, 2000);
});

async function pintarReporte() {
  $('repTit').classList.remove('hidden');
  $('repCard').classList.remove('hidden');
  for (const [btn, m] of [['repAcum', 'acum'], ['repSemanas', 'semanas'], ['repDias', 'dias']]) $(btn).classList.toggle('sec', repModo !== m);
  $('repSemTxt').textContent = repModo === 'semanas' ? 'Hasta la semana' : 'Semana';
  $('repVer').textContent = repVer === 'pct' ? 'Ver N' : 'Ver %';
  // En «Por días» cada casilla lleva el % y el N juntos: el botón solo sirve en el acumulado.
  $('repVer').classList.toggle('hidden', repModo === 'dias');
  // BBDD mensuales (sin las adicionales con nombre): por defecto las tres últimas.
  const meses = Object.keys(indiceBbdd).filter((m) => /^\d{4}-\d{2}$/.test(m)).sort();
  let elegidos = (leerLs('rep.meses', '') || '').split(',').filter((m) => meses.includes(m));
  if (!elegidos.length) elegidos = meses.slice(-3);
  $('repMeses').innerHTML = '<b>BBDD:</b>' + meses.map((m) => `<label style="display:inline-flex; gap:4px; align-items:center; font-weight:400">
    <input type="checkbox" value="${m}"${elegidos.includes(m) ? ' checked' : ''}> ${escapeHtml(nombreBbdd(m))}</label>`).join('');
  $('repMeses').querySelectorAll('input').forEach((i) => i.addEventListener('change', () => {
    store('rep.meses', [...$('repMeses').querySelectorAll('input:checked')].map((x) => x.value).join(','));
    pintarReporte();
  }));
  const k = +$('repSem').value, n = +$('repN').value, ayer = ayerIso();
  for (const id of ['repModos', 'repVer', 'repCopiar']) $(id).classList.toggle('hidden', repVisualOn || (id === 'repVer' && repModo === 'dias'));
  $('rgModos').classList.toggle('hidden', !repVisualOn);
  $('repGraf').classList.toggle('hidden', !repVisualOn);
  $('repTablas').classList.toggle('hidden', repVisualOn);
  $('repVisual').textContent = repVisualOn ? 'Tablas' : 'Visual';
  if (repVisualOn) { $('repNota').textContent = ''; return pintarVisual(elegidos, k, n); }
  $('repTablas').innerHTML = '<p class="status">Calculando…</p>';
  const cols = [], campsTO = [];
  for (const mes of elegidos) {
    const lunes = sumarDias(inicioBbdd(mes), 7 * (k - 1));
    const diasSem = (j, m) => Array.from({ length: m }, (_, i) => sumarDias(sumarDias(inicioBbdd(mes), 7 * (j - 1)), i)).filter((d) => d <= ayer);
    // Por semanas: S1 … Sk (la última con los días elegidos) y el global de todas.
    const pers = repModo === 'semanas' ? Array.from({ length: k }, (_, j) => ({ etq: 'S' + (j + 1), dias: diasSem(j + 1, j + 1 === k ? n : 5) })) : null;
    if (pers) pers.push({ etq: 'Global', dias: pers.flatMap((p) => p.dias), global: true });
    const dias = pers ? pers.at(-1).dias : Array.from({ length: n }, (_, i) => sumarDias(lunes, i)).filter((d) => d <= ayer);
    if (!dias.length) { cols.push({ mes, dias, vacio: true, pers }); continue; }
    const [bb, ...porMes] = await Promise.all([bbddDe(mes), ...mesesEntre(dias[0], dias.at(-1)).map(logsParseados)]);
    // Solo días laborables (el global abarca fines de semana entre medias).
    const laborable = new Set(dias);
    const logs = [].concat(...porMes).filter((c) => !pers || (c.fecha && laborable.has(isoDia(c.fecha))));
    const grupos = {}, nombresGrupo = gruposDeBb(bb);
    for (const [g, cs] of Object.entries(nombresGrupo)) grupos[g] = new Set(cs.flatMap((c) => bb.campanas[c]));
    campsTO.push(...Object.keys(bb.campanas));
    const res = {};
    for (const [g, set] of Object.entries(grupos)) {
      const ids = [...set], v = ventanas(bb, nombresGrupo[g]);
      const u = calcular(ids, logs, dias[0], dias.at(-1), ...v).resumen, sd = sumaDiaria(ids, logs, dias[0], dias.at(-1), ...v);
      if (pers) {
        res[g] = { porSem: pers.map((p) => {
          if (!p.dias.length) return null;
          const a = p.dias[0], b = p.dias.at(-1);
          const uu = p.global ? u : calcular(ids, logs, a, b, ...v).resumen, ss = p.global ? sd : sumaDiaria(ids, logs, a, b, ...v);
          return { trat: { c: ss.contactadasDia, t: ss.tratadasDia }, unico: { c: uu.contactadas, t: uu.contactadas + uu.ilocalizadas } };
        }) };
        continue;
      }
      res[g] = {
        trat: { c: sd.contactadasDia, t: sd.tratadasDia },
        unico: { c: u.contactadas, t: u.contactadas + u.ilocalizadas },
        porDia: repModo === 'dias' ? dias.map((d) => { const r = delDia(ids, logs, d, ...v); return { c: r.contactadas, t: r.instLlamadas }; }) : null,
      };
    }
    cols.push({ mes, dias, res, pers });
  }
  const REP_FILAS = filasRep([...new Set(campsTO)]);
  const pc = (x) => (x && x.t ? `${fmt((100 * x.c) / x.t, 1)} %` : '—');
  const nn = (x) => (x && x.t ? `${fmt(x.c)} / ${fmt(x.t)}` : '');
  const val = (x) => (repModo === 'dias' ? (x && x.t ? `${pc(x)}<br><span style="color:var(--muted); font-size:12px">${nn(x)}</span>` : '—')
    : repVer === 'pct' ? pc(x) : x && x.t ? nn(x) : '—');
  const celda = (x) => (x ? val(x) : 'N/A');
  const etqCol = (c) => `${escapeHtml(nombreMes(c.mes).replace(/ de \d{4}$/, ''))} · S${k}`;
  const rango = (c) => (c.dias.length ? `${fDia(c.dias[0]).slice(0, 5)}–${fDia(c.dias.at(-1)).slice(0, 5)}` : 'sin días todavía');
  const DS = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];
  let html = '';
  // Lo mismo que se pinta, en bloques para copiar a Excel: {titulo, cab: [...], filas: [[nombre, celda…]]};
  // celda = {txt} o {pct} (número, para que Excel lo pegue como porcentaje).
  const bloques = [];
  const exp = (x) => (!x ? { txt: 'N/A' } : !x.t ? { txt: '—' } : repModo === 'dias' ? { txt: `${pc(x)} (${nn(x)})` }
    : repVer === 'pct' ? { pct: x.c / x.t } : { txt: nn(x) });
  const tabla = (titulo, sub, clave) => {
    if (repModo === 'semanas') {
      const scols = cols.flatMap((c) => (c.pers || []).map((p, j) => ({ c, p, j })));
      const rg = (p) => (p.dias.length ? `${fDia(p.dias[0]).slice(0, 5)}–${fDia(p.dias.at(-1)).slice(0, 5)}` : 'sin días');
      const mesC = (c) => escapeHtml(nombreMes(c.mes).replace(/ de \d{4}$/, ''));
      const st = (p, j, c) => (p.global ? ' style="background:var(--surface-2, rgba(127,127,127,.08)); font-weight:600"' : '') ;
      html += `<h3 class="chart-t">${titulo} <small>· ${sub}</small></h3><div class="tablewrap"><table><thead><tr><th>Campaña</th>${scols.map(({ c, p, j }) =>
        `<th class="n"${st(p, j, c)}>${mesC(c)} · ${p.etq}<br><span style="font-weight:400">${rg(p)}</span></th>`).join('')}</tr></thead><tbody>` +
        REP_FILAS.map(([g, nombre, neg]) => `<tr${neg ? ' style="font-weight:600"' : ''}><td>${nombre}</td>${scols.map(({ c, p, j }) =>
          `<td class="n"${st(p, j, c)}>${c.vacio || !p.dias.length ? '—' : c.res[g] ? val(c.res[g].porSem[j]?.[clave]) : 'N/A'}</td>`).join('')}</tr>`).join('') + '</tbody></table></div>';
      bloques.push({ titulo, cab: ['Campaña', ...scols.map(({ c, p }) => `${nombreMes(c.mes).replace(/ de \d{4}$/, '')} · ${p.etq} (${rg(p)})`)],
        filas: REP_FILAS.map(([g, nombre, neg]) => ({ neg, celdas: [{ txt: nombre }, ...scols.map(({ c, p, j }) =>
          (c.vacio || !p.dias.length ? { txt: '—' } : c.res[g] ? exp(c.res[g].porSem[j]?.[clave]) : { txt: 'N/A' }))] })) });
      return;
    }
    if (repModo === 'acum') {
      html += `<h3 class="chart-t">${titulo} <small>· ${sub}</small></h3><div class="tablewrap"><table><thead><tr><th>Campaña</th>${cols.map((c) =>
        `<th class="n">${etqCol(c)}<br><span style="font-weight:400">${rango(c)}</span></th>`).join('')}</tr></thead><tbody>` +
        REP_FILAS.map(([g, nombre, neg]) => `<tr${neg ? ' style="font-weight:600"' : ''}><td>${nombre}</td>${cols.map((c) =>
          `<td class="n">${c.vacio ? '—' : celda(c.res[g]?.[clave])}</td>`).join('')}</tr>`).join('') + '</tbody></table></div>';
      bloques.push({ titulo, cab: ['Campaña', ...cols.map((c) => `${nombreMes(c.mes).replace(/ de \d{4}$/, '')} · S${k} (${rango(c)})`)],
        filas: REP_FILAS.map(([g, nombre, neg]) => ({ neg, celdas: [{ txt: nombre }, ...cols.map((c) => (c.vacio ? { txt: '—' } : exp(c.res[g]?.[clave])))] })) });
    } else {
      const dcols = cols.flatMap((c) => c.dias.map((d, i) => ({ c, d, i })));
      html += `<h3 class="chart-t">${titulo} <small>· ${sub}</small></h3><div class="tablewrap"><table><thead><tr><th>Campaña</th>${dcols.map(({ c, d }) =>
        `<th class="n">${escapeHtml(nombreMes(c.mes).replace(/ de \d{4}$/, ''))}<br><span style="font-weight:400">${DS[parseFecha(d).getDay()]} ${fDia(d).slice(0, 5)}</span></th>`).join('')}</tr></thead><tbody>` +
        REP_FILAS.map(([g, nombre, neg]) => `<tr${neg ? ' style="font-weight:600"' : ''}><td>${nombre}</td>${dcols.map(({ c, i }) =>
          `<td class="n">${celda(c.res[g]?.porDia[i])}</td>`).join('')}</tr>`).join('') + '</tbody></table></div>';
      bloques.push({ titulo, cab: ['Campaña', ...dcols.map(({ c, d }) => `${nombreMes(c.mes).replace(/ de \d{4}$/, '')} ${DS[parseFecha(d).getDay()]} ${fDia(d).slice(0, 5)}`)],
        filas: REP_FILAS.map(([g, nombre, neg]) => ({ neg, celdas: [{ txt: nombre }, ...dcols.map(({ c, i }) => exp(c.res[g]?.porDia[i]))] })) });
    }
  };
  if (repModo === 'acum' || repModo === 'semanas') {
    tabla('Contacto en base a tratado (intentos)', 'una instalación cuenta cada día que se llama, como el cuadro diario', 'trat');
    tabla('Contacto único', 'cada instalación cuenta una sola vez en esos días', 'unico');
  } else {
    tabla('Contactación por día', 'en un solo día el contacto en base a tratado y el contacto único coinciden', 'trat');
  }
  $('repTablas').innerHTML = html;
  repBloques = bloques;
  $('repNota').textContent = (repModo === 'semanas' ? 'Por semanas: cada semana de lunes a viernes y, a la derecha de cada mes, el Global de todas juntas (el contacto único global cuenta cada instalación una vez en todo el periodo). ' : '') +
    'Cada BBDD empieza el último lunes del mes anterior (la BBDD de noviembre, el 26/10). Solo días de lunes a viernes y hasta ayer. ' +
    (PROG === 'sa' ? 'Second Attempt: solo cuentan los commlogs con key2 R_TLC001–R_TLC016 o R_REFE09; R_ILOC01/02 no contacto y R_NOU_04 exclusión. '
      : PROG === 'to' ? 'TakeOver: cada campaña cuenta sus commlogs (Cesión: key2 R_LEA007 / R_SEG007; Referido: R_LEA008 / R_SEG008), cada instalación desde su fecha de carga. '
      : '«Sin separar» son las BBDD que no distinguen con/sin OPC (p. ej. septiembre y octubre); TMK incluye TMK PILOTO. ') +
    '% = contactadas / tratadas; con «Ver N» se ven contactadas / tratadas.';
}

// ---------- Upsell Vencimiento: contactación por tiempo hablado (CSV de llamadas) ----------
// Cada llamada del CSV: contacto si el tiempo hablado es de 10 s o más. Sin cruzar con la BBDD.
// Servicio: Upselling_tecnicos = Vencimiento ('V'), Vencimiento_genérico = 4PRO ('4').
const DET_UMBRAL = 10;
const servDe = (v) => { const c = campDeSkill(v); return c === '4PRO' ? '4' : c === 'Vencimiento' ? 'V' : ''; };
const cacheDet = {};
const detDeMes = (m) => (cacheDet[m] ||= api('/api/detalle?mes=' + m).catch(() => ({})));
$('fDet').addEventListener('change', async (e) => {
  const f = e.target.files[0];
  if (!f) return;
  try {
    $('stDet').textContent = `Leyendo ${f.name}…`;
    const lineas = (await f.text()).replace(/^\ufeff/, '').split(/\r?\n/).filter((l) => l.trim());
    const sep = (lineas[0].match(/;/g) || []).length >= (lineas[0].match(/,/g) || []).length ? ';' : ',';
    // Campos entre comillas (con el separador dentro o comillas dobladas) o sin comillas.
    const partir = (l) => { const out = []; let cur = '', q = false;
      for (let i = 0; i < l.length; i++) { const ch = l[i];
        if (q) { if (ch === '"' && l[i + 1] === '"') { cur += '"'; i++; } else if (ch === '"') q = false; else cur += ch; }
        else if (ch === '"') q = true; else if (ch === sep) { out.push(cur); cur = ''; } else cur += ch; }
      out.push(cur); return out; };
    // Teléfono sin prefijos: 0034…, 34… (11 cifras) y ceros delante; «0000» o mal formado queda vacío.
    const telLimpio = (t) => { let d = String(t).replace(/\D/g, '').replace(/^0+/, ''); if (d.length === 11 && d.startsWith('34')) d = d.slice(2); return d.length >= 6 && /^[0-9]+$/.test(d) && !/[eE]/.test(String(t)) ? d : ''; };
    const cab = partir(lineas[0]).map(normCol);
    const col = (p) => cab.findIndex((c) => p.test(c));
    const cF = col(/^fecha$/), cH = col(/^hora$/), cT = col(/^telefonodestino/), cM = col(/^matricula$/), cS = col(/^tiempohablado/), cV = col(/^serviciosaliente/);
    const faltan = [[cF, 'Fecha'], [cH, 'Hora'], [cS, 'Tiempo Hablado (Talk)']].filter(([c]) => c < 0).map(([, n]) => n);
    if (faltan.length) throw new Error('no encuentro la(s) columna(s) ' + faltan.join(', '));
    const porMes = {};
    let n = 0, malas = 0;
    for (const l of lineas.slice(1)) {
      const r = partir(l), d = parseFecha(r[cF]);
      if (!d) { malas++; continue; }
      const dia = isoDia(d), hora = (String(r[cH] || '').match(/(\d{1,2}):(\d{2})/) || []);
      const fila = [hora.length ? hora[1].padStart(2, '0') + ':' + hora[2] : '', cT >= 0 ? telLimpio(r[cT]) : '', cM >= 0 ? String(r[cM]).trim() : '',
        cV >= 0 ? servDe(r[cV]) : '', Number(String(r[cS]).replace(',', '.')) || 0];
      ((porMes[dia.slice(0, 7)] ||= {})[dia] ||= []).push(fila);
      n++;
    }
    const meses = Object.keys(porMes).sort();
    if (!meses.length) throw new Error('no saco ninguna llamada con fecha');
    // Cloudflare solo deja escribir el índice una vez por segundo: entre mes y mes se espera y, si aun así
    // rechaza la escritura, se reintenta.
    const espera = (ms) => new Promise((r) => setTimeout(r, ms));
    for (const [i, m] of meses.entries()) {
      $('stDet').textContent = `Guardando ${nombreMes(m)} (${i + 1}/${meses.length})…`;
      for (let intento = 1; ; intento++) {
        try {
          await api('/api/detalle?mes=' + m, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ dias: porMes[m] }) });
          break;
        } catch (err) {
          if (intento >= 4) throw new Error(`no se pudo guardar ${nombreMes(m)} (${String(err.message).slice(0, 80)})`);
          $('stDet').textContent = `Guardando ${nombreMes(m)}: reintento ${intento}…`;
          await espera(2000 * intento);
        }
      }
      delete cacheDet[m];
      if (i < meses.length - 1) await espera(1200);
    }
    $('stDet').textContent = `Guardadas ${fmt(n)} llamadas de ${meses.map(nombreMes).join(', ')}` + (malas ? ` (${fmt(malas)} filas sin fecha ignoradas)` : '') + '.';
    e.target.value = '';
    pintarDetalle();
  } catch (err) {
    $('stDet').textContent = 'Error leyendo el CSV: ' + err.message;
  }
});
// BBDD de Vencimiento y 4PRO del mes (instalación y teléfonos), solo para el contacto único «en base a la BBDD».
const cacheDetBb = {};
const detBbDeMes = (m) => (cacheDetBb[m] ||= api('/api/detalle?tipo=bb&mes=' + m).catch(() => ({})));
const telNorm = (t) => { const s = String(t ?? ''); if (/e/i.test(s)) return ''; let d = s.replace(/\.0+$/, '').replace(/\D/g, '').replace(/^0+/, ''); if (d.length === 11 && d.startsWith('34')) d = d.slice(2); return d.length >= 6 ? d : ''; };
let detBbCarga = null;
$('fDetBb').addEventListener('change', async (e) => {
  const f = e.target.files[0];
  detBbCarga = null; $('btnDetBb').disabled = true;
  if (!f) return;
  try {
    $('stDetBb').textContent = `Leyendo ${f.name}…`;
    const wb = XLSX.read(await f.arrayBuffer(), { dense: true });
    const inst = {}, porCamp = { 4: 0, V: 0 };
    let sinTel = 0;
    for (const nombre of wb.SheetNames) {
      const camp = /4\s*pro/i.test(nombre) ? '4' : /venc/i.test(nombre) ? 'V' : '';
      if (!camp) continue;
      const rows = XLSX.utils.sheet_to_json(wb.Sheets[nombre], { defval: '', raw: true });
      const cols = Object.keys(rows[0] || {});
      const ci = cols.find((c) => normCol(c) === 'numerodeinstalacion') || cols.find((c) => P_ID.some((p) => p.test(c.trim())));
      const ct = cols.filter((c) => /^(phone|telefono|misc46)/.test(normCol(c)));
      if (!ci) continue;
      for (const r of rows) {
        const id = String(r[ci] ?? '').trim().replace(/\.0+$/, '');
        if (!id) continue;
        const tels = [...new Set(ct.map((c) => telNorm(r[c])).filter(Boolean))];
        if (!tels.length) sinTel++;
        if (!inst[id]) porCamp[camp]++;
        inst[id] = [camp, [...new Set([...(inst[id]?.[1] || []), ...tels])]];
      }
    }
    if (!Object.keys(inst).length) throw new Error('no encuentro las pestañas de 4PRO y Vencimiento con Numero_de_Instalacion');
    detBbCarga = inst;
    $('detBbMes').value = mesDeNombre(f.name) || $('detBbMes').value;
    $('stDetBb').textContent = `4PRO: ${fmt(porCamp[4])} instalaciones · Vencimiento: ${fmt(porCamp.V)}` + (sinTel ? ` · ${fmt(sinTel)} sin teléfono` : '') +
      ($('detBbMes').value ? '' : ' — elige el mes');
    $('btnDetBb').disabled = false;
  } catch (err) {
    $('stDetBb').textContent = 'Error leyendo la BBDD: ' + err.message;
  }
});
$('btnDetBb').addEventListener('click', async () => {
  const mes = $('detBbMes').value;
  if (!detBbCarga || !mes) { $('stDetBb').textContent = 'Elige el mes de la BBDD.'; return; }
  $('btnDetBb').disabled = true;
  try {
    await api('/api/detalle?tipo=bb&mes=' + mes, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ inst: detBbCarga }) });
    delete cacheDetBb[mes];
    $('stDetBb').textContent = `Guardada la BBDD de ${nombreMes(mes)} (${fmt(Object.keys(detBbCarga).length)} instalaciones).`;
    detBbCarga = null; $('fDetBb').value = '';
    pintarDetalle();
  } catch (err) {
    $('stDetBb').textContent = 'Error guardando: ' + String(err.message).slice(0, 120);
    $('btnDetBb').disabled = false;
  }
});
let detUni = 'tel';
for (const [btn, u] of [['detUT', 'tel'], ['detUB', 'bbdd']]) $(btn).addEventListener('click', () => { detUni = u; pintarDetalle(); });

// Vista: por meses (todo lo que hay), por semanas o por días del mes elegido.
let detCamp = '', detVista = 'dias', detMesElegido = '';
for (const [btn, c] of [['detJ', ''], ['det4', '4'], ['detV', 'V']]) $(btn).addEventListener('click', () => { detCamp = c; pintarDetalle(); });
for (const [btn, v] of [['detVM', 'mes'], ['detVS', 'sem'], ['detVD', 'dias']]) $(btn).addEventListener('click', () => { detVista = v; pintarDetalle(); });
$('detMes').addEventListener('change', () => { detMesElegido = $('detMes').value; pintarDetalle(); });
async function pintarDetalle() {
  if (ESP !== 'up') return;
  const idx = await api('/api/detalle').catch(() => []);
  // No depende de la BBDD ni de los commlogs: se enseña siempre.
  $('res').classList.remove('hidden'); $('vacio').classList.add('hidden');
  $('detTit').classList.remove('hidden'); $('detCard').classList.remove('hidden');
  for (const [btn, c] of [['detJ', ''], ['det4', '4'], ['detV', 'V']]) $(btn).classList.toggle('sec', detCamp !== c);
  if (!idx.length) {
    for (const id of ['detKpis', 'detDias', 'detFr', 'detGest', 'detLeyDia', 'detInt', 'detIntT']) $(id).innerHTML = '';
    $('detNota').innerHTML = 'Todavía no hay detalle de llamadas. Sube el CSV en <a href="#origenes" style="color:var(--brand)">＋ Añadir orígenes</a>.';
    return;
  }
  // Periodo: con «Por meses», todos los meses con datos; si no, el mes elegido (por defecto el último).
  const mesesIdx = idx.map((i) => i.mes).sort();
  if (!mesesIdx.includes(detMesElegido)) detMesElegido = mesesIdx.at(-1);
  $('detMes').innerHTML = [...mesesIdx].reverse().map((m) => `<option value="${m}"${m === detMesElegido ? ' selected' : ''}>${escapeHtml(nombreMes(m))}</option>`).join('');
  for (const [btn, v] of [['detVM', 'mes'], ['detVS', 'sem'], ['detVD', 'dias']]) $(btn).classList.toggle('sec', detVista !== v);
  $('detMesLbl').classList.toggle('hidden', detVista === 'mes');
  const meses = detVista === 'mes' ? mesesIdx : [detMesElegido];
  const finMesDe = (m) => { const [y, mm] = m.split('-').map(Number); return isoDia(new Date(y, mm, 0)); };
  const d0 = meses[0] + '-01', d1 = finMesDe(meses.at(-1));
  const datos = Object.assign({}, ...(await Promise.all(meses.map(detDeMes))));
  const nombres = {};
  for (const m of meses) for (const ag of Object.values(await llamDeMes(m, 'llamg'))) for (const k of Object.keys(ag)) { const [id, ...r] = k.split(' · '); if (r.length) nombres[normGestor(id)] = r.join(' · '); }
  const dias = Object.keys(datos).filter((d) => d >= d0 && d <= d1).sort();
  const vale = (f) => !detCamp || f[3] === detCamp;
  const ok = (t) => /^\d{6,}$/.test(t) && !/^0+$/.test(t);
  // Totales
  let ll = 0, co = 0, seg = 0;
  const tel = new Set(), telC = new Set(), porDia = {}, porFr = {}, porG = {};
  const acum = (o, k, f, cont) => { const x = (o[k] ||= { n: 0, c: 0, seg: 0, V: [0, 0], 4: [0, 0] }); x.n++; if (cont) { x.c++; x.seg += f[4]; } if (f[3]) { x[f[3]][1]++; if (cont) x[f[3]][0]++; } };
  for (const d of dias) for (const f of datos[d]) {
    if (!vale(f)) continue;
    const cont = f[4] >= DET_UMBRAL;
    ll++; if (cont) { co++; seg += f[4]; }
    if (ok(f[1])) { tel.add(f[1]); if (cont) telC.add(f[1]); }
    acum(porDia, d, f, cont);
    if (f[0]) { const [h, mi] = f[0].split(':').map(Number); acum(porFr, franjaDe(h * 60 + mi), f, cont); }
    acum(porG, normGestor(f[2]) || '(sin matrícula)', f, cont);
  }
  const pc = (a, b) => (b ? fmt((100 * a) / b, 1) + ' %' : '—');
  // Contacto único «en base a la BBDD»: cada instalación de la BBDD del mes de la llamada cuenta una vez;
  // tratada si se llamó a alguno de sus teléfonos, contactada si alguna de esas llamadas tiene 10 s o más.
  for (const [btn, u] of [['detUT', 'tel'], ['detUB', 'bbdd']]) $(btn).classList.toggle('sec', detUni !== u);
  let uniTile;
  if (detUni === 'bbdd') {
    const bbs = Object.fromEntries(await Promise.all(meses.map(async (m) => [m, await detBbDeMes(m)])));
    const conBb = meses.filter((m) => Object.keys(bbs[m]).length);
    if (!conBb.length) {
      uniTile = ['Contacto único (BBDD)', '—', `No hay BBDD de ${meses.length > 1 ? 'estos meses' : nombreMes(meses[0])}: súbela en «Añadir orígenes»`];
    } else {
      const trat = new Set(), cont = new Set(), porTelMes = {};
      let total = 0;
      for (const m of conBb) {
        const ix = (porTelMes[m] = {});
        for (const [id, [camp, tels]] of Object.entries(bbs[m])) {
          if (detCamp && camp !== detCamp) continue;
          total++;
          for (const t of tels) (ix[t] ||= []).push(m + '|' + id);
        }
      }
      for (const d of dias) {
        const ix = porTelMes[d.slice(0, 7)];
        if (!ix) continue;
        for (const f of datos[d]) {
          if (!vale(f) || !ix[f[1]]) continue;
          for (const k of ix[f[1]]) { trat.add(k); if (f[4] >= DET_UMBRAL) cont.add(k); }
        }
      }
      const faltan = meses.filter((m) => !conBb.includes(m));
      uniTile = ['Contacto único (BBDD)', pc(cont.size, trat.size), `${fmt(cont.size)} de ${fmt(trat.size)} instalaciones llamadas · <b>${pc(cont.size, total)} de toda la BBDD contactada</b> (${fmt(cont.size)} de ${fmt(total)}) · ${fmt(total - trat.size)} sin llamar` +
        (faltan.length ? ` · sin BBDD: ${faltan.map(nombreMes).join(', ')}` : '')];
    }
  } else {
    uniTile = ['Contacto único (teléfonos)', pc(telC.size, tel.size), `${fmt(telC.size)} de ${fmt(tel.size)} teléfonos distintos`];
  }
  const campTxt = detCamp === '4' ? '4PRO (Vencimiento_genérico)' : detCamp === 'V' ? 'Vencimiento (Upselling_tecnicos)' : 'las dos campañas';
  $('stDetRes').textContent = `${detVista === 'mes' ? `${nombreMes(meses[0])} – ${nombreMes(meses.at(-1))}` : nombreMes(meses[0])} · ${fmt(dias.length)} días con llamadas · ${campTxt}`;
  const tile = (l, v, s) => `<div class="hk"><div class="l">${l}</div><div class="v">${v}</div><div class="s">${s}</div></div>`;
  $('detKpis').innerHTML = tile('% de contacto', pc(co, ll), `${fmt(co)} contactos (≥10 s hablados) de ${fmt(ll)} llamadas`) +
    tile(...uniTile) +
    tile('Tiempo hablado medio', co ? `${Math.floor(seg / co / 60)}:${String(Math.round((seg / co) % 60)).padStart(2, '0')}` : '—', 'en las llamadas de contacto (min:seg)');
  // Gráfica por día, semana (lunes a domingo, dentro del mes) o mes: línea roja del total y, con «Juntas», 4PRO y Vencimiento en gris.
  const conDatos = dias.filter((d) => porDia[d]);
  const grupos = [];
  const lunesDe = (d) => { const f = parseFecha(d), w = (f.getDay() + 6) % 7; f.setDate(f.getDate() - w); return isoDia(f); };
  for (const d of conDatos) {
    const k = detVista === 'mes' ? d.slice(0, 7) : detVista === 'sem' ? lunesDe(d) : d;
    if (!grupos.length || grupos.at(-1).k !== k) grupos.push({ k, dias: [] });
    grupos.at(-1).dias.push(d);
  }
  const corto = (m) => nombreMes(m).replace(/ de \d{4}$/, '').slice(0, 3);
  const puntos = grupos.map((g, i) => ({ etq: detVista === 'mes' ? corto(g.k) : detVista === 'sem' ? `S${i + 1} ${fDia(g.dias[0]).slice(0, 5)}–${fDia(g.dias.at(-1)).slice(0, 5)}` : fDia(g.k).slice(0, 5),
    sub: '', mes: g.dias[0].slice(0, 7), dias: g.dias }));
  const sumaG = (ds) => ds.reduce((a, d) => { const x = porDia[d]; a.n += x.n; a.c += x.c; a.V[0] += x.V[0]; a.V[1] += x.V[1]; a[4][0] += x[4][0]; a[4][1] += x[4][1]; return a; }, { n: 0, c: 0, V: [0, 0], 4: [0, 0] });
  $('detGrafTit').textContent = `% de contacto por ${detVista === 'mes' ? 'mes' : detVista === 'sem' ? 'semana' : 'día'}`;
  const serie = (x, k) => { const [c, n] = k === 'tot' ? [x.c, x.n] : x[k]; return { trat: n ? (100 * c) / n : null, ntrat: [c, n] }; };
  const filas = detCamp ? [['tot', detCamp === '4' ? '4PRO' : 'Vencimiento', true]] : [['4', '4PRO'], ['V', 'Vencimiento'], ['tot', 'Juntas', true]];
  const datosDia = puntos.map((p) => { const x = sumaG(p.dias); return { res: Object.fromEntries(filas.map(([g]) => [g, serie(x, g)])) }; });
  const estilo = (g) => (g === 'tot' ? { c: 'var(--brand)', w: 3.2, d: '' } : { c: 'var(--s2)', w: 1.6, d: '', gris: true });
  $('detLeyDia').innerHTML = filas.map(([g, nombre]) => `<span style="white-space:nowrap"><i style="background:${estilo(g).c}; height:${g === 'tot' ? 4 : 2}px; width:18px; vertical-align:3px"></i>${nombre}</span>`).join('');
  if (puntos.length) graficaRg($('detDias'), puntos, datosDia, filas, 'trat', estilo); else $('detDias').innerHTML = '<p class="status">Sin llamadas en esas fechas.</p>';
  // Por franja.
  const fr = Object.keys(porFr).sort().map((k) => ({ franja: k, ...porFr[k] }));
  const maxN = Math.max(1, ...fr.map((f) => f.n));
  const pctF = (f) => (f.n ? (100 * f.c) / f.n : 0);
  const maxP = Math.max(1, ...fr.filter((f) => f.n >= maxN * 0.05).map(pctF));
  if (fr.length) graficaFranjas($('detFr'), fr, [{ c: 'p', color: 'var(--c3)' }], {
    valor: pctF, ymax: maxP, fmtEje: (x) => fmt(x) + ' %', linea: { valor: (f) => f.n, color: 'var(--text-2)', ymax: maxN },
    etiqueta: (f) => (f.n ? fmt(pctF(f), 0) + '%' : ''),
    tooltip: (f) => `${tramo(f.franja)}\n${fmt(pctF(f), 1)} % de contacto\n${fmt(f.c)} contactos de ${fmt(f.n)} llamadas`,
  }); else $('detFr').innerHTML = '';
  // Intentos por teléfono: la 1.ª, 2.ª… llamada a cada teléfono en el rango (por fecha y hora).
  const MAXI = 6, intent = Array.from({ length: MAXI }, () => ({ n: 0, c: 0 })), primer = Array(MAXI).fill(0);
  const porTel = {};
  for (const d of dias) for (const f of datos[d]) if (vale(f) && ok(f[1])) (porTel[f[1]] ||= []).push([d + ' ' + f[0], f[4] >= DET_UMBRAL]);
  let telCont = 0;
  for (const ls of Object.values(porTel)) {
    ls.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
    let pri = -1;
    ls.forEach(([, cont], i) => { const k = Math.min(i, MAXI - 1); intent[k].n++; if (cont) { intent[k].c++; if (pri < 0) pri = k; } });
    if (pri >= 0) { primer[pri]++; telCont++; }
  }
  const etqI = (i) => (i === MAXI - 1 ? `${MAXI}.º o más` : `${i + 1}.º`);
  barras($('detInt'), intent.map((x, i) => ({
    label: etqI(i) + ' intento', segs: [{ v: x.n ? (100 * x.c) / x.n : 0, c: 'var(--brand)' }], top: x.n ? fmt((100 * x.c) / x.n, 1) + ' %' : '—',
    tip: `${etqI(i)} intento a cada teléfono\n${fmt(x.c)} descuelgues (≥${DET_UMBRAL} s) de ${fmt(x.n)} llamadas · ${pc(x.c, x.n)}`,
  })), 100);
  $('detIntT').innerHTML = '<thead><tr><th>Intento</th><th class="n">Llamadas</th><th class="n">Descuelgues (≥10 s)</th><th class="n">% descuelgue</th><th class="n">Teléfonos contactados por 1.ª vez en este intento</th><th class="n">% de los contactados</th></tr></thead><tbody>' +
    intent.map((x, i) => `<tr><td>${etqI(i)}</td><td class="n">${fmt(x.n)}</td><td class="n">${fmt(x.c)}</td><td class="n"><b>${pc(x.c, x.n)}</b></td><td class="n">${fmt(primer[i])}</td><td class="n">${pc(primer[i], telCont)}</td></tr>`).join('') + '</tbody>';
  // Por gestor: de menos a más % de contacto.
  const gs = Object.entries(porG).map(([k, x]) => ({ k, ...x })).sort((a, b) => b.n - a.n);
  $('detGest').innerHTML = '<thead><tr><th>Matrícula</th><th>Nombre</th><th class="n">Llamadas</th><th class="n">Contactos (≥10 s)</th><th class="n">% contacto</th><th class="n">Hablado medio</th></tr></thead><tbody>' +
    gs.map((x) => `<tr><td>${escapeHtml(x.k)}</td><td>${escapeHtml(nombres[x.k] || '—')}</td><td class="n">${fmt(x.n)}</td><td class="n">${fmt(x.c)}</td><td class="n"><b>${pc(x.c, x.n)}</b></td>
      <td class="n">${x.c ? `${Math.floor(x.seg / x.c / 60)}:${String(Math.round((x.seg / x.c) % 60)).padStart(2, '0')}` : '—'}</td></tr>`).join('') + '</tbody>';
  $('detNota').textContent = `Contacto = llamada con ${DET_UMBRAL} segundos o más de tiempo hablado (Tiempo Hablado / Talk); menos de ${DET_UMBRAL} es no contacto. ` +
    'Sale directamente del CSV de llamadas, sin cruzar con la BBDD. Intento = la 1.ª, 2.ª… llamada a un mismo teléfono dentro del periodo elegido (el mes, o todo con «Por meses»). Contacto único = teléfonos distintos con alguna llamada de contacto ÷ teléfonos distintos llamados (sin los teléfonos a 0 o mal formados). ' +
    'Upselling_tecnicos = Vencimiento; Vencimiento_genérico = 4PRO.';
}

// ---------- visual del reporte: % de contactación en líneas ----------
// Campañas en gris; los totales (todo COMPE, todo TMK / total TakeOver) en rojo y con su %.
// Modos: por días (los días de la semana elegida de cada mes), semanas acumuladas (S1…Sk de cada mes, cada punto
// acumula desde la S1) y meses acumulados (cada BBDD del año entera, solo los totales).
let repVisualOn = false, rgModo = leerLs('rg.modo', 'sem'), rgMed = leerLs('rg.med', 'trat');
$('repVisual').addEventListener('click', () => { repVisualOn = !repVisualOn; pintarReporte(); });
for (const [btn, m] of [['rgDias', 'dias'], ['rgSem', 'sem'], ['rgMes', 'mes']]) $(btn).addEventListener('click', () => { rgModo = m; store('rg.modo', m); pintarReporte(); });
for (const [btn, m] of [['rgTrat', 'trat'], ['rgUni', 'unico']]) $(btn).addEventListener('click', () => { rgMed = m; store('rg.med', m); pintarReporte(); });
const cacheRg = {};
// % por grupo de una BBDD en unos días laborables concretos.
async function datosRg(mes, dias) {
  const key = PROG + '|' + mes + '|' + dias.join(',');
  if (cacheRg[key]) return cacheRg[key];
  const [bb, ...porMes] = await Promise.all([bbddDe(mes), ...mesesEntre(dias[0], dias.at(-1)).map(logsParseados)]);
  const lab = new Set(dias);
  const logs = [].concat(...porMes).filter((c) => c.fecha && lab.has(isoDia(c.fecha)));
  const res = {};
  for (const [g, cs] of Object.entries(gruposDeBb(bb))) {
    const ids = [...new Set(cs.flatMap((c) => bb.campanas[c]))], v = ventanas(bb, cs);
    const u = calcular(ids, logs, dias[0], dias.at(-1), ...v).resumen, sd = sumaDiaria(ids, logs, dias[0], dias.at(-1), ...v);
    const tu = u.contactadas + u.ilocalizadas;
    res[g] = { trat: sd.tratadasDia ? (100 * sd.contactadasDia) / sd.tratadasDia : null, unico: tu ? (100 * u.contactadas) / tu : null,
      ntrat: [sd.contactadasDia, sd.tratadasDia], nunico: [u.contactadas, tu] };
  }
  return (cacheRg[key] = { res, camps: Object.keys(bb.campanas) });
}
const laborables = (a, b) => { const out = []; for (let d = a; d <= b; d = sumarDias(d, 1)) { const w = parseFecha(d).getDay(); if (w && w < 6) out.push(d); } return out; };
async function pintarVisual(elegidos, k, n) {
  for (const [btn, m] of [['rgDias', 'dias'], ['rgSem', 'sem'], ['rgMes', 'mes']]) $(btn).classList.toggle('sec', rgModo !== m);
  for (const [btn, m] of [['rgTrat', 'trat'], ['rgUni', 'unico']]) $(btn).classList.toggle('sec', rgMed !== m);
  $('rgMeds').classList.toggle('hidden', rgModo === 'dias');
  $('rgChart').innerHTML = '<p class="status">Calculando…</p>';
  const ayer = ayerIso(), corto = (m) => nombreMes(m).replace(/ de \d{4}$/, '').slice(0, 3);
  const DS = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];
  const puntos = [];   // {etq, sub, mes, dias}
  if (rgModo === 'dias') {
    for (const mes of elegidos) for (const d of laborables(sumarDias(inicioBbdd(mes), 7 * (k - 1)), sumarDias(inicioBbdd(mes), 7 * (k - 1) + n - 1)))
      if (d <= ayer) puntos.push({ etq: `${DS[parseFecha(d).getDay()]} ${fDia(d).slice(0, 5)}`, sub: corto(mes), mes, dias: [d] });
  } else if (rgModo === 'sem') {
    for (const mes of elegidos) for (let j = 1; j <= k; j++) {
      const fin = sumarDias(inicioBbdd(mes), 7 * (j - 1) + (j === k ? n : 5) - 1);
      const dias = laborables(inicioBbdd(mes), fin < ayer ? fin : ayer);
      if (dias.length && sumarDias(inicioBbdd(mes), 7 * (j - 1)) <= ayer) puntos.push({ etq: `S${j}`, sub: corto(mes), mes, dias });
    }
  } else {
    const anyo = ayer.slice(0, 4);
    for (const mes of Object.keys(indiceBbdd).filter((m) => /^\d{4}-\d{2}$/.test(m) && m.startsWith(anyo)).sort()) {
      const [y, mm] = mes.split('-').map(Number), finMes = isoDia(new Date(y, mm, 0));
      const dias = laborables(inicioBbdd(mes), finMes < ayer ? finMes : ayer);
      if (dias.length) puntos.push({ etq: corto(mes), sub: '', mes, dias });
    }
  }
  if (!puntos.length) { $('rgChart').innerHTML = '<p class="status">No hay días con datos para esa selección.</p>'; $('rgLey').innerHTML = ''; return; }
  const datos = await Promise.all(puntos.map((p) => datosRg(p.mes, p.dias)));
  const med = rgModo === 'dias' ? 'trat' : rgMed;
  const filas = filasRep([...new Set(datos.flatMap((d) => d.camps))]).filter(([g, , neg]) => rgModo !== 'mes' || neg)
    .filter(([g]) => datos.some((d) => d.res[g]?.[med] != null));
  $('rgTit').innerHTML = `% de contactación ${med === 'trat' ? 'en base a tratado' : 'contacto único'} <small>· ${
    rgModo === 'dias' ? `días de la S${k} de cada mes` : rgModo === 'sem' ? 'acumulado de cada mes, de la S1 a cada semana' : `acumulado de cada BBDD de ${ayer.slice(0, 4)}`}</small>`;
  const rojos = filas.filter((f) => f[2]);
  const estilo = (g, i) => (g === 'ctot' || g === 'tot' ? { c: 'var(--brand)', w: 3.2, d: '' }
    : g === 'ttot' ? { c: 'var(--brand-ink)', w: 3.2, d: '7 4' } : { c: 'var(--s2)', w: 1.6, d: '', gris: true });
  $('rgLey').innerHTML = filas.map(([g, nombre], i) => { const e = estilo(g, i);
    return `<span style="white-space:nowrap"><i style="background:${e.c}; height:${e.gris ? 2 : 4}px; width:18px; vertical-align:3px"></i>${escapeHtml(nombre)}</span>`; }).join('');
  graficaRg($('rgChart'), puntos, datos, filas, med, estilo);
}
function graficaRg(el, puntos, datos, filas, med, estilo) {
  const W = Math.max(640, el.clientWidth || 1000), H = 360, ml = 44, mr = 205, mt = 22, mb = puntos.length > 14 ? 70 : 52;
  const vals = filas.flatMap(([g]) => datos.map((d) => d.res[g]?.[med])).filter((v) => v != null);
  const lo = Math.max(0, Math.floor((Math.min(...vals) - 3) / 5) * 5), hi = Math.min(100, Math.ceil((Math.max(...vals) + 3) / 5) * 5);
  const paso = hi - lo > 40 ? 10 : 5;
  const x = (i) => ml + (puntos.length === 1 ? (W - ml - mr) / 2 : ((W - ml - mr) * i) / (puntos.length - 1));
  const y = (v) => mt + (H - mt - mb) * (1 - (v - lo) / (hi - lo));
  let s = '';
  for (let v = lo; v <= hi; v += paso) s += `<line x1="${ml}" x2="${W - mr}" y1="${y(v)}" y2="${y(v)}" stroke="var(--border)"/>` +
    `<text x="${ml - 6}" y="${y(v) + 4}" text-anchor="end" font-size="11" fill="var(--muted)">${v} %</text>`;
  // Separación entre meses.
  puntos.forEach((p, i) => { if (i && p.mes !== puntos[i - 1].mes && p.sub) s += `<line x1="${(x(i) + x(i - 1)) / 2}" x2="${(x(i) + x(i - 1)) / 2}" y1="${mt}" y2="${H - mb}" stroke="var(--border)" stroke-dasharray="3 3"/>`; });
  const giro = puntos.length > 14;
  puntos.forEach((p, i) => {
    s += giro ? `<text transform="translate(${x(i)},${H - mb + 14}) rotate(-40)" text-anchor="end" font-size="10.5" fill="var(--muted)">${escapeHtml(p.sub ? p.sub + ' ' + p.etq : p.etq)}</text>`
      : `<text x="${x(i)}" y="${H - mb + 16}" text-anchor="middle" font-size="11" fill="var(--text-2)">${escapeHtml(p.etq)}</text>` +
        (p.sub && (i === 0 || p.mes !== puntos[i - 1].mes) ? `<text x="${x(i)}" y="${H - mb + 32}" text-anchor="middle" font-size="11" font-weight="600" fill="var(--muted)">${escapeHtml(p.sub)}</text>` : '');
  });
  // Primero las grises y encima las rojas; las rojas llevan su % en cada punto.
  const orden = [...filas].sort((a, b) => !!a[2] - !!b[2]);
  for (const [g, nombre, neg] of orden) {
    const e = estilo(g);
    let d = '', seguir = false;
    datos.forEach((dt, i) => { const v = dt.res[g]?.[med]; if (v == null) { seguir = false; return; } d += `${seguir ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)} `; seguir = true; });
    s += `<path d="${d}" fill="none" stroke="${e.c}" stroke-width="${e.w}" stroke-linejoin="round" stroke-linecap="round"${e.d ? ` stroke-dasharray="${e.d}"` : ''}/>`;
    if (!neg) {
      datos.forEach((dt, i) => { const v = dt.res[g]?.[med]; if (v != null) s += `<circle cx="${x(i)}" cy="${y(v)}" r="2.5" fill="${e.c}"/>`; });
      continue;
    }
    const abajo = g === 'ttot';
    datos.forEach((dt, i) => { const v = dt.res[g]?.[med]; if (v == null) return;
      s += `<circle cx="${x(i)}" cy="${y(v)}" r="3.5" fill="${e.c}" stroke="var(--surface)" stroke-width="1.5"/>` +
        `<text x="${x(i)}" y="${y(v) + (abajo ? 16 : -8)}" text-anchor="middle" font-size="11" font-weight="700" fill="${e.c}">${fmt(v, 0)}%</text>`; });
  }
  // Nombre de cada línea al final (en su último punto), separando las etiquetas para que no se monten.
  const fin = filas.map(([g, nombre, neg]) => {
    let i = datos.length - 1; while (i >= 0 && datos[i].res[g]?.[med] == null) i--;
    return i < 0 ? null : { g, nombre, neg, i, v: datos[i].res[g][med], y: y(datos[i].res[g][med]) };
  }).filter(Boolean).sort((a, b) => a.y - b.y);
  for (let j = 1; j < fin.length; j++) if (fin[j].y - fin[j - 1].y < 13) fin[j].y = fin[j - 1].y + 13;
  for (const f of fin) {
    const e = estilo(f.g);
    s += `<text x="${W - mr + 10}" y="${f.y + 4}" font-size="${f.neg ? 11.5 : 10.5}" font-weight="${f.neg ? 700 : 500}" fill="${f.neg ? e.c : 'var(--text-2)'}">${escapeHtml(f.nombre.replace(' (sin separar)', ' sin separar'))} ${f.neg ? '' : fmt(f.v, 0) + '%'}</text>`;
  }
  const bw = puntos.length > 1 ? (W - ml - mr) / (puntos.length - 1) : W - ml - mr;
  puntos.forEach((p, i) => { s += `<rect class="hit" data-i="${i}" x="${x(i) - bw / 2}" y="${mt}" width="${bw}" height="${H - mt - mb}" fill="transparent"/>`; });
  el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Evolución del % de contactación">${s}</svg>`;
  const nk = med === 'trat' ? 'ntrat' : 'nunico';
  el.querySelectorAll('.hit').forEach((h) => {
    const i = +h.dataset.i, p = puntos[i];
    const txt = `${p.sub ? p.sub + ' · ' : ''}${p.etq}  (${fDia(p.dias[0]).slice(0, 5)}–${fDia(p.dias.at(-1)).slice(0, 5)})\n` +
      filas.map(([g, nombre]) => { const r = datos[i].res[g]; return `${nombre}: ${r?.[med] == null ? '—' : `${fmt(r[med], 1)} % (${fmt(r[nk][0])} / ${fmt(r[nk][1])})`}`; }).join('\n');
    h.addEventListener('pointermove', (ev) => tip(txt, ev));
    h.addEventListener('pointerleave', () => tip(''));
  });
}

const slug = (t) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '').slice(0, 20);

$('btnGuardar').addEventListener('click', async () => {
  if (cargaTO) {
    $('btnGuardar').disabled = true;
    try {
      const meses = Object.keys(cargaTO).sort();
      for (const [i, m] of meses.entries()) {
        $('stCarga').textContent = `Guardando ${nombreMes(m)} (${i + 1}/${meses.length})…`;
        delete cacheBbdd['to|' + m];
        await api(urlBbdd('mes=' + m, 'to'), { method: 'PUT', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ mes: m, hastaHoy: true, campanas: cargaTO[m].campanas || { TakeOver: [...cargaTO[m].ids] }, cargas: cargaTO[m].cargas,
            desde: cargaTO[m].desde, nombre: cargaTO[m].nombre }) });
      }
      // El Excel antiguo (acumulado) sustituye todo lo anterior: se borran los meses que ya no vienen.
      // El de avisos (BENEFINA / BENEFIOK / BBDD TAKOS VACÍA) es de un mes: solo sustituye ese mes.
      const avisos = meses.some((m) => cargaTO[m].campanas);
      const viejos = avisos ? [] : (await api(urlBbdd('', 'to'))).map((i) => i.mes).filter((m) => !meses.includes(m));
      for (const m of viejos) {
        delete cacheBbdd['to|' + m];
        await api(urlBbdd('mes=' + m, 'to'), { method: 'DELETE' });
      }
      $('stCarga').textContent = (avisos ? `TakeOver de ${meses.map(nombreMes).join(', ')} sustituido` : `TakeOver sustituido: ${meses.length} BBDD (${nombreMes(meses[0])} – ${nombreMes(meses[meses.length - 1])})`) +
        (viejos.length ? ` · borradas ${viejos.length} que ya no venían en el Excel (${viejos.map(nombreMes).join(', ')})` : '') + '.';
      cargaTO = null;
      $('fBbdd').value = '';
      if (PROG === 'to') await cargarIndice(); else pintarDatos();
    } catch (err) {
      $('stCarga').textContent = 'Error guardando: ' + err.message;
      $('btnGuardar').disabled = false;
    }
    return;
  }
  const nombre = $('nombreCarga').value.trim(), desde = $('desdeCarga').value;
  // Con nombre propio se guarda como BBDD adicional del mes (no sustituye a la del mes).
  const mes = $('mesCarga').value && (nombre ? `${$('mesCarga').value}-${slug(nombre) || 'extra'}` : $('mesCarga').value);
  if (!carga || !mes) return;
  $('btnGuardar').disabled = true;
  $('stCarga').textContent = 'Guardando…';
  try {
    delete cacheBbdd[$('progCarga').value + '|' + mes];
    const prog = $('progCarga').value;
    await api(urlBbdd('mes=' + mes, prog), { method: 'PUT', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mes, nombre: nombre || undefined, desde: desde || undefined, campanas: carga }) });
    $('stCarga').textContent = `Guardada la BBDD ${nombre || nombreMes(mes)}${desde ? ` (commlogs desde ${desde.split('-').reverse().join('/')})` : ''}.`;
    $('nombreCarga').value = '';
    $('desdeCarga').value = '';
    $('fBbdd').value = '';
    carga = null;
    if (prog === PROG) await cargarIndice(mes);
    else pintarDatos();
  } catch (err) {
    $('stCarga').textContent = 'Error guardando: ' + err.message;
    $('btnGuardar').disabled = false;
  }
});

// ---------- rango de fechas ----------
function aplicarRango() {
  if (!$('mes').value) return;
  const r = rangoBbdd($('mes').value);
  $('desde').value = r.desde;
  $('hasta').value = r.hasta;
}
$('btnRango').addEventListener('click', () => { aplicarRango(); recalcular(); });
cargarIndice();

// ---------- commlogs guardados (Cloudflare) ----------
// Se guardan por mes de la fecha del commlog: logs:<AAAA-MM> -> [[id, 'AAAA-MM-DD HH:MM', key4], ...]
// En Upsell llevan además el key4txt y el key3: [id, ts, key4, txt, key3].
const cacheLogs = {};
if (ESP === 'up') {
  $('gContacto').textContent = 'Gestionables con al menos un contacto válido (todo lo que no sea ilocalizado ni exclusión). Contactación = contactadas / gestionables.';
  $('gIloc').textContent = 'Gestionables con intentos pero ningún contacto válido todavía (solo commlogs de ilocalizado: key3 V_ILO… o key4txt de ilocalizado).';
  $('pie').textContent = 'Clasificación Upsell · Exclusión: key3 V_EXC… y key4 R_NOU_02, R_NOU_03, R_NOU_04 (como en RBE) · No contacto: key3 V_ILO… o key4txt de ilocalizado · Contacto válido: resto · Los commlogs sin key3, key4 ni key4txt no cuentan. Una instalación con algún commlog de exclusión cuenta como excluida y no suma intentos.';
}
// Commlogs guardados: [id, ts, key4] y, si el fichero los traía, key4txt, key3 y key2: [id, ts, key4, txt, key3, key2].
// Second Attempt solo cuenta los que tienen una de sus key2 (los guardados sin key2 se cuentan como en RBE).
const aLog = (l) => {
  const [id, ts, key4, txt, key3, key2] = l;
  if (PROG === 'to') {
    // TakeOver: solo los commlogs con key2 R_LEA007 / R_SEG007 (Cesión) o R_LEA008 / R_SEG008 (Referido).
    const { tipo, grupo } = clasificarTO(key4, key2);
    return { id, fecha: parseFecha(ts), key4, tipo, grupo };
  }
  if (ESP === 'up') return { id, fecha: parseFecha(ts), key4, tipo: clasificarUpsell(key4, txt, key3), gestor: l[6] || '' };
  const tipo = PROG === 'sa' && l.length >= 6 ? clasificarSA(key4, key2) : undefined;
  return { id, fecha: parseFecha(ts), key4, tipo };
};
let hayLogs = false;
async function logsDeMes(mes) {
  if (!cacheLogs[mes]) cacheLogs[mes] = api(urlLogs('mes=' + mes)).catch(() => []);
  return cacheLogs[mes];
}
const mesesEntre = (desde, hasta) => {
  const out = [];
  let [y, m] = desde.slice(0, 7).split('-').map(Number);
  const fin = hasta.slice(0, 7);
  for (;;) {
    const k = `${y}-${String(m).padStart(2, '0')}`;
    out.push(k);
    if (k >= fin) break;
    if (++m > 12) { m = 1; y++; }
  }
  return out;
};

async function cargarIndiceLogs() {
  try {
    const idx = await api(urlLogs());
    const total = idx.reduce((s, i) => s + i.n, 0);
    const ult = idx.map((i) => i.max).sort().pop();
    hayLogs = idx.length > 0;
    $('stLogs').textContent = hayLogs
      ? `Commlogs hasta ${ult.slice(8, 10)}/${ult.slice(5, 7)}/${ult.slice(0, 4)} · actualizado ${new Date(Math.max(...idx.map((i) => i.actualizado))).toLocaleString('es-ES', { dateStyle: 'short', timeStyle: 'short' })}`
      : 'Sin commlogs cargados';
    $('vacio').classList.toggle('hidden', hayLogs);
    if (!hayLogs) $('res').classList.add('hidden');
    $('stLogs2').textContent = $('stLogs').textContent;
    pintarDatos();
  } catch (err) {
    $('stLogs').textContent = 'Error cargando commlogs: ' + err.message;
  }
}
const logsListos = cargarIndiceLogs();

const fmtTs = (d) => `${isoDia(d)} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;

// Columnas fijas del fichero de commlogs (Libro.xlsx de SharePoint): ins_no, fecha y key4.
function buscarCol(cols, patrones) {
  for (const p of patrones) {
    const c = cols.find((x) => p.test(String(x).trim()) || p.test(normCol(x)));
    if (c) return c;
  }
  return null;
}

// Cabecera del fichero de commlogs: posiciones de ins_no, fecha, key4 y (si están) key4txt y key3.
function mapaCabecera(arr) {
  const n = arr.map((c) => normCol(c));
  const id = n.findIndex((c) => c === 'insno');
  const fecha = n.findIndex((c) => c === 'fecha');
  const key4 = n.findIndex((c) => c === 'key4');
  if (id < 0 || fecha < 0 || key4 < 0) return null;
  const m = { id, fecha, key4 };
  const txt = n.findIndex((c) => c === 'key4txt'), key3 = n.findIndex((c) => c === 'key3'), key2 = n.findIndex((c) => c === 'key2');
  // Gestor que tipifica el commlog: cre_us (si no está, cre_us_ln).
  const gestor = [n.indexOf('creus'), n.indexOf('creusln'), n.indexOf('gestor'), n.indexOf('agente')].find((i) => i >= 0) ?? -1;
  if (gestor >= 0) m.gestor = gestor;
  if (txt >= 0) m.txt = txt;
  if (key3 >= 0) m.key3 = key3;
  if (key2 >= 0) m.key2 = key2;
  return m;
}

// Lee los ficheros de commlogs y guarda los nuevos.
// El Excel de commlogs trae dos pestañas: la de RBE (Query) -> Winback y la de "upsell" -> Upsell.
// Se suba desde el dashboard que se suba, cada pestaña se guarda en el suyo.
const esUpsell = (nombre) => /upsell/i.test(nombre);
async function procesarFicheros(files) {
  let filas = [], filasUp = [];
  for (const f of files) {
    $('stSubida').textContent = `Leyendo ${f.name}… (con ficheros grandes puede tardar un minuto)`;
    if (/\.xlsx$/i.test(f.name)) {
      const buf = await f.arrayBuffer();
      const cab = new Uint8Array(buf.slice(0, 4));
      // Un .xlsx normal es un ZIP (PK). Si empieza por D0 CF 11 E0 está cifrado.
      if (cab[0] === 0xd0 && cab[1] === 0xcf) {
        throw new Error('el Excel está protegido (etiqueta de confidencialidad o contraseña). Ábrelo y guárdalo como CSV, o quita la protección, y súbelo de nuevo');
      }
      const r = await leerColumnasXlsx(buf, mapaCabecera, (n) => !esUpsell(n));
      const ru = await leerColumnasXlsx(buf, mapaCabecera, esUpsell);
      if (!r.filas && !ru.filas) {
        throw new Error(`no encuentro las columnas ins_no, fecha y key4. Pestañas que veo: ${[...r.diagnostico, ...ru.diagnostico].join(' · ') || 'ninguna'}`);
      }
      if (r.filas) filas = filas.concat(r.filas);
      if (ru.filas) filasUp = filasUp.concat(ru.filas);
    } else {
      const leidas = await leerFichero(f);
      const cols = Object.keys(leidas[0] || {});
      const ci = buscarCol(cols, P_ID), cf = buscarCol(cols, P_FECHA), ck = buscarCol(cols, P_KEY4);
      const faltan = [[ci, 'ins_no'], [cf, 'fecha'], [ck, 'key4']].filter(([c]) => !c).map(([, n]) => n);
      if (faltan.length) throw new Error(`no encuentro la(s) columna(s) ${faltan.join(', ')} en ${f.name}. Columnas que veo: ${cols.slice(0, 8).join(', ')}`);
      // Un CSV es una sola tabla: va al dashboard en el que estás.
      const ct = cols.find((c) => normCol(c) === 'key4txt'), c3 = cols.find((c) => normCol(c) === 'key3');
      const cg = cols.find((c) => normCol(c) === 'creus') || cols.find((c) => normCol(c) === 'creusln');
      const conv = leidas.map((x) => ({ id: x[ci], fecha: x[cf], key4: x[ck], txt: ct ? x[ct] : '', key3: c3 ? x[c3] : '', gestor: cg ? x[cg] : '' }));
      if (ESP === 'up') filasUp = filasUp.concat(conv); else filas = filas.concat(conv);
    }
  }
  const partes = [];
  // RBE también guarda la key3 (si el fichero la trae), solo como información: no cambia la clasificación.
  if (filas.length) partes.push(await guardarLogs(filas, 'id', 'fecha', 'key4', '', null, 'key3', filas.some((r) => 'key2' in r) ? 'key2' : null));
  if (filasUp.length) partes.push(await guardarLogs(filasUp, 'id', 'fecha', 'key4', 'up', 'txt', 'key3', null, filasUp.some((r) => r.gestor) ? 'gestor' : null));
  $('stSubida').textContent = 'Listo: ' + partes.join(' · ');
  await cargarIndiceLogs();
  recalcular();
}

// Subida manual: al elegir el fichero se lee y se guarda directamente.
$('fLogs').addEventListener('change', async (e) => {
  const files = [...e.target.files];
  if (!files.length) return;
  $('fLogs').disabled = true;
  try {
    await procesarFicheros(files);
  } catch (err) {
    $('stSubida').textContent = 'Error: ' + err.message;
  } finally {
    $('fLogs').value = '';
    $('fLogs').disabled = false;
  }
});

// ---------- fichero vinculado (Commlogs.xlsx sincronizado con OneDrive) ----------
// Chrome/Edge permiten recordar un fichero del PC (File System Access API). Si la
// carpeta de SharePoint está sincronizada con OneDrive, el fichero se actualiza solo
// y la web lo vuelve a leer al abrirse, guardando únicamente si ha cambiado.
const soportaVinculo = 'showOpenFilePicker' in window;


function idb(modo, fn) {
  return new Promise((ok, ko) => {
    const req = indexedDB.open('vueltas-bbdd', 1);
    req.onupgradeneeded = () => req.result.createObjectStore('kv');
    req.onerror = () => ko(req.error);
    req.onsuccess = () => {
      let tx, r;
      try {
        tx = req.result.transaction('kv', modo);
        r = fn(tx.objectStore('kv'));
      } catch (err) { return ko(err); }
      tx.oncomplete = () => ok(r && r.result);
      tx.onerror = () => ko(tx.error);
    };
  });
}
const getHandle = () => idb('readonly', (st) => st.get('commlogs' + ESP)).catch(() => null);
const setHandle = (h) => idb('readwrite', (st) => st.put(h, 'commlogs' + ESP));

async function sincronizar(handle, conGesto) {
  let perm = await handle.queryPermission({ mode: 'read' });
  if (perm !== 'granted' && conGesto) perm = await handle.requestPermission({ mode: 'read' });
  if (perm !== 'granted') {
    $('btnSync').classList.remove('hidden');
    $('stVinculo').textContent = `Fichero vinculado: ${handle.name}. Pulsa «Actualizar» para leer los commlogs nuevos.`;
    return;
  }
  const file = await handle.getFile();
  const visto = load('vinculoMod' + ESP);
  $('btnSync').classList.remove('hidden');
  if (String(file.lastModified) === visto && !conGesto) {
    $('stVinculo').textContent = `Fichero vinculado: ${handle.name} · sin cambios desde la última lectura (${new Date(file.lastModified).toLocaleString('es-ES', { dateStyle: 'short', timeStyle: 'short' })})`;
    return;
  }
  $('stVinculo').textContent = `Fichero vinculado: ${handle.name} · leyendo versión del ${new Date(file.lastModified).toLocaleString('es-ES', { dateStyle: 'short', timeStyle: 'short' })}…`;
  await procesarFicheros([file]);
  store('vinculoMod' + ESP, String(file.lastModified));
  $('stVinculo').textContent = `Fichero vinculado: ${handle.name} · actualizado con la versión del ${new Date(file.lastModified).toLocaleString('es-ES', { dateStyle: 'short', timeStyle: 'short' })}`;
}

if (soportaVinculo) {
  $('vinculo').classList.remove('hidden');
  $('btnVincular').addEventListener('click', async () => {
    try {
      const [h] = await window.showOpenFilePicker({ types: [{ description: 'Commlogs', accept: {
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': ['.xlsx'], 'text/csv': ['.csv'] } }] });
      await setHandle(h).catch(() => {}); // si no se puede recordar, al menos se lee ahora
      store('vinculoMod' + ESP, '');
      await sincronizar(h, true);
    } catch (err) {
      if (err.name !== 'AbortError') $('stSubida').textContent = 'Error: ' + err.message;
    }
  });
  $('btnSync').addEventListener('click', async () => {
    const h = await getHandle();
    if (!h) return;
    $('btnSync').disabled = true;
    try { await sincronizar(h, true); } catch (err) { $('stSubida').textContent = 'Error: ' + err.message; }
    $('btnSync').disabled = false;
  });
  // Al abrir la web: si ya hay permiso, lee el fichero si ha cambiado.
  getHandle().then((h) => h && sincronizar(h, false)).catch((err) => ($('stSubida').textContent = 'Error: ' + err.message));
}

// ct, c3, c2: columnas del key4txt, la key3 y la key2 (Upsell clasifica con key4txt/key3; Second Attempt, con la key2).
// Upsell con gestor: [id, ts, key4, txt, key3, '', gestor].
async function guardarLogs(filas, ci, cf, ck, esp = ESP, ct = null, c3 = null, c2 = null, cg = null) {
  const etq = esp === 'up' ? 'Upsell' : 'Winback (RBE)';
  const porMes = {};
  let malas = 0;
  for (const r of filas) {
    const d = parseFecha(r[cf]);
    const id = String(r[ci] ?? '').trim().replace(/\.0+$/, '');
    if (!d || !id) { malas++; continue; }
    const ts = fmtTs(d);
    const l = [id, ts, String(r[ck] ?? '').trim()];
    const txt = ct ? String(r[ct] ?? '').trim() : '', key3 = c3 ? String(r[c3] ?? '').trim() : '';
    // Con key2 en el fichero se guardan siempre las seis posiciones: así se sabe que el commlog trae key2 (aunque venga vacía).
    const gestor = cg ? String(r[cg] ?? '').trim().replace(/\.0+$/, '') : '';
    if (c2) l.push(txt, key3, String(r[c2] ?? '').trim());
    else if (gestor) l.push(txt, key3, '', gestor);
    else if (key3) l.push(txt, key3);
    else if (txt) l.push(txt);
    (porMes[ts.slice(0, 7)] ||= []).push(l);
  }
  const meses = Object.keys(porMes).sort();
  if (!meses.length) throw new Error('el fichero no tiene filas con instalación y fecha válidas');
  // El fichero es acumulativo: se fusiona con lo guardado (sin duplicar) y se reemplaza el mes.
  let nuevos = 0, completados = 0;
  for (const [i, mes] of meses.entries()) {
    $('stSubida').textContent = `Guardando ${etq}: ${nombreMes(mes)} (${i + 1}/${meses.length})…`;
    const actuales = await api(urlLogs('mes=' + mes, esp));
    // Mismo commlog = misma instalación, hora y key4; si ahora trae key4txt o key3, se completa.
    const clave = (l) => l.slice(0, 3).join('|');
    const pos = new Map(actuales.map((l, i) => [clave(l), i]));
    for (const l of porMes[mes]) {
      const i = pos.get(clave(l));
      if (i === undefined) { pos.set(clave(l), actuales.length); actuales.push(l); nuevos++; }
      else if (l.length > actuales[i].length) { actuales[i] = l; completados++; }
    }
    const max = actuales.reduce((m, l) => (l[1] > m ? l[1] : m), '');
    await api(urlLogs(`mes=${mes}&n=${actuales.length}&max=${encodeURIComponent(max)}`, esp), {
      method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(actuales) });
    if (esp === ESP) { delete cacheLogs[mes]; for (const k of Object.keys(cacheParsed)) if (k.endsWith('|' + mes)) delete cacheParsed[k]; }
  }
  return `${etq}: ${fmt(filas.length - malas)} commlogs leídos, ${fmt(nuevos)} nuevos guardados` +
    (completados ? `, ${fmt(completados)} completados con key2/key3/key4txt/gestor` : '') +
    (malas ? ` (${fmt(malas)} filas sin instalación o fecha ignoradas)` : '');
}

async function recalcular() {
  if (!bbdd || !hayLogs) return;
  const desde = $('desde').value, hasta = $('hasta').value;
  $('stCalc').textContent = 'Calculando…';
  const t0 = performance.now();
  const logs = [];
  for (const mes of mesesEntre(desde, hasta)) {
    for (const l of await logsDeMes(mes)) logs.push(aLog(l));
  }
  cacheComp = {};
  resultados = {};
  for (const [camp, ids] of Object.entries(bbdd.campanas)) resultados[camp] = calcular(ids, logs, desde, hasta, ...ventanas(bbdd, [camp]));
  const f = (d) => d.split('-').reverse().join('/');
  $('stCalc').textContent = `BBDD ${nombreBbdd(bbdd.mes)} · commlogs del ${f(desde)} al ${f(hasta)}`;
  $('res').classList.remove('hidden');
  pintarCampana();
  // Upsell: solo la contactación por tiempo hablado (CSV de llamadas).
  if (ESP === 'up') pintarDetalle();
  if (!ESP && (!PROG || PROG === 'to' || PROG === 'sa')) pintarReporte();
  else { $('repTit').classList.add('hidden'); $('repCard').classList.add('hidden'); }
}
$('btnCalc').addEventListener('click', recalcular);

function pintarCampana() {
  const sel = $('campana').value;
  const filas = Object.entries(resultados).map(([c, r]) => {
    const s = r.resumen;
    const pc = s.gestionables ? (100 * s.contactadas) / s.gestionables : 0;
    return `<tr data-c="${escapeHtml(c)}" class="${c === sel ? 'sel' : ''}"><td>${escapeHtml(c)}</td>
      <td class="n">${fmt(s.total)}</td><td class="n">${fmt(s.excluidas)}</td><td class="n">${fmt(s.gestionables)}</td>
      <td><span class="minibar"><i style="width:${pc}%"></i></span><b>${fmt(pc, 1)} %</b></td>
      <td class="n">${fmt(s.vueltasCompletas)}</td><td class="n">${fmt(s.mediaIntentos, 2)}</td>
      <td class="n">${fmt(s.ilocalizadas)}</td><td class="n">${fmt(s.sinIntentos)}</td>
      <td class="n">${fmt(s.contacto1)}</td><td class="n">${fmt(s.contacto2)}</td><td class="n">${fmt(s.contacto3mas)}</td>
      <td class="n">${fmt(s.mediaIlocAntes, 2)}</td><td class="n">${fmt(s.logsEnRango)}</td></tr>`;
  }).join('');
  $('tablaCamp').innerHTML = `<thead><tr><th>Campaña</th><th class="n">BBDD</th><th class="n">Excluidas</th><th class="n">Gestionables</th>
    <th>Contactación</th><th class="n">Vueltas completas</th><th class="n">Nº de vueltas</th><th class="n">Ilocalizadas</th>
    <th class="n">Sin intentos</th><th class="n">Contacto 1º int.</th><th class="n">Contacto 2º int.</th><th class="n">Contacto 3º+ int.</th>
    <th class="n">Iloc. antes contacto</th><th class="n">Commlogs</th></tr></thead><tbody>${filas}</tbody>`;
  $('tablaCamp').querySelectorAll('tbody tr').forEach((tr) => tr.addEventListener('click', () => {
    $('campana').value = tr.dataset.c;
    store(kp('campana'), tr.dataset.c);
    pintarCampana();
  }));
  $('tituloCamp').textContent = `Campaña ${sel}`;
  ultimo = resultados[sel];
  pintar(ultimo);
  comparar();
}

function pintar(r) {
  const s = r.resumen;
  $('res').classList.remove('hidden');
  const pc = s.gestionables ? (100 * s.contactadas) / s.gestionables : 0;
  const sig = r.vueltas[s.vueltasCompletas];
  const hero = [
    ['main', 'Contactación', fmt(pc, 1) + ' %', `${fmt(s.contactadas)} de ${fmt(s.gestionables)} gestionables`, pc],
    ['', 'Vueltas completas', fmt(s.vueltasCompletas),
      sig ? `Vuelta ${sig.n} al ${fmt(sig.pct * 100, 1)} %` : '', sig ? sig.pct * 100 : 100],
    ['', 'Nº de vueltas', fmt(s.mediaIntentos, 2), `intentos medios por instalación · ${fmt(s.totalIntentos)} intentos en total`, null],
    ['', 'Ilocalizados antes de contactar', fmt(s.mediaIlocAntes, 2), `media por contactada · ${fmt(s.ilocAntesTotal)} en total`, null],
  ];
  $('hero').innerHTML = hero.map(([cls, l, v, sub, m]) => `<div class="hk ${cls}"><div class="l">${l}</div><div class="v">${v}</div>
    <div class="s">${sub}</div>${m == null ? '' : `<div class="meter"><i style="width:${Math.min(100, m)}%"></i></div>`}</div>`).join('');
  const kpis = [
    ['Instalaciones BBDD', fmt(s.total), ''],
    ['Excluidas', fmt(s.excluidas), pct(s.excluidas, s.total) + ' de la BBDD'],
    ['Gestionables', fmt(s.gestionables), 'BBDD sin excluidas'],
    ['Contactadas', fmt(s.contactadas), pct(s.contactadas, s.gestionables)],
    ['Ilocalizadas', fmt(s.ilocalizadas), pct(s.ilocalizadas, s.gestionables) + ' · sin contacto aún'],
    ['Sin intentos', fmt(s.sinIntentos), pct(s.sinIntentos, s.gestionables)],
  ];
  $('kpis').innerHTML = kpis.map(([l, v, sub]) => `<div class="kpi"><div class="l">${l}</div><div class="v">${v}</div><div class="s">${sub}</div></div>`).join('');

  barras($('chVueltas'), r.vueltas.map((v) => ({
    label: 'V' + v.n, segs: [{ v: v.pct * 100, c: 'var(--s1)' }], top: fmt(v.pct * 100, 0) + '%',
    tip: `Vuelta ${v.n}\n${fmt(v.cubiertas)} cubiertas (${fmt(v.pct * 100, 1)} %)\n${fmt(v.conN)} con ≥${v.n} intentos`,
  })), 100);
  const intentos = [
    ['1er intento', s.contacto1, 'a la primera llamada'],
    ['2º intento', s.contacto2, 'tras 1 ilocalizado'],
    ['3er intento o más', s.contacto3mas, 'tras 2 o más ilocalizados'],
  ];
  $('porIntento').innerHTML = intentos.map(([l, n, sub]) => `<div class="hk"><div class="l">Contactadas en el ${l}</div>
    <div class="v">${fmt(n)}</div><div class="s">${pct(n, s.contactadas)} de las contactadas · ${sub}</div>
    <div class="meter"><i style="width:${s.contactadas ? (100 * n) / s.contactadas : 0}%"></i></div></div>`).join('');
  barras($('chIloc'), r.contactoEnIntento.map((b) => ({
    label: b.label, segs: [{ v: b.n, c: 'var(--s1)' }], top: fmt(b.n),
    tip: `Contactadas en el ${b.label} intento\n${fmt(b.n)} instalaciones (${pct(b.n, s.contactadas)} de las contactadas)\n${b.intento - 1}${b.intento === 5 ? ' o más' : ''} ilocalizado(s) antes`,
  })));
  barras($('chIntentos'), r.distIntentos.map((b) => ({
    label: b.label, segs: [{ v: b.n, c: 'var(--s1)' }], top: fmt(b.n),
    tip: `${b.label} intento(s)\n${fmt(b.n)} instalaciones (${pct(b.n, s.gestionables)})`,
  })));
  barras($('chDia'), r.porDia.map((d) => ({
    label: d.dia.slice(8),
    segs: [{ v: d.contacto, c: 'var(--s1)' }, { v: d.no_contacto, c: 'var(--s2)' }],
    tip: `${d.dia.split('-').reverse().join('/')}\nContacto válido: ${fmt(d.contacto)}\nNo contacto: ${fmt(d.no_contacto)}\nTotal: ${fmt(d.no_contacto + d.contacto)}`,
  })));
  tabla();
}

function barras(el, datos, max) {
  max = max || Math.max(1, ...datos.map((d) => d.segs.reduce((a, s) => a + s.v, 0)));
  const paso = Math.ceil(datos.length / 16);
  el.innerHTML = `<div class="bars">${datos.map((d, i) => {
    const tot = d.segs.reduce((a, s) => a + s.v, 0);
    return `<div class="bar" data-i="${i}">${d.segs.map((s) => `<i style="height:${(100 * s.v) / max}%;background:${s.c}"></i>`).join('')}${
      d.top && datos.length <= 16 ? `<span class="vl" style="bottom:calc(${(100 * tot) / max}% + 2px)">${d.top}</span>` : ''}</div>`;
  }).join('')}</div><div class="xl">${datos.map((d, i) => `<span>${i % paso ? '' : d.label}</span>`).join('')}</div>`;
  el.querySelectorAll('.bar').forEach((b) => {
    b.addEventListener('mousemove', (e) => tip(datos[b.dataset.i].tip, e));
    b.addEventListener('mouseleave', () => tip());
  });
}

function tip(txt, e) {
  const t = $('tip');
  if (!txt) return t.classList.add('hidden');
  t.textContent = txt;
  t.classList.remove('hidden');
  const x = Math.min(e.clientX + 12, innerWidth - t.offsetWidth - 8);
  t.style.left = x + 'px';
  t.style.top = e.clientY + 12 + 'px';
}

const ESTADOS = { contactada: 'Contactada', ilocalizada: 'Ilocalizada', sin_intentos: 'Sin intentos', excluida: 'Excluida' };
const COLS = [['id', 'Instalación'], ['estado', 'Estado'], ['intentos', 'Intentos'], ['noContacto', 'No contacto'],
  ['ilocAntes', 'Iloc. antes de contacto'], ['primerContacto', 'Primer contacto'], ['ultimoLog', 'Último commlog']];

function filas() {
  const f = $('filtro').value;
  return ultimo.detalle.filter((d) => !f || d.estado === f);
}
function tabla() {
  const rows = filas();
  $('tabla').innerHTML = `<thead><tr>${COLS.map((c) => `<th>${c[1]}</th>`).join('')}</tr></thead><tbody>${
    rows.slice(0, 500).map((d) => `<tr>${COLS.map(([k]) => (k === 'estado' ? `<td><span class="pill ${d[k]}">${ESTADOS[d[k]]}</span></td>` : `<td>${escapeHtml(d[k] ?? '')}</td>`)).join('')}</tr>`).join('')
  }</tbody>${rows.length > 500 ? `<caption style="caption-side:bottom;padding:8px;color:var(--muted)">Mostrando 500 de ${fmt(rows.length)} — exporta a CSV para verlas todas</caption>` : ''}`;
}
$('filtro').addEventListener('change', () => ultimo && tabla());
$('btnCsv').addEventListener('click', () => {
  if (!ultimo) return;
  const lines = [COLS.map((c) => c[1]).join(';'), ...filas().map((d) => COLS.map(([k]) => (k === 'estado' ? ESTADOS[d[k]] : d[k] ?? '')).join(';'))];
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob(['﻿' + lines.join('\n')], { type: 'text/csv' }));
  a.download = `vueltas_${$('mes').value}_${$('campana').value.replace(/\W+/g, '_')}.csv`;
  a.click();
});
for (const id of ['desde', 'hasta']) $(id).addEventListener('change', () => recalcular());

// ---------- pestañas: Dashboard / Añadir orígenes ----------
const PIE_RBE = $('pie').textContent;
const PIE_SA = 'Clasificación Second Attempt · Solo cuentan los commlogs con key2 R_TLC001 a R_TLC016 o R_REFE09 (el resto no cuenta) · ' +
  'No contacto: R_ILOC01, R_ILOC02 · Exclusión: R_NOU_04 · Contacto válido: resto. Los commlogs subidos sin key2 se cuentan como en RBE hasta que se vuelva a subir el Excel con la key2.';
function vista() {
  const orig = location.hash === '#origenes';
  if (ESP !== 'up') $('pie').textContent = PROG === 'sa' ? PIE_SA : PIE_RBE;
  $('vistaDash').classList.toggle('hidden', orig);
  $('vistaOrig').classList.toggle('hidden', !orig);
  $('tabDash').classList.toggle('on', !orig && PROG === '');
  $('tabSa').classList.toggle('on', !orig && PROG === 'sa');
  $('tabTo').classList.toggle('on', !orig && PROG === 'to');
  $('tabVen').classList.toggle('on', !orig && PROG === 'ven');
  $('tabOrig').classList.toggle('on', orig);
  scrollTo(0, 0);
}
// Cambiar de informe (Dashboard <-> Second Attempt) recarga sus BBDD; Añadir orígenes no cambia el informe.
addEventListener('hashchange', () => {
  if (location.hash === '#origenes') return;
  const nuevo = progDeHash();
  if (nuevo === PROG) return;
  PROG = nuevo;
  $('repTit').classList.add('hidden'); $('repCard').classList.add('hidden');
  pintarInforme();
  cacheComp = {};
  resultados = {};
  bbdd = null;
  $('res').classList.add('hidden');
  for (const id of ['mesA', 'mesB', 'campA', 'campB', 'diaA', 'diaB']) $(id).value = '';
  cargarIndice();
});
function pintarInforme() {
  const t = { sa: ['Second Attempt · contactación y vueltas', 'Second Attempt BBDD'], to: ['TakeOver · contactación y vueltas', 'TakeOver BBDD'],
    ven: ['Upsell · Vencimiento · contactación y vueltas', 'Upsell Vencimiento BBDD'] }[PROG] ||
    ['Contactación y vueltas de BBDD', 'Contactación y vueltas BBDD'];
  $('tituloInforme').textContent = t[0];
  document.title = t[1];
}
pintarInforme();
// Pestañas y opciones de carga según el dashboard (Winback o Upsell).
for (const id of ['tabDash', 'tabSa', 'tabTo']) $(id).classList.toggle('hidden', ESP === 'up');
$('tabVen').classList.toggle('hidden', ESP !== 'up');
$('linkOtro').href = ESP === 'up' ? '/' : '/upsell';
$('linkOtro').textContent = ESP === 'up' ? 'Ir a Winback ↗' : 'Ir a Upsell ↗';
if (ESP === 'up') $('progCarga').innerHTML = '<option value="ven">Upsell · Vencimiento</option>';
addEventListener('hashchange', vista);
vista();

async function pintarDatos() {
  try {
    const etiqueta = (pref) => (b) => ({ ...b, nombre: pref + (b.nombre ? ' · ' + b.nombre : '') });
    let bb, lg;
    if (ESP === 'up') {
      const [bbV, l] = await Promise.all([api(urlBbdd('', 'ven')), api(urlLogs())]);
      bb = bbV.map(etiqueta('Vencimiento')); lg = l;
    } else {
      const [bbP, bbS, bbT, l] = await Promise.all([api(urlBbdd('', '')), api(urlBbdd('', 'sa')), api(urlBbdd('', 'to')), api(urlLogs())]);
      bb = [...bbP, ...bbS.map(etiqueta('Second Attempt')), ...bbT.map(etiqueta('TakeOver'))]; lg = l;
    }
    const meses = [...new Set([...bb.map((b) => mesBase(b.mes)), ...lg.map((l) => l.mes)])].sort().reverse();
    $('tablaDatos').innerHTML = `<thead><tr><th>Mes</th><th>BBDD (campañas · instalaciones)</th><th class="n">Commlogs con fecha de ese mes</th><th>Último commlog</th></tr></thead><tbody>${
      meses.map((m) => {
        const bs = bb.filter((x) => mesBase(x.mes) === m), l = lg.find((x) => x.mes === m);
        const camp = bs.length ? bs.map((b) => (b.nombre ? `<b>${escapeHtml(b.nombre)}</b>${b.desde ? ` (desde ${b.desde.split('-').reverse().join('/')})` : ''}: ` : '') +
          Object.entries(b.campanas).map(([c, n]) => `${escapeHtml(c)} ${fmt(n)}`).join(' · ')).join('<br>') : '—';
        return `<tr><td>${nombreMes(m)}</td><td style="white-space:normal">${camp}</td><td class="n">${l ? fmt(l.n) : '—'}</td><td>${l ? l.max : '—'}</td></tr>`;
      }).join('')}</tbody>`;
  } catch (err) {
    $('tablaDatos').innerHTML = `<tbody><tr><td>Error: ${escapeHtml(err.message)}</td></tr></tbody>`;
  }
}

// ---------- comparador de días ----------
// Cada lado: un día y una BBDD. Situación al cierre de ese día con la regla de rango
// de esa BBDD (desde el 15 del mes anterior hasta el día, sin pasar del fin de mes).
const sumarDias = (iso, n) => { const d = parseFecha(iso); d.setDate(d.getDate() + n); return isoDia(d); };
const sumarMeses = (iso, n) => {
  const [y, m, d] = iso.split('-').map(Number);
  const ult = new Date(y, m - 1 + n + 1, 0).getDate();
  return isoDia(new Date(y, m - 1 + n, Math.min(d, ult)));
};
const fDia = (iso) => iso.split('-').reverse().join('/');
const cacheBbdd = {};
const cacheParsed = {};
const bbddDe = (mes) => (cacheBbdd[PROG + '|' + mes] ||= api(urlBbdd('mes=' + mes)).then(normBb));
// Se cachea por informe: Second Attempt clasifica distinto que el resto.
const logsParseados = (mes) => (cacheParsed[PROG + '|' + mes] ||= logsDeMes(mes).then((l) => l.map(aLog)));

// Dos modos:
//  - 'dia':  solo los commlogs del día elegido, cruzados con la BBDD elegida.
//  - 'acum': situación a ese día = commlogs desde el inicio del rango de esa BBDD
//            (15 del mes anterior) hasta el día elegido, sin pasar del fin de mes.
let modoComp = load('modoComp') === 'acum' ? 'acum' : 'dia';

// Campañas que se pueden comparar juntas: cada pareja SIN OPC + CON OPC (mismas palabras
// quitando "SIN/CON OPC", da igual el orden: "TMK COMPETICIÓN SIN OPC" ~ "COMPETICIÓN TMK CON OPC")
// y todas las campañas de la BBDD.
const SUF_JUNTAS = ' (juntas)';
function campanasConGrupos(campanas) {
  const out = { ...campanas };
  // Los nombres pueden venir con guiones bajos y "OCP" en vez de "OPC" (COMPE_REST_SIN_ OCP).
  // La clave son las palabras antes de SIN/CON, sin importar el orden.
  const limpio = (c) => c.toUpperCase().replace(/_/g, ' ').replace(/\s+/g, ' ').trim();
  const OPC = /(?:^| )(SIN|CON) (OPC|OCP)(?= |$)/;
  const clave = (c) => limpio(c).split(OPC)[0].split(' ').filter(Boolean).sort().join(' ');
  const grupos = {};
  for (const c of Object.keys(campanas)) if (OPC.test(limpio(c))) (grupos[clave(c)] ||= []).push(c);
  for (const miembros of Object.values(grupos)) {
    if (miembros.length < 2) continue;
    const base = limpio(miembros[0]).split(OPC)[0].trim();
    out[`${base} · SIN + CON OPC${SUF_JUNTAS}`] = [...new Set(miembros.flatMap((m) => campanas[m]))];
  }
  // Campaña + su versión de baja propensión (p. ej. COMPE y COMPE_BAJA PROPENSION en septiembre).
  const BAJA = /[\s_-]*BAJA\s+PROPENSI[OÓ]N\s*$/i;
  for (const c of Object.keys(campanas)) {
    if (!BAJA.test(c)) continue;
    const base = c.replace(BAJA, '').trim();
    const madre = Object.keys(campanas).find((x) => x !== c && x.trim().toUpperCase() === base.toUpperCase());
    if (madre) out[`${madre} + BAJA PROPENSIÓN${SUF_JUNTAS}`] = [...new Set([...campanas[madre], ...campanas[c]])];
  }
  // Todo TMK de la segmentación: RESTO TMK (SIN + CON OPC) + PILOTO/COMPETICIÓN TMK (SIN + CON OPC).
  const tmkOpc = Object.keys(campanas).filter((c) => /(?:^| )TMK(?= |$)/.test(limpio(c)) && OPC.test(limpio(c)));
  if (tmkOpc.some((c) => /\bRESTO\b/i.test(c)) && tmkOpc.some((c) => /COMPETICI[OÓ]N|PILOTO/i.test(c))) {
    out[`RESTO TMK + COMPETICIÓN (piloto) · SIN + CON OPC${SUF_JUNTAS}`] = [...new Set(tmkOpc.flatMap((c) => campanas[c]))];
  }
  // Todo COMPE de noviembre: COMPE REST (SIN + CON OPC) + COMPE COMPETICIÓN (SIN + CON OPC).
  const compeOpc = Object.keys(campanas).filter((c) => /^COMPE /.test(limpio(c)) && OPC.test(limpio(c)));
  if (compeOpc.some((c) => /(?:^| )RESTO?(?= |$)/.test(limpio(c))) && compeOpc.some((c) => /COMPETICI[OÓ]N/.test(limpio(c)))) {
    out[`COMPE REST + COMPE COMPETICIÓN · SIN + CON OPC${SUF_JUNTAS}`] = [...new Set(compeOpc.flatMap((c) => campanas[c]))];
  }
  // Campaña + su piloto (p. ej. TMK y TMK PILOTO en octubre).
  for (const c of Object.keys(campanas)) {
    const m = limpio(c).match(/^(.+) PILOTO$/);
    const madre = m && Object.keys(campanas).find((x) => x !== c && limpio(x) === m[1]);
    if (madre) out[`${madre} + ${c}${SUF_JUNTAS}`] = [...new Set([...campanas[madre], ...campanas[c]])];
  }
  if (Object.keys(campanas).length > 1) out[`Todas las campañas${SUF_JUNTAS}`] = [...new Set(Object.values(campanas).flat())];
  return out;
}

// Cómo iba la BBDD a ese día (incluido): regla de la BBDD desde su inicio, sin "Commlogs desde".
// TakeOver: además de la BBDD del mes, una "campaña" por cada BBDD diaria. La BBDD del día D
// son las instalaciones con Fecha_Carga = D - 1 (la carga lleva la fecha del día anterior).
// Los lunes no hay carga, así que nunca hay BBDD de martes.
const PRE_DIARIA = 'BBDD del ';
// (ver diaBbddDeCarga más abajo)
const DIAS_SEM = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
const etqDiaria = (dia) => `${PRE_DIARIA}${DIAS_SEM[parseFecha(dia).getDay()]} ${fDia(dia).slice(0, 5)}`;
// Día de la BBDD de una carga: el siguiente, salvo las del sábado y el domingo, que van al lunes
// (el fin de semana no se llama). Los lunes casi no se carga, así que el martes no hay BBDD.
function diaBbddDeCarga(c) {
  const dow = parseFecha(c).getDay();
  return sumarDias(c, dow === 6 ? 2 : 1);
}
// Al revés: primer día de carga que entra en la BBDD del día d (el lunes, desde el sábado).
const inicioCargaDe = (d) => sumarDias(d, parseFecha(d).getDay() === 1 ? -2 : -1);
function campanasComp(bb) {
  const out = campanasConGrupos(bb.campanas);
  if (bb.cargas) {
    const porCarga = {};
    for (const [id, c] of Object.entries(bb.cargas)) (porCarga[diaBbddDeCarga(c)] ||= []).push(id);
    for (const d of Object.keys(porCarga).sort()) out[etqDiaria(d)] = porCarga[d];
  }
  return out;
}

async function bbddAl(mes, dia) {
  const k = PROG + '|bbddAl|' + mes + '|' + dia;
  if (cacheComp[k]) return cacheComp[k];
  const { desde } = rangoBbdd(mes);
  const finMes = finMesBbdd(mes);
  const hasta = dia > finMes ? finMes : dia;
  const bb = await bbddDe(mes);
  const res = {};
  if (hasta >= desde) {
    const logs = [].concat(...(await Promise.all(mesesEntre(desde, hasta).map(logsParseados))));
    for (const [camp, ids] of Object.entries(campanasComp(bb))) res[camp] = calcular(ids, logs, desde, hasta, ...ventanas(bb, nombresDe(bb, camp, ids))).resumen;
  }
  return (cacheComp[k] = res);
}

async function estadoAl(mes, dia, modo, desdeElegido) {
  const k = PROG + '|' + modo + '|' + mes + '|' + dia + '|' + (desdeElegido || '');
  if (cacheComp[k]) return cacheComp[k];
  const desde = (modo === 'acum' && desdeElegido) || rangoBbdd(mes).desde;
  const finMes = finMesBbdd(mes);
  const datos = {};
  if (modo === 'dia') {
    const [bb, logsMes] = await Promise.all([bbddDe(mes), logsParseados(dia.slice(0, 7))]);
    const delDiaLogs = logsMes.filter((l) => l.fecha && isoDia(l.fecha) === dia);
    for (const [camp, ids] of Object.entries(campanasComp(bb))) datos[camp] = delDia(ids, delDiaLogs, dia, ...ventanas(bb, nombresDe(bb, camp, ids)));
    return (cacheComp[k] = { datos, fueraVentana: dia < desde || dia > finMes, desde, finMes });
  }
  const hasta = dia > finMes ? finMes : dia;
  if (hasta < desde) {
    // Sin datos para ese día, pero las campañas de la BBDD siguen disponibles para elegir.
    for (const camp of Object.keys(campanasComp(await bbddDe(mes)))) datos[camp] = null;
    return (cacheComp[k] = { datos, vacio: true, desde, hasta });
  }
  const [bb, ...porMes] = await Promise.all([bbddDe(mes), ...mesesEntre(desde, hasta).map(logsParseados)]);
  const logs = [].concat(...porMes);
  for (const [camp, ids] of Object.entries(campanasComp(bb))) {
    const v = ventanas(bb, nombresDe(bb, camp, ids));
    datos[camp] = { ...calcular(ids, logs, desde, hasta, ...v).resumen, ...sumaDiaria(ids, logs, desde, hasta, ...v) };
  }
  return (cacheComp[k] = { datos, desde, hasta, recortado: hasta !== dia });
}

const mesesDisponibles = () => [...$('mes').options].map((o) => o.value);
function mesParaDia(dia, preferido) {
  const ms = mesesDisponibles();
  if (preferido && ms.includes(preferido)) return preferido;
  return ms.includes(dia.slice(0, 7)) ? dia.slice(0, 7) : (ms.find((m) => mesBase(m) === dia.slice(0, 7)) || ms[ms.length - 1]);
}
function rellenarMesesComp() {
  const html = mesesDisponibles().map((m) => `<option value="${m}">${escapeHtml(nombreBbdd(m))}</option>`).join('');
  for (const id of ['mesA', 'mesB']) {
    const v = $(id).value;
    $(id).innerHTML = html;
    if (v && mesesDisponibles().includes(v)) $(id).value = v;
  }
}
function fijarDias(modo) {
  const hoyB = $('hasta').value;
  $('diaB').value = hoyB;
  $('mesB').value = $('mes').value;
  $('diaA').value = modo === 'semana' ? sumarDias(hoyB, -7) : sumarMeses(hoyB, -1);
  $('mesA').value = modo === 'semana' ? $('mes').value : mesParaDia($('diaA').value);
}

const pctDe = (a, b) => (b ? (100 * a) / b : 0);
// Tratadas = instalaciones gestionables llamadas al menos una vez en el rango.
const tratadas = (s) => s.contactadas + s.ilocalizadas;
const METRICAS_ACUM = [
  // Sumando cada día: como el cuadro diario que se reporta (una instalación cuenta cada día que se llama).
  ['Tratadas (suma de cada día, como el reporte diario)', (s) => s.tratadasDia, 0, ''],
  ['Contactadas (suma de cada día)', (s) => s.contactadasDia, 0, ''],
  ['% contactación (suma de cada día, como el reporte)', (s) => pctDe(s.contactadasDia, s.tratadasDia), 1, ' %'],
  // Contacto único: cada instalación cuenta una vez en todo el rango (desde → día).
  ['Tratadas únicas (cada instalación una vez en el rango)', tratadas, 0, ''],
  ['Contactadas únicas (contacto único)', (s) => s.contactadas, 0, ''],
  ['% contacto único (contactadas únicas / tratadas únicas)', (s) => pctDe(s.contactadas, tratadas(s)), 1, ' %'],
  ['Nº de vueltas sobre tratadas (intentos / tratadas)', (s) => (tratadas(s) ? s.totalIntentos / tratadas(s) : 0), 2, ''],
  ['Nº de vueltas', (s) => s.mediaIntentos, 2, ''],
  ['Vueltas completas', (s) => s.vueltasCompletas, 0, ''],
  ['Instalaciones BBDD', (s) => s.total, 0, ''],
  ['Contactación sobre la BBDD (contactadas / gestionables)', (s) => pctDe(s.contactadas, s.gestionables), 1, ' %'],
  ['Gestionables', (s) => s.gestionables, 0, ''],
  ['Ilocalizadas', (s) => s.ilocalizadas, 0, ''],
  ['Sin intentos', (s) => s.sinIntentos, 0, ''],
  ['Excluidas', (s) => s.excluidas, 0, ''],
  ['Intentos totales', (s) => s.totalIntentos, 0, ''],
  ['Contactadas en 1er intento', (s) => s.contacto1, 0, ''],
  ['Contactadas en 2º intento', (s) => s.contacto2, 0, ''],
  ['Contactadas en 3er intento o más', (s) => s.contacto3mas, 0, ''],
  ['Ilocalizados antes de contactar', (s) => s.mediaIlocAntes, 2, ''],
];
// Mismo orden que en "Situación a ese día": primero lo que va sobre tratadas.
const METRICAS_BBDD_AL = [
  ['Nº de vueltas de la BBDD', (s) => s.mediaIntentos, 2, ''],
  ['Vueltas completas de la BBDD', (s) => s.vueltasCompletas, 0, ''],
  ['Contactación de la BBDD (contactadas / gestionables)', (s) => pctDe(s.contactadas, s.gestionables), 1, ' %'],
];
const METRICAS_DIA = [
  ['Tratadas ese día (instalaciones llamadas)', (d) => d.instLlamadas, 0, ''],
  ['Contactadas ese día', (d) => d.contactadas, 0, ''],
  ['% contactación sobre tratadas', (d) => d.pctContactoDia, 1, ' %'],
  ['Nº de vueltas sobre tratadas (llamadas / tratadas)', (d) => d.llamadasPorInst, 2, ''],
  ['Ilocalizadas ese día (tratadas sin contacto)', (d) => d.ilocalizadas, 0, ''],
  ['Llamadas (commlogs) del día', (d) => d.llamadas, 0, ''],
  ['% contactadas sobre la BBDD', (d) => d.pctSobreBbdd, 2, ' %'],
  ['Commlogs de contacto válido', (d) => d.contactos, 0, ''],
  ['Commlogs de no contacto', (d) => d.noContacto, 0, ''],
  ['Excluidas ese día', (d) => d.excluidas, 0, ''],
];

function delta(a, b, dec, suf) {
  if (a == null || b == null) return '<td class="n">—</td>';
  const d = b - a;
  const cls = Math.abs(d) < 1e-9 ? 'eq' : d > 0 ? 'up' : 'down';
  const signo = d > 0 ? '▲ +' : d < 0 ? '▼ ' : '';
  return `<td class="n"><span class="delta ${cls}">${signo}${fmt(d, dec)}${suf === ' %' ? ' p.p.' : suf}</span></td>`;
}
const val = (s, f, dec, suf) => (s ? `${fmt(f(s), dec)}${suf}` : '—');

let compId = 0;
const campPreferida = { A: null, B: null };
async function comparar() {
  if (!$('mes').options.length || !hayLogs) return;
  rellenarMesesComp();
  if (!$('diaA').value || !$('diaB').value || !$('mesA').value || !$('mesB').value) fijarDias('mes');
  const A = $('diaA').value, B = $('diaB').value, mA = $('mesA').value, mB = $('mesB').value;
  const modo = modoComp;
  for (const [btn, m] of [['btnModoDia', 'dia'], ['btnModoAcum', 'acum']]) $(btn).classList.toggle('sec', modo !== m);
  $('ayudaModo').textContent = modo === 'dia'
    ? 'Día único: solo los commlogs del día elegido, cruzados con la BBDD que elijas.'
    : 'Situación a ese día: cómo íbamos con esa BBDD hasta ese día (commlogs desde el 15 del mes anterior hasta el día elegido, sin pasar del fin de mes). «Suma de cada día» cuenta una instalación cada día que se llamó, igual que el cuadro diario que se reporta; «contacto único» la cuenta una sola vez en el rango. Con «Desde el lunes» el rango es la semana de ese día.';
  // "Commlogs desde" de cada lado (solo modo situación): por defecto la regla de su BBDD;
  // se reinicia al cambiar de BBDD y se puede editar para mirar antes/después de una fecha.
  for (const l of ['A', 'B']) {
    const m = $('mes' + l).value;
    if ($('desde' + l).dataset.mes !== m || !$('desde' + l).value) {
      $('desde' + l).value = rangoBbdd(m).desde;
      $('desde' + l).dataset.mes = m;
    }
  }
  document.querySelectorAll('.soloAcum').forEach((e) => e.classList.toggle('hidden', modo !== 'acum'));
  const id = ++compId;
  $('notaComp').textContent = 'Calculando…';
  let ea, eb;
  try {
    [ea, eb] = await Promise.all([estadoAl(mA, A, modo, $('desdeA').value), estadoAl(mB, B, modo, $('desdeB').value)]);
    [ea.bbddAl, eb.bbddAl] = await Promise.all([bbddAl(mA, A), bbddAl(mB, B)]);
  } catch (err) {
    $('notaComp').textContent = 'Error: ' + err.message;
    return;
  }
  if (id !== compId) return; // llegó otra comparación más reciente
  const nota = modo === 'dia'
    ? (e, d, m, l) => `${l}: commlogs del ${fDia(d)} cruzados con la BBDD ${nombreBbdd(m)}.`
    : (e, d, m, l) => e.vacio
      ? `${l}: el ${fDia(d)} es anterior a «Commlogs desde» (${fDia(e.desde)}); adelanta esa fecha para ver ese día.`
      : `${l}: BBDD ${nombreBbdd(m)}, commlogs del ${fDia(e.desde)} al ${fDia(e.hasta)}${e.recortado ? ' (cierre de mes)' : ''}.`;
  const martes = (d) => (PROG === 'to' && parseFecha(d).getDay() === 2 ? ' Ojo: los martes no hay BBDD de TakeOver.' : '');
  $('notaComp').textContent = `${nota(ea, A, mA, 'A')}${martes(A)} ${nota(eb, B, mB, 'B')}${martes(B)}`;

  // Cada lado tiene su campaña: se rellenan con las campañas de su BBDD y se
  // mantiene la elegida si sigue existiendo (si no, la del dashboard o la primera).
  const sel = $('campana').value;
  for (const [l, e] of [['A', ea], ['B', eb]]) {
    const cs = Object.keys(e.datos);
    const prev = campPreferida[l] && cs.includes(campPreferida[l]) ? campPreferida[l] : $('camp' + l).value || load('camp' + l);
    campPreferida[l] = null;
    const diarias = cs.filter((c) => c.startsWith(PRE_DIARIA));
    const solas = cs.filter((c) => !c.endsWith(SUF_JUNTAS) && !c.startsWith(PRE_DIARIA)), juntas = cs.filter((c) => c.endsWith(SUF_JUNTAS));
    $('camp' + l).innerHTML = `<optgroup label="Por separado">${solas.map((c) => `<option>${escapeHtml(c)}</option>`).join('')}</optgroup>` +
      (juntas.length ? `<optgroup label="Juntas">${juntas.map((c) => `<option>${escapeHtml(c)}</option>`).join('')}</optgroup>` : '') +
      (diarias.length ? `<optgroup label="BBDD diarias (carga del día anterior; el lunes, la del sábado y domingo)">${diarias.map((c) => `<option>${escapeHtml(c)}</option>`).join('')}</optgroup>` : '');
    $('camp' + l).value = cs.includes(prev) ? prev : cs.includes(sel) ? sel : cs[0] || '';
  }
  const cA = $('campA').value, cB = $('campB').value;
  const camps = [...new Set([...Object.keys(ea.datos), ...Object.keys(eb.datos)])];
  const campSel = cA;
  const da = ea.datos[cA], db = eb.datos[cB];
  const metricas = modo === 'dia' ? METRICAS_DIA : METRICAS_ACUM;
  const fila = (l, x, y, f, dec, suf) => `<tr><td>${l}</td><td class="n">${val(x, f, dec, suf)}</td><td class="n"><b>${val(y, f, dec, suf)}</b></td>${delta(x && f(x), y && f(y), dec, suf)}</tr>`;
  const filaSeccion = (t) => `<tr><td colspan="4" style="background:var(--surface-2);font-weight:600;font-size:12px;color:var(--text-2)">${t}</td></tr>`;
  const cab = modo === 'dia' ? 'Medida (solo commlogs de ese día)' : 'Medida (en el rango: commlogs desde → día elegido)';
  $('tituloCompDia').textContent = `A: ${cA} · ${fDia(A)} (${nombreBbdd(mA)})  frente a  B: ${cB} · ${fDia(B)} (${nombreBbdd(mB)})`;
  // En modo situación la cabecera muestra el rango completo (desde → día); en día único, solo el día.
  const etqRango = (e, d) => (modo === 'acum' && !e.vacio ? `${fDia(e.desde)} → ${fDia(e.hasta)}` : fDia(d));
  $('tablaCompDia').innerHTML = `<thead><tr><th>${cab}</th><th class="n">A · ${escapeHtml(cA)} · ${etqRango(ea, A)}</th><th class="n">B · ${escapeHtml(cB)} · ${etqRango(eb, B)}</th><th class="n">Diferencia</th></tr></thead><tbody>${
    filaSeccion('Cómo iba la BBDD a ese día (desde el inicio de la BBDD hasta el día marcado, incluido)') +
    METRICAS_BBDD_AL.map(([l, f, dec, suf]) => fila(l, ea.bbddAl[cA], eb.bbddAl[cB], f, dec, suf)).join('') +
    filaSeccion(modo === 'dia' ? 'Solo ese día' : 'En el rango elegido') +
    metricas.map(([l, f, dec, suf]) => fila(l, da, db, f, dec, suf)).join('')
  }</tbody>`;
  const celdas3 = (x, y, f, dec, suf) => `<td class="n">${val(x, f, dec, suf)}</td><td class="n"><b>${val(y, f, dec, suf)}</b></td>${delta(x && f(x), y && f(y), dec, suf)}`;
  const cols = modo === 'dia'
    ? [['Tratadas', (d) => d.instLlamadas, 0, ''], ['Contactadas', (d) => d.contactadas, 0, ''], ['% s/ tratadas', (d) => d.pctContactoDia, 1, ' %'], ['Vueltas s/ tratadas', (d) => d.llamadasPorInst, 2, '']]
    : [['Tratadas', tratadas, 0, ''], ['Contactadas', (s) => s.contactadas, 0, ''], ['% s/ tratadas', (s) => pctDe(s.contactadas, tratadas(s)), 1, ' %'], ['Nº vueltas', (s) => s.mediaIntentos, 2, '']];
  $('tablaCompCamp').innerHTML = `<thead><tr><th>Campaña</th><th class="n">Vueltas BBDD A</th><th class="n">Vueltas BBDD B</th><th class="n">Dif.</th>${
    cols.map(([l]) => `<th class="n">${l} A</th><th class="n">${l} B</th><th class="n">Dif.</th>`).join('')}</tr></thead><tbody>${
    camps.map((c) => {
      const x = ea.datos[c], y = eb.datos[c];
      return `<tr class="${c === campSel ? 'sel' : ''}"><td>${escapeHtml(c)}</td>${celdas3(ea.bbddAl[c], eb.bbddAl[c], (s) => s.mediaIntentos, 2, '')}${cols.map(([, f, dec, suf]) => celdas3(x, y, f, dec, suf)).join('')}</tr>`;
    }).join('')
  }</tbody>`;
}
for (const [btn, m] of [['btnModoDia', 'dia'], ['btnModoAcum', 'acum']]) {
  $(btn).addEventListener('click', () => { modoComp = m; store('modoComp', m); comparar(); });
}
for (const l of ['A', 'B']) {
  // Al cambiar el día se propone la BBDD del mes de ese día.
  // Si el día cambia de mes se propone la BBDD de ese mes; si sigue en el mismo mes se
  // respeta la BBDD elegida (p. ej. una segmentada).
  $('dia' + l).addEventListener('change', () => {
    const d = $('dia' + l).value;
    // En TakeOver la BBDD del día D está en el mes de su carga (D - 1) y se elige sola.
    const ref = d && PROG === 'to' ? inicioCargaDe(d) : d;
    if (ref && mesBase($('mes' + l).value) !== ref.slice(0, 7)) $('mes' + l).value = mesParaDia(ref);
    if (d && PROG === 'to') campPreferida[l] = etqDiaria(d);
    comparar();
  });
  $('mes' + l).addEventListener('change', comparar);
  $('desde' + l).addEventListener('change', comparar);
  // Contacto único de la semana: el rango empieza el lunes de la semana de ese día.
  $('lunes' + l).addEventListener('click', () => {
    const d = $('dia' + l).value;
    if (!d) return;
    $('desde' + l).value = sumarDias(d, -((parseFecha(d).getDay() + 6) % 7));
    comparar();
  });
  $('camp' + l).addEventListener('change', () => { store('camp' + l, $('camp' + l).value); comparar(); });
}
$('btnCompMes').addEventListener('click', () => { fijarDias('mes'); comparar(); });
$('btnCompHoy').addEventListener('click', () => { fijarDias('semana'); comparar(); });

// Upsell: la sección de llamadas no espera a la BBDD ni a los commlogs.
if (ESP === 'up') pintarDetalle();
