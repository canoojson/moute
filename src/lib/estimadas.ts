// Posiciones estimadas a partir del horario: dónde «debería» estar cada vehículo ahora mismo.
import { ahoraMadrid, diaNum, servicioActivo } from '../../shared/datos.ts';
import type { Datos } from './datos';
import { puntoEnTramo } from './geometria';

export interface VehiculoEstimado {
  viaje: number;
  linea: number;
  lat: number;
  lon: number;
  destino: string;
  rumbo: number; // grados
  /** Aún no ha salido: espera en la cabecera. */
  enCabecera?: boolean;
  /** Según el horario ya ha llegado al final: se deja ahí un rato (si va con retraso, aún no ha llegado). */
  enFinal?: boolean;
}

/** Cuánto antes de salir se pinta un vehículo en su cabecera (ya está allí esperando). */
export const CABECERA_S = 300;
/** Si un panel ya lo anuncia, se pinta en la cabecera aunque falte más para salir. */
const CABECERA_ANUNCIADO_S = 2 * 3600;
/**
 * Tras su hora de llegada al final, el vehículo sigue en el mapa en la última parada. Si va con retraso (y no
 * hay panel que lo diga), así no desaparece; si va en hora, es donde espera antes de su siguiente viaje.
 */
export const FINAL_S = 600;

/**
 * Día del viaje (0: hoy, -86400: el de ayer que sigue pasada la medianoche) para un vehículo que sabemos que
 * circula (lo anuncia un panel o se está siguiendo): el que lo deja más cerca de estar en ruta ahora, prefiriendo
 * los días en que el horario dice que hay servicio (en festivos el horario a veces se equivoca).
 */
function desfaseMasProbable(d: Datos, v: number, seg: number, diaN: number, retraso: number, h0: number, h1: number): number {
  let mejor = 0, coste = Infinity;
  for (const desf of [0, -86400]) {
    const t = seg - desf - retraso;
    const lejos = t < h0 ? h0 - t : t > h1 ? t - h1 : 0;
    const c = lejos + (servicioActivo(d.tt, d.tt.viajeServicio[v], diaN + desf / 86400) ? 0 : 1800);
    if (c < coste) { coste = c; mejor = desf; }
  }
  return mejor;
}

/**
 * Vehículos en circulación según el horario para las líneas indicadas.
 * `retrasos` (viaje -> segundos) desplaza la posición si se conoce el retraso; los viajes con retraso conocido
 * son los que anuncia algún panel, y se pintan en su cabecera aunque aún no hayan salido.
 * También se pintan en la cabecera los que salen en menos de CABECERA_S.
 */
