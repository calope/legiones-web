// Obrero: aquí vive la lógica de Legiones. La página solo dibuja y manda órdenes.
// La lógica es el núcleo de Swift en WebAssembly (js/logica-swift.js) o, para comparar, la de Python en Pyodide
// (js/logica-python.js): lo dice ?nucleo=swift|python (lo pasa la página) o, si no, config/nucleo.yaml
// (nucleo/arranque.json). Las dos dan lo mismo: aquí está lo común (el latido y los mensajes).
// Mensajes que recibe: {tipo: "portada"|"mision"|"parte"|"salir"|"pausa"|"velocidad"|"orden"|"reiniciar"|
//                             "mandar"|"pilotar"|"medir", ...}
// Mensajes que manda:  carga (texto de progreso), listo, portada, parte, inicio, estado, respuesta,
//                      mandado, medida, error.
// `mision` y `parte` llevan `clase`: "mision" (una de campaña o libre, por `nombre` y `campana`),
// "aleatoria" (`semilla`, `tamano`), "etapa" (`semilla`, `etapa`, `n`: una batalla de una campaña aleatoria)
// o "leccion" (`clave`: una lección de la práctica; con ella valen `gesto` {nombre} y `saltar`).
// La campaña guardada (JSON) la tiene la página (localStorage) y viaja en `guardado`.
//
// Cada lógica deja en `self.Logica`: arrancar(arranque, decir, raiz) (promesa), portada(m) y parte(m) (texto JSON) y
// partida(m), con inicio() → [texto, terreno, altura], tic(pasos) → [texto, soldados, vuelo] (ArrayBuffer),
// ordenar(tropa, orden) y mandar(orden) (texto JSON), gesto(nombre), saltar(), pilotar() y cerrar().
"use strict";
const VERSION = new URLSearchParams(self.location.search);
const PEDIDA = VERSION.get("nucleo");
VERSION.delete("nucleo");
const CONSULTA = String(VERSION) ? `?${VERSION}` : "";                 // «?v=…» del despliegue, para lo que se baja
const RAIZ = new URL("../", self.location);                           // ui/mando
const ruta = (r) => new URL(r + CONSULTA, RAIZ).href;

let partida = null, datos = null;
let pausa = false, velocidad = 1, deuda = 0, antes = 0, reloj = null;
let actual = null;            // el mensaje `mision` de la batalla en marcha (para reiniciarla)

const decir = (tipo, cosas = {}, ceder = []) => self.postMessage({ tipo, ...cosas }, ceder);

async function arrancar() {
  const arranque = await (await fetch(ruta("nucleo/arranque.json"))).json();
  const cual = arranque[PEDIDA] ? PEDIDA : arranque.defecto;
  importScripts(new URL(arranque[cual].guion + CONSULTA, self.location).href);
  await self.Logica.arrancar(arranque[cual], decir, ruta);
  decir("listo", { nucleo: cual });
}

function salir() {
  clearTimeout(reloj);
  if (partida) partida.cerrar();
  partida = null;
}

function empezar() {
  salir();
  partida = self.Logica.partida(actual);
  const [texto, terreno, altura] = partida.inicio();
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
  const [texto, soldados, vuelo] = partida.tic(pasos);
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
  portada: (m) => decir("portada", { texto: self.Logica.portada(m), abrir: m.abrir || null }),
  parte: (m) => decir("parte", { clase: m.clase, pedido: m, texto: self.Logica.parte(m) }),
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
    for (let i = 0; i < m.pasos; i += m.tanda) partida.tic(m.tanda);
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
