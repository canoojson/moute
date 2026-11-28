// Favoritos, recientes y lugares guardados: solo en este dispositivo (localStorage).
import { signal } from '@preact/signals';

export interface LugarGuardado { nombre: string; lat: number; lon: number; etiqueta?: 'casa' | 'trabajo' | string }

interface Almacen {
  paradas: string[]; // ids de parada favoritos
  lineas: string[];
  lugares: LugarGuardado[];
  recientes: { tipo: 'parada' | 'linea' | 'lugar'; id?: string; lugar?: LugarGuardado; t: number }[];
  filtros: { emt: boolean; fgv: boolean; mb: boolean };
}

const CLAVE = 'moute:v1';
const vacio: Almacen = { paradas: [], lineas: [], lugares: [], recientes: [], filtros: { emt: true, fgv: true, mb: true } };

function leer(): Almacen {
  try { return { ...vacio, ...JSON.parse(localStorage.getItem(CLAVE) ?? '{}') }; } catch { return vacio; }
}

export const almacen = signal<Almacen>(leer());

function guardar(cambio: (a: Almacen) => Almacen) {
  almacen.value = cambio(almacen.value);
  try { localStorage.setItem(CLAVE, JSON.stringify(almacen.value)); } catch { /* modo privado */ }
}

export const esFavParada = (id: string) => almacen.value.paradas.includes(id);
export const esFavLinea = (id: string) => almacen.value.lineas.includes(id);

export const alternarParada = (id: string) =>
  guardar((a) => ({ ...a, paradas: a.paradas.includes(id) ? a.paradas.filter((x) => x !== id) : [id, ...a.paradas] }));
export const alternarLinea = (id: string) =>
  guardar((a) => ({ ...a, lineas: a.lineas.includes(id) ? a.lineas.filter((x) => x !== id) : [id, ...a.lineas] }));

export function guardarLugar(l: LugarGuardado) {
  guardar((a) => {
    const resto = a.lugares.filter((x) => !(l.etiqueta && x.etiqueta === l.etiqueta) && !(x.lat === l.lat && x.lon === l.lon));
    return { ...a, lugares: [l, ...resto] };
  });
}
export const borrarLugar = (l: LugarGuardado) => guardar((a) => ({ ...a, lugares: a.lugares.filter((x) => x !== l && !(x.lat === l.lat && x.lon === l.lon && x.nombre === l.nombre)) }));

export function apuntarReciente(r: Omit<Almacen['recientes'][number], 't'>) {
  guardar((a) => {
    const igual = (x: Almacen['recientes'][number]) => x.tipo === r.tipo && (r.id ? x.id === r.id : x.lugar?.lat === r.lugar?.lat && x.lugar?.lon === r.lugar?.lon);
    return { ...a, recientes: [{ ...r, t: Date.now() }, ...a.recientes.filter((x) => !igual(x))].slice(0, 12) };
  });
}

export const alternarFiltro = (op: 'emt' | 'fgv' | 'mb') => guardar((a) => ({ ...a, filtros: { ...a.filtros, [op]: !a.filtros[op] } }));
