import { describe, expect, it } from 'vitest';
import type { Red } from '../shared/datos.ts';
import { raptor } from '../shared/raptor.ts';
import { emparejar, overlayDesde, restriccionesDeAvisos, type Aviso } from '../shared/tiempo-real.ts';
import { h, horarioJuguete } from './fixture';

// Línea 0 «19»: A(0) → B(1) → C(2) → D(3), cada 10 min de 08:00 a 08:50. Línea 1 «32»: E(4) → C(2), 08:30.
const viajes = Array.from({ length: 6 }, (_, i) => ({
  linea: 0, paradas: [0, 1, 2, 3],
  horas: [0, 5, 10, 15].map((d) => { const m = 8 * 60 + i * 10 + d; return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`; }),
}));
const tt = horarioJuguete({ numParadas: 5, viajes: [...viajes, { linea: 1, paradas: [4, 2], horas: ['08:30', '08:40'] }] });
const parada = (nombre: string, lineas: number[]) => ({ id: nombre, op: 'emt' as const, cod: nombre, nombre, lat: 0, lon: 0, lineas });
const red = {
  lineas: [
    { id: 'emt:19', op: 'emt', corto: '19', largo: '', color: '#f00', texto: '#fff', tipo: 3 },
    { id: 'emt:32', op: 'emt', corto: '32', largo: '', color: '#f00', texto: '#fff', tipo: 3 },
  ],
  paradas: [parada('Alameda', [0]), parada('Blasco Ibáñez', [0]), parada('Colón', [0, 1]), parada('Doctor Lluch', [0]), parada('Eduardo Boscá', [1])],
  destinos: ['Doctor Lluch'],
} as unknown as Red;
const DIA = '20261201';

describe('emparejar tiempo real con el horario', () => {
  it('asigna retrasos al viaje correcto', () => {
    // A las 08:07 en B: el de las 08:05 va 4 min tarde (llega en 2 min) y el de las 08:15 llega a su hora.
    const r = emparejar(red, tt, 1, [{ linea: '19', destino: 'Dr. Lluch', min: 2 }, { linea: '19', destino: 'Dr. Lluch', min: 8 }], DIA, h('08:07'));
    expect(r.emparejadas.map((e) => e.retraso)).toEqual([240, 0]);
    expect(r.cancelados).toEqual([]);
  });

  it('detecta un viaje que no va a pasar', () => {
    // A las 08:07 en B el panel anuncia 18 y 28 min: el de las 08:15 no aparece pero sí los de 08:25 y 08:35.
    const r = emparejar(red, tt, 1, [{ linea: '19', destino: 'Doctor Lluch', min: 18 }, { linea: '19', destino: 'Doctor Lluch', min: 28 }], DIA, h('08:07'));
    expect(r.emparejadas.map((e) => e.retraso)).toEqual([0, 0]);
    expect(r.cancelados).toHaveLength(1);
    const ov = overlayDesde([r]);
    // Con ese viaje cancelado, de B a D saliendo a las 08:07 se llega a las 08:35 en vez de 08:25.
    const it = raptor(tt, { dia: DIA, salida: h('08:07'), origen: [{ parada: 1, seg: 0, metros: 0 }], destino: [{ parada: 3, seg: 0, metros: 0 }], overlay: ov });
    expect(it[0].llega).toBe(h('08:35'));
  });

  it('ignora líneas desconocidas sin romperse', () => {
    const r = emparejar(red, tt, 1, [{ linea: '99', destino: 'X', min: 3 }], DIA, h('08:07'));
    expect(r.emparejadas[0].viaje).toBeNull();
  });
});

describe('avisos → restricciones', () => {
  const aviso = (texto: string, lineas: string[], gravedad: Aviso['gravedad'] = 'corte'): Aviso => ({ op: 'emt', id: 'x', titulo: texto, texto: '', lineas, gravedad });

  it('corte entre dos paradas citadas → tramo cortado', () => {
    const { overlay, afectadas } = restriccionesDeAvisos(red, tt, [aviso('Servicio interrumpido entre Blasco Ibáñez y Colón', ['19'])]);
    expect(afectadas.get(0)).toHaveLength(1);
    expect(overlay.tramos?.get(0)?.has('1>2')).toBe(true);
    // De A a D ya no se puede ir directo por la 19; de A a B sí.
    const q = (o: number, d: number) => raptor(tt, { dia: DIA, salida: h('07:55'), origen: [{ parada: o, seg: 0, metros: 0 }], destino: [{ parada: d, seg: 0, metros: 0 }], overlay });
    expect(q(0, 3)).toHaveLength(0);
    expect(q(0, 1)[0].llega).toBe(h('08:05'));
  });

  it('un aviso que aún no ha empezado no afecta a las rutas de hoy', () => {
    const futuro = { ...aviso('Servicio interrumpido entre Blasco Ibáñez y Colón', ['19']), desde: '04/12/2026' };
    const hoy = restriccionesDeAvisos(red, tt, [futuro], '20261128');
    expect(hoy.afectadas.size).toBe(0);
    expect(hoy.overlay.tramos?.size ?? 0).toBe(0);
    expect(restriccionesDeAvisos(red, tt, [futuro], '20261204').afectadas.get(0)).toHaveLength(1);
    expect(restriccionesDeAvisos(red, tt, [{ ...futuro, desde: '28/11/2026' }], '20261128').afectadas.get(0)).toHaveLength(1);
  });

  it('suspensión de toda la línea', () => {
    const { overlay } = restriccionesDeAvisos(red, tt, [aviso('Línea 32 sin servicio por huelga', ['32'])]);
    expect(overlay.lineasSuspendidas?.has(1)).toBe(true);
  });

  it('un desvío solo marca la línea como afectada', () => {
    const { overlay, afectadas } = restriccionesDeAvisos(red, tt, [aviso('Desvío por obras', ['19'], 'afecta')]);
    expect(afectadas.has(0)).toBe(true);
    expect(overlay.tramos?.size ?? 0).toBe(0);
    expect(overlay.lineasSuspendidas?.size ?? 0).toBe(0);
  });
});
