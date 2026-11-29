import { useSignal } from '@preact/signals';
import { useEffect } from 'preact/hooks';
import { ahoraMadrid, fmtHora, OPERADORES } from '../../shared/datos.ts';
import { emparejar, type Emparejada, type RespuestaLlegadas } from '../../shared/tiempo-real.ts';
import { ChipLinea, Cuando, Directo, Seccion, TarjetaAviso, Vacio } from '../componentes';
import { alternarParada, apuntarReciente, esFavParada, almacen } from '../lib/almacen';
import { avisosDeLinea, llegadas } from '../lib/api';
import { datos, salidasParada } from '../lib/datos';
import { ir, volver } from '../lib/ruta';
import { mapa } from '../App';
import { cadaVisible } from '../lib/visible';

interface Fila { linea: number | null; corto: string; destino: string; hora: number; directo: boolean; retraso: number | null; noPasa: boolean; viaje: number | null }

export function ParadaVista({ id }: { id: string }) {
  const d = datos.value!;
  const i = d.paradaIdx.get(id);
  const ahora = useSignal(ahoraMadrid());
  const rt = useSignal<RespuestaLlegadas | null>(null);
  const cargandoRt = useSignal(true);
  const filtroLinea = useSignal<number | null>(null);
  void almacen.value;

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

  if (i === undefined) return <div><button class="volver" onClick={volver}>‹ Volver</button><Vacio>Esa parada ya no existe en los horarios actuales.</Vacio></div>;
  const s = d.red.paradas[i];
  const { dia, seg } = ahora.value;

  // Programadas de la próxima hora y media + tiempo real emparejado.
  const prog = salidasParada(d, i, dia, seg - 60, seg + 5400, 60);
  let emp: Emparejada[] = [];
  let cancelados = new Set<number>();
  const hayRt = !!rt.value && !rt.value.error && rt.value.llegadas.length > 0;
  if (hayRt) {
    const r = emparejar(d.red, d.tt, i, rt.value!.llegadas, dia, seg);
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

      <Seccion titulo="Próximas salidas" extra={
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
                <li class={`salida ${f.noPasa ? 'no-pasa' : ''}`} onClick={() => l && ir(`linea/${l.id}?parada=${id}${f.viaje !== null ? `&viaje=${f.viaje}` : ''}&hacia=${encodeURIComponent(f.destino)}`)}>
                  {l ? <ChipLinea l={l} /> : <span class="chip-linea">{f.corto}</span>}
                  <span class="crece destino">{f.destino}
                    {f.noPasa && <small class="mal">Según el tiempo real, no pasa</small>}
                    {f.directo && f.retraso !== null && Math.abs(f.retraso) >= 60 && <small class={f.retraso > 0 ? 'tarde' : 'pronto'}>{f.retraso > 0 ? `${Math.round(f.retraso / 60)} min tarde` : `${Math.round(-f.retraso / 60)} min antes`}</small>}
                    {!f.directo && !f.noPasa && <small class="prog">programado · {fmtHora(f.hora)}</small>}
                  </span>
                  <span class="cuando-caja">{f.directo && <Directo />}<Cuando seg={f.hora} ahora={seg} directo={f.directo} /></span>
                </li>
              );
            })}
          </ul>
        )}
      </Seccion>
      {avs.length > 0 && (
        <details class="avisos-plegados" open={avs.some((a) => a.gravedad === 'corte')}>
          <summary>⚠ {avs.length} aviso{avs.length === 1 ? '' : 's'} en las líneas de esta parada</summary>
          <div class="avisos-ficha">{avs.map((a) => <TarjetaAviso a={a} />)}</div>
        </details>
      )}
    </div>
  );
}
