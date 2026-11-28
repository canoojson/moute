# Verificación de Mou-te

## 1. Tests automáticos

`npm test` (vitest): **36 tests, todos pasan** (2026-11-28).

| Archivo | Qué comprueba |
|---|---|
| `test/raptor.test.ts` (14) | Trayecto directo; transbordo respetando el tiempo mínimo de cambio; transbordo andando; día sin servicio; viajes de después de medianoche del día anterior; **retrasos en tiempo real**; **viajes cancelados**; **tramo cortado (parada cerrada)**; **tramo cortado entre dos paradas consecutivas**; **línea suspendida**; acceso y salida andando desde coordenadas; opción de ir andando |
| `test/gtfs.test.ts` (7) | Parser CSV (comillas, comas, BOM, CRLF, saltos de línea); horas de más de 24 h; **recorte real del GTFS de EMT (línea 4)** y del `agency.txt` de MetroBus; calendario con excepciones; bits de servicio; polilíneas |
| `test/parsers.test.ts` (10) | Analizadores con **respuestas reales guardadas**: SAE de EMT, vehículos del Ayuntamiento, estado del servicio de EMT, llegadas y avisos de Metrovalencia, estimaciones y avisos de MetroBus; gravedad de avisos |
| `test/tiempo-real.test.ts` (6) | Emparejar llegadas en directo con viajes (retrasos); detectar un viaje que no va a pasar y replanificar sin él; avisos → tramo cortado / línea suspendida / solo afectada |

El GitHub Action los ejecuta antes de cada despliegue: si falla un test, no se publica.

## 2. Diez trayectos reales frente a Google Maps

Sábado 2026-11-28, salida «ahora» (~16:07). Mou-te: `node tools/verificar.ts`. Google Maps: indicaciones en transporte público con las mismas coordenadas y a la misma hora (primera opción, la más rápida).

| # | Trayecto | Mou-te | Google Maps | Diferencia | Ruta de Mou-te |
|---|---|---|---|---|---|
| 1 | Benimaclet → Mercado de Ruzafa | 16:07–16:27 · **20 min** | 16:07–16:27 · 20 min | 0 % | Metro L3 Benimaclet → Xàtiva + 10 min a pie |
| 2 | Aeropuerto (estación) → Playa de la Malvarrosa | 16:13–17:02 · **49 min** | 16:14–17:11 · 57 min | −14 % ✱ | L5 → Alameda, EMT 32 desde Pont de l'Exposició |
| 3 | Paterna (centro) → Plaza del Ayuntamiento | 16:10–16:44 · **34 min** | 16:11–16:45 · 34 min | 0 % | L2 Paterna → Àngel Guimerà, L9 → Xàtiva |
| 4 | Torrent (centro) → UPV | 16:07–16:58 · **51 min** | 16:19–17:12 · 53 min | −4 % | L2 → Pl. Espanya, EMT 71 → Campus Tarongers |
| 5 | Estació del Nord → Ciudad de las Artes | 16:07–16:29 · **22 min** | 16:12–16:36 · 24 min | −8 % | EMT 8 → Porta de la Mar, EMT 25 → Ciutat de la Justícia |
| 6 | Burjassot (centro) → Hospital La Fe | 16:12–16:57 · **46 min** | 16:12–16:58 · 46 min | 0 % | L2 Cantereria → Àngel Guimerà, EMT 64 (misma ruta que Google) |
| 7 | Manises (centro) → Estadio de Mestalla | 16:10–16:43 · **33 min** | 16:09–16:45 · 36 min | −8 % | L5 Roses → Aragó |
| 8 | Mislata → El Cabanyal | 16:15–16:53 · **38 min** | 16:14–16:57 · 43 min | −12 % ✱ | L3 Mislata → Alameda, EMT 31 |
| 9 | Alboraia (centro) → Nuevo Centro | 16:10–16:39 · **29 min** | 16:10–16:40 · 30 min | −3 % | L9 → Àngel Guimerà, L2 → Túria |
| 10 | Quart de Poblet → Hospital Clínico | 16:13–16:35 · **22 min** | 16:11–16:35 · 24 min | −8 % | L3 Quart de Poblet → Facultats |

**Resultado:** en los 10 casos Mou-te llega a la misma hora que Google o antes. En duración, 8 de 10 quedan dentro del ±10 %.

✱ Los casos 2 y 8 se salen del ±10 % porque Mou-te encuentra una combinación mejor, no porque calcule mal:
- **Caso 2.** Google baja del metro en Amistat (16:42) y espera 14 min al 32 de las 16:56. Mou-te baja antes, en Alameda (16:38), y coge en la parada 1245 (Pont de l'Exposició) un 32 de las 16:41. Comprobado con el tiempo real de EMT a las 16:08: en esa parada el 32 hacia Passeig Marítim pasaba a los 6 y a los 16 min, es decir, cada ~10 min.
- **Caso 8.** Es el mismo transbordo (L3 → Alameda → parada 1245), con el EMT 31, que también pasa por esa parada (a los 11 y a los 27 min en la misma consulta). Llega 4 min antes que Google.

El caso 2 se hizo primero con el origen en la terminal (39.4893, −0.4737). Google situaba ese punto en zona de embarque, con 1 h 30 andando, así que se repitió con el origen en la estación Aeroport para comparar lo mismo.

Rendimiento: cada búsqueda completa (varias opciones) tarda entre 60 y 130 ms en un PC; en el móvil se ejecuta en un Web Worker, sin bloquear la pantalla.

## 3. Tiempo real en producción (moute.canoojson.dev)

Comprobado el 2026-11-28 a las 16:08, desde el Worker desplegado (IPs de Cloudflare):

| Fuente | Endpoint de Mou-te | Resultado |
|---|---|---|
| EMT llegadas (parada 7) | `/api/llegadas/emt/7` | 4 llegadas, sin error |
| Metrovalencia llegadas (Pl. Espanya, 24) | `/api/llegadas/fgv/24` | 8 llegadas, sin error |
| MetroBus llegadas (parada 487) | `/api/llegadas/mb/487` | 8 llegadas con posición GPS |
| EMT posiciones | `/api/vehiculos/emt` | 60 autobuses |
| Avisos (las 3 operadoras) | `/api/avisos` | 27 avisos, ninguna fuente con error |
| Buscador de lugares | `/api/buscar?q=Torres de Serranos` | encontrado |
| Trazado a pie | `/api/pie` | trazado por calles (Valhalla) |

En la ficha de la parada 7 de EMT, las llegadas en directo coinciden con las del SAE de EMT consultado directamente: es la misma fuente, con como mucho 20 s de caché.

## 4. Despliegue y actualización automática

- `npx wrangler deploy` → `moute.canoojson.dev` (dominio propio, sin workers.dev).
- GitHub Action «Horarios y despliegue», primera ejecución (push, run 46158054921): **success**. Descarga los 3 GTFS, genera los datos, pasa los tests y despliega.
- Se ejecuta cada día a las 04:17 UTC y redespliega **solo si cambia la versión de los datos**. La versión es un hash del contenido generado; con las mismas fuentes, sale idéntica.
