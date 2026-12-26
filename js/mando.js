// Mando en vivo: enseña la campaña y el parte de cada misión, dibuja el estado que manda el
// obrero (la lógica: el núcleo de Swift en WebAssembly o Python en Pyodide) y le pasa las órdenes del jugador. La campaña (misiones ganadas y
// tropas veteranas) se guarda en localStorage como JSON; quien la entiende es la lógica. Todos los colores, tamaños y textos llegan en `D` (YAML de la lógica,
// de la vista cenital y de config/mando.yaml); aquí no hay cifras de juego.
"use strict";

const $ = (id) => document.getElementById(id);
const lienzo = $("campo");
const ctx = lienzo.getContext("2d");
const VERSION = new URL(document.currentScript.src).search;    // «?v=…» que pone el despliegue: el obrero y el paquete, de la misma
const NUCLEO = new URLSearchParams(location.search).get("nucleo");   // ?nucleo=python: la lógica de Python (Pyodide), para comparar
const obrero = new Worker(`js/obrero.js${VERSION}${NUCLEO ? `${VERSION ? "&" : "?"}nucleo=${encodeURIComponent(NUCLEO)}` : ""}`);
const PI = Math.PI;
const SOLDADO = 5, VUELO = 9;                       // columnas de las tablas del puente
const GIRO_PAPEL = [0, -PI / 2, PI / 2, PI, 0];     // hacia dónde mira cada papel bajo techo
const BAJO_TECHO = [false, false, false, false, true];

let D = null;                 // lo que no cambia: fichas, formaciones, mapa, colores
let V = null, DB = null;      // atajos: D.vista y D.dibujo
let estado = null;            // último estado recibido
let vuelo = new Float32Array(0);
let terreno = null, marcas = null, ctxMarcas = null;   // terreno: lo que devuelve Terreno.pintar (js/terreno.js)
let fichaMision = 0;          // cambia con cada misión: el terreno que tarda en pintarse no pisa al de la siguiente
const figuras = new Map();    // uid·4096 + soldado -> {x, y, mx, my, papel, fila, vez}
const radios = new Map();     // uid -> radio de la tropa (m)
let destellos = [];           // {x, y, color, hasta}
let peanas = false;           // dibujo.estilo es «peana» y sus hojas están pintadas (js/peana.js)
let hojas = null;             // las hojas de figuras de la misión (js/figuras.js) si dibujo.estilo es «figuras»
const vistas = new Map();     // uid -> lo que la vista recuerda de la tropa (sus figuras, su centro, su lienzo guardado…)
let caidos = [];              // {x, y, giro, pieza}: los caídos que de cerca se dibujan como figura tumbada
let tAnim = 0;                // el reloj de las animaciones (s; se para con la pausa)
let lente = { k: 1, tx: 0, ty: 0 };   // de metros a píxeles del lienzo en este cuadro
let camara = { x: 0, y: 0, z: 4 };
let encuadrada = false;
let elegida = null;           // uid de la tropa elegida
let fichaDe = null;           // con qué (tropa o grupo) se montaron los botones
let varias = [];              // uids de las tropas elegidas a la vez (si es una sola, va en `elegida`)
let grupoElegido = 0;         // id del grupo elegido (0: ninguno)
let modoVarias = false;       // «Varias»: tocar una tropa la añade o la quita y arrastrar traza un recuadro
let recuadro = null;          // [x0, y0, x1, y1] en px mientras se arrastra el recuadro
let firmaGrupos = "";         // con qué grupos se montaron sus botones
let trasDisolver = [];        // las tropas del grupo que se está disolviendo: quedan elegidas
let sobre = null;             // uid de la tropa bajo el dedo o el ratón (para enseñar sus radios de acción)
let retratoDe = "";           // de qué es el retrato pintado en la ficha
let trasPortada = "titulo";   // la pantalla que se enseña cuando llega la portada
let pantallaActual = "carga";
let pausa = false, velocidad = 0, finVisto = false;
let pasoVisto = 0, vez = 0, antesCuadro = 0;
const medidas = [];           // [ms, paso] para saber los pasos por segundo que salen
let costePaso = 0;            // ms de Python por paso (media móvil)
let costeCuadro = 0;          // ms que cuesta dibujar un cuadro (media móvil)
let P = null;                 // la portada: misiones, campaña y textos
let misionVista = null;       // misión del parte abierto
let memoria = "";             // la campaña, si el navegador no deja usar localStorage

