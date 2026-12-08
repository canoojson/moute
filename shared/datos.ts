// Formato del paquete de datos que genera tools/build-data.ts y consume la app.
// network.json: lo que se pinta y se busca (líneas, paradas, trazados).
// tt.bin.gz: el horario en binario compacto para el planificador (RAPTOR) y las fichas.

export type Operador = 'emt' | 'fgv' | 'mb';

export const OPERADORES: Record<Operador, { nombre: string; corto: string; color: string }> = {
  emt: { nombre: 'EMT València', corto: 'EMT', color: '#e30613' },
  fgv: { nombre: 'Metrovalencia', corto: 'Metro', color: '#f39200' },
  mb: { nombre: 'MetroBus', corto: 'MetroBus', color: '#f2c200' },
};

export interface FeedInfo {
  op: Operador;
  /** Versión declarada por la fuente o fecha de descarga. */
  version: string;
  /** Primer y último día con servicio (AAAAMMDD). */
  start: string;
  end: string;
  fuente: string;
  hash: string;
}

export interface Linea {
  id: string; // 'emt:1017', 'fgv:1', 'mb:146'
  op: Operador;
  corto: string;
  largo: string;
  color: string; // '#rrggbb'
  texto: string;
  /** Tipo GTFS: 0 tranvía, 1 metro, 3 autobús. */
  tipo: number;
  /** Operador concreto (MetroBus tiene varios). */
  empresa?: string;
}

export interface Parada {
  id: string; // 'emt:1585'
  op: Operador;
  /** Código público (el que usan los paneles y el tiempo real). */
  cod: string;
  nombre: string;
  lat: number;
  lon: number;
  /** Índices de líneas que paran aquí. */
  lineas: number[];
}

export interface Red {
  version: string;
  generado: string;
  feeds: FeedInfo[];
  lineas: Linea[];
  paradas: Parada[];
  /** Trazados codificados (polyline, precisión 5). */
  trazados: string[];
  /** Destinos (headsigns) referenciados por índice desde los viajes. */
  destinos: string[];
  tt: TtIndice;
}

/** Índice de los arrays del binario tt.bin: [desplazamiento en bytes, longitud en elementos]. */
export interface TtIndice {
  /** Primer día del calendario (AAAAMMDD) y número de días cubiertos. */
  diaBase: string;
  dias: number;
  palabrasPorServicio: number;
  arrays: Record<TtArrayNombre, [number, number]>;
}

export const TT_ARRAYS = {
  servicios: Uint32Array, // bits de días activos, palabrasPorServicio por servicio
  patLinea: Int32Array, // patrón -> línea
  patTrazado: Int32Array, // patrón -> trazado (-1 si no hay)
  patParadasIni: Int32Array, // P+1
  patParadas: Int32Array,
  patViajesIni: Int32Array, // P+1 (índices de viaje globales)
  patHorasIni: Int32Array, // P (desplazamiento en horas)
  viajeServicio: Int32Array,
  viajeDestino: Int32Array,
  horas: Int32Array, // segundos desde medianoche del día de servicio, viaje × parada
  transIni: Int32Array, // N+1
  transA: Int32Array,
  transSeg: Int32Array,
} as const;

export type TtArrayNombre = keyof typeof TT_ARRAYS;

export interface Tt {
  diaBase: string;
  dias: number;
  palabrasPorServicio: number;
  servicios: Uint32Array;
  patLinea: Int32Array;
  patTrazado: Int32Array;
  patParadasIni: Int32Array;
  patParadas: Int32Array;
  patViajesIni: Int32Array;
  patHorasIni: Int32Array;
  viajeServicio: Int32Array;
  viajeDestino: Int32Array;
  horas: Int32Array;
  transIni: Int32Array;
  transA: Int32Array;
  transSeg: Int32Array;
  /** Calculado al cargar: parada -> lista plana de pares (patrón, posición). */
  parPatIni: Int32Array;
  parPat: Int32Array;
  parPatPos: Int32Array;
  /** Calculado al cargar: viaje -> patrón. */
  viajePatron: Int32Array;
}

export function leerTt(buf: ArrayBuffer, idx: TtIndice, numParadas: number): Tt {
  const a: Record<string, Int32Array | Uint32Array> = {};
  for (const [nombre, Tipo] of Object.entries(TT_ARRAYS)) {
    const [off, len] = idx.arrays[nombre as TtArrayNombre];
    a[nombre] = new Tipo(buf, off, len);
  }
  const t = a as unknown as Omit<Tt, 'diaBase' | 'dias' | 'palabrasPorServicio' | 'parPatIni' | 'parPat' | 'parPatPos' | 'viajePatron'>;
  // Índice inverso parada -> patrones.
  const P = t.patLinea.length;
  const cuenta = new Int32Array(numParadas + 1);
  for (let p = 0; p < P; p++) {
    for (let i = t.patParadasIni[p]; i < t.patParadasIni[p + 1]; i++) cuenta[t.patParadas[i] + 1]++;
  }
  for (let s = 0; s < numParadas; s++) cuenta[s + 1] += cuenta[s];
  const parPat = new Int32Array(cuenta[numParadas]);
  const parPatPos = new Int32Array(cuenta[numParadas]);
  const lleno = cuenta.slice(0, numParadas);
  for (let p = 0; p < P; p++) {
    const ini = t.patParadasIni[p];
    for (let i = ini; i < t.patParadasIni[p + 1]; i++) {
      const s = t.patParadas[i];
      parPat[lleno[s]] = p;
      parPatPos[lleno[s]] = i - ini;
      lleno[s]++;
    }
  }
  const viajePatron = new Int32Array(t.viajeServicio.length);
  for (let p = 0; p < P; p++) for (let v = t.patViajesIni[p]; v < t.patViajesIni[p + 1]; v++) viajePatron[v] = p;
  return {
    ...t,
    diaBase: idx.diaBase,
    dias: idx.dias,
    palabrasPorServicio: idx.palabrasPorServicio,
    parPatIni: cuenta,
    parPat,
    parPatPos,
    viajePatron,
  };
}

