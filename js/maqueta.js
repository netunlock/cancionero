// =====================================================================
// maqueta.js — Editor de la maqueta: línea de tiempo con bloques
// ---------------------------------------------------------------------
// Cada bloque es un acorde con su duración en pulsos (en 4/4: 4 = un
// compás, 2 = medio, 1 = negra, 0.5 = corchea). El ancho del bloque es
// proporcional a lo que dura, y las líneas marcan pulsos y compases.
//
// Con el mouse:  clic = elegir · arrastrar = mover (Ctrl = copiar)
//                borde derecho = estirar/achicar (Shift = de a ¼ de pulso)
//                doble clic = escuchar el acorde
// Con el teclado (con un bloque elegido):
//   ← →  elegir anterior/siguiente     Ctrl+← →  mover el bloque
//   + −  más/menos medio pulso          Supr      borrar
//   Ctrl+D duplicar   Ctrl+Z / Ctrl+Y deshacer / rehacer
//   escribir una letra (A-G, Do, Re…) cambia el acorde · Enter = siguiente
// =====================================================================
function crearEditorMaqueta(api) {
  // api: { $, $$, esc, actual(), tocar(), prefs, guardarPrefs(), alCambiar(), tocarDesde(i) }
  const { $, $$, esc } = api;
  let sel = null;                       // índice del bloque elegido
  let historial = [], rehechos = [];    // deshacer / rehacer (fotos de la lista)
  let gesto = null;                     // arrastre en curso
  let histDeEdicion = false;            // ya se guardó foto al empezar a escribir el acorde

  const mq = () => api.actual().maqueta;
  const bloques = () => mq().bloques;
  const pulsos = () => Sonido.pulsosPorCompas(mq().compas);
  const denominador = () => parseInt(String(mq().compas).split('/')[1] || '4', 10);
  const anchoPulso = () => api.prefs.zoomPulso || 40;
  const EPS = 1e-6;
  const igual = (a, b) => Math.abs(a - b) < EPS;
  const redondear = d => Math.max(Sonido.DUR_MIN, Math.min(64, Math.round(d * 4) / 4));

  // ---- Nombres de duraciones ------------------------------------------
  function etiquetaDur(d) {
    const p = pulsos(), den = denominador();
    if (igual(d % p, 0) || igual(d % p, p)) { const c = Math.round(d / p); return c === 1 ? '1 compás' : `${c} compases`; }
    if (igual(d, p / 2)) return '½ compás';
    if (den === 4) {
      const nombres = { 0.25: 'semicorchea', 0.5: 'corchea', 0.75: 'corchea c/p', 1: 'negra', 1.5: 'negra c/p', 2: 'blanca', 3: 'blanca c/p' };
      if (nombres[d]) return nombres[d];
    }
    const txt = String(+d.toFixed(2)).replace('.', ',');
    return `${txt} ${igual(d, 1) ? 'pulso' : 'pulsos'}`;
  }
  function duracionesRapidas() {
    const p = pulsos(), cuarto = denominador() === 4;
    return [[2 * p, '2 compases'], [p, '1 compás'], [p / 2, '½ compás'], [1, cuarto ? 'Negra' : '1 pulso'], [0.5, cuarto ? 'Corchea' : '½ pulso']];
  }

  // ---- Deshacer / rehacer ---------------------------------------------
  function foto() {
    historial.push(JSON.stringify(bloques()));
    if (historial.length > 100) historial.shift();
    rehechos = [];
  }
  function deshacer() {
    if (!historial.length) return;
    rehechos.push(JSON.stringify(bloques()));
    mq().bloques = JSON.parse(historial.pop());
    acotarSel();
    cambio();
  }
  function rehacer() {
    if (!rehechos.length) return;
    historial.push(JSON.stringify(bloques()));
    mq().bloques = JSON.parse(rehechos.pop());
    acotarSel();
    cambio();
  }
  function acotarSel() {
    const n = bloques().length;
    if (!n) sel = null;
    else if (sel != null) sel = Math.max(0, Math.min(sel, n - 1));
  }
  function reiniciar() { historial = []; rehechos = []; sel = null; gesto = null; }
  function cambio() { api.tocar(); render(); if (api.alCambiar) api.alCambiar(); }

  // ---- Operaciones sobre bloques ----------------------------------------
  function insertar(pos, bl, editar) {
    foto();
    bloques().splice(pos, 0, bl);
    sel = pos;
    cambio();
    if (editar) enfocarAcorde();
  }
  function borrar(i) {
    if (i == null || !bloques()[i]) return;
    foto();
    bloques().splice(i, 1);
    sel = i;
    acotarSel();
    cambio();
  }
  // hacia = lugar de inserción (0..largo) en la lista ANTES de sacar el bloque
  function mover(desde, hacia, copiar) {
    const b = bloques();
    if (hacia < 0 || hacia > b.length) return;
    foto();
    const bl = copiar ? Object.assign({}, b[desde]) : b.splice(desde, 1)[0];
    if (!copiar && hacia > desde) hacia--;
    b.splice(hacia, 0, bl);
    sel = hacia;
    cambio();
  }
  function setDur(i, d) {
    const bl = bloques()[i];
    if (!bl) return;
    d = redondear(d);
    if (igual(d, bl.dur)) return;
    foto();
    bl.dur = d;
    cambio();
  }
  function partir(i) {
    const bl = bloques()[i];
    if (!bl || bl.dur < 0.5) return;
    foto();
    const mitad = redondear(bl.dur / 2);
    bloques().splice(i, 1, { acorde: bl.acorde, dur: mitad }, { acorde: bl.acorde, dur: redondear(bl.dur - mitad) });
    sel = i + 1;
    cambio();
  }
  function seleccionar(i) {
    sel = i == null || !bloques()[i] ? null : i;
    render();
  }
  function escuchar(i) {
    const bl = bloques()[i];
    if (bl && !Sonido.esSilencio(bl.acorde)) Sonido.tocarAcorde(bl.acorde, 0, mq().instrumento === 'guitarra' ? 'guitarra' : mq().instrumento);
  }
  function enfocarAcorde(textoInicial) {
    const inp = $('#bl-acorde');
    inp.focus();
    if (textoInicial != null) { inp.value = textoInicial; inp.dispatchEvent(new Event('input')); }
    else inp.select();
  }

  // ---- Dibujo -------------------------------------------------------------
  function render() {
    const cont = $('#linea-tiempo');
    const p = pulsos(), w = anchoPulso();
    // El ancho de la línea es un número entero de compases: así cada renglón
    // empieza en un compás (como en una partitura).
    const disponible = Math.max(0, $('#lt-marco').clientWidth - 4);
    const porRenglon = Math.max(1, Math.floor(disponible / (p * w)));
    cont.style.width = porRenglon * p * w + 'px';
    const ub = Sonido.ubicar(bloques());
    cont.innerHTML = ub.map(bl => {
      const sil = Sonido.esSilencio(bl.acorde);
      const valido = sil || !!Teoria.parse(bl.acorde);
      const iniC = igual(bl.inicio / p, Math.round(bl.inicio / p));
      // Líneas de compás que caen ADENTRO del bloque (acordes que cruzan la barra)
      let cruces = '';
      for (let x = (Math.floor(bl.inicio / p + EPS) + 1) * p; x < bl.inicio + bl.dur - EPS; x += p) {
        cruces += `<i class="cruce" style="left:${((x - bl.inicio) * w).toFixed(1)}px"></i>`;
      }
      const desfase = ((bl.inicio % 1) * w).toFixed(1);
      const clases = ['bloque', bl.i === sel && 'sel', sil && 'silencio', !valido && 'invalido', iniC && 'inicio-compas'].filter(Boolean).join(' ');
      const titulo = `${sil ? 'Silencio' : bl.acorde} · ${etiquetaDur(bl.dur)} · compás ${Math.floor(bl.inicio / p + EPS) + 1}`;
      return `<div class="${clases}" data-i="${bl.i}" style="width:${bl.dur * w}px;--pulso:${w}px;background-position:${-desfase}px 0" title="${esc(titulo)}">` +
        (iniC ? `<span class="nc">${Math.round(bl.inicio / p) + 1}</span>` : '') +
        `<span class="nom">${esc(sil ? '—' : bl.acorde)}</span><span class="dur">${esc(etiquetaDur(bl.dur))}</span>` +
        `${cruces}<span class="cabezal"></span><span class="tirador"></span></div>`;
    }).join('') || '<div class="lt-vacia">Todavía no hay acordes. Usá “Generar desde la letra” o “+ Acorde al final”.</div>';
    renderHerramientas();
    renderResumen();
  }

  function renderHerramientas() {
    const bl = sel != null ? bloques()[sel] : null;
    $('#maq-herr').classList.toggle('inactivo', !bl);
    $('#bl-duraciones').innerHTML = duracionesRapidas().map(([d, t]) =>
      `<button data-dur="${d}" data-req aria-pressed="${!!bl && igual(bl.dur, d)}">${t}</button>`).join('');
    const inp = $('#bl-acorde');
    if (bl) {
      if (document.activeElement !== inp) inp.value = Sonido.esSilencio(bl.acorde) ? '' : bl.acorde;
      $('#bl-dur-val').textContent = etiquetaDur(bl.dur);
      $('#bl-pos').textContent = `Bloque ${sel + 1} de ${bloques().length}`;
    } else {
      if (document.activeElement !== inp) inp.value = '';
      $('#bl-dur-val').textContent = '—';
      $('#bl-pos').textContent = bloques().length ? 'Hacé clic en un bloque' : '';
    }
    $$('#maq-herr [data-req]').forEach(b => { b.disabled = !bl; });
    $('#maq-deshacer').disabled = !historial.length;
    $('#maq-rehacer').disabled = !rehechos.length;
  }

  function renderResumen() {
    const total = Sonido.duracionTotal(bloques());
    const p = pulsos();
    const seg = total * 60 / Math.max(30, mq().tempo || 90);
    const mmss = `${Math.floor(seg / 60)}:${String(Math.round(seg % 60)).padStart(2, '0')}`;
    const enteros = Math.floor(total / p + EPS);
    const resto = +(total - enteros * p).toFixed(2);
    const compases = `${enteros} ${enteros === 1 ? 'compás' : 'compases'}` + (resto > EPS ? ` y ${String(resto).replace('.', ',')} ${resto === 1 ? 'pulso' : 'pulsos'}` : '');
    $('#maq-resumen').textContent = bloques().length
      ? `${bloques().length} acordes · ${compases} · ${mmss}` + (resto > EPS ? ' · ⚠ el último compás quedó incompleto' : '')
      : '';
  }

  // Marca el bloque que suena y mueve el cabezal (lo llama el bucle de reproducción).
  function marcarSonando(p) {
    const previo = $('#linea-tiempo .bloque.sonando');
    const el = p ? $(`#linea-tiempo .bloque[data-i="${p.bloque}"]`) : null;
    if (previo && previo !== el) previo.classList.remove('sonando');
    if (!el) return;
    if (!el.classList.contains('sonando')) { el.classList.add('sonando'); el.scrollIntoView({ block: 'nearest' }); }
    el.querySelector('.cabezal').style.left = (p.avance * el.clientWidth).toFixed(1) + 'px';
  }

  // ---- Arrastrar: mover y estirar --------------------------------------------
  function destinoEn(x, y) {
    const el = document.elementFromPoint(x, y);
    const b = el && el.closest('#linea-tiempo .bloque');
    if (!b) return null;
    const r = b.getBoundingClientRect();
    const despues = x > r.left + r.width / 2;
    return { pos: +b.dataset.i + (despues ? 1 : 0), r, despues };
  }
  function mostrarIndicador(dest) {
    const ind = $('#lt-indicador');
    if (!dest) { ind.hidden = true; return; }
    const marco = $('#lt-marco').getBoundingClientRect();
    ind.hidden = false;
    ind.style.left = ((dest.despues ? dest.r.right : dest.r.left) - marco.left + $('#lt-marco').scrollLeft - 2) + 'px';
    ind.style.top = (dest.r.top - marco.top + $('#lt-marco').scrollTop - 3) + 'px';
    ind.style.height = (dest.r.height + 6) + 'px';
  }

  function enlazar() {
    const cont = $('#linea-tiempo');
    cont.addEventListener('pointerdown', e => {
      const b = e.target.closest('.bloque');
      if (!b || e.button !== 0) return;
      const i = +b.dataset.i;
      gesto = e.target.closest('.tirador')
        ? { tipo: 'estirar', i, x0: e.clientX, d0: bloques()[i].dur, el: b, conFoto: false }
        : { tipo: 'clic', i, x0: e.clientX, y0: e.clientY, el: b };
      cont.setPointerCapture(e.pointerId);
      if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
      e.preventDefault();
    });
    cont.addEventListener('pointermove', e => {
      if (!gesto) return;
      if (gesto.tipo === 'estirar') {
        const w = anchoPulso(), paso = e.shiftKey ? 0.25 : 0.5;
        const d = Math.max(paso, Math.round((gesto.d0 + (e.clientX - gesto.x0) / w) / paso) * paso);
        const bl = bloques()[gesto.i];
        if (!igual(d, bl.dur)) {
          if (!gesto.conFoto) { foto(); gesto.conFoto = true; }
          bl.dur = d;
          gesto.el.style.width = d * w + 'px';
          gesto.el.querySelector('.dur').textContent = etiquetaDur(d);
        }
        return;
      }
      if (gesto.tipo === 'clic' && Math.hypot(e.clientX - gesto.x0, e.clientY - gesto.y0) > 6) {
        gesto.tipo = 'mover';
        gesto.el.classList.add('arrastrando');
        cont.classList.add('moviendo');
      }
      if (gesto.tipo === 'mover') {
        const d = destinoEn(e.clientX, e.clientY);
        if (d) gesto.destino = d;
        gesto.copiar = e.ctrlKey || e.altKey;
        cont.classList.toggle('copiando', gesto.copiar);
        mostrarIndicador(gesto.destino);
      }
    });
    const terminar = e => {
      if (!gesto) return;
      const g = gesto;
      gesto = null;
      mostrarIndicador(null);
      cont.classList.remove('moviendo', 'copiando');
      if (g.tipo === 'estirar') { sel = g.i; if (g.conFoto) cambio(); else render(); return; }
      if (g.tipo === 'clic') { seleccionar(g.i); return; }
      if (g.tipo === 'mover') {
        g.el.classList.remove('arrastrando');
        const copiar = e.type === 'pointerup' && (e.ctrlKey || e.altKey);
        if (e.type === 'pointerup' && g.destino && (copiar || (g.destino.pos !== g.i && g.destino.pos !== g.i + 1))) mover(g.i, g.destino.pos, copiar);
        else render();
      }
    };
    cont.addEventListener('pointerup', terminar);
    cont.addEventListener('pointercancel', terminar);
    cont.addEventListener('dblclick', e => {
      const b = e.target.closest('.bloque');
      if (b && !e.target.closest('.tirador')) escuchar(+b.dataset.i);
    });
    // Al cambiar el tamaño de la ventana se recalculan los renglones.
    window.addEventListener('resize', () => { if (document.body.classList.contains('modo-editar')) render(); });

    // ---- Barra de herramientas del bloque
    const inp = $('#bl-acorde');
    inp.addEventListener('focus', () => { histDeEdicion = false; });
    inp.addEventListener('input', () => {
      const bl = bloques()[sel];
      if (!bl) return;
      const v = inp.value.trim();
      const ok = !v || Sonido.esSilencio(v) || Teoria.parse(v);
      inp.classList.toggle('invalido', !ok);
      if (!ok) return;
      if (!histDeEdicion) { foto(); histDeEdicion = true; }
      bl.acorde = Sonido.esSilencio(v) ? '' : v;
      api.tocar(); render();
    });
    inp.addEventListener('keydown', e => {
      if (e.key === 'Enter') {
        e.preventDefault();
        if (sel == null) return;
        // Enter = pasar al siguiente (si es el último, se agrega otro igual)
        if (sel >= bloques().length - 1) insertar(sel + 1, Object.assign({}, bloques()[sel]), true);
        else { sel++; render(); enfocarAcorde(); }
        histDeEdicion = false;
      } else if (e.key === 'Escape') {
        inp.blur();
      } else if (e.key === 'Tab') {
        // Tab / Shift+Tab recorren los bloques sin salir del campo
        e.preventDefault();
        if (sel == null) return;
        sel = Math.max(0, Math.min(bloques().length - 1, sel + (e.shiftKey ? -1 : 1)));
        render(); enfocarAcorde(); histDeEdicion = false;
      }
    });

    $('#maq-herr').addEventListener('click', e => {
      const b = e.target.closest('button');
      if (!b || b.disabled) return;
      const bl = bloques()[sel];
      if (b.dataset.dur) { setDur(sel, parseFloat(b.dataset.dur)); return; }
      switch (b.id) {
        case 'bl-menos': setDur(sel, bl.dur - 0.5); break;
        case 'bl-mas': setDur(sel, bl.dur + 0.5); break;
        case 'bl-izq': if (sel > 0) mover(sel, sel - 1); break;
        case 'bl-der': if (sel < bloques().length - 1) mover(sel, sel + 2); break;
        case 'bl-antes': insertar(sel, { acorde: '', dur: bl.dur }, true); break;
        case 'bl-despues': insertar(sel + 1, { acorde: '', dur: bl.dur }, true); break;
        case 'bl-duplicar': insertar(sel + 1, Object.assign({}, bl)); break;
        case 'bl-partir': partir(sel); break;
        case 'bl-silencio': foto(); bl.acorde = ''; cambio(); break;
        case 'bl-borrar': borrar(sel); break;
        case 'bl-oir': escuchar(sel); break;
        case 'bl-desde': api.tocarDesde(sel); break;
        case 'maq-deshacer': deshacer(); break;
        case 'maq-rehacer': rehacer(); break;
        default: break;
      }
    });
  }

  // ---- Teclado (lo llama app.js cuando no se está escribiendo en un campo) --
  function teclado(e) {
    const ctrl = e.ctrlKey || e.metaKey;
    if (ctrl && (e.key === 'z' || e.key === 'Z') && !e.shiftKey) { deshacer(); return true; }
    if (ctrl && (e.key === 'y' || ((e.key === 'z' || e.key === 'Z') && e.shiftKey))) { rehacer(); return true; }
    if (sel == null) return false;
    const n = bloques().length;
    switch (e.key) {
      case 'ArrowLeft':
        if (ctrl) { if (sel > 0) mover(sel, sel - 1); } else seleccionar(Math.max(0, sel - 1));
        return true;
      case 'ArrowRight':
        if (ctrl) { if (sel < n - 1) mover(sel, sel + 2); } else seleccionar(Math.min(n - 1, sel + 1));
        return true;
      case 'Delete': case 'Backspace': borrar(sel); return true;
      case '+': case '=': setDur(sel, bloques()[sel].dur + 0.5); return true;
      case '-': case '_': setDur(sel, bloques()[sel].dur - 0.5); return true;
      case 'Enter': enfocarAcorde(); return true;
      case 'Escape': seleccionar(null); return true;
      default: break;
    }
    if (ctrl && (e.key === 'd' || e.key === 'D')) { insertar(sel + 1, Object.assign({}, bloques()[sel])); return true; }
    // Una letra de nota empieza a escribir el acorde (A-G o Do, Re, Mi, Fa, Sol, La, Si)
    if (!ctrl && !e.altKey && e.key.length === 1 && /[a-gA-GrRmMsSlLnN]/.test(e.key)) {
      enfocarAcorde(e.key.toUpperCase());
      return true;
    }
    return false;
  }

  // Bloques nuevos desde fuera (generar desde la letra, agregar al final).
  function reemplazarTodo(nuevos) {
    foto();
    bloques().splice(0, bloques().length, ...nuevos);
    sel = null;
    cambio();
  }
  function agregarAlFinal() {
    const b = bloques();
    const ultimo = b[b.length - 1];
    insertar(b.length, { acorde: '', dur: ultimo ? ultimo.dur : pulsos() }, true);
  }
  function setZoom(px) { api.prefs.zoomPulso = px; api.guardarPrefs(); render(); }

  enlazar();
  return {
    render, reiniciar, marcarSonando, teclado, reemplazarTodo, agregarAlFinal, setZoom, foto,
    get seleccionado() { return sel; },
  };
}
