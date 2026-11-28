// Lee public/data/meta.json y lista los horarios que caducan en menos de N días (para abrir un issue).
// Salida: líneas «op|fin|días» y código 0 siempre (el Action decide qué hacer).
import { readFileSync } from 'node:fs';
import { ahoraMadrid, diaNum, OPERADORES, type FeedInfo } from '../shared/datos.ts';

const UMBRAL = +(process.argv[2] ?? 7);
const meta = JSON.parse(readFileSync(new URL('../public/data/meta.json', import.meta.url), 'utf8')) as { feeds: FeedInfo[] };
const hoy = diaNum(ahoraMadrid().dia);
const avisos = meta.feeds
  .map((f) => ({ ...f, dias: diaNum(f.end) - hoy }))
  .filter((f) => f.dias < UMBRAL);
for (const f of avisos) {
  console.log(`- **${OPERADORES[f.op].nombre}**: el horario publicado termina el ${f.end.slice(6)}/${f.end.slice(4, 6)}/${f.end.slice(0, 4)} (${f.dias < 0 ? `caducado hace ${-f.dias} días` : `quedan ${f.dias} días`}). Fuente: ${f.fuente}`);
}
