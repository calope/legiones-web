// Lo que se levanta del suelo, dibujado con formas encima de la imagen del terreno: árboles y matas
// (copas de varios tamaños con su sombra), peñas, cercas y casas con tejado. El lienzo llega en
// metros con la y hacia el norte; la luz viene del noroeste y las sombras caen al sureste.
import { PI, escalon, mezcla, ruido, sorteo } from "../util.js";
import { lector } from "./suelo.js";

// Siembra puntos en una rejilla con baile donde `cuanto(x, y)` (0 a 1) lo permite
function sembrar(M, s, dado, cuanto) {
  const puntos = [], ancho = M.nx * M.celda, alto = M.ny * M.celda;
  for (let y = s.paso_m / 2; y < alto; y += s.paso_m) {
    for (let x = s.paso_m / 2; x < ancho; x += s.paso_m) {
      const px = x + (dado() - 0.5) * s.paso_m * s.baile, py = y + (dado() - 0.5) * s.paso_m * s.baile;
      const r = mezcla(s.radio[0], s.radio[1], dado() ** s.grandes), tono = Math.floor(dado() * s.colores.length), giro = dado() * 2 * PI;
      if (dado() < cuanto(px, py)) puntos.push([px, py, r, tono, giro]);
    }
  }
  return puntos;
}

function sombras(ctx, puntos, s) {
  ctx.fillStyle = s.sombra;
  ctx.globalAlpha = s.sombra_alfa;
  for (const [x, y, r] of puntos) {
    ctx.beginPath();
    ctx.arc(x + r * s.sombra_lejos, y - r * s.sombra_lejos, r, 0, 2 * PI);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

// Una copa: lóbulos oscuros, otros más claros corridos hacia la luz y un par de brillos
function copa(ctx, [x, y, r, tono, giro], s) {
  const [oscuro, medio, claro] = s.colores[tono], n = s.lobulos;
  const corro = (color, lejos, radio, dx) => {
    ctx.fillStyle = color;
    ctx.beginPath();
    for (let k = 0; k < n; k++) {
      const a = giro + (2 * PI * k) / n, cx = x + Math.cos(a) * r * lejos - dx, cy = y + Math.sin(a) * r * lejos + dx;
      ctx.moveTo(cx + r * radio, cy);
      ctx.arc(cx, cy, r * radio, 0, 2 * PI);
    }
    ctx.moveTo(x - dx + r * radio, y + dx);
    ctx.arc(x - dx, y + dx, r * radio, 0, 2 * PI);
    ctx.fill();
  };
  corro(oscuro, s.lobulo[0], s.lobulo[1], 0);
  corro(medio, s.lobulo[0] * s.luz[0], s.lobulo[1] * s.luz[0], r * s.luz[1]);
  corro(claro, s.lobulo[0] * s.brillo[0], s.lobulo[1] * s.brillo[0], r * s.brillo[1]);
}

// Una peña: polígono irregular con la cara del noroeste más clara
function pena(ctx, [x, y, r, tono, giro], s, dado) {
  const [oscuro, medio, claro] = s.colores[tono], n = s.lados, v = [];
  for (let k = 0; k < n; k++) {
    const a = giro + (2 * PI * k) / n, q = r * mezcla(s.mella, 1, dado());
    v.push([x + Math.cos(a) * q, y + Math.sin(a) * q]);
  }
  const cara = (color, k, dx) => {
    ctx.fillStyle = color;
    ctx.beginPath();
    for (const [vx, vy] of v) ctx.lineTo(x - dx + (vx - x) * k, y + dx + (vy - y) * k);
    ctx.closePath();
    ctx.fill();
  };
  cara(oscuro, 1, 0);
  cara(medio, s.cara[0], r * s.cara[1]);
  cara(claro, s.brillo[0], r * s.brillo[1]);
}

// Las celdas de muro: las que forman bloque son casas (un rectángulo con tejado); las demás, cerca
function muros(M) {
  const { nx, ny, celdas, cod } = M, es = (i, j) => i >= 0 && j >= 0 && i < nx && j < ny && celdas[j * nx + i] === cod.muro;
  const casa = new Uint8Array(nx * ny);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    let dentro = true;
    for (let b = -1; dentro && b <= 1; b++) for (let a = -1; a <= 1; a++) if (!es(i + a, j + b)) { dentro = false; break; }
    if (dentro) for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) casa[(j + b) * nx + i + a] = 1;
  }
  const casas = [], cercas = [], vista = new Uint8Array(nx * ny);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const k = j * nx + i;
    if (!es(i, j)) continue;
    if (!casa[k]) { cercas.push([i, j]); continue; }
    if (vista[k]) continue;
    let [i0, i1, j0, j1] = [i, i, j, j];
    const cola = [[i, j]];
    vista[k] = 1;
    while (cola.length) {
      const [a, b] = cola.pop();
      i0 = Math.min(i0, a); i1 = Math.max(i1, a); j0 = Math.min(j0, b); j1 = Math.max(j1, b);
      for (const [da, db] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const p = (b + db) * nx + a + da;
        if (es(a + da, b + db) && casa[p] && !vista[p]) { vista[p] = 1; cola.push([a + da, b + db]); }
      }
    }
    casas.push([i0 * M.celda, j0 * M.celda, (i1 - i0 + 1) * M.celda, (j1 - j0 + 1) * M.celda]);
  }
  return { casas, cercas };
}

