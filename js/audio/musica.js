// La música: grabada o, si no la hay, falla o la config lo dice, la sintetizada de `Sonido`.
// Cada pantalla tiene sus turnos, que se van alternando: una pieza larga va por un <audio> (la va
// bajando, no se descomprime entera) y un bucle corto (`veces`) se descomprime y se repite sin corte.
// Todo entra en el canal de música de `Sonido`, así que obedece a sus mandos.
/* global Sonido */
export function crearMusica(M, banco, apuntar) {
  const m = M.musica, turnos = {}, buferes = {};
  let audio = null, ganancia = null, fuente = null, pedida = null, sonando = null, fallo = false, cambio = null, ficha = 0;

  const grabada = (nombre) => M.activas && m.grabada && !fallo && Boolean(nombre && m.piezas[nombre]);

  function averia(error) {
    fallo = true;
    sonando = null;
    apuntar("musica_falla", String(error && error.message || error));
    Sonido.musica(pedida);                                       // el respaldo
  }

  function montar(motor) {
    ganancia = motor.ctx.createGain();
    ganancia.gain.value = 0;
    ganancia.connect(motor.canales.musica);
    audio = new Audio();
    audio.preload = "auto";
    motor.ctx.createMediaElementSource(audio).connect(ganancia);
    audio.addEventListener("ended", () => { if (sonando) arrancar(sonando); });
    audio.addEventListener("error", () => { if (sonando && !fuente) averia(audio.error); });
  }

  function soltar(en = 0) {
    if (!fuente) return;
    fuente.onended = null;
    fuente.stop(Sonido.motor().ctx.currentTime + en);
    fuente = null;
  }

  // Un bucle corto: descomprimido, repetido `veces` y luego pasa el turno
  async function repetir(nombre, turno, mia) {
    const bufer = buferes[turno.fichero] ??= await banco.traer(turno.fichero, turno.formatos);
    if (mia !== ficha || sonando !== nombre) return;             // mientras bajaba se pidió otra cosa
    if (!bufer) {
      if (m.piezas[nombre].turnos.length > 1) arrancar(nombre);
      else averia("sin bucle");
      return;
    }
    const ctx = Sonido.motor().ctx, esta = ctx.createBufferSource();
    esta.buffer = bufer;
    esta.loop = true;
    esta.connect(ganancia);
    esta.start();
    esta.stop(ctx.currentTime + turno.veces * bufer.duration);
    esta.onended = () => { if (fuente === esta) { fuente = null; arrancar(nombre); } };
    fuente = esta;
  }

  // Empieza el turno siguiente de la pieza de esa pantalla y lo hace entrar con un fundido
  function arrancar(nombre) {
    const pieza = m.piezas[nombre], motor = Sonido.motor();
    const turno = pieza.turnos[(turnos[nombre] = (turnos[nombre] ?? -1) + 1) % pieza.turnos.length];
    const ruta = banco.rutas(turno.fichero, turno.formatos)[0];
    sonando = nombre;
    ficha += 1;
    soltar();
    audio.pause();
    apuntar("musica_grabada", nombre, ruta, turno.veces ? "bucle" : "audio");
    const g = ganancia.gain, t = motor.ctx.currentTime;
    g.cancelScheduledValues(t);
    g.setTargetAtTime(pieza.volumen * M.ganancia.musica, t, m.fundido / 3);
    if (turno.veces) {
      repetir(nombre, turno, ficha);
      return;
    }
    audio.src = ruta;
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
    ficha += 1;
    bajar(segundos);
    soltar(segundos * 2);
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
    if (!audio || !sonando || fuente) return;
    if (document.hidden) audio.pause();
    else audio.play().catch(() => {});
  });

  return {
    poner, intentar,
    // Al acabar la batalla: fuera la música; devuelve si era la grabada
    acabar: () => { const era = grabada(pedida); pedida = null; parar(m.final_baja); return era; },
    estado: () => ({ pedida, sonando, fallo, bucle: Boolean(fuente), pausada: audio ? audio.paused : null,
      en: audio ? audio.currentTime : null, fichero: audio ? audio.currentSrc : null }),
  };
}
