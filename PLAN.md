# Plan: «Mou-te» — transporte público de Valencia todo en uno (PWA)

> **Cambios acordados después de aprobar el plan (2026-11-28):**
> - Sin R2: los horarios van como archivos estáticos de la app (1,2 MB comprimidos).
> - La actualización diaria la hace un GitHub Action (nada en el PC de Sergio). Abre un issue si un horario caduca en menos de 7 días.
> - Las incidencias, los desvíos y el tiempo real dentro del planificador pasaron de la fase F5 a la meta principal (están hechos).
> - Fuente de MetroBus encontrada: el GTFS público de la ATMV (ver DATOS.md).
> - Los trazados de Metrovalencia salen de OpenStreetMap, porque el GTFS de FGV solo trae un punto por estación.

## Contexto
Sergio quiere una app tipo finanzas (PWA en Cloudflare), pero de transporte: horarios de **Metrovalencia (metro + tranvía), EMT y MetroBus** en una sola app, con **posición en tiempo real** de los vehículos (buses seguro, metros si hay datos), y con lo que la diferencia: un **planificador puerta a puerta**. El usuario pone a dónde va (dirección, local, restaurante o coordenadas) y la app le da todas las combinaciones en transporte público, paso a paso. Se empieza por Valencia y más adelante se amplía (Cercanías, Valenbisi, otras ciudades).

Decisiones del usuario: **pública y sin login** (favoritos en el móvil), **sí a endpoints no oficiales** de tiempo real si no hay feed abierto (con caché y caída a horario teórico), **Cloudflare en un subdominio de canoojson.dev**.

## Decisiones técnicas (las tomo yo)
- **Nombre y dominio:** «Mou-te» (muévete, en valenciano) → `moute.canoojson.dev`. Repo privado `canoojson/moute` en `~/ClaudeProjects/moute`.
- **Stack igual que finanzas** (`~/ClaudeProjects/finanzas`): Vite + Preact (`src/`), Worker con Hono (`worker/`), código común en `shared/`, `@cloudflare/vite-plugin`, `assets` en modo SPA con `run_worker_first: ["/api/*"]`. Se copia la estructura de `package.json`/`wrangler.example.jsonc`/`vite.config.ts` de finanzas, quitando Access/push/D1 de usuarios.
- **Mapa:** MapLibre GL JS con teselas vectoriales de **OpenFreeMap** (gratis, sin clave), con estilo oscuro propio. Colores oficiales de cada línea sacados del GTFS.
- **Datos estáticos (GTFS → paquete propio):** un script Node (`tools/build-data.ts`) descarga los GTFS de EMT, FGV y MetroBus, los unifica (ids con prefijo `emt:`, `fgv:`, `mb:`), simplifica los trazados y genera un **paquete compacto** (paradas, líneas, trazados, horarios por tipo de día, transbordos a pie precalculados entre paradas a ≤400 m). Se sube a **R2** con versión; el cliente lo descarga una vez y lo cachea (IndexedDB/Service Worker). Se regenera cada semana con un **GitHub Action** programado (los GTFS de EMT caducan cada ~mes).
- **Planificador = RAPTOR en el navegador:** algoritmo RAPTOR (el de los planificadores modernos) en TypeScript, en un Web Worker del cliente, sobre el paquete compacto. Valencia es pequeña (decenas de líneas), así que cabe y responde en milisegundos, funciona sin conexión y no cuesta servidor. Variante *range RAPTOR* para dar varias opciones (más rápida, menos transbordos, menos caminar). Modos: «salir ahora», «salir a las…», «llegar a las…».
- **Destinos libres:** geocodificación con **Photon** (OSM, admite locales y restaurantes por nombre) sesgada a Valencia, con Nominatim de respaldo; coordenadas pegadas o pulsando el mapa; «mi ubicación» con GPS. Todo pasa por el Worker (`/api/geocode`) con caché y límite de peticiones, para no enviar nada identificable a terceros.
- **Tramos a pie:** acceso/salida = paradas a ≤1 km del origen/destino (distancia × 1,3). El trazado a pie que se dibuja se pide a Valhalla (servidor público FOSSGIS) vía Worker, con línea recta de respaldo.
- **Tiempo real:** el Worker hace de proxy con caché (Cache API, 15–30 s) para no saturar a las operadoras: `/api/rt/arrivals/:stop`, `/api/rt/vehicles?route=…`. Si una fuente falla → se muestra horario teórico marcado como tal. Para metro, si no hay posiciones, se muestra **posición estimada** interpolando entre estaciones con el horario + retraso conocido (marcada como «estimada»).
- **Sin D1 de usuarios** (no hay login): favoritos, recientes y casa/trabajo en `localStorage`. Si más adelante hace falta guardar algo en servidor (p. ej. avisos), se añade D1.
- **Sin IA** en la app (como en finanzas).

