// =====================================================================
// teoria.js — Teoría musical básica del cancionero
// ---------------------------------------------------------------------
// - Reconoce acordes escritos en cifrado americano (Am7, F#m, Bb/D)
//   o latino (Lam7, Fa#m, Sib/Re).
// - Transpone y muestra los nombres en la notación elegida.
// - Calcula las notas de cada acorde (para los diagramas y el audio).
// - Arma los acordes "del tono" (paleta del editor).
// =====================================================================
const Teoria = (() => {
  // Nombres de las 12 notas, con sostenidos y con bemoles, en las dos notaciones.
  const AM_SOST = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
  const AM_BEM = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];
  const LA_SOST = ['Do', 'Do#', 'Re', 'Re#', 'Mi', 'Fa', 'Fa#', 'Sol', 'Sol#', 'La', 'La#', 'Si'];
  const LA_BEM = ['Do', 'Reb', 'Re', 'Mib', 'Mi', 'Fa', 'Solb', 'Sol', 'Lab', 'La', 'Sib', 'Si'];

  // Letra o sílaba de la nota → clase de altura (0 = Do ... 11 = Si)
  const LETRAS = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
  const SILABAS = { Do: 0, Re: 2, Mi: 4, Fa: 5, Sol: 7, La: 9, Si: 11 };

  // Calidades conocidas: sufijo normalizado → intervalos (semitonos desde la raíz)
  const CALIDADES = {
    '': [0, 4, 7], 'm': [0, 3, 7], '5': [0, 7],
    '7': [0, 4, 7, 10], 'maj7': [0, 4, 7, 11], 'm7': [0, 3, 7, 10], 'mmaj7': [0, 3, 7, 11],
    '6': [0, 4, 7, 9], 'm6': [0, 3, 7, 9], '69': [0, 4, 7, 9, 14],
    '9': [0, 4, 7, 10, 14], 'maj9': [0, 4, 7, 11, 14], 'm9': [0, 3, 7, 10, 14],
    'add9': [0, 4, 7, 14], 'madd9': [0, 3, 7, 14],
    '11': [0, 4, 7, 10, 14, 17], 'm11': [0, 3, 7, 10, 14, 17], '13': [0, 4, 7, 10, 14, 21],
    'sus2': [0, 2, 7], 'sus4': [0, 5, 7], '7sus4': [0, 5, 7, 10], '7sus2': [0, 2, 7, 10],
    'dim': [0, 3, 6], 'dim7': [0, 3, 6, 9], 'm7b5': [0, 3, 6, 10],
    'aug': [0, 4, 8], '7#5': [0, 4, 8, 10], '7b5': [0, 4, 6, 10],
    '7b9': [0, 4, 7, 10, 13], '7#9': [0, 4, 7, 10, 15],
  };

  // Formas alternativas de escribir el sufijo → sufijo normalizado
  const ALIAS = {
    'M': '', 'maj': '', 'Maj': '', 'mayor': '',
    'min': 'm', '-': 'm', 'menor': 'm',
    'M7': 'maj7', '7M': 'maj7', 'Maj7': 'maj7', 'ma7': 'maj7', 'Δ': 'maj7', 'Δ7': 'maj7', '7+': 'maj7',
    'm7M': 'mmaj7', 'mM7': 'mmaj7', 'mmaj7': 'mmaj7', 'm7+': 'mmaj7', '-maj7': 'mmaj7',
    '-7': 'm7', 'min7': 'm7', '-6': 'm6', '-9': 'm9',
    'sus': 'sus4', '4': 'sus4', '2': 'sus2', '74': '7sus4', '7sus': '7sus4', '7/4': '7sus4',
    '°': 'dim', 'º': 'dim', 'o': 'dim', '°7': 'dim7', 'º7': 'dim7', 'o7': 'dim7',
    'ø': 'm7b5', 'ø7': 'm7b5', 'm7-5': 'm7b5', '-7b5': 'm7b5', 'm7(b5)': 'm7b5',
    '+': 'aug', '+5': 'aug', '#5': 'aug', '5+': 'aug',
    'add2': 'add9', 'add9': 'add9', '79': '9', '7/9': '9', 'm79': 'm9', 'm7/9': 'm9',
    '6/9': '69', '7M9': 'maj9', 'maj79': 'maj9', 'madd2': 'madd9',
    '7-5': '7b5', '7+5': '7#5', '7-9': '7b9', '7+9': '7#9',
  };

  // Raíz latina (Do, Re...) o americana (C, D...), alteración y resto.
  // Se prueban las dos porque "Fadd9" empieza con "Fa" pero es F + add9.
  const RE_LATINA = /^(Do|Re|Mi|Fa|Sol|La|Si)([#b]?)(.*)$/;
  const RE_AMERICANA = /^([A-G])([#b]?)(.*)$/;

  // Normaliza los símbolos tipográficos de alteraciones.
  const limpiar = s => s.replace(/♯/g, '#').replace(/♭/g, 'b').trim();

  // Interpreta un sufijo ("7(9)", "m7b5", "maj7"...) → sufijo normalizado o null.
  function normalizarSufijo(suf) {
    if (suf in CALIDADES) return suf;
    if (suf in ALIAS) return ALIAS[suf];
    const sinParentesis = suf.replace(/[()]/g, '');
    if (sinParentesis in CALIDADES) return sinParentesis;
    if (sinParentesis in ALIAS) return ALIAS[sinParentesis];
    return null;
  }

  // Interpreta "La#m7", "Bb/D"... Devuelve un objeto acorde o null si no es un acorde.
  function intentar(re, tabla, texto, latina) {
    const m = texto.match(re);
    if (!m) return null;
    let resto = m[3];
    // Bajo opcional: "/D" o "/Re"
    let bajo = null, bajoAcc = '', bajoLatino = false;
    const barra = resto.lastIndexOf('/');
    if (barra >= 0) {
      const textoBajo = resto.slice(barra + 1);
      const mb = textoBajo.match(/^(Do|Re|Mi|Fa|Sol|La|Si|[A-G])([#b]?)$/);
      if (mb) {
        bajo = ((mb[1] in SILABAS ? SILABAS[mb[1]] : LETRAS[mb[1]]) + (mb[2] === '#' ? 1 : mb[2] === 'b' ? -1 : 0) + 12) % 12;
        bajoAcc = mb[2];
        bajoLatino = mb[1] in SILABAS;
        resto = resto.slice(0, barra);
      }
    }
    const suf = normalizarSufijo(resto);
    if (suf === null) return null;
    const raiz = (tabla[m[1]] + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0) + 12) % 12;
    return {
      raiz, acc: m[2], suf, sufOriginal: resto, bajo, bajoAcc, latina: latina || bajoLatino,
      intervalos: CALIDADES[suf],
    };
  }

  // Cache: el parser consulta muchas veces los mismos tokens.
  const cache = new Map();
  function parse(texto) {
    if (texto == null) return null;
    const t = limpiar(String(texto));
    if (!t || t.length > 14) return null;
    if (cache.has(t)) return cache.get(t);
    const r = intentar(RE_LATINA, SILABAS, t, true) || intentar(RE_AMERICANA, LETRAS, t, false);
    cache.set(t, r);
    return r;
  }

  // Nombre de una nota (clase de altura) según notación y preferencia de alteración.
  function nombreNota(pc, notacion, bemol) {
    const tabla = notacion === 'latina' ? (bemol ? LA_BEM : LA_SOST) : (bemol ? AM_BEM : AM_SOST);
    return tabla[((pc % 12) + 12) % 12];
  }

  // Decide si usar bemol: si el original tenía alteración se respeta su tipo;
  // si no, se usa la grafía más común para cada tecla negra (C#, Eb, F#, Ab, Bb).
  function usarBemol(pc, accOriginal, pref) {
    if (pref === 'sost') return false;
    if (pref === 'bemol') return true;
    if (accOriginal === 'b') return true;
    if (accOriginal === '#') return false;
    return pc === 3 || pc === 8 || pc === 10;
  }

  // Nombre completo del acorde ya transpuesto.
  // opciones: { transp: semitonos, notacion: 'americana'|'latina'|'original', pref: 'auto'|'sost'|'bemol' }
  function nombre(ac, opciones = {}) {
    const transp = opciones.transp || 0;
    const notacion = !opciones.notacion || opciones.notacion === 'original'
      ? (ac.latina ? 'latina' : 'americana') : opciones.notacion;
    const pref = opciones.pref || 'auto';
    const r = (ac.raiz + transp + 120) % 12;
    let s = nombreNota(r, notacion, usarBemol(r, ac.acc, pref)) + ac.sufOriginal;
    if (ac.bajo !== null) {
      const b = (ac.bajo + transp + 120) % 12;
      s += '/' + nombreNota(b, notacion, usarBemol(b, ac.bajoAcc || ac.acc, pref));
    }
    return s;
  }

  // Transpone un texto de acorde; si no es acorde lo devuelve igual.
  function transponerTexto(texto, n, opciones = {}) {
    const ac = parse(texto);
    return ac ? nombre(ac, Object.assign({ transp: n }, opciones)) : texto;
  }

  // Clases de altura (0-11) del acorde, la raíz primero.
  function notas(ac, transp = 0) {
    return ac.intervalos.map(i => (ac.raiz + i + transp + 120) % 12);
  }

  // Interpreta un tono escrito como "Am", "G", "Lam", "Sol".
  function parseTono(tono) {
    const ac = parse(tono || '');
    if (!ac) return null;
    return { raiz: ac.raiz, menor: ac.suf === 'm' || ac.suf === 'm7', ac };
  }

  // Acordes diatónicos del tono (para la paleta del editor).
  function acordesDelTono(tono, notacion = 'americana') {
    const t = parseTono(tono);
    if (!t) return [];
    const bemol = t.ac.acc === 'b' || (!t.ac.acc && (t.menor ? [5, 7, 0, 2].includes(t.raiz) : [5].includes(t.raiz)));
    const grados = t.menor
      ? [[0, 'm'], [2, 'dim'], [3, ''], [5, 'm'], [7, 'm'], [7, '7'], [8, ''], [10, '']]
      : [[0, ''], [2, 'm'], [4, 'm'], [5, ''], [7, ''], [7, '7'], [9, 'm'], [11, 'dim']];
    const nota = n => nombreNota((t.raiz + n) % 12, notacion, bemol);
    return grados.map(([n, s]) => nota(n) + s);
  }

  // Lista de nombres de raíces para armar acordes a mano (selector de la paleta).
  function raices(notacion = 'americana') {
    return notacion === 'latina' ? LA_SOST.slice() : AM_SOST.slice();
  }

  return {
    parse, nombre, nombreNota, transponerTexto, notas, parseTono, acordesDelTono, raices,
    CALIDADES,
  };
})();
