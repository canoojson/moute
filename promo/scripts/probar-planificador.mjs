// Prueba en producción el planificador con los trayectos del fallo: que no se quede cargando y que
// ofrezca transporte (y el paseo si es corto). Uso: node scripts/probar-planificador.mjs [url-base]
import puppeteer from 'puppeteer-core';
const BASE = process.argv[2] ?? 'https://moute.canoojson.dev';
const TRAYECTOS = [
  ['Parc Científic → Campus', '39.5152027,-0.4224448', '39.5070679,-0.4173688'],
  ['Parc Científic → Plaça de l\'Ajuntament', '39.5152027,-0.4224448', '39.4699,-0.3763'],
  ['Campus de Vera → Estació del Nord', '39.4808517,-0.3420311', '39.4664,-0.3772'],
  ['Aeroport → Malva-rosa', '39.4893,-0.4816', '39.4783,-0.3239'],
];
const b = await puppeteer.launch({ executablePath: process.env.CHROMIUM ?? '/usr/bin/chromium', args: ['--no-sandbox'] });
let mal = 0;
for (const [nombre, o, d] of TRAYECTOS) {
  const p = await b.newPage();
  await p.setViewport({ width: 390, height: 844, isMobile: true });
  await p.evaluateOnNewDocument(() => localStorage.setItem('moute.tour.v1', '{}'));
  const t0 = Date.now();
  await p.goto(`${BASE}/#/ir?o=${o}&on=A&d=${d}&dn=B`, { waitUntil: 'domcontentloaded' });
  // Espera a que haya opciones y a que la fase deje de ser «Consultando el tiempo real…» (máx. 30 s).
  const r = await p.waitForFunction(() => {
    const ops = document.querySelectorAll('.opciones > *');
    const nota = document.querySelector('.nota.fase')?.textContent ?? '';
    return ops.length && !nota.includes('Consultando') ? { n: ops.length, nota, textos: [...ops].map((x) => x.textContent.replace(/\s+/g, ' ').slice(0, 60)) } : null;
  }, { timeout: 30000, polling: 250 }).then((h) => h.jsonValue()).catch(() => null);
  if (!r) { mal++; console.log(`✗ ${nombre}: sigue cargando a los 30 s`); }
  else console.log(`✓ ${nombre}: ${r.n} opciones en ${((Date.now() - t0) / 1000).toFixed(1)} s · ${r.nota.trim()}\n    ${r.textos.slice(0, 3).join('\n    ')}`);
  await p.close();
}
await b.close();
process.exit(mal ? 1 : 0);
