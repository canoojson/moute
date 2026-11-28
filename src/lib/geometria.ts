// Geometría de los recorridos: trazado de un patrón entre dos paradas y puntos a lo largo de él.
import { decodificarPolyline, distM } from '../../shared/datos.ts';
import type { Datos } from './datos';

type LL = [number, number]; // [lat, lon]

const cacheTz = new Map<number, LL[]>();
function trazado(d: Datos, i: number): LL[] {
  let v = cacheTz.get(i);
  if (!v) { v = decodificarPolyline(d.red.trazados[i]); cacheTz.set(i, v); }
  return v;
}

/** Proyección de un punto sobre la polilínea a partir de la posición `desde` (índice de segmento + fracción). */
function proyectar(p: LL[], lat: number, lon: number, desde: number): { pos: number; punto: LL; d: number } {
  const kx = Math.cos((lat * Math.PI) / 180);
  const i0 = Math.floor(desde);
  let mejor = { pos: desde, punto: p[i0], d: Infinity };
  for (let i = i0; i < p.length - 1; i++) {
    const ax = p[i][1] * kx, ay = p[i][0], bx = p[i + 1][1] * kx, by = p[i + 1][0];
    const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy || 1e-12;
    let t = ((lon * kx - ax) * dx + (lat - ay) * dy) / l2;
    t = Math.max(i === i0 ? desde - i0 : 0, Math.min(1, t));
    const x = ax + t * dx, y = ay + t * dy;
    const dist = Math.hypot(lon * kx - x, lat - y);
    if (dist < mejor.d) mejor = { pos: i + t, punto: [y, x / kx], d: dist };
  }
  return mejor;
}

/** Posición (fraccionaria) de cada parada del patrón sobre su trazado, en orden. */
const cachePos = new Map<number, { pts: LL[]; pos: { pos: number; punto: LL }[] } | null>();
function paradasSobreTrazado(d: Datos, p: number) {
  if (cachePos.has(p)) return cachePos.get(p)!;
  const { tt, red } = d;
  const tz = tt.patTrazado[p];
  let r: { pts: LL[]; pos: { pos: number; punto: LL }[] } | null = null;
  if (tz >= 0) {
    const pts = trazado(d, tz);
    const pos: { pos: number; punto: LL }[] = [];
    let desde = 0, ok = true;
    for (let k = tt.patParadasIni[p]; k < tt.patParadasIni[p + 1]; k++) {
      const s = red.paradas[tt.patParadas[k]];
      const pr = proyectar(pts, s.lat, s.lon, desde);
      if (pr.d * 111000 > 400) { ok = false; break; } // el trazado no pasa por esta parada
      pos.push(pr); desde = pr.pos;
    }
    if (ok) r = { pts, pos };
  }
  cachePos.set(p, r);
  return r;
}

/** Coordenadas [lat, lon] del patrón entre dos posiciones de parada, siguiendo el trazado si encaja. */
function tramoLL(d: Datos, p: number, desdePos: number, hastaPos: number): LL[] {
  const { tt, red } = d;
  const sp = paradasSobreTrazado(d, p);
  if (sp) {
    const a = sp.pos[desdePos], b = sp.pos[hastaPos];
    const out: LL[] = [a.punto];
    for (let i = Math.floor(a.pos) + 1; i <= Math.floor(b.pos) && i < sp.pts.length; i++) out.push(sp.pts[i]);
    out.push(b.punto);
    return out;
  }
  const out: LL[] = [];
  for (let k = desdePos; k <= hastaPos; k++) { const s = red.paradas[tt.patParadas[tt.patParadasIni[p] + k]]; out.push([s.lat, s.lon]); }
  return out;
}

/** Coordenadas [lon, lat] de un patrón (para MapLibre), entero o entre dos paradas. */
export function geometriaPatron(d: Datos, p: number, desdePos = 0, hastaPos?: number): [number, number][] {
  const n = d.tt.patParadasIni[p + 1] - d.tt.patParadasIni[p];
  return tramoLL(d, p, desdePos, hastaPos ?? n - 1).map(([la, lo]) => [lo, la]);
}

/** Tramo entre la parada k y la k+1 con longitudes acumuladas (cacheado). */
const cacheTramo = new Map<string, { pts: LL[]; acum: number[] }>();
function tramoMedido(d: Datos, p: number, k: number) {
  const clave = `${p}:${k}`;
  let t = cacheTramo.get(clave);
  if (!t) {
    const pts = tramoLL(d, p, k, k + 1);
    const acum = [0];
    for (let i = 1; i < pts.length; i++) acum.push(acum[i - 1] + distM(pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1]));
    t = { pts, acum };
    cacheTramo.set(clave, t);
  }
  return t;
}

/** Punto a una fracción f (0..1) del recorrido entre la parada k y la k+1, con su rumbo en grados. */
export function puntoEnTramo(d: Datos, p: number, k: number, f: number): { lat: number; lon: number; rumbo: number } {
  const { pts, acum } = tramoMedido(d, p, k);
  const total = acum[acum.length - 1];
  const obj = Math.max(0, Math.min(1, f)) * total;
  let i = 1;
  while (i < acum.length - 1 && acum[i] < obj) i++;
  const a = pts[i - 1], b = pts[i];
  const seg = acum[i] - acum[i - 1];
  const g = seg > 0 ? (obj - acum[i - 1]) / seg : 0;
  return {
    lat: a[0] + (b[0] - a[0]) * g, lon: a[1] + (b[1] - a[1]) * g,
    rumbo: (Math.atan2((b[1] - a[1]) * Math.cos((a[0] * Math.PI) / 180), b[0] - a[0]) * 180) / Math.PI,
  };
}
