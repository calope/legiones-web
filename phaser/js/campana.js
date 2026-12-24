// La campaña guardada: un texto JSON que solo entiende la lógica. Vive en localStorage y, si el
// navegador no deja (modo privado, permisos), en memoria mientras dure la página.
import { bus, E } from "./bus.js";

const CLAVE = "legiones.campana";
let memoria = "";

export function leerCampana() {
  try { return localStorage.getItem(CLAVE) || memoria; } catch (error) { return memoria; }
}
export function guardarCampana(texto) {
  memoria = texto;
  try { localStorage.setItem(CLAVE, texto); } catch (error) { /* queda en memoria */ }
}
export function borrarCampana() {
  memoria = "";
  try { localStorage.removeItem(CLAVE); } catch (error) { /* nada que borrar */ }
}

// Al acabar una misión que cambia la campaña, se guarda
bus.on(E.FIN, (fin) => { if (fin.cambia) guardarCampana(fin.campana); });
