// IG.FX – Insert-Effekte (Schema + Fabrik). Kein DOM-Zugriff beim Laden (in Node testbar).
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
  // Vollständige Parameter: params > base > def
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

  // ---------- Kurven ----------
  var CURVES = {};
  function th(k, x) { return Math.tanh(k * x); }
  function shapeVal(key, x) {
    if (key.indexOf('bits') === 0) { var L = Math.pow(2, Math.max(1, Number(key.slice(4)) || 6) - 1); return Math.round(x * L) / L; }
    switch (key) {
      case 'od': return th(2, x) / th(2, 1);
      case 'sat': return th(3, x) / th(3, 1);                      // Kleinsignal-Steigung 3/tanh(3) = SAT_SLOPE
      case 'dist': { var b = 0.1, k = 6, tb = th(k, b); return (th(k, x + b) - tb) / (1 + tb); }
      case 'fuzz': return x > 0 ? 1 - Math.exp(-8 * x) : -(1 - Math.exp(4 * x)) * 0.85;
      case 'rect': return Math.abs(th(3, x)) * 1.4 - 0.7;
      case 'clip': return Math.max(-1, Math.min(1, 3 * x));
      case 'amp': { var o = 0.15, kk = 5, ref = th(kk, 1 + o) - th(kk, o); return (th(kk, x + o) - th(kk, o)) / ref; }
      default: return th(2, x) / th(2, 1);
    }
  }
  function curve(key) {
    if (CURVES[key]) return CURVES[key];
    var n = 2048, c = new Float32Array(n);
    for (var i = 0; i < n; i++) c[i] = shapeVal(key, i / (n - 1) * 2 - 1);
    CURVES[key] = c;
    return c;
  }
  var SAT_SLOPE = 3 / Math.tanh(3);

  // Impulsantwort: Early Reflections + dunkler werdender Ausklang (≤ 2,5 s)
  var IR_TYPES = {
    raum: { pre: 0.003, er: 10, erSpan: 0.025, erLvl: 0.8, decay: 5, bright: 0.8, dark: 0.3 },
    halle: { pre: 0.02, er: 14, erSpan: 0.08, erLvl: 0.6, decay: 4.5, bright: 0.6, dark: 0.08 },
    platte: { pre: 0.001, er: 0, erSpan: 0.005, erLvl: 0, decay: 4, bright: 0.95, dark: 0.35 },
    gated: { pre: 0.003, er: 16, erSpan: 0.02, erLvl: 0.7, decay: 1, bright: 0.9, dark: 0.45, flat: true }
  };
  function makeIR(ctx, type, size, damp) {
    var o = IR_TYPES[type] || IR_TYPES.halle, sr = ctx.sampleRate;
    var secs = o.flat ? Math.min(0.45, 0.12 + size * 0.15) : Math.min(2.5, Math.max(0.2, size));
    var len = Math.max(64, Math.floor(sr * secs)), buf = ctx.createBuffer(2, len, sr);
    var bright = o.bright * (1 - damp * 0.6), dark = o.dark * (1 - damp * 0.8) + 0.02;
    var pre = Math.floor(sr * o.pre);
    for (var ch = 0; ch < 2; ch++) {
      var d = buf.getChannelData(ch), i;
      for (i = 0; i < o.er; i++) {
        var tt = pre + Math.floor(sr * (0.002 + Math.random() * o.erSpan));
        var amp = (Math.random() < 0.5 ? -1 : 1) * (0.9 - 0.6 * i / o.er) * o.erLvl;
        for (var s = 0; s < 3 && tt + s < len; s++) d[tt + s] += amp * (1 - s * 0.3);
      }
      var ts = Math.min(len - 1, pre + Math.floor(sr * o.erSpan * 0.4)), y = 0, span = len - ts;
      for (i = ts; i < len; i++) {
        var x = (i - ts) / span, a = bright * (1 - x) + dark * x;
        y += ((Math.random() * 2 - 1) - y) * a;
        var fade = Math.min(1, (i - ts) / (sr * 0.012));
        var env = o.flat ? (1 - Math.pow(x, 6)) : Math.exp(-x * o.decay) * (1 - x);
        d[i] += y * Math.pow((2 - a) / a, 0.35) * env * fade * 0.5;
      }
    }
    return buf;
  }

  var SYNC_OPTS = [['aus', 'Frei'], ['1/16', '1/16'], ['1/8T', '1/8 Triole'], ['1/8', '1/8'], ['1/8.', '1/8 punktiert'],
    ['1/4T', '1/4 Triole'], ['1/4', '1/4'], ['1/4.', '1/4 punktiert'], ['1/2', '1/2']];
  var BEATS = { '1/16': 0.25, '1/8T': 1 / 3, '1/8': 0.5, '1/8.': 0.75, '1/4T': 2 / 3, '1/4': 1, '1/4.': 1.5, '1/2': 2 };
  var WAVE_OPTS = [['sine', 'Sinus'], ['triangle', 'Dreieck'], ['square', 'Rechteck'], ['sawtooth', 'Säge']];
  function bpmOf(env) { var b = env && env.bpm; return (typeof b === 'number' && b > 20) ? b : 120; }
  function dbToLin(db) { return Math.pow(10, db / 20); }

  // ---------- Instanz-Helfer ----------
  function H(ctx) { this.ctx = ctx; this.nodes = []; this.oscs = []; }
  H.prototype.add = function (n) { this.nodes.push(n); return n; };
  H.prototype.G = function (v) { var n = this.ctx.createGain(); n.gain.value = v; return this.add(n); };
  H.prototype.BQ = function (type, f, q, gain) {
    var b = this.ctx.createBiquadFilter(); b.type = type; b.frequency.value = f;
    if (q != null) b.Q.value = q; if (gain != null) b.gain.value = gain; return this.add(b);
  };
  H.prototype.WS = function (key, os) { var w = this.ctx.createWaveShaper(); w.curve = curve(key); w.oversample = os || 'none'; return this.add(w); };
  H.prototype.D = function (max, t) { var d = this.ctx.createDelay(max); d.delayTime.value = t; return this.add(d); };
  H.prototype.OSC = function (type, f) {
    var o = this.ctx.createOscillator(); o.type = type; o.frequency.value = f; o.start(0);
    this.oscs.push(o); return this.add(o);
  };
  H.prototype.PAN = function (p) {
    if (this.ctx.createStereoPanner) { var s = this.ctx.createStereoPanner(); s.pan.value = p; return this.add(s); }
    return this.G(1);
  };
  H.prototype.SPLIT = function () { return this.add(this.ctx.createChannelSplitter(2)); };
  H.prototype.MERGE = function () { return this.add(this.ctx.createChannelMerger(2)); };
  H.prototype.CONV = function () { return this.add(this.ctx.createConvolver()); };
  H.prototype.COMP = function () { return this.add(this.ctx.createDynamicsCompressor()); };
  H.prototype.sp = function (param, v, imm) {
    if (typeof v !== 'number' || !isFinite(v)) return;
    if (imm) { try { param.cancelScheduledValues(0); } catch (e) { /* */ } param.value = v; return; }
    var now = this.ctx.currentTime;
    param.cancelScheduledValues(now);
    param.setTargetAtTime(v, now, 0.015);
  };
  H.prototype.dispose = function () {
    this.oscs.forEach(function (o) { try { o.stop(); } catch (e) { /* */ } });
    this.nodes.forEach(function (n) { try { n.disconnect(); } catch (e) { /* */ } });
    this.nodes = []; this.oscs = [];
  };
  function chain() {
    for (var i = 0; i < arguments.length - 1; i++) arguments[i].connect(arguments[i + 1]);
    return arguments[arguments.length - 1];
  }
  // Dry/Wet-Gerüst
  function dw(h) { var io = { inp: h.G(1), out: h.G(1), dry: h.G(1), wet: h.G(0) }; chain(io.inp, io.dry, io.out); io.wet.connect(io.out); return io; }

  var CAB = {
    '4x12': [4200, 0.9, 6000, 1000, 0], '2x12': [5000, 0.8, 7000, 1800, 1.5],
    '1x12': [3500, 1.3, 5500, 1500, 3], 'aus': [15000, 0.7, 19000, 1000, 0]
  };
  var CAB_OPTS = [['4x12', '4x12 geschlossen'], ['2x12', '2x12 offen'], ['1x12', '1x12 Combo'], ['aus', 'Aus (DI)']];

  // ---------- Effekt-Typen ----------
  var TYPES = {
    dist: {
      label: 'Verzerrer',
      params: [
        S('mode', 'Art', 'Verzerrung', [['od', 'Overdrive'], ['dist', 'Distortion'], ['fuzz', 'Fuzz'], ['rect', 'Gleichrichter'], ['clip', 'Hartclip']], 'dist'),
        R('drive', 'Drive', 'Verzerrung', 0, 1, 0.5),
        R('mid', 'Mitten-Boost', 'Klang', 0, 12, 3, 'dB', 'lin', 0.5),
        R('tone', 'Tone', 'Klang', 500, 12000, 4000, 'Hz', 'log', 10),
        R('mix', 'Mix', 'Ausgang', 0, 1, 1, '%'),
        R('level', 'Pegel', 'Ausgang', 0, 1, 0.6)
      ],
      build: function (h) {
        var io = dw(h), pre = h.G(1), ws = h.WS('dist'), pk = h.BQ('peaking', 900, 0.8, 3), lp = h.BQ('lowpass', 4000, 0.7);
        chain(io.inp, h.BQ('highpass', 30, 0.7), pk, pre, ws, h.BQ('highpass', 25, 0.7), lp, io.wet);
        var mode = null;
        return { input: io.inp, output: io.out, set: function (p, env, imm) {
          if (p.mode !== mode) { mode = p.mode; ws.curve = curve(mode); }
          h.sp(pre.gain, 1 + p.drive * p.drive * (mode === 'fuzz' ? 120 : 50), imm);
          h.sp(pk.gain, p.mid, imm); h.sp(lp.frequency, p.tone, imm);
          var L = p.level / 0.6;
          h.sp(io.wet.gain, p.mix * 0.3 * L, imm); h.sp(io.dry.gain, (1 - p.mix) * L, imm);
        } };
      }
    },
    amp: {
      label: 'Röhren-Amp',
      params: [
        R('gain', 'Gain', 'Vorstufe', 0, 1, 0.6),
        R('bass', 'Bass', 'Klangregelung', -12, 12, 0, 'dB', 'lin', 0.5),
        R('mid', 'Mitten', 'Klangregelung', -12, 12, 0, 'dB', 'lin', 0.5),
        R('treble', 'Höhen', 'Klangregelung', -12, 12, 0, 'dB', 'lin', 0.5),
        R('presence', 'Präsenz', 'Klangregelung', -12, 12, 0, 'dB', 'lin', 0.5),
        S('cab', 'Box', 'Box', CAB_OPTS, '4x12'),
        R('level', 'Pegel', 'Ausgang', 0, 1, 0.6)
      ],
      build: function (h) {
        var inp = h.G(1), out = h.G(1), pre1 = h.G(1), pre2 = h.G(1);
        var bass = h.BQ('lowshelf', 120, null, 0), mid = h.BQ('peaking', 600, 1, 0), tre = h.BQ('highshelf', 3200, null, 0),
          pres = h.BQ('peaking', 4500, 1.2, 0), lp1 = h.BQ('lowpass', 4200, 0.9), lp2 = h.BQ('lowpass', 6000, 0.6), cpk = h.BQ('peaking', 1000, 1, 0);
        chain(inp, h.BQ('highpass', 90, 0.7), pre1, h.WS('amp', '2x'), h.BQ('highpass', 80, 0.7), pre2, h.WS('od', '2x'),
          bass, mid, tre, pres, lp1, lp2, cpk, out);
        return { input: inp, output: out, set: function (p, env, imm) {
          var g = p.gain, a = 1 + 30 * g * g, b = 1 + 3 * g, est = Math.min(1, 0.3 * a * b);
          h.sp(pre1.gain, a, imm); h.sp(pre2.gain, b, imm);
          h.sp(bass.gain, p.bass, imm); h.sp(mid.gain, p.mid, imm); h.sp(tre.gain, p.treble, imm); h.sp(pres.gain, p.presence, imm);
          var c = CAB[p.cab] || CAB['4x12'];
          h.sp(lp1.frequency, c[0], imm); h.sp(lp1.Q, c[1], imm); h.sp(lp2.frequency, c[2], imm);
          h.sp(cpk.frequency, c[3], imm); h.sp(cpk.gain, c[4], imm);
          h.sp(out.gain, p.level / 0.6 * 0.3 / est, imm);
        } };
      }
    },
    eq: {
      label: '3-Band-EQ',
      params: [
        R('lowcut', 'Low-Cut', 'Filter', 20, 500, 20, 'Hz', 'log', 1),
        R('low.freq', 'Bass-Frequenz', 'Bass', 40, 500, 120, 'Hz', 'log', 1),
        R('low.gain', 'Bass', 'Bass', -15, 15, 0, 'dB', 'lin', 0.5),
        R('mid.freq', 'Mitten-Frequenz', 'Mitten', 200, 6000, 1000, 'Hz', 'log', 10),
        R('mid.gain', 'Mitten', 'Mitten', -15, 15, 0, 'dB', 'lin', 0.5),
        R('mid.q', 'Güte', 'Mitten', 0.3, 6, 1, '', 'log', 0.1),
        R('high.freq', 'Höhen-Frequenz', 'Höhen', 2000, 16000, 8000, 'Hz', 'log', 10),
        R('high.gain', 'Höhen', 'Höhen', -15, 15, 0, 'dB', 'lin', 0.5),
        R('highcut', 'High-Cut', 'Filter', 2000, 20000, 20000, 'Hz', 'log', 10),
        R('level', 'Ausgang', 'Ausgang', -12, 12, 0, 'dB', 'lin', 0.5)
      ],
      build: function (h) {
        var inp = h.G(1), hp = h.BQ('highpass', 20, 0.7), lo = h.BQ('lowshelf', 120, null, 0), mi = h.BQ('peaking', 1000, 1, 0),
          hi = h.BQ('highshelf', 8000, null, 0), lp = h.BQ('lowpass', 20000, 0.7), out = h.G(1);
        chain(inp, hp, lo, mi, hi, lp, out);
        return { input: inp, output: out, set: function (p, env, imm) {
          h.sp(hp.frequency, p.lowcut, imm); h.sp(lo.frequency, p['low.freq'], imm); h.sp(lo.gain, p['low.gain'], imm);
          h.sp(mi.frequency, p['mid.freq'], imm); h.sp(mi.gain, p['mid.gain'], imm); h.sp(mi.Q, p['mid.q'], imm);
          h.sp(hi.frequency, p['high.freq'], imm); h.sp(hi.gain, p['high.gain'], imm);
          h.sp(lp.frequency, Math.min(p.highcut, 20000), imm); h.sp(out.gain, dbToLin(p.level), imm);
        } };
      }
    },
    comp: {
      label: 'Kompressor',
      params: [
        R('threshold', 'Schwelle', 'Dynamik', -60, 0, -18, 'dB', 'lin', 0.5),
        R('ratio', 'Ratio', 'Dynamik', 1, 20, 4, '', 'lin', 0.1),
        R('attack', 'Attack', 'Zeit', 0.1, 100, 10, 'ms', 'log', 0.1),
        R('release', 'Release', 'Zeit', 10, 1000, 150, 'ms', 'log', 1),
        R('knee', 'Knie', 'Dynamik', 0, 30, 6, 'dB', 'lin', 0.5),
        R('makeup', 'Make-up', 'Ausgang', -12, 12, 0, 'dB', 'lin', 0.5),
        R('mix', 'Mix (parallel)', 'Ausgang', 0, 1, 1, '%')
      ],
      build: function (h) {
        var io = dw(h), c = h.COMP(), mk = h.G(1);
        chain(io.inp, c, mk, io.wet);
        return { input: io.inp, output: io.out, set: function (p, env, imm) {
          h.sp(c.threshold, p.threshold, imm); h.sp(c.ratio, p.ratio, imm); h.sp(c.knee, p.knee, imm);
          h.sp(c.attack, p.attack / 1000, imm); h.sp(c.release, p.release / 1000, imm);
          h.sp(mk.gain, dbToLin(p.makeup), imm); h.sp(io.wet.gain, p.mix, imm); h.sp(io.dry.gain, 1 - p.mix, imm);
        } };
      }
    },
    chorus: {
      label: 'Chorus',
      params: [
        R('rate', 'Rate', 'Modulation', 0.05, 5, 0.4, 'Hz', 'log', 0.01),
        R('depth', 'Tiefe', 'Modulation', 0, 10, 3, 'ms', 'lin', 0.1),
        R('delay', 'Verzögerung', 'Modulation', 5, 30, 15, 'ms', 'lin', 0.5),
        R('spread', 'Stereo-Breite', 'Ausgang', 0, 1, 0.8),
        R('mix', 'Mix', 'Ausgang', 0, 1, 0.5, '%')
      ],
      build: function (h) {
        var io = dw(h), v = [];
        for (var i = 0; i < 2; i++) {
          var d = h.D(0.1, 0.015), o = h.OSC('sine', 0.4), lg = h.G(0.003), pn = h.PAN(i ? 0.8 : -0.8);
          chain(o, lg, d.delayTime); chain(io.inp, d, pn, io.wet);
          v.push({ d: d, o: o, lg: lg, pn: pn });
        }
        return { input: io.inp, output: io.out, set: function (p, env, imm) {
          var base = Math.max(p.delay, p.depth + 1) / 1000;
          v.forEach(function (x, i) {
            h.sp(x.d.delayTime, base * (i ? 1.18 : 1), imm); h.sp(x.lg.gain, p.depth / 1000, imm);
            h.sp(x.o.frequency, p.rate * (i ? 1.13 : 1), imm);
            if (x.pn.pan) h.sp(x.pn.pan, (i ? 1 : -1) * p.spread, imm);
          });
          h.sp(io.wet.gain, p.mix * 0.8, imm); h.sp(io.dry.gain, 1 - p.mix * 0.4, imm);
        } };
      }
    },
    flanger: {
      label: 'Flanger',
      params: [
        R('rate', 'Rate', 'Modulation', 0.02, 5, 0.2, 'Hz', 'log', 0.01),
        R('depth', 'Tiefe', 'Modulation', 0, 1, 0.6),
        R('delay', 'Verzögerung', 'Modulation', 3, 15, 5, 'ms', 'lin', 0.1),
        R('feedback', 'Resonanz', 'Klang', -0.9, 0.9, 0.5, '', 'lin', 0.01),
        R('mix', 'Mix', 'Ausgang', 0, 1, 0.5, '%')
      ],
      build: function (h) {
        var io = dw(h), d = h.D(0.05, 0.005), fb = h.G(0.5), o = h.OSC('sine', 0.2), lg = h.G(0.002);
        chain(o, lg, d.delayTime); chain(io.inp, d, io.wet);
        chain(d, h.BQ('highpass', 60, 0.7), fb, d);          // Schleife: |fb| ≤ 0,9 < 1
        return { input: io.inp, output: io.out, set: function (p, env, imm) {
          var base = p.delay / 1000;
          h.sp(d.delayTime, base, imm); h.sp(lg.gain, p.depth * base * 0.6, imm); h.sp(o.frequency, p.rate, imm);
          h.sp(fb.gain, Math.max(-0.9, Math.min(0.9, p.feedback)), imm);
          h.sp(io.wet.gain, p.mix * 0.7, imm); h.sp(io.dry.gain, 1 - p.mix * 0.3, imm);
        } };
      }
    },
    phaser: {
      label: 'Phaser',
      params: [
        R('rate', 'Rate', 'Modulation', 0.02, 5, 0.3, 'Hz', 'log', 0.01),
        R('depth', 'Tiefe', 'Modulation', 0, 1, 0.7),
        R('freq', 'Frequenz', 'Klang', 200, 4000, 800, 'Hz', 'log', 10),
        R('feedback', 'Resonanz', 'Klang', 0, 0.85, 0.4, '', 'lin', 0.01),
        S('stages', 'Stufen', 'Klang', [['4', '4'], ['6', '6'], ['8', '8']], '6'),
        R('mix', 'Mix', 'Ausgang', 0, 1, 0.5, '%')
      ],
      build: function (h) {
        var io = dw(h), sumIn = h.G(1), aps = [], o = h.OSC('sine', 0.3), lg = h.G(400), taps = {}, wsum = h.G(1);
        var fb = h.G(0.4), fbd = h.D(0.01, 0.0001);
        io.inp.connect(sumIn);
        var prev = sumIn;
        for (var i = 0; i < 8; i++) { var ap = h.BQ('allpass', 800, 0.6); prev.connect(ap); lg.connect(ap.frequency); aps.push(ap); prev = ap; }
        o.connect(lg);
        ['4', '6', '8'].forEach(function (k) { taps[k] = h.G(0); aps[Number(k) - 1].connect(taps[k]); taps[k].connect(wsum); });
        wsum.connect(io.wet);
        chain(wsum, fb, fbd, sumIn);                          // Allpässe = Verstärkung 1, Schleife = fb ≤ 0,85
        return { input: io.inp, output: io.out, set: function (p, env, imm) {
          aps.forEach(function (ap) { h.sp(ap.frequency, p.freq, imm); });
          h.sp(lg.gain, p.freq * p.depth * 0.85, imm); h.sp(o.frequency, p.rate, imm);
          h.sp(fb.gain, Math.min(0.85, p.feedback), imm);
          ['4', '6', '8'].forEach(function (k) { h.sp(taps[k].gain, p.stages === k ? 1 : 0, imm); });
          h.sp(io.wet.gain, p.mix, imm); h.sp(io.dry.gain, 1 - p.mix * 0.5, imm);
        } };
      }
    },
    tremolo: {
      label: 'Tremolo / Auto-Pan',
      params: [
        R('rate', 'Rate', 'Modulation', 0.1, 20, 5, 'Hz', 'log', 0.01),
        S('sync', 'Tempo-Sync', 'Modulation', [['aus', 'Frei'], ['1/4', '1/4'], ['1/8', '1/8'], ['1/8T', '1/8 Triole'], ['1/16', '1/16']], 'aus'),
        R('depth', 'Tiefe', 'Modulation', 0, 1, 0.5),
        S('wave', 'Wellenform', 'Modulation', WAVE_OPTS.slice(0, 3), 'sine'),
        T('pan', 'Auto-Pan', 'Modus', 0)
      ],
      build: function (h) {
        var inp = h.G(1), vca = h.G(1), pn = h.PAN(0), out = h.G(1), o = h.OSC('sine', 5), la = h.G(0), lp = h.G(0);
        chain(inp, vca, pn, out); chain(o, la, vca.gain); o.connect(lp); if (pn.pan) lp.connect(pn.pan);
        return { input: inp, output: out, set: function (p, env, imm) {
          var rate = p.sync !== 'aus' && BEATS[p.sync] ? bpmOf(env) / 60 / BEATS[p.sync] : p.rate;
          if (o.type !== p.wave) o.type = p.wave;
          h.sp(o.frequency, rate, imm);
          if (p.pan) { h.sp(vca.gain, 1, imm); h.sp(la.gain, 0, imm); h.sp(lp.gain, p.depth, imm); }
          else { h.sp(vca.gain, 1 - p.depth / 2, imm); h.sp(la.gain, p.depth / 2, imm); h.sp(lp.gain, 0, imm); }
        } };
      }
    },
    delay: {
      label: 'Delay',
      params: [
        S('sync', 'Tempo-Sync', 'Zeit', SYNC_OPTS, '1/8.'),
        R('time', 'Zeit (frei)', 'Zeit', 10, 2000, 375, 'ms', 'log', 1),
        R('feedback', 'Feedback', 'Rückkopplung', 0, 0.95, 0.4, '', 'lin', 0.01),
        R('tone', 'Tone', 'Rückkopplung', 500, 12000, 3500, 'Hz', 'log', 10),
        R('lowcut', 'Low-Cut', 'Rückkopplung', 20, 1000, 150, 'Hz', 'log', 1),
        R('dirt', 'Sättigung', 'Rückkopplung', 0, 1, 0),
        T('pingpong', 'Ping-Pong', 'Stereo', 1),
        R('mix', 'Mix', 'Ausgang', 0, 1, 0.3, '%')
      ],
      build: function (h) {
        var io = dw(h), dIn = h.G(1);
        dIn.channelCount = 1; dIn.channelCountMode = 'explicit'; dIn.channelInterpretation = 'speakers';
        var dL = h.D(3, 0.375), dR = h.D(3, 0.375), merge = h.MERGE();
        var fL = h.G(0), fR = h.G(1), lp = h.BQ('lowpass', 3500, 0.7), hp = h.BQ('highpass', 150, 0.7);
        var pre = h.G(1), ws = h.WS('sat'), post = h.G(1 / SAT_SLOPE), fb = h.G(0.4);
        var rL = h.G(1), rR = h.G(0);
        chain(io.inp, dIn, dL); dL.connect(dR);
        dL.connect(merge, 0, 0); dR.connect(rR); dL.connect(rL);
        rR.connect(merge, 0, 1); rL.connect(merge, 0, 1);
        dL.connect(fL); dR.connect(fR); fL.connect(lp); fR.connect(lp);
        chain(lp, hp, pre, ws, post, fb, dL);                 // Schleife: fb · (Kurvensteigung·Ausgleich = 1) < 1
        merge.connect(io.wet);
        return { input: io.inp, output: io.out, set: function (p, env, imm) {
          var t = p.sync !== 'aus' && BEATS[p.sync] ? BEATS[p.sync] * 60 / bpmOf(env) : p.time / 1000;
          t = Math.max(0.01, Math.min(2.9, t));
          h.sp(dL.delayTime, t, imm); h.sp(dR.delayTime, t, imm);
          var pp = p.pingpong ? 1 : 0;
          h.sp(fL.gain, 1 - pp, imm); h.sp(fR.gain, pp, imm); h.sp(rL.gain, 1 - pp, imm); h.sp(rR.gain, pp, imm);
          h.sp(lp.frequency, p.tone, imm); h.sp(hp.frequency, p.lowcut, imm);
          var dp = 1 + p.dirt * 4;
          h.sp(pre.gain, dp, imm); h.sp(post.gain, 1 / (dp * SAT_SLOPE), imm);
          h.sp(fb.gain, Math.min(0.95, p.feedback), imm);
          h.sp(io.wet.gain, p.mix, imm); h.sp(io.dry.gain, 1 - p.mix * 0.3, imm);
        } };
      }
    },
    reverb: {
      label: 'Hall',
      params: [
        S('type', 'Typ', 'Raum', [['raum', 'Raum'], ['halle', 'Halle'], ['platte', 'Platte'], ['gated', 'Gated']], 'halle'),
        R('size', 'Größe / Länge', 'Raum', 0.2, 2.5, 1.6, 's', 'lin', 0.1),
        R('predelay', 'Pre-Delay', 'Raum', 0, 120, 15, 'ms', 'lin', 1),
        R('damp', 'Dämpfung', 'Klang', 0, 1, 0.5),
        R('lowcut', 'Low-Cut', 'Klang', 20, 800, 150, 'Hz', 'log', 1),
        R('mix', 'Mix', 'Ausgang', 0, 1, 0.3, '%')
      ],
      build: function (h) {
        var io = dw(h), hp = h.BQ('highpass', 150, 0.7), pd = h.D(0.2, 0.015), cv = h.CONV(), key = null;
        chain(io.inp, hp, pd, cv, io.wet);
        return { input: io.inp, output: io.out, set: function (p, env, imm) {
          var k = p.type + '|' + Math.round(p.size * 10) + '|' + Math.round(p.damp * 10);
          if (k !== key) { key = k; try { cv.buffer = makeIR(h.ctx, p.type, Math.round(p.size * 10) / 10, Math.round(p.damp * 10) / 10); } catch (e) { /* */ } }
          h.sp(pd.delayTime, p.predelay / 1000, imm); h.sp(hp.frequency, p.lowcut, imm);
          h.sp(io.wet.gain, p.mix * 1.2, imm); h.sp(io.dry.gain, 1 - p.mix * 0.4, imm);
        } };
      }
    },
    crush: {
      label: 'Bitcrusher',
      params: [
        R('bits', 'Bits', 'Lo-Fi', 1, 16, 6, '', 'lin', 1),
        R('rate', 'Samplerate', 'Lo-Fi', 500, 44100, 11025, 'Hz', 'log', 1),
        R('drive', 'Drive', 'Lo-Fi', 0, 1, 0.3),
        R('mix', 'Mix', 'Ausgang', 0, 1, 0.5, '%'),
        R('level', 'Pegel', 'Ausgang', 0, 1, 0.8)
      ],
      build: function (h) {
        var io = dw(h), pre = h.G(1), ws = h.WS('bits6'), am = h.G(0.5), sq = h.OSC('square', 11025), sg = h.G(0.5), bits = 6;
        chain(sq, sg, am.gain); chain(io.inp, pre, ws, am, h.BQ('highpass', 30, 0.7), io.wet);
        return { input: io.inp, output: io.out, set: function (p, env, imm) {
          var b = Math.round(p.bits);
          if (b !== bits) { bits = b; ws.curve = curve('bits' + b); }
          var off = p.rate >= 40000;
          h.sp(sq.frequency, Math.min(p.rate, 22000), imm);
          h.sp(am.gain, off ? 1 : 0.5, imm); h.sp(sg.gain, off ? 0 : 0.5, imm);
          h.sp(pre.gain, 1 + p.drive * 3, imm);
          var L = p.level / 0.8, comp = (off ? 1 : 1.6) / (1 + p.drive * 1.5);
          h.sp(io.wet.gain, p.mix * L * comp, imm); h.sp(io.dry.gain, (1 - p.mix) * L, imm);
        } };
      }
    },
    ringmod: {
      label: 'Ringmodulator',
      params: [
        R('freq', 'Frequenz', 'Träger', 20, 2000, 300, 'Hz', 'log', 1),
        S('wave', 'Wellenform', 'Träger', WAVE_OPTS, 'sine'),
        R('lfo.rate', 'Drift-Rate', 'Modulation', 0.01, 10, 0.5, 'Hz', 'log', 0.01),
        R('lfo.depth', 'Drift-Tiefe', 'Modulation', 0, 1200, 0, '', 'lin', 1),
        R('mix', 'Mix', 'Ausgang', 0, 1, 0.5, '%')
      ],
      build: function (h) {
        var io = dw(h), ring = h.G(0), car = h.OSC('sine', 300), lfo = h.OSC('sine', 0.5), lg = h.G(0);
        car.connect(ring.gain); chain(lfo, lg, car.detune); chain(io.inp, ring, io.wet);
        return { input: io.inp, output: io.out, set: function (p, env, imm) {
          if (car.type !== p.wave) car.type = p.wave;
          h.sp(car.frequency, p.freq, imm); h.sp(lfo.frequency, p['lfo.rate'], imm); h.sp(lg.gain, p['lfo.depth'], imm);
          h.sp(io.wet.gain, p.mix * 1.2, imm); h.sp(io.dry.gain, 1 - p.mix, imm);
        } };
      }
    },
    filter: {
      label: 'Auto-Filter / Wah',
      params: [
        S('type', 'Filtertyp', 'Filter', [['lp', 'Tiefpass'], ['bp', 'Bandpass (Wah)'], ['hp', 'Hochpass']], 'lp'),
        R('cutoff', 'Frequenz', 'Filter', 40, 16000, 1200, 'Hz', 'log', 1),
        R('reso', 'Resonanz', 'Filter', 0, 1, 0.4),
        R('drive', 'Drive', 'Filter', 0, 1, 0),
        R('lfo.rate', 'LFO-Rate', 'Modulation', 0.02, 10, 1, 'Hz', 'log', 0.01),
        S('sync', 'Tempo-Sync', 'Modulation', [['aus', 'Frei'], ['1/2', '1/2'], ['1/4', '1/4'], ['1/8', '1/8'], ['1/16', '1/16']], 'aus'),
        R('lfo.depth', 'LFO-Tiefe', 'Modulation', 0, 1, 0.5),
        S('lfo.wave', 'LFO-Welle', 'Modulation', WAVE_OPTS, 'sine'),
        R('mix', 'Mix', 'Ausgang', 0, 1, 1, '%')
      ],
      build: function (h) {
        var io = dw(h), pre = h.G(0.3), ws = h.WS('od'), post = h.G(1), f = h.BQ('lowpass', 1200, 2), o = h.OSC('sine', 1), lg = h.G(0);
        chain(io.inp, pre, ws, post, f, io.wet); chain(o, lg, f.detune);
        var OD = 2 / Math.tanh(2);
        return { input: io.inp, output: io.out, set: function (p, env, imm) {
          var ty = { lp: 'lowpass', bp: 'bandpass', hp: 'highpass' }[p.type] || 'lowpass';
          if (f.type !== ty) f.type = ty;
          if (o.type !== p['lfo.wave']) o.type = p['lfo.wave'];
          var rate = p.sync !== 'aus' && BEATS[p.sync] ? bpmOf(env) / 60 / BEATS[p.sync] : p['lfo.rate'];
          var pg = 0.3 + p.drive * 6;
          h.sp(pre.gain, pg, imm); h.sp(post.gain, 1 / (pg * OD) * (1 + p.drive), imm);
          h.sp(f.frequency, p.cutoff, imm); h.sp(f.Q, 0.5 + p.reso * p.reso * 18, imm);
          h.sp(o.frequency, rate, imm); h.sp(lg.gain, p['lfo.depth'] * 3600, imm);
          h.sp(io.wet.gain, p.mix, imm); h.sp(io.dry.gain, 1 - p.mix, imm);
        } };
      }
    },
    widener: {
      label: 'Stereo-Verbreiterung',
      params: [
        R('width', 'Breite', 'Stereo', 0, 2, 1.4, '', 'lin', 0.01),
        R('haas', 'Haas-Verzögerung', 'Stereo', 0, 30, 0, 'ms', 'lin', 0.5),
        R('level', 'Pegel', 'Ausgang', 0, 1, 1)
      ],
      build: function (h) {
        var inp = h.G(1), sp = h.SPLIT(), m1 = h.MERGE(), sp2 = h.SPLIT(), m2 = h.MERGE(), d = h.D(0.05, 0), out = h.G(1);
        var LL = h.G(1), RR = h.G(1), LR = h.G(0), RL = h.G(0);
        inp.connect(sp);
        sp.connect(LL, 0); sp.connect(LR, 0); sp.connect(RR, 1); sp.connect(RL, 1);
        LL.connect(m1, 0, 0); RL.connect(m1, 0, 0); RR.connect(m1, 0, 1); LR.connect(m1, 0, 1);
        m1.connect(sp2); sp2.connect(m2, 0, 0); sp2.connect(d, 1); d.connect(m2, 0, 1); m2.connect(out);
        return { input: inp, output: out, set: function (p, env, imm) {
          var w = p.width, a = (1 + w) / 2, b = (1 - w) / 2;
          h.sp(LL.gain, a, imm); h.sp(RR.gain, a, imm); h.sp(LR.gain, b, imm); h.sp(RL.gain, b, imm);
          h.sp(d.delayTime, p.haas / 1000, imm); h.sp(out.gain, p.level, imm);
        } };
      }
    }
  };

  function create(ctx, type, params, env) {
    var Ty = TYPES[type];
    if (!Ty || !ctx) return null;
    var h = new H(ctx), m;
    try { m = Ty.build(h); m.set(fill(Ty.params, params), env || {}, true); }
    catch (e) { h.dispose(); return null; }
    return {
      type: type, input: m.input, output: m.output,
      update: function (p, env2, imm) { try { m.set(fill(Ty.params, p), env2 || {}, !!imm); } catch (e) { /* */ } },
      dispose: function () { h.dispose(); }
    };
  }
  function defaults(type) { var Ty = TYPES[type]; return Ty ? fill(Ty.params, {}) : {}; }
  // Rack-Eintrag normalisieren (in place, idempotent); unbekannte Typen bleiben unangetastet
  function normalize(entry) {
    if (!entry || typeof entry !== 'object' || !TYPES[entry.type]) return entry;
    entry.on = entry.on !== false && entry.on !== 0;
    entry.params = fill(TYPES[entry.type].params, entry.params);
    return entry;
  }

  IG.FX = {
    TYPES: TYPES,
    ORDER: Object.keys(TYPES),
    MAX: 6,
    defaults: defaults,
    create: create,
    normalize: normalize,
    fill: fill,
    makeIR: makeIR,
    curve: curve,
    SAT_SLOPE: SAT_SLOPE
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = IG.FX;
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this));
