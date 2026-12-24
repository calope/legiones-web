// Las tropas en pantalla: un contenedor por tropa y un sprite por soldado. Cada estado de la lógica
// dice dónde debe estar cada soldado (su hueco) y aquí se le lleva hasta allí deslizándolo, girado
// hacia donde mira, con la figura que le toca (escudo al frente, bajo techo, a caballo, huyendo...).
import { ATLAS } from "../texturas.js";
import { PI, GRADOS, azar, girar } from "../util.js";

const SOLDADO = 5;                                    // columnas de la tabla del puente
const GIRO_PAPEL = [0, -PI / 2, PI / 2, PI, 0];       // hacia dónde mira cada papel bajo techo
const BAJO_TECHO = [false, false, false, false, true];
const clave = (uid, soldado) => uid * 4096 + soldado;

export class Tropas {
  constructor(escena, capa, D, atlas) {
    Object.assign(this, { escena, capa, D, atlas, V: D.vista, T: D.tropas });
    this.figuras = new Map();    // uid·4096 + soldado -> figura
    this.grupos = new Map();     // uid -> {caja, figuras, radio, u}
    this.vez = 0;
    this.talla = 0;
  }

  // Hacia dónde mira cada papel de la tropa y si va bajo techo (durante una maniobra, a medio girar)
  miradas(u, f) {
    let r = u.rumbo * GRADOS, techo = f.techo;
    const man = u.maniobra;
    if (man) {
      const hecho = 1 - man[1] / man[3];
      r += ({ encarar: (man[2] === "derecha" ? PI : -PI) / 2, media_vuelta: PI }[man[0]] || 0) * hecho;
      if (man[0] === "formar") techo = this.D.formaciones[man[2]].techo && hecho > this.T.techo_a_mitad;
    }
    return GIRO_PAPEL.map((giro, papel) => (techo ? [r + giro, BAJO_TECHO[papel]] : [r, u.escudos && papel !== 0]));
  }

  // Un estado nuevo: huecos, figuras y altas y bajas de sprites
  tomar(e, tabla) {
    const { D, V, T } = this;
    this.vez += 1;
    let i = 0;
    for (const u of e.unidades) {
      const info = D.unidades[u.id], f = D.formaciones[u.formacion], g = this.grupo(u.id);
      const multiplo = u.rota ? V.movimiento.desorden_rota : 1;
      const desorden = (u.rota && !f.desorden ? D.formaciones.masa.desorden : f.desorden) * multiplo;
      const r = u.rumbo * GRADOS, ax = Math.sin(r), ay = Math.cos(r);
      const miradas = this.miradas(u, f), jinete = info.clase === T.clase_montada, tirador = V.tiradores[info.tipo];
      const puntas = f.puntas && !u.maniobra && !u.rota && !jinete;
      let radio = 0;
      g.u = u;
      g.figuras.length = 0;
      for (let k = 0; k < u.n; k++, i += SOLDADO) {
        const id = tabla[i + 4], papel = tabla[i + 2], fila = tabla[i + 3];
        let mx = tabla[i], my = tabla[i + 1];
        radio = Math.max(radio, Math.hypot(mx - u.pos[0], my - u.pos[1]));
        if (desorden) {
          const [a, b] = azar(u.id + 1, id);
          mx += u.rota ? a * desorden : ay * a * desorden - ax * Math.abs(b) * desorden;
          my += u.rota ? b * desorden : -ax * a * desorden - ay * Math.abs(b) * desorden;
        }
        const [mira, techo] = miradas[papel];
        const marco = u.rota ? "huye" : jinete ? "jinete" : tirador ? info.tipo : techo ? "techo" : "escudo";
        const fig = this.figuras.get(clave(u.id, id)) || this.alta(g, u.id, id, info.bando, mx, my, mira);
        Object.assign(fig, { mx, my, mira, vez: this.vez });
        if (fig.marco !== marco) this.vestir(fig, `${info.bando}/${marco}`, marco);
        this.conPica(fig, g, puntas && fila < f.filas_con_puntas);
        g.figuras.push(fig);
      }
      g.radio = radio;
      g.vez = this.vez;
    }
    for (const [k, fig] of this.figuras) {
      if (fig.vez === this.vez) continue;
      fig.img.destroy();
      if (fig.pica) fig.pica.destroy();
      this.figuras.delete(k);
    }
    for (const [uid, g] of this.grupos) {
      if (g.vez === this.vez) continue;
      g.caja.destroy();
      this.grupos.delete(uid);
    }
  }

