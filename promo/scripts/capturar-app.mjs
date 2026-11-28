// Graba la app REAL (producción, datos en directo) dentro de un Chromium con la pantalla de un móvil,
// fotograma a fotograma y a 60 fps exactos gracias al tiempo virtual de Chromium: entre captura y
// captura el reloj de la página avanza 1/60 s (o más en las escenas aceleradas).
//
//   node scripts/capturar-app.mjs <escena|todas> [url-base]
//   p. ej. node scripts/capturar-app.mjs planificador https://moute.canoojson.dev
//
// Salida: render/app/<escena>/000001.jpg … (1170×2532, móvil de 390×844 a 3×) y toques.json
// (dónde y cuándo se «toca» la pantalla, para dibujar el dedo al componer el vídeo).
// Necesita horario de servicio (8–20 h es lo ideal) para que haya tiempo real.
import fs from 'node:fs';
import puppeteer from 'puppeteer-core';
const { ESCENAS, MOVIL } = await import(process.env.ESCENAS ?? '../escenas.mjs');

const [nombre = 'todas', BASE = 'https://moute.canoojson.dev'] = process.argv.slice(2);
const FPS = 60;
const RAIZ = new URL('../render/app/', import.meta.url).pathname;
const GPU = process.env.GPU !== '0';

const navegador = await puppeteer.launch({
  executablePath: process.env.CHROMIUM ?? '/usr/bin/chromium',
  args: ['--no-sandbox', '--hide-scrollbars', '--force-color-profile=srgb', '--lang=es-ES', '--disable-gpu-vsync', '--disable-frame-rate-limit', '--run-all-compositor-stages-before-draw',
    ...(GPU ? ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=vulkan', '--enable-features=Vulkan'] : ['--use-angle=swiftshader'])],
});

async function grabar(esc) {
  const dir = `${RAIZ}${esc.id}`;
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  const ctx = await navegador.createBrowserContext();
  const p = await ctx.newPage();
  await p.setViewport({ ...MOVIL, deviceScaleFactor: 3, isMobile: true, hasTouch: true });
  await p.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: esc.oscuro ? 'dark' : 'light' }]);
  // Estado de ejemplo: tour ya visto (salvo en su escena) y favoritos de ejemplo, nada personal.
  await p.evaluateOnNewDocument((conTour, almacen) => {
    try {
      if (!conTour) localStorage.setItem('moute.tour.v1', JSON.stringify({ motivo: 'saltado', t: 0 }));
      if (almacen) localStorage.setItem('moute:v1', JSON.stringify(almacen));
    } catch {}
  }, !!esc.tour, esc.almacen ?? null);
  // Sin cursor parpadeante: con el reloj virtual, su temporizador atasca el compositor.
  await p.evaluateOnNewDocument(() => {
    addEventListener('DOMContentLoaded', () => { const st = document.createElement('style'); st.textContent = '*{caret-color:transparent !important}'; document.head.appendChild(st); });
  });
  const errores = [];
  p.on('pageerror', (e) => errores.push(e.message));
  if (esc.sinConexion) {
    // Se abre la app con conexión (como quien ya la usó), se corta la red y DESPUÉS se navega:
    // todo lo que sale en pantalla se calcula ya sin conexión.
    await p.goto(`${BASE}/#/`, { waitUntil: 'networkidle2', timeout: 90000 }).catch(() => {});
    await p.waitForSelector('.inicio', { timeout: 30000 });
    await p.setOfflineMode(true);
    await p.evaluate((h) => { location.hash = h; }, esc.hash);
  } else await p.goto(`${BASE}/${esc.hash}`, { waitUntil: 'networkidle2', timeout: 90000 }).catch(() => {});
  if (esc.esperar) await p.waitForSelector(esc.esperar, { timeout: 30000 });
  if (esc.antes) await esc.antes(p);
  await new Promise((r) => setTimeout(r, (esc.calentar ?? 4) * 1000)); // que llegue el tiempo real

  const cdp = await p.createCDPSession();
  const avanzar = (ms) => new Promise((res) => {
    cdp.once('Emulation.virtualTimeBudgetExpired', res);
    cdp.send('Emulation.setVirtualTimePolicy', { policy: process.env.POLITICA ?? 'advance', budget: ms });
  });
  const vel = esc.velocidad ?? 1;
  const n = Math.round(esc.dur * FPS);
  // Acciones ordenadas por fotograma.
  const pend = (esc.acciones ?? []).map((a) => ({ ...a, f: Math.round(a.t * FPS) })).sort((a, b) => a.f - b.f);
  const toques = [];
  for (let f = 0; f < n; f++) {
    while (pend.length && pend[0].f <= f) {
      const a = pend.shift();
      const r = await accion(p, a);
      if (r) toques.push({ t: f / FPS, ...r });
    }
    // Fuerza un repintado (un píxel casi transparente que cambia): si la pantalla está quieta,
    // Chromium no genera fotograma nuevo con el reloj virtual y la captura se quedaría esperando.
    await latido(cdp);
    await avanzar((1000 / FPS) * vel);
    fs.writeFileSync(`${dir}/${String(f + 1).padStart(6, '0')}.jpg`, await capturar(cdp, avanzar));
    if (f % 300 === 0) console.log(`${esc.id}: ${f}/${n}`);
  }
  fs.writeFileSync(`${dir}/toques.json`, JSON.stringify({ escena: esc.id, fps: FPS, n, velocidad: vel, movil: MOVIL, toques, errores, hora: new Date().toISOString() }, null, 1));
  if (errores.length) console.warn(`${esc.id}: errores en la página:`, errores);
  await ctx.close();
}

