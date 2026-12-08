// Analizadores puros de las respuestas de cada operadora (probados en test/parsers.test.ts).
import { paredMadridAUtc } from '../../shared/datos.ts';
import { gravedadDe, normLinea, type Aviso, type LlegadaRT, type VehiculoRT } from '../../shared/tiempo-real.ts';

const ENT: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
export function desescapar(s: string): string {
  return s
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&([a-z]+);/gi, (m, n) => ENT[n.toLowerCase()] ?? m);
}
export const textoPlano = (html: string) => desescapar(html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, '').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();

/** «5 min», «1 h 5 min», «Próximo», «En parada» → minutos. */
export function minutosDe(s: string): number | null {
  const t = s.toLowerCase();
  if (/pr[oó]xim|inminent|en parada|llegando|arribant|ara|ahora/.test(t)) return 0;
  const h = /(\d+)\s*h/.exec(t), m = /(\d+)\s*min/.exec(t);
  if (h || m) return (h ? +h[1] * 60 : 0) + (m ? +m[1] : 0);
  const hhmm = /(\d{1,2}):(\d{2})/.exec(t);
  if (hhmm) return null; // hora absoluta: la resuelve quien llama
  const solo = /^\s*(\d+)\s*'?\s*$/.exec(t);
  return solo ? +solo[1] : null;
}

// ---------------- EMT ----------------

/** XML del SAE del visor de EMT. */
export function emtLlegadas(xml: string): LlegadaRT[] {
  const out: LlegadaRT[] = [];
  for (const m of xml.matchAll(/<bus>([\s\S]*?)<\/bus>/g)) {
    const b = m[1];
    const campo = (n: string) => {
      const r = new RegExp(`<${n}>(?:<!\\[CDATA\\[)?([\\s\\S]*?)(?:\\]\\]>)?</${n}>`).exec(b);
      return r ? desescapar(r[1]).trim() : '';
    };
    if (campo('error')) continue;
    const linea = campo('linea');
    const min = minutosDe(campo('minutos'));
    if (!linea || min === null) continue;
    out.push({ linea: normLinea(linea), destino: campo('destino'), min });
  }
  return out;
}

/** Capa de seguimiento del Ayuntamiento (ArcGIS, outSR=4326). */
export function emtVehiculos(json: { features?: { attributes: Record<string, unknown>; geometry?: { x: number; y: number } }[] }): VehiculoRT[] {
  const out: VehiculoRT[] = [];
  for (const f of json.features ?? []) {
    if (!f.geometry) continue;
    const a = f.attributes;
    out.push({
      op: 'emt', id: String(a.gid ?? `${a.linea}-${f.geometry.x}`), linea: normLinea(String(a.linea ?? '')),
      lat: f.geometry.y, lon: f.geometry.x, destino: a.trayecto ? String(a.trayecto) : undefined,
      // «fecha» es la hora de Madrid escrita como si fuera UTC: se corrige para poder descartar posiciones viejas.
      ts: typeof a.fecha === 'number' ? paredMadridAUtc(a.fecha) : null,
    });
  }
  return out;
}

