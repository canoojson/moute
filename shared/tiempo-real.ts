// Tiempo real: formato normalizado que devuelve el Worker y emparejado con el horario (en el cliente).
import { diaNum, distM, servicioActivo, type Operador, type Red, type Tt } from './datos.ts';
import type { Overlay } from './raptor.ts';

export interface LlegadaRT {
  linea: string; // nombre corto público ('19', '3', '170B')
  destino: string;
  min: number; // minutos hasta la llegada
  vehiculo?: string;
  lat?: number;
  lon?: number;
  ocupacion?: string;
}

export interface RespuestaLlegadas {
  op: Operador;
  parada: string; // código público
  obtenido: number; // ms
  llegadas: LlegadaRT[];
  error?: string;
}

export interface VehiculoRT {
  op: Operador;
  id: string;
  linea: string;
  lat: number;
  lon: number;
  destino?: string;
  /** Hora de medición (ms) si la fuente la da; null si no se sabe. */
  ts: number | null;
}

export type Gravedad = 'info' | 'afecta' | 'corte';

export interface Aviso {
  op: Operador;
  id: string;
  titulo: string;
  texto: string;
  lineas: string[]; // nombres cortos
  desde?: string;
  url?: string;
  gravedad: Gravedad;
}

export const normLinea = (x: string) => {
  const s = (x || '').trim().toUpperCase();
  return /^\d+$/.test(s) ? String(+s) : s;
};

export const normTexto = (s: string) =>
  s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();

const PALABRAS_VACIAS = new Set(['de', 'del', 'la', 'el', 'les', 'los', 'las', 'pl', 'av', 'avda', 'est', 'estacio', 'estacion', 'per', 'por', 'via', 'i', 'y']);
/** Parecido entre dos destinos escritos de forma distinta («P.Ajuntament» / «Plaça de l'Ajuntament»): 0..1. */
export function parecido(a: string, b: string): number {
  const ta = normTexto(a).split(' ').filter((w) => w.length > 2 && !PALABRAS_VACIAS.has(w));
  const tb = normTexto(b).split(' ').filter((w) => w.length > 2 && !PALABRAS_VACIAS.has(w));
  if (!ta.length || !tb.length) return 0;
  let n = 0;
  for (const x of ta) if (tb.some((y) => y.startsWith(x.slice(0, 5)) || x.startsWith(y.slice(0, 5)))) n++;
  return n / Math.min(ta.length, tb.length);
}

/** Gravedad de un aviso a partir de su texto. */
export function gravedadDe(texto: string, categoria = ''): Gravedad {
  const t = normTexto(`${categoria} ${texto}`);
  if (/(interrump|interromp|suspend|suspes|sin servicio|sense servei|cortad|tallad|no (hay|presta) servicio|huelga|vaga|servicios minimos|serveis minims)/.test(t)) return 'corte';
  if (/(desvio|desviament|modificacion de recorrido|recorridos alternativos|parada suprimida|parada anulada|obras|retras|incidenc|afectad|demora)/.test(t)) return 'afecta';
  return 'info';
}

export interface Emparejada {
  llegada: LlegadaRT;
  linea: number | null;
  viaje: number | null;
  /** Hora prevista según tiempo real (segundos, relativos al día de consulta). */
  hora: number;
  retraso: number | null;
  /** Si la línea no tiene esta parada en su horario (desvío), parada cercana de su recorrido usada para situarla. */
  paradaRef?: number;
}

/**
 * Empareja las llegadas en tiempo real de una parada con viajes del horario.
 * Devuelve también los viajes que, según el tiempo real, no van a pasar (el panel ya muestra otros posteriores de la misma línea y sentido).
 */
