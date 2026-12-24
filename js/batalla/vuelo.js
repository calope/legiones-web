// Lo que va por el aire: flechas, piedras y pila. La lógica manda la tabla de tiros en vuelo y aquí
// cada uno es un sprite colocado según el paso que se está viendo; los tiros curvos suben (crecen un
// poco) y dejan su sombra en el suelo.
import { ATLAS } from "../texturas.js";
import { azar, entre } from "../util.js";

const VUELO = 9;                                      // columnas de la tabla del puente

export class Vuelo {
  constructor(escena, capa, D, atlas) {
    Object.assign(this, { escena, capa, D, atlas, tabla: new Float32Array(0), tiros: [], sombras: [] });
  }

  tomar(tabla) { this.tabla = tabla; }

  sacar(lista, k, marco) {
    if (!lista[k]) {
      lista[k] = this.escena.add.image(0, 0, ATLAS, marco);
      this.capa.add(lista[k]);
    }
    return lista[k].setFrame(marco).setVisible(true);
  }

  // `paso`: el que se ve ahora · `z`: px por metro · `radio(uid)`: el de la tropa a la que van
  pintar(paso, z, radio) {
    const P = this.D.proyectiles, cp = this.D.vista.proyectiles, v = this.tabla;
    const talla = this.atlas.escala * Math.max(1, P.min_px / z);
    let n = 0, s = 0;
    for (let i = 0; i < v.length; i += VUELO) {
      const ox = v[i], oy = v[i + 1], salida = v[i + 4], llegada = v[i + 5], curvo = v[i + 7], blanco = v[i + 8];
      let dx = v[i + 2], dy = v[i + 3];
      if (blanco >= 0) {                              // repartidos sobre la tropa a la que van
        const [a, b] = azar(ox * 1000 + salida, oy * 1000), r = Math.min(P.dispersion_m, radio(blanco));
        dx += a * r; dy += b * r;
      }
      const k = entre((paso - salida) / Math.max(1, llegada - salida), 0, 1);
      const sube = curvo ? cp.altura_curvo * Math.hypot(dx - ox, dy - oy) : 0, alto = 4 * sube * k * (1 - k);
      const x = ox + (dx - ox) * k, y = oy + (dy - oy) * k;
      const vx = dx - ox, vy = dy - oy + 4 * sube * (1 - 2 * k);              // hacia dónde va, con la subida
      const marco = P.marcos[this.D.clases[v[i + 6]]];
      this.sacar(this.tiros, n++, marco).setPosition(x, -(y + alto)).setRotation(Math.atan2(vx, vy))
        .setScale(talla * (1 + P.crece * (sube ? alto / sube : 0)));
      if (curvo) this.sacar(this.sombras, s++, "sombra_tiro").setPosition(x, -y).setScale(talla).setAlpha(P.sombra_alfa);
    }
    for (; n < this.tiros.length && this.tiros[n].visible; n++) this.tiros[n].setVisible(false);
    for (; s < this.sombras.length && this.sombras[s].visible; s++) this.sombras[s].setVisible(false);
  }
}
