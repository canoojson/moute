// /api/llegadas/lote: varias estaciones en una petición, en paralelo, con caché y tope por estación.
import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it, vi } from 'vitest';

const fgvJson = readFileSync(new URL('./muestras/fgv-estacion.json', import.meta.url), 'utf8');
const llamadas: string[] = [];
const cacheMem = new Map<string, Response>();
vi.stubGlobal('caches', { default: {
  match: async (r: Request) => cacheMem.get(r.url)?.clone(),
  put: async (r: Request, res: Response) => { cacheMem.set(r.url, res.clone()); },
} });
vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
  const id = /id=(\d+)/.exec(decodeURIComponent(String(init?.body ?? '')))?.[1] ?? '';
  llamadas.push(id);
  if (id === '99') await new Promise((r) => setTimeout(r, 6000)); // estación lenta
  return new Response(fgvJson, { status: 200, headers: { 'Content-Type': 'application/json' } });
});

let app: { request: (u: string) => Promise<Response> };
beforeAll(async () => { app = (await import('../worker/index.ts')).default as never; });

describe('/api/llegadas/lote', () => {
  it('devuelve todas las estaciones en una sola respuesta, en paralelo', async () => {
    const t0 = Date.now();
    const r = await app.request('/api/llegadas/lote?p=fgv:1,fgv:2,fgv:3');
    const j = await r.json() as { resultados: { parada: string; llegadas: unknown[]; error?: string }[] };
    expect(r.status).toBe(200);
    expect(j.resultados.map((x) => x.parada)).toEqual(['1', '2', '3']);
    expect(j.resultados.every((x) => !x.error && x.llegadas.length > 0)).toBe(true);
    expect(Date.now() - t0).toBeLessThan(1000);
  });

  it('usa la caché compartida: repetir no vuelve a consultar la fuente', async () => {
    const antes = llamadas.length;
    await app.request('/api/llegadas/lote?p=fgv:1,fgv:2');
    await app.request('/api/llegadas/fgv/3');
    expect(llamadas.length).toBe(antes);
  });

  it('si una estación tarda, el lote sale a los ~3 s con las demás', async () => {
    const t0 = Date.now();
    const r = await app.request('/api/llegadas/lote?p=fgv:4,fgv:99');
    const j = await r.json() as { resultados: { parada: string; llegadas: unknown[]; error?: string }[] };
    const ms = Date.now() - t0;
    expect(ms).toBeGreaterThanOrEqual(2900);
    expect(ms).toBeLessThan(4500);
    expect(j.resultados[0].llegadas.length).toBeGreaterThan(0);
    expect(j.resultados[1]).toMatchObject({ parada: '99', error: 'lento', llegadas: [] });
  }, 10000);

  it('rechaza más de 16 estaciones o códigos no válidos', async () => {
    const muchas = Array.from({ length: 17 }, (_, i) => `fgv:${i + 100}`).join(',');
    expect((await app.request(`/api/llegadas/lote?p=${muchas}`)).status).toBe(400);
    expect((await app.request('/api/llegadas/lote?p=xyz:1')).status).toBe(400);
    expect((await app.request('/api/llegadas/lote?p=fgv:<a>')).status).toBe(400);
    expect((await app.request('/api/llegadas/lote')).status).toBe(400);
  });
});
