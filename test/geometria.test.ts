// Con los datos reales (si están generados): las posiciones estimadas caen sobre la línea dibujada.
import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { alinearParadas } from '../shared/alinear.ts';
import { decodificarPolyline, distM } from '../shared/datos.ts';
import { posicionViaje, vehiculosEstimados } from '../src/lib/estimadas.ts';
import { geometriaPatron } from '../src/lib/geometria.ts';
import { cargar } from '../tools/ruta.ts';

const hayDatos = existsSync(new URL('../public/data/network.json', import.meta.url));

/** Distancia (m) de un punto a una polilínea [lon, lat]. */
function distALinea(lat: number, lon: number, linea: [number, number][]): number {
  let m = Infinity;
  const kx = Math.cos((lat * Math.PI) / 180) * 111320, ky = 110540;
  for (let i = 0; i < linea.length - 1; i++) {
    const [ax, ay] = [linea[i][0] * kx, linea[i][1] * ky], [bx, by] = [linea[i + 1][0] * kx, linea[i + 1][1] * ky];
    const [px, py] = [lon * kx, lat * ky];
    const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy || 1e-9;
    const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / l2));
    m = Math.min(m, Math.hypot(px - (ax + t * dx), py - (ay + t * dy)));
  }
  return m;
}

describe.skipIf(!hayDatos)('posiciones estimadas sobre el trazado (datos reales)', () => {
  it('cada metro/tranvía/bus estimado está a menos de 5 m de su recorrido', () => {
    const { red, tt } = cargar();
    const d = { red, tt, paradaIdx: new Map(), lineaIdx: new Map() };
    // Un lunes laborable a varias horas, todas las líneas.
    const todas = new Set(red.lineas.map((_, i) => i));
    let n = 0;
    for (const hora of ['08:10', '13:37', '19:52']) {
      const ms = Date.parse(`2026-12-14T${hora}:00+01:00`);
      for (const v of vehiculosEstimados(d as never, todas, undefined, ms)) {
        if (v.enCabecera || v.enFinal) continue; // esperando en una parada de cabecera, no sobre el trazado
        const p = tt.viajePatron[v.viaje];
        const dist = distALinea(v.lat, v.lon, geometriaPatron(d as never, p));
        expect(dist, `${red.lineas[v.linea].id} viaje ${v.viaje}`).toBeLessThan(5);
        n++;
      }
    }
    expect(n).toBeGreaterThan(300);
    void distM;
  });
});

describe.skipIf(!hayDatos)('recorridos (datos reales)', () => {
  it('todas las variantes con trazado encajan sus paradas en orden (ninguna se dibuja en rectas)', () => {
    const { red, tt } = cargar();
    const malas: string[] = [];
    for (let p = 0; p < tt.patLinea.length; p++) {
      if (tt.patTrazado[p] < 0) continue;
      const ps = Array.from(tt.patParadas.subarray(tt.patParadasIni[p], tt.patParadasIni[p + 1]), (i) => red.paradas[i]);
      if (!alinearParadas(decodificarPolyline(red.trazados[tt.patTrazado[p]]), ps, 400)) malas.push(`${red.lineas[tt.patLinea[p]].id} (${ps[0].nombre} → ${ps.at(-1)!.nombre})`);
    }
    expect(malas).toEqual([]);
  });
});

describe.skipIf(!hayDatos)('posición de un viaje concreto (vehículo seguido desde una parada)', () => {
  it('antes de salir está en la cabecera, durante el viaje coincide con la estimada y con retraso va por detrás', () => {
    const { red, tt } = cargar();
    const d = { red, tt, paradaIdx: new Map(), lineaIdx: new Map() } as never;
    const ms = Date.parse('2026-12-14T13:37:00+01:00');
    const v = vehiculosEstimados(d, new Set(red.lineas.map((_, i) => i)), undefined, ms).find((x) => red.lineas[x.linea].op === 'fgv')!;
    const ahora = posicionViaje(d, v.viaje, 0, ms);
    expect(ahora.estado).toBe('en-ruta');
    expect(distM(ahora.lat, ahora.lon, v.lat, v.lon)).toBeLessThan(1);
    const tarde = posicionViaje(d, v.viaje, 600, ms);
    expect(tarde.estado === 'sin-salir' || tarde.k <= ahora.k).toBe(true);
    const p = tt.viajePatron[v.viaje];
    const ini = red.paradas[tt.patParadas[tt.patParadasIni[p]]];
    const antes = posicionViaje(d, v.viaje, 0, ms - 4 * 3600 * 1000);
    expect(antes.estado).toBe('sin-salir');
    expect([antes.lat, antes.lon]).toEqual([ini.lat, ini.lon]);
  });
});