// ---- utilidades ------------------------------------------------------------------------------
const mandar = (tipo, cosas = {}) => obrero.postMessage({ tipo, ...cosas });
const unidad = (uid) => estado && estado.unidades.find((u) => u.id === uid);
const info = (uid) => D.unidades[uid];
const colores = (bando) => V.bandos[bando] || V.bandos.otro;
const viva = (u) => !!u && !u.fuera && u.hombres > 0;
const reloj = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s) % 60).padStart(2, "0")}`;
const poner = (texto, datos) => texto.replace(/\{(\w+)\}/g, (_, k) => datos[k]);

// ---- la campaña guardada ---------------------------------------------------------------------
const CLAVE = "legiones.campana";
function leerCampana() {
  try { return localStorage.getItem(CLAVE) || memoria; } catch (error) { return memoria; }
}
function guardarCampana(texto) {
  memoria = texto;
  try { localStorage.setItem(CLAVE, texto); } catch (error) { /* modo privado o sin permiso: queda en memoria */ }
}
function borrarCampana() {
  memoria = "";
  try { localStorage.removeItem(CLAVE); } catch (error) { /* nada que borrar */ }
}
// La dificultad elegida (clave del nivel) se guarda igual; si no hay ninguna, la lógica pone la suya
const CLAVE_DIFICULTAD = "legiones.dificultad";
let dificultad = "";
function leerDificultad() {
  try { return localStorage.getItem(CLAVE_DIFICULTAD) || dificultad; } catch (error) { return dificultad; }
}
function guardarDificultad(clave) {
  dificultad = clave;
  try { localStorage.setItem(CLAVE_DIFICULTAD, clave); } catch (error) { /* queda en memoria */ }
}
// La campaña que se mira (clave de las que ofrece la lógica) se guarda igual
const CLAVE_ELEGIDA = "legiones.campana_elegida";
let campanaElegida = "";
function leerElegida() {
  try { return localStorage.getItem(CLAVE_ELEGIDA) || campanaElegida; } catch (error) { return campanaElegida; }
}
function guardarElegida(clave) {
  campanaElegida = clave;
  try { localStorage.setItem(CLAVE_ELEGIDA, clave); } catch (error) { /* queda en memoria */ }
}
// La batalla aleatoria que se está preparando: {modo, tamano, semilla, campana: {semilla, n, etapa}}. La
// campaña aleatoria es su semilla y su número de batallas; `etapa` es la que toca (n = completada).
const CLAVE_ALEATORIA = "legiones.aleatoria";
let aleatoriaMemoria = "";
const nuevaSemilla = () => Math.floor(Math.random() * P.portada.aleatoria.semilla_max);
function leerAleatoria() {
  let dato = null;
  try { dato = JSON.parse(localStorage.getItem(CLAVE_ALEATORIA) || aleatoriaMemoria || "null"); } catch (error) { dato = null; }
  const A = P.aleatoria, vale = dato && Number.isFinite(dato.semilla) && dato.campana && Number.isFinite(dato.campana.semilla);
  if (vale) return { ...dato, tamano: A.tamanos.some((t) => t.clave === dato.tamano) ? dato.tamano : A.defecto };
  // la primera vez se sortean las semillas y se guardan: la que se enseña es la que se juega
  return guardarAleatoria({ modo: P.portada.aleatoria.modo, tamano: A.defecto, semilla: nuevaSemilla(), campana: { semilla: nuevaSemilla(), n: A.batallas, etapa: 0 } });
}
function guardarAleatoria(dato) {
  aleatoriaMemoria = JSON.stringify(dato);
  try { localStorage.setItem(CLAVE_ALEATORIA, aleatoriaMemoria); } catch (error) { /* queda en memoria */ }
  return dato;
}
const pedirPortada = (abrir = null) => mandar("portada", { guardado: leerCampana(), dificultad: leerDificultad(), campana: leerElegida(), abrir });
const mia = (uid) => info(uid).bando === D.mando.bando;
const grupo = (gid) => (estado && estado.grupos.find((g) => g.id === gid)) || null;
const manda = (u) => viva(u) && !u.rota && mia(u.id);          // tropa propia que obedece
// Las tropas a las que va la orden: las del grupo elegido, las «varias» o la única elegida (si es propia)
function elegidas() {
  if (!estado) return [];
  const g = grupo(grupoElegido);
  if (g) return g.miembros.filter((uid) => manda(unidad(uid)));
  if (varias.length) return varias.filter((uid) => manda(unidad(uid)));
  return elegida !== null && viva(unidad(elegida)) && mia(elegida) ? [elegida] : [];
}

// Dos números fijos de -1 a 1 para cada cosa (desorden de un soldado, dónde cae un tiro)
function azar(a, b) {
  let h = (Math.imul(a | 0, 73856093) ^ Math.imul(b | 0, 19349663)) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
  return [((h & 0xffff) / 0x7fff) - 1, ((h >>> 16) / 0x7fff) - 1];
}

const aPantalla = (x, y) => [innerWidth / 2 + (x - camara.x) * camara.z, innerHeight / 2 - (y - camara.y) * camara.z];
// Las muestras grabadas: se piden sin esperar; si no llegan, suena el sintetizado de siempre
fetch("muestras.json").then((r) => (r.ok ? r.json() : null)).then((m) => { Altavoz.muestras(m); ponerCreditos(); }).catch(() => {});
const oyente = () => ({ x: camara.x, y: camara.y, z: camara.z, ancho: innerWidth, alto: innerHeight });   // para el sonido
const aMundo = (px, py) => [camara.x + (px - innerWidth / 2) / camara.z, camara.y - (py - innerHeight / 2) / camara.z];

// ---- mensajes del obrero ---------------------------------------------------------------------
const recibir = {
  carga: (m) => { $("carga-texto").textContent = m.texto; },
  error: (m) => {
    $("carga").hidden = false;
    $("carga").classList.add("error");
    $("carga-texto").textContent = m.texto;
  },
  listo: () => pedirPortada(),
  portada: (m) => {
    P = JSON.parse(m.texto);
    Iconos.configurar(P.iconos);
    ponerBarra();
    ponerMenu();
    Altavoz.configurar(P.sonido, oyente);
    Efectos.configurar(P.efectos, { sonar: (nombre, donde) => Altavoz.tocar(nombre, donde), icono: (nombre) => Iconos.svg(nombre),
      pausa: () => pausa, centro: (u) => u.pos, get bandos() { return V.bandos; } });
    ponerEfectos();
    ponerCreditos();
    Altavoz.portada();
    Terreno.cargar(P.terreno);                    // el arte del terreno se baja mientras se mira la portada
    pintarPortada();
    const abrir = m.abrir && P.misiones.find((x) => x.nombre === m.abrir && x.abierta);
    if (abrir) mostrarParte(abrir); else if (trasPortada === "aleatoria") abrirAleatoria(); else pantalla(trasPortada);
  },
  parte: (m) => {                                   // el parte de la batalla (o de la campaña) aleatoria pedida
    if (JSON.stringify(m.pedido) !== parteEsperado) return;     // ya se ha pedido otra cosa
    parteAleatorio = { clase: m.clase, dato: JSON.parse(m.texto) };
    pintarAleatoria();
  },
  inicio: (m) => {
    D = JSON.parse(m.texto);
    V = D.vista;
    DB = D.dibujo;
    terreno = null;
    figuras.clear();
    radios.clear();
    prepararFiguras();
    Obras.inicio(D, { info, ordenar, avisar, vista: vistaDe, colores });
    destellos = [];
    medidas.length = 0;
    estado = null;
    encuadrada = finVisto = false;
    elegida = fichaDe = recuadro = sobre = null;
    retratoDe = "";
    for (const [clave, texto] of Object.entries(D.mando.ficha.secciones)) $(`f-${clave}`).dataset.titulo = texto;
    $("f-barras").replaceChildren();
    varias = []; grupoElegido = 0; modoVarias = false; firmaGrupos = "";
    $("fin").hidden = true;
    $("avisos").textContent = "";
    montarTropas();
    ponerBarra();
    $("o-titulo").textContent = D.mision.titulo;
    Altavoz.inicio(D, new Uint8Array(m.terreno || 0));
    Efectos.empezar(D);
    const ficha = ++fichaMision, datos = D;
    Terreno.cargar(DB.terreno).then(() => {       // la batalla se enseña con el terreno ya pintado
      if (ficha !== fichaMision || datos !== D) return;
      pintarTerreno(new Uint8Array(m.terreno), new Float32Array(m.altura));
      pantalla("batalla");
    });
  },
  estado: (m) => {
    const e = JSON.parse(m.texto);
    if (e.nuevas) {                                 // tropas que salen en plena batalla (una máquina tomada): su ficha, antes que nada
      Object.assign(D.unidades, e.nuevas);
      montarTropas();
      if (DB.estilo === "figuras") prepararFiguras();
    }
    estado = e;
    vuelo = new Float32Array(m.vuelo);
    tomarSoldados(e, new Float32Array(m.soldados));
    anotarEstado(e);
    Obras.estado(e, tAnim);
    e.bajas.forEach(([x, y, uid, herido]) => { marcarCaido(x, y, uid, herido); const u = peanas && unidad(uid); if (u) Peana.baja(u, x, y, tAnim); });
    e.chispas.forEach(([x, y, clase]) => chispa(x, y, clase));
    e.avisos.forEach(([uid, texto, tipo]) => Efectos.callado(tipo) || avisar(`${info(uid).nombre}: ${texto}`, colores(info(uid).bando)[0]));
    Efectos.estado(e, tAnim, peanas ? (u) => Peana.choque(u, tAnim) : null);
    Altavoz.estado(e, D);
    if (m.pasos) {
      costePaso += (m.ms / m.pasos - costePaso) * (costePaso ? 0.1 : 1);
      medidas.push([performance.now(), e.paso]);
      while (medidas.length > 2 && medidas[0][0] < performance.now() - 3000) medidas.shift();
    }
    ponerInstructor();
    if (!encuadrada) encuadrar();
    if (e.fin && !finVisto) mostrarFin(e.fin);            // el pliego sale un poco después: antes, el júbilo de los que vencen
    if (elegida !== null && !viva(unidad(elegida))) elegir(null);
    if (grupoElegido && !grupo(grupoElegido)) elegir(null);                  // el grupo ya no existe
    if (varias.length && elegidas().length < varias.length) elegirVarias(varias);   // alguna ha caído o se ha roto
    ponerPanel();
    ponerObjetivos();
  },
  respuesta: (m) => {
    Altavoz.orden(m.hecho);
    if (!m.hecho && D) avisar(`${info(m.unidad).nombre}: ${m.motivo}`, DB.aviso.rechazo);
  },
  mandado: (m) => {                                 // respuesta a una orden a varias tropas o sobre un grupo
    Altavoz.orden(m.hecho);
    if (!m.hecho && D) avisar(m.motivo, DB.aviso.rechazo);
    if (m.grupo) { modoVarias = false; elegirGrupo(m.grupo); }
    if (m.hecho && m.orden[0] === "disolver") elegirVarias(trasDisolver);     // las tropas del grupo siguen elegidas
  },
  medida: (m) => { window.mando.medida = m; },
};
obrero.onmessage = (e) => recibir[e.data.tipo](e.data);
obrero.onerror = (e) => recibir.error({ texto: e.message });

function tomarSoldados(e, tabla) {
  vez += 1;
  let i = 0;
  for (const u of e.unidades) {
    const f = D.formaciones[u.formacion];
    const multiplo = u.rota ? V.movimiento.desorden_rota : 1;
    const desorden = (u.rota && !f.desorden ? D.formaciones.masa.desorden : f.desorden) * multiplo;
    const r = (u.rumbo * PI) / 180;
    const ax = Math.sin(r), ay = Math.cos(r);
    let radio = 0;
    for (let k = 0; k < u.n; k++, i += SOLDADO) {
      const id = tabla[i + 4], clave = u.id * 4096 + id;
      let mx = tabla[i], my = tabla[i + 1];
      radio = Math.max(radio, Math.hypot(mx - u.pos[0], my - u.pos[1]));
      if (desorden) {
        const [a, b] = azar(u.id + 1, id);
        mx += u.rota ? a * desorden : ay * a * desorden - ax * Math.abs(b) * desorden;
        my += u.rota ? b * desorden : -ax * a * desorden - ay * Math.abs(b) * desorden;
      }
      const fig = figuras.get(clave) || { x: mx, y: my };
      fig.mx = mx; fig.my = my; fig.papel = tabla[i + 2]; fig.fila = tabla[i + 3]; fig.vez = vez; fig.uid = u.id; fig.id = id;
      figuras.set(clave, fig);
    }
    radios.set(u.id, radio);
  }
  for (const [clave, fig] of figuras) if (fig.vez !== vez) figuras.delete(clave);
}

// ---- terreno (se pinta una vez) --------------------------------------------------------------
function pintarTerreno(celdas, alturas) {
  const m = D.mapa;
  terreno = Terreno.pintar(D, celdas, alturas);
  window.mando.pintado = terreno.ms;
  // las marcas (caídos, tiros cortos) van en otro lienzo igual, en metros con la y hacia arriba
  const k = terreno.K;
  marcas = document.createElement("canvas");
  marcas.width = terreno.W; marcas.height = terreno.H;
  ctxMarcas = marcas.getContext("2d");
  ctxMarcas.setTransform(k, 0, 0, -k, -m.origen[0] * k, terreno.H + m.origen[1] * k);
  ctxMarcas.lineCap = "round";
}

// El que cae: una raya en la capa de marcas y, de cerca, una figura tumbada. El herido no se queda en el
// campo (se retira): solo deja una raya más clara (`herido_marca`).
function marcarCaido(x, y, uid, herido = 0) {
  const [a] = azar(x * 100, y * 100), k = V.tamanos.cadaver, ang = a * PI;
  if (hojas && D.unidades[uid] && !herido) {       // de cerca, una figura tumbada (de las de su tropa)
    const piezas = hojas.cerca.caidos[claveFigura(info(uid))];
    caidos.push({ x, y, giro: ang, pieza: piezas[caidos.length % piezas.length] });
    if (caidos.length > DB.figuras.caido.max) caidos.shift();
  }
  ctxMarcas.strokeStyle = herido ? DB.herido_marca.color : V.cadaver;
  ctxMarcas.lineWidth = DB.cadaver_grosor * (herido ? DB.herido_marca.grosor : 1);
  ctxMarcas.beginPath();
  ctxMarcas.moveTo(x - k * Math.cos(ang), y - k * Math.sin(ang));
  ctxMarcas.lineTo(x + k * Math.cos(ang), y + k * Math.sin(ang));
  ctxMarcas.stroke();
}

function chispa(x, y, clase) {
  const ahora = performance.now();
  const color = { PARADO: V.chispa_parado, COTA: V.chispa_parado, IMPACTO: V.chispa_impacto }[clase];
  if (color) {
    destellos.push({ x, y, color, hasta: ahora + DB.chispa.dura_s * 1000 });
    return;
  }
  const k = DB.corto.lado;                       // corto: queda clavado en el suelo
  ctxMarcas.strokeStyle = V.proyectiles.sombra;
  ctxMarcas.lineWidth = DB.corto.grosor;
  ctxMarcas.beginPath();
  ctxMarcas.moveTo(x - k, y - k); ctxMarcas.lineTo(x + k, y + k);
  ctxMarcas.moveTo(x - k, y + k); ctxMarcas.lineTo(x + k, y - k);
  ctxMarcas.stroke();
}

// ---- dibujo ----------------------------------------------------------------------------------
function ajustarLienzo() {
  const dpr = Math.min(devicePixelRatio || 1, 2);
  lienzo.width = Math.round(innerWidth * dpr);
  lienzo.height = Math.round(innerHeight * dpr);
}
addEventListener("resize", ajustarLienzo);
new ResizeObserver(() => { $("bajo-barra").style.top = `${$("barra").offsetHeight + 6}px`; }).observe($("barra"));
ajustarLienzo();

function encuadrar() {
  const vivas = estado.unidades.filter(viva);
  if (!vivas.length) return;
  const sitios = [...vivas.map((u) => u.pos), ...(estado.leccion ? estado.leccion.puntos : [])];   // y lo que señalará el instructor
  const xs = sitios.map((p) => p[0]), ys = sitios.map((p) => p[1]);
  const g = DB.encuadre.margen_m;
  const [x0, x1, y0, y1] = [Math.min(...xs) - g, Math.max(...xs) + g, Math.min(...ys) - g, Math.max(...ys) + g];
  const arriba = $("barra").offsetHeight + $("instructor").offsetHeight;        // el instructor de la práctica también tapa
  const alto = innerHeight - arriba - (innerWidth < 900 ? $("panel").offsetHeight : 0);
  const z = Math.min(innerWidth / (x1 - x0), alto / (y1 - y0));
  camara.z = Math.max(DB.encuadre.zoom_min, Math.min(DB.encuadre.zoom_max, z));
  const corrido = innerWidth < 900 ? ($("panel").offsetHeight - arriba) / 2 / camara.z : 0;
  camara.x = (x0 + x1) / 2;
  camara.y = (y0 + y1) / 2 - corrido;
  encuadrada = true;
}

// Zonas de los objetivos: un círculo a rayas en el suelo (verde cuando el objetivo está cumplido)
function dibujarZonas() {
  const zo = DB.zona, z = camara.z;
  D.mision.zonas.forEach(([x, y, r, k]) => {              // k: el objetivo al que pertenece
    ctx.strokeStyle = ctx.fillStyle = estado.mision.objetivos[k].hecho ? zo.hecha : zo.color;
    ctx.lineWidth = zo.grosor_px / z;
    ctx.globalAlpha = zo.relleno;
    ctx.beginPath(); ctx.arc(x, y, r, 0, 2 * PI); ctx.fill();
    ctx.globalAlpha = 1;
    ctx.setLineDash(zo.raya_px.map((v) => v / z));
    ctx.stroke();
    ctx.setLineDash([]);
  });
}

function mirada(u, f, papel) {
  let r = (u.rumbo * PI) / 180, techo = f.techo;
  const man = u.maniobra;
  if (man) {
    const hecho = 1 - man[1] / man[3];
    const giro = { encarar: (man[2] === "derecha" ? PI : -PI) / 2, media_vuelta: PI }[man[0]] || 0;
    r += giro * hecho;
    if (man[0] === "formar") techo = D.formaciones[man[2]].techo && hecho > 0.5;
  }
  if (!techo) return [r, u.escudos && papel !== 0];
  return [r + GIRO_PAPEL[papel], BAJO_TECHO[papel]];
}

// Cada soldado persigue su hueco sin saltos. De paso se anotan las figuras de la tropa y su centro.
function moverTropa(u, pasos) {
  const i = info(u.id), mv = V.movimiento, v = vistaDe(u), anda = DB.figuras.mueve_m;
  const tope = (u.rota || u.corriendo ? mv.tope_corriendo : mv.tope) * pasos;
  const fraccion = 1 - Math.pow(1 - mv.fraccion, pasos);
  let cx = 0, cy = 0;
  v.figs.length = 0;
  for (let s = 0; s < i.n; s++) {
    const fig = figuras.get(u.id * 4096 + s);
    if (!fig) continue;
    const dx = fig.mx - fig.x, dy = fig.my - fig.y, n = Math.hypot(dx, dy);
    fig.anda = n > anda;
    if (n <= tope || n === 0) { fig.x = fig.mx; fig.y = fig.my; }
    else if (pasos > 0) {
      const k = Math.max(tope, n * fraccion) / n;
      fig.x += dx * k; fig.y += dy * k;
    }
    v.figs.push(fig); cx += fig.x; cy += fig.y;
  }
  v.cx = v.figs.length ? cx / v.figs.length : u.pos[0];
  v.cy = v.figs.length ? cy / v.figs.length : u.pos[1];
}

// Estilo «simbolos»: cada soldado, un punto con su barra de escudo (o su techo, su lanza, su caballo)
function dibujarTropa(u) {
  const i = info(u.id), f = D.formaciones[u.formacion], t = V.tamanos, z = camara.z;
  const [cEscudo, cBorde, cCuerpo, cBordeCuerpo] = colores(i.bando);
  const tirador = V.tiradores[i.tipo];
  const jinete = i.clase === "caballería";
  const puntas = f.puntas && !u.maniobra && !u.rota;
  const ancho = t.escudo_ancho[i.bando === "roma" ? 0 : 1];
  const detalle = z >= DB.detalle_desde;
  const caballos = new Path2D(), cuerpos = new Path2D(), escudos = new Path2D(), techos = new Path2D();
  const manos = new Path2D(), lanzas = new Path2D();
  const radio = Math.max(DB.cuerpo_radio, DB.min_px.cuerpo / z);
  for (let s = 0; s < i.n; s++) {
    const fig = figuras.get(u.id * 4096 + s);
    if (!fig) continue;
    const { x, y } = fig;
    const [a, techo] = mirada(u, f, fig.papel);
    const fx = Math.sin(a), fy = Math.cos(a), rx = Math.cos(a), ry = -Math.sin(a);
    if (jinete) {
      caballos.moveTo(x - fx * t.caballo[0], y - fy * t.caballo[0]);
      caballos.lineTo(x + fx * t.caballo[1], y + fy * t.caballo[1]);
    } else if (puntas && fig.fila < f.filas_con_puntas) {
      lanzas.moveTo(x + fx * t.lanza[0], y + fy * t.lanza[0]);
      lanzas.lineTo(x + fx * t.lanza[1], y + fy * t.lanza[1]);
    }
    cuerpos.moveTo(x + radio, y);
    cuerpos.arc(x, y, radio, 0, 2 * PI);
    if (u.rota) continue;
    if (techo) {
      const k = t.techo;
      techos.moveTo(x + k * (-rx - fx), y + k * (-ry - fy));
      techos.lineTo(x + k * (rx - fx), y + k * (ry - fy));
      techos.lineTo(x + k * (rx + fx), y + k * (ry + fy));
      techos.lineTo(x + k * (-rx + fx), y + k * (-ry + fy));
      techos.closePath();
    } else if (tirador) {
      if (detalle) mano(manos, tirador, x, y, a);
    } else {
      const ox = x + fx * t.escudo_delante, oy = y + fy * t.escudo_delante;
      escudos.moveTo(ox - rx * ancho, oy - ry * ancho);
      escudos.lineTo(ox + rx * ancho, oy + ry * ancho);
    }
  }
  const fino = DB.borde_px / z, so = DB.sombra_tropa;
  if (z >= so.desde) {                               // una sombra corta bajo cada figura, para que destaque del suelo
    ctx.translate(so.lejos_m[0], so.lejos_m[1]);
    ctx.globalAlpha = so.alfa; ctx.fillStyle = ctx.strokeStyle = so.color;
    ctx.fill(cuerpos); ctx.fill(techos);
    ctx.lineCap = "round"; ctx.lineWidth = DB.caballo_grosor; ctx.stroke(caballos);
    ctx.lineWidth = Math.max(DB.escudo_grosor, DB.min_px.escudo / z); ctx.stroke(escudos);
    ctx.globalAlpha = 1;
    ctx.translate(-so.lejos_m[0], -so.lejos_m[1]);
  }
  ctx.lineCap = "round";
  ctx.strokeStyle = V.caballo; ctx.lineWidth = DB.caballo_grosor; ctx.stroke(caballos);
  ctx.fillStyle = tirador ? cEscudo : cCuerpo; ctx.fill(cuerpos);
  if (detalle) { ctx.strokeStyle = tirador ? cBorde : cBordeCuerpo; ctx.lineWidth = fino; ctx.stroke(cuerpos); }
  ctx.lineCap = i.bando === "roma" ? "butt" : "round";
  ctx.strokeStyle = cEscudo; ctx.lineWidth = Math.max(DB.escudo_grosor, DB.min_px.escudo / z); ctx.stroke(escudos);
  ctx.lineCap = "butt";
  if (detalle) { ctx.strokeStyle = cBorde; ctx.lineWidth = fino; ctx.stroke(escudos); }
  ctx.fillStyle = cEscudo; ctx.fill(techos);
  ctx.strokeStyle = cBorde; ctx.lineWidth = fino; ctx.stroke(techos);
  if (tirador) { ctx.strokeStyle = tirador.color; ctx.lineWidth = DB.mano_grosor; ctx.stroke(manos); }
  ctx.strokeStyle = V.lanza; ctx.lineWidth = Math.max(DB.lanza_grosor, fino); ctx.stroke(lanzas);
}

// ---- estilo «figuras» (js/figuras.js) ------------------------------------------------------------
// Cada soldado simulado es una figura, en su sitio: la tropa tiene en pantalla la forma que tiene
// en la lógica (línea, hilera que cruza el vado, cuña, dispersa, la desbandada). Según el zoom:
//   lejos  la tropa es una mancha con su forma, el frente marcado, estandarte y barra de fuerza
//          (las de orden abierto y las rotas, puntos sueltos);
//   media  figuras fijas, una pose por estado; la tropa entera se guarda pintada en un lienzo suyo
//          y solo se repinta cuando cambia algo;
//   cerca  figuras animadas.
const claveFigura = (i) => `${i.tipo}|${i.bando in DB.figuras.paletas ? i.bando : "otro"}`;
const nivelFiguras = () => (camara.z < DB.figuras.niveles.media ? "lejos" : camara.z < DB.figuras.niveles.cerca ? "media" : "cerca");
const enMundo = () => ctx.setTransform(lente.k, 0, 0, -lente.k, lente.tx, lente.ty);

function prepararFiguras() {
  vistas.clear();
  caidos = [];
  tAnim = 0;
  hojas = null;
  peanas = false;
  Peana.olvidar();
  if (DB.estilo === "peana") {                    // las texturas del papel tardan un instante: mientras, símbolos
    const datos = D;
    Peana.cargar(DB.plomo).then(() => {
      if (datos !== D || DB.estilo !== "peana") return;
      const hechas = Peana.preparar(DB, Object.values(D.unidades), {
        info, formacion: (nombre) => D.formaciones[nombre], mirada, vista: (u) => vistaDe(u) });
      window.mando.hojas_ms = hechas.ms;
      window.mando.hojas_peana = hechas;
      peanas = true;
    });
    return;
  }
  if (DB.estilo !== "figuras") return;
  hojas = Figuras.hacer(DB.figuras, Object.values(D.unidades).map((i) => [i.tipo, i.clase, i.bando in DB.figuras.paletas ? i.bando : "otro"]));
  window.mando.hojas_ms = hojas.ms;
}

function vistaDe(u) {
  let v = vistas.get(u.id);
  if (!v) {
    v = { pila: u.pila, municion: u.municion, lanza: -1e9, salva: -1e9, pos: u.pos, mueve: false, heridos: null,
          figs: [], cx: u.pos[0], cy: u.pos[1], guardada: null, nivel: "", suelta: false };
    vistas.set(u.id, v);
  }
  return v;
}

// Lo que cambia de un estado al siguiente y las figuras enseñan: el pilum que sale, la salva, quién golpea
function anotarEstado(e) {
  for (const u of e.unidades) {
    const v = vistaDe(u);
    if (u.pila < v.pila) v.lanza = tAnim;
    if (u.municion >= 0 && u.municion < v.municion) v.salva = tAnim;
    v.pila = u.pila; v.municion = u.municion;
    v.mueve = Math.hypot(u.pos[0] - v.pos[0], u.pos[1] - v.pos[1]) > DB.figuras.mueve_tropa_m;
    v.pos = u.pos;
    v.heridos = u.heridos ? new Set(u.heridos) : null;
    for (const id of u.golpean || []) {
      const fig = figuras.get(u.id * 4096 + id);
      if (!fig) continue;
      fig.golpe = tAnim;
      if (peanas) Peana.golpe(u, fig, tAnim, e.unidades);
    }
  }
  for (const uid of vistas.keys()) if (!e.unidades.some((u) => u.id === uid)) vistas.delete(uid);
}

// Qué bucle y qué cuadro le toca a un soldado (cuadro -2: el fijo de la postura)
const cuadroDe = { anim: "quieto", k: 0 };
function posturaDe(u, v, fichas, fig, techo, puntas, animado) {
  const FG = DB.figuras, fps = FG.anim_fps, P = FG.posturas;
  if (fig.fase === undefined) {
    const [a, b] = azar(u.id * 977 + 5, fig.id);
    fig.fase = FG.al_paso.includes(info(u.id).tipo) ? 0 : (a + 1) * 4;
    fig.variante = Math.floor((b + 1) * 500);
  }
  let anim = "quieto", k = -1;
  if (u.rota) anim = "huir";
  else if (techo) anim = "techo";
  else if (fichas.arrojadiza && fig.fila < FG.tiro.filas && tAnim - v.lanza < P.lanzar.n / fps) { anim = "lanzar"; k = Math.floor((tAnim - v.lanza) * fps); }
  else if (fig.golpe !== undefined && tAnim - fig.golpe < P.golpear.n / fps) { anim = "golpear"; k = Math.floor((tAnim - fig.golpe) * fps); }
  else if (fichas.salva && (u.tirando || tAnim - v.salva < fichas.salva.tras.length / fps)) {
    const s = fichas.salva, c = Math.floor((tAnim - v.salva) * fps - fig.fase * FG.salva_retraso);
    anim = "tirar";
    k = c >= 0 && c < s.tras.length ? s.tras[c] : s.bucle[Math.floor(tAnim * fps + fig.fase) % s.bucle.length];
  } else if (puntas) anim = "puntas";
  else if (fig.anda || v.mueve) anim = u.corriendo ? "cargar" : "andar";
  const una = fichas[0];
  if (fichas.arrojadiza && u.pila > 0 && una[anim + "_p"]) anim += "_p";
  if (!una[anim]) anim = "quieto";
  cuadroDe.anim = anim;
  cuadroDe.k = !animado ? -2 : k >= 0 ? k : Math.floor(tAnim * fps * (u.corriendo || u.rota ? FG.prisa : 1) + fig.fase);
}

// Las figuras de una tropa en `g`, que ya está en metros de la tropa (x a su derecha, y hacia su cola,
// origen en su centro). Deja en cada figura su sitio (lx, ly) y devuelve la firma de lo pintado.
function colocarFiguras(u, v, a0, paso) {
  const s = Math.sin(a0), c = Math.cos(a0);
  for (const fig of v.figs) {
    const dx = fig.x - v.cx, dy = fig.y - v.cy;
    fig.lx = dx * c - dy * s; fig.ly = -(dx * s + dy * c);
  }
  v.figs.sort((p, q) => q.ly - p.ly);               // de la cola al frente: las armas de delante quedan encima
}
function pintarFiguras(g, u, v, nivel, a0, firmar) {
  const hoja = hojas[nivel], fichas = hoja.fichas[claveFigura(info(u.id))], img = hoja.lienzo, f = D.formaciones[u.formacion];
  const puntas = f.puntas && !u.maniobra && !u.rota, animado = nivel === "cerca", paso = DB.figuras.guardar_paso_m;
  let firma = v.figs.length;
  for (const fig of v.figs) {
    const [a, techo] = mirada(u, f, fig.papel);
    posturaDe(u, v, fichas, fig, techo, puntas && fig.fila < f.filas_con_puntas, animado);
    const giro = a - a0;
    if (firmar) {
      firma = (Math.imul(firma, 33) + Math.round(fig.lx / paso) * 131 + Math.round(fig.ly / paso) * 7 + cuadroDe.anim.charCodeAt(0) * 3 + cuadroDe.anim.length + Math.round(giro * 8) * 17) | 0;
      continue;
    }
    const p = fichas[fig.variante % fichas.length][cuadroDe.anim], k = cuadroDe.k === -2 ? p.fija : cuadroDe.k % p.n;
    if (giro) {
      g.translate(fig.lx, fig.ly); g.rotate(giro);
      g.drawImage(img, p.xs[k], p.ys[k], p.bw, p.bh, p.mx, p.my, p.mw, p.mh);
      g.rotate(-giro); g.translate(-fig.lx, -fig.ly);
    } else g.drawImage(img, p.xs[k], p.ys[k], p.bw, p.bh, fig.lx + p.mx, fig.ly + p.my, p.mw, p.mh);
    if (v.heridos && v.heridos.has(fig.id)) {
      const h = hoja.herido, [hx, hy] = DB.figuras.herido.sitio;
      g.drawImage(img, h.xs[0], h.ys[0], h.bw, h.bh, fig.lx + hx + h.mx, fig.ly - hy + h.my, h.mw, h.mh);
    }
  }
  return firma;
}

function dibujarTropaFiguras(u) {
  const v = vistaDe(u), FG = DB.figuras, nivel = nivelFiguras(), i = info(u.id);
  v.nivel = nivel;
  v.suelta = u.rota || FG.sueltas.includes(i.clase);
  if (!v.figs.length) return;
  if (nivel === "lejos") return dibujarTropaLejos(u, v);
  const a0 = mirada(u, D.formaciones[u.formacion], 0)[0], k = lente.k;
  const enTropa = () => ctx.setTransform(k * Math.cos(a0), k * Math.sin(a0), -k * Math.sin(a0), k * Math.cos(a0), lente.tx + v.cx * k, lente.ty - v.cy * k);
  colocarFiguras(u, v, a0);
  if (nivel === "cerca" || !FG.guardar_tropa) { enTropa(); pintarFiguras(ctx, u, v, nivel, a0, false); return; }
  // media distancia: la tropa guardada en su lienzo
  const firma = pintarFiguras(null, u, v, nivel, a0, true), pxm = hojas.media.pxm, borde = hojas.media.borde_m;
  let c = v.guardada;
  if (!c || c.firma !== firma) {
    let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
    for (const fig of v.figs) { x0 = Math.min(x0, fig.lx); x1 = Math.max(x1, fig.lx); y0 = Math.min(y0, fig.ly); y1 = Math.max(y1, fig.ly); }
    x0 -= borde; y0 -= borde; x1 += borde; y1 += borde;
    const w = Math.ceil((x1 - x0) * pxm), h = Math.ceil((y1 - y0) * pxm);
    if (!c) { c = v.guardada = { lienzo: document.createElement("canvas") }; c.g = c.lienzo.getContext("2d"); }
    if (c.lienzo.width < w || c.lienzo.height < h) { c.lienzo.width = Math.max(c.lienzo.width, w); c.lienzo.height = Math.max(c.lienzo.height, h); }
    c.g.setTransform(1, 0, 0, 1, 0, 0); c.g.clearRect(0, 0, c.lienzo.width, c.lienzo.height);
    c.g.setTransform(pxm, 0, 0, pxm, -x0 * pxm, -y0 * pxm);
    pintarFiguras(c.g, u, v, nivel, a0, false);
    Object.assign(c, { firma, x0, y0, w, h });
    window.mando.repintadas += 1;
  }
  enTropa();
  ctx.drawImage(c.lienzo, 0, 0, c.w, c.h, c.x0, c.y0, c.w / pxm, c.h / pxm);
}

// De lejos: un círculo por soldado, fundidos en una mancha con la forma de la tropa, y su frente marcado
function dibujarTropaLejos(u, v) {
  const B = DB.figuras.bloque, z = camara.z, [cEscudo, cBorde] = colores(info(u.id).bando);
  const camino = new Path2D();
  enMundo();
  if (v.suelta) {
    const r = Math.max(B.punto.radio, B.punto.min_px / z);
    for (const fig of v.figs) { camino.moveTo(fig.x + r, fig.y); camino.arc(fig.x, fig.y, r, 0, 2 * PI); }
    ctx.fillStyle = cEscudo; ctx.fill(camino);
    ctx.strokeStyle = DB.figuras.borde_color; ctx.lineWidth = B.punto.borde_px / z; ctx.stroke(camino);
    return;
  }
  for (const fig of v.figs) { camino.moveTo(fig.x + B.radio, fig.y); camino.arc(fig.x, fig.y, B.radio, 0, 2 * PI); }
  ctx.strokeStyle = DB.figuras.borde_color; ctx.lineWidth = (2 * B.borde_px) / z; ctx.stroke(camino);
  ctx.fillStyle = cEscudo; ctx.fill(camino);
  // el frente: una raya por delante de la primera fila
  const a = mirada(u, D.formaciones[u.formacion], 0)[0], fx = Math.sin(a), fy = Math.cos(a);
  const primera = v.figs.filter((fig) => fig.fila === 0).sort((p, q) => (p.x * fy - p.y * fx) - (q.x * fy - q.y * fx));
  if (!primera.length) return;
  const d = B.frente_m, lado = B.radio * 0.8;
  ctx.strokeStyle = cBorde; ctx.lineWidth = B.frente_px / z; ctx.lineCap = "round"; ctx.lineJoin = "round";
  ctx.beginPath();
  ctx.moveTo(primera[0].x + fx * d - fy * lado, primera[0].y + fy * d + fx * lado);
  for (const fig of primera) ctx.lineTo(fig.x + fx * d, fig.y + fy * d);
  const fin = primera[primera.length - 1];
  ctx.lineTo(fin.x + fx * d + fy * lado, fin.y + fy * d - fx * lado);
  ctx.stroke();
}

// Estandarte y barra de fuerza de cada tropa que se ve como mancha (derechos en pantalla)
function dibujarEstandartes(dpr) {
  const B = DB.figuras.bloque, E = B.estandarte, R = B.barra;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  for (const u of estado.unidades) {
    const v = vistas.get(u.id);
    if (!viva(u) || !v || v.nivel !== "lejos" || v.suelta || !v.figs.length) continue;
    const i = info(u.id), [cEscudo, cBorde] = colores(i.bando), [px, py] = aPantalla(v.cx, v.cy), [pw, ph] = E.paño_px;
    ctx.strokeStyle = E.asta_color; ctx.lineWidth = E.grosor_px; ctx.lineCap = "round";
    ctx.beginPath(); ctx.moveTo(px, py + 3); ctx.lineTo(px, py - E.asta_px); ctx.stroke();
    ctx.fillStyle = cEscudo; ctx.strokeStyle = cBorde; ctx.lineWidth = E.borde_px;
    ctx.beginPath();
    if (E.colgado.includes(i.bando)) ctx.rect(px - pw / 2, py - E.asta_px, pw, ph);            // paño colgado del travesaño
    else { ctx.moveTo(px, py - E.asta_px); ctx.lineTo(px + pw * 1.2, py - E.asta_px + ph / 2); ctx.lineTo(px, py - E.asta_px + ph); ctx.closePath(); }   // gallardete
    ctx.fill(); ctx.stroke();
    const f = Math.max(0, Math.min(1, u.hombres / i.n)), [bw, bh] = R.px, bx = px - bw / 2, by = py + R.abajo_px;
    ctx.fillStyle = R.fondo; ctx.fillRect(bx - 1, by - 1, bw + 2, bh + 2);
    ctx.fillStyle = R.colores[f < R.cortes[0] ? 0 : f < R.cortes[1] ? 1 : 2];
    ctx.fillRect(bx, by, bw * f, bh);
  }
}

// De cerca, los caídos que caen a la vista: figuras tumbadas sobre la raya de la capa de marcas
function dibujarCaidos() {
  const hoja = hojas.cerca, k = lente.k, margen = hoja.borde_m;
  const [x0, y1] = aMundo(0, 0), [x1, y0] = aMundo(innerWidth, innerHeight);
  for (const c of caidos) {
    if (c.x < x0 - margen || c.x > x1 + margen || c.y < y0 - margen || c.y > y1 + margen) continue;
    const s = Math.sin(c.giro) * k, co = Math.cos(c.giro) * k, p = c.pieza;
    ctx.setTransform(co, s, -s, co, lente.tx + c.x * k, lente.ty - c.y * k);
    ctx.drawImage(hoja.lienzo, p.xs[0], p.ys[0], p.bw, p.bh, p.mx, p.my, p.mw, p.mh);
  }
}

// Arco: un arco delante del cuerpo. Honda: una raya a su derecha, hacia delante.
function mano(camino, tirador, x, y, a) {
  if (tirador.forma === "arco") {
    const abre = (tirador.abre * PI) / 180, n = DB.arco_tramos;
    for (let k = 0; k <= n; k++) {
      const b = a - abre + (2 * abre * k) / n;
      const px = x + tirador.radio * Math.sin(b), py = y + tirador.radio * Math.cos(b);
      if (k) camino.lineTo(px, py); else camino.moveTo(px, py);
    }
    return;
  }
  const lado = DB.honda_lado, ox = x + lado * Math.cos(a), oy = y - lado * Math.sin(a);
  camino.moveTo(ox, oy);
  camino.lineTo(ox + tirador.largo * Math.sin(a), oy + tirador.largo * Math.cos(a));
}

function dibujarVuelo() {
  const cp = V.proyectiles, z = camara.z;
  const pp = peanas ? DB.peana.proyectil : null;     // con peanas las figuras son grandes: los tiros, también
  for (let i = 0; i < vuelo.length; i += VUELO) {
    const [ox, oy, , , salida, llegada, clase, curvo, blanco] = vuelo.subarray(i, i + VUELO);
    let dx = vuelo[i + 2], dy = vuelo[i + 3];
    if (blanco >= 0) {                              // repartidos sobre la tropa a la que van
      const [a, b] = azar(ox * 1000 + salida, oy * 1000);
      const r = Math.min(DB.dispersion_blanco, radios.get(blanco) || 0);
      dx += a * r; dy += b * r;
    }
    const k = Math.max(0, Math.min(1, (pasoVisto - salida) / Math.max(1, llegada - salida)));
    const lejos = Math.hypot(dx - ox, dy - oy);
    const sube = curvo ? cp.altura_curvo : cp.altura_tenso;   // los tensos (pila, dardos) también se levantan, poco
    const alto = (q) => sube * lejos * 4 * q * (1 - q);
    const sx = ox + (dx - ox) * k, sy = oy + (dy - oy) * k, ay = sy + alto(k);
    const forma = cp[D.clases[clase]];
    if (curvo || forma.forma === "punto") {          // la sombra en el suelo: un punto…
      ctx.fillStyle = cp.sombra; ctx.globalAlpha = cp.sombra_alfa;
      ctx.beginPath(); ctx.arc(sx, sy, DB.min_px.proyectil / z, 0, 2 * PI); ctx.fill();
      ctx.globalAlpha = 1;
    } else {                                         // …o, la de un pilum o un dardo, una raya a ras de suelo
      const ux = dx - ox, uy = dy - oy, m = Math.hypot(ux, uy) || 1, l = forma.largo * (pp ? pp.largo : 1);
      ctx.strokeStyle = cp.sombra; ctx.globalAlpha = cp.sombra_alfa; ctx.lineCap = "round";
      ctx.lineWidth = Math.max(DB.min_px.proyectil, forma.grosor) / z;
      ctx.beginPath(); ctx.moveTo(sx - (ux / m) * l, sy - (uy / m) * l); ctx.lineTo(sx, sy); ctx.stroke();
      ctx.globalAlpha = 1;
    }
    if (forma.forma === "punto") {
      ctx.fillStyle = forma.color;
      const radio = Math.max(pp ? pp.punto_min_px : DB.min_px.proyectil, forma.tam * DB.proyectil_px) / z;
      if (pp) { ctx.fillStyle = pp.halo; ctx.beginPath(); ctx.arc(sx, ay, radio + pp.halo_px / z, 0, 2 * PI); ctx.fill(); }
      ctx.fillStyle = forma.color;
      ctx.beginPath(); ctx.arc(sx, ay, radio, 0, 2 * PI); ctx.fill();
      continue;
    }
    const q = Math.max(0, k - DB.estela);
    let vx = sx - (ox + (dx - ox) * q), vy = ay - (oy + (dy - oy) * q + alto(q));
    const n = Math.hypot(vx, vy) || 1;
    const largo = pp ? Math.max(forma.largo * pp.largo, pp.largo_min_px / z) : forma.largo;
    const grosor = Math.max(pp ? pp.grosor_min_px : DB.min_px.proyectil, forma.grosor) / z;
    vx = (vx / n) * largo; vy = (vy / n) * largo;
    ctx.lineCap = "butt";
    if (pp) {                                        // un halo claro debajo: se ve sobre la hierba y sobre el bosque
      ctx.strokeStyle = pp.halo; ctx.lineWidth = grosor + (2 * pp.halo_px) / z;
      ctx.beginPath(); ctx.moveTo(sx - vx, ay - vy); ctx.lineTo(sx, ay); ctx.stroke();
    }
    ctx.strokeStyle = forma.color; ctx.lineWidth = grosor;
    ctx.beginPath(); ctx.moveTo(sx - vx, ay - vy); ctx.lineTo(sx, ay); ctx.stroke();
  }
}

function dibujarDestellos(ahora) {
  destellos = destellos.filter((d) => d.hasta > ahora);
  const c = DB.chispa, r = Math.max(c.radio, (2 * DB.min_px.proyectil) / camara.z);
  for (const d of destellos) {
    ctx.fillStyle = d.color;
    ctx.beginPath();
    for (let k = 0; k < c.puntas * 2; k++) {
      const a = (k * PI) / c.puntas, q = k % 2 ? r / 3 : r;
      ctx.lineTo(d.x + q * Math.sin(a), d.y + q * Math.cos(a));
    }
    ctx.fill();
  }
}

// El contorno de una tropa elegida: con peanas, el de la peana; si no, un círculo. Y hacia dónde mira: una punta
function marcarTropa(u, color, grosor_px, holgura_peana) {
  const s = DB.seleccion, z = camara.z, radio = (radios.get(u.id) || 0) + s.holgura_m;
  const r = (u.rumbo * PI) / 180;
  let fx = Math.sin(r), fy = Math.cos(r), px = u.pos[0] + fx * radio, py = u.pos[1] + fy * radio;
  ctx.strokeStyle = color; ctx.fillStyle = color; ctx.lineWidth = grosor_px / z; ctx.lineCap = "butt";
  const frente = peanas ? Peana.contorno(ctx, u, holgura_peana) : null;
  if (frente) [px, py, fx, fy] = frente;
  else { ctx.lineWidth = s.grosor_px / z; ctx.beginPath(); ctx.arc(u.pos[0], u.pos[1], radio, 0, 2 * PI); ctx.stroke(); }
  const k = s.flecha_m;
  ctx.beginPath();
  ctx.moveTo(px + fx * k, py + fy * k);
  ctx.lineTo(px + fy * k * 0.5, py - fx * k * 0.5);
  ctx.lineTo(px - fy * k * 0.5, py + fx * k * 0.5);
  ctx.fill();
}

// El polígono convexo que envuelve unos puntos [x, y]
function envolvente(puntos) {
  const p = [...puntos].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const giro = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const media = (lista) => {
    const h = [];
    for (const q of lista) { while (h.length >= 2 && giro(h[h.length - 2], h[h.length - 1], q) <= 0) h.pop(); h.push(q); }
    h.pop();
    return h;
  };
  return [...media(p), ...media(p.reverse())];
}

// Varias tropas elegidas (o un grupo): el contorno de cada una en el color de grupo, una envolvente común
// a rayas, el puesto al que marcha cada una y, si es un grupo de camino, su destino
function dibujarElegidas(sel) {
  const G = DB.grupo, z = camara.z, g = grupo(grupoElegido), puntos = [];
  if (!sel.length) return;
  for (const u of sel) {
    marcarTropa(u, G.color, G.grosor_px, G.holgura_m);
    const radio = (radios.get(u.id) || 0) + G.envolvente_m;
    for (let k = 0; k < G.lados; k++) puntos.push([u.pos[0] + radio * Math.cos((2 * PI * k) / G.lados), u.pos[1] + radio * Math.sin((2 * PI * k) / G.lados)]);
    if (u.orden !== "ir" || !u.meta) continue;
    ctx.lineWidth = G.grosor_px / z;
    ctx.beginPath(); ctx.arc(u.meta[0], u.meta[1], G.puesto_m, 0, 2 * PI); ctx.stroke();
  }
  ctx.strokeStyle = G.color; ctx.lineWidth = G.grosor_px / z;
  ctx.setLineDash(G.raya_px.map((v) => v / z));
  ctx.beginPath();
  envolvente(puntos).forEach(([x, y], k) => (k ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  ctx.closePath(); ctx.stroke();
  if (g && g.meta && g.centro) {
    ctx.beginPath(); ctx.moveTo(g.centro[0], g.centro[1]); ctx.lineTo(g.meta[0], g.meta[1]); ctx.stroke();
    ctx.setLineDash([]);
    ctx.beginPath(); ctx.arc(g.meta[0], g.meta[1], G.meta_m, 0, 2 * PI); ctx.stroke();
  }
  ctx.setLineDash([]);
}

// El recuadro con el que se eligen varias (en px de pantalla)
function dibujarRecuadro(dpr) {
  if (!recuadro) return;
  const R = DB.grupo.recuadro, [x0, y0, x1, y1] = recuadro;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = ctx.strokeStyle = R.color; ctx.lineWidth = R.grosor_px;
  ctx.globalAlpha = R.relleno; ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
  ctx.globalAlpha = 1; ctx.strokeRect(x0, y0, x1 - x0, y1 - y0);
}

// Los radios de acción de una tropa, a tinta discontinua en el suelo: tiro (con lo que alcanza bien, más
// claro), pila mientras le queden, y carga. Junto al borde, su icono. Las distancias vienen de la lógica.
function dibujarAlcances(u, enemiga, vistas = null) {
  const A = DB.alcances, z = camara.z, radios = info(u.id).alcances, [x, y] = u.pos;
  for (const clase of A.orden) {
    const r = radios[clase], c = A.clases[clase];
    if (!r || (clase === "pila" && u.pila <= 0)) continue;
    const repetido = vistas && vistas.has(clase);          // con varias elegidas, el icono de cada clase sale una vez
    if (vistas) vistas.add(clase);
    const color = enemiga ? A.enemiga.color : c.color;
    ctx.strokeStyle = ctx.fillStyle = color; ctx.lineWidth = A.grosor_px / z; ctx.lineCap = "butt";
    if (c.eficaz && radios.eficaz) {
      ctx.globalAlpha = enemiga ? A.enemiga.eficaz : c.eficaz;
      ctx.beginPath(); ctx.arc(x, y, radios.eficaz, 0, 2 * PI); ctx.fill();
    }
    ctx.globalAlpha = enemiga ? A.enemiga.alfa : A.alfa;
    ctx.setLineDash(c.raya_px.map((v) => v / z));
    ctx.beginPath(); ctx.arc(x, y, r, 0, 2 * PI); ctx.stroke();
    ctx.setLineDash([]);
    ctx.globalAlpha = 1;
    if (repetido) continue;
    // el icono, en su disco de pergamino sobre el borde (derecho en pantalla)
    const a = (c.angulo * PI) / 180, ix = x + r * Math.sin(a), iy = y + r * Math.cos(a), lado = A.icono_px / z;
    ctx.fillStyle = A.disco.color; ctx.lineWidth = A.disco.borde_px / z;
    ctx.beginPath(); ctx.arc(ix, iy, lado / 2 + A.disco.holgura_px / z, 0, 2 * PI); ctx.fill(); ctx.stroke();
    ctx.save();
    ctx.translate(ix, iy); ctx.scale(1, -1);
    Iconos.dibujar(ctx, Iconos.de("alcances", clase), 0, 0, lado, enemiga ? A.enemiga.color : null);
    ctx.restore();
  }
}

// Radios de las elegidas y, en rojo, los de la enemiga que está bajo el dedo o el ratón (o elegida para mirarla)
function dibujarRadios() {
  const sel = elegidas(), vistas = sel.length > 1 ? new Set() : null;
  for (const uid of sel) dibujarAlcances(unidad(uid), false, vistas);
  for (const uid of new Set([sobre, elegida])) {
    const u = uid === null ? null : unidad(uid);
    if (viva(u) && !mia(u.id)) dibujarAlcances(u, true);
  }
}

function dibujarEleccion() {
  const sel = elegidas();
  if (sel.length > 1 || grupoElegido) return dibujarElegidas(sel.map(unidad));
  const u = elegida === null ? null : unidad(elegida);
  if (!u) return;
  const s = DB.seleccion, z = camara.z;
  marcarTropa(u, s.color, peanas ? DB.peana.seleccion.grosor_px : s.grosor_px, DB.peana.seleccion.holgura_m);
  ctx.lineWidth = s.grosor_px / z;
  if (!u.meta) return;
  ctx.setLineDash(s.raya_px.map((v) => v / z));
  ctx.beginPath(); ctx.moveTo(u.pos[0], u.pos[1]); ctx.lineTo(u.meta[0], u.meta[1]); ctx.stroke();
  ctx.setLineDash([]);
  ctx.beginPath(); ctx.arc(u.meta[0], u.meta[1], s.meta_m, 0, 2 * PI); ctx.stroke();
}

function dibujarRotulos(dpr) {
  const ro = DB.rotulo;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.font = `600 ${ro.px}px -apple-system, "Segoe UI", Roboto, sans-serif`;
  ctx.textAlign = "center"; ctx.textBaseline = "middle";
  const medias = {};                                 // por bando, la y media de sus enemigas
  for (const bando of new Set(Object.values(D.unidades).map((i) => i.bando))) {
    const ys = estado.unidades.filter((u) => viva(u) && info(u.id).bando !== bando).map((u) => u.pos[1]);
    if (ys.length) medias[bando] = ys.reduce((a, b) => a + b, 0) / ys.length;
  }
  const sel = elegidas(), enGrupo = sel.length > 1 || grupoElegido;
  for (const u of estado.unidades) {
    if (!viva(u)) continue;
    const i = info(u.id), suyo = u.grupo ? grupo(u.grupo) : null;       // delante, el número de su grupo
    const texto = `${suyo ? poner(D.mando.grupos.rotulo, suyo) : ""}${i.nombre} ${u.hombres}${u.rota ? ` (${D.mando.estados.rota})` : ""}`;
    const lado = u.pos[1] < (medias[i.bando] ?? -Infinity) ? -1 : 1;   // del lado contrario al enemigo
    const [x, y] = aPantalla(u.pos[0], u.pos[1] + lado * ((radios.get(u.id) || 0) + ro.alto_m));
    const w = ctx.measureText(texto).width + 2 * ro.relleno_px, h = ro.px + 2 * ro.relleno_px;
    ctx.globalAlpha = ro.alfa;
    ctx.fillStyle = colores(i.bando)[0];
    ctx.fillRect(x - w / 2, y - h / 2, w, h + ro.barra_px);
    ctx.globalAlpha = 1;
    ctx.fillStyle = ro.moral_color;
    ctx.fillRect(x - w / 2, y + h / 2, w * Math.max(0, Math.min(1, u.moral / i.moral)), ro.barra_px);
    ctx.fillStyle = "#fff";
    ctx.fillText(texto, x, y);
    if (u.id === elegida) { ctx.strokeStyle = DB.seleccion.color; ctx.lineWidth = 1.5; ctx.strokeRect(x - w / 2, y - h / 2, w, h + ro.barra_px); }
    if (enGrupo && sel.includes(u.id)) { ctx.strokeStyle = DB.grupo.color; ctx.lineWidth = 1.5; ctx.strokeRect(x - w / 2, y - h / 2, w, h + ro.barra_px); }
  }
}

// Acabada la misión, las figuras del bando que gana lo celebran
const venceBando = (bando) => !!estado.fin && (estado.fin.resultado === "victoria") === (bando === D.mando.bando);

function cuadro(ahora) {
  requestAnimationFrame(cuadro);
  ponerSenal();
  Efectos.cuadro(lienzo, camara);
  if (!D || !estado || !terreno || ahora - antesCuadro < 1000 / DB.fps - 2) return;
  const t0 = performance.now();
  const dt = Math.min(0.25, (ahora - antesCuadro) / 1000);
  antesCuadro = ahora;
  // los pasos que «ve» el dibujo corren detrás del último estado, sin saltos
  const pasos = pausa ? 0 : dt * D.pasos_por_segundo * D.mando.velocidades[velocidad];
  pasoVisto = Math.min(estado.paso, Math.max(pasoVisto + pasos, estado.paso - D.mando.pasos_max));
  const dpr = lienzo.width / innerWidth, z = camara.z, m = D.mapa;
  const conFiguras = DB.estilo === "figuras" && !!hojas, conPeanas = DB.estilo === "peana" && peanas;
  if (!pausa) tAnim += dt * D.mando.velocidades[velocidad];
  lente = { k: z * dpr, tx: (innerWidth / 2 - camara.x * z) * dpr, ty: (innerHeight / 2 + camara.y * z) * dpr };
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = DB.fondo;
  ctx.fillRect(0, 0, lienzo.width, lienzo.height);
  // mundo: metros, con la y hacia arriba
  const mundo = () => ctx.setTransform(z * dpr, 0, 0, -z * dpr, (innerWidth / 2 - camara.x * z) * dpr, (innerHeight / 2 + camara.y * z) * dpr);
  // el terreno y las marcas están pintados con el norte arriba: van en píxeles, sin voltear
  const k = (z * dpr) / terreno.K, alto = m.ny * m.celda;
  const px0 = (innerWidth / 2 + (m.origen[0] - camara.x) * z) * dpr, py0 = (innerHeight / 2 - (m.origen[1] + alto - camara.y) * z) * dpr;
  ctx.setTransform(k, 0, 0, k, px0, py0);
  ctx.drawImage(terreno.lienzo, 0, 0);
  Terreno.dibujarDetalle(ctx, terreno, DB.terreno, k, px0, py0);     // de cerca: grano y láminas a su resolución
  ctx.setTransform(k, 0, 0, k, px0, py0);
  ctx.drawImage(marcas, 0, 0);
  if (conFiguras && nivelFiguras() === "cerca") dibujarCaidos();
  mundo();
  dibujarZonas();
  dibujarRadios();
  mundo();
  Obras.suelo(ctx, z, tAnim);                        // fosos y empalizadas, bajo las tropas
  mundo();
  if (conPeanas) {                                   // por pasadas: ninguna peana tapa a las figuras de otra
    const vivas = estado.unidades.filter(viva);
    for (const u of vivas) moverTropa(u, pasos);
    Peana.colocar(vivas, tAnim, z);
    Peana.caidos(ctx, lente, tAnim, true);
    Peana.bases(ctx, lente, z, vivas);
    Peana.figuras(ctx, lente, z, vivas, tAnim, venceBando);
    Peana.caidos(ctx, lente, tAnim, false);
  } else for (const u of estado.unidades) {
    if (!viva(u)) continue;
    moverTropa(u, pasos);
    if (conFiguras) dibujarTropaFiguras(u); else dibujarTropa(u);
  }
  mundo();
  Obras.encima(ctx, z, tAnim, pasoVisto, estado.unidades);   // las piezas de las máquinas, el fuego y el trazo de la obra que se manda
  dibujarVuelo();
  Efectos.dibujar(ctx, tAnim, z, estado.unidades);
  mundo();
  dibujarDestellos(ahora);
  dibujarEleccion();
  if (conFiguras || conPeanas) dibujarEstandartes(dpr);
  dibujarRotulos(dpr);
  dibujarRecuadro(dpr);
  ponerReloj();
  costeCuadro += (performance.now() - t0 - costeCuadro) * (costeCuadro ? 0.1 : 1);
  window.mando.cuadro_ms = costeCuadro;
  window.mando.cuadros += 1;
}
requestAnimationFrame(cuadro);

// ---- barra, avisos y panel -------------------------------------------------------------------
function ponerReloj() {
  $("reloj").textContent = reloj(estado.paso / D.pasos_por_segundo);
  if (medidas.length < 2) return;
  const [t0, p0] = medidas[0], [t1, p1] = medidas[medidas.length - 1];
  const salen = ((p1 - p0) / (t1 - t0)) * 1000;
  window.mando.pasos_s = salen;
  window.mando.puede = 1000 / costePaso;
  $("ritmo").textContent = `${salen.toFixed(0)} pasos/s (puede ${(1000 / costePaso).toFixed(0)})`;
}

function avisar(texto, color) {
  const caja = $("avisos");
  if ([...caja.children].some((a) => a.textContent === texto)) return;
  const a = document.createElement("div");
  a.className = "aviso";
  a.textContent = texto;
  a.style.background = color;
  caja.append(a);
  while (caja.children.length > DB.aviso.max) caja.firstChild.remove();
  setTimeout(() => a.remove(), DB.aviso.dura_s * 1000);
}

// Opciones de los efectos (temblor, sangre, seguir la acción) y el pliegue del panel de abajo
function ponerEfectos() {
  const a = Efectos.ajustes(), t = Efectos.textos();
  $("o-efectos-titulo").textContent = t.titulo;
  $("o-efectos").replaceChildren(...Object.keys(t.opciones).map((clave) => {
    const b = boton(t.opciones[clave], () => { Efectos.ajustar({ [clave]: !Efectos.ajustes()[clave] }); ponerEfectos(); });
    b.classList.toggle("activo", !!a[clave]);
    b.setAttribute("aria-pressed", !!a[clave]);
    return b;
  }));
  $("panel").classList.toggle("plegado", !!a.panel_plegado);
  $("b-plegar").textContent = a.panel_plegado ? t.desplegar : t.plegar;
}

function boton(texto, alPulsar, titulo) {
  const b = document.createElement("button");
  b.textContent = texto;
  if (titulo) b.title = titulo;
  b.onclick = alPulsar;
  return b;
}

// Un botón con su icono (config: iconos) y, debajo, un texto corto. `numero`: el del estandarte de un grupo
function ponerIcono(b, icono, texto, numero = null) {
  const firma = `${icono}|${texto}|${numero}|${Iconos.listo()}`;
  if (b.dataset.icono === firma) return b;
  b.dataset.icono = firma;
  b.classList.add("ico");
  b.replaceChildren(...(icono && Iconos.listo() ? [Iconos.svg(icono, numero)] : []),
    ...(texto ? [Object.assign(document.createElement("span"), { textContent: texto })] : []));
  return b;
}
const botonIcono = (icono, texto, alPulsar, titulo, numero = null) => ponerIcono(boton("", alPulsar, titulo || texto), icono, texto, numero);
const tituloTecla = (texto, tecla) => `${texto} · ${poner(D.mando.ficha.tecla, { tecla })}`;

// La barra de arriba: solo iconos (el texto, en el título de cada botón)
function ponerBarra() {
  if (!P || !Iconos.listo()) return;
  const t = P.textos.barra, de = (k) => Iconos.de("barra", k), ajustes = Sonido.ajustes(), suena = !ajustes || ajustes.activo;
  const pon = (id, icono, titulo, texto = "") => { ponerIcono($(id), de(icono), texto).title = titulo; };
  pon("b-pausa", pausa ? "seguir" : "pausa", pausa ? t.seguir : t.pausa);
  pon("b-velocidad", "velocidad", t.velocidad, D ? `×${D.mando.velocidades[Math.max(0, velocidad)]}` : "");
  pon("b-encuadrar", "encuadrar", t.encuadrar);
  pon("b-reiniciar", "reiniciar", t.reiniciar);
  pon("b-salir", "salir", t.salir);
  pon("b-sonido", suena ? "sonido" : "sin_sonido", t.sonido);
  pon("b-volumen", "volumen", t.volumen);
  pon("b-soltar", "soltar", t.soltar);
  $("b-pausa").classList.toggle("activo", pausa);
  $("b-sonido").classList.toggle("activo", !suena);
}

// Los botones fijos de los menús (título, parte, final): su icono delante del texto que ya traen
function ponerMenu() {
  const M = { "m-campana": "campana", "m-libre": "libre", "m-aleatoria": "aleatoria", "m-opciones": "opciones", "b-titulo": "volver",
    "b-titulo2": "volver", "b-titulo3": "volver", "b-titulo4": "volver", "m-practica": "practica", "b-codice": "codice", "b-libro": "codice",
    "b-cerrar-codice": "volver", "i-seguir": "continuar", "i-saltar": "saltar", "a-batalla": "batalla", "b-volver": "volver", "b-batalla": "batalla", "b-nueva": "nueva", "b-creditos": "creditos", "m-creditos": "creditos",
    "b-siguiente": "siguiente", "b-otra": "repetir", "b-campana": "campana", "b-seguir": "seguir" };
  for (const [id, clave] of Object.entries(M)) {
    const b = $(id);
    b.dataset.texto ||= b.textContent;
    ponerIcono(b, Iconos.de("menu", clave), b.dataset.texto || b.textContent);
  }
}

function montarTropas() {
  const caja = $("tropas");
  caja.textContent = "";
  Object.entries(D.unidades).filter(([, i]) => i.bando === D.mando.bando).forEach(([uid, i], k) => {
    const b = boton("", () => (modoVarias ? alternar(Number(uid)) : elegir(Number(uid))), tituloTecla(i.nombre, k + 1));
    b.dataset.uid = uid;
    b.className = "ficha-tropa";
    b.innerHTML = `<span></span><small></small>`;
    b.firstChild.textContent = i.nombre;
    b.prepend(Iconos.svg(Iconos.de("tipos", i.tipo, Iconos.de("grupos", "grupo"))));
    caja.append(b);
  });
}

// El retrato de la ficha: la figura pintada de la tropa (o el icono de su tipo); de un grupo, su estandarte
function ponerRetrato(clave, pintar) {
  if (retratoDe === clave) return;
  retratoDe = clave;
  const lienzo = $("f-figura"), lado = Math.round(D.mando.ficha.retrato_px * Math.min(devicePixelRatio || 1, 2));
  lienzo.width = lienzo.height = lado;
  pintar(lienzo, lienzo.getContext("2d"), lado);
}
const retratoTropa = (i) => (lienzo, g, lado) => {
  if (peanas && Peana.retrato(lienzo, i)) return;
  Iconos.dibujar(g, Iconos.de("tipos", i.tipo, Iconos.de("grupos", "grupo")), lado / 2, lado / 2, lado * 0.8);
};

// Las barras de la ficha (de 0 a 1): hombres, moral y orden; se montan una vez y luego solo cambian de largo
function ponerBarras(valores) {
  const caja = $("f-barras"), F = D.mando.ficha.barras;
  if (!caja.children.length) {
    caja.replaceChildren(...Object.entries(F).map(([clave, texto]) => {
      const fila = document.createElement("div");
      fila.className = `barra ${clave}`;
      fila.append(Object.assign(document.createElement("span"), { textContent: texto }), document.createElement("i"), document.createElement("b"));
      fila.children[1].append(document.createElement("u"));
      return fila;
    }));
  }
  Object.keys(F).forEach((clave, k) => {
    const [valor, texto] = valores[clave], fila = caja.children[k];
    fila.children[1].firstChild.style.width = `${Math.round(Math.max(0, Math.min(1, valor)) * 100)}%`;
    fila.lastChild.textContent = texto;
  });
}

const ordenar = (orden, uid = elegida) => uid !== null && mandar("orden", { unidad: uid, orden });
// Un botón de orden: la manda o, si lleva `gesto`, empieza el trazo de una obra (js/obras.js)
const pulsar = (o) => (o.gesto ? (Obras.trazar(o.gesto, elegida), ponerPanel()) : ordenar(o.orden));

// Los botones de orden salen de la configuración (mando.botones): qué hay que saber, rótulo, orden, tecla e icono
const botonFormacion = (n, grupo, alPulsar, titulo) => Object.assign(
  botonIcono(Iconos.de(grupo, n), Iconos.corto(n), alPulsar, titulo || n), { value: n });

function elegir(uid) {
  elegida = uid;
  if (uid !== null) gesto(`elegir:${uid}`);
  varias = []; grupoElegido = 0;
  ponerPanel();
}

// Varias tropas propias a la vez (las que obedecen); si queda una sola, es elegirla
function elegirVarias(uids) {
  const vivas = [...new Set(uids)].filter((uid) => manda(unidad(uid)));
  if (vivas.length < 2) return elegir(vivas.length ? vivas[0] : null);
  elegida = null; grupoElegido = 0; varias = vivas;
  ponerPanel();
}

function elegirGrupo(gid) {
  elegida = null; varias = []; grupoElegido = gid;
  ponerPanel();
}

// Añade una tropa propia a las elegidas o la quita; con un grupo elegido, la mete en el grupo o la saca
function alternar(uid) {
  const g = grupo(grupoElegido);
  if (g) return mandar("mandar", { orden: g.miembros.includes(uid) ? ["quitar", uid] : ["añadir", g.id, uid] });
  const ya = elegidas();
  elegirVarias(ya.includes(uid) ? ya.filter((k) => k !== uid) : [...ya, uid]);
}

// La orden a todas las elegidas: al grupo, o a las tropas sueltas
const aTodas = (orden) => mandar("mandar", { orden: grupoElegido ? ["grupo", grupoElegido, orden] : ["varias", elegidas(), orden] });

function agrupar() {
  const uids = elegidas();
  if (!D || grupoElegido || uids.length < D.grupos.min) return;
  mandar("mandar", { orden: ["agrupar", uids] });
}

function ponerVarias(valor) {
  modoVarias = valor;
  if (valor) gesto("varias");
  ponerPanel();
}

// La fila de grupos: «Varias», «Agrupar» y un botón por grupo, que lo elige entero de un toque
function ponerGrupos(sel, g) {
  const t = D.mando.grupos, caja = $("grupos");
  const firma = JSON.stringify(estado.grupos.map((x) => [x.id, x.nombre]));
  if (firma !== firmaGrupos || !caja.children.length) {
    firmaGrupos = firma;
    caja.replaceChildren(
      Object.assign(botonIcono(Iconos.de("grupos", "varias"), t.varias, () => ponerVarias(!modoVarias), t.varias_titulo), { id: "b-varias" }),
      Object.assign(botonIcono(Iconos.de("grupos", "agrupar"), t.agrupar, agrupar, t.agrupar_titulo), { id: "b-agrupar" }),
      ...estado.grupos.map((x) => {
        const b = boton("", () => elegirGrupo(x.id), x.nombre);
        b.className = "grupo";
        b.dataset.grupo = x.id;
        return b;
      }));
  }
  $("b-varias").classList.toggle("activo", modoVarias);
  $("b-agrupar").disabled = !!g || sel.length < D.grupos.min;
  for (const b of caja.querySelectorAll(".grupo")) {
    const x = grupo(Number(b.dataset.grupo));
    b.classList.toggle("activo", x.id === grupoElegido);
    b.classList.toggle("caida", !x.en_pie.length);
    ponerIcono(b, Iconos.de("grupos", "grupo"), poner(t.boton, { n: x.en_pie.length, formacion: Iconos.corto(x.formacion) }), x.numero);
  }
}

// La ficha de varias tropas o de un grupo: formación del grupo, formación de cada tropa y órdenes para todas
function ponerFichaVarias(sel, g) {
  const t = D.mando.grupos, us = sel.map(unidad), fichas = sel.map(info);
  $("ficha").hidden = false;
  $("ayuda").hidden = true;
  const clave = `varias|${g ? g.id : 0}|${sel.join()}`;
  if (fichaDe !== clave) {
    fichaDe = clave;
    $("f-grupo").replaceChildren(
      ...(g ? D.grupos.formaciones : []).map((n) => botonFormacion(n, "formaciones_grupo", () => aTodas(["formación", n]), poner(t.formacion, { nombre: n }))),
      ...(g ? [botonIcono(Iconos.de("grupos", "disolver"), t.disolver, () => { trasDisolver = elegidas(); mandar("mandar", { orden: ["disolver", g.id] }); })] : []));
    const formas = [...new Set(fichas.flatMap((i) => (i.ordenes.includes("formar") ? i.formaciones : [])))];
    $("f-formaciones").replaceChildren(...formas.map((n) => botonFormacion(n, "formaciones", () => aTodas(["formar", n]))));
    $("f-ordenes").replaceChildren(
      ...D.mando.botones.filter((o) => t.ordenes.includes(o.sabe) && fichas.some((i) => i.ordenes.includes(o.sabe)))
        .map((o) => botonIcono(o.icono, o.texto, () => aTodas(o.orden))));
  }
  const suma = (f) => us.reduce((a, u, k) => a + f(u, fichas[k]), 0), total = Math.max(1, suma((u, i) => i.n)), hombres = suma((u) => u.hombres);
  const media = (f) => suma(f) / Math.max(1, us.length);
  $("f-nombre").textContent = g ? g.nombre : poner(t.sueltas, { n: sel.length });
  $("f-datos").textContent = poner(g ? t.datos_grupo : t.datos, { n: sel.length, hombres, formacion: g && g.formacion });
  $("f-estado").textContent = fichas.map((i) => i.nombre).join(" · ");
  $("f-orden").replaceChildren();
  ponerRetrato(`g|${g ? g.numero : sel.length}`, (lienzo, c, lado) => {
    c.clearRect(0, 0, lado, lado);
    Iconos.dibujar(c, Iconos.de("grupos", "grupo"), lado / 2, lado / 2, lado * 0.9, null, g ? g.numero : null);
  });
  const moral = media((u, i) => Math.max(0, u.moral) / i.moral), orden = 1 - media((u) => u.desorden);
  ponerBarras({ hombres: [hombres / total, `${hombres}/${total}`], moral: [moral, `${Math.round(moral * 100)}%`], orden: [orden, `${Math.round(orden * 100)}%`] });
  const hacia = (u) => (u.maniobra && u.maniobra[0] === "formar" ? u.maniobra[2] : u.formacion);
  for (const b of $("f-grupo").querySelectorAll("button")) b.classList.toggle("activo", !!g && b.value === g.formacion);
  for (const b of $("f-formaciones").querySelectorAll("button")) {
    b.classList.toggle("activo", us.every((u) => hacia(u) === b.value));           // solo la común a todas (o ninguna)
  }
}

function textoEstado(u) {
  const e = D.mando.estados, man = u.maniobra;
  if (u.fuera) return e.fuera;
  if (u.rota) return e.rota;
  const partes = [man ? e[man[0]].replace("{dato}", man[2]) : D.mando.ordenes[u.orden] || u.orden];
  if (u.escudos) partes.push(e.escudos);
  if (u.corriendo) partes.push(e.corriendo);
  return partes.join(" · ");
}

function ponerPanel() {
  if (!estado) return;
  const sel = elegidas(), g = grupo(grupoElegido);
  for (const b of $("tropas").children) {
    const u = unidad(Number(b.dataset.uid));
    b.disabled = !u;
    if (!u) {                                       // refuerzo que aún no ha llegado
      const falta = info(Number(b.dataset.uid)).llega_s - estado.paso / D.pasos_por_segundo;
      b.lastChild.textContent = poner(D.textos.llega_en, { reloj: reloj(Math.max(0, falta)) });
      continue;
    }
    b.classList.toggle("activo", u.id === elegida);
    b.classList.toggle("elegida", u.id !== elegida && sel.includes(u.id));
    b.classList.toggle("caida", !viva(u) || u.rota);
    b.lastChild.textContent = `${u.hombres} · ${u.rota ? D.mando.estados.rota : u.formacion}`;
  }
  ponerGrupos(sel, g);
  if (g || sel.length > 1) return ponerFichaVarias(sel, g);
  const u = elegida === null ? null : unidad(elegida);
  $("ficha").hidden = !u;
  $("ayuda").hidden = !!u;
  if (!u) { fichaDe = null; return; }
  const i = info(u.id), clave = `${u.id}|${u.grupo}`;
  if (fichaDe !== clave) {                        // los botones solo se montan al cambiar de tropa (o de grupo)
    fichaDe = clave;
    const propias = mia(u.id), suyo = grupo(u.grupo);
    $("f-grupo").replaceChildren();
    $("f-formaciones").replaceChildren(...(propias && i.ordenes.includes("formar") ? i.formaciones : [])
      .map((n) => botonFormacion(n, "formaciones", () => ordenar(["formar", n]))));
    $("f-ordenes").replaceChildren(...D.mando.botones.filter((o) => propias && i.ordenes.includes(o.sabe))
      .map((o) => Object.assign(botonIcono(o.icono, o.texto, () => pulsar(o), tituloTecla(o.texto, o.tecla)), { value: o.gesto || "" })));
    if (propias && suyo) $("f-grupo").append(botonIcono(Iconos.de("grupos", "sacar"), poner(D.mando.grupos.sacar, suyo), () => mandar("mandar", { orden: ["quitar", u.id] })));
  }
  $("f-nombre").textContent = i.nombre;
  const municion = u.municion >= 0 ? ` · ${V.municion} ${u.municion}` : "";
  const grado = i.grado ? ` (${i.grado})` : "";
  $("f-datos").textContent = `${i.tipo}${grado} · ${u.formacion}${municion}`;
  $("f-estado").textContent = textoEstado(u);
  ponerRetrato(`u|${u.id}|${peanas}`, retratoTropa(i));
  const enCurso = Iconos.de("estado", u.orden);            // la orden en curso, como icono sobre el retrato
  if ($("f-orden").dataset.icono !== String(enCurso)) { $("f-orden").dataset.icono = enCurso; $("f-orden").replaceChildren(...(enCurso ? [Iconos.svg(enCurso)] : [])); }
  const moral = Math.max(0, u.moral) / i.moral, orden = 1 - u.desorden;
  ponerBarras({ hombres: [u.hombres / i.n, `${u.hombres}/${i.n}`], moral: [moral, `${Math.max(0, u.moral)}/${i.moral}`], orden: [orden, `${Math.round(orden * 100)}%`] });
  const hacia = u.maniobra && u.maniobra[0] === "formar" ? u.maniobra[2] : u.formacion;
  for (const b of $("f-formaciones").children) b.classList.toggle("activo", b.value === hacia);
  const traza = Obras.gesto();                              // «Fortificar» o «Foso» encendido mientras se traza
  for (const b of $("f-ordenes").children) b.classList.toggle("activo", !!b.value && !!traza && traza.clase === b.value && traza.uid === u.id);
}

// ---- objetivos y final de la misión ----------------------------------------------------------
function ponerObjetivos() {
  const mi = estado.mision, caja = $("o-lista");
  while (caja.children.length < mi.objetivos.length) {
    const li = document.createElement("li");
    li.append(document.createElement("span"), document.createElement("small"));
    caja.append(li);
  }
  while (caja.children.length > mi.objetivos.length) caja.lastChild.remove();
  mi.objetivos.forEach((o, k) => {
    const li = caja.children[k];
    li.className = o.hecho ? "hecho" : o.fallado ? "fallado" : "";
    li.firstChild.textContent = o.texto;
    li.lastChild.textContent = o.progreso;
  });
  $("o-tiempo").textContent = mi.estado === "en_curso"
    ? poner(D.textos.queda, { reloj: reloj(Math.max(0, mi.limite_s - estado.paso / D.pasos_por_segundo)) }) : "";
}

function mostrarFin(fin) {
  finVisto = true;
  Altavoz.final(fin.resultado);
  const t = D.textos, gana = fin.resultado === "victoria";
  if (fin.cambia) guardarCampana(fin.campana);
  if (fin.campana_clave) guardarElegida(fin.campana_clave);          // «Siguiente» y «Campaña» vuelven a la suya
  const etapa = pedidoActual.clase === "etapa" ? pedidoActual : null, quedan = etapa && etapa.etapa + 1 < etapa.n;
  if (etapa && gana) {                                               // la campaña aleatoria avanza si era la que tocaba
    const a = leerAleatoria(), c = a.campana;
    if (c.semilla === etapa.semilla && c.n === etapa.n && c.etapa === etapa.etapa) guardarAleatoria({ ...a, campana: { ...c, etapa: c.etapa + 1 } });
  }
  $("fin").className = `tablilla ${fin.resultado}`;
  $("fin-titulo").textContent = fin.titulo;
  $("fin-texto").textContent = fin.texto;
  $("fin-emblema").replaceChildren(Iconos.svg(Iconos.de("fin", fin.resultado)));
  const propias = fin.informe.reduce((a, l) => a + l.inicio - l.hombres, 0);
  const enemigas = Object.entries(D.unidades).filter(([uid]) => !mia(Number(uid)))
    .reduce((a, [uid, i]) => a + (unidad(Number(uid)) ? i.n - unidad(Number(uid)).hombres : 0), 0);
  const heridos = fin.informe.reduce((a, l) => a + (l.heridos || 0), 0);
  $("fin-resumen").textContent = poner(t.resumen, { propias, heridos, enemigas, reloj: reloj(estado.paso / D.pasos_por_segundo) });
  $("fin-tropas").replaceChildren(...fin.informe.map((l) => {
    const tr = document.createElement("tr");
    tr.className = l.estado;
    [l.nombre, `${l.hombres}/${l.inicio}`, l.heridos ? poner(l.heridos === 1 ? t.heridos.uno : t.heridos.varios, { n: l.heridos }) : "", l.estado_texto, l.grado].forEach((texto) => {
      tr.append(Object.assign(document.createElement("td"), { textContent: texto }));
    });
    return tr;
  }));
  const leccion = pedidoActual.clase === "leccion" ? pedidoActual.clave : null, tp = t.practica;
  if (leccion && gana) marcarLeccion(leccion);
  const otra = leccion ? P.lecciones[P.lecciones.findIndex((l) => l.clave === leccion) + 1] : null;
  if (leccion && gana) { $("fin-titulo").textContent = tp.aprendida; $("fin-texto").textContent = ""; }
  // el botón de volver dice a dónde vuelve: práctica, pliego aleatorio, menú (batalla libre) o campaña
  const clase = pedidoActual.clase, vuelta = leccion ? ["practica", tp.titulo]
    : clase === "aleatoria" || clase === "etapa" ? ["aleatoria", $("m-aleatoria").dataset.texto]
    : D.mision.libre ? ["volver", $("b-titulo").dataset.texto] : ["campana", $("b-campana").dataset.texto];
  ponerIcono($("b-campana"), Iconos.de("menu", vuelta[0]), vuelta[1]);
  $("fin-resumen").hidden = $("fin-tropas").hidden = !!leccion;
  const ta = t.aleatoria, notaEtapa = !gana ? ta.nota_pierde : quedan ? ta.nota_gana : ta.nota_ultima;
  const nota = leccion ? tp.nota : etapa ? notaEtapa : D.mision.libre ? t.nota_libre : !gana ? t.nota_pierde : fin.cambia ? t.nota_gana : t.nota_repite;
  $("fin-nota").textContent = gana && !fin.siguiente && !D.mision.libre ? `${t.campana_hecha} ${nota}` : nota;
  $("b-siguiente").hidden = !(gana && (fin.siguiente || quedan || otra));
  // en la campaña aleatoria, al pliego con la que toca; en la práctica, derecho a la lección siguiente
  $("b-siguiente").onclick = () => (otra ? empezarMision({ clase: "leccion", clave: otra.clave }) : salir(fin.siguiente));
  $("b-otra").classList.toggle("principal", !gana);
  const ficha = fichaMision;
  setTimeout(() => { if (ficha === fichaMision && finVisto) $("fin").hidden = false; }, Efectos.espera_fin() * 1000);
}

// ---- pantallas: portada (campaña), parte de la misión y batalla ------------------------------
function pantalla(cual) {
  pantallaActual = cual;
  $("titulo").hidden = cual !== "titulo";
  $("opciones").hidden = cual !== "opciones";
  if (cual === "titulo") pintarTitulo();
  $("portada").hidden = cual !== "portada";
  $("parte").hidden = cual !== "parte";
  $("aleatoria").hidden = cual !== "aleatoria";
  $("practica").hidden = cual !== "practica";
  if (cual === "practica") pintarPractica();
  if (cual !== "batalla") $("instructor").hidden = $("b-libro").hidden = true;
  $("carga").hidden = cual !== "carga";
  $("objetivos").hidden = cual !== "batalla";
  // los mandos del sonido van en la barra durante la batalla y arriba del pliego en las demás pantallas
  const pliego = cual === "opciones" ? $("o-sonido") : document.querySelector(`#${cual} .pliego`);
  if (pliego) pliego.prepend($("sonido")); else $("barra").insertBefore($("sonido"), $("reloj"));
}

