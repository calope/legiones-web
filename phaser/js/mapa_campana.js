// El mapa de la campaña: la Galia dibujada en una textura (tierra con grano, mar, ríos, bosques y
// la ruta a rayas) y, encima, un nodo por misión que se puede tocar si está abierta. Lo usan la
// portada (entero, con nodos) y el parte (de fondo, apagado). Medidas y colores: `portada:`.
import { bus, E } from "./bus.js";
import { PI, sorteo, tinta } from "./util.js";

export const estadoMision = (m) => (m.libre ? "libre" : m.hecha ? "hecha" : m.abierta ? "abierta" : "cerrada");

export class MapaCampana {
  constructor(escena, P, cfg, px, conNodos = true) {
    Object.assign(this, { escena, P, cfg, px, pm: cfg.portada, conNodos, caja: escena.add.container(0, 0), n: 0 });
    escena.events.once("shutdown", () => this.limpiar());
  }

  limpiar() {
    this.escena.tweens.killTweensOf(this.caja.list);
    this.caja.removeAll(true);
    if (this.escena.textures.exists("campana")) this.escena.textures.remove("campana");
  }

  // Pinta el mapa en el rectángulo {x, y, ancho} (px del lienzo); el alto sale de la proporción
  colocar({ x, y, ancho }) {
    const { pm, escena, px } = this, c = pm.colores, alto = ancho * pm.proporcion, k = ancho / 100;
    this.limpiar();
    const lienzo = escena.textures.createCanvas("campana", Math.ceil(ancho), Math.ceil(alto)), ctx = lienzo.getContext();
    ctx.fillStyle = c.tierra;
    ctx.fillRect(0, 0, ancho, alto);
    const dado = sorteo(pm.semilla);
    for (let q = 0; q < pm.grano.motas * (ancho * alto) / 1e4; q++) {        // grano del pergamino
      ctx.fillStyle = dado() < 0.5 ? pm.grano.claro : pm.grano.oscuro;
      ctx.globalAlpha = dado() * pm.grano.alfa;
      ctx.fillRect(dado() * ancho, dado() * alto, pm.grano.px * px, pm.grano.px * px);
    }
    ctx.globalAlpha = 1;
    ctx.setTransform(k, 0, 0, k * pm.proporcion, 0, 0);                      // el dibujo va en 100 × 100
    for (const [bx, by, r] of pm.bosques) {                                  // cada bosque, un corro de copas
      for (let q = 0; q < pm.copas.n; q++) {
        const a = dado() * 2 * PI, d = Math.sqrt(dado()) * r, cr = pm.copas.radio * (0.6 + 0.8 * dado());
        ctx.fillStyle = dado() < 0.5 ? c.bosque : c.bosque_luz;
        ctx.globalAlpha = pm.copas.alfa;
        ctx.beginPath(); ctx.ellipse(bx + Math.cos(a) * d, by + Math.sin(a) * d, cr, cr / pm.proporcion, 0, 0, 2 * PI); ctx.fill();
      }
    }
    ctx.globalAlpha = 1;
    ctx.lineCap = ctx.lineJoin = "round";
    for (const d of pm.rios) {
      const rio = new Path2D(d);
      ctx.strokeStyle = c.ribera; ctx.lineWidth = pm.rio[0]; ctx.stroke(rio);
      ctx.strokeStyle = c.rio; ctx.lineWidth = pm.rio[1]; ctx.stroke(rio);
    }
    const costa = new Path2D(pm.costa);
    ctx.fillStyle = c.mar; ctx.fill(costa);
    ctx.strokeStyle = c.orilla; ctx.lineWidth = pm.orilla; ctx.stroke(costa);
    const campana = this.P.misiones.filter((m) => !m.libre);
    ctx.strokeStyle = c.ruta; ctx.lineWidth = pm.ruta.grosor; ctx.setLineDash(pm.ruta.raya); ctx.globalAlpha = pm.ruta.alfa;
    ctx.beginPath();
    campana.forEach((m) => ctx.lineTo(m.donde[0], m.donde[1]));
    ctx.stroke();
    lienzo.refresh();
    const marco = escena.add.rectangle(0, 0, ancho, alto).setOrigin(0).setStrokeStyle(pm.marco_px * px, tinta(c.marco));
    this.caja.add([escena.add.image(0, 0, "campana").setOrigin(0), marco]).setPosition(x, y);
    this.medidas = { x, y, ancho, alto, k };
    if (this.conNodos) this.P.misiones.forEach((m, n) => this.nodo(m, n));
    return this.medidas;
  }

  // Dónde cae en el lienzo el punto (x, y) del mapa (0 a 100)
  punto([x, y]) {
    const { k } = this.medidas;
    return [x * k, y * k * this.pm.proporcion];
  }

  nodo(m, n) {
    const { pm, escena, px } = this, c = pm.colores, e = estadoMision(m), color = tinta(c[e]);
    const [x, y] = this.punto(m.donde), r = Math.max(pm.nodo * this.medidas.k, pm.nodo_min_px * px);
    const letra = { fontFamily: this.cfg.pantalla.letra, fontStyle: "bold", fontSize: `${Math.max(pm.letra * this.medidas.k, pm.letra_min_px * px)}px` };
    const disco = escena.add.circle(x, y, r, tinta(c.tierra)).setStrokeStyle(pm.nodo_borde_px * px, color);
    const numero = escena.add.text(x, y, m.libre ? pm.letra_libre : String(n + 1), { ...letra, color: c[e] }).setOrigin(0.5);
    const derecha = m.donde[0] < pm.rotulo_gira;
    const titulo = escena.add.text(x + (derecha ? 1 : -1) * (r + pm.rotulo_px * px), y, m.titulo, { ...letra, color: c.texto })
      .setOrigin(derecha ? 0 : 1, 0.5).setAlpha(m.abierta ? 1 : pm.alfa_cerrada).setShadow(0, px, c.tierra, 2 * px, false, true);
    this.caja.add([disco, numero, titulo]);
    if (!m.abierta) return;
    const zona = new Phaser.Geom.Circle(r, r, Math.max(r, pm.toque_px * px));
    disco.setInteractive({ hitArea: zona, hitAreaCallback: Phaser.Geom.Circle.Contains, useHandCursor: true })
      .on("pointerup", () => bus.emit(E.ABRIR_PARTE, m));
    if (m.hecha || m.libre) return;
    const aro = escena.add.circle(x, y, r).setStrokeStyle(pm.nodo_borde_px * px, color);      // la que toca late
    this.caja.addAt(aro, 2);
    escena.tweens.add({ targets: aro, scale: pm.late.hasta, alpha: 0, duration: pm.late.ms, repeat: -1, ease: "Cubic.easeOut" });
  }
}
