// El terreno en pantalla. Se pinta una sola vez por misión: el suelo píxel a píxel (suelo.js, por
// franjas repartidas entre obreros pintores) y encima el paisaje (paisaje.js), en una textura
// cuadrada de lado potencia de dos para que la gráfica la reduzca bien al alejarse. Se le suman dos
// capas de brillo sobre el agua, que respiran a destiempo, y un grano fino que solo se ve de cerca.
import { entre, sorteo } from "../util.js";
import { pintarBrillo, pintarSuelo, prepararMapa } from "./suelo.js";
import { pintarPaisaje } from "./paisaje.js";

const lienzoDe = (ancho, alto) => Object.assign(document.createElement("canvas"), { width: ancho, height: alto });
let pintores = null;          // los obreros, que se quedan para la misión siguiente

// Reparte `tareas` entre los pintores (o las hace aquí mismo si el navegador no deja crear obreros)
function repartir(D, celdas, alturas, tareas) {
  const T = D.terreno, cuantos = Math.max(1, Math.min(T.pintores_max, navigator.hardwareConcurrency || 1, tareas.length));
  try {
    pintores ||= Array.from({ length: cuantos }, () => new Worker(new URL("./pintor.js", import.meta.url), { type: "module" }));
  } catch (error) {
    const M = prepararMapa(D, celdas, alturas);
    return Promise.all(tareas.map((t) => {
      const px = new Uint8ClampedArray(t.ancho * t.alto * 4);
      if (t.tipo === "suelo") pintarSuelo(px, M, D, t.K, t.de, t.a); else pintarBrillo(px, M, D, t.K, t.fase);
      return px;
    }));
  }
  const espera = new Map();
  pintores.forEach((p) => {
    p.onmessage = (e) => espera.get(e.data.n)(e.data.px);
    p.postMessage({ tipo: "mapa", D, celdas, alturas });
  });
  return Promise.all(tareas.map((t, n) => new Promise((hecho) => {
    espera.set(n, hecho);
    pintores[n % pintores.length].postMessage({ ...t, n });
  })));
}

// Pinta el mapa de la misión en lienzos (aún sin Phaser): se puede esperar con otra escena a la vista
export async function pintarTerreno(D, celdas, alturas) {
  const T = D.terreno, m = D.mapa, R = T.agua.brillo, M = prepararMapa(D, celdas, alturas);
  const K = Math.min(T.px_por_celda, Math.floor(T.lado_textura / Math.max(m.nx, m.ny)));
  const W = m.nx * K, H = m.ny * K, kb = Math.max(1, Math.round(K * R.resolucion));
  const tareas = [];
  for (let de = 0; de < H; de += T.franja_px) tareas.push({ tipo: "suelo", K, de, a: Math.min(H, de + T.franja_px), ancho: W, alto: Math.min(H, de + T.franja_px) - de });
  if (M.hay.includes(M.cod.agua)) R.capas.forEach((_, fase) => tareas.push({ tipo: "brillo", K: kb, fase, ancho: m.nx * kb, alto: m.ny * kb }));
  const hechas = await repartir(D, celdas, alturas, tareas);

  const lienzo = lienzoDe(T.lado_textura, T.lado_textura), ctx = lienzo.getContext("2d"), brillos = [];
  ctx.fillStyle = D.pantalla.fondo;
  ctx.fillRect(0, 0, lienzo.width, lienzo.height);
  tareas.forEach((t, n) => {
    const imagen = new ImageData(hechas[n], t.ancho, t.alto);
    if (t.tipo === "suelo") { ctx.putImageData(imagen, 0, t.de); return; }
    const lb = lienzoDe(t.ancho, t.alto);
    lb.getContext("2d").putImageData(imagen, 0, 0);
    brillos.push(lb);
  });
  ctx.save();
  ctx.beginPath(); ctx.rect(0, 0, W, H); ctx.clip();
  ctx.setTransform(K / m.celda, 0, 0, -K / m.celda, 0, H);     // metros desde el suroeste, y al norte
  pintarPaisaje(ctx, M, D);
  ctx.restore();
  return { lienzo, brillos, W, H };
}

function textura(escena, clave, lienzo) {
  if (escena.textures.exists(clave)) escena.textures.remove(clave);
  return escena.textures.addCanvas(clave, lienzo);
}

// Grano que se repite: motas claras y oscuras casi transparentes
function grano(escena, G) {
  const lienzo = lienzoDe(G.lado, G.lado), ctx = lienzo.getContext("2d"), imagen = ctx.createImageData(G.lado, G.lado);
  const dado = sorteo(G.semilla);
  for (let o = 0; o < imagen.data.length; o += 4) {
    const v = dado();
    imagen.data[o] = imagen.data[o + 1] = imagen.data[o + 2] = v < 0.5 ? 0 : 255;
    imagen.data[o + 3] = 255 * Math.abs(v - 0.5) * 2 * dado();
  }
  ctx.putImageData(imagen, 0, 0);
  textura(escena, "grano", lienzo);
}

// Pone en `capa` el terreno ya pintado. Devuelve sus medidas y cómo retirarlo.
export function ponerTerreno(escena, capa, D, pintado) {
  const T = D.terreno, m = D.mapa, R = T.agua.brillo, G = T.detalle;
  const ancho = m.nx * m.celda, alto = m.ny * m.celda;
  const x0 = m.origen[0], y0 = -(m.origen[1] + alto);          // esquina noroeste en el mundo de Phaser
  textura(escena, "terreno", pintado.lienzo).add("mapa", 0, 0, 0, pintado.W, pintado.H);
  const objetos = [escena.add.image(x0, y0, "terreno", "mapa").setOrigin(0).setDisplaySize(ancho, alto)];
  pintado.brillos.forEach((lienzo, fase) => {
    const c = R.capas[fase];
    textura(escena, `brillo${fase}`, lienzo);
    const brillo = escena.add.image(x0, y0, `brillo${fase}`).setOrigin(0).setDisplaySize(ancho, alto)
      .setBlendMode(Phaser.BlendModes.ADD).setAlpha(c.alfa[0]);
    escena.tweens.add({ targets: brillo, alpha: c.alfa[1], x: x0 + c.deriva_m, duration: c.ms, delay: c.ms * c.desfase,
      yoyo: true, repeat: -1, ease: "Sine.easeInOut" });
    objetos.push(brillo);
  });
  if (!escena.textures.exists("grano")) grano(escena, G);
  const fino = escena.add.tileSprite(x0, y0, ancho, alto, "grano").setOrigin(0).setTileScale(1 / G.px_por_m).setAlpha(0);
  capa.add([...objetos, fino]);
  return {
    ancho, alto, limites: { x0, x1: x0 + ancho, y0: m.origen[1], y1: m.origen[1] + alto },
    alAcercar: (z) => fino.setAlpha(G.alfa * entre((z - G.zoom[0]) / (G.zoom[1] - G.zoom[0]), 0, 1)),
    retirar: () => ["terreno", ...R.capas.map((_, k) => `brillo${k}`)].forEach((c) => escena.textures.exists(c) && escena.textures.remove(c)),
  };
}
