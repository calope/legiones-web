// Los créditos de las grabaciones (creditos.txt, que escribe empaquetar.py): un botón en la portada
// los abre como texto. Citar a los autores es obligatorio en las obras CC BY y OGA-BY.
import { $ } from "./dom.js";

export function montarCreditos(cfg) {
  const t = cfg.muestras.creditos, b = cfg.textos.botones;
  let leido = false;
  const cerrar = () => { $("creditos").hidden = true; };
  $("b-creditos").textContent = b.creditos;
  $("b-cerrar-creditos").textContent = b.cerrar;
  $("b-cerrar-creditos").onclick = cerrar;
  $("b-creditos").onclick = async () => {
    $("creditos").hidden = false;
    $("creditos").scrollTop = 0;
    if (leido) return;
    $("creditos-texto").textContent = t.cargando;
    try {
      const r = await fetch(t.fichero);
      if (!r.ok) throw new Error(String(r.status));
      $("creditos-texto").textContent = await r.text();
      leido = true;
    } catch (error) {
      $("creditos-texto").textContent = t.fallo;
    }
  };
  addEventListener("keydown", (e) => { if (e.key === "Escape" && !$("creditos").hidden) cerrar(); });
}
