// Elegir dónde está «casa» o «trabajo»: un solo campo (dirección, mi ubicación o un punto del mapa).
// Se guarda solo en este dispositivo y se vuelve al inicio.
import { useSignal } from '@preact/signals';
import { useEffect } from 'preact/hooks';
import { almacen, borrarLugar, guardarLugar } from '../lib/almacen';
import { nombreDeLugar } from '../lib/api';
import { ir, volver } from '../lib/ruta';
import { hoja, mapa } from '../App';
import { CampoLugar, type Sitio } from './Planificador';

const TEXTOS = {
  casa: { ico: '🏠', titulo: 'Tu casa', pregunta: '¿Dónde está tu casa?' },
  trabajo: { ico: '💼', titulo: 'Tu trabajo', pregunta: '¿Dónde trabajas?' },
} as const;

export function ElegirSitio({ etiqueta }: { etiqueta: 'casa' | 'trabajo' }) {
  const t = TEXTOS[etiqueta];
  const actual = almacen.value.lugares.find((l) => l.etiqueta === etiqueta);
  const eligiendo = useSignal(false);
  const guardando = useSignal(false);

  async function elegir(s: Sitio | null) {
    if (!s) return;
    guardando.value = true;
    let nombre = s.nombre;
    // «Mi ubicación» o un punto del mapa: mejor guardar la dirección que unas coordenadas.
    if (s.gps || /^-?\d+\.\d+, -?\d+\.\d+$/.test(nombre)) {
      try { const r = await nombreDeLugar(s.lat, s.lon); nombre = r.direccion ?? r.nombre ?? (s.gps ? t.titulo : nombre); } catch { if (s.gps) nombre = t.titulo; }
    }
    guardarLugar({ nombre, lat: s.lat, lon: s.lon, etiqueta });
    guardando.value = false;
    ir('', true);
  }

  // Elegir un punto tocando el mapa.
  useEffect(() => {
    const m = mapa.value;
    if (!m) return;
    if (!eligiendo.value) { m.alElegirPunto(null); return; }
    hoja.value = 0;
    m.alElegirPunto((lat, lon) => {
      m.alElegirPunto(null);
      eligiendo.value = false;
      hoja.value = 1;
      elegir({ lat, lon, nombre: `${lat.toFixed(5)}, ${lon.toFixed(5)}` });
    });
    return () => m.alElegirPunto(null);
  }, [eligiendo.value, mapa.value]);

  return (
    <div class="ficha elegir-sitio">
      <div class="ficha-cab">
        <button class="volver" onClick={volver} aria-label="Volver">‹</button>
        <h2 class="crece">{t.ico} {t.titulo}</h2>
      </div>
      <p class="nota">{t.pregunta} Escribe la dirección, usa tu ubicación o tócala en el mapa. Se guarda solo en este dispositivo.</p>
      <div class="campos">
        <div class="campos-col">
          <CampoLugar etiqueta={t.titulo} punto="d" valor={null} cambiar={elegir} elegirMapa={() => { eligiendo.value = true; }} autofoco
            placeholder="Dirección, sitio o coordenadas" />
        </div>
      </div>
      {eligiendo.value && <p class="nota eligiendo">Toca el mapa donde está {etiqueta === 'casa' ? 'tu casa' : 'tu trabajo'}. <button class="enlace" onClick={() => { eligiendo.value = false; hoja.value = 1; }}>Cancelar</button></p>}
      {guardando.value && <p class="cargando"><span class="spinner" /> Guardando…</p>}
      {actual && (
        <div class="sitio-actual">
          <p>Ahora: <strong>{actual.nombre}</strong></p>
          <button class="boton secundario" onClick={() => { borrarLugar(actual); ir('', true); }}>Quitar {etiqueta === 'casa' ? 'casa' : 'trabajo'}</button>
        </div>
      )}
    </div>
  );
}
