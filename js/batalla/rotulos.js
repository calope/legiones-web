// Los rótulos de las tropas: nombre, hombres y una barra de moral. Van en la capa de pantalla (no
// crecen con el zoom), del lado contrario al enemigo, y si dos se pisan el segundo se aparta.
import { entre, tinta } from "../util.js";
import { colores, info, viva } from "../partida.js";

export class Rotulos {
  constructor(escena, capa, D, px) {
    Object.assign(this, { escena, capa, D, px, R: D.rotulos, rotulos: new Map() });
  }

  crear(uid) {
    const R = this.R, e = this.escena, color = tinta(colores(info(uid).bando)[0]);
    const fondo = e.add.rectangle(0, 0, 1, 1, color, R.alfa);
    const barra = e.add.rectangle(0, 0, 1, R.barra_px * this.px, tinta(R.moral_color)).setOrigin(0, 0.5);
    const texto = e.add.text(0, 0, "", { fontFamily: this.D.pantalla.letra, fontSize: `${R.px * this.px}px`, fontStyle: "bold", color: R.color }).setOrigin(0.5);
    const caja = e.add.container(0, 0, [fondo, barra, texto]);
    this.capa.add(caja);
    const r = { caja, fondo, barra, texto, cadena: "", ancho: 0, alto: 0 };
    this.rotulos.set(uid, r);
    return r;
  }

  pintar(estado, camara, tropas, elegida) {
    const R = this.R, px = this.px, medias = {}, puestos = [];
    for (const bando of new Set(estado.unidades.map((u) => info(u.id).bando))) {        // la y media de las enemigas
      const ys = estado.unidades.filter((u) => viva(u) && info(u.id).bando !== bando).map((u) => u.pos[1]);
      if (ys.length) medias[bando] = ys.reduce((a, b) => a + b, 0) / ys.length;
    }
    const vistos = new Set();
    for (const u of estado.unidades) {
      if (!viva(u)) continue;
      vistos.add(u.id);
      const i = info(u.id), r = this.rotulos.get(u.id) || this.crear(u.id);
      const cadena = `${i.nombre} ${u.hombres}${u.rota ? ` (${this.D.mando.estados.rota})` : ""}`;
      if (cadena !== r.cadena) {
        r.cadena = cadena;
        r.texto.setText(cadena);
        r.ancho = r.texto.width + 2 * R.relleno_px * px;
        r.alto = r.texto.height + R.relleno_px * px;
        r.fondo.setSize(r.ancho, r.alto + R.barra_px * px).setOrigin(0.5).setPosition(0, (R.barra_px * px) / 2);
        r.barra.setPosition(-r.ancho / 2, r.alto / 2 + (R.barra_px * px) / 2);
      }
      r.barra.width = r.ancho * entre(u.moral / i.moral, 0, 1);
      r.fondo.setStrokeStyle(u.id === elegida ? R.borde_px * px : 0, tinta(this.D.marcas.seleccion.color));
      const lado = u.pos[1] < (medias[i.bando] ?? -Infinity) ? -1 : 1;                   // del lado contrario al enemigo
      let [x, y] = camara.aPantalla(u.pos[0], u.pos[1] + lado * (tropas.radio(u.id) + R.alto_m));
      const paso = (r.alto + R.barra_px * px + R.hueco_px * px) * -lado;
      for (let k = 0; k < puestos.length; k++) {               // si pisa a otro, se aparta y vuelve a mirar
        const p = puestos[k];
        if (Math.abs(x - p.x) < (r.ancho + p.ancho) / 2 && Math.abs(y - p.y) < (r.alto + p.alto) / 2 + R.barra_px * px) { y = p.y + paso; k = -1; }
      }
      puestos.push({ x, y, ancho: r.ancho, alto: r.alto });
      r.caja.setPosition(Math.round(x), Math.round(y)).setVisible(true);
    }
    for (const [uid, r] of this.rotulos) if (!vistos.has(uid)) r.caja.setVisible(false);
  }
}
