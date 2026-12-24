// El sonido escucha el bus: música por pantalla, lo que trae cada estado de la batalla, las órdenes
// y el final. Cada sonido sale de una muestra grabada (js/audio/, config/muestras.yaml) con el
// mismo sitio, topes y esperas de siempre; si la muestra falta o aún no ha llegado, lo hace el
// sintetizado de `Sonido` (js/sonido.js, el de ui/mando). Aquí están también sus mandos.
import { crearBanco } from "./audio/banco.js";
import { crearBucles } from "./audio/bucles.js";
import { crearMusica } from "./audio/musica.js";
import { bus, E } from "./bus.js";
import { $ } from "./dom.js";
import { partida } from "./partida.js";

/* global Sonido */
const entre = (v, a, b) => Math.min(b, Math.max(a, v));
const ahora = () => performance.now() / 1000;
const baile = (cuanto) => 1 + (Math.random() * 2 - 1) * cuanto;
const segun = (cosa, clave) => (cosa && typeof cosa === "object" && !Array.isArray(cosa) ? cosa[clave] || cosa.otro : cosa);
const alAzar = (lista) => lista[Math.floor(Math.random() * lista.length)];

export function conectarSonido(cfg) {
  const c = cfg.sonido, M = cfg.muestras;
  const registro = [];            // con `registrar(true)`: [segundo, qué, ...] de todo lo que pasa aquí
  let registrando = false;
  const apuntar = (...cosas) => { if (registrando) registro.push([ahora(), ...cosas]); };
  const banco = crearBanco(M, apuntar), bucles = crearBucles(M, banco, apuntar), musica = crearMusica(M, banco, apuntar);

  // quién oye: el centro de la cámara del campo, para el pan y el volumen de cada sonido
  const oyente = () => {
    const k = partida.camara;
    return k ? { x: k.x, y: k.y, z: k.z, ancho: k.ancho, alto: k.alto } : { x: 0, y: 0, z: 1, ancho: 2, alto: 2 };
  };
  Sonido.configurar(c, oyente);

  // Dónde suena algo que pasa en (x, y): a un lado según la pantalla y más bajo de lejos (como en Sonido)
  function lugar(x, y) {
    const o = oyente(), e = c.espacio;
    const dx = ((x - o.x) * o.z) / (o.ancho / 2), dy = ((y - o.y) * o.z) / (o.alto / 2);
    const fuera = Math.max(0, Math.hypot(dx, dy) - 1);
    return { pan: entre(dx, -1, 1) * e.pan_max, vol: entre(Math.pow(o.z / e.zoom_ref, e.zoom_exp), e.vol_min, 1) / (1 + fuera * e.fuera) };
  }

  // Las capas grabadas de un nombre, cada una con una variante al azar; null si falta alguna
  function grabado(nombre) {
    const capas = M.activas && M.nombres[nombre] ? M.nombres[nombre].capas : null;
    const hechas = capas ? capas.map((capa) => ({ ...capa, muestra: banco.variante(capa.efecto) })) : [];
    return hechas.length && hechas.every((capa) => capa.muestra) ? hechas : null;
  }

  // Un efecto por su nombre; con `donde` = [x, y] suena en su sitio. Respeta la espera de su tipo
  // y el tope de sonidos a la vez de su prioridad, que comparte con los sintetizados.
  function tocar(nombre, donde = null, vol = 1, retraso = 0) {
    if (!nombre) return;
    const motor = Sonido.motor(), capas = grabado(nombre);
    const respaldo = M.nombres[nombre] ? M.nombres[nombre].respaldo ?? nombre : nombre;
    if (!capas || !motor || motor.ctx.state !== "running" || !Sonido.ajustes().activo) {
      apuntar("sintetizado", respaldo, nombre);
      Sonido.tocar(respaldo, donde, vol, retraso);
      return;
    }
    const s = c.sonidos[respaldo] || M.topes, ctx = motor.ctx, cuando = ctx.currentTime + retraso;
    if (Math.abs(cuando - (motor.ultimo[nombre] ?? -1e9)) < (s.espera ?? M.topes.espera)) return;
    motor.sonando = motor.sonando.filter((fin) => fin > cuando);
    if (motor.sonando.length >= c.voces_max[s.prioridad ?? M.topes.prioridad]) return;
    motor.ultimo[nombre] = cuando;
    const sitio = donde ? lugar(donde[0], donde[1]) : { pan: 0, vol: 1 };
    let destino = motor.canales.efectos, fin = cuando;
    if (sitio.pan && ctx.createStereoPanner) {
      const lado = ctx.createStereoPanner();
      lado.pan.value = sitio.pan;
      lado.connect(destino);
      destino = lado;
    }
    for (const { efecto, volumen = 1, retardo = 0, muestra } of capas) {
      const fuente = ctx.createBufferSource(), g = ctx.createGain();
      fuente.buffer = muestra.bufer;
      fuente.playbackRate.value = baile(M.azar.tono);
      g.gain.value = M.efectos[efecto].volumen * volumen * vol * sitio.vol * baile(M.azar.volumen) * M.ganancia.efectos;
      fuente.connect(g).connect(destino);
      fuente.start(cuando + retardo);
      fin = Math.max(fin, cuando + retardo + muestra.bufer.duration / fuente.playbackRate.value);
    }
    motor.sonando.push(Math.min(fin, cuando + M.topes.ocupa_max));
    apuntar("muestra", nombre, capas.map((capa) => capa.muestra.fichero), { pan: sitio.pan, vol: sitio.vol * vol, retraso });
  }

  // ---- lo que trae cada estado: sucesos, salvas, impactos, bajas y peleas (como Sonido.estado) ----
  let calor = 0, antes = 0, golpe = 0, gritos = [], callados = [], previo = null, acabada = false;

  function estado(e, D) {
    if (acabada) return;                                         // tras el final ya no suena la batalla
    const it = c.intensidad, t = ahora(), dt = Math.min(1, t - antes);
    antes = t;
    const sitios = new Map(e.unidades.map((u) => [u.id, u.pos]));
    const impactos = M.activas ? { ...c.impactos, ...M.impactos } : c.impactos;
    calor *= Math.exp(-dt / it.decae);
    for (const [tipo, uid] of e.sucesos || []) {
      const u = D.unidades[uid], k = M.caballeria;
      tocar(segun(c.sucesos[tipo], u.bando), sitios.get(uid));
      if (tipo === k.suceso && u.clase === k.clase) tocar(k.sonido, sitios.get(uid));      // el galope de la carga
      calor += it.sucesos[tipo] || 0;
    }
    for (const [clase, x, y, n] of e.salvas || []) {
      tocar(c.lanzamientos[D.clases[clase]], [x, y], Math.min(1, Math.sqrt(n / c.salva_llena)));
      calor += it.salva;
    }
    for (const [x, y, resultado, clase] of e.chispas || []) {
      tocar(segun(impactos[resultado], D.clases[clase]), [x, y], 1, Math.random() * c.impactos_reparto);
    }
    // Bajas: cada una grita y cae con sus armas, pero solo unas pocas por ventana; las demás, un rumor
    const bj = c.bajas;
    let ultima = null;
    for (const [x, y, uid] of e.bajas || []) {
      calor += it.baja;
      gritos = gritos.filter((g) => g > t - bj.ventana);
      if (gritos.length >= bj.gritos_max) {
        callados.push(t);
        ultima = [x, y];
        continue;
      }
      gritos.push(t);
      const en = Math.random() * bj.reparto;
      tocar(alAzar(segun(bj.gritos, D.unidades[uid].bando)), [x, y], 1, en);
      tocar(bj.caida, [x, y], 1, en + bj.caida_en[0] + Math.random() * (bj.caida_en[1] - bj.caida_en[0]));
    }
    callados = callados.filter((g) => g > t - bj.ventana);
    if (ultima && callados.length >= bj.rumor_desde) tocar(bj.rumor, ultima, Math.min(1, callados.length / bj.rumor_lleno));
    const peleas = e.peleas || [], cu = c.cuerpo;
    if (peleas.length && t >= golpe) {
      const [x, y] = alAzar(peleas);
      tocar(alAzar(M.activas ? M.cuerpo : cu.sonidos), [x, y]);
      golpe = t + Math.max(cu.minimo, (cu.cada / Math.pow(peleas.length, cu.exp)) * (1 + (Math.random() - 0.5) * cu.baile));
    }
    const nivel = entre(calor + it.pelea * Math.min(peleas.length, it.peleas_max), 0, 1);
    calor = Math.min(calor, 1);
    if (Sonido.motor()) Sonido.motor().nivel = nivel;            // la capa de la música sintetizada
    fondo(e, D, peleas, nivel);
  }

  // El centro de unos puntos [x, y, ...] y dónde suena
  function centro(puntos) {
    const n = puntos.length || 1;
    return lugar(puntos.reduce((s, p) => s + p[0], 0) / n, puntos.reduce((s, p) => s + p[1], 0) / n);
  }

  // Los bucles de la batalla: marcha (tropas que andan), refriega (peleas) y griterío (intensidad)
  function fondo(e, D, peleas, nivel) {
    if (!M.activas) return;
    const b = M.bucles, segundos = previo ? (e.paso - previo.paso) / D.pasos_por_segundo : 0;
    if (segundos > 0) {
      const andan = e.unidades.filter((u) => !u.fuera && previo.sitios.has(u.id)
        && Math.hypot(u.pos[0] - previo.sitios.get(u.id)[0], u.pos[1] - previo.sitios.get(u.id)[1]) / segundos > b.marcha.anda);
      const donde = centro(andan.map((u) => u.pos));
      bucles.poner("batalla.marcha", b.marcha.efecto, Math.min(1, Math.pow(andan.length / b.marcha.llenas, b.marcha.exp)) * donde.vol, donde.pan);
    }
    if (segundos > 0 || !previo) previo = { paso: e.paso, sitios: new Map(e.unidades.map((u) => [u.id, u.pos])) };
    const donde = centro(peleas);
    bucles.poner("batalla.pelea", b.pelea.efecto, Math.min(1, Math.pow(peleas.length / b.pelea.llenas, b.pelea.exp)) * donde.vol, donde.pan);
    bucles.poner("batalla.griterio", b.griterio.efecto, entre((nivel - b.griterio.desde) / (1 - b.griterio.desde), 0, 1));
    for (const [clave, vol] of Object.entries(ambiente)) bucles.poner(`ambiente.${clave}`, b.ambiente[clave].efecto, vol);
  }

  // El ambiente de un mapa: cuánto suena cada cosa según la parte de sus celdas que es de sus terrenos
  let ambiente = {};
  function ambientar(D, celdas) {
    const cuenta = new Float64Array(D.mapa.terrenos.length);
    for (let i = 0; i < celdas.length; i++) cuenta[celdas[i]] += 1;
    const parte = (nombres) => nombres.reduce((s, n) => s + (cuenta[D.mapa.terrenos.indexOf(n)] || 0), 0) / (celdas.length || 1);
    ambiente = Object.fromEntries(Object.entries(M.bucles.ambiente).map(([clave, a]) => {
      const p = a.terrenos ? parte(a.terrenos) : 0;
      return [clave, a.fijo ?? (p > 0 ? entre(p / a.llena, a.minimo, 1) : 0)];
    }));
    apuntar("ambiente", ambiente);
  }

  function callarBatalla(todo) {
    previo = null;
    if (Sonido.motor()) bucles.callar(todo ? "" : "batalla.");
  }

  bus.once(E.PORTADA, () => banco.precargar());
  bus.on(E.PORTADA, () => { callarBatalla(true); musica.poner("portada"); });
  bus.on(E.INICIO, (D, celdas) => { callarBatalla(true); calor = 0; acabada = false; ambientar(D, celdas); musica.poner("batalla"); });
  bus.on(E.ESTADO, (e) => estado(e, partida.D));
  bus.on(E.PAUSA, (valor) => { if (valor) callarBatalla(false); });
  bus.on(E.RESPUESTA, (m) => tocar(c.ordenes[m.hecho ? "dada" : "rechazada"]));
  bus.on(E.FIN, (fin) => {
    acabada = true;
    callarBatalla(false);
    const nombre = c.musica.finales[fin.resultado];
    if (musica.acabar() && grabado(nombre)) setTimeout(() => tocar(nombre), c.musica.final_en * 1000);
    else Sonido.final(fin.resultado);
  });

  const t = cfg.textos.botones;
  $("b-sonido").onclick = () => Sonido.ajustar({ activo: !Sonido.ajustes().activo });
  $("b-volumen").onclick = () => { $("volumen").hidden = !$("volumen").hidden; };
  $("v-musica").oninput = (e) => Sonido.ajustar({ musica: e.target.value / 100 });
  $("v-efectos").oninput = (e) => Sonido.ajustar({ efectos: e.target.value / 100 });
  $("v-efectos").onchange = () => tocar(c.ordenes.dada);        // para oír cómo queda
  Sonido.alCambiar((a) => {
    $("b-sonido").textContent = a.activo ? t.sonido_si : t.sonido_no;
    $("b-sonido").classList.toggle("activo", !a.activo);
    $("v-musica").value = a.musica * 100;
    $("v-efectos").value = a.efectos * 100;
    musica.intentar();
  });
  addEventListener("pointerdown", (e) => { if (!$("sonido").contains(e.target)) $("volumen").hidden = true; }, true);

  // Para las pruebas: qué se ha pedido, qué ha sonado grabado y qué sintetizado
  return {
    tocar, banco, bucles, musica,
    registrar: (valor) => { registrando = valor; registro.length = 0; return registro; },
    registro: () => registro,
  };
}
