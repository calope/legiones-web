// Lo que la página sabe de la partida en curso (la batalla de verdad vive en el obrero) y lo que
// el jugador puede hacer con ella. Todo cambio sale por el bus: quien dibuja o suena, escucha.
import { bus, E } from "./bus.js";

export const partida = {
  cfg: null,                 // config.json: lo de los YAML
  P: null,                   // la portada: misiones y campaña
  D: null,                   // lo que no cambia en la batalla: fichas, formaciones, mapa (más cfg)
  estado: null,              // último estado recibido
  soldados: null,            // sus tablas: soldados y tiros en vuelo
  vuelo: null,
  elegida: null,             // uid de la tropa elegida
  pausa: false,
  velocidad: 0,              // índice en mando.velocidades
  mision: null,              // misión del parte abierto
  camara: null,              // la del campo, mientras hay batalla
  ritmo: { pasos_s: 0, puede: 0, fps: 0 },
  medida: null,
  cargando: "",              // último aviso de progreso del arranque
};

const medidas = [];          // [ms, paso] de los últimos estados
let costePaso = 0;           // ms de Python por paso (media móvil)

export const unidad = (uid) => partida.estado && partida.estado.unidades.find((u) => u.id === uid);
export const info = (uid) => partida.D.unidades[uid];
export const mia = (uid) => info(uid).bando === partida.cfg.mando.bando;
export const viva = (u) => !!u && !u.fuera && u.hombres > 0;
export const colores = (bando) => partida.cfg.vista.bandos[bando] || partida.cfg.vista.bandos.otro;
export const segundos = () => partida.estado.paso / partida.D.pasos_por_segundo;

export function elegir(uid) {
  partida.elegida = uid;
  bus.emit(E.ELECCION, uid);
}
export function ponerPausa(valor) {
  partida.pausa = valor;
  bus.emit(E.PAUSA, valor);
}
export function ponerVelocidad(indice) {
  const v = partida.cfg.mando.velocidades;
  partida.velocidad = indice % v.length;
  bus.emit(E.VELOCIDAD, v[partida.velocidad]);
}
export const ordenar = (orden, uid = partida.elegida) => { if (uid !== null) bus.emit(E.PEDIR_ORDEN, uid, orden); };

export function empezar(nombre) {
  partida.estado = null;
  ponerVelocidad(0);
  ponerPausa(false);
  bus.emit(E.PEDIR_MISION, nombre);
}

// Deja la batalla y vuelve a la portada (o al parte de la misión `abrir`)
export function salir(abrir = null) {
  bus.emit(E.PEDIR_SALIR);
  partida.estado = null;
  bus.emit(E.PEDIR_PORTADA, abrir);
}

// Un toque en el campo: tropa propia = elegirla · enemiga = atacarla (o tirarle) · suelo = ir
export function tocar(x, y, tropa) {
  if (!partida.estado) return;
  if (partida.elegida !== null && !unidad(partida.elegida)) partida.elegida = null;
  const mando = partida.elegida !== null && mia(partida.elegida);
  if (tropa && (mia(tropa.id) || !mando)) { elegir(tropa.id); return; }
  if (!mando) return;
  const sabe = info(partida.elegida).ordenes;
  ordenar(tropa ? [sabe.includes("tirar") ? "tirar" : "atacar", tropa.id] : ["ir", [x, y]]);
  bus.emit(E.MARCA, { x, y, clase: tropa ? "atacar" : "ir" });
}

export function iniciarPartida(cfg) {
  partida.cfg = cfg;
  bus.on(E.PORTADA, (P) => { partida.P = P; });
  bus.on(E.ABRIR_PARTE, (mision) => { partida.mision = mision; });
  bus.on(E.INICIO, (D) => {
    Object.assign(partida, { D, estado: null, elegida: null });
    medidas.length = 0;
  });
  bus.on(E.ESTADO, (e, soldados, vuelo, coste) => {
    Object.assign(partida, { estado: e, soldados, vuelo });
    if (coste.pasos) {                                   // cuánto corre la lógica y cuánto podría
      const ahora = performance.now(), m = cfg.mando.medida;
      costePaso += (coste.ms / coste.pasos - costePaso) * (costePaso ? m.suaviza : 1);
      medidas.push([ahora, e.paso]);
      while (medidas.length > 2 && medidas[0][0] < ahora - m.ventana_ms) medidas.shift();
      const [t0, p0] = medidas[0], [t1, p1] = medidas[medidas.length - 1];
      if (t1 > t0) partida.ritmo.pasos_s = ((p1 - p0) / (t1 - t0)) * 1000;
      partida.ritmo.puede = 1000 / costePaso;
    }
    if (partida.elegida !== null && !viva(unidad(partida.elegida))) elegir(null);
  });
  bus.on(E.MEDIDA, (m) => { partida.medida = m; });
  document.addEventListener("visibilitychange", () => partida.estado && document.hidden && ponerPausa(true));
}
