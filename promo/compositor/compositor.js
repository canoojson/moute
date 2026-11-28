// Compositor del vídeo: dibuja el fotograma del instante t a partir de una línea de tiempo (lineas/*.json)
// y de las capturas reales de la app (render/app/<escena>/NNNNNN.jpg + toques.json).
// Se sirve desde promo/ (http) y lo recorre scripts/componer.mjs llamando a window.renderFrame(t).
const qs = new URLSearchParams(location.search);
const tl = await (await fetch(`../${qs.get('tl') ?? 'lineas/horizontal.json'}`)).json();
const L = tl.idioma ?? 'es';
document.body.classList.toggle('v', tl.layout === 'v');

const $ = (s) => document.querySelector(s);
const intro = $('#intro'), cierre = $('#cierre'), escena = $('#escena');
const capA = $('.cap.a'), capB = $('.cap.b'), toque = $('.toque'), acelerado = $('.acelerado');
const movil = $('.movil');
const textos = $('.textos'), ante = $('.antetitulo'), titulo = $('.titulo'), sub = $('.subtitulo');
for (const el of document.querySelectorAll('[data-k]')) el.innerHTML = tl.fijos[L][el.dataset.k] ?? '';

// Datos de cada escena grabada (toques, velocidad, nº de fotogramas).
const escenas = {};
for (const s of tl.segmentos) if (s.tipo === 'app' && !escenas[s.escena]) escenas[s.escena] = await (await fetch(`../render/app/${s.escena}/toques.json`)).json();

const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const suave = (x) => { x = clamp(x); return x * x * (3 - 2 * x); };
/** Entra en [a, a+e] y sale en [b-e, b]. */
const ventana = (t, a, b, e = 0.35) => Math.min(suave((t - a) / e), suave((b - t) / e));

const cargadas = new Map();
function cargar(img, src) {
  if (img.dataset.src === src) return Promise.resolve();
  img.dataset.src = src;
  img.src = src;
  return img.decode().catch(() => {});
}
const marco = (esc, ts) => {
  const e = escenas[esc];
  const n = clamp(Math.round(ts * e.fps) + 1, 1, e.n);
  return `../render/app/${esc}/${String(n).padStart(6, '0')}.jpg`;
};

window.renderFrame = async (t) => {
  const segs = tl.segmentos;
  const i = segs.findIndex((s) => t >= s.desde && t < s.hasta);
  const s = segs[i < 0 ? segs.length - 1 : i];
  const previo = segs[(i < 0 ? segs.length - 1 : i) - 1];
  const siguiente = segs[(i < 0 ? segs.length - 1 : i) + 1];
  const F = 0.45; // fundido entre portada/escena/cierre

  // Portada y cierre.
  intro.style.opacity = s.tipo === 'intro' ? String(1 - suave((t - (s.hasta - F)) / F)) : '0';
  if (s.tipo === 'intro') {
    const k = t - s.desde;
    intro.querySelector('.logo-grande').style.transform = `scale(${0.82 + 0.18 * suave(k / 0.7)})`;
    intro.querySelector('.logo-grande').style.opacity = String(suave(k / 0.5));
    intro.querySelector('h1').style.cssText = `opacity:${suave((k - 0.3) / 0.5)};transform:translateY(${30 * (1 - suave((k - 0.3) / 0.5))}px)`;
    intro.querySelector('.lema').style.cssText = `opacity:${suave((k - 0.7) / 0.5)};transform:translateY(${24 * (1 - suave((k - 0.7) / 0.5))}px)`;
  }
  if (s.tipo === 'cierre') {
    const k = t - s.desde;
    cierre.style.opacity = String(suave(k / F));
    [...cierre.children].forEach((el, j) => { const a = suave((k - 0.15 - j * 0.18) / 0.45); el.style.cssText = `opacity:${a};transform:translateY(${26 * (1 - a)}px)`; });
  } else cierre.style.opacity = '0';

  // Escena con el móvil: visible durante los segmentos 'app' (con fundido al entrar y al salir).
  if (s.tipo === 'app') {
    const primera = previo?.tipo !== 'app', ultima = siguiente?.tipo !== 'app';
    let op = 1;
    if (primera) op = Math.min(op, suave((t - s.desde) / F));
    if (ultima) op = Math.min(op, 1 - suave((t - (s.hasta - F)) / F));
    escena.style.opacity = String(op);
    const entra = primera ? suave((t - s.desde) / 0.8) : 1;
    movil.style.translate = tl.layout === 'v' ? `0 ${90 * (1 - entra)}px` : `${110 * (1 - entra)}px 0`;

    // Pantalla: fotograma de la escena (con fundido corto desde la escena anterior).
    const ts = t - s.desde + (s.inicio ?? 0);
    const esperas = [cargar(capA, marco(s.escena, ts))];
    const FC = 0.3;
    if (previo?.tipo === 'app' && t - s.desde < FC) {
      esperas.push(cargar(capB, marco(previo.escena, previo.hasta - previo.desde + (previo.inicio ?? 0))));
      capB.style.opacity = '1';
      capA.style.opacity = String(suave((t - s.desde) / FC));
    } else { capB.style.opacity = '0'; capA.style.opacity = '1'; }
    capA.style.zIndex = '2';

    // Dedo: un círculo donde se toca, un instante antes y después del toque.
    const e = escenas[s.escena];
    const esc = movil.querySelector('.pantalla').clientWidth / e.movil.width;
    const tq = e.toques.find((x) => ts >= x.t - 0.18 && ts <= x.t + 0.5);
    if (tq) {
      const k = (ts - (tq.t - 0.18)) / 0.68;
      toque.style.cssText = `left:${tq.x * esc}px;top:${tq.y * esc}px;opacity:${k < 0.3 ? suave(k / 0.3) : 1 - suave((k - 0.3) / 0.7)};transform:scale(${k < 0.3 ? 1 : 1 + 0.5 * (k - 0.3)})`;
    } else toque.style.opacity = '0';
    acelerado.textContent = e.velocidad > 1 ? tl.fijos[L].acelerado.replace('{x}', e.velocidad) : '';
    acelerado.style.opacity = e.velocidad > 1 ? String(ventana(t, s.desde, s.hasta, 0.4)) : '0';

    // Texto del momento.
    const tx = (s.textos ?? []).find((x) => t >= x.desde && t < x.hasta);
    if (tx) {
      const c = tx[L];
      if (titulo.dataset.id !== `${s.escena}:${tx.desde}`) {
        titulo.dataset.id = `${s.escena}:${tx.desde}`;
        ante.innerHTML = c.ante ?? ''; titulo.innerHTML = c.titulo; sub.innerHTML = c.sub ?? '';
      }
      const a = ventana(t, tx.desde, tx.hasta, 0.4);
      textos.style.opacity = String(a);
      textos.style.translate = tl.layout === 'v' ? `0 ${20 * (1 - a)}px` : `${-30 * (1 - a)}px 0`;
    } else textos.style.opacity = '0';
    await Promise.all(esperas);
  } else escena.style.opacity = '0';

  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
};

await document.fonts.ready;
window.listo = true;
