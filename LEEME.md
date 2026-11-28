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
| Ficha de línea: recorrido por sentido, horario completo de cualquier día y parada, vehículos en el mapa | Tocar una línea en una parada, o el buscador («19», «L3», «150») |
| Planificador: «Salir ahora», «Salir a las…» o «Llegar a las…»; origen y destino por dirección, sitio, coordenadas, punto del mapa, GPS, casa o trabajo | «¿A dónde vas?» |
| Avisos e incidencias de las 3 operadoras | Icono ⚠ de arriba a la derecha |
| Favoritos (paradas, líneas, lugares), casa y trabajo, recientes | Inicio, guardados solo en el dispositivo |
| Funciona sin conexión con el horario programado | Service worker (`public/sw.js`) |

Cómo se marca cada dato:
- **Verde latiendo:** en directo.
- **🕒:** programado (horario oficial).
- **Vehículos en el mapa:**
  - ● Relleno: posición real (GPS).
  - ◐ Semirrelleno: estimada y corregida con el retraso que anuncian los paneles de llegada en directo.
  - ○ Hueco: estimada solo con el horario.
- **⚠:** afectado por una incidencia.

## Cómo está hecho

```
tools/build-data.ts      Descarga los 3 GTFS → public/data/{network.json, tt.bin.gz, meta.json}
tools/vias-fgv.ts        Vías reales de Metrovalencia desde OpenStreetMap (el GTFS de FGV no trae trazados buenos)
shared/raptor.ts         Planificador RAPTOR con retrasos, cancelaciones, paradas cerradas, tramos cortados y líneas suspendidas
shared/planificador.ts   Puerta a puerta: paradas cercanas, varias opciones, «llegar a las…»
shared/tiempo-real.ts    Empareja llegadas en directo con el horario; convierte avisos en cortes
worker/index.ts          Worker (Hono): /api/llegadas, /api/vehiculos, /api/avisos, /api/buscar, /api/inverso, /api/pie
worker/rt/parsers.ts     Lectura de las respuestas de cada operadora
src/                     PWA (Preact + MapLibre + OpenFreeMap); el planificador corre en un Web Worker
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
npm test                          # 36 tests
npm run typecheck
node tools/ruta.ts 39.4845,-0.36 39.4627,-0.3745 20261130 08:30   # probar una ruta en la terminal
node tools/verificar.ts           # los 10 trayectos de VERIFICACION.md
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
   - **Posiciones de EMT:** solo hay GPS de las líneas que publica el Ayuntamiento (unas 15–20 a la vez). El resto se ven «estimadas».
   - **Metrovalencia** no publica la posición de los trenes: se estiman con el horario y se corrigen con el retraso de los paneles de llegada. En la vista general se consultan 9 estaciones clave; en la ficha de una línea, unas 5 de esa línea. Los trenes que no tienen ningún panel consultado por delante (por ejemplo, en el último tramo hacia la cabecera) se quedan con el horario.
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
