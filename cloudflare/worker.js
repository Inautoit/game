// ABIERTO = true: entra cualquiera. Con false vuelve la puerta con código (el secreto CODE del Worker): sin él no se sirve nada.
const ABIERTO = true;
import files from './dist/manifest.js';
const COOKIE = 'pase', DAYS = 180, enc = new TextEncoder();
const norm = (s) => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const pass = async (code) => { const k = await crypto.subtle.importKey('raw', enc.encode(code), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']); return [...new Uint8Array(await crypto.subtle.sign('HMAC', k, enc.encode('alta-montana')))].map((b) => b.toString(16).padStart(2, '0')).join(''); };
const HEAD = { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-robots-tag': 'noindex, nofollow', 'referrer-policy': 'no-referrer', 'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'" };
const door = (bad) => new Response(`<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Alta Montaña</title><style>
*{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;padding:24px;background:#1a2229;color:#fff;font:17px/1.5 system-ui,sans-serif}form{width:100%;max-width:340px}h1{margin:0 0 4px;font-size:38px;line-height:1.1}p{margin:0 0 20px;color:#c3ccd4}label{display:block;margin-bottom:6px;font-weight:600}
input,button{width:100%;font:inherit;border-radius:6px;padding:13px 14px;border:0}input{letter-spacing:.12em;text-transform:uppercase;background:#fff;color:#111}button{margin-top:12px;background:#d2232a;color:#fff;font-weight:700;font-size:19px}:focus-visible{outline:3px solid #8fc7ff;outline-offset:2px}.bad{color:#ffb0a8;margin:10px 0 0}</style>
<form method="post" action="/entrar"><h1>Alta Montaña</h1><p>Prueba privada. Escribe el código que te han pasado.</p><label for="c">Código</label><input id="c" name="codigo" required autofocus autocomplete="off" autocapitalize="characters" spellcheck="false"${bad ? ' aria-describedby="e"' : ''}>${bad ? '<p class="bad" id="e" role="alert">Ese código no es correcto.</p>' : ''}<button>Entrar</button></form></html>`, { status: bad ? 403 : 401, headers: HEAD });
export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (ABIERTO) { if (url.pathname === '/entrar' || url.searchParams.has('codigo')) return new Response(null, { status: 303, headers: { location: '/', 'cache-control': 'no-store' } }); } else {      // los enlaces antiguos con código siguen valiendo
    const code = norm(env.CODE); if (code.length < 8) return new Response('Falta configurar el código', { status: 503 });
    const good = await pass(code);
    const enter = async (c) => { if (await pass(norm(c) || '-') !== good) return door(true); return new Response(null, { status: 303, headers: { location: '/', 'cache-control': 'no-store', 'set-cookie': `${COOKIE}=${good}; Path=/; Max-Age=${DAYS * 86400}; HttpOnly; Secure; SameSite=Lax` } }); };
    if (url.pathname === '/entrar' && req.method === 'POST') { const f = await req.formData().catch(() => null); return enter(f?.get('codigo')); }
    if (url.searchParams.has('codigo')) return enter(url.searchParams.get('codigo'));
    if (!(req.headers.get('cookie') || '').split(/;\s*/).includes(`${COOKIE}=${good}`)) return url.pathname === '/robots.txt' ? new Response('User-agent: *\nDisallow: /\n') : door(false);
    }
    if (url.pathname === '/robots.txt') return new Response('User-agent: *\nDisallow: /\n');
    // archivos: guardados en KV por su huella, que sirve también de etag
    const f = Object.hasOwn(files, url.pathname) && files[url.pathname]; if (!f) return new Response('No existe', { status: 404 }); if (req.method !== 'GET' && req.method !== 'HEAD') return new Response(null, { status: 405 });
    const h = { 'content-type': f[1], etag: `"${f[0]}"`, 'cache-control': 'private, no-cache', 'x-robots-tag': 'noindex, nofollow', 'x-content-type-options': 'nosniff' };
    if ((req.headers.get('if-none-match') || '').includes(f[0])) return new Response(null, { status: 304, headers: h });
    const body = await env.FILES.get(f[0], { type: 'stream', cacheTtl: 86400 }); return body ? new Response(req.method === 'HEAD' ? null : body, { headers: h }) : new Response('Falta el archivo', { status: 500 });
  },
};
