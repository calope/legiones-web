// La lógica para el obrero (js/obrero.js): el núcleo de Swift compilado a WebAssembly (nucleo/legiones.wasm, con
// js/wasi.js). Da lo mismo que js/logica-python.js, sin Python: mismo JSON, mismas tablas.
"use strict";
importScripts("wasi.js" + self.location.search);

self.Logica = (() => {
  let k = null;

  async function compilar(url) {
    const respuesta = fetch(url);
    try {
      return await WebAssembly.compileStreaming(respuesta);       // compila mientras baja (si el servidor dice application/wasm)
    } catch {
      return WebAssembly.compile(await (await fetch(url)).arrayBuffer());
    }
  }

  return {
    async arrancar(arranque, decir, ruta) {
      decir("carga", { texto: arranque.textos.bajar });
      const [modulo, config] = await Promise.all([compilar(ruta(arranque.wasm)),
        fetch(ruta(arranque.config)).then((r) => r.arrayBuffer())]);
      decir("carga", { texto: arranque.textos.preparar });
      k = await self.NucleoSwift.cargar(modulo, new Uint8Array(config));
    },
    portada: (m) => k.portada({ guardado: m.guardado || "", dificultad: m.dificultad || "", campana: m.campana || "" }),
    parte: (m) => k.parte(m),
    partida(m) {
      k.partida(m);
      return {
        inicio: () => k.inicio(),
        tic: (pasos) => k.tic(pasos),
        ordenar: (tropa, orden) => k.ordenar(tropa, orden),
        mandar: (orden) => k.mandar(orden),
        gesto: (nombre) => k.gesto(nombre),
        saltar: () => k.saltar(),
        pilotar: () => k.pilotar(),
        huella: () => k.huella(),
        cerrar() {},
      };
    },
  };
})();
