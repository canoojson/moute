// API de Mou-te: proxy con caché de las fuentes en tiempo real, avisos, buscador de lugares y rutas a pie.
// Todo lo estático (app y datos de horarios) lo sirven los assets de Cloudflare.
import { Hono } from 'hono';
import type { Aviso, LlegadaRT, RespuestaLlegadas, VehiculoRT } from '../shared/tiempo-real.ts';
import { ahoraMadrid } from '../shared/datos.ts';
import { emtAvisos, emtLlegadas, emtVehiculos, fgvAvisos, fgvLlegadas, mbAvisos, mbLlegadas, textoPlano } from './rt/parsers.ts';

type Env = { ASSETS: Fetcher };
const app = new Hono<{ Bindings: Env }>();

const UA_NAVEGADOR = 'Mozilla/5.0 (compatible; Mou-te/1.0; +https://moute.canoojson.dev)';
const UA_APP = 'Mou-te/1.0 (+https://moute.canoojson.dev)';

/** Caché compartida (Cache API) + memoria del isolate. Agrupa peticiones simultáneas a la misma clave. */
const memoria = new Map<string, { hasta: number; valor: unknown }>();
const enCurso = new Map<string, Promise<unknown>>();
async function cacheado<T>(clave: string, ttl: number, fn: () => Promise<T>): Promise<T> {
  const m = memoria.get(clave);
  if (m && m.hasta > Date.now()) return m.valor as T;
  const ya = enCurso.get(clave);
  if (ya) return ya as Promise<T>;
  const p = (async () => {
    const url = new Request(`https://cache.moute.internal/${encodeURIComponent(clave)}`);
    const cache = (caches as unknown as { default: Cache }).default;
    const hit = await cache.match(url);
    if (hit) {
      const v = (await hit.json()) as T;
      memoria.set(clave, { hasta: Date.now() + ttl * 500, valor: v });
      return v;
    }
    const v = await fn();
    memoria.set(clave, { hasta: Date.now() + ttl * 1000, valor: v });
    await cache.put(url, new Response(JSON.stringify(v), { headers: { 'Cache-Control': `max-age=${ttl}`, 'Content-Type': 'application/json' } }));
    return v;
  })();
  enCurso.set(clave, p);
  try { return await p; } finally { enCurso.delete(clave); }
}

async function traer(url: string, init: RequestInit & { timeout?: number } = {}): Promise<Response> {
  const r = await fetch(url, {
    ...init,
    headers: { 'User-Agent': UA_NAVEGADOR, ...(init.headers ?? {}) },
    signal: AbortSignal.timeout(init.timeout ?? 7000),
  });
  if (!r.ok) throw new Error(`HTTP ${r.status} de ${new URL(url).host}`);
  return r;
}

// ---------------- llegadas ----------------

async function llegadasEmt(cod: string): Promise<LlegadaRT[]> {
  const r = await traer(`https://geoportal.emtvalencia.es/EMT/mapfunctions/MapUtilsPetitions.php?sec=getSAE&parada=${encodeURIComponent(cod)}&adaptados=false&idioma=es&nocache=${Date.now()}`);
  return emtLlegadas(await r.text());
}

