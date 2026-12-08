# CONTEXTO para un chat nuevo en ~/ClaudeProjects/moute

Este archivo es todo lo que necesita un chat nuevo de Claude Code abierto en esta carpeta para retomar el proyecto y lanzar la siguiente meta (material de promoción). Léelo entero antes de hacer nada.

## Cómo empezar (para Sergio)

1. Abre Claude Code en `~/ClaudeProjects/moute`.
2. Escribe: «Lee CONTEXTO.md».
3. Lanza la meta copiando el bloque de la sección «Meta» con `/goal`.

## Quién es Sergio y cómo trabajar con él

- **Responde SIEMPRE en castellano**, en todos los mensajes (también está en su CLAUDE.md global).
- Quiere que Claude tome las decisiones técnicas y creativas, y él solo revisa por encima al final.
- **No mirar archivos, carpetas ni datos personales suyos sin que lo pida.** Este proyecto y `~/ClaudeProjects/airpods-video`, que sirve de referencia, sí se pueden leer.
- Avisar antes de cortes que le afecten (reiniciar servicios de audio o del sistema).
- Nada publicado en redes sociales por Claude: eso lo hace él.

## Qué es Mou-te (estado a 2026-11-28)

PWA pública, sin login, de transporte público de València: **EMT, Metrovalencia (metro y tranvía) y MetroBus**. Tiene horarios, tiempo real, avisos e incidencias, y un **planificador puerta a puerta**: escribes una dirección, un local o unas coordenadas y te da las combinaciones paso a paso.

- **Producción:** https://moute.canoojson.dev (Cloudflare Worker «moute», dominio propio).
- **Repo:** `canoojson/moute`, privado, rama `main`. Cada push despliega mediante el GitHub Action `.github/workflows/datos.yml`.
- **Documentación del repo:**
  - [LEEME.md](LEEME.md): funcionamiento, mantenimiento y limitaciones.
  - [DATOS.md](DATOS.md): fuentes de datos.
  - [VERIFICACION.md](VERIFICACION.md): tests y comparación con Google Maps.
  - [PLAN.md](PLAN.md): plan original.
- **Stack:**
  - Interfaz: Vite + Preact (`src/`) y MapLibre con teselas de OpenFreeMap (`src/mapa.ts`).
  - Worker Hono (`worker/index.ts`): proxy con caché del tiempo real, avisos, buscador y rutas a pie.
  - `shared/`: RAPTOR, planificador y emparejado del tiempo real.
  - `tools/build-data.ts`: GTFS → `public/data`.
- **Tests:** `npm test` (40 pasan). Tipos: `npm run typecheck`. Desarrollo: `npm run dev`; para tener datos antes hay que ejecutar `node tools/build-data.ts`, o con `--offline` si ya existe `./cache`.
- **Último trabajo hecho:**
  - Las posiciones estimadas de los vehículos siguen el trazado real.
  - Se corrigen con el retraso de los paneles de llegada (`src/lib/ajuste.ts` y `src/lib/vehiculos.ts`).
  - En el mapa: ● real, ◐ ajustada con paneles, ○ solo horario (cada vehículo con icono de autobús, tranvía o metro y su línea).

### Detalles técnicos que conviene saber

- **Node 26** ejecuta TypeScript directamente. En `shared/` y `tools/` los imports llevan extensión `.ts`; en `src/` no, así que los scripts que importan de `src/` se ejecutan mejor con vitest.
- **Cloudflare bloquea el User-Agent de Python/urllib** en `moute.canoojson.dev` (403). Para probar la API, usa `curl` o un User-Agent de navegador.
- **El tiempo real depende de la hora:** de madrugada no hay metros ni buses. Para grabar el vídeo hay que capturar en horario de servicio (laborable, de 8 a 20 h, es lo ideal).
- **Navegador:** Chromium del sistema en `/usr/bin/chromium` (lo usa `puppeteer-core` en airpods-video). También está la extensión Claude in Chrome para revisar a mano.

## Capacidad en Cloudflare (por qué la fase 1 de la meta)

- **Plan gratuito de Workers:** 100.000 peticiones al día **compartidas con todas las apps de Sergio** (finanzas, etc.). Si se agotan, **todos los Workers fallan hasta las 00:00 UTC**.
- **Qué cuenta:** solo las peticiones a `/api/*`. Los archivos estáticos (app, horarios, mapa) son gratis e ilimitados.
- **Consumo medido en el código actual** (peticiones por minuto con la app abierta):
  - Mapa general: ~22.
  - Ficha de parada: ~40.
  - Planificador «salir ahora»: ~45.
  - Media: **~30 por minuto y usuario**, unos 3.300 minutos de uso al día. 100 personas a la vez agotarían el día en unos 35 minutos.
- **Mejora acordada:** paneles en una sola petición por lote, pausa en segundo plano e intervalos algo más largos. Debería bajar a unas 4–6 peticiones por minuto, entre 5 y 7 veces más capacidad.
- **Tiempos medidos (2026-11-28):** 9 paneles de metro sin caché tardan 1,4 s en paralelo frente a 6,2 s en serie; uno en caché, 0,2 s. Analizar los 9 paneles cuesta 1–2 ms de CPU (el límite es 10 ms por petición). El límite de consultas externas es 50 por petición.
- **Opción de pago:** Workers Paid (5 $/mes) quita el corte diario. **Lo decide y lo contrata Sergio**; si lo hace, apuntarlo en LEEME.md.