  grupo(uid) {
    let g = this.grupos.get(uid);
    if (!g) {
      g = { caja: this.escena.add.container(0, 0), figuras: [], radio: 0, u: null, vez: 0 };
      this.capa.add(g.caja);
      this.grupos.set(uid, g);
    }
    return g;
  }

  alta(g, uid, id, bando, x, y, mira) {
    const img = this.escena.add.image(x, -y, ATLAS, `${bando}/escudo`);
    const [a] = azar(uid * 31 + 7, id), tono = Math.round(255 * (1 - this.T.matiz * Math.abs(a)));
    img.setTint((tono << 16) | (tono << 8) | tono);            // cada soldado, un punto más claro u oscuro
    g.caja.add(img);
    const fig = { img, pica: null, x, y, mx: x, my: y, mira, rot: mira, marco: "", uid, id, vez: 0 };
    this.figuras.set(clave(uid, id), fig);
    return fig;
  }

  vestir(fig, marco, nombre) {
    fig.marco = nombre;
    fig.img.setFrame(marco).setOrigin(...this.atlas.marcos[marco].origen);
    const caja = fig.img.parentContainer;                      // los escudos en alto tapan a los de al lado
    if (nombre === "techo") caja.bringToTop(fig.img); else caja.sendToBack(fig.img);
  }

  conPica(fig, g, lleva) {
    if (lleva && !fig.pica) {
      fig.pica = this.escena.add.image(fig.x, -fig.y, ATLAS, "pica").setOrigin(...this.atlas.marcos.pica.origen);
      g.caja.add(fig.pica);
    } else if (!lleva && fig.pica) {
      fig.pica.destroy();
      fig.pica = null;
    }
  }

  // Cada cuadro: los soldados se acercan a su hueco y giran hacia donde miran. `pasos` son los de
  // simulación que han pasado desde el cuadro anterior; `z`, el zoom (px por metro).
  mover(pasos, z) {
    const mv = this.V.movimiento, fraccion = 1 - Math.pow(1 - mv.fraccion, pasos), giro = mv.giro * pasos;
    const talla = this.atlas.escala * Math.max(1, this.T.min_px / z);     // de lejos, algo más grandes
    const medir = talla !== this.talla;
    this.talla = talla;
    for (const g of this.grupos.values()) {
      const tope = (g.u.rota || g.u.corriendo ? mv.tope_corriendo : mv.tope) * pasos;
      for (const fig of g.figuras) {
        const dx = fig.mx - fig.x, dy = fig.my - fig.y, n = Math.hypot(dx, dy);
        if (n <= tope || n === 0) { fig.x = fig.mx; fig.y = fig.my; } else if (pasos > 0) {
          const k = Math.max(tope, n * fraccion) / n;
          fig.x += dx * k; fig.y += dy * k;
        }
        fig.rot = girar(fig.rot, fig.mira, giro);
        fig.img.setPosition(fig.x, -fig.y).setRotation(fig.rot);
        if (medir || fig.img.scaleX !== talla) fig.img.setScale(talla);
        if (fig.pica) fig.pica.setPosition(fig.x, -fig.y).setRotation(fig.rot).setScale(talla);
      }
    }
  }

  radio(uid) { const g = this.grupos.get(uid); return g ? g.radio : 0; }
  figura(uid, soldado) { return this.figuras.get(clave(uid, soldado)); }
  soldados(uid) { const g = this.grupos.get(uid); return g ? g.figuras : []; }

  // La tropa viva más cercana al punto (x, y) entre las que lo tienen a su alcance
  en(x, y, z, vivas) {
    const t = this.D.camara.toque;
    let mejor = null, cerca = Infinity;
    for (const u of vivas) {
      const d = Math.hypot(u.pos[0] - x, u.pos[1] - y);
      if (d <= Math.max(this.radio(u.id) + t.holgura_m, t.radio_px / z) && d < cerca) { mejor = u; cerca = d; }
    }
    return mejor;
  }
}
