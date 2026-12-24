// La cámara del campo: un centro en metros y un zoom en píxeles por metro, sobre la cámara de
// Phaser. Arrastrar mueve, la rueda y el pellizco acercan, y un toque sin arrastre sale por el bus
// (`toque`, y `doble_toque` si llega otro enseguida en el mismo sitio).
import { bus, E } from "../bus.js";
import { entre } from "../util.js";

export class Camara {
  constructor(escena, limites, cfg, px) {
    Object.assign(this, { escena, limites, c: cfg, px, cam: escena.cameras.main, x: 0, y: 0, z: cfg.zoom_min, viaje: null });
    this.gestos();
    this.aplicar();
  }

  get ancho() { return this.cam.width; }
  get alto() { return this.cam.height; }

  aplicar() {
    const l = this.limites;
    this.z = entre(this.z, this.c.zoom_min * this.px, this.c.zoom_max * this.px);
    this.x = entre(this.x, l.x0, l.x1);
    this.y = entre(this.y, l.y0, l.y1);
    this.cam.setZoom(this.z);
    this.cam.centerOn(this.x, -this.y);
  }

  aPantalla(x, y) { return [this.ancho / 2 + (x - this.x) * this.z, this.alto / 2 - (y - this.y) * this.z]; }
  aMundo(px, py) { return [this.x + (px - this.ancho / 2) / this.z, this.y - (py - this.alto / 2) / this.z]; }

  mover(dx, dy) {
    this.parar();
    this.x -= dx / this.z;
    this.y += dy / this.z;
    this.aplicar();
  }

  // Acerca o aleja dejando quieto el punto de la pantalla (px, py)
  acercar(factor, px = this.ancho / 2, py = this.alto / 2) {
    this.parar();
    const [x, y] = this.aMundo(px, py);
    this.z = entre(this.z * factor, this.c.zoom_min * this.px, this.c.zoom_max * this.px);
    this.x = x - (px - this.ancho / 2) / this.z;
    this.y = y + (py - this.alto / 2) / this.z;
    this.aplicar();
  }

  parar() {
    if (this.viaje) this.viaje.stop();
    this.viaje = null;
  }

  // Va a {x, y, z} (lo que falte se queda como está); con `ms` > 0, en un viaje suave
  ir(destino, ms = this.c.viaje_ms) {
    this.parar();
    if (!ms) { Object.assign(this, destino); this.aplicar(); return; }
    this.viaje = this.escena.tweens.add({ targets: this, ...destino, duration: ms, ease: "Cubic.easeOut",
      onUpdate: () => this.aplicar(), onComplete: () => { this.viaje = null; } });
  }

  // Encuadra los puntos [[x, y], ...] dejando libres `arriba` y `abajo` píxeles (barra y panel)
  encuadrar(puntos, arriba = 0, abajo = 0, ms = this.c.viaje_ms) {
    if (!puntos.length) return;
    const xs = puntos.map((p) => p[0]), ys = puntos.map((p) => p[1]), g = this.c.margen_m;
    const [x0, x1, y0, y1] = [Math.min(...xs) - g, Math.max(...xs) + g, Math.min(...ys) - g, Math.max(...ys) + g];
    const z = entre(Math.min(this.ancho / (x1 - x0), (this.alto - arriba - abajo) / (y1 - y0)),
      this.c.zoom_min * this.px, this.c.zoom_encuadre_max * this.px);
    this.ir({ x: (x0 + x1) / 2, y: (y0 + y1) / 2 - (abajo - arriba) / 2 / z, z }, ms);
  }

  // ---- ratón y dedos -------------------------------------------------------------------------
  gestos() {
    const e = this.escena.input, t = this.c.toque;
    e.addPointer(1);                                           // dos dedos para el pellizco
    let movido = false, pinza = null, ultimo = null;           // ultimo: {x, y, ms} del toque anterior
    const dedos = () => e.manager.pointers.filter((p) => p.isDown);
    const medir = ([a, b]) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, d: Math.hypot(a.x - b.x, a.y - b.y) });
    const antes = new Map();                                   // dónde estaba cada dedo
    e.on("pointerdown", (p) => {
      antes.set(p.id, [p.x, p.y]);
      const abajo = dedos();
      movido = abajo.length > 1;
      pinza = abajo.length > 1 ? medir(abajo) : null;
    });
    e.on("pointermove", (p) => {
      if (!p.isDown) return;
      const [ax, ay] = antes.get(p.id) || [p.x, p.y], abajo = dedos();
      if (abajo.length > 1) {
        const ahora = medir(abajo);
        if (pinza) {
          this.mover(ahora.x - pinza.x, ahora.y - pinza.y);
          this.acercar(ahora.d / Math.max(1, pinza.d), ahora.x, ahora.y);
        }
        pinza = ahora;
        movido = true;
        return;
      }
      if (!movido && Math.hypot(p.x - p.downX, p.y - p.downY) < t.arrastre_px * this.px) return;
      movido = true;
      antes.set(p.id, [p.x, p.y]);
      this.mover(p.x - ax, p.y - ay);
    });
    e.on("pointerup", (p) => {
      pinza = null;
      if (movido || dedos().length) return;
      const [x, y] = this.aMundo(p.x, p.y), ahora = this.escena.time.now;
      const doble = ultimo && ahora - ultimo.ms < t.doble_ms && Math.hypot(p.x - ultimo.x, p.y - ultimo.y) < t.doble_px * this.px;
      ultimo = doble ? null : { x: p.x, y: p.y, ms: ahora };
      bus.emit(doble ? E.DOBLE_TOQUE : E.TOQUE, { x, y });
    });
    e.on("wheel", (p, _cosas, _dx, dy) => this.acercar(Math.pow(this.c.rueda, -dy), p.x, p.y));
  }
}
