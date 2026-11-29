window.IG = window.IG || {};
/* IG.Generator v3 – Komposition: Stil-Tabellen + gemeinsame Infrastruktur (Akkordplan je Formteil, Hook-/Melodie-
   generator mit Phrasenform, Stimmführung, Groove-/Bass-/Comping-Bibliotheken, Mix-Voreinstellungen). Deterministisch über IG.rng. */
(function (IG) {
  'use strict';

  var SPB = 16;
  var FALLBACK_SCALES = {
    minor: [0, 2, 3, 5, 7, 8, 10], phrygian: [0, 1, 3, 5, 7, 8, 10], dorian: [0, 2, 3, 5, 7, 9, 10],
    harmonicMinor: [0, 2, 3, 5, 7, 8, 11], minorPent: [0, 3, 5, 7, 10], blues: [0, 3, 5, 6, 7, 10], locrian: [0, 1, 3, 5, 6, 8, 10]
  };
  var EXTRA_SCALES = { major: [0, 2, 4, 5, 7, 9, 11], mixolydian: [0, 2, 4, 5, 7, 9, 10], lydian: [0, 2, 4, 6, 7, 9, 11],
    majorPent: [0, 2, 4, 7, 9], melodicMinor: [0, 2, 3, 5, 7, 9, 11], phrygianDominant: [0, 1, 4, 5, 7, 8, 10] };
  // fehlende Skalen nur ergänzen (nichts ändern)
  if (IG.Music && IG.Music.SCALES) { for (var sk in EXTRA_SCALES) if (!IG.Music.SCALES[sk]) IG.Music.SCALES[sk] = EXTRA_SCALES[sk].slice(); }
  var LOCAL_SCALES = null;
  function scales() {
    if (IG.Music && IG.Music.SCALES) return IG.Music.SCALES;
    if (!LOCAL_SCALES) { LOCAL_SCALES = {}; var k; for (k in FALLBACK_SCALES) LOCAL_SCALES[k] = FALLBACK_SCALES[k]; for (k in EXTRA_SCALES) LOCAL_SCALES[k] = EXTRA_SCALES[k]; }
    return LOCAL_SCALES;
  }
  function scaleArr(name) { var s = scales(); return s[name] || FALLBACK_SCALES[name] || EXTRA_SCALES[name] || FALLBACK_SCALES.minor; }

  // ---------- kleine Helfer ----------
  function clamp(x, a, b) { return x < a ? a : (x > b ? b : x); }
  function num(x, d) { x = +x; return isFinite(x) ? x : d; }
  function vel(x) { return Math.round(clamp(x, 0.05, 1) * 100) / 100; }
  function r4(x) { return Math.round(x * 10000) / 10000; }
  function pc(n) { return ((n % 12) + 12) % 12; }
  function fit(n, lo, hi) { if (hi - lo < 11) return clamp(n, lo, hi); while (n > hi) n -= 12; while (n < lo) n += 12; return n; }
  function mixO(a, b) { var o = {}, k; for (k in a) o[k] = a[k]; for (k in b) o[k] = b[k]; return o; }
  function cp(x) { return JSON.parse(JSON.stringify(x)); }
  function wpick(r, items, wf) {
    var tot = 0, i; for (i = 0; i < items.length; i++) tot += Math.max(0, wf(items[i]));
    if (!(tot > 0)) return items[0];
    var x = r() * tot;
    for (i = 0; i < items.length; i++) { x -= Math.max(0, wf(items[i])); if (x <= 0) return items[i]; }
    return items[items.length - 1];
  }
  function pickOne(r, x) { return Array.isArray(x) ? r.pick(x) : x; }
  function notesWithPc(pcs, lo, hi) { var o = []; for (var n = lo; n <= hi; n++) if (pcs.indexOf(pc(n)) >= 0) o.push(n); return o; }
  function nearestPc(pcs, target, lo, hi) {
    var best = null, bd = 1e9;
    notesWithPc(pcs, lo, hi).forEach(function (n) { var d = Math.abs(n - target); if (d < bd) { bd = d; best = n; } });
    return best === null ? fit(target, lo, hi) : best;
  }
  function stepPcs(n, dir, pcs) { var k = n; for (var i = 0; i < 13; i++) { k += dir; if (pcs.indexOf(pc(k)) >= 0) return k; } return n + dir; }
  function metricVel(t) { var p = ((t % 16) + 16) % 16; return p === 0 ? 1 : (p === 8 ? 0.92 : (p % 4 === 0 ? 0.87 : (p % 2 === 0 ? 0.78 : 0.7))); }

  // ---------- Akkorde ----------
  var NUM = { I: 0, II: 2, III: 4, IV: 5, V: 7, VI: 9, VII: 11 };
  var QUAL = { M: [0, 4, 7], m: [0, 3, 7], '5': [0, 7, 12], dim: [0, 3, 6], aug: [0, 4, 8], sus4: [0, 5, 7], sus2: [0, 2, 7],
    '7': [0, 4, 7, 10], m7: [0, 3, 7, 10], M7: [0, 4, 7, 11], m9: [0, 3, 7, 10, 14], '9': [0, 4, 7, 10, 14], M9: [0, 4, 7, 11, 14],
    hd: [0, 3, 6, 10], dim7: [0, 3, 6, 9], '6': [0, 4, 7, 9], m6: [0, 3, 7, 9], add9: [0, 4, 7, 14], madd9: [0, 3, 7, 14], '7sus4': [0, 5, 7, 10], mM7: [0, 3, 7, 11] };
  var CH_CACHE = {};
  function parseChord(tok) {
    if (CH_CACHE[tok]) return CH_CACHE[tok];
    var m = /^(b|#)?(VII|VI|IV|V|III|II|I|vii|vi|iv|v|iii|ii|i)(.*)$/.exec(tok) || [tok, '', 'i', ''];
    var acc = m[1] === 'b' ? -1 : (m[1] === '#' ? 1 : 0), rn = m[2], suf = m[3], up = rn === rn.toUpperCase();
    var q = { '': up ? 'M' : 'm', '7': up ? '7' : 'm7', maj7: up ? 'M7' : 'mM7', '9': up ? '9' : 'm9', maj9: 'M9', '5': '5', o: 'dim', o7: 'dim7',
      'ø': 'hd', sus4: 'sus4', sus2: 'sus2', '6': up ? '6' : 'm6', add9: up ? 'add9' : 'madd9', '7sus4': '7sus4', '+': 'aug' }[suf] || (up ? 'M' : 'm');
    var c = { root: pc(NUM[rn.toUpperCase()] + acc), q: q, iv: QUAL[q], tok: tok };
    CH_CACHE[tok] = c;
    return c;
  }
  function chordPcs(keyRoot, ch) { return ch.iv.map(function (x) { return pc(keyRoot + ch.root + x); }); }
  // Akkord-Skala: Skalentöne, leiterfremde Akkordtöne ersetzen ihre Halbton-Nachbarn
  function chordScalePcs(keyRoot, scaleName, ch, blue) {
    var sc = scaleArr(scaleName).map(function (x) { return pc(keyRoot + x); }), ct = chordPcs(keyRoot, ch);
    var out = blue ? sc.slice() : sc.filter(function (p) {
      return !ct.some(function (c) { return c !== p && sc.indexOf(c) < 0 && (pc(c - p) === 1 || pc(p - c) === 1); });
    });
    ct.forEach(function (c) { if (out.indexOf(c) < 0) out.push(c); });
    return out;
  }
  // Stimmführung: n Stimmen in [lo,hi], kleinste Bewegung zur vorigen Lage
  function voiceLead(prev, pcs, n, lo, hi, o) {
    o = o || {};
    var need = pcs.length > 1 ? [pcs[1]] : [];
    var cand = notesWithPc(pcs, lo, hi), best = null, bc = 1e9, center = o.center || (lo + hi) / 2;
    var minGap = o.minGap || 2, maxSpan = o.maxSpan || 24, minSpan = o.minSpan || 0;
    function rec(start, acc) {
      if (acc.length === n) {
        var span = acc[n - 1] - acc[0];
        if (span > maxSpan || span < minSpan) return;
        var cov = {}; acc.forEach(function (x) { cov[pc(x)] = 1; });
        if (need.some(function (p) { return !cov[p]; })) return;
        if (Object.keys(cov).length < Math.min(n, pcs.length, 3)) return;
        var c = 0;
        if (prev && prev.length) acc.forEach(function (x, i) { c += Math.abs(x - prev[Math.min(i, prev.length - 1)]); });
        else c = Math.abs((acc[0] + acc[n - 1]) / 2 - center) * 2;
        if (c < bc) { bc = c; best = acc.slice(); }
        return;
      }
      for (var i = start; i < cand.length; i++) {
        if (acc.length && cand[i] - acc[acc.length - 1] < minGap) continue;
        acc.push(cand[i]); rec(i + 1, acc); acc.pop();
        if (best && bc === 0) return;
      }
    }
    rec(0, []);
    if (!best) best = cand.slice(0, n);
    return best;
  }
  // Gitarrengriffe (E-/A-Form, Spanne <= 2 Bünde, tiefster Ton >= 40)
  var TUNING = [40, 45, 50, 55, 59, 64];
  var GRIP = {
    E: { M: [0, 2, 2, 1, 0, 0], m: [0, 2, 2, 0, 0, 0], '7': [0, 2, 0, 1, 0, 0], m7: [0, 2, 0, 0, 0, 0], M7: [0, null, 1, 1, 0, null], sus4: [0, 2, 2, 2, 0, 0], '5': [0, 2, 2, null, null, null], dim: [0, 1, 2, 0, null, null] },
    A: { M: [null, 0, 2, 2, 2, 0], m: [null, 0, 2, 2, 1, 0], '7': [null, 0, 2, 0, 2, 0], m7: [null, 0, 2, 0, 1, 0], M7: [null, 0, 2, 1, 2, 0], sus4: [null, 0, 2, 2, 3, 0], sus2: [null, 0, 2, 2, 0, 0], '5': [null, 0, 2, 2, null, null], dim: [null, 0, 1, 2, 1, null] }
  };
  var GRIP_Q = { M: 'M', add9: 'M', '6': 'M', aug: 'M', m: 'm', m6: 'm', madd9: 'm', mM7: 'm', '7': '7', '9': '7', '7sus4': '7', m7: 'm7', m9: 'm7', M7: 'M7', M9: 'M7', sus4: 'sus4', sus2: 'sus2', '5': '5', dim: 'dim', dim7: 'dim', hd: 'dim' };
  function gripFor(rootPc, q, hi) {
    var g = GRIP_Q[q] || 'M', fE = pc(rootPc - 4), fA = pc(rootPc - 9);
    var useE = (fE <= 7 && GRIP.E[g]) || !GRIP.A[g], f = useE ? fE : fA, sh = GRIP[useE ? 'E' : 'A'][g] || GRIP.E.M;
    var out = [];
    sh.forEach(function (o, i) { if (o !== null && TUNING[i] + f + o <= (hi || 88)) out.push(TUNING[i] + f + o); });
    return out;
  }

  // ---------- Titel ----------
  var T_ADJ = { ind: ['kalt', 'rostig', 'schwer', 'grau', 'roh', 'stumm', 'heiß', 'hohl', 'starr', 'eisig', 'statisch', 'magnetisch', 'neblig', 'geerdet'],
    soft: ['blau', 'warm', 'leise', 'golden', 'wild', 'weit', 'hell', 'spät', 'still', 'frei', 'klar', 'fern', 'tief', 'sanft'] };
  var T_NOUN = { ind: [['Reaktor', 'm'], ['Hammer', 'm'], ['Kolben', 'm'], ['Sturm', 'm'], ['Motor', 'm'], ['Schacht', 'm'], ['Puls', 'm'], ['Frost', 'm'],
    ['Getriebe', 'n'], ['Signal', 'n'], ['Gewitter', 'n'], ['Ventil', 'n'], ['Gitter', 'n'], ['Werk', 'n'], ['Relais', 'n'], ['Kabel', 'n'],
    ['Fräse', 'f'], ['Presse', 'f'], ['Turbine', 'f'], ['Spule', 'f'], ['Schmiede', 'f'], ['Halle', 'f'], ['Sirene', 'f'], ['Glut', 'f']],
    soft: [['Regen', 'm'], ['Sommer', 'm'], ['Hafen', 'm'], ['Spiegel', 'm'], ['Horizont', 'm'], ['Abend', 'm'], ['Wind', 'm'], ['Weg', 'm'],
    ['Nacht', 'f'], ['Stadt', 'f'], ['Welle', 'f'], ['Brücke', 'f'], ['Küste', 'f'], ['Straße', 'f'], ['Insel', 'f'], ['Stunde', 'f'],
    ['Licht', 'n'], ['Echo', 'n'], ['Feuer', 'n'], ['Ufer', 'n'], ['Fenster', 'n'], ['Signal', 'n'], ['Wetter', 'n'], ['Morgen', 'm']] };
  var T_PRE = { ind: ['Eisen', 'Stahl', 'Blei', 'Kupfer', 'Chrom', 'Funken', 'Strom', 'Rost', 'Asche', 'Schlacke'],
    soft: ['Neon', 'Mond', 'Sonnen', 'Nebel', 'Sternen', 'Silber', 'Glas', 'Wolken', 'Salz', 'Samt'] };
  function makeTitle(r, kind) {
    var n = r.pick(T_NOUN[kind]);
    if (r.chance(0.4)) { var p = r.pick(T_PRE[kind]); return p + (p === 'Neon' || p === 'Glas' ? ' ' : ' ') + n[0]; }
    var a = r.pick(T_ADJ[kind]), end = { m: 'er', f: 'e', n: 'es' }[n[1]];
    return a.charAt(0).toUpperCase() + a.slice(1) + end + ' ' + n[0];
  }

  // ---------- Bibliotheken ----------
  // Grooves: Zeilen K S H O (Kit), P T (Perkussion); X 1, x .78, o .55, g .25 (Ghost)
  var VCH = { X: 1, x: 0.78, o: 0.55, g: 0.25 };
  var GR = {
    rock: { K: 'X.......X.x.....', S: '....X.......X...', H: 'x.o.x.o.x.o.x.o.' },
    rockCh: { K: 'X.....x.X.x.....', S: '....X.......X...', O: 'x.x.x.x.x.x.x.x.' },
    rockBr: { K: 'X.......X.......', S: '........X.......', O: 'x...x...x...x...' },
    hard: { K: 'X.x.....X.x.x...', S: '....X.......X...', H: 'x.x.x.x.x.x.x.x.' },
    hardCh: { K: 'X.x.x.x.X.x.x.x.', S: '....X.......X...', O: 'x.x.x.x.x.x.x.x.' },
    pop: { K: 'X.......X.......', S: '....X.......X...', H: 'x.o.x.o.x.o.x.o.' },
    popV: { K: 'X.......X.......', S: '....x.......x...', H: 'o.o.o.o.o.o.o.o.' },
    popCh: { K: 'X.....x.X.......', S: '....X.......X..g', H: 'xoxoxoxoxoxoxoxo', O: '..............x.' },
    punk: { K: 'X...X...X...X...', S: '..X...X...X...X.', H: 'x.x.x.x.x.x.x.x.' },
    punkCh: { K: 'X.x.X.x.X.x.X.x.', S: '....X.......X...', O: 'x.x.x.x.x.x.x.x.' },
    thrash: { K: 'X.x.X.x.X.x.X.x.', S: '..X...X...X...X.', O: 'x.x.x.x.x.x.x.x.' },
    dblbass: { K: 'xxxxxxxxxxxxxxxx', S: '....X.......X...', O: 'x...x...x...x...' },
    blast: { K: 'x.x.x.x.x.x.x.x.', S: '.x.x.x.x.x.x.x.x', H: 'x.x.x.x.x.x.x.x.' },
    doom: { K: 'X.............x.', S: '........X.......', O: 'x...x...x...x...' },
    doomCh: { K: 'X.....x.X.....x.', S: '........X.......', O: 'x.x.x.x.x.x.x.x.' },
    numetal: { K: 'X..x..X...X.x...', S: '....X.......X...', H: 'x.x.x.x.x.x.x.x.' },
    numetalCh: { K: 'X..x..X.X.x.x...', S: '....X.......X...', O: 'x.x.x.x.x.x.x.x.' },
    grungeV: { K: 'X.......X.......', S: '....x.......x...', H: 'o.o.o.o.o.o.o.o.' },
    grungeCh: { K: 'X.....X.X.......', S: '....X.......X...', O: 'x.x.x.x.x.x.x.x.' },
    march: { K: 'X...X...X...X...', S: '....X..g.g..X.gx', H: 'x.x.x.x.x.x.x.x.' },
    marchCh: { K: 'X...X...X.x.X...', S: '....X.gg....X.gx', O: 'x...x...x...x...', H: '..x...x...x...x.' },
    four: { K: 'X...X...X...X...', S: '....x.......x...', H: '..x...x...x...x.' },
    fourCh: { K: 'X...X...X...X...', S: '....X.......X...', H: 'gxgxgxgxgxgxgxgx', O: '..x...x...x...x.' },
    house: { K: 'X...X...X...X...', S: '....X.......X...', O: '..x...x...x...x.', H: 'g.g.g.g.g.g.g.g.' },
    houseV: { K: 'X...X...X...X...', O: '..x...x...x...x.', H: 'g.g.g.g.g.g.g.g.' },
    trance: { K: 'X...X...X...X...', S: '....x.......x...', O: '..x...x...x...x.', H: 'gxgxgxgxgxgxgxgx' },
    kickOnly: { K: 'X...X...X...X...' },
    roll: { K: 'X...X...X...X...', S: 'x.x.x.x.x.x.x.x.', H: '..x...x...x...x.' },
    dnb: { K: 'X.........X.....X.x.......X.....', S: '....X..g.g..X.......X..g....X..g', H: 'x.x.x.x.x.x.x.x.x.x.x.x.x.x.x.x.' },
    dnbCh: { K: 'X.........X.....X.x.......X.....', S: '....X..g.g..X.......X..g....X..g', H: 'xgxgxgxgxgxgxgxgxgxgxgxgxgxgxgxg', O: '..............x...............x.' },
    brk: { K: 'X.....X...X.....', S: '....X..g.g..X..g', H: 'x.x.x.x.x.x.x.x.' },
    brkCh: { K: 'X.....X...X..x..', S: '....X..g.g..X..g', H: 'x.x.x.x.x.x.x.x.', O: '......x.......x.' },
    dub: { K: 'X...............X.........x.....', S: '........X...............X.......', H: 'x.x.x.x.x.x.x.x.x.x.x.x.x.x.x.x.' },
    dubCh: { K: 'X.........x.....X.....x...x.....', S: '........X...............X.......', H: 'xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx' },
    boom: { K: 'X......X..X.....', S: '....X.......X...', H: 'x.x.x.x.x.x.x.x.' },
    boomCh: { K: 'X......X..X..x..', S: '....X.......X...', H: 'x.x.x.x.x.x.x.x.', O: '..............o.' },
    trap: { K: 'X.......X.x.....', S: '........X.......', H: 'x.x.x.x.x.x.x.x.' },
    trapCh: { K: 'X..x....X.x...x.', S: '........X.......', H: 'xxxxxxxxxxxxxxxx' },
    funk: { K: 'X.....x...x.....', S: '....X..g.g.gX..g', H: 'x.o.x.o.x.o.x.o.' },
    funkCh: { K: 'X.....x...x..x..', S: '....X..g.g.gX..g', H: 'x.o.x.o.x.o.x.o.', O: '..............x.' },
    disco: { K: 'X...X...X...X...', S: '....X.......X...', O: '..x...x...x...x.', H: 'x.x.x.x.x.x.x.x.' },
    reggae: { K: '........X.......', S: '........X.......', H: 'x.x.x.x.x.x.x.x.' },
    steppers: { K: 'X...X...X...X...', S: '........X.......', H: 'x.x.x.x.x.x.x.x.' },
    latin: { K: 'X..x....X..x....', S: '....x..x.x..x...', H: 'xoxoxoxoxoxoxoxo' },
    latinCh: { K: 'X..x..x.X..x..x.', S: '....x..x.x..x...', O: 'x.x.x.x.x.x.x.x.' },
    shuffle: { K: 'X.......X.......', S: '....X.......X...', H: 'x.x.x.x.x.x.x.x.' },
    shuffleCh: { K: 'X.....x.X.......', S: '....X.......X...', O: 'x.x.x.x.x.x.x.x.' },
    swing: { K: 'o...o...o...o...', S: '.......g......g.', H: '....x.......x...', O: 'X...x.x.X...x.x.' },
    swingCh: { K: 'o...o...o...o...', S: '..g....g..g...g.', H: '....x.......x...', O: 'X...x.x.X...x.x.' },
    lofi: { K: 'X......x..X.....', S: '....X.......X...', H: 'x.o.x.o.x.o.x.o.' },
    chill: { K: 'X.......X.x.....', S: '....x.......x...', H: 'x.o.x.o.x.o.x.o.' },
    ballad: { K: 'X.......X.......', S: '....x.......x...', H: 'o.o.o.o.o.o.o.o.' },
    balladCh: { K: 'X.....x.X.......', S: '....X.......X...', O: 'x.x.x.x.x.x.x.x.' },
    folk: { K: 'X.......X.......', S: '....o.......o...', H: 'o.oo.oo.o.oo.oo.' },
    synthwave: { K: 'X.......X.......', S: '....X.......X...', H: 'x.x.x.x.x.x.x.x.' },
    synthwaveCh: { K: 'X...X...X...X...', S: '....X.......X...', H: 'xgxgxgxgxgxgxgxg' },
    synthpop: { K: 'X...X...X...X...', S: '....X.......X...', H: 'x.x.x.x.x.x.x.x.' },
    trailer: { K: 'X.......X.......' },
    trailerCh: { K: 'X...X...X...X...', S: '....X.......X...', O: 'x.......x.......' },
    ambient: { K: 'X...............', H: '........o.......' },
    hats: { H: 'x.x.x.x.x.x.x.x.' },
    none: {}
  };
  var PERC = {
    shaker: { P: 'xoxoxoxoxoxoxoxo' }, tamb: { P: '....x.......x...' }, cowbell: { P: 'x.x.x.x.x.x.x.x.' },
    clave: { P: 'X.....X.....X.......X...X.......' }, conga: { P: '..x.x...x.x.x.x.', T: '......X.......X.' },
    metal: { P: '..x...x...x...xx' }, taiko: { T: 'X..x..X.X..x..x.' }, taikoCh: { T: 'X.xxX.x.X.xxX.xx' }, rim: { P: '..x...x...x...x.' },
    wood: { P: 'x..x..x...x..x..' }, sparse: { P: '......x.........', T: '..............o.' }
  };
  // Bassfiguren: R Grundton, 5 Quinte, 3 Terz, 7 Septime, 6 Sexte, 8 Oktave, L Oktave tiefer, A Annäherung, N nächster Grundton,
  // F nächste Quinte, W Walking, g Ghost, - halten, . Pause
  var BASS = {
    root8: 'R-R-R-R-R-R-R-R-', root16: 'RRRRRRRRRRRRRRRR', rock: 'R-----R-R---5-A-', pop: 'R-------R---5-A-', pop2: 'R-----R-R-------',
    ballad: 'R-------5-------', whole: 'R---------------', half: 'R-------R-------', octave: 'R-8-R-8-R-8-R-8-', walk: 'W---W---W---W---',
    boogie: 'R-3-5-6-7-6-5-3-', tumbao: '------F-----N---', reggae: '..R-..5.R---.3..', steppers: 'R-R-R-R-R-R-R-R-', house: '..R...R...R...R.',
    trance: '.RRR.RRR.RRR.RRR', ebm: '.RR8.RR8.RR8.RR8', funk: 'R-g8-gR-5-Rg-8-A', funk2: 'R-gR--8-.-R-5-g-', boombap: 'R------R--R--5--',
    trap808: 'R-------R-R-----', dnb: 'R---------R-----', wobble: 'R-R-R-R-R---R-R-', numetal: 'R..LR..L.LR.LL..', doom: 'R---------------',
    march: 'R-R-R-R-R-R-R-RA', samba: 'R--5R--5R--5R--5', chill: 'R-----R---5-----', lofi: 'R-------..R-5---', gallop: 'R-RRR-RRR-RRR-RR',
    synthwave: 'R-8-R-8-R-8-R-8-', ost8: 'R-R-R-R-R-R-R-R-'
  };
  // Comping-Rhythmen: X Akzent, x Anschlag, u Aufschlag, m gedämpft, - halten, . Pause
  var COMP = {
    hold: 'X---------------', half: 'X-------X-------', quarters: 'X---x---x---x---', power8: 'X-x-x-x-X-x-x-x-', rockVerse: 'm-m-m-m-m-m-m-m-',
    rockChorus: 'X-----x-X-------', chug: 'X.mmXmmmX.mmXmXm', chugV: 'm.m.m.m.X.m.m.m.', gallop: 'X-mmX-mmX-mmX-mm', doom: 'X---------------',
    doom2: 'X-------X-----x-', punk: 'X-x-x-x-x-x-x-x-', numetal: 'X..mX..m.mX.mm..', numetalV: 'm..m...m.m..m...', strum: 'X-x-u-xuX-x-u-xu',
    strumSlow: 'X-----x-X---u-x-', strum8: 'X-u-x-u-X-u-x-u-', funk: '.xm.Xm.mmxm.Xm.m', funk2: 'x..x..x...x.x...', disco: 'mxmxmxmxmxmxmxmx',
    skank: '....x.......x...', skank2: '..x...x...x...x.', stab: 'x..x..x...x..x..', stabOff: '..x...x...x...x.', houseStab: '...x..x....x..x.',
    jazz: '......x.....X...', jazz2: 'X.....x...x.....', lofi: 'X-----x---------', ost16: 'xxxxxxxxxxxxxxxx', ost8: 'x-x-x-x-x-x-x-x-',
    bubble: '.x.x.x.x.x.x.x.x', brassFunk: '......x.....X.x.', brassLatin: '..x..x....x..x..', brassDisco: 'X.......x.x.....',
    fanfare: 'X-----x-X-------', blues: 'X-x-X-x-X-x-X-x-'
  };
  var PROGS = {
    minA: ['i', 'bVI', 'bIII', 'bVII'], minB: ['i', 'bVII', 'bVI', 'bVII'], minC: ['i', 'iv', 'bVI', 'v'], minD: ['i', 'bVI', 'iv', 'V'],
    minE: ['iv', 'bVI', 'i', 'bVII'], minF: ['bVI', 'bVII', 'i', 'i'], minG: ['i', 'bIII', 'bVII', 'iv'], and: ['i', 'bVII', 'bVI', 'V'],
    preMin: ['iv', 'bVI', 'bVII', 'bVII'], preMin2: ['bVI', 'bVII', 'bVI', 'V'], chMin: ['i|bVII', 'bVI|bVII', 'i|bVII', 'bVI|V'],
    phr: ['i', 'bII', 'i', 'bII'], phr2: ['i', 'bII', 'bVII', 'i'], metal1: ['i', 'bVI', 'bVII', 'i'], march1: ['i', 'i', 'bVI', 'bVII'],
    thrash: ['i', 'i', 'bII', 'bVII'], doom: ['i', 'i', 'bVI', 'bVI'], doom2: ['i', 'i', 'bII', 'bII'], numetal: ['i', 'i', 'bII', 'bVI'],
    dub: ['i', 'i', 'bVI', 'bVII'], trap: ['i', 'bVI', 'i', 'bVII'], trap2: ['i', 'iv', 'bVI', 'V'], techno: ['i', 'i', 'i', 'bVI'], techno2: ['i', 'i', 'bVII', 'bVI'],
    pop1: ['I', 'V', 'vi', 'IV'], pop2: ['vi', 'IV', 'I', 'V'], pop3: ['I', 'vi', 'IV', 'V'], pop4: ['IV', 'I', 'V', 'vi'], rock1: ['I', 'bVII', 'IV', 'I'],
    rock2: ['I', 'IV', 'V', 'IV'], mix: ['I', 'bVII', 'IV', 'IV'], preMaj: ['IV', 'V', 'vi', 'V'], preMaj2: ['ii', 'IV', 'V', 'V'],
    bridgeMaj: ['vi', 'iii', 'IV', 'V'], bridgeMaj2: ['IV', 'iii', 'ii', 'V'], chMaj: ['I|V', 'vi|IV', 'I|V', 'IV'],
    jazzA: ['ii7', 'V7', 'Imaj7', 'vi7'], jazzA2: ['Imaj7', 'vi7', 'ii7', 'V7'], jazzB: ['iii7', 'VI7', 'ii7', 'V7'], jazzB2: ['IVmaj7', 'iv7', 'iii7', 'VI7'],
    jazzMinA: ['iiø', 'V7', 'i7', 'i7'], jazzMinA2: ['i7', 'iv7', 'iiø', 'V7'], jazzMinB: ['iv7', 'bVII7', 'bIIImaj7', 'V7'],
    blues: ['I7', 'IV7', 'I7', 'I7', 'IV7', 'IV7', 'I7', 'I7', 'V7', 'IV7', 'I7', 'V7'], blues2: ['I7', 'I7', 'I7', 'I7', 'IV7', 'IV7', 'I7', 'I7', 'V7', 'IV7', 'I7', 'V7'],
    bluesMin: ['i7', 'iv7', 'i7', 'i7', 'iv7', 'iv7', 'i7', 'i7', 'bVI7', 'V7', 'i7', 'V7'],
    funk1: ['i7', 'i7', 'IV7', 'IV7'], funk2: ['i9', 'i9', 'bVII9', 'bVII9'], funk3: ['i7', 'iv7', 'i7', 'v7'], funkMaj: ['I7', 'I7', 'IV7', 'IV7'], funkPre: ['bVI7', 'bVII7', 'bVI7', 'V7'],
    disco1: ['i7', 'iv7', 'bVII7', 'bIIImaj7'], disco2: ['Imaj7', 'iii7', 'vi7', 'ii7|V7'], disco3: ['ii7', 'V7', 'Imaj7', 'Imaj7'],
    reggae1: ['I', 'IV', 'I', 'V'], reggae2: ['i', 'iv', 'i', 'bVII'], reggae3: ['I', 'V', 'vi', 'IV'], reggae4: ['i', 'bVII', 'bVI', 'bVII'],
    latin1: ['i', 'iv', 'V7', 'i'], latin2: ['ii7', 'V7', 'Imaj7', 'Imaj7'], latinMin: ['iiø', 'V7', 'i', 'i'],
    house1: ['i7', 'bVImaj7', 'bIIImaj7', 'bVII'], houseMaj: ['vi7', 'IVmaj7', 'Imaj7', 'V'], houseMaj2: ['IVmaj7', 'iii7', 'ii7', 'Imaj7'],
    trance1: ['i', 'bVI', 'bIII', 'bVII'], trance2: ['bVI', 'bVII', 'i', 'i'], trance3: ['i', 'bVII', 'bVI', 'bVII'],
    sw1: ['i', 'bVI', 'bIII', 'bVII'], sw2: ['i', 'bVII', 'bVI', 'v'], sw3: ['bVI', 'bVII', 'i', 'v'],
    lofi1: ['ii9', 'V9', 'Imaj9', 'vi9'], lofi2: ['Imaj7', 'IVmaj7', 'iii7', 'vi7'], lofiMin: ['i9', 'iv9', 'bVIImaj7', 'bIIImaj7'], lofiMin2: ['i7', 'bVImaj7', 'iv7', 'V7'],
    chill1: ['Imaj7', 'IVmaj7', 'Imaj7', 'IVmaj7'], chill2: ['i7', 'iv7', 'i7', 'bVIImaj7'], chill3: ['vi7', 'IVmaj7', 'Imaj7', 'V'],
    trailer1: ['i', 'bVI', 'bIII', 'bVII'], trailer2: ['i', 'bVI', 'iv', 'V'], trailer3: ['i', 'bII', 'bVI', 'V'],
    ballad1: ['I', 'V', 'vi', 'iii', 'IV', 'I', 'ii', 'V'], ballad2: ['I', 'vi', 'IV', 'V'], ballad3: ['vi', 'IV', 'I', 'V'], ballad4: ['IV', 'V', 'iii', 'vi'],
    balladMin: ['i', 'bVI', 'bIII', 'bVII'], balladMin2: ['i', 'iv', 'bVII', 'bIII'],
    folk1: ['I', 'IV', 'I', 'V'], folk2: ['I', 'V', 'vi', 'IV'], folk3: ['IV', 'I', 'V', 'I'], folkMin: ['i', 'bVII', 'bVI', 'bVII'], folkMin2: ['i', 'bIII', 'bVII', 'iv'],
    hard1: ['I', 'bVII', 'IV', 'I'], hard2: ['I', 'bIII', 'IV', 'I'], hardMin: ['i', 'bVII', 'bVI', 'bVII'],
    punk1: ['I', 'IV', 'V', 'IV'], punk2: ['I', 'V', 'vi', 'IV'], punk3: ['I', 'IV', 'I', 'V'], grunge1: ['i', 'bIII', 'IV', 'bVI'], grunge2: ['i', 'bVI', 'bVII', 'i'],
    amb1: ['i', 'i', 'bVI', 'bVI'], amb2: ['i', 'i', 'bII', 'bII'], amb3: ['i', 'bVII', 'i', 'bVI'], amb4: ['bVI', 'bVI', 'i', 'i'],
    bigbeat: ['i7', 'i7', 'IV7', 'IV7'], boom1: ['i7', 'iv7', 'i7', 'v7'], boom2: ['ii7', 'V7', 'i7', 'i7'], boomMaj: ['Imaj7', 'vi7', 'ii7', 'V7']
  };

  // ---------- Stile ----------
  function TR(gen, name, dev, preset, o) { return mixO({ gen: gen, name: name, dev: dev, preset: preset }, o || {}); }
  var KIT = function (synth, o) { return TR('kit', 'Drums', 'drum', synth, mixO({ acPreset: 'Akustik-Kit', acTh: 0.3 }, o || {})); };
  var FXT = TR('fx', 'FX', 'synth', 'Drohne', {});
  var BASE = {
    form: 'song', modes: 'both', minScales: ['minor', 'dorian'], majScales: ['major', 'mixolydian'], feel: 'straight', swing: [0, 0], laid: 0,
    prog: {}, groove: { intro: 'pop', verse: 'pop', pre: 'pop', chorus: 'popCh', bridge: 'rockBr', solo: 'popCh', brk: 'none', outro: 'pop', build: 'roll', drop: 'popCh', breakdown: 'none', theme: 'pop', climax: 'popCh', chorus12: 'pop' },
    perc: {}, fills: ['toms', 'roll', 'flam'], bass: { verse: 'pop', chorus: 'pop2', bridge: 'ballad', intro: 'ballad', outro: 'ballad' }, bassReg: [28, 50],
    comp: { type: 'grip', verse: 'strum', chorus: 'strum', bridge: 'strumSlow' }, comp2: { type: 'power', verse: 'hold', chorus: 'power8' },
    keys: { type: 'block', verse: 'arp8', chorus: 'quarters' }, arp: { pat: '0123', rate: 2 }, brass: { type: 'stab', verse: 'brassFunk', chorus: 'brassFunk' },
    lead: { dens: 0.5, sync: 0.3, center: 70 }, master: { drive: 0.15, grit: 0.2, tape: 0.45, humanize: 0.55, pump: 0.15, width: 0.6, reverb: 0.25, delay: 0.25 },
    acBias: 0, rueck: 0.3, rit: 0.3, end: 'ring', vox: 0, fx: true, stop: 0.35, kind: 'soft', pre: 0.6, solo: 0.35, arr: {}, delaySync: '1/8.'
  };
  var DEF_PROG = {
    min: { verse: ['minA', 'minB', 'minC'], chorus: ['minF', 'minE', 'minD'], bridge: ['minE', 'minG'], pre: ['preMin', 'preMin2'] },
    maj: { verse: ['pop3', 'pop4', 'folk1'], chorus: ['pop1', 'pop2', 'chMaj'], bridge: ['bridgeMaj', 'bridgeMaj2'], pre: ['preMaj', 'preMaj2'] }
  };
  function ST(id, label, group, bpm, o) {
    var d = mixO(BASE, o);
    ['groove', 'bass', 'comp', 'comp2', 'keys', 'arp', 'brass', 'lead', 'master', 'perc', 'arr'].forEach(function (k) { if (o[k] && BASE[k]) d[k] = mixO(BASE[k], o[k]); });
    d.id = id; d.label = label; d.group = group; d.bpm = bpm;
    return d;
  }
  var G_IND = 'Industrial & Metal', G_ROCK = 'Rock & Pop', G_EL = 'Elektronisch', G_GR = 'Groove', G_FILM = 'Filmmusik & Ambient', G_WORLD = 'Welt & Akustik';
  var METAL = {
    modes: 'min', minScales: ['phrygian', 'minor', 'harmonicMinor'], kind: 'ind', acBias: -0.1, fills: ['roll', 'toms', 'flam', 'r32'],
    comp: { type: 'power', verse: 'chugV', pre: 'power8', chorus: 'chug', bridge: 'hold', solo: 'chug', intro: 'hold', outro: 'hold' },
    comp2: { type: 'power', verse: 'chugV', chorus: 'chug', pre: 'power8', bridge: 'doom' },
    bass: { verse: 'root8', pre: 'root8', chorus: 'root16', bridge: 'whole', solo: 'root8', intro: 'whole', outro: 'whole' },
    master: { drive: 0.45, grit: 0.6, tape: 0.35, humanize: 0.45, pump: 0.2, width: 0.65, reverb: 0.2, delay: 0.2 }, masterAuto: true, rueck: 0.25, pre: 0.5, solo: 0.55
  };
  var STYLE_LIST = [
    ST('march', 'Industrial Metal March', G_IND, [108, 128], mixO(METAL, {
      prog: { min: { verse: ['phr', 'march1'], chorus: ['minD', 'metal1'], bridge: ['minE', 'doom2'], pre: ['preMin2'] } },
      groove: { intro: 'march', verse: 'march', pre: 'roll', chorus: 'marchCh', bridge: 'doom', solo: 'marchCh', outro: 'march' }, perc: { verse: 'metal', chorus: 'metal', bridge: 'metal' },
      bass: { verse: 'root8', chorus: 'march', bridge: 'whole' }, lead: { dens: 0.45, sync: 0.15, center: 70 }, vox: 0.7, end: 'ring', stop: 0.5,
      brass: { type: 'fanfare', verse: 'fanfare', chorus: 'fanfare', bridge: 'half' },
      tracks: [KIT('Industrial-Kit', { acTh: 9 }), TR('perc', 'Metall', 'drum', 'Schrottplatz'), TR('bass', 'Bass', 'synth', 'Knurr-Bass'),
        TR('comp', 'Gitarre L', 'guitar', 'Industrial-Wand', { pan: -0.75 }), TR('comp2', 'Gitarre R', 'guitar', 'Industrial-Wand', { pan: 0.75, params: { 'pu.pos': 'beide', 'amp.mid': -6 } }),
        TR('lead', 'Lead', 'synth', 'Säge-Lead'), TR('lead2', 'Blech', 'rompler', 'Blech-Stich', { ac: 'trumpet', acTh: 0.2 }), TR('pad', 'Chor', 'rompler', 'Chor-Aah'),
        TR('brass', 'Fanfare', 'rompler', 'Orchester-Hit', { ac: 'horn', acTh: 0.45 }), TR('vox', 'Vox', 'vox', 'Kommando'), FXT]
    })),
    ST('techno', 'Industrial Techno / EBM', G_IND, [126, 140], {
      form: 'edm', modes: 'min', minScales: ['phrygian', 'minor', 'locrian'], kind: 'ind', acBias: -0.4,
      prog: { min: { verse: ['techno', 'techno2'], chorus: ['techno2', 'minA'], bridge: ['amb1'], pre: ['techno'] } },
      groove: { intro: 'kickOnly', build: 'roll', drop: 'fourCh', breakdown: 'none', outro: 'four' }, perc: { build: 'metal', drop: 'metal', outro: 'metal' },
      bass: { build: 'ebm', drop: 'ebm', breakdown: 'whole', intro: 'ebm', outro: 'ebm' }, comp: { type: 'close', build: 'stabOff', drop: 'stabOff', breakdown: 'hold' },
      arp: { pat: '0120', rate: 1 }, lead: { dens: 0.4, sync: 0.4, center: 72 }, vox: 0.5, end: 'fade', stop: 0.2, arr: { intro: { kit: 1, bass: 0.6 } },
      master: { drive: 0.32, grit: 0.5, tape: 0.3, humanize: 0.2, pump: 0.5, width: 0.7, reverb: 0.25, delay: 0.3 }, masterAuto: true, rit: 0,
      tracks: [KIT('Techno-Kit', { acTh: 9 }), TR('perc', 'Perkussion', 'drum', 'Hybrid-Kit'), TR('bass', 'Bass', 'synth', 'EBM-Bass'), TR('comp', 'Stab', 'synth', 'Stab'),
        TR('arp', 'Arp', 'synth', 'Puls-Arp'), TR('pad', 'Pad', 'synth', 'Dunkel-Pad'), TR('lead', 'Lead', 'synth', 'Rechteck-Lead'), TR('vox', 'Vox', 'vox', 'Kaputter Lautsprecher'), FXT]
    }),
    ST('thrash', 'Thrash / Speed Metal', G_IND, [168, 196], mixO(METAL, {
      prog: { min: { verse: ['thrash', 'phr2'], chorus: ['metal1', 'minB'], bridge: ['phr'], pre: ['preMin2'] } },
      groove: { intro: 'thrash', verse: 'thrash', pre: 'thrash', chorus: 'dblbass', bridge: 'blast', solo: 'thrash', outro: 'dblbass' },
      comp: { verse: 'gallop', chorus: 'chug', pre: 'power8', solo: 'gallop' }, comp2: { verse: 'gallop', chorus: 'chug' }, bass: { verse: 'gallop', chorus: 'root8', solo: 'gallop' },
      lead: { dens: 0.55, sync: 0.1, center: 72 }, solo: 0.8, stop: 0.4,
      tracks: [KIT('Industrial-Kit', { acTh: 0.25 }), TR('bass', 'Bass', 'synth', 'Knurr-Bass', { ac: 'bass_electric', acTh: 0.3 }),
        TR('comp', 'Gitarre L', 'guitar', 'Industrial-Wand', { pan: -0.8 }), TR('comp2', 'Gitarre R', 'guitar', 'Tiefgestimmt-Chug', { pan: 0.8, params: { 'str.tune': 0 } }),
        TR('lead', 'Lead-Gitarre', 'guitar', 'Fuzz-Lead'), TR('lead2', 'Harmonie-Gitarre', 'guitar', 'Fuzz-Lead', { pan: 0.3 }), TR('pad', 'Chor', 'rompler', 'Chor-Aah', { vol: 0.28 }), FXT]
    })),
    ST('doom', 'Doom / Sludge', G_IND, [58, 76], mixO(METAL, {
      prog: { min: { verse: ['doom', 'doom2'], chorus: ['metal1', 'minF'], bridge: ['phr'], pre: ['preMin'] } },
      groove: { intro: 'none', verse: 'doom', pre: 'doom', chorus: 'doomCh', bridge: 'doom', solo: 'doomCh', outro: 'doom' },
      comp: { verse: 'doom', chorus: 'doom2', pre: 'doom2', bridge: 'hold', solo: 'doom2' }, comp2: { verse: 'hold', chorus: 'doom' }, bass: { verse: 'doom', chorus: 'half', bridge: 'whole', solo: 'half' },
      lead: { dens: 0.25, sync: 0.1, center: 67 }, rit: 0.6, pre: 0.3, solo: 0.5, fills: ['toms', 'flam'], master: { reverb: 0.32, drive: 0.5, grit: 0.65 },
      tracks: [KIT('Industrial-Kit', { acTh: 0.25 }), TR('bass', 'Bass', 'synth', 'Knurr-Bass', { ac: 'bass_electric', acTh: 0.35 }),
        TR('comp', 'Gitarre L', 'guitar', 'Industrial-Wand', { pan: -0.7 }), TR('comp2', 'Gitarre R', 'guitar', 'Industrial-Wand', { pan: 0.7, params: { 'amp.mid': -8 } }),
        TR('lead', 'Lead-Gitarre', 'guitar', 'Fuzz-Lead'), TR('drone', 'Drohne', 'synth', 'Drohne'), TR('pad', 'Chor', 'rompler', 'Chor-Aah', { ac: 'cello', acTh: 0.6 }), FXT]
    })),
    ST('numetal', 'Nu-Metal-Groove', G_IND, [90, 110], mixO(METAL, {
      prog: { min: { verse: ['numetal', 'phr'], chorus: ['minA', 'minF'], bridge: ['doom2'], pre: ['preMin'] } },
      groove: { intro: 'numetal', verse: 'numetal', pre: 'numetal', chorus: 'numetalCh', bridge: 'rockBr', solo: 'numetalCh', outro: 'numetal' },
      comp: { verse: 'numetalV', chorus: 'numetal', pre: 'power8', bridge: 'hold' }, comp2: { verse: 'hold', chorus: 'numetal' }, bass: { verse: 'numetal', chorus: 'numetal', bridge: 'whole' },
      lead: { dens: 0.4, sync: 0.45, center: 69 }, vox: 0.5, solo: 0.2,
      keys: { type: 'stab', verse: 'stab', chorus: 'stab' },
      tracks: [KIT('Break-Kit', { acTh: 0.3 }), TR('bass', 'Bass', 'synth', 'Knurr-Bass', { ac: 'bass_electric', acTh: 0.3 }),
        TR('comp', 'Gitarre L', 'guitar', 'Industrial-Wand', { pan: -0.75 }), TR('comp2', 'Gitarre R', 'guitar', 'Industrial-Wand', { pan: 0.75 }),
        TR('lead', 'Lead', 'synth', 'Rechteck-Lead'), TR('keys', 'Sampler', 'rompler', 'FM-Glocke', { vol: 0.35 }), TR('vox', 'Vox', 'vox', 'Kommando'), FXT]
    })),
    ST('hardrock', 'Hard Rock', G_ROCK, [110, 136], {
      modes: 'both', minScales: ['minor', 'dorian'], majScales: ['mixolydian', 'major'], acBias: 0.3, kind: 'ind',
      prog: { min: { verse: ['hardMin', 'minA'], chorus: ['minF', 'minB'], bridge: ['minE'] }, maj: { verse: ['hard1', 'hard2', 'mix'], chorus: ['rock2', 'pop1'], bridge: ['bridgeMaj'] } },
      groove: { intro: 'hard', verse: 'hard', pre: 'hard', chorus: 'hardCh', bridge: 'rockBr', solo: 'hardCh', outro: 'hardCh' },
      comp: { type: 'power', verse: 'rockVerse', pre: 'power8', chorus: 'rockChorus', bridge: 'hold', solo: 'power8', intro: 'hold', outro: 'hold' },
      comp2: { type: 'power', verse: 'hold', chorus: 'power8' }, bass: { verse: 'rock', pre: 'root8', chorus: 'root8', bridge: 'pop', solo: 'root8' },
      lead: { dens: 0.5, sync: 0.3, center: 70 }, solo: 0.7, master: { drive: 0.3, grit: 0.4, tape: 0.45, humanize: 0.55 }, masterAuto: true, rueck: 0.4,
      tracks: [KIT('Break-Kit'), TR('bass', 'Bass', 'synth', 'Knurr-Bass', { ac: 'bass_electric', acTh: 0.1 }),
        TR('comp', 'Gitarre L', 'guitar', 'Crunch-Rhythmus', { pan: -0.7 }), TR('comp2', 'Gitarre R', 'guitar', 'Crunch-Rhythmus', { pan: 0.7, params: { 'dbl.amount': 0.5 } }),
        TR('lead', 'Lead-Gitarre', 'guitar', 'Fuzz-Lead'), TR('lead2', 'Synth-Dopplung', 'synth', 'Säge-Lead', { vol: 0.4 }), TR('pad', 'Orgel', 'rompler', 'Orgel', { vol: 0.3 }), FXT]
    }),
    ST('punk', 'Punk', G_ROCK, [160, 200], {
      modes: 'both', majScales: ['major', 'mixolydian'], acBias: 0.25, kind: 'ind', pre: 0.3, solo: 0.15, stop: 0.55, rueck: 0.3, rit: 0,
      prog: { min: { verse: ['minA', 'minB'], chorus: ['minF', 'minA'] }, maj: { verse: ['punk1', 'punk3'], chorus: ['punk2', 'pop4'], bridge: ['rock1'] } },
      groove: { intro: 'punkCh', verse: 'punk', pre: 'punk', chorus: 'punkCh', bridge: 'rockBr', solo: 'punkCh', outro: 'punkCh' },
      comp: { type: 'power', verse: 'punk', chorus: 'punk', bridge: 'half', pre: 'punk', intro: 'punk', outro: 'punk' }, comp2: { type: 'power', verse: 'punk', chorus: 'punk' },
      bass: { verse: 'root8', chorus: 'root8', bridge: 'half', intro: 'root8', outro: 'root8' }, lead: { dens: 0.55, sync: 0.15, center: 68 },
      master: { drive: 0.35, grit: 0.45, tape: 0.5, humanize: 0.5 }, masterAuto: true,
      tracks: [KIT('Break-Kit'), TR('bass', 'Bass', 'synth', 'Knurr-Bass', { ac: 'bass_electric', acTh: 0.1 }),
        TR('comp', 'Gitarre L', 'guitar', 'Crunch-Rhythmus', { pan: -0.8, params: { 'amp.gain': 0.75 } }), TR('comp2', 'Gitarre R', 'guitar', 'Crunch-Rhythmus', { pan: 0.8, params: { 'amp.gain': 0.75 } }),
        TR('lead', 'Lead', 'guitar', 'Fuzz-Lead'), TR('lead2', 'Dopplung', 'synth', 'Rechteck-Lead', { vol: 0.35 }), FXT]
    }),
    ST('grunge', 'Alternative / Grunge', G_ROCK, [96, 124], {
      modes: 'min', minScales: ['minor', 'dorian'], acBias: 0.3, kind: 'ind', pre: 0.5,
      prog: { min: { verse: ['grunge1', 'minC'], chorus: ['grunge2', 'minF'], bridge: ['minE'], pre: ['preMin'] } },
      groove: { intro: 'none', verse: 'grungeV', pre: 'rock', chorus: 'grungeCh', bridge: 'rockBr', solo: 'grungeCh', outro: 'grungeV' },
      comp: { type: 'power', verse: 'hold', pre: 'power8', chorus: 'rockChorus', bridge: 'hold' }, comp2: { type: 'power', chorus: 'power8', verse: 'hold' },
      arp: { pat: '0121', rate: 2 }, bass: { verse: 'pop', chorus: 'root8', bridge: 'ballad' }, lead: { dens: 0.4, sync: 0.3, center: 67 },
      arr: { verse: { comp: 0, comp2: 0, arp: 1 }, chorus: { arp: 0 }, intro: { arp: 1 } }, master: { drive: 0.3, grit: 0.45 }, masterAuto: true,
      tracks: [KIT('Break-Kit'), TR('bass', 'Bass', 'synth', 'Knurr-Bass', { ac: 'bass_electric', acTh: 0.1 }), TR('arp', 'Clean-Gitarre', 'guitar', 'Clean-Arpeggio', { ac: 'guitar_electric', acTh: 0.4, pan: -0.4 }),
        TR('comp', 'Gitarre L', 'guitar', 'Crunch-Rhythmus', { pan: -0.75, params: { 'amp.gain': 0.85 } }), TR('comp2', 'Gitarre R', 'guitar', 'Industrial-Wand', { pan: 0.75 }),
        TR('lead', 'Lead', 'guitar', 'Fuzz-Lead'), TR('pad', 'Orgel', 'rompler', 'Orgel', { vol: 0.25 }), FXT]
    }),
    ST('poprock', 'Pop-Rock', G_ROCK, [100, 130], {
      modes: 'both', acBias: 0.3, rueck: 0.55, pre: 0.75,
      prog: { maj: { verse: ['pop3', 'pop4'], chorus: ['pop1', 'chMaj'], bridge: ['bridgeMaj'], pre: ['preMaj'] }, min: { verse: ['minA', 'minC'], chorus: ['minF', 'chMin'], bridge: ['minE'] } },
      groove: { intro: 'pop', verse: 'popV', pre: 'pop', chorus: 'rockCh', bridge: 'rockBr', solo: 'rockCh', outro: 'pop' },
      comp: { type: 'grip', verse: 'strum8', chorus: 'strum', bridge: 'strumSlow' }, comp2: { type: 'power', verse: 'hold', chorus: 'power8', pre: 'power8' },
      keys: { type: 'block', verse: 'arp8', chorus: 'quarters', bridge: 'hold' }, lead: { dens: 0.5, sync: 0.35, center: 70 }, perc: { chorus: 'tamb' },
      tracks: [KIT('Break-Kit'), TR('perc', 'Tamburin', 'drum', 'Lo-Fi-Kit', { vol: 0.35 }), TR('bass', 'Bass', 'synth', 'Knurr-Bass', { ac: 'bass_electric', acTh: 0.05 }),
        TR('comp', 'Akustikgitarre', 'guitar', 'Akustik-DI', { ac: 'guitar_steel', acTh: 0.2, pan: -0.55 }), TR('comp2', 'E-Gitarre', 'guitar', 'Crunch-Rhythmus', { pan: 0.65 }),
        TR('keys', 'Klavier', 'rompler', 'Orgel', { ac: 'piano', acTh: 0.2 }), TR('lead', 'Lead', 'synth', 'Säge-Lead', { ac: 'sax', acTh: 0.85 }), TR('lead2', 'Lead-Gitarre', 'guitar', 'Fuzz-Lead', { vol: 0.42 }),
        TR('counter', 'Streicher', 'rompler', 'Streicher-ROM', { ac: 'strings_ens', acTh: 0.4 }), FXT]
    }),
    ST('synthpop', 'Synth-Pop', G_ROCK, [108, 128], {
      modes: 'both', acBias: -0.3, pre: 0.7, rueck: 0.4,
      prog: { maj: { verse: ['pop2', 'pop4'], chorus: ['pop1', 'chMaj'], bridge: ['bridgeMaj2'] }, min: { verse: ['minA', 'minB'], chorus: ['minF', 'trance2'], bridge: ['minE'] } },
      groove: { intro: 'synthpop', verse: 'synthpop', pre: 'synthpop', chorus: 'fourCh', bridge: 'pop', solo: 'fourCh', outro: 'synthpop' }, perc: { verse: 'tamb', chorus: 'shaker' },
      bass: { verse: 'root8', chorus: 'octave', bridge: 'half', intro: 'root8' }, comp: { type: 'close', verse: 'stab', chorus: 'stabOff', bridge: 'hold' },
      arp: { pat: '0123', rate: 1 }, lead: { dens: 0.5, sync: 0.4, center: 71 },
      tracks: [KIT('Techno-Kit', { acTh: 9 }), TR('perc', 'Perkussion', 'drum', 'Hybrid-Kit', { vol: 0.35 }), TR('bass', 'Bass', 'synth', 'EBM-Bass'), TR('comp', 'Stabs', 'synth', 'Stab'),
        TR('arp', 'Arp', 'synth', 'Puls-Arp'), TR('pad', 'Pad', 'synth', 'Breit-Pad'), TR('lead', 'Lead', 'synth', 'Rechteck-Lead'), TR('lead2', 'Hook-Synth', 'synth', 'Säge-Lead', { vol: 0.42 }),
        TR('counter', 'Streicher', 'rompler', 'Streicher-ROM', { ac: 'strings_ens', acTh: 0.5 }), FXT]
    }),
    ST('bluesrock', 'Blues-Rock', G_ROCK, [78, 108], {
      form: 'blues', feel: 'triplet', modes: 'maj', majScales: ['blues'], blue: true, acBias: 0.35, kind: 'ind',
      prog: { maj: { chorus: ['blues', 'blues2'] } }, oneProg: true,
      groove: { intro: 'shuffle', chorus12: 'shuffle', solo: 'shuffleCh', outro: 'shuffle', chorus: 'shuffleCh' },
      bass: { intro: 'boogie', chorus12: 'boogie', solo: 'boogie', outro: 'half', chorus: 'boogie' }, comp: { type: 'power', intro: 'blues', chorus12: 'blues', solo: 'blues', outro: 'hold', chorus: 'blues' },
      keys: { type: 'comp', chorus12: 'jazz2', solo: 'jazz2' }, lead: { dens: 0.45, sync: 0.35, center: 69 }, rit: 0.7, fills: ['trip', 'flam'], master: { humanize: 0.7, drive: 0.25, grit: 0.35 },
      tracks: [KIT('Break-Kit'), TR('bass', 'Bass', 'synth', 'Knurr-Bass', { ac: 'bass_electric', acTh: 0.05 }), TR('comp', 'Rhythmusgitarre', 'guitar', 'Crunch-Rhythmus', { pan: -0.6 }),
        TR('keys', 'Orgel', 'rompler', 'Orgel', { ac: 'piano', acTh: 0.6, pan: 0.4 }), TR('lead', 'Lead-Gitarre', 'guitar', 'Fuzz-Lead'), TR('lead2', 'Mundharmonika', 'synth', 'Rechteck-Lead', { vol: 0.35, ac: 'sax', acTh: 0.7 })]
    }),
    ST('synthwave', 'Synthwave / Retrowave', G_EL, [80, 110], {
      modes: 'min', minScales: ['minor', 'dorian'], acBias: -0.4, pre: 0.6,
      prog: { min: { verse: ['sw1', 'sw2'], chorus: ['sw3', 'minF'], bridge: ['minE'], pre: ['preMin2'] } },
      groove: { intro: 'hats', verse: 'synthwave', pre: 'synthwave', chorus: 'synthwaveCh', bridge: 'pop', solo: 'synthwaveCh', outro: 'synthwave' },
      bass: { verse: 'synthwave', chorus: 'root16', bridge: 'half', intro: 'synthwave', outro: 'synthwave' }, arp: { pat: '01230123', rate: 1 },
      lead: { dens: 0.45, sync: 0.3, center: 72 }, master: { width: 0.85, reverb: 0.32, delay: 0.35, tape: 0.55 },
      tracks: [KIT('Techno-Kit', { acTh: 9 }), TR('bass', 'Bass', 'synth', 'Knurr-Bass'), TR('arp', 'Arp', 'synth', 'Puls-Arp'), TR('pad', 'Pad', 'synth', 'Breit-Pad'),
        TR('lead', 'Lead', 'synth', 'Säge-Lead'), TR('lead2', 'Hook-Dopplung', 'synth', 'Rechteck-Lead', { vol: 0.38 }), TR('counter', 'Gegenstimme', 'synth', 'Rechteck-Lead', { vol: 0.32 }), FXT]
    }),
    ST('house', 'House', G_EL, [120, 128], {
      form: 'edm', modes: 'both', minScales: ['dorian', 'minor'], majScales: ['major'], acBias: -0.2, swing: [0.04, 0.12], rit: 0, end: 'fade',
      prog: { min: { verse: ['house1', 'minA'], chorus: ['house1'], bridge: ['minE'], pre: ['minA'] }, maj: { verse: ['houseMaj', 'houseMaj2'], chorus: ['houseMaj'], bridge: ['houseMaj2'], pre: ['houseMaj'] } },
      groove: { intro: 'houseV', build: 'roll', drop: 'house', breakdown: 'none', outro: 'houseV' }, perc: { drop: 'shaker', build: 'shaker', outro: 'shaker' },
      bass: { build: 'house', drop: 'house', breakdown: 'whole', intro: 'house', outro: 'house' }, keys: { type: 'stab', build: 'houseStab', drop: 'houseStab', breakdown: 'hold', intro: 'houseStab' },
      lead: { dens: 0.4, sync: 0.5, center: 72 }, vox: 0.3, arr: { intro: { kit: 1, keys: 0.5 } }, master: { pump: 0.55, drive: 0.2, grit: 0.25, width: 0.7 },
      tracks: [KIT('Techno-Kit', { acTh: 9 }), TR('perc', 'Shaker', 'drum', 'Lo-Fi-Kit', { vol: 0.35 }), TR('bass', 'Bass', 'synth', 'Sub-Bass'), TR('keys', 'Klavier', 'rompler', 'Orgel', { ac: 'piano', acTh: 0.35 }),
        TR('pad', 'Pad', 'synth', 'Breit-Pad'), TR('lead', 'Lead', 'synth', 'Rechteck-Lead'), TR('vox', 'Vox', 'vox', 'Chor-Droide'), FXT]
    }),
    ST('melotechno', 'Techno (melodisch)', G_EL, [120, 128], {
      form: 'edm', modes: 'min', minScales: ['minor', 'dorian', 'phrygian'], acBias: -0.4, rit: 0, end: 'fade',
      prog: { min: { verse: ['techno2', 'minA'], chorus: ['minA', 'minB'], bridge: ['amb3'], pre: ['techno2'] } },
      groove: { intro: 'four', build: 'roll', drop: 'fourCh', breakdown: 'none', outro: 'four' }, perc: { drop: 'metal', build: 'metal' },
      bass: { build: 'trance', drop: 'ebm', breakdown: 'whole', intro: 'house', outro: 'house' }, arp: { pat: '02130213', rate: 1 },
      lead: { dens: 0.3, sync: 0.35, center: 70 }, arr: { intro: { kit: 1 } }, master: { pump: 0.45, width: 0.75, reverb: 0.3, delay: 0.35 },
      tracks: [KIT('Techno-Kit', { acTh: 9 }), TR('perc', 'Perkussion', 'drum', 'Hybrid-Kit', { vol: 0.35 }), TR('bass', 'Bass', 'synth', 'EBM-Bass'), TR('arp', 'Sequenz', 'synth', 'Puls-Arp'),
        TR('pad', 'Pad', 'synth', 'Dunkel-Pad'), TR('lead', 'Lead', 'synth', 'Säge-Lead'), TR('counter', 'Streicher', 'synth', 'Breit-Pad', { ac: 'strings_ens', acTh: 0.55, vol: 0.32 }), FXT]
    }),
    ST('trance', 'Trance', G_EL, [134, 140], {
      form: 'edm', modes: 'min', minScales: ['minor', 'harmonicMinor'], acBias: -0.4, rit: 0, end: 'fade', rueck: 0,
      prog: { min: { verse: ['trance1', 'trance3'], chorus: ['trance2', 'trance1'], bridge: ['minE'], pre: ['trance3'] } },
      groove: { intro: 'four', build: 'roll', drop: 'trance', breakdown: 'none', outro: 'four' },
      bass: { build: 'trance', drop: 'trance', breakdown: 'whole', intro: 'trance', outro: 'trance' }, arp: { pat: '0123210', rate: 1 },
      lead: { dens: 0.55, sync: 0.35, center: 72 }, arr: { intro: { kit: 1 }, breakdown: { lead: 1 } }, master: { pump: 0.5, width: 0.8, reverb: 0.35, delay: 0.35 },
      tracks: [KIT('Techno-Kit', { acTh: 9 }), TR('bass', 'Bass', 'synth', 'EBM-Bass'), TR('arp', 'Arp', 'synth', 'Puls-Arp'), TR('pad', 'Pad', 'synth', 'Breit-Pad'),
        TR('lead', 'Supersaw', 'synth', 'Säge-Lead', { params: { 'unison.voices': 3, 'unison.detune': 26, 'unison.spread': 0.8 } }), TR('lead2', 'Pluck', 'synth', 'Rechteck-Lead', { vol: 0.38 }), FXT]
    }),
    ST('dnb', 'Drum & Bass', G_EL, [170, 176], {
      form: 'edm', modes: 'both', minScales: ['minor', 'dorian'], majScales: ['major'], acBias: -0.2, rit: 0, end: 'fade',
      prog: { min: { verse: ['minA', 'trance3'], chorus: ['minF', 'minA'], bridge: ['minE'], pre: ['minB'] }, maj: { verse: ['chill3', 'houseMaj'], chorus: ['houseMaj'], bridge: ['houseMaj2'], pre: ['chill3'] } },
      groove: { intro: 'hats', build: 'dnb', drop: 'dnbCh', breakdown: 'none', outro: 'dnb' },
      bass: { build: 'dnb', drop: 'dnb', breakdown: 'whole', intro: 'whole', outro: 'dnb' }, keys: { type: 'block', drop: 'hold', breakdown: 'arp8', build: 'hold', intro: 'arp8' },
      lead: { dens: 0.35, sync: 0.4, center: 72 }, master: { pump: 0.35, width: 0.75, reverb: 0.3 },
      tracks: [KIT('Break-Kit', { acTh: 9 }), TR('bass', 'Reese', 'synth', 'Knurr-Bass'), TR('keys', 'Rhodes', 'rompler', 'FM-Glocke', { ac: 'piano', acTh: 0.45 }), TR('pad', 'Pad', 'synth', 'Breit-Pad'),
        TR('lead', 'Lead', 'synth', 'Rechteck-Lead'), TR('vox', 'Vox', 'vox', 'Chor-Droide'), FXT]
    }),
    ST('bigbeat', 'Breakbeat / Big Beat', G_EL, [100, 128], {
      form: 'edm', modes: 'min', minScales: ['dorian', 'minor'], acBias: -0.1, rit: 0, kind: 'ind',
      prog: { min: { verse: ['bigbeat', 'funk1'], chorus: ['bigbeat', 'minB'], bridge: ['funk3'], pre: ['funk1'] } },
      groove: { intro: 'brk', build: 'brk', drop: 'brkCh', breakdown: 'hats', outro: 'brk' }, perc: { drop: 'tamb', build: 'tamb' },
      bass: { build: 'funk2', drop: 'funk', breakdown: 'whole', intro: 'funk2', outro: 'funk2' }, comp: { type: 'power', build: 'stab', drop: 'rockChorus', breakdown: 'hold' },
      arp: { pat: '0102', rate: 1 }, lead: { dens: 0.4, sync: 0.5, center: 70 }, vox: 0.7, arr: { intro: { kit: 1 } }, master: { drive: 0.35, grit: 0.45, pump: 0.3 }, masterAuto: true,
      tracks: [KIT('Break-Kit', { acTh: 9 }), TR('perc', 'Tamburin', 'drum', 'Lo-Fi-Kit', { vol: 0.35 }), TR('bass', 'Bass', 'synth', 'Knurr-Bass'), TR('comp', 'Gitarre', 'guitar', 'Fuzz-Lead', { pan: -0.5, vol: 0.45 }),
        TR('arp', 'Acid', 'synth', 'Acid-Linie'), TR('lead', 'Lead', 'synth', 'Säge-Lead'), TR('vox', 'Vox', 'vox', 'Kommando'), FXT]
    }),
    ST('dubstep', 'Dubstep / Halftime-Bass', G_EL, [138, 142], {
      form: 'edm', modes: 'min', minScales: ['phrygian', 'minor'], acBias: -0.4, rit: 0, kind: 'ind',
      prog: { min: { verse: ['dub', 'phr'], chorus: ['dub', 'phr2'], bridge: ['amb1'], pre: ['dub'] } },
      groove: { intro: 'none', build: 'roll', drop: 'dubCh', breakdown: 'none', outro: 'dub' },
      bass: { build: 'whole', drop: 'wobble', breakdown: 'whole', intro: 'whole', outro: 'wobble' }, lead: { dens: 0.35, sync: 0.4, center: 70 }, vox: 0.5,
      master: { drive: 0.35, grit: 0.55, pump: 0.4 }, masterAuto: true,
      tracks: [KIT('Techno-Kit', { acTh: 9 }), TR('bass', 'Wobble-Bass', 'synth', 'Knurr-Bass', { params: { 'lfo.filter': 0.6, 'lfo.rate': 4 } }), TR('pad', 'Pad', 'synth', 'Dunkel-Pad'),
        TR('lead', 'Lead', 'synth', 'Rechteck-Lead'), TR('keys', 'Glocke', 'rompler', 'FM-Glocke', { vol: 0.3 }), TR('vox', 'Vox', 'vox', 'Tiefer Wächter'), FXT],
      keys: { type: 'stab', breakdown: 'hold', build: 'stab', drop: 'stab' }
    }),
    ST('funk', 'Funk', G_GR, [96, 112], {
      modes: 'min', minScales: ['dorian', 'minorPent'], swing: [0.1, 0.2], acBias: 0.25, stop: 0.6, pre: 0.5,
      prog: { min: { verse: ['funk1', 'funk2'], chorus: ['funk3', 'funk2'], bridge: ['funkPre'], pre: ['funkPre'] } },
      groove: { intro: 'funk', verse: 'funk', pre: 'funk', chorus: 'funkCh', bridge: 'brk', solo: 'funkCh', outro: 'funk' }, perc: { chorus: 'conga', verse: 'shaker' },
      bass: { verse: 'funk', chorus: 'funk2', bridge: 'funk2', intro: 'funk', outro: 'funk' }, comp: { type: 'triadHi', verse: 'funk', chorus: 'funk', bridge: 'skank2' },
      comp2: { type: 'triadHi', verse: 'funk2', chorus: 'funk2' }, brass: { type: 'stab', verse: 'brassFunk', chorus: 'brassFunk', bridge: 'brassFunk' },
      lead: { dens: 0.5, sync: 0.6, center: 70 }, master: { drive: 0.12, grit: 0.25, tape: 0.55, humanize: 0.65 }, vox: 0.3,
      tracks: [KIT('Break-Kit', { acTh: 0.4 }), TR('perc', 'Perkussion', 'drum', 'Lo-Fi-Kit', { vol: 0.35 }), TR('bass', 'Bass', 'rompler', 'Slap-Bass', { ac: 'bass_electric', acTh: 0.3 }),
        TR('comp', 'Gitarre', 'guitar', 'Clean-Arpeggio', { ac: 'guitar_electric', acTh: 0.4, pan: 0.5 }), TR('comp2', 'Clavinet', 'rompler', 'Clavi-Funk', { pan: -0.5 }),
        TR('brass', 'Bläser', 'rompler', 'Blech-Stich', { ac: 'trumpet', acTh: 0.25 }), TR('lead', 'Lead', 'synth', 'Rechteck-Lead', { ac: 'sax', acTh: 0.35 }),
        TR('pad', 'Orgel', 'rompler', 'Orgel', { vol: 0.28 }), TR('vox', 'Vox', 'vox', 'Funk-Roboter'), FXT]
    }),
    ST('disco', 'Disco', G_GR, [112, 124], {
      modes: 'both', minScales: ['minor', 'dorian'], majScales: ['major'], acBias: 0.3, swing: [0, 0.06], rueck: 0.4,
      prog: { min: { verse: ['disco1'], chorus: ['disco1', 'minF'], bridge: ['minE'] }, maj: { verse: ['disco3', 'disco2'], chorus: ['disco2'], bridge: ['bridgeMaj2'] } },
      groove: { intro: 'disco', verse: 'disco', pre: 'disco', chorus: 'disco', bridge: 'pop', solo: 'disco', outro: 'disco' }, perc: { verse: 'tamb', chorus: 'cowbell' },
      bass: { verse: 'disco', chorus: 'disco', bridge: 'pop', intro: 'disco', outro: 'disco' }, comp: { type: 'triadHi', verse: 'disco', chorus: 'disco', bridge: 'skank2' },
      brass: { type: 'stab', verse: 'brassDisco', chorus: 'brassDisco' }, lead: { dens: 0.5, sync: 0.45, center: 72 }, master: { pump: 0.3, drive: 0.12, grit: 0.15 },
      tracks: [KIT('Break-Kit', { acTh: 0.4 }), TR('perc', 'Perkussion', 'drum', 'Lo-Fi-Kit', { vol: 0.35 }), TR('bass', 'Bass', 'synth', 'Knurr-Bass', { ac: 'bass_electric', acTh: 0.2 }),
        TR('comp', 'Gitarre', 'guitar', 'Clean-Arpeggio', { ac: 'guitar_electric', acTh: 0.45, pan: -0.5 }), TR('pad', 'Streicher', 'rompler', 'Streicher-ROM', { ac: 'strings_ens', acTh: 0.35 }),
        TR('brass', 'Bläser', 'rompler', 'Blech-Stich', { ac: 'trumpet', acTh: 0.35, pan: 0.3 }), TR('lead', 'Lead', 'synth', 'Rechteck-Lead', { ac: 'flute', acTh: 0.6 }), FXT]
    }),
    ST('boombap', 'Hip-Hop Boom-Bap', G_GR, [84, 96], {
      form: 'loop', modes: 'min', minScales: ['dorian', 'minor'], swing: [0.18, 0.3], laid: 0.15, acBias: 0.1, kind: 'ind', vox: 0.7, fx: false, rueck: 0,
      prog: { min: { verse: ['boom1', 'boom2'], chorus: ['boom2', 'lofiMin2'], bridge: ['funkPre'] } },
      groove: { intro: 'boom', verse: 'boom', chorus: 'boomCh', bridge: 'boom', outro: 'boom' }, perc: { chorus: 'rim' },
      bass: { verse: 'boombap', chorus: 'boombap', bridge: 'half', intro: 'boombap', outro: 'boombap' }, keys: { type: 'comp', verse: 'jazz2', chorus: 'jazz', bridge: 'lofi' },
      lead: { dens: 0.3, sync: 0.4, center: 72 }, master: { tape: 0.65, grit: 0.3, drive: 0.2, humanize: 0.6 }, arr: { verse: { lead: 0.5 } },
      tracks: [KIT('Lo-Fi-Kit', { acTh: 9 }), TR('perc', 'Rimshot', 'drum', 'Break-Kit', { vol: 0.3 }), TR('bass', 'Bass', 'synth', 'Sub-Bass', { ac: 'bass_upright', acTh: 0.5 }),
        TR('keys', 'Keys', 'rompler', 'Orgel', { ac: 'piano', acTh: 0.3 }), TR('lead', 'Sample-Hook', 'rompler', 'FM-Glocke'), TR('lead2', 'Bläser-Hook', 'rompler', 'Blech-Stich', { vol: 0.35, ac: 'sax', acTh: 0.5 }),
        TR('vox', 'Vox', 'vox', 'Funk-Roboter')]
    }),
    ST('trap', 'Trap', G_GR, [130, 150], {
      form: 'loop', modes: 'min', minScales: ['harmonicMinor', 'phrygian', 'minor'], hatRolls: true, acBias: -0.2, kind: 'ind', vox: 0.6, rueck: 0,
      prog: { min: { verse: ['trap', 'trap2'], chorus: ['trap2', 'minD'], bridge: ['doom2'] } },
      groove: { intro: 'none', verse: 'trap', chorus: 'trapCh', bridge: 'trap', outro: 'trap' },
      bass: { verse: 'trap808', chorus: 'trap808', bridge: 'whole', intro: 'whole', outro: 'trap808' }, lead: { dens: 0.35, sync: 0.45, center: 74 },
      master: { drive: 0.25, grit: 0.35, tape: 0.35, pump: 0.25 },
      tracks: [KIT('Techno-Kit', { acTh: 9 }), TR('bass', '808', 'synth', 'Sub-Bass', { params: { glide: 90, 'glide.mode': 'legato', 'aenv.s': 0.85, 'aenv.r': 400 } }),
        TR('lead', 'Glocken-Hook', 'rompler', 'FM-Glocke', { ac: 'flute', acTh: 0.7 }), TR('pad', 'Pad', 'synth', 'Dunkel-Pad'), TR('counter', 'Streicher', 'rompler', 'Streicher-ROM', { ac: 'strings_ens', acTh: 0.45 }),
        TR('vox', 'Vox', 'vox', 'Tiefer Wächter'), FXT]
    }),
    ST('reggae', 'Reggae / Dub', G_GR, [68, 82], {
      modes: 'both', minScales: ['minor', 'dorian'], majScales: ['major', 'mixolydian'], swing: [0.1, 0.18], acBias: 0.25, rueck: 0, pre: 0.2, delaySync: '1/4.',
      prog: { min: { verse: ['reggae2', 'reggae4'], chorus: ['reggae4', 'minB'], bridge: ['minE'] }, maj: { verse: ['reggae1', 'reggae3'], chorus: ['reggae3', 'pop1'], bridge: ['bridgeMaj'] } },
      groove: { intro: 'reggae', verse: 'reggae', pre: 'reggae', chorus: 'steppers', bridge: 'reggae', solo: 'reggae', outro: 'reggae' }, perc: { verse: 'rim', chorus: 'rim' },
      bass: { verse: 'reggae', chorus: 'steppers', bridge: 'reggae', intro: 'reggae', outro: 'reggae' }, comp: { type: 'triadHi', verse: 'skank', chorus: 'skank2', bridge: 'skank', intro: 'skank', outro: 'skank' },
      keys: { type: 'stab', verse: 'bubble', chorus: 'bubble' }, lead: { dens: 0.4, sync: 0.45, center: 70 }, dub: true,
      master: { tape: 0.6, delay: 0.45, drive: 0.1, grit: 0.15, humanize: 0.6 },
      tracks: [KIT('Break-Kit', { acTh: 0.45 }), TR('perc', 'Rim', 'drum', 'Lo-Fi-Kit', { vol: 0.3 }), TR('bass', 'Bass', 'synth', 'Sub-Bass', { ac: 'bass_electric', acTh: 0.4 }),
        TR('comp', 'Skank-Gitarre', 'guitar', 'Clean-Arpeggio', { ac: 'guitar_electric', acTh: 0.45, pan: 0.45 }), TR('keys', 'Orgel', 'rompler', 'Orgel', { pan: -0.45 }),
        TR('lead', 'Melodica', 'synth', 'Rechteck-Lead', { ac: 'clarinet', acTh: 0.5 }), TR('brass', 'Bläser', 'rompler', 'Blech-Stich', { ac: 'trombone', acTh: 0.5 }), FXT],
      brass: { type: 'stab', verse: 'skank2', chorus: 'brassFunk' }
    }),
    ST('lofi', 'Lo-Fi-Beats', G_GR, [70, 88], {
      form: 'loop', modes: 'both', minScales: ['dorian', 'minor'], majScales: ['major', 'lydian'], swing: [0.2, 0.32], laid: 0.18, acBias: 0.3, fx: false, rueck: 0, end: 'fade', stop: 0.2,
      prog: { min: { verse: ['lofiMin', 'lofiMin2'], chorus: ['lofiMin2', 'lofiMin'], bridge: ['funkPre'] }, maj: { verse: ['lofi1', 'lofi2'], chorus: ['lofi2', 'chill1'], bridge: ['bridgeMaj2'] } },
      groove: { intro: 'none', verse: 'lofi', chorus: 'lofi', bridge: 'lofi', outro: 'lofi' }, perc: { verse: 'shaker', chorus: 'shaker' },
      bass: { verse: 'lofi', chorus: 'lofi', bridge: 'half', intro: 'whole', outro: 'lofi' }, keys: { type: 'comp', verse: 'lofi', chorus: 'jazz2', bridge: 'lofi', intro: 'lofi', outro: 'lofi' },
      lead: { dens: 0.3, sync: 0.35, center: 74 }, master: { tape: 0.75, grit: 0.25, drive: 0.1, humanize: 0.7, width: 0.55 },
      tracks: [KIT('Lo-Fi-Kit', { acTh: 9 }), TR('perc', 'Shaker', 'drum', 'Lo-Fi-Kit', { vol: 0.3 }), TR('bass', 'Bass', 'synth', 'Sub-Bass', { ac: 'bass_upright', acTh: 0.35 }),
        TR('keys', 'E-Piano', 'rompler', 'FM-Glocke', { ac: 'piano', acTh: 0.2 }), TR('lead', 'Melodie', 'rompler', 'FM-Glocke', { ac: 'guitar_nylon', acTh: 0.5 }), TR('pad', 'Chor', 'rompler', 'Lo-Fi-Chor', { vol: 0.28 })]
    }),
    ST('ambient', 'Dark Ambient', G_FILM, [60, 80], {
      form: 'ambient', modes: 'min', minScales: ['phrygian', 'minor', 'locrian'], acBias: 0, kind: 'ind', end: 'fade', rueck: 0, stop: 0,
      prog: { min: { verse: ['amb1', 'amb2'], chorus: ['amb3', 'amb4'], bridge: ['amb2'] } },
      groove: { intro: 'none', verse: 'ambient', chorus: 'ambient', breakdown: 'none', outro: 'none' }, perc: { verse: 'sparse', chorus: 'sparse' },
      bass: { verse: 'doom', chorus: 'whole', breakdown: 'whole', intro: 'whole', outro: 'whole' }, lead: { dens: 0.15, sync: 0.1, center: 74 }, fills: ['toms'],
      master: { reverb: 0.6, width: 0.75, drive: 0.08, grit: 0.25, delay: 0.45, pump: 0.05 },
      tracks: [KIT('Ambient-Kit', { acTh: 0.75 }), TR('perc', 'Metall', 'drum', 'Ambient-Kit', { params: { 'perc.tune': -5 } }), TR('bass', 'Sub', 'synth', 'Sub-Bass', { ac: 'contrabass', acTh: 0.5 }),
        TR('drone', 'Drohne', 'synth', 'Drohne'), TR('pad', 'Pad', 'synth', 'Dunkel-Pad'), TR('lead', 'Glocke', 'rompler', 'FM-Glocke', { ac: 'tubular', acTh: 0.3 }),
        TR('counter', 'Cello', 'synth', 'Breit-Pad', { ac: 'cello', acTh: 0.3 }), FXT]
    }),
    ST('trailer', 'Orchestral / Trailer', G_FILM, [80, 100], {
      form: 'trailer', modes: 'min', minScales: ['minor', 'harmonicMinor'], acBias: 0.6, rueck: 0.7, rit: 0.6, stop: 0.6, kind: 'ind',
      prog: { min: { verse: ['trailer1', 'trailer3'], chorus: ['trailer2', 'trailer1'], bridge: ['minE'], pre: ['preMin2'] } },
      groove: { intro: 'none', verse: 'trailer', build: 'trailer', climax: 'trailerCh', brk: 'none', outro: 'trailer' }, perc: { verse: 'taiko', build: 'taiko', climax: 'taikoCh', outro: 'taiko' },
      bass: { verse: 'ost8', build: 'ost8', climax: 'ost8', intro: 'whole', outro: 'whole', brk: 'whole' }, comp: { type: 'close', verse: 'ost8', build: 'ost16', climax: 'ost16', intro: 'hold', brk: 'hold' },
      brass: { type: 'fanfare', verse: 'half', build: 'fanfare', climax: 'fanfare' }, lead: { dens: 0.3, sync: 0.15, center: 67 }, masterAuto: true,
      master: { reverb: 0.42, width: 0.8, drive: 0.15, grit: 0.25, tape: 0.3, humanize: 0.5 },
      tracks: [KIT('Ambient-Kit', { acTh: 0.4 }), TR('perc', 'Taiko', 'drum', 'Ambient-Kit', { vol: 0.75 }), TR('bass', 'Kontrabässe', 'synth', 'Sub-Bass', { ac: 'contrabass', acTh: 0.1 }),
        TR('comp', 'Streicher-Ostinato', 'rompler', 'Streicher-ROM', { ac: 'strings_ens', acTh: 0.1 }), TR('brass', 'Blechbläser', 'rompler', 'Blech-Stich', { ac: 'trombone', acTh: 0.2 }),
        TR('pad', 'Chor', 'rompler', 'Chor-Aah'), TR('lead', 'Horn-Thema', 'synth', 'Säge-Lead', { ac: 'horn', acTh: 0.1 }), TR('lead2', 'Violinen', 'rompler', 'Streicher-ROM', { ac: 'violin', acTh: 0.2, vol: 0.4 }),
        TR('hits', 'Pauke', 'rompler', 'Orchester-Hit', { ac: 'timpani', acTh: 0.1 }), FXT]
    }),
    ST('chill', 'Chill-out / Downtempo', G_FILM, [84, 100], {
      modes: 'both', minScales: ['dorian', 'minor'], majScales: ['major', 'lydian'], swing: [0.06, 0.14], acBias: 0.25, end: 'fade', rueck: 0.2, pre: 0.4,
      prog: { min: { verse: ['chill2', 'lofiMin'], chorus: ['lofiMin2', 'chill2'], bridge: ['minE'] }, maj: { verse: ['chill1', 'lofi2'], chorus: ['chill3', 'lofi1'], bridge: ['bridgeMaj2'] } },
      groove: { intro: 'none', verse: 'chill', pre: 'chill', chorus: 'chill', bridge: 'hats', solo: 'chill', outro: 'chill' }, perc: { verse: 'shaker', chorus: 'shaker' },
      bass: { verse: 'chill', chorus: 'chill', bridge: 'whole', intro: 'whole', outro: 'chill' }, keys: { type: 'comp', verse: 'lofi', chorus: 'jazz2', bridge: 'hold', intro: 'lofi' },
      arp: { pat: '0213', rate: 2 }, lead: { dens: 0.35, sync: 0.35, center: 72 }, master: { reverb: 0.38, width: 0.75, drive: 0.06, grit: 0.12, tape: 0.5, humanize: 0.6 },
      tracks: [KIT('Lo-Fi-Kit', { acTh: 0.6 }), TR('perc', 'Shaker', 'drum', 'Lo-Fi-Kit', { vol: 0.3 }), TR('bass', 'Bass', 'synth', 'Sub-Bass', { ac: 'bass_electric', acTh: 0.35 }),
        TR('keys', 'Keys', 'rompler', 'FM-Glocke', { ac: 'piano', acTh: 0.2 }), TR('arp', 'Arp', 'synth', 'Puls-Arp', { vol: 0.3 }), TR('pad', 'Pad', 'synth', 'Breit-Pad'),
        TR('lead', 'Lead', 'synth', 'Rechteck-Lead', { ac: 'flute', acTh: 0.3 }), FXT]
    }),
    ST('latin', 'Latin (Salsa / Samba)', G_WORLD, [92, 112], {
      modes: 'both', minScales: ['harmonicMinor', 'minor'], majScales: ['major'], acBias: 0.5, swing: [0, 0.05], stop: 0.5, rueck: 0.3, pre: 0.4, solo: 0.5,
      prog: { min: { verse: ['latin1', 'latinMin'], chorus: ['and', 'latin1'], bridge: ['minE'] }, maj: { verse: ['latin2', 'disco3'], chorus: ['latin2', 'pop1'], bridge: ['bridgeMaj2'] } },
      groove: { intro: 'latin', verse: 'latin', pre: 'latin', chorus: 'latinCh', bridge: 'latin', solo: 'latinCh', outro: 'latin' }, perc: { verse: 'clave', chorus: 'conga', bridge: 'clave', solo: 'conga', intro: 'clave', outro: 'clave' },
      bass: { verse: 'tumbao', chorus: 'tumbao', bridge: 'samba', intro: 'tumbao', outro: 'tumbao' }, keys: { type: 'montuno', verse: 'x', chorus: 'x' },
      brass: { type: 'stab', verse: 'brassLatin', chorus: 'brassLatin', bridge: 'brassLatin' }, lead: { dens: 0.5, sync: 0.5, center: 70 },
      master: { drive: 0.06, grit: 0.12, tape: 0.45, humanize: 0.65, width: 0.65 },
      tracks: [KIT('Break-Kit', { acTh: 0.2 }), TR('perc', 'Clave/Conga', 'drum', 'Hybrid-Kit', { vol: 0.5 }), TR('bass', 'Bass', 'synth', 'Sub-Bass', { ac: 'bass_upright', acTh: 0 }),
        TR('keys', 'Piano-Montuno', 'rompler', 'Orgel', { ac: 'piano', acTh: 0 }), TR('brass', 'Bläser', 'rompler', 'Blech-Stich', { ac: 'trombone', acTh: 0.1 }),
        TR('lead', 'Trompete', 'synth', 'Rechteck-Lead', { ac: 'trumpet', acTh: 0 }), TR('lead2', 'Flöte', 'synth', 'Rechteck-Lead', { ac: 'flute', acTh: 0.2, vol: 0.38 }),
        TR('comp', 'Gitarre', 'guitar', 'Clean-Arpeggio', { ac: 'guitar_nylon', acTh: 0.2, pan: 0.5 }), FXT],
      comp: { type: 'grip', verse: 'strum8', chorus: 'strum8', bridge: 'strumSlow' }
    }),
    ST('jazz', 'Jazz (Swing-Combo)', G_WORLD, [118, 168], {
      form: 'jazz', feel: 'triplet', modes: 'both', minScales: ['dorian', 'melodicMinor'], majScales: ['major'], acBias: 0.7, oneProg: true, fx: false, rueck: 0, rit: 0.5, stop: 0,
      prog: { maj: { A: ['jazzA', 'jazzA2'], B: ['jazzB', 'jazzB2'] }, min: { A: ['jazzMinA', 'jazzMinA2'], B: ['jazzMinB'] } },
      groove: { intro: 'swing', theme: 'swing', solo: 'swingCh', outro: 'swing' }, bass: { intro: 'walk', theme: 'walk', solo: 'walk', outro: 'walk' }, bassReg: [28, 52],
      keys: { type: 'comp', intro: 'jazz', theme: 'jazz', solo: 'jazz2', outro: 'hold' }, lead: { dens: 0.55, sync: 0.45, center: 70 }, fills: ['trip', 'flam'],
      master: { drive: 0.04, grit: 0.08, tape: 0.4, humanize: 0.8, pump: 0.05, width: 0.6, reverb: 0.28 },
      tracks: [KIT('Break-Kit', { acTh: 0 }), TR('bass', 'Kontrabass', 'synth', 'Sub-Bass', { ac: 'bass_upright', acTh: 0 }), TR('keys', 'Klavier', 'rompler', 'Orgel', { ac: 'piano', acTh: 0 }),
        TR('lead', 'Saxofon', 'synth', 'Rechteck-Lead', { ac: 'sax', acTh: 0 }), TR('lead2', 'Trompete', 'rompler', 'Blech-Stich', { ac: 'trumpet', acTh: 0, vol: 0.42 })]
    }),
    ST('folk', 'Folk / Akustik-Ballade', G_WORLD, [70, 100], {
      modes: 'both', majScales: ['major', 'mixolydian'], minScales: ['minor', 'dorian'], acBias: 0.7, rit: 0.7, fx: false, rueck: 0.25, pre: 0.4, stop: 0.2,
      prog: { maj: { verse: ['folk1', 'folk3'], chorus: ['folk2', 'pop3'], bridge: ['bridgeMaj'] }, min: { verse: ['folkMin', 'folkMin2'], chorus: ['minF', 'folkMin'], bridge: ['minE'] } },
      groove: { intro: 'none', verse: 'folk', pre: 'folk', chorus: 'balladCh', bridge: 'folk', solo: 'folk', outro: 'folk' }, perc: { chorus: 'shaker' },
      bass: { verse: 'ballad', chorus: 'pop', bridge: 'ballad', intro: 'whole', outro: 'ballad' }, comp: { type: 'grip', verse: 'strum8', chorus: 'strum', bridge: 'strumSlow', intro: 'strumSlow', outro: 'strumSlow' },
      arp: { pat: '0213', rate: 2 }, lead: { dens: 0.45, sync: 0.25, center: 69 }, arr: { verse: { kit: 'v2' }, intro: { kit: 0 } },
      master: { drive: 0.03, grit: 0.06, tape: 0.45, humanize: 0.75, pump: 0.05, reverb: 0.28 },
      tracks: [KIT('Break-Kit', { acTh: 0 }), TR('perc', 'Shaker', 'drum', 'Lo-Fi-Kit', { vol: 0.28 }), TR('bass', 'Bass', 'synth', 'Sub-Bass', { ac: 'bass_upright', acTh: 0 }),
        TR('comp', 'Westerngitarre', 'guitar', 'Akustik-DI', { ac: 'guitar_steel', acTh: 0, pan: -0.45 }), TR('arp', 'Picking', 'guitar', 'Clean-Arpeggio', { ac: 'guitar_nylon', acTh: 0.1, pan: 0.45 }),
        TR('lead', 'Violine', 'synth', 'Rechteck-Lead', { ac: 'violin', acTh: 0 }), TR('counter', 'Cello', 'rompler', 'Streicher-ROM', { ac: 'cello', acTh: 0 })]
    }),
    ST('ballad', 'Piano-Ballade', G_WORLD, [64, 84], {
      modes: 'both', majScales: ['major'], minScales: ['minor'], acBias: 0.7, rit: 0.8, fx: false, rueck: 0.5, pre: 0.6, stop: 0.3,
      prog: { maj: { verse: ['ballad2', 'ballad1'], chorus: ['ballad3', 'pop1'], bridge: ['ballad4'], pre: ['preMaj'] }, min: { verse: ['balladMin', 'balladMin2'], chorus: ['minF', 'minE'], bridge: ['minG'] } },
      groove: { intro: 'none', verse: 'ballad', pre: 'ballad', chorus: 'balladCh', bridge: 'ballad', solo: 'ballad', outro: 'none' },
      bass: { verse: 'ballad', chorus: 'pop', bridge: 'ballad', intro: 'whole', outro: 'whole' }, keys: { type: 'block', verse: 'arp8', chorus: 'quarters', bridge: 'arp8', intro: 'arp8', outro: 'hold' },
      lead: { dens: 0.4, sync: 0.25, center: 70 }, arr: { verse: { kit: 'v2', bass: 'v2' }, intro: { kit: 0, bass: 0 }, outro: { kit: 0 } },
      master: { drive: 0.02, grit: 0.04, tape: 0.35, humanize: 0.65, pump: 0.03, reverb: 0.32 },
      tracks: [KIT('Break-Kit', { acTh: 0 }), TR('bass', 'Bass', 'synth', 'Sub-Bass', { ac: 'bass_electric', acTh: 0 }), TR('keys', 'Flügel', 'rompler', 'Orgel', { ac: 'piano', acTh: -1, core: true }),
        TR('lead', 'Melodie', 'synth', 'Rechteck-Lead', { ac: 'clarinet', acTh: 0 }), TR('lead2', 'Violine', 'rompler', 'Streicher-ROM', { ac: 'violin', acTh: 0, vol: 0.38 }),
        TR('counter', 'Streicher', 'rompler', 'Streicher-ROM', { ac: 'strings_ens', acTh: 0 })]
    })
  ];
  var STYLE_DEFS = {}, STYLES = {};
  STYLE_LIST.forEach(function (d) { STYLE_DEFS[d.id] = d; STYLES[d.id] = { label: d.label, bpm: d.bpm.slice(), group: d.group }; });

  // ---------- Akustik-Modelle ----------
  var MODELS = {
    guitar_nylon: { f: 'pluck', range: [40, 83] }, guitar_steel: { f: 'pluck', range: [40, 86] }, guitar_electric: { f: 'pluck', range: [40, 88] },
    bass_upright: { f: 'pluck', range: [28, 67] }, bass_electric: { f: 'pluck', range: [28, 67] }, harp: { f: 'pluck', range: [24, 103] }, piano: { f: 'pluck', range: [21, 108] },
    violin: { f: 'bow', range: [55, 96] }, viola: { f: 'bow', range: [48, 84] }, cello: { f: 'bow', range: [36, 76] }, contrabass: { f: 'bow', range: [28, 60] },
    strings_ens: { f: 'bow', range: [28, 96] }, trumpet: { f: 'wind', range: [54, 84] }, trombone: { f: 'wind', range: [40, 72] }, horn: { f: 'wind', range: [41, 77] },
    clarinet: { f: 'wind', range: [50, 91] }, sax: { f: 'wind', range: [49, 80] }, flute: { f: 'wind', range: [60, 96] },
    timpani: { f: 'perc', range: [38, 57] }, marimba: { f: 'perc', range: [45, 96] }, tubular: { f: 'perc', range: [60, 77] }, plate: { f: 'perc', range: [36, 84] }, kit: { f: 'perc', range: [0, 5] }
  };
  var ARTS = { bow: ['norm', 'legato', 'stacc', 'pizz', 'trem', 'mute', 'harm'], wind: ['norm', 'legato', 'stacc', 'accent', 'mute', 'trem'],
    pluck: ['norm', 'legato', 'stacc', 'mute', 'harm', 'slide', 'accent'], perc: ['norm', 'trem', 'accent', 'stacc', 'mute'] };
  var AC_PRESET = { piano: 'Konzertflügel', guitar_nylon: 'Nylon-Gitarre', guitar_steel: 'Westerngitarre', guitar_electric: 'Westerngitarre',
    bass_upright: 'Kontrabass gezupft', bass_electric: 'E-Bass', harp: 'Konzertharfe', violin: 'Violine', viola: 'Violine', cello: 'Cello', contrabass: 'Cello',
    strings_ens: 'Streicher-Ensemble', trumpet: 'Trompete', trombone: 'Posaune', horn: 'Posaune', clarinet: 'Klarinette', sax: 'Saxofon', flute: 'Querflöte',
    timpani: 'Pauke', marimba: 'Marimba', tubular: 'Röhrenglocken', plate: 'Metallplatte' };
  function modelInfo(m) {
    var loc = MODELS[m] || MODELS.piano, pm = IG.PM && IG.PM.MODELS && IG.PM.MODELS[m], range = loc.range, arts = ARTS[loc.f];
    if (pm && pm.range && pm.range.length === 2 && m !== 'kit') range = [Math.max(range[0], pm.range[0]), Math.min(range[1], pm.range[1])];
    if (pm && pm.arts && pm.arts.length) arts = pm.arts;
    return { f: loc.f, range: range, arts: arts };
  }
  function isWind(m) { return !!(m && MODELS[m] && MODELS[m].f === 'wind'); }

  // ---------- Geräte-/FX-Helfer ----------
  function devSchema(dev) { return IG.Devices && IG.Devices.TYPES && IG.Devices.TYPES[dev] ? IG.Devices.TYPES[dev].params : null; }
  function presetName(dev, name) {
    var P = IG.Devices && IG.Devices.PRESETS && IG.Devices.PRESETS[dev];
    if (!P || P[name]) return name;
    var ks = Object.keys(P); return ks.length ? ks[0] : name;
  }
  function presetObj(dev, name) { return IG.Devices && IG.Devices.PRESETS && IG.Devices.PRESETS[dev] && IG.Devices.PRESETS[dev][name]; }
  function cleanParams(dev, params) {
    var sch = devSchema(dev); if (!sch) return params;
    var ids = {}; sch.forEach(function (p) { ids[p.id] = p; });
    var out = {}; for (var k in params) if (ids[k]) out[k] = params[k];
    return out;
  }
  function normParam(dev, preset, params, id, fallback) {
    var sch = devSchema(dev); if (!sch) return fallback;
    var p = null; sch.forEach(function (q) { if (q.id === id) p = q; });
    if (!p || p.type !== 'range') return fallback;
    var pre = presetObj(dev, preset);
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
      return { type: f.type, on: f.on !== false, params: pr };
    });
  }

  // ---------- Formplan ----------
  var TYPE_INFO = { intro: ['intro', 'Intro'], verse: ['main', 'Strophe'], pre: ['build', 'Pre-Chorus'], chorus: ['peak', 'Refrain'], bridge: ['break', 'Bridge'],
    solo: ['solo', 'Solo'], brk: ['break', 'Break'], outro: ['outro', 'Outro'], build: ['build', 'Aufbau'], drop: ['peak', 'Drop'], breakdown: ['break', 'Breakdown'],
    theme: ['main', 'Thema'], chorus12: ['main', 'Chorus'], climax: ['peak', 'Höhepunkt'] };
  var TYPE_MAT = { intro: 'intro', verse: 'verse', pre: 'pre', chorus: 'chorus', bridge: 'bridge', solo: 'solo', brk: 'bridge', outro: 'outro', build: 'pre', drop: 'chorus',
    breakdown: 'bridge', theme: 'chorus', chorus12: 'chorus', climax: 'chorus' };
  var HOOK_TYPES = ['chorus', 'drop', 'climax', 'theme', 'chorus12'];
  var DYN = { intro: 0.8, verse: 0.82, pre: 0.88, chorus: 0.97, bridge: 0.84, solo: 0.92, brk: 0.78, outro: 0.8, build: 0.82, drop: 1, breakdown: 0.76, theme: 0.9, chorus12: 0.9, climax: 1 };
  function planForm(def, bpm, r) {
    var L = [];
    function A(type, bars) { L.push({ type: type, bars: bars }); }
    var f = def.form, hasPre = r.chance(def.pre), mid = r.chance(def.solo) ? 'solo' : 'bridge';
    if (f === 'song') {
      A('intro', r.pick([4, 8])); A('verse', r.pick([8, 16])); if (hasPre) A('pre', 4); A('chorus', 8); A('verse', 8); if (hasPre) A('pre', 4); A('chorus', 8);
      A(mid, 8); if (r.chance(0.35)) A('brk', r.pick([2, 4])); A('chorus', r.pick([8, 16])); A('outro', r.pick([4, 8]));
    } else if (f === 'loop') {
      A('intro', 4); A('verse', 16); A('chorus', 8); A('verse', 16); A('chorus', 8); A('bridge', 8); A('chorus', 8); A('outro', 4);
    } else if (f === 'edm') {
      A('intro', 16); A('build', 8); A('drop', 16); A('breakdown', r.pick([8, 16])); A('build', 8); A('drop', 16); A('outro', r.pick([8, 16]));
    } else if (f === 'jazz') {
      A('intro', 4); A('theme', 16); A('solo', 16); A('solo', 16); A('theme', 16); A('outro', 4);
    } else if (f === 'blues') {
      A('intro', 4); A('chorus12', 12); A('chorus12', 12); A('solo', 12); A('chorus12', 12); A('outro', 4);
    } else if (f === 'trailer') {
      A('intro', 8); A('verse', 8); A('build', 8); A('climax', 16); A('brk', 4); A('climax', 16); A('outro', 4);
    } else {
      A('intro', 8); A('verse', 16); A('chorus', 16); A('breakdown', 8); A('chorus', 16); A('outro', 8);
    }
    function dur() { var b = 0; L.forEach(function (s) { b += s.bars; }); return b * 240 / bpm; }
    var lo = 160, hi = 250, g = 0;
    function idxOf(type, from) { for (var i = from || 0; i < L.length; i++) if (L[i].type === type) return i; return -1; }
    function lastIdx(type) { for (var i = L.length - 1; i >= 0; i--) if (L[i].type === type) return i; return -1; }
    while (dur() < lo && g++ < 40) {
      var done = false;
      if (f === 'song' || f === 'loop') {
        var v = L.filter(function (s) { return s.type === 'verse' && s.bars < 16; })[0];
        var lc = L[lastIdx('chorus')];
        if (v) { v.bars = 16; done = true; }
        else if (lc && lc.bars < 16) { lc.bars = 16; done = true; }
        else if (L[0].bars < 8) { L[0].bars = 8; done = true; }
        else if (f === 'song' && (idxOf('solo') < 0 || idxOf('bridge') < 0)) { L.splice(lastIdx('chorus'), 0, { type: idxOf('solo') < 0 ? 'solo' : 'bridge', bars: 8 }); done = true; }
        else if (f === 'loop' && g < 20) { L.splice(lastIdx('chorus'), 0, { type: 'verse', bars: 8 }, { type: 'chorus', bars: 8 }); done = true; }
        else if (g < 20) { L.splice(lastIdx('chorus'), 0, { type: 'chorus', bars: 8 }); done = true; }
      } else if (f === 'edm') {
        var bd = L.filter(function (s) { return s.type === 'breakdown' && s.bars < 16; })[0];
        if (bd) { bd.bars = 16; done = true; }
        else if (L[L.length - 1].bars < 16) { L[L.length - 1].bars = 16; done = true; }
        else { var at = lastIdx('drop') + 1; L.splice(at, 0, { type: 'breakdown', bars: 8 }, { type: 'build', bars: 8 }, { type: 'drop', bars: 16 }); done = true; }
      } else if (f === 'jazz') { L.splice(lastIdx('theme'), 0, { type: 'solo', bars: 16 }); done = true; }
      else if (f === 'blues') { L.splice(lastIdx('chorus12'), 0, { type: L.filter(function (s) { return s.type === 'solo'; }).length < 2 ? 'solo' : 'chorus12', bars: 12 }); done = true; }
      else if (f === 'trailer') { L.splice(idxOf('climax'), 0, { type: 'build', bars: 8 }); done = true; }
      else { L.splice(lastIdx('chorus'), 0, { type: 'verse', bars: 16 }); done = true; }
      if (!done) break;
    }
    g = 0;
    while (dur() > hi && g++ < 40) {
      var sh = false;
      if (f === 'song' || f === 'loop') {
        var v2 = L.filter(function (s) { return s.type === 'verse' && s.bars > 8; })[0];
        if (v2) { v2.bars = 8; sh = true; }
        else if (L[0].bars > 4) { L[0].bars = 4; sh = true; }
        else if (L[L.length - 1].bars > 4) { L[L.length - 1].bars = 4; sh = true; }
        else if (idxOf('brk') >= 0) { L.splice(idxOf('brk'), 1); sh = true; }
        else if (idxOf('pre') >= 0) { L = L.filter(function (s) { return s.type !== 'pre'; }); sh = true; }
      } else if (f === 'edm') {
        if (L[0].bars > 8) { L[0].bars = 8; sh = true; } else if (L[L.length - 1].bars > 8) { L[L.length - 1].bars = 8; sh = true; }
        else { var bk = L.filter(function (s) { return s.type === 'breakdown' && s.bars > 8; })[0]; if (bk) { bk.bars = 8; sh = true; } }
      } else if (f === 'jazz' || f === 'blues') { var si = lastIdx('solo'); if (si >= 0 && L.filter(function (s) { return s.type === 'solo'; }).length > 1) { L.splice(si, 1); sh = true; } }
      else if (f === 'trailer') { if (L[0].bars > 4) { L[0].bars = 4; sh = true; } }
      else { var s16 = L.filter(function (s) { return s.bars > 8; })[0]; if (s16) { s16.bars = 8; sh = true; } }
      if (!sh) break;
    }
    var t = 0, cnt = {};
    L.forEach(function (s, i) {
      s.t = t * SPB; s.start = t; t += s.bars; s.n = cnt[s.type] || 0; cnt[s.type] = s.n + 1;
    });
    var lastHook = -1;
    L.forEach(function (s, i) { if (HOOK_TYPES.indexOf(s.type) >= 0) lastHook = i; });
    if (lastHook >= 0) L[lastHook].final = true;
    L.forEach(function (s, i) {
      var nx = L[i + 1];
      if (nx && HOOK_TYPES.indexOf(nx.type) >= 0 && s.type !== 'intro' && s.bars >= 4 && def.stop > 0 && r.chance(def.stop)) s.stop = r.pick([4, 4, 8]);
      if (nx && (nx.type === 'chorus' || nx.type === 'drop') && (f === 'song' || f === 'loop' || f === 'edm') && r.chance(0.5)) s.turn = 1;
    });
    return L;
  }

  // ---------- Song-Kontext ----------
  function keyAtT(song, t) {
    var ks = (song.keys || []).slice().sort(function (a, b) { return a.t - b.t; }), k = ks[0] || { root: 38, scale: 'minor' };
    ks.forEach(function (x) { if (x.t <= t) k = x; });
    return { root: Math.round(num(k.root, 38)), scale: scales()[k.scale] ? k.scale : 'minor' };
  }
  var LABEL_TYPE = {};
  for (var tkey in TYPE_INFO) LABEL_TYPE[TYPE_INFO[tkey][1]] = tkey;
  function chooseProgs(S) {
    var def = S.def, r = IG.rng(S.key + '|prog'), P = (def.prog && def.prog[S.mode]) || {}, D = DEF_PROG[S.mode] || DEF_PROG.min, out = {};
    function get(name) { return (PROGS[name] || PROGS.minA).slice(); }
    if (def.form === 'jazz') {
      var a = get(r.pick(P.A || ['jazzA'])), b = get(r.pick(P.B || ['jazzB']));
      out.chorus = a.concat(a, b, a);
    } else if (def.oneProg) out.chorus = get(r.pick(P.chorus || ['blues']));
    else {
      ['verse', 'chorus', 'bridge', 'pre'].forEach(function (m) { out[m] = get(r.pick(P[m] || D[m])); });
      var g = 0, cpool = P.chorus || D.chorus; while (out.chorus.join() === out.verse.join() && g++ < 6) out.chorus = get(r.pick(cpool));
      if (out.chorus.join() === out.verse.join()) out.chorus = get(S.mode === 'maj' ? 'pop1' : 'minF');
      if (out.chorus.join() === out.verse.join()) out.chorus = get(S.mode === 'maj' ? 'pop2' : 'minE');
    }
    ['verse', 'bridge', 'pre'].forEach(function (m) { if (!out[m]) out[m] = out.chorus; });
    out.intro = out.chorus; out.outro = out.chorus; out.solo = def.oneProg ? out.chorus : out.verse;
    return out;
  }
  function buildCtx(song, salt) {
    var def = STYLE_DEFS[song.style] || STYLE_DEFS.march, gen = song.gen || {};
    var S = { song: song, def: def, style: def.id, key: String(song.seed) + '|' + def.id, salt: salt ? String(salt) : '',
      intensity: clamp(num(gen.intensity, 0.6), 0, 1), darkness: clamp(num(gen.darkness, 0.6), 0, 1), mode: gen.mode === 'maj' ? 'maj' : (gen.mode === 'min' ? 'min' : (def.modes === 'maj' ? 'maj' : 'min')),
      total: Math.max(1, Math.round(num(song.lengthBars, 64))), memo: {}, mel: {} };
    var k0 = keyAtT(song, 0);
    S.root0 = Math.round(num(gen.root0, k0.root)); S.scale0 = k0.scale;
    S.prog = chooseProgs(S);
    var form = Array.isArray(gen.form) && gen.form.length ? gen.form : null;
    if (!form) {
      var ms = (song.markers || []).slice().sort(function (a, b) { return a.t - b.t; }), cnt = {};
      form = ms.map(function (m) { var ty = LABEL_TYPE[String(m.label).replace(/ \d+$/, '').replace(/ \(Finale\)$/, '')] || 'verse'; var o = { t: m.t, type: ty, n: cnt[ty] || 0 }; cnt[ty] = o.n + 1; return o; });
      if (!form.length || form[0].t > 0) form.unshift({ t: 0, type: 'verse', n: 0 });
    }
    S.secs = form.map(function (f, i) {
      var end = i + 1 < form.length ? form[i + 1].t : S.total * SPB;
      var bars = Math.max(1, Math.round((end - f.t) / SPB));
      return { i: i, type: TYPE_INFO[f.type] ? f.type : 'verse', t: f.t, start: Math.round(f.t / SPB), bars: bars, len: bars * SPB, n: f.n || 0,
        final: !!f.final, stop: f.stop || 0, turn: !!f.turn, mat: TYPE_MAT[f.type] || 'verse' };
    }).filter(function (s) { return s.start < S.total; });
    S.secs.forEach(function (s, i) { s.next = S.secs[i + 1] || null; s.prev = S.secs[i - 1] || null; s.last = i === S.secs.length - 1; s.dyn = (DYN[s.type] || 0.85) + (s.final ? 0.03 : 0); });
    planChords(S);
    return S;
  }
  function tonicTok(S) { return S.mode === 'maj' ? (S.def.form === 'jazz' ? 'Imaj7' : (S.def.oneProg ? 'I7' : 'I')) : (S.def.form === 'jazz' ? 'i7' : 'i'); }
  function planChords(S) {
    S.secs.forEach(function (sec) {
      var prog = S.prog[sec.mat] || S.prog.chorus, out = [];
      for (var b = 0; b < sec.bars; b++) {
        var tok = prog[b % prog.length];
        if (b === sec.bars - 1 && sec.turn) tok = S.mode === 'maj' ? 'V' : (S.scale0 === 'harmonicMinor' || S.scale0 === 'phrygian' ? 'V' : 'bVII');
        if (sec.last && S.def.end === 'ring' && b >= sec.bars - 2) tok = tonicTok(S);
        var parts = tok.split('|');
        out.push(parts.map(function (tk, i) { return { at: i * SPB / parts.length, len: SPB / parts.length, ch: parseChord(tk) }; }));
      }
      sec.chords = out;
      sec.key = keyAtT(S.song, sec.t);
    });
  }
  function secAt(S, t) { var s = S.secs[0]; S.secs.forEach(function (x) { if (x.t <= t) s = x; }); return s; }
  // klingender Akkord zur absoluten Zeit t
  function chordAt(S, t) {
    var sec = secAt(S, t), rel = clamp(t - sec.t, 0, sec.len - 0.001), bar = Math.min(sec.bars - 1, Math.floor(rel / SPB)), seg = sec.chords[bar][0];
    sec.chords[bar].forEach(function (c) { if (c.at <= rel - bar * SPB + 1e-6) seg = c; });
    var key = sec.key, st = sec.t + bar * SPB + seg.at;
    return { ch: seg.ch, key: key, sec: sec, start: st, end: st + seg.len, rootPc: pc(key.root + seg.ch.root), pcs: chordPcs(key.root, seg.ch) };
  }
  function nextChord(S, c) { return c.end < S.total * SPB ? chordAt(S, c.end) : c; }

  // ---------- Melodie / Hook ----------
  var BEAT_PATS = [
    { o: [[0, 4]], k: 'q' }, { o: [[0, 2], [2, 2]], k: 'e' }, { o: [[0, 3], [3, 1]], k: 'd' }, { o: [[2, 2]], k: 's' },
    { o: [[0, 2], [2, 1], [3, 1]], k: 'f' }, { o: [[0, 1], [1, 1], [2, 2]], k: 'f' }, { o: [], k: 'r' }, { o: [[0, 8]], k: 'h', span: 2 },
    { o: [[3, 5]], k: 'p', span: 2 }, { o: [[0, 6], [6, 2]], k: 'dq', span: 2 }
  ];
  function genRhythm(r, bars, dens, sync, trip) {
    var beats = bars * 4, out = [], b = 0;
    var W = { q: 1.3 - dens * 0.8, e: 0.4 + dens * 0.9, d: 0.35 * dens, s: 0.5 * sync, f: dens * dens * 0.3, r: 0.4 - 0.3 * dens, h: 0.6 * (1 - dens) + 0.1, p: 0.45 * sync, dq: 0.35 + 0.2 * (1 - dens) };
    while (b < beats - 2) {
      var c = BEAT_PATS.filter(function (p) { return !(p.span && b + p.span > beats - 2) && !(b === 0 && (p.k === 'r' || p.k === 's' || p.k === 'p')) && !(trip && (p.k === 'd' || p.k === 'f' || p.k === 'p')); });
      var pat = wpick(r, c, function (p) { return W[p.k]; });
      pat.o.forEach(function (o) { out.push({ t: b * 4 + o[0], len: o[1] }); });
      b += pat.span || 1;
    }
    out.push({ t: (beats - 2) * 4, len: r.chance(0.5) ? 6 : 4 }); // Schlusston, danach Atempause
    return out;
  }
  function melChord(S, tAbs) { // Akkord im Referenzraum der Ausgangstonart (für notengleiche Hook-Wiederkehr)
    var c = chordAt(S, tAbs);
    return { pcs: chordPcs(S.root0, c.ch), root: pc(S.root0 + c.ch.root), scale: chordScalePcs(S.root0, S.scale0, c.ch, S.def.blue), ch: c.ch };
  }
  function pitchLine(S, rh, startAbs, o, r, src) {
    var n = rh.length, notes = rh.map(function (x) { return { t: x.t, len: x.len, note: 0, vel: 0 }; }), plen = o.bars * SPB;
    var strong = rh.map(function (x, i) { return x.t % 4 === 0 || x.len >= 3 || i === 0 || i === n - 1; });
    var prev = o.prev != null ? o.prev : o.center, i;
    for (i = 0; i < n; i++) {
      if (!strong[i]) continue;
      var mc = melChord(S, startAbs + rh[i].t), pcs = mc.pcs;
      var pos = rh[i].t / plen, tgt = src ? src[i].note : o.center - 2 + Math.sin(Math.PI * Math.min(1, pos * 1.15)) * o.arch;
      if (i === n - 1) {
        var ch = mc.ch, want = o.end === 'root' ? 0 : (o.end === 'fifth' ? 2 : 1);
        pcs = [pc(S.root0 + ch.root + ch.iv[Math.min(want, ch.iv.length - 1)])];
      }
      var best = null, bc = 1e9;
      notesWithPc(pcs, o.lo, o.hi).forEach(function (cnd) {
        var c = (src ? 3 : 1) * Math.abs(cnd - tgt) + 0.35 * Math.abs(cnd - prev) + (src ? 0 : r() * 1.2);
        if (Math.abs(cnd - prev) > 7) c += 5;
        if (c < bc) { bc = c; best = cnd; }
      });
      notes[i].note = best === null ? fit(tgt, o.lo, o.hi) : best;
      prev = notes[i].note;
    }
    for (i = 0; i < n; i++) { // Durchgangs-/Wechselnoten auf leichten Zeiten
      if (strong[i]) continue;
      var a = -1, b = -1, k;
      for (k = i - 1; k >= 0; k--) if (strong[k]) { a = k; break; }
      for (k = i + 1; k < n; k++) if (strong[k]) { b = k; break; }
      var sc = melChord(S, startAbs + rh[i].t).scale, pn = i > 0 ? notes[i - 1].note : (b >= 0 ? notes[b].note + 2 : o.center);
      var nn;
      if (b < 0) nn = stepPcs(pn, -1, sc);
      else if (a < 0) nn = stepPcs(notes[b].note, -1, sc);
      else if (notes[a].note === notes[b].note) nn = stepPcs(notes[a].note, (i - a) % 2 ? 1 : -1, sc);
      else {
        var dir = notes[b].note > pn ? 1 : -1;
        nn = stepPcs(pn, dir, sc);
        if ((dir > 0 && nn >= notes[b].note) || (dir < 0 && nn <= notes[b].note)) nn = stepPcs(notes[b].note, -dir, sc);
      }
      notes[i].note = clamp(nn, o.lo - 2, o.hi + 2);
    }
    notes.forEach(function (e, j) { // Velocity-Bogen zum Schwerpunkt der Phrase
      var p = e.t / plen;
      e.vel = 0.66 + 0.2 * Math.sin(Math.PI * Math.min(1, p * 1.1)) + (strong[j] ? 0.07 : 0) + (e.t === 0 ? 0.04 : 0);
    });
    return notes;
  }
  var PFORM = { verse: ['A', 'A2', 'A', 'A3'], chorus: ['H', 'H2', 'H', 'K'], pre: ['P', 'P2'], bridge: ['C', 'C2', 'C', 'D'], blues: ['A', 'A', 'B'], aaba: ['A', 'A', 'B', 'A'] };
  var PEND = { A: 'fifth', A2: 'root', A3: 'third', Av: 'third', H: 'third', H2: 'root', K: 'root', P: 'fifth', P2: 'fifth', C: 'fifth', C2: 'third', D: 'root', B: 'root' };
  function leadCenter(S, spec) {
    var c = S.def.lead.center;
    if (spec && spec.model) { var mr = modelInfo(spec.model).range; c = clamp(c, mr[0] + 8, mr[1] - 8); }
    return c;
  }
  function chordSig(S, startAbs, bars) { var s = []; for (var b = 0; b < bars; b++) { var c = chordAt(S, startAbs + b * SPB); s.push(c.ch.tok); var c2 = chordAt(S, startAbs + b * SPB + 8); s.push(c2.ch.tok); } return s.join(','); }
  function sectionMelody(S, sec, spec) {
    var mk = 'mel|' + sec.i + '|' + (spec && spec.model || '');
    if (S.memo[mk]) return S.memo[mk];
    var def = S.def, mat = sec.mat, hookish = mat === 'intro' || mat === 'outro';
    var matKey = hookish ? 'chorus' : (mat === 'solo' ? 'verse' : mat);
    var form = def.form === 'blues' ? PFORM.blues : (def.form === 'jazz' ? PFORM.aaba : (PFORM[matKey] || PFORM.verse)).slice();
    var pb = (def.form === 'blues' || def.form === 'jazz') ? 4 : 2;
    if (sec.bars < pb) pb = Math.max(1, sec.bars);
    if (matKey === 'verse' && sec.n >= 1 && form.length === 4) form[3] = 'Av';
    var nP = Math.floor(sec.bars / pb), out = [];
    var center = leadCenter(S, spec) + ({ verse: -3, pre: -1, chorus: 2, bridge: 0 }[matKey] || 0);
    var base = (S.salt || S.key) + '|mel|' + matKey, dens = clamp(def.lead.dens + (matKey === 'chorus' ? 0.05 : (matKey === 'verse' ? -0.05 : 0)) + (S.intensity - 0.5) * 0.15, 0.08, 0.9);
    var delta = sec.key.root - S.root0;
    var store = S.mel[base] = S.mel[base] || {};
    var prevLast = null;
    for (var p = 0; p < nP; p++) {
      var L = form[p % form.length], BL = L.charAt(0), startAbs = sec.t + p * pb * SPB;
      if (hookish && p >= 2) break; // Intro/Outro zitieren nur den Hook-Anfang
      var rkey = base + '|rh|' + BL + '|' + pb;
      var rh = store['rh' + BL] || (store['rh' + BL] = genRhythm(IG.rng(rkey), pb, dens, def.lead.sync, def.feel === 'triplet'));
      var sig = chordSig(S, startAbs, pb), notes, opt = { lo: center - 7, hi: center + 7, center: center, bars: pb, arch: (BL === 'K' || BL === 'D' || BL === 'B') ? 7 : 4, end: PEND[L] || 'root', prev: prevLast };
      var memo = store['p' + L], memoBase = store['p' + BL];
      if (memo && memo.sig === sig) notes = cp(memo.notes);
      else if (L !== BL && memoBase) notes = pitchLine(S, rh, startAbs, opt, IG.rng(base + '|' + L), memoBase.notes);
      else if (memoBase && memoBase.sig !== sig) notes = pitchLine(S, rh, startAbs, opt, IG.rng(base + '|' + L), memoBase.notes);
      else notes = pitchLine(S, rh, startAbs, opt, IG.rng(base + '|' + L));
      if (!store['p' + L]) store['p' + L] = { sig: sig, notes: cp(notes) };
      prevLast = notes.length ? notes[notes.length - 1].note : prevLast;
      notes.forEach(function (e) { out.push({ t: p * pb * SPB + e.t, len: e.len, note: e.note + delta, vel: e.vel }); });
    }
    if (out.length) { var mx = 0; out.forEach(function (e) { mx = Math.max(mx, e.note); }); if (mx > 90) out.forEach(function (e) { e.note -= 12; }); }
    S.memo[mk] = out;
    return out;
  }
  function soloSection(S, sec, spec, r) { // Solo: Akkordtöne auf Schwerpunkten, Läufe durch die Akkordskala, Phrasen mit Pausen
    var out = [], center = leadCenter(S, spec) + 2, lo = center - 9, hi = center + 10, n = center, t = 0, end = sec.len;
    while (t < end - 2) {
      var phraseEnd = Math.min(end, t + r.pick([24, 28, 32]));
      while (t < phraseEnd - 4) {
        var c = chordAt(S, sec.t + t), sc = chordScalePcs(c.key.root, c.key.scale, c.ch, S.def.blue), kind = r.pick(['run', 'run', 'arp', 'hold', 'bend']);
        if (t % 4 === 0) n = nearestPc(c.pcs, n + r.int(-3, 3), lo, hi);
        if (kind === 'run') {
          var dir = n > center + 4 ? -1 : (n < center - 4 ? 1 : (r.chance(0.5) ? 1 : -1)), k = r.int(3, 6), step = S.def.feel === 'triplet' ? 2 : r.pick([1, 2, 2]);
          for (var j = 0; j < k && t < phraseEnd - 2; j++) { out.push({ t: t, len: step, note: n, vel: j === 0 ? 0.9 : 0.72 }); n = clamp(stepPcs(n, dir, sc), lo, hi); t += step; }
        } else if (kind === 'arp') {
          for (var a = 0; a < 3 && t < phraseEnd - 2; a++) { n = nearestPc(c.pcs, n + 4, lo, hi); out.push({ t: t, len: 2, note: n, vel: 0.85 }); t += 2; }
        } else { out.push({ t: t, len: kind === 'hold' ? 6 : 4, note: n, vel: 0.92 }); t += kind === 'hold' ? 8 : 4; }
      }
      var cc = chordAt(S, sec.t + t);
      out.push({ t: t, len: 4, note: nearestPc([cc.rootPc, cc.pcs[1]], n, lo, hi), vel: 0.85 });
      t = phraseEnd + r.pick([2, 4]);
    }
    return out;
  }
  function counterSection(S, sec, spec) { // Gegenstimme aus Leittönen (Terz/Septime), Gegenbewegung, Durchgänge
    var out = [], lo = 54, hi = 72, prev = 62, r = IG.rng((S.salt || S.key) + '|counter|' + sec.mat);
    if (spec.model) { var mr = modelInfo(spec.model).range; lo = Math.max(mr[0], Math.min(lo, mr[1] - 18)); hi = Math.min(mr[1], lo + 18); }
    for (var t = 0; t < sec.len;) {
      var c = chordAt(S, sec.t + t), segEnd = Math.min(sec.len, c.end - sec.t), iv = c.ch.iv;
      var guide = [pc(c.key.root + c.ch.root + iv[1])];
      if (iv.length > 3) guide.push(pc(c.key.root + c.ch.root + iv[3])); else guide.push(pc(c.key.root + c.ch.root + iv[2]));
      var n = nearestPc(guide, prev, lo, hi), len = segEnd - t;
      if (len >= 16 && r.chance(0.5)) {
        out.push({ t: t, len: 10, note: n, vel: 0.55 });
        var sc = chordScalePcs(c.key.root, c.key.scale, c.ch, S.def.blue), nx = nextChord(S, c);
        var target = nearestPc([pc(nx.key.root + nx.ch.root + nx.ch.iv[1])], n, lo, hi);
        out.push({ t: t + 12, len: 4, note: stepPcs(target, target >= n ? -1 : 1, sc), vel: 0.5 });
      } else out.push({ t: t, len: len, note: n, vel: 0.55 });
      prev = n; t = segEnd;
    }
    return out;
  }

  // ---------- Bass ----------
  function bassSection(S, spec, sec, r) {
    var def = S.def, fig = BASS[pickOne(r, def.bass[sec.type] || def.bass[sec.mat] || def.bass.verse)] || BASS.pop, out = [];
    var lo = def.bassReg[0], hi = def.bassReg[1];
    if (spec.model) { var mr = modelInfo(spec.model).range; lo = Math.max(lo, mr[0]); hi = Math.min(Math.max(hi, lo + 14), mr[1]); }
    var prev = Math.round((lo + hi) / 2) - 4, lastRoot = prev;
    function rootNote(rpc) { var n = nearestPc([rpc], prev - 2, lo, hi); if (n > lo + 16 && n - 12 >= lo) n -= 12; return n; }
    for (var b = 0; b < sec.bars; b++) {
      if (fig.charAt(0) === 'W') { walkBar(S, sec, b, lo, hi, out, function (x) { prev = x; }); continue; }
      for (var s = 0; s < SPB; s++) {
        var ch = fig.charAt((b * SPB + s) % fig.length);
        if (ch === '-' || ch === '.') continue;
        var t = b * SPB + s, c = chordAt(S, sec.t + t), nx = nextChord(S, c), iv = c.ch.iv, root = c.rootPc, note, v = metricVel(t) * 0.9, art;
        switch (ch) {
          case 'R': note = rootNote(root); lastRoot = note; break;
          case 'L': note = lastRoot - 12 >= lo ? lastRoot - 12 : rootNote(root); break;
          case '5': note = nearestPc([pc(root + (iv.indexOf(7) >= 0 ? 7 : iv[2] || 7))], lastRoot + 5, lo, hi); break;
          case '3': note = nearestPc([pc(root + iv[1])], lastRoot + 3, lo, hi); break;
          case '7': note = nearestPc([pc(root + (iv.length > 3 ? iv[3] : 10))], lastRoot + 10, lo, hi); break;
          case '6': note = nearestPc([pc(root + 9)], lastRoot + 9, lo, hi); break;
          case '8': note = lastRoot + 12 <= hi ? lastRoot + 12 : lastRoot; v = 0.95; break;
          case 'A': { var tg = nearestPc([nx.rootPc], prev, lo, hi); note = tg - 1 >= lo ? tg - 1 : tg + 1; v *= 0.85; break; }
          case 'N': note = nearestPc([nx.rootPc], prev, lo, hi); break;
          case 'F': note = nearestPc([pc(nx.rootPc + 7)], prev, lo, hi); break;
          case 'g': note = prev; v = 0.3; art = 'mute'; break;
          default: note = rootNote(root);
        }
        var len = 1; for (var k = s + 1; k < 64; k++) { var cc = fig.charAt((b * SPB + k) % fig.length); if (cc === '-') len++; else break; }
        if (ch === 'g') len = 1;
        var e = { t: t, len: len, note: clamp(note, lo, hi), vel: v }; if (art) e.art = art;
        out.push(e); prev = e.note;
      }
    }
    return out;
  }
  function walkBar(S, sec, b, lo, hi, out, setPrev) {
    var t0 = b * SPB, c = chordAt(S, sec.t + t0), prev = out.length ? out[out.length - 1].note : 40;
    var r1 = nearestPc([c.rootPc], prev, Math.max(lo, 31), Math.min(hi, 50));
    var cEnd = chordAt(S, sec.t + t0 + 12), nx = nextChord(S, cEnd), tgt = nearestPc([nx.rootPc], r1, lo, hi);
    var sc = chordScalePcs(c.key.root, c.key.scale, c.ch, false);
    var mid = chordAt(S, sec.t + t0 + 8), n2, n3, n4 = tgt + (tgt > r1 ? -1 : 1);
    if (mid.rootPc !== c.rootPc) { n3 = nearestPc([mid.rootPc], r1, lo, hi); n2 = n3 + (n3 > r1 ? -1 : 1); }
    else { n2 = nearestPc([pc(c.rootPc + c.ch.iv[1]), pc(c.rootPc + c.ch.iv[2])], (r1 + n4) / 2, lo, hi); n3 = stepPcs(n2, n4 >= n2 ? 1 : -1, sc); if (n3 === n4) n3 = nearestPc(c.pcs, n2 + 2, lo, hi); }
    [r1, n2, n3, n4].forEach(function (n, i) { out.push({ t: t0 + i * 4, len: 4, note: clamp(n, lo, hi), vel: i === 0 ? 0.92 : (i === 2 ? 0.85 : 0.8) }); });
    setPrev(n4);
  }

  // ---------- Comping / Flächen / Arpeggien ----------
  var REG = { power: [40, 64], grip: [40, 76], close: [53, 72], shell: [50, 68], triadHi: [60, 77] };
  function voicing(type, c, prev, reg, hitType) {
    var root = c.rootPc, iv = c.ch.iv;
    if (type === 'power') {
      var n0 = nearestPc([root], prev && prev.length ? prev[0] : reg[0] + 5, reg[0], reg[0] + 11);
      return hitType === 'm' ? [n0, n0 + 7] : [n0, n0 + 7, n0 + 12];
    }
    if (type === 'grip') { var g = gripFor(root, c.ch.q, reg[1]); if (hitType === 'u') g = g.slice(-3); if (hitType === 'm') g = g.slice(0, 2); return g; }
    if (type === 'shell') {
      var gp = [pc(root + iv[1]), pc(root + (iv.length > 3 ? iv[3] : (iv[2] === 7 ? 9 : iv[2])))];
      if (iv.length > 4) gp.push(pc(root + iv[4]));
      return voiceLead(prev, gp, gp.length, reg[0], reg[1], { minGap: 1, maxSpan: 12 });
    }
    var pcs = c.pcs.slice(0, 4), n = Math.min(type === 'triadHi' ? 3 : 4, pcs.length);
    if (n === 4 && pcs.length >= 4) pcs = [pcs[0], pcs[1], pcs[3], pcs[2]];
    return voiceLead(prev, pcs, n, reg[0], reg[1], { minGap: 2, maxSpan: type === 'triadHi' ? 10 : 14 });
  }
  var HITV = { X: 0.95, x: 0.78, u: 0.62, m: 0.55 };
  function patternSection(S, sec, pat, type, reg, o) {
    var out = [], prev = null, L = pat.length;
    for (var b = 0; b < sec.bars; b++) for (var s = 0; s < SPB; s++) {
      var ch = pat.charAt((b * SPB + s) % L);
      if (!HITV[ch]) continue;
      var t = b * SPB + s, c = chordAt(S, sec.t + t), len = 1;
      if (ch !== 'm') for (var k = s + 1; k < 64; k++) { if (pat.charAt((b * SPB + k) % L) === '-') len++; else break; }
      if (c.end - sec.t < t + len) len = Math.max(1, c.end - sec.t - t);
      var v = voicing(type, c, prev, reg, ch);
      if (ch !== 'm' && ch !== 'u') prev = v;
      v.forEach(function (n) { var e = { t: t, len: len, note: n, vel: HITV[ch] * (o && o.velMul || 1) }; if (ch === 'm') e.art = 'mute'; if (len <= 1 && ch !== 'm' && o && o.stacc) e.art = 'stacc'; out.push(e); });
    }
    return out;
  }
  function padSection(S, sec, reg, o) {
    var out = [], prev = null;
    for (var t = 0; t < sec.len;) {
      var c = chordAt(S, sec.t + t), end = Math.min(sec.len, c.end - sec.t);
      var v = voiceLead(prev, c.pcs.slice(0, 4), Math.min(4, Math.max(3, c.pcs.length)), reg[0], reg[1], { minGap: 3, minSpan: 9, maxSpan: 22 });
      v.forEach(function (n) { out.push({ t: t, len: end - t, note: n, vel: (o && o.vel) || 0.5 }); });
      prev = v; t = end;
    }
    return out;
  }
  function arpSection(S, sec, cfg, reg) {
    var out = [], rate = cfg.rate || 2, pat = cfg.pat || '0123', prev = null, idx = 0;
    for (var t = 0; t < sec.len; t += rate) {
      var c = chordAt(S, sec.t + t), v = voiceLead(prev, c.pcs.slice(0, 3), 3, reg[0], Math.min(reg[1], reg[0] + 14), { minGap: 2, maxSpan: 12 });
      prev = v;
      var tones = v.concat(v.map(function (x) { return x + 12; })).filter(function (x) { return x <= reg[1] + 2; });
      var d = +pat.charAt(idx++ % pat.length);
      out.push({ t: t, len: rate, note: tones[Math.min(d, tones.length - 1)], vel: (t % 4 === 0 ? 0.8 : 0.62) });
    }
    return out;
  }
  function keysSection(S, spec, sec, r) {
    var def = S.def, k = def.keys, type = k.type, pat = pickOne(r, k[sec.type] || k[sec.mat] || k.verse || 'hold');
    if (type === 'pad') return padSection(S, sec, [52, 74], { vel: 0.45 });
    if (type === 'block') { // Zweihand: linke Hand Grundton+Oktave, rechte Hand Akkord (gebrochen oder in Vierteln)
      var out = [], prev = null;
      for (var t = 0; t < sec.len;) {
        var c = chordAt(S, sec.t + t), end = Math.min(sec.len, c.end - sec.t), lh = nearestPc([c.rootPc], 40, 36, 47);
        out.push({ t: t, len: end - t, note: lh, vel: 0.62 }); if (lh + 12 <= 55 && end - t >= 8) out.push({ t: t, len: end - t, note: lh + 12, vel: 0.5 });
        var v = voiceLead(prev, c.pcs.slice(0, 3), 3, 55, 72, { minGap: 2, maxSpan: 12 }); prev = v;
        if (pat === 'arp8') { var ord = [0, 1, 2, 1], q = 0; for (var s = t; s < end; s += 2) { out.push({ t: s, len: 2, note: v[ord[q % 4]], vel: 0.5 + 0.12 * Math.sin(Math.PI * q / 4) }); q++; } }
        else if (pat === 'quarters') { for (var s2 = t; s2 < end; s2 += 4) v.forEach(function (n) { out.push({ t: s2, len: 4, note: n, vel: s2 % 8 === 0 ? 0.62 : 0.52 }); }); }
        else v.forEach(function (n) { out.push({ t: t, len: end - t, note: n, vel: 0.55 }); });
        t = end;
      }
      return out;
    }
    if (type === 'montuno') { // Montuno: synkopierte Oktav-/Akkordfigur
      var out2 = [], pv = null, MP = [0, 2, 3, 5, 6, 8, 10, 11, 13, 14];
      for (var b = 0; b < sec.bars; b++) {
        MP.forEach(function (s, i) {
          var t = b * SPB + s, c = chordAt(S, sec.t + t), v = voiceLead(pv, c.pcs.slice(0, 3), 3, 60, 76, { minGap: 2, maxSpan: 12 }); pv = v;
          var ns = i % 3 === 0 ? [v[0], v[0] + 12] : (i % 3 === 1 ? [v[1], v[2]] : [v[2]]);
          ns.forEach(function (n) { if (n <= 88) out2.push({ t: t, len: 1, note: n, vel: i % 3 === 0 ? 0.8 : 0.62 }); });
        });
      }
      return out2;
    }
    var vt = type === 'comp' ? 'shell' : 'close', reg = type === 'comp' ? REG.shell : [55, 74];
    return patternSection(S, sec, COMP[pat] || COMP.hold, vt, reg, { stacc: type === 'stab' });
  }
  function brassSection(S, spec, sec, r) {
    var b = S.def.brass, pat = COMP[pickOne(r, b[sec.type] || b[sec.mat] || b.verse)] || COMP.brassFunk;
    var reg = [58, 79];
    if (spec.model) { var mr = modelInfo(spec.model).range; reg = [Math.max(mr[0], 52), Math.min(mr[1], 79)]; if (reg[1] - reg[0] < 12) reg = [mr[0], mr[1]]; }
    if (b.type === 'fanfare') return patternSection(S, sec, pat, 'power', [reg[0], reg[1]], {}).map(function (e) { e.art = e.len <= 2 ? 'stacc' : (e.t % 16 === 0 ? 'accent' : 'legato'); return e; });
    return patternSection(S, sec, pat, 'triadHi', reg, { stacc: true }).map(function (e) { if (e.t % 8 === 0 || e.vel > 0.9) e.art = 'accent'; return e; });
  }
  function droneSection(S, sec) {
    var k = sec.key, n = fit(k.root + 12, 36, 52);
    return [{ t: 0, len: sec.len, note: n, vel: 0.55 }, { t: 0, len: sec.len, note: n + 7, vel: 0.4 }];
  }
  function hitsSection(S, sec) { // Orchester-/Paukenschläge auf Schwerpunkte, Wirbel vor Einsätzen
    var out = [], k = sec.key;
    for (var b = 0; b < sec.bars; b++) {
      var c = chordAt(S, sec.t + b * SPB), n = nearestPc([c.rootPc], 45, 38, 55);
      if (b % 2 === 0 || sec.type === 'climax') out.push({ t: b * SPB, len: 4, note: n, vel: b % 4 === 0 ? 1 : 0.85, art: 'accent' });
      if (sec.type === 'climax' && b % 2 === 1) out.push({ t: b * SPB + 8, len: 2, note: nearestPc([pc(c.rootPc + 7)], n, 38, 55), vel: 0.8 });
    }
    if (sec.next && HOOK_TYPES.indexOf(sec.next.type) >= 0) out.push({ t: sec.len - 8, len: 8, note: nearestPc([k.root % 12], 45, 38, 55), vel: 0.9, art: 'trem' });
    return out;
  }

  // ---------- Drums ----------
  function addRow(out, str, note, bars, vmul, shift) {
    if (!str) return;
    for (var b = 0; b < bars; b++) for (var s = 0; s < SPB; s++) {
      var c = str.charAt((b * SPB + s) % str.length), v = VCH[c];
      if (v) out.push({ t: b * SPB + s + (shift || 0), len: 1, note: note, vel: v * vmul });
    }
  }
  function fillAt(out, t0, len, type, r) {
    var res = out.filter(function (e) { return e.t < t0 || e.t >= t0 + len || e.note === 0; }), k, n;
    if (type === 'trip') { n = Math.round(len * 3 / 2); for (k = 0; k < n; k++) res.push({ t: r4(t0 + k * 2 / 3), len: 0.5, note: k >= n - 3 ? 4 : 1, vel: 0.4 + 0.55 * k / Math.max(1, n - 1) }); }
    else if (type === 'r32') { for (k = 0; k < len - 2; k++) res.push({ t: t0 + k, len: 1, note: 1, vel: 0.45 + 0.3 * k / len }); for (k = 0; k < 4; k++) res.push({ t: t0 + len - 2 + k * 0.5, len: 0.5, note: 1, vel: 0.7 + k * 0.08 }); }
    else if (type === 'toms') { for (k = 0; k < len; k++) if (k % 2 === 0 || len <= 4) res.push({ t: t0 + k, len: 1, note: k >= len / 2 ? 4 : 1, vel: 0.55 + 0.4 * k / len }); }
    else if (type === 'flam') { for (k = 0; k < len; k += 2) { if (t0 + k - 0.25 >= 0) res.push({ t: r4(t0 + k - 0.25), len: 0.25, note: 1, vel: 0.35 }); res.push({ t: t0 + k, len: 1, note: 1, vel: 0.7 + 0.3 * k / len }); } }
    else { for (k = 0; k < len; k++) res.push({ t: t0 + k, len: 1, note: 1, vel: 0.4 + 0.58 * k / Math.max(1, len - 1) }); }
    return res;
  }
  function kitSection(S, spec, sec, r) {
    var def = S.def, gname = pickOne(r, def.groove[sec.type] || def.groove[sec.mat] || def.groove.verse), g = GR[gname] || GR.pop, out = [];
    var vm = sec.dyn;
    addRow(out, g.K, 0, sec.bars, vm, 0); addRow(out, g.S, 1, sec.bars, vm, def.laid || 0); addRow(out, g.H, 2, sec.bars, vm * 0.9, (def.laid || 0) * 0.4); addRow(out, g.O, 3, sec.bars, vm * 0.85, 0);
    if (sec.type === 'build' || sec.type === 'pre') { // Steigerung: Crescendo, verdichtete Snare im letzten Takt
      out.forEach(function (e) { if (e.note === 1) e.vel *= 0.55 + 0.45 * e.t / sec.len; });
      if (sec.type === 'build') { var lb = (sec.bars - 1) * SPB; out = out.filter(function (e) { return !(e.note === 1 && e.t >= lb); }); for (var q = 0; q < SPB; q++) out.push({ t: lb + q, len: 1, note: 1, vel: 0.5 + 0.5 * q / 15 }); }
    }
    if (def.hatRolls) for (var hb = 0; hb < sec.bars; hb++) if (r.chance(0.55)) {
      var st = hb * SPB + r.pick([4, 12]), trip = r.chance(0.4);
      out = out.filter(function (e) { return !(e.note === 2 && e.t >= st && e.t < st + 4); });
      for (var h = 0; h < (trip ? 6 : 8); h++) out.push({ t: r4(st + h * (trip ? 2 / 3 : 0.5)), len: 0.5, note: 2, vel: 0.45 + 0.3 * h / 8 });
    }
    if (sec.n >= 1 && (sec.type === 'verse' || HOOK_TYPES.indexOf(sec.type) >= 0) && gname !== 'none') { // dosierte Ghost-Variation
      for (var gb = 1; gb < sec.bars; gb += 2) if (r.chance(0.5)) out.push({ t: gb * SPB + r.pick([7, 9, 11, 15]), len: 1, note: 1, vel: 0.22 });
    }
    if (sec.i > 0 && ['chorus', 'drop', 'climax', 'bridge', 'theme', 'solo', 'chorus12'].indexOf(sec.type) >= 0 && gname !== 'none') { // Becken + Kick an Formgrenzen
      out = out.filter(function (e) { return !(e.t === 0 && (e.note === 2 || e.note === 3)); });
      out.push({ t: 0, len: 1, note: 3, vel: 1 }); out.push({ t: 0, len: 1, note: 0, vel: 1 });
    }
    if (gname !== 'none') {
      var ft = def.fills, stop = sec.stop || 0;
      for (var b = 3; b < sec.bars - 1; b += 4) if (r.chance(0.35)) out = fillAt(out, b * SPB + 14, 2, r.pick(ft), r);
      if (sec.next && !sec.last) {
        var fl = (sec.next && HOOK_TYPES.indexOf(sec.next.type) >= 0) ? r.pick([4, 8]) : r.pick([2, 4]);
        out = fillAt(out, sec.len - stop - fl, fl, r.pick(ft), r);
      }
    }
    return out;
  }
  function percSection(S, spec, sec, r) {
    var pn = pickOne(r, S.def.perc[sec.type] || S.def.perc[sec.mat] || null), g = PERC[pn];
    if (!g) { var pk = Object.keys(S.def.perc); g = (S.def.perc.chorus && HOOK_TYPES.indexOf(sec.type) >= 0) ? PERC[S.def.perc.chorus] : (S.def.perc.verse ? PERC[S.def.perc.verse] : (pk.length ? PERC[S.def.perc[pk[0]]] : PERC.shaker)); }
    var out = [];
    addRow(out, g.P, 5, sec.bars, sec.dyn * 0.85, 0); addRow(out, g.T, 4, sec.bars, sec.dyn, 0);
    return out;
  }

  // ---------- Vox / FX ----------
  function voxSection(S, sec, r) {
    if (!(HOOK_TYPES.indexOf(sec.type) >= 0 || (sec.type === 'verse' && sec.n === 0))) return [];
    var out = [{ t: 0, len: 6, note: r.int(0, 5), vel: 0.9 }];
    if (sec.bars >= 8 && r.chance(0.5)) out.push({ t: 4 * SPB, len: 6, note: r.int(0, 5), vel: 0.85 });
    return out;
  }

  // ---------- Akustische Idiomatik (Nachbearbeitung) ----------
  function acousticFinish(S, spec, sec, evs) {
    var m = spec.model, info = modelInfo(m), rg = info.range, out = [];
    if (m === 'kit') return evs.map(function (e) { return { t: e.t, len: e.len, note: clamp(Math.round(e.note), 0, 5), vel: e.vel }; });
    var groups = {};
    evs.forEach(function (e) { var k = r4(e.t); (groups[k] = groups[k] || []).push(e); });
    Object.keys(groups).map(Number).sort(function (a, b) { return a - b; }).forEach(function (t) {
      var g = groups[t].sort(function (a, b) { return a.note - b.note; });
      var sh = 0; while (g[0].note + sh < rg[0]) sh += 12; while (g[g.length - 1].note + sh > rg[1] && g[0].note + sh - 12 >= rg[0]) sh -= 12;
      if (info.f === 'wind' && g.length > 3) g = g.slice(-3);
      if (info.f === 'bow' && m !== 'strings_ens' && g.length > 2) g = [g[0], g[g.length - 1]];
      g.forEach(function (e) { var o = mixO(e, {}); o.note = fit(e.note + sh, rg[0], rg[1]); out.push(o); });
    });
    out.sort(function (a, b) { return a.t - b.t || a.note - b.note; });
    var quiet = sec.type === 'intro' || (sec.type === 'verse' && sec.n === 0) || sec.type === 'breakdown' || sec.type === 'brk';
    var tense = sec.type === 'pre' || sec.type === 'build' || sec.type === 'climax';
    var lastEnd = -10;
    out.forEach(function (e, i) {
      var nx = out[i + 1], tied = nx && Math.abs(nx.t - (e.t + e.len)) < 0.01, art = e.art;
      if (info.f === 'bow') {
        if (art === 'mute' || art === 'accent') art = null;
        if (!art) art = (quiet && e.len <= 2 && spec.gen !== 'lead') ? 'pizz' : (e.len >= 8 && tense ? 'trem' : (e.len <= 1 ? 'stacc' : (tied ? 'legato' : null)));
      } else if (info.f === 'wind') {
        if (art === 'mute') art = 'stacc';
        if (!art) art = e.t - lastEnd >= 2 ? (S.def.form === 'ambient' ? 'legato' : 'accent') : (e.len <= 1 ? 'stacc' : (tied ? 'legato' : null));
      } else if (info.f === 'pluck') {
        if (spec.gen === 'bass' && !art && i > 0 && Math.abs(e.note - out[i - 1].note) >= 5 && Math.abs(out[i - 1].t + out[i - 1].len - e.t) < 0.01 && IG.rng(S.key + '|sl|' + sec.i + '|' + i).chance(0.25)) art = 'slide';
        if (e.vel < 0.35 && !art) art = 'mute';
      }
      if (art && info.arts.indexOf(art) < 0) art = null;
      if (art) e.art = art; else delete e.art;
      lastEnd = Math.max(lastEnd, e.t + e.len);
    });
    return out;
  }
  function breatheAbs(notes) { // Bläser: keine Phrase länger als 24 Schritte ohne freien Schritt
    var out = [], ps = 0, pe = -2;
    notes.slice().sort(function (a, b) { return a.t - b.t; }).forEach(function (e0) {
      var e = mixO(e0, {}); e.len = Math.min(e.len, 22);
      var s0 = Math.floor(e.t + 1e-6);
      if (s0 > pe) ps = s0;
      else if (Math.ceil(e.t + e.len - 1e-6) - ps > 24) {
        var cut = s0 - 1;
        out = out.filter(function (o) { if (o.t + o.len > cut) o.len = r4(cut - o.t); return o.len >= 0.5; });
        ps = s0;
      }
      out.push(e);
      pe = -2; out.forEach(function (o) { var x = Math.ceil(o.t + o.len - 1e-6); if (x > pe) pe = x; });
    });
    return out;
  }

  // ---------- Abschnitt einer Spur ----------
  var HARMONIC = ['comp', 'comp2', 'keys', 'pad', 'brass', 'counter', 'arp'];
  function sectionEvents(S, spec, sec) {
    var mk = 'sec|' + spec.slot + '|' + (spec.model || '') + '|' + sec.i;
    if (S.memo[mk]) return S.memo[mk];
    var def = S.def, g = spec.gen, r = IG.rng((S.salt || S.key) + '|' + g + '|' + spec.slot + '|' + sec.type + '|' + sec.n), evs = [];
    var reg = spec.reg;
    switch (g) {
      case 'kit': evs = kitSection(S, spec, sec, r); break;
      case 'perc': evs = percSection(S, spec, sec, r); break;
      case 'bass': evs = bassSection(S, spec, sec, r); break;
      case 'comp': case 'comp2': {
        var cfg = g === 'comp' ? def.comp : def.comp2, type = spec.type || cfg.type || 'grip';
        var pat = COMP[pickOne(r, cfg[sec.type] || cfg[sec.mat] || cfg.verse)] || COMP.hold;
        var rg2 = reg || REG[type] || REG.grip;
        if (g === 'comp2' && type !== 'power') rg2 = [rg2[0] + 7, rg2[1] + 7];
        evs = patternSection(S, sec, pat, type, rg2, { velMul: g === 'comp2' ? 0.9 : 1 });
        break;
      }
      case 'keys': evs = keysSection(S, spec, sec, r); break;
      case 'pad': evs = padSection(S, sec, reg || [52, 74], { vel: 0.45 }); break;
      case 'arp': evs = arpSection(S, sec, def.arp, reg || [57, 81]); break;
      case 'brass': evs = brassSection(S, spec, sec, r); break;
      case 'drone': evs = droneSection(S, sec); break;
      case 'hits': evs = hitsSection(S, sec); break;
      case 'lead': evs = sec.type === 'solo' ? soloSection(S, sec, spec, r) : (sec.type === 'brk' || sec.type === 'build' ? [] : sectionMelody(S, sec, spec).map(function (e) { return mixO(e, {}); })); break;
      case 'lead2': {
        if (sec.type === 'solo') { evs = soloSection(S, sec, spec, r); break; }
        if (sec.type === 'brk' || sec.type === 'build' || sec.type === 'verse' || sec.type === 'pre') break;
        var mel = sectionMelody(S, sec, spec), mx = 0; mel.forEach(function (e) { mx = Math.max(mx, e.note); });
        var hi2 = spec.model ? modelInfo(spec.model).range[1] : 91, up = mx + 12 <= hi2 ? 12 : 0;
        evs = mel.map(function (e) { return { t: e.t, len: e.len, note: e.note + up, vel: e.vel * 0.85 }; });
        break;
      }
      case 'counter': evs = counterSection(S, sec, spec); break;
      case 'vox': evs = voxSection(S, sec, r); break;
      default: evs = [];
    }
    evs.forEach(function (e) { if (g !== 'kit' && g !== 'perc') e.vel *= sec.dyn; if (sec.type === 'pre' || sec.type === 'build') e.vel *= 0.85 + 0.15 * e.t / sec.len; });
    // Stopp vor dem Refrain: alle pausieren
    if (sec.stop && g !== 'fx') {
      var cut = sec.len - sec.stop;
      evs = evs.filter(function (e) { return e.t < cut; });
      evs.forEach(function (e) { if (e.t + e.len > cut) e.len = Math.max(0.25, cut - e.t); });
    }
    // Schluss: ausgehaltener Schlussakkord
    if (sec.last && def.end === 'ring' && g !== 'fx' && g !== 'vox' && g !== 'perc') {
      var tf = sec.len - (sec.bars >= 2 ? 2 * SPB : SPB), fl = sec.len - tf - 0.5, c = chordAt(S, sec.t + tf);
      evs = evs.filter(function (e) { return e.t < tf; });
      evs.forEach(function (e) { if (e.t + e.len > tf) e.len = Math.max(0.25, tf - e.t); });
      if (g === 'kit') { evs.push({ t: tf, len: 1, note: 3, vel: 1 }); evs.push({ t: tf, len: 1, note: 0, vel: 1 }); }
      else if (g === 'bass') evs.push({ t: tf, len: fl, note: nearestPc([c.rootPc], 36, def.bassReg[0], def.bassReg[1]), vel: 0.85 });
      else if (g === 'lead' || g === 'lead2') { var lc = leadCenter(S, spec) + (g === 'lead2' ? 12 : 0); evs.push({ t: tf, len: fl, note: nearestPc([c.rootPc, c.pcs[1]], lc, lc - 7, lc + 7), vel: 0.75 }); }
      else if (g === 'drone') evs.push({ t: tf, len: fl, note: fit(c.key.root + 12, 36, 52), vel: 0.5 });
      else if (HARMONIC.indexOf(g) >= 0 || g === 'hits') {
        var rgF = g === 'hits' ? [38, 55] : (reg || (g === 'pad' ? [52, 74] : [52, 72]));
        voiceLead(null, c.pcs.slice(0, 4), Math.min(4, c.pcs.length), rgF[0], rgF[1], { minGap: 3 }).forEach(function (n) { evs.push({ t: tf, len: fl, note: n, vel: 0.6 }); });
      }
    }
    if (def.feel === 'triplet') evs.forEach(function (e) { var f = e.t % 4; if (Math.abs(f - 2) < 1e-6) { e.t = r4(e.t + 2 / 3); e.len = Math.max(0.5, r4(e.len - 2 / 3)); } });
    if (spec.model) { evs = acousticFinish(S, spec, sec, evs); if (isWind(spec.model)) evs = breatheAbs(evs); }
    else if (spec.kind !== 'drums') evs.forEach(function (e) { delete e.art; });
    S.memo[mk] = evs;
    return evs;
  }
  function spanEvents(S, spec, t0, t1) {
    var out = [];
    S.secs.forEach(function (sec) {
      if (sec.t + sec.len <= t0 || sec.t >= t1) return;
      sectionEvents(S, spec, sec).forEach(function (e) {
        var t = sec.t + e.t;
        if (t >= t0 - 1e-6 && t < t1) { var o = { t: t - t0, len: e.len, note: e.note, vel: e.vel }; if (e.art) o.art = e.art; out.push(o); }
      });
    });
    return out;
  }

  // ---------- Arrangement ----------
  var ARR = {
    intro: { kit: 0.4, perc: 0.3, bass: 0.5, comp: 0.5, comp2: 0, keys: 0.8, arp: 0.7, pad: 0.9, drone: 1, lead: 0, lead2: 1, counter: 0, brass: 0, hits: 0.5, vox: 0, fx: 1 },
    verse: { kit: 1, perc: 0.5, bass: 1, comp: 1, comp2: 0.35, keys: 1, arp: 0.6, pad: 0.4, drone: 0.7, lead: 1, lead2: 0, counter: 'v2', brass: 0.25, hits: 0.4, vox: 1, fx: 1 },
    pre: { kit: 1, perc: 1, bass: 1, comp: 1, comp2: 1, keys: 1, arp: 1, pad: 1, drone: 0.5, lead: 1, lead2: 0, counter: 0.5, brass: 0.5, hits: 1, vox: 0, fx: 1 },
    chorus: { kit: 1, perc: 1, bass: 1, comp: 1, comp2: 1, keys: 1, arp: 1, pad: 1, drone: 0.5, lead: 1, lead2: 1, counter: 'fin', brass: 1, hits: 1, vox: 1, fx: 1 },
    bridge: { kit: 0.7, perc: 0.5, bass: 1, comp: 0.6, comp2: 0, keys: 1, arp: 0.7, pad: 1, drone: 0.8, lead: 1, lead2: 0, counter: 1, brass: 0.5, hits: 0.5, vox: 0, fx: 1 },
    solo: { kit: 1, perc: 1, bass: 1, comp: 1, comp2: 0.5, keys: 1, arp: 0, pad: 0.5, drone: 0.3, lead: 1, lead2: 0, counter: 0, brass: 0.3, hits: 0.3, vox: 0, fx: 1 },
    brk: { kit: 0, perc: 0.5, bass: 0, comp: 0, comp2: 0, keys: 0.7, arp: 0.5, pad: 1, drone: 1, lead: 0, lead2: 0, counter: 0, brass: 0, hits: 1, vox: 0.3, fx: 1 },
    outro: { kit: 0.6, perc: 0.4, bass: 0.8, comp: 0.7, comp2: 0, keys: 1, arp: 0.5, pad: 1, drone: 1, lead: 0, lead2: 1, counter: 0, brass: 0, hits: 0.5, vox: 0, fx: 1 },
    build: { kit: 1, perc: 1, bass: 0.6, comp: 0.6, comp2: 0, keys: 0.6, arp: 1, pad: 1, drone: 0.5, lead: 0, lead2: 0, counter: 0, brass: 0.5, hits: 1, vox: 0.3, fx: 1 },
    drop: { kit: 1, perc: 1, bass: 1, comp: 1, comp2: 1, keys: 1, arp: 1, pad: 1, drone: 0.5, lead: 1, lead2: 1, counter: 0, brass: 1, hits: 1, vox: 1, fx: 1 },
    breakdown: { kit: 0, perc: 0.3, bass: 0, comp: 0.3, comp2: 0, keys: 1, arp: 1, pad: 1, drone: 1, lead: 0.6, lead2: 0, counter: 0.6, brass: 0, hits: 0, vox: 0, fx: 1 },
    theme: { kit: 1, perc: 0.5, bass: 1, comp: 1, comp2: 0, keys: 1, arp: 0, pad: 0.3, drone: 0, lead: 1, lead2: 'n1', counter: 0, brass: 0.5, hits: 0, vox: 0, fx: 1 },
    chorus12: { kit: 1, perc: 0.5, bass: 1, comp: 1, comp2: 0.5, keys: 1, arp: 0, pad: 0.3, drone: 0, lead: 1, lead2: 'fin', counter: 0, brass: 0.5, hits: 0, vox: 0, fx: 1 },
    climax: { kit: 1, perc: 1, bass: 1, comp: 1, comp2: 1, keys: 1, arp: 1, pad: 1, drone: 1, lead: 1, lead2: 1, counter: 1, brass: 1, hits: 1, vox: 1, fx: 1 }
  };
  function isActive(S, spec, sec) {
    var g = spec.gen, base = (ARR[sec.type] || ARR.verse)[g];
    var o = S.def.arr && S.def.arr[sec.type] && S.def.arr[sec.type][g];
    if (o !== undefined) base = o;
    if (base === 'v2') base = sec.n >= 1 ? 1 : 0;
    if (base === 'fin') base = sec.final ? 1 : 0;
    if (base === 'n1') base = sec.n >= 1 ? 1 : 0;
    if (typeof base !== 'number') base = 0;
    if (g === 'vox') base = base > 0 && S.voxOn ? 1 : 0;
    if (sec.type === 'solo' && (S.def.form === 'jazz' || S.def.form === 'blues') && S.hasLead2) { if (g === 'lead') base = sec.n % 2 === 0 ? 1 : 0; if (g === 'lead2') base = sec.n % 2 === 1 ? 1 : 0; }
    if (base >= 1) return true;
    if (base <= 0) return false;
    return IG.rng(S.key + '|act|' + g + '|' + spec.slot + '|' + sec.type + '|' + sec.n).chance(base);
  }
  var CLIP_PREFS = { kit: [4, 8], perc: [4, 8], bass: [4, 8], comp: [4, 8], comp2: [4, 8], keys: [4, 8], arp: [4, 8], pad: [8, 4], drone: [8],
    lead: [4, 2, 8], lead2: [4, 8], counter: [4, 8], brass: [4, 2], hits: [4, 2], vox: [2] };
  var INTRO_ORDER = ['pad', 'drone', 'keys', 'arp', 'comp', 'lead2', 'perc', 'hits', 'bass', 'kit'];
  function splitBars(n, prefs, r) {
    var out = [], g = 0;
    while (n > 0 && g++ < 64) { var c = prefs.filter(function (p) { return p <= n; }); var L = c.length ? r.pick(c) : n; out.push(L); n -= L; }
    return out;
  }
  function planSegs(S, spec, specs) {
    var segs = [], lastEnd = 0, g = spec.gen;
    S.secs.forEach(function (sec, i) {
      if (!isActive(S, spec, sec)) return;
      var prevOn = i > 0 && isActive(S, spec, S.secs[i - 1]), nextOn = i + 1 < S.secs.length && isActive(S, spec, S.secs[i + 1]);
      var rr = IG.rng(S.key + '|seg|' + g + '|' + spec.slot + '|' + i), entry = 0;
      if (g === 'vox') { if (sectionEvents(S, spec, sec).length) segs.push({ start: sec.t, len: Math.min(sec.len, 2 * SPB), sec: sec }); return; }
      if (sec.type === 'intro') {
        var act = specs.filter(function (s) { return isActive(S, s, sec) && s.gen !== 'fx' && s.gen !== 'vox'; }).map(function (s) { return s.gen; })
          .sort(function (a, b) { return INTRO_ORDER.indexOf(a) - INTRO_ORDER.indexOf(b); });
        var idx = act.indexOf(g);
        if (idx > 0) entry = Math.min(sec.bars - 2, 2 * Math.round(idx * sec.bars / (act.length + 0.5) / 2));
      } else if (!prevOn && ['comp2', 'counter', 'arp', 'brass', 'perc'].indexOf(g) >= 0 && sec.bars >= 8 && rr.chance(0.3)) entry = rr.pick([1, 2]);
      entry = Math.max(0, entry);
      if (!prevOn && i > 0 && entry === 0 && g === 'kit' && rr.chance(0.5)) {
        var p = rr.pick([2, 4]);
        if (sec.t - p >= lastEnd && !(S.secs[i - 1].stop)) segs.push({ start: sec.t - p, len: p, pickup: true, sec: sec });
      }
      var at = entry, prefs = CLIP_PREFS[g] || [4];
      if (sec.bars % 4 !== 0 && sec.bars >= 6) prefs = [sec.bars % 4 === 2 ? 2 : sec.bars % 4].concat(prefs);
      splitBars(sec.bars - entry, prefs, rr).forEach(function (L) { segs.push({ start: sec.t + at * SPB, len: L * SPB, sec: sec }); at += L; });
      var last = segs[segs.length - 1];
      if (!nextOn && i + 1 < S.secs.length && ['pad', 'drone', 'keys', 'counter'].indexOf(g) >= 0 && rr.chance(0.5)) {
        var o = Math.min(rr.pick([1, 2]), S.secs[i + 1].bars - 1);
        if (o > 0 && last && !last.pickup && last.len / SPB + o <= 8) last.over = o;
      }
      if (last) lastEnd = last.start + last.len + (last.over || 0) * SPB;
    });
    return segs;
  }
  function segNotes(S, spec, seg) {
    if (seg.pickup) { var o = []; for (var k = 0; k < seg.len; k++) o.push({ t: k, len: 1, note: k === seg.len - 1 && seg.len > 2 ? 4 : 1, vel: 0.45 + 0.45 * k / Math.max(1, seg.len - 1) }); return o; }
    var evs = spanEvents(S, spec, seg.start, seg.start + seg.len);
    if (seg.over) {
      var end = seg.len, ring = evs.filter(function (e) { return e.t + e.len >= end - 0.01; });
      if (!ring.length && evs.length) { var lt = evs[evs.length - 1].t; ring = evs.filter(function (e) { return e.t === lt; }); }
      ring.forEach(function (e) { e.len = end + seg.over * SPB - 1 - e.t; e.vel = vel(e.vel * 0.9); });
    }
    return evs;
  }
  function fxSegs(S) {
    var out = [], lastEnd = 0;
    S.secs.forEach(function (sec, i) {
      var nx = sec.next, k = sec.key;
      if (nx && (HOOK_TYPES.indexOf(nx.type) >= 0 || nx.type === 'build') && sec.type !== 'intro' || (nx && sec.type === 'build')) {
        var R = Math.min(sec.bars, sec.type === 'build' ? sec.bars : IG.rng(S.key + '|riser|' + i).pick([2, 4])), st = sec.t + sec.len - R * SPB;
        if (st >= lastEnd && R > 0) {
          var nk = nx.key;
          out.push({ start: st, len: R * SPB, type: 'riser', notes: [{ t: 0, len: R * SPB - 1, note: fit(nk.root + 24, 60, 76), vel: 0.75 }, { t: R * 8, len: R * 8 - 1, note: fit(nk.root + 31, 64, 84), vel: 0.55 }] });
          lastEnd = st + R * SPB;
        }
      }
      if (i > 0 && (HOOK_TYPES.indexOf(sec.type) >= 0 || sec.type === 'breakdown') && sec.t >= lastEnd) {
        out.push({ start: sec.t, len: SPB, type: 'impact', notes: [{ t: 0, len: 12, note: fit(k.root, 36, 47), vel: sec.type === 'breakdown' ? 0.7 : 1 }, { t: 0, len: 2, note: fit(k.root + 36, 72, 90), vel: 0.6 }] });
        lastEnd = sec.t + SPB;
      }
    });
    return out;
  }

  // ---------- Mix ----------
  var GEN_ROLE = { kit: 'drums', perc: 'perc', bass: 'bass', comp: 'riff', comp2: 'riff', keys: 'riff', arp: 'riff', pad: 'pad', drone: 'pad', counter: 'lead', lead: 'lead', lead2: 'lead', brass: 'lead', hits: 'lead', vox: 'vox', fx: 'fx' };
  var GEN_MIX = { kit: [0.9, 0, 0.1, 0], perc: [0.5, 0.3, 0.15, 0], bass: [0.82, 0, 0.03, 0], comp: [0.6, -0.7, 0.1, 0], comp2: [0.55, 0.7, 0.1, 0], keys: [0.55, -0.2, 0.18, 0.05],
    arp: [0.42, 0.35, 0.2, 0.2], pad: [0.4, 0, 0.35, 0.05], drone: [0.4, 0, 0.4, 0.1], counter: [0.45, -0.35, 0.3, 0.05], lead: [0.74, 0, 0.25, 0.15], lead2: [0.5, 0.15, 0.3, 0.1],
    brass: [0.55, 0.25, 0.2, 0.05], hits: [0.6, 0, 0.3, 0], vox: [0.55, 0, 0.3, 0.25], fx: [0.4, 0, 0.5, 0.3] };
  var ROLE_COLOR = { drums: '#d0564b', perc: '#c47a3c', bass: '#3f7fd6', riff: '#d6a23f', lead: '#4fae6c', pad: '#8b67c8', vox: '#c4609a', fx: '#4fb0b0' };
  function rackFor(spec, def) {
    var g = spec.gen, fx = [], clean = /^guitar/.test(spec.model || '') || spec.preset === 'Clean-Arpeggio' || spec.preset === 'Akustik-DI';
    if (g === 'kit') { fx.push({ type: 'comp', params: { threshold: -16, ratio: 4, attack: 8, release: 120, makeup: 3, mix: 0.6 } }); fx.push({ type: 'eq', params: { 'low.freq': 70, 'low.gain': 2, 'high.freq': 9000, 'high.gain': 2 } }); }
    else if (g === 'perc') fx.push({ type: 'eq', params: { lowcut: 250, 'high.gain': 1.5 } });
    else if (g === 'bass') { fx.push({ type: 'comp', params: { threshold: -20, ratio: 5, attack: 4, release: 90, makeup: 4 } }); fx.push({ type: 'eq', params: { lowcut: 30, 'mid.freq': 400, 'mid.gain': -2 } }); }
    else if (g === 'lead') { fx.push({ type: 'eq', params: { lowcut: 150, 'mid.freq': 3000, 'mid.gain': 3, 'mid.q': 1 } }); fx.push({ type: 'comp', params: { threshold: -18, ratio: 3, attack: 12, release: 160, makeup: 2 } });
      fx.push(def.dub ? { type: 'delay', params: { sync: '1/4.', feedback: 0.55, dirt: 0.5, tone: 2500, mix: 0.25 } } : { type: 'delay', params: { sync: def.delaySync || '1/8.', feedback: 0.32, mix: 0.16 } }); }
    else if (g === 'lead2' || g === 'counter') { fx.push({ type: 'eq', params: { lowcut: 180, 'mid.freq': 2500, 'mid.gain': 1.5 } }); }
    else if (g === 'pad' || g === 'drone') fx.push({ type: 'eq', params: { lowcut: 180, 'mid.freq': 700, 'mid.gain': -3 } });
    else if (g === 'comp' || g === 'comp2') {
      fx.push({ type: 'eq', params: { lowcut: (spec.type || def.comp.type) === 'power' ? 90 : 120, 'mid.freq': 450, 'mid.gain': -2, 'high.gain': 1 } });
      if (def.id === 'funk' || def.id === 'disco') fx.push({ type: 'phaser', params: { rate: 0.5, mix: 0.35 } });
      else if (def.dub) fx.push({ type: 'delay', params: { sync: '1/4.', feedback: 0.6, dirt: 0.5, tone: 2500, mix: 0.3 } });
      else if (clean) fx.push({ type: 'chorus', params: { mix: 0.3 } });
    } else if (g === 'keys') fx.push({ type: 'eq', params: { lowcut: 100, 'mid.freq': 500, 'mid.gain': -1.5 } });
    else if (g === 'arp') { fx.push({ type: 'eq', params: { lowcut: 200 } }); fx.push({ type: 'delay', params: { sync: '1/8.', feedback: 0.35, mix: 0.2 } }); if (clean) fx.push({ type: 'chorus', params: { mix: 0.3 } }); }
    else if (g === 'brass' || g === 'hits') { fx.push({ type: 'eq', params: { lowcut: g === 'hits' ? 40 : 150 } }); fx.push({ type: 'comp', params: { threshold: -14, ratio: 2.5, attack: 15, release: 150 } }); }
    else if (g === 'fx') { fx.push({ type: 'filter', params: { type: 'bp', cutoff: 1200, reso: 0.5, 'lfo.depth': 0.15 } }); fx.push({ type: 'reverb', params: { type: 'halle', size: 2.2, mix: 0.45 } }); }
    var pre = presetObj(spec.dev === 'acoustic' ? 'acoustic' : spec.dev, spec.preset);
    var base = pre && pre.fx ? cp(pre.fx) : [];
    return fxOk(base.concat(fx)).slice(0, 6);
  }
  var FX_SYNTH = { 'noise.level': 0.75, 'osc1.level': 0.35, 'osc2.level': 0.2, 'filter.type': 'bp', 'filter.cutoff': 900, 'filter.reso': 0.55, 'aenv.a': 600, 'aenv.r': 2500, 'lfo.filter': 0.1 };
  function resolveSpecs(def, acoustic, r) {
    var eff = acoustic > 0 ? acoustic + def.acBias : -9, out = [], slot = {};
    def.tracks.forEach(function (t) {
      if (t.gen === 'fx' && !def.fx) return;
      if (t.gen === 'vox' && !(def.vox > 0)) return;
      var j = r() * 0.15, s = mixO(t, {});
      s.slot = t.gen + (slot[t.gen] = (slot[t.gen] || 0) + 1);
      s.params = mixO({}, t.params || {});
      if (t.gen === 'kit') { if (acoustic > 0 && eff >= (t.acTh != null ? t.acTh : 0.3) + j) s.preset = t.acPreset; s.dev = 'drum'; }
      else if (t.ac && ((t.core && acoustic > 0) || eff >= t.acTh + j)) { s.dev = 'acoustic'; s.model = t.ac; s.preset = AC_PRESET[t.ac]; s.params = mixO(s.params, { model: t.ac }); }
      if (t.gen === 'fx') s.params = mixO(FX_SYNTH, s.params);
      s.kind = (t.gen === 'kit' || t.gen === 'perc') ? 'drums' : 'notes';
      s.role = GEN_ROLE[t.gen] || 'lead';
      if (s.dev !== 'acoustic') delete s.params.model;
      s.preset = presetName(s.dev, s.preset);
      s.params = cleanParams(s.dev, s.params);
      if (s.model) s.params.model = s.model;
      var mx = GEN_MIX[t.gen] || [0.6, 0, 0.15, 0];
      s.volume = t.vol != null ? t.vol : mx[0]; s.pan = t.pan != null ? t.pan : mx[1];
      s.sends = { hall: clamp((t.hall != null ? t.hall : mx[2]) + (def.master.reverb - 0.25) * 0.4, 0, 1), echo: clamp(t.echo != null ? t.echo : mx[3] + (def.dub && (t.gen === 'comp' || t.gen === 'lead') ? 0.3 : 0), 0, 1) };
      s.group = (t.gen === 'kit' || t.gen === 'perc' || t.gen === 'hits') ? 'D' : ((t.gen === 'comp' || t.gen === 'comp2') && s.dev === 'guitar' ? 'G' : null);
      out.push(s);
    });
    return out;
  }

  // ---------- Automation ----------
  function addLane(owner, target, pts) {
    if (!pts || pts.length < 2) return;
    pts.sort(function (a, b) { return a.t - b.t; });
    var clean = [];
    pts.forEach(function (p) {
      var q = { t: r4(Math.max(0, p.t)), v: r4(clamp(p.v, 0, 1)) }; if (p.curve) q.curve = p.curve;
      if (clean.length && Math.abs(clean[clean.length - 1].t - q.t) < 1e-6) clean[clean.length - 1] = q; else clean.push(q);
    });
    owner.automation = owner.automation || [];
    if (owner.automation.some(function (l) { return l.target === target; })) return;
    owner.automation.push({ target: target, points: clean });
  }
  function automate(song, S, specs, tracks, fxInfo) {
    var end = S.total * SPB, def = S.def;
    tracks.forEach(function (tr, i) {
      var spec = specs[i];
      if (!tr.clips.length) return;
      var t0 = tr.clips[0].start, lc = tr.clips[tr.clips.length - 1], tEnd = lc.start + lc.len;
      var cut = tr.device === 'synth' ? 'filter.cutoff' : (tr.device === 'rompler' ? 'flt.cutoff' : null);
      if (cut && hasParam(tr.device, cut) && ['bass', 'pad', 'arp', 'lead', 'drone', 'comp', 'keys'].indexOf(spec.gen) >= 0 && spec.gen !== 'fx') {
        var b = normParam(tr.device, tr.preset, tr.params, cut, 0.5), lo = clamp(b - 0.2, 0, 1), hi = clamp(b + 0.12, 0, 1), pts = [{ t: t0, v: lo, curve: 'exp' }];
        S.secs.forEach(function (s) {
          if (s.t < t0) return;
          if (s.type === 'pre' || s.type === 'build') { pts.push({ t: s.t, v: lo, curve: 'exp' }); pts.push({ t: s.t + s.len - 1, v: hi }); }
          else if (HOOK_TYPES.indexOf(s.type) >= 0) pts.push({ t: s.t, v: hi });
          else if (s.type === 'breakdown' || s.type === 'brk' || s.type === 'intro') pts.push({ t: s.t, v: lo });
          else pts.push({ t: s.t, v: b });
        });
        addLane(tr, 'param:' + cut, pts);
      }
      var fadeEnd = def.end === 'fade' && tEnd >= end - SPB;
      if ((spec.gen === 'pad' || spec.gen === 'drone' || spec.gen === 'keys' || spec.gen === 'arp') && t0 < SPB * 8) {
        var vp = [{ t: t0, v: 0 }, { t: t0 + SPB * Math.min(4, S.secs[0].bars), v: tr.volume, curve: 'exp' }];
        if (fadeEnd) { var os = S.secs[S.secs.length - 1]; vp.push({ t: os.t, v: tr.volume }); vp.push({ t: end - 1, v: 0 }); }
        addLane(tr, 'volume', vp);
      } else if (fadeEnd) { var oo = S.secs[S.secs.length - 1]; addLane(tr, 'volume', [{ t: oo.t, v: tr.volume }, { t: end - 1, v: 0 }]); }
      if (['lead', 'lead2', 'pad', 'counter', 'keys'].indexOf(spec.gen) >= 0) {
        var h = tr.sends.hall, hp = [];
        S.secs.forEach(function (s) {
          if (!(s.type === 'brk' || s.type === 'breakdown' || s.type === 'bridge') || s.start < 2) return;
          hp.push({ t: s.t - 2 * SPB, v: h }); hp.push({ t: s.t, v: Math.min(1, h + 0.35), curve: 'exp' }); hp.push({ t: s.t + s.len - 1, v: Math.min(1, h + 0.25) }); hp.push({ t: s.t + s.len, v: h });
        });
        addLane(tr, 'send.hall', hp);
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
        if (hasParam(tr.device, 'filter.cutoff')) addLane(tr, 'param:filter.cutoff', fp);
        addLane(tr, 'pan', pp);
        if (tr.fx.length && tr.fx[0].type === 'filter') addLane(tr, 'fx:0:cutoff', fz);
      }
    });
    var m = song.master, hooks = S.secs.filter(function (s) { return HOOK_TYPES.indexOf(s.type) >= 0; });
    if (def.masterAuto && hooks.length) {
      var dp = [{ t: 0, v: m.drive }], gp = [{ t: 0, v: m.grit }];
      hooks.forEach(function (s) { if (s.t < SPB) return; dp.push({ t: s.t - SPB, v: m.drive }); dp.push({ t: s.t, v: m.drive + (s.final ? 0.15 : 0.08) }); dp.push({ t: s.t + s.len - 1, v: m.drive + (s.final ? 0.15 : 0.08) }); dp.push({ t: s.t + s.len, v: m.drive });
        gp.push({ t: s.t - SPB, v: m.grit }); gp.push({ t: s.t, v: m.grit + 0.12 }); gp.push({ t: s.t + s.len - 1, v: m.grit + 0.12 }); gp.push({ t: s.t + s.len, v: m.grit }); });
      addLane(m, 'drive', dp.filter(function (p) { return p.t < end; })); addLane(m, 'grit', gp.filter(function (p) { return p.t < end; }));
    }
    var brk = S.secs.filter(function (s) { return s.type === 'brk' || s.type === 'breakdown'; });
    if (brk.length) {
      var rp = [{ t: 0, v: m.reverb }];
      brk.forEach(function (s) { rp.push({ t: Math.max(1, s.t - SPB), v: m.reverb }); rp.push({ t: s.t, v: m.reverb + 0.2 }); rp.push({ t: s.t + s.len - 1, v: m.reverb + 0.2 }); rp.push({ t: s.t + s.len, v: m.reverb }); });
      addLane(m, 'reverb', rp.filter(function (p) { return p.t < end; }));
    }
  }

  // ---------- Pool / IDs ----------
  function idGen(song) {
    var max = {};
    function scan(id) { var mm = /^([a-z]+)(\d+)$/.exec(String(id)); if (mm) max[mm[1]] = Math.max(max[mm[1]] || 0, +mm[2]); }
    (song.tracks || []).forEach(function (t) { scan(t.id); (t.clips || []).forEach(function (c) { scan(c.id); }); });
    Object.keys(song.pool || {}).forEach(scan); (song.scenes || []).forEach(function (s) { scan(s.id); }); (song.groups || []).forEach(function (g) { scan(g.id); });
    return function (p) { max[p] = (max[p] || 0) + 1; return p + max[p]; };
  }
  function cleanNotes(evs, len, isDrums) {
    var out = [];
    evs.forEach(function (e) {
      var t = r4(e.t); if (!(t >= 0 && t < len)) return;
      var l = r4(Math.min(Math.max(e.len, 0.25), len - t)); if (!(l > 0)) return;
      var n = Math.round(e.note); n = isDrums ? clamp(n, 0, 5) : clamp(n, 0, 127);
      var o = { t: t, len: l, note: n, vel: vel(e.vel) }; if (e.art && e.art !== 'norm') o.art = e.art;
      out.push(o);
    });
    var seen = {};
    out = out.filter(function (e) { var k = e.t + ':' + e.note; if (seen[k]) return false; seen[k] = 1; return true; });
    return out.sort(function (a, b) { return a.t - b.t || a.note - b.note; });
  }
  function poolPut(song, cache, nid, trackId, kind, len, notes) {
    var ck = trackId + '#' + kind + '|' + len + '|' + JSON.stringify(notes);
    if (cache && cache[ck]) return cache[ck];
    var id = nid('p'); song.pool[id] = { len: len, kind: kind, notes: notes };
    if (cache) cache[ck] = id;
    return id;
  }

  // ---------- generate ----------
  function randomSeed() { var s = ''; while (s.length < 6) s += Math.random().toString(36).slice(2); return s.slice(0, 6); }

  function generate(opts) {
    opts = opts || {};
    var seed = (opts.seed === undefined || opts.seed === null || opts.seed === '') ? randomSeed() : String(opts.seed);
    var style = opts.style;
    if (!STYLE_DEFS[style]) style = IG.rng(seed + '|style').pick(STYLE_LIST.map(function (d) { return d.id; }));
    var def = STYLE_DEFS[style];
    var intensity = clamp(num(opts.intensity, 0.6), 0, 1), darkness = clamp(num(opts.darkness, 0.6), 0, 1), acoustic = clamp(num(opts.acoustic, 0.35), 0, 1);
    var key = seed + '|' + style, r = IG.rng(key + '|song');
    var bpmRand = r.int(def.bpm[0], def.bpm[1]);
    var bpm = (opts.bpm !== undefined && opts.bpm !== null && opts.bpm !== '' && isFinite(+opts.bpm)) ? clamp(Math.round(+opts.bpm), 40, 240)
      : clamp(bpmRand + Math.round((intensity - 0.5) * 6), def.bpm[0], def.bpm[1]);
    var pMin = def.modes === 'min' ? 1 : (def.modes === 'maj' ? 0 : clamp(0.15 + darkness * 0.75, 0, 1));
    var mode = r() < pMin ? 'min' : 'maj';
    var list = mode === 'min' ? def.minScales : def.majScales;
    var scaleName = list[Math.min(list.length - 1, Math.floor(clamp(darkness + (r() - 0.5) * 0.5, 0, 0.999) * list.length))];
    if (!scales()[scaleName]) scaleName = mode === 'min' ? 'minor' : 'major';
    var root = r.int(33, mode === 'maj' ? 45 : Math.max(36, 44 - Math.round(darkness * 6)));
    var swing = Math.round((def.swing[0] + r() * (def.swing[1] - def.swing[0])) * 100) / 100;
    var secs = planForm(def, bpm, IG.rng(key + '|form'));
    var total = secs[secs.length - 1].start + secs[secs.length - 1].bars;
    var keys = [{ t: 0, root: root, scale: scaleName }];
    var fin = secs.filter(function (s) { return s.final; })[0], rk = IG.rng(key + '|keys');
    if (fin && fin.t > 0 && (def.form === 'song' || def.form === 'loop' || def.form === 'trailer') && rk.chance(def.rueck)) keys.push({ t: fin.t, root: root + rk.pick([1, 2, 2]), scale: scaleName });
    var tempo = [{ t: 0, bpm: bpm }], rt = IG.rng(key + '|tempo');
    if (def.end === 'ring' && rt.chance(def.rit)) { var rb = Math.min(secs[secs.length - 1].bars, rt.pick([2, 4])); tempo.push({ t: (total - rb) * SPB, bpm: bpm }); tempo.push({ t: total * SPB - 1, bpm: Math.round(bpm * 0.84), ramp: true }); }
    var M = def.master;
    var song = {
      version: 2, title: makeTitle(IG.rng(key + '|title'), def.kind), seed: seed, style: style, swing: swing,
      gen: { version: 3, intensity: intensity, darkness: darkness, acoustic: acoustic, mode: mode, root0: root, tracks: {},
        form: secs.map(function (s) { var o = { t: s.t, type: s.type, n: s.n }; if (s.final) o.final = true; if (s.stop) o.stop = s.stop; if (s.turn) o.turn = true; return o; }) },
      lengthBars: total, tempo: tempo, keys: keys,
      markers: secs.map(function (s) {
        var ti = TYPE_INFO[s.type], lbl = ti[1];
        if (s.type === 'verse' || s.type === 'chorus12' || s.type === 'solo' || s.type === 'drop' || s.type === 'theme') lbl += ' ' + (s.n + 1);
        if (s.final && s.type === 'chorus') lbl = 'Refrain (Finale)';
        return { t: s.t, label: lbl, kind: ti[0] };
      }),
      master: { drive: r4(clamp(M.drive + (intensity - 0.5) * 0.1, 0, 0.8)), reverb: r4(clamp(M.reverb + (darkness - 0.5) * 0.06, 0, 0.75)), delay: M.delay, grit: r4(clamp(M.grit + (darkness - 0.5) * 0.1, 0, 0.85)),
        tape: M.tape, width: M.width, pump: M.pump, humanize: M.humanize, automation: [] },
      tracks: [], groups: [], pool: {}, scenes: []
    };
    var nid = idGen(song);
    var specs = resolveSpecs(def, acoustic, IG.rng(key + '|tracks'));
    var gids = {};
    if (specs.some(function (s) { return s.group === 'D'; })) { gids.D = nid('g'); song.groups.push({ id: gids.D, name: 'Drums', volume: 0.9, pan: 0, mute: false, solo: false, fx: [], out: 'master' }); }
    if (specs.some(function (s) { return s.group === 'G'; })) { gids.G = nid('g'); song.groups.push({ id: gids.G, name: 'Gitarren', volume: 0.85, pan: 0, mute: false, solo: false, fx: [], out: 'master' }); }
    var S = buildCtx(song, '');
    S.voxOn = true; S.hasLead2 = specs.some(function (x) { return x.gen === 'lead2'; });
    var cache = {}, fxInfo = [];
    var tracks = specs.map(function (spec) {
      var id = nid('t');
      song.gen.tracks[id] = spec.slot;
      var tr = { id: id, name: spec.name, role: spec.role, kind: spec.kind, device: spec.dev, preset: spec.preset, params: spec.params, fx: rackFor(spec, def),
        volume: spec.volume, pan: spec.pan, mute: false, solo: false, sends: spec.sends, out: spec.group ? gids[spec.group] : 'master',
        color: spec.gen === 'comp2' ? '#c4902f' : ROLE_COLOR[spec.role], clips: [], automation: [] };
      var segs = spec.gen === 'fx' ? (fxInfo = fxSegs(S)) : planSegs(S, spec, specs);
      segs.forEach(function (sg) {
        var len = sg.len + (sg.over || 0) * SPB;
        if (sg.start + len > total * SPB) len = total * SPB - sg.start;
        if (len <= 0) return;
        var raw = sg.notes || segNotes(S, spec, sg);
        var notes = cleanNotes(raw, len, spec.kind === 'drums');
        if (!notes.length) return;
        tr.clips.push({ id: nid('c'), pool: poolPut(song, cache, nid, id, spec.kind, len, notes), start: sg.start, len: len, offset: 0,
          name: sg.type === 'riser' ? 'Riser' : (sg.type === 'impact' ? 'Impact' : (sg.pickup ? 'Auftakt' : TYPE_INFO[sg.sec.type][1])) });
      });
      tr.clips.sort(function (a, b) { return a.start - b.start; });
      for (var i = 0; i + 1 < tr.clips.length; i++) if (tr.clips[i].start + tr.clips[i].len > tr.clips[i + 1].start) tr.clips[i].len = tr.clips[i + 1].start - tr.clips[i].start;
      tr.clips = tr.clips.filter(function (c) { return c.len > 0; });
      return tr;
    });
    song.tracks = tracks;
    automate(song, S, specs, tracks, fxInfo);
    // Szenen: je Formteil-Typ eine (erste Wiederkehr), dazu der Schlussrefrain
    var seenT = {};
    S.secs.forEach(function (sec) {
      var tag = sec.type + (sec.final ? 'F' : '');
      if (seenT[tag] || song.scenes.length >= 10) return;
      seenT[tag] = 1;
      var a = sec.t, b = a + sec.len, slots = {}, maxLen = 0;
      tracks.forEach(function (tr) {
        var best = null;
        tr.clips.forEach(function (c) { if (c.start >= a && c.start < b && c.len >= SPB && (!best || c.len > best.len)) best = c; });
        if (best) { slots[tr.id] = best.pool; maxLen = Math.max(maxLen, song.pool[best.pool].len); }
      });
      song.scenes.push({ id: nid('s'), name: song.markers[sec.i].label, bars: clamp(Math.ceil(maxLen / SPB) || 4, 1, 8), slots: slots });
    });
    if (IG.Song && typeof IG.Song.normalize === 'function') song = IG.Song.normalize(song) || song;
    return song;
  }

  // ---------- Teil-Generierung ----------
  var VAR_OPS = { kit: ['ghost', 'omit', 'shift'], perc: ['ghost', 'omit'], bass: ['ghost', 'omit', 'octave', 'shift'], comp: ['omit', 'shift', 'ghost'], comp2: ['omit', 'shift'],
    lead: ['seq', 'answer', 'octave', 'omit', 'shift'], lead2: ['octave', 'omit'], counter: ['seq', 'omit'], arp: ['octave', 'seq', 'omit'], keys: ['shift', 'omit'], brass: ['omit', 'shift'] };
  function diaShift(n, d, root, sc) {
    var list = []; for (var k = -20; k <= 30; k++) { var o = Math.floor(k / sc.length); list.push(root - 24 + sc[k - o * sc.length] + 12 * o); }
    var idx = -1; for (var i = 0; i < list.length; i++) if (list[i] <= n) idx = i;
    if (idx < 0) return n;
    return list[clamp(idx + d, 0, list.length - 1)] + (n - list[idx]);
  }
  function applyOp(op, evs, key, r, isDrums) {
    var occ = {}; evs.forEach(function (e) { occ[Math.round(e.t)] = true; });
    var sc = scaleArr(key.scale);
    if (op === 'ghost') {
      if (isDrums) { for (var i = 0; i < r.int(2, 4); i++) evs.push({ t: r.pick([1, 3, 5, 7, 9, 11, 13, 15]) + (r.chance(0.5) ? 16 : 0), len: 1, note: 1, vel: 0.16 + r() * 0.12 }); }
      else { var cand = evs.filter(function (e) { return e.len >= 2 && !occ[Math.round(e.t + 1)]; }); for (var j = 0; j < Math.min(2, cand.length); j++) { var c = r.pick(cand); evs.push({ t: c.t + 1, len: 1, note: c.note, vel: 0.3, art: 'mute' }); } }
      return evs;
    }
    if (op === 'omit') { var drop = {}; evs.forEach(function (e) { if (e.t > 0 && e.vel < 0.85 && r.chance(0.2)) drop[r4(e.t)] = true; }); return evs.filter(function (e) { return !drop[r4(e.t)] || (isDrums && e.note === 0); }); }
    if (op === 'shift') { evs.forEach(function (e) { if (e.t % 8 === 0 && e.t > 0 && !occ[e.t - 1] && !(isDrums && e.note === 0) && r.chance(0.5)) { e.t -= 1; e.len += 1; } }); return evs; }
    if (isDrums) return evs;
    if (op === 'octave') { evs.forEach(function (e) { if (e.t % 32 >= 16) e.note += e.note + 12 <= 88 ? 12 : -12; }); return evs; }
    if (op === 'seq') { var dd = r.pick([1, -1, 2]); evs.forEach(function (e) { if (e.t % 32 >= 16) e.note = diaShift(e.note, dd, key.root, sc); }); return evs; }
    if (op === 'answer') {
      var first = evs.filter(function (e) { return e.t % 32 < 16; });
      if (!first.length) return evs;
      var ans = first.map(function (e) { var o = { t: e.t + 16, len: e.len, note: e.note, vel: e.vel * 0.95 }; if (e.art) o.art = e.art; return o; });
      var last = ans[ans.length - 1], tonic = fit(key.root, last.note - 6, last.note + 6);
      ans.forEach(function (e) { if (e.t === last.t) e.note = tonic; });
      return first.concat(ans);
    }
    return evs;
  }
  function specFromTrack(song, S, tr) {
    var slot = (song.gen && song.gen.tracks && song.gen.tracks[tr.id]) || null, base = null;
    if (slot) { var g0 = String(slot).replace(/\d+$/, ''); S.def.tracks.forEach(function (t) { if (!base && t.gen === g0) base = t; }); if (!base) base = { gen: g0 }; }
    if (!base) { var rg = { drums: 'kit', perc: 'perc', bass: 'bass', riff: 'comp', lead: 'lead', pad: 'pad', vox: 'vox', fx: 'fx' }[tr.role] || 'lead'; base = { gen: rg }; slot = rg + '1'; }
    var gen = base.gen, kind = tr.kind === 'drums' ? 'drums' : 'notes';
    if (kind === 'drums' && gen !== 'kit' && gen !== 'perc') gen = tr.role === 'perc' ? 'perc' : 'kit';
    if (kind === 'notes' && (gen === 'kit' || gen === 'perc')) gen = 'lead';
    var model = null;
    if (tr.device === 'acoustic') {
      model = tr.params && tr.params.model;
      if (!MODELS[model]) { for (var m in AC_PRESET) if (AC_PRESET[m] === tr.preset) { model = m; break; } }
      if (!MODELS[model]) model = 'piano';
      if (model === 'kit' && kind === 'notes') model = null;
    }
    return mixO(base, { gen: gen, slot: slot || gen + '1', kind: kind, role: tr.role, dev: tr.device, preset: tr.preset, model: model });
  }
  function clipEvents(song, clip) {
    var p = song.pool && song.pool[clip.pool]; if (!p || !(p.len > 0)) return [];
    var off = num(clip.offset, 0), out = [];
    for (var base = -Math.floor(off / p.len) * p.len; base - off < clip.len; base += p.len) {
      p.notes.forEach(function (e) { var t = base + e.t - off; if (t >= 0 && t < clip.len) { var o = { t: t, len: Math.min(e.len, clip.len - t), note: e.note, vel: e.vel }; if (e.art) o.art = e.art; out.push(o); } });
    }
    return out;
  }
  function gcPool(song) {
    var used = {};
    song.tracks.forEach(function (t) { (t.clips || []).forEach(function (c) { used[c.pool] = 1; }); });
    (song.scenes || []).forEach(function (s) { for (var k in (s.slots || {})) used[s.slots[k]] = 1; });
    Object.keys(song.pool).forEach(function (k) { if (!used[k]) delete song.pool[k]; });
  }
  // regenerate(song, { track?, clip?, range?:{t0,t1}, mode:"new"|"variation", seed })
  function regenerate(song, opts) {
    opts = opts || {};
    if (!song || !Array.isArray(song.tracks)) return song;
    song.pool = song.pool || {};
    var mode = opts.mode === 'variation' ? 'variation' : 'new';
    var seed = (opts.seed === undefined || opts.seed === null || opts.seed === '') ? randomSeed() : String(opts.seed);
    var S = buildCtx(song, mode === 'new' ? seed : ''); S.voxOn = true; S.hasLead2 = true;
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
    if (!targets.length && opts.track && rg && mode === 'new' && !opts.clip) {
      var tr0 = song.tracks.filter(function (t) { return t.id === opts.track; })[0];
      var a = Math.max(0, Math.floor(rg.t0)), b = Math.min(Math.ceil(rg.t1), S.total * SPB);
      if (tr0 && b > a) { tr0.clips = tr0.clips || []; var nc = { id: nid('c'), pool: null, start: a, len: b - a, offset: 0, name: 'Neu' }; tr0.clips.push(nc); tr0.clips.sort(function (x, y) { return x.start - y.start; }); targets.push({ track: tr0, clip: nc }); }
    }
    targets.forEach(function (tg) {
      var tr = tg.track, clip = tg.clip, spec = specFromTrack(song, S, tr), old = clip.pool ? clipEvents(song, clip) : [], fresh;
      if (mode === 'variation') {
        fresh = [];
        var ops = VAR_OPS[spec.gen] || ['omit', 'shift'];
        for (var w = 0; w * 32 < clip.len; w++) {
          var rr = IG.rng(seed + '|var|' + clip.id + '|' + w), key = keyAtT(song, clip.start + w * 32);
          var cell = old.filter(function (e) { return e.t >= w * 32 && e.t < w * 32 + 32; }).map(function (e) { var o = mixO(e, {}); o.t -= w * 32; return o; });
          cell = applyOp(rr.pick(ops), cell, key, rr, spec.kind === 'drums');
          if (rr.chance(0.5)) cell = applyOp(rr.pick(ops), cell, key, rr, spec.kind === 'drums');
          if (spec.gen === 'kit' && (w + 1) * 32 >= clip.len && clip.len >= 8) cell = fillAt(cell, Math.min(32, clip.len - w * 32) - 4, 4, rr.pick(S.def.fills), rr);
          cell.forEach(function (e) { e.t += w * 32; fresh.push(e); });
        }
        if (spec.model) fresh = acousticFinish(S, spec, secAt(S, clip.start), fresh);
        else if (spec.kind !== 'drums') fresh.forEach(function (e) { delete e.art; });
      } else if (spec.gen === 'fx') {
        var k = keyAtT(song, clip.start), fr = IG.rng(seed + '|fx|' + clip.id);
        fresh = [{ t: 0, len: Math.max(1, clip.len - 1), note: fit(k.root + fr.pick([19, 24, 31]), 60, 84), vel: 0.75 }];
      } else fresh = spanEvents(S, spec, clip.start, clip.start + clip.len);
      var merged = fresh;
      if (rg) { var inR = function (e) { var t = clip.start + e.t; return t >= rg.t0 && t < rg.t1; }; merged = old.filter(function (e) { return !inR(e); }).concat(fresh.filter(inR)); }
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
    randomSeed: randomSeed,
    // Analysehilfen (Tests/Vorschau): klingender Akkord und Formplan eines Songs
    _debug: { ctx: function (song) { return buildCtx(song, ''); }, chordAt: chordAt, chordScalePcs: chordScalePcs, defs: STYLE_DEFS }
  };
})(window.IG);
