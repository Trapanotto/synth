window.IG = window.IG || {};
/* IRONGRID UI v2 – App-Shell: Kopfleiste, Ansichten/Dock, Mobil-Tabs, Tastenkürzel, Generator-Dialog, Datei/Export/Teilen, Start */
(function () {
  "use strict";
  const IG = window.IG, UI = IG.UI, S = UI.S, $ = UI.$, esc = UI.esc, clamp = UI.clamp;
  const Song = () => IG.Song;
  const PREFS = "irongrid.uiprefs";
  const SNAPS = [["0", "Aus"], ["16", "1 Takt"], ["8", "1/2"], ["4", "1/4"], ["2", "1/8"], ["1", "1/16"]];

  /* ---------- Einstellungen der Oberfläche ---------- */
  function loadPrefs() {
    try {
      const p = JSON.parse(localStorage.getItem(PREFS) || "{}");
      ["dockH", "dock", "dockOpen", "view", "snap", "pxPerStep", "trackH", "metronome"].forEach((k) => { if (p[k] !== undefined) S[k] = p[k]; });
    } catch (e) { /* ohne Speicher */ }
  }
  let prefT = 0;
  function savePrefs() {
    clearTimeout(prefT);
    prefT = setTimeout(() => { try { localStorage.setItem(PREFS, JSON.stringify({ dockH: S.dockH, dock: S.dock, dockOpen: S.dockOpen, view: S.view, snap: S.snap, pxPerStep: S.pxPerStep, trackH: S.trackH, metronome: S.metronome })); } catch (e) { /* */ } }, 500);
  }

  /* ---------- Ansichten / Dock ---------- */
  UI.dockVisible = (name) => S.dock === name && (S.mobile ? S.mview === name : S.dockOpen);
  UI.showView = function (v) {
    S.view = v;
    if (S.mobile) S.mview = v;
    applyLayout();
  };
  UI.showDock = function (name) {
    S.dock = name; S.dockOpen = true;
    if (S.mobile) S.mview = name;
    applyLayout();
  };
  function applyLayout() {
    const mainVisible = !S.mobile || S.mview === "arrange" || S.mview === "scenes";
    $("arrangeView").hidden = S.view !== "arrange";
    $("scenesView").hidden = S.view !== "scenes";
    document.querySelectorAll(".view-seg [data-view]").forEach((b) => { const on = b.dataset.view === S.view; b.classList.toggle("on", on); b.setAttribute("aria-selected", on); });
    document.querySelectorAll(".dock-tabs [data-dock]").forEach((b) => { const on = b.dataset.dock === S.dock; b.classList.toggle("on", on); b.setAttribute("aria-selected", on); });
    document.querySelectorAll(".dock-body .pane").forEach((p) => { p.hidden = p.dataset.pane !== S.dock; });
    document.querySelectorAll("#mobNav [data-m]").forEach((b) => b.classList.toggle("on", b.dataset.m === S.mview));
    const app = $("app");
    app.classList.toggle("dock-closed", !S.dockOpen && !S.mobile);
    app.classList.toggle("m-main", S.mobile && mainVisible);
    app.classList.toggle("m-dock", S.mobile && !mainVisible);
    if (!S.mobile) $("dock").style.height = (S.dockOpen ? clampDock(S.dockH) : 34) + "px";
    else $("dock").style.height = "";
    $("btnDock").setAttribute("aria-label", S.dockOpen ? "Bereich einklappen" : "Bereich ausklappen");
    $("btnDock").classList.toggle("flip", !S.dockOpen);
    $("dockCtx").textContent = "";
    UI.invalidate();
    savePrefs();
  }
  const clampDock = (h) => clamp(h, 140, Math.max(160, window.innerHeight - 220));
  function initResizer() {
    const r = $("dockResizer");
    let d = null;
    r.addEventListener("pointerdown", (e) => { e.preventDefault(); r.setPointerCapture(e.pointerId); d = { y: e.clientY, h: S.dockOpen ? S.dockH : 34, pid: e.pointerId }; document.body.classList.add("resizing"); });
    r.addEventListener("pointermove", (e) => {
      if (!d || e.pointerId !== d.pid) return;
      const h = d.h + (d.y - e.clientY);
      if (h < 90) { if (S.dockOpen) { S.dockOpen = false; applyLayout(); } return; }
      S.dockOpen = true; S.dockH = clampDock(h);
      $("dock").style.height = S.dockH + "px";
      $("app").classList.remove("dock-closed");
      UI.invalidate();
    });
    r.addEventListener("pointerup", () => { d = null; document.body.classList.remove("resizing"); savePrefs(); applyLayout(); });
    r.addEventListener("dblclick", () => { S.dockOpen = !S.dockOpen; applyLayout(); });
  }

  /* ---------- Kopfleiste: Anzeigen ---------- */
  function showPos() {
    const t = S.playing && S.pos && S.pos.t != null && S.mode !== "clip" ? S.pos.t : S.cursor;
    $("posBar").textContent = UI.fmtBar(t);
    $("posTime").textContent = UI.fmtSec(UI.stepToSec(t));
    if (!S.song) return;
    const bpm = Song().bpmAt ? Song().bpmAt(S.song, t) : 120;
    const tb = $("tempoBtn");
    const txt = (+bpm).toFixed(1);
    if (tb.textContent !== txt) tb.textContent = txt;
    const kl = UI.keyLabel(Song().keyAt ? Song().keyAt(S.song, t) : null);
    if ($("keyBtn").textContent !== kl) $("keyBtn").textContent = kl;
  }
  UI.on("pos", showPos);
  UI.on("cursor", showPos);
  UI.on("transport", () => {
    $("btnPlay").classList.toggle("on", S.playing);
    $("btnPlay").setAttribute("aria-label", S.playing ? "Abspielen läuft" : "Abspielen");
    [["btnLoop", S.loop.on], ["btnMetro", S.metronome], ["btnRec", S.rec]].forEach(([id, on]) => { $(id).classList.toggle("on", on); $(id).setAttribute("aria-pressed", on); });
    $("app").classList.toggle("is-rec", S.rec);
    showPos();
    UI.invalidate("arrange", "piano");
  });
  const mm = [];
  UI.on("levels", (lv) => {
    if (!mm.length) $("masterMeter").querySelectorAll(".mm-bar").forEach((b) => mm.push({ i: b.querySelector("i"), b: b.querySelector("b"), pk: 0, pt: 0 }));
    const m = lv.master || {}, now = performance.now();
    const toP = (a) => (a <= 0.001 ? 0 : clamp(1 + (20 * Math.log10(a)) / 60, 0, 1));
    [m.rms, m.peak].forEach((v, k) => {
      const x = mm[k]; if (!x) return;
      v = v || 0;
      x.i.style.transform = `scaleX(${toP(v)})`;
      if (v >= x.pk || now - x.pt > 1500) { x.pk = v; x.pt = now; }
      x.b.style.left = toP(x.pk) * 100 + "%";
      x.b.classList.toggle("clip", x.pk >= 1);
    });
  });
  function showTitle() { $("songTitle").textContent = S.song ? S.song.title || "Ohne Titel" : "–"; document.title = (S.song && S.song.title ? S.song.title + " – " : "") + "IRONGRID"; }
  UI.on("song", () => { showTitle(); showPos(); });

  /* ---------- Tempo / Tonart ---------- */
  UI.editTempo = function (t) {
    const s = S.song;
    s.tempo = s.tempo && s.tempo.length ? s.tempo : [{ t: 0, bpm: 120 }];
    const at = t == null ? S.cursor : t;
    let pt = t == null ? s.tempo.filter((p) => p.t <= at).pop() || s.tempo[0] : s.tempo.find((p) => Math.abs(p.t - at) < 0.01);
    const isNew = !pt;
    const cur = pt ? pt.bpm : Song().bpmAt(s, at);
    UI.modal(isNew ? "Tempowechsel bei Takt " + UI.fmtBar(at) : "Tempo ab Takt " + UI.fmtBar(pt.t),
      `<label class="fld">BPM<input type="number" id="tpBpm" min="30" max="300" step="0.1" value="${(+cur).toFixed(1)}"></label>` +
      `<label class="chk"><input type="checkbox" id="tpRamp"${pt && pt.ramp ? " checked" : ""}${pt && !pt.t ? " disabled" : ""}> Stufenlos vom vorigen Tempo hierher (Rampe)</label>`,
      [pt && pt.t > 0 ? { label: "Entfernen", danger: true, act: () => UI.edit("Tempowechsel entfernen", () => { s.tempo.splice(s.tempo.indexOf(pt), 1); }) } : null,
        { label: "Abbrechen" },
        { label: "Übernehmen", primary: true, act: (w) => {
          const bpm = clamp(parseFloat(w.querySelector("#tpBpm").value) || cur, 30, 300), ramp = w.querySelector("#tpRamp").checked;
          UI.edit("Tempo", () => {
            if (isNew) { s.tempo.push({ t: at, bpm, ramp: ramp || undefined }); s.tempo.sort((a, b) => a.t - b.t); }
            else { pt.bpm = bpm; if (pt.t > 0) { if (ramp) pt.ramp = true; else delete pt.ramp; } }
          });
          showPos();
        } }].filter(Boolean));
  };
  UI.editKey = function (t) {
    const s = S.song;
    s.keys = s.keys && s.keys.length ? s.keys : [{ t: 0, root: 38, scale: "minor" }];
    const at = t == null ? S.cursor : t;
    let kp = t == null ? s.keys.filter((k) => k.t <= at).pop() || s.keys[0] : s.keys.find((k) => Math.abs(k.t - at) < 0.01);
    const isNew = !kp;
    const cur = kp || Song().keyAt(s, at);
    const names = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "H"];
    const pc = ((cur.root % 12) + 12) % 12;
    const scales = Object.keys((IG.Music && IG.Music.SCALES) || { minor: 1 });
    UI.modal(isNew ? "Tonartwechsel bei Takt " + UI.fmtBar(at) : "Tonart ab Takt " + UI.fmtBar(kp.t),
      `<div class="row2"><label class="fld">Grundton<select id="kRoot">${names.map((n, i) => `<option value="${i}"${i === pc ? " selected" : ""}>${n}</option>`).join("")}</select></label>` +
      `<label class="fld">Skala<select id="kScale">${scales.map((k) => `<option value="${esc(k)}"${k === cur.scale ? " selected" : ""}>${esc(UI.SCALE_DE[k] || k)}</option>`).join("")}</select></label></div>` +
      `<p class="hint">Bestehende Noten werden nicht transponiert; der Generator und „Skala einrasten“ richten sich nach der Tonart.</p>`,
      [kp && kp.t > 0 ? { label: "Entfernen", danger: true, act: () => UI.edit("Tonartwechsel entfernen", () => { s.keys.splice(s.keys.indexOf(kp), 1); }) } : null,
        { label: "Abbrechen" },
        { label: "Übernehmen", primary: true, act: (w) => {
          const root = 36 + (+w.querySelector("#kRoot").value), scale = w.querySelector("#kScale").value;
          UI.edit("Tonart", () => {
            if (isNew) { s.keys.push({ t: at, root, scale }); s.keys.sort((a, b) => a.t - b.t); }
            else { kp.root = root; kp.scale = scale; }
          });
          showPos();
        } }].filter(Boolean));
  };

  /* ---------- Generator-Dialog ---------- */
  function readHash() {
    const h = location.hash.replace(/^#/, "");
    if (!h) return null;
    const q = new URLSearchParams(h);
    if (!q.has("seed")) return null;
    const p = { seed: q.get("seed"), style: q.get("style") || "random" };
    if (+q.get("bpm")) p.bpm = +q.get("bpm");
    p.intensity = q.has("int") ? clamp(+q.get("int") / 100, 0, 1) : 0.6;
    p.darkness = q.has("dark") ? clamp(+q.get("dark") / 100, 0, 1) : 0.6;
    p.acoustic = q.has("ac") ? clamp(+q.get("ac") / 100, 0, 1) : 0.35;
    return p;
  }
  function writeHash(p) {
    const q = new URLSearchParams();
    q.set("seed", p.seed); q.set("style", p.style);
    if (p.bpm) q.set("bpm", p.bpm);
    q.set("int", Math.round(p.intensity * 100)); q.set("dark", Math.round(p.darkness * 100)); q.set("ac", Math.round(p.acoustic * 100));
    S.genHash = q.toString();
    try { history.replaceState(null, "", "#" + S.genHash); } catch (e) { location.hash = S.genHash; }
  }
  function clearHash() { S.genHash = ""; try { history.replaceState(null, "", location.pathname + location.search); } catch (e) { /* */ } }
  const randSeed = () => (IG.Generator && IG.Generator.randomSeed ? IG.Generator.randomSeed() : Math.random().toString(36).slice(2, 8));
  function generate(p, label) {
    if (!(IG.Generator && typeof IG.Generator.generate === "function")) throw new Error("Generator (IG.Generator) nicht geladen.");
    let song = IG.Generator.generate(p);
    if (!song.version || song.version < 2) song = Song().migrate(song);
    // Der bisherige Song merkt sich seinen eigenen Link, bevor er in den Undo-Verlauf wandert
    if (S.song) { S.song.gen = S.song.gen || {}; if (S.song.gen.hash == null) S.song.gen.hash = S.genHash || ""; }
    UI.setSong(song, label || "Neuer Song");
    writeHash(p);
    if (S.song) { S.song.gen = S.song.gen || {}; S.song.gen.hash = S.genHash; }   // Link gehört zum Song (bleibt über Undo/Autosave richtig)
    UI.status("Song erzeugt: " + song.title + " · Seed " + p.seed);
  }
  // Stil-Auswahl, nach STYLES[k].group gruppiert (ohne group: flache Liste)
  function styleOptions(st, sel) {
    const opt = (k) => `<option value="${esc(k)}"${k === sel ? " selected" : ""}>${esc(st[k].label || k)}</option>`;
    const groups = {}, order = [];
    Object.keys(st).forEach((k) => { const g = st[k].group || ""; if (!groups[g]) { groups[g] = []; order.push(g); } groups[g].push(k); });
    return order.map((g) => (g ? `<optgroup label="${esc(g)}">${groups[g].map(opt).join("")}</optgroup>` : groups[g].map(opt).join(""))).join("");
  }
  UI.newSongDialog = function () {
    const st = (IG.Generator && IG.Generator.STYLES) || {};
    const last = S.lastGen || { seed: randSeed(), style: "random", intensity: 0.6, darkness: 0.6, acoustic: 0.35 };
    const sl = (id, label, v) => `<label class="fld">${label} <output id="${id}O">${Math.round(v * 100)}</output><input type="range" id="${id}" min="0" max="100" value="${Math.round(v * 100)}"></label>`;
    const m = UI.modal("Neuer Song",
      `<div class="row2"><label class="fld">Stil<select id="gStyle"><option value="random">Zufall (alle Stile)</option>${styleOptions(st, last.style)}</select></label>` +
      `<label class="fld">Seed<span class="inline"><input type="text" id="gSeed" value="${esc(randSeed())}" maxlength="24" spellcheck="false" autocomplete="off"><button class="ib" id="gDice" title="Zufälliger Seed" aria-label="Zufälliger Seed">${UI.ico("dice")}</button></span></label></div>` +
      `<label class="fld">Tempo <output id="gBpmO">${last.bpm ? last.bpm : "Auto"}</output><span class="inline"><input type="range" id="gBpm" min="60" max="180" value="${last.bpm || 120}"><label class="chk"><input type="checkbox" id="gAuto"${last.bpm ? "" : " checked"}> Auto (Stil)</label></span></label>` +
      sl("gInt", "Intensität", last.intensity) + sl("gDark", "Düsternis", last.darkness) + sl("gAc", "Akustik", last.acoustic) +
      (S.dirty ? `<p class="warnbox">Der aktuelle Song wurde bearbeitet. Er wird ersetzt – mit „Rückgängig“ (Strg+Z) kommst du zurück; zur Sicherheit vorher speichern.</p>` : ""),
      [{ label: "Abbrechen" }, { label: "Erzeugen", primary: true, act: (w) => {
        const p = { seed: w.querySelector("#gSeed").value.trim() || randSeed(), style: w.querySelector("#gStyle").value,
          intensity: w.querySelector("#gInt").value / 100, darkness: w.querySelector("#gDark").value / 100, acoustic: w.querySelector("#gAc").value / 100 };
        if (!w.querySelector("#gAuto").checked) p.bpm = +w.querySelector("#gBpm").value;
        S.lastGen = p;
        try { generate(p, "Neuer Song"); } catch (e) { UI.fail(e); return false; }
      } }], { focus: ".btn.primary" });
    const w = m.el;
    w.addEventListener("input", (e) => {
      const t = e.target;
      if (t.type === "range") { const o = w.querySelector("#" + t.id + "O"); if (o) o.textContent = t.id === "gBpm" ? t.value : t.value; }
      if (t.id === "gBpm") w.querySelector("#gAuto").checked = false;
      if (t.id === "gAuto" || t.id === "gBpm") w.querySelector("#gBpmO").textContent = w.querySelector("#gAuto").checked ? "Auto" : w.querySelector("#gBpm").value;
    });
    w.querySelector("#gDice").addEventListener("click", () => { w.querySelector("#gSeed").value = randSeed(); });
  };

  /* ---------- Datei / Export / Teilen ---------- */
  function saveProject() {
    UI.download(new Blob([JSON.stringify(S.song)], { type: "application/json" }), UI.fileBase() + ".irongrid.json");
    S.dirty = false;
    UI.status("Projekt gespeichert: " + UI.fileBase() + ".irongrid.json");
  }
  function loadProject(file) {
    if (!file) return;
    const rd = new FileReader();
    rd.onerror = () => UI.fail(new Error("Datei konnte nicht gelesen werden."));
    rd.onload = UI.guard(() => {
      let o;
      try { o = JSON.parse(rd.result); } catch (e) { throw new Error("Keine gültige JSON-Datei."); }
      const song = Song().migrate(o);
      UI.setSong(song, "Projekt laden");
      clearHash();
      const errs = Song().validate ? Song().validate(song) : [];
      UI.status("Projekt geladen: " + (song.title || file.name) + (errs.length ? " · " + errs.length + " Hinweis(e): " + errs[0] : ""), errs.length ? "warn" : "");
    });
    rd.readAsText(file);
  }
  async function exportWav() {
    if (S.exporting) return;
    if (!(IG.Engine && typeof IG.Engine.renderOffline === "function")) throw new Error("IG.Engine.renderOffline nicht verfügbar.");
    if (!(IG.Wav && typeof IG.Wav.encode === "function")) throw new Error("WAV-Encoder (IG.Wav) nicht geladen.");
    S.exporting = true;
    const btn = $("btnExport"), pw = $("progWrap"), bar = $("progBar");
    btn.disabled = true; pw.hidden = false; bar.style.width = "0%";
    UI.status("WAV wird gerendert …", "warn");
    try {
      const buf = await IG.Engine.renderOffline(S.song, (p) => {
        p = +p || 0; if (p > 1) p /= 100;
        bar.style.width = Math.round(clamp(p, 0, 1) * 100) + "%";
        $("status").textContent = "WAV wird gerendert … " + Math.round(clamp(p, 0, 1) * 100) + " %";
      });
      bar.style.width = "100%";
      UI.download(IG.Wav.encode(buf), UI.fileBase() + ".wav");
      UI.status("WAV exportiert: " + UI.fileBase() + ".wav (" + UI.fmtSec(buf.duration) + ")");
    } catch (e) { UI.fail(e); }
    finally { S.exporting = false; btn.disabled = false; setTimeout(() => { pw.hidden = true; }, 1200); }
  }
  function share() {
    const g = S.song && S.song.gen;
    const gh = g && g.hash != null ? g.hash : (S.genHash || "");   // ältere Autosaves kennen gen.hash noch nicht
    if (!gh) return UI.status("Dieser Song stammt nicht direkt aus dem Generator – zum Teilen bitte als Projekt speichern.", "warn");
    S.genHash = gh;
    try { history.replaceState(null, "", "#" + gh); } catch (e) { /* */ }
    const url = location.origin + location.pathname + location.search + "#" + gh;
    const msg = "Link kopiert (Seed + Parameter; eigene Bearbeitungen nur über „Projekt speichern“).";
    if (navigator.share && S.mobile) { navigator.share({ title: S.song.title, url }).catch(() => {}); return; }
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(url).then(() => UI.status(msg), () => UI.status("Link: " + url, "warn"));
    else UI.status("Link: " + url, "warn");
  }
  function help() {
    const rows = [["Leertaste", "Abspielen / Stopp"], ["Pos1", "Cursor an den Anfang"], ["L", "Loop an/aus"], ["K", "Metronom"], ["R", "Aufnahme"],
      ["Strg+Z / Strg+Y", "Rückgängig / Wiederholen"], ["Strg+S / Strg+O", "Projekt speichern / laden"], ["Strg+N", "Neuer Song (Generator)"],
      ["Strg+C / V / D", "Kopieren / Einfügen / Duplizieren"], ["Entf", "Auswahl löschen"], ["Strg+E", "Clip am Cursor teilen"], ["Strg+A", "Alles auswählen"],
      ["Doppelklick", "Clip öffnen bzw. neuen Clip anlegen"], ["Alt+Ziehen", "Kopie ziehen"], ["Shift+Ziehen", "ohne Raster"],
      ["Strg+Mausrad / Pinch", "Zoom horizontal"], ["Alt+Mausrad", "Spurhöhe / Notenhöhe"], ["Shift+Mausrad", "horizontal scrollen"],
      ["↑ / ↓ (Piano-Roll)", "Transponieren (Shift: Oktave)"], ["← / →", "Verschieben um Raster"], ["Q", "Quantisieren"],
      ["Rechtsklick / Tippen-Halten", "Kontextmenü"], ["Esc", "Dialog/Menü schließen, Auswahl aufheben"], ["Y/Z X C V … (Live-Tab)", "Instrument spielen"]];
    UI.modal("Tastenkürzel", `<table class="keys">${rows.map((r) => `<tr><td><kbd>${esc(r[0])}</kbd></td><td>${esc(r[1])}</td></tr>`).join("")}</table>`, [{ label: "Schließen", primary: true }], { wide: true });
  }

  /* ---------- Tastatur ---------- */
  function onKey(e) {
    if (UI.hasModal()) { if (e.key === "Escape") { e.preventDefault(); UI.closeModal(); } return; }
    if (UI.typing(e.target)) { if (e.key === "Escape") e.target.blur(); return; }
    const k = e.key, mod = e.ctrlKey || e.metaKey;
    if (mod && k.toLowerCase() === "z") { e.preventDefault(); return e.shiftKey ? UI.redo() : UI.undo(); }
    if (mod && k.toLowerCase() === "y") { e.preventDefault(); return UI.redo(); }
    if (mod && k.toLowerCase() === "s") { e.preventDefault(); return saveProject(); }
    if (mod && k.toLowerCase() === "o") { e.preventDefault(); return $("fileProject").click(); }
    if (mod && k.toLowerCase() === "n") { e.preventDefault(); return UI.newSongDialog(); }
    if (k === " " || e.code === "Space") {
      if (e.target.closest && e.target.closest(".knob,.fader")) return;
      e.preventDefault();
      if (e.target.tagName === "BUTTON") e.target.blur();
      return UI.toggle();
    }
    if (UI.dockVisible("live") && UI.liveKeyDown && UI.liveKeyDown(e)) { e.preventDefault(); return; }
    if (e.target.closest && e.target.closest("#paneDevice .knob, #paneMixer .fader")) return;
    if (S.focus === "piano" && UI.dockVisible("piano") && UI.pianoKey && UI.pianoKey(e)) { e.preventDefault(); return; }
    if (S.focus === "arrange" && S.view === "arrange" && UI.arrangeKey && UI.arrangeKey(e)) { e.preventDefault(); return; }
    if (mod || e.altKey) return;
    if (k === "Home") { e.preventDefault(); UI.seek(S.loop.on ? S.loop.start : 0); UI.scrollToTime(0); }
    else if (k === "l" || k === "L") UI.setLoop(!S.loop.on);
    else if (k === "k" || k === "K") { UI.setMetronome(!S.metronome); savePrefs(); }
    else if (k === "r" || k === "R") UI.setRec(!S.rec);
    else if (k === "?") help();
    else if (k === "+" || k === "=") UI.zoomX(1.25);
    else if (k === "-") UI.zoomX(0.8);
  }

  /* ---------- Bindungen ---------- */
  function bind() {
    const g = UI.guard, on = (id, ev, fn) => $(id).addEventListener(ev, g(fn));
    on("btnNew", "click", UI.newSongDialog);
    on("btnOpen", "click", () => $("fileProject").click());
    on("fileProject", "change", (e) => { loadProject(e.target.files[0]); e.target.value = ""; });
    on("btnSave", "click", saveProject);
    on("btnExport", "click", () => { exportWav(); });
    on("btnShare", "click", share);
    on("btnUndo", "click", UI.undo);
    on("btnRedo", "click", UI.redo);
    on("btnHelp", "click", help);
    on("btnHome", "click", () => { UI.seek(S.loop.on ? S.loop.start : 0); UI.scrollToTime(0); });
    on("btnPlay", "click", () => { if (S.playing) UI.stop(true); else UI.play(); });
    on("btnStop", "click", () => UI.stop());
    on("btnLoop", "click", () => {
      if (!(S.loop.end > S.loop.start)) { const spb = UI.SPB(); S.loop.start = Math.floor(S.cursor / spb) * spb; S.loop.end = S.loop.start + spb * 4; }
      UI.setLoop(!S.loop.on);
    });
    on("btnRec", "click", () => UI.setRec(!S.rec));
    on("btnMetro", "click", () => { UI.setMetronome(!S.metronome); savePrefs(); });
    on("tempoBtn", "click", () => UI.editTempo(null));
    on("keyBtn", "click", () => UI.editKey(null));
    document.querySelector(".view-seg").addEventListener("click", g((e) => { const b = e.target.closest("[data-view]"); if (b) UI.showView(b.dataset.view); }));
    document.querySelector(".dock-tabs").addEventListener("click", g((e) => {
      const b = e.target.closest("[data-dock]");
      if (b) { if (b.dataset.dock === S.dock && S.dockOpen) { S.dockOpen = false; applyLayout(); } else UI.showDock(b.dataset.dock); }
    }));
    on("btnDock", "click", () => { S.dockOpen = !S.dockOpen; applyLayout(); });
    $("mobNav").addEventListener("click", g((e) => {
      const b = e.target.closest("[data-m]"); if (!b) return;
      const m = b.dataset.m;
      if (m === "arrange" || m === "scenes") UI.showView(m); else UI.showDock(m);
    }));
    const snap = $("selSnap");
    snap.innerHTML = SNAPS.map((s) => `<option value="${s[0]}">Raster ${s[1]}</option>`).join("");
    snap.value = String(S.snap);
    on("selSnap", "change", (e) => { S.snap = +e.target.value; savePrefs(); UI.invalidate("arrange"); });
    on("btnZoomIn", "click", () => UI.zoomX(1.3));
    on("btnZoomOut", "click", () => UI.zoomX(1 / 1.3));
    document.addEventListener("keydown", g(onKey));
    // Fokusbereich merken (für Tastenkürzel)
    $("mainArea").addEventListener("pointerdown", () => { S.focus = S.view === "arrange" ? "arrange" : "scenes"; }, true);
    $("panePiano").addEventListener("pointerdown", () => { S.focus = "piano"; }, true);
    ["paneMixer", "paneDevice", "paneAuto", "paneLive"].forEach((id) => $(id).addEventListener("pointerdown", () => { S.focus = id; }, true));
    const mq = window.matchMedia("(max-width: 700px)");
    const setMobile = () => {
      const was = S.mobile;
      S.mobile = mq.matches;
      $("app").classList.toggle("mobile", S.mobile);
      if (S.mobile && !was) { S.mview = S.view; if (S.pxPerStep > 6) S.pxPerStep = 4; }
      applyLayout();
    };
    if (mq.addEventListener) mq.addEventListener("change", setMobile); else mq.addListener(setMobile);
    setMobile();
    window.addEventListener("resize", () => { if (!S.mobile && S.dockOpen) $("dock").style.height = clampDock(S.dockH) + "px"; UI.invalidate(); });
    window.addEventListener("beforeunload", (e) => { if (S.dirty) UI.autosaveNow(); });
  }

  /* ---------- Start ---------- */
  UI.boot = function () {
    UI.fillIcons();
    if (!(IG.Song && typeof IG.Song.migrate === "function")) {
      UI.status("Datenmodul IG.Song (js/song.js) fehlt – die Oberfläche kann nicht starten.", "err");
      return;
    }
    if (!UI.booted) {
      loadPrefs();
      UI.initArrange(); UI.initScenes(); UI.initMixer();
      bind();
      UI.booted = true;
    }
    const missing = ["Music", "Wav", "FX", "PM", "Devices", "Engine", "Generator"].filter((m) => !IG[m]);
    const hp = readHash(), as = UI.loadAutosave();
    try {
      if (hp && as && as.hash === location.hash.replace(/^#/, "")) { UI.setSong(Song().migrate(as.song)); S.genHash = as.hash; UI.status("Letzte Sitzung wiederhergestellt (Autosave)."); }
      else if (hp && IG.Generator) { S.lastGen = hp; generate(hp); }
      else if (as) { UI.setSong(Song().migrate(as.song)); S.genHash = as.hash || ""; if (S.genHash) { try { history.replaceState(null, "", "#" + S.genHash); } catch (e) { /* */ } } UI.status("Letzte Sitzung wiederhergestellt (Autosave)."); }
      else if (IG.Generator) { const p = { seed: randSeed(), style: "random", intensity: 0.6, darkness: 0.6, acoustic: 0.35 }; S.lastGen = p; generate(p); }
      else UI.setSong(Song().create({ title: "Neues Projekt" }));
    } catch (e) {
      UI.fail(e);
      if (!S.song) UI.setSong(Song().create({ title: "Neues Projekt" }));
    }
    S.dirty = false;
    UI.syncUndoBtns();
    showTitle(); showPos(); applyLayout();
    UI.emit("transport");
    if (missing.length) UI.status("Module fehlen: " + missing.map((m) => "IG." + m).join(", ") + " – Funktionen eingeschränkt.", "err");
    UI.checkPm();
  };
  // Autosave merkt sich den Generator-Link, damit ein Neuladen die Bearbeitungen nicht verwirft
  const origSave = UI.autosaveNow;
  UI.autosaveNow = function () {
    if (!S.song) return;
    try { localStorage.setItem("irongrid.autosave", JSON.stringify({ v: 2, t: Date.now(), hash: S.genHash || "", song: S.song })); }
    catch (e) { origSave(); }
  };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", UI.boot); else UI.boot();
})();
