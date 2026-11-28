// Planificador puerta a puerta: de coordenadas a coordenadas, varias opciones, «salir a» o «llegar a».
import { distM, segAPie, type Parada, type Tt } from './datos.ts';
import { raptor, type Acceso, type Itinerario, type Overlay } from './raptor.ts';

export interface Punto { lat: number; lon: number }

export interface ConsultaPlan {
  origen: Punto;
  destino: Punto;
  dia: string; // AAAAMMDD (Madrid)
  hora: number; // segundos desde medianoche
  modo: 'salir' | 'llegar';
  overlay?: Overlay;
  /** Máximo andando hasta la primera parada / desde la última (m). */
  maxPie?: number;
}

/** Paradas a menos de `radio` metros de un punto, con el tiempo andando. */
export function paradasCerca(paradas: Parada[], p: Punto, radio: number, max = 60): Acceso[] {
  const out: Acceso[] = [];
  const dLat = radio / 110540, dLon = radio / (111320 * Math.cos((p.lat * Math.PI) / 180));
  for (let i = 0; i < paradas.length; i++) {
    const s = paradas[i];
    if (Math.abs(s.lat - p.lat) > dLat || Math.abs(s.lon - p.lon) > dLon) continue;
    const d = distM(p.lat, p.lon, s.lat, s.lon);
    if (d <= radio) out.push({ parada: i, seg: segAPie(d), metros: Math.round(d * 1.3) });
  }
  return out.sort((a, b) => a.seg - b.seg).slice(0, max);
}

/** Firma de un itinerario para no repetir opciones equivalentes. */
const firma = (it: Itinerario) =>
  it.tramos.map((t) => (t.tipo === 'vehiculo' ? `${t.viaje}:${t.desde}>${t.hasta}` : 'p')).join('|');

/** Firma «de ruta»: mismas líneas en el mismo orden (para no llenar la lista con el mismo bus cada 10 min). */
const ruta = (it: Itinerario) => it.tramos.filter((t) => t.tipo === 'vehiculo').map((t) => (t.tipo === 'vehiculo' ? t.linea : '')).join('>');

function domina(a: Itinerario, b: Itinerario, modo: 'salir' | 'llegar'): boolean {
  // a domina a b si es al menos igual en todo y mejor en algo.
  const mejorOIgual = a.llega <= b.llega && a.sale >= b.sale && a.viajes <= b.viajes && a.pie <= b.pie + 150;
  const estricto = a.llega < b.llega || a.sale > b.sale || a.viajes < b.viajes || a.pie + 150 < b.pie;
  void modo;
  return mejorOIgual && estricto;
}

export function planificar(tt: Tt, paradas: Parada[], q: ConsultaPlan): Itinerario[] {
  const maxPie = q.maxPie ?? 1000;
  let origen = paradasCerca(paradas, q.origen, maxPie);
  let destino = paradasCerca(paradas, q.destino, maxPie);
  // Si no hay nada cerca (afueras), amplía el radio.
  if (!origen.length) origen = paradasCerca(paradas, q.origen, 2500, 20);
  if (!destino.length) destino = paradasCerca(paradas, q.destino, 2500, 20);
  const directoM = distM(q.origen.lat, q.origen.lon, q.destino.lat, q.destino.lon);
  const pieDirecto = directoM <= 2500 ? { seg: segAPie(directoM), metros: Math.round(directoM * 1.3) } : undefined;

  const vistos = new Map<string, Itinerario>();
  const añadir = (its: Itinerario[]) => { for (const it of its) if (!vistos.has(firma(it))) vistos.set(firma(it), it); };
  const primeraSalida = (it: Itinerario) => it.tramos.find((t) => t.tipo === 'vehiculo')?.sale;

  const siguiente = (r: Itinerario[], t: number) => {
    const conVeh = r.filter((x) => x.viajes > 0);
    return conVeh.length ? Math.max(t + 60, Math.min(...conVeh.map((x) => x.sale)) + 60) : null;
  };
  if (q.modo === 'salir') {
    // El paseo directo va aparte: si se le pasa a RAPTOR, su llegada sirve de cota y descarta el
    // transporte que llega algo más tarde (p. ej. un tranvía entre dos paradas cercanas), y sin
    // ningún vehículo en la primera vuelta el barrido de salidas se cortaba ahí.
    let t: number | null = q.hora;
    for (let i = 0; i < 8 && t !== null && t <= q.hora + 3 * 3600; i++) {
      const r = raptor(tt, { dia: q.dia, salida: t, origen, destino, overlay: q.overlay });
      añadir(r);
      t = siguiente(r, t);
    }
    if (pieDirecto) {
      añadir([{
        sale: q.hora, llega: q.hora + pieDirecto.seg, viajes: 0, pie: pieDirecto.metros,
        tramos: [{ tipo: 'pie', desde: null, hasta: null, sale: q.hora, llega: q.hora + pieDirecto.seg, metros: pieDirecto.metros }],
      }]);
    }
  } else {
    // «Llegar a las…»: primero estimamos cuánto se tarda y luego barremos salidas hasta pasarnos de la hora.
    const r0 = raptor(tt, { dia: q.dia, salida: q.hora - 3 * 3600, origen, destino, overlay: q.overlay });
    const dur = Math.min(...r0.filter((x) => x.viajes > 0).map((x) => x.llega - x.sale), 3 * 3600);
    let t: number | null = q.hora - dur - 1800;
    for (let i = 0; i < 12 && t !== null && t <= q.hora; i++) {
      const r = raptor(tt, { dia: q.dia, salida: t, origen, destino, overlay: q.overlay });
      if (r.every((x) => x.llega > q.hora)) break;
      añadir(r.filter((x) => x.llega <= q.hora));
      t = siguiente(r, t);
    }
    if (pieDirecto) {
      añadir([{
        sale: q.hora - pieDirecto.seg, llega: q.hora, viajes: 0, pie: pieDirecto.metros,
        tramos: [{ tipo: 'pie', desde: null, hasta: null, sale: q.hora - pieDirecto.seg, llega: q.hora, metros: pieDirecto.metros }],
      }]);
    }
  }

  let lista = [...vistos.values()];
  lista = lista.filter((a) => !lista.some((b) => b !== a && domina(b, a, q.modo)));
  // Como mucho dos opciones con exactamente las mismas líneas (la siguiente salida ya se ve en «más tarde»).
  const porRuta = new Map<string, number>();
  lista.sort((a, b) => (q.modo === 'salir' ? a.llega - b.llega || a.viajes - b.viajes : b.sale - a.sale || a.llega - b.llega));
  lista = lista.filter((it) => { const k = ruta(it); const n = porRuta.get(k) ?? 0; porRuta.set(k, n + 1); return n < 2; });
  // El paseo solo merece la pena si no es mucho peor que la mejor opción en transporte.
  const mejorTp = lista.find((x) => x.viajes > 0);
  // En «salir» cuenta lo que se tarda desde la hora pedida (la espera al vehículo también cuenta).
  const durTp = (x: Itinerario) => x.llega - (q.modo === 'salir' ? q.hora : x.sale);
  lista = lista.filter((x) => x.viajes > 0 || !mejorTp || x.llega <= mejorTp.llega || x.llega - x.sale <= durTp(mejorTp) * 1.6 || x.pie < 1200);
  return lista.slice(0, 6);
}
