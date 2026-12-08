# Mou-te

Transporte público de València en una sola app: **EMT, Metrovalencia (metro y tranvía) y MetroBus**, con horarios, tiempo real, avisos y un **planificador puerta a puerta**. Escribes a dónde vas (una dirección, un local, un restaurante o unas coordenadas) y te da todas las combinaciones paso a paso.

- **Web/PWA:** https://moute.canoojson.dev. Es pública y sin login. En el iPhone: Safari → Compartir → «Añadir a pantalla de inicio».
- **Repo:** `canoojson/moute`, privado, rama `main`.
- **Fuentes de datos:** ver [DATOS.md](DATOS.md). **Pruebas y comparación con Google Maps:** ver [VERIFICACION.md](VERIFICACION.md). **Plan original:** [PLAN.md](PLAN.md).

## Qué hace

| Función | Dónde |
|---|---|
| Mapa con todas las líneas y paradas de las 3 operadoras, con filtro por operadora | Pantalla principal (botones EMT / Metro / MetroBus) |
| Ficha de parada: próximas salidas mezclando tiempo real y horario, retrasos, «según el tiempo real, no pasa», avisos de sus líneas | Tocar una parada, o el buscador |
| Seguir un vehículo: al tocar una salida en una parada, el mapa muestra solo ese vehículo, dónde va, cuánto le queda y su recorrido hasta la parada; al volver atrás reaparecen todos | Ficha de parada → tocar una salida (o el vehículo en el mapa) |
| Ficha de línea: recorrido por sentido, horario completo de cualquier día y parada, vehículos en el mapa | Tocar una línea en una parada, o el buscador («19», «L3», «150») |
| Planificador: «Salir ahora», «Salir a las…» o «Llegar a las…»; origen y destino por dirección, sitio, coordenadas, punto del mapa, GPS, casa o trabajo | «¿A dónde vas?» |
| Avisos e incidencias de las 3 operadoras | Icono ⚠ de arriba a la derecha |
| Favoritos (paradas, líneas, lugares), casa y trabajo, recientes | Inicio, guardados solo en el dispositivo |
| Funciona sin conexión con el horario programado | Service worker (`public/sw.js`) |

Cómo se marca cada dato:
- **Verde latiendo:** en directo.
- **🕒:** programado (horario oficial).
- **Vehículos en el mapa:** una píldora con el icono del vehículo (autobús, tranvía o metro) y su línea. En la vista general se ven todos a la vez: EMT, metro, tranvía y MetroBus.
  - ● Relleno: posición real (GPS).
  - ◐ Semirrelleno (icono relleno, número en hueco): estimada y corregida con el retraso que anuncian los paneles de llegada en directo.
  - ○ Hueco: estimada solo con el horario.
- **Paradas en el mapa:** poste con un autobús (EMT en rojo, MetroBus en amarillo) y estación redonda con un tren o un tranvía (Metrovalencia). Al tocar el mapa se abre la parada o el vehículo más cercano al dedo, en un margen de unos 22 px.
- **Sin zoom de la página:** ni pellizco ni doble toque (solo se amplía el mapa).
- **⚠:** afectado por una incidencia.

## Cómo está hecho

```
tools/build-data.ts      Descarga los 3 GTFS → public/data/{network.json, tt.bin.gz, meta.json}
tools/vias-fgv.ts        Vías reales de Metrovalencia desde OpenStreetMap (el GTFS de FGV no trae trazados buenos)
shared/raptor.ts         Planificador RAPTOR con retrasos, cancelaciones, paradas cerradas, tramos cortados y líneas suspendidas
shared/planificador.ts   Puerta a puerta: paradas cercanas, varias opciones, «llegar a las…»
shared/tiempo-real.ts    Empareja llegadas en directo con el horario; convierte avisos en cortes
worker/index.ts          Worker (Hono): /api/llegadas, /api/llegadas/lote, /api/vehiculos, /api/avisos, /api/buscar, /api/inverso, /api/pie
worker/rt/parsers.ts     Lectura de las respuestas de cada operadora
src/                     PWA (Preact + MapLibre + OpenFreeMap); el planificador corre en un Web Worker
shared/alinear.ts        Encaja las paradas de cada variante sobre su trazado (lazos, líneas circulares, ida y vuelta)
tools/auditar-recorridos.ts  Revisa que cada variante de cada línea sigue su recorrido (npm run auditar)
.github/workflows/datos.yml   Action diario: horarios nuevos → tests → despliegue (solo si cambian)
```