export function emparejar(
  red: Red, tt: Tt, parada: number, llegadas: LlegadaRT[], dia: string, ahora: number,
  opciones: { amplio?: boolean; sinDesvio?: boolean } = {},
): { emparejadas: Emparejada[]; cancelados: number[] } {
  const diaN = diaNum(dia);
  const lineasParada = red.paradas[parada].lineas;
  interface Cand { v: number; linea: number; hora: number; destino: string; usado: boolean }
  const cands: Cand[] = [];
  for (let i = tt.parPatIni[parada]; i < tt.parPatIni[parada + 1]; i++) {
    const p = tt.parPat[i], pos = tt.parPatPos[i];
    const n = tt.patParadasIni[p + 1] - tt.patParadasIni[p];
    if (pos === n - 1) continue; // en la última parada no se sube
    const ultima = red.paradas[tt.patParadas[tt.patParadasIni[p + 1] - 1]].nombre;
    for (let v = tt.patViajesIni[p]; v < tt.patViajesIni[p + 1]; v++) {
      const h = tt.horas[tt.patHorasIni[p] + (v - tt.patViajesIni[p]) * n + pos];
      for (const desf of [-86400, 0]) {
        const hr = h + desf;
        if (hr < ahora - (opciones.amplio ? 4 * 3600 : 1800) || hr > ahora + 4 * 3600) continue;
        if (!servicioActivo(tt, tt.viajeServicio[v], diaN + desf / 86400)) continue;
        cands.push({ v, linea: tt.patLinea[p], hora: hr, destino: `${red.destinos[tt.viajeDestino[v]]} ${ultima}`, usado: false });
      }
    }
  }
  cands.sort((a, b) => a.hora - b.hora);
  // Modo amplio: viajes de la línea aunque el horario diga que hoy no circula (festivos en los que sí circula).
  const cacheSin = new Map<string, Cand[]>();
  const sinServicio = (nl: string): Cand[] => {
    if (!opciones.amplio) return [];
    let out = cacheSin.get(nl);
    if (out) return out;
    out = [];
    const enCands = new Set(cands.map((c) => c.v));
    for (let i = tt.parPatIni[parada]; i < tt.parPatIni[parada + 1]; i++) {
      const p = tt.parPat[i], pos = tt.parPatPos[i];
      if (normLinea(red.lineas[tt.patLinea[p]].corto) !== nl) continue;
      const n = tt.patParadasIni[p + 1] - tt.patParadasIni[p];
      if (pos === n - 1) continue;
      const ultima = red.paradas[tt.patParadas[tt.patParadasIni[p + 1] - 1]].nombre;
      const vistos = new Set<number>();
      for (let v = tt.patViajesIni[p]; v < tt.patViajesIni[p + 1]; v++) {
        const h = tt.horas[tt.patHorasIni[p] + (v - tt.patViajesIni[p]) * n + pos];
        if (h < ahora - 4 * 3600 || h > ahora + 4 * 3600 || vistos.has(h) || enCands.has(v)) continue;
        vistos.add(h); // un viaje por hora de paso (los de distintos días repiten horario)
        out.push({ v, linea: tt.patLinea[p], hora: h, destino: `${red.destinos[tt.viajeDestino[v]]} ${ultima}`, usado: false });
      }
    }
    cacheSin.set(nl, out);
    return out;
  };
  const emparejadas: Emparejada[] = [];
  const ordenadas = [...llegadas].sort((a, b) => a.min - b.min);
  for (const ll of ordenadas) {
    // La línea del panel; si no está tal cual, por su número base («161A» del panel de MetroBus = «161»).
    let nl = normLinea(ll.linea);
    let linea = lineasParada.find((l) => normLinea(red.lineas[l].corto) === nl) ?? null;
    if (linea === null) {
      const base = nl.replace(/[A-Z]+$/, '');
      linea = base !== nl ? lineasParada.find((l) => normLinea(red.lineas[l].corto) === base) ?? null : null;
      if (linea !== null) nl = base;
    }
    const hora = ahora + ll.min * 60;
    let mejor: Cand | null = null, coste = Infinity;
    if (linea !== null) {
      for (const c of cands) {
        if (c.usado || normLinea(red.lineas[c.linea].corto) !== nl) continue;
        const d = hora - c.hora; // >0: va con retraso
        // Adelantarse es raro (≤ 5 min); retrasarse, habitual. Se penaliza el adelanto para no emparejar
        // un vehículo retrasado con el viaje programado siguiente.
        if (d < -300 || d > 2400) continue;
        const k = (d >= 0 ? d : -d * 4) + (ll.destino && parecido(ll.destino, c.destino) < 0.5 ? 900 : 0);
        if (k < coste) { coste = k; mejor = c; }
      }
    }
    // Modo amplio (mapa): si nada encaja, el viaje más cercano de la línea con hasta 3 h de retraso o 30 min
    // de adelanto. Lo que importa es el recorrido: así el vehículo anunciado se pinta donde debe estar.
    if (!mejor && linea !== null && opciones.amplio) {
      for (const c of [...cands, ...sinServicio(nl)]) {
        if (c.usado || normLinea(red.lineas[c.linea].corto) !== nl || c.hora > ahora + 4 * 3600) continue;
        const d = hora - c.hora;
        if (d < -1800 || d > 3 * 3600) continue;
        const k = Math.abs(d) + (ll.destino && parecido(ll.destino, c.destino) < 0.5 ? 3600 : 0);
        if (k < coste) { coste = k; mejor = c; }
      }
    }
    // Línea que el horario no tiene en esta parada (desvío): se sitúa por la parada más cercana de su recorrido.
    if (linea === null && opciones.amplio && !opciones.sinDesvio) {
      const aqui = red.paradas[parada];
      let otra = -1, dOtra = 800;
      red.paradas.forEach((s, j) => {
        if (j === parada || s.op !== aqui.op) return;
        if (!s.lineas.some((l) => [nl, nl.replace(/[A-Z]+$/, '')].includes(normLinea(red.lineas[l].corto)))) return;
        const dm = distM(aqui.lat, aqui.lon, s.lat, s.lon);
        if (dm < dOtra) { dOtra = dm; otra = j; }
      });
      if (otra >= 0) {
        const e = emparejar(red, tt, otra, [ll], dia, ahora, { amplio: true, sinDesvio: true }).emparejadas[0];
        if (e && e.viaje !== null) { emparejadas.push({ ...e, hora, paradaRef: otra }); continue; }
      }
    }
    if (mejor) mejor.usado = true;
    emparejadas.push({ llegada: ll, linea: mejor?.linea ?? linea, viaje: mejor?.v ?? null, hora, retraso: mejor ? hora - mejor.hora : null });
  }
  // No pasan: viajes de una línea con datos en directo, que deberían pasar antes que otro ya emparejado del mismo destino.
  const cancelados: number[] = [];
  for (const c of cands) {
    if (c.usado || c.hora < ahora + 120) continue;
    // Hace falta que se anuncie en directo un viaje PROGRAMADO más tarde (del mismo sentido) y que este no aparezca.
    const posteriores = emparejadas.filter((e) => e.viaje !== null && e.linea === c.linea && e.retraso !== null &&
      e.hora - e.retraso > c.hora + 120 && parecido(red.destinos[tt.viajeDestino[e.viaje]], c.destino) >= 0.5);
    const ultimoEnDirecto = Math.max(...emparejadas.filter((e) => e.linea === c.linea).map((e) => e.hora), -Infinity);
    if (posteriores.length && c.hora < ultimoEnDirecto - 240) cancelados.push(c.v);
  }
  return { emparejadas, cancelados };
}

