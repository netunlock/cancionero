// =====================================================================
// diagramas.js — Diagramas de acordes para guitarra y piano (SVG)
// ---------------------------------------------------------------------
// Guitarra: primero busca la forma "de libro" (diccionario de acordes
// abiertos comunes); si no está, la calcula buscando digitaciones
// tocables en ventanas de 4 trastes. Siempre ofrece variantes.
// =====================================================================
const Diagramas = (() => {
  // Afinación estándar (MIDI): Mi2 La2 Re3 Sol3 Si3 Mi4
  const AFINACION = [40, 45, 50, 55, 59, 64];

  // Formas clásicas (x = cuerda que no suena). Clave: nombre americano con sostenidos.
  const FORMAS = {
    'C': 'x32010', 'C7': 'x32310', 'Cmaj7': 'x32000', 'Cm': 'x35543', 'Cadd9': 'x32030', 'Csus4': 'x33011', 'Csus2': 'x30013',
    'D': 'xx0232', 'Dm': 'xx0231', 'D7': 'xx0212', 'Dm7': 'xx0211', 'Dmaj7': 'xx0222', 'Dsus4': 'xx0233', 'Dsus2': 'xx0230',
    'E': '022100', 'Em': '022000', 'E7': '020100', 'Em7': '022030', 'Emaj7': '021100', 'Esus4': '022200',
    'F': '133211', 'Fm': '133111', 'F7': '131211', 'Fmaj7': 'xx3210',
    'G': '320003', 'Gm': '355333', 'G7': '320001', 'Gmaj7': '320002',
    'A': 'x02220', 'Am': 'x02210', 'A7': 'x02020', 'Am7': 'x02010', 'Amaj7': 'x02120', 'Asus4': 'x02230', 'Asus2': 'x02200',
    'B': 'x24442', 'Bm': 'x24432', 'B7': 'x21202', 'Bm7': 'x20202',
    'F#': '244322', 'F#m': '244222', 'F#7': '242322', 'C#': 'x46664', 'C#m': 'x46654', 'C#7': 'x46464',
    'G#': '466544', 'G#m': '466444', 'G#7': '464544', 'D#': 'xx1343', 'D#m': 'xx1342',
    'A#': 'x13331', 'A#m': 'x13321', 'A#7': 'x13131', 'A#m7': 'x13121', 'A#maj7': 'x13231',
    'Cm7': 'x35343', 'Gm7': '353333', 'Fm7': '131111', 'Bmaj7': 'x24342',
  };
  const NOMBRES_SOST = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

  const formaATrastes = s => s.split('').map(c => (c === 'x' ? -1 : parseInt(c, 10)));

  // ---- Búsqueda de digitaciones ------------------------------------
  // pcs: clases de altura del acorde; bajo: la nota que debe ir abajo.
  function generar(pcs, raiz, bajo) {
    const set = new Set(pcs);
    const nota5 = (raiz + 7) % 12;
    // Notas imprescindibles: todas, salvo la quinta si el acorde tiene 4 o más
    // notas; en acordes de 6 notas (11, 13) se aceptan algunas omisiones más.
    let requeridas = pcs.length >= 4 ? pcs.filter(p => p !== nota5 || pcs.length < 4) : pcs.slice();
    // Con más de 4 notas: raíz, tercera, séptima y la tensión más alta.
    if (requeridas.length > 4) requeridas = [requeridas[0], requeridas[1], requeridas[2], requeridas[requeridas.length - 1]];
    const bajoPc = bajo === null ? raiz : bajo;

    const vistos = new Set();
    const resultados = [];
    for (let base = 0; base <= 12; base++) {
      const desde = base === 0 ? 0 : base;
      const hasta = base === 0 ? 3 : base + 3;
      const opciones = AFINACION.map(a => {
        const o = [-1];
        if (set.has(a % 12)) o.push(0);
        for (let f = Math.max(1, desde); f <= hasta; f++) if (set.has((a + f) % 12)) o.push(f);
        return o;
      });
      const actual = [];
      const recorrer = i => {
        if (i === 6) { evaluar(actual.slice()); return; }
        for (const f of opciones[i]) { actual.push(f); recorrer(i + 1); actual.pop(); }
      };
      const evaluar = fr => {
        const clave = fr.join(',');
        if (vistos.has(clave)) return;
        const tocadas = fr.map((f, i) => (f >= 0 ? i : -1)).filter(i => i >= 0);
        if (tocadas.length < 4) return;
        // Cuerdas apagadas: sólo graves (al principio) o la primera (aguda) sola.
        const primera = tocadas[0];
        for (let i = primera; i < 6; i++) if (fr[i] < 0 && i !== 5) return;
        // La nota más grave tiene que ser la raíz (o el bajo pedido).
        if ((AFINACION[primera] + fr[primera]) % 12 !== bajoPc) return;
        // Todas las notas necesarias presentes.
        const presentes = new Set(tocadas.map(i => (AFINACION[i] + fr[i]) % 12));
        for (const r of requeridas) if (!presentes.has(r)) return;
        // Dedos: con cejilla en el traste más bajo si se puede.
        const pisadas = tocadas.filter(i => fr[i] > 0);
        if (!pisadas.length) { vistos.add(clave); resultados.push({ fr, puntaje: tocadas.length * -1 }); return; }
        const min = Math.min(...pisadas.map(i => fr[i]));
        const max = Math.max(...pisadas.map(i => fr[i]));
        if (max - min > 3) return;
        const enMin = pisadas.filter(i => fr[i] === min);
        let dedos = pisadas.length;
        if (enMin.length > 1) {
          const desdeCuerda = enMin[0];
          const cejillaPosible = fr.slice(desdeCuerda).every(f => f === -1 || f >= min);
          if (cejillaPosible) dedos = 1 + pisadas.filter(i => fr[i] > min).length;
        }
        if (dedos > 4) return;
        vistos.add(clave);
        const abiertas = tocadas.filter(i => fr[i] === 0).length;
        const puntaje = min * 1.2 + (6 - tocadas.length) * 1.1 + dedos * 0.6 + (max - min) * 0.7
          - (min <= 3 ? abiertas * 0.3 : 0);
        resultados.push({ fr, puntaje });
      };
      recorrer(0);
    }
    resultados.sort((a, b) => a.puntaje - b.puntaje);
    return resultados.slice(0, 8).map(r => r.fr);
  }

  // Digitaciones de guitarra para un acorde (texto). Cacheadas.
  const cacheGuitarra = new Map();
  function guitarra(textoAcorde, transp = 0) {
    const ac = Teoria.parse(textoAcorde);
    if (!ac) return [];
    const raiz = (ac.raiz + transp + 120) % 12;
    const bajo = ac.bajo === null ? null : (ac.bajo + transp + 120) % 12;
    const clave = raiz + '|' + ac.suf + '|' + bajo;
    if (cacheGuitarra.has(clave)) return cacheGuitarra.get(clave);
    const lista = [];
    const nombreLibro = NOMBRES_SOST[raiz] + ac.suf;
    if (bajo === null && FORMAS[nombreLibro]) lista.push(formaATrastes(FORMAS[nombreLibro]));
    const pcs = Teoria.notas(ac, transp);
    for (const fr of generar(pcs, raiz, bajo)) {
      if (!lista.some(l => l.join() === fr.join())) lista.push(fr);
    }
    // Si con el bajo pedido no hay nada, se prueba sin bajo (forma del acorde base).
    if (!lista.length && bajo !== null) lista.push(...generar(pcs, raiz, null));
    cacheGuitarra.set(clave, lista);
    return lista;
  }

  // ---- Dibujo SVG de guitarra --------------------------------------
  function svgGuitarra(fr, opciones = {}) {
    const ancho = opciones.ancho || 120;
    const alto = Math.round(ancho * 1.25);
    const mx = ancho * 0.18, my = alto * 0.2;
    const w = ancho - mx * 2, h = alto - my - alto * 0.08;
    const sep = w / 5, trasteAlto = h / 5;
    const pisadas = fr.filter(f => f > 0);
    const maxF = pisadas.length ? Math.max(...pisadas) : 0;
    const minF = pisadas.length ? Math.min(...pisadas) : 0;
    const inicio = maxF <= 5 ? 1 : minF;               // primer traste dibujado
    const r = sep * 0.32;
    let s = `<svg class="diag-guit" viewBox="0 0 ${ancho} ${alto}" width="${ancho}" height="${alto}" xmlns="http://www.w3.org/2000/svg">`;
    // Trastes
    for (let i = 0; i <= 5; i++) {
      const y = my + i * trasteAlto;
      const grueso = i === 0 && inicio === 1;
      s += `<line x1="${mx}" y1="${y}" x2="${mx + w}" y2="${y}" stroke="currentColor" stroke-width="${grueso ? 4 : 1}" opacity="${grueso ? 1 : 0.55}"/>`;
    }
    // Cuerdas
    for (let c = 0; c < 6; c++) {
      const x = mx + c * sep;
      s += `<line x1="${x}" y1="${my}" x2="${x}" y2="${my + h}" stroke="currentColor" stroke-width="1" opacity="0.7"/>`;
    }
    if (inicio > 1) s += `<text x="${mx + w + 4}" y="${my + trasteAlto * 0.65}" font-size="${ancho * 0.1}" fill="currentColor">${inicio}fr</text>`;
    // Cejilla
    if (pisadas.length) {
      const enMin = fr.map((f, i) => (f === minF ? i : -1)).filter(i => i >= 0);
      if (enMin.length > 1 && fr.slice(enMin[0]).every(f => f === -1 || f >= minF)) {
        const ultima = fr.reduce((u, f, i) => (f >= minF ? i : u), enMin[0]);
        const y = my + (minF - inicio + 0.5) * trasteAlto;
        s += `<rect x="${mx + enMin[0] * sep - r}" y="${y - r}" width="${(ultima - enMin[0]) * sep + 2 * r}" height="${2 * r}" rx="${r}" class="punto"/>`;
      }
    }
    // Puntos, cuerdas al aire (o) y apagadas (x)
    fr.forEach((f, c) => {
      const x = mx + c * sep;
      if (f < 0) {
        const y = my - alto * 0.08, d = r * 0.8;
        s += `<path d="M${x - d} ${y - d}L${x + d} ${y + d}M${x + d} ${y - d}L${x - d} ${y + d}" stroke="currentColor" stroke-width="1.5"/>`;
      } else if (f === 0) {
        s += `<circle cx="${x}" cy="${my - alto * 0.08}" r="${r * 0.8}" fill="none" stroke="currentColor" stroke-width="1.5"/>`;
      } else {
        const y = my + (f - inicio + 0.5) * trasteAlto;
        s += `<circle cx="${x}" cy="${y}" r="${r}" class="punto"/>`;
      }
    });
    return s + '</svg>';
  }

  // ---- Dibujo SVG de piano (2 octavas desde Do) ----------------------
  function svgPiano(textoAcorde, transp = 0, opciones = {}) {
    const ac = Teoria.parse(textoAcorde);
    if (!ac) return '';
    const ancho = opciones.ancho || 200;
    const blancas = 14, bw = ancho / blancas, alto = bw * 4.2;
    // Voces: raíz en la primera octava y el resto hacia arriba.
    const raiz = (ac.raiz + transp + 120) % 12;
    const encendidas = new Set(ac.intervalos.map(i => raiz + i));
    const bajo = ac.bajo === null ? null : (ac.bajo + transp + 120) % 12;
    const esNegra = pc => [1, 3, 6, 8, 10].includes(pc % 12);
    const posBlanca = { 0: 0, 2: 1, 4: 2, 5: 3, 7: 4, 9: 5, 11: 6 };
    let s = `<svg class="diag-piano" viewBox="0 0 ${ancho} ${alto + 2}" width="${ancho}" height="${alto + 2}" xmlns="http://www.w3.org/2000/svg">`;
    let negras = '';
    for (let n = 0; n < 24; n++) {
      const oct = Math.floor(n / 12), pc = n % 12;
      const on = encendidas.has(n) ? ' on' : '';
      const esBajo = bajo !== null && n === bajo ? ' bajo' : '';
      if (!esNegra(pc)) {
        const x = (oct * 7 + posBlanca[pc]) * bw;
        s += `<rect class="tecla blanca${on}${esBajo}" x="${x + 0.5}" y="1" width="${bw - 1}" height="${alto}" rx="2"/>`;
      } else {
        const x = (oct * 7 + posBlanca[pc - 1] + 1) * bw - bw * 0.3;
        negras += `<rect class="tecla negra${on}${esBajo}" x="${x}" y="1" width="${bw * 0.6}" height="${alto * 0.62}" rx="1.5"/>`;
      }
    }
    return s + negras + '</svg>';
  }

  return { guitarra, svgGuitarra, svgPiano };
})();
