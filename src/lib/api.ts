// Llamadas a la API del Worker y estado compartido de avisos.
import { computed, signal } from '@preact/signals';
import type { Aviso, RespuestaLlegadas, VehiculoRT } from '../../shared/tiempo-real.ts';
import { restriccionesDeAvisos } from '../../shared/tiempo-real.ts';
import { ahoraMadrid, type Operador } from '../../shared/datos.ts';
import { datos } from './datos';

async function json<T>(url: string, init?: RequestInit): Promise<T> {
  const r = await fetch(url, init);
  if (!r.ok && r.status !== 200) throw new Error(`HTTP ${r.status}`);
  return r.json() as Promise<T>;
}

export const llegadas = (op: Operador, cod: string) => json<RespuestaLlegadas>(`/api/llegadas/${op}/${encodeURIComponent(cod)}`);
/** Varios paneles en UNA petición (máximo 16): el Worker los pide en paralelo con su caché. */
export async function llegadasLote(paradas: { op: Operador; cod: string }[]): Promise<RespuestaLlegadas[]> {
  if (!paradas.length) return [];
  const p = paradas.slice(0, 16).map((x) => `${x.op}:${encodeURIComponent(x.cod)}`).join(',');
  return (await json<{ resultados: RespuestaLlegadas[] }>(`/api/llegadas/lote?p=${p}`)).resultados;
}
/** Muchos paneles: en lotes de 16 en paralelo (el tope de cada lote), en el mismo orden. */
export async function llegadasEnLotes(paradas: { op: Operador; cod: string }[]): Promise<RespuestaLlegadas[]> {
  const trozos: { op: Operador; cod: string }[][] = [];
  for (let k = 0; k < paradas.length; k += 16) trozos.push(paradas.slice(k, k + 16));
  const rs = await Promise.all(trozos.map((t) => llegadasLote(t).catch(() => t.map((x) => ({ op: x.op, parada: x.cod, obtenido: Date.now(), llegadas: [], error: 'sin conexión' })))));
  return rs.flat();
}
export const vehiculosEmt = () => json<{ vehiculos: VehiculoRT[]; error?: string }>('/api/vehiculos/emt');
export const vehiculosMb = (linea: string, paradas: string[]) =>
  json<{ vehiculos: VehiculoRT[] }>(`/api/vehiculos/mb?linea=${encodeURIComponent(linea)}&paradas=${paradas.map(encodeURIComponent).join(',')}`);

export interface Lugar { nombre: string; detalle: string; lat: number; lon: number; tipo: string }
export const buscarLugares = (q: string, signal?: AbortSignal) => json<{ lugares: Lugar[]; error?: string }>(`/api/buscar?q=${encodeURIComponent(q)}`, { signal });
export const nombreDeLugar = (lat: number, lon: number) => json<{ nombre: string | null; direccion?: string | null }>(`/api/inverso?lat=${lat.toFixed(5)}&lon=${lon.toFixed(5)}`);
export const rutaPie = (de: [number, number], a: [number, number]) =>
  json<{ puntos: [number, number][] | null; metros?: number; seg?: number }>(`/api/pie?de=${de.join(',')}&a=${a.join(',')}`);

// ---------------- avisos ----------------

export const avisos = signal<Aviso[]>([]);
export const erroresAvisos = signal<Record<string, string>>({});
export const avisosCargados = signal(false);

export async function refrescarAvisos() {
  try {
    const r = await json<{ avisos: Aviso[]; errores: Record<string, string> }>('/api/avisos');
    avisos.value = r.avisos;
    erroresAvisos.value = r.errores;
  } catch {
    erroresAvisos.value = { red: 'sin conexión' };
  } finally {
    avisosCargados.value = true;
  }
}

/** Restricciones del planificador y líneas afectadas, derivadas de los avisos. */
export const restricciones = computed(() => {
  const d = datos.value;
  if (!d) return null;
  return restriccionesDeAvisos(d.red, d.tt, avisos.value, ahoraMadrid().dia);
});

export function avisosDeLinea(linea: number): Aviso[] {
  return restricciones.value?.afectadas.get(linea) ?? [];
}
