// Parte de la misión: el texto, los objetivos y las tropas con que se entra (en HTML), sobre el mapa
// de la campaña apagado y centrado en el lugar de la misión.
import { bus, E } from "../bus.js";
import { $, elemento, pantalla } from "../dom.js";
import { MapaCampana } from "../mapa_campana.js";
import { empezar, partida } from "../partida.js";
import { poner, reloj } from "../util.js";

export class Parte extends Phaser.Scene {
  constructor() { super("Parte"); }

  create(m) {
    const cfg = partida.cfg, t = cfg.textos, px = this.registry.get("px");
    $("p-lugar").textContent = m.lugar;
    $("p-titulo").textContent = m.titulo;
    $("p-texto").textContent = m.texto;
    $("p-objetivos").replaceChildren(...m.objetivos.map((o) => elemento("li", o)));
    $("p-fuerzas").replaceChildren(...m.fuerzas.map((f) => {
      const datos = [f.tipo, poner(t.hombres, f), m.libre ? "" : f.grado,
        f.llega_s ? poner(t.refuerzo, { reloj: reloj(f.llega_s) }) : ""].filter(Boolean).join(" · ");
      return elemento("li", `${f.nombre} `, elemento("small", datos));
    }));
    $("p-notas").textContent = `${poner(t.enemigos, { n: m.enemigos })} ${poner(t.limite, { reloj: reloj(m.limite_s) })}`;
    $("b-volver").onclick = () => bus.emit(E.VOLVER);
    $("b-batalla").onclick = () => empezar(m.nombre);
    pantalla("parte");
    $("parte").scrollTop = 0;

    // de fondo, el mapa de la campaña ampliado sobre el lugar de la misión
    this.mapa = new MapaCampana(this, partida.P, cfg, px, false);
    const colocar = () => {
      const { width, height } = this.scale.gameSize, F = cfg.parte.fondo;
      const ancho = Math.max(width, height / cfg.portada.proporcion) * F.aumento;
      this.mapa.colocar({ x: 0, y: 0, ancho });
      const [x, y] = this.mapa.punto(m.donde);
      this.mapa.caja.setPosition(width / 2 - x, height * F.alto - y).setAlpha(F.alfa);
    };
    this.scale.on("resize", colocar);
    this.events.once("shutdown", () => this.scale.off("resize", colocar));
    colocar();
    this.cameras.main.fadeIn(cfg.pantalla.fundido_ms);
  }
}
