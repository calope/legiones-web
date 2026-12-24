// El terreno de la batalla, pintado una sola vez por misión en un lienzo aparte, a varios píxeles
// por metro. De las celdas de la lógica (un tipo de terreno y una altura cada 2 m) sale el suelo
// píxel a píxel: color de cada terreno modulado con texturas de pincel, bordes entre terrenos
// redondeados y ondulados (se suaviza la máscara, no la imagen), agua con cáusticas y orilla,
// sombra de las laderas y curvas de nivel. Encima van las casas con su tejado y las láminas
// (árboles, matas, hierbas, flores, rocas) con su sombra.
//
// Las láminas y las texturas (arte/) son arte de «vida», el proyecto hermano (~/Workspace/vida):
// las prepara empaquetar_arte.py. El pintor del suelo y las casas salen de los de ui/juego
// (js/batalla/suelo.js y paisaje.js). Todas las cifras llegan de `dibujo.terreno` (config/mando.yaml)
// y los colores base, de vista.yaml.
"use strict";

const Terreno = (() => {
  const PI = Math.PI;
  const entre = (v, a, b) => (v < a ? a : v > b ? b : v);
  const escalon = (a, b, v) => { const t = entre((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
  const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const lienzoDe = (ancho, alto) => Object.assign(document.createElement("canvas"), { width: ancho, height: alto });

  // Números al azar repetibles (mulberry32)
  function sorteo(semilla) {
    let a = semilla >>> 0;
    return () => {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = Math.imul(a ^ (a >>> 15), a | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // ---- el arte: se baja una vez, en segundo plano ----------------------------------------------
  let arte = null;              // {atlas, sombras, indice, tex: {nombre: {d, n}}} o {} si no llegó
  let cargando = null;

  function imagen(ruta) {
    return new Promise((bien, mal) => {
      const img = new Image();
      img.onload = () => bien(img);
      img.onerror = () => mal(new Error(ruta));
      img.src = ruta;
    });
  }

  // Los píxeles de una textura que se repite (lado potencia de dos)
  function texels(img) {
    const l = lienzoDe(img.width, img.height), c = l.getContext("2d", { willReadFrequently: true });
    c.drawImage(img, 0, 0);
    return { d: c.getImageData(0, 0, img.width, img.height).data, n: img.width };
  }

  // Empieza a bajar láminas y texturas (una sola vez). Si algo falla, el terreno se pinta liso.
  function cargar(T) {
    cargando ||= (async () => {
      const a = T.arte, ruta = (f) => `${a.base}/${f}`;
      try {
        const nombres = Object.keys(a.texturas);
        const [atlas, indice, ...imagenes] = await Promise.all([imagen(ruta(a.laminas)),
          fetch(ruta(a.indice)).then((r) => r.json()), ...nombres.map((n) => imagen(ruta(a.texturas[n])))]);
        const sombras = lienzoDe(atlas.width, atlas.height), c = sombras.getContext("2d");
        c.drawImage(atlas, 0, 0);                       // las sombras llegan blancas: se tiñen aquí
        c.globalCompositeOperation = "source-in";
        c.fillStyle = T.sombra.color;
        c.fillRect(0, 0, sombras.width, sombras.height);
        arte = { atlas, sombras, indice, motivo: null, tex: Object.fromEntries(nombres.map((n, k) => [n, texels(imagenes[k])])) };
        arte.grano = grano(T.detalle);
      } catch (error) {
        console.warn("Sin arte del terreno:", error.message);
        arte = {};
      }
    })();
    return cargando;
  }

  // Grano fino que se repite, para cuando la pantalla pide más detalle del que hay pintado: motas
  // claras y oscuras casi transparentes, sacadas de un canal de la textura de pincel
  function grano(G) {
    const t = arte.tex[G.textura], l = lienzoDe(t.n, t.n), c = l.getContext("2d"), img = c.createImageData(t.n, t.n);
    for (let o = 0; o < img.data.length; o += 4) {
      const v = t.d[o + G.canal] / 255 - 0.5;
      img.data[o] = img.data[o + 1] = img.data[o + 2] = v < 0 ? 0 : 255;
      img.data[o + 3] = 255 * Math.min(1, Math.abs(v) * 2 * G.contraste);
    }
    c.putImageData(img, 0, 0);
    return l;
  }

  // ---- el mapa, visto por el pintor ------------------------------------------------------------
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

  // Lo que hace falta saber del mapa, una vez: qué terreno hay bajo cada celda (los muros se pintan
  // aparte), cuánto cubre cada terreno alrededor y cómo cae la ladera
  function prepararMapa(D, T, celdas, alturas) {
    const { nx, ny, celda, terrenos } = D.mapa;
    const cod = Object.fromEntries(terrenos.map((n, c) => [n, c]));
    const base = Uint8Array.from(celdas, (c) => (c === cod.muro ? cod[T.bajo_muro] : c));
    const hay = [...new Set(base)].sort();
    const cubre = [];
    for (const c of hay) cubre[c] = suavizar(Float32Array.from(base, (v) => (v === c ? 1 : 0)), nx, ny, T.borde.pasadas);
    const mojado = Float32Array.from(base, (v) => (v === cod.agua || v === cod.vado ? 1 : 0));
    const orilla = suavizar(mojado.slice(), nx, ny, T.borde.pasadas);
    const hondo = suavizar(Float32Array.from(base, (v) => (v === cod.agua ? 1 : 0)), nx, ny, T.agua.hondo_pasadas);
    // qué terrenos hay alrededor de cada celda (un bit por terreno): donde solo hay uno se pinta por
    // el camino corto y, donde hay varios, solo se comparan esos
    const radio = T.borde.pasadas + 1, cerca = new Uint16Array(nx * ny), unica = new Int8Array(nx * ny);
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
  function lector(nx, ny) {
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

  // Una textura que se repite, leída en metros: `escala_m` son los metros que mide su lado.
  // Sin arte devuelve siempre el valor medio.
  const LISA = { d: new Uint8ClampedArray([128, 128, 128, 255]), n: 1 };
  function lectorTextura(nombre) {
    const t = (arte && arte.tex && arte.tex[nombre]) || LISA, d = t.d, n = t.n, m = n - 1;
    return (x, y, canal) => d[((((y * n) | 0) & m) * n + (((x * n) | 0) & m)) * 4 + canal] / 255;
  }

  // ---- el suelo, píxel a píxel -----------------------------------------------------------------
  // Pinta en `px` (RGBA seguido) el suelo, que mide W × H a K px por metro (la fila 0 es el norte)
  function pintarSuelo(px, M, D, T, K, W, H) {
    const vm = D.vista.mapa, { nx, ny, celda, cod } = M;
    const man = lectorTextura("manchas"), pin = lectorTextura("pincel"), ond = lectorTextura("ondas");
    const tex = { manchas: man, pincel: pin, ondas: ond };
    const fondo = rgb(D.dibujo.fondo);
    // cada terreno: color base, tinte de las manchas, trazo de pincel y motas
    const S = D.mapa.terrenos.map((nombre) => {
      const s = T.suelos[nombre] || {}, c = rgb(vm.colores[nombre] || D.vista.suelo);
      return { c, t: rgb(s.tinte || vm.colores[nombre] || D.vista.suelo), mancha: s.mancha || 0, fm: 1 / (s.mancha_m || 1),
        canal: (s.trazo || [0, 0])[0], trazo: (s.trazo || [0, 0])[1], ft: 1 / (s.trazo_m || T.trazo_m),
        relieve: s.relieve ?? 1, curvas: s.curvas ?? 1, peso: s.peso ?? 1,
        motas: (s.motas || []).map((q) => ({ c: rgb(q.color), lee: tex[q.textura], canal: q.canal, umbral: q.umbral,
          f: 1 / q.escala_m, borde: q.borde, alfa: q.alfa ?? 1, signo: q.invertida ? -1 : 1, mas: q.invertida ? 1 : 0 })) };
    });
    const A = T.agua, espuma = rgb(A.espuma), hondoC = rgb(A.fondo), brillo = rgb(A.caustica.color);
    const curva = rgb(vm.curva_color), C = T.curvas, B = T.borde;
    const mojado = S.map((_, k) => k === cod.agua || k === cod.vado), aguas = (1 << cod.agua) | (1 << cod.vado);
    const pesoMax = Math.max(...S.map((s) => s.peso));
    const mu = lector(nx, ny), mw = lector(nx, ny);            // sin ondular y ondulado
    const col = [0, 0, 0], otro = [0, 0, 0];
    const fc = 1 / A.caustica.escala_m, fr = 1 / A.rizo.escala_m;
    const tono = (c, x, y, sale) => {
      const s = S[c], a = s.mancha * man(x * s.fm, y * s.fm, 0);
      const g = 1 + s.trazo * (2 * pin(x * s.ft, y * s.ft, s.canal) - 1);
      sale[0] = (s.c[0] + (s.t[0] - s.c[0]) * a) * g;
      sale[1] = (s.c[1] + (s.t[1] - s.c[1]) * a) * g;
      sale[2] = (s.c[2] + (s.t[2] - s.c[2]) * a) * g;
      for (let k = 0; k < s.motas.length; k++) {
        const q = s.motas[k], v = q.mas + q.signo * q.lee(x * q.f + 0.37, y * q.f + 0.71, q.canal);
        if (v <= q.umbral) continue;
        const m = Math.min(1, (v - q.umbral) / q.borde) * q.alfa;
        sale[0] += (q.c[0] - sale[0]) * m; sale[1] += (q.c[1] - sale[1]) * m; sale[2] += (q.c[2] - sale[2]) * m;
      }
      if (c === cod.agua) {                                   // fondo oscuro lejos de la orilla, rizos y cáusticas cerca
        const m = escalon(A.hondo[0], A.hondo[1], mu.de(M.hondo));
        const rizo = 1 + A.rizo.fuerza * (2 * ond(x * fr, y * fr * A.rizo.aplasta, 2) - 1);
        const luz = ond(x * fc, y * fc, 0) ** A.caustica.fino * A.caustica.alfa * (1 - m * A.caustica.hondo);
        for (let k = 0; k < 3; k++) {
          const v = (sale[k] + (hondoC[k] - sale[k]) * m) * rizo;
          sale[k] = v + (brillo[k] - v) * luz;
        }
      }
    };
    const fo = 1 / B.ondula_m, ancho = W / K, alto = H / K, Kc = K * celda;
    for (let py = 0, o = 0; py < H; py++) {
      const v = (H - py - 0.5) / Kc - 0.5, y = (H - py - 0.5) / K;
      for (let qx = 0; qx < W; qx++, o += 4) {
        const u = (qx + 0.5) / Kc - 0.5, x = (qx + 0.5) / K;
        mu.en(u, v);
        const aqui = entre(Math.round(v), 0, ny - 1) * nx + entre(Math.round(u), 0, nx - 1);
        let c1 = M.unica[aqui], c2 = -1, t = 0, agua = -1;
        if (c1 < 0) {                                           // cerca de un borde entre terrenos
          mw.en(u + B.ondula * (2 * man(x * fo, y * fo, 2) - 1), v + B.ondula * (2 * man(x * fo + 0.377, y * fo + 0.113, 2) - 1));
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
          col[0] += (otro[0] - col[0]) * t; col[1] += (otro[1] - col[1]) * t; col[2] += (otro[2] - col[2]) * t;
          relieve += (S[c2].relieve - relieve) * t;
          curvas += (S[c2].curvas - curvas) * t;
        }
        if (agua > 0) {                                         // espuma rota en el agua, ribera oscura en tierra
          const moja = (mojado[c1] ? 1 - t : 0) + (c2 >= 0 && mojado[c2] ? t : 0);
          const rota = escalon(A.espuma_rota[0], A.espuma_rota[1], ond(x * fc * A.espuma_escala, y * fc * A.espuma_escala, 1));
          const blanca = (1 - escalon(A.espuma_en[0], A.espuma_en[1], agua)) * A.espuma_alfa * moja * rota;
          const sombra = 1 - A.ribera * escalon(A.ribera_en[0], A.ribera_en[1], agua) * (1 - moja);
          col[0] = (col[0] + (espuma[0] - col[0]) * blanca) * sombra;
          col[1] = (col[1] + (espuma[1] - col[1]) * blanca) * sombra;
          col[2] = (col[2] + (espuma[2] - col[2]) * blanca) * sombra;
        }
        const gx = mu.de(M.gx), gy = mu.de(M.gy);
        let luz = 1 + relieve * (entre(1 - vm.sombreado * T.relieve * (gx - gy) * Math.SQRT1_2, T.luz[0], T.luz[1]) - 1);   // luz del noroeste
        const pendiente = Math.sqrt(gx * gx + gy * gy);
        if (curvas > 0 && pendiente > C.pendiente_min) {
          const q = mu.de(M.alturas) / vm.curvas, cual = Math.round(q);
          const lejos = (Math.abs(q - cual) * vm.curvas / pendiente) * K;          // px hasta la curva
          const maestra = cual % C.maestra === 0;
          const m = entre((maestra ? C.ancho_maestra_px : C.ancho_px) / 2 + 0.5 - lejos, 0, 1) * (maestra ? C.alfa_maestra : C.alfa) * curvas;
          if (m > 0) { col[0] += (curva[0] - col[0]) * m; col[1] += (curva[1] - col[1]) * m; col[2] += (curva[2] - col[2]) * m; }
        }
        const bx = x < ancho - x ? x : ancho - x, by = y < alto - y ? y : alto - y, borde = bx < by ? bx : by;   // el mapa se apaga hacia sus bordes
        if (borde < T.marco.ancho_m) {
          const m = (1 - borde / T.marco.ancho_m) ** 2 * T.marco.fuerza;
          col[0] += (fondo[0] - col[0]) * m; col[1] += (fondo[1] - col[1]) * m; col[2] += (fondo[2] - col[2]) * m;
          luz += (1 - luz) * m;
        }
        px[o] = col[0] * luz; px[o + 1] = col[1] * luz; px[o + 2] = col[2] * luz; px[o + 3] = 255;
      }
    }
  }

  // ---- casas y cercas --------------------------------------------------------------------------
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
      if (!casa[k]) {                                         // cerca: un tramo hasta cada vecina (o un punto, si está sola)
        const vecinas = [[1, 0], [0, 1], [1, 1], [-1, 1]].filter(([da, db]) => es(i + da, j + db) && !casa[(j + db) * nx + i + da]);
        const recta = vecinas.filter(([da, db]) => !da || !db);
        cercas.push([i, j, recta.length ? recta : vecinas.length ? vecinas : [[0, 0]]]);
        continue;
      }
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

  // Con el lienzo en metros desde la esquina suroeste y la y hacia el norte
  function edificios(ctx, M, D, T) {
    const E = T.edificios, vm = D.vista.mapa, { casas, cercas } = muros(M), c = M.celda;
    // la empalizada: tramos gruesos de celda a celda, con su sombra y un lomo más claro
    const traza = (dx, dy) => {
      ctx.beginPath();
      for (const [i, j, vecinas] of cercas) {
        for (const [da, db] of vecinas) {
          ctx.moveTo((i + 0.5) * c + dx, (j + 0.5) * c + dy);
          ctx.lineTo((i + da + 0.5) * c + dx, (j + db + 0.5) * c + dy);
        }
      }
      ctx.stroke();
    };
    ctx.lineCap = ctx.lineJoin = "round";
    ctx.fillStyle = ctx.strokeStyle = E.sombra; ctx.globalAlpha = E.sombra_alfa;
    ctx.lineWidth = E.cerca.ancho_m; traza(E.cerca.sombra_m, -E.cerca.sombra_m);
    for (const [x, y, w, h] of casas) ctx.fillRect(x + E.sombra_m, y - E.sombra_m, w, h);
    ctx.globalAlpha = 1;
    ctx.strokeStyle = vm.colores.muro; traza(0, 0);
    ctx.strokeStyle = E.cerca.lomo; ctx.lineWidth = E.cerca.lomo_m; traza(-E.cerca.luz_m, E.cerca.luz_m);
    ctx.lineCap = ctx.lineJoin = "butt";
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

  // ---- las láminas -----------------------------------------------------------------------------
  // Siembra puntos en una rejilla con baile donde `cuanto(x, y)` (0 a 1) lo permite: [x, y, tamaño
  // en m, giro, recorte de la lámina, recorte de su sombra]
  function sembrar(M, s, dado, cuanto) {
    const puntos = [], ancho = M.nx * M.celda, alto = M.ny * M.celda;
    const laminas = s.laminas.map((n) => arte.indice[n]).filter(Boolean);
    if (!laminas.length) return puntos;
    for (let y = s.paso_m / 2; y < alto; y += s.paso_m) {
      for (let x = s.paso_m / 2; x < ancho; x += s.paso_m) {
        const px = x + (dado() - 0.5) * s.paso_m * s.baile, py = y + (dado() - 0.5) * s.paso_m * s.baile;
        const tam = s.tam_m[0] + (s.tam_m[1] - s.tam_m[0]) * dado() ** s.grandes;
        const lamina = laminas[Math.floor(dado() * laminas.length)], giro = dado() * 2 * PI;
        if (dado() < cuanto(px, py)) puntos.push([px, py, tam, giro, lamina.r, lamina.s]);
      }
    }
    return puntos;
  }

  // Una lámina (o su sombra) en un lienzo en píxeles: centro, lado y giro
  function estampar(ctx, imagen, r, x, y, lado, giro) {
    const c = Math.cos(giro), s = Math.sin(giro);
    ctx.setTransform(c, s, -s, c, x, y);
    ctx.drawImage(imagen, r[0], r[1], r[2], r[3], -lado / 2, -lado / 2, lado, lado);
  }

  function laminas(ctx, M, D, T, K, H) {
    const dado = sorteo(T.semilla), corros = lectorTextura("manchas"), m = lector(M.nx, M.ny), vivas = [];
    const mallas = { ...Object.fromEntries(Object.entries(M.cod).map(([n, c]) => [n, M.cubre[c]])), orilla: M.orilla };
    for (const s of T.plantas) {
      const malla = mallas[s.suelo], k = s.corro;
      if (!malla) continue;
      const puntos = sembrar(M, s, dado, (x, y) => {
        m.en(x / M.celda - 0.5, y / M.celda - 0.5);
        const v = m.de(malla), hasta = s.hasta ? 1 - escalon(s.hasta[0], s.hasta[1], v) : 1;
        const junto = k ? escalon(k.umbral, k.umbral + k.borde, corros(x / k.escala_m, y / k.escala_m, k.canal)) : 1;
        return escalon(s.borde[0], s.borde[1], v) * hasta * junto * s.cuantos;
      }).sort((a, b) => b[1] - a[1]);                             // de norte a sur
      if (s.sombra) {
        ctx.globalAlpha = s.sombra;
        for (const [x, y, tam, giro, r, rs] of puntos) {
          if (rs) estampar(ctx, arte.sombras, rs, (x + tam * T.sombra.lejos) * K, H - (y - tam * T.sombra.lejos) * K, (tam * K * rs[2]) / r[2], giro);
        }
        ctx.globalAlpha = 1;
      }
      for (const [x, y, tam, giro, r] of puntos) estampar(ctx, arte.atlas, r, x * K, H - y * K, tam * K, giro);
      if (s.viva) for (const p of puntos) { p[6] = s.viva; vivas.push(p); }
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    return vivas;
  }

  // ---- todo junto ------------------------------------------------------------------------------
  // Pinta el mapa de la misión. Devuelve {lienzo, K (px por metro), W, H, vivas, ms}; `vivas` son
  // las láminas que de cerca se vuelven a dibujar nítidas encima (`dibujarDetalle`).
  function pintar(D, celdas, alturas) {
    const t0 = performance.now(), T = D.dibujo.terreno, m = D.mapa;
    const ancho = m.nx * m.celda, alto = m.ny * m.celda;
    const K = Math.max(1, Math.min(T.px_por_m, Math.floor(Math.sqrt(T.px_max / (ancho * alto)))));
    const W = Math.round(ancho * K), H = Math.round(alto * K);
    const M = prepararMapa(D, T, celdas, alturas);
    const lienzo = lienzoDe(W, H), ctx = lienzo.getContext("2d");
    const imagen = ctx.createImageData(W, H);
    pintarSuelo(imagen.data, M, D, T, K, W, H);
    ctx.putImageData(imagen, 0, 0);
    const t1 = performance.now();
    ctx.setTransform(K, 0, 0, -K, 0, H);                         // metros desde el suroeste, y al norte
    edificios(ctx, M, D, T);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    const vivas = arte && arte.atlas ? laminas(ctx, M, D, T, K, H) : [];
    const t2 = performance.now();
    return { lienzo, K, W, H, vivas, ms: { suelo: t1 - t0, laminas: t2 - t1, total: t2 - t0 } };
  }

  // Lo que se añade de cerca, cuando la pantalla pide más resolución de la pintada (`k` = píxeles
  // de pantalla por píxel pintado): un grano fino sobre el suelo y las láminas que caen a la vista,
  // dibujadas otra vez a su resolución encima de las pintadas (las mismas, en su sitio y orden; cada
  // grupo desde su `viva`). El mapa pintado empieza en el píxel (px0, py0) de `ctx`.
  function dibujarDetalle(ctx, pintado, T, k, px0, py0) {
    if (!arte || !arte.atlas) return;
    const G = T.detalle, alfa = G.alfa * entre((k - G.desde[0]) / (G.desde[1] - G.desde[0]), 0, 1);
    const ancho = ctx.canvas.width, alto = ctx.canvas.height, e = k * pintado.K;      // px de pantalla por metro
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.beginPath();
    ctx.rect(px0, py0, pintado.W * k, pintado.H * k);
    ctx.clip();
    if (alfa > 0) {
      const q = e / G.px_por_m;
      arte.motivo ||= ctx.createPattern(arte.grano, "repeat");
      ctx.setTransform(q, 0, 0, q, px0, py0);
      ctx.globalAlpha = alfa;
      ctx.fillStyle = arte.motivo;
      ctx.fillRect(-px0 / q, -py0 / q, ancho / q, alto / q);
      ctx.globalAlpha = 1;
    }
    for (const [x, y, tam, giro, r, , desde] of pintado.vivas) {
      if (k < desde) continue;
      const sx = px0 + x * e, sy = py0 + pintado.H * k - y * e, lado = tam * e;
      if (sx < -lado || sy < -lado || sx > ancho + lado || sy > alto + lado) continue;
      estampar(ctx, arte.atlas, r, sx, sy, lado, giro);
    }
    ctx.restore();
  }

  return { cargar, pintar, dibujarDetalle, listo: () => arte !== null };
})();
