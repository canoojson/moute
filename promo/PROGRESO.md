# PROGRESO de la meta de promoción

Especificación completa: `promo/META.md` (solo local, no está en git). Contexto: `CONTEXTO.md`.

## Reanudación programada
- Tarea de Claude Code `dbfda5f0`: todos los días a las 19:45 (el programador la desplaza; la primera fue el 28-11 a las 20:15). Solo existe mientras siga abierta la sesión de Claude Code; caduca a los 30 días.
- Si no salta: abrir Claude Code en ~/ClaudeProjects/moute y escribir «continúa».

## Estado
- [x] 1. Planificador: arreglado, tests, desplegado y comprobado en producción (promo/scripts/probar-planificador.mjs, 28-11 19:48: 4/4 trayectos, 1,2–1,9 s, T4 en Parc Científic → Campus)
- [x] 2. Capacidad: lote, pausa, desplegado; medido antes/después y documentado en LEEME.md
- [x] 3. Tour: hecho, desplegado y documentado en LEEME.md
- [x] 4. Vídeo YouTube 1920×1080 60 fps 76 s, SRT es/en, música CC BY citada, miniatura 1280×720
- [x] 5. Vertical 59,5 s a −14 LUFS + 5 clips (16,5–30 s) con portada
- [x] 6. Instagram: carrusel 8×1080×1350, publicación 1080×1080, 3 historias 1080×1920
- [x] 7. promo/textos-publicacion.md
- [x] 8. Verificado: promo/verificacion.md (ffprobe/ffmpeg) + fotogramas revisados a mano
- [x] 9. promo/LEEME.md y LEEME.md de la app

## Fase 1: causa y arreglo del planificador (Parc Científic → Campus)
Había tres fallos que se sumaban:
1. **RAPTOR usaba el paseo directo como cota** (`mejorDestino = salida + paseo`), así que descartaba el
   transporte que llega más tarde que yendo andando (el L4 entre Parc Científic y Campus). La primera
   vuelta volvía solo con el paseo y `siguiente()` devolvía `null`: el barrido de salidas se cortaba y
   nunca aparecía el tranvía. Además, una parada a la que se llega andando en la ronda 0 bloqueaba en
   `mejor[]` cualquier vehículo que llegase después.
   Arreglo: `shared/planificador.ts` añade el paseo aparte (sin pasarlo como cota) y `shared/raptor.ts`
   no anota en `mejor[]` las llegadas a pie de la ronda 0. El filtro del paseo en «salir» cuenta la
   espera desde la hora pedida.
2. **«Consultando el tiempo real…» no acababa nunca**: si no había vehículos, no aplicaba el tiempo real
   o fallaban los paneles, `planificarTR` salía sin avisar y la fase se quedaba en `horario`.
   Arreglo: `src/lib/plan.ts` termina SIEMPRE con una fase definitiva (`directo` o `sinDirecto`).
3. **Sin tope de tiempo ni manejo de errores del worker**: si el Web Worker fallaba al cargar o no
   respondía, la promesa no se resolvía nunca (cargando para siempre).
   Arreglo: tope de 20 s, `onerror`/`onmessageerror` rechazan y se crea un worker nuevo; el worker no
   guarda una carga de datos fallida. La vista muestra el error con «Reintentar» y descarta resultados
   de cálculos viejos.
Tests: `test/planificador.test.ts` (reproduce el fallo; fallaba antes del arreglo) y `test/plan.test.ts`
(solo a pie, tiempo real caído, worker colgado, worker que revienta).
Comprobado con datos reales: salir/llegar, Parc Científic→Campus, →Ajuntament, Aeropuerto→Malva-rosa,
Vera↔Nord (30–120 ms por cálculo).

## Medida «antes» (producción, 28-11-2026 17:10, sábado, 120 s por pantalla)
| Pantalla | Peticiones/min | Desglose (/min) |
|---|---:|---|
| Mapa general | 22.5 | /api/vehiculos 4, /api/llegadas 18, /api/avisos 0.5 |
| Ficha de parada (Colón, metro) | 25.5 | /api/llegadas 25, /api/avisos 0.5 |
| Ficha de parada (EMT, Ajuntament) | 31.5 | /api/llegadas 27, /api/vehiculos 4, /api/avisos 0.5 |
| Ficha de línea (metro L1) | 10.5 | /api/llegadas 10, /api/avisos 0.5 |
| Planificador «salir ahora» (Parc Científic → Ajuntament) | 49 | /api/vehiculos 5, /api/llegadas 43.5, /api/avisos 0.5 |
| Mapa general — en segundo plano | 22.5 | /api/vehiculos 4, /api/llegadas 18, /api/avisos 0.5 |