// ---------- utilidades de fechas (siempre en hora de Madrid) ----------

/** AAAAMMDD -> días desde 1970-01-01 (UTC, sin husos). */
export function diaNum(yyyymmdd: string): number {
  const y = +yyyymmdd.slice(0, 4), m = +yyyymmdd.slice(4, 6), d = +yyyymmdd.slice(6, 8);
  return Math.floor(Date.UTC(y, m - 1, d) / 86400000);
}

export function numDia(n: number): string {
  const d = new Date(n * 86400000);
  return `${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, '0')}${String(d.getUTCDate()).padStart(2, '0')}`;
}

const fmtMadrid = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/Madrid',
  year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
});

/** Fecha (AAAAMMDD) y segundos desde medianoche en Madrid para un instante. */
export function ahoraMadrid(ms = Date.now()): { dia: string; seg: number } {
  const p = Object.fromEntries(fmtMadrid.formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  return { dia: `${p.year}${p.month}${p.day}`, seg: +p.hour * 3600 + +p.minute * 60 + +p.second };
}

/**
 * Convierte una «hora de pared» de Madrid guardada como si fuera UTC (lo que hace el GPS de EMT) en un instante real.
 * Ej.: 12:00 en Madrid enviado como 12:00Z → 11:00Z en invierno, 10:00Z en verano.
 */
export function paredMadridAUtc(ms: number): number {
  const { dia, seg } = ahoraMadrid(ms);
  const comoUtc = Date.UTC(+dia.slice(0, 4), +dia.slice(4, 6) - 1, +dia.slice(6, 8)) + seg * 1000;
  const desfase = comoUtc - Math.floor(ms / 1000) * 1000; // +1 h o +2 h
  return ms - desfase;
}

/** ¿El servicio s funciona el día (número de día absoluto)? */
export function servicioActivo(tt: Pick<Tt, 'servicios' | 'palabrasPorServicio' | 'diaBase' | 'dias'>, s: number, dia: number): boolean {
  const i = dia - diaNum(tt.diaBase);
  if (i < 0 || i >= tt.dias) return false;
  return (tt.servicios[s * tt.palabrasPorServicio + (i >>> 5)] & (1 << (i & 31))) !== 0;
}

// ---------- geometría ----------

export function distM(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371000, r = Math.PI / 180;
  const dLat = (lat2 - lat1) * r, dLon = (lon2 - lon1) * r;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * r) * Math.cos(lat2 * r) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

/** Velocidad a pie (m/s) y factor de rodeo sobre la línea recta. */
export const PIE_VEL = 1.25;
export const PIE_RODEO = 1.3;
export const segAPie = (m: number) => Math.round((m * PIE_RODEO) / PIE_VEL);

export function codificarPolyline(puntos: [number, number][]): string {
  let out = '', pLat = 0, pLon = 0;
  const enc = (v: number) => {
    v = v < 0 ? ~(v << 1) : v << 1;
    while (v >= 0x20) { out += String.fromCharCode((0x20 | (v & 0x1f)) + 63); v >>= 5; }
    out += String.fromCharCode(v + 63);
  };
  for (const [lat, lon] of puntos) {
    const a = Math.round(lat * 1e5), b = Math.round(lon * 1e5);
    enc(a - pLat); enc(b - pLon); pLat = a; pLon = b;
  }
  return out;
}

export function decodificarPolyline(s: string): [number, number][] {
  const out: [number, number][] = [];
  let i = 0, lat = 0, lon = 0;
  const dec = () => {
    let r = 0, sh = 0, b: number;
    do { b = s.charCodeAt(i++) - 63; r |= (b & 0x1f) << sh; sh += 5; } while (b >= 0x20);
    return r & 1 ? ~(r >> 1) : r >> 1;
  };
  while (i < s.length) { lat += dec(); lon += dec(); out.push([lat / 1e5, lon / 1e5]); }
  return out;
}

export function fmtHora(seg: number): string {
  const s = ((seg % 86400) + 86400) % 86400;
  return `${String(Math.floor(s / 3600)).padStart(2, '0')}:${String(Math.floor((s % 3600) / 60)).padStart(2, '0')}`;
}
