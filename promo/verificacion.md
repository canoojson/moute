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

## Revisión automática de TODOS los fotogramas

Se puntuó el cambio entre cada fotograma y el anterior en los 7 vídeos (`ffmpeg … select='gte(scene,0)',metadata=print:key=lavfi.scene_score`: 14.730 fotogramas). Ninguno supera 0,25 (un corte de escena suele pasar de 0,3); el máximo es 0,093. Los 3 mayores saltos de cada vídeo se extrajeron (fotograma anterior y posterior) y se revisaron a mano: son el desplazamiento de la lista de avisos, el toque en la sugerencia y en la ruta del planificador y los fundidos hacia el cierre. Sin parpadeos, saltos de imagen ni pantallas de carga.

| Vídeo | Mayores saltos (t, puntuación) |
|---|---|
| YouTube | 32,20 s (0,055) · 28,70 s (0,048) · 5,47 s (0,034) |
| Vertical | 46,50 s (0,093) · 43,00 s (0,081) · 35,00 s (0,045) |
| Clip avisos | 8,20 s (0,093) · 4,70 s (0,081) · 5,32 s (0,028) |
| Clip metro | 13,65 s (0,008) · 2,62 s (0,008) · 13,92 s (0,008) |
| Clip planificador | 18,00 s (0,045) · 12,50 s (0,042) · 5,60 s (0,041) |
| Clip sin conexión | 6,70 s (0,036) · 11,92 s (0,009) · 11,58 s (0,007) |
| Clip tiempo real | 17,20 s (0,040) · 20,42 s (0,009) · 20,15 s (0,008) |

## Prueba de reproducibilidad (de cero)

Clip «sin conexión» regenerado entero en carpetas aparte (sin tocar el material final), 28-11-2026 ~21:35:
`capturar-app.mjs` (grabación nueva en producción, 10 s) → `componer.mjs` (990 fotogramas, 84 s) → `montar.sh` → `subtitulos.mjs`.
Total 1 min 42 s. Resultado: 1080×1920, 60 fps, 990 fotogramas, 16,5 s, yuv420p, −14,0 LUFS, SRT es/en; fotograma de t=8 s revisado (ruta calculada sin conexión, «Programado»). Las carpetas de prueba se borraron después.

## Revisión a mano, un fotograma por segundo

247 fotogramas (1 por segundo de los 7 vídeos finales: YouTube 76, vertical 60, clips 111) revisados uno a uno en hojas de contactos: sin textos cortados, sin pantallas de carga ni errores de la app, cada texto acompaña a su pantalla, «App no oficial» en todas las escenas; los únicos fotogramas vacíos son los fundidos de 0,45 s entre portada, escena y cierre.

## Revisión a mano de TODOS los fotogramas

Los 14.730 fotogramas de los 7 vídeos finales extraídos con `ffmpeg -vf tile` en 51 hojas de 300 fotogramas (YouTube 16, vertical 12, clips 23) y revisados a ojo hoja por hoja: secuencias continuas en todos los vídeos, sin fotogramas negros, saltos, parpadeos, pantallas de carga ni errores; solo los fundidos previstos entre portada, escenas y cierre.

## Medida de peticiones simultánea

Versión anterior (`dacd24c`) y actual medidas a la vez (20:20–20:34) en local contra las fuentes reales, con el mismo script: antes 22,5 / 25,5 / 31,5 / 10,5 / 51,5 / 22,5 → después 4,5 / 4,5 / 7,5 / 1,5 / 8,5 / 0 peticiones/min (mapa, parada metro, parada EMT, línea, planificador, segundo plano). Coincide con la medida en producción de las 17:10/17:35.
