/* Registro del service worker y detección de versiones nuevas.
 *
 * - La app se carga siempre "primero de la red" (ver sw.js), así que al abrirla
 *   ya llega la última versión publicada.
 * - Si la app se queda abierta en segundo plano (habitual en el móvil), al volver
 *   a ella se comprueba si hay una publicación nueva; si la hay, se recarga sola.
 *   Las notas se guardan en cuanto se escriben, así que no se pierde nada.
 */
(function () {
  'use strict';
  const BUILD = self.APP_BUILD;
  const DEV = !BUILD || BUILD === '__BUILD__'; // en local no hay marca de publicación
  const FLAG = 'carnet-de-notes:actualizado';

  // Aviso tras una recarga por actualización
  try {
    const v = sessionStorage.getItem(FLAG);
    if (v) {
      sessionStorage.removeItem(FLAG);
      window.addEventListener('load', () => {
        const t = document.getElementById('toast');
        if (!t) return;
        t.textContent = 'App actualizada a la versión ' + v;
        t.hidden = false;
        setTimeout(() => (t.hidden = true), 3500);
      });
    }
  } catch (e) { /* sin sessionStorage */ }

  if (!('serviceWorker' in navigator) || location.protocol === 'file:') return;

  let reg = null;
  window.addEventListener('load', () => {
    // updateViaCache 'none': el navegador no usa su caché HTTP para sw.js ni para lo que importa
    navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' })
      .then((r) => { reg = r; })
      .catch((e) => console.warn('Service worker no registrado:', e));
  });

  // ¿Hay una publicación más nueva que la que está cargada?
  async function comprobar() {
    if (DEV || !navigator.onLine) return;
    try {
      const res = await fetch('js/version.js?t=' + Date.now(), { cache: 'no-store' });
      if (!res.ok) return;
      const txt = await res.text();
      const m = /APP_BUILD\s*=\s*'([^']+)'/.exec(txt);
      const v = /APP_VERSION\s*=\s*'([^']+)'/.exec(txt);
      if (!m || m[1] === BUILD || m[1] === '__BUILD__') return;
      // No recargar si se está escribiendo algo en este momento
      const a = document.activeElement;
      if (a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) && document.visibilityState === 'visible' && document.hasFocus()) return;
      if (reg) await reg.update().catch(() => {});
      try { sessionStorage.setItem(FLAG, (v ? v[1] : '') + ' (' + m[1] + ')'); } catch (e) { /* nada */ }
      location.reload();
    } catch (e) { /* sin conexión: se seguirá usando la copia guardada */ }
  }

  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') comprobar(); });
  window.addEventListener('online', comprobar);
  setInterval(() => { if (document.visibilityState === 'visible') comprobar(); }, 30 * 60 * 1000);
})();
