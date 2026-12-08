// Decide qué vehículos se ven en el mapa según la vista, y mezcla posiciones reales con estimadas.
import { computed, effect, signal } from '@preact/signals';
import { ahoraMadrid } from '../../shared/datos.ts';
import type { VehiculoRT } from '../../shared/tiempo-real.ts';
import { emparejar, normLinea } from '../../shared/tiempo-real.ts';
import { paradasParaAjustar, retrasosPorViaje, turnoCobertura } from './ajuste';
import type { Mapa } from '../mapa';
import { almacen } from './almacen';
import { llegadasEnLotes, vehiculosEmt, vehiculosMb } from './api';
import type { Datos } from './datos';
import { sentidosLinea } from './datos';
import { posicionViaje, type PosicionViaje } from './estimadas';
import { calcularCapa, propsVehiculo } from './capa-vehiculos';
import { ruta } from './ruta';
import { cadaVisible, visible } from './visible';

/** Líneas de la ruta que se está viendo en el planificador (si hay). */
export const lineasPlan = signal<number[] | null>(null);
/** Cuántos vehículos hay en directo / estimados de la línea abierta (para la ficha). */
export const resumenVehiculos = signal<{ directo: number; estimados: number; ajustados: number } | null>(null);

/**
 * Vehículo que se está siguiendo desde la ficha de una parada (el que el usuario quiere coger).
 * Mientras hay uno, el mapa solo muestra ese. `retraso` sale del panel de la parada (null si no hay directo)
 * y `gps` de la propia llegada, si la operadora la manda con posición (MetroBus).
 */
export const seguimiento = signal<{ viaje: number; retraso: number | null; gps: { lat: number; lon: number } | null } | null>(null);
const viajeSeguido = computed(() => seguimiento.value?.viaje ?? null);
/** Dónde está el vehículo seguido y de dónde sale esa posición (se recalcula cada segundo). */
export const estadoSeguido = signal<(PosicionViaje & { fuente: 'gps' | 'ajustada' | 'horario' }) | null>(null);

/** Cada cuánto se refrescan vehículos EMT/MetroBus y cada cuánto se vuelven a leer los paneles para ajustar. */
export const REFRESCO_MS = 20000;
export const AJUSTE_MS = 40000;
/** Vista general: paradas de control por turno (además de las estaciones clave del metro). */
const COBERTURA_POR_TURNO = 50;
/** Cuánto vale un retraso leído en un panel (la vista general recorre la red por turnos de ~10 min). */
const RETRASO_VALIDO_MS = 12 * 60000;
/** Cuánto vale una posición GPS de MetroBus que venía en un panel. */
const GPS_PANEL_MS = 2 * 60000;

