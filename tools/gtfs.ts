// Lectura de GTFS (zip) a filas. Sin dependencias raras: fflate para descomprimir.
import { unzipSync, strFromU8 } from 'fflate';

export type Fila = Record<string, string>;

/** Parser CSV (RFC 4180): comillas, comas y saltos de línea dentro de comillas. */
export function parseCsv(texto: string): Fila[] {
  if (texto.charCodeAt(0) === 0xfeff) texto = texto.slice(1);
  const filas: string[][] = [];
  let campo = '', fila: string[] = [], i = 0, comillas = false;
  const n = texto.length;
  while (i < n) {
    const c = texto[i];
    if (comillas) {
      if (c === '"') {
        if (texto[i + 1] === '"') { campo += '"'; i += 2; continue; }
        comillas = false; i++; continue;
      }
      campo += c; i++; continue;
    }
    if (c === '"') { comillas = true; i++; continue; }
    if (c === ',') { fila.push(campo); campo = ''; i++; continue; }
    if (c === '\r') { i++; continue; }
    if (c === '\n') { fila.push(campo); filas.push(fila); fila = []; campo = ''; i++; continue; }
    campo += c; i++;
  }
  if (campo !== '' || fila.length) { fila.push(campo); filas.push(fila); }
  const cab = (filas.shift() ?? []).map((h) => h.trim());
  const out: Fila[] = [];
  for (const f of filas) {
    if (f.length === 1 && f[0] === '') continue;
    const o: Fila = {};
    for (let k = 0; k < cab.length; k++) o[cab[k]] = (f[k] ?? '').trim();
    out.push(o);
  }
  return out;
}

export interface Gtfs {
  agency: Fila[];
  routes: Fila[];
  stops: Fila[];
  trips: Fila[];
  stop_times: Fila[];
  calendar: Fila[];
  calendar_dates: Fila[];
  shapes: Fila[];
  feed_info: Fila[];
}

export function leerGtfs(zip: Uint8Array): Gtfs {
  const archivos = unzipSync(zip);
  const leer = (nombre: string): Fila[] => {
    const clave = Object.keys(archivos).find((k) => k.split('/').pop() === `${nombre}.txt`);
    return clave ? parseCsv(strFromU8(archivos[clave])) : [];
  };
  return {
    agency: leer('agency'),
    routes: leer('routes'),
    stops: leer('stops'),
    trips: leer('trips'),
    stop_times: leer('stop_times'),
    calendar: leer('calendar'),
    calendar_dates: leer('calendar_dates'),
    shapes: leer('shapes'),
    feed_info: leer('feed_info'),
  };
}

/** "25:03:10" -> segundos. */
export function hms(t: string): number {
  const [h, m, s] = t.split(':');
  return +h * 3600 + +m * 60 + +(s ?? 0);
}

/** Días (AAAAMMDD) en que funciona cada servicio, combinando calendar y calendar_dates. */
export function diasPorServicio(g: Gtfs): Map<string, Set<string>> {
  const out = new Map<string, Set<string>>();
  const dias = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];
  for (const c of g.calendar) {
    const set = out.get(c.service_id) ?? new Set<string>();
    out.set(c.service_id, set);
    const ini = Date.UTC(+c.start_date.slice(0, 4), +c.start_date.slice(4, 6) - 1, +c.start_date.slice(6, 8));
    const fin = Date.UTC(+c.end_date.slice(0, 4), +c.end_date.slice(4, 6) - 1, +c.end_date.slice(6, 8));
    for (let t = ini; t <= fin; t += 86400000) {
      const d = new Date(t);
      const dow = (d.getUTCDay() + 6) % 7;
      if (c[dias[dow]] === '1') {
        set.add(`${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, '0')}${String(d.getUTCDate()).padStart(2, '0')}`);
      }
    }
  }
  for (const cd of g.calendar_dates) {
    const set = out.get(cd.service_id) ?? new Set<string>();
    out.set(cd.service_id, set);
    if (cd.exception_type === '1') set.add(cd.date);
    else if (cd.exception_type === '2') set.delete(cd.date);
  }
  return out;
}

/** Douglas-Peucker en coordenadas planas aproximadas (metros). */
export function simplificar(p: [number, number][], tolM: number): [number, number][] {
  if (p.length < 3) return p;
  const kx = 111320 * Math.cos((p[0][0] * Math.PI) / 180), ky = 110540;
  const xy = p.map(([la, lo]) => [lo * kx, la * ky]);
  const keep = new Uint8Array(p.length);
  keep[0] = keep[p.length - 1] = 1;
  const pila: [number, number][] = [[0, p.length - 1]];
  while (pila.length) {
    const [a, b] = pila.pop()!;
    let maxD = 0, idx = -1;
    const [ax, ay] = xy[a], [bx, by] = xy[b];
    const dx = bx - ax, dy = by - ay, len2 = dx * dx + dy * dy || 1e-9;
    for (let i = a + 1; i < b; i++) {
      const [px, py] = xy[i];
      let t = ((px - ax) * dx + (py - ay) * dy) / len2;
      t = Math.max(0, Math.min(1, t));
      const d = Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
      if (d > maxD) { maxD = d; idx = i; }
    }
    if (maxD > tolM && idx > 0) { keep[idx] = 1; pila.push([a, idx], [idx, b]); }
  }
  return p.filter((_, i) => keep[i]);
}
