// Recorrido guiado sobre la propia interfaz: un foco sobre cada elemento y una tarjeta con la explicación.
import { useEffect, useRef } from 'preact/hooks';
import { useSignal } from '@preact/signals';
import { cerrarTour, pasoTour } from '../lib/tour';
import { hoja } from '../App';

interface Paso { titulo: string; texto: preact.ComponentChildren; objetivo?: string }

export const PASOS: Paso[] = [
  { titulo: 'Te damos la bienvenida a Mou-te', texto: <>Horarios, tiempo real y rutas de <b>EMT</b>, <b>Metrovalencia</b> y <b>MetroBus</b> en una sola app. Es una app independiente y no oficial. Son seis pasos rápidos.</> },
  { titulo: 'El mapa, en directo', objetivo: '.filtros-mapa', texto: <>Los metros, tranvías y buses se mueven por el mapa, cada uno con su icono y su línea. Relleno: posición real por GPS; medio relleno: estimada y ajustada con los paneles de llegada; hueco: solo según el horario. Con estos botones eliges qué ver.</> },
  { titulo: 'Busca una parada, línea o lugar', objetivo: '.busqueda-falsa', texto: <>Abre una parada para ver las próximas llegadas en directo, o una línea para ver su recorrido y sus vehículos. También puedes tocar cualquier parada del mapa.</> },
  { titulo: 'De puerta a puerta', objetivo: '.adonde', texto: <>Escribe una dirección, un local o unas coordenadas y te damos las combinaciones paso a paso, con el tiempo real y dibujadas en el mapa. Puedes salir ahora, salir a una hora o llegar a una hora.</> },
  { titulo: 'Tus sitios y favoritos', objetivo: '.atajos', texto: <>Guarda casa y trabajo para ir con un toque. En cada parada o línea, la ★ la guarda en favoritos. Todo se queda solo en este dispositivo.</> },
  { titulo: 'Avisos e incidencias', objetivo: '.campana', texto: <>Desvíos, cortes y retrasos de los tres operadores. El planificador los tiene en cuenta y te avisa si tu ruta está afectada.</> },
  { titulo: 'Funciona sin conexión', texto: <>Los horarios y el mapa se guardan en el móvil: sin cobertura sigues viendo horarios y rutas. Instálala desde el menú del navegador con «Añadir a pantalla de inicio». Puedes repetir este tour desde «Ver el tour», abajo del todo.</> },
];

export function Tour() {
  const k = pasoTour.value;
  const caja = useSignal<DOMRect | null>(null);
  const tarjeta = useRef<HTMLDivElement>(null);
  const paso = k === null ? null : PASOS[k];

  // Coloca el foco sobre el elemento del paso (y lo sigue si la ventana cambia).
  useEffect(() => {
    if (!paso) return;
    if (paso.objetivo === '.adonde' || paso.objetivo === '.atajos') hoja.value = 1;
    const medir = () => {
      const el = paso.objetivo ? document.querySelector(paso.objetivo) : null;
      const r = el?.getBoundingClientRect();
      caja.value = r && r.width > 0 ? r : null;
    };
    medir();
    const t = setTimeout(medir, 350); // tras la animación de la hoja
    addEventListener('resize', medir);
    tarjeta.current?.focus();
    return () => { clearTimeout(t); removeEventListener('resize', medir); };
  }, [k]);

  // Teclado: Esc salta, flechas avanzan y retroceden.
  useEffect(() => {
    if (k === null) return;
    const tecla = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.preventDefault(); cerrarTour('saltado'); }
      else if (e.key === 'ArrowRight') { e.preventDefault(); siguiente(); }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); atras(); }
    };
    addEventListener('keydown', tecla);
    return () => removeEventListener('keydown', tecla);
  }, [k]);

  if (k === null || !paso) return null;
  const ultimo = k === PASOS.length - 1;
  function siguiente() { const n = pasoTour.value; if (n === null) return; if (n >= PASOS.length - 1) cerrarTour('terminado'); else pasoTour.value = n + 1; }
  function atras() { const n = pasoTour.value; if (n) pasoTour.value = n - 1; }

  const r = caja.value;
  const M = 6;
  // La tarjeta va en la mitad de la pantalla contraria al elemento.
  const arriba = r ? r.top + r.height / 2 > innerHeight / 2 : false;
  return (
    <div class="tour" onClick={(e) => { if (e.target === e.currentTarget) e.stopPropagation(); }}>
      {r ? <div class="tour-foco" style={{ top: `${r.top - M}px`, left: `${r.left - M}px`, width: `${r.width + 2 * M}px`, height: `${r.height + 2 * M}px` }} />
        : <div class="tour-velo" />}
      <div class={`tour-tarjeta ${r ? (arriba ? 'arriba' : 'abajo') : 'centro'}`} role="dialog" aria-modal="true"
        aria-labelledby="tour-titulo" aria-describedby="tour-texto" tabIndex={-1} ref={tarjeta}>
        <p class="tour-paso" aria-live="polite">Paso {k + 1} de {PASOS.length}</p>
        <h2 id="tour-titulo">{paso.titulo}</h2>
        <p id="tour-texto">{paso.texto}</p>
        <div class="tour-puntos" aria-hidden="true">{PASOS.map((_, i) => <span class={i === k ? 'on' : ''} />)}</div>
        <div class="tour-botones">
          <button class="enlace" onClick={() => cerrarTour('saltado')}>Saltar</button>
          <span class="crece" />
          {k > 0 && <button class="boton secundario" onClick={atras}>Atrás</button>}
          <button class="boton" onClick={siguiente}>{ultimo ? 'Empezar' : 'Siguiente'}</button>
        </div>
      </div>
    </div>
  );
}
