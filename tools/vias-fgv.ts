// Trazados reales de Metrovalencia desde OpenStreetMap (relaciones de ruta), porque el GTFS de FGV
// solo trae un punto por estación. Se guardan en tools/vias-fgv.json para no depender de Overpass cada día.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { codificarPolyline, decodificarPolyline, distM } from '../shared/datos.ts';
import { simplificar } from './gtfs.ts';

const ARCHIVO = new URL('./vias-fgv.json', import.meta.url);
const UA = 'Mou-te/1.0 (+https://moute.canoojson.dev)';

export interface ViaFgv { ref: string; nombre: string; poly: string }

type Pt = [number, number];

function encadenar(ways: Pt[][]): Pt[] {
  const iguales = (a: Pt, b: Pt) => Math.abs(a[0] - b[0]) < 1e-6 && Math.abs(a[1] - b[1]) < 1e-6;
  if (!ways.length) return [];
  let linea: Pt[] = [...ways[0]];
  for (let i = 1; i < ways.length; i++) {
    const w = ways[i];
    const fin = linea[linea.length - 1], ini = linea[0];
    if (iguales(fin, w[0])) linea.push(...w.slice(1));
    else if (iguales(fin, w[w.length - 1])) linea.push(...[...w].reverse().slice(1));
    else if (i === 1 && iguales(ini, w[0])) linea = [...linea.reverse(), ...w.slice(1)];
    else if (i === 1 && iguales(ini, w[w.length - 1])) linea = [...linea.reverse(), ...[...w].reverse().slice(1)];
    else {
      // Hueco en la relación: une por el extremo más cercano.
      const d0 = distM(fin[0], fin[1], w[0][0], w[0][1]), d1 = distM(fin[0], fin[1], w[w.length - 1][0], w[w.length - 1][1]);
      linea.push(...(d0 <= d1 ? w : [...w].reverse()));
    }
  }
  return linea;
}

export async function viasFgv(): Promise<ViaFgv[]> {
  try {
    const q = '[out:json][timeout:90];relation["type"="route"]["network"="Metrovalencia"](39.15,-0.85,39.8,-0.15);out geom;';
    const servidores = ['https://overpass-api.de/api/interpreter', 'https://overpass.private.coffee/api/interpreter', 'https://maps.mail.ru/osm/tools/overpass/api/interpreter', 'https://overpass.kumi.systems/api/interpreter'];
    let r: Response | null = null, ultimo = '';
    for (const url of servidores) {
      try {
        r = await fetch(url, { method: 'POST', body: new URLSearchParams({ data: q }), headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(120000) });
        if (r.ok) break;
        ultimo = `${new URL(url).host} HTTP ${r.status}`; r = null;
      } catch (e) { ultimo = `${new URL(url).host}: ${String(e)}`; r = null; }
    }
    if (!r) throw new Error(`Overpass no responde (${ultimo})`);
    const j = (await r.json()) as { elements: { tags: Record<string, string>; members: { type: string; role: string; geometry?: { lat: number; lon: number }[] }[] }[] };
    const vias: ViaFgv[] = [];
    for (const rel of j.elements) {
      const ways = rel.members
        .filter((m) => m.type === 'way' && m.geometry && !/platform|stop/.test(m.role))
        .map((m) => m.geometry!.map((g) => [g.lat, g.lon] as Pt));
      const linea = encadenar(ways);
      if (linea.length < 2 || !rel.tags.ref) continue;
      vias.push({ ref: rel.tags.ref, nombre: rel.tags.name ?? '', poly: codificarPolyline(simplificar(linea, 2)) });
    }
    if (vias.length >= 10) {
      writeFileSync(ARCHIVO, JSON.stringify(vias));
      return vias;
    }
    throw new Error('Overpass devolvió muy pocas rutas');
  } catch (e) {
    if (existsSync(ARCHIVO)) {
      console.warn(`⚠ vías de FGV: ${String(e)}; uso la copia guardada`);
      return JSON.parse(readFileSync(ARCHIVO, 'utf8')) as ViaFgv[];
    }
    console.warn(`⚠ vías de FGV no disponibles (${String(e)}): se usarán los trazados del GTFS`);
    return [];
  }
}

