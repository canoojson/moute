import { useSignal } from '@preact/signals';
import { useEffect } from 'preact/hooks';
import { ahoraMadrid, distM } from '../../shared/datos.ts';
import { ChipLinea, Cuando, Seccion, Vacio } from '../componentes';
import { almacen, borrarLugar, type LugarGuardado } from '../lib/almacen';
import { avisos } from '../lib/api';
import { datos, estadoFeeds, salidasParada } from '../lib/datos';
import { estadoGps, pedirPosicion, posicion } from '../lib/geo';
import { ir } from '../lib/ruta';
import { mapa } from '../App';
import { abrirTour } from '../lib/tour';

export const irA = (l: LugarGuardado) => ir(`ir?d=${l.lat.toFixed(6)},${l.lon.toFixed(6)}&dn=${encodeURIComponent(l.nombre)}`);

export function Inicio() {
  const d = datos.value!;
  const a = almacen.value;
  const ahora = useSignal(ahoraMadrid());
  useEffect(() => {
    const t = setInterval(() => { ahora.value = ahoraMadrid(); }, 30000);
    return () => clearInterval(t);
  }, []);
  useEffect(() => { mapa.value?.seleccionarLinea(null); mapa.value?.plan(null); mapa.value?.marcarParada(null); }, [mapa.value]);

  const feeds = estadoFeeds(d).filter((f) => f.caducado);
  const cortes = avisos.value.filter((x) => x.gravedad === 'corte');
  const p = posicion.value;
  const cerca = p
    ? d.red.paradas.map((s, i) => ({ i, dist: distM(p.lat, p.lon, s.lat, s.lon) })).filter((x) => x.dist < 700).sort((x, y) => x.dist - y.dist).slice(0, 8)
    : [];
  const casa = a.lugares.find((l) => l.etiqueta === 'casa'), trabajo = a.lugares.find((l) => l.etiqueta === 'trabajo');
  const otros = a.lugares.filter((l) => l !== casa && l !== trabajo);

  return (
    <div class="inicio">
      <button class="adonde" onClick={() => ir('ir')}>
        <span class="adonde-ico">➜</span>
        <span><strong>¿A dónde vas?</strong><small>Dirección, local, restaurante o coordenadas</small></span>
      </button>
      <div class="atajos">
        {([['casa', '🏠', 'Casa', casa], ['trabajo', '💼', 'Trabajo', trabajo]] as const).map(([k, ico, nombre, l]) => (
          <div class="atajo-caja">
            <button class="atajo" onClick={() => (l ? irA(l) : ir(`ir?guardar=${k}`))}>{ico} {l ? nombre : `Añadir ${k}`}</button>
            {l && <button class="atajo-editar" onClick={() => ir(`ir?guardar=${k}`)} aria-label={`Cambiar ${k}`} title={`Cambiar ${k}`}>✎</button>}
          </div>
        ))}
      </div>

      {feeds.map((f) => (
        <p class="alerta-feed">⚠ El horario oficial de {f.op === 'emt' ? 'EMT' : f.op === 'fgv' ? 'Metrovalencia' : 'MetroBus'} caducó el {f.end.slice(6)}/{f.end.slice(4, 6)}: las horas programadas pueden no ser correctas.</p>
      ))}
      {cortes.length > 0 && (
        <a class="banner-avisos corte" href="#/avisos">⛔ {cortes.length === 1 ? cortes[0].titulo : `${cortes.length} cortes de servicio ahora mismo`} <span>Ver ›</span></a>
      )}
      {!cortes.length && avisos.value.length > 0 && (
        <a class="banner-avisos" href="#/avisos">⚠ {avisos.value.filter((x) => x.gravedad !== 'info').length} avisos de desvíos e incidencias <span>Ver ›</span></a>
      )}

      {otros.length > 0 && (
        <Seccion titulo="Lugares guardados">
          <ul class="lista">
            {otros.map((l) => (
              <li class="fila" onClick={() => irA(l)}>
                <span class="ico">📍</span><span class="crece">{l.nombre}</span>
                <button class="x" aria-label="Quitar" onClick={(e) => { e.stopPropagation(); borrarLugar(l); }}>✕</button>
              </li>
            ))}
          </ul>
        </Seccion>
      )}

      {a.paradas.length > 0 && (
        <Seccion titulo="Paradas favoritas">
          <ul class="lista">
            {a.paradas.map((id) => {
              const i = d.paradaIdx.get(id);
              if (i === undefined) return null;
              const s = d.red.paradas[i];
              const prox = salidasParada(d, i, ahora.value.dia, ahora.value.seg - 30, ahora.value.seg + 3600 * 3, 3);
              return (
                <li class="fila" onClick={() => ir(`parada/${id}`)}>
                  <span class={`punto op-${s.op}`} />
                  <span class="crece"><strong>{s.nombre}</strong>
                    <span class="mini-salidas">{prox.map((x) => <span><ChipLinea l={d.red.lineas[x.linea]} /> <Cuando seg={x.hora} ahora={ahora.value.seg} /></span>)}</span>
                  </span>
                  <span class="flecha">›</span>
                </li>
              );
            })}
          </ul>
        </Seccion>
      )}

      {a.lineas.length > 0 && (
        <Seccion titulo="Líneas favoritas">
          <div class="chips">{a.lineas.map((id) => { const i = d.lineaIdx.get(id); return i === undefined ? null : <ChipLinea grande l={d.red.lineas[i]} onClick={() => ir(`linea/${id}`)} />; })}</div>
        </Seccion>
      )}

      <Seccion titulo="Cerca de ti" extra={!p && <button class="enlace" onClick={() => pedirPosicion()}>Usar mi ubicación</button>}>
        {!p && estadoGps.value === 'denegado' && <Vacio>No hay permiso de ubicación. Puedes activarlo en los ajustes del navegador.</Vacio>}
        {!p && estadoGps.value === 'buscando' && <Vacio>Buscando tu posición…</Vacio>}
        {!p && estadoGps.value === 'nada' && <Vacio>Activa la ubicación para ver las paradas que tienes al lado.</Vacio>}
        {p && !cerca.length && <Vacio>No hay paradas a menos de 700 m.</Vacio>}
        {p && cerca.length > 0 && (
          <ul class="lista">
            {cerca.map(({ i, dist }) => {
              const s = d.red.paradas[i];
              return (
                <li class="fila" onClick={() => ir(`parada/${s.id}`)}>
                  <span class={`punto op-${s.op}`} />
                  <span class="crece"><strong>{s.nombre}</strong>
                    <span class="chips peque">{s.lineas.slice(0, 8).map((l) => <ChipLinea l={d.red.lineas[l]} />)}</span>
                  </span>
                  <small class="dist">{Math.round(dist)} m</small>
                </li>
              );
            })}
          </ul>
        )}
      </Seccion>

      {a.recientes.length > 0 && (
        <Seccion titulo="Recientes">
          <ul class="lista">
            {a.recientes.slice(0, 6).map((r) => {
              if (r.tipo === 'lugar' && r.lugar) return <li class="fila" onClick={() => irA(r.lugar!)}><span class="ico">🕘</span><span class="crece">{r.lugar.nombre}</span></li>;
              if (r.tipo === 'parada' && r.id && d.paradaIdx.has(r.id)) {
                const s = d.red.paradas[d.paradaIdx.get(r.id)!];
                return <li class="fila" onClick={() => ir(`parada/${r.id}`)}><span class={`punto op-${s.op}`} /><span class="crece">{s.nombre}</span></li>;
              }
              if (r.tipo === 'linea' && r.id && d.lineaIdx.has(r.id)) {
                const l = d.red.lineas[d.lineaIdx.get(r.id)!];
                return <li class="fila" onClick={() => ir(`linea/${r.id}`)}><ChipLinea l={l} /><span class="crece">{l.largo}</span></li>;
              }
              return null;
            })}
          </ul>
        </Seccion>
      )}

      <footer class="pie-app">
        <button class="enlace" onClick={abrirTour}>❓ Ver el tour</button>
        <a href="#/info">Fuentes de datos, privacidad y versión</a>
      </footer>
    </div>
  );
}

export { distM };
