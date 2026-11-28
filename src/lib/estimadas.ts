// Posiciones estimadas a partir del horario: dónde «debería» estar cada vehículo ahora mismo.
import { ahoraMadrid, diaNum, servicioActivo } from '../../shared/datos.ts';
import type { Datos } from './datos';

export interface VehiculoEstimado {
  viaje: number;
  linea: number;
  lat: number;
  lon: number;
  destino: string;
  rumbo: number; // grados
}

/**
 * Vehículos en circulación según el horario para las líneas indicadas.
 * `retrasos` (viaje -> segundos) desplaza la posición si se conoce el retraso.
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
      for (const desf of [-86400, 0]) {
        const ret = retrasos?.get(v) ?? 0;
        const t = seg - desf - ret;
        if (t < tt.horas[fila] || t > tt.horas[fila + n - 1]) continue;
        if (!servicioActivo(tt, tt.viajeServicio[v], diaN + desf / 86400)) continue;
        // Tramo en el que está.
        let k = 0;
        while (k < n - 2 && tt.horas[fila + k + 1] <= t) k++;
        const t0 = tt.horas[fila + k], t1 = tt.horas[fila + k + 1];
        const f = t1 > t0 ? (t - t0) / (t1 - t0) : 0;
        const a = red.paradas[tt.patParadas[ini + k]], b = red.paradas[tt.patParadas[ini + k + 1]];
        out.push({
          viaje: v, linea,
          lat: a.lat + (b.lat - a.lat) * f, lon: a.lon + (b.lon - a.lon) * f,
          destino: red.destinos[tt.viajeDestino[v]],
          rumbo: (Math.atan2((b.lon - a.lon) * Math.cos((a.lat * Math.PI) / 180), b.lat - a.lat) * 180) / Math.PI,
        });
      }
    }
  }
  return out;
}
