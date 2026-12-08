// Mapa (MapLibre + OpenFreeMap): capas de líneas, paradas, vehículos y la ruta elegida.
import { LngLatBounds, Map as MLMap, Marker, NavigationControl, setWorkerUrl, type ExpressionSpecification, type FilterSpecification, type GeoJSONSource, type MapMouseEvent } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import urlWorkerMapa from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';

// MapLibre 6 busca su worker junto a su propio módulo; con Vite hay que decirle dónde queda.
setWorkerUrl(urlWorkerMapa);
import type { Itinerario } from '../shared/raptor.ts';
import type { Datos } from './lib/datos';
import { geometriaPatron } from './lib/geometria';
import { dibujarIcono } from './lib/iconos';

type FC = GeoJSON.FeatureCollection;
const vacia = (): FC => ({ type: 'FeatureCollection', features: [] });
const oscuro = () => matchMedia('(prefers-color-scheme: dark)').matches;

export interface Mapa {
  m: MLMap;
  listo: Promise<void>;
  filtrar(ops: { emt: boolean; fgv: boolean; mb: boolean }): void;
  seleccionarLinea(linea: number | null, patrones?: number[]): void;
  /** Resalta solo un trozo de un patrón (del vehículo seguido hasta la parada). */
  resaltarTramo(patron: number, desde: number, hasta: number): void;
  marcarParada(parada: number | null): void;
  vehiculos(fc: FC): void;
  plan(it: Itinerario | null, pie?: Map<number, [number, number][]>, extremos?: { o: [number, number]; d: [number, number] }): void;
  encuadrar(puntos: [number, number][], relleno?: number): void;
  alPulsarParada(fn: (idx: number) => void): void;
  alPulsarVehiculo(fn: (props: Record<string, unknown>) => void): void;
  alElegirPunto(fn: ((lat: number, lon: number) => void) | null): void;
  miPosicion(lat: number, lon: number, precision: number): void;
}

export { geometriaPatron };

