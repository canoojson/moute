// Imágenes fijas (miniatura de YouTube e Instagram) desde lineas/fotos.json con capturas reales.
//   node scripts/fotos.mjs   → out/youtube/miniatura.jpg, out/instagram/*.jpg
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import puppeteer from 'puppeteer-core';
const RAIZ = new URL('..', import.meta.url).pathname;
const { imagenes } = JSON.parse(fs.readFileSync(path.join(RAIZ, 'lineas/fotos.json'), 'utf8'));
const TIPOS = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.jpg': 'image/jpeg', '.woff2': 'font/woff2' };
const srv = http.createServer((req, res) => {
  const f = path.join(RAIZ, decodeURIComponent(new URL(req.url, 'http://x').pathname));
  if (!f.startsWith(RAIZ) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { 'Content-Type': TIPOS[path.extname(f)] ?? 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
});
await new Promise((r) => srv.listen(0, '127.0.0.1', r));
const b = await puppeteer.launch({ executablePath: process.env.CHROMIUM ?? '/usr/bin/chromium', args: ['--no-sandbox', '--force-color-profile=srgb', '--font-render-hinting=none'] });
for (const [i, d] of imagenes.entries()) {
  const p = await b.newPage();
  await p.setViewport({ width: d.tam[0], height: d.tam[1], deviceScaleFactor: 1 });
  await p.goto(`http://127.0.0.1:${srv.address().port}/compositor/foto.html?f=lineas/fotos.json&i=${i}`, { waitUntil: 'networkidle0' });
  await p.waitForFunction('window.listo === true');
  const out = path.join(RAIZ, 'out', d.archivo);
  fs.mkdirSync(path.dirname(out), { recursive: true });
  await p.screenshot({ path: out, type: 'jpeg', quality: 93, clip: { x: 0, y: 0, width: d.tam[0], height: d.tam[1] } });
  console.log(`${d.archivo} (${d.tam.join('×')})`);
  await p.close();
}
await b.close(); srv.close();
