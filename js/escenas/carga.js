// Carga: el título y el progreso mientras baja Pyodide y arranca la lógica (y, entre el parte y la
// batalla, mientras se monta la misión). Aquí se dibujan las figuras, una sola vez.
import { oir, E } from "../bus.js";
import { pantalla } from "../dom.js";
import { partida } from "../partida.js";
import { ATLAS, crearAtlas } from "../texturas.js";
import { PI } from "../util.js";

export class Carga extends Phaser.Scene {
  constructor() { super("Carga"); }

  create(datos) {
    const cfg = partida.cfg, C = cfg.carga, px = this.registry.get("px"), letra = cfg.pantalla.letra;
    pantalla("carga");
    if (!this.registry.get("atlas")) this.registry.set("atlas", crearAtlas(this.textures, cfg));
    const atlas = this.registry.get("atlas");
    this.titulo = this.add.text(0, 0, cfg.textos.titulo.toUpperCase(), { fontFamily: letra, fontStyle: "bold",
      fontSize: `${C.titulo_px * px}px`, color: C.color, letterSpacing: C.titulo_px * px * C.espaciado }).setOrigin(0.5);
    this.texto = this.add.text(0, 0, "", { fontFamily: letra, fontSize: `${C.texto_px * px}px`, color: C.color_texto, align: "center" }).setOrigin(0.5, 0);
    this.fila = [];                                     // una hilera de legionarios que cruza la pantalla
    for (let k = 0; k < C.soldados; k++) {
      const s = this.add.image(0, 0, ATLAS, C.figura).setRotation(PI / 2).setOrigin(...atlas.marcos[C.figura].origen)
        .setScale(C.soldado_px * px * atlas.escala);            // soldado_px: lo que mide un metro de la figura
      this.fila.push(s);
    }
    this.avance = { k: 0 };
    this.tweens.add({ targets: this.avance, k: 1, duration: C.cruza_ms, repeat: -1 });
    this.decir(datos.error || datos.texto || partida.cargando || cfg.textos.arrancando, !!datos.error);
    oir(this, E.CARGA, (texto) => { partida.cargando = texto; this.decir(texto, false); });
    this.scale.on("resize", this.colocar, this);
    this.events.once("shutdown", () => this.scale.off("resize", this.colocar, this));
    this.colocar();
  }

  decir(texto, error) {
    const C = partida.cfg.carga, px = this.registry.get("px");
    this.texto.setText(texto).setColor(error ? C.color_error : C.color_texto)
      .setFontSize((error ? C.error_px : C.texto_px) * px).setAlign(error ? "left" : "center");
    this.colocar();
  }

  colocar() {
    const { width, height } = this.scale.gameSize, C = partida.cfg.carga, px = this.registry.get("px");
    this.titulo.setPosition(width / 2, height * C.alto);
    this.texto.setPosition(width / 2, height * C.alto + C.soldado_px * px * C.hueco).setWordWrapWidth(width * C.ancho_texto);
  }

  update() {
    const { width, height } = this.scale.gameSize, C = partida.cfg.carga, px = this.registry.get("px");
    const paso = C.soldado_px * px * C.separa, largo = width + paso * C.soldados;
    this.fila.forEach((s, k) => s.setPosition(this.avance.k * largo - k * paso, height * C.alto + C.soldado_px * px * C.baja));
  }
}
