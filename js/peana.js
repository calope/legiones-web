// Estilo «peana»: la tropa es una pieza, como un soldado de plomo, pero una pieza que no miente: la
// peana pintada del color del bando toma la forma que tienen de verdad sus soldados en la lógica y,
// encima, van unas pocas figuras grandes a tinta y acuarela (js/plomo.js). La fuerza es el número de
// figuras: se pierde una, desde atrás, por cada parte de bajas, y queda tumbada detrás. Si es de las
// que caen heridas (la lógica cuenta `heridos_n`), se levanta al rato, vendada, y se retira cojeando.
//
//   bloque    el contorno de los soldados, por rebanadas: se curva al girar, se estira, se aprieta.
//             Si se abren huecos se agrieta, y si los soldados se separan en grupos se parte en
//             trozos (borde dentado) que siguen a cada grupo; al reordenarse vuelven a unirse.
//   columna   peanas pequeñas en fila que comparten sus cortes: se curvan por donde va la columna
//   dispersa  un disco por figura, repartidos por donde anda la tropa; de lejos, su contorno
//   rota      los trozos de los grupos que huyen, con todo el borde roto menos el frente
//
// La forma se rehace pocas veces por segundo (`forma.cada_s`) y entre tanto peanas y figuras se
// acercan a ella sin saltos. Se dibuja en pasadas para que ninguna peana tape a las figuras de otra:
// caídos, peanas, figuras. Todas las cifras llegan de `dibujo.peana` y `dibujo.plomo` (config/mando.yaml).
"use strict";

