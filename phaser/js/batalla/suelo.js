// El suelo del mapa, píxel a píxel: de las celdas de la lógica (un tipo de terreno y una altura
// cada 2 m) sale una imagen a varias veces esa resolución, con los bordes entre terrenos redondeados
// y ondulados (sin emborronar), grano, manchas, orillas, sombra de las laderas y curvas de nivel.
// Todas las cifras llegan de `terreno:` en config/juego.yaml y los colores base de vista.yaml.
import { entre, escalon, rgb, ruido, ruidoGirado } from "../util.js";

// Pasa un filtro [1 2 1]/4 en las dos direcciones: redondea las esquinas de las manchas de terreno
function suavizar(g, nx, ny, pasadas) {
  const t = new Float32Array(g.length);
  for (let p = 0; p < pasadas; p++) {
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const k = j * nx + i;
      t[k] = (g[j * nx + Math.max(i - 1, 0)] + 2 * g[k] + g[j * nx + Math.min(i + 1, nx - 1)]) / 4;
    }
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const k = j * nx + i;
      g[k] = (t[Math.max(j - 1, 0) * nx + i] + 2 * t[k] + t[Math.min(j + 1, ny - 1) * nx + i]) / 4;
    }
  }
  return g;
}

// Lo que el pintor necesita saber del mapa, una vez: qué terreno hay debajo de cada celda (los
// muros se pintan aparte), cuánto cubre cada terreno alrededor y cómo cae la ladera.
export function prepararMapa(D, celdas, alturas) {
  const T = D.terreno, { nx, ny, celda, terrenos } = D.mapa;
  const cod = Object.fromEntries(terrenos.map((n, c) => [n, c]));
  const base = Uint8Array.from(celdas, (c) => (c === cod.muro ? cod[T.bajo_muro] : c));
  const hay = [...new Set(base)].sort();
  const cubre = [];
  for (const c of hay) cubre[c] = suavizar(Float32Array.from(base, (v) => (v === c ? 1 : 0)), nx, ny, T.borde.pasadas);
  const mojado = Float32Array.from(base, (v) => (v === cod.agua || v === cod.vado ? 1 : 0));
  const orilla = suavizar(mojado.slice(), nx, ny, T.borde.pasadas);
  const hondo = suavizar(mojado, nx, ny, T.agua.hondo_pasadas);
  // qué terrenos hay alrededor de cada celda (un bit por terreno): donde solo hay uno se pinta por
  // el camino corto y, donde hay varios, solo se comparan esos
  const radio = T.borde.pasadas, cerca = new Uint16Array(nx * ny), unica = new Int8Array(nx * ny);
  const fila = new Uint16Array(nx * ny);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    let bits = 0;
    for (let a = Math.max(i - radio, 0); a <= Math.min(i + radio, nx - 1); a++) bits |= 1 << base[j * nx + a];
    fila[j * nx + i] = bits;
  }
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    let bits = 0;
    for (let b = Math.max(j - radio, 0); b <= Math.min(j + radio, ny - 1); b++) bits |= fila[b * nx + i];
    cerca[j * nx + i] = bits;
    unica[j * nx + i] = bits === 1 << base[j * nx + i] ? base[j * nx + i] : -1;
  }
  const gx = new Float32Array(nx * ny), gy = new Float32Array(nx * ny);      // pendiente (m/m)
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const a = Math.max(i - 1, 0), b = Math.min(i + 1, nx - 1), c = Math.max(j - 1, 0), d = Math.min(j + 1, ny - 1);
    gx[j * nx + i] = (alturas[j * nx + b] - alturas[j * nx + a]) / ((b - a) * celda);
    gy[j * nx + i] = (alturas[d * nx + i] - alturas[c * nx + i]) / ((d - c) * celda);
  }
  return { nx, ny, celda, cod, base, hay, cubre, orilla, hondo, cerca, unica, gx, gy, alturas, celdas };
}

// Lector con mezcla entre las cuatro celdas vecinas; `en(u, v)` fija el punto y `de(g)` lee una malla
export function lector(nx, ny) {
  let k00 = 0, k10 = 0, k01 = 0, k11 = 0, fx = 0, fy = 0;
  return {
    en(u, v) {
      const i0 = entre(Math.floor(u), 0, nx - 1), j0 = entre(Math.floor(v), 0, ny - 1);
      const i1 = Math.min(i0 + 1, nx - 1), j1 = Math.min(j0 + 1, ny - 1);
      fx = entre(u - i0, 0, 1); fy = entre(v - j0, 0, 1);
      k00 = j0 * nx + i0; k10 = j0 * nx + i1; k01 = j1 * nx + i0; k11 = j1 * nx + i1;
    },
    de(g) {
      const a = g[k00], b = g[k10];
      return a + (b - a) * fx + (g[k01] - a + (a - b - g[k01] + g[k11]) * fx) * fy;
    },
  };
}

