# Fuentes de datos de Mou-te

Comprobadas a mano el 2026-11-28. Hay tres clases de fuente:

- **Oficial abierta:** publicada como datos abiertos, con licencia.
- **No oficial:** es el endpoint público que usa la web o la app de la propia operadora. No está documentado y puede cambiar sin aviso. Siempre se consulta desde el Worker, con caché, y si falla la app cae al horario teórico.
- **No existe:** no hay fuente abierta. Se usa una alternativa marcada como tal (posición estimada, horario programado).

## Resumen

| Qué | EMT València | Metrovalencia (FGV, metro + tranvía) | MetroBus (ATMV, 5 operadores) |
|---|---|---|---|
| Horarios (GTFS) | **Oficial abierta**, CC BY 4.0 | **Oficial abierta** | **Oficial abierta** (gateway público de ATMV) |
| Llegadas en tiempo real | **No oficial** (SAE del visor EMT) | **No oficial** (web de Metrovalencia) | **No oficial** (API pública de la web de MetroBus) |
| Posición de vehículos | **Oficial abierta**, pero solo para las líneas que publican GPS (Ayuntamiento) | **No existe**: posición estimada | **No oficial**: GPS de cada bus dentro de las estimaciones por parada (no siempre viene) |
| Incidencias y avisos | **No oficial** (página «Estado del servicio») | **No oficial** (avisos de su web) | **No oficial** (página de avisos de Met Go; el resto de operadores no publica nada estructurado) |
| GTFS-Realtime | No existe | No existe | No existe (el gateway responde «Active feed publication gtfs-rt/… not found») |

## Horarios (GTFS estático)

### EMT València
- URL estable (CKAN): `https://opendata.vlci.valencia.es/api/3/action/package_show?id=google-transit-lines-stops-bus-schedules`. El recurso `google_transit` apunta al zip del día, por ejemplo `…/download/google_transit2026-11-26.zip`; el nombre cambia, así que siempre se resuelve vía CKAN.
- Licencia: CC BY 4.0 (Ajuntament de València / EMT).
- Contenido (2026-11-26): 50 líneas, 1.149 paradas, 25.436 viajes, 619.263 horas de paso, con trazados (shapes). Válido del 2026-11-09 al 2026-12-16 (`feed_info.txt`).
- Se renueva cada semana o cada pocas semanas. Cada versión cubre unas 4–5 semanas.

### Metrovalencia (FGV)
- URL: `https://www.metrovalencia.es/google_transit_feed/google_transit.zip` (el `http://` redirige con un 301).
- Licencia: datos públicos de FGV (Generalitat), reutilización según la Ley 37/2007 y las condiciones de su web. No viene una licencia explícita en el zip. Se cita la fuente.
- Contenido (2026-11-26): 228 «rutas» (cada variante origen-destino es una ruta: hay que agruparlas por `route_short_name` = línea 1…10), 144 estaciones, 15.125 viajes y 265.958 horas de paso. Calendario por `calendar_dates` hasta el 2027-06-27.
- Los colores de `routes.txt` no son coherentes (una misma línea tiene varios), así que usamos los oficiales de cada línea.

### MetroBus (ATMV)
- URL: `https://gateway.softoursistemas.com/auth/public/gtfs/atmv-publico/active`, pública y sin autenticación. Es la URL que la propia ATMV dio de alta en MobilityData (issue `MobilityData/mobility-database-catalogs#1826`, 2026-11-18).
- Licencia: datos de la ATMV (Generalitat Valenciana), sin licencia explícita en el zip. Se cita la fuente.
- Contenido (versión «Nov_Dic», generada por Optibus el 2026-11-25): 5 operadores (AVSA, Fernanbus, Autocares Buñol, Edetania Movilidad, Herca), 102 líneas, 1.144 paradas, 17.205 viajes y 422.113 horas de paso. Válido del 2026-10-28 al 2026-12-31.
- El GTFS interurbano de la Generalitat (`dadesobertes.gva.es`, dataset `tra-hyr-atmv-horaris-i-rutes`) **excluye** expresamente el área metropolitana de València, así que no sirve para MetroBus.

## Llegadas en tiempo real

