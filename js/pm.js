window.IG = window.IG || {};
/* IG.PM – Hauptthread-Hülle der physikalischen Klangsimulation (AudioWorklet "ig-pm" in js/pm-worklet.js).
   Beim Laden kein Audio-Zugriff. */
(function () {
  'use strict';
  const IG = window.IG;

  const ALL_ARTS_PLUCK = ['norm', 'legato', 'stacc', 'trem', 'mute', 'harm', 'slide', 'accent'];
  const ARTS_BOW = ['norm', 'legato', 'stacc', 'pizz', 'trem', 'mute', 'harm', 'slide', 'accent'];
  const ARTS_BRASS = ['norm', 'legato', 'stacc', 'trem', 'mute', 'slide', 'accent'];
  const ARTS_WW = ['norm', 'legato', 'stacc', 'trem', 'slide', 'accent'];
  const ARTS_PERC = ['norm', 'stacc', 'trem', 'mute', 'accent'];

  const MODELS = {
    guitar_nylon: { label: 'Konzertgitarre (Nylon)', family: 'pluck', range: [40, 83], arts: ALL_ARTS_PLUCK },
    guitar_steel: { label: 'Westerngitarre (Stahl)', family: 'pluck', range: [40, 86], arts: ALL_ARTS_PLUCK },
    guitar_electric: { label: 'E-Gitarre (clean, Pickup)', family: 'pluck', range: [40, 88], arts: ALL_ARTS_PLUCK },
    bass_upright: { label: 'Kontrabass (pizzicato)', family: 'pluck', range: [28, 67], arts: ALL_ARTS_PLUCK },
    bass_electric: { label: 'E-Bass (Finger)', family: 'pluck', range: [28, 67], arts: ALL_ARTS_PLUCK },
    harp: { label: 'Harfe', family: 'pluck', range: [24, 103], arts: ['norm', 'stacc', 'trem', 'mute', 'harm', 'accent'] },
    piano: { label: 'Flügel', family: 'pluck', range: [21, 108], arts: ['norm', 'stacc', 'mute', 'accent'] },
    violin: { label: 'Violine', family: 'bow', range: [55, 100], arts: ARTS_BOW },
    viola: { label: 'Bratsche', family: 'bow', range: [48, 88], arts: ARTS_BOW },
    cello: { label: 'Cello', family: 'bow', range: [36, 76], arts: ARTS_BOW },
    contrabass: { label: 'Kontrabass (gestrichen)', family: 'bow', range: [28, 67], arts: ARTS_BOW },
    strings_ens: { label: 'Streicher-Ensemble', family: 'bow', range: [28, 100], arts: ARTS_BOW },
    trumpet: { label: 'Trompete', family: 'wind', range: [54, 84], arts: ARTS_BRASS },
    trombone: { label: 'Posaune', family: 'wind', range: [40, 72], arts: ARTS_BRASS },
    horn: { label: 'Waldhorn', family: 'wind', range: [36, 77], arts: ARTS_BRASS },
    clarinet: { label: 'Klarinette', family: 'wind', range: [50, 91], arts: ARTS_WW },
    sax: { label: 'Saxophon (Alt)', family: 'wind', range: [49, 81], arts: ARTS_WW },
    flute: { label: 'Querflöte', family: 'wind', range: [60, 96], arts: ARTS_WW },
    timpani: { label: 'Pauke', family: 'perc', range: [38, 60], arts: ARTS_PERC },
    marimba: { label: 'Marimba', family: 'perc', range: [45, 96], arts: ARTS_PERC },
    tubular: { label: 'Röhrenglocken', family: 'perc', range: [60, 77], arts: ARTS_PERC },
    plate: { label: 'Metallplatte / Amboss', family: 'perc', range: [36, 96], arts: ARTS_PERC },
    kit: { label: 'Akustik-Schlagzeug', family: 'perc', range: [0, 5], arts: ['norm', 'trem', 'accent'] }
  };

  const ACOUSTIC_BODY = ['guitar_nylon', 'guitar_steel', 'bass_upright', 'harp', 'piano', 'violin', 'viola', 'cello', 'contrabass', 'strings_ens'];
  const STRING_PLUCK = ['guitar_nylon', 'guitar_steel', 'guitar_electric', 'bass_upright', 'bass_electric', 'harp'];
  const opt = (pairs) => pairs.map((p) => ({ value: p[0], label: p[1] }));
  const S = (id, label, group, min, max, def, unit, extra) => Object.assign({ id, label, group, type: 'range', min, max, def, step: (max - min) > 20 ? 1 : 0.01, unit: unit || '', curve: 'lin' }, extra || {});
  const SEL = (id, label, group, options, def, extra) => Object.assign({ id, label, group, type: 'select', options: opt(options), def }, extra || {});
  const TG = (id, label, group, def, extra) => Object.assign({ id, label, group, type: 'toggle', min: 0, max: 1, def, step: 1 }, extra || {});
  const PB = { families: ['pluck', 'bow'] };

  const PARAMS = [
    // Saite
    SEL('str.material', 'Saitenmaterial', 'Saite', [['nylon', 'Nylon'], ['stahl', 'Stahl'], ['darm', 'Darm'], ['umsponnen', 'Umsponnen (Metall)'], ['flatwound', 'Flatwound']], 'nylon', PB),
    S('str.stiff', 'Steifigkeit', 'Saite', 0, 1, 0.5, '', PB),
    S('str.damp', 'Dämpfung', 'Saite', 0, 1, 0.35, '', PB),
    S('str.bright', 'Brillanz', 'Saite', 0, 1, 0.5, '', PB),
    S('str.detune', 'Chor-/Polarisationsverstimmung', 'Saite', 0, 1, 0.3, '', { families: ['pluck'] }),
    // Anregung
    SEL('exc.type', 'Anschlagart', 'Anregung', [['finger', 'Finger'], ['plektrum', 'Plektrum'], ['nagel', 'Fingernagel']], 'finger', { models: STRING_PLUCK }),
    S('exc.pos', 'Anschlagposition (Steg→Mitte)', 'Anregung', 0.03, 0.5, 0.18, '', { families: ['pluck'] }),
    S('exc.hard', 'Härte (Plektrum/Finger/Hammerfilz)', 'Anregung', 0, 1, 0.5, '', { families: ['pluck'] }),
    S('exc.noise', 'Anschlaggeräusch', 'Anregung', 0, 1, 0.3, '', { families: ['pluck'] }),
    // Klavier
    S('pno.pedal', 'Haltepedal', 'Klavier', 0, 1, 0, '', { models: ['piano'] }),
    TG('pno.unacorda', 'Una corda', 'Klavier', 0, { models: ['piano'] }),
    S('pno.hammer', 'Hammermasse', 'Klavier', 0, 1, 0.5, '', { models: ['piano'] }),
    // Tonabnehmer
    S('pu.pos', 'Pickup-Position (Steg→Hals)', 'Tonabnehmer', 0.04, 0.35, 0.12, '', { models: ['guitar_electric', 'bass_electric'] }),
    SEL('pu.type', 'Pickup-Typ', 'Tonabnehmer', [['single', 'Single-Coil'], ['humbucker', 'Humbucker']], 'single', { models: ['guitar_electric', 'bass_electric'] }),
    S('pu.tone', 'Pickup-Resonanz', 'Tonabnehmer', 0, 1, 0.5, '', { models: ['guitar_electric', 'bass_electric'] }),
    // Spieltechnik
    S('tech.mute', 'Palm-Mute-Stärke', 'Spieltechnik', 0, 1, 0.6, '', { families: ['pluck'] }),
    S('tech.slide', 'Slide-/Glissando-Zeit', 'Spieltechnik', 10, 600, 120, 'ms', { families: ['pluck', 'bow', 'wind'] }),
    S('tech.trem', 'Tremolo-/Wirbel-Rate', 'Spieltechnik', 4, 24, 11, 'Hz'),
    // Bogen
    S('bow.force', 'Bogendruck', 'Bogen', 0, 1, 0.5, '', { families: ['bow'] }),
    S('bow.speed', 'Bogengeschwindigkeit', 'Bogen', 0, 1, 0.5, '', { families: ['bow'] }),
    S('bow.pos', 'Bogenposition (Abstand Steg)', 'Bogen', 0.03, 0.3, 0.11, '', { families: ['bow'] }),
    S('bow.noise', 'Bogenrauschen (Kolophonium)', 'Bogen', 0, 1, 0.3, '', { families: ['bow'] }),
    S('bow.attack', 'Anstrich', 'Bogen', 5, 600, 80, 'ms', { families: ['bow'] }),
    S('bow.release', 'Absetzen', 'Bogen', 20, 1500, 200, 'ms', { families: ['bow'] }),
    // Vibrato
    S('vib.depth', 'Vibrato-Tiefe', 'Vibrato', 0, 1, 0.4, '', { families: ['bow', 'wind'] }),
    S('vib.rate', 'Vibrato-Rate', 'Vibrato', 3, 8, 5.5, 'Hz', { families: ['bow', 'wind'] }),
    S('vib.delay', 'Vibrato-Einsatz', 'Vibrato', 0, 1500, 350, 'ms', { families: ['bow', 'wind'] }),
    // Ensemble
    S('ens.players', 'Spieleranzahl', 'Ensemble', 2, 6, 4, '', { models: ['strings_ens'], step: 1 }),
    S('ens.detune', 'Verstimmung', 'Ensemble', 0, 1, 0.4, '', { models: ['strings_ens'] }),
    S('ens.time', 'Zeitversatz', 'Ensemble', 0, 80, 30, 'ms', { models: ['strings_ens'] }),
    S('ens.width', 'Breite', 'Ensemble', 0, 1, 0.8, '', { models: ['strings_ens'] }),
    // Blasen
    S('wind.pressure', 'Blasdruck', 'Blasen', 0, 1, 0.6, '', { families: ['wind'] }),
    S('wind.emb', 'Ansatz (Lippe/Blatt/Jet)', 'Blasen', 0, 1, 0.5, '', { families: ['wind'] }),
    S('wind.noise', 'Atemrauschen', 'Blasen', 0, 1, 0.25, '', { families: ['wind'] }),
    S('wind.tongue', 'Zungenstoß', 'Blasen', 0, 1, 0.5, '', { families: ['wind'] }),
    S('wind.attack', 'Anblaszeit', 'Blasen', 5, 400, 40, 'ms', { families: ['wind'] }),
    S('wind.release', 'Abklingzeit', 'Blasen', 10, 800, 90, 'ms', { families: ['wind'] }),
    // Rohr / Trichter
    S('bore.loss', 'Rohrverluste', 'Rohr/Trichter', 0, 1, 0.4, '', { families: ['wind'] }),
    S('bore.bell', 'Schalltrichter/Abstrahlung', 'Rohr/Trichter', 0, 1, 0.5, '', { families: ['wind'] }),
    SEL('brass.mute', 'Dämpfer (Spielweise „mute“)', 'Rohr/Trichter', [['straight', 'Straight'], ['cup', 'Cup'], ['harmon', 'Harmon (Wah)']], 'straight', { models: ['trumpet', 'trombone', 'horn'] }),
    // Korpus
    SEL('body.wood', 'Holz', 'Korpus', [['fichte', 'Fichte'], ['zeder', 'Zeder'], ['ahorn', 'Ahorn'], ['laminat', 'Laminat']], 'fichte', { models: ACOUSTIC_BODY }),
    S('body.size', 'Korpusgröße', 'Korpus', 0, 1, 0.5, '', { models: ACOUSTIC_BODY }),
    S('body.res', 'Korpusresonanz', 'Korpus', 0, 1, 0.5, '', { models: ACOUSTIC_BODY }),
    S('body.mix', 'Korpusanteil', 'Korpus', 0, 1, 0.7, '', { models: ACOUSTIC_BODY }),
    S('sym.amount', 'Mitschwingen (Sympathiesaiten)', 'Korpus', 0, 1, 0.3, '', PB),
    // Schlagwerk
    S('perc.hard', 'Schlägelhärte', 'Schlagwerk', 0, 1, 0.5, '', { families: ['perc'] }),
    S('perc.pos', 'Anschlagposition (Mitte→Rand)', 'Schlagwerk', 0, 1, 0.5, '', { families: ['perc'] }),
    S('perc.decay', 'Ausklingzeit', 'Schlagwerk', 0, 1, 0.5, '', { families: ['perc'] }),
    SEL('perc.material', 'Material', 'Schlagwerk', [['holz', 'Palisander'], ['synth', 'Kunststoff'], ['stahl', 'Stahl'], ['messing', 'Messing'], ['bronze', 'Bronze'], ['amboss', 'Amboss']], 'stahl', { models: ['marimba', 'tubular', 'plate'] }),
    S('perc.tension', 'Fellspannung / Tonhöhenabfall', 'Schlagwerk', 0, 1, 0.5, '', { models: ['timpani', 'kit'] }),
    S('perc.reso', 'Resonatorrohr', 'Schlagwerk', 0, 1, 0.6, '', { models: ['marimba'] }),
    S('perc.snare', 'Snare-Teppich', 'Schlagwerk', 0, 1, 0.7, '', { models: ['kit'] }),
    S('perc.noise', 'Becken-Rauschanteil', 'Schlagwerk', 0, 1, 0.5, '', { models: ['kit'] }),
    S('kit.tune', 'Kit-Stimmung', 'Schlagzeug', -12, 12, 0, 'st', { models: ['kit'], step: 0.1 }),
    S('kit.kick', 'Pegel Kick', 'Schlagzeug', 0, 1, 0.8, '', { models: ['kit'] }),
    S('kit.snare', 'Pegel Snare', 'Schlagzeug', 0, 1, 0.8, '', { models: ['kit'] }),
    S('kit.hat', 'Pegel Hi-Hat', 'Schlagzeug', 0, 1, 0.7, '', { models: ['kit'] }),
    S('kit.tom', 'Pegel Tom', 'Schlagzeug', 0, 1, 0.8, '', { models: ['kit'] }),
    S('kit.perc', 'Pegel Holzblock', 'Schlagzeug', 0, 1, 0.7, '', { models: ['kit'] }),
    // Mikrofon / Raum / Stereo
    S('mic.dist', 'Mikrofonabstand', 'Mikrofon', 0, 1, 0.3),
    S('mic.pos', 'Mikrofonposition (Achse)', 'Mikrofon', 0, 1, 0.5),
    S('room.size', 'Raumgröße', 'Raum', 0, 1, 0.4),
    S('room.mix', 'Raumanteil', 'Raum', 0, 1, 0.25),
    S('room.damp', 'Wanddämpfung', 'Raum', 0, 1, 0.5),
    S('st.pan', 'Stereo-Platz', 'Stereo', -1, 1, 0),
    S('st.width', 'Stereobreite', 'Stereo', 0, 1, 0.6),
    // Humanize / Ausgang
    S('hum.amount', 'Humanize (Streuung je Anschlag)', 'Humanize', 0, 1, 0.3),
    S('tune.fine', 'Feinstimmung', 'Humanize', -50, 50, 0, 'cent'),
    S('out.level', 'Pegel', 'Ausgang', -24, 12, 0, 'dB', { step: 0.5 }),
    S('voices', 'Stimmenlimit', 'Ausgang', 1, 24, 10, '', { step: 1 })
  ];

  // Modell-Voreinstellungen (Abweichungen vom Schema-Default)
  const MODEL_DEF = {
    guitar_nylon: { 'str.material': 'nylon', 'str.stiff': 0.4, 'exc.type': 'finger', 'exc.pos': 0.16, 'exc.hard': 0.45, 'str.bright': 0.45, 'body.wood': 'zeder', 'mic.dist': 0.25 },
    guitar_steel: { 'str.material': 'stahl', 'exc.type': 'plektrum', 'exc.pos': 0.13, 'exc.hard': 0.55, 'str.bright': 0.55, 'body.wood': 'fichte', 'body.size': 0.6 },
    guitar_electric: { 'str.material': 'stahl', 'exc.type': 'plektrum', 'exc.pos': 0.12, 'exc.hard': 0.6, 'str.damp': 0.3, 'sym.amount': 0.15, 'mic.dist': 0.1, 'room.mix': 0.1 },
    bass_upright: { 'str.material': 'darm', 'str.stiff': 0.5, 'exc.type': 'finger', 'exc.pos': 0.22, 'exc.hard': 0.3, 'str.bright': 0.4, 'body.size': 0.7, 'body.mix': 0.75 },
    bass_electric: { 'str.material': 'umsponnen', 'exc.type': 'finger', 'exc.pos': 0.15, 'exc.hard': 0.4, 'pu.pos': 0.14, 'pu.type': 'single', 'pu.tone': 0.4, 'sym.amount': 0.1, 'mic.dist': 0.1, 'room.mix': 0.08 },
    harp: { 'str.material': 'darm', 'exc.type': 'finger', 'exc.pos': 0.4, 'exc.hard': 0.35, 'str.damp': 0.3, 'sym.amount': 0.4, 'room.mix': 0.3 },
    piano: { 'str.material': 'stahl', 'str.stiff': 0.5, 'str.detune': 0.35, 'exc.pos': 0.12, 'exc.hard': 0.5, 'exc.noise': 0.3, 'str.damp': 0.3, 'sym.amount': 0.35, 'room.size': 0.5, 'room.mix': 0.25, 'st.width': 0.8 },
    violin: { 'str.material': 'darm', 'bow.pos': 0.11, 'vib.depth': 0.45, 'mic.dist': 0.3 },
    viola: { 'str.material': 'darm', 'bow.pos': 0.12, 'vib.depth': 0.42 },
    cello: { 'str.material': 'darm', 'bow.pos': 0.12, 'vib.depth': 0.4, 'body.size': 0.55 },
    contrabass: { 'str.material': 'umsponnen', 'bow.pos': 0.13, 'bow.force': 0.55, 'vib.depth': 0.3, 'body.size': 0.6 },
    strings_ens: { 'str.material': 'darm', 'bow.pos': 0.12, 'vib.depth': 0.35, 'bow.attack': 140, 'bow.release': 350, 'room.size': 0.6, 'room.mix': 0.35, 'st.width': 0.8 },
    trumpet: { 'wind.pressure': 0.6, 'bore.bell': 0.6, 'vib.depth': 0.15, 'vib.delay': 500, 'wind.noise': 0.15 },
    trombone: { 'wind.pressure': 0.6, 'bore.bell': 0.45, 'vib.depth': 0.1, 'vib.delay': 600, 'tech.slide': 150, 'wind.noise': 0.12 },
    horn: { 'wind.pressure': 0.55, 'bore.bell': 0.3, 'vib.depth': 0.08, 'vib.delay': 700, 'room.mix': 0.35, 'room.size': 0.55, 'wind.noise': 0.12 },
    clarinet: { 'wind.pressure': 0.6, 'bore.bell': 0.45, 'vib.depth': 0.0, 'wind.noise': 0.18, 'wind.attack': 30 },
    sax: { 'wind.pressure': 0.6, 'bore.bell': 0.55, 'vib.depth': 0.3, 'vib.delay': 300, 'wind.noise': 0.22 },
    flute: { 'wind.pressure': 0.6, 'bore.bell': 0.5, 'vib.depth': 0.3, 'vib.delay': 250, 'wind.noise': 0.35, 'wind.attack': 50 },
    timpani: { 'perc.hard': 0.4, 'perc.pos': 0.55, 'perc.decay': 0.5, 'perc.tension': 0.5, 'room.size': 0.6, 'room.mix': 0.3 },
    marimba: { 'perc.hard': 0.45, 'perc.pos': 0.15, 'perc.material': 'holz', 'perc.reso': 0.65, 'room.mix': 0.22 },
    tubular: { 'perc.hard': 0.6, 'perc.pos': 0.1, 'perc.material': 'messing', 'perc.decay': 0.5, 'room.size': 0.6, 'room.mix': 0.3 },
    plate: { 'perc.hard': 0.7, 'perc.pos': 0.4, 'perc.material': 'stahl', 'perc.decay': 0.5, 'room.mix': 0.25 },
    kit: { 'perc.hard': 0.6, 'perc.pos': 0.35, 'perc.tension': 0.5, 'perc.snare': 0.7, 'perc.noise': 0.5, 'mic.dist': 0.3, 'room.size': 0.35, 'room.mix': 0.2, 'st.width': 0.5, 'voices': 16 }
  };

  function defaults(modelId) {
    const p = {};
    for (const e of PARAMS) p[e.id] = e.def;
    const d = MODEL_DEF[modelId];
    if (d) for (const k in d) p[k] = d[k];
    return p;
  }

  function supported(ctx) {
    try {
      if (!ctx || !ctx.audioWorklet || typeof ctx.audioWorklet.addModule !== 'function') return false;
      if (typeof AudioWorkletNode !== 'function') return false;
      if (typeof location !== 'undefined' && location.protocol === 'file:') return false;
      return true;
    } catch (e) { return false; }
  }

  // Worklet-Pfad: relativ zur Seite (js/pm-worklet.js); bevorzugt neben diesem Script
  let scriptSrc = null;
  try { if (document.currentScript && document.currentScript.src) scriptSrc = document.currentScript.src; } catch (e) { /* */ }
  function workletURL() {
    if (IG.PM && IG.PM.workletURL) return IG.PM.workletURL;
    try {
      if (scriptSrc && /pm\.js(\?.*)?$/.test(scriptSrc)) return scriptSrc.replace(/pm\.js(\?.*)?$/, 'pm-worklet.js');
      return new URL('js/pm-worklet.js', document.baseURI).href;
    } catch (e) { return 'js/pm-worklet.js'; }
  }

  const loads = new WeakMap();
  function isOffline(ctx) { try { return typeof OfflineAudioContext !== 'undefined' && ctx instanceof OfflineAudioContext; } catch (e) { return false; } }
  function load(ctx) {
    if (!supported(ctx)) return Promise.reject(new Error('AudioWorklet nicht verfügbar'));
    let st = loads.get(ctx);
    if (!st) {
      st = { ready: false, promise: null };
      st.promise = ctx.audioWorklet.addModule(workletURL()).then(() => { st.ready = true; }, (err) => { loads.delete(ctx); throw err; });
      loads.set(ctx, st);
      if (isOffline(ctx)) hookOffline(ctx);
    }
    return st.promise;
  }
  function isReady(ctx) { const st = loads.get(ctx); return !!(st && st.ready); }

  // Offline: Knoten erst bei startRendering() erzeugen und alle bis dahin geplanten Ereignisse als
  // processorOptions mitgeben (Port-Nachrichten kämen sonst evtl. erst nach Renderbeginn an).
  const offState = new WeakMap();
  function hookOffline(ctx) {
    if (offState.has(ctx)) return offState.get(ctx);
    const st = { started: false, insts: [] };
    offState.set(ctx, st);
    const orig = ctx.startRendering;
    if (typeof orig === 'function') {
      ctx.startRendering = function () {
        const self = this;
        st.started = true;
        const lp = loads.get(ctx);
        const go = () => { for (const inst of st.insts.slice()) inst._realize(); return orig.apply(self, arguments); };
        return lp ? lp.promise.then(go, go) : go();
      };
    }
    return st;
  }

  function cleanParams(p) {
    const o = {};
    if (p) for (const k in p) { const v = p[k]; if ((typeof v === 'number' && isFinite(v)) || typeof v === 'string') o[k] = v; else if (typeof v === 'boolean') o[k] = v ? 1 : 0; }
    return o;
  }

  function create(ctx, opts) {
    opts = opts || {};
    const model = MODELS[opts.model] ? opts.model : 'piano';
    const params = Object.assign(defaults(model), cleanParams(opts.params));
    const out = ctx.createGain();
    out.gain.value = 1;
    const offline = isOffline(ctx);
    const inst = {
      node: out, worklet: null, model: model, params: params, disposed: false,
      _pending: [],
      _send(msg) {
        if (this.disposed) return;
        if (this.worklet) { try { this.worklet.port.postMessage(msg); } catch (e) { /* */ } }
        else this._pending.push(msg);
      },
      _realize() {
        if (this.worklet || this.disposed) return;
        if (!isReady(ctx)) return;
        let node;
        try {
          node = new AudioWorkletNode(ctx, 'ig-pm', {
            numberOfInputs: 0, numberOfOutputs: 1, outputChannelCount: [2],
            processorOptions: { model: this.model, params: this.params, events: this._pending }
          });
        } catch (e) { return; }
        this._pending = [];
        this.worklet = node;
        node.connect(out);
        if (offline) { const st = offState.get(ctx); if (st) st.insts = st.insts.filter((i) => i !== this); }
      },
      noteOn(time, key, midi, vel, art, lenSec) {
        const m = { t: 'on', time: +time || 0, key: key, midi: +midi, vel: vel === undefined ? 0.8 : +vel };
        if (art) m.art = String(art);
        if (lenSec !== undefined && lenSec !== null && isFinite(lenSec) && lenSec > 0) m.len = +lenSec;
        this._send(m);
      },
      noteOff(time, key) { this._send({ t: 'off', time: +time || 0, key: key }); },
      setModel(id) {
        if (!MODELS[id] || id === this.model) return;
        this.model = id;
        this._send({ t: 'model', id: id });
      },
      setParams(p) {
        const c = cleanParams(p);
        Object.assign(this.params, c);
        if (c.model && MODELS[c.model]) this.setModel(c.model);
        this._send({ t: 'params', p: c });
      },
      setExpression(e, time) {
        if (!e) return;
        const o = {};
        for (const k of ['pressure', 'vibrato', 'bright', 'position']) if (typeof e[k] === 'number' && isFinite(e[k])) o[k] = Math.max(0, Math.min(1, e[k]));
        this._send({ t: 'expr', e: o, time: time === undefined ? 0 : +time || 0 });
      },
      allOff(time) { this._send({ t: 'alloff', time: time === undefined ? 0 : +time || 0 }); },
      dispose() {
        if (this.disposed) return;
        if (this.worklet) { try { this.worklet.port.postMessage({ t: 'dispose' }); this.worklet.disconnect(); this.worklet.port.close(); } catch (e) { /* */ } }
        try { out.disconnect(); } catch (e) { /* */ }
        this.disposed = true; this.worklet = null; this._pending = [];
        if (offline) { const st = offState.get(ctx); if (st) st.insts = st.insts.filter((i) => i !== this); }
      }
    };
    if (offline) {
      const st = hookOffline(ctx);
      if (st.started) { if (isReady(ctx)) inst._realize(); else load(ctx).then(() => inst._realize(), () => {}); }
      else st.insts.push(inst);
      if (!loads.get(ctx) && supported(ctx)) load(ctx).catch(() => {});
    } else if (isReady(ctx)) {
      inst._realize();
    } else if (supported(ctx)) {
      load(ctx).then(() => inst._realize(), () => {});
    }
    return inst;
  }

  IG.PM = { MODELS, PARAMS, defaults, supported, load, create, workletURL: null };
})();