function svg(nombre, atributos, texto) {
  const e = document.createElementNS("http://www.w3.org/2000/svg", nombre);
  Object.entries(atributos).forEach(([k, v]) => e.setAttribute(k, v));
  if (texto !== undefined) e.textContent = texto;
  return e;
}

const estadoMision = (m) => (m.libre ? "libre" : m.hecha ? "hecha" : m.abierta ? "abierta" : "cerrada");

function pintarPortada() {
  const pm = P.portada, c = pm.colores, alto = 100 * pm.proporcion;
  const y = (v) => (v * alto) / 100;
  // el encuadre: lo justo para que quepan las misiones de la campaña con su margen (así no salen amontonadas)
  const campana = P.misiones.filter((m) => !m.libre), E = pm.encuadre;
  const xs = campana.map((m) => m.donde[0]), ys = campana.map((m) => y(m.donde[1]));
  const ancho = Math.min(100, Math.max(E.ancho_min, Math.max(...xs) - Math.min(...xs) + 2 * E.margen, (Math.max(...ys) - Math.min(...ys) + 2 * E.margen) / pm.proporcion));
  const k = ancho / 100, entre = (v, a, b) => Math.min(b, Math.max(a, v));
  const x0 = entre((Math.max(...xs) + Math.min(...xs) - ancho) / 2, 0, 100 - ancho), y0 = entre((Math.max(...ys) + Math.min(...ys) - ancho * pm.proporcion) / 2, 0, alto * (1 - k));
  const dentro = (m) => m.donde[0] > x0 && m.donde[0] < x0 + ancho && y(m.donde[1]) > y0 && y(m.donde[1]) < y0 + alto * k;
  const mapa = svg("svg", { viewBox: `${x0} ${y0} ${ancho} ${alto * k}`, role: "img" });
  mapa.append(svg("rect", { width: 100, height: alto, fill: c.tierra }));
  const grupo = svg("g", { transform: `scale(1 ${pm.proporcion})` });     // el dibujo va en 100 × 100
  const geo = pm.mapas[P.elegida] || pm.mapa_neutro;                    // cada campaña, su mapa (o ninguno)
  geo.bosques.forEach(([bx, by, r]) => grupo.append(svg("circle", { cx: bx, cy: by, r, fill: c.bosque, opacity: 0.55 })));
  geo.rios.forEach((d) => grupo.append(svg("path", { d, fill: "none", stroke: c.rio, "stroke-width": 1.1, "stroke-linecap": "round" })));
  if (geo.costa) grupo.append(svg("path", { d: geo.costa, fill: c.mar }));
  mapa.append(grupo);
  const [tr0, tr1, tr2, tr3] = pm.trazo, radio = pm.nodo * k, letra = pm.letra * k;      // ruta, sus rayas y el borde del nodo
  mapa.append(svg("polyline", { points: campana.map((m) => `${m.donde[0]},${y(m.donde[1])}`).join(" "), fill: "none",
    stroke: c.ruta, "stroke-width": tr0 * k, "stroke-dasharray": `${tr1 * k} ${tr2 * k}`, opacity: 0.8 }));
  P.misiones.forEach((m, n) => {
    if (!dentro(m)) return;                                              // la de prácticas, si cae fuera, queda en la lista
    const e = estadoMision(m), nodo = svg("g", { class: `nodo ${e}` });
    const [nx, ny] = [m.donde[0], y(m.donde[1])];
    nodo.append(svg("circle", { cx: nx, cy: ny, r: radio, fill: c.tierra, stroke: c[e], "stroke-width": tr3 * k }));
    nodo.append(svg("text", { x: nx, y: ny + letra / 3, "text-anchor": "middle", fill: c[e], "font-size": letra }, m.libre ? "P" : String(n + 1)));
    const derecha = nx < x0 + ancho * pm.rotulo_a_la_derecha;
    nodo.append(svg("text", { x: nx + (derecha ? 1 : -1) * (radio + letra / 2), y: ny + letra / 3, fill: c.texto, "font-size": letra,
      "text-anchor": derecha ? "start" : "end", opacity: m.abierta ? 1 : 0.55 }, m.titulo));
    if (m.abierta) nodo.addEventListener("click", () => mostrarParte(m));
    mapa.append(nodo);
  });
  $("ruta").replaceChildren(mapa);
  const t = P.textos;
  $("portada-nota").textContent = campana.every((m) => m.hecha) ? t.campana_hecha : "";
  pintarDificultad();
  // las campañas que ofrece la lógica, con su época y lo ganado: elegir otra la guarda y vuelve a pedir la portada
  $("campanas").replaceChildren(...P.campanas.map((c) => {
    const b = boton("", () => { guardarElegida(c.clave); trasPortada = "portada"; pedirPortada(); }, c.descripcion);
    b.className = "campana";
    b.classList.toggle("activo", c.clave === P.elegida);
    b.dataset.campana = c.clave;
    b.innerHTML = `<span class="cuerpo"><b></b><small></small></span><span class="marca"></span>`;
    b.prepend(Iconos.svg(Iconos.de("menu", c.completa ? "completa" : "campana")));
    b.children[1].firstChild.textContent = c.nombre;
    b.children[1].lastChild.textContent = c.epoca;
    b.children[2].textContent = poner(t.progreso, c);
    return b;
  }));
  $("campana-descripcion").textContent = P.campanas.find((c) => c.clave === P.elegida).descripcion;
  $("lista-misiones").replaceChildren(...P.misiones.map((m, k) => {
    const e = estadoMision(m), b = boton("", () => mostrarParte(m));
    b.className = `mision ${e}`;
    b.disabled = !m.abierta;
    b.dataset.mision = m.nombre;
    b.innerHTML = `<span class="numero"></span><span class="cuerpo"><b></b><small></small></span><span class="marca"></span>`;
    b.children[0].textContent = m.libre ? "P" : String(k + 1);
    b.children[1].firstChild.textContent = m.titulo;
    b.children[1].lastChild.textContent = m.lugar;
    b.children[2].textContent = t.estados_mision[e];
    b.children[2].prepend(Iconos.svg(Iconos.de("misiones", e)));
    return b;
  }));
}

