// Descarga los GTFS de EMT, Metrovalencia y MetroBus y genera public/data/{network.json, tt.bin.gz, meta.json}.
// Uso: node tools/build-data.ts [--offline]   (--offline usa los zips de ./cache)
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { gzipSync } from 'fflate';
import {
  codificarPolyline, diaNum, distM, numDia, segAPie, TT_ARRAYS,
  type FeedInfo, type Linea, type Operador, type Parada, type Red, type TtArrayNombre,
} from '../shared/datos.ts';
import { diasPorServicio, hms, leerGtfs, simplificar, type Gtfs } from './gtfs.ts';
import { trazadoPara, trazadoPorTramos, viasFgv } from './vias-fgv.ts';

const OFFLINE = process.argv.includes('--offline');
const CACHE = new URL('../cache/', import.meta.url);
const SALIDA = new URL('../public/data/', import.meta.url);
const UA = 'Mou-te/1.0 (+https://moute.canoojson.dev)';

const FUENTES: Record<Operador, { url: () => Promise<string>; fuente: string }> = {
  emt: {
    fuente: 'EMT València · opendata.vlci.valencia.es (CC BY 4.0)',
    url: async () => {
      const r = await fetch('https://opendata.vlci.valencia.es/api/3/action/package_show?id=google-transit-lines-stops-bus-schedules', { headers: { 'User-Agent': UA } });
      const j = (await r.json()) as { result: { resources: { url: string; format?: string }[] } };
      const res = j.result.resources.find((x) => /\.zip$/i.test(x.url)) ?? j.result.resources[0];
      return res.url;
    },
  },
  fgv: {
    fuente: 'FGV Metrovalencia · metrovalencia.es/google_transit_feed',
    url: async () => 'https://www.metrovalencia.es/google_transit_feed/google_transit.zip',
  },
  mb: {
    fuente: 'ATMV MetroBus · gateway.softoursistemas.com (feed público de la ATMV)',
    url: async () => 'https://gateway.softoursistemas.com/auth/public/gtfs/atmv-publico/active',
  },
};

/** Nombres oficiales de las líneas de Metrovalencia (el GTFS trae una «ruta» por cada origen-destino). */
const NOMBRES_FGV: Record<string, string> = {
  '1': 'Bétera – Castelló',
  '2': 'Llíria – Torrent Avinguda',
  '3': 'Rafelbunyol – Aeroport',
  '4': 'Mas del Rosari / Fira València – Dr. Lluch',
  '5': 'Marítim – Aeroport',
  '6': 'Tossal del Rei – Marítim',
  '7': 'Marítim – Torrent Avinguda',
  '8': 'Marítim – Neptú',
  '9': 'Alboraia Peris Aragó – Riba-roja de Túria',
  '10': 'Alacant – Natzaret',
};

async function descargar(op: Operador): Promise<Uint8Array> {
  mkdirSync(CACHE, { recursive: true });
  const ruta = new URL(`${op}.zip`, CACHE);
  if (OFFLINE && existsSync(ruta)) return new Uint8Array(readFileSync(ruta));
  const url = await FUENTES[op].url();
  let ultimoError: unknown;
  for (let intento = 0; intento < 3; intento++) {
    try {
      const r = await fetch(url, { headers: { 'User-Agent': UA }, redirect: 'follow' });
      if (!r.ok) throw new Error(`${op}: HTTP ${r.status} en ${url}`);
      const buf = new Uint8Array(await r.arrayBuffer());
      if (buf[0] !== 0x50 || buf[1] !== 0x4b) throw new Error(`${op}: la descarga no es un zip (${url})`);
      writeFileSync(ruta, buf);
      return buf;
    } catch (e) {
      ultimoError = e;
      await new Promise((res) => setTimeout(res, 3000 * (intento + 1)));
    }
  }
  // Si la fuente cae, usamos la última copia buena (el aviso de caducidad avisará si se queda vieja).
  if (existsSync(ruta)) {
    console.warn(`⚠ ${op}: no se pudo descargar (${String(ultimoError)}); uso la copia de caché`);
    return new Uint8Array(readFileSync(ruta));
  }
  throw ultimoError;
}

