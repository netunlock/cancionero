// =====================================================================
// bateria.js — Caja de ritmos del cancionero (módulo autocontenido)
// ---------------------------------------------------------------------
// Un solo archivo con su CSS, su HTML y su JS. No depende del resto del
// cancionero: se monta en un contenedor (#drum-machine-app) y habla con
// la app sólo a través de las opciones de montar() y de la API pública
// window.SongbookBeats (ver el final del archivo).
//
//  - Sonido 100 % sintetizado con Web Audio (bombo, redoblante, hi-hats,
//    ride, crash y toms): 0 MB de muestras.
//  - Secuenciador de 16 pasos (4/4) con lookahead sobre currentTime.
//  - Patrones A (base), B (variación) y Fill (redoble), swing, acentos y
//    ghost notes, mute/solo por pista.
//  - Biblioteca de beats en localStorage, exportar/importar JSON, MIDI
//    (Format 0, canal 10 General MIDI) y enlace para compartir.
//  - Mini-reproductor flotante para seguir tocando sobre el cancionero.
// =====================================================================
(() => {
  'use strict';

  // ---- Pistas (de arriba hacia abajo en la grilla) -------------------
  const PISTAS = [
    { id: 'crash', nombre: 'Crash', midi: 49, pieza: 'crash' },
    { id: 'hhAbierto', nombre: 'Hi-hat abierto', midi: 46, pieza: 'hh' },
    { id: 'hhCerrado', nombre: 'Hi-hat cerrado', midi: 42, pieza: 'hh' },
    { id: 'ride', nombre: 'Ride', midi: 51, pieza: 'ride' },
    { id: 'tomAgudo', nombre: 'Tom agudo', midi: 48, pieza: 'tomAgudo' },
    { id: 'tomGrave', nombre: 'Tom grave', midi: 43, pieza: 'tomGrave' },
    { id: 'redoblante', nombre: 'Redoblante', midi: 38, pieza: 'redoblante' },
    { id: 'bombo', nombre: 'Bombo', midi: 36, pieza: 'bombo' },
  ];
  const PASOS = 16;
  // Cada paso se guarda como un carácter: - apagado · g ghost · x normal · X acento
  const SIMBOLOS = '-gxX';
  const VELOCIDAD = [0, 0.3, 0.72, 1];
  const VEL_MIDI = [0, 40, 92, 122];
  const VARIACIONES = { A: 'Base (A)', B: 'Variación (B)', F: 'Fill' };

  // =====================================================================
  // GENRES_DB — el "cerebro": un preset por género. Para agregar un
  // género alcanza con sumar una entrada acá (las pistas que no se
  // escriben quedan en silencio; los textos cortos se completan con -).
  //   paso:  1 e & a 2 e & a 3 e & a 4 e & a
  //          0 1 2 3 4 5 6 7 8 9 ...       15
  // =====================================================================
  const GENRES_DB = {
    rockandroll: {
      nombre: 'Rock and Roll / Rock clásico', bpm: 150, swing: 30, swingEn: 8,
      A: { hhCerrado: 'X-x-X-x-X-x-X-x-', redoblante: '----X-------X---', bombo: 'x-----x-x-------' },
      B: { ride: 'X-x-X-x-X-x-X-x-', hhCerrado: '----x-------x---', redoblante: '----X-------X-g-', bombo: 'x-----x-x-x-----' },
      F: { hhCerrado: 'X-x-', redoblante: '----XxXx', tomAgudo: '--------XxXx', tomGrave: '------------XxXx', bombo: 'x' },
    },
    hardrock: {
      nombre: 'Hard Rock', bpm: 120, swing: 0, swingEn: 16, kit: 'hardrock80',   // kit propio del género
      A: { hhCerrado: 'X-x-X-x-X-x-X-x-', redoblante: '----X-------X---', bombo: 'x-x-----x-x---x-' },
      B: { crash: 'X', ride: 'X-x-X-x-X-x-X-x-', redoblante: '----X-------X---', bombo: 'x-x---x-x-x---x-' },
      F: { hhCerrado: 'X-x-X-x-', redoblante: '--------Xx--Xx', tomAgudo: '----------Xx', tomGrave: '--------------Xx', bombo: 'x-x-----x---x' },
    },
    blues: {
      nombre: 'Blues / Slow Blues', bpm: 72, swing: 35, swingEn: 8,
      A: { ride: 'X-x-X-x-X-x-X-x-', hhCerrado: '----x-------x---', redoblante: '----X-------X---', bombo: 'x-------x-----x-' },
      B: { hhCerrado: 'X-x-X-x-X-x-X-x-', redoblante: '--g-X-g---g-X---', bombo: 'x-----x-x-------' },
      F: { ride: 'X', redoblante: '----x-x-X-x-', tomAgudo: '------------x', tomGrave: '--------------x', bombo: 'x' },
    },
    reggae: {
      nombre: 'Reggae (One Drop)', bpm: 76, swing: 30, swingEn: 8,
      A: { hhCerrado: 'x-x-x-x-x-x-x-x-', redoblante: '--------X-------', bombo: '--------X-------' },
      B: { hhCerrado: 'x-xxx-xxx-xxx-xx', redoblante: '--------X-----g-', bombo: '--------X-------' },
      F: { hhCerrado: 'x-x-x-x-', redoblante: '--------X-x', tomAgudo: '------------x-x', tomGrave: '-------------x-x', bombo: '--------X' },
    },
    cumbia: {
      nombre: 'Cumbia', bpm: 96, swing: 0, swingEn: 16,
      A: { hhCerrado: 'x-xgx-xgx-xgx-xg', redoblante: '----X--x----X--x', bombo: 'x-------x-------' },
      B: { hhCerrado: 'x---x---x---x---', hhAbierto: '--x---x---x---x-', redoblante: '----X--x----X-x-', bombo: 'x---x---x---x---' },
      F: { tomAgudo: 'XxX-XxX-', tomGrave: '--------XxX-X-X-', redoblante: '-------x-------x', bombo: 'x-------x' },
    },
    bossa: {
      nombre: 'Bossa Nova / Pop', bpm: 128, swing: 0, swingEn: 16,
      A: { hhCerrado: 'x-x-x-x-x-x-x-x-', redoblante: 'x--x--x---x--x--', bombo: 'x--xx--xx--xx--x' },
      B: { hhCerrado: 'X-x-X-x-X-x-X-x-', redoblante: '----X-------X---', bombo: 'x-----x-x-x-----' },
      F: { hhCerrado: 'x-x-x-x-', redoblante: '--------x-xx', tomAgudo: '------------x-x', tomGrave: '-------------x-x', bombo: 'x--x----x' },
    },
    rocknacional: {
      nombre: 'Rock Nacional / Balada', bpm: 76, swing: 0, swingEn: 16,
      A: { hhCerrado: 'x-x-x-x-x-x-x-x-', redoblante: '----X-------X---', bombo: 'x-------x-x-----' },
      B: { crash: 'X', ride: 'X-x-X-x-X-x-X-x-', redoblante: '----X-----g-X---', bombo: 'x-----x-x-------' },
      F: { hhCerrado: 'x-x-x-x-', redoblante: '--------XxXx', tomAgudo: '------------Xx', tomGrave: '--------------Xx', bombo: 'x' },
    },
  };
  const GENERO_INICIAL = 'rockandroll';
  const BPM_INICIAL = 110;
  // Kit con el que arrancan los ritmos (salvo los géneros que traen el suyo, como
  // Hard Rock). Son muestras reales: si no se pueden bajar, suena la acústica sintetizada.
  const KIT_INICIAL = 'clasica';

  // ---- Claves de guardado -------------------------------------------
  const CLAVE_BIBLIO = 'cancionero.bateria.biblioteca';
  const CLAVE_BORRADOR = 'cancionero.bateria.borrador';
  const CLAVE_PREFS = 'cancionero.bateria.prefs';
  const CLAVE_PACK = 'cancionero.bateria.pack';

  // ---- Utilidades -----------------------------------------------------
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const nuevoId = () => 'b' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const limitar = (v, a, b) => Math.max(a, Math.min(b, v));
  const copia = o => JSON.parse(JSON.stringify(o));
  // Un texto de patrón ('x-x-') → 16 caracteres válidos
  const normalizarFila = s => (String(s || '').replace(/[^-gxX]/g, '-') + '-'.repeat(PASOS)).slice(0, PASOS);
  function patronVacio() {
    const p = {};
    PISTAS.forEach(t => { p[t.id] = '-'.repeat(PASOS); });
    return p;
  }
  function normalizarPatron(p) {
    const out = patronVacio();
    if (p) PISTAS.forEach(t => { if (p[t.id] != null) out[t.id] = normalizarFila(p[t.id]); });
    return out;
  }
  function beatDesdeGenero(clave, bpm) {
    const g = GENRES_DB[clave] || GENRES_DB[GENERO_INICIAL];
    const kit = KITS[g.kit] ? g.kit : KIT_INICIAL;      // un género puede traer su kit (Hard Rock → 80s)
    return {
      id: null, nombre: g.nombre, genero: clave, bpm: bpm || g.bpm, swing: g.swing, swingEn: g.swingEn,
      kit, sala: KITS[kit].sala, humano: KITS[kit].humano,
      patrones: { A: normalizarPatron(g.A), B: normalizarPatron(g.B), F: normalizarPatron(g.F) },
    };
  }
  function normalizarBeat(b) {
    if (!b || typeof b !== 'object') return null;
    const p = b.patrones || {};
    return {
      id: b.id || null,
      nombre: String(b.nombre || 'Beat sin nombre').slice(0, 80),
      genero: GENRES_DB[b.genero] ? b.genero : '',
      bpm: limitar(Math.round(+b.bpm || BPM_INICIAL), 40, 260),
      swing: limitar(Math.round(+b.swing || 0), 0, 60),
      swingEn: +b.swingEn === 8 ? 8 : 16,
      // Sonido: kit, cantidad de sala (0-100) y humanizado
      kit: KITS[b.kit] ? b.kit : KIT_INICIAL,
      sala: limitar(Math.round(b.sala != null ? +b.sala : KITS[KITS[b.kit] ? b.kit : KIT_INICIAL].sala) || 0, 0, 100),
      humano: b.humano != null ? !!b.humano : KITS[KITS[b.kit] ? b.kit : KIT_INICIAL].humano,
      patrones: { A: normalizarPatron(p.A), B: normalizarPatron(p.B), F: normalizarPatron(p.F) },
      actualizado: b.actualizado || Date.now(),
    };
  }
  const valorPaso = (patron, pista, paso) => SIMBOLOS.indexOf(patron[pista][paso]);
  function ponerPaso(patron, pista, paso, valor) {
    const f = patron[pista];
    patron[pista] = f.slice(0, paso) + SIMBOLOS[valor] + f.slice(paso + 1);
  }
  function descargar(nombre, contenido, tipo) {
    const url = URL.createObjectURL(new Blob([contenido], { type: tipo }));
    const a = document.createElement('a');
    a.href = url; a.download = nombre;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }
  const nombreArchivo = s => (s || 'beat').replace(/[\\/:*?"<>|]+/g, '').trim() || 'beat';
  // JSON ↔ texto seguro para URL (base64 con acentos)
  const aBase64 = s => btoa(unescape(encodeURIComponent(s))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const deBase64 = s => decodeURIComponent(escape(atob(s.replace(/-/g, '+').replace(/_/g, '/'))));

  // =====================================================================
  // MOTOR DE AUDIO — kits "grabados" una vez y tocados como muestras
  // ---------------------------------------------------------------------
  // Cada kit se SINTETIZA UNA SOLA VEZ en un OfflineAudioContext (es como
  // grabarlo), con varias tomas por cuerpo: en una batería real ningún
  // golpe suena igual al anterior. Después, al tocar, se reproducen esas
  // grabaciones como si fueran muestras. Ventajas:
  //   - casi no usa CPU (un nodo por golpe, no veinte osciladores);
  //   - se puede poner sala (reverb), brillo según la fuerza del golpe,
  //     humanizado y variar la toma en cada golpe;
  //   - un kit "digital" se graba a baja frecuencia y con pocos bits,
  //     como las cajas de ritmos de muestras de los 80.
  // Los kits "tipo CR-78 / 606 / 808 / 707" son imitaciones por síntesis
  // del carácter de esas máquinas: no usan muestras de Roland.
  // =====================================================================
  let ctx = null, salida = null, envioSala = null, ultimoAbierto = null;
  let obtenerContexto = null;           // la app puede compartir su AudioContext
  const T0 = 0.002;                     // cada golpe empieza 2 ms adentro de su grabación

  function audio() {
    if (ctx) return ctx;
    ctx = obtenerContexto ? obtenerContexto() : new (window.AudioContext || window.webkitAudioContext)();
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -10; comp.ratio.value = 4; comp.attack.value = 0.003; comp.release.value = 0.12;
    comp.connect(ctx.destination);
    salida = ctx.createGain();
    salida.connect(comp);
    // Sala: un cuarto chico (reflexiones tempranas + cola corta), estéreo
    const sala = ctx.createConvolver();
    sala.buffer = impulsoSala(ctx, 1.0, 0.2, 2);
    envioSala = ctx.createGain();
    envioSala.connect(sala);
    sala.connect(salida);
    aplicarVolumen();
    aplicarSala();
    return ctx;
  }

  // Respuesta al impulso de una sala: ruido que decae + algunas paredes cercanas.
  function impulsoSala(c, largo, cola, canales = 1) {
    const n = Math.floor(c.sampleRate * largo);
    const b = c.createBuffer(canales, n, c.sampleRate);
    for (let canal = 0; canal < canales; canal++) {
      const d = b.getChannelData(canal);
      for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.exp(-i / c.sampleRate / cola) * 0.35;
      [0.009, 0.014, 0.021, 0.029, 0.041].forEach((s, k) => {
        const i = Math.floor((s + canal * 0.0023 * (k + 1)) * c.sampleRate);
        if (i < n) d[i] += (k % 2 ? -1 : 1) * (0.8 - k * 0.12);
      });
    }
    return b;
  }

  function aplicarVolumen() {
    if (salida) salida.gain.setTargetAtTime(Math.pow(prefs.volumen / 80, 2) * 0.9, ctx.currentTime, 0.02);
  }
  function aplicarSala() {
    if (envioSala && beat) envioSala.gain.setTargetAtTime(Math.pow((beat.sala || 0) / 100, 1.4) * 0.8, ctx.currentTime, 0.05);
  }

  // ---- Herramientas de síntesis (sirven para cualquier AudioContext) -----
  function herramientas(c) {
    const largo = c.sampleRate * 2;
    const nb = c.createBuffer(1, largo, c.sampleRate);
    const nd = nb.getChannelData(0);
    for (let i = 0; i < largo; i++) nd[i] = Math.random() * 2 - 1;
    const h = {
      c,
      ruido(dur, desde = 0) {
        const s = c.createBufferSource();
        s.buffer = nb;
        s.start(T0 + desde, Math.random() * 0.5);
        s.stop(T0 + desde + dur);
        return s;
      },
      osc(tipo, f) { const o = c.createOscillator(); o.type = tipo; o.frequency.value = f; return o; },
      // Envolvente: ataque lineal y caída exponencial (tau: tiempo en que cae a 37 %;
      // a los 7·tau ya no se oye)
      env(pico, tau, ataque = 0.001, desde = 0) {
        const g = c.createGain();
        const t = T0 + desde;
        g.gain.setValueAtTime(0, t);
        g.gain.linearRampToValueAtTime(pico, t + ataque);
        g.gain.setTargetAtTime(0, t + ataque, tau);
        return g;
      },
      filtro(tipo, f, q = 0.7, ganancia = 0) {
        const b = c.createBiquadFilter();
        b.type = tipo; b.frequency.value = f; b.Q.value = q; b.gain.value = ganancia;
        return b;
      },
      // Saturación suave (tanh): engorda y "aprieta" el golpe
      satura(k) {
        const w = c.createWaveShaper(), n = 1024, curva = new Float32Array(n);
        for (let i = 0; i < n; i++) { const x = i / (n - 1) * 2 - 1; curva[i] = Math.tanh(k * x) / Math.tanh(k); }
        w.curve = curva;
        return w;
      },
      cadena(...nodos) { for (let i = 0; i < nodos.length - 1; i++) nodos[i].connect(nodos[i + 1]); return nodos[0]; },
      bus(dest, ...efectos) { const g = c.createGain(); h.cadena(g, ...efectos, dest); return g; },
      // Oscilador con envolvente (y caída de afinación opcional), ya conectado
      tono(dest, tipo, f, pico, tau, { hasta, en = 0.05, ataque = 0.001 } = {}) {
        const o = h.osc(tipo, f);
        if (hasta) { o.frequency.setValueAtTime(f, T0); o.frequency.exponentialRampToValueAtTime(hasta, T0 + en); }
        const g = h.env(pico, tau, ataque);
        o.connect(g); g.connect(dest);
        o.start(T0); o.stop(T0 + tau * 8 + 0.05);
        return o;
      },
      // Ruido filtrado con envolvente, ya conectado. filtros = [[tipo, f, q, ganancia], ...]
      soplo(dest, filtros, pico, tau, { ataque = 0.001, desde = 0 } = {}) {
        const s = h.ruido(tau * 8 + 0.05, desde);
        const g = h.env(pico, tau, ataque, desde);
        h.cadena(s, ...filtros.map(a => h.filtro(...a)), g, dest);
        return g;
      },
      // Banco metálico: osciladores cuadrados en frecuencias inarmónicas (platillos analógicos)
      metal(dest, frecs, filtros, pico, tau, { ataque = 0.001 } = {}) {
        const mezcla = c.createGain();
        mezcla.gain.value = 2 / frecs.length;
        frecs.forEach(f => { const o = h.osc('square', f); o.connect(mezcla); o.start(T0); o.stop(T0 + tau * 8 + 0.05); });
        const g = h.env(pico, tau, ataque);
        h.cadena(mezcla, ...filtros.map(a => h.filtro(...a)), g, dest);
        return g;
      },
      // Platillo "real": muchos parciales senoidales inarmónicos que decaen distinto
      parciales(dest, n, fMin, fMax, pico, tau) {
        for (let i = 0; i < n; i++) {
          const f = fMin * Math.pow(fMax / fMin, Math.random());
          h.tono(dest, 'sine', f, pico * (0.35 + Math.random() * 0.65) / Math.sqrt(n), tau * (0.45 + Math.random()));
        }
      },
    };
    return h;
  }

  // Frecuencias del banco metálico de las máquinas analógicas clásicas
  const METAL = [205.3, 304.4, 369.6, 522.7, 540, 800];
  const mult = (lista, k) => lista.map(f => f * k);

  // =====================================================================
  // RECETAS — cada una "toca" un golpe en h (herramientas) hacia d.
  // x: número 0..1 distinto en cada toma (varía afinación, largo, etc.)
  // =====================================================================

  // ---- Acústica ----------------------------------------------------------
  function bomboAcustico(h, d, x, p = {}) {
    const cuerpo = h.bus(d, h.satura(p.sat || 2.2), h.filtro('lowpass', 4500));
    const f0 = 118 + x * 10;
    const o = h.osc('sine', f0);
    o.frequency.setValueAtTime(f0, T0);
    o.frequency.exponentialRampToValueAtTime(57, T0 + 0.045);       // el parche se "afloja"
    o.frequency.exponentialRampToValueAtTime(47 + x * 3, T0 + 0.4);
    const tau = (p.tau || 0.1) * (0.92 + x * 0.16);
    const g = h.env(1, tau, 0.002);
    o.connect(g); g.connect(cuerpo); o.start(T0); o.stop(T0 + tau * 8);
    h.tono(cuerpo, 'sine', 175 + x * 10, 0.28, 0.022, { hasta: 95, en: 0.04 });   // segundo modo del parche
    h.soplo(d, [['bandpass', 3300, 1.1]], 0.42 * (p.click || 1), 0.0045);          // golpe del mazo
    h.soplo(d, [['lowpass', 850]], 0.5, 0.012);                                    // "pum" del aire
  }
  function redoblanteAcustico(h, d, x, p = {}) {
    let salidaR = d;
    if (p.compuerta) {
      // Reverb con compuerta ("gated reverb", el sonido de los 80): la cola se corta de golpe
      salidaR = h.c.createGain();
      salidaR.connect(d);
      const conv = h.c.createConvolver();
      conv.buffer = impulsoSala(h.c, 0.5, 0.18);
      const gate = h.c.createGain();
      gate.gain.setValueAtTime(0.9, T0);
      gate.gain.setValueAtTime(0.9, T0 + p.compuerta);
      gate.gain.linearRampToValueAtTime(0, T0 + p.compuerta + 0.025);
      h.cadena(salidaR, conv, gate, d);
    }
    const casco = h.bus(salidaR);
    h.tono(casco, 'triangle', 205 + x * 8, 0.75, 0.034, { hasta: 182, en: 0.04 });
    h.tono(casco, 'sine', 342 + x * 10, 0.35, 0.022);
    h.tono(casco, 'sine', 507, 0.14, 0.014);
    h.soplo(salidaR, [['bandpass', 1500, 0.9]], 0.5, 0.008);                       // palo en el parche
    h.soplo(salidaR, [['highpass', 1800], ['peaking', 5500, 1, 5], ['lowpass', 12500]],
      0.8, (p.tauBordona || 0.068) * (0.9 + x * 0.2), { ataque: 0.003 });         // bordona (los resortes)
  }
  const tomAcustico = (f, tauBase) => (h, d, x, p = {}) => {
    const m = h.bus(d, h.satura(1.6));
    const fr = f * (1 + (x - 0.5) * 0.03);
    const tau = tauBase * (p.tauTom || 1) * (0.9 + x * 0.2);
    h.tono(m, 'sine', fr * (p.caida ? 1.4 : 1.12), 1, tau, { hasta: fr * 0.9, en: p.caida ? 0.28 : 0.12 });
    h.tono(m, 'sine', fr * 1.59, 0.25, tau * 0.3);
    h.tono(m, 'sine', fr * 2.14, 0.12, tau * 0.18);
    h.soplo(d, [['lowpass', 5000], ['highpass', 300]], 0.32, 0.006);
  };
  const hihatAcustico = tau => (h, d, x) => {
    h.soplo(d, [['highpass', 7000], ['bandpass', 10500, 0.7]], 0.9, tau * (0.88 + x * 0.24));
    h.metal(d, [317, 465, 563, 798, 1064, 1307].map(f => f * (1 + x * 0.012)),
      [['bandpass', 9000, 1], ['highpass', 7000]], 0.25, tau * 0.8);
    h.soplo(d, [['bandpass', 3100, 1.5]], 0.16, 0.003);                            // el "chick" de las chapas
  };
  function rideAcustico(h, d, x) {
    h.parciales(d, 14, 420, 9000, 0.9, 0.5);
    h.tono(d, 'sine', 2380 + x * 40, 0.12, 0.35);                                   // campana
    h.tono(d, 'sine', 3570 + x * 50, 0.06, 0.25);
    h.soplo(d, [['highpass', 4500], ['bandpass', 8000, 0.5]], 0.25, 0.35, { ataque: 0.002 });
    h.soplo(d, [['highpass', 5000]], 0.5, 0.0025);                                  // el palo
  }
  function crashAcustico(h, d, x) {
    h.soplo(d, [['highpass', 2500], ['bandpass', 6500, 0.35]], 1, 0.42 + x * 0.06, { ataque: 0.006 });
    h.parciales(d, 24, 300, 11000, 0.8, 0.38);
    h.metal(d, mult(METAL, 1.7 * (1 + x * 0.02)), [['bandpass', 8000, 0.8]], 0.22, 0.3);
  }

  // ---- Tipo CR-78: resonadores (senos que "suenan" sin caer de afinación), muy secos ----
  const CR78 = {
    bombo: (h, d, x) => { h.tono(h.bus(d, h.filtro('lowpass', 1200)), 'sine', 74, 1, 0.034 + x * 0.004, { hasta: 64, en: 0.02 }); },
    redoblante: (h, d, x) => {
      h.tono(d, 'sine', 362, 0.45, 0.012);
      h.soplo(d, [['bandpass', 3800, 1.4]], 0.75, 0.02 + x * 0.003);
    },
    hhCerrado: (h, d, x) => h.soplo(d, [['bandpass', 8800, 4], ['highpass', 6000]], 1, 0.006 + x * 0.001),
    hhAbierto: (h, d) => h.soplo(d, [['bandpass', 8800, 4], ['highpass', 6000]], 1, 0.045),
    ride: (h, d) => {
      h.soplo(d, [['bandpass', 6500, 2.5], ['highpass', 4500]], 0.8, 0.12);
      h.metal(d, mult(METAL, 1.4), [['highpass', 6000]], 0.2, 0.1);
    },
    crash: (h, d) => h.soplo(d, [['bandpass', 5500, 1.2], ['highpass', 3500]], 1, 0.2, { ataque: 0.003 }),
    tomAgudo: (h, d) => { h.tono(d, 'sine', 410, 1, 0.026); h.tono(d, 'sine', 820, 0.18, 0.01); },   // bongó
    tomGrave: (h, d) => { h.tono(d, 'sine', 262, 1, 0.04); h.tono(d, 'sine', 524, 0.15, 0.015); },   // conga
  };

  // ---- Tipo 606: analógica, chica y "apretada" ----
  const TR606 = {
    bombo: (h, d) => { h.tono(d, 'sine', 118, 1, 0.05, { hasta: 52, en: 0.025 }); h.soplo(d, [['highpass', 1500]], 0.25, 0.002); },
    redoblante: (h, d, x) => {
      h.tono(d, 'triangle', 180, 0.5, 0.02);
      h.tono(d, 'triangle', 330, 0.35, 0.015);
      h.soplo(d, [['highpass', 1800], ['lowpass', 9000]], 0.75, 0.03 + x * 0.003);
    },
    hhCerrado: (h, d) => h.metal(d, mult(METAL, 1.15), [['bandpass', 10000, 1.2], ['highpass', 7500]], 1, 0.008),
    hhAbierto: (h, d) => h.metal(d, mult(METAL, 1.15), [['bandpass', 10000, 1.2], ['highpass', 7500]], 1, 0.06),
    ride: (h, d) => h.metal(d, mult(METAL, 1.15), [['bandpass', 7000, 0.9], ['highpass', 5000]], 0.8, 0.22),
    crash: (h, d) => {
      h.metal(d, mult(METAL, 1.15), [['bandpass', 6000, 0.7], ['highpass', 3500]], 0.8, 0.3);
      h.soplo(d, [['highpass', 4000]], 0.4, 0.25);
    },
    tomAgudo: (h, d) => { h.tono(d, 'sine', 232, 1, 0.045, { hasta: 200, en: 0.08 }); h.soplo(d, [['lowpass', 3000]], 0.15, 0.002); },
    tomGrave: (h, d) => { h.tono(d, 'sine', 150, 1, 0.055, { hasta: 128, en: 0.08 }); h.soplo(d, [['lowpass', 3000]], 0.15, 0.002); },
  };

  // ---- Tipo 808: bombo largo y grave, toms que "caen", platillos metálicos ----
  const TR808 = {
    bombo: (h, d) => {
      h.tono(h.bus(d, h.satura(1.4)), 'sine', 78, 1, 0.17, { hasta: 49, en: 0.09 });
      h.tono(d, 'sine', 1600, 0.35, 0.0015);
    },
    redoblante: (h, d, x) => {
      h.tono(d, 'triangle', 238, 0.5, 0.025);
      h.tono(d, 'triangle', 476, 0.3, 0.015);
      h.soplo(d, [['highpass', 1500], ['lowpass', 10000]], 0.7, 0.045 + x * 0.004);
    },
    hhCerrado: (h, d) => h.metal(d, METAL, [['bandpass', 10000, 1.2], ['highpass', 7000]], 1, 0.01),
    hhAbierto: (h, d) => h.metal(d, METAL, [['bandpass', 10000, 1.2], ['highpass', 7000]], 1, 0.09),
    ride: (h, d) => h.metal(d, METAL, [['bandpass', 8000, 1], ['highpass', 6000]], 0.7, 0.3),
    crash: (h, d) => {
      h.metal(d, METAL, [['bandpass', 7000, 0.6], ['highpass', 3800]], 0.8, 0.45);
      h.soplo(d, [['highpass', 5000]], 0.35, 0.35);
    },
    tomAgudo: (h, d) => { h.tono(d, 'sine', 205, 1, 0.09, { hasta: 165, en: 0.2 }); h.soplo(d, [['lowpass', 2500]], 0.12, 0.003); },
    tomGrave: (h, d) => { h.tono(d, 'sine', 130, 1, 0.1, { hasta: 104, en: 0.22 }); h.soplo(d, [['lowpass', 2500]], 0.12, 0.003); },
  };

  // ---- Tipo 707: "muestras" de batería real, grabadas a 25 kHz con pocos bits ----
  const TR707 = {
    bombo: (h, d, x) => bomboAcustico(h, d, x, { tau: 0.065, click: 1.7, sat: 3 }),
    redoblante: (h, d, x) => redoblanteAcustico(h, d, x, { tauBordona: 0.05, compuerta: 0.2 }),
    hhCerrado: hihatAcustico(0.011),
    hhAbierto: hihatAcustico(0.12),
    ride: rideAcustico,
    crash: crashAcustico,
    tomAgudo: (h, d, x) => tomAcustico(185, 0.07)(h, d, x, { caida: true }),
    tomGrave: (h, d, x) => tomAcustico(118, 0.085)(h, d, x, { caida: true }),
  };

  // =====================================================================
  // KITS — para agregar uno, sumar una entrada con sus 8 recetas
  // (duración de la grabación en segundos y cantidad de tomas).
  // =====================================================================
  const piezas = (r, dur) => Object.fromEntries(PISTAS.map(p => [p.id, [r[p.id], dur[p.id]]]));
  const KITS = {
    acustica: {
      nombre: 'Acústica (estudio)', sala: 30, humano: true, brillo: true, sr: 44100, bits: 0, tomas: 4,
      desc: 'Batería real sintetizada: 4 tomas por golpe, más opaca cuanto más suave el golpe.',
      piezas: piezas({
        bombo: bomboAcustico, redoblante: redoblanteAcustico, hhCerrado: hihatAcustico(0.012), hhAbierto: hihatAcustico(0.17),
        ride: rideAcustico, crash: crashAcustico, tomAgudo: tomAcustico(190, 0.085), tomGrave: tomAcustico(105, 0.12),
      }, { bombo: 0.9, redoblante: 0.6, hhCerrado: 0.25, hhAbierto: 1.3, ride: 3, crash: 3, tomAgudo: 0.8, tomGrave: 1.1 }),
    },
    cr78: {
      nombre: 'Analógica vintage · tipo CR-78', sala: 12, humano: false, brillo: false, sr: 44100, bits: 0, tomas: 2,
      desc: 'Seca y "plinky", con bongó y conga en lugar de toms. Ideal para baladas y bossa.',
      piezas: piezas(CR78, { bombo: 0.35, redoblante: 0.25, hhCerrado: 0.1, hhAbierto: 0.4, ride: 1, crash: 1.6, tomAgudo: 0.25, tomGrave: 0.35 }),
    },
    tr606: {
      nombre: 'Analógica · tipo 606', sala: 10, humano: false, brillo: false, sr: 44100, bits: 0, tomas: 2,
      desc: 'Chica, apretada y metálica. Suena bien con rock nacional y pop.',
      piezas: piezas(TR606, { bombo: 0.4, redoblante: 0.3, hhCerrado: 0.1, hhAbierto: 0.5, ride: 1.8, crash: 2.4, tomAgudo: 0.4, tomGrave: 0.5 }),
    },
    tr808: {
      nombre: 'Analógica · tipo 808', sala: 10, humano: false, brillo: false, sr: 44100, bits: 0, tomas: 2,
      desc: 'Bombo largo y grave, toms que caen, platillos metálicos.',
      piezas: piezas(TR808, { bombo: 1.4, redoblante: 0.4, hhCerrado: 0.12, hhAbierto: 0.8, ride: 2.4, crash: 3.4, tomAgudo: 0.8, tomGrave: 0.9 }),
    },
    tr707: {
      nombre: 'Digital 80s · tipo 707', sala: 18, humano: false, brillo: false, sr: 25000, bits: 12, tomas: 2,
      bitsPista: { hhCerrado: 8, hhAbierto: 8, ride: 8, crash: 8 },
      desc: 'Batería real "de muestras" a 25 kHz y 12 bits, redoblante con reverb cortada.',
      piezas: piezas(TR707, { bombo: 0.6, redoblante: 0.5, hhCerrado: 0.2, hhAbierto: 1, ride: 3, crash: 3, tomAgudo: 0.7, tomGrave: 0.8 }),
    },
    // Kit de muestras que viene con la app (archivos WAV en la carpeta indicada,
    // uno por cuerpo: bombo.wav, redoblante.wav, hhCerrado.wav…)
    clasica: {
      nombre: 'Batería clásica (muestras)', sala: 12, humano: true, brillo: true,
      muestras: 'muestras/clasica/',
      desc: 'Batería acústica real grabada (CC0, de Sonic Pi), tal cual, sin efectos. El ride es sintetizado.',
    },
    hardrock80: {
      nombre: 'Hard rock 80s (muestras)', sala: 10, humano: true, brillo: true,
      muestras: 'muestras/hardrock80/',
      desc: 'Batería real grabada (CC0, de Sonic Pi): bombo saturado, redoblante con capas de ataque y bordona, toms con reverb cortada y ride sintetizado.',
    },
    propio: {
      nombre: 'Mis muestras (WAV)', sala: 15, humano: true, brillo: true, propio: true,
      desc: 'Tus archivos de audio, uno por cuerpo. Los que falten suenan con la acústica.',
    },
  };
  // Nivel de cada cuerpo después de normalizar (la mezcla base del kit)
  const NIVEL = { bombo: 0.95, redoblante: 0.82, tomAgudo: 0.72, tomGrave: 0.78, hhCerrado: 0.4, hhAbierto: 0.36, ride: 0.3, crash: 0.42 };

  // ---- Grabar (pre-renderizar) los kits --------------------------------------
  const kitsListos = {};                // id → { pista: [AudioBuffer, ...] }
  const kitsEnCurso = {};
  let ultimoKitListo = null;
  function prepararKit(id) {
    if (!KITS[id]) id = 'acustica';
    if (kitsListos[id]) return Promise.resolve(kitsListos[id]);
    if (kitsEnCurso[id]) return kitsEnCurso[id];
    const k = KITS[id];
    kitsEnCurso[id] = (k.propio ? armarKitPropio() : k.muestras ? cargarKitMuestras(k) : grabarKit(k))
      .then(b => { kitsListos[id] = b; ultimoKitListo = id; delete kitsEnCurso[id]; renderKitCtl(); return b; })
      .catch(e => { console.error('No se pudo preparar el kit', id, e); delete kitsEnCurso[id]; });
    return kitsEnCurso[id];
  }
  async function grabarKit(k) {
    const banco = {};
    await Promise.all(PISTAS.map(async p => {
      const [receta, dur] = k.piezas[p.id];
      banco[p.id] = await Promise.all(Array.from({ length: k.tomas }, (_, i) => grabarToma(k, p.id, receta, dur, i)));
    }));
    return banco;
  }
  async function grabarToma(k, pista, receta, dur, i) {
    const c = new OfflineAudioContext(1, Math.ceil(dur * k.sr), k.sr);
    const h = herramientas(c);
    const d = c.createGain();
    d.connect(c.destination);
    receta(h, d, (i + Math.random()) / k.tomas);
    const buf = await c.startRendering();
    const bits = (k.bitsPista && k.bitsPista[pista]) || k.bits;
    terminarMuestra(buf, NIVEL[pista] * (0.96 + Math.random() * 0.08), bits);
    return buf;
  }
  // Normaliza al nivel pedido, reduce bits si hace falta y funde el final (sin clic)
  function terminarMuestra(buf, nivel, bits) {
    let pico = 0;
    for (let ch = 0; ch < buf.numberOfChannels; ch++) {
      const d = buf.getChannelData(ch);
      for (let i = 0; i < d.length; i++) { const a = Math.abs(d[i]); if (a > pico) pico = a; }
    }
    const g = pico > 0 ? nivel / pico : 0;
    const q = bits ? Math.pow(2, bits - 1) : 0;
    const fundido = Math.min(buf.length, Math.floor(buf.sampleRate * 0.01));
    for (let ch = 0; ch < buf.numberOfChannels; ch++) {
      const d = buf.getChannelData(ch);
      for (let i = 0; i < d.length; i++) {
        let s = d[i] * g;
        if (q) s = Math.round(s * q) / q;
        const resta = d.length - i;
        if (resta < fundido) s *= resta / fundido;
        d[i] = s;
      }
    }
  }

  // ---- Kit de muestras que viene con la app (WAV en el sitio) -----------------
  // Si un archivo no se puede bajar (por ejemplo abriendo index.html con doble
  // clic, donde el navegador no deja leer archivos), ese cuerpo usa la acústica.
  async function cargarKitMuestras(k) {
    const base = await prepararKit('acustica');
    const banco = Object.assign({}, base);
    const dec = new OfflineAudioContext(1, 1, 44100);
    k.faltan = 0;
    await Promise.all(PISTAS.map(async p => {
      try {
        const r = await fetch(k.muestras + p.id + '.wav');
        if (!r.ok) throw new Error(r.status);
        const buf = await dec.decodeAudioData(await r.arrayBuffer());
        terminarMuestra(buf, NIVEL[p.id], 0);
        banco[p.id] = [buf];
      } catch (e) { k.faltan++; console.warn('Sin muestra', k.muestras + p.id, e.message || e); }
    }));
    return banco;
  }

  // ---- Kit con muestras propias (guardadas en IndexedDB) ----------------------
  let infoMuestras = {};                // pista → nombre del archivo
  async function armarKitPropio() {
    const base = await prepararKit('acustica');
    const banco = Object.assign({}, base);
    let guardadas = {};
    try { guardadas = await idbTodas(); } catch (e) { console.warn('IndexedDB no disponible', e); }
    infoMuestras = {};
    const dec = new OfflineAudioContext(1, 1, 44100);
    for (const [pista, m] of Object.entries(guardadas)) {
      if (!PISTAS.some(p => p.id === pista)) continue;
      try {
        const buf = await dec.decodeAudioData(m.datos.slice(0));
        terminarMuestra(buf, NIVEL[pista] * 1.05, 0);
        banco[pista] = [buf];
        infoMuestras[pista] = m.nombre;
      } catch (e) { console.warn('No se pudo leer la muestra de', pista, e); }
    }
    return banco;
  }
  const IDB = { db: null };
  function idbAbrir() {
    if (IDB.db) return Promise.resolve(IDB.db);
    return new Promise((res, rej) => {
      const r = indexedDB.open('cancionero-bateria', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('muestras');
      r.onsuccess = () => res((IDB.db = r.result));
      r.onerror = () => rej(r.error);
    });
  }
  async function idbEscribir(fn) {
    const db = await idbAbrir();
    return new Promise((res, rej) => {
      const tx = db.transaction('muestras', 'readwrite');
      fn(tx.objectStore('muestras'));
      tx.oncomplete = () => res();
      tx.onerror = () => rej(tx.error);
    });
  }
  async function idbTodas() {
    const db = await idbAbrir();
    return new Promise((res, rej) => {
      const out = {};
      const tx = db.transaction('muestras');
      const cur = tx.objectStore('muestras').openCursor();
      cur.onsuccess = () => { const c = cur.result; if (c) { out[c.key] = c.value; c.continue(); } };
      tx.oncomplete = () => res(out);
      tx.onerror = () => rej(tx.error);
    });
  }

  // ---- Tocar un golpe ---------------------------------------------------------
  const ultimaToma = {};
  function ahogarAbierto(t) {
    // El hi-hat cerrado (o uno nuevo) corta al abierto que esté sonando
    if (!ultimoAbierto) return;
    try { ultimoAbierto.gain.cancelScheduledValues(t); ultimoAbierto.gain.setTargetAtTime(0, t, 0.012); } catch (e) { /* nada */ }
    ultimoAbierto = null;
  }
  function sonar(pista, t, v) {
    audio();
    const id = KITS[beat.kit] ? beat.kit : 'acustica';
    const banco = kitsListos[id] || kitsListos[ultimoKitListo];
    if (!kitsListos[id]) prepararKit(id);
    if (!banco || !banco[pista]) return;
    const k = KITS[id];
    const tomas = banco[pista];
    // Nunca la misma toma dos veces seguidas (si no, suena a "ametralladora")
    let i = Math.floor(Math.random() * tomas.length);
    if (tomas.length > 1 && i === ultimaToma[pista]) i = (i + 1) % tomas.length;
    ultimaToma[pista] = i;
    const s = ctx.createBufferSource();
    s.buffer = tomas[i];
    if (k.humano && beat.humano) s.playbackRate.value = 1 + (Math.random() - 0.5) * 0.016;
    const g = ctx.createGain();
    g.gain.value = Math.pow(v, 1.3);
    let ultimo = s;
    if (k.brillo && v < 0.99) {
      // Golpe suave = parche/platillo menos excitado = sonido más opaco
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 2200 + 17000 * v * v;
      s.connect(lp);
      ultimo = lp;
    }
    ultimo.connect(g);
    g.connect(salida);
    g.connect(envioSala);
    const inicio = Math.max(ctx.currentTime, t - T0);
    if (pista === 'hhCerrado' || pista === 'hhAbierto') ahogarAbierto(inicio);
    if (pista === 'hhAbierto') ultimoAbierto = g;
    s.start(inicio);
  }

  // =====================================================================
  // ESTADO
  // =====================================================================
  let beat = null;                      // beat en edición/reproducción (borrador)
  let biblioteca = [];
  const estado = { variacion: 'A', mutes: new Set(), solos: new Set(), sucio: false };
  const prefs = { colapsado: true, sincronizar: true, volumen: 80 };
  let opciones = {};                    // las que pasa la app en montar()
  let soloReproduccion = false;         // ventana del lector: no guarda el borrador
  let vistaVisible = false, cancioneroVisible = true, montado = false;

  function guardarBiblioteca() {
    if (soloReproduccion) return;
    try { localStorage.setItem(CLAVE_BIBLIO, JSON.stringify(biblioteca)); } catch (e) { alert('No se pudo guardar la biblioteca (¿espacio lleno?). Exportala como copia.'); }
  }
  let timerBorrador = null;
  function guardarBorrador() {
    if (soloReproduccion) return;
    clearTimeout(timerBorrador);
    timerBorrador = setTimeout(() => {
      try { localStorage.setItem(CLAVE_BORRADOR, JSON.stringify({ beat, variacion: estado.variacion, sucio: estado.sucio })); } catch (e) { /* nada */ }
    }, 200);
  }
  function guardarPrefs() { try { localStorage.setItem(CLAVE_PREFS, JSON.stringify(prefs)); } catch (e) { /* nada */ } }

  function cargarTodo() {
    try { Object.assign(prefs, JSON.parse(localStorage.getItem(CLAVE_PREFS)) || {}); } catch (e) { /* por defecto */ }
    try { biblioteca = (JSON.parse(localStorage.getItem(CLAVE_BIBLIO)) || []).map(normalizarBeat).filter(Boolean); } catch (e) { biblioteca = []; }
    // Pack inicial: un beat por género (sólo la primera vez)
    if (!biblioteca.length && !localStorage.getItem(CLAVE_PACK)) {
      biblioteca = Object.keys(GENRES_DB).map(k => Object.assign(beatDesdeGenero(k), { id: nuevoId(), actualizado: Date.now() }));
      if (!soloReproduccion) { guardarBiblioteca(); localStorage.setItem(CLAVE_PACK, '1'); }
    }
    let borrador = null;
    try { borrador = JSON.parse(localStorage.getItem(CLAVE_BORRADOR)); } catch (e) { borrador = null; }
    if (borrador && borrador.beat) {
      beat = normalizarBeat(borrador.beat);
      estado.variacion = VARIACIONES[borrador.variacion] ? borrador.variacion : 'A';
      estado.sucio = !!borrador.sucio;
    } else {
      beat = beatDesdeGenero(GENERO_INICIAL, BPM_INICIAL);
    }
  }

  function marcarCambio() {
    estado.sucio = true;
    guardarBorrador();
    renderEstadoGuardado();
  }

  // Carga un beat de la biblioteca en el editor (pregunta si hay cambios sin guardar).
  function cargarBeat(b, sinPreguntar) {
    if (!b) return false;
    if (!sinPreguntar && estado.sucio && beat && beat.id !== b.id &&
      !confirm(`El beat “${beat.nombre}” tiene cambios sin guardar.\n¿Cargar “${b.nombre}” igual? (los cambios se pierden)`)) return false;
    beat = normalizarBeat(copia(b));
    estado.sucio = false;
    if (estado.variacion === 'F') estado.variacion = 'A';
    guardarBorrador();
    renderTodo();
    return true;
  }

  // =====================================================================
  // SECUENCIADOR (lookahead sobre audioContext.currentTime)
  // =====================================================================
  const motor = {
    sonando: false, timer: null, paso: 0, tPaso: 0,
    patronCompas: 'A',          // patrón que suena en este compás
    fillPedido: false,          // al próximo compás va el redoble
    crashPendiente: false,      // después del redoble, crash en el 1
    bpmForzado: null,           // tempo de la maqueta cuando van sincronizadas
    porMaqueta: false,          // la arrancó la maqueta (y la para la maqueta)
    cola: [],                   // golpes programados, para iluminar la batería
  };
  const bpmActual = () => motor.bpmForzado || beat.bpm;
  const dur16 = () => 60 / bpmActual() / 4;

  // Swing: corre los contratiempos hacia atrás (en corcheas o semicorcheas).
  function desfaseSwing(paso, d16) {
    const s = beat.swing / 100;
    if (!s) return 0;
    if (beat.swingEn === 8) return paso % 4 === 2 ? s * d16 * 2 : 0;
    return paso % 2 === 1 ? s * d16 : 0;
  }
  const pistaActiva = id => (estado.solos.size ? estado.solos.has(id) : !estado.mutes.has(id));

  function programar() {
    if (!motor.sonando) return;
    const adelanto = document.hidden ? 1.5 : 0.12;     // con la pestaña oculta, el navegador frena los timers
    while (motor.tPaso < ctx.currentTime + adelanto) {
      const d16 = dur16();
      if (motor.paso === 0) {
        if (motor.fillPedido) { motor.patronCompas = 'F'; motor.fillPedido = false; }
        else {
          if (motor.patronCompas === 'F' && estado.variacion !== 'F') motor.crashPendiente = true;
          motor.patronCompas = estado.variacion;
        }
      }
      const patron = beat.patrones[motor.patronCompas];
      const t = motor.tPaso + desfaseSwing(motor.paso, d16);
      const golpes = [];
      PISTAS.forEach(p => {
        const v = valorPaso(patron, p.id, motor.paso);
        if (v > 0 && pistaActiva(p.id)) {
          let tt = t, vv = VELOCIDAD[v];
          if (beat.humano) {
            // Humanizado: un baterista real no cae exacto ni pega siempre igual
            tt += (Math.random() - 0.5) * 0.008;
            vv = Math.min(1, vv * (0.9 + Math.random() * 0.14));
          }
          sonar(p.id, tt, vv);
          golpes.push(p.pieza);
        }
      });
      if (motor.paso === 0 && motor.crashPendiente) {
        if (valorPaso(patron, 'crash', 0) === 0 && pistaActiva('crash')) { sonar('crash', t, 0.9); golpes.push('crash'); }
        motor.crashPendiente = false;
      }
      motor.cola.push({ t, paso: motor.paso, patron: motor.patronCompas, golpes });
      motor.tPaso += d16;
      motor.paso = (motor.paso + 1) % PASOS;
    }
    if (motor.cola.length > 128) motor.cola.splice(0, motor.cola.length - 128);
  }

  function arrancar(desde) {
    audio();
    if (ctx.state === 'suspended') ctx.resume();
    detenerTimers();
    motor.sonando = true;
    motor.paso = desde && desde.paso ? desde.paso : 0;
    motor.tPaso = desde && desde.t0 ? desde.t0 : ctx.currentTime + 0.06;
    motor.patronCompas = motor.fillPedido && motor.paso === 0 ? 'F' : estado.variacion;
    if (motor.paso === 0 && motor.fillPedido) motor.fillPedido = false;
    motor.cola = [];
    motor.timer = setInterval(programar, 25);
    programar();
    requestAnimationFrame(animar);
    renderPlay();
  }
  function detenerTimers() { if (motor.timer) clearInterval(motor.timer); motor.timer = null; }
  function parar() {
    motor.sonando = false;
    motor.porMaqueta = false;
    motor.bpmForzado = null;
    motor.fillPedido = false;
    motor.crashPendiente = false;
    detenerTimers();
    motor.cola = [];
    if (ultimoAbierto && ctx) { try { ultimoAbierto.gain.setTargetAtTime(0.0001, ctx.currentTime, 0.02); } catch (e) { /* nada */ } }
    marcarCabezal(-1);
    renderPlay();
  }
  const alternar = () => (motor.sonando ? parar() : arrancar());
  function pedirFill() {
    motor.fillPedido = true;
    if (!motor.sonando) arrancar();
    renderPlay();
  }

  // ---- Iluminar la batería y el cabezal a tiempo con el audio ----------
  let pasoMostrado = -1;
  function animar() {
    if (!motor.sonando) { marcarCabezal(-1); return; }
    const ahora = ctx.currentTime;
    while (motor.cola.length && motor.cola[0].t <= ahora) {
      const e = motor.cola.shift();
      if (vistaVisible) {
        e.golpes.forEach(iluminar);
        marcarCabezal(e.paso, e.patron);
      }
      if (e.paso === 0 || e.patron === 'F') renderPlay();
    }
    requestAnimationFrame(animar);
  }
  function iluminar(pieza) {
    const el = raiz && raiz.querySelector(`.dm-pieza[data-pieza="${pieza}"]`);
    if (!el) return;
    el.classList.remove('golpe');
    void el.getBoundingClientRect();          // reinicia la transición
    el.classList.add('golpe');
    clearTimeout(el._t);
    el._t = setTimeout(() => el.classList.remove('golpe'), 70);
  }
  function marcarCabezal(paso, patron) {
    if (!raiz || paso === pasoMostrado) return;
    raiz.querySelectorAll('.dm-ph').forEach(e => e.classList.remove('dm-ph'));
    pasoMostrado = paso;
    // Sólo se marca si lo que suena es el patrón que se está viendo
    if (paso < 0 || (patron && patron !== estado.variacion)) return;
    raiz.querySelectorAll(`[data-s="${paso}"]`).forEach(e => e.classList.add('dm-ph'));
  }

  // =====================================================================
  // INTERFAZ: pestaña de la caja de ritmos
  // =====================================================================
  let raiz = null;            // #drum-machine-app
  const $ = s => raiz.querySelector(s);

  const SVG_KIT = `
  <svg class="dm-kit-svg" viewBox="0 0 540 250" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Batería: clic en cada cuerpo para escucharlo">
    <g class="dm-fierros">
      <line x1="150" y1="40" x2="150" y2="240"/><line x1="150" y1="240" x2="120" y2="248"/><line x1="150" y1="240" x2="180" y2="248"/>
      <line x1="60" y1="86" x2="60" y2="240"/><line x1="60" y1="240" x2="35" y2="248"/><line x1="60" y1="240" x2="85" y2="248"/>
      <line x1="440" y1="52" x2="440" y2="240"/><line x1="440" y1="240" x2="415" y2="248"/><line x1="440" y1="240" x2="465" y2="248"/>
      <line x1="135" y1="160" x2="135" y2="240"/>
    </g>
    <g class="dm-pieza" data-pieza="crash"><title>Crash (clic para escuchar)</title>
      <ellipse class="dm-cuerpo" cx="150" cy="36" rx="62" ry="10"/><circle class="dm-borde" cx="150" cy="34" r="4"/></g>
    <g class="dm-pieza" data-pieza="ride"><title>Ride (clic para escuchar)</title>
      <ellipse class="dm-cuerpo" cx="440" cy="48" rx="70" ry="11"/><circle class="dm-borde" cx="440" cy="46" r="5"/></g>
    <g class="dm-pieza" data-pieza="hh"><title>Hi-hat (clic: cerrado · Shift+clic: abierto)</title>
      <ellipse class="dm-cuerpo" cx="60" cy="78" rx="48" ry="8"/><ellipse class="dm-cuerpo" cx="60" cy="88" rx="48" ry="8"/></g>
    <g class="dm-pieza" data-pieza="tomAgudo"><title>Tom agudo (clic para escuchar)</title>
      <rect class="dm-casco" x="196" y="88" width="76" height="40" rx="5"/><ellipse class="dm-cuerpo" cx="234" cy="88" rx="38" ry="12"/></g>
    <g class="dm-pieza" data-pieza="tomGrave"><title>Tom grave (clic para escuchar)</title>
      <rect class="dm-casco" x="336" y="138" width="96" height="78" rx="6"/><ellipse class="dm-cuerpo" cx="384" cy="138" rx="48" ry="14"/></g>
    <g class="dm-pieza" data-pieza="bombo"><title>Bombo (clic para escuchar)</title>
      <circle class="dm-casco" cx="276" cy="178" r="66"/><circle class="dm-cuerpo" cx="276" cy="178" r="54"/><circle class="dm-borde" cx="276" cy="178" r="14"/></g>
    <g class="dm-pieza" data-pieza="redoblante"><title>Redoblante (clic para escuchar)</title>
      <rect class="dm-casco" x="88" y="148" width="94" height="28" rx="5"/><ellipse class="dm-cuerpo" cx="135" cy="148" rx="47" ry="13"/></g>
  </svg>`;

  function plantilla() {
    const generos = Object.entries(GENRES_DB).map(([k, g]) => `<option value="${k}">${esc(g.nombre)}</option>`).join('');
    return `
      <div class="dm-barra">
        <button class="dm-play dm-prim" data-acc="play" title="Play / Stop (Espacio)">▶ Play</button>
        <div class="dm-grupo"><span class="dm-rot">BPM</span>
          <button data-acc="bpm-" title="−1 (Shift: −5)">−</button><input type="number" id="dm-bpm" min="40" max="260"><button data-acc="bpm+" title="+1 (Shift: +5)">+</button>
          <button data-acc="tap" title="Tocá varias veces al ritmo (tecla T)">Tap</button></div>
        <div class="dm-grupo"><span class="dm-rot">Género</span><select id="dm-genero"><option value="">— elegir —</option>${generos}</select></div>
        <div class="dm-grupo dm-variaciones">
          <button data-var="A" title="Tecla A">Base (A)</button><button data-var="B" title="Tecla B">Variación (B)</button>
          <button data-var="F" title="Ver y editar el redoble">Fill ✎</button>
          <button data-acc="fill" class="dm-fill" title="Mete el redoble en el próximo compás (tecla F)">🥁 Fill (redoble)</button></div>
        <div class="dm-grupo"><span class="dm-rot">Swing</span><input type="range" id="dm-swing" min="0" max="60"><b id="dm-swing-v" class="dm-num"></b>
          <select id="dm-swing-en" title="Qué notas se arrastran"><option value="8">corcheas</option><option value="16">semicorcheas</option></select></div>
        <div class="dm-grupo"><span class="dm-rot">Vol</span><input type="range" id="dm-vol" min="0" max="100" title="Volumen de la batería"></div>
        <div class="dm-grupo dm-acciones">
          <input id="dm-nombre" placeholder="Nombre del beat" title="Nombre del beat">
          <span id="dm-guardado" class="dm-rot"></span>
          <button data-acc="guardar" class="dm-prim">Guardar en biblioteca</button>
          <button data-acc="limpiar" title="Borra el patrón que estás viendo">Limpiar</button>
          <button data-acc="exp-json">Exportar JSON</button>
          <button data-acc="imp-json">Importar JSON</button>
          <button data-acc="exp-midi" title="Archivo MIDI: A A A Fill B B B Fill (canal 10)">Exportar MIDI (.mid)</button>
          <button data-acc="url" title="Copia un enlace que abre este beat">Copiar URL</button>
        </div>
      </div>
      <div class="dm-cuerpo">
        <div class="dm-izq">
          <div class="dm-kit">
            <div class="dm-kit-ctl">
              <label class="dm-rot" for="dm-kitsel">Sonido del kit <span id="dm-kit-estado"></span></label>
              <select id="dm-kitsel">${Object.entries(KITS).map(([k, v]) => `<option value="${k}">${esc(v.nombre)}</option>`).join('')}</select>
              <div class="dm-kit-desc" id="dm-kit-desc"></div>
              <div class="dm-fila"><span class="dm-rot">Sala</span><input type="range" id="dm-sala" min="0" max="100" title="Cuánto se oye el cuarto (reverb)"><b id="dm-sala-v" class="dm-num"></b></div>
              <div class="dm-fila">
                <label title="Pequeñas diferencias de tiempo y fuerza entre golpes, como un baterista real"><input type="checkbox" id="dm-humano"> Humanizar</label>
                <button data-acc="muestras" title="Cargar tus propios archivos de audio (uno por cuerpo)">Mis muestras…</button>
              </div>
            </div>
            <div class="dm-kit-dibujo">${SVG_KIT}</div>
          </div>
          <div class="dm-seq" id="dm-seq"></div>
          <div class="dm-ayuda">Clic o arrastrar = poner/sacar golpes · <b>Shift+clic</b> o <b>clic derecho</b> = acento → ghost → normal · clic en el nombre = escuchar · <b>Espacio</b> play · <b>A/B</b> variación · <b>F</b> fill · <b>T</b> tap</div>
        </div>
        <aside class="dm-biblio">
          <div class="dm-biblio-cab"><b>Beats guardados</b><span id="dm-biblio-n" class="dm-rot"></span></div>
          <ul id="dm-lista"></ul>
          <div class="dm-biblio-pie">
            <button data-acc="exp-biblio" title="Guarda toda la biblioteca en un .json (copia de seguridad o para otro equipo)">Exportar biblioteca</button>
            <button data-acc="imp-biblio">Importar biblioteca</button>
          </div>
        </aside>
      </div>
      <input type="file" id="dm-archivo" accept=".json,application/json" hidden>
      <input type="file" id="dm-archivo-audio" accept="audio/*,.wav,.mp3,.ogg,.flac,.aif,.aiff" hidden>
      <div class="dm-modal" id="dm-muestras" hidden>
        <div class="dm-modal-caja">
          <div class="dm-modal-cab"><b>Mis muestras</b><button data-acc="cerrar-muestras" title="Cerrar">✕</button></div>
          <p class="dm-rot">Un archivo de audio (WAV, MP3, OGG, FLAC…) por cuerpo. Quedan guardados en este navegador.
          Los cuerpos sin archivo suenan con el kit acústico. Idea: en Cubase, exportá golpes sueltos de EZdrummer (uno por pieza).</p>
          <table class="dm-muestras-tabla"><tbody id="dm-muestras-lista"></tbody></table>
        </div>
      </div>`;
  }

  // ---- Grilla del secuenciador ------------------------------------------
  function renderGrilla() {
    const patron = beat.patrones[estado.variacion];
    let h = '<div class="dm-esq"></div><div class="dm-esq"></div>';
    for (let s = 0; s < PASOS; s++) {
      const tiempo = s % 4 === 0;
      h += `<div class="dm-cab${tiempo ? ' dm-tiempo' : ''}${Math.floor(s / 4) % 2 ? ' dm-alt' : ''}" data-s="${s}">${tiempo ? s / 4 + 1 : ['', 'e', '&', 'a'][s % 4]}</div>`;
    }
    PISTAS.forEach((p, i) => {
      const m = estado.mutes.has(p.id), so = estado.solos.has(p.id);
      h += `<button class="dm-nombre-pista" data-oir="${p.id}" title="Escuchar">${esc(p.nombre)}</button>` +
        `<div class="dm-ms"><button data-mute="${p.id}" class="${m ? 'dm-on' : ''}" title="Silenciar pista">M</button><button data-solo="${p.id}" class="${so ? 'dm-on dm-solo' : ''}" title="Escuchar sólo esta pista">S</button></div>`;
      for (let s = 0; s < PASOS; s++) {
        const v = valorPaso(patron, p.id, s);
        h += `<div class="dm-celda v${v}${Math.floor(s / 4) % 2 ? ' dm-alt' : ''}${s % 4 === 0 ? ' dm-t' : ''}${!pistaActiva(p.id) ? ' dm-apagada' : ''}" data-p="${i}" data-s="${s}"></div>`;
      }
    });
    $('#dm-seq').innerHTML = h;
    pasoMostrado = -2;
  }
  function pintarCelda(el) {
    const patron = beat.patrones[estado.variacion];
    const p = PISTAS[+el.dataset.p];
    const v = valorPaso(patron, p.id, +el.dataset.s);
    el.className = el.className.replace(/\bv\d\b/, 'v' + v);
  }

  function renderBarra() {
    $('#dm-bpm').value = beat.bpm;
    $('#dm-genero').value = beat.genero || '';
    $('#dm-swing').value = beat.swing;
    $('#dm-swing-v').textContent = beat.swing + '%';
    $('#dm-swing-en').value = String(beat.swingEn);
    $('#dm-vol').value = prefs.volumen;
    if (document.activeElement !== $('#dm-nombre')) $('#dm-nombre').value = beat.nombre;
    raiz.querySelectorAll('[data-var]').forEach(b => b.classList.toggle('dm-on', b.dataset.var === estado.variacion));
    renderEstadoGuardado();
    renderPlay();
  }
  function renderEstadoGuardado() {
    if (!raiz) return;
    const enBiblio = beat.id && biblioteca.some(b => b.id === beat.id);
    $('#dm-guardado').textContent = !enBiblio ? '● sin guardar' : estado.sucio ? '● cambios sin guardar' : '✓ guardado';
    $('#dm-guardado').classList.toggle('dm-aviso', !enBiblio || estado.sucio);
  }
  function renderPlay() {
    if (raiz) {
      const b = $('.dm-play');
      b.textContent = motor.sonando ? '■ Stop' : '▶ Play';
      b.classList.toggle('dm-sonando', motor.sonando);
      $('.dm-fill').classList.toggle('dm-on', motor.fillPedido || (motor.sonando && motor.patronCompas === 'F' && estado.variacion !== 'F'));
    }
    renderCompanion();
  }

  // ---- Biblioteca ---------------------------------------------------------
  let seleccionBiblio = null;
  function renderBiblioteca() {
    const cancion = opciones.cancionActual ? opciones.cancionActual() : null;
    const lista = biblioteca.slice().sort((a, b) => a.nombre.localeCompare(b.nombre, 'es', { sensitivity: 'base' }));
    $('#dm-biblio-n').textContent = `${biblioteca.length}`;
    $('#dm-lista').innerHTML = lista.map(b => {
      const g = GENRES_DB[b.genero];
      const asignado = cancion && cancion.beatId === b.id;
      return `<li data-id="${b.id}" class="${b.id === seleccionBiblio ? 'dm-sel' : ''}${b.id === beat.id ? ' dm-actual' : ''}">
        <div class="dm-li-top"><b>${esc(b.nombre)}</b>${asignado ? '<span class="dm-chip" title="Asignado a la canción abierta">🔗 este tema</span>' : ''}${b.id === beat.id ? '<span class="dm-chip">en el editor</span>' : ''}</div>
        <div class="dm-li-meta">${esc(g ? g.nombre : 'Personalizado')} · ${b.bpm} BPM · A / B / Fill${b.swing ? ' · swing ' + b.swing + '%' : ''}</div>
        <div class="dm-li-acc">
          <button data-li="cargar">Cargar en editor</button>
          <button data-li="sonar" title="Carga el beat, lo pone a sonar y vuelve al cancionero">▶ Sobre el cancionero</button>
          <button data-li="asignar"${cancion ? '' : ' disabled'} title="${cancion ? 'Asociar a “' + esc(cancion.titulo) + '”' : 'No hay canción abierta'}">${asignado ? 'Quitar de la canción' : 'Asignar a canción actual'}</button>
          <button data-li="duplicar">Duplicar</button>
          <button data-li="renombrar">Renombrar</button>
          <button data-li="eliminar" class="dm-peligro">Eliminar</button>
        </div></li>`;
    }).join('') || '<li class="dm-vacio">No hay beats guardados.</li>';
  }

  function renderTodo() {
    if (beat) { prepararKit(beat.kit); aplicarSala(); }
    if (raiz && montado) { renderBarra(); renderGrilla(); renderBiblioteca(); renderKitCtl(); }
    renderCompanion();
  }

  // ---- Controles del kit ----------------------------------------------------
  function renderKitCtl() {
    if (!raiz || !montado || !beat) return;
    const k = KITS[beat.kit] || KITS[KIT_INICIAL];
    $('#dm-kitsel').value = beat.kit;
    let desc = k.desc;
    if (k.propio) {
      const n = Object.keys(infoMuestras).length;
      desc = n ? `${n} de ${PISTAS.length} cuerpos con tu muestra; el resto suena con la acústica.`
        : 'Todavía no cargaste muestras: suena la acústica. Tocá «Mis muestras…».';
    } else if (k.muestras && k.faltan) {
      desc = `No se pudieron cargar ${k.faltan} muestras (¿abriste el archivo con doble clic?): esos cuerpos suenan con la acústica.`;
    }
    $('#dm-kit-desc').textContent = desc;
    $('#dm-kit-estado').textContent = kitsListos[beat.kit] ? '' : '· preparando…';
    $('#dm-sala').value = beat.sala;
    $('#dm-sala-v').textContent = beat.sala;
    $('#dm-humano').checked = !!beat.humano;
    $('#dm-humano').disabled = !k.humano;
    $('#dm-humano').parentElement.title = k.humano
      ? 'Pequeñas diferencias de tiempo, fuerza y afinación entre golpes, como un baterista real'
      : 'Las cajas de ritmos tocan exacto: el humanizado es para los kits acústicos';
    if (!$('#dm-muestras').hidden) renderMuestras();
  }
  function cambiarKit(id) {
    if (!KITS[id]) return;
    beat.kit = id;
    beat.sala = KITS[id].sala;
    beat.humano = KITS[id].humano;
    aplicarSala();
    marcarCambio();
    prepararKit(id).then(() => {
      // Al elegir un kit se escucha un bombo y un redoblante de muestra
      if (!motor.sonando && beat.kit === id) {
        audio();
        if (ctx.state === 'suspended') ctx.resume();
        sonar('bombo', ctx.currentTime + 0.02, 0.9);
        sonar('hhCerrado', ctx.currentTime + 0.02, 0.7);
        sonar('redoblante', ctx.currentTime + 0.3, 0.9);
        sonar('hhCerrado', ctx.currentTime + 0.3, 0.6);
      }
    });
    renderKitCtl();
    if (KITS[id].propio && !Object.keys(infoMuestras).length) abrirMuestras();
  }

  // ---- Ventana "Mis muestras" -------------------------------------------------
  let pistaEligiendo = null;
  async function abrirMuestras() {
    $('#dm-muestras').hidden = false;
    try {
      const g = await idbTodas();
      infoMuestras = Object.fromEntries(Object.entries(g).map(([k, v]) => [k, v.nombre]));
    } catch (e) { /* sin IndexedDB: se ve vacío */ }
    renderMuestras();
  }
  function renderMuestras() {
    $('#dm-muestras-lista').innerHTML = PISTAS.map(p => {
      const nombre = infoMuestras[p.id];
      return `<tr><td><b>${esc(p.nombre)}</b></td>
        <td class="${nombre ? '' : 'dm-rot'}">${nombre ? esc(nombre) : '— acústica'}</td>
        <td><button data-m="elegir" data-pista="${p.id}">Elegir archivo…</button>
        <button data-m="oir" data-pista="${p.id}" title="Escuchar">▶</button>
        <button data-m="quitar" data-pista="${p.id}" ${nombre ? '' : 'disabled'} class="dm-peligro">Quitar</button></td></tr>`;
    }).join('');
  }
  async function muestrasCambiaron() {
    delete kitsListos.propio;
    await prepararKit('propio');
    renderMuestras();
    renderKitCtl();
  }
  async function guardarMuestra(pista, archivo) {
    const datos = await archivo.arrayBuffer();
    try { await new OfflineAudioContext(1, 1, 44100).decodeAudioData(datos.slice(0)); }
    catch (e) { alert(`No pude leer “${archivo.name}” como audio. Probá con un WAV o MP3.`); return; }
    if (datos.byteLength > 8 * 1024 * 1024 && !confirm(`“${archivo.name}” pesa ${(datos.byteLength / 1048576).toFixed(1)} MB. Para un golpe suelto alcanza con mucho menos. ¿Guardarlo igual?`)) return;
    try { await idbEscribir(st => st.put({ nombre: archivo.name, datos }, pista)); }
    catch (e) { alert('No se pudo guardar la muestra en el navegador.'); return; }
    await muestrasCambiaron();
    if (beat.kit !== 'propio') {
      beat.kit = 'propio'; beat.sala = KITS.propio.sala; beat.humano = KITS.propio.humano;
      aplicarSala(); marcarCambio(); renderKitCtl();
    }
    audio(); if (ctx.state === 'suspended') ctx.resume();
    sonar(pista, ctx.currentTime + 0.02, 0.9);
  }

  // ---- Acciones -------------------------------------------------------------
  function guardarEnBiblioteca() {
    const nombre = ($('#dm-nombre').value || beat.nombre || '').trim() || 'Beat sin nombre';
    beat.nombre = nombre;
    const existente = beat.id && biblioteca.find(b => b.id === beat.id);
    if (existente && !confirm(`¿Actualizar “${existente.nombre}” en la biblioteca?\n\nAceptar = actualizar · Cancelar = guardarlo como un beat nuevo`)) beat.id = null;
    beat.actualizado = Date.now();
    if (beat.id && existente) Object.assign(existente, copia(beat));
    else { beat.id = nuevoId(); biblioteca.push(copia(beat)); }
    estado.sucio = false;
    seleccionBiblio = beat.id;
    guardarBiblioteca(); guardarBorrador();
    renderTodo();
  }

  function cargarGenero(clave) {
    if (!GENRES_DB[clave]) return;
    if (estado.sucio && !confirm('Cargar el género reemplaza los patrones del editor (los cambios sin guardar se pierden). ¿Seguir?')) { renderBarra(); return; }
    beat = beatDesdeGenero(clave);
    estado.sucio = false;
    if (estado.variacion === 'F') estado.variacion = 'A';
    guardarBorrador();
    renderTodo();
  }

  function cambiarBpm(v) {
    beat.bpm = limitar(Math.round(v) || BPM_INICIAL, 40, 260);
    marcarCambio();
    if (raiz && montado) $('#dm-bpm').value = beat.bpm;
    renderCompanion();
  }

  // Tap tempo: promedio de los últimos golpes (se reinicia si pasan 2 s)
  let taps = [];
  function tap() {
    const ahora = performance.now();
    if (taps.length && ahora - taps[taps.length - 1] > 2000) taps = [];
    taps.push(ahora);
    if (taps.length > 5) taps.shift();
    if (taps.length >= 2) {
      const intervalos = taps.slice(1).map((t, i) => t - taps[i]);
      cambiarBpm(60000 / (intervalos.reduce((a, b) => a + b, 0) / intervalos.length));
    }
  }

  function exportarJSON() {
    descargar(nombreArchivo(beat.nombre) + '.beat.json', JSON.stringify({ app: 'Cancionero', tipo: 'beat', version: 1, beat }, null, 2), 'application/json');
  }
  function exportarBiblioteca() {
    const hoy = new Date().toISOString().slice(0, 10);
    descargar(`beats-${hoy}.json`, JSON.stringify({ app: 'Cancionero', tipo: 'biblioteca-beats', version: 1, beats: biblioteca }, null, 2), 'application/json');
  }
  // Acepta un beat suelto, una biblioteca o una lista de beats.
  function importarTexto(txt, modo) {
    let datos;
    try { datos = JSON.parse(txt); } catch (e) { alert('El archivo no es un JSON válido.'); return; }
    const lista = Array.isArray(datos) ? datos : datos.beats ? datos.beats : datos.beat ? [datos.beat] : [datos];
    const beats = lista.map(normalizarBeat).filter(b => b && b.patrones);
    if (!beats.length) { alert('No encontré beats en ese archivo.'); return; }
    if (modo === 'editor' && beats.length === 1) {
      if (estado.sucio && !confirm('Reemplazar el beat del editor por el importado? (los cambios sin guardar se pierden)')) return;
      beat = beats[0];
      beat.id = biblioteca.some(b => b.id === beat.id) ? beat.id : null;
      estado.sucio = true;
      guardarBorrador(); renderTodo();
      return;
    }
    let n = 0;
    beats.forEach(b => {
      const igual = biblioteca.find(x => x.id === b.id);
      if (!b.id || igual) b.id = nuevoId();
      biblioteca.push(b); n++;
    });
    guardarBiblioteca(); renderTodo();
    alert(`Se agregaron ${n} beats a la biblioteca.`);
  }

  // ---- Exportar MIDI (Format 0, canal 10) -------------------------------------
  // Frase de 8 compases: A A A Fill B B B Fill (el crash del 1 después de cada fill).
  function exportarMidi() {
    const TPQ = 480, T16 = TPQ / 4;
    const varlen = n => { const b = [n & 0x7f]; while ((n >>= 7)) b.unshift((n & 0x7f) | 0x80); return b; };
    const texto = s => [...new TextEncoder().encode(s)];
    const usNegra = Math.round(60000000 / beat.bpm);
    const ev = [];
    const nombre = texto(beat.nombre);
    ev.push({ tick: 0, o: 0, b: [0xff, 0x03, ...varlen(nombre.length), ...nombre] });
    ev.push({ tick: 0, o: 0, b: [0xff, 0x51, 0x03, (usNegra >> 16) & 255, (usNegra >> 8) & 255, usNegra & 255] });
    ev.push({ tick: 0, o: 0, b: [0xff, 0x58, 0x04, 4, 2, 24, 8] });
    const frase = ['A', 'A', 'A', 'F', 'B', 'B', 'B', 'F'];
    let crash = false;
    frase.forEach((clave, c) => {
      const patron = beat.patrones[clave];
      const marca = texto(clave === 'F' ? 'Fill' : clave);
      ev.push({ tick: c * PASOS * T16, o: 0, b: [0xff, 0x06, ...varlen(marca.length), ...marca] });
      for (let s = 0; s < PASOS; s++) {
        const sw = desfaseSwing(s, 1) * T16;          // en ticks
        const tick = Math.round(c * PASOS * T16 + s * T16 + sw);
        PISTAS.forEach(p => {
          let v = valorPaso(patron, p.id, s);
          if (s === 0 && crash && p.id === 'crash' && v === 0) v = 3;
          if (v <= 0) return;
          ev.push({ tick, o: 2, b: [0x99, p.midi, VEL_MIDI[v]] });
          ev.push({ tick: tick + Math.round(T16 * 0.9), o: 1, b: [0x89, p.midi, 0] });
        });
      }
      crash = clave === 'F';
    });
    ev.sort((a, b) => a.tick - b.tick || a.o - b.o);
    const pista = [];
    let ult = 0;
    ev.forEach(e => { pista.push(...varlen(e.tick - ult), ...e.b); ult = e.tick; });
    pista.push(0, 0xff, 0x2f, 0);
    const n = pista.length;
    const bytes = [0x4d, 0x54, 0x68, 0x64, 0, 0, 0, 6, 0, 0, 0, 1, (TPQ >> 8) & 255, TPQ & 255,
      0x4d, 0x54, 0x72, 0x6b, (n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255, ...pista];
    descargar(nombreArchivo(beat.nombre) + '.mid', new Uint8Array(bytes), 'audio/midi');
  }

  // ---- Enlace para compartir ---------------------------------------------------
  function urlDelBeat() {
    const b = copia(beat);
    delete b.id; delete b.actualizado;
    return location.href.split('#')[0] + '#beat=' + aBase64(JSON.stringify(b));
  }
  async function copiarURL() {
    const url = urlDelBeat();
    try { await navigator.clipboard.writeText(url); avisar('Enlace copiado al portapapeles'); }
    catch (e) { prompt('Copiá este enlace:', url); }
  }
  function cargarDesdeURL(hash) {
    const m = String(hash || '').match(/^#beat=([A-Za-z0-9_-]+)/);
    if (!m) return false;
    try {
      const b = normalizarBeat(JSON.parse(deBase64(m[1])));
      if (!b) return false;
      b.id = null;
      beat = b;
      estado.sucio = true;
      guardarBorrador();
      renderTodo();
      return true;
    } catch (e) { alert('El enlace del beat está dañado.'); return false; }
  }
  function avisar(txt) {
    const a = document.createElement('div');
    a.className = 'dm-toast';
    a.textContent = txt;
    document.body.appendChild(a);
    setTimeout(() => a.remove(), 2200);
  }

  // ---- Eventos de la pestaña -------------------------------------------------
  let pintando = null;   // { valor } mientras se arrastra sobre la grilla
  function enlazarVista() {
    raiz.addEventListener('click', e => {
      const b = e.target.closest('button');
      if (!b || !raiz.contains(b)) return;
      if (b.dataset.var) { estado.variacion = b.dataset.var; guardarBorrador(); renderBarra(); renderGrilla(); return; }
      if (b.dataset.mute) { const id = b.dataset.mute; estado.mutes.has(id) ? estado.mutes.delete(id) : estado.mutes.add(id); renderGrilla(); return; }
      if (b.dataset.solo) { const id = b.dataset.solo; estado.solos.has(id) ? estado.solos.delete(id) : estado.solos.add(id); renderGrilla(); return; }
      if (b.dataset.oir) { audio(); if (ctx.state === 'suspended') ctx.resume(); sonar(b.dataset.oir, ctx.currentTime + 0.01, 0.85); iluminar(PISTAS.find(p => p.id === b.dataset.oir).pieza); return; }
      if (b.dataset.li) { accionBiblioteca(b.dataset.li, b.closest('li').dataset.id); return; }
      switch (b.dataset.acc) {
        case 'play': alternar(); break;
        case 'bpm-': cambiarBpm(beat.bpm - (e.shiftKey ? 5 : 1)); break;
        case 'bpm+': cambiarBpm(beat.bpm + (e.shiftKey ? 5 : 1)); break;
        case 'tap': tap(); break;
        case 'fill': pedirFill(); break;
        case 'guardar': guardarEnBiblioteca(); break;
        case 'limpiar':
          if (confirm(`¿Borrar todos los golpes de “${VARIACIONES[estado.variacion]}”?`)) {
            beat.patrones[estado.variacion] = patronVacio(); marcarCambio(); renderGrilla();
          }
          break;
        case 'exp-json': exportarJSON(); break;
        case 'imp-json': modoImportar = 'editor'; $('#dm-archivo').click(); break;
        case 'exp-midi': exportarMidi(); break;
        case 'url': copiarURL(); break;
        case 'exp-biblio': exportarBiblioteca(); break;
        case 'imp-biblio': modoImportar = 'biblioteca'; $('#dm-archivo').click(); break;
        case 'muestras': abrirMuestras(); break;
        case 'cerrar-muestras': $('#dm-muestras').hidden = true; break;
        default: break;
      }
    });
    let modoImportar = 'editor';
    $('#dm-archivo').addEventListener('change', async e => {
      const f = e.target.files[0];
      if (f) importarTexto(await f.text(), modoImportar);
      e.target.value = '';
    });
    $('#dm-lista').addEventListener('click', e => {
      const li = e.target.closest('li[data-id]');
      if (!li || e.target.closest('button')) return;
      seleccionBiblio = seleccionBiblio === li.dataset.id ? null : li.dataset.id;
      renderBiblioteca();
    });
    $('#dm-lista').addEventListener('dblclick', e => {
      const li = e.target.closest('li[data-id]');
      if (li && !e.target.closest('button')) accionBiblioteca('cargar', li.dataset.id);
    });
    $('#dm-bpm').addEventListener('change', e => cambiarBpm(+e.target.value));
    $('#dm-genero').addEventListener('change', e => cargarGenero(e.target.value));
    $('#dm-swing').addEventListener('input', e => { beat.swing = +e.target.value; $('#dm-swing-v').textContent = beat.swing + '%'; marcarCambio(); });
    $('#dm-swing-en').addEventListener('change', e => { beat.swingEn = +e.target.value; marcarCambio(); });
    $('#dm-vol').addEventListener('input', e => { prefs.volumen = +e.target.value; aplicarVolumen(); guardarPrefs(); renderCompanion(); });
    $('#dm-nombre').addEventListener('input', e => { beat.nombre = e.target.value; marcarCambio(); renderCompanion(); });

    // Kit, sala, humanizado y muestras propias
    $('#dm-kitsel').addEventListener('change', e => cambiarKit(e.target.value));
    $('#dm-sala').addEventListener('input', e => { beat.sala = +e.target.value; $('#dm-sala-v').textContent = beat.sala; aplicarSala(); marcarCambio(); });
    $('#dm-humano').addEventListener('change', e => { beat.humano = e.target.checked; marcarCambio(); });
    $('#dm-muestras').addEventListener('click', async e => {
      if (e.target === e.currentTarget) { e.currentTarget.hidden = true; return; }   // clic afuera = cerrar
      const b = e.target.closest('[data-m]');
      if (!b) return;
      const pista = b.dataset.pista;
      if (b.dataset.m === 'elegir') { pistaEligiendo = pista; $('#dm-archivo-audio').click(); }
      if (b.dataset.m === 'oir') {
        audio(); if (ctx.state === 'suspended') ctx.resume();
        const antes = beat.kit;
        beat.kit = 'propio';                  // se escucha la muestra aunque el beat use otro kit
        await prepararKit('propio');
        sonar(pista, ctx.currentTime + 0.02, 0.9);
        beat.kit = antes;
        iluminar(PISTAS.find(p => p.id === pista).pieza);
      }
      if (b.dataset.m === 'quitar') {
        try { await idbEscribir(st => st.delete(pista)); } catch (err) { /* nada */ }
        await muestrasCambiaron();
      }
    });
    $('#dm-archivo-audio').addEventListener('change', async e => {
      const f = e.target.files[0];
      e.target.value = '';
      if (f && pistaEligiendo) await guardarMuestra(pistaEligiendo, f);
    });

    // Batería: clic en un cuerpo = escucharlo
    raiz.querySelector('.dm-kit-svg').addEventListener('pointerdown', e => {
      const g = e.target.closest('.dm-pieza');
      if (!g) return;
      const pieza = g.dataset.pieza;
      const pista = pieza === 'hh' ? (e.shiftKey ? 'hhAbierto' : 'hhCerrado') : pieza;
      audio(); if (ctx.state === 'suspended') ctx.resume();
      sonar(pista, ctx.currentTime + 0.005, 0.9);
      iluminar(pieza);
    });

    // Grilla: clic, arrastrar para pintar, acentos con Shift o clic derecho
    const seq = $('#dm-seq');
    const aplicar = (el, valor) => {
      const p = PISTAS[+el.dataset.p], s = +el.dataset.s;
      const patron = beat.patrones[estado.variacion];
      if (valorPaso(patron, p.id, s) === valor) return;
      ponerPaso(patron, p.id, s, valor);
      pintarCelda(el);
      marcarCambio();
      if (valor > 0 && !motor.sonando) { audio(); sonar(p.id, ctx.currentTime + 0.005, VELOCIDAD[valor]); }
    };
    seq.addEventListener('pointerdown', e => {
      const el = e.target.closest('.dm-celda');
      if (!el) return;
      e.preventDefault();
      const p = PISTAS[+el.dataset.p], s = +el.dataset.s;
      const v = valorPaso(beat.patrones[estado.variacion], p.id, s);
      if (e.button === 2 || e.shiftKey) {
        // Ciclo de dinámica: acento → ghost → normal (en una celda apagada: acento)
        aplicar(el, v === 0 ? 3 : v === 3 ? 1 : v === 1 ? 2 : 3);
        return;
      }
      if (e.button !== 0) return;
      pintando = { valor: v > 0 ? 0 : 2 };
      aplicar(el, pintando.valor);
      seq.setPointerCapture(e.pointerId);
    });
    seq.addEventListener('pointermove', e => {
      if (!pintando) return;
      const el = document.elementFromPoint(e.clientX, e.clientY);
      const celda = el && el.closest('#dm-seq .dm-celda');
      if (celda) aplicar(celda, pintando.valor);
    });
    const soltar = () => { pintando = null; };
    seq.addEventListener('pointerup', soltar);
    seq.addEventListener('pointercancel', soltar);
    seq.addEventListener('contextmenu', e => { if (e.target.closest('.dm-celda')) e.preventDefault(); });
  }

  function accionBiblioteca(acc, id) {
    const b = biblioteca.find(x => x.id === id);
    if (!b) return;
    switch (acc) {
      case 'cargar': cargarBeat(b); break;
      case 'sonar':
        if (cargarBeat(b)) { arrancar(); if (opciones.irAlCancionero) opciones.irAlCancionero(); }
        break;
      case 'asignar': asignarACancion(b.id); break;
      case 'duplicar': {
        const d = Object.assign(copia(b), { id: nuevoId(), nombre: b.nombre + ' (copia)', actualizado: Date.now() });
        biblioteca.push(d); seleccionBiblio = d.id; guardarBiblioteca(); renderBiblioteca(); renderCompanion();
        break;
      }
      case 'renombrar': {
        const n = prompt('Nuevo nombre del beat:', b.nombre);
        if (n && n.trim()) {
          b.nombre = n.trim().slice(0, 80);
          if (beat.id === b.id) beat.nombre = b.nombre;
          guardarBiblioteca(); guardarBorrador(); renderTodo();
        }
        break;
      }
      case 'eliminar':
        if (!confirm(`¿Eliminar “${b.nombre}” de la biblioteca?\nNo se puede deshacer (salvo que tengas la biblioteca exportada).`)) return;
        biblioteca = biblioteca.filter(x => x.id !== id);
        if (beat.id === id) { beat.id = null; estado.sucio = true; guardarBorrador(); }
        guardarBiblioteca(); renderTodo();
        break;
      default: break;
    }
  }

  // Asociar (o desasociar) un beat a la canción abierta. Lo guarda la app.
  function asignarACancion(id) {
    const c = opciones.cancionActual && opciones.cancionActual();
    if (!c || !opciones.asignarACancion) return;
    opciones.asignarACancion(c.beatId === id ? null : id);
    ofertaId = null;
    renderBiblioteca(); renderCompanion();
  }

  // =====================================================================
  // MINI-REPRODUCTOR FLOTANTE (sobre el cancionero)
  // =====================================================================
  let comp = null;
  let ofertaId = null;          // beat del tema que se ofrece cargar
  function crearCompanion() {
    comp = document.createElement('div');
    comp.id = 'dm-companion';
    comp.innerHTML = `
      <button class="dmc-icono" data-c="expandir" title="Batería (mostrar el mini-reproductor)">🥁<span class="dmc-led"></span></button>
      <div class="dmc-cuerpo">
        <button class="dmc-play" data-c="play" title="Play / Stop de la batería">▶</button>
        <div class="dmc-info"><b id="dmc-nombre"></b><span id="dmc-meta"></span></div>
        <span class="dmc-bpm"><button data-c="bpm-" title="−1 BPM">−</button><b id="dmc-bpm"></b><button data-c="bpm+" title="+1 BPM">+</button></span>
        <select id="dmc-sel" title="Cambiar de beat"></select>
        <button data-c="fill" title="Redoble en el próximo compás">Fill</button>
        <label class="dmc-sinc" title="Arranca y para junto con la maqueta, al tempo de la maqueta"><input type="checkbox" id="dmc-sinc"> con la maqueta</label>
        <button data-c="asignar" id="dmc-asignar"></button>
        <button data-c="editar" class="dmc-editar" title="Ir a la caja de ritmos">✎ Volver a editar</button>
        <button data-c="colapsar" title="Achicar">—</button>
      </div>
      <div class="dmc-oferta" id="dmc-oferta" hidden></div>`;
    document.body.appendChild(comp);
    comp.addEventListener('click', e => {
      const b = e.target.closest('[data-c]');
      if (!b) return;
      switch (b.dataset.c) {
        case 'expandir': prefs.colapsado = false; guardarPrefs(); break;
        case 'colapsar': prefs.colapsado = true; guardarPrefs(); break;
        case 'play': alternar(); break;
        case 'bpm-': if (!motor.bpmForzado) cambiarBpm(beat.bpm - 1); break;
        case 'bpm+': if (!motor.bpmForzado) cambiarBpm(beat.bpm + 1); break;
        case 'fill': pedirFill(); break;
        case 'editar': if (opciones.irAEditar) opciones.irAEditar(); break;
        case 'asignar':
          if (!beat.id || !biblioteca.some(x => x.id === beat.id)) { alert('Primero guardá el beat en la biblioteca (desde la caja de ritmos).'); return; }
          asignarACancion(beat.id);
          break;
        case 'cargar-oferta': { const o = biblioteca.find(x => x.id === ofertaId); ofertaId = null; if (o) { const sonaba = motor.sonando; cargarBeat(o); if (sonaba && !motor.sonando) arrancar(); } break; }
        case 'cerrar-oferta': ofertaId = null; break;
        default: break;
      }
      renderCompanion();
    });
    comp.querySelector('#dmc-sel').addEventListener('change', e => {
      const b = biblioteca.find(x => x.id === e.target.value);
      if (b) cargarBeat(b);
      renderCompanion();
    });
    comp.querySelector('#dmc-sinc').addEventListener('change', e => { prefs.sincronizar = e.target.checked; guardarPrefs(); });
  }
  function renderCompanion() {
    if (!comp || !beat) return;
    comp.hidden = !(soloReproduccion || cancioneroVisible);
    comp.classList.toggle('dmc-colapsado', prefs.colapsado);
    comp.classList.toggle('dmc-sonando', motor.sonando);
    comp.querySelector('.dmc-play').textContent = motor.sonando ? '■' : '▶';
    comp.querySelector('#dmc-nombre').textContent = beat.nombre + (estado.sucio ? ' •' : '');
    const g = GENRES_DB[beat.genero];
    const partes = [];
    if (motor.porMaqueta) partes.push('siguiendo la maqueta');
    else if (g && g.nombre !== beat.nombre) partes.push(g.nombre);
    if (motor.sonando) partes.push(motor.patronCompas === 'F' ? 'Fill' : motor.patronCompas === 'B' ? 'Variación B' : 'Base A');
    comp.querySelector('#dmc-meta').textContent = partes.join(' · ') || (g ? 'Detenido' : 'Personalizado');
    comp.querySelector('#dmc-bpm').textContent = Math.round(bpmActual());
    comp.querySelector('#dmc-bpm').title = motor.bpmForzado ? 'Tempo de la maqueta' : 'BPM del beat';
    const sel = comp.querySelector('#dmc-sel');
    const lista = biblioteca.slice().sort((a, b) => a.nombre.localeCompare(b.nombre, 'es', { sensitivity: 'base' }));
    const enBiblio = beat.id && lista.some(b => b.id === beat.id);
    sel.innerHTML = (enBiblio ? '' : `<option value="">${esc(beat.nombre)} (sin guardar)</option>`) +
      lista.map(b => `<option value="${b.id}">${esc(b.nombre)}</option>`).join('');
    sel.value = enBiblio ? beat.id : '';
    comp.querySelector('#dmc-sinc').checked = prefs.sincronizar;
    const c = opciones.cancionActual && opciones.cancionActual();
    const asig = comp.querySelector('#dmc-asignar');
    asig.hidden = !c || soloReproduccion;
    if (c) {
      const asignado = c.beatId && c.beatId === beat.id;
      asig.textContent = asignado ? '🔗 Base de este tema' : 'Asignar a este tema';
      asig.title = asignado ? 'Este beat se carga al abrir el tema (clic para quitar)' : `Asociar este beat a “${c.titulo}”`;
      asig.classList.toggle('dmc-on', !!asignado);
    }
    comp.querySelector('.dmc-editar').hidden = soloReproduccion;
    const of = comp.querySelector('#dmc-oferta');
    const o = ofertaId && biblioteca.find(x => x.id === ofertaId);
    of.hidden = !o;
    if (o) of.innerHTML = `Este tema tiene base: <b>${esc(o.nombre)}</b> <button data-c="cargar-oferta">Cargar</button> <button data-c="cerrar-oferta" title="Ahora no">✕</button>`;
  }

  // =====================================================================
  // ESTILOS (todo dentro de #drum-machine-app y #dm-companion)
  // =====================================================================
  const CSS = `
  #drum-machine-app, #dm-companion {
    --dm-fondo:#131314; --dm-panel:#1E1F20; --dm-panel2:#282A2C; --dm-borde:#3C4043;
    --dm-texto:#E3E3E3; --dm-suave:#9AA0A6; --dm-acento:#1A73E8; --dm-acento2:#4A90E2; --dm-golpe:#FACC15;
    font-family: "Google Sans", "Segoe UI", system-ui, -apple-system, Roboto, sans-serif;
  }
  #drum-machine-app { position:relative; height:100%; width:100%; display:flex; flex-direction:column; background:var(--dm-fondo); color:var(--dm-texto); font-size:13px; overflow:hidden; }
  #drum-machine-app *, #dm-companion * { box-sizing:border-box; }
  #drum-machine-app button, #drum-machine-app input, #drum-machine-app select,
  #dm-companion button, #dm-companion select { font:inherit; color:var(--dm-texto); }
  #drum-machine-app button, #dm-companion button {
    background:var(--dm-panel2); border:1px solid var(--dm-borde); border-radius:8px; padding:5px 10px; cursor:pointer; white-space:nowrap;
  }
  #drum-machine-app button:hover, #dm-companion button:hover { border-color:var(--dm-acento2); }
  #drum-machine-app button:disabled { opacity:.45; cursor:default; }
  #drum-machine-app input, #drum-machine-app select, #dm-companion select {
    background:var(--dm-fondo); border:1px solid var(--dm-borde); border-radius:8px; padding:5px 8px;
  }
  #drum-machine-app input[type=range], #dm-companion input[type=range] { accent-color:var(--dm-acento); padding:0; border:0; background:none; }
  #drum-machine-app .dm-prim { background:var(--dm-acento); border-color:var(--dm-acento); color:#fff; }
  #drum-machine-app .dm-on { background:var(--dm-acento); border-color:var(--dm-acento); color:#fff; }
  #drum-machine-app .dm-peligro:hover { border-color:#F28B82; color:#F28B82; }
  #drum-machine-app .dm-rot { color:var(--dm-suave); font-size:12px; }
  #drum-machine-app .dm-num { min-width:32px; font-weight:600; }

  .dm-barra { display:flex; flex-wrap:wrap; gap:8px 14px; align-items:center; padding:8px 12px; background:var(--dm-panel); border-bottom:1px solid var(--dm-borde); flex:none; }
  .dm-grupo { display:inline-flex; align-items:center; gap:5px; }
  #dm-bpm { width:62px; text-align:center; font-weight:700; }
  #dm-genero { max-width:220px; }
  #dm-nombre { width:170px; font-weight:600; }
  .dm-play { min-width:86px; font-weight:700; }
  .dm-play.dm-sonando { background:#188038 !important; border-color:#188038 !important; }
  .dm-fill.dm-on { background:var(--dm-golpe) !important; border-color:var(--dm-golpe) !important; color:#131314 !important; }
  .dm-acciones { flex-wrap:wrap; }
  #dm-guardado.dm-aviso { color:var(--dm-golpe); }

  .dm-cuerpo { flex:1; min-height:0; display:grid; grid-template-columns:minmax(0,1fr) 300px; gap:10px; padding:10px; }
  .dm-izq { display:flex; flex-direction:column; gap:8px; min-height:0; min-width:0; }
  .dm-kit { flex:0 0 30%; min-height:150px; max-height:250px; display:flex; gap:12px; background:var(--dm-panel); border:1px solid var(--dm-borde); border-radius:12px; padding:8px 10px; }
  .dm-kit-ctl { flex:0 0 250px; display:flex; flex-direction:column; justify-content:center; gap:6px; min-width:0; }
  .dm-kit-ctl select { width:100%; }
  .dm-kit-desc { font-size:11px; color:var(--dm-suave); line-height:1.3; max-height:2.7em; overflow:hidden; }
  .dm-fila { display:flex; align-items:center; gap:8px; }
  .dm-fila input[type=range] { flex:1; min-width:60px; }
  .dm-fila label { display:inline-flex; align-items:center; gap:5px; cursor:pointer; flex:1; }
  .dm-fila input[type=checkbox] { accent-color:var(--dm-acento); padding:0; }
  .dm-fila button { font-size:12px; padding:3px 8px !important; }
  #dm-kit-estado { color:var(--dm-golpe); }
  .dm-kit-dibujo { flex:1; min-width:0; display:flex; justify-content:center; align-items:center; }
  .dm-kit-svg { height:100%; width:auto; max-width:100%; }
  .dm-modal { position:absolute; inset:0; background:rgba(0,0,0,.55); display:flex; align-items:center; justify-content:center; z-index:20; }
  .dm-modal[hidden] { display:none; }
  .dm-modal-caja { background:var(--dm-panel); border:1px solid var(--dm-borde); border-radius:14px; padding:14px 16px; width:min(620px, 94%); max-height:90%; overflow:auto; box-shadow:0 14px 40px rgba(0,0,0,.6); }
  .dm-modal-cab { display:flex; justify-content:space-between; align-items:center; font-size:15px; }
  .dm-modal-caja p { margin:8px 0 12px; line-height:1.4; }
  .dm-muestras-tabla { width:100%; border-collapse:collapse; }
  .dm-muestras-tabla td { padding:5px 4px; border-top:1px solid var(--dm-borde); white-space:nowrap; }
  .dm-muestras-tabla td:nth-child(2) { white-space:normal; word-break:break-all; width:100%; }
  .dm-muestras-tabla button { font-size:12px; padding:3px 8px !important; }
  .dm-fierros line { stroke:#5F6368; stroke-width:3; stroke-linecap:round; }
  .dm-pieza { cursor:pointer; }
  .dm-pieza .dm-cuerpo { fill:var(--dm-acento); stroke:var(--dm-acento2); stroke-width:2; transition:fill .28s ease-out; }
  .dm-pieza .dm-casco { fill:#174EA6; stroke:var(--dm-acento2); stroke-width:2; transition:fill .28s ease-out; }
  .dm-pieza .dm-borde { fill:#8AB4F8; }
  .dm-pieza:hover .dm-cuerpo { fill:var(--dm-acento2); }
  .dm-pieza.golpe .dm-cuerpo, .dm-pieza.golpe .dm-casco { fill:var(--dm-golpe); transition:none; }

  .dm-seq { flex:1; min-height:0; display:grid; grid-template-columns:118px 54px repeat(16, minmax(16px, 1fr)); grid-template-rows:20px repeat(8, minmax(18px, 1fr)); gap:3px; user-select:none; touch-action:none; }
  .dm-cab { text-align:center; font-size:11px; color:var(--dm-suave); line-height:20px; border-radius:4px; }
  .dm-cab.dm-tiempo { color:var(--dm-texto); font-weight:700; }
  .dm-cab.dm-ph { background:var(--dm-golpe); color:#131314; }
  .dm-nombre-pista { text-align:left; font-size:12px; padding:0 8px !important; overflow:hidden; text-overflow:ellipsis; }
  .dm-ms { display:flex; gap:3px; }
  .dm-ms button { flex:1; padding:0 !important; font-size:11px; font-weight:700; }
  .dm-ms button.dm-solo { background:#E37400 !important; border-color:#E37400 !important; }
  .dm-celda { background:var(--dm-panel2); border-radius:4px; cursor:pointer; position:relative; border:1px solid transparent; }
  .dm-celda.dm-alt { background:#323538; }
  .dm-celda.dm-t { border-left-color:#5F6368; }
  .dm-celda:hover { border-color:var(--dm-acento2); }
  .dm-celda.v1 { background:rgba(26,115,232,.38); }
  .dm-celda.v1::after { content:''; position:absolute; inset:35%; border-radius:50%; background:#8AB4F8; opacity:.8; }
  .dm-celda.v2 { background:var(--dm-acento); }
  .dm-celda.v3 { background:var(--dm-acento2); box-shadow:inset 0 0 0 2px #fff; }
  .dm-celda.dm-apagada { opacity:.4; }
  .dm-celda.dm-ph { outline:2px solid var(--dm-golpe); outline-offset:-1px; }
  .dm-celda.dm-ph.v1, .dm-celda.dm-ph.v2, .dm-celda.dm-ph.v3 { background:var(--dm-golpe); }
  .dm-ayuda { font-size:11px; color:var(--dm-suave); flex:none; }

  .dm-biblio { background:var(--dm-panel); border:1px solid var(--dm-borde); border-radius:12px; display:flex; flex-direction:column; min-height:0; }
  .dm-biblio-cab { display:flex; justify-content:space-between; align-items:center; padding:10px 12px; border-bottom:1px solid var(--dm-borde); }
  #dm-lista { list-style:none; margin:0; padding:6px; overflow:auto; flex:1; }
  #dm-lista li { padding:8px 10px; border-radius:8px; cursor:pointer; margin-bottom:3px; border:1px solid transparent; }
  #dm-lista li:hover { background:var(--dm-panel2); }
  #dm-lista li.dm-sel { background:var(--dm-panel2); border-color:var(--dm-borde); }
  #dm-lista li.dm-actual { box-shadow:inset 3px 0 0 var(--dm-acento); }
  #dm-lista .dm-li-top { display:flex; gap:6px; align-items:center; flex-wrap:wrap; }
  #dm-lista .dm-li-meta { color:var(--dm-suave); font-size:11px; margin-top:2px; }
  #dm-lista .dm-chip { font-size:10px; color:var(--dm-acento2); border:1px solid var(--dm-borde); border-radius:10px; padding:0 6px; }
  #dm-lista .dm-li-acc { display:none; flex-wrap:wrap; gap:4px; margin-top:7px; }
  #dm-lista li.dm-sel .dm-li-acc { display:flex; }
  #dm-lista .dm-li-acc button { font-size:11px; padding:3px 7px; }
  #dm-lista .dm-vacio { color:var(--dm-suave); cursor:default; }
  .dm-biblio-pie { display:flex; gap:6px; padding:8px; border-top:1px solid var(--dm-borde); }
  .dm-biblio-pie button { flex:1; font-size:12px; }

  /* Pantallas chicas / celular: todo en una columna con scroll vertical */
  @media (max-width: 900px), (max-height: 560px) {
    #drum-machine-app { overflow-y:auto; overflow-x:hidden; display:block; }
    .dm-cuerpo { display:flex; flex-direction:column; flex:none; }
    .dm-izq { min-height:auto; }
    .dm-kit { flex:none; max-height:none; }
    .dm-seq { flex:none; grid-template-rows:20px repeat(8, 30px); }
    .dm-biblio { flex:none; height:380px; }
  }
  @media (max-width: 640px) {
    .dm-barra { gap:6px 8px; padding:8px; }
    #dm-nombre { width:100%; }
    .dm-kit { flex-direction:column; gap:6px; }
    .dm-kit-ctl { flex:none; }
    .dm-kit-dibujo { height:110px; }
    /* La grilla se desliza de costado; los nombres de las pistas quedan fijos */
    .dm-seq { grid-template-columns:76px 40px repeat(16, 24px); overflow-x:auto; padding-bottom:4px; }
    .dm-nombre-pista, .dm-ms, .dm-esq { position:sticky; z-index:1; background:var(--dm-fondo); }
    .dm-nombre-pista, .dm-esq:first-child { left:0; }
    .dm-ms, .dm-esq:nth-child(2) { left:79px; }
    .dm-nombre-pista { font-size:11px; padding:0 5px !important; background:var(--dm-panel2); }
    .dm-ayuda { display:none; }
  }

  /* ---- Mini-reproductor ---- */
  #dm-companion { position:fixed; right:16px; bottom:16px; z-index:45; color:var(--dm-texto); font-size:12px;
    background:var(--dm-panel); border:1px solid var(--dm-borde); border-radius:14px; box-shadow:0 10px 30px rgba(0,0,0,.5);
    max-width:min(560px, calc(100vw - 32px)); }
  body.modo-leer #dm-companion { bottom:76px; }
  #dm-companion[hidden] { display:none; }
  #dm-companion .dmc-icono { display:none; position:relative; font-size:20px; padding:8px 12px; border-radius:14px; background:var(--dm-panel); border:0; }
  #dm-companion.dmc-colapsado { border-radius:14px; }
  #dm-companion.dmc-colapsado .dmc-icono { display:block; }
  #dm-companion.dmc-colapsado .dmc-cuerpo, #dm-companion.dmc-colapsado .dmc-oferta { display:none; }
  #dm-companion .dmc-led { position:absolute; top:6px; right:6px; width:8px; height:8px; border-radius:50%; background:#5F6368; }
  #dm-companion.dmc-sonando .dmc-led { background:var(--dm-golpe); box-shadow:0 0 8px var(--dm-golpe); }
  #dm-companion .dmc-cuerpo { display:flex; flex-wrap:wrap; align-items:center; gap:6px; padding:8px 10px; }
  #dm-companion .dmc-cuerpo button { padding:4px 8px; }
  #dm-companion .dmc-play { background:var(--dm-acento); border-color:var(--dm-acento); color:#fff; font-weight:700; min-width:38px; }
  #dm-companion.dmc-sonando .dmc-play { background:#188038; border-color:#188038; }
  #dm-companion .dmc-info { display:flex; flex-direction:column; min-width:110px; max-width:180px; }
  #dm-companion .dmc-info b { white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
  #dm-companion .dmc-info span { color:var(--dm-suave); font-size:11px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
  #dm-companion .dmc-bpm { display:inline-flex; align-items:center; gap:3px; }
  #dm-companion .dmc-bpm b { min-width:30px; text-align:center; }
  #dm-companion #dmc-sel { max-width:150px; padding:3px 6px; }
  #dm-companion .dmc-sinc { display:inline-flex; align-items:center; gap:4px; color:var(--dm-suave); cursor:pointer; }
  #dm-companion .dmc-on { border-color:var(--dm-acento2); color:#8AB4F8; }
  #dm-companion .dmc-oferta { border-top:1px solid var(--dm-borde); padding:6px 10px; color:var(--dm-suave); display:flex; gap:6px; align-items:center; flex-wrap:wrap; }
  #dm-companion .dmc-oferta[hidden] { display:none; }
  #dm-companion .dmc-oferta b { color:var(--dm-texto); }
  .dm-toast { position:fixed; left:50%; bottom:28px; transform:translateX(-50%); background:#282A2C; color:#E3E3E3; border:1px solid #3C4043;
    padding:8px 14px; border-radius:10px; z-index:80; font:13px "Segoe UI", system-ui, sans-serif; box-shadow:0 6px 20px rgba(0,0,0,.4); }
  `;

  function inyectarEstilos() {
    if (document.getElementById('dm-estilos')) return;
    const st = document.createElement('style');
    st.id = 'dm-estilos';
    st.textContent = CSS;
    document.head.appendChild(st);
  }

  // Teclado de la pestaña (sólo cuando está visible y no se escribe en un campo)
  function teclado(e) {
    if (!vistaVisible) return;
    if (/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName)) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const k = e.key.toLowerCase();
    if (e.key === ' ') { e.preventDefault(); alternar(); }
    else if (k === 'a' || k === 'b') { estado.variacion = k.toUpperCase(); guardarBorrador(); renderBarra(); renderGrilla(); }
    else if (k === 'f') pedirFill();
    else if (k === 't') tap();
  }

  // =====================================================================
  // API PÚBLICA — window.SongbookBeats
  // =====================================================================
  window.SongbookBeats = {
    GENRES_DB,
    /**
     * Monta la caja de ritmos.
     * opciones = {
     *   contenedor:        elemento donde va la pestaña (#drum-machine-app)
     *   soloReproduccion:  true en la ventana de lectura (no guarda el borrador)
     *   obtenerContexto(): AudioContext compartido (opcional)
     *   irAEditar():       mostrar la pestaña de la batería
     *   irAlCancionero():  volver a la vista de la canción
     *   cancionActual():   { id, titulo, beatId } de la canción abierta
     *   asignarACancion(beatId|null): guardar el beat en la canción abierta
     * }
     */
    montar(op) {
      opciones = op || {};
      soloReproduccion = !!opciones.soloReproduccion;
      obtenerContexto = opciones.obtenerContexto || null;
      inyectarEstilos();
      cargarTodo();
      if (opciones.contenedor && !soloReproduccion) {
        raiz = opciones.contenedor;
        raiz.innerHTML = plantilla();
        montado = true;
        enlazarVista();
      }
      crearCompanion();
      document.addEventListener('keydown', teclado);
      renderTodo();
    },
    // La app avisa qué se ve: la pestaña de batería o el cancionero.
    mostrar() { vistaVisible = true; cancioneroVisible = false; renderTodo(); },
    ocultar() { vistaVisible = false; marcarCabezal(-1); },
    vistaCancionero(visible) { cancioneroVisible = visible; if (visible) vistaVisible = false; renderCompanion(); },
    // Al abrir una canción: si tiene beat asociado, se carga (o se ofrece si ya suena otro).
    alAbrirCancion(c) {
      ofertaId = null;
      if (c && c.beatId) {
        const b = biblioteca.find(x => x.id === c.beatId);
        if (b && b.id !== beat.id) {
          if (motor.sonando || estado.sucio) ofertaId = b.id;
          else cargarBeat(b, true);
        }
      }
      if (montado) renderBiblioteca();
      renderCompanion();
    },
    // Sincronía con la maqueta: arranca en el mismo instante y al mismo tempo.
    // arranque = { t0: hora en el AudioContext compartido, pulso: pulso del tema donde arrancó }
    // Arranca sola sólo si el tema tiene este beat asignado o si la batería ya
    // estaba sonando (en ese caso se re-alinea con la maqueta).
    sincronizarInicio(arranque, tempo) {
      if (!prefs.sincronizar || !arranque || !obtenerContexto) return;
      const c = opciones.cancionActual && opciones.cancionActual();
      const deLaCancion = c && c.beatId && c.beatId === beat.id;
      if (!deLaCancion && !motor.sonando) return;
      // Se recuerda cómo estaba, para devolverla así cuando pare la maqueta
      const previo = motor.porMaqueta ? motor.previo : { sonando: motor.sonando };
      motor.bpmForzado = limitar(tempo || beat.bpm, 40, 260);
      const paso = Math.round(((arranque.pulso || 0) % 4) * 4) % PASOS;
      arrancar({ t0: arranque.t0, paso });
      motor.porMaqueta = true;
      motor.previo = previo;
      renderCompanion();
    },
    sincronizarFin() {
      if (!motor.porMaqueta) return;
      if (motor.previo && motor.previo.sonando) {
        // Ya sonaba antes de la maqueta: sigue sola, con su propio tempo
        motor.porMaqueta = false;
        motor.bpmForzado = null;
        renderCompanion();
      } else parar();
    },
    cargarDesdeURL,
    reproducir: () => arrancar(),
    parar,
    get sonando() { return motor.sonando; },
    get beatActual() { return beat ? copia(beat) : null; },
    biblioteca: () => copia(biblioteca),
  };
})();
