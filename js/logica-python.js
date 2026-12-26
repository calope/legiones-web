// La lógica para el obrero (js/obrero.js): logic/ (Python) en Pyodide, con el puente de py/puente.py. La de antes del
// núcleo en Swift; se queda para comparar (?nucleo=python).
"use strict";

self.Logica = (() => {
  const RAIZ = "/app";
  let pyodide = null, puente = null;
  const texto = (v) => v || "";

  // Una tupla de Python (texto, bytes, bytes...) pasa a [texto, ArrayBuffer, ...] y suelta el proxy
  function sacar(proxy) {
    const piezas = proxy.toJs();
    proxy.destroy();
    return piezas.map((p) => (typeof p === "string" ? p : p.slice().buffer));
  }

  // Cómo arranca la lógica cada clase de batalla, y el parte que enseña antes de empezarla
  const partidas = {
    mision: (a) => (a.campana ? puente.mision_de_campana(a.campana, a.nombre, texto(a.guardado), texto(a.dificultad))
      : puente.Partida(a.nombre, texto(a.guardado), texto(a.dificultad))),
    aleatoria: (a) => puente.batalla_aleatoria(a.semilla, texto(a.dificultad), texto(a.tamano)),
    etapa: (a) => puente.batalla_de_campana_aleatoria(a.semilla, a.etapa, a.n, texto(a.dificultad)),
    leccion: (a) => puente.leccion_(a.clave),
  };
  const partes = {
    aleatoria: (a) => puente.parte_aleatorio(a.semilla, texto(a.dificultad), texto(a.tamano)),
    etapa: (a) => puente.campana_aleatoria(a.semilla, a.n, texto(a.dificultad)),
  };

  return {
    async arrancar(arranque, decir, ruta) {
      const t = arranque.textos;
      decir("carga", { texto: t.bajar });
      const registros = await (await fetch(ruta(arranque.paquete))).json();
      const ficheros = new Map(registros);
      const datos = JSON.parse(ficheros.get("arranque.json"));
      decir("carga", { texto: t.pyodide });
      importScripts(datos.pyodide + "pyodide.js");
      pyodide = await loadPyodide({ indexURL: datos.pyodide });
      decir("carga", { texto: t.paquetes.replace("{paquetes}", datos.paquetes.join(", ")) });
      await pyodide.loadPackage(datos.paquetes);
      decir("carga", { texto: t.preparar });
      for (const [ruta, contenido] of ficheros) {
        const destino = `${RAIZ}/${ruta}`;
        pyodide.FS.mkdirTree(destino.slice(0, destino.lastIndexOf("/")));
        pyodide.FS.writeFile(destino, contenido);
      }
      pyodide.runPython(`import sys; sys.path.insert(0, "${RAIZ}")`);
      puente = pyodide.pyimport("puente");
    },
    portada: (m) => puente.portada(texto(m.guardado), texto(m.dificultad), texto(m.campana)),
    parte: (m) => partes[m.clase](m),
    partida(m) {
      const p = partidas[m.clase || "mision"](m);
      return {
        inicio: () => sacar(p.inicio()),
        tic: (pasos) => sacar(p.tic(pasos)),
        ordenar: (tropa, orden) => p.ordenar(tropa, orden),
        mandar: (orden) => p.mandar(orden),
        gesto: (nombre) => p.gesto(nombre),
        saltar: () => p.saltar(),
        pilotar: () => p.pilotar(),
        huella: () => `${p.b.paso}:${p.b.huella()}`,
        cerrar: () => p.destroy(),
      };
    },
  };
})();
