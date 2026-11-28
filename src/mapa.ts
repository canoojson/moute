// Mapa (MapLibre + OpenFreeMap): capas de líneas, paradas, vehículos y la ruta elegida.
import { LngLatBounds, Map as MLMap, Marker, NavigationControl, setWorkerUrl, type FilterSpecification, type GeoJSONSource, type MapLayerMouseEvent, type MapMouseEvent } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import urlWorkerMapa from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';

// MapLibre 6 busca su worker junto a su propio módulo; con Vite hay que decirle dónde queda.
setWorkerUrl(urlWorkerMapa);
import { decodificarPolyline } from '../shared/datos.ts';
import type { Itinerario } from '../shared/raptor.ts';
import type { Datos } from './lib/datos';

type FC = GeoJSON.FeatureCollection;
const vacia = (): FC => ({ type: 'FeatureCollection', features: [] });
const oscuro = () => matchMedia('(prefers-color-scheme: dark)').matches;

export interface Mapa {
  m: MLMap;
  listo: Promise<void>;
  filtrar(ops: { emt: boolean; fgv: boolean; mb: boolean }): void;
  seleccionarLinea(linea: number | null, patrones?: number[]): void;
  marcarParada(parada: number | null): void;
  vehiculos(fc: FC): void;
  plan(it: Itinerario | null, pie?: Map<number, [number, number][]>, extremos?: { o: [number, number]; d: [number, number] }): void;
  encuadrar(puntos: [number, number][], relleno?: number): void;
  alPulsarParada(fn: (idx: number) => void): void;
  alPulsarVehiculo(fn: (props: Record<string, unknown>) => void): void;
  alElegirPunto(fn: ((lat: number, lon: number) => void) | null): void;
  miPosicion(lat: number, lon: number, precision: number): void;
}

/** Coordenadas [lon, lat] de un patrón (trazado si lo hay, paradas si no). */
export function geometriaPatron(d: Datos, p: number, desdePos = 0, hastaPos?: number): [number, number][] {
  const { tt, red } = d;
  const ini = tt.patParadasIni[p], fin = tt.patParadasIni[p + 1];
  const paradas = Array.from(tt.patParadas.subarray(ini, fin)).map((s) => red.paradas[s]);
  const a = paradas[desdePos], b = paradas[hastaPos ?? paradas.length - 1];
  const tz = tt.patTrazado[p];
  if (tz >= 0) {
    const pts = trazadoCache(d, tz);
    // Recorta el trazado entre los puntos más cercanos a la parada de subida y la de bajada.
    const cerca = (lat: number, lon: number, desde: number) => {
      let mejor = desde, md = Infinity;
      for (let i = desde; i < pts.length; i++) {
        const dd = (pts[i][0] - lat) ** 2 + (pts[i][1] - lon) ** 2;
        if (dd < md) { md = dd; mejor = i; }
      }
      return mejor;
    };
    const i0 = desdePos === 0 ? 0 : cerca(a.lat, a.lon, 0);
    const i1 = hastaPos === undefined ? pts.length - 1 : cerca(b.lat, b.lon, i0);
    const tramo = pts.slice(i0, i1 + 1).map(([la, lo]) => [lo, la] as [number, number]);
    if (tramo.length >= 2) return [[a.lon, a.lat], ...tramo, [b.lon, b.lat]];
  }
  return paradas.slice(desdePos, (hastaPos ?? paradas.length - 1) + 1).map((s) => [s.lon, s.lat]);
}