// Los niveles de dificultad: al elegir uno se guarda y se pide la portada otra vez (cambian tiempos y enemigos)
function pintarDificultad() {
  const d = P.dificultad;
  for (const caja of document.querySelectorAll(".dificultad")) {         // en la campaña y en las opciones
    const titulo = caja.querySelector(".d-titulo");
    if (titulo) titulo.textContent = P.textos.dificultad;
    caja.querySelector(".d-niveles").replaceChildren(...d.niveles.map((n) => {
      const b = botonIcono(Iconos.de("dificultad", n.clave), n.nombre, () => { guardarDificultad(n.clave); trasPortada = pantallaActual; pedirPortada(); });
      b.classList.toggle("activo", n.clave === d.elegida);
      b.dataset.nivel = n.clave;
      return b;
    }));
    caja.querySelector(".d-texto").textContent = d.niveles.find((n) => n.clave === d.elegida).texto;
  }
}

// El fondo del título: un mapa pintado con el arte del terreno (manchas de acuarela, ríos, costa y los
// bosques de la portada hechos con las láminas de árboles), oscurecido hacia los bordes
let arteTitulo = null;
function pintarTitulo() {
  const T = { ...P.portada, ...P.portada.mapas[P.portada.mapa_titulo] }, F = T.titulo, lienzo = $("titulo-fondo"), dpr = Math.min(devicePixelRatio || 1, 2);
  const W = lienzo.width = Math.round(innerWidth * dpr), H = lienzo.height = Math.round(innerHeight * dpr), g = lienzo.getContext("2d");
  const base = P.terreno.arte.base;
  arteTitulo ||= Promise.all([fetch(`${base}/${F.laminas}.json`).then((r) => r.json()),
    ...[`${F.laminas}.webp`].map((n) => new Promise((bien) => { const i = new Image(); i.onload = () => bien(i); i.onerror = () => bien(null); i.src = `${base}/${n}`; }))]).catch(() => null);
  const fondo = g.createLinearGradient(0, 0, 0, H);
  F.cielo.forEach((c, k) => fondo.addColorStop(k / (F.cielo.length - 1), c));
  g.fillStyle = fondo; g.fillRect(0, 0, W, H);
  arteTitulo.then((arte) => {
    if (!arte || pantallaActual !== "titulo" || lienzo.width !== W) return;
    const [fichas, laminas] = arte, k = Math.max(W, H) / 100, ox = (W - 100 * k) / 2, oy = (H - 100 * k) / 2;
    g.setTransform(k, 0, 0, k, ox, oy);
    g.fillStyle = T.colores.mar; g.globalAlpha = F.mapa_alfa; g.fill(new Path2D(T.costa));
    g.strokeStyle = T.colores.rio; g.lineWidth = F.rio; g.lineCap = "round";
    T.rios.forEach((d) => g.stroke(new Path2D(d)));
    g.globalAlpha = 1;
    if (laminas) {
      const arboles = [];
      T.bosques.forEach(([bx, by, r], n) => {
        for (let j = 0; j < F.arboles; j++) {
          const [a, b] = azar(n * 131 + 7, j), pieza = F.piezas[(n + j) % F.piezas.length];
          if (fichas[pieza]) arboles.push([bx + a * r, by + b * r * F.aplasta, fichas[pieza].r]);
        }
      });
      arboles.sort((p, q) => p[1] - q[1]);
      for (const [x, y, [sx, sy, sw, sh]] of arboles) g.drawImage(laminas, sx, sy, sw, sh, x - F.arbol / 2, y - F.arbol, F.arbol, F.arbol);
    }
    g.setTransform(1, 0, 0, 1, 0, 0);
    const sombra = g.createRadialGradient(W / 2, H * F.foco, 0, W / 2, H * F.foco, Math.hypot(W, H) * F.vineta[0]);
    sombra.addColorStop(0, "rgba(0,0,0,0)"); sombra.addColorStop(1, F.vineta[1]);
    g.fillStyle = sombra; g.fillRect(0, 0, W, H);
  });
}

