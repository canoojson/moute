import { useEffect } from 'preact/hooks';
import { OPERADORES, type Operador } from '../../shared/datos.ts';
import { normLinea } from '../../shared/tiempo-real.ts';
import { ChipLinea, Cargando, TarjetaAviso, Vacio } from '../componentes';
import { avisos, avisosCargados, erroresAvisos, refrescarAvisos } from '../lib/api';
import { datos } from '../lib/datos';
import { ir, volver } from '../lib/ruta';
import { mapa } from '../App';

export function Avisos() {
  const d = datos.value!;
  useEffect(() => { refrescarAvisos(); }, []);
  useEffect(() => { mapa.value?.plan(null); mapa.value?.seleccionarLinea(null); }, [mapa.value]);
  const orden = { corte: 0, afecta: 1, info: 2 } as const;
  return (
    <div class="ficha">
      <div class="ficha-cab"><button class="volver" onClick={volver} aria-label="Volver">‹</button><h2 class="crece">Avisos e incidencias</h2></div>
      <p class="nota">Recogidos de las webs de EMT, Metrovalencia y Met Go cada pocos minutos. Los cortes se tienen en cuenta al calcular rutas.</p>
      {!avisosCargados.value && <Cargando />}
      {(['fgv', 'emt', 'mb'] as Operador[]).map((op) => {
        const lista = avisos.value.filter((a) => a.op === op).sort((a, b) => orden[a.gravedad] - orden[b.gravedad]);
        return (
          <section class="seccion">
            <header><h3>{OPERADORES[op].nombre}</h3></header>
            {erroresAvisos.value[op] && <p class="nota">No se han podido leer los avisos ({erroresAvisos.value[op]}).</p>}
            {avisosCargados.value && !erroresAvisos.value[op] && !lista.length && <Vacio>Sin avisos publicados.</Vacio>}
            {lista.map((a) => (
              <TarjetaAviso a={a} lineas={<span class="chips peque">{a.lineas.map((c) => {
                const i = d.red.lineas.findIndex((l) => l.op === op && normLinea(l.corto) === normLinea(c));
                return i >= 0 ? <ChipLinea l={d.red.lineas[i]} onClick={() => ir(`linea/${d.red.lineas[i].id}`)} /> : null;
              })}</span>} />
            ))}
          </section>
        );
      })}
    </div>
  );
}
