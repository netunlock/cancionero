// =====================================================================
// parser.js — Convierte el texto de la canción en líneas con acordes
// ---------------------------------------------------------------------
// Acepta dos formas de escribir, mezclables en la misma canción:
//
//  1) Acorde entre corchetes, pegado a la sílaba:
//       [Am]Cuando la [F]tarde se [C]va
//
//  2) Línea de acordes ENCIMA de la letra (como en los cancioneros):
//       Am        F        C
//       Cuando la tarde se va
//
// Además:
//   # Estribillo        → título de sección
//   [Estribillo]        → título de sección (si lo de adentro no es acorde)
//   {c: Puente}         → título de sección (estilo ChordPro)
//
// Cada carácter de letra guarda "dónde insertar un acorde" en el texto
// original, para poder poner acordes haciendo clic en la vista previa.
// =====================================================================
const Parser = (() => {
  // Símbolos que pueden aparecer en una línea de acordes sin ser acordes.
  const SIMBOLOS = /^(\|+|\/|%|-+|x\d+|\(x\d+\)|N\.?C\.?|\.{2,3}|:?\|\|?:?|\(|\))$/i;

  // Palabras de la línea con su columna.
  function tokens(linea) {
    const out = [];
    const re = /\S+/g;
    let m;
    while ((m = re.exec(linea))) out.push({ tok: m[0], col: m.index });
    return out;
  }

  function esDirectiva(linea) {
    return /^\s*\{.*\}\s*$/.test(linea) || /^\s*#/.test(linea);
  }

  // ¿La línea tiene sólo acordes (y símbolos como | o %)?
  function esLineaDeAcordes(linea) {
    if (linea.includes('[') || linea.includes('{') || /^\s*#/.test(linea)) return false;
    const toks = tokens(linea);
    if (!toks.length) return false;
    let acordes = 0;
    for (const t of toks) {
      if (Teoria.parse(t.tok)) acordes++;
      else if (!SIMBOLOS.test(t.tok)) return false;
    }
    return acordes > 0;
  }

  // Interpreta una línea de directiva / sección. Devuelve el texto o null.
  function seccionDe(tr) {
    let m = tr.match(/^\{\s*([a-záéíóú_]+)\s*:?\s*(.*?)\s*\}$/i);
    if (m) {
      const d = m[1].toLowerCase();
      if (['c', 'comment', 'ci', 'comment_italic', 'cb', 'seccion', 'sección', 'label'].includes(d)) return m[2] || ' ';
      if (d === 'soc' || d === 'start_of_chorus') return m[2] || 'Estribillo';
      if (d === 'sov' || d === 'start_of_verse') return m[2] || 'Estrofa';
      if (d === 'sob' || d === 'start_of_bridge') return m[2] || 'Puente';
      return '';              // otras directivas ({title:}, {eoc}...) se ignoran
    }
    m = tr.match(/^#+\s*(.*)$/);
    if (m) return m[1];
    m = tr.match(/^\[([^\]]+)\]:?$/);
    if (m && !Teoria.parse(m[1])) return m[1];
    return null;
  }

  // Línea con acordes entre corchetes (o sin acordes).
  // ini = posición absoluta del primer carácter de la línea en el texto.
  function lineaCorchetes(L, ini) {
    const segs = [];
    let actual = { acorde: null, del: null, chars: [] };
    let k = 0;
    while (k < L.length) {
      if (L[k] === '[') {
        const cierre = L.indexOf(']', k);
        if (cierre > k) {
          if (actual.acorde !== null || actual.chars.length) segs.push(actual);
          actual = {
            acorde: L.slice(k + 1, cierre),
            del: { modo: 'b', desde: ini + k, hasta: ini + cierre + 1 },
            chars: [],
          };
          k = cierre + 1;
          continue;
        }
      }
      actual.chars.push({ c: L[k], ins: { modo: 'b', pos: ini + k }, src: ini + k });
      k++;
    }
    if (actual.acorde !== null || actual.chars.length) segs.push(actual);
    return { t: 'letra', segs, fin: { modo: 'b', pos: ini + L.length }, crudo: L };
  }

  // Fusiona una línea de acordes (Lc, que empieza en ini) con la letra de abajo (Ll).
  function fusionar(Lc, iniC, Ll, iniL, items) {
    const ins = col => ({ modo: 'a', ini: iniC, len: Lc.length, col });
    const rango = (a, b) => {
      const out = [];
      for (let col = a; col < b; col++) out.push({ c: col < Ll.length ? Ll[col] : ' ', ins: ins(col), src: iniL + Math.min(col, Ll.length) });
      return out;
    };
    const acordes = items;               // incluye símbolos (| %) — se muestran igual
    const segs = [];
    const primera = acordes.length ? acordes[0].col : Ll.length;
    if (primera > 0) segs.push({ acorde: null, del: null, chars: rango(0, primera) });
    acordes.forEach((a, j) => {
      const hasta = j + 1 < acordes.length ? acordes[j + 1].col : Math.max(Ll.length, a.col);
      segs.push({
        acorde: a.tok,
        del: { modo: 'a', ini: iniC, col: a.col, len: a.tok.length },
        chars: rango(a.col, hasta),
      });
    });
    return { t: 'letra', segs, fin: ins(Ll.length), fusion: true, crudoAcordes: Lc, crudo: Ll };
  }

  // Analiza el texto completo → lista de líneas.
  function parse(texto) {
    const lineas = texto.split('\n');
    const inicios = [];
    let p = 0;
    for (const l of lineas) { inicios.push(p); p += l.length + 1; }

    const res = [];
    for (let i = 0; i < lineas.length; i++) {
      const L = lineas[i];
      const ini = inicios[i];
      const tr = L.trim();
      if (!tr) { res.push({ t: 'blanco', crudo: L }); continue; }

      const sec = seccionDe(tr);
      if (sec !== null) {
        if (sec) res.push({ t: 'seccion', texto: sec.trim(), crudo: L });
        else res.push({ t: 'nada', crudo: L });
        continue;
      }

      if (esLineaDeAcordes(L)) {
        const items = tokens(L);
        const sig = lineas[i + 1];
        // Si abajo hay letra común, se fusionan: acordes arriba, letra abajo.
        if (sig !== undefined && sig.trim() && !esLineaDeAcordes(sig) && !sig.includes('[') && !esDirectiva(sig)) {
          res.push(fusionar(L, ini, sig, inicios[i + 1], items));
          i++;
          continue;
        }
        res.push({
          t: 'acordes',
          items: items.map(it => ({ acorde: it.tok, col: it.col, del: { modo: 'a', ini, col: it.col, len: it.tok.length } })),
          finCol: L.length,
          crudo: L,
        });
        continue;
      }
      res.push(lineaCorchetes(L, ini));
    }
    return res;
  }

  // Lista de acordes (texto) en el orden en que aparecen — para armar la maqueta.
  function acordesEnOrden(texto) {
    const out = [];
    for (const l of parse(texto)) {
      if (l.t === 'letra') l.segs.forEach(s => { if (s.acorde && Teoria.parse(s.acorde)) out.push(s.acorde); });
      if (l.t === 'acordes') l.items.forEach(it => { if (Teoria.parse(it.acorde)) out.push(it.acorde); });
    }
    return out;
  }

  // Acordes distintos usados (para la tira de diagramas del lector).
  function acordesUnicos(texto) {
    return [...new Set(acordesEnOrden(texto))];
  }

  // Transpone todos los acordes del texto, respetando el formato de cada línea.
  function transponer(texto, n, pref = 'auto') {
    return texto.split('\n').map(L => {
      if (esLineaDeAcordes(L)) {
        // Se reescribe la línea manteniendo las columnas (si un acorde se alarga,
        // empuja al siguiente un lugar).
        let out = '';
        for (const t of tokens(L)) {
          const nuevo = Teoria.transponerTexto(t.tok, n, { pref });
          const col = Math.max(t.col, out.length ? out.length + 1 : 0);
          out = out.padEnd(col, ' ') + nuevo;
        }
        return out;
      }
      return L.replace(/\[([^\]]+)\]/g, (m, c) => {
        const ac = Teoria.parse(c);
        return ac ? '[' + Teoria.nombre(ac, { transp: n, pref }) + ']' : m;
      });
    }).join('\n');
  }

  // Convierte "acordes arriba" → "[Acorde]letra".
  function aCorchetes(texto) {
    return parse(texto).map(l => {
      if (l.t === 'letra' && l.fusion) {
        return l.segs.map(s => (s.acorde ? '[' + s.acorde + ']' : '') + s.chars.map(c => c.c).join('')).join('').replace(/\s+$/, '');
      }
      return l.crudo;
    }).join('\n');
  }

  // Convierte "[Acorde]letra" → línea de acordes arriba + letra abajo.
  function aArriba(texto) {
    return parse(texto).map(l => {
      if (l.t === 'letra' && l.fusion) return l.crudoAcordes + '\n' + l.crudo;
      if (l.t === 'letra' && l.segs.some(s => s.acorde !== null)) {
        let letra = '', acordes = '';
        for (const s of l.segs) {
          if (s.acorde !== null) {
            const col = Math.max(letra.length, acordes.length ? acordes.length + 1 : 0);
            acordes = acordes.padEnd(col, ' ') + s.acorde;
          }
          letra += s.chars.map(c => c.c).join('');
        }
        return acordes + '\n' + letra.replace(/\s+$/, '');
      }
      return l.crudo;
    }).join('\n');
  }

  return { parse, acordesEnOrden, acordesUnicos, transponer, aCorchetes, aArriba, esLineaDeAcordes };
})();
