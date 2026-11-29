/* IRONGRID – IG.Song: Songmodell v2 (reine Datenlogik, kein DOM/Audio, in Node ladbar).
 * Zeit-Einheit überall: 16tel-Schritt ab Songanfang (Kommazahlen erlaubt), Takt = 16 Schritte.
 *
 * Festlegungen, wo SPEC.md schweigt:
 * - Ungültige Eingaben an Bearbeitungsfunktionen (unbekannte ids, falsche kind, Split außerhalb) -> Rückgabe null,
 *   Song bleibt unverändert. Nur migrate()/normalize() werfen Error bei völlig Unbrauchbarem.
 * - Zeiten werden auf ein 1e-9-Raster gerundet (snap), damit Fenstergrenzen deterministisch sind.
 * - Kleinste Clip-Länge MIN_LEN = 0.25 Schritte; beim Verdrängen entstehende Reste < MIN_LEN werden entfernt.
 * - Überlappung (addClip/moveClip/resizeClip/duplicateClip/sceneToArrangement): der neue/bewegte Clip gewinnt;
 *   andere Clips werden gekappt (links), vorn beschnitten mit mitgeführtem offset (rechts), geteilt (beide Seiten)
 *   oder entfernt (ganz verdeckt). Song wird bei Bedarf auf volle Takte verlängert.
 * - Clip-Inhalt loopt immer über pool.len; offset wird modulo pool.len gehalten (0 <= offset < len).
 * - Noten-len wird nur am Clip-Ende gekappt, nicht an der Loop-Grenze (Ausklingen in den nächsten Durchlauf wie v1).
 *   poolEventsBetween kappt nicht. sceneFromRange kappt neu erzeugte Pool-Noten am Bereichsende.
 * - Event-Felder: clip = Clip-id, pool = Pool-id (Strings). art nur, wenn gesetzt.
 * - Pool-Noten mit t außerhalb [0, len) werden von normalize entfernt (spielen nie) und von validate gemeldet.
 * - Automation: die Kurve eines Punkts gilt für das Segment AB diesem Punkt bis zum nächsten (hold = Stufe).
 *   exp = geometrische Interpolation (steigend langsam beginnend, fallend schnell), Endpunkte exakt.
 *   setPoint ersetzt Punkt mit |dt| < 1e-6; ohne curve-Angabe bleibt die alte Kurve, neu = "lin".
 * - Tempo: ramp an einem Punkt = linear vom vorigen Punkt bis zu diesem; bpm 20..400.
 * - volume 0..2 (Headroom), pan -1..1, sends 0..1 (Default hall 0, echo 0), out = "master" oder Gruppen-id.
 * - unlinkClip kopiert den Pool-Eintrag nur, wenn er noch anderweitig (Clip/Szene) benutzt wird.
 * - duplicateClip ohne start: direkt hinter dem Original. duplicateTrack kopiert Pool-Einträge (eigenständig).
 * - removeTrack/removeClip lassen Pool-Einträge stehen (gcPool explizit). removeTrack entfernt Szenen-Slots der Spur.
 * - sceneToArrangement schreibt nur belegte Slots; andere Spuren bleiben unverändert. Gibt die neuen Clips zurück.
 * - sceneFromRange: deckt ein einzelner Clip den Bereich exakt als einen Pool-Durchlauf ab, wird dessen Pool
 *   verknüpft, sonst neuer Pool aus dem Ausschnitt. Spuren ohne Clip im Bereich bekommen keinen Slot. bars = Länge/16.
 * - setLength kappt Clips, Automationspunkte (mit Zwischenpunkt am Ende), Tempo/Tonart/Marker dahinter.
 * - migrate(v1): Pool-Einträge erhalten zusätzlich name = Pattern-id, Clips name = Pattern-id. Noten wie v1-Engine:
 *   step gerundet, nur 0 <= step < steps, len >= 0.25 (Default vox 4, sonst 1), vel 0..1 (Default 0.8).
 *   Marker-kind aus Label geraten; Szenen-Namen bei Dopplung mit " 2", " 3" …; fehlende Standard-Spuren ergänzt.
 *   Clip-/Pool-/Szenen-ids in migrate deterministisch (c1…, p1…, s1…).
 * - Funktionen mit track-Argument akzeptieren Spur-Objekt oder id. Arrays (clips, notes, points), die von außen
 *   unsortiert verändert wurden, werden bei Abfragen selbst wieder sortiert.
 */
