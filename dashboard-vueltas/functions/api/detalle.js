// Detalle de llamadas de Upsell Vencimiento (CSV «UpsVenci»: una fila por llamada) en KV (binding BBDD):
//   up:det:<AAAA-MM> -> {'AAAA-MM-DD': [[hora 'HH:MM', teléfono, matrícula, servicio 'V'|'4'|'', segundos hablados], ...]}
//   up:det:index     -> [{mes, dias, llamadas, actualizado}]
// GET           -> índice
// GET ?mes=     -> datos del mes
// PUT ?mes=     -> body {dias: {...}}: sustituye los días que vienen y deja el resto del mes

const json = (d, status = 200) => new Response(JSON.stringify(d), {
  status, headers: { 'Content-Type': 'application/json; charset=utf-8' },
});
const MES = /^\d{4}-(0[1-9]|1[0-2])$/;
const DIA = /^\d{4}-\d{2}-\d{2}$/;
const PRE_LL = 'up:det:';
// ?tipo=bb -> BBDD de Vencimiento y 4PRO del mes para el contacto único: up:detbb:<AAAA-MM> -> {instalación: [campaña 'V'|'4', [teléfonos]]}
const PRE_BB = 'up:detbb:';
const MAX_BYTES = 20 * 1024 * 1024;

export async function onRequest({ request, env }) {
  const kv = env.BBDD;
  const url = new URL(request.url);
  const mes = url.searchParams.get('mes');
  if (mes && !MES.test(mes)) return json({ error: 'mes inválido' }, 400);
  const bb = url.searchParams.get('tipo') === 'bb';
  const PRE = bb ? PRE_BB : PRE_LL;
  const indice = async () => (await kv.get(PRE + 'index', 'json')) || [];

  if (request.method === 'GET') {
    if (!mes) return json(await indice());
    return json((await kv.get(PRE + mes, 'json')) || {});
  }

  if (request.method === 'PUT' && mes) {
    const texto = await request.text();
    if (texto.length > MAX_BYTES) return json({ error: 'Demasiadas llamadas para un mes' }, 413);
    let body;
    try { body = JSON.parse(texto); } catch { return json({ error: 'Formato inválido' }, 400); }
    if (bb) {
      // La BBDD del mes se sustituye entera.
      const inst = {};
      for (const [id, v] of Object.entries(body.inst || {})) {
        if (!Array.isArray(v) || !Array.isArray(v[1])) continue;
        inst[String(id).slice(0, 20)] = [v[0] === '4' ? '4' : 'V', v[1].map((t) => String(t).replace(/\D/g, '').slice(0, 15)).filter(Boolean).slice(0, 8)];
      }
      try {
        await kv.put(PRE + mes, JSON.stringify(inst));
        const idx = (await indice()).filter((i) => i.mes !== mes);
        idx.push({ mes, instalaciones: Object.keys(inst).length, actualizado: Date.now() });
        idx.sort((a, b) => a.mes.localeCompare(b.mes));
        await kv.put(PRE + 'index', JSON.stringify(idx));
        return json({ ok: true, instalaciones: Object.keys(inst).length });
      } catch (err) {
        return json({ error: 'No se pudo guardar, vuelve a intentarlo: ' + String(err && err.message || err).slice(0, 120) }, 429);
      }
    }
    const datos = (await kv.get(PRE + mes, 'json')) || {};
    for (const [dia, filas] of Object.entries(body.dias || {})) {
      if (!DIA.test(dia) || !dia.startsWith(mes + '-') || !Array.isArray(filas)) continue;
      datos[dia] = filas.filter((f) => Array.isArray(f) && f.length === 5).map(([h, t, m, s, seg]) =>
        [String(h).slice(0, 5), String(t).slice(0, 20), String(m).slice(0, 20), s === 'V' || s === '4' ? s : '', Math.max(0, Math.round(+seg) || 0)]);
    }
    try {
      await kv.put(PRE + mes, JSON.stringify(datos));
      const llamadas = Object.values(datos).reduce((n, f) => n + f.length, 0);
      const idx = (await indice()).filter((i) => i.mes !== mes);
      idx.push({ mes, dias: Object.keys(datos).length, llamadas, actualizado: Date.now() });
      idx.sort((a, b) => a.mes.localeCompare(b.mes));
      await kv.put(PRE + 'index', JSON.stringify(idx));
      return json({ ok: true, llamadas });
    } catch (err) {
      // Normalmente, demasiadas escrituras seguidas en la misma clave (límite de 1 por segundo): reintentar.
      return json({ error: 'No se pudo guardar, vuelve a intentarlo: ' + String(err && err.message || err).slice(0, 120) }, 429);
    }
  }

  return json({ error: 'Método no soportado' }, 405);
}
