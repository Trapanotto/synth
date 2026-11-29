// IG.Devices – Geräte-Typen (Schema, Werks-Presets, Legacy-Zuordnung, resolve). Kein DOM-Zugriff beim Laden.
(function (root) {
  'use strict';
  var IG = root.IG = root.IG || {};

  // ---------- Schema-Helfer ----------
  function niceStep(r) {
    var s = [100, 10, 1, 0.1, 0.01, 0.001];
    for (var i = 0; i < s.length; i++) if (s[i] <= r) return s[i];
    return 0.001;
  }
  function R(id, label, group, min, max, def, unit, curve, step) {
    return { id: id, label: label, group: group, type: 'range', min: min, max: max, def: def,
      step: step != null ? step : niceStep((max - min) / 100), unit: unit || '', curve: curve || 'lin' };
  }
  function S(id, label, group, opts, def) {
    return { id: id, label: label, group: group, type: 'select', def: def,
      options: opts.map(function (o) { return { value: o[0], label: o[1] }; }) };
  }
  function T(id, label, group, def) { return { id: id, label: label, group: group, type: 'toggle', min: 0, max: 1, def: def ? 1 : 0, step: 1, unit: '' }; }
  function validValue(p, v) {
    if (p.type === 'select') {
      for (var i = 0; i < p.options.length; i++) if (p.options[i].value === v) return v;
      return undefined;
    }
    if (typeof v === 'boolean') v = v ? 1 : 0;
    if (typeof v !== 'number' || !isFinite(v)) return undefined;
    if (p.type === 'toggle') return v ? 1 : 0;
    return v < p.min ? p.min : (v > p.max ? p.max : v);
  }
  function fill(schema, params, base) {
    var out = {};
    for (var i = 0; i < schema.length; i++) {
      var p = schema[i], v = params ? validValue(p, params[p.id]) : undefined;
      if (v === undefined && base) v = validValue(p, base[p.id]);
      if (v === undefined) v = p.def;
      out[p.id] = v;
    }
    return out;
  }
  function clone(x) { return x == null ? x : JSON.parse(JSON.stringify(x)); }
  function sends(h, d, f, c) {
    return [R('send.hall', 'Hall-Send', 'Sends', 0, 1, h), R('send.delay', 'Delay-Send', 'Sends', 0, 1, d),
      R('send.flanger', 'Flanger-Send', 'Sends', 0, 1, f), R('send.crush', 'Crush-Send', 'Sends', 0, 1, c)];
  }
  var MEL = ['bass', 'riff', 'lead', 'pad', 'fx', 'perc'];   // Rollen (v2); perc nur bei kind "notes"
  var PM = IG.PM && typeof IG.PM === 'object' ? IG.PM : null;

  // ---------- drum ----------
  var ROWS = [['kick', 'Kick', 0], ['snare', 'Snare', 0.04], ['hat', 'Hi-Hat', 0.28], ['ohat', 'Offene Hi-Hat', 0.34], ['tom', 'Tom', 0], ['perc', 'Perkussion', -0.3]];
  var KIT_OPTS = [['industrial', 'Industrial'], ['techno', 'Techno'], ['break', 'Break'], ['ambient', 'Ambient'], ['acoustic', 'Akustisch']];
  var drumParams = [
    S('kit.engine', 'Klangerzeugung', 'Kit', [['synth', 'Synthese'], ['pm', 'Physikalisch (falls verfügbar)']], 'synth'),
    R('kit.level', 'Pegel', 'Kit', 0, 1, 0.8), R('kit.variation', 'Variation', 'Kit', 0, 1, 0.5),
    R('kit.room', 'Raum', 'Kit', 0, 1, 0.5), R('kit.hall', 'Hall-Anteil', 'Kit', 0, 1, 0.12),
    R('kit.comp', 'Parallel-Kompression', 'Kit', 0, 1, 0.5), R('kit.gated', 'Gated-Hall', 'Kit', 0, 1, 0.5),
    R('kit.crush', 'Crush', 'Kit', 0, 1, 0.5)
  ];
  ROWS.forEach(function (r) {
    var id = r[0], L = r[1];
    drumParams.push(
      S(id + '.model', 'Modell', L, KIT_OPTS, 'industrial'),
      R(id + '.tune', 'Tune', L, -12, 12, 0, 'st', 'lin', 0.1),
      R(id + '.decay', 'Decay', L, 25, 400, 100, '%', 'lin', 1),
      R(id + '.tone', 'Tone', L, -1, 1, 0),
      R(id + '.drive', 'Drive', L, 0, 1, 0.5),
      R(id + '.level', 'Level', L, 0, 1, 0.8),
      R(id + '.pan', 'Pan', L, -1, 1, r[2]),
      R(id + '.send', 'Raum-Send', L, 0, 2, 1)
    );
  });
  function kitAll(model, extra) {
    var p = {};
    ROWS.forEach(function (r) { p[r[0] + '.model'] = typeof model === 'string' ? model : model[r[0]]; });
    for (var k in extra) p[k] = extra[k];
    return { params: p };
  }

  // ---------- synth ----------
  var WAVES = [['saw', 'Säge'], ['square', 'Rechteck'], ['triangle', 'Dreieck'], ['sine', 'Sinus']];
  var synthParams = [];
  [[1, 'saw', 0, 1], [2, 'saw', 7, 0.6], [3, 'square', 0, 0]].forEach(function (o) {
    var n = o[0], g = 'Oszillator ' + n;
    synthParams.push(S('osc' + n + '.wave', 'Wellenform', g, WAVES, o[1]),
      R('osc' + n + '.oct', 'Oktave', g, -3, 3, n === 3 ? -1 : 0, '', 'lin', 1),
      R('osc' + n + '.semi', 'Halbton', g, -12, 12, 0, 'st', 'lin', 1),
      R('osc' + n + '.fine', 'Fein (Cent)', g, -50, 50, o[2], '', 'lin', 1),
      R('osc' + n + '.level', 'Pegel', g, 0, 1, o[3]));
  });
  synthParams.push(
    R('sub.level', 'Sub-Pegel', 'Sub / Rauschen', 0, 1, 0), S('sub.wave', 'Sub-Welle', 'Sub / Rauschen', [['sine', 'Sinus'], ['square', 'Rechteck'], ['triangle', 'Dreieck']], 'sine'),
    R('sub.oct', 'Sub-Oktave', 'Sub / Rauschen', -2, 0, -1, '', 'lin', 1), T('sub.filter', 'Sub durch Filter', 'Sub / Rauschen', 0),
    R('noise.level', 'Rauschen', 'Sub / Rauschen', 0, 1, 0),
    S('filter.type', 'Typ', 'Filter', [['lp', 'Tiefpass'], ['bp', 'Bandpass'], ['hp', 'Hochpass']], 'lp'),
    R('filter.cutoff', 'Cutoff', 'Filter', 20, 18000, 2000, 'Hz', 'log', 1), R('filter.reso', 'Resonanz', 'Filter', 0, 1, 0.2),
    R('filter.drive', 'Drive', 'Filter', 0, 1, 0), R('filter.keytrack', 'Keytrack', 'Filter', 0, 1, 0.3, '%'),
    R('filter.env', 'Hüllkurven-Anteil', 'Filter', -1, 1, 0.3), R('filter.vel', 'Anschlag → Filter', 'Filter', 0, 1, 0.5),
    R('fenv.a', 'Attack', 'Filter-Hüllkurve', 1, 5000, 5, 'ms', 'log', 1), R('fenv.d', 'Decay', 'Filter-Hüllkurve', 1, 5000, 300, 'ms', 'log', 1),
    R('fenv.s', 'Sustain', 'Filter-Hüllkurve', 0, 1, 0.3), R('fenv.r', 'Release', 'Filter-Hüllkurve', 1, 8000, 200, 'ms', 'log', 1),
    R('aenv.a', 'Attack', 'Amp-Hüllkurve', 1, 5000, 5, 'ms', 'log', 1), R('aenv.d', 'Decay', 'Amp-Hüllkurve', 1, 5000, 300, 'ms', 'log', 1),
    R('aenv.s', 'Sustain', 'Amp-Hüllkurve', 0, 1, 0.7), R('aenv.r', 'Release', 'Amp-Hüllkurve', 1, 8000, 150, 'ms', 'log', 1),
    R('amp.level', 'Pegel', 'Amp-Hüllkurve', 0, 1, 0.25), R('amp.vel', 'Anschlagdynamik', 'Amp-Hüllkurve', 0, 1, 0.8),
    R('amp.gate', 'Notenlänge', 'Amp-Hüllkurve', 10, 100, 100, '%', 'lin', 1),
    S('lfo.wave', 'Wellenform', 'LFO', [['sine', 'Sinus'], ['triangle', 'Dreieck'], ['square', 'Rechteck'], ['saw', 'Säge']], 'sine'),
    R('lfo.rate', 'Rate', 'LFO', 0.05, 20, 5, 'Hz', 'log', 0.01), R('lfo.pitch', 'Tonhöhe (Cent)', 'LFO', 0, 100, 0, '', 'lin', 1),
    R('lfo.filter', 'Filter', 'LFO', 0, 1, 0), R('lfo.amp', 'Lautstärke', 'LFO', 0, 1, 0),
    R('lfo.delay', 'Einsatz', 'LFO', 0, 2000, 0, 'ms', 'lin', 10),
    R('glide', 'Glide', 'Spielweise', 0, 1000, 0, 'ms', 'lin', 1),
    S('glide.mode', 'Glide-Modus', 'Spielweise', [['aus', 'Aus'], ['legato', 'Legato'], ['immer', 'Immer']], 'legato'),
    R('glide.scoop', 'Scoop', 'Spielweise', 0, 2, 0, 'st', 'lin', 0.1),
    R('unison.voices', 'Unisono-Stimmen', 'Spielweise', 1, 4, 1, '', 'lin', 1), R('unison.detune', 'Unisono-Verstimmung', 'Spielweise', 0, 50, 0, '', 'lin', 1),
    R('unison.spread', 'Stereo-Breite', 'Spielweise', 0, 1, 0), R('drift', 'Analog-Drift', 'Spielweise', 0, 1, 0.3)
  );
  synthParams = synthParams.concat(sends(0.2, 0.1, 0, 0));

  // ---------- guitar ----------
  var guitarParams = [
    S('str.source', 'Klangquelle', 'Saite', [['osc', 'Oszillator-Stack'], ['ks', 'Saite (physikalisch)']], 'osc'),
    R('str.tune', 'Stimmung', 'Saite', -24, 12, 0, 'st', 'lin', 1), R('str.detune', 'Verstimmung', 'Saite', 0, 40, 15, '', 'lin', 1),
    R('str.bright', 'Helligkeit', 'Saite', 0, 1, 0.6), R('str.decay', 'Sustain', 'Saite', 0, 1, 0.5),
    R('str.pick', 'Plektrum-Geräusch', 'Saite', 0, 1, 0.2), R('str.vibrato', 'Vibrato', 'Saite', 0, 1, 0),
    R('str.vel', 'Anschlagdynamik', 'Saite', 0, 1, 1),
    S('pu.pos', 'Position', 'Pickup', [['steg', 'Steg'], ['beide', 'Beide'], ['hals', 'Hals']], 'steg'), R('pu.tone', 'Tone', 'Pickup', 0, 1, 0.5),
    S('pm.mode', 'Modus', 'Palm-Mute', [['auto', 'Automatisch (kurze Noten)'], ['aus', 'Aus'], ['immer', 'Immer']], 'auto'),
    R('pm.amount', 'Abdämpfung', 'Palm-Mute', 0, 1, 0.7), R('pm.len', 'Länge', 'Palm-Mute', 20, 200, 100, '%', 'lin', 1),
    R('amp.gain', 'Gain', 'Verstärker', 0, 1, 0.8), R('amp.tight', 'Tight (Low-Cut)', 'Verstärker', 40, 300, 120, 'Hz', 'log', 1),
    R('amp.boost', 'Mitten-Boost', 'Verstärker', 0, 12, 7, 'dB', 'lin', 0.5), R('amp.bass', 'Bass', 'Verstärker', -12, 12, 2, 'dB', 'lin', 0.5),
    R('amp.mid', 'Mitten', 'Verstärker', -12, 12, -4, 'dB', 'lin', 0.5), R('amp.treble', 'Höhen', 'Verstärker', -12, 12, 0, 'dB', 'lin', 0.5),
    R('amp.presence', 'Präsenz', 'Verstärker', -12, 12, 5, 'dB', 'lin', 0.5), R('amp.level', 'Master', 'Verstärker', 0, 1, 0.5),
    S('cab.type', 'Box', 'Box', [['4x12', '4x12 geschlossen'], ['2x12', '2x12 offen'], ['1x12', '1x12 Combo'], ['aus', 'Aus (DI)']], '4x12'),
    R('cab.bright', 'Mikrofon-Helligkeit', 'Box', -1, 1, 0),
    R('dbl.amount', 'Doubling', 'Doubling', 0, 1, 1), R('dbl.time', 'Versatz', 'Doubling', 5, 30, 13, 'ms', 'lin', 0.5),
    R('dbl.mod', 'Schwankung', 'Doubling', 0, 1, 0.5)
  ].concat(sends(0.12, 0.04, 0.35, 0));

  // ---------- rompler ----------
  var romParams = [
    S('rom.src', 'Klangquelle', 'Klang', [['orchhit', 'Orchester-Hit'], ['choir', 'Chor (Aah)'], ['strings', 'Streicher'], ['slapbass', 'Slap-Bass'],
      ['bell', 'FM-Glocke'], ['clav', 'Clavinet'], ['organ', 'Orgel'], ['brass', 'Blechbläser']], 'strings'),
    R('rom.tune', 'Transponieren', 'Klang', -24, 24, 0, 'st', 'lin', 1), R('rom.fine', 'Fein (Cent)', 'Klang', -50, 50, 0, '', 'lin', 1),
    R('rom.level', 'Pegel', 'Klang', 0, 1, 0.8), R('rom.vel', 'Anschlagdynamik', 'Klang', 0, 1, 1),
    R('rom.vibrato', 'Vibrato', 'Klang', 0, 1, 0.5), R('rom.spread', 'Stereo-Breite', 'Klang', 0, 1, 0.5),
    R('env.attack', 'Attack', 'Hüllkurve', 10, 400, 100, '%', 'lin', 1), R('env.decay', 'Decay', 'Hüllkurve', 10, 400, 100, '%', 'lin', 1),
    R('env.release', 'Release', 'Hüllkurve', 10, 400, 100, '%', 'lin', 1),
    S('flt.type', 'Typ', 'Filter', [['lp', 'Tiefpass'], ['bp', 'Bandpass'], ['hp', 'Hochpass']], 'lp'),
    R('flt.cutoff', 'Cutoff', 'Filter', 40, 20000, 20000, 'Hz', 'log', 1), R('flt.reso', 'Resonanz', 'Filter', 0, 1, 0),
    R('flt.bright', 'Helligkeit', 'Filter', -1, 1, 0),
    R('lofi.bits', 'Bits', 'Lo-Fi', 2, 16, 16, '', 'lin', 1), R('lofi.rate', 'Samplerate', 'Lo-Fi', 1000, 44100, 44100, 'Hz', 'log', 1),
    R('lofi.drive', 'Drive', 'Lo-Fi', 0, 1, 0), R('lofi.mix', 'Lo-Fi-Anteil', 'Lo-Fi', 0, 1, 0),
    R('eq.low', 'Bass', 'EQ', -12, 12, 0, 'dB', 'lin', 0.5), R('eq.high', 'Höhen', 'EQ', -12, 12, 0, 'dB', 'lin', 0.5)
  ].concat(sends(0.3, 0.15, 0, 0));

  // ---------- acoustic (IG.PM-Schema, falls geladen; sonst eigene Nachbildungs-Parameter) ----------
  var AC_MODELS = [['guitar_nylon', 'Nylon-Gitarre'], ['guitar_steel', 'Stahlsaiten-Gitarre'], ['guitar_electric', 'E-Gitarre (clean)'],
    ['bass_upright', 'Kontrabass (gezupft)'], ['bass_electric', 'E-Bass'], ['harp', 'Harfe'], ['piano', 'Klavier'],
    ['violin', 'Violine'], ['viola', 'Bratsche'], ['cello', 'Cello'], ['contrabass', 'Kontrabass (gestrichen)'], ['strings_ens', 'Streicher-Ensemble'],
    ['trumpet', 'Trompete'], ['trombone', 'Posaune'], ['horn', 'Horn'], ['clarinet', 'Klarinette'], ['sax', 'Saxofon'], ['flute', 'Flöte'],
    ['timpani', 'Pauke'], ['marimba', 'Marimba'], ['tubular', 'Röhrenglocken'], ['plate', 'Metallplatte'], ['kit', 'Drum-Kit']];
  if (PM && PM.MODELS && typeof PM.MODELS === 'object') {
    var pmOpts = Object.keys(PM.MODELS).map(function (k) { return [k, (PM.MODELS[k] && PM.MODELS[k].label) || k]; });
    if (pmOpts.length) AC_MODELS = pmOpts;
  }
  var acDef = AC_MODELS.some(function (o) { return o[0] === 'piano'; }) ? 'piano' : AC_MODELS[0][0];
  var acParams = [S('model', 'Modell', 'Instrument', AC_MODELS, acDef)];
  if (PM && Array.isArray(PM.PARAMS)) {
    acParams = acParams.concat(PM.PARAMS.filter(function (p) { return p && p.id && p.id !== 'model'; }));
  } else {
    acParams = acParams.concat([
      R('ac.tune', 'Stimmung', 'Instrument', -24, 24, 0, 'st', 'lin', 1), R('ac.fine', 'Fein (Cent)', 'Instrument', -50, 50, 0, '', 'lin', 1),
      R('ac.level', 'Pegel', 'Instrument', 0, 1, 0.8),
      R('ac.vel', 'Dynamik', 'Anschlag', 0, 1, 0.8), R('ac.hard', 'Härte', 'Anschlag', 0, 1, 0.5),
      R('ac.bright', 'Helligkeit', 'Anschlag', 0, 1, 0.5), R('ac.attack', 'Einschwingen', 'Anschlag', 25, 400, 100, '%', 'lin', 1),
      R('ac.damp', 'Dämpfung', 'Ausklang', 0, 1, 0.4), R('ac.release', 'Ausklang', 'Ausklang', 10, 3000, 250, 'ms', 'log', 1),
      T('ac.pedal', 'Pedal / Mitschwingen', 'Ausklang', 0),
      R('ac.body', 'Korpus-Resonanz', 'Korpus', 0, 1, 0.4), R('ac.size', 'Korpusgröße', 'Korpus', 0, 1, 0.5),
      R('ac.inharm', 'Inharmonizität', 'Korpus', 0, 1, 0.3),
      R('ac.vib', 'Vibrato', 'Ausdruck', 0, 1, 0.3), R('ac.vibrate', 'Vibrato-Rate', 'Ausdruck', 3, 8, 5.2, 'Hz', 'lin', 0.1),
      R('ac.vibdelay', 'Vibrato-Einsatz', 'Ausdruck', 0, 1500, 300, 'ms', 'lin', 10),
      R('ac.breath', 'Atem-/Bogengeräusch', 'Ausdruck', 0, 1, 0.3), R('ac.ens', 'Ensemble', 'Ausdruck', 0, 1, 0.5),
      R('ac.width', 'Stereo-Breite', 'Ausdruck', 0, 1, 0.5)
    ]);
  }
  acParams = acParams.concat(sends(0.3, 0.1, 0, 0).filter(function (s) {
    return !acParams.some(function (p) { return p.id === s.id; });
  }));

  // ---------- vox ----------
  var voxParams = [
    R('vx.pitch', 'Tonhöhe', 'Stimme', 40, 250, 92, 'Hz', 'log', 1), R('vx.formant', 'Formant-Verschiebung', 'Stimme', 0.6, 1.6, 1, '', 'lin', 0.01),
    R('vx.speed', 'Sprechtempo', 'Stimme', 40, 100, 95, '%', 'lin', 1), R('vx.inton', 'Betonung', 'Stimme', 0, 1, 0.5),
    R('vx.reso', 'Formant-Schärfe', 'Stimme', 0.5, 2, 1, '', 'lin', 0.01), R('vx.cons', 'Konsonanten', 'Stimme', 0, 2, 1, '', 'lin', 0.01),
    R('vx.level', 'Pegel', 'Stimme', 0, 1, 0.8), R('vx.vel', 'Anschlagdynamik', 'Stimme', 0, 1, 1),
    R('vx.saw', 'Säge', 'Quelle', 0, 1, 0.7), R('vx.square', 'Puls', 'Quelle', 0, 1, 0.35), R('vx.sub', 'Sub', 'Quelle', 0, 1, 0.25),
    R('rb.am', 'AM-Tiefe', 'Roboter', 0, 1, 0.4), R('rb.amrate', 'AM-Rate', 'Roboter', 5, 300, 61, 'Hz', 'log', 1),
    R('ring.mix', 'Ringmod-Anteil', 'Roboter', 0, 1, 0.5), R('ring.freq', 'Ringmod-Frequenz', 'Roboter', 20, 1000, 147, 'Hz', 'log', 1)
  ].concat(sends(0.4, 0.4, 0, 0.6));

  var TYPES = {
    drum: { label: 'Drum-Machine', tracks: ['drums', 'perc'], params: drumParams },
    guitar: { label: 'Gitarren-Rig', tracks: MEL.slice(), params: guitarParams },
    synth: { label: 'Analog-Synth', tracks: MEL.slice(), params: synthParams },
    rompler: { label: 'Workstation', tracks: MEL.slice(), params: romParams },
    acoustic: { label: 'Akustik-Modell', tracks: MEL.slice(), params: acParams },
    vox: { label: 'Robot-Stimme', tracks: ['vox'], params: voxParams }
  };

  // ---------- Presets ----------
  function P(params, fx) { var o = { params: params }; if (fx) o.fx = fx; return o; }
  function snd(h, d, f, c) { return { 'send.hall': h, 'send.delay': d, 'send.flanger': f, 'send.crush': c }; }
  function mix(a, b) { var o = {}, k; for (k in a) o[k] = a[k]; for (k in b) o[k] = b[k]; return o; }
  function acPreset(model, extra) {
    var base = {};
    if (PM && typeof PM.defaults === 'function') { try { base = PM.defaults(model) || {}; } catch (e) { base = {}; } }
    return P(mix(mix(base, { model: model }), extra || {}));
  }

  var PRESETS = {
    drum: {
      'Industrial-Kit': kitAll('industrial', {}),
      'Techno-Kit': kitAll('techno', {}),
      'Break-Kit': kitAll('break', {}),
      'Ambient-Kit': kitAll('ambient', { 'kit.hall': 0.9 }),
      'Akustik-Kit': kitAll('acoustic', { 'kit.engine': 'pm', 'kit.room': 0.8, 'kit.hall': 0.25, 'kit.comp': 0.3, 'kit.gated': 0, 'kit.crush': 0 }),
      'Schrottplatz': kitAll('industrial', { 'perc.tune': -5, 'snare.drive': 0.9, 'kick.drive': 0.9, 'hat.tone': 0.5, 'kit.crush': 1, 'kit.comp': 0.9 }),
      'Lo-Fi-Kit': P(mix(kitAll('break', {}).params, { 'kick.tone': -0.5, 'snare.tone': -0.5, 'hat.tone': -0.6, 'ohat.tone': -0.6, 'kit.crush': 0.8, 'kit.room': 0.3 }),
        [{ type: 'crush', on: true, params: { bits: 8, rate: 16000, mix: 0.4 } }, { type: 'eq', on: true, params: { highcut: 9000, 'low.gain': 2 } }]),
      'Hybrid-Kit': kitAll({ kick: 'techno', snare: 'industrial', hat: 'acoustic', ohat: 'acoustic', tom: 'ambient', perc: 'techno' }, {})
    },
    synth: {
      'Knurr-Bass': P(mix({ 'osc1.wave': 'saw', 'osc1.fine': -6, 'osc1.level': 1, 'osc2.wave': 'saw', 'osc2.fine': 6, 'osc2.level': 1, 'osc3.level': 0,
        'sub.level': 0.5, 'sub.wave': 'sine', 'sub.oct': 0, 'filter.cutoff': 140, 'filter.reso': 0.63, 'filter.drive': 0.13, 'filter.keytrack': 0,
        'filter.env': 0.54, 'filter.vel': 0.6, 'fenv.a': 6, 'fenv.d': 350, 'fenv.s': 0.26, 'fenv.r': 60,
        'aenv.a': 4, 'aenv.d': 250, 'aenv.s': 0.75, 'aenv.r': 60, 'amp.level': 0.34, 'amp.vel': 1, 'drift': 0.2 }, snd(0.05, 0, 0, 0))),
      'EBM-Bass': P(mix({ 'osc1.wave': 'saw', 'osc1.fine': 0, 'osc1.level': 1, 'osc2.wave': 'square', 'osc2.fine': 5, 'osc2.level': 0.4, 'osc3.level': 0,
        'sub.level': 0.35, 'sub.wave': 'sine', 'sub.oct': 0, 'filter.cutoff': 120, 'filter.reso': 0.85, 'filter.drive': 0.35, 'filter.keytrack': 0,
        'filter.env': 0.64, 'filter.vel': 0.7, 'fenv.a': 3, 'fenv.d': 120, 'fenv.s': 0.16, 'fenv.r': 30,
        'aenv.a': 2, 'aenv.d': 80, 'aenv.s': 0.5, 'aenv.r': 30, 'amp.level': 0.28, 'amp.gate': 75, 'amp.vel': 1, 'drift': 0.2 }, snd(0.06, 0, 0, 0))),
      'Sub-Bass': P(mix({ 'osc1.wave': 'sine', 'osc1.fine': 0, 'osc1.level': 1, 'osc2.wave': 'triangle', 'osc2.fine': 0, 'osc2.level': 0.25, 'osc3.level': 0,
        'filter.cutoff': 300, 'filter.reso': 0.09, 'filter.env': 0, 'filter.keytrack': 0,
        'aenv.a': 10, 'aenv.d': 150, 'aenv.s': 0.9, 'aenv.r': 80, 'amp.level': 0.5, 'amp.vel': 1, 'drift': 0.1 }, snd(0, 0, 0, 0))),
      'Stab': P(mix({ 'osc1.wave': 'saw', 'osc1.fine': -10, 'osc1.level': 1, 'osc2.wave': 'saw', 'osc2.fine': 10, 'osc2.level': 1,
        'osc3.wave': 'saw', 'osc3.oct': 1, 'osc3.level': 0.5, 'sub.level': 0.6, 'sub.wave': 'square', 'sub.oct': 0, 'sub.filter': 1,
        'filter.cutoff': 700, 'filter.reso': 0.38, 'filter.env': 0.4, 'filter.vel': 0.8, 'filter.keytrack': 0,
        'fenv.a': 1, 'fenv.d': 150, 'fenv.s': 0, 'fenv.r': 50, 'aenv.a': 3, 'aenv.d': 80, 'aenv.s': 0.5, 'aenv.r': 60,
        'amp.level': 0.14, 'amp.vel': 1, 'drift': 0.5 }, snd(0.25, 0.3, 0.2, 0.5))),
      'Drohne': P(mix({ 'osc1.wave': 'saw', 'osc1.fine': -5, 'osc1.level': 1, 'osc2.wave': 'saw', 'osc2.fine': 5, 'osc2.level': 1, 'osc3.level': 0,
        'sub.level': 0.6, 'sub.wave': 'sine', 'sub.oct': -1, 'sub.filter': 1, 'filter.cutoff': 380, 'filter.reso': 0.38, 'filter.env': 0, 'filter.keytrack': 0,
        'lfo.wave': 'sine', 'lfo.rate': 0.15, 'lfo.filter': 0.2, 'aenv.a': 500, 'aenv.d': 500, 'aenv.s': 0.9, 'aenv.r': 1400,
        'amp.level': 0.2, 'amp.vel': 1, 'unison.spread': 0.45, 'drift': 0.6 }, snd(0.3, 0.2, 0.5, 0))),
      'Säge-Lead': P(mix({ 'osc1.wave': 'saw', 'osc1.fine': -7, 'osc1.level': 1, 'osc2.wave': 'saw', 'osc2.fine': 7, 'osc2.level': 1, 'osc3.level': 0,
        'filter.cutoff': 1200, 'filter.reso': 0.32, 'filter.env': 0.25, 'filter.vel': 0.6, 'filter.keytrack': 0,
        'fenv.a': 20, 'fenv.d': 450, 'fenv.s': 0.58, 'fenv.r': 120, 'aenv.a': 8, 'aenv.d': 200, 'aenv.s': 0.75, 'aenv.r': 120,
        'amp.level': 0.2, 'amp.vel': 1, 'lfo.wave': 'sine', 'lfo.rate': 5.6, 'lfo.pitch': 14, 'lfo.delay': 150,
        'glide': 60, 'glide.mode': 'legato', 'glide.scoop': 0.6, 'drift': 0.4 }, snd(0.35, 0.35, 0.25, 0))),
      'Rechteck-Lead': P(mix({ 'osc1.wave': 'square', 'osc1.fine': 0, 'osc1.level': 1, 'osc2.wave': 'square', 'osc2.oct': -1, 'osc2.fine': 4, 'osc2.level': 0.4,
        'osc3.level': 0, 'filter.cutoff': 2800, 'filter.reso': 0.1, 'filter.env': 0, 'filter.keytrack': 0,
        'lfo.wave': 'sine', 'lfo.rate': 5.3, 'lfo.pitch': 9, 'lfo.delay': 220, 'aenv.a': 5, 'aenv.d': 150, 'aenv.s': 0.7, 'aenv.r': 100,
        'amp.level': 0.17, 'amp.vel': 1 }, snd(0.3, 0.35, 0.3, 0))),
      'Dunkel-Pad': P(mix({ 'osc1.wave': 'saw', 'osc1.fine': -6, 'osc1.level': 1, 'osc2.wave': 'saw', 'osc2.fine': 6, 'osc2.level': 1,
        'osc3.wave': 'triangle', 'osc3.oct': 1, 'osc3.level': 0.3, 'sub.level': 0.5, 'sub.wave': 'square', 'sub.oct': -1, 'sub.filter': 1,
        'filter.cutoff': 750, 'filter.reso': 0.25, 'filter.env': 0, 'filter.keytrack': 0, 'lfo.wave': 'sine', 'lfo.rate': 0.12, 'lfo.filter': 0.18,
        'aenv.a': 1200, 'aenv.d': 1000, 'aenv.s': 0.9, 'aenv.r': 2200, 'amp.level': 0.13, 'amp.vel': 1, 'unison.spread': 0.55, 'drift': 0.7 }, snd(0.6, 0.18, 0, 0))),
      'Acid-Linie': P(mix({ 'osc1.wave': 'saw', 'osc1.level': 1, 'osc2.level': 0, 'filter.cutoff': 300, 'filter.reso': 0.88, 'filter.drive': 0.5,
        'filter.env': 0.7, 'filter.vel': 0.8, 'filter.keytrack': 0.5, 'fenv.a': 2, 'fenv.d': 220, 'fenv.s': 0, 'fenv.r': 80,
        'aenv.a': 2, 'aenv.d': 300, 'aenv.s': 0.6, 'aenv.r': 40, 'glide': 80, 'glide.mode': 'immer', 'amp.level': 0.22 }, snd(0.1, 0.25, 0, 0)),
        [{ type: 'dist', on: true, params: { mode: 'od', drive: 0.35, mix: 0.5 } }]),
      'Breit-Pad': P(mix({ 'osc1.wave': 'saw', 'osc1.level': 1, 'osc2.wave': 'saw', 'osc2.oct': 1, 'osc2.fine': 3, 'osc2.level': 0.4,
        'unison.voices': 3, 'unison.detune': 24, 'unison.spread': 0.8, 'filter.cutoff': 1800, 'filter.reso': 0.15, 'filter.env': 0.15,
        'fenv.a': 800, 'fenv.d': 2000, 'fenv.s': 0.6, 'fenv.r': 1500, 'aenv.a': 900, 'aenv.d': 800, 'aenv.s': 0.85, 'aenv.r': 1800,
        'amp.level': 0.1, 'lfo.wave': 'triangle', 'lfo.rate': 0.3, 'lfo.filter': 0.1 }, snd(0.65, 0.2, 0, 0))),
      'Puls-Arp': P(mix({ 'osc1.wave': 'square', 'osc1.level': 1, 'osc2.wave': 'square', 'osc2.oct': 1, 'osc2.fine': 12, 'osc2.level': 0.5,
        'filter.cutoff': 1500, 'filter.reso': 0.5, 'filter.env': 0.5, 'fenv.a': 1, 'fenv.d': 180, 'fenv.s': 0.1, 'fenv.r': 100,
        'aenv.a': 1, 'aenv.d': 160, 'aenv.s': 0.3, 'aenv.r': 120, 'amp.level': 0.16 }, snd(0.3, 0.45, 0, 0)))
    },
    guitar: {
      'Industrial-Wand': P({}),
      'Crunch-Rhythmus': P(mix({ 'str.source': 'ks', 'amp.gain': 0.45, 'amp.boost': 3, 'amp.mid': 0, 'amp.presence': 3, 'cab.type': '2x12', 'dbl.amount': 0.7 },
        snd(0.15, 0.04, 0.1, 0))),
      'Clean-Arpeggio': P(mix({ 'str.source': 'ks', 'str.bright': 0.7, 'amp.gain': 0.05, 'amp.boost': 0, 'amp.bass': 0, 'amp.mid': 2, 'amp.treble': 3,
        'amp.presence': 2, 'amp.level': 0.6, 'cab.type': '1x12', 'pm.mode': 'aus', 'dbl.amount': 0.35 }, snd(0.3, 0.3, 0, 0)),
        [{ type: 'chorus', on: true, params: { mix: 0.35 } }]),
      'Fuzz-Lead': P(mix({ 'amp.gain': 1, 'amp.boost': 9, 'amp.mid': 2, 'str.vibrato': 0.5, 'pm.mode': 'aus', 'dbl.amount': 0 }, snd(0.3, 0.35, 0.1, 0))),
      'Tiefgestimmt-Chug': P({ 'str.tune': -2, 'amp.gain': 0.9, 'amp.tight': 160, 'amp.mid': -8, 'amp.bass': 4, 'pm.mode': 'immer', 'pm.amount': 0.9, 'pm.len': 70 }),
      'Akustik-DI': P(mix({ 'str.source': 'ks', 'str.bright': 0.8, 'str.pick': 0.4, 'amp.gain': 0, 'amp.boost': 0, 'amp.mid': 0, 'amp.bass': 0,
        'amp.presence': 0, 'cab.type': 'aus', 'pm.mode': 'aus', 'dbl.amount': 0.2 }, snd(0.25, 0.04, 0, 0)))
    },
    rompler: {
      'Orchester-Hit': P(mix({ 'rom.src': 'orchhit' }, snd(0.4, 0.22, 0.15, 0.3))),
      'Chor-Aah': P(mix({ 'rom.src': 'choir' }, snd(0.6, 0.12, 0, 0))),
      'Streicher-ROM': P(mix({ 'rom.src': 'strings' }, snd(0.55, 0.12, 0, 0))),
      'Slap-Bass': P(mix({ 'rom.src': 'slapbass' }, snd(0.06, 0, 0, 0))),
      'FM-Glocke': P(mix({ 'rom.src': 'bell' }, snd(0.45, 0.45, 0.1, 0))),
      'Clavi-Funk': P(mix({ 'rom.src': 'clav' }, snd(0.12, 0.14, 0.15, 0.2))),
      'Orgel': P(mix({ 'rom.src': 'organ' }, snd(0.25, 0.1, 0, 0))),
      'Blech-Stich': P(mix({ 'rom.src': 'brass' }, snd(0.3, 0.15, 0, 0))),
      'Lo-Fi-Chor': P(mix({ 'rom.src': 'choir', 'lofi.bits': 8, 'lofi.rate': 11025, 'lofi.mix': 0.8, 'lofi.drive': 0.3, 'flt.cutoff': 6000 }, snd(0.5, 0.2, 0, 0.2)))
    },
    acoustic: {
      'Konzertflügel': acPreset('piano', snd(0.35, 0.05, 0, 0)),
      'Nylon-Gitarre': acPreset('guitar_nylon', snd(0.3, 0.1, 0, 0)),
      'Westerngitarre': acPreset('guitar_steel', snd(0.25, 0.1, 0, 0)),
      'Kontrabass gezupft': acPreset('bass_upright', snd(0.12, 0, 0, 0)),
      'E-Bass': acPreset('bass_electric', snd(0.05, 0, 0, 0)),
      'Konzertharfe': acPreset('harp', snd(0.45, 0.1, 0, 0)),
      'Violine': acPreset('violin', snd(0.4, 0.1, 0, 0)),
      'Cello': acPreset('cello', snd(0.4, 0.05, 0, 0)),
      'Streicher-Ensemble': acPreset('strings_ens', snd(0.5, 0.1, 0, 0)),
      'Trompete': acPreset('trumpet', snd(0.35, 0.15, 0, 0)),
      'Posaune': acPreset('trombone', snd(0.35, 0.1, 0, 0)),
      'Klarinette': acPreset('clarinet', snd(0.35, 0.1, 0, 0)),
      'Saxofon': acPreset('sax', snd(0.3, 0.2, 0, 0)),
      'Querflöte': acPreset('flute', snd(0.4, 0.15, 0, 0)),
      'Pauke': acPreset('timpani', snd(0.45, 0, 0, 0)),
      'Marimba': acPreset('marimba', snd(0.3, 0.1, 0, 0)),
      'Röhrenglocken': acPreset('tubular', snd(0.5, 0.1, 0, 0)),
      'Metallplatte': acPreset('plate', snd(0.45, 0.2, 0.2, 0.3))
    },
    vox: {
      'Kommando': P({}),
      'Tiefer Wächter': P({ 'vx.pitch': 58, 'vx.formant': 0.8, 'rb.am': 0.55, 'rb.amrate': 40, 'ring.mix': 0.3, 'send.hall': 0.5 }),
      'Funk-Roboter': P({ 'vx.pitch': 130, 'vx.formant': 1.15, 'vx.inton': 0.9, 'ring.mix': 0, 'rb.am': 0.2, 'send.crush': 0.2, 'send.delay': 0.3 }),
      'Chor-Droide': P({ 'vx.pitch': 110, 'vx.formant': 1.3, 'vx.reso': 1.6, 'vx.speed': 100, 'ring.mix': 0.2, 'send.hall': 0.7 }),
      'Kaputter Lautsprecher': P({ 'send.crush': 1, 'ring.mix': 1, 'ring.freq': 420, 'rb.am': 0.7, 'rb.amrate': 120 },
        [{ type: 'filter', on: true, params: { type: 'bp', cutoff: 1500, reso: 0.5, 'lfo.depth': 0.1, drive: 0.6 } }]),
      'Flüster-Einheit': P({ 'vx.saw': 0.15, 'vx.square': 0.05, 'vx.sub': 0, 'vx.cons': 2, 'rb.am': 0, 'ring.mix': 0, 'vx.level': 0.9, 'send.hall': 0.55 })
    }
  };

  // Alle Instrumentnamen aus Teil 1
  var LEGACY = {
    drums: { industrial: { device: 'drum', preset: 'Industrial-Kit' }, techno: { device: 'drum', preset: 'Techno-Kit' },
      'break': { device: 'drum', preset: 'Break-Kit' }, ambient: { device: 'drum', preset: 'Ambient-Kit' } },
    bass: { synthbass: { device: 'synth', preset: 'Knurr-Bass' }, ebmbass: { device: 'synth', preset: 'EBM-Bass' },
      slapbass: { device: 'rompler', preset: 'Slap-Bass' }, subbass: { device: 'synth', preset: 'Sub-Bass' } },
    riff: { guitar: { device: 'guitar', preset: 'Industrial-Wand' }, stab: { device: 'synth', preset: 'Stab' },
      clav: { device: 'rompler', preset: 'Clavi-Funk' }, drone: { device: 'synth', preset: 'Drohne' } },
    lead: { sawlead: { device: 'synth', preset: 'Säge-Lead' }, squarelead: { device: 'synth', preset: 'Rechteck-Lead' },
      bell: { device: 'rompler', preset: 'FM-Glocke' }, orchhit: { device: 'rompler', preset: 'Orchester-Hit' } },
    pad: { choir: { device: 'rompler', preset: 'Chor-Aah' }, strings: { device: 'rompler', preset: 'Streicher-ROM' },
      darkpad: { device: 'synth', preset: 'Dunkel-Pad' } },
    vox: { robot: { device: 'vox', preset: 'Kommando' } }
  };

  // ---------- API ----------
  var MEL_DEV = ['synth', 'guitar', 'rompler', 'acoustic'];
  function forTrack(role) {
    if (role === 'drums') return ['drum'];
    if (role === 'vox') return ['vox'];
    var out = [];
    for (var k in TYPES) if (TYPES[k].tracks.indexOf(role) >= 0) out.push(k);
    return out.length ? out : MEL_DEV.slice();
  }
  var V1_IDS = { drums: 1, bass: 1, riff: 1, lead: 1, pad: 1, vox: 1 };
  function roleOf(track) { return track.role || (V1_IDS[track.id] ? track.id : (track.kind === 'drums' ? 'drums' : 'lead')); }
  function kindOf(track) { return track.kind || (roleOf(track) === 'drums' ? 'drums' : 'notes'); }
  // Erlaubte Geräte einer Spur (v1: id als Rolle; v2: kind/role)
  function allowed(track) {
    if (!track || typeof track !== 'object') return MEL_DEV.slice();
    if (kindOf(track) === 'drums') return ['drum'];
    if (roleOf(track) === 'vox') return ['vox'];
    return MEL_DEV.slice();
  }
  function firstPreset(dev) { var p = PRESETS[dev]; return p ? Object.keys(p)[0] : null; }
  var ROLE_DEF = { perc: { device: 'drum', preset: 'Akustik-Kit' }, fx: { device: 'synth', preset: 'Puls-Arp' } };
  function legacyFor(track, al) {
    var role = roleOf(track), map = LEGACY[role] || (kindOf(track) === 'drums' ? LEGACY.drums : null), ins = track.instrument;
    if (map && map[ins] && al.indexOf(map[ins].device) >= 0) return map[ins];
    if (ROLE_DEF[role] && al.indexOf(ROLE_DEF[role].device) >= 0) return ROLE_DEF[role];
    if (map) { var k = Object.keys(map)[0]; if (k && al.indexOf(map[k].device) >= 0) return map[k]; }
    return { device: al[0], preset: firstPreset(al[0]) };
  }
  function defaults(type) { var Ty = TYPES[type]; return Ty ? fill(Ty.params, {}) : {}; }
  function normFx(list) {
    if (!Array.isArray(list)) return [];
    for (var i = 0; i < list.length; i++) {
      var e = list[i];
      if (e && typeof e === 'object' && IG.FX && typeof IG.FX.normalize === 'function') { try { IG.FX.normalize(e); } catch (er) { /* */ } }
    }
    return list;
  }
  // Füllt fehlende Felder; idempotent; mutiert und liefert track
  function resolve(track) {
    if (!track || typeof track !== 'object') return track;
    var al = allowed(track);
    if (!track.device || al.indexOf(track.device) < 0 || !TYPES[track.device]) {
      var leg = legacyFor(track, al);
      track.device = al.indexOf(leg.device) >= 0 ? leg.device : al[0];
      if (!(track.preset && PRESETS[track.device] && PRESETS[track.device][track.preset])) {
        track.preset = leg.device === track.device ? leg.preset : firstPreset(track.device);
      }
    }
    if (track.preset == null) track.preset = firstPreset(track.device);
    var pre = PRESETS[track.device] && PRESETS[track.device][track.preset];
    var schema = TYPES[track.device].params;
    var base = pre ? fill(schema, pre.params) : null;
    track.params = fill(schema, track.params && typeof track.params === 'object' ? track.params : null, base);
    if (!Array.isArray(track.fx)) track.fx = pre && pre.fx ? clone(pre.fx) : [];
    normFx(track.fx);
    return track;
  }
  function applyPreset(track, deviceType, presetName) {
    if (!track || typeof track !== 'object') return track;
    var dev = TYPES[deviceType] ? deviceType : (track.device && TYPES[track.device] ? track.device : allowed(track)[0]);
    var pre = PRESETS[dev] && PRESETS[dev][presetName];
    track.device = dev;
    track.preset = presetName != null ? presetName : firstPreset(dev);
    track.params = fill(TYPES[dev].params, pre ? pre.params : {});
    if (pre && pre.fx) track.fx = normFx(clone(pre.fx));
    else if (!Array.isArray(track.fx)) track.fx = [];
    return track;
  }

  IG.Devices = {
    TYPES: TYPES,
    PRESETS: PRESETS,
    LEGACY: LEGACY,
    resolve: resolve,
    applyPreset: applyPreset,
    defaults: defaults,
    forTrack: forTrack,
    allowed: allowed,
    fill: fill,
    hasPM: !!PM
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = IG.Devices;
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this));
