// Iconos a tinta y aguada, definidos en config/mando.yaml (`iconos`): trazos, manchas y puntos en una caja
// cuadrada. Se pintan igual en los botones (SVG en línea) que en el campo (Canvas, con Path2D); aquí no hay
// ni un dibujo ni un color: todo llega en la configuración.
"use strict";

const Iconos = (() => {
  const SVG = "http://www.w3.org/2000/svg";
  let C = null;
  const caminos = new Map();          // nombre -> {trazos: Path2D, manchas: Path2D, puntos: Path2D}

  function configurar(cfg) {
    C = cfg;
    caminos.clear();
    const raiz = document.documentElement.style;       // para que el estilo de la página use la misma tinta
    raiz.setProperty("--tinta", C.tinta);
    raiz.setProperty("--aguada", C.aguada);
  }

  const redondo = ([x, y]) => `M${x - C.punto} ${y}a${C.punto} ${C.punto} 0 1 0 ${2 * C.punto} 0a${C.punto} ${C.punto} 0 1 0 ${-2 * C.punto} 0z`;
  const partes = (nombre) => {
    const d = (C && C.lista[nombre]) || {};
    return { trazos: (d.t || []).join(""), manchas: (d.r || []).join(""), puntos: (d.puntos || []).map(redondo).join("") };
  };
  const nodo = (nombre, atributos) => {
    const e = document.createElementNS(SVG, nombre);
    Object.entries(atributos).forEach(([k, v]) => e.setAttribute(k, v));
    return e;
  };

  // El icono como <svg>; con `numero`, lo escribe sobre el paño (el estandarte de un grupo)
  function svg(nombre, numero = null) {
    const p = partes(nombre), lado = C.caja;
    const e = nodo("svg", { viewBox: `0 0 ${lado} ${lado}`, width: C.boton_px, height: C.boton_px, class: "icono", "aria-hidden": "true" });
    const tinta = { stroke: C.tinta, "stroke-width": C.grosor, "stroke-linecap": "round", "stroke-linejoin": "round" };
    if (p.manchas) e.append(nodo("path", { d: p.manchas, fill: C.aguada, "fill-opacity": numero === null ? 1 : C.numero.aguada, ...tinta }));
    if (p.trazos) e.append(nodo("path", { d: p.trazos, fill: "none", ...tinta }));
    if (p.puntos) e.append(nodo("path", { d: p.puntos, fill: C.tinta }));
    if (numero !== null) {
      const t = nodo("text", { x: C.numero.x, y: C.numero.y, "text-anchor": "middle", "font-size": C.numero.px, "font-weight": 700, fill: C.tinta });
      t.textContent = numero;
      e.append(t);
    }
    return e;
  }

  // El icono en un lienzo, centrado en (x, y) y de `lado` de ancho, en el color que se diga (o a tinta)
  function dibujar(g, nombre, x, y, lado, color = null, numero = null) {
    let c = caminos.get(nombre);
    if (!c) {
      const p = partes(nombre);
      c = { trazos: new Path2D(p.trazos), manchas: new Path2D(p.manchas), puntos: new Path2D(p.puntos), hayManchas: !!p.manchas };
      caminos.set(nombre, c);
    }
    const k = lado / C.caja, tinta = color || C.tinta;
    g.save();
    g.translate(x - lado / 2, y - lado / 2);
    g.scale(k, k);
    g.lineWidth = C.grosor; g.lineCap = "round"; g.lineJoin = "round";
    g.strokeStyle = tinta;
    if (c.hayManchas) { g.fillStyle = color || C.aguada; g.globalAlpha = numero === null ? 1 : C.numero.aguada; g.fill(c.manchas); g.globalAlpha = 1; g.stroke(c.manchas); }
    g.stroke(c.trazos);
    g.fillStyle = tinta; g.fill(c.puntos);
    if (numero !== null) {                               // el número, sobre el paño del estandarte
      g.font = `700 ${C.numero.px}px sans-serif`; g.textAlign = "center";
      g.fillText(numero, C.numero.x, C.numero.y);
    }
    g.restore();
  }

  // Qué icono lleva una cosa: de("formaciones", "tortuga") -> "tortuga" (o `defecto`)
  const de = (grupo, clave, defecto = null) => (C && C.de[grupo] && C.de[grupo][clave]) || defecto;
  const corto = (texto) => (C && C.cortos[texto]) || texto;

  return { configurar, svg, dibujar, de, corto, listo: () => C !== null };
})();
