// Plomo: figuras de plomo dibujadas a tinta y acuarela, todas por código. Cada cuadro de cada
// animación se pinta una vez en una hoja al arrancar; luego una figura es un solo drawImage.
//  - contorno de tinta irregular: bajo cada mancha de color va otra de tinta algo mayor, con su
//    propio temblor y cargada hacia la sombra, así el trazo sale de grosor variable;
//  - relleno plano con un lavado oscuro en el lado contrario a la luz, brillo en el lado de la luz
//    y alguna trama de plumilla;
//  - grano de acuarela: las texturas de pincel y manchas del terreno, multiplicadas sobre la hoja.
// Las posturas salen de claves de la configuración (se interpola entre ellas). No lleva ningún
// valor propio: todo viene en `cfg` (ver plomo_config.js).
"use strict";

const Plomo = (() => {
  const TAU = 2 * Math.PI;
  let P, T, L, M, g, luz, vsem = 0, caja, corrida = [0, 0];

  const h = (a, b) => { const x = Math.sin((a + vsem) * 127.1 + b * 311.7) * 43758.5453; return (x - Math.floor(x)) * 2 - 1; };
  const gira = (x, y, a) => { const c = Math.cos(a), s = Math.sin(a); return [x * c - y * s, x * s + y * c]; };
  const num = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
  const mezclas = new Map();
  function mezcla(a, b, t) {
    const clave = a + b + t;
    if (!mezclas.has(clave)) { const x = num(a), y = num(b); mezclas.set(clave, "#" + x.map((v, i) => Math.round(v + (y[i] - v) * t).toString(16).padStart(2, "0")).join("")); }
    return mezclas.get(clave);
  }
  const oscuro = (c) => mezcla(c, L.hacia, L.oscurece);
  function toca(x0, y0, m) {
    const x = x0 + corrida[0], y = y0 + corrida[1];
    if (x - m < caja[0]) caja[0] = x - m; if (x + m > caja[2]) caja[2] = x + m;
    if (y - m < caja[1]) caja[1] = y - m; if (y + m > caja[3]) caja[3] = y + m;
  }
  function camino(pts) {                                // curva cerrada que pasa por los puntos medios
    const n = pts.length, m = (i) => [(pts[i][0] + pts[(i + 1) % n][0]) / 2, (pts[i][1] + pts[(i + 1) % n][1]) / 2];
    g.beginPath(); g.moveTo(...m(n - 1));
    for (let i = 0; i < n; i++) g.quadraticCurveTo(pts[i][0], pts[i][1], ...m(i));
    g.closePath();
  }

  // Una mancha de color con su tinta, su lavado y su brillo. o: {tinta, lavado, brillo, trama, firme}
  function placa(id, pts, color, o = {}) {
    const n = pts.length; let cx = 0, cy = 0;
    for (const p of pts) { cx += p[0]; cy += p[1]; }
    cx /= n; cy /= n;
    const col = [], tin = [], gt = o.tinta ?? 1, firme = o.firme ?? 1;
    for (let i = 0; i < n; i++) {
      const vx = pts[i][0] - cx, vy = pts[i][1] - cy, r = Math.hypot(vx, vy) || 1e-6, ux = vx / r, uy = vy / r;
      const j = 1 + T.tiembla * firme * h(id, i), x = cx + vx * j, y = cy + vy * j;
      col.push([x, y, ux, uy, r]);
      const gr = T.grosor * gt * (1 + T.variable * h(id + 71, i));
      tin.push([x + ux * gr - luz[0] * T.peso * gt, y + uy * gr - luz[1] * T.peso * gt]);
      toca(x, y, T.grosor * 2 + T.peso);
    }
    if (gt) { camino(tin); g.fillStyle = T.color; g.fill(); }
    camino(col); g.fillStyle = color; g.fill();
    const d = col.map((p) => -(p[2] * luz[0] + p[3] * luz[1]));
    const arco = (signo, umbral) => {                   // los puntos seguidos que miran a la sombra (o a la luz)
      let s = -1;
      for (let i = 0; i < n; i++) if (signo * d[i] > umbral && signo * d[(i + n - 1) % n] <= umbral) { s = i; break; }
      const a = [];
      if (s >= 0) for (let k = 0; k < n; k++) { const i = (s + k) % n; if (signo * d[i] <= umbral) break; a.push(i); }
      return a;
    };
    const luna = (a, fuera, ancho, signo) => {          // media luna entre el borde y un arco interior
      if (!a.length) return false;
      const pt = (i, f) => [cx + (col[i][0] - cx) * f, cy + (col[i][1] - cy) * f];
      const i0 = (a[0] + n - 1) % n, i1 = (a[a.length - 1] + 1) % n;
      g.beginPath(); g.moveTo(...pt(i0, fuera));
      for (const i of a) g.lineTo(...pt(i, fuera));
      g.lineTo(...pt(i1, fuera));
      for (let k = a.length - 1; k >= 0; k--) g.lineTo(...pt(a[k], fuera - ancho * Math.min(1, signo * d[a[k]] * 1.2)));
      g.closePath();
      return true;
    };
    const lav = o.lavado ?? 1;
    if (lav) {
      const a = arco(1, 0);
      if (luna(a, L.dentro, L.ancho * lav, 1)) { g.fillStyle = oscuro(color); g.globalAlpha = L.alfa; g.fill(); g.globalAlpha = 1; }
      if (o.trama && a.length) {                        // plumilla: rayas paralelas a la luz desde el borde en sombra
        const R = P.trama; g.globalAlpha = R.alfa;
        for (let k = 0; k < R.n; k++) {
          const i = a[Math.floor(((k + 0.5) / R.n) * a.length)], p = col[i], x = cx + (p[0] - cx) * 0.9, y = cy + (p[1] - cy) * 0.9, largo = p[4] * R.largo * (0.7 + 0.3 * h(id + 9, k));
          raya(id + 20 + k, x, y, x + luz[0] * largo, y + luz[1] * largo, T.color, R.grosor);
        }
        g.globalAlpha = 1;
      }
    }
    if (o.brillo) {
      const B = P.brillo;
      if (luna(arco(-1, 0.35), B.dentro, B.ancho, -1)) { g.fillStyle = mezcla(color, "#ffffff", B.aclara); g.globalAlpha = B.alfa; g.fill(); g.globalAlpha = 1; }
    }
  }
  function bola(id, x, y, rx, ry, giro, color, o) {
    const n = (o && o.puntos) || T.puntos, pts = [];
    for (let i = 0; i < n; i++) { const a = (i / n) * TAU, [px, py] = gira(Math.cos(a) * rx, Math.sin(a) * ry, giro); pts.push([x + px, y + py]); }
    placa(id, pts, color, o);
  }
  function tabla(id, x, y, ancho, alto, giro, color, o = {}) {   // rectángulo de esquinas comidas
    const w = ancho / 2, a = alto / 2, r = Math.min(w, a) * 2 * (o.esquina ?? 0.3);
    const pts = [[0, a], [w - r, a], [w, a - r], [w, 0], [w, -a + r], [w - r, -a], [0, -a], [-w + r, -a], [-w, -a + r], [-w, 0], [-w, a - r], [-w + r, a]];
    placa(id, pts.map(([px, py]) => { const [qx, qy] = gira(px, py, giro); return [x + qx, y + qy]; }), color, o);
  }
  // Un trazo grueso (brazo, asta): tinta debajo, color encima y una línea de lavado en el lado en sombra
  function linea(id, x0, y0, x1, y1, color, grosor, o = {}) {
    const mx = (x0 + x1) / 2 + (y1 - y0) * T.comba * h(id, 0), my = (y0 + y1) / 2 - (x1 - x0) * T.comba * h(id, 1);
    const pasa = (dx, dy) => { g.beginPath(); g.moveTo(x0 + dx, y0 + dy); g.quadraticCurveTo(mx + dx, my + dy, x1 + dx, y1 + dy); };
    const gt = o.tinta ?? 1;
    g.lineCap = o.punta || "round"; g.lineJoin = "round";
    if (gt) { pasa(-luz[0] * T.peso, -luz[1] * T.peso); g.strokeStyle = T.color; g.lineWidth = grosor + 2 * T.grosor * gt * (1 + T.variable * 0.6 * h(id, 2)); g.stroke(); }
    pasa(0, 0); g.strokeStyle = color; g.lineWidth = grosor; g.stroke();
    if (o.lavado ?? 1) {
      const lx = x1 - x0, ly = y1 - y0, n = Math.hypot(lx, ly) || 1e-6, lado = Math.sign((-ly * luz[0] + lx * luz[1]) / n) || 1;   // de qué lado cae la sombra
      const dx = (ly / n) * lado * grosor * 0.28, dy = (-lx / n) * lado * grosor * 0.28;
      pasa(dx, dy); g.strokeStyle = oscuro(color); g.globalAlpha = L.alfa; g.lineWidth = grosor * L.linea; g.stroke(); g.globalAlpha = 1;
    }
    const m = grosor / 2 + T.grosor * 2 + T.peso; toca(x0, y0, m); toca(x1, y1, m); toca(mx, my, m);
  }
  function raya(id, x0, y0, x1, y1, color, grosor) {   // trazo fino de pluma o de pincel, sin más
    const mx = (x0 + x1) / 2 + (y1 - y0) * T.comba * 1.6 * h(id, 3), my = (y0 + y1) / 2 - (x1 - x0) * T.comba * 1.6 * h(id, 4);
    g.lineCap = "round"; g.beginPath(); g.moveTo(x0, y0); g.quadraticCurveTo(mx, my, x1, y1);
    g.strokeStyle = color; g.lineWidth = grosor * (1 + 0.25 * h(id, 5)); g.stroke();
    toca(x0, y0, grosor); toca(x1, y1, grosor);
  }

  // ---- posturas ----------------------------------------------------------------------------------
  function postura(molde, nombre, k) {
    const A = molde.anims[nombre], m = A.claves.length, n = A.n;
    const u = n === 1 ? 0 : A.ciclo ? (k / n) * m : (k / (n - 1)) * (m - 1);
    const i = Math.min(Math.floor(u + 1e-9), A.ciclo ? m - 1 : m - 1), f = u - i;
    const a = { ...molde.base, ...A.todas, ...A.claves[i] }, b = { ...molde.base, ...A.todas, ...A.claves[A.ciclo ? (i + 1) % m : Math.min(i + 1, m - 1)] };
    const p = {};
    for (const c in a) {
      const va = a[c], vb = b[c];
      p[c] = typeof va === "number" ? va + (vb - va) * f : Array.isArray(va) ? va.map((v, j) => v + (vb[j] - v) * f) : va;
    }
    return p;
  }

  // ---- piezas --------------------------------------------------------------------------------------
  function pintarArma(nombre, mano, manoI, p, pal) {
    const A = P.armas[nombre], a = p.arma_giro, dx = Math.sin(a), dy = Math.cos(a), nx = dy, ny = -dx;
    const pt = (d, lado = 0) => [mano[0] + dx * d + nx * lado, mano[1] + dy * d + ny * lado];
    switch (nombre) {
      case "pilum":
        linea(60, ...pt(-A.atras), ...pt(A.delante), A.madera, A.grosor);
        linea(61, ...pt(A.delante), ...pt(A.delante + A.hierro), A.metal, A.grosor * 0.45, { lavado: 0 });
        bola(62, ...pt(A.delante + A.hierro), A.grosor * 0.55, A.grosor * 0.9, -a, A.metal, { puntos: 6, lavado: 0 });
        break;
      case "gladius": case "espada":
        placa(63, [pt(0.05, A.ancho / 2), pt(A.hoja * 0.72, A.ancho / 2), pt(A.hoja, 0), pt(A.hoja * 0.72, -A.ancho / 2), pt(0.05, -A.ancho / 2)], A.metal, { firme: 0.4, lavado: 0.8 });
        raya(64, ...pt(0.1), ...pt(A.hoja * 0.8), oscuro(A.metal), 0.014);
        linea(65, ...pt(0.04, A.guarda / 2), ...pt(0.04, -A.guarda / 2), A.puño, 0.05, { lavado: 0 });
        bola(66, ...pt(-0.07), A.pomo, A.pomo, 0, A.puño, { puntos: 6 });
        break;
      case "lanza":
        linea(60, ...pt(-A.atras), ...pt(A.delante), A.madera, A.grosor);
        placa(63, [pt(A.delante - 0.02, 0), pt(A.delante + A.hoja * 0.4, A.ancho / 2), pt(A.delante + A.hoja, 0), pt(A.delante + A.hoja * 0.4, -A.ancho / 2)], A.metal, { firme: 0.4 });
        break;
      case "honda":
        raya(67, mano[0], mano[1], ...pt(A.largo), T.color, A.grosor + T.grosor);
        raya(67, mano[0], mano[1], ...pt(A.largo), A.color, A.grosor);
        if (p.piedra) bola(68, ...pt(A.largo), A.piedra, A.piedra, 0, A.piedra_color, { puntos: 6, lavado: 0 });
        break;
      case "arco": {
        const tira0 = p.apunta && p.flecha;               // solo al tirar apunta con las dos manos; si no, el arco va en la izquierda, hacia delante
        const vx = tira0 ? manoI[0] - mano[0] : -Math.sin(p.giro * 0.4), vy = tira0 ? manoI[1] - mano[1] : Math.cos(p.giro * 0.4), n = Math.hypot(vx, vy) || 1e-6, ex = vx / n, ey = vy / n;
        const fx = ey, fy = -ex, curva = A.curva + A.tensa * p.tension;
        const t1 = [manoI[0] + fx * A.media - ex * curva, manoI[1] + fy * A.media - ey * curva], t2 = [manoI[0] - fx * A.media - ex * curva, manoI[1] - fy * A.media - ey * curva];
        const tira = p.tension > 0.05 ? mano : [(t1[0] + t2[0]) / 2, (t1[1] + t2[1]) / 2];
        raya(70, ...t1, ...tira, A.cuerda, 0.018); raya(71, ...t2, ...tira, A.cuerda, 0.018);
        linea(72, ...t1, manoI[0] + ex * 0.03, manoI[1] + ey * 0.03, A.madera, A.grosor, { lavado: 0 });
        linea(73, ...t2, manoI[0] + ex * 0.03, manoI[1] + ey * 0.03, A.madera, A.grosor, { lavado: 0 });
        if (p.flecha && p.apunta) {
          const c = p.tension > 0.05 ? mano : tira, punta = [c[0] + ex * A.flecha, c[1] + ey * A.flecha];
          raya(74, ...c, ...punta, T.color, 0.04); raya(74, ...c, ...punta, A.astil, 0.022);
          bola(75, ...punta, 0.03, 0.05, Math.atan2(ey, ex) - Math.PI / 2, "#d5d8da", { puntos: 5, lavado: 0 });
        }
        break;
      }
    }
  }

  function emblema(pal, x, y, giro, w, a, cara) {       // lo pintado en el escudo; cara: se ve entero (techo, suelto)
    const en = (px, py) => { const [qx, qy] = gira(px, py, giro); return [x + qx, y + qy]; };
    const tr = (id, x0, y0, x1, y1, grosor, color = pal.ribete) => raya(id, ...en(x0, y0), ...en(x1, y1), color, grosor);
    switch (pal.emblema) {
      case "rayo":                                      // el rayo de Júpiter: zigzag a cada lado del umbo (y alas en la cara entera)
        for (const s of [1, -1]) {
          if (cara) {
            tr(30, 0, s * a * 0.1, s * w * 0.1, s * a * 0.24, 0.035); tr(31, s * w * 0.1, s * a * 0.24, -s * w * 0.06, s * a * 0.33, 0.035); tr(32, -s * w * 0.06, s * a * 0.33, 0, s * a * 0.44, 0.035);
            tr(33, s * w * 0.1, 0, s * w * 0.4, s * a * 0.12, 0.03); tr(34, s * w * 0.1, 0, s * w * 0.4, -s * a * 0.12, 0.03);
          } else {
            tr(30, s * w * 0.1, 0, s * w * 0.2, a * 0.26, 0.035); tr(31, s * w * 0.2, a * 0.26, s * w * 0.28, -a * 0.24, 0.035); tr(32, s * w * 0.28, -a * 0.24, s * w * 0.4, a * 0.1, 0.035);
          }
        }
        break;
      case "espiral": {
        let ant = null;
        for (let i = 0; i <= 9; i++) { const t = i / 9, an = t * 4.6 + 0.5, q = [Math.cos(an) * w * 0.34 * (0.3 + 0.7 * t), Math.sin(an) * a * 0.36 * (0.3 + 0.7 * t)]; if (ant) tr(30 + i, ...ant, ...q, 0.032); ant = q; }
        break;
      }
      case "aspa": tr(30, -w * 0.3, -a * 0.3, w * 0.3, a * 0.3, 0.045); tr(31, -w * 0.3, a * 0.3, w * 0.3, -a * 0.3, 0.045); break;
      case "partido": {
        const pts = []; for (let i = 0; i <= 6; i++) { const an = -Math.PI / 2 + (i / 6) * Math.PI; pts.push(en(Math.cos(an) * w * 0.4, Math.sin(an) * a * 0.4)); }
        placa(35, pts, pal.escudo2, { tinta: 0, lavado: 0, firme: 0.5 });
        break;
      }
    }
  }
  function pintarEscudo(tipo, pal, modo, x, y, giro) {
    const E = P.escudos[pal.escudo_forma || tipo.escudo], [w, a] = E[modo], cara = modo === "techo" || modo === "suelto";
    if (modo === "apoyado") { tabla(40, x, y, w, a, giro, mezcla(pal.escudo, T.color, 0.25), { esquina: 0.4, lavado: 0.6 }); raya(41, ...gira(-w * 0.4, 0, giro).map((v, i) => v + [x, y][i]), ...gira(w * 0.4, 0, giro).map((v, i) => v + [x, y][i]), pal.ribete, 0.03); return; }
    const forma = pal.escudo_forma || tipo.escudo;
    if (forma === "scutum" || forma === "hexagonal") tabla(40, x, y, w, a, giro, pal.escudo, { esquina: E.esquina, trama: cara, brillo: cara });
    else bola(40, x, y, w / 2, a / 2, giro, pal.escudo, { trama: cara, brillo: cara });
    emblema(pal, x, y, giro, w, a, cara);
    bola(42, x, y, E.botón * (cara ? 1.3 : 1), E.botón * (cara ? 1.3 : 1), 0, pal.ribete, { puntos: 7, brillo: true, tinta: 0.7 });
  }

  function pintarCabeza(pal, x, y, mira, s) {
    const r = M.cabeza * s, en = (px, py) => { const [qx, qy] = gira(px, py, mira); return [x + qx, y + qy]; };
    switch (pal.cabeza_tipo) {
      case "casco_romano":
        bola(50, ...en(0, -r * 0.72), r * 1.0, r * 0.6, mira, mezcla(pal.casco, T.color, 0.3));              // cubrenuca
        bola(51, x, y, r, r, mira, pal.casco, { brillo: true });
        linea(52, ...en(0, -r * 1.05), ...en(0, r * 0.95), pal.cresta, r * 0.62);
        for (const t of [-0.5, 0, 0.5]) raya(53 + t * 2, ...en(-r * 0.24, r * t - 0.01), ...en(r * 0.24, r * t + 0.02), mezcla(pal.cresta, T.color, 0.55), 0.014);
        break;
      case "casco_galo":
        bola(50, ...en(0, r * 0.42), r * 0.72, r * 0.6, mira, pal.piel);                                      // la cara asoma por delante
        raya(54, ...en(-r * 0.5, r * 0.8), ...en(r * 0.5, r * 0.8), pal.pelo, 0.04);
        bola(51, ...en(0, -r * 0.08), r, r * 0.95, mira, pal.casco, { brillo: true });
        bola(52, ...en(0, -r * 0.08), r * 0.26, r * 0.26, 0, mezcla(pal.casco, "#ffffff", 0.3), { puntos: 6, tinta: 0.7 });
        break;
      default: {
        bola(50, ...en(0, r * 0.4), r * 0.74, r * 0.62, mira, pal.piel);                                      // la cara
        if (pal.bigote) raya(54, ...en(-r * 0.56, r * 0.84), ...en(r * 0.56, r * 0.84), pal.pelo, 0.045);
        if (pal.peinado === "coleta") bola(55, ...en(0, -r * 1.2), r * 0.34, r * 0.62, mira, pal.pelo);
        bola(51, ...en(0, -r * 0.12), r, r * 0.92, mira, pal.pelo, { brillo: true });
        if (pal.peinado === "punta") for (let i = 0; i < 5; i++) { const an = Math.PI * (1.15 + 0.175 * i); raya(56 + i, ...en(Math.cos(an) * r * 0.5, Math.sin(an) * r * 0.5 - r * 0.1), ...en(Math.cos(an) * r * 1.35, Math.sin(an) * r * 1.35 - r * 0.1), mezcla(pal.pelo, "#ffffff", 0.35), 0.04); }
        else raya(56, ...en(-r * 0.1, r * 0.5), ...en(r * 0.06, -r * 0.7), mezcla(pal.pelo, T.color, 0.45), 0.016);   // la raya del pelo
      }
    }
  }

  function pintarCaballo(pal, p) {
    const C = P.caballo, col = pal.caballo, al = p.alza, k = 1 - C.alza_encoge * al, [rx, ry, cy] = C.cuerpo, [sep, del, det] = C.patas;
    const Y = p.caballo_dy || 0, oscuro2 = mezcla(col, T.color, 0.35);
    const patas = [[-sep * (1 + C.alza_abre * al), del * k + p.patas[0]], [sep * (1 + C.alza_abre * al), del * k + p.patas[1]], [-sep, det + p.patas[2]], [sep, det + p.patas[3]]];
    patas.forEach(([x, y], i) => { linea(80 + i, x * 0.5, Y + (i < 2 ? 0.4 * k : -0.6) + (y - (i < 2 ? del * k : det)) * 0.3, x, Y + y, col, C.pata); bola(84 + i, x, Y + y + C.casco[1] * 0.5, C.casco[0], C.casco[1], 0, C.crin, { puntos: 6 }); });
    // la cola: un mechón que se abre
    placa(88, [[-0.05, Y + C.cola[0] + 0.12], [0.05, Y + C.cola[0] + 0.12], [p.cola + 0.09, Y + C.cola[0] - C.cola[1] * 0.7], [p.cola, Y + C.cola[0] - C.cola[1]], [p.cola - 0.09, Y + C.cola[0] - C.cola[1] * 0.7]], C.crin, { firme: 0.6, lavado: 0 });
    const cuerpoY = Y + cy - ry * C.alza_encoge * al * 0.4, cuerpoR = ry * (1 - C.alza_encoge * al * 0.4);
    bola(89, 0, cuerpoY, rx, cuerpoR, 0, col, { trama: true, brillo: true });
    bola(96, 0, cuerpoY - cuerpoR * 0.5, rx * C.grupa, cuerpoR * 0.42, 0, col, { tinta: 0, lavado: 0.7 });              // la grupa, más ancha
    const [mw, mh, my] = C.manta;
    tabla(90, 0, Y + my, mw, mh, 0, pal.manta, { esquina: 0.2 });
    // cuello: ancho en la cruz y fino en la nuca, con la crin encima
    const [y0, y1, y2] = C.cuello_y, [a0, a1] = C.cuello_ancho, nx = p.cuello * 0.6, hx = p.cuello;
    placa(91, [[-a0, Y + y0 * k], [-a0 * 0.8, Y + (y0 + y1) / 2 * k], [nx - a1, Y + y1 * k], [nx, Y + y1 * k + 0.04], [nx + a1, Y + y1 * k], [a0 * 0.8, Y + (y0 + y1) / 2 * k], [a0, Y + y0 * k], [0, Y + y0 * k - 0.1]], col, { firme: 0.5, brillo: true });
    linea(93, 0, Y + y0 * k - 0.12, nx, Y + y1 * k, C.crin, C.crin_ancho, { lavado: 0 });
    for (let i = 0; i < 4; i++) { const t = (i + 0.5) / 4, x = nx * t, y = Y + (y0 * k - 0.12) * (1 - t) + y1 * k * t; raya(100 + i, x - C.crin_ancho * 0.7, y - 0.03, x + C.crin_ancho * 0.7, y + 0.02, oscuro2, 0.016); }
    // cabeza: frente ancha, hocico estrecho, orejas y flequillo
    const [cw, cl] = C.cabeza, giro = -p.cuello * 0.8, en = (px, py) => { const [qx, qy] = gira(px, py, giro); return [hx + qx, Y + y2 * k + qy]; };
    for (const s of [-1, 1]) bola(94 + s, ...en(s * cw * 0.72, -cl * 0.62), C.oreja, C.oreja * 1.7, giro + s * 0.4, oscuro2, { puntos: 5, lavado: 0 });
    placa(92, [en(-cw, -cl * 0.6), en(-cw * 0.95, 0), en(-cw * 0.55, cl * 0.75), en(0, cl), en(cw * 0.55, cl * 0.75), en(cw * 0.95, 0), en(cw, -cl * 0.6), en(0, -cl * 0.85)], col, { firme: 0.5, brillo: true });
    bola(97, ...en(0, cl * 0.72), cw * 0.5, cl * 0.24, giro, oscuro2, { tinta: 0, lavado: 0, puntos: 7 });                // el hocico
    raya(98, ...en(0, -cl * 0.8), ...en(cw * 0.15, -cl * 0.1), C.crin, 0.05);                                           // el flequillo
  }

  // Pinta algo corrido de sitio (cada caballo del tiro de un carro) y con otro temblor de tinta
  function corrido(dx, dy, semilla, pintar) {
    const antes = corrida, sem = vsem;
    corrida = [antes[0] + dx, antes[1] + dy]; vsem += semilla;
    g.save(); g.translate(dx, dy);
    pintar();
    g.restore();
    corrida = antes; vsem = sem;
  }
  // El carro de guerra visto desde arriba: el tiro de dos caballos, la lanza con su yugo, las ruedas y la caja
  function pintarCarro(pal, p) {
    const K = P.carro, [tx, ty] = K.tiro, [cw, cl, cy] = K.caja, [rx, rw, rd] = K.ruedas, [l0, l1, lg] = K.lanza, [yw, yg] = K.yugo;
    linea(110, 0, l0, 0, l1, K.madera, lg);
    [-1, 1].forEach((l, i) => corrido(l * tx, ty, 17 * (i + 1), () => pintarCaballo(pal, p)));
    linea(111, -yw, l1, yw, l1, K.ribete, yg);
    for (const l of [-1, 1]) tabla(112 + l, l * rx, cy, rw, rd, 0, K.ribete, { esquina: 0.45 });
    tabla(115, 0, cy, cw, cl, 0, K.madera, { esquina: 0.25, trama: true });
    tabla(116, 0, cy - cl * 0.06, cw * 0.74, cl * 0.72, 0, K.suelo, { esquina: 0.2, tinta: 0.5, lavado: 0.6 });
  }

  // Una figura en un cuadro
  function pintarFigura(tipo, pal, anim, k) {
    const [nombre, arma] = tipo.anims[anim], molde = P.moldes[tipo.molde], p = postura(molde, nombre, k), montado = tipo.molde === "jinete";
    p.apunta = nombre === "arco";
    const enCarro = !!tipo.carro && montado && p.caballo;
    if (enCarro) pintarCarro(pal, p); else if (montado && p.caballo) pintarCaballo(pal, p);
    const t = p.tumba, s = 1 - p.agacha, [hx0, hy0] = M.hombros, hx = hx0 * s, hy = hy0 * s * (1 + M.tumba_torso * t);
    const ladoT = montado ? -0.62 * t : 0;                // el jinete cae a la izquierda del caballo
    const cx = p.dx + ladoT, cy = p.dy - M.tumba_atras * t + (enCarro ? P.carro.auriga : 0);
    const cg = Math.cos(p.giro), sg = Math.sin(p.giro);
    const hombro = (lado) => [cx + lado * hx * M.hombro_x * cg, cy + lado * hx * M.hombro_x * sg];
    const conEscudo = !!tipo.escudo && p.esc_modo !== "no", modo = p.esc_modo;
    const esc = [cx + p.esc[0], cy + p.esc[1]];
    const mano = [cx + p.mano[0], cy + p.mano[1]];
    const manoI = conEscudo && modo !== "suelto" && modo !== "apoyado" ? [esc[0] + (modo === "techo" ? -0.05 : 0), esc[1] - (modo === "techo" ? 0 : 0.08)] : conEscudo && modo === "apoyado" ? [esc[0] + 0.06, esc[1]] : [cx + p.manoI[0], cy + p.manoI[1]];
    const brazo = (id, lado, hasta, color) => { linea(id, ...hombro(lado), ...hasta, color, M.brazo); bola(id + 2, ...hasta, M.mano, M.mano, 0, pal.piel, { puntos: 6, lavado: 0 }); };
    const manga = pal.torso_tipo === "desnudo" || pal.torso_tipo === "lorica" ? pal.piel : pal.torso;
    const altoD = p.arma_alta || p.brazos_alto, altoI = p.brazos_alto || modo === "techo";
    // piernas y pies
    const [prx, pry, sep] = M.pie;
    if (montado && !t) {
      const [x0, y0, x1, y1] = M.montado.muslo;
      for (const l of [-1, 1]) { linea(1 + l, cx + l * x0, cy + y0, cx + l * x1, cy + y1, pal.pierna, M.pierna_grosor); bola(4 + l, cx + l * x1, cy + y1 + 0.05, M.montado.bota[0], M.montado.bota[1], 0, pal.pie, { puntos: 6 }); }
    } else if (t > 0.05) {
      for (const l of [-1, 1]) { const x1 = cx + l * sep * 1.5, y1 = cy + hy * 0.6 + M.pierna * t; linea(1 + l, cx + l * sep, cy + hy * 0.5, x1, y1, pal.pierna, M.pierna_grosor); bola(4 + l, x1 + l * 0.03, y1 + 0.03, prx, pry, l * 0.5, pal.pie, { puntos: 7 }); }
    } else {
      for (const [l, pie] of [[-1, p.pieI], [1, p.pieD]]) {                  // la pierna solo asoma en la zancada
        linea(1 + l, cx + l * sep, cy, cx + l * sep, cy + pie * 0.9, pal.pierna, M.pierna_grosor);
        bola(4 + l, cx + l * sep, cy + pie, prx, pry, 0, pal.pie, { puntos: 7 });
      }
    }
    if (pal.capa) bola(7, cx + p.capa * 0.05, cy - 0.13 - 0.08 * Math.abs(p.capa), hx * 0.95, hy * (1.35 + 0.25 * Math.abs(p.capa)), p.capa * 0.12, pal.capa, { trama: true });
    if (pal.zurron) bola(8, cx - hx * 0.7, cy - 0.12, 0.1, 0.13, 0.3, pal.zurron, { puntos: 7 });
    if (conEscudo && (modo === "apoyado" || modo === "suelto")) pintarEscudo(tipo, pal, modo, esc[0], esc[1], p.esc_giro);
    if (arma && p.arma_ver && !altoD) pintarArma(arma, mano, manoI, p, pal);
    if (!altoD) brazo(10, 1, mano, manga);
    if (!altoI) brazo(14, -1, manoI, manga);
    // torso
    bola(20, cx, cy, hx, hy, p.giro, pal.torso, { trama: !montado });
    const enT = (px, py) => { const [qx, qy] = gira(px, py, p.giro); return [cx + qx, cy + qy]; };
    switch (pal.torso_tipo) {
      case "lorica":
        for (const l of [-1, 1]) bola(22 + l, ...enT(l * hx * 0.66, 0), hx * 0.36, hy * 0.86, p.giro, pal.coraza, { brillo: true, puntos: 8 });
        for (const y of [-0.5, 0, 0.5]) raya(24 + y * 2, ...enT(-hx * 0.3, hy * y), ...enT(hx * 0.3, hy * y), mezcla(pal.torso, T.color, 0.5), 0.016);
        break;
      case "desnudo": raya(24, ...enT(-hx * 0.8, hy * 0.5), ...enT(hx * 0.7, -hy * 0.6), pal.correa, 0.055); break;
      case "cuadros":
        for (const x of [-0.45, 0, 0.45]) raya(24 + x * 2, ...enT(hx * x, -hy * 0.8), ...enT(hx * x, hy * 0.8), pal.cuadros, 0.022);
        raya(27, ...enT(-hx * 0.8, 0), ...enT(hx * 0.8, 0), pal.cuadros, 0.022);
        break;
      case "rayas": for (const x of [-0.5, -0.17, 0.17, 0.5]) raya(24 + x * 3, ...enT(hx * x, -hy * 0.8), ...enT(hx * x, hy * 0.8), pal.cuadros, 0.03); break;
    }
    if (conEscudo && modo === "frente") pintarEscudo(tipo, pal, modo, esc[0], esc[1], p.esc_giro);
    if (altoI) brazo(14, -1, manoI, manga);
    if (altoD && !(arma && p.arma_ver)) brazo(10, 1, mano, manga);
    pintarCabeza(pal, cx - Math.sin(p.giro) * p.inclina, cy + p.inclina * Math.cos(p.giro) - M.tumba_cabeza * t, p.mira + p.giro * 0.5, s);
    if (altoD && arma && p.arma_ver) { brazo(10, 1, mano, manga); pintarArma(arma, mano, manoI, p, pal); }
    if (conEscudo && modo === "techo") pintarEscudo(tipo, pal, modo, esc[0], esc[1], p.esc_giro);
  }

  // ---- la hoja --------------------------------------------------------------------------------------
  function grano(texturas) {                            // el papel de acuarela: gris claro con las texturas del terreno
    const G = P.grano, lado = G.lado_px, c = Object.assign(document.createElement("canvas"), { width: lado, height: lado });
    const gg = c.getContext("2d", { willReadFrequently: true }), capas = [];
    for (const nombre of ["pincel", "manchas"]) {
      if (!texturas[nombre] || !texturas[nombre].naturalWidth) continue;
      gg.drawImage(texturas[nombre], 0, 0, lado, lado);
      capas.push([gg.getImageData(0, 0, lado, lado).data, G[nombre][0], G[nombre][1]]);
    }
    const sale = gg.createImageData(lado, lado), d = sale.data;
    for (let i = 0; i < d.length; i += 4) {
      let v = G.claro;
      for (const [datos, canal, fuerza] of capas) v -= fuerza * (datos[i + canal] / 255);
      d[i] = d[i + 1] = d[i + 2] = Math.max(0, Math.min(255, v * 255)); d[i + 3] = 255;
    }
    gg.putImageData(sale, 0, 0);
    // el mismo grano como velo negro (alfa = lo que oscurece): así se puede echar solo sobre lo pintado
    const velo = Object.assign(document.createElement("canvas"), { width: lado, height: lado }), gv = velo.getContext("2d"), dv = gv.createImageData(lado, lado);
    for (let i = 0; i < d.length; i += 4) dv.data[i + 3] = 255 - d[i];
    gv.putImageData(dv, 0, 0);
    c.velo = velo;
    return c;
  }

  // tipos: lista de nombres a pintar (los presentes en la batalla); texturas: {pincel, manchas} (imágenes ya cargadas)
  // ajuste: {px_por_m, tinta} para sacar otra hoja más pequeña y de trazo más grueso (media distancia)
  function hacer(cfg, tipos, texturas = {}, ajuste = {}) {
    const t0 = performance.now();
    P = cfg; L = P.lavado; M = P.medidas;
    const gordo = ajuste.tinta || 1; T = { ...P.tinta, grosor: P.tinta.grosor * gordo, peso: P.tinta.peso * gordo };
    const H = P.hoja, pxm = ajuste.px_por_m || H.px_por_m, S = Math.ceil(H.celda_m * pxm);
    const banco = Object.assign(document.createElement("canvas"), { width: S, height: S }), gb = banco.getContext("2d");
    const borrador = Object.assign(document.createElement("canvas"), { width: H.ancho_px, height: H.alto_max_px }), gh = borrador.getContext("2d");
    let x = 0, y = 0, alto = 0, cuadros = 0;
    const celda = (pintar) => {                         // pinta en el banco, mide lo ocupado y lo pasa apretado a la hoja
      gb.setTransform(1, 0, 0, 1, 0, 0); gb.clearRect(0, 0, S, S); gb.setTransform(pxm, 0, 0, -pxm, S / 2, S / 2);
      g = gb; caja = [1e9, 1e9, -1e9, -1e9];
      pintar();
      const bx = Math.max(0, Math.floor(S / 2 + caja[0] * pxm) - 1), by = Math.max(0, Math.floor(S / 2 - caja[3] * pxm) - 1);
      const w = Math.min(S - bx, Math.ceil((caja[2] - caja[0]) * pxm) + 3), a = Math.min(S - by, Math.ceil((caja[3] - caja[1]) * pxm) + 3);
      if (x + w > H.ancho_px) { x = 0; y += alto + H.hueco_px; alto = 0; }
      gh.drawImage(banco, bx, by, w, a, x, y, w, a);
      const c = { x, y, w, h: a, mx: (bx - S / 2) / pxm, my: (by - S / 2) / pxm, mw: w / pxm, mh: a / pxm };
      x += w + H.hueco_px; alto = Math.max(alto, a); cuadros++;
      return c;
    };
    const fichas = {};
    for (const nombre of tipos) {
      const tipo = P.tipos[nombre], molde = P.moldes[tipo.molde];
      fichas[nombre] = tipo.variantes.map((pal, v) => {
        const anims = {};
        for (const [anim, [postu]] of Object.entries(tipo.anims)) {
          const n = molde.anims[postu].n;
          anims[anim] = { n, luces: P.luces.map((l) => { luz = l; const cs = []; for (let k = 0; k < n; k++) { vsem = v * 53 + 1; cs.push(celda(() => pintarFigura(tipo, pal, anim, k))); } return cs; }) };
        }
        return anims;
      });
    }
    luz = P.luces[0]; vsem = 7;
    const so = P.sombra, ve = P.venda;
    const sombra = celda(() => { g.globalAlpha = so.alfa; bola(1, so.centro[0], so.centro[1], so.radios[0], so.radios[1], 0, so.color, { tinta: 0, lavado: 0 }); g.globalAlpha = so.alfa * 0.6; bola(2, so.centro[0], so.centro[1], so.radios[0] * 0.6, so.radios[1] * 0.6, 0, so.color, { tinta: 0, lavado: 0 }); g.globalAlpha = 1; });
    const venda = celda(() => { linea(1, -ve.largo / 2, -ve.largo / 4, ve.largo / 2, ve.largo / 4, ve.color, ve.grosor, { lavado: 0 }); bola(2, 0.02, 0.01, ve.radio, ve.radio, 0, ve.mancha, { tinta: 0, lavado: 0, puntos: 6 }); });
    // la hoja definitiva, con el grano de acuarela multiplicado solo donde hay pintura
    const lienzo = Object.assign(document.createElement("canvas"), { width: H.ancho_px, height: y + alto }), gl = lienzo.getContext("2d");
    gl.drawImage(borrador, 0, 0);
    const papel = grano(texturas);
    gl.globalCompositeOperation = "source-atop"; gl.fillStyle = gl.createPattern(papel.velo, "repeat"); gl.fillRect(0, 0, lienzo.width, lienzo.height);
    gl.globalCompositeOperation = "source-over";
    return { lienzo, pxm, fichas, sombra, venda, papel, cuadros, ms: Math.round(performance.now() - t0) };
  }

  return { hacer };
})();
