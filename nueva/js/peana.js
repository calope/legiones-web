// Estilo «peana»: la tropa es una pieza, como un soldado de plomo. Una peana pintada del color del
// bando con el ancho, el fondo y el rumbo que tienen de verdad sus soldados (sale de sus posiciones
// en la lógica) y, encima, unas pocas figuras grandes a tinta y acuarela (js/plomo.js). La fuerza es
// el número de figuras: se pierde una, desde atrás, por cada parte de bajas, y queda tumbada detrás.
//
//   bloque    una peana con las figuras en filas (línea, masa, tortuga, escuadrón…)
//   columna   peanas pequeñas en fila que siguen a la columna real (hilera: el vado)
//   dispersa  un disco por figura, repartidos por donde anda la tropa; de lejos, una peana común
//   rota      la peana partida en dos mitades torcidas y las figuras huyendo
//
// Se dibuja en pasadas para que ninguna peana tape a las figuras de otra: caídos, peanas, figuras.
// Todas las cifras llegan de `dibujo.peana` y `dibujo.plomo` (config/mando.yaml).
"use strict";

const Peana = (() => {
  const PI = Math.PI, R3 = Math.sqrt(3);
  const entre = (v, a, b) => (v < a ? a : v > b ? b : v);
  const NORMAL = [[0, -1], [1, 0], [0, 1], [-1, 0]];      // frente, derecha, cola, izquierda (m de la tropa: y hacia la cola)
  let C = null, B = null, BARRA = null, E = null, PL = null;        // dibujo.peana, su base, la barra de fuerza y lo que presta mando.js
  let hojas = [], texturas = null, cargando = null;
  let caidos = [];                                       // {x0, y0, x, y, giro, f, s, t0}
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
    C = DB.peana; B = C.base; PL = DB.plomo; BARRA = DB.figuras.bloque.barra; E = entorno;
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
      cx: u.pos[0], cy: u.pos[1], a: 0, sol: [0, 0, 0, 0], obj: [0, 0, 0, 0], rec: [0, 0, 0, 0], ext: null,
      wx: new Float32Array(n), wy: new Float32Array(n), wa: new Float32Array(n), fila: new Uint8Array(n),
      dx: new Float32Array(n), dy: new Float32Array(n), discos: 0, tramos: [],
      golpe: new Float32Array(n).fill(-99), recibe: new Float32Array(n).fill(-99),
      fase: [], ritmo: [], reposo: [], variante: [], sorteo: [],
      techo: false, tTecho: -99, tRota: -99, mueve: false, tPara: -99, puntas: false, piezas: [], caras: {},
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

  function pieza(p, k) { return p.piezas[k] || (p.piezas[k] = { cx: 0, cy: 0, a: 0, x0: 0, y0: 0, w: 0, h: 0, disco: 0, clave: "", frente: false, barra: false, alfa: 1 }); }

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
      [p.cx, p.cy] = medir(v.figs, 0, v.figs.length, p.a, p.sol);
      v.cx = p.cx; v.cy = p.cy;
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
    // 3) la peana se acerca a su medida y las figuras toman su sitio
    for (const u of unidades) {
      const v = E.vista(u), p = v.peana;
      if (!p.viva) continue;
      const i = E.info(u.id);
      if (!p.ext) p.ext = p.obj.slice();
      else if (p.modo !== "rota") for (let k = 0; k < 4; k++) p.ext[k] += (Math.min(p.obj[k], p.rec[k]) - p.ext[k]) * C.suaviza;
      const n = u.hombres > 0 ? entre(Math.ceil((p.total * u.hombres) / i.n), 1, p.total) : 0, antes = p.n;
      p.n = n;
      switch (p.modo) {
        case "columna": enColumna(u, v, p); break;
        case "dispersa": enDiscos(u, v, p, z); break;
        case "rota": enBloque(u, p, Math.min(1, (t - p.tRota) / C.rota.s)); break;
        default: enBloque(u, p, 0);
      }
      p.lejos = z * p.s < C.figura_px;
      v.nivel = p.lejos ? "lejos" : "cerca"; v.suelta = false;
      for (let j = n; j < antes; j++) cae(u, p, j, t);
    }
  }

  function escalaDe(p, w, h, columnas, filas) {
    const T = p.T, s = entre(C.llena * Math.min(w / (columnas * T.ancho_m), h / (filas * T.fondo_m)), C.escala[0], C.escala[1]);
    p.s = p.s ? p.s + (s - p.s) * C.suaviza : s;
  }

  function enBloque(u, p, roto) {
    const T = p.T, e = p.ext, x0 = -e[3], y0 = -e[0], w = e[3] + e[1], h = e[0] + e[2], n = p.n;
    const R = C.rota, cabe = (cols) => Math.min(w / (Math.min(cols, Math.max(1, n)) * T.ancho_m), h / (Math.max(1, Math.ceil(n / cols)) * T.fondo_m));
    let porFila = Math.ceil(p.total / T.filas);          // lo suyo son `filas`; si la peana sale alargada, las columnas en que quepan más grandes
    for (let cols = 1; cols <= p.total; cols++) if (cabe(cols) > cabe(porFila) * C.recoloca) porFila = cols;
    const filas = Math.max(1, Math.ceil(n / porFila));
    escalaDe(p, w, h, Math.min(porFila, Math.max(1, n)), filas);
    for (let j = 0; j < n; j++) {
      const fila = Math.floor(j / porFila), enFila = Math.min(porFila, n - fila * porFila), [ra, rb] = azar(u.id * 131 + j, 71);
      const suelto = T.desorden + roto * R.desorden;
      const lx = x0 + (w * ((j % porFila) + 0.5)) / enFila + ra * suelto * (w / porFila);
      const ly = y0 + (h * (fila + 0.5)) / filas + C.dentro * p.s * (1 - (fila + 0.5) / filas) * (1 - roto) + rb * suelto * (h / filas);
      const [dx, dy] = aMundo(p, p.a, lx, ly);
      p.wx[j] = p.cx + dx; p.wy[j] = p.cy + dy; p.wa[j] = p.a; p.fila[j] = fila;
    }
    if (!roto) {
      p.piezas.length = 1;
      Object.assign(pieza(p, 0), { cx: p.cx, cy: p.cy, a: p.a, x0, y0, w, h, disco: 0, clave: "b", frente: true, barra: true, alfa: 1 });
      return;
    }
    p.piezas.length = 2;                                  // rota: cada mitad por su lado
    [-1, 1].forEach((lado, k) => {
      const lx = (x0 + w / 2) + lado * (w / 4 + R.abre_m * roto), ly = y0 + h / 2 + lado * R.abre_m * roto, [dx, dy] = aMundo(p, p.a, lx, ly);
      Object.assign(pieza(p, k), { cx: p.cx + dx, cy: p.cy + dy, a: p.a + lado * R.giro * roto, x0: -w / 4, y0: -h / 2, w: w / 2, h, disco: 0, clave: "r" + k, frente: true, barra: false, alfa: R.alfa });
    });
  }

  // La columna: los soldados, de la cabeza a la cola, en tantos tramos como peanas; cada peana mira al tramo de delante
  function enColumna(u, v, p) {
    const T = p.T, K = C.columna, n = p.n, tramos = Math.max(1, Math.ceil(n / K.por_pieza));
    const figs = v.figs.slice().sort((a, b) => a.fila - b.fila || a.id - b.id), total = figs.length, med = [0, 0, 0, 0];
    const centros = [];
    for (let k = 0; k < tramos; k++) {
      const desde = Math.floor((k * total) / tramos), hasta = Math.max(desde + 1, Math.floor(((k + 1) * total) / tramos));
      centros.push([desde, Math.min(hasta, total), ...medir(figs, desde, Math.min(hasta, total), p.a, med)]);
    }
    p.piezas.length = tramos; p.tramos.length = tramos;
    let j = 0, escala = Infinity;
    for (let k = 0; k < tramos; k++) {
      const [desde, hasta, cx, cy] = centros[k], del = centros[Math.max(0, k - 1)], det = centros[Math.min(tramos - 1, k + 1)];
      const ax = del[2] - det[2], ay = del[3] - det[3], a = Math.hypot(ax, ay) > 0.01 ? Math.atan2(ax, ay) : p.a;
      medir(figs, desde, hasta, a, med);
      // a lo ancho lleva margen; a lo largo, lo justo: los tramos se tocan sin montarse
      const obj = [Math.max(C.minimo_m[0] / 2, med[1] + C.margen_m * K.margen), Math.max(C.minimo_m[1] / 2, med[0] + K.hueco_m)];
      const tr = p.tramos[k] || (p.tramos[k] = { w: obj[0], h: obj[1] });
      tr.w += (obj[0] - tr.w) * C.suaviza; tr.h += (obj[1] - tr.h) * C.suaviza;
      const w = 2 * tr.w, h = 2 * tr.h, aqui = Math.min(K.por_pieza, n - j);
      Object.assign(pieza(p, k), { cx, cy, a, x0: -tr.w, y0: -tr.h, w, h, disco: 0, clave: "c" + k, frente: true, barra: k === tramos - 1, alfa: 1 });
      let mejor = 1, sm = 0;                              // las figuras del tramo, en las columnas en que quepan más grandes
      for (let cols = 1; cols <= aqui; cols++) { const s = Math.min(w / (cols * T.ancho_m), h / (Math.ceil(aqui / cols) * T.fondo_m)); if (s > sm) { sm = s; mejor = cols; } }
      escala = Math.min(escala, sm);
      const filas = Math.ceil(aqui / mejor);
      for (let q = 0; q < aqui; q++, j++) {
        const fila = Math.floor(q / mejor), enFila = Math.min(mejor, aqui - fila * mejor);
        const [dx, dy] = aMundo(p, a, -tr.w + (w * ((q % mejor) + 0.5)) / enFila, -tr.h + (h * (fila + 0.5)) / filas);
        p.wx[j] = cx + dx; p.wy[j] = cy + dy; p.wa[j] = a; p.fila[j] = k + fila;
      }
    }
    const s = entre(C.llena * escala, C.escala[0], C.escala[1]);
    p.s = p.s ? p.s + (s - p.s) * C.suaviza : s;
  }

  // Orden abierto: los soldados, de izquierda a derecha, en tantos grupos como figuras; cada una en su disco
  function enDiscos(u, v, p, z) {
    const K = C.dispersa, n = p.n, c = Math.cos(p.a), s = Math.sin(p.a);
    for (const fig of v.figs) { const dx = fig.x - p.cx, dy = fig.y - p.cy; fig.lx = dx * c - dy * s; fig.ly = -(dx * s + dy * c); }
    const figs = v.figs.slice().sort((a, b) => a.lx - b.lx), total = figs.length;
    p.s = K.escala;
    for (let j = 0; j < n; j++) {
      const desde = Math.floor((j * total) / n), hasta = Math.max(desde + 1, Math.floor(((j + 1) * total) / n));
      let lx = 0, ly = 0, cuantos = 0;
      for (let k = desde; k < Math.min(hasta, total); k++) { lx += figs[k].lx; ly += figs[k].ly; cuantos++; }
      if (cuantos) { lx /= cuantos; ly /= cuantos; }
      if (j >= p.discos) { p.dx[j] = lx; p.dy[j] = ly; }
      else { p.dx[j] += (lx - p.dx[j]) * C.suaviza; p.dy[j] += (ly - p.dy[j]) * C.suaviza; }
      const [dx, dy] = aMundo(p, p.a, p.dx[j], p.dy[j]);
      p.wx[j] = p.cx + dx; p.wy[j] = p.cy + dy; p.wa[j] = p.a; p.fila[j] = 0;
    }
    p.discos = n;
    if (z * p.s < C.figura_px) {                          // de lejos, una peana pequeña común
      const e = p.ext, k = K.lejos;
      p.piezas.length = 1;
      Object.assign(pieza(p, 0), { cx: p.cx, cy: p.cy, a: p.a, x0: -e[3] * k, y0: -e[0] * k, w: (e[3] + e[1]) * k, h: (e[0] + e[2]) * k, disco: 0, clave: "b", frente: true, barra: false, alfa: u.rota ? C.rota.alfa : 1 });
      return;
    }
    p.piezas.length = n;
    const r = K.disco * p.s;
    for (let j = 0; j < n; j++) Object.assign(pieza(p, j), { cx: p.wx[j], cy: p.wy[j], a: p.a, x0: -r, y0: -r, w: 2 * r, h: 2 * r, disco: r, clave: "d", frente: false, barra: false, alfa: u.rota ? C.rota.alfa : 1 });
  }

  // La figura que se pierde cae donde estaba y queda tumbada detrás de la peana, apartada de la línea
  function cae(u, p, j, t) {
    const K = C.caido, [ra, rb] = azar(u.id * 53 + j, Math.floor(t * 10));
    let x = p.wx[j], y = p.wy[j];
    if (p.modo === "bloque" && p.ext) {
      const atras = K.detras_m[0] + ((rb + 1) / 2) * (K.detras_m[1] - K.detras_m[0]);
      const [dx, dy] = aMundo(p, p.a, ra * (p.ext[1] + p.ext[3]) * 0.45, p.ext[2] + atras + p.s * 0.5);
      x = p.cx + dx; y = p.cy + dy;
    } else if (p.modo !== "rota") { x += ra * K.detras_m[1]; y += rb * K.detras_m[1]; }
    caidos.push({ x0: p.wx[j], y0: p.wy[j], x, y, giro: p.wa[j] + (ra * K.giro * PI) / 180, v: p.variante[j], tipo: p.tipo, s: p.s, t0: t });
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
  function baja(u, x, y, t) {                            // cae un soldado: la figura más cercana se sacude
    const p = E.vista(u).peana;
    if (!p || p.n < 1) return;
    const [j] = masCerca(p, x, y, false);
    if (j >= 0 && t - p.recibe[j] > C.sacudida.s) p.recibe[j] = t;
  }

  // ---- la cara pintada de una peana: se guarda en su lienzo y se rehace solo si cambia de medida o gira ----
  function cara(p, pz) {
    const paso = B.redondeo_m, wr = pz.disco ? pz.w : Math.max(paso, Math.round(pz.w / paso) * paso), hr = pz.disco ? pz.h : Math.max(paso, Math.round(pz.h / paso) * paso);
    const giro = Math.round((pz.a * 180) / PI / B.gira_grados), firma = `${wr}|${hr}|${giro}`;
    let k = p.caras[pz.clave];
    if (k && k.firma === firma) return k;
    if (!k) k = p.caras[pz.clave] = { lienzo: document.createElement("canvas") };
    const sem = pz.clave.charCodeAt(0) * 31 + pz.clave.length, pts = [];
    if (pz.disco) {
      for (let i = 0; i < B.disco_puntos; i++) { const a = (i / B.disco_puntos) * 2 * PI, r = pz.disco * (1 + azar(sem + i, 91)[0] * 0.07); pts.push([Math.cos(a) * r, Math.sin(a) * r]); }
    } else {
      const esquinas = [[-wr / 2, -hr / 2], [wr / 2, -hr / 2], [wr / 2, hr / 2], [-wr / 2, hr / 2]];
      esquinas.forEach(([ax, ay], i) => {
        const [bx, by] = esquinas[(i + 1) % 4], n = Math.max(1, Math.round(Math.hypot(bx - ax, by - ay) / B.tramo_m));
        for (let j = 0; j < n; j++) { const [r1, r2] = azar(sem * 77 + i * 13 + j, p.total + wr * 3), q = j / n; pts.push([ax + (bx - ax) * q + r1 * B.tiembla_m, ay + (by - ay) * q + r2 * B.tiembla_m]); }
      });
    }
    const q = B.px_por_m, m = B.tinta_m * 2, x0 = -wr / 2 - m, y0 = -hr / 2 - m, x1 = wr / 2 + m, y1 = hr / 2 + m, c = k.lienzo;
    c.width = Math.ceil((x1 - x0) * q); c.height = Math.ceil((y1 - y0) * q);
    const g = c.getContext("2d");
    const camino = (dx, dy, lista = pts) => { g.beginPath(); lista.forEach(([x, y], i) => (i ? g.lineTo(x + dx, y + dy) : g.moveTo(x + dx, y + dy))); g.closePath(); };
    g.setTransform(q, 0, 0, q, -x0 * q, -y0 * q);
    camino(0, 0); g.fillStyle = B.color[p.bando] || B.color.otro; g.fill();
    g.save(); g.clip();
    const papel = hojas[0].papel;                       // el grano del papel, el mismo de las figuras
    if (papel) {
      const patron = g.createPattern(papel, "repeat");
      patron.setTransform(new DOMMatrix().scale(1 / B.grano_px_m));
      g.globalCompositeOperation = "multiply"; g.fillStyle = patron; g.fillRect(x0, y0, x1 - x0, y1 - y0); g.globalCompositeOperation = "source-over";
    }
    const V = B.vetas;                                    // vetas de la madera
    g.strokeStyle = B.tinta; g.lineWidth = V.grosor_m; g.globalAlpha = V.alfa; g.lineCap = "round";
    for (let i = 0; i < V.n; i++) {
      const [a, b] = azar(sem * 53 + i, 9 + pts.length), y = y0 + ((i + 0.5 + a * 0.3) / V.n) * (y1 - y0), xa = x0 + (x1 - x0) * (0.1 + 0.2 * (b + 1)), xb = xa + (x1 - x0) * (0.3 + 0.15 * (a + 1));
      g.beginPath(); g.moveTo(xa, y); g.quadraticCurveTo((xa + xb) / 2, y + b * 0.15, xb, y + a * 0.1); g.stroke();
    }
    g.globalAlpha = B.centro.alfa; g.fillStyle = B.centro.color;       // más oscura bajo las figuras
    if (pz.disco) { g.beginPath(); g.arc(0, 0, pz.disco * B.centro.dentro, 0, 2 * PI); g.fill(); }
    else { const d = B.centro.borde_m; g.fillRect(-wr / 2 + d, -hr / 2 + d + (pz.frente ? B.frente_m : 0), wr - 2 * d, hr - 2 * d - (pz.frente ? B.frente_m : 0)); }
    if (pz.frente) { g.globalAlpha = B.frente_alfa; g.fillStyle = B.frente[p.bando] || B.frente.otro; g.fillRect(x0, -hr / 2 - 1, x1 - x0, B.frente_m + 1); }
    const rr = (giro * B.gira_grados * PI) / 180, [sx, sy] = B.sombra_px, largo = Math.hypot(sx, sy);
    const lx = (sx * Math.cos(rr) + sy * Math.sin(rr)) / largo, ly = (-sx * Math.sin(rr) + sy * Math.cos(rr)) / largo;   // hacia dónde cae la sombra
    g.lineCap = "butt";
    pts.forEach(([ax, ay], i) => {
      const [bx, by] = pts[(i + 1) % pts.length], ex = bx - ax, ey = by - ay, lado = Math.hypot(ex, ey) || 1;
      let nx = ey / lado, ny = -ex / lado;
      if (nx * (ax + bx) + ny * (ay + by) < 0) { nx = -nx; ny = -ny; }
      const d = nx * lx + ny * ly;
      if (Math.abs(d) < B.umbral) return;
      g.strokeStyle = d > 0 ? B.lavado : B.luz; g.globalAlpha = (d > 0 ? B.lavado_alfa : B.luz_alfa) * Math.abs(d); g.lineWidth = 2 * (d > 0 ? B.lavado_m : B.luz_m);
      g.beginPath(); g.moveTo(ax, ay); g.lineTo(bx, by); g.stroke();
    });
    g.restore(); g.globalAlpha = 1;
    camino(0, 0); g.strokeStyle = B.tinta; g.lineWidth = B.tinta_m; g.lineJoin = "round"; g.stroke();
    g.globalAlpha = B.repaso_alfa; g.lineWidth = B.repaso_m;           // el repaso de la pluma, algo corrido
    camino(0.03, -0.04, pts.map(([x, y], i) => { const [r1, r2] = azar(i, sem); return [x + r1 * B.tiembla_m * 0.6, y + r2 * B.tiembla_m * 0.6]; })); g.stroke();
    return Object.assign(k, { firma, wr, hr, m });
  }

  const enPieza = (g, lente, cx, cy, a, k = lente.k) => g.setTransform(k * Math.cos(a), k * Math.sin(a), -k * Math.sin(a), k * Math.cos(a), lente.tx + cx * lente.k, lente.ty - cy * lente.k);
  // hacia dónde cae la sombra (al sureste de la pantalla), en metros de una pieza de rumbo `a`
  const sombraEn = (a, z) => { const [sx, sy] = B.sombra_px; return [(sx * Math.cos(a) + sy * Math.sin(a)) / z, (-sx * Math.sin(a) + sy * Math.cos(a)) / z]; };

  function bases(g, lente, z, unidades) {
    for (const u of unidades) {
      const p = E.vista(u).peana;
      if (!p || !p.viva) continue;
      for (const pz of p.piezas) {
        const [ox, oy] = sombraEn(pz.a, z), k = cara(p, pz), fx = pz.w / k.wr, fy = pz.h / k.hr, mx = pz.x0 + pz.w / 2, my = pz.y0 + pz.h / 2, d = B.tiembla_m;
        enPieza(g, lente, pz.cx, pz.cy, pz.a);
        const forma = (dx, dy) => {
          g.beginPath();
          if (pz.disco) g.arc(mx + dx, my + dy, pz.disco, 0, 2 * PI); else g.rect(pz.x0 + d + dx, pz.y0 + d + dy, pz.w - 2 * d, pz.h - 2 * d);
          g.fill();
        };
        g.globalAlpha = pz.alfa * B.sombra_alfa; g.fillStyle = B.sombra; forma(ox * B.sombra_lejos, oy * B.sombra_lejos);
        g.globalAlpha = pz.alfa; g.fillStyle = B.canto_color; forma(ox * B.canto, oy * B.canto);
        g.drawImage(k.lienzo, mx - (k.wr / 2 + k.m) * fx, my - (k.hr / 2 + k.m) * fy, (k.wr + 2 * k.m) * fx, (k.hr + 2 * k.m) * fy);
        if (pz.barra && !p.lejos) {                       // la barra fina de fuerza, en el canto de atrás
          const R = C.barra, alto = Math.max(R.alto_m, R.min_px / z), bx = pz.x0 + R.hueco_m + d, bw = pz.w - 2 * (R.hueco_m + d), by = pz.y0 + pz.h - alto - R.hueco_m - d;
          const f = entre(u.hombres / E.info(u.id).n, 0, 1);
          g.fillStyle = BARRA.fondo; g.fillRect(bx, by, bw, alto);
          g.fillStyle = BARRA.colores[f < BARRA.cortes[0] ? 0 : f < BARRA.cortes[1] ? 1 : 2]; g.fillRect(bx, by, bw * f, alto);
        }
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

  // ---- tocar y elegir: el área de la tropa es su peana -------------------------------------------
  // Distancia de (x, y) al centro de la pieza que lo contiene (con su holgura), o -1 si cae fuera de todas
  function dentro(u, x, y, holgura) {
    const p = E.vista(u).peana;
    if (!p || !p.viva) return -1;
    let mejor = -1;
    for (const pz of p.piezas) {
      const dx = x - pz.cx, dy = y - pz.cy, c = Math.cos(pz.a), s = Math.sin(pz.a), lx = dx * c - dy * s, ly = -(dx * s + dy * c);
      const mx = pz.x0 + pz.w / 2, my = pz.y0 + pz.h / 2, d = Math.hypot(lx - mx, ly - my);
      const cae = pz.disco ? d <= pz.disco + holgura : lx >= pz.x0 - holgura && lx <= pz.x0 + pz.w + holgura && ly >= pz.y0 - holgura && ly <= pz.y0 + pz.h + holgura;
      if (cae && (mejor < 0 || d < mejor)) mejor = d;
    }
    return mejor;
  }
  // El contorno de la tropa elegida (g en metros del mundo, y hacia arriba). Devuelve el centro de su frente.
  function contorno(g, u, holgura) {
    const p = E.vista(u).peana;
    if (!p || !p.viva || !p.piezas.length) return null;
    for (const pz of p.piezas) {
      g.beginPath();
      if (pz.disco) g.arc(pz.cx, pz.cy, pz.disco + holgura, 0, 2 * PI);
      else {
        const x0 = pz.x0 - holgura, y0 = pz.y0 - holgura, x1 = pz.x0 + pz.w + holgura, y1 = pz.y0 + pz.h + holgura;
        [[x0, y0], [x1, y0], [x1, y1], [x0, y1]].forEach(([lx, ly], i) => { const [dx, dy] = aMundo(p, pz.a, lx, ly); if (i) g.lineTo(pz.cx + dx, pz.cy + dy); else g.moveTo(pz.cx + dx, pz.cy + dy); });
        g.closePath();
      }
      g.stroke();
    }
    const pz = p.piezas[0], [dx, dy] = p.piezas.length > 2 || pz.disco ? aMundo(p, p.a, 0, -p.ext[0] - holgura) : aMundo(p, pz.a, pz.x0 + pz.w / 2, pz.y0 - holgura);
    const de = p.piezas.length > 2 || pz.disco ? [p.cx, p.cy, p.a] : [pz.cx, pz.cy, pz.a];
    return [de[0] + dx, de[1] + dy, Math.sin(de[2]), Math.cos(de[2])];
  }

  return { cargar, preparar, colocar, bases, figuras, caidos: dibujarCaidos, golpe, baja, dentro, contorno, lista: () => hojas.length > 0, hojas: () => hojas, olvidar: () => { hojas = []; caidos = []; } };
})();
