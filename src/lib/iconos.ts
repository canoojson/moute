// Iconos del mapa dibujados en un canvas bajo demanda (MapLibre los pide con «styleimagemissing»).
//
// Vehículos: una píldora con el pictograma (autobús, tranvía o metro) y el número de línea.
//   - r (real, GPS): rellena del color de la línea, borde blanco.            ●
//   - a (ajustada con los paneles): pictograma relleno, número en hueco.     ◐
//   - e (solo horario): en hueco, con borde y dibujo del color de la línea.  ○
// Paradas: un poste de parada (cuadrado con autobús) o una estación (círculo con tranvía o metro).
//
// Ids: «v:<tipo>:<estado>:<color>:<colorTexto>:<texto>» y «p:<tipo>:<color>».

export type TipoVehiculo = 'bus' | 'tram' | 'metro';
const ESCALA = 2; // píxeles del canvas por píxel CSS (pixelRatio de la imagen)

/** Pictograma en una cuadrícula de 24×24 con el origen en (x, y) y el lado `lado` (px CSS). */
function pictograma(c: CanvasRenderingContext2D, tipo: TipoVehiculo, x: number, y: number, lado: number, cuerpo: string, hueco: string) {
  c.save();
  c.translate(x, y);
  c.scale(lado / 24, lado / 24);
  const rr = (x0: number, y0: number, w: number, h: number, r: number, color: string) => { c.fillStyle = color; c.beginPath(); c.roundRect(x0, y0, w, h, r); c.fill(); };
  const punto = (cx: number, cy: number, r: number, color: string) => { c.fillStyle = color; c.beginPath(); c.arc(cx, cy, r, 0, Math.PI * 2); c.fill(); };
  c.lineCap = 'round';
  if (tipo === 'bus') {
    // Autobús de frente: carrocería cuadrada, rótulo, parabrisas grande, faros, retrovisores y ruedas.
    rr(4.5, 2, 15, 18, 3, cuerpo);
    rr(7, 3.6, 10, 1.6, 0.8, hueco);              // rótulo de destino
    rr(6.3, 6.4, 11.4, 6.8, 1.2, hueco);          // parabrisas
    punto(8.3, 16.4, 1.3, hueco); punto(15.7, 16.4, 1.3, hueco); // faros
    rr(2.4, 6.4, 1.6, 3.6, 0.8, cuerpo); rr(20, 6.4, 1.6, 3.6, 0.8, cuerpo); // retrovisores
    rr(6, 19.5, 3.4, 3, 1, cuerpo); rr(14.6, 19.5, 3.4, 3, 1, cuerpo);     // ruedas
  } else if (tipo === 'tram') {
    // Tranvía: pantógrafo arriba, cabina redondeada y raíl debajo.
    c.strokeStyle = cuerpo; c.lineWidth = 1.6;
    c.beginPath(); c.moveTo(8, 1.2); c.lineTo(16, 1.2); c.moveTo(12, 1.2); c.lineTo(10, 4.2); c.stroke();
    rr(5.5, 4, 13, 15.5, 4.5, cuerpo);
    rr(7.6, 6.8, 8.8, 6, 1.5, hueco);
    punto(9.2, 16.2, 1.2, hueco); punto(14.8, 16.2, 1.2, hueco);
    c.lineWidth = 1.8;
    c.beginPath(); c.moveTo(8.5, 19.5); c.lineTo(6.5, 22.5); c.moveTo(15.5, 19.5); c.lineTo(17.5, 22.5); c.moveTo(4.5, 22.5); c.lineTo(19.5, 22.5); c.stroke();
  } else {
    // Metro: tren de frente con dos ventanas, faros y las patas hacia los raíles.
    rr(4.5, 2, 15, 17, 5, cuerpo);
    rr(6.8, 5.2, 4.4, 5.8, 1.2, hueco); rr(12.8, 5.2, 4.4, 5.8, 1.2, hueco);
    punto(8.3, 15, 1.3, hueco); punto(15.7, 15, 1.3, hueco);
    c.strokeStyle = cuerpo; c.lineWidth = 2;
    c.beginPath(); c.moveTo(8, 19); c.lineTo(5.5, 22.8); c.moveTo(16, 19); c.lineTo(18.5, 22.8); c.stroke();
  }
  c.restore();
}

