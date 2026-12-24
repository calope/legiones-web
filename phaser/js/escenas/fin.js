// Fin de la misión: se abre sobre la batalla (que sigue viéndose detrás). El cuadro con el resultado
// y cómo queda cada tropa va en HTML; Phaser oscurece el campo y, si se gana, deja caer laurel.
import { $, elemento } from "../dom.js";
import { empezar, partida, salir } from "../partida.js";
import { ATLAS } from "../texturas.js";
import { tinta } from "../util.js";

export class Fin extends Phaser.Scene {
  constructor() { super("Fin"); }

  create(fin) {
    const D = partida.D, t = D.textos, F = D.fin, px = this.registry.get("px"), gana = fin.resultado === "victoria";
    const { width, height } = this.scale.gameSize;
    const velo = this.add.rectangle(0, 0, width, height, tinta(F.velo[fin.resultado])).setOrigin(0).setAlpha(0);
    this.tweens.add({ targets: velo, alpha: F.velo_alfa, duration: F.velo_ms });
    if (gana) {
      const L = F.laurel, atlas = this.registry.get("atlas"), k = (px * atlas.escala) / atlas.marcos.hoja.ancho_m;
      this.add.particles(0, 0, ATLAS, { frame: "hoja", x: { min: 0, max: width }, y: -L.tam_px[1] * px,
        lifespan: L.vida_ms, speedY: { min: L.cae[0] * px, max: L.cae[1] * px }, speedX: { min: -L.deriva * px, max: L.deriva * px },
        rotate: { start: 0, end: L.giro }, scale: { min: L.tam_px[0] * k, max: L.tam_px[1] * k }, alpha: { start: 1, end: 0 },
        tint: L.colores.map(tinta), frequency: L.cada_ms, quantity: 1 });
    }
    const alCambiar = (talla) => velo.setSize(talla.width, talla.height);
    this.scale.on("resize", alCambiar);

    $("fin").className = fin.resultado;
    $("fin-titulo").textContent = fin.titulo;
    $("fin-texto").textContent = fin.texto;
    $("fin-tropas").replaceChildren(...fin.informe.map((l) => {
      const fila = elemento("tr", "", ...[l.nombre, `${l.hombres}/${l.inicio}`, l.estado_texto, l.grado].map((texto) => elemento("td", texto)));
      fila.className = l.estado;
      return fila;
    }));
    const nota = D.mision.libre ? t.nota_libre : !gana ? t.nota_pierde : fin.cambia ? t.nota_gana : t.nota_repite;
    $("fin-nota").textContent = gana && !fin.siguiente && !D.mision.libre ? `${t.campana_hecha} ${nota}` : nota;
    $("b-siguiente").hidden = !(gana && fin.siguiente);
    $("b-siguiente").onclick = () => salir(fin.siguiente);
    $("b-otra").classList.toggle("principal", !gana);
    $("b-otra").onclick = () => empezar(D.mision.nombre);
    $("b-campana").onclick = () => salir();
    $("b-seguir").onclick = () => this.scene.stop();
    $("fin").hidden = false;
    this.events.once("shutdown", () => {
      this.scale.off("resize", alCambiar);
      $("fin").hidden = true;
    });
  }
}