function elemento(nombre, texto, hijo) {
  const e = Object.assign(document.createElement(nombre), { textContent: texto });
  if (hijo) e.append(hijo);
  return e;
}

// El parte de una misión (de campaña o generada) en la caja que se diga: la pantalla del parte o el pliego aleatorio
function ponerParte(caja, m) {
  const t = P.textos, en = (k) => caja.querySelector(`[data-p=${k}]`);
  en("lugar").textContent = m.lugar;
  en("titulo").textContent = m.titulo;
  en("texto").textContent = m.texto;
  en("objetivos").replaceChildren(...m.objetivos.map((o) => elemento("li", o)));
  en("fuerzas").replaceChildren(...m.fuerzas.map((f) => {
    const datos = [f.tipo, poner(t.hombres, f), m.libre ? "" : f.grado,
      f.llega_s ? poner(t.refuerzo, { reloj: reloj(f.llega_s) }) : ""].filter(Boolean).join(" · ");
    return elemento("li", `${f.nombre} `, elemento("small", datos));
  }));
  const nivel = P.dificultad.niveles.find((n) => n.clave === P.dificultad.elegida);
  en("notas").textContent = `${poner(t.enemigos, { n: m.enemigos })} ${poner(t.limite, { reloj: reloj(m.limite_s) })} ${poner(t.nivel, nivel)}`;
}