Decisiones importantes:
- **El horario va dentro de la app**, sin R2 ni base de datos: 1,2 MB comprimido para 162 líneas, 2.437 paradas y 57.766 viajes. Las rutas se calculan en el propio móvil, en unos 100 ms, y funcionan sin conexión.
- **El tiempo real pasa por el Worker con caché** (20 s las llegadas, 15 s los vehículos, de 2 a 10 min los avisos), para no saturar a las operadoras. Si una fuente falla, la app lo indica y usa el horario.
- **Planificador con tiempo real:**
  1. Primero calcula con el horario y los avisos vigentes.
  2. Después consulta el tiempo real de las paradas donde hay que subir.
  3. Empareja cada llegada con su viaje y recalcula: aplica retrasos y descarta los viajes que, según el panel, no van a pasar.
  4. Los avisos de «corte» que citan dos estaciones de la línea se convierten en un tramo cortado, y los de suspensión total, en una línea suspendida.
- **Versión de datos = hash del contenido.** Si las operadoras no publican nada nuevo, la versión no cambia y el Action no redespliega.

## Capacidad en Cloudflare (peticiones)

> **Desde el 2026-12-06** https://moute.canoojson.dev lo sirve el servidor de casa (Cloudflare Tunnel) y el Worker queda de respaldo, sin dominio. Esta sección solo aplica si se vuelve al Worker: con el ajuste de toda la red en la vista general (4 lotes cada 40 s), una persona con el mapa abierto hace unas 9 peticiones por minuto.

El plan gratuito de Workers da **100.000 peticiones al día, compartidas con todas las apps de la cuenta**; si se agotan, todos los Workers fallan hasta las 00:00 UTC. Solo cuentan las peticiones a `/api/*`: la app, los horarios y el mapa son estáticos y no cuentan. Las consultas que el Worker hace a las operadoras tampoco cuentan como peticiones (son subpeticiones, máximo 50 por petición).

Para gastar poco:
- **`/api/llegadas/lote?p=fgv:70,emt:2219,…`**: hasta 16 paneles en una sola petición. El Worker los pide en paralelo con la caché compartida de 20 s, corta cada estación a los **3 s** (el lote sale con las demás y la lenta llena la caché igualmente con `waitUntil`) y responde con `ms`. Lo usan el ajuste de vehículos y el planificador. La ficha de una parada sigue con su petición propia (`/api/llegadas/:op/:cod`), que es rápida.
- **Pausa en segundo plano** (`src/lib/visible.ts`): con la app oculta o la pantalla bloqueada no se pide nada; al volver se pone al día enseguida.
- Intervalos: vehículos cada 20 s, paneles de ajuste cada 40 s, ficha de parada cada 20 s, avisos cada 2 min, planificador «salir ahora» cada minuto. Las posiciones estimadas se recalculan en el móvil cada segundo (sin peticiones; ~2 ms con la CPU 4× más lenta).

**Medido en producción** el sábado 28-11-2026 hacia las 17:10 (antes) y las 17:35 (después), con servicio, **con el mismo método las dos veces**: `promo/scripts/medir-peticiones.mjs`, las mismas pantallas y trayectos, 15 s de carga sin contar y 120 s contando por pantalla (resultados brutos en `promo/medida-despues.txt`):

| Pantalla | Antes (pet./min) | Después (pet./min) |
|---|---:|---:|
| Mapa general | 22,5 | 4,5 |
| Ficha de parada de metro (Colón) | 25,5 | 4,5 |
| Ficha de parada de EMT (Ajuntament) | 31,5 | 7,5 |
| Ficha de línea (metro L1) | 10,5 | 1,5 |
| Planificador «salir ahora» | 49 | 8,5 |
| App en segundo plano | 22,5 | **0** |

