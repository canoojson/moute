import { useSignal } from '@preact/signals';
import { useEffect } from 'preact/hooks';
import { ahoraMadrid, fmtHora, OPERADORES } from '../../shared/datos.ts';
import { emparejar, type Emparejada, type RespuestaLlegadas } from '../../shared/tiempo-real.ts';
import { ChipLinea, Cuando, Directo, Seccion, TarjetaAviso, Vacio } from '../componentes';
import { alternarParada, apuntarReciente, esFavParada, almacen } from '../lib/almacen';
import { avisosDeLinea, llegadas } from '../lib/api';
import { datos, paradasPatron, salidasParada, type Datos } from '../lib/datos';
import { ir, ruta, volver } from '../lib/ruta';
import { estadoSeguido, seguimiento } from '../lib/vehiculos';
import { mapa } from '../App';
import { cadaVisible } from '../lib/visible';

/** Más allá de esto, el «retraso» suele ser un emparejado aproximado: no se muestra como dato. */
const RETRASO_CREIBLE = 40 * 60;

interface Fila { linea: number | null; corto: string; destino: string; hora: number; directo: boolean; retraso: number | null; noPasa: boolean; viaje: number | null }

export function ParadaVista({ id }: { id: string }) {
  const d = datos.value!;
  const i = d.paradaIdx.get(id);
  const ahora = useSignal(ahoraMadrid());
  const rt = useSignal<RespuestaLlegadas | null>(null);
  const cargandoRt = useSignal(true);
  const filtroLinea = useSignal<number | null>(null);
  void almacen.value;
  // Vehículo elegido en la lista (#/parada/<id>?viaje=<n>): se sigue en el mapa y los demás se ocultan.
  const pv = Number(ruta.value.params.get('viaje') ?? NaN);
  const viajeSel = Number.isInteger(pv) && pv >= 0 && pv < d.tt.viajePatron.length ? pv : null;

  useEffect(() => {
    if (i === undefined) return;
    const s = d.red.paradas[i];
    apuntarReciente({ tipo: 'parada', id });
    let vivo = true;
    const cargar = async () => {
      try { const r = await llegadas(s.op, s.cod); if (vivo) rt.value = r; }
      catch { if (vivo) rt.value = { op: s.op, parada: s.cod, obtenido: Date.now(), llegadas: [], error: 'sin conexión' }; }
      finally { if (vivo) cargandoRt.value = false; }
      ahora.value = ahoraMadrid();
    };
    cargar();
    const parar = cadaVisible(cargar, 20000); // en pausa con la app en segundo plano
    return () => { vivo = false; parar(); };
  }, [id]);
  useEffect(() => {
    const m = mapa.value;
    if (i === undefined || !m) return;
    const s = d.red.paradas[i];
    m.plan(null); m.seleccionarLinea(null); m.marcarParada(i);
    m.m.easeTo({ center: [s.lon, s.lat], zoom: Math.max(m.m.getZoom(), 15.5), offset: [window.innerWidth >= 900 ? 200 : 0, window.innerWidth < 900 ? -140 : 0], duration: 500 });
    return () => { mapa.value?.marcarParada(null); };
  }, [id, mapa.value]);

  // Mientras se sigue un vehículo, la hora se refresca más a menudo (la cuenta atrás de la tarjeta).
  useEffect(() => {
    if (viajeSel === null) return;
    return cadaVisible(() => { ahora.value = ahoraMadrid(); }, 10000);
  }, [viajeSel]);
  // Al dejar de seguirlo (volver atrás o salir de la parada), vuelven todos los vehículos.
  useEffect(() => {
    if (viajeSel === null) return;
    return () => { seguimiento.value = null; mapa.value?.seleccionarLinea(null); };
  }, [viajeSel]);
  // Encuadre del vehículo y la parada, una vez por vehículo elegido.
  const encuadrado = useSignal<number | null>(null);
  const est = estadoSeguido.value;
  useEffect(() => {
    const m = mapa.value;
    if (viajeSel === null || !est || !m || i === undefined || encuadrado.value === viajeSel) return;
    encuadrado.value = viajeSel;
    const s = d.red.paradas[i];
    m.encuadrar([[est.lon, est.lat], [s.lon, s.lat]], 100);
  }, [viajeSel, est !== null, mapa.value]);
  useEffect(() => { if (viajeSel === null) encuadrado.value = null; }, [viajeSel]);

  if (i === undefined) return <div><button class="volver" onClick={volver}>‹ Volver</button><Vacio>Esa parada ya no existe en los horarios actuales.</Vacio></div>;
  const s = d.red.paradas[i];
  const { dia, seg } = ahora.value;

  // Programadas de la próxima hora y media + tiempo real emparejado.
  const prog = salidasParada(d, i, dia, seg - 60, seg + 5400, 60);
  let emp: Emparejada[] = [];
  let cancelados = new Set<number>();
  const hayRt = !!rt.value && !rt.value.error && rt.value.llegadas.length > 0;
  if (hayRt) {
    // Amplio: cada llegada del panel queda asociada a un viaje, así se puede seguir y se pinta en el mapa.
    const r = emparejar(d.red, d.tt, i, rt.value!.llegadas, dia, seg, { amplio: true });
    emp = r.emparejadas;
    cancelados = new Set(r.cancelados);
  }
  const lineasConRt = new Set(emp.map((e) => e.linea).filter((x) => x !== null));
  const filas: Fila[] = [];
  const usados = new Set<number>();
  for (const e of emp) {
    if (e.viaje !== null) usados.add(e.viaje);
    filas.push({ linea: e.linea, corto: e.llegada.linea, destino: e.llegada.destino || (e.viaje !== null ? d.red.destinos[d.tt.viajeDestino[e.viaje]] : ''), hora: e.hora, directo: true, retraso: e.retraso, noPasa: false, viaje: e.viaje });
  }
  const horizonteRt = Math.max(seg, ...emp.map((e) => e.hora));
  for (const x of prog) {
    if (usados.has(x.viaje)) continue;
    // Si la línea tiene datos en directo, las programadas que ya cubre el panel no se repiten.
    if (lineasConRt.has(x.linea) && x.hora <= horizonteRt && !cancelados.has(x.viaje)) continue;
    if (x.hora < seg - 30) continue;
    filas.push({ linea: x.linea, corto: d.red.lineas[x.linea].corto, destino: x.destino, hora: x.hora, directo: false, retraso: null, noPasa: cancelados.has(x.viaje), viaje: x.viaje });
  }
  filas.sort((a, b) => a.hora - b.hora);
  // Datos del vehículo seguido: su fila (si está en la lista), retraso del panel y GPS de la llegada.
  const filaSel = viajeSel !== null ? filas.find((f) => f.viaje === viajeSel) ?? null : null;
  const empSel = viajeSel !== null ? emp.find((e) => e.viaje === viajeSel) : undefined;
  const retrasoSel = filaSel?.directo ? filaSel.retraso : null;
  const gpsSel = empSel?.llegada.lat !== undefined && empSel.llegada.lon !== undefined ? { lat: empSel.llegada.lat, lon: empSel.llegada.lon } : null;
  if (viajeSel !== null) {
    const actual = seguimiento.peek();
    if (!actual || actual.viaje !== viajeSel || actual.retraso !== retrasoSel || actual.gps?.lat !== gpsSel?.lat || actual.gps?.lon !== gpsSel?.lon)
      queueMicrotask(() => { seguimiento.value = { viaje: viajeSel, retraso: retrasoSel, gps: gpsSel }; });
  }
  const visibles = filas.filter((f) => filtroLinea.value === null || f.linea === filtroLinea.value).slice(0, 25);
  const avs = [...new Set(s.lineas.flatMap((l) => avisosDeLinea(l)))];
  const fav = esFavParada(id);

  return (
    <div class="ficha">
      <div class="ficha-cab">
        <button class="volver" onClick={volver} aria-label="Volver">‹</button>
        <div class="crece">
          <small class={`op-txt op-${s.op}`}>{OPERADORES[s.op].nombre} · parada {s.cod}</small>
          <h2>{s.nombre}</h2>
        </div>
        <button class={`estrella ${fav ? 'on' : ''}`} onClick={() => alternarParada(id)} aria-pressed={fav} aria-label={fav ? 'Quitar de favoritos' : 'Añadir a favoritos'}>{fav ? '★' : '☆'}</button>
      </div>
      <div class="chips">
        <button class={`chip-filtro ${filtroLinea.value === null ? 'on' : ''}`} onClick={() => { filtroLinea.value = null; }}>Todas</button>
        {s.lineas.map((l) => (
          <span class={`envoltorio-chip ${filtroLinea.value === l ? 'on' : ''}`} onClick={() => { filtroLinea.value = filtroLinea.value === l ? null : l; }}>
            <ChipLinea l={d.red.lineas[l]} />
          </span>
        ))}
      </div>
      <div class="acciones">
        <button class="boton" onClick={() => ir(`ir?d=${s.lat},${s.lon}&dn=${encodeURIComponent(s.nombre)}`)}>➜ Cómo llegar</button>
        <button class="boton secundario" onClick={() => ir(`ir?o=${s.lat},${s.lon}&on=${encodeURIComponent(s.nombre)}`)}>Salir desde aquí</button>
      </div>

      {viajeSel !== null && <Seguido d={d} parada={empSel?.paradaRef ?? i} viaje={viajeSel} fila={filaSel} retraso={retrasoSel} ahora={seg} />}
      {viajeSel === null && <Seccion titulo="Próximas salidas" extra={
        <span class="fuente-rt">
          {cargandoRt.value ? 'consultando…' : hayRt ? <><Directo /> en directo</> : rt.value?.error ? 'sin tiempo real · horario' : 'horario programado'}
        </span>
      }>
        {!cargandoRt.value && rt.value?.error && <p class="nota">El tiempo real de {OPERADORES[s.op].corto} no responde ahora mismo ({rt.value.error}). Se muestra el horario programado.</p>}
        {visibles.length === 0 ? <Vacio>No hay salidas en la próxima hora y media.</Vacio> : (
          <ul class="salidas">
            {visibles.map((f) => {
              const l = f.linea !== null ? d.red.lineas[f.linea] : null;
              return (
                <li class={`salida ${f.noPasa ? 'no-pasa' : ''}`} onClick={() => {
                  // Con un viaje identificado y que sí pasa: seguir ese vehículo. Si no, la ficha de la línea.
                  if (f.viaje !== null && !f.noPasa) ir(`parada/${id}?viaje=${f.viaje}`);
                  else if (l) ir(`linea/${l.id}?parada=${id}${f.viaje !== null ? `&viaje=${f.viaje}` : ''}&hacia=${encodeURIComponent(f.destino)}`);
                }}>
                  {l ? <ChipLinea l={l} /> : <span class="chip-linea">{f.corto}</span>}
                  <span class="crece destino">{f.destino}
                    {f.noPasa && <small class="mal">Según el tiempo real, no pasa</small>}
                    {f.directo && f.retraso !== null && Math.abs(f.retraso) >= 60 && Math.abs(f.retraso) <= RETRASO_CREIBLE && <small class={f.retraso > 0 ? 'tarde' : 'pronto'}>{f.retraso > 0 ? `${Math.round(f.retraso / 60)} min tarde` : `${Math.round(-f.retraso / 60)} min antes`}</small>}
                    {!f.directo && !f.noPasa && <small class="prog">programado · {fmtHora(f.hora)}</small>}
                  </span>
                  <span class="cuando-caja">{f.directo && <Directo />}<Cuando seg={f.hora} ahora={seg} directo={f.directo} /></span>
                </li>
              );
            })}
          </ul>
        )}
      </Seccion>}
      {avs.length > 0 && (
        <details class="avisos-plegados" open={avs.some((a) => a.gravedad === 'corte')}>
          <summary>⚠ {avs.length} aviso{avs.length === 1 ? '' : 's'} en las líneas de esta parada</summary>
          <div class="avisos-ficha">{avs.map((a) => <TarjetaAviso a={a} />)}</div>
        </details>
      )}
    </div>
  );
}