function mostrarParte(m) {
  misionVista = m;
  ponerParte($("parte"), m);
  pantalla("parte");
  $("parte").scrollTop = 0;
}

// ---- batalla aleatoria: tamaño, semilla y parte; o una campaña de varias batallas seguidas -----
let parteEsperado = "", parteAleatorio = null, etapaVista = 0;
function abrirAleatoria() {
  pantalla("aleatoria");
  etapaVista = leerAleatoria().campana.etapa;
  pedirParte();
}
// Pide a la lógica el parte de lo elegido (tarda: ha de generar el mapa); mientras, no se puede empezar
function pedirParte() {
  const a = leerAleatoria(), c = a.campana;
  const pedido = a.modo === "campana" ? { clase: "etapa", semilla: c.semilla, n: c.n, dificultad: leerDificultad() }
    : { clase: "aleatoria", semilla: a.semilla, tamano: a.tamano, dificultad: leerDificultad() };
  parteAleatorio = null;
  parteEsperado = JSON.stringify({ tipo: "parte", ...pedido });
  pintarAleatoria();
  mandar("parte", pedido);
}
function cambiarAleatoria(cambio) {
  guardarAleatoria({ ...leerAleatoria(), ...cambio });
  etapaVista = leerAleatoria().campana.etapa;
  pedirParte();
}
const acotar = (v, [a, b]) => Math.min(b, Math.max(a, Math.round(Number(v)) || a));
function pintarAleatoria() {
  const a = leerAleatoria(), c = a.campana, t = P.textos.aleatoria, A = P.aleatoria, R = P.portada.aleatoria, campana = a.modo === "campana";
  const semilla = campana ? c.semilla : a.semilla;
  const deSemilla = (v) => (campana ? { campana: { ...c, semilla: v, etapa: 0 } } : { semilla: v });
  $("a-modos").replaceChildren(...Object.entries(t.modos).map(([clave, nombre]) => {
    const b = botonIcono(Iconos.de("menu", clave === "campana" ? "campana" : "aleatoria"), nombre, () => cambiarAleatoria({ modo: clave }));
    b.classList.toggle("activo", clave === a.modo);
    b.dataset.modo = clave;
    return b;
  }));
  $("a-tamanos").hidden = campana;
  $("a-tamanos").replaceChildren(...A.tamanos.map((n) => {
    const b = boton(n.nombre, () => cambiarAleatoria({ tamano: n.clave }), poner(t.tamano, n));
    b.classList.toggle("activo", n.clave === a.tamano);
    b.dataset.tamano = n.clave;
    return b;
  }));
  $("a-semilla-texto").textContent = t.semilla;
  $("a-semilla").max = R.semilla_max;
  $("a-semilla").value = semilla;
  $("a-semilla").onchange = (e) => cambiarAleatoria(deSemilla(acotar(e.target.value, [0, R.semilla_max])));
  ponerIcono($("a-otra"), Iconos.de("menu", "semilla"), t.otra);
  $("a-otra").onclick = () => cambiarAleatoria(deSemilla(nuevaSemilla()));
  $("a-batallas-texto").hidden = $("a-batallas").hidden = !campana;
  $("a-batallas-texto").textContent = t.batallas;
  [$("a-batallas").min, $("a-batallas").max] = R.batallas;
  $("a-batallas").value = c.n;
  $("a-batallas").onchange = (e) => cambiarAleatoria({ campana: { ...c, n: acotar(e.target.value, R.batallas), etapa: 0 } });
  // lo que ha contestado la lógica: el parte de la batalla, o la campaña con sus etapas y el parte de la que se mira
  const listo = parteAleatorio && parteAleatorio.clase === (campana ? "etapa" : "aleatoria"), dato = listo ? parteAleatorio.dato : null;
  const hecha = campana && c.etapa >= c.n, vista = Math.min(etapaVista, c.n - 1);
  $("a-campana").hidden = !(listo && campana);
  if (listo && campana) {
    $("a-nombre").textContent = dato.nombre;
    $("a-descripcion").textContent = dato.descripcion;
    $("a-etapas").replaceChildren(...dato.partes.map((m, k) => {
      const e = k < c.etapa ? "hecha" : k === c.etapa ? "abierta" : "cerrada", b = boton("", () => { etapaVista = k; pintarAleatoria(); });
      b.className = `mision ${e}`;
      b.classList.toggle("vista", k === vista);
      b.disabled = k > c.etapa;
      b.dataset.etapa = k;
      b.innerHTML = `<span class="numero"></span><span class="cuerpo"><b></b><small></small></span><span class="marca"></span>`;
      b.children[0].textContent = String(k + 1);
      b.children[1].firstChild.textContent = m.titulo;
      b.children[1].lastChild.textContent = m.lugar;
      b.children[2].textContent = t.estados[e];
      b.children[2].prepend(Iconos.svg(Iconos.de("misiones", e)));
      return b;
    }));
  }
  const parte = !listo ? null : campana ? dato.partes[vista] : dato;
  $("a-parte").hidden = !parte;
  if (parte) ponerParte($("a-parte"), parte);
  $("a-nota").textContent = !listo ? t.pidiendo : hecha ? t.hecha : campana ? poner(t.etapa, { etapa: vista + 1, n: c.n }) : "";
  $("a-batalla").disabled = !parte;
  $("a-batalla").onclick = () => empezarMision(campana ? { clase: "etapa", semilla: c.semilla, n: c.n, etapa: vista }
    : { clase: "aleatoria", semilla: a.semilla, tamano: a.tamano });
}

