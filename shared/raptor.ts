// RAPTOR (Round-bAsed Public Transit Optimized Router, Delling et al. 2012) sobre el horario compacto.
// Cada ronda k añade un vehículo más: tras la ronda k sabemos la mejor llegada a cada parada con ≤ k viajes.
// Extensiones: retrasos y cancelaciones por viaje, y paradas cerradas por línea (tramos cortados).
import { diaNum, servicioActivo, type Tt } from './datos.ts';

const INF = 0x3fffffff;
/** Tiempo mínimo para cambiar de vehículo en la misma parada. */
export const CAMBIO_MIN = 60;
/** Margen de búsqueda hacia atrás: cubre retrasos y viajes que se adelantan entre sí. */
const MARGEN = 1800;

export interface Overlay {
  /** Retraso (segundos, puede ser negativo) por índice de viaje. */
  retraso?: Map<number, number>;
  /** Viajes que no van a pasar. */
  cancelados?: Set<number>;
  /** Paradas por las que una línea no puede pasar (tramo cortado): línea -> paradas. */
  cerradas?: Map<number, Set<number>>;
  /** Tramos cortados entre dos paradas consecutivas: línea -> claves "a>b" (en ambos sentidos). */
  tramos?: Map<number, Set<string>>;
  /** Líneas enteras suspendidas. */
  lineasSuspendidas?: Set<number>;
}

export interface Acceso { parada: number; seg: number; metros: number }

export interface ConsultaRaptor {
  /** Día de servicio (AAAAMMDD, hora de Madrid) y hora de salida en segundos desde su medianoche. */
  dia: string;
  salida: number;
  origen: Acceso[];
  destino: Acceso[];
  maxViajes?: number;
  overlay?: Overlay;
  /** Si origen y destino están a distancia andable, segundos andando directos (o undefined). */
  pieDirecto?: { seg: number; metros: number };
}

export type Tramo =
  | { tipo: 'pie'; desde: number | null; hasta: number | null; sale: number; llega: number; metros: number }
  | {
      tipo: 'vehiculo'; viaje: number; patron: number; linea: number;
      posSube: number; posBaja: number; desde: number; hasta: number;
      sale: number; llega: number; desfase: number; retraso: number;
    };

export interface Itinerario {
  sale: number;
  llega: number;
  viajes: number;
  pie: number; // metros andando
  tramos: Tramo[];
}

// Etiquetas por ronda para reconstruir el itinerario.
const ET_NADA = 0, ET_ACCESO = 1, ET_VEHICULO = 2, ET_PIE = 3;

export function horaViaje(tt: Tt, v: number, pos: number): number {
  const p = tt.viajePatron[v];
  const n = tt.patParadasIni[p + 1] - tt.patParadasIni[p];
  return tt.horas[tt.patHorasIni[p] + (v - tt.patViajesIni[p]) * n + pos];
}

/**
 * Primer viaje del patrón p que sale de la posición pos a partir de `desde` (segundos relativos al día de consulta).
 * Mira el servicio de ayer (viajes después de medianoche), de hoy y de mañana.
 */
export function primerViaje(
  tt: Tt, p: number, pos: number, desde: number, diaN: number, ov: Overlay | undefined,
): { viaje: number; desfase: number; sale: number } | null {
  const v0 = tt.patViajesIni[p], v1 = tt.patViajesIni[p + 1];
  const n = tt.patParadasIni[p + 1] - tt.patParadasIni[p];
  const base = tt.patHorasIni[p];
  let mejor: { viaje: number; desfase: number; sale: number } | null = null;
  for (const desfase of [-86400, 0, 86400]) {
    if (desfase === 86400 && desde < 72000) continue; // solo de madrugada compensa mirar mañana
    if (desfase === -86400 && desde > 6 * 3600 + 86400) continue;
    const objetivo = desde - desfase; // hora en el reloj del día de servicio
    // Búsqueda binaria del primer viaje con hora >= objetivo - MARGEN.
    let lo = v0, hi = v1;
    const meta = objetivo - MARGEN;
    while (lo < hi) {
      const m = (lo + hi) >>> 1;
      if (tt.horas[base + (m - v0) * n + pos] < meta) lo = m + 1; else hi = m;
    }
    const dia = diaN + desfase / 86400;
    for (let v = lo; v < v1; v++) {
      const sched = tt.horas[base + (v - v0) * n + pos];
      if (mejor && sched + desfase > mejor.sale + MARGEN) break;
      if (sched > objetivo + 6 * 3600) break;
      if (ov?.cancelados?.has(v)) continue;
      const ef = sched + desfase + (ov?.retraso?.get(v) ?? 0);
      if (ef < desde) continue;
      if (!servicioActivo(tt, tt.viajeServicio[v], dia)) continue;
      if (!mejor || ef < mejor.sale) mejor = { viaje: v, desfase, sale: ef };
    }
  }
  return mejor;
}

