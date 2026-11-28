// Genera los subtítulos .srt (castellano e inglés) a partir de una línea de tiempo.
//   node scripts/subtitulos.mjs lineas/horizontal.json out/mou-te-youtube   → .es.srt y .en.srt
import fs from 'node:fs';
const [linea, base] = process.argv.slice(2);
const tl = JSON.parse(fs.readFileSync(new URL(`../${linea}`, import.meta.url), 'utf8'));
const limpio = (h) => h.replace(/<i class="pt lleno"><\/i>/g, '●').replace(/<i class="pt medio"><\/i>/g, '◐').replace(/<i class="pt"><\/i>/g, '○')
  .replace(/<br\s*\/?>/g, '\n').replace(/<[^>]+>/g, '').replace(/[ \t]+/g, ' ').trim();
const hms = (s) => { const ms = Math.round(s * 1000); const p = (n, k = 2) => String(n).padStart(k, '0'); return `${p(Math.floor(ms / 3600000))}:${p(Math.floor(ms / 60000) % 60)}:${p(Math.floor(ms / 1000) % 60)},${p(ms % 1000, 3)}`; };
for (const L of ['es', 'en']) {
  const cues = [];
  for (const s of tl.segmentos) {
    if (s.srt) cues.push([s.desde + 0.3, s.hasta - 0.2, s.srt[L]]);
    for (const x of s.textos ?? []) cues.push([x.desde + 0.25, x.hasta - 0.15, `${limpio(x[L].titulo)}\n${limpio(x[L].sub ?? '')}`]);
  }
  const out = cues.map(([a, b, t], i) => `${i + 1}\n${hms(a)} --> ${hms(b)}\n${t}\n`).join('\n');
  fs.mkdirSync(base.replace(/[^/]*$/, '') || '.', { recursive: true });
  fs.writeFileSync(`${base}.${L}.srt`, out);
  console.log(`${base}.${L}.srt: ${cues.length} subtítulos`);
}
