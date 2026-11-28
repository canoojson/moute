import { useSignal } from '@preact/signals';
import { useEffect, useRef } from 'preact/hooks';
import { OPERADORES } from '../../shared/datos.ts';
import { normTexto } from '../../shared/tiempo-real.ts';
import { ChipLinea } from '../componentes';
import { buscarLugares, type Lugar } from '../lib/api';
import { datos } from '../lib/datos';
import { ir } from '../lib/ruta';
import { coordenadasDe } from './Planificador';

/** Buscador a pantalla completa: líneas, paradas y lugares. */
export function Buscador({ cerrar }: { cerrar: () => void }) {
  const d = datos.value!;
  const q = useSignal('');
  const lugares = useSignal<Lugar[]>([]);
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => { ref.current?.focus(); const esc = (e: KeyboardEvent) => e.key === 'Escape' && cerrar(); addEventListener('keydown', esc); return () => removeEventListener('keydown', esc); }, []);
  useEffect(() => {
    const t = q.value.trim();
    if (t.length < 3 || coordenadasDe(t)) { lugares.value = []; return; }
    const ctl = new AbortController();
    const tm = setTimeout(() => buscarLugares(t, ctl.signal).then((r) => { lugares.value = r.lugares; }).catch(() => {}), 300);
    return () => { clearTimeout(tm); ctl.abort(); };
  }, [q.value]);

  const n = normTexto(q.value);
  const tq = q.value.trim().toUpperCase().replace(/^(L|LINEA|LÍNEA)\s*/i, '');
  const lineas = n ? d.red.lineas.map((l, i) => ({ l, i })).filter(({ l }) => l.corto.toUpperCase() === tq || (n.length >= 3 && normTexto(l.largo).includes(n))).slice(0, 8) : [];
  const paradas = n.length >= 2 ? d.red.paradas.filter((s) => normTexto(s.nombre).includes(n) || s.cod === q.value.trim()).slice(0, 12) : [];
  const coords = coordenadasDe(q.value);
  const elegir = (hash: string) => { cerrar(); ir(hash); };

  return (
    <div class="buscador" role="dialog" aria-label="Buscar">
      <div class="buscador-barra">
        <button class="volver" onClick={cerrar} aria-label="Cerrar">‹</button>
        <input ref={ref} type="search" placeholder="Parada, línea, lugar o dirección…" value={q.value} onInput={(e) => { q.value = (e.target as HTMLInputElement).value; }}
          onKeyDown={(e) => { if (e.key === 'Enter') { if (coords) elegir(`ir?d=${coords.lat},${coords.lon}`); else if (lugares.value[0]) { const l = lugares.value[0]; elegir(`ir?d=${l.lat},${l.lon}&dn=${encodeURIComponent(l.nombre)}`); } } }} />
      </div>
      <div class="buscador-res">
        {coords && <button class="res" onClick={() => elegir(`ir?d=${coords.lat},${coords.lon}`)}>📌 Ir a las coordenadas {coords.lat.toFixed(5)}, {coords.lon.toFixed(5)}</button>}
        {lineas.length > 0 && <h4>Líneas</h4>}
        {lineas.map(({ l }) => <button class="res" onClick={() => elegir(`linea/${l.id}`)}><ChipLinea l={l} /> <span>{l.largo}</span><small>{OPERADORES[l.op].corto}</small></button>)}
        {paradas.length > 0 && <h4>Paradas y estaciones</h4>}
        {paradas.map((s) => (
          <button class="res" onClick={() => elegir(`parada/${s.id}`)}>
            <span class={`punto op-${s.op}`} /> <span>{s.nombre}</span>
            <span class="chips peque">{s.lineas.slice(0, 5).map((l) => <ChipLinea l={d.red.lineas[l]} />)}</span>
          </button>
        ))}
        {lugares.value.length > 0 && <h4>Lugares · cómo llegar</h4>}
        {lugares.value.map((l) => <button class="res" onClick={() => elegir(`ir?d=${l.lat},${l.lon}&dn=${encodeURIComponent(l.nombre)}`)}>📍 <span>{l.nombre}</span><small>{l.detalle}</small></button>)}
        {!n && <p class="nota">Escribe el nombre de una parada, el número de una línea («19», «L3», «150»), un sitio («Mercado Central», «La Pepica») o pega unas coordenadas.</p>}
      </div>
    </div>
  );
}
