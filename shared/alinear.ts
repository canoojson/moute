// Encaje de las paradas de una variante sobre su trazado.
//
// Antes se proyectaba cada parada «en orden» sobre el punto más cercano a partir de la anterior. Eso falla
// cuando el trazado pasa dos veces cerca de una parada (lazos, ida y vuelta por la misma calle, líneas
// circulares que empiezan y acaban en el mismo punto): la parada se enganchaba a la pasada equivocada, las
// siguientes ya no cabían y la línea se dibujaba con rectas entre paradas.
//
// Ahora se buscan, para cada parada, todos los puntos del trazado donde podría estar (mínimos locales de la
// distancia) y se elige la combinación en orden que menos se aleja de las paradas, penalizando un poco el
// recorrido de más (para no saltar a una pasada posterior si la primera también sirve).

type LL = [number, number]; // [lat, lon]

export interface Encaje { pos: number; punto: LL; d: number }

const M_POR_GRADO = 111320;
/**
 * Penalización por cada metro de rodeo entre dos paradas seguidas: lo que el trazado recorre de más frente a
 * lo esperable (1,5 veces la recta, o lo que da tiempo a recorrer según el horario a 10 m/s). Así no se salta
 * a una pasada posterior si la primera también sirve, pero sí se respetan los lazos reales (vueltas a la
 * manzana en las cabeceras), que el horario delata con más minutos entre paradas.
 */
const PENALIZA_RODEO = 0.02;
const MAX_CANDIDATOS = 12;
const VEL_HORARIO = 10; // m/s
/** Metros que una parada puede quedar por detrás de la anterior sobre el trazado sin penalización extra. */
const MAX_RETROCESO = 300;

function distanciasAcumuladas(p: LL[]): number[] {
  const acum = [0];
  for (let i = 1; i < p.length; i++) {
    const kx = Math.cos((p[i][0] * Math.PI) / 180);
    acum.push(acum[i - 1] + Math.hypot((p[i][1] - p[i - 1][1]) * kx, p[i][0] - p[i - 1][0]) * M_POR_GRADO);
  }
  return acum;
}

/** Punto más cercano de cada segmento a (lat, lon), quedándose con los mínimos locales a menos de `maxM`. */
function candidatos(p: LL[], acum: number[], lat: number, lon: number, maxM: number) {
  const kx = Math.cos((lat * Math.PI) / 180);
  const porSeg: { pos: number; punto: LL; d: number; m: number }[] = [];
  for (let i = 0; i < p.length - 1; i++) {
    const ax = p[i][1] * kx, ay = p[i][0], bx = p[i + 1][1] * kx, by = p[i + 1][0];
    const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
    const t = l2 > 0 ? Math.max(0, Math.min(1, ((lon * kx - ax) * dx + (lat - ay) * dy) / l2)) : 0;
    const x = ax + t * dx, y = ay + t * dy;
    porSeg.push({ pos: i + t, punto: [y, x / kx], d: Math.hypot(lon * kx - x, lat - y) * M_POR_GRADO, m: acum[i] + t * (acum[i + 1] - acum[i]) });
  }
  const out = porSeg.filter((c, i) => c.d <= maxM
    && (i === 0 || c.d <= porSeg[i - 1].d)
    && (i === porSeg.length - 1 || c.d < porSeg[i + 1].d || (c.d === porSeg[i + 1].d && i === porSeg.length - 2)));
  // Los extremos del trazado siempre cuentan si están cerca (líneas circulares: el inicio y el final coinciden).
  for (const i of [0, porSeg.length - 1]) if (porSeg[i] && porSeg[i].d <= maxM && !out.includes(porSeg[i])) out.push(porSeg[i]);
  return out.sort((a, b) => a.d - b.d).slice(0, MAX_CANDIDATOS).sort((a, b) => a.pos - b.pos);
}

/**
 * Posición de cada parada sobre el trazado, en orden (posiciones no decrecientes).
 * `segundos[k]`, si se da, es el tiempo programado de la parada k-1 a la k.
 * Devuelve null si alguna parada queda a más de `maxM` metros del trazado.
 */
export function alinearParadas(p: LL[], paradas: { lat: number; lon: number }[], maxM = 400, segundos?: ArrayLike<number>): Encaje[] | null {
  if (p.length < 2 || !paradas.length) return null;
  const acum = distanciasAcumuladas(p);
  const cands = paradas.map((s) => candidatos(p, acum, s.lat, s.lon, maxM));
  if (cands.some((c) => !c.length)) return null;
  // Programación dinámica: coste[k][j] = mejor coste encajando las paradas 0..k con la k en su candidato j.
  const recta = (a: { lat: number; lon: number }, b: { lat: number; lon: number }) =>
    Math.hypot((b.lon - a.lon) * Math.cos((a.lat * Math.PI) / 180), b.lat - a.lat) * M_POR_GRADO;
  // La primera parada, cuanto antes mejor (líneas circulares: al principio del trazado, no al final).
  const coste: number[][] = [cands[0].map((c) => c.d + 0.01 * c.m)];
  const previo: number[][] = [cands[0].map(() => -1)];
  for (let k = 1; k < cands.length; k++) {
    const ck: number[] = [], pk: number[] = [];
    const libre = Math.max(1.5 * recta(paradas[k - 1], paradas[k]) + 100, VEL_HORARIO * (segundos?.[k] ?? 0));
    for (const c of cands[k]) {
      let mejor = Infinity, arg = -1;
      cands[k - 1].forEach((a, j) => {
        let v: number;
        if (a.pos > c.pos + 1e-9) {
          // Parada un poco «antes» que la anterior en el trazado (orden del GTFS y trazado no casan del todo):
          // se admite si es poco y se dibuja en el sitio de la anterior, pagando lo que retrocede.
          // Si retrocede mucho, se tolera solo como último recurso (antes que dibujar la línea en rectas).
          const atras = a.m - c.m;
          v = coste[k - 1][j] + atras + (atras > MAX_RETROCESO ? 1000 : 0);
        } else v = coste[k - 1][j] + PENALIZA_RODEO * Math.max(0, c.m - a.m - libre);
        if (v < mejor) { mejor = v; arg = j; }
      });
      ck.push(mejor + c.d); pk.push(arg);
    }
    coste.push(ck); previo.push(pk);
  }
  // Y la última, cuanto más cerca del final del trazado mejor (los trazados acaban en la cabecera).
  const total = acum[acum.length - 1];
  const ult = coste[coste.length - 1].map((v, j) => v + PENALIZA_RODEO * (total - cands[cands.length - 1][j].m));
  let j = ult.indexOf(Math.min(...ult));
  if (!isFinite(ult[j])) return null;
  const out: Encaje[] = [];
  for (let k = cands.length - 1; k >= 0; k--) {
    const c = cands[k][j];
    out.push({ pos: c.pos, punto: c.punto, d: c.d });
    j = previo[k][j];
  }
  out.reverse();
  // Posiciones no decrecientes: la parada que retrocede se queda donde la anterior.
  for (let k = 1; k < out.length; k++) if (out[k].pos < out[k - 1].pos) out[k] = { ...out[k - 1], d: out[k].d };
  return out;
}