// ---- práctica: lecciones con instructor y el códice ---------------------------------------------
// Las lecciones aprendidas se guardan en el navegador; cada lección es una batalla pequeña que lleva la
// lógica (legiones/leccion.py): la página le cuenta los gestos del jugador y pinta lo que diga el instructor.
const CLAVE_LECCIONES = "legiones.lecciones";
let leccionesMemoria = "[]";
function leerLecciones() {
  try { return JSON.parse(localStorage.getItem(CLAVE_LECCIONES) || leccionesMemoria); } catch (error) { return JSON.parse(leccionesMemoria); }
}
function marcarLeccion(clave) {
  leccionesMemoria = JSON.stringify([...new Set([...leerLecciones(), clave])]);
  try { localStorage.setItem(CLAVE_LECCIONES, leccionesMemoria); } catch (error) { /* queda en memoria */ }
}
const gesto = (nombre) => { if (D && D.mision.leccion && estado) mandar("gesto", { nombre }); };

function pintarPractica() {
  const t = P.textos.practica, hechas = leerLecciones();
  $("pr-intro").textContent = t.intro;
  $("lecciones").replaceChildren(...P.lecciones.map((l) => {
    const e = hechas.includes(l.clave) ? "hecha" : "abierta", b = boton("", () => empezarMision({ clase: "leccion", clave: l.clave }));
    b.className = `mision ${e}`;
    b.dataset.leccion = l.clave;
    b.innerHTML = `<span class="numero"></span><span class="cuerpo"><b></b><small></small></span><span class="marca"></span>`;
    b.children[0].textContent = String(l.numero);
    b.children[1].firstChild.textContent = l.titulo;
    b.children[1].lastChild.textContent = l.resumen;
    b.children[2].textContent = t.estados[e];
    b.children[2].prepend(Iconos.svg(Iconos.de("misiones", e)));
    return b;
  }));
}

// El instructor: la frase del paso, cuál es y los botones de seguir (si el paso lo espera) y saltar
function ponerInstructor() {
  const l = estado && estado.leccion, t = P.textos.practica, ve = !!l && !l.hecha && pantallaActual === "batalla";
  $("instructor").hidden = !ve;
  $("b-libro").hidden = !(pausa && pantallaActual === "batalla" && estado);
  if (l) $("objetivos").hidden = true;
  if (!ve) return;
  // en la lección el campo se vuelve a encuadrar cuando el panel de abajo crece o encoge (si no, tapa a las tropas)
  if ($("panel").offsetHeight !== altoPanel) { altoPanel = $("panel").offsetHeight; encuadrada = false; }
  if (!$("i-retrato").firstChild) $("i-retrato").append(Iconos.svg(Iconos.de("menu", "practica")));
  $("i-nombre").textContent = l.instructor;
  $("i-paso").textContent = poner(t.paso, { paso: l.paso + 1, total: l.total });
  $("i-texto").textContent = l.texto;
  $("i-seguir").hidden = !l.continuar;
}

// Lo que señala el instructor: la primera cosa de `senala` que esté a la vista (un botón, una tropa o un punto
// del campo), con un círculo que late y una flecha. Se recoloca en cada cuadro: el campo se mueve con la cámara.
function blancoSenal(s) {
  const R = P.portada.practica, S = R.senal, [clave, valor] = Object.entries(s)[0];
  const deBoton = (selector) => {
    const b = document.querySelector(selector), c = b && b.offsetParent !== null ? b.getBoundingClientRect() : null;
    return c && c.width ? { x: c.x + c.width / 2, y: c.y + c.height / 2, r: Math.max(c.width, c.height) / 2 + S.margen_px } : null;
  };
  const deCampo = (x, y, metros) => { const [px, py] = aPantalla(x, y); return { x: px, y: py, r: Math.max(S.min_px, metros * camara.z) }; };
  switch (clave) {
    case "mando": return deBoton(R.mandos[valor]);
    case "formacion": case "formacion_grupo": return deBoton(poner(R[clave], { valor }));
    case "tropa": { const u = unidad(valor); return viva(u) ? deCampo(u.pos[0], u.pos[1], S.tropa_m) : null; }
    case "punto": return deCampo(valor[0], valor[1], S.punto_m);
    default: return null;
  }
}
function ponerSenal() {
  const l = estado && estado.leccion, caja = $("senal");
  const ve = !!l && !l.hecha && pantallaActual === "batalla" && $("fin").hidden && $("codice").hidden;
  const b = ve ? l.senala.map(blancoSenal).find(Boolean) : null;
  caja.hidden = !b;
  if (!b) return;
  Object.assign(caja.style, { left: `${b.x - b.r}px`, top: `${b.y - b.r}px`, width: `${2 * b.r}px`, height: `${2 * b.r}px` });
  caja.classList.toggle("abajo", b.y < innerHeight * P.portada.practica.senal.flecha_abajo_hasta);
}

// El códice: tres pestañas de fichas que vienen hechas de la lógica (legiones/codice.py). En batalla se abre
// desde la pausa y al cerrarlo se sigue en pausa.
let pestanaCodice = "", hojaCodice = null;
let altoPanel = 0;
function abrirCodice() {
  pestanaCodice ||= P.portada.practica.pestana;
  $("c-titulo").textContent = P.codice.textos.titulo;
  $("codice").hidden = false;
  $("codice").scrollTop = 0;
  pintarCodice();
}
function cerrarCodice() { $("codice").hidden = true; }
// La figura de una tropa, de una hoja de figuras pintada para el códice la primera vez que se abre
function figuraCodice(lienzo, tipo) {
  hojaCodice ||= Plomo.hacer(P.plomo, P.codice.tropas.map((x) => x.clave), {}, P.portada.practica.hoja);
  const anims = hojaCodice.fichas[tipo][0], f = (anims.quieto_a || anims.quieto).luces[0][0], g = lienzo.getContext("2d");
  const k = Math.min(lienzo.width / f.w, lienzo.height / f.h);
  g.drawImage(hojaCodice.lienzo, f.x, f.y, f.w, f.h, (lienzo.width - f.w * k) / 2, (lienzo.height - f.h * k) / 2, f.w * k, f.h * k);
}
function barraCodice(b) {
  const fila = elemento("div", ""), riel = elemento("i", "", elemento("u", ""));
  fila.className = "cbarra";
  riel.firstChild.style.width = `${Math.round(b.parte * 100)}%`;
  fila.append(elemento("span", b.nombre), riel, elemento("b", b.texto));
  return fila;
}
function sabenCodice(rotulo, nombres, grupo) {
  const caja = elemento("div", "", elemento("b", rotulo));
  caja.className = "saben";
  caja.append(...nombres.map((n) => { const e = elemento("span", ""); e.append(Iconos.svg(Iconos.de(grupo, n, Iconos.de("grupos", "grupo"))), n); return e; }));
  return caja;
}
function rasgosCodice(rasgos) {
  const m = P.textos.practica.marcas;
  const ul = elemento("ul", "");
  ul.append(...rasgos.map((r) => { const li = elemento("li", r.texto); li.className = r.bueno ? "mas" : "menos"; li.dataset.marca = r.bueno ? m.mas : m.menos; return li; }));
  return ul;
}
function pintarCodice() {
  const K = P.codice, t = K.textos, px = P.portada.practica.figura_px, dpr = Math.min(devicePixelRatio || 1, 2);
  $("c-pestanas").replaceChildren(...Object.entries(t.pestanas).map(([clave, nombre]) => {
    const b = boton(nombre, () => { pestanaCodice = clave; pintarCodice(); $("codice").scrollTop = 0; });
    b.classList.toggle("activo", clave === pestanaCodice);
    b.dataset.pestana = clave;
    return b;
  }));
  const cabeza = (f, adorno, bajo) => {
    const c = elemento("div", ""), h = elemento("h4", f.nombre, bajo ? elemento("small", bajo) : null);
    c.className = "cabeza";
    c.append(...adorno, h);
    return c;
  };
  const ficha = (f, ...partes) => { const s = elemento("section", ""); s.className = "cficha"; s.dataset.ficha = f.clave; s.append(...partes.filter(Boolean)); return s; };
  const fichas = {
    tropas: () => K.tropas.map((f) => {
      const lienzo = Object.assign(document.createElement("canvas"), { width: px * dpr, height: px * dpr });
      lienzo.style.width = lienzo.style.height = `${px}px`;
      figuraCodice(lienzo, f.clave);
      return ficha(f, cabeza(f, [lienzo, Iconos.svg(Iconos.de("tipos", f.clave))], f.clase_nombre), elemento("p", f.uso),
        ...f.barras.map(barraCodice), sabenCodice(t.formaciones, f.formaciones, "formaciones"), rasgosCodice(f.rasgos));
    }),
    formaciones: () => K.formaciones.map((f) => ficha(f, cabeza(f, [Iconos.svg(Iconos.de("formaciones", f.clave))]), elemento("p", f.uso),
      sabenCodice(t.saben, f.tipos, "tipos"), elemento("h3", t.cobertura), ...f.cobertura.map(barraCodice), rasgosCodice(f.rasgos))),
    terrenos: () => K.terrenos.map((f) => ficha(f, cabeza(f, []), elemento("p", f.uso), f.rasgos.length ? rasgosCodice(f.rasgos) : null)),
  };
  $("c-fichas").replaceChildren(...fichas[pestanaCodice]());
}

// `pedido`: {clase: "mision", nombre, campana} | {clase: "aleatoria", semilla, tamano} | {clase: "etapa", semilla, n, etapa}
// | {clase: "leccion", clave}
// (o solo el nombre de una misión)
let pedidoActual = null;
function empezarMision(pedido) {
  pedidoActual = typeof pedido === "string" ? { clase: "mision", nombre: pedido } : pedido;
  $("carga-texto").textContent = P.textos.preparando;
  pantalla("carga");
  velocidad = -1;
  if (D) cambiarVelocidad(); else velocidad = 0;
  ponerPausa(false);
  pasoVisto = 0;
  estado = null;
  mandar("mision", { ...pedidoActual, guardado: leerCampana(), dificultad: leerDificultad() });
}

