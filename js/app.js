/* Carnet de notes — evaluación por criterios (LOMLOE)
 * Todo el estado vive en localStorage del dispositivo. Nada se envía a ningún servidor. */
(function () {
  'use strict';

  const KEY = 'carnet-de-notes:v1';
  const EVALS = [1, 2, 3];
  const EVAL_NAME = { 1: '1ª evaluación', 2: '2ª evaluación', 3: '3ª evaluación', F: 'Final' };
  const EVAL_SHORT = { 1: '1ª Ev', 2: '2ª Ev', 3: '3ª Ev', F: 'Final' };
  const DEFAULT_CRITS = ['1.1', '1.2', '1.3', '2.1', '2.2', '2.3', '3.1', '3.2', '4.1', '4.2', '5.1', '5.2', '5.3', '6.1', '6.2', '6.3'];

  /* =========================================================
   * Estado
   * ========================================================= */
  function defaultState() {
    return {
      version: 1,
      curso: '',
      settings: { finalMode: 'media', evalWeights: { 1: 1, 2: 1, 3: 1 }, boletin: 'redondear' },
      criterios: DEFAULT_CRITS.map((c) => ({ code: c, desc: '', peso: 1 })),
      grupos: [],
      pruebas: [],
      updated: null,
      lastBackup: null
    };
  }

  function load() {
    try {
      const raw = localStorage.getItem(KEY);
      if (!raw) return null;
      return migrate(JSON.parse(raw));
    } catch (e) {
      console.error(e);
      return null;
    }
  }

  function migrate(s) {
    const d = defaultState();
    s.settings = Object.assign({}, d.settings, s.settings || {});
    s.settings.evalWeights = Object.assign({}, d.settings.evalWeights, s.settings.evalWeights || {});
    s.criterios = s.criterios || d.criterios;
    s.grupos = s.grupos || [];
    s.pruebas = s.pruebas || [];
    s.pruebas.forEach((p) => { p.notas = p.notas || {}; p.preguntas = p.preguntas || []; p.grupos = p.grupos || []; if (p.peso == null) p.peso = 1; });
    return s;
  }

  let S = load() || defaultState();

  function save() {
    S.updated = Date.now();
    try {
      localStorage.setItem(KEY, JSON.stringify(S));
    } catch (e) {
      alert('No se han podido guardar los cambios en este dispositivo: ' + e.message);
    }
    renderBackupBadge();
  }

  const ui = {
    tab: localStorage.getItem(KEY + ':tab') || 'pruebas',
    pruebaId: null,
    calPruebaId: null,
    calGrupoId: null,
    resGrupoId: null,
    resEval: 1
  };

  /* =========================================================
   * Utilidades
   * ========================================================= */
  const $ = (sel, root = document) => root.querySelector(sel);
  const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  function parseNum(v) {
    if (v == null) return null;
    const s = String(v).trim().replace(',', '.');
    if (s === '') return null;
    const n = Number(s);
    return isFinite(n) ? n : NaN;
  }
  function fmt(n, d = 2) {
    if (n == null || !isFinite(n)) return '';
    return (Math.round(n * 100) / 100).toFixed(d).replace('.', ',');
  }
  function fmtIn(n) {
    if (n == null) return '';
    return String(n).replace('.', ',');
  }
  const round2 = (n) => (n == null ? null : Math.round(n * 100) / 100);

  function cmpCode(a, b) {
    const pa = String(a).split('.').map(Number), pb = String(b).split('.').map(Number);
    for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
      const x = pa[i] || 0, y = pb[i] || 0;
      if (isNaN(x) || isNaN(y)) return String(a).localeCompare(String(b));
      if (x !== y) return x - y;
    }
    return 0;
  }
  const compOf = (code) => String(code).split('.')[0];
  const sortedCrits = () => [...S.criterios].sort((a, b) => cmpCode(a.code, b.code));
  const critByCode = (code) => S.criterios.find((c) => c.code === code);
  const grupoById = (id) => S.grupos.find((g) => g.id === id);
  const pruebaById = (id) => S.pruebas.find((p) => p.id === id);

  function boletin(n) {
    if (n == null) return null;
    let v = S.settings.boletin === 'truncar' ? Math.floor(n + 1e-9) : Math.round(n + 1e-9);
    return Math.min(10, Math.max(1, v));
  }

  function gradeClass(n) {
    if (n == null) return '';
    if (n < 5) return 'cell-fail';
    if (n >= 9) return 'cell-top';
    return '';
  }

  function toast(msg) {
    const t = $('#toast');
    t.textContent = msg;
    t.hidden = false;
    clearTimeout(toast._t);
    toast._t = setTimeout(() => (t.hidden = true), 2600);
  }

  function download(name, data, type) {
    const blob = data instanceof Blob ? data : new Blob([data], { type });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  }

  const today = () => new Date().toISOString().slice(0, 10);

  /* =========================================================
   * Cálculos
   *
   * Nota de una prueba en un criterio (sobre 10):
   *   - Por preguntas: puntos obtenidos en las preguntas que evalúan el criterio
   *     / puntos máximos de esas preguntas × 10. Si el alumno tiene alguna nota en
   *     la prueba, las preguntas en blanco cuentan como 0. Si no tiene ninguna,
   *     no se presentó y la prueba no cuenta para él.
   *   - Nota global: la nota global (sobre 10) se aplica a todos los criterios
   *     de la prueba.
   * Nota de un criterio en un periodo: media (ponderada por el peso de cada
   *   prueba) de las notas de ese criterio en las pruebas del periodo.
   * Nota del periodo: media ponderada (peso de cada criterio) de los criterios
   *   evaluados.
   * Final: media ponderada de las evaluaciones, o bien (evaluación continua)
   *   la misma cuenta pero con todas las pruebas del curso.
   * ========================================================= */
  function pruebaCrits(p) {
    const set = new Set();
    p.preguntas.forEach((q) => (q.criterios || []).forEach((c) => set.add(c)));
    return [...set].sort(cmpCode);
  }
  const pruebaMax = (p) => p.preguntas.reduce((s, q) => s + (Number(q.max) || 0), 0);

  function notaPrueba(p, alumnoId) {
    const n = p.notas[alumnoId];
    if (!n) return null;
    const crits = pruebaCrits(p);
    if (p.modo === 'global') {
      if (n.g == null) return null;
      const out = { total: n.g, crits: {} };
      crits.forEach((c) => (out.crits[c] = n.g));
      return out;
    }
    const q = n.q || {};
    const any = p.preguntas.some((pr) => q[pr.id] != null);
    if (!any) return null;
    const out = { total: null, crits: {} };
    let obt = 0, max = 0;
    p.preguntas.forEach((pr) => { obt += q[pr.id] || 0; max += Number(pr.max) || 0; });
    out.total = max > 0 ? (obt / max) * 10 : null;
    crits.forEach((c) => {
      let o = 0, m = 0;
      p.preguntas.forEach((pr) => {
        if ((pr.criterios || []).includes(c)) { o += q[pr.id] || 0; m += Number(pr.max) || 0; }
      });
      out.crits[c] = m > 0 ? (o / m) * 10 : null;
    });
    return out;
  }

  // Resultado de un alumno sobre un conjunto de pruebas.
  function resultFromPruebas(alumnoId, pruebas) {
    const acc = {}; // code -> {sum, w, src:[]}
    pruebas.forEach((p) => {
      const r = notaPrueba(p, alumnoId);
      if (!r) return;
      const w = Number(p.peso) > 0 ? Number(p.peso) : 1;
      Object.entries(r.crits).forEach(([c, v]) => {
        if (v == null) return;
        acc[c] = acc[c] || { sum: 0, w: 0, src: [] };
        acc[c].sum += v * w;
        acc[c].w += w;
        acc[c].src.push({ prueba: p, nota: v });
      });
    });
    const crits = {};
    Object.entries(acc).forEach(([c, a]) => (crits[c] = { nota: a.sum / a.w, src: a.src }));
    return { crits, nota: notaFromCrits(crits) };
  }

  function notaFromCrits(crits) {
    let sum = 0, w = 0;
    Object.entries(crits).forEach(([c, v]) => {
      if (v.nota == null) return;
      const crit = critByCode(c);
      const peso = crit ? Number(crit.peso) : 1;
      if (!(peso > 0)) return;
      sum += v.nota * peso;
      w += peso;
    });
    return w > 0 ? sum / w : null;
  }

  const pruebasDe = (grupoId, ev) => S.pruebas.filter((p) => p.grupos.includes(grupoId) && (ev == null || Number(p.eval) === ev));

  function evalResult(alumnoId, grupoId, ev) {
    return resultFromPruebas(alumnoId, pruebasDe(grupoId, ev));
  }

  function finalResult(alumnoId, grupoId) {
    const evs = {};
    EVALS.forEach((e) => (evs[e] = evalResult(alumnoId, grupoId, e)));
    if (S.settings.finalMode === 'continua') {
      const r = resultFromPruebas(alumnoId, pruebasDe(grupoId, null));
      return { evs, crits: r.crits, nota: r.nota };
    }
    let sum = 0, w = 0;
    EVALS.forEach((e) => {
      const n = evs[e].nota;
      const peso = Number(S.settings.evalWeights[e]);
      if (n == null || !(peso > 0)) return;
      sum += n * peso;
      w += peso;
    });
    const all = resultFromPruebas(alumnoId, pruebasDe(grupoId, null));
    return { evs, crits: all.crits, nota: w > 0 ? sum / w : null };
  }

  /* =========================================================
   * Render principal
   * ========================================================= */
  function render() {
    document.querySelectorAll('#tabs button').forEach((b) => b.classList.toggle('active', b.dataset.tab === ui.tab));
    const app = $('#app');
    const views = { pruebas: viewPruebas, calificar: viewCalificar, resultados: viewResultados, config: viewConfig };
    app.innerHTML = (views[ui.tab] || viewPruebas)();
    renderBackupBadge();
  }

  function go(tab) {
    ui.tab = tab;
    localStorage.setItem(KEY + ':tab', tab);
    render();
    window.scrollTo(0, 0);
  }

  function renderBackupBadge() {
    const el = $('#backup-badge');
    if (!el) return;
    const hasData = S.pruebas.length || S.grupos.length;
    if (!hasData) { el.textContent = S.curso ? S.curso : 'Francés · evaluación por criterios'; el.className = 'sub'; return; }
    if (!S.lastBackup) { el.textContent = 'Sin copia de seguridad'; el.className = 'sub warn'; return; }
    const days = Math.floor((Date.now() - S.lastBackup) / 86400000);
    const pending = S.updated && S.updated > S.lastBackup;
    const when = days === 0 ? 'hoy' : days === 1 ? 'ayer' : `hace ${days} días`;
    el.textContent = `Última copia: ${when}` + (pending ? ' · hay cambios sin copiar' : '');
    el.className = 'sub' + (pending && days >= 7 ? ' warn' : '');
  }

  function needSetup() {
    if (!S.grupos.length) {
      return `<div class="card empty">
        <h2>¡Bienvenida! 👋</h2>
        <p>Para empezar, importa tus grupos y alumnos desde una plantilla Excel.</p>
        <p class="small">¿Quieres probar antes? Carga unos datos de ejemplo y juega con ellos.</p>
        <div class="row" style="justify-content:center">
          <button class="btn primary" data-act="openImport">Importar alumnos</button>
          <button class="btn" data-act="go" data-tab="config">Crearlos a mano</button>
          <button class="btn" data-act="demo">Cargar ejemplo</button>
        </div></div>`;
    }
    return '';
  }

  /* =========================================================
   * Vista: Pruebas
   * ========================================================= */
  function viewPruebas() {
    const setup = needSetup();
    if (setup) return setup;
    if (ui.pruebaId && !pruebaById(ui.pruebaId)) ui.pruebaId = null;
    if (!ui.pruebaId && S.pruebas.length) ui.pruebaId = S.pruebas[S.pruebas.length - 1].id;
    const p = pruebaById(ui.pruebaId);

    const list = EVALS.map((e) => {
      const ps = S.pruebas.filter((x) => Number(x.eval) === e).sort((a, b) => (a.fecha || '').localeCompare(b.fecha || ''));
      if (!ps.length) return '';
      return `<h4>${EVAL_NAME[e]}</h4>` + ps.map((x) => `
        <button class="item ${x.id === ui.pruebaId ? 'active' : ''}" data-act="selPrueba" data-id="${x.id}">
          <b>${esc(x.nombre || 'Sin nombre')}</b>
          <span>${x.fecha ? esc(fechaCorta(x.fecha)) + ' · ' : ''}${x.grupos.map((g) => esc(grupoById(g)?.nombre || '?')).join(', ') || 'sin grupo'}</span>
        </button>`).join('');
    }).join('');

    return `<div class="layout-2">
      <aside class="card plist">
        <div class="row between" style="padding:4px 6px 6px">
          <h3>Pruebas</h3>
          <button class="btn primary sm" data-act="newPrueba">+ Nueva</button>
        </div>
        ${list || '<p class="muted small" style="padding:8px">Aún no hay pruebas. Crea la primera.</p>'}
      </aside>
      <section>${p ? editorPrueba(p) : `<div class="card empty"><p>Crea una prueba (examen, trabajo, exposición…) y define sus preguntas y los criterios que evalúa cada una.</p><button class="btn primary" data-act="newPrueba">+ Nueva prueba</button></div>`}</section>
    </div>`;
  }

  function fechaCorta(f) {
    const [y, m, d] = f.split('-');
    return d && m ? `${d}/${m}/${y.slice(2)}` : f;
  }

  function editorPrueba(p) {
    const crits = sortedCrits();
    const groups = {};
    crits.forEach((c) => (groups[compOf(c.code)] = groups[compOf(c.code)] || []).push(c));
    const used = pruebaCrits(p);
    const max = pruebaMax(p);
    const nGraded = Object.keys(p.notas).length;

    const rows = p.preguntas.map((q, i) => `
      <tr>
        <td class="qn">${i + 1}</td>
        <td>
          <div class="row" style="gap:8px;margin-bottom:6px;flex-wrap:nowrap">
            <input class="qname" type="text" value="${esc(q.nombre)}" placeholder="Pregunta ${i + 1}" data-ch="qNombre" data-id="${q.id}">
            <label class="row small muted" style="gap:4px;flex-wrap:nowrap">pts <input class="num" type="text" inputmode="decimal" value="${fmtIn(q.max)}" data-ch="qMax" data-id="${q.id}"></label>
            <button class="btn icon ghost" title="Duplicar" data-act="dupQ" data-id="${q.id}">⧉</button>
            <button class="btn icon ghost danger" title="Eliminar" data-act="delQ" data-id="${q.id}">✕</button>
          </div>
          <div class="chips">
            ${Object.values(groups).map((g) => `<div class="grp">${g.map((c) => `<button class="chip ${(q.criterios || []).includes(c.code) ? 'on' : ''}" title="${esc(c.desc || 'Criterio ' + c.code)}" data-act="togQC" data-id="${q.id}" data-code="${esc(c.code)}">${esc(c.code)}</button>`).join('')}</div>`).join('')}
          </div>
        </td>
      </tr>`).join('');

    return `<div class="card stack">
      <div class="row between">
        <h2>${esc(p.nombre || 'Prueba sin nombre')}</h2>
        <div class="row">
          <button class="btn primary" data-act="goCalificar" data-id="${p.id}">Calificar →</button>
          <button class="btn sm" data-act="dupPrueba" data-id="${p.id}">Duplicar</button>
          <button class="btn sm danger" data-act="delPrueba" data-id="${p.id}">Eliminar</button>
        </div>
      </div>
      <div class="form-grid">
        <label class="field wide">Nombre<input type="text" value="${esc(p.nombre)}" placeholder="p. ej. Examen unidad 2" data-ch="pNombre"></label>
        <label class="field">Fecha<input type="date" value="${esc(p.fecha || '')}" data-ch="pFecha"></label>
        <label class="field">Evaluación<select data-ch="pEval">${EVALS.map((e) => `<option value="${e}" ${Number(p.eval) === e ? 'selected' : ''}>${EVAL_NAME[e]}</option>`).join('')}</select></label>
        <label class="field" title="Cuánto pesa esta prueba frente a otras que evalúan los mismos criterios">Peso<input type="text" inputmode="decimal" value="${fmtIn(p.peso)}" data-ch="pPeso"></label>
      </div>
      <div>
        <div class="field" style="margin-bottom:6px">Grupos que la hacen</div>
        <div class="checks">${S.grupos.map((g) => `<label><input type="checkbox" ${p.grupos.includes(g.id) ? 'checked' : ''} data-ch="pGrupo" data-id="${g.id}"> ${esc(g.nombre)}</label>`).join('')}</div>
      </div>
    </div>

    <div class="card">
      <div class="row between" style="margin-bottom:8px">
        <h3>Preguntas y criterios</h3>
        <div class="row">
          <button class="btn sm" data-act="addQ">+ Pregunta</button>
          <button class="btn sm" data-act="addQn">+ Varias…</button>
        </div>
      </div>
      ${p.preguntas.length ? `<table class="qtable"><tbody>${rows}</tbody></table>` :
        `<p class="hint">Añade las preguntas o apartados de la prueba. Para cada uno, indica cuántos puntos vale y pulsa los criterios que evalúa. Si es un trabajo o una nota única, basta con una sola «pregunta».</p>`}
      <div class="summary" style="margin-top:12px">
        <span>Total: <b>${fmt(max, max % 1 ? 2 : 0)} pts</b></span>
        <span>Evalúa: ${used.length ? used.map((c) => `<span class="pill">${esc(c)}</span>`).join(' ') : '<span class="muted">ningún criterio todavía</span>'}</span>
        ${nGraded ? `<span>Calificados: <b>${nGraded}</b></span>` : ''}
      </div>
      ${p.preguntas.some((q) => !(q.criterios || []).length) ? '<p class="small" style="color:var(--ambre);margin-top:8px">⚠ Hay preguntas sin criterio: cuentan para la nota del examen, pero no para ningún criterio.</p>' : ''}
    </div>`;
  }

  /* =========================================================
   * Vista: Calificar
   * ========================================================= */
  function viewCalificar() {
    const setup = needSetup();
    if (setup) return setup;
    if (!S.pruebas.length) return `<div class="card empty"><p>Primero crea una prueba.</p><button class="btn primary" data-act="go" data-tab="pruebas">Ir a Pruebas</button></div>`;
    if (!pruebaById(ui.calPruebaId)) ui.calPruebaId = (pruebaById(ui.pruebaId) || S.pruebas[S.pruebas.length - 1]).id;
    const p = pruebaById(ui.calPruebaId);
    if (!p.grupos.includes(ui.calGrupoId)) ui.calGrupoId = p.grupos[0] || null;
    const g = grupoById(ui.calGrupoId);

    const selPrueba = `<select data-ch="calPrueba">${EVALS.map((e) => {
      const ps = S.pruebas.filter((x) => Number(x.eval) === e);
      return ps.length ? `<optgroup label="${EVAL_NAME[e]}">${ps.map((x) => `<option value="${x.id}" ${x.id === p.id ? 'selected' : ''}>${esc(x.nombre || 'Sin nombre')}</option>`).join('')}</optgroup>` : '';
    }).join('')}</select>`;
    const selGrupo = p.grupos.length > 1
      ? `<div class="seg">${p.grupos.map((gid) => `<button class="${gid === ui.calGrupoId ? 'on' : ''}" data-act="calGrupo" data-id="${gid}">${esc(grupoById(gid)?.nombre || '?')}</button>`).join('')}</div>`
      : g ? `<span class="pill grey">${esc(g.nombre)}</span>` : '';
    const modo = `<div class="seg" title="Cómo introducir las notas de esta prueba">
        <button class="${p.modo !== 'global' ? 'on' : ''}" data-act="setModo" data-modo="preguntas">Por preguntas</button>
        <button class="${p.modo === 'global' ? 'on' : ''}" data-act="setModo" data-modo="global">Nota global</button></div>`;

    let body;
    if (!g) body = `<div class="empty">Esta prueba no tiene ningún grupo asignado. <button class="btn sm" data-act="goPrueba" data-id="${p.id}">Editar prueba</button></div>`;
    else if (!g.alumnos.length) body = `<div class="empty">El grupo ${esc(g.nombre)} no tiene alumnos. <button class="btn sm" data-act="go" data-tab="config">Añadir alumnos</button></div>`;
    else if (!p.preguntas.length) body = `<div class="empty">La prueba no tiene preguntas. <button class="btn sm" data-act="goPrueba" data-id="${p.id}">Definir preguntas</button></div>`;
    else body = gridCalificar(p, g);

    return `<div class="card">
      <div class="row between" style="margin-bottom:12px">
        <div class="row">${selPrueba}${selGrupo}</div>
        ${modo}
      </div>
      ${body}
      <p class="small muted" style="margin-top:10px">${p.modo === 'global'
        ? 'Nota sobre 10. Se aplica a todos los criterios de la prueba.'
        : 'Puntos obtenidos en cada pregunta. Si un alumno tiene alguna nota, las casillas en blanco cuentan como 0; si las deja todas en blanco, no se presentó y la prueba no le cuenta.'}
        Usa <b>Intro</b> para bajar a la siguiente fila.</p>
    </div>`;
  }

  function gridCalificar(p, g) {
    const global = p.modo === 'global';
    const cols = global ? [{ id: 'g', label: 'Nota', sub: pruebaCrits(p).join(' · '), max: 10 }]
      : p.preguntas.map((q, i) => ({ id: q.id, label: q.nombre || `P${i + 1}`, sub: (q.criterios || []).join(' · ') || '—', max: Number(q.max) || 0 }));

    const head = `<tr><th class="name">Alumno/a</th>${cols.map((c) => `<th title="${esc(c.label)}">${esc(c.label.length > 14 ? c.label.slice(0, 13) + '…' : c.label)}<span class="crits">/${fmt(c.max, c.max % 1 ? 2 : 0)} · ${esc(c.sub)}</span></th>`).join('')}${global ? '' : '<th class="tot">Nota<span class="crits">/10</span></th>'}</tr>`;

    const rows = g.alumnos.map((a, r) => {
      const n = p.notas[a.id] || {};
      const cells = cols.map((c, ci) => {
        const v = global ? n.g : (n.q || {})[c.id];
        return `<td class="in"><input type="text" inputmode="decimal" autocomplete="off" value="${fmtIn(v)}" data-a="${a.id}" data-q="${c.id}" data-max="${c.max}" data-r="${r}" data-c="${ci}" aria-label="${esc(a.nombre)} · ${esc(c.label)}"></td>`;
      }).join('');
      const tot = notaPrueba(p, a.id);
      return `<tr><td class="name" title="${esc(a.nombre)}">${esc(a.nombre)}</td>${cells}${global ? '' : `<td class="tot ${gradeClass(tot?.total)}" data-tot="${a.id}">${fmt(tot?.total)}</td>`}</tr>`;
    }).join('');

    const foot = `<tr><td class="name">Media</td>${cols.map((c) => `<td data-avg="${c.id}">${colAvg(p, g, c.id)}</td>`).join('')}${global ? '' : `<td data-avg="tot">${totAvg(p, g)}</td>`}</tr>`;

    return `<div class="gridwrap"><table class="grid" id="calgrid"><thead>${head}</thead><tbody>${rows}</tbody><tfoot>${foot}</tfoot></table></div>`;
  }

  function colAvg(p, g, colId) {
    const vals = g.alumnos.map((a) => {
      const n = p.notas[a.id];
      if (!n) return null;
      return colId === 'g' ? n.g : (n.q || {})[colId];
    }).filter((v) => v != null);
    return vals.length ? fmt(vals.reduce((s, v) => s + v, 0) / vals.length) : '';
  }
  function totAvg(p, g) {
    const vals = g.alumnos.map((a) => notaPrueba(p, a.id)?.total).filter((v) => v != null);
    return vals.length ? fmt(vals.reduce((s, v) => s + v, 0) / vals.length) : '';
  }

  function onGradeInput(inp) {
    const p = pruebaById(ui.calPruebaId);
    const g = grupoById(ui.calGrupoId);
    if (!p || !g) return;
    const v = parseNum(inp.value);
    const max = Number(inp.dataset.max);
    const bad = Number.isNaN(v) || (v != null && (v < 0 || v > max));
    inp.classList.toggle('bad', bad);
    inp.title = bad ? `Debe ser un número entre 0 y ${fmt(max, max % 1 ? 2 : 0)}` : '';
    if (bad) return;
    const aid = inp.dataset.a, qid = inp.dataset.q;
    const n = p.notas[aid] || { q: {} };
    n.q = n.q || {};
    if (qid === 'g') { if (v == null) delete n.g; else n.g = v; }
    else { if (v == null) delete n.q[qid]; else n.q[qid] = v; }
    if (n.g == null && !Object.keys(n.q).length) delete p.notas[aid];
    else p.notas[aid] = n;
    save();
    // Actualizar total y medias sin re-renderizar (para no perder el foco)
    const totCell = document.querySelector(`[data-tot="${aid}"]`);
    if (totCell) {
      const t = notaPrueba(p, aid)?.total;
      totCell.textContent = fmt(t);
      totCell.className = 'tot ' + gradeClass(t);
    }
    const avgCell = document.querySelector(`[data-avg="${qid}"]`);
    if (avgCell) avgCell.textContent = colAvg(p, g, qid);
    const totAvgCell = document.querySelector('[data-avg="tot"]');
    if (totAvgCell) totAvgCell.textContent = totAvg(p, g);
  }

  function gridKey(e) {
    const inp = e.target;
    if (!inp.matches('#calgrid input')) return;
    const r = Number(inp.dataset.r), c = Number(inp.dataset.c);
    let tr = null, tc = c;
    if (e.key === 'Enter' || e.key === 'ArrowDown') tr = e.shiftKey && e.key === 'Enter' ? r - 1 : r + 1;
    else if (e.key === 'ArrowUp') tr = r - 1;
    else return;
    const next = document.querySelector(`#calgrid input[data-r="${tr}"][data-c="${tc}"]`);
    e.preventDefault();
    if (next) { next.focus(); next.select(); }
    else if (e.key === 'Enter') inp.blur();
  }

  /* =========================================================
   * Vista: Resultados
   * ========================================================= */
  function viewResultados() {
    const setup = needSetup();
    if (setup) return setup;
    if (!grupoById(ui.resGrupoId)) ui.resGrupoId = S.grupos[0].id;
    const g = grupoById(ui.resGrupoId);
    const ev = ui.resEval;

    const head = `<div class="row between noprint" style="margin-bottom:12px">
      <div class="row">
        <div class="seg">${S.grupos.map((x) => `<button class="${x.id === g.id ? 'on' : ''}" data-act="resGrupo" data-id="${x.id}">${esc(x.nombre)}</button>`).join('')}</div>
        <div class="seg">${[...EVALS, 'F'].map((e) => `<button class="${String(e) === String(ev) ? 'on' : ''}" data-act="resEval" data-ev="${e}">${EVAL_SHORT[e]}</button>`).join('')}</div>
      </div>
      <div class="row">
        <button class="btn sm" data-act="print">Imprimir</button>
        <button class="btn sm primary" data-act="exportXlsx">Exportar a Excel</button>
      </div>
    </div>`;

    if (!g.alumnos.length) return `<div class="card">${head}<div class="empty">Este grupo no tiene alumnos.</div></div>`;
    return `<div class="card">${head}${ev === 'F' ? tablaFinal(g) : tablaEval(g, ev)}</div>`;
  }

  function tablaEval(g, ev) {
    const res = g.alumnos.map((a) => ({ a, r: evalResult(a.id, g.id, ev) }));
    const codes = sortedCrits().map((c) => c.code).filter((c) => res.some((x) => x.r.crits[c]));
    const nPruebas = pruebasDe(g.id, ev).length;
    if (!codes.length) {
      return `<div class="empty">Todavía no hay notas en la ${EVAL_NAME[ev]} para ${esc(g.nombre)}.${nPruebas ? '' : ' No hay pruebas asignadas a este grupo en esta evaluación.'}</div>`;
    }
    const head = `<tr><th class="name">Alumno/a</th>${codes.map((c) => `<th title="${esc(critByCode(c)?.desc || '')}">${esc(c)}</th>`).join('')}<th class="tot">Nota</th><th class="tot">Boletín</th></tr>`;
    const rows = res.map(({ a, r }) => `<tr>
      <td class="name"><button data-act="ficha" data-id="${a.id}">${esc(a.nombre)}</button></td>
      ${codes.map((c) => { const v = r.crits[c]?.nota; return `<td class="${gradeClass(v)}">${fmt(v)}</td>`; }).join('')}
      <td class="tot ${gradeClass(r.nota)}">${fmt(r.nota)}</td>
      <td class="tot">${boletin(r.nota) ?? ''}</td></tr>`).join('');
    const avg = (vals) => { vals = vals.filter((v) => v != null); return vals.length ? fmt(vals.reduce((s, v) => s + v, 0) / vals.length) : ''; };
    const foot = `<tr><td class="name">Media del grupo</td>${codes.map((c) => `<td>${avg(res.map((x) => x.r.crits[c]?.nota))}</td>`).join('')}<td>${avg(res.map((x) => x.r.nota))}</td><td></td></tr>`;
    return `<div class="gridwrap"><table class="grid"><thead>${head}</thead><tbody>${rows}</tbody><tfoot>${foot}</tfoot></table></div>
      <p class="small muted" style="margin-top:8px">${nPruebas} prueba(s) en esta evaluación · Pulsa un nombre para ver su ficha.</p>`;
  }

  function tablaFinal(g) {
    const continua = S.settings.finalMode === 'continua';
    const res = g.alumnos.map((a) => ({ a, r: finalResult(a.id, g.id) }));
    const codes = sortedCrits().map((c) => c.code).filter((c) => res.some((x) => x.r.crits[c]));
    const head = `<tr><th class="name">Alumno/a</th>${EVALS.map((e) => `<th>${EVAL_SHORT[e]}</th>`).join('')}${codes.map((c) => `<th class="dim" title="Nota del criterio en todo el curso">${esc(c)}</th>`).join('')}<th class="tot">Final</th><th class="tot">Boletín</th></tr>`;
    const rows = res.map(({ a, r }) => `<tr>
      <td class="name"><button data-act="ficha" data-id="${a.id}">${esc(a.nombre)}</button></td>
      ${EVALS.map((e) => `<td class="${gradeClass(r.evs[e].nota)}">${fmt(r.evs[e].nota)}</td>`).join('')}
      ${codes.map((c) => `<td class="dim">${fmt(r.crits[c]?.nota)}</td>`).join('')}
      <td class="tot ${gradeClass(r.nota)}">${fmt(r.nota)}</td><td class="tot">${boletin(r.nota) ?? ''}</td></tr>`).join('');
    const w = S.settings.evalWeights;
    return `<div class="gridwrap"><table class="grid"><thead>${head}</thead><tbody>${rows}</tbody></table></div>
      <p class="small muted" style="margin-top:8px">${continua
        ? 'Cálculo de la nota final: evaluación continua, con todos los criterios y pruebas del curso.'
        : `Cálculo de la nota final: media de las evaluaciones (pesos ${w[1]} · ${w[2]} · ${w[3]}).`} Se cambia en Ajustes.</p>`;
  }

  function showFicha(alumnoId) {
    const g = S.grupos.find((x) => x.alumnos.some((a) => a.id === alumnoId));
    if (!g) return;
    const a = g.alumnos.find((x) => x.id === alumnoId);
    const fin = finalResult(a.id, g.id);
    const crits = sortedCrits();
    const evRows = EVALS.map((e) => {
      const r = fin.evs[e];
      const cs = crits.filter((c) => r.crits[c.code]);
      if (!cs.length) return '';
      return `<tr><th colspan="3" style="padding-top:14px">${EVAL_NAME[e]} · <span class="${r.nota < 5 ? 'g-fail' : ''}">${fmt(r.nota)}</span></th></tr>` +
        cs.map((c) => {
          const x = r.crits[c.code];
          return `<tr><td><b>${esc(c.code)}</b> ${c.desc ? `<span class="muted small">${esc(c.desc)}</span>` : ''}
            <div class="src">${x.src.map((s) => `${esc(s.prueba.nombre || 'Prueba')}: ${fmt(s.nota)}`).join(' · ')}</div></td>
            <td></td><td class="n ${x.nota < 5 ? 'g-fail' : ''}">${fmt(x.nota)}</td></tr>`;
        }).join('');
    }).join('');
    openModal(`<header><div><h2>${esc(a.nombre)}</h2><span class="muted small">${esc(g.nombre)}</span></div>
        <button class="btn ghost" data-act="closeModal">✕</button></header>
      <div class="ficha-evals">
        ${EVALS.map((e) => `<div><small>${EVAL_SHORT[e]}</small><b class="${fin.evs[e].nota < 5 ? 'g-fail' : ''}">${fmt(fin.evs[e].nota) || '—'}</b></div>`).join('')}
        <div><small>Final</small><b class="${fin.nota < 5 ? 'g-fail' : ''}">${fmt(fin.nota) || '—'}</b></div>
      </div>
      ${evRows ? `<table class="ficha-crit">${evRows}</table>` : '<p class="muted">Sin notas todavía.</p>'}`);
  }

  /* =========================================================
   * Vista: Ajustes
   * ========================================================= */
  function viewConfig() {
    const crits = sortedCrits();
    let lastComp = null;
    const critRows = crits.map((c) => {
      const comp = compOf(c.code);
      const start = comp !== lastComp; lastComp = comp;
      return `<tr class="${start ? 'comp-start' : ''}">
        <td class="code"><input type="text" value="${esc(c.code)}" data-ch="cCode" data-code="${esc(c.code)}"></td>
        <td class="desc"><input type="text" value="${esc(c.desc)}" placeholder="Descripción (opcional)" data-ch="cDesc" data-code="${esc(c.code)}"></td>
        <td><input class="num" type="text" inputmode="decimal" value="${fmtIn(c.peso)}" data-ch="cPeso" data-code="${esc(c.code)}"></td>
        <td><button class="btn icon ghost danger" data-act="delCrit" data-code="${esc(c.code)}" title="Eliminar">✕</button></td></tr>`;
    }).join('');

    const grupos = S.grupos.map((g) => `
      <div class="card stack">
        <div class="row between">
          <input type="text" value="${esc(g.nombre)}" data-ch="gNombre" data-id="${g.id}" style="font-weight:700;font-size:1.05rem;max-width:200px">
          <div class="row"><span class="pill grey">${g.alumnos.length} alumnos</span>
            <button class="btn sm" data-act="sortAl" data-id="${g.id}">Ordenar A-Z</button>
            <button class="btn sm danger" data-act="delGrupo" data-id="${g.id}">Eliminar grupo</button></div>
        </div>
        ${g.alumnos.length ? `<ul class="alist">${g.alumnos.map((a) => `<li><input type="text" value="${esc(a.nombre)}" data-ch="aNombre" data-g="${g.id}" data-id="${a.id}"><button class="btn icon ghost danger" data-act="delAl" data-g="${g.id}" data-id="${a.id}" title="Eliminar">✕</button></li>`).join('')}</ul>` : ''}
        <details ${g.alumnos.length ? '' : 'open'}>
          <summary class="small" style="cursor:pointer;font-weight:600">Añadir alumnos pegando una lista</summary>
          <p class="small muted">Pega la lista (un nombre por línea, por ejemplo copiado de Séneca o de Excel).</p>
          <textarea rows="5" id="paste-${g.id}" placeholder="Apellidos, Nombre&#10;Apellidos, Nombre&#10;…"></textarea>
          <button class="btn sm primary" data-act="addAl" data-id="${g.id}">Añadir a ${esc(g.nombre)}</button>
        </details>
      </div>`).join('');

    const st = S.settings;
    return `<div class="cols-2">
      <section>
        <div class="row between" style="margin-bottom:12px"><h2>Grupos y alumnos</h2><div class="row"><button class="btn primary sm" data-act="openImport">Importar alumnos</button><button class="btn sm" data-act="addGrupo">+ Grupo</button></div></div>
        ${grupos || '<div class="card empty">No hay grupos. Crea el primero (p. ej. «4º A»).</div>'}
      </section>
      <section>
        <div class="card">
          <h2>Criterios de evaluación</h2>
          <p class="small muted">El número antes del punto es la competencia específica. El <b>peso</b> indica cuánto cuenta cada criterio en la nota de la evaluación (todos 1 = media simple).</p>
          <table class="ctable"><thead><tr><th>Código</th><th>Descripción</th><th>Peso</th><th></th></tr></thead><tbody>${critRows}</tbody></table>
          <div class="row" style="margin-top:10px"><input type="text" id="newCrit" placeholder="p. ej. 6.4" style="width:100px"><button class="btn sm" data-act="addCrit">+ Criterio</button></div>
        </div>

        <div class="card">
          <h2>Cálculo de notas</h2>
          <div class="field" style="margin-top:8px">Nota final de curso</div>
          <div class="radio-list">
            <label><input type="radio" name="fm" value="media" ${st.finalMode !== 'continua' ? 'checked' : ''} data-ch="finalMode"><span>Media de las tres evaluaciones<small>Con los pesos de abajo.</small></span></label>
            <label><input type="radio" name="fm" value="continua" ${st.finalMode === 'continua' ? 'checked' : ''} data-ch="finalMode"><span>Evaluación continua<small>Cada criterio se calcula con todas las pruebas del curso y la final es la media de los criterios.</small></span></label>
          </div>
          <div class="row" style="margin:6px 0 14px">${EVALS.map((e) => `<label class="field">Peso ${EVAL_SHORT[e]}<input class="num" type="text" inputmode="decimal" value="${fmtIn(st.evalWeights[e])}" data-ch="evW" data-ev="${e}"></label>`).join('')}</div>
          <div class="field">Nota del boletín (entera)</div>
          <div class="radio-list">
            <label><input type="radio" name="bol" value="redondear" ${st.boletin !== 'truncar' ? 'checked' : ''} data-ch="boletin"><span>Redondear <small>4,5 → 5 · 6,49 → 6</small></span></label>
            <label><input type="radio" name="bol" value="truncar" ${st.boletin === 'truncar' ? 'checked' : ''} data-ch="boletin"><span>Truncar <small>4,9 → 4 · 6,99 → 6</small></span></label>
          </div>
        </div>

        <div class="card stack">
          <h2>Copia de seguridad</h2>
          <p class="small">Los datos se guardan <b>solo en este dispositivo</b> (no se suben a internet). Guarda una copia a menudo, y úsala también para pasar los datos del ordenador al móvil o al revés.</p>
          <label class="field">Curso / descripción<input type="text" value="${esc(S.curso)}" placeholder="p. ej. Francés 4º ESO 2026-27" data-ch="curso"></label>
          <div class="row">
            <button class="btn primary" data-act="backup">Guardar copia</button>
            <label class="btn">Cargar copia<input type="file" accept=".json,application/json" data-ch="restore" hidden></label>
            <button class="btn" data-act="exportXlsx">Exportar a Excel</button>
          </div>
          <hr style="border:0;border-top:1px solid var(--line);width:100%">
          <div class="row">
            <button class="btn sm" data-act="demo">Cargar datos de ejemplo</button>
            <button class="btn sm danger" data-act="reset">Borrar todo</button>
          </div>
          <p class="small muted">Versión <span id="app-version">${esc(window.APP_VERSION || '')}</span></p>
        </div>
      </section>
    </div>`;
  }

  /* =========================================================
   * Acciones
   * ========================================================= */
  function curP() { return pruebaById(ui.pruebaId); }

  function newPrueba() {
    const last = S.pruebas[S.pruebas.length - 1];
    const p = {
      id: uid(), nombre: '', fecha: today(), eval: last ? Number(last.eval) : 1,
      grupos: S.grupos.length === 1 ? [S.grupos[0].id] : (last ? [...last.grupos] : []),
      peso: 1, modo: 'preguntas', preguntas: [], notas: {}
    };
    S.pruebas.push(p);
    ui.pruebaId = p.id;
    save(); render();
    setTimeout(() => $('[data-ch="pNombre"]')?.focus(), 0);
  }

  function addQuestions(n) {
    const p = curP();
    for (let i = 0; i < n; i++) p.preguntas.push({ id: uid(), nombre: '', max: 1, criterios: [] });
    save(); render();
  }

  const actions = {
    go: (d) => go(d.tab),
    demo: () => {
      if ((S.pruebas.length || S.grupos.length) && !confirm('Esto sustituye TODOS los datos actuales por datos de ejemplo. ¿Seguro?')) return;
      S = demoState(); save(); go('resultados');
      toast('Datos de ejemplo cargados');
    },
    selPrueba: (d) => { ui.pruebaId = d.id; render(); },
    newPrueba,
    goCalificar: (d) => { ui.calPruebaId = d.id; go('calificar'); },
    goPrueba: (d) => { ui.pruebaId = d.id; go('pruebas'); },
    dupPrueba: (d) => {
      const p = pruebaById(d.id);
      const c = JSON.parse(JSON.stringify(p));
      c.id = uid(); c.nombre = (p.nombre || 'Prueba') + ' (copia)'; c.notas = {};
      const map = {};
      c.preguntas.forEach((q) => { const nid = uid(); map[q.id] = nid; q.id = nid; });
      S.pruebas.push(c); ui.pruebaId = c.id; save(); render();
      toast('Prueba duplicada (sin notas)');
    },
    delPrueba: (d) => {
      const p = pruebaById(d.id);
      const n = Object.keys(p.notas).length;
      if (!confirm(`¿Eliminar «${p.nombre || 'Prueba'}»${n ? ` y las notas de ${n} alumnos` : ''}? No se puede deshacer.`)) return;
      S.pruebas = S.pruebas.filter((x) => x.id !== d.id); ui.pruebaId = null; save(); render();
    },
    addQ: () => addQuestions(1),
    addQn: () => {
      const n = parseInt(prompt('¿Cuántas preguntas quieres añadir?', '5'), 10);
      if (n > 0 && n <= 100) addQuestions(n);
    },
    dupQ: (d) => {
      const p = curP(); const i = p.preguntas.findIndex((q) => q.id === d.id);
      const q = p.preguntas[i];
      p.preguntas.splice(i + 1, 0, { id: uid(), nombre: '', max: q.max, criterios: [...(q.criterios || [])] });
      save(); render();
    },
    delQ: (d) => {
      const p = curP();
      const has = Object.values(p.notas).some((n) => n.q && n.q[d.id] != null);
      if (has && !confirm('Esta pregunta ya tiene notas. ¿Eliminarla igualmente?')) return;
      p.preguntas = p.preguntas.filter((q) => q.id !== d.id);
      Object.values(p.notas).forEach((n) => n.q && delete n.q[d.id]);
      save(); render();
    },
    togQC: (d) => {
      const q = curP().preguntas.find((x) => x.id === d.id);
      q.criterios = q.criterios || [];
      q.criterios = q.criterios.includes(d.code) ? q.criterios.filter((c) => c !== d.code) : [...q.criterios, d.code].sort(cmpCode);
      save(); render();
    },
    calGrupo: (d) => { ui.calGrupoId = d.id; render(); },
    setModo: (d) => {
      const p = pruebaById(ui.calPruebaId);
      if (p.modo === d.modo) return;
      p.modo = d.modo; save(); render();
    },
    resGrupo: (d) => { ui.resGrupoId = d.id; render(); },
    resEval: (d) => { ui.resEval = d.ev === 'F' ? 'F' : Number(d.ev); render(); },
    ficha: (d) => showFicha(d.id),
    closeModal: () => closeModal(),
    print: () => window.print(),
    exportXlsx: () => exportXlsx(),
    openImport: () => openImport(),
    dlTemplate: () => dlTemplate(),
    doImport: () => doImport(),
    addGrupo: () => {
      const nombre = prompt('Nombre del grupo:', `4º ${'ABCDEFGH'[S.grupos.length] || ''}`);
      if (!nombre) return;
      S.grupos.push({ id: uid(), nombre: nombre.trim(), alumnos: [] }); save(); render();
    },
    delGrupo: (d) => {
      const g = grupoById(d.id);
      if (!confirm(`¿Eliminar el grupo ${g.nombre} y todas las notas de sus ${g.alumnos.length} alumnos? No se puede deshacer.`)) return;
      const ids = new Set(g.alumnos.map((a) => a.id));
      S.pruebas.forEach((p) => { p.grupos = p.grupos.filter((x) => x !== g.id); ids.forEach((id) => delete p.notas[id]); });
      S.grupos = S.grupos.filter((x) => x.id !== g.id); save(); render();
    },
    addAl: (d) => {
      const ta = $('#paste-' + d.id);
      const names = ta.value.split(/\r?\n/).map((s) => s.replace(/\t/g, ' ').trim()).filter(Boolean);
      if (!names.length) return;
      const g = grupoById(d.id);
      names.forEach((n) => g.alumnos.push({ id: uid(), nombre: n }));
      save(); render(); toast(`${names.length} alumno(s) añadidos a ${g.nombre}`);
    },
    sortAl: (d) => {
      grupoById(d.id).alumnos.sort((a, b) => a.nombre.localeCompare(b.nombre, 'es', { sensitivity: 'base' }));
      save(); render();
    },
    delAl: (d) => {
      const g = grupoById(d.g); const a = g.alumnos.find((x) => x.id === d.id);
      if (!confirm(`¿Eliminar a ${a.nombre} y todas sus notas?`)) return;
      g.alumnos = g.alumnos.filter((x) => x.id !== d.id);
      S.pruebas.forEach((p) => delete p.notas[d.id]); save(); render();
    },
    addCrit: () => {
      const inp = $('#newCrit'); const code = inp.value.trim();
      if (!code) return;
      if (critByCode(code)) return toast('Ese criterio ya existe');
      S.criterios.push({ code, desc: '', peso: 1 }); save(); render();
    },
    delCrit: (d) => {
      const usedIn = S.pruebas.filter((p) => pruebaCrits(p).includes(d.code));
      if (usedIn.length && !confirm(`El criterio ${d.code} se usa en ${usedIn.length} prueba(s). Si lo eliminas, se quitará de sus preguntas. ¿Continuar?`)) return;
      S.criterios = S.criterios.filter((c) => c.code !== d.code);
      S.pruebas.forEach((p) => p.preguntas.forEach((q) => (q.criterios = (q.criterios || []).filter((c) => c !== d.code))));
      save(); render();
    },
    backup: () => {
      const name = `carnet-de-notes_${(S.curso || 'copia').replace(/[^\w\-áéíóúñÁÉÍÓÚÑ]+/g, '_')}_${today()}.json`;
      S.lastBackup = Date.now();
      save();
      download(name, JSON.stringify(S, null, 1), 'application/json');
      render();
    },
    reset: () => {
      if (!confirm('¿Borrar TODOS los datos de este dispositivo? Asegúrate de tener una copia de seguridad.')) return;
      if (!confirm('Última confirmación: se borrarán grupos, alumnos, pruebas y notas.')) return;
      S = defaultState(); save(); go('config');
    }
  };

  const changes = {
    pNombre: (el) => { curP().nombre = el.value.trim(); save(); render(); },
    pFecha: (el) => { curP().fecha = el.value; save(); render(); },
    pEval: (el) => { curP().eval = Number(el.value); save(); render(); },
    pPeso: (el) => {
      const v = parseNum(el.value);
      if (!(v > 0)) { toast('El peso debe ser un número mayor que 0'); el.value = fmtIn(curP().peso); return; }
      curP().peso = v; save();
    },
    pGrupo: (el) => {
      const p = curP(); const id = el.dataset.id;
      p.grupos = el.checked ? [...new Set([...p.grupos, id])] : p.grupos.filter((x) => x !== id);
      save(); render();
    },
    qNombre: (el) => { curP().preguntas.find((q) => q.id === el.dataset.id).nombre = el.value.trim(); save(); },
    qMax: (el) => {
      const q = curP().preguntas.find((x) => x.id === el.dataset.id);
      const v = parseNum(el.value);
      if (!(v > 0)) { toast('Los puntos deben ser un número mayor que 0'); el.value = fmtIn(q.max); return; }
      q.max = v; save(); render();
    },
    calPrueba: (el) => { ui.calPruebaId = el.value; render(); },
    gNombre: (el) => { if (el.value.trim()) { grupoById(el.dataset.id).nombre = el.value.trim(); save(); } },
    aNombre: (el) => {
      const a = grupoById(el.dataset.g).alumnos.find((x) => x.id === el.dataset.id);
      if (el.value.trim()) { a.nombre = el.value.trim(); save(); } else el.value = a.nombre;
    },
    cCode: (el) => {
      const old = el.dataset.code, nu = el.value.trim();
      if (!nu || nu === old) { el.value = old; return; }
      if (critByCode(nu)) { toast('Ese código ya existe'); el.value = old; return; }
      critByCode(old).code = nu;
      S.pruebas.forEach((p) => p.preguntas.forEach((q) => (q.criterios = (q.criterios || []).map((c) => (c === old ? nu : c)))));
      save(); render();
    },
    cDesc: (el) => { critByCode(el.dataset.code).desc = el.value.trim(); save(); },
    cPeso: (el) => {
      const c = critByCode(el.dataset.code); const v = parseNum(el.value);
      if (v == null || Number.isNaN(v) || v < 0) { toast('El peso debe ser un número (0 para no contarlo)'); el.value = fmtIn(c.peso); return; }
      c.peso = v; save();
    },
    finalMode: (el) => { S.settings.finalMode = el.value; save(); },
    boletin: (el) => { S.settings.boletin = el.value; save(); },
    evW: (el) => {
      const v = parseNum(el.value);
      if (v == null || Number.isNaN(v) || v < 0) { el.value = fmtIn(S.settings.evalWeights[el.dataset.ev]); return; }
      S.settings.evalWeights[el.dataset.ev] = v; save();
    },
    curso: (el) => { S.curso = el.value.trim(); save(); },
    importFile: (el) => onImportFile(el),
    importDef: () => renderImportPreview(),
    restore: (el) => {
      const f = el.files[0]; if (!f) return;
      const r = new FileReader();
      r.onload = () => {
        try {
          const data = JSON.parse(r.result);
          if (!data || !Array.isArray(data.criterios) || !Array.isArray(data.pruebas)) throw new Error('El archivo no es una copia de Carnet de notes.');
          const n = data.pruebas.length, ng = (data.grupos || []).length;
          if (!confirm(`Cargar la copia «${f.name}» (${ng} grupos, ${n} pruebas)? Sustituye los datos actuales de este dispositivo.`)) return;
          S = migrate(data); S.lastBackup = Date.now(); save(); render(); toast('Copia cargada');
        } catch (e) { alert('No se ha podido cargar: ' + e.message); }
      };
      r.readAsText(f);
      el.value = '';
    }
  };

  /* =========================================================
   * Exportar a Excel
   * ========================================================= */
  function exportXlsx() {
    if (!S.grupos.length) return toast('No hay datos que exportar');
    const sheets = [];
    const r2 = round2;
    S.grupos.forEach((g) => {
      EVALS.forEach((e) => {
        const res = g.alumnos.map((a) => ({ a, r: evalResult(a.id, g.id, e) }));
        const codes = sortedCrits().map((c) => c.code).filter((c) => res.some((x) => x.r.crits[c]));
        if (!codes.length) return;
        sheets.push({
          name: `${g.nombre} ${EVAL_SHORT[e]}`,
          widths: [28, ...codes.map(() => 7), 8, 9],
          rows: [['Alumno/a', ...codes, 'Nota', 'Boletín'],
            ...res.map(({ a, r }) => [a.nombre, ...codes.map((c) => r2(r.crits[c]?.nota)), r2(r.nota), boletin(r.nota)])]
        });
      });
      const res = g.alumnos.map((a) => ({ a, r: finalResult(a.id, g.id) }));
      const codes = sortedCrits().map((c) => c.code).filter((c) => res.some((x) => x.r.crits[c]));
      sheets.push({
        name: `${g.nombre} Final`,
        widths: [28, 8, 8, 8, ...codes.map(() => 7), 8, 9],
        rows: [['Alumno/a', '1ª Ev', '2ª Ev', '3ª Ev', ...codes, 'Final', 'Boletín'],
          ...res.map(({ a, r }) => [a.nombre, ...EVALS.map((e) => r2(r.evs[e].nota)), ...codes.map((c) => r2(r.crits[c]?.nota)), r2(r.nota), boletin(r.nota)])]
      });
    });
    // Hoja con las notas brutas de cada prueba
    const raw = [['Prueba', 'Evaluación', 'Fecha', 'Grupo', 'Alumno/a', 'Pregunta', 'Criterios', 'Puntos', 'Máximo', 'Nota prueba /10']];
    S.pruebas.forEach((p) => p.grupos.forEach((gid) => {
      const g = grupoById(gid); if (!g) return;
      g.alumnos.forEach((a) => {
        const n = p.notas[a.id]; if (!n) return;
        const tot = r2(notaPrueba(p, a.id)?.total);
        if (p.modo === 'global') raw.push([p.nombre, Number(p.eval), p.fecha, g.nombre, a.nombre, 'Nota global', pruebaCrits(p).join(' '), n.g, 10, tot]);
        else p.preguntas.forEach((q, i) => raw.push([p.nombre, Number(p.eval), p.fecha, g.nombre, a.nombre, q.nombre || `P${i + 1}`, (q.criterios || []).join(' '), (n.q || {})[q.id] ?? 0, Number(q.max), tot]));
      });
    }));
    if (raw.length > 1) sheets.push({ name: 'Notas por prueba', widths: [24, 10, 11, 8, 28, 14, 12, 8, 8, 12], rows: raw });
    const bytes = XLSX.build(sheets);
    download(`notas_${(S.curso || 'curso').replace(/[^\w\-]+/g, '_')}_${today()}.xlsx`, bytes, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  }

  /* =========================================================
   * Importar alumnos desde plantilla
   * ========================================================= */
  let importPreview = null;

  function openImport() {
    importPreview = null;
    openModal(`<header><h2>Importar alumnos</h2><button class="btn ghost" data-act="closeModal">✕</button></header>
      <ol class="steps">
        <li><b>Descarga la plantilla</b> y rellénala: una fila por alumno, con su grupo (p. ej. «4º A») y su nombre.
          <div style="margin-top:6px"><button class="btn sm" data-act="dlTemplate">⬇ Descargar plantilla Excel</button></div></li>
        <li><b>Sube la plantilla rellena</b> (.xlsx o .csv).
          <div style="margin-top:6px"><label class="btn sm primary">Elegir archivo…<input type="file" accept=".xlsx,.csv,.txt,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv" data-ch="importFile" hidden></label></div></li>
      </ol>
      <div id="import-preview"></div>`);
  }

  function dlTemplate() {
    const rows = [['Grupo', 'Alumno/a']];
    S.grupos.forEach((g) => g.alumnos.length || rows.push([g.nombre, '']));
    const bytes = XLSX.build([
      { name: 'Alumnos', widths: [12, 40], rows },
      { name: 'Instrucciones', widths: [100], rows: [
        ['Cómo rellenar la plantilla'],
        ['· Una fila por alumno. Columna A: grupo (p. ej. 4º A). Columna B: nombre (p. ej. García López, Ana).'],
        ['· Puedes copiar y pegar las listas desde Séneca o desde otro Excel.'],
        ['· Si un grupo no existe en la app, se creará automáticamente.'],
        ['· Los alumnos que ya estén en su grupo con el mismo nombre no se duplican.'],
        ['· No cambies el nombre de las columnas de la hoja «Alumnos».']
      ] }
    ]);
    download('plantilla_alumnos.xlsx', bytes, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  }

  function parseCsv(text) {
    const lines = text.replace(/^﻿/, '').split(/\r?\n/).filter((l) => l.trim());
    const sep = lines[0] && (lines[0].includes(';') ? ';' : lines[0].includes('\t') ? '\t' : ',');
    return lines.map((l) => {
      const out = []; let cur = '', q = false;
      for (let i = 0; i < l.length; i++) {
        const ch = l[i];
        if (q) { if (ch === '"' && l[i + 1] === '"') { cur += '"'; i++; } else if (ch === '"') q = false; else cur += ch; }
        else if (ch === '"') q = true;
        else if (ch === sep) { out.push(cur); cur = ''; }
        else cur += ch;
      }
      out.push(cur);
      return out;
    });
  }

  // Convierte filas en [{grupo, nombre}] detectando las columnas por su cabecera.
  function rowsToAlumnos(rows) {
    const norm = (v) => String(v == null ? '' : v).trim();
    const low = (v) => norm(v).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
    let hi = rows.findIndex((r) => r && r.some((c) => /grupo|alumno|nombre|apellido/.test(low(c))));
    let cG = 0, cN = 1, cA = null;
    if (hi >= 0) {
      const h = rows[hi].map(low);
      const f = (re) => h.findIndex((x) => re.test(x));
      const g = f(/grupo|curso|clase/), al = f(/alumno/), ap = f(/apellido/), no = f(/^nombre$/);
      cG = g;
      if (al >= 0) cN = al;
      else if (ap >= 0 && no >= 0) { cA = ap; cN = no; }
      else if (ap >= 0) cN = ap;
      else if (no >= 0) cN = no;
      else cN = h.findIndex((_, i) => i !== g);
    } else hi = -1;
    const out = [];
    rows.slice(hi + 1).forEach((r) => {
      if (!r) return;
      let nombre = norm(r[cN]);
      if (cA != null && norm(r[cA])) nombre = nombre ? `${norm(r[cA])}, ${nombre}` : norm(r[cA]);
      if (!nombre) return;
      out.push({ grupo: cG >= 0 ? norm(r[cG]) : '', nombre: nombre.replace(/\s+/g, ' ') });
    });
    return out;
  }

  async function onImportFile(el) {
    const f = el.files[0]; el.value = '';
    if (!f) return;
    const box = $('#import-preview');
    try {
      const rows = /\.xlsx$/i.test(f.name) ? await XLSX.read(await f.arrayBuffer()) : parseCsv(await f.text());
      const list = rowsToAlumnos(rows);
      if (!list.length) throw new Error('No he encontrado alumnos en el archivo. Revisa que la columna B tenga los nombres.');
      importPreview = list;
      renderImportPreview();
    } catch (e) {
      box.innerHTML = `<p class="hint" style="background:var(--rouge-soft);color:var(--rouge)">${esc(e.message)}</p>`;
    }
  }

  function planImport(list, defGroup) {
    const plan = new Map(); // nombre grupo -> {existing, add:[], dup:0}
    const key = (s) => s.toLowerCase().replace(/\s+/g, ' ').trim();
    list.forEach(({ grupo, nombre }) => {
      const gname = grupo || defGroup;
      if (!gname) return;
      const k = key(gname);
      if (!plan.has(k)) {
        const ex = S.grupos.find((g) => key(g.nombre) === k);
        plan.set(k, { nombre: ex ? ex.nombre : gname, existing: ex || null, add: [], dup: 0, seen: new Set(ex ? ex.alumnos.map((a) => key(a.nombre)) : []) });
      }
      const p = plan.get(k);
      if (p.seen.has(key(nombre))) p.dup++;
      else { p.seen.add(key(nombre)); p.add.push(nombre); }
    });
    return [...plan.values()];
  }

  function renderImportPreview() {
    const list = importPreview;
    const sinGrupo = list.filter((x) => !x.grupo).length;
    const defSel = $('#import-def')?.value || (S.grupos[0]?.nombre ?? '');
    const plan = planImport(list, sinGrupo ? defSel : '');
    const total = plan.reduce((s, p) => s + p.add.length, 0);
    $('#import-preview').innerHTML = `<div class="card" style="box-shadow:none;border:1px solid var(--line);margin:14px 0 0">
      <h3>Vista previa</h3>
      ${sinGrupo ? `<p class="small" style="color:var(--ambre)">${sinGrupo} alumno(s) sin grupo. Se añadirán a:
        <select id="import-def" data-ch="importDef">${S.grupos.map((g) => `<option ${g.nombre === defSel ? 'selected' : ''}>${esc(g.nombre)}</option>`).join('')}<option value="" ${defSel ? '' : 'selected'}>(no importarlos)</option></select></p>` : ''}
      <ul class="small" style="padding-left:18px">${plan.map((p) => `<li><b>${esc(p.nombre)}</b>${p.existing ? '' : ' <span class="pill">grupo nuevo</span>'}: ${p.add.length} alumno(s) nuevos${p.dup ? ` · ${p.dup} ya estaban (se omiten)` : ''}
        ${p.add.length ? `<div class="muted">${p.add.slice(0, 4).map(esc).join(' · ')}${p.add.length > 4 ? ' …' : ''}</div>` : ''}</li>`).join('')}</ul>
      <div class="row" style="justify-content:flex-end"><button class="btn primary" data-act="doImport" ${total ? '' : 'disabled'}>Importar ${total} alumno(s)</button></div>
    </div>`;
  }

  function doImport() {
    if (!importPreview) return;
    const sinGrupo = importPreview.some((x) => !x.grupo);
    const plan = planImport(importPreview, sinGrupo ? ($('#import-def')?.value || '') : '');
    let n = 0;
    plan.forEach((p) => {
      let g = p.existing;
      if (!g) { g = { id: uid(), nombre: p.nombre, alumnos: [] }; S.grupos.push(g); }
      p.add.forEach((nombre) => { g.alumnos.push({ id: uid(), nombre }); n++; });
    });
    save(); closeModal(); render();
    toast(`${n} alumno(s) importados`);
  }

  /* =========================================================
   * Modal
   * ========================================================= */
  function openModal(html) {
    const m = $('#modal');
    m.innerHTML = `<div class="box">${html}</div>`;
    m.hidden = false;
  }
  function closeModal() { const m = $('#modal'); m.hidden = true; m.innerHTML = ''; }

  /* =========================================================
   * Datos de ejemplo
   * ========================================================= */
  function demoState() {
    const s = defaultState();
    s.curso = 'Ejemplo 4º ESO';
    const nombres = [
      ['Álvarez Ruiz, Lucía', 'Benítez Mora, Hugo', 'Castro Gil, Martina', 'Díaz Prieto, Leo', 'Escobar Vela, Sofía', 'Fernández Ortega, Mateo', 'García Soto, Valeria', 'Herrera León, Pablo'],
      ['Iglesias Rey, Carmen', 'Jiménez Paz, Daniel', 'López Arias, Julia', 'Márquez Sanz, Álex', 'Navarro Cruz, Paula', 'Ortiz Vidal, Marcos', 'Pérez Lara, Noa']
    ];
    s.grupos = ['4º A', '4º B'].map((n, i) => ({ id: uid(), nombre: n, alumnos: nombres[i].map((x) => ({ id: uid(), nombre: x })) }));
    const all = s.grupos.map((g) => g.id);
    let seed = 7;
    const rnd = () => ((seed = (seed * 9301 + 49297) % 233280) / 233280);
    const mk = (nombre, ev, fecha, qs, modo = 'preguntas') => {
      const p = { id: uid(), nombre, eval: ev, fecha, grupos: all, peso: 1, modo, notas: {},
        preguntas: qs.map(([n, max, cs]) => ({ id: uid(), nombre: n, max, criterios: cs })) };
      s.grupos.forEach((g) => g.alumnos.forEach((a, k) => {
        if (rnd() < 0.05) return; // alguna ausencia
        const nivel = 0.35 + ((k * 37) % 60) / 100;
        if (modo === 'global') p.notas[a.id] = { q: {}, g: Math.round(Math.min(10, Math.max(0, nivel * 10 + (rnd() - 0.5) * 3)) * 2) / 2 };
        else {
          const q = {};
          p.preguntas.forEach((pr) => { q[pr.id] = Math.round(Math.min(1, Math.max(0, nivel + (rnd() - 0.5) * 0.5)) * pr.max * 4) / 4; });
          p.notas[a.id] = { q };
        }
      }));
      return p;
    };
    s.pruebas = [
      mk('Compréhension orale U1', 1, '2026-10-06', [['Document 1', 3, ['1.1']], ['Document 2', 3, ['1.1', '1.2']], ['Questions', 4, ['1.2']]]),
      mk('Examen unidades 1-2', 1, '2026-11-17', [['Lecture', 2.5, ['1.3']], ['Vocabulaire', 2, ['2.1']], ['Grammaire', 3, ['2.2']], ['Expression écrite', 2.5, ['2.3', '3.1']]]),
      mk('Exposé oral', 1, '2026-12-01', [['Exposé', 10, ['2.1', '3.1', '5.1']]], 'global'),
      mk('Examen unidad 3', 2, '2027-02-02', [['Écoute', 3, ['1.1']], ['Grammaire', 3, ['2.2']], ['Rédaction', 4, ['2.3', '4.1']]])
    ];
    return s;
  }

  /* =========================================================
   * Eventos
   * ========================================================= */
  document.addEventListener('click', (e) => {
    const tab = e.target.closest('#tabs button');
    if (tab) return go(tab.dataset.tab);
    const el = e.target.closest('[data-act]');
    if (el && actions[el.dataset.act]) { e.preventDefault(); actions[el.dataset.act](el.dataset); return; }
    if (e.target.id === 'modal') closeModal();
  });
  document.addEventListener('change', (e) => {
    const el = e.target;
    if (el.matches('#calgrid input')) return onGradeInput(el);
    const fn = el.dataset && changes[el.dataset.ch];
    if (fn) fn(el);
  });
  document.addEventListener('input', (e) => {
    // feedback inmediato en la tabla de notas
    if (e.target.matches('#calgrid input')) {
      const v = parseNum(e.target.value), max = Number(e.target.dataset.max);
      e.target.classList.toggle('bad', Number.isNaN(v) || (v != null && (v < 0 || v > max)));
    }
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !$('#modal').hidden) return closeModal();
    gridKey(e);
  });
  document.addEventListener('focusin', (e) => {
    if (e.target.matches('#calgrid input')) e.target.select();
  });

  // Si otra pestaña cambia los datos, recargarlos
  window.addEventListener('storage', (e) => {
    if (e.key === KEY && e.newValue) { S = migrate(JSON.parse(e.newValue)); render(); }
  });

  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});

  render();

  // Exponer para pruebas/depuración
  window.Carnet = { get state() { return S; }, evalResult, finalResult, notaPrueba, exportXlsx, demoState };
})();
