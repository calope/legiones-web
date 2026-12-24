// El sonido escucha el bus: música por pantalla, lo que trae cada estado de la batalla, las órdenes
// y el final. El que suena es el módulo `Sonido` (js/sonido.js), el mismo de ui/mando; aquí además
// están sus mandos (sí/no y volúmenes), que se guardan en el navegador.
import { bus, E } from "./bus.js";
import { $ } from "./dom.js";
import { partida } from "./partida.js";

/* global Sonido */
export function conectarSonido(cfg) {
  // quién oye: el centro de la cámara del campo, para el pan y el volumen de cada sonido
  const oyente = () => {
    const c = partida.camara;
    return c ? { x: c.x, y: c.y, z: c.z, ancho: c.ancho, alto: c.alto } : { x: 0, y: 0, z: 1, ancho: 2, alto: 2 };
  };
  Sonido.configurar(cfg.sonido, oyente);
  bus.on(E.PORTADA, () => Sonido.musica("portada"));
  bus.on(E.INICIO, () => Sonido.musica("batalla"));
  bus.on(E.ESTADO, (e) => Sonido.estado(e, partida.D));
  bus.on(E.RESPUESTA, (m) => Sonido.orden(m.hecho));
  bus.on(E.FIN, (fin) => Sonido.final(fin.resultado));

  const t = cfg.textos.botones;
  $("b-sonido").onclick = () => Sonido.ajustar({ activo: !Sonido.ajustes().activo });
  $("b-volumen").onclick = () => { $("volumen").hidden = !$("volumen").hidden; };
  $("v-musica").oninput = (e) => Sonido.ajustar({ musica: e.target.value / 100 });
  $("v-efectos").oninput = (e) => Sonido.ajustar({ efectos: e.target.value / 100 });
  $("v-efectos").onchange = () => Sonido.orden(true);          // para oír cómo queda
  Sonido.alCambiar((a) => {
    $("b-sonido").textContent = a.activo ? t.sonido_si : t.sonido_no;
    $("b-sonido").classList.toggle("activo", !a.activo);
    $("v-musica").value = a.musica * 100;
    $("v-efectos").value = a.efectos * 100;
  });
  addEventListener("pointerdown", (e) => { if (!$("sonido").contains(e.target)) $("volumen").hidden = true; }, true);
}