(function () {
  'use strict';
  var g = typeof window !== 'undefined' ? window : globalThis;
  g.IG = g.IG || {};
  var IG = g.IG;

  var SPB = 16, MIN_LEN = 0.25, EPS = 1e-9, TEPS = 1e-6, BPM_MIN = 20, BPM_MAX = 400;
  var ROLES = ['drums', 'perc', 'bass', 'riff', 'lead', 'pad', 'vox', 'fx'];
  var KINDS = ['drums', 'notes'];
  var MARKER_KINDS = ['intro', 'build', 'main', 'break', 'solo', 'peak', 'outro'];
  var CURVES = ['lin', 'hold', 'exp'];
  var MASTER_TARGETS = ['volume', 'drive', 'reverb', 'delay', 'grit', 'tape', 'width', 'pump', 'humanize'];
  var DRUM_ROWS = ['kick', 'snare', 'hat', 'ohat', 'tom', 'perc'];
  var V1_IDS = ['drums', 'bass', 'riff', 'lead', 'pad', 'vox'];
  var COLORS = { drums: '#d9734a', perc: '#d9a64a', bass: '#4a8fd9', riff: '#d94a5c', lead: '#9a6ad9',
                 pad: '#4ab3a0', vox: '#c4c04a', fx: '#8a93a3' };
  var ROLE_NAMES = { drums: 'Drums', perc: 'Percussion', bass: 'Bass', riff: 'Riff', lead: 'Lead', pad: 'Pad', vox: 'Vox', fx: 'FX' };

  // ---------- Hilfen ----------
  function isObj(x) { return x !== null && typeof x === 'object' && !Array.isArray(x); }
  function num(x, d) {
    if (typeof x === 'string' && x.trim() !== '') x = Number(x);
    return (typeof x === 'number' && isFinite(x)) ? x : d;
  }
  function clamp(x, a, b) { return x < a ? a : (x > b ? b : x); }
  function snap(x) { return Math.round(x * 1e9) / 1e9; }
  function mod(a, n) {
    if (!(n > 0)) return 0;
    var r = a % n;
    if (r < 0) r += n;
    if (r < TEPS || n - r < TEPS) r = 0;
    return snap(r);
  }
  function str(x, d) { return typeof x === 'string' ? x : (x == null ? d : String(x)); }
  function clone(x) { return x === undefined ? undefined : JSON.parse(JSON.stringify(x)); }
  function ensureSorted(arr, key) {
    for (var i = 1; i < arr.length; i++) {
      if (!(arr[i - 1] && arr[i]) || num(arr[i - 1][key], 0) > num(arr[i][key], 0)) {
        arr.sort(function (a, b) { return num(a && a[key], 0) - num(b && b[key], 0); });
        return;
      }
    }
  }
  function lowerBound(arr, key, x) {
    var lo = 0, hi = arr.length;
    while (lo < hi) { var m = (lo + hi) >> 1; if (arr[m][key] < x) lo = m + 1; else hi = m; }
    return lo;
  }
  function noteCmp(a, b) { return (a.t - b.t) || (a.note - b.note); }

  // ---------- ids ----------
  var counters = {};
  function uid(prefix) {
    prefix = prefix || 'x';
    counters[prefix] = (counters[prefix] || 0) + 1;
    return prefix + counters[prefix];
  }
  function registerId(id) {
    var m = /^([A-Za-z_]+)(\d+)$/.exec(String(id));
    if (m) { var n = +m[2]; if (!(counters[m[1]] >= n)) counters[m[1]] = n; }
  }
  function allIds(song) {
    var s = new Set(), i, j;
    var ts = Array.isArray(song.tracks) ? song.tracks : [];
    for (i = 0; i < ts.length; i++) {
      if (!ts[i]) continue;
      s.add(ts[i].id);
      var cs = Array.isArray(ts[i].clips) ? ts[i].clips : [];
      for (j = 0; j < cs.length; j++) if (cs[j]) s.add(cs[j].id);
    }
    (Array.isArray(song.groups) ? song.groups : []).forEach(function (x) { if (x) s.add(x.id); });
    (Array.isArray(song.scenes) ? song.scenes : []).forEach(function (x) { if (x) s.add(x.id); });
    if (isObj(song.pool)) Object.keys(song.pool).forEach(function (k) { s.add(k); });
    return s;
  }
  function freshFrom(used, prefix) {
    var id;
    do { id = uid(prefix); } while (used.has(id));
    used.add(id);
    return id;
  }
  function freshId(song, prefix) { return freshFrom(allIds(song), prefix); }

  // ---------- Erzeugen ----------
  function create(o) {
    o = o || {};
    return {
      version: 2, title: str(o.title, 'Neuer Song'), seed: '', style: '', swing: 0, gen: {},
      lengthBars: Math.max(1, Math.round(num(o.lengthBars, 32))),
      tempo: [{ t: 0, bpm: clamp(num(o.bpm, 120), BPM_MIN, BPM_MAX) }],
      keys: [{ t: 0, root: clamp(Math.round(num(o.root, 38)), 0, 127), scale: str(o.scale, 'minor') }],
      markers: [],
      master: { drive: 0.3, reverb: 0.25, automation: [] },
      tracks: [], groups: [], pool: {}, scenes: []
    };
  }

  // ---------- Zeit ----------
  function lengthSteps(song) { return Math.max(0, num(song && song.lengthBars, 0)) * SPB; }
  function tempoPts(song) {
    var tp = song && Array.isArray(song.tempo) ? song.tempo : null;
    if (!tp || !tp.length) return [{ t: 0, bpm: 120 }];
    ensureSorted(tp, 't');
    return tp;
  }
  function pb(p) { return clamp(num(p.bpm, 120), BPM_MIN, BPM_MAX); }
  // Segmente: [t, Start-bpm, Steigung bpm/Schritt, Sekunden am Segmentanfang]
  function segments(song) {
    var tp = tempoPts(song), segs = [], sec = 0, first = pb(tp[0]);
    var t0 = Math.min(0, num(tp[0].t, 0));
    // vor dem ersten Punkt: dessen bpm (konstant), Sekunde 0 liegt bei Schritt 0
    var prevT = num(tp[0].t, 0), prevB = first;
    sec = 15 * prevT / first;           // Sekunden bis zum ersten Punkt (ab Schritt 0)
    for (var i = 0; i < tp.length; i++) {
      var p = tp[i], pt = Math.max(prevT, num(p.t, prevT)), b = pb(p);
      var next = tp[i + 1], nt = next ? Math.max(pt, num(next.t, pt)) : Infinity;
      var k = 0;
      if (next && next.ramp === true && nt > pt) k = (pb(next) - b) / (nt - pt);
      segs.push({ t: pt, b: b, k: k, s: sec, end: nt });
      if (next) sec += segDur(b, k, nt - pt);
      prevT = pt;
    }
    segs.first = first; segs.t0 = t0;
    return segs;
  }
  function segDur(b, k, dx) {
    if (dx <= 0) return 0;
    if (Math.abs(k) < 1e-12) return 15 * dx / b;
    return 15 / k * Math.log1p(k * dx / b);
  }
  function segInv(b, k, ds) {
    if (Math.abs(k) < 1e-12) return ds * b / 15;
    return b * Math.expm1(k * ds / 15) / k;
  }
  function bpmAt(song, t) {
    var tp = tempoPts(song);
    t = num(t, 0);
    if (t <= num(tp[0].t, 0)) return pb(tp[0]);
    var lo = 0, hi = tp.length - 1;
    while (lo < hi) { var m = (lo + hi + 1) >> 1; if (num(tp[m].t, 0) <= t) lo = m; else hi = m - 1; }
    var p = tp[lo], n = tp[lo + 1];
    if (n && n.ramp === true) {
      var a = num(p.t, 0), b = num(n.t, 0);
      if (b > a) return pb(p) + (pb(n) - pb(p)) * (t - a) / (b - a);
    }
    return pb(p);
  }
  function stepToSec(song, t) {
    t = num(t, 0);
    var segs = segments(song);
    if (t <= segs[0].t) return 15 * t / segs.first;
    var lo = 0, hi = segs.length - 1;
    while (lo < hi) { var m = (lo + hi + 1) >> 1; if (segs[m].t <= t) lo = m; else hi = m - 1; }
    var sg = segs[lo];
    return sg.s + segDur(sg.b, sg.k, t - sg.t);
  }
  function secToStep(song, s) {
    s = num(s, 0);
    var segs = segments(song);
    if (s <= segs[0].s) return s * segs.first / 15;
    var lo = 0, hi = segs.length - 1;
    while (lo < hi) { var m = (lo + hi + 1) >> 1; if (segs[m].s <= s) lo = m; else hi = m - 1; }
    // gleiche Sekunde bei Null-Segmenten: das letzte Segment mit s <= s nehmen ist korrekt
    var sg = segs[lo];
    var x = sg.t + segInv(sg.b, sg.k, s - sg.s);
    return x > sg.end ? sg.end : x;
  }
  function duration(song) { return stepToSec(song, lengthSteps(song)); }
  function keyAt(song, t) {
    var ks = song && Array.isArray(song.keys) ? song.keys : [];
    if (!ks.length) return { root: 38, scale: 'minor' };
    ensureSorted(ks, 't');
    var k = ks[0];
    for (var i = 1; i < ks.length && num(ks[i].t, 0) <= t; i++) k = ks[i];
    return { root: num(k.root, 38), scale: str(k.scale, 'minor') };
  }
  function markerAt(song, t) {
    var ms = song && Array.isArray(song.markers) ? song.markers : [];
    ensureSorted(ms, 't');
    var r = null;
    for (var i = 0; i < ms.length && num(ms[i].t, 0) <= t; i++) r = ms[i];
    return r;
  }

  // ---------- Abfragen ----------
  function track(song, id) {
    if (isObj(id)) return id;
    var ts = song && Array.isArray(song.tracks) ? song.tracks : [];
    for (var i = 0; i < ts.length; i++) if (ts[i] && ts[i].id === id) return ts[i];
    return null;
  }
  function findClip(song, clipId) {
    var ts = song && Array.isArray(song.tracks) ? song.tracks : [];
    for (var i = 0; i < ts.length; i++) {
      var cs = ts[i] && ts[i].clips;
      if (!Array.isArray(cs)) continue;
      for (var j = 0; j < cs.length; j++) if (cs[j] && cs[j].id === clipId) return { track: ts[i], clip: cs[j], index: j };
    }
    return null;
  }
  function clipAt(tr, t) {
    if (!tr || !Array.isArray(tr.clips)) return null;
    var cs = tr.clips;
    ensureSorted(cs, 'start');
    var lo = 0, hi = cs.length;
    while (lo < hi) { var m = (lo + hi) >> 1; if (cs[m].start + cs[m].len <= t) lo = m + 1; else hi = m; }
    var c = cs[lo];
    return (c && c.start <= t && t < c.start + c.len) ? c : null;
  }
  function poolLen(song, pid) {
    var p = song.pool && song.pool[pid];
    return p ? num(p.len, 0) : 0;
  }

  function mkEvent(n, t, len, c, pid) {
    var e = { t: t, len: len, note: n.note, vel: n.vel, clip: c, pool: pid };
    if (n.art != null) e.art = n.art;
    return e;
  }
  // Ereignisse eines Clips im Fenster [t0,t1) (absolut)
  function clipEvents(song, c, t0, t1, out) {
    var pool = song.pool && song.pool[c.pool];
    if (!pool || !Array.isArray(pool.notes) || !pool.notes.length) return;
    var L = num(pool.len, 0);
    if (!(L > 0)) return;
    var cs = c.start, ce = snap(cs + c.len), off = mod(num(c.offset, 0), L);
    var a = Math.max(t0, cs), b = Math.min(t1, ce);
    if (!(b > a)) return;
    var notes = pool.notes;
    ensureSorted(notes, 't');
    var u0 = a - cs + off - TEPS, u1 = b - cs + off + TEPS;
    var k0 = Math.floor(u0 / L), k1 = Math.floor(u1 / L);
    for (var k = k0; k <= k1; k++) {
      var base = k * L;
      for (var j = lowerBound(notes, 't', u0 - base); j < notes.length; j++) {
        var n = notes[j], nt = n.t;
        if (!(nt >= 0)) continue;
        if (nt >= L) break;
        var u = base + nt;
        if (u > u1) break;
        var t = snap(cs + (u - off));
        if (Math.abs(t - cs) < TEPS) t = cs;
        if (Math.abs(t - ce) < TEPS) t = ce;
        if (t < a || t >= b || t >= ce) continue;
        out.push(mkEvent(n, t, Math.min(num(n.len, 1), snap(ce - t)), c.id, c.pool));
      }
    }
  }
  function eventsBetween(song, tr, t0, t1) {
    var out = [];
    tr = track(song, tr);
    t0 = num(t0, 0); t1 = num(t1, 0);
    if (!tr || !Array.isArray(tr.clips) || !(t1 > t0)) return out;
    var cs = tr.clips;
    ensureSorted(cs, 'start');
    var lo = 0, hi = cs.length;
    while (lo < hi) { var m = (lo + hi) >> 1; if (cs[m].start + cs[m].len <= t0) lo = m + 1; else hi = m; }
    for (var i = lo; i < cs.length; i++) {
      if (cs[i].start >= t1) break;
      clipEvents(song, cs[i], t0, t1, out);
    }
    return out;
  }
  function poolEventsBetween(song, pid, p0, p1) {
    var out = [], pool = song && song.pool && song.pool[pid];
    p0 = num(p0, 0); p1 = num(p1, 0);
    if (!pool || !Array.isArray(pool.notes) || !(p1 > p0)) return out;
    var L = num(pool.len, 0);
    if (!(L > 0)) return out;
    var notes = pool.notes;
    ensureSorted(notes, 't');
    var k0 = Math.floor((p0 - TEPS) / L), k1 = Math.floor((p1 + TEPS) / L);
    for (var k = k0; k <= k1; k++) {
      var base = k * L;
      for (var j = lowerBound(notes, 't', p0 - base - TEPS); j < notes.length; j++) {
        var n = notes[j];
        if (!(n.t >= 0)) continue;
        if (n.t >= L) break;
        var t = snap(base + n.t);
        if (t >= p1) break;
        if (t < p0) continue;
        out.push(mkEvent(n, t, num(n.len, 1), null, pid));
      }
    }
    return out;
  }

  // ---------- Automation ----------
  function lane(owner, target, create) {
    if (!owner) return null;
    if (!Array.isArray(owner.automation)) { if (!create) return null; owner.automation = []; }
    var as = owner.automation;
    for (var i = 0; i < as.length; i++) if (as[i] && as[i].target === target) return as[i];
    if (!create) return null;
    var l = { target: target, points: [] };
    as.push(l);
    return l;
  }
  function expFrac(v0, v1, f) {
    var A = Math.max(v0, 1e-3), B = Math.max(v1, 1e-3);
    if (Math.abs(B - A) < 1e-12) return f;
    return (A * Math.pow(B / A, f) - A) / (B - A);
  }
  function autoValue(l, t) {
    if (!l || !Array.isArray(l.points) || !l.points.length) return undefined;
    var p = l.points;
    ensureSorted(p, 't');
    t = num(t, 0);
    if (t <= p[0].t) return num(p[0].v, 0);
    var last = p[p.length - 1];
    if (t >= last.t) return num(last.v, 0);
    var lo = 0, hi = p.length - 1;
    while (lo < hi) { var m = (lo + hi + 1) >> 1; if (p[m].t <= t) lo = m; else hi = m - 1; }
    var a = p[lo], b = p[lo + 1], va = num(a.v, 0), vb = num(b.v, 0);
    var f = (t - a.t) / (b.t - a.t);
    if (a.curve === 'hold') return va;
    if (a.curve === 'exp') return va + (vb - va) * expFrac(va, vb, f);
    return va + (vb - va) * f;
  }
  function setPoint(l, t, v, curve) {
    if (!l) return null;
    if (!Array.isArray(l.points)) l.points = [];
    var p = l.points;
    ensureSorted(p, 't');
    t = Math.max(0, snap(num(t, 0)));
    v = clamp(num(v, 0), 0, 1);
    var ok = CURVES.indexOf(curve) >= 0;
    var i = lowerBound(p, 't', t - TEPS);
    if (p[i] && Math.abs(p[i].t - t) < TEPS) {
      p[i].v = v;
      if (ok) p[i].curve = curve;
      return p[i];
    }
    var pt = { t: t, v: v, curve: ok ? curve : 'lin' };
    p.splice(i, 0, pt);
    return pt;
  }
  function removePoint(l, point) {
    if (!l || !Array.isArray(l.points)) return false;
    var i = l.points.indexOf(point);
    if (i < 0 && isObj(point)) {
      for (var j = 0; j < l.points.length; j++) if (Math.abs(l.points[j].t - num(point.t, NaN)) < TEPS) { i = j; break; }
    }
    if (i < 0) return false;
    l.points.splice(i, 1);
    return true;
  }
  function removeLane(owner, target) {
    if (!owner || !Array.isArray(owner.automation)) return false;
    for (var i = 0; i < owner.automation.length; i++) {
      if (owner.automation[i] && owner.automation[i].target === target) { owner.automation.splice(i, 1); return true; }
    }
    return false;
  }

  // ---------- Clip-Kern ----------
  function extendTo(song, end) {
    if (end > lengthSteps(song) + TEPS) song.lengthBars = Math.ceil((end - TEPS) / SPB);
  }
  // macht [a,b) auf der Spur frei (außer 'except'); der Bereich gehört danach dem neuen Clip
  function carve(song, tr, a, b, except) {
    var cs = tr.clips, res = [], used = null;
    for (var i = 0; i < cs.length; i++) {
      var c = cs[i];
      if (c === except) continue;
      var s = c.start, e = snap(s + c.len);
      if (e <= a + TEPS || s >= b - TEPS) { res.push(c); continue; }
      var L = poolLen(song, c.pool);
      if (s < a - TEPS) {
        if (e > b + TEPS) {
          if (!used) used = allIds(song);
          var r = { id: freshFrom(used, 'c'), pool: c.pool, start: b, len: snap(e - b), offset: mod(c.offset + (b - s), L) };
          if (c.name != null) r.name = c.name;
          c.len = snap(a - s);
          if (c.len >= MIN_LEN - TEPS) res.push(c);
          if (r.len >= MIN_LEN - TEPS) res.push(r);
        } else {
          c.len = snap(a - s);
          if (c.len >= MIN_LEN - TEPS) res.push(c);
        }
      } else if (e > b + TEPS) {
        c.offset = mod(c.offset + (b - s), L);
        c.start = b;
        c.len = snap(e - b);
        if (c.len >= MIN_LEN - TEPS) res.push(c);
      }
      // sonst ganz verdeckt -> entfällt
    }
    cs.length = 0;
    for (var k = 0; k < res.length; k++) cs.push(res[k]);
  }
  function insertSorted(cs, c) {
    var i = 0;
    while (i < cs.length && cs[i].start <= c.start) i++;
    cs.splice(i, 0, c);
  }
  function placeClip(song, tr, c) {
    if (!Array.isArray(tr.clips)) tr.clips = [];
    var i = tr.clips.indexOf(c);
    if (i >= 0) tr.clips.splice(i, 1);
    ensureSorted(tr.clips, 'start');
    carve(song, tr, c.start, snap(c.start + c.len), c);
    insertSorted(tr.clips, c);
    extendTo(song, c.start + c.len);
    return c;
  }
  function copyPool(song, pid) {
    var src = song.pool[pid];
    if (!src) return null;
    var id = freshId(song, 'p');
    song.pool[id] = clone(src);
    return id;
  }
  function poolUsers(song, pid) {
    var n = 0;
    (song.tracks || []).forEach(function (tr) { (tr.clips || []).forEach(function (c) { if (c.pool === pid) n++; }); });
    (song.scenes || []).forEach(function (s) {
      if (isObj(s.slots)) for (var k in s.slots) if (s.slots[k] === pid) n++;
    });
    return n;
  }

  // ---------- Bearbeiten: Spuren / Gruppen / Pool ----------
  function defaultKind(role) { return (role === 'drums' || role === 'perc') ? 'drums' : 'notes'; }
  function defaultDevice(role, kind) { return kind === 'drums' ? 'drum' : (role === 'vox' ? 'vox' : 'synth'); }
  function addTrack(song, o) {
    o = o || {};
    if (!Array.isArray(song.tracks)) song.tracks = [];
    var role = ROLES.indexOf(o.role) >= 0 ? o.role : (o.kind === 'drums' ? 'drums' : 'lead');
    var kind = KINDS.indexOf(o.kind) >= 0 ? o.kind : defaultKind(role);
    var tr = {
      id: freshId(song, 't'), name: str(o.name, ROLE_NAMES[role]), role: role, kind: kind,
      device: o.device != null ? o.device : defaultDevice(role, kind),
      preset: o.preset, params: isObj(o.params) ? clone(o.params) : {}, fx: Array.isArray(o.fx) ? clone(o.fx) : [],
      volume: 0.8, pan: 0, mute: false, solo: false, sends: { hall: 0, echo: 0 }, out: 'master',
      color: typeof o.color === 'string' ? o.color : COLORS[role], clips: [], automation: []
    };
    if (tr.preset === undefined) delete tr.preset;
    var idx = o.index == null ? song.tracks.length : clamp(Math.round(num(o.index, song.tracks.length)), 0, song.tracks.length);
    song.tracks.splice(idx, 0, tr);
    return tr;
  }
  function removeTrack(song, id) {
    var tr = track(song, id);
    var i = tr ? song.tracks.indexOf(tr) : -1;
    if (i < 0) return null;
    song.tracks.splice(i, 1);
    (song.scenes || []).forEach(function (s) { if (isObj(s.slots)) delete s.slots[tr.id]; });
    return tr;
  }
  function moveTrack(song, id, index) {
    var tr = track(song, id);
    var i = tr ? song.tracks.indexOf(tr) : -1;
    if (i < 0) return null;
    song.tracks.splice(i, 1);
    song.tracks.splice(clamp(Math.round(num(index, i)), 0, song.tracks.length), 0, tr);
    return tr;
  }
  function duplicateTrack(song, id) {
    var tr = track(song, id);
    var i = tr ? song.tracks.indexOf(tr) : -1;
    if (i < 0) return null;
    var cp = clone(tr), used = allIds(song), map = {};
    cp.id = freshFrom(used, 't');
    cp.name = str(tr.name, '') + ' Kopie';
    cp.solo = false;
    (cp.clips || []).forEach(function (c) {
      c.id = freshFrom(used, 'c');
      if (song.pool[c.pool]) {
        if (!map[c.pool]) { map[c.pool] = freshFrom(used, 'p'); song.pool[map[c.pool]] = clone(song.pool[c.pool]); }
        c.pool = map[c.pool];
      }
    });
    song.tracks.splice(i + 1, 0, cp);
    return cp;
  }
  function addGroup(song, o) {
    o = o || {};
    if (!Array.isArray(song.groups)) song.groups = [];
    var gr = { id: freshId(song, 'g'), name: str(o.name, 'Gruppe'), volume: 0.8, pan: 0, mute: false, solo: false,
               fx: [], out: 'master', automation: [] };
    song.groups.push(gr);
    return gr;
  }
  function removeGroup(song, id) {
    var gs = Array.isArray(song.groups) ? song.groups : [];
    for (var i = 0; i < gs.length; i++) {
      if (gs[i] && gs[i].id === id) {
        var gr = gs.splice(i, 1)[0];
        (song.tracks || []).forEach(function (t) { if (t.out === id) t.out = 'master'; });
        gs.forEach(function (x) { if (x.out === id) x.out = 'master'; });
        return gr;
      }
    }
    return null;
  }
  function normNotes(list, len, kind) {
    var out = [];
    (Array.isArray(list) ? list : []).forEach(function (n) {
      if (!isObj(n)) return;
      var t = num(n.t, num(n.step, NaN));
      if (!isFinite(t)) return;
      t = snap(t);
      if (Math.abs(t) < TEPS) t = 0;
      if (!(t >= 0 && t < len)) return;
      var note = num(n.note, NaN);
      if (!isFinite(note)) return;
      if (kind === 'drums') note = clamp(Math.round(note), 0, 5);
      var l = num(n.len, 1);
      if (!(l > 0)) l = 1;
      var o = {};
      for (var k in n) if (Object.prototype.hasOwnProperty.call(n, k) && k !== 'step') o[k] = n[k];
      o.t = t; o.len = snap(l); o.note = note; o.vel = clamp(num(n.vel, 0.8), 0, 1);
      if (typeof n.art === 'string' && n.art) o.art = n.art; else delete o.art;
      out.push(o);
    });
    out.sort(noteCmp);
    return out;
  }
  function addPool(song, o) {
    o = o || {};
    if (!isObj(song.pool)) song.pool = {};
    var len = num(o.len, 32);
    len = Math.max(MIN_LEN, snap(len > 0 ? len : 32));
    var kind = o.kind === 'drums' ? 'drums' : 'notes';
    var id = freshId(song, 'p');
    var e = { len: len, kind: kind, notes: normNotes(o.notes, len, kind) };
    if (typeof o.name === 'string') e.name = o.name;
    song.pool[id] = e;
    return id;
  }
  function gcPool(song) {
    var used = new Set(), removed = [];
    (song.tracks || []).forEach(function (t) { (t.clips || []).forEach(function (c) { used.add(c.pool); }); });
    (song.scenes || []).forEach(function (s) { if (isObj(s.slots)) for (var k in s.slots) used.add(s.slots[k]); });
    Object.keys(song.pool || {}).forEach(function (k) { if (!used.has(k)) { delete song.pool[k]; removed.push(k); } });
    return removed;
  }

  // ---------- Bearbeiten: Clips ----------
  function addClip(song, trackId, o) {
    o = o || {};
    var tr = track(song, trackId);
    if (!tr) return null;
    if (!Array.isArray(tr.clips)) tr.clips = [];
    var pid = o.pool, pool = null;
    if (pid != null) {
      pool = song.pool && song.pool[pid];
      if (!pool || pool.kind !== tr.kind) return null;
    }
    var len = num(o.len, pool ? num(pool.len, SPB) : SPB);
    len = Math.max(MIN_LEN, snap(len > 0 ? len : SPB));
    if (!pool) { pid = addPool(song, { len: len, kind: tr.kind }); pool = song.pool[pid]; }
    var c = { id: freshId(song, 'c'), pool: pid, start: Math.max(0, snap(num(o.start, 0))), len: len,
              offset: mod(num(o.offset, 0), num(pool.len, 0)) };
    if (o.name != null) c.name = String(o.name);
    return placeClip(song, tr, c);
  }
  function moveClip(song, clipId, o) {
    o = o || {};
    var f = findClip(song, clipId);
    if (!f) return null;
    var dst = o.trackId != null ? track(song, o.trackId) : f.track;
    if (!dst || dst.kind !== f.track.kind) return null;
    f.track.clips.splice(f.index, 1);
    if (o.start != null) f.clip.start = Math.max(0, snap(num(o.start, f.clip.start)));
    return placeClip(song, dst, f.clip);
  }
  function resizeClip(song, clipId, o) {
    o = o || {};
    var f = findClip(song, clipId);
    if (!f) return null;
    var c = f.clip, L = poolLen(song, c.pool), end = snap(c.start + c.len);
    if (o.start != null) {
      var ns = clamp(snap(num(o.start, c.start)), 0, end - MIN_LEN);
      c.offset = mod(num(c.offset, 0) + (ns - c.start), L);
      c.start = ns;
      c.len = snap(end - ns);
    }
    if (o.len != null) c.len = Math.max(MIN_LEN, snap(num(o.len, c.len)));
    return placeClip(song, f.track, c);
  }
  function splitClip(song, clipId, t) {
    var f = findClip(song, clipId);
    if (!f) return null;
    var a = f.clip, end = snap(a.start + a.len);
    t = snap(num(t, NaN));
    if (!(t - a.start >= MIN_LEN - TEPS && end - t >= MIN_LEN - TEPS)) return null;
    var b = { id: freshId(song, 'c'), pool: a.pool, start: t, len: snap(end - t),
              offset: mod(num(a.offset, 0) + (t - a.start), poolLen(song, a.pool)) };
    if (a.name != null) b.name = a.name;
    a.len = snap(t - a.start);
    f.track.clips.splice(f.index + 1, 0, b);
    return [a, b];
  }
  function duplicateClip(song, clipId, o) {
    o = o || {};
    var f = findClip(song, clipId);
    if (!f) return null;
    var src = f.clip, dst = o.trackId != null ? track(song, o.trackId) : f.track;
    if (!dst || dst.kind !== f.track.kind) return null;
    var pid = o.linked === false ? copyPool(song, src.pool) : src.pool;
    var c = { id: freshId(song, 'c'), pool: pid,
              start: o.start != null ? Math.max(0, snap(num(o.start, 0))) : snap(src.start + src.len),
              len: src.len, offset: src.offset };
    if (src.name != null) c.name = src.name;
    return placeClip(song, dst, c);
  }
  function unlinkClip(song, clipId) {
    var f = findClip(song, clipId);
    if (!f) return null;
    if (poolUsers(song, f.clip.pool) <= 1) return f.clip.pool;
    var pid = copyPool(song, f.clip.pool);
    if (pid) f.clip.pool = pid;
    return f.clip.pool;
  }
  function removeClip(song, clipId) {
    var f = findClip(song, clipId);
    if (!f) return null;
    f.track.clips.splice(f.index, 1);
    return f.clip;
  }
  function capLanes(owner, end) {
    (owner && Array.isArray(owner.automation) ? owner.automation : []).forEach(function (l) {
      if (!Array.isArray(l.points) || !l.points.length) return;
      ensureSorted(l.points, 't');
      var last = l.points[l.points.length - 1];
      if (last.t <= end + TEPS) return;
      var v = autoValue(l, end), cv = null;
      for (var i = 0; i < l.points.length; i++) if (l.points[i].t <= end + TEPS) cv = l.points[i].curve;
      l.points = l.points.filter(function (p) { return p.t <= end + TEPS; });
      if (!l.points.length || l.points[l.points.length - 1].t < end - TEPS) l.points.push({ t: end, v: v, curve: cv || 'lin' });
    });
  }
  function setLength(song, bars) {
    bars = Math.max(1, Math.round(num(bars, song.lengthBars || 1)));
    song.lengthBars = bars;
    var end = bars * SPB;
    (song.tracks || []).forEach(function (tr) {
      if (!Array.isArray(tr.clips)) return;
      tr.clips = tr.clips.filter(function (c) {
        if (c.start >= end - TEPS) return false;
        if (c.start + c.len > end) c.len = snap(end - c.start);
        return c.len >= MIN_LEN - TEPS;
      });
      capLanes(tr, end);
    });
    (song.groups || []).forEach(function (gr) { capLanes(gr, end); });
    capLanes(song.master, end);
    if (Array.isArray(song.tempo)) song.tempo = song.tempo.filter(function (p, i) { return i === 0 || p.t <= end; });
    if (Array.isArray(song.keys)) song.keys = song.keys.filter(function (p, i) { return i === 0 || p.t <= end; });
    if (Array.isArray(song.markers)) song.markers = song.markers.filter(function (p) { return p.t < end; });
    return song;
  }

  // ---------- Szenen ----------
  function cleanSlots(song, slots) {
    var out = {};
    if (!isObj(slots)) return out;
    for (var k in slots) {
      var tr = track(song, k), p = song.pool && song.pool[slots[k]];
      if (tr && p && p.kind === tr.kind) out[k] = slots[k];
    }
    return out;
  }
  function defaultBars(song, slots) {
    var m = 0;
    for (var k in slots) m = Math.max(m, poolLen(song, slots[k]));
    return m > 0 ? Math.max(1, Math.ceil(m / SPB - TEPS)) : 4;
  }
  function addScene(song, o) {
    o = o || {};
    if (!Array.isArray(song.scenes)) song.scenes = [];
    var slots = cleanSlots(song, o.slots);
    var bars = num(o.bars, 0);
    var sc = { id: freshId(song, 's'), name: str(o.name, 'Szene ' + (song.scenes.length + 1)),
               bars: bars > 0 ? bars : defaultBars(song, slots), slots: slots };
    song.scenes.push(sc);
    return sc;
  }
  function removeScene(song, id) {
    var ss = Array.isArray(song.scenes) ? song.scenes : [];
    for (var i = 0; i < ss.length; i++) if (ss[i] && ss[i].id === id) return ss.splice(i, 1)[0];
    return null;
  }
  function sceneFromRange(song, t0, t1, name) {
    t0 = Math.max(0, snap(num(t0, 0))); t1 = snap(num(t1, 0));
    if (!(t1 - t0 >= MIN_LEN - TEPS)) return null;
    var L = snap(t1 - t0), slots = {};
    (song.tracks || []).forEach(function (tr) {
      var hit = (tr.clips || []).filter(function (c) { return c.start < t1 - TEPS && c.start + c.len > t0 + TEPS; });
      if (!hit.length) return;
      if (hit.length === 1) {
        var c = hit[0], pl = poolLen(song, c.pool);
        if (c.start <= t0 + TEPS && c.start + c.len >= t1 - TEPS && Math.abs(pl - L) < TEPS &&
            mod(num(c.offset, 0) + (t0 - c.start), pl) === 0) { slots[tr.id] = c.pool; return; }
      }
      var notes = eventsBetween(song, tr, t0, t1).map(function (e) {
        var n = { t: snap(e.t - t0), len: Math.min(e.len, snap(t1 - e.t)), note: e.note, vel: e.vel };
        if (e.art != null) n.art = e.art;
        return n;
      });
      slots[tr.id] = addPool(song, { len: L, kind: tr.kind, notes: notes });
    });
    return addScene(song, { name: name, bars: L / SPB, slots: slots });
  }
  function sceneToArrangement(song, sceneId, t, bars) {
    var sc = null;
    (song.scenes || []).forEach(function (s) { if (s.id === sceneId) sc = s; });
    if (!sc) return null;
    t = Math.max(0, snap(num(t, 0)));
    var L = snap(num(bars, num(sc.bars, 4)) * SPB), out = [];
    if (!(L >= MIN_LEN)) return out;
    var slots = cleanSlots(song, sc.slots);
    for (var k in slots) {
      var c = addClip(song, k, { pool: slots[k], start: t, len: L, offset: 0 });
      if (c) out.push(c);
    }
    return out;
  }

  // ---------- Migration v1 -> v2 ----------
  function guessKind(label) {
    var l = String(label || '').toLowerCase();
    if (/intro/.test(l)) return 'intro';
    if (/outro|ende|ausklang/.test(l)) return 'outro';
    if (/break|pause/.test(l)) return 'break';
    if (/solo/.test(l)) return 'solo';
    if (/peak|finale|höhepunkt|climax/.test(l)) return 'peak';
    if (/aufbau|build|steiger|riser/.test(l)) return 'build';
    return 'main';
  }
  function fromV1(v1) {
    var steps = Math.max(1, Math.round(num(v1.steps, 32)));
    var arr = v1.arrangement, pats = v1.patterns;
    var song = create({ title: v1.title, bpm: v1.bpm, root: v1.root, scale: v1.scale,
                        lengthBars: Math.max(1, Math.ceil(arr.length * steps / SPB)) });
    song.seed = str(v1.seed, '');
    song.style = str(v1.style, '');
    song.swing = clamp(num(v1.swing, 0), 0, 0.5);
    if (isObj(v1.gen)) song.gen = clone(v1.gen);
    if (isObj(v1.master)) { song.master = clone(v1.master); song.master.automation = []; }
    // Spuren
    var src = (Array.isArray(v1.tracks) ? v1.tracks : []).filter(function (t) { return isObj(t) && typeof t.id === 'string' && t.id; });
    var seen = {};
    src = src.filter(function (t) { if (seen[t.id]) return false; seen[t.id] = 1; return true; });
    V1_IDS.forEach(function (id) {
      if (!seen[id]) src.push({ id: id, name: ROLE_NAMES[id], volume: 0.7, mute: false, solo: false });
    });
    var pc = 0, cc = 0, sc = 0, poolMap = {};
    function poolFor(pid, tid) {
      var key = pid + '\u0000' + tid;
      if (key in poolMap) return poolMap[key];
      var pat = isObj(pats) && typeof pid === 'string' && Object.prototype.hasOwnProperty.call(pats, pid) ? pats[pid] : null;
      var data = isObj(pat) ? pat[tid] : null, notes = [], kind = tid === 'drums' ? 'drums' : 'notes';
      if (V1_IDS.indexOf(tid) < 0) data = null;      // v1-Engine spielt nur die 6 Standard-Spuren
      if (kind === 'drums' && isObj(data)) {
        for (var r = 0; r < DRUM_ROWS.length; r++) {
          var row = data[DRUM_ROWS[r]];
          if (!Array.isArray(row)) continue;
          for (var k = 0; k < Math.min(steps, row.length); k++) {
            var v = clamp(num(row[k], 0), 0, 1);
            if (v > 0) notes.push({ t: k, len: 1, note: r, vel: v });
          }
        }
      } else if (kind === 'notes' && Array.isArray(data)) {
        data.forEach(function (e) {
          if (!isObj(e)) return;
          var st = Math.round(num(e.step, -1)), note = num(e.note, NaN);
          if (st < 0 || st >= steps || !isFinite(note)) return;
          var n = { t: st, len: Math.max(0.25, num(e.len, tid === 'vox' ? 4 : 1)), note: note, vel: clamp(num(e.vel, 0.8), 0, 1) };
          if (typeof e.art === 'string' && e.art) n.art = e.art;
          notes.push(n);
        });
      }
      if (!notes.length) return (poolMap[key] = null);
      notes.sort(noteCmp);
      var id = 'p' + (++pc);
      song.pool[id] = { len: steps, kind: kind, notes: notes, name: pid };
      return (poolMap[key] = id);
    }
    function isActive(a, tid) { return !Array.isArray(a.active) || a.active.indexOf(tid) >= 0; }
    function entry(i) { return isObj(arr[i]) ? arr[i] : {}; }
    src.forEach(function (t) {
      var tr = clone(t), id = t.id;
      tr.role = ROLES.indexOf(id) >= 0 ? id : 'lead';
      tr.kind = id === 'drums' ? 'drums' : 'notes';
      tr.clips = []; tr.automation = [];
      for (var i = 0; i < arr.length;) {
        var a = entry(i), pid = isActive(a, id) ? poolFor(a.pattern, id) : null;
        if (!pid) { i++; continue; }
        var j = i + 1;
        while (j < arr.length && entry(j).pattern === a.pattern && isActive(entry(j), id)) j++;
        tr.clips.push({ id: 'c' + (++cc), pool: pid, start: i * steps, len: (j - i) * steps, offset: 0, name: String(a.pattern) });
        i = j;
      }
      song.tracks.push(tr);
    });
    // Marker + Szenen
    var prev = null, combos = {}, names = {};
    for (var i = 0; i < arr.length; i++) {
      var a = entry(i), label = typeof a.label === 'string' ? a.label : '';
      if (label && label !== prev) song.markers.push({ t: i * steps, label: label, kind: guessKind(label) });
      prev = label;
      var act = song.tracks.filter(function (t) { return isActive(a, t.id); }).map(function (t) { return t.id; });
      var key = String(a.pattern) + '|' + act.slice().sort().join(',');
      if (combos[key]) continue;
      combos[key] = 1;
      var slots = {};
      act.forEach(function (tid) { var p = poolFor(a.pattern, tid); if (p) slots[tid] = p; });
      var nm = label || String(a.pattern);
      names[nm] = (names[nm] || 0) + 1;
      song.scenes.push({ id: 's' + (++sc), name: names[nm] > 1 ? nm + ' ' + names[nm] : nm, bars: steps / SPB, slots: slots });
    }
    return song;
  }
  function migrate(any) {
    var s = any;
    if (typeof s === 'string') {
      try { s = JSON.parse(s); } catch (e) { throw new Error('IG.Song.migrate: kein gültiges JSON'); }
    }
    if (!isObj(s)) throw new Error('IG.Song.migrate: kein Song-Objekt');
    if (s.version !== 2 && isObj(s.patterns) && Array.isArray(s.arrangement)) return normalize(fromV1(clone(s)));
    if (s.version === 2 || isObj(s.pool) || Array.isArray(s.tempo) ||
        (Array.isArray(s.tracks) && s.tracks.some(function (t) { return isObj(t) && Array.isArray(t.clips); }))) {
      return normalize(clone(s));
    }
    throw new Error('IG.Song.migrate: unbekanntes Songformat');
  }

  // ---------- normalize ----------
  function normLanes(list) {
    var out = [], seen = {};
    (Array.isArray(list) ? list : []).forEach(function (l) {
      if (!isObj(l) || typeof l.target !== 'string' || !l.target || seen[l.target]) return;
      seen[l.target] = 1;
      var pts = [];
      (Array.isArray(l.points) ? l.points : []).forEach(function (p) {
        if (!isObj(p)) return;
        var t = num(p.t, NaN), v = num(p.v, NaN);
        if (!(t >= 0) || !isFinite(v)) return;
        pts.push({ t: snap(t), v: clamp(v, 0, 1), curve: CURVES.indexOf(p.curve) >= 0 ? p.curve : 'lin' });
      });
      pts.sort(function (a, b) { return a.t - b.t; });
      var ded = [];
      pts.forEach(function (p) {
        if (ded.length && Math.abs(ded[ded.length - 1].t - p.t) < TEPS) ded[ded.length - 1] = p; else ded.push(p);
      });
      l.points = ded;
      out.push(l);
    });
    return out;
  }
  function normTimeList(list, mk) {
    var out = [];
    (Array.isArray(list) ? list : []).forEach(function (p) {
      if (!isObj(p)) return;
      var t = num(p.t, NaN);
      if (!(t >= 0)) return;
      var o = mk(p, snap(t));
      if (o) out.push(o);
    });
    out.sort(function (a, b) { return a.t - b.t; });
    var ded = [];
    out.forEach(function (p) {
      if (ded.length && Math.abs(ded[ded.length - 1].t - p.t) < TEPS) ded[ded.length - 1] = p; else ded.push(p);
    });
    return ded;
  }
  function normalize(song) {
    if (!isObj(song)) throw new Error('IG.Song.normalize: kein Song-Objekt');
    var scales = IG.Music && IG.Music.SCALES;
    song.version = 2;
    song.title = str(song.title, 'Ohne Titel');
    song.seed = str(song.seed, '');
    song.style = str(song.style, '');
    song.swing = clamp(num(song.swing, 0), 0, 0.5);
    if (!isObj(song.gen)) song.gen = {};
    // Tempo / Tonart / Marker
    var tp = normTimeList(song.tempo, function (p, t) {
      var b = num(p.bpm, NaN);
      if (!isFinite(b)) return null;
      var o = { t: t, bpm: clamp(b, BPM_MIN, BPM_MAX) };
      if (p.ramp === true) o.ramp = true;
      return o;
    });
    if (!tp.length) tp = [{ t: 0, bpm: clamp(num(song.bpm, 120), BPM_MIN, BPM_MAX) }];
    if (tp[0].t > 0) tp.unshift({ t: 0, bpm: tp[0].bpm });
    delete tp[0].ramp;
    song.tempo = tp;
    var ks = normTimeList(song.keys, function (p, t) {
      var sc = typeof p.scale === 'string' && (!scales || scales[p.scale]) ? p.scale : 'minor';
      return { t: t, root: clamp(Math.round(num(p.root, 38)), 0, 127), scale: sc };
    });
    if (!ks.length) {
      var s0 = typeof song.scale === 'string' && (!scales || scales[song.scale]) ? song.scale : 'minor';
      ks = [{ t: 0, root: clamp(Math.round(num(song.root, 38)), 0, 127), scale: s0 }];
    }
    if (ks[0].t > 0) ks.unshift({ t: 0, root: ks[0].root, scale: ks[0].scale });
    song.keys = ks;
    var ms = [];
    (Array.isArray(song.markers) ? song.markers : []).forEach(function (m) {
      if (!isObj(m) || !(num(m.t, NaN) >= 0)) return;
      ms.push({ t: snap(num(m.t, 0)), label: str(m.label, ''), kind: MARKER_KINDS.indexOf(m.kind) >= 0 ? m.kind : 'main' });
    });
    ms.sort(function (a, b) { return a.t - b.t; });
    song.markers = ms;
    if (!isObj(song.master)) song.master = { drive: 0.3, reverb: 0.25 };
    song.master.automation = normLanes(song.master.automation);

    // ids vorab registrieren
    var used = new Set();
    function reg(id) { if (typeof id === 'string' && id) { used.add(id); registerId(id); } }
    if (!Array.isArray(song.tracks)) song.tracks = [];
    if (!Array.isArray(song.groups)) song.groups = [];
    if (!Array.isArray(song.scenes)) song.scenes = [];
    if (!isObj(song.pool)) song.pool = {};
    song.tracks.forEach(function (t) { if (isObj(t)) { reg(t.id); (Array.isArray(t.clips) ? t.clips : []).forEach(function (c) { if (isObj(c)) reg(c.id); }); } });
    song.groups.forEach(function (x) { if (isObj(x)) reg(x.id); });
    song.scenes.forEach(function (x) { if (isObj(x)) reg(x.id); });
    Object.keys(song.pool).forEach(function (k) { used.add(k); registerId(k); });

    // Pool
    var guessed = {};
    Object.keys(song.pool).forEach(function (k) {
      var e = song.pool[k];
      if (!isObj(e)) { delete song.pool[k]; return; }
      var len = num(e.len, 32);
      e.len = Math.max(MIN_LEN, snap(len > 0 ? len : 32));
      if (KINDS.indexOf(e.kind) < 0) { guessed[k] = 1; e.kind = 'notes'; }
      e.notes = normNotes(e.notes, e.len, e.kind);
    });
    // Gruppen
    var gIds = {};
    song.groups = song.groups.filter(isObj);
    song.groups.forEach(function (gr) {
      if (typeof gr.id !== 'string' || !gr.id || gIds[gr.id]) gr.id = freshFrom(used, 'g');
      gIds[gr.id] = gr;
      gr.name = str(gr.name, 'Gruppe');
      gr.volume = clamp(num(gr.volume, 0.8), 0, 2);
      gr.pan = clamp(num(gr.pan, 0), -1, 1);
      gr.mute = gr.mute === true; gr.solo = gr.solo === true;
      if (!Array.isArray(gr.fx)) gr.fx = [];
      gr.automation = normLanes(gr.automation);
    });
    song.groups.forEach(function (gr) {
      // Ziel muss existieren, keine Zyklen
      var o = gr.out, seen = {}, cur = gr.id;
      if (o !== 'master' && !gIds[o]) { gr.out = 'master'; return; }
      seen[cur] = 1;
      while (o && o !== 'master') {
        if (seen[o] || !gIds[o]) { gr.out = 'master'; return; }
        seen[o] = 1; o = gIds[o].out;
      }
    });
    // Spuren
    var tIds = {}, cIds = {};
    song.tracks = song.tracks.filter(isObj);
    song.tracks.forEach(function (tr) {
      if (typeof tr.id !== 'string' || !tr.id || tIds[tr.id]) tr.id = freshFrom(used, 't');
      tIds[tr.id] = tr;
      var kind0 = KINDS.indexOf(tr.kind) >= 0 ? tr.kind : null;
      if (ROLES.indexOf(tr.role) < 0) tr.role = kind0 === 'drums' ? 'drums' : (ROLES.indexOf(tr.id) >= 0 ? tr.id : 'lead');
      tr.kind = kind0 || defaultKind(tr.role);
      tr.name = str(tr.name, ROLE_NAMES[tr.role]);
      tr.volume = clamp(num(tr.volume, 0.8), 0, 2);
      tr.pan = clamp(num(tr.pan, 0), -1, 1);
      tr.mute = tr.mute === true; tr.solo = tr.solo === true;
      if (!isObj(tr.sends)) tr.sends = {};
      Object.keys(tr.sends).forEach(function (k) {
        var v = num(tr.sends[k], NaN);
        if (isFinite(v)) tr.sends[k] = clamp(v, 0, 1); else delete tr.sends[k];
      });
      if (tr.sends.hall == null) tr.sends.hall = 0;
      if (tr.sends.echo == null) tr.sends.echo = 0;
      if (tr.out !== 'master' && !gIds[tr.out]) tr.out = 'master';
      if (typeof tr.color !== 'string' || !/^#[0-9a-fA-F]{3,8}$/.test(tr.color)) tr.color = COLORS[tr.role];
      if (!Array.isArray(tr.fx)) tr.fx = [];
      if (tr.params != null && !isObj(tr.params)) delete tr.params;
      var cl = [];
      (Array.isArray(tr.clips) ? tr.clips : []).forEach(function (c) {
        if (!isObj(c)) return;
        var p = typeof c.pool === 'string' ? song.pool[c.pool] : null;
        if (!p) return;
        if (p.kind !== tr.kind) {
          if (guessed[c.pool]) { p.kind = tr.kind; p.notes = normNotes(p.notes, p.len, p.kind); delete guessed[c.pool]; }
          else return;
        }
        delete guessed[c.pool];
        if (typeof c.id !== 'string' || !c.id || cIds[c.id]) c.id = freshFrom(used, 'c');
        cIds[c.id] = 1;
        c.start = Math.max(0, snap(num(c.start, 0)));
        var l = num(c.len, p.len);
        c.len = l > 0 ? Math.max(MIN_LEN, snap(l)) : p.len;
        c.offset = mod(num(c.offset, 0), p.len);
        if (c.name != null && typeof c.name !== 'string') c.name = String(c.name);
        if (c.name == null) delete c.name;
        cl.push(c);
      });
      cl.sort(function (a, b) { return a.start - b.start; });
      var res = [];
      cl.forEach(function (c) {
        var pr = res[res.length - 1];
        if (pr && pr.start + pr.len > c.start + TEPS) {
          pr.len = snap(c.start - pr.start);
          if (pr.len < MIN_LEN - TEPS) res.pop();
        }
        res.push(c);
      });
      tr.clips = res;
      tr.automation = normLanes(tr.automation);
    });
    // Länge
    var maxEnd = 0;
    song.tracks.forEach(function (tr) { tr.clips.forEach(function (c) { maxEnd = Math.max(maxEnd, c.start + c.len); }); });
    var lb = Math.max(1, Math.ceil(num(song.lengthBars, 1) - TEPS));
    song.lengthBars = Math.max(lb, Math.ceil(maxEnd / SPB - TEPS));
    // Szenen
    var sIds = {};
    song.scenes = song.scenes.filter(isObj);
    song.scenes.forEach(function (sc, i) {
      if (typeof sc.id !== 'string' || !sc.id || sIds[sc.id]) sc.id = freshFrom(used, 's');
      sIds[sc.id] = 1;
      sc.name = str(sc.name, 'Szene ' + (i + 1));
      sc.slots = cleanSlots(song, sc.slots);
      var b = num(sc.bars, 0);
      sc.bars = b > 0 ? b : defaultBars(song, sc.slots);
    });
    return song;
  }

  // ---------- validate ----------
  function validate(song) {
    var E = [];
    function err(m) { E.push(m); }
    if (!isObj(song)) return ['Song ist kein Objekt'];
    if (song.version !== 2) err('version ist nicht 2');
    if (!(Number.isInteger(song.lengthBars) && song.lengthBars >= 1)) err('lengthBars ungültig: ' + song.lengthBars);
    var LS = lengthSteps(song);
    if (typeof song.swing !== 'number' || !(song.swing >= 0 && song.swing <= 0.5)) err('swing außerhalb 0..0.5');
    function timeList(name, list, check) {
      if (!Array.isArray(list) || !list.length) { if (name !== 'markers') err(name + ' fehlt oder leer'); else if (!Array.isArray(list)) err('markers ist kein Array'); return; }
      if (name !== 'markers' && !(isObj(list[0]) && list[0].t === 0)) err(name + '[0].t muss 0 sein');
      for (var i = 0; i < list.length; i++) {
        var p = list[i];
        if (!isObj(p) || !(typeof p.t === 'number' && p.t >= 0 && isFinite(p.t))) { err(name + '[' + i + '].t ungültig'); continue; }
        if (i > 0 && isObj(list[i - 1]) && name !== 'markers' && !(p.t > list[i - 1].t)) err(name + ' nicht streng aufsteigend bei ' + i);
        if (i > 0 && isObj(list[i - 1]) && name === 'markers' && p.t < list[i - 1].t) err('markers nicht sortiert bei ' + i);
        check(p, i);
      }
    }
    timeList('tempo', song.tempo, function (p, i) {
      if (!(typeof p.bpm === 'number' && p.bpm >= BPM_MIN && p.bpm <= BPM_MAX)) err('tempo[' + i + '].bpm außerhalb ' + BPM_MIN + '..' + BPM_MAX);
    });
    timeList('keys', song.keys, function (p, i) {
      if (!(Number.isInteger(p.root) && p.root >= 0 && p.root <= 127)) err('keys[' + i + '].root ungültig');
      if (typeof p.scale !== 'string' || (IG.Music && IG.Music.SCALES && !IG.Music.SCALES[p.scale])) err('keys[' + i + '].scale unbekannt: ' + p.scale);
    });
    timeList('markers', song.markers, function (p, i) {
      if (typeof p.label !== 'string') err('markers[' + i + '].label fehlt');
      if (MARKER_KINDS.indexOf(p.kind) < 0) err('markers[' + i + '].kind ungültig: ' + p.kind);
    });
    function lanes(where, owner, isMaster) {
      if (!Array.isArray(owner.automation)) { err(where + ': automation ist kein Array'); return; }
      var seen = {};
      owner.automation.forEach(function (l, i) {
        var w = where + ' Lane ' + i;
        if (!isObj(l) || typeof l.target !== 'string') { err(w + ': ungültig'); return; }
        if (seen[l.target]) err(w + ': doppeltes target ' + l.target);
        seen[l.target] = 1;
        var okT = isMaster ? (MASTER_TARGETS.indexOf(l.target) >= 0 || (l.target !== 'automation' && typeof owner[l.target] === 'number'))
                           : /^(volume|pan|send\.[A-Za-z0-9_-]+|param:.+|fx:\d+:.+)$/.test(l.target);
        if (!okT) err(w + ': target unbekannt: ' + l.target);
        if (!Array.isArray(l.points)) { err(w + ': points fehlt'); return; }
        l.points.forEach(function (p, j) {
          if (!isObj(p) || !(typeof p.t === 'number' && p.t >= 0 && isFinite(p.t))) { err(w + ' Punkt ' + j + ': t ungültig'); return; }
          if (!(typeof p.v === 'number' && p.v >= 0 && p.v <= 1)) err(w + ' Punkt ' + j + ': v außerhalb 0..1');
          if (p.curve != null && CURVES.indexOf(p.curve) < 0) err(w + ' Punkt ' + j + ': curve ungültig');
          if (j > 0 && isObj(l.points[j - 1]) && !(p.t > l.points[j - 1].t)) err(w + ': Punkte nicht streng aufsteigend bei ' + j);
        });
      });
    }
    if (!isObj(song.master)) err('master fehlt'); else lanes('master', song.master, true);
    // Pool
    if (!isObj(song.pool)) { err('pool fehlt'); song = Object.assign({}, song, { pool: {} }); }
    Object.keys(song.pool).forEach(function (k) {
      var p = song.pool[k], w = 'pool ' + k;
      if (!isObj(p)) { err(w + ': kein Objekt'); return; }
      if (!(typeof p.len === 'number' && p.len >= MIN_LEN - TEPS && isFinite(p.len))) err(w + ': len ungültig');
      if (KINDS.indexOf(p.kind) < 0) err(w + ': kind ungültig');
      if (!Array.isArray(p.notes)) { err(w + ': notes fehlt'); return; }
      p.notes.forEach(function (n, j) {
        var wn = w + ' Note ' + j;
        if (!isObj(n)) { err(wn + ': kein Objekt'); return; }
        if (!(typeof n.t === 'number' && n.t >= 0 && n.t < p.len)) err(wn + ': t außerhalb 0..len');
        if (!(typeof n.len === 'number' && n.len > 0 && isFinite(n.len))) err(wn + ': len ungültig');
        if (!(typeof n.note === 'number' && isFinite(n.note))) err(wn + ': note ungültig');
        else if (p.kind === 'drums' && !(Number.isInteger(n.note) && n.note >= 0 && n.note <= 5)) err(wn + ': Drum-Note nicht 0..5');
        if (!(typeof n.vel === 'number' && n.vel >= 0 && n.vel <= 1)) err(wn + ': vel außerhalb 0..1');
        if (n.art != null && typeof n.art !== 'string') err(wn + ': art kein String');
        if (j > 0 && isObj(p.notes[j - 1]) && n.t < p.notes[j - 1].t) err(w + ': Noten nicht sortiert bei ' + j);
      });
    });
    // Gruppen
    var gIds = {};
    if (!Array.isArray(song.groups)) err('groups fehlt');
    (Array.isArray(song.groups) ? song.groups : []).forEach(function (gr, i) {
      if (!isObj(gr) || typeof gr.id !== 'string') { err('groups[' + i + '] ungültig'); return; }
      if (gIds[gr.id]) err('doppelte Gruppen-id ' + gr.id);
      gIds[gr.id] = gr;
      if (!(typeof gr.volume === 'number' && gr.volume >= 0 && gr.volume <= 2)) err('Gruppe ' + gr.id + ': volume ungültig');
      if (!(typeof gr.pan === 'number' && gr.pan >= -1 && gr.pan <= 1)) err('Gruppe ' + gr.id + ': pan ungültig');
      lanes('Gruppe ' + gr.id, gr, false);
    });
    Object.keys(gIds).forEach(function (id) {
      var seen = {}, o = id;
      while (o !== 'master') {
        if (seen[o]) { err('Gruppe ' + id + ': Zyklus im Routing'); break; }
        seen[o] = 1;
        var gr = gIds[o];
        if (!gr) { err('Gruppe ' + id + ': Ausgang unbekannt ' + o); break; }
        o = gr.out;
      }
    });
    // Spuren + Clips
    var tIds = {}, cIds = {};
    if (!Array.isArray(song.tracks)) { err('tracks fehlt'); return E; }
    song.tracks.forEach(function (tr, i) {
      if (!isObj(tr) || typeof tr.id !== 'string' || !tr.id) { err('tracks[' + i + '] ohne id'); return; }
      var w = 'Spur ' + tr.id;
      if (tIds[tr.id]) err('doppelte Spur-id ' + tr.id);
      tIds[tr.id] = tr;
      if (ROLES.indexOf(tr.role) < 0) err(w + ': role ungültig: ' + tr.role);
      if (KINDS.indexOf(tr.kind) < 0) err(w + ': kind ungültig: ' + tr.kind);
      if (typeof tr.name !== 'string') err(w + ': name fehlt');
      if (!(typeof tr.volume === 'number' && tr.volume >= 0 && tr.volume <= 2)) err(w + ': volume ungültig');
      if (!(typeof tr.pan === 'number' && tr.pan >= -1 && tr.pan <= 1)) err(w + ': pan ungültig');
      if (typeof tr.mute !== 'boolean' || typeof tr.solo !== 'boolean') err(w + ': mute/solo kein Boolean');
      if (!isObj(tr.sends)) err(w + ': sends fehlt');
      else Object.keys(tr.sends).forEach(function (k) { var v = tr.sends[k]; if (!(typeof v === 'number' && v >= 0 && v <= 1)) err(w + ': send ' + k + ' ungültig'); });
      if (tr.out !== 'master' && !gIds[tr.out]) err(w + ': out unbekannt: ' + tr.out);
      if (!Array.isArray(tr.fx)) err(w + ': fx kein Array');
      if (!Array.isArray(tr.clips)) { err(w + ': clips fehlt'); return; }
      var prevEnd = -Infinity, prevStart = -Infinity;
      tr.clips.forEach(function (c, j) {
        if (!isObj(c)) { err(w + ' clips[' + j + '] ungültig'); return; }
        var wc = w + ' Clip ' + c.id;
        if (typeof c.id !== 'string' || !c.id) err(w + ' clips[' + j + '] ohne id');
        else if (cIds[c.id]) err('doppelte Clip-id ' + c.id); else cIds[c.id] = 1;
        var p = song.pool[c.pool];
        if (!p) err(wc + ': Pool-Eintrag fehlt: ' + c.pool);
        else if (isObj(p) && p.kind !== tr.kind) err(wc + ': Pool-kind ' + p.kind + ' passt nicht zu Spur-kind ' + tr.kind);
        if (!(typeof c.start === 'number' && c.start >= 0 && isFinite(c.start))) err(wc + ': start ungültig');
        if (!(typeof c.len === 'number' && c.len >= MIN_LEN - TEPS && isFinite(c.len))) err(wc + ': len ungültig');
        if (isObj(p) && !(typeof c.offset === 'number' && c.offset >= 0 && c.offset < p.len)) err(wc + ': offset außerhalb 0..Pool-len');
        if (c.start < prevStart) err(w + ': Clips nicht nach start sortiert bei ' + j);
        if (c.start < prevEnd - TEPS) err(w + ': Clips überlappen bei ' + c.id);
        if (c.start + c.len > LS + TEPS) err(wc + ': endet hinter Songende');
        prevEnd = Math.max(prevEnd, c.start + c.len); prevStart = c.start;
      });
      lanes(w, tr, false);
    });
    // Szenen
    var sIds = {};
    if (!Array.isArray(song.scenes)) err('scenes fehlt');
    (Array.isArray(song.scenes) ? song.scenes : []).forEach(function (sc, i) {
      if (!isObj(sc) || typeof sc.id !== 'string') { err('scenes[' + i + '] ungültig'); return; }
      if (sIds[sc.id]) err('doppelte Szenen-id ' + sc.id);
      sIds[sc.id] = 1;
      if (!(typeof sc.bars === 'number' && sc.bars > 0)) err('Szene ' + sc.id + ': bars ungültig');
      if (!isObj(sc.slots)) { err('Szene ' + sc.id + ': slots fehlt'); return; }
      Object.keys(sc.slots).forEach(function (k) {
        var tr = tIds[k], p = song.pool[sc.slots[k]];
        if (!tr) err('Szene ' + sc.id + ': Spur unbekannt ' + k);
        if (!p) err('Szene ' + sc.id + ': Pool-Eintrag fehlt ' + sc.slots[k]);
        else if (tr && p.kind !== tr.kind) err('Szene ' + sc.id + ': kind passt nicht bei ' + k);
      });
    });
    return E;
  }

  IG.Song = {
    STEPS_PER_BAR: SPB, MIN_LEN: MIN_LEN, ROLES: ROLES, KINDS: KINDS, MARKER_KINDS: MARKER_KINDS, CURVES: CURVES,
    MASTER_TARGETS: MASTER_TARGETS, DRUM_ROWS: DRUM_ROWS, COLORS: COLORS,
    uid: uid, create: create, migrate: migrate, normalize: normalize, validate: validate, clone: clone,
    lengthSteps: lengthSteps, duration: duration, bpmAt: bpmAt, stepToSec: stepToSec, secToStep: secToStep,
    keyAt: keyAt, markerAt: markerAt,
    track: track, findClip: findClip, clipAt: clipAt, eventsBetween: eventsBetween, poolEventsBetween: poolEventsBetween,
    lane: lane, autoValue: autoValue, setPoint: setPoint, removePoint: removePoint, removeLane: removeLane,
    addTrack: addTrack, removeTrack: removeTrack, moveTrack: moveTrack, duplicateTrack: duplicateTrack,
    addGroup: addGroup, removeGroup: removeGroup, addPool: addPool, gcPool: gcPool,
    addClip: addClip, moveClip: moveClip, resizeClip: resizeClip, splitClip: splitClip, duplicateClip: duplicateClip,
    unlinkClip: unlinkClip, removeClip: removeClip, setLength: setLength,
    addScene: addScene, removeScene: removeScene, sceneFromRange: sceneFromRange, sceneToArrangement: sceneToArrangement
  };
})();
