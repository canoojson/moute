// Guion de las escenas grabadas de la app real (ver scripts/capturar-app.mjs).
// Tiempos en segundos de vídeo. `velocidad` > 1 acelera la escena (se indica en pantalla al montar).
// Solo sitios públicos: nada de la ubicación ni de la casa de nadie.

export const MOVIL = { width: 390, height: 844 };

/** Escribe un texto letra a letra a partir de t0. */
const teclear = (t0, en, texto, porSeg = 9) =>
  [...texto].map((_, i) => ({ t: t0 + i / porSeg, en, escribir: texto.slice(0, i + 1) }));

// Hoja inferior recogida (más mapa): el asa pasa de media → completa → recogida.
const recogerHoja = async (p) => { for (let i = 0; i < 2; i++) { await p.click('.asa'); await new Promise((r) => setTimeout(r, 400)); } };

// Favoritos de ejemplo (paradas públicas del centro), para que la pantalla de inicio no salga vacía.
const ALMACEN = {
  paradas: ['fgv:71', 'emt:2219'], lineas: ['fgv:5'], lugares: [], recientes: [],
  filtros: { emt: true, fgv: true, mb: true },
};

const MERCAT = 'o=39.4734917,-0.3789053&on=Mercat%20Central';

export const ESCENAS = [
  {
    // El mapa general con metros, tranvías y buses moviéndose (acelerado ×4 para que se note).
    id: 'mapa', hash: '#/', esperar: '.inicio', almacen: ALMACEN, antes: recogerHoja, calentar: 6,
    dur: 14, velocidad: 4,
    acciones: [
      ...Array.from({ length: 10 }, (_, i) => ({ t: 1 + i * 0.12, rueda: { x: 200, y: 330, dy: -60 } })),
    ],
  },
  {
    // Ficha de una estación de metro con las llegadas en directo.
    id: 'parada', hash: '#/parada/fgv:71', esperar: '.ficha', almacen: ALMACEN, calentar: 5, dur: 11,
    acciones: [{ t: 6, desplazar: { sel: '.panel-contenido', dy: 260 } }],
  },
  {
    // Avisos e incidencias de los tres operadores.
    id: 'avisos', hash: '#/avisos', esperar: '.aviso', almacen: ALMACEN, calentar: 3, dur: 9,
    antes: async (p) => { await p.click('.asa'); },
    acciones: [{ t: 2.5, desplazar: { sel: '.panel-contenido', dy: 320 } }, { t: 6, desplazar: { sel: '.panel-contenido', dy: 320 } }],
  },
  {
    // Planificador puerta a puerta: del Mercat Central a un restaurante de la playa.
    id: 'planificador', hash: `#/ir?${MERCAT}`, esperar: '.planificador', almacen: ALMACEN, calentar: 2, dur: 24,
    acciones: [
      { t: 0.6, tocar: '.campo input[aria-label="Hasta"]' },
      ...teclear(1.0, '.campo input[aria-label="Hasta"]', 'La Pepica'),
      { t: 3.6, tocar: '.sugerencias li', texto: 'La Pepica' },
      { t: 10.5, tocar: '.opciones > *' },
      { t: 16, desplazar: { sel: '.panel-contenido', dy: 300 } },
    ],
  },
  {
    // Una línea de metro con sus trenes en el mapa (◐ ajustados con los paneles).
    id: 'metro', hash: '#/linea/fgv:5', esperar: '.ficha', almacen: ALMACEN, calentar: 6, dur: 12, velocidad: 4,
  },
  {
    // Sin conexión: horarios y rutas siguen funcionando con los datos guardados en el móvil.
    id: 'sinconexion', hash: `#/ir?${MERCAT}&d=39.4557563,-0.352552&dn=Ciutat%20de%20les%20Arts%20i%20les%20Ci%C3%A8ncies`,
    esperar: '.planificador', almacen: ALMACEN, calentar: 3, sinConexion: true, dur: 10,
    acciones: [{ t: 1, tocar: '.seg button', texto: 'Salir a las' }, { t: 5.5, tocar: '.opciones > *' }],
  },
  {
    // El tour de bienvenida de la primera visita.
    id: 'tour', hash: '#/', esperar: '.tour-tarjeta', tour: true, calentar: 2, dur: 14,
    acciones: [2.5, 4.5, 6.5, 8.5, 10.5, 12.5].map((t) => ({ t, tocar: '.tour-botones .boton:last-child' })),
  },
];
