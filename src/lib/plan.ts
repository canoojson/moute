// Planificación con tiempo real: primero con horario + avisos, luego afinando con llegadas en directo.
import type { ConsultaPlan } from '../../shared/planificador.ts';
import type { Itinerario, Overlay } from '../../shared/raptor.ts';
import { ahoraMadrid } from '../../shared/datos.ts';
import { emparejar, overlayDesde, type Aviso } from '../../shared/tiempo-real.ts';
import { llegadas, restricciones } from './api';
import type { Datos } from './datos';

const worker = new Worker(new URL('./plan.worker.ts', import.meta.url), { type: 'module' });
let sig = 0;
const pendientes = new Map<number, (r: { its?: Itinerario[]; error?: string }) => void>();
worker.onmessage = (e) => { pendientes.get(e.data.id)?.(e.data); pendientes.delete(e.data.id); };

function enWorker(consulta: ConsultaPlan): Promise<Itinerario[]> {
  const id = ++sig;
  return new Promise((res, rej) => {
    pendientes.set(id, (r) => (r.error ? rej(new Error(r.error)) : res(r.its!)));
    worker.postMessage({ id, consulta });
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

/** Calcula opciones. `parcial` recibe primero el resultado con horario y después el afinado con tiempo real. */
export async function planificarTR(d: Datos, q: Omit<ConsultaPlan, 'overlay'>, parcial: (o: Opcion[], fase: 'horario' | 'directo') => void) {
  const base: Overlay = restricciones.value?.overlay ?? {};
  const r1 = await enWorker({ ...q, overlay: base });
  parcial(etiquetar(r1, new Set()), 'horario');
  // El tiempo real solo sirve para salidas en las próximas ~90 min.
  const ahora = ahoraMadrid();
  const salidaPrevista = q.modo === 'salir' ? q.hora : Math.min(...r1.map((x) => x.sale), q.hora);
  if (q.dia !== ahora.dia || salidaPrevista > ahora.seg + 90 * 60 || salidaPrevista < ahora.seg - 600) return;
  const subidas = new Set<number>();
  for (const it of r1) for (const t of it.tramos) if (t.tipo === 'vehiculo' && subidas.size < 10) subidas.add(t.desde);
  const res = await Promise.all([...subidas].map(async (s) => {
    const p = d.red.paradas[s];
    try {
      const r = await Promise.race([llegadas(p.op, p.cod), new Promise<never>((_, rej) => setTimeout(() => rej(new Error('lento')), 5000))]);
      if (r.error || !r.llegadas.length) return null;
      return emparejar(d.red, d.tt, s, r.llegadas, ahora.dia, ahora.seg);
    } catch { return null; }
  }));
  const validos = res.filter((x): x is NonNullable<typeof x> => !!x);
  if (!validos.length) return;
  const vivos = new Set<number>();
  for (const r of validos) for (const e of r.emparejadas) if (e.viaje !== null) vivos.add(e.viaje);
  const ov = overlayDesde(validos, base);
  const r2 = await enWorker({ ...q, overlay: ov });
  parcial(etiquetar(r2, vivos), 'directo');
}
