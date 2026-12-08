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
      // Con contraseña y la app abierta, no recargar: obligaría a escribirla otra vez.
      // La versión nueva llegará la próxima vez que se abra (o tras el bloqueo automático).
      if (window.Carnet && window.Carnet.protegidaYAbierta && window.Carnet.protegidaYAbierta()) return;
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

/* Instalación como aplicación.
 * Instalada, la app tiene su propio icono, funciona sin conexión y sus datos están más
 * protegidos: Safari (iPhone/iPad) borra los datos de las webs que no se abren en 7 días,
 * pero no los de las apps añadidas a la pantalla de inicio.
 *   window.Instalar.estado()  -> { instalada, puedePrompt, ios, plataforma }
 *   window.Instalar.prompt()  -> abre el diálogo del navegador (Chrome/Edge)
 * Avisa de los cambios con el evento 'instalar-cambio' en document. */
(function () {
  'use strict';
  let diferido = null;
  const ua = navigator.userAgent || '';
  const ios = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const android = /Android/i.test(ua);
  const mq = window.matchMedia ? window.matchMedia('(display-mode: standalone)') : null;
  const instalada = () => (mq && mq.matches) || navigator.standalone === true;
  const avisar = () => document.dispatchEvent(new CustomEvent('instalar-cambio'));

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault(); // lo mostramos nosotros con el botón «Instalar»
    diferido = e;
    avisar();
  });
  window.addEventListener('appinstalled', () => {
    diferido = null;
    try { localStorage.setItem('carnet-de-notes:instalada', '1'); } catch (e) { /* nada */ }
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
    avisar();
  });
  if (mq && mq.addEventListener) mq.addEventListener('change', avisar);

  window.Instalar = {
    estado() {
      return {
        instalada: instalada(),
        puedePrompt: !!diferido,
        ios,
        plataforma: ios ? 'ios' : android ? 'android' : 'escritorio'
      };
    },
    async prompt() {
      if (!diferido) return 'no-disponible';
      const e = diferido;
      diferido = null;
      e.prompt();
      const r = await e.userChoice.catch(() => ({ outcome: 'dismissed' }));
      avisar();
      return r.outcome; // 'accepted' | 'dismissed'
    }
  };
})();
