// Obrero: aquí vive Pyodide con la lógica de Legiones. La página solo dibuja y manda órdenes.
// Mensajes que recibe: {tipo: "portada"|"mision"|"parte"|"salir"|"pausa"|"velocidad"|"orden"|"reiniciar"|
//                             "mandar"|"pilotar"|"medir", ...}
// Mensajes que manda:  carga (texto de progreso), listo, portada, parte, inicio, estado, respuesta,
//                      mandado, medida, error.
// `mision` y `parte` llevan `clase`: "mision" (una de campaña o libre, por `nombre` y `campana`),
// "aleatoria" (`semilla`, `tamano`), "etapa" (`semilla`, `etapa`, `n`: una batalla de una campaña aleatoria)
// o "leccion" (`clave`: una lección de la práctica; con ella valen `gesto` {nombre} y `saltar`).
// La campaña guardada (JSON) la tiene la página (localStorage) y viaja en `guardado`.
const RAIZ = "/app";
let pyodide = null, puente = null, partida = null, datos = null;
let pausa = false, velocidad = 1, deuda = 0, antes = 0, reloj = null;
let actual = null;            // el mensaje `mision` de la batalla en marcha (para reiniciarla)

// Cómo arranca la lógica cada clase de batalla, y el parte que enseña antes de empezarla
const texto = (v) => v || "";
const partidas = {
  mision: (a) => (a.campana ? puente.mision_de_campana(a.campana, a.nombre, texto(a.guardado), texto(a.dificultad))
    : puente.Partida(a.nombre, texto(a.guardado), texto(a.dificultad))),
  aleatoria: (a) => puente.batalla_aleatoria(a.semilla, texto(a.dificultad), texto(a.tamano)),
  etapa: (a) => puente.batalla_de_campana_aleatoria(a.semilla, a.etapa, a.n, texto(a.dificultad)),
  leccion: (a) => puente.leccion_(a.clave),
};
const partes = {
  aleatoria: (a) => puente.parte_aleatorio(a.semilla, texto(a.dificultad), texto(a.tamano)),
  etapa: (a) => puente.campana_aleatoria(a.semilla, a.n, texto(a.dificultad)),
};

const decir = (tipo, cosas = {}, ceder = []) => self.postMessage({ tipo, ...cosas }, ceder);

// Una tupla de Python (texto, bytes, bytes...) pasa a [texto, ArrayBuffer, ...] y suelta el proxy
function sacar(proxy) {
  const piezas = proxy.toJs();
  proxy.destroy();
  return piezas.map((p) => (typeof p === "string" ? p : p.slice().buffer));
}

async function arrancar() {
  decir("carga", { texto: "Bajando el paquete del juego…" });
  const registros = await (await fetch(new URL(`../paquete.json${self.location.search}`, self.location))).json();
  const ficheros = new Map(registros);
  const arranque = JSON.parse(ficheros.get("arranque.json"));
  decir("carga", { texto: "Cargando Python (Pyodide)…" });
  importScripts(arranque.pyodide + "pyodide.js");
  pyodide = await loadPyodide({ indexURL: arranque.pyodide });
  decir("carga", { texto: "Cargando " + arranque.paquetes.join(", ") + "…" });
  await pyodide.loadPackage(arranque.paquetes);
  decir("carga", { texto: "Preparando la campaña…" });
  for (const [ruta, texto] of ficheros) {
    const destino = `${RAIZ}/${ruta}`;
    pyodide.FS.mkdirTree(destino.slice(0, destino.lastIndexOf("/")));
    pyodide.FS.writeFile(destino, texto);
  }
  pyodide.runPython(`import sys; sys.path.insert(0, "${RAIZ}")`);
  puente = pyodide.pyimport("puente");
  decir("listo");
}

function salir() {
  clearTimeout(reloj);
  if (partida) partida.destroy();
  partida = null;
}

function empezar() {
  salir();
  partida = partidas[actual.clase || "mision"](actual);
  const [texto, terreno, altura] = sacar(partida.inicio());
  datos = JSON.parse(texto);
  deuda = 0;
  decir("inicio", { texto, terreno, altura }, [terreno, altura]);
  mandarEstado(0);
  antes = performance.now();
  clearTimeout(reloj);
  latir();
}

function mandarEstado(pasos) {
  const t0 = performance.now();
  const [texto, soldados, vuelo] = sacar(partida.tic(pasos));
  decir("estado", { texto, soldados, vuelo, pasos, ms: performance.now() - t0 }, [soldados, vuelo]);
}

// El latido: cada cuadro avanza los pasos que tocan por el tiempo real pasado (con un tope)
function latir() {
  const m = datos.mando, ahora = performance.now();
  if (!pausa) {
    deuda = Math.min(deuda + ((ahora - antes) / 1000) * datos.pasos_por_segundo * velocidad, m.pasos_max);
    const pasos = Math.floor(deuda);
    if (pasos > 0) {
      deuda -= pasos;
      mandarEstado(pasos);
    }
  }
  antes = ahora;
  reloj = setTimeout(latir, Math.max(0, 1000 / m.cuadros_s - (performance.now() - ahora)));
}

const atender = {
  pausa: (m) => { pausa = m.valor; antes = performance.now(); },
  velocidad: (m) => { velocidad = m.valor; },
  portada: (m) => decir("portada", { texto: puente.portada(m.guardado || "", m.dificultad || "", m.campana || ""), abrir: m.abrir || null }),
  parte: (m) => decir("parte", { clase: m.clase, pedido: m, texto: partes[m.clase](m) }),
  mision: (m) => { actual = m; empezar(); },
  gesto: (m) => { if (partida) { partida.gesto(m.nombre); mandarEstado(0); } },     // práctica: lo que hace el jugador
  saltar: () => { if (partida) { partida.saltar(); mandarEstado(0); } },
  salir: () => salir(),
  reiniciar: () => actual && empezar(),
  pilotar: () => partida && partida.pilotar(),
  orden: (m) => {
    if (!partida) return;
    const [hecho, motivo] = JSON.parse(partida.ordenar(m.unidad, JSON.stringify(m.orden)));
    decir("respuesta", { unidad: m.unidad, orden: m.orden, hecho, motivo });
    if (pausa) mandarEstado(0);          // en pausa, que el panel vea la orden ya
  },
  mandar: (m) => {                        // a varias tropas o a un grupo (mando.mandar)
    if (!partida) return;
    const [hecho, motivo, grupo] = JSON.parse(partida.mandar(JSON.stringify(m.orden)));
    decir("mandado", { orden: m.orden, hecho, motivo, grupo });
    if (pausa || grupo) mandarEstado(0);  // que el panel vea ya el grupo nuevo
  },
  medir: (m) => {                         // pasos a toda máquina, para saber cuánto da el equipo
    if (!partida) return;
    const t0 = performance.now();
    for (let i = 0; i < m.pasos; i += m.tanda) partida.tic(m.tanda).destroy();
    decir("medida", { pasos: m.pasos, pasos_s: (m.pasos / (performance.now() - t0)) * 1000 });
    antes = performance.now();
  },
};

self.onmessage = (e) => {
  try {
    atender[e.data.tipo](e.data);
  } catch (error) {
    decir("error", { texto: String(error) });
  }
};

arrancar().catch((error) => decir("error", { texto: String(error) }));