## Fases

### F0 — Investigación de fuentes (antes de programar)
Comprobar y documentar en `moute/DATOS.md`, con URL, licencia, frecuencia y ejemplo de respuesta:
- GTFS EMT (portal opendata.vlci.valencia.es / datos.gob.es), GTFS FGV (NAP / FGV), **GTFS MetroBus** (NAP, ATMV, Transitland «autobús interurbano Comunidad Valenciana»; si no existe, plan B: extraer de la web/app oficial de MetroBus).
- Tiempo real: llegadas y posiciones de EMT (endpoints de emtvalencia.es / su app), llegadas de FGV (web de Metrovalencia), MetroBus (SAE de ATMV si ya está en marcha).
- Resultado: tabla «qué hay oficial / qué no oficial / qué no existe», que decide el alcance real de F3.

### F1 — Esqueleto y datos en el mapa
- Proyecto, Worker, despliegue en `moute.canoojson.dev`.
- `tools/build-data.ts` + subida a R2 + GitHub Action semanal.
- Mapa con todas las líneas y paradas, filtros por operadora, tocar parada → ficha.

### F2 — Horarios
- Buscador unificado (paradas, líneas, estaciones).
- Ficha de parada: próximas salidas de todas las líneas que pasan.
- Ficha de línea: recorrido, paradas y horario completo por día.
- Favoritos y recientes; PWA instalable y funcionando sin conexión con horario teórico.

### F3 — Tiempo real
- Llegadas en tiempo real en la ficha de parada (con icono de «en directo» vs «programado»).
- Vehículos moviéndose en el mapa (refresco cada ~15 s solo de lo visible / línea seleccionada).
- Metro: llegadas reales y posición real o estimada.

### F4 — Planificador puerta a puerta (lo diferencial)
- Pantalla «¿A dónde vas?»: origen (GPS por defecto) y destino (texto libre, local, coordenadas, punto en el mapa, casa/trabajo).
- RAPTOR en Web Worker → varias opciones ordenadas, con duración, hora de llegada, transbordos y minutos a pie.
- Detalle paso a paso: «Camina 4 min hasta Parada X» → «Coge la EMT 19 dirección …, 6 paradas» → «Bájate en …» → «Transbordo a Metro L3…» → «Camina hasta el destino», dibujado en el mapa con colores de línea.
- Modo «en ruta»: sigue tu posición y avisa en qué paso estás.

### F5 — Pulido
- Tiempo real dentro del planificador (ajustar opciones con retrasos y «este bus llega en 3 min, date prisa»).
- Avisos/incidencias de las operadoras si las publican.
- Accesibilidad, tema claro/oscuro, valenciano/castellano.

### Después (ampliar fronteras)
Cercanías Renfe (tiene GTFS + GTFS-RT oficial), Valenbisi (GBFS), y otras ciudades: como el paquete de datos es por GTFS, añadir una ciudad = añadir sus feeds al script.

## Archivos clave (nuevos)
- `moute/tools/build-data.ts` — GTFS → paquete compacto.
- `moute/shared/raptor.ts` — algoritmo de rutas (probado con tests).
- `moute/shared/format-datos.ts` — tipos del paquete, compartidos cliente/worker.
- `moute/worker/index.ts` — Hono: `/api/geocode`, `/api/walk`, `/api/rt/*`, `/api/data/version`.
- `moute/worker/rt/{emt,fgv,metrobus}.ts` — adaptadores de tiempo real, uno por operadora, con la misma interfaz.
- `moute/src/` — vistas Mapa, Parada, Línea, Planificador, Favoritos.

## Verificación
- **Tests (vitest):** RAPTOR con un mini-GTFS de juguete (casos: directo, un transbordo, transbordo a pie, sin servicio nocturno, «llegar a las»), y parser GTFS con un recorte real.
- **Contraste con la realidad:** 10 trayectos reales de Valencia (p. ej. Benimaclet → Ruzafa, Aeropuerto → playa de la Malvarrosa, una dirección de Paterna con MetroBus) comparados con Google Maps/Moovit: duración en ±10 % y opciones razonables.
- **Tiempo real:** comparar llegadas de la app con las de la web oficial en 3 paradas a la misma hora; ver buses moviéndose en el mapa.
- **Local:** `npm run dev` en localhost y prueba en el iPhone por la red local antes de desplegar; luego `npm run deploy` y prueba como PWA instalada.
