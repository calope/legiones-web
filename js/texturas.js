// Las figuras: una sola textura (atlas) dibujada al arrancar con las formas de config/figuras.yaml.
// Cada soldado, proyectil o partícula es un marco de ella, así todo sale en una tanda de dibujo.
import { GRADOS, PI } from "./util.js";

export const ATLAS = "figuras";

function trazar(ctx, f) {
  const [x, y] = f.elipse || f.caja || f.nube || [0, 0];
  if (f.giro) { ctx.translate(x, y); ctx.rotate(-f.giro * GRADOS); ctx.translate(-x, -y); }
  ctx.beginPath();
  if (f.elipse) ctx.ellipse(x, y, f.elipse[2], f.elipse[3], 0, 0, 2 * PI);
  else if (f.caja) ctx.roundRect(x - f.caja[2] / 2, y - f.caja[3] / 2, f.caja[2], f.caja[3], f.caja[4] || 0);
  else if (f.nube) ctx.arc(x, y, f.nube[2], 0, 2 * PI);
  else if (f.arco) {
    const [ax, ay, r, desde, hasta] = f.arco, tramos = Math.ceil(Math.abs(hasta - desde) / 6);
    for (let k = 0; k <= tramos; k++) {
      const a = (desde + ((hasta - desde) * k) / tramos) * GRADOS;
      ctx.lineTo(ax + r * Math.sin(a), ay + r * Math.cos(a));
    }
  } else {
    const p = f.linea || f.poli;
    for (let k = 0; k < p.length; k += 2) ctx.lineTo(p[k], p[k + 1]);
    if (f.poli) ctx.closePath();
  }
}

function pintar(ctx, formas, paleta, cfg) {
  const color = (n) => (n[0] === "#" ? n : paleta[n]);
  for (const f of formas) {
    if (f.parte) { pintar(ctx, cfg.partes[f.parte], paleta, cfg); continue; }
    ctx.save();
    ctx.globalAlpha = f.alfa ?? 1;
    trazar(ctx, f);
    if (f.nube) {
      const [x, y, r] = f.nube, tono = ctx.createRadialGradient(x, y, 0, x, y, r);
      tono.addColorStop(0, color(f.color));
      tono.addColorStop(1, `${color(f.color)}00`);
      ctx.fillStyle = tono;
      ctx.fill();
    } else if (f.linea || f.arco) {
      ctx.strokeStyle = color(f.color);
      ctx.lineWidth = f.grosor ?? cfg.perfil_m;
      ctx.lineCap = ctx.lineJoin = "round";
      ctx.stroke();
    } else {
      if (f.color) { ctx.fillStyle = color(f.color); ctx.fill(); }
      if (f.borde) { ctx.strokeStyle = color(f.borde); ctx.lineWidth = f.grosor ?? cfg.perfil_m; ctx.stroke(); }
    }
    ctx.restore();
  }
}

// Crea el atlas en `texturas` (el gestor de Phaser). Devuelve cómo usar cada marco:
// {marco: {origen: [x, y], lado_m}} y `escala`, lo que mide un píxel de la textura en metros.
export function crearAtlas(texturas, cfg) {
  const F = cfg.figuras, nombres = ["escudo", "borde", "cuerpo", "perfil"];
  const celda = Math.round(F.celda_m * F.px_por_m), porFila = Math.floor(F.lado / celda);
  const lienzo = texturas.createCanvas(ATLAS, F.lado, F.lado), ctx = lienzo.getContext();
  const marcos = {};
  let n = 0;
  const casilla = (nombre, formas, paleta, centro = F.centro, marco = null) => {
    const x0 = (n % porFila) * celda, y0 = Math.floor(n / porFila) * celda;
    const cx = x0 + centro[0] * celda, cy = y0 + centro[1] * celda;
    n += 1;
    ctx.save();
    ctx.beginPath(); ctx.rect(x0, y0, celda, celda); ctx.clip();
    ctx.setTransform(F.px_por_m, 0, 0, -F.px_por_m, cx, cy);          // metros, con +y hacia delante
    pintar(ctx, formas, paleta, F);
    ctx.restore();
    if (marco) {
      const [w, h] = marco.map((v) => Math.round(v * F.px_por_m));
      lienzo.add(nombre, 0, Math.round(cx - w / 2), Math.round(cy - h / 2), w, h);
      marcos[nombre] = { origen: [0.5, 0.5], ancho_m: marco[0], alto_m: marco[1] };
    } else {
      lienzo.add(nombre, 0, x0, y0, celda, celda);
      marcos[nombre] = { origen: centro, ancho_m: F.celda_m, alto_m: F.celda_m };
    }
  };
  for (const [bando, colores] of Object.entries(cfg.vista.bandos)) {
    const paleta = { ...F.paletas.comun, ...F.paletas[bando], ...Object.fromEntries(nombres.map((k, i) => [k, colores[i]])) };
    for (const [figura, formas] of Object.entries(F[F.estilos[bando]])) casilla(`${bando}/${figura}`, formas, paleta);
  }
  for (const [nombre, s] of Object.entries(F.sueltas)) casilla(nombre, s.formas, F.paletas.comun, s.centro, s.marco);
  lienzo.refresh();
  return { marcos, escala: 1 / F.px_por_m, lienzo: lienzo.getSourceImage() };
}