## Captura de la app (promo/scripts/capturar-app.mjs + promo/escenas.mjs)
- Tiempo virtual de Chromium (60 fps exactos) con GPU (Vulkan, RTX 5070), móvil 390×844 a 3×.
- Trucos imprescindibles (ya en el script): flags `--disable-gpu-vsync --disable-frame-rate-limit
  --run-all-compositor-stages-before-draw` (sin ellos la captura se atasca con pasos de 16,7 ms);
  «latido» de un píxel por fotograma; desplazamientos con rAF propio (el smooth nativo se cuelga).
- Escena planificador probada en local: Mercat Central → La Pepica (bus 32), ~18 s de captura.

## Lote (producción, 28-11 ~17:40, 9 estaciones de metro)
Sin caché: 0,85–0,98 s (Worker 754–803 ms), 9/9 sin errores · con caché: 0,08–0,09 s (Worker 0–13 ms).
Medida «después» por pantalla: ver promo/medida-despues.txt (si está incompleta, repetir:
`cd promo && node scripts/medir-peticiones.mjs https://moute.canoojson.dev 120`).

## Vídeo: estado
- Escenas grabadas en producción (28-11 ~17:45): render/app/{mapa,parada,avisos,planificador,metro,sinconexion,tour}
  (sinconexion ya corta la red ANTES de abrir el planificador: muestra «según el horario»).
- Compositor: promo/compositor/ + lineas/horizontal.json + scripts/componer.mjs (TIEMPOS=… para vista previa).
- Vista previa revisada: render/previa-h.jpg. Pendiente de corregir:
  1. ◐/○ salen mal con Inter: dibujar los puntos con CSS (<i class="pt lleno|medio|vacio">) en lineas/*.json.
  2. Planificador en producción: la 1.ª opción salió «afectada por incidencia» y el desplazamiento de t=16
     enseña avisos en vez del paso a paso. Revisar render/plan-prod.jpg; quitar ese desplazamiento o elegir
     otra opción (`tocar: '.opciones > *'` con `texto`), y regrabar `node scripts/capturar-app.mjs planificador`.
- Música: Kevin MacLeod «Easy Lemon» (incompetech.com, CC BY 4.0, atribución obligatoria). Se descartaron las
  pistas Suno de airpods-video: su CC0 no está claro.

## Siguiente paso exacto
1. Corregir los dos puntos de arriba y componer: `cd promo && node scripts/componer.mjs lineas/horizontal.json render/horizontal`.
2. scripts/montar.sh (ffmpeg: fotogramas + música con fundido, 60 fps, libx264) y SRT es/en desde la línea de tiempo.
3. LEEME.md de la app: sección de capacidad (antes/después, lote, minutos al día) y del tour.
4. Vertical (lineas/vertical.json, ≤60 s, −14 LUFS), clips, miniatura, Instagram, textos, verificación, promo/LEEME.md.

## 28-11 ~19:50
- Arreglo extra: los avisos futuros («Desde 04/12») ya no marcan rutas de hoy como afectadas (cdaa11e).
- Planificador regrabado tras ese arreglo; leyenda ● ◐ ○ dibujada con CSS en el compositor.
- Montaje: `scripts/montar.sh <fotogramas> <linea.json> <salida.mp4> [LUFS]`; subtítulos: `scripts/subtitulos.mjs`.
- Música: promo/assets/easy-lemon.mp3 (copiada de airpods-video; no va a git).

## 28-11 ~20:30
- Hechos: vídeo horizontal y vertical montados (out/), SRT, miniatura, carrusel/publicación/historias, textos-publicacion.md, promo/LEEME.md, scripts/verificar.sh.
- En marcha: scripts/clips.sh (5 clips).
- Pendiente: (1) montar.sh a yuv420p rango TV (ahora sale yuvj420p); (2) recomponer los fotogramas borrados del planificador
  (render/horizontal 2071–3510, render/vertical 1171–2550) por el ajuste de texto: `node scripts/componer.mjs lineas/horizontal.json render/horizontal 2`
  (reanuda solo los que faltan) y lo mismo con vertical; (3) volver a montar todo; (4) verificar.sh > verificacion.md y revisar fotogramas de clips.

## 28-11 ~21:00
- Petición de Sergio resuelta: «Añadir casa/trabajo» tiene pantalla propia (src/views/ElegirSitio.tsx), acepta «Mi ubicación»
  y guarda la calle; ✎ para cambiar y «Quitar». Desplegado y probado en producción.
- 5 clips hechos con portada y SRT; montar.sh ya saca yuv420p rango TV (bt709).
- En marcha: recomponer planificador + volver a montar todo + verificar.sh > promo/verificacion.md.
- Siguiente: revisar verificacion.md, extraer fotogramas de los mp4 finales y revisarlos, commit, y dar la meta por terminada.

## META TERMINADA (28-11-2026 ~21:15)
Todo hecho y verificado. Reanudación programada borrada. Solo queda lo que hace Sergio: publicar (textos-publicacion.md)
y, si hiciera falta capacidad, contratar Workers Paid (ver promo/LEEME.md).