export function controlarVehiculos(d: Datos, mapa: Mapa) {
  let emt: VehiculoRT[] = [];
  let emtHora = 0;
  const mb = new Map<number, VehiculoRT[]>(); // línea -> vehículos
  let arrancado = false;
  // Retrasos por viaje sacados de los paneles de llegadas (para ajustar las posiciones estimadas).
  let retrasos = new Map<number, number>();
  // Retrasos leídos en los paneles, con la hora de lectura (se acumulan entre turnos).
  let memoria = new Map<number, { ret: number; t: number }>();
  // GPS de MetroBus que vienen dentro de los paneles: línea → vehículo → posición y hora.
  let gpsPanel = new Map<number, Map<string, { v: VehiculoRT; t: number }>>();
  let ajusteClave = '', ajusteHora = 0;
  // Líneas que anuncia el panel de la parada abierta.
  let lineasPanel: { parada: number; lineas: number[] } = { parada: -1, lineas: [] };
  let generalAntes = false;

  const lineasObjetivo = (): { lineas: Set<number>; general: boolean } => {
    const r = ruta.value;
    const vs = viajeSeguido.value;
    if (vs !== null) return { lineas: new Set([d.tt.patLinea[d.tt.viajePatron[vs]]]), general: false };
    if (r.vista === 'linea' && r.id) {
      const i = d.lineaIdx.get(r.id);
      return { lineas: new Set(i !== undefined ? [i] : []), general: false };
    }
    if (r.vista === 'ir' && lineasPlan.value) return { lineas: new Set(lineasPlan.value), general: false };
    if (r.vista === 'parada' && r.id) {
      const i = d.paradaIdx.get(r.id);
      // Sus líneas y las que anuncie su panel aunque no figuren en su horario (desvíos).
      return { lineas: new Set(i !== undefined ? [...d.red.paradas[i].lineas, ...(lineasPanel.parada === i ? lineasPanel.lineas : [])] : []), general: false };
    }
    // Vista general: todas las líneas. Los buses EMT con GPS van en directo; el resto (metro, tranvía,
    // EMT sin GPS y MetroBus) se estiman con el horario, para que se vean todos los vehículos a la vez.
    return { lineas: new Set(d.red.lineas.map((_, i) => i)), general: true };
  };

  async function refrescarRT() {
    if (!visible.value) return; // en segundo plano no se pide nada
    const { lineas, general } = lineasObjetivo();
    const f = almacen.value.filtros;
    const quiereEmt = f.emt && (general || [...lineas].some((l) => d.red.lineas[l].op === 'emt'));
    if (quiereEmt && Date.now() - emtHora > 12000) {
      try { emt = (await vehiculosEmt()).vehiculos; emtHora = Date.now(); } catch { /* sin conexión: estimadas */ }
    }
    if (f.mb && !general) {
      await Promise.all([...lineas].filter((l) => d.red.lineas[l].op === 'mb').slice(0, 4).map(async (l) => {
        const s = sentidosLinea(d, l);
        // Hasta 8 paradas repartidas por los dos sentidos principales.
        const cods: string[] = [];
        for (const sen of s.slice(0, 2)) {
          const n = sen.paradas.length;
          for (let k = 0; k < 4; k++) cods.push(d.red.paradas[sen.paradas[Math.min(n - 2, Math.floor(((k + 0.5) * (n - 1)) / 4))]].cod);
        }
        try { mb.set(l, (await vehiculosMb(d.red.lineas[l].corto, [...new Set(cods)])).vehiculos); } catch { /* estimadas */ }
      }));
    }
    await refrescarAjuste(lineas, general);
    pintar();
  }

  /** Lee los paneles de unas cuantas paradas de las líneas que se ven estimadas y calcula su retraso. */
  async function refrescarAjuste(lineas: Set<number>, general: boolean) {
    const f = almacen.value.filtros;
    // También las líneas con GPS: sus buses sin GPS se estiman y conviene ajustarlos.
    const estimadas = [...lineas].filter((li) => f[d.red.lineas[li].op]);
    if (!estimadas.length) { retrasos = new Map(); return; }
    let paradas: number[];
    if (general) {
      // Toda la red: las estaciones clave del metro siempre, y el resto de paradas de control por turnos.
      const metro = f.fgv ? paradasParaAjustar(d, estimadas.filter((li) => d.red.lineas[li].op === 'fgv'), true) : [];
      const ops = new Set((['emt', 'mb', 'fgv'] as const).filter((o) => f[o]));
      paradas = [...metro, ...turnoCobertura(d, Date.now(), AJUSTE_MS, COBERTURA_POR_TURNO, ops)];
    } else paradas = paradasParaAjustar(d, estimadas, general);
    // En la ficha de una parada, su propio panel va primero (el servidor ya lo tiene en caché): así el bus que
    // está llegando se ve justo donde dice el panel.
    const r = ruta.value;
    const propia = r.vista === 'parada' && r.id ? d.paradaIdx.get(r.id) : undefined;
    if (propia !== undefined) paradas = [propia, ...paradas.filter((x) => x !== propia)];
    const clave = paradas.join(',');
    if (clave === ajusteClave && Date.now() - ajusteHora < AJUSTE_MS) return;
    ajusteClave = clave; ajusteHora = Date.now();
    const { dia, seg } = ahoraMadrid();
    const resp = await llegadasEnLotes(paradas.map((i) => d.red.paradas[i]));
    const ahora = Date.now();
    const listas = resp.map((r, k) => (r.error ? [] : emparejar(d.red, d.tt, paradas[k], r.llegadas, dia, seg, { amplio: true }).emparejadas));
    // Retrasos: lo nuevo sustituye a lo viejo; lo que no se ha vuelto a leer vale un rato.
    for (const [v, ret] of retrasosPorViaje(listas)) memoria.set(v, { ret, t: ahora });
    for (const [v, x] of memoria) if (ahora - x.t > RETRASO_VALIDO_MS) memoria.delete(v);
    retrasos = new Map([...memoria].map(([v, x]) => [v, x.ret]));
    // GPS de MetroBus incluidos en los paneles.
    for (const lista of listas) for (const e of lista) {
      const ll = e.llegada;
      if (e.linea === null || d.red.lineas[e.linea].op !== 'mb' || ll.lat === undefined || ll.lon === undefined || !ll.vehiculo) continue;
      let m = gpsPanel.get(e.linea);
      if (!m) gpsPanel.set(e.linea, (m = new Map()));
      m.set(ll.vehiculo, { v: { op: 'mb', id: ll.vehiculo, linea: ll.linea, lat: ll.lat, lon: ll.lon, destino: ll.destino, ts: null }, t: ahora });
    }
    if (propia !== undefined && listas.length) lineasPanel = { parada: propia, lineas: [...new Set(listas[0].map((e) => e.linea).filter((l): l is number => l !== null))] };
  }


  /** GPS de MetroBus: los pedidos por línea y los que venían en los paneles (sin repetir vehículo). */
  function mbConPaneles(): Map<number, VehiculoRT[]> {
    const out = new Map<number, VehiculoRT[]>();
    const ahora = Date.now();
    for (const [li, m] of gpsPanel) {
      for (const [id, x] of m) if (ahora - x.t > GPS_PANEL_MS) m.delete(id);
      const ids = new Set((mb.get(li) ?? []).map((v) => v.id));
      out.set(li, [...(mb.get(li) ?? []), ...[...m.values()].filter((x) => !ids.has(x.v.id)).map((x) => x.v)]);
    }
    for (const [li, vs] of mb) if (!out.has(li)) out.set(li, vs);
    return out;
  }

  function pintar() {
    const { lineas, general } = lineasObjetivo();
    const f = almacen.value.filtros;
    // Siguiendo un vehículo: solo ese, aunque su operadora esté oculta en los filtros.
    const seg = seguimiento.value;
    if (seg) {
      const li = d.tt.patLinea[d.tt.viajePatron[seg.viaje]];
      const ret = seg.retraso ?? retrasos.get(seg.viaje) ?? null;
      const pos = posicionViaje(d, seg.viaje, ret ?? 0);
      let fuente: 'gps' | 'ajustada' | 'horario' = ret !== null ? 'ajustada' : 'horario';
      if (pos.estado === 'en-ruta') {
        // El mismo emparejado GPS ↔ horario que en el mapa normal: si su GPS es uno de los de la línea, va ahí.
        const rs = new Map(retrasos);
        if (ret !== null) rs.set(seg.viaje, ret);
        const mbLinea = mbConPaneles();
        if (seg.gps) mbLinea.set(li, [...(mb.get(li) ?? []), { op: 'mb', id: 'llegada', linea: d.red.lineas[li].corto, lat: seg.gps.lat, lon: seg.gps.lon, ts: null }]);
        const capa = calcularCapa(d, { lineas: new Set([li]), general: false, filtros: { emt: true, fgv: true, mb: true }, emt, mb: mbLinea, retrasos: rs });
        const id = capa.gpsDeViaje.get(seg.viaje);
        const g = id ? capa.gps.find((x) => x.id === id) : undefined;
        if (g) { pos.lat = g.lat; pos.lon = g.lon; fuente = 'gps'; }
      }
      estadoSeguido.value = { ...pos, fuente };
      const p = propsVehiculo(d, li, fuente !== 'gps', fuente === 'ajustada');
      mapa.vehiculos({ type: 'FeatureCollection', features: [{ type: 'Feature', properties: { ...p, op: 'seguido', viaje: seg.viaje }, geometry: { type: 'Point', coordinates: [pos.lon, pos.lat] } }] });
      resumenVehiculos.value = null;
      return;
    }
    estadoSeguido.value = null;
    const capa = calcularCapa(d, { lineas, general, filtros: f, emt, mb: mbConPaneles(), retrasos });
    mapa.vehiculos({ type: 'FeatureCollection', features: capa.feats });
    resumenVehiculos.value = general ? null : { directo: capa.directo, estimados: capa.estimados, ajustados: capa.ajustados };
  }


  effect(() => {
    void ruta.value; void lineasPlan.value; void almacen.value.filtros; void viajeSeguido.value;
    mb.clear();
    // Al cambiar de vista se empieza de cero, salvo en la general, que acumula turnos.
    if (lineasObjetivo().general !== generalAntes || !generalAntes) { memoria = new Map(); gpsPanel = new Map(); }
    generalAntes = lineasObjetivo().general;
    retrasos = new Map([...memoria].map(([v, x]) => [v, x.ret])); ajusteClave = '';
    pintar();
    refrescarRT();
  });
  if (!arrancado) {
    arrancado = true;
    cadaVisible(refrescarRT, REFRESCO_MS);
    // Las estimadas se recalculan en el móvil (sin peticiones): cada segundo se mueven con fluidez.
    cadaVisible(pintar, 1000);
  }
}
