/* Modo claro / oscuro. Se carga en <head> para aplicar el tema antes de pintar.
 * Preferencia por dispositivo (no va en la copia de seguridad):
 *   'auto' (como el sistema), 'claro' u 'oscuro'. */
(function () {
  'use strict';
  const KEY = 'carnet-de-notes:tema';
  const mq = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;
  const ICON = { auto: '◐', claro: '☀', oscuro: '☾' };
  const LABEL = { auto: 'Tema: automático (como el sistema)', claro: 'Tema: claro', oscuro: 'Tema: oscuro' };

  function get() {
    try { const v = localStorage.getItem(KEY); return v === 'claro' || v === 'oscuro' ? v : 'auto'; } catch (e) { return 'auto'; }
  }
  function apply() {
    const pref = get();
    const dark = pref === 'oscuro' || (pref === 'auto' && mq && mq.matches);
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.content = dark ? '#1b1e28' : '#1f3a8a';
    const btn = document.getElementById('theme-btn');
    if (btn) { btn.textContent = ICON[pref]; btn.title = LABEL[pref] + ' · pulsa para cambiar'; btn.setAttribute('aria-label', LABEL[pref]); }
  }
  function set(v) {
    try { localStorage.setItem(KEY, v); } catch (e) { /* sin almacenamiento: solo esta sesión */ }
    apply();
  }
  function cycle() {
    const order = ['auto', 'claro', 'oscuro'];
    set(order[(order.indexOf(get()) + 1) % order.length]);
  }

  apply();
  if (mq) (mq.addEventListener ? mq.addEventListener('change', apply) : mq.addListener(apply));
  document.addEventListener('DOMContentLoaded', () => {
    apply();
    const btn = document.getElementById('theme-btn');
    if (btn) btn.addEventListener('click', () => { cycle(); document.dispatchEvent(new CustomEvent('tema-cambiado')); });
  });
  window.addEventListener('storage', (e) => { if (e.key === KEY) apply(); });
  window.Tema = { get, set, apply };
})();
