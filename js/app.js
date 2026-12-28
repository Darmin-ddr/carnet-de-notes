/* Carnet de notes — evaluación por criterios (LOMLOE)
 * Todo el estado vive en localStorage del dispositivo. Nada se envía a ningún servidor. */
(function () {
  'use strict';

  const KEY = 'carnet-de-notes:v1';
  const EVALS = [1, 2, 3];
  const EVAL_NAME = { 1: '1ª evaluación', 2: '2ª evaluación', 3: '3ª evaluación', F: 'Final' };
  const EVAL_SHORT = { 1: '1ª Ev', 2: '2ª Ev', 3: '3ª Ev', F: 'Final' };
  const CURRICULOS = self.CURRICULOS || [];

  // Conjuntos de criterios oficiales (copia editable: pesos y concreciones)
  function marcosOficiales() {
    return CURRICULOS.map((c) => ({
      id: c.id, nombre: c.nombre, region: c.region, cursos: c.cursos, oficial: true,
      calc: Object.assign(calcNorm(), { terminos: esESO(c) }),
      comps: JSON.parse(JSON.stringify(c.comps || {})),
      criterios: c.criterios.map((x) => ({ code: x.code, desc: x.desc, peso: 1 }))
    }));
  }

  /* =========================================================
   * Estado
   * ========================================================= */
  function defaultState() {
    return {
      version: 2,
      curso: '',
      settings: { finalMode: 'media', evalWeights: { 1: 1, 2: 1, 3: 1 }, redondeo: redondeoInicial('redondear'), arrastre: 'exacta', autolock: 15 },
      marcos: marcosOficiales(),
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
      const data = JSON.parse(raw);
      if (Cifrado.esSobre(data)) return null; // cifrados: se abren en la pantalla de desbloqueo
      return migrate(data);
    } catch (e) {
      console.error(e);
      return null;
    }
  }

  // Datos cifrados guardados en el dispositivo (o null si no hay contraseña)
  function sobreGuardado() {
    try {
      const raw = localStorage.getItem(KEY);
      if (!raw) return null;
      const o = JSON.parse(raw);
      return Cifrado.esSobre(o) ? o : null;
    } catch (e) { return null; }
  }

  function migrate(s) {
    const d = defaultState();
    s.settings = Object.assign({}, d.settings, s.settings || {});
    s.settings.evalWeights = Object.assign({}, d.settings.evalWeights, s.settings.evalWeights || {});
    // Antes había una sola regla (redondear/truncar) para todo: pasa a todas las evaluaciones y a la final
    if (!s.settings.redondeo || !s.settings.redondeo.ev) s.settings.redondeo = redondeoInicial(s.settings.boletin === 'truncar' ? 'truncar' : 'redondear');
    delete s.settings.boletin;
    if (s.settings.arrastre !== 'boletin') s.settings.arrastre = 'exacta';
    s.grupos = s.grupos || [];
    s.pruebas = s.pruebas || [];
    if (!Array.isArray(s.marcos)) {
      s.marcos = marcosOficiales();
      // Versión 1: una sola lista de criterios -> conjunto propio usado por todos los grupos
      if (Array.isArray(s.criterios)) {
        const propio = { id: 'propio-' + Date.now().toString(36), nombre: 'Criterios propios', oficial: false, comps: {}, criterios: s.criterios };
        s.marcos.push(propio);
        s.grupos.forEach((g) => (g.marcoId = propio.id));
      }
      delete s.criterios;
    }
    // Añadir conjuntos oficiales nuevos que hayan aparecido en una actualización
    marcosOficiales().forEach((m) => { if (!s.marcos.some((x) => x.id === m.id)) s.marcos.push(m); });
    // Cómo se calcula cada materia (1.4.0): por defecto, como antes (criterios con peso relativo)
    // 1.6.0: ya no hay materias «por pruebas». Pasan a criterios y el % de cada prueba se
    // conserva como su peso (la intención del profesor: cuánto cuenta frente a las demás).
    const marcoIdDe = (p) => (s.grupos.find((g) => p.grupos && p.grupos.includes(g.id)) || {}).marcoId;
    s.marcos.forEach((m) => {
      if (!m.calc || m.calc.base !== 'pruebas') return;
      s.pruebas.forEach((p) => { if (marcoIdDe(p) === m.id && Number(p.pct) > 0) p.peso = Number(p.pct); });
    });
    s.pruebas.forEach((p) => delete p.pct);
    // 1.7.0: el peso de cada criterio ya no se edita; si alguien tenía pesos distintos de 1, el reparto
    // automático los sigue respetando (pesoAntiguo), así que la actualización no cambia ninguna nota.
    s.marcos.forEach((m) => {
      const t = m.calc && m.calc.terminos;
      m.calc = calcNorm(m.calc);
      if (t == null) m.calc.terminos = esESO(m); // 1.5.0: términos por defecto en ESO
    });
    // Textos oficiales corregidos: se actualizan solo si el usuario no los había concretado
    const anteriores = self.CURRICULOS_ANTERIORES || {};
    s.marcos.forEach((m) => {
      const viejos = m.oficial && anteriores[m.id];
      const of = viejos && CURRICULOS.find((c) => c.id === m.id);
      if (!of) return;
      (m.criterios || []).forEach((c) => {
        const nuevo = of.criterios.find((x) => x.code === c.code);
        if (nuevo && (viejos[c.code] || []).includes(c.desc)) c.desc = nuevo.desc;
      });
    });
    s.grupos.forEach((g) => { g.alumnos = g.alumnos || []; if (!s.marcos.some((m) => m.id === g.marcoId)) g.marcoId = guessMarco(g.nombre, s.marcos); });
    s.pruebas.forEach((p) => { p.notas = p.notas || {}; p.preguntas = p.preguntas || []; p.grupos = p.grupos || []; if (p.peso == null) p.peso = 1; if (!(p.sobre > 0)) p.sobre = 10; });
    s.version = 2;
    return s;
  }

  // Deduce el conjunto de criterios a partir del nombre del grupo ("4º A" -> 3º y 4º ESO)
  function guessMarco(nombre, marcos) {
    marcos = marcos || S.marcos;
    const m = /([1-4])\s*[ºo°]?/.exec(String(nombre || ''));
    if (m) {
      const hit = marcos.find((x) => (x.cursos || []).includes(m[1]));
      if (hit) return hit.id;
    }
    return (marcos[marcos.length - 1] || {}).id || null;
  }

  // S: datos en memoria (null mientras la app está bloqueada).
  // CLAVE: clave de cifrado en memoria mientras está desbloqueada (null si no hay contraseña).
  let S = null;
  let CLAVE = null;
  let claveGen = 0;            // cambia al activar, cambiar o quitar la contraseña
  let escrituras = Promise.resolve();

  function save() {
    if (!S) return;
    S.updated = Date.now();
    const json = JSON.stringify(S);
    if (CLAVE) {
      // Guardado cifrado (asíncrono, en orden). Si la contraseña cambia mientras tanto, se descarta.
      const clave = CLAVE, gen = claveGen;
      escrituras = escrituras
        .then(() => Cifrado.cifrar(clave, json))
        .then((sobre) => { if (gen === claveGen) localStorage.setItem(KEY, JSON.stringify(sobre)); })
        .catch((e) => alert('No se han podido guardar los cambios en este dispositivo: ' + e.message));
    } else {
      try {
        localStorage.setItem(KEY, json);
      } catch (e) {
        alert('No se han podido guardar los cambios en este dispositivo: ' + e.message);
      }
    }
    renderBackupBadge();
  }

  const ui = {
    tab: localStorage.getItem(KEY + ':tab') || 'pruebas',
    pruebaId: null,
    pruebasMarcoId: null,
    pruebasEval: 1,
    calPruebaId: null,
    calGrupoId: null,
    resGrupoId: null,
    resEval: 1,
    cfgMarcoId: null,
    cfgTab: localStorage.getItem(KEY + ':cfgTab') || 'grupos',
    cfgGrupoId: null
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
  const grupoById = (id) => S.grupos.find((g) => g.id === id);
  const pruebaById = (id) => S.pruebas.find((p) => p.id === id);
  const marcoById = (id) => S.marcos.find((m) => m.id === id);
  const marcoDeGrupo = (g) => (g && marcoById(g.marcoId)) || S.marcos[0];
  // El conjunto de criterios de una prueba es el de sus grupos (todos comparten el mismo)
  function marcoDePrueba(p) {
    const g = p.grupos.map(grupoById).find(Boolean);
    return g ? marcoDeGrupo(g) : null;
  }
  const sortedCrits = (m) => (m ? [...m.criterios].sort((a, b) => cmpCode(a.code, b.code)) : []);
  const critByCode = (m, code) => (m ? m.criterios.find((c) => c.code === code) : null);
  const compName = (m, n) => (m && m.comps && m.comps[n] ? m.comps[n].nombre : '');
  const marcoCorto = (m) => (m ? m.nombre.replace(/^.*·\s*/, '') : '');
  // Marca de observaciones junto al nombre del alumno (el texto, al pasar el ratón o al pulsar en la ficha)
  const marcaObs = (a) => (a && a.obs ? ` <span class="obsmark" title="${esc(a.obs)}" aria-label="Tiene observaciones">📝</span>` : '');

  /* Cómo se calcula la nota de la evaluación en cada materia (m.calc): siempre a partir de
   * los criterios (LOMLOE). Cada criterio cuenta su porcentaje en cada evaluación:
   *   - si en esa evaluación no se ha escrito ninguno (pctCrit[ev] vacío), a partes iguales;
   *   - si se han escrito, los escritos, que tienen que estar todos y sumar 100 %
   *     (si no, la evaluación no se calcula).
   * El valor de cada prueba no se fija: sale de sus criterios (ver pesoRealPruebas). */
  function calcNorm(c) {
    c = c || {};
    const pct = c.pctCrit || {};
    return {
      pctCrit: { 1: pct[1] || {}, 2: pct[2] || {}, 3: pct[3] || {} },
      terminos: c.terminos === true // IN/SU/BI/NT/SB junto al boletín
    };
  }
  // Materia de ESO (sus cursos no son de Bachillerato): por defecto, con términos
  const esESO = (m) => !!(m && (m.cursos || []).length && !(m.cursos || []).some((c) => /B$/.test(c)));
  const calcDe = (m) => (m && m.calc) || calcNorm();
  // ¿Esta evaluación tiene porcentajes escritos? (si no, reparto a partes iguales)
  const pctManual = (m, ev) => Object.values(calcDe(m).pctCrit[ev] || {}).some(tienePct);
  const tienePct = (v) => v != null && v !== '' && !Number.isNaN(Number(v));
  const SUMA_TOL = 0.1; // 33,33 + 33,33 + 33,33 = 99,99 se da por bueno
  const sumaOk = (s) => Math.abs(s - 100) < SUMA_TOL;
  const fmtPct = (v) => `${fmtIn(round2(Number(v)))} %`;

  // Pruebas de una materia en una evaluación
  const pruebasMarcoEval = (m, ev) => S.pruebas.filter((p) => Number(p.eval) === ev && marcoDePrueba(p) === m);
  // Criterios que se evalúan en una evaluación (en cualquier grupo de la materia)
  function critsMarcoEval(m, ev) {
    const set = new Set();
    pruebasMarcoEval(m, ev).forEach((p) => pruebaCrits(p).forEach((c) => set.add(c)));
    return [...set].sort(cmpCode);
  }
  // Grupos de una materia que hacen exactamente las mismas pruebas en una evaluación
  // (el peso real de cada prueba se calcula para cada conjunto).
  function conjuntosPruebas(m, ev) {
    const out = {};
    S.grupos.filter((g) => marcoDeGrupo(g) === m).sort((a, b) => a.nombre.localeCompare(b.nombre, 'es', { numeric: true })).forEach((g) => {
      const ps = pruebasDe(g.id, ev).sort((a, b) => (a.fecha || '').localeCompare(b.fecha || ''));
      if (!ps.length) return;
      const k = ps.map((p) => p.id).join('|');
      (out[k] = out[k] || { grupos: [], pruebas: ps }).grupos.push(g);
    });
    return Object.values(out);
  }

  // ¿Se puede calcular la evaluación? null si sí; si no, { texto } con el motivo.
  function bloqueoEval(m, grupoId, ev) {
    const lista = (xs) => xs.length === 1 ? xs[0] : `${xs.slice(0, -1).join(', ')} y ${xs[xs.length - 1]}`;
    // Una prueba con notas pero sin ningún criterio: sus notas no contarían en ningún sitio
    const g = grupoById(grupoId);
    const sinCrit = pruebasDe(grupoId, ev).filter((p) => !pruebaCrits(p).length && g && g.alumnos.some((a) => p.notas[a.id]))
      .map((p) => `«${esc(p.nombre || 'Prueba')}»`);
    if (sinCrit.length) return { texto: `${sinCrit.length === 1 ? 'La prueba' : 'Las pruebas'} ${lista(sinCrit)} ${sinCrit.length === 1 ? 'tiene' : 'tienen'} notas pero ningún criterio, así que no contarían.`, sinCriterios: true };
    if (pctManual(m, ev)) {
      const codes = critsMarcoEval(m, ev);
      if (!codes.length) return null;
      const pct = calcDe(m).pctCrit[ev];
      const sin = codes.filter((c) => !tienePct(pct[c]));
      if (sin.length) return { texto: `${sin.length === 1 ? 'El criterio' : 'Los criterios'} ${lista(sin.map((c) => `<b>${esc(c)}</b>`))} ${sin.length === 1 ? 'no tiene' : 'no tienen'} porcentaje en la ${EVAL_NAME[ev]}.` };
      const s = codes.reduce((t, c) => t + Number(pct[c]), 0);
      if (!sumaOk(s)) return { texto: `Los porcentajes de los criterios de la ${EVAL_NAME[ev]} suman <b>${fmtPct(s)}</b>, no 100 %.` };
    }
    return null;
  }

  // Reparte 100 % a partes iguales entre n elementos (el último absorbe el redondeo)
  function repartoIgual(n) {
    const base = Math.floor((100 / n) * 100) / 100;
    return Array.from({ length: n }, (_, i) => (i === n - 1 ? round2(100 - base * (n - 1)) : base));
  }
  // Escala unos porcentajes para que sumen 100 (mismas proporciones)
  function repartoProporcional(vals) {
    const s = vals.reduce((t, v) => t + (Number(v) || 0), 0);
    if (!(s > 0)) return repartoIgual(vals.length);
    const out = vals.map((v) => Math.round(((Number(v) || 0) * 100 / s) * 100) / 100);
    const i = out.reduce((bi, v, j) => (v > out[bi] ? j : bi), 0);
    out[i] = round2(out[i] + 100 - out.reduce((t, v) => t + v, 0));
    return out;
  }

  /* Nota del boletín (entera). Cada evaluación y la final tienen su regla:
   *   redondear: desde ,50 sube · academico: desde ,75 sube · truncar: siempre baja
   *   arriba: cualquier decimal sube · personal: desde el umbral elegido (0,01-0,99) sube
   * Se aplica a la nota con 2 decimales, la que se ve en pantalla (6,749 se ve 6,75). */
  const MODOS_RED = [
    ['redondear', 'Redondear (desde ,50)'],
    ['academico', 'Académico (desde ,75)'],
    ['truncar', 'Truncar (siempre hacia abajo)'],
    ['arriba', 'Siempre hacia arriba'],
    ['personal', 'Personalizado…']
  ];
  const UMBRAL = { redondear: 0.5, academico: 0.75 };
  function redondeoInicial(modo) {
    const r = () => ({ modo, umbral: 0.5 });
    return { misma: true, ev: { 1: r(), 2: r(), 3: r() }, final: r() };
  }
  // Regla de una evaluación (1, 2, 3) o de la final ('F')
  function reglaDe(ev) {
    const rd = S.settings.redondeo;
    if (ev === 'F') return rd.final;
    return rd.ev[rd.misma ? 1 : ev] || rd.ev[1];
  }
  function aplicarRegla(n, regla) {
    if (n == null) return null;
    const v = Math.round(n * 100) / 100;
    const ent = Math.floor(v + 1e-9);
    const dec = Math.round((v - ent) * 100) / 100;
    let out;
    if (regla.modo === 'truncar') out = ent;
    else if (regla.modo === 'arriba') out = dec > 0 ? ent + 1 : ent;
    else {
      const u = regla.modo === 'personal' ? Number(regla.umbral) : UMBRAL[regla.modo] ?? 0.5;
      out = dec + 1e-9 >= u ? ent + 1 : ent;
    }
    return Math.min(10, Math.max(1, out));
  }
  const boletin = (n, ev) => aplicarRegla(n, reglaDe(ev));

  /* Ajuste manual del boletín de un alumno (a.ajustes[ev] = { nota, motivo }, ev 1-3 o 'F'):
   * manda sobre el calculado mientras haya nota que redondear. */
  const ajusteDe = (a, ev) => (a && a.ajustes && a.ajustes[ev]) || null;
  function boletinDe(a, n, ev) {
    if (n == null) return null;
    const aj = ajusteDe(a, ev);
    return aj ? aj.nota : boletin(n, ev);
  }
  // Término de la calificación (RD 217/2022, art. 31.2): IN 1-4 · SU 5 · BI 6 · NT 7-8 · SB 9-10
  function termino(b) {
    if (b == null) return '';
    if (b < 5) return 'IN';
    if (b < 6) return 'SU';
    if (b < 7) return 'BI';
    if (b < 9) return 'NT';
    return 'SB';
  }
  const TERMINO_LARGO = { IN: 'Insuficiente', SU: 'Suficiente', BI: 'Bien', NT: 'Notable', SB: 'Sobresaliente' };
  const conTerminos = (m) => !!(m && m.calc && m.calc.terminos);
  const bolTxt = (b, m) => (b == null ? '' : conTerminos(m) ? `${b} ${termino(b)}` : String(b));
  // Celda del boletín en Resultados (marcada si está ajustada a mano)
  function tdBoletin(a, n, ev, marco, d) {
    if (n == null) return '<td class="tot"></td>';
    const aj = ajusteDe(a, ev);
    const titulo = aj ? `Ajustado a mano (calculado: ${boletin(n, ev)})${aj.motivo ? ': ' + aj.motivo : ''}` : '';
    return `<td class="tot${aj ? ' ajustado' : ''}"${aj ? ` title="${esc(titulo)}"` : ''}>${nbtn(bolTxt(boletinDe(a, n, ev), marco) + (aj ? ' ✎' : ''), d)}</td>`;
  }
  const umbralTxt = (u) => String(Math.round(Number(u) * 100)).padStart(2, '0');
  function nombreRegla(regla) {
    if (regla.modo === 'personal') return `Personalizado (desde 0,${umbralTxt(regla.umbral)})`;
    return (MODOS_RED.find(([k]) => k === regla.modo) || MODOS_RED[0])[1];
  }
  function ejemploRegla(regla) {
    const ej = (x) => `${fmt(x)} → ${aplicarRegla(x, regla)}`;
    if (regla.modo === 'truncar') return `${ej(6.5)} · ${ej(6.99)}`;
    if (regla.modo === 'arriba') return `${ej(6.01)} · ${ej(7)}`;
    const u = regla.modo === 'personal' ? Number(regla.umbral) : UMBRAL[regla.modo] ?? 0.5;
    return `${ej(6 + u - 0.01)} · ${ej(6 + u)}`;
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
   *   - Nota global: la nota global (sobre la escala de la prueba, p. ej. /10
   *     o /20) se pasa a /10 y se aplica a todos los criterios de la prueba.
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
      const g10 = (n.g / (Number(p.sobre) || 10)) * 10;
      const out = { total: g10, crits: {} };
      crits.forEach((c) => (out.crits[c] = g10));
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

  // Peso de una prueba al promediar un criterio
  const pesoPruebaEn = (p) => (Number(p.peso) > 0 ? Number(p.peso) : 1);

  // Resultado de un alumno sobre un conjunto de pruebas.
  // ev: evaluación (1-3) o null para todo el curso; decide qué porcentajes de criterio se usan.
  function resultFromPruebas(alumnoId, pruebas, marco, ev = null) {
    const acc = {}; // code -> {sum, w, src:[]}
    pruebas.forEach((p) => {
      const r = notaPrueba(p, alumnoId);
      if (!r) return;
      const w = pesoPruebaEn(p);
      if (!(w > 0)) return;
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
    return { crits, nota: notaFromCrits(crits, marco, ev) };
  }

  /* Peso real de cada prueba en la nota de la evaluación (en %), tal como sale de los criterios:
   * cada criterio aporta su porcentaje y lo reparte entre las pruebas que lo evalúan según el peso
   * de cada prueba. Supone que el alumno tiene nota en todo; una prueba sin criterios no cuenta.
   * pruebas: las de un conjunto de grupos en una evaluación. Devuelve Map(prueba -> %). */
  function pesoRealPruebas(pruebas, marco, ev) {
    const porCrit = {};
    pruebas.forEach((p) => pruebaCrits(p).forEach((c) => (porCrit[c] = porCrit[c] || []).push(p)));
    const pesos = Object.fromEntries(Object.keys(porCrit).map((c) => [c, Math.max(0, pesoCritEn(marco, c, ev) || 0)]));
    const W = Object.values(pesos).reduce((t, w) => t + w, 0);
    const out = new Map(pruebas.map((p) => [p, 0]));
    if (!(W > 0)) return out;
    Object.entries(porCrit).forEach(([c, ps]) => {
      const sv = ps.reduce((t, p) => t + pesoPruebaEn(p), 0);
      ps.forEach((p) => out.set(p, out.get(p) + (pesos[c] / W) * (pesoPruebaEn(p) / sv) * 100));
    });
    return out;
  }

  // Peso de un criterio guardado por versiones anteriores (antes se editaba; por defecto 1)
  function pesoAntiguo(marco, code) {
    const w = Number(critByCode(marco, code)?.peso);
    return w >= 0 ? w : 1;
  }
  const hayPesosAntiguos = (marco, codes) => codes.some((c) => pesoAntiguo(marco, c) !== 1);
  // Porcentaje de un criterio en una evaluación (ev 1-3): el escrito o, sin escribir, el reparto
  // automático entre los criterios que se evalúan en ella (a partes iguales, o según los pesos
  // antiguos si los había). En todo el curso (ev null, evaluación continua): si no se ha escrito
  // ningún porcentaje, como siempre (todos los criterios del curso por igual, o por su peso antiguo);
  // si se ha escrito alguno, su porcentaje en cada evaluación por el peso de esa evaluación.
  function pesoCritEn(marco, code, ev) {
    if (ev == null) {
      if (!EVALS.some((e) => pctManual(marco, e))) return pesoAntiguo(marco, code);
      return EVALS.reduce((t, e) => t + pesoCritEn(marco, code, e) * (Number(S.settings.evalWeights[e]) || 0), 0);
    }
    if (pctManual(marco, ev)) return Number(calcDe(marco).pctCrit[ev][code]) || 0;
    const codes = critsMarcoEval(marco, ev);
    if (!codes.includes(code)) return 0;
    const tot = codes.reduce((t, c) => t + pesoAntiguo(marco, c), 0);
    return tot > 0 ? (pesoAntiguo(marco, code) * 100) / tot : 100 / codes.length;
  }

  function notaFromCrits(crits, marco, ev = null) {
    let sum = 0, w = 0;
    Object.entries(crits).forEach(([c, v]) => {
      if (v.nota == null) return;
      const peso = pesoCritEn(marco, c, ev);
      if (!(peso > 0)) return;
      sum += v.nota * peso;
      w += peso;
    });
    return w > 0 ? sum / w : null;
  }

  const pruebasDe = (grupoId, ev) => S.pruebas.filter((p) => p.grupos.includes(grupoId) && (ev == null || Number(p.eval) === ev));

  // Resultado de una evaluación. Si los porcentajes no cuadran, no hay nota: { bloqueo }
  function evalResult(alumnoId, grupoId, ev) {
    const marco = marcoDeGrupo(grupoById(grupoId));
    const r = resultFromPruebas(alumnoId, pruebasDe(grupoId, ev), marco, ev);
    const bloqueo = bloqueoEval(marco, grupoId, ev);
    if (bloqueo) { r.nota = null; r.bloqueo = bloqueo; }
    return r;
  }

  const continuaEn = () => S.settings.finalMode === 'continua';

  function finalResult(alumnoId, grupoId) {
    const marco = marcoDeGrupo(grupoById(grupoId));
    const alumno = grupoById(grupoId)?.alumnos.find((x) => x.id === alumnoId);
    const evs = {};
    EVALS.forEach((e) => (evs[e] = evalResult(alumnoId, grupoId, e)));
    const bloqueadas = EVALS.filter((e) => evs[e].bloqueo);
    if (bloqueadas.length) {
      const all = resultFromPruebas(alumnoId, pruebasDe(grupoId, null), marco);
      return { evs, crits: all.crits, nota: null, bloqueo: { evs: bloqueadas } };
    }
    if (continuaEn(marco)) {
      const r = resultFromPruebas(alumnoId, pruebasDe(grupoId, null), marco);
      return { evs, crits: r.crits, nota: r.nota };
    }
    let sum = 0, w = 0;
    EVALS.forEach((e) => {
      // A la final pasa la nota exacta de cada evaluación o la de su boletín, según Ajustes
      const n = S.settings.arrastre === 'boletin' ? boletinDe(alumno, evs[e].nota, e) : evs[e].nota;
      const peso = Number(S.settings.evalWeights[e]);
      if (n == null || !(peso > 0)) return;
      sum += n * peso;
      w += peso;
    });
    const all = resultFromPruebas(alumnoId, pruebasDe(grupoId, null), marco);
    return { evs, crits: all.crits, nota: w > 0 ? sum / w : null };
  }

  /* =========================================================
   * Render principal
   * ========================================================= */
  function render() {
    closePopover();
    updateLockBtn();
    if (!S) return renderLock();
    document.querySelectorAll('#tabs button').forEach((b) => b.classList.toggle('active', b.dataset.tab === ui.tab));
    const app = $('#app');
    const views = { pruebas: viewPruebas, calificar: viewCalificar, resultados: viewResultados, config: viewConfig };
    app.innerHTML = (views[ui.tab] || viewPruebas)();
    if (ui.tab === 'config' && ui.cfgTab === 'datos') fillPersistStatus();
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
    if (!S) { el.textContent = 'Bloqueada'; el.className = 'sub'; return; }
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
          <button class="btn" data-act="goCfg" data-t="grupos">Crearlos a mano</button>
          <button class="btn" data-act="demo">Cargar ejemplo</button>
        </div></div>`;
    }
    return '';
  }

  /* =========================================================
   * Vista: Pruebas
   * ========================================================= */
  // Pruebas: una tabla por materia y evaluación (con el peso real de cada prueba); al pulsar
  // una, su editor. ui.pruebasMarcoId: materia elegida ('-' = pruebas sin grupo).
  function viewPruebas() {
    const setup = needSetup();
    if (setup) return setup;
    if (ui.pruebaId && !pruebaById(ui.pruebaId)) ui.pruebaId = null;
    const p = pruebaById(ui.pruebaId);
    return p ? editorPrueba(p) : listaPruebas();
  }

  function listaPruebas() {
    const conGrupos = S.marcos.filter((m) => S.grupos.some((g) => marcoDeGrupo(g) === m));
    const sinGrupo = S.pruebas.filter((x) => !marcoDePrueba(x));
    if (ui.pruebasMarcoId !== '-' && !conGrupos.some((m) => m.id === ui.pruebasMarcoId)) ui.pruebasMarcoId = (conGrupos[0] || {}).id || '-';
    if (ui.pruebasMarcoId === '-' && !sinGrupo.length && conGrupos.length) ui.pruebasMarcoId = conGrupos[0].id;
    const sin = ui.pruebasMarcoId === '-';
    const marco = sin ? null : marcoById(ui.pruebasMarcoId);
    const ev = EVALS.includes(ui.pruebasEval) ? ui.pruebasEval : 1;
    const deEv = (e) => (sin ? sinGrupo.filter((x) => Number(x.eval) === e) : pruebasMarcoEval(marco, e));
    const porFecha = (a, b) => (a.fecha || '').localeCompare(b.fecha || '') || (a.nombre || '').localeCompare(b.nombre || '');

    const materias = conGrupos.map((m) => `<button class="${m === marco ? 'on' : ''}" data-act="pMarco" data-id="${esc(m.id)}">${esc(marcoCorto(m) || m.nombre)}</button>`).join('')
      + (sinGrupo.length ? `<button class="${sin ? 'on' : ''}" data-act="pMarco" data-id="-">Sin grupo (${sinGrupo.length})</button>` : '');
    const evals = EVALS.map((e) => `<button class="${e === ev ? 'on' : ''}" data-act="pEvalSel" data-ev="${e}">${EVAL_SHORT[e]} <span class="muted">${deEv(e).length}</span></button>`).join('');

    let cuerpo;
    const ps = deEv(ev).sort(porFecha);
    if (!ps.length) {
      cuerpo = `<div class="empty"><p>No hay pruebas de ${sin ? 'este apartado' : esc(marcoCorto(marco) || marco.nombre)} en la ${EVAL_NAME[ev]}.</p></div>`;
    } else if (sin) {
      cuerpo = tablaPruebas(ps, null, ev, null);
    } else {
      const conj = conjuntosPruebas(marco, ev);
      const bloq = pctManual(marco, ev) && conj.length ? bloqueoEval(marco, conj[0].grupos[0].id, ev) : null;
      cuerpo = (bloq && !bloq.sinCriterios ? avisoBloqueo(marco, bloq) : '')
        + conj.map((cj) => tablaPruebas(cj.pruebas.slice().sort(porFecha), marco, ev, conj.length > 1 ? cj.grupos : null)).join('');
    }
    return `<div class="card">
      <div class="toolbar">
        <div class="seg wrap" aria-label="Ciclo">${materias}</div>
        <button class="btn primary" data-act="newPrueba">+ Nueva prueba</button>
      </div>
      <div class="toolbar"><div class="seg" aria-label="Evaluación">${evals}</div></div>
      ${cuerpo}
      ${!sin && ps.length ? `<p class="small muted" style="margin-top:10px"><b>Peso real</b>: cuánto cuenta cada prueba en la nota de la evaluación. No se escribe: sale de los criterios que evalúa y de su porcentaje en la evaluación. Si una prueba pesa más o menos de lo que querías, cambia su <b>peso</b> (frente a las demás pruebas de los mismos criterios) o el porcentaje de sus criterios en <button class="linkbtn" data-act="goPct" data-m="${esc(marco.id)}">Ajustes → Criterios</button>. La cuenta supone que el alumno tiene nota en todas.</p>` : ''}
    </div>`;
  }

  // Tabla de pruebas de una evaluación. grupos: si los grupos no hacen las mismas pruebas, a quién se refiere.
  function tablaPruebas(ps, marco, ev, grupos) {
    const real = marco ? pesoRealPruebas(ps, marco, ev) : null;
    const filas = ps.map((p) => {
      const crits = pruebaCrits(p);
      const gs = p.grupos.map(grupoById).filter(Boolean);
      const total = gs.reduce((t, g) => t + g.alumnos.length, 0);
      const hechos = gs.reduce((t, g) => t + g.alumnos.filter((a) => p.notas[a.id]).length, 0);
      const r = real ? real.get(p) : null;
      return `<tr>
        <td class="c-nombre"><button class="linkbtn" data-act="selPrueba" data-id="${p.id}">${esc(p.nombre || 'Prueba sin nombre')}</button>${p.fecha ? `<small>${esc(fechaCorta(p.fecha))}</small>` : ''}</td>
        <td class="c-grupos">${gs.map((g) => esc(g.nombre)).join(', ') || '<span class="g-fail">sin grupo</span>'}</td>
        <td class="c-crits">${crits.length ? crits.map((c) => (!marco || critByCode(marco, c) ? `<span class="pill">${esc(c)}</span>` : `<span class="pill warn" title="Este criterio no existe en ${esc(marco.nombre)}">${esc(c)} ?</span>`)).join(' ') : '<span class="pill warn" title="Sin criterios, sus notas no cuentan: no se puede calificar">sin criterios</span>'}</td>
        <td class="c-num">${total ? `${hechos}/${total}` : '–'}</td>
        <td class="c-peso"><input class="num" type="text" inputmode="decimal" value="${fmtIn(p.peso)}" data-ch="pPesoL" data-id="${p.id}" aria-label="Peso de ${esc(p.nombre || 'la prueba')}"></td>
        ${real ? `<td class="c-real">${crits.length ? `<span class="barra" style="--w:${Math.min(100, r).toFixed(1)}%"></span>${fmtPct(r)}` : '<span class="muted">0 %</span>'}</td>` : ''}
        <td class="c-acc"><button class="btn sm" data-act="goCalificar" data-id="${p.id}">Calificar</button></td>
      </tr>`;
    }).join('');
    return `${grupos ? `<h4 class="ptabla-h">${grupos.map((g) => esc(g.nombre)).join(', ')}</h4>` : ''}
      <div class="gridwrap"><table class="ptabla"><thead><tr>
        <th class="c-nombre">Prueba</th><th class="c-grupos">Grupos</th><th class="c-crits">Criterios</th><th class="c-num">Calificados</th>
        <th class="c-peso" title="Cuánto pesa frente a otras pruebas que evalúan los mismos criterios (1 = normal)">Peso</th>
        ${real ? '<th class="c-real" title="Cuánto cuenta en la nota de la evaluación, según sus criterios y los pesos">Peso real</th>' : ''}<th class="c-acc"></th>
      </tr></thead><tbody>${filas}</tbody></table></div>`;
  }

  // Línea del editor: cuánto cuenta esta prueba en su evaluación
  function pesoRealHtml(p, marco) {
    const ev = Number(p.eval);
    const conj = conjuntosPruebas(marco, ev).filter((c) => c.pruebas.includes(p));
    if (!conj.length || !pruebaCrits(p).length) return '';
    const varios = conjuntosPruebas(marco, ev).length > 1;
    const partes = conj.map((c) => `<b>${fmtPct(pesoRealPruebas(c.pruebas, marco, ev).get(p))}</b>${varios ? ` en ${c.grupos.map((g) => esc(g.nombre)).join(', ')}` : ''}`);
    // Si ninguna otra prueba evalúa sus criterios, su peso no compite con nada: no cambia el peso real
    const sola = conj.every((c) => pruebaCrits(p).every((code) => c.pruebas.filter((x) => pruebaCrits(x).includes(code)).length === 1));
    return `<p class="small" style="margin:0">Peso real en la nota de la ${EVAL_NAME[ev]}: ${partes.join(' · ')} <button class="linkbtn" data-act="volverPruebas">ver todas las pruebas</button></p>
      ${sola ? `<p class="small muted" style="margin:0">Es la única prueba que evalúa sus criterios, así que su <b>peso</b> no cambia nada. Para que cuente más o menos, cambia el porcentaje de sus criterios en <button class="linkbtn" data-act="goPct" data-m="${esc(marco.id)}">Ajustes → Criterios</button>.</p>` : ''}`;
  }

  // Desplegable de grupos (agrupados por ciclo si hay varios)
  function grupoSelect(ch, grupos, selId) {
    const porMarco = {};
    grupos.forEach((g) => { const m = marcoDeGrupo(g); (porMarco[m.id] = porMarco[m.id] || { m, gs: [] }).gs.push(g); });
    const orden = (m) => S.marcos.indexOf(m);
    const blocks = Object.values(porMarco).sort((a, b) => orden(a.m) - orden(b.m));
    blocks.forEach((b) => b.gs.sort((x, y) => x.nombre.localeCompare(y.nombre, 'es', { numeric: true })));
    grupos = blocks.flatMap((b) => b.gs);
    const opt = (g) => `<option value="${g.id}" ${g.id === selId ? 'selected' : ''}>${esc(g.nombre)} (${g.alumnos.length})</option>`;
    const inner = blocks.length > 1
      ? blocks.map((b) => `<optgroup label="${esc(marcoCorto(b.m))}">${b.gs.map(opt).join('')}</optgroup>`).join('')
      : grupos.map(opt).join('');
    return `<select data-ch="${ch}" aria-label="Grupo">${inner}</select>`;
  }

  function fechaCorta(f) {
    const [y, m, d] = f.split('-');
    return d && m ? `${d}/${m}/${y.slice(2)}` : f;
  }

  function editorPrueba(p) {
    const marco = marcoDePrueba(p);
    const crits = sortedCrits(marco);
    const groups = {};
    crits.forEach((c) => (groups[compOf(c.code)] = groups[compOf(c.code)] || []).push(c));
    const known = new Set(crits.map((c) => c.code));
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
          ${marco ? `<div class="chips">
            ${Object.entries(groups).map(([n, g]) => `<div class="grp" title="CE${esc(n)} ${esc(compName(marco, n))}">${g.map((c) => `<button class="chip ${(q.criterios || []).includes(c.code) ? 'on' : ''}" title="${esc(c.code + ' · ' + (c.desc || ''))}" data-act="togQC" data-id="${q.id}" data-code="${esc(c.code)}">${esc(c.code)}</button>`).join('')}</div>`).join('')}
            ${(q.criterios || []).filter((c) => !known.has(c)).map((c) => `<button class="chip missing" title="Este criterio no existe en ${esc(marco.nombre)}. Pulsa para quitarlo." data-act="togQC" data-id="${q.id}" data-code="${esc(c)}">${esc(c)} ✕</button>`).join('')}
          </div>` : ''}
        </td>
      </tr>`).join('');

    return `<div class="noprint" style="margin-bottom:8px"><button class="btn sm" data-act="volverPruebas">← Pruebas${marco ? ' de ' + esc(marcoCorto(marco)) : ''} · ${EVAL_SHORT[Number(p.eval)] || ''}</button></div>
    <div class="card stack">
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
        <label class="field" title="Escala en la que se califica la prueba (10, 20, 100…). En los resultados se pasa a /10.">Nota sobre<input type="text" inputmode="decimal" value="${fmtIn(p.sobre)}" data-ch="pSobre"></label>
        <label class="field" title="Cuánto pesa esta prueba frente a otras que evalúan los mismos criterios (1 = normal)">Peso<input type="text" inputmode="decimal" value="${fmtIn(p.peso)}" data-ch="pPeso"></label>
      </div>
      ${marco ? pesoRealHtml(p, marco) : ''}
      <div>
        <div class="field" style="margin-bottom:6px">Grupos que la hacen ${marco ? `<span class="pillgroup"><span class="pill grey">${esc(marco.nombre)}</span><button type="button" class="infobtn" data-act="critInfo" data-m="${esc(marco.id)}" data-p="${p.id}" aria-haspopup="dialog" aria-expanded="false" title="Ver los criterios de evaluación">i</button></span>` : ''}</div>
        ${(() => {
          // Grupos clasificados por los criterios que les aplican. Con un ciclo elegido, los de
          // otros criterios quedan en gris (visibles, para detectar grupos mal configurados).
          const bloques = S.marcos.map((m) => ({
            m, gs: S.grupos.filter((g) => marcoDeGrupo(g).id === m.id).sort((x, y) => x.nombre.localeCompare(y.nombre, 'es', { numeric: true }))
          })).filter((b) => b.gs.length);
          return `<div class="gchecks">${bloques.map((b) => {
            const otro = marco && b.m.id !== marco.id;
            return `<div class="gblock ${otro ? 'off' : ''}" title="${otro ? 'Usan otros criterios: no se pueden mezclar en la misma prueba' : ''}">
              <div class="gblock-h">${esc(marcoCorto(b.m) || b.m.nombre)}</div>
              <div class="checks">${b.gs.map((g) => `<label><input type="checkbox" ${p.grupos.includes(g.id) ? 'checked' : ''} ${otro ? 'disabled' : ''} data-ch="pGrupo" data-id="${g.id}"> ${esc(g.nombre)}</label>`).join('')}</div>
            </div>`;
          }).join('')}</div>`;
        })()}
        ${marco ? '' : '<p class="hint" style="margin-top:8px">Marca los grupos que hacen la prueba. Los criterios disponibles dependen de su ciclo, y una prueba solo puede ser de un ciclo.</p>'}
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
        <span>Total: <b class="${sumaDescuadrada(p) ? 'g-fail' : ''}">${n2(max)} pts</b> <span class="muted">· se califica sobre ${n2(Number(p.sobre) || 10)}</span>${sumaDescuadrada(p) ? '' : (p.modo !== 'global' && max ? ' <span class="okmark" title="Los puntos cuadran">✓</span>' : '')}</span>
        <span>Evalúa: ${used.length ? used.map((c) => `<span class="pill">${esc(c)}</span>`).join(' ') : '<span class="muted">ningún criterio todavía</span>'}</span>
        ${nGraded ? `<span>Calificados: <b>${nGraded}</b></span>` : ''}
      </div>
      ${avisosHtml(p, avisosPrueba(p).filter((a) => a.id === 'suma' || a.id === 'criterios' || (a.id === 'sincrit' && p.preguntas.length)))}
    </div>`;
  }

  /* =========================================================
   * Comprobaciones de una prueba antes de calificar
   * ========================================================= */
  const n2 = (x) => fmt(x, Math.abs(x % 1) > 1e-9 ? 2 : 0);
  // Se compara con 2 decimales, los mismos que se muestran: 3 preguntas de 3,333 «suman 10»
  const sumaDescuadrada = (p) => p.modo !== 'global' && p.preguntas.length > 0 && round2(pruebaMax(p)) !== round2(Number(p.sobre) || 10);
  const firmaSuma = (p) => `${round2(pruebaMax(p))}/${round2(Number(p.sobre) || 10)}`;

  // Lista de avisos: { id, texto, arreglo? (acción + etiqueta) }
  function avisosPrueba(p) {
    const out = [];
    if (!p.grupos.filter(grupoById).length) out.push({ id: 'grupos', texto: 'No tiene ningún <b>grupo</b> marcado.' });
    if (!p.preguntas.length) out.push({ id: 'preguntas', texto: 'No tiene <b>preguntas</b>.' });
    if (sumaDescuadrada(p)) {
      const max = pruebaMax(p), sobre = Number(p.sobre) || 10;
      out.push({ id: 'suma', texto: `Las preguntas suman <b>${n2(max)} puntos</b>, pero la prueba se califica <b>sobre ${n2(sobre)}</b>. ${max < sobre ? 'Nadie podría sacar la nota máxima' : 'Sobran puntos'}: ¿falta o sobra alguna pregunta, o algún valor está mal?`, arreglo: { act: 'ajustarSobre', label: `Calificar sobre ${n2(max)}`, corto: `Ajustar a ${n2(max)}` } });
    }
    // Sin ningún criterio, sus notas no contarían en ningún sitio: no se deja calificar
    if (!pruebaCrits(p).length) out.push({ id: 'sincrit', texto: 'No evalúa <b>ningún criterio</b>: sus notas no contarían en la evaluación. Marca al menos un criterio en sus preguntas.' });
    else {
      const sinCrit = p.preguntas.filter((q) => !(q.criterios || []).length).length;
      if (sinCrit) out.push({ id: 'criterios', texto: `${sinCrit === 1 ? 'Hay <b>1 pregunta sin criterio</b>: sus puntos cuentan' : `Hay <b>${sinCrit} preguntas sin criterio</b>: sus puntos cuentan`} para la nota del examen, pero no para la evaluación.` });
    }
    return out;
  }

  function avisosHtml(p, avisos, conArreglo = true) {
    if (!avisos.length) return '';
    return `<div class="avisos">${avisos.map((a) => `<div class="aviso"><span class="aviso-ico" aria-hidden="true">!</span><div>${a.texto}</div>${conArreglo && a.arreglo ? `<button class="btn sm" data-act="${a.arreglo.act}" data-id="${p.id}">${a.arreglo.label}</button>` : ''}</div>`).join('')}</div>`;
  }

  // Al pulsar «Calificar»: si hay avisos (y no se aceptaron ya), preguntar antes.
  // Las preguntas sin criterio solo se avisan en el editor: a veces son a propósito
  // (p. ej. puntos de presentación) y no deben frenar cada vez.
  function preCalificar(p) {
    const avisos = avisosPrueba(p).filter((a) => a.id !== 'criterios' && !(a.id === 'suma' && p.sumaAceptada === firmaSuma(p)));
    if (!avisos.length) { ui.calPruebaId = p.id; return go('calificar'); }
    // Sin criterios no se puede calificar: se vuelve a la prueba para marcarlos
    if (avisos.some((a) => a.id === 'sincrit')) {
      return openModal(`<header><h2>Faltan los criterios</h2><button class="btn ghost" data-act="closeModal">✕</button></header>
        <p class="small">«${esc(p.nombre || 'Prueba sin nombre')}» no se puede calificar todavía:</p>
        ${avisosHtml(p, avisos, false)}
        <div class="row" style="justify-content:flex-end;margin-top:14px"><button class="btn primary" data-act="abrirPrueba" data-id="${p.id}">Ir a la prueba</button></div>`);
    }
    const suma = avisos.find((a) => a.id === 'suma');
    openModal(`<header><h2>Antes de calificar</h2><button class="btn ghost" data-act="closeModal">✕</button></header>
      <p class="small">Revisa esto en «${esc(p.nombre || 'Prueba sin nombre')}»:</p>
      ${avisosHtml(p, avisos, false)}
      <div class="row" style="justify-content:flex-end;margin-top:14px;gap:8px">
        <button class="btn" data-act="closeModal">Volver a la prueba</button>
        <button class="btn" data-act="calificarIgual" data-id="${p.id}">Calificar igualmente</button>
        ${suma ? `<button class="btn primary" data-act="ajustarYCalificar" data-id="${p.id}">${suma.arreglo.corto} y calificar</button>` : ''}
      </div>`);
  }

  function ajustarSobre(p) {
    const max = pruebaMax(p);
    if (!(max > 0)) return;
    const old = Number(p.sobre) || 10, nuevo = round2(max);
    // Si hay notas globales puestas (de usar antes ese modo), pasarlas a la nueva escala
    Object.values(p.notas).forEach((n) => { if (n.g != null) n.g = Math.round((n.g * nuevo / old) * 100) / 100; });
    p.sobre = nuevo;
    save();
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
      ? grupoSelect('calGrupo', p.grupos.map(grupoById).filter(Boolean), ui.calGrupoId)
      : g ? `<span class="pill grey">${esc(g.nombre)}</span>` : '';
    const modo = `<div class="seg" title="Cómo introducir las notas de esta prueba">
        <button class="${p.modo !== 'global' ? 'on' : ''}" data-act="setModo" data-modo="preguntas">Por preguntas</button>
        <button class="${p.modo === 'global' ? 'on' : ''}" data-act="setModo" data-modo="global">Nota global</button></div>`;

    let body;
    if (!g) body = `<div class="empty">Esta prueba no tiene ningún grupo asignado. <button class="btn sm" data-act="goPrueba" data-id="${p.id}">Editar prueba</button></div>`;
    else if (!g.alumnos.length) body = `<div class="empty">El grupo ${esc(g.nombre)} no tiene alumnos. <button class="btn sm" data-act="go" data-tab="config">Añadir alumnos</button></div>`;
    else if (!p.preguntas.length) body = `<div class="empty">La prueba no tiene preguntas. <button class="btn sm" data-act="goPrueba" data-id="${p.id}">Definir preguntas</button></div>`;
    else if (!pruebaCrits(p).length) body = `<div class="empty">La prueba no evalúa ningún criterio: sus notas no contarían. Marca al menos un criterio en sus preguntas para poder calificarla. <button class="btn sm primary" data-act="goPrueba" data-id="${p.id}">Ir a la prueba</button></div>`;
    else body = gridCalificar(p, g);
    const avisoSuma = avisosPrueba(p).filter((a) => a.id === 'suma');

    return `<div class="card">
      <div class="toolbar">
        <div class="picker">${selPrueba}${selGrupo}</div>
        ${modo}
      </div>
      ${avisosHtml(p, avisoSuma)}
      ${body}
      <p class="small muted" style="margin-top:10px">${p.modo === 'global'
        ? `Nota sobre ${fmt(p.sobre, p.sobre % 1 ? 2 : 0)} (se cambia en la prueba). Se aplica a todos los criterios de la prueba.`
        : 'Puntos obtenidos en cada pregunta. Si un alumno tiene alguna nota, las casillas en blanco cuentan como 0; si las deja todas en blanco, no se presentó y la prueba no le cuenta.'}
        Usa <b>Intro</b> para bajar a la siguiente fila.</p>
    </div>`;
  }

  function gridCalificar(p, g) {
    const global = p.modo === 'global';
    const sobre = Number(p.sobre) || 10;
    const cols = global ? [{ id: 'g', label: 'Nota', sub: pruebaCrits(p).join(' · '), max: sobre }]
      : p.preguntas.map((q, i) => ({ id: q.id, label: q.nombre || `P${i + 1}`, sub: (q.criterios || []).join(' · ') || '—', max: Number(q.max) || 0 }));

    const head = `<tr><th class="name">Alumno/a</th>${cols.map((c) => `<th title="${esc(c.label)}">${esc(c.label.length > 14 ? c.label.slice(0, 13) + '…' : c.label)}<span class="crits">/${fmt(c.max, c.max % 1 ? 2 : 0)} · ${esc(c.sub)}</span></th>`).join('')}${global ? '' : `<th class="tot">Nota<span class="crits">/${fmt(sobre, sobre % 1 ? 2 : 0)}</span></th>`}</tr>`;

    const rows = g.alumnos.map((a, r) => {
      const n = p.notas[a.id] || {};
      const cells = cols.map((c, ci) => {
        const v = global ? n.g : (n.q || {})[c.id];
        return `<td class="in"><input type="text" inputmode="decimal" autocomplete="off" value="${fmtIn(v)}" data-a="${a.id}" data-q="${c.id}" data-max="${c.max}" data-r="${r}" data-c="${ci}" aria-label="${esc(a.nombre)} · ${esc(c.label)}"></td>`;
      }).join('');
      const tot = notaPrueba(p, a.id);
      return `<tr><td class="name" title="${esc(a.nombre + (a.obs ? '\n' + a.obs : ''))}">${esc(a.nombre)}${marcaObs(a)}</td>${cells}${global ? '' : `<td class="tot ${gradeClass(tot?.total)}" data-tot="${a.id}">${fmt(enEscala(p, tot?.total))}</td>`}</tr>`;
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
    return vals.length ? fmt(enEscala(p, vals.reduce((s, v) => s + v, 0) / vals.length)) : '';
  }
  // De /10 a la escala de la prueba
  const enEscala = (p, v10) => (v10 == null ? null : (v10 * (Number(p.sobre) || 10)) / 10);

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
      totCell.textContent = fmt(enEscala(p, t));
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

    const head = `<div class="noprint">
      <div class="toolbar">
        <div class="picker">${grupoSelect('resGrupo', S.grupos, g.id)}</div>
        <div class="row">
          <button class="btn" data-act="print">Imprimir</button>
          <button class="btn primary" data-act="exportXlsx">Exportar a Excel</button>
        </div>
      </div>
      <div class="toolbar">
        <div class="seg">${[...EVALS, 'F'].map((e) => `<button class="${String(e) === String(ev) ? 'on' : ''}" data-act="resEval" data-ev="${e}">${EVAL_SHORT[e]}</button>`).join('')}</div>
      </div>
    </div>
    <h3 class="printonly">${esc(g.nombre)} · ${ev === 'F' ? 'Final' : EVAL_NAME[ev]}</h3>`;

    if (!g.alumnos.length) return `<div class="card">${head}<div class="empty">Este grupo no tiene alumnos.</div></div>`;
    return `<div class="card">${head}${ev === 'F' ? tablaFinal(g) : tablaEval(g, ev)}</div>`;
  }

  function tablaEval(g, ev) {
    const marco = marcoDeGrupo(g);
    const res = g.alumnos.map((a) => ({ a, r: evalResult(a.id, g.id, ev) }));
    // Se muestran todos los criterios de la materia; los no evaluados, atenuados y con «–»
    const all = sortedCrits(marco).map((c) => c.code);
    const evaluado = new Set(all.filter((c) => res.some((x) => x.r.crits[c])));
    const nPruebas = pruebasDe(g.id, ev).length;
    const bloqueo = res[0]?.r.bloqueo;
    if (!evaluado.size && !bloqueo) {
      return `<div class="empty">Todavía no hay notas en la ${EVAL_NAME[ev]} para ${esc(g.nombre)}.${nPruebas ? '' : ' No hay pruebas asignadas a este grupo en esta evaluación.'}</div>`;
    }
    const head = `<tr><th class="name">Alumno/a</th>${all.map((c) => thCrit(marco, c, evaluado.has(c), `Sin evaluar en ninguna prueba de la ${EVAL_NAME[ev]}`)).join('')}<th class="tot">Nota</th><th class="tot">Boletín</th></tr>`;
    const rows = res.map(({ a, r }) => `<tr>
      <td class="name"><button data-act="ficha" data-id="${a.id}">${esc(a.nombre)}</button>${marcaObs(a)}</td>
      ${all.map((c) => { const v = r.crits[c]?.nota; return v == null ? tdVacio(evaluado.has(c)) : `<td class="${gradeClass(v)}">${nbtn(fmt(v), { k: 'crit', a: a.id, ev, c })}</td>`; }).join('')}
      <td class="tot ${gradeClass(r.nota)}">${bloqueo ? '<span class="g-fail" title="Revisa los porcentajes">!</span>' : nbtn(fmt(r.nota), { k: 'ev', a: a.id, ev })}</td>
      ${bloqueo ? '<td class="tot"></td>' : tdBoletin(a, r.nota, ev, marco, { k: 'bol', a: a.id, ev })}</tr>`).join('');
    const avg = (vals) => { vals = vals.filter((v) => v != null); return vals.length ? fmt(vals.reduce((s, v) => s + v, 0) / vals.length) : ''; };
    const foot = `<tr><td class="name">Media del grupo</td>${all.map((c) => evaluado.has(c) ? `<td>${avg(res.map((x) => x.r.crits[c]?.nota))}</td>` : tdVacio(false)).join('')}<td>${avg(res.map((x) => x.r.nota))}</td><td></td></tr>`;
    return `${bloqueo ? avisoBloqueo(marco, bloqueo, ev) : ''}
      <div class="gridwrap"><table class="grid"><thead>${head}</thead><tbody>${rows}</tbody><tfoot>${foot}</tfoot></table></div>
      ${critsSinEvaluar(all.filter((c) => !evaluado.has(c)), false)}
      <p class="small muted" style="margin-top:8px">${nPruebas} prueba(s) en esta evaluación · ${pctManual(marco, ev) ? 'Nota: media de los criterios según su porcentaje' : 'Nota: media de los criterios, todos por igual'} · Boletín: ${esc(nombreRegla(reglaDe(ev)).toLowerCase())} · Pulsa una nota para ver de dónde sale (y el boletín, para ajustarlo a mano ✎), o un nombre para ver su ficha.</p>`;
  }

  // Aviso de evaluación sin calcular por los porcentajes, con el botón para arreglarlo
  // Aviso de evaluación sin calcular, con el botón que lleva a arreglarlo (las pruebas o los porcentajes)
  const avisoBloqueo = (marco, bloqueo, ev) => `<div class="avisos"><div class="aviso"><span class="aviso-ico" aria-hidden="true">!</span><div>${bloqueo.texto} Hasta que se arregle, la nota no se calcula.</div>${bloqueo.sinCriterios
    ? `<button class="btn sm" data-act="verPruebas" data-m="${esc(marco.id)}" data-ev="${ev || 1}">Ver las pruebas</button>`
    : `<button class="btn sm" data-act="goPct" data-m="${esc(marco.id)}">Revisar porcentajes</button>`}</div></div>`;

  // Cabecera de un criterio en Resultados (atenuada si no se ha evaluado)
  function thCrit(marco, c, evaluado, sinEv, extra = '') {
    const desc = critByCode(marco, c)?.desc || '';
    const cls = [extra, evaluado ? '' : 'nocrit'].filter(Boolean).join(' ');
    return `<th${cls ? ` class="${cls}"` : ''} title="${esc(evaluado ? desc : `${sinEv}. ${desc}`)}">${esc(c)}</th>`;
  }
  // Casilla sin nota: «–» (y atenuada si el criterio no se ha evaluado)
  const tdVacio = (evaluado) => `<td class="vacio${evaluado ? '' : ' nocrit'}">–</td>`;

  // Recordatorio de los criterios que no aparecen en ninguna prueba
  function critsSinEvaluar(codes, final) {
    if (!codes.length) return '';
    const lista = codes.map((c) => `<b>${esc(c)}</b>`).join(', ');
    return final
      ? `<div class="avisos"><div class="aviso"><span class="aviso-ico" aria-hidden="true">!</span><div>${codes.length === 1 ? 'Hay <b>1 criterio sin evaluar</b>' : `Hay <b>${codes.length} criterios sin evaluar</b>`} en todo el curso: ${lista}. Si hay que valorarlos, falta alguna prueba que los incluya.</div></div></div>`
      : `<p class="small muted" style="margin-top:8px">Sin evaluar en esta evaluación: ${lista}.</p>`;
  }

  function tablaFinal(g) {
    const marco = marcoDeGrupo(g);
    const continua = continuaEn(marco);
    const res = g.alumnos.map((a) => ({ a, r: finalResult(a.id, g.id) }));
    const bloq = res[0]?.r.bloqueo;
    const all = sortedCrits(marco).map((c) => c.code);
    const evaluado = new Set(all.filter((c) => res.some((x) => x.r.crits[c])));
    const head = `<tr><th class="name">Alumno/a</th>${EVALS.map((e) => `<th>${EVAL_SHORT[e]}</th>`).join('')}${all.map((c) => evaluado.has(c) ? `<th class="dim" title="Nota del criterio en todo el curso">${esc(c)}</th>` : thCrit(marco, c, false, 'Sin evaluar en ninguna prueba del curso', 'dim')).join('')}<th class="tot">Final</th><th class="tot">Boletín</th></tr>`;
    const rows = res.map(({ a, r }) => `<tr>
      <td class="name"><button data-act="ficha" data-id="${a.id}">${esc(a.nombre)}</button>${marcaObs(a)}</td>
      ${EVALS.map((e) => `<td class="${gradeClass(r.evs[e].nota)}">${nbtn(fmt(r.evs[e].nota), { k: 'ev', a: a.id, ev: e })}</td>`).join('')}
      ${all.map((c) => { const v = r.crits[c]?.nota; return v == null ? tdVacio(evaluado.has(c)) : `<td class="dim">${nbtn(fmt(v), { k: 'crit', a: a.id, ev: 'C', c })}</td>`; }).join('')}
      <td class="tot ${gradeClass(r.nota)}">${bloq ? '<span class="g-fail" title="Revisa los porcentajes">!</span>' : nbtn(fmt(r.nota), { k: 'fin', a: a.id })}</td>${bloq ? '<td class="tot"></td>' : tdBoletin(a, r.nota, 'F', marco, { k: 'bolF', a: a.id })}</tr>`).join('');
    const w = S.settings.evalWeights;
    const evsBloq = bloq ? bloq.evs.map((e) => EVAL_NAME[e]) : [];
    return `${bloq ? `<div class="avisos"><div class="aviso"><span class="aviso-ico" aria-hidden="true">!</span><div>La ${evsBloq.join(', la ')} no se puede calcular (mira su aviso), así que la nota final tampoco.</div><button class="btn sm" data-act="resEval" data-ev="${bloq.evs[0]}">Ver la ${EVAL_SHORT[bloq.evs[0]]}</button></div></div>` : ''}
      <div class="gridwrap"><table class="grid"><thead>${head}</thead><tbody>${rows}</tbody></table></div>
      ${evaluado.size ? critsSinEvaluar(all.filter((c) => !evaluado.has(c)), true) : ''}
      <p class="small muted" style="margin-top:8px">${continua
        ? 'Cálculo de la nota final: evaluación continua, con todos los criterios y pruebas del curso.'
        : `Cálculo de la nota final: media de las evaluaciones con su nota ${S.settings.arrastre === 'boletin' ? 'del boletín' : 'exacta'} (pesos ${w[1]} · ${w[2]} · ${w[3]}).`} Boletín final: ${esc(nombreRegla(reglaDe('F')).toLowerCase())}. Pulsa una nota para ver de dónde sale (y el boletín, para ajustarlo a mano ✎). Se cambia en Ajustes.</p>`;
  }

  function showFicha(alumnoId) {
    const g = S.grupos.find((x) => x.alumnos.some((a) => a.id === alumnoId));
    if (!g) return;
    const a = g.alumnos.find((x) => x.id === alumnoId);
    const fin = finalResult(a.id, g.id);
    const marco = marcoDeGrupo(g);
    const crits = sortedCrits(marco);
    const evRows = EVALS.map((e) => {
      const r = fin.evs[e];
      const cs = crits.filter((c) => r.crits[c.code]);
      if (!cs.length) return '';
      return `<tr><th colspan="3" style="padding-top:14px">${EVAL_NAME[e]} · <span class="${r.nota != null && r.nota < 5 ? 'g-fail' : ''}">${r.bloqueo ? 'sin calcular (revisa el aviso en Resultados)' : fmt(r.nota)}</span></th></tr>` +
        cs.map((c) => {
          const x = r.crits[c.code];
          return `<tr><td><b>${esc(c.code)}</b> ${c.desc ? `<span class="muted small">${esc(c.desc)}</span>` : ''}
            <div class="src">${x.src.map((s) => `${esc(s.prueba.nombre || 'Prueba')}: ${fmt(s.nota)}`).join(' · ')}</div></td>
            <td></td><td class="n ${x.nota < 5 ? 'g-fail' : ''}">${fmt(x.nota)}</td></tr>`;
        }).join('');
    }).join('');
    openModal(`<header><div><h2>${esc(a.nombre)}</h2><span class="muted small">${esc(g.nombre)} · ${esc(marcoDeGrupo(g).nombre)}</span></div>
        <button class="btn ghost" data-act="closeModal">✕</button></header>
      <div class="ficha-evals">
        ${EVALS.map((e) => `<div><small>${EVAL_SHORT[e]}</small><b class="${fin.evs[e].nota < 5 ? 'g-fail' : ''}">${fmt(fin.evs[e].nota) || '—'}</b></div>`).join('')}
        <div><small>Final</small><b class="${fin.nota < 5 ? 'g-fail' : ''}">${fmt(fin.nota) || '—'}</b></div>
      </div>
      <label class="field ficha-obs">Observaciones
        <textarea rows="3" data-ch="aObs" data-g="${g.id}" data-id="${a.id}" placeholder="Adaptaciones, seguimiento, acuerdos con la familia…">${esc(a.obs || '')}</textarea></label>
      ${evRows ? `<table class="ficha-crit">${evRows}</table>` : '<p class="muted">Sin notas todavía.</p>'}`);
  }

  /* =========================================================
   * Vista: Ajustes
   * ========================================================= */
  const CFG_TABS = [
    ['grupos', 'Grupos y alumnos'],
    ['criterios', 'Criterios'],
    ['calculo', 'Cálculo de notas'],
    ['datos', 'Datos y copias'],
    ['seguridad', 'Contraseña'],
    ['apariencia', 'Apariencia']
  ];

  function viewConfig() {
    if (!CFG_TABS.some(([k]) => k === ui.cfgTab)) ui.cfgTab = 'grupos';
    const views = { grupos: cfgGrupos, criterios: cfgCriterios, calculo: cfgCalculo, datos: cfgDatos, seguridad: cfgSeguridad, apariencia: cfgApariencia };
    return `<nav class="subtabs" aria-label="Secciones de ajustes">${CFG_TABS.map(([k, t]) =>
      `<button class="${k === ui.cfgTab ? 'on' : ''}" data-act="cfgTab" data-t="${k}">${t}</button>`).join('')}</nav>
      ${views[ui.cfgTab]()}`;
  }

  // ---- Grupos y alumnos: lista a la izquierda, detalle a la derecha ----
  function cfgGrupos() {
    const head = `<div class="row" style="gap:8px"><button class="btn primary sm" data-act="openImport">Importar alumnos</button><button class="btn sm" data-act="addGrupo">+ Grupo</button></div>`;
    if (!S.grupos.length) {
      return `<div class="card empty"><p>No hay grupos todavía. Impórtalos desde la plantilla Excel o créalos a mano (p. ej. «4º A»).</p>
        <div class="row" style="justify-content:center">${head}</div></div>`;
    }
    if (!grupoById(ui.cfgGrupoId)) ui.cfgGrupoId = S.grupos[0].id;
    const g = grupoById(ui.cfgGrupoId);

    // Lista agrupada por ciclo y ordenada por nombre
    const bloques = S.marcos.map((m) => ({
      m, gs: S.grupos.filter((x) => marcoDeGrupo(x).id === m.id).sort((a, b) => a.nombre.localeCompare(b.nombre, 'es', { numeric: true }))
    })).filter((b) => b.gs.length);
    const lista = bloques.map((b) => `<h4>${esc(marcoCorto(b.m) || b.m.nombre)}</h4>` + b.gs.map((x) => `
      <button class="item compact ${x.id === g.id ? 'active' : ''}" data-act="cfgGrupo" data-id="${x.id}">
        <b>${esc(x.nombre)}</b><span>${x.alumnos.length}</span>
      </button>`).join('')).join('');

    const detalle = `<div class="card stack">
        <div class="row between">
          <h2>${esc(g.nombre)}</h2>
          <button class="btn sm danger" data-act="delGrupo" data-id="${g.id}">Eliminar grupo</button>
        </div>
        <div class="form-grid">
          <label class="field">Nombre del grupo<input type="text" value="${esc(g.nombre)}" data-ch="gNombre" data-id="${g.id}"></label>
          <label class="field wide">Criterios de evaluación
            <select data-ch="gMarco" data-id="${g.id}">${S.marcos.map((m) => `<option value="${esc(m.id)}" ${m.id === g.marcoId ? 'selected' : ''}>${esc(m.nombre)}${m.region ? ' (' + esc(m.region) + ')' : ''}</option>`).join('')}</select></label>
        </div>
      </div>
      <div class="card stack">
        <div class="row between">
          <h3>Alumnos <span class="pill grey">${g.alumnos.length}</span></h3>
          ${g.alumnos.length > 1 ? `<button class="btn sm" data-act="sortAl" data-id="${g.id}">Ordenar A-Z</button>` : ''}
        </div>
        ${g.alumnos.length ? `<div class="alist-h"><span>Nombre</span><span>Observaciones <span class="muted">(adaptaciones, seguimiento…; solo en este dispositivo)</span></span></div>
          <ul class="alist">${g.alumnos.map((a) => `<li><input type="text" value="${esc(a.nombre)}" data-ch="aNombre" data-g="${g.id}" data-id="${a.id}" aria-label="Nombre"><textarea rows="1" data-ch="aObs" data-g="${g.id}" data-id="${a.id}" placeholder="Sin observaciones" aria-label="Observaciones de ${esc(a.nombre)}">${esc(a.obs || '')}</textarea><button class="btn icon ghost danger" data-act="delAl" data-g="${g.id}" data-id="${a.id}" title="Eliminar a ${esc(a.nombre)}">✕</button></li>`).join('')}</ul>`
          : '<p class="muted small">Este grupo no tiene alumnos.</p>'}
        <details ${g.alumnos.length ? '' : 'open'}>
          <summary class="small" style="cursor:pointer;font-weight:600">Añadir alumnos pegando una lista</summary>
          <p class="small muted">Un nombre por línea (por ejemplo, copiado de SIGAD o de Excel).</p>
          <textarea rows="5" id="paste-${g.id}" placeholder="Apellidos, Nombre&#10;Apellidos, Nombre&#10;…"></textarea>
          <div style="margin-top:8px"><button class="btn sm primary" data-act="addAl" data-id="${g.id}">Añadir a ${esc(g.nombre)}</button></div>
        </details>
      </div>`;

    return `<div class="layout-2">
      <aside class="card plist">
        <div class="row between" style="padding:4px 6px 8px;gap:8px"><h3>Grupos</h3>${head}</div>
        ${lista}
      </aside>
      <section>${detalle}</section>
    </div>`;
  }

  // ---- Criterios ----
  function cfgCriterios() {
    if (!marcoById(ui.cfgMarcoId)) ui.cfgMarcoId = (marcoDeGrupo(grupoById(ui.cfgGrupoId) || S.grupos[0]) || S.marcos[0] || {}).id;
    const cm = marcoById(ui.cfgMarcoId);
    let lastComp = null;
    const critRows = sortedCrits(cm).map((c) => {
      const comp = compOf(c.code);
      const start = comp !== lastComp; lastComp = comp;
      const compRow = start && cm.comps && cm.comps[comp]
        ? `<tr class="comp-row"><td colspan="3" title="${esc(cm.comps[comp].desc || '')}"><b>CE${esc(comp)} · ${esc(cm.comps[comp].nombre)}</b> <span class="muted small">${esc(cm.comps[comp].desc || '')}</span></td></tr>` : '';
      const a = `data-m="${esc(cm.id)}" data-code="${esc(c.code)}"`;
      return `${compRow}<tr class="${start ? 'comp-start' : ''}">
        <td class="code"><input type="text" value="${esc(c.code)}" data-ch="cCode" ${a}></td>
        <td class="desc"><textarea rows="2" placeholder="Descripción (opcional)" data-ch="cDesc" ${a}>${esc(c.desc)}</textarea></td>
        <td><button class="btn icon ghost danger" data-act="delCrit" ${a} title="Eliminar">✕</button></td></tr>`;
    }).join('');
    const enUso = S.grupos.filter((g) => g.marcoId === cm.id);

    return `<div class="card">
      <p class="small muted" style="margin-top:0">Cada grupo usa los criterios de su ciclo. Los oficiales son los del currículo de Aragón (Orden ECD/1172/2022); puedes concretar su redacción como en tu programación. Debajo decides cuánto cuenta cada criterio en cada evaluación.</p>
      <div class="toolbar">
        <div class="seg wrap">${S.marcos.map((m) => `<button class="${m.id === cm.id ? 'on' : ''}" data-act="cfgMarco" data-id="${esc(m.id)}">${esc(marcoCorto(m) || m.nombre)}</button>`).join('')}</div>
        <div class="row" style="gap:8px">
          ${cm.oficial ? `<button class="btn sm" data-act="restoreMarco" data-m="${esc(cm.id)}" title="Recuperar los textos y criterios oficiales (mantiene los porcentajes)">Restaurar textos oficiales</button>` : ''}
          <button class="btn sm" data-act="dupMarco" data-m="${esc(cm.id)}">Duplicar</button>
          ${!cm.oficial ? `<button class="btn sm danger" data-act="delMarco" data-m="${esc(cm.id)}">Eliminar</button>` : ''}
        </div>
      </div>
      <p class="small"><b>${esc(cm.nombre)}</b>${cm.region ? ' · ' + esc(cm.region) : ''} · ${cm.criterios.length} criterios · ${enUso.length ? 'lo usan: ' + enUso.map((g) => esc(g.nombre)).join(', ') : 'ningún grupo lo usa'}</p>
      ${cfgCalcMateria(cm)}
      <h3 style="margin-top:18px">Criterios</h3>
      <table class="ctable sinpeso"><thead><tr><th>Código</th><th>Descripción</th><th></th></tr></thead><tbody>${critRows}</tbody></table>
      <div class="row" style="margin-top:10px;gap:8px">
        <input type="text" id="newCrit" placeholder="p. ej. 6.4" style="width:110px" aria-label="Código del nuevo criterio"><button class="btn sm" data-act="addCrit" data-m="${esc(cm.id)}">+ Criterio</button>
      </div>
    </div>`;
  }

  // ---- Cuánto cuenta cada criterio en cada evaluación de una materia ----
  function cfgCalcMateria(cm) {
    const c = calcDe(cm);
    const tablas = EVALS.map((e) => {
      const codes = critsMarcoEval(cm, e);
      if (!codes.length) return '';
      const manual = pctManual(cm, e);
      return tablaPct({
        titulo: EVAL_NAME[e], manual, antiguos: !manual && hayPesosAntiguos(cm, codes),
        filas: codes.map((code) => ({
          label: `<b>${esc(code)}</b> <span class="muted small">${esc(critByCode(cm, code)?.desc || '')}</span>`,
          v: manual ? c.pctCrit[e][code] : null, auto: pesoCritEn(cm, code, e),
          attrs: `data-ch="pctC" data-m="${esc(cm.id)}" data-ev="${e}" data-code="${esc(code)}"`
        })),
        attrs: `data-m="${esc(cm.id)}" data-ev="${e}"`
      });
    }).join('');
    return `<div class="calcbox">
      <h3>Cuánto cuenta cada criterio en cada evaluación</h3>
      <p class="small muted" style="margin:2px 0 4px">La nota de la evaluación es la media de sus criterios. Sin hacer nada, <b>todos cuentan igual</b>. Si quieres que alguno cuente más, escribe los porcentajes de esa evaluación: tienen que sumar 100 %, y mientras no cuadren la evaluación (y la final) no se calcula. Si un alumno no tiene nota en un criterio, su porcentaje se reparte entre los demás.</p>
      ${tablas ? `<div class="pcts">${tablas}</div>` : '<p class="small muted">Todavía no hay criterios evaluados en ninguna prueba. Aparecerán aquí, por evaluación, cuando los marques en las preguntas.</p>'}
      <p class="small muted" style="margin-bottom:0">Cuánto acaba contando cada prueba (su <b>peso real</b>) se ve en <button class="linkbtn" data-act="go" data-tab="pruebas">Pruebas</button>.</p>
      <label class="check" style="margin-top:10px"><input type="checkbox" ${c.terminos ? 'checked' : ''} data-ch="calcTerm" data-m="${esc(cm.id)}"> <span>Poner también el término en el boletín: IN, SU, BI, NT, SB <span class="muted small">(Insuficiente 1-4, Suficiente 5, Bien 6, Notable 7-8, Sobresaliente 9-10)</span></span></label>
    </div>`;
  }

  // Porcentajes de los criterios de una evaluación. Sin escribir (manual false): reparto igual,
  // que se ve como texto de ayuda en cada casilla. filas [{ label, v, auto, attrs }]
  function tablaPct({ titulo, filas, attrs, manual, antiguos }) {
    const s = filas.reduce((t, f) => t + (tienePct(f.v) ? Number(f.v) : 0), 0);
    const sin = filas.filter((f) => !tienePct(f.v)).length;
    const ok = !manual || (!sin && sumaOk(s));
    const estado = !manual ? `<span class="muted" ${antiguos ? 'title="Reparto según los pesos que tenían los criterios en versiones anteriores"' : ''}>${antiguos ? 'Según los pesos anteriores' : 'Todos por igual'}</span>`
      : ok ? `<span class="okmark">✓ 100 %</span>`
      : `<span class="g-fail">${sin ? `${sin} sin porcentaje · ` : ''}suma ${fmtPct(s)}</span>`;
    return `<div class="pcttable ${ok ? '' : 'bad'}">
      <div class="row between"><h4>${titulo}</h4>${estado}</div>
      <table><tbody>${filas.map((f) => `<tr><td>${f.label}</td><td class="pct"><input class="num" type="text" inputmode="decimal" value="${tienePct(f.v) ? fmtIn(f.v) : ''}" placeholder="${manual ? '%' : fmtIn(round2(f.auto))}" aria-label="Porcentaje" ${f.attrs}> %</td></tr>`).join('')}</tbody></table>
      ${manual || antiguos ? `<div class="row" style="gap:6px;margin-top:6px">
        <button class="btn sm" data-act="pctAuto" ${attrs} title="Borra los porcentajes escritos: todos los criterios cuentan igual">Todos por igual</button>
        ${manual && !ok && !sin && s > 0 ? `<button class="btn sm" data-act="pctPropC" ${attrs} title="Mantiene las proporciones y ajusta para que sumen 100 %">Ajustar a 100 %</button>` : ''}
      </div>` : ''}
    </div>`;
  }

  // ---- Cálculo de notas ----
  function cfgCalculo() {
    const st = S.settings;
    return `<div class="card narrow stack">
      <div>
        <h3>Nota final de curso</h3>
        <div class="radio-list">
          <label><input type="radio" name="fm" value="media" ${st.finalMode !== 'continua' ? 'checked' : ''} data-ch="finalMode"><span>Media de las tres evaluaciones<small>Con los pesos de abajo.</small></span></label>
          <label><input type="radio" name="fm" value="continua" ${st.finalMode === 'continua' ? 'checked' : ''} data-ch="finalMode"><span>Evaluación continua<small>Cada criterio se calcula con todas las pruebas del curso y la final es la media de los criterios.</small></span></label>
        </div>
        <div class="row" style="margin-top:6px">${EVALS.map((e) => `<label class="field">Peso ${EVAL_SHORT[e]}<input class="num" type="text" inputmode="decimal" value="${fmtIn(st.evalWeights[e])}" data-ch="evW" data-ev="${e}"></label>`).join('')}</div>
      </div>
      <hr class="sep">
      <div>
        <h3>Nota del boletín (entera)</h3>
        <p class="small muted" style="margin-top:2px">Cómo se pasa a entero cada nota. Se aplica a la nota con 2 decimales, la que ves en pantalla; las notas de los criterios no se redondean.</p>
        <table class="redtable"><tbody>
          ${(st.redondeo.misma ? [[1, 'Evaluaciones']] : EVALS.map((e) => [e, EVAL_NAME[e]])).concat([['F', 'Nota final']]).map(([k, label]) => filaRegla(k, label)).join('')}
        </tbody></table>
        <label class="check" style="margin-top:8px"><input type="checkbox" ${st.redondeo.misma ? 'checked' : ''} data-ch="redMisma"> <span>La misma regla para las tres evaluaciones</span></label>
      </div>
      ${st.finalMode !== 'continua' ? `<hr class="sep"><div>
        <h3>Qué nota de cada evaluación pasa a la final</h3>
        <div class="radio-list">
          <label><input type="radio" name="arr" value="exacta" ${st.arrastre !== 'boletin' ? 'checked' : ''} data-ch="arrastre"><span>La nota exacta<small>(6,74 + 7,20 + 5,90) ÷ 3 = 6,61</small></span></label>
          <label><input type="radio" name="arr" value="boletin" ${st.arrastre === 'boletin' ? 'checked' : ''} data-ch="arrastre"><span>La nota del boletín<small>Con la regla de cada evaluación: (6 + 7 + 5) ÷ 3 = 6,00</small></span></label>
        </div>
        <p class="small muted">Después, a la media se le aplica la regla de la nota final.</p>
      </div>` : ''}
      <hr class="sep">
      <div class="small muted">
        <h3 style="color:var(--ink)">Cómo se calcula</h3>
        <p><b>Criterio en una prueba:</b> puntos obtenidos en las preguntas de ese criterio ÷ sus puntos máximos × 10. Con nota global, la nota de la prueba pasada a /10.</p>
        <p><b>Criterio en una evaluación:</b> media de sus notas en las pruebas de la evaluación (ponderada por el peso de cada prueba).</p>
        <p><b>Nota de la evaluación:</b> media de los criterios evaluados. Todos cuentan igual, salvo que en esa evaluación escribas el porcentaje de cada uno (por ciclo, en <button class="linkbtn" data-act="cfgTab" data-t="criterios">Ajustes → Criterios</button>); entonces tienen que sumar 100 %, y si no, la evaluación no se calcula.</p>
        <p><b>Peso real de una prueba:</b> no se escribe; sale de los criterios que evalúa y de los pesos. Se ve en la tabla de <button class="linkbtn" data-act="go" data-tab="pruebas">Pruebas</button>.</p>
        <p><b>Pruebas sin criterios:</b> no se pueden calificar, y si ya tienen notas, la evaluación no se calcula hasta que se les marque al menos uno.</p>
        <p><b>Nota final:</b> media ponderada de las evaluaciones (con su nota exacta o la del boletín, según lo elegido arriba) o, en evaluación continua, media de los criterios con todas las pruebas del curso.</p>
        <p><b>Boletín:</b> la nota con 2 decimales pasada a entero con la regla de su evaluación o de la final. Nunca baja de 1.</p>
        <p><b>En Resultados</b> puedes pulsar cualquier nota para ver de dónde sale.</p>
        <p><b>Preguntas en blanco:</b> si el alumno tiene alguna nota en la prueba, cuentan como 0; si no tiene ninguna, no se presentó y la prueba no le cuenta.</p>
      </div>
    </div>`;
  }

  // Fila de la tabla de reglas de redondeo: evaluación (1-3) o final ('F')
  function filaRegla(k, label) {
    const r = k === 'F' ? S.settings.redondeo.final : S.settings.redondeo.ev[k];
    return `<tr>
      <th scope="row">${esc(label)}</th>
      <td><div class="row" style="gap:8px;flex-wrap:wrap">
        <select data-ch="redModo" data-k="${k}" aria-label="Redondeo: ${esc(label)}">${MODOS_RED.map(([v, t]) => `<option value="${v}" ${r.modo === v ? 'selected' : ''}>${t}</option>`).join('')}</select>
        ${r.modo === 'personal' ? `<label class="row small" style="gap:4px;flex-wrap:nowrap" title="A partir de este decimal se redondea al entero superior; por debajo, al inferior">desde <b>0,</b><input class="num umbral" type="text" inputmode="numeric" maxlength="2" value="${umbralTxt(r.umbral)}" data-ch="redUmbral" data-k="${k}" aria-label="Decimal a partir del que se sube"></label>` : ''}
      </div>
      <small class="muted">${ejemploRegla(r)}</small></td>
    </tr>`;
  }

  // ---- Datos y copias ----
  function cfgDatos() {
    const last = S.lastBackup ? new Date(S.lastBackup).toLocaleString('es-ES', { dateStyle: 'medium', timeStyle: 'short' }) : null;
    const ins = window.Instalar ? Instalar.estado() : { instalada: false, puedePrompt: false, ios: false, plataforma: 'escritorio' };
    return `<div class="card narrow stack">
      <div>
        <h3>Instalar como aplicación</h3>
        ${ins.instalada
          ? `<p class="small"><span class="ok-dot"></span> <b>Estás usando la app instalada.</b> Ábrela siempre desde su icono.</p>`
          : `<p class="small">Instalada tiene su propio icono, funciona sin conexión y <b>protege mejor los datos</b>: ${ins.ios ? 'en iPhone y iPad, Safari borra los datos de las webs que no se abren en 7 días, pero no los de las apps de la pantalla de inicio.' : 'el navegador no los borra al hacer limpieza de espacio.'}</p>
             <div class="row"><button class="btn primary" data-act="instalar">${ins.puedePrompt ? 'Instalar ahora' : 'Cómo instalarla'}</button></div>`}
        <p class="small muted" id="persist-status" style="margin-top:8px"></p>
        <p class="small" style="margin-top:6px"><button class="linkbtn" data-act="verGuia">Ver la guía de inicio</button>: por qué instalarla, ponerle contraseña y guardar copias.</p>
      </div>
      <hr class="sep">
      <div>
        <h3>Copia de seguridad</h3>
        <p class="small">Los datos se guardan <b>solo en este dispositivo</b> (no se suben a internet). Guarda una copia a menudo, y úsala también para pasar los datos del ordenador al móvil o al revés.</p>
        <p class="small muted">${last ? 'Última copia: ' + esc(last) : 'Todavía no has guardado ninguna copia.'}</p>
        <label class="field" style="max-width:420px">Nombre del curso (aparece en el nombre de los archivos)<input type="text" value="${esc(S.curso)}" placeholder="p. ej. Francés 2026-27" data-ch="curso"></label>
        <div class="row" style="margin-top:10px">
          <button class="btn primary" data-act="backup">${CLAVE ? 'Guardar copia cifrada' : 'Guardar copia'}</button>
          <label class="btn">Cargar copia<input type="file" accept=".json,application/json" data-ch="restore" hidden></label>
          ${CLAVE ? '<button class="btn" data-act="backupPlano" title="Una copia que se puede abrir sin contraseña">Copia sin cifrar…</button>' : ''}
        </div>
        ${CLAVE ? '<p class="small muted" style="margin-top:6px">Las copias van cifradas con tu contraseña: para cargarlas hará falta escribirla.</p>' : '<p class="small muted" style="margin-top:6px">Consejo: protege los datos con una contraseña en <i>Ajustes → Contraseña</i>.</p>'}
      </div>
      <hr class="sep">
      <div>
        <h3>Exportar</h3>
        <p class="small">Un Excel con las notas de cada grupo por evaluación, la final, las notas de cada prueba y los criterios.</p>
        <button class="btn" data-act="exportXlsx">Exportar a Excel</button>
      </div>
      <hr class="sep">
      <div>
        <h3>Probar y empezar de cero</h3>
        <p class="small">Los datos de ejemplo y «Borrar todo» sustituyen todo lo que hay en este dispositivo. Guarda antes una copia.</p>
        <div class="row">
          <button class="btn" data-act="demo">Cargar datos de ejemplo</button>
          <button class="btn danger" data-act="reset">Borrar todo</button>
        </div>
      </div>
      <p class="small muted">Carnet de notes · <button class="linkbtn" data-act="novedades">versión ${esc(window.APP_VERSION || '')}</button>${self.APP_BUILD && self.APP_BUILD !== '__BUILD__' ? ` · publicación <code>${esc(self.APP_BUILD)}</code>` : ' · copia local'}</p>
    </div>`;
  }

  // ---- Contraseña ----
  function cfgSeguridad() {
    if (!Cifrado.disponible) {
      return `<div class="card narrow"><h3>Contraseña</h3><p class="small">Este navegador no permite cifrar los datos (hace falta abrir la app desde <b>https</b>).</p></div>`;
    }
    const min = S.settings.autolock;
    const opciones = [[5, '5 minutos'], [15, '15 minutos'], [30, '30 minutos'], [60, '1 hora'], [0, 'Nunca']];
    if (!CLAVE) {
      return `<div class="card narrow stack">
        <div>
          <h3>Proteger con contraseña</h3>
          <p class="small">Con contraseña, los datos que se guardan en este dispositivo y las copias de seguridad van <b>cifrados</b>: sin la contraseña no se pueden leer. Al abrir la app, y tras un rato sin usarla, se pedirá la contraseña.</p>
          <p class="small">Puede ser un <b>PIN de 6 cifras</b> o una contraseña de al menos 6 caracteres.</p>
        </div>
        <form class="stack" id="pw-activar" autocomplete="off">
          <input type="text" name="username" value="Carnet de notes" autocomplete="username" hidden>
          <label class="field">Nueva contraseña<input type="password" id="pw-new" autocomplete="new-password" minlength="6" required></label>
          <label class="field">Repítela<input type="password" id="pw-rep" autocomplete="new-password" minlength="6" required></label>
          <label class="check"><input type="checkbox" id="pw-ack" required> <span>Entiendo que <b>si olvido la contraseña, no se pueden recuperar los datos</b> (ni siquiera quien hizo la app).</span></label>
          <p class="small error" id="pw-err" hidden></p>
          <div class="row"><button class="btn primary" type="submit">Activar contraseña</button></div>
        </form>
      </div>`;
    }
    return `<div class="card narrow stack">
      <div>
        <h3><span class="ok-dot"></span> Contraseña activada</h3>
        <p class="small">Los datos de este dispositivo y las copias de seguridad van cifrados.</p>
        <div class="row" style="margin-top:8px">
          <label class="field">Bloquear tras
            <select data-ch="autolock">${opciones.map(([v, t]) => `<option value="${v}" ${Number(min) === v ? 'selected' : ''}>${t} sin usarla</option>`).join('')}</select></label>
          <button class="btn" data-act="bloquear" style="align-self:flex-end">Bloquear ahora</button>
        </div>
      </div>
      <hr class="sep">
      <form class="stack" id="pw-cambiar" autocomplete="off">
        <h3>Cambiar la contraseña</h3>
        <input type="text" name="username" value="Carnet de notes" autocomplete="username" hidden>
        <label class="field">Contraseña actual<input type="password" id="pw-cur" autocomplete="current-password" required></label>
        <label class="field">Nueva contraseña<input type="password" id="pw-new" autocomplete="new-password" minlength="6" required></label>
        <label class="field">Repítela<input type="password" id="pw-rep" autocomplete="new-password" minlength="6" required></label>
        <p class="small error" id="pw-err" hidden></p>
        <div class="row"><button class="btn primary" type="submit">Cambiar contraseña</button></div>
      </form>
      <hr class="sep">
      <form class="stack" id="pw-quitar" autocomplete="off">
        <h3>Quitar la contraseña</h3>
        <p class="small">Los datos volverán a guardarse sin cifrar en este dispositivo.</p>
        <input type="text" name="username" value="Carnet de notes" autocomplete="username" hidden>
        <label class="field">Contraseña actual<input type="password" id="pw-cur2" autocomplete="current-password" required></label>
        <p class="small error" id="pw-err2" hidden></p>
        <div class="row"><button class="btn danger" type="submit">Quitar contraseña</button></div>
      </form>
    </div>`;
  }

  // ---- Apariencia ----
  function cfgApariencia() {
    return `<div class="card narrow">
      <h3>Tema</h3>
      <div class="radio-list">
        ${[['auto', 'Automático', 'Como el sistema del dispositivo'], ['claro', 'Claro', ''], ['oscuro', 'Oscuro', '']].map(([v, t, sub]) => `<label><input type="radio" name="tema" value="${v}" ${window.Tema && Tema.get() === v ? 'checked' : ''} data-ch="tema"><span>${t}${sub ? `<small>${sub}</small>` : ''}</span></label>`).join('')}
      </div>
      <p class="small muted">Se guarda en este dispositivo. También se cambia con el botón ◐ de la cabecera.</p>
    </div>`;
  }

  /* =========================================================
   * Acciones
   * ========================================================= */
  function curP() { return pruebaById(ui.pruebaId); }
  const pruebasDeMarco = (m) => S.pruebas.filter((p) => marcoDePrueba(p) === m);

  function newPrueba() {
    const last = S.pruebas[S.pruebas.length - 1];
    // Se crea en la materia y la evaluación que se están viendo, con los grupos de esa materia
    const m = ui.pruebasMarcoId && ui.pruebasMarcoId !== '-' ? marcoById(ui.pruebasMarcoId) : null;
    const p = {
      id: uid(), nombre: '', fecha: today(), eval: EVALS.includes(ui.pruebasEval) ? ui.pruebasEval : 1,
      grupos: m ? S.grupos.filter((g) => marcoDeGrupo(g) === m).map((g) => g.id) : S.grupos.length === 1 ? [S.grupos[0].id] : [],
      peso: 1, sobre: last ? Number(last.sobre) || 10 : 10, modo: 'preguntas', preguntas: [], notas: {}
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

  // Lee un porcentaje escrito: número ≥ 0, vacío = sin porcentaje (null); inválido = undefined
  function leePct(el, actual) {
    if (!el.value.trim()) return null;
    const v = parseNum(el.value.replace('%', ''));
    if (v == null || Number.isNaN(v) || v < 0 || v > 100) {
      toast('Escribe un porcentaje entre 0 y 100');
      el.value = tienePct(actual) ? fmtIn(actual) : '';
      return undefined;
    }
    return round2(v);
  }
  function reparteCrits(d, fn) {
    const m = marcoById(d.m); const ev = Number(d.ev);
    const codes = critsMarcoEval(m, ev); const pc = calcDe(m).pctCrit[ev];
    fn(codes, pc).forEach((v, i) => (pc[codes[i]] = v));
    save(); render();
  }

  const actions = {
    go: (d) => go(d.tab),
    goCfg: (d) => { ui.cfgTab = d.t; localStorage.setItem(KEY + ':cfgTab', d.t); go('config'); },
    demo: () => {
      if ((S.pruebas.length || S.grupos.length) && !confirm('Esto sustituye TODOS los datos actuales por datos de ejemplo. ¿Seguro?')) return;
      S = demoState(); save(); go('resultados');
      toast('Datos de ejemplo cargados');
    },
    selPrueba: (d) => { ui.pruebaId = d.id; render(); window.scrollTo(0, 0); },
    pMarco: (d) => { ui.pruebasMarcoId = d.id; render(); },
    pEvalSel: (d) => { ui.pruebasEval = Number(d.ev); render(); },
    volverPruebas: () => {
      const p = curP();
      if (p) { ui.pruebasEval = Number(p.eval) || 1; const m = marcoDePrueba(p); ui.pruebasMarcoId = m ? m.id : '-'; }
      ui.pruebaId = null; render();
    },
    verPruebas: (d) => { ui.pruebaId = null; ui.pruebasMarcoId = d.m; ui.pruebasEval = Number(d.ev) || 1; go('pruebas'); },
    abrirPrueba: (d) => { closeModal(); ui.pruebaId = d.id; go('pruebas'); },
    newPrueba,
    goCalificar: (d) => preCalificar(pruebaById(d.id)),
    calificarIgual: (d) => {
      const p = pruebaById(d.id);
      if (sumaDescuadrada(p)) { p.sumaAceptada = firmaSuma(p); save(); } // no volver a preguntar mientras no cambie
      closeModal(); ui.calPruebaId = p.id; go('calificar');
    },
    ajustarYCalificar: (d) => {
      const p = pruebaById(d.id);
      ajustarSobre(p); closeModal(); ui.calPruebaId = p.id; go('calificar');
      toast(`Ahora se califica sobre ${n2(p.sobre)}`);
    },
    ajustarSobre: (d) => {
      const p = pruebaById(d.id);
      ajustarSobre(p); render();
      toast(`Ahora se califica sobre ${n2(p.sobre)}`);
    },
    goPrueba: (d) => { ui.pruebaId = d.id; go('pruebas'); },
    dupPrueba: (d) => {
      const p = pruebaById(d.id);
      const c = JSON.parse(JSON.stringify(p));
      c.id = uid(); c.nombre = (p.nombre || 'Prueba') + ' (copia)'; c.notas = {}; delete c.sumaAceptada;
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
    closePopover: () => closePopover(true),
    instalar: () => instalar(),
    guiaInstalar: async () => {
      const st = window.Instalar ? Instalar.estado() : null;
      if (st && st.puedePrompt) { await instalar(); showGuia(); } else showInstallHelp(st);
    },
    guiaPassword: () => { closeModal(); actions.goCfg({ t: 'seguridad' }); },
    guiaCopias: () => { closeModal(); actions.goCfg({ t: 'datos' }); },
    verGuia: () => showGuia(),
    novedades: () => abrirNovedades(),
    ajGuardar: (d) => {
      const g = grupoById(ui.resGrupoId); const a = g && g.alumnos.find((x) => x.id === d.a);
      if (!a) return;
      const ev = d.ev === 'F' ? 'F' : Number(d.ev);
      const v = Number($('#aj-nota').value), motivo = $('#aj-motivo').value.trim();
      a.ajustes = a.ajustes || {};
      if (v >= 1 && v <= 10) a.ajustes[ev] = { nota: v, motivo };
      else delete a.ajustes[ev];
      if (!Object.keys(a.ajustes).length) delete a.ajustes;
      save(); render();
      toast(v ? `Boletín de ${a.nombre} ajustado a ${v}` : 'Vuelve a usarse el boletín calculado');
    },
    explica: (d, el) => { const h = explicaHtml(d); if (h) openPopover(el, h); },
    critInfo: (d, el) => { const m = marcoById(d.m); if (m) openPopover(el, critInfoHtml(m, pruebaById(d.p))); },
    print: () => window.print(),
    exportXlsx: () => exportXlsx(),
    openImport: () => openImport(),
    dlTemplate: () => dlTemplate(),
    doImport: () => doImport(),
    addGrupo: () => {
      const nombre = prompt('Nombre del grupo:', `4º ${'ABCDEFGH'[S.grupos.length] || ''}`);
      if (!nombre) return;
      const g = { id: uid(), nombre: nombre.trim(), alumnos: [], marcoId: guessMarco(nombre) };
      S.grupos.push(g); ui.cfgGrupoId = g.id; ui.cfgTab = 'grupos'; save(); render();
    },
    delGrupo: (d) => {
      const g = grupoById(d.id);
      if (!confirm(`¿Eliminar el grupo ${g.nombre} y todas las notas de sus ${g.alumnos.length} alumnos? No se puede deshacer.`)) return;
      const ids = new Set(g.alumnos.map((a) => a.id));
      S.pruebas.forEach((p) => { p.grupos = p.grupos.filter((x) => x !== g.id); ids.forEach((id) => delete p.notas[id]); });
      S.grupos = S.grupos.filter((x) => x.id !== g.id); ui.cfgGrupoId = null; save(); render();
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
    addCrit: (d) => {
      const m = marcoById(d.m); const inp = $('#newCrit'); const code = inp.value.trim();
      if (!code || !m) return;
      if (critByCode(m, code)) return toast('Ese criterio ya existe');
      m.criterios.push({ code, desc: '', peso: 1 }); save(); render();
    },
    delCrit: (d) => {
      const m = marcoById(d.m);
      const ps = pruebasDeMarco(m);
      const usedIn = ps.filter((p) => pruebaCrits(p).includes(d.code));
      if (usedIn.length && !confirm(`El criterio ${d.code} se usa en ${usedIn.length} prueba(s). Si lo eliminas, se quitará de sus preguntas. ¿Continuar?`)) return;
      m.criterios = m.criterios.filter((c) => c.code !== d.code);
      EVALS.forEach((e) => delete calcDe(m).pctCrit[e][d.code]);
      ps.forEach((p) => p.preguntas.forEach((q) => (q.criterios = (q.criterios || []).filter((c) => c !== d.code))));
      save(); render();
    },
    cfgMarco: (d) => { ui.cfgMarcoId = d.id; render(); },
    goPct: (d) => { ui.cfgMarcoId = d.m; actions.goCfg({ t: 'criterios' }); },
    pctAuto: (d) => {
      const m = marcoById(d.m), ev = Number(d.ev), codes = critsMarcoEval(m, ev);
      // Con pesos de versiones anteriores, el automático no es «igual»: se escribe el reparto igual
      if (hayPesosAntiguos(m, codes)) { const igual = repartoIgual(codes.length); calcDe(m).pctCrit[ev] = Object.fromEntries(codes.map((x, i) => [x, igual[i]])); }
      else calcDe(m).pctCrit[ev] = {};
      save(); render(); toast('Todos los criterios cuentan igual');
    },
    pctPropC: (d) => reparteCrits(d, (codes, pc) => repartoProporcional(codes.map((c) => pc[c]))),
    cfgTab: (d) => { ui.cfgTab = d.t; localStorage.setItem(KEY + ':cfgTab', d.t); render(); window.scrollTo(0, 0); },
    cfgGrupo: (d) => {
      ui.cfgGrupoId = d.id; render();
      // En pantallas estrechas el detalle queda debajo de la lista: llevarlo a la vista
      if (window.matchMedia('(max-width: 860px)').matches) document.querySelector('.layout-2 > section')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    },
    restoreMarco: (d) => {
      const m = marcoById(d.m); const of = marcosOficiales().find((x) => x.id === d.m);
      if (!m || !of) return;
      if (!confirm(`¿Restaurar los criterios oficiales de «${m.nombre}»? Se perderán los cambios de redacción (los pesos se mantienen).`)) return;
      const pesos = Object.fromEntries(m.criterios.map((c) => [c.code, c.peso]));
      m.criterios = of.criterios.map((c) => ({ ...c, peso: pesos[c.code] ?? 1 }));
      m.comps = of.comps; save(); render(); toast('Criterios oficiales restaurados');
    },
    dupMarco: (d) => {
      const m = marcoById(d.m);
      const nombre = prompt('Nombre del nuevo conjunto de criterios:', m.nombre + ' (propio)');
      if (!nombre) return;
      const c = JSON.parse(JSON.stringify(m));
      Object.assign(c, { id: 'propio-' + uid(), nombre: nombre.trim(), oficial: false });
      S.marcos.push(c); ui.cfgMarcoId = c.id; save(); render();
      toast('Conjunto creado. Asígnalo a un grupo para usarlo.');
    },
    delMarco: (d) => {
      const m = marcoById(d.m);
      if (S.grupos.some((g) => g.marcoId === m.id)) return alert('Hay grupos que usan estos criterios. Cámbiales los criterios antes de eliminarlos.');
      if (!confirm(`¿Eliminar «${m.nombre}»?`)) return;
      S.marcos = S.marcos.filter((x) => x.id !== m.id); ui.cfgMarcoId = null; save(); render();
    },
    backup: () => guardarCopia(true),
    backupPlano: () => {
      if (!confirm('Esta copia NO irá cifrada: cualquiera que tenga el archivo podrá leer las notas. Guárdala en un sitio seguro. ¿Continuar?')) return;
      guardarCopia(false);
    },
    bloquear: () => bloquear(),
    olvido: () => {
      openModal(`<header><h2>¿Has olvidado la contraseña?</h2><button class="btn ghost" data-act="closeModal">✕</button></header>
        <p class="small">Los datos de este dispositivo están cifrados con tu contraseña y <b>no hay forma de recuperarlos sin ella</b>.</p>
        <p class="small">Si tienes una <b>copia de seguridad</b>, puedes borrar los datos de este dispositivo y cargar después la copia desde <i>Ajustes → Datos y copias</i> (si la copia está cifrada, te pedirá la contraseña con la que se guardó).</p>
        <div class="row" style="justify-content:flex-end;margin-top:12px">
          <button class="btn" data-act="closeModal">Volver</button>
          <button class="btn danger" data-act="borrarBloqueada">Borrar los datos de este dispositivo</button>
        </div>`);
    },
    borrarBloqueada: () => {
      if (!confirm('Se borrarán TODOS los datos de este dispositivo (grupos, alumnos, pruebas y notas). No se puede deshacer.')) return;
      if (!confirm('Última confirmación: ¿borrar todo y empezar de cero?')) return;
      closeModal();
      claveGen++; CLAVE = null;
      try { localStorage.removeItem(KEY); } catch (e) { /* nada */ }
      S = defaultState(); save(); ui.cfgTab = 'datos'; go('config');
      toast('Datos borrados. Puedes cargar una copia de seguridad.');
    },
    reset: () => {
      if (!confirm('¿Borrar TODOS los datos de este dispositivo? Asegúrate de tener una copia de seguridad.')) return;
      if (!confirm('Última confirmación: se borrarán grupos, alumnos, pruebas y notas' + (CLAVE ? ', y la contraseña.' : '.'))) return;
      claveGen++; CLAVE = null;
      S = defaultState(); save(); go('config');
    }
  };

  const changes = {
    pNombre: (el) => { curP().nombre = el.value.trim(); save(); render(); },
    pFecha: (el) => { curP().fecha = el.value; save(); render(); },
    pEval: (el) => { curP().eval = Number(el.value); save(); render(); },
    pSobre: (el) => {
      const p = curP(); const v = parseNum(el.value);
      if (!(v > 0)) { toast('La nota máxima debe ser un número mayor que 0'); el.value = fmtIn(p.sobre); return; }
      const old = Number(p.sobre) || 10;
      if (v === old) return;
      const globales = Object.values(p.notas).filter((n) => n.g != null);
      if (globales.length) {
        if (!confirm(`Ya hay ${globales.length} nota(s) globales puestas sobre ${fmt(old, old % 1 ? 2 : 0)}. ¿Convertirlas a la nueva escala (sobre ${fmt(v, v % 1 ? 2 : 0)})?`)) { el.value = fmtIn(old); return; }
        globales.forEach((n) => (n.g = Math.round((n.g * v / old) * 100) / 100));
      }
      p.sobre = v; save(); render();
    },
    pPesoL: (el) => {
      const p = pruebaById(el.dataset.id); const v = parseNum(el.value);
      if (!(v > 0)) { toast('El peso debe ser un número mayor que 0'); el.value = fmtIn(p.peso); return; }
      p.peso = v; save(); render();
    },
    pPeso: (el) => {
      const v = parseNum(el.value);
      if (!(v > 0)) { toast('El peso debe ser un número mayor que 0'); el.value = fmtIn(curP().peso); return; }
      curP().peso = v; save(); render();
    },
    pctC: (el) => {
      const m = marcoById(el.dataset.m), ev = Number(el.dataset.ev), code = el.dataset.code;
      const c = calcDe(m);
      const v = leePct(el, c.pctCrit[ev][code]); if (v === undefined) return;
      if (!pctManual(m, ev)) {
        if (v == null) return;
        // Primer porcentaje escrito en esta evaluación: los demás empiezan con el reparto automático
        const codes = critsMarcoEval(m, ev);
        const auto = repartoProporcional(codes.map((x) => pesoCritEn(m, x, ev)));
        c.pctCrit[ev] = Object.fromEntries(codes.map((x, i) => [x, auto[i]]));
      }
      if (v == null) delete c.pctCrit[ev][code]; else c.pctCrit[ev][code] = v;
      save(); render();
    },
    calcTerm: (el) => { calcDe(marcoById(el.dataset.m)).terminos = el.checked; save(); render(); },
    pGrupo: (el) => {
      const p = curP(); const id = el.dataset.id;
      const nuevos = el.checked ? [...new Set([...p.grupos, id])] : p.grupos.filter((x) => x !== id);
      const conNotas = !el.checked && grupoById(id).alumnos.filter((a) => p.notas[a.id]).length;
      if (conNotas && !confirm(`${grupoById(id).nombre} ya tiene ${conNotas} alumno(s) calificados en esta prueba. Si lo quitas, esas notas dejarán de contar. ¿Continuar?`)) { el.checked = true; return; }
      p.grupos = nuevos;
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
    calGrupo: (el) => { ui.calGrupoId = el.value; render(); },
    resGrupo: (el) => { ui.resGrupoId = el.value; render(); },
    gNombre: (el) => { if (el.value.trim()) { grupoById(el.dataset.id).nombre = el.value.trim(); save(); render(); } },
    gMarco: (el) => {
      const g = grupoById(el.dataset.id);
      const ps = S.pruebas.filter((p) => p.grupos.includes(g.id));
      const compartidas = ps.filter((p) => p.grupos.some((x) => x !== g.id && grupoById(x)?.marcoId !== el.value));
      if (compartidas.length && !confirm(`${g.nombre} comparte ${compartidas.length} prueba(s) con grupos de otro ciclo. Se quitará de esas pruebas (sus notas en ellas dejarán de contar). ¿Continuar?`)) { el.value = g.marcoId; return; }
      compartidas.forEach((p) => (p.grupos = p.grupos.filter((x) => x !== g.id)));
      g.marcoId = el.value; save(); render();
    },
    aObs: (el) => {
      const a = grupoById(el.dataset.g).alumnos.find((x) => x.id === el.dataset.id);
      const v = el.value.trim();
      const primera = v && !S.grupos.some((g) => g.alumnos.some((x) => x.obs));
      if (v) a.obs = v; else delete a.obs;
      ui.obsCambiada = true;
      save();
      // La marca 📝 de las tablas se actualiza al cerrar la ficha o cambiar de pantalla
      if (primera && !CLAVE) toast('Las observaciones son datos sensibles: protégelas con una contraseña en Ajustes → Contraseña');
    },
    aNombre: (el) => {
      const a = grupoById(el.dataset.g).alumnos.find((x) => x.id === el.dataset.id);
      if (el.value.trim()) { a.nombre = el.value.trim(); save(); } else el.value = a.nombre;
    },
    cCode: (el) => {
      const m = marcoById(el.dataset.m);
      const old = el.dataset.code, nu = el.value.trim();
      if (!nu || nu === old) { el.value = old; return; }
      if (critByCode(m, nu)) { toast('Ese código ya existe'); el.value = old; return; }
      critByCode(m, old).code = nu;
      EVALS.forEach((e) => { const pc = calcDe(m).pctCrit[e]; if (old in pc) { pc[nu] = pc[old]; delete pc[old]; } });
      pruebasDeMarco(m).forEach((p) => p.preguntas.forEach((q) => (q.criterios = (q.criterios || []).map((c) => (c === old ? nu : c)))));
      save(); render();
    },
    cDesc: (el) => { critByCode(marcoById(el.dataset.m), el.dataset.code).desc = el.value.trim(); save(); },
    finalMode: (el) => { S.settings.finalMode = el.value; save(); render(); },
    redModo: (el) => {
      const rd = S.settings.redondeo, k = el.dataset.k;
      const r = k === 'F' ? rd.final : rd.ev[k];
      r.modo = el.value;
      if (r.modo === 'personal' && !(r.umbral > 0 && r.umbral < 1)) r.umbral = 0.5;
      save(); render();
    },
    redUmbral: (el) => {
      const rd = S.settings.redondeo, k = el.dataset.k;
      const r = k === 'F' ? rd.final : rd.ev[k];
      const dig = el.value.replace(/\D/g, '').slice(0, 2);
      const u = dig ? Number('0.' + dig) : NaN;
      if (!(u > 0 && u < 1)) { toast('Escribe el decimal: por ejemplo 60 para 0,60'); render(); return; }
      r.umbral = u; save(); render();
    },
    redMisma: (el) => {
      const rd = S.settings.redondeo;
      rd.misma = el.checked;
      // Al separarlas, las tres empiezan con la regla que tenían en común
      if (!rd.misma) [2, 3].forEach((e) => (rd.ev[e] = { ...rd.ev[1] }));
      save(); render();
    },
    arrastre: (el) => { S.settings.arrastre = el.value === 'boletin' ? 'boletin' : 'exacta'; save(); },
    evW: (el) => {
      const v = parseNum(el.value);
      if (v == null || Number.isNaN(v) || v < 0) { el.value = fmtIn(S.settings.evalWeights[el.dataset.ev]); return; }
      S.settings.evalWeights[el.dataset.ev] = v; save();
    },
    curso: (el) => { S.curso = el.value.trim(); save(); },
    tema: (el) => { if (window.Tema) Tema.set(el.value); },
    importFile: (el) => onImportFile(el),
    importDef: () => renderImportPreview(),
    restore: (el) => {
      const f = el.files[0]; if (!f) return;
      const r = new FileReader();
      r.onload = () => {
        let data;
        try { data = JSON.parse(r.result); } catch (e) { return alert('No se ha podido cargar: el archivo no es una copia de Carnet de notes.'); }
        if (Cifrado.esSobre(data)) return pedirPassCopia(f.name, data);
        cargarCopia(f.name, data, null);
      };
      r.readAsText(f);
      el.value = '';
    },
    autolock: (el) => { S.settings.autolock = Number(el.value); save(); toast(Number(el.value) ? 'Se bloqueará tras ' + el.selectedOptions[0].text : 'No se bloqueará sola'); }
  };

  /* =========================================================
   * Contraseña, bloqueo y copias cifradas
   * ========================================================= */
  const nombreCopia = (sufijo) => `carnet-de-notes_${(S.curso || 'copia').replace(/[^\w\-áéíóúñÁÉÍÓÚÑ]+/g, '_')}_${today()}${sufijo}.json`;

  async function guardarCopia(cifrada) {
    S.lastBackup = Date.now();
    save();
    if (CLAVE && cifrada) {
      const sobre = await Cifrado.cifrar(CLAVE, JSON.stringify(S));
      download(nombreCopia('_cifrada'), JSON.stringify(Object.assign({ app: 'carnet-de-notes' }, sobre)), 'application/json');
    } else {
      download(nombreCopia(''), JSON.stringify(S, null, 1), 'application/json');
    }
    render();
  }

  function validaCopia(data) {
    if (!data || !Array.isArray(data.pruebas) || !(Array.isArray(data.marcos) || Array.isArray(data.criterios))) throw new Error('El archivo no es una copia de Carnet de notes.');
  }

  // Carga una copia ya descifrada. claveCopia: clave con la que venía cifrada (o null).
  function cargarCopia(nombre, data, claveCopia) {
    try {
      validaCopia(data);
      const n = data.pruebas.length, ng = (data.grupos || []).length;
      if (!confirm(`Cargar la copia «${nombre}» (${ng} grupos, ${n} pruebas)? Sustituye los datos actuales de este dispositivo.`)) return;
      let aviso = 'Copia cargada';
      // Una copia protegida en un dispositivo sin contraseña: se adopta la misma contraseña
      if (claveCopia && !CLAVE) { claveGen++; CLAVE = claveCopia; aviso = 'Copia cargada. Este dispositivo usa ahora la contraseña de la copia.'; }
      S = migrate(data); S.lastBackup = Date.now(); save(); render(); toast(aviso);
    } catch (e) { alert('No se ha podido cargar: ' + e.message); }
  }

  let copiaPendiente = null;
  function pedirPassCopia(nombre, sobre) {
    copiaPendiente = { nombre, sobre };
    openModal(`<header><h2>Copia protegida</h2><button class="btn ghost" data-act="closeModal">✕</button></header>
      <form class="stack" id="pw-copia" autocomplete="off">
        <p class="small">«${esc(nombre)}» está cifrada. Escribe la contraseña con la que se guardó.</p>
        <input type="text" name="username" value="Carnet de notes" autocomplete="username" hidden>
        <label class="field">Contraseña<input type="password" id="pw-copia-in" autocomplete="current-password" required></label>
        <p class="small error" id="pw-copia-err" hidden></p>
        <div class="row" style="justify-content:flex-end"><button class="btn primary" type="submit">Abrir copia</button></div>
      </form>`);
    setTimeout(() => $('#pw-copia-in')?.focus(), 0);
  }

  // ---- Pantalla de desbloqueo ----
  function renderLock() {
    document.body.classList.add('locked');
    renderBackupBadge();
    $('#app').innerHTML = `<div class="lockwrap"><div class="card lockcard">
      <img src="icons/icon.svg" alt="" width="56" height="56">
      <h2>Carnet de notes</h2>
      <p class="small muted">Los datos están protegidos con contraseña.</p>
      <form class="stack" id="lock-form" autocomplete="off">
        <input type="text" name="username" value="Carnet de notes" autocomplete="username" hidden>
        <label class="field">Contraseña<input type="password" id="lock-pass" autocomplete="current-password" required></label>
        <p class="small error" id="lock-err" hidden></p>
        <button class="btn primary" type="submit" id="lock-btn-ok">Desbloquear</button>
      </form>
      <button class="linkbtn small" data-act="olvido">¿Has olvidado la contraseña?</button>
    </div></div>`;
    setTimeout(() => $('#lock-pass')?.focus(), 0);
  }

  async function desbloquear(pass) {
    const sobre = sobreGuardado();
    if (!sobre) { S = load() || defaultState(); document.body.classList.remove('locked'); return render(); }
    const { clave, texto } = await Cifrado.abrir(sobre, pass); // lanza si es incorrecta
    CLAVE = clave;
    S = migrate(JSON.parse(texto));
    document.body.classList.remove('locked');
    ultimaActividad = Date.now();
    render();
    setTimeout(maybeGuia, 300);
  }

  function bloquear() {
    if (!CLAVE) return;
    closeModal();
    S = null;
    CLAVE = null;
    render();
  }

  function updateLockBtn() {
    const b = $('#lock-btn');
    if (b) b.hidden = !CLAVE;
  }

  // Bloqueo automático por inactividad (también si la app se queda en segundo plano)
  let ultimaActividad = Date.now();
  let ocultaDesde = null;
  const minutosBloqueo = () => (S && S.settings ? Number(S.settings.autolock) : 15);
  function caducada(desde) {
    const m = minutosBloqueo();
    return CLAVE && m > 0 && Date.now() - desde > m * 60000;
  }
  ['pointerdown', 'keydown', 'input', 'wheel', 'touchstart'].forEach((ev) =>
    document.addEventListener(ev, () => { ultimaActividad = Date.now(); }, { passive: true, capture: true }));
  setInterval(() => { if (caducada(ultimaActividad)) bloquear(); }, 20000);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') ocultaDesde = Date.now();
    else if (ocultaDesde && (caducada(ocultaDesde) || caducada(ultimaActividad))) bloquear();
  });

  function mostrarError(id, msg) {
    const el = $('#' + id);
    if (el) { el.textContent = msg; el.hidden = false; }
  }

  async function conEspera(form, fn) {
    const btn = form.querySelector('button[type=submit]');
    const txt = btn ? btn.textContent : '';
    if (btn) { btn.disabled = true; btn.textContent = 'Un momento…'; }
    try { await fn(); } finally { if (btn && document.contains(btn)) { btn.disabled = false; btn.textContent = txt; } }
  }

  function validaNueva(n, r) {
    if (n.length < 6) return 'Debe tener al menos 6 caracteres (o un PIN de 6 cifras).';
    if (n !== r) return 'Las dos contraseñas no coinciden.';
    return null;
  }

  // Formularios (contraseña y desbloqueo)
  document.addEventListener('submit', async (e) => {
    const form = e.target;
    const id = form.id;
    if (!['lock-form', 'pw-activar', 'pw-cambiar', 'pw-quitar', 'pw-copia'].includes(id)) return;
    e.preventDefault();

    if (id === 'lock-form') {
      const inp = $('#lock-pass');
      await conEspera(form, async () => {
        try { await desbloquear(inp.value); } catch (err) {
          mostrarError('lock-err', 'Contraseña incorrecta.');
          inp.value = ''; inp.focus();
          form.classList.remove('shake'); void form.offsetWidth; form.classList.add('shake');
        }
      });
      return;
    }

    if (id === 'pw-activar') {
      const n = $('#pw-new').value, r = $('#pw-rep').value;
      const err = validaNueva(n, r);
      if (err) return mostrarError('pw-err', err);
      if (!$('#pw-ack').checked) return mostrarError('pw-err', 'Marca la casilla para confirmar que lo entiendes.');
      await conEspera(form, async () => {
        const clave = await Cifrado.nuevaClave(n);
        claveGen++; CLAVE = clave;
        save(); await escrituras;
        render();
        toast('Contraseña activada. Guarda una copia de seguridad (irá cifrada).');
      });
      return;
    }

    if (id === 'pw-cambiar') {
      const cur = $('#pw-cur').value, n = $('#pw-new').value, r = $('#pw-rep').value;
      const err = validaNueva(n, r);
      if (err) return mostrarError('pw-err', err);
      await conEspera(form, async () => {
        await escrituras;
        try { await Cifrado.abrir(sobreGuardado(), cur); } catch (e2) { return mostrarError('pw-err', 'La contraseña actual no es correcta.'); }
        const clave = await Cifrado.nuevaClave(n);
        claveGen++; CLAVE = clave;
        save(); await escrituras;
        render();
        toast('Contraseña cambiada. Las copias antiguas siguen abriéndose con la contraseña anterior.');
      });
      return;
    }

    if (id === 'pw-quitar') {
      const cur = $('#pw-cur2').value;
      await conEspera(form, async () => {
        await escrituras;
        try { await Cifrado.abrir(sobreGuardado(), cur); } catch (e2) { return mostrarError('pw-err2', 'La contraseña no es correcta.'); }
        if (!confirm('¿Quitar la contraseña? Los datos se guardarán sin cifrar en este dispositivo.')) return;
        claveGen++; CLAVE = null;
        save();
        render();
        toast('Contraseña quitada.');
      });
      return;
    }

    if (id === 'pw-copia' && copiaPendiente) {
      const inp = $('#pw-copia-in');
      await conEspera(form, async () => {
        let res;
        try { res = await Cifrado.abrir(copiaPendiente.sobre, inp.value); } catch (e2) {
          mostrarError('pw-copia-err', 'Contraseña incorrecta.'); inp.value = ''; inp.focus(); return;
        }
        const { nombre } = copiaPendiente;
        copiaPendiente = null;
        closeModal();
        let data;
        try { data = JSON.parse(res.texto); } catch (e3) { return alert('La copia está dañada.'); }
        cargarCopia(nombre, data, res.clave);
      });
    }
  });

  /* =========================================================
   * Exportar a Excel
   * ========================================================= */
  function exportXlsx() {
    if (!S.grupos.length) return toast('No hay datos que exportar');
    if (CLAVE && !confirm('El archivo Excel NO va cifrado: cualquiera que lo tenga podrá leer las notas. ¿Exportar igualmente?')) return;
    const sheets = [];
    const r2 = round2;
    // Como en Resultados: todos los criterios de la materia; sin nota, «–»
    const critCelda = (r, c) => { const v = r.crits[c]?.nota; return v == null ? '–' : r2(v); };
    S.grupos.forEach((g) => {
      const codes = sortedCrits(marcoDeGrupo(g)).map((c) => c.code);
      const marcoG = marcoDeGrupo(g);
      const ter = conTerminos(marcoG);
      // Columnas del boletín: número, término (si la materia lo usa) y ajuste manual (si hay alguno)
      const colsBol = (ev, conAjuste) => ['Boletín', ...(ter ? ['Calificación'] : []), ...(conAjuste ? ['Ajuste manual'] : [])];
      const celdasBol = (a, n, ev, bloq, conAjuste) => {
        const b = bloq ? null : boletinDe(a, n, ev), aj = ajusteDe(a, ev);
        return [b ?? '', ...(ter ? [b == null ? '' : termino(b)] : []),
          ...(conAjuste ? [aj && b != null ? `Calculado ${boletin(n, ev)} → ${aj.nota}${aj.motivo ? ': ' + aj.motivo : ''}` : ''] : [])];
      };
      const hayAjuste = (ev) => g.alumnos.some((a) => ajusteDe(a, ev));
      EVALS.forEach((e) => {
        const res = g.alumnos.map((a) => ({ a, r: evalResult(a.id, g.id, e) }));
        const bloq = res[0]?.r.bloqueo;
        if (!codes.some((c) => res.some((x) => x.r.crits[c])) && !bloq) return;
        sheets.push({
          name: `${g.nombre} ${EVAL_SHORT[e]}`,
          widths: [28, ...codes.map(() => 7), 8, 9, ...(ter ? [12] : []), ...(hayAjuste(e) ? [40] : [])],
          rows: [['Alumno/a', ...codes, 'Nota', ...colsBol(e, hayAjuste(e))],
            ...res.map(({ a, r }) => [a.nombre, ...codes.map((c) => critCelda(r, c)),
              bloq ? 'Sin calcular' : r2(r.nota), ...celdasBol(a, r.nota, e, bloq, hayAjuste(e))])]
        });
      });
      const res = g.alumnos.map((a) => ({ a, r: finalResult(a.id, g.id) }));
      sheets.push({
        name: `${g.nombre} Final`,
        widths: [28, 8, 8, 8, ...codes.map(() => 7), 8, 9, ...(ter ? [12] : []), ...(hayAjuste('F') ? [40] : [])],
        rows: [['Alumno/a', '1ª Ev', '2ª Ev', '3ª Ev', ...codes, 'Final', ...colsBol('F', hayAjuste('F'))],
          ...res.map(({ a, r }) => [a.nombre, ...EVALS.map((e) => (r.evs[e].bloqueo ? 'Sin calcular' : r2(r.evs[e].nota))), ...codes.map((c) => critCelda(r, c)),
            r.bloqueo ? 'Sin calcular' : r2(r.nota), ...celdasBol(a, r.nota, 'F', r.bloqueo, hayAjuste('F'))])]
      });
    });
    // Hoja con las notas brutas de cada prueba
    const raw = [['Prueba', 'Evaluación', 'Peso', 'Peso real (%)', 'Fecha', 'Grupo', 'Alumno/a', 'Pregunta', 'Criterios', 'Puntos', 'Máximo', 'Nota prueba', 'Sobre', 'Nota /10']];
    const reales = {}; // peso real de las pruebas de cada grupo y evaluación
    const pesoReal = (p, g) => {
      const k = g.id + '|' + p.eval;
      if (!reales[k]) reales[k] = pesoRealPruebas(pruebasDe(g.id, Number(p.eval)), marcoDeGrupo(g), Number(p.eval));
      return r2(reales[k].get(p));
    };
    S.pruebas.forEach((p) => p.grupos.forEach((gid) => {
      const g = grupoById(gid); if (!g) return;
      g.alumnos.forEach((a) => {
        const n = p.notas[a.id]; if (!n) return;
        const t10 = notaPrueba(p, a.id)?.total;
        const tail = [r2(enEscala(p, t10)), Number(p.sobre) || 10, r2(t10)];
        const pc = [Number(p.peso) || 1, pesoReal(p, g)];
        if (p.modo === 'global') raw.push([p.nombre, Number(p.eval), ...pc, p.fecha, g.nombre, a.nombre, 'Nota global', pruebaCrits(p).join(' '), n.g, Number(p.sobre) || 10, ...tail]);
        else p.preguntas.forEach((q, i) => raw.push([p.nombre, Number(p.eval), ...pc, p.fecha, g.nombre, a.nombre, q.nombre || `P${i + 1}`, (q.criterios || []).join(' '), (n.q || {})[q.id] ?? 0, Number(q.max), ...tail]));
      });
    }));
    if (raw.length > 1) sheets.push({ name: 'Notas por prueba', widths: [24, 10, 7, 11, 11, 8, 28, 14, 12, 8, 8, 11, 7, 9], rows: raw });
    // Criterios usados por cada grupo, con su texto
    const usados = [...new Set(S.grupos.map((g) => g.marcoId))].map(marcoById).filter(Boolean);
    usados.forEach((m) => {
      // % de cada criterio en cada evaluación (el escrito o el reparto igual); vacío si no se evalúa
      const pctEn = (code, e) => (critsMarcoEval(m, e).includes(code) ? r2(pesoCritEn(m, code, e)) : '');
      const modo = `Nota de la evaluación: media de los criterios según su porcentaje. ${EVALS.map((e) => `${EVAL_SHORT[e]}: ${pctManual(m, e) ? 'porcentajes escritos' : 'todos por igual'}`).join(' · ')}`;
      sheets.push({ name: 'Criterios ' + marcoCorto(m), widths: [8, 120, 8, 8, 8],
        rows: [['Criterio', 'Descripción', ...EVALS.map((e) => `% ${EVAL_SHORT[e]}`)],
          ...sortedCrits(m).map((c) => [c.code, c.desc || '', ...EVALS.map((e) => pctEn(c.code, e))]),
          [], ['', modo]] });
    });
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
        ['· Puedes copiar y pegar las listas desde SIGAD o desde otro Excel.'],
        ['· El curso se deduce del nombre del grupo (1º, 2º, 3º, 4º) para asignar los criterios de su ciclo.'],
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
        <ul class="small" style="padding-left:18px">${plan.map((p) => `<li><b>${esc(p.nombre)}</b>${p.existing ? '' : ` <span class="pill">grupo nuevo · ${esc(marcoCorto(marcoById(guessMarco(p.nombre))))}</span>`}: ${p.add.length} alumno(s) nuevos${p.dup ? ` · ${p.dup} ya estaban (se omiten)` : ''}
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
      if (!g) { g = { id: uid(), nombre: p.nombre, alumnos: [], marcoId: guessMarco(p.nombre) }; S.grupos.push(g); }
      p.add.forEach((nombre) => { g.alumnos.push({ id: uid(), nombre }); n++; });
    });
    save(); closeModal(); render();
    toast(`${n} alumno(s) importados`);
  }

  /* =========================================================
   * Popover (información de criterios)
   * ========================================================= */
  let popAnchor = null;

  function openPopover(anchor, html) {
    const pop = $('#popover');
    if (popAnchor === anchor && !pop.hidden) return closePopover(); // segundo clic: cerrar
    closePopover();
    pop.innerHTML = html;
    pop.hidden = false;
    popAnchor = anchor;
    anchor.setAttribute('aria-expanded', 'true');
    positionPopover();
    pop.querySelector('.pop-close')?.focus({ preventScroll: true });
  }
  function positionPopover() {
    const pop = $('#popover');
    if (pop.hidden || !popAnchor) return;
    const r = popAnchor.getBoundingClientRect();
    const vw = document.documentElement.clientWidth, vh = window.innerHeight;
    if (vw <= 560) { // en móvil: hoja anclada abajo
      pop.classList.add('sheet');
      pop.style.left = pop.style.top = '';
      return;
    }
    pop.classList.remove('sheet');
    const w = pop.offsetWidth;
    const left = Math.max(8, Math.min(r.left, vw - w - 8));
    const below = vh - r.bottom - 12;
    pop.style.maxHeight = Math.max(240, Math.min(560, below > 300 ? below : vh - 120)) + 'px';
    const top = below > 300 ? r.bottom + 6 : Math.max(8, (vh - pop.offsetHeight) / 2);
    pop.style.left = left + 'px';
    pop.style.top = top + 'px';
  }
  function closePopover(restoreFocus) {
    const pop = $('#popover');
    if (!pop || pop.hidden) return;
    pop.hidden = true;
    pop.innerHTML = '';
    if (popAnchor) { popAnchor.setAttribute('aria-expanded', 'false'); if (restoreFocus && document.contains(popAnchor)) popAnchor.focus({ preventScroll: true }); }
    popAnchor = null;
  }

  /* =========================================================
   * Popover: de dónde sale cada nota de Resultados
   * ========================================================= */
  // Nota pulsable de la tabla de Resultados
  function nbtn(txt, d) {
    if (txt == null || txt === '') return '';
    const data = Object.entries(d).map(([k, v]) => `data-${k}="${esc(String(v))}"`).join(' ');
    return `<button type="button" class="nbtn" data-act="explica" ${data} aria-haspopup="dialog" aria-expanded="false" title="Ver de dónde sale">${txt}</button>`;
  }
  const fmtW = (w) => fmtIn(round2(w));

  // Media ponderada con su cuenta escrita: items [{ v, w }]
  function cuenta(items) {
    const ok = items.filter((x) => x.v != null && x.w > 0);
    const sw = ok.reduce((t, x) => t + x.w, 0);
    if (!ok.length) return '';
    if (ok.length === 1) return fmt(ok[0].v);
    if (ok.every((x) => x.w === ok[0].w)) return `(${ok.map((x) => fmt(x.v)).join(' + ')}) ÷ ${ok.length}`;
    return `(${ok.map((x) => (x.w === 1 ? fmt(x.v) : `${fmt(x.v)} × ${fmtW(x.w)}`)).join(' + ')}) ÷ ${fmtW(sw)}`;
  }

  // Cómo sale la nota de una prueba en un criterio (o en total si c es null)
  function detallePrueba(p, alumnoId, c) {
    const n = p.notas[alumnoId] || {};
    if (p.modo === 'global') return `Nota global ${fmtIn(n.g)}/${fmtIn(Number(p.sobre) || 10)}`;
    const q = n.q || {};
    const qs = p.preguntas.map((pr, i) => ({ pr, i })).filter(({ pr }) => c == null || (pr.criterios || []).includes(c));
    const o = qs.reduce((t, { pr }) => t + (q[pr.id] || 0), 0), m = qs.reduce((t, { pr }) => t + (Number(pr.max) || 0), 0);
    const partes = qs.map(({ pr, i }) => `${esc(pr.nombre || 'P' + (i + 1))}: ${fmtIn(round2(q[pr.id] || 0))}/${fmtIn(Number(pr.max))}`);
    return partes.length > 1 ? `${partes.join(' + ')} = ${fmtIn(round2(o))}/${fmtIn(round2(m))}` : (partes[0] || '');
  }

  const popHead = (titulo, sub) => `<div class="pop-head">
      <div><b>${titulo}</b><span class="muted small">${sub}</span></div>
      <button type="button" class="btn icon ghost pop-close" data-act="closePopover" aria-label="Cerrar">✕</button>
    </div>`;
  const filaExpl = (label, detalle, peso, valor, off) => `<tr${off ? ' class="off"' : ''}><td class="l">${label}${detalle ? `<small>${detalle}</small>` : ''}</td><td class="w">${peso}</td><td class="v">${valor}</td></tr>`;
  const tablaExpl = (cab, filas, cabPeso = 'Peso') => `<table class="expl-t"><thead><tr><th>${cab}</th><th class="w">${cabPeso}</th><th class="v">Nota</th></tr></thead><tbody>${filas}</tbody></table>`;
  // Cómo sale el boletín; con form, también el ajuste manual (al pulsar el boletín)
  function lineaBoletin(n, ev, a, marco, form) {
    const calc = boletin(n, ev), aj = ajusteDe(a, ev);
    const ter = (b) => (conTerminos(marco) ? ` <span class="muted">(${TERMINO_LARGO[termino(b)]})</span>` : '');
    let html = `<p class="expl-calc">Boletín: ${fmt(n)} → ${esc(nombreRegla(reglaDe(ev)).toLowerCase())} → <b${aj ? ' class="tachado"' : ''}>${calc}</b>${aj ? '' : ter(calc)}</p>`;
    if (aj) html += `<p class="expl-calc">Ajustado a mano: <b>${aj.nota}</b>${ter(aj.nota)}${aj.motivo ? ` · <span class="muted">${esc(aj.motivo)}</span>` : ''}</p>`;
    if (!form) return html;
    const opts = [`<option value="">Calculada (${calc})</option>`, ...Array.from({ length: 10 }, (_, i) => i + 1).map((v) => `<option value="${v}" ${aj && aj.nota === v ? 'selected' : ''}>${v}${conTerminos(marco) ? ' · ' + termino(v) : ''}</option>`)].join('');
    return html + `<div class="ajuste">
        <label class="small">Nota del boletín <select id="aj-nota">${opts}</select></label>
        <input type="text" id="aj-motivo" maxlength="120" value="${esc(aj?.motivo || '')}" placeholder="Motivo (opcional)" aria-label="Motivo del ajuste">
        <button class="btn sm primary" data-act="ajGuardar" data-a="${esc(a.id)}" data-ev="${ev}">Guardar</button>
      </div>
      <p class="expl-note">Úsalo para casos concretos (por ejemplo, subir un 9,70 a 10). Queda marcado con ✎ y se exporta con el motivo.</p>`;
  }

  // Un criterio en una evaluación (ev 1-3) o en todo el curso (ev null)
  function explCrit(a, g, ev, c) {
    const marco = marcoDeGrupo(g);
    const pruebas = pruebasDe(g.id, ev);
    const r = resultFromPruebas(a.id, pruebas, marco);
    const x = r.crits[c];
    if (!x) return '';
    const desc = critByCode(marco, c)?.desc || '';
    const wP = (p) => pesoPruebaEn(p);
    const filas = x.src.map((s) => filaExpl(esc(s.prueba.nombre || 'Prueba'), `${detallePrueba(s.prueba, a.id, c)} → ${fmt(s.nota)}`, fmtW(wP(s.prueba)), fmt(s.nota))).join('');
    const ausente = pruebas.filter((p) => pruebaCrits(p).includes(c) && !notaPrueba(p, a.id));
    const calc = x.src.length > 1
      ? `Media ponderada por el peso de cada prueba: ${cuenta(x.src.map((s) => ({ v: s.nota, w: wP(s.prueba) })))} = <b>${fmt(x.nota)}</b>`
      : `Una sola prueba: la nota del criterio es <b>${fmt(x.nota)}</b>`;
    return popHead(`Criterio ${esc(c)} · ${ev == null ? 'todo el curso' : EVAL_NAME[ev]}`, esc(a.nombre)) + `<div class="pop-body expl">
      ${desc ? `<p class="expl-desc">${esc(desc)}</p>` : ''}
      <p class="expl-note">Nota de cada prueba en este criterio: puntos de sus preguntas ÷ su máximo × 10.</p>
      ${tablaExpl('Prueba', filas)}
      <p class="expl-calc">${calc}</p>
      ${ausente.length ? `<p class="expl-note">No cuenta${ausente.length > 1 ? 'n' : ''} ${ausente.map((p) => `«${esc(p.nombre || 'Prueba')}»`).join(', ')}: no tiene nota en ${ausente.length > 1 ? 'ellas' : 'ella'}.</p>` : ''}
    </div>`;
  }

  // Nota de una evaluación (o de todo el curso en evaluación continua) a partir de sus criterios
  function filasCriterios(r, marco, ev = null) {
    let sinPeso = 0;
    const items = [];
    const fw = (w) => (ev != null ? fmtPct(w) : fmtW(w));
    const filas = sortedCrits(marco).filter((c) => r.crits[c.code]).map((c) => {
      const v = r.crits[c.code].nota, w = pesoCritEn(marco, c.code, ev);
      if (!(w > 0)) { sinPeso++; return filaExpl(esc(c.code), '0 %: no cuenta', ev != null ? '0 %' : '0', fmt(v), true); }
      items.push({ v, w });
      return filaExpl(esc(c.code), esc(c.desc || ''), fw(w), fmt(v));
    }).join('');
    // Criterios que se evalúan en el periodo pero en los que este alumno no tiene nota
    const evaluados = ev != null ? critsMarcoEval(marco, ev) : EVALS.flatMap((e) => critsMarcoEval(marco, e));
    const sinNota = [...new Set(evaluados)].filter((code) => !r.crits[code]).length;
    return { filas, items, sinPeso, sinNota };
  }

  function explEval(a, g, ev, conBoletin) {
    const marco = marcoDeGrupo(g);
    const r = evalResult(a.id, g.id, ev);
    if (r.nota == null) return '';
    const titulo = popHead(`${conBoletin ? 'Boletín' : 'Nota'} · ${EVAL_NAME[ev]}`, esc(a.nombre));
    const f = filasCriterios(r, marco, ev);
    const manual = pctManual(marco, ev);
    return titulo + `<div class="pop-body expl">
      <p class="expl-note">Cada criterio es la media de sus notas en las pruebas de la evaluación${manual ? ', y cuenta el porcentaje que se le ha dado' : hayPesosAntiguos(marco, critsMarcoEval(marco, ev)) ? ', y cuenta según su peso anterior' : '; todos cuentan igual'}. Pulsa una nota de criterio en la tabla para ver sus pruebas.</p>
      ${tablaExpl('Criterio', f.filas, '%')}
      <p class="expl-calc">${manual || hayPesosAntiguos(marco, critsMarcoEval(marco, ev)) ? 'Media ponderada por el porcentaje de cada criterio' : 'Media de los criterios'}: ${cuenta(f.items)} = <b>${fmt(r.nota)}</b></p>
      ${f.sinNota ? `<p class="expl-note">${f.sinNota === 1 ? 'El criterio sin nota no cuenta' : `Los ${f.sinNota} criterios sin nota no cuentan`} (no son un 0): su porcentaje se reparte entre los demás.</p>` : ''}
      ${lineaBoletin(r.nota, ev, a, marco, conBoletin)}
    </div>`;
  }

  function explFinal(a, g, conBoletin) {
    const marco = marcoDeGrupo(g);
    const fin = finalResult(a.id, g.id);
    if (fin.nota == null) return '';
    const titulo = `${conBoletin ? 'Boletín final' : 'Nota final'}`;
    if (continuaEn(marco)) {
      const f = filasCriterios(fin, marco);
      return popHead(`${titulo} · evaluación continua`, esc(a.nombre)) + `<div class="pop-body expl">
        <p class="expl-note">Cada criterio se calcula con todas las pruebas del curso.</p>
        ${tablaExpl('Criterio', f.filas)}
        <p class="expl-calc">Media de los criterios, cada uno según su porcentaje en cada evaluación y el peso de la evaluación: ${cuenta(f.items)} = <b>${fmt(fin.nota)}</b></p>
        ${lineaBoletin(fin.nota, 'F', a, marco, conBoletin)}
      </div>`;
    }
    const porBoletin = S.settings.arrastre === 'boletin';
    const items = [];
    const filas = EVALS.map((e) => {
      const n = fin.evs[e].nota, w = Number(S.settings.evalWeights[e]);
      if (n == null) return filaExpl(EVAL_NAME[e], 'Sin nota: no cuenta', fmtW(w || 0), '–', true);
      if (!(w > 0)) return filaExpl(EVAL_NAME[e], 'Peso 0: no cuenta', '0', fmt(n), true);
      const v = porBoletin ? boletinDe(a, n, e) : n;
      items.push({ v, w });
      return filaExpl(EVAL_NAME[e], porBoletin ? (ajusteDe(a, e) ? `${fmt(n)} → boletín ajustado a mano → ${v}` : `${fmt(n)} → ${esc(nombreRegla(reglaDe(e)).toLowerCase())} → ${v}`) : 'Nota exacta', fmtW(w), porBoletin ? String(v) : fmt(n));
    }).join('');
    return popHead(titulo, esc(a.nombre)) + `<div class="pop-body expl">
      <p class="expl-note">Media de las evaluaciones con su nota ${porBoletin ? 'del boletín' : 'exacta'}. Pulsa la nota de una evaluación en la tabla para ver sus criterios.</p>
      ${tablaExpl('Evaluación', filas)}
      <p class="expl-calc">Media ponderada por el peso de cada evaluación: ${cuenta(items)} = <b>${fmt(fin.nota)}</b></p>
      ${lineaBoletin(fin.nota, 'F', a, marco, conBoletin)}
    </div>`;
  }

  function explicaHtml(d) {
    const g = grupoById(ui.resGrupoId);
    const a = g && g.alumnos.find((x) => x.id === d.a);
    if (!a) return '';
    if (d.k === 'crit') return explCrit(a, g, d.ev === 'C' ? null : Number(d.ev), d.c);
    if (d.k === 'ev' || d.k === 'bol') return explEval(a, g, Number(d.ev), d.k === 'bol');
    if (d.k === 'fin' || d.k === 'bolF') return explFinal(a, g, d.k === 'bolF');
    return '';
  }

  function critInfoHtml(m, p) {
    const usados = new Set(p ? pruebaCrits(p) : []);
    const porComp = {};
    sortedCrits(m).forEach((c) => (porComp[compOf(c.code)] = porComp[compOf(c.code)] || []).push(c));
    return `<div class="pop-head">
        <div><b>Criterios de evaluación</b><span class="muted small">${esc(m.nombre)}${m.region ? ' · ' + esc(m.region) : ''}</span></div>
        <button type="button" class="btn icon ghost pop-close" data-act="closePopover" aria-label="Cerrar">✕</button>
      </div>
      <div class="pop-body">
        ${usados.size ? `<p class="small muted" style="margin:0 0 8px">Marcados: los que evalúa esta prueba.</p>` : ''}
        ${Object.entries(porComp).map(([n, cs]) => `
          <h4>CE${esc(n)}${compName(m, n) ? ' · ' + esc(compName(m, n)) : ''}</h4>
          <ul>${cs.map((c) => `<li class="${usados.has(c.code) ? 'used' : ''}"><b>${esc(c.code)}</b><span>${esc(c.desc || 'Sin descripción')}</span></li>`).join('')}</ul>`).join('')}
      </div>`;
  }

  /* =========================================================
   * Versión y novedades (CHANGELOG.md)
   * ========================================================= */
  const VISTA_KEY = 'carnet-de-notes:version-vista';
  let changelog = null;

  // Convierte CHANGELOG.md en [{ version, fecha, items: [html] }]
  function parseChangelog(md) {
    const out = [];
    let cur = null;
    md.replace(/<!--[\s\S]*?-->/g, '').split(/\r?\n/).forEach((line) => {
      const h = /^##\s+(\S+)\s*(?:[—–-]\s*(.+))?$/.exec(line.trim());
      if (h) { cur = { version: h[1], fecha: (h[2] || '').trim(), items: [] }; out.push(cur); return; }
      const li = /^\s*[-*]\s+(.*)$/.exec(line);
      if (li && cur) { cur.items.push(inlineMd(li[1])); return; }
      if (cur && cur.items.length && /^\s{2,}\S/.test(line)) cur.items[cur.items.length - 1] += ' ' + inlineMd(line.trim());
    });
    return out;
  }
  function inlineMd(t) {
    return esc(t)
      .replace(/\*\*(.+?)\*\*/g, '<b>$1</b>')
      .replace(/\*(.+?)\*/g, '<i>$1</i>')
      .replace(/`(.+?)`/g, '<code>$1</code>')
      .replace(/(https?:\/\/[^\s<]+[^\s<.,;:)])/g, '<a href="$1" target="_blank" rel="noopener">$1</a>');
  }
  function fechaLarga(f) {
    const d = /^(\d{4})-(\d{2})-(\d{2})$/.exec(f);
    if (!d) return f;
    return new Date(+d[1], +d[2] - 1, +d[3]).toLocaleDateString('es-ES', { day: 'numeric', month: 'long', year: 'numeric' });
  }

  async function cargarChangelog() {
    if (changelog) return changelog;
    const res = await fetch('CHANGELOG.md?v=' + encodeURIComponent(self.APP_BUILD || ''), { cache: 'no-cache' });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    changelog = parseChangelog(await res.text());
    return changelog;
  }

  async function abrirNovedades() {
    openModal(`<header><h2>Novedades</h2><button class="btn ghost" data-act="closeModal">✕</button></header><p class="small muted">Cargando…</p>`);
    marcarVista();
    let lista;
    try { lista = await cargarChangelog(); } catch (e) {
      return openModal(`<header><h2>Novedades</h2><button class="btn ghost" data-act="closeModal">✕</button></header>
        <p class="small">No se han podido cargar las novedades${navigator.onLine ? '' : ' (sin conexión)'}.</p>`);
    }
    const actual = window.APP_VERSION;
    openModal(`<header><div><h2>Novedades</h2><span class="muted small">Estás usando la versión ${esc(actual)}${self.APP_BUILD && self.APP_BUILD !== '__BUILD__' ? ' · publicación ' + esc(self.APP_BUILD) : ''}</span></div>
        <button class="btn ghost" data-act="closeModal">✕</button></header>
      <div class="novedades">${lista.map((v, i) => `
        <section class="${v.version === actual ? 'actual' : ''}">
          <h3>Versión ${esc(v.version)} ${v.version === actual ? '<span class="pill">la tuya</span>' : ''}<small>${esc(fechaLarga(v.fecha))}</small></h3>
          <ul>${v.items.map((it) => `<li>${it}</li>`).join('')}</ul>
        </section>`).join('')}</div>`);
  }

  function marcarVista() {
    try { localStorage.setItem(VISTA_KEY, window.APP_VERSION || ''); } catch (e) { /* nada */ }
    $('#ver-btn')?.classList.remove('nuevo');
  }

  // Marcador de versión en la cabecera; punto y aviso si hay novedades sin ver
  function initVersion() {
    const b = $('#ver-btn');
    if (!b || !window.APP_VERSION) return;
    b.textContent = 'v' + window.APP_VERSION;
    b.hidden = false;
    let vista = null;
    try { vista = localStorage.getItem(VISTA_KEY); } catch (e) { /* nada */ }
    if (!vista) { marcarVista(); return; } // primera vez: nada que anunciar
    if (vista !== window.APP_VERSION) {
      b.classList.add('nuevo');
      b.title = 'Hay novedades: pulsa para verlas';
      setTimeout(() => toast('Novedades de la versión ' + window.APP_VERSION + ': pulsa «v' + window.APP_VERSION + '» arriba'), 900);
    }
  }

  /* =========================================================
   * Instalación
   * ========================================================= */
  function updateInstallBtn() {
    const btn = $('#install-btn');
    if (!btn) return;
    const st = window.Instalar ? Instalar.estado() : null;
    btn.hidden = !(st && !st.instalada && (st.puedePrompt || st.ios));
  }

  async function instalar() {
    const st = window.Instalar ? Instalar.estado() : null;
    if (st && st.puedePrompt) {
      const r = await Instalar.prompt();
      if (r === 'accepted') toast('Instalando Carnet de notes…');
      updateInstallBtn();
      return;
    }
    showInstallHelp(st);
  }

  function showInstallHelp(st) {
    const p = st ? st.plataforma : 'escritorio';
    const pasos = {
      ios: `<ol class="steps">
          <li>Abre esta página en <b>Safari</b>.</li>
          <li>Pulsa el botón <b>Compartir</b> <span class="kbd">⬆︎</span> (el cuadrado con una flecha, abajo en el iPhone o arriba en el iPad).</li>
          <li>Baja y elige <b>«Añadir a pantalla de inicio»</b>.</li>
          <li>Pulsa <b>«Añadir»</b>. A partir de ahora, ábrela siempre desde ese icono.</li>
        </ol>
        <p class="hint" style="background:var(--ambre-soft);color:var(--ink)"><b>Importante:</b> en iPhone y iPad la app instalada <b>no comparte los datos con Safari</b>. Si ya tienes grupos o notas aquí, antes de instalarla ve a <i>Ajustes → Datos y copias → Guardar copia</i>, y después, en la app instalada, usa <i>Cargar copia</i>.</p>`,
      android: `<ol class="steps">
          <li>Abre esta página en <b>Chrome</b>.</li>
          <li>Pulsa el menú <span class="kbd">⋮</span> (arriba a la derecha).</li>
          <li>Elige <b>«Instalar aplicación»</b> o <b>«Añadir a pantalla de inicio»</b>.</li>
        </ol>
        <p class="small muted">Tus datos siguen ahí: en Android la app instalada usa los mismos datos que el navegador.</p>`,
      escritorio: `<ol class="steps">
          <li>Abre esta página en <b>Chrome</b> o <b>Edge</b> (Firefox no permite instalar webs).</li>
          <li>Pulsa el icono de instalar <span class="kbd">⊕</span> a la derecha de la barra de direcciones, o en el menú: <i>Guardar y compartir → Instalar</i> (Chrome) o <i>Aplicaciones → Instalar este sitio</i> (Edge).</li>
        </ol>
        <p class="small muted">Tus datos siguen ahí: la app instalada usa los mismos datos que el navegador.</p>`
    };
    openModal(`<header><h2>Instalar como aplicación</h2><button class="btn ghost" data-act="closeModal">✕</button></header>
      <p class="small">Instalada, Carnet de notes tiene su propio icono, funciona sin conexión y el sistema no borra sus datos al hacer limpieza.</p>
      ${pasos[p] || pasos.escritorio}`);
  }

  async function fillPersistStatus() {
    const el = $('#persist-status');
    if (!el || !navigator.storage || !navigator.storage.persisted) return;
    try {
      const ok = await navigator.storage.persisted();
      el.innerHTML = ok
        ? '<span class="ok-dot"></span> El navegador ha marcado los datos de la app como <b>protegidos</b> (no los borra para liberar espacio).'
        : 'El navegador todavía no ha marcado los datos como protegidos. Instalar la app y guardar copias de vez en cuando es la mejor garantía.';
    } catch (e) { /* nada */ }
  }

  /* =========================================================
   * Guía de primera apertura: instalar, contraseña y copias
   * Sale una sola vez (también a quien ya usaba la app), salvo que ya esté todo hecho.
   * ========================================================= */
  const GUIA_KEY = KEY + ':guia';
  const copiaReciente = () => !!(S && S.lastBackup && Date.now() - S.lastBackup < 30 * 86400000);

  function maybeGuia() {
    if (!S || !$('#modal').hidden) return;
    try {
      if (localStorage.getItem(GUIA_KEY)) return;
      localStorage.setItem(GUIA_KEY, String(Date.now()));
    } catch (e) { return; }
    const ins = window.Instalar ? Instalar.estado() : { instalada: false };
    const hayDatos = S.grupos.length || S.pruebas.length;
    if (ins.instalada && CLAVE && (copiaReciente() || !hayDatos)) return; // ya está todo hecho
    showGuia();
  }

  function showGuia() {
    if (!S) return;
    const ins = window.Instalar ? Instalar.estado() : { instalada: false, puedePrompt: false, ios: false, plataforma: 'escritorio' };
    const hayDatos = S.grupos.length || S.pruebas.length;
    const paso = (n, ok, titulo, texto, boton) => `<li class="guia-paso${ok ? ' ok' : ''}">
        <div class="guia-n" aria-hidden="true">${ok ? '✓' : n}</div>
        <div><h3>${titulo}${ok ? ' <span class="guia-hecho">Hecho</span>' : ''}</h3>${texto}${!ok && boton ? `<div class="row" style="margin-top:8px">${boton}</div>` : ''}</div>
      </li>`;
    const porQue = ins.ios
      ? 'En iPhone y iPad, <b>Safari borra los datos de las webs que no se abren en 7 días</b>: bastan unas vacaciones para perder todas las notas. Los de las apps de la pantalla de inicio no los borra.'
      : 'Sin instalar, las notas viven en los datos del navegador: <b>se pierden si se borran el historial o las cookies</b>, y el navegador puede vaciarlos por su cuenta cuando le falta espacio.';
    const antes = ins.ios && !ins.instalada
      ? '<p class="small"><b>Hazlo antes de meter datos:</b> la app instalada no ve lo que hayas hecho en Safari.</p>' : '';
    openModal(`<header><h2>Antes de empezar</h2><button class="btn ghost" data-act="closeModal" aria-label="Cerrar">✕</button></header>
      <p class="small">Las notas se guardan <b>solo en este dispositivo</b>: no hay cuentas, ni servidor, ni copia en la nube. Por eso son privadas, pero también por eso <b>cuidarlas depende de ti</b>. Son tres pasos y un par de minutos:</p>
      <ol class="guia">
        ${paso(1, ins.instalada, 'Instala la app', `<p class="small">${porQue} Instalada, además, tiene su propio icono y funciona sin conexión.</p>${antes}`,
          `<button class="btn primary sm" data-act="guiaInstalar">${ins.puedePrompt ? 'Instalar ahora' : 'Cómo instalarla'}</button>`)}
        ${paso(2, !!CLAVE, 'Ponle una contraseña', '<p class="small">Son notas de alumnos menores: <b>datos personales protegidos</b>. Con contraseña se guardan cifradas, en el dispositivo y en las copias, y nadie que coja el ordenador o el móvil puede verlas. La app se bloquea sola tras un rato sin usarla.</p>',
          '<button class="btn primary sm" data-act="guiaPassword">Poner contraseña</button>')}
        ${paso(3, copiaReciente(), 'Guarda copias de seguridad', '<p class="small">Si el dispositivo se pierde, se rompe o se borran sus datos, <b>la copia es lo único que queda</b>. Guarda una cada semana, y siempre al cerrar una evaluación, en un sitio fuera del dispositivo (tu Drive, el correo, un USB). Arriba verás cuándo fue la última. La copia sirve también para pasar las notas del ordenador al móvil.</p>',
          hayDatos ? '<button class="btn sm" data-act="guiaCopias">Ir a las copias</button>' : '')}
      </ol>
      <div class="row" style="justify-content:flex-end;margin-top:14px"><button class="btn primary" data-act="closeModal">Entendido</button></div>
      <p class="small muted" style="margin-top:6px;text-align:right">Puedes volver a verla en <i>Ajustes → Datos y copias</i>.</p>`);
  }

  /* =========================================================
   * Modal
   * ========================================================= */
  function openModal(html) {
    const m = $('#modal');
    m.innerHTML = `<div class="box">${html}</div>`;
    m.hidden = false;
  }
  function closeModal() {
    const m = $('#modal'); m.hidden = true; m.innerHTML = '';
    if (ui.obsCambiada) { ui.obsCambiada = false; render(); } // la marca 📝 de las tablas
  }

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
    s.grupos = ['4º A', '4º B'].map((n, i) => ({ id: uid(), nombre: n, marcoId: guessMarco(n, s.marcos), alumnos: nombres[i].map((x) => ({ id: uid(), nombre: x })) }));
    const all = s.grupos.map((g) => g.id);
    let seed = 7;
    const rnd = () => ((seed = (seed * 9301 + 49297) % 233280) / 233280);
    const mk = (nombre, ev, fecha, qs, modo = 'preguntas') => {
      const p = { id: uid(), nombre, eval: ev, fecha, grupos: all, peso: 1, sobre: modo === 'global' ? 20 : 10, modo, notas: {},
        preguntas: qs.map(([n, max, cs]) => ({ id: uid(), nombre: n, max, criterios: cs })) };
      s.grupos.forEach((g) => g.alumnos.forEach((a, k) => {
        if (rnd() < 0.05) return; // alguna ausencia
        const nivel = 0.35 + ((k * 37) % 60) / 100;
        if (modo === 'global') p.notas[a.id] = { q: {}, g: Math.round(Math.min(20, Math.max(0, nivel * 20 + (rnd() - 0.5) * 6))) };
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
    // Cerrar el popover al pulsar fuera de él
    if (popAnchor && !e.target.closest('#popover') && e.target.closest('[data-act]') !== popAnchor) closePopover();
    if (el && actions[el.dataset.act]) { e.preventDefault(); actions[el.dataset.act](el.dataset, el); return; }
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
    if (e.key === 'Escape' && popAnchor) return closePopover(true);
    if (e.key === 'Escape' && !$('#modal').hidden) return closeModal();
    gridKey(e);
  });
  document.addEventListener('tema-cambiado', () => { if (ui.tab === 'config') render(); });
  window.addEventListener('resize', positionPopover);
  document.addEventListener('instalar-cambio', () => { updateInstallBtn(); if (ui.tab === 'config' && ui.cfgTab === 'datos') render(); });
  window.addEventListener('load', updateInstallBtn); // pwa.js se carga después de app.js
  window.addEventListener('scroll', () => { if (popAnchor && !$('#popover').classList.contains('sheet')) closePopover(); }, { passive: true });
  document.addEventListener('focusin', (e) => {
    if (e.target.matches('#calgrid input')) e.target.select();
  });

  // Si otra pestaña cambia los datos, recargarlos
  window.addEventListener('storage', async (e) => {
    if (e.key !== KEY || !e.newValue) return;
    let data;
    try { data = JSON.parse(e.newValue); } catch (err) { return; }
    if (Cifrado.esSobre(data)) {
      if (!CLAVE) { if (S) { S = null; render(); } return; } // se activó la contraseña en otra pestaña
      try { S = migrate(JSON.parse(await Cifrado.descifrar(CLAVE, data))); render(); } catch (err) { bloquear(); } // contraseña cambiada
    } else {
      if (CLAVE) { claveGen++; CLAVE = null; } // se quitó la contraseña en otra pestaña
      S = migrate(data); document.body.classList.remove('locked'); render();
    }
  });

  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});

  // Arranque: con contraseña, pantalla de desbloqueo; sin ella, directamente
  if (!sobreGuardado()) S = load() || defaultState();
  render();
  initVersion();
  setTimeout(maybeGuia, 300);

  // Exponer para pruebas/depuración
  window.Carnet = {
    get state() { return S; }, evalResult, finalResult, notaPrueba, exportXlsx, demoState,
    protegidaYAbierta: () => !!CLAVE
  };
})();
