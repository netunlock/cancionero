// =====================================================================
// sonido.js — Instrumentos (Web Audio), secuenciador de bloques,
//             salida MIDI (Web MIDI) y exportación a archivo .mid
// ---------------------------------------------------------------------
// Toda la música sale de UNA función: notasDelBloque(). Esa lista de
// notas abstractas (en pulsos) la consumen tanto el reproductor en vivo
// como el exportador MIDI, así suenan igual.
// =====================================================================
const Sonido = (() => {
  let ctx = null;          // AudioContext (se crea con el primer clic: lo exige el navegador)
  let bus = null;          // mezcla (acordes + bajo, con reverb)
  let gGeneral, gAcordes, gBajo, gMetro;   // volúmenes: general, acordes, bajo, metrónomo
  let salidaActual = null;  // canal por donde sale la nota que se está creando
  const vivos = new Set(); // voces sonando, para poder cortarlas al parar
  let salidaMidi = null;   // MIDIOutput elegido (o null = sintetizador interno)
  let accesoMidi = null;

  const AFINACION = [40, 45, 50, 55, 59, 64];
  const hz = m => 440 * Math.pow(2, (m - 69) / 12);

  // Instrumentos disponibles: nombre visible y programa General MIDI.
  const INSTRUMENTOS = {
    organo: { nombre: 'Órgano', gm: 16 },
    piano: { nombre: 'Piano', gm: 0 },
    epiano: { nombre: 'Piano eléctrico', gm: 4 },
    cuerdas: { nombre: 'Cuerdas', gm: 48 },
    pad: { nombre: 'Pad', gm: 89 },
    guitarra: { nombre: 'Guitarra', gm: 25 },
  };
  const PATRONES = {
    sostenido: 'Sostenido',
    negras: 'Negras',
    rasgueo: 'Rasgueo',
    arpegio: 'Arpegio',
  };

  // ---- Arranque del motor de audio ---------------------------------
  function iniciar() {
    if (ctx) return ctx;
    ctx = new (window.AudioContext || window.webkitAudioContext)();
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14; comp.ratio.value = 3;
    comp.connect(ctx.destination);
    bus = ctx.createGain();
    bus.gain.value = 0.55;
    gGeneral = ctx.createGain(); gGeneral.connect(comp);
    bus.connect(gGeneral);
    gAcordes = ctx.createGain(); gAcordes.connect(bus);
    gBajo = ctx.createGain(); gBajo.connect(bus);
    gMetro = ctx.createGain(); gMetro.connect(gGeneral);
    salidaActual = gAcordes;
    // Reverb simple: respuesta al impulso de ruido que decae.
    const rev = ctx.createConvolver();
    const largo = ctx.sampleRate * 2.2;
    const imp = ctx.createBuffer(2, largo, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = imp.getChannelData(c);
      for (let i = 0; i < largo; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / largo, 3);
    }
    rev.buffer = imp;
    const humedo = ctx.createGain();
    humedo.gain.value = 0.16;
    bus.connect(humedo); humedo.connect(rev); rev.connect(gGeneral);
    return ctx;
  }

  // Registra una voz (nodos + ganancia) para poder cortarla.
  function registrar(g, fuentes, fin) {
    const v = { g, fuentes, fin };
    vivos.add(v);
    fuentes[0].onended = () => vivos.delete(v);
    return v;
  }

  // Envolvente ADSR simplificada sobre un GainNode.
  function envolvente(g, t, dur, pico, ataque, caida, sostener, relajar) {
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(pico, t + ataque);
    g.gain.setTargetAtTime(pico * sostener, t + ataque, caida);
    // La caída a cero arranca desde donde esté la envolvente (sin saltos).
    g.gain.setTargetAtTime(0, t + Math.max(dur, ataque + 0.01), relajar);
    return t + Math.max(dur, ataque) + relajar * 5;
  }

  // ---- Instrumentos sintetizados -----------------------------------
  function organo(m, t, dur, vel) {
    const f = hz(m);
    const g = ctx.createGain();
    const fin = envolvente(g, t, dur, vel * 0.11, 0.008, 1, 1, 0.03);
    g.connect(salidaActual);
    // Vibrato tipo Leslie (sobre los cents de cada oscilador)
    const lfo = ctx.createOscillator(); lfo.frequency.value = 5.8;
    const prof = ctx.createGain(); prof.gain.value = 7;
    lfo.connect(prof);
    const fuentes = [lfo];
    // Registros (drawbars): 16', 8', 4', 2 2/3', 2', 1 1/3'
    [[0.5, 0.55], [1, 1], [2, 0.75], [3, 0.4], [4, 0.35], [6, 0.15]].forEach(([r, a]) => {
      const o = ctx.createOscillator();
      o.type = 'sine';
      o.frequency.value = f * r;
      prof.connect(o.detune);
      const ga = ctx.createGain(); ga.gain.value = a;
      o.connect(ga); ga.connect(g);
      fuentes.push(o);
    });
    fuentes.forEach(o => { o.start(t); o.stop(fin); });
    return registrar(g, fuentes, fin);
  }

  function piano(m, t, dur, vel) {
    const f = hz(m);
    const g = ctx.createGain();
    const largoNat = 2.8 - (m - 48) * 0.03;
    const fin = envolvente(g, t, Math.min(dur, largoNat), vel * 0.22, 0.004, largoNat / 3, 0.0001, 0.08);
    const filtro = ctx.createBiquadFilter();
    filtro.type = 'lowpass';
    filtro.frequency.setValueAtTime(f * 9, t);
    filtro.frequency.exponentialRampToValueAtTime(Math.max(f * 2, 200), t + 1.2);
    filtro.connect(g); g.connect(salidaActual);
    const fuentes = [];
    [['triangle', 1, 1], ['sine', 2, 0.35], ['sine', 3.01, 0.12]].forEach(([tipo, r, a]) => {
      const o = ctx.createOscillator(); o.type = tipo; o.frequency.value = f * r;
      const ga = ctx.createGain(); ga.gain.value = a;
      o.connect(ga); ga.connect(filtro);
      fuentes.push(o);
    });
    fuentes.forEach(o => { o.start(t); o.stop(fin); });
    return registrar(g, fuentes, fin);
  }

  function epiano(m, t, dur, vel) {
    const f = hz(m);
    const g = ctx.createGain();
    const fin = envolvente(g, t, dur, vel * 0.2, 0.003, 0.9, 0.25, 0.12);
    g.connect(salidaActual);
    // Síntesis FM: el modulador da el "campanazo" del Rhodes.
    const port = ctx.createOscillator(); port.frequency.value = f;
    const mod = ctx.createOscillator(); mod.frequency.value = f;
    const indice = ctx.createGain();
    indice.gain.setValueAtTime(f * 2.2 * vel, t);
    indice.gain.exponentialRampToValueAtTime(f * 0.15 + 1, t + 0.6);
    mod.connect(indice); indice.connect(port.frequency);
    port.connect(g);
    [port, mod].forEach(o => { o.start(t); o.stop(fin); });
    return registrar(g, [port, mod], fin);
  }

  function cuerdas(m, t, dur, vel, blando = false) {
    const f = hz(m);
    const g = ctx.createGain();
    const fin = envolvente(g, t, dur, vel * 0.07, blando ? 0.6 : 0.22, 0.5, 0.85, blando ? 0.5 : 0.3);
    const filtro = ctx.createBiquadFilter();
    filtro.type = 'lowpass'; filtro.frequency.value = blando ? 1100 : 2400; filtro.Q.value = 0.6;
    filtro.connect(g); g.connect(salidaActual);
    const fuentes = [];
    [-9, 0, 8].forEach(det => {
      const o = ctx.createOscillator();
      o.type = 'sawtooth'; o.frequency.value = f; o.detune.value = det;
      o.connect(filtro); fuentes.push(o);
    });
    fuentes.forEach(o => { o.start(t); o.stop(fin); });
    return registrar(g, fuentes, fin);
  }

  // Guitarra: síntesis Karplus-Strong (ruido que pasa por una línea de retardo).
  const buffersGuitarra = new Map();
  function bufferGuitarra(m) {
    if (buffersGuitarra.has(m)) return buffersGuitarra.get(m);
    const sr = ctx.sampleRate;
    const largo = Math.floor(sr * 2.5);
    const buf = ctx.createBuffer(1, largo, sr);
    const d = buf.getChannelData(0);
    const N = Math.max(2, Math.round(sr / hz(m)));
    let previo = 0;
    for (let i = 0; i < N; i++) { previo = previo * 0.5 + (Math.random() * 2 - 1) * 0.5; d[i] = previo; }
    const amort = 0.4985 + Math.min(0.0012, (64 - m) * 0.00003);
    for (let i = N; i < largo; i++) d[i] = amort * (d[i - N] + d[i - N - 1 < 0 ? 0 : i - N - 1]);
    buffersGuitarra.set(m, buf);
    return buf;
  }
  function guitarra(m, t, dur, vel) {
    const src = ctx.createBufferSource();
    src.buffer = bufferGuitarra(m);
    const g = ctx.createGain();
    const fin = t + Math.min(dur + 0.08, 2.5);
    g.gain.setValueAtTime(vel * 0.5, t);
    g.gain.setTargetAtTime(0, t + Math.min(dur, 2.4), 0.04);
    src.connect(g); g.connect(salidaActual);
    src.start(t); src.stop(fin);
    return registrar(g, [src], fin);
  }

  function bajo(m, t, dur, vel) {
    const f = hz(m);
    const g = ctx.createGain();
    const fin = envolvente(g, t, dur, vel * 0.32, 0.006, 0.6, 0.45, 0.06);
    const filtro = ctx.createBiquadFilter(); filtro.type = 'lowpass'; filtro.frequency.value = 700;
    filtro.connect(g); g.connect(salidaActual);
    const a = ctx.createOscillator(); a.type = 'triangle'; a.frequency.value = f;
    const b = ctx.createOscillator(); b.type = 'sine'; b.frequency.value = f;
    a.connect(filtro); b.connect(filtro);
    [a, b].forEach(o => { o.start(t); o.stop(fin); });
    return registrar(g, [a, b], fin);
  }

  function click(t, fuerte) {
    const o = ctx.createOscillator(); o.frequency.value = fuerte ? 1760 : 1180;
    const g = ctx.createGain();
    g.gain.setValueAtTime(fuerte ? 0.25 : 0.14, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.05);
    o.connect(g); g.connect(gMetro);
    o.start(t); o.stop(t + 0.06);
  }

  // Toca una nota con el instrumento elegido (o la manda por MIDI).
  function nota(inst, m, t, dur, vel, canal) {
    if (salidaMidi) { enviarMidi(canal, m, t, dur, vel); return; }
    salidaActual = canal === 1 ? gBajo : gAcordes;
    if (canal === 1) return bajo(m, t, dur, vel);
    switch (inst) {
      case 'piano': return piano(m, t, dur, vel);
      case 'epiano': return epiano(m, t, dur, vel);
      case 'cuerdas': return cuerdas(m, t, dur, vel);
      case 'pad': return cuerdas(m, t, dur, vel, true);
      case 'guitarra': return guitarra(m, t, dur, vel);
      default: return organo(m, t, dur, vel);
    }
  }

  // ---- Voces de los acordes ----------------------------------------
  // Para teclados: se elige la inversión más cercana a la anterior
  // (así los acordes se encadenan suave, como los tocaría un tecladista).
  let centroPrevio = 62;
  function vozTeclado(ac, transp) {
    let pcs = Teoria.notas(ac, transp);
    if (pcs.length > 4) pcs = [pcs[0], pcs[1], pcs[3], pcs[4]];   // se saca la 5ta
    let mejor = null, mejorDist = Infinity;
    for (let inv = 0; inv < pcs.length; inv++) {
      const orden = pcs.slice(inv).concat(pcs.slice(0, inv));
      for (const base of [48, 60]) {
        const v = [];
        let ult = base - 1;
        for (const pc of orden) {
          let n = base + ((pc - base) % 12 + 12) % 12;
          while (n <= ult) n += 12;
          v.push(n); ult = n;
        }
        const centro = v.reduce((a, b) => a + b, 0) / v.length;
        if (v[0] < 52 || v[v.length - 1] > 76) continue;
        const dist = Math.abs(centro - centroPrevio);
        if (dist < mejorDist) { mejorDist = dist; mejor = v; }
      }
    }
    mejor = mejor || pcs.map(pc => 60 + pc);
    centroPrevio = mejor.reduce((a, b) => a + b, 0) / mejor.length;
    return mejor;
  }

  // Para guitarra: las notas reales de la digitación del diagrama.
  function vozGuitarra(texto, transp) {
    const fr = (Diagramas.guitarra(texto, transp) || [])[0];
    if (!fr) return null;
    return fr.map((f, i) => (f >= 0 ? AFINACION[i] + f : null)).filter(n => n !== null);
  }

  // ---- La maqueta: lista de BLOQUES (acorde + duración) ---------------
  // bloque = { acorde: 'Am' (o '' / 'N.C.' = silencio), dur: pulsos }
  // En 4/4: 4 = un compás, 2 = medio compás, 1 = una negra, 0.5 = una corchea.
  function pulsosPorCompas(compas) {
    const m = String(compas || '4/4').match(/^(\d+)\s*\/\s*(\d+)$/);
    return m ? Math.max(1, parseInt(m[1], 10)) : 4;
  }

  const DUR_MIN = 0.25;
  const durDe = bl => Math.max(DUR_MIN, +bl.dur || 0);
  const esSilencio = a => !a || /^(N\.?C\.?|x|silencio|-)$/i.test(String(a).trim());

  // Ubica cada bloque en el tiempo (inicio en pulsos desde el comienzo).
  function ubicar(bloques) {
    let b = 0;
    return bloques.map((bl, i) => {
      const r = { i, acorde: bl.acorde, inicio: b, dur: durDe(bl) };
      b += r.dur;
      return r;
    });
  }
  const duracionTotal = bloques => bloques.reduce((s, bl) => s + durDe(bl), 0);

  // Formato viejo (un casillero por compás con texto "F C", "%", "N.C.")
  // → bloques. Se usa sólo para migrar las maquetas guardadas antes.
  function compasesABloques(compases, pulsos) {
    const out = [];
    let previo = null;
    for (const texto of compases) {
      const toks = String(texto || '').split(/\s+/).filter(t => t && t !== '|' && t !== '||');
      if (!toks.length) toks.push('%');
      const n = toks.length;
      const base = Math.floor(pulsos / n);
      toks.forEach((tok, i) => {
        const d = n > pulsos ? pulsos / n : (i === 0 ? pulsos - base * (n - 1) : base);
        let acorde;
        if (tok === '%' || tok === '-' || tok === '.' || tok === '/') acorde = previo;
        else if (esSilencio(tok)) acorde = '';
        else acorde = Teoria.parse(tok) ? tok : previo;
        out.push({ acorde: acorde || '', dur: d });
        previo = acorde;
      });
    }
    return out;
  }

  // Notas abstractas de un bloque ya ubicado. b = pulso ABSOLUTO desde el
  // comienzo del tema (así los ritmos quedan alineados a la grilla del compás
  // aunque el acorde empiece a mitad de compás).
  function notasDelBloque(bl, cfg, pulsos) {
    const notas = [];
    if (esSilencio(bl.acorde)) return notas;
    const ac = Teoria.parse(bl.acorde);
    if (!ac) return notas;
    const transp = cfg.transp || 0;
    const voz = (cfg.instrumento === 'guitarra' && vozGuitarra(bl.acorde, transp)) || vozTeclado(ac, transp);
    const ini = bl.inicio, fin = bl.inicio + bl.dur, v = 0.85, EPS = 1e-6;
    // Golpes cada "paso" pulsos dentro del bloque; siempre uno al empezar.
    const grilla = paso => {
      const out = [ini];
      for (let x = Math.ceil((ini + EPS) / paso) * paso; x < fin - EPS; x += paso) out.push(x);
      return out;
    };
    const enCompas = x => ((x % pulsos) + pulsos) % pulsos;     // posición dentro del compás
    const patron = cfg.patron || 'sostenido';

    if (patron === 'sostenido') {
      voz.forEach(m => notas.push({ b: ini, d: bl.dur * 0.98, m, v, canal: 0, os: 0 }));
    } else if (patron === 'negras') {
      grilla(1).forEach(x => {
        const d = Math.min(0.8, fin - x);
        voz.forEach(m => notas.push({ b: x, d, m, v: enCompas(x) < EPS ? v : v * 0.75, canal: 0, os: 0 }));
      });
    } else if (patron === 'rasgueo') {
      // Abajo, -, abajo, arriba, -, arriba, abajo, arriba (en corcheas)
      const mascara = [1, 0, 1, 2, 0, 2, 1, 2];
      grilla(0.5).forEach((x, k) => {
        let golpe = mascara[Math.round(enCompas(x) * 2) % 8];
        if (k === 0 && !golpe) golpe = 1;              // el cambio de acorde siempre suena
        if (!golpe) return;
        const cuerdas = golpe === 1 ? voz : voz.slice(-4).reverse();
        const d = Math.min(0.48, fin - x);
        cuerdas.forEach((m, j) => notas.push({ b: x, d, m, v: golpe === 1 ? v : v * 0.6, canal: 0, os: j * 0.011 }));
      });
    } else if (patron === 'arpegio') {
      const orden = voz.concat(voz.slice(1, -1).reverse());
      grilla(0.5).forEach((x, k) => {
        notas.push({ b: x, d: Math.min(1.5, fin - x), m: orden[k % orden.length], v: k === 0 ? v : v * 0.8, canal: 0, os: 0 });
      });
    }

    // Bajo: la fundamental (o el bajo de "C/E") al entrar el acorde y en los
    // tiempos fuertes (1 y 3 en 4/4; 1 y 4 en 6/8; sólo el 1 en 3/4).
    if (cfg.bajo) {
      const pcBajo = ((ac.bajo !== null ? ac.bajo : ac.raiz) + transp + 120) % 12;
      const mb = 36 + pcBajo - (pcBajo > 7 ? 12 : 0);      // entre Mi1 y Sol2
      const fuertes = pulsos === 6 || pulsos === 12 ? 3 : pulsos % 2 === 0 ? 2 : pulsos;
      const golpes = grilla(1).filter((x, k) => k === 0 || enCompas(x) % fuertes < EPS);
      golpes.forEach((x, k) => {
        const sig = k + 1 < golpes.length ? golpes[k + 1] : fin;
        notas.push({ b: x, d: (sig - x) * 0.9, m: mb, v: 0.9, canal: 1, os: 0 });
      });
    }
    return notas;
  }

  // ---- Mezcla (volúmenes) ---------------------------------------------
  // Valores de 0 a 100. 80 = volumen normal; 100 ≈ +4 dB.
  const mezcla = { general: 80, acordes: 80, bajo: 80, metronomo: 70 };
  const aGanancia = p => Math.pow(Math.max(0, p) / 80, 2);
  function aplicarMezcla() {
    if (ctx) {
      const t = ctx.currentTime;
      gGeneral.gain.setTargetAtTime(aGanancia(mezcla.general), t, 0.03);
      gAcordes.gain.setTargetAtTime(aGanancia(mezcla.acordes), t, 0.03);
      gBajo.gain.setTargetAtTime(aGanancia(mezcla.bajo), t, 0.03);
      gMetro.gain.setTargetAtTime(aGanancia(mezcla.metronomo), t, 0.03);
    }
    if (salidaMidi) {
      // Por MIDI se manda como volumen de canal (CC7).
      const cc = p => Math.max(0, Math.min(127, Math.round(127 * Math.min(1, (p / 100) * (mezcla.general / 100)))));
      try { salidaMidi.send([0xB0, 7, cc(mezcla.acordes)]); salidaMidi.send([0xB1, 7, cc(mezcla.bajo)]); } catch (e) { /* nada */ }
    }
  }
  function volumenes(v) { Object.assign(mezcla, v); aplicarMezcla(); }

  // ---- Secuenciador en vivo ----------------------------------------
  // fuente(): devuelve la lista de bloques ACTUAL, así lo que se edita
  // mientras suena (mover, estirar, cambiar acorde) se escucha en la vuelta.
  const seq = { activo: false, timer: null, cola: [], cfg: null, fuente: null, idx: 0, t: 0, alTerminar: null, fin: Infinity };

  function reproducir(fuente, cfg, alTerminar, desde = 0) {
    iniciar();
    ctx.resume();
    parar();
    const bloques = fuente();
    if (!bloques.length) return null;
    centroPrevio = 62;
    Object.assign(seq, {
      activo: true, cola: [], cfg, fuente, idx: Math.max(0, Math.min(desde, bloques.length - 1)),
      t: ctx.currentTime + 0.1, alTerminar, fin: Infinity,
    });
    if (salidaMidi) programasMidi(cfg.instrumento);
    aplicarMezcla();
    const arranque = { t0: seq.t, pulso: ubicar(bloques)[seq.idx].inicio };   // para sincronizar la batería
    seq.timer = setInterval(programarAdelante, 25);
    programarAdelante();
    return arranque;
  }

  function programarAdelante() {
    if (!seq.activo) return;
    const spb = 60 / Math.max(30, seq.cfg.tempo || 100);   // segundos por pulso
    const pulsos = pulsosPorCompas(seq.cfg.compas);
    while (seq.t < ctx.currentTime + 0.2 && seq.fin === Infinity) {
      const bloques = seq.fuente();
      if (seq.idx >= bloques.length) {
        if (seq.cfg.loop && bloques.length) seq.idx = 0;
        else { seq.fin = seq.t; break; }
      }
      const bl = ubicar(bloques)[seq.idx];
      const t0 = seq.t - bl.inicio * spb;                   // hora del pulso 0 del tema
      notasDelBloque(bl, seq.cfg, pulsos).forEach(n =>
        nota(seq.cfg.instrumento, n.m, t0 + n.b * spb + n.os, n.d * spb, n.v, n.canal));
      if (seq.cfg.metronomo) {
        for (let x = Math.ceil(bl.inicio - 1e-6); x < bl.inicio + bl.dur - 1e-6; x++) click(t0 + x * spb, x % pulsos === 0);
      }
      seq.cola.push({ t: seq.t, fin: seq.t + bl.dur * spb, bloque: seq.idx, acorde: bl.acorde });
      seq.t += bl.dur * spb;
      seq.idx++;
    }
    if (seq.cola.length > 64) seq.cola.splice(0, seq.cola.length - 64);
    if (seq.fin !== Infinity && ctx.currentTime > seq.fin + 0.05) {
      const cb = seq.alTerminar;
      parar();
      if (cb) cb();
    }
  }

  // Corta todo lo que suena.
  function parar() {
    seq.activo = false;
    if (seq.timer) clearInterval(seq.timer);
    seq.timer = null;
    seq.cola = [];
    if (ctx) {
      const ahora = ctx.currentTime;
      for (const v of vivos) {
        try {
          v.g.gain.cancelScheduledValues(ahora);
          v.g.gain.setTargetAtTime(0, ahora, 0.03);
          v.fuentes.forEach(f => f.stop(ahora + 0.2));
        } catch (e) { /* ya terminó */ }
      }
      vivos.clear();
    }
    if (salidaMidi) {
      try { for (let c = 0; c < 3; c++) salidaMidi.send([0xB0 | c, 123, 0]); } catch (e) { /* nada */ }
    }
  }

  // Dónde está el secuenciador ahora: bloque, acorde y avance (0 a 1).
  function posicion() {
    if (!seq.activo || !ctx) return null;
    const ahora = ctx.currentTime;
    let actual = null;
    for (const e of seq.cola) if (e.t <= ahora) actual = e;
    if (!actual) return null;
    return { bloque: actual.bloque, acorde: actual.acorde, avance: Math.min(1, (ahora - actual.t) / Math.max(0.001, actual.fin - actual.t)) };
  }

  // Toca un acorde suelto (al hacer clic en un diagrama o en un bloque).
  function tocarAcorde(texto, transp = 0, instrumento = 'piano') {
    iniciar(); ctx.resume();
    aplicarMezcla();
    const ac = Teoria.parse(texto);
    if (!ac) return;
    const t = ctx.currentTime + 0.02;
    if (instrumento === 'guitarra') {
      const voz = vozGuitarra(texto, transp) || vozTeclado(ac, transp);
      voz.forEach((m, j) => nota('guitarra', m, t + j * 0.03, 1.8, 0.8, 0));
    } else {
      vozTeclado(ac, transp).forEach(m => nota(instrumento, m, t, 1.4, 0.8, 0));
    }
  }

  // ---- MIDI en vivo (Web MIDI) -------------------------------------
  async function listarSalidasMidi() {
    if (!navigator.requestMIDIAccess) return { error: 'Este navegador no tiene MIDI (probá con Chrome o Edge).' };
    try {
      accesoMidi = accesoMidi || await navigator.requestMIDIAccess();
      return { salidas: [...accesoMidi.outputs.values()].map(o => ({ id: o.id, nombre: o.name })) };
    } catch (e) {
      return { error: 'El navegador no dio permiso para MIDI.' };
    }
  }
  function elegirSalidaMidi(id) {
    parar();
    salidaMidi = id && accesoMidi ? accesoMidi.outputs.get(id) || null : null;
  }
  function programasMidi(inst) {
    const gm = (INSTRUMENTOS[inst] || INSTRUMENTOS.organo).gm;
    salidaMidi.send([0xC0, gm]);
    salidaMidi.send([0xC1, 33]);
  }
  function enviarMidi(canal, m, t, dur, vel) {
    const ms = performance.now() + (t - ctx.currentTime) * 1000;
    const v = Math.max(1, Math.min(127, Math.round(vel * 110)));
    salidaMidi.send([0x90 | canal, m, v], ms);
    salidaMidi.send([0x80 | canal, m, 0], ms + dur * 1000);
  }

  // ---- Exportar a archivo MIDI (.mid) -------------------------------
  function exportarMidi(bloques, cfg, titulo) {
    const TPQ = 480;
    const m = String(cfg.compas || '4/4').match(/^(\d+)\s*\/\s*(\d+)$/) || [0, 4, 4];
    const num = parseInt(m[1], 10), den = parseInt(m[2], 10);
    const tpb = Math.round(TPQ * 4 / den);           // ticks por pulso
    const tempo = Math.max(30, cfg.tempo || 100);
    // El tempo del cancionero es en pulsos; se pasa a negras para el archivo.
    const usPorNegra = Math.round(60000000 / tempo * (den / 4));
    const pulsos = pulsosPorCompas(cfg.compas);

    const varlen = n => {
      const bytes = [n & 0x7f];
      while ((n >>= 7)) bytes.unshift((n & 0x7f) | 0x80);
      return bytes;
    };
    const texto = s => [...new TextEncoder().encode(s)];
    const pista = eventos => {
      eventos.sort((a, b) => a.tick - b.tick || a.orden - b.orden);
      const out = [];
      let ult = 0;
      for (const e of eventos) { out.push(...varlen(e.tick - ult), ...e.bytes); ult = e.tick; }
      out.push(0, 0xff, 0x2f, 0);
      return [0x4d, 0x54, 0x72, 0x6b, (out.length >>> 24) & 255, (out.length >>> 16) & 255, (out.length >>> 8) & 255, out.length & 255, ...out];
    };
    const cc7 = p => Math.max(0, Math.min(127, Math.round(127 * Math.min(1, (p / 100) * (mezcla.general / 100)))));

    const nombre = texto(titulo || 'Cancionero');
    const pistaTempo = [
      { tick: 0, orden: 0, bytes: [0xff, 0x03, ...varlen(nombre.length), ...nombre] },
      { tick: 0, orden: 0, bytes: [0xff, 0x51, 0x03, (usPorNegra >> 16) & 255, (usPorNegra >> 8) & 255, usPorNegra & 255] },
      { tick: 0, orden: 0, bytes: [0xff, 0x58, 0x04, num, Math.round(Math.log2(den)), 24, 8] },
    ];
    const gm = (INSTRUMENTOS[cfg.instrumento] || INSTRUMENTOS.organo).gm;
    const nA = texto('Acordes'), nB = texto('Bajo');
    const pistaAcordes = [
      { tick: 0, orden: 0, bytes: [0xff, 0x03, ...varlen(nA.length), ...nA] },
      { tick: 0, orden: 0, bytes: [0xc0, gm] },
      { tick: 0, orden: 0, bytes: [0xb0, 7, cc7(mezcla.acordes)] },
    ];
    const pistaBajo = [
      { tick: 0, orden: 0, bytes: [0xff, 0x03, ...varlen(nB.length), ...nB] },
      { tick: 0, orden: 0, bytes: [0xc1, 33] },
      { tick: 0, orden: 0, bytes: [0xb1, 7, cc7(mezcla.bajo)] },
    ];

    centroPrevio = 62;
    const segPorPulso = 60 / tempo;
    for (const bl of ubicar(bloques)) {
      // Nombre del acorde como marcador (Cubase lo muestra en la regla)
      if (!esSilencio(bl.acorde)) {
        const t = texto(Teoria.transponerTexto(bl.acorde, cfg.transp || 0));
        pistaTempo.push({ tick: Math.round(bl.inicio * tpb), orden: 1, bytes: [0xff, 0x06, ...varlen(t.length), ...t] });
      }
      notasDelBloque(bl, cfg, pulsos).forEach(n => {
        const ini = Math.round(n.b * tpb + (n.os / segPorPulso) * tpb);
        const fin = ini + Math.max(1, Math.round(n.d * tpb));
        const v = Math.max(1, Math.min(127, Math.round(n.v * 110)));
        const dest = n.canal === 1 ? pistaBajo : pistaAcordes;
        dest.push({ tick: ini, orden: 2, bytes: [0x90 | n.canal, n.m, v] });
        dest.push({ tick: fin, orden: 1, bytes: [0x80 | n.canal, n.m, 0] });
      });
    }

    const pistas = [pistaTempo, pistaAcordes].concat(cfg.bajo ? [pistaBajo] : []);
    const cabecera = [0x4d, 0x54, 0x68, 0x64, 0, 0, 0, 6, 0, 1, 0, pistas.length, (TPQ >> 8) & 255, TPQ & 255];
    return new Uint8Array(cabecera.concat(...pistas.map(pista)));
  }

  return {
    INSTRUMENTOS, PATRONES, DUR_MIN, reproducir, parar, posicion, tocarAcorde, volumenes, mezcla,
    listarSalidasMidi, elegirSalidaMidi, exportarMidi, pulsosPorCompas, ubicar, duracionTotal,
    compasesABloques, esSilencio,
    contexto: () => iniciar(),           // AudioContext compartido (lo usa la caja de ritmos)
    get activo() { return seq.activo; },
  };
})();
