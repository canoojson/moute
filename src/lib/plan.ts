// Planificación con tiempo real: primero con horario + avisos, luego afinando con llegadas en directo.
import type { ConsultaPlan } from '../../shared/planificador.ts';
import type { Itinerario, Overlay } from '../../shared/raptor.ts';
import { ahoraMadrid } from '../../shared/datos.ts';
import { emparejar, overlayDesde, type Aviso } from '../../shared/tiempo-real.ts';
import { llegadasLote, restricciones } from './api';
import type { Datos } from './datos';

/** Tope para un cálculo en el worker: si se pasa, se da por fallido (nunca se queda cargando). */
export const TOPE_CALCULO_MS = 20000;

type Respuesta = { its?: Itinerario[]; error?: string };
let worker: Worker | null = null;
let sig = 0;
const pendientes = new Map<number, (r: Respuesta) => void>();

function fallarTodo(motivo: string) {
  for (const f of pendientes.values()) f({ error: motivo });
  pendientes.clear();
  worker?.terminate();
  worker = null; // el siguiente cálculo arranca un worker nuevo
}

function elWorker(): Worker {
  if (worker) return worker;
  const w = new Worker(new URL('./plan.worker.ts', import.meta.url), { type: 'module' });
  w.onmessage = (e) => { pendientes.get(e.data.id)?.(e.data); pendientes.delete(e.data.id); };
  w.onerror = (e) => { e.preventDefault?.(); fallarTodo('el cálculo ha fallado'); };
  w.onmessageerror = () => fallarTodo('el cálculo ha fallado');
  return (worker = w);
}

function enWorker(consulta: ConsultaPlan, tope = TOPE_CALCULO_MS): Promise<Itinerario[]> {
  const id = ++sig;
  return new Promise((res, rej) => {
    const reloj = setTimeout(() => { if (pendientes.has(id)) fallarTodo('el cálculo está tardando demasiado'); }, tope);
    pendientes.set(id, (r) => { clearTimeout(reloj); if (r.error) rej(new Error(r.error)); else res(r.its ?? []); });
    try { elWorker().postMessage({ id, consulta }); } catch (e) { pendientes.delete(id); clearTimeout(reloj); rej(e); }
  });
}

export type EstadoOpcion = 'directo' | 'programado' | 'afectado';
export interface Opcion { it: Itinerario; estado: EstadoOpcion; avisos: Aviso[]; vivos: Set<number> }

function etiquetar(its: Itinerario[], vivos: Set<number>): Opcion[] {
  const af = restricciones.value?.afectadas;
  return its.map((it) => {
    const avs: Aviso[] = [];
    for (const t of it.tramos) if (t.tipo === 'vehiculo') for (const a of af?.get(t.linea) ?? []) if (!avs.includes(a)) avs.push(a);
    const primero = it.tramos.find((t) => t.tipo === 'vehiculo');
    const estado: EstadoOpcion = avs.some((a) => a.gravedad !== 'info') ? 'afectado' : primero && primero.tipo === 'vehiculo' && vivos.has(primero.viaje) ? 'directo' : 'programado';
    return { it, estado, avisos: avs, vivos };
  });
}

/**
 * Fases: 'horario' (primer resultado; aún se consulta el tiempo real), 'directo' (afinado con tiempo
 * real) o 'sinDirecto' (resultado final solo con horario: no aplica o no hay tiempo real ahora).
 */
export type FasePlan = 'horario' | 'directo' | 'sinDirecto';

/** Calcula opciones. `parcial` recibe primero el resultado con horario y al final SIEMPRE una fase definitiva. */
export async function planificarTR(d: Datos, q: Omit<ConsultaPlan, 'overlay'>, parcial: (o: Opcion[], fase: FasePlan) => void) {
  const base: Overlay = restricciones.value?.overlay ?? {};
  const r1 = await enWorker({ ...q, overlay: base });
  const ops1 = etiquetar(r1, new Set());
  parcial(ops1, 'horario');
  try {
    if (!(await afinar(d, q, base, r1, parcial))) parcial(ops1, 'sinDirecto');
  } catch {
    parcial(ops1, 'sinDirecto'); // si falla el tiempo real, nos quedamos con el horario
  }
}

/** Segunda fase con tiempo real. Devuelve false si no se ha podido (o no aplica). */
async function afinar(d: Datos, q: Omit<ConsultaPlan, 'overlay'>, base: Overlay, r1: Itinerario[], parcial: (o: Opcion[], fase: FasePlan) => void): Promise<boolean> {
  // El tiempo real solo sirve para salidas en las próximas ~90 min.
  const ahora = ahoraMadrid();
  const salidaPrevista = q.modo === 'salir' ? q.hora : Math.min(...r1.map((x) => x.sale), q.hora);
  if (q.dia !== ahora.dia || salidaPrevista > ahora.seg + 90 * 60 || salidaPrevista < ahora.seg - 600) return false;
  const subidas = new Set<number>();
  for (const it of r1) for (const t of it.tramos) if (t.tipo === 'vehiculo' && subidas.size < 10) subidas.add(t.desde);
  if (!subidas.size) return false;
  // Los paneles de todas las paradas de subida en UNA petición (el Worker corta cada estación a ~3 s).
  const lista = [...subidas];
  const resp = await Promise.race([
    llegadasLote(lista.map((s) => d.red.paradas[s])),
    new Promise<never>((_, rej) => setTimeout(() => rej(new Error('lento')), 6000)),
  ]);
  const res = resp.map((r, k) => (r.error || !r.llegadas.length ? null : emparejar(d.red, d.tt, lista[k], r.llegadas, ahora.dia, ahora.seg)));
  const validos = res.filter((x): x is NonNullable<typeof x> => !!x);
  if (!validos.length) return false;
  const vivos = new Set<number>();
  for (const r of validos) for (const e of r.emparejadas) if (e.viaje !== null) vivos.add(e.viaje);
  const ov = overlayDesde(validos, base);
  const r2 = await enWorker({ ...q, overlay: ov });
  parcial(etiquetar(r2, vivos), 'directo');
  return true;
}
