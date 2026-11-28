import { describe, expect, it } from 'vitest';
import type { Parada } from '../shared/datos.ts';
import { planificar } from '../shared/planificador.ts';
import { h, horarioJuguete } from './fixture';

// Dos paradas de tranvía a ~1,1 km (como Parc Científic → Campus): ir andando llega antes
// que el siguiente tranvía, pero el tranvía también tiene que salir como opción.
const tt = horarioJuguete({
  numParadas: 2,
  viajes: [
    { linea: 0, paradas: [0, 1], horas: ['09:20', '09:23'] },
    { linea: 0, paradas: [0, 1], horas: ['09:40', '09:43'] },
  ],
});
const parada = (id: string, lat: number, lon: number) => ({ id, op: 'fgv', cod: id, nombre: id, lat, lon }) as unknown as Parada;
const paradas = [parada('a', 39.5152, -0.4224), parada('b', 39.5071, -0.4174)];

describe('planificador', () => {
  it('ofrece el tranvía aunque ir andando llegue antes (fallo Parc Científic → Campus)', () => {
    const its = planificar(tt, paradas, {
      origen: { lat: 39.5152, lon: -0.4224 }, destino: { lat: 39.5071, lon: -0.4174 },
      dia: '20261201', hora: h('09:00'), modo: 'salir',
    });
    expect(its.some((x) => x.viajes === 0)).toBe(true);
    const tranvia = its.find((x) => x.viajes > 0);
    expect(tranvia).toBeDefined();
    expect(tranvia!.llega).toBeGreaterThanOrEqual(h('09:23'));
  });

  it('sin transporte cerca solo devuelve el paseo y no se queda buscando', () => {
    const its = planificar(tt, paradas, {
      origen: { lat: 39.5152, lon: -0.4224 }, destino: { lat: 39.5071, lon: -0.4174 },
      dia: '20261201', hora: h('23:00'), modo: 'salir',
    });
    expect(its.length).toBe(1);
    expect(its[0].viajes).toBe(0);
  });
});
