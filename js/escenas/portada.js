// Portada: el mapa de la campaña (en Phaser) y la lista de misiones (en HTML). Tocar una misión
// abierta, en el mapa o en la lista, abre su parte.
import { bus, E } from "../bus.js";
import { borrarCampana } from "../campana.js";
import { $, boton, elemento, hueco, pantalla } from "../dom.js";
import { MapaCampana, estadoMision } from "../mapa_campana.js";
import { partida } from "../partida.js";

export class Portada extends Phaser.Scene {
  constructor() { super("Portada"); }

  create() {
    const cfg = partida.cfg, P = partida.P, t = cfg.textos, px = this.registry.get("px");
    $("ruta").style.aspectRatio = String(1 / cfg.portada.proporcion);
    pantalla("portada");
    $("portada-nota").textContent = P.misiones.filter((m) => !m.libre).every((m) => m.hecha) ? t.campana_hecha : "";
    $("lista-misiones").replaceChildren(...P.misiones.map((m, k) => {
      const e = estadoMision(m), b = boton("", () => bus.emit(E.ABRIR_PARTE, m));
      b.className = `mision ${e}`;
      b.disabled = !m.abierta;
      b.dataset.mision = m.nombre;
      b.append(Object.assign(elemento("span", m.libre ? cfg.portada.letra_libre : String(k + 1)), { className: "numero" }),
        Object.assign(elemento("span", "", elemento("b", m.titulo), elemento("small", m.lugar)), { className: "cuerpo" }),
        Object.assign(elemento("span", t.estados_mision[e]), { className: "marca" }));
      return b;
    }));
    $("b-nueva").onclick = () => { if (confirm(t.borrar)) { borrarCampana(); bus.emit(E.PEDIR_PORTADA); } };
    this.mapa = new MapaCampana(this, P, cfg, px);
    const colocar = () => this.mapa.colocar(hueco("ruta", px));
    this.scale.on("resize", colocar);
    this.events.once("shutdown", () => this.scale.off("resize", colocar));
    colocar();
    this.cameras.main.fadeIn(cfg.pantalla.fundido_ms);
  }
}
