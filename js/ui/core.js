window.IG = window.IG || {};
/* IRONGRID UI v2 – Kern: Zustand, Ansichten-Registry, Undo/Redo, Autosave, Engine/Transport, Canvas-/Menü-/Dialog-Helfer */
(function () {
  "use strict";
  const IG = window.IG;
  const UI = (IG.UI = IG.UI || {});
  const $ = (UI.$ = (id) => document.getElementById(id));
  const esc = (UI.esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])));
  const clamp = (UI.clamp = (v, a, b) => Math.max(a, Math.min(b, v)));
  UI.clone = (o) => (o == null ? o : JSON.parse(JSON.stringify(o)));
  UI.SPB = () => (IG.Song && IG.Song.STEPS_PER_BAR) || 16;
  UI.ROLE_DE = { drums: "Drums", perc: "Percussion", bass: "Bass", riff: "Riff", lead: "Lead", pad: "Pad", vox: "Stimme", fx: "FX" };
  UI.DRUM_ROWS = ["kick", "snare", "hat", "ohat", "tom", "perc"];
  UI.DRUM_DE = ["Kick", "Snare", "Hi-Hat", "Open-Hat", "Tom", "Perc"];
  UI.SCALE_DE = { minor: "Moll", phrygian: "Phrygisch", dorian: "Dorisch", harmonicMinor: "Harm. Moll", minorPent: "Moll-Pent.", blues: "Blues", locrian: "Lokrisch", major: "Dur" };

  /* ---------- Zustand ---------- */
  const S = (UI.S = {
    song: null, eng: null, ctx: null,
    selTrack: null, selClips: new Set(), edit: null,   // edit = { trackId, poolId, clipId }
    cursor: 0, loop: { on: false, start: 0, end: 64 }, pos: null,
    view: "arrange", dock: "piano", dockOpen: true, dockH: 300, mview: "arrange",
    snap: 4, pxPerStep: 6, trackH: 56, scrollX: 0, scrollY: 0, autoOpen: {}, focus: "arrange",
    playing: false, mode: null, metronome: false, rec: false, dirty: false,
    readyDone: true, readyErr: false, pendingPlay: null, mobile: false
  });
  UI.song = () => S.song;
  UI.eng = () => S.eng;
  UI.track = (id) => (S.song && IG.Song ? IG.Song.track(S.song, id) : null);
  UI.selTrack = () => UI.track(S.selTrack);

  /* ---------- Statuszeile / Fehler ---------- */
  let stT = 0;
  UI.status = function (msg, kind) {
    const el = $("status");
    if (!el) return;
    el.textContent = msg;
    el.className = "st-msg" + (kind ? " " + kind : "");
    el.title = msg;
    clearTimeout(stT);
    if (kind !== "err") stT = setTimeout(() => { el.textContent = ""; el.className = "st-msg"; }, 7000);
  };
  UI.fail = function (e) { console.error(e); UI.status("Fehler: " + (e && e.message ? e.message : e), "err"); };
  UI.guard = (fn) => function () { try { return fn.apply(this, arguments); } catch (e) { UI.fail(e); } };
  window.addEventListener("error", (ev) => UI.status("Fehler: " + (ev.message || "unbekannt"), "err"));
  window.addEventListener("unhandledrejection", (ev) => UI.fail(ev.reason || "Promise abgelehnt"));

  /* ---------- Ereignisse ---------- */
  const bus = {};
  UI.on = (n, fn) => (bus[n] = bus[n] || []).push(fn);
  UI.emit = (n, a) => (bus[n] || []).forEach((fn) => { try { fn(a); } catch (e) { UI.fail(e); } });

  /* ---------- Ansichten: gebündeltes Neuzeichnen per rAF ---------- */
  const views = (UI.views = {});
  const inv = new Set();
  let invRaf = 0;
  UI.view = (name, def) => (views[name] = def);
  UI.invalidate = function () {
    const names = arguments.length ? [...arguments] : Object.keys(views);
    names.forEach((n) => n && inv.add(n));
    if (!invRaf) { invRaf = requestAnimationFrame(flush); invTo = setTimeout(flush, 150); }   // Timer als Rückfall, falls rAF ruht
  };
  let invTo = 0;
  function flush() {
    if (!invRaf) return;
    cancelAnimationFrame(invRaf); clearTimeout(invTo);
    invRaf = 0;
    const list = [...inv];
    inv.clear();
    if (!S.song) return;
    list.forEach((n) => {
      const v = views[n];
      if (!v || !v.render) return;
      if (v.visible && !v.visible()) { v.stale = true; return; }
      v.stale = false;
      try { v.render(); } catch (e) { UI.fail(e); }
    });
  }
  UI.renderIfStale = (n) => { const v = views[n]; if (v && v.stale) UI.invalidate(n); };

  /* ---------- Undo / Redo (Snapshot-Stapel) + Autosave ---------- */
  const H = { undo: [], redo: [], key: null, t: 0, max: 80 };
  function snap() { return IG.Song && IG.Song.clone ? IG.Song.clone(S.song) : UI.clone(S.song); }
  function pushUndo(label, key) {
    const now = performance.now();
    if (key && key === H.key && (now - H.t < 1200 || key.indexOf("take:") === 0)) { H.t = now; return; }   // Folgeänderungen (Ziehen, Aufnahme-Take) zusammenfassen
    H.undo.push({ label, snap: snap() });
    if (H.undo.length > H.max) H.undo.shift();
    H.redo.length = 0;
    H.key = key || null; H.t = now;
  }
  // Jede Bearbeitung läuft hierüber: Snapshot, Änderung (über IG.Song.*), Neuzeichnen, Autosave, Mix
  UI.edit = function (label, fn, o) {
    o = o || {};
    if (!S.song) return;
    pushUndo(label, o.key);
    let r;
    try { r = fn(S.song); } catch (e) { UI.fail(e); }
    UI.changed(o.views, o.mix !== false);
    return r;
  };
  UI.changed = function (vs, mix) {
    S.dirty = true;
    scheduleAutosave();
    if (mix !== false) UI.applyMix();
    if (Array.isArray(vs)) { if (vs.length) UI.invalidate.apply(null, vs); } else UI.invalidate();   // [] = nichts neu zeichnen
    syncUndoBtns();
  };
  function restoreInto(content) {
    const s = S.song;
    Object.keys(s).forEach((k) => delete s[k]);
    Object.assign(s, content);
    if (S.eng) { try { S.eng.setSong(s); } catch (e) { UI.fail(e); } }
    UI.validateSelection();
    UI.emit("song");
    UI.changed(null, true);
  }
  UI.undo = function () {
    const e = H.undo.pop();
    if (!e) return UI.status("Nichts rückgängig zu machen");
    H.redo.push({ label: e.label, snap: snap() });
    H.key = null;
    restoreInto(e.snap);
    UI.status("Rückgängig: " + e.label);
  };
  UI.redo = function () {
    const e = H.redo.pop();
    if (!e) return UI.status("Nichts wiederherzustellen");
    H.undo.push({ label: e.label, snap: snap() });
    H.key = null;
    restoreInto(e.snap);
    UI.status("Wiederhergestellt: " + e.label);
  };
  function syncUndoBtns() {
    const u = $("btnUndo"), r = $("btnRedo");
    if (u) { u.disabled = !H.undo.length; u.title = H.undo.length ? "Rückgängig: " + H.undo[H.undo.length - 1].label + " (Strg+Z)" : "Rückgängig (Strg+Z)"; }
    if (r) { r.disabled = !H.redo.length; r.title = H.redo.length ? "Wiederholen: " + H.redo[H.redo.length - 1].label + " (Strg+Y)" : "Wiederholen (Strg+Y)"; }
  }
  UI.syncUndoBtns = syncUndoBtns;
  // Ganzen Song ersetzen (Generieren/Laden) – rückgängig machbar, Objekt-Identität bleibt
  UI.setSong = function (song, label) {
    if (IG.Song && IG.Song.normalize) IG.Song.normalize(song);
    if (S.song) {
      pushUndo(label || "Song ersetzen");
      H.key = null;
      if (S.eng && S.eng.isPlaying) UI.stop(true);
      S.selClips.clear(); S.edit = null; S.cursor = 0;
      restoreInto(song);
    } else {
      S.song = song;
      if (S.eng) S.eng.setSong(song);
      UI.validateSelection();
      UI.emit("song");
      UI.invalidate();
    }
    S.dirty = false;
    syncUndoBtns();
  };
  UI.validateSelection = function () {
    const s = S.song;
    if (!s) return;
    if (!UI.track(S.selTrack)) S.selTrack = s.tracks[0] ? s.tracks[0].id : null;
    [...S.selClips].forEach((id) => { if (!IG.Song.findClip(s, id)) S.selClips.delete(id); });
    if (S.edit && (!s.pool[S.edit.poolId] || !UI.track(S.edit.trackId))) S.edit = null;
    if (S.edit && S.edit.clipId && !IG.Song.findClip(s, S.edit.clipId)) S.edit.clipId = null;
  };

  const AS_KEY = "irongrid.autosave";
  let asT = 0, asWarned = false;
  function scheduleAutosave() { clearTimeout(asT); asT = setTimeout(UI.autosaveNow, 1500); }
  UI.autosaveNow = function () {
    if (!S.song) return;
    try { localStorage.setItem(AS_KEY, JSON.stringify({ v: 2, t: Date.now(), song: S.song })); }
    catch (e) { if (!asWarned) { asWarned = true; UI.status("Autosave nicht möglich (Browser-Speicher voll oder gesperrt).", "warn"); } }
  };
  UI.loadAutosave = function () {
    try { const o = JSON.parse(localStorage.getItem(AS_KEY) || "null"); return o && o.song ? o : null; } catch (e) { return null; }
  };
  window.addEventListener("pagehide", () => { if (S.dirty) UI.autosaveNow(); });

  /* ---------- Engine / Transport ---------- */
  let mixRaf = 0;
  UI.applyMix = function () {
    if (mixRaf || !S.eng || typeof S.eng.applyMix !== "function") return;
    mixRaf = requestAnimationFrame(() => { mixRaf = 0; try { S.eng.applyMix(); } catch (e) { UI.fail(e); } });
  };
  UI.ensureEngine = function () {
    if (S.eng) { if (S.ctx && S.ctx.state === "suspended") S.ctx.resume(); return S.eng; }
    if (!(IG.Engine && typeof IG.Engine.create === "function")) throw new Error("Audio-Engine (IG.Engine) nicht geladen.");
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) throw new Error("Dieser Browser unterstützt die Web Audio API nicht.");
    S.ctx = new AC();
    S.eng = IG.Engine.create(S.ctx);
    S.eng.setSong(S.song);
    S.eng.metronome = S.metronome;
    S.eng.onPos = (p) => { S.lastPos = p; };
    S.eng.onEnd = onEnd;
    UI.checkPm();
    if (typeof S.eng.ready === "function") {
      S.readyDone = false;
      UI.status("Lade Klangmodelle …", "warn");
      Promise.resolve().then(() => S.eng.ready())
        .catch((e) => { S.readyErr = true; UI.fail(e); })
        .then(() => {
          S.readyDone = true;
          const p = S.pendingPlay; S.pendingPlay = null;
          if (!S.readyErr) UI.status("Klangmodelle bereit");
          if (p) { try { UI.play(p); } catch (e) { UI.fail(e); } }
        });
    }
    startTick();
    UI.emit("engine");
    return S.eng;
  };
  UI.checkPm = function () {
    const el = $("pmHint");
    if (!el) return;
    if (!IG.PM) { el.hidden = true; return; }
    let ok = location.protocol !== "file:";
    if (S.ctx && typeof IG.PM.supported === "function") { try { ok = !!IG.PM.supported(S.ctx); } catch (e) { ok = false; } }
    el.hidden = ok;
  };
  UI.pmLimited = () => { const el = $("pmHint"); return !!(el && !el.hidden); };
  // opts: { mode:"song"|"scene"|"clip", from, scene, track, pool }
  UI.play = function (opts) {
    const eng = UI.ensureEngine();
    const o = Object.assign({ mode: "song", from: S.cursor }, opts || {});
    if (!S.readyDone) { S.pendingPlay = o; UI.status("Lade Klangmodelle …", "warn"); return; }
    if (eng.isPlaying) eng.stop();
    if (o.mode === "song") {
      if (S.loop.on && S.loop.end > S.loop.start) {
        o.loop = { start: S.loop.start, end: S.loop.end };
        if (o.from < S.loop.start || o.from >= S.loop.end) o.from = S.loop.start;
      }
    }
    eng.play(o);
    S.playing = true; S.mode = o.mode; S.playOpts = o;
    UI.emit("transport");
  };
  UI.stop = function (silent) {
    if (S.eng && (S.eng.isPlaying || S.playing)) { try { S.eng.stop(); } catch (e) { UI.fail(e); } }
    else if (!silent) S.cursor = S.loop.on ? S.loop.start : 0;            // zweites Stop: zurück zum Anfang
    S.playing = false; S.mode = null; S.pos = null;
    UI.emit("transport"); UI.emit("pos", null);
  };
  UI.toggle = () => (S.playing ? UI.stop() : UI.play());
  UI.seek = function (t) {
    S.cursor = Math.max(0, t);
    if (S.playing && S.eng && S.mode === "song") {
      if (typeof S.eng.seek === "function") S.eng.seek(S.cursor); else UI.play({ mode: "song", from: S.cursor });
    }
    UI.emit("pos", S.pos);
    UI.emit("cursor");
  };
  UI.setLoop = function (on, start, end) {
    if (start !== undefined) { S.loop.start = Math.max(0, Math.min(start, end)); S.loop.end = Math.max(start, end); }
    S.loop.on = !!on && S.loop.end > S.loop.start;
    if (S.playing && S.mode === "song") UI.play({ mode: "song", from: S.pos && S.pos.t != null ? S.pos.t : S.cursor });
    UI.emit("transport");
    UI.invalidate("arrange");
  };
  UI.setMetronome = function (on) { S.metronome = !!on; if (S.eng) S.eng.metronome = S.metronome; UI.emit("transport"); };
  function onEnd() { S.playing = false; S.mode = null; S.pos = null; UI.emit("transport"); UI.emit("pos", null); }

  // Ein rAF-Takt für Abspielmarke + Pegel (Pegel ~30 Hz)
  let tickOn = false, lastLv = 0;
  function startTick() { if (!tickOn) { tickOn = true; requestAnimationFrame(tick); } }
  function tick(ts) {
    const e = S.eng;
    if (e) {
      if (S.playing) {
        let p = null;
        try { p = typeof e.getPosition === "function" ? e.getPosition() : S.lastPos; } catch (x) { p = S.lastPos; }
        if (p) {
          S.pos = p;
          if (p.playing === false && !e.isPlaying) onEnd(); else UI.emit("pos", p);
        }
      }
      if (ts - lastLv > 33 && typeof e.getLevels === "function") {
        lastLv = ts;
        let lv = null;
        try { lv = e.getLevels(); } catch (x) { /* */ }
        if (lv) UI.emit("levels", lv);
      }
    }
    requestAnimationFrame(tick);
  }

  /* ---------- Zeit / Format ---------- */
  UI.fmtBar = function (t) {
    t = Math.max(0, t || 0);
    const spb = UI.SPB();
    return Math.floor(t / spb) + 1 + "." + (Math.floor((t % spb) / 4) + 1) + "." + (Math.floor(t % 4) + 1);
  };
  UI.fmtSec = function (sec) {
    sec = Math.max(0, sec || 0);
    const m = Math.floor(sec / 60), s = sec - m * 60;
    return m + ":" + (s < 10 ? "0" : "") + s.toFixed(1);
  };
  UI.stepToSec = (t) => (IG.Song && IG.Song.stepToSec ? IG.Song.stepToSec(S.song, t) : (t * 60) / 120 / 4);
  UI.noteName = (m) => (IG.Music && IG.Music.noteName ? IG.Music.noteName(m) : String(m));
  UI.keyLabel = function (k) {
    if (!k) return "–";
    return UI.noteName(k.root).replace(/-?\d+$/, "") + " " + (UI.SCALE_DE[k.scale] || k.scale);
  };
  UI.inScale = function (m, k) {
    const sc = k && IG.Music && IG.Music.SCALES && IG.Music.SCALES[k.scale];
    if (!sc) return true;
    return sc.includes((((m - k.root) % 12) + 12) % 12);
  };
  UI.trackColor = (tr) => (tr && tr.color) || "#7f8a99";
  UI.isDrum = (tr) => !!tr && tr.kind === "drums";
  UI.poolUsers = function (poolId) {
    let n = 0;
    (S.song.tracks || []).forEach((t) => (t.clips || []).forEach((c) => { if (c.pool === poolId) n++; }));
    return n;
  };
  UI.poolName = function (pid) {
    const p = S.song.pool[pid];
    if (p && p.name) return p.name;
    for (const t of S.song.tracks || []) for (const c of t.clips || []) if (c.pool === pid && c.name) return c.name;
    return "Clip " + String(pid).replace(/^\D+/, "");
  };
  UI.download = function (blob, name) {
    if (IG.Wav && typeof IG.Wav.download === "function") return IG.Wav.download(blob, name);
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob); a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 3000);
  };
  UI.fileBase = () => ((S.song && S.song.title) || "irongrid").replace(/[^\wäöüÄÖÜß\- ]+/g, "").trim().replace(/\s+/g, "_") || "irongrid";

  /* ---------- Canvas ---------- */
  UI.fitCanvas = function (cv) {
    const w = cv.clientWidth, h = cv.clientHeight, d = window.devicePixelRatio || 1;
    const W = Math.max(1, Math.round(w * d)), Hh = Math.max(1, Math.round(h * d));
    if (cv.width !== W || cv.height !== Hh) { cv.width = W; cv.height = Hh; }
    const c = cv.getContext("2d");
    c.setTransform(d, 0, 0, d, 0, 0);
    return { c, w, h };
  };
  const colCache = {};
  UI.col = function (name) {
    if (!colCache[name]) colCache[name] = getComputedStyle(document.documentElement).getPropertyValue("--" + name).trim() || "#888";
    return colCache[name];
  };
  UI.alpha = function (hex, a) {
    const m = /^#?([0-9a-f]{6})$/i.exec(hex || "");
    if (!m) return hex;
    const n = parseInt(m[1], 16);
    return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
  };
  UI.roundRect = function (c, x, y, w, h, r) {
    r = Math.min(r, w / 2, h / 2);
    c.beginPath();
    c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r);
    c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath();
  };

  /* ---------- Icons (eigene, schlichte SVG) ---------- */
  const P = {
    play: '<path d="M7 4.5v15l12-7.5z" fill="currentColor"/>',
    stop: '<rect x="6" y="6" width="12" height="12" rx="1.5" fill="currentColor"/>',
    home: '<path d="M6 5v14M19 5l-9 7 9 7z" fill="currentColor" stroke="currentColor" stroke-width="2"/>',
    loop: '<path d="M4 12a6 6 0 0 1 6-6h8m-3-3 3 3-3 3M20 12a6 6 0 0 1-6 6H6m3 3-3-3 3-3" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>',
    rec: '<circle cx="12" cy="12" r="6.5" fill="currentColor"/>',
    metro: '<path d="M9 3h6l4 18H5zM12 17l5-11" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/>',
    undo: '<path d="M9 7 4 12l5 5M4 12h10a6 6 0 0 1 0 12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" transform="translate(0 -3)"/>',
    redo: '<path d="m15 7 5 5-5 5M20 12H10a6 6 0 0 0 0 12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" transform="translate(0 -3)"/>',
    spark: '<path d="M12 3v5M12 16v5M3 12h5M16 12h5M6 6l3 3M15 15l3 3M18 6l-3 3M9 15l-3 3" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>',
    open: '<path d="M3 7h6l2 2h10v10H3z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/>',
    save: '<path d="M5 4h11l3 3v13H5zM8 4v5h7V4M8 20v-6h8v6" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/>',
    export: '<path d="M12 3v12m-5-5 5 5 5-5M4 19h16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>',
    share: '<path d="M10 14a4 4 0 0 0 6 0l3-3a4 4 0 0 0-6-6l-1 1M14 10a4 4 0 0 0-6 0l-3 3a4 4 0 0 0 6 6l1-1" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>',
    help: '<circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="2"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.7.3-1 .9-1 1.7M12 17h.01" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>',
    plus: '<path d="M12 5v14M5 12h14" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>',
    close: '<path d="M6 6l12 12M18 6 6 18" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>',
    dice: '<rect x="4" y="4" width="16" height="16" rx="3" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="9" cy="9" r="1.4" fill="currentColor"/><circle cx="15" cy="15" r="1.4" fill="currentColor"/><circle cx="15" cy="9" r="1.4" fill="currentColor"/><circle cx="9" cy="15" r="1.4" fill="currentColor"/>',
    menu: '<path d="M4 7h16M4 12h16M4 17h16" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>',
    arrange: '<path d="M3 6h8M13 6h8M3 12h12M3 18h5M10 18h11" stroke="currentColor" stroke-width="3" stroke-linecap="round"/>',
    scenes: '<path d="M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z" fill="none" stroke="currentColor" stroke-width="2"/>',
    piano: '<path d="M3 5h18v14H3zM8 5v8M13 5v8M18 5v8M8 13v6M13 13v6" fill="none" stroke="currentColor" stroke-width="2"/>',
    mixer: '<path d="M6 4v16M12 4v16M18 4v16" stroke="currentColor" stroke-width="2"/><rect x="4" y="13" width="4" height="3" fill="currentColor"/><rect x="10" y="7" width="4" height="3" fill="currentColor"/><rect x="16" y="11" width="4" height="3" fill="currentColor"/>',
    device: '<rect x="3" y="5" width="18" height="14" rx="2" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="9" cy="12" r="2.5" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="16" cy="12" r="2.5" fill="none" stroke="currentColor" stroke-width="2"/>',
    auto: '<path d="M3 17l5-6 4 3 4-7 5 5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>',
    live: '<path d="M4 19V9M9 19V5M14 19v-7M19 19V8" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"/>',
    chevron: '<path d="m6 9 6 6 6-6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>',
    link: '<path d="M9 15l6-6M10 6l1-1a4 4 0 0 1 6 6l-1 1M14 18l-1 1a4 4 0 0 1-6-6l1-1" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>',
    trash: '<path d="M5 7h14M9 7V4h6v3M7 7l1 13h8l1-13" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/>',
    copy: '<rect x="8" y="8" width="12" height="12" rx="2" fill="none" stroke="currentColor" stroke-width="2"/><path d="M16 8V4H4v12h4" fill="none" stroke="currentColor" stroke-width="2"/>',
    zin: '<circle cx="11" cy="11" r="6" fill="none" stroke="currentColor" stroke-width="2"/><path d="M11 8v6M8 11h6M16 16l4 4" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>',
    zout: '<circle cx="11" cy="11" r="6" fill="none" stroke="currentColor" stroke-width="2"/><path d="M8 11h6M16 16l4 4" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>',
    midi: '<circle cx="12" cy="12" r="8" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="8" cy="12" r="1.2" fill="currentColor"/><circle cx="16" cy="12" r="1.2" fill="currentColor"/><circle cx="12" cy="8" r="1.2" fill="currentColor"/><circle cx="9.5" cy="9" r="1.2" fill="currentColor"/><circle cx="14.5" cy="9" r="1.2" fill="currentColor"/>'
  };
  UI.ico = (n, cls) => `<svg class="ico${cls ? " " + cls : ""}" viewBox="0 0 24 24" aria-hidden="true" focusable="false">${P[n] || ""}</svg>`;
  // data-ico="name" in HTML durch SVG ersetzen
  UI.fillIcons = (root) => (root || document).querySelectorAll("[data-ico]").forEach((el) => {
    if (!el.querySelector("svg.ico")) el.insertAdjacentHTML("afterbegin", UI.ico(el.dataset.ico));
  });

  /* ---------- Kontextmenü ---------- */
  let menuEl = null, menuItems = null;
  UI.menu = function (x, y, items) {
    UI.closeMenu();
    menuEl = $("ctxMenu");
    menuItems = items.filter(Boolean);
    menuEl.innerHTML = menuItems.map((it, i) => it.sep ? '<div class="mi-sep" role="separator"></div>'
      : `<button class="mi" role="menuitem" data-i="${i}"${it.disabled ? " disabled" : ""}>${it.icon ? UI.ico(it.icon) : '<span class="ico"></span>'}<span>${esc(it.label)}</span>${it.key ? `<kbd>${esc(it.key)}</kbd>` : ""}</button>`).join("");
    menuEl.hidden = false;
    const r = menuEl.getBoundingClientRect();
    menuEl.style.left = clamp(x, 4, window.innerWidth - r.width - 4) + "px";
    menuEl.style.top = clamp(y, 4, window.innerHeight - r.height - 4) + "px";
    const first = menuEl.querySelector(".mi:not([disabled])");
    if (first) first.focus({ preventScroll: true });
  };
  UI.closeMenu = function () { if (menuEl) { menuEl.hidden = true; menuEl.innerHTML = ""; menuItems = null; } };
  document.addEventListener("pointerdown", (e) => { if (menuEl && !menuEl.hidden && !menuEl.contains(e.target)) UI.closeMenu(); }, true);
  document.addEventListener("click", (e) => {
    const b = e.target.closest && e.target.closest("#ctxMenu .mi");
    if (!b || !menuItems) return;
    const it = menuItems[+b.dataset.i];
    UI.closeMenu();
    if (it && it.act) UI.guard(it.act)();
  });
  document.addEventListener("keydown", (e) => {
    if (!menuEl || menuEl.hidden) return;
    const items = [...menuEl.querySelectorAll(".mi:not([disabled])")];
    const i = items.indexOf(document.activeElement);
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); UI.closeMenu(); }
    else if (e.key === "ArrowDown") { e.preventDefault(); (items[i + 1] || items[0]).focus(); }
    else if (e.key === "ArrowUp") { e.preventDefault(); (items[i - 1] || items[items.length - 1]).focus(); }
  }, true);
  // Tippen-Halten (Touch) -> Kontextmenü
  UI.longPress = function (el, cb) {
    let t = 0, sx = 0, sy = 0;
    el.addEventListener("pointerdown", (e) => {
      if (e.pointerType !== "touch") return;
      sx = e.clientX; sy = e.clientY;
      clearTimeout(t);
      t = setTimeout(() => { t = 0; cb(e); }, 520);
    });
    const cancel = (e) => { if (t && (!e.clientX || Math.hypot(e.clientX - sx, e.clientY - sy) > 10)) { clearTimeout(t); t = 0; } };
    el.addEventListener("pointermove", cancel);
    el.addEventListener("pointerup", () => { clearTimeout(t); t = 0; });
    el.addEventListener("pointercancel", () => { clearTimeout(t); t = 0; });
  };

  /* ---------- Dialoge ---------- */
  let modalStack = [];
  UI.modal = function (title, bodyHtml, buttons, o) {
    o = o || {};
    const root = $("modalRoot");
    const wrap = document.createElement("div");
    wrap.className = "modal-wrap";
    wrap.innerHTML = `<div class="modal${o.wide ? " wide" : ""}" role="dialog" aria-modal="true" aria-label="${esc(title)}">` +
      `<div class="modal-h"><h2>${esc(title)}</h2><button class="ib" data-close title="Schließen (Esc)">${UI.ico("close")}</button></div>` +
      `<div class="modal-b">${bodyHtml}</div>` +
      `<div class="modal-f">${(buttons || []).map((b, i) => `<button class="btn${b.primary ? " primary" : ""}${b.danger ? " danger" : ""}" data-b="${i}">${esc(b.label)}</button>`).join("")}</div></div>`;
    root.appendChild(wrap);
    const prev = document.activeElement;
    const close = () => { wrap.remove(); modalStack = modalStack.filter((m) => m !== api); if (prev && prev.focus && document.contains(prev)) prev.focus(); if (o.onClose) o.onClose(); };
    const api = { el: wrap, close };
    modalStack.push(api);
    wrap.addEventListener("click", UI.guard((e) => {
      if (e.target === wrap || e.target.closest("[data-close]")) return close();
      const b = e.target.closest("[data-b]");
      if (!b) return;
      const def = buttons[+b.dataset.b];
      if (!def.act || def.act(wrap) !== false) close();
    }));
    const f = wrap.querySelector(o.focus || "input,select,.btn.primary,.btn");
    if (f) setTimeout(() => f.focus(), 0);
    return api;
  };
  UI.closeModal = () => { const m = modalStack[modalStack.length - 1]; if (m) { m.close(); return true; } return false; };
  UI.hasModal = () => modalStack.length > 0;
  UI.ask = function (title, label, value) {
    return new Promise((res) => {
      let done = false;
      const m = UI.modal(title, `<label class="fld">${esc(label)}<input type="text" id="askIn" value="${esc(value || "")}" maxlength="60"></label>`,
        [{ label: "Abbrechen" }, { label: "OK", primary: true, act: (w) => { done = true; res(w.querySelector("#askIn").value.trim()); } }],
        { onClose: () => { if (!done) res(null); } });
      m.el.querySelector("#askIn").addEventListener("keydown", (e) => { if (e.key === "Enter") { done = true; res(e.target.value.trim()); m.close(); } });
    });
  };
  UI.confirm = function (title, text, okLabel) {
    return new Promise((res) => {
      let done = false;
      UI.modal(title, `<p>${esc(text)}</p>`, [{ label: "Abbrechen" }, { label: okLabel || "OK", primary: true, act: () => { done = true; res(true); } }],
        { onClose: () => { if (!done) res(false); } });
    });
  };

  UI.typing = function (t) {
    if (!t || !t.tagName) return false;
    const tag = t.tagName;
    return t.isContentEditable || tag === "TEXTAREA" || tag === "SELECT" || (tag === "INPUT" && !/^(range|checkbox|radio|button|color)$/i.test(t.type));
  };
})();
