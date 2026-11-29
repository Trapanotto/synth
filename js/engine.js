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
  var V1_IDS = { drums: 1, bass: 1, riff: 1, lead: 1, pad: 1, vox: 1 };
  var LOOKAHEAD = 0.12, TICK_MS = 25, POS_MS = 33, MAX_VOICES = 12, HOLD = 30, SLOW_EVERY = 4, OFF_WIN = 0.1;

  var STYLE_TRIM = { march: 0.85, techno: 0.95, funk: 1.5, ambient: 1.4 };
  // Humanize-Profile je Rolle: j = Streuung ms, late = laid back ms, strum = ms je Akkordton, acc = Akzentgewicht
  var ROW_H = { kick: { j: 1.5, acc: 0.3 }, snare: { j: 4, acc: 0.4 }, hat: { j: 7, acc: 1.2 }, ohat: { j: 6, acc: 0.6 },
    tom: { j: 5, acc: 0.5 }, perc: { j: 6, acc: 0.6 } };
  var TRK_H = { bass: { j: 2, late: 4, strum: 0, acc: 0.4 }, riff: { j: 3, late: 6, strum: 7, acc: 0.5 },
    lead: { j: 6, late: 2, strum: 0, acc: 0.3 }, pad: { j: 10, late: 0, strum: 8, acc: 0.1 }, vox: { j: 5, late: 0, strum: 0, acc: 0 },
    fx: { j: 4, late: 0, strum: 0, acc: 0.1 }, perc: { j: 5, late: 0, strum: 0, acc: 0.5 } };
  var ROW_PAN = { kick: 0, snare: 0.04, hat: 0.28, ohat: 0.34, tom: 0, perc: -0.3 };
  var MASTER_DEF = { volume: 1, drive: 0.3, reverb: 0.25, delay: 0.3, grit: 0.5, tape: 0.4, width: 0.5, pump: 0.3, humanize: 0.5 };
  var MASTER_LABEL = { volume: 'Master-Lautstärke', drive: 'Drive', reverb: 'Hall', delay: 'Echo', grit: 'Grit', tape: 'Tape', width: 'Breite', pump: 'Pumpen', humanize: 'Humanize' };
  var DUCK = { bass: 0.55, riff: 0.4, pad: 0.65 };   // Sidechain: geduckte Rollen

  // ---------- Helfer ----------
  function num(x, d) { return (typeof x === 'number' && isFinite(x)) ? x : d; }
  function clamp(x, a, b) { return x < a ? a : (x > b ? b : x); }
  function clampF(f) { return clamp(f, 20, 20000); }
  function mtof(m) {
    m = num(m, 60);
    if (IG.Music && typeof IG.Music.midiToFreq === 'function') return IG.Music.midiToFreq(m);
    return 440 * Math.pow(2, (m - 69) / 12);
  }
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
  function lcg(seed) { var s = (seed >>> 0) || 1; return function () { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; }; }

  // ---------- Songmodell (IG.Song) ----------
  function isV2(s) { return !!(s && s.version === 2 && Array.isArray(s.tracks)); }
  function toV2(song) {
    if (!song || typeof song !== 'object') return null;
    var S = IG.Song;
    if (!S) return isV2(song) ? song : null;
    try {
      if (isV2(song)) return (typeof S.normalize === 'function' ? S.normalize(song) : song) || song;
      return S.migrate(song);
    } catch (e) { return isV2(song) ? song : null; }
  }
  function songDuration(song) {
    var s = toV2(song);
    if (!s || !IG.Song) return 0;
    try { return num(IG.Song.duration(s), 0); } catch (e) { return 0; }
  }
  function roleOf(track) { return (track && track.role) || (track && V1_IDS[track.id] ? track.id : (track && track.kind === 'drums' ? 'drums' : 'lead')); }
  function kindOf(track) { return (track && track.kind) || (roleOf(track) === 'drums' ? 'drums' : 'notes'); }
  function laneOf(owner, target) {
    var a = owner && owner.automation;
    if (!Array.isArray(a)) return null;
    for (var i = 0; i < a.length; i++) if (a[i] && a[i].target === target && Array.isArray(a[i].points) && a[i].points.length) return a[i];
    return null;
  }
  function laneVal(owner, target, step) {
    if (step == null || !IG.Song) return undefined;
    var l = laneOf(owner, target);
    if (!l) return undefined;
    var v = IG.Song.autoValue(l, step);
    return (typeof v === 'number' && isFinite(v)) ? clamp(v, 0, 1) : undefined;
  }
  // Normierter Lane-Wert -> Parameterwert (Schema-Eintrag)
  function denorm(p, v) {
    if (!p) return v;
    if (p.type === 'select') { var o = p.options || []; return o.length ? o[clamp(Math.round(v * (o.length - 1)), 0, o.length - 1)].value : p.def; }
    if (p.type === 'toggle') return v >= 0.5 ? 1 : 0;
    var mn = num(p.min, 0), mx = num(p.max, 1);
    if (p.curve === 'log' && mn > 0 && mx > mn) return mn * Math.pow(mx / mn, v);
    return mn + v * (mx - mn);
  }
  var SCHEMA_MAP = {};
  function schemaEntry(list, cacheKey, id) {
    var m = SCHEMA_MAP[cacheKey];
    if (!m) { m = SCHEMA_MAP[cacheKey] = {}; (list || []).forEach(function (p) { if (p && p.id) m[p.id] = p; }); }
    return m[id] || null;
  }
  function devSchema(dev, id) { var T = IG.Devices && IG.Devices.TYPES && IG.Devices.TYPES[dev]; return T ? schemaEntry(T.params, 'd:' + dev, id) : null; }
  function fxSchema(type, id) { var T = IG.FX && IG.FX.TYPES && IG.FX.TYPES[type]; return T ? schemaEntry(T.params, 'f:' + type, id) : null; }

  // Geräte-Parameter (Automation > Track-Werte > Geräte-Defaults > Inline-Default)
  var DEFC = {};
  function devDefs(dev) {
    if (!DEFC[dev]) DEFC[dev] = (IG.Devices && typeof IG.Devices.defaults === 'function') ? IG.Devices.defaults(dev) : {};
    return DEFC[dev];
  }
  function mkP(trk) {
    var pr = (trk && trk.params) || {}, d = devDefs(trk && trk.device), ov = trk && trk.over;
    return function (id) {
      var v = ov && ov[id] !== undefined ? ov[id] : pr[id];
      if (v === undefined || v === null || (typeof v === 'number' && !isFinite(v))) v = d[id];
      return v;
    };
  }
  function N(P, id, def) { var v = P(id); return (typeof v === 'number' && isFinite(v)) ? v : def; }
  function Sv(P, id, def) { var v = P(id); return typeof v === 'string' ? v : def; }

  // Hüllkurven
  function envPerc(p, t, peak, dec, att) {
    att = att || 0.001; peak = Math.max(peak, 0.0003);
    p.setValueAtTime(0, t);
    p.linearRampToValueAtTime(peak, t + att);
    p.exponentialRampToValueAtTime(0.0001, t + att + Math.max(dec, 0.005));
    return t + att + dec + 0.02;
  }
  function adsr(p, t, dur, a, d, s, r, peak) {
    a = Math.max(a, 0.001);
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
    if (key === 'gtr') {
      var off = 0.15, k = 5, ref = Math.tanh(k * (1 + off)) - Math.tanh(k * off);
      for (i = 0; i < n; i++) { x = i / (n - 1) * 2 - 1; c[i] = (Math.tanh(k * (x + off)) - Math.tanh(k * off)) / ref; }
    } else if (key === 'tape') {
      var kt = 1.5, b = 0.12, s = 1 / (kt * (1 - Math.pow(Math.tanh(kt * b), 2)));
      for (i = 0; i < n; i++) { x = i / (n - 1) * 2 - 1; c[i] = (Math.tanh(kt * (x + b)) - Math.tanh(kt * b)) * s; }
    } else if (key === 'stair') {
      for (i = 0; i < n; i++) { x = i / (n - 1) * 2 - 1; c[i] = Math.round(x * 15) / 15; }
    } else if (key.indexOf('bits') === 0) {
      var L = Math.pow(2, clamp(Number(key.slice(4)) || 16, 1, 16) - 1);
      for (i = 0; i < n; i++) { x = i / (n - 1) * 2 - 1; c[i] = Math.round(x * L) / L; }
    } else if (key === 'safe') {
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
    this.drift = drift || 0; this.rel = 0.1; this.out = null; this.released = false;
    this.nodes = []; this.srcs = []; this.ended = 0; this.done = false;
  }
  Voice.prototype.add = function (n) { this.nodes.push(n); return n; };
  Voice.prototype.gain = function (v) { var n = this.ctx.createGain(); n.gain.value = v; return this.add(n); };
  Voice.prototype.o = function (dest) { this.out = this.gain(1); this.out.connect(dest); return this.out; };
  Voice.prototype.osc = function (type, f, det) {
    var o = this.ctx.createOscillator(); o.type = type; o.frequency.value = f;
    var d = (det || 0) + (this.drift ? (this.g.rand() - 0.5) * 2 * this.drift : 0);
    if (d) o.detune.value = d;
    this.srcs.push(o); return this.add(o);
  };
  Voice.prototype.noise = function () {
    var s = this.ctx.createBufferSource(); s.buffer = this.g.noiseBuf; s.loop = true;
    s._off = this.g.rand() * 1.5; this.srcs.push(s); return this.add(s);
  };
  Voice.prototype.buf = function (buffer, rate) {
    var s = this.ctx.createBufferSource(); s.buffer = buffer; s.playbackRate.value = rate || 1;
    this.srcs.push(s); return this.add(s);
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
  Voice.prototype.release = function (when, rel) {
    if (this.done) return;
    when = Math.max(when, this.ctx.currentTime);
    rel = Math.max(0.01, rel == null ? this.rel : rel);
    if (this.out && !this.released) {
      var p = this.out.gain;
      try { p.cancelScheduledValues(when); p.setValueAtTime(1, when); p.setTargetAtTime(0, when, rel / 4); } catch (e) { /* */ }
    }
    this.released = true;
    this.kill(when + (this.out ? rel * 1.6 + 0.03 : 0.02));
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

  // ---------- Graph-Bausteine (dauerhafte Knoten werden je Kanal registriert, damit Entfernen alles aufräumt) ----------
  var REG = null;
  function reg(n) { if (REG) REG.nodes.push(n); return n; }
  function withReg(r, fn) { var old = REG; REG = r; try { return fn(); } finally { REG = old; } }
  function G(ctx, v) { var n = ctx.createGain(); n.gain.value = v; return reg(n); }
  function BQ(ctx, type, f, q, gain) {
    var b = ctx.createBiquadFilter(); b.type = type; b.frequency.value = f;
    if (q != null) b.Q.value = q;
    if (gain != null) b.gain.value = gain;
    return reg(b);
  }
  function WS(g, key, os) { var w = g.ctx.createWaveShaper(); w.curve = getCurve(g, key); w.oversample = os || 'none'; return reg(w); }
  function PAN(ctx, p) {
    if (ctx.createStereoPanner) { var s = ctx.createStereoPanner(); s.pan.value = p; return reg(s); }
    return G(ctx, 1);
  }
  function DL(ctx, max, t) { var d = ctx.createDelay(max); d.delayTime.value = t; return reg(d); }
  function MER(ctx) { return reg(ctx.createChannelMerger(2)); }
  function LFO(g, type, f, depth, target) {
    var o = g.ctx.createOscillator(); o.type = type; o.frequency.value = f;
    var lg = G(g.ctx, depth); o.connect(lg); lg.connect(target); o.start(0);
    if (REG) { REG.nodes.push(o); REG.oscs.push(o); }
    lg.osc = o;
    return lg;
  }
  function COMP(ctx, th, ratio, att, rel, knee) {
    var c = ctx.createDynamicsCompressor();
    c.threshold.value = th; c.ratio.value = ratio; c.attack.value = att; c.release.value = rel; c.knee.value = knee;
    return reg(c);
  }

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
      var d = DL(c, 0.1, x[0]);
      LFO(g, 'sine', x[1], depth, d.delayTime);
      chain(inp, d, G(c, wet * 0.6), PAN(c, x[2]), out);
    });
    return { inp: inp, out: out };
  }

  // Spurkanal: Stimmen -> bus(level) -> Rack -> Fader -> Mute -> (Rollen-Inserts) -> Duck -> Pan -> Ausgang (Master/Gruppe)
  // Geräte-Sends (Hall pro Stimme) pre-Rack; Delay/Flanger post-Mute; Mixer-Sends hall/echo post-Pan.
  function makeTrack(g, track, key, preview) {
    var c = g.ctx, role = roleOf(track);
    var tr = { id: track.id, key: key || String(track.id), role: role, kind: kindOf(track), drumKind: kindOf(track) === 'drums',
      preview: !!preview, track: track, level: 0.7, buses: {}, routes: [], voices: [], held: {}, pm: null,
      reg: { nodes: [], oscs: [] }, dest: null, pLanes: [], fxOver: null };
    withReg(tr.reg, function () {
      tr.vol = G(c, 0); tr.mg = G(c, 0); tr.sendVol = G(c, 0); tr.delVol = G(c, 0); tr.flVol = G(c, 0);
      tr.crushVol = G(c, 0); tr.gateVol = G(c, 0); tr.cIn = G(c, 1); tr.cTap = G(c, 0); tr.duck = G(c, 1);
      tr.rackIn = G(c, 1); tr.pan = PAN(c, 0); tr.outNode = G(c, 1); tr.hallS = G(c, 0); tr.echoS = G(c, 0);
      var rOut = G(c, 1); chain(tr.rackIn, rOut, tr.vol);
      tr.rack = { sig: '', mods: [], ps: [], out: rOut, start: rOut };
      tr.vol.connect(tr.mg);
      var post = tr.mg;
      if (role === 'pad') { var ch = makeChorus(g, 0.0022, 0.6); post.connect(ch.inp); post = ch.out; }
      if (role === 'bass') {
        var bIn = G(c, 1), bOut = G(c, 1); post.connect(bIn);
        bIn.connect(bOut);
        tr.bgWet = G(c, 0.2);
        chain(bIn, G(c, 3), WS(g, '4'), BQ(c, 'highpass', 160, 0.7), BQ(c, 'lowpass', 2800, 0.7), tr.bgWet, bOut);
        post = bOut;
      }
      if (role === 'vox') {
        var rIn = G(c, 1), rO = G(c, 1); post.connect(rIn);
        tr.rDry = G(c, 1); chain(rIn, tr.rDry, rO);
        var ring = G(c, 0); tr.ringOsc = LFO(g, 'sine', 147, 1, ring.gain).osc;
        tr.rWet = G(c, 0); chain(rIn, ring, tr.rWet, rO);
        post = rO;
      }
      if (tr.drumKind) {                 // Drum-Bus je Drum-Spur: parallel komprimiert/übersteuert + Raum
        var dIn = G(c, 1), dOutN = G(c, 1); post.connect(dIn); dIn.connect(dOutN);
        tr.drumPar = G(c, 0.3);
        chain(dIn, COMP(c, -32, 8, 0.002, 0.12, 6), WS(g, '4'), BQ(c, 'highpass', 60, 0.7), tr.drumPar, dOutN);
        tr.droomG = G(c, 0.16); chain(dIn, tr.droomG, g.gRoom);
        post = dOutN;
      }
      chain(post, tr.duck, tr.pan, tr.outNode);
      chain(tr.pan, tr.hallS, g.gHall); chain(tr.pan, tr.echoS, g.gDelay);
      tr.sendVol.connect(tr.drumKind ? g.gRoom : g.gHall);
      chain(tr.mg, tr.delVol, g.gDelay);
      chain(tr.mg, tr.flVol, g.gFlange);
      chain(tr.cTap, tr.cIn, tr.crushVol, g.gCrush);
      tr.gateVol.connect(g.gGate);
    });
    tr.bus = function (level) {
      var k = Math.round(clamp(level, 0, 1) * 100), b = tr.buses[k];
      if (!b) {
        withReg(tr.reg, function () {
          b = G(c, 1); b.connect(tr.rackIn); b.connect(tr.cTap);
          if (k > 0) { var s = G(c, k / 100); b.connect(s); s.connect(tr.sendVol); }
        });
        tr.buses[k] = b;
      }
      return b;
    };
    return tr;
  }
  function makeGroup(g, grp) {
    var c = g.ctx, ch = { id: grp.id, key: 'g:' + grp.id, isGroup: true, group: grp, reg: { nodes: [], oscs: [] }, routes: [], voices: [], held: {}, dest: null, fxOver: null };
    withReg(ch.reg, function () {
      ch.inp = G(c, 1); ch.rackIn = ch.inp; ch.vol = G(c, 1); ch.mg = G(c, 1); ch.pan = PAN(c, 0); ch.outNode = G(c, 1);
      var rOut = G(c, 1); chain(ch.rackIn, rOut, ch.vol);
      ch.rack = { sig: '', mods: [], ps: [], out: rOut, start: rOut };
      chain(ch.vol, ch.mg, ch.pan, ch.outNode);
    });
    return ch;
  }
  // Ausgang umhängen (kurz ausblenden -> umstecken -> einblenden)
  function setDest(g, ch, dest, imm) {
    if (ch.dest === dest) return;
    var old = ch.dest;
    ch.dest = dest;
    if (!old || imm) { if (old) { try { ch.outNode.disconnect(old); } catch (e) { /* */ } } ch.outNode.connect(dest); return; }
    var p = ch.outNode.gain, now = g.ctx.currentTime;
    p.cancelScheduledValues(now); p.setTargetAtTime(0, now, 0.008);
    setTimeout(function () {
      if (ch.dead) return;
      try { ch.outNode.disconnect(old); } catch (e) { /* */ }
      if (ch.dest) ch.outNode.connect(ch.dest);
      var n2 = g.ctx.currentTime; p.cancelScheduledValues(n2); p.setTargetAtTime(1, n2, 0.008);
    }, 40);
  }
  // dauerhafte Geräte-Ausgänge (Amp, ROM-Kette, PM) mit Hall-Send-Pegel verbinden
  function routeDev(tr, node, level) {
    var k = Math.round(clamp(level, 0, 1) * 100), r = null;
    for (var i = 0; i < tr.routes.length; i++) if (tr.routes[i].node === node) r = tr.routes[i];
    if (r && r.k === k) return;
    var bus = tr.bus(k / 100);
    node.connect(bus);
    if (r) { try { node.disconnect(r.bus); } catch (e) { /* */ } r.k = k; r.bus = bus; }
    else tr.routes.push({ node: node, k: k, bus: bus });
  }
  function unroute(tr, node) {
    tr.routes = tr.routes.filter(function (r) { return r.node !== node; });
    try { node.disconnect(); } catch (e) { /* */ }
  }

  function buildGraph(ctx) {
    var g = { ctx: ctx, active: new Set(), curves: {}, lastLead: {}, cache: {}, tracks: {}, groups: {}, order: [], gorder: [], ptracks: {},
      bufs: {}, bufN: 0, rand: Math.random, hum: 0.5, pump: 0.3, panScale: 1, grit: 0.5, bedOn: false, bpm: 120, nid: 0,
      pmReady: false, expr: {}, metro: false, duckList: [] };
    var sr = ctx.sampleRate, nb = ctx.createBuffer(1, Math.floor(sr * 2), sr), nd = nb.getChannelData(0);
    for (var i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;
    g.noiseBuf = nb;

    g.gDry = G(ctx, 1); g.gHall = G(ctx, 1); g.gRoom = G(ctx, 1); g.gDelay = G(ctx, 1);
    g.gFlange = G(ctx, 1); g.gCrush = G(ctx, 1); g.gGate = G(ctx, 1);
    g.gates = [g.gDry, g.gHall, g.gRoom, g.gDelay, g.gFlange, g.gCrush, g.gGate];
    g.sum = G(ctx, 1);
    g.gDry.connect(g.sum);

    // Hall / Raum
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

    // Gated Reverb
    var gateConv = ctx.createConvolver();
    gateConv.buffer = makeIR(ctx, 0.32, { pre: 0.003, er: 16, erSpan: 0.02, erLvl: 0.7, decay: 1, bright: 0.9, dark: 0.45, flat: true });
    g.gateVCA = G(ctx, 0); g.gateRet = G(ctx, 0.9);
    chain(g.gGate, BQ(ctx, 'highpass', 300, 0.7), gateConv, g.gateVCA, g.gateRet, g.sum);

    // Ping-Pong-Delay (Feedback-Verzerrung mit Steigungsausgleich -> Schleifenverstärkung < 1)
    var dIn = G(ctx, 1); dIn.channelCount = 1; dIn.channelCountMode = 'explicit'; dIn.channelInterpretation = 'speakers';
    g.dL = DL(ctx, 2, 0.36); g.dR = DL(ctx, 2, 0.36);
    var dMerge = MER(ctx);
    g.dFb = G(ctx, 0.35); g.dDirtPre = G(ctx, 1); g.dDirtPost = G(ctx, 0.33); g.dRet = G(ctx, 0);
    chain(g.gDelay, dIn, BQ(ctx, 'highpass', 280, 0.7), g.dL);
    g.dL.connect(dMerge, 0, 0); g.dL.connect(g.dR); g.dR.connect(dMerge, 0, 1);
    chain(g.dR, BQ(ctx, 'lowpass', 3500, 0.7), BQ(ctx, 'highpass', 250, 0.7), g.dDirtPre, WS(g, '3'), g.dDirtPost, g.dFb, g.dL);
    chain(dMerge, g.dRet, g.sum);
    chain(g.dRet, G(ctx, 0.25), g.hallIn);

    // Flanger-Send (Feedback 0,62 < 1)
    var fl = DL(ctx, 0.05, 0.0045);
    LFO(g, 'sine', 0.13, 0.0015, fl.delayTime);
    var flFb = G(ctx, 0.62); g.flRet = G(ctx, 0);
    chain(g.gFlange, fl, g.flRet, g.sum);
    chain(fl, BQ(ctx, 'highpass', 150, 0.7), flFb, fl);

    // Bitcrusher-Send
    var crAM = G(ctx, 0.5); LFO(g, 'square', 4410, 0.5, crAM.gain);
    g.crRet = G(ctx, 0);
    chain(g.gCrush, G(ctx, 1.8), WS(g, 'stair'), crAM, BQ(ctx, 'highpass', 250, 0.7), g.crRet, g.sum);

    // Master
    g.mVol = G(ctx, 1); g.masterIn = G(ctx, 0.35);
    chain(g.sum, BQ(ctx, 'highpass', 24, 0.6), g.mVol, g.masterIn);
    var driveSum = G(ctx, 1);
    g.clean = G(ctx, 1); g.drivePre = G(ctx, 1); g.driveWet = G(ctx, 0);
    chain(g.masterIn, g.clean, driveSum);
    chain(g.masterIn, g.drivePre, WS(g, '3.5'), BQ(ctx, 'lowpass', 9000, 0.7), g.driveWet, driveSum);
    var glue = COMP(ctx, -18, 3.5, 0.01, 0.2, 6);
    var wow = DL(ctx, 0.05, 0.005);
    g.wowG = LFO(g, 'sine', 0.55, 0, wow.delayTime);
    g.flutG = LFO(g, 'sine', 6.5, 0, wow.delayTime);
    g.tapePre = G(ctx, 0.6); g.tapePost = G(ctx, 1 / 0.6);
    g.lowShelf = BQ(ctx, 'lowshelf', 110, null, 0); g.highShelf = BQ(ctx, 'highshelf', 8500, null, 0);
    var widthIn = G(ctx, 1);
    chain(driveSum, glue, wow, g.tapePre, WS(g, 'tape'), g.tapePost, BQ(ctx, 'highpass', 15, 0.7), g.lowShelf, g.highShelf, widthIn);
    var bedN = ctx.createBufferSource(); bedN.buffer = nb; bedN.loop = true;
    g.bedNoise = G(ctx, 0); chain(bedN, BQ(ctx, 'highpass', 300, 0.7), BQ(ctx, 'lowpass', 6000, 0.7), g.bedNoise, widthIn);
    bedN.start(0);
    g.bedHum = G(ctx, 0);
    [[50, 1], [100, 0.5], [150, 0.25]].forEach(function (h) {
      var o = ctx.createOscillator(); o.frequency.value = h[0]; chain(o, G(ctx, h[1]), g.bedHum); o.start(0);
    });
    g.bedHum.connect(widthIn);
    var split = ctx.createChannelSplitter(2), merge = MER(ctx);
    g.wLL = G(ctx, 1); g.wRR = G(ctx, 1); g.wLR = G(ctx, 0); g.wRL = G(ctx, 0);
    widthIn.connect(split);
    split.connect(g.wLL, 0); split.connect(g.wLR, 0); split.connect(g.wRR, 1); split.connect(g.wRL, 1);
    g.wLL.connect(merge, 0, 0); g.wRL.connect(merge, 0, 0); g.wRR.connect(merge, 0, 1); g.wLR.connect(merge, 0, 1);
    var limiter = COMP(ctx, -6, 20, 0.001, 0.08, 0);
    g.out = G(ctx, 0.88);
    g.safe = WS(g, 'safe');
    g.analyser = ctx.createAnalyser(); g.analyser.fftSize = 2048; g.analyser.smoothingTimeConstant = 0.8;
    chain(merge, limiter, g.out, g.safe, g.analyser, ctx.destination);
    return g;
  }

  // AudioParam knackfrei setzen; at = Zeitpunkt (Lookahead/Offline), Wiederholungen werden übersprungen
  function setP(g, key, param, v, immediate, at) {
    if (g.cache[key] === v || typeof v !== 'number' || !isFinite(v)) return;
    g.cache[key] = v;
    var t = at == null ? g.ctx.currentTime : Math.max(at, g.ctx.currentTime);
    param.cancelScheduledValues(t);
    if (immediate) { param.setValueAtTime(v, t); if (at == null) param.value = v; }
    else param.setTargetAtTime(v, t, 0.02);
  }

  // Spur mit Gerät (resolve, falls nötig)
  var RESOLVED = typeof WeakMap === 'function' ? new WeakMap() : null;
  function devTrack(track) {
    var D = IG.Devices;
    if (D && typeof D.resolve === 'function') {
      var done = RESOLVED && track.params && typeof track.params === 'object' && RESOLVED.get(track.params) === track.device;
      if (!done) {
        var al = typeof D.allowed === 'function' ? D.allowed(track) : null;
        var ok = track.device && track.params && D.TYPES && D.TYPES[track.device] && (!al || al.indexOf(track.device) >= 0);
        // auch bei gültigem Gerät einmal auflösen: füllt fehlende Parameter aus Preset/Defaults (z.B. nach IG.Song.addTrack)
        try { D.resolve(track); } catch (e) { /* Rückfall unten */ }
        if (RESOLVED && track.params && typeof track.params === 'object') RESOLVED.set(track.params, track.device);
        void ok;
      }
    }
    if (!track.device) track.device = kindOf(track) === 'drums' ? 'drum' : (roleOf(track) === 'vox' ? 'vox' : 'synth');
    return track;
  }

  // ---------- Geräte-Ketten (dauerhaft) ----------
  var CAB = { '4x12': [4200, 0.9, 6000, 1000, 0], '2x12': [5000, 0.8, 7000, 1800, 1.5], '1x12': [3500, 1.3, 5500, 1500, 3], 'aus': [15000, 0.7, 19000, 1000, 0] };
  function guitarBus(g, tr) {
    if (tr.gb) return tr.gb.inp;
    var c = g.ctx, b = {};
    withReg(tr.reg, function () {
      b.inp = G(c, 1); b.tight = BQ(c, 'highpass', 120, 0.8); b.boost = BQ(c, 'peaking', 850, 0.9, 7);
      b.pre1 = G(c, 7); b.pre2 = G(c, 3.5); b.distG = G(c, 1); b.cleanG = G(c, 0); b.sum = G(c, 1);
      chain(b.inp, b.tight, b.boost);
      chain(b.boost, b.pre1, WS(g, 'gtr', '4x'), BQ(c, 'highpass', 90, 0.7), b.pre2, WS(g, '3', '4x'), b.distG, b.sum);
      chain(b.boost, b.cleanG, b.sum);
      b.bass = BQ(c, 'peaking', 110, 1, 2); b.mid = BQ(c, 'peaking', 480, 1.2, -4); b.pres = BQ(c, 'peaking', 2700, 1.3, 5);
      b.treb = BQ(c, 'highshelf', 4000, null, 0); b.lp1 = BQ(c, 'lowpass', 4200, 0.9); b.lp2 = BQ(c, 'lowpass', 6000, 0.6);
      b.cpk = BQ(c, 'peaking', 1000, 1, 0); b.out = G(c, 0.12);
      chain(b.sum, b.bass, b.mid, b.pres, b.treb, b.lp1, b.lp2, b.cpk, b.out);
      b.merge = MER(c); b.out.connect(b.merge, 0, 0);
      b.dly = DL(c, 0.05, 0.013);
      b.lfoG = LFO(g, 'sine', 0.27, 0.0012, b.dly.delayTime);
      b.dDir = G(c, 0); b.dDel = G(c, 1);
      chain(b.out, b.dly, BQ(c, 'peaking', 1500, 1, 2.5), b.dDel); b.out.connect(b.dDir);
      b.dDel.connect(b.merge, 0, 1); b.dDir.connect(b.merge, 0, 1);
    });
    tr.gb = b;
    return b.inp;
  }
  function updGuitarBus(g, tr, P, imm, at) {
    var b = tr.gb, k = 'gb' + tr.key + '.';
    var gn = N(P, 'amp.gain', 0.8), cm = Math.max(0, 1 - gn * 4);
    setP(g, k + 'p1', b.pre1.gain, 1 + 8 * Math.pow(gn, 1.5), imm, at); setP(g, k + 'p2', b.pre2.gain, 1 + 3.2 * gn, imm, at);
    setP(g, k + 'dg', b.distG.gain, 1 - cm, imm, at); setP(g, k + 'cg', b.cleanG.gain, cm * 2.5, imm, at);
    setP(g, k + 'ti', b.tight.frequency, N(P, 'amp.tight', 120), imm, at); setP(g, k + 'bo', b.boost.gain, N(P, 'amp.boost', 7), imm, at);
    setP(g, k + 'ba', b.bass.gain, N(P, 'amp.bass', 2), imm, at); setP(g, k + 'mi', b.mid.gain, N(P, 'amp.mid', -4), imm, at);
    setP(g, k + 'pr', b.pres.gain, N(P, 'amp.presence', 5), imm, at); setP(g, k + 'tr', b.treb.gain, N(P, 'amp.treble', 0), imm, at);
    var cab = CAB[Sv(P, 'cab.type', '4x12')] || CAB['4x12'], cb = Math.pow(2, N(P, 'cab.bright', 0));
    setP(g, k + 'l1', b.lp1.frequency, clampF(cab[0] * cb), imm, at); setP(g, k + 'q1', b.lp1.Q, cab[1], imm, at);
    setP(g, k + 'l2', b.lp2.frequency, clampF(cab[2] * cb), imm, at);
    setP(g, k + 'cf', b.cpk.frequency, cab[3], imm, at); setP(g, k + 'cpg', b.cpk.gain, cab[4], imm, at);
    setP(g, k + 'out', b.out.gain, N(P, 'amp.level', 0.5) * 0.24, imm, at);
    var dbl = N(P, 'dbl.amount', 1);
    setP(g, k + 'dd', b.dDir.gain, 1 - dbl, imm, at); setP(g, k + 'dl', b.dDel.gain, dbl, imm, at);
    setP(g, k + 'dt', b.dly.delayTime, N(P, 'dbl.time', 13) / 1000, imm, at);
    setP(g, k + 'dm', b.lfoG.gain, N(P, 'dbl.mod', 0.5) * 0.0024, imm, at);
  }
  function romChain(g, tr) {
    if (tr.rc) return tr.rc.inp;
    var c = g.ctx, r = {};
    withReg(tr.reg, function () {
      r.inp = G(c, 1); r.dry = G(c, 1); r.pre = G(c, 1); r.ws = WS(g, 'bits16'); r.am = G(c, 1); r.wet = G(c, 0);
      r.sq = LFO(g, 'square', 11025, 0, r.am.gain);
      r.flt = BQ(c, 'lowpass', 20000, 0.7); r.lo = BQ(c, 'lowshelf', 200, null, 0); r.hi = BQ(c, 'highshelf', 5000, null, 0); r.out = G(c, 1);
      chain(r.inp, r.dry, r.flt); chain(r.inp, r.pre, r.ws, r.am, r.wet, r.flt); chain(r.flt, r.lo, r.hi, r.out);
    });
    r.bits = 16;
    tr.rc = r;
    return r.inp;
  }
  function updRom(g, tr, P, imm, at) {
    var r = tr.rc, k = 'rc' + tr.key + '.';
    var bits = Math.round(N(P, 'lofi.bits', 16));
    if (bits !== r.bits) { r.bits = bits; r.ws.curve = getCurve(g, 'bits' + bits); }
    var rate = N(P, 'lofi.rate', 44100), off = rate >= 40000, mixv = N(P, 'lofi.mix', 0), drv = N(P, 'lofi.drive', 0);
    setP(g, k + 'sf', r.sq.osc.frequency, Math.min(rate, 22000), imm, at);
    setP(g, k + 'am', r.am.gain, off ? 1 : 0.5, imm, at); setP(g, k + 'sq', r.sq.gain, off ? 0 : 0.5, imm, at);
    setP(g, k + 'pre', r.pre.gain, 1 + drv * 3, imm, at);
    setP(g, k + 'wet', r.wet.gain, mixv * (off ? 1 : 1.6) / (1 + drv * 1.5), imm, at); setP(g, k + 'dry', r.dry.gain, 1 - mixv, imm, at);
    var ty = { lp: 'lowpass', bp: 'bandpass', hp: 'highpass' }[Sv(P, 'flt.type', 'lp')] || 'lowpass';
    if (r.flt.type !== ty) r.flt.type = ty;
    setP(g, k + 'fc', r.flt.frequency, clampF(N(P, 'flt.cutoff', 20000)), imm, at);
    setP(g, k + 'fq', r.flt.Q, 0.7 + Math.pow(N(P, 'flt.reso', 0), 2) * 18, imm, at);
    setP(g, k + 'lo', r.lo.gain, N(P, 'eq.low', 0), imm, at); setP(g, k + 'hi', r.hi.gain, N(P, 'eq.high', 0), imm, at);
  }

  // Physikalisches Modell (IG.PM)
  function pmOK(g) { return !!(g.pmReady && IG.PM && typeof IG.PM.create === 'function'); }
  function dropPM(g, tr) {
    if (!tr.pm) return;
    try { tr.pm.allOff(g.ctx.currentTime); } catch (e) { /* */ }
    try { unroute(tr, tr.pm.node); } catch (e) { /* */ }
    try { tr.pm.dispose(); } catch (e) { /* */ }
    tr.pm = null; tr.pmModel = null; tr.pmSig = null;
  }
  function paramSig(o) {
    if (!o) return '';
    var s = '';
    for (var k in o) s += k + '=' + o[k] + ';';
    return s;
  }
  function syncPM(g, tr, trk, model, level) {
    if (!model || !pmOK(g)) { dropPM(g, tr); return; }
    var params = model === 'kit' && trk.device === 'drum' ? null : trk.params;
    if (params && trk.over) { var mp = {}, k; for (k in params) mp[k] = params[k]; for (k in trk.over) mp[k] = trk.over[k]; params = mp; }
    if (!tr.pm) {
      if (tr.pmFail === model) return;
      try {
        tr.pm = IG.PM.create(g.ctx, { model: model, params: params || (IG.PM.defaults ? IG.PM.defaults(model) : {}) });
        if (!tr.pm || !tr.pm.node) throw new Error('PM');
        tr.pmModel = model; tr.pmSig = paramSig(params);
        if (g.expr[tr.id] && tr.pm.setExpression) tr.pm.setExpression(g.expr[tr.id], g.ctx.currentTime);
      } catch (e) { tr.pm = null; tr.pmFail = model; return; }
    }
    if (tr.pmModel !== model) { try { tr.pm.setModel(model); } catch (e) { /* */ } tr.pmModel = model; }
    var sig = paramSig(params);
    if (sig !== tr.pmSig && params) { try { tr.pm.setParams(params); } catch (e) { /* */ } tr.pmSig = sig; }
    routeDev(tr, tr.pm.node, level);
  }

  function devChains(g, tr, trk, imm, at) {
    var P = mkP(trk), dev = trk.device;
    if (dev === 'guitar') { guitarBus(g, tr); updGuitarBus(g, tr, P, imm, at); routeDev(tr, tr.gb.merge, N(P, 'send.hall', 0.12)); }
    else if (dev === 'rompler') { romChain(g, tr); updRom(g, tr, P, imm, at); routeDev(tr, tr.rc.out, N(P, 'send.hall', 0.3)); }
    if (tr.ringOsc) {
      var rm = dev === 'vox' ? N(P, 'ring.mix', 0.5) : 0.5, wet = rm * 1.8 * g.grit;
      setP(g, 'rw_' + tr.key, tr.rWet.gain, wet, imm, at); setP(g, 'rd_' + tr.key, tr.rDry.gain, 1 - wet * 0.55, imm, at);
      setP(g, 'rf_' + tr.key, tr.ringOsc.frequency, dev === 'vox' ? N(P, 'ring.freq', 147) : 147, imm, at);
    }
    if (tr.drumKind && dev === 'drum') {
      var kit = Sv(P, 'kick.model', 'industrial');
      setP(g, 'dr_' + tr.key, tr.droomG.gain, 0.16 * N(P, 'kit.room', 0.5) / 0.5, imm, at);
      setP(g, 'dp_' + tr.key, tr.drumPar.gain, (kit === 'ambient' ? 0.12 : 0.22 + g.grit * 0.3) * N(P, 'kit.comp', 0.5) / 0.5, imm, at);
    }
    var model = dev === 'acoustic' ? Sv(P, 'model', 'piano') : (dev === 'drum' && Sv(P, 'kit.engine', 'synth') === 'pm' ? 'kit' : null);
    syncPM(g, tr, trk, model, dev === 'drum' ? 0.2 : N(P, 'send.hall', 0.3));
  }

  // ---------- Effekt-Rack (Insert vor dem Fader; Spuren und Gruppen) ----------
  function disposeRack(ch, rk) {
    try { ch.rackIn.disconnect(rk.start); } catch (e) { /* */ }
    try { rk.out.disconnect(); } catch (e) { /* */ }
    rk.mods.forEach(function (m) { if (m) { try { m.dispose(); } catch (e) { /* */ } } });
  }
  function syncRack(g, ch, fxList, over, imm) {
    var FX = IG.FX, list = Array.isArray(fxList) ? fxList : [], on = [], idx = [], i;
    if (FX && FX.TYPES) {
      for (i = 0; i < list.length && on.length < 6; i++) {
        var f = list[i];
        if (f && FX.TYPES[f.type] && f.on !== false && f.on !== 0) { on.push(f); idx.push(i); }
      }
    }
    var sig = '';
    for (i = 0; i < on.length; i++) sig += on[i].type + ',';
    var env = { bpm: g.bpm }, rk = ch.rack;
    function paramsOf(j) {
      var p = on[j].params || {}, o = over && over[idx[j]];
      if (!o) return p;
      var m = {}, k; for (k in p) m[k] = p[k]; for (k in o) m[k] = o[k];
      return m;
    }
    if (rk.sig === sig) {
      for (i = 0; i < on.length; i++) {
        var pp = paramsOf(i), ps = paramSig(pp) + '|' + g.bpm;
        if (ps !== rk.ps[i]) { if (rk.mods[i]) rk.mods[i].update(pp, env, imm); rk.ps[i] = ps; }
      }
      return;
    }
    var c = g.ctx, out = c.createGain(), mods = [], pss = [], prev = null, start = null;
    out.gain.value = imm ? 1 : 0;
    on.forEach(function (f, j) {
      var m = null, pp2 = paramsOf(j);
      try { m = FX.create(c, f.type, pp2, env); } catch (e) { m = null; }
      mods.push(m); pss.push(paramSig(pp2) + '|' + g.bpm);
      if (!m) return;
      if (!start) start = m.input; else prev.output.connect(m.input);
      prev = m;
    });
    if (prev) prev.output.connect(out); else start = out;
    ch.rackIn.connect(start); out.connect(ch.vol);
    var nrk = { sig: sig, mods: mods, ps: pss, out: out, start: start };
    var now = c.currentTime;
    if (imm) disposeRack(ch, rk);
    else {
      out.gain.setTargetAtTime(1, now, 0.012);
      rk.out.gain.cancelScheduledValues(now); rk.out.gain.setTargetAtTime(0, now, 0.012);
      setTimeout(function () { disposeRack(ch, rk); }, 160);
    }
    ch.rack = nrk;
  }

  // Kanal vollständig entfernen (Stimmen, PM, Rack, dauerhafte Knoten)
  function disposeChannel(g, ch, imm) {
    if (ch.dead) return;
    ch.dead = true;
    var now = g.ctx.currentTime;
    (ch.voices || []).forEach(function (v) { try { v.release(now, 0.03); } catch (e) { /* */ } });
    Object.keys(ch.held || {}).forEach(function (k) { try { ch.held[k].release(now, 0.03); } catch (e) { /* */ } });
    if (ch.pm) dropPM(g, ch);
    try { ch.outNode.gain.cancelScheduledValues(now); ch.outNode.gain.setTargetAtTime(0, now, 0.01); } catch (e) { /* */ }
    var fin = function () {
      disposeRack(ch, ch.rack);
      if (ch.an) { try { ch.pan.disconnect(ch.an); } catch (e) { /* */ } ch.an = null; }
      ch.reg.oscs.forEach(function (o) { try { o.stop(); } catch (e) { /* */ } });
      ch.reg.nodes.forEach(function (n) { try { n.disconnect(); } catch (e) { /* */ } });
      ch.reg.nodes = []; ch.reg.oscs = [];
    };
    if (imm) fin(); else setTimeout(fin, 120);
  }

  // Spuren/Gruppen mit dem Song abgleichen
  function syncStructure(g, song, imm) {
    var tracks = Array.isArray(song.tracks) ? song.tracks : [], groups = Array.isArray(song.groups) ? song.groups : [];
    var seen = {}, gseen = {}, i;
    g.gorder = [];
    for (i = 0; i < groups.length; i++) {
      var grp = groups[i];
      if (!grp || grp.id == null) continue;
      var gc = g.groups[grp.id];
      if (!gc) gc = g.groups[grp.id] = makeGroup(g, grp);
      gc.group = grp; gseen[grp.id] = 1; g.gorder.push(gc);
    }
    for (var gid in g.groups) if (!gseen[gid]) { disposeChannel(g, g.groups[gid], imm); delete g.groups[gid]; }
    g.order = []; g.duckList = [];
    for (i = 0; i < tracks.length; i++) {
      var t = tracks[i];
      if (!t || t.id == null) continue;
      var tr = g.tracks[t.id];
      if (tr && (tr.role !== roleOf(t) || tr.kind !== kindOf(t))) {
        disposeChannel(g, tr, imm); tr = null;
        if (g.ptracks[t.id]) { disposeChannel(g, g.ptracks[t.id], imm); delete g.ptracks[t.id]; }
      }
      if (!tr) tr = g.tracks[t.id] = makeTrack(g, t);
      tr.track = t; seen[t.id] = 1; g.order.push(tr);
      if (DUCK[tr.role]) g.duckList.push(tr);
      if (g.ptracks[t.id]) g.ptracks[t.id].track = t;
    }
    for (var tid in g.tracks) if (!seen[tid]) {
      disposeChannel(g, g.tracks[tid], imm); delete g.tracks[tid];
      if (g.ptracks[tid]) { disposeChannel(g, g.ptracks[tid], imm); delete g.ptracks[tid]; }
    }
    // Routing (Gruppen-Zyklen -> Master)
    function destOf(outId, selfGroup) {
      var seenG = {}, cur = outId;
      while (cur && cur !== 'master' && g.groups[cur]) {
        if (cur === selfGroup || seenG[cur]) return g.gDry;
        seenG[cur] = 1;
        var nx = g.groups[cur].group.out;
        if (!nx || nx === 'master') return g.groups[outId].inp;
        cur = nx;
      }
      return (outId && g.groups[outId] && outId !== selfGroup) ? g.groups[outId].inp : g.gDry;
    }
    g.gorder.forEach(function (gc) { setDest(g, gc, destOf(gc.group.out, gc.id), imm); });
    g.order.forEach(function (tr) { setDest(g, tr, destOf(tr.track.out, null), imm); });
    for (var pid in g.ptracks) setDest(g, g.ptracks[pid], g.gDry, true);
  }

  function audibility(song) {
    var tracks = song.tracks || [], groups = song.groups || [], anySolo = false, gmap = {}, gsoloKid = {}, i;
    for (i = 0; i < groups.length; i++) if (groups[i]) { gmap[groups[i].id] = groups[i]; if (groups[i].solo) anySolo = true; }
    for (i = 0; i < tracks.length; i++) if (tracks[i] && tracks[i].solo) { anySolo = true; if (tracks[i].out) gsoloKid[tracks[i].out] = 1; }
    return {
      track: function (t) {
        if (t.mute) return false;
        if (!anySolo || t.solo) return true;
        var gp = gmap[t.out];
        return !!(gp && gp.solo && !gp.mute);
      },
      group: function (gp) { return !gp.mute && (!anySolo || !!gp.solo || !!gsoloKid[gp.id]); }
    };
  }

  // Lanes einer Spur/Gruppe: Per-Note-Parameter, Geräte-/FX-Overrides
  function laneOverrides(ch, owner, dev, step) {
    ch.pLanes = [];
    var over = null, fxOver = null, a = owner && owner.automation;
    if (!Array.isArray(a)) return { over: null, fx: null };
    for (var i = 0; i < a.length; i++) {
      var l = a[i];
      if (!l || typeof l.target !== 'string' || !Array.isArray(l.points) || !l.points.length) continue;
      if (l.target.indexOf('param:') === 0 && dev) {
        var pid = l.target.slice(6), p = devSchema(dev, pid);
        if (!p) continue;
        ch.pLanes.push({ id: pid, lane: l, p: p });
        var v = laneValL(l, step);
        if (v !== undefined) { over = over || {}; over[pid] = denorm(p, v); }
      } else if (l.target.indexOf('fx:') === 0) {
        var parts = l.target.split(':'), fi = Number(parts[1]), fid = parts.slice(2).join(':');
        var fe = owner.fx && owner.fx[fi], fp = fe && fxSchema(fe.type, fid), fv = laneValL(l, step);
        if (fp && fv !== undefined) { fxOver = fxOver || {}; (fxOver[fi] = fxOver[fi] || {})[fid] = denorm(fp, fv); }
      }
    }
    return { over: over, fx: fxOver };
  }
  function laneValL(l, step) {
    if (step == null || !IG.Song) return undefined;
    var v = IG.Song.autoValue(l, step);
    return (typeof v === 'number' && isFinite(v)) ? clamp(v, 0, 1) : undefined;
  }

  // Mixer, Master, Automation; step = Songposition für Automation (null = statisch), at = Zeitpunkt, full = Struktur/Geräte/Racks
  function mixGraph(g, song, imm, at, step, full) {
    if (!song) return;
    if (full) syncStructure(g, song, imm);
    var m = song.master || {}, aud = audibility(song);
    function mv(k) { var v = laneVal(m, k, step); if (v !== undefined) return k === 'volume' ? v * 2 : v; return clamp(num(m[k], MASTER_DEF[k]), 0, k === 'volume' ? 2 : 1); }
    var style = song.style, kit = 'industrial', i;
    for (i = 0; i < g.order.length; i++) if (g.order[i].drumKind) { kit = Sv(mkP(g.order[i].track), 'kick.model', 'industrial'); break; }
    var styleGrit = (style === 'ambient' || kit === 'ambient') ? 0.3 : ((style === 'funk' || kit === 'break') ? 0.65 : 1);
    var drive = mv('drive'), rev = mv('reverb'), del = mv('delay'), tape = mv('tape'), width = mv('width');
    g.hum = mv('humanize'); g.pump = mv('pump'); g.grit = mv('grit') * styleGrit; g.panScale = 0.5 + width;
    g.bpm = IG.Song && step != null ? num(IG.Song.bpmAt(song, step), 120) : (IG.Song ? num(IG.Song.bpmAt(song, 0), 120) : 120);
    for (i = 0; i < g.order.length; i++) chanMix(g, g.order[i], g.order[i].track, aud.track(g.order[i].track), imm, at, step, full, false);
    for (var pid in g.ptracks) if (full) chanMix(g, g.ptracks[pid], g.ptracks[pid].track, true, imm, at, null, true, true);
    for (i = 0; i < g.gorder.length; i++) {
      var gc = g.gorder[i], gp = gc.group, k = gc.key;
      var gv = laneVal(gp, 'volume', step), gpn = laneVal(gp, 'pan', step);
      setP(g, 'v_' + k, gc.vol.gain, gv !== undefined ? gv * 2 : clamp(num(gp.volume, 0.8), 0, 2), imm, at);
      setP(g, 'm_' + k, gc.mg.gain, aud.group(gp) ? 1 : 0, imm, at);
      if (gc.pan.pan) setP(g, 'p_' + k, gc.pan.pan, gpn !== undefined ? gpn * 2 - 1 : clamp(num(gp.pan, 0), -1, 1), imm, at);
      if (full) { var lo = laneOverrides(gc, gp, null, step); syncRack(g, gc, gp.fx, lo.fx, imm); }
    }
    setP(g, 'mvol', g.mVol.gain, mv('volume'), imm, at);
    var gr = g.grit;
    setP(g, 'trim', g.masterIn.gain, 0.35 * (STYLE_TRIM[style] || 1), imm, at);
    setP(g, 'clean', g.clean.gain, 1 - 0.8 * drive, imm, at);
    setP(g, 'pre', g.drivePre.gain, 1 + drive * 10, imm, at);
    setP(g, 'wet', g.driveWet.gain, drive * 0.75, imm, at);
    setP(g, 'hall', g.hallRet.gain, rev, imm, at);
    setP(g, 'room', g.roomRet.gain, 0.25 + rev * 0.5, imm, at);
    var dtrk = null;
    for (i = 0; i < g.order.length; i++) if (g.order[i].drumKind) { dtrk = g.order[i].track; break; }
    var DP = mkP(dtrk || { device: 'drum' });
    setP(g, 'r2h', g.roomToHall.gain, N(DP, 'kit.hall', 0.12), imm, at);
    setP(g, 'gret', g.gateRet.gain, 0.9 * N(DP, 'kit.gated', 0.5) / 0.5, imm, at);
    var T = clamp((style === 'ambient' ? 1 : 0.75) * 60 / clamp(g.bpm, 20, 400), 0.05, 1.5);
    setP(g, 'dTL', g.dL.delayTime, T, imm, at); setP(g, 'dTR', g.dR.delayTime, T, imm, at);
    setP(g, 'dfb', g.dFb.gain, 0.28 + del * 0.27, imm, at);
    setP(g, 'dret', g.dRet.gain, del * 0.85, imm, at);
    var dp = 1 + gr * 4;
    // Kurve '3': Kleinsignal-Steigung 3/tanh(3) ≈ 3.015 ausgleichen -> Schleifenverstärkung = dFb < 1
    setP(g, 'ddp', g.dDirtPre.gain, dp, imm, at); setP(g, 'ddq', g.dDirtPost.gain, 1 / (dp * 3.015), imm, at);
    setP(g, 'fl', g.flRet.gain, gr * 0.55, imm, at);
    setP(g, 'cr', g.crRet.gain, gr * 0.6, imm, at);
    setP(g, 'wow', g.wowG.gain, tape * 0.00035, imm, at);
    setP(g, 'flut', g.flutG.gain, tape * 0.00004, imm, at);
    var tp = 0.45 + tape * 0.7;
    setP(g, 'tpre', g.tapePre.gain, tp, imm, at); setP(g, 'tpost', g.tapePost.gain, 1 / tp, imm, at);
    setP(g, 'lsh', g.lowShelf.gain, tape * 2.5, imm, at);
    setP(g, 'hsh', g.highShelf.gain, -tape * 6, imm, at);
    setP(g, 'bedn', g.bedNoise.gain, g.bedOn ? tape * 0.003 : 0, imm, at);
    setP(g, 'bedh', g.bedHum.gain, g.bedOn ? tape * 0.0012 : 0, imm, at);
    var w = 0.4 + width * 1.2, a = (1 + w) / 2, b = (1 - w) / 2;
    setP(g, 'wa1', g.wLL.gain, a, imm, at); setP(g, 'wa2', g.wRR.gain, a, imm, at);
    setP(g, 'wb1', g.wLR.gain, b, imm, at); setP(g, 'wb2', g.wRL.gain, b, imm, at);
  }
  function chanMix(g, tr, track, audible, imm, at, step, full, isPreview) {
    if (!track) return;
    var trk = devTrack(track), k = tr.key;
    var vol = isPreview ? tr.level : laneVal(track, 'volume', step);
    if (vol === undefined) vol = clamp(num(track.volume, 0.8), 0, 2); else if (!isPreview) vol *= 2;
    var pan = isPreview ? 0 : laneVal(track, 'pan', step);
    pan = pan !== undefined ? pan * 2 - 1 : clamp(num(track.pan, 0), -1, 1);
    var sends = track.sends || {}, sh = laneVal(track, 'send.hall', step), se = laneVal(track, 'send.echo', step);
    if (sh === undefined) sh = clamp(num(sends.hall, 0), 0, 1);
    if (se === undefined) se = clamp(num(sends.echo, 0), 0, 1);
    var on = audible ? 1 : 0, v = vol * on;
    var lo = full ? (tr.lastLo = laneOverrides(tr, track, trk.device, step)) : tr.lastLo;
    var tw = lo && lo.over ? { device: trk.device, params: trk.params, over: lo.over, id: track.id } : trk;
    var P = mkP(tw);
    setP(g, 'v_' + k, tr.vol.gain, vol, imm, at);
    setP(g, 'm_' + k, tr.mg.gain, on, imm, at);
    setP(g, 's_' + k, tr.sendVol.gain, v, imm, at);
    setP(g, 'c_' + k, tr.crushVol.gain, v, imm, at);
    setP(g, 'g_' + k, tr.gateVol.gain, v, imm, at);
    setP(g, 'd_' + k, tr.delVol.gain, N(P, 'send.delay', 0), imm, at);
    setP(g, 'f_' + k, tr.flVol.gain, N(P, 'send.flanger', 0), imm, at);
    setP(g, 't_' + k, tr.cTap.gain, N(P, 'send.crush', 0), imm, at);
    setP(g, 'hs_' + k, tr.hallS.gain, isPreview ? 0 : sh, imm, at);
    setP(g, 'es_' + k, tr.echoS.gain, isPreview ? 0 : se, imm, at);
    if (tr.pan.pan) setP(g, 'p_' + k, tr.pan.pan, pan, imm, at);
    if (tr.bgWet) setP(g, 'b_' + k, tr.bgWet.gain, 0.15 + g.grit * 0.4, imm, at);
    if (full) {
      devChains(g, tr, tw, imm, at);
      syncRack(g, tr, track.fx, lo ? lo.fx : null, imm);
    }
  }

  function pumpAt(g, t, vel, sd) {
    var p = g.pump;
    if (!(p > 0.001)) return;
    for (var i = 0; i < g.duckList.length; i++) {
      var tr = g.duckList[i], d = tr.duck.gain, dep = clamp(p * DUCK[tr.role] * (0.5 + 0.5 * vel), 0, 0.8);
      d.setTargetAtTime(1 - dep, t, 0.004);
      d.setTargetAtTime(1, t + 0.035, Math.min(0.11, sd * 0.7));
    }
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
    if (o.lp) { var lp = v.filt('lowpass', clampF(o.lp), 0.7); chain(amp, lp, dest); } else amp.connect(dest);
    if (o.click) {
      var n = v.noise(), hp = v.filt('highpass', clampF(o.clickF || 3000), 0.7), cg = v.gain(0);
      envPerc(cg.gain, t, o.click * vel * vel, 0.012, 0.0005);
      chain(n, hp, cg, dest);
    }
    v.play(end); return v;
  }
  function dSnare(g, tr, t, vel, o) {
    var v = new Voice(g, t), dest = dOut(v, tr, o), mix = v.gain(1), end; t = v.t;
    var tone = v.osc('triangle', o.tone * 1.5);
    tone.frequency.setValueAtTime(o.tone * 1.5, t);
    tone.frequency.exponentialRampToValueAtTime(o.tone, t + 0.025);
    var tg = v.gain(0); end = envPerc(tg.gain, t, o.tlvl * vel, o.toneDec);
    chain(tone, tg, mix);
    var n = v.noise(), nf = v.filt(o.ntype, clampF(o.nf), o.nq), nhp = v.filt('highpass', 350, 0.7), ng = v.gain(0);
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
    v.play(end); return v;
  }
  var HAT_RATIOS = [2, 3, 4.16, 5.43, 6.79, 8.21];
  function dMetal(g, tr, t, vel, o) {
    var v = new Voice(g, t), dest = dOut(v, tr, o); t = v.t;
    var sum = v.gain(0.22), bp = v.filt('bandpass', clampF(o.bp), 0.9), hp = v.filt('highpass', clampF(o.hp), 0.7), amp = v.gain(0);
    if (o.metal !== 0) for (var i = 0; i < HAT_RATIOS.length; i++) v.osc('square', o.base * HAT_RATIOS[i]).connect(sum);
    chain(sum, bp, hp, amp);
    if (o.noise) {
      var n = v.noise(), ng = v.gain(o.noise), nhp = v.filt('highpass', clampF(o.hp), 0.7);
      chain(n, nhp, ng, amp);
    }
    var end = envPerc(amp.gain, t, o.lvl * vel, o.dec, o.att || 0.0008);
    amp.connect(dest);
    v.play(end); return v;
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
    v.play(end); return v;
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
    v.play(end); return v;
  }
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
    v.play(end); return v;
  }
  function dClap(g, tr, t, vel, o) {
    var v = new Voice(g, t), dest = dOut(v, tr, o); t = v.t;
    var n = v.noise(), bp = v.filt('bandpass', clampF(o.nf), 1.3), hp = v.filt('highpass', 600, 0.7), amp = v.gain(0);
    var p = amp.gain, pk = o.lvl * vel;
    p.setValueAtTime(0, t);
    for (var i = 0; i < 3; i++) {
      p.setValueAtTime(pk, t + i * 0.011);
      p.setTargetAtTime(0, t + i * 0.011 + 0.001, 0.003);
    }
    p.setValueAtTime(pk * 0.85, t + 0.034);
    p.setTargetAtTime(0, t + 0.035, o.dec / 4);
    chain(n, bp, hp, amp, dest);
    v.play(t + 0.04 + o.dec * 1.3); return v;
  }
  function dCowbell(g, tr, t, vel, o) {
    var v = new Voice(g, t), dest = dOut(v, tr, o); t = v.t;
    var a = v.osc('square', 540), b = v.osc('square', 800), bp = v.filt('bandpass', 900, 1.5), amp = v.gain(0);
    a.connect(bp); b.connect(bp);
    var end = envPerc(amp.gain, t, o.lvl * vel, o.dec, 0.0008);
    chain(bp, amp, dest);
    v.play(end); return v;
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
    'break': {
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
    },
    acoustic: {
      kick: [dKick, { f0: 110, f1: 52, pd: 0.05, ad: 0.35, click: 0.35, clickF: 1800, lp: 2500, send: 0.15, lvl: 1.0 }],
      snare: [dSnare, { tone: 190, toneDec: 0.1, tlvl: 0.5, ntype: 'bandpass', nf: 3200, nq: 0.6, nlvl: 0.8, ndec: 0.22, send: 0.3 }],
      hat: [dMetal, { base: 62, dec: 0.04, bp: 9000, hp: 6500, lvl: 0.3, noise: 0.7, send: 0.15 }],
      ohat: [dMetal, { base: 62, dec: 0.5, bp: 8500, hp: 6000, lvl: 0.26, noise: 0.7, send: 0.2 }],
      tom: [dTom, { f0: 150, f1: 110, dec: 0.45, lvl: 0.8, noise: 0.25, send: 0.35 }],
      perc: [dMetal, { base: 90, dec: 0.12, bp: 7500, hp: 5000, lvl: 0.3, noise: 0.4, send: 0.25 }]
    }
  };
  var PITCH_K = ['f0', 'f1', 'tone', 'base'], FILT_K = ['nf', 'bp', 'hp', 'clickF', 'lp'],
    DEC_K = ['ad', 'dec', 'toneDec', 'ndec', 'gate'], NZ_K = ['nlvl', 'noise', 'click', 'metal'], LVL_K = ['lvl', 'tlvl', 'nlvl', 'metal'];
  var TOM_IDX = [1.3, 1, 0.75], TOM_PAN = [-0.35, 0, 0.35];
  function mulKeys(x, keys, f) { for (var i = 0; i < keys.length; i++) if (typeof x[keys[i]] === 'number') x[keys[i]] *= f; }

  // Drum-Stimme mit Geräte-Parametern + Round-Robin-Variation
  function playDrum(g, tr, trk, row, vel, t, step) {
    var P = mkP(trk), model = Sv(P, row + '.model', 'industrial');
    var kd = KITS[model] || KITS.industrial, d = kd[row];
    if (!d) return null;
    var r = g.rand, va = N(P, 'kit.variation', 0.5) * 2, h = (0.4 + g.hum * 0.6) * va, x = {}, k;
    for (k in d[1]) x[k] = d[1][k];
    var ff = (1 + (r() - 0.5) * 0.18 * h) * (0.8 + 0.3 * vel), df = 1 + (r() - 0.5) * 0.16 * h;
    if (row === 'hat' || row === 'ohat') { ff *= 1 + (r() - 0.5) * 0.24 * va; df *= 1 + (r() - 0.5) * 0.4 * va; }
    mulKeys(x, PITCH_K, (1 + (r() - 0.5) * 0.03 * h) * Math.pow(2, N(P, row + '.tune', 0) / 12));
    mulKeys(x, FILT_K, ff * Math.pow(2, N(P, row + '.tone', 0) * 1.5));
    mulKeys(x, DEC_K, df * N(P, row + '.decay', 100) / 100);
    mulKeys(x, NZ_K, 1 + (r() - 0.5) * 0.25 * h);
    mulKeys(x, LVL_K, (N(P, row + '.level', 0.8) / 0.8) * (N(P, 'kit.level', 0.8) / 0.8));
    var dv = N(P, row + '.drive', 0.5);
    if (x.drive) x.drive *= dv * 2; else if (dv > 0.5) x.drive = (dv - 0.5) * 6;
    x.drive = Math.round((x.drive || 0) * 4) / 4;
    x.send = clamp((x.send || 0) * N(P, row + '.send', 1), 0, 1);
    if (x.crush) x.crush *= N(P, 'kit.crush', 0.5) / 0.5;
    if (x.gr) x.gr *= N(P, 'kit.gated', 0.5) / 0.5;
    x.pan = N(P, row + '.pan', ROW_PAN[row] || 0) + (row === 'kick' ? 0 : (r() - 0.5) * 0.06 * va);
    if (row === 'tom') {
      var ti = step == null ? 1 : (step % 6 < 2 ? 0 : (step % 6 < 4 ? 1 : 2));
      x.f0 *= TOM_IDX[ti]; x.f1 *= TOM_IDX[ti]; x.pan += TOM_PAN[ti];
    }
    return d[0](g, tr, t, vel, x);
  }

  // ---------- Analog-Synth ----------
  var WAVES = { saw: 'sawtooth', square: 'square', triangle: 'triangle', sine: 'sine' };
  function vibrato(v, t, rate, depth, delay, targets) {
    var lfo = v.osc('sine', rate), lg = v.gain(0);
    lg.gain.setValueAtTime(0, t);
    lg.gain.linearRampToValueAtTime(0, t + delay);
    lg.gain.linearRampToValueAtTime(depth, t + delay + 0.3);
    lfo.connect(lg);
    targets.forEach(function (o) { lg.connect(o.detune); });
  }
  function synthVoice(g, tr, trk, note, vel, t, dur, len, held, art) {
    var P = mkP(trk), f0 = mtof(num(note, 60));
    var vf = 1 - N(P, 'amp.vel', 0.8) * (1 - vel);
    var v = new Voice(g, t, N(P, 'drift', 0.3) * 10); t = v.t;
    var out = v.o(tr.bus(N(P, 'send.hall', 0.2)));
    // Glide / Scoop
    var gm = Sv(P, 'glide.mode', 'legato'), gt = N(P, 'glide', 0) / 1000, scoop = N(P, 'glide.scoop', 0);
    var last = g.lastLead[tr.key], ratio = 1, gl = 0, forced = art === 'slide' || art === 'legato';
    if (last && t >= last.t && ((gm !== 'aus' && gt > 0 && (gm === 'immer' ? t - last.end < 2 : t - last.end < 0.25)) || (forced && t - last.end < 0.5))) {
      ratio = last.f / f0; gl = gt || 0.06;
    } else if (scoop > 0) { ratio = Math.pow(2, -scoop / 12); gl = 0.035; }
    g.lastLead[tr.key] = { f: f0, t: t, end: t + (held ? HOLD : dur) };
    var fIn = v.gain(1), amp = v.gain(0), oscs = [];
    var uv = clamp(Math.round(N(P, 'unison.voices', 1)), 1, 4), udet = N(P, 'unison.detune', 0), spread = N(P, 'unison.spread', 0);
    for (var i = 1; i <= 3; i++) {
      var lv = N(P, 'osc' + i + '.level', i === 1 ? 1 : 0);
      if (lv <= 0.001) continue;
      var wave = WAVES[Sv(P, 'osc' + i + '.wave', 'saw')] || 'sawtooth';
      var fr = f0 * Math.pow(2, N(P, 'osc' + i + '.oct', 0) + N(P, 'osc' + i + '.semi', 0) / 12);
      var lg = v.gain(lv / Math.sqrt(uv));
      for (var u = 0; u < uv; u++) {
        var det = N(P, 'osc' + i + '.fine', 0) + (uv > 1 ? (u / (uv - 1) * 2 - 1) * udet / 2 : 0);
        var o = v.osc(wave, fr * ratio, det); oscs.push({ o: o, f: fr });
        var pn = uv > 1 ? spread * (u / (uv - 1) * 2 - 1) : spread * [-1, 1, 0][i - 1];
        if (Math.abs(pn) > 0.01) chain(o, v.pan(pn), lg); else o.connect(lg);
      }
      lg.connect(fIn);
    }
    var sl = N(P, 'sub.level', 0);
    if (sl > 0.001) {
      var sf = f0 * Math.pow(2, N(P, 'sub.oct', -1)), so = v.osc(WAVES[Sv(P, 'sub.wave', 'sine')] || 'sine', sf * ratio), sg = v.gain(sl);
      oscs.push({ o: so, f: sf }); so.connect(sg); sg.connect(N(P, 'sub.filter', 0) > 0.5 ? fIn : amp);
    }
    var nl = N(P, 'noise.level', 0);
    if (nl > 0.001) chain(v.noise(), v.gain(nl * 0.5), fIn);
    if (gl > 0) oscs.forEach(function (x) { x.o.frequency.setValueAtTime(x.f * ratio, t); x.o.frequency.exponentialRampToValueAtTime(x.f, t + gl); });
    // Filter
    var ftype = { lp: 'lowpass', bp: 'bandpass', hp: 'highpass' }[Sv(P, 'filter.type', 'lp')] || 'lowpass';
    var cut = N(P, 'filter.cutoff', 2000) * Math.pow(f0 / 261.63, N(P, 'filter.keytrack', 0));
    var filt = v.filt(ftype, clampF(cut), 0.5 + Math.pow(N(P, 'filter.reso', 0.2), 2) * 24);
    var gate = N(P, 'amp.gate', 100) / 100 * (art === 'stacc' ? 0.5 : 1);
    var envOct = N(P, 'filter.env', 0) * 7 * (1 - N(P, 'filter.vel', 0.5) * (1 - vel));
    if (Math.abs(envOct) > 0.01) {
      var fa = Math.max(0.001, N(P, 'fenv.a', 5) / 1000), fd = N(P, 'fenv.d', 300) / 1000, fs = N(P, 'fenv.s', 0.3), frl = N(P, 'fenv.r', 200) / 1000;
      var fp = filt.frequency, c0 = clampF(cut);
      fp.setValueAtTime(c0, t);
      fp.linearRampToValueAtTime(clampF(cut * Math.pow(2, envOct)), t + fa);
      fp.setTargetAtTime(clampF(cut * Math.pow(2, envOct * fs)), t + fa, Math.max(fd / 3, 0.001));
      fp.setTargetAtTime(c0, t + Math.max((held ? HOLD : dur * gate), fa + 0.002), Math.max(frl / 4, 0.001));
    }
    fIn.connect(filt);
    var drv = N(P, 'filter.drive', 0), fOut = filt;
    if (drv > 0.01) { var post = v.gain(1 / (1 + drv * 1.2)); chain(filt, v.gain(1 + drv * 4), v.shape('2'), post); fOut = post; }
    fOut.connect(amp);
    // LFO
    var lp = N(P, 'lfo.pitch', 0), lfil = N(P, 'lfo.filter', 0), lam = N(P, 'lfo.amp', 0), trem = null;
    if (lp > 0.5 || lfil > 0.001 || lam > 0.001) {
      var ld = N(P, 'lfo.delay', 0) / 1000, lfo = v.osc(WAVES[Sv(P, 'lfo.wave', 'sine')] || 'sine', N(P, 'lfo.rate', 5));
      if (lp > 0.5) {
        var l1 = v.gain(0); l1.gain.setValueAtTime(0, t);
        if (ld > 0) l1.gain.linearRampToValueAtTime(0, t + ld);
        l1.gain.linearRampToValueAtTime(lp, t + ld + 0.3);
        lfo.connect(l1); oscs.forEach(function (x) { l1.connect(x.o.detune); });
      }
      if (lfil > 0.001) { var l2 = v.gain(lfil * 3600); lfo.connect(l2); l2.connect(filt.detune); }
      if (lam > 0.001) { trem = v.gain(1 - lam / 2); var l3 = v.gain(lam / 2); lfo.connect(l3); l3.connect(trem.gain); }
    }
    var A = N(P, 'aenv.a', 5) / 1000, D = N(P, 'aenv.d', 300) / 1000, S = N(P, 'aenv.s', 0.7), Rr = N(P, 'aenv.r', 150) / 1000;
    var end = adsr(amp.gain, t, held ? HOLD : dur * gate, A, D, S, Rr, N(P, 'amp.level', 0.25) * vf);
    if (trem) chain(amp, trem, out); else amp.connect(out);
    v.rel = Rr; v.play(end);
    return v;
  }

  // ---------- Gitarren-Rig ----------
  var WCACHE = {}, WKEYS = [];
  function bufFor(g, key, gen) {
    var b = g.bufs[key];
    if (b) return b;
    var sr = g.ctx.sampleRate, ck = key + '|' + sr, e = WCACHE[ck];
    if (!e) {
      e = gen(sr); WCACHE[ck] = e; WKEYS.push(ck);
      if (WKEYS.length > 48) delete WCACHE[WKEYS.shift()];
    }
    b = g.ctx.createBuffer(1, e.data.length, sr);
    if (b.copyToChannel) b.copyToChannel(e.data, 0); else b.getChannelData(0).set(e.data);
    b._rate = e.rate; b._dur = e.data.length / sr;
    if (++g.bufN > 80) { g.bufs = {}; g.bufN = 0; }
    g.bufs[key] = b;
    return b;
  }
  function finishData(out, sr, peak) {
    var pk = 0, i;
    for (i = 0; i < out.length; i++) { var a = Math.abs(out[i]); if (a > pk) pk = a; }
    var s = pk > 0 ? peak / pk : 1, fl = Math.min(out.length, Math.floor(sr * 0.03));
    for (i = 0; i < out.length; i++) out[i] *= s;
    for (i = 0; i < fl; i++) out[out.length - 1 - i] *= i / fl;
    return out;
  }
  // Karplus-Strong (vorberechnet): Schleifenfaktor R < 1 und konvexe Mittelung -> stabil
  function ksGen(sr, f, o) {
    var S = 0.5 - 0.45 * o.bright, N0 = Math.max(2, Math.round(sr / f + S)), rate = f * (N0 - S) / sr;
    var L = Math.floor(Math.min(4, o.T60 + 0.2) * sr), out = new Float32Array(L), buf = new Float32Array(N0);
    var rnd = lcg(Math.round(f * 1000) + 7), y = 0, a = 0.15 + 0.85 * o.hard, i;
    for (i = 0; i < N0; i++) { y += (rnd() * 2 - 1 - y) * a; buf[i] = y; }
    if (o.pos > 0) {
      var Pp = Math.max(1, Math.round(N0 * o.pos)), tmp = new Float32Array(buf);
      for (i = 0; i < N0; i++) buf[i] = tmp[i] - 0.9 * tmp[(i - Pp + N0) % N0];
    }
    var m = 0; for (i = 0; i < N0; i++) m += buf[i]; m /= N0; for (i = 0; i < N0; i++) buf[i] -= m;
    var R = Math.pow(10, -3 / (Math.max(0.1, o.T60) * f)), idx = 0;
    for (i = 0; i < L; i++) {
      var nx = idx + 1 === N0 ? 0 : idx + 1, cur = buf[idx];
      out[i] = cur;
      buf[idx] = R * ((1 - S) * cur + S * buf[nx]);
      idx = nx;
    }
    return { data: finishData(out, sr, 0.8), rate: rate };
  }
  function q4(x) { return Math.round(clamp(x, 0, 1) * 4); }

  function guitarVoice(g, tr, trk, note, vel, t, dur, len, held, art) {
    var P = mkP(trk), n = num(note, 52) + N(P, 'str.tune', 0), f = mtof(n);
    vel = 1 - N(P, 'str.vel', 1) * (1 - vel);
    var v = new Voice(g, t, 4); t = v.t;
    var out = v.o(guitarBus(g, tr));
    var pm = Sv(P, 'pm.mode', 'auto'), palm = art === 'mute' || pm === 'immer' || (pm !== 'aus' && len <= 1 && !held);
    var bright = N(P, 'str.bright', 0.6), pu = Sv(P, 'pu.pos', 'steg');
    var puMul = (pu === 'hals' ? 0.6 : (pu === 'beide' ? 0.85 : 1.15)) * Math.pow(2, (N(P, 'pu.tone', 0.5) - 0.5) * 2);
    var bm = (0.6 + bright * 0.8 / 1.08) * puMul, srcs = [];
    var lp = v.filt('lowpass', 900, palm ? 1.2 : 0.5), amp = v.gain(0), end;
    if (Sv(P, 'str.source', 'osc') === 'ks') {
      var mi = Math.round(n), dec = N(P, 'str.decay', 0.5);
      var key = 'ks|g|' + mi + '|' + q4(bright) + '|' + q4(dec) + '|' + q4(vel);
      var bf = bufFor(g, key, function (sr) { return ksGen(sr, mtof(mi), { T60: 1 + q4(dec) * 1.25, bright: q4(bright) / 4, hard: 0.4 + q4(vel) / 8, pos: 0.13 }); });
      var s = v.buf(bf, bf._rate * Math.pow(2, (n - mi) / 12)); srcs.push(s);
      s.connect(lp);
    } else {
      var dt = N(P, 'str.detune', 15) / 2;
      var a = v.osc('sawtooth', f, -dt - 0.5), b = v.osc('sawtooth', f, dt), c = v.osc('square', f), cg = v.gain(0.5);
      srcs.push(a, b, c);
      a.connect(lp); b.connect(lp); chain(c, cg, lp);
    }
    var pv = N(P, 'str.vibrato', 0);
    if (pv > 0.01) vibrato(v, t, 5.5, pv * 30, 0.2, srcs);
    var pick = N(P, 'str.pick', 0.2);
    if (pick > 0.01) { var nz = v.noise(), ng = v.gain(0); envPerc(ng.gain, t, pick * 0.3 * vel, 0.012, 0.0005); chain(nz, v.filt('bandpass', 2500, 1), ng, out); }
    if (palm) {
      var pa = N(P, 'pm.amount', 0.7), pl = N(P, 'pm.len', 100) / 100;
      lp.frequency.setValueAtTime(clampF((1100 + 600 * vel) * puMul * (1.4 - pa * 0.6)), t);
      lp.frequency.setTargetAtTime(clampF(480 * (1.6 - pa * 0.85) * puMul), t, 0.04);
      var p = amp.gain;
      p.setValueAtTime(0, t); p.linearRampToValueAtTime(0.3 * vel, t + 0.003);
      p.setTargetAtTime(0.1 * vel, t + 0.003, 0.05 * pl);
      var off = t + Math.max(dur * 0.9 * pl, 0.06);
      p.setTargetAtTime(0, off, 0.012); end = off + 0.08;
    } else {
      lp.frequency.value = clampF((2500 + 3000 * vel) * bm);
      end = adsr(amp.gain, t, held ? HOLD : dur * (art === 'stacc' ? 0.5 : 1), 0.004, 0.4 * (0.5 + N(P, 'str.decay', 0.5)), 0.7, 0.07, 0.28 * vel);
    }
    chain(lp, amp, out);
    v.rel = 0.08; v.play(end);
    return v;
  }

  // ---------- Workstation (ROMpler) ----------
  function rSlap(g, tr, n, vel, t, dur, len, o, dest) {
    var f = mtof(n + o.tune), v = new Voice(g, t, 2); t = v.t;
    var out = v.o(dest);
    var a = v.osc('triangle', f * 1.06), b = v.osc('sawtooth', f * 1.06), bg = v.gain(0.5);
    [a, b].forEach(function (x) { x.frequency.setValueAtTime(f * 1.06, t); x.frequency.exponentialRampToValueAtTime(f, t + 0.02); });
    var lp = v.filt('lowpass', 5000, 3), amp = v.gain(0);
    lp.frequency.setValueAtTime(clampF((1500 + vel * 3500) * o.bright), t);
    lp.frequency.setTargetAtTime(clampF(700 * o.bright), t, 0.05 * o.decM);
    a.connect(lp); chain(b, bg, lp); chain(lp, amp, out);
    var nz = v.noise(), bp = v.filt('bandpass', 1800, 1.5), ng = v.gain(0);
    envPerc(ng.gain, t, 0.4 * vel * vel * o.lvl, 0.015, 0.0005);
    chain(nz, bp, ng, out);
    v.rel = 0.05 * o.relM;
    v.play(adsr(amp.gain, t, dur, 0.002 * o.attM, 0.18 * o.decM, 0.45, 0.05 * o.relM, 0.5 * vel * o.lvl)); return v;
  }
  function rClav(g, tr, n, vel, t, dur, len, o, dest) {
    var f = mtof(n + o.tune), v = new Voice(g, t, 3); t = v.t;
    var out = v.o(dest);
    var a = v.osc('square', f), b = v.osc('sawtooth', f * 2), bg = v.gain(0.4);
    var hp = v.filt('highpass', 250, 0.7), lp = v.filt('lowpass', 3500, 6), amp = v.gain(0);
    lp.frequency.setValueAtTime(clampF((1200 + 2600 * vel) * o.bright), t); lp.frequency.setTargetAtTime(clampF(900 * o.bright), t, 0.06 * o.decM);
    a.connect(hp); chain(b, bg, hp); chain(hp, lp, amp, out);
    var nz = v.noise(), nhp = v.filt('highpass', 3000, 0.7), ng = v.gain(0);
    envPerc(ng.gain, t, 0.14 * vel * o.lvl, 0.006, 0.0005); chain(nz, nhp, ng, out);
    v.rel = 0.04 * o.relM;
    v.play(adsr(amp.gain, t, Math.min(dur, 0.4 * o.decM), 0.002 * o.attM, 0.12 * o.decM, 0.35, 0.04 * o.relM, 0.26 * vel * o.lvl)); return v;
  }
  function rBell(g, tr, n, vel, t, dur, len, o, dest) {
    var f = mtof(n + o.tune), v = new Voice(g, t, 2); t = v.t;
    var out = v.o(dest);
    var ring = clamp(dur + 1.0, 0.8, 2.6) * o.decM;
    var car = v.osc('sine', f), mod = v.osc('sine', f * 3.5), mg = v.gain(0);
    mg.gain.setValueAtTime(f * (1.5 + 2.5 * vel) * Math.sqrt(o.bright), t); mg.gain.exponentialRampToValueAtTime(f * 0.2, t + ring * 0.6);
    chain(mod, mg, car.frequency);
    var car2 = v.osc('sine', f * 2), c2g = v.gain(0.3), mg2 = v.gain(f * 1.5);
    mod.connect(mg2); mg2.connect(car2.frequency);
    var amp = v.gain(0);
    car.connect(amp); chain(car2, c2g, amp); amp.connect(out);
    v.rel = 0.3 * o.relM;
    v.play(envPerc(amp.gain, t, 0.24 * vel * o.lvl, ring, 0.002 * o.attM)); return v;
  }
  function rOrch(g, tr, n, vel, t, dur, len, o, dest) {
    var f = mtof(n + o.tune), v = new Voice(g, t, 6); t = v.t;
    var out = v.o(dest);
    var lp = v.filt('lowpass', 7000, 0.8), amp = v.gain(0);
    [[f / 2, -0.5], [f, 0.3], [f * 1.5, -0.2], [f * 2, 0.5], [f * 3, -0.4]].forEach(function (x, i) {
      var os = v.osc('sawtooth', x[0], (i % 2 ? 6 : -6)); chain(os, v.pan(x[1] * o.spread), lp);
    });
    var sq = v.osc('square', f), sqg = v.gain(0.5); chain(sq, sqg, lp);
    lp.frequency.setValueAtTime(clampF((4000 + 4000 * vel) * o.bright), t); lp.frequency.exponentialRampToValueAtTime(clampF(1500 * o.bright), t + 0.25 * o.decM);
    chain(lp, amp, out);
    var nz = v.noise(), hp = v.filt('highpass', 2000, 0.7), ng = v.gain(0);
    envPerc(ng.gain, t, 0.3 * vel * o.lvl, 0.05, 0.001); chain(nz, hp, ng, out);
    v.rel = 0.1;
    v.play(envPerc(amp.gain, t, 0.1 * vel * o.lvl, Math.min(0.6, dur + 0.3) * o.decM, 0.004 * o.attM)); return v;
  }
  function rChoir(g, tr, n, vel, t, dur, len, o, dest) {
    var f = mtof(n + o.tune), v = new Voice(g, t, 6); t = v.t;
    var out = v.o(dest);
    var sum = v.gain(0.5), fsum = v.gain(1), amp = v.gain(0), oscs = [];
    [[-10, -0.65], [-3, -0.2], [3, 0.2], [10, 0.65]].forEach(function (x) {
      var os = v.osc('sawtooth', f, x[0]); oscs.push(os); chain(os, v.pan(x[1] * o.spread), sum);
    });
    vibrato(v, t, 4.6 + g.rand() * 0.5, 8 * o.vibM, 0.3, oscs);
    [[750, 7, 1], [1150, 9, 0.55], [2800, 12, 0.25]].forEach(function (x) {
      var bp = v.filt('bandpass', x[0], x[1]), bg = v.gain(x[2] * 3); chain(sum, bp, bg, fsum);
    });
    var body = v.filt('lowpass', clampF(500 * o.bright), 0.7), bodyG = v.gain(0.25); chain(sum, body, bodyG, fsum);
    chain(fsum, amp, out);
    v.rel = 1.2 * o.relM;
    v.play(adsr(amp.gain, t, dur, 0.6 * (1.3 - 0.5 * vel) * o.attM, 0.5 * o.decM, 0.85, 1.2 * o.relM, 0.22 * vel * o.lvl)); return v;
  }
  function rStrings(g, tr, n, vel, t, dur, len, o, dest) {
    var f = mtof(n + o.tune), v = new Voice(g, t, 6); t = v.t;
    var out = v.o(dest);
    var sum = v.gain(1), lp = v.filt('lowpass', clampF((1600 + 1400 * vel) * o.bright), 0.4), hp = v.filt('highpass', 200, 0.7), amp = v.gain(0), oscs = [];
    [[-12, -0.7], [-4, -0.25], [4, 0.25], [12, 0.7]].forEach(function (x) {
      var os = v.osc('sawtooth', f, x[0]); oscs.push(os); chain(os, v.pan(x[1] * o.spread), sum);
    });
    vibrato(v, t, 5 + g.rand() * 0.5, 6 * o.vibM, 0.3, oscs);
    chain(sum, lp, hp, amp, out);
    v.rel = 0.9 * o.relM;
    v.play(adsr(amp.gain, t, dur, 0.35 * (1.4 - 0.6 * vel) * o.attM, 0.4 * o.decM, 0.8, 0.9 * o.relM, 0.11 * vel * o.lvl)); return v;
  }
  function rOrgan(g, tr, n, vel, t, dur, len, o, dest) {
    var f = mtof(n + o.tune), v = new Voice(g, t, 1); t = v.t;
    var out = v.o(dest), sum = v.gain(1), amp = v.gain(0), oscs = [];
    [[0.5, 0.5, -0.3], [1, 1, 0], [2, 0.6, 0.3], [3, 0.4, -0.2], [4, 0.3, 0.2]].forEach(function (x) {
      var os = v.osc('sine', f * x[0]); oscs.push(os); chain(os, v.gain(x[1] * (x[0] > 2 ? o.bright : 1)), v.pan(x[2] * o.spread), sum);
    });
    vibrato(v, t, 6.5, 7 * o.vibM, 0, oscs);
    var nz = v.noise(), ng = v.gain(0); envPerc(ng.gain, t, 0.05 * vel, 0.004, 0.0005); chain(nz, v.filt('bandpass', 2500, 1), ng, out);
    chain(sum, amp, out);
    v.rel = 0.06 * o.relM;
    v.play(adsr(amp.gain, t, dur, 0.005 * o.attM, 0.1 * o.decM, 1, 0.06 * o.relM, 0.09 * (0.6 + 0.4 * vel) * o.lvl)); return v;
  }
  function rBrass(g, tr, n, vel, t, dur, len, o, dest) {
    var f = mtof(n + o.tune), v = new Voice(g, t, 6); t = v.t;
    var out = v.o(dest), lp = v.filt('lowpass', 300, 1.2), amp = v.gain(0), oscs = [];
    [[-8, -0.3], [0, 0], [8, 0.3]].forEach(function (x) {
      var os = v.osc('sawtooth', f * Math.pow(2, -0.3 / 12), x[0]); oscs.push(os); chain(os, v.pan(x[1] * o.spread), lp);
      os.frequency.setValueAtTime(f * Math.pow(2, -0.3 / 12), t); os.frequency.exponentialRampToValueAtTime(f, t + 0.04);
    });
    vibrato(v, t, 5.2, 8 * o.vibM, 0.35, oscs);
    var at = 0.06 * o.attM;
    lp.frequency.setValueAtTime(clampF(300 * o.bright), t);
    lp.frequency.linearRampToValueAtTime(clampF((1500 + 3000 * vel) * o.bright), t + at);
    lp.frequency.setTargetAtTime(clampF(1200 * o.bright), t + at, 0.2 * o.decM);
    chain(lp, amp, out);
    v.rel = 0.15 * o.relM;
    v.play(adsr(amp.gain, t, dur, 0.04 * o.attM, 0.3 * o.decM, 0.8, 0.15 * o.relM, 0.12 * vel * o.lvl)); return v;
  }
  var ROM_FN = { orchhit: rOrch, choir: rChoir, strings: rStrings, slapbass: rSlap, bell: rBell, clav: rClav, organ: rOrgan, brass: rBrass };
  function romVoice(g, tr, trk, note, vel, t, dur, len, held, art) {
    var P = mkP(trk), fn = ROM_FN[Sv(P, 'rom.src', 'strings')] || rStrings;
    var o = {
      tune: N(P, 'rom.tune', 0) + N(P, 'rom.fine', 0) / 100, bright: Math.pow(2, N(P, 'flt.bright', 0) * 1.5),
      attM: N(P, 'env.attack', 100) / 100, decM: N(P, 'env.decay', 100) / 100, relM: N(P, 'env.release', 100) / 100,
      lvl: N(P, 'rom.level', 0.8) / 0.8, vibM: N(P, 'rom.vibrato', 0.5) / 0.5, spread: N(P, 'rom.spread', 0.5) / 0.5
    };
    var dest = romChain(g, tr);
    if (!tr.rc.routed) { routeDev(tr, tr.rc.out, N(P, 'send.hall', 0.3)); tr.rc.routed = true; }
    vel = 1 - N(P, 'rom.vel', 1) * (1 - vel);
    return fn(g, tr, num(note, 60), vel, t, held ? HOLD : dur * (art === 'stacc' ? 0.5 : 1), len, o, dest);
  }

  // ---------- Akustik-Modell: einfache Nachbildung (Rückfall ohne IG.PM) ----------
  function pianoGen(sr, midi, o) {
    var f = 440 * Math.pow(2, (midi - 69) / 12);
    var dur = clamp(5.5 - (midi - 36) * 0.07, 1.2, 4.2) * (1.5 - o.damp);
    var L = Math.floor(Math.min(4.2, Math.max(0.6, dur)) * sr), out = new Float32Array(L);
    var B = (0.00004 + o.inharm * 0.0005) * Math.pow(2, (midi - 60) / 24);
    var Pn = Math.min(20, Math.floor(sr * 0.45 / f)), TWO = 2 * Math.PI;
    for (var n = 1; n <= Pn; n++) {
      var fn = n * f * Math.sqrt(1 + B * n * n);
      if (fn > sr * 0.45) break;
      var amp = Math.pow(n, -(1.35 - 0.6 * o.hard)) * Math.abs(Math.sin(Math.PI * n * 0.13)) * Math.pow(n, (o.bright - 0.5) * 0.8);
      var t1 = dur * 0.18 / (1 + 0.12 * n), t2 = dur * 0.55 / (1 + 0.08 * n);
      var w = TWO * fn / sr, c = Math.cos(w), s = Math.sin(w), re = 1, im = 0;
      var d1 = Math.exp(-1 / (t1 * sr)), d2 = Math.exp(-1 / (t2 * sr)), e1 = 0.7 * amp, e2 = 0.3 * amp;
      for (var i = 0; i < L; i++) {
        out[i] += im * (e1 + e2);
        e1 *= d1; e2 *= d2;
        var nr = re * c - im * s; im = re * s + im * c; re = nr;
        if (e1 + e2 < 1e-5) break;
      }
    }
    var rnd = lcg(midi * 31 + 5), y = 0, hl = Math.floor(sr * 0.012);
    for (var j = 0; j < hl && j < L; j++) { y += (rnd() - 0.5 - y) * (0.2 + 0.6 * o.hard); out[j] += y * 0.6 * o.hard * (1 - j / hl); }
    return { data: finishData(out, sr, 0.7), rate: 1 };
  }
  var AC_MAP = {
    guitar_nylon: ['ks', { kind: 'gitarre', bright: -0.15 }], guitar_steel: ['ks', { kind: 'gitarre', bright: 0.1 }],
    guitar_electric: ['ks', { kind: 'gitarre', bright: 0.15, body: -1 }], bass_upright: ['ks', { kind: 'kontrabass' }],
    bass_electric: ['ks', { kind: 'fingerbass' }], harp: ['ks', { kind: 'harfe' }], piano: ['piano', {}],
    violin: ['bow', { size: -0.35 }], viola: ['bow', { size: -0.15 }], cello: ['bow', {}], contrabass: ['bow', { size: 0.35 }],
    strings_ens: ['bow', { ens: true }], trumpet: ['brass', { bright: 0.15 }], trombone: ['brass', { bright: -0.1 }],
    horn: ['brass', { bright: -0.25 }], clarinet: ['reed', { kind: 'clar' }], sax: ['reed', { kind: 'sax' }], flute: ['flute', {}],
    timpani: ['parts', { kind: 'pauke' }], marimba: ['parts', { kind: 'marimba' }], tubular: ['parts', { kind: 'glocken' }],
    plate: ['parts', { kind: 'platte' }], kit: ['kit', {}]
  };
  var KS_KIND = { gitarre: { T: 3.5, b: 0.6, pos: 0.13, body: [110, 220, 400], rel: 0.15 }, kontrabass: { T: 2.8, b: 0.25, pos: 0.22, body: [90, 180, 420], rel: 0.1 },
    fingerbass: { T: 2.2, b: 0.35, pos: 0.2, body: null, rel: 0.06 }, harfe: { T: 4, b: 0.55, pos: 0.5, body: [200, 500], rel: 1.2 } };
  var PARTS = {
    marimba: { p: [[1, 1, 0.9], [3.93, 0.35, 0.25], [9.2, 0.12, 0.08]], lvl: 0.35, noise: 0.15 },
    glocken: { p: [[1, 1, 5], [2.32, 0.6, 3.5], [4.25, 0.45, 2.5], [6.63, 0.3, 1.8], [9.38, 0.2, 1.2]], lvl: 0.16, noise: 0.05 },
    platte: { p: [[1, 1, 2.5], [1.59, 0.8, 2.2], [2.14, 0.7, 2], [2.65, 0.6, 1.8], [3.16, 0.5, 1.5], [4.1, 0.4, 1.2], [5.3, 0.3, 1]], lvl: 0.12, noise: 0.2 },
    pauke: { p: [[1, 1, 2], [1.5, 0.5, 1.6], [1.99, 0.35, 1.3], [2.44, 0.25, 1]], lvl: 0.4, noise: 0.25, drop: true }
  };
  var AC_KIT = { device: 'drum', params: { 'kick.model': 'acoustic', 'snare.model': 'acoustic', 'hat.model': 'acoustic', 'ohat.model': 'acoustic', 'tom.model': 'acoustic', 'perc.model': 'acoustic' } };

  function acOut(v, c, n, out) {
    if (c.width > 0.01) { var p = v.pan(clamp((n - 60) / 30 * c.width, -0.7, 0.7)); p.connect(out); return p; }
    return out;
  }
  function bodyChain(v, c, freqs, src) {
    if (!freqs || c.body < 0.02) return src;
    var sm = Math.pow(2, (0.5 - c.size) * 1.2), node = src;
    freqs.forEach(function (f) { var b = v.filt('peaking', clampF(f * sm), 2.2, c.body * 10); node.connect(b); node = b; });
    return node;
  }
  function acKS(g, tr, n, c, t, dur, kind, held) {
    var K = KS_KIND[kind] || KS_KIND.gitarre, mi = Math.round(n), br = clamp(K.b + (c.bright - 0.5) * 0.6, 0, 1);
    var key = 'ks|' + kind + '|' + mi + '|' + q4(br) + '|' + q4(c.damp) + '|' + q4(c.hard);
    var bf = bufFor(g, key, function (sr) {
      return ksGen(sr, mtof(mi), { T60: K.T * (1.6 - q4(c.damp) / 4 * 1.2), bright: q4(br) / 4, hard: 0.3 + q4(c.hard) / 6, pos: K.pos });
    });
    var v = new Voice(g, t, 0); t = v.t;
    var out = v.o(tr.bus(c.send)), s = v.buf(bf, bf._rate * Math.pow(2, (n - mi) / 12));
    var lp = v.filt('lowpass', clampF(mtof(n) * (4 + 20 * c.vel * br)), 0.5), amp = v.gain(0);
    amp.gain.setValueAtTime(0.5 * c.vel * c.lvl, t);
    var end = t + bf._dur / Math.max(0.1, s.playbackRate.value), rel = K.rel * c.rel / 0.25;
    if (!c.pedal && !held && kind !== 'harfe') { amp.gain.setTargetAtTime(0, t + Math.max(dur, 0.05), rel / 4); end = Math.min(end, t + dur + rel * 1.6 + 0.05); }
    var b = bodyChain(v, c, K.body, s); chain(b, lp, amp, acOut(v, c, n, out));
    v.rel = rel; v.play(end); return v;
  }
  function acPiano(g, tr, n, c, t, dur, held) {
    var mi = Math.round(n), key = 'pn|' + mi + '|' + q4(c.bright) + '|' + q4(c.hard) + '|' + q4(c.inharm) + '|' + q4(c.damp);
    var bf = bufFor(g, key, function (sr) { return pianoGen(sr, mi, { bright: q4(c.bright) / 4, hard: q4(c.hard) / 4, inharm: q4(c.inharm) / 4, damp: q4(c.damp) / 4 }); });
    var v = new Voice(g, t, 0); t = v.t;
    var out = v.o(tr.bus(c.send)), s = v.buf(bf, Math.pow(2, (n - mi) / 12));
    var lp = v.filt('lowpass', clampF(mtof(n) * (3 + 25 * c.vel * c.bright + 6 * c.hard)), 0.5), amp = v.gain(0);
    amp.gain.setValueAtTime(0.45 * Math.pow(c.vel, 1.2) * c.lvl, t);
    var end = t + bf._dur / Math.max(0.1, s.playbackRate.value);
    if (!c.pedal && !held) { amp.gain.setTargetAtTime(0, t + Math.max(dur, 0.05), c.rel / 4); end = Math.min(end, t + dur + c.rel * 1.6 + 0.05); }
    chain(s, lp, amp, acOut(v, c, n, out));
    v.rel = c.rel; v.play(end); return v;
  }
  function acBow(g, tr, n, c, t, dur, ens, held) {
    var f = mtof(n), v = new Voice(g, t, 3); t = v.t;
    var out = v.o(tr.bus(c.send)), nv = ens ? 3 + Math.round(c.ens * 2) : 1, sum = v.gain(1 / Math.sqrt(nv)), oscs = [];
    for (var i = 0; i < nv; i++) {
      var k = nv > 1 ? i / (nv - 1) * 2 - 1 : 0, o = v.osc('sawtooth', f, ens ? k * (4 + c.ens * 14) : 0);
      oscs.push(o);
      if (ens && c.width > 0.01) chain(o, v.pan(k * c.width), sum); else o.connect(sum);
    }
    if (c.breath > 0.01) chain(v.noise(), v.filt('bandpass', clampF(f * 4), 1), v.gain(c.breath * 0.08), sum);
    var b = bodyChain(v, mixc(c, { body: Math.max(c.body, 0.3) }), [280, 500, 1200, 2600], sum);
    var lp = v.filt('lowpass', clampF(1500 + 5000 * c.bright * c.vel), 0.6), amp = v.gain(0);
    vibrato(v, t, c.vibRate, c.vib * 25, c.vibDelay, oscs);
    chain(b, lp, amp, acOut(v, c, n, out));
    var rel = c.rel * (ens ? 2.5 : 1.6);
    v.rel = rel;
    v.play(adsr(amp.gain, t, held ? HOLD : dur, 0.12 * c.attM * (ens ? 2 : 1), 0.3, 0.9, rel, (ens ? 0.1 : 0.15) * c.vel * c.lvl)); return v;
  }
  function acBrass(g, tr, n, c, t, dur, held) {
    var f = mtof(n), v = new Voice(g, t, 5); t = v.t;
    var out = v.o(tr.bus(c.send)), lp = v.filt('lowpass', 300, 1.1), amp = v.gain(0), oscs = [];
    [-6, 0, 6].forEach(function (d) {
      var o = v.osc('sawtooth', f, d); oscs.push(o); o.connect(lp);
      o.frequency.setValueAtTime(f * Math.pow(2, -0.4 / 12), t); o.frequency.exponentialRampToValueAtTime(f, t + 0.05);
    });
    if (c.breath > 0.01) chain(v.noise(), v.filt('bandpass', 1500, 1), v.gain(c.breath * 0.04), lp);
    var at = 0.05 * c.attM, pk = clampF((900 + 3500 * c.vel) * (0.5 + c.bright));
    lp.frequency.setValueAtTime(300, t); lp.frequency.linearRampToValueAtTime(pk, t + at); lp.frequency.setTargetAtTime(pk * 0.7, t + at, 0.2);
    vibrato(v, t, c.vibRate, c.vib * 18, c.vibDelay, oscs);
    chain(lp, amp, acOut(v, c, n, out));
    v.rel = c.rel;
    v.play(adsr(amp.gain, t, held ? HOLD : dur, 0.03 * c.attM, 0.3, 0.85, c.rel, 0.12 * c.vel * c.lvl)); return v;
  }
  function acReed(g, tr, n, c, t, dur, kind, held) {
    var f = mtof(n), v = new Voice(g, t, 3), sax = kind === 'sax'; t = v.t;
    var out = v.o(tr.bus(c.send)), a = v.osc(sax ? 'sawtooth' : 'square', f), mixN = v.gain(1), amp = v.gain(0);
    a.connect(mixN);
    if (c.breath > 0.01) chain(v.noise(), v.filt('bandpass', clampF(f * 3), 1.5), v.gain(c.breath * (sax ? 0.08 : 0.04)), mixN);
    var node = mixN;
    if (sax) { var b1 = v.filt('peaking', 900, 0.8, 6), b2 = v.filt('peaking', 2500, 1.5, 4); chain(mixN, b1, b2); node = b2; }
    var lp = v.filt('lowpass', clampF(f * (sax ? 6 : 4) * (0.5 + c.bright)), 0.7);
    vibrato(v, t, c.vibRate, c.vib * 15, c.vibDelay, [a]);
    chain(node, lp, amp, acOut(v, c, n, out));
    v.rel = c.rel;
    v.play(adsr(amp.gain, t, held ? HOLD : dur, 0.05 * c.attM, 0.2, 0.9, c.rel, (sax ? 0.12 : 0.14) * c.vel * c.lvl)); return v;
  }
  function acFlute(g, tr, n, c, t, dur, held) {
    var f = mtof(n), v = new Voice(g, t, 2); t = v.t;
    var out = v.o(tr.bus(c.send)), sum = v.gain(1), amp = v.gain(0);
    var a = v.osc('sine', f), b = v.osc('triangle', f), d = v.osc('sine', f * 2);
    a.connect(sum); chain(b, v.gain(0.15), sum); chain(d, v.gain(0.1 * c.bright), sum);
    chain(v.noise(), v.filt('bandpass', clampF(f * 2), 3), v.gain(c.breath * 0.25 + 0.02), sum);
    var ch = v.noise(), cg = v.gain(0); envPerc(cg.gain, t, 0.06 * c.vel, 0.03, 0.002); chain(ch, v.filt('highpass', 3000, 0.7), cg, sum);
    vibrato(v, t, c.vibRate, c.vib * 20, c.vibDelay, [a, b, d]);
    chain(sum, amp, acOut(v, c, n, out));
    v.rel = c.rel;
    v.play(adsr(amp.gain, t, held ? HOLD : dur, 0.06 * c.attM, 0.2, 0.9, c.rel, 0.22 * c.vel * c.lvl)); return v;
  }
  function acParts(g, tr, n, c, t, dur, kind) {
    var K = PARTS[kind] || PARTS.marimba, f = mtof(n), v = new Voice(g, t, 0), end = t; t = v.t;
    var out = v.o(tr.bus(c.send)), sum = v.gain(1), dm = 1.5 - c.damp;
    K.p.forEach(function (p, i) {
      var o = v.osc('sine', f * p[0] * (1 + (i ? (c.inharm - 0.3) * 0.01 * i : 0))), og = v.gain(0);
      if (K.drop) { o.frequency.setValueAtTime(f * p[0] * 1.02, t); o.frequency.exponentialRampToValueAtTime(f * p[0], t + 0.1); }
      end = Math.max(end, envPerc(og.gain, t, p[1] * (i ? Math.pow(c.bright * 2, 0.7) : 1) * c.vel * K.lvl * c.lvl, p[2] * dm, 0.001));
      chain(o, og, sum);
    });
    var nz = v.noise(), ng = v.gain(0); envPerc(ng.gain, t, K.noise * c.vel * c.hard * 2 * c.lvl, 0.02 + (K.drop ? 0.06 : 0), 0.0005);
    chain(nz, v.filt(K.drop ? 'lowpass' : 'bandpass', K.drop ? 800 : clampF(f * 4), 0.8), ng, sum);
    chain(sum, acOut(v, c, n, out));
    v.rel = 0.2; v.play(end); return v;
  }
  function mixc(a, b) { var o = {}, k; for (k in a) o[k] = a[k]; for (k in b) o[k] = b[k]; return o; }
  function acVoice(g, tr, trk, note, vel, t, dur, len, held, art) {
    var P = mkP(trk), model = Sv(P, 'model', 'piano'), map = AC_MAP[model] || AC_MAP.piano, mo = map[1];
    var ex = g.expr[tr.id] || {};
    var n = num(note, 60) + N(P, 'ac.tune', 0) + N(P, 'ac.fine', 0) / 100;
    var c = {
      vel: 1 - N(P, 'ac.vel', 0.8) * (1 - vel), hard: N(P, 'ac.hard', 0.5) * (art === 'accent' ? 1.3 : 1),
      bright: clamp(N(P, 'ac.bright', 0.5) + (mo.bright || 0) + (typeof ex.bright === 'number' ? (ex.bright - 0.5) * 0.6 : 0), 0, 1),
      attM: N(P, 'ac.attack', 100) / 100, damp: N(P, 'ac.damp', 0.4), rel: N(P, 'ac.release', 250) / 1000,
      body: mo.body === -1 ? 0 : N(P, 'ac.body', 0.4), size: clamp(N(P, 'ac.size', 0.5) + (mo.size || 0), 0, 1), inharm: N(P, 'ac.inharm', 0.3),
      vib: clamp(N(P, 'ac.vib', 0.3) + (typeof ex.vibrato === 'number' ? ex.vibrato * 0.7 : 0), 0, 1), vibRate: N(P, 'ac.vibrate', 5.2),
      vibDelay: N(P, 'ac.vibdelay', 300) / 1000, breath: N(P, 'ac.breath', 0.3), ens: N(P, 'ac.ens', 0.5), width: N(P, 'ac.width', 0.5),
      lvl: N(P, 'ac.level', 0.8) / 0.8, pedal: N(P, 'ac.pedal', 0) > 0.5, send: N(P, 'send.hall', 0.3)
    };
    if (art === 'stacc') dur *= 0.45;
    switch (map[0]) {
      case 'ks': return acKS(g, tr, n, c, t, dur, mo.kind, held);
      case 'piano': return acPiano(g, tr, n, c, t, dur, held);
      case 'bow': return art === 'pizz' ? acKS(g, tr, n, c, t, dur, 'kontrabass', false) : acBow(g, tr, n, c, t, dur, !!mo.ens, held);
      case 'brass': return acBrass(g, tr, n, c, t, dur, held);
      case 'reed': return acReed(g, tr, n, c, t, dur, mo.kind, held);
      case 'flute': return acFlute(g, tr, n, c, t, dur, held);
      case 'parts': return acParts(g, tr, n, c, t, dur, mo.kind);
      case 'kit': return playDrum(g, tr, AC_KIT, DRUM_ROWS[((Math.round(num(note, 0)) % 6) + 6) % 6], c.vel, t, null);
      default: return acPiano(g, tr, n, c, t, dur, held);
    }
  }

  // ---------- Robot-Stimme ----------
  var VOW = { a: [780, 1200, 2800], e: [450, 1850, 2600], i: [290, 2250, 3000], o: [480, 820, 2700], u: [330, 760, 2400] };
  var CONS = {
    k: { ty: 'pl', nf: 1900, d: 0.07 }, t: { ty: 'pl', nf: 4300, d: 0.06 }, p: { ty: 'pl', nf: 900, d: 0.06 },
    d: { ty: 'vp', nf: 3600, d: 0.05 },
    s: { ty: 'fr', nf: 6500, d: 0.09 }, sh: { ty: 'fr', nf: 2700, d: 0.1 }, ks: { ty: 'fr', nf: 5200, d: 0.1 },
    z: { ty: 'vf', nf: 5500, d: 0.08, f: [260, 1700, 2600] }, v: { ty: 'vf', nf: 3200, d: 0.06, f: [260, 1100, 2300] },
    m: { ty: 'na', d: 0.07, f: [260, 1000, 2300] }, n: { ty: 'na', d: 0.07, f: [260, 1700, 2600] },
    r: { ty: 'li', d: 0.06, f: [420, 1150, 1550] }
  };
  var PHRASES = [
    [{ c: 'k', v: 'o', x: 'r' }, { c: 'v', v: 'a' }, { c: 't', v: 'e', x: 'k' }],
    [{ c: 'd', v: 'e', x: 's' }, { c: 't', v: 'a' }, { c: 'ks', v: 'o' }],
    [{ c: 'm', v: 'a' }, { c: 'sh', v: 'o' }, { c: 'n', v: 'i' }, { c: '', v: 'u', x: 'm' }],
    [{ c: 'z', v: 'e' }, { c: 'r', v: 'o' }, { c: 'k', v: 'ai' }],
    [{ c: '', v: 'u' }, { c: 'v', v: 'e', x: 'ks' }, { c: '', v: 'io', x: 'n' }],
    [{ c: 't', v: 'a', x: 'k' }, { c: 't', v: 'a', x: 'k' }, { c: 'sh', v: 'u', x: 'n' }, { c: 'd', v: 'a' }]
  ];
  function vRobot(g, tr, trk, ph, vel, t, dur) {
    var Pp = mkP(trk), P = PHRASES[((Math.round(num(ph, 0)) % 6) + 6) % 6];
    vel = 1 - N(Pp, 'vx.vel', 1) * (1 - vel);
    var v = new Voice(g, t), dest = v.o(tr.bus(N(Pp, 'send.hall', 0.4))); t = v.t;
    var total = clamp(dur * N(Pp, 'vx.speed', 95) / 100, 0.35, 8), f0 = N(Pp, 'vx.pitch', 92), fsh = N(Pp, 'vx.formant', 1);
    var into = N(Pp, 'vx.inton', 0.5) / 0.5, cons = N(Pp, 'vx.cons', 1), rq = N(Pp, 'vx.reso', 1);
    var s1 = v.osc('sawtooth', f0), s2 = v.osc('square', f0 * 1.003), s3 = v.osc('square', f0 / 2);
    var g1 = v.gain(N(Pp, 'vx.saw', 0.7)), g2 = v.gain(N(Pp, 'vx.square', 0.35)), g3 = v.gain(N(Pp, 'vx.sub', 0.25));
    var amd = N(Pp, 'rb.am', 0.4), am = v.gain(1 - amd), lfo = v.osc('sine', N(Pp, 'rb.amrate', 61)), lg = v.gain(amd);
    chain(lfo, lg, am.gain);
    chain(s1, g1, am); chain(s2, g2, am); chain(s3, g3, am);
    var vAmp = v.gain(0), sum = v.gain(1);
    am.connect(vAmp);
    var F = [], fq = [8, 10, 12], fl = [1, 0.75, 0.4];
    var first = VOW[P[0].v.charAt(0)] || VOW.a;
    for (var i = 0; i < 3; i++) {
      var bp = v.filt('bandpass', clampF(first[i] * fsh), fq[i] * rq), bg = v.gain(fl[i]);
      bp.frequency.setValueAtTime(clampF(first[i] * fsh), t);
      chain(vAmp, bp, bg, sum); F.push(bp);
    }
    var nz = v.noise(), nbp = v.filt('bandpass', 3000, 2.5), nAmp = v.gain(0);
    chain(nz, nbp, nAmp, sum);
    var hp = v.filt('highpass', 140, 0.7), out = v.gain(3 * vel * N(Pp, 'vx.level', 0.8) / 0.8);
    chain(sum, hp, out, dest);
    vAmp.gain.setValueAtTime(0, t); nAmp.gain.setValueAtTime(0, t);

    function vA(l, at, tau) { vAmp.gain.setTargetAtTime(l, at, tau); }
    function fm(arr, at, tau) { for (var k = 0; k < 3; k++) F[k].frequency.setTargetAtTime(clampF(arr[k] * fsh), at, tau); }
    function pitch(f, at, tau) { s1.frequency.setTargetAtTime(f, at, tau); s2.frequency.setTargetAtTime(f * 1.003, at, tau); s3.frequency.setTargetAtTime(f / 2, at, tau); }
    function burst(at, nf, pk, dec) {
      nbp.frequency.setValueAtTime(nf, at);
      nAmp.gain.setValueAtTime(0, at); nAmp.gain.linearRampToValueAtTime(pk * cons, at + 0.003);
      nAmp.gain.setTargetAtTime(0, at + 0.003, Math.max(dec, 0.003));
    }
    function hiss(at, d, nf, pk) {
      nbp.frequency.setValueAtTime(nf, at);
      nAmp.gain.setValueAtTime(0, at); nAmp.gain.linearRampToValueAtTime(pk * cons, at + 0.015);
      nAmp.gain.setTargetAtTime(0, at + Math.max(0.02, d - 0.012), 0.008);
    }
    function consF(C, at, cd) {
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
      if (si === 0) pitch(f0 * (1 + 0.1 * into), cur, 0.01);
      else if (si === 1) pitch(f0, cur, 0.03);
      if (C) consF(C, cur, cd);
      var vs = cur + cd, vl = L - cd, nv = s.v.length;
      vA(1, vs, 0.01);
      if (si === last && si > 0) pitch(f0 * (1 - 0.14 * into), vs, vl * 0.5);
      for (var j = 0; j < nv; j++) fm(VOW[s.v.charAt(j)] || VOW.a, vs + j * vl / nv, j === 0 ? 0.02 : vl / nv * 0.35);
      cur += L;
      if (s.x && CONS[s.x]) {
        var lc = unit * 0.35;
        consF(CONS[s.x], cur, Math.min(CONS[s.x].d * 1.2, lc));
        cur += lc;
      } else if (si < last && cur - 0.03 > vs + 0.02) {
        vA(0.35, cur - 0.03, 0.01);
      }
    }
    vA(0, t + total, 0.02);
    nAmp.gain.setTargetAtTime(0, t + total, 0.01);
    v.rel = 0.05;
    v.play(t + total + 0.2);
    return v;
  }


  // ---------- Dispatch ----------
  var DEV_FN = { synth: synthVoice, guitar: guitarVoice, rompler: romVoice, acoustic: acVoice };
  function limitVoices(g, tr, v) {
    if (!v || !v.release) return;
    tr.voices = tr.voices.filter(function (x) { return !x.done && !x.released; });
    tr.voices.push(v);
    while (tr.voices.length > MAX_VOICES) tr.voices.shift().release(g.ctx.currentTime, 0.03);
  }
  // Melodische Note (oder Vox-Phrase); liefert Voice bzw. PM-Handle
  function playEvent(g, tr, trk, role, note, vel, t, dur, len, held, art) {
    if (art === 'accent') vel = Math.min(1, vel * 1.2);
    if (trk.device === 'vox' || (role === 'vox' && !DEV_FN[trk.device])) { var rv = vRobot(g, tr, trk, note, vel, t, dur); limitVoices(g, tr, rv); return rv; }
    if (trk.device === 'acoustic' && tr.pm) {
      var key = 'n' + (++g.nid), pm = tr.pm, midi = num(note, 60);
      try {
        pm.noteOn(t, key, midi, vel, art, held ? undefined : dur);
        if (!held) pm.noteOff(t + dur, key);
      } catch (e) { return null; }
      return { pmKey: key, done: false, release: function (when) { if (this.done) return; this.done = true; try { pm.noteOff(Math.max(when, g.ctx.currentTime), key); } catch (e) { /* */ } } };
    }
    var fn = DEV_FN[trk.device] || synthVoice;
    var v = fn(g, tr, trk, note, vel, t, dur, len, held, art);
    limitVoices(g, tr, v);
    return v;
  }
  function noteOver(tr, trk, step) {
    if (!tr.pLanes || !tr.pLanes.length) return trk;
    var over = null;
    for (var i = 0; i < tr.pLanes.length; i++) {
      var pl = tr.pLanes[i], v = laneValL(pl.lane, step);
      if (v !== undefined) { over = over || {}; over[pl.id] = denorm(pl.p, v); }
    }
    return over ? { device: trk.device, params: trk.params, over: over, id: trk.id } : trk;
  }
  function click(g, t, accent) {
    if (!g.metroOut) return;
    var v = new Voice(g, t, 0); t = v.t;
    var o = v.osc('sine', accent ? 1760 : 1320), a = v.gain(0);
    chain(o, a, g.metroOut);
    v.play(envPerc(a.gain, t, accent ? 0.5 : 0.3, 0.03, 0.001));
  }

  // ---------- Noten einer Spur im Fenster [s0,s1) ausgeben (Live + Offline identisch) ----------
  function emitTrack(g, song, tr, evs, timeOf, durOf, sdAt, s0, s1) {
    var track = tr.track, trk = devTrack(track), h = g.hum, r = g.rand, now = g.ctx.currentTime + 0.002;
    var swing = clamp(num(song.swing, 0), 0, 0.5), i, e;
    function jit(ms) { return (r() + r() - 1) * ms * 0.001 * h; }
    function acc(t) { var ti = Math.round(t); return (ti % 4 === 0) ? 1 : (ti % 2 === 0 ? 0.92 : 0.84); }
    function hv(vel, w, t) { return clamp(vel * (1 - (1 - acc(t)) * w * h) * (1 + (r() - 0.5) * 0.18 * h), 0.02, 1); }
    function swingOff(t) { return (swing > 0 && t === Math.floor(t) && Math.abs(t % 2) === 1) ? swing * sdAt(t) : 0; }
    if (tr.drumKind) {
      var sn = null;
      for (i = 0; i < evs.length; i++) {
        e = evs[i];
        if (e && e.t === Math.floor(e.t) && ((Math.round(num(e.note, 0)) % 6) + 6) % 6 === 1 && num(e.vel, 0.8) > 0) { sn = sn || {}; sn[e.t] = 1; }
      }
      for (i = 0; i < evs.length; i++) {
        e = evs[i];
        if (!e || e.t < s0 || e.t >= s1) continue;
        var ri = ((Math.round(num(e.note, 0)) % 6) + 6) % 6, rn = DRUM_ROWS[ri], vel = clamp(num(e.vel, 0.8), 0, 1);
        if (!(vel > 0)) continue;
        if (rn === 'snare' && sn && sn[e.t]) {
          var b = 0, f = 0;
          while (sn[e.t - b - 1]) b++;
          while (sn[e.t + f + 1]) f++;
          var run = b + f + 1;
          if (run >= 3) {
            var pos = b / (run - 1), fac = ((e.t - b) % 8 !== 0) ? 0.6 + 0.4 * pos : 1 - 0.35 * pos;
            vel *= 1 - (1 - fac) * (0.4 + 0.6 * h);
          }
        }
        if (vel < 0.45) vel *= 1 - 0.3 * h;
        vel = hv(vel, ROW_H[rn].acc, e.t);
        var dt = Math.max(now, timeOf(e.t) + swingOff(e.t) + jit(ROW_H[rn].j));
        try {
          if (tr.pm && tr.pmModel === 'kit') tr.pm.noteOn(dt, 'd' + (++g.nid), ri, vel, e.art, 0.6);
          else playDrum(g, tr, noteOver(tr, trk, e.t), rn, vel, dt, Math.round(e.t));
          if (ri === 0 && (tr.role === 'drums' || tr.role === 'perc')) pumpAt(g, dt, vel, sdAt(e.t));
        } catch (err) { /* Note überspringen */ }
      }
      return;
    }
    var th = TRK_H[tr.role] || TRK_H.lead, n = evs.length;
    i = 0;
    while (i < n) {
      var j = i + 1;
      while (j < n && evs[j] && evs[i] && evs[j].t === evs[i].t) j++;
      var grp = evs, from = i, to = j;
      if (j - i > 1) {
        grp = evs.slice(i, j).sort(function (x, y) { return num(x.note, 0) - num(y.note, 0); });
        if (Math.abs(Math.round(evs[i].t) % 2) === 1) grp.reverse();
        from = 0; to = grp.length;
      }
      for (var q = from; q < to; q++) {
        e = grp[q];
        if (!e || e.t < s0 || e.t >= s1) continue;
        var lenS = Math.max(0.25, num(e.len, tr.role === 'vox' ? 4 : 1));
        var base = timeOf(e.t) + swingOff(e.t);
        var nt = Math.max(now, base + (th.late + (q - from) * th.strum) * 0.001 * h + jit(th.j));
        try {
          playEvent(g, tr, noteOver(tr, trk, e.t), tr.role, e.note, hv(clamp(num(e.vel, 0.8), 0, 1), th.acc, e.t), nt,
            durOf(e.t, lenS), lenS, false, typeof e.art === 'string' ? e.art : undefined);
        } catch (err) { /* Note überspringen */ }
      }
      i = j;
    }
  }
  function metroClicks(g, s0, s1, timeOf) {
    if (!g.metro) return;
    for (var b = Math.ceil(s0 / 4) * 4; b < s1; b += 4) click(g, timeOf(b), b % 16 === 0);
  }
  function schedSong(g, song, S, s0, s1, sec0) {
    var Sg = IG.Song, base = S.curTime;
    var timeOf = function (t) { return base + (Sg.stepToSec(song, t) - sec0); };
    var durOf = function (t, len) { return Math.max(0.01, Sg.stepToSec(song, t + len) - Sg.stepToSec(song, t)); };
    var sdAt = function (t) { return 15 / Math.max(20, num(Sg.bpmAt(song, t), 120)); };
    for (var i = 0; i < g.order.length; i++) {
      var tr = g.order[i];
      if (g.cache['m_' + tr.key] === 0) continue;               // stumm -> CPU sparen
      var evs;
      try { evs = Sg.eventsBetween(song, tr.track, tr.drumKind ? s0 - 4 : s0, tr.drumKind ? s1 + 4 : s1); } catch (e) { evs = null; }
      if (evs && evs.length) emitTrack(g, song, tr, evs, timeOf, durOf, sdAt, s0, s1);
    }
    metroClicks(g, s0, s1, timeOf);
  }
  function schedSession(g, song, S, s0, s1, spb) {
    var Sg = IG.Song, base = S.curTime;
    var timeOf = function (t) { return base + (t - s0) * spb; };
    var durOf = function (t, len) { return Math.max(0.01, len * spb); };
    var sdAt = function () { return spb; };
    for (var id in S.slots) {
      var tr = g.tracks[id], sl = S.slots[id];
      if (!tr || g.cache['m_' + tr.key] === 0 || !sl) continue;
      var pool = song.pool && song.pool[sl.pool], len = pool ? num(pool.len, 0) : 0;
      if (!(len > 0)) continue;
      var r0 = Math.max(0, s0 - sl.start), r1 = s1 - sl.start;
      if (r1 <= 0) continue;
      for (var k = Math.floor(r0 / len); k * len < r1; k++) {
        var a = Math.max(r0, k * len) - k * len, b = Math.min(r1, (k + 1) * len) - k * len;
        if (b <= a) continue;
        var evs;
        try { evs = Sg.poolEventsBetween(song, sl.pool, a, b); } catch (e) { evs = null; }
        if (!evs || !evs.length) continue;
        var off = sl.start + k * len, sh = new Array(evs.length);
        for (var q = 0; q < evs.length; q++) {
          var e = evs[q];
          sh[q] = { t: num(e.t, 0) + off, len: e.len, note: e.note, vel: e.vel, art: e.art };
        }
        emitTrack(g, song, tr, sh, timeOf, durOf, sdAt, s0, s1);
      }
    }
    metroClicks(g, s0, s1, timeOf);
  }
  function pushHist(S) {
    S.hist.push({ step: S.cur, time: S.curTime, mode: S.mode, bpm: S.bpm, scene: S.scene || null });
    if (S.hist.length > 16) S.hist.shift();
  }
  function slotsFromScene(song, sceneId, start) {
    var sc = null, out = {};
    (song.scenes || []).forEach(function (s) { if (s && s.id === sceneId) sc = s; });
    if (sc && sc.slots) for (var tid in sc.slots) if (sc.slots[tid]) out[tid] = { pool: sc.slots[tid], start: start };
    return out;
  }
  function applyPending(song, S, p) {
    if (p.scene) { S.slots = slotsFromScene(song, p.scene, p.at); S.scene = p.scene; }
    if (p.track) { if (p.pool) S.slots[p.track] = { pool: p.pool, start: p.at }; else delete S.slots[p.track]; }
  }
  function enterSession(song, S, p) {
    S.bpm = Math.max(20, num(IG.Song.bpmAt(song, p.at), 120));
    S.mode = 'scene'; S.cur = 0; S.slots = {}; S.scene = null;
    var q = { scene: p.scene, track: p.track, pool: p.pool, at: 0 };
    applyPending(song, S, q);
    S.pending = [];
    pushHist(S);
  }

  // Schedulerfenster bis tEnd (Kontextzeit) abarbeiten; dieselbe Funktion für Live und Offline
  function processWindow(g, song, S, tEnd, full) {
    var Sg = IG.Song, guard = 0;
    while (!S.ended && S.curTime < tEnd - 1e-6 && guard++ < 12) {
      if (S.mode === 'song') {
        var sec0 = Sg.stepToSec(song, S.cur), endStep = Sg.secToStep(song, sec0 + (tEnd - S.curTime));
        var len = Sg.lengthSteps(song), loop = S.loop, limit = len, looping = false, sw = null, jump = null, stop = false;
        if (loop && loop.end > loop.start && S.cur < loop.end) { limit = Math.min(len, loop.end); looping = true; }
        var pend = S.pending.length ? S.pending[0] : null;
        if (pend && pend.at <= Math.min(endStep, limit)) { endStep = Math.max(S.cur, pend.at); sw = pend; }
        else if (endStep >= limit) { endStep = limit; if (looping) jump = loop.start; else stop = true; }
        var tE = S.curTime + (Sg.stepToSec(song, endStep) - sec0);
        var moved = endStep > S.cur;
        if (moved) schedSong(g, song, S, S.cur, endStep, sec0);
        mixGraph(g, song, false, tE, endStep, full); full = false;
        S.cur = endStep; S.curTime = Math.max(S.curTime, tE);
        if (sw) { S.pending.shift(); enterSession(song, S, sw); }
        else if (jump !== null) { S.cur = jump; pushHist(S); }
        else if (stop) S.ended = true;
        else if (!moved) break;
      } else {
        var spb = 15 / S.bpm, end2 = S.cur + (tEnd - S.curTime) / spb, pd = S.pending.length ? S.pending[0] : null, sw2 = null;
        if (pd && pd.at <= end2) { end2 = Math.max(S.cur, pd.at); sw2 = pd; }
        if (end2 > S.cur) schedSession(g, song, S, S.cur, end2, spb);
        var tE2 = S.curTime + (end2 - S.cur) * spb;
        mixGraph(g, song, false, tE2, null, full); full = false;
        S.cur = end2; S.curTime = tE2;
        if (sw2) { S.pending.shift(); applyPending(song, S, sw2); pushHist(S); }
      }
    }
  }
  function normLoop(l) {
    return (l && isFinite(l.start) && isFinite(l.end) && l.end > l.start) ? { start: Math.max(0, +l.start), end: +l.end } : null;
  }

  // ---------- Live-Engine ----------
  function create(ctx) {
    if (!ctx) { var AC = window.AudioContext || window.webkitAudioContext; ctx = new AC(); }
    var g = buildGraph(ctx);
    g.metroOut = ctx.createGain(); g.metroOut.gain.value = 0.35; g.metroOut.connect(ctx.destination);
    var eng = { ctx: ctx, analyser: g.analyser, isPlaying: false, onEnd: null, onPos: null, metronome: false, song: null, loop: null };
    var S = null, timer = null, posTimer = null, gen = 0, timeouts = new Set(), readyP = null, pos = 0, levTimer = null, mMeter = {};

    function clearTimers() {
      if (timer) { clearInterval(timer); timer = null; }
      if (posTimer) { clearInterval(posTimer); posTimer = null; }
      timeouts.forEach(function (id) { clearTimeout(id); });
      timeouts.clear();
    }
    function later(fn, delayMs) {
      var id = setTimeout(function () { timeouts.delete(id); fn(); }, Math.max(0, delayMs));
      timeouts.add(id);
    }
    function curStep() { return S && S.mode === 'song' ? eng.getPosition().t : pos; }
    function finish(t) {
      if (timer) { clearInterval(timer); timer = null; }
      var my = gen;
      later(function () {
        if (gen !== my) return;
        if (S && S.mode === 'song' && eng.song) pos = IG.Song.lengthSteps(eng.song);
        eng.isPlaying = false; S = null;
        if (posTimer) { clearInterval(posTimer); posTimer = null; }
        g.bedOn = false; mixGraph(g, eng.song, false, null, pos, false);
        if (eng.onEnd) { try { eng.onEnd(); } catch (e) { console.error(e); } }
      }, (t - ctx.currentTime) * 1000);
    }
    function tick() {
      var song = eng.song;
      if (!S || S.ended || !song) return;
      var now = ctx.currentTime;
      if (S.curTime < now - 0.25) { S.curTime = now + 0.02; pushHist(S); }
      S.tick++;
      g.metro = !!eng.metronome;
      try { processWindow(g, song, S, now + LOOKAHEAD, S.tick % SLOW_EVERY === 1); } catch (e) { console.error(e); }
      if (S.ended) finish(S.curTime);
    }
    function emitPos() { if (eng.onPos) { try { eng.onPos(eng.getPosition()); } catch (e) { console.error(e); } } }
    function channels() {
      var out = g.order.slice();
      for (var id in g.ptracks) out.push(g.ptracks[id]);
      return out;
    }
    function killVoices() {
      var now = ctx.currentTime;
      g.gates.forEach(function (gt) {
        var p = gt.gain;
        p.cancelScheduledValues(now); p.setValueAtTime(p.value, now);
        p.setTargetAtTime(0, now, 0.01); p.setValueAtTime(1, now + 0.1);
      });
      g.active.forEach(function (v) { v.kill(now + 0.07); });
      channels().forEach(function (tr) {
        tr.held = {}; tr.voices = [];
        if (tr.pm) { try { tr.pm.allOff(now); } catch (e) { /* */ } }
        try { tr.duck.gain.cancelScheduledValues(now); tr.duck.gain.setTargetAtTime(1, now, 0.02); } catch (e) { /* */ }
      });
      g.lastLead = {};
    }
    function startTimers() {
      timer = setInterval(tick, TICK_MS);
      posTimer = setInterval(emitPos, POS_MS);
      tick();
    }

    eng.setSong = function (song) {
      var s = toV2(song);
      eng.song = s;
      if (s) { try { mixGraph(g, s, false, null, curStep(), true); } catch (e) { console.error(e); } }
      return s;
    };
    eng.applyMix = function () { if (eng.song) mixGraph(g, eng.song, false, null, curStep(), true); };

    eng.ready = function () {
      if (readyP) return readyP;
      readyP = new Promise(function (res) {
        try {
          if (IG.PM && typeof IG.PM.supported === 'function' && IG.PM.supported(ctx) && typeof IG.PM.load === 'function') {
            Promise.resolve(IG.PM.load(ctx)).then(function () {
              g.pmReady = true;
              try { eng.applyMix(); } catch (e) { /* */ }
              res(true);
            }, function () { g.pmReady = false; res(false); });
          } else res(false);
        } catch (e) { res(false); }
      });
      return readyP;
    };
    eng.ready();

    eng.play = function (opts) {
      opts = opts || {};
      var song = eng.song;
      if (!song || !IG.Song) return;
      var was = eng.isPlaying;
      if (was) eng.stop();
      if (ctx.state === 'suspended' && ctx.resume) ctx.resume();
      var mode = opts.mode === 'scene' || opts.mode === 'clip' ? opts.mode : 'song';
      gen++;
      S = { mode: mode, cur: 0, curTime: ctx.currentTime + (was ? 0.13 : 0.08), loop: null, slots: {}, pending: [], hist: [], tick: 0, bpm: 120, scene: null };
      if (mode === 'song') {
        S.cur = Math.max(0, num(opts.from, pos));
        if (opts.loop !== undefined) eng.loop = normLoop(opts.loop);
        S.loop = eng.loop;
        S.bpm = num(IG.Song.bpmAt(song, S.cur), 120);
      } else if (mode === 'scene') {
        var sid = opts.scene || ((song.scenes || [])[0] || {}).id;
        S.scene = sid || null; S.slots = slotsFromScene(song, sid, 0);
        if (opts.slots && typeof opts.slots === 'object') for (var sk in opts.slots) { if (opts.slots[sk]) S.slots[sk] = { pool: opts.slots[sk], start: 0 }; else delete S.slots[sk]; }
        S.bpm = Math.max(20, num(IG.Song.bpmAt(song, 0), 120));
      } else {
        var trk = IG.Song.track ? IG.Song.track(song, opts.track) : null, at = 0;
        if (trk && Array.isArray(trk.clips)) trk.clips.forEach(function (c) { if (c && c.pool === opts.pool && !at) at = num(c.start, 0); });
        if (opts.track != null && opts.pool) S.slots[opts.track] = { pool: opts.pool, start: 0 };
        S.clip = { track: opts.track, pool: opts.pool };
        S.bpm = Math.max(20, num(IG.Song.bpmAt(song, at), 120));
      }
      pushHist(S);
      eng.isPlaying = true;
      g.bedOn = true;
      mixGraph(g, song, false, null, mode === 'song' ? S.cur : null, true);
      startTimers();
    };
    eng.stop = function () {
      if (S && S.mode === 'song') pos = eng.getPosition().t;
      gen++;
      clearTimers();
      S = null;
      eng.isPlaying = false;
      g.bedOn = false;
      killVoices();
      if (eng.song) mixGraph(g, eng.song, false, null, pos, false);
    };
    eng.seek = function (t) {
      t = Math.max(0, num(t, 0));
      pos = t;
      if (S && eng.isPlaying && S.mode === 'song') {
        killVoices();
        S.cur = t; S.curTime = ctx.currentTime + 0.05; S.ended = false; S.hist = []; pushHist(S);
        if (!timer) startTimers();
      } else if (eng.song) mixGraph(g, eng.song, false, null, t, false);
    };
    eng.setLoop = function (loop) { eng.loop = normLoop(loop); if (S) S.loop = eng.loop; };

    function quantAt(q) { return Math.ceil((S.cur + 1e-6) / q) * q; }
    eng.launchScene = function (id, opts) {
      if (!eng.song) return;
      var q = Math.max(1, num(opts && opts.quantizeBars, 1)) * 16;
      if (!S || !eng.isPlaying) { eng.play({ mode: 'scene', scene: id }); return; }
      S.pending.push({ at: quantAt(q), scene: id });
      S.pending.sort(function (a, b) { return a.at - b.at; });
    };
    eng.launchSlot = function (trackId, poolId, opts) {
      if (!eng.song) return;
      var q = Math.max(1, num(opts && opts.quantizeBars, 1)) * 16;
      if (!S || !eng.isPlaying) {
        var sl = {}; sl[trackId] = poolId || null;
        eng.play({ mode: 'scene', scene: null, slots: sl });
        return;
      }
      S.pending.push({ at: quantAt(q), track: trackId, pool: poolId || null });
      S.pending.sort(function (a, b) { return a.at - b.at; });
    };

    eng.getPosition = function () {
      var t = pos, mode = null, scene = null;
      if (S && S.hist.length && eng.song) {
        var now = ctx.currentTime, a = S.hist[0];
        for (var i = 0; i < S.hist.length; i++) if (S.hist[i].time <= now) a = S.hist[i];
        mode = a.mode; scene = a.scene;
        var dtS = Math.max(0, now - a.time);
        if (a.mode === 'song') t = IG.Song.secToStep(eng.song, IG.Song.stepToSec(eng.song, a.step) + dtS);
        else t = a.step + dtS * a.bpm / 15;
        if (S.mode === 'clip' && S.clip) {
          var pl = eng.song.pool && eng.song.pool[S.clip.pool], L = pl ? num(pl.len, 0) : 0;
          if (L > 0) t = t % L;
        }
      }
      t = num(t, 0);
      var o = { playing: !!eng.isPlaying, mode: mode || (S ? S.mode : null), t: t, bar: Math.floor(t / 16) + 1, beat: Math.floor((t % 16) / 4) + 1 };
      if (scene) o.scene = scene;
      return o;
    };

    // Pegel (Analyser nur solange abgefragt)
    function meter(ch, node) {
      if (!ch.an) { ch.an = ctx.createAnalyser(); ch.an.fftSize = 256; ch.anBuf = new Float32Array(256); ch.anNode = node; node.connect(ch.an); }
      var b = ch.anBuf, pk = 0, s = 0;
      if (ch.an.getFloatTimeDomainData) ch.an.getFloatTimeDomainData(b);
      for (var i = 0; i < b.length; i++) { var x = b[i]; if (x < 0) x = -x; if (x > pk) pk = x; s += x * x; }
      return { peak: pk, rms: Math.sqrt(s / b.length) };
    }
    function detachMeters() {
      var all = channels().concat(g.gorder, [mMeter]);
      all.forEach(function (ch) { if (ch.an) { try { ch.anNode.disconnect(ch.an); } catch (e) { /* */ } ch.an = null; } });
    }
    eng.getLevels = function () {
      g.levT = Date.now();
      if (!levTimer) levTimer = setInterval(function () {
        if (Date.now() - g.levT > 2000) { detachMeters(); clearInterval(levTimer); levTimer = null; }
      }, 1000);
      var res = { master: meter(mMeter, g.safe), tracks: {}, groups: {} };
      g.order.forEach(function (tr) { res.tracks[tr.id] = meter(tr, tr.pan); });
      g.gorder.forEach(function (gc) { res.groups[gc.id] = meter(gc, gc.pan); });
      return res;
    };

    // Automationsbereich für die UI
    function fromSchema(p, prefix) {
      if (!p) return null;
      var lab = (prefix || '') + (p.label || p.id);
      if (p.type === 'select') return { min: 0, max: Math.max(0, (p.options || []).length - 1), curve: 'lin', unit: '', label: lab, options: p.options };
      if (p.type === 'toggle') return { min: 0, max: 1, curve: 'lin', unit: '', label: lab };
      return { min: num(p.min, 0), max: num(p.max, 1), curve: p.curve === 'log' ? 'log' : 'lin', unit: p.unit || '', label: lab };
    }
    eng.autoRange = function (owner, target) {
      if (!owner || typeof target !== 'string') return null;
      var isMaster = !!(eng.song && owner === eng.song.master);
      if (isMaster && MASTER_DEF[target] !== undefined) return { min: 0, max: target === 'volume' ? 2 : 1, curve: 'lin', unit: target === 'volume' ? '' : '%', label: MASTER_LABEL[target] };
      if (target === 'volume') return { min: 0, max: 2, curve: 'lin', unit: '', label: 'Lautstärke' };
      if (target === 'pan') return { min: -1, max: 1, curve: 'lin', unit: '', label: 'Panorama' };
      if (target === 'send.hall') return { min: 0, max: 1, curve: 'lin', unit: '%', label: 'Hall-Send' };
      if (target === 'send.echo') return { min: 0, max: 1, curve: 'lin', unit: '%', label: 'Echo-Send' };
      if (target.indexOf('param:') === 0) {
        if (!owner.device && (owner.role || owner.kind || owner.instrument)) devTrack(owner);
        return fromSchema(devSchema(owner.device, target.slice(6)));
      }
      if (target.indexOf('fx:') === 0) {
        var parts = target.split(':'), fe = owner.fx && owner.fx[Number(parts[1])];
        if (!fe) return null;
        var T = IG.FX && IG.FX.TYPES && IG.FX.TYPES[fe.type];
        return fromSchema(fxSchema(fe.type, parts.slice(2).join(':')), T ? T.label + ': ' : '');
      }
      return null;
    };

    // ---------- Live-Spiel ----------
    function chanFor(trackId) {
      if (ctx.state === 'suspended' && ctx.resume) ctx.resume();
      if (!eng.song) return null;
      if (!g.tracks[trackId]) { try { mixGraph(g, eng.song, false, null, curStep(), true); } catch (e) { /* */ } }
      return g.tracks[trackId] || null;
    }
    function rowOf(x) { return DRUM_ROWS.indexOf(x) >= 0 ? x : DRUM_ROWS[((Math.round(num(x, 0)) % 6) + 6) % 6]; }
    function stepSec() { return eng.song && IG.Song ? 15 / Math.max(20, num(IG.Song.bpmAt(eng.song, curStep()), 120)) : 0.125; }

    eng.noteOn = function (trackId, note, vel) {
      try {
        var tr = chanFor(trackId);
        if (!tr) return;
        var trk = devTrack(tr.track), t = ctx.currentTime + 0.003;
        vel = clamp(num(vel, 0.9), 0.01, 1);
        if (tr.drumKind) {
          var row = rowOf(note);
          if (tr.pm && tr.pmModel === 'kit') tr.pm.noteOn(t, 'd' + (++g.nid), DRUM_ROWS.indexOf(row), vel, undefined, 0.6);
          else playDrum(g, tr, trk, row, vel, t, null);
          return;
        }
        var key = String(note);
        if (tr.held[key]) { tr.held[key].release(t); delete tr.held[key]; }
        var isVox = trk.device === 'vox';
        var v = playEvent(g, tr, trk, tr.role, note, vel, t, isVox ? 8 * stepSec() : HOLD, isVox ? 8 : 64, !isVox, undefined);
        if (v) tr.held[key] = v;
      } catch (e) { console.error(e); }
    };
    eng.noteOff = function (trackId, note) {
      try {
        var tr = g.tracks[trackId];
        if (!tr) return;
        var key = String(note), v = tr.held[key];
        if (!v) return;
        delete tr.held[key];
        if (devTrack(tr.track).device === 'vox') return;      // Phrase läuft zu Ende
        var now = ctx.currentTime;
        v.release(now);
        var ll = g.lastLead[tr.key];
        if (ll && Math.abs(ll.f - mtof(num(note, 60))) < 0.01) ll.end = now;
      } catch (e) { console.error(e); }
    };
    eng.allNotesOff = function () {
      var now = ctx.currentTime;
      channels().forEach(function (tr) {
        Object.keys(tr.held).forEach(function (k) { try { tr.held[k].release(now, 0.05); } catch (e) { /* */ } });
        tr.held = {};
        if (tr.pm) { try { tr.pm.allOff(now); } catch (e) { /* */ } }
      });
    };
    eng.setExpression = function (trackId, expr) {
      if (!expr || typeof expr !== 'object') return;
      var cur = g.expr[trackId] || {};
      ['pressure', 'vibrato', 'bright', 'position'].forEach(function (k) { if (typeof expr[k] === 'number' && isFinite(expr[k])) cur[k] = clamp(expr[k], 0, 1); });
      g.expr[trackId] = cur;
      [g.tracks[trackId], g.ptracks[trackId]].forEach(function (tr) {
        if (tr && tr.pm && tr.pm.setExpression) { try { tr.pm.setExpression(cur, ctx.currentTime); } catch (e) { /* */ } }
      });
    };
    eng.preview = function (trackId, noteOrRow, vel) {
      try {
        var main = chanFor(trackId);
        if (!main) return;
        var track = main.track, pt = g.ptracks[trackId];
        if (!pt) { pt = g.ptracks[trackId] = makeTrack(g, track, 'pv:' + trackId, true); setDest(g, pt, g.gDry, true); }
        pt.track = track;
        pt.level = clamp(num(track.volume, 0.8), 0.05, 1);
        chanMix(g, pt, track, true, false, null, null, true, true);
        var trk = devTrack(track), t = ctx.currentTime + 0.03, sd = stepSec();
        vel = clamp(num(vel, 0.9), 0, 1) || 0.9;
        if (pt.drumKind) {
          var row = rowOf(noteOrRow);
          if (pt.pm && pt.pmModel === 'kit') pt.pm.noteOn(t, 'd' + (++g.nid), DRUM_ROWS.indexOf(row), vel, undefined, 0.6);
          else playDrum(g, pt, trk, row, vel, t, null);
        } else {
          var len = trk.device === 'vox' ? 8 : (pt.role === 'pad' ? Math.max(4, Math.round(0.8 / sd)) : 2);
          playEvent(g, pt, trk, pt.role, noteOrRow, vel, t, len * sd, len, false, undefined);
        }
      } catch (e) { console.error(e); }
    };

    return eng;
  }

  // ---------- Offline-Render (identische Fensterverarbeitung, deterministisch) ----------
  function renderOffline(song, onProgress) {
    return new Promise(function (resolve, reject) {
      var OAC = window.OfflineAudioContext || window.webkitOfflineAudioContext;
      if (!OAC) { reject(new Error('OfflineAudioContext nicht verfügbar')); return; }
      var s = toV2(song);
      if (!s || !IG.Song) { reject(new Error('Song nicht lesbar (IG.Song fehlt oder Daten unbrauchbar)')); return; }
      var sr = 44100, total = songDuration(s) + 2, frames = Math.max(1, Math.ceil(total * sr));
      var octx;
      try { octx = new OAC(2, frames, sr); } catch (e) { reject(e); return; }
      var g = buildGraph(octx);
      g.rand = seeded((s.seed != null ? s.seed : 'x') + '|' + (s.title || ''));
      g.bedOn = true;
      var prog = function (p) { if (onProgress) { try { onProgress(clamp(p, 0, 1)); } catch (e) { /* */ } } };

      function go() {
        var S = { mode: 'song', cur: 0, curTime: 0.01, loop: null, slots: {}, pending: [], hist: [], tick: 0, bpm: 120, scene: null };
        try { mixGraph(g, s, true, 0, 0, true); } catch (e) { reject(e); return; }
        var runUntil = function (tStop) {
          while (!S.ended && S.curTime < tStop - 1e-6) {
            S.tick++;
            processWindow(g, s, S, Math.min(S.curTime + OFF_WIN, tStop), S.tick % 3 === 1);
          }
        };
        var CH = 2, M = 0.15;
        var useSuspend = typeof octx.suspend === 'function' && total > CH * 1.5;
        prog(0);
        try {
          if (useSuspend) {
            runUntil(CH + M);
            var hook = function (k) {
              var at = k * CH;
              if (at >= total - 0.1) { runUntil(Infinity); return; }
              octx.suspend(at).then(function () {
                try { runUntil((k + 1) * CH + M); } catch (e) { console.error(e); }
                prog(at / total);
                hook(k + 1);
                octx.resume();
              }, function () { runUntil(Infinity); });
            };
            hook(1);
          } else runUntil(Infinity);
        } catch (e) { reject(e); return; }
        var done = function (buf) { prog(1); resolve(buf); };
        try {
          var p = octx.startRendering();
          if (p && typeof p.then === 'function') p.then(done, reject);
          else octx.oncomplete = function (e) { done(e.renderedBuffer); };
        } catch (e) { reject(e); }
      }

      var pmWanted = false;
      try {
        pmWanted = !!(IG.PM && typeof IG.PM.supported === 'function' && IG.PM.supported(octx) && typeof IG.PM.load === 'function');
      } catch (e) { pmWanted = false; }
      if (pmWanted) {
        var p0;
        try { p0 = Promise.resolve(IG.PM.load(octx)); } catch (e) { p0 = Promise.reject(e); }
        p0.then(function () { g.pmReady = true; go(); }, function () { g.pmReady = false; go(); });
      } else go();
    });
  }

  IG.Engine = {
    INSTRUMENTS: INSTRUMENTS,
    DRUM_ROWS: DRUM_ROWS,
    MAX_VOICES: MAX_VOICES,
    MASTER_TARGETS: Object.keys(MASTER_DEF),
    create: create,
    renderOffline: renderOffline,
    songDuration: songDuration
  };
})(window.IG);
