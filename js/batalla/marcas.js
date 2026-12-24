// Señales sobre el suelo: las zonas de los objetivos (círculo a rayas, verde al cumplirse), el aro
// de la tropa elegida con su punta de rumbo y la raya hasta su destino, y el aro que se abre donde
// se da una orden. Se repintan cada cuadro: son pocas formas y así los grosores no dependen del zoom.
import { oir, E } from "../bus.js";
import { GRADOS, PI, tinta } from "../util.js";

export class Marcas {
  constructor(escena, capa, D) {
    Object.assign(this, { escena, D, g: escena.add.graphics(), pulso: { v: 1 }, senales: [] });
    capa.add(this.g);
    oir(escena, E.ELECCION, () => {                            // el aro se cierra sobre la tropa al elegirla
      const s = D.marcas.seleccion;
      this.pulso.v = s.pulso;
      escena.tweens.add({ targets: this.pulso, v: 1, duration: s.pulso_ms, ease: "Back.easeOut" });
    });
    oir(escena, E.MARCA, ({ x, y, clase }) => {
      const o = D.marcas.orden, senal = { x, y, color: tinta(o.colores[clase]), k: 0 };
      this.senales.push(senal);
      escena.tweens.add({ targets: senal, k: 1, duration: o.ms, ease: "Cubic.easeOut",
        onComplete: () => { this.senales = this.senales.filter((s) => s !== senal); } });
    });
  }

  rayas(x, y, r, raya, hueco) {
    const n = Math.max(4, Math.floor((2 * PI * r) / (raya + hueco))), paso = (2 * PI) / n, llena = (paso * raya) / (raya + hueco);
    for (let k = 0; k < n; k++) {
      this.g.beginPath();
      this.g.arc(x, -y, r, k * paso, k * paso + llena);
      this.g.strokePath();
    }
  }

  // `z`: zoom en px del lienzo por metro · `px`: px del lienzo por px de CSS
  pintar(estado, elegida, radio, z, px) {
    const g = this.g, M = this.D.marcas, u = px / z;           // un píxel de CSS, en metros
    g.clear();
    for (const [x, y, r, k] of this.D.mision.zonas) {
      const zo = M.zona, color = tinta(estado.mision.objetivos[k].hecho ? zo.hecha : zo.color);
      g.fillStyle(color, zo.relleno).fillCircle(x, -y, r);
      g.lineStyle(zo.grosor_px * u, color, zo.alfa);
      this.rayas(x, y, r, zo.raya_px[0] * u, zo.raya_px[1] * u);
    }
    for (const s of this.senales) {
      const o = M.orden;
      g.lineStyle(o.grosor_px * u, s.color, 1 - s.k).strokeCircle(s.x, -s.y, (o.radio_px[0] + (o.radio_px[1] - o.radio_px[0]) * s.k) * u);
    }
    if (!elegida) return;
    const s = M.seleccion, color = tinta(s.color), r = (radio + s.holgura_m) * this.pulso.v, [x, y] = elegida.pos;
    const a = elegida.rumbo * GRADOS, fx = Math.sin(a), fy = Math.cos(a), k = s.flecha_m;
    g.lineStyle(s.grosor_px * u, color, 1).strokeCircle(x, -y, r);
    g.fillStyle(color, s.relleno).fillCircle(x, -y, r);
    const px0 = x + fx * r, py0 = y + fy * r;                 // la punta que dice hacia dónde mira
    g.fillStyle(color, 1).fillTriangle(px0 + fx * k, -(py0 + fy * k), px0 + fy * k * 0.5, -(py0 - fx * k * 0.5), px0 - fy * k * 0.5, -(py0 + fx * k * 0.5));
    if (!elegida.meta) return;
    const [mx, my] = elegida.meta, largo = Math.hypot(mx - x, my - y), raya = s.raya_px[0] * u, hueco = s.raya_px[1] * u;
    g.lineStyle(s.grosor_px * u, color, s.alfa_raya);
    for (let d = r; d < largo; d += raya + hueco) {
      const d1 = Math.min(largo, d + raya);
      g.lineBetween(x + ((mx - x) * d) / largo, -(y + ((my - y) * d) / largo), x + ((mx - x) * d1) / largo, -(y + ((my - y) * d1) / largo));
    }
    g.strokeCircle(mx, -my, s.meta_m);
  }
}
