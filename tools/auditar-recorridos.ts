// Auditoría de recorridos: comprueba que el trazado de cada variante (patrón) de cada línea pasa por sus
// paradas en orden y sin rodeos raros. Uso: node tools/auditar-recorridos.ts [--todo]
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { alinearParadas } from '../shared/alinear.ts';
import { decodificarPolyline, distM, leerTt, type Red } from '../shared/datos.ts';

type LL = [number, number];
const dir = new URL('../public/data/', import.meta.url);
const red = JSON.parse(readFileSync(new URL('network.json', dir), 'utf8')) as Red;
const bin = gunzipSync(readFileSync(new URL('tt.bin.gz', dir)));
const tt = leerTt(bin.buffer.slice(bin.byteOffset, bin.byteOffset + bin.byteLength), red.tt, red.paradas.length);

function largo(p: LL[], a: number, b: number) {
  const punto = (x: number): LL => { const i = Math.min(Math.floor(x), p.length - 2), f = x - i; return [p[i][0] + (p[i + 1][0] - p[i][0]) * f, p[i][1] + (p[i + 1][1] - p[i][1]) * f]; };
  const pts: LL[] = [punto(a)];
  for (let i = Math.floor(a) + 1; i <= Math.floor(b) && i < p.length; i++) pts.push(p[i]);
  pts.push(punto(b));
  let s = 0; for (let i = 1; i < pts.length; i++) s += distM(pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1]);
  return s;
}

const problemas: { linea: string; patron: number; motivo: string }[] = [];
let revisados = 0;
for (let p = 0; p < tt.patLinea.length; p++) {
  revisados++;
  const l = red.lineas[tt.patLinea[p]];
  const nombre = `${l.op.toUpperCase()} ${l.corto}`;
  const ps = Array.from(tt.patParadas.subarray(tt.patParadasIni[p], tt.patParadasIni[p + 1])).map((i) => red.paradas[i]);
  const desc = `${ps[0].nombre} → ${ps.at(-1)!.nombre} (${ps.length} paradas)`;
  const tz = tt.patTrazado[p];
  if (tz < 0) { problemas.push({ linea: nombre, patron: p, motivo: `sin trazado, se dibuja en rectas · ${desc}` }); continue; }
  const pts = decodificarPolyline(red.trazados[tz]);
  // Igual que la app (src/lib/geometria.ts): máximo de los primeros 30 viajes.
  const n = ps.length, fila0 = tt.patHorasIni[p], segs = new Array<number>(n).fill(0);
  for (let v = 0; v < Math.min(30, tt.patViajesIni[p + 1] - tt.patViajesIni[p]); v++) for (let k = 1; k < n; k++) segs[k] = Math.max(segs[k], tt.horas[fila0 + v * n + k] - tt.horas[fila0 + v * n + k - 1]);
  const enc = alinearParadas(pts, ps, 400, segs);
  let fallo = '';
  if (!enc) {
    // Para el informe: la primera parada que queda lejos de cualquier punto del trazado.
    const k = ps.findIndex((s) => !alinearParadas(pts, [s], 400));
    fallo = k >= 0 ? `parada ${k + 1}/${ps.length} «${ps[k].nombre}» a más de 400 m del trazado → se dibuja en rectas` : 'las paradas no encajan en orden sobre el trazado → se dibuja en rectas';
  }
  const pos = enc?.map((e) => e.pos) ?? [];
  enc?.forEach((e, k) => {
    const umbral = l.op === 'fgv' ? 150 : 80;
    if (e.d > umbral) problemas.push({ linea: nombre, patron: p, motivo: `parada «${ps[k].nombre}» a ${Math.round(e.d)} m del trazado · ${desc}` });
  });
  if (fallo) { problemas.push({ linea: nombre, patron: p, motivo: `${fallo} · ${desc}` }); continue; }
  for (let k = 0; k < ps.length - 1; k++) {
    const recta = distM(ps[k].lat, ps[k].lon, ps[k + 1].lat, ps[k + 1].lon);
    const via = largo(pts, pos[k], pos[k + 1]);
    // Un rodeo es sospechoso si además el horario no le da tiempo (a más de 15 m/s, 54 km/h de media).
    if (via > 3 * recta + 800 && via > 15 * Math.max(segs[k + 1], 1)) problemas.push({ linea: nombre, patron: p, motivo: `tramo «${ps[k].nombre}» → «${ps[k + 1].nombre}»: ${Math.round(via)} m por el trazado frente a ${Math.round(recta)} m en recta · ${desc}` });
  }
}
console.log(`Revisadas ${revisados} variantes de ${red.lineas.length} líneas.`);
const porOp: Record<string, number> = {};
for (const x of problemas) porOp[x.linea.split(' ')[0]] = (porOp[x.linea.split(' ')[0]] ?? 0) + 1;
console.log(`Problemas: ${problemas.length}`, porOp);
for (const x of problemas) console.log(`- ${x.linea} [p${x.patron}] ${x.motivo}`);
