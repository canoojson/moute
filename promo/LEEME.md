# Material de promoción de Mou-te

Todo está hecho con **capturas reales de la app en producción** (https://moute.canoojson.dev), grabadas el sábado 28-11-2026 entre las 17:45 y las 19:50 con datos en directo. No hay maquetas. Sin nada personal: los trayectos son entre sitios públicos (Mercat Central, La Pepica, Plaça de l'Ajuntament, aeropuerto) y los favoritos son de ejemplo. Sin logotipos de EMT, FGV ni ATMV, y en todas las piezas se dice que es una app **no oficial**.

Textos para copiar en cada red: **[textos-publicacion.md](textos-publicacion.md)**. Nada se ha publicado: eso lo hace Sergio.

## Archivos (`promo/out/`, no van a git)

| Archivo | Para qué | Formato |
|---|---|---|
| `mou-te-youtube.mp4` | YouTube | 1920×1080, 60 fps, 76 s, H.264 + AAC, −14 LUFS |
| `mou-te-youtube.es.srt` / `.en.srt` | Subtítulos de YouTube (castellano / inglés) | SRT |
| `youtube/miniatura.jpg` | Miniatura de YouTube | 1280×720 |
| `mou-te-vertical.mp4` | YouTube Shorts, TikTok, Instagram Reels | 1080×1920, 60 fps, 59,5 s, −14 LUFS |
| `mou-te-vertical.es.srt` / `.en.srt` | Subtítulos del vertical | SRT |
| `clips/mou-te-<función>.mp4` | Clips de una función: `planificador` (30 s), `tiempo-real` (25 s), `metro` (18,5 s), `avisos` (20 s), `sin-conexion` (16,5 s) | 1080×1920, 60 fps, −14 LUFS |
| `clips/mou-te-<función>-portada.jpg` | Portada de cada clip | 1080×1920 |
| `clips/mou-te-<función>.es.srt` / `.en.srt` | Subtítulos de cada clip | SRT |
| `instagram/carrusel-1.jpg` … `carrusel-8.jpg` | Carrusel de Instagram | 1080×1350 |
| `instagram/publicacion.jpg` | Publicación suelta de Instagram | 1080×1080 |
| `instagram/historia-1.jpg` … `historia-3.jpg` | Historias de Instagram (la 3 con sticker de enlace) | 1080×1920 |

Las medidas reales están en [verificacion.md](verificacion.md).

## Música y licencias

- **Música:** «Easy Lemon» de **Kevin MacLeod** (incompetech.com), licencia **Creative Commons Attribution 4.0**. Se puede usar en YouTube, TikTok e Instagram, también con monetización, **siempre que se cite** (el texto exacto está en `textos-publicacion.md`). Descarga: https://incompetech.com/music/royalty-free/mp3-royaltyfree/Easy%20Lemon.mp3 → guardarla como `promo/assets/easy-lemon.mp3`.
- Se descartaron las pistas generadas con Suno de `airpods-video`: no está claro que se puedan usar como CC0.
- **Tipografía:** Inter (SIL Open Font License), en `compositor/fuentes/`.
- **Mapa** de las capturas: © colaboradores de OpenStreetMap, teselas de OpenFreeMap (citado en la descripción de YouTube).

## Cómo se ha hecho

1. **Grabar la app real** — `scripts/capturar-app.mjs` + `escenas.mjs`. Chromium (GPU, Vulkan) con la pantalla de un móvil de 390×844 a 3× (1170×2532), en producción. Usa el **tiempo virtual** de Chromium: entre fotograma y fotograma el reloj de la página avanza exactamente 1/60 s (o ×4 en el mapa y en la línea de metro, que se indica en pantalla), así que la animación es a 60 fps exactos aunque cada captura tarde más. Los toques se guardan en `toques.json` para dibujar el dedo. Para que no se atasque hacen falta los flags `--disable-gpu-vsync --disable-frame-rate-limit --run-all-compositor-stages-before-draw`, un «latido» de un píxel por fotograma y desplazamientos con `requestAnimationFrame` propio (el `smooth` nativo se cuelga). La escena sin conexión abre la app con red, la corta y después navega: todo lo que sale se calcula sin conexión.
2. **Componer** — `compositor/` (HTML: fondo, móvil, textos, dedo, «app no oficial») + `lineas/*.json` (línea de tiempo de cada vídeo, con los textos en castellano e inglés) + `scripts/componer.mjs`, que dibuja cada fotograma. `TIEMPOS=2,10,30 node scripts/componer.mjs …` saca solo esos instantes para revisar.
3. **Montar** — `scripts/montar.sh`: fotogramas + música con fundidos, sonoridad normalizada en dos pasadas a −14 LUFS (pico −1,5 dBTP), H.264 yuv420p (rango de TV) + AAC 256 kbps.
4. **Subtítulos** — `scripts/subtitulos.mjs`: salen de la misma línea de tiempo (lo que se ve en pantalla, en castellano e inglés).
5. **Imágenes** — `compositor/foto.html` + `lineas/fotos.json` + `scripts/fotos.mjs`.
6. **Clips** — `scripts/clips.sh` (componer + montar + subtítulos + portada de cada clip de `lineas/clips/`).
7. **Comprobar** — `scripts/verificar.sh` (ffprobe/ffmpeg) y hojas de fotogramas revisadas a mano.

## Regenerarlo todo

Necesita Node 26, Chromium en `/usr/bin/chromium` (o `CHROMIUM=…`), ffmpeg y ImageMagick. Hay que **grabar en horario de servicio** (laborable de 8 a 20 h es lo ideal) para que haya tiempo real.

```bash
cd promo
npm install                                    # puppeteer-core
# música: ver «Música y licencias» → assets/easy-lemon.mp3
node scripts/capturar-app.mjs todas            # ~2 min; o una escena: … planificador
node scripts/componer.mjs lineas/horizontal.json render/horizontal 2
node scripts/componer.mjs lineas/vertical.json   render/vertical 2
scripts/montar.sh render/horizontal lineas/horizontal.json out/mou-te-youtube.mp4 -14
scripts/montar.sh render/vertical   lineas/vertical.json   out/mou-te-vertical.mp4 -14
node scripts/subtitulos.mjs lineas/horizontal.json out/mou-te-youtube
node scripts/subtitulos.mjs lineas/vertical.json   out/mou-te-vertical
scripts/clips.sh
node scripts/fotos.mjs
scripts/verificar.sh > verificacion.md
```

Si se regraban las escenas, los datos en directo cambian: revisar las hojas de fotogramas (que la ruta elegida y los textos sigan cuadrando) antes de publicar.

Otros scripts:
- `scripts/medir-peticiones.mjs [url] [s]`: peticiones por minuto de cada pantalla (resultados en el `LEEME.md` de la app).
- `scripts/probar-planificador.mjs [url]`: prueba en producción los trayectos del fallo del planificador.

## Lo que solo puede hacer Sergio

- **Publicar** en YouTube, TikTok e Instagram (con los textos de `textos-publicacion.md`, que incluyen la atribución obligatoria de la música).
- **Capacidad:** con el lote y la pausa, el plan gratuito de Workers da para unos 18.000 minutos de uso al día (ver `LEEME.md` de la app). Si la promoción funciona y se acerca al límite (100.000 peticiones al día compartidas con las demás apps), contratar **Workers Paid (5 $/mes)** en Cloudflare y apuntarlo en `LEEME.md`.
- Opcional, antes de una difusión grande: escribir a FGV y ATMV para confirmar el uso de sus datos (ver «Licencia de los datos» en `LEEME.md`).

## Publicaciones programadas (28-11-2026)

| Cuándo | Red | Vídeo |
|---|---|---|
| Martes 1/12, 18:00 | YouTube | `mou-te-youtube.mp4` (https://youtu.be/ZVdFkfSKrNs), con miniatura, etiquetas y subtítulos en castellano |
| Martes 1/12, 19:30 | TikTok | vídeo vertical completo (`mou-te-vertical-tiktok.mp4`, copia de 9,5 MB para poder subirlo desde el navegador) |
| Jueves 3/12, 19:30 | TikTok | clip del planificador |
| Viernes 4/12, 19:30 | TikTok | clip de avisos |
| Sábado 5/12, 12:30 | TikTok | clip de tiempo real |
| Domingo 6/12, 12:30 | TikTok | clip del metro |
| Lunes 7/12, 19:30 | TikTok | clip sin conexión |

En TikTok: comentarios activados, sin reutilización de contenido (dúos/stitch) y marcado como «Tu marca». Pendiente de Sergio: verificar el canal de YouTube (youtube.com/verify) para que los enlaces de la descripción se puedan pulsar, y añadir los subtítulos en inglés (`out/mou-te-youtube.en.srt`) desde Subtítulos → Añadir idioma.