function edificios(ctx, M, D) {
  const E = D.terreno.edificios, vm = D.vista.mapa, { casas, cercas } = muros(M), c = M.celda;
  ctx.fillStyle = E.sombra; ctx.globalAlpha = E.sombra_alfa;
  for (const [i, j] of cercas) ctx.fillRect(i * c + E.cerca.sombra_m, j * c - E.cerca.sombra_m, c, c);
  for (const [x, y, w, h] of casas) ctx.fillRect(x + E.sombra_m, y - E.sombra_m, w, h);
  ctx.globalAlpha = 1;
  for (const [i, j] of cercas) {
    const m = E.cerca.margen_m;
    ctx.fillStyle = vm.colores.muro; ctx.fillRect(i * c, j * c, c, c);
    ctx.fillStyle = E.cerca.lomo; ctx.fillRect(i * c + m, j * c + m, c - 2 * m, c - 2 * m);
  }
  for (const [x, y, w, h] of casas) {
    const a = E.alero_m, larga = w >= h;                       // la cumbrera sigue el lado largo
    ctx.fillStyle = vm.colores.muro; ctx.fillRect(x, y, w, h);
    const [tx, ty, tw, th] = [x + a, y + a, w - 2 * a, h - 2 * a];
    ctx.fillStyle = E.tejado_luz;                              // el faldón que mira al norte o al oeste
    if (larga) ctx.fillRect(tx, ty + th / 2, tw, th / 2); else ctx.fillRect(tx, ty, tw / 2, th);
    ctx.fillStyle = E.tejado_sombra;
    if (larga) ctx.fillRect(tx, ty, tw, th / 2); else ctx.fillRect(tx + tw / 2, ty, tw / 2, th);
    ctx.strokeStyle = E.teja; ctx.lineWidth = E.teja_grosor_m; ctx.globalAlpha = E.teja_alfa;
    ctx.beginPath();
    for (let q = E.teja_m; q < (larga ? tw : th); q += E.teja_m) {
      if (larga) { ctx.moveTo(tx + q, ty); ctx.lineTo(tx + q, ty + th); } else { ctx.moveTo(tx, ty + q); ctx.lineTo(tx + tw, ty + q); }
    }
    ctx.stroke();
    ctx.globalAlpha = 1;
    ctx.strokeStyle = E.cumbrera; ctx.lineWidth = E.cumbrera_m;
    ctx.beginPath();
    if (larga) { ctx.moveTo(tx, ty + th / 2); ctx.lineTo(tx + tw, ty + th / 2); } else { ctx.moveTo(tx + tw / 2, ty); ctx.lineTo(tx + tw / 2, ty + th); }
    ctx.stroke();
    ctx.strokeRect(tx, ty, tw, th);
  }
}

// Dibuja todo sobre `ctx` (en metros desde la esquina suroeste del mapa, y hacia el norte)
export function pintarPaisaje(ctx, M, D) {
  const T = D.terreno, dado = sorteo(T.semilla), corros = ruido(T.semilla + 5, T.ruido_lado), m = lector(M.nx, M.ny);
  const cubre = (s) => (x, y) => {
    const malla = M.cubre[M.cod[s.suelo]];
    if (!malla) return 0;
    m.en(x / M.celda - 0.5, y / M.celda - 0.5);
    const junto = s.corro ? escalon(s.corro.umbral, s.corro.umbral + s.corro.borde, corros(x / s.corro.escala_m, y / s.corro.escala_m)) : 1;
    return escalon(s.borde[0], s.borde[1], m.de(malla)) * junto * (s.cuantos ?? 1);
  };
  for (const s of T.penas) {
    const puntos = sembrar(M, s, dado, cubre(s));
    sombras(ctx, puntos, s);
    for (const p of puntos) pena(ctx, p, s, dado);
  }
  edificios(ctx, M, D);
  for (const s of T.plantas) {
    const puntos = sembrar(M, s, dado, cubre(s)).sort((a, b) => b[1] - a[1]);     // de norte a sur
    sombras(ctx, puntos, s);
    for (const p of puntos) copa(ctx, p, s);
  }
}
