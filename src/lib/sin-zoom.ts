// Bloquea el zoom de la página (no el del mapa, que gestiona MapLibre por su cuenta).
// - iOS Safari ignora «user-scalable=no» del viewport: hay que cancelar sus gestos de pellizco.
// - Escritorio: Ctrl/Cmd + rueda (o el pellizco del trackpad) y Ctrl/Cmd + «+», «-», «0».
export function bloquearZoomPagina() {
  const cancelar = (e: Event) => e.preventDefault();
  for (const ev of ['gesturestart', 'gesturechange', 'gestureend']) document.addEventListener(ev, cancelar, { passive: false });
  // Pellizco con dos dedos fuera del mapa (el mapa ya cancela el suyo y hace zoom del mapa).
  document.addEventListener('touchmove', (e) => { if (e.touches.length > 1) e.preventDefault(); }, { passive: false });
  // preventDefault no para la propagación: el mapa sigue recibiendo la rueda y hace su propio zoom.
  document.addEventListener('wheel', (e: WheelEvent) => { if (e.ctrlKey || e.metaKey) e.preventDefault(); }, { passive: false });
  document.addEventListener('keydown', (e: KeyboardEvent) => {
    if ((e.ctrlKey || e.metaKey) && ['+', '-', '=', '0', 'Add', 'Subtract'].includes(e.key)) e.preventDefault();
  });
}
