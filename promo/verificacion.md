# Verificación del material (28-11-2026 20:12)

| Vídeo | Resolución | fps | Duración | Fotogramas | Formato | Sonoridad | Pico real | Requisito |
|---|---|---|---|---|---|---|---|---|
| `mou-te-youtube.mp4` | 1920×1080 | 60 | 76.00 s | 4560 | yuv420p | -14.0 LUFS | -1.4 dBFS | ✅ |
| `mou-te-vertical.mp4` | 1080×1920 | 60 | 59.50 s | 3570 | yuv420p | -14.0 LUFS | -1.4 dBFS | ✅ |
| `clips/mou-te-avisos.mp4` | 1080×1920 | 60 | 20.00 s | 1200 | yuv420p | -14.0 LUFS | -1.4 dBFS | ✅ |
| `clips/mou-te-metro.mp4` | 1080×1920 | 60 | 18.50 s | 1110 | yuv420p | -14.0 LUFS | -1.4 dBFS | ✅ |
| `clips/mou-te-planificador.mp4` | 1080×1920 | 60 | 30.00 s | 1800 | yuv420p | -14.0 LUFS | -1.4 dBFS | ✅ |
| `clips/mou-te-sin-conexion.mp4` | 1080×1920 | 60 | 16.50 s | 990 | yuv420p | -14.0 LUFS | -1.5 dBFS | ✅ |
| `clips/mou-te-tiempo-real.mp4` | 1080×1920 | 60 | 25.00 s | 1500 | yuv420p | -14.0 LUFS | -1.4 dBFS | ✅ |

| Imagen | Tamaño | Requisito |
|---|---|---|
| `youtube/miniatura.jpg` | 1280×720 | ✅ |
| `instagram/carrusel-1.jpg` | 1080×1350 | ✅ |
| `instagram/carrusel-2.jpg` | 1080×1350 | ✅ |
| `instagram/carrusel-3.jpg` | 1080×1350 | ✅ |
| `instagram/carrusel-4.jpg` | 1080×1350 | ✅ |
| `instagram/carrusel-5.jpg` | 1080×1350 | ✅ |
| `instagram/carrusel-6.jpg` | 1080×1350 | ✅ |
| `instagram/carrusel-7.jpg` | 1080×1350 | ✅ |
| `instagram/carrusel-8.jpg` | 1080×1350 | ✅ |
| `instagram/historia-1.jpg` | 1080×1920 | ✅ |
| `instagram/historia-2.jpg` | 1080×1920 | ✅ |
| `instagram/historia-3.jpg` | 1080×1920 | ✅ |
| `instagram/publicacion.jpg` | 1080×1080 | ✅ |
| `clips/mou-te-avisos-portada.jpg` | 1080×1920 | ✅ |
| `clips/mou-te-metro-portada.jpg` | 1080×1920 | ✅ |
| `clips/mou-te-planificador-portada.jpg` | 1080×1920 | ✅ |
| `clips/mou-te-sin-conexion-portada.jpg` | 1080×1920 | ✅ |
| `clips/mou-te-tiempo-real-portada.jpg` | 1080×1920 | ✅ |

Subtítulos:
- `mou-te-vertical.en.srt`: 9 subtítulos, último hasta 00:00:59,300
- `mou-te-vertical.es.srt`: 9 subtítulos, último hasta 00:00:59,300
- `mou-te-youtube.en.srt`: 9 subtítulos, último hasta 00:01:15,800
- `mou-te-youtube.es.srt`: 9 subtítulos, último hasta 00:01:15,800
- `clips/mou-te-avisos.en.srt`: 4 subtítulos, último hasta 00:00:19,800
- `clips/mou-te-avisos.es.srt`: 4 subtítulos, último hasta 00:00:19,800
- `clips/mou-te-metro.en.srt`: 3 subtítulos, último hasta 00:00:18,300
- `clips/mou-te-metro.es.srt`: 3 subtítulos, último hasta 00:00:18,300
- `clips/mou-te-planificador.en.srt`: 5 subtítulos, último hasta 00:00:29,800
- `clips/mou-te-planificador.es.srt`: 5 subtítulos, último hasta 00:00:29,800
- `clips/mou-te-sin-conexion.en.srt`: 3 subtítulos, último hasta 00:00:16,300
- `clips/mou-te-sin-conexion.es.srt`: 3 subtítulos, último hasta 00:00:16,300
- `clips/mou-te-tiempo-real.en.srt`: 4 subtítulos, último hasta 00:00:24,800
- `clips/mou-te-tiempo-real.es.srt`: 4 subtítulos, último hasta 00:00:24,800

## Revisión a mano (28-11-2026, ~21:20)

- Fotogramas cada 2 s extraídos de **los 7 MP4 finales** (`ffmpeg -vf fps=1/2`): YouTube (38), vertical (30) y los 5 clips (55). Revisados uno a uno: ningún texto cortado, ninguna pantalla de carga ni error de la app, el texto de cada momento coincide con lo que se ve en el móvil (el cambio «Las mejores combinaciones» → «Paso a paso» cae en el toque de la ruta), «App no oficial» visible en todas las escenas. Los únicos fotogramas vacíos son los fundidos de 0,45 s entre portada/escena/cierre.
- Miniatura (`youtube/miniatura.jpg`), carrusel, publicación, historias y portadas revisadas una a una (tamaños arriba).
- SRT: castellano e inglés revisados; sus tiempos salen de la misma línea de tiempo que los textos en pantalla.
- `.gitignore`: `promo/out`, `promo/render`, `promo/node_modules` y `promo/assets` ignorados (`git check-ignore -v` comprobado). En git solo están scripts, líneas de tiempo, compositor y documentación.
- Medidas de peticiones «antes» y «después» hechas con el mismo script (`scripts/medir-peticiones.mjs`, 120 s por pantalla, mismas pantallas y trayectos), el mismo día, en producción y con servicio (17:10 y 17:35).
