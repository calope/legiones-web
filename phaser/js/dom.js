// Lo poco de HTML que hace falta: textos, botones y listas van en la página (nítidos, con su
// desplazamiento y sus 44 px para el dedo) encima del lienzo de Phaser, que pinta todo lo demás.
export const $ = (id) => document.getElementById(id);

export function elemento(nombre, texto = "", ...hijos) {
  const e = Object.assign(document.createElement(nombre), { textContent: texto });
  e.append(...hijos);
  return e;
}

export function boton(texto, alPulsar, titulo) {
  const b = elemento("button", texto);
  if (titulo) b.title = titulo;
  b.onclick = alPulsar;
  return b;
}

// Qué pantalla manda: el CSS enseña u oculta cada pieza según `data-pantalla`
export function pantalla(cual) {
  document.body.dataset.pantalla = cual;
}

// El rectángulo de un elemento en píxeles del lienzo de Phaser
export function hueco(id, px) {
  const r = $(id).getBoundingClientRect();
  return { x: r.left * px, y: r.top * px, ancho: r.width * px, alto: r.height * px };
}