const hex = (c: string | undefined, def: string) => (c && /^[0-9a-f]{6}$/i.test(c) ? `#${c.toUpperCase()}` : def);

function moda<T>(xs: T[]): T {
  const m = new Map<T, number>();
  for (const x of xs) m.set(x, (m.get(x) ?? 0) + 1);
  return [...m.entries()].sort((a, b) => b[1] - a[1])[0][0];
}

async function main() {
  const lineas: Linea[] = [];
  const paradas: Parada[] = [];
  const trazados: string[] = [];
  const destinos: string[] = [];
  const destinoIdx = new Map<string, number>();
  const feeds: FeedInfo[] = [];
  const servicioDias: number[][] = []; // días absolutos (diaNum); se pasan a relativos al final

  // Viajes acumulados de todos los operadores antes de agrupar en patrones.
  interface ViajeTmp { linea: number; servicio: number; destino: number; paradas: number[]; horas: number[]; trazado: number }
  const viajes: ViajeTmp[] = [];

  for (const op of ['emt', 'fgv', 'mb'] as Operador[]) {
    const zip = await descargar(op);
    const g: Gtfs = leerGtfs(zip);
    const hash = createHash('sha256').update(zip).digest('hex').slice(0, 16);

    // --- calendario ---
    const dps = diasPorServicio(g);
    const servIdx = new Map<string, number>();
    let ini = '99999999', fin = '00000000';
    for (const [sid, dias] of dps) {
      const rel: number[] = [];
      for (const d of dias) {
        if (d < ini) ini = d;
        if (d > fin) fin = d;
        rel.push(diaNum(d));
      }
      if (!rel.length) continue;
      servIdx.set(sid, servicioDias.length);
      servicioDias.push(rel);
    }
    const fi = g.feed_info[0];
    feeds.push({
      op,
      version: fi?.feed_version || `zip ${hash.slice(0, 8)}`,
      start: fi?.feed_start_date && fi.feed_start_date > ini ? fi.feed_start_date : ini,
      end: fin,
      fuente: FUENTES[op].fuente,
      hash,
    });

    // --- líneas ---
    const empresas = new Map(g.agency.map((a) => [a.agency_id, a.agency_name]));
    const lineaDeRuta = new Map<string, number>();
    if (op === 'fgv') {
      const grupos = new Map<string, typeof g.routes>();
      for (const r of g.routes) {
        const k = r.route_short_name || r.route_id;
        grupos.set(k, [...(grupos.get(k) ?? []), r]);
      }
      const orden = [...grupos.keys()].sort((a, b) => (+a || 99) - (+b || 99));
      for (const k of orden) {
        const rs = grupos.get(k)!;
        const idx = lineas.length;
        lineas.push({
          id: `fgv:${k}`, op, corto: k,
          largo: NOMBRES_FGV[k] ?? moda(rs.map((r) => r.route_long_name.replace(/^\d+\s*-\s*/, ''))),
          color: hex(moda(rs.map((r) => r.route_color)), '#F39200'),
          texto: '#FFFFFF',
          tipo: +moda(rs.map((r) => r.route_type)),
        });
        for (const r of rs) lineaDeRuta.set(r.route_id, idx);
      }
    } else {
      const rs = [...g.routes].sort((a, b) => {
        const na = parseInt(a.route_short_name), nb = parseInt(b.route_short_name);
        return (isNaN(na) ? 1e6 : na) - (isNaN(nb) ? 1e6 : nb) || a.route_short_name.localeCompare(b.route_short_name);
      });
      for (const r of rs) {
        lineaDeRuta.set(r.route_id, lineas.length);
        lineas.push({
          id: `${op}:${r.route_id}`, op,
          corto: r.route_short_name || r.route_id,
          largo: r.route_long_name || r.route_desc || '',
          color: op === 'mb' ? hex(r.route_color, '#F2C200') : hex(r.route_color, '#E30613'),
          texto: op === 'mb' && !r.route_color ? '#1A1A1A' : hex(r.route_text_color, '#FFFFFF'),
          tipo: +r.route_type || 3,
          ...(op === 'mb' ? { empresa: empresas.get(r.agency_id) ?? '' } : {}),
        });
      }
    }

    // --- paradas ---
    const paradaDe = new Map<string, number>();
    const usadas = new Set(g.stop_times.map((st) => st.stop_id));
    for (const s of g.stops) {
      if (!usadas.has(s.stop_id)) continue;
      if (s.location_type && s.location_type !== '0') continue;
      paradaDe.set(s.stop_id, paradas.length);
      paradas.push({
        id: `${op}:${s.stop_id}`, op,
        cod: s.stop_code || s.stop_id,
        nombre: s.stop_name.replace(/\s+/g, ' ').trim(),
        lat: +(+s.stop_lat).toFixed(6), lon: +(+s.stop_lon).toFixed(6),
        lineas: [],
      });
    }

    // --- trazados ---
    const puntosTrazado = new Map<string, [number, number, number][]>();
    for (const p of g.shapes) {
      const arr = puntosTrazado.get(p.shape_id) ?? [];
      arr.push([+p.shape_pt_sequence, +p.shape_pt_lat, +p.shape_pt_lon]);
      puntosTrazado.set(p.shape_id, arr);
    }
    const trazadoIdx = new Map<string, number>();
    const trazadoDe = (sid: string): number => {
      if (!sid || !puntosTrazado.has(sid)) return -1;
      let i = trazadoIdx.get(sid);
      if (i === undefined) {
        const pts = puntosTrazado.get(sid)!.sort((a, b) => a[0] - b[0]).map(([, la, lo]) => [la, lo] as [number, number]);
        i = trazados.length;
        trazados.push(codificarPolyline(simplificar(pts, 4)));
        trazadoIdx.set(sid, i);
      }
      return i;
    };

    // --- viajes ---
    const horasDe = new Map<string, { seq: number; stop: string; t: string }[]>();
    for (const st of g.stop_times) {
      const arr = horasDe.get(st.trip_id) ?? [];
      arr.push({ seq: +st.stop_sequence, stop: st.stop_id, t: st.departure_time || st.arrival_time });
      horasDe.set(st.trip_id, arr);
    }
    for (const t of g.trips) {
      const servicio = servIdx.get(t.service_id);
      const linea = lineaDeRuta.get(t.route_id);
      const hs = horasDe.get(t.trip_id);
      if (servicio === undefined || linea === undefined || !hs || hs.length < 2) continue;
      hs.sort((a, b) => a.seq - b.seq);
      const ps: number[] = [], ts: number[] = [];
      for (const h of hs) {
        const pi = paradaDe.get(h.stop);
        if (pi === undefined) continue;
        ps.push(pi);
        ts.push(h.t ? hms(h.t) : NaN);
      }
      // Interpola las horas que falten (paradas no «timepoint» sin hora).
      for (let i = 0; i < ts.length; i++) {
        if (!isNaN(ts[i])) continue;
        let a = i - 1; while (a >= 0 && isNaN(ts[a])) a--;
        let b = i + 1; while (b < ts.length && isNaN(ts[b])) b++;
        if (a < 0 || b >= ts.length) { ts[i] = a >= 0 ? ts[a] : ts[b]; continue; }
        ts[i] = Math.round(ts[a] + ((ts[b] - ts[a]) * (i - a)) / (b - a));
      }
      // Garantiza horas no decrecientes.
      for (let i = 1; i < ts.length; i++) if (ts[i] < ts[i - 1]) ts[i] = ts[i - 1];
      const dest = (t.trip_headsign || '').trim() || paradas[ps[ps.length - 1]].nombre;
      let di = destinoIdx.get(dest);
      if (di === undefined) { di = destinos.length; destinos.push(dest); destinoIdx.set(dest, di); }
      viajes.push({ linea, servicio, destino: di, paradas: ps, horas: ts, trazado: trazadoDe(t.shape_id) });
    }
    console.log(`✓ ${op}: ${g.routes.length} rutas, ${paradaDe.size} paradas, ${g.trips.length} viajes, válido ${feeds.at(-1)!.start}–${feeds.at(-1)!.end}`);
  }

  // --- patrones: viajes de la misma línea con la misma secuencia de paradas ---
  const patrones = new Map<string, ViajeTmp[]>();
  for (const v of viajes) {
    const k = `${v.linea}|${v.paradas.join(',')}`;
    const arr = patrones.get(k);
    if (arr) arr.push(v); else patrones.set(k, [v]);
  }
  const listaPat = [...patrones.values()];
  const P = listaPat.length;
  const patLinea = new Int32Array(P), patTrazado = new Int32Array(P);
  const patParadasIni = new Int32Array(P + 1), patViajesIni = new Int32Array(P + 1), patHorasIni = new Int32Array(P);
  let totParadas = 0, totViajes = 0, totHoras = 0;
  for (let p = 0; p < P; p++) {
    const vs = listaPat[p];
    totParadas += vs[0].paradas.length;
    totViajes += vs.length;
    totHoras += vs.length * vs[0].paradas.length;
  }
  const patParadas = new Int32Array(totParadas);
  const viajeServicio = new Int32Array(totViajes), viajeDestino = new Int32Array(totViajes);
  const horas = new Int32Array(totHoras);
  let iP = 0, iV = 0, iH = 0, fgvConVia = 0, fgvSinVia = 0;
  const vias = await viasFgv();
  for (let p = 0; p < P; p++) {
    const vs = listaPat[p].sort((a, b) => a.horas[0] - b.horas[0]);
    patLinea[p] = vs[0].linea;
    patTrazado[p] = moda(vs.map((v) => v.trazado));
    // Metrovalencia: vía real de OpenStreetMap en lugar del trazado del GTFS (un punto por estación).
    const lin = lineas[vs[0].linea];
    if (lin.op === 'fgv') {
      const tz = trazadoPara(vias, lin.corto, vs[0].paradas.map((s) => paradas[s]));
      if (tz) { patTrazado[p] = trazados.length; trazados.push(codificarPolyline(tz)); fgvConVia++; }
      else if (vias.length) { patTrazado[p] = trazados.length; trazados.push(codificarPolyline(trazadoPorTramos(vias, vs[0].paradas.map((s) => paradas[s])))); fgvSinVia++; }
    }
    patParadasIni[p] = iP;
    for (const s of vs[0].paradas) {
      patParadas[iP++] = s;
      const l = paradas[s].lineas;
      if (!l.includes(vs[0].linea)) l.push(vs[0].linea);
    }
    patViajesIni[p] = iV;
    patHorasIni[p] = iH;
    for (const v of vs) {
      viajeServicio[iV] = v.servicio;
      viajeDestino[iV] = v.destino;
      iV++;
      for (const h of v.horas) horas[iH++] = h;
    }
  }
  patParadasIni[P] = iP;
  console.log(`✓ Metrovalencia: ${fgvConVia} variantes con la vía de OSM, ${fgvSinVia} reconstruidas por tramos`);
  patViajesIni[P] = iV;

  // --- calendario en bits ---
  // Día base: el primero con servicio en cualquier fuente (no depende de cuándo se genere).
  const diaBaseNum = Math.min(...servicioDias.flat());
  const dias = Math.min(500, Math.max(...servicioDias.flat()) - diaBaseNum + 1);
  for (let i = 0; i < servicioDias.length; i++) servicioDias[i] = servicioDias[i].map((d) => d - diaBaseNum).filter((r) => r < dias);
  const palabras = Math.ceil(dias / 32);
  const servicios = new Uint32Array(servicioDias.length * palabras);
  servicioDias.forEach((ds, s) => { for (const d of ds) servicios[s * palabras + (d >>> 5)] |= 1 << (d & 31); });

  // --- transbordos a pie entre paradas cercanas (≤ 400 m) ---
  const RADIO = 400;
  const celda = (lat: number, lon: number) => `${Math.floor(lat / 0.004)}:${Math.floor(lon / 0.005)}`;
  const rejilla = new Map<string, number[]>();
  paradas.forEach((s, i) => { const k = celda(s.lat, s.lon); const a = rejilla.get(k); if (a) a.push(i); else rejilla.set(k, [i]); });
  const transIni = new Int32Array(paradas.length + 1);
  const transA: number[] = [], transSeg: number[] = [];
  for (let i = 0; i < paradas.length; i++) {
    transIni[i] = transA.length;
    const s = paradas[i];
    const cy = Math.floor(s.lat / 0.004), cx = Math.floor(s.lon / 0.005);
    const cand: [number, number][] = [];
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      for (const j of rejilla.get(`${cy + dy}:${cx + dx}`) ?? []) {
        if (j === i) continue;
        const d = distM(s.lat, s.lon, paradas[j].lat, paradas[j].lon);
        if (d <= RADIO) cand.push([j, segAPie(d) + 30]);
      }
    }
    cand.sort((a, b) => a[1] - b[1]);
    for (const [j, sg] of cand) { transA.push(j); transSeg.push(sg); }
  }
  transIni[paradas.length] = transA.length;

  // --- binario ---
  const arrays: Record<TtArrayNombre, Int32Array | Uint32Array> = {
    servicios, patLinea, patTrazado, patParadasIni, patParadas, patViajesIni, patHorasIni,
    viajeServicio, viajeDestino, horas, transIni,
    transA: Int32Array.from(transA), transSeg: Int32Array.from(transSeg),
  };
  let bytes = 0;
  const indice = {} as Record<TtArrayNombre, [number, number]>;
  for (const k of Object.keys(TT_ARRAYS) as TtArrayNombre[]) { indice[k] = [bytes, arrays[k].length]; bytes += arrays[k].byteLength; }
  const bin = new Uint8Array(bytes);
  for (const k of Object.keys(TT_ARRAYS) as TtArrayNombre[]) bin.set(new Uint8Array(arrays[k].buffer, arrays[k].byteOffset, arrays[k].byteLength), indice[k][0]);

  const redSinVersion = { feeds, lineas, paradas, trazados, destinos, tt: { diaBase: numDia(diaBaseNum), dias, palabrasPorServicio: palabras, arrays: indice } };
  // La versión depende del contenido de las fuentes, no del día de generación: si nada cambia, no se redespliega.
  const hashContenido = createHash('sha256').update(bin).update(JSON.stringify(redSinVersion)).digest('hex').slice(0, 12);
  const red: Red = { version: hashContenido, generado: new Date().toISOString(), ...redSinVersion };

  mkdirSync(SALIDA, { recursive: true });
  const gz = gzipSync(bin, { level: 9 });
  writeFileSync(new URL('tt.bin.gz', SALIDA), gz);
  const json = JSON.stringify(red);
  writeFileSync(new URL('network.json', SALIDA), json);
  writeFileSync(new URL('meta.json', SALIDA), JSON.stringify({ version: red.version, generado: red.generado, feeds }, null, 2));
  console.log(`✓ ${lineas.length} líneas, ${paradas.length} paradas, ${P} patrones, ${totViajes} viajes, ${totHoras} horas, ${transA.length} transbordos`);
  console.log(`✓ tt.bin ${(bytes / 1e6).toFixed(1)} MB → gzip ${(gz.length / 1e6).toFixed(1)} MB · network.json ${(json.length / 1e6).toFixed(1)} MB · versión ${red.version}`);
}

main().catch((e) => { console.error(e); process.exit(1); });
