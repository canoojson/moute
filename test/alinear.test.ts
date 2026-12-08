// Encaje de paradas sobre el trazado: lazos, líneas circulares y paradas que el trazado no toca.
import { describe, expect, it } from 'vitest';
import { alinearParadas } from '../shared/alinear.ts';

// Unos 111 m por cada 0,001 de latitud.
const P = (lat: number, lon: number) => ({ lat, lon });

describe('alinearParadas', () => {
  it('línea circular: la primera parada va al principio del trazado y la última al final', () => {
    const tz: [number, number][] = [[0, 0], [0.01, 0], [0.01, 0.01], [0, 0.01], [0, 0]];
    const e = alinearParadas(tz, [P(0, 0), P(0.01, 0.005), P(0, 0)])!;
    expect(e.map((x) => Math.round(x.pos * 10) / 10)).toEqual([0, 1.5, 4]);
  });

  it('ida y vuelta por la misma calle: cada parada se engancha a su pasada', () => {
    // Va hacia el norte, da la vuelta y baja por la misma calle (a 10 m).
    const tz: [number, number][] = [[0, 0], [0.02, 0], [0.02, 0.0001], [0, 0.0001]];
    // Paradas: subiendo a 0,005 y 0,015, y bajando a 0,010 (más cerca de la acera de bajada).
    const e = alinearParadas(tz, [P(0.005, 0), P(0.015, 0), P(0.01, 0.0001)])!;
    expect(e[0].pos).toBeLessThan(1);
    expect(e[1].pos).toBeLessThan(1);
    expect(e[2].pos).toBeGreaterThan(2);
  });

  it('una parada lejos de cualquier punto del trazado → null', () => {
    expect(alinearParadas([[0, 0], [0.01, 0]], [P(0, 0), P(0.005, 0.02)])).toBeNull();
  });

  it('parada un poco desordenada respecto al trazado: no rompe el encaje y las posiciones no decrecen', () => {
    const tz: [number, number][] = [[0, 0], [0.01, 0], [0.02, 0]];
    const e = alinearParadas(tz, [P(0, 0), P(0.012, 0), P(0.011, 0), P(0.02, 0)])!;
    for (let k = 1; k < e.length; k++) expect(e[k].pos).toBeGreaterThanOrEqual(e[k - 1].pos);
  });
});
