// Geometría de los recorridos: trazado de un patrón entre dos paradas y puntos a lo largo de él.
import { alinearParadas, type Encaje } from '../../shared/alinear.ts';
import { decodificarPolyline, distM } from '../../shared/datos.ts';
import type { Datos } from './datos';

type LL = [number, number]; // [lat, lon]
/** A partir de esta distancia entre la parada y el trazado, el dibujo se desvía hasta la parada. */
const LEJOS_M = 60;

const cacheTz = new Map<number, LL[]>();
function trazado(d: Datos, i: number): LL[] {
  let v = cacheTz.get(i);
  if (!v) { v = decodificarPolyline(d.red.trazados[i]); cacheTz.set(i, v); }
  return v;
}

/** Segundos programados entre cada parada y la anterior (el máximo de los primeros viajes del patrón). */
export function segundosEntreParadas(tt: Datos['tt'], p: number): number[] {
  const n = tt.patParadasIni[p + 1] - tt.patParadasIni[p], f = tt.patHorasIni[p];
  const viajes = Math.min(30, tt.patViajesIni[p + 1] - tt.patViajesIni[p]);
  const out = new Array<number>(n).fill(0);
  for (let v = 0; v < viajes; v++) for (let k = 1; k < n; k++) out[k] = Math.max(out[k], tt.horas[f + v * n + k] - tt.horas[f + v * n + k - 1]);
  return out;
}

/** Posición (fraccionaria) de cada parada del patrón sobre su trazado, en orden. */
const cachePos = new Map<number, { pts: LL[]; pos: Encaje[] } | null>();
function paradasSobreTrazado(d: Datos, p: number) {
  if (cachePos.has(p)) return cachePos.get(p)!;
  const { tt, red } = d;
  const tz = tt.patTrazado[p];
  let r: { pts: LL[]; pos: Encaje[] } | null = null;
  if (tz >= 0) {
    const pts = trazado(d, tz);
    const paradas = Array.from(tt.patParadas.subarray(tt.patParadasIni[p], tt.patParadasIni[p + 1]), (i) => red.paradas[i]);
    // Si alguna parada queda a más de 400 m del trazado, no encaja: se dibuja parada a parada.
    const pos = alinearParadas(pts, paradas, 400, segundosEntreParadas(tt, p));
    if (pos) r = { pts, pos };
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
    // Si el trazado empieza o acaba lejos de la cabecera (p. ej. una vía de OSM que no llega a la estación),
    // se une con ella. Solo en los extremos de la variante, para que el dibujo y los vehículos coincidan.
    const parada = (k: number): LL => { const s = red.paradas[tt.patParadas[tt.patParadasIni[p] + k]]; return [s.lat, s.lon]; };
    if (desdePos === 0 && a.d > LEJOS_M) out.unshift(parada(0));
    if (hastaPos === sp.pos.length - 1 && b.d > LEJOS_M) out.push(parada(hastaPos));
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
