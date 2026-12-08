// Ajuste de las posiciones estimadas con los paneles de llegadas en directo:
// si una estación anuncia un tren 3 minutos más tarde de lo programado, ese tren va 3 minutos tarde
// y su posición estimada se retrasa lo mismo.
import type { Emparejada } from '../../shared/tiempo-real.ts';
import type { Datos } from './datos';
import { sentidosLinea } from './datos';

/** Paradas repartidas a lo largo de una línea (sirven para los dos sentidos: el panel muestra ambos). */
function repartidas(d: Datos, linea: number, cuantas: number): number[] {
  const s = sentidosLinea(d, linea)[0];
  if (!s) return [];
  const n = s.paradas.length;
  const out: number[] = [];
  for (let k = 0; k < cuantas; k++) out.push(s.paradas[Math.min(n - 2, Math.max(1, Math.round(((k + 0.5) * (n - 1)) / cuantas)))]);
  return [...new Set(out)];
}

/**
 * Paradas a consultar para ajustar las líneas indicadas.
 * - Pocas líneas (ficha de línea, parada o ruta): ~5 paradas por línea, máximo 16.
 * - Vista general (todo el metro): las estaciones con más líneas hasta cubrirlas todas, máximo 14.
 */
export function paradasParaAjustar(d: Datos, lineas: number[], general: boolean): number[] {
  if (!general) {
    const out: number[] = [];
    for (const l of lineas.slice(0, 4)) out.push(...repartidas(d, l, lineas.length > 2 ? 3 : 5));
    return [...new Set(out)].slice(0, 16);
  }
  // Candidatas: 3 por línea; se priorizan las que dan servicio a más líneas del conjunto.
  const conjunto = new Set(lineas);
  const cand = new Set<number>();
  for (const l of lineas) for (const p of repartidas(d, l, 3)) cand.add(p);
  const peso = (p: number) => d.red.paradas[p].lineas.filter((x) => conjunto.has(x)).length;
  const orden = [...cand].sort((a, b) => peso(b) - peso(a));
  const elegidas: number[] = [];
  const cubiertas = new Map<number, number>(); // línea -> nº de paradas elegidas que la cubren
  for (const p of orden) {
    if (elegidas.length >= 14) break;
    const aporta = d.red.paradas[p].lineas.some((x) => conjunto.has(x) && (cubiertas.get(x) ?? 0) < 2);
    if (!aporta) continue;
    elegidas.push(p);
    for (const x of d.red.paradas[p].lineas) cubiertas.set(x, (cubiertas.get(x) ?? 0) + 1);
  }
  return elegidas;
}

/**
 * Paradas de control para ajustar TODA la red en la vista general: 3 por sentido principal de cada línea
 * (a un 30, 60 y 90 % del recorrido: cada panel ve los vehículos que se le acercan). Orden fijo.
 */
const cacheCobertura = new WeakMap<Datos, number[]>();
export function paradasCobertura(d: Datos): number[] {
  let out = cacheCobertura.get(d);
  if (out) return out;
  const set = new Set<number>();
  d.red.lineas.forEach((_, li) => {
    for (const s of sentidosLinea(d, li).slice(0, 2)) {
      const n = s.paradas.length;
      if (n < 3) continue;
      for (const f of [0.3, 0.6, 0.9]) set.add(s.paradas[Math.min(n - 2, Math.max(1, Math.round(f * (n - 1))))]);
    }
  });
  out = [...set].sort((a, b) => a - b);
  cacheCobertura.set(d, out);
  return out;
}

/**
 * Tanda de paradas de control que toca ahora. Va por turnos fijos en el tiempo (igual para todos los usuarios,
 * así el servidor las sirve de su caché): cada `turnoMs`, las siguientes `cuantas`. En ~10 min se recorre la red.
 */
export function turnoCobertura(d: Datos, ms: number, turnoMs: number, cuantas: number, ops?: Set<string>): number[] {
  const todas = paradasCobertura(d).filter((i) => !ops || ops.has(d.red.paradas[i].op));
  if (!todas.length) return [];
  const tandas = Math.ceil(todas.length / cuantas);
  const k = Math.floor(ms / turnoMs) % tandas;
  return todas.slice(k * cuantas, (k + 1) * cuantas);
}

/**
 * Une los emparejamientos de varias paradas en un retraso por viaje.
 * Si un viaje aparece en varios paneles, manda el de la estación a la que llega antes (la predicción más cercana).
 */
export function retrasosPorViaje(listas: Emparejada[][]): Map<number, number> {
  const mejor = new Map<number, { ret: number; min: number }>();
  for (const lista of listas) {
    for (const e of lista) {
      if (e.viaje === null || e.retraso === null) continue;
      const ya = mejor.get(e.viaje);
      if (!ya || e.llegada.min < ya.min) mejor.set(e.viaje, { ret: e.retraso, min: e.llegada.min });
    }
  }
  return new Map([...mejor].map(([v, x]) => [v, x.ret]));
}
