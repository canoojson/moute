// Tour de bienvenida: se ofrece la primera vez y se recuerda en este dispositivo (localStorage).
// Terminarlo o saltarlo cuentan igual: queda hecho y no vuelve a salir solo.
import { signal } from '@preact/signals';

export const CLAVE_TOUR = 'moute.tour.v1';

type Almac = Pick<Storage, 'getItem' | 'setItem'>;
const almacLocal = (): Almac | null => { try { return localStorage; } catch { return null; } };

/**
 * ¿Hay que ofrecer el tour? Solo si se puede leer el almacenamiento y no consta como hecho.
 * Sin almacenamiento (modo privado estricto, bloqueado…) no se ofrece: saldría en cada visita.
 */
export function tocaTour(a: Almac | null = almacLocal()): boolean {
  if (!a) return false;
  try { return a.getItem(CLAVE_TOUR) === null; } catch { return false; }
}

/** Marca el tour como hecho ('terminado' o 'saltado'). Si no se puede guardar, no pasa nada. */
export function marcarTour(motivo: 'terminado' | 'saltado', a: Almac | null = almacLocal()) {
  try { a?.setItem(CLAVE_TOUR, JSON.stringify({ motivo, t: Date.now() })); } catch { /* sin almacenamiento */ }
}

/** Paso abierto del tour (null = cerrado). */
export const pasoTour = signal<number | null>(null);

export function abrirTour() { pasoTour.value = 0; }
export function cerrarTour(motivo: 'terminado' | 'saltado', a?: Almac | null) {
  pasoTour.value = null;
  marcarTour(motivo, a === undefined ? almacLocal() : a);
}
