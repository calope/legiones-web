// El mando de la batalla en HTML: la barra (pausa, velocidad, encuadrar, menú), los objetivos, los
// avisos y el panel con las tropas y las órdenes de la elegida. Escucha el bus para ponerse al día
// y lo que el jugador pulsa lo pide a la partida; no sabe nada del dibujo ni del obrero.
import { bus, E } from "./bus.js";
import { $, boton, elemento } from "./dom.js";
import { partida, unidad, info, mia, viva, segundos, elegir, ordenar, ponerPausa, ponerVelocidad, empezar, salir } from "./partida.js";
import { poner, reloj } from "./util.js";

let fichaDe = null;           // uid con el que se montaron los botones de la ficha

function montarTropas() {
  const D = partida.D, t = D.textos;
  $("tropas").replaceChildren(...Object.entries(D.unidades).filter(([, i]) => i.bando === D.mando.bando).map(([uid, i], k) => {
    const b = boton("", () => elegir(Number(uid)), poner(t.tecla, { tecla: k + 1 }));
    b.dataset.uid = uid;
    b.append(elemento("span", i.nombre), elemento("small"));
    return b;
  }));
}

function textoEstado(u) {
  const D = partida.D, e = D.mando.estados, man = u.maniobra;
  if (u.fuera) return e.fuera;
  if (u.rota) return e.rota;
  const partes = [man ? e[man[0]].replace("{dato}", man[2]) : D.mando.ordenes[u.orden] || u.orden];
  if (u.escudos) partes.push(e.escudos);
  if (u.corriendo) partes.push(e.corriendo);
  return partes.join(" · ");
}

function ponerPanel() {
  const D = partida.D, e = partida.estado;
  if (!e) return;
  for (const b of $("tropas").children) {
    const uid = Number(b.dataset.uid), u = unidad(uid);
    b.disabled = !u;
    if (!u) {                                       // refuerzo que aún no ha llegado
      b.lastChild.textContent = poner(D.textos.llega_en, { reloj: reloj(Math.max(0, info(uid).llega_s - segundos())) });
      continue;
    }
    b.classList.toggle("activo", uid === partida.elegida);
    b.classList.toggle("caida", !viva(u) || u.rota);
    b.lastChild.textContent = `${u.hombres} · ${u.rota ? D.mando.estados.rota : u.formacion}`;
  }
  const u = partida.elegida === null ? null : unidad(partida.elegida);
  $("ficha").hidden = !u;
  $("ayuda").hidden = !!u;
  if (!u) { fichaDe = null; return; }
  const i = info(u.id), t = D.textos;
  if (fichaDe !== u.id) {                         // los botones solo se montan al cambiar de tropa
    fichaDe = u.id;
    const propia = mia(u.id);
    $("f-formaciones").replaceChildren(...(propia && i.ordenes.includes("formar") ? i.formaciones : [])
      .map((n) => Object.assign(boton(n, () => ordenar(["formar", n])), { value: n })));
    $("f-ordenes").replaceChildren(...D.mando.botones.filter((b) => propia && i.ordenes.includes(b.sabe))
      .map((b) => boton(b.texto, () => ordenar(b.orden), poner(t.tecla, { tecla: b.rotulo_tecla || b.tecla }))));
  }
  $("f-nombre").textContent = i.nombre;
  const municion = u.municion >= 0 ? ` · ${D.vista.municion} ${u.municion}` : "";
  $("f-datos").textContent = `${i.tipo}${i.grado ? ` (${i.grado})` : ""} · ${poner(t.hombres_ficha, { hombres: u.hombres, n: i.n })} · ${u.formacion}${municion}`;
  $("f-estado").textContent = `${textoEstado(u)} · ${poner(t.moral, { moral: Math.max(0, u.moral), tope: i.moral })}`;
  const hacia = u.maniobra && u.maniobra[0] === "formar" ? u.maniobra[2] : u.formacion;
  for (const b of $("f-formaciones").children) b.classList.toggle("activo", b.value === hacia);
}

function ponerObjetivos() {
  const mi = partida.estado.mision, caja = $("o-lista");
  while (caja.children.length < mi.objetivos.length) caja.append(elemento("li", "", elemento("span"), elemento("small")));
  while (caja.children.length > mi.objetivos.length) caja.lastChild.remove();
  mi.objetivos.forEach((o, k) => {
    const li = caja.children[k];
    li.className = o.hecho ? "hecho" : o.fallado ? "fallado" : "";
    li.firstChild.textContent = o.texto;
    li.lastChild.textContent = o.progreso;
  });
  $("o-tiempo").textContent = mi.estado === "en_curso"
    ? poner(partida.D.textos.queda, { reloj: reloj(Math.max(0, mi.limite_s - segundos())) }) : "";
}