function lienzo(ancho: number, alto: number) {
  const cv = document.createElement('canvas');
  cv.width = Math.ceil(ancho * ESCALA); cv.height = Math.ceil(alto * ESCALA);
  const c = cv.getContext('2d')!;
  c.scale(ESCALA, ESCALA);
  return { cv, c };
}
const datosImagen = (cv: HTMLCanvasElement) => cv.getContext('2d')!.getImageData(0, 0, cv.width, cv.height);

const FUENTE = '700 12px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';

function vehiculo(tipo: TipoVehiculo, estado: string, color: string, colorTexto: string, texto: string, fondo: string) {
  const ALTO = 24, PICTO = 17, MARGEN = 3; // CSS px; MARGEN deja sitio a la sombra
  const medida = document.createElement('canvas').getContext('2d')!;
  medida.font = FUENTE;
  const anchoTexto = Math.ceil(medida.measureText(texto).width);
  const izq = ALTO; // zona del pictograma (cuadrada)
  const ancho = izq + anchoTexto + 8;
  const { cv, c } = lienzo(ancho + MARGEN * 2, ALTO + MARGEN * 2);
  c.translate(MARGEN, MARGEN);
  const forma = () => { c.beginPath(); c.roundRect(1, 1, ancho - 2, ALTO - 2, 7); };
  // Sombra suave para que se vea sobre cualquier fondo.
  c.save(); c.shadowColor = 'rgba(0,0,0,0.35)'; c.shadowBlur = 3; c.shadowOffsetY = 1;
  c.fillStyle = estado === 'r' ? color : fondo; forma(); c.fill(); c.restore();
  if (estado === 'a') { c.save(); forma(); c.clip(); c.fillStyle = color; c.fillRect(0, 0, izq, ALTO); c.restore(); }
  c.lineWidth = 2; c.strokeStyle = estado === 'r' ? '#ffffff' : color; forma(); c.stroke();
  const tintaPicto = estado === 'e' ? color : colorTexto;
  pictograma(c, tipo, (izq - PICTO) / 2 + 0.5, (ALTO - PICTO) / 2, PICTO, tintaPicto, estado === 'e' ? fondo : color);
  c.font = FUENTE; c.textBaseline = 'middle'; c.textAlign = 'left';
  c.fillStyle = estado === 'r' ? colorTexto : color;
  c.fillText(texto, izq - 1, ALTO / 2 + 0.5);
  return datosImagen(cv);
}

function parada(tipo: string, color: string, fondo: string) {
  const LADO = 22, MARGEN = 2;
  const { cv, c } = lienzo(LADO + MARGEN * 2, LADO + MARGEN * 2);
  c.translate(MARGEN, MARGEN);
  c.save(); c.shadowColor = 'rgba(0,0,0,0.3)'; c.shadowBlur = 2.5; c.shadowOffsetY = 1;
  c.fillStyle = fondo; c.beginPath();
  if (tipo === 'bus') c.roundRect(1.5, 1.5, LADO - 3, LADO - 3, 5); else c.arc(LADO / 2, LADO / 2, LADO / 2 - 1.5, 0, Math.PI * 2);
  c.fill(); c.restore();
  c.lineWidth = 2.5; c.strokeStyle = color; c.stroke();
  const picto = tipo === 'bus' ? 14 : 13;
  pictograma(c, tipo as TipoVehiculo, (LADO - picto) / 2, (LADO - picto) / 2, picto, color, fondo);
  return datosImagen(cv);
}

/** Dibuja el icono pedido por su id, o null si el id no es de esta app. */
export function dibujarIcono(id: string, fondo: string): { img: ImageData; pixelRatio: number } | null {
  const partes = id.split(':');
  if (partes[0] === 'v' && partes.length >= 6) {
    const [, tipo, estado, color, colorTexto, ...texto] = partes;
    return { img: vehiculo(tipo as TipoVehiculo, estado, color, colorTexto, texto.join(':'), fondo), pixelRatio: ESCALA };
  }
  if (partes[0] === 'p' && partes.length === 3) return { img: parada(partes[1], partes[2], fondo), pixelRatio: ESCALA };
  return null;
}
