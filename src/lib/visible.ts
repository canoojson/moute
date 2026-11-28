// Pausa del tiempo real con la app en segundo plano o la pantalla bloqueada.
// Ahorra batería y, sobre todo, peticiones al Worker (cuentan para el límite diario de Cloudflare).
import { signal } from '@preact/signals';

const estaVisible = () => typeof document === 'undefined' || document.visibilityState !== 'hidden';
export const visible = signal(estaVisible());

if (typeof document !== 'undefined') {
  const actualizar = () => { visible.value = estaVisible(); };
  document.addEventListener('visibilitychange', actualizar);
  addEventListener('pageshow', actualizar);
  addEventListener('pagehide', () => { visible.value = false; });
  document.addEventListener('freeze', () => { visible.value = false; });
  document.addEventListener('resume', actualizar);
}

/**
 * Como setInterval, pero no ejecuta nada mientras la app no se ve. Al volver a verse, ejecuta enseguida
 * si ya tocaba (ha pasado al menos un intervalo desde la última vez). Devuelve la función para pararlo.
 */
export function cadaVisible(fn: () => unknown, ms: number): () => void {
  let ultima = Date.now();
  const correr = () => { ultima = Date.now(); fn(); };
  const t = setInterval(() => { if (visible.value) correr(); }, ms);
  const quitar = visible.subscribe((v) => { if (v && Date.now() - ultima >= ms) correr(); });
  return () => { clearInterval(t); quitar(); };
}
