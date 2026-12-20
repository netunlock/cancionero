// =====================================================================
// app.js — Interfaz del cancionero: lista, editor, lector y maqueta
// ---------------------------------------------------------------------
// Datos: todo se guarda en localStorage del navegador.
//   cancionero.canciones  → lista de canciones
//   cancionero.actual     → id de la canción abierta en el editor
//   cancionero.prefs      → preferencias (la ventana "lector" usa otra clave)
// La ventana de sólo lectura (index.html#lector) escucha los cambios del
// editor con el evento "storage" y se redibuja sola.
// =====================================================================
(() => {
  const $ = s => document.querySelector(s);
  const $$ = s => [...document.querySelectorAll(s)];
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  const SOLO_LECTOR = location.hash === '#lector';
  const CLAVE = 'cancionero.canciones';
  const CLAVE_ACTUAL = 'cancionero.actual';
  const CLAVE_PREFS = SOLO_LECTOR ? 'cancionero.prefs.lector' : 'cancionero.prefs';

  // La maqueta es una lista de bloques { acorde, dur } (dur en pulsos).
  // vol = volúmenes de esta canción (0-100); el general está en prefs.
  const maquetaBase = () => ({
    bloques: [], tempo: 90, compas: '4/4', instrumento: 'organo', patron: 'sostenido',
    bajo: true, metronomo: false, loop: true, vol: { acordes: 80, bajo: 80, metronomo: 70 },
  });

  // ---- Estado -------------------------------------------------------
  let canciones = [];
  let actualId = null;
  const prefs = {
    tema: 'oscuro', lista: true, modo: 'editar', notacion: 'original', tam: 20, columnas: 1,
    ocultar: false, diag: 'guitarra', velocidad: 30, transp: {}, maquetaAbierta: true,
    volGeneral: 80, zoomPulso: 40,
  };
  let acordeActivo = null;      // acorde elegido en la paleta para colocar con el mouse
  let registro = [];            // descriptores de la vista previa (data-i / data-d → posición en el texto)

  const nuevoId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const actual = () => canciones.find(c => c.id === actualId);

  function normalizar(c) {
    c.id = c.id || nuevoId();
    c.titulo = c.titulo || '';
    c.artista = c.artista || '';
    c.tono = c.tono || '';
    c.beatId = c.beatId || null;          // beat de la caja de ritmos asociado (opcional)
    c.texto = String(c.texto || '').replace(/\r\n?/g, '\n');
    const base = maquetaBase();
    c.maqueta = Object.assign(base, c.maqueta || {});
    c.maqueta.vol = Object.assign(maquetaBase().vol, c.maqueta.vol || {});
    // Maquetas guardadas con la versión anterior (un casillero de texto por
    // compás): se pasan a bloques una sola vez.
    if (!Array.isArray(c.maqueta.bloques) || (!c.maqueta.bloques.length && Array.isArray(c.maqueta.compases) && c.maqueta.compases.length)) {
      c.maqueta.bloques = Sonido.compasesABloques((c.maqueta.compases || []).map(String), Sonido.pulsosPorCompas(c.maqueta.compas));
    }
    delete c.maqueta.compases;
    c.maqueta.bloques = c.maqueta.bloques
      .filter(b => b && typeof b === 'object')
      .map(b => ({ acorde: String(b.acorde || ''), dur: Math.max(Sonido.DUR_MIN, +b.dur || Sonido.pulsosPorCompas(c.maqueta.compas)) }));
    return c;
  }

  // ---- Canción de ejemplo (letra original, para probar) -------------
  function crearEjemplo() {
    // Pone cada acorde arriba de la palabra indicada.
    const sobre = (letra, marcas) => {
      let linea = '', desde = 0;
      for (const [palabra, acorde] of marcas) {
        const col = letra.indexOf(palabra, desde);
        desde = col + palabra.length;
        linea = linea.padEnd(Math.max(col, linea.length ? linea.length + 1 : 0), ' ') + acorde;
      }
      return linea + '\n' + letra;
    };
    const texto = [
      '# Estrofa',
      sobre('Camino lento por la calle de siempre', [['Camino', 'Am'], ['calle', 'F']]),
      sobre('El sol se esconde detrás del portón', [['El', 'C'], ['portón', 'G']]),
      sobre('Guardo en el bolsillo dos o tres palabras', [['Guardo', 'Am'], ['dos', 'F']]),
      sobre('Que nunca supe decirte en voz baja', [['Que', 'C'], ['voz', 'E']]),
      '',
      '# Estribillo',
      '[F]Y la tarde se [G]va, se va des[C]pacio [Am]',
      '[F]Como un tren que no [G]quiere lle[E]gar',
      '',
      '{c: Final}',
      'Am   F   C   G   Am',
    ].join('\n');
    return normalizar({
      titulo: 'Luz de la tarde (ejemplo)', artista: 'Cancionero', tono: 'Am', texto,
      maqueta: Object.assign(maquetaBase(), {
        tempo: 84,
        // Estrofa de a un compás, estribillo de a medio compás, final variado.
        bloques: [
          ['Am', 4], ['F', 4], ['C', 4], ['G', 4], ['Am', 4], ['F', 4], ['C', 4], ['E', 4],
          ['F', 2], ['G', 2], ['C', 2], ['Am', 2], ['F', 2], ['G', 2], ['E', 4],
          ['Am', 2], ['F', 2], ['C', 2], ['G', 1], ['G7', 1], ['Am', 4],
        ].map(([acorde, dur]) => ({ acorde, dur })),
      }),
    });
  }

  // ---- Guardado -------------------------------------------------------
  function cargar() {
    try { canciones = JSON.parse(localStorage.getItem(CLAVE)) || []; } catch (e) { canciones = []; }
    try { Object.assign(prefs, JSON.parse(localStorage.getItem(CLAVE_PREFS)) || {}); } catch (e) { /* prefs por defecto */ }
    prefs.transp = prefs.transp || {};
    if (!canciones.length) {
      canciones = [crearEjemplo()];
      if (!SOLO_LECTOR) localStorage.setItem(CLAVE, JSON.stringify(canciones));
    }
    canciones.forEach(normalizar);
    actualId = localStorage.getItem(CLAVE_ACTUAL);
    if (!actual()) actualId = canciones[0].id;
  }

  let timerGuardado = null;
  function guardarYa() {
    if (SOLO_LECTOR) return;                 // la ventana lectora nunca escribe canciones
    clearTimeout(timerGuardado);
    try {
      localStorage.setItem(CLAVE, JSON.stringify(canciones));
      localStorage.setItem(CLAVE_ACTUAL, actualId);
      $('#estado-guardado').textContent = 'Guardado ✓';
    } catch (e) {
      $('#estado-guardado').textContent = '⚠ No se pudo guardar (¿espacio lleno?). Exportá una copia.';
    }
  }
  function tocar() {                         // marca la canción como modificada
    const c = actual();
    if (c) c.actualizado = Date.now();
    $('#estado-guardado').textContent = 'Guardando…';
    clearTimeout(timerGuardado);
    timerGuardado = setTimeout(guardarYa, 150);
  }
  function guardarPrefs() { localStorage.setItem(CLAVE_PREFS, JSON.stringify(prefs)); }

  // ---- Utilidades ------------------------------------------------------
  function descargar(nombre, contenido, tipo) {
    const url = URL.createObjectURL(new Blob([contenido], { type: tipo }));
    const a = document.createElement('a');
    a.href = url; a.download = nombre;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }
  const nombreArchivo = s => (s || 'cancion').replace(/[\\/:*?"<>|]+/g, '').trim() || 'cancion';

  // =====================================================================
  // DIBUJO DE LA HOJA (compartido por vista previa y lector)
  // =====================================================================
  // opc: { transp, notacion, clic (vista previa interactiva), registro }
  function htmlAcorde(raw, del, opc) {
    const ac = Teoria.parse(raw);
    if (!ac) return `<span class="sim">${esc(raw)}</span>`;
    const txt = Teoria.nombre(ac, { transp: opc.transp, notacion: opc.notacion });
    const d = opc.clic && del ? ` data-d="${opc.registro.push({ del }) - 1}"` : '';
    return `<span class="ac" data-ac="${esc(raw)}"${d}>${esc(txt)}</span>`;
  }

  function htmlChars(chars, opc) {
    if (!opc.clic) return esc(chars.map(c => c.c).join(''));
    return chars.map(c => `<span data-i="${opc.registro.push({ ins: c.ins, src: c.src }) - 1}">${esc(c.c)}</span>`).join('');
  }

  function htmlLinea(l, opc) {
    const conAcordes = l.segs.some(s => s.acorde !== null);
    // Cada segmento se corta por palabras, para que la línea pueda partirse
    // en pantallas angostas sin separar un acorde de su sílaba.
    const trozos = [];
    for (const s of l.segs) {
      let t = { acorde: s.acorde, del: s.del, chars: [] };
      s.chars.forEach((ch, k) => {
        t.chars.push(ch);
        const sig = s.chars[k + 1];
        if (ch.c === ' ' && sig && sig.c !== ' ') { trozos.push(t); t = { acorde: null, del: null, chars: [] }; }
      });
      if (t.acorde !== null || t.chars.length) trozos.push(t);
    }
    // Una "palabra" junta trozos hasta que uno termine en espacio (así
    // "can[G]ción" no se parte entre renglones).
    let html = '', pal = '';
    trozos.forEach((t, i) => {
      const ly = t.chars.length ? htmlChars(t.chars, opc) : ' ';
      const ch = t.acorde !== null ? htmlAcorde(t.acorde, t.del, opc) : '';
      pal += `<span class="seg"><span class="ch">${ch}</span><span class="ly">${ly}</span></span>`;
      const ult = t.chars[t.chars.length - 1];
      if (!ult || ult.c === ' ' || i === trozos.length - 1) { html += `<span class="pal">${pal}</span>`; pal = ''; }
    });
    if (opc.clic) {
      const i = opc.registro.push({ ins: l.fin, src: null }) - 1;
      html += `<span class="seg"><span class="ch"></span><span class="ly fin" data-i="${i}" title="Poner acorde al final">   </span></span>`;
    }
    return `<div class="linea${conAcordes ? '' : ' sin-acordes'}">${html}</div>`;
  }

  function htmlSoloAcordes(l, opc) {
    let fin = 0, html = '';
    l.items.forEach(it => {
      const hueco = Math.max(it.col - fin, fin ? 1 : 0);
      html += `<span style="margin-left:${(hueco * 0.6).toFixed(2)}em">${htmlAcorde(it.acorde, it.del, opc)}</span>`;
      fin = it.col + it.acorde.length;
    });
    return `<div class="linea solo-acordes"><span class="ch">${html}</span></div>`;
  }

  function renderHoja(c, opc) {
    const tono = c.tono ? Teoria.transponerTexto(c.tono, opc.transp || 0, { notacion: opc.notacion }) : '';
    const sub = [c.artista, tono && 'Tono: ' + tono, c.maqueta.bloques.length && `♩ ${c.maqueta.tempo} · ${c.maqueta.compas}`]
      .filter(Boolean).map(esc).join(' · ');
    let h = `<div class="titulo-cancion">${esc(c.titulo || 'Sin título')}</div><div class="sub-cancion">${sub || '&nbsp;'}</div><div class="cuerpo-cancion">`;
    const modelo = Parser.parse(c.texto || '');
    if (!c.texto.trim()) h += '<div class="vacio-msg">Todavía no hay letra.</div>';
    for (const l of modelo) {
      if (l.t === 'blanco') h += '<div class="vacia"></div>';
      else if (l.t === 'seccion') h += `<div class="seccion">${esc(l.texto)}</div>`;
      else if (l.t === 'acordes') h += htmlSoloAcordes(l, opc);
      else if (l.t === 'letra') h += htmlLinea(l, opc);
    }
    return h + '</div>';
  }

  // =====================================================================
  // LISTA DE CANCIONES
  // =====================================================================
  function renderLista() {
    const q = $('#buscar').value.trim().toLowerCase();
    const items = canciones.slice()
      .sort((a, b) => (a.titulo || '').localeCompare(b.titulo || '', 'es', { sensitivity: 'base' }))
      .filter(c => !q || `${c.titulo} ${c.artista} ${c.texto}`.toLowerCase().includes(q));
    $('#canciones').innerHTML = items.map(c =>
      `<li data-id="${c.id}" class="${c.id === actualId ? 'actual' : ''}"><div class="t">${esc(c.titulo || 'Sin título')}</div><div class="a">${esc(c.artista)}</div></li>`
    ).join('') || '<li class="a">Sin resultados</li>';
  }

  function seleccionar(id) {
    if (id === actualId) return;
    Sonido.parar();
    actualId = id;                      // primero la canción nueva: lo que sigue la usa
    finReproduccion();
    acordeActivo = null;
    editorMaqueta.reiniciar();          // el deshacer es por canción
    if (!SOLO_LECTOR) localStorage.setItem(CLAVE_ACTUAL, id);
    renderTodo();
    SongbookBeats.alAbrirCancion(actual());   // carga (u ofrece) su base de batería
    $('#lector-scroll').scrollTop = 0;
    $('#previa').scrollTop = 0;
  }

  function renderTodo() {
    renderLista();
    if (prefs.modo === 'editar' && !SOLO_LECTOR) {
      cargarEditor();
      renderPrevia();
      renderPaleta();
      renderMaqueta();
    } else if (prefs.modo === 'leer' || SOLO_LECTOR) {
      renderLector();
    }
  }

  // =====================================================================
  // EDITOR
  // =====================================================================
  function cargarEditor() {
    const c = actual();
    $('#m-titulo').value = c.titulo;
    $('#m-artista').value = c.artista;
    $('#m-tono').value = c.tono;
    if ($('#texto').value !== c.texto) $('#texto').value = c.texto;
  }

  let rafPrevia = 0;
  function renderPrevia() {
    cancelAnimationFrame(rafPrevia);
    rafPrevia = requestAnimationFrame(() => {
      registro = [];
      $('#previa').innerHTML = renderHoja(actual(), { transp: 0, notacion: 'original', clic: true, registro });
      $('#previa').classList.toggle('colocando', !!acordeActivo);
      $('#previa-cab').innerHTML = acordeActivo
        ? `Colocando <span class="pista">${esc(acordeActivo)}</span>: hacé clic sobre la sílaba · <b>Esc</b> para soltarlo`
        : 'Vista previa · clic en la letra = ir a ese lugar del texto · clic en un acorde = diagrama · clic derecho = borrarlo';
    });
  }

  // ---- Paleta de acordes --------------------------------------------
  const chip = a => `<button class="chip${a === acordeActivo ? ' activo' : ''}" data-chip="${esc(a)}" title="Clic: elegir para poner con el mouse · Doble clic: insertar en el cursor">${esc(a)}</button>`;
  function renderPaleta() {
    const c = actual();
    const usados = Parser.acordesUnicos(c.texto);
    const tono = c.tono || usados[0] || '';
    const primero = Teoria.parse(usados[0] || c.tono || '');
    const delTono = Teoria.acordesDelTono(tono, primero && primero.latina ? 'latina' : 'americana');
    $('#paleta-tono').innerHTML = delTono.map(chip).join(' ') || '<span class="rot">(escribí el tono arriba)</span>';
    $('#paleta-usados').innerHTML = usados.map(chip).join(' ') || '<span class="rot">—</span>';
  }

  function elegirAcorde(a) {
    acordeActivo = acordeActivo === a ? null : a;
    renderPaleta();
    renderPrevia();
  }

  // Reemplaza un tramo del texto conservando el "deshacer" (Ctrl+Z).
  function reemplazar(desde, hasta, nuevo) {
    const ta = $('#texto');
    const scroll = ta.scrollTop;
    ta.focus();
    ta.setSelectionRange(desde, hasta);
    let ok = false;
    try { ok = nuevo === '' ? document.execCommand('delete') : document.execCommand('insertText', false, nuevo); } catch (e) { ok = false; }
    if (!ok) {
      ta.setRangeText(nuevo, desde, hasta, 'end');
      ta.dispatchEvent(new Event('input'));
    }
    ta.scrollTop = scroll;
  }

  // Pone un acorde en una línea de acordes (formato "arriba"), en la columna col.
  function ponerEnLinea(linea, col, acorde) {
    const toks = [...linea.matchAll(/\S+/g)].map(m => ({ tok: m[0], col: m.index })).filter(t => t.col !== col);
    toks.push({ tok: acorde, col });
    toks.sort((a, b) => a.col - b.col);
    let out = '';
    for (const t of toks) out = out.padEnd(Math.max(t.col, out.length ? out.length + 1 : 0), ' ') + t.tok;
    return out;
  }

  function insertarAcorde(ins, acorde) {
    const v = $('#texto').value;
    if (ins.modo === 'b') {
      // Si esa sílaba ya tenía acorde, se reemplaza en vez de sumar otro.
      const previo = v.slice(0, ins.pos).match(/\[[^\]\n]*\]$/);
      const desde = previo ? ins.pos - previo[0].length : ins.pos;
      reemplazar(desde, ins.pos, '[' + acorde + ']');
    } else {
      const linea = v.slice(ins.ini, ins.ini + ins.len);
      reemplazar(ins.ini, ins.ini + ins.len, ponerEnLinea(linea, ins.col, acorde));
    }
  }

  function quitarAcorde(del) {
    const v = $('#texto').value;
    if (del.modo === 'b') { reemplazar(del.desde, del.hasta, ''); return; }
    const finLinea = v.indexOf('\n', del.ini);
    const fin = finLinea < 0 ? v.length : finLinea;
    const linea = v.slice(del.ini, fin);
    const nueva = (linea.slice(0, del.col) + ' '.repeat(del.len) + linea.slice(del.col + del.len)).replace(/\s+$/, '');
    if (!nueva.trim()) reemplazar(del.ini, Math.min(fin + 1, v.length), '');   // la línea quedó vacía: se saca
    else reemplazar(del.ini, fin, nueva);
  }

  // Lleva el cursor del texto a una posición y la hace visible.
  function irAlTexto(pos) {
    const ta = $('#texto');
    ta.focus();
    ta.setSelectionRange(pos, pos);
    const linea = ta.value.slice(0, pos).split('\n').length - 1;
    const alto = parseFloat(getComputedStyle(ta).lineHeight) || 22;
    ta.scrollTop = Math.max(0, linea * alto - ta.clientHeight / 3);
  }

  function transponerCancion(n) {
    const c = actual();
    const ta = $('#texto');
    reemplazar(0, ta.value.length, Parser.transponer(ta.value, n));
    if (c.tono) c.tono = Teoria.transponerTexto(c.tono, n);
    editorMaqueta.foto();
    c.maqueta.bloques.forEach(bl => { if (!Sonido.esSilencio(bl.acorde)) bl.acorde = Teoria.transponerTexto(bl.acorde, n); });
    $('#m-tono').value = c.tono;
    renderMaqueta(); renderPaleta(); tocar();
  }

  // =====================================================================
  // MAQUETA (bloques de acordes con duración — ver maqueta.js)
  // =====================================================================
  let editorMaqueta = null;      // se crea al arrancar (crearEditorMaqueta)

  function renderMaqueta() {
    const m = actual().maqueta;
    $('#maq-tempo').value = m.tempo;
    $('#maq-compas').value = m.compas;
    $('#maq-instrumento').value = m.instrumento;
    $('#maq-patron').value = m.patron;
    $('#maq-bajo').checked = m.bajo;
    $('#maq-metronomo').checked = m.metronomo;
    $('#maq-loop').checked = m.loop;
    $('#maq-zoom').value = prefs.zoomPulso;
    renderVolumenes();
    $('#maqueta').classList.toggle('cerrada', !prefs.maquetaAbierta);
    $('#maq-titulo').textContent = (prefs.maquetaAbierta ? '▾' : '▸') + ' Maqueta';
    if (prefs.maquetaAbierta) editorMaqueta.render();
  }

  // ---- Volúmenes ---------------------------------------------------------
  function aplicarMezcla() {
    const v = actual().maqueta.vol;
    Sonido.volumenes({ general: prefs.volGeneral, acordes: v.acordes, bajo: v.bajo, metronomo: v.metronomo });
  }
  function renderVolumenes() {
    const v = actual().maqueta.vol;
    const poner = (id, val) => { $('#' + id).value = val; $('#' + id + '-v').textContent = val; };
    poner('vol-general', prefs.volGeneral);
    poner('vol-acordes', v.acordes);
    poner('vol-bajo', v.bajo);
    poner('vol-metronomo', v.metronomo);
    $('#r-vol').value = prefs.volGeneral;
    aplicarMezcla();
  }

  // ---- Reproducción (compartida por editor y lector) -----------------
  let ultimoBloque = -1, ultimoAcorde = null;
  const enLector = () => prefs.modo === 'leer' || SOLO_LECTOR;

  function iniciarReproduccion(desde = 0) {
    const c = actual();
    const m = c.maqueta;
    if (!m.bloques.length) { alert('La maqueta está vacía. En el editor usá “Generar desde la letra”.'); return; }
    const lector = enLector();
    const transp = lector ? (prefs.transp[c.id] || 0) : 0;
    // En el editor se lee la maqueta en vivo (lo que se edita mientras suena
    // se escucha en la vuelta siguiente); en el lector, una copia transpuesta.
    const cfg = lector ? Object.assign({}, m, { transp }) : m;
    const fuente = lector ? (() => { const copia = m.bloques.map(b => Object.assign({}, b)); return () => copia; })() : () => actual().maqueta.bloques;
    aplicarMezcla();
    const arranque = Sonido.reproducir(fuente, cfg, () => finReproduccion(), desde);
    if (!arranque) return;
    // La batería (si el tema tiene su base, o si ya sonaba) arranca en el mismo
    // instante y al tempo de la maqueta.
    SongbookBeats.sincronizarInicio(arranque, m.tempo);
    ultimoBloque = -1; ultimoAcorde = undefined;
    $('#maq-play').textContent = '■ Parar';
    $('#r-play').textContent = '■ Parar';
    requestAnimationFrame(bucleReproduccion);
  }

  function finReproduccion() {
    $('#maq-play').textContent = '▶ Reproducir';
    $('#r-play').textContent = '▶ Maqueta';
    if (editorMaqueta) editorMaqueta.marcarSonando(null);
    if (window.SongbookBeats) SongbookBeats.sincronizarFin();
    $('#r-actual').textContent = '—';
    $('#r-diag').innerHTML = '';
    $('#r-siguiente').textContent = '';
    renderInfoReproductor();
  }

  function alternarReproduccion(desde) {
    if (Sonido.activo && desde == null) { Sonido.parar(); finReproduccion(); }
    else iniciarReproduccion(desde || 0);
  }

  function bucleReproduccion() {
    if (!Sonido.activo) { finReproduccion(); return; }
    const p = Sonido.posicion();
    const c = actual();
    const m = c.maqueta;
    if (!enLector()) editorMaqueta.marcarSonando(p);
    if (p && p.bloque !== ultimoBloque) {
      ultimoBloque = p.bloque;
      const ub = Sonido.ubicar(m.bloques);
      const pulsos = Sonido.pulsosPorCompas(m.compas);
      const bl = ub[p.bloque];
      if (bl) $('#r-info').textContent = `Compás ${Math.floor(bl.inicio / pulsos + 1e-6) + 1} de ${Math.ceil(Sonido.duracionTotal(m.bloques) / pulsos - 1e-6)}`;
      // El próximo acorde distinto (si "Repetir" está activo, da la vuelta)
      let sig = null;
      for (let k = 1; k <= ub.length; k++) {
        if (p.bloque + k >= ub.length && !m.loop) break;
        const e = ub[(p.bloque + k) % ub.length];
        if (!Sonido.esSilencio(e.acorde) && e.acorde !== p.acorde) { sig = e.acorde; break; }
      }
      const transp = enLector() ? (prefs.transp[c.id] || 0) : 0;
      const nombre = a => (a && Teoria.parse(a) ? Teoria.nombre(Teoria.parse(a), { transp, notacion: prefs.notacion }) : '—');
      $('#r-siguiente').innerHTML = sig ? `Sigue: <b>${esc(nombre(sig))}</b>` : '';
      if (p.acorde !== ultimoAcorde) {
        ultimoAcorde = p.acorde;
        $('#r-actual').textContent = nombre(p.acorde);
        $('#r-diag').innerHTML = p.acorde && !Sonido.esSilencio(p.acorde) ? miniDiagrama(p.acorde, transp, 56) : '';
      }
    }
    requestAnimationFrame(bucleReproduccion);
  }

  function renderInfoReproductor() {
    const c = actual();
    if (!c) return;                     // (por las dudas: sin canción no hay nada que mostrar)
    const m = c.maqueta;
    const compases = Math.ceil(Sonido.duracionTotal(m.bloques) / Sonido.pulsosPorCompas(m.compas) - 1e-6);
    $('#r-info').textContent = m.bloques.length
      ? `${compases} compases · ♩ ${m.tempo} · ${Sonido.INSTRUMENTOS[m.instrumento]?.nombre || ''}`
      : 'Esta canción no tiene maqueta (se arma en el editor)';
    $('#r-play').disabled = !m.bloques.length;
  }

  // =====================================================================
  // LECTOR
  // =====================================================================
  function miniDiagrama(a, transp, ancho = 64) {
    if (prefs.diag === 'piano') return Diagramas.svgPiano(a, transp, { ancho: Math.round(ancho * 1.7) });
    const v = Diagramas.guitarra(a, transp)[0];
    return v ? Diagramas.svgGuitarra(v, { ancho }) : '<div class="rot">?</div>';
  }

  function renderLector() {
    const c = actual();
    if (!c) return;
    const transp = prefs.transp[c.id] || 0;
    $('#l-transp-val').textContent = (transp > 0 ? '+' : '') + transp;
    const hoja = $('#hoja-lectura');
    hoja.style.fontSize = prefs.tam + 'px';
    hoja.classList.toggle('dos-col', prefs.columnas === 2);
    hoja.classList.toggle('sin-acordes-vis', prefs.ocultar);
    hoja.innerHTML = renderHoja(c, { transp, notacion: prefs.notacion, clic: false });
    const unicos = Parser.acordesUnicos(c.texto);
    $('#tira').innerHTML = prefs.diag === 'no' || prefs.ocultar ? '' : unicos.map(a => {
      const ac = Teoria.parse(a);
      return `<div class="mini" data-ac="${esc(a)}" title="Ver más grande"><div class="n">${esc(Teoria.nombre(ac, { transp, notacion: prefs.notacion }))}</div>${miniDiagrama(a, transp)}</div>`;
    }).join('');
    $('#l-notacion').value = prefs.notacion;
    $('#l-columnas').setAttribute('aria-pressed', prefs.columnas === 2);
    $('#l-ocultar').setAttribute('aria-pressed', prefs.ocultar);
    $$('[data-diag]').forEach(b => b.setAttribute('aria-pressed', b.dataset.diag === prefs.diag));
    $('#l-velocidad').value = prefs.velocidad;
    if (!Sonido.activo) renderInfoReproductor();
    renderVolumenes();
  }

  // ---- Desplazamiento automático -------------------------------------
  let animScroll = null;
  function alternarScroll() {
    if (animScroll) { cancelAnimationFrame(animScroll); animScroll = null; $('#l-scroll').textContent = '▶'; return; }
    const el = $('#lector-scroll');
    let ultimo = performance.now(), acumulado = 0;
    const paso = t => {
      acumulado += (t - ultimo) / 1000 * prefs.velocidad;
      ultimo = t;
      if (acumulado >= 1) { const px = Math.floor(acumulado); el.scrollTop += px; acumulado -= px; }
      if (el.scrollTop + el.clientHeight >= el.scrollHeight - 1) { animScroll = null; $('#l-scroll').textContent = '▶'; return; }
      animScroll = requestAnimationFrame(paso);
    };
    animScroll = requestAnimationFrame(paso);
    $('#l-scroll').textContent = '❚❚';
  }

  // =====================================================================
  // POPOVER DEL DIAGRAMA
  // =====================================================================
  let pop = null;   // { raw, transp, tipo, v, quitar, notacion }
  function abrirPopover(el, raw, transp, extra = {}) {
    if (!Teoria.parse(raw)) return;
    pop = {
      raw, transp, tipo: prefs.diag === 'piano' ? 'piano' : 'guitarra', v: 0,
      quitar: extra.quitar, notacion: extra.notacion || 'original',
    };
    dibujarPopover();
    const caja = $('#popover');
    caja.hidden = false;
    const r = el.getBoundingClientRect();
    const w = caja.offsetWidth, h = caja.offsetHeight;
    let top = r.bottom + 6;
    if (top + h > innerHeight - 8) top = Math.max(8, r.top - h - 6);
    caja.style.left = Math.max(8, Math.min(r.left, innerWidth - w - 8)) + 'px';
    caja.style.top = top + 'px';
  }

  function dibujarPopover() {
    const ac = Teoria.parse(pop.raw);
    const notacion = pop.notacion === 'latina' || (pop.notacion === 'original' && ac.latina) ? 'latina' : 'americana';
    const nombre = Teoria.nombre(ac, { transp: pop.transp, notacion: pop.notacion });
    const notas = Teoria.notas(ac, pop.transp).map(pc => Teoria.nombreNota(pc, notacion, ac.acc === 'b')).join(' · ');
    const vars = Diagramas.guitarra(pop.raw, pop.transp);
    let lienzo;
    if (pop.tipo === 'piano') lienzo = Diagramas.svgPiano(pop.raw, pop.transp, { ancho: 214 });
    else lienzo = vars.length ? Diagramas.svgGuitarra(vars[pop.v % vars.length], { ancho: 150 }) : '<span class="rot">Sin digitación</span>';
    $('#popover').innerHTML = `
      <div class="cab"><span class="nombre">${esc(nombre)}</span><button data-pop="cerrar" title="Cerrar">✕</button></div>
      <div class="pestanas">
        <button data-pop="guitarra" aria-pressed="${pop.tipo === 'guitarra'}">Guitarra</button>
        <button data-pop="piano" aria-pressed="${pop.tipo === 'piano'}">Piano</button>
      </div>
      <div class="notas">Notas: ${esc(notas)}</div>
      <div class="lienzo">${lienzo}</div>
      ${pop.tipo === 'guitarra' && vars.length > 1 ? `<div class="vars"><button data-pop="ant">◀</button> Posición ${pop.v % vars.length + 1} de ${vars.length} <button data-pop="sig">▶</button></div>` : ''}
      <div class="acciones">
        <button data-pop="escuchar">▶ Escuchar</button>
        ${pop.quitar != null ? '<button data-pop="quitar" class="peligro">Quitar de la letra</button>' : ''}
        ${!SOLO_LECTOR && prefs.modo === 'editar' ? '<button data-pop="elegir">Usar para colocar</button>' : ''}
      </div>`;
  }

  function cerrarPopover() { $('#popover').hidden = true; pop = null; }

  // =====================================================================
  // IMPORTAR / EXPORTAR
  // =====================================================================
  // Archivo de texto / ChordPro → canción (toma {title:}, {artist:}, {key:}, {tempo:}).
  function desdeTexto(txt, nombre) {
    const c = normalizar({ titulo: nombre.replace(/\.[^.]+$/, '') });
    const lineas = txt.replace(/\r\n?/g, '\n').split('\n').filter(l => {
      const m = l.trim().match(/^\{\s*(title|t|artist|a|subtitle|st|key|k|tempo|time)\s*:\s*(.*?)\s*\}$/i);
      if (!m) return true;
      const d = m[1].toLowerCase(), v = m[2];
      if (d === 'title' || d === 't') c.titulo = v;
      else if (d === 'artist' || d === 'a' || d === 'subtitle' || d === 'st') c.artista = v;
      else if (d === 'key' || d === 'k') c.tono = v;
      else if (d === 'tempo') c.maqueta.tempo = parseInt(v, 10) || c.maqueta.tempo;
      else if (d === 'time') c.maqueta.compas = v;
      return false;
    });
    while (lineas.length && !lineas[0].trim()) lineas.shift();
    c.texto = lineas.join('\n');
    return c;
  }

  function aTextoChordPro(c) {
    const cab = [
      c.titulo && `{title: ${c.titulo}}`, c.artista && `{artist: ${c.artista}}`, c.tono && `{key: ${c.tono}}`,
      `{tempo: ${c.maqueta.tempo}}`, `{time: ${c.maqueta.compas}}`,
    ].filter(Boolean).join('\n');
    return cab + '\n\n' + c.texto + '\n';
  }

  async function importar(archivo) {
    const txt = await archivo.text();
    if (/\.json$/i.test(archivo.name)) {
      let datos;
      try { datos = JSON.parse(txt); } catch (e) { alert('El archivo no es un JSON válido.'); return; }
      const lista = Array.isArray(datos) ? datos : (datos.canciones || [datos]);
      let n = 0;
      lista.forEach(s => {
        if (!s || typeof s.texto !== 'string') return;
        const c = normalizar(JSON.parse(JSON.stringify(s)));
        if (canciones.some(x => x.id === c.id)) c.id = nuevoId();
        canciones.push(c);
        n++;
      });
      alert(`Se importaron ${n} canciones.`);
    } else {
      const c = desdeTexto(txt, archivo.name);
      canciones.push(c);
      actualId = c.id;
    }
    guardarYa();
    renderTodo();
  }

  // =====================================================================
  // MODOS, PREFERENCIAS Y EVENTOS
  // =====================================================================
  function setModo(m) {
    if (SOLO_LECTOR) m = 'leer';
    if (!['editar', 'leer', 'bateria'].includes(m)) m = 'editar';
    if (m !== prefs.modo) Sonido.parar();
    prefs.modo = m;
    if (m !== 'bateria') prefs.modoCancion = m;     // adónde vuelve el mini-reproductor
    document.body.classList.toggle('modo-editar', m === 'editar');
    document.body.classList.toggle('modo-leer', m === 'leer');
    document.body.classList.toggle('modo-bateria', m === 'bateria');
    // La batería no se corta al cambiar de pestaña: sólo cambia lo que se ve
    if (m === 'bateria') SongbookBeats.mostrar();
    else { SongbookBeats.ocultar(); SongbookBeats.vistaCancionero(true); }
    $$('.modos button').forEach(b => b.classList.toggle('activo', b.dataset.modo === m));
    cerrarPopover();
    if (animScroll) alternarScroll();
    guardarPrefs();
    finReproduccion();
    renderTodo();
  }

  function aplicarPrefs() {
    document.body.classList.toggle('claro', prefs.tema === 'claro');
    $('#lista').classList.toggle('oculta', !prefs.lista);
  }

  function llenarSelects() {
    $('#maq-instrumento').innerHTML = Object.entries(Sonido.INSTRUMENTOS).map(([k, v]) => `<option value="${k}">${v.nombre}</option>`).join('');
    $('#maq-patron').innerHTML = Object.entries(Sonido.PATRONES).map(([k, v]) => `<option value="${k}">${v}</option>`).join('');
  }

  function enlazarEventos() {
    // ---- Barra superior
    $$('.modos button').forEach(b => b.addEventListener('click', () => setModo(b.dataset.modo)));
    $('#btn-lista').onclick = () => { prefs.lista = !prefs.lista; aplicarPrefs(); guardarPrefs(); };
    $('#btn-tema').onclick = () => { prefs.tema = prefs.tema === 'claro' ? 'oscuro' : 'claro'; aplicarPrefs(); guardarPrefs(); };
    $('#btn-ayuda').onclick = () => { $('#ayuda').hidden = false; };
    $('#ayuda-cerrar').onclick = () => { $('#ayuda').hidden = true; };
    $('#ayuda').onclick = e => { if (e.target.id === 'ayuda') $('#ayuda').hidden = true; };
    $('#btn-ventana-lector').onclick = () => {
      guardarYa();
      window.open(location.href.split('#')[0] + '#lector', 'cancionero-lector', 'width=900,height=1000');
    };

    // ---- Lista
    $('#buscar').addEventListener('input', renderLista);
    $('#canciones').addEventListener('click', e => {
      const li = e.target.closest('li[data-id]');
      if (!li) return;
      seleccionar(li.dataset.id);
      if (innerWidth <= 1000) { prefs.lista = false; aplicarPrefs(); }   // en celular, cerrar la lista
    });
    $('#btn-nueva').onclick = () => {
      const c = normalizar({ titulo: 'Nueva canción' });
      canciones.push(c);
      guardarYa();
      seleccionar(c.id);
      if (prefs.modo !== 'editar') setModo('editar');
      $('#m-titulo').focus(); $('#m-titulo').select();
    };
    $('#btn-duplicar').onclick = () => {
      const c = normalizar(JSON.parse(JSON.stringify(actual())));
      c.id = nuevoId(); c.titulo += ' (copia)';
      canciones.push(c); guardarYa(); seleccionar(c.id);
    };
    $('#btn-borrar').onclick = () => {
      const c = actual();
      if (!confirm(`¿Borrar “${c.titulo || 'Sin título'}”?\nNo se puede deshacer (salvo que tengas una copia exportada).`)) return;
      canciones = canciones.filter(x => x.id !== c.id);
      if (!canciones.length) canciones.push(normalizar({ titulo: 'Nueva canción' }));
      if (prefs.transp) { delete prefs.transp[c.id]; guardarPrefs(); }
      // Pasa directo a otra canción (antes se dejaba actualId en null y el
      // reproductor fallaba al buscar la maqueta de "ninguna canción").
      // La siguiente en el orden de la lista, o la anterior si era la última.
      const orden = canciones.slice().sort((a, b) => (a.titulo || '').localeCompare(b.titulo || '', 'es', { sensitivity: 'base' }));
      const sig = orden.find(x => (x.titulo || '').localeCompare(c.titulo || '', 'es', { sensitivity: 'base' }) >= 0) || orden[orden.length - 1];
      seleccionar(sig.id);
      guardarYa();
    };
    $('#btn-importar').onclick = () => $('#archivo').click();
    $('#archivo').onchange = async e => {
      for (const f of e.target.files) await importar(f);
      e.target.value = '';
    };
    $('#btn-exportar').onclick = () => {
      const hoy = new Date().toISOString().slice(0, 10);
      descargar(`cancionero-${hoy}.json`, JSON.stringify({ app: 'Cancionero', version: 1, exportado: new Date().toISOString(), canciones }, null, 2), 'application/json');
    };
    $('#btn-exportar-txt').onclick = () => {
      const c = actual();
      descargar(nombreArchivo(c.titulo) + '.txt', aTextoChordPro(c), 'text/plain;charset=utf-8');
    };
    $('#btn-imprimir').onclick = () => { setModo('leer'); setTimeout(() => window.print(), 100); };

    // ---- Editor: datos de la canción
    $('#m-titulo').addEventListener('input', e => { actual().titulo = e.target.value; tocar(); renderLista(); renderPrevia(); });
    $('#m-artista').addEventListener('input', e => { actual().artista = e.target.value; tocar(); renderLista(); renderPrevia(); });
    $('#m-tono').addEventListener('input', e => { actual().tono = e.target.value.trim(); tocar(); renderPaleta(); renderPrevia(); });
    $('#texto').addEventListener('input', e => {
      actual().texto = e.target.value;
      tocar(); renderPrevia(); renderPaleta();
    });

    // ---- Paleta
    $('#paleta').addEventListener('click', e => {
      const b = e.target.closest('[data-chip]');
      if (b) elegirAcorde(b.dataset.chip);
    });
    $('#paleta').addEventListener('dblclick', e => {
      const b = e.target.closest('[data-chip]');
      if (!b) return;
      const ta = $('#texto');
      reemplazar(ta.selectionStart, ta.selectionEnd, '[' + b.dataset.chip + ']');
      acordeActivo = null; renderPaleta(); renderPrevia();
    });
    $('#acorde-libre').addEventListener('keydown', e => {
      if (e.key !== 'Enter') return;
      const v = e.target.value.trim();
      if (!Teoria.parse(v)) { e.target.style.outline = '2px solid var(--peligro)'; return; }
      e.target.style.outline = '';
      acordeActivo = v; renderPaleta(); renderPrevia();
    });
    $('#acorde-libre').addEventListener('input', e => { e.target.style.outline = ''; });

    // ---- Vista previa interactiva
    $('#previa').addEventListener('click', e => {
      const ac = e.target.closest('.ac');
      if (ac && !acordeActivo) {
        abrirPopover(ac, ac.dataset.ac, 0, { quitar: ac.dataset.d != null ? +ac.dataset.d : null });
        return;
      }
      const el = e.target.closest('[data-i]') || (ac && ac.closest('.seg') && ac.closest('.seg').querySelector('[data-i]'));
      if (!el) return;
      const r = registro[+el.dataset.i];
      if (!r) return;
      if (acordeActivo) insertarAcorde(r.ins, acordeActivo);
      else if (r.src != null) irAlTexto(r.src);
    });
    $('#previa').addEventListener('contextmenu', e => {
      const ac = e.target.closest('.ac[data-d]');
      if (!ac) return;
      e.preventDefault();
      quitarAcorde(registro[+ac.dataset.d].del);
    });

    // ---- Herramientas del texto
    $('#btn-transp-menos').onclick = () => transponerCancion(-1);
    $('#btn-transp-mas').onclick = () => transponerCancion(1);
    $('#btn-a-corchetes').onclick = () => { const ta = $('#texto'); reemplazar(0, ta.value.length, Parser.aCorchetes(ta.value)); };
    $('#btn-a-arriba').onclick = () => { const ta = $('#texto'); reemplazar(0, ta.value.length, Parser.aArriba(ta.value)); };

    // ---- Maqueta
    $('#maq-titulo').onclick = () => { prefs.maquetaAbierta = !prefs.maquetaAbierta; guardarPrefs(); renderMaqueta(); };
    $('#maq-play').onclick = () => alternarReproduccion();
    const campo = (sel, prop, conv) => $(sel).addEventListener('change', e => {
      actual().maqueta[prop] = conv(e.target);
      tocar(); renderPrevia();
      if (prefs.maquetaAbierta) editorMaqueta.render();   // el compás cambia las barras; el tempo, la duración
    });
    campo('#maq-tempo', 'tempo', t => Math.max(30, Math.min(260, parseInt(t.value, 10) || 90)));
    $('#maq-tempo').addEventListener('input', e => { const v = parseInt(e.target.value, 10); if (v >= 30 && v <= 260) actual().maqueta.tempo = v; });
    campo('#maq-compas', 'compas', t => t.value);
    campo('#maq-instrumento', 'instrumento', t => t.value);
    campo('#maq-patron', 'patron', t => t.value);
    campo('#maq-bajo', 'bajo', t => t.checked);
    campo('#maq-metronomo', 'metronomo', t => t.checked);
    campo('#maq-loop', 'loop', t => t.checked);
    $('#maq-salida').addEventListener('change', async e => {
      const v = e.target.value;
      if (v === '?') {
        const r = await Sonido.listarSalidasMidi();
        if (r.error) { alert(r.error); e.target.value = ''; return; }
        if (!r.salidas.length) alert('No se encontró ninguna salida MIDI. Conectá un teclado o creá un puerto virtual con loopMIDI y volvé a buscar.');
        e.target.innerHTML = '<option value="">Sintetizador interno</option>' +
          r.salidas.map(s => `<option value="${esc(s.id)}">MIDI: ${esc(s.nombre)}</option>`).join('') +
          '<option value="?">Buscar salidas MIDI…</option>';
        e.target.value = '';
        Sonido.elegirSalidaMidi(null);
        return;
      }
      Sonido.elegirSalidaMidi(v || null);
      finReproduccion();
    });
    // ---- Volúmenes (el general vale para todo; los otros, por canción)
    const volumen = (id, alCambiar) => $('#' + id).addEventListener('input', e => {
      const v = +e.target.value;
      $('#' + id + '-v').textContent = v;
      alCambiar(v);
      aplicarMezcla();
    });
    volumen('vol-general', v => { prefs.volGeneral = v; $('#r-vol').value = v; guardarPrefs(); });
    volumen('vol-acordes', v => { actual().maqueta.vol.acordes = v; tocar(); });
    volumen('vol-bajo', v => { actual().maqueta.vol.bajo = v; tocar(); });
    volumen('vol-metronomo', v => { actual().maqueta.vol.metronomo = v; tocar(); });
    $('#r-vol').addEventListener('input', e => {
      prefs.volGeneral = +e.target.value;
      $('#vol-general').value = prefs.volGeneral;
      $('#vol-general-v').textContent = prefs.volGeneral;
      aplicarMezcla(); guardarPrefs();
    });

    // ---- Bloques
    $('#maq-zoom').addEventListener('input', e => editorMaqueta.setZoom(+e.target.value));
    $('#maq-agregar').onclick = () => editorMaqueta.agregarAlFinal();
    $('#maq-generar').onclick = () => {
      const c = actual();
      const acordes = Parser.acordesEnOrden(c.texto);
      if (!acordes.length) { alert('La letra todavía no tiene acordes.'); return; }
      if (c.maqueta.bloques.length && !confirm('¿Reemplazar la maqueta actual por los acordes de la letra?\n(Se puede deshacer con Ctrl+Z.)')) return;
      const dur = (parseFloat($('#maq-por-acorde').value) || 1) * Sonido.pulsosPorCompas(c.maqueta.compas);
      Sonido.parar(); finReproduccion();
      if (!prefs.maquetaAbierta) { prefs.maquetaAbierta = true; guardarPrefs(); renderMaqueta(); }
      editorMaqueta.reemplazarTodo(acordes.map(acorde => ({ acorde, dur })));
    };
    $('#maq-limpiar').onclick = () => {
      const m = actual().maqueta;
      if (!m.bloques.length || !confirm('¿Vaciar la maqueta?\n(Se puede deshacer con Ctrl+Z.)')) return;
      Sonido.parar(); finReproduccion();
      editorMaqueta.reemplazarTodo([]);
    };
    $('#maq-midi').onclick = () => {
      const c = actual();
      if (!c.maqueta.bloques.length) { alert('La maqueta está vacía.'); return; }
      aplicarMezcla();
      const bytes = Sonido.exportarMidi(c.maqueta.bloques, c.maqueta, c.titulo);
      descargar(nombreArchivo(c.titulo) + '.mid', bytes, 'audio/midi');
    };

    // ---- Lector
    const cambiarPref = (k, v) => { prefs[k] = v; guardarPrefs(); renderLector(); };
    const transpLector = d => {
      const c = actual();
      const t = ((prefs.transp[c.id] || 0) + d);
      prefs.transp[c.id] = t > 11 || t < -11 ? 0 : t;
      if (Sonido.activo) { Sonido.parar(); finReproduccion(); }
      guardarPrefs(); renderLector();
    };
    $('#l-transp-menos').onclick = () => transpLector(-1);
    $('#l-transp-mas').onclick = () => transpLector(1);
    $('#l-notacion').onchange = e => cambiarPref('notacion', e.target.value);
    $('#l-menos').onclick = () => cambiarPref('tam', Math.max(12, prefs.tam - 2));
    $('#l-mas').onclick = () => cambiarPref('tam', Math.min(48, prefs.tam + 2));
    $('#l-columnas').onclick = () => cambiarPref('columnas', prefs.columnas === 2 ? 1 : 2);
    $('#l-ocultar').onclick = () => cambiarPref('ocultar', !prefs.ocultar);
    $$('[data-diag]').forEach(b => b.addEventListener('click', () => cambiarPref('diag', b.dataset.diag)));
    $('#l-scroll').onclick = alternarScroll;
    $('#l-velocidad').addEventListener('input', e => { prefs.velocidad = +e.target.value; guardarPrefs(); });
    $('#l-pantalla').onclick = () => {
      if (document.fullscreenElement) document.exitFullscreen();
      else document.documentElement.requestFullscreen().catch(() => {});
    };
    $('#r-play').onclick = () => alternarReproduccion();
    const verAcorde = e => {
      const el = e.target.closest('.ac, .mini');
      if (!el) return;
      const c = actual();
      abrirPopover(el, el.dataset.ac, prefs.transp[c.id] || 0, { notacion: prefs.notacion });
    };
    $('#hoja-lectura').addEventListener('click', verAcorde);
    $('#tira').addEventListener('click', verAcorde);

    // ---- Popover
    $('#popover').addEventListener('click', e => {
      const b = e.target.closest('[data-pop]');
      if (!b || !pop) return;
      const acc = b.dataset.pop;
      if (acc === 'cerrar') return cerrarPopover();
      if (acc === 'guitarra' || acc === 'piano') pop.tipo = acc;
      if (acc === 'sig') pop.v++;
      if (acc === 'ant') pop.v = (pop.v + 999) % Math.max(1, Diagramas.guitarra(pop.raw, pop.transp).length);
      if (acc === 'escuchar') { Sonido.tocarAcorde(pop.raw, pop.transp, pop.tipo === 'piano' ? 'piano' : 'guitarra'); return; }
      if (acc === 'quitar') { const d = registro[pop.quitar]; cerrarPopover(); if (d) quitarAcorde(d.del); return; }
      if (acc === 'elegir') { const r = pop.raw; cerrarPopover(); acordeActivo = null; elegirAcorde(r); return; }
      dibujarPopover();
    });
    document.addEventListener('mousedown', e => {
      if (pop && !e.target.closest('#popover') && !e.target.closest('.ac, .mini')) cerrarPopover();
    });

    // ---- Teclado
    document.addEventListener('keydown', e => {
      if (e.key === 'Escape') {
        if (!$('#ayuda').hidden) { $('#ayuda').hidden = true; return; }
        if (pop) { cerrarPopover(); return; }
        if (acordeActivo) { acordeActivo = null; renderPaleta(); renderPrevia(); return; }
      }
      const escribiendo = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName);
      if (escribiendo) return;
      if (prefs.modo === 'leer' && e.key === ' ') { e.preventDefault(); alternarScroll(); return; }
      if (prefs.modo === 'editar' && !SOLO_LECTOR) {
        // Espacio = reproducir / parar la maqueta (si no se está escribiendo)
        if (e.key === ' ') { e.preventDefault(); alternarReproduccion(); return; }
        // Atajos de la maqueta (mover, duración, borrar, deshacer…)
        if (prefs.maquetaAbierta && editorMaqueta.teclado(e)) e.preventDefault();
      }
    });

    // ---- Sincronización entre ventanas (editor → lector)
    window.addEventListener('storage', e => {
      if (!SOLO_LECTOR) return;           // sólo la ventana lectora escucha
      if (e.key === CLAVE) {
        try { canciones = (JSON.parse(e.newValue) || []).map(normalizar); } catch (err) { return; }
        if (!actual() && canciones.length) actualId = canciones[0].id;
        renderLista(); renderLector();
      }
      if (e.key === CLAVE_ACTUAL && e.newValue && $('#seguir-editor').checked && e.newValue !== actualId) {
        Sonido.parar(); finReproduccion();
        actualId = e.newValue;
        renderLista(); renderLector();
        SongbookBeats.alAbrirCancion(actual());
        $('#lector-scroll').scrollTop = 0;
      }
    });

    window.addEventListener('beforeunload', () => { if (!SOLO_LECTOR) guardarYa(); });
  }

  // ---- Arranque --------------------------------------------------------
  cargar();
  // En pantallas angostas la lista se abre con ☰ (no tapa la canción al arrancar).
  if (innerWidth <= 1000) prefs.lista = false;
  if (SOLO_LECTOR) {
    document.body.classList.add('solo-lector');
    document.title = 'Cancionero — Lector';
  }
  aplicarPrefs();
  llenarSelects();
  editorMaqueta = crearEditorMaqueta({
    $, $$, esc, actual, tocar, prefs, guardarPrefs,
    alCambiar: () => renderPrevia(),
    tocarDesde: i => { Sonido.parar(); iniciarReproduccion(i); },
  });
  enlazarEventos();

  // ---- Caja de ritmos (js/bateria.js) ------------------------------------
  SongbookBeats.montar({
    contenedor: SOLO_LECTOR ? null : $('#drum-machine-app'),
    soloReproduccion: SOLO_LECTOR,
    obtenerContexto: Sonido.contexto,           // mismo AudioContext que la maqueta → sincronía exacta
    irAEditar: () => setModo('bateria'),
    irAlCancionero: () => setModo(prefs.modoCancion || 'editar'),
    cancionActual: () => {
      const c = actual();
      return c ? { id: c.id, titulo: c.titulo || 'Sin título', beatId: c.beatId } : null;
    },
    asignarACancion: id => {
      const c = actual();
      if (!c || SOLO_LECTOR) return;
      c.beatId = id || null;
      tocar();
    },
  });
  // Un enlace de "Copiar URL" de la batería abre directo en la caja de ritmos
  const beatEnUrl = !SOLO_LECTOR && location.hash.startsWith('#beat=') && SongbookBeats.cargarDesdeURL(location.hash);
  if (beatEnUrl) history.replaceState(null, '', location.pathname + location.search);
  // (también si se pega el enlace en esta misma pestaña: ahí sólo cambia el #)
  window.addEventListener('hashchange', () => {
    if (SOLO_LECTOR || !location.hash.startsWith('#beat=')) return;
    if (SongbookBeats.cargarDesdeURL(location.hash)) setModo('bateria');
    history.replaceState(null, '', location.pathname + location.search);
  });
  setModo(SOLO_LECTOR ? 'leer' : beatEnUrl ? 'bateria' : (prefs.modo || 'editar'));
  SongbookBeats.alAbrirCancion(actual());

  // ---- Funcionar sin internet (cuando se abre desde la web, no con doble clic) ----
  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
    navigator.serviceWorker.register('sw.js').catch(e => console.warn('Sin modo offline:', e));
  }
})();
