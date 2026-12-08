// Qué vehículos se pintan en el mapa: los GPS en directo y, del horario, todos los que no son ya uno de esos GPS.
// Es una función pura (sin peticiones ni estado) para poder comprobarla con datos reales en los tests.
import { distM } from '../../shared/datos.ts';
import { normLinea, parecido, type VehiculoRT } from '../../shared/tiempo-real.ts';
import type { Datos } from './datos';
import { vehiculosEstimados, type VehiculoEstimado } from './estimadas';

/** Distancia máxima GPS ↔ posición según el horario para darlos por el mismo vehículo. */
export const RADIO_SENTIDO_M = 1200; // el GPS dice su sentido y coincide con el del viaje
export const RADIO_SIN_SENTIDO_M = 400; // no se puede saber el sentido por el texto

/**
 * ¿El GPS va en el sentido del viaje? El GPS de EMT trae «Origen - Destino» (y MetroBus, el destino).
 * 1: sí · -1: va al revés · 0: no se sabe (textos que no se parecen a nada).
 */
export function mismoSentido(gpsDestino: string | undefined, destinoViaje: string, ultimaParada: string): 1 | -1 | 0 {
  if (!gpsDestino) return 0;
  const partes = gpsDestino.split(/\s+-\s+|-/).map((x) => x.trim()).filter(Boolean);
  const dest = partes.at(-1) ?? '', orig = partes.length > 1 ? partes[0] : '';
  const sd = Math.max(parecido(dest, destinoViaje), parecido(dest, ultimaParada));
  const so = orig ? Math.max(parecido(orig, destinoViaje), parecido(orig, ultimaParada)) : 0;
  if (sd >= 0.5 && sd >= so) return 1;
  if (so >= 0.5 && so > sd) return -1;
  return 0;
}

export interface Gps { id: string; linea: number; lat: number; lon: number; destino?: string }

/**
 * Empareja cada GPS con, como mucho, un viaje estimado de su línea (y al revés), del más cercano al más lejano,
 * sin cruzar sentidos. Devuelve viaje → id del GPS.
 */
export function emparejarGps(d: Datos, gps: Gps[], est: VehiculoEstimado[]): Map<number, string> {
  const { tt, red } = d;
  const pares: { dm: number; g: Gps; v: number }[] = [];
  const porLinea = new Map<number, VehiculoEstimado[]>();
  for (const e of est) { const a = porLinea.get(e.linea); if (a) a.push(e); else porLinea.set(e.linea, [e]); }
  for (const g of gps) {
    for (const e of porLinea.get(g.linea) ?? []) {
      const dm = distM(g.lat, g.lon, e.lat, e.lon);
      if (dm > RADIO_SENTIDO_M) continue;
      const p = tt.viajePatron[e.viaje];
      const sentido = mismoSentido(g.destino, e.destino, red.paradas[tt.patParadas[tt.patParadasIni[p + 1] - 1]].nombre);
      if (sentido === -1 || (sentido === 0 && dm > RADIO_SIN_SENTIDO_M)) continue;
      pares.push({ dm, g, v: e.viaje });
    }
  }
  pares.sort((a, b) => a.dm - b.dm);
  const out = new Map<number, string>(), usados = new Set<string>();
  for (const x of pares) {
    if (out.has(x.v) || usados.has(x.g.id)) continue;
    out.set(x.v, x.g.id); usados.add(x.g.id);
  }
  return out;
}

export interface EntradaCapa {
  lineas: Set<number>;
  general: boolean;
  filtros: { emt: boolean; fgv: boolean; mb: boolean };
  emt: VehiculoRT[];
  mb: Map<number, VehiculoRT[]>;
  /** Retraso por viaje sacado de los paneles de llegadas. */
  retrasos: Map<number, number>;
  ms?: number;
}

export interface SalidaCapa {
  feats: GeoJSON.Feature[];
  directo: number;
  estimados: number;
  ajustados: number;
  /** Viaje → GPS con el que se ha identificado (esos viajes se ven como GPS, no como estimados). */
  gpsDeViaje: Map<number, string>;
  gps: Gps[];
}

export function propsVehiculo(d: Datos, li: number, estimado: boolean, ajustado = false) {
  const l = d.red.lineas[li];
  const tipo = l.op !== 'fgv' ? 'bus' : l.tipo === 0 ? 'tram' : 'metro';
  return { op: l.op, linea: li, tipo, corto: l.op === 'fgv' ? (l.tipo === 0 ? `T${l.corto}` : `L${l.corto}`) : l.corto, color: l.color, texto: l.texto, estimado: estimado ? 1 : 0, ajustado: ajustado ? 1 : 0 };
}

/** GPS en directo de las líneas visibles (EMT de la capa del Ayuntamiento y MetroBus de sus paneles). */
export function gpsVisibles(d: Datos, e: Pick<EntradaCapa, 'lineas' | 'general' | 'filtros' | 'emt' | 'mb'>): Gps[] {
  const out: Gps[] = [];
  if (e.filtros.emt) {
    const porCorto = new Map<string, number>();
    d.red.lineas.forEach((l, i) => { if (l.op === 'emt') porCorto.set(normLinea(l.corto), i); });
    for (const v of e.emt) {
      const li = porCorto.get(normLinea(v.linea));
      if (li === undefined || (!e.general && !e.lineas.has(li))) continue;
      out.push({ id: `emt:${v.id}`, linea: li, lat: v.lat, lon: v.lon, destino: v.destino });
    }
  }
  if (e.filtros.mb) for (const [li, vs] of e.mb) {
    if (!e.lineas.has(li)) continue;
    for (const v of vs) out.push({ id: `mb:${v.id}`, linea: li, lat: v.lat, lon: v.lon, destino: v.destino });
  }
  return out;
}

export function calcularCapa(d: Datos, e: EntradaCapa): SalidaCapa {
  const feats: GeoJSON.Feature[] = [];
  const gps = gpsVisibles(d, e);
  for (const g of gps) feats.push({ type: 'Feature', properties: { ...propsVehiculo(d, g.linea, false), gps: g.id }, geometry: { type: 'Point', coordinates: [g.lon, g.lat] } });
  // Del horario, todos los viajes en circulación de las líneas visibles…
  const estimar = new Set([...e.lineas].filter((li) => e.filtros[d.red.lineas[li].op]));
  const est = vehiculosEstimados(d, estimar, e.retrasos, e.ms);
  // …menos los que ya se ven con su GPS.
  const gpsDeViaje = emparejarGps(d, gps, est);
  let estimados = 0, ajustados = 0;
  for (const v of est) {
    if (gpsDeViaje.has(v.viaje)) continue;
    const ajustado = e.retrasos.has(v.viaje);
    feats.push({ type: 'Feature', properties: { ...propsVehiculo(d, v.linea, true, ajustado), viaje: v.viaje, destino: v.destino, retraso: e.retrasos.get(v.viaje) ?? 0, cabecera: v.enCabecera ? 1 : 0 }, geometry: { type: 'Point', coordinates: [v.lon, v.lat] } });
    estimados++;
    if (ajustado) ajustados++;
  }
  return { feats, directo: gps.length, estimados, ajustados, gpsDeViaje, gps };
}
