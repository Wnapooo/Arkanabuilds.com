// /api/zzz-catalog  (motores-W y discos desde nanoka, sin KV)
export const config = { runtime: 'edge' };

const NANOKA = 'https://static.nanoka.cc';
const bareName = (p) => String(p || '').split('/').pop().replace(/\.[a-z0-9]+$/i, '');
const nameOf = (x) => {
  const v = x && (x.en || x.zh || x.name);
  return typeof v === 'string' ? v : (v && v.name) || '';
};

function json(data, status = 200, cache = 'no-store') {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': cache },
  });
}

export default async function handler(request) {
  if (request.method !== 'GET') return json({ error: 'método no permitido' }, 405);
  try {
    const man = await (await fetch(NANOKA + '/manifest.json')).json();
    const z = (man && man.zzz) || {};
    // 'live' primero; después cualquier otra versión que anuncie nanoka (beta, nueva, etc.) para traer lo más reciente
    const vers = [];
    const add = (v) => { if (typeof v === 'string' && /^[\w.\-]{1,24}$/.test(v) && !vers.includes(v)) vers.push(v); };
    add(z.live);
    Object.values(z).forEach((v) => (Array.isArray(v) ? v.forEach(add) : add(v)));
    if (!vers.length) return json({ error: 'sin versión' }, 502);
    const get = (v, f) => fetch(NANOKA + '/zzz/' + v + '/' + f + '.json')
      .then((r) => (r.ok ? r.json() : null)).catch(() => null);
    const lst = (o) => Object.entries(o || {})
      .map(([i, x]) => ({ i: String(i), n: nameOf(x).slice(0, 80), c: bareName(x && x.icon).slice(0, 100) }))
      .filter((x) => x.n);
    // une todas las versiones SIN quitar nada: lo que ya estaba se conserva y se suman los nuevos
    const merge = async (f) => {
      const map = new Map();
      for (const v of vers.slice(0, 4)) {
        lst(await get(v, f)).forEach((x) => {
          const old = map.get(x.i);
          if (!old) map.set(x.i, x);
          else if (!old.c && x.c) old.c = x.c;
        });
      }
      return [...map.values()];
    };
    const [cones, sets] = await Promise.all([merge('weapon'), merge('equipment')]);
    if (!cones.length || !sets.length) return json({ error: 'catálogo vacío' }, 502);
    // cacheado 10 min en el edge de Vercel
    return json({ cones, sets }, 200, 'public, max-age=600');
  } catch {
    return json({ error: 'catálogo no disponible' }, 502);
  }
}
