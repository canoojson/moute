// Casos de error del planificador en la interfaz: nunca se queda cargando sin fin.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ahoraMadrid } from '../shared/datos.ts';
import type { Itinerario } from '../shared/raptor.ts';

const llegadasMock = vi.fn();
vi.mock('../src/lib/api', () => ({ llegadas: (...a: unknown[]) => llegadasMock(...a), restricciones: { value: null } }));
vi.mock('../src/lib/datos', () => ({}));

type Modo = 'responde' | 'calla' | 'peta';
let modo: Modo = 'responde';
let respuesta: Itinerario[] = [];
class WorkerFalso {
  onmessage: ((e: { data: unknown }) => void) | null = null;
  onerror: ((e: { preventDefault?: () => void }) => void) | null = null;
  onmessageerror: (() => void) | null = null;
  constructor(_u: unknown, _o?: unknown) {}
  postMessage(m: { id: number }) {
    if (modo === 'responde') queueMicrotask(() => this.onmessage?.({ data: { id: m.id, its: respuesta } }));
    if (modo === 'peta') queueMicrotask(() => this.onerror?.({}));
  }
  terminate() {}
}
vi.stubGlobal('Worker', WorkerFalso);

const { planificarTR, TOPE_CALCULO_MS } = await import('../src/lib/plan');

const ahora = ahoraMadrid();
const q = { origen: { lat: 39.5, lon: -0.4 }, destino: { lat: 39.51, lon: -0.41 }, dia: ahora.dia, hora: ahora.seg, modo: 'salir' as const };
const conTranvia: Itinerario[] = [{
  sale: ahora.seg, llega: ahora.seg + 900, viajes: 1, pie: 200,
  tramos: [{ tipo: 'vehiculo', linea: 0, viaje: 0, desde: 0, hasta: 1, sale: ahora.seg + 300, llega: ahora.seg + 600 } as never],
}];
const d = { red: { paradas: [{ op: 'fgv', cod: '1' }, { op: 'fgv', cod: '2' }] }, tt: {} } as never;

describe('planificarTR', () => {
  beforeEach(() => { modo = 'responde'; respuesta = []; llegadasMock.mockReset(); });
  afterEach(() => vi.useRealTimers());

  it('solo a pie: termina con una fase definitiva (no se queda «consultando el tiempo real»)', async () => {
    const fases: string[] = [];
    await planificarTR(d, q, (_o, f) => fases.push(f));
    expect(fases).toEqual(['horario', 'sinDirecto']);
    expect(llegadasMock).not.toHaveBeenCalled();
  });

  it('si el tiempo real falla, se queda con el horario', async () => {
    respuesta = conTranvia;
    llegadasMock.mockRejectedValue(new Error('sin red'));
    const fases: string[] = [];
    await planificarTR(d, q, (o, f) => { fases.push(f); expect(o.length).toBe(1); });
    expect(fases).toEqual(['horario', 'sinDirecto']);
  });

  it('si el cálculo no responde, falla al llegar al tope en vez de esperar para siempre', async () => {
    vi.useFakeTimers();
    modo = 'calla';
    const p = planificarTR(d, q, () => {});
    const espera = expect(p).rejects.toThrow(/tardando/);
    await vi.advanceTimersByTimeAsync(TOPE_CALCULO_MS + 10);
    await espera;
  });

  it('si el worker revienta, falla con un error y el siguiente intento funciona', async () => {
    modo = 'peta';
    await expect(planificarTR(d, q, () => {})).rejects.toThrow(/ha fallado/);
    modo = 'responde';
    const fases: string[] = [];
    await planificarTR(d, q, (_o, f) => fases.push(f));
    expect(fases).toEqual(['horario', 'sinDirecto']);
  });
});
