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
    // Armas nuevas que nanoka muestra en su web pero aún no están en su JSON: se buscan en sus páginas (id siguiente al mayor)
    // y, por si eso falla, se añaden a mano las conocidas. Nunca quitan nada: solo suman las que falten.
    const EXTRA = [
      { i: '14160', n: 'Dragonfire Mirage', c: 'Weapon_S_1601' },
      { i: '14165', n: 'Requiem Araneae', c: 'Weapon_S_1651' },
      { i: '14166', n: 'Iridescent Starsong', c: 'Weapon_S_1661' },
    ];
    const probeWeapons = async (list) => {
      const have = new Set(list.map((x) => x.i));
      const max = list.reduce((m, x) => Math.max(m, parseInt(x.i, 10) || 0), 0);
      // ids nuevos (siguientes al mayor) + los que ya están pero todavía sin icono, para rellenarlo cuando nanoka lo publique
      const ids = [...new Set([
        ...Array.from({ length: 12 }, (_, k) => String(max + 1 + k)).filter((id) => !have.has(id)),
        // huecos recientes (ids que faltan justo debajo del mayor, como un arma que nanoka no puso en su JSON)
        ...Array.from({ length: 20 }, (_, k) => String(max - k)).filter((id) => !have.has(id)),
        ...list.filter((x) => !x.c && /^1\d{4}$/.test(x.i)).map((x) => x.i),
      ])];
      const found = await Promise.all(ids.map(async (id) => {
        try {
          const r = await fetch('https://zzz.nanoka.cc/weapon/' + id, { signal: AbortSignal.timeout(4000) });
          if (!r.ok) return null;
          const t = await r.text();
          const c = (t.match(/\/assets\/zzz\/(Weapon_[\w]+)\.webp/) || [])[1];
          const n = (t.match(/<title>\s*([^<]+?)\s*[—–-]\s*nanoka\.cc\s*<\/title>/i) || [])[1];
          return c && n ? { i: id, n: n.slice(0, 80), c: c.slice(0, 100) } : null;
        } catch { return null; }
      }));
      found.filter(Boolean).forEach((x) => {
        const cur = list.find((y) => y.i === x.i);
        if (cur) { if (!cur.c) cur.c = x.c; } else { list.push(x); have.add(x.i); }
      });
      EXTRA.forEach((x) => { if (!have.has(x.i)) { list.push({ ...x }); have.add(x.i); } });
      return list;
    };
    const [cones0, sets] = await Promise.all([merge('weapon'), merge('equipment')]);
    const cones = await probeWeapons(cones0);
    if (!cones.length || !sets.length) return json({ error: 'catálogo vacío' }, 502);
    // cacheado 10 min en el edge de Vercel
    return json({ cones, sets }, 200, 'public, max-age=600');
  } catch {
    return json({ error: 'catálogo no disponible' }, 502);
  }
}
