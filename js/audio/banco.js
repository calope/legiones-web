// El banco de muestras: baja los sonidos grabados en segundo plano (después de la portada, unos
// pocos a la vez) y los guarda descomprimidos. Mientras uno no ha llegado, `variante` devuelve null
// y quien lo pide usa el sintetizado.
export function crearBanco(M, apuntar) {
  const listas = {};              // efecto -> [{fichero, bufer}] ya cargados
  const cuenta = { pedidas: 0, cargadas: 0, fallidas: 0, total: 0, octetos: 0 };
  let empezado = false, descifrador = null;

  // Los formatos que este navegador dice saber, por orden de preferencia (ogg/Opus; mp3 de reserva)
  function formatos() {
    const prueba = document.createElement("audio");
    const sabe = M.formatos.filter((f) => prueba.canPlayType(f.tipo));
    return sabe.length ? sabe : M.formatos;
  }

  function descifrar(datos) {
    const Fuera = window.OfflineAudioContext || window.webkitOfflineAudioContext;
    descifrador ??= new Fuera(1, 1, M.carga.hz);
    return new Promise((bien, mal) => descifrador.decodeAudioData(datos, bien, mal));   // con funciones: Safari antiguo
  }

  // Un fichero: prueba cada formato hasta que uno baja y se descifra
  async function traer(fichero, exts) {
    for (const { ext } of exts) {
      const ruta = `${M.base}/${fichero}.${ext}`;
      try {
        cuenta.pedidas += 1;
        apuntar("pide", ruta);
        const r = await fetch(ruta);
        if (!r.ok) throw new Error(String(r.status));
        const datos = await r.arrayBuffer();
        cuenta.octetos += datos.byteLength;
        return await descifrar(datos);
      } catch (error) {
        apuntar("falla", ruta, String(error && error.message || error));
      }
    }
    return null;
  }

  async function precargar() {
    if (empezado || !M.activas) return;
    empezado = true;
    const musica = new Set(Object.values(M.musica.piezas));      // la música no se descifra: va por <audio>
    const cola = Object.entries(M.efectos).filter(([efecto]) => !musica.has(efecto))
      .flatMap(([efecto, e]) => e.variantes.map(([fichero]) => [efecto, fichero]));
    const exts = formatos();
    cuenta.total = cola.length;
    const obrero = async () => {
      for (let par = cola.shift(); par; par = cola.shift()) {
        const [efecto, fichero] = par, bufer = await traer(fichero, exts);
        if (bufer) {
          (listas[efecto] ??= []).push({ fichero, bufer });
          cuenta.cargadas += 1;
        } else cuenta.fallidas += 1;
      }
    };
    await Promise.all(Array.from({ length: M.carga.a_la_vez }, obrero));
    apuntar("cargado", cuenta.cargadas, cuenta.fallidas);
  }

  return {
    // Empieza a bajar al rato (una sola vez)
    precargar: () => setTimeout(precargar, M.carga.espera_ms),
    // Una variante al azar de las que ya han llegado, o null
    variante: (efecto) => {
      const l = listas[efecto];
      return l && l.length ? l[Math.floor(Math.random() * l.length)] : null;
    },
    hay: (efecto) => Boolean(listas[efecto] && listas[efecto].length),
    cuenta: () => ({ ...cuenta }),
    ruta: (fichero) => formatos().map((f) => `${M.base}/${fichero}.${f.ext}`),
  };
}
