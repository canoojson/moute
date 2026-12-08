import { effect, signal, useSignal, useSignalEffect } from '@preact/signals';
import { useEffect, useRef } from 'preact/hooks';
import { OPERADORES } from '../shared/datos.ts';
import { Cargando } from './componentes';
import { almacen, alternarFiltro } from './lib/almacen';
import { avisos, refrescarAvisos } from './lib/api';
import { datos, errorDatos, iniciarDatos, paradasPatron } from './lib/datos';
import { posicion } from './lib/geo';
import { ir, ruta } from './lib/ruta';
import { controlarVehiculos } from './lib/vehiculos';
import { crearMapa, type Mapa } from './mapa';
import { Avisos } from './views/Avisos';
import { Buscador } from './views/Buscador';
import { Info } from './views/Info';
import { Inicio } from './views/Inicio';
import { LineaVista } from './views/Linea';
import { ParadaVista } from './views/Parada';
import { Planificador } from './views/Planificador';
import { ElegirSitio } from './views/ElegirSitio';
import { cadaVisible } from './lib/visible';
import { abrirTour, pasoTour, tocaTour } from './lib/tour';
import { Tour } from './views/Tour';

export const mapa = signal<Mapa | null>(null);
/** Altura de la hoja inferior en móvil: 0 recogida, 1 media, 2 completa. */
export const hoja = signal<0 | 1 | 2>(1);

iniciarDatos();
refrescarAvisos();
cadaVisible(refrescarAvisos, 120_000);

export function App() {
  const ref = useRef<HTMLDivElement>(null);
  const buscando = useSignal(false);

  // Crea el mapa cuando hay datos.
  useSignalEffect(() => {
    const d = datos.value;
    if (!d || mapa.peek() || !ref.current) return;
    const m = crearMapa(ref.current, d);
    m.alPulsarParada((i) => ir(`parada/${d.red.paradas[i].id}`));
    m.alPulsarVehiculo((p) => {
      // En la ficha de una parada, tocar un vehículo que pasa por ella lo sigue (solo se ve ese).
      const r = ruta.peek(), i = r.vista === 'parada' && r.id ? d.paradaIdx.get(r.id) : undefined;
      if (i !== undefined && typeof p.viaje === 'number' && !r.params.has('viaje') && paradasPatron(d, d.tt.viajePatron[p.viaje]).includes(i)) {
        ir(`parada/${r.id}?viaje=${p.viaje}`);
        return;
      }
      if (typeof p.linea === 'number') ir(`linea/${d.red.lineas[p.linea].id}`);
    });
    m.filtrar(almacen.peek().filtros);
    mapa.value = m;
    controlarVehiculos(d, m);
  });

  useEffect(() => effect(() => { const m = mapa.value; if (m) m.filtrar(almacen.value.filtros); }), []);
  // Primera visita: se ofrece el tour en la pantalla de inicio, cuando ya se ve la app.
  useEffect(() => effect(() => {
    if (datos.value && ruta.value.vista === 'inicio' && pasoTour.peek() === null && tocaTour()) setTimeout(() => { if (tocaTour() && ruta.peek().vista === 'inicio') abrirTour(); }, 600);
  }), []);
  useEffect(() => effect(() => { const m = mapa.value, p = posicion.value; if (m && p) m.miPosicion(p.lat, p.lon, p.precision); }), []);
  // Al cambiar de vista, la hoja vuelve a media altura.
  useEffect(() => effect(() => { void ruta.value.vista; void ruta.value.id; hoja.value = 1; }), []);

  const r = ruta.value;
  const d = datos.value;
  const nCortes = avisos.value.filter((a) => a.gravedad === 'corte').length;

  let vista;
  if (errorDatos.value) vista = <p class="error">No se han podido cargar los horarios: {errorDatos.value}. Comprueba la conexión y recarga.</p>;
  else if (!d) vista = <Cargando texto="Cargando horarios de EMT, Metrovalencia y MetroBus…" />;
  else if (r.vista === 'parada') vista = <ParadaVista key={r.id} id={r.id!} />;
  else if (r.vista === 'linea') vista = <LineaVista key={r.id} id={r.id!} />;
  else if (r.vista === 'ir') {
    const g = r.params.get('guardar');
    vista = g === 'casa' || g === 'trabajo' ? <ElegirSitio key={g} etiqueta={g} /> : <Planificador />;
  }
  else if (r.vista === 'avisos') vista = <Avisos />;
  else if (r.vista === 'info') vista = <Info />;
  else vista = <Inicio />;

  return (
    <div class="app">
      <div class="mapa" ref={ref} />
      <header class="barra">
        <a class="logo" href="#/" aria-label="Inicio">
          <svg viewBox="0 0 32 32" width="28" height="28" aria-hidden="true"><rect width="32" height="32" rx="9" fill="#d6336c" /><path d="M8 22V10l8 7 8-7v12" stroke="#fff" stroke-width="3.2" fill="none" stroke-linecap="round" stroke-linejoin="round" /></svg>
        </a>
        <button class="busqueda-falsa" onClick={() => { buscando.value = true; }}>
          <span>🔍</span> Parada, línea, lugar o dirección…
        </button>
        <a class={`campana ${nCortes ? 'hay' : ''}`} href="#/avisos" aria-label={`Avisos (${avisos.value.length})`}>
          ⚠<span>{avisos.value.length || ''}</span>
        </a>
      </header>
      {d && (
        <div class="filtros-mapa" role="group" aria-label="Mostrar en el mapa">
          {(['emt', 'fgv', 'mb'] as const).map((op) => (
            <button class={`filtro op-${op} ${almacen.value.filtros[op] ? 'on' : ''}`} aria-pressed={almacen.value.filtros[op]}
              onClick={() => alternarFiltro(op)}>
              {OPERADORES[op].corto}
            </button>
          ))}
        </div>
      )}
      <aside class={`panel h${hoja.value}`}>
        <div class="asa" onPointerDown={arrastrar} onClick={() => { hoja.value = hoja.value === 2 ? 0 : ((hoja.value + 1) as 1 | 2); }} aria-label="Cambiar tamaño del panel" role="button" />
        <div class="panel-contenido">{vista}</div>
      </aside>
      {buscando.value && d && <Buscador cerrar={() => { buscando.value = false; }} />}
      {d && <Tour />}
    </div>
  );
}

/** Arrastre vertical de la hoja en móvil. */
function arrastrar(e: PointerEvent) {
  const y0 = e.clientY;
  const h0 = hoja.value;
  let movido = false;
  const mover = (ev: PointerEvent) => {
    const dy = ev.clientY - y0;
    if (Math.abs(dy) < 25) return;
    movido = true;
    hoja.value = (dy < 0 ? Math.min(2, h0 + (dy < -180 ? 2 : 1)) : Math.max(0, h0 - (dy > 180 ? 2 : 1))) as 0 | 1 | 2;
  };
  const fin = (ev: Event) => {
    removeEventListener('pointermove', mover);
    removeEventListener('pointerup', fin);
    if (movido) ev.stopPropagation();
  };
  addEventListener('pointermove', mover);
  addEventListener('pointerup', fin);
}
