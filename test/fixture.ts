// Construye un horario de juguete (mismo formato que el real) para los tests.
import { diaNum, leerTt, TT_ARRAYS, type TtArrayNombre, type TtIndice } from '../shared/datos.ts';

export interface ViajeJuguete { linea: number; paradas: number[]; horas: string[]; dias?: number[] /* días relativos a la base con servicio */ }

const hm = (s: string) => { const [h, m] = s.split(':').map(Number); return h * 3600 + m * 60; };

export function horarioJuguete(opts: {
  numParadas: number;
  viajes: ViajeJuguete[];
  transbordos?: [number, number, number][]; // [de, a, segundos] (se añaden en ambos sentidos)
  diaBase?: string;
  dias?: number;
}) {
  const diaBase = opts.diaBase ?? '20261130';
  const dias = opts.dias ?? 7;
  const pal = Math.ceil(dias / 32);
  // Un servicio por combinación de días.
  const servClave = new Map<string, number>();
  const servList: number[][] = [];
  const servDe = (ds: number[]) => {
    const k = ds.join(',');
    let s = servClave.get(k);
    if (s === undefined) { s = servList.length; servList.push(ds); servClave.set(k, s); }
    return s;
  };
  const grupos = new Map<string, { v: ViajeJuguete; t: number[] }[]>();
  for (const v of opts.viajes) {
    const k = `${v.linea}|${v.paradas.join(',')}`;
    grupos.set(k, [...(grupos.get(k) ?? []), { v, t: v.horas.map(hm) }]);
  }
  const pats = [...grupos.values()].map((g) => g.sort((a, b) => a.t[0] - b.t[0]));
  const patLinea: number[] = [], patTrazado: number[] = [], patParadasIni: number[] = [], patParadas: number[] = [];
  const patViajesIni: number[] = [], patHorasIni: number[] = [], viajeServicio: number[] = [], viajeDestino: number[] = [], horas: number[] = [];
  for (const g of pats) {
    patLinea.push(g[0].v.linea); patTrazado.push(-1);
    patParadasIni.push(patParadas.length); patParadas.push(...g[0].v.paradas);
    patViajesIni.push(viajeServicio.length); patHorasIni.push(horas.length);
    for (const { v, t } of g) {
      viajeServicio.push(servDe(v.dias ?? Array.from({ length: dias }, (_, i) => i)));
      viajeDestino.push(0); horas.push(...t);
    }
  }
  patParadasIni.push(patParadas.length); patViajesIni.push(viajeServicio.length);
  const servicios = new Uint32Array(servList.length * pal);
  servList.forEach((ds, s) => ds.forEach((d) => { servicios[s * pal + (d >>> 5)] |= 1 << (d & 31); }));
  const tr = new Map<number, [number, number][]>();
  for (const [a, b, s] of opts.transbordos ?? []) {
    tr.set(a, [...(tr.get(a) ?? []), [b, s]]); tr.set(b, [...(tr.get(b) ?? []), [a, s]]);
  }
  const transIni: number[] = [], transA: number[] = [], transSeg: number[] = [];
  for (let s = 0; s < opts.numParadas; s++) {
    transIni.push(transA.length);
    for (const [b, sg] of tr.get(s) ?? []) { transA.push(b); transSeg.push(sg); }
  }
  transIni.push(transA.length);
  const arrays: Record<TtArrayNombre, Int32Array | Uint32Array> = {
    servicios, patLinea: Int32Array.from(patLinea), patTrazado: Int32Array.from(patTrazado),
    patParadasIni: Int32Array.from(patParadasIni), patParadas: Int32Array.from(patParadas),
    patViajesIni: Int32Array.from(patViajesIni), patHorasIni: Int32Array.from(patHorasIni),
    viajeServicio: Int32Array.from(viajeServicio), viajeDestino: Int32Array.from(viajeDestino),
    horas: Int32Array.from(horas), transIni: Int32Array.from(transIni), transA: Int32Array.from(transA), transSeg: Int32Array.from(transSeg),
  };
  let bytes = 0;
  const idx = {} as Record<TtArrayNombre, [number, number]>;
  for (const k of Object.keys(TT_ARRAYS) as TtArrayNombre[]) { idx[k] = [bytes, arrays[k].length]; bytes += arrays[k].byteLength; }
  const buf = new ArrayBuffer(bytes);
  for (const k of Object.keys(TT_ARRAYS) as TtArrayNombre[]) new Uint8Array(buf, idx[k][0], arrays[k].byteLength).set(new Uint8Array(arrays[k].buffer));
  const indice: TtIndice = { diaBase, dias, palabrasPorServicio: pal, arrays: idx };
  void diaNum;
  return leerTt(buf, indice, opts.numParadas);
}

export const h = hm;
