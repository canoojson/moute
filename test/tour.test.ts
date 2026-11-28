import { describe, expect, it } from 'vitest';
import { abrirTour, CLAVE_TOUR, cerrarTour, marcarTour, pasoTour, tocaTour } from '../src/lib/tour';

const memoria = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v); }, m }; };
const roto = { getItem: () => { throw new Error('SecurityError'); }, setItem: () => { throw new Error('SecurityError'); } };

describe('estado del tour', () => {
  it('primera visita: se ofrece', () => {
    expect(tocaTour(memoria())).toBe(true);
  });

  it('terminado: queda hecho y no vuelve a salir', () => {
    const a = memoria();
    abrirTour(); expect(pasoTour.value).toBe(0);
    cerrarTour('terminado', a);
    expect(pasoTour.value).toBeNull();
    expect(tocaTour(a)).toBe(false);
    expect(JSON.parse(a.m.get(CLAVE_TOUR)!).motivo).toBe('terminado');
  });

  it('saltado: cuenta como hecho', () => {
    const a = memoria();
    abrirTour(); pasoTour.value = 3;
    cerrarTour('saltado', a);
    expect(tocaTour(a)).toBe(false);
    expect(JSON.parse(a.m.get(CLAVE_TOUR)!).motivo).toBe('saltado');
  });

  it('volver a verlo: se abre desde el principio aunque ya esté hecho, y sigue hecho', () => {
    const a = memoria();
    marcarTour('saltado', a);
    abrirTour();
    expect(pasoTour.value).toBe(0);
    cerrarTour('terminado', a);
    expect(tocaTour(a)).toBe(false);
  });

  it('sin almacenamiento disponible: no se ofrece solo ni rompe nada', () => {
    expect(tocaTour(roto)).toBe(false);
    expect(tocaTour(null)).toBe(false);
    expect(() => cerrarTour('saltado', roto)).not.toThrow();
  });
});
