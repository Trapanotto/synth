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

  // ---------- Helfer ----------
  function mtof(m) {
    m = num(m, 60);
    if (IG.Music && typeof IG.Music.midiToFreq === 'function') return IG.Music.midiToFreq(m);
    return 440 * Math.pow(2, (m - 69) / 12);
  }
  function num(x, d) { return (typeof x === 'number' && isFinite(x)) ? x : d; }
  function clamp(x, a, b) { return x < a ? a : (x > b ? b : x); }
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
  function chain() {
    for (var i = 0; i < arguments.length - 1; i++) arguments[i].connect(arguments[i + 1]);
    return arguments[arguments.length - 1];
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
    var n = 2048, c = new Float32Array(n), i, x;
    if (key === 'gtr') {          // asymmetrisch, hart
      var off = 0.15, k = 4, ref = Math.tanh(k * (1 + off)) - Math.tanh(k * off);
      for (i = 0; i < n; i++) { x = i / (n - 1) * 2 - 1; c[i] = (Math.tanh(k * (x + off)) - Math.tanh(k * off)) / ref; }
    } else {
      var kk = Number(key) || 2, nt = Math.tanh(kk);
      for (i = 0; i < n; i++) { x = i / (n - 1) * 2 - 1; c[i] = Math.tanh(kk * x) / nt; }
    }
    g.curves[key] = c;
    return c;
  }

  // ---------- Voice: sammelt Nodes, räumt via onended auf ----------
  function Voice(g, t) {
    this.g = g; this.ctx = g.ctx; this.t = Math.max(t, g.ctx.currentTime);
    this.nodes = []; this.srcs = []; this.ended = 0; this.done = false;
  }
  Voice.prototype.add = function (n) { this.nodes.push(n); return n; };
  Voice.prototype.gain = function (v) { var n = this.ctx.createGain(); n.gain.value = v; return this.add(n); };
  Voice.prototype.osc = function (type, f, det) {
    var o = this.ctx.createOscillator(); o.type = type; o.frequency.value = f;
    if (det) o.detune.value = det;
    this.srcs.push(o); return this.add(o);
  };
  Voice.prototype.noise = function () {
    var s = this.ctx.createBufferSource(); s.buffer = this.g.noiseBuf; s.loop = true;
    s._off = Math.random() * 1.5; this.srcs.push(s); return this.add(s);
  };
  Voice.prototype.filt = function (type, f, q, gain) {
    var b = this.ctx.createBiquadFilter(); b.type = type; b.frequency.value = f;
    if (q != null) b.Q.value = q;
    if (gain != null) b.gain.value = gain;
    return this.add(b);
  };
  Voice.prototype.pan = function (p) {
    if (this.ctx.createStereoPanner) { var s = this.ctx.createStereoPanner(); s.pan.value = p; return this.add(s); }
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

  // ---------- Graph / Mixer ----------
  function makeIR(ctx, secs) {
    var sr = ctx.sampleRate, len = Math.floor(sr * secs), buf = ctx.createBuffer(2, len, sr);
    var pre = Math.floor(sr * 0.012);
    for (var ch = 0; ch < 2; ch++) {
      var d = buf.getChannelData(ch), y = 0;
      for (var i = 0; i < len; i++) {
        if (i < pre) { d[i] = 0; continue; }
        var x = (i - pre) / (len - pre);
        var a = 0.75 - 0.6 * x;                 // wird dunkler
        y += ((Math.random() * 2 - 1) - y) * a;
        d[i] = y * Math.pow(1 - x, 2.2) * Math.exp(-x * 2.5);
      }
    }
    return buf;
  }

  function makeTrack(g, id, key) {
    var ctx = g.ctx;
    var tr = { id: id, key: key || id, vol: ctx.createGain(), sendVol: ctx.createGain(), buses: {}, gtr: null };
    tr.vol.gain.value = 0; tr.sendVol.gain.value = 0;
    tr.vol.connect(g.dryIn); tr.sendVol.connect(g.revIn);
    tr.bus = function (level) {
      var k = Math.round(clamp(level, 0, 1) * 100), b = tr.buses[k];
      if (!b) {
        b = ctx.createGain(); b.connect(tr.vol);
        if (k > 0) { var s = ctx.createGain(); s.gain.value = k / 100; b.connect(s); s.connect(tr.sendVol); }
        tr.buses[k] = b;
      }
      return b;
    };
    return tr;
  }

  function buildGraph(ctx) {
    var g = { ctx: ctx, active: new Set(), curves: {}, lastLead: {}, cache: {}, tracks: {}, ptracks: {} };
    var sr = ctx.sampleRate, nb = ctx.createBuffer(1, Math.floor(sr * 2), sr), nd = nb.getChannelData(0);
    for (var i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;
    g.noiseBuf = nb;

    g.dryIn = ctx.createGain();           // Transport-Gates (Stop-Fade)
    g.revIn = ctx.createGain();
    var hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 24; hp.Q.value = 0.6;
    var masterIn = ctx.createGain(); masterIn.gain.value = 0.5;
    g.clean = ctx.createGain(); g.clean.gain.value = 1;
    g.drivePre = ctx.createGain(); g.drivePre.gain.value = 1;
    g.driveShaper = ctx.createWaveShaper(); g.driveShaper.curve = getCurve(g, '2'); g.driveShaper.oversample = 'none';
    g.driveWet = ctx.createGain(); g.driveWet.gain.value = 0;
    g.conv = ctx.createConvolver(); g.conv.buffer = makeIR(ctx, 2.6);
    g.revRet = ctx.createGain(); g.revRet.gain.value = 0;
    g.comp = ctx.createDynamicsCompressor();
    g.comp.threshold.value = -9; g.comp.knee.value = 4; g.comp.ratio.value = 14;
    g.comp.attack.value = 0.003; g.comp.release.value = 0.2;
    g.out = ctx.createGain(); g.out.gain.value = 0.9;
    g.analyser = ctx.createAnalyser(); g.analyser.fftSize = 2048; g.analyser.smoothingTimeConstant = 0.8;

    chain(g.dryIn, hp, masterIn, g.clean, g.comp);
    chain(masterIn, g.drivePre, g.driveShaper, g.driveWet, g.comp);
    chain(g.revIn, g.conv, g.revRet, g.comp);
    chain(g.comp, g.out, g.analyser, ctx.destination);

    TRACK_IDS.forEach(function (id) { g.tracks[id] = makeTrack(g, id); });
    return g;
  }

  function setP(g, key, param, v, immediate) {
    if (g.cache[key] === v) return;
    g.cache[key] = v;
    var now = g.ctx.currentTime;
    if (immediate) { param.cancelScheduledValues(now); param.setValueAtTime(v, now); param.value = v; }
    else { param.cancelScheduledValues(now); param.setTargetAtTime(v, now, 0.02); }
  }

  function trackLevel(song, id, anySolo) {
    var t = findTrack(song, id);
    if (!t) return anySolo ? 0 : 0.7;
    var audible = anySolo ? !!t.solo : !t.mute;
    return audible ? clamp(num(t.volume, 0.7), 0, 1) : 0;
  }

  function mixGraph(g, song, immediate) {
    if (!song) return;
    var ts = Array.isArray(song.tracks) ? song.tracks : [];
    var anySolo = ts.some(function (t) { return t && t.solo; });
    TRACK_IDS.forEach(function (id) {
      var v = trackLevel(song, id, anySolo), tr = g.tracks[id];
      setP(g, 'v_' + id, tr.vol.gain, v, immediate);
      setP(g, 's_' + id, tr.sendVol.gain, v, immediate);
    });
    var m = song.master || {};
    var drive = clamp(num(m.drive, 0.3), 0, 1), rev = clamp(num(m.reverb, 0.25), 0, 1);
    setP(g, 'clean', g.clean.gain, 1 - 0.6 * drive, immediate);
    setP(g, 'pre', g.drivePre.gain, 1 + drive * 4, immediate);
    setP(g, 'wet', g.driveWet.gain, drive * 0.55, immediate);
    setP(g, 'rev', g.revRet.gain, rev * 0.9, immediate);
  }

  // ---------- Drums ----------
  function finishOut(v, mix, dest, drive) {
    if (drive) { var pre = v.gain(1.4), sh = v.shape(String(drive)); chain(mix, pre, sh, dest); }
    else mix.connect(dest);
  }

  function dKick(g, tr, t, vel, o) {
    var v = new Voice(g, t), dest = tr.bus(o.send); t = v.t;
    var osc = v.osc('sine', o.f0);
    osc.frequency.setValueAtTime(o.f0, t);
    osc.frequency.exponentialRampToValueAtTime(o.f1, t + o.pd);
    var amp = v.gain(0), end = envPerc(amp.gain, t, o.lvl * vel, o.ad, 0.001);
    if (o.drive) { var pre = v.gain(1.6), sh = v.shape(String(o.drive)); chain(osc, pre, sh, amp); }
    else osc.connect(amp);
    if (o.lp) { var lp = v.filt('lowpass', o.lp, 0.7); chain(amp, lp, dest); } else amp.connect(dest);
    if (o.click) {
      var n = v.noise(), hp = v.filt('highpass', o.clickF || 3000, 0.7), cg = v.gain(0);
      envPerc(cg.gain, t, o.click * vel, 0.012, 0.0005);
      chain(n, hp, cg, dest);
    }
    v.play(end);
  }

  function dSnare(g, tr, t, vel, o) {
    var v = new Voice(g, t), dest = tr.bus(o.send), mix = v.gain(1), end; t = v.t;
    var tone = v.osc('triangle', o.tone * 1.5);
    tone.frequency.setValueAtTime(o.tone * 1.5, t);
    tone.frequency.exponentialRampToValueAtTime(o.tone, t + 0.025);
    var tg = v.gain(0); end = envPerc(tg.gain, t, o.tlvl * vel, o.toneDec);
    chain(tone, tg, mix);
    var n = v.noise(), nf = v.filt(o.ntype, o.nf, o.nq), nhp = v.filt('highpass', 350, 0.7), ng = v.gain(0);
    var e2 = o.gate ? gateEnv(ng.gain, t, o.nlvl * vel, o.gate, 0.07) : envPerc(ng.gain, t, o.nlvl * vel, o.ndec);
    chain(n, nf, nhp, ng, mix);
    end = Math.max(end, e2);
    if (o.metal) {
      var m1 = v.osc('square', 545), m2 = v.osc('square', 817), mbp = v.filt('bandpass', 2600, 2), mg = v.gain(0);
      envPerc(mg.gain, t, o.metal * vel, 0.07);
      m1.connect(mbp); m2.connect(mbp); chain(mbp, mg, mix);
    }
    finishOut(v, mix, dest, o.drive);
    v.play(end);
  }

  var HAT_RATIOS = [2, 3, 4.16, 5.43, 6.79, 8.21];
  function dMetal(g, tr, t, vel, o) {
    var v = new Voice(g, t), dest = tr.bus(o.send); t = v.t;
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
    var v = new Voice(g, t), dest = tr.bus(o.send), mix = v.gain(1); t = v.t;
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
    var v = new Voice(g, t), dest = tr.bus(o.send), mix = v.gain(1), end = t; t = v.t;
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

  function dClap(g, tr, t, vel, o) {
    var v = new Voice(g, t), dest = tr.bus(o.send); t = v.t;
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
    var v = new Voice(g, t), dest = tr.bus(o.send); t = v.t;
    var a = v.osc('square', 540), b = v.osc('square', 800), bp = v.filt('bandpass', 900, 1.5), amp = v.gain(0);
    a.connect(bp); b.connect(bp);
    var end = envPerc(amp.gain, t, o.lvl * vel, o.dec, 0.0008);
    chain(bp, amp, dest);
    v.play(end);
  }

  var KITS = {
    industrial: {
      kick: [dKick, { f0: 170, f1: 42, pd: 0.11, ad: 0.5, click: 0.45, clickF: 2500, drive: 3, send: 0.04, lvl: 0.95 }],
      snare: [dSnare, { tone: 200, toneDec: 0.09, tlvl: 0.5, ntype: 'bandpass', nf: 1800, nq: 0.7, nlvl: 1.0, gate: 0.17, metal: 0.3, drive: 2, send: 0.32 }],
      hat: [dMetal, { base: 47, dec: 0.045, bp: 9000, hp: 7000, lvl: 0.42, noise: 0.35, send: 0.1 }],
      ohat: [dMetal, { base: 47, dec: 0.32, bp: 9000, hp: 6500, lvl: 0.36, noise: 0.35, send: 0.14 }],
      tom: [dTom, { f0: 140, f1: 68, dec: 0.42, lvl: 0.8, noise: 0.18, drive: 2, send: 0.22 }],
      perc: [dAnvil, { base: 520, dec: 0.7, lvl: 0.33, drive: 1.5, send: 0.35 }]
    },
    techno: {
      kick: [dKick, { f0: 230, f1: 48, pd: 0.05, ad: 0.55, click: 0.3, clickF: 4000, drive: 1.2, send: 0.03, lvl: 1.0 }],
      snare: [dSnare, { tone: 185, toneDec: 0.07, tlvl: 0.55, ntype: 'highpass', nf: 1500, nq: 0.5, nlvl: 0.6, ndec: 0.2, send: 0.22 }],
      hat: [dMetal, { base: 40, dec: 0.05, bp: 10000, hp: 8000, lvl: 0.36, noise: 0.15, send: 0.08 }],
      ohat: [dMetal, { base: 40, dec: 0.35, bp: 10000, hp: 7500, lvl: 0.3, noise: 0.15, send: 0.12 }],
      tom: [dTom, { f0: 180, f1: 110, dec: 0.3, lvl: 0.7, noise: 0.08, send: 0.2 }],
      perc: [dClap, { nf: 1100, lvl: 0.75, dec: 0.16, send: 0.3 }]
    },
    break: {
      kick: [dKick, { f0: 130, f1: 55, pd: 0.06, ad: 0.28, click: 0.55, clickF: 3000, send: 0.02, lvl: 0.95 }],
      snare: [dSnare, { tone: 230, toneDec: 0.05, tlvl: 0.45, ntype: 'bandpass', nf: 2600, nq: 0.9, nlvl: 0.9, ndec: 0.12, send: 0.1 }],
      hat: [dMetal, { base: 55, dec: 0.025, bp: 9500, hp: 8500, lvl: 0.34, noise: 0.5, send: 0.05 }],
      ohat: [dMetal, { base: 55, dec: 0.16, bp: 9500, hp: 8000, lvl: 0.3, noise: 0.5, send: 0.06 }],
      tom: [dTom, { f0: 240, f1: 160, dec: 0.16, lvl: 0.6, noise: 0.1, send: 0.1 }],
      perc: [dCowbell, { lvl: 0.32, dec: 0.09, send: 0.1 }]
    },
    ambient: {
      kick: [dKick, { f0: 95, f1: 38, pd: 0.2, ad: 0.9, click: 0, lp: 400, send: 0.25, lvl: 0.9 }],
      snare: [dSnare, { tone: 160, toneDec: 0.15, tlvl: 0.25, ntype: 'lowpass', nf: 2500, nq: 0.5, nlvl: 0.5, ndec: 0.45, send: 0.7 }],
      hat: [dMetal, { base: 60, dec: 0.06, bp: 7000, hp: 5000, lvl: 0.16, noise: 0.6, send: 0.5 }],
      ohat: [dMetal, { base: 60, dec: 0.9, bp: 7000, hp: 5000, lvl: 0.12, noise: 0.6, att: 0.15, send: 0.6, metal: 0 }],
      tom: [dTom, { f0: 85, f1: 50, dec: 1.1, lvl: 0.8, noise: 0.1, send: 0.55 }],
      perc: [dAnvil, { base: 330, dec: 1.6, lvl: 0.22, send: 0.7 }]
    }
  };

  function playDrum(g, tr, kit, row, vel, t) {
    var k = KITS[kit] || KITS.industrial, d = k[row];
    if (d) d[0](g, tr, t, vel, d[1]);
  }

  // ---------- Bass ----------
  function bSynth(g, tr, n, vel, t, dur) {
    var f = mtof(n), v = new Voice(g, t), dest = tr.bus(0.05); t = v.t;
    var a = v.osc('sawtooth', f, -6), b = v.osc('sawtooth', f, 6), s = v.osc('sine', f), sg = v.gain(0.5);
    var lp = v.filt('lowpass', 140, 7), amp = v.gain(0);
    lp.frequency.setValueAtTime(140, t);
    lp.frequency.linearRampToValueAtTime(160 + vel * 1800, t + 0.006);
    lp.frequency.setTargetAtTime(280, t + 0.006, 0.09);
    a.connect(lp); b.connect(lp); chain(s, sg, amp); chain(lp, amp, dest);
    v.play(adsr(amp.gain, t, dur, 0.004, 0.25, 0.75, 0.06, 0.36 * vel));
  }
  function bEbm(g, tr, n, vel, t, dur) {
    var f = mtof(n), v = new Voice(g, t), dest = tr.bus(0.06); t = v.t;
    var a = v.osc('sawtooth', f), b = v.osc('square', f, 5), bg = v.gain(0.4), s = v.osc('sine', f), sg = v.gain(0.35);
    var lp = v.filt('lowpass', 120, 14), sh = v.shape('2.5'), amp = v.gain(0);
    lp.frequency.setValueAtTime(120, t);
    lp.frequency.linearRampToValueAtTime(400 + vel * 2400, t + 0.003);
    lp.frequency.setTargetAtTime(200, t + 0.003, 0.04);
    a.connect(lp); chain(b, bg, lp); chain(lp, sh, amp); chain(s, sg, amp); amp.connect(dest);
    v.play(adsr(amp.gain, t, Math.min(dur * 0.75, 0.22), 0.002, 0.08, 0.5, 0.03, 0.3 * vel));
  }
  function bSlap(g, tr, n, vel, t, dur) {
    var f = mtof(n), v = new Voice(g, t), dest = tr.bus(0.06); t = v.t;
    var a = v.osc('triangle', f * 1.06), b = v.osc('sawtooth', f * 1.06), bg = v.gain(0.5);
    [a, b].forEach(function (o) { o.frequency.setValueAtTime(f * 1.06, t); o.frequency.exponentialRampToValueAtTime(f, t + 0.02); });
    var lp = v.filt('lowpass', 5000, 3), amp = v.gain(0);
    lp.frequency.setValueAtTime(1500 + vel * 3500, t);
    lp.frequency.setTargetAtTime(700, t, 0.05);
    a.connect(lp); chain(b, bg, lp); chain(lp, amp, dest);
    var nz = v.noise(), bp = v.filt('bandpass', 1800, 1.5), ng = v.gain(0);
    envPerc(ng.gain, t, 0.35 * vel, 0.015, 0.0005);
    chain(nz, bp, ng, dest);
    v.play(adsr(amp.gain, t, dur, 0.002, 0.18, 0.45, 0.05, 0.42 * vel));
  }
  function bSub(g, tr, n, vel, t, dur) {
    var f = mtof(n), v = new Voice(g, t), dest = tr.bus(0); t = v.t;
    var a = v.osc('sine', f), b = v.osc('triangle', f), bg = v.gain(0.25), lp = v.filt('lowpass', 300, 0.7), amp = v.gain(0);
    a.connect(lp); chain(b, bg, lp); chain(lp, amp, dest);
    v.play(adsr(amp.gain, t, dur, 0.01, 0.15, 0.9, 0.08, 0.5 * vel));
  }

  // ---------- Riff ----------
  function guitarBus(g, tr) {
    if (tr.gtr) return tr.gtr;
    var c = g.ctx;
    function bq(type, f, q, gain) { var b = c.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; if (gain != null) b.gain.value = gain; return b; }
    var inp = c.createGain(), pre = c.createGain(); pre.gain.value = 10;
    var sh = c.createWaveShaper(); sh.curve = getCurve(g, 'gtr'); sh.oversample = '4x';
    var out = c.createGain(); out.gain.value = 0.17;
    chain(inp, bq('highpass', 100, 0.7), pre, sh, bq('highpass', 75, 0.7), bq('peaking', 120, 1, 3),
      bq('peaking', 750, 1, -4), bq('peaking', 1900, 1.2, 3), bq('lowpass', 3600, 0.9), bq('lowpass', 4200, 0.6),
      out, tr.bus(0.12));
    tr.gtr = inp;
    return inp;
  }
  function rGuitar(g, tr, n, vel, t, dur, len) {
    var f = mtof(n), v = new Voice(g, t), dest = guitarBus(g, tr), palm = len <= 1, end; t = v.t;
    var a = v.osc('sawtooth', f, -8), b = v.osc('sawtooth', f, 7), c = v.osc('square', f), cg = v.gain(0.5);
    var lp = v.filt('lowpass', palm ? 900 : 5000, palm ? 1.2 : 0.5), amp = v.gain(0);
    if (palm) {
      lp.frequency.setValueAtTime(1500, t); lp.frequency.setTargetAtTime(480, t, 0.04);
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
    var f = mtof(n), v = new Voice(g, t), dest = tr.bus(0.25); t = v.t;
    var lp = v.filt('lowpass', 4500, 4), amp = v.gain(0);
    [[f, -10, 'sawtooth', 1], [f, 10, 'sawtooth', 1], [f * 2, 0, 'sawtooth', 0.5], [f, 0, 'square', 0.6]].forEach(function (x) {
      var o = v.osc(x[2], x[0], x[1]), og = v.gain(x[3]); chain(o, og, lp);
    });
    lp.frequency.setValueAtTime(4500, t); lp.frequency.setTargetAtTime(700, t, 0.05);
    chain(lp, amp, dest);
    v.play(adsr(amp.gain, t, Math.min(dur, 0.22), 0.003, 0.08, 0.5, 0.06, 0.13 * vel));
  }
  function rClav(g, tr, n, vel, t, dur) {
    var f = mtof(n), v = new Voice(g, t), dest = tr.bus(0.12); t = v.t;
    var a = v.osc('square', f), b = v.osc('sawtooth', f * 2), bg = v.gain(0.4);
    var hp = v.filt('highpass', 250, 0.7), lp = v.filt('lowpass', 3500, 6), amp = v.gain(0);
    lp.frequency.setValueAtTime(1200 + 2600 * vel, t); lp.frequency.setTargetAtTime(900, t, 0.06);
    a.connect(hp); chain(b, bg, hp); chain(hp, lp, amp, dest);
    var nz = v.noise(), nhp = v.filt('highpass', 3000, 0.7), ng = v.gain(0);
    envPerc(ng.gain, t, 0.12 * vel, 0.006, 0.0005); chain(nz, nhp, ng, dest);
    v.play(adsr(amp.gain, t, Math.min(dur, 0.4), 0.002, 0.12, 0.35, 0.04, 0.2 * vel));
  }
  function rDrone(g, tr, n, vel, t, dur) {
    var f = mtof(n), v = new Voice(g, t), dest = tr.bus(0.3); t = v.t;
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
    var f = mtof(n), v = new Voice(g, t), dest = tr.bus(0.35); t = v.t;
    var last = g.lastLead[tr.key], legato = last && t >= last.t && t - last.end < 0.25;
    var from = legato ? last.f : f * Math.pow(2, -0.6 / 12), glide = legato ? 0.06 : 0.035;
    g.lastLead[tr.key] = { f: f, t: t, end: t + dur };
    var a = v.osc('sawtooth', from, -7), b = v.osc('sawtooth', from, 7);
    [a, b].forEach(function (o) { o.frequency.setValueAtTime(from, t); o.frequency.exponentialRampToValueAtTime(f, t + glide); });
    vibrato(v, t, 5.6, 14, 0.18, [a, b]);
    var lp = v.filt('lowpass', 1200, 3), amp = v.gain(0);
    lp.frequency.setValueAtTime(1200, t); lp.frequency.linearRampToValueAtTime(3600, t + 0.02);
    lp.frequency.setTargetAtTime(2400, t + 0.02, 0.15);
    a.connect(lp); b.connect(lp); chain(lp, amp, dest);
    v.play(adsr(amp.gain, t, dur, 0.008, 0.2, 0.75, 0.12, 0.2 * vel));
  }
  function lSquare(g, tr, n, vel, t, dur) {
    var f = mtof(n), v = new Voice(g, t), dest = tr.bus(0.3); t = v.t;
    var a = v.osc('square', f), b = v.osc('square', f / 2, 4), bg = v.gain(0.4);
    vibrato(v, t, 5.2, 9, 0.25, [a, b]);
    var lp = v.filt('lowpass', 2600, 1), amp = v.gain(0);
    a.connect(lp); chain(b, bg, lp); chain(lp, amp, dest);
    v.play(adsr(amp.gain, t, dur, 0.005, 0.15, 0.7, 0.1, 0.15 * vel));
  }
  function lBell(g, tr, n, vel, t, dur) {
    var f = mtof(n), v = new Voice(g, t), dest = tr.bus(0.45); t = v.t;
    var ring = clamp(dur + 1.0, 0.8, 2.6);
    var car = v.osc('sine', f), mod = v.osc('sine', f * 3.5), mg = v.gain(0);
    mg.gain.setValueAtTime(f * 3, t); mg.gain.exponentialRampToValueAtTime(f * 0.2, t + ring * 0.6);
    chain(mod, mg, car.frequency);
    var car2 = v.osc('sine', f * 2), c2g = v.gain(0.3), mg2 = v.gain(f * 1.5);
    mod.connect(mg2); mg2.connect(car2.frequency);
    var amp = v.gain(0);
    car.connect(amp); chain(car2, c2g, amp); amp.connect(dest);
    v.play(envPerc(amp.gain, t, 0.2 * vel, ring, 0.002));
  }
  function lOrch(g, tr, n, vel, t, dur) {
    var f = mtof(n), v = new Voice(g, t), dest = tr.bus(0.4); t = v.t;
    var lp = v.filt('lowpass', 7000, 0.8), amp = v.gain(0);
    [[f / 2, -0.5], [f, 0.3], [f * 1.5, -0.2], [f * 2, 0.5], [f * 3, -0.4]].forEach(function (x, i) {
      var o = v.osc('sawtooth', x[0], (i % 2 ? 6 : -6)); chain(o, v.pan(x[1]), lp);
    });
    var sq = v.osc('square', f), sqg = v.gain(0.5); chain(sq, sqg, lp);
    lp.frequency.setValueAtTime(7000, t); lp.frequency.exponentialRampToValueAtTime(1500, t + 0.25);
    chain(lp, amp, dest);
    var nz = v.noise(), hp = v.filt('highpass', 2000, 0.7), ng = v.gain(0);
    envPerc(ng.gain, t, 0.3 * vel, 0.05, 0.001); chain(nz, hp, ng, dest);
    v.play(envPerc(amp.gain, t, 0.1 * vel, Math.min(0.6, dur + 0.3), 0.004));
  }

  // ---------- Pad ----------
  function pChoir(g, tr, n, vel, t, dur) {
    var f = mtof(n), v = new Voice(g, t), dest = tr.bus(0.6); t = v.t;
    var sum = v.gain(0.5), fsum = v.gain(1), amp = v.gain(0), oscs = [];
    [[-10, -0.65], [-3, -0.2], [3, 0.2], [10, 0.65]].forEach(function (x) {
      var o = v.osc('sawtooth', f, x[0]); oscs.push(o); chain(o, v.pan(x[1]), sum);
    });
    vibrato(v, t, 4.8, 8, 0.3, oscs);
    [[750, 7, 1], [1150, 9, 0.55], [2800, 12, 0.25]].forEach(function (x) {
      var bp = v.filt('bandpass', x[0], x[1]), bg = v.gain(x[2] * 3); chain(sum, bp, bg, fsum);
    });
    var body = v.filt('lowpass', 500, 0.7), bodyG = v.gain(0.25); chain(sum, body, bodyG, fsum);
    chain(fsum, amp, dest);
    v.play(adsr(amp.gain, t, dur, 0.6, 0.5, 0.85, 1.2, 0.22 * vel));
  }
  function pStrings(g, tr, n, vel, t, dur) {
    var f = mtof(n), v = new Voice(g, t), dest = tr.bus(0.55); t = v.t;
    var sum = v.gain(1), lp = v.filt('lowpass', 2400, 0.4), hp = v.filt('highpass', 200, 0.7), amp = v.gain(0), oscs = [];
    [[-12, -0.7], [-4, -0.25], [4, 0.25], [12, 0.7]].forEach(function (x) {
      var o = v.osc('sawtooth', f, x[0]); oscs.push(o); chain(o, v.pan(x[1]), sum);
    });
    vibrato(v, t, 5.2, 6, 0.3, oscs);
    chain(sum, lp, hp, amp, dest);
    v.play(adsr(amp.gain, t, dur, 0.35, 0.4, 0.8, 0.9, 0.09 * vel));
  }
  function pDark(g, tr, n, vel, t, dur) {
    var f = mtof(n), v = new Voice(g, t), dest = tr.bus(0.6); t = v.t;
    var lp = v.filt('lowpass', 650, 2), amp = v.gain(0);
    var a = v.osc('sawtooth', f, -6), b = v.osc('sawtooth', f, 6), s = v.osc('square', f / 2), sg = v.gain(0.5),
      tri = v.osc('triangle', f * 2), tg = v.gain(0.3);
    chain(a, v.pan(-0.55), lp); chain(b, v.pan(0.55), lp); chain(s, sg, lp); chain(tri, v.pan(0.2), tg, lp);
    var lfo = v.osc('sine', 0.12), lg = v.gain(300); chain(lfo, lg, lp.frequency);
    chain(lp, amp, dest);
    v.play(adsr(amp.gain, t, dur, 1.2, 1.0, 0.9, 2.2, 0.12 * vel));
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
    for (var ti = 0; ti < TRACK_IDS.length; ti++) {
      var id = TRACK_IDS[ti];
      if (active && active.indexOf(id) < 0) continue;
      if (g.cache['v_' + id] === 0) continue;       // stumm -> CPU sparen
      var data = pat[id];
      if (!data) continue;
      var instr = instrumentFor(song, id), tr = g.tracks[id];
      if (id === 'drums') {
        for (var r = 0; r < DRUM_ROWS.length; r++) {
          var row = data[DRUM_ROWS[r]];
          if (!row) continue;
          var vel = num(row[step], 0);
          if (vel > 0) { try { playDrum(g, tr, instr, DRUM_ROWS[r], clamp(vel, 0, 1), t); } catch (e) { /* Note überspringen */ } }
        }
      } else if (Array.isArray(data)) {
        for (var k = 0; k < data.length; k++) {
          var e = data[k];
          if (!e || Math.round(num(e.step, -1)) !== step) continue;
          var len = Math.max(0.25, num(e.len, id === 'vox' ? 4 : 1));
          try {
            NOTE_FN[instr](g, tr, e.note, clamp(num(e.vel, 0.8), 0, 1), t, len * sd, len);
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
      [g.dryIn.gain, g.revIn.gain].forEach(function (p) {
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
      mixGraph(g, song, false);
      timer = setInterval(tick, TICK_MS);
      tick();
    };

    eng.stop = function () {
      gen++;
      clearTimers();
      st = null;
      eng.isPlaying = false;
      killVoices();
    };

    eng.preview = function (trackId, noteOrRow, vel) {
      if (ctx.state === 'suspended' && ctx.resume) ctx.resume();
      var song = eng.song || {}, id = TRACK_IDS.indexOf(trackId) >= 0 ? trackId : 'lead';
      var tr = g.ptracks[id];
      if (!tr) tr = g.ptracks[id] = makeTrack(g, id, id + '_pv');
      var trk = findTrack(song, id), lvl = trk ? clamp(num(trk.volume, 0.7), 0.05, 1) : 0.7;
      setP(g, 'pv_' + id, tr.vol.gain, lvl, false); setP(g, 'ps_' + id, tr.sendVol.gain, lvl, false);
      var m = song.master || {};
      if (!eng.isPlaying) setP(g, 'rev', g.revRet.gain, clamp(num(m.reverb, 0.25), 0, 1) * 0.9, false);
      var t = ctx.currentTime + 0.03, sd = stepDur(song), instr = instrumentFor(song, id);
      vel = clamp(num(vel, 0.9), 0, 1) || 0.9;
      try {
        if (id === 'drums') {
          var row = DRUM_ROWS.indexOf(noteOrRow) >= 0 ? noteOrRow : DRUM_ROWS[clamp(Math.round(num(noteOrRow, 0)), 0, 5)];
          playDrum(g, tr, instr, row, vel, t);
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
      mixGraph(g, song, true);
      var prog = function (p) { if (onProgress) { try { onProgress(clamp(p, 0, 1)); } catch (e) { /* */ } } };

      // Ereignisliste aller Schritte
      var ev = [], arr = Array.isArray(song.arrangement) ? song.arrangement : [];
      var steps = stepCount(song), sd = stepDur(song), sw = clamp(num(song.swing, 0), 0, 0.5) * sd, base = 0;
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
