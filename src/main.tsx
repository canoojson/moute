import { render } from 'preact';
import { App } from './App';
import './estilos.css';
import { bloquearZoomPagina } from './lib/sin-zoom';

bloquearZoomPagina();

render(<App />, document.getElementById('app')!);

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  addEventListener('load', () => { navigator.serviceWorker.register('/sw.js').catch(() => {}); });
}
