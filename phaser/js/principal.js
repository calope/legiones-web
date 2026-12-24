// Arranque de Legiones: lee la configuración (config.json, lo de los YAML), crea el juego de Phaser
// con sus escenas y conecta por el bus el obrero, la partida, el mando y el sonido. Las escenas se
// suceden según lo que llega por el bus:
//   listo → Portada ⇄ Parte → Carga («preparando») → Batalla (+ Fin encima) → Portada o Parte
import { bus, E } from "./bus.js";
import { guardarCampana, leerCampana } from "./campana.js";
import { conectar } from "./enlace.js";
import { conectarSonido } from "./altavoz.js";
import { montarCreditos } from "./creditos.js";
import { montarHud } from "./hud.js";
import { iniciarPartida, partida, elegir, ordenar, tocar, empezar, salir } from "./partida.js";
import { pintarTerreno } from "./batalla/terreno.js";
import { Carga } from "./escenas/carga.js";
import { Portada } from "./escenas/portada.js";
import { Parte } from "./escenas/parte.js";
import { Batalla } from "./escenas/batalla.js";
import { Fin } from "./escenas/fin.js";

/* global Sonido */
const cfg = await (await fetch("config.json")).json();
const px = Math.min(devicePixelRatio || 1, cfg.pantalla.dpr_max);       // px del lienzo por px de CSS

iniciarPartida(cfg);
montarHud(cfg);
const altavoz = conectarSonido(cfg);
montarCreditos(cfg);

const juego = new Phaser.Game({
  type: Phaser.AUTO, parent: "lienzo", backgroundColor: cfg.pantalla.fondo, banner: false, disableContextMenu: true,
  scale: { mode: Phaser.Scale.NONE, width: innerWidth * px, height: innerHeight * px, zoom: 1 / px },
  render: { antialias: true, mipmapFilter: cfg.pantalla.mipmap, powerPreference: "high-performance" },
  fps: { target: cfg.pantalla.fps, smoothStep: true }, audio: { noAudio: true }, input: { windowEvents: true },
  scene: [Carga, Portada, Parte, Batalla, Fin],
});
juego.registry.set("px", px);
addEventListener("resize", () => juego.scale.resize(innerWidth * px, innerHeight * px));

// Cambia de escena: cierra las que haya y abre la pedida
function ir(clave, datos) {
  juego.scene.getScenes(true).forEach((s) => juego.scene.stop(s.scene.key));
  juego.scene.start(clave, datos);
}

bus.on(E.LISTO, () => bus.emit(E.PEDIR_PORTADA));
bus.on(E.PORTADA, (P, abrir) => {
  const mision = abrir && P.misiones.find((m) => m.nombre === abrir && m.abierta);
  if (mision) bus.emit(E.ABRIR_PARTE, mision); else ir("Portada");
});
bus.on(E.ABRIR_PARTE, (mision) => ir("Parte", mision));
bus.on(E.VOLVER, () => ir("Portada"));
bus.on(E.PEDIR_MISION, () => ir("Carga", { texto: cfg.textos.preparando }));
bus.on(E.INICIO, async (D, celdas, alturas) => {             // la Carga sigue a la vista mientras se pinta el mapa
  const t0 = performance.now(), pintado = await pintarTerreno(D, celdas, alturas);
  partida.ritmo.terreno_ms = performance.now() - t0;
  if (partida.D === D) ir("Batalla", { D, pintado });
});
bus.on(E.FIN, (fin) => juego.scene.start("Fin", fin));
bus.on(E.ERROR, (texto) => ir("Carga", { error: texto }));

juego.events.once("ready", () => conectar(cfg));

// Para probar desde la consola (o desde un guion): estado, órdenes y medida de velocidad
window.juego = {
  phaser: juego, bus, E, partida, sonido: Sonido, altavoz,
  estado: () => partida.estado, datos: () => partida.D, portada: () => partida.P, camara: () => partida.camara,
  abrir: (nombre) => bus.emit(E.ABRIR_PARTE, partida.P.misiones.find((m) => m.nombre === nombre)),
  empezar, salir, elegir, ordenar,
  tocar: (x, y) => tocar(x, y, juego.scene.getScene("Batalla").tropaEn(x, y)),
  aPantalla: (x, y) => partida.camara.aPantalla(x, y).map((v) => v / px),      // en px de CSS, para un clic
  pilotar: () => bus.emit(E.PEDIR_PILOTO),
  medir: (pasos = 400, tanda = 2) => bus.emit(E.PEDIR_MEDIR, pasos, tanda),
  guardar: guardarCampana, leer: leerCampana, ritmo: () => partida.ritmo, medida: () => partida.medida,
  atlas: () => juego.registry.get("atlas"),
};
