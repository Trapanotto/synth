window.IG = window.IG || {};
(function (IG) {
  'use strict';

  // ---------- Konstanten ----------
  var STEPS = 32;
  var DRUM_ROWS = ['kick', 'snare', 'hat', 'ohat', 'tom', 'perc'];
  var RANGE = { bass: [28, 55], riff: [40, 67], lead: [60, 88], pad: [48, 76], stab: [52, 84] };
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

  // ---------- Akustische Modelle: idiomatisches Schreiben ----------
  var MODELS = {
    guitar_nylon: { f: 'pluck', range: [40, 83] }, guitar_steel: { f: 'pluck', range: [40, 86] },
    guitar_electric: { f: 'pluck', range: [40, 88] }, bass_upright: { f: 'pluck', range: [28, 67] },
    bass_electric: { f: 'pluck', range: [28, 67] }, harp: { f: 'pluck', range: [24, 103] }, piano: { f: 'pluck', range: [21, 108] },
    violin: { f: 'bow', range: [55, 96] }, viola: { f: 'bow', range: [48, 84] }, cello: { f: 'bow', range: [36, 76] },
    contrabass: { f: 'bow', range: [28, 60] }, strings_ens: { f: 'bow', range: [28, 96] },
    trumpet: { f: 'wind', range: [54, 84] }, trombone: { f: 'wind', range: [40, 72] }, horn: { f: 'wind', range: [41, 77] },
    clarinet: { f: 'wind', range: [50, 91] }, sax: { f: 'wind', range: [49, 80] }, flute: { f: 'wind', range: [60, 96] },
    timpani: { f: 'perc', range: [38, 57] }, marimba: { f: 'perc', range: [45, 96] }, tubular: { f: 'perc', range: [60, 77] },
    plate: { f: 'perc', range: [36, 84] }, kit: { f: 'perc', range: [0, 5] }
  };
  var ARTS = {
    bow: ['norm', 'legato', 'stacc', 'pizz', 'trem', 'mute', 'harm'],
    wind: ['norm', 'legato', 'stacc', 'accent', 'mute', 'trem'],
    pluck: ['norm', 'legato', 'stacc', 'mute', 'harm', 'slide', 'accent'],
    perc: ['norm', 'trem', 'accent', 'stacc', 'mute']
  };
  var TUNING = [40, 45, 50, 55, 59, 64];
  var GRIPS = {
    E: { pow: [0, 2, 2, null, null, null], min: [0, 2, 2, 0, 0, 0], maj: [0, 2, 2, 1, 0, 0], dim: [0, 1, 2, 0, null, null] },
    A: { pow: [null, 0, 2, 2, null, null], min: [null, 0, 2, 2, 1, 0], maj: [null, 0, 2, 2, 2, 0], dim: [null, 0, 1, 2, 1, null] }
  };

  function modelInfo(m) {
    var loc = MODELS[m];
    var pm = IG.PM && IG.PM.MODELS && IG.PM.MODELS[m];
    var range = loc.range, arts = ARTS[loc.f];
    if (pm && pm.range && pm.range.length === 2 && m !== 'kit') range = [Math.max(range[0], pm.range[0]), Math.min(range[1], pm.range[1])];
    if (pm && pm.arts && pm.arts.length) arts = pm.arts;
    return { f: loc.f, range: range, arts: arts };
  }
  // Spurgrenze ∩ Modellumfang; zu eng -> Modellumfang (max. 2 Oktaven nahe der Spur)
  function modelRange(tid, m) {
    if (m === 'kit') return [0, 5];
    var mr = modelInfo(m).range, tr = RANGE[tid] || [21, 108];
    var lo = Math.max(tr[0], mr[0]), hi = Math.min(tr[1], mr[1]);
    if (hi - lo >= 12) return [lo, hi];
    if (mr[0] >= tr[0]) return [mr[0], Math.min(mr[1], mr[0] + 24)];
    return [Math.max(mr[0], mr[1] - 24), mr[1]];
  }
  function fitIn(n, rg) {
    if (rg[1] - rg[0] < 11) return clamp(n, rg[0], rg[1]);
    return fit(n, rg[0], rg[1]);
  }
  function aev(step, len, note, v, art) { var e = ev(step, len, note, v); if (art) e.art = art; return e; }
  function byStep(list) {
    var g = {};
    list.forEach(function (e) { (g[e.step] = g[e.step] || []).push(e); });
    return Object.keys(g).map(Number).sort(function (a, b) { return a - b; }).map(function (s) {
      return g[s].sort(function (a, b) { return a.note - b.note; });
    });
  }
  function mono(list, pickTop) { // eine Stimme, Überlappungen gekürzt
    var out = byStep(list).map(function (grp) { var e = pickTop ? grp[grp.length - 1] : grp[0]; return { step: e.step, len: e.len, note: e.note, vel: e.vel, art: e.art }; });
    for (var i = 0; i + 1 < out.length; i++) out[i].len = Math.max(1, Math.min(out[i].len, out[i + 1].step - out[i].step));
    return out;
  }
  function chordType(ctx, off) {
    var t = chordIntervals(ctx, off), a = t[1] - t[0], b = t[2] - t[0];
    if (a === 7 || b === 12) return b === 12 && a === 6 ? 'dim' : 'pow';
    if (b === 6) return 'dim';
    return a === 3 ? 'min' : 'maj';
  }
  function gripNotes(ctx, off, power) {
    var pc = ((ctx.root + off) % 12 + 12) % 12;
    var type = power ? 'pow' : chordType(ctx, off);
    var fE = ((pc - 4) % 12 + 12) % 12, fA = ((pc - 9) % 12 + 12) % 12;
    var useE = fE <= 7 || fA > 7, f = useE ? fE : fA, sh = GRIPS[useE ? 'E' : 'A'][type];
    var out = [];
    sh.forEach(function (o, i) { if (o !== null) out.push(TUNING[i] + f + o); });
    return out;
  }
  function arc(i, n) { return 0.8 + 0.2 * Math.sin(Math.PI * (i + 0.5) / Math.max(1, n)); }
  function chordGroups(ctx) {
    var ch = ctx.chords, g = [], i = 0;
    while (i < 4) { var j = i; while (j + 1 < 4 && ch[j + 1] === ch[i]) j++; g.push({ step: i * 8, len: (j - i + 1) * 8, off: ch[i] }); i = j + 1; }
    return g;
  }
  function tension(ctx) { return ctx.role === 'B' || ctx.role === 'PEAK' || ctx.role === 'BREAK'; }
  function quiet(ctx) { return ctx.role === 'INTRO' || ctx.role === 'OUTRO' || (ctx.role === 'BREAK' && ctx.dens < 0.35); }

  // Atempause: keine Phrase länger als 24 Schritte (1,5 Takte) ohne Lücke, auch über die Pattern-Schleife
  function breathe(v) {
    var out = [], ps = 0, pe = -1;
    v.forEach(function (e0) {
      var e = { step: e0.step, len: Math.min(e0.len, 22), note: e0.note, vel: e0.vel, art: e0.art };
      if (e.step > pe) ps = e.step;
      else if (e.step + e.len - ps > 24) {
        var prev = out[out.length - 1];
        if (prev.len >= 2) { prev.len -= 1; ps = e.step; } else return;
      }
      out.push(e); pe = e.step + e.len;
    });
    if (out.length > 1 && out[0].step === 0) {
      var last = out[out.length - 1];
      if (last.step + last.len >= STEPS) {
        var fe = out[0].step + out[0].len, k = 1;
        while (k < out.length && out[k].step <= fe) { fe = Math.max(fe, out[k].step + out[k].len); k++; }
        var ls = last.step, q = out.length - 2;
        while (q >= 0 && out[q].step + out[q].len >= ls) { ls = out[q].step; q--; }
        if ((STEPS - ls) + fe > 24) { if (last.len >= 2) last.len -= 1; else out.pop(); }
      }
    }
    return out;
  }
  function phraseArts(v, style, stabs) {
    var pe = -100;
    v.forEach(function (e, i) {
      var start = e.step > pe;
      var next = v[i + 1], tied = next && next.step === e.step + e.len;
      if (stabs) e.art = start && e.step - pe >= 8 ? 'accent' : 'stacc';
      else if (start) e.art = style === 'ambient' ? 'legato' : 'accent';
      else if (e.len <= 1) e.art = 'stacc';
      else if (tied || e.len >= 2) e.art = 'legato';
      pe = e.step + e.len;
    });
    return v;
  }
  function windWriter(ctx, tid, m, evs, rg, r) {
    var out = [], stabs = tid === 'stab' || (tid === 'lead' && (ctx.style === 'funk' || ctx.inst.lead === 'orchhit'));
    var nVoices = tid === 'lead' ? 1 : 3;
    // Lead-Melodie etwas höher, damit darunter Platz für den Satz bleibt
    var mrg = tid === 'lead' && rg[1] - rg[0] >= 19 ? [rg[0] + 7, rg[1]] : rg;
    var groups = byStep(evs.map(function (e) { return { step: e.step, len: e.len, note: fitIn(e.note, mrg), vel: e.vel }; }));
    for (var vi = 0; vi < nVoices; vi++) {
      var voice = [];
      groups.forEach(function (g) {
        var uniq = []; g.forEach(function (e) { if (!uniq.some(function (u) { return u.note === e.note; })) uniq.push(e); });
        var e = uniq[uniq.length - 1 - vi];
        if (e) voice.push({ step: e.step, len: stabs ? Math.min(e.len, 2) : e.len, note: e.note, vel: e.vel });
      });
      voice = mono(voice, true);
      voice = phraseArts(breathe(voice), ctx.style, stabs);
      out = out.concat(voice);
    }
    if (tid === 'lead') { // Bläsersatz: 2. (und 3.) Stimme
      var mel = out.slice();
      mel.forEach(function (e) {
        var adds = [];
        if (ctx.style === 'march') {
          if (e.art === 'accent' || e.step % 8 === 0) adds.push(e.note - (r.chance(0.5) ? 5 : 7));
        } else if (stabs) {
          var th = inScale(ctx.sc, e.note - 3 - ctx.root) ? 3 : 4;
          adds.push(e.note - th);
          var n1 = e.note - th; // zweite Terz darunter (Dreiklang im Satz)
          if (ctx.dens > 0.5) adds.push(n1 - (inScale(ctx.sc, n1 - 3 - ctx.root) ? 3 : 4));
        } else if (e.art === 'accent' && r.chance(0.3)) adds.push(e.note - 5);
        adds.forEach(function (n) { if (n >= rg[0] && n < e.note) out.push({ step: e.step, len: e.len, note: n, vel: e.vel * 0.85, art: e.art }); });
      });
    }
    return out;
  }
  function bowWriter(ctx, tid, m, evs, rg, r) {
    var maxPoly = m === 'strings_ens' ? 4 : 2, out = [];
    var pizz = quiet(ctx) && tid !== 'bass' && ctx.style !== 'ambient';
    var pe = -1;
    byStep(evs.map(function (e) { return { step: e.step, len: e.len, note: fitIn(e.note, rg), vel: e.vel }; })).forEach(function (g, gi, all) {
      var uniq = []; g.forEach(function (e) { if (!uniq.some(function (u) { return u.note === e.note; })) uniq.push(e); });
      if (uniq.length > maxPoly) uniq = maxPoly === 2 ? [uniq[0], uniq[uniq.length - 1]] : uniq.slice(uniq.length - maxPoly);
      var e0 = uniq[0], next = all[gi + 1], art;
      var prevSame = out.length && out[out.length - 1].note === e0.note;
      if (pizz) art = 'pizz';
      else if (e0.len >= 8 && tension(ctx) && r.chance(0.4)) art = 'trem';
      else if (e0.len <= 1 || (prevSame && e0.len <= 2)) art = 'stacc';
      else if ((next && next[0].step <= e0.step + e0.len + 1) || e0.step <= pe + 1) art = 'legato';
      uniq.forEach(function (e) { out.push({ step: e.step, len: pizz ? Math.min(e.len, 2) : e.len, note: e.note, vel: pizz ? e.vel * 0.8 : e.vel, art: art }); });
      pe = e0.step + e0.len;
    });
    return out;
  }
  // Ensemble-Pad: weite Lage, Bass + 3 Oberstimmen mit kleinster Bewegung
  function ensPad(ctx, rg, r) {
    var out = [], prev = null, v = 0.5 + 0.2 * ctx.dens;
    var quietMode = quiet(ctx) && r.chance(0.6), trem = tension(ctx) && r.chance(0.35);
    chordGroups(ctx).forEach(function (g) {
      var t = chordIntervals(ctx, g.off), pcs = t.map(function (x) { return ((ctx.root + x) % 12 + 12) % 12; });
      var bass = fitIn(ctx.root + t[0], [rg[0], rg[0] + 11]);
      var cand = [];
      for (var n = bass + 7; n <= rg[1]; n++) if (pcs.indexOf(n % 12) >= 0) cand.push(n);
      var best = null, bestCost = 1e9;
      for (var a = 0; a < cand.length; a++) for (var b = a + 1; b < cand.length; b++) for (var c = b + 1; c < cand.length; c++) {
        var x = cand[a], y = cand[b], z = cand[c];
        if (y - x < 3 || z - y < 3 || z - x < 9) continue;
        var set = [x % 12, y % 12, z % 12];
        if (pcs.length > 1 && set.indexOf(pcs[1]) < 0 && pcs[1] !== pcs[2]) continue;
        var cost = prev ? Math.abs(x - prev[0]) + Math.abs(y - prev[1]) + Math.abs(z - prev[2]) : Math.abs(z - 69) + Math.abs(x - 60);
        if (cost < bestCost) { bestCost = cost; best = [x, y, z]; }
      }
      if (!best) best = cand.slice(-3);
      prev = best;
      var notes = [bass].concat(best);
      if (quietMode) {
        for (var s = g.step; s < g.step + g.len; s += 4) notes.forEach(function (nn, i) { if (i === 0 || s % 8 === 0) out.push({ step: s, len: 2, note: nn, vel: v * 0.75, art: 'pizz' }); });
      } else {
        notes.forEach(function (nn) { out.push({ step: g.step, len: g.len, note: nn, vel: v, art: trem ? 'trem' : 'legato' }); });
      }
    });
    return out;
  }
  // Klavier/Harfe/Marimba: Zweihand-Denken
  function keysWriter(ctx, tid, m, evs, rg, r) {
    var out = [], v0 = 0.55 + 0.25 * ctx.dens, roll = m === 'marimba';
    var lhRange = [rg[0], Math.min(rg[1], rg[0] + 11)], rhLo = Math.min(rg[1] - 11, lhRange[1] + 1);
    function rhChord(off) {
      return chordIntervals(ctx, off).map(function (x) { return fit(ctx.root + x, rhLo, rhLo + 11); }).sort(function (a, b) { return a - b; });
    }
    if (tid === 'pad') {
      chordGroups(ctx).forEach(function (g, gi) {
        var lh = fitIn(ctx.root + bassOff(g.off), lhRange), rh = rhChord(g.off);
        out.push({ step: g.step, len: g.len, note: lh, vel: v0, art: roll ? 'trem' : 'legato' });
        if (ctx.style === 'funk') { // Comping: synkopische Akkorde
          [0, 3, 6].forEach(function (o) { if (o < g.len && (o === 0 || r.chance(0.6))) rh.forEach(function (n) { out.push({ step: g.step + o, len: 2, note: n, vel: (o === 0 ? 0.85 : 0.65) + jit(r, 0.04), art: 'stacc' }); }); });
        } else if (roll) {
          rh.forEach(function (n) { out.push({ step: g.step, len: g.len, note: n, vel: v0 * 0.8, art: 'trem' }); });
        } else { // gebrochener Akkord in Achteln mit Velocity-Bogen
          var fig = m === 'harp' ? rh.concat([rh[0] + 12, rh[1] + 12]) : [rh[0], rh[1], rh[2], rh[1]];
          var cnt = Math.floor(g.len / 2);
          for (var i = 0; i < cnt; i++) out.push({ step: g.step + i * 2, len: m === 'harp' ? g.len - i * 2 : 2, note: fig[i % fig.length], vel: v0 * arc(i, cnt), art: m === 'harp' ? null : 'legato' });
        }
      });
      return out;
    }
    if (tid === 'riff' || tid === 'bass') { // Stabs: rechte Hand eng, linke Hand Grundton auf Betonungen
      byStep(evs).forEach(function (g) {
        var e = g[0], off = chordAt(ctx, e.step), rh = rhChord(off), acc = e.vel >= 0.8 || e.step % 8 === 0;
        var art = e.len <= 2 ? 'stacc' : 'legato';
        if (tid === 'riff') rh.forEach(function (n) { out.push({ step: e.step, len: e.len, note: n, vel: e.vel, art: art }); });
        if (acc || tid === 'bass') out.push({ step: e.step, len: e.len, note: fitIn(ctx.root + bassOff(off), lhRange), vel: Math.min(1, e.vel + 0.05), art: tid === 'bass' ? null : art });
      });
      return out;
    }
    // Lead: Melodie rechts, linke Hand gebrochene Akkordtöne an Akkordwechseln
    var mel = mono(evs, true), melLo = Math.min(rg[1] - 12, rg[0] + 7);
    mel.forEach(function (e, i) {
      out.push({ step: e.step, len: e.len, note: fitIn(e.note, [melLo, rg[1]]), vel: e.vel * arc(i, mel.length), art: roll && e.len >= 4 ? 'trem' : (e.len >= 3 ? 'legato' : null) });
    });
    chordGroups(ctx).forEach(function (g) {
      var t = chordIntervals(ctx, g.off), lh = [t[0], t[2], t[0] + 12].map(function (x) { return fitIn(ctx.root + x, lhRange); });
      var stepW = m === 'harp' ? 1 : 2;
      lh.forEach(function (n, i) { out.push({ step: g.step + i * stepW, len: Math.max(1, g.len - i * stepW), note: n, vel: 0.45 + 0.1 * (2 - i), art: roll ? null : 'legato' }); });
    });
    return out;
  }
  function guitarWriter(ctx, tid, m, evs, rg, r) {
    var out = [], electric = m !== 'guitar_nylon';
    if (tid === 'pad') { // Anschlagmuster Ab/Auf in Achteln
      chordGroups(ctx).forEach(function (g) {
        var grip = gripNotes(ctx, g.off, ctx.power).filter(function (n) { return n <= rg[1]; });
        for (var s = g.step; s < g.step + g.len; s += 2) {
          var down = s % 4 === 0, use = down ? grip : grip.slice(-3);
          if (!down && r.chance(0.3)) continue;
          use.forEach(function (n) { out.push({ step: s, len: 2, note: n, vel: (down ? 0.75 : 0.55) + jit(r, 0.04), art: null }); });
        }
      });
      return out;
    }
    if (tid === 'lead') {
      var mel = mono(evs, true), prev = null;
      mel.forEach(function (e) {
        var n = fitIn(e.note, rg), art = null;
        if (prev && Math.abs(n - prev.note) >= 3 && prev.step + prev.len === e.step && r.chance(0.2)) art = 'slide';
        else if (e.len >= 4 && r.chance(0.06)) art = 'harm';
        else if (e.len <= 1 && electric) art = 'mute';
        var o = { step: e.step, len: e.len, note: n, vel: e.vel, art: art }; out.push(o); prev = o;
      });
      return out;
    }
    byStep(evs).forEach(function (g) {
      var e = g[g.length - 1], s = g[0].step, down = s % 2 === 0;
      if (g.length >= 2) { // Griff statt freier Akkordtöne
        var grip = gripNotes(ctx, chordAt(ctx, s), ctx.power || (g.length === 3 && g[1].note - g[0].note === 7)).filter(function (n) { return n <= rg[1]; });
        var acc = e.vel >= 0.8;
        var use = down ? (acc ? grip : grip.slice(0, Math.min(4, grip.length))) : grip.slice(-3);
        if (g.length === 2 && !acc) use = grip.slice(-2);
        use.forEach(function (n) { out.push({ step: s, len: g[0].len, note: n, vel: (down ? 1 : 0.82) * e.vel, art: !acc && e.vel < 0.5 && electric ? 'mute' : (acc && g[0].len <= 2 ? 'accent' : null) }); });
      } else {
        var art = (g[0].len <= 1 && g[0].vel < 0.85) ? (electric ? 'mute' : 'stacc') : (g[0].len >= 4 && r.chance(0.06) ? 'harm' : null);
        out.push({ step: s, len: g[0].len, note: Math.max(40, fitIn(g[0].note, rg)), vel: g[0].vel * (down ? 1 : 0.85), art: art });
      }
    });
    return out;
  }
  function bassWriter(ctx, tid, m, evs, rg, r) {
    var out = [], prev = null;
    mono(evs, false).forEach(function (e) {
      var n = fitIn(e.note, rg), art = null;
      if (e.vel >= 0.97 && e.len <= 1) art = 'accent';
      else if (e.vel < 0.35) art = 'mute';
      else if (prev && Math.abs(n - prev.note) >= 5 && prev.step + prev.len === e.step && e.len >= 2 && r.chance(0.25)) art = 'slide';
      else if (e.len >= 4 && (ctx.role === 'BREAK' || ctx.role === 'INTRO') && r.chance(0.05)) art = 'harm';
      else if (m === 'bass_upright' && e.len <= 1) art = 'stacc';
      var o = { step: e.step, len: e.len, note: n, vel: e.vel, art: art }; out.push(o); prev = o;
    });
    return out;
  }
  // Pauke/Röhrenglocken/Platte: Tonika/Quinte auf Schwerpunkten, Wirbel als trem
  function percWriter(ctx, tid, m, evs, rg, r) {
    var out = [];
    var tonic = fitIn(ctx.root, rg), fifth = fitIn(ctx.root + 7, rg);
    if (m === 'timpani' && fifth > tonic && fifth - 12 >= rg[0]) fifth -= 12;
    if (m === 'plate') {
      byStep(evs).forEach(function (g) { var e = g[g.length - 1]; if (e.vel >= 0.8 || e.step % 16 === 0) out.push({ step: e.step, len: 2, note: fitIn(e.note, rg), vel: e.vel, art: 'accent' }); });
      return out;
    }
    var roll = ctx.fill || ctx.role === 'BREAK' || (ctx.role === 'PEAK' && r.chance(0.3));
    var beats = m === 'tubular' ? [0, 16] : [0, 8, 16, 24];
    if (m === 'tubular' && ctx.role === 'PEAK') beats = [0, 8, 16, 24];
    beats.forEach(function (s) {
      if (roll && s >= 24) return;
      var n = chordAt(ctx, s) === 0 ? tonic : fifth, len = m === 'tubular' ? 16 : 4;
      if (m === 'tubular' && beats.length === 4) len = 8;
      out.push({ step: s, len: len, note: n, vel: s % 16 === 0 ? 0.95 : 0.75, art: s === 0 ? 'accent' : null });
    });
    if (m === 'timpani' && ctx.dens > 0.6 && !quiet(ctx)) [6, 22].forEach(function (s) { out.push({ step: s, len: 2, note: tonic, vel: 0.6, art: 'stacc' }); });
    if (roll) out.push({ step: 24, len: 8, note: tonic, vel: 0.85, art: 'trem' });
    if (quiet(ctx)) out = out.filter(function (e) { return e.step % 16 === 0; });
    return out;
  }
  function kitWriter(ctx, evs) {
    return byStep(evs).map(function (g) { var s = g[0].step; return { step: s, len: 1, note: s % 8 === 0 ? 0 : (s % 8 === 4 ? 1 : 2), vel: g[0].vel, art: null }; });
  }
  function idiom(ctx, tid, m, evs, r) {
    var info = modelInfo(m), rg = modelRange(tid, m), res;
    if (m === 'kit') res = kitWriter(ctx, evs);
    else if (m === 'strings_ens' && tid === 'pad') res = ensPad(ctx, rg, r);
    else if (info.f === 'bow') res = bowWriter(ctx, tid, m, evs, rg, r);
    else if (info.f === 'wind') res = windWriter(ctx, tid, m, evs, rg, r);
    else if (m === 'piano' || m === 'harp' || m === 'marimba') res = keysWriter(ctx, tid, m, evs, rg, r);
    else if (m === 'bass_upright' || m === 'bass_electric') res = bassWriter(ctx, tid, m, evs, rg, r);
    else if (info.f === 'pluck') res = guitarWriter(ctx, tid, m, evs, rg, r);
    else res = percWriter(ctx, tid, m, evs, rg, r);
    // Abschluss: Umfang, gültige Spielweisen, Dubletten
    var seen = {}, out = [];
    res.forEach(function (e) {
      if (e.step < 0 || e.step >= STEPS) return;
      var n = fitIn(Math.round(e.note), rg), k = e.step + ':' + n;
      var art = e.art && e.art !== 'norm' && info.arts.indexOf(e.art) >= 0 ? e.art : null;
      var o = aev(e.step, e.len, n, e.vel, art);
      if (seen[k]) { if (o.vel > seen[k].vel) { seen[k].vel = o.vel; } return; }
      seen[k] = o; out.push(o);
    });
    return out.sort(function (a, b) { return a.step - b.step || a.note - b.note; });
  }

  // =====================================================================
  // v2: DAW-Songmodell (Formplan, Spuren mit Rollen, Clips, Pool, Automation, Szenen)
  // =====================================================================
  var SPB = 16;
  function r4(x) { return Math.round(x * 10000) / 10000; }
  function mixO(a, b) { var o = {}, k; for (k in a) o[k] = a[k]; for (k in b) o[k] = b[k]; return o; }

  // Formteil-Buchstaben: I Intro, U Aufbau, A/B Hauptteile, H Halftime, X Break, S Solo, P Finale, O Outro
  var PART_ROLE = { I: 'INTRO', U: 'A', A: 'A', B: 'B', H: 'B', X: 'BREAK', S: 'A', P: 'PEAK', O: 'OUTRO' };
  var LABEL_PART = { 'Intro': 'I', 'Aufbau': 'U', 'Wiederaufbau': 'U', 'Haupt A': 'A', 'Haupt B': 'B', 'Halftime': 'H',
    'Break': 'X', 'Stille': 'X', 'Stopp': 'X', 'Solo': 'S', 'Finale': 'P', 'Höhepunkt': 'P', 'Outro': 'O' };
  var KIND_PART = { intro: 'I', build: 'U', main: 'A', 'break': 'X', solo: 'S', peak: 'P', outro: 'O' };
  var ROLE_COLOR = { drums: '#d0564b', perc: '#c47a3c', bass: '#3f7fd6', riff: '#d6a23f', lead: '#4fae6c', pad: '#8b67c8', vox: '#c4609a', fx: '#4fb0b0' };
  var ROLE_GEN = { drums: 'kit', perc: 'perc', bass: 'bass', riff: 'riffL', lead: 'lead', pad: 'pad', vox: 'vox', fx: 'fx' };
  var AC_PRESET = { piano: 'Konzertflügel', guitar_nylon: 'Nylon-Gitarre', guitar_steel: 'Westerngitarre', guitar_electric: 'Westerngitarre',
    bass_upright: 'Kontrabass gezupft', bass_electric: 'E-Bass', harp: 'Konzertharfe', violin: 'Violine', viola: 'Violine', cello: 'Cello',
    contrabass: 'Cello', strings_ens: 'Streicher-Ensemble', trumpet: 'Trompete', trombone: 'Posaune', horn: 'Posaune', clarinet: 'Klarinette',
    sax: 'Saxofon', flute: 'Querflöte', timpani: 'Pauke', marimba: 'Marimba', tubular: 'Röhrenglocken', plate: 'Metallplatte' };
  var AC_NAME = { piano: 'Klavier', harp: 'Harfe', marimba: 'Marimba', tubular: 'Röhrenglocken', cello: 'Cello', contrabass: 'Kontrabass' };

  // Aktive Spuren je Formteil (Reihenfolge = Einsatzfolge in Intro/Aufbau, Ausstiegsfolge im Outro); null = alle
  var LAYERS = {
    march: { I: ['pad', 'strings', 'perc', 'kit', 'timp'], U: ['kit', 'perc', 'bass', 'riffL', 'pad', 'riffR', 'timp', 'strings'],
      A: ['kit', 'perc', 'bass', 'riffL', 'riffR', 'lead', 'pad', 'strings'], B: ['kit', 'perc', 'bass', 'riffL', 'riffR', 'stabs', 'lead', 'pad', 'strings', 'timp'],
      H: ['kit', 'bass', 'riffL', 'riffR', 'pad', 'strings', 'stabs'], X: ['pad', 'strings', 'lead', 'perc', 'timp'],
      S: ['kit', 'perc', 'bass', 'riffL', 'riffR', 'pad', 'lead'], P: null, O: ['pad', 'strings', 'kit', 'perc', 'bass', 'riffL', 'riffR', 'timp'] },
    techno: { I: ['kit', 'perc', 'bass', 'pad'], U: ['kit', 'perc', 'bass', 'acid', 'stab', 'pad'], A: ['kit', 'perc', 'bass', 'stab', 'arp', 'pad'],
      B: ['kit', 'perc', 'bass', 'acid', 'stab', 'arp', 'pad', 'keys', 'strings'], H: ['kit', 'bass', 'stab', 'pad', 'keys'],
      X: ['pad', 'strings', 'arp', 'keys'], S: ['kit', 'perc', 'bass', 'acid', 'pad'], P: null, O: ['kit', 'perc', 'bass', 'pad', 'arp'] },
    funk: { I: ['kit', 'bass', 'keys', 'perc'], U: ['kit', 'perc', 'bass', 'clav', 'keys'], A: ['kit', 'perc', 'bass', 'clav', 'gtr', 'keys', 'hit'],
      B: ['kit', 'perc', 'bass', 'clav', 'gtr', 'stabs', 'strings', 'keys'], H: ['kit', 'bass', 'keys', 'strings', 'stabs'], X: ['kit', 'perc'],
      S: ['kit', 'perc', 'bass', 'gtr', 'strings', 'keys'], P: null, O: ['kit', 'bass', 'keys', 'strings', 'clav'] },
    ambient: { I: ['pad', 'drone', 'strings'], U: ['pad', 'drone', 'bass', 'bell', 'perc'], A: ['pad', 'drone', 'bass', 'bell', 'perc', 'kit', 'strings'],
      B: ['pad', 'drone', 'bass', 'bell', 'flute', 'strings', 'kit', 'perc'], H: ['drone', 'pad', 'flute', 'strings'], X: ['drone', 'pad', 'flute', 'strings'],
      S: ['pad', 'drone', 'bass', 'flute', 'kit'], P: null, O: ['pad', 'drone', 'strings', 'bell'] }
  };
  var SOLO_GEN = { march: 'lead', techno: 'acid', funk: 'keys', ambient: 'flute' };
  var CLIP_PREFS = { kit: [4, 8, 4, 2], perc: [4, 8, 2], bass: [4, 8, 4, 2], riffL: [4, 2, 8], riffR: [4, 8, 2], acid: [4, 2, 8], stab: [2, 4, 4],
    clav: [4, 2, 8], gtr: [4, 8, 2], lead: [2, 4, 6, 3], hit: [2, 4], stabs: [2, 4, 1], arp: [4, 8, 2], bell: [4, 6, 8, 2], flute: [4, 6, 3],
    pad: [8, 4, 6], strings: [8, 4, 6], keys: [4, 8, 2], drone: [8, 6, 4], timp: [4, 2, 1] };
  var OPS = { kit: ['ghost', 'omit', 'shift'], perc: ['ghost', 'omit'], bass: ['ghost', 'omit', 'octave', 'shift'], riffL: ['omit', 'shift', 'ghost'],
    riffR: ['omit', 'shift', 'ghost'], acid: ['octave', 'shift', 'seq', 'omit'], stab: ['omit', 'shift'], clav: ['omit', 'shift', 'ghost'],
    gtr: ['omit', 'ghost'], lead: ['seq', 'answer', 'octave', 'omit', 'shift'], bell: ['seq', 'answer', 'omit'], flute: ['seq', 'answer'],
    hit: ['omit', 'shift', 'octave'], stabs: ['omit', 'shift', 'seq'], arp: ['octave', 'seq', 'omit'], keys: ['shift', 'omit'], timp: ['omit'],
    pad: [], strings: [], drone: [] };
  var LEADLIKE = ['lead', 'bell', 'flute', 'hit', 'stabs', 'arp'];

  // ---------- Geräte-Hilfen ----------
  function devSchema(dev) { return IG.Devices && IG.Devices.TYPES && IG.Devices.TYPES[dev] ? IG.Devices.TYPES[dev].params : null; }
  function presetName(dev, name) {
    var P = IG.Devices && IG.Devices.PRESETS && IG.Devices.PRESETS[dev];
    if (!P || P[name]) return name;
    var ks = Object.keys(P); return ks.length ? ks[0] : name;
  }
  function cleanParams(dev, params) { // nur existierende Parameter-ids
    var sch = devSchema(dev); if (!sch) return params;
    var ids = {}; sch.forEach(function (p) { ids[p.id] = p; });
    var out = {};
    for (var k in params) if (ids[k]) out[k] = params[k];
    return out;
  }
  // Normierter Wert (0..1) eines Parameters nach Schema (lin/log)
  function normParam(dev, preset, params, id, fallback) {
    var sch = devSchema(dev); if (!sch) return fallback;
    var p = null; sch.forEach(function (q) { if (q.id === id) p = q; });
    if (!p || p.type !== 'range') return fallback;
    var pre = IG.Devices.PRESETS && IG.Devices.PRESETS[dev] && IG.Devices.PRESETS[dev][preset];
    var v = params && params[id] !== undefined ? params[id] : (pre && pre.params && pre.params[id] !== undefined ? pre.params[id] : p.def);
    if (typeof v !== 'number') return fallback;
    if (p.curve === 'log' && p.min > 0) return clamp(Math.log(v / p.min) / Math.log(p.max / p.min), 0, 1);
    return clamp((v - p.min) / (p.max - p.min), 0, 1);
  }
  function hasParam(dev, id) { var sch = devSchema(dev); if (!sch) return true; return sch.some(function (p) { return p.id === id; }); }
  function fxOk(list) {
    return list.filter(function (f) { return !IG.FX || !IG.FX.TYPES || IG.FX.TYPES[f.type]; }).map(function (f) {
      var pr = {};
      if (IG.FX && IG.FX.TYPES) {
        var ids = {}; IG.FX.TYPES[f.type].params.forEach(function (p) { ids[p.id] = 1; });
        for (var k in f.params) if (ids[k]) pr[k] = f.params[k];
      } else pr = mixO({}, f.params);
      return { type: f.type, on: true, params: pr };
    });
  }

  // ---------- Spurplan ----------
  var FX_SYNTH = { 'noise.level': 0.75, 'osc1.level': 0.35, 'osc2.level': 0.2, 'filter.type': 'bp', 'filter.cutoff': 900, 'filter.reso': 0.55,
    'aenv.a': 600, 'aenv.r': 2500, 'lfo.filter': 0.1 };
  var FX_RACK = [{ type: 'filter', params: { type: 'bp', cutoff: 1200, reso: 0.5, 'lfo.depth': 0.15 } }, { type: 'reverb', params: { type: 'halle', size: 2.2, mix: 0.45 } }];
  var DELAY_RACK = [{ type: 'delay', params: { feedback: 0.35, mix: 0.22 } }];

  function planTracks(style, ac, darkness, r) {
    var L = [];
    function th(base) { var x = r(); return ac > 0 && ac >= base + x * 0.2; }
    function add(gen, name, role, kind, device, preset, o) {
      o = o || {};
      L.push({ gen: gen, name: name, role: role, kind: kind, device: device, preset: presetName(device, preset),
        params: cleanParams(device, o.params || {}), fx: fxOk(o.fx || []), volume: o.vol != null ? o.vol : 0.7, pan: o.pan || 0,
        sends: { hall: o.hall != null ? o.hall : 0.15, echo: o.echo || 0 }, group: o.group || null, model: o.model || null });
    }
    function acAdd(gen, name, role, model, o) {
      o = o || {}; o.params = mixO({ model: model }, o.params || {}); o.model = model;
      add(gen, name, role, 'notes', 'acoustic', AC_PRESET[model], o);
    }
    function fxT() { add('fx', 'FX', 'fx', 'notes', 'synth', 'Drohne', { vol: 0.45, hall: 0.5, echo: 0.3, params: FX_SYNTH, fx: FX_RACK }); }
    if (style === 'march') {
      add('kit', 'Drums', 'drums', 'drums', 'drum', 'Industrial-Kit', { vol: 0.9, hall: 0.08, group: 'D' });
      add('perc', 'Metall', 'perc', 'drums', 'drum', 'Schrottplatz', { vol: 0.55, pan: -0.25, hall: 0.22, group: 'D' });
      if (th(0.45)) acAdd('timp', 'Pauke', 'lead', 'timpani', { vol: 0.62, pan: 0.15, hall: 0.3, group: 'D' });
      add('bass', 'Bass', 'bass', 'notes', 'synth', 'Knurr-Bass', { vol: 0.8, hall: 0.04 });
      add('riffL', 'Rhythmusgitarre L', 'riff', 'notes', 'guitar', 'Industrial-Wand', { vol: 0.66, pan: -0.75, hall: 0.1, group: 'G' });
      add('riffR', 'Rhythmusgitarre R', 'riff', 'notes', 'guitar', 'Industrial-Wand', { vol: 0.64, pan: 0.75, hall: 0.1, group: 'G',
        params: { 'pu.pos': 'beide', 'amp.mid': -6, 'dbl.amount': 0.6 } });
      if (r.chance(0.2 + 0.3 * darkness)) add('lead', 'Lead', 'lead', 'notes', 'rompler', 'Orchester-Hit', { vol: 0.5, pan: 0.1, hall: 0.3, echo: 0.15 });
      else add('lead', 'Lead', 'lead', 'notes', 'synth', 'Säge-Lead', { vol: 0.56, pan: 0.1, hall: 0.25, echo: 0.2, fx: DELAY_RACK });
      add('pad', 'Chor', 'pad', 'notes', 'rompler', 'Chor-Aah', { vol: 0.44, hall: 0.4 });
      var bm = r.pick(['trumpet', 'horn', 'trombone', 'trumpet']);
      if (th(0.1)) acAdd('stabs', 'Bläser', 'lead', bm, { vol: 0.55, pan: 0.3, hall: 0.3 });
      else add('stabs', 'Bläser', 'lead', 'notes', 'rompler', 'Blech-Stich', { vol: 0.48, pan: 0.3, hall: 0.25 });
      var sm = r.pick(['strings_ens', 'strings_ens', 'cello']), sOn = r.chance(0.5);
      if (th(0.25)) acAdd('strings', 'Streicher', 'pad', sm, { vol: 0.5, pan: -0.3, hall: 0.35 });
      else if (sOn) add('strings', 'Streicher', 'pad', 'notes', 'rompler', 'Streicher-ROM', { vol: 0.38, pan: -0.3, hall: 0.35 });
      add('vox', 'Vox', 'vox', 'notes', 'vox', r.pick(['Kommando', 'Tiefer Wächter']), { vol: 0.58, hall: 0.3, echo: 0.25 });
      fxT();
    } else if (style === 'techno') {
      add('kit', 'Drums', 'drums', 'drums', 'drum', 'Techno-Kit', { vol: 0.92, hall: 0.05, group: 'D' });
      add('perc', 'Perkussion', 'perc', 'drums', 'drum', 'Hybrid-Kit', { vol: 0.5, pan: 0.2, hall: 0.2, echo: 0.15, group: 'D' });
      add('bass', 'Bass', 'bass', 'notes', 'synth', 'EBM-Bass', { vol: 0.8, hall: 0.03 });
      add('acid', 'Acid', 'riff', 'notes', 'synth', 'Acid-Linie', { vol: 0.5, pan: -0.2, hall: 0.12, echo: 0.2 });
      add('stab', 'Stab', 'riff', 'notes', 'synth', 'Stab', { vol: 0.48, pan: 0.25, hall: 0.3, echo: 0.1 });
      add('arp', 'Arp', 'lead', 'notes', 'synth', r.pick(['Puls-Arp', 'Rechteck-Lead']), { vol: 0.42, pan: -0.35, hall: 0.25, echo: 0.35 });
      add('pad', 'Pad', 'pad', 'notes', 'synth', 'Dunkel-Pad', { vol: 0.4, hall: 0.45 });
      if (th(0.3)) acAdd('strings', 'Streicher', 'pad', 'strings_ens', { vol: 0.42, pan: 0.3, hall: 0.4 });
      if (th(0.5)) acAdd('keys', 'Klavier', 'riff', 'piano', { vol: 0.45, pan: 0.3, hall: 0.35, echo: 0.1 });
      add('vox', 'Vox', 'vox', 'notes', 'vox', r.pick(['Kommando', 'Kaputter Lautsprecher']), { vol: 0.52, hall: 0.3, echo: 0.35 });
      fxT();
    } else if (style === 'funk') {
      add('kit', 'Drums', 'drums', 'drums', 'drum', ac > 0.7 ? 'Akustik-Kit' : 'Break-Kit', { vol: 0.88, hall: 0.1, group: 'D' });
      add('perc', 'Perkussion', 'perc', 'drums', 'drum', 'Lo-Fi-Kit', { vol: 0.42, pan: -0.3, hall: 0.15, group: 'D' });
      var bmod = r.pick(['bass_electric', 'bass_electric', 'bass_upright']);
      if (th(0.25)) acAdd('bass', 'Bass', 'bass', bmod, { vol: 0.82, hall: 0.05 });
      else add('bass', 'Bass', 'bass', 'notes', 'rompler', 'Slap-Bass', { vol: 0.82, hall: 0.05 });
      add('clav', 'Clavinet', 'riff', 'notes', 'rompler', 'Clavi-Funk', { vol: 0.48, pan: -0.4, hall: 0.12, group: 'G' });
      if (th(0.4)) acAdd('gtr', 'Gitarre', 'riff', 'guitar_electric', { vol: 0.45, pan: 0.45, hall: 0.15, group: 'G' });
      else add('gtr', 'Gitarre', 'riff', 'notes', 'guitar', 'Clean-Arpeggio', { vol: 0.42, pan: 0.45, hall: 0.15, group: 'G' });
      var hm = r.pick(['trumpet', 'sax']);
      if (th(0.15)) acAdd('stabs', 'Bläser', 'lead', hm, { vol: 0.52, pan: 0.2, hall: 0.25 });
      else add('stabs', 'Bläser', 'lead', 'notes', 'rompler', 'Blech-Stich', { vol: 0.48, pan: 0.2, hall: 0.25 });
      add('hit', 'Orchester-Hit', 'lead', 'notes', 'rompler', 'Orchester-Hit', { vol: 0.42, pan: -0.1, hall: 0.35, echo: 0.1 });
      if (th(0.3)) acAdd('keys', 'Keys', 'pad', 'piano', { vol: 0.46, pan: -0.15, hall: 0.25 });
      else add('keys', 'Keys', 'pad', 'notes', 'rompler', 'Orgel', { vol: 0.42, pan: -0.15, hall: 0.2 });
      if (th(0.55)) acAdd('strings', 'Streicher', 'pad', 'strings_ens', { vol: 0.4, pan: 0.3, hall: 0.4 });
      else add('strings', 'Streicher', 'pad', 'notes', 'rompler', 'Streicher-ROM', { vol: 0.36, pan: 0.3, hall: 0.4 });
      add('vox', 'Vox', 'vox', 'notes', 'vox', 'Funk-Roboter', { vol: 0.55, hall: 0.2, echo: 0.3 });
      fxT();
    } else { // ambient
      add('kit', 'Drums', 'drums', 'drums', 'drum', ac > 0.7 ? 'Akustik-Kit' : 'Ambient-Kit', { vol: 0.58, hall: 0.45, group: 'D' });
      add('perc', 'Metall', 'perc', 'drums', 'drum', 'Ambient-Kit', { vol: 0.36, pan: 0.3, hall: 0.6, echo: 0.3, group: 'D', params: { 'perc.tune': -5 } });
      var lm = r.pick(['cello', 'contrabass']);
      if (th(0.4)) acAdd('bass', AC_NAME[lm], 'bass', lm, { vol: 0.62, hall: 0.3 });
      else add('bass', 'Sub', 'bass', 'notes', 'synth', 'Sub-Bass', { vol: 0.72, hall: 0.05 });
      add('drone', 'Drohne', 'riff', 'notes', 'synth', 'Drohne', { vol: 0.5, hall: 0.5, echo: 0.2 });
      var gm = r.pick(['piano', 'harp', 'marimba', 'tubular']);
      if (th(0.1)) acAdd('bell', AC_NAME[gm], 'lead', gm, { vol: 0.5, pan: 0.2, hall: 0.5, echo: 0.3 });
      else add('bell', 'Glocke', 'lead', 'notes', 'rompler', 'FM-Glocke', { vol: 0.45, pan: 0.2, hall: 0.5, echo: 0.35 });
      add('pad', 'Pad', 'pad', 'notes', 'synth', r.pick(['Dunkel-Pad', 'Breit-Pad']), { vol: 0.55, hall: 0.55 });
      var stOn = r.chance(0.5);
      if (th(0.25)) acAdd('strings', 'Streicher', 'pad', 'strings_ens', { vol: 0.45, pan: -0.25, hall: 0.5 });
      else add('strings', 'Streicher', 'pad', 'notes', 'rompler', stOn ? 'Streicher-ROM' : 'Chor-Aah', { vol: 0.38, pan: -0.25, hall: 0.5 });
      if (th(0.45)) acAdd('flute', 'Flöte', 'lead', 'flute', { vol: 0.45, pan: -0.2, hall: 0.5, echo: 0.2 });
      fxT();
    }
    return L;
  }

  // ---------- Formplan ----------
  function planForm(style, bpm, r) {
    var T = 200 + r() * 45, target = Math.round(T * bpm / 240), secs = [];
    function S(kind, label, opts) { secs.push({ kind: kind, label: label, opts: opts, bars: r.pick(opts) }); }
    if (style === 'march') {
      S('intro', 'Intro', [6, 8]); S('build', 'Aufbau', [4, 8]); S('main', 'Haupt A', [8, 12, 16]); S('main', 'Haupt B', [8, 12]);
      if (r.chance(0.6)) S('break', 'Halftime', [8, 6]); else S('break', 'Break', [4, 6, 8]);
      if (r.chance(0.35)) S('solo', 'Solo', [8, 12]);
      S('build', 'Wiederaufbau', [4, 6, 2]); S('peak', 'Finale', [12, 16]); S('outro', 'Outro', [6, 4, 8]);
    } else if (style === 'techno') {
      S('intro', 'Intro', [8, 16]); S('build', 'Aufbau', [8, 4]); S('main', 'Haupt A', [16, 12]); S('main', 'Haupt B', [8, 16]);
      if (r.chance(0.25)) S('break', 'Halftime', [8]);
      S('break', 'Break', [8, 12, 6]);
      if (r.chance(0.25)) S('solo', 'Solo', [8]);
      S('build', 'Wiederaufbau', [4, 8]); S('peak', 'Finale', [16, 12]); S('outro', 'Outro', [8, 16]);
    } else if (style === 'funk') {
      S('intro', 'Intro', [4, 8]); S('main', 'Haupt A', [8, 12, 16]); S('main', 'Haupt B', [8, 6, 12]);
      if (r.chance(0.35)) S('break', 'Halftime', [4, 6]);
      S('break', 'Break', [4, 2]);
      if (r.chance(0.6)) S('solo', 'Solo', [8, 12]);
      S('peak', 'Finale', [12, 16, 8]); S('outro', 'Outro', [4, 6, 8]);
    } else {
      S('intro', 'Intro', [8, 12]); S('build', 'Aufbau', [6, 8]); S('main', 'Haupt A', [8, 12, 16]); S('break', 'Stille', [6, 8]);
      S('main', 'Haupt B', [8, 12, 16]); S('peak', 'Höhepunkt', [8, 12, 16]); S('outro', 'Outro', [8, 12]);
    }
    function sum() { var t = 0; secs.forEach(function (s) { t += s.bars; }); return t; }
    var g = 0;
    while (sum() < target - 2 && g++ < 60) {
      var grow = secs.filter(function (s) { return s.kind !== 'break' && s.opts.some(function (o) { return o > s.bars; }); });
      if (grow.length && (secs.length >= 9 || r.chance(0.7))) {
        var s = r.pick(grow);
        s.bars = Math.min.apply(null, s.opts.filter(function (o) { return o > s.bars; }));
      } else if (secs.length < 10) {
        var at = -1;
        secs.forEach(function (x, i) { if (at < 0 && (x.kind === 'break' || x.kind === 'peak')) at = i; });
        if (at < 0) at = secs.length - 1;
        var prevL = at > 0 ? secs[at - 1].label : '', hasSolo = secs.some(function (x) { return x.kind === 'solo'; });
        if (!hasSolo && style !== 'ambient' && r.chance(0.5)) secs.splice(at, 0, { kind: 'solo', label: 'Solo', opts: [8, 12], bars: 8 });
        else secs.splice(at, 0, { kind: 'main', label: prevL === 'Haupt A' ? 'Haupt B' : 'Haupt A', opts: [8, 12, 6], bars: r.pick([8, 12, 6]) });
      } else {
        var any = secs.filter(function (s) { return s.bars < 16; });
        if (!any.length) break;
        r.pick(any).bars += 2;
      }
    }
    g = 0;
    while (sum() > target + 4 && g++ < 60) {
      var sh = secs.filter(function (s) { return s.opts.some(function (o) { return o < s.bars; }); });
      if (!sh.length) break;
      var q = r.pick(sh);
      q.bars = Math.max.apply(null, q.opts.filter(function (o) { return o < q.bars; }));
    }
    var b = 0;
    secs.forEach(function (s) { s.start = b; b += s.bars; });
    return secs;
  }
  var RELATED = { minor: ['dorian', 'phrygian', 'harmonicMinor'], phrygian: ['minor', 'locrian'], dorian: ['minor', 'minorPent'],
    harmonicMinor: ['minor', 'phrygian'], locrian: ['phrygian'], minorPent: ['blues', 'dorian'], blues: ['minorPent', 'dorian'] };
  function planKeys(style, secs, root, scale, r) {
    var keys = [{ t: 0, root: root, scale: scale }];
    var pMode = { march: 0.3, techno: 0.4, funk: 0.25, ambient: 0.5 }[style], pMod = { march: 0.6, techno: 0.25, funk: 0.5, ambient: 0.45 }[style];
    var modeOn = r.chance(pMode), modOn = r.chance(pMod), rel = r.pick(RELATED[scale] || ['minor']), sh = r.pick(style === 'funk' ? [2, 5, 3] : [2, 3, 2]);
    var bi = -1, pi = -1;
    secs.forEach(function (s, i) { if (bi < 0 && s.kind === 'break') bi = i; if (s.kind === 'peak') pi = i; });
    if (modeOn && bi >= 0 && scales()[rel]) {
      keys.push({ t: secs[bi].start * SPB, root: root, scale: rel });
      if (bi + 1 < secs.length) keys.push({ t: secs[bi + 1].start * SPB, root: root, scale: scale });
    }
    if (modOn && pi >= 0) {
      var nr = root + sh; if (nr > 46) nr -= 12;
      keys = keys.filter(function (k) { return k.t !== secs[pi].start * SPB; });
      keys.push({ t: secs[pi].start * SPB, root: nr, scale: scale });
    }
    return keys.sort(function (a, b) { return a.t - b.t; });
  }
  function planTempo(style, secs, bpm, r, total) {
    var pts = [{ t: 0, bpm: bpm }], cur = bpm, pi = -1;
    secs.forEach(function (s, i) { if (s.kind === 'peak') pi = i; });
    var pRamp = { march: 0.6, techno: 0.3, funk: 0.3, ambient: 0.25 }[style], pRit = { march: 0.5, techno: 0.1, funk: 0.45, ambient: 0.6 }[style];
    var rampOn = r.chance(pRamp), d = style === 'ambient' ? 2 : r.int(2, 5), ritOn = r.chance(pRit), rb = r.pick([2, 4]);
    if (rampOn && pi > 0) {
      var from = secs[pi - 1].start * SPB, to = secs[pi].start * SPB;
      if (from > 0) pts.push({ t: from, bpm: cur });
      pts.push({ t: to, bpm: cur + d, ramp: true }); cur += d;
    }
    var last = secs[secs.length - 1];
    if (ritOn) {
      rb = Math.min(rb, last.bars);
      var t0 = (total - rb) * SPB;
      if (t0 > pts[pts.length - 1].t) {
        pts.push({ t: t0, bpm: cur });
        pts.push({ t: total * SPB - 1, bpm: Math.round(cur * 0.86), ramp: true });
      }
    }
    return pts;
  }

  // ---------- Song-Kontext (auch für regenerate aus dem aktuellen Song) ----------
  function keyAtT(song, t) {
    var ks = (song.keys || []).slice().sort(function (a, b) { return a.t - b.t; }), k = ks[0] || { root: 38, scale: 'minor' };
    ks.forEach(function (x) { if (x.t <= t) k = x; });
    return { root: Math.round(num(k.root, 38)), scale: scales()[k.scale] ? k.scale : 'minor' };
  }
  function songCtx(song, salt) {
    var gen = song.gen || {}, style = CFG[song.style] ? song.style : 'march', cfg = CFG[style];
    var key = String(song.seed) + '|' + style;
    var intensity = clamp(num(gen.intensity, 0.6), 0, 1), darkness = clamp(num(gen.darkness, 0.6), 0, 1);
    var k0 = keyAtT(song, 0);
    var total = Math.max(1, Math.round(num(song.lengthBars, 64)));
    var S = { song: song, style: style, cfg: cfg, key: key, salt: salt || '', intensity: intensity, darkness: darkness,
      harm: songHarmony(key, cfg, darkness, scaleArr(k0.scale)), total: total, memo: {} };
    S.motif = makeMotif(IG.rng((salt ? String(salt) : key) + '|motif'), style, intensity);
    var ms = (song.markers || []).slice().sort(function (a, b) { return a.t - b.t; });
    if (!ms.length || ms[0].t > 0) ms.unshift({ t: 0, label: 'Haupt A', kind: 'main' });
    var count = {};
    S.sections = ms.map(function (m, i) {
      var start = Math.floor(m.t / SPB), end = i + 1 < ms.length ? Math.floor(ms[i + 1].t / SPB) : total;
      var part = LABEL_PART[m.label] || KIND_PART[m.kind] || 'A';
      var rep = count[part] || 0; count[part] = rep + 1;
      return { i: i, start: start, bars: Math.max(1, end - start), kind: m.kind, label: m.label, part: part, rep: rep };
    }).filter(function (s) { return s.start < total; });
    return S;
  }
  function sectionAtBar(S, bar) {
    var s = S.sections[0];
    S.sections.forEach(function (x) { if (x.start <= bar) s = x; });
    return s;
  }
  function cellCtx(S, sec, cellIdx, spec) {
    var k = keyAtT(S.song, (sec.start + cellIdx * 2) * SPB);
    var role = PART_ROLE[sec.part] || 'A', sc = scaleArr(k.scale);
    var lastCell = (cellIdx + 1) * 2 >= sec.bars;
    var dens = S.intensity + ROLE_MOD[role] + Math.min(0.1, sec.rep * 0.05);
    if (sec.part === 'U') dens += -0.12 + 0.2 * (cellIdx * 2) / Math.max(1, sec.bars);
    if (sec.part === 'S') dens += 0.15;
    var chords = S.harm[role].slice();
    if (lastCell && sec.part !== 'O' && sec.bars >= 4) { // Kadenz/Turnaround am Teilende
      var tr = IG.rng(S.key + '|turn|' + sec.part);
      var cand = [10, 7, 1, 8].filter(function (x) { return inScale(sc, x); });
      chords[3] = cand.length ? tr.pick(cand) : 7;
    }
    var ctx = { style: S.style, cfg: S.cfg, key: S.key, intensity: S.intensity, darkness: S.darkness, scaleName: k.scale, sc: sc, root: k.root,
      role: role, fill: false, dens: clamp(dens, 0, 1), chords: chords, harm: S.harm, feel: S.harm.feel,
      inst: { lead: (spec && (spec.gen === 'hit' || spec.preset === 'Orchester-Hit')) ? 'orchhit' : 'synth' }, models: {},
      power: (S.style === 'march' || S.style === 'techno') && S.darkness > 0.78, motif: S.motif,
      half: sec.part === 'H', solo: sec.part === 'S', lastCell: lastCell };
    if (S.style === 'funk' && sec.part === 'X') ctx.dens = Math.max(ctx.dens, 0.8);
    var fifth = sc.indexOf(7);
    ctx.qDeg = fifth >= 0 ? fifth : 1;
    ctx.leadBase = fit(k.root, S.style === 'ambient' ? 67 : 60, S.style === 'ambient' ? 78 : 71);
    ctx.line = makeLine(ctx, IG.rng(S.key + '|line|' + sec.part));
    return ctx;
  }

  // ---------- Zellen (2 Takte) je Generator ----------
  function rowsToEvents(d, rows) {
    var out = [];
    rows.forEach(function (ri) { var row = d[DRUM_ROWS[ri]]; for (var s = 0; s < STEPS; s++) if (row[s] > 0) out.push({ step: s, len: 1, note: ri, vel: row[s] }); });
    return out;
  }
  function drumsHalf(ctx, r, d) {
    for (var s = 0; s < STEPS; s++) {
      var i = s % 16;
      if (i === 0) hit(d.kick, s, 1);
      if (i === 10 && r.chance(0.5)) hit(d.kick, s, 0.7);
      if (i === 8) hit(d.snare, s, 1);
      if (i % 2 === 0) hit(d.hat, s, i % 4 === 0 ? 0.6 : 0.42);
      if (i === 14 && r.chance(0.5)) { d.hat[s] = 0; hit(d.ohat, s, 0.55); }
      if (ctx.lineAcc[s] && r.chance(0.3)) hit(d.perc, s, 0.5);
      if (i === 12 && r.chance(0.3)) hit(d.tom, s, 0.55);
    }
  }
  function drumGrid(ctx, r) {
    var d = emptyDrums();
    ctx.lineAcc = ctx.line.map(function (c) { return c.acc; });
    if (ctx.half) drumsHalf(ctx, r, d);
    else if (ctx.role === 'BREAK' && ctx.style !== 'funk') drumsBreak(ctx, r, d);
    else ({ march: drumsMarch, techno: drumsTechno, funk: drumsFunk, ambient: drumsAmbient })[ctx.style](ctx, r, d);
    if (ctx.role === 'OUTRO' && ctx.style !== 'ambient') d.ohat = zeros();
    return d;
  }
  function percExtras(ctx, r, evs) {
    var s;
    if (ctx.style === 'funk' && ctx.dens > 0.45) { // Shaker
      evs = evs.filter(function (e) { return e.note !== 5; });
      for (s = 0; s < STEPS; s++) evs.push({ step: s, len: 1, note: 5, vel: s % 2 ? 0.22 : 0.38 });
    } else if (ctx.style === 'march' && ctx.role === 'PEAK') {
      [0, 8, 16, 24].forEach(function (x) { evs.push({ step: x, len: 1, note: 4, vel: 0.6 }); });
    } else if (ctx.style === 'techno' && r.chance(0.4)) evs.push({ step: 14, len: 1, note: 4, vel: 0.45 });
    return evs;
  }
  function thinHalf(evs) { // Halftime: nur Schwerpunkte, lange Töne
    var keep = evs.filter(function (e) { return e.step % 8 === 0 || e.vel >= 0.93; });
    byStep(keep).forEach(function (g, i, all) {
      var next = all[i + 1] ? all[i + 1][0].step : STEPS;
      g.forEach(function (e) { e.len = Math.max(e.len, Math.min(8, next - e.step)); });
    });
    return keep;
  }
  function riffRCell(ctx, r) { // zweite Gitarre: eigene Variation (Umkehrungen, Quint-Chugs, Lücken)
    var out = [];
    byStep(buildRiff(ctx, r)).forEach(function (g) {
      if (g.length >= 3) {
        var n = g[0].note;
        [n + 7, n + 12, n + 19].forEach(function (x) { if (x <= 67) out.push({ step: g[0].step, len: g[0].len, note: x, vel: g[0].vel }); });
      } else g.forEach(function (e) {
        if (r.chance(0.12)) return;
        out.push({ step: e.step, len: e.len, note: r.chance(0.3) && e.note + 7 <= 67 ? e.note + 7 : e.note, vel: e.vel * (0.9 + r() * 0.1) });
      });
    });
    return out;
  }
  function acidCell(ctx, r) {
    var out = [], offs = [0, 0, 12, 7, 3, 10, -2].filter(function (x) { return inScale(ctx.sc, x); });
    for (var s = 0; s < STEPS; s++) {
      if (!(s % 4 === 2 || r.chance(0.45 + 0.3 * ctx.dens))) continue;
      var base = fit(ctx.root + bassOff(chordAt(ctx, s)) + 12, 40, 55);
      out.push({ step: s, len: r.chance(0.25) ? 2 : 1, note: fit(base + r.pick(offs), 40, 67), vel: r.chance(0.3) ? 0.95 : 0.65 });
    }
    return setLens(out, 2);
  }
  function funkGtrCell(ctx, r) {
    var out = [];
    for (var s = 0; s < STEPS; s++) {
      var i = s % 4, t = chordIntervals(ctx, chordAt(ctx, s));
      var notes = t.map(function (x) { return fit(ctx.root + x, 55, 67); });
      if (i === 2 && r.chance(0.85)) notes.forEach(function (n) { out.push({ step: s, len: 1, note: n, vel: 0.8, art: 'accent' }); });
      else if ((i === 1 || i === 3) && r.chance(0.1 + 0.35 * ctx.dens)) notes.forEach(function (n) { out.push({ step: s, len: 1, note: n, vel: 0.3, art: 'mute' }); });
    }
    return out;
  }
  function stabsCell(ctx, r) {
    var out = [], steps;
    if (ctx.style === 'funk') steps = r.pick([[6, 14, 22, 27], [3, 10, 19, 26, 30], [7, 14, 23, 30], [2, 6, 18, 22, 28]]);
    else if (ctx.role === 'PEAK') steps = [0, 4, 6, 8, 16, 20, 22, 24];
    else steps = ctx.motif.on.filter(function (o) { return o < 16; }).concat([16, 24]);
    steps.forEach(function (s, i) {
      var t = chordIntervals(ctx, chordAt(ctx, s)), top, vs;
      if (ctx.style === 'funk') { top = fit(ctx.root + t[2], 66, 77); vs = [top, fit(ctx.root + t[1], top - 9, top - 1), fit(ctx.root + t[0], top - 12, top - 4)]; }
      else { top = fit(ctx.root + t[0], 64, 75); vs = [top, top - 5, top - 12]; } // Fanfare: Quarte + Oktave
      var len = ctx.style === 'funk' ? (r.chance(0.3) ? 2 : 1) : (s % 16 === 0 ? 3 : 2);
      vs.forEach(function (n) { out.push({ step: s, len: len, note: n, vel: i === 0 ? 0.95 : 0.8, art: i === 0 ? 'accent' : 'stacc' }); });
    });
    return out;
  }
  function soloLine(ctx, r, rg) {
    var out = [], m = ctx.motif, base = fit(ctx.root, rg[0], rg[0] + 11), d = 0, s, i;
    for (i = 0; i < m.on.length && m.on[i] < 8; i++) { out.push({ step: m.on[i], len: Math.min(m.len[i], 2), deg: m.deg[i], v: 0.9 }); d = m.deg[i]; }
    s = 8;
    while (s < 31) {
      var kind = r.pick(['run', 'run', 'leap', 'hold', 'rest']);
      if (kind === 'run') {
        var dir = r.chance(0.5) ? 1 : -1, n = r.int(3, 6);
        for (var k = 0; k < n && s < 32; k++) { d = clamp(d + dir, -3, 11); out.push({ step: s, len: 1, deg: d, v: k === 0 ? 0.9 : 0.72 }); s++; }
      } else if (kind === 'leap') { d = clamp(d + r.pick([3, 4, -3, 5, -4]), -3, 11); out.push({ step: s, len: 2, deg: d, v: 0.95 }); s += 2; }
      else if (kind === 'hold') { out.push({ step: s, len: 3, deg: d, v: 0.85 }); s += 4; }
      else s += 2;
    }
    return out.filter(function (e) { return e.step < STEPS; }).map(function (e) {
      return { step: e.step, len: Math.min(e.len, STEPS - e.step), note: fit(degreeMidi(base, ctx.sc, e.deg), rg[0], rg[1]), vel: vel(e.v) };
    });
  }
  function fluteCell(ctx, r) {
    var c2 = mixO(ctx, { role: 'BREAK' });
    return leadPhrase(c2, ctx.motif, r).map(function (e) {
      return { step: e.step, len: e.len, note: fit(degreeMidi(ctx.leadBase, ctx.sc, e.deg + 2), 62, 86), vel: vel(e.v * 0.85) };
    });
  }
  function tidOf(spec, ctx) {
    if (ctx && ctx.solo && spec.isSolo) return 'lead';
    if (spec.gen === 'stabs') return 'stab';
    if (spec.gen === 'timp' || spec.role === 'perc') return 'bass';
    if (spec.gen === 'keys') return ctx && ctx.style === 'techno' ? 'riff' : 'pad';
    return { bass: 'bass', riff: 'riff', lead: 'lead', pad: 'pad' }[spec.role] || 'lead';
  }
  function baseCell(S, spec, ctx, r) {
    var g = spec.gen, evs;
    if (ctx.solo && spec.isSolo) evs = soloLine(ctx, r, g === 'acid' ? [40, 67] : [60, 86]);
    else switch (g) {
      case 'kit': evs = rowsToEvents(drumGrid(ctx, r), [0, 1, 2, 3]); break;
      case 'perc': evs = percExtras(ctx, r, rowsToEvents(drumGrid(ctx, r), [4, 5])); break;
      case 'bass': evs = buildBass(ctx, r); break;
      case 'riffR': evs = riffRCell(ctx, r); break;
      case 'acid': evs = acidCell(ctx, r); break;
      case 'gtr': evs = funkGtrCell(ctx, r); break;
      case 'riffL': case 'clav': case 'stab': case 'drone': evs = buildRiff(ctx, r); break;
      case 'stabs': evs = stabsCell(ctx, r); break;
      case 'flute': evs = fluteCell(ctx, r); break;
      case 'pad': evs = buildPad(ctx, r); break;
      case 'strings': evs = spec.model && spec.model !== 'strings_ens' ? buildPad(ctx, r) : ensPad(ctx, RANGE.pad, r); break;
      case 'keys':
        if (spec.model) evs = ctx.style === 'techno' ? buildRiff(ctx, r) : [];
        else evs = ctx.style === 'techno' ? keysWriter(ctx, 'riff', 'piano', buildRiff(ctx, r), RANGE.riff, r) : keysWriter(ctx, 'pad', 'piano', [], RANGE.pad, r);
        break;
      case 'timp': evs = []; break;
      default: evs = buildLead(ctx, r); // lead, bell, hit, arp
    }
    if (ctx.half && (g === 'bass' || g === 'riffL' || g === 'riffR' || g === 'stab' || g === 'clav')) evs = thinHalf(evs);
    return evs.map(function (e) { var o = { step: e.step, len: e.len, note: e.note, vel: e.vel }; if (e.art) o.art = e.art; return o; });
  }

  // ---------- Variation ----------
  function diaShift(n, d, root, sc) {
    var list = [];
    for (var k = -20; k <= 30; k++) list.push(degreeMidi(root - 24, sc, k));
    var idx = -1;
    for (var i = 0; i < list.length; i++) if (list[i] <= n) idx = i;
    if (idx < 0) return n;
    var off = n - list[idx], j = clamp(idx + d, 0, list.length - 1);
    return list[j] + off;
  }
  function applyOp(op, evs, ctx, r, isDrums) {
    var occ = {};
    evs.forEach(function (e) { occ[Math.round(e.step)] = true; });
    if (op === 'ghost') {
      if (isDrums) {
        var n = r.int(2, 4);
        for (var i = 0; i < n; i++) { var s = r.pick([1, 3, 5, 7, 9, 11, 13, 15]) + (r.chance(0.5) ? 16 : 0); evs.push({ step: s, len: 1, note: 1, vel: 0.16 + r() * 0.12 }); }
      } else {
        var cand = evs.filter(function (e) { return e.len >= 2 && !occ[e.step + 1]; });
        for (var j = 0; j < Math.min(2, cand.length); j++) { var c = r.pick(cand); evs.push({ step: c.step + 1, len: 1, note: c.note, vel: 0.3, art: 'mute' }); }
      }
      return evs;
    }
    if (op === 'omit') {
      var drop = {};
      byStep(evs).forEach(function (g) { if (g[0].step !== 0 && g[0].vel < 0.85 && r.chance(0.25)) drop[g[0].step] = true; });
      return evs.filter(function (e) { return !drop[e.step] || (isDrums && e.note === 0); });
    }
    if (op === 'shift') { // Vorziehen (Antizipation)
      byStep(evs).forEach(function (g) {
        var s0 = g[0].step;
        if (s0 % 8 === 0 && s0 > 0 && !occ[s0 - 1] && r.chance(0.5)) g.forEach(function (e) { if (!(isDrums && e.note === 0)) { e.step = s0 - 1; e.len += 1; } });
      });
      return evs;
    }
    if (isDrums) return evs;
    if (op === 'octave') { evs.forEach(function (e) { if (e.step >= 16) e.note += e.note + 12 <= 88 ? 12 : -12; }); return evs; }
    if (op === 'seq') { var dd = r.pick([1, -1, 2]); evs.forEach(function (e) { if (e.step >= 16) e.note = diaShift(e.note, dd, ctx.root, ctx.sc); }); return evs; }
    if (op === 'answer') {
      var first = evs.filter(function (e) { return e.step < 16; });
      if (!first.length) return evs;
      var ans = first.map(function (e) { var o = { step: e.step + 16, len: e.len, note: e.note, vel: e.vel * 0.95 }; if (e.art) o.art = e.art; return o; });
      var last = ans[ans.length - 1], tonic = fit(ctx.root, last.note - 6, last.note + 6);
      ans.forEach(function (e) { if (e.step === last.step) e.note = tonic; });
      return first.concat(ans);
    }
    return evs;
  }
  // Fill am Phrasenende mit Mikrotiming (Triolen, 32tel, Flams)
  function drumFill(evs, len, type, r) {
    var start = STEPS - len, out = evs.filter(function (e) { return e.step < start || e.note === 0; }), k, n;
    if (type === 'trip') {
      n = Math.round(len * 3 / 2);
      for (k = 0; k < n; k++) out.push({ step: r4(start + k * 2 / 3), len: 0.5, note: k >= n - 3 ? 4 : 1, vel: 0.4 + 0.55 * k / Math.max(1, n - 1) });
    } else if (type === 'r32') {
      for (k = start; k < STEPS - 2; k++) out.push({ step: k, len: 1, note: 1, vel: 0.4 + 0.3 * (k - start) / len });
      for (k = 0; k < 4; k++) out.push({ step: STEPS - 2 + k * 0.5, len: 0.5, note: 1, vel: 0.7 + k * 0.08 });
    } else if (type === 'toms') {
      for (k = start; k < STEPS; k++) out.push({ step: k, len: 1, note: k >= start + len / 2 ? 4 : 1, vel: 0.55 + 0.4 * (k - start) / len });
    } else if (type === 'flam') {
      for (k = start; k < STEPS; k += 2) { out.push({ step: r4(k - 0.25), len: 0.25, note: 1, vel: 0.35 }); out.push({ step: k, len: 1, note: 1, vel: 0.7 + 0.3 * (k - start) / len }); }
    } else {
      for (k = start; k < STEPS; k++) out.push({ step: k, len: 1, note: 1, vel: 0.35 + 0.62 * (k - start) / Math.max(1, len - 1) });
    }
    return out.filter(function (e) { return e.step >= 0; });
  }
  var FILL_TYPES = { march: ['roll', 'toms', 'flam', 'r32'], techno: ['roll', 'r32', 'roll'], funk: ['toms', 'trip', 'flam'], ambient: ['toms'] };

  function variedCell(S, spec, sec, cellIdx) {
    var mk = spec.gen + '|' + (spec.model || '') + '|' + (spec.isSolo ? 's' : '') + '|' + sec.i + '|' + cellIdx;
    if (S.memo[mk]) return S.memo[mk];
    var ctx = cellCtx(S, sec, cellIdx, spec);
    var baseKey = (S.salt || S.key) + '|' + spec.gen + '|' + sec.part + (ctx.lastCell ? '|e' : '');
    var evs = baseCell(S, spec, ctx, IG.rng(baseKey));
    var isDrums = spec.kind === 'drums';
    var rv = IG.rng(baseKey + '|v|' + sec.rep + '|' + cellIdx);
    var p = (sec.rep === 0 && cellIdx === 0) ? 0 : 0.3 + 0.15 * Math.min(sec.rep, 2) + 0.1 * S.intensity + (cellIdx % 2 ? 0.12 : 0);
    var ops = OPS[spec.gen] || [];
    if (ops.length && rv() < p) {
      evs = applyOp(rv.pick(ops), evs, ctx, rv, isDrums);
      if (rv() < p * 0.4) evs = applyOp(rv.pick(ops), evs, ctx, rv, isDrums);
    }
    if (spec.gen === 'kit') {
      var phrase = sec.bars >= 12 ? 8 : 4, endBar = (cellIdx + 1) * 2;
      var atEnd = ctx.lastCell, atPhrase = endBar % phrase === 0;
      if ((atEnd || atPhrase) && sec.part !== 'I' && !(S.style === 'ambient' && !atEnd)) {
        var fl = atEnd ? (ctx.dens > 0.55 && rv.chance(0.6) ? 8 : 4) : rv.pick([2, 4, 2]);
        evs = drumFill(evs, fl, rv.pick(FILL_TYPES[S.style]), rv);
      }
    }
    if (spec.model) {
      var steps = evs.map(function (e) { return { step: Math.round(e.step), len: Math.max(1, Math.round(e.len)), note: e.note, vel: e.vel, art: e.art }; });
      evs = idiom(ctx, tidOf(spec, ctx), spec.model, steps, IG.rng(baseKey + '|ac|' + spec.model));
    } else evs.forEach(function (e) { delete e.art; });
    evs = evs.filter(function (e) { return e.step >= 0 && e.step < STEPS; });
    S.memo[mk] = evs;
    return evs;
  }
  function barEvents(S, spec, sec, barInSec) {
    var cell = variedCell(S, spec, sec, Math.floor(barInSec / 2)), h = (barInSec % 2) * SPB;
    return cell.filter(function (e) { return e.step >= h && e.step < h + SPB; }).map(function (e) {
      var o = { t: e.step - h, len: e.len, note: e.note, vel: e.vel }; if (e.art) o.art = e.art; return o;
    });
  }
  // Inhalt einer beliebigen Zeitspanne (absolute Schritte) aus den Formteilen
  function spanEvents(S, spec, t0, t1) {
    var out = [];
    for (var bar = Math.floor(t0 / SPB); bar * SPB < t1 && bar < S.total; bar++) {
      var sec = sectionAtBar(S, bar);
      barEvents(S, spec, sec, bar - sec.start).forEach(function (e) {
        var t = bar * SPB + e.t;
        if (t >= t0 && t < t1) { var o = { t: t - t0, len: e.len, note: e.note, vel: e.vel }; if (e.art) o.art = e.art; out.push(o); }
      });
    }
    return out;
  }
  function pickupEvents(S, spec, sec, p) {
    var ctx = cellCtx(S, sec, 0, spec);
    if (spec.kind === 'drums') {
      var out = [];
      for (var k = 0; k < p; k++) out.push({ t: k, len: 1, note: k === p - 1 && p > 2 ? 4 : 1, vel: 0.4 + 0.5 * k / Math.max(1, p - 1) });
      return out;
    }
    var first = barEvents(S, spec, sec, 0).filter(function (e) { return e.t < 2; });
    var target = first.length ? first[first.length - 1].note : fit(ctx.root, spec.role === 'bass' ? 36 : 62, spec.role === 'bass' ? 47 : 73);
    if (spec.role === 'bass') { var b = { t: p - 1, len: 1, note: target - 1 >= 28 ? target - 1 : target + 1, vel: 0.75 }; if (spec.model) b.art = 'slide'; return [b]; }
    return [{ t: 0, len: 2, note: diaShift(target, -2, ctx.root, ctx.sc), vel: 0.7 }, { t: 2, len: p - 2, note: diaShift(target, -1, ctx.root, ctx.sc), vel: 0.8 }];
  }

  // ---------- Clip-Planung ----------
  function splitBars(n, prefs, r) {
    var out = [], g = 0;
    while (n > 0 && g++ < 64) {
      var c = prefs.filter(function (p) { return p <= n; });
      var L = c.length ? r.pick(c) : n;
      out.push(L); n -= L;
    }
    return out;
  }
  function planSegments(S, specs) {
    var present = {}, segs = {};
    specs.forEach(function (s) { present[s.gen] = true; segs[s.gen] = []; });
    var actives = S.sections.map(function (sec) {
      var lay = LAYERS[S.style][sec.part];
      return lay ? lay.filter(function (g) { return present[g]; }) : specs.map(function (s) { return s.gen; }).filter(function (g) { return g !== 'vox' && g !== 'fx'; });
    });
    specs.forEach(function (spec) {
      if (spec.gen === 'vox' || spec.gen === 'fx') return;
      var g = spec.gen, lastEnd = 0;
      S.sections.forEach(function (sec, si) {
        var list = actives[si], idx = list.indexOf(g);
        if (idx < 0) return;
        var prevOn = si > 0 && actives[si - 1].indexOf(g) >= 0, nextOn = si + 1 < S.sections.length && actives[si + 1].indexOf(g) >= 0;
        var n = list.length, entry = 0, exit = sec.bars, rr = IG.rng(S.key + '|seg|' + g + '|' + si);
        if (!prevOn && (sec.part === 'I' || sec.part === 'U') && idx > 0) entry = Math.min(sec.bars - 2, 2 * Math.round(idx * sec.bars / (n + 0.5) / 2));
        else if (!prevOn && sec.bars >= 8 && rr.chance(0.25)) entry = rr.pick([1, 2]);
        if (sec.part === 'O' && idx > 0) exit = Math.max(entry + 1, sec.bars - Math.round(idx * sec.bars / (n + 1)));
        entry = Math.max(0, entry);
        var spans = [[entry, exit]];
        if (LEADLIKE.indexOf(g) >= 0 && /[ABP]/.test(sec.part) && exit - entry >= 8 && rr.chance(0.5)) { // Atem-/Phrasenpause
          var mid = entry + rr.pick([4, 6]), gap = rr.pick([1, 2]);
          if (mid + gap < exit) spans = [[entry, mid], [mid + gap, exit]];
        }
        var startStep = (sec.start + entry) * SPB;
        if (!prevOn && entry === 0 && si > 0 && ['kit', 'lead', 'bass', 'stabs', 'bell', 'arp'].indexOf(g) >= 0 && rr.chance(0.45)) { // Auftakt
          var p = spec.kind === 'drums' ? rr.pick([2, 4]) : (spec.role === 'bass' ? 2 : 4);
          if (startStep - p >= lastEnd) segs[g].push({ start: startStep - p, len: p, pickup: true, sec: sec });
        }
        spans.forEach(function (sp) {
          var at = sp[0];
          splitBars(sp[1] - sp[0], CLIP_PREFS[g] || [4], rr).forEach(function (L) {
            segs[g].push({ start: (sec.start + at) * SPB, len: L * SPB, sec: sec }); at += L;
          });
        });
        var lastSeg = segs[g][segs[g].length - 1];
        if (!nextOn && exit === sec.bars && si + 1 < S.sections.length && ['pad', 'strings', 'drone', 'keys', 'bell'].indexOf(g) >= 0 && rr.chance(0.6)) { // Überhang
          var o = Math.min(rr.pick([1, 2]), S.sections[si + 1].bars - 1);
          if (o > 0 && lastSeg && !lastSeg.pickup && lastSeg.len / SPB + o <= 8) lastSeg.over = o;
        }
        if (lastSeg) lastEnd = lastSeg.start + lastSeg.len + (lastSeg.over || 0) * SPB;
      });
    });
    return segs;
  }
  function segEvents(S, spec, seg) {
    if (seg.pickup) return pickupEvents(S, spec, seg.sec, seg.len);
    var evs = spanEvents(S, spec, seg.start, seg.start + seg.len);
    if (seg.over) { // letzte Klänge in den nächsten Teil halten
      var end = seg.len, ring = evs.filter(function (e) { return e.t + e.len >= end - 0.01; });
      if (!ring.length && evs.length) { var lt = evs[evs.length - 1].t; ring = evs.filter(function (e) { return e.t === lt; }); }
      ring.forEach(function (e) { e.len = end + seg.over * SPB - 1 - e.t; e.vel = vel(e.vel * 0.9); });
    }
    return evs;
  }

  // ---------- Pool / IDs ----------
  function idGen(song) {
    var max = {};
    function scan(id) { var m = /^([a-z]+)(\d+)$/.exec(String(id)); if (m) max[m[1]] = Math.max(max[m[1]] || 0, +m[2]); }
    (song.tracks || []).forEach(function (t) { scan(t.id); (t.clips || []).forEach(function (c) { scan(c.id); }); });
    Object.keys(song.pool || {}).forEach(scan);
    (song.scenes || []).forEach(function (s) { scan(s.id); });
    (song.groups || []).forEach(function (g) { scan(g.id); });
    return function (p) { max[p] = (max[p] || 0) + 1; return p + max[p]; };
  }
  function cleanNotes(evs, len, isDrums) {
    var out = [];
    evs.forEach(function (e) {
      var t = r4(e.t); if (!(t >= 0 && t < len)) return;
      var l = r4(Math.min(Math.max(e.len, 0.25), len - t)); if (!(l > 0)) return;
      var n = Math.round(e.note); n = isDrums ? clamp(n, 0, 5) : clamp(n, 0, 127);
      var o = { t: t, len: l, note: n, vel: vel(e.vel) };
      if (e.art && e.art !== 'norm') o.art = e.art;
      out.push(o);
    });
    var seen = {};
    out = out.filter(function (e) { var k = e.t + ':' + e.note; if (seen[k]) return false; seen[k] = 1; return true; });
    return out.sort(function (a, b) { return a.t - b.t || a.note - b.note; });
  }
  function breatheAbs(notes) { // Bläser: keine Phrase länger als 24 Schritte ohne Lücke (absolut im Clip)
    var out = [], ps = 0, pe = -1;
    notes.slice().sort(function (a, b) { return a.t - b.t; }).forEach(function (e0) {
      var e = mixO(e0, {}); e.len = Math.min(e.len, 22);
      if (e.t > pe + 1e-6) ps = e.t;
      else if (e.t + e.len - ps > 24) {
        out = out.filter(function (o) { if (o.t + o.len > e.t - 1) o.len = r4(e.t - 1 - o.t); return o.len >= 0.5; });
        ps = e.t;
      }
      out.push(e); pe = Math.max(e.t + e.len, ps);
      out.forEach(function (o) { if (o.t + o.len > pe) pe = o.t + o.len; });
    });
    return out;
  }
  function isWind(m) { return !!(m && MODELS[m] && MODELS[m].f === 'wind'); }
  function poolPut(song, cache, nid, trackId, kind, len, notes) {
    var ck = trackId + '#' + kind + '|' + len + '|' + JSON.stringify(notes);
    if (cache && cache[ck]) return cache[ck];
    var id = nid('p');
    song.pool[id] = { len: len, kind: kind, notes: notes };
    if (cache) cache[ck] = id;
    return id;
  }

  // ---------- Vox & FX ----------
  function voxSegs(S, r) {
    var out = [], pr = { march: 0.85, techno: 0.5, funk: 0.6, ambient: 0 }[S.style];
    S.sections.forEach(function (sec) {
      if (!/[ABHP]/.test(sec.part)) return;
      if (!r.chance(sec.rep === 0 && sec.part === 'A' ? Math.min(1, pr + 0.15) : pr)) return;
      var ctx = cellCtx(S, sec, 0, null), rr = IG.rng(S.key + '|vox|' + sec.i);
      var ev2 = buildVox(ctx, rr).map(function (e) { return { t: e.step, len: e.len, note: e.note, vel: e.vel }; });
      if (sec.part === 'P' && rr.chance(0.6)) ev2.push({ t: 16, len: 6, note: rr.int(0, 5), vel: 0.9 });
      var bars = sec.bars >= 4 ? 2 : 1;
      ev2 = ev2.filter(function (e) { return e.t < bars * SPB; });
      if (ev2.length) out.push({ start: sec.start * SPB, len: bars * SPB, notes: ev2, name: 'Ruf' });
    });
    return out;
  }
  function fxSegs(S, r) {
    var out = [], lastEnd = 0, secs = S.sections;
    secs.forEach(function (sec, i) {
      var k = keyAtT(S.song, sec.start * SPB), next = secs[i + 1];
      if (i === 0 && (S.style === 'ambient' || S.style === 'techno') && sec.bars >= 4) {
        var L = Math.min(sec.bars - 2, 8) * SPB;
        out.push({ start: 0, len: L, notes: [{ t: 0, len: L - 1, note: fit(k.root + 19, 60, 76), vel: 0.5 }], name: 'Sweep', type: 'sweep' });
        lastEnd = L;
      }
      if (next && (/[AP]/.test(next.part) || (next.part === 'U' && sec.part === 'X'))) { // Riser in Steigerungen
        var R = Math.min(sec.bars, r.pick([2, 4])), st = (sec.start + sec.bars - R) * SPB;
        if (st >= lastEnd) {
          var nk = keyAtT(S.song, next.start * SPB);
          out.push({ start: st, len: R * SPB, notes: [{ t: 0, len: R * SPB - 1, note: fit(nk.root + 24, 60, 76), vel: 0.8 }, { t: R * 8, len: R * 8 - 1, note: fit(nk.root + 31, 64, 84), vel: 0.6 }], name: 'Riser', type: 'riser' });
          lastEnd = st + R * SPB;
        }
      }
      if (i > 0 && /[AP]/.test(sec.part) && (sec.part === 'P' || r.chance(0.7)) && sec.start * SPB >= lastEnd) { // Impact
        out.push({ start: sec.start * SPB, len: SPB, notes: [{ t: 0, len: 12, note: fit(k.root, 36, 47), vel: 1 }, { t: 0, len: 2, note: fit(k.root + 36, 72, 90), vel: 0.7 }], name: 'Impact', type: 'impact' });
        lastEnd = (sec.start + 1) * SPB;
      }
    });
    return out;
  }

  // ---------- Automation ----------
  function addLane(owner, target, pts) {
    if (!pts.length) return;
    pts.sort(function (a, b) { return a.t - b.t; });
    var clean = [];
    pts.forEach(function (p) {
      var q = { t: r4(Math.max(0, p.t)), v: r4(clamp(p.v, 0, 1)) }; if (p.curve) q.curve = p.curve;
      if (clean.length && clean[clean.length - 1].t === q.t) clean[clean.length - 1] = q; else clean.push(q);
    });
    owner.automation = owner.automation || [];
    owner.automation.push({ target: target, points: clean });
  }
  function automate(song, S, specs, tracks, fxInfo) {
    var secs = S.sections, end = S.total * SPB;
    var brk = secs.filter(function (s) { return s.part === 'X' || s.part === 'H'; });
    var peak = secs.filter(function (s) { return s.part === 'P'; })[0];
    var outro = secs[secs.length - 1];
    var firstMain = secs.filter(function (s) { return /[ABP]/.test(s.part); })[0] || secs[0];
    tracks.forEach(function (tr, i) {
      var spec = specs[i];
      if (!tr.clips.length) return;
      var t0 = tr.clips[0].start, lc = tr.clips[tr.clips.length - 1], tEnd = lc.start + lc.len;
      var cut = tr.device === 'synth' ? 'filter.cutoff' : (tr.device === 'rompler' ? 'flt.cutoff' : null);
      if (cut && hasParam(tr.device, cut) && ['bass', 'pad', 'acid', 'drone', 'arp', 'lead', 'stab'].indexOf(spec.gen) >= 0) { // Filterfahrten
        var b = normParam(tr.device, tr.preset, tr.params, cut, 0.5), pts = [];
        var lo = clamp(b - 0.22, 0, 1), hi = clamp(b + (spec.gen === 'acid' ? 0.3 : 0.15), 0, 1);
        pts.push({ t: t0, v: lo, curve: 'exp' });
        if (firstMain.start * SPB > t0) pts.push({ t: firstMain.start * SPB, v: b });
        brk.forEach(function (s) { pts.push({ t: s.start * SPB, v: lo }); pts.push({ t: (s.start + s.bars) * SPB - 1, v: b, curve: 'exp' }); });
        if (spec.gen === 'acid') secs.forEach(function (s) { if (s.part === 'S' || s.part === 'B') { pts.push({ t: s.start * SPB, v: b }); pts.push({ t: (s.start + s.bars) * SPB - 2, v: hi, curve: 'exp' }); } });
        if (peak) { pts.push({ t: peak.start * SPB, v: hi }); pts.push({ t: (peak.start + peak.bars) * SPB - 1, v: hi }); }
        if (outro !== peak) pts.push({ t: end - 1, v: lo });
        addLane(tr, 'param:' + cut, pts.filter(function (p) { return p.t >= 0 && p.t < end; }));
      }
      if ((spec.gen === 'pad' || spec.gen === 'drone' || spec.gen === 'strings') && t0 < SPB * 8) { // Einblenden
        addLane(tr, 'volume', [{ t: t0, v: 0 }, { t: t0 + SPB * Math.min(4, secs[0].bars), v: tr.volume, curve: 'exp' }].concat(
          tEnd >= end - SPB ? [{ t: outro.start * SPB, v: tr.volume }, { t: end - 1, v: 0 }] : []));
      } else if (tEnd >= end - SPB) { // Ausblenden am Ende
        addLane(tr, 'volume', [{ t: outro.start * SPB, v: tr.volume }, { t: end - 1, v: 0 }]);
      }
      if (LEADLIKE.indexOf(spec.gen) >= 0 || spec.gen === 'pad' || spec.gen === 'strings') { // Hall-Schwaden vor Breaks
        var h = tr.sends.hall, hp = [];
        brk.forEach(function (s) {
          if (s.start < 2) return;
          hp.push({ t: (s.start - 2) * SPB, v: h }); hp.push({ t: s.start * SPB, v: Math.min(1, h + 0.4), curve: 'exp' });
          hp.push({ t: (s.start + s.bars) * SPB - 1, v: Math.min(1, h + 0.3) }); hp.push({ t: (s.start + s.bars) * SPB, v: h });
        });
        if (hp.length) addLane(tr, 'send.hall', hp);
      }
      if (spec.gen === 'fx') {
        var fp = [], pp = [], fz = [];
        fxInfo.forEach(function (f) {
          if (f.type === 'impact') { fp.push({ t: f.start, v: 0.7 }); fp.push({ t: f.start + SPB - 1, v: 0.2 }); return; }
          fp.push({ t: f.start, v: 0.12, curve: 'exp' }); fp.push({ t: f.start + f.len - 1, v: 0.9 });
          fz.push({ t: f.start, v: 0.1, curve: 'exp' }); fz.push({ t: f.start + f.len - 1, v: 0.85 });
          for (var x = 0, k = 0; x < f.len - 1; x += SPB / 2, k++) pp.push({ t: f.start + x, v: k % 2 ? 0.8 : 0.2 });
          pp.push({ t: f.start + f.len - 1, v: 0.5 });
        });
        if (hasParam(tr.device, 'filter.cutoff') && fp.length) addLane(tr, 'param:filter.cutoff', fp);
        if (pp.length) addLane(tr, 'pan', pp);
        if (tr.fx.length && tr.fx[0].type === 'filter' && fz.length) addLane(tr, 'fx:0:cutoff', fz);
      }
    });
    var m = song.master; // Master: Drive/Grit zum Finale, Hall im Break
    if (peak) {
      var ps = peak.start * SPB, pe = (peak.start + peak.bars) * SPB;
      addLane(m, 'drive', [{ t: Math.max(0, ps - 2 * SPB), v: m.drive }, { t: ps, v: m.drive + 0.15 }, { t: pe - 1, v: m.drive + 0.15 }, { t: pe, v: m.drive }]);
      addLane(m, 'grit', [{ t: Math.max(0, ps - 2 * SPB), v: m.grit }, { t: ps, v: m.grit + 0.2 }, { t: pe, v: m.grit }]);
    }
    if (brk.length) {
      var rp = [];
      brk.forEach(function (s) { rp.push({ t: Math.max(0, s.start * SPB - SPB), v: m.reverb }); rp.push({ t: s.start * SPB, v: m.reverb + 0.25 }); rp.push({ t: (s.start + s.bars) * SPB - 1, v: m.reverb + 0.25 }); rp.push({ t: (s.start + s.bars) * SPB, v: m.reverb }); });
      addLane(m, 'reverb', rp);
    }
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
    var acoustic = clamp(num(opts.acoustic, 0.35), 0, 1);
    var key = seed + '|' + style, r = IG.rng(key + '|song'), br = STYLES[style].bpm;
    var bpmRand = r.int(br[0], br[1]);
    var bpm = (opts.bpm !== undefined && opts.bpm !== null && opts.bpm !== '' && isFinite(+opts.bpm))
      ? clamp(Math.round(+opts.bpm), 40, 240) : clamp(bpmRand + Math.round((intensity - 0.5) * 4), br[0], br[1]);
    var scaleName = pickScale(r, cfg, darkness);
    if (!scales()[scaleName]) scaleName = 'minor';
    var root = r.int(33, Math.max(36, 43 - Math.round(darkness * 6)));
    var swing = Math.round((cfg.swing[0] + r() * (cfg.swing[1] - cfg.swing[0])) * 100) / 100;

    var secs = planForm(style, bpm, IG.rng(key + '|form'));
    var total = secs[secs.length - 1].start + secs[secs.length - 1].bars;
    var song = {
      version: 2, title: makeTitle(IG.rng(key + '|title')), seed: seed, style: style, swing: swing,
      gen: { version: 2, intensity: intensity, darkness: darkness, acoustic: acoustic, tracks: {} },
      lengthBars: total,
      tempo: planTempo(style, secs, bpm, IG.rng(key + '|tempo'), total),
      keys: planKeys(style, secs, root, scaleName, IG.rng(key + '|keys')),
      markers: secs.map(function (s) { return { t: s.start * SPB, label: s.label, kind: s.kind }; }),
      master: {
        drive: r4(clamp(cfg.master.drive + (intensity - 0.5) * 0.2 + darkness * 0.05, 0, 0.8)),
        reverb: r4(clamp(cfg.master.reverb + (darkness - 0.5) * 0.1, 0, 0.7)),
        delay: style === 'ambient' ? 0.45 : 0.3, grit: style === 'march' ? 0.6 : (style === 'techno' ? 0.5 : 0.35),
        tape: style === 'funk' ? 0.55 : 0.4, width: style === 'ambient' ? 0.7 : 0.5,
        pump: style === 'techno' ? 0.5 : (style === 'ambient' ? 0.1 : 0.3), humanize: style === 'funk' ? 0.65 : (style === 'techno' ? 0.25 : 0.5),
        automation: []
      },
      tracks: [], groups: [], pool: {}, scenes: []
    };
    var nid = idGen(song);
    var specs = planTracks(style, acoustic, darkness, IG.rng(key + '|tracks'));
    var soloG = SOLO_GEN[style];
    if (soloG === 'flute' && !specs.some(function (s) { return s.gen === 'flute'; })) soloG = 'bell';
    specs.forEach(function (s) { s.isSolo = s.gen === soloG; });
    song.gen.solo = soloG;
    var groupIds = {};
    if (specs.some(function (s) { return s.group === 'D'; })) { groupIds.D = nid('g'); song.groups.push({ id: groupIds.D, name: 'Drums', volume: 0.9, pan: 0, mute: false, solo: false, fx: [], out: 'master' }); }
    if (specs.some(function (s) { return s.group === 'G'; })) { groupIds.G = nid('g'); song.groups.push({ id: groupIds.G, name: 'Gitarren', volume: 0.85, pan: 0, mute: false, solo: false, fx: [], out: 'master' }); }

    var S = songCtx(song, '');
    var segs = planSegments(S, specs);
    var cache = {}, fxInfo = [];
    var tracks = specs.map(function (spec) {
      var id = nid('t');
      song.gen.tracks[id] = spec.gen;
      var tr = { id: id, name: spec.name, role: spec.role, kind: spec.kind, device: spec.device, preset: spec.preset, params: spec.params, fx: spec.fx,
        volume: spec.volume, pan: spec.pan, mute: false, solo: false, sends: spec.sends, out: spec.group ? groupIds[spec.group] : 'master',
        color: spec.gen === 'riffR' ? '#c4902f' : ROLE_COLOR[spec.role], clips: [], automation: [] };
      var list;
      if (spec.gen === 'vox') list = voxSegs(S, IG.rng(key + '|voxsegs'));
      else if (spec.gen === 'fx') { list = fxSegs(S, IG.rng(key + '|fxsegs')); fxInfo = list; }
      else list = segs[spec.gen] || [];
      list.forEach(function (sg) {
        var len = sg.len + (sg.over || 0) * SPB;
        if (sg.start + len > total * SPB) len = total * SPB - sg.start;
        if (len <= 0) return;
        var raw = sg.notes || segEvents(S, spec, sg);
        if (isWind(spec.model)) raw = breatheAbs(raw);
        var notes = cleanNotes(raw, len, spec.kind === 'drums');
        if (!notes.length) return;
        var clip = { id: nid('c'), pool: poolPut(song, cache, nid, id, spec.kind, len, notes), start: sg.start, len: len, offset: 0,
          name: sg.name || (sg.pickup ? 'Auftakt' : sg.sec.label) };
        tr.clips.push(clip);
      });
      tr.clips.sort(function (a, b) { return a.start - b.start; });
      for (var i = 0; i + 1 < tr.clips.length; i++) if (tr.clips[i].start + tr.clips[i].len > tr.clips[i + 1].start) tr.clips[i].len = tr.clips[i + 1].start - tr.clips[i].start;
      tr.clips = tr.clips.filter(function (c) { return c.len > 0; });
      return tr;
    });
    song.tracks = tracks;
    automate(song, S, specs, tracks, fxInfo);
    var nameCount = {}; // Szenen: je Formteil eine
    S.sections.forEach(function (sec) {
      var a = sec.start * SPB, b = a + sec.bars * SPB, slots = {}, maxLen = 0;
      tracks.forEach(function (tr) {
        var best = null;
        tr.clips.forEach(function (c) { if (c.start >= a && c.start < b && c.len >= SPB && (!best || c.len > best.len)) best = c; });
        if (best) { slots[tr.id] = best.pool; maxLen = Math.max(maxLen, song.pool[best.pool].len); }
      });
      nameCount[sec.label] = (nameCount[sec.label] || 0) + 1;
      song.scenes.push({ id: nid('s'), name: sec.label + (nameCount[sec.label] > 1 ? ' ' + nameCount[sec.label] : ''),
        bars: clamp(Math.ceil(maxLen / SPB) || 4, 1, 8), slots: slots });
    });
    if (IG.Song && typeof IG.Song.normalize === 'function') song = IG.Song.normalize(song) || song;
    return song;
  }

  // ---------- Teil-Generierung ----------
  function specFromTrack(song, tr) {
    var gen = (song.gen && song.gen.tracks && song.gen.tracks[tr.id]) || ROLE_GEN[tr.role] || 'lead';
    var kind = tr.kind === 'drums' ? 'drums' : 'notes';
    if (kind === 'drums' && gen !== 'kit' && gen !== 'perc') gen = tr.role === 'perc' ? 'perc' : 'kit';
    if (kind === 'notes' && (gen === 'kit' || gen === 'perc')) gen = 'lead';
    var model = null;
    if (tr.device === 'acoustic') {
      model = tr.params && tr.params.model;
      if (!MODELS[model]) { for (var m in AC_PRESET) if (AC_PRESET[m] === tr.preset) { model = m; break; } }
      if (!MODELS[model]) model = 'piano';
    }
    var soloG = (song.gen && song.gen.solo) || SOLO_GEN[CFG[song.style] ? song.style : 'march'];
    return { gen: gen, role: tr.role || 'lead', kind: kind, device: tr.device, preset: tr.preset, model: model, isSolo: gen === soloG };
  }
  function clipEvents(song, clip) { // Pool-Inhalt mit Offset/Loop aufgelöst, relativ zum Clip
    var p = song.pool && song.pool[clip.pool]; if (!p || !(p.len > 0)) return [];
    var off = num(clip.offset, 0), out = [];
    for (var base = -Math.floor(off / p.len) * p.len; base - off < clip.len; base += p.len) {
      p.notes.forEach(function (e) {
        var t = base + e.t - off;
        if (t >= 0 && t < clip.len) { var o = { t: t, len: Math.min(e.len, clip.len - t), note: e.note, vel: e.vel }; if (e.art) o.art = e.art; out.push(o); }
      });
    }
    return out;
  }
  function variationOf(S, spec, evs, clip, seed) {
    var out = [], isDrums = spec.kind === 'drums', ops = OPS[spec.gen] && OPS[spec.gen].length ? OPS[spec.gen] : ['omit', 'shift'];
    for (var w = 0; w * STEPS < clip.len; w++) {
      var w0 = w * STEPS, rr = IG.rng(seed + '|var|' + clip.id + '|' + w);
      var bar = Math.floor((clip.start + w0) / SPB), sec = sectionAtBar(S, bar);
      var ctx = cellCtx(S, sec, Math.floor((bar - sec.start) / 2), spec);
      var cell = evs.filter(function (e) { return e.t >= w0 && e.t < w0 + STEPS; }).map(function (e) { var o = { step: e.t - w0, len: e.len, note: e.note, vel: e.vel }; if (e.art) o.art = e.art; return o; });
      cell = applyOp(rr.pick(ops), cell, ctx, rr, isDrums);
      if (rr.chance(0.5)) cell = applyOp(rr.pick(ops), cell, ctx, rr, isDrums);
      if (spec.gen === 'kit' && (w + 1) * STEPS >= clip.len && clip.len >= 8) cell = drumFill(cell, Math.min(rr.pick([2, 4]), clip.len - w0), rr.pick(FILL_TYPES[S.style]), rr);
      if (spec.model && MODELS[spec.model].f === 'wind') {
        cell = idiom(ctx, tidOf(spec, ctx), spec.model, cell.map(function (e) { return { step: Math.round(e.step), len: Math.max(1, Math.round(e.len)), note: e.note, vel: e.vel, art: e.art }; }), rr);
      } else if (spec.model) {
        var rgm = modelRange(tidOf(spec, ctx), spec.model);
        cell.forEach(function (e) { e.note = fitIn(e.note, rgm); });
      } else if (!isDrums) cell.forEach(function (e) { delete e.art; });
      cell.forEach(function (e) { var o = { t: w0 + e.step, len: e.len, note: e.note, vel: e.vel }; if (e.art) o.art = e.art; out.push(o); });
    }
    return out;
  }
  function gcPool(song) {
    var used = {};
    song.tracks.forEach(function (t) { (t.clips || []).forEach(function (c) { used[c.pool] = 1; }); });
    (song.scenes || []).forEach(function (s) { for (var k in (s.slots || {})) used[s.slots[k]] = 1; });
    Object.keys(song.pool).forEach(function (k) { if (!used[k]) delete song.pool[k]; });
  }
  // regenerate(song, { track?, clip?, range?:{t0,t1}, mode:"new"|"variation", seed }) – ersetzt nur das Gewünschte
  function regenerate(song, opts) {
    opts = opts || {};
    if (!song || !Array.isArray(song.tracks)) return song;
    song.pool = song.pool || {};
    var mode = opts.mode === 'variation' ? 'variation' : 'new';
    var seed = (opts.seed === undefined || opts.seed === null || opts.seed === '') ? randomSeed() : String(opts.seed);
    var S = songCtx(song, mode === 'new' ? seed : '');
    var nid = idGen(song);
    var rg = opts.range && isFinite(+opts.range.t0) && isFinite(+opts.range.t1) && +opts.range.t1 > +opts.range.t0 ? { t0: +opts.range.t0, t1: +opts.range.t1 } : null;
    var targets = [];
    song.tracks.forEach(function (tr) {
      if (opts.track && tr.id !== opts.track) return;
      (tr.clips || []).forEach(function (c) {
        if (opts.clip && c.id !== opts.clip) return;
        if (rg && (c.start + c.len <= rg.t0 || c.start >= rg.t1)) return;
        targets.push({ track: tr, clip: c });
      });
    });
    if (!targets.length && opts.track && rg && mode === 'new' && !opts.clip) { // leere Spur im Bereich: neuen Clip anlegen
      var tr0 = song.tracks.filter(function (t) { return t.id === opts.track; })[0];
      var a = Math.max(0, Math.floor(rg.t0)), b = Math.min(Math.ceil(rg.t1), S.total * SPB);
      if (tr0 && b > a) {
        tr0.clips = tr0.clips || [];
        var nc = { id: nid('c'), pool: null, start: a, len: b - a, offset: 0, name: 'Neu' };
        tr0.clips.push(nc); tr0.clips.sort(function (x, y) { return x.start - y.start; });
        targets.push({ track: tr0, clip: nc });
      }
    }
    targets.forEach(function (tg) {
      var tr = tg.track, clip = tg.clip, spec = specFromTrack(song, tr), old = clip.pool ? clipEvents(song, clip) : [], fresh;
      if (mode === 'variation') fresh = variationOf(S, spec, old, clip, seed);
      else if (spec.gen === 'vox') {
        var sec = sectionAtBar(S, Math.floor(clip.start / SPB)), vr = IG.rng(seed + '|vox|' + clip.id);
        fresh = buildVox(mixO(cellCtx(S, sec, 0, spec), { role: 'A', style: S.style === 'ambient' ? 'march' : S.style }), vr).map(function (e) { return { t: e.step, len: e.len, note: e.note, vel: e.vel }; });
      } else if (spec.gen === 'fx') {
        var k = keyAtT(song, clip.start), fr = IG.rng(seed + '|fx|' + clip.id);
        fresh = [{ t: 0, len: clip.len - 1, note: fit(k.root + fr.pick([19, 24, 31]), 60, 84), vel: 0.75 }];
        if (fr.chance(0.5) && clip.len >= 4) fresh.push({ t: Math.floor(clip.len / 2), len: Math.ceil(clip.len / 2) - 1, note: fit(k.root + 36, 72, 90), vel: 0.5 });
      } else fresh = spanEvents(S, spec, clip.start, clip.start + clip.len);
      var merged = fresh;
      if (rg) {
        var inR = function (e) { var t = clip.start + e.t; return t >= rg.t0 && t < rg.t1; };
        merged = old.filter(function (e) { return !inR(e); }).concat(fresh.filter(inR));
      }
      if (isWind(spec.model)) merged = breatheAbs(merged);
      clip.pool = poolPut(song, null, nid, tr.id, spec.kind, clip.len, cleanNotes(merged, clip.len, spec.kind === 'drums'));
      clip.offset = 0;
    });
    gcPool(song);
    return song;
  }

  IG.Generator = {
    STYLES: STYLES,
    generate: generate,
    regenerate: regenerate,
    randomSeed: randomSeed
  };
})(window.IG);