/** Une retrasos y cancelaciones de varias paradas en un overlay para RAPTOR. */
export function overlayDesde(resultados: { emparejadas: Emparejada[]; cancelados: number[] }[], base: Overlay = {}): Overlay {
  const retraso = new Map(base.retraso ?? []);
  const cancelados = new Set(base.cancelados ?? []);
  for (const r of resultados) {
    for (const e of r.emparejadas) if (e.viaje !== null && e.retraso !== null && Math.abs(e.retraso) >= 60) retraso.set(e.viaje, e.retraso);
    for (const v of r.cancelados) if (!r.emparejadas.some((e) => e.viaje === v)) cancelados.add(v);
  }
  return { ...base, retraso, cancelados };
}

/**
 * Traduce los avisos a restricciones para el planificador:
 * - «corte» con dos estaciones citadas de la misma línea → tramo cortado entre ellas.
 * - «corte» sin estaciones identificables y que parece de toda la línea → línea suspendida.
 * Devuelve también qué líneas tienen avisos (para marcar opciones como «afectado por incidencia»).
 */
/**
 * ¿Está ya en vigor el aviso el día `hoy` (AAAAMMDD)? Los que anuncian algo futuro («Desde 04/12/2026»)
 * se ven en la lista de avisos, pero no deben marcar como afectada una ruta de hoy.
 */
export function avisoVigente(a: Aviso, hoy?: string): boolean {
  const m = a.desde ? /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(a.desde.trim()) : null;
  if (!m || !hoy) return true;
  return `${m[3]}${m[2].padStart(2, '0')}${m[1].padStart(2, '0')}` <= hoy;
}

export function restriccionesDeAvisos(red: Red, tt: Tt, avisos: Aviso[], hoy?: string): { overlay: Overlay; afectadas: Map<number, Aviso[]> } {
  const afectadas = new Map<number, Aviso[]>();
  const tramos = new Map<number, Set<string>>();
  const suspendidas = new Set<number>();
  for (const a of avisos) {
    if (!avisoVigente(a, hoy)) continue;
    const lineas = red.lineas.map((l, i) => [l, i] as const).filter(([l]) => l.op === a.op && a.lineas.some((x) => normLinea(x) === normLinea(l.corto)));
    for (const [, i] of lineas) afectadas.set(i, [...(afectadas.get(i) ?? []), a]);
    if (a.gravedad !== 'corte') continue;
    const texto = normTexto(`${a.titulo} ${a.texto}`);
    for (const [, li] of lineas) {
      // Estaciones de la línea citadas en el texto, en orden de aparición.
      let cortado = false;
      for (let p = 0; p < tt.patLinea.length; p++) {
        if (tt.patLinea[p] !== li) continue;
        const ini = tt.patParadasIni[p], fin = tt.patParadasIni[p + 1];
        const pos: number[] = [];
        for (let k = ini; k < fin; k++) {
          const nombre = normTexto(red.paradas[tt.patParadas[k]].nombre);
          if (nombre.length >= 4 && new RegExp(`\\b${nombre.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`).test(texto)) pos.push(k - ini);
        }
        if (pos.length >= 2) {
          const a0 = Math.min(...pos), b0 = Math.max(...pos);
          const set = tramos.get(li) ?? new Set<string>();
          for (let k = a0; k < b0; k++) {
            const x = tt.patParadas[ini + k], y = tt.patParadas[ini + k + 1];
            set.add(`${x}>${y}`); set.add(`${y}>${x}`);
          }
          tramos.set(li, set);
          cortado = true;
        }
      }
      if (!cortado && /(toda la linea|tota la linia|linea suspendida|servicio suspendido|servei suspes|sin servicio|sense servei)/.test(texto)) suspendidas.add(li);
    }
  }
  return { overlay: { tramos, lineasSuspendidas: suspendidas }, afectadas };
}
