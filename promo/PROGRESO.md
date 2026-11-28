# PROGRESO de la meta de promoción

Especificación completa: `promo/META.md` (solo local, no está en git). Contexto: `CONTEXTO.md`.

## Reanudación programada
- Tarea de Claude Code `dbfda5f0`: todos los días a las 19:45 (el programador la desplaza; la primera fue el 28-11 a las 20:15). Solo existe mientras siga abierta la sesión de Claude Code; caduca a los 30 días.
- Si no salta: abrir Claude Code en ~/ClaudeProjects/moute y escribir «continúa».

## Estado
- [x] 1. Planificador «salir ahora» (código, tests y desplegado) — falta repetir la prueba en producción a una hora en la que ir andando gane al tranvía
- [~] 2. Capacidad: código, tests y despliegue hechos (commit 79791b5). Falta: medida «después», tiempos del lote y LEEME.md
- [x] 3. Tour de bienvenida (commit 79791b5; revisado a ojo en móvil y escritorio). Falta documentarlo en LEEME.md
- [ ] 4. Vídeo horizontal de YouTube + SRT + música + miniatura
- [ ] 5. Vertical + 3–5 clips con portada
- [ ] 6. Imágenes de Instagram
- [ ] 7. promo/textos-publicacion.md
- [ ] 8. Verificación con ffprobe/ffmpeg y fotogramas revisados
- [ ] 9. promo/LEEME.md y LEEME.md de la app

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

## Siguiente paso exacto
1. Cuando el Action de b0a6c62 esté desplegado: `cd promo && node scripts/medir-peticiones.mjs https://moute.canoojson.dev 120`
   (medida «después») y medir el lote con/sin caché con curl; escribir la sección de capacidad en LEEME.md.
2. Grabar todas las escenas en producción: `node scripts/capturar-app.mjs todas` (horario de servicio).
3. Compositor del vídeo (HTML fotograma a fotograma con el móvil, textos y toques) y montaje con ffmpeg.