let pulso = 0;
/** Cambia un píxel casi transparente para que Chromium tenga algo que repintar. */
const latido = (cdp) => cdp.send('Runtime.evaluate', { expression: `(() => { let e = document.getElementById('__latido'); if (!e) { e = document.createElement('div'); e.id = '__latido'; e.style.cssText = 'position:fixed;left:0;top:0;width:1px;height:1px;pointer-events:none;z-index:2147483647'; document.body.appendChild(e); } e.style.background = 'rgba(0,0,0,${(++pulso % 3 + 1) * 0.003})'; })()` });

/**
 * Captura por CDP. Con el reloj virtual parado, a veces Chromium no entrega el fotograma: tras 2,5 s
 * se fuerza un repintado, se avanzan 2 ms de reloj virtual y se vuelve a pedir.
 */
async function capturar(cdp, avanzar) {
  for (let intento = 0; intento < 12; intento++) {
    const r = await Promise.race([
      cdp.send('Page.captureScreenshot', { format: 'jpeg', quality: 92, fromSurface: true }).catch(() => null),
      new Promise((res) => setTimeout(() => res(null), intento ? 1500 : 2500)),
    ]);
    if (r?.data) return Buffer.from(r.data, 'base64');
    if (process.env.DEPURAR) {
      const ev = await Promise.race([cdp.send('Runtime.evaluate', { expression: 'JSON.stringify({h: location.hash, vis: document.visibilityState, t: performance.now()})', returnByValue: true }).then((x) => x.result.value), new Promise((res) => setTimeout(() => res('MAIN THREAD BLOQUEADO'), 3000))]);
      console.log('captura colgada; página:', ev);
    }
    await latido(cdp);
    await avanzar(intento < 8 ? 2 : 1000 / 60); // 2 ms de reloj virtual (inapreciable) desatascan el compositor
  }
  throw new Error('No se ha podido capturar el fotograma');
}

/** Ejecuta una acción del guion. Devuelve {x, y} si es un toque (coordenadas CSS del móvil). */
async function accion(p, a) {
  if (a.fn) { await a.fn(p); return null; }
  if (a.tocar) {
    const pos = await p.evaluate((sel, texto) => {
      const els = [...document.querySelectorAll(sel)].filter((e) => !texto || e.textContent.includes(texto));
      const el = els[0];
      if (!el) return null;
      el.scrollIntoView({ block: 'nearest' });
      const r = el.getBoundingClientRect();
      el.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
      el.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
      if (el.focus) el.focus();
      el.click();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    }, a.tocar, a.texto ?? null);
    if (!pos) console.warn('No encuentro', a.tocar, a.texto ?? '');
    return pos;
  }
  if (a.escribir !== undefined) {
    // Una letra por llamada: el guion reparte las letras en el tiempo con `letra`.
    await p.evaluate((sel, v) => {
      const el = document.querySelector(sel);
      if (!el) return;
      if (document.activeElement !== el) el.focus();
      const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
      set.call(el, v);
      el.dispatchEvent(new Event('input', { bubbles: true }));
    }, a.en, a.escribir);
    return null;
  }
  if (a.rueda) {
    await p.evaluate(({ x, y, dy }) => {
      const c = document.querySelector('.maplibregl-canvas');
      c?.dispatchEvent(new WheelEvent('wheel', { deltaY: dy, deltaMode: 0, clientX: x, clientY: y, bubbles: true, cancelable: true }));
    }, a.rueda);
    return null;
  }
  if (a.desplazar) {
    // Desplazamiento suave propio (el «smooth» nativo se cuelga con el reloj virtual).
    await p.evaluate(({ sel, dy, ms = 700 }) => {
      const el = document.querySelector(sel);
      if (!el) return;
      const y0 = el.scrollTop, t0 = performance.now();
      const paso = () => {
        const k = Math.min(1, (performance.now() - t0) / ms);
        el.scrollTop = y0 + dy * (1 - Math.pow(1 - k, 3));
        if (k < 1) requestAnimationFrame(paso);
      };
      requestAnimationFrame(paso);
    }, a.desplazar);
    return null;
  }
  return null;
}

const lista = nombre === 'todas' ? ESCENAS : ESCENAS.filter((e) => e.id === nombre);
if (!lista.length) { console.error(`No hay escena «${nombre}». Hay: ${ESCENAS.map((e) => e.id).join(', ')}`); process.exit(1); }
for (const esc of lista) { const t0 = Date.now(); await grabar(esc); console.log(`${esc.id}: listo en ${Math.round((Date.now() - t0) / 1000)} s`); }
await navegador.close();