### EMT: SAE del visor (no oficial)
- `GET https://geoportal.emtvalencia.es/EMT/mapfunctions/MapUtilsPetitions.php?sec=getSAE&parada={stop_id}&adaptados=false&idioma=es`
- Devuelve un XML con `<bus><linea/><destino/><minutos>2 min.|Próximo</minutos><error/></bus>`. Si no hay datos, `SIN ESTIMACIONES`.
- Otros proyectos avisan de que EMT lo ha restringido a su visor en algunos momentos. Si falla, se usa el horario teórico.
- **Descartado:** la API privada de la app de EMT (`servicios.emtvalencia.es`, cabecera X-WSSE). Para usarla habría que reutilizar credenciales de la app oficial, así que no se usa.

### Metrovalencia: web oficial (no oficial)
- `POST https://www.metrovalencia.es/wp-admin/admin-ajax.php` con `action=formularios_ajax` y `data=action=info-estacion&id={stop_id}&lang=es`.
- Devuelve un JSON `{html}`. En `.item--proximos` vienen la línea, el destino y la espera.
- Alternativa: `https://geoportal.valencia.es/geoportal-services/api/v1/salidas-metro.html?estacion={id}` (Ayuntamiento), en HTML con la hora de salida.

### MetroBus: API de la web Met Go (no oficial)
- `GET https://api.softoursistemas.com/metrobus/estimacion/ocupacion/{stop_code}`
- JSON por línea con `estimations[]`: `vehicleId`, `minutesToArrival`, `ocupacion` y, a veces, `almex.latitude/longitude` (posición del bus, sin hora de medición).

## Posición de vehículos

- **EMT:** `GET https://geoportal.valencia.es/server/rest/services/EMT/Seguimiento_EMT/MapServer/384/query?where=1=1&outFields=*&f=json&outSR=4326` (servicio «Seguimiento en tiempo real de los coches de la EMT» del Ayuntamiento). Devuelve `linea`, `trayecto` y `fecha` (hora de medición) para cada bus. Es abierto y en directo, pero solo salen las líneas que publican GPS: el sábado 2026-11-28 a las 15:27 había 58 buses de 16 líneas. Las demás líneas usan posición estimada.
- **Metrovalencia:** no hay ninguna fuente. Se usa una **posición estimada** a partir del horario, interpolando sobre el trazado.
- **MetroBus:** el campo `almex` de las estimaciones por parada. Si falta, posición estimada.

## Incidencias y avisos

- **EMT:** `https://www.emtvalencia.es/wp/estado-del-servicio/` (HTML). Cada aviso es un `<section class="estado-servicio">` con las líneas afectadas en `<img alt="Línea 07 - …">` y la fecha «Desde: dd/mm/aaaa». Pesa unos 2,8 MB, así que se cachea 10 minutos.
- **Metrovalencia:** `POST admin-ajax.php` con `data=action=alertas&lang=es`. HTML con `<li class="lista-avisos__item" data-categoria="incidencia|circulacion|servicio_especial|…">` y las líneas en `class="linea linea-N"`.
- **MetroBus:** `https://metgovalencia.com/avisos-de-lineas/` (WordPress, HTML). Solo cubre a Met Go; AVSA, Edetania, Fernanbus, Herca y Buñol no publican avisos estructurados.

## Otros datos usados

- **Mapa base:** OpenFreeMap (`https://tiles.openfreemap.org`), teselas vectoriales de OpenStreetMap, sin clave. © colaboradores de OpenStreetMap.
- **Buscador de lugares:** Photon (`https://photon.komoot.io/api`, datos OSM), con Nominatim (`https://nominatim.openstreetmap.org`) de respaldo. Pasa siempre por el Worker, con caché y un User-Agent genérico de la app.
- **Trazado a pie:** Valhalla público de FOSSGIS (`https://valhalla1.openstreetmap.de/route`), con línea recta de respaldo.

## Referencias
- Proyecto de terceros que documenta varios de estos endpoints: `maicol604/valencia-transport` (`docs/TRANSPORT-SERVICES.md`).
- Alta del feed de MetroBus en MobilityData: `MobilityData/mobility-database-catalogs#1826`.