export function raptor(tt: Tt, q: ConsultaRaptor): Itinerario[] {
  const N = tt.transIni.length - 1;
  const K = q.maxViajes ?? 5;
  const diaN = diaNum(q.dia);
  const ov = q.overlay;
  const mejor = new Int32Array(N).fill(INF);
  const llegada: Int32Array[] = [];
  const etTipo: Int8Array[] = [], etDesde: Int32Array[] = [], etViaje: Int32Array[] = [];
  const etPosSube: Int16Array[] = [], etPosBaja: Int16Array[] = [], etDesfase: Int32Array[] = [], etSeg: Int32Array[] = [];
  const nuevaRonda = () => {
    llegada.push(new Int32Array(N).fill(INF));
    etTipo.push(new Int8Array(N)); etDesde.push(new Int32Array(N).fill(-1)); etViaje.push(new Int32Array(N).fill(-1));
    etPosSube.push(new Int16Array(N)); etPosBaja.push(new Int16Array(N)); etDesfase.push(new Int32Array(N)); etSeg.push(new Int32Array(N));
  };
  const egreso = new Map<number, Acceso>();
  for (const e of q.destino) { const x = egreso.get(e.parada); if (!x || e.seg < x.seg) egreso.set(e.parada, e); }
  let mejorDestino = q.pieDirecto ? q.salida + q.pieDirecto.seg : INF;

  // Ronda 0: andar desde el origen.
  nuevaRonda();
  let marcadas = new Set<number>();
  for (const a of q.origen) {
    const t = q.salida + a.seg;
    if (t < llegada[0][a.parada]) {
      // Sin tocar `mejor`: llegar andando a una parada no debe impedir que un vehículo la alcance
      // más tarde (si es la del destino, el paseo ya se ofrece aparte como opción a pie).
      llegada[0][a.parada] = t;
      etTipo[0][a.parada] = ET_ACCESO; etSeg[0][a.parada] = a.metros;
      marcadas.add(a.parada);
    }
  }

  const resultados: { k: number; parada: number; llega: number }[] = [];
  for (let k = 1; k <= K && marcadas.size; k++) {
    nuevaRonda();
    const L = llegada[k], Lp = llegada[k - 1];
    // Patrones a recorrer, desde la primera posición marcada.
    const cola = new Map<number, number>();
    for (const s of marcadas) {
      for (let i = tt.parPatIni[s]; i < tt.parPatIni[s + 1]; i++) {
        const p = tt.parPat[i], pos = tt.parPatPos[i];
        const ya = cola.get(p);
        if (ya === undefined || pos < ya) cola.set(p, pos);
      }
    }
    const nuevas = new Set<number>();
    for (const [p, posIni] of cola) {
      const linea = tt.patLinea[p];
      if (ov?.lineasSuspendidas?.has(linea)) continue;
      const cerr = ov?.cerradas?.get(linea);
      const tram = ov?.tramos?.get(linea);
      const ini = tt.patParadasIni[p], fin = tt.patParadasIni[p + 1];
      let viaje = -1, desfase = 0, retraso = 0, posSube = -1, paradaSube = -1;
      for (let pos = posIni; pos < fin - ini; pos++) {
        const s = tt.patParadas[ini + pos];
        if (cerr?.has(s)) { viaje = -1; continue; } // no se puede pasar por una parada cerrada
        if (tram && viaje >= 0 && pos > 0 && tram.has(`${tt.patParadas[ini + pos - 1]}>${s}`)) viaje = -1; // tramo cortado
        // ¿Bajar aquí mejora?
        if (viaje >= 0) {
          const t = horaViaje(tt, viaje, pos) + desfase + retraso;
          if (t < mejor[s] && t < mejorDestino) {
            L[s] = t; mejor[s] = t;
            etTipo[k][s] = ET_VEHICULO; etDesde[k][s] = paradaSube; etViaje[k][s] = viaje;
            etPosSube[k][s] = posSube; etPosBaja[k][s] = pos; etDesfase[k][s] = desfase;
            nuevas.add(s);
          }
        }
        // ¿Subir aquí (o coger uno anterior)?
        if (Lp[s] < INF) {
          const espera = etTipo[k - 1][s] === ET_VEHICULO ? CAMBIO_MIN : 0;
          const desde = Lp[s] + espera;
          const actual = viaje >= 0 ? horaViaje(tt, viaje, pos) + desfase + retraso : INF;
          if (desde <= actual) {
            const pv = primerViaje(tt, p, pos, desde, diaN, ov);
            if (pv && pv.sale < actual) {
              viaje = pv.viaje; desfase = pv.desfase; retraso = ov?.retraso?.get(pv.viaje) ?? 0;
              posSube = pos; paradaSube = s;
            }
          }
        }
      }
    }
    // Transbordos a pie desde las paradas alcanzadas en vehículo.
    for (const s of [...nuevas]) {
      for (let i = tt.transIni[s]; i < tt.transIni[s + 1]; i++) {
        const t2 = tt.transA[i];
        const t = L[s] + tt.transSeg[i];
        if (t < mejor[t2] && t < mejorDestino) {
          L[t2] = t; mejor[t2] = t;
          etTipo[k][t2] = ET_PIE; etDesde[k][t2] = s; etSeg[k][t2] = tt.transSeg[i];
          nuevas.add(t2);
        }
      }
    }
    // ¿Mejora el destino con k viajes?
    let mejorK = INF, paradaK = -1;
    for (const [s, e] of egreso) {
      if (L[s] < INF && L[s] + e.seg < mejorK) { mejorK = L[s] + e.seg; paradaK = s; }
    }
    if (paradaK >= 0 && mejorK < mejorDestino) {
      mejorDestino = mejorK;
      resultados.push({ k, parada: paradaK, llega: mejorK });
    }
    marcadas = nuevas;
  }

  const out: Itinerario[] = [];
  if (q.pieDirecto) {
    out.push({
      sale: q.salida, llega: q.salida + q.pieDirecto.seg, viajes: 0, pie: q.pieDirecto.metros,
      tramos: [{ tipo: 'pie', desde: null, hasta: null, sale: q.salida, llega: q.salida + q.pieDirecto.seg, metros: q.pieDirecto.metros }],
    });
  }
  for (const r of resultados) {
    const tramos: Tramo[] = [];
    const e = egreso.get(r.parada)!;
    tramos.push({ tipo: 'pie', desde: r.parada, hasta: null, sale: r.llega - e.seg, llega: r.llega, metros: e.metros });
    let s = r.parada, k = r.k;
    let guard = 0;
    while (guard++ < 50) {
      const tipo = etTipo[k][s];
      if (tipo === ET_VEHICULO) {
        const v = etViaje[k][s], p = tt.viajePatron[v];
        const des = etDesfase[k][s], ret = ov?.retraso?.get(v) ?? 0;
        const sube = etDesde[k][s];
        tramos.push({
          tipo: 'vehiculo', viaje: v, patron: p, linea: tt.patLinea[p],
          posSube: etPosSube[k][s], posBaja: etPosBaja[k][s], desde: sube, hasta: s,
          sale: horaViaje(tt, v, etPosSube[k][s]) + des + ret, llega: llegada[k][s], desfase: des, retraso: ret,
        });
        s = sube; k = k - 1;
      } else if (tipo === ET_PIE) {
        const de = etDesde[k][s];
        tramos.push({ tipo: 'pie', desde: de, hasta: s, sale: llegada[k][de], llega: llegada[k][s], metros: Math.round(etSeg[k][s] * 0.96) });
        s = de;
      } else if (tipo === ET_ACCESO) {
        tramos.push({ tipo: 'pie', desde: null, hasta: s, sale: q.salida, llega: llegada[0][s], metros: etSeg[0][s] });
        break;
      } else break;
    }
    tramos.reverse();
    // Ajusta el primer tramo a pie para salir justo a tiempo (no antes de lo necesario).
    const primerVeh = tramos.find((t) => t.tipo === 'vehiculo');
    if (primerVeh && tramos[0].tipo === 'pie' && tramos[0].desde === null) {
      const dur = tramos[0].llega - tramos[0].sale;
      tramos[0].llega = primerVeh.sale;
      tramos[0].sale = primerVeh.sale - dur;
    }
    // Junta tramos a pie seguidos (transbordo andando + último paseo) y quita los vacíos.
    const limpios: Tramo[] = [];
    for (const t of tramos) {
      if (t.tipo === 'pie' && t.metros === 0 && t.llega - t.sale <= 0) continue;
      const prev = limpios[limpios.length - 1];
      if (t.tipo === 'pie' && prev?.tipo === 'pie') {
        prev.hasta = t.hasta; prev.llega = t.llega; prev.metros += t.metros;
      } else limpios.push(t);
    }
    out.push({
      sale: limpios[0]?.sale ?? q.salida,
      llega: r.llega,
      viajes: limpios.filter((t) => t.tipo === 'vehiculo').length,
      pie: limpios.reduce((a, t) => a + (t.tipo === 'pie' ? t.metros : 0), 0),
      tramos: limpios,
    });
  }
  return out;
}