**Comprobación simultánea** (mismo momento, sábado 28-11-2026 de 20:20 a 20:34): la versión anterior (commit `dacd24c`) y la actual levantadas a la vez en local contra las fuentes reales y medidas en paralelo con el mismo script: antes 22,5 / 25,5 / 31,5 / 10,5 / 51,5 / 22,5 y después 4,5 / 4,5 / 7,5 / 1,5 / 8,5 / 0 peticiones por minuto (mismo orden de pantallas que la tabla). Coincide con la medida de producción.

**El lote** (9 estaciones de metro, desde casa con `curl`): sin caché 0,85–0,98 s en total (754–803 ms dentro del Worker, 9/9 correctas); con caché 0,08–0,09 s (0–13 ms en el Worker). Antes, los 9 paneles costaban 9 peticiones (1,4 s en paralelo, 6,2 s en serie).

**Cuánto uso cabe al día:** con una media de ~5,5 peticiones por minuto de uso activo (mezcla de mapa, paradas y planificador), las 100.000 peticiones dan para **~18.000 minutos de uso al día** (antes ~3.300 con ~30/min), es decir, unas 6.000 personas usándola 3 minutos. Si las otras apps de la cuenta gastan, por ejemplo, 20.000 al día, quedan ~14.500 minutos. 100 personas con la app abierta a la vez gastarían el día en unas 3 horas (antes, 35 minutos). Si se queda corto, **Workers Paid (5 $/mes)** quita el corte diario: lo decide y lo contrata Sergio (apuntarlo aquí si se hace).

## Tour de bienvenida

- La primera vez que alguien abre la pantalla de inicio sale un recorrido de 7 pasos sobre la propia interfaz (`src/views/Tour.tsx`): bienvenida, mapa y leyenda ● ◐ ○, buscador y paradas, planificador, casa/trabajo/favoritos, avisos, y sin conexión/instalar.
- «Siguiente», «Atrás» y «Saltar» (teclado: Esc salta, flechas avanzan). **Terminarlo o saltarlo cuentan igual**: se guarda en `localStorage` con la clave **`moute.tour.v1`** (`{"motivo":"terminado"|"saltado","t":…}`) y no vuelve a salir en ese dispositivo.
- Se puede repetir con «❓ Ver el tour» (pie de la pantalla de inicio y «Sobre Mou-te»). Si no hay almacenamiento local (modo privado estricto), no se ofrece solo, para no salir en cada visita.
- **Cambiar los pasos:** editar `PASOS` en `src/views/Tour.tsx` (título, texto y `objetivo`, un selector CSS del elemento a señalar; sin objetivo, la tarjeta sale centrada). Si se cambia mucho y se quiere que lo vuelva a ver todo el mundo, subir la clave a `moute.tour.v2` en `src/lib/tour.ts`.
- Lógica y tests: `src/lib/tour.ts`, `test/tour.test.ts`.

## Mantenimiento (automático)

- **Cada día a las 04:17 UTC** el Action:
  1. Descarga los GTFS.
  2. Pasa los tests.
  3. Si los datos han cambiado, compila y despliega con el secreto `CLOUDFLARE_API_TOKEN`.
- **Si una fuente no responde**, reutiliza la última copia buena, guardada en la caché del Action. Para las vías de OSM usa `tools/vias-fgv.json`.
- **Si un horario caduca en menos de 7 días** sin sustituto, el Action **abre un issue** «Horario a punto de caducar». GitHub te manda un correo. Lo cierra solo cuando llega el horario nuevo. Además, la app avisa en pantalla si un horario ya ha caducado.
- **A mano:** pestaña Actions → «Horarios y despliegue» → Run workflow (marca «forzar» para redesplegar aunque no haya cambios).

### Comandos locales

```bash
npm install
node tools/build-data.ts          # genera public/data (añade --offline para reutilizar ./cache)
npm run dev                       # http://localhost:5173
npm test                          # 66 tests
npm run typecheck
node tools/ruta.ts 39.4845,-0.36 39.4627,-0.3745 20261130 08:30   # probar una ruta en la terminal
node tools/verificar.ts           # los 10 trayectos de VERIFICACION.md
npm run auditar                   # revisa el recorrido de las 451 variantes de todas las líneas
MOUTE_API=http://localhost:5173 npm run auditar:vehiculos   # con datos en directo: que salga en el mapa cada vehículo que anuncian los paneles
npm run deploy                    # compila y despliega desde aquí (usa tu sesión de wrangler)
```

