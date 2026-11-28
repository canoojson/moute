// Web Worker: calcula rutas sin bloquear la interfaz.
import { planificar, type ConsultaPlan } from '../../shared/planificador.ts';
import { cargarDatos, type Datos } from './datos';

let d: Promise<Datos> | null = null;

self.onmessage = async (e: MessageEvent<{ id: number; consulta: ConsultaPlan }>) => {
  const { id, consulta } = e.data;
  try {
    d ??= cargarDatos().catch((e) => { d = null; throw e; }); // si falla, el siguiente intento recarga
    const { tt, red } = await d;
    const t0 = performance.now();
    const its = planificar(tt, red.paradas, consulta);
    (self as unknown as Worker).postMessage({ id, its, ms: Math.round(performance.now() - t0) });
  } catch (err) {
    (self as unknown as Worker).postMessage({ id, error: String((err as Error)?.message ?? err) });
  }
};
