import { useSignal } from '@preact/signals';
import { useEffect, useRef } from 'preact/hooks';
import { ahoraMadrid, fmtHora, OPERADORES } from '../../shared/datos.ts';
import type { Punto } from '../../shared/planificador.ts';
import type { Tramo } from '../../shared/raptor.ts';
import { normTexto } from '../../shared/tiempo-real.ts';
import { ChipLinea, Directo, Estado, TarjetaAviso, Vacio } from '../componentes';
import { almacen, apuntarReciente, guardarLugar, type LugarGuardado } from '../lib/almacen';
import { buscarLugares, nombreDeLugar, rutaPie, type Lugar } from '../lib/api';
import { datos, hoyMadrid } from '../lib/datos';
import { pedirPosicion, posicion } from '../lib/geo';
import { planificarTR, type FasePlan, type Opcion } from '../lib/plan';
import { ruta, volver } from '../lib/ruta';
import { lineasPlan } from '../lib/vehiculos';
import { hoja, mapa } from '../App';
import { cadaVisible } from '../lib/visible';

interface Sitio extends Punto { nombre: string; gps?: boolean }

/** «39.47, -0.37», «39.47 -0.37», enlaces de Google/Apple/OSM con coordenadas. */
export function coordenadasDe(texto: string): Punto | null {
  const t = texto.trim();
  const m = /(-?\d{1,2}\.\d+)\s*[,; ]\s*(-?\d{1,3}\.\d+)/.exec(t) ?? /@(-?\d+\.\d+),(-?\d+\.\d+)/.exec(t) ?? /[?&](?:q|ll|mlat)=(-?\d+\.\d+)(?:,|&mlon=)(-?\d+\.\d+)/.exec(t);
  if (!m) return null;
  const lat = +m[1], lon = +m[2];
  if (Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
  // Valencia está a ~39 N, ~0 W: si vienen al revés, se corrigen.
  if (Math.abs(lat) < 5 && Math.abs(lon) > 30) return { lat: lon, lon: lat };
  return { lat, lon };
}

const leerSitio = (p: URLSearchParams, k: 'o' | 'd'): Sitio | null => {
  const v = p.get(k);
  const c = v ? coordenadasDe(v) : null;
  return c ? { ...c, nombre: p.get(`${k}n`) || `${c.lat.toFixed(5)}, ${c.lon.toFixed(5)}` } : null;
};

const hhmm = (s: number) => fmtHora(s);
const aSeg = (v: string) => { const [h, m] = v.split(':').map(Number); return h * 3600 + m * 60; };

export function Planificador() {
  const d = datos.value!;
  const params = ruta.value.params;
  const origen = useSignal<Sitio | null>(leerSitio(params, 'o'));
  const destino = useSignal<Sitio | null>(leerSitio(params, 'd'));
  const guardarComo = params.get('guardar');
  const modo = useSignal<'ahora' | 'salir' | 'llegar'>('ahora');
  const hora = useSignal(hhmm(ahoraMadrid().seg + 600));
  const fecha = useSignal(hoyMadrid());
  const opciones = useSignal<Opcion[] | null>(null);
  const fase = useSignal<FasePlan | null>(null);
  const calculando = useSignal(false);
  const error = useSignal<string | null>(null);
  const elegida = useSignal<number | null>(null);
  const eligiendo = useSignal<'o' | 'd' | null>(null);
  const pies = useSignal(new Map<number, [number, number][]>());
  const ahoraSeg = useSignal(ahoraMadrid().seg);

  // Origen por defecto: mi ubicación.
  useEffect(() => {
    mapa.value?.seleccionarLinea(null); mapa.value?.marcarParada(null);
    if (!origen.value) {
      if (posicion.value) origen.value = { ...posicion.value, nombre: 'Mi ubicación', gps: true };
      else pedirPosicion().then((p) => { if (p && !origen.value) origen.value = { ...p, nombre: 'Mi ubicación', gps: true }; });
    }
    const t = setInterval(() => { ahoraSeg.value = ahoraMadrid().seg; }, 30000);
    return () => { clearInterval(t); lineasPlan.value = null; mapa.value?.plan(null); mapa.value?.alElegirPunto(null); };
  }, []);

  // Elegir un punto en el mapa.
  useEffect(() => {
    const m = mapa.value;
    if (!m) return;
    if (!eligiendo.value) { m.alElegirPunto(null); return; }
    const cual = eligiendo.value;
    hoja.value = 0;
    m.alElegirPunto(async (lat, lon) => {
      m.alElegirPunto(null);
      eligiendo.value = null;
      hoja.value = 1;
      const sitio: Sitio = { lat, lon, nombre: `${lat.toFixed(5)}, ${lon.toFixed(5)}` };
      if (cual === 'o') origen.value = sitio; else destino.value = sitio;
      try { const r = await nombreDeLugar(lat, lon); if (r.nombre) { if (cual === 'o') origen.value = { ...sitio, nombre: r.nombre }; else destino.value = { ...sitio, nombre: r.nombre }; } } catch { /* nos quedamos con las coordenadas */ }
    });
  }, [eligiendo.value]);

  const turno = useRef(0);
  async function calcular() {
    const o = origen.value, de = destino.value;
    if (!o || !de) return;
    const mio = ++turno.current; // si llega otro cálculo después, este ya no pinta nada
    calculando.value = true; error.value = null; elegida.value = null; pies.value = new Map();
    const ahora = ahoraMadrid();
    const q = {
      origen: { lat: o.lat, lon: o.lon }, destino: { lat: de.lat, lon: de.lon },
      dia: modo.value === 'ahora' ? ahora.dia : fecha.value,
      hora: modo.value === 'ahora' ? ahora.seg : aSeg(hora.value),
      modo: modo.value === 'llegar' ? 'llegar' as const : 'salir' as const,
    };
    try {
      await planificarTR(d, q, (ops, f) => { if (mio !== turno.current) return; opciones.value = ops; fase.value = f; calculando.value = false; });
    } catch (e) {
      if (mio !== turno.current) return;
      error.value = String((e as Error).message ?? e);
      opciones.value = null; fase.value = null;
    } finally {
      if (mio === turno.current) calculando.value = false;
    }
  }

  // Recalcula al cambiar origen, destino o la hora.
  useEffect(() => {
    if (!origen.value || !destino.value) { opciones.value = null; mapa.value?.plan(null); return; }
    if (guardarComo && destino.value && !destino.value.gps) {
      guardarLugar({ nombre: destino.value.nombre, lat: destino.value.lat, lon: destino.value.lon, etiqueta: guardarComo });
    }
    apuntarReciente({ tipo: 'lugar', lugar: { nombre: destino.value.nombre, lat: destino.value.lat, lon: destino.value.lon } });
    calcular();
    mapa.value?.encuadrar([[origen.value.lon, origen.value.lat], [destino.value.lon, destino.value.lat]]);
  }, [origen.value?.lat, origen.value?.lon, destino.value?.lat, destino.value?.lon, modo.value, modo.value === 'ahora' ? '' : hora.value, modo.value === 'ahora' ? '' : fecha.value]);

  // «Ahora»: refresca cada minuto para seguir el tiempo real.
  useEffect(() => {
    if (modo.value !== 'ahora') return;
    return cadaVisible(() => { if (origen.value && destino.value && !calculando.value) calcular(); }, 60000);
  }, [modo.value]);

  // Pinta la opción elegida (o la primera) y pide los trazados a pie.
  useEffect(() => {
    const ops = opciones.value;
    const k = elegida.value ?? 0;
    const op = ops?.[k];
    const m = mapa.value;
    if (!m || !op || !origen.value || !destino.value) { lineasPlan.value = null; return; }
    const ext = { o: [origen.value.lat, origen.value.lon] as [number, number], d: [destino.value.lat, destino.value.lon] as [number, number] };
    m.plan(op.it, pies.value, ext);
    lineasPlan.value = op.it.tramos.flatMap((t) => (t.tipo === 'vehiculo' ? [t.linea] : []));
    if (elegida.value !== null) {
      const pts: [number, number][] = [[ext.o[1], ext.o[0]], [ext.d[1], ext.d[0]]];
      for (const t of op.it.tramos) if (t.tipo === 'vehiculo') for (const s of [t.desde, t.hasta]) pts.push([d.red.paradas[s].lon, d.red.paradas[s].lat]);
      m.encuadrar(pts);
      // Trazados reales a pie (si el servicio responde).
      op.it.tramos.forEach(async (t, i) => {
        if (t.tipo !== 'pie' || pies.value.has(i) || t.metros < 60) return;
        const a = t.desde !== null ? [d.red.paradas[t.desde].lat, d.red.paradas[t.desde].lon] as [number, number] : ext.o;
        const b = t.hasta !== null ? [d.red.paradas[t.hasta].lat, d.red.paradas[t.hasta].lon] as [number, number] : ext.d;
        try {
          const r = await rutaPie(a, b);
          if (r.puntos) { const nm = new Map(pies.value); nm.set(i, r.puntos); pies.value = nm; }
        } catch { /* línea recta */ }
      });
    }
  }, [opciones.value, elegida.value, pies.value, mapa.value]);

  const intercambiar = () => { const o = origen.value; origen.value = destino.value; destino.value = o; };
  const ops = opciones.value;
  const sel = elegida.value !== null && ops ? ops[elegida.value] : null;

  return (
    <div class="planificador">
      <div class="ficha-cab">
        <button class="volver" onClick={() => (sel ? (elegida.value = null) : volver())} aria-label="Volver">‹</button>
        <h2 class="crece">{sel ? 'Tu ruta' : guardarComo ? `Elige ${guardarComo === 'casa' ? 'tu casa' : 'tu trabajo'}` : '¿A dónde vas?'}</h2>
      </div>

      {!sel && (
        <>
          <div class="campos">
            <div class="campos-col">
              <CampoLugar etiqueta="Desde" punto="o" valor={origen.value} cambiar={(s) => { origen.value = s; }} elegirMapa={() => { eligiendo.value = 'o'; }} />
              <CampoLugar etiqueta="Hasta" punto="d" valor={destino.value} cambiar={(s) => { destino.value = s; }} elegirMapa={() => { eligiendo.value = 'd'; }} autofoco={!destino.value} />
            </div>
            <button class="intercambiar" onClick={intercambiar} aria-label="Intercambiar origen y destino">⇅</button>
          </div>
          {eligiendo.value && <p class="nota eligiendo">Toca el mapa para elegir {eligiendo.value === 'o' ? 'el origen' : 'el destino'}. <button class="enlace" onClick={() => { eligiendo.value = null; hoja.value = 1; }}>Cancelar</button></p>}
          <div class="cuando-plan">
            <div class="seg">
              <button class={modo.value === 'ahora' ? 'on' : ''} onClick={() => { modo.value = 'ahora'; }}>Salir ahora</button>
              <button class={modo.value === 'salir' ? 'on' : ''} onClick={() => { modo.value = 'salir'; }}>Salir a las</button>
              <button class={modo.value === 'llegar' ? 'on' : ''} onClick={() => { modo.value = 'llegar'; }}>Llegar a las</button>
            </div>
            {modo.value !== 'ahora' && (
              <div class="fecha-hora">
                <input type="time" value={hora.value} onChange={(e) => { hora.value = (e.target as HTMLInputElement).value || hora.value; }} aria-label="Hora" />
                <input type="date" value={`${fecha.value.slice(0, 4)}-${fecha.value.slice(4, 6)}-${fecha.value.slice(6)}`} aria-label="Día"
                  onChange={(e) => { const v = (e.target as HTMLInputElement).value.replaceAll('-', ''); if (v.length === 8) fecha.value = v; }} />
              </div>
            )}
          </div>
        </>
      )}

      {error.value && !calculando.value && (
        <div class="error" role="alert">
          <p>No se ha podido calcular la ruta ({error.value}). Comprueba la conexión y vuelve a intentarlo.</p>
          <button class="boton" onClick={() => calcular()}>Reintentar</button>
        </div>
      )}
      {calculando.value && !ops && <p class="cargando"><span class="spinner" /> Buscando combinaciones…</p>}

      {!sel && ops && (
        <>
          <p class="nota fase">
            {fase.value === 'directo' ? <><Directo /> Ajustado con el tiempo real de las paradas de subida</>
              : fase.value === 'horario' && modo.value === 'ahora' ? <><span class="spinner peq" /> Consultando el tiempo real…</>
              : fase.value === 'sinDirecto' && modo.value === 'ahora' && ops.some((o) => o.it.viajes > 0) ? 'Según el horario oficial y los avisos vigentes (ahora no hay tiempo real de estas paradas)'
              : 'Según el horario oficial y los avisos vigentes'}
          </p>
          {ops.length === 0 ? <Vacio>No hay ninguna combinación en transporte público a esa hora. Prueba otra hora o un punto más cercano a una parada.</Vacio> : (
            <ul class="opciones">
              {ops.map((o, k) => <TarjetaOpcion o={o} ahora={modo.value === 'ahora' ? ahoraSeg.value : null} onClick={() => { elegida.value = k; hoja.value = 1; }} />)}
            </ul>
          )}
        </>
      )}

      {sel && origen.value && destino.value && <Detalle o={sel} origen={origen.value} destino={destino.value} />}
      {sel && <button class="boton secundario ancho" onClick={() => calcular()}>↻ Actualizar con el tiempo real</button>}
    </div>
  );
}

function resumenTramos(o: Opcion) {
  const d = datos.value!;
  return o.it.tramos.map((t, i) => (
    <>
      {i > 0 && <span class="sep">›</span>}
      {t.tipo === 'pie' ? <span class="pie-min">🚶{Math.max(1, Math.round((t.llega - t.sale) / 60))}</span> : <ChipLinea l={d.red.lineas[t.linea]} />}
    </>
  ));
}

function TarjetaOpcion({ o, ahora, onClick }: { o: Opcion; ahora: number | null; onClick: () => void }) {
  const it = o.it;
  const min = Math.round((it.llega - it.sale) / 60);
  const primero = it.tramos.find((t) => t.tipo === 'vehiculo') as Extract<Tramo, { tipo: 'vehiculo' }> | undefined;
  const salirEn = ahora !== null ? Math.round((it.sale - ahora) / 60) : null;
  return (
    <li class={`opcion estado-${o.estado}`} onClick={onClick} tabIndex={0} onKeyDown={(e) => { if (e.key === 'Enter') onClick(); }}>
      <div class="op-fila1">
        <strong class="op-horas">{hhmm(it.sale)} – {hhmm(it.llega)}</strong>
        <strong class="op-dur">{min >= 60 ? `${Math.floor(min / 60)} h ${min % 60} min` : `${min} min`}</strong>
      </div>
      <div class="op-tramos">{resumenTramos(o)}</div>
      <div class="op-fila3">
        {it.viajes === 0 ? <span class="estado">🚶 Andando todo el camino</span> : <Estado estado={o.estado} />}
        <small>
          {it.viajes > 1 ? `${it.viajes - 1} transbordo${it.viajes > 2 ? 's' : ''} · ` : ''}{Math.round(it.pie / 10) * 10} m a pie
          {primero && salirEn !== null && salirEn >= 0 && salirEn < 60 ? ` · sal en ${salirEn} min` : ''}
        </small>
      </div>
      {o.avisos.filter((a) => a.gravedad !== 'info').slice(0, 1).map((a) => <p class="op-aviso">⚠ {a.titulo}</p>)}
    </li>
  );
}

function Detalle({ o, origen, destino }: { o: Opcion; origen: Sitio; destino: Sitio }) {
  const d = datos.value!;
  const it = o.it;
  const tramos = it.tramos;
  return (
    <div class="detalle">
      <div class="det-resumen">
        <div class="op-fila1"><strong class="op-horas">{hhmm(it.sale)} – {hhmm(it.llega)}</strong><strong class="op-dur">{Math.round((it.llega - it.sale) / 60)} min</strong></div>
        <div class="op-tramos">{resumenTramos(o)}</div>
        {it.viajes > 0 && <Estado estado={o.estado} />}
      </div>
      {o.avisos.length > 0 && <div class="avisos-ficha">{o.avisos.map((a) => <TarjetaAviso a={a} />)}</div>}
      <ol class="pasos">
        <li class="paso extremo"><span class="hora">{hhmm(it.sale)}</span><span class="marca o" /><div><strong>{origen.nombre}</strong></div></li>
        {tramos.map((t, k) => {
          if (t.tipo === 'pie') {
            const hacia = t.hasta !== null ? d.red.paradas[t.hasta].nombre : destino.nombre;
            const min = Math.max(1, Math.round((t.llega - t.sale) / 60));
            return (
              <li class="paso pie">
                <span class="hora" /><span class="marca pie" />
                <div>🚶 Camina {min} min ({t.metros} m) hasta <strong>{hacia}</strong>
                  {t.hasta !== null && k < tramos.length - 1 && tramos[k + 1].tipo === 'vehiculo' && t.desde === null && <small>Sal a las {hhmm(t.sale)} para llegar con margen.</small>}
                </div>
              </li>
            );
          }
          const l = d.red.lineas[t.linea];
          const n = t.posBaja - t.posSube;
          const destinoViaje = d.red.destinos[d.tt.viajeDestino[t.viaje]];
          const vivo = o.vivos.has(t.viaje);
          const paradasIntermedias = Array.from(d.tt.patParadas.subarray(d.tt.patParadasIni[t.patron] + t.posSube + 1, d.tt.patParadasIni[t.patron] + t.posBaja)).map((s) => d.red.paradas[s].nombre);
          const verbo = l.op === 'fgv' ? (l.tipo === 0 ? `el tranvía ${l.corto}` : `el metro L${l.corto}`) : l.op === 'emt' ? `el autobús EMT ${l.corto}` : `el MetroBus ${l.corto}`;
          const tarde = t.retraso > 60;
          return (
            <li class="paso veh" style={{ '--c': l.color }}>
              <span class="hora">{hhmm(t.sale)}</span><span class="marca" />
              <div>
                <div class="paso-cab"><ChipLinea l={l} /> <span>Coge <strong>{verbo}</strong> dirección <strong>{destinoViaje}</strong></span></div>
                <div class="paso-sub">
                  en <strong>{d.red.paradas[t.desde].nombre}</strong>
                  {vivo ? <span class={`vivo-tag ${tarde ? 'tarde' : ''}`}><Directo /> {t.retraso > 60 ? `va ${Math.round(t.retraso / 60)} min tarde` : t.retraso < -60 ? `va ${Math.round(-t.retraso / 60)} min adelantado` : 'puntual'}</span> : <span class="prog-tag">programado</span>}
                </div>
                <details class="intermedias">
                  <summary>{n} parada{n === 1 ? '' : 's'} · {Math.round((t.llega - t.sale) / 60)} min</summary>
                  <ul>{paradasIntermedias.map((x) => <li>{x}</li>)}</ul>
                </details>
                <div class="paso-sub">Bájate en <strong>{d.red.paradas[t.hasta].nombre}</strong> a las {hhmm(t.llega)}</div>
                <small class="op-txt">{OPERADORES[l.op].nombre}</small>
              </div>
            </li>
          );
        })}
        <li class="paso extremo"><span class="hora">{hhmm(it.llega)}</span><span class="marca d" /><div><strong>{destino.nombre}</strong></div></li>
      </ol>
    </div>
  );
}

/** Campo de texto con sugerencias: mis lugares, paradas, lugares del mapa y coordenadas. */
function CampoLugar({ etiqueta, punto, valor, cambiar, elegirMapa, autofoco }: {
  etiqueta: string; punto: 'o' | 'd'; valor: Sitio | null; cambiar: (s: Sitio | null) => void; elegirMapa: () => void; autofoco?: boolean;
}) {
  const d = datos.value!;
  const texto = useSignal('');
  const editando = useSignal(false);
  const lugares = useSignal<Lugar[]>([]);
  const buscando = useSignal(false);
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => { if (autofoco) setTimeout(() => ref.current?.focus(), 80); }, []);

  useEffect(() => {
    const q = texto.value.trim();
    if (!editando.value || q.length < 3 || coordenadasDe(q)) { lugares.value = []; return; }
    const ctl = new AbortController();
    const t = setTimeout(async () => {
      buscando.value = true;
      try { lugares.value = (await buscarLugares(q, ctl.signal)).lugares; } catch { /* nada */ } finally { buscando.value = false; }
    }, 280);
    return () => { clearTimeout(t); ctl.abort(); };
  }, [texto.value, editando.value]);

  const q = normTexto(texto.value);
  const coords = coordenadasDe(texto.value);
  const guardados: LugarGuardado[] = almacen.value.lugares.filter((l) => !q || normTexto(l.nombre).includes(q) || (l.etiqueta && normTexto(l.etiqueta).includes(q)));
  const paradas = q.length >= 2 ? d.red.paradas.map((s, i) => ({ s, i })).filter(({ s }) => normTexto(s.nombre).includes(q) || s.cod === texto.value.trim()).slice(0, 5) : [];
  const elegir = (s: Sitio) => { cambiar(s); editando.value = false; texto.value = ''; ref.current?.blur(); };

  return (
    <div class={`campo ${editando.value ? 'abierto' : ''}`}>
      <span class={`marca-campo ${punto}`} />
      <input ref={ref} type="search" enterKeyHint="search" placeholder={punto === 'o' ? 'Origen' : 'Destino: dirección, sitio o coordenadas'} aria-label={etiqueta}
        value={editando.value ? texto.value : valor?.nombre ?? ''}
        onFocus={() => { editando.value = true; texto.value = valor && !valor.gps ? valor.nombre : ''; }}
        onInput={(e) => { texto.value = (e.target as HTMLInputElement).value; }}
        onBlur={() => setTimeout(() => { editando.value = false; }, 200)}
        onKeyDown={(e) => {
          if (e.key !== 'Enter') return;
          if (coords) elegir({ ...coords, nombre: `${coords.lat.toFixed(5)}, ${coords.lon.toFixed(5)}` });
          else if (lugares.value[0]) elegir({ lat: lugares.value[0].lat, lon: lugares.value[0].lon, nombre: lugares.value[0].nombre });
        }} />
      {editando.value && (
        <ul class="sugerencias" onMouseDown={(e) => e.preventDefault()}>
          {coords && <li onClick={() => elegir({ ...coords, nombre: `${coords.lat.toFixed(5)}, ${coords.lon.toFixed(5)}` })}>📌 Coordenadas {coords.lat.toFixed(5)}, {coords.lon.toFixed(5)}</li>}
          <li onClick={async () => { const p = posicion.value ?? (await pedirPosicion()); if (p) elegir({ ...p, nombre: 'Mi ubicación', gps: true }); }}>📍 Mi ubicación</li>
          <li onClick={() => { editando.value = false; elegirMapa(); }}>🗺️ Elegir en el mapa</li>
          {guardados.slice(0, 4).map((l) => <li onClick={() => elegir({ lat: l.lat, lon: l.lon, nombre: l.nombre })}>{l.etiqueta === 'casa' ? '🏠' : l.etiqueta === 'trabajo' ? '💼' : '⭐'} {l.nombre}</li>)}
          {lugares.value.map((l) => <li onClick={() => elegir({ lat: l.lat, lon: l.lon, nombre: l.nombre })}><span>📍 {l.nombre}</span><small>{l.detalle}</small></li>)}
          {paradas.map(({ s }) => <li onClick={() => elegir({ lat: s.lat, lon: s.lon, nombre: s.nombre })}><span><span class={`punto op-${s.op}`} /> {s.nombre}</span><small>Parada {OPERADORES[s.op].corto} {s.cod}</small></li>)}
          {buscando.value && <li class="tenue"><span class="spinner peq" /> Buscando lugares…</li>}
          {!buscando.value && q.length >= 3 && !coords && !lugares.value.length && !paradas.length && <li class="tenue">Sin resultados. Prueba con otra dirección o elige en el mapa.</li>}
        </ul>
      )}
    </div>
  );
}
