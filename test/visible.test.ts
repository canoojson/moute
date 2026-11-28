import { afterEach, describe, expect, it, vi } from 'vitest';
import { cadaVisible, visible } from '../src/lib/visible';

describe('pausa en segundo plano', () => {
  afterEach(() => { vi.useRealTimers(); visible.value = true; });

  it('no pide nada con la app oculta y se pone al día al volver', () => {
    vi.useFakeTimers();
    const fn = vi.fn();
    const parar = cadaVisible(fn, 20000);
    vi.advanceTimersByTime(20000);
    expect(fn).toHaveBeenCalledTimes(1);
    visible.value = false;
    vi.advanceTimersByTime(5 * 60000);
    expect(fn).toHaveBeenCalledTimes(1); // pantalla bloqueada: cero peticiones
    visible.value = true;
    expect(fn).toHaveBeenCalledTimes(2); // al volver, se refresca enseguida
    vi.advanceTimersByTime(20000);
    expect(fn).toHaveBeenCalledTimes(3);
    parar();
    vi.advanceTimersByTime(60000);
    expect(fn).toHaveBeenCalledTimes(3);
  });

  it('si se vuelve antes de que toque, no repite la petición', () => {
    vi.useFakeTimers();
    const fn = vi.fn();
    cadaVisible(fn, 20000);
    visible.value = false;
    vi.advanceTimersByTime(5000);
    visible.value = true;
    expect(fn).not.toHaveBeenCalled();
  });
});