// Créditos de las grabaciones (creditos.txt, que escribe empaquetar_sonidos.py): se leen al abrir por primera vez
let creditosLeidos = false;
function ponerCreditos() {                  // el autor, el arte, la ayuda y las librerías; el botón, en el título y en Opciones
  if (!P) return;
  const t = P.textos.creditos, linea = (nombre, texto, clase = "") => Object.assign(document.createElement(nombre), { textContent: texto, className: clase });
  for (const id of ["b-creditos", "m-creditos"]) {
    $(id).dataset.texto = t.boton;
    ponerIcono($(id), Iconos.de("menu", "creditos"), t.boton);
    $(id).hidden = false;
  }
  $("b-cerrar-creditos").textContent = t.cerrar;
  $("titulo-pie").textContent = t.pie;
  $("creditos-autor").replaceChildren(linea("h2", t.titulo), linea("p", t.autor, "autor"), linea("p", t.direccion),
    linea("p", t.arte), linea("p", t.ayuda, "discreta"), linea("h3", t.librerias_titulo), ...t.librerias.map((l) => linea("p", l, "libreria")),
    linea("p", t.pie, "discreta"), linea("h3", t.sonido_titulo));
}
function cerrarCreditos() { $("creditos").hidden = true; }
async function abrirCreditos() {
  const t = Altavoz.textos();
  $("creditos").hidden = false;
  $("creditos").scrollTop = 0;
  if (creditosLeidos || !t) return;                // sin muestras.json no hay créditos de sonido que leer
  $("creditos-texto").textContent = t.cargando;
  try {
    const r = await fetch(t.fichero);
    if (!r.ok) throw new Error(String(r.status));
    $("creditos-texto").textContent = await r.text();
    creditosLeidos = true;
  } catch (error) {
    $("creditos-texto").textContent = t.fallo;
  }
}

// Deja la batalla y vuelve a la portada (o al parte de la misión `abrir`)
function salir(abrir = null) {
  const vuelve = { leccion: "practica", aleatoria: "aleatoria", etapa: "aleatoria" }[pedidoActual && pedidoActual.clase];
  trasPortada = vuelve || (D && D.mision.libre ? "titulo" : "portada");
  Altavoz.salir();
  fichaMision += 1;
  mandar("salir");
  estado = null;
  $("fin").hidden = true;
  pedirPortada(abrir);
}

function ponerPausa(valor) {
  pausa = valor;
  Altavoz.pausa(valor);
  mandar("pausa", { valor });
  gesto(valor ? "pausa" : "seguir");
  ponerBarra();
  if (P) ponerInstructor();
}

function cambiarVelocidad() {
  velocidad = (velocidad + 1) % D.mando.velocidades.length;
  mandar("velocidad", { valor: D.mando.velocidades[velocidad] });
  gesto("velocidad");
  ponerBarra();
}

function reiniciar() {
  empezarMision(pedidoActual);
}

$("b-pausa").onclick = () => ponerPausa(!pausa);
$("b-velocidad").onclick = cambiarVelocidad;
$("b-encuadrar").onclick = () => { if (estado) { encuadrar(); gesto("encuadrar"); } };
$("b-reiniciar").onclick = reiniciar;
$("b-otra").onclick = reiniciar;
$("b-seguir").onclick = () => { $("fin").hidden = true; };
$("b-salir").onclick = () => salir();
$("b-campana").onclick = () => salir();
$("b-creditos").onclick = $("m-creditos").onclick = abrirCreditos;
$("b-cerrar-creditos").onclick = cerrarCreditos;
addEventListener("keydown", (e) => { if (e.key === "Escape" && !$("creditos").hidden) cerrarCreditos(); });
$("b-volver").onclick = () => pantalla(misionVista && misionVista.libre ? "titulo" : "portada");
$("b-titulo").onclick = $("b-titulo2").onclick = $("b-titulo3").onclick = $("b-titulo4").onclick = () => pantalla("titulo");
$("m-practica").onclick = () => pantalla("practica");
$("b-codice").onclick = $("b-libro").onclick = abrirCodice;
$("b-cerrar-codice").onclick = cerrarCodice;
$("i-seguir").onclick = () => gesto("continuar");
$("i-saltar").onclick = () => mandar("saltar");
$("m-campana").onclick = () => pantalla("portada");
$("m-opciones").onclick = () => pantalla("opciones");
$("m-libre").onclick = () => { const libre = P.misiones.find((m) => m.libre); if (libre) mostrarParte(libre); };
$("m-aleatoria").onclick = abrirAleatoria;
// Cada botón de menú suena al pulsarlo (los de orden ya suenan al obedecer la tropa)
addEventListener("click", (e) => {
  const b = e.target.closest && e.target.closest("button");
  if (b && P && !b.closest("#acciones")) Altavoz.tocar(P.sonido.clic);
}, true);
addEventListener("resize", () => { if (pantallaActual === "titulo" && P) pintarTitulo(); });
$("b-batalla").onclick = () => misionVista && empezarMision({ clase: "mision", nombre: misionVista.nombre, campana: misionVista.libre ? "" : P.elegida });
$("b-nueva").onclick = () => { if (confirm(P.textos.borrar)) { borrarCampana(); trasPortada = "opciones"; pedirPortada(); } };
$("b-soltar").onclick = () => elegir(null);
$("b-plegar").onclick = () => { Efectos.ajustar({ panel_plegado: !Efectos.ajustes().panel_plegado }); ponerEfectos(); };
document.addEventListener("visibilitychange", () => D && document.hidden && ponerPausa(true));

// Sonido: sí/no en la barra y, al lado, los volúmenes de música y efectos (se guardan en el navegador)
$("b-sonido").onclick = () => Sonido.ajustar({ activo: !Sonido.ajustes().activo });
$("b-volumen").onclick = () => { $("volumen").hidden = !$("volumen").hidden; };
$("v-musica").oninput = (e) => Sonido.ajustar({ musica: e.target.value / 100 });
$("v-efectos").oninput = (e) => Sonido.ajustar({ efectos: e.target.value / 100 });
$("v-efectos").onchange = () => Altavoz.orden(true);          // para oír cómo queda
Sonido.alCambiar((a) => {
  ponerBarra();
  $("v-musica").value = a.musica * 100;
  $("v-efectos").value = a.efectos * 100;
  Altavoz.intentar();
});
addEventListener("pointerdown", (e) => { if (!$("sonido").contains(e.target)) $("volumen").hidden = true; }, true);

// ---- ratón, dedos y teclas -------------------------------------------------------------------
function tropaEn(x, y) {
  const t = DB.toque;
  let mejor = null, cerca = Infinity;
  for (const u of estado.unidades) {
    if (!viva(u)) continue;
    if (peanas) {                                    // el área de toque es la peana
      const d = Peana.dentro(u, x, y, Math.max(DB.peana.toque_holgura_m, t.radio_px / camara.z));
      if (d >= 0 && d < cerca) { mejor = u; cerca = d; }
      continue;
    }
    const d = Math.hypot(u.pos[0] - x, u.pos[1] - y);
    const alcance = Math.max((radios.get(u.id) || 0) + t.holgura_m, t.radio_px / camara.z);
    if (d <= alcance && d < cerca) { mejor = u; cerca = d; }
  }
  return mejor;
}

// Un toque: tropa propia = elegirla · enemiga = atacarla (o tirarle) · suelo = ir
// Con varias elegidas (o un grupo) la orden va a todas; con «Varias» activo, tocar una tropa propia la añade o la quita
function tocar(x, y) {
  if (!estado) return;
  if (elegida !== null && !unidad(elegida)) elegida = null;
  const u = tropaEn(x, y), sel = elegidas();
  if (Obras.toque(x, y, u, sel)) return;           // el trazo de «Fortificar», o una empalizada ajena
  if (u && mia(u.id)) return modoVarias && manda(u) ? alternar(u.id) : elegir(u.id);
  if (!sel.length) return u ? elegir(u.id) : undefined;
  if (sel.length > 1 || grupoElegido) aTodas(u ? ["atacar", u.id] : ["ir", [x, y]]);
  else {
    const sabe = info(sel[0]).ordenes;
    ordenar(u ? [sabe.includes("tirar") ? "tirar" : "atacar", u.id] : ["ir", [x, y]], sel[0]);
  }
  if (modoVarias) ponerVarias(false);              // dada la orden, el dedo vuelve a mover el mapa
  destellos.push({ x, y, color: DB.seleccion.color, hasta: performance.now() + DB.chispa.dura_s * 1000 });
}

function acercar(factor, px, py) {
  const [x, y] = aMundo(px, py), e = DB.encuadre;
  camara.z = Math.max(e.zoom_min, Math.min(e.zoom_max, camara.z * factor));
  camara.x = x - (px - innerWidth / 2) / camara.z;
  camara.y = y + (py - innerHeight / 2) / camara.z;
}

// Mantener pulsado sin mover: sobre una tropa propia, la añade a las elegidas (o la quita); en el suelo,
// lo que se arrastre después es un recuadro
function mantenida(a) {
  if (a !== arrastre || a.movido || dedos.size !== 1 || !estado) return;
  const [x, y] = aMundo(a.x0, a.y0), u = tropaEn(x, y);
  a.larga = true;
  destellos.push({ x, y, color: DB.grupo.color, hasta: performance.now() + DB.chispa.dura_s * 1000 });
  if (u && manda(u)) alternar(u.id); else a.recuadro = true;
}

// Al soltar el recuadro: quedan elegidas las tropas propias que caen dentro (con mayúsculas, se suman)
function elegirRecuadro([x0, y0, x1, y1], sumar) {
  const dentro = estado.unidades.filter((u) => {
    const [px, py] = aPantalla(u.pos[0], u.pos[1]);
    return manda(u) && px >= Math.min(x0, x1) && px <= Math.max(x0, x1) && py >= Math.min(y0, y1) && py <= Math.max(y0, y1);
  }).map((u) => u.id);
  if (dentro.length) elegirVarias(sumar ? [...elegidas(), ...dentro] : dentro);
}

const dedos = new Map();      // id -> {x, y}
let arrastre = null;          // {x0, y0, movido, pinza, recuadro, larga, sumar}
let pulsacion = 0;            // el reloj de «mantener pulsado»
const centroDedos = () => {
  const p = [...dedos.values()];
  return [(p[0].x + p[1].x) / 2, (p[0].y + p[1].y) / 2, Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y)];
};

lienzo.addEventListener("pointerdown", (e) => {
  lienzo.setPointerCapture(e.pointerId);
  dedos.set(e.pointerId, { x: e.clientX, y: e.clientY });
  const uno = dedos.size === 1;
  const obra = uno && !!estado && Obras.apoya(...aMundo(e.clientX, e.clientY), elegidas());   // el dedo traza la obra
  arrastre = { x0: e.clientX, y0: e.clientY, movido: !uno, pinza: uno ? null : centroDedos(), obra,
               recuadro: uno && !obra && (modoVarias || e.shiftKey), larga: false, sumar: e.shiftKey };
  recuadro = null;
  clearTimeout(pulsacion);
  const a = arrastre;
  if (uno && D && !obra) pulsacion = setTimeout(() => mantenida(a), DB.toque.mantener_ms);
});
// La tropa bajo el dedo o el ratón: si es enemiga se ven sus radios de acción
function mirarBajo(e) {
  if (!D || !estado) return;
  const u = tropaEn(...aMundo(e.clientX, e.clientY));
  sobre = u ? u.id : null;
}
lienzo.addEventListener("pointerdown", mirarBajo);
lienzo.addEventListener("pointermove", mirarBajo);
lienzo.addEventListener("pointermove", (e) => {
  const dedo = dedos.get(e.pointerId);
  if (!dedo || !arrastre || !D) return;
  if (dedos.size === 1) {
    if (arrastre.obra) { Obras.arrastra(...aMundo(e.clientX, e.clientY)); return; }
    if (!arrastre.movido && Math.hypot(e.clientX - arrastre.x0, e.clientY - arrastre.y0) < DB.toque.arrastre_px) return;
    arrastre.movido = true;
    clearTimeout(pulsacion);
    if (arrastre.recuadro) { recuadro = [arrastre.x0, arrastre.y0, e.clientX, e.clientY]; return; }
    if (arrastre.larga) return;                      // mantuvo sobre una tropa: ya está hecho
    camara.x -= (e.clientX - dedo.x) / camara.z;
    camara.y += (e.clientY - dedo.y) / camara.z;
    dedo.x = e.clientX; dedo.y = e.clientY;
    return;
  }
  dedo.x = e.clientX; dedo.y = e.clientY;
  const [cx, cy, d] = centroDedos(), [ax, ay, ad] = arrastre.pinza;
  camara.x -= (cx - ax) / camara.z;
  camara.y += (cy - ay) / camara.z;
  acercar(d / Math.max(1, ad), cx, cy);
  arrastre.pinza = [cx, cy, d];
});
const soltar = (e) => {
  if (!dedos.delete(e.pointerId) || !arrastre) return;
  clearTimeout(pulsacion);
  if (dedos.size) {                         // queda un dedo: sigue arrastrando desde donde está
    const [resto] = dedos.values();
    arrastre = { x0: resto.x, y0: resto.y, movido: true, pinza: null };
    recuadro = null;
    return;
  }
  if (arrastre.obra) { if (e.type === "pointerup") Obras.suelta(...aMundo(e.clientX, e.clientY)); }
  else if (recuadro && e.type === "pointerup") elegirRecuadro(recuadro, arrastre.sumar);
  else if (!arrastre.movido && !arrastre.larga && e.type === "pointerup") tocar(...aMundo(e.clientX, e.clientY));
  arrastre = recuadro = null;
};
lienzo.addEventListener("pointerup", soltar);
lienzo.addEventListener("pointercancel", soltar);
lienzo.addEventListener("wheel", (e) => {
  e.preventDefault();
  if (D) acercar(Math.pow(DB.encuadre.rueda, -e.deltaY), e.clientX, e.clientY);
}, { passive: false });
lienzo.addEventListener("contextmenu", (e) => e.preventDefault());

addEventListener("keydown", (e) => {
  if (!D || !estado || e.metaKey || e.ctrlKey) return;
  const propias = [...$("tropas").children].map((b) => Number(b.dataset.uid));
  const tecla = e.key.length === 1 ? e.key.toLowerCase() : e.key;
  const fijas = {
    " ": () => ponerPausa(!pausa),
    v: cambiarVelocidad,
    e: encuadrar,
    Escape: () => { modoVarias = false; elegir(null); },
    g: agrupar,
    "+": () => acercar(DB.encuadre.tecla, innerWidth / 2, innerHeight / 2),
    "-": () => acercar(1 / DB.encuadre.tecla, innerWidth / 2, innerHeight / 2),
  };
  const de = D.mando.botones.find((o) => o.tecla === tecla && elegida !== null && mia(elegida) && info(elegida).ordenes.includes(o.sabe));
  const numero = Number(tecla) >= 1 && propias[Number(tecla) - 1] !== undefined;
  const accion = fijas[tecla] || (de && (() => pulsar(de))) || (numero && (() => elegir(propias[Number(tecla) - 1])));
  if (!accion) return;
  e.preventDefault();
  accion();
});

// Para probar desde la consola (o desde un guion): estado, órdenes y medida de velocidad
window.mando = {
  estado: () => estado, datos: () => D, camara, tocar, elegir, ordenar, aPantalla,
  // varias tropas y grupos: elegirVarias([uids]), agrupar(), elegirGrupo(gid), aTodas(orden), varias(true|false)
  elegirVarias, elegirGrupo, agrupar, aTodas, elegidas, varias: ponerVarias, alternar,
  portada: () => P, abrir: (nombre) => mostrarParte(P.misiones.find((m) => m.nombre === nombre)),
  empezar: empezarMision, salir, pilotar: () => mandar("pilotar"), guardar: guardarCampana, leer: leerCampana,
  medir: (pasos = 400, tanda = 2) => mandar("medir", { pasos, tanda }),
  // estilo("peana" | "figuras" | "simbolos"): cambia cómo se dibujan las tropas en la misión en marcha
  estilo: (nombre) => { DB.estilo = nombre; if ((nombre === "figuras" && !hojas) || (nombre === "peana" && !peanas)) { const c = caidos; prepararFiguras(); caidos = c; } },
  peana: Peana,
  hojas: () => hojas, hojas_ms: 0, repintadas: 0,
  pasos_s: 0, puede: 0, medida: null, cuadro_ms: 0, cuadros: 0, pintado: null, sonido: Sonido, altavoz: Altavoz,
};
