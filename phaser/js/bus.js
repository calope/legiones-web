// El bus: el único sitio donde se conectan la simulación, la pantalla, el sonido y las órdenes.
// El enlace con el obrero publica lo que pasa en la batalla; las escenas, el panel y el sonido lo
// escuchan y publican lo que el jugador quiere. Nadie más se conoce entre sí.
export const bus = new Phaser.Events.EventEmitter();

export const E = {
  // ---- del obrero (la lógica en Python) a la página ----
  CARGA: "carga",               // (texto) progreso del arranque
  ERROR: "error",               // (texto)
  LISTO: "listo",               // Python ya está en marcha
  PORTADA: "portada",           // (P, abrir) misiones y estado de la campaña
  INICIO: "inicio",             // (D, celdas, alturas) lo que no cambia en la batalla
  ESTADO: "estado",             // (e, soldados, vuelo, coste) cada vez que la lógica avanza
  SUCESO: "suceso",             // ({tipo, uid, x, y, bando}); también sale como "suceso:TIPO"
  SALVA: "salva",               // ({clase, x, y, n}) lanzamientos nuevos
  PELEA: "pelea",               // ({x, y, una, otra}) tropas trabadas cuerpo a cuerpo
  IMPACTO: "impacto",           // ({x, y, resultado, clase, uid, soldado}) dónde acaba un tiro
  BAJA: "baja",                 // ({x, y, uid, bando})
  AVISO: "aviso",               // ({texto, color}) para la pila de avisos
  OBJETIVO: "objetivo",         // ({k, objetivo}) un objetivo cambia a hecho o fallado
  FIN: "fin",                   // (fin) victoria o derrota, una sola vez
  RESPUESTA: "respuesta",       // ({unidad, orden, hecho, motivo}) a una orden
  MEDIDA: "medida",             // ({pasos, pasos_s}) de `medir`
  // ---- de la página al obrero ----
  PEDIR_PORTADA: "pedir:portada",   // (abrir)
  PEDIR_MISION: "pedir:mision",     // (nombre)
  PEDIR_MARCHA: "pedir:marcha",     // la batalla ya se ve: que empiece a correr
  PEDIR_SALIR: "pedir:salir",
  PEDIR_ORDEN: "pedir:orden",       // (uid, orden)
  PEDIR_PILOTO: "pedir:piloto",
  PEDIR_MEDIR: "pedir:medir",       // (pasos, tanda)
  // ---- entre piezas de la página ----
  PAUSA: "pausa",               // (valor)
  VELOCIDAD: "velocidad",       // (factor)
  ELECCION: "eleccion",         // (uid o null) tropa elegida
  TOQUE: "toque",               // ({x, y}) un toque en el campo, en metros
  DOBLE_TOQUE: "doble_toque",   // ({x, y})
  ENCUADRAR: "encuadrar",
  MARCA: "marca",               // ({x, y, clase}) señal en el suelo de una orden dada
  ABRIR_PARTE: "abrir_parte",   // (misión)
  VOLVER: "volver",             // del parte a la portada
};

export const suceso = (tipo) => `${E.SUCESO}:${tipo}`;

// Escucha mientras viva la escena: al cerrarse, se da de baja sola
export function oir(escena, evento, hacer, quien) {
  bus.on(evento, hacer, quien);
  escena.events.once("shutdown", () => bus.off(evento, hacer, quien));
}
