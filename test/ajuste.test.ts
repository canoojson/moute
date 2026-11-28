import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { Red } from '../shared/datos.ts';
import { emparejar, type Emparejada } from '../shared/tiempo-real.ts';
import { paradasParaAjustar, retrasosPorViaje } from '../src/lib/ajuste.ts';
import { vehiculosEstimados } from '../src/lib/estimadas.ts';
import { cargar } from '../tools/ruta.ts';
import { horarioJuguete } from './fixture';

const e = (viaje: number, retraso: number, min: number): Emparejada => ({ llegada: { linea: '1', destino: '', min }, linea: 0, viaje, hora: 0, retraso });

describe('ajuste de posiciones estimadas con los paneles', () => {
  it('si un tren sale en varios paneles, manda la predicción más cercana', () => {
    const r = retrasosPorViaje([[e(7, 300, 12)], [e(7, 180, 2), e(8, 0, 5)]]);
    expect(r.get(7)).toBe(180);
    expect(r.get(8)).toBe(0);
  });

  it('un tren con retraso aparece más atrás en la vía', () => {
    // Línea recta norte-sur: A (39.50) → B (39.49) → C (39.48) → D (39.47), 5 min por tramo, salida 10:00.
    const tt = horarioJuguete({ numParadas: 4, diaBase: '20261214', viajes: [{ linea: 0, paradas: [0, 1, 2, 3], horas: ['10:00', '10:05', '10:10', '10:15'] }] });
    const red = {
      lineas: [{ id: 'fgv:1', op: 'fgv', corto: '1', largo: '', color: '#fc0', texto: '#fff', tipo: 1 }],
      paradas: [39.5, 39.49, 39.48, 39.47].map((lat, i) => ({ id: `p${i}`, op: 'fgv', cod: `${i}`, nombre: `Estación ${i}`, lat, lon: -0.37, lineas: [0] })),
      destinos: ['Estación 3'], trazados: [],
    } as unknown as Red;
    const d = { red, tt, paradaIdx: new Map(), lineaIdx: new Map() } as never;
    // 10:07: según horario está entre B y C (40 % del tramo). El panel de C dice «llega en 6 min» (programado 10:10 → 10:13: 3 min tarde).
    const ms = Date.parse('2026-12-14T10:07:00+01:00');
    const emp = emparejar(red, tt, 2, [{ linea: '1', destino: 'Estación 3', min: 6 }], '20261214', 10 * 3600 + 7 * 60);
    expect(emp.emparejadas[0].retraso).toBe(180);
    const sin = vehiculosEstimados(d, new Set([0]), undefined, ms)[0];
    const con = vehiculosEstimados(d, new Set([0]), retrasosPorViaje([emp.emparejadas]), ms)[0];
    expect(sin.lat).toBeCloseTo(39.486, 3); // 40 % entre B y C
    expect(con.lat).toBeCloseTo(39.492, 3); // con 3 min de retraso va como a las 10:04: entre A y B (80 %)
  });

  it.skipIf(!existsSync(new URL('../public/data/network.json', import.meta.url)))('vista general: pocas estaciones que cubren todas las líneas de metro y tranvía', () => {
    const { red, tt } = cargar();
    const d = { red, tt, paradaIdx: new Map(), lineaIdx: new Map() } as never;
    const fgv = red.lineas.map((l, i) => (l.op === 'fgv' ? i : -1)).filter((i) => i >= 0);
    const ps = paradasParaAjustar(d, fgv, true);
    expect(ps.length).toBeLessThanOrEqual(14);
    const cubiertas = new Set(ps.flatMap((p) => red.paradas[p].lineas));
    for (const l of fgv) expect(cubiertas.has(l), red.lineas[l].id).toBe(true);
  });
});
