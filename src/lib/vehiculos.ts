// Decide qué vehículos se ven en el mapa según la vista, y mezcla posiciones reales con estimadas.
import { effect, signal } from '@preact/signals';
import { ahoraMadrid } from '../../shared/datos.ts';
import type { VehiculoRT } from '../../shared/tiempo-real.ts';
import { emparejar, normLinea } from '../../shared/tiempo-real.ts';
import { paradasParaAjustar, retrasosPorViaje } from './ajuste';
import type { Mapa } from '../mapa';
import { almacen } from './almacen';
import { llegadas, vehiculosEmt, vehiculosMb } from './api';
import type { Datos } from './datos';
import { sentidosLinea } from './datos';
import { vehiculosEstimados } from './estimadas';
import { ruta } from './ruta';

/** Líneas de la ruta que se está viendo en el planificador (si hay). */
export const lineasPlan = signal<number[] | null>(null);
/** Cuántos vehículos hay en directo / estimados de la línea abierta (para la ficha). */
export const resumenVehiculos = signal<{ directo: number; estimados: number; ajustados: number } | null>(null);

export function controlarVehiculos(d: Datos, mapa: Mapa) {
  let emt: VehiculoRT[] = [];
  let emtHora = 0;
  const mb = new Map<number, VehiculoRT[]>(); // línea -> vehículos
  let temporizador: ReturnType<typeof setInterval> | null = null;
  // Retrasos por viaje sacados de los paneles de llegadas (para ajustar las posiciones estimadas).
  let retrasos = new Map<number, number>();
  let ajusteClave = '', ajusteHora = 0;

  const lineasObjetivo = (): { lineas: Set<number>; general: boolean } => {
    const r = ruta.value;
    if (r.vista === 'linea' && r.id) {
      const i = d.lineaIdx.get(r.id);
      return { lineas: new Set(i !== undefined ? [i] : []), general: false };
    }
    if (r.vista === 'ir' && lineasPlan.value) return { lineas: new Set(lineasPlan.value), general: false };
    if (r.vista === 'parada' && r.id) {
      const i = d.paradaIdx.get(r.id);
      return { lineas: new Set(i !== undefined ? d.red.paradas[i].lineas : []), general: false };
    }
    // Vista general: todos los buses EMT con GPS y los metros/tranvías estimados.
    return { lineas: new Set(d.red.lineas.map((l, i) => (l.op === 'fgv' ? i : -1)).filter((i) => i >= 0)), general: true };
  };

  async function refrescarRT() {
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
    const porCorto = new Set(emt.map((v) => normLinea(v.linea)));
    const estimadas = [...lineas].filter((li) => {
      const l = d.red.lineas[li];
      if (!f[l.op]) return false;
      if (l.op === 'emt') return !porCorto.has(normLinea(l.corto));
      if (l.op === 'mb') return !(mb.get(li)?.length);
      return true;
    });
    if (!estimadas.length) { retrasos = new Map(); return; }
    const paradas = paradasParaAjustar(d, estimadas, general);
    const clave = paradas.join(',');
    if (clave === ajusteClave && Date.now() - ajusteHora < 25000) return;
    ajusteClave = clave; ajusteHora = Date.now();
    const { dia, seg } = ahoraMadrid();
    const listas = await Promise.all(paradas.map(async (i) => {
      const s = d.red.paradas[i];
      try {
        const r = await llegadas(s.op, s.cod);
        return r.error ? [] : emparejar(d.red, d.tt, i, r.llegadas, dia, seg).emparejadas;
      } catch { return []; }
    }));
    retrasos = retrasosPorViaje(listas);
  }

  function pintar() {
    const { lineas, general } = lineasObjetivo();
    const f = almacen.value.filtros;
    const feats: GeoJSON.Feature[] = [];
    let directo = 0, estimados = 0, ajustados = 0;
    const conReal = new Set<number>();
    const props = (li: number, estimado: boolean, ajustado = false) => {
      const l = d.red.lineas[li];
      return { op: l.op, linea: li, corto: l.op === 'fgv' ? (l.tipo === 0 ? `T${l.corto}` : `L${l.corto}`) : l.corto, color: l.color, texto: l.texto, estimado: estimado ? 1 : 0, ajustado: ajustado ? 1 : 0 };
    };
    // EMT en directo.
    if (f.emt) {
      const porCorto = new Map<string, number>();
      d.red.lineas.forEach((l, i) => { if (l.op === 'emt') porCorto.set(normLinea(l.corto), i); });
      for (const v of emt) {
        const li = porCorto.get(normLinea(v.linea));
        if (li === undefined || (!general && !lineas.has(li))) continue;
        conReal.add(li);
        feats.push({ type: 'Feature', properties: props(li, false), geometry: { type: 'Point', coordinates: [v.lon, v.lat] } });
        directo++;
      }
    }
    // MetroBus en directo.
    if (f.mb) for (const [li, vs] of mb) {
      if (!lineas.has(li) || general) continue;
      if (vs.length) conReal.add(li);
      for (const v of vs) { feats.push({ type: 'Feature', properties: props(li, false), geometry: { type: 'Point', coordinates: [v.lon, v.lat] } }); directo++; }
    }
    // Estimadas para el resto.
    const estimar = new Set([...lineas].filter((li) => !conReal.has(li) && f[d.red.lineas[li].op]));
    for (const v of vehiculosEstimados(d, estimar, retrasos)) {
      const ajustado = retrasos.has(v.viaje);
      feats.push({ type: 'Feature', properties: { ...props(v.linea, true, ajustado), destino: v.destino, retraso: retrasos.get(v.viaje) ?? 0 }, geometry: { type: 'Point', coordinates: [v.lon, v.lat] } });
      estimados++;
      if (ajustado) ajustados++;
    }
    mapa.vehiculos({ type: 'FeatureCollection', features: feats });
    resumenVehiculos.value = general ? null : { directo, estimados, ajustados };
  }

  effect(() => {
    void ruta.value; void lineasPlan.value; void almacen.value.filtros;
    mb.clear();
    retrasos = new Map(); ajusteClave = '';
    pintar();
    refrescarRT();
  });
  if (!temporizador) {
    temporizador = setInterval(refrescarRT, 15000);
    setInterval(pintar, 5000);
  }
}