## Lo que debe revisar Sergio

1. **Probarla en el iPhone:**
   - Instalarla como app.
   - Dar permiso de ubicación.
   - Planificar algún trayecto real (casa → trabajo, por ejemplo).
   - Comprobar que «Cómo llegar» y «Salir desde aquí» en una parada hacen lo esperado.
2. **Fuentes no oficiales.** El tiempo real de las 3 operadoras y los avisos salen de las webs de cada una (ver DATOS.md), porque no hay datos abiertos. Funcionan, pero pueden cambiar sin aviso. Si un día dejan de responder, la app no se rompe: muestra el horario y lo indica.
3. **Limitaciones conocidas** (no se pueden arreglar sin datos que no existen):
   - **Posiciones de EMT:** solo hay GPS de las líneas que publica el Ayuntamiento (unas 15–20 a la vez), y no de todos sus buses. El resto se ven «estimados». Cada GPS se identifica con su viaje del horario (mismo sentido según su «trayecto», hasta 1,2 km), y los viajes sin GPS se pintan estimados: no falta ninguno ni sale repetido.
   - **Que no falte ningún vehículo:** en la ficha de una parada se pinta todo lo que anuncia su panel, aunque vaya muy tarde, aún no haya salido de la cabecera, el horario diga que ese día no circula (festivos) o vaya desviado por una parada que no es suya. En la vista general, como la app ya no depende del límite diario de Cloudflare (la sirve el servidor de casa), se ajusta toda la red: 697 paradas de control (3 por sentido de cada línea) consultadas por turnos de 50 cada 40 s, iguales para todos los usuarios para que el servidor las sirva de su caché (~1,6 consultas por segundo a las operadoras, en total, no por usuario); en unos 9 minutos se recorre la red y cada retraso vale 12 minutos. Comprobado el 2026-12-08 (festivo) con `auditar:vehiculos`: 1.114 paradas, 0 vehículos sin pintar de 1.876 anunciados, ni en la ficha de parada ni en la vista general.
   - **Metrovalencia** no publica la posición de los trenes: se estiman con el horario y se corrigen con el retraso de los paneles de llegada. En la vista general se consultan hasta 14 estaciones clave y en la ficha de una línea unas 5, todas en una sola petición por lote. Los trenes que no tienen ningún panel consultado por delante (por ejemplo, en el último tramo hacia la cabecera) se quedan con el horario.
   - **Avisos de MetroBus:** solo los publica Met Go. AVSA, Edetania, Fernanbus, Herca y Buñol no tienen avisos estructurados.
   - **Cortes de servicio:** se detectan leyendo el texto de los avisos. Si una operadora escribe un corte de forma rara, la opción saldrá como «afectada por incidencia», pero no se evitará el tramo.
   - **«No pasa»:** se deduce cuando el panel en directo anuncia un viaje programado más tarde y no el anterior. Es una deducción, no un dato oficial.
4. **Licencia de los datos:**
   - EMT es CC BY 4.0, ya citada en la app (pantalla «Sobre Mou-te»).
   - FGV y ATMV no traen licencia explícita en sus GTFS; se cita la fuente.
   - Si la app se va a difundir mucho, conviene escribir a FGV/ATMV para confirmar el uso.
5. **Token de Cloudflare:** el secreto `CLOUDFLARE_API_TOKEN` del repo es un token de cuenta (plantilla «Edit Cloudflare Workers», sin caducidad). Si se revoca, el Action fallará al desplegar y GitHub mandará un correo.

## Qué falta (siguientes pasos)

- Cercanías Renfe (tiene GTFS y GTFS-RT oficiales) y Valenbisi.
- Interfaz en valenciano y tema claro/oscuro elegible (ahora sigue al sistema).
- Modo «en ruta» con seguimiento paso a paso por GPS y avisos («bájate en la próxima»).
- Otras ciudades: añadir sus feeds a `tools/build-data.ts`.
