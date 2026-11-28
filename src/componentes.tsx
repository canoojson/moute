import type { ComponentChildren } from 'preact';
import type { Linea } from '../shared/datos.ts';
import { ahoraMadrid, fmtHora } from '../shared/datos.ts';
import { avisoVigente, type Aviso } from '../shared/tiempo-real.ts';

export function ChipLinea({ l, grande, onClick }: { l: Linea; grande?: boolean; onClick?: () => void }) {
  const txt = l.op === 'fgv' ? (l.tipo === 0 ? `T${l.corto}` : `L${l.corto}`) : l.corto;
  return (
    <span class={`chip-linea ${grande ? 'grande' : ''} op-${l.op} ${onClick ? 'pulsable' : ''}`} style={{ background: l.color, color: l.texto }} onClick={onClick}
      role={onClick ? 'button' : undefined} tabIndex={onClick ? 0 : undefined} title={l.largo}>
      {txt}
    </span>
  );
}

export function IconoOp({ op }: { op: Linea['op'] }) {
  const t = op === 'emt' ? 'EMT' : op === 'fgv' ? 'Metro' : 'MetroBus';
  return <span class={`icono-op op-${op}`}>{t}</span>;
}

export function Directo({ titulo = 'Tiempo real' }: { titulo?: string }) {
  return <span class="directo" title={titulo} aria-label={titulo}><i /></span>;
}

export function Estado({ estado }: { estado: 'directo' | 'programado' | 'afectado' }) {
  const txt = { directo: 'En directo', programado: 'Programado', afectado: 'Afectado por incidencia' }[estado];
  return <span class={`estado estado-${estado}`}>{estado === 'directo' ? <Directo /> : estado === 'afectado' ? '⚠' : '🕒'} {txt}</span>;
}

/** «en 3 min» / «ahora» / «15:42». */
export function Cuando({ seg, ahora, directo }: { seg: number; ahora: number; directo?: boolean }) {
  const min = Math.round((seg - ahora) / 60);
  if (min <= 0) return <span class={`cuando ${directo ? 'vivo' : ''}`}>{directo ? 'llegando' : 'ahora'}</span>;
  if (min < 60) return <span class={`cuando ${directo ? 'vivo' : ''}`}>{min}<small> min</small></span>;
  return <span class="cuando">{fmtHora(seg)}</span>;
}

export function Seccion({ titulo, extra, children }: { titulo: string; extra?: ComponentChildren; children: ComponentChildren }) {
  return (
    <section class="seccion">
      <header><h3>{titulo}</h3>{extra}</header>
      {children}
    </section>
  );
}

export function TarjetaAviso({ a, lineas }: { a: Aviso; lineas?: ComponentChildren }) {
  return (
    <article class={`aviso aviso-${a.gravedad}`}>
      <div class="aviso-cab">
        <span class="aviso-ico">{a.gravedad === 'corte' ? '⛔' : a.gravedad === 'afecta' ? '⚠️' : 'ℹ️'}</span>
        <strong>{a.titulo}</strong>
      </div>
      {a.texto && <p>{a.texto.length > 320 ? `${a.texto.slice(0, 320)}…` : a.texto}</p>}
      <div class="aviso-pie">
        {lineas}
        {a.desde && <small>{avisoVigente(a, ahoraMadrid().dia) ? `Desde ${a.desde}` : `A partir del ${a.desde}`}</small>}
        {a.url && <a href={a.url} target="_blank" rel="noopener">Ver en la web ↗</a>}
      </div>
    </article>
  );
}

export function Vacio({ children }: { children: ComponentChildren }) {
  return <p class="vacio">{children}</p>;
}

export function Cargando({ texto = 'Cargando…' }: { texto?: string }) {
  return <p class="cargando"><span class="spinner" /> {texto}</p>;
}
