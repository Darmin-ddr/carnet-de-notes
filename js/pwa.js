/* Registro del service worker. Se actualiza solo: como la app se carga siempre
 * "primero de la red", no hace falta avisar ni recargar. */
(function () {
  'use strict';
  if (!('serviceWorker' in navigator) || location.protocol === 'file:') return;
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('sw.js').then((reg) => {
      const check = () => reg.update().catch(() => {});
      document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') check(); });
    }).catch((e) => console.warn('Service worker no registrado:', e));
  });
})();
