// Carga del paquete de datos (red + horario) y utilidades de consulta para las fichas.
import { signal } from '@preact/signals';
import { ahoraMadrid, diaNum, leerTt, numDia, servicioActivo, type Linea, type Red, type Tt } from '../../shared/datos.ts';

export interface Datos {
  red: Red;
  tt: Tt;
  /** id de parada / línea -> índice */
  paradaIdx: Map<string, number>;
  lineaIdx: Map<string, number>;
}

export const datos = signal<Datos | null>(null);
export const errorDatos = signal<string | null>(null);

async function gunzip(buf: ArrayBuffer): Promise<ArrayBuffer> {
  // Si el servidor ya lo mandó con Content-Encoding: gzip, el navegador lo habrá descomprimido.
  const b = new Uint8Array(buf, 0, 2);
  if (b[0] !== 0x1f || b[1] !== 0x8b) return buf;
  const ds = new DecompressionStream('gzip');
  return new Response(new Blob([buf]).stream().pipeThrough(ds)).arrayBuffer();
}

export async function cargarDatos(): Promise<Datos> {
  const red = (await (await fetch('/data/network.json')).json()) as Red;
  const r = await fetch(`/data/tt.bin.gz?v=${red.version}`);
  const tt = leerTt(await gunzip(await r.arrayBuffer()), red.tt, red.paradas.length);
  const d: Datos = {
    red, tt,
    paradaIdx: new Map(red.paradas.map((p, i) => [p.id, i])),
    lineaIdx: new Map(red.lineas.map((l, i) => [l.id, i])),
  };
  return d;
}

export function iniciarDatos() {
  cargarDatos()
    .then((d) => { datos.value = d; })
    .catch((e) => { errorDatos.value = String(e?.message ?? e); });
}

// ---------------- salidas por parada ----------------

export interface Salida {
  linea: number;
  viaje: number;
  patron: number;
  pos: number;
  hora: number; // segundos relativos al día consultado (puede ser <0 o >86400)
  destino: string;
  ultima: boolean; // la parada es la última del recorrido (llegadas, no salidas)
}

/** Próximas salidas teóricas de una parada a partir de `desde` (segundos del día `dia`). */
export function salidasParada(d: Datos, parada: number, dia: string, desde: number, hasta: number, max = 80): Salida[] {
  const { tt, red } = d;
  const diaN = diaNum(dia);
  const out: Salida[] = [];
  for (let i = tt.parPatIni[parada]; i < tt.parPatIni[parada + 1]; i++) {
    const p = tt.parPat[i], pos = tt.parPatPos[i];
    const n = tt.patParadasIni[p + 1] - tt.patParadasIni[p];
    const ultima = pos === n - 1;
    if (ultima) continue;
    const base = tt.patHorasIni[p];
    for (let v = tt.patViajesIni[p]; v < tt.patViajesIni[p + 1]; v++) {
      const hsched = tt.horas[base + (v - tt.patViajesIni[p]) * n + pos];
      for (const desf of [-86400, 0]) {
        const hr = hsched + desf;
        if (hr < desde || hr > hasta) continue;
        if (!servicioActivo(tt, tt.viajeServicio[v], diaN + desf / 86400)) continue;
        out.push({ linea: tt.patLinea[p], viaje: v, patron: p, pos, hora: hr, destino: red.destinos[tt.viajeDestino[v]], ultima });
      }
    }
  }
  out.sort((a, b) => a.hora - b.hora);
  return out.slice(0, max);
}

// ---------------- líneas ----------------

export interface Sentido {
  patrones: number[];
  principal: number; // patrón con más viajes
  nombre: string; // «hacia X»
  paradas: number[];
}