export function crearMapa(contenedor: HTMLElement, d: Datos): Mapa {
  const m = new MLMap({
    container: contenedor,
    style: `https://tiles.openfreemap.org/styles/${oscuro() ? 'dark' : 'positron'}`,
    center: [-0.3763, 39.4699],
    zoom: 12.2,
    attributionControl: { compact: true },
    maxBounds: [[-1.2, 38.9], [0.4, 40.1]],
  });
  m.addControl(new NavigationControl({ showCompass: false }), 'top-right');
  if (import.meta.env.DEV) (window as unknown as { __mapa: MLMap }).__mapa = m;

  let alParada: (i: number) => void = () => {};
  let alVehiculo: (p: Record<string, unknown>) => void = () => {};
  let alPunto: ((lat: number, lon: number) => void) | null = null;
  let miMarcador: Marker | null = null;
  let hayLinea = false, hayPlan = false;
  const opacidad = () => {
    m.setPaintProperty('lineas-bus', 'line-opacity', hayPlan ? 0.12 : hayLinea ? 0.15 : 0.55);
    m.setPaintProperty('lineas-rail', 'line-opacity', hayPlan ? 0.18 : hayLinea ? 0.25 : 0.95);
    m.setPaintProperty('lineas-rail-fondo', 'line-opacity', hayPlan || hayLinea ? 0 : 1);
  };

  // ---- datos estáticos en GeoJSON ----
  const { tt, red } = d;
  // Por línea, solo las variantes que añaden algún tramo entre paradas (en cualquier sentido) no dibujado ya.
  const lineasFC: FC = vacia();
  const porLinea = new Map<number, number[]>();
  for (let p = 0; p < tt.patLinea.length; p++) porLinea.set(tt.patLinea[p], [...(porLinea.get(tt.patLinea[p]) ?? []), p]);
  for (const [li, ps] of porLinea) {
    const tramos = new Set<string>();
    const largo = (p: number) => tt.patParadasIni[p + 1] - tt.patParadasIni[p];
    for (const p of ps.sort((a, b) => largo(b) - largo(a))) {
      let nuevo = false;
      for (let k = tt.patParadasIni[p]; k < tt.patParadasIni[p + 1] - 1; k++) {
        const a = tt.patParadas[k], b = tt.patParadas[k + 1];
        const clave = a < b ? `${a}-${b}` : `${b}-${a}`;
        if (!tramos.has(clave)) { tramos.add(clave); nuevo = true; }
      }
      if (!nuevo) continue;
      const l = red.lineas[li];
      lineasFC.features.push({
        type: 'Feature',
        properties: { linea: li, op: l.op, color: l.color, rail: l.op === 'fgv' ? 1 : 0, tram: l.tipo === 0 ? 1 : 0 },
        geometry: { type: 'LineString', coordinates: geometriaPatron(d, p) },
      });
    }
  }
  const paradasFC: FC = {
    type: 'FeatureCollection',
    features: red.paradas.map((s, i) => ({
      type: 'Feature', id: i,
      properties: {
        i, op: s.op, nombre: s.nombre, rail: s.op === 'fgv' ? 1 : 0,
        color: s.op === 'fgv' ? red.lineas[s.lineas[0]]?.color ?? '#f39200' : s.op === 'emt' ? '#e30613' : '#d4a900',
        // Icono: poste de autobús, o estación de tranvía (si todas sus líneas son de tranvía) o de metro.
        tipo: s.op !== 'fgv' ? 'bus' : s.lineas.every((l) => red.lineas[l].tipo === 0) ? 'tram' : 'metro',
      },
      geometry: { type: 'Point', coordinates: [s.lon, s.lat] },
    })),
  };

  const listo = new Promise<void>((res) => {
    const fondo = oscuro() ? '#1d1f24' : '#ffffff';
    // Iconos de vehículos y paradas: se dibujan la primera vez que el mapa los necesita.
    m.on('styleimagemissing', (e: { id: string }) => {
      if (m.hasImage(e.id)) return;
      const ico = dibujarIcono(e.id, fondo);
      if (ico) m.addImage(e.id, ico.img, { pixelRatio: ico.pixelRatio });
    });
    m.on('load', () => {
      m.addSource('lineas', { type: 'geojson', data: lineasFC });
      m.addSource('paradas', { type: 'geojson', data: paradasFC });
      m.addSource('sel', { type: 'geojson', data: vacia() });
      m.addSource('vehiculos', { type: 'geojson', data: vacia() });
      m.addSource('plan', { type: 'geojson', data: vacia() });
      m.addSource('parada-sel', { type: 'geojson', data: vacia() });

      m.addLayer({ id: 'lineas-bus', type: 'line', source: 'lineas', filter: ['==', ['get', 'rail'], 0],
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: { 'line-color': ['get', 'color'], 'line-width': ['interpolate', ['linear'], ['zoom'], 10, 0.6, 14, 2, 17, 4], 'line-opacity': 0.55 } });
      m.addLayer({ id: 'lineas-rail-fondo', type: 'line', source: 'lineas', filter: ['==', ['get', 'rail'], 1],
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: { 'line-color': fondo, 'line-width': ['interpolate', ['linear'], ['zoom'], 10, 3, 14, 6, 17, 10] } });
      m.addLayer({ id: 'lineas-rail', type: 'line', source: 'lineas', filter: ['==', ['get', 'rail'], 1],
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: { 'line-color': ['get', 'color'], 'line-width': ['interpolate', ['linear'], ['zoom'], 10, 1.8, 14, 4, 17, 7], 'line-opacity': 0.95 } });
      m.addLayer({ id: 'sel-fondo', type: 'line', source: 'sel', layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: { 'line-color': fondo, 'line-width': ['interpolate', ['linear'], ['zoom'], 10, 5, 16, 12] } });
      m.addLayer({ id: 'sel', type: 'line', source: 'sel', layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: { 'line-color': ['get', 'color'], 'line-width': ['interpolate', ['linear'], ['zoom'], 10, 3, 16, 7] } });
      // Paradas con icono (poste de bus o estación), más grandes que los antiguos círculos para pulsarlas bien.
      const iconoParada: ExpressionSpecification = ['concat', 'p:', ['get', 'tipo'], ':', ['get', 'color']];
      m.addLayer({ id: 'paradas-bus', type: 'symbol', source: 'paradas', filter: ['==', ['get', 'rail'], 0], minzoom: 14,
        layout: { 'icon-image': iconoParada, 'icon-size': ['interpolate', ['linear'], ['zoom'], 14, 0.72, 16, 1, 18, 1.2], 'icon-allow-overlap': true, 'icon-ignore-placement': true } });
      m.addLayer({ id: 'paradas-rail', type: 'symbol', source: 'paradas', filter: ['==', ['get', 'rail'], 1], minzoom: 10,
        layout: { 'icon-image': iconoParada, 'icon-size': ['interpolate', ['linear'], ['zoom'], 10, 0.5, 12, 0.75, 14, 1.05, 16, 1.3, 18, 1.45], 'icon-allow-overlap': true, 'icon-ignore-placement': true } });
      m.addLayer({ id: 'paradas-rail-nombre', type: 'symbol', source: 'paradas', filter: ['==', ['get', 'rail'], 1], minzoom: 13,
        layout: { 'text-field': ['get', 'nombre'], 'text-size': 11, 'text-offset': [0, 1.35], 'text-anchor': 'top', 'text-optional': true, 'text-font': ['Noto Sans Regular'] },
        paint: { 'text-color': oscuro() ? '#e8e8e8' : '#333', 'text-halo-color': fondo, 'text-halo-width': 1.4 } });
      m.addLayer({ id: 'plan-pie', type: 'line', source: 'plan', filter: ['==', ['get', 'pie'], 1], layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': oscuro() ? '#cfd3da' : '#555b66', 'line-width': 3.5, 'line-dasharray': [0.1, 1.8] } });
      m.addLayer({ id: 'plan-veh-fondo', type: 'line', source: 'plan', filter: ['==', ['get', 'pie'], 0], layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': fondo, 'line-width': 10 } });
      m.addLayer({ id: 'plan-veh', type: 'line', source: 'plan', filter: ['==', ['get', 'pie'], 0], layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': ['get', 'color'], 'line-width': 6 } });
      m.addLayer({ id: 'plan-puntos', type: 'circle', source: 'plan', filter: ['==', ['geometry-type'], 'Point'],
        paint: { 'circle-radius': ['match', ['get', 'tipo'], 'extremo', 8, 5], 'circle-color': ['match', ['get', 'tipo'], 'extremo', ['get', 'color'], fondo], 'circle-stroke-color': ['get', 'color'], 'circle-stroke-width': 3 } });
      m.addLayer({ id: 'parada-sel', type: 'circle', source: 'parada-sel',
        paint: { 'circle-radius': 17, 'circle-color': 'rgba(0,0,0,0)', 'circle-stroke-color': oscuro() ? '#fff' : '#111', 'circle-stroke-width': 3 } });
      // Vehículos: píldora con pictograma (autobús, tranvía o metro) y número de línea; ver lib/iconos.ts.
      m.addLayer({ id: 'vehiculos', type: 'symbol', source: 'vehiculos',
        layout: {
          'icon-image': ['concat', 'v:', ['get', 'tipo'], ':',
            ['case', ['==', ['get', 'ajustado'], 1], 'a', ['==', ['get', 'estimado'], 1], 'e', 'r'], ':',
            ['get', 'color'], ':', ['get', 'texto'], ':', ['get', 'corto']],
          'icon-size': ['interpolate', ['linear'], ['zoom'], 10, 0.55, 12, 0.7, 14, 0.9, 16, 1],
          'icon-allow-overlap': true, 'icon-ignore-placement': true,
          // Encima, los de GPS; debajo, los estimados.
          'symbol-sort-key': ['+', ['get', 'estimado'], ['get', 'ajustado']],
        } });

      // Pulsar: se busca la parada o el vehículo más cercano en un margen generoso alrededor del dedo.
      const CAPAS_PULSABLES = ['vehiculos', 'paradas-rail', 'paradas-bus'];
      const masCercano = (p: { x: number; y: number }, margen: number) => {
        const capas = CAPAS_PULSABLES.filter((c) => m.getLayer(c));
        const fs = m.queryRenderedFeatures([[p.x - margen, p.y - margen], [p.x + margen, p.y + margen]], { layers: capas });
        let mejor: (typeof fs)[number] | null = null, dMejor = Infinity;
        for (const f of fs) {
          if (f.geometry.type !== 'Point') continue;
          const q = m.project(f.geometry.coordinates as [number, number]);
          const dist = Math.hypot(q.x - p.x, q.y - p.y) - (f.layer.id === 'vehiculos' ? 4 : 0); // a igualdad, el vehículo
          if (dist < dMejor) { dMejor = dist; mejor = f; }
        }
        return mejor;
      };
      m.on('click', (e: MapMouseEvent) => {
        if (alPunto) { const fn = alPunto; fn(e.lngLat.lat, e.lngLat.lng); return; }
        const f = masCercano(e.point, 22);
        if (!f) return;
        if (f.layer.id === 'vehiculos') alVehiculo(f.properties as Record<string, unknown>);
        else alParada(f.properties!.i as number);
      });
      m.on('mousemove', (e: MapMouseEvent) => {
        if (alPunto) return;
        m.getCanvas().style.cursor = masCercano(e.point, 10) ? 'pointer' : '';
      });
      res();
    });
  });

  const fuente = (id: string) => m.getSource(id) as GeoJSONSource | undefined;

  return {
    m, listo,
    filtrar(ops) {
      const activos = (Object.keys(ops) as (keyof typeof ops)[]).filter((k) => ops[k]);
      const f: FilterSpecification = ['in', ['get', 'op'], ['literal', activos]];
      listo.then(() => {
        m.setFilter('lineas-bus', ['all', ['==', ['get', 'rail'], 0], f]);
        m.setFilter('lineas-rail', ['all', ['==', ['get', 'rail'], 1], f]);
        m.setFilter('lineas-rail-fondo', ['all', ['==', ['get', 'rail'], 1], f]);
        m.setFilter('paradas-bus', ['all', ['==', ['get', 'rail'], 0], f]);
        m.setFilter('paradas-rail', ['all', ['==', ['get', 'rail'], 1], f]);
        m.setFilter('paradas-rail-nombre', ['all', ['==', ['get', 'rail'], 1], f]);
        // El vehículo que se sigue desde una parada se ve aunque su operadora esté oculta.
        m.setFilter('vehiculos', ['any', ['==', ['get', 'op'], 'seguido'], f]);
      });
    },
    seleccionarLinea(linea, patrones) {
      listo.then(() => {
        const fc = vacia();
        if (linea !== null) {
          const l = red.lineas[linea];
          const ps = patrones ?? [...Array(tt.patLinea.length).keys()].filter((p) => tt.patLinea[p] === linea);
          for (const p of ps) fc.features.push({ type: 'Feature', properties: { color: l.color }, geometry: { type: 'LineString', coordinates: geometriaPatron(d, p) } });
        }
        fuente('sel')?.setData(fc);
        hayLinea = linea !== null;
        opacidad();
      });
    },
    resaltarTramo(p, desde, hasta) {
      listo.then(() => {
        const l = red.lineas[tt.patLinea[p]];
        const fc = vacia();
        if (hasta > desde) fc.features.push({ type: 'Feature', properties: { color: l.color }, geometry: { type: 'LineString', coordinates: geometriaPatron(d, p, desde, hasta) } });
        fuente('sel')?.setData(fc);
        hayLinea = true;
        opacidad();
      });
    },
    marcarParada(i) {
      listo.then(() => {
        const fc = vacia();
        if (i !== null) fc.features.push({ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: [red.paradas[i].lon, red.paradas[i].lat] } });
        fuente('parada-sel')?.setData(fc);
      });
    },
    vehiculos(fc) { listo.then(() => fuente('vehiculos')?.setData(fc)); },
    plan(it, pie, extremos) {
      listo.then(() => {
        const fc = vacia();
        if (it) {
          it.tramos.forEach((t, k) => {
            if (t.tipo === 'vehiculo') {
              const l = red.lineas[t.linea];
              fc.features.push({ type: 'Feature', properties: { pie: 0, color: l.color }, geometry: { type: 'LineString', coordinates: geometriaPatron(d, t.patron, t.posSube, t.posBaja) } });
              for (const s of [t.desde, t.hasta]) fc.features.push({ type: 'Feature', properties: { tipo: 'parada', color: l.color }, geometry: { type: 'Point', coordinates: [red.paradas[s].lon, red.paradas[s].lat] } });
            } else {
              const a = t.desde !== null ? [red.paradas[t.desde].lon, red.paradas[t.desde].lat] : extremos ? [extremos.o[1], extremos.o[0]] : null;
              const b = t.hasta !== null ? [red.paradas[t.hasta].lon, red.paradas[t.hasta].lat] : extremos ? [extremos.d[1], extremos.d[0]] : null;
              const real = pie?.get(k);
              const coords = real ? real.map(([la, lo]) => [lo, la]) : a && b ? [a, b] : null;
              if (coords) fc.features.push({ type: 'Feature', properties: { pie: 1 }, geometry: { type: 'LineString', coordinates: coords } });
            }
          });
          if (extremos) {
            fc.features.push({ type: 'Feature', properties: { tipo: 'extremo', color: '#2f9e6b' }, geometry: { type: 'Point', coordinates: [extremos.o[1], extremos.o[0]] } });
            fc.features.push({ type: 'Feature', properties: { tipo: 'extremo', color: '#d6336c' }, geometry: { type: 'Point', coordinates: [extremos.d[1], extremos.d[0]] } });
          }
        }
        fuente('plan')?.setData(fc);
        hayPlan = !!it;
        opacidad();
      });
    },
    encuadrar(puntos, relleno = 60) {
      if (!puntos.length) return;
      const b = new LngLatBounds(puntos[0], puntos[0]);
      for (const p of puntos) b.extend(p);
      const abajo = Math.min(window.innerHeight * 0.55, 480);
      const ancho = window.innerWidth >= 900;
      m.fitBounds(b, { padding: ancho ? { top: relleno, bottom: relleno, left: 440, right: relleno } : { top: relleno + 40, bottom: abajo, left: 30, right: 30 }, maxZoom: 16, duration: 600 });
    },
    alPulsarParada(fn) { alParada = fn; },
    alPulsarVehiculo(fn) { alVehiculo = fn; },
    alElegirPunto(fn) { alPunto = fn; m.getCanvas().style.cursor = fn ? 'crosshair' : ''; },
    miPosicion(lat, lon) {
      if (!miMarcador) {
        const el = document.createElement('div');
        el.className = 'yo';
        miMarcador = new Marker({ element: el }).setLngLat([lon, lat]).addTo(m);
      } else miMarcador.setLngLat([lon, lat]);
    },
  };
}