/** Tarjeta del vehículo seguido: dónde está, cuánto le queda y su recorrido hasta la parada en el mapa. */
function Seguido({ d, parada, viaje, fila, retraso, ahora }: { d: Datos; parada: number; viaje: number; fila: Fila | null; retraso: number | null; ahora: number }) {
  const { tt, red } = d;
  const p = tt.viajePatron[viaje];
  const l = red.lineas[tt.patLinea[p]];
  const ps = paradasPatron(d, p);
  const est = estadoSeguido.value;
  const k = est?.k ?? -1;
  // Posición de esta parada en el recorrido, por delante del vehículo (las circulares pueden repetirla).
  const j = ps.findIndex((x, idx) => x === parada && idx > k);
  // Si la lista todavía lo anuncia (llegando o en menos de un minuto), está en la parada, no ha pasado.
  const enParada = est !== null && j < 0 && fila !== null && fila.hora >= ahora - 60;
  const yaPaso = est !== null && j < 0 && !enParada;
  const destino = fila?.destino || red.destinos[tt.viajeDestino[viaje]];
  // Hora de llegada: la de la lista (con directo) o la del horario más el retraso.
  const n = ps.length, filaH = tt.patHorasIni[p] + (viaje - tt.patViajesIni[p]) * n;
  const jH = j >= 0 ? j : ps.indexOf(parada);
  const hora = fila?.hora ?? (jH >= 0 ? tt.horas[filaH + jH] + (retraso ?? 0) : null);
  const directo = !!fila?.directo;

  // Recorrido que le queda hasta la parada, resaltado en el mapa.
  useEffect(() => {
    const m = mapa.value;
    if (!m || !est) return;
    if (j >= 0) m.resaltarTramo(p, Math.max(0, k), j);
    else m.seleccionarLinea(null);
  }, [mapa.value, p, k, j, est !== null]);

  const nombre = (idx: number) => red.paradas[ps[idx]].nombre;
  let donde = 'Calculando su posición…';
  if (est) {
    if (enParada) donde = 'Está llegando a tu parada.';
    else if (yaPaso) donde = 'Ya ha pasado por esta parada.';
    else if (est.estado === 'sin-salir') donde = `Aún no ha salido de ${nombre(0)}${est.sale !== undefined ? `: sale a las ${fmtHora(est.sale)}` : ''}.`;
    else if (est.estado === 'terminado') donde = `Ha llegado al final del recorrido (${nombre(n - 1)}).`;
    else {
      const faltan = j - k;
      donde = `Va entre ${nombre(k)} y ${nombre(k + 1)}. ${faltan <= 1 ? 'Tu parada es la siguiente.' : `Le quedan ${faltan} paradas hasta la tuya.`}`;
    }
  }
  const fuente = est?.fuente === 'gps' ? '● Posición real (GPS)'
    : est?.fuente === 'ajustada' ? '◐ Posición estimada con el retraso del panel en directo'
    : '○ Posición estimada según el horario';

  return (
    <section class="seguido">
      <div class="seguido-cab">
        <ChipLinea l={l} />
        <span class="crece destino">hacia {destino}</span>
        <span class="cuando-caja">{directo && <Directo />}{hora !== null && !yaPaso ? <Cuando seg={hora} ahora={ahora} directo={directo} /> : null}</span>
      </div>
      <p class="seguido-donde">{donde}</p>
      {est && !yaPaso && <p class="nota">{fuente}{retraso !== null && Math.abs(retraso) >= 60 && Math.abs(retraso) <= RETRASO_CREIBLE ? ` · va ${Math.round(Math.abs(retraso) / 60)} min ${retraso > 0 ? 'tarde' : 'antes'}` : ''}</p>}
      <p class="nota">En el mapa solo se ve este vehículo. Vuelve atrás para ver todos y elegir otro.</p>
      <div class="acciones">
        <button class="boton" onClick={volver}>‹ Ver todos los vehículos</button>
        <button class="boton secundario" onClick={() => ir(`linea/${l.id}?parada=${red.paradas[parada].id}&viaje=${viaje}&hacia=${encodeURIComponent(destino)}`)}>Ver la línea</button>
      </div>
    </section>
  );
}
