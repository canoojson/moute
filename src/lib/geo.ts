// Posición del usuario (solo si la pide; nunca sale del dispositivo salvo para calcular rutas en el propio móvil).
import { signal } from '@preact/signals';

export const posicion = signal<{ lat: number; lon: number; precision: number } | null>(null);
export const estadoGps = signal<'nada' | 'buscando' | 'ok' | 'denegado' | 'error'>('nada');
let vigilando = false;

export function pedirPosicion(): Promise<{ lat: number; lon: number } | null> {
  return new Promise((res) => {
    if (!('geolocation' in navigator)) { estadoGps.value = 'error'; return res(null); }
    estadoGps.value = posicion.value ? 'ok' : 'buscando';
    navigator.geolocation.getCurrentPosition(
      (p) => {
        posicion.value = { lat: p.coords.latitude, lon: p.coords.longitude, precision: p.coords.accuracy };
        estadoGps.value = 'ok';
        vigilar();
        res(posicion.value);
      },
      (e) => { estadoGps.value = e.code === 1 ? 'denegado' : 'error'; res(posicion.value); },
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 30000 },
    );
  });
}

function vigilar() {
  if (vigilando) return;
  vigilando = true;
  navigator.geolocation.watchPosition(
    (p) => { posicion.value = { lat: p.coords.latitude, lon: p.coords.longitude, precision: p.coords.accuracy }; estadoGps.value = 'ok'; },
    () => {},
    { enableHighAccuracy: true, maximumAge: 10000 },
  );
}