## Referencia: cómo se hizo la promoción de los AirPods

Carpeta `~/ClaudeProjects/airpods-video`. Se puede leer y reutilizar.

- **Salidas** (`out/`):
  - Vídeo horizontal y vertical.
  - Subtítulos `.srt` en castellano e inglés.
  - Miniatura de YouTube.
  - `reels/` con 5 clips por función y sus portadas.
- **Scripts** (`scripts/`):
  - `capture.mjs`: Puppeteer graba una interfaz HTML fotograma a fotograma, con `LAYOUT=v` para la versión vertical.
  - `assemble.sh`: ffmpeg monta las escenas con fundidos; la versión vertical lleva el audio a −14 LUFS.
  - `subtitles.py`: genera los SRT desde una línea de tiempo.
  - `mix.py`: mezcla el audio.
  - Hay renders 3D con un modelo de iPhone (`assets/iphone/source/iPhone 17 Pro.glb`).
- **Música:** en `assets/audio/src` hay pistas de Kevin MacLeod (incompetech), con licencia CC BY: exigen atribución en la descripción. Comprobar la licencia de cualquier pista que se use.

## Meta (copiar con /goal)

```
Material de promoción de Mou-te (https://moute.canoojson.dev) listo para que Sergio solo lo revise
y lo suba él a las redes, en ~/ClaudeProjects/moute/promo (mismo enfoque que ~/ClaudeProjects/airpods-video).
Contexto completo en ~/ClaudeProjects/moute/CONTEXTO.md: leerlo antes de empezar.

Hecho significa:
1. Antes de promocionar, la app aguanta más tráfico sin poner en riesgo las otras apps de Cloudflare:
   - Los paneles de llegadas que se usan para ajustar vehículos se piden en UNA sola petición por lote
     (/api/llegadas/lote), que el Worker resuelve en paralelo con caché compartida, con un tope de
     ~3 s por estación (si una tarda, el lote devuelve las demás), como máximo 16 estaciones.
   - El tiempo real se pausa con la app en segundo plano o la pantalla bloqueada y se reanuda al volver.
   - Las llegadas de la parada abierta siguen siendo una petición propia y rápida.
   - Queda medido y apuntado en LEEME.md: peticiones por minuto de un usuario en cada pantalla
     (antes y después), tiempo de respuesta del lote con y sin caché, y cuántos minutos de uso al día
     caben en el plan gratuito de Workers (100.000 peticiones/día compartidas con las demás apps).
   - Tests pasando y desplegado por el GitHub Action.
2. Vídeo de YouTube horizontal (1920×1080, 60 fps, 60–90 s) que muestre la app real en producción
   dentro de un móvil: el mapa con metros y buses moviéndose, una ficha de parada con llegadas en
   directo, un aviso de incidencia y, sobre todo, el planificador puerta a puerta (de una dirección
   o un restaurante a otro, con el paso a paso dibujado en el mapa). Subtítulos .srt en castellano e
   inglés sincronizados, música sin derechos con licencia apta para YouTube/TikTok/Instagram
   (licencia y atribución apuntadas) y miniatura de YouTube 1280×720.
3. Versión vertical (1080×1920, ≤ 60 s, audio a −14 LUFS) para Shorts, TikTok y Reels, y además
   de 3 a 5 clips cortos (15–30 s) de una función cada uno (planificador, tiempo real, metro en el
   mapa, avisos, funciona sin conexión), cada uno con su portada.
4. Imágenes para Instagram con la estética de la app (color #d6336c, logo de Mou-te): un carrusel de
   6–8 diapositivas a 1080×1350, una publicación suelta a 1080×1080 y 3 historias a 1080×1920.
5. Textos listos para copiar en promo/textos-publicacion.md: título, descripción y etiquetas para
   YouTube; texto y hashtags para TikTok, Reels e Instagram (cada publicación y el carrusel).
6. Todo comprobado: resoluciones, duraciones, fps y sonoridad medidas con ffprobe/ffmpeg, y
   fotogramas de cada vídeo revisados a mano (sin textos cortados, sin pantallas de carga ni
   errores en la app).
7. promo/LEEME.md con cada archivo, para qué red es, cómo se ha generado y cómo regenerarlo
   (scripts reproducibles). Los scripts van al repo; los vídeos, imágenes y fotogramas intermedios no
   (promo/out y promo/render en .gitignore).

Normas: capturas de la app real (no maquetas inventadas), en un trayecto y una hora con datos en
directo (horario de servicio). Nada personal en pantalla (ni la ubicación ni la casa de Sergio: usar
sitios públicos y favoritos de ejemplo). No usar logotipos de EMT, FGV ni ATMV y dejar claro que es
una app no oficial. No publicar nada en redes: eso lo hace Sergio.

Continuidad: mantener promo/PROGRESO.md al día tras cada paso terminado (qué está hecho, qué falta,
siguiente paso exacto). Si se agota el límite de uso o de tokens, NO abandonar la meta ni darla por
terminada: esperar a que se renueve (programando la reanudación si la herramienta lo permite) y
continuar desde PROGRESO.md justo donde se quedó.

Las decisiones técnicas y creativas las toma Claude sin preguntar. Solo debe parar si necesita algo
que solo puede hacer Sergio (pagar, cuentas, permisos); en ese caso lo apunta en promo/LEEME.md y
sigue con lo demás.
```
