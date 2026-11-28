import { describe, expect, it } from 'vitest';
import { raptor, type ConsultaRaptor } from '../shared/raptor.ts';
import { h, horarioJuguete } from './fixture';

// Red de juguete (paradas 0..9):
//  línea 0: 0 → 1 → 2           (08:00, 08:20 cada día)
//  línea 1: 2 → 3               (08:15, 08:25)
//  línea 2: 4 → 5               (08:20)          parada 4 a 2 min andando de la 2
//  línea 3: 0 → 6 → 2           (08:30)          alternativa sin pasar por la 1
//  línea 4: 0 → 3 directo lento (08:05 → 08:50)
//  línea 5: 7 → 8               solo el día 0, a las 24:30 (00:30 del día 1)
const tt = horarioJuguete({
  numParadas: 10,
  viajes: [
    { linea: 0, paradas: [0, 1, 2], horas: ['08:00', '08:05', '08:10'] },
    { linea: 0, paradas: [0, 1, 2], horas: ['08:20', '08:25', '08:30'] },
    { linea: 1, paradas: [2, 3], horas: ['08:15', '08:25'] },
    { linea: 1, paradas: [2, 3], horas: ['08:25', '08:35'] },
    { linea: 2, paradas: [4, 5], horas: ['08:20', '08:30'] },
    { linea: 3, paradas: [0, 6, 2], horas: ['08:30', '08:40', '08:50'] },
    { linea: 4, paradas: [0, 3], horas: ['08:05', '08:50'] },
    { linea: 5, paradas: [7, 8], horas: ['24:30', '24:45'], dias: [0] },
    { linea: 6, paradas: [7, 9], horas: ['09:00', '09:10'], dias: [3] },
  ],
  transbordos: [[2, 4, 120]],
});

const DIA = '20261201'; // día 1 de la base
const q = (o: number, d: number, salida: string, extra: Partial<ConsultaRaptor> = {}): ConsultaRaptor => ({
  dia: DIA, salida: h(salida),
  origen: [{ parada: o, seg: 0, metros: 0 }],
  destino: [{ parada: d, seg: 0, metros: 0 }],
  ...extra,
});
const vehiculos = (it: { tramos: { tipo: string }[] }) => it.tramos.filter((t) => t.tipo === 'vehiculo') as Extract<ReturnType<typeof raptor>[number]['tramos'][number], { tipo: 'vehiculo' }>[];

