import { useSignal } from '@preact/signals';
import { useEffect } from 'preact/hooks';
import { ahoraMadrid, fmtHora, OPERADORES } from '../../shared/datos.ts';
import { ChipLinea, Directo, Seccion, TarjetaAviso, Vacio } from '../componentes';
import { alternarLinea, apuntarReciente, esFavLinea, almacen } from '../lib/almacen';
import { avisosDeLinea } from '../lib/api';
import { datos, horarioSentido, mañana, paradasPatron, patronParaParada, sentidosLinea, viajesDesde, type Sentido } from '../lib/datos';
import { geometriaPatron } from '../mapa';
import { ir, ruta, volver } from '../lib/ruta';
import { resumenVehiculos } from '../lib/vehiculos';
import { mapa } from '../App';

const normalizar = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const fechaInput = (dia: string) => `${dia.slice(0, 4)}-${dia.slice(4, 6)}-${dia.slice(6)}`;

export function LineaVista({ id }: { id: string }) {
  const d = datos.value!;
  const li = d.lineaIdx.get(id);
  const sentidos = li !== undefined ? sentidosLinea(d, li) : [];
  const paradaParam = ruta.value.params.get('parada');
  const paradaPedida = paradaParam ? d.paradaIdx.get(paradaParam) : undefined;
  // Si venimos de una salida concreta, su viaje dice el sentido y el ramal.
  const viajeParam = Number(ruta.value.params.get('viaje') ?? NaN);
  const patronPedido = Number.isInteger(viajeParam) && viajeParam >= 0 && viajeParam < d.tt.viajePatron.length
    && d.tt.patLinea[d.tt.viajePatron[viajeParam]] === li ? d.tt.viajePatron[viajeParam] : null;
  const inicial = (() => {
    if (patronPedido !== null) { const k = sentidos.findIndex((s) => s.patrones.includes(patronPedido)); if (k >= 0) return k; }
    // Si no, el sentido cuyo destino coincide con el del panel; si tampoco, el que más sale de esa parada.
    const hacia = normalizar(ruta.value.params.get('hacia') ?? '');
    const desdeAqui = (s: Sentido) => paradaPedida === undefined || viajesDesde(d, s, paradaPedida) > 0;
    if (hacia) { const k = sentidos.findIndex((s) => desdeAqui(s) && normalizar(s.nombre) === hacia); if (k >= 0) return k; }
    if (paradaPedida === undefined) return 0;
    let mejor = 0, max = 0;
    sentidos.forEach((s, k) => { const n = viajesDesde(d, s, paradaPedida); if (n > max) { max = n; mejor = k; } });
    return mejor;
  })();
  const sentido = useSignal(inicial);
  const hoy = ahoraMadrid().dia;
  const dia = useSignal(hoy);
  const paradaHorario = useSignal<number | null>(paradaPedida ?? null);
  const pestaña = useSignal<'recorrido' | 'horario'>(paradaPedida !== undefined ? 'horario' : 'recorrido');
  void almacen.value;

  const s = sentidos[sentido.value];
  // Ramal que se enseña: el que pasa por la parada elegida (el principal puede no pasar por ella).
  const patron = s ? patronParaParada(d, s, paradaHorario.value, patronPedido) : -1;
  const paradas = s ? paradasPatron(d, patron) : [];
  useEffect(() => {
    if (li === undefined) return;
    apuntarReciente({ tipo: 'linea', id });
  }, [id]);
  useEffect(() => {
    if (li === undefined || !s) return;
    const m = mapa.value;
    m?.plan(null);
    m?.seleccionarLinea(li, s.patrones);
    m?.marcarParada(paradaHorario.value);
    m?.encuadrar(geometriaPatron(d, patron));
    return () => { mapa.value?.seleccionarLinea(null); mapa.value?.marcarParada(null); };
  }, [id, sentido.value, patron, mapa.value]);

  if (li === undefined || !s) return <div><button class="volver" onClick={volver}>‹ Volver</button><Vacio>Esa línea no tiene servicio en los horarios actuales.</Vacio></div>;
  const l = d.red.lineas[li];
  const fav = esFavLinea(id);
  const pHorario = paradaHorario.value !== null && paradas.slice(0, -1).includes(paradaHorario.value) ? paradaHorario.value : paradas[0];
  const horas = horarioSentido(d, s, pHorario, dia.value);
  const porHora = new Map<number, number[]>();
  for (const h of horas) { const k = Math.floor(h / 3600); porHora.set(k, [...(porHora.get(k) ?? []), h]); }
  const ahora = ahoraMadrid();
  const rv = resumenVehiculos.value;
  const avs = avisosDeLinea(li);

  return (
    <div class="ficha">
      <div class="ficha-cab">
        <button class="volver" onClick={volver} aria-label="Volver">‹</button>
        <ChipLinea l={l} grande />
        <div class="crece">
          <small class={`op-txt op-${l.op}`}>{OPERADORES[l.op].nombre}{l.empresa ? ` · ${l.empresa}` : ''}</small>
          <h2 class="h-linea">{l.largo || `Línea ${l.corto}`}</h2>
        </div>
        <button class={`estrella ${fav ? 'on' : ''}`} onClick={() => alternarLinea(id)} aria-pressed={fav} aria-label={fav ? 'Quitar de favoritos' : 'Añadir a favoritos'}>{fav ? '★' : '☆'}</button>
      </div>

      {sentidos.length > 1 && (
        <div class="sentidos" role="tablist">
          {sentidos.map((x, k) => <button role="tab" aria-selected={k === sentido.value} class={k === sentido.value ? 'on' : ''} onClick={() => { sentido.value = k; }}>Hacia {x.nombre}</button>)}
        </div>
      )}
      {rv && (
        <p class="nota vehic">
          {rv.directo > 0 ? <><Directo /> {rv.directo} {rv.directo === 1 ? 'vehículo' : 'vehículos'} en el mapa con su posición real</>
            : rv.estimados > 0 && rv.ajustados > 0 ? <>◐ {rv.estimados} en circulación · {rv.ajustados} con la posición ajustada con los paneles de llegada en directo (esta línea no publica GPS)</>
            : rv.estimados > 0 ? <>◌ {rv.estimados} en circulación según horario (posición estimada: esta línea no publica GPS)</>
            : 'Ahora mismo no hay vehículos en circulación.'}
        </p>
      )}
      {avs.length > 0 && <div class="avisos-ficha">{avs.map((a) => <TarjetaAviso a={a} />)}</div>}

      <div class="pestañas" role="tablist">
        <button role="tab" aria-selected={pestaña.value === 'recorrido'} class={pestaña.value === 'recorrido' ? 'on' : ''} onClick={() => { pestaña.value = 'recorrido'; }}>Recorrido</button>
        <button role="tab" aria-selected={pestaña.value === 'horario'} class={pestaña.value === 'horario' ? 'on' : ''} onClick={() => { pestaña.value = 'horario'; }}>Horario</button>
      </div>

      {pestaña.value === 'recorrido' ? (
        <ol class="recorrido" style={{ '--c': l.color }}>
          {paradas.map((p) => {
            const st = d.red.paradas[p];
            const otras = st.lineas.filter((x) => x !== li && d.red.lineas[x].op !== l.op).slice(0, 4);
            return (
              <li onClick={() => ir(`parada/${st.id}`)}>
                <span class="nodo" />
                <span class="crece">{st.nombre}</span>
                <span class="chips peque">{otras.map((x) => <ChipLinea l={d.red.lineas[x]} />)}</span>
              </li>
            );
          })}
        </ol>
      ) : (
        <Seccion titulo="Horario">
          <div class="controles-horario">
            <div class="seg">
              <button class={dia.value === hoy ? 'on' : ''} onClick={() => { dia.value = hoy; }}>Hoy</button>
              <button class={dia.value === mañana(hoy) ? 'on' : ''} onClick={() => { dia.value = mañana(hoy); }}>Mañana</button>
              <input type="date" value={fechaInput(dia.value)} aria-label="Otro día"
                onChange={(e) => { const v = (e.target as HTMLInputElement).value.replaceAll('-', ''); if (v.length === 8) dia.value = v; }} />
            </div>
            <label class="selector">
              Desde
              <select value={pHorario} onChange={(e) => { paradaHorario.value = +(e.target as HTMLSelectElement).value; mapa.value?.marcarParada(paradaHorario.value); }}>
                {paradas.slice(0, -1).map((p) => <option value={p}>{d.red.paradas[p].nombre}</option>)}
              </select>
            </label>
          </div>
          {horas.length === 0 ? <Vacio>Sin servicio ese día desde esta parada.</Vacio> : (
            <table class="horario">
              <tbody>
                {[...porHora.entries()].map(([h, hs]) => (
                  <tr>
                    <th>{String(h % 24).padStart(2, '0')}</th>
                    <td>{hs.map((x) => <span class={dia.value === ahora.dia && x < ahora.seg ? 'pasada' : ''}>{fmtHora(x).slice(3)}</span>)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <p class="nota">{horas.length} salidas · horario oficial programado ({OPERADORES[l.op].corto}).</p>
        </Seccion>
      )}
    </div>
  );
}