const cacheTz = new Map<number, [number, number][]>();
function trazadoCache(d: Datos, i: number) {
  let v = cacheTz.get(i);
  if (!v) { v = decodificarPolyline(d.red.trazados[i]); cacheTz.set(i, v); }
  return v;
}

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
      properties: { i, op: s.op, nombre: s.nombre, rail: s.op === 'fgv' ? 1 : 0, color: s.op === 'fgv' ? red.lineas[s.lineas[0]]?.color ?? '#f39200' : s.op === 'emt' ? '#e30613' : '#d4a900' },
      geometry: { type: 'Point', coordinates: [s.lon, s.lat] },
    })),
  };

  const listo = new Promise<void>((res) => {
    m.on('load', () => {
      const fondo = oscuro() ? '#1d1f24' : '#ffffff';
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
      m.addLayer({ id: 'paradas-bus', type: 'circle', source: 'paradas', filter: ['==', ['get', 'rail'], 0], minzoom: 13.5,
        paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 13.5, 2.2, 17, 6], 'circle-color': fondo, 'circle-stroke-color': ['get', 'color'], 'circle-stroke-width': ['interpolate', ['linear'], ['zoom'], 13.5, 1, 17, 2.5] } });
      m.addLayer({ id: 'paradas-rail', type: 'circle', source: 'paradas', filter: ['==', ['get', 'rail'], 1], minzoom: 10,
        paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 10, 2.5, 14, 5, 17, 8], 'circle-color': fondo, 'circle-stroke-color': ['get', 'color'], 'circle-stroke-width': ['interpolate', ['linear'], ['zoom'], 10, 1.5, 17, 3.5] } });
      m.addLayer({ id: 'paradas-rail-nombre', type: 'symbol', source: 'paradas', filter: ['==', ['get', 'rail'], 1], minzoom: 13,
        layout: { 'text-field': ['get', 'nombre'], 'text-size': 11, 'text-offset': [0, 1.1], 'text-anchor': 'top', 'text-optional': true, 'text-font': ['Noto Sans Regular'] },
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
        paint: { 'circle-radius': 10, 'circle-color': 'rgba(0,0,0,0)', 'circle-stroke-color': oscuro() ? '#fff' : '#111', 'circle-stroke-width': 3 } });
      m.addLayer({ id: 'vehiculos', type: 'circle', source: 'vehiculos',
        paint: {
          'circle-radius': ['interpolate', ['linear'], ['zoom'], 10, 5, 15, 11],
          'circle-color': ['case', ['==', ['get', 'estimado'], 1], fondo, ['get', 'color']],
          'circle-stroke-color': ['case', ['==', ['get', 'estimado'], 1], ['get', 'color'], '#ffffff'],
          'circle-stroke-width': ['case', ['==', ['get', 'estimado'], 1], 2.5, 2],
          'circle-opacity': ['case', ['==', ['get', 'estimado'], 1], 0.85, 1],
        } });
      m.addLayer({ id: 'vehiculos-txt', type: 'symbol', source: 'vehiculos', minzoom: 11.5,
        layout: { 'text-field': ['get', 'corto'], 'text-size': ['interpolate', ['linear'], ['zoom'], 11.5, 8, 15, 11], 'text-font': ['Noto Sans Bold'], 'text-allow-overlap': true },
        paint: { 'text-color': ['case', ['==', ['get', 'estimado'], 1], ['get', 'color'], ['get', 'texto']] } });

      for (const capa of ['paradas-bus', 'paradas-rail']) {
        m.on('click', capa, (e: MapLayerMouseEvent) => { if (alPunto) return; const f = e.features?.[0]; if (f) alParada(f.properties!.i as number); });
        m.on('mouseenter', capa, () => { m.getCanvas().style.cursor = 'pointer'; });
        m.on('mouseleave', capa, () => { m.getCanvas().style.cursor = ''; });
      }
      m.on('click', 'vehiculos', (e: MapLayerMouseEvent) => { if (alPunto) return; const f = e.features?.[0]; if (f) alVehiculo(f.properties as Record<string, unknown>); });
      m.on('click', (e: MapMouseEvent) => { if (alPunto) { const fn = alPunto; fn(e.lngLat.lat, e.lngLat.lng); } });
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
        m.setFilter('vehiculos', f);
        m.setFilter('vehiculos-txt', f);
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
