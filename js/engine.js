window.IG = window.IG || {};
(function (IG) {
  'use strict';

  // ---------- Konstanten ----------
  var INSTRUMENTS = {
    drums: ['industrial', 'techno', 'break', 'ambient'],
    bass: ['synthbass', 'ebmbass', 'slapbass', 'subbass'],
    riff: ['guitar', 'stab', 'clav', 'drone'],
    lead: ['sawlead', 'squarelead', 'bell', 'orchhit'],
    pad: ['choir', 'strings', 'darkpad'],
    vox: ['robot']
  };
  var DRUM_ROWS = ['kick', 'snare', 'hat', 'ohat', 'tom', 'perc'];
  var TRACK_IDS = ['drums', 'bass', 'riff', 'lead', 'pad', 'vox'];
  var LOOKAHEAD = 0.12, TICK_MS = 25;

  // Lautheitsangleich pro Stil (Funk/Ambient anheben)
  var STYLE_TRIM = { march: 0.85, techno: 0.95, funk: 1.5, ambient: 1.4 };
  // Send-Pegel je Instrument
  var DELAY_SEND = { sawlead: 0.35, squarelead: 0.35, bell: 0.45, orchhit: 0.22, robot: 0.4, stab: 0.3, clav: 0.14,
    drone: 0.2, guitar: 0.04, choir: 0.12, strings: 0.12, darkpad: 0.18 };
  var FLANGE_SEND = { guitar: 0.35, drone: 0.5, stab: 0.2, clav: 0.15, sawlead: 0.25, squarelead: 0.3, bell: 0.1, orchhit: 0.15 };
  var CRUSH_TAP = { robot: 0.6, stab: 0.5, clav: 0.2, orchhit: 0.3 };
  // Humanize-Profile: j = Streuung ms, late = laid back ms, strum = ms je Akkordton, acc = Akzentgewicht
  var ROW_H = { kick: { j: 1.5, acc: 0.3 }, snare: { j: 4, acc: 0.4 }, hat: { j: 7, acc: 1.2 }, ohat: { j: 6, acc: 0.6 },
    tom: { j: 5, acc: 0.5 }, perc: { j: 6, acc: 0.6 } };
  var TRK_H = { bass: { j: 2, late: 4, strum: 0, acc: 0.4 }, riff: { j: 3, late: 6, strum: 7, acc: 0.5 },
    lead: { j: 6, late: 2, strum: 0, acc: 0.3 }, pad: { j: 10, late: 0, strum: 8, acc: 0.1 }, vox: { j: 5, late: 0, strum: 0, acc: 0 } };
  var ROW_PAN = { kick: 0, snare: 0.04, hat: 0.28, ohat: 0.34, tom: 0, perc: -0.3 };

  // ---------- Helfer ----------
  function num(x, d) { return (typeof x === 'number' && isFinite(x)) ? x : d; }
  function clamp(x, a, b) { return x < a ? a : (x > b ? b : x); }
  function mtof(m) {
    m = num(m, 60);
    if (IG.Music && typeof IG.Music.midiToFreq === 'function') return IG.Music.midiToFreq(m);
    return 440 * Math.pow(2, (m - 69) / 12);
  }
  function findTrack(song, id) {
    var ts = (song && Array.isArray(song.tracks)) ? song.tracks : [];
    for (var i = 0; i < ts.length; i++) if (ts[i] && ts[i].id === id) return ts[i];
    return null;
  }
  function instrumentFor(song, id) {
    var t = findTrack(song, id), list = INSTRUMENTS[id] || INSTRUMENTS.lead;
    var name = t && t.instrument;
    return list.indexOf(name) >= 0 ? name : list[0];
  }
  function stepDur(song) { return 60 / clamp(num(song && song.bpm, 120), 20, 400) / 4; }
  function stepCount(song) { return Math.max(1, Math.round(num(song && song.steps, 32))); }
  function songDuration(song) {
    var arr = (song && Array.isArray(song.arrangement)) ? song.arrangement : [];
    return arr.length * stepCount(song) * stepDur(song);
  }
  function mval(song, key, def) { var m = (song && song.master) || {}; return clamp(num(m[key], def), 0, 1); }
  function chain() {
    for (var i = 0; i < arguments.length - 1; i++) arguments[i].connect(arguments[i + 1]);
    return arguments[arguments.length - 1];
  }
  function seeded(str) {
    str = String(str); var h = 1779033703 ^ str.length;
    for (var i = 0; i < str.length; i++) { h = Math.imul(h ^ str.charCodeAt(i), 3432918353); h = (h << 13) | (h >>> 19); }
    var a = h >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // Hüllkurven
  function envPerc(p, t, peak, dec, att) {
    att = att || 0.001; peak = Math.max(peak, 0.0003);
    p.setValueAtTime(0, t);
    p.linearRampToValueAtTime(peak, t + att);
    p.exponentialRampToValueAtTime(0.0001, t + att + dec);
    return t + att + dec + 0.02;
  }
  function adsr(p, t, dur, a, d, s, r, peak) {
    p.setValueAtTime(0, t);
    p.linearRampToValueAtTime(peak, t + a);
    p.setTargetAtTime(peak * s, t + a, Math.max(d / 3, 0.001));
    var rs = t + Math.max(dur, a + 0.002);
    p.setTargetAtTime(0, rs, Math.max(r / 4, 0.001));
    return rs + r * 1.4 + 0.03;
  }
  function gateEnv(p, t, peak, hold, decayTau) {
    p.setValueAtTime(0, t);
    p.linearRampToValueAtTime(peak, t + 0.001);
    p.setTargetAtTime(peak * 0.35, t + 0.001, decayTau);
    p.setTargetAtTime(0, t + hold, 0.006);
    return t + hold + 0.06;
  }

  function getCurve(g, key) {
    if (g.curves[key]) return g.curves[key];
    var n = 4096, c = new Float32Array(n), i, x;
    if (key === 'gtr') {             // asymmetrisch, hart
      var off = 0.15, k = 5, ref = Math.tanh(k * (1 + off)) - Math.tanh(k * off);
      for (i = 0; i < n; i++) { x = i / (n - 1) * 2 - 1; c[i] = (Math.tanh(k * (x + off)) - Math.tanh(k * off)) / ref; }
    } else if (key === 'tape') {     // Kleinsignal-Verstärkung 1, sanft asymmetrisch
      var kt = 1.5, b = 0.12, s = 1 / (kt * (1 - Math.pow(Math.tanh(kt * b), 2)));
      for (i = 0; i < n; i++) { x = i / (n - 1) * 2 - 1; c[i] = (Math.tanh(kt * (x + b)) - Math.tanh(kt * b)) * s; }
    } else if (key === 'stair') {    // Bitcrush ~5 bit
      for (i = 0; i < n; i++) { x = i / (n - 1) * 2 - 1; c[i] = Math.round(x * 15) / 15; }
    } else if (key === 'safe') {     // linear bis 0.8, danach weich bis max ~0.93
      for (i = 0; i < n; i++) {
        x = i / (n - 1) * 2 - 1; var ax = Math.abs(x);
        c[i] = ax <= 0.8 ? x : (x < 0 ? -1 : 1) * (0.8 + 0.15 * Math.tanh((ax - 0.8) / 0.15));
      }
    } else {
      var kk = Number(key) || 2, nt = Math.tanh(kk);
      for (i = 0; i < n; i++) { x = i / (n - 1) * 2 - 1; c[i] = Math.tanh(kk * x) / nt; }
    }
    g.curves[key] = c;
    return c;
  }

  // ---------- Voice: sammelt Nodes, räumt via onended auf ----------
  function Voice(g, t, drift) {
    this.g = g; this.ctx = g.ctx; this.t = Math.max(t, g.ctx.currentTime);
    this.drift = drift || 0;
    this.nodes = []; this.srcs = []; this.ended = 0; this.done = false;
  }
  Voice.prototype.add = function (n) { this.nodes.push(n); return n; };
  Voice.prototype.gain = function (v) { var n = this.ctx.createGain(); n.gain.value = v; return this.add(n); };
  Voice.prototype.osc = function (type, f, det) {
    var o = this.ctx.createOscillator(); o.type = type; o.frequency.value = f;
    var d = (det || 0) + (this.drift ? (this.g.rand() - 0.5) * 2 * this.drift : 0);   // analoge Drift
    if (d) o.detune.value = d;
    this.srcs.push(o); return this.add(o);
  };
  Voice.prototype.noise = function () {
    var s = this.ctx.createBufferSource(); s.buffer = this.g.noiseBuf; s.loop = true;
    s._off = this.g.rand() * 1.5; this.srcs.push(s); return this.add(s);
  };
  Voice.prototype.filt = function (type, f, q, gain) {
    var b = this.ctx.createBiquadFilter(); b.type = type; b.frequency.value = f;
    if (q != null) b.Q.value = q;
    if (gain != null) b.gain.value = gain;
    return this.add(b);
  };
  Voice.prototype.pan = function (p) {
    if (this.ctx.createStereoPanner) { var s = this.ctx.createStereoPanner(); s.pan.value = clamp(p, -1, 1); return this.add(s); }
    return this.gain(1);
  };
  Voice.prototype.shape = function (key) {
    var w = this.ctx.createWaveShaper(); w.curve = getCurve(this.g, key); return this.add(w);
  };
  Voice.prototype.play = function (end) {
    var self = this, n = this.srcs.length, t = this.t;
    end = Math.max(end, t + 0.02);
    if (!n) { this.cleanup(); return; }
    var onEnd = function () { if (++self.ended >= n) self.cleanup(); };
    for (var i = 0; i < n; i++) {
      var s = this.srcs[i];
      s.onended = onEnd;
      if (s._off != null) s.start(t, s._off); else s.start(t);
      s.stop(end);
    }
    this.g.active.add(this);
  };
  Voice.prototype.kill = function (when) {
    for (var i = 0; i < this.srcs.length; i++) { try { this.srcs[i].stop(when); } catch (e) { /* schon gestoppt */ } }
  };
  Voice.prototype.cleanup = function () {
    if (this.done) return; this.done = true;
    for (var i = 0; i < this.nodes.length; i++) {
      var nd = this.nodes[i];
      try { nd.onended = null; } catch (e) { /* */ }
      try { nd.disconnect(); } catch (e) { /* */ }
    }
    this.nodes = []; this.srcs = [];
    this.g.active.delete(this);
  };

  // ---------- Graph-Bausteine ----------
  function G(ctx, v) { var n = ctx.createGain(); n.gain.value = v; return n; }
  function BQ(ctx, type, f, q, gain) {
    var b = ctx.createBiquadFilter(); b.type = type; b.frequency.value = f;
    if (q != null) b.Q.value = q;
    if (gain != null) b.gain.value = gain;
    return b;
  }
  function WS(g, key, os) { var w = g.ctx.createWaveShaper(); w.curve = getCurve(g, key); w.oversample = os || 'none'; return w; }
  function PAN(ctx, p) {
    if (ctx.createStereoPanner) { var s = ctx.createStereoPanner(); s.pan.value = p; return s; }
    return G(ctx, 1);
  }
  function LFO(g, type, f, depth, target) {      // dauerhafter Modulator (läuft mit dem Kontext)
    var o = g.ctx.createOscillator(); o.type = type; o.frequency.value = f;
    var lg = G(g.ctx, depth); o.connect(lg); lg.connect(target); o.start(0);
    return lg;
  }
  function COMP(ctx, th, ratio, att, rel, knee) {
    var c = ctx.createDynamicsCompressor();
    c.threshold.value = th; c.ratio.value = ratio; c.attack.value = att; c.release.value = rel; c.knee.value = knee;
    return c;
  }

  // Impulsantwort: Early Reflections + diffuser, dunkler werdender Ausklang
  function makeIR(ctx, secs, o) {
    var sr = ctx.sampleRate, len = Math.max(1, Math.floor(sr * secs)), buf = ctx.createBuffer(2, len, sr);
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
        var x = (i - ts) / span;
        var a = o.bright * (1 - x) + o.dark * x;
        y += ((Math.random() * 2 - 1) - y) * a;
        var fade = Math.min(1, (i - ts) / (sr * 0.015));
        var env = o.flat ? (1 - Math.pow(x, 6)) : Math.exp(-x * o.decay) * (1 - x);
        d[i] += y * Math.pow((2 - a) / a, 0.35) * env * fade * 0.5;
      }
    }
    return buf;
  }

  function makeChorus(g, depth, wet) {
    var c = g.ctx, inp = G(c, 1), out = G(c, 1), dry = G(c, 1 - wet * 0.35);
    chain(inp, dry, out);
    [[0.017, 0.31, -0.8], [0.023, 0.43, 0.8]].forEach(function (x) {
      var d = c.createDelay(0.1); d.delayTime.value = x[0];
      LFO(g, 'sine', x[1], depth, d.delayTime);
      chain(inp, d, G(c, wet * 0.6), PAN(c, x[2]), out);
    });
    return { inp: inp, out: out };
  }

  function makeTrack(g, id, key) {
    var c = g.ctx;
    var tr = { id: id, key: key || id, level: 0.7, buses: {}, gtr: null,
      vol: G(c, 0), sendVol: G(c, 0), delVol: G(c, 0), flVol: G(c, 0), crushVol: G(c, 0), gateVol: G(c, 0),
      cIn: G(c, 1), cTap: G(c, 0), duck: G(c, 1) };
    var post = tr.vol;
    if (id === 'pad') { var ch = makeChorus(g, 0.0022, 0.6); post.connect(ch.inp); post = ch.out; }
    if (id === 'bass') {               // parallele Verzerrung (nur Mitten, Sub bleibt sauber)
      var bIn = G(c, 1), bOut = G(c, 1); post.connect(bIn);
      bIn.connect(bOut);
      tr.bgWet = G(c, 0.2);
      chain(bIn, G(c, 3), WS(g, '4'), BQ(c, 'highpass', 160, 0.7), BQ(c, 'lowpass', 2800, 0.7), tr.bgWet, bOut);
      post = bOut;
    }
    if (id === 'vox') {                // Ringmodulator
      var rIn = G(c, 1), rOut = G(c, 1); post.connect(rIn);
      tr.rDry = G(c, 1); chain(rIn, tr.rDry, rOut);
      var ring = G(c, 0); LFO(g, 'sine', 147, 1, ring.gain);
      tr.rWet = G(c, 0); chain(rIn, ring, tr.rWet, rOut);
      post = rOut;
    }
    post.connect(tr.duck);
    tr.duck.connect(id === 'drums' ? g.drumIn : g.gDry);
    tr.sendVol.connect(id === 'drums' ? g.gRoom : g.gHall);
    chain(tr.vol, tr.delVol, g.gDelay);
    chain(tr.vol, tr.flVol, g.gFlange);
    chain(tr.cTap, tr.cIn, tr.crushVol, g.gCrush);
    tr.gateVol.connect(g.gGate);
    tr.bus = function (level) {
      var k = Math.round(clamp(level, 0, 1) * 100), b = tr.buses[k];
      if (!b) {
        b = c.createGain(); b.connect(tr.vol); b.connect(tr.cTap);
        if (k > 0) { var s = c.createGain(); s.gain.value = k / 100; b.connect(s); s.connect(tr.sendVol); }
        tr.buses[k] = b;
      }
      return b;
    };
    return tr;
  }

  function buildGraph(ctx) {
    var g = { ctx: ctx, active: new Set(), curves: {}, lastLead: {}, cache: {}, tracks: {}, ptracks: {},
      rand: Math.random, hum: 0.5, pump: 0.3, panScale: 1, grit: 0.5, bedOn: false };
    var sr = ctx.sampleRate, nb = ctx.createBuffer(1, Math.floor(sr * 2), sr), nd = nb.getChannelData(0);
    for (var i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;
    g.noiseBuf = nb;

    // Transport-Gates (Stop-Fade, Fahnen klingen aus)
    g.gDry = G(ctx, 1); g.gHall = G(ctx, 1); g.gRoom = G(ctx, 1); g.gDelay = G(ctx, 1);
    g.gFlange = G(ctx, 1); g.gCrush = G(ctx, 1); g.gGate = G(ctx, 1);
    g.gates = [g.gDry, g.gHall, g.gRoom, g.gDelay, g.gFlange, g.gCrush, g.gGate];
    g.sum = G(ctx, 1);
    g.gDry.connect(g.sum);

    // Drum-Bus: dry + parallel komprimiert/übersteuert + Raum
    g.drumIn = G(ctx, 1);
    var dOut = G(ctx, 1); g.drumIn.connect(dOut);
    g.drumPar = G(ctx, 0.3);
    chain(g.drumIn, COMP(ctx, -32, 8, 0.002, 0.12, 6), WS(g, '4'), BQ(ctx, 'highpass', 60, 0.7), g.drumPar, dOut);
    chain(g.drumIn, G(ctx, 0.16), g.gRoom);
    dOut.connect(g.gDry);

    // Hall (lang) und Raum (kurz)
    g.hallIn = G(ctx, 1); g.gHall.connect(g.hallIn);
    var hallConv = ctx.createConvolver();
    hallConv.buffer = makeIR(ctx, 2.4, { pre: 0.022, er: 14, erSpan: 0.08, erLvl: 0.6, decay: 4.5, bright: 0.6, dark: 0.06 });
    g.hallRet = G(ctx, 0);
    chain(g.hallIn, BQ(ctx, 'highpass', 220, 0.7), BQ(ctx, 'lowpass', 8500, 0.7), hallConv, g.hallRet, g.sum);
    var roomConv = ctx.createConvolver();
    roomConv.buffer = makeIR(ctx, 0.8, { pre: 0.004, er: 10, erSpan: 0.03, erLvl: 0.8, decay: 5, bright: 0.8, dark: 0.25 });
    g.roomRet = G(ctx, 0);
    chain(g.gRoom, BQ(ctx, 'highpass', 160, 0.7), roomConv, g.roomRet, g.sum);
    g.roomToHall = G(ctx, 0.12); chain(g.gRoom, g.roomToHall, g.hallIn);

    // Gated Reverb (Snare)
    var gateConv = ctx.createConvolver();
    gateConv.buffer = makeIR(ctx, 0.32, { pre: 0.003, er: 16, erSpan: 0.02, erLvl: 0.7, decay: 1, bright: 0.9, dark: 0.45, flat: true });
    g.gateVCA = G(ctx, 0); g.gateRet = G(ctx, 0.9);
    chain(g.gGate, BQ(ctx, 'highpass', 300, 0.7), gateConv, g.gateVCA, g.gateRet, g.sum);

    // Ping-Pong-Delay mit dreckigem Feedback
    var dIn = G(ctx, 1); dIn.channelCount = 1; dIn.channelCountMode = 'explicit'; dIn.channelInterpretation = 'speakers';
    g.dL = ctx.createDelay(2); g.dR = ctx.createDelay(2); g.dL.delayTime.value = 0.36; g.dR.delayTime.value = 0.36;
    var dMerge = ctx.createChannelMerger(2);
    g.dFb = G(ctx, 0.35); g.dDirtPre = G(ctx, 1); g.dDirtPost = G(ctx, 0.33); g.dRet = G(ctx, 0);
    chain(g.gDelay, dIn, BQ(ctx, 'highpass', 280, 0.7), g.dL);
    g.dL.connect(dMerge, 0, 0); g.dL.connect(g.dR); g.dR.connect(dMerge, 0, 1);
    chain(g.dR, BQ(ctx, 'lowpass', 3500, 0.7), BQ(ctx, 'highpass', 250, 0.7), g.dDirtPre, WS(g, '3'), g.dDirtPost, g.dFb, g.dL);
    chain(dMerge, g.dRet, g.sum);
    chain(g.dRet, G(ctx, 0.25), g.hallIn);

    // Flanger (Send, resonant)
    var fl = ctx.createDelay(0.05); fl.delayTime.value = 0.0045;
    LFO(g, 'sine', 0.13, 0.0015, fl.delayTime);
    var flFb = G(ctx, 0.62); g.flRet = G(ctx, 0);
    chain(g.gFlange, fl, g.flRet, g.sum);
    chain(fl, BQ(ctx, 'highpass', 150, 0.7), flFb, fl);

    // Bitcrusher (Treppenkurve + Zerhacken als Pseudo-Samplerate-Reduktion)
    var crAM = G(ctx, 0.5); LFO(g, 'square', 4410, 0.5, crAM.gain);
    g.crRet = G(ctx, 0);
    chain(g.gCrush, G(ctx, 1.8), WS(g, 'stair'), crAM, BQ(ctx, 'highpass', 250, 0.7), g.crRet, g.sum);

    // Master: Summe -> Drive -> Glue -> Tape -> Breite -> Limiter -> Sicherheit -> Analyser
    g.masterIn = G(ctx, 0.35);
    chain(g.sum, BQ(ctx, 'highpass', 24, 0.6), g.masterIn);
    var driveSum = G(ctx, 1);
    g.clean = G(ctx, 1); g.drivePre = G(ctx, 1); g.driveWet = G(ctx, 0);
    chain(g.masterIn, g.clean, driveSum);
    chain(g.masterIn, g.drivePre, WS(g, '3.5'), BQ(ctx, 'lowpass', 9000, 0.7), g.driveWet, driveSum);
    var glue = COMP(ctx, -18, 3.5, 0.01, 0.2, 6);
    var wow = ctx.createDelay(0.05); wow.delayTime.value = 0.005;
    g.wowG = LFO(g, 'sine', 0.55, 0, wow.delayTime);
    g.flutG = LFO(g, 'sine', 6.5, 0, wow.delayTime);
    g.tapePre = G(ctx, 0.6); g.tapePost = G(ctx, 1 / 0.6);
    g.lowShelf = BQ(ctx, 'lowshelf', 110, null, 0); g.highShelf = BQ(ctx, 'highshelf', 8500, null, 0);
    var widthIn = G(ctx, 1);
    chain(driveSum, glue, wow, g.tapePre, WS(g, 'tape'), g.tapePost, BQ(ctx, 'highpass', 15, 0.7), g.lowShelf, g.highShelf, widthIn);
    // Rausch-/Brummbett
    var bedN = ctx.createBufferSource(); bedN.buffer = nb; bedN.loop = true;
    g.bedNoise = G(ctx, 0); chain(bedN, BQ(ctx, 'highpass', 300, 0.7), BQ(ctx, 'lowpass', 6000, 0.7), g.bedNoise, widthIn);
    bedN.start(0);
    g.bedHum = G(ctx, 0);
    [[50, 1], [100, 0.5], [150, 0.25]].forEach(function (h) {
      var o = ctx.createOscillator(); o.frequency.value = h[0]; chain(o, G(ctx, h[1]), g.bedHum); o.start(0);
    });
    g.bedHum.connect(widthIn);
    // Stereobreite (M/S über Kreuzmischung)
    var split = ctx.createChannelSplitter(2), merge = ctx.createChannelMerger(2);
    g.wLL = G(ctx, 1); g.wRR = G(ctx, 1); g.wLR = G(ctx, 0); g.wRL = G(ctx, 0);
    widthIn.connect(split);
    split.connect(g.wLL, 0); split.connect(g.wLR, 0); split.connect(g.wRR, 1); split.connect(g.wRL, 1);
    g.wLL.connect(merge, 0, 0); g.wRL.connect(merge, 0, 0); g.wRR.connect(merge, 0, 1); g.wLR.connect(merge, 0, 1);
    var limiter = COMP(ctx, -6, 20, 0.001, 0.08, 0);
    g.out = G(ctx, 0.88);
    g.analyser = ctx.createAnalyser(); g.analyser.fftSize = 2048; g.analyser.smoothingTimeConstant = 0.8;
    chain(merge, limiter, g.out, WS(g, 'safe'), g.analyser, ctx.destination);

    TRACK_IDS.forEach(function (id) { g.tracks[id] = makeTrack(g, id); });
    return g;
  }

  function setP(g, key, param, v, immediate) {
    if (g.cache[key] === v) return;
    g.cache[key] = v;
    var now = g.ctx.currentTime;
    param.cancelScheduledValues(now);
    if (immediate) { param.setValueAtTime(v, now); param.value = v; }
    else param.setTargetAtTime(v, now, 0.02);
  }

  function trackLevel(song, id, anySolo) {
    var t = findTrack(song, id);
    if (!t) return anySolo ? 0 : 0.7;
    var audible = anySolo ? !!t.solo : !t.mute;
    return audible ? clamp(num(t.volume, 0.7), 0, 1) : 0;
  }

  function trackFx(g, tr, song, v, imm) {
    var instr = instrumentFor(song, tr.id), k = tr.key, gr = g.grit;
    setP(g, 'd_' + k, tr.delVol.gain, v * (DELAY_SEND[instr] || 0), imm);
    setP(g, 'f_' + k, tr.flVol.gain, v * (FLANGE_SEND[instr] || 0), imm);
    setP(g, 'c_' + k, tr.crushVol.gain, v, imm);
    setP(g, 'g_' + k, tr.gateVol.gain, v, imm);
    setP(g, 't_' + k, tr.cTap.gain, CRUSH_TAP[instr] || 0, imm);
    if (tr.bgWet) setP(g, 'b_' + k, tr.bgWet.gain, 0.15 + gr * 0.4, imm);
    if (tr.rWet) { setP(g, 'rw_' + k, tr.rWet.gain, gr * 0.9, imm); setP(g, 'rd_' + k, tr.rDry.gain, 1 - gr * 0.5, imm); }
  }

  function mixGraph(g, song, immediate) {
    if (!song) return;
    var ts = Array.isArray(song.tracks) ? song.tracks : [];
    var anySolo = ts.some(function (t) { return t && t.solo; });
    var kit = instrumentFor(song, 'drums'), style = song.style;
    var styleGrit = (style === 'ambient' || kit === 'ambient') ? 0.3 : ((style === 'funk' || kit === 'break') ? 0.65 : 1);
    var drive = mval(song, 'drive', 0.3), rev = mval(song, 'reverb', 0.25), del = mval(song, 'delay', 0.3);
    var tape = mval(song, 'tape', 0.4), width = mval(song, 'width', 0.5);
    g.hum = mval(song, 'humanize', 0.5); g.pump = mval(song, 'pump', 0.3);
    g.grit = mval(song, 'grit', 0.5) * styleGrit;
    g.panScale = 0.5 + width;
    TRACK_IDS.forEach(function (id) {
      var v = trackLevel(song, id, anySolo), tr = g.tracks[id];
      setP(g, 'v_' + id, tr.vol.gain, v, immediate);
      setP(g, 's_' + id, tr.sendVol.gain, v, immediate);
      trackFx(g, tr, song, v, immediate);
      if (g.ptracks[id]) trackFx(g, g.ptracks[id], song, g.ptracks[id].level, immediate);
    });
    var gr = g.grit;
    setP(g, 'trim', g.masterIn.gain, 0.35 * (STYLE_TRIM[style] || 1), immediate);
    setP(g, 'clean', g.clean.gain, 1 - 0.8 * drive, immediate);
    setP(g, 'pre', g.drivePre.gain, 1 + drive * 10, immediate);
    setP(g, 'wet', g.driveWet.gain, drive * 0.75, immediate);
    setP(g, 'hall', g.hallRet.gain, rev, immediate);
    setP(g, 'room', g.roomRet.gain, 0.25 + rev * 0.5, immediate);
    setP(g, 'r2h', g.roomToHall.gain, kit === 'ambient' ? 0.9 : 0.12, immediate);
    setP(g, 'dpar', g.drumPar.gain, kit === 'ambient' ? 0.12 : 0.22 + gr * 0.3, immediate);
    // Delay tempo-synchron: punktierte Achtel (Ambient: Viertel)
    var T = clamp((style === 'ambient' ? 1 : 0.75) * 60 / clamp(num(song.bpm, 120), 20, 400), 0.05, 1.5);
    setP(g, 'dTL', g.dL.delayTime, T, immediate); setP(g, 'dTR', g.dR.delayTime, T, immediate);
    setP(g, 'dfb', g.dFb.gain, 0.28 + del * 0.27, immediate);
    setP(g, 'dret', g.dRet.gain, del * 0.85, immediate);
    var dp = 1 + gr * 4;
    // Kurve '3' hat Kleinsignal-Steigung 3/tanh(3) ≈ 3.015 – ausgleichen, sonst Schleifenverstärkung > 1 (Echo klingt nie aus)
    setP(g, 'ddp', g.dDirtPre.gain, dp, immediate); setP(g, 'ddq', g.dDirtPost.gain, 1 / (dp * 3.015), immediate);
    setP(g, 'fl', g.flRet.gain, gr * 0.55, immediate);
    setP(g, 'cr', g.crRet.gain, gr * 0.6, immediate);
    // Tape
    setP(g, 'wow', g.wowG.gain, tape * 0.00035, immediate);
    setP(g, 'flut', g.flutG.gain, tape * 0.00004, immediate);
    var tp = 0.45 + tape * 0.7;
    setP(g, 'tpre', g.tapePre.gain, tp, immediate); setP(g, 'tpost', g.tapePost.gain, 1 / tp, immediate);
    setP(g, 'lsh', g.lowShelf.gain, tape * 2.5, immediate);
    setP(g, 'hsh', g.highShelf.gain, -tape * 6, immediate);
    setP(g, 'bedn', g.bedNoise.gain, g.bedOn ? tape * 0.003 : 0, immediate);
    setP(g, 'bedh', g.bedHum.gain, g.bedOn ? tape * 0.0012 : 0, immediate);
    // Breite
    var w = 0.4 + width * 1.2, a = (1 + w) / 2, b = (1 - w) / 2;
    setP(g, 'wa1', g.wLL.gain, a, immediate); setP(g, 'wa2', g.wRR.gain, a, immediate);
    setP(g, 'wb1', g.wLR.gain, b, immediate); setP(g, 'wb2', g.wRL.gain, b, immediate);
  }

  // Sidechain: Kick duckt Bass/Riff/Pad
  function pumpAt(g, t, vel, sd) {
    var p = g.pump;
    if (!(p > 0.001)) return;
    [['bass', 0.55], ['riff', 0.4], ['pad', 0.65]].forEach(function (x) {
      var d = g.tracks[x[0]].duck.gain, dep = clamp(p * x[1] * (0.5 + 0.5 * vel), 0, 0.8);
      d.setTargetAtTime(1 - dep, t, 0.004);
      d.setTargetAtTime(1, t + 0.035, Math.min(0.11, sd * 0.7));
    });
  }
  function gateHit(g, t, hold) {
    var p = g.gateVCA.gain;
    p.cancelScheduledValues(t);
    p.setTargetAtTime(1, t, 0.002);
    p.setTargetAtTime(0, t + hold, 0.006);
  }

  // ---------- Drums ----------
  function dOut(v, tr, o) {
    var dest = tr.bus(o.send), node = o.pan ? v.pan(o.pan * v.g.panScale) : v.gain(1);
    node.connect(dest);
    if (o.crush) { var cg = v.gain(o.crush * v.g.grit); node.connect(cg); cg.connect(tr.cIn); }
    return node;
  }
  function finishOut(v, mix, dest, drive) {
    if (drive) { var pre = v.gain(1.4), sh = v.shape(String(drive)); chain(mix, pre, sh, dest); }
    else mix.connect(dest);
  }

  function dKick(g, tr, t, vel, o) {
    var v = new Voice(g, t), dest = dOut(v, tr, o); t = v.t;
    var osc = v.osc('sine', o.f0);
    osc.frequency.setValueAtTime(o.f0, t);
    osc.frequency.exponentialRampToValueAtTime(o.f1, t + o.pd);
    var amp = v.gain(0), end = envPerc(amp.gain, t, o.lvl * vel, o.ad, 0.001);
    if (o.drive) { var pre = v.gain(1.6 + vel * 0.6), sh = v.shape(String(o.drive)); chain(osc, pre, sh, amp); }
    else osc.connect(amp);
    if (o.lp) { var lp = v.filt('lowpass', o.lp, 0.7); chain(amp, lp, dest); } else amp.connect(dest);
    if (o.click) {
      var n = v.noise(), hp = v.filt('highpass', o.clickF || 3000, 0.7), cg = v.gain(0);
      envPerc(cg.gain, t, o.click * vel * vel, 0.012, 0.0005);
      chain(n, hp, cg, dest);
    }
    v.play(end);
  }

  function dSnare(g, tr, t, vel, o) {
    var v = new Voice(g, t), dest = dOut(v, tr, o), mix = v.gain(1), end; t = v.t;
    var tone = v.osc('triangle', o.tone * 1.5);
    tone.frequency.setValueAtTime(o.tone * 1.5, t);
    tone.frequency.exponentialRampToValueAtTime(o.tone, t + 0.025);
    var tg = v.gain(0); end = envPerc(tg.gain, t, o.tlvl * vel, o.toneDec);
    chain(tone, tg, mix);
    var n = v.noise(), nf = v.filt(o.ntype, o.nf, o.nq), nhp = v.filt('highpass', 350, 0.7), ng = v.gain(0);
    var e2 = o.gate ? gateEnv(ng.gain, t, o.nlvl * vel, o.gate, 0.07) : envPerc(ng.gain, t, o.nlvl * vel, o.ndec, 0.0005 + (1 - vel) * 0.003);
    chain(n, nf, nhp, ng, mix);
    end = Math.max(end, e2);
    if (o.metal) {
      var m1 = v.osc('square', 545), m2 = v.osc('square', 817), mbp = v.filt('bandpass', 2600, 2), mg = v.gain(0);
      envPerc(mg.gain, t, o.metal * vel, 0.07);
      m1.connect(mbp); m2.connect(mbp); chain(mbp, mg, mix);
    }
    finishOut(v, mix, dest, o.drive);
    if (o.gr) { var gs = v.gain(o.gr * vel); mix.connect(gs); gs.connect(tr.gateVol); gateHit(g, t, o.grHold || 0.2); }
    v.play(end);
  }

  var HAT_RATIOS = [2, 3, 4.16, 5.43, 6.79, 8.21];
  function dMetal(g, tr, t, vel, o) {
    var v = new Voice(g, t), dest = dOut(v, tr, o); t = v.t;
    var sum = v.gain(0.22), bp = v.filt('bandpass', o.bp, 0.9), hp = v.filt('highpass', o.hp, 0.7), amp = v.gain(0);
    if (o.metal !== 0) for (var i = 0; i < HAT_RATIOS.length; i++) v.osc('square', o.base * HAT_RATIOS[i]).connect(sum);
    chain(sum, bp, hp, amp);
    if (o.noise) {
      var n = v.noise(), ng = v.gain(o.noise), nhp = v.filt('highpass', o.hp, 0.7);
      chain(n, nhp, ng, amp);
    }
    var end = envPerc(amp.gain, t, o.lvl * vel, o.dec, o.att || 0.0008);
    amp.connect(dest);
    v.play(end);
  }

  function dTom(g, tr, t, vel, o) {
    var v = new Voice(g, t), dest = dOut(v, tr, o), mix = v.gain(1); t = v.t;
    var osc = v.osc('sine', o.f0);
    osc.frequency.setValueAtTime(o.f0, t);
    osc.frequency.exponentialRampToValueAtTime(o.f1, t + o.dec * 0.7);
    var amp = v.gain(0), end = envPerc(amp.gain, t, o.lvl * vel, o.dec, 0.002);
    chain(osc, amp, mix);
    if (o.noise) {
      var n = v.noise(), lp = v.filt('lowpass', 1500, 0.7), ng = v.gain(0);
      envPerc(ng.gain, t, o.noise * vel, 0.05);
      chain(n, lp, ng, mix);
    }
    finishOut(v, mix, dest, o.drive);
    v.play(end);
  }

  var ANVIL = [1, 2.76, 5.40, 8.93, 13.34];
  function dAnvil(g, tr, t, vel, o) {
    var v = new Voice(g, t), dest = dOut(v, tr, o), mix = v.gain(1), end = t; t = v.t;
    for (var i = 0; i < ANVIL.length; i++) {
      var os = v.osc('sine', o.base * ANVIL[i]), og = v.gain(0);
      end = Math.max(end, envPerc(og.gain, t, o.lvl * vel / (1 + i * 0.5), o.dec / (1 + i * 0.6), 0.0008));
      chain(os, og, mix);
    }
    var n = v.noise(), bp = v.filt('bandpass', 4200, 1.2), ng = v.gain(0);
    envPerc(ng.gain, t, o.lvl * vel * 1.2, 0.012, 0.0005);
    chain(n, bp, ng, mix);
    finishOut(v, mix, dest, o.drive);
    v.play(end);
  }

  // Industrie-Schlag: FM-Rohr + Ringmod + Amboss-Partiale
  function dPipe(g, tr, t, vel, o) {
    var v = new Voice(g, t), dest = dOut(v, tr, o), mix = v.gain(1), f = o.base; t = v.t;
    var car = v.osc('sine', f), mod = v.osc('sine', f * 1.414), mg = v.gain(0);
    mg.gain.setValueAtTime(f * (2 + 4 * vel), t); mg.gain.exponentialRampToValueAtTime(f * 0.3, t + o.dec * 0.5);
    chain(mod, mg, car.frequency);
    var ring = v.gain(0), rq = v.osc('square', f * 2.73), rg = v.gain(1);
    chain(rq, rg, ring.gain);
    var amp = v.gain(0), end = envPerc(amp.gain, t, o.lvl * vel, o.dec, 0.0008);
    chain(car, ring, v.filt('highpass', 300, 0.7), amp, mix);
    for (var i = 1; i < 4; i++) {
      var os = v.osc('sine', f * 0.5 * ANVIL[i]), og = v.gain(0);
      envPerc(og.gain, t, o.lvl * vel * 0.35 / i, o.dec * 0.6 / i, 0.0008);
      chain(os, og, mix);
    }
    var n = v.noise(), bp = v.filt('bandpass', 3800, 1.2), ng = v.gain(0);
    envPerc(ng.gain, t, o.lvl * vel * 1.3, 0.01, 0.0005);
    chain(n, bp, ng, mix);
    finishOut(v, mix, dest, o.drive);
    v.play(end);
  }

  function dClap(g, tr, t, vel, o) {
    var v = new Voice(g, t), dest = dOut(v, tr, o); t = v.t;
    var n = v.noise(), bp = v.filt('bandpass', o.nf, 1.3), hp = v.filt('highpass', 600, 0.7), amp = v.gain(0);
    var p = amp.gain, pk = o.lvl * vel;
    p.setValueAtTime(0, t);
    for (var i = 0; i < 3; i++) {
      p.setValueAtTime(pk, t + i * 0.011);
      p.setTargetAtTime(0, t + i * 0.011 + 0.001, 0.003);
    }
    p.setValueAtTime(pk * 0.85, t + 0.034);
    p.setTargetAtTime(0, t + 0.035, o.dec / 4);
    chain(n, bp, hp, amp, dest);
    v.play(t + 0.04 + o.dec * 1.3);
  }

  function dCowbell(g, tr, t, vel, o) {
    var v = new Voice(g, t), dest = dOut(v, tr, o); t = v.t;
    var a = v.osc('square', 540), b = v.osc('square', 800), bp = v.filt('bandpass', 900, 1.5), amp = v.gain(0);
    a.connect(bp); b.connect(bp);
    var end = envPerc(amp.gain, t, o.lvl * vel, o.dec, 0.0008);
    chain(bp, amp, dest);
    v.play(end);
  }

  var KITS = {
    industrial: {
      kick: [dKick, { f0: 180, f1: 42, pd: 0.11, ad: 0.5, click: 0.6, clickF: 2500, drive: 4, send: 0.04, lvl: 0.95 }],
      snare: [dSnare, { tone: 200, toneDec: 0.09, tlvl: 0.55, ntype: 'bandpass', nf: 1800, nq: 0.7, nlvl: 1.0, gate: 0.17, metal: 0.35, drive: 3, send: 0.25, gr: 0.8, grHold: 0.2 }],
      hat: [dMetal, { base: 47, dec: 0.045, bp: 9000, hp: 7000, lvl: 0.42, noise: 0.35, send: 0.1 }],
      ohat: [dMetal, { base: 47, dec: 0.32, bp: 9000, hp: 6500, lvl: 0.36, noise: 0.35, send: 0.14 }],
      tom: [dTom, { f0: 140, f1: 68, dec: 0.42, lvl: 0.8, noise: 0.18, drive: 2.5, send: 0.22 }],
      perc: [dPipe, { base: 480, dec: 0.6, lvl: 0.36, drive: 2, send: 0.35, crush: 0.8 }]
    },
    techno: {
      kick: [dKick, { f0: 230, f1: 48, pd: 0.05, ad: 0.55, click: 0.45, clickF: 4000, drive: 2, send: 0.03, lvl: 1.0 }],
      snare: [dSnare, { tone: 185, toneDec: 0.07, tlvl: 0.55, ntype: 'highpass', nf: 1500, nq: 0.5, nlvl: 0.7, ndec: 0.2, drive: 1.5, send: 0.2, gr: 0.45, grHold: 0.16 }],
      hat: [dMetal, { base: 40, dec: 0.05, bp: 10000, hp: 8000, lvl: 0.36, noise: 0.15, send: 0.08 }],
      ohat: [dMetal, { base: 40, dec: 0.35, bp: 10000, hp: 7500, lvl: 0.3, noise: 0.15, send: 0.12 }],
      tom: [dTom, { f0: 180, f1: 110, dec: 0.3, lvl: 0.7, noise: 0.08, send: 0.2 }],
      perc: [dClap, { nf: 1100, lvl: 0.75, dec: 0.16, send: 0.3, crush: 0.5 }]
    },
    break: {
      kick: [dKick, { f0: 130, f1: 55, pd: 0.06, ad: 0.28, click: 0.6, clickF: 3000, drive: 1.2, send: 0.02, lvl: 1.15 }],
      snare: [dSnare, { tone: 230, toneDec: 0.05, tlvl: 0.55, ntype: 'bandpass', nf: 2600, nq: 0.9, nlvl: 1.1, ndec: 0.12, send: 0.1, gr: 0.15, grHold: 0.12 }],
      hat: [dMetal, { base: 55, dec: 0.025, bp: 9500, hp: 8500, lvl: 0.42, noise: 0.5, send: 0.05 }],
      ohat: [dMetal, { base: 55, dec: 0.16, bp: 9500, hp: 8000, lvl: 0.36, noise: 0.5, send: 0.06 }],
      tom: [dTom, { f0: 240, f1: 160, dec: 0.16, lvl: 0.75, noise: 0.1, send: 0.1 }],
      perc: [dCowbell, { lvl: 0.4, dec: 0.09, send: 0.1, crush: 0.3 }]
    },
    ambient: {
      kick: [dKick, { f0: 95, f1: 38, pd: 0.2, ad: 0.9, click: 0, lp: 400, send: 0.25, lvl: 0.95 }],
      snare: [dSnare, { tone: 160, toneDec: 0.15, tlvl: 0.3, ntype: 'lowpass', nf: 2500, nq: 0.5, nlvl: 0.55, ndec: 0.45, send: 0.7 }],
      hat: [dMetal, { base: 60, dec: 0.06, bp: 7000, hp: 5000, lvl: 0.18, noise: 0.6, send: 0.5 }],
      ohat: [dMetal, { base: 60, dec: 0.9, bp: 7000, hp: 5000, lvl: 0.14, noise: 0.6, att: 0.15, send: 0.6, metal: 0 }],
      tom: [dTom, { f0: 85, f1: 50, dec: 1.1, lvl: 0.85, noise: 0.1, send: 0.55 }],
      perc: [dAnvil, { base: 330, dec: 1.6, lvl: 0.25, send: 0.7 }]
    }
  };

  var PITCH_K = ['f0', 'f1', 'tone', 'base'], FILT_K = ['nf', 'bp', 'hp', 'clickF', 'lp'],
    DEC_K = ['ad', 'dec', 'toneDec', 'ndec', 'gate'], NZ_K = ['nlvl', 'noise', 'click', 'metal'];
  var TOM_IDX = [1.3, 1, 0.75], TOM_PAN = [-0.35, 0, 0.35];
  function mulKeys(x, keys, f) { for (var i = 0; i < keys.length; i++) if (typeof x[keys[i]] === 'number') x[keys[i]] *= f; }

  // Round-Robin-Variation pro Anschlag
  function playDrum(g, tr, kit, row, vel, t, step) {
    var kd = KITS[kit] || KITS.industrial, d = kd[row];
    if (!d) return;
    var r = g.rand, h = 0.4 + g.hum * 0.6, x = {}, k;
    for (k in d[1]) x[k] = d[1][k];
    var ff = (1 + (r() - 0.5) * 0.18 * h) * (0.8 + 0.3 * vel), df = 1 + (r() - 0.5) * 0.16 * h;
    if (row === 'hat' || row === 'ohat') { ff *= 0.88 + 0.24 * r(); df *= 0.8 + 0.4 * r(); }
    mulKeys(x, PITCH_K, 1 + (r() - 0.5) * 0.03 * h);
    mulKeys(x, FILT_K, ff);
    mulKeys(x, DEC_K, df);
    mulKeys(x, NZ_K, 1 + (r() - 0.5) * 0.25 * h);
    x.pan = (ROW_PAN[row] || 0) + (row === 'kick' ? 0 : (r() - 0.5) * 0.06);
    if (row === 'tom') {
      var ti = step == null ? 1 : (step % 6 < 2 ? 0 : (step % 6 < 4 ? 1 : 2));
      x.f0 *= TOM_IDX[ti]; x.f1 *= TOM_IDX[ti]; x.pan = TOM_PAN[ti];
    }
    d[0](g, tr, t, vel, x);
  }

  // ---------- Bass ----------
  function bSynth(g, tr, n, vel, t, dur) {
    var f = mtof(n), v = new Voice(g, t, 2), dest = tr.bus(0.05); t = v.t;
    var a = v.osc('sawtooth', f, -6), b = v.osc('sawtooth', f, 6), s = v.osc('sine', f), sg = v.gain(0.5);
    var lp = v.filt('lowpass', 140, 10), sh = v.shape('2'), amp = v.gain(0);
    lp.frequency.setValueAtTime(140, t);
    lp.frequency.linearRampToValueAtTime(180 + vel * vel * 2200, t + 0.006);
    lp.frequency.setTargetAtTime(280, t + 0.006, 0.07 + vel * 0.05);
    a.connect(lp); b.connect(lp); chain(s, sg, amp); chain(lp, v.gain(1.5), sh, amp, dest);
    v.play(adsr(amp.gain, t, dur, 0.004, 0.25, 0.75, 0.06, 0.34 * vel));
  }
  function bEbm(g, tr, n, vel, t, dur) {
    var f = mtof(n), v = new Voice(g, t, 2), dest = tr.bus(0.06); t = v.t;
    var a = v.osc('sawtooth', f), b = v.osc('square', f, 5), bg = v.gain(0.4), s = v.osc('sine', f), sg = v.gain(0.35);
    var lp = v.filt('lowpass', 120, 18), sh = v.shape('3'), amp = v.gain(0);
    lp.frequency.setValueAtTime(120, t);
    lp.frequency.linearRampToValueAtTime(400 + vel * 2600, t + 0.003);
    lp.frequency.setTargetAtTime(200, t + 0.003, 0.04);
    a.connect(lp); chain(b, bg, lp); chain(lp, v.gain(1.8), sh, amp); chain(s, sg, amp); amp.connect(dest);
    v.play(adsr(amp.gain, t, Math.min(dur * 0.75, 0.22), 0.002, 0.08, 0.5, 0.03, 0.28 * vel));
  }
  function bSlap(g, tr, n, vel, t, dur) {
    var f = mtof(n), v = new Voice(g, t, 2), dest = tr.bus(0.06); t = v.t;
    var a = v.osc('triangle', f * 1.06), b = v.osc('sawtooth', f * 1.06), bg = v.gain(0.5);
    [a, b].forEach(function (o) { o.frequency.setValueAtTime(f * 1.06, t); o.frequency.exponentialRampToValueAtTime(f, t + 0.02); });
    var lp = v.filt('lowpass', 5000, 3), amp = v.gain(0);
    lp.frequency.setValueAtTime(1500 + vel * 3500, t);
    lp.frequency.setTargetAtTime(700, t, 0.05);
    a.connect(lp); chain(b, bg, lp); chain(lp, amp, dest);
    var nz = v.noise(), bp = v.filt('bandpass', 1800, 1.5), ng = v.gain(0);
    envPerc(ng.gain, t, 0.4 * vel * vel, 0.015, 0.0005);
    chain(nz, bp, ng, dest);
    v.play(adsr(amp.gain, t, dur, 0.002, 0.18, 0.45, 0.05, 0.5 * vel));
  }
  function bSub(g, tr, n, vel, t, dur) {
    var f = mtof(n), v = new Voice(g, t, 1), dest = tr.bus(0); t = v.t;
    var a = v.osc('sine', f), b = v.osc('triangle', f), bg = v.gain(0.25), lp = v.filt('lowpass', 300, 0.7), amp = v.gain(0);
    a.connect(lp); chain(b, bg, lp); chain(lp, amp, dest);
    v.play(adsr(amp.gain, t, dur, 0.01, 0.15, 0.9, 0.08, 0.5 * vel));
  }

  // ---------- Riff ----------
  function guitarBus(g, tr) {
    if (tr.gtr) return tr.gtr;
    var c = g.ctx, inp = G(c, 1);
    // Vor-EQ (straffer Low-Cut, Mittenboost) -> zweistufige Verzerrung -> Cabinet
    var s2 = chain(inp, BQ(c, 'highpass', 120, 0.8), BQ(c, 'peaking', 850, 0.9, 7), G(c, 7), WS(g, 'gtr', '4x'),
      BQ(c, 'highpass', 90, 0.7), G(c, 3.5), WS(g, '3', '4x'));
    var cab = chain(s2, BQ(c, 'peaking', 110, 1, 2), BQ(c, 'peaking', 480, 1.2, -4), BQ(c, 'peaking', 2700, 1.3, 5),
      BQ(c, 'lowpass', 4200, 0.9), BQ(c, 'lowpass', 6000, 0.6), G(c, 0.12));
    // Doubling L/R: zweiter "Take" leicht verzögert, moduliert, anders entzerrt
    var merge = c.createChannelMerger(2);
    cab.connect(merge, 0, 0);
    var d = c.createDelay(0.05); d.delayTime.value = 0.013;
    LFO(g, 'sine', 0.27, 0.0012, d.delayTime);
    var eqR = BQ(c, 'peaking', 1500, 1, 2.5);
    chain(cab, d, eqR); eqR.connect(merge, 0, 1);
    merge.connect(tr.bus(0.12));
    tr.gtr = inp;
    return inp;
  }
  function rGuitar(g, tr, n, vel, t, dur, len) {
    var f = mtof(n), v = new Voice(g, t, 4), dest = guitarBus(g, tr), palm = len <= 1, end; t = v.t;
    var a = v.osc('sawtooth', f, -8), b = v.osc('sawtooth', f, 7), c = v.osc('square', f), cg = v.gain(0.5);
    var lp = v.filt('lowpass', palm ? 900 : 2500 + 3000 * vel, palm ? 1.2 : 0.5), amp = v.gain(0);
    if (palm) {
      lp.frequency.setValueAtTime(1100 + 600 * vel, t); lp.frequency.setTargetAtTime(480, t, 0.04);
      var p = amp.gain;
      p.setValueAtTime(0, t); p.linearRampToValueAtTime(0.3 * vel, t + 0.003);
      p.setTargetAtTime(0.1 * vel, t + 0.003, 0.05);
      var off = t + Math.max(dur * 0.9, 0.06);
      p.setTargetAtTime(0, off, 0.012); end = off + 0.08;
    } else {
      end = adsr(amp.gain, t, dur, 0.004, 0.4, 0.7, 0.07, 0.28 * vel);
    }
    a.connect(lp); b.connect(lp); chain(c, cg, lp); chain(lp, amp, dest);
    v.play(end);
  }
  function rStab(g, tr, n, vel, t, dur) {
    var f = mtof(n), v = new Voice(g, t, 5), dest = tr.bus(0.25); t = v.t;
    var lp = v.filt('lowpass', 4500, 4), amp = v.gain(0);
    [[f, -10, 'sawtooth', 1], [f, 10, 'sawtooth', 1], [f * 2, 0, 'sawtooth', 0.5], [f, 0, 'square', 0.6]].forEach(function (x) {
      var o = v.osc(x[2], x[0], x[1]), og = v.gain(x[3]); chain(o, og, lp);
    });
    lp.frequency.setValueAtTime(1800 + 3500 * vel, t); lp.frequency.setTargetAtTime(700, t, 0.05);
    chain(lp, amp, dest);
    v.play(adsr(amp.gain, t, Math.min(dur, 0.22), 0.003, 0.08, 0.5, 0.06, 0.14 * vel));
  }
  function rClav(g, tr, n, vel, t, dur) {
    var f = mtof(n), v = new Voice(g, t, 3), dest = tr.bus(0.12); t = v.t;
    var a = v.osc('square', f), b = v.osc('sawtooth', f * 2), bg = v.gain(0.4);
    var hp = v.filt('highpass', 250, 0.7), lp = v.filt('lowpass', 3500, 6), amp = v.gain(0);
    lp.frequency.setValueAtTime(1200 + 2600 * vel, t); lp.frequency.setTargetAtTime(900, t, 0.06);
    a.connect(hp); chain(b, bg, hp); chain(hp, lp, amp, dest);
    var nz = v.noise(), nhp = v.filt('highpass', 3000, 0.7), ng = v.gain(0);
    envPerc(ng.gain, t, 0.14 * vel, 0.006, 0.0005); chain(nz, nhp, ng, dest);
    v.play(adsr(amp.gain, t, Math.min(dur, 0.4), 0.002, 0.12, 0.35, 0.04, 0.26 * vel));
  }
  function rDrone(g, tr, n, vel, t, dur) {
    var f = mtof(n), v = new Voice(g, t, 6), dest = tr.bus(0.3); t = v.t;
    var lp = v.filt('lowpass', 380, 4), amp = v.gain(0);
    var a = v.osc('sawtooth', f, -5), b = v.osc('sawtooth', f, 5), s = v.osc('sine', f / 2), sg = v.gain(0.6);
    chain(a, v.pan(-0.45), lp); chain(b, v.pan(0.45), lp); chain(s, sg, lp);
    var lfo = v.osc('sine', 0.15), lg = v.gain(220); chain(lfo, lg, lp.frequency);
    var lfo2 = v.osc('sine', 0.07), lg2 = v.gain(9); lfo2.connect(lg2); lg2.connect(a.detune); lg2.connect(b.detune);
    chain(lp, amp, dest);
    v.play(adsr(amp.gain, t, dur, 0.5, 0.5, 0.9, 1.4, 0.2 * vel));
  }

  // ---------- Lead ----------
  function vibrato(v, t, rate, depth, delay, targets) {
    var lfo = v.osc('sine', rate), lg = v.gain(0);
    lg.gain.setValueAtTime(0, t);
    lg.gain.linearRampToValueAtTime(0, t + delay);
    lg.gain.linearRampToValueAtTime(depth, t + delay + 0.3);
    lfo.connect(lg);
    targets.forEach(function (o) { lg.connect(o.detune); });
  }
  function lSaw(g, tr, n, vel, t, dur) {
    var f = mtof(n), v = new Voice(g, t, 4), dest = tr.bus(0.35), r = g.rand; t = v.t;
    var last = g.lastLead[tr.key], legato = last && t >= last.t && t - last.end < 0.25;
    var from = legato ? last.f : f * Math.pow(2, -0.6 / 12), glide = legato ? 0.06 : 0.035;
    g.lastLead[tr.key] = { f: f, t: t, end: t + dur };
    var a = v.osc('sawtooth', from, -7), b = v.osc('sawtooth', from, 7);
    [a, b].forEach(function (o) { o.frequency.setValueAtTime(from, t); o.frequency.exponentialRampToValueAtTime(f, t + glide); });
    vibrato(v, t, 5.2 + r() * 0.8, 14, 0.15 + r() * 0.1, [a, b]);
    var lp = v.filt('lowpass', 1200, 3), amp = v.gain(0);
    lp.frequency.setValueAtTime(1200, t); lp.frequency.linearRampToValueAtTime(1600 + 2600 * vel, t + 0.02);
    lp.frequency.setTargetAtTime(2400, t + 0.02, 0.15);
    a.connect(lp); b.connect(lp); chain(lp, amp, dest);
    v.play(adsr(amp.gain, t, dur, 0.008 + (1 - vel) * 0.01, 0.2, 0.75, 0.12, 0.2 * vel));
  }
  function lSquare(g, tr, n, vel, t, dur) {
    var f = mtof(n), v = new Voice(g, t, 4), dest = tr.bus(0.3), r = g.rand; t = v.t;
    var a = v.osc('square', f), b = v.osc('square', f / 2, 4), bg = v.gain(0.4);
    vibrato(v, t, 5 + r() * 0.6, 9, 0.22 + r() * 0.1, [a, b]);
    var lp = v.filt('lowpass', 1400 + 1800 * vel, 1), amp = v.gain(0);
    a.connect(lp); chain(b, bg, lp); chain(lp, amp, dest);
    v.play(adsr(amp.gain, t, dur, 0.005, 0.15, 0.7, 0.1, 0.17 * vel));
  }
  function lBell(g, tr, n, vel, t, dur) {
    var f = mtof(n), v = new Voice(g, t, 2), dest = tr.bus(0.45); t = v.t;
    var ring = clamp(dur + 1.0, 0.8, 2.6);
    var car = v.osc('sine', f), mod = v.osc('sine', f * 3.5), mg = v.gain(0);
    mg.gain.setValueAtTime(f * (1.5 + 2.5 * vel), t); mg.gain.exponentialRampToValueAtTime(f * 0.2, t + ring * 0.6);
    chain(mod, mg, car.frequency);
    var car2 = v.osc('sine', f * 2), c2g = v.gain(0.3), mg2 = v.gain(f * 1.5);
    mod.connect(mg2); mg2.connect(car2.frequency);
    var amp = v.gain(0);
    car.connect(amp); chain(car2, c2g, amp); amp.connect(dest);
    v.play(envPerc(amp.gain, t, 0.24 * vel, ring, 0.002));
  }
  function lOrch(g, tr, n, vel, t, dur) {
    var f = mtof(n), v = new Voice(g, t, 6), dest = tr.bus(0.4); t = v.t;
    var lp = v.filt('lowpass', 7000, 0.8), amp = v.gain(0);
    [[f / 2, -0.5], [f, 0.3], [f * 1.5, -0.2], [f * 2, 0.5], [f * 3, -0.4]].forEach(function (x, i) {
      var o = v.osc('sawtooth', x[0], (i % 2 ? 6 : -6)); chain(o, v.pan(x[1]), lp);
    });
    var sq = v.osc('square', f), sqg = v.gain(0.5); chain(sq, sqg, lp);
    lp.frequency.setValueAtTime(4000 + 4000 * vel, t); lp.frequency.exponentialRampToValueAtTime(1500, t + 0.25);
    chain(lp, amp, dest);
    var nz = v.noise(), hp = v.filt('highpass', 2000, 0.7), ng = v.gain(0);
    envPerc(ng.gain, t, 0.3 * vel, 0.05, 0.001); chain(nz, hp, ng, dest);
    v.play(envPerc(amp.gain, t, 0.1 * vel, Math.min(0.6, dur + 0.3), 0.004));
  }

  // ---------- Pad ----------
  function pChoir(g, tr, n, vel, t, dur) {
    var f = mtof(n), v = new Voice(g, t, 6), dest = tr.bus(0.6); t = v.t;
    var sum = v.gain(0.5), fsum = v.gain(1), amp = v.gain(0), oscs = [];
    [[-10, -0.65], [-3, -0.2], [3, 0.2], [10, 0.65]].forEach(function (x) {
      var o = v.osc('sawtooth', f, x[0]); oscs.push(o); chain(o, v.pan(x[1]), sum);
    });
    vibrato(v, t, 4.6 + g.rand() * 0.5, 8, 0.3, oscs);
    [[750, 7, 1], [1150, 9, 0.55], [2800, 12, 0.25]].forEach(function (x) {
      var bp = v.filt('bandpass', x[0], x[1]), bg = v.gain(x[2] * 3); chain(sum, bp, bg, fsum);
    });
    var body = v.filt('lowpass', 500, 0.7), bodyG = v.gain(0.25); chain(sum, body, bodyG, fsum);
    chain(fsum, amp, dest);
    v.play(adsr(amp.gain, t, dur, 0.6 * (1.3 - 0.5 * vel), 0.5, 0.85, 1.2, 0.22 * vel));
  }
  function pStrings(g, tr, n, vel, t, dur) {
    var f = mtof(n), v = new Voice(g, t, 6), dest = tr.bus(0.55); t = v.t;
    var sum = v.gain(1), lp = v.filt('lowpass', 1600 + 1400 * vel, 0.4), hp = v.filt('highpass', 200, 0.7), amp = v.gain(0), oscs = [];
    [[-12, -0.7], [-4, -0.25], [4, 0.25], [12, 0.7]].forEach(function (x) {
      var o = v.osc('sawtooth', f, x[0]); oscs.push(o); chain(o, v.pan(x[1]), sum);
    });
    vibrato(v, t, 5 + g.rand() * 0.5, 6, 0.3, oscs);
    chain(sum, lp, hp, amp, dest);
    v.play(adsr(amp.gain, t, dur, 0.35 * (1.4 - 0.6 * vel), 0.4, 0.8, 0.9, 0.11 * vel));
  }
  function pDark(g, tr, n, vel, t, dur) {
    var f = mtof(n), v = new Voice(g, t, 7), dest = tr.bus(0.6); t = v.t;
    var lp = v.filt('lowpass', 500 + 300 * vel, 2), amp = v.gain(0);
    var a = v.osc('sawtooth', f, -6), b = v.osc('sawtooth', f, 6), s = v.osc('square', f / 2), sg = v.gain(0.5),
      tri = v.osc('triangle', f * 2), tg = v.gain(0.3);
    chain(a, v.pan(-0.55), lp); chain(b, v.pan(0.55), lp); chain(s, sg, lp); chain(tri, v.pan(0.2), tg, lp);
    var lfo = v.osc('sine', 0.12), lg = v.gain(300); chain(lfo, lg, lp.frequency);
    chain(lp, amp, dest);
    v.play(adsr(amp.gain, t, dur, 1.2, 1.0, 0.9, 2.2, 0.13 * vel));
  }

  // ---------- Vox: Formant-Roboter ----------
  var VOW = { a: [780, 1200, 2800], e: [450, 1850, 2600], i: [290, 2250, 3000], o: [480, 820, 2700], u: [330, 760, 2400] };
  var CONS = {
    k: { ty: 'pl', nf: 1900, d: 0.07 }, t: { ty: 'pl', nf: 4300, d: 0.06 }, p: { ty: 'pl', nf: 900, d: 0.06 },
    d: { ty: 'vp', nf: 3600, d: 0.05 },
    s: { ty: 'fr', nf: 6500, d: 0.09 }, sh: { ty: 'fr', nf: 2700, d: 0.1 }, ks: { ty: 'fr', nf: 5200, d: 0.1 },
    z: { ty: 'vf', nf: 5500, d: 0.08, f: [260, 1700, 2600] }, v: { ty: 'vf', nf: 3200, d: 0.06, f: [260, 1100, 2300] },
    m: { ty: 'na', d: 0.07, f: [260, 1000, 2300] }, n: { ty: 'na', d: 0.07, f: [260, 1700, 2600] },
    r: { ty: 'li', d: 0.06, f: [420, 1150, 1550] }
  };
  // Frei erfundene Kommando-Rufe (c = Anlaut, v = Vokal(e), x = Auslaut)
  var PHRASES = [
    [{ c: 'k', v: 'o', x: 'r' }, { c: 'v', v: 'a' }, { c: 't', v: 'e', x: 'k' }],                       // KOR-VA-TEK
    [{ c: 'd', v: 'e', x: 's' }, { c: 't', v: 'a' }, { c: 'ks', v: 'o' }],                               // DES-TA-XO
    [{ c: 'm', v: 'a' }, { c: 'sh', v: 'o' }, { c: 'n', v: 'i' }, { c: '', v: 'u', x: 'm' }],            // MA-SHO-NI-UM
    [{ c: 'z', v: 'e' }, { c: 'r', v: 'o' }, { c: 'k', v: 'ai' }],                                       // ZE-RO-KAI
    [{ c: '', v: 'u' }, { c: 'v', v: 'e', x: 'ks' }, { c: '', v: 'io', x: 'n' }],                        // U-VEX-ION
    [{ c: 't', v: 'a', x: 'k' }, { c: 't', v: 'a', x: 'k' }, { c: 'sh', v: 'u', x: 'n' }, { c: 'd', v: 'a' }] // TAK-TAK-SHUN-DA
  ];

  function vRobot(g, tr, ph, vel, t, dur) {
    var P = PHRASES[((Math.round(num(ph, 0)) % 6) + 6) % 6];
    var v = new Voice(g, t), dest = tr.bus(0.4); t = v.t;
    var total = clamp(dur * 0.95, 0.35, 8), f0 = 92;
    var s1 = v.osc('sawtooth', f0), s2 = v.osc('square', f0 * 1.003), s3 = v.osc('square', f0 / 2);
    var g1 = v.gain(0.7), g2 = v.gain(0.35), g3 = v.gain(0.25);
    var am = v.gain(0.6), lfo = v.osc('sine', 61), lg = v.gain(0.4);
    chain(lfo, lg, am.gain);
    chain(s1, g1, am); chain(s2, g2, am); chain(s3, g3, am);
    var vAmp = v.gain(0), sum = v.gain(1);
    am.connect(vAmp);
    var F = [], fq = [8, 10, 12], fl = [1, 0.75, 0.4];
    var first = VOW[P[0].v.charAt(0)] || VOW.a;
    for (var i = 0; i < 3; i++) {
      var bp = v.filt('bandpass', first[i], fq[i]), bg = v.gain(fl[i]);
      bp.frequency.setValueAtTime(first[i], t);
      chain(vAmp, bp, bg, sum); F.push(bp);
    }
    var nz = v.noise(), nbp = v.filt('bandpass', 3000, 2.5), nAmp = v.gain(0);
    chain(nz, nbp, nAmp, sum);
    var hp = v.filt('highpass', 140, 0.7), out = v.gain(3 * vel);
    chain(sum, hp, out, dest);
    vAmp.gain.setValueAtTime(0, t); nAmp.gain.setValueAtTime(0, t);

    function vA(l, at, tau) { vAmp.gain.setTargetAtTime(l, at, tau); }
    function fm(arr, at, tau) { for (var k = 0; k < 3; k++) F[k].frequency.setTargetAtTime(arr[k], at, tau); }
    function pitch(f, at, tau) { s1.frequency.setTargetAtTime(f, at, tau); s2.frequency.setTargetAtTime(f * 1.003, at, tau); s3.frequency.setTargetAtTime(f / 2, at, tau); }
    function burst(at, nf, pk, dec) {
      nbp.frequency.setValueAtTime(nf, at);
      nAmp.gain.setValueAtTime(0, at); nAmp.gain.linearRampToValueAtTime(pk, at + 0.003);
      nAmp.gain.setTargetAtTime(0, at + 0.003, Math.max(dec, 0.003));
    }
    function hiss(at, d, nf, pk) {
      nbp.frequency.setValueAtTime(nf, at);
      nAmp.gain.setValueAtTime(0, at); nAmp.gain.linearRampToValueAtTime(pk, at + 0.015);
      nAmp.gain.setTargetAtTime(0, at + Math.max(0.02, d - 0.012), 0.008);
    }
    function cons(C, at, cd) {
      switch (C.ty) {
        case 'pl': vA(0, at, 0.004); burst(at + cd * 0.55, C.nf, 0.75, cd * 0.25); break;
        case 'vp': vA(0.2, at, 0.005); burst(at + cd * 0.5, C.nf, 0.35, cd * 0.2); break;
        case 'fr': vA(0, at, 0.006); hiss(at, cd, C.nf, 0.55); break;
        case 'vf': vA(0.4, at, 0.008); fm(C.f, at, 0.01); hiss(at, cd, C.nf, 0.3); break;
        case 'na': vA(0.45, at, 0.01); fm(C.f, at, 0.008); break;
        case 'li': vA(0.8, at, 0.01); fm(C.f, at, 0.01); break;
        default: vA(1, at, 0.012);
      }
    }

    var sumW = 0;
    P.forEach(function (s) { sumW += 1 + (s.x ? 0.35 : 0); });
    var unit = total * 0.94 / sumW, cur = t, last = P.length - 1;
    for (var si = 0; si < P.length; si++) {
      var s = P[si], L = unit, C = CONS[s.c], cd = C ? Math.min(C.d, L * 0.4) : 0;
      if (si === 0) pitch(f0 * 1.1, cur, 0.01);
      else if (si === 1) pitch(f0, cur, 0.03);
      if (C) cons(C, cur, cd);
      var vs = cur + cd, vl = L - cd, nv = s.v.length;
      vA(1, vs, 0.01);
      if (si === last && si > 0) pitch(f0 * 0.86, vs, vl * 0.5);
      for (var j = 0; j < nv; j++) fm(VOW[s.v.charAt(j)] || VOW.a, vs + j * vl / nv, j === 0 ? 0.02 : vl / nv * 0.35);
      cur += L;
      if (s.x && CONS[s.x]) {
        var lc = unit * 0.35;
        cons(CONS[s.x], cur, Math.min(CONS[s.x].d * 1.2, lc));
        cur += lc;
      } else if (si < last && cur - 0.03 > vs + 0.02) {
        vA(0.35, cur - 0.03, 0.01);
      }
    }
    vA(0, t + total, 0.02);
    nAmp.gain.setTargetAtTime(0, t + total, 0.01);
    v.play(t + total + 0.2);
  }

  var NOTE_FN = {
    synthbass: bSynth, ebmbass: bEbm, slapbass: bSlap, subbass: bSub,
    guitar: rGuitar, stab: rStab, clav: rClav, drone: rDrone,
    sawlead: lSaw, squarelead: lSquare, bell: lBell, orchhit: lOrch,
    choir: pChoir, strings: pStrings, darkpad: pDark,
    robot: vRobot
  };

  // ---------- Gemeinsames Scheduling (Live + Offline) ----------
  function scheduleStep(g, song, pid, step, t, sd, active) {
    var pat = song && song.patterns && song.patterns[pid];
    if (!pat) return;
    var r = g.rand, h = g.hum, now = g.ctx.currentTime + 0.002;
    var accent = (step % 4 === 0) ? 1 : (step % 2 === 0 ? 0.92 : 0.84);
    function jit(ms) { return (r() + r() - 1) * ms * 0.001 * h; }
    function hv(vel, w) { return clamp(vel * (1 - (1 - accent) * w * h) * (1 + (r() - 0.5) * 0.18 * h), 0.02, 1); }
    for (var ti = 0; ti < TRACK_IDS.length; ti++) {
      var id = TRACK_IDS[ti];
      if (active && active.indexOf(id) < 0) continue;
      if (g.cache['v_' + id] === 0) continue;       // stumm -> CPU sparen
      var data = pat[id];
      if (!data) continue;
      var instr = instrumentFor(song, id), tr = g.tracks[id];
      if (id === 'drums') {
        for (var ri = 0; ri < DRUM_ROWS.length; ri++) {
          var rn = DRUM_ROWS[ri], row = data[rn];
          if (!row) continue;
          var vel = clamp(num(row[step], 0), 0, 1);
          if (!(vel > 0)) continue;
          var rh = ROW_H[rn];
          if (rn === 'snare') {                      // Rolls: Crescendo / Decrescendo
            var b = 0, f = 0;
            while (step - b - 1 >= 0 && num(row[step - b - 1], 0) > 0) b++;
            while (step + f + 1 < row.length && num(row[step + f + 1], 0) > 0) f++;
            var run = b + f + 1;
            if (run >= 3) {
              var pos = b / (run - 1), fac = ((step - b) % 8 !== 0) ? 0.6 + 0.4 * pos : 1 - 0.35 * pos;
              vel *= 1 - (1 - fac) * (0.4 + 0.6 * h);
            }
          }
          if (vel < 0.45) vel *= 1 - 0.3 * h;          // Ghosts leiser
          vel = hv(vel, rh.acc);
          var dt = Math.max(now, t + jit(rh.j));
          try {
            playDrum(g, tr, instr, rn, vel, dt, step);
            if (rn === 'kick') pumpAt(g, dt, vel, sd);
          } catch (e) { /* Note überspringen */ }
        }
      } else if (Array.isArray(data)) {
        var evs = [];
        for (var k = 0; k < data.length; k++) {
          var e = data[k];
          if (e && Math.round(num(e.step, -1)) === step) evs.push(e);
        }
        if (!evs.length) continue;
        var th = TRK_H[id] || TRK_H.lead;
        if (evs.length > 1) {
          evs.sort(function (x, y) { return num(x.note, 0) - num(y.note, 0); });
          if (step % 2 === 1) evs.reverse();            // Upstroke
        }
        for (var q = 0; q < evs.length; q++) {
          var ev = evs[q], len = Math.max(0.25, num(ev.len, id === 'vox' ? 4 : 1));
          var nt = Math.max(now, t + (th.late + q * th.strum) * 0.001 * h + jit(th.j));
          try {
            NOTE_FN[instr](g, tr, ev.note, hv(clamp(num(ev.vel, 0.8), 0, 1), th.acc), nt, len * sd, len);
          } catch (err) { /* Note überspringen */ }
        }
      }
    }
  }

  // ---------- Live-Engine ----------
  function create(ctx) {
    if (!ctx) { var AC = window.AudioContext || window.webkitAudioContext; ctx = new AC(); }
    var g = buildGraph(ctx);
    var eng = { ctx: ctx, analyser: g.analyser, isPlaying: false, onStep: null, onEnd: null, song: null };
    var st = null, timer = null, gen = 0, timeouts = new Set();

    function clearTimers() {
      if (timer) { clearInterval(timer); timer = null; }
      timeouts.forEach(function (id) { clearTimeout(id); });
      timeouts.clear();
    }
    function later(fn, delayMs) {
      var id = setTimeout(function () { timeouts.delete(id); fn(); }, Math.max(0, delayMs));
      timeouts.add(id);
    }
    function notify(info, t) {
      var my = gen;
      later(function () { if (gen === my && eng.onStep) { try { eng.onStep(info); } catch (e) { console.error(e); } } },
        (t - ctx.currentTime) * 1000);
    }
    function finish(t) {
      if (timer) { clearInterval(timer); timer = null; }
      st = null;
      var my = gen;
      later(function () {
        if (gen !== my) return;
        eng.isPlaying = false;
        g.bedOn = false; mixGraph(g, eng.song, false);
        if (eng.onEnd) { try { eng.onEnd(); } catch (e) { console.error(e); } }
      }, (t - ctx.currentTime) * 1000);
    }

    function tick() {
      var song = eng.song;
      if (!st || !song) return;
      mixGraph(g, song, false);
      var now = ctx.currentTime;
      if (st.next < now - 0.25) st.next = now + 0.02;   // nach Tab-Pause
      var guard = 0;
      while (st && st.next < now + LOOKAHEAD && guard++ < 64) {
        var steps = stepCount(song), sd = stepDur(song), pid, active = null, sec = st.section;
        if (st.step >= steps) { st.step = 0; if (st.mode === 'song') { st.section++; sec = st.section; } }
        if (st.mode === 'song') {
          var arr = Array.isArray(song.arrangement) ? song.arrangement : [];
          if (sec >= arr.length) { finish(st.next); return; }
          var a = arr[sec] || {};
          pid = a.pattern;
          active = Array.isArray(a.active) ? a.active : null;
        } else pid = st.pattern;
        var t = st.next + ((st.step % 2 === 1) ? clamp(num(song.swing, 0), 0, 0.5) * sd : 0);
        scheduleStep(g, song, pid, st.step, t, sd, active);
        notify({ mode: st.mode, section: sec, pattern: pid, step: st.step }, t);
        st.step++; st.next += sd;
        if (st.step >= steps) { st.step = 0; if (st.mode === 'song') st.section++; }
      }
    }

    function killVoices() {
      var now = ctx.currentTime;
      g.gates.forEach(function (gt) {
        var p = gt.gain;
        p.cancelScheduledValues(now); p.setValueAtTime(p.value, now);
        p.setTargetAtTime(0, now, 0.01); p.setValueAtTime(1, now + 0.1);
      });
      g.active.forEach(function (v) { v.kill(now + 0.07); });
      g.lastLead = {};
    }

    eng.setSong = function (song) { eng.song = song; mixGraph(g, song, false); };
    eng.applyMix = function () { mixGraph(g, eng.song, false); };

    eng.play = function (opts) {
      opts = opts || {};
      var song = eng.song;
      if (!song) return;
      var was = eng.isPlaying;
      if (was) eng.stop();
      if (ctx.state === 'suspended' && ctx.resume) ctx.resume();
      var mode = opts.mode === 'loop' ? 'loop' : 'song';
      var pats = song.patterns || {}, pattern = opts.pattern;
      if (mode === 'loop' && !(pattern in pats)) pattern = Object.keys(pats)[0];
      gen++;
      st = { mode: mode, section: Math.max(0, Math.floor(num(opts.section, 0))), pattern: pattern, step: 0, next: ctx.currentTime + (was ? 0.13 : 0.08) };
      eng.isPlaying = true;
      g.bedOn = true;
      mixGraph(g, song, false);
      timer = setInterval(tick, TICK_MS);
      tick();
    };

    eng.stop = function () {
      gen++;
      clearTimers();
      st = null;
      eng.isPlaying = false;
      g.bedOn = false;
      killVoices();
      mixGraph(g, eng.song, false);
    };

    eng.preview = function (trackId, noteOrRow, vel) {
      if (ctx.state === 'suspended' && ctx.resume) ctx.resume();
      var song = eng.song || {}, id = TRACK_IDS.indexOf(trackId) >= 0 ? trackId : 'lead';
      var tr = g.ptracks[id];
      if (!tr) tr = g.ptracks[id] = makeTrack(g, id, id + '_pv');
      var trk = findTrack(song, id), lvl = trk ? clamp(num(trk.volume, 0.7), 0.05, 1) : 0.7;
      tr.level = lvl;
      setP(g, 'pv_' + id, tr.vol.gain, lvl, false); setP(g, 'ps_' + id, tr.sendVol.gain, lvl, false);
      if (!eng.isPlaying) mixGraph(g, song.tracks ? song : null, false);
      else trackFx(g, tr, song, lvl, false);
      var t = ctx.currentTime + 0.03, sd = stepDur(song), instr = instrumentFor(song, id);
      vel = clamp(num(vel, 0.9), 0, 1) || 0.9;
      try {
        if (id === 'drums') {
          var row = DRUM_ROWS.indexOf(noteOrRow) >= 0 ? noteOrRow : DRUM_ROWS[clamp(Math.round(num(noteOrRow, 0)), 0, 5)];
          playDrum(g, tr, instr, row, vel, t, null);
        } else {
          var len = id === 'vox' ? 8 : (id === 'pad' ? Math.max(4, Math.round(0.8 / sd)) : 2);
          NOTE_FN[instr](g, tr, noteOrRow, vel, t, len * sd, len);
        }
      } catch (e) { console.error(e); }
    };

    return eng;
  }

  // ---------- Offline-Render ----------
  function renderOffline(song, onProgress) {
    return new Promise(function (resolve, reject) {
      var OAC = window.OfflineAudioContext || window.webkitOfflineAudioContext;
      if (!OAC) { reject(new Error('OfflineAudioContext nicht verfügbar')); return; }
      var sr = 44100, total = songDuration(song) + 2, frames = Math.max(1, Math.ceil(total * sr));
      var octx;
      try { octx = new OAC(2, frames, sr); } catch (e) { reject(e); return; }
      var g = buildGraph(octx);
      g.rand = seeded((song && song.seed != null ? song.seed : 'x') + '|' + (song && song.bpm));
      g.bedOn = true;
      mixGraph(g, song, true);
      var prog = function (p) { if (onProgress) { try { onProgress(clamp(p, 0, 1)); } catch (e) { /* */ } } };

      // Ereignisliste aller Schritte
      var ev = [], arr = Array.isArray(song.arrangement) ? song.arrangement : [];
      var steps = stepCount(song), sd = stepDur(song), sw = clamp(num(song.swing, 0), 0, 0.5) * sd, base = 0.01;
      for (var s = 0; s < arr.length; s++) {
        var a = arr[s] || {}, act = Array.isArray(a.active) ? a.active : null;
        for (var k = 0; k < steps; k++) {
          ev.push({ t: base + (k % 2 === 1 ? sw : 0), pid: a.pattern, step: k, active: act });
          base += sd;
        }
      }
      var idx = 0;
      function scheduleUntil(tEnd) {
        while (idx < ev.length && ev[idx].t < tEnd) {
          var e = ev[idx++];
          scheduleStep(g, song, e.pid, e.step, e.t, sd, e.active);
        }
      }

      var CH = 2, M = 0.15;
      var useSuspend = typeof octx.suspend === 'function' && total > CH * 1.5;
      prog(0);
      if (useSuspend) {
        scheduleUntil(CH + M);
        var hook = function (k) {
          var at = k * CH;
          if (at >= total - 0.1) { scheduleUntil(Infinity); return; }
          octx.suspend(at).then(function () {
            scheduleUntil((k + 1) * CH + M);
            prog(at / total);
            hook(k + 1);
            octx.resume();
          }, function () { scheduleUntil(Infinity); });
        };
        try { hook(1); } catch (e) { scheduleUntil(Infinity); }
      } else {
        scheduleUntil(Infinity);
      }

      var done = function (buf) { prog(1); resolve(buf); };
      try {
        var p = octx.startRendering();
        if (p && typeof p.then === 'function') p.then(done, reject);
        else octx.oncomplete = function (e) { done(e.renderedBuffer); };
      } catch (e) { reject(e); }
    });
  }

  IG.Engine = {
    INSTRUMENTS: INSTRUMENTS,
    DRUM_ROWS: DRUM_ROWS,
    create: create,
    renderOffline: renderOffline,
    songDuration: songDuration
  };
})(window.IG);
