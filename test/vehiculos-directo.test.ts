// Auditoría con datos EN DIRECTO: que no falte en el mapa ningún vehículo que anuncien los paneles.
// No corre con `npm test` (necesita red y horario de servicio). Uso:
//   MOUTE_API=http://localhost:5173 npm run auditar:vehiculos
// Recorre todas las líneas (2 sentidos × 3 paradas repartidas), pide los paneles por lotes y, para cada
// llegada anunciada en los próximos 30 min, comprueba que el vehículo se pinta:
//   - en la ficha de esa parada (lo que ve quien espera el bus), y
//   - en la vista general del mapa.
import { describe, expect, it } from 'vitest';
import { ahoraMadrid, distM } from '../shared/datos.ts';
import { emparejar, type RespuestaLlegadas, type VehiculoRT } from '../shared/tiempo-real.ts';
import { paradasCobertura, paradasParaAjustar, retrasosPorViaje } from '../src/lib/ajuste.ts';
import { calcularCapa } from '../src/lib/capa-vehiculos.ts';
import { sentidosLinea, type Datos } from '../src/lib/datos.ts';
import { posicionViaje } from '../src/lib/estimadas.ts';
import { cargar } from '../tools/ruta.ts';

const API = process.env.MOUTE_API;
const HORIZONTE_MIN = 30;