async function llegadasFgv(cod: string): Promise<LlegadaRT[]> {
  const seg = ahoraMadrid().seg;
  try {
    const body = new URLSearchParams({ action: 'formularios_ajax', data: `action=info-estacion&id=${cod}&lang=es` });
    const r = await traer('https://www.metrovalencia.es/wp-admin/admin-ajax.php', {
      method: 'POST', body, headers: { 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8', 'X-Requested-With': 'XMLHttpRequest' },
    });
    const j = (await r.json()) as { html?: string };
    const ll = fgvLlegadas(j.html ?? '', seg);
    if (ll.length || /item--proximos|Temps|Tiempos/.test(j.html ?? '')) return ll;
    throw new Error('respuesta vacía');
  } catch {
    // Respaldo: panel de salidas del Ayuntamiento (horas de salida).
    const r = await traer(`https://geoportal.valencia.es/geoportal-services/api/v1/salidas-metro.html?estacion=${encodeURIComponent(cod)}&lang=es`);
    const txt = textoPlano(await r.text());
    const out: LlegadaRT[] = [];
    for (const m of txt.matchAll(/(\d+) - [^,]+?,\s*Destino ([^-]+?) - (\d{1,2}):(\d{2})/g)) {
      let d = +m[3] * 3600 + +m[4] * 60 - seg;
      if (d < -3600) d += 86400;
      if (d < -60) continue;
      out.push({ linea: m[1], destino: m[2].trim(), min: Math.max(0, Math.round(d / 60)) });
    }
    return out;
  }
}

async function llegadasMb(cod: string): Promise<LlegadaRT[]> {
  const r = await traer(`https://api.softoursistemas.com/metrobus/estimacion/ocupacion/${encodeURIComponent(cod)}`, { headers: { Accept: 'application/json' } });
  return mbLlegadas(await r.json());
}

const LLEGADAS = { emt: llegadasEmt, fgv: llegadasFgv, mb: llegadasMb } as const;

const COD_VALIDO = /^[A-Za-z0-9_-]{1,20}$/;
/** Tope de cada estación dentro de un lote: si tarda más, el lote sale sin ella (y la caché se llena igual). */
const TOPE_LOTE_MS = 3000;
const MAX_LOTE = 16;

/** Llegadas de una parada con la caché compartida (20 s), con los minutos ya descontados. */
async function llegadasDe(op: keyof typeof LLEGADAS, cod: string, aviva?: (p: Promise<unknown>) => void): Promise<RespuestaLlegadas> {
  const p = cacheado<RespuestaLlegadas>(`ll:${op}:${cod}`, 20, async () => ({ op, parada: cod, obtenido: Date.now(), llegadas: await LLEGADAS[op](cod) }));
  aviva?.(p.catch(() => {}));
  try {
    const r = await p;
    // Los minutos son relativos al momento en que se obtuvieron: descuenta lo que haya pasado en caché.
    const pasado = Math.floor((Date.now() - r.obtenido) / 60000);
    return { ...r, llegadas: r.llegadas.map((l) => ({ ...l, min: Math.max(0, l.min - pasado) })) };
  } catch (e) {
    return { op, parada: cod, obtenido: Date.now(), llegadas: [], error: String((e as Error).message ?? e) };
  }
}

app.get('/api/llegadas/lote', async (c) => {
  // ?p=fgv:70,emt:2219,…  (máximo 16). Una sola petición para todos los paneles que ajustan vehículos.
  const lista = [...new Set((c.req.query('p') ?? '').split(',').filter(Boolean))];
  const pares = lista.map((x) => x.split(':') as [string, string]);
  if (!pares.length || pares.length > MAX_LOTE || pares.some(([op, cod]) => !(op in LLEGADAS) || !COD_VALIDO.test(cod ?? ''))) {
    return c.json({ error: `parámetros no válidos (de 1 a ${MAX_LOTE} paradas op:código)` }, 400);
  }
  const t0 = Date.now();
  // waitUntil: si una estación se pasa del tope, su consulta sigue y deja la caché lista para la próxima vez.
  let ctx: { waitUntil(p: Promise<unknown>): void } | undefined;
  try { ctx = c.executionCtx; } catch { /* tests */ }
  const aviva = ctx ? (p: Promise<unknown>) => ctx!.waitUntil(p) : undefined;
  const resultados = await Promise.all(pares.map(async ([op, cod]) => {
    let reloj: ReturnType<typeof setTimeout> | undefined;
    const tope = new Promise<RespuestaLlegadas>((res) => {
      reloj = setTimeout(() => res({ op: op as RespuestaLlegadas['op'], parada: cod, obtenido: Date.now(), llegadas: [], error: 'lento' }), TOPE_LOTE_MS);
    });
    try { return await Promise.race([llegadasDe(op as keyof typeof LLEGADAS, cod, aviva), tope]); } finally { clearTimeout(reloj); }
  }));
  return c.json({ resultados, ms: Date.now() - t0 }, 200, { 'Cache-Control': 'no-store' });
});

app.get('/api/llegadas/:op/:cod', async (c) => {
  const op = c.req.param('op') as keyof typeof LLEGADAS;
  const cod = c.req.param('cod');
  if (!(op in LLEGADAS) || !COD_VALIDO.test(cod)) return c.json({ error: 'parámetros no válidos' }, 400);
  return c.json(await llegadasDe(op, cod), 200, { 'Cache-Control': 'no-store' });
});

// ---------------- vehículos ----------------

app.get('/api/vehiculos/emt', async (c) => {
  try {
    const v = await cacheado<VehiculoRT[]>('veh:emt', 15, async () => {
      const r = await traer('https://geoportal.valencia.es/server/rest/services/EMT/Seguimiento_EMT/MapServer/384/query?where=1%3D1&outFields=gid,linea,trayecto,fecha&f=json&outSR=4326');
      return emtVehiculos(await r.json());
    });
    // Descarta posiciones de hace más de 3 minutos.
    const ahora = Date.now();
    return c.json({ vehiculos: v.filter((x) => !x.ts || ahora - x.ts < 180000) }, 200, { 'Cache-Control': 'no-store' });
  } catch (e) {
    return c.json({ vehiculos: [], error: String((e as Error).message) }, 200);
  }
});

/** MetroBus: las posiciones vienen dentro de las estimaciones por parada; se consultan unas pocas paradas de la línea. */
app.get('/api/vehiculos/mb', async (c) => {
  const linea = (c.req.query('linea') ?? '').toUpperCase();
  const paradas = (c.req.query('paradas') ?? '').split(',').filter((x) => /^\w{1,12}$/.test(x)).slice(0, 8);
  const vistos = new Map<string, VehiculoRT>();
  await Promise.all(paradas.map(async (cod) => {
    try {
      const r = await cacheado<RespuestaLlegadas>(`ll:mb:${cod}`, 20, async () => ({ op: 'mb', parada: cod, obtenido: Date.now(), llegadas: await llegadasMb(cod) }));
      for (const l of r.llegadas) {
        if (l.lat === undefined || l.lon === undefined || !l.vehiculo) continue;
        if (linea && l.linea !== linea) continue;
        vistos.set(l.vehiculo, { op: 'mb', id: l.vehiculo, linea: l.linea, lat: l.lat, lon: l.lon, destino: l.destino, ts: null });
      }
    } catch { /* una parada que falla no tumba el resto */ }
  }));
  return c.json({ vehiculos: [...vistos.values()] }, 200, { 'Cache-Control': 'no-store' });
});

// ---------------- avisos ----------------

app.get('/api/avisos', async (c) => {
  const fuentes: Record<string, () => Promise<Aviso[]>> = {
    emt: async () => emtAvisos(await (await traer('https://www.emtvalencia.es/wp/estado-del-servicio/', { timeout: 12000 })).text()),
    fgv: async () => {
      const body = new URLSearchParams({ action: 'formularios_ajax', data: 'action=alertas&lang=es' });
      const r = await traer('https://www.metrovalencia.es/wp-admin/admin-ajax.php', { method: 'POST', body, headers: { 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8', 'X-Requested-With': 'XMLHttpRequest' } });
      return fgvAvisos(await r.text());
    },
    mb: async () => mbAvisos(await (await traer('https://metgovalencia.com/avisos-de-lineas/')).text()),
  };
  const avisos: Aviso[] = [];
  const errores: Record<string, string> = {};
  await Promise.all(Object.entries(fuentes).map(async ([op, fn]) => {
    try { avisos.push(...(await cacheado<Aviso[]>(`avisos:${op}`, op === 'fgv' ? 120 : 600, fn))); }
    catch (e) { errores[op] = String((e as Error).message); }
  }));
  return c.json({ avisos, errores, obtenido: Date.now() }, 200, { 'Cache-Control': 'public, max-age=60' });
});

// ---------------- lugares ----------------

interface Lugar { nombre: string; detalle: string; lat: number; lon: number; tipo: string }
const BBOX = { minLon: -0.75, minLat: 39.2, maxLon: -0.1, maxLat: 39.75 }; // área metropolitana amplia

/** Límite sencillo por IP para no abusar de los servicios públicos de OSM. */
const cuota = new Map<string, { n: number; desde: number }>();
function dentroDeCuota(ip: string, max = 60): boolean {
  const ahora = Date.now();
  const q = cuota.get(ip);
  if (!q || ahora - q.desde > 60000) { cuota.set(ip, { n: 1, desde: ahora }); return true; }
  return ++q.n <= max;
}

app.get('/api/buscar', async (c) => {
  const q = (c.req.query('q') ?? '').trim().slice(0, 120);
  if (q.length < 3) return c.json({ lugares: [] });
  if (!dentroDeCuota(c.req.header('cf-connecting-ip') ?? 'x')) return c.json({ lugares: [], error: 'demasiadas búsquedas, espera un minuto' }, 429);
  try {
    const lugares = await cacheado<Lugar[]>(`geo:${q.toLowerCase()}`, 86400, async () => {
      const [photon, nominatim] = await Promise.allSettled([buscarPhoton(q), buscarNominatim(q)]);
      const a = photon.status === 'fulfilled' ? photon.value : [];
      const b = nominatim.status === 'fulfilled' ? nominatim.value : [];
      if (!a.length && !b.length && photon.status === 'rejected' && nominatim.status === 'rejected') throw new Error('buscadores no disponibles');
      // Mezcla sin duplicados (mismo nombre a < 150 m) y con los que coinciden con lo buscado primero.
      const norm = (x: string) => x.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
      const nq = norm(q);
      const out: Lugar[] = [];
      for (const l of [...a.slice(0, 5), ...b, ...a.slice(5)]) {
        if (out.some((x) => norm(x.nombre) === norm(l.nombre) && Math.abs(x.lat - l.lat) < 0.0015 && Math.abs(x.lon - l.lon) < 0.0018)) continue;
        out.push(l);
      }
      const nota = (l: Lugar) => { const n = norm(l.nombre); return n === nq ? 0 : nq.includes(n) || n.includes(nq) ? 1 : 2; };
      return out.map((l, i) => ({ l, i })).sort((x, y) => nota(x.l) - nota(y.l) || x.i - y.i).map((x) => x.l).slice(0, 8);
    });
    return c.json({ lugares }, 200, { 'Cache-Control': 'public, max-age=3600' });
  } catch (e) {
    return c.json({ lugares: [], error: String((e as Error).message) }, 502);
  }
});

async function buscarPhoton(q: string): Promise<Lugar[]> {
  const u = new URL('https://photon.komoot.io/api/');
  u.searchParams.set('q', q); u.searchParams.set('limit', '8'); u.searchParams.set('lat', '39.4699'); u.searchParams.set('lon', '-0.3763');
  u.searchParams.set('bbox', `${BBOX.minLon},${BBOX.minLat},${BBOX.maxLon},${BBOX.maxLat}`);
  const j = (await (await traer(u.toString(), { headers: { 'User-Agent': UA_APP }, timeout: 5000 })).json()) as { features: { geometry: { coordinates: [number, number] }; properties: Record<string, string> }[] };
  return j.features.map((f) => {
    const p = f.properties;
    const nombre = p.name || [p.street, p.housenumber].filter(Boolean).join(' ') || p.city || q;
    const detalle = [p.name && p.street ? [p.street, p.housenumber].filter(Boolean).join(' ') : '', p.district || p.locality, p.city].filter(Boolean).join(', ');
    return { nombre, detalle, lat: f.geometry.coordinates[1], lon: f.geometry.coordinates[0], tipo: p.osm_value || p.type || '' };
  });
}

async function buscarNominatim(q: string): Promise<Lugar[]> {
  const u = new URL('https://nominatim.openstreetmap.org/search');
  u.searchParams.set('q', q); u.searchParams.set('format', 'jsonv2'); u.searchParams.set('limit', '6');
  u.searchParams.set('viewbox', `${BBOX.minLon},${BBOX.maxLat},${BBOX.maxLon},${BBOX.minLat}`); u.searchParams.set('bounded', '1');
  u.searchParams.set('accept-language', 'es');
  const j = (await (await traer(u.toString(), { headers: { 'User-Agent': UA_APP }, timeout: 6000 })).json()) as { name: string; display_name: string; lat: string; lon: string; type: string }[];
  return j.map((x) => {
    const partes = x.display_name.split(',').map((t) => t.trim());
    // En direcciones el «nombre» es el número de portal: «Calle de Xàtiva 10».
    const esPortal = !x.name || /^\d+[a-z]?$/i.test(x.name);
    const nombre = esPortal && /^\d/.test(partes[0]) ? `${partes[1]} ${partes[0]}` : x.name || partes[0];
    const detalle = partes.slice(esPortal && /^\d/.test(partes[0]) ? 2 : 1, 4).join(', ');
    return { nombre, detalle, lat: +x.lat, lon: +x.lon, tipo: x.type };
  });
}

app.get('/api/inverso', async (c) => {
  const lat = +(c.req.query('lat') ?? NaN), lon = +(c.req.query('lon') ?? NaN);
  if (!isFinite(lat) || !isFinite(lon)) return c.json({ error: 'coordenadas no válidas' }, 400);
  if (!dentroDeCuota(c.req.header('cf-connecting-ip') ?? 'x')) return c.json({ nombre: null }, 429);
  try {
    const r = await cacheado<{ nombre: string | null; direccion: string | null }>(`inv2:${lat.toFixed(4)},${lon.toFixed(4)}`, 86400 * 7, async () => {
      const j = (await (await traer(`https://photon.komoot.io/reverse?lat=${lat}&lon=${lon}&limit=1`, { headers: { 'User-Agent': UA_APP }, timeout: 5000 })).json()) as { features: { properties: Record<string, string> }[] };
      const p = j.features[0]?.properties;
      if (!p) return { nombre: null, direccion: null };
      // Dirección (calle y número): es lo que interesa para guardar casa o trabajo.
      const direccion = [p.street, p.housenumber].filter(Boolean).join(' ') || null;
      return { nombre: p.name || direccion || p.district || p.city || null, direccion };
    });
    return c.json(r, 200, { 'Cache-Control': 'public, max-age=86400' });
  } catch {
    return c.json({ nombre: null });
  }
});

/** Trazado a pie (Valhalla de FOSSGIS). Devuelve [[lat,lon],…] o null si no hay servicio. */
app.get('/api/pie', async (c) => {
  const de = (c.req.query('de') ?? '').split(',').map(Number), a = (c.req.query('a') ?? '').split(',').map(Number);
  if (de.length !== 2 || a.length !== 2 || [...de, ...a].some((x) => !isFinite(x))) return c.json({ error: 'coordenadas no válidas' }, 400);
  const clave = `pie:${de.map((x) => x.toFixed(5))}:${a.map((x) => x.toFixed(5))}`;
  try {
    const r = await cacheado(clave, 86400 * 7, async () => {
      const body = JSON.stringify({ locations: [{ lat: de[0], lon: de[1] }, { lat: a[0], lon: a[1] }], costing: 'pedestrian', directions_type: 'none' });
      const j = (await (await traer('https://valhalla1.openstreetmap.de/route', { method: 'POST', body, headers: { 'Content-Type': 'application/json', 'User-Agent': UA_APP }, timeout: 6000 })).json()) as { trip: { legs: { shape: string }[]; summary: { length: number; time: number } } };
      return { puntos: decodificar6(j.trip.legs[0].shape), metros: Math.round(j.trip.summary.length * 1000), seg: Math.round(j.trip.summary.time) };
    });
    return c.json(r, 200, { 'Cache-Control': 'public, max-age=86400' });
  } catch {
    return c.json({ puntos: null });
  }
});

function decodificar6(s: string): [number, number][] {
  const out: [number, number][] = [];
  let i = 0, lat = 0, lon = 0;
  const dec = () => { let r = 0, sh = 0, b: number; do { b = s.charCodeAt(i++) - 63; r |= (b & 0x1f) << sh; sh += 5; } while (b >= 0x20); return r & 1 ? ~(r >> 1) : r >> 1; };
  while (i < s.length) { lat += dec(); lon += dec(); out.push([lat / 1e6, lon / 1e6]); }
  return out;
}

app.get('/api/salud', (c) => c.json({ ok: true, hora: new Date().toISOString() }));

app.notFound((c) => (c.req.path.startsWith('/api/') ? c.json({ error: 'no existe' }, 404) : c.env.ASSETS.fetch(c.req.raw)));

export default app;