/** Proyección de (lat, lon) sobre la polilínea a partir de la posición `desde` (índice de segmento + fracción). */
function proyectar(p: Pt[], lat: number, lon: number, desde = 0): { pos: number; d: number; punto: Pt } {
  const kx = Math.cos((lat * Math.PI) / 180);
  let mejor = { pos: desde, d: Infinity, punto: p[Math.floor(desde)] };
  for (let i = Math.floor(desde); i < p.length - 1; i++) {
    const ax = p[i][1] * kx, ay = p[i][0], bx = p[i + 1][1] * kx, by = p[i + 1][0];
    const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy || 1e-12;
    let t = ((lon * kx - ax) * dx + (lat - ay) * dy) / l2;
    t = Math.max(i === Math.floor(desde) ? desde - i : 0, Math.min(1, t));
    const x = ax + t * dx, y = ay + t * dy;
    const d = Math.hypot(lon * kx - x, lat - y) * 111000;
    if (d < mejor.d) mejor = { pos: i + t, d, punto: [y, x / kx] };
  }
  return mejor;
}

/** Trozo de polilínea entre dos posiciones fraccionarias. */
function trozo(p: Pt[], a: { pos: number; punto: Pt }, b: { pos: number; punto: Pt }): Pt[] {
  const out: Pt[] = [a.punto];
  for (let i = Math.floor(a.pos) + 1; i <= Math.floor(b.pos) && i < p.length; i++) out.push(p[i]);
  out.push(b.punto);
  return out;
}

/**
 * Trazado para una secuencia de estaciones de la línea `ref`: el tramo de la relación OSM que mejor encaja.
 * Devuelve null si ninguna encaja (estaciones a más de 250 m de la vía).
 */
export function trazadoPara(vias: ViaFgv[], ref: string, estaciones: { lat: number; lon: number }[]): Pt[] | null {
  let mejor: { pts: Pt[]; coste: number } | null = null;
  for (const v of vias) {
    if (v.ref !== ref) continue;
    const p = decodificarPolyline(v.poly);
    for (const sentido of [p, [...p].reverse()]) {
      let pos = 0, coste = 0, ok = true;
      const proy: ReturnType<typeof proyectar>[] = [];
      for (const e of estaciones) {
        const c = proyectar(sentido, e.lat, e.lon, pos);
        if (c.d > 250) { ok = false; break; }
        proy.push(c); pos = c.pos; coste += c.d;
      }
      if (!ok) continue;
      if (!mejor || coste < mejor.coste) mejor = { pts: trozo(sentido, proy[0], proy[proy.length - 1]), coste };
    }
  }
  return mejor && mejor.pts.length >= 2 ? mejor.pts : null;
}

/** Respaldo: trazado estación a estación usando cualquier vía de Metrovalencia que una cada par (o una recta). */
export function trazadoPorTramos(vias: ViaFgv[], estaciones: { lat: number; lon: number }[]): Pt[] {
  const polis = vias.map((v) => decodificarPolyline(v.poly));
  const out: Pt[] = [[estaciones[0].lat, estaciones[0].lon]];
  for (let k = 0; k < estaciones.length - 1; k++) {
    const a = estaciones[k], b = estaciones[k + 1];
    let mejor: { pts: Pt[]; coste: number } | null = null;
    for (const p of polis) {
      for (const s of [p, [...p].reverse()]) {
        const pa = proyectar(s, a.lat, a.lon, 0);
        if (pa.d > 120) continue;
        const pb = proyectar(s, b.lat, b.lon, pa.pos);
        if (pb.d > 120) continue;
        const pts = trozo(s, pa, pb);
        // Que no dé un rodeo absurdo (más de 2,5 veces la recta).
        let largo = 0; for (let i = 1; i < pts.length; i++) largo += distM(pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1]);
        if (largo > 2.5 * distM(a.lat, a.lon, b.lat, b.lon) + 300) continue;
        const coste = pa.d + pb.d;
        if (!mejor || coste < mejor.coste) mejor = { pts, coste };
      }
    }
    out.push(...(mejor ? mejor.pts.slice(1) : [[b.lat, b.lon] as Pt]));
  }
  return out;
}