export function vehiculosEstimados(d: Datos, lineas: Set<number>, retrasos?: Map<number, number>, ms = Date.now()): VehiculoEstimado[] {
  const { tt, red } = d;
  const { dia, seg } = ahoraMadrid(ms);
  const diaN = diaNum(dia);
  const out: VehiculoEstimado[] = [];
  for (let p = 0; p < tt.patLinea.length; p++) {
    const linea = tt.patLinea[p];
    if (!lineas.has(linea)) continue;
    const ini = tt.patParadasIni[p], n = tt.patParadasIni[p + 1] - ini;
    const base = tt.patHorasIni[p];
    for (let v = tt.patViajesIni[p]; v < tt.patViajesIni[p + 1]; v++) {
      const fila = base + (v - tt.patViajesIni[p]) * n;
      const anunciado = retrasos?.has(v) ?? false;
      // Anunciado por un panel: un solo día, el más probable (aunque el horario diga que hoy no circula).
      const dias = anunciado ? [desfaseMasProbable(d, v, seg, diaN, retrasos!.get(v)!, tt.horas[fila], tt.horas[fila + n - 1])] : [-86400, 0];
      for (const desf of dias) {
        const ret = retrasos?.get(v) ?? 0;
        const t = seg - desf - ret;
        const pasado = t - tt.horas[fila + n - 1]; // segundos desde su llegada al final
        if (pasado > (anunciado ? 0 : FINAL_S)) continue;
        const falta = tt.horas[fila] - t; // segundos para salir
        if (falta > (anunciado ? CABECERA_ANUNCIADO_S : CABECERA_S)) continue;
        // Un viaje que anuncia un panel circula aunque el horario diga que ese día no (festivos).
        if (!anunciado && !servicioActivo(tt, tt.viajeServicio[v], diaN + desf / 86400)) continue;
        if (falta > 0) {
          const s0 = red.paradas[tt.patParadas[ini]];
          out.push({ viaje: v, linea, lat: s0.lat, lon: s0.lon, destino: red.destinos[tt.viajeDestino[v]], rumbo: 0, enCabecera: true });
          continue;
        }
        if (pasado > 0) {
          const sf = red.paradas[tt.patParadas[ini + n - 1]];
          out.push({ viaje: v, linea, lat: sf.lat, lon: sf.lon, destino: red.destinos[tt.viajeDestino[v]], rumbo: 0, enFinal: true });
          continue;
        }
        // Tramo en el que está.
        let k = 0;
        while (k < n - 2 && tt.horas[fila + k + 1] <= t) k++;
        const t0 = tt.horas[fila + k], t1 = tt.horas[fila + k + 1];
        const f = t1 > t0 ? (t - t0) / (t1 - t0) : 0;
        // Sobre el trazado real del tramo (no en línea recta entre las dos paradas).
        const pt = puntoEnTramo(d, p, k, f);
        out.push({ viaje: v, linea, lat: pt.lat, lon: pt.lon, destino: red.destinos[tt.viajeDestino[v]], rumbo: pt.rumbo });
      }
    }
  }
  // Un bus que acaba de llegar al final y otro de la misma línea esperando para salir en el mismo sitio suelen
  // ser el mismo vehículo: se deja solo el que espera para salir.
  const esperando = out.filter((x) => x.enCabecera);
  return out.filter((x) => !x.enFinal || !esperando.some((c) => c.linea === x.linea && Math.abs(c.lat - x.lat) < 0.002 && Math.abs(c.lon - x.lon) < 0.0025));
}

export interface PosicionViaje {
  lat: number;
  lon: number;
  /** Índice (en el patrón) de la última parada por la que ha pasado; -1 si aún no ha salido. */
  k: number;
  estado: 'sin-salir' | 'en-ruta' | 'terminado';
  /** Hora de salida de la cabecera (segundos del día, con el retraso), si aún no ha salido. */
  sale?: number;
}

/**
 * Dónde está ahora un viaje concreto según su horario, desplazado `retraso` segundos.
 * Si todavía no ha salido, está en la cabecera; si ya ha terminado, en la última parada.
 */
export function posicionViaje(d: Datos, v: number, retraso = 0, ms = Date.now()): PosicionViaje {
  const { tt, red } = d;
  const { dia, seg } = ahoraMadrid(ms);
  const diaN = diaNum(dia);
  const p = tt.viajePatron[v];
  const ini = tt.patParadasIni[p], n = tt.patParadasIni[p + 1] - ini;
  const fila = tt.patHorasIni[p] + (v - tt.patViajesIni[p]) * n;
  const h0 = tt.horas[fila], h1 = tt.horas[fila + n - 1];
  // El viaje de hoy o el de ayer que sigue pasada la medianoche.
  const t = seg - desfaseMasProbable(d, v, seg, diaN, retraso, h0, h1) - retraso;
  const parada = (k: number) => red.paradas[tt.patParadas[ini + k]];
  if (t < h0) return { lat: parada(0).lat, lon: parada(0).lon, k: -1, estado: 'sin-salir', sale: h0 + retraso };
  if (t > h1) return { lat: parada(n - 1).lat, lon: parada(n - 1).lon, k: n - 1, estado: 'terminado' };
  let k = 0;
  while (k < n - 2 && tt.horas[fila + k + 1] <= t) k++;
  const t0 = tt.horas[fila + k], t1 = tt.horas[fila + k + 1];
  const pt = puntoEnTramo(d, p, k, t1 > t0 ? (t - t0) / (t1 - t0) : 0);
  return { lat: pt.lat, lon: pt.lon, k, estado: 'en-ruta' };
}
