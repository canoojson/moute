import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { diasPorServicio, hms, leerGtfs, parseCsv, simplificar } from '../tools/gtfs.ts';
import { codificarPolyline, decodificarPolyline, servicioActivo, diaNum } from '../shared/datos.ts';

describe('parser GTFS', () => {
  it('CSV con comillas, comas, comillas escapadas, BOM y CRLF', () => {
    const f = parseCsv('﻿a,b,c\r\n1,"Autocares Herca, S.L.","dice ""hola"""\r\n2,,x\r\n');
    expect(f).toEqual([
      { a: '1', b: 'Autocares Herca, S.L.', c: 'dice "hola"' },
      { a: '2', b: '', c: 'x' },
    ]);
  });

  it('salto de línea dentro de un campo entre comillas', () => {
    expect(parseCsv('a,b\n"x\ny",z\n')).toEqual([{ a: 'x\ny', b: 'z' }]);
  });

  it('horas de más de 24 h', () => {
    expect(hms('25:03:10')).toBe(25 * 3600 + 3 * 60 + 10);
    expect(hms('05:50:49')).toBe(5 * 3600 + 50 * 60 + 49);
  });

  it('lee un recorte real de EMT (línea 4) y el agency de MetroBus', () => {
    const g = leerGtfs(new Uint8Array(readFileSync(new URL('./muestras/gtfs-recorte.zip', import.meta.url))));
    expect(g.routes[0].route_short_name).toBe('4');
    expect(g.trips).toHaveLength(3);
    expect(g.stop_times.length).toBeGreaterThan(20);
    expect(g.stops[0]).toHaveProperty('stop_id'); // con BOM delante de la cabecera
    expect(g.agency.find((a) => a.agency_id === '9')?.agency_name).toBe('Autocares Herca, S.L.');
    expect(+g.stops[0].stop_lat).toBeGreaterThan(39);
  });

  it('calendario: días de la semana entre fechas + excepciones', () => {
    const g = leerGtfs(new Uint8Array(readFileSync(new URL('./muestras/gtfs-recorte.zip', import.meta.url))));
    const dias = diasPorServicio(g);
    const s = [...dias.values()][0];
    // Servicio de lunes y viernes del 9-11 al 16-12-2026.
    expect(s.has('20261109')).toBe(true); // lunes
    expect(s.has('20261110')).toBe(false); // martes
    expect(s.has('20261113')).toBe(true); // viernes
    expect(s.has('20261218')).toBe(false); // fuera de rango
    const g2 = { ...g, calendar_dates: [{ service_id: [...dias.keys()][0], date: '20261113', exception_type: '2' }, { service_id: [...dias.keys()][0], date: '20261110', exception_type: '1' }] };
    const s2 = [...diasPorServicio(g2).values()][0];
    expect(s2.has('20261113')).toBe(false);
    expect(s2.has('20261110')).toBe(true);
  });

  it('bits de servicio por día', () => {
    const tt = { diaBase: '20261130', dias: 40, palabrasPorServicio: 2, servicios: new Uint32Array([0, 0, 1 << 3, 1 << 1]) };
    expect(servicioActivo(tt, 1, diaNum('20261203'))).toBe(true);
    expect(servicioActivo(tt, 1, diaNum('20270102'))).toBe(true); // día 33 → segunda palabra, bit 1
    expect(servicioActivo(tt, 1, diaNum('20270101'))).toBe(false); // día 32 → bit 0
    expect(servicioActivo(tt, 1, diaNum('20261204'))).toBe(false);
    expect(servicioActivo(tt, 0, diaNum('20261203'))).toBe(false);
  });

  it('polyline: ida y vuelta, y simplificación', () => {
    const pts: [number, number][] = [[39.46, -0.37], [39.461, -0.3701], [39.462, -0.3702], [39.47, -0.38]];
    const vuelta = decodificarPolyline(codificarPolyline(pts));
    vuelta.forEach((p, i) => { expect(p[0]).toBeCloseTo(pts[i][0], 5); expect(p[1]).toBeCloseTo(pts[i][1], 5); });
    expect(simplificar(pts, 20).length).toBeLessThan(pts.length);
  });
});
