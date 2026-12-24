// Las tropas como figuras: cada cuadro de cada bucle (quieto, andar, cargar, golpear, lanzar, techo,
// huir, tirar…) se pinta con código una sola vez, al empezar la misión, en una hoja; luego dibujar un
// soldado es un drawImage. Hay dos hojas: la de cerca (figuras animadas) y la de media distancia
// (figuras fijas, algo más grandes y sin lo que a ese tamaño solo ensucia). Las figuras se ven desde
// arriba y miran hacia arriba; quien las dibuja las gira con el rumbo de la tropa.
//
// Todo lo que se pinta (tamaños, colores, cuadros, qué lleva cada tipo) llega de `dibujo.figuras`
// (config/mando.yaml). Unidades al pintar: metros, con la y hacia delante.
"use strict";

const Figuras = (() => {
  const PI = Math.PI, DOS_PI = 2 * PI;
  let F = null;                                         // dibujo.figuras

  function trazo(g, x0, y0, x1, y1, color, grosor, borde) {
    g.lineCap = "round";
    g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1);
    if (borde) { g.strokeStyle = F.borde_color; g.lineWidth = grosor + 2 * borde; g.stroke(); }
    g.strokeStyle = color; g.lineWidth = grosor; g.stroke();
  }
  function elipse(g, x, y, rx, ry, color, borde, giro = 0) {
    g.beginPath(); g.ellipse(x, y, rx, ry, giro, 0, DOS_PI);
    g.fillStyle = color; g.fill();
    if (borde) { g.strokeStyle = F.borde_color; g.lineWidth = borde; g.stroke(); }
  }
  function mezcla(a, b, t) {
    const n = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
    const [x, y] = [n(a), n(b)];
    return "#" + x.map((v, i) => Math.round(v + (y[i] - v) * t).toString(16).padStart(2, "0")).join("");
  }

  // La postura de un cuadro: dónde van cuerpo, pies, escudo y arma
  function postura(nombre, k, n) {
    const s = Math.sin((k / n) * DOS_PI), c = Math.cos((k / n) * DOS_PI);
    const p = { dx: 0, dy: 0, giro: 0, pieI: 0, pieD: 0, esc: { dx: 0, dy: 0, giro: 0, ver: true, techo: false },
                arma: 0, arma_ver: true, honda: null, tensa: 0, flecha: true, brazos: 0, suelta: false };
    switch (nombre) {
      case "quieto": p.dy = 0.015 * s; p.honda = [0.1, -0.36]; break;
      case "andar": p.pieI = 0.17 * s; p.pieD = -0.17 * s; p.dx = 0.02 * s; p.esc.dy = 0.03 * c; p.arma = 0.04 * s; p.honda = [0.08 + 0.04 * s, -0.36]; break;
      case "cargar": p.pieI = 0.3 * s; p.pieD = -0.3 * s; p.dy = 0.1; p.giro = 0.08 * s; p.esc.giro = 0.2 * s; p.esc.dy = 0.08; p.arma = 0.3 + 0.08 * c; p.honda = [0.1 * s, -0.34]; break;
      case "golpear": { const a = F.golpe[k]; p.arma = a; p.dy = Math.max(0, a) * 0.3; p.giro = -a * 0.3; p.esc.dx = -0.05; p.pieD = a * 0.35; p.pieI = -a * 0.2; break; }
      case "lanzar": p.arma = F.tiro.arma[k]; p.giro = F.tiro.giro[k]; p.arma_ver = k < F.tiro.suelta; p.dy = F.tiro.giro[k] * 0.25; p.pieI = 0.12; p.pieD = -0.1; p.brazos = k >= F.tiro.suelta ? 1 : 0; break;
      case "puntas": p.arma = F.puntas_avance; p.pieI = 0.14; p.pieD = -0.12; p.esc.dy = 0.04; break;
      case "techo": p.esc.techo = true; p.dy = 0.012 * s; p.dx = 0.012 * c; break;
      case "huir": p.pieI = 0.3 * s; p.pieD = -0.3 * s; p.dy = 0.1; p.giro = 0.16 * s; p.esc.ver = false; p.arma_ver = false; p.brazos = s; break;
      case "honda": {
        const r = F.armas.honda.radio, a = (k / (n - 1)) * DOS_PI;
        p.honda = k < n - 1 ? [r * Math.cos(a), r * Math.sin(a)] : [0, r * 1.25];
        p.giro = k < n - 1 ? 0.12 * Math.sin(a) : 0.25; p.suelta = k === n - 1; p.pieI = 0.1; p.pieD = -0.1;
        break;
      }
      case "arco": p.tensa = F.armas.arco.tensa[k]; p.flecha = k < F.armas.arco.flecha_hasta; p.giro = -0.3 * p.tensa; p.pieI = 0.12; p.pieD = -0.1; break;
    }
    return p;
  }

  function pintarArma(g, arma, x, y, b) {
    const a = F.armas[arma];
    switch (arma) {
      case "pilum":
        trazo(g, x, y + a.asta[0], x, y + a.asta[1], a.madera, a.grosor, b * 0.7);
        trazo(g, x, y + a.asta[1], x, y + a.asta[1] + a.hierro, a.metal, a.grosor * 0.6, b * 0.6);
        break;
      case "espada":
        trazo(g, x, y + a.hoja[0], x, y + a.hoja[1], a.metal, a.grosor, b);
        break;
      case "lanza":
        trazo(g, x, y + a.asta[0], x, y + a.asta[1], a.madera, a.grosor, b * 0.7);
        trazo(g, x, y + a.asta[1], x, y + a.asta[1] + a.hierro, a.metal, a.grosor * 1.5, b * 0.7);
        break;
    }
  }

  function caminoEscudo(g, e, w, h) {
    const r = Math.min(w, h) / 2 * e.redondo;
    g.beginPath();
    if (e.redondo >= 1) g.ellipse(0, 0, w / 2, h / 2, 0, 0, DOS_PI); else g.roundRect(-w / 2, -h / 2, w, h, r);
  }
  function pintarEscudo(g, pal, b, techo) {
    const e = F.escudos[pal.forma];
    const [w, h] = techo ? e.techo : [e.ancho, e.fondo];
    caminoEscudo(g, techo ? { redondo: e.redondo >= 1 ? 1 : 0.16 } : e, w, h);
    g.fillStyle = pal.escudo; g.fill();
    if (pal.raya) {
      g.save(); g.clip();
      g.fillStyle = pal.raya; g.fillRect(-w * 0.09, -h, w * 0.18, 2 * h);
      g.restore();
      caminoEscudo(g, techo ? { redondo: e.redondo >= 1 ? 1 : 0.16 } : e, w, h);
    }
    g.strokeStyle = F.borde_color; g.lineWidth = b; g.stroke();
    if (techo) {                                        // sobre la cabeza se ve la cara entera: con su ribete
      caminoEscudo(g, { redondo: e.redondo >= 1 ? 1 : 0.12 }, w - 0.12, h - 0.12);
      g.strokeStyle = pal.ribete; g.lineWidth = 0.05; g.stroke();
    }
    elipse(g, 0, 0, e.boton * (techo ? 1.5 : 1), e.boton * (techo ? 1.5 : 1), pal.ribete, 0);
  }

  function pintarCaballo(g, color, p, b, media) {
    const C = F.caballo, [rx, ry, cy] = C.cuerpo, [nx, ny, ncy] = C.cuello;
    if (!media) {                                       // los cascos, que asoman al andar
      const [hx, hy] = C.casco_pie, [sep, delante, detras] = C.patas;
      for (const [x, y] of [[-sep, delante + p.pieI * 1.3], [sep, delante + p.pieD * 1.3], [-sep, detras + p.pieD * 1.3], [sep, detras + p.pieI * 1.3]]) elipse(g, x, y, hx, hy, C.crin, 0);
    }
    trazo(g, 0, C.cola[0], p.pieI * 0.5, C.cola[0] - C.cola[1], C.crin, 0.09, b * 0.6);
    elipse(g, 0, cy, rx, ry, color, b);
    elipse(g, p.dx * 2, ncy + p.dy, nx, ny, color, b);
    trazo(g, p.dx, ncy + p.dy - ny * 0.9, p.dx * 2, ncy + p.dy + ny * 0.2, C.crin, 0.06, 0);
  }

  // Un soldado en un cuadro. nivel: "cerca" o "media".
  function pintarFigura(g, tipo, pal, caballo, anim, k, nivel) {
    const [nombre, arma] = tipo.anims[anim], media = nivel === "media";
    const b = F.borde[nivel], montado = tipo.molde === "jinete", tirador = tipo.molde === "tirador";
    const p = postura(nombre, k, F.posturas[nombre].n);
    const mx = F.mano_x, [hx, hy] = F.hombros;
    const conArma = !media || tirador || F.media_con_arma.includes(nombre) || F.media_con_arma.includes(anim);
    g.save();
    g.scale(F.escala[nivel], F.escala[nivel]);
    if (montado) pintarCaballo(g, caballo, p, b, media);
    g.translate(p.dx, p.dy * (montado ? 0.4 : 1));
    if (!media && !montado) {                           // pies: asoman al andar
      const [rx, ry, sep] = F.pie;
      elipse(g, -sep, p.pieI, rx, ry, pal.pie, 0);
      elipse(g, sep, p.pieD, rx, ry, pal.pie, 0);
    }
    const cg = Math.cos(p.giro), sg = Math.sin(p.giro);
    const hombroD = [hx * 0.85 * cg, hx * 0.85 * sg], hombroI = [-hx * 0.85 * cg, -hx * 0.85 * sg];
    if (arma && !tirador && p.arma_ver && conArma) pintarArma(g, arma, mx, p.arma, b);   // por debajo del cuerpo
    // brazos: solo cuando son la postura (huir, tirar, lanzar)
    if (nombre === "huir" && !montado) {
      trazo(g, hombroD[0], hombroD[1], hombroD[0] + 0.1, hombroD[1] + 0.3 * p.brazos, pal.piel, 0.1, b * 0.7);
      trazo(g, hombroI[0], hombroI[1], hombroI[0] - 0.1, hombroI[1] - 0.3 * p.brazos, pal.piel, 0.1, b * 0.7);
    } else if (nombre === "lanzar") {
      trazo(g, hombroD[0], hombroD[1], p.brazos ? mx - 0.04 : mx, p.brazos ? 0.42 : p.arma + 0.14, pal.piel, 0.1, b * 0.7);
    }
    if (arma === "honda" && p.arma_ver && p.honda) {
      const h = F.armas.honda, ox = mx, oy = 0.12;
      trazo(g, hombroD[0], hombroD[1], ox, oy, pal.piel, 0.1, b * 0.7);
      trazo(g, ox, oy, ox + p.honda[0], oy + p.honda[1], h.color, h.grosor, b * 0.6);
      if (!p.suelta) elipse(g, ox + p.honda[0], oy + p.honda[1], h.piedra, h.piedra, h.piedra_color, 0);
    }
    if (arma === "arco" && p.arma_ver) {                // el arco delante, la cuerda hasta la mano que tensa
      const a = F.armas.arco, [ax, ay] = a.centro, abre = (a.abre * PI) / 180;
      const x0 = ax - a.radio * Math.sin(abre), x1 = ax + a.radio * Math.sin(abre), yp = ay + a.radio * (Math.cos(abre) - 1);
      const tira = [ax, yp - p.tensa * 0.42];
      trazo(g, hombroI[0], hombroI[1], ax, ay - 0.02, pal.piel, 0.1, b * 0.7);
      if (p.tensa) trazo(g, hombroD[0], hombroD[1], tira[0] + 0.05, tira[1], pal.piel, 0.1, b * 0.7);
      g.lineCap = "round"; g.strokeStyle = a.cuerda; g.lineWidth = a.cuerda_grosor;
      g.beginPath(); g.moveTo(x0, yp); g.lineTo(tira[0], tira[1]); g.lineTo(x1, yp); g.stroke();
      if (p.flecha) trazo(g, tira[0], tira[1], tira[0], tira[1] + a.flecha, a.flecha_color, 0.035, 0);
      g.beginPath(); g.arc(ax, ay - a.radio, a.radio, PI / 2 - abre, PI / 2 + abre);
      g.strokeStyle = F.borde_color; g.lineWidth = a.grosor + 2 * b * 0.6; g.stroke();
      g.strokeStyle = a.color; g.lineWidth = a.grosor; g.stroke();
    }
    // el escudo del jinete cuelga a su izquierda
    if (montado && pal.escudo && p.esc.ver) {
      const [ex, ey, rx, ry] = F.caballo.escudo;
      elipse(g, ex, ey, rx, ry, pal.escudo, b);
      elipse(g, ex, ey, 0.045, 0.045, pal.ribete, 0);
    }
    // torso (hombros)
    g.save(); g.rotate(p.giro);
    elipse(g, 0, 0, hx, hy, tirador ? pal.tirador : pal.torso, b);
    g.restore();
    const conEscudo = pal.escudo && !tirador && !montado;
    if (conEscudo && p.esc.ver && !p.esc.techo) {       // escudo al frente, antes que la cabeza
      const e = F.escudos[pal.forma];
      g.save(); g.translate(e.x + p.esc.dx, e.y + p.esc.dy); g.rotate(p.esc.giro);
      pintarEscudo(g, pal, b, false);
      g.restore();
    }
    elipse(g, 0, 0.02, F.cabeza, F.cabeza, pal.cabeza, b);
    if (conEscudo && p.esc.techo) {                     // de techo, encima de todo
      g.save(); g.translate(0, 0.06);
      pintarEscudo(g, pal, b, true);
      g.restore();
    }
    g.restore();
  }

  // Un caído: tumbado, apagado y sin escudo
  function pintarCaido(g, tipo, pal, caballo) {
    const c = F.caido, osc = (color) => mezcla(color, c.hacia, c.oscurece);
    g.save();
    g.globalAlpha = c.alfa;
    if (tipo.molde === "jinete") {
      const C = F.caballo, [rx, ry] = C.cuerpo, [nx, ny] = C.cuello;
      trazo(g, -rx * 0.6, 0.35, -rx * 2.4, 0.6, osc(caballo), 0.12, c.borde);
      trazo(g, -rx * 0.6, -0.4, -rx * 2.5, -0.5, osc(caballo), 0.12, c.borde);
      elipse(g, 0, 0, rx * 1.15, ry, osc(caballo), c.borde);
      elipse(g, -0.25, ry + ny * 0.5, nx, ny, osc(caballo), c.borde, 0.6);
    } else {
      trazo(g, -0.08, -0.25, -0.16, -0.72, osc(pal.piel), 0.11, c.borde);      // piernas
      trazo(g, 0.08, -0.25, 0.2, -0.66, osc(pal.piel), 0.11, c.borde);
      trazo(g, 0.18, 0.12, 0.46, 0.3, osc(pal.piel), 0.09, c.borde);           // un brazo
      elipse(g, 0, 0, 0.21, 0.33, osc(tipo.molde === "tirador" ? pal.tirador : pal.torso), c.borde);
      elipse(g, 0.02, 0.4, 0.14, 0.14, osc(pal.cabeza), c.borde);
    }
    g.restore();
  }

  // Una hoja. `presentes`: [[tipo, clase, bando], ...] de la misión. Cada dibujo se pinta dos veces:
  // la primera en un lienzo de prueba para saber qué caja ocupa (la unión de los cuadros del bucle);
  // la segunda ya en su sitio de la hoja, apretado contra los demás.
  function hacerHoja(nivel, presentes) {
    const A = F.atlas, pxm = A.px_por_m[nivel], S = Math.ceil(A.celda_m * pxm);
    const prueba = Object.assign(document.createElement("canvas"), { width: S, height: S });
    const gp = prueba.getContext("2d", { willReadFrequently: true });
    const medir = (pintar, cuadros) => {
      let x0 = S, y0 = S, x1 = -1, y1 = -1;
      for (let k = 0; k < cuadros; k++) {
        gp.setTransform(1, 0, 0, 1, 0, 0); gp.clearRect(0, 0, S, S);
        gp.setTransform(pxm, 0, 0, -pxm, S / 2, S / 2);
        pintar(gp, k);
        const d = gp.getImageData(0, 0, S, S).data;
        for (let y = 0; y < S; y++) for (let x = 0, i = y * S * 4 + 3; x < S; x++, i += 4) if (d[i] > A.alfa_min) {
          if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
        }
      }
      if (x1 < 0) { x0 = y0 = 0; x1 = y1 = 0; }
      return { bx: x0, by: y0, bw: x1 - x0 + 1, bh: y1 - y0 + 1 };
    };
    // 1) qué hay que pintar y cuánto ocupa
    const piezas = [], fichas = {}, caidos = {};
    const pieza = (pintar, cuadros) => { const p = { pintar, cuadros, ...medir(pintar, cuadros), xs: [], ys: [] }; piezas.push(p); return p; };
    for (const [nombre, clase, bando] of presentes) {
      const clave = `${nombre}|${bando}`;
      if (fichas[clave]) continue;
      const tipo = F.tipos[nombre] || F.tipos[F.por_clase[clase]];
      const paletas = F.paletas[bando] || F.paletas.otro;
      const caballos = tipo.molde === "jinete" ? F.caballo.colores : [null];
      const variantes = [];
      for (let v = 0; v < Math.max(paletas.length, caballos.length); v++) variantes.push([paletas[v % paletas.length], caballos[v % caballos.length]]);
      fichas[clave] = variantes.map(([pal, caballo]) => {
        const anims = {};
        for (const [anim, [postura]] of Object.entries(tipo.anims)) {
          const P = F.posturas[postura];
          anims[anim] = Object.assign(pieza((g, k) => pintarFigura(g, tipo, pal, caballo, anim, k, nivel), P.n), { n: P.n, fija: P.fija });
        }
        return anims;
      });
      caidos[clave] = variantes.map(([pal, caballo]) => pieza((g) => pintarCaido(g, tipo, pal, caballo), 1));
      fichas[clave].arrojadiza = !!tipo.arrojadiza; fichas[clave].molde = tipo.molde;
      fichas[clave].salva = tipo.anims.tirar ? F.salva[tipo.anims.tirar[0]] : null;
    }
    const he = F.herido;
    const herido = pieza((g) => { elipse(g, 0, 0, he.radio + 0.04, he.radio + 0.04, he.borde, 0); elipse(g, 0, 0, he.radio, he.radio, he.color, 0); }, 1);
    // 2) cada cuadro, en estantes
    let x = 0, y = 0, alto = 0;
    for (const p of piezas) for (let k = 0; k < p.cuadros; k++) {
      if (x + p.bw > A.ancho_px) { x = 0; y += alto + A.hueco_px; alto = 0; }
      p.xs.push(x); p.ys.push(y);
      x += p.bw + A.hueco_px; alto = Math.max(alto, p.bh);
    }
    const lienzo = Object.assign(document.createElement("canvas"), { width: A.ancho_px, height: y + alto });
    const g = lienzo.getContext("2d");
    for (const p of piezas) {
      for (let k = 0; k < p.cuadros; k++) {
        g.save();
        g.setTransform(1, 0, 0, 1, 0, 0);
        g.beginPath(); g.rect(p.xs[k], p.ys[k], p.bw, p.bh); g.clip();
        g.setTransform(pxm, 0, 0, -pxm, p.xs[k] - p.bx + S / 2, p.ys[k] - p.by + S / 2);
        p.pintar(g, k);
        g.restore();
      }
      // dónde cae la caja respecto al soldado (m, con la y hacia atrás, como se dibuja la tropa)
      Object.assign(p, { mx: (p.bx - S / 2) / pxm, my: (p.by - S / 2) / pxm, mw: p.bw / pxm, mh: p.bh / pxm });
      delete p.pintar;
    }
    return { lienzo, pxm, fichas, caidos, herido, borde_m: A.celda_m / 2 };
  }

  // Las hojas de una misión
  function hacer(figuras, presentes) {
    F = figuras;
    const t0 = performance.now();
    const hojas = { cerca: hacerHoja("cerca", presentes), media: hacerHoja("media", presentes) };
    hojas.ms = performance.now() - t0;
    return hojas;
  }

  return { hacer };
})();
