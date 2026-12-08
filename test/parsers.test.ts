import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { emtAvisos, emtLlegadas, emtVehiculos, fgvAvisos, fgvLlegadas, mbAvisos, mbLlegadas, minutosDe } from '../worker/rt/parsers.ts';
import { gravedadDe, parecido } from '../shared/tiempo-real.ts';
import { paredMadridAUtc } from '../shared/datos.ts';

const muestra = (n: string) => readFileSync(new URL(`./muestras/${n}`, import.meta.url), 'utf8');

describe('analizadores de tiempo real', () => {
  it('minutos en varios formatos', () => {
    expect(minutosDe('5 min')).toBe(5);
    expect(minutosDe('Próximo')).toBe(0);
    expect(minutosDe('1 h 5 min')).toBe(65);
    expect(minutosDe('15:30')).toBeNull();
  });

  it('EMT: SAE', () => {
    const ll = emtLlegadas(muestra('emt-sae.xml'));
    expect(ll.length).toBeGreaterThan(0);
    for (const l of ll) { expect(l.linea).toMatch(/^[0-9A-Z]+$/); expect(l.min).toBeGreaterThanOrEqual(0); expect(l.destino).not.toBe(''); }
  });

  it('EMT: SAE sin estimaciones', () => {
    expect(emtLlegadas('<estimacion parada="1044"><solo_parada><bus><linea /><destino /><minutos /><horaLlegada /><error><![CDATA[SIN ESTIMACIONES]]></error></bus></solo_parada></estimacion>')).toEqual([]);
  });

  it('EMT: vehículos del Ayuntamiento', () => {
    const v = emtVehiculos({ features: [{ attributes: { gid: 1, linea: '07', trayecto: 'A - B', fecha: 1795876030000 }, geometry: { x: -0.37, y: 39.47 } }] });
    // 1795876030000 = 2026-11-28 13:47:10 «UTC», que en realidad es la hora de Madrid (UTC+1 en invierno).
    expect(v[0]).toMatchObject({ op: 'emt', linea: '7', lat: 39.47, lon: -0.37, ts: 1795876030000 - 3600000 });
  });

  it('hora de pared de Madrid → UTC, en invierno y en verano', () => {
    expect(paredMadridAUtc(Date.UTC(2026, 11, 8, 12, 0, 0))).toBe(Date.UTC(2026, 11, 8, 11, 0, 0));
    expect(paredMadridAUtc(Date.UTC(2026, 6, 8, 12, 0, 0))).toBe(Date.UTC(2026, 6, 8, 10, 0, 0));
  });

  it('EMT: estado del servicio', () => {
    const a = emtAvisos(muestra('emt-estado.html'));
    expect(a.length).toBe(6);
    expect(a[0].titulo).toMatch(/EMT/);
    expect(a.some((x) => x.lineas.includes('8'))).toBe(true); // «Línea 08» → '8'
    expect(a.every((x) => x.url?.startsWith('https://www.emtvalencia.es'))).toBe(true);
  });

  it('Metrovalencia: próximas llegadas', () => {
    const j = JSON.parse(muestra('fgv-estacion.json')) as { html: string };
    const ll = fgvLlegadas(j.html, 15 * 3600);
    expect(ll.length).toBeGreaterThan(0);
    expect(ll[0].linea).toMatch(/^\d+$/);
    expect(typeof ll[0].min).toBe('number');
  });

  it('Metrovalencia: avisos', () => {
    const a = fgvAvisos(muestra('fgv-alertas.html'));
    expect(a.length).toBe(2);
    expect(a[0].lineas).toEqual(['4']);
    expect(a[0].gravedad).toBe('afecta'); // incidencia de circulación con retrasos
  });

  it('MetroBus: estimaciones con posición', () => {
    const ll = mbLlegadas(JSON.parse(muestra('mb-estimacion.json')));
    expect(ll.length).toBeGreaterThan(0);
    expect(ll.some((l) => l.lat !== undefined)).toBe(true);
    expect(ll.every((l) => l.vehiculo)).toBe(true);
  });

  it('MetroBus: avisos de Met Go', () => {
    const a = mbAvisos(muestra('metgo-avisos.html'));
    expect(a.length).toBeGreaterThanOrEqual(3);
    expect(a.find((x) => x.titulo.includes('130B'))?.lineas).toEqual(['130B', '136C', '140N']);
  });

  it('gravedad y parecido de textos', () => {
    expect(gravedadDe('Servicio interrumpido entre Empalme y Burjassot')).toBe('corte');
    expect(gravedadDe('Desvío de la línea 19 por obras')).toBe('afecta');
    expect(gravedadDe('Nuevos horarios de verano')).toBe('info');
    expect(parecido('P.Ajuntament', "Plaça de l'Ajuntament - Ateneu")).toBeGreaterThanOrEqual(0.5);
    expect(parecido('La Malva-rosa', 'Hospital Clínic')).toBe(0);
  });
});
