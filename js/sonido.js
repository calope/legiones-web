// Sonido de Legiones: música y efectos sintetizados con Web Audio (ni ficheros ni bibliotecas).
// Todas las cifras (volúmenes, esperas, tempos, escalas, frecuencias y qué suena con cada suceso)
// llegan del bloque `sonido:` de config/mando.yaml; aquí solo está la manera de hacerlo sonar.
//
//   Motor    un contexto de audio (el de verdad o uno OfflineAudioContext) con sus canales, las
//            capas de cada sonido y la música, que se programa compás a compás por delante.
//   Sonido   lo que usa la página: desbloqueo con el primer toque, ajustes guardados, sucesos de
//            la batalla con su sitio (pan y volumen según la cámara) y `grabar` para las pruebas.
"use strict";

const Sonido = (() => {
  const CLAVE = "legiones.sonido";
  const ONDAS = { seno: "sine", sierra: "sawtooth", cuadrada: "square", triangulo: "triangle" };
  const FILTROS = { bajo: "lowpass", alto: "highpass", banda: "bandpass" };
  const SILENCIO = 0.0001;
  const COLA = 0.03;            // lo que tarda una capa en callar del todo tras su duración
  const entre = (v, a, b) => Math.max(a, Math.min(b, v));
  const par = (v) => (Array.isArray(v) ? v : [v, v]);

  // Azar con semilla (xorshift): la música y las pruebas salen siempre igual
  function azarDe(semilla) {
    let s = (semilla >>> 0) || 1;
    return () => {
      s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0;
      return s / 4294967296;
    };
  }

  // Cuánto dura un sonido entero (para contar las voces que suenan a la vez)
  function largo(capas) {
    return Math.max(...capas.map((c) => (c.en || 0) + (c.repite ? c.repite[1] : 0)
      + (c.notas ? Math.max(...c.notas.map(([en, , dur]) => en + dur)) : c.dur || 0))) + COLA;
  }

  class Motor {
    constructor(ctx, c, volumen) {
      this.ctx = ctx;
      this.c = c;
      this.azar = azarDe(c.musica.semilla);
      // Limitador: una curva fija (recta hasta la rodilla y luego se dobla sin pasar del techo).
      // Sin compresor: el de Web Audio sube por su cuenta lo flojo y cada navegador lo hace a su modo.
      const l = c.limitador, n0 = 4097, curva = new Float32Array(n0), limitador = ctx.createWaveShaper();
      const entrada = ctx.createGain();
      for (let i = 0; i < n0; i++) {
        const x = ((i / (n0 - 1)) * 2 - 1) * l.margen, a = Math.abs(x);
        curva[i] = Math.sign(x) * (a <= l.rodilla ? a : l.rodilla + (l.techo - l.rodilla) * Math.tanh((a - l.rodilla) / (l.techo - l.rodilla)));
      }
      limitador.curve = curva;
      limitador.oversample = "2x";
      entrada.gain.value = 1 / l.margen;
      this.salida = ctx.createGain();
      this.salida.connect(entrada).connect(limitador).connect(ctx.destination);
      this.canales = { musica: ctx.createGain(), efectos: ctx.createGain() };
      Object.values(this.canales).forEach((g) => g.connect(this.salida));
      this.volumen(volumen, true);
      const n = Math.floor(ctx.sampleRate * 2), ruido = ctx.createBuffer(1, n, ctx.sampleRate);
      const datos = ruido.getChannelData(0);
      for (let i = 0; i < n; i++) datos[i] = this.azar() * 2 - 1;
      this.ruido = ruido;
      this.sonando = [];          // cuándo acaba cada sonido en marcha
      this.ultimo = {};           // nombre -> cuándo sonó la última vez
      this.largos = {};
      this.mus = null;            // la música en marcha
      this.nivel = 0;             // intensidad de la batalla, de 0 a 1
    }

    volumen(v, activo) {
      const g = this.c.ganancia, t = this.ctx.currentTime;
      this.salida.gain.setTargetAtTime(activo ? g.general : 0, t, 0.03);
      this.canales.musica.gain.setTargetAtTime(g.musica * v.musica, t, 0.03);
      this.canales.efectos.gain.setTargetAtTime(g.efectos * v.efectos, t, 0.03);
    }

    // Una capa: onda -> filtro -> envolvente (-> trémolo) -> destino. `tono` multiplica la
    // frecuencia (en los timbres es la nota) y `afina` la del filtro; `nota` es la duración que
    // manda la música.
    capa(c, t, destino, tono, vol, afina = 1, nota = 0) {
      if (c.notas) {
        c.notas.forEach(([en, frec, dur]) => this.capa({ ...c, notas: null, en: (c.en || 0) + en, frec, dur }, t, destino, tono, vol, afina));
        return;
      }
      if (c.repite) {
        for (let k = 0; k < c.repite[0]; k++) {
          const baile = 1 + (this.azar() - 0.5) * (c.baile || 0);
          this.capa({ ...c, repite: null, en: (c.en || 0) + this.azar() * c.repite[1] }, t, destino, tono * baile,
            vol * (0.55 + 0.45 * this.azar()), afina * baile);
        }
        return;
      }
      const ctx = this.ctx, dur = nota ? nota * (c.largo || 1) : c.dur;
      const t0 = t + (c.en || 0), t1 = t0 + dur, parar = t1 + COLA;
      let fuente;
      if (c.onda === "ruido") {
        fuente = ctx.createBufferSource();
        fuente.buffer = this.ruido;
        fuente.loop = true;
      } else {
        const [f0, f1] = par(c.frec ?? 1);
        fuente = ctx.createOscillator();
        fuente.type = ONDAS[c.onda];
        fuente.frequency.setValueAtTime(f0 * tono, t0);
        if (f1 !== f0) fuente.frequency.exponentialRampToValueAtTime(f1 * tono, t1);
        if (c.vibrato) {
          const lfo = ctx.createOscillator(), hondo = ctx.createGain();
          lfo.frequency.value = c.vibrato[0];
          hondo.gain.value = c.vibrato[1];
          lfo.connect(hondo).connect(fuente.detune);
          lfo.start(t0); lfo.stop(parar);
        }
      }
      let nodo = fuente;
      if (c.formantes) {          // una voz: varias bandas en paralelo, como la boca en «a» o en «o»
        const suma = ctx.createGain();
        for (const [frec, q, peso] of c.formantes) {
          const banda = ctx.createBiquadFilter(), g = ctx.createGain();
          banda.type = "bandpass";
          banda.frequency.value = frec * afina;
          banda.Q.value = q;
          g.gain.value = peso;
          fuente.connect(banda).connect(g).connect(suma);
        }
        nodo = suma;
      }
      if (c.filtro) {
        const [tipo, f0, f1, q] = c.filtro, filtro = ctx.createBiquadFilter();
        filtro.type = FILTROS[tipo];
        filtro.Q.value = q;
        filtro.frequency.setValueAtTime(f0 * afina, t0);
        if (f1 !== f0) filtro.frequency.exponentialRampToValueAtTime(f1 * afina, t1);
        nodo = nodo.connect(filtro);
      }
      const env = ctx.createGain(), v = Math.max(SILENCIO, c.vol * vol), ataque = Math.min(c.ataque ?? 0.004, dur / 2);
      env.gain.value = 0;         // callada desde ya: si no, la primera muestra del ruido se cuela a todo volumen
      env.gain.setValueAtTime(0, t0);
      env.gain.linearRampToValueAtTime(v, t0 + ataque);
      if (c.suelta === undefined) {
        env.gain.exponentialRampToValueAtTime(v * 0.002, t1);          // golpe: cae sola
      } else {
        env.gain.setValueAtTime(v, t1 - Math.min(c.suelta, dur - ataque));
      }
      env.gain.linearRampToValueAtTime(0, c.suelta === undefined ? parar : t1);
      nodo = nodo.connect(env);
      if (c.tremolo) {
        const [hz, hondura] = c.tremolo, temblor = ctx.createGain(), lfo = ctx.createOscillator(), hondo = ctx.createGain();
        temblor.gain.value = 1 - hondura / 2;
        lfo.frequency.value = hz;
        hondo.gain.value = hondura / 2;
        lfo.connect(hondo).connect(temblor.gain);
        lfo.start(t0); lfo.stop(parar);
        nodo = nodo.connect(temblor);
      }
      nodo.connect(destino);
      if (c.onda === "ruido") fuente.start(t0, this.azar() * 1.5); else fuente.start(t0);
      fuente.stop(parar);
    }

    // Un sonido entero en `t`, sin topes (la música y los finales)
    sonar(nombre, t, destino, vol = 1, pan = 0) {
      const s = this.c.sonidos[nombre], ctx = this.ctx;
      if (pan && ctx.createStereoPanner) {
        const lado = ctx.createStereoPanner();
        lado.pan.value = pan;
        lado.connect(destino);
        destino = lado;
      }
      const tono = 1 + (this.azar() * 2 - 1) * (s.azar || 0);
      const estira = 1 + (this.azar() * 2 - 1) * (s.estira || 0);          // más corto o más largo cada vez
      s.capas.forEach((c) => this.capa(estira === 1 || c.notas ? c : { ...c, en: (c.en || 0) * estira, dur: c.dur * estira },
        t, destino, tono, s.vol * vol, tono));
    }

    // Un efecto: respeta la espera de su tipo y el tope de sonidos a la vez de su prioridad
    tocar(nombre, { pan = 0, vol = 1, retraso = 0, t = null } = {}) {
      const s = this.c.sonidos[nombre];
      if (!s) return false;
      const cuando = Math.max(t ?? 0, this.ctx.currentTime) + retraso;
      if (Math.abs(cuando - (this.ultimo[nombre] ?? -1e9)) < (s.espera || 0)) return false;
      this.sonando = this.sonando.filter((fin) => fin > cuando);
      if (this.sonando.length >= this.c.voces_max[s.prioridad || 0]) return false;
      this.ultimo[nombre] = cuando;
      this.sonando.push(cuando + (this.largos[nombre] ??= largo(s.capas)));
      this.sonar(nombre, cuando, this.canales.efectos, vol, pan);
      return true;
    }

    // ---- música ---------------------------------------------------------------------------
    // Cambia de pieza (o la calla con null) con un fundido; cada pieza tiene su propio canal
    ponerMusica(nombre, t = null) {
      if ((this.mus ? this.mus.nombre : null) === nombre) return;
      const m = this.c.musica, cuando = Math.max(t ?? 0, this.ctx.currentTime);
      if (this.mus) {
        const g = this.mus.canal.gain;
        g.cancelScheduledValues(cuando);
        g.setTargetAtTime(0, cuando, m.cambio / 4);
      }
      this.mus = null;
      if (!nombre) return;
      const canal = this.ctx.createGain();
      canal.gain.value = 0;
      canal.gain.setValueAtTime(0, cuando);
      canal.gain.setTargetAtTime(1, cuando, m.cambio / 4);
      canal.connect(this.canales.musica);
      this.mus = { nombre, d: m.estados[nombre], canal, paso: 0, t: cuando + 0.05, patron: "", libre: 1, frases: 0, nv: null, grado: 0, crece: null };
    }

    final(resultado, t = null) {
      const m = this.c.musica, cuando = Math.max(t ?? 0, this.ctx.currentTime);
      this.ponerMusica(null, cuando);
      this.sonar(m.finales[resultado], cuando + m.final_en, this.canales.musica);
    }

    // Programa la música hasta `hasta` (segundos del contexto)
    avanzar(hasta) {
      const m = this.mus;
      if (!m) return;
      const dp = 240 / m.d.tempo / m.d.pasos;             // un compás son cuatro negras
      if (m.t < this.ctx.currentTime - 1) m.t = this.ctx.currentTime;      // tras una parada larga, no recupera
      for (; m.t < hasta; m.t += dp, m.paso += 1) this.paso(m, dp);
    }

    frecuencia(d, grado, octava) {
      const escala = this.c.musica.escalas[d.escala], n = escala.length;
      const semitonos = escala[((grado % n) + n) % n] + 12 * (Math.floor(grado / n) + octava);
      return this.c.musica.raiz * Math.pow(2, semitonos / 12);
    }

    timbre(nombre, t, destino, frec, dur, vol) {
      this.c.timbres[nombre].forEach((c) => this.capa(c, t, destino, frec, vol, 1, dur));
    }

    elegir(lista) {
      return lista[Math.floor(this.azar() * lista.length)];
    }

    paso(m, dp) {
      const d = m.d, mu = this.c.musica, k = m.paso % d.pasos, compas = Math.floor(m.paso / d.pasos);
      if (k === 0) {
        m.nv = d.niveles.filter((n) => n.desde <= this.nivel).pop() || d.niveles[0];
        m.patron = this.elegir(m.nv.tambor);
        const cr = d.crescendo;                           // cada tantos compases, un redoble que crece
        m.crece = cr && (compas + 1) % cr.cada === 0 ? cr : null;
        if (m.crece) m.patron = this.elegir(cr.patrones);
        const b = d.bordon;
        if (compas % b.compases === 0) {                  // cambia el acorde: bordón y, si hay, coro
          m.grado = b.grados[(compas / b.compases) % b.grados.length];
          const dura = b.compases * d.pasos * dp + b.solape;
          this.timbre(b.timbre, m.t, m.canal, this.frecuencia(d, m.grado, b.octava), dura, b.vol);
          const co = d.coro;
          if (co) co.acorde.forEach((g) => this.timbre(co.timbre, m.t, m.canal, this.frecuencia(d, m.grado + g, co.octava), dura, co.vol));
        }
        if (compas >= m.libre && this.azar() < m.nv.melodia) this.frase(m, dp, compas);
      }
      const os = d.ostinato;                              // cuerdas graves que repiten su figura sobre el acorde
      if (os && k % os.cada === 0) {
        const g = os.grados[(k / os.cada) % os.grados.length];
        if (g !== null) {
          this.timbre(os.timbre, m.t, m.canal, this.frecuencia(d, m.grado + g, os.octava), os.cada * dp * os.largo,
            os.vol * (k % (os.cada * os.acento[0]) === 0 ? os.acento[1] : 1));
        }
      }
      const golpe = mu.golpes[m.patron[k]];
      if (!golpe) return;
      const crece = m.crece ? m.crece.de + ((m.crece.a - m.crece.de) * k) / d.pasos : 1;
      const vol = d.tambor_vol * crece * (1 + (d.tambor_sube || 0) * this.nivel) * (1 - mu.humano.vol * this.azar());
      this.sonar(golpe, m.t + mu.humano.tiempo * this.azar(), m.canal, vol);
    }

    // Una frase de la melodía: un motivo, transportado, con el timbre que toque; luego calla
    frase(m, dp, compas) {
      const me = m.d.melodia, motivo = this.elegir(me.motivos), sube = this.elegir(me.transportes) + (me.sigue_acorde ? m.grado : 0);
      const voz = me.timbres[m.frases % me.timbres.length];
      let en = 0;
      for (const [grado, pasos] of motivo) {
        if (grado !== null) this.timbre(voz, m.t + en * dp, m.canal, this.frecuencia(m.d, grado + sube, me.octava), pasos * dp, me.vol);
        en += pasos;
      }
      const [a, b] = me.descanso;
      m.libre = compas + Math.ceil(en / m.d.pasos) + a + Math.floor(this.azar() * (b - a + 1));
      m.frases += 1;
    }
  }

  // ---- lo que usa la página ----------------------------------------------------------------
  let cfg = null, motor = null, reloj = null;
  let ajustes = null;             // {activo, musica, efectos}
  let pieza = null;               // la música pedida (suena cuando haya motor)
  let oyente = () => ({ x: 0, y: 0, z: 1, ancho: 2, alto: 2 });
  let calor = 0, antes = 0, golpe = 0;
  let gritos = [], callados = []; // cuándo gritó alguien al caer y cuándo cayó alguien sin grito
  const alCambiar = [];
  const registro = [];            // con `registrar(true)`: [segundo, acción, ...] de todo lo pedido
  let registrando = false;

  const ahora = () => performance.now() / 1000;
  const apuntar = (...cosas) => { if (registrando) registro.push([ahora(), ...cosas]); };

  function leerAjustes() {
    const base = { activo: cfg.activo, ...cfg.volumen };
    try {
      const g = JSON.parse(localStorage.getItem(CLAVE) || "{}");
      return { activo: typeof g.activo === "boolean" ? g.activo : base.activo,
        musica: Number.isFinite(g.musica) ? entre(g.musica, 0, 1) : base.musica,
        efectos: Number.isFinite(g.efectos) ? entre(g.efectos, 0, 1) : base.efectos };
    } catch (error) {
      return base;                // modo privado o sin permiso: valen los de partida
    }
  }

  function configurar(c, quienOye) {
    if (quienOye) oyente = quienOye;
    if (cfg) return;
    cfg = c;
    ajustes = leerAjustes();
    alCambiar.forEach((f) => f(ajustes));
  }

  function ajustar(cambios) {
    if (!cfg) return;
    Object.assign(ajustes, cambios);
    try { localStorage.setItem(CLAVE, JSON.stringify(ajustes)); } catch (error) { /* queda en memoria */ }
    if (ajustes.activo) desbloquear();         // encender es un gesto: si aún no había audio, nace aquí
    if (motor) {
      motor.volumen(ajustes, ajustes.activo);
      despertar();
    }
    alCambiar.forEach((f) => f(ajustes));
  }

  // Un solo AudioContext, que nace (y se reanuda) dentro de un gesto del usuario: iOS lo exige
  function desbloquear() {
    if (!cfg || !ajustes.activo) return;
    if (!motor) {
      const Contexto = window.AudioContext || window.webkitAudioContext;
      if (!Contexto) return;
      try { if (cfg.sesion && navigator.audioSession) navigator.audioSession.type = cfg.sesion; } catch (error) { /* sin esa API */ }
      motor = new Motor(new Contexto(), cfg, ajustes);
      motor.volumen(ajustes, true);
      const mudo = motor.ctx.createBufferSource();       // un primer búfer vacío acaba de abrir el audio en iOS
      mudo.buffer = motor.ctx.createBuffer(1, 1, motor.ctx.sampleRate);
      mudo.connect(motor.ctx.destination);
      mudo.start();
      motor.ctx.onstatechange = () => alCambiar.forEach((f) => f(ajustes));
      reloj = setInterval(latir, cfg.musica.cada_ms);
    }
    despertar();
    if (pieza) motor.ponerMusica(pieza);
  }

  function despertar() {
    if (!motor) return;
    const ctx = motor.ctx;
    if (ajustes.activo && !document.hidden && ctx.state !== "running") ctx.resume().catch(() => {});
    if ((!ajustes.activo || document.hidden) && ctx.state === "running") ctx.suspend().catch(() => {});
  }

  function latir() {
    if (motor && motor.ctx.state === "running") motor.avanzar(motor.ctx.currentTime + cfg.musica.adelanto);
  }

  ["touchend", "pointerup", "click", "keydown"].forEach((gesto) => addEventListener(gesto, desbloquear, true));
  document.addEventListener("visibilitychange", despertar);

  function musica(nombre) {
    pieza = nombre;
    calor = 0;
    apuntar("musica", nombre);
    if (motor) {
      motor.nivel = 0;
      motor.ponerMusica(nombre);
    }
  }

  function final(resultado) {
    pieza = null;
    apuntar("final", resultado);
    if (motor) motor.final(resultado);
  }

  // Dónde suena algo que pasa en (x, y) del campo: a un lado según la pantalla y más bajo de lejos
  function lugar(x, y) {
    const o = oyente(), e = cfg.espacio;
    const dx = ((x - o.x) * o.z) / (o.ancho / 2), dy = ((y - o.y) * o.z) / (o.alto / 2);
    const fuera = Math.max(0, Math.hypot(dx, dy) - 1);
    const vol = entre(Math.pow(o.z / e.zoom_ref, e.zoom_exp), e.vol_min, 1) / (1 + fuera * e.fuera);
    return { pan: entre(dx, -1, 1) * e.pan_max, vol };
  }

  // Un efecto por su nombre; con `donde` = [x, y] suena en su sitio
  function tocar(nombre, donde = null, vol = 1, retraso = 0) {
    if (!cfg || !nombre) return;
    const sitio = donde ? lugar(donde[0], donde[1]) : { pan: 0, vol: 1 };
    const como = { pan: sitio.pan, vol: sitio.vol * vol, retraso };
    apuntar("tocar", nombre, como);
    if (motor && ajustes.activo && motor.ctx.state === "running") motor.tocar(nombre, como);
  }

  const orden = (hecha) => cfg && tocar(cfg.ordenes[hecha ? "dada" : "rechazada"]);
  const segun = (cosa, clave) => (cosa && typeof cosa === "object" ? cosa[clave] || cosa.otro : cosa);

  // Lo que trae cada estado de la batalla: sucesos, salvas, impactos, bajas y peleas en marcha
  function estado(e, datos) {
    if (!cfg) return;
    const c = cfg, it = c.intensidad, t = ahora(), dt = Math.min(1, t - antes);
    antes = t;
    const sitios = new Map(e.unidades.map((u) => [u.id, u.pos]));
    calor *= Math.exp(-dt / it.decae);
    for (const [tipo, uid] of e.sucesos || []) {
      tocar(segun(c.sucesos[tipo], datos.unidades[uid].bando), sitios.get(uid));
      calor += it.sucesos[tipo] || 0;
    }
    for (const [clase, x, y, n] of e.salvas || []) {
      tocar(c.lanzamientos[datos.clases[clase]], [x, y], Math.min(1, Math.sqrt(n / c.salva_llena)));
      calor += it.salva;
    }
    for (const [x, y, resultado, clase] of e.chispas || []) {
      tocar(segun(c.impactos[resultado], datos.clases[clase]), [x, y], 1, Math.random() * c.impactos_reparto);
    }
    // Bajas: cada una grita (según su bando) y cae con sus armas, pero solo unas pocas por
    // ventana; si caen más, las demás se funden en un rumor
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
      const voces = segun(bj.gritos, datos.unidades[uid].bando), en = Math.random() * bj.reparto;
      tocar(voces[Math.floor(Math.random() * voces.length)], [x, y], 1, en);
      tocar(bj.caida, [x, y], 1, en + bj.caida_en[0] + Math.random() * (bj.caida_en[1] - bj.caida_en[0]));
    }
    callados = callados.filter((g) => g > t - bj.ventana);
    if (ultima && callados.length >= bj.rumor_desde) tocar(bj.rumor, ultima, Math.min(1, callados.length / bj.rumor_lleno));
    const peleas = e.peleas || [], cu = c.cuerpo;
    if (peleas.length && t >= golpe) {
      const [x, y] = peleas[Math.floor(Math.random() * peleas.length)];
      tocar(cu.sonidos[Math.floor(Math.random() * cu.sonidos.length)], [x, y]);
      golpe = t + Math.max(cu.minimo, (cu.cada / Math.pow(peleas.length, cu.exp)) * (1 + (Math.random() - 0.5) * cu.baile));
    }
    const nivel = entre(calor + it.pelea * Math.min(peleas.length, it.peleas_max), 0, 1);
    calor = Math.min(calor, 1);
    if (motor) motor.nivel = nivel;
    if (registrando && Math.abs(nivel - (registro.nivel ?? -1)) > 0.02) {
      registro.nivel = nivel;
      apuntar("nivel", nivel);
    }
  }

  // ---- pruebas: lo mismo, pero a un búfer (OfflineAudioContext) ------------------------------
  // `guion`: [[segundo, "musica"|"tocar"|"nivel"|"final", ...], ...]. Devuelve el pico, el valor
  // eficaz y las muestras (16 bits, dos canales intercalados, en base64).
  async function grabar(guion, segundos, hz = 44100, volumen = cfg.volumen) {
    const ctx = new OfflineAudioContext(2, Math.ceil(segundos * hz), hz);
    const m = new Motor(ctx, cfg, volumen), paso = cfg.musica.cada_ms / 1000;
    const hacer = {
      musica: (t, nombre) => m.ponerMusica(nombre, t),
      tocar: (t, nombre, como = {}) => m.tocar(nombre, { ...como, t }),
      nivel: (t, valor) => { m.nivel = valor; },
      final: (t, resultado) => m.final(resultado, t),
    };
    const pasos = [...guion].sort((a, b) => a[0] - b[0]);
    let i = 0, hechos = 0;
    for (let t = 0; t < segundos; t += paso) {
      for (; i < pasos.length && pasos[i][0] <= t; i++) {
        const [cuando, accion, ...resto] = pasos[i];
        if (hacer[accion](cuando, ...resto) !== false) hechos += 1;
      }
      m.avanzar(t + paso + cfg.musica.adelanto);
    }
    const bufer = await ctx.startRendering();
    const iz = bufer.getChannelData(0), de = bufer.getChannelData(1), pcm = new Int16Array(iz.length * 2);
    let pico = 0, suma = 0;
    for (let k = 0; k < iz.length; k++) {
      pico = Math.max(pico, Math.abs(iz[k]), Math.abs(de[k]));
      suma += iz[k] * iz[k] + de[k] * de[k];
      pcm[2 * k] = entre(iz[k], -1, 1) * 32767;
      pcm[2 * k + 1] = entre(de[k], -1, 1) * 32767;
    }
    const octetos = new Uint8Array(pcm.buffer);
    let texto = "";
    for (let k = 0; k < octetos.length; k += 32768) texto += String.fromCharCode.apply(null, octetos.subarray(k, k + 32768));
    return { hz, pico, eficaz: Math.sqrt(suma / (2 * iz.length)), hechos, pcm: btoa(texto) };
  }

  return {
    configurar, ajustar, desbloquear, musica, final, tocar, orden, estado, grabar,
    ajustes: () => ajustes, config: () => cfg, motor: () => motor,
    alCambiar: (f) => { alCambiar.push(f); if (ajustes) f(ajustes); },
    registrar: (valor) => { registrando = valor; registro.length = 0; return registro; },
    registro: () => registro,
  };
})();