describe('RAPTOR', () => {
  it('trayecto directo', () => {
    const r = raptor(tt, q(0, 2, '07:58'));
    expect(r).toHaveLength(1);
    expect(r[0].llega).toBe(h('08:10'));
    expect(r[0].viajes).toBe(1);
    expect(vehiculos(r[0])[0].linea).toBe(0);
  });

  it('un transbordo respetando el tiempo mínimo de cambio', () => {
    const r = raptor(tt, q(0, 3, '07:58'));
    // Pareto: directo lento (1 viaje, 08:50) y con transbordo (2 viajes, 08:25).
    const conTransbordo = r.find((x) => x.viajes === 2)!;
    expect(conTransbordo.llega).toBe(h('08:25'));
    expect(vehiculos(conTransbordo).map((t) => t.linea)).toEqual([0, 1]);
    const directo = r.find((x) => x.viajes === 1)!;
    expect(directo.llega).toBe(h('08:50'));
  });

  it('no coge un vehículo que sale antes del tiempo mínimo de cambio', () => {
    const tt2 = horarioJuguete({
      numParadas: 4,
      viajes: [
        { linea: 0, paradas: [0, 1], horas: ['08:00', '08:10'] },
        { linea: 1, paradas: [1, 2], horas: ['08:10', '08:20'] }, // 0 s para cambiar: no da tiempo
        { linea: 1, paradas: [1, 2], horas: ['08:30', '08:40'] },
      ],
    });
    const r = raptor(tt2, q(0, 2, '07:55'));
    expect(r[0].llega).toBe(h('08:40'));
  });

  it('transbordo andando entre paradas cercanas', () => {
    const r = raptor(tt, q(0, 5, '07:58'));
    expect(r).toHaveLength(1);
    expect(r[0].llega).toBe(h('08:30'));
    const tipos = r[0].tramos.map((t) => t.tipo);
    expect(tipos).toEqual(['vehiculo', 'pie', 'vehiculo']);
  });

  it('sin servicio ese día no hay resultado', () => {
    expect(raptor(tt, q(7, 9, '08:00'))).toHaveLength(0); // la línea 6 solo funciona el día 3
  });

  it('viajes de después de medianoche del día anterior', () => {
    const r = raptor(tt, q(7, 8, '00:10'));
    expect(r).toHaveLength(1);
    expect(r[0].llega).toBe(h('00:45'));
    expect(vehiculos(r[0])[0].desfase).toBe(-86400);
  });

  it('aplica retrasos en tiempo real', () => {
    // Retrasa 6 min el viaje de la línea 1 de las 08:15 (índice del viaje: buscarlo por hora).
    const sinRet = raptor(tt, q(0, 3, '07:58')).find((x) => x.viajes === 2)!;
    const v = vehiculos(sinRet)[1].viaje;
    const r = raptor(tt, q(0, 3, '07:58', { overlay: { retraso: new Map([[v, 360]]) } })).find((x) => x.viajes === 2)!;
    expect(r.llega).toBe(h('08:31'));
    expect(vehiculos(r)[1].retraso).toBe(360);
  });

  it('descarta viajes cancelados', () => {
    const sinRet = raptor(tt, q(0, 3, '07:58')).find((x) => x.viajes === 2)!;
    const v = vehiculos(sinRet)[1].viaje;
    const r = raptor(tt, q(0, 3, '07:58', { overlay: { cancelados: new Set([v]) } })).find((x) => x.viajes === 2)!;
    expect(r.llega).toBe(h('08:35')); // espera al siguiente de la línea 1
  });

  it('evita un tramo cortado', () => {
    // La línea 0 no puede pasar por la parada 1: hay que ir por la línea 3.
    const r = raptor(tt, q(0, 2, '07:58', { overlay: { cerradas: new Map([[0, new Set([1])]]) } }));
    expect(r).toHaveLength(1);
    expect(vehiculos(r[0])[0].linea).toBe(3);
    expect(r[0].llega).toBe(h('08:50'));
  });

  it('evita un tramo cortado entre dos paradas consecutivas', () => {
    const r = raptor(tt, q(0, 2, '07:58', { overlay: { tramos: new Map([[0, new Set(['1>2', '2>1'])]]) } }));
    expect(vehiculos(r[0])[0].linea).toBe(3);
    // Pero se puede ir de 0 a 1 por la línea 0 (el corte es entre 1 y 2).
    const r2 = raptor(tt, q(0, 1, '07:58', { overlay: { tramos: new Map([[0, new Set(['1>2', '2>1'])]]) } }));
    expect(r2[0].llega).toBe(h('08:05'));
  });

  it('evita una línea suspendida', () => {
    const r = raptor(tt, q(0, 2, '07:58', { overlay: { lineasSuspendidas: new Set([0]) } }));
    expect(vehiculos(r[0])[0].linea).toBe(3);
  });

  it('acceso y salida andando desde coordenadas', () => {
    const r = raptor(tt, {
      dia: DIA, salida: h('07:50'),
      origen: [{ parada: 0, seg: 300, metros: 360 }],
      destino: [{ parada: 2, seg: 240, metros: 290 }],
    });
    expect(r[0].llega).toBe(h('08:14'));
    expect(r[0].tramos[0]).toMatchObject({ tipo: 'pie', sale: h('07:55'), llega: h('08:00') });
    expect(r[0].pie).toBe(650);
  });

  it('ofrece ir andando si está cerca', () => {
    const r = raptor(tt, q(0, 2, '07:58', { pieDirecto: { seg: 600, metros: 700 } }));
    expect(r[0].viajes).toBe(0);
    expect(r[0].llega).toBe(h('08:08'));
  });
});
