// Prueba el planificador con los datos reales desde la terminal.
// Uso: node tools/ruta.ts <lat,lon origen> <lat,lon destino> [AAAAMMDD] [HH:MM] [salir|llegar]
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'fflate';
import { ahoraMadrid, fmtHora, leerTt, type Red } from '../shared/datos.ts';
import { planificar } from '../shared/planificador.ts';

export function cargar() {
  const red = JSON.parse(readFileSync(new URL('../public/data/network.json', import.meta.url), 'utf8')) as Red;
  const bin = gunzipSync(new Uint8Array(readFileSync(new URL('../public/data/tt.bin.gz', import.meta.url))));
  const tt = leerTt(bin.buffer as ArrayBuffer, red.tt, red.paradas.length);
  return { red, tt };
}

export function describir(red: Red, it: ReturnType<typeof planificar>[number]): string {
  const min = (s: number) => Math.round(s / 60);
  const partes = it.tramos.map((t) => {
    if (t.tipo === 'pie') return `🚶 ${min(t.llega - t.sale)}′ (${t.metros} m)${t.hasta !== null ? ` → ${red.paradas[t.hasta].nombre}` : ''}`;
    const l = red.lineas[t.linea];
    return `${l.op.toUpperCase()} ${l.corto} ${fmtHora(t.sale)} ${red.paradas[t.desde].nombre} → ${fmtHora(t.llega)} ${red.paradas[t.hasta].nombre}`;
  });
  return `${fmtHora(it.sale)}–${fmtHora(it.llega)} (${min(it.llega - it.sale)} min, ${it.viajes} vehíc.)  ${partes.join('  ·  ')}`;
}

if (import.meta.main) {
  const [o, d, dia, hora, modo] = process.argv.slice(2);
  const [olat, olon] = o.split(',').map(Number), [dlat, dlon] = d.split(',').map(Number);
  const ahora = ahoraMadrid();
  const [hh, mm] = (hora ?? '').split(':').map(Number);
  const { red, tt } = cargar();
  const t0 = performance.now();
  const r = planificar(tt, red.paradas, {
    origen: { lat: olat, lon: olon }, destino: { lat: dlat, lon: dlon },
    dia: dia ?? ahora.dia, hora: hora ? hh * 3600 + mm * 60 : ahora.seg, modo: (modo as 'salir' | 'llegar') ?? 'salir',
  });
  console.log(`${r.length} opciones en ${(performance.now() - t0).toFixed(0)} ms`);
  for (const it of r) console.log('· ' + describir(red, it));
}