/** Página «Estado del servicio» de EMT. */
export function emtAvisos(html: string): Aviso[] {
  const out: Aviso[] = [];
  for (const m of html.matchAll(/<section class="estado-servicio">([\s\S]*?)<\/section>/g)) {
    const x = m[1];
    const a = /<h2><a[^>]*href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/.exec(x);
    const titulo = a ? textoPlano(a[2]) : '';
    if (!titulo) continue;
    const desc = /estado-servicio-descripcion-corta">([\s\S]*?)<\/div>\s*<\/div>/.exec(x);
    const texto = desc ? textoPlano(desc[1]) : '';
    const lineas = [...x.matchAll(/alt="L[ií]nea\s+([A-Za-z0-9]+)/g)].map((r) => normLinea(r[1]));
    const desde = /Desde:<\/strong>\s*([0-9/]+)/.exec(x)?.[1];
    const icono = /assets\/emt_([a-z]+)_icon/.exec(x)?.[1] ?? '';
    let gravedad = gravedadDe(`${titulo} ${texto}`);
    if (gravedad === 'info' && icono === 'incidencia') gravedad = 'afecta';
    out.push({ op: 'emt', id: `emt:${hash(titulo)}`, titulo, texto, lineas: [...new Set(lineas)], desde, url: a?.[1], gravedad });
  }
  return out;
}

// ---------------- Metrovalencia ----------------

/** HTML de «info-estacion» (dentro del JSON {html}). */
export function fgvLlegadas(html: string, ahoraSeg: number): LlegadaRT[] {
  const out: LlegadaRT[] = [];
  const bloques = html.split(/item--proximos/).slice(1);
  for (const b of bloques) {
    const linea = /linea-(\d+)/.exec(b)?.[1];
    const destino = /<div class="nombre-estacion">([\s\S]*?)<\/div>/.exec(b)?.[1];
    const espera = /class="minutos[^"]*">([\s\S]*?)<\/span>/.exec(b)?.[1] ?? /estacion__espera[^>]*>([\s\S]*?)<\/div>/.exec(b)?.[1];
    if (!linea || !destino || !espera) continue;
    const txt = textoPlano(espera);
    let min = minutosDe(txt);
    const hhmm = /(\d{1,2}):(\d{2})/.exec(txt);
    if (min === null && hhmm) {
      let d = +hhmm[1] * 3600 + +hhmm[2] * 60 - ahoraSeg;
      if (d < -3600) d += 86400;
      min = Math.max(0, Math.round(d / 60));
    }
    if (min === null) continue;
    out.push({ linea, destino: textoPlano(destino), min });
  }
  return out;
}

/** Avisos de Metrovalencia (action=alertas). */
export function fgvAvisos(html: string): Aviso[] {
  const out: Aviso[] = [];
  for (const m of html.matchAll(/<li class="lista-avisos__item[^"]*"([^>]*)>([\s\S]*?)<\/li>/g)) {
    const categoria = /data-categoria="([^"]*)"/.exec(m[1])?.[1] ?? '';
    const cuerpo = m[2];
    const titulo = textoPlano(/<h2[^>]*>([\s\S]*?)<\/h2>/.exec(cuerpo)?.[1] ?? /<h4[^>]*>([\s\S]*?)<\/h4>/.exec(cuerpo)?.[1] ?? '');
    const texto = textoPlano(cuerpo).replace(titulo, '').trim();
    if (!titulo && !texto) continue;
    const lineas = [...new Set([...cuerpo.matchAll(/linea-(\d+)/g)].map((r) => r[1]))];
    const url = /href="(https:\/\/www\.metrovalencia\.es[^"]*)"/.exec(cuerpo)?.[1];
    let gravedad = gravedadDe(`${titulo} ${texto}`, categoria);
    if (gravedad === 'info' && /incidencia|circulacion/.test(categoria)) gravedad = 'afecta';
    out.push({ op: 'fgv', id: `fgv:${hash(titulo + texto)}`, titulo: titulo || categoria, texto, lineas, url, gravedad });
  }
  return out;
}

// ---------------- MetroBus ----------------

interface MbEstimacion {
  line: string; route: string;
  estimations?: { vehicleId?: number | string; minutesToArrival?: number; ocupacion?: string; almex?: { latitude?: string; longitude?: string } }[];
}

export function mbLlegadas(json: MbEstimacion[]): LlegadaRT[] {
  const out: LlegadaRT[] = [];
  for (const l of Array.isArray(json) ? json : []) {
    for (const e of l.estimations ?? []) {
      if (typeof e.minutesToArrival !== 'number') continue;
      const lat = e.almex?.latitude ? +e.almex.latitude : undefined, lon = e.almex?.longitude ? +e.almex.longitude : undefined;
      out.push({
        linea: normLinea(l.line), destino: l.route, min: Math.max(0, e.minutesToArrival),
        vehiculo: e.vehicleId !== undefined ? String(e.vehicleId) : undefined,
        ...(lat && lon && isFinite(lat) && isFinite(lon) ? { lat, lon } : {}),
        ocupacion: e.ocupacion && e.ocupacion !== 'SIN DATOS' ? e.ocupacion.toLowerCase() : undefined,
      });
    }
  }
  return out;
}

/** Página de avisos de Met Go: cada aviso es un botón con enlace a un PDF. */
export function mbAvisos(html: string): Aviso[] {
  const out: Aviso[] = [];
  const fecha = /Actualizado a fecha\s*([0-9/]+)/.exec(textoPlano(html))?.[1];
  for (const m of html.matchAll(/<a[^>]*class="[^"]*vc_btn3[^"]*"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/g)) {
    const titulo = textoPlano(m[2]);
    if (!titulo || titulo.length < 6) continue;
    const lineas = [...new Set([...titulo.matchAll(/\b(\d{3}[A-Z]?N?)\b/g)].map((r) => normLinea(r[1])))];
    out.push({ op: 'mb', id: `mb:${hash(titulo)}`, titulo, texto: '', lineas, desde: fecha, url: m[1], gravedad: gravedadDe(titulo) === 'info' ? 'afecta' : gravedadDe(titulo) });
  }
  return out;
}

function hash(s: string): string {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0).toString(36);
}
