// Calcula los 10 trayectos de VERIFICACION.md con el planificador (salida ahora o a la hora indicada).
// Uso: node tools/verificar.ts [AAAAMMDD HH:MM]
import { ahoraMadrid } from '../shared/datos.ts';
import { planificar } from '../shared/planificador.ts';
import { cargar, describir } from './ruta.ts';

export const TRAYECTOS: { nombre: string; o: [number, number]; d: [number, number] }[] = [
  { nombre: 'Benimaclet → Mercado de Ruzafa', o: [39.4845, -0.3600], d: [39.4627, -0.3745] },
  { nombre: 'Aeropuerto de València (estación) → Playa de la Malvarrosa', o: [39.4921, -0.4743], d: [39.4780, -0.3240] },
  { nombre: 'Paterna (centro) → Plaza del Ayuntamiento', o: [39.5025, -0.4402], d: [39.4699, -0.3763] },
  { nombre: 'Torrent (centro) → UPV', o: [39.4370, -0.4655], d: [39.4810, -0.3410] },
  { nombre: 'Estació del Nord → Ciudad de las Artes y las Ciencias', o: [39.4664, -0.3774], d: [39.4549, -0.3505] },
  { nombre: 'Burjassot (centro) → Hospital La Fe', o: [39.5090, -0.4127], d: [39.4446, -0.3756] },
  { nombre: 'Manises (centro) → Estadio de Mestalla', o: [39.4930, -0.4630], d: [39.4746, -0.3583] },
  { nombre: 'Mislata → El Cabanyal', o: [39.4757, -0.4170], d: [39.4700, -0.3290] },
  { nombre: 'Alboraia (centro) → Nuevo Centro', o: [39.5010, -0.3500], d: [39.4793, -0.3884] },
  { nombre: 'Quart de Poblet → Hospital Clínico', o: [39.4810, -0.4430], d: [39.4790, -0.3610] },
];

if (import.meta.main) {
  const { red, tt } = cargar();
  const a = ahoraMadrid();
  const [diaArg, horaArg] = process.argv.slice(2);
  const dia = diaArg ?? a.dia;
  const hora = horaArg ? horaArg.split(':').reduce((x, y) => x * 60 + +y, 0) * 60 : a.seg;
  for (const t of TRAYECTOS) {
    const r = planificar(tt, red.paradas, { origen: { lat: t.o[0], lon: t.o[1] }, destino: { lat: t.d[0], lon: t.d[1] }, dia, hora, modo: 'salir' });
    const mejor = r.filter((x) => x.viajes > 0).sort((x, y) => x.llega - y.llega)[0];
    console.log(`## ${t.nombre}`);
    console.log(mejor ? `   ${Math.round((mejor.llega - mejor.sale) / 60)} min · ${describir(red, mejor)}` : '   sin resultado');
  }
}
