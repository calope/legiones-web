// Batalla: el campo. Monta el terreno, la cámara, las tropas, lo que vuela, los efectos, las marcas
// del suelo y los rótulos, y cada cuadro los pone al día con el último estado de la lógica. El mando
// (barra, panel, avisos) es HTML y va por su cuenta (js/hud.js); aquí solo se dibuja y se toca.
import { bus, oir, E } from "../bus.js";
import { pantalla } from "../dom.js";
import { tapado } from "../hud.js";
import { partida, unidad, viva, mia, elegir, tocar } from "../partida.js";
import { Camara } from "../batalla/camara.js";
import { Efectos } from "../batalla/efectos.js";
import { Marcas } from "../batalla/marcas.js";
import { Rotulos } from "../batalla/rotulos.js";
import { ponerTerreno } from "../batalla/terreno.js";
import { Tropas } from "../batalla/tropas.js";
import { Vuelo } from "../batalla/vuelo.js";

// Las capas del campo, de abajo arriba; la última no se mueve con la cámara
const CAPAS = ["terreno", "suelo", "tropas", "aire", "pantalla"];

export class Batalla extends Phaser.Scene {
  constructor() { super("Batalla"); }

  create({ D, pintado }) {
    const px = this.registry.get("px"), atlas = this.registry.get("atlas");
    pantalla("batalla");
    const capas = Object.fromEntries(CAPAS.map((n) => [n, this.add.container(0, 0)]));
    this.terreno = ponerTerreno(this, capas.terreno, D, pintado);
    this.marcas = new Marcas(this, capas.suelo, D);
    this.tropas = new Tropas(this, capas.tropas, D, atlas);
    this.vuelo = new Vuelo(this, capas.aire, D, atlas);
    this.rotulos = new Rotulos(this, capas.pantalla, D, px);
    this.camara = partida.camara = new Camara(this, this.terreno.limites, D.camara, px);
    const fija = this.cameras.add(0, 0, this.scale.width, this.scale.height);      // la de los rótulos
    fija.ignore(CAPAS.slice(0, -1).map((n) => capas[n]));
    this.cameras.main.ignore(capas.pantalla);
    Object.assign(this, { D, px, pasoVisto: 0, encuadrada: false });

    oir(this, E.ESTADO, this.tomar, this);                // antes que los efectos: ellos miran las tropas
    this.efectos = new Efectos(this, capas, D, atlas, this.tropas);
    oir(this, E.TOQUE, ({ x, y }) => tocar(x, y, this.tropaEn(x, y)));
    oir(this, E.DOBLE_TOQUE, ({ x, y }) => this.centrar(this.tropaEn(x, y)));
    oir(this, E.ENCUADRAR, () => this.encuadrar());
    oir(this, E.ELECCION, (uid) => this.aLaVista(uid));
    this.events.once("shutdown", () => {
      this.terreno.retirar();
      partida.camara = null;
    });
    if (partida.estado) this.tomar(partida.estado, partida.soldados, partida.vuelo);
    bus.emit(E.PEDIR_MARCHA);                             // el campo está listo: que la lógica eche a andar
    this.cameras.main.fadeIn(D.pantalla.fundido_ms);
  }

  tomar(e, soldados, vuelo) {
    this.tropas.tomar(e, soldados);
    this.vuelo.tomar(vuelo);
    if (!this.encuadrada) {
      this.pasoVisto = e.paso;
      this.encuadrar(0);
    }
  }

  tropaEn(x, y) {
    return this.tropas.en(x, y, this.camara.z / this.px, partida.estado.unidades.filter(viva));
  }

  // Todas las tropas vivas a la vista, sin lo que tapan la barra y el panel
  encuadrar(ms) {
    if (!partida.estado) return;
    const t = tapado();
    this.camara.encuadrar(partida.estado.unidades.filter(viva).map((u) => u.pos), t.arriba * this.px, t.abajo * this.px, ms);
    this.encuadrada = true;
  }

  // Dos toques sobre una tropa: la cámara va a ella (y, si es propia, queda elegida)
  centrar(tropa) {
    if (!tropa) return;
    if (mia(tropa.id)) elegir(tropa.id);
    const t = tapado(), z = Math.max(this.camara.z, this.D.camara.zoom_doble * this.px);
    this.camara.ir({ x: tropa.pos[0], y: tropa.pos[1] - ((t.abajo - t.arriba) * this.px) / 2 / z, z });
  }

  // Si la tropa elegida queda debajo de la barra o del panel (que crece al elegir), la cámara la saca
  aLaVista(uid) {
    const u = uid === null ? null : unidad(uid);
    if (!u) return;
    const t = tapado(), c = this.camara, g = this.D.camara.a_la_vista_px * this.px, [, y] = c.aPantalla(...u.pos);
    const arriba = t.arriba * this.px + g, abajo = c.alto - t.abajo * this.px - g;
    if (y > abajo) c.ir({ y: c.y - (y - abajo) / c.z }); else if (y < arriba) c.ir({ y: c.y + (arriba - y) / c.z });
  }

  update(_ahora, dt) {
    const e = partida.estado, D = this.D;
    if (!e) return;
    // los pasos que «ve» el dibujo corren detrás del último estado, sin saltos
    const pasos = partida.pausa ? 0 : (Math.min(dt, D.pantalla.dt_max_ms) / 1000) * D.pasos_por_segundo * D.mando.velocidades[partida.velocidad];
    this.pasoVisto = Math.min(e.paso, Math.max(this.pasoVisto + pasos, e.paso - D.mando.pasos_max));
    const z = this.camara.z / this.px, elegida = partida.elegida === null ? null : unidad(partida.elegida);
    this.terreno.alAcercar(z);
    this.tropas.mover(pasos, z);
    this.vuelo.pintar(this.pasoVisto, z, (uid) => this.tropas.radio(uid));
    this.efectos.seguir();
    this.marcas.pintar(e, elegida, elegida ? this.tropas.radio(elegida.id) : 0, this.camara.z, this.px);
    this.rotulos.pintar(e, this.camara, this.tropas, partida.elegida);
    partida.ritmo.fps = this.game.loop.actualFps;
  }
}
