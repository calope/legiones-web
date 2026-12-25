// Efectos: lo que hace que la batalla se note. Polvo del choque y de la carrera, astillas, tierra que
// levantan los tiros cortos, flechas clavadas en los escudos, el estandarte que cae cuando una tropa se
// rompe, el temblor de la carga, el pregón grande de la rota y los avisos tácticos con icono.
//  - Todo sale de lo que ya cuenta cada estado (`hechos`, `chispas`, `bajas`, `peleas` y las tropas).
//  - Las partículas viven en un fondo de tamaño fijo (`particulas.max`): no se crea nada por cuadro y,
//    si se llena, las nuevas pisan a las más viejas. Cada clase es una mancha pintada una vez.
//  - No lleva ningún valor propio: todo viene en `cfg` (la sección `efectos` de mando.yaml).
// La página llama: configurar (al llegar la portada), empezar (cada batalla), estado (cada estado),
// dibujar (cada cuadro, en metros) y cuadro (cada cuadro: temblor y cámara).
"use strict";

const Efectos = (() => {
  const TAU = 2 * Math.PI, CLAVE = "legiones.efectos", CAMPOS = 10;
  let E = null, D = null, entorno = null, memoria = null;
  let fondo = null, sitio = 0, vivas = 0, nacidas = 0, clases = [], manchas = [];
  let antes = new Map(), relojes = new Map(), clavadas = [], estandartes = [];
  let ahora = 0, temblor = { t0: -1e9, px: 0 }, mira = null;
  let pregones = [], pregonHasta = 0, cola = [], dichos = new Map();

  const azar = (a, b) => a + Math.random() * (b - a);
  const poner = (texto, datos) => texto.replace(/\{(\w+)\}/g, (_, k) => datos[k]);
  const $ = (id) => document.getElementById(id);

  // ---- ajustes (Opciones): temblor, sangre y seguir la acción ---------------------------------------
  function ajustes() {
    if (!E) return null;
    if (!memoria) {
      try { memoria = JSON.parse(localStorage.getItem(CLAVE) || "null"); } catch (error) { memoria = null; }
      memoria = { ...E.ajustes, ...(memoria || {}) };
    }
    return memoria;
  }
  function ajustar(cambio) {
    memoria = { ...ajustes(), ...cambio };
    try { localStorage.setItem(CLAVE, JSON.stringify(memoria)); } catch (error) { /* queda en memoria */ }
    return memoria;
  }

  // ---- las manchas: una por clase de partícula, a tinta y aguada ------------------------------------
  function mancha(c, lado) {
    const lienzo = Object.assign(document.createElement("canvas"), { width: lado, height: lado }), g = lienzo.getContext("2d");
    const r = lado / 2, n = 9, pts = [];
    for (let i = 0; i < n; i++) { const a = (i / n) * TAU, q = r * azar(0.62, 0.92); pts.push([r + Math.cos(a) * q, r + Math.sin(a) * q]); }
    const camino = () => {
      const m = (i) => [(pts[i][0] + pts[(i + 1) % n][0]) / 2, (pts[i][1] + pts[(i + 1) % n][1]) / 2];
      g.beginPath(); g.moveTo(...m(n - 1));
      for (let i = 0; i < n; i++) g.quadraticCurveTo(pts[i][0], pts[i][1], ...m(i));
      g.closePath();
    };
    const lavado = g.createRadialGradient(r * 0.85, r * 0.8, r * 0.1, r, r, r);
    lavado.addColorStop(0, c.color); lavado.addColorStop(0.7, c.color); lavado.addColorStop(1, c.tinta);
    camino(); g.fillStyle = lavado; g.globalAlpha = 0.9; g.fill();
    g.globalAlpha = 0.55; g.strokeStyle = c.tinta; g.lineWidth = Math.max(1, lado / 22); g.stroke();
    return lienzo;
  }

  function configurar(cfg, quien) {
    E = cfg; entorno = quien;
    const P = E.particulas;
    clases = Object.keys(P.clases);
    manchas = clases.map((n) => mancha(P.clases[n], P.lado_px));
    fondo = new Float32Array(P.max * CAMPOS);          // x, y, vx, vy, nace, vida, tamaño, clase, giro, tinte (bando)
    empezar(null);
  }

  function empezar(datos) {
    D = datos;
    if (fondo) fondo.fill(0);
    sitio = 0; vivas = 0; ahora = 0;
    antes = new Map(); relojes = new Map(); clavadas = []; estandartes = [];
    temblor = { t0: -1e9, px: 0 }; mira = null;
    pregones = []; pregonHasta = 0; cola = []; dichos = new Map();
    if ($("pregon")) $("pregon").hidden = true;
  }

  // ---- partículas ----------------------------------------------------------------------------------
  function nace(clase, x, y, radio, empuje = null, tinte = 0) {
    const P = E.particulas, c = P.clases[clase];
    if (nacidas >= P.por_estado) return;
    nacidas += 1;
    const i = sitio * CAMPOS, a = Math.random() * TAU, v = c.vel * azar(0.3, 1), q = Math.sqrt(Math.random()) * radio, b = Math.random() * TAU;
    sitio = (sitio + 1) % P.max;
    fondo[i] = x + Math.cos(b) * q; fondo[i + 1] = y + Math.sin(b) * q;
    fondo[i + 2] = Math.cos(a) * v + (empuje ? empuje[0] : 0); fondo[i + 3] = Math.sin(a) * v + (empuje ? empuje[1] : 0);
    fondo[i + 4] = ahora; fondo[i + 5] = azar(...c.vida); fondo[i + 6] = azar(...c.tam);
    fondo[i + 7] = clases.indexOf(clase); fondo[i + 8] = a; fondo[i + 9] = tinte;
  }
  const varias = (n, ...resto) => { for (let k = 0; k < n; k++) nace(...resto); };

  // ---- lo que pasa en cada estado ------------------------------------------------------------------
  const info = (uid) => D.unidades[uid];
  const propia = (uid) => info(uid).bando === D.mando.bando;
  const adelante = (u) => { const r = (u.rumbo * Math.PI) / 180; return [Math.sin(r), Math.cos(r)]; };

  function choque(e, por, uid, otra, fuerte) {
    const C = E.choque, a = por.get(uid), b = por.get(otra);
    if (!a) return;
    const [x, y] = b ? [(a.pos[0] + b.pos[0]) / 2, (a.pos[1] + b.pos[1]) / 2] : a.pos;
    const cuanto = fuerte ? C.fuerte : C;
    varias(cuanto.polvo, "polvo", x, y, C.radio_m);
    varias(cuanto.astillas, "astilla", x, y, C.radio_m * 0.6);
    if (!fuerte) return;
    varias(cuanto.tierra, "tierra", x, y, C.radio_m * 0.6);
    entorno.sonar(cuanto.sonido, [x, y]);
    temblar(C.temblor_px[info(uid).clase] || 0);
  }

  function rota(u) {
    const R = E.rota, i = info(u.id), [x, y] = u.pos;
    varias(R.polvo, "polvo", x, y, R.radio_m);
    estandartes.push({ x, y, t0: ahora, bando: i.bando, lado: Math.random() < 0.5 ? -1 : 1 });
    pregonar(poner(propia(u.id) ? R.pregon.propio : R.pregon.enemigo, i), propia(u.id));
  }

  function tiro([x, y, resultado, clase, uid], por) {
    const T = E.tiro, K = T.clavadas, u = por.get(uid);
    switch (resultado) {
      case "CORTO": varias(T.corto.tierra, "tierra", x, y, 0.3); varias(T.corto.polvo, "polvo", x, y, 0.3); break;
      case "IMPACTO": if (ajustes().sangre) varias(T.impacto.sangre, "sangre", x, y, 0.4); else varias(T.impacto.polvo, "polvo", x, y, 0.3); break;
      default: {                                       // parado: se clava en los escudos de quien se cubre, o salta en astillas
        const cubierta = u && (u.escudos || K.formaciones.includes(u.formacion)) && K.clases.includes(D.clases[clase]);
        if (!cubierta) { varias(T.parado.astillas, "astilla", x, y, 0.3); break; }
        const dx = x - u.pos[0], dy = y - u.pos[1], lejos = Math.hypot(dx, dy) || 1, k = Math.min(1, K.radio_m / lejos) * azar(0.25, 1);
        clavadas.push({ uid, dx: dx * k, dy: dy * k, a: azar(-0.6, 0.6), t0: ahora });
        if (clavadas.length > K.max) clavadas.shift();
      }
    }
  }

  function estela(u, i, v) {
    const S = E.estela, corre = u.corriendo || u.rota;
    if (!corre && !S.al_paso.includes(i.clase)) return;
    if (Math.hypot(u.pos[0] - v.pos[0], u.pos[1] - v.pos[1]) < S.mueve_m) return;
    const cada = S.cada_s[i.clase] * (corre ? 1 : 2), toca = relojes.get(u.id) || 0;
    if (ahora < toca) return;
    relojes.set(u.id, ahora + cada);
    const [ax, ay] = adelante(u), lado = azar(-S.ancho_m, S.ancho_m);
    nace("polvo", u.pos[0] - ax * S.atras_m + ay * lado, u.pos[1] - ay * S.atras_m - ax * lado, 0.6, [-ax * 0.8, -ay * 0.8]);
  }

  // `t`: el reloj de la animación (segundos de batalla; no corre en pausa)
  function estado(e, t, sacudir = null) {
    if (!E || !D) return;
    ahora = t; nacidas = 0;
    const por = new Map(e.unidades.map((u) => [u.id, u])), vistos = new Set();
    for (const [tipo, uid, otra] of e.hechos || []) {
      const u = por.get(uid);
      switch (tipo) {
        case "CARGA": choque(e, por, uid, otra, true); if (sacudir && por.has(otra)) sacudir(por.get(otra)); vistos.add(`${Math.min(uid, otra)}-${Math.max(uid, otra)}`); break;
        case "ROTA": if (u) rota(u); break;
        default: break;
      }
      if (u && E.seguir.sucesos.includes(tipo) && ajustes().seguir) mira = { x: u.pos[0], y: u.pos[1], t0: performance.now() };
      avisarDe(tipo, uid);
    }
    for (const [tipo, uid, otra] of e.hechos || []) {             // el contacto sin carga: una sola nube por pareja
      const par = `${Math.min(uid, otra)}-${Math.max(uid, otra)}`;
      if (tipo !== "CONTACTO" || otra === null || vistos.has(par)) continue;
      vistos.add(par);
      choque(e, por, uid, otra, false);
      if (sacudir) [uid, otra].forEach((id) => por.has(id) && sacudir(por.get(id)));
    }
    // mientras siguen trabadas, algo de polvo en cada pelea
    const Pe = E.pelea;
    e.peleas.forEach(([x, y], k) => {
      const clave = `p${k}`, toca = relojes.get(clave) || 0;
      if (ahora < toca) return;
      relojes.set(clave, ahora + Pe.cada_s * azar(0.7, 1.3));
      varias(Pe.polvo, "polvo", x, y, Pe.radio_m);
    });
    for (const u of e.unidades) {
      const i = info(u.id), v = antes.get(u.id);
      if (u.fuera || !u.hombres) continue;
      if (v) {
        estela(u, i, v);
        if (u.pila < v.pila && propia(u.id)) avisarDe("PILA", u.id);
      }
      antes.set(u.id, { pos: u.pos, pila: u.pila });
    }
    const B = E.baja, colores = Object.keys(entorno.bandos);
    for (const [x, y, uid] of e.bajas) {
      if (Math.random() < B.escudo) nace("escudo", x, y, 0.6, null, 1 + colores.indexOf(info(uid).bando));
      if (ajustes().sangre) varias(B.sangre, "sangre", x, y, 0.5);
    }
    for (const c of e.chispas) tiro(c, por);
    const K = E.tiro.clavadas, R = E.rota.estandarte;
    clavadas = clavadas.filter((c) => ahora - c.t0 < K.vida_s && por.has(c.uid) && !por.get(c.uid).rota);
    estandartes = estandartes.filter((s) => ahora - s.t0 < R.cae_s + R.queda_s);
  }

  // ---- dibujo (en metros, con la y hacia arriba) -----------------------------------------------------
  function dibujar(g, t, zoom, unidades) {
    if (!E || !D) return;
    ahora = Math.max(ahora, t);
    const P = E.particulas, dt = 1 / 30;
    vivas = 0;
    if (zoom >= P.desde_zoom) {
      const cs = clases.map((n) => P.clases[n]), bandos = Object.values(entorno.bandos);
      for (let i = 0; i < fondo.length; i += CAMPOS) {
        const vida = fondo[i + 5], q = (t - fondo[i + 4]) / vida;
        if (!vida || q >= 1 || q < 0) { fondo[i + 5] = 0; continue; }
        vivas += 1;
        const c = cs[fondo[i + 7]], frena = Math.max(0, 1 - c.frena * dt);
        if (!entorno.pausa()) { fondo[i] += fondo[i + 2] * dt; fondo[i + 1] += fondo[i + 3] * dt; fondo[i + 2] *= frena; fondo[i + 3] *= frena; }
        const x = fondo[i], y = fondo[i + 1], tam = fondo[i + 6] * (1 + c.crece * q);
        g.globalAlpha = c.alfa * (q < 0.15 ? q / 0.15 : 1 - (q - 0.15) / 0.85);
        if (c.raya) {                                   // astilla: una raya que gira
          const a = fondo[i + 8] + q * 5, dx = Math.cos(a) * tam / 2, dy = Math.sin(a) * tam / 2;
          g.strokeStyle = c.tinta; g.lineWidth = c.raya * 1.8; g.lineCap = "round";
          g.beginPath(); g.moveTo(x - dx, y - dy); g.lineTo(x + dx, y + dy); g.stroke();
          g.strokeStyle = c.color; g.lineWidth = c.raya;
          g.beginPath(); g.moveTo(x - dx, y - dy); g.lineTo(x + dx, y + dy); g.stroke();
        } else if (c.bando) {                           // escudo tirado: del color de su bando
          g.fillStyle = (bandos[fondo[i + 9] - 1] || [c.color])[0]; g.strokeStyle = c.tinta; g.lineWidth = tam * 0.14;
          g.beginPath(); g.ellipse(x, y, tam / 2, tam / 3, fondo[i + 8], 0, TAU); g.fill(); g.stroke();
        } else g.drawImage(manchas[fondo[i + 7]], x - tam / 2, y - tam / 2, tam, tam);
      }
    }
    g.globalAlpha = 1;
    // flechas y pila clavados en los escudos de la tropa que se cubre
    const K = E.tiro.clavadas, por = new Map(unidades.map((u) => [u.id, u]));
    g.lineCap = "round";
    for (const c of clavadas) {
      const u = por.get(c.uid);
      if (!u) continue;
      const [cx, cy] = entorno.centro(u), x = cx + c.dx, y = cy + c.dy, queda = K.vida_s - (t - c.t0);
      const a = Math.atan2(c.dy, c.dx) + c.a, dx = Math.cos(a) * K.largo_m, dy = Math.sin(a) * K.largo_m;
      g.globalAlpha = Math.max(0, Math.min(1, queda / K.funde_s));
      g.strokeStyle = K.color; g.lineWidth = K.grosor_m;
      g.beginPath(); g.moveTo(x, y); g.lineTo(x + dx, y + dy); g.stroke();
      g.strokeStyle = K.pluma; g.lineWidth = K.pluma_m;
      g.beginPath(); g.moveTo(x + dx * 0.78, y + dy * 0.78); g.lineTo(x + dx, y + dy); g.stroke();
    }
    // estandartes que caen y quedan en el suelo
    const R = E.rota.estandarte;
    for (const s of estandartes) {
      const edad = t - s.t0, k = Math.min(1, edad / R.cae_s), a = Math.PI / 2 - s.lado * (Math.PI / 2) * k * k;
      const px = s.x + Math.cos(a) * R.asta_m, py = s.y + Math.sin(a) * R.asta_m, [pw, ph] = R.paño_m;
      const [color, borde] = entorno.bandos[s.bando] || Object.values(entorno.bandos)[0];
      g.globalAlpha = Math.max(0, Math.min(1, (R.cae_s + R.queda_s - edad) / R.funde_s));
      g.strokeStyle = R.asta; g.lineWidth = R.grosor_m;
      g.beginPath(); g.moveTo(s.x, s.y); g.lineTo(px, py); g.stroke();
      g.save(); g.translate(px, py); g.rotate(a - Math.PI / 2);
      g.fillStyle = color; g.strokeStyle = borde; g.lineWidth = R.grosor_m * 0.7;
      g.beginPath(); g.rect(-pw / 2, -ph, pw, ph); g.fill(); g.stroke();
      g.restore();
    }
    g.globalAlpha = 1;
  }

  // ---- temblor y cámara ------------------------------------------------------------------------------
  function temblar(px) {
    if (!px || !ajustes().temblor) return;
    temblor = { t0: performance.now(), px: Math.max(px, temblorVivo()) };
  }
  function temblorVivo() {
    const q = (performance.now() - temblor.t0) / (E.temblor.dura_s * 1000);
    return q >= 1 || q < 0 ? 0 : temblor.px * (1 - q);
  }
  // Cada cuadro: mueve el lienzo lo que tiemble y, con «seguir la acción», lleva la cámara al último suceso
  function cuadro(lienzo, camara) {
    if (!E) return;
    const px = temblorVivo(), fase = (performance.now() / 1000) * E.temblor.hz * TAU;
    const quiere = px ? `translate(${(Math.sin(fase) * px).toFixed(1)}px, ${(Math.cos(fase * 1.3) * px).toFixed(1)}px)` : "";
    if (lienzo.style.transform !== quiere) lienzo.style.transform = quiere;
    if (!mira) return;
    const q = (performance.now() - mira.t0) / (E.seguir.s * 1000);
    if (q >= 1) { mira = null; return; }
    camara.x += (mira.x - camara.x) * 0.12; camara.y += (mira.y - camara.y) * 0.12;
  }

  // ---- el pregón: una frase grande y breve en mitad de la pantalla ------------------------------------
  function pregonar(texto, propio) {
    const R = E.rota.pregon;
    if (pregones.length < R.cola) pregones.push({ texto, propio });
    if (performance.now() >= pregonHasta) siguientePregon();
  }
  function siguientePregon() {
    const caja = $("pregon"), p = pregones.shift();
    if (!caja) return;
    if (!p) { caja.hidden = true; return; }
    caja.hidden = true; void caja.offsetWidth;          // vuelve a empezar la animación
    caja.textContent = p.texto;
    caja.className = p.propio ? "propio" : "enemigo";
    caja.style.animationDuration = `${E.rota.pregon.dura_s}s`;
    caja.hidden = false;
    pregonHasta = performance.now() + E.rota.pregon.dura_s * 1000;
    setTimeout(siguientePregon, E.rota.pregon.dura_s * 1000);
  }

  // ---- avisos tácticos: icono y frase corta, en cola ---------------------------------------------------
  const callado = (tipo) => !!E && (tipo in E.avisos.lista || E.avisos.calla.includes(tipo));        // la página no repite con su aviso de texto lo que sale aquí
  function avisarDe(tipo, uid) {
    const A = E.avisos, a = A.lista[tipo];
    if (!a) return;
    const mia = propia(uid), texto = mia ? a.propio : a.enemigo;
    if (!texto) return;
    const frase = poner(texto, info(uid)), dicho = dichos.get(frase) || -1e9;
    if (performance.now() - dicho < A.repite_s * 1000) return;
    dichos.set(frase, performance.now());
    if (cola.length < A.cola) cola.push({ frase, icono: a.icono, tono: a.tono[mia ? 0 : 1] });
    sacarAviso();
  }
  function sacarAviso() {
    const A = E.avisos, caja = $("avisos");
    if (!caja) return;
    while (cola.length && caja.querySelectorAll(".tactico").length < A.max) {
      const a = cola.shift(), e = document.createElement("div");
      e.className = `aviso tactico ${a.tono}`;
      e.style.background = A.tonos[a.tono];
      e.append(entorno.icono(a.icono), Object.assign(document.createElement("span"), { textContent: a.frase }));
      caja.append(e);
      setTimeout(() => { e.remove(); sacarAviso(); }, A.dura_s * 1000);
    }
  }

  return { configurar, empezar, estado, dibujar, cuadro, ajustes, ajustar, callado, temblar,
    espera_fin: () => E.fin.espera_s, textos: () => E.textos,
    cuenta: () => ({ particulas: vivas, clavadas: clavadas.length, estandartes: estandartes.length }) };
})();
