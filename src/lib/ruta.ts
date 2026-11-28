// Enrutado por hash (#/parada/emt:1585, #/linea/fgv:3, #/ir?..., #/avisos): el botón «atrás» del móvil funciona.
import { signal } from '@preact/signals';

export interface Ruta { vista: 'inicio' | 'parada' | 'linea' | 'ir' | 'avisos' | 'info'; id?: string; params: URLSearchParams }

function leer(): Ruta {
  const h = decodeURIComponent(location.hash.replace(/^#\/?/, ''));
  const [camino, qs] = h.split('?');
  const [vista, ...resto] = camino.split('/');
  const params = new URLSearchParams(qs ?? '');
  if (vista === 'parada' || vista === 'linea') return { vista, id: resto.join('/'), params };
  if (vista === 'ir' || vista === 'avisos' || vista === 'info') return { vista, params };
  return { vista: 'inicio', params };
}

export const ruta = signal<Ruta>(leer());
addEventListener('hashchange', () => { ruta.value = leer(); });

export function ir(hash: string, reemplazar = false) {
  const url = `#/${hash}`;
  if (reemplazar) { history.replaceState(null, '', url); ruta.value = leer(); }
  else location.hash = url;
}

export function volver() {
  if (history.length > 1) history.back(); else ir('');
}
