# PROGRESO de la meta de promoción

Especificación completa: `promo/META.md` (solo local, no está en git). Contexto: `CONTEXTO.md`.

## Reanudación programada
- Tarea de Claude Code `dbfda5f0`: todos los días a las 19:45 (el programador la desplaza; la primera fue el 28-11 a las 20:15). Solo existe mientras siga abierta la sesión de Claude Code; caduca a los 30 días.
- Si no salta: abrir Claude Code en ~/ClaudeProjects/moute y escribir «continúa».

## Estado
- [x] 1. Planificador «salir ahora» (código y tests) — falta comprobarlo en producción tras el despliegue
- [ ] 2. Capacidad (lote de llegadas, pausa en segundo plano, mediciones en LEEME.md)
- [ ] 3. Tour de bienvenida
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

## Siguiente paso exacto
Esperar al despliegue del Action y comprobar en producción
`https://moute.canoojson.dev/#/ir?o=39.5152027,-0.4224448&on=Parc%20Cientific&d=39.5070679,-0.4173688&dn=Campus`
(script de prueba en el scratchpad: repro.mjs con puppeteer-core de airpods-video). Después, fase 2.
