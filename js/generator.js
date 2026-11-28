window.IG = window.IG || {};
(function (IG) {
  'use strict';

  // ---------- Konstanten ----------
  var STEPS = 32;
  var TRACK_IDS = ['drums', 'bass', 'riff', 'lead', 'pad', 'vox'];
  var TRACK_NAMES = { drums: 'Drums', bass: 'Bass', riff: 'Riff', lead: 'Lead', pad: 'Pad', vox: 'Vox' };
  var DRUM_ROWS = ['kick', 'snare', 'hat', 'ohat', 'tom', 'perc'];
  var RANGE = { bass: [28, 55], riff: [40, 67], lead: [60, 88], pad: [48, 76] };
  var FALLBACK_SCALES = {
    minor: [0, 2, 3, 5, 7, 8, 10], phrygian: [0, 1, 3, 5, 7, 8, 10], dorian: [0, 2, 3, 5, 7, 9, 10],
    harmonicMinor: [0, 2, 3, 5, 7, 8, 11], minorPent: [0, 3, 5, 7, 10], blues: [0, 3, 5, 6, 7, 10],
    locrian: [0, 1, 3, 5, 6, 8, 10]
  };

  var STYLES = {
    march: { label: 'Industrial Metal March', bpm: [108, 128] },
    techno: { label: 'Industrial Techno / EBM', bpm: [126, 140] },
    funk: { label: 'Funk / Hip-Hop Groove', bpm: [90, 108] },
    ambient: { label: 'Dark Ambient', bpm: [70, 96] }
  };

  // Stil-Konfiguration (Instrumente, Mix, Aufbau-Reihenfolge, Skalen, Akkordfolgen als Halbtonabstände)
  var CFG = {
    march: {
      inst: { drums: 'industrial', bass: 'synthbass', riff: 'guitar', lead: 'sawlead', pad: 'choir', vox: 'robot' },
      vol: { drums: 0.9, bass: 0.78, riff: 0.72, lead: 0.55, pad: 0.45, vox: 0.65 },
      master: { drive: 0.45, reverb: 0.25 },
      order: ['drums', 'pad', 'bass', 'riff', 'lead'],
      outro: ['pad', 'drums', 'bass', 'riff', 'lead'],
      brk: ['pad', 'lead'],
      voxProb: 1,
      scales: { light: ['minor', 'harmonicMinor', 'phrygian', 'minor'], dark: ['phrygian', 'locrian', 'harmonicMinor', 'phrygian'] },
      prog: [[0, 0, 8, 10], [0, 0, 8, 8], [0, 10, 8, 10], [0, 0, 3, 10], [0, 8, 0, 10]],
      progDark: [[0, 0, 1, 1], [0, 1, 0, 6], [0, 8, 1, 0], [0, 0, 6, 1], [0, 0, 8, 1]],
      swing: [0, 0]
    },
    techno: {
      inst: { drums: 'techno', bass: 'ebmbass', riff: 'stab', lead: 'squarelead', pad: 'darkpad', vox: 'robot' },
      vol: { drums: 0.92, bass: 0.8, riff: 0.6, lead: 0.5, pad: 0.42, vox: 0.6 },
      master: { drive: 0.3, reverb: 0.22 },
      order: ['drums', 'bass', 'riff', 'pad', 'lead'],
      outro: ['drums', 'pad', 'bass', 'riff', 'lead'],
      brk: ['pad', 'lead', 'riff'],
      voxProb: 0.6,
      scales: { light: ['minor', 'phrygian', 'dorian', 'minor'], dark: ['phrygian', 'locrian', 'harmonicMinor', 'phrygian'] },
      prog: [[0, 0, 0, 8], [0, 0, 10, 8], [0, 0, 3, 3], [0, 8, 0, 10], [0, 0, 5, 5]],
      progDark: [[0, 1, 0, 1], [0, 0, 1, 1], [0, 6, 0, 1], [0, 0, 8, 1]],
      swing: [0, 0.06]
    },
    funk: {
      inst: { drums: 'break', bass: 'slapbass', riff: 'clav', lead: 'orchhit', pad: 'strings', vox: 'robot' },
      vol: { drums: 0.88, bass: 0.82, riff: 0.55, lead: 0.5, pad: 0.4, vox: 0.6 },
      master: { drive: 0.18, reverb: 0.16 },
      order: ['drums', 'bass', 'riff', 'pad', 'lead'],
      outro: ['drums', 'bass', 'pad', 'riff', 'lead'],
      brk: ['bass', 'pad', 'lead'],
      voxProb: 0.7,
      scales: { light: ['dorian', 'minorPent', 'blues', 'dorian'], dark: ['minor', 'blues', 'minorPent', 'phrygian'] },
      prog: [[0, 0, 5, 5], [0, 0, 10, 10], [0, 5, 0, 5], [0, 3, 5, 3], [0, 10, 5, 0]],
      progDark: [[0, 0, 8, 10], [0, 0, 1, 1], [0, 8, 0, 8]],
      swing: [0.15, 0.3]
    },
    ambient: {
      inst: { drums: 'ambient', bass: 'subbass', riff: 'drone', lead: 'bell', pad: 'darkpad', vox: 'robot' },
      vol: { drums: 0.6, bass: 0.75, riff: 0.55, lead: 0.5, pad: 0.6, vox: 0.4 },
      master: { drive: 0.1, reverb: 0.6 },
      order: ['pad', 'riff', 'bass', 'lead', 'drums'],
      outro: ['riff', 'pad', 'bass', 'lead', 'drums'],
      brk: ['pad', 'riff', 'lead'],
      voxProb: 0,
      scales: { light: ['minor', 'dorian', 'harmonicMinor', 'minor'], dark: ['phrygian', 'locrian', 'harmonicMinor', 'phrygian'] },
      prog: [[0, 0, 8, 8], [0, 0, 3, 3], [0, 0, 10, 10], [0, 0, 5, 5]],
      progDark: [[0, 0, 1, 1], [0, 0, 6, 6], [0, 0, 8, 1]],
      swing: [0, 0]
    }
  };

  var ROLE_MOD = { INTRO: -0.25, A: 0, B: 0.1, BREAK: -0.4, PEAK: 0.25, OUTRO: -0.3 };
  var PATTERN_IDS = ['INTRO', 'INTRO_FILL', 'A', 'A_FILL', 'B', 'B_FILL', 'BREAK', 'PEAK', 'PEAK_FILL', 'OUTRO'];

  // ---------- Hilfen ----------
  function scales() { return (IG.Music && IG.Music.SCALES) || FALLBACK_SCALES; }
  function scaleArr(name) { var s = scales(); return s[name] || FALLBACK_SCALES[name] || FALLBACK_SCALES.minor; }
  function degreeMidi(root, sc, deg) { var n = sc.length, o = Math.floor(deg / n); return root + sc[deg - o * n] + 12 * o; }
  function clamp(x, a, b) { return x < a ? a : (x > b ? b : x); }
  function num(x, d) { x = +x; return isFinite(x) ? x : d; }
  function vel(x) { return Math.round(clamp(x, 0.05, 1) * 100) / 100; }
  function fit(n, lo, hi) { while (n > hi) n -= 12; while (n < lo) n += 12; return n; }
  function fitR(n, rng) { return fit(n, rng[0], rng[1]); }
  function zeros() { var a = []; for (var i = 0; i < STEPS; i++) a.push(0); return a; }
  function emptyDrums() { var d = {}; DRUM_ROWS.forEach(function (k) { d[k] = zeros(); }); return d; }
  function ev(step, len, note, v) {
    step = clamp(Math.round(step), 0, STEPS - 1);
    len = clamp(Math.round(len), 1, STEPS - step);
    return { step: step, len: len, note: note, vel: vel(v) };
  }
  function hit(row, s, v) { if (s >= 0 && s < STEPS && v > row[s]) row[s] = vel(v); }
  function jit(r, a) { return (r() - 0.5) * 2 * a; }
  function bassOff(off) { return off >= 7 ? off - 12 : off; }
  function inScale(sc, semi) { return sc.indexOf(((semi % 12) + 12) % 12) >= 0; }
  // Onsets in Folge-Längen umrechnen
  function setLens(list, maxLen) {
    list.sort(function (a, b) { return a.step - b.step; });
    for (var i = 0; i < list.length; i++) {
      var next = STEPS;
      for (var j = i + 1; j < list.length; j++) if (list[j].step > list[i].step) { next = list[j].step; break; }
      list[i].len = clamp(Math.min(maxLen, next - list[i].step), 1, STEPS - list[i].step);
    }
    return list;
  }

  // Akkord als Halbtonabstände zum Grundton (Skalen-Dreiklang, sonst Dur-/Quintklang)
  function chordIntervals(ctx, off) {
    var sc = ctx.sc, o = ((off % 12) + 12) % 12, idx = sc.indexOf(o);
    if (ctx.power) return [o, o + 7, o + 12];
    if (idx >= 0 && sc.length === 7) {
      var t = [];
      [0, 2, 4].forEach(function (k) { var j = idx + k; t.push(sc[j % 7] + 12 * Math.floor(j / 7)); });
      return t;
    }
    if (idx >= 0) { // Pentatonik/Blues
      var third = inScale(sc, o + 3) ? 3 : (inScale(sc, o + 4) ? 4 : 3);
      return [o, o + third, o + 7];
    }
    if (o === 6) return [o, o + 6, o + 12]; // Tritonus-Klang
    return [o, o + 4, o + 7];               // leiterfremd: Dur (bII, bVI ...)
  }
  function voicePad(ctx, off) {
    var t = chordIntervals(ctx, off), root = ctx.root;
    var base = root + t[0];
    while (base < 50) base += 12;
    while (base > 61) base -= 12;
    var shift = base - (root + t[0]);
    var notes = t.map(function (x) { return fitR(root + x + shift, RANGE.pad); });
    if (ctx.dens > 0.6 && (ctx.style === 'march' || ctx.style === 'ambient') && base + 12 <= 76) notes.push(base + 12);
    var uniq = [];
    notes.forEach(function (n) { if (uniq.indexOf(n) < 0) uniq.push(n); });
    return uniq.sort(function (a, b) { return a - b; });
  }

  // ---------- Titel ----------
  var ADJ = ['kalt', 'rostig', 'schwer', 'grau', 'roh', 'stumm', 'heiß', 'hohl', 'starr', 'blank', 'tief', 'fern',
    'bleich', 'eisig', 'statisch', 'magnetisch', 'neblig', 'nächtlich', 'verzinkt', 'geerdet'];
  var NOUN = [['Reaktor', 'm'], ['Hammer', 'm'], ['Kolben', 'm'], ['Sturm', 'm'], ['Nebel', 'm'], ['Motor', 'm'],
    ['Schacht', 'm'], ['Puls', 'm'], ['Frost', 'm'], ['Donner', 'm'], ['Kran', 'm'], ['Hochofen', 'm'],
    ['Getriebe', 'n'], ['Signal', 'n'], ['Gewitter', 'n'], ['Ventil', 'n'], ['Gitter', 'n'], ['Werk', 'n'],
    ['Relais', 'n'], ['Kabel', 'n'], ['Raster', 'n'], ['Echo', 'n'], ['Fräse', 'f'], ['Presse', 'f'],
    ['Turbine', 'f'], ['Spule', 'f'], ['Schmiede', 'f'], ['Halle', 'f'], ['Welle', 'f'], ['Zange', 'f'],
    ['Walze', 'f'], ['Kette', 'f'], ['Leitung', 'f'], ['Sirene', 'f'], ['Glut', 'f'], ['Anlage', 'f']];
  var PREFIX = ['Eisen', 'Stahl', 'Blei', 'Kupfer', 'Chrom', 'Nebel', 'Frost', 'Funken', 'Strom', 'Rost', 'Asche', 'Schlacke'];
  function makeTitle(r) {
    var n = r.pick(NOUN);
    if (r.chance(0.4)) {
      var p = r.pick(PREFIX);
      if (p === n[0]) p = 'Eisen';
      return p + ' ' + n[0];
    }
    var a = r.pick(ADJ), end = { m: 'er', f: 'e', n: 'es' }[n[1]];
    return a.charAt(0).toUpperCase() + a.slice(1) + end + ' ' + n[0];
  }

  // ---------- Motiv ----------
  var MOTIF_W = {
    march: [6, 1, 1, 4, 1, 1, 4, 1, 2, 1, 3, 1, 4, 1, 2, 2],
    techno: [5, 1, 3, 2, 1, 1, 4, 2, 2, 1, 4, 1, 1, 2, 4, 1],
    funk: [5, 1, 2, 4, 1, 2, 3, 4, 2, 1, 4, 1, 2, 3, 3, 2],
    ambient: [6, 0, 1, 0, 2, 0, 1, 0, 4, 0, 1, 0, 2, 0, 1, 0]
  };
  function makeMotif(r, style, intensity) {
    var w = MOTIF_W[style] || MOTIF_W.march;
    var n = style === 'ambient' ? r.int(2, 4) : r.int(3, 5) + (intensity > 0.65 ? 1 : 0) + (r.chance(0.3) ? 1 : 0);
    var on = [0], guard = 0;
    while (on.length < n && guard++ < 200) {
      var tot = 0, i, x;
      for (i = 0; i < 16; i++) if (on.indexOf(i) < 0) tot += w[i];
      x = r() * tot;
      for (i = 0; i < 16; i++) {
        if (on.indexOf(i) >= 0) continue;
        x -= w[i];
        if (x <= 0) { on.push(i); break; }
      }
    }
    on.sort(function (a, b) { return a - b; });
    var len = [], deg = [], v = [];
    var d = r.pick([0, 0, 2, 4]);
    for (var k = 0; k < on.length; k++) {
      var gap = (k + 1 < on.length ? on[k + 1] : 16) - on[k];
      var l = style === 'ambient' ? gap : Math.min(4, (r.chance(0.3) && gap > 1) ? gap - 1 : gap);
      len.push(Math.max(1, l));
      if (k > 0) d = clamp(d + r.pick([-2, -1, -1, 1, 1, 2, 2, 3, -3, 4]), -3, 8);
      deg.push(d);
      v.push(on[k] % 4 === 0 ? 1 : 0.8 + jit(r, 0.06));
    }
    return { on: on, len: len, deg: deg, vel: v };
  }
  function copyM(m) { return { on: m.on.slice(), len: m.len.slice(), deg: m.deg.slice(), vel: m.vel.slice() }; }
  function withEnd(m, endDeg) {
    var c = copyM(m), n = c.deg.length;
    c.deg[n - 1] = endDeg;
    if (n > 2 && Math.abs(c.deg[n - 2] - endDeg) > 3) c.deg[n - 2] = endDeg + (c.deg[n - 2] > endDeg ? 2 : -1);
    return c;
  }
  // Verkürzung: erste Hälfte, dann eine Stufe höher sequenziert
  function trunc(m, step2) {
    var c = { on: [], len: [], deg: [], vel: [] }, i;
    for (i = 0; i < m.on.length; i++) if (m.on[i] < 8) { c.on.push(m.on[i]); c.len.push(Math.min(m.len[i], 8 - m.on[i])); c.deg.push(m.deg[i]); c.vel.push(m.vel[i]); }
    if (!c.on.length) { c.on.push(0); c.len.push(4); c.deg.push(m.deg[0]); c.vel.push(1); }
    var k = c.on.length;
    for (i = 0; i < k; i++) { c.on.push(c.on[i] + 8); c.len.push(c.len[i]); c.deg.push(c.deg[i] + (step2 || 1)); c.vel.push(c.vel[i] * 0.92); }
    return c;
  }
  function motifBar(m, bar, shift, vmul) {
    var out = [];
    for (var i = 0; i < m.on.length; i++) out.push({ step: bar * 16 + m.on[i], len: m.len[i], deg: m.deg[i] + shift, v: m.vel[i] * (vmul || 1) });
    return out;
  }
  function augment(m, shift, vmul) {
    var out = [];
    for (var i = 0; i < m.on.length; i++) out.push({ step: m.on[i] * 2, len: m.len[i] * 2, deg: m.deg[i] + shift, v: m.vel[i] * (vmul || 1) });
    return out;
  }

  // ---------- Kontext pro Pattern ----------
  function roleOf(pid) {
    pid = String(pid);
    var base = pid.replace(/_FILL$/, ''), fill = base !== pid;
    if (!ROLE_MOD.hasOwnProperty(base)) base = /^B/i.test(base) ? 'B' : 'A';
    return { base: base, fill: fill };
  }
  function songHarmony(key, cfg, darkness, sc) {
    var r = IG.rng(key + '|harm');
    var A = (r() < darkness * 0.8 ? r.pick(cfg.progDark) : r.pick(cfg.prog)).slice();
    var pool = cfg.prog.concat(darkness > 0.45 ? cfg.progDark : []);
    var B = r.pick(pool).slice(), g = 0;
    while (B.join() === A.join() && g++ < 10) B = r.pick(pool).slice();
    if (B[0] === 0 && r.chance(0.5)) B = [B[2], B[2], B[0], B[3]]; // B beginnt auf anderer Stufe
    var others = A.concat(B).filter(function (x) { return x !== 0; });
    var x = others.length ? r.pick(others) : 8;
    var shiftPool = [2, 3, -2, 4];
    return {
      INTRO: r.chance(0.5) ? [0, 0, 0, 0] : [0, 0, x, x],
      A: A, B: B,
      PEAK: r.chance(0.7) ? A.slice() : B.slice(),
      BREAK: [x, x, 0, 0],
      OUTRO: r.chance(0.5) ? [0, 0, 0, 0] : [x, x, 0, 0],
      leadShift: sc.length === 7 ? r.pick(shiftPool) : r.pick([1, 2, -1]),
      feel: r.int(0, 2)
    };
  }
  function makeContext(song, pid) {
    var style = CFG[song.style] ? song.style : 'march';
    var cfg = CFG[style];
    var gen = song.gen || {};
    var intensity = clamp(num(gen.intensity, 0.6), 0, 1), darkness = clamp(num(gen.darkness, 0.6), 0, 1);
    var scaleName = scales()[song.scale] ? song.scale : 'minor';
    var sc = scaleArr(scaleName);
    var root = Math.round(num(song.root, 38));
    var ro = roleOf(pid);
    var key = String(song.seed) + '|' + style;
    var harm = songHarmony(key, cfg, darkness, sc);
    var inst = {};
    TRACK_IDS.forEach(function (t) { inst[t] = cfg.inst[t]; });
    (song.tracks || []).forEach(function (t) { if (t && t.id && t.instrument) inst[t.id] = t.instrument; });
    var ctx = {
      song: song, style: style, cfg: cfg, key: key, intensity: intensity, darkness: darkness,
      scaleName: scaleName, sc: sc, root: root, role: ro.base, fill: ro.fill,
      dens: clamp(intensity + ROLE_MOD[ro.base], 0, 1),
      chords: harm[ro.base], harm: harm, feel: harm.feel, inst: inst,
      power: (style === 'march' || style === 'techno') && darkness > 0.78,
      motif: makeMotif(IG.rng(key + '|motif'), style, intensity)
    };
    var fifth = sc.indexOf(7);
    ctx.qDeg = fifth >= 0 ? fifth : 1;
    ctx.leadBase = fit(root, style === 'ambient' ? 67 : 60, style === 'ambient' ? 78 : 71);
    ctx.line = makeLine(ctx, IG.rng(key + '|line|' + ro.base));
    return ctx;
  }
  function chordAt(ctx, s) { return ctx.chords[(s >> 3) & 3]; }
  function motifOnsetSet(ctx) {
    var a = []; for (var s = 0; s < STEPS; s++) a.push(ctx.motif.on.indexOf(s % 16) >= 0); return a;
  }

  // Gemeinsames Rhythmus-/Tonhöhen-Gerüst für Bass + Riff (Verzahnung)
  function makeLine(ctx, r) {
    var line = [], s, i, bar, acc = motifOnsetSet(ctx), dens = ctx.dens, d = ctx.darkness;
    for (s = 0; s < STEPS; s++) line.push({ on: false, acc: false, off: bassOff(chordAt(ctx, s)), oct: false, pop: false });
    if (ctx.style === 'march') {
      for (s = 0; s < STEPS; s++) { line[s].on = true; line[s].acc = acc[s]; }
      for (bar = 0; bar < 2; bar++) {
        var nRest = Math.round((1 - dens) * 3) + (r.chance(0.4) ? 1 : 0);
        for (i = 0; i < nRest; i++) {
          var p = bar * 16 + r.int(1, 15);
          if (!line[p].acc) line[p].on = false;
        }
        if (r.chance(0.3 + 0.6 * d)) { // chromatischer/phrygischer Nachbar am Taktende
          var q = bar * 16 + r.pick([13, 14, 15]);
          line[q].on = true; line[q].acc = true;
          line[q].off = line[q].off + (d > 0.5 ? r.pick([1, 1, 6]) : r.pick([1, -2, 3]));
        }
      }
    } else if (ctx.style === 'techno') {
      var octPos = r.pick([[2], [3], [1, 3], [2, 3], [3]]);
      for (s = 0; s < STEPS; s++) {
        i = s % 4;
        line[s].on = i !== 0 || dens > 0.85;
        line[s].oct = octPos.indexOf(i) >= 0;
        line[s].acc = acc[s];
      }
      if (d > 0.5 && r.chance(d)) { line[30].off += 1; line[31].off += 1; }
    } else if (ctx.style === 'funk') {
      var T = [[0, 3, 6, 7, 10, 12, 14], [0, 2, 5, 8, 10, 11, 14], [0, 3, 5, 8, 11, 13, 14], [0, 6, 7, 10, 12, 15], [0, 3, 7, 10, 13]];
      var tpl = r.pick(T);
      var ivs = [7, -2, 3, 5, 10].filter(function (x) { return inScale(ctx.sc, x); });
      if (inScale(ctx.sc, 6)) ivs.push(6);
      if (!ivs.length) ivs = [7];
      for (bar = 0; bar < 2; bar++) {
        var t = tpl.slice();
        if (bar === 1) {
          if (r.chance(0.5)) t.splice(r.int(1, t.length - 1), 1);
          if (r.chance(0.5) && t.indexOf(15) < 0) t.push(15);
        }
        var pops = 0;
        t.forEach(function (o) {
          var c = line[bar * 16 + o];
          c.on = true; c.acc = o === 0 || acc[bar * 16 + o];
          if (o !== 0 && o % 2 === 0 && pops < 2 && r.chance(0.45)) { c.pop = true; pops++; }
          else if (o !== 0 && r.chance(0.55)) c.off = c.off + r.pick(ivs);
        });
      }
    } else { // ambient: Liegetöne bei Akkordwechsel
      for (s = 0; s < STEPS; s += 8) if (s === 0 || chordAt(ctx, s) !== chordAt(ctx, s - 8)) { line[s].on = true; line[s].acc = true; }
    }
    return line;
  }

  // ---------- Spuren ----------
  function buildBass(ctx, r) {
    var out = [], line = ctx.line, root = ctx.root, s, c, dens = ctx.dens, role = ctx.role;
    if (role === 'BREAK' || (ctx.style === 'ambient')) {
      for (s = 0; s < STEPS; s++) {
        c = line[s];
        var isStart = ctx.style === 'ambient' ? c.on : (s % 16 === 0);
        if (!isStart) continue;
        var n = fitR(root + bassOff(chordAt(ctx, s)), ctx.style === 'ambient' ? [28, 45] : RANGE.bass);
        out.push(ev(s, 8, n, 0.7 + jit(r, 0.05)));
        if (ctx.style === 'ambient' && role === 'PEAK' && r.chance(0.5)) out.push(ev(s + 4, 4, n, 0.5));
      }
      return setLens(out, 32);
    }
    for (s = 0; s < STEPS; s++) {
      c = line[s];
      if (!c.on) continue;
      var note = fitR(root + c.off, RANGE.bass), v, play = false;
      if (ctx.style === 'march') {
        play = c.acc || (s % 2 === 0 && (dens > 0.3 || s % 4 === 0)) || (dens > 0.8 && r.chance(0.3));
        if (role === 'INTRO' || role === 'OUTRO') play = s % 4 === 0 || c.acc;
        v = c.acc ? 0.95 : (s % 4 === 0 ? 0.8 : 0.66);
        if (!c.acc && r.chance(0.08) && note - 12 >= RANGE.bass[0]) note -= 12;
      } else if (ctx.style === 'techno') {
        play = dens >= 0.3 || s % 4 === 2;
        if (c.oct) note = fitR(note + 12, RANGE.bass);
        v = (c.oct ? 0.88 : 0.7) + (c.acc ? 0.1 : 0);
      } else { // funk
        play = true;
        if (c.pop) note = fitR(fit(root + c.off, 28, 43) + 12, RANGE.bass);
        v = c.pop ? 1 : (c.acc ? 0.95 : 0.72);
      }
      if (!play) continue;
      out.push(ev(s, 1, note, v + jit(r, 0.04)));
    }
    var maxLen = ctx.style === 'techno' ? 1 : 2;
    setLens(out, maxLen);
    if (ctx.style === 'funk') {
      out.forEach(function (e) { if (r.chance(0.35)) e.len = 1; });
      if (dens > 0.55) { // Ghost-/Dead-Notes in Lücken
        for (s = 1; s < STEPS; s += 2) {
          if (!line[s].on && !line[s - 1].on && r.chance((dens - 0.4) * 0.5)) out.push(ev(s, 1, fitR(root + bassOff(chordAt(ctx, s)), RANGE.bass), 0.28));
        }
      }
    }
    return out.sort(function (a, b) { return a.step - b.step; });
  }

  function stabChord(ctx, s) {
    var t = chordIntervals(ctx, chordAt(ctx, s));
    return t.map(function (x) { return fit(ctx.root + x, 52, 67); });
  }

  function buildRiff(ctx, r) {
    var out = [], line = ctx.line, root = ctx.root, dens = ctx.dens, role = ctx.role, s, c, n;
    var acc = motifOnsetSet(ctx);
    if (ctx.style === 'march') {
      var sparse = role === 'INTRO' || role === 'OUTRO' || role === 'BREAK';
      var skip = -1;
      for (s = 0; s < STEPS; s++) {
        c = line[s];
        if (!c.on || s === skip) continue;
        n = fit(root + c.off + 12, 40, 55);
        if (c.acc) {
          var l = sparse ? 4 : (r.chance(0.5) ? 2 : 3);
          [n, n + 7, n + 12].forEach(function (x) { out.push(ev(s, l, x, 0.95 + jit(r, 0.04))); });
          if (r.chance(0.6)) skip = s + 1;
        } else if (!sparse) {
          if (dens < 0.35 && s % 2 === 1) continue;
          if (r.chance(0.06 * (1 - dens))) continue;
          out.push(ev(s, 1, n, 0.55 + (s % 4 === 0 ? 0.15 : 0) + jit(r, 0.06)));
        }
      }
    } else if (ctx.style === 'techno') {
      var count = [0, 0];
      for (s = 0; s < STEPS; s++) {
        var bar = s >> 4, extra = (s % 16 === 14) && dens > 0.6 && r.chance(0.5);
        if (!acc[s] && !extra) continue;
        if (dens < 0.3 && count[bar] >= 1) continue;
        count[bar]++;
        var l2 = role === 'BREAK' ? 3 : (r.chance(0.3) ? 2 : 1);
        var v = role === 'BREAK' ? 0.55 : (s % 4 === 0 ? 0.9 : 0.8);
        stabChord(ctx, s).forEach(function (x) { out.push(ev(s, l2, x, v + jit(r, 0.05))); });
      }
    } else if (ctx.style === 'funk') {
      var prob = 0.25 + dens * 0.45;
      for (s = 0; s < STEPS; s++) {
        var i = s % 4;
        var cand = !line[s].on && (i === 1 || i === 2 || i === 3);
        if (!cand || !r.chance(prob * (i === 2 ? 1.2 : 0.8))) continue;
        var t = chordIntervals(ctx, chordAt(ctx, s));
        var dy = r.chance(0.6) ? [t[1], t[2]] : [t[0] + 12, t[1] + 12];
        var vv = i === 2 ? 0.82 : 0.45;
        dy.forEach(function (x) { out.push(ev(s, 1, fit(root + x, 52, 67), vv + jit(r, 0.06))); });
      }
      // Verzahnung: Clav verdoppelt Bass-Akzent auf der Eins oktaviert
      if (role !== 'BREAK') out.push(ev(0, 1, fit(root + line[0].off + 12, 40, 55), 0.7));
    } else { // ambient: Drone
      var dn = fit(root + 12, 40, 55);
      out.push(ev(0, 32, dn, 0.6));
      if (ctx.darkness > 0.7 && r.chance(0.6)) out.push(ev(r.pick([0, 8, 16]), 16, fitR(dn + 1, RANGE.riff), 0.3));
      else if (r.chance(0.7)) out.push(ev(0, 32, fitR(dn + 7, RANGE.riff), 0.38));
    }
    return out.sort(function (a, b) { return a.step - b.step; });
  }

  function leadPhrase(ctx, m, r) {
    var ph, role = ctx.role, q = ctx.qDeg, n = ctx.sc.length;
    if (role === 'A') {
      ph = motifBar(withEnd(m, q), 0, 0);
      ph = ph.concat(r.chance(0.25) ? motifBar(m, 1, r.pick([1, 2, -1])) : motifBar(withEnd(m, 0), 1, 0));
    } else if (role === 'B') {
      var t = ctx.harm.leadShift;
      ph = motifBar(m, 0, t).concat(motifBar(withEnd(trunc(m, r.pick([1, 2])), -t), 1, t));
    } else if (role === 'PEAK') {
      var maxD = Math.max.apply(null, m.deg);
      var sh = degreeMidi(ctx.leadBase, ctx.sc, maxD + n) <= RANGE.lead[1] ? n : 2;
      ph = motifBar(withEnd(m, q), 0, sh).concat(motifBar(withEnd(m, 0), 1, sh));
      if (ctx.dens > 0.7) { // Durchgangsnoten
        var add = [];
        for (var i = 0; i + 1 < ph.length; i++) {
          var gap = ph[i + 1].step - ph[i].step;
          if (gap >= 3 && r.chance(0.6)) {
            ph[i].len = Math.min(ph[i].len, Math.floor(gap / 2));
            add.push({ step: ph[i].step + Math.floor(gap / 2), len: Math.ceil(gap / 2), deg: Math.round((ph[i].deg + ph[i + 1].deg) / 2) + (r.chance(0.5) ? 1 : 0), v: 0.7 });
          }
        }
        ph = ph.concat(add);
      }
    } else if (role === 'BREAK') {
      ph = augment(withEnd(m, q), 0, 0.75);
    } else if (role === 'INTRO') {
      ph = augment(trunc(m, 1), 0, 0.6);
    } else { // OUTRO
      ph = augment(withEnd(m, 0), 0, 0.65);
      if (ph.length) { var last = ph[ph.length - 1]; last.len = STEPS - last.step; }
    }
    return ph.filter(function (e) { return e.step >= 0 && e.step < STEPS; });
  }

  function buildLead(ctx, r) {
    var out = [], sc = ctx.sc, base = ctx.leadBase, role = ctx.role, inst = ctx.inst.lead;
    function midi(deg) { return fitR(degreeMidi(base, sc, deg), RANGE.lead); }
    if (ctx.style === 'techno' && role !== 'BREAK' && role !== 'OUTRO') {
      // Arpeggio über Akkordtöne; Reihenfolge aus Motivkontur, Akzente auf Motiv-Onsets
      var m = ctx.motif, shapes = [[0, 1, 2, 3], [0, 2, 1, 3], [3, 2, 1, 0], [0, 1, 2, 1], [0, 2, 3, 1], [1, 0, 2, 3]];
      var sum = 0; for (var k = 1; k < m.deg.length; k++) sum += (m.deg[k] - m.deg[k - 1] + 20);
      var shape = shapes[(sum + (role === 'B' ? 2 : 0) + r.int(0, 1)) % shapes.length];
      var rate = ctx.dens > 0.55 ? 1 : 2, acc = motifOnsetSet(ctx), idx = 0;
      var from = role === 'INTRO' ? 16 : 0;
      for (var s = from; s < STEPS; s += rate) {
        var t = chordIntervals(ctx, chordAt(ctx, s)), tones = [t[0], t[1], t[2], t[0] + 12];
        var lb = fit(ctx.root + t[0], 60, 71) - t[0];
        var note = fitR(lb + tones[shape[idx++ % 4]] + (role === 'PEAK' && s >= 16 ? 12 : 0), RANGE.lead);
        if (!acc[s] && r.chance(0.15 * (1 - ctx.dens))) continue;
        out.push(ev(s, rate, note, (acc[s] ? 0.92 : 0.55) + jit(r, 0.05)));
      }
      return out;
    }
    var ph = leadPhrase(ctx, ctx.motif, r);
    if (ctx.style === 'funk' || inst === 'orchhit') {
      // Stabs: nur betonte Motivnoten, kurz
      var perBar = [0, 0];
      ph.forEach(function (e) {
        var bar = e.step >> 4;
        if (perBar[bar] >= 3) return;
        if (e.step % 4 !== 0 && e.step % 16 !== 0 && !r.chance(0.35)) return;
        perBar[bar]++;
        out.push(ev(e.step, role === 'BREAK' || role === 'OUTRO' ? 4 : 2, midi(e.deg), Math.max(0.75, e.v)));
      });
      return out;
    }
    ph.forEach(function (e) {
      var len = ctx.style === 'ambient' ? Math.max(e.len, 4) : e.len;
      out.push(ev(e.step, len, midi(e.deg), e.v * (0.85 + 0.15 * ctx.dens) + jit(r, 0.04)));
    });
    return out.sort(function (a, b) { return a.step - b.step; });
  }

  function buildPad(ctx, r) {
    var out = [], ch = ctx.chords, i = 0;
    var v = (ctx.style === 'ambient' ? 0.62 : 0.48) + 0.2 * ctx.dens;
    while (i < 4) {
      var j = i;
      while (j + 1 < 4 && ch[j + 1] === ch[i]) j++;
      var start = i * 8, len = (j - i + 1) * 8, vv = v + jit(r, 0.05);
      voicePad(ctx, ch[i]).forEach(function (n) { out.push(ev(start, len, n, vv)); });
      i = j + 1;
    }
    return out;
  }

  function buildVox(ctx, r) {
    var role = ctx.role;
    if (ctx.style === 'ambient' || role === 'INTRO' || role === 'BREAK' || role === 'OUTRO') return [];
    if (ctx.style === 'march') {
      var o = [ev(0, 8, r.int(0, 5), 0.95)];
      if (r.chance(0.4)) o.push(ev(16, 6, r.int(0, 5), 0.85));
      return o;
    }
    if (ctx.style === 'techno') return [ev(r.pick([0, 16]), 6, r.int(0, 5), 0.85)];
    return [ev(r.pick([0, 12]), 4, r.int(0, 5), 0.9)];
  }

  // ---------- Drums ----------
  function drumsMarch(ctx, r, d) {
    var dens = ctx.dens, role = ctx.role;
    for (var s = 0; s < STEPS; s++) {
      var i = s % 16;
      if (i % 4 === 0) hit(d.kick, s, i === 0 ? 1 : 0.88);
      if (ctx.feel >= 1 && (i === 10 || (i === 3 && ctx.feel === 2))) hit(d.kick, s, 0.75);
      if (role !== 'INTRO' || dens > 0.3) {
        if (i === 4 || i === 12) hit(d.snare, s, s === 28 ? 1 : 0.92);
        if ((i % 2 === 1 || i === 2) && r.chance(dens * 0.35)) hit(d.snare, s, 0.2 + r() * 0.2);
        if (ctx.feel !== 0 && (i === 14 || i === 15) && r.chance(dens)) hit(d.snare, s, i === 14 ? 0.35 : 0.5);
      }
      if (role !== 'INTRO' || dens > 0.25) {
        if (dens < 0.3) { if (i % 4 === 2) hit(d.hat, s, 0.5); }
        else if (dens < 0.7) { if (i % 2 === 0) hit(d.hat, s, i % 4 === 0 ? 0.7 : 0.5); }
        else hit(d.hat, s, i % 2 ? 0.35 : 0.7);
      }
      if (ctx.lineAcc[s] && r.chance(0.3 + dens * 0.3)) hit(d.perc, s, 0.62);
    }
    if (r.chance(0.5)) { d.hat[30] = 0; hit(d.ohat, 30, 0.6); }
  }
  function drumsTechno(ctx, r, d) {
    var dens = ctx.dens, role = ctx.role, pr = IG.rng(ctx.key + '|percgrid');
    var percPos = pr.shuffle([3, 6, 7, 11, 13, 14]).slice(0, pr.int(2, 4));
    var openHat = (role === 'B' || role === 'PEAK') && ctx.feel !== 1;
    for (var s = 0; s < STEPS; s++) {
      var i = s % 16;
      if (i % 4 === 0) hit(d.kick, s, i === 0 ? 1 : 0.92);
      if (i % 4 === 2) { if (openHat) hit(d.ohat, s, 0.68); else hit(d.hat, s, 0.75); }
      if (dens > 0.5 && s % 2 === 1 && r.chance(dens)) hit(d.hat, s, 0.28 + r() * 0.14);
      if ((role === 'A' || role === 'B' || role === 'PEAK' || dens > 0.4) && (i === 4 || i === 12)) hit(d.snare, s, 0.85);
      if (percPos.indexOf(i) >= 0 && r.chance(0.4 + dens * 0.5)) hit(d.perc, s, 0.5 + r() * 0.15);
    }
    if (r.chance(0.3)) hit(d.tom, 31, 0.5);
  }
  function drumsFunk(ctx, r, d) {
    var dens = ctx.dens;
    var K = [[0, 10], [0, 3, 10], [0, 7, 10], [0, 8, 11]][ctx.feel % 4];
    var K2 = K.slice();
    if (r.chance(0.5)) K2.push(r.pick([6, 14, 15]));
    for (var s = 0; s < STEPS; s++) {
      var i = s % 16, k = s < 16 ? K : K2;
      if (k.indexOf(i) >= 0) hit(d.kick, s, i === 0 ? 0.98 : 0.8);
      if (i === 4 || i === 12) hit(d.snare, s, 0.95);
      if ([2, 7, 9, 11, 15].indexOf(i) >= 0 && r.chance(dens * 0.6)) hit(d.snare, s, 0.18 + r() * 0.14);
      if (i % 2 === 0) hit(d.hat, s, i % 4 === 0 ? 0.65 : 0.5);
      else if (dens > 0.6 && r.chance(dens * 0.5)) hit(d.hat, s, 0.25);
    }
    [14, 30].forEach(function (s) { if (r.chance(0.55)) { d.hat[s] = 0; hit(d.ohat, s, 0.6); } });
    if (dens > 0.5) { var p = r.int(0, 31); hit(d.perc, p, 0.35); }
  }
  function drumsAmbient(ctx, r, d) {
    var dens = ctx.dens, role = ctx.role, i;
    if (role !== 'BREAK') hit(d.kick, 0, role === 'INTRO' ? 0.45 : 0.6);
    if (dens > 0.4 && role !== 'BREAK') hit(d.kick, 22, 0.4);
    var np = (role === 'BREAK' ? 1 : 2) + Math.round(dens * 3);
    for (i = 0; i < np; i++) hit(d.perc, r.int(0, 31), 0.2 + r() * 0.3);
    if (role !== 'INTRO' && role !== 'BREAK' && r.chance(0.5)) hit(d.tom, 24, 0.4);
    if (dens > 0.5) { hit(d.hat, 8, 0.2); hit(d.hat, 24, 0.2); }
    if (dens > 0.6 && r.chance(0.5)) hit(d.snare, r.pick([12, 28]), 0.3);
  }
  // Break-Pattern: erster Takt fast leer, zweiter Takt Aufbau-Wirbel
  function drumsBreak(ctx, r, d) {
    var s;
    if (ctx.style === 'ambient') { drumsAmbient(ctx, r, d); return; }
    hit(d.tom, 0, 0.5);
    if (ctx.style === 'funk') {
      hit(d.kick, 16, 0.9); hit(d.snare, 20, 0.9); hit(d.kick, 26, 0.8);
      for (s = 24; s < 32; s++) if (r.chance(0.6)) { if (s % 2) hit(d.tom, s, 0.6 + (s - 24) * 0.05); else hit(d.snare, s, 0.6 + (s - 24) * 0.05); }
      return;
    }
    var from = ctx.style === 'march' ? 16 : 20;
    for (s = from; s < STEPS; s++) {
      var t = (s - from) / (STEPS - 1 - from);
      if (ctx.style === 'techno' && s < 24 && s % 2 === 1) continue;
      hit(d.snare, s, 0.2 + 0.8 * t);
    }
    hit(d.kick, 16, 0.9);
    if (ctx.style === 'march') { hit(d.kick, 24, 0.85); [28, 29, 30, 31].forEach(function (x, k) { hit(d.tom, x, 0.75 + k * 0.08); }); }
  }
  function applyFill(ctx, r, d) {
    var len = ctx.style === 'ambient' ? 4 : (ctx.dens > 0.55 ? 8 : 4), start = STEPS - len, s, k;
    for (s = start; s < STEPS; s++) ['snare', 'hat', 'ohat', 'tom', 'perc'].forEach(function (row) { d[row][s] = 0; });
    if (ctx.style === 'march' || ctx.style === 'techno') {
      for (s = start; s < STEPS; s++) {
        k = (s - start) / (len - 1);
        var v = 0.35 + 0.62 * k;
        if (ctx.style === 'march' && s >= STEPS - 4 && s % 2 === 1) hit(d.tom, s, v);
        else hit(d.snare, s, v);
      }
      if (ctx.style === 'march') { hit(d.kick, 31, 0.9); if (len === 8) hit(d.kick, 26, 0.8); }
    } else if (ctx.style === 'funk') {
      for (s = start; s < STEPS; s++) {
        if (r.chance(0.7)) { if (r.chance(0.55)) hit(d.snare, s, 0.65 + r() * 0.3); else hit(d.tom, s, 0.6 + r() * 0.3); }
      }
      hit(d.kick, start, 0.85);
    } else {
      [start, start + 2, start + 3].forEach(function (x, j) { hit(d.tom, x, 0.35 + j * 0.12); });
    }
  }
  function buildDrums(ctx, r) {
    var d = emptyDrums();
    ctx.lineAcc = ctx.line.map(function (c) { return c.acc; });
    if (ctx.role === 'BREAK') { drumsBreak(ctx, r, d); return d; }
    ({ march: drumsMarch, techno: drumsTechno, funk: drumsFunk, ambient: drumsAmbient })[ctx.style](ctx, r, d);
    if (ctx.role === 'OUTRO' && ctx.style !== 'ambient') { d.ohat = zeros(); d.perc = zeros(); }
    if (ctx.fill) applyFill(ctx, r, d);
    return d;
  }

  function buildTrack(ctx, tid, r) {
    switch (tid) {
      case 'drums': return buildDrums(ctx, r);
      case 'bass': return buildBass(ctx, r);
      case 'riff': return buildRiff(ctx, r);
      case 'lead': return buildLead(ctx, r);
      case 'pad': return buildPad(ctx, r);
      default: return buildVox(ctx, r);
    }
  }

  // ---------- Arrangement ----------
  function sortTracks(a) {
    return a.filter(function (t, i) { return a.indexOf(t) === i; })
      .sort(function (x, y) { return TRACK_IDS.indexOf(x) - TRACK_IDS.indexOf(y); });
  }
  function buildArrangement(song, cfg, r, intensity, voxOn) {
    var entrySec = 8 * 60 / song.bpm, blockSec = 4 * entrySec;
    var target = 150 + r() * 80;
    var kMin = Math.max(6, Math.ceil(150 / blockSec)), kMax = Math.max(kMin, Math.floor(240 / blockSec));
    var K = clamp(Math.round(target / blockSec), kMin, kMax);
    var c = { intro: 1, aufbau: 1, a: 2, b: 1, a2: 0, brk: 1, re: 1, fin: 2, out: 1 };
    var cap = { intro: 2, aufbau: 2, a: 4, b: 3, a2: 2, brk: 2, re: 2, fin: 4, out: 2 };
    function sum() { var t = 0; for (var k in c) t += c[k]; return t; }
    var gi = 0, guard = 0, grow = ['b', 'fin', 'a2', 'a', 'intro', 'brk', 'fin', 'b', 'out', 'a2', 're', 'aufbau', 'a'];
    while (sum() < K && guard++ < 200) { var g = grow[gi++ % grow.length]; if (c[g] < cap[g]) c[g]++; }
    var shrink = ['a', 'fin', 'aufbau', 're'], si = 0;
    while (sum() > K && si < shrink.length) {
      var sk = shrink[si], min = (sk === 'a' || sk === 'fin') ? 1 : 0;
      if (c[sk] > min) c[sk]--; else si++;
    }
    var secs = [['intro', 'Intro', 'INTRO'], ['aufbau', 'Aufbau', 'A'], ['a', 'Haupt A', 'A'], ['b', 'Haupt B', 'B'],
      ['a2', 'Haupt A', 'A'], ['brk', 'Break', 'BREAK'], ['re', 'Wiederaufbau', 'A'], ['fin', 'Finale', 'PEAK'], ['out', 'Outro', 'OUTRO']];
    var FILL = { INTRO: 'INTRO_FILL', A: 'A_FILL', B: 'B_FILL', PEAK: 'PEAK_FILL' };
    var order = cfg.order, full = order.length, arr = [];
    secs.forEach(function (sec) {
      var nB = c[sec[0]];
      if (!nB) return;
      var n = nB * 4;
      for (var e = 0; e < n; e++) {
        var pat = sec[2], last = e === n - 1, act, k;
        if (FILL[pat] && e % 4 === 3 && (last || e % 8 === 7 || intensity > 0.7)) pat = FILL[pat];
        switch (sec[0]) {
          case 'intro':
            k = 1 + Math.floor(e * (c.aufbau ? 3 : 4) / n);
            act = order.slice(0, k); break;
          case 'aufbau':
            k = 3 + Math.floor((e + 1) * (full - 3) / n);
            act = order.slice(0, k); break;
          case 'brk':
            act = cfg.brk.slice();
            if (last) act.push('drums');
            break;
          case 're':
            k = Math.min(full, 2 + Math.floor(e * (full - 1) / Math.max(1, n - 1)));
            act = order.slice(0, k); break;
          case 'out':
            k = Math.max(1, cfg.outro.length - 1 - Math.floor(e * (cfg.outro.length - 1) / n));
            act = cfg.outro.slice(0, k); break;
          default:
            act = order.slice();
            if (voxOn && (e === 0 || (sec[0] === 'fin' && e % 8 === 0))) act.push('vox');
        }
        arr.push({ pattern: pat, label: sec[1], active: sortTracks(act) });
      }
    });
    return arr;
  }

  // ---------- Öffentliche API ----------
  function randomSeed() {
    var s = '';
    while (s.length < 6) s += Math.random().toString(36).slice(2);
    return s.slice(0, 6);
  }

  function pickScale(r, cfg, darkness) {
    var list = r() < darkness ? cfg.scales.dark : cfg.scales.light;
    return r.pick(list);
  }

  function generate(opts) {
    opts = opts || {};
    var seed = (opts.seed === undefined || opts.seed === null || opts.seed === '') ? randomSeed() : String(opts.seed);
    var style = opts.style;
    if (!CFG[style]) style = IG.rng(seed + '|style').pick(['march', 'techno', 'funk', 'ambient']);
    var cfg = CFG[style];
    var intensity = clamp(num(opts.intensity, 0.6), 0, 1), darkness = clamp(num(opts.darkness, 0.6), 0, 1);
    var key = seed + '|' + style;
    var r = IG.rng(key + '|song');
    var br = STYLES[style].bpm;
    var bpmRand = r.int(br[0], br[1]);
    var bpm = (opts.bpm !== undefined && opts.bpm !== null && opts.bpm !== '' && isFinite(+opts.bpm))
      ? clamp(Math.round(+opts.bpm), 40, 240)
      : clamp(bpmRand + Math.round((intensity - 0.5) * 4), br[0], br[1]);
    var scaleName = pickScale(r, cfg, darkness);
    if (!scales()[scaleName]) scaleName = 'minor';
    var rootHi = Math.max(36, 43 - Math.round(darkness * 6));
    var root = r.int(33, rootHi);
    var swing = Math.round((cfg.swing[0] + r() * (cfg.swing[1] - cfg.swing[0])) * 100) / 100;
    var leadInst = cfg.inst.lead;
    if (style === 'march' && r.chance(0.2 + 0.3 * darkness)) leadInst = 'orchhit';
    var voxOn = r.chance(cfg.voxProb);
    var title = makeTitle(IG.rng(key + '|title'));

    var tracks = TRACK_IDS.map(function (id) {
      return { id: id, name: TRACK_NAMES[id], instrument: id === 'lead' ? leadInst : cfg.inst[id], volume: cfg.vol[id], mute: false, solo: false };
    });
    var song = {
      title: title, seed: seed, style: style, bpm: bpm, swing: swing, root: root, scale: scaleName, steps: STEPS,
      master: {
        drive: Math.round(clamp(cfg.master.drive + (intensity - 0.5) * 0.2 + darkness * 0.05, 0, 1) * 100) / 100,
        reverb: Math.round(clamp(cfg.master.reverb + (darkness - 0.5) * 0.1, 0, 1) * 100) / 100
      },
      tracks: tracks,
      patterns: {},
      arrangement: [],
      gen: { intensity: intensity, darkness: darkness }
    };
    PATTERN_IDS.forEach(function (pid) {
      var ctx = makeContext(song, pid), p = {};
      TRACK_IDS.forEach(function (tid) { p[tid] = buildTrack(ctx, tid, IG.rng(key + '|' + ctx.role + '|' + tid)); });
      song.patterns[pid] = p;
    });
    song.arrangement = buildArrangement(song, cfg, IG.rng(key + '|arr'), intensity, voxOn);
    return song;
  }

  function regenerateTrack(song, patternId, trackId, seed) {
    if (!song || !song.patterns || !song.patterns[patternId] || TRACK_IDS.indexOf(trackId) < 0) return;
    if (seed === undefined || seed === null || seed === '') seed = randomSeed();
    seed = String(seed);
    var ctx = makeContext(song, patternId);
    if (trackId === 'lead') ctx.motif = makeMotif(IG.rng(seed + '|motif'), ctx.style, ctx.intensity);
    song.patterns[patternId][trackId] = buildTrack(ctx, trackId, IG.rng(seed + '|' + ctx.role + '|' + trackId));
  }

  IG.Generator = {
    STYLES: STYLES,
    generate: generate,
    regenerateTrack: regenerateTrack,
    randomSeed: randomSeed
  };
})(window.IG);
