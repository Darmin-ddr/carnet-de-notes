/* Registro del service worker y aviso de actualización. */
(function () {
  'use strict';
  const banner = document.getElementById('update-banner');
  const btn = document.getElementById('update-btn');
  if (!('serviceWorker' in navigator) || location.protocol === 'file:') return;

  let refreshing = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (refreshing) return;
    refreshing = true;
    location.reload();
  });

  function showUpdate(worker) {
    banner.hidden = false;
    btn.onclick = () => { btn.disabled = true; worker.postMessage('SKIP_WAITING'); };
  }

  navigator.serviceWorker.register('sw.js').then((reg) => {
    if (reg.waiting && navigator.serviceWorker.controller) showUpdate(reg.waiting);
    reg.addEventListener('updatefound', () => {
      const w = reg.installing;
      w && w.addEventListener('statechange', () => {
        if (w.state === 'installed' && navigator.serviceWorker.controller) showUpdate(w);
      });
    });
    // Buscar versión nueva al abrir y cada vez que la app vuelve a primer plano
    const check = () => reg.update().catch(() => {});
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') check(); });
    setInterval(check, 60 * 60 * 1000);
  }).catch((e) => console.warn('SW no registrado:', e));
})();
