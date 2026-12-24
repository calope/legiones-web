// Efectos de la batalla, todos colgados del bus: polvo en las cargas y carreras, chispas en el
// cuerpo a cuerpo y en los escudos que paran un tiro, una salpicadura discreta en cada baja, el
// caído en el suelo, y flechas clavadas un rato en el escudo o en la tierra. Cifras en `efectos:`.
import { oir, E, suceso } from "../bus.js";
import { ATLAS } from "../texturas.js";
import { PI, azar, tinta } from "../util.js";

export class Efectos {
  constructor(escena, capas, D, atlas, tropas) {
    Object.assign(this, { escena, capas, D, atlas, tropas, F: D.efectos, emisores: {}, caidos: [], clavadas: [] });
    for (const [nombre, c] of Object.entries(this.F.emisores)) {
      const k = atlas.escala / atlas.marcos[c.marco].ancho_m;          // de metros a escala del marco
      this.emisores[nombre] = escena.add.particles(0, 0, ATLAS, {
        frame: c.marco, emitting: false, lifespan: { min: c.vida_ms[0], max: c.vida_ms[1] },
        speed: { min: c.velocidad[0], max: c.velocidad[1] }, angle: { min: 0, max: 360 }, rotate: { min: 0, max: 360 },
        scale: { start: c.tam_m[0] * k, end: c.tam_m[1] * k }, alpha: { start: c.alfa[0], end: c.alfa[1] },
        tint: tinta(c.color), blendMode: c.suma ? "ADD" : "NORMAL",
      });
      capas[c.capa].add(this.emisores[nombre]);
    }
    oir(escena, E.BAJA, this.baja, this);
    oir(escena, E.IMPACTO, this.impacto, this);
    oir(escena, E.PELEA, this.pelea, this);
    oir(escena, E.ESTADO, this.carreras, this);
    oir(escena, suceso("CARGA"), (s) => this.polvareda(s.uid, this.F.polvo.carga));
  }

  soltar(nombre, x, y, n = 1) { this.emisores[nombre].emitParticleAt(x, -y, n); }

  baja({ x, y, bando }) {
    const C = this.F.caidos, [a, b] = azar(x * 100, y * 100);
    const caido = this.escena.add.image(x, -y, ATLAS, `${bando}/caido`).setScale(this.atlas.escala).setRotation(a * PI).setAlpha(0);
    this.capas.suelo.add(caido);
    this.escena.tweens.add({ targets: caido, alpha: C.alfa, duration: C.cae_ms });
    this.caidos.push(caido);
    if (this.caidos.length > C.max) {                          // los más viejos se van borrando
      const viejo = this.caidos.shift();
      this.escena.tweens.add({ targets: viejo, alpha: 0, duration: C.se_va_ms, onComplete: () => viejo.destroy() });
    }
    this.soltar("sangre", x + b * C.baile_m, y, this.F.sangre.baja);
  }

  // Dónde acaba un tiro: chispa en el escudo o la cota, salpicadura si hiere, polvo si cae corto
  impacto({ x, y, resultado, clase, uid, soldado }) {
    const I = this.F.impactos[resultado], K = this.F.clavada;
    if (!I) return;
    if (I.emisor) this.soltar(I.emisor, x, y, I.n);
    if (!I.clavada || !K.clases.includes(clase)) return;
    const fig = I.clavada === "escudo" ? this.tropas.figura(uid, soldado) : null;
    if (I.clavada === "escudo" && !fig) return;
    const [a, b] = azar(x * 977, y * 613);
    const img = this.escena.add.image(x, -y, ATLAS, "clavada").setScale(this.atlas.escala);
    this.capas[fig ? "aire" : "suelo"].add(img);
    const dura = (fig ? this.D.vista.proyectiles.clavado_s : K.suelo_s) * 1000;
    this.clavadas.push({ img, fig, lado: a * K.lado_m, delante: K.delante_m, giro: b * K.giro });
    if (!fig) img.setRotation(a * PI);
    this.escena.tweens.add({ targets: img, alpha: 0, delay: dura, duration: K.se_va_ms, onComplete: () => {
      this.clavadas = this.clavadas.filter((c) => c.img !== img);
      img.destroy();
    } });
  }

  // Cuerpo a cuerpo: chispas donde un soldado de una tropa tiene cerca a la otra
  pelea({ una, otra }) {
    const P = this.F.pelea, grupos = [[una, otra], [otra, una]];
    for (let k = 0; k < P.chispas; k++) {
      if (Math.random() > P.azar) continue;
      const [de, a] = grupos[k % 2], filas = this.tropas.soldados(de), contra = this.tropas.grupos.get(a);
      if (!filas.length || !contra) continue;
      let mejor = null, cerca = Infinity;
      for (let q = 0; q < P.muestras; q++) {                  // el más adelantado de unos cuantos al azar
        const fig = filas[Math.floor(Math.random() * filas.length)];
        const d = Math.hypot(fig.x - contra.u.pos[0], fig.y - contra.u.pos[1]);
        if (d < cerca) { mejor = fig; cerca = d; }
      }
      this.soltar("chispa", mejor.x + Math.sin(mejor.rot) * P.delante_m, mejor.y + Math.cos(mejor.rot) * P.delante_m, 1);
    }
  }

  polvareda(uid, cuantos) {
    const filas = this.tropas.soldados(uid);
    for (let k = 0; k < cuantos && filas.length; k++) {
      const fig = filas[Math.floor(Math.random() * filas.length)];
      this.soltar("polvo", fig.x, fig.y, 1);
    }
  }

  carreras(e) {
    for (const u of e.unidades) if ((u.corriendo || u.rota) && !u.fuera) this.polvareda(u.id, this.F.polvo.carrera);
  }

  // Cada cuadro: las flechas clavadas en un escudo van con su soldado
  seguir() {
    for (const c of this.clavadas) {
      if (!c.fig) continue;
      const { x, y, rot, img } = c.fig, fx = Math.sin(rot), fy = Math.cos(rot);
      if (!img.active) { c.img.setVisible(false); continue; }
      c.img.setPosition(x + fx * c.delante + fy * c.lado, -(y + fy * c.delante - fx * c.lado)).setRotation(rot + PI + c.giro);
    }
  }
}