function ponerReloj() {
  const r = partida.ritmo;
  $("reloj").textContent = reloj(segundos());
  $("ritmo").textContent = poner(partida.D.textos.ritmo, { salen: r.pasos_s.toFixed(0), puede: r.puede.toFixed(0), fps: r.fps.toFixed(0) });
}

function avisar({ texto, color }) {
  const caja = $("avisos"), A = partida.cfg.avisos;
  if ([...caja.children].some((a) => a.textContent === texto)) return;
  const a = elemento("div", texto);
  a.className = "aviso";
  a.style.background = color;
  caja.append(a);
  while (caja.children.length > A.max) caja.firstChild.remove();
  setTimeout(() => a.remove(), A.dura_s * 1000);
}

// Teclas: las fijas, las de las órdenes de la tropa elegida y los números de las tropas propias
function tecla(e) {
  const D = partida.D;
  if (document.body.dataset.pantalla !== "batalla" || !partida.estado || e.metaKey || e.ctrlKey) return;
  const cual = e.key.length === 1 ? e.key.toLowerCase() : e.key, T = D.mando.teclas, c = partida.camara;
  const propias = [...$("tropas").children].map((b) => Number(b.dataset.uid));
  const fijas = {
    [T.pausa]: () => ponerPausa(!partida.pausa),
    [T.velocidad]: () => ponerVelocidad(partida.velocidad + 1),
    [T.encuadrar]: () => bus.emit(E.ENCUADRAR),
    [T.soltar]: () => elegir(null),
    [T.acercar]: () => c.acercar(D.camara.tecla),
    [T.alejar]: () => c.acercar(1 / D.camara.tecla),
  };
  const mando = partida.elegida !== null && mia(partida.elegida);
  const de = D.mando.botones.find((b) => b.tecla === cual && mando && info(partida.elegida).ordenes.includes(b.sabe));
  const numero = Number(cual) >= 1 && propias[Number(cual) - 1] !== undefined;
  const accion = fijas[cual] || (de && (() => ordenar(de.orden))) || (numero && (() => elegir(propias[Number(cual) - 1])));
  if (!accion) return;
  e.preventDefault();
  accion();
}

export function montarHud(cfg) {
  const t = cfg.textos.botones, cerrarMenu = () => $("barra").classList.remove("abierto");
  $("b-pausa").onclick = () => ponerPausa(!partida.pausa);
  $("b-velocidad").onclick = () => ponerVelocidad(partida.velocidad + 1);
  $("b-encuadrar").onclick = () => bus.emit(E.ENCUADRAR);
  $("b-menu").onclick = () => $("barra").classList.toggle("abierto");
  $("b-reiniciar").onclick = () => { cerrarMenu(); empezar(partida.D.mision.nombre); };
  $("b-salir").onclick = () => { cerrarMenu(); salir(); };
  $("b-soltar").onclick = () => elegir(null);
  addEventListener("pointerdown", (e) => { if (!$("barra").contains(e.target)) cerrarMenu(); }, true);
  addEventListener("keydown", tecla);
  new ResizeObserver(() => { $("bajo-barra").style.top = `${$("barra").offsetHeight}px`; }).observe($("barra"));

  bus.on(E.PAUSA, (valor) => {
    $("b-pausa").textContent = valor ? t.seguir : t.pausa;
    $("b-pausa").classList.toggle("activo", valor);
  });
  bus.on(E.VELOCIDAD, (factor) => { $("b-velocidad").textContent = `×${factor}`; });
  bus.on(E.INICIO, (D) => {
    fichaDe = null;
    $("avisos").textContent = "";
    $("o-titulo").textContent = D.mision.titulo;
    montarTropas();
  });
  bus.on(E.ESTADO, () => { ponerPanel(); ponerObjetivos(); ponerReloj(); });
  bus.on(E.ELECCION, ponerPanel);
  bus.on(E.AVISO, avisar);
}

// Lo que la barra y el panel tapan del campo, en px de CSS: para encuadrar lo que de verdad se ve
export function tapado() {
  const estrecha = innerWidth < partida.cfg.pantalla.estrecha_px;
  return { arriba: $("barra").offsetHeight + (estrecha ? $("objetivos").offsetHeight : 0), abajo: estrecha ? $("panel").offsetHeight : 0 };
}