const Peana = (() => {
  const PI = Math.PI, R3 = Math.sqrt(3);
  const entre = (v, a, b) => (v < a ? a : v > b ? b : v);
  const NORMAL = [[0, -1], [1, 0], [0, 1], [-1, 0]];      // frente, derecha, cola, izquierda (m de la tropa: y hacia la cola)
  let C = null, B = null, BARRA = null, E = null, PL = null;        // dibujo.peana, su base, la barra de fuerza y lo que presta mando.js
  let hojas = [], texturas = null, cargando = null;
  let caidos = [];                                       // {x0, y0, x, y, giro, f, s, t0, herido}
  const sale = { f: null, k: 0, ox: 0, oy: 0 };

  function azar(a, b) {                                  // dos números repetibles en [-1, 1)
    let h = Math.imul(a | 0, 374761393) ^ Math.imul(b | 0, 668265263);
    h = Math.imul(h ^ (h >>> 13), 1274126177); h ^= h >>> 16;
    return [(h & 0xffff) / 32768 - 1, ((h >>> 16) & 0xffff) / 32768 - 1];
  }

  // ---- las hojas -------------------------------------------------------------------------------
  function cargar(plomo) {                               // las texturas del papel: las mismas del terreno
    cargando ||= Promise.all(["pincel", "manchas"].map((n) => new Promise((bien) => {
      const img = new Image();
      img.onload = () => bien([n, img]); img.onerror = () => bien([n, null]);
      img.src = `${plomo.texturas.base}/${plomo.texturas[n]}`;
    }))).then((pares) => { texturas = Object.fromEntries(pares.filter(([, img]) => img)); });
    return cargando;
  }

  const tipoDe = (i) => (C.por_tipo[i.tipo] ? i.tipo : C.por_clase[i.clase]);

  // entorno: {info(uid), vista(u), formacion(nombre), mirada(u, f, papel), bandoPropio}
  function preparar(DB, fichas, entorno) {
    C = DB.peana; B = C.base; PL = DB.plomo; patrones.clear(); BARRA = DB.figuras.bloque.barra; E = entorno;
    caidos = [];
    const tipos = [...new Set(fichas.map(tipoDe))];
    hojas = C.hojas.map((h) => Object.assign(Plomo.hacer(DB.plomo, tipos, texturas || {}, { px_por_m: h.px_por_m, tinta: h.tinta }), { hasta: h.hasta_px_m ?? Infinity }));
    return { ms: hojas.reduce((s, h) => s + h.ms, 0), cuadros: hojas[0].cuadros, px: hojas.map((h) => [h.lienzo.width, h.lienzo.height]) };
  }
  const hojaPara = (pxFigura) => hojas.find((h) => pxFigura <= h.hasta) || hojas[hojas.length - 1];

  // ---- lo que se recuerda de cada tropa ----------------------------------------------------------
  function datosDe(u, v) {
    if (v.peana) return v.peana;
    const i = E.info(u.id), tipo = tipoDe(i), T = C.por_tipo[tipo], n = T.figuras;
    const p = v.peana = {
      tipo, T, bando: i.bando, total: n, n: -1, s: 0, modo: "", lejos: false, montado: hojas[0].fichas[tipo][0].encabritado !== undefined,
      cx: u.pos[0], cy: u.pos[1], a: 0, sol: [0, 0, 0, 0], obj: [0, 0, 0, 0], rec: [0, 0, 0, 0],
      wx: new Float32Array(n), wy: new Float32Array(n), wa: new Float32Array(n), fila: new Uint8Array(n),
      tx: new Float32Array(n), ty: new Float32Array(n), ta: new Float32Array(n), fx: new Float32Array(n), fy: new Float32Array(n), puestas: 0,
      rx: u.pos[0], ry: u.pos[1], clave: "", tForma: -99, sObj: 0, partida: false, enFila: false, veces: 0, fijaEscala: 0,
      golpe: new Float32Array(n).fill(-99), recibe: new Float32Array(n).fill(-99),
      fase: [], ritmo: [], reposo: [], variante: [], sorteo: [],
      techo: false, tTecho: -99, tRota: -99, mueve: false, tPara: -99, puntas: false, piezas: [], heridas: 0,
    };
    // sus variantes: las de su bando si las hay; si no, las que no son de ninguno (o todas)
    const pinta = PL.tipos[tipo].variantes, todas = pinta.map((_, k) => k), de = (bando) => todas.filter((k) => pinta[k].bando === bando);
    const variantes = [de(i.bando), de(undefined), todas].find((lista) => lista.length);
    for (let j = 0; j < n; j++) {
      const [a, b] = azar(u.id * 419 + j, 23), q = (b + 1) / 2;
      p.fase.push(T.al_paso ? 0 : (a + 1) * 4);
      p.ritmo.push(T.al_paso ? 1 : C.ritmo[0] + ((a + 1) / 2) * (C.ritmo[1] - C.ritmo[0]));
      p.reposo.push(C.reposo.find(([, hasta]) => q <= hasta)[0]);
      p.variante.push(variantes[(j * 7 + u.id) % variantes.length]);
      p.sorteo.push(q);
    }
    return p;
  }

  const aMundo = (p, a, lx, ly) => { const c = Math.cos(a), s = Math.sin(a); return [lx * c - ly * s, -lx * s - ly * c]; };

  // Centro y dispersión de unos soldados en los ejes de rumbo `a`: deja [frente, derecha, cola, izquierda]
  function medir(figs, desde, hasta, a, donde) {
    let cx = 0, cy = 0;
    const n = hasta - desde;
    for (let k = desde; k < hasta; k++) { cx += figs[k].x; cy += figs[k].y; }
    cx /= n; cy /= n;
    const c = Math.cos(a), s = Math.sin(a);
    let vx = 0, vy = 0;
    for (let k = desde; k < hasta; k++) {
      const dx = figs[k].x - cx, dy = figs[k].y - cy, lx = dx * c - dy * s, ly = -(dx * s + dy * c);
      vx += lx * lx; vy += ly * ly;
    }
    const ex = R3 * Math.sqrt(vx / n), ey = R3 * Math.sqrt(vy / n);
    donde[0] = ey; donde[1] = ex; donde[2] = ey; donde[3] = ex;
    return [cx, cy];
  }

  // ---- cada cuadro: dónde está cada peana y cada figura ------------------------------------------
  function colocar(unidades, t, z) {
    // 1) la huella de cada tropa, de sus soldados
    for (const u of unidades) {
      const v = E.vista(u), p = datosDe(u, v), f = E.formacion(u.formacion);
      p.viva = v.figs.length > 0;
      if (!p.viva) continue;
      const man = u.maniobra;
      const techo = man && man[0] === "formar" ? E.formacion(man[2]).techo && 1 - man[1] / man[3] > 0.5 : f.techo;
      p.a = E.mirada(u, f, 0)[0];
      if (techo && !p.techo) p.tTecho = t;
      p.techo = techo && !u.rota;
      p.puntas = f.puntas && !u.maniobra && !u.rota;
      if (u.rota && p.modo !== "rota") p.tRota = t;
      if (p.mueve && !v.mueve) p.tPara = t;
      p.mueve = v.mueve;
      p.modo = u.rota ? (C.modos[u.formacion] === "dispersa" ? "dispersa" : "rota") : C.modos[u.formacion] || "bloque";
      if (p.modo === "columna" && man && man[0] === "formar") p.modo = "bloque";      // mientras se forma la columna, su contorno real
      [p.cx, p.cy] = medir(v.figs, 0, v.figs.length, p.a, p.sol);
      p.rx = p.cx; p.ry = p.cy;                       // el centro real; el dibujado puede apartarse de una amiga
      const m = C.margen_m, [wmin, hmin] = C.minimo_m;
      for (let k = 0; k < 4; k++) p.obj[k] = Math.max(p.sol[k] + m, (k % 2 ? wmin : hmin) / 2);
      p.rec.fill(Infinity);
    }
    // 1b) dos amigas en el mismo sitio (la lógica lo consiente) se dibujan una al lado de la otra
    for (const u of unidades) {
      const p = E.vista(u).peana;
      if (!p.viva || p.modo !== "bloque") continue;
      for (const o of unidades) {
        const q = E.vista(o).peana;
        if (o.id <= u.id || !q.viva || q.modo !== "bloque" || q.bando !== p.bando) continue;
        let dx = q.cx - p.cx, dy = q.cy - p.cy, d = Math.hypot(dx, dy);
        const hueco = C.amigas_aparta * (Math.min(p.obj[0], p.obj[1]) + Math.min(q.obj[0], q.obj[1]));
        if (d >= hueco) continue;
        if (d < 0.05) { [dx, dy] = aMundo(p, p.a, 1, 0); d = 1; }       // justo encima: a su derecha
        const k = (hueco - d) / 2 / d;
        p.cx -= dx * k; p.cy -= dy * k; q.cx += dx * k; q.cy += dy * k;
      }
    }
    for (const u of unidades) { const v = E.vista(u); if (v.peana.viva) { v.cx = v.peana.cx; v.cy = v.peana.cy; } }
    // 2) las peanas no se montan (ni en el cuerpo a cuerpo ni con las amigas que se le echan encima):
    //    cada una recoge el lado que da a la otra hasta la mitad del hueco entre sus soldados
    for (const u of unidades) {
      const p = E.vista(u).peana;
      if (!p.viva || p.modo !== "bloque") continue;
      const c = Math.cos(p.a), s = Math.sin(p.a), radio = Math.hypot(p.obj[0], p.obj[1]);
      for (const o of unidades) {
        const q = E.vista(o).peana;
        if (o === u || !q.viva || q.modo === "dispersa" || (q.modo === "rota" && q.bando !== p.bando)) continue;
        const dx = q.cx - p.cx, dy = q.cy - p.cy;
        if (Math.hypot(dx, dy) > radio + Math.hypot(q.obj[0], q.obj[1])) continue;
        const bx = dx * c - dy * s, by = -(dx * s + dy * c);
        const lado = Math.abs(by) * p.obj[1] >= Math.abs(bx) * p.obj[0] ? (by < 0 ? 0 : 2) : bx > 0 ? 1 : 3, [nx, ny] = NORMAL[lado];
        let cerca = Infinity;                             // lo más cerca que llegan los soldados de la otra, por ese lado
        for (const [ex, ey] of [[-q.sol[3], -q.sol[0]], [q.sol[1], -q.sol[0]], [q.sol[1], q.sol[2]], [-q.sol[3], q.sol[2]]]) {
          const [wx, wy] = aMundo(q, q.a, ex, ey), ox = dx + wx, oy = dy + wy;
          cerca = Math.min(cerca, (ox * c - oy * s) * nx - (ox * s + oy * c) * ny);
        }
        if (cerca - p.sol[lado] < 2 * C.margen_m) p.rec[lado] = Math.min(p.rec[lado], Math.max(p.sol[lado] * C.recorte_min, (p.sol[lado] + cerca) / 2 - C.choque_recorte_m / 2));
      }
    }
    // 3) la forma: se rehace pocas veces por segundo y, entre tanto, peanas y figuras se acercan a ella
    for (const u of unidades) {
      const v = E.vista(u), p = v.peana;
      if (!p.viva) continue;
      const i = E.info(u.id), antes = p.n;
      const n = p.n = u.hombres > 0 ? entre(Math.ceil((p.total * u.hombres) / i.n), 1, p.total) : 0;
      const lejos = p.s > 0 && z * p.s < C.figura_px, clave = `${p.modo}|${u.formacion}|${lejos}|${n}`;
      const nueva = p.clave === "" || p.clave.split("|")[0] !== p.modo;
      if (clave !== p.clave || t - p.tForma >= C.forma.cada_s || t < p.tForma) {
        formar(u, v, p, lejos, nueva);
        p.tForma = p.clave === "" ? t - ((u.id % 4) / 4) * C.forma.cada_s : t;     // cada tropa, a su turno
        p.clave = clave;
      }
      asentar(p, nueva);
      p.lejos = z * p.s < C.figura_px;
      v.nivel = p.lejos ? "lejos" : "cerca"; v.suelta = false;
      // de las figuras perdidas, las que tocan a los heridos (en la misma parte que entre los hombres caídos)
      const caidas = i.n - u.hombres, deben = caidas > 0 ? Math.round(((p.total - n) * (u.heridos_n || 0)) / caidas) : 0;
      for (let j = n; j < antes; j++) cae(u, p, j, t, p.heridas < deben && ++p.heridas > 0);
    }
  }

  // ---- la forma de la tropa, de las posiciones de sus soldados ------------------------------------
  // Todo en metros de la tropa (x a su derecha, y hacia su cola) desde su centro real. Cada pieza es
  // un polígono de dos cadenas de puntos: `fr` son los del frente y `tr` los de la cola.
  const piezaNueva = (tipo) => ({ tipo, fresca: true, n: 0, x: [], y: [], ox: [], oy: [], fr: [], tr: [], roto: [], cx: 0, cy: 0, bw: 1, bh: 1,
    hx: 0, hy: 1, da: 0, disco: false, barra: false, grietas: [], ga: 0, peso: 0, hondo: false, lo: [], hi: [], a0: 0, a1: 0, cuad: null, sem: 0 });

  // Soldados en grupos: van juntos los que tienen a otro del grupo a menos de `umbral`
  function agrupar(figs, umbral) {
    const n = figs.length, de = new Int16Array(n), u2 = umbral * umbral;
    for (let i = 0; i < n; i++) de[i] = i;
    const raiz = (i) => { while (de[i] !== i) { de[i] = de[de[i]]; i = de[i]; } return i; };
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
      const dx = figs[i].lx - figs[j].lx, dy = figs[i].ly - figs[j].ly;
      if (dx * dx + dy * dy < u2) { const a = raiz(i), b = raiz(j); if (a !== b) de[a] = b; }
    }
    const grupos = new Map();
    for (let i = 0; i < n; i++) { const r = raiz(i); if (!grupos.has(r)) grupos.set(r, []); grupos.get(r).push(figs[i]); }
    return [...grupos.values()].sort((a, b) => b.length - a.length);
  }
  const centroDe = (g) => { let x = 0, y = 0; for (const f of g) { x += f.lx; y += f.ly; } return [x / g.length, y / g.length]; };

  function formar(u, v, p, lejos, nueva) {
    const Fo = C.forma, f = E.formacion(u.formacion), base = Math.max(f.separa[0], f.separa[1]);
    const c = Math.cos(p.a), s = Math.sin(p.a);
    for (const fig of v.figs) { const dx = fig.x - p.rx, dy = fig.y - p.ry; fig.lx = dx * c - dy * s; fig.ly = -(dx * s + dy * c); }
    p.fijaEscala = p.modo === "dispersa" ? C.dispersa.escala : 0;      // los tiradores, siempre a su escala
    if (p.modo === "dispersa" && !lejos) return enDiscos(u, v, p);
    if (p.modo === "columna" && enColumna(u, v, p)) return;        // si aún no va en fila (se está formando), su contorno
    // los grupos de verdad: cuesta más partirse que seguir partida (y al revés), y partirse ha de durar
    const umbral = base * (u.rota ? Fo.parte_rota : p.partida ? Fo.une : Fo.parte);
    const grupos = agrupar(v.figs, umbral), minimo = Math.max(Fo.grupo_min, v.figs.length * Fo.grupo_parte);
    let grandes = grupos.filter((g) => g.length >= minimo).slice(0, Fo.trozos_max);
    if (!grandes.length) grandes = [grupos[0]];
    if (grandes.length > 1 && !p.partida && !u.rota && !nueva) { p.veces += 1; if (p.veces < Fo.histeresis) grandes = [v.figs]; } else p.veces = 0;
    p.partida = grandes.length > 1;
    const centros = grandes.map(centroDe), pesos = grandes.map((g) => g.length);
    for (const g of grupos) {                             // los sueltos cuentan para el trozo que tienen más cerca
      if (grandes.includes(g) || grandes[0] === v.figs) continue;
      const [x, y] = centroDe(g);
      let mejor = 0, d = Infinity;
      centros.forEach(([cx, cy], k) => { const q = Math.hypot(cx - x, cy - y); if (q < d) { d = q; mejor = k; } });
      pesos[mejor] += g.length;
    }
    // cada trozo hereda la pieza vieja que tiene más cerca: así su forma cambia sin saltos
    const viejas = p.piezas.filter((pz) => pz.tipo === "b"), piezas = [];
    const orden = grandes.map((_, k) => k).sort((a, b) => centros[a][0] - centros[b][0] || centros[a][1] - centros[b][1]);
    for (const k of orden) {
      let mejor = -1, d = Fo.hereda_m;
      viejas.forEach((pz, q) => { const e = Math.hypot(pz.cx - centros[k][0], pz.cy - centros[k][1]); if (e < d) { d = e; mejor = q; } });
      const pz = mejor >= 0 ? viejas.splice(mejor, 1)[0] : piezaNueva("b");
      pz.peso = pesos[k];
      rebanar(u, p, pz, grandes[k], f.separa, lejos && p.modo === "dispersa", f.cuna ? Fo.tramo_cuna_m : Fo.tramo_m);
      piezas.push(pz);
    }
    p.piezas = piezas;
    for (const pz of piezas) romper(u, p, pz);
    const mayor = piezas.reduce((a, b) => (b.peso > a.peso ? b : a));
    for (const pz of piezas) pz.barra = pz === mayor && !u.rota && !lejos;
    repartir(u, p, (pz, m) => {
      const ancho = pz.hondo ? media(pz.hi) - media(pz.lo) : pz.a1 - pz.a0, fondo = pz.hondo ? pz.a1 - pz.a0 : media(pz.hi) - media(pz.lo);
      const T = p.T, cabe = (cols) => Math.min(ancho / (Math.min(cols, m) * T.ancho_m), fondo / (Math.ceil(m / cols) * T.fondo_m));
      let cols = Math.min(m, Math.ceil(p.total / T.filas));
      for (let q = 1; q <= m; q++) if (cabe(q) > cabe(cols) * C.recoloca) cols = q;
      const filas = Math.ceil(m / cols), suelto = T.desorden + (u.rota ? C.rota.desorden : 0);
      return { escala: cabe(cols), sitio: (q) => {
        const fila = Math.floor(q / cols), enFila = Math.min(cols, m - fila * cols), [ra, rb] = azar(u.id * 131 + pz.sem + q, 71);
        const uu = entre(((q % cols) + 0.5) / enFila + (ra * suelto) / cols, 0.08, 0.92), vv = entre((fila + 0.5) / filas + (rb * suelto) / filas, 0.08, 0.92);
        const k = (pz.hondo ? vv : uu) * (pz.lo.length - 1), k0 = Math.min(pz.lo.length - 2, Math.floor(k)), q0 = k - k0;
        const lo = pz.lo[k0] + (pz.lo[k0 + 1] - pz.lo[k0]) * q0, hi = pz.hi[k0] + (pz.hi[k0 + 1] - pz.hi[k0]) * q0, a = pz.a0 + (pz.a1 - pz.a0) * (pz.hondo ? vv : uu);
        return pz.hondo ? [lo + (hi - lo) * uu, a, 0, fila] : [a, lo + (hi - lo) * vv, 0, fila];
      } };
    });
  }
  const media = (lista) => lista.reduce((a, b) => a + b, 0) / lista.length;

  // El contorno de un grupo: se corta en rebanadas a lo largo de su lado mayor y en cada una se mira
  // hasta dónde llegan los soldados. Así la peana se curva, se estira o se aprieta como ellos. La cuña,
  // en rebanadas más finas (`tramo_cuna_m`): que se vea la punta y los lados escalonados.
  function rebanar(u, p, pz, g, separa, corto, tramo) {
    const Fo = C.forma, m = C.margen_m * (u.rota ? Fo.margen_roto : corto ? Fo.margen_lejos : 1), [wmin, hmin] = C.minimo_m;
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const f of g) { x0 = Math.min(x0, f.lx); x1 = Math.max(x1, f.lx); y0 = Math.min(y0, f.ly); y1 = Math.max(y1, f.ly); }
    const W = x1 - x0, H = y1 - y0;
    pz.hondo = pz.hondo ? H * Fo.eje > W : H > W * Fo.eje;       // a lo ancho, salvo que sea claramente más honda que ancha
    const hondo = pz.hondo, d0 = hondo ? y0 : x0, largo = Math.max(0.01, hondo ? H : W);
    const K = entre(Math.round(largo / tramo), 1, Math.min(Fo.tramos_max, Math.max(1, Math.floor(g.length / Fo.por_tramo))));
    const lo = new Array(K).fill(Infinity), hi = new Array(K).fill(-Infinity);
    for (const f of g) {
      const a = hondo ? f.ly : f.lx, b = hondo ? f.lx : f.ly, k = Math.min(K - 1, Math.floor(((a - d0) / largo) * K));
      if (b < lo[k]) lo[k] = b; if (b > hi[k]) hi[k] = b;
    }
    const llenas = lo.map((b) => b !== Infinity);
    for (let k = 0; k < K; k++) if (!llenas[k]) {           // rebanada sin nadie: como la más cercana que tenga
      for (let q = 1; q < K; q++) { const e = llenas[k - q] ? k - q : llenas[k + q] ? k + q : -1; if (e >= 0) { lo[k] = lo[e]; hi[k] = hi[e]; break; } }
    }
    const minimo = (hondo ? wmin : hmin) / 2, r = p.rec;
    const los = [], his = [];                               // en los cortes entre rebanadas, la media de las dos; y el margen
    for (let i = 0; i <= K; i++) {
      let a = (lo[Math.max(0, i - 1)] + lo[Math.min(K - 1, i)]) / 2 - m, b = (hi[Math.max(0, i - 1)] + hi[Math.min(K - 1, i)]) / 2 + m;
      if (b - a < 2 * minimo) { const c = (a + b) / 2; a = c - minimo; b = c + minimo; }
      los.push(Math.max(a, hondo ? -r[3] : -r[0])); his.push(Math.min(b, hondo ? r[1] : r[2]));     // recogida donde toca a otra peana
      if (his[i] < los[i] + minimo) his[i] = los[i] + minimo;
    }
    let a0 = Math.max(d0 - m, hondo ? -r[0] : -r[3]), a1 = Math.min(d0 + largo + m, hondo ? r[2] : r[1]);
    if (a1 - a0 < (hondo ? hmin : wmin)) { const c = (a0 + a1) / 2, k = (hondo ? hmin : wmin) / 2; a0 = c - k; a1 = c + k; }
    Object.assign(pz, { lo: los, hi: his, a0, a1, cuad: null, disco: false, da: 0, hx: 0, hy: 1 });
    // dos cadenas de K+1 puntos, siempre en el mismo sentido
    const ox = [], oy = [], n = 2 * K + 2;
    for (let i = 0; i <= K; i++) { const a = a0 + ((a1 - a0) * i) / K; if (hondo) { ox.push(his[i]); oy.push(a); } else { ox.push(a); oy.push(los[i]); } }
    for (let i = K; i >= 0; i--) { const a = a0 + ((a1 - a0) * i) / K; if (hondo) { ox.push(los[i]); oy.push(a); } else { ox.push(a); oy.push(his[i]); } }
    pz.fr = hondo ? [n - 1, 0] : Array.from({ length: K + 1 }, (_, i) => i);
    pz.tr = hondo ? [K + 1, K] : Array.from({ length: K + 1 }, (_, i) => n - 1 - i);     // de izquierda a derecha
    poner(pz, ox, oy, K + 1);
    // grietas: donde entre los soldados se abre un hueco a lo largo, sin llegar a partirse
    const sitios = g.map((f) => (hondo ? f.ly : f.lx)).sort((a, b) => a - b), huecos = [];
    for (let i = 1; i < sitios.length; i++) if (sitios[i] - sitios[i - 1] > separa[hondo ? 1 : 0] * Fo.grieta) huecos.push([sitios[i] - sitios[i - 1], (sitios[i] + sitios[i - 1]) / 2]);
    const grietas = huecos.sort((a, b) => b[0] - a[0]).slice(0, Fo.grietas_max).map(([, a]) => {
      const k = ((a - a0) / (a1 - a0)) * K, k0 = entre(Math.floor(k), 0, K - 1), q = k - k0, b0 = los[k0] + (los[k0 + 1] - los[k0]) * q, b1 = his[k0] + (his[k0 + 1] - his[k0]) * q;
      return hondo ? [b0, a, b1, a] : [a, b0, a, b1];
    });
    if (grietas.length || pz.ga < 0.05) pz.grietas = grietas;
    pz.agrieta = grietas.length > 0;
  }

  // Los puntos nuevos de una pieza. Si cambia de número de rebanadas, los que tenía se reparten a lo
  // largo de cada cadena para que la forma siga sin saltos.
  function poner(pz, ox, oy, cadena) {
    const n = ox.length, T = C.forma.tiembla_m;
    if (!pz.sem) pz.sem = 1 + Math.floor(Math.abs(ox[0] * 977 + oy[0] * 131)) % 9973;
    for (let i = 0; i < n; i++) { const [a, b] = azar(pz.sem + i, n); ox[i] += a * T; oy[i] += b * T; }       // el pulso
    if (!pz.fresca && pz.n !== n && cadena && pz.cadena) {
      const x = [], y = [], viejo = pz.cadena;
      for (let c = 0; c < 2; c++) for (let i = 0; i < cadena; i++) {
        const k = cadena > 1 ? (i / (cadena - 1)) * (viejo - 1) : 0, k0 = Math.min(Math.max(0, viejo - 2), Math.floor(k)), q = k - k0, d = c * viejo + k0, e = Math.min(d + 1, c * viejo + viejo - 1);
        x.push(pz.x[d] + (pz.x[e] - pz.x[d]) * q); y.push(pz.y[d] + (pz.y[e] - pz.y[d]) * q);
      }
      pz.x = x; pz.y = y;
    } else if (pz.n !== n) pz.fresca = true;
    pz.n = n; pz.ox = ox; pz.oy = oy; pz.cadena = cadena;
  }

  // Bordes de rotura: en una tropa partida, los que dan a otro trozo; en una rota, todos menos el frente
  function romper(u, p, pz) {
    const n = pz.n, frente = new Set(pz.fr);
    pz.roto = new Array(n).fill(false);
    if (!u.rota && p.piezas.length < 2) return;
    let mx = 0, my = 0;
    for (let i = 0; i < n; i++) { mx += pz.ox[i] / n; my += pz.oy[i] / n; }
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      if (frente.has(i) && frente.has(j)) continue;
      if (u.rota) { pz.roto[i] = true; continue; }
      const ex = (pz.ox[i] + pz.ox[j]) / 2, ey = (pz.oy[i] + pz.oy[j]) / 2, nx = ex - mx, ny = ey - my, nn = Math.hypot(nx, ny) || 1;
      pz.roto[i] = p.piezas.some((o) => { if (o === pz) return false; const dx = media(o.ox) - ex, dy = media(o.oy) - ey, d = Math.hypot(dx, dy) || 1; return (dx * nx + dy * ny) / (d * nn) > C.forma.roto_cos; });
    }
  }

  // Las figuras se reparten entre las piezas según los soldados de cada una; `plan(pieza, cuántas)`
  // dice a qué escala caben y el sitio de cada una: [x, y, giro, fila]
  function repartir(u, p, plan) {
    const n = p.n, total = p.piezas.reduce((s, pz) => s + pz.peso, 0) || 1;
    const cuota = p.piezas.map((pz) => Math.floor((n * pz.peso) / total));
    let faltan = n - cuota.reduce((a, b) => a + b, 0);
    const resto = p.piezas.map((pz, k) => [(n * pz.peso) / total - cuota[k], k]).sort((a, b) => b[0] - a[0]);
    for (let k = 0; faltan > 0; k = (k + 1) % resto.length, faltan--) cuota[resto[k][1]] += 1;
    let j = 0, escala = Infinity;
    p.piezas.forEach((pz, k) => {
      if (!cuota[k]) return;
      const { escala: e, sitio } = plan(pz, cuota[k]);
      escala = Math.min(escala, e);
      for (let q = 0; q < cuota[k]; q++, j++) { const [x, y, giro, fila] = sitio(q); p.tx[j] = x; p.ty[j] = y; p.ta[j] = giro; p.fila[j] = fila; }
    });
    if (p.fijaEscala) p.sObj = p.fijaEscala; else if (escala < Infinity) p.sObj = entre(C.llena * escala, C.escala[0], C.escala[1]);
  }

  // La columna: los soldados, de la cabeza a la cola, en tantos tramos como peanas; las peanas comparten
  // los cortes entre tramos, así que la fila se curva por donde va la columna de verdad
  function enColumna(u, v, p) {
    const K = C.columna, n = p.n, tramos = Math.max(1, Math.ceil(n / K.por_pieza));
    const figs = v.figs.slice().sort((a, b) => a.fila - b.fila || a.id - b.id), total = figs.length;
    const cen = [];
    for (let k = 0; k < tramos; k++) {
      const desde = Math.floor((k * total) / tramos), hasta = Math.min(total, Math.max(desde + 1, Math.floor(((k + 1) * total) / tramos)));
      cen.push([...centroDe(figs.slice(desde, hasta)), desde, hasta]);
    }
    // el espinazo: cabeza, cortes entre tramos y cola
    const unidad = (x, y) => { const d = Math.hypot(x, y); return d > 0.01 ? [x / d, y / d] : [0, -1]; };
    const medio = tramos > 1 ? Math.hypot(cen[0][0] - cen[1][0], cen[0][1] - cen[1][1]) / 2 : Math.max(C.minimo_m[1] / 2, p.sol[0]);
    const d0 = tramos > 1 ? unidad(cen[0][0] - cen[1][0], cen[0][1] - cen[1][1]) : [0, -1], d1 = tramos > 1 ? unidad(cen[tramos - 2][0] - cen[tramos - 1][0], cen[tramos - 2][1] - cen[tramos - 1][1]) : [0, -1];
    const cortes = [[cen[0][0] + d0[0] * medio, cen[0][1] + d0[1] * medio]];
    for (let k = 1; k < tramos; k++) cortes.push([(cen[k - 1][0] + cen[k][0]) / 2, (cen[k - 1][1] + cen[k][1]) / 2]);
    cortes.push([cen[tramos - 1][0] - d1[0] * medio, cen[tramos - 1][1] - d1[1] * medio]);
    const dir = cortes.map((_, k) => { const a = cortes[Math.max(0, k - 1)], b = cortes[Math.min(tramos, k + 1)]; return unidad(a[0] - b[0], a[1] - b[1]); });
    let ancho = 0;                                        // medio ancho: lo que se apartan los soldados del espinazo
    for (let k = 0; k < tramos; k++) {
      const [cx, cy, desde, hasta] = cen[k], [dx, dy] = unidad(cortes[k][0] - cortes[k + 1][0], cortes[k][1] - cortes[k + 1][1]);
      let s2 = 0; for (let q = desde; q < hasta; q++) { const e = (figs[q].lx - cx) * -dy + (figs[q].ly - cy) * dx; s2 += e * e; }
      ancho += R3 * Math.sqrt(s2 / (hasta - desde)) / tramos;
    }
    ancho = Math.max(C.minimo_m[0] / 2, ancho + C.margen_m * K.margen);
    let paso = Infinity;                                  // ¿van ya unos tramos detrás de otros? (con holgura para no dudar)
    for (let k = 1; k < tramos; k++) paso = Math.min(paso, Math.hypot(cen[k][0] - cen[k - 1][0], cen[k][1] - cen[k - 1][1]));
    p.enFila = paso > ancho * (p.enFila ? K.orden[0] : K.orden[1]);
    if (!p.enFila) return false;
    const viejas = p.piezas;
    p.piezas = [];
    for (let k = 0; k < tramos; k++) {
      const pz = viejas[k] && viejas[k].tipo === "c" ? viejas[k] : piezaNueva("c");
      const [dx, dy] = unidad(cortes[k][0] - cortes[k + 1][0], cortes[k][1] - cortes[k + 1][1]), h = K.hueco_m;
      const lado = (pt, d, s) => [pt[0] + s * -d[1] * ancho, pt[1] + s * d[0] * ancho];           // s = 1: a la derecha de la marcha
      const cab = [cortes[k][0] - dx * h, cortes[k][1] - dy * h], col = [cortes[k + 1][0] + dx * h, cortes[k + 1][1] + dy * h], med = [cen[k][0], cen[k][1]];
      const pts = [lado(cab, dir[k], 1), lado(med, [dx, dy], 1), lado(col, dir[k + 1], 1), lado(col, dir[k + 1], -1), lado(med, [dx, dy], -1), lado(cab, dir[k], -1)];
      Object.assign(pz, { peso: cen[k][3] - cen[k][2], fr: [5, 0], tr: [3, 2], hx: -dx, hy: -dy, da: Math.atan2(dx, -dy), disco: false, barra: k === tramos - 1, cuad: [pts[5], pts[0], pts[3], pts[2]], grietas: [], agrieta: false });
      poner(pz, pts.map((q) => q[0]), pts.map((q) => q[1]), 0);
      pz.roto = new Array(6).fill(false);
      p.piezas.push(pz);
    }
    const T = p.T;
    repartir(u, p, (pz, m) => {
      const [hi, hd, ti, td] = pz.cuad, w = 2 * ancho, largo = Math.hypot((hi[0] + hd[0] - ti[0] - td[0]) / 2, (hi[1] + hd[1] - ti[1] - td[1]) / 2);
      const cabe = (cols) => Math.min(w / (cols * T.ancho_m), largo / (Math.ceil(m / cols) * T.fondo_m));
      let cols = 1;
      for (let q = 2; q <= m; q++) if (cabe(q) > cabe(cols)) cols = q;
      const filas = Math.ceil(m / cols);
      return { escala: cabe(cols), sitio: (q) => {
        const fila = Math.floor(q / cols), enFila = Math.min(cols, m - fila * cols), a = ((q % cols) + 0.5) / enFila, b = (fila + 0.5) / filas;
        const x = (hi[0] + (hd[0] - hi[0]) * a) * (1 - b) + (ti[0] + (td[0] - ti[0]) * a) * b, y = (hi[1] + (hd[1] - hi[1]) * a) * (1 - b) + (ti[1] + (td[1] - ti[1]) * a) * b;
        return [x, y, pz.da, p.piezas.indexOf(pz) + fila];
      } };
    });
    return true;
  }

  // Orden abierto: los soldados, de izquierda a derecha, en tantos grupos como figuras; cada una en su disco
  function enDiscos(u, v, p) {
    const K = C.dispersa, n = p.n, figs = v.figs.slice().sort((a, b) => a.lx - b.lx), total = figs.length, r = K.disco * K.escala, N = B.disco_puntos;
    const viejas = p.piezas;
    p.piezas = [];
    for (let j = 0; j < n; j++) {
      const desde = Math.floor((j * total) / n), hasta = Math.min(total, Math.max(desde + 1, Math.floor(((j + 1) * total) / n)));
      const [cx, cy] = centroDe(figs.slice(desde, Math.max(hasta, desde + 1)));
      const pz = viejas[j] && viejas[j].tipo === "d" ? viejas[j] : piezaNueva("d");
      Object.assign(pz, { peso: 1, fr: [], tr: [], disco: true, barra: false, cuad: [cx, cy], grietas: [], agrieta: false, da: 0 });
      poner(pz, Array.from({ length: N }, (_, i) => cx + Math.cos((i / N) * 2 * PI) * r), Array.from({ length: N }, (_, i) => cy + Math.sin((i / N) * 2 * PI) * r), 0);
      pz.roto = new Array(N).fill(false);
      p.piezas.push(pz);
    }
    repartir(u, p, (pz) => ({ escala: K.escala, sitio: () => [pz.cuad[0], pz.cuad[1], 0, 0] }));
  }

  // Cada cuadro: piezas y figuras se acercan a su forma nueva, sin saltos
  function asentar(p, nueva) {
    const k = C.suaviza;
    for (const pz of p.piezas) {
      const n = pz.n;
      if (pz.fresca) { pz.x = pz.ox.slice(); pz.y = pz.oy.slice(); pz.fresca = false; }
      else for (let i = 0; i < n; i++) { pz.x[i] += (pz.ox[i] - pz.x[i]) * k; pz.y[i] += (pz.oy[i] - pz.y[i]) * k; }
      let cx = 0, cy = 0, x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
      for (let i = 0; i < n; i++) { const x = pz.x[i], y = pz.y[i]; cx += x; cy += y; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
      pz.cx = cx / n; pz.cy = cy / n; pz.bw = x1 - x0; pz.bh = y1 - y0;
      pz.ga += ((pz.agrieta ? 1 : 0) - pz.ga) * k;
    }
    p.s = p.s && !nueva ? p.s + (p.sObj - p.s) * k : p.sObj;
    const c = Math.cos(p.a), s = Math.sin(p.a);
    for (let j = 0; j < p.n; j++) {
      if (nueva || j >= p.puestas) { p.fx[j] = p.tx[j]; p.fy[j] = p.ty[j]; }
      else { p.fx[j] += (p.tx[j] - p.fx[j]) * k; p.fy[j] += (p.ty[j] - p.fy[j]) * k; }
      p.wx[j] = p.cx + p.fx[j] * c - p.fy[j] * s; p.wy[j] = p.cy - p.fx[j] * s - p.fy[j] * c; p.wa[j] = p.a + p.ta[j];
    }
    p.puestas = Math.max(p.puestas, p.n);
  }

  // La figura que se pierde cae donde estaba y queda tumbada detrás de la tropa, apartada de la línea
  function cae(u, p, j, t, herido) {
    const K = C.caido, [ra, rb] = azar(u.id * 53 + j, Math.floor(t * 10));
    let x = p.wx[j], y = p.wy[j];
    if (p.modo === "bloque") {
      const atras = K.detras_m[0] + ((rb + 1) / 2) * (K.detras_m[1] - K.detras_m[0]);
      const [dx, dy] = aMundo(p, p.a, ra * (p.sol[1] + p.sol[3]) * 0.45, p.sol[2] + C.margen_m + atras + p.s * 0.5);
      x = p.cx + dx; y = p.cy + dy;
    } else if (p.modo !== "rota") { x += ra * K.detras_m[1]; y += rb * K.detras_m[1]; }
    caidos.push({ x0: p.wx[j], y0: p.wy[j], x, y, giro: p.wa[j] + (ra * K.giro * PI) / 180, v: p.variante[j], tipo: p.tipo, s: p.s, t0: t,
                  herido, rumbo: p.a + PI });                 // el herido se retira hacia la cola de su tropa
    if (caidos.length > K.max) caidos.shift();
  }

  // ---- lo que avisa la lógica --------------------------------------------------------------------
  function masCerca(p, x, y, soloFrente) {
    let mejor = -1, d = Infinity;
    for (let j = 0; j < p.n; j++) {
      if (soloFrente && p.fila[j] !== 0) continue;
      const q = Math.hypot(p.wx[j] - x, p.wy[j] - y);
      if (q < d) { d = q; mejor = j; }
    }
    return [mejor, d];
  }
  // Un soldado golpea de verdad: lo da la figura del frente que tiene más cerca, y la enemiga de enfrente lo acusa
  function golpe(u, fig, t, unidades) {
    const p = E.vista(u).peana;
    if (!p || p.n < 1 || !p.T.golpe) return;
    const [j] = masCerca(p, fig.x, fig.y, p.modo === "bloque");
    if (j < 0) return;
    const dura = fichaDe(p, hojas[0].fichas[p.tipo][0], p.T.golpe).n / C.anim_fps;
    if (t - p.golpe[j] < dura) return;
    p.golpe[j] = t;
    const S = C.sacudida;
    for (const o of unidades) {
      const q = E.vista(o).peana;
      if (!q || q.bando === p.bando || !o.combate) continue;
      const [k, d] = masCerca(q, p.wx[j], p.wy[j], false);
      if (k >= 0 && d < S.alcance_m && t - q.recibe[k] > S.s + S.espera_s) { q.recibe[k] = t + S.retraso_s; break; }
    }
  }
  function choque(u, t) {                                // entra en contacto: la primera fila acusa el golpe
    const p = E.vista(u).peana, S = C.sacudida;
    if (!p || p.n < 1 || p.techo) return;
    for (let j = 0; j < p.n; j++) if (p.fila[j] === 0 && t - p.recibe[j] > S.s) p.recibe[j] = t + Math.abs(azar(u.id * 31 + j, 7)[0]) * S.retraso_s;
  }
  function baja(u, x, y, t) {                            // cae un soldado: la figura más cercana se sacude
    const p = E.vista(u).peana;
    if (!p || p.n < 1) return;
    const [j] = masCerca(p, x, y, false);
    if (j >= 0 && t - p.recibe[j] > C.sacudida.s) p.recibe[j] = t;
  }

  // ---- pintar las peanas: al vuelo, que cambian de forma ------------------------------------------
  const patrones = new Map();
  function patron(g, bando) {                            // la madera pintada del bando, con el grano del papel de las figuras
    if (patrones.has(bando)) return patrones.get(bando);
    const papel = hojas[0].papel, lado = papel ? papel.width : 8, c = Object.assign(document.createElement("canvas"), { width: lado, height: lado }), gc = c.getContext("2d");
    gc.fillStyle = B.color[bando] || B.color.otro; gc.fillRect(0, 0, lado, lado);
    if (papel) { gc.globalCompositeOperation = "multiply"; gc.drawImage(papel, 0, 0); }
    const pat = g.createPattern(c, "repeat");
    pat.setTransform(new DOMMatrix().scale(1 / B.grano_px_m));
    patrones.set(bando, pat);
    return pat;
  }

  // El contorno de una pieza: esquinas redondeadas y, en los bordes de rotura, dientes
  function camino(pz) {
    const Fo = C.forma, n = pz.n, xs = [], ys = [], duro = [];
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      xs.push(pz.x[i]); ys.push(pz.y[i]); duro.push(pz.roto[i] || pz.roto[(i + n - 1) % n]);
      if (!pz.roto[i]) continue;
      const ex = pz.x[j] - pz.x[i], ey = pz.y[j] - pz.y[i], largo = Math.hypot(ex, ey), m = Math.floor(largo / Fo.diente_m);
      for (let q = 1; q < m; q++) {
        const alto = (q % 2 ? 1 : -1) * Fo.diente_alto * (0.55 + 0.45 * Math.abs(azar(pz.sem + i * 17, q)[0]));
        xs.push(pz.x[i] + (ex * q) / m + (ey / largo) * alto); ys.push(pz.y[i] + (ey * q) / m - (ex / largo) * alto); duro.push(true);
      }
    }
    const c = new Path2D(), N = xs.length, r = pz.disco ? Infinity : Fo.redondeo_m;
    for (let i = 0; i < N; i++) {
      const a = (i + N - 1) % N, b = (i + 1) % N;
      if (duro[i]) { if (i) c.lineTo(xs[i], ys[i]); else c.moveTo(xs[i], ys[i]); continue; }
      const la = Math.hypot(xs[a] - xs[i], ys[a] - ys[i]) || 1, lb = Math.hypot(xs[b] - xs[i], ys[b] - ys[i]) || 1, ka = Math.min(r, la / 2) / la, kb = Math.min(r, lb / 2) / lb;
      const ax = xs[i] + (xs[a] - xs[i]) * ka, ay = ys[i] + (ys[a] - ys[i]) * ka;
      if (i) c.lineTo(ax, ay); else c.moveTo(ax, ay);
      c.quadraticCurveTo(xs[i], ys[i], xs[i] + (xs[b] - xs[i]) * kb, ys[i] + (ys[b] - ys[i]) * kb);
    }
    c.closePath();
    return c;
  }

  const enPieza = (g, lente, cx, cy, a, k = lente.k) => g.setTransform(k * Math.cos(a), k * Math.sin(a), -k * Math.sin(a), k * Math.cos(a), lente.tx + cx * lente.k, lente.ty - cy * lente.k);
  // hacia dónde cae la sombra (al sureste de la pantalla), en metros de una pieza de rumbo `a`
  const sombraEn = (a, z) => { const [sx, sy] = B.sombra_px; return [(sx * Math.cos(a) + sy * Math.sin(a)) / z, (-sx * Math.sin(a) + sy * Math.cos(a)) / z]; };

  function bases(g, lente, z, unidades) {
    const Fo = C.forma;
    g.lineJoin = "round";
    for (const u of unidades) {
      const p = E.vista(u).peana;
      if (!p || !p.viva) continue;
      const [ox, oy] = sombraEn(p.a, z), alfa = u.rota ? C.rota.alfa : 1, c = Math.cos(p.a), s = Math.sin(p.a);
      const corrida = (dx, dy) => enPieza(g, lente, p.cx + dx * c - dy * s, p.cy - dx * s - dy * c, p.a);
      for (const pz of p.piezas) {
        const forma = camino(pz);
        corrida(ox * B.sombra_lejos, oy * B.sombra_lejos); g.globalAlpha = alfa * B.sombra_alfa; g.fillStyle = B.sombra; g.fill(forma);
        corrida(ox * B.canto, oy * B.canto); g.globalAlpha = alfa; g.fillStyle = B.canto_color; g.fill(forma);
        corrida(0, 0); g.fillStyle = patron(g, p.bando); g.fill(forma);
        g.save(); g.clip(forma);
        g.globalAlpha = alfa * B.centro.alfa; g.fillStyle = B.centro.color;       // más oscura bajo las figuras
        g.beginPath(); for (let i = 0; i < pz.n; i++) { const x = pz.cx + (pz.x[i] - pz.cx) * B.centro.dentro, y = pz.cy + (pz.y[i] - pz.cy) * B.centro.dentro; if (i) g.lineTo(x, y); else g.moveTo(x, y); } g.fill();
        const V = B.vetas;                                // vetas de la madera
        g.strokeStyle = B.tinta; g.lineWidth = V.grosor_m; g.globalAlpha = alfa * V.alfa; g.lineCap = "round";
        g.beginPath();
        for (let i = 0; i < V.n; i++) {
          const [a, b] = azar(pz.sem * 53 + i, 9), y = pz.cy + ((i + 0.5 + a * 0.3) / V.n - 0.5) * pz.bh, xa = pz.cx + pz.bw * (-0.4 + 0.2 * (b + 1)), xb = xa + pz.bw * (0.3 + 0.15 * (a + 1));
          g.moveTo(xa, y); g.quadraticCurveTo((xa + xb) / 2, y + b * 0.15, xb, y + a * 0.1);
        }
        g.stroke();
        if (pz.fr.length) {                               // el frente: una franja del color del bando
          const d = B.frente_m, fuera = Fo.redondeo_m;
          g.globalAlpha = alfa * B.frente_alfa; g.fillStyle = B.frente[p.bando] || B.frente.otro;
          g.beginPath();
          pz.fr.forEach((i, k) => { const x = pz.x[i] - pz.hx * fuera, y = pz.y[i] - pz.hy * fuera; if (k) g.lineTo(x, y); else g.moveTo(x, y); });
          for (let k = pz.fr.length - 1; k >= 0; k--) { const i = pz.fr[k]; g.lineTo(pz.x[i] + pz.hx * d, pz.y[i] + pz.hy * d); }
          g.fill();
        }
        if (pz.ga > 0.03) {                               // grietas: la tropa se está abriendo por ahí
          g.globalAlpha = alfa * pz.ga * Fo.grieta_alfa; g.strokeStyle = B.tinta; g.lineWidth = Fo.grieta_grosor_m; g.lineJoin = "miter";
          g.beginPath();
          pz.grietas.forEach(([x0, y0, x1, y1], q) => {
            const largo = Math.hypot(x1 - x0, y1 - y0) || 1, m = Math.max(2, Math.round(largo / Fo.diente_m)), nx = (y1 - y0) / largo, ny = -(x1 - x0) / largo;
            g.moveTo(x0, y0);
            for (let e = 1; e <= m; e++) { const alto = e === m ? 0 : (e % 2 ? 1 : -1) * Fo.diente_alto * (0.4 + 0.6 * Math.abs(azar(pz.sem + q * 7, e)[1])); g.lineTo(x0 + ((x1 - x0) * e) / m + nx * alto, y0 + ((y1 - y0) * e) / m + ny * alto); }
          });
          g.stroke(); g.lineJoin = "round";
        }
        if (pz.barra && !p.lejos && pz.tr.length > 1) {   // la barra fina de fuerza, por el canto de atrás
          const R = C.barra, alto = Math.max(R.alto_m, R.min_px / z), dentro = R.hueco_m + alto / 2 + B.tinta_m, f = entre(u.hombres / E.info(u.id).n, 0, 1);
          let largo = 0;
          g.beginPath();
          pz.tr.forEach((i, k) => {
            const x = pz.x[i] - pz.hx * dentro, y = pz.y[i] - pz.hy * dentro;
            if (k) { const a = pz.tr[k - 1]; largo += Math.hypot(pz.x[i] - pz.x[a], pz.y[i] - pz.y[a]); g.lineTo(x, y); } else g.moveTo(x, y);
          });
          g.globalAlpha = 1; g.lineCap = "butt"; g.lineWidth = alto; g.strokeStyle = BARRA.fondo; g.stroke();
          g.setLineDash([largo * f, largo + 1]); g.strokeStyle = BARRA.colores[f < BARRA.cortes[0] ? 0 : f < BARRA.cortes[1] ? 1 : 2]; g.stroke(); g.setLineDash([]);
        }
        g.restore();
        g.globalAlpha = alfa; g.strokeStyle = B.tinta; g.lineWidth = B.tinta_m; g.stroke(forma);
        corrida(0.03, -0.04); g.globalAlpha = alfa * B.repaso_alfa; g.lineWidth = B.repaso_m; g.stroke(forma);     // el repaso de la pluma, algo corrido
      }
    }
    g.globalAlpha = 1;
  }

  // ---- qué hace cada figura ahora: animación, cuadro y un pequeño desplazamiento (m, en sus ejes) ----
  const fichaDe = (p, fichas, anim) => fichas[anim] || fichas[(C.alias[p.tipo] || {})[anim]] || fichas.quieto_a || fichas.quieto;
  function animar(u, v, p, j, fichas, t, vence) {
    const T = p.T, fps = C.anim_fps, fila = p.fila[j], deprisa = u.corriendo || u.rota;
    const reloj = t * fps * p.ritmo[j] * (deprisa ? C.prisa : 1) + p.fase[j];
    const pilum = T.arrojadiza && u.pila > 0;
    let anim = "quieto_" + p.reposo[j], k = -1, ox = 0, oy = 0;
    if (u.rota) anim = p.montado && t - p.tRota < C.encabrita_s ? "encabritado" : "huir";
    else if (vence) anim = "victoria";
    else if (p.techo) anim = t - p.tTecho < C.sube_s ? "escudos" : "tortuga";
    else {
      const tl = (t - v.lanza) * fps - fila * C.fila_retraso, tg = (t - p.golpe[j]) * fps;
      const ts = T.tiro ? (t - v.salva) * fps - p.sorteo[j] * C.salva_retraso : -1;
      if (T.arrojadiza && tl >= 0 && tl < fichaDe(p, fichas, "lanzar").n) { anim = "lanzar"; k = Math.floor(tl); }
      else if (T.arrojadiza && tl < 0 && tl > -(fila * C.fila_retraso + 1)) anim = "quieto_p";
      else if (T.golpe && tg >= 0 && tg < fichaDe(p, fichas, T.golpe).n) { anim = T.golpe; k = Math.floor(tg); }
      else if (T.tiro && ts >= 0 && ts < fichaDe(p, fichas, T.tiro).n) { anim = T.tiro; k = Math.floor(ts); }
      else if (T.tiro && u.tirando) { anim = T.tiro; k = Math.floor(reloj * C.carga_ritmo) % Math.max(1, fichaDe(p, fichas, T.tiro).n - C.carga_sin); }
      else if (p.puntas && fila === 0) anim = "puntas";
      else if (u.combate) { if (fila > 0) oy = -C.empuje.m * Math.max(0, Math.sin(reloj * C.empuje.ritmo + j * 1.7)); }
      else if (u.escudos) anim = "escudos";
      else if (v.mueve) anim = u.corriendo ? (pilum ? "cargar_p" : "cargar") : pilum ? "andar_p" : "andar";
      else {
        if (pilum) anim = "quieto_p";
        const dt = t - p.tPara, I = C.inercia;
        if (dt < I.tau * 6) oy = -I.m * Math.exp(-dt / I.tau) * Math.sin(dt * I.omega);
      }
    }
    const tr = t - p.recibe[j], S = C.sacudida;
    if (tr >= 0 && tr < S.s && !p.techo && !u.rota && !vence) { anim = "recibir"; k = Math.min(1, Math.floor(tr * fps)); oy += S.m * (1 - tr / S.s); }
    ox += C.vaiven_m * p.s * Math.sin(reloj * 0.31 + j * 2.1); oy += C.vaiven_m * p.s * Math.cos(reloj * 0.23 + j * 1.3);
    const f = fichaDe(p, fichas, anim);
    sale.f = f; sale.k = k >= 0 ? Math.min(k, f.n - 1) : ((Math.floor(reloj) % f.n) + f.n) % f.n; sale.ox = ox; sale.oy = oy;
  }

  function figuras(g, lente, z, unidades, t, vence) {
    for (const u of unidades) {
      const v = E.vista(u), p = v.peana;
      if (!p || !p.viva || p.lejos) continue;
      const hoja = hojaPara(lente.k * p.s), img = hoja.lienzo, so = hoja.sombra, fichas = hoja.fichas[p.tipo], s = p.s;
      const gana = vence(p.bando), heridos = v.heridos ? Math.min(p.n - 1, Math.ceil((v.heridos.size * p.total) / E.info(u.id).n)) : 0;
      for (let pasada = 0; pasada < 2; pasada++) for (let j = p.n - 1; j >= 0; j--) {   // primero las sombras; luego, de la cola al frente
        const a = p.wa[j];
        enPieza(g, lente, p.wx[j], p.wy[j], a);
        if (!pasada) {
          const [ox, oy] = sombraEn(a, z);
          g.drawImage(img, so.x, so.y, so.w, so.h, ox * B.sombra_figura + so.mx * s, oy * B.sombra_figura + so.my * s, so.mw * s, so.mh * s);
          continue;
        }
        animar(u, v, p, j, fichas[p.variante[j]], t, gana);
        const f = sale.f.luces[0][sale.k];
        g.drawImage(img, f.x, f.y, f.w, f.h, sale.ox + f.mx * s, sale.oy + f.my * s, f.mw * s, f.mh * s);
        if (j < heridos) { const d = hoja.venda; g.drawImage(img, d.x, d.y, d.w, d.h, sale.ox + d.mx * s, sale.oy + d.my * s, d.mw * s, d.mh * s); }
      }
    }
  }

  // Los caídos. `enSuelo`: los que ya descansan (van bajo las peanas, apagados, y se desvanecen a medias);
  // si no, los que están cayendo ahora mismo (encima de todo, yendo de su sitio al suelo).
  function dibujarCaidos(g, lente, t, enSuelo) {
    const K = C.caido, fps = C.anim_fps, ancho = g.canvas.width, alto = g.canvas.height;
    for (let i = caidos.length - 1; i >= 0; i--) {
      const c = caidos[i], hoja = hojaPara(lente.k * c.s), f = hoja.fichas[c.tipo][c.v].caer, k = Math.floor((t - c.t0) * fps), borde = 3 * c.s * lente.k;
      if (k < 0) { caidos.splice(i, 1); continue; }
      const levanta = c.herido ? t - c.t0 - f.n / fps - K.herido.levanta_s : -1;
      if (levanta >= 0) {                                 // el herido: se levanta, vendado, y se va cojeando
        if (enSuelo) continue;
        if (!herido(g, lente, c, hoja, f, levanta, ancho, alto, borde)) caidos.splice(i, 1);
        continue;
      }
      if ((k >= f.n) !== enSuelo) continue;
      const q = enSuelo ? 1 : (t - c.t0) * fps / f.n, x = c.x0 + (c.x - c.x0) * q, y = c.y0 + (c.y - c.y0) * q;
      const px = lente.tx + x * lente.k, py = lente.ty - y * lente.k;
      if (px < -borde || py < -borde || px > ancho + borde || py > alto + borde) continue;
      const celda = f.luces[0][Math.min(k, f.n - 1)], viejo = t - c.t0 - f.n / fps - K.espera_s;
      g.globalAlpha = !enSuelo ? 1 : viejo <= 0 ? K.alfa : K.alfa + (K.alfa_final - K.alfa) * Math.min(1, viejo / K.funde_s);
      enPieza(g, lente, x, y, c.giro);
      g.drawImage(hoja.lienzo, celda.x, celda.y, celda.w, celda.h, celda.mx * c.s, celda.my * c.s, celda.mw * c.s, celda.mh * c.s);
    }
    g.globalAlpha = 1;
  }

  // El herido ya en el suelo `dt` s después de su espera: se incorpora (la caída al revés) y se retira
  // cojeando hacia la cola de su tropa mientras se desvanece. Devuelve false cuando ya no se ve.
  function herido(g, lente, c, hoja, f, dt, ancho, alto, borde) {
    const H = C.caido.herido, fps = C.anim_fps, sube = f.n / fps;
    if (dt > sube + H.retira_s) return false;
    const fichas = hoja.fichas[c.tipo][c.v], anda = Math.max(0, dt - sube) / H.retira_s;
    const x = c.x + Math.sin(c.rumbo) * H.retira_m * anda, y = c.y + Math.cos(c.rumbo) * H.retira_m * anda;
    const px = lente.tx + x * lente.k, py = lente.ty - y * lente.k;
    if (px < -borde || py < -borde || px > ancho + borde || py > alto + borde) return true;
    const cojea = fichaDe({ tipo: c.tipo }, fichas, "cojear");
    const celda = dt < sube ? f.luces[0][Math.max(0, f.n - 1 - Math.floor(dt * fps))] : cojea.luces[0][Math.floor(dt * fps * H.ritmo) % cojea.n];
    g.globalAlpha = H.alfa * (1 - Math.max(0, (anda - H.funde_desde) / (1 - H.funde_desde)));
    enPieza(g, lente, x, y, dt < sube ? c.giro : c.rumbo);
    g.drawImage(hoja.lienzo, celda.x, celda.y, celda.w, celda.h, celda.mx * c.s, celda.my * c.s, celda.mw * c.s, celda.mh * c.s);
    if (dt >= sube) { const d = hoja.venda; g.drawImage(hoja.lienzo, d.x, d.y, d.w, d.h, d.mx * c.s, d.my * c.s, d.mw * c.s, d.mh * c.s); }
    g.globalAlpha = 1;
    return true;
  }

  // ---- tocar y elegir: el área de la tropa es su peana -------------------------------------------
  // Distancia de (x, y) al centro de la pieza que lo contiene (con su holgura), o -1 si cae fuera de todas
  function dentro(u, x, y, holgura) {
    const p = E.vista(u).peana;
    if (!p || !p.viva) return -1;
    const dx = x - p.cx, dy = y - p.cy, c = Math.cos(p.a), s = Math.sin(p.a), lx = dx * c - dy * s, ly = -(dx * s + dy * c);
    let mejor = -1;
    for (const pz of p.piezas) {
      const d = Math.hypot(lx - pz.cx, ly - pz.cy), k = d > holgura ? (d - holgura) / d : 0, qx = pz.cx + (lx - pz.cx) * k, qy = pz.cy + (ly - pz.cy) * k;
      let cae = false;                                    // el punto, acercado al centro lo que da la holgura, ¿cae en el polígono?
      for (let i = 0, j = pz.n - 1; i < pz.n; j = i++) if ((pz.y[i] > qy) !== (pz.y[j] > qy) && qx < ((pz.x[j] - pz.x[i]) * (qy - pz.y[i])) / (pz.y[j] - pz.y[i]) + pz.x[i]) cae = !cae;
      if (cae && (mejor < 0 || d < mejor)) mejor = d;
    }
    return mejor;
  }
  // El contorno de la tropa elegida (g en metros del mundo, y hacia arriba): el de cada trozo, o uno solo
  // para toda la columna. Devuelve el centro de su frente y hacia dónde mira.
  function contorno(g, u, holgura) {
    const p = E.vista(u).peana;
    if (!p || !p.viva || !p.piezas.length) return null;
    const c = Math.cos(p.a), s = Math.sin(p.a), mundo = (x, y) => [p.cx + x * c - y * s, p.cy - x * s - y * c];
    const traza = (pts) => { g.beginPath(); pts.forEach(([x, y], i) => { const [wx, wy] = mundo(x, y); if (i) g.lineTo(wx, wy); else g.moveTo(wx, wy); }); g.closePath(); g.stroke(); };
    const holgada = (pz, i) => { const dx = pz.x[i] - pz.cx, dy = pz.y[i] - pz.cy, d = Math.hypot(dx, dy) || 1; return [pz.x[i] + (dx / d) * holgura, pz.y[i] + (dy / d) * holgura]; };
    if (p.piezas[0].tipo === "c") {                       // la columna: un lado de cabeza a cola y el otro de vuelta
      const ida = [], vuelta = [];
      for (const pz of p.piezas) { for (const i of [0, 1, 2]) ida.push(holgada(pz, i)); for (const i of [5, 4, 3]) vuelta.push(holgada(pz, i)); }
      traza([...ida, ...vuelta.reverse()]);
    } else for (const pz of p.piezas) traza(Array.from({ length: pz.n }, (_, i) => holgada(pz, i)));
    const pz = p.piezas[0].tipo === "c" ? p.piezas[0] : p.piezas.reduce((a, b) => (b.peso > a.peso ? b : a));
    let fx = 0, fy = 0;
    if (pz.fr.length) { for (const i of pz.fr) { fx += pz.x[i] / pz.fr.length; fy += pz.y[i] / pz.fr.length; } fx -= pz.hx * holgura; fy -= pz.hy * holgura; }
    else { fx = p.piezas.reduce((a, q) => a + q.cx, 0) / p.piezas.length; fy = Math.min(...p.piezas.map((q) => q.cy)) - C.dispersa.disco * C.dispersa.escala - holgura; }
    const a = p.a + pz.da;
    return [...mundo(fx, fy), Math.sin(a), Math.cos(a)];
  }

  // El retrato de la ficha: una figura de la tropa en reposo, tan grande como quepa en el lienzo.
  // `ficha` es la de la tropa (tipo y clase). Devuelve si lo ha pintado.
  function retrato(lienzo, ficha) {
    const hoja = hojas[hojas.length - 1], tipo = tipoDe(ficha), fichas = hoja && hoja.fichas[tipo];
    if (!fichas) return false;
    const f = fichaDe({ tipo }, fichas[0], "quieto_a").luces[0][0], g = lienzo.getContext("2d");
    const k = Math.min(lienzo.width / f.w, lienzo.height / f.h);
    g.clearRect(0, 0, lienzo.width, lienzo.height);
    g.drawImage(hoja.lienzo, f.x, f.y, f.w, f.h, (lienzo.width - f.w * k) / 2, (lienzo.height - f.h * k) / 2, f.w * k, f.h * k);
    return true;
  }

  return { cargar, preparar, colocar, bases, figuras, caidos: dibujarCaidos, golpe, baja, choque, dentro, contorno, retrato, lista: () => hojas.length > 0, de: (u) => E.vista(u).peana, hojas: () => hojas, olvidar: () => { hojas = []; caidos = []; } };
})();
