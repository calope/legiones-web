// Obrero: aquí vive Pyodide con la lógica de Legiones. La página solo dibuja y manda órdenes
// (js/enlace.js es quien habla con él y lo reparte por el bus).
// Mensajes que recibe: {tipo: "portada"|"mision"|"marcha"|"salir"|"pausa"|"velocidad"|"orden"|"reiniciar"|
//                             "pilotar"|"medir", ...}
// Mensajes que manda:  carga (texto de progreso), listo, portada, inicio, estado, respuesta,
//                      medida, error.
// La campaña guardada (JSON) la tiene la página (localStorage) y viaja en `guardado`.
const RAIZ = "/app";
let pyodide = null, puente = null, partida = null, datos = null, arranque = null;
let pausa = false, velocidad = 1, deuda = 0, antes = 0, reloj = null;
let actual = null;            // {nombre, guardado} de la misión en marcha

const decir = (tipo, cosas = {}, ceder = []) => self.postMessage({ tipo, ...cosas }, ceder);

// Una tupla de Python (texto, bytes, bytes...) pasa a [texto, ArrayBuffer, ...] y suelta el proxy
function sacar(proxy) {
  const piezas = proxy.toJs();
  proxy.destroy();
  return piezas.map((p) => (typeof p === "string" ? p : p.slice().buffer));
}

async function arrancar() {
  decir("carga", { texto: "Bajando el paquete del juego…" });
  const registros = await (await fetch(new URL("../paquete.json", self.location))).json();
  const ficheros = new Map(registros);
  arranque = JSON.parse(ficheros.get("arranque.json"));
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
  partida = puente.Partida(actual.nombre, actual.guardado);
  const [texto, terreno, altura] = sacar(partida.inicio());
  datos = JSON.parse(texto);
  deuda = 0;
  decir("inicio", { texto, terreno, altura }, [terreno, altura]);
  mandarEstado(0);
  clearTimeout(reloj);                   // el latido empieza cuando la página avisa de que ya se ve («marcha»)
}

function mandarEstado(pasos) {
  const t0 = performance.now();
  const [texto, soldados, vuelo] = sacar(partida.tic(pasos));
  decir("estado", { texto, soldados, vuelo, pasos, ms: performance.now() - t0 }, [soldados, vuelo]);
}

// El latido: cada cuadro avanza los pasos que tocan por el tiempo real pasado (con un tope)
function latir() {
  const m = arranque.mando, ahora = performance.now();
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
  portada: (m) => decir("portada", { texto: puente.portada(m.guardado || ""), abrir: m.abrir || null }),
  mision: (m) => { actual = { nombre: m.nombre, guardado: m.guardado || "" }; empezar(); },
  salir: () => salir(),
  marcha: () => { if (!partida) return; clearTimeout(reloj); antes = performance.now(); latir(); },
  reiniciar: () => actual && empezar(),
  pilotar: () => partida && partida.pilotar(),
  orden: (m) => {
    if (!partida) return;
    const [hecho, motivo] = JSON.parse(partida.ordenar(m.unidad, JSON.stringify(m.orden)));
    decir("respuesta", { unidad: m.unidad, orden: m.orden, hecho, motivo });
    if (pausa) mandarEstado(0);          // en pausa, que el panel vea la orden ya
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
