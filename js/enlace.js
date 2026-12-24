// El enlace con el obrero (Pyodide con la lógica): traduce sus mensajes a sucesos del bus y lleva
// al obrero lo que la página pide por el bus. Es la única pieza que habla con él.
import { bus, E, suceso } from "./bus.js";
import { leerCampana } from "./campana.js";

export function conectar(cfg) {
  const obrero = new Worker("js/obrero.js");
  const mandar = (tipo, cosas = {}) => obrero.postMessage({ tipo, ...cosas });
  let D = null, finVisto = false, logros = [];

  // Un estado nuevo: primero entero (para quien dibuja) y luego, uno a uno, lo que ha pasado
  function publicar(e, m) {
    bus.emit(E.ESTADO, e, new Float32Array(m.soldados), new Float32Array(m.vuelo), { pasos: m.pasos, ms: m.ms });
    const bando = (uid) => D.unidades[uid].bando, color = (uid) => (cfg.vista.bandos[bando(uid)] || cfg.vista.bandos.otro)[0];
    for (const [tipo, uid, x, y] of e.hechos) {
      const dato = { tipo, uid, x, y, bando: bando(uid) };
      bus.emit(E.SUCESO, dato);
      bus.emit(suceso(tipo), dato);
    }
    for (const [uid, texto] of e.avisos) bus.emit(E.AVISO, { texto: `${D.unidades[uid].nombre}: ${texto}`, color: color(uid) });
    for (const [clase, x, y, n] of e.salvas) bus.emit(E.SALVA, { clase: D.clases[clase], x, y, n });
    for (const [x, y, una, otra] of e.peleas) bus.emit(E.PELEA, { x, y, una, otra });
    for (const [x, y, resultado, clase, uid, soldado] of e.chispas) {
      bus.emit(E.IMPACTO, { x, y, resultado, clase: D.clases[clase], uid, soldado });
    }
    for (const [x, y, uid] of e.bajas) bus.emit(E.BAJA, { x, y, uid, bando: bando(uid) });
    e.mision.objetivos.forEach((o, k) => {
      const cual = o.hecho ? "hecho" : o.fallado ? "fallado" : "";
      if (cual !== (logros[k] || "")) bus.emit(E.OBJETIVO, { k, objetivo: o, cual });
      logros[k] = cual;
    });
    if (e.fin && !finVisto) {
      finVisto = true;
      bus.emit(E.FIN, e.fin);
    }
  }

  const recibir = {
    carga: (m) => bus.emit(E.CARGA, m.texto),
    error: (m) => bus.emit(E.ERROR, m.texto),
    listo: () => bus.emit(E.LISTO),
    portada: (m) => bus.emit(E.PORTADA, JSON.parse(m.texto), m.abrir),
    inicio: (m) => {
      D = { ...cfg, ...JSON.parse(m.texto) };
      finVisto = false;
      logros = [];
      bus.emit(E.INICIO, D, new Uint8Array(m.terreno), new Float32Array(m.altura));
    },
    estado: (m) => publicar(JSON.parse(m.texto), m),
    respuesta: (m) => {
      bus.emit(E.RESPUESTA, m);
      if (!m.hecho && D) bus.emit(E.AVISO, { texto: `${D.unidades[m.unidad].nombre}: ${m.motivo}`, color: cfg.avisos.rechazo });
    },
    medida: (m) => bus.emit(E.MEDIDA, m),
  };
  obrero.onmessage = (e) => recibir[e.data.tipo](e.data);
  obrero.onerror = (e) => bus.emit(E.ERROR, e.message);

  bus.on(E.PEDIR_PORTADA, (abrir = null) => mandar("portada", { guardado: leerCampana(), abrir }));
  bus.on(E.PEDIR_MISION, (nombre) => mandar("mision", { nombre, guardado: leerCampana() }));
  bus.on(E.PEDIR_MARCHA, () => mandar("marcha"));
  bus.on(E.PEDIR_SALIR, () => mandar("salir"));
  bus.on(E.PEDIR_ORDEN, (unidad, orden) => mandar("orden", { unidad, orden }));
  bus.on(E.PEDIR_PILOTO, () => mandar("pilotar"));
  bus.on(E.PEDIR_MEDIR, (pasos, tanda) => mandar("medir", { pasos, tanda }));
  bus.on(E.PAUSA, (valor) => mandar("pausa", { valor }));
  bus.on(E.VELOCIDAD, (valor) => mandar("velocidad", { valor }));
}
