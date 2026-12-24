// Sonidos de fondo en bucle (marcha, refriega, griterío, ambiente): cada uno tiene un volumen que
// sube y baja con un fundido. Van por el canal de efectos de `Sonido`, así que obedecen a sus mandos.
/* global Sonido */
export function crearBucles(M, banco, apuntar) {
  const vivos = {};               // clave -> {fuente, ganancia, lado}

  // Pone el bucle `clave` a un volumen (0 a 1) y, si se puede, a un lado
  function poner(clave, efecto, vol, pan = 0) {
    const motor = Sonido.motor(), b = M.bucles;
    if (!motor || motor.ctx.state !== "running") return;
    const ctx = motor.ctx, t = ctx.currentTime;
    let v = vivos[clave];
    if (!v) {
      if (vol <= 0) return;
      const muestra = banco.variante(efecto);
      if (!muestra) return;                                      // aún no ha llegado: ya sonará
      v = vivos[clave] = { fuente: ctx.createBufferSource(), ganancia: ctx.createGain(), lado: null };
      v.fuente.buffer = muestra.bufer;
      v.fuente.loop = true;
      v.ganancia.gain.value = 0;
      v.fuente.connect(v.ganancia);
      if (ctx.createStereoPanner) {
        v.lado = ctx.createStereoPanner();
        v.ganancia.connect(v.lado).connect(motor.canales.efectos);
      } else v.ganancia.connect(motor.canales.efectos);
      v.fuente.start(t, Math.random() * muestra.bufer.duration);
      apuntar("bucle", clave, muestra.fichero);
    }
    v.ganancia.gain.setTargetAtTime(vol * M.efectos[efecto].volumen * M.ganancia.bucles, t, b.fundido / 3);
    if (v.lado) v.lado.pan.setTargetAtTime(pan, t, b.fundido / 3);
    if (v.vol !== undefined && Math.abs(v.vol - vol) > 0.1) apuntar("bucle_vol", clave, vol);
    if (v.vol === undefined || Math.abs(v.vol - vol) > 0.1) v.vol = vol;
  }

  // Calla y suelta los bucles cuya clave empieza por `prefijo` (todos, sin él)
  function callar(prefijo = "") {
    const motor = Sonido.motor(), b = M.bucles;
    for (const [clave, v] of Object.entries(vivos)) {
      if (!clave.startsWith(prefijo)) continue;
      const t = motor.ctx.currentTime;
      v.ganancia.gain.setTargetAtTime(0, t, b.fundido / 3);
      v.fuente.stop(t + b.fundido * 2);
      delete vivos[clave];
      apuntar("bucle_fin", clave);
    }
  }

  return { poner, callar, vivos: () => Object.keys(vivos) };
}