/** Agrupa los patrones de una línea por destino final («sentidos»). */
export function sentidosLinea(d: Datos, linea: number): Sentido[] {
  const { tt, red } = d;
  const grupos = new Map<number, number[]>(); // última parada -> patrones
  for (let p = 0; p < tt.patLinea.length; p++) {
    if (tt.patLinea[p] !== linea) continue;
    const ultima = tt.patParadas[tt.patParadasIni[p + 1] - 1];
    grupos.set(ultima, [...(grupos.get(ultima) ?? []), p]);
  }
  // Une destinos que en realidad son la misma estación/zona (mismo nombre).
  const porNombre = new Map<string, number[]>();
  for (const [ultima, ps] of grupos) {
    const k = red.paradas[ultima].nombre;
    porNombre.set(k, [...(porNombre.get(k) ?? []), ...ps]);
  }
  const nViajes = (p: number) => tt.patViajesIni[p + 1] - tt.patViajesIni[p];
  const out: Sentido[] = [...porNombre.entries()].map(([nombre, ps]) => {
    const principal = ps.reduce((a, b) => (nViajes(b) > nViajes(a) ? b : a));
    return {
      patrones: ps, principal, nombre,
      paradas: Array.from(tt.patParadas.subarray(tt.patParadasIni[principal], tt.patParadasIni[principal + 1])),
    };
  });
  const total = (s: Sentido) => s.patrones.reduce((a, p) => a + nViajes(p), 0);
  return out.sort((a, b) => total(b) - total(a)).filter((s, i, arr) => i < 2 || total(s) > total(arr[0]) * 0.05).slice(0, 6);
}

const posEnPatron = (tt: Tt, p: number, parada: number) => {
  const ini = tt.patParadasIni[p], n = tt.patParadasIni[p + 1] - ini;
  for (let k = 0; k < n - 1; k++) if (tt.patParadas[ini + k] === parada) return k; // la última no cuenta: ahí no se sale
  return -1;
};
const viajesPatron = (tt: Tt, p: number) => tt.patViajesIni[p + 1] - tt.patViajesIni[p];

/** Paradas de un patrón, en orden. */
export const paradasPatron = (d: Datos, p: number) => Array.from(d.tt.patParadas.subarray(d.tt.patParadasIni[p], d.tt.patParadasIni[p + 1]));

/** Viajes que salen de `parada` en el sentido (0 si no sale ninguno desde ahí). */
export function viajesDesde(d: Datos, s: Sentido, parada: number) {
  return s.patrones.reduce((a, p) => a + (posEnPatron(d.tt, p, parada) >= 0 ? viajesPatron(d.tt, p) : 0), 0);
}

/**
 * Patrón que se enseña de un sentido: el preferido si pasa por la parada, si no el de más viajes
 * que sale de ella y, si ninguno sale de ella, el principal. (El principal puede ser otro ramal.)
 */
export function patronParaParada(d: Datos, s: Sentido, parada: number | null, preferido: number | null = null): number {
  if (preferido !== null && s.patrones.includes(preferido) && (parada === null || posEnPatron(d.tt, preferido, parada) >= 0)) return preferido;
  if (parada === null) return s.principal;
  let mejor = -1;
  for (const p of s.patrones) if (posEnPatron(d.tt, p, parada) >= 0 && (mejor < 0 || viajesPatron(d.tt, p) > viajesPatron(d.tt, mejor))) mejor = p;
  return mejor >= 0 ? mejor : s.principal;
}

/** Horas de salida de un sentido en una parada concreta, para un día. */
export function horarioSentido(d: Datos, s: Sentido, parada: number, dia: string): number[] {
  const { tt } = d;
  const diaN = diaNum(dia);
  const horas: number[] = [];
  for (const p of s.patrones) {
    const ini = tt.patParadasIni[p], n = tt.patParadasIni[p + 1] - ini;
    let pos = -1;
    for (let k = 0; k < n; k++) if (tt.patParadas[ini + k] === parada) { pos = k; break; }
    if (pos < 0 || pos === n - 1) continue;
    for (let v = tt.patViajesIni[p]; v < tt.patViajesIni[p + 1]; v++) {
      if (servicioActivo(tt, tt.viajeServicio[v], diaN)) horas.push(tt.horas[tt.patHorasIni[p] + (v - tt.patViajesIni[p]) * n + pos]);
    }
  }
  return horas.sort((a, b) => a - b);
}

/** Líneas que caducan pronto o ya han caducado (por operador). */
export function estadoFeeds(d: Datos) {
  const hoy = ahoraMadrid().dia;
  return d.red.feeds.map((f) => ({ ...f, caducado: f.end < hoy, diasRestantes: diaNum(f.end) - diaNum(hoy) }));
}

export const hoyMadrid = () => ahoraMadrid().dia;
export const mañana = (dia: string) => numDia(diaNum(dia) + 1);

export function nombreLinea(l: Linea) {
  return l.op === 'fgv' ? (l.tipo === 0 ? `Tranvía ${l.corto}` : `Metro L${l.corto}`) : l.op === 'emt' ? `EMT ${l.corto}` : `MetroBus ${l.corto}`;
}
