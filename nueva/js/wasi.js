// El núcleo de Legiones en Swift compilado a WebAssembly (nucleo/legiones.wasm, swift/Sources/LegionesWeb) con un WASI
// mínimo: solo stdout/stderr (a la consola), reloj y azar; lo demás responde ENOSYS (no hay ficheros: config.json lo
// pasa JS). Guion clásico (para importScripts en el obrero) que también vale en node: deja `NucleoSwift` en el global.
//
//   const k = await NucleoSwift.cargar(moduloOBytes, bytesDeConfig)
//   k.portada(pedido) · k.parte(pedido) · k.partida(pedido) → tropas · k.inicio() · k.tic(pasos) · k.ordenar(tropa, orden)
//   k.mandar(orden) · k.gesto(nombre) · k.saltar() · k.pilotar() · k.huella()
//   k.anfitrion: {crear, inicio, tic, ordenar, huella}, el contrato de la app (para los guiones de AnfitrionTests)
// Los pedidos y las órdenes, como objetos (van en JSON); lo que vuelve, en texto JSON y ArrayBuffer (para ceder).
"use strict";
(function (global) {
  const ENOSYS = 52, EBADF = 8;

  function wasi(mem) {
    const dv = () => new DataView(mem().buffer);
    const u8 = () => new Uint8Array(mem().buffer);
    const dec = new TextDecoder();
    const pend = { 1: "", 2: "" };
    const base = {
      args_sizes_get(pc, ps) { dv().setUint32(pc, 0, true); dv().setUint32(ps, 0, true); return 0; },
      args_get() { return 0; },
      environ_sizes_get(pc, ps) { dv().setUint32(pc, 0, true); dv().setUint32(ps, 0, true); return 0; },
      environ_get() { return 0; },
      clock_res_get(id, p) { dv().setBigUint64(p, 1000n, true); return 0; },
      clock_time_get(id, prec, p) {
        const ns = id === 0 ? BigInt(Date.now()) * 1000000n : BigInt(Math.round(performance.now() * 1e6));
        dv().setBigUint64(p, ns, true);
        return 0;
      },
      random_get(p, n) { crypto.getRandomValues(u8().subarray(p, p + n)); return 0; },
      fd_write(fd, iovs, n, pEscritos) {
        if (fd !== 1 && fd !== 2) return EBADF;
        let total = 0, s = "";
        for (let i = 0; i < n; i++) {
          const p = dv().getUint32(iovs + i * 8, true), l = dv().getUint32(iovs + i * 8 + 4, true);
          s += dec.decode(u8().slice(p, p + l));
          total += l;
        }
        pend[fd] += s;
        const lineas = pend[fd].split("\n");
        pend[fd] = lineas.pop();
        for (const l of lineas) (fd === 1 ? console.log : console.error)("[swift]", l);
        dv().setUint32(pEscritos, total, true);
        return 0;
      },
      fd_fdstat_get(fd, p) {
        if (fd > 2) return EBADF;
        const d = dv();
        d.setUint8(p, 2); d.setUint16(p + 2, 0, true);
        d.setBigUint64(p + 8, 0n, true); d.setBigUint64(p + 16, 0n, true);
        return 0;
      },
      fd_prestat_get() { return EBADF; },
      fd_close() { return 0; },
      proc_exit(c) { throw new Error(`proc_exit(${c})`); },
    };
    return new Proxy(base, { get: (o, k) => o[k] ?? (() => ENOSYS) });
  }

  async function cargar(fuente, configBytes) {
    let instancia = null;
    const mem = () => instancia.exports.memory;
    const imports = { wasi_snapshot_preview1: wasi(mem) };
    instancia = fuente instanceof WebAssembly.Module ? await WebAssembly.instantiate(fuente, imports)
      : (await WebAssembly.instantiate(fuente, imports)).instance;
    const x = instancia.exports;
    x._initialize();
    const enc = new TextEncoder(), dec = new TextDecoder();

    const conBytes = (bytes, f) => {
      const p = x.reservar(bytes.length);
      new Uint8Array(mem().buffer, p, bytes.length).set(bytes);
      try { return f(p, bytes.length); } finally { x.liberar(p); }
    };
    const conTexto = (texto, f) => conBytes(enc.encode(texto), f);
    const bytes = (i) => new Uint8Array(mem().buffer, x.salida(i), x.largo(i));
    const texto = (i) => dec.decode(bytes(i));
    const buffer = (i) => bytes(i).slice().buffer;                    // copia: la memoria del wasm puede crecer y moverse
    const ver = (r, que) => { if (r < 0) throw new Error(`${que}: ${texto(0)}`); return r; };
    const json = (v) => (typeof v === "string" ? v : JSON.stringify(v));

    ver(conBytes(configBytes, x.configurar), "configurar");
    return {
      portada: (pedido) => { ver(conTexto(json(pedido), x.portada), "portada"); return texto(0); },
      parte: (pedido) => { ver(conTexto(json(pedido), x.parte), "parte"); return texto(0); },
      partida: (pedido) => ver(conTexto(json(pedido), x.partida), "partida"),
      inicio: () => { ver(x.inicio(), "inicio"); return [texto(0), buffer(1), buffer(2)]; },
      tic: (pasos) => { ver(x.tic(pasos), "tic"); return [texto(0), buffer(1), buffer(2)]; },
      ordenar: (tropa, orden) => { ver(conTexto(json(orden), (p, n) => x.ordenar(tropa, p, n)), "ordenar"); return texto(0); },
      mandar: (orden) => { ver(conTexto(json(orden), x.mandar), "mandar"); return texto(0); },
      gesto: (nombre) => ver(conTexto(nombre, x.gesto), "gesto"),
      saltar: () => ver(x.saltar(), "saltar"),
      pilotar: () => ver(x.pilotar(), "pilotar"),
      huella: () => { ver(x.huella(), "huella"); return texto(0); },
      memoria: () => mem().buffer.byteLength,
      anfitrion: {
        crear: (semilla, clase, clave, guardado = "", dificultad = "") =>
          ver(conTexto(`${clase}\n${clave}\n${guardado}\n${dificultad}`, (p, n) => x.anfitrion_crear(semilla, p, n)), "crear"),
        inicio: () => { ver(x.anfitrion_inicio(), "inicio"); return [texto(0), buffer(1), buffer(2)]; },
        tic: (cuadros) => { ver(x.anfitrion_tic(cuadros), "tic"); return [texto(0), buffer(1), buffer(2), texto(3)]; },
        ordenar: (orden) => ver(conTexto(orden, x.anfitrion_ordenar), "ordenar"),
        huella: () => { ver(x.anfitrion_huella(), "huella"); return texto(0); },
      },
    };
  }

  global.NucleoSwift = { cargar };
})(typeof self !== "undefined" ? self : globalThis);
