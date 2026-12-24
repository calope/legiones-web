// La música: grabada (un <audio> que va bajando la pieza, metido en el canal de música de `Sonido`
// para que obedezca a sus mandos) o, si no la hay, falla o la config lo dice, la sintetizada.
/* global Sonido */
export function crearMusica(M, banco, apuntar) {
  const m = M.musica;
  let audio = null, ganancia = null, pedida = null, sonando = null, fallo = false, turno = null, cambio = null;

  const grabada = (nombre) => M.activas && m.grabada && !fallo && Boolean(nombre && M.efectos[m.piezas[nombre]]);

  function averia(error) {
    fallo = true;
    sonando = null;
    apuntar("musica_falla", String(error && error.message || error));
    Sonido.musica(pedida);                                       // el respaldo
  }

  function montar(motor) {
    audio = new Audio();
    audio.preload = "auto";
    ganancia = motor.ctx.createGain();
    ganancia.gain.value = 0;
    motor.ctx.createMediaElementSource(audio).connect(ganancia).connect(motor.canales.musica);
    audio.addEventListener("ended", () => { if (sonando) arrancar(sonando); });   // otra variante, o la misma
    audio.addEventListener("error", () => { if (sonando) averia(audio.error); });
  }

  // Empieza una variante de la pieza de esa pantalla y la hace entrar con un fundido
  function arrancar(nombre) {
    const efecto = M.efectos[m.piezas[nombre]], motor = Sonido.motor();
    turno = (turno ?? Math.floor(Math.random() * efecto.variantes.length)) + 1;      // la primera al azar; luego se turnan
    const [fichero] = efecto.variantes[turno % efecto.variantes.length];
    const rutas = banco.ruta(fichero);
    sonando = nombre;
    audio.src = rutas[0];
    apuntar("musica_grabada", nombre, rutas[0]);
    const g = ganancia.gain, t = motor.ctx.currentTime;
    g.cancelScheduledValues(t);
    g.setTargetAtTime(efecto.volumen * M.ganancia.musica, t, m.fundido / 3);
    audio.play().catch((error) => {
      if (error && error.name === "NotAllowedError") sonando = null;   // falta un gesto: se reintenta en el siguiente
      else if (error && error.name !== "AbortError") averia(error);
    });
  }

  function bajar(segundos) {
    if (!ganancia) return;
    const t = Sonido.motor().ctx.currentTime;
    ganancia.gain.cancelScheduledValues(t);
    ganancia.gain.setTargetAtTime(0, t, segundos / 3);
  }

  // Lleva lo que suena a lo pedido; se llama al pedir música y en cada gesto (por si el audio aún dormía)
  function intentar() {
    const motor = Sonido.motor();
    if (!grabada(pedida) || !motor || motor.ctx.state !== "running" || sonando === pedida) return;
    if (!audio) montar(motor);
    clearTimeout(cambio);
    if (sonando) {                                               // la anterior se va antes de que entre la nueva
      bajar(m.fundido);
      sonando = null;
      const quiero = pedida;
      cambio = setTimeout(() => { if (pedida === quiero) arrancar(quiero); }, m.fundido * 1000);
    } else arrancar(pedida);
  }

  function parar(segundos) {
    clearTimeout(cambio);
    if (!sonando) return;
    sonando = null;
    bajar(segundos);
    cambio = setTimeout(() => { if (!sonando) audio.pause(); }, segundos * 2000);
  }

  // La música de una pantalla ("portada", "batalla") o ninguna (null)
  function poner(nombre) {
    pedida = nombre;
    if (grabada(nombre)) {
      Sonido.musica(null);
      intentar();
    } else {
      parar(m.fundido);
      Sonido.musica(nombre);
    }
  }

  ["touchend", "pointerup", "click", "keydown"].forEach((gesto) => addEventListener(gesto, intentar, true));
  document.addEventListener("visibilitychange", () => {
    if (!audio || !sonando) return;
    if (document.hidden) audio.pause();
    else audio.play().catch(() => {});
  });

  return {
    poner, intentar,
    // Al acabar la batalla: fuera la música; devuelve si era la grabada
    acabar: () => { const era = grabada(pedida); pedida = null; parar(m.final_baja); return era; },
    estado: () => ({ pedida, sonando, fallo, pausada: audio ? audio.paused : null, en: audio ? audio.currentTime : null,
      fichero: audio ? audio.currentSrc : null }),
  };
}