// Pinta en `px` (RGBA seguido) las filas de píxeles [fila0, fila1) del suelo, que mide nx·K × ny·K
// (la fila 0 es el norte). Por franjas, para repartirlo entre varios obreros.
export function pintarSuelo(px, M, D, K, fila0 = 0, fila1 = M.ny * K) {
  const T = D.terreno, vm = D.vista.mapa, { nx, ny, celda, cod } = M;
  const W = nx * K, H = ny * K;
  const n1 = ruido(T.semilla, T.ruido_lado), n2 = ruido(T.semilla + 1, T.ruido_lado), n3 = ruidoGirado(T.semilla + 3, T.ruido_lado);
  const fondo = rgb(D.pantalla.fondo);
  // cada terreno: color base, tinte de las manchas, grano y motas
  const S = D.mapa.terrenos.map((nombre) => {
    const s = T.suelos[nombre] || {}, c = rgb(vm.colores[nombre] || D.vista.suelo);
    return { c, t: rgb(s.tinte || vm.colores[nombre] || D.vista.suelo), mancha: s.mancha || 0, fm: 1 / (s.mancha_m || 1),
      grano: s.grano || 0, fg: 1 / (s.grano_m || 1), relieve: s.relieve ?? 1, curvas: s.curvas ?? 1, peso: s.peso ?? 1,
      motas: (s.motas || []).map((q) => ({ c: rgb(q.color), umbral: q.umbral, f: 1 / q.escala_m, borde: q.borde, alfa: q.alfa ?? 1 })),
      hondo: nombre === "agua" ? rgb(T.agua.fondo) : null };
  });
  const A = T.agua, espuma = rgb(A.espuma), curva = rgb(vm.curva_color), C = T.curvas, B = T.borde;
  const mojado = S.map((_, k) => k === cod.agua || k === cod.vado), aguas = (1 << cod.agua) | (1 << cod.vado);
  const pesoMax = Math.max(...S.map((s) => s.peso));
  const mu = lector(nx, ny), mw = lector(nx, ny);            // sin ondular y ondulado
  const col = [0, 0, 0], otro = [0, 0, 0];
  const tono = (c, x, y, sale) => {
    const s = S[c], a = s.mancha * n1(x * s.fm, y * s.fm), g = 1 + s.grano * (2 * n2(x * s.fg, y * s.fg) - 1);
    for (let k = 0; k < 3; k++) sale[k] = (s.c[k] + (s.t[k] - s.c[k]) * a) * g;
    for (let k = 0; k < s.motas.length; k++) {
      const q = s.motas[k], v = n3(x * q.f + 91.7, y * q.f + 17.3);
      if (v <= q.umbral) continue;
      const m = Math.min(1, (v - q.umbral) / q.borde) * q.alfa;
      for (let k = 0; k < 3; k++) sale[k] += (q.c[k] - sale[k]) * m;
    }
    if (s.hondo) {
      const m = escalon(A.hondo[0], A.hondo[1], mu.de(M.hondo));
      for (let k = 0; k < 3; k++) sale[k] += (s.hondo[k] - sale[k]) * m;
    }
  };
  const fo = 1 / B.ondula_m, ancho = W / K * celda, alto = H / K * celda;
  for (let py = fila0, o = 0; py < fila1; py++) {
    const v = (H - py - 0.5) / K - 0.5, y = ((H - py - 0.5) / K) * celda;
    for (let qx = 0; qx < W; qx++, o += 4) {
      const u = (qx + 0.5) / K - 0.5, x = ((qx + 0.5) / K) * celda;
      mu.en(u, v);
      const aqui = entre(Math.round(v), 0, ny - 1) * nx + entre(Math.round(u), 0, nx - 1);
      let c1 = M.unica[aqui], c2 = -1, t = 0, agua = -1;
      if (c1 < 0) {                                           // cerca de un borde entre terrenos
        mw.en(u + B.ondula * (2 * n1(x * fo, y * fo) - 1), v + B.ondula * (2 * n1(x * fo + 37.7, y * fo + 11.3) - 1));
        const bits = M.cerca[aqui], suyo = M.base[aqui], ws = mw.de(M.cubre[suyo]);
        if (ws * S[suyo].peso >= (1 - ws) * pesoMax + B.suave) c1 = suyo;       // manda de sobra: no hay que comparar
        else {
          let w1 = -1, w2 = -1;
          for (let h = 0; h < M.hay.length; h++) {
            const c = M.hay[h];
            if (!((bits >> c) & 1)) continue;
            const w = mw.de(M.cubre[c]) * S[c].peso;
            if (w > w1) { w2 = w1; c2 = c1; w1 = w; c1 = c; } else if (w > w2) { w2 = w; c2 = c; }
          }
          if (c2 >= 0 && w1 - w2 < B.suave) t = 0.5 * (1 - (w1 - w2) / B.suave);
        }
        if (bits & aguas) agua = mw.de(M.orilla);
      }
      tono(c1, x, y, col);
      let relieve = S[c1].relieve, curvas = S[c1].curvas;
      if (t > 0) {
        tono(c2, x, y, otro);
        for (let k = 0; k < 3; k++) col[k] += (otro[k] - col[k]) * t;
        relieve += (S[c2].relieve - relieve) * t;
        curvas += (S[c2].curvas - curvas) * t;
      }
      if (agua > 0) {                                         // espuma en el agua, ribera oscura en tierra
        const moja = (mojado[c1] ? 1 - t : 0) + (c2 >= 0 && mojado[c2] ? t : 0);
        const blanca = (1 - escalon(A.espuma_en[0], A.espuma_en[1], agua)) * A.espuma_alfa * moja;
        const sombra = 1 - A.ribera * escalon(A.ribera_en[0], A.ribera_en[1], agua) * (1 - moja);
        for (let k = 0; k < 3; k++) col[k] = (col[k] + (espuma[k] - col[k]) * blanca) * sombra;
      }
      const gx = mu.de(M.gx), gy = mu.de(M.gy);
      let luz = 1 + relieve * (entre(1 - vm.sombreado * (gx - gy) * Math.SQRT1_2, T.luz[0], T.luz[1]) - 1);   // luz del noroeste
      const pendiente = Math.sqrt(gx * gx + gy * gy);
      if (curvas > 0 && pendiente > C.pendiente_min) {
        const q = mu.de(M.alturas) / vm.curvas, cual = Math.round(q);
        const lejos = (Math.abs(q - cual) * vm.curvas / pendiente) * (K / celda);          // px hasta la curva
        const maestra = cual % C.maestra === 0;
        const m = entre((maestra ? C.ancho_maestra_px : C.ancho_px) / 2 + 0.5 - lejos, 0, 1) * (maestra ? C.alfa_maestra : C.alfa) * curvas;
        if (m > 0) for (let k = 0; k < 3; k++) col[k] += (curva[k] - col[k]) * m;
      }
      const bx = x < ancho - x ? x : ancho - x, by = y < alto - y ? y : alto - y, borde = bx < by ? bx : by;   // el mapa se apaga hacia sus bordes
      if (borde < T.marco.ancho_m) {
        const m = (1 - borde / T.marco.ancho_m) ** 2 * T.marco.fuerza;
        for (let k = 0; k < 3; k++) col[k] += (fondo[k] - col[k]) * m;
        luz += (1 - luz) * m;
      }
      px[o] = col[0] * luz; px[o + 1] = col[1] * luz; px[o + 2] = col[2] * luz; px[o + 3] = 255;
    }
  }
}

// Brillo del agua: blanco con alfa donde hay agua y el ruido (estirado a lo ancho) pasa de un umbral
export function pintarBrillo(px, M, D, K, fase) {
  const R = D.terreno.agua.brillo, { nx, ny, celda } = M, W = nx * K, H = ny * K;
  const n = ruido(D.terreno.semilla + 2 + fase, D.terreno.ruido_lado), m = lector(nx, ny), color = rgb(R.color);
  for (let py = 0, o = 0; py < H; py++) {
    const v = (H - py - 0.5) / K - 0.5, y = ((H - py - 0.5) / K) * celda;
    for (let qx = 0; qx < W; qx++, o += 4) {
      const u = (qx + 0.5) / K - 0.5, x = ((qx + 0.5) / K) * celda;
      m.en(u, v);
      const agua = m.de(M.hondo);
      if (agua < R.desde[0]) continue;
      const a = escalon(R.umbral, 1, n(x / R.largo_m + fase * 13.1, y / R.alto_m)) * escalon(R.desde[0], R.desde[1], agua);
      px[o] = color[0]; px[o + 1] = color[1]; px[o + 2] = color[2]; px[o + 3] = 255 * a;
    }
  }
}
