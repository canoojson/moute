import { OPERADORES } from '../../shared/datos.ts';
import { datos, estadoFeeds } from '../lib/datos';
import { ir, volver } from '../lib/ruta';
import { abrirTour } from '../lib/tour';

const f = (s: string) => `${s.slice(6)}/${s.slice(4, 6)}/${s.slice(0, 4)}`;

export function Info() {
  const d = datos.value!;
  return (
    <div class="ficha info">
      <div class="ficha-cab"><button class="volver" onClick={volver} aria-label="Volver">‹</button><h2 class="crece">Sobre Mou-te</h2></div>
      <p>Mou-te reúne en una sola app los horarios y el tiempo real de <strong>EMT València</strong>, <strong>Metrovalencia</strong> (metro y tranvía) y <strong>MetroBus</strong>, y te dice cómo llegar en transporte público a cualquier sitio: una dirección, un local o unas coordenadas.</p>
      <h3>Horarios en uso</h3>
      <ul class="lista-info">
        {estadoFeeds(d).map((x) => (
          <li><strong>{OPERADORES[x.op].nombre}</strong>: válido del {f(x.start)} al {f(x.end)}{x.caducado ? ' — ⚠ caducado' : x.diasRestantes < 7 ? ` — caduca en ${x.diasRestantes} días` : ''}<br /><small>{x.fuente}</small></li>
        ))}
      </ul>
      <p><small>Versión de datos {d.red.version} · generada el {new Date(d.red.generado).toLocaleString('es-ES')}. Se comprueba cada día si hay horarios nuevos.</small></p>
      <h3>Tiempo real</h3>
      <ul class="lista-info">
        <li><strong>EMT</strong>: llegadas del sistema SAE de su visor web; posición de los autobuses del servicio de seguimiento del Ayuntamiento (solo las líneas que publican GPS).</li>
        <li><strong>Metrovalencia</strong>: próximas llegadas de su web. No hay posiciones públicas de los trenes: se <em>estiman</em> con el horario y se corrigen con el retraso que anuncian los paneles de las estaciones.</li>
        <li><strong>MetroBus</strong>: estimaciones de llegada y posición de los autobuses de la web Met Go, cuando las publica.</li>
        <li>Estas fuentes no son datos abiertos oficiales: si fallan, la app usa el horario programado y lo indica.</li>
      </ul>
      <p>Iconos: <span class="directo"><i /></span> en directo · 🕒 programado · ⚠ afectado por incidencia.</p>
      <p>Vehículos en el mapa: cada uno lleva su icono (autobús, tranvía o metro) y su línea. Relleno: posición real (GPS) · medio relleno: estimada y ajustada con el retraso de los paneles en directo · hueco: estimada solo con el horario.</p>
      <p><button class="boton secundario" onClick={() => { ir(''); setTimeout(abrirTour, 300); }}>❓ Ver el tour</button></p>
      <h3>Privacidad</h3>
      <p>No hay cuentas ni registro. Tus favoritos, lugares guardados y recientes se quedan en este dispositivo. Tu ubicación solo se usa en tu móvil para calcular rutas; las búsquedas de direcciones pasan por nuestro servidor (sin guardar quién las hace) hacia OpenStreetMap.</p>
      <h3>Créditos</h3>
      <p><small>Mapa © colaboradores de OpenStreetMap, teselas de OpenFreeMap. Búsqueda de lugares: Photon (Komoot) y Nominatim. Trazados a pie: Valhalla (FOSSGIS). Horarios: EMT València / Ajuntament de València (CC BY 4.0), FGV y ATMV (Generalitat Valenciana).</small></p>
    </div>
  );
}
