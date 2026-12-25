// Fortificaciones y máquinas de guerra sobre el campo: empalizadas (estaca a estaca), fosos, puertas, la
// obra a medio hacer, el fuego, lo que queda al caer, los hoyos de los pedruscos y las piezas de escorpiones
// y onagros; y el gesto de «Fortificar» (arrastrar el dedo de punta a punta, o dos toques: dónde empieza y dónde acaba).
//
// La lógica manda los tramos en cada estado en que cambian (`obras`, de obras.py) y los pedruscos que caen
// (`hoyos`); aquí solo se dibuja. Todo se pinta en metros, con la y hacia arriba, a tinta y aguada como las
// peanas. Ni una cifra ni un color: llegan en `dibujo.obras` y `mando.fortificar` (config/mando.yaml).
"use strict";

const Obras = (() => {
  const PI = Math.PI;
  let C = null, D = null, E = null;
  let tramos = [], capas = null, hoyos = [], gesto = null, sueltas = [];

  // Un número repetible entre 0 y 1 para cada estaca (que no bailen de un cuadro a otro)
  const suerte = (a, b) => { const v = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return v - Math.floor(v); };
  const largo = (t) => Math.hypot(t.a[0] - t.de[0], t.a[1] - t.de[1]);
  const eje = (t) => { const n = largo(t) || 1; return [(t.a[0] - t.de[0]) / n, (t.a[1] - t.de[1]) / n]; };
  // Puntos repartidos a lo largo de la parte `hasta` (0 a 1) de un tramo, cada `cada` metros
  function alolargo(t, cada, hasta, hacer) {
    const n = Math.max(1, Math.round(largo(t) / cada)), [ex, ey] = eje(t), paso = largo(t) / n;
    for (let i = 0; i < n && (i + 0.5) / n <= hasta; i++) hacer(t.de[0] + ex * paso * (i + 0.5), t.de[1] + ey * paso * (i + 0.5), i, ex, ey);
  }
  const banda = (camino, t, ancho, hasta = 1) => {
    const [ex, ey] = eje(t), nx = (-ey * ancho) / 2, ny = (ex * ancho) / 2, l = largo(t) * hasta;
    const bx = t.de[0] + ex * l, by = t.de[1] + ey * l;
    camino.moveTo(t.de[0] + nx, t.de[1] + ny); camino.lineTo(bx + nx, by + ny); camino.lineTo(bx - nx, by - ny); camino.lineTo(t.de[0] - nx, t.de[1] - ny); camino.closePath();
  };
  const raya = (camino, t, hasta = 1) => { const [ex, ey] = eje(t), l = largo(t) * hasta; camino.moveTo(t.de[0], t.de[1]); camino.lineTo(t.de[0] + ex * l, t.de[1] + ey * l); };

  function inicio(datos, enlace) {
    D = datos; C = D.dibujo.obras; E = enlace;
    tramos = []; capas = null; hoyos = []; gesto = null; sueltas = [];
  }

  // Los caminos de todo lo que no se mueve, rehechos solo cuando la lógica manda tramos nuevos
  function rehacer() {
    const P = () => new Path2D(), em = C.empalizada, fo = C.foso, pu = C.puerta, ca = C.caida, anchos = D.obras.anchos;
    capas = { foso: P(), fosoBorde: P(), fosoRayas: P(), fosoObra: [], base: P(), sombra: P(), estacas: em.madera.map(P), tinta: P(),
              puerta: P(), postes: P(), traza: P(), restos: P(), ceniza: P() };
    for (const t of tramos) {
      const hecho = t.estado === "obra" ? t.hecho : 1, [ex, ey] = eje(t);
      if (t.estado === "obra") raya(capas.traza, t);
      if (t.clase === "foso") {
        if (t.estado === "obra") { const c = P(); banda(c, t, anchos.foso); capas.fosoObra.push([c, hecho]); continue; }
        banda(capas.foso, t, anchos.foso);
        for (const lado of [-1, 1]) {
          const nx = (-ey * anchos.foso * lado) / 2, ny = (ex * anchos.foso * lado) / 2;
          capas.fosoBorde.moveTo(t.de[0] + nx, t.de[1] + ny); capas.fosoBorde.lineTo(t.a[0] + nx, t.a[1] + ny);
          alolargo(t, fo.rayas_cada_m, 1, (x, y, i) => {          // rayitas de tinta hacia el fondo: el talud
            const k = 1 - (fo.raya_m / anchos.foso) * (0.6 + 0.8 * suerte(t.id * 2 + lado, i));
            capas.fosoRayas.moveTo(x + nx, y + ny); capas.fosoRayas.lineTo(x + nx * k, y + ny * k);
          });
        }
        continue;
      }
      if (t.clase === "puerta") {
        if (t.estado === "obra") continue;
        banda(capas.puerta, t, pu.ancho_m);
        for (const [x, y] of [t.de, t.a]) { capas.postes.moveTo(x + pu.poste_m, y); capas.postes.arc(x, y, pu.poste_m, 0, 2 * PI); }
        continue;
      }
      if (t.estado === "caída") {                                 // lo que queda: troncos tirados (o ceniza)
        const donde = t.fuego === null ? capas.restos : capas.ceniza;
        alolargo(t, ca.restos_cada_m, 1, (x, y, i) => {
          const a = suerte(t.id, i) * PI, r = ca.resto_m * (0.5 + 0.5 * suerte(i, t.id)), q = (suerte(t.id + 7, i) - 0.5) * ca.resto_m;
          donde.moveTo(x - ey * q - Math.cos(a) * r, y + ex * q - Math.sin(a) * r); donde.lineTo(x - ey * q + Math.cos(a) * r, y + ex * q + Math.sin(a) * r);
        });
        continue;
      }
      banda(capas.base, t, em.base_m, hecho);
      alolargo(t, em.cada_m, hecho, (x, y, i) => {
        const bx = x + (suerte(t.id, i) - 0.5) * em.baile_m, by = y + (suerte(i, t.id + 3) - 0.5) * em.baile_m;
        const r = (em.estaca_m / 2) * (0.85 + 0.3 * suerte(t.id + 11, i));
        const c = capas.estacas[Math.floor(suerte(t.id + 5, i) * em.madera.length) % em.madera.length];
        c.moveTo(bx + r, by); c.arc(bx, by, r, 0, 2 * PI);
        capas.tinta.moveTo(bx + r, by); capas.tinta.arc(bx, by, r, 0, 2 * PI);
        capas.sombra.moveTo(bx + C.sombra.m[0] + r, by + C.sombra.m[1]); capas.sombra.arc(bx + C.sombra.m[0], by + C.sombra.m[1], r, 0, 2 * PI);
      });
    }
  }

  function estado(e, t) {
    if (e.obras) { tramos = e.obras; capas = null; }
    sueltas = e.abandonadas || [];
    for (const [x, y, r] of e.hoyos || []) hoyos.push({ x, y, r, t });
    if (hoyos.length > C.hoyo.max) hoyos.splice(0, hoyos.length - C.hoyo.max);
  }

  // ---- debajo de las tropas: fosos, empalizadas, restos y hoyos ----
  function suelo(g, z, t) {
    if (!C) return;
    if (!capas) rehacer();
    const fo = C.foso, em = C.empalizada, pu = C.puerta, ca = C.caida, ob = C.obra, ho = C.hoyo;
    g.lineCap = "round"; g.lineJoin = "round"; g.setLineDash([]);
    g.globalAlpha = fo.alfa; g.fillStyle = fo.fondo; g.fill(capas.foso);
    for (const [c, hecho] of capas.fosoObra) { g.globalAlpha = fo.alfa * hecho; g.fill(c); }
    g.globalAlpha = fo.borde_alfa; g.strokeStyle = fo.borde; g.lineWidth = fo.borde_m; g.stroke(capas.fosoBorde); g.stroke(capas.fosoRayas);
    g.globalAlpha = pu.suelo_alfa; g.fillStyle = pu.suelo; g.fill(capas.puerta);
    g.globalAlpha = ca.alfa; g.lineWidth = ca.grosor_m; g.strokeStyle = ca.color; g.stroke(capas.restos); g.strokeStyle = ca.ceniza; g.stroke(capas.ceniza);
    for (const h of hoyos) {                                      // el hoyo del pedrusco, que se va borrando
      const edad = t - h.t, q = 1 - edad / ho.dura_s;
      if (q <= 0) continue;
      g.globalAlpha = ho.alfa * q; g.fillStyle = ho.color;
      g.beginPath(); g.arc(h.x, h.y, h.r * ho.fondo, 0, 2 * PI); g.fill();
      g.strokeStyle = ho.color; g.lineWidth = ho.borde_m; g.beginPath(); g.arc(h.x, h.y, h.r, 0, 2 * PI); g.stroke();
      if (edad < ho.polvo_s) {
        const k = edad / ho.polvo_s;
        g.globalAlpha = ho.polvo_alfa * (1 - k); g.fillStyle = ho.polvo;
        g.beginPath(); g.arc(h.x, h.y, h.r * (0.4 + k), 0, 2 * PI); g.fill();
      }
    }
    g.globalAlpha = em.base_alfa; g.fillStyle = em.base; g.fill(capas.base);
    g.globalAlpha = C.sombra.alfa; g.fillStyle = C.sombra.color; g.fill(capas.sombra);
    g.globalAlpha = 1;
    capas.estacas.forEach((c, i) => { g.fillStyle = em.madera[i]; g.fill(c); });
    g.fillStyle = pu.poste; g.fill(capas.postes);
    g.strokeStyle = em.tinta; g.lineWidth = em.tinta_m; g.stroke(capas.tinta); g.stroke(capas.postes);
    g.globalAlpha = ob.alfa; g.strokeStyle = ob.color; g.lineWidth = ob.grosor_px / z; g.setLineDash(ob.raya_px.map((v) => v / z));
    g.stroke(capas.traza);
    g.setLineDash([]); g.globalAlpha = 1;
  }

  // Una pieza: trazos de la configuración en sus ejes (x a la derecha, y hacia donde mira)
  function trazos(g, lista, M) {
    for (const p of lista) {
      g.lineWidth = p.g || M.tinta_m; g.strokeStyle = M.colores[p.c] || M.tinta; g.fillStyle = M.colores[p.r] || "transparent";
      g.beginPath();
      if (p.linea) { g.moveTo(p.linea[0], p.linea[1]); for (let i = 2; i < p.linea.length; i += 2) g.lineTo(p.linea[i], p.linea[i + 1]); }
      else if (p.caja) g.rect(...p.caja);
      else if (p.circulo) g.arc(p.circulo[0], p.circulo[1], p.circulo[2], 0, 2 * PI);
      if (p.r) g.fill();
      g.stroke();
    }
  }

  // Dónde va la pieza `k` de una máquina de `m.piezas` en `pos`, mirando a `rumbo`
  function sitioPieza(m, pos, rumbo, k) {
    const r = (rumbo * PI) / 180, fx = Math.sin(r), fy = Math.cos(r), dx = Math.cos(r), dy = -Math.sin(r), q = k - (m.piezas - 1) / 2;
    return [pos[0] + fx * m.delante + dx * q * m.entre, pos[1] + fy * m.delante + dy * q * m.entre];
  }

  function maquina(g, u, t) {
    const i = E.info(u.id), m = i.maquina, M = C.maquina, forma = m && M.por_tipo[i.tipo];
    if (!forma || u.fuera || u.hombres <= 0 || u.pieza === false) return;      // la dotación que la ha dejado, sin ella
    const r = (u.rumbo * PI) / 180;
    const servidas = Math.min(m.piezas, Math.ceil(u.hombres / m.sirvientes));
    const v = E.vista(u);
    if (v.salvaPieza !== u.salva) { v.salvaPieza = u.salva; v.tSalva = v.salvaPieza === undefined ? -1e9 : t; }
    for (let k = 0; k < servidas; k++) {
      g.save();
      g.translate(...sitioPieza(m, u.pos, u.rumbo, k));
      g.rotate(-r);
      g.globalAlpha = C.sombra.alfa; g.fillStyle = C.sombra.color;
      g.beginPath(); g.ellipse(C.sombra.m[0], C.sombra.m[1], forma.sombra[0], forma.sombra[1], 0, 0, 2 * PI); g.fill();
      g.globalAlpha = 1;
      trazos(g, u.montada ? forma.montada : forma.desmontada, M);
      if (u.montada && forma.brazo) {                              // el brazo que salta al tirar y vuelve despacio
        const b = forma.brazo, edad = t - (v.tSalva === undefined ? -1e9 : v.tSalva);
        const k2 = edad < b.suelta_s ? edad / b.suelta_s : Math.max(0, 1 - (edad - b.suelta_s) / b.carga_s);
        const y = b.reposo + (b.tiro - b.reposo) * k2;
        trazos(g, [{ linea: [b.eje[0], b.eje[1], b.eje[0], y], g: b.g, c: b.c }, { circulo: [b.eje[0], y, b.copa], c: "tinta", r: b.c }], M);
      }
      g.restore();
    }
  }

  // Las piezas que su dotación ha dejado en el suelo: desmontadas, algo apagadas y con un aro a rayas
  // (del color de quien la está tomando, si hay alguien a su lado)
  function abandonada(g, z, a) {
    const M = C.maquina, A = M.abandonada, forma = M.por_tipo[a.tipo], m = D.maquinas[a.tipo];
    if (!forma || !m) return;
    g.globalAlpha = A.alfa;
    for (let k = 0; k < m.piezas; k++) {
      g.save(); g.translate(...sitioPieza(m, a.pos, a.rumbo, k)); g.rotate((-a.rumbo * PI) / 180);
      trazos(g, forma.desmontada, M);
      g.restore();
    }
    const [x, y] = sitioPieza(m, a.pos, a.rumbo, (m.piezas - 1) / 2), quien = a.por >= 0 && E.info(a.por);
    g.globalAlpha = A.aro_alfa; g.lineWidth = A.aro_px / z; g.setLineDash(A.raya_px.map((v) => v / z));
    g.strokeStyle = quien ? E.colores(quien.bando)[0] : A.aro;
    g.beginPath(); g.arc(x, y, A.aro_m, 0, 2 * PI); g.stroke();
    g.setLineDash([]); g.globalAlpha = 1;
  }

  // ---- encima de las tropas: las piezas de las máquinas, el fuego y el trazo de la obra que se está mandando ----
  function encima(g, z, t, paso, unidades) {
    if (!C) return;
    const F = C.fuego;
    g.lineCap = "round"; g.lineJoin = "round";
    for (const a of sueltas) abandonada(g, z, a);
    for (const u of unidades) maquina(g, u, t);
    for (const tr of tramos) {
      if (tr.estado !== "arde") continue;
      const quemado = Math.min(1, (paso - tr.fuego) / D.obras.fuego_pasos);
      alolargo(tr, F.cada_m, 1, (x, y, i) => {
        const vivo = 0.6 + 0.4 * Math.sin(t * F.ritmo + i * 2.3 + tr.id), alto = F.llama_m * (0.5 + 0.5 * quemado) * vivo;
        g.globalAlpha = F.humo_alfa; g.fillStyle = F.humo;
        g.beginPath(); g.arc(x + F.humo_m * 0.4 * Math.sin(t + i), y + alto + F.humo_m * 0.6, F.humo_m * (0.6 + 0.4 * quemado), 0, 2 * PI); g.fill();
        F.colores.forEach((color, k) => {                         // llamas: lágrimas una dentro de otra
          const a = alto * (1 - k / (F.colores.length + 1)), w = a * F.ancho;
          g.globalAlpha = F.alfa; g.fillStyle = color;
          g.beginPath(); g.moveTo(x - w, y); g.quadraticCurveTo(x - w, y + a * 0.6, x + w * 0.3 * Math.sin(t * F.ritmo * 0.7 + i), y + a);
          g.quadraticCurveTo(x + w, y + a * 0.6, x + w, y); g.quadraticCurveTo(x, y - w, x - w, y); g.fill();
        });
      });
    }
    g.globalAlpha = 1;
    if (!gesto || !gesto.a) return;
    const T = C.trazo, [x, y] = gesto.a, [corta, larga] = D.obras.largo_m;
    g.strokeStyle = g.fillStyle = T.color; g.lineWidth = T.grosor_px / z; g.globalAlpha = T.alfa;
    g.beginPath(); g.arc(x, y, T.punto_m, 0, 2 * PI); g.fill();
    g.setLineDash(T.raya_px.map((v) => v / z));
    for (const r of [corta, larga]) { g.beginPath(); g.arc(x, y, r, 0, 2 * PI); g.stroke(); }
    g.setLineDash([]);
    if (gesto.b) {                                   // arrastrando: la obra tal como saldría, y sus metros
      const [bx, by] = gesto.b, m = Math.hypot(bx - x, by - y), vale = m >= corta && m <= larga;
      g.strokeStyle = g.fillStyle = vale ? T.color : T.mal; g.lineWidth = T.obra_px / z;
      g.beginPath(); g.moveTo(x, y); g.lineTo(bx, by); g.stroke();
      g.beginPath(); g.arc(bx, by, T.punto_m, 0, 2 * PI); g.fill();
      g.save(); g.translate(bx, by); g.scale(1 / z, -1 / z);          // el rótulo, derecho y a tamaño de pantalla
      g.font = T.letra; g.textAlign = "center"; g.lineWidth = T.borde_px; g.strokeStyle = T.fondo;
      const texto = T.metros.replace("{m}", Math.round(m));
      g.strokeText(texto, 0, -T.rotulo_px); g.fillText(texto, 0, -T.rotulo_px);
      g.restore();
    }
    g.globalAlpha = 1;
  }

  // ---- el gesto: botón, primer toque (dónde empieza) y segundo (dónde acaba) ----
  function trazar(clase, uid) {
    const T = D.mando.fortificar;
    const ahora = performance.now();
    if (gesto && gesto.clase === clase && gesto.uid === uid && ahora - gesto.desde < T.doble_ms) return;   // doble toque
    if (uid === null || (gesto && gesto.clase === clase && gesto.uid === uid)) { gesto = null; return; }
    gesto = { clase, uid, a: null, desde: ahora };
    E.avisar(T.primero.replace("{clase}", T.clases[clase]), C.trazo.aviso);
  }

  // El dedo con el trazo en marcha: al apoyarlo empieza la obra (o, si ya hay principio, es su final);
  // arrastrando se ve cómo saldría; al soltar se manda. Si apenas se movió, fue un toque: queda el principio
  // puesto y se espera el segundo. Devuelve si se queda el dedo (y entonces no hay recuadro ni se mueve el mapa).
  function apoya(x, y, elegidas) {
    if (!gesto || elegidas.length !== 1 || elegidas[0] !== gesto.uid) return false;
    gesto.nuevo = !gesto.a;
    if (gesto.nuevo) gesto.a = [x, y];
    gesto.b = gesto.nuevo ? null : [x, y];
    return true;
  }
  function arrastra(x, y) {
    if (!gesto || !gesto.a) return;
    if (gesto.b || Math.hypot(x - gesto.a[0], y - gesto.a[1]) >= D.mando.fortificar.doble_m) gesto.b = [x, y];
  }
  function suelta(x, y) {
    const T = D.mando.fortificar, ahora = performance.now();
    if (!gesto || !gesto.a) return;
    const lejos = Math.hypot(x - gesto.a[0], y - gesto.a[1]) >= T.doble_m;
    if (!lejos && (gesto.nuevo || ahora - gesto.desde < T.doble_ms)) {      // un toque (o el segundo de un doble toque)
      gesto.b = null;
      if (gesto.nuevo) { gesto.desde = ahora; E.avisar(T.segundo.replace("{corta}", D.obras.largo_m[0]).replace("{larga}", D.obras.largo_m[1]), C.trazo.aviso); }
      return;
    }
    E.ordenar(["fortificar", gesto.clase, gesto.a, [x, y]], gesto.uid);
    gesto = null;
  }

  // Un toque en el campo. Devuelve si se lo queda (y entonces no elige ni mueve tropas).
  function toque(x, y, tropa, elegidas) {
    const T = D.mando.fortificar;
    if (gesto && elegidas.length === 1 && elegidas[0] === gesto.uid) {
      const ahora = performance.now();
      if (gesto.a && ahora - gesto.desde < T.doble_ms && Math.hypot(x - gesto.a[0], y - gesto.a[1]) < T.doble_m) return true;
      if (!gesto.a) {
        gesto.a = [x, y]; gesto.desde = ahora;
        E.avisar(T.segundo.replace("{corta}", D.obras.largo_m[0]).replace("{larga}", D.obras.largo_m[1]), C.trazo.aviso);
        return true;
      }
      E.ordenar(["fortificar", gesto.clase, gesto.a, [x, y]], gesto.uid);
      gesto = null;
      return true;
    }
    gesto = null;
    if (tropa || elegidas.length !== 1) return false;
    // tocar una empalizada ajena con quien sabe derribarla (o batirla con un onagro)
    const sabe = E.info(elegidas[0]).ordenes, orden = T.contra.find((o) => sabe.includes(o));
    const ajena = orden && tramos.some((t) => t.bando !== E.info(elegidas[0]).bando && (t.estado === "en pie" || t.estado === "arde") && t.clase === T.derribable && cerca(t, x, y) <= D.obras.toque_m);
    if (!ajena) return false;
    E.ordenar([orden, [x, y]], elegidas[0]);
    return true;
  }
  function cerca(t, x, y) {
    const [ex, ey] = eje(t), s = Math.max(0, Math.min(largo(t), (x - t.de[0]) * ex + (y - t.de[1]) * ey));
    return Math.hypot(x - t.de[0] - ex * s, y - t.de[1] - ey * s);
  }

  return { inicio, estado, suelo, encima, trazar, toque, apoya, arrastra, suelta, tramos: () => tramos, gesto: () => gesto };
})();
