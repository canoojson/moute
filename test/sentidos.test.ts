import { describe, expect, it } from 'vitest';
import type { Red } from '../shared/datos.ts';
import { horarioSentido, paradasPatron, patronParaParada, sentidosLinea, viajesDesde } from '../src/lib/datos.ts';
import { horarioJuguete } from './fixture';

// Línea con dos ramales hacia el mismo destino (como la L4 hacia Dr. Lluch):
// principal 0 → 1 → 2 → 3 (3 viajes) y ramal 4 → 1 → 2 → 3 (1 viaje). Vuelta 3 → 2 → 1 → 4.
function red() {
  const tt = horarioJuguete({
    numParadas: 5, diaBase: '20261130',
    viajes: [
      { linea: 0, paradas: [0, 1, 2, 3], horas: ['08:00', '08:05', '08:10', '08:15'] },
      { linea: 0, paradas: [0, 1, 2, 3], horas: ['08:20', '08:25', '08:30', '08:35'] },
      { linea: 0, paradas: [0, 1, 2, 3], horas: ['08:40', '08:45', '08:50', '08:55'] },
      { linea: 0, paradas: [4, 1, 2, 3], horas: ['08:10', '08:15', '08:20', '08:25'] },
      { linea: 0, paradas: [3, 2, 1, 4], horas: ['09:00', '09:05', '09:10', '09:15'] },
    ],
  });
  const r = {
    lineas: [{ id: 'fgv:4', op: 'fgv', corto: '4', largo: '', color: '#0a0', texto: '#fff', tipo: 0 }],
    paradas: ['A', 'B', 'C', 'Dr. Lluch', 'Parc Científic'].map((nombre, i) => ({ id: `p${i}`, op: 'fgv', cod: `${i}`, nombre, lat: 39.5, lon: -0.37, lineas: [0] })),
    destinos: ['Dr. Lluch', 'Parc Científic'], trazados: [],
  } as unknown as Red;
  return { red: r, tt, paradaIdx: new Map(), lineaIdx: new Map() } as never;
}

describe('sentidos de una línea vistos desde una parada', () => {
  it('desde una parada de un ramal secundario se enseña ese ramal, no el principal', () => {
    const d = red();
    const ida = sentidosLinea(d, 0).find((s) => s.nombre === 'Dr. Lluch')!;
    expect(ida.paradas[0]).toBe(0); // el principal no pasa por Parc Científic
    expect(viajesDesde(d, ida, 4)).toBe(1);
    const p = patronParaParada(d, ida, 4);
    expect(paradasPatron(d, p)).toEqual([4, 1, 2, 3]);
    expect(horarioSentido(d, ida, 4, '20261130')).toHaveLength(1);
  });

  it('en la parada final de un sentido no sale nada (se cuenta como llegada)', () => {
    const d = red();
    const vuelta = sentidosLinea(d, 0).find((s) => s.nombre === 'Parc Científic')!;
    expect(viajesDesde(d, vuelta, 4)).toBe(0);
    expect(patronParaParada(d, vuelta, 4)).toBe(vuelta.principal);
  });
});