describe.skipIf(!API)('todos los vehículos anunciados aparecen en el mapa (datos en directo)', () => {
  it('ficha de parada y vista general', { timeout: 15 * 60 * 1000 }, async () => {
    const { red, tt } = cargar();
    const d = { red, tt, paradaIdx: new Map(red.paradas.map((s, i) => [s.id, i])), lineaIdx: new Map(red.lineas.map((l, i) => [l.id, i])) } as unknown as Datos;
    const todas = { emt: true, fgv: true, mb: true };

    // Paradas: 3 por sentido principal de cada línea (ni la primera ni la última: ahí no se sube o no se anuncia).
    const paradas = new Set<number>();
    red.lineas.forEach((_, li) => {
      for (const s of sentidosLinea(d, li).slice(0, 2)) {
        const n = s.paradas.length;
        for (const f of [0.2, 0.5, 0.8]) paradas.add(s.paradas[Math.min(n - 2, Math.max(1, Math.round(f * (n - 1))))]);
      }
    });
    // Más las paradas de control de la vista general (todas las tandas: la red completa tras ~10 min).
    const control = [...paradasCobertura(d), ...paradasParaAjustar(d, red.lineas.map((_, i) => i).filter((i) => red.lineas[i].op === 'fgv'), true)];
    for (const i of control) paradas.add(i);
    const lista = [...paradas];
    const paneles = new Map<number, RespuestaLlegadas>();
    for (let k = 0; k < lista.length; k += 16) {
      const trozo = lista.slice(k, k + 16);
      const q = trozo.map((i) => `${red.paradas[i].op}:${encodeURIComponent(red.paradas[i].cod)}`).join(',');
      const r = (await (await fetch(`${API}/api/llegadas/lote?p=${q}`)).json()) as { resultados: RespuestaLlegadas[] };
      r.resultados.forEach((x, j) => paneles.set(trozo[j], x));
    }
    const emt = ((await (await fetch(`${API}/api/vehiculos/emt`)).json()) as { vehiculos: VehiculoRT[] }).vehiculos;
    const { dia, seg } = ahoraMadrid();

    // Vista general: GPS, horario y los retrasos / GPS de MetroBus de los paneles de control.
    const listasControl = control.map((i) => { const r = paneles.get(i); return r && !r.error ? emparejar(red, tt, i, r.llegadas, dia, seg, { amplio: true }).emparejadas : []; });
    const mbGeneral = new Map<number, VehiculoRT[]>();
    for (const e of listasControl.flat()) {
      if (e.linea === null || red.lineas[e.linea].op !== 'mb' || e.llegada.lat === undefined || e.llegada.lon === undefined || !e.llegada.vehiculo) continue;
      const a = mbGeneral.get(e.linea) ?? [];
      if (!a.some((v) => v.id === e.llegada.vehiculo)) a.push({ op: 'mb', id: e.llegada.vehiculo, linea: e.llegada.linea, lat: e.llegada.lat, lon: e.llegada.lon, destino: e.llegada.destino, ts: null });
      mbGeneral.set(e.linea, a);
    }
    const general = calcularCapa(d, { lineas: new Set(red.lineas.map((_, i) => i)), general: true, filtros: todas, emt, mb: mbGeneral, retrasos: retrasosPorViaje(listasControl) });
    const enGeneral = new Set(general.feats.map((f) => f.properties!.viaje).filter((v) => typeof v === 'number'));

    const fallosParada: string[] = [], fallosGeneral: string[] = [];
    let llegadas = 0, conError = 0, sinSalirGeneral = 0;
    for (const [i, r] of paneles) {
      if (r.error) { conError++; continue; }
      const s = red.paradas[i];
      const proximas = r.llegadas.filter((l) => l.min <= HORIZONTE_MIN);
      if (!proximas.length) continue;
      const emp = emparejar(red, tt, i, proximas, dia, seg, { amplio: true }).emparejadas;
      // Ficha de parada: sus líneas, con los retrasos de su propio panel y el GPS de MetroBus que venga en él.
      const retrasos = new Map<number, number>();
      for (const e of emp) if (e.viaje !== null && e.retraso !== null) retrasos.set(e.viaje, e.retraso);
      const mb = new Map<number, VehiculoRT[]>();
      for (const e of emp) {
        if (e.linea === null || e.llegada.lat === undefined || e.llegada.lon === undefined) continue;
        mb.set(e.linea, [...(mb.get(e.linea) ?? []), { op: 'mb', id: e.llegada.vehiculo ?? `${e.linea}-${e.llegada.lat}`, linea: e.llegada.linea, lat: e.llegada.lat, lon: e.llegada.lon, destino: e.llegada.destino, ts: null }]);
      }
      const capa = calcularCapa(d, { lineas: new Set([...s.lineas, ...emp.map((x) => x.linea).filter((l): l is number => l !== null)]), general: false, filtros: todas, emt, mb, retrasos });
      const pintados = new Set(capa.feats.map((f) => f.properties!.viaje).filter((v) => typeof v === 'number'));
      for (const e of emp) {
        llegadas++;
        const que = `${s.id} «${s.nombre}» · ${e.llegada.linea} → ${e.llegada.destino || '?'} en ${e.llegada.min} min`;
        if (e.linea === null) { fallosParada.push(`${que}: la línea no figura en el horario de esa parada`); continue; }
        if (e.viaje === null) { fallosParada.push(`${que}: no hay ningún viaje de la línea con el que asociarla`); continue; }
        const visible = pintados.has(e.viaje) || capa.gpsDeViaje.has(e.viaje);
        if (!visible) {
          const pos = posicionViaje(d, e.viaje, e.retraso ?? 0);
          fallosParada.push(`${que}: no se pinta (estado ${pos.estado}, retraso ${Math.round((e.retraso ?? 0) / 60)} min)`);
          continue;
        }
        // Si se ve como GPS, que ese GPS esté a una distancia creíble de la parada para lo que le falta.
        const g = capa.gps.find((x) => x.id === capa.gpsDeViaje.get(e.viaje!));
        if (g) {
          const dm = distM(g.lat, g.lon, s.lat, s.lon);
          if (dm > (e.llegada.min + 3) * 60 * 13 + 600) fallosParada.push(`${que}: se identifica con un GPS a ${Math.round(dm)} m`);
        }
        // Vista general: que el viaje esté (estimado según el horario) o se vea con su GPS.
        // Si cada parada asocia el mismo bus retrasado con un viaje distinto del horario, vale con que haya un
        // vehículo de esa línea a una distancia creíble para lo que le falta.
        const radio = (e.llegada.min + 2) * 60 * 12 + 500;
        const cerca = general.feats.some((f) => f.properties!.linea === e.linea && distM((f.geometry as GeoJSON.Point).coordinates[1], (f.geometry as GeoJSON.Point).coordinates[0], s.lat, s.lon) <= radio);
        if (!enGeneral.has(e.viaje) && !general.gpsDeViaje.has(e.viaje) && !cerca) {
          const pos = posicionViaje(d, e.viaje, 0);
          // Si según el horario aún falta para que salga, ese bus está terminando su viaje anterior (que sí se
          // pinta) o en cocheras: no es un vehículo que falte.
          if (pos.estado === 'sin-salir') { sinSalirGeneral++; continue; }
          fallosGeneral.push(`${que}: en la vista general no sale (según el horario: ${pos.estado}; retraso ${Math.round((e.retraso ?? 0) / 60)} min)`);
        }
      }
    }
    const gpsSinLinea = emt.filter((v) => !red.lineas.some((l) => l.op === 'emt' && l.corto.replace(/^0+/, '') === v.linea.replace(/^0+/, '')));
    console.log(`Paradas de control de la vista general: ${control.length} (${Math.ceil(paradasCobertura(d).length / 50)} turnos de 40 s)`);
    console.log(`Paradas consultadas: ${paneles.size} (${conError} con el panel caído) · llegadas en ${HORIZONTE_MIN} min: ${llegadas}`);
    console.log(`GPS EMT: ${emt.length}, de líneas desconocidas: ${gpsSinLinea.length} · vista general: ${general.feats.length} vehículos (${general.directo} GPS, ${general.estimados} estimados)`);
    console.log(`Faltan en la ficha de parada: ${fallosParada.length}`);
    for (const x of fallosParada) console.log(`  - ${x}`);
    console.log(`Faltan en la vista general: ${fallosGeneral.length} (y ${sinSalirGeneral} que aún no han empezado su viaje según el horario)`);
    for (const x of fallosGeneral) console.log(`  - ${x}`);
    expect(gpsSinLinea.map((v) => v.linea)).toEqual([]);
    expect(fallosParada).toEqual([]);
  });
});
