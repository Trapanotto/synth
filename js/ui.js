window.IG = window.IG || {};
/* IRONGRID – Oberfläche: Generator-Leiste, Transport, Arrangement, Pattern-Editor, Mixer, Export */
(function () {
  "use strict";
  const IG = window.IG;
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  const TRACK_IDS = ["drums", "bass", "riff", "lead", "pad", "vox"];
  const TRACK_NAMES = { drums: "Drums", bass: "Bass", riff: "Riff", lead: "Lead", pad: "Pad", vox: "Vox" };
  const DEF_DRUM_ROWS = ["kick", "snare", "hat", "ohat", "tom", "perc"];
  const DRUM_LABELS = { kick: "Kick", snare: "Snare", hat: "Hi-Hat", ohat: "Open-Hat", tom: "Tom", perc: "Perc" };
  const RANGES = { bass: [28, 55], riff: [40, 67], lead: [60, 88], pad: [48, 76] };
  const DEF_LEN = { bass: 1, riff: 1, lead: 1, pad: 8, vox: 4 };
  const SCALE_DE = { minor: "Moll", phrygian: "Phrygisch", dorian: "Dorisch", harmonicMinor: "Harm. Moll", minorPent: "Moll-Pentatonik", blues: "Blues", locrian: "Lokrisch" };
  // Spielweisen (Ausbaustufe 3): [art, Bezeichnung, Kürzel im Raster]
  const ARTS = [["norm", "Normal", ""], ["legato", "Legato", "L"], ["stacc", "Staccato", "St"], ["pizz", "Pizzicato", "Pz"], ["trem", "Tremolo", "Tr"],
    ["mute", "Gedämpft", "M"], ["harm", "Flageolett", "H"], ["slide", "Slide", "Sl"], ["accent", "Akzent", "A"]];
  const ART_K = Object.fromEntries(ARTS.map((a) => [a[0], a[2]]));
  const PCOL = ["#ffb000", "#47ff7e", "#4fc3d8", "#ff6a3c", "#b48cff", "#d8d84a", "#ff7ab8", "#7a9cff"];

  // Zentraler UI-Zustand
  const S = {
    song: null, eng: null, ctx: null, vis: null,
    pat: "A", track: "drums", section: 0,
    lastLen: Object.assign({}, DEF_LEN),
    rows: [], rowIdx: new Map(), cells: [], ph: null, notesEl: null,
    drag: null, playSec: -1, playMode: null, lastHash: "", exporting: false,
    art: {}, readyDone: true, readyErr: false, pendingPlay: null
  };

  /* ---------- Statuszeile / Fehlerbehandlung ---------- */
  function status(msg, kind) {
    const el = $("status");
    if (!el) return;
    el.textContent = msg;
    el.className = "status" + (kind ? " " + kind : "");
  }
  function fail(e) {
    console.error(e);
    status("FEHLER: " + (e && e.message ? e.message : e), "err");
  }
  // Event-Handler absichern: Fehler landen in der Statuszeile
  const guard = (fn) => function () { try { return fn.apply(this, arguments); } catch (e) { fail(e); } };
  window.addEventListener("error", (ev) => status("FEHLER: " + (ev.message || "Unbekannter Fehler"), "err"));
  window.addEventListener("unhandledrejection", (ev) => fail(ev.reason || "Promise abgelehnt"));

  const has = (mod, fn) => !!(IG[mod] && (!fn || typeof IG[mod][fn] === "function"));
  const steps = () => (S.song && S.song.steps) || 32;
  const drumRows = () => (has("Engine") && Array.isArray(IG.Engine.DRUM_ROWS) ? IG.Engine.DRUM_ROWS : DEF_DRUM_ROWS);
  const noteName = (m) => (has("Music", "noteName") ? IG.Music.noteName(m) : String(m));
  const curPattern = () => S.song.patterns[S.pat];
  const patIds = () => Object.keys(S.song.patterns);
  const patColor = (id) => PCOL[Math.max(0, patIds().indexOf(id)) % PCOL.length];
  const randSeed = () => (has("Generator", "randomSeed") ? IG.Generator.randomSeed() : Math.random().toString(36).slice(2, 8));
  function fmtTime(sec) { sec = Math.max(0, Math.round(sec)); return Math.floor(sec / 60) + ":" + String(sec % 60).padStart(2, "0"); }

  /* ---------- Song-Normalisierung (für JSON-Import & defensiv) ---------- */
  function emptyDrums(n) { const d = {}; drumRows().forEach((r) => (d[r] = new Array(n).fill(0))); return d; }
  function emptyPattern(n) { return { drums: emptyDrums(n), bass: [], riff: [], lead: [], pad: [], vox: [] }; }
  function normalize(s) {
    if (!s || typeof s !== "object") throw new Error("Ungültige Song-Daten");
    s.steps = s.steps || 32;
    const n = s.steps;
    s.title = s.title || "Unbenannt";
    s.bpm = +s.bpm || 120;
    s.swing = +s.swing || 0;
    s.root = Number.isFinite(+s.root) ? +s.root : 38;
    s.scale = s.scale || "minor";
    s.master = Object.assign({ drive: 0.3, reverb: 0.25 }, s.master || {});
    const defInst = { drums: "industrial", bass: "synthbass", riff: "guitar", lead: "sawlead", pad: "choir", vox: "robot" };
    const old = Array.isArray(s.tracks) ? s.tracks : [];
    s.tracks = TRACK_IDS.map((id) => Object.assign({ id, name: TRACK_NAMES[id], instrument: defInst[id], volume: 0.7, mute: false, solo: false }, old.find((t) => t && t.id === id) || {}));
    if (!s.patterns || typeof s.patterns !== "object" || !Object.keys(s.patterns).length) s.patterns = { A: emptyPattern(n) };
    Object.keys(s.patterns).forEach((pid) => {
      const p = s.patterns[pid] || (s.patterns[pid] = emptyPattern(n));
      p.drums = p.drums || {};
      drumRows().forEach((r) => {
        const a = Array.isArray(p.drums[r]) ? p.drums[r] : [];
        p.drums[r] = Array.from({ length: n }, (_, i) => +a[i] || 0);
      });
      ["bass", "riff", "lead", "pad", "vox"].forEach((t) => { if (!Array.isArray(p[t])) p[t] = []; });
    });
    if (!Array.isArray(s.arrangement) || !s.arrangement.length) s.arrangement = [{ pattern: Object.keys(s.patterns)[0], label: "Teil 1", active: TRACK_IDS.slice() }];
    s.arrangement.forEach((a) => {
      if (!s.patterns[a.pattern]) a.pattern = Object.keys(s.patterns)[0];
      if (!Array.isArray(a.active)) a.active = TRACK_IDS.slice();
      a.label = a.label || "Teil";
    });
    return s;
  }
  function fallbackSong(seed) {
    return normalize({ title: "LEERES RASTER", seed: seed || "leer", style: "march", bpm: 120, root: 38, scale: "minor" });
  }

  /* ---------- Generator-Leiste ---------- */
  function buildStyleSelect() {
    const sel = $("selStyle");
    const st = has("Generator") && IG.Generator.STYLES ? IG.Generator.STYLES : {};
    sel.innerHTML = '<option value="random">Zufall</option>' +
      Object.keys(st).map((k) => `<option value="${esc(k)}">${esc(st[k].label || k)}</option>`).join("");
  }
  function readParams() {
    let seed = $("inSeed").value.trim();
    if (!seed) { seed = randSeed(); $("inSeed").value = seed; }
    const p = { seed, style: $("selStyle").value || "random", intensity: $("rngInt").value / 100, darkness: $("rngDark").value / 100, acoustic: $("rngAc").value / 100 };
    if (!$("chkAuto").checked) p.bpm = +$("rngTempo").value;
    return p;
  }
  function syncOutputs() {
    $("outTempo").textContent = $("chkAuto").checked ? "AUTO" : $("rngTempo").value;
    $("outInt").textContent = $("rngInt").value;
    $("outDark").textContent = $("rngDark").value;
    $("outAc").textContent = $("rngAc").value;
  }
  function generate() {
    if (!has("Generator", "generate")) throw new Error("Generator (IG.Generator) nicht geladen.");
    const p = readParams();
    const song = IG.Generator.generate(p);
    setSong(song);
    writeHash(p);
    status("SONG ERZEUGT // " + song.title + " // Seed " + song.seed, "");
  }

  /* ---------- URL-Hash (teilbar) ---------- */
  function writeHash(p) {
    const q = new URLSearchParams();
    q.set("seed", p.seed); q.set("style", p.style);
    if (p.bpm) q.set("bpm", p.bpm);
    q.set("int", Math.round(p.intensity * 100)); q.set("dark", Math.round(p.darkness * 100)); q.set("ac", Math.round(p.acoustic * 100));
    S.lastHash = q.toString();
    try { history.replaceState(null, "", "#" + S.lastHash); } catch (e) { location.hash = S.lastHash; }
  }
  function readHash() {
    const h = location.hash.replace(/^#/, "");
    if (!h) return false;
    const q = new URLSearchParams(h);
    if (q.has("seed")) $("inSeed").value = q.get("seed");
    if (q.has("style") && [...$("selStyle").options].some((o) => o.value === q.get("style"))) $("selStyle").value = q.get("style");
    if (q.has("bpm") && +q.get("bpm")) { $("rngTempo").value = +q.get("bpm"); $("chkAuto").checked = false; } else $("chkAuto").checked = true;
    if (q.has("int")) $("rngInt").value = +q.get("int");
    if (q.has("dark")) $("rngDark").value = +q.get("dark");
    if (q.has("ac")) $("rngAc").value = +q.get("ac");
    syncOutputs();
    S.lastHash = h;
    return q.has("seed");
  }

  /* ---------- Song setzen / Gesamt-Render ---------- */
  function setSong(song) {
    normalize(song);
    stopPlay();
    S.song = song;
    S.section = 0;
    S.pat = song.arrangement[0].pattern;
    // Geräte-Felder (device/preset/params/fx) vervollständigen
    if (has("Devices", "resolve")) song.tracks.forEach((t) => { try { IG.Devices.resolve(t); } catch (e) { fail(e); } });
    if (S.eng) S.eng.setSong(song);
    renderAll();
    if (IG.UIDev) IG.UIDev.onSong();
  }
  // Raster nach externer Änderung (Live-Aufnahme) aktualisieren
  function refreshTrack(pid, tid) {
    if (!S.song || pid !== S.pat || tid !== S.track) return;
    if (tid === "drums") return paintDrums();
    const arr = curPattern()[tid] || [];
    if (arr.some((n) => !S.rowIdx.has(n.note))) buildGrid(); else renderNotes();
  }
  function renderAll() {
    renderInfo(); renderTimeline(); renderSecDetail(); renderPatTabs(); renderTrackTabs(); buildGrid(); renderMixer();
  }
  function renderInfo() {
    const s = S.song;
    const st = has("Generator") && IG.Generator.STYLES && IG.Generator.STYLES[s.style];
    $("infoTitle").textContent = s.title;
    $("infoStyle").textContent = st ? st.label : s.style || "—";
    $("infoKey").textContent = noteName(s.root).replace(/-?\d+$/, "") + " " + (SCALE_DE[s.scale] || s.scale);
    $("infoBpm").textContent = s.bpm + (s.swing ? " · Swing " + Math.round(s.swing * 100) + "%" : "");
    let dur = s.arrangement.length * steps() * 60 / s.bpm / 4;
    if (has("Engine", "songDuration")) { try { dur = IG.Engine.songDuration(s); } catch (e) { /* Schätzung behalten */ } }
    $("infoLen").textContent = fmtTime(dur) + " · " + s.arrangement.length + " Abschnitte";
  }

  /* ---------- Arrangement-Zeitleiste ---------- */
  function blockHtml(a, i) {
    const dots = TRACK_IDS.map((t) => `<i class="${a.active.includes(t) ? "on" : ""}" title="${TRACK_NAMES[t]}"></i>`).join("");
    return `<div class="blk${i === S.section ? " sel" : ""}${i === S.playSec ? " playing" : ""}" data-i="${i}" style="--pc:${patColor(a.pattern)}" title="Abschnitt ${i + 1}: ${esc(a.label)} (Pattern ${esc(a.pattern)})">` +
      `<span class="lbl">${i + 1}. ${esc(a.label)}</span><span class="pid">${esc(a.pattern)}</span><span class="dots">${dots}</span></div>`;
  }
  function renderTimeline() { $("timeline").innerHTML = S.song.arrangement.map(blockHtml).join(""); }
  function updateBlock(i) {
    const old = $("timeline").children[i];
    if (!old) return renderTimeline();
    const tmp = document.createElement("div");
    tmp.innerHTML = blockHtml(S.song.arrangement[i], i);
    old.replaceWith(tmp.firstChild);
  }
  function selectSection(i) {
    const arr = S.song.arrangement;
    S.section = Math.max(0, Math.min(arr.length - 1, i));
    [...$("timeline").children].forEach((b, k) => b.classList.toggle("sel", k === S.section));
    renderSecDetail();
    openPattern(arr[S.section].pattern);
  }
  function renderSecDetail() {
    const arr = S.song.arrangement, a = arr[S.section];
    if (!a) { $("secDetail").innerHTML = ""; return; }
    const opts = patIds().map((p) => `<option value="${esc(p)}"${p === a.pattern ? " selected" : ""}>${esc(p)}</option>`).join("");
    const tg = TRACK_IDS.map((t) => `<button class="tgl${a.active.includes(t) ? " on" : ""}" data-t="${t}">${TRACK_NAMES[t].toUpperCase()}</button>`).join("");
    $("secDetail").innerHTML =
      `<span class="k">ABSCHNITT ${S.section + 1}/${arr.length}</span>` +
      `<input type="text" data-f="label" value="${esc(a.label)}" maxlength="20" title="Bezeichnung">` +
      `<label class="k">PATTERN <select data-f="pattern">${opts}</select></label>` +
      `<span class="k">SPUREN</span>${tg}` +
      `<button class="btn sm" data-act="dup">Abschnitt duplizieren</button>` +
      `<button class="btn sm warn" data-act="del"${arr.length < 2 ? " disabled" : ""}>Abschnitt entfernen</button>`;
  }
  function onSecDetail(e) {
    const a = S.song.arrangement[S.section];
    if (!a) return;
    const t = e.target;
    if (e.type === "click") {
      const tg = t.closest(".tgl");
      if (tg) {
        const id = tg.dataset.t, k = a.active.indexOf(id);
        if (k >= 0) a.active.splice(k, 1); else a.active.push(id);
        a.active.sort((x, y) => TRACK_IDS.indexOf(x) - TRACK_IDS.indexOf(y));
        tg.classList.toggle("on", k < 0);
        updateBlock(S.section);
        return;
      }
      const act = t.dataset && t.dataset.act;
      if (act === "dup") {
        S.song.arrangement.splice(S.section + 1, 0, JSON.parse(JSON.stringify(a)));
        renderTimeline(); selectSection(S.section + 1); renderInfo();
      } else if (act === "del" && S.song.arrangement.length > 1) {
        S.song.arrangement.splice(S.section, 1);
        S.playSec = -1;
        renderTimeline(); selectSection(Math.min(S.section, S.song.arrangement.length - 1)); renderInfo();
      }
    } else if (t.dataset.f === "label") {
      a.label = t.value; updateBlock(S.section);
    } else if (t.dataset.f === "pattern" && e.type === "change") {
      a.pattern = t.value; updateBlock(S.section); openPattern(a.pattern);
    }
  }

  /* ---------- Pattern-/Spur-Tabs ---------- */
  function renderPatTabs() {
    const used = new Set(S.song.arrangement.map((a) => a.pattern));
    $("patTabs").innerHTML = patIds().map((p) =>
      `<button class="tab${p === S.pat ? " sel" : ""}${used.has(p) ? " used" : ""}" data-p="${esc(p)}" style="--pc:${patColor(p)}">PATTERN ${esc(p)}</button>`).join("");
  }
  function renderTrackTabs() {
    [...$("trackTabs").children].forEach((b) => b.classList.toggle("sel", b.dataset.t === S.track));
  }
  function openPattern(pid) {
    if (!S.song.patterns[pid]) return;
    const changed = pid !== S.pat;
    S.pat = pid;
    renderPatTabs();
    if (changed) buildGrid();
    // Laufender Loop folgt dem gewählten Pattern
    if (S.eng && S.eng.isPlaying && S.playMode === "loop" && changed) play("loop");
  }
  function duplicatePattern() {
    const base = S.pat.replace(/\d+$/, "") || "P";
    let k = 2;
    while (S.song.patterns[base + k]) k++;
    const id = base + k;
    S.song.patterns[id] = JSON.parse(JSON.stringify(curPattern()));
    S.pat = id;
    renderPatTabs(); renderSecDetail(); buildGrid();
    status("PATTERN " + id + " ERSTELLT – im Arrangement per Dropdown zuweisen", "");
  }

  /* ---------- Pattern-Editor: Raster ---------- */
  function computeRows() {
    const t = S.track, s = S.song;
    if (t === "drums") return drumRows().map((r) => ({ key: r, label: DRUM_LABELS[r] || r, cls: "" }));
    if (t === "vox") return [0, 1, 2, 3, 4, 5].map((i) => ({ key: i, label: "Phrase " + (i + 1), cls: "" }));
    const [lo, hi] = RANGES[t];
    let sc = [];
    if (has("Music", "scaleNotes")) sc = IG.Music.scaleNotes(s.root, s.scale, lo, hi) || [];
    if (!sc.length) for (let m = lo; m <= hi; m++) sc.push(m); // Fallback: chromatisch
    const inScale = new Set(sc), all = new Set(sc);
    (curPattern()[t] || []).forEach((n) => all.add(n.note)); // skalenfremde / außerhalb liegende Noten
    return [...all].sort((a, b) => b - a).map((m) => ({
      key: m, label: noteName(m),
      cls: (inScale.has(m) ? "" : "off") + ((((m - s.root) % 12) + 12) % 12 === 0 ? " root" : "")
    }));
  }
  function buildGrid() {
    const g = $("grid"), n = steps(), t = S.track;
    S.rows = computeRows();
    S.rowIdx = new Map(S.rows.map((r, i) => [r.key, i]));
    let cellsHtml = "";
    for (let s = 0; s < n; s++) {
      cellsHtml += `<div class="c${s % 16 === 0 ? " bar" : s % 4 === 0 ? " beat" : ""}${Math.floor(s / 4) % 2 ? " alt" : ""}" data-s="${s}"></div>`;
    }
    g.className = "grid " + (t === "drums" ? "drums" : t === "vox" ? "vox" : "mel");
    g.style.setProperty("--steps", n);
    g.innerHTML = S.rows.map((r, i) => `<div class="grow ${r.cls}" data-r="${i}"><div class="lab">${esc(r.label)}</div>${cellsHtml}</div>`).join("") +
      `<div class="ov"><div class="notes"></div><div class="ph"></div></div>`;
    S.cells = [...g.querySelectorAll(".grow")].map((row) => [...row.querySelectorAll(".c")]);
    S.notesEl = g.querySelector(".notes");
    S.ph = g.querySelector(".ph");
    S.ph.style.width = (100 / n) + "%";
    if (t === "drums") paintDrums(); else renderNotes();
    $("gridInfo").textContent = t === "drums"
      ? "Klick: aus → 0.7 → 1.0 → aus · Shift-Klick: Ghost (0.35)"
      : "Klick/Tippen: Note setzen/löschen · Länge: Auswahl oder nach rechts ziehen";
    syncLen();
    syncArt();
  }
  // Spielweise: nur Melodiespuren; beim Akustik-Gerät nur die Spielweisen des Modells
  const isMel = (t) => t !== "drums" && t !== "vox";
  function allowedArts(tid) {
    const tr = S.song && S.song.tracks.find((x) => x.id === tid);
    const m = tr && tr.device === "acoustic" && IG.PM && IG.PM.MODELS && tr.params ? IG.PM.MODELS[tr.params.model] : null;
    return m && Array.isArray(m.arts) ? ARTS.filter((a) => a[0] === "norm" || m.arts.includes(a[0])) : ARTS;
  }
  function syncArt() {
    const w = $("artWrap"), sel = $("selArt");
    if (!w || !sel) return;
    w.style.display = isMel(S.track) ? "" : "none";
    if (!isMel(S.track)) return;
    const list = allowedArts(S.track);
    if (!list.some((a) => a[0] === S.art[S.track])) S.art[S.track] = "norm";
    sel.innerHTML = list.map((a) => `<option value="${a[0]}">${a[1]}</option>`).join("");
    sel.value = S.art[S.track];
  }
  const curArt = () => (isMel(S.track) ? S.art[S.track] || "norm" : "norm");
  // Notenlängen-Auswahl (v.a. für Touch, wo Ziehen das Raster scrollt)
  function syncLen() {
    const w = $("lenWrap"), sel = $("selLen");
    if (!w || !sel) return;
    w.style.display = S.track === "drums" ? "none" : "";
    const cur = S.lastLen[S.track] || DEF_LEN[S.track] || 1;
    const opts = [...sel.options].map((o) => +o.value);
    sel.value = String(opts.reduce((a, b) => (Math.abs(b - cur) < Math.abs(a - cur) ? b : a), opts[0]));
  }
  function drumClass(v) { return v <= 0 ? "" : v < 0.5 ? "v1" : v < 0.85 ? "v2" : "v3"; }
  function paintDrumCell(ri, s) {
    const el = S.cells[ri] && S.cells[ri][s];
    if (!el) return;
    el.classList.remove("v1", "v2", "v3");
    const c = drumClass(curPattern().drums[S.rows[ri].key][s] || 0);
    if (c) el.classList.add(c);
  }
  function paintDrums() { S.rows.forEach((_, ri) => { for (let s = 0; s < steps(); s++) paintDrumCell(ri, s); }); }
  function renderNotes() {
    const n = steps(), rc = S.rows.length, arr = curPattern()[S.track] || [];
    let h = "";
    for (const ev of arr) {
      const ri = S.rowIdx.get(ev.note);
      if (ri === undefined) continue;
      const len = Math.max(1, Math.min(ev.len || 1, n - ev.step));
      const off = S.rows[ri].cls.indexOf("off") >= 0 ? " oo" : "";
      const ak = ev.art && ev.art !== "norm" ? ART_K[ev.art] || "•" : "";
      h += `<div class="n${off}${ak ? " art" : ""}" style="left:${(ev.step / n) * 100}%;width:${(len / n) * 100}%;top:${(ri / rc) * 100}%;height:${100 / rc}%;opacity:${0.45 + 0.55 * Math.min(1, ev.vel == null ? 1 : ev.vel)}"${ak ? ` title="Spielweise: ${esc(ev.art)}"` : ""}>${ak ? `<span class="art-k">${esc(ak)}</span>` : ""}</div>`;
    }
    S.notesEl.innerHTML = h;
  }
  function preview(track, key, vel) {
    if (!S.eng || typeof S.eng.preview !== "function") return;
    try { if (S.ctx && S.ctx.state === "suspended") S.ctx.resume(); S.eng.preview(track, key, vel); } catch (e) { fail(e); }
  }
  function cellAt(target) {
    const c = target && target.closest ? target.closest(".c") : null;
    if (!c) return null;
    return { s: +c.dataset.s, ri: +c.parentNode.dataset.r };
  }
  function toggleDrum(ri, s, shift) {
    const row = S.rows[ri].key, arr = curPattern().drums[row];
    const v = arr[s] || 0;
    let nv;
    if (shift) nv = v > 0 && v < 0.5 ? 0 : 0.35;
    else nv = v <= 0 ? 0.7 : v < 0.6 ? 0.7 : v < 0.95 ? 1 : 0;
    arr[s] = nv;
    paintDrumCell(ri, s);
    if (nv > 0) preview("drums", row, nv);
  }
  function onGridDown(e) {
    if (e.button !== 0) return;
    const hit = cellAt(e.target);
    if (!hit) return;
    e.preventDefault();
    const { s, ri } = hit, t = S.track;
    if (t === "drums") return toggleDrum(ri, s, e.shiftKey);
    const arr = curPattern()[t], key = S.rows[ri].key;
    const ex = arr.find((n) => n.note === key && s >= n.step && s < n.step + Math.max(1, n.len || 1));
    if (ex) {
      S.drag = { ev: ex, del: true, moved: false, s0: s };
    } else {
      const len = Math.max(1, Math.min(S.lastLen[t] || DEF_LEN[t], steps() - s));
      const ev = { step: s, len, note: key, vel: 0.85 };
      if (curArt() !== "norm") ev.art = curArt();
      arr.push(ev);
      S.drag = { ev, del: false, moved: false, s0: s };
      renderNotes();
      preview(t, key, ev.vel);
    }
  }
  function onGridOver(e) {
    const d = S.drag;
    if (!d) return;
    const hit = cellAt(e.target);
    if (!hit) return;
    if (hit.s !== d.s0) d.moved = true;
    if (!d.moved && d.del) return;
    const len = Math.max(1, Math.min(hit.s - d.ev.step + 1, steps() - d.ev.step));
    if (len !== d.ev.len) { d.ev.len = len; renderNotes(); }
  }
  function onGridUp() {
    const d = S.drag;
    if (!d) return;
    S.drag = null;
    const arr = curPattern()[S.track];
    if (d.del && !d.moved) {
      const k = arr.indexOf(d.ev);
      if (k >= 0) arr.splice(k, 1);
    } else {
      S.lastLen[S.track] = d.ev.len;
      syncLen();
    }
    arr.sort((a, b) => a.step - b.step || a.note - b.note);
    renderNotes();
  }
  function rerollTrack() {
    if (!has("Generator", "regenerateTrack")) throw new Error("IG.Generator.regenerateTrack nicht verfügbar.");
    const seed = randSeed();
    IG.Generator.regenerateTrack(S.song, S.pat, S.track, seed);
    normalize(S.song);
    buildGrid();
    status("SPUR " + TRACK_NAMES[S.track].toUpperCase() + " IN PATTERN " + S.pat + " NEU GEWÜRFELT (Seed " + seed + ")", "");
  }
  function clearTrack() {
    const p = curPattern();
    if (S.track === "drums") Object.keys(p.drums).forEach((r) => p.drums[r].fill(0));
    else p[S.track].length = 0;
    buildGrid();
    status("SPUR " + TRACK_NAMES[S.track].toUpperCase() + " IN PATTERN " + S.pat + " GELEERT", "warn");
  }

  /* ---------- Mixer ---------- */
  function renderMixer() {
    const inst = has("Engine") && IG.Engine.INSTRUMENTS ? IG.Engine.INSTRUMENTS : {};
    const strips = S.song.tracks.map((tr) => {
      const list = (inst[tr.id] || []).slice();
      if (tr.instrument && !list.includes(tr.instrument)) list.unshift(tr.instrument);
      const opts = list.map((i) => `<option value="${esc(i)}"${i === tr.instrument ? " selected" : ""}>${esc(i)}</option>`).join("");
      const vol = Math.round((tr.volume || 0) * 100);
      const dev = IG.UIDev && IG.UIDev.stripHtml ? IG.UIDev.stripHtml(tr) : null; // Geräte-Auswahl (Ausbaustufe 2)
      return `<div class="strip" data-t="${tr.id}"><div class="sname">${esc(tr.name || TRACK_NAMES[tr.id]).toUpperCase()}</div>` +
        (dev != null ? dev : `<select data-f="instrument">${opts}</select>`) +
        `<input type="range" data-f="volume" min="0" max="100" value="${vol}"><span class="val">VOL ${vol}</span>` +
        `<div class="ms"><button class="btn sm mute${tr.mute ? " on" : ""}" data-f="mute">M</button><button class="btn sm solo${tr.solo ? " on" : ""}" data-f="solo">S</button></div></div>`;
    }).join("");
    const m = S.song.master;
    const knob = (f, label, v, max) => `<label class="k">${label} <span class="val">${Math.round(v * 100)}</span><input type="range" data-m="${f}" min="0" max="${max}" value="${Math.round(v * 100)}"></label>`;
    $("mixer").innerHTML = strips + `<div class="strip master"><div class="sname">MASTER</div>` +
      knob("drive", "DRIVE", m.drive, 100) + knob("reverb", "HALL", m.reverb, 100) + knob("delay", "ECHO", def(m.delay, 0.3), 100) + knob("grit", "DRECK", def(m.grit, 0.5), 100) +
      knob("swing", "SWING", S.song.swing || 0, 50) + `</div><div class="strip master"><div class="sname">LIVE-GEFÜHL</div>` +
      knob("humanize", "MENSCHLICH", def(m.humanize, 0.5), 100) + knob("tape", "BAND", def(m.tape, 0.4), 100) +
      knob("width", "BREITE", def(m.width, 0.5), 100) + knob("pump", "PUMPEN", def(m.pump, 0.3), 100) + `</div>`;
  }
  function def(v, d) { return typeof v === "number" && isFinite(v) ? v : d; }
  function applyMix() { if (S.eng && typeof S.eng.applyMix === "function") S.eng.applyMix(); }
  function onMixer(e) {
    const t = e.target;
    if (t.dataset.m) {
      const v = t.value / 100;
      if (t.dataset.m === "swing") { S.song.swing = v; renderInfo(); } else S.song.master[t.dataset.m] = v;
      const out = t.parentNode.querySelector(".val");
      if (out) out.textContent = t.value;
      return applyMix();
    }
    const strip = t.closest(".strip");
    if (!strip || !(t.dataset.f || t.dataset.dev)) return;
    const tr = S.song.tracks.find((x) => x.id === strip.dataset.t);
    if (!tr) return;
    if (t.dataset.dev) { if (IG.UIDev) IG.UIDev.onMixer(e, tr); return; }
    const f = t.dataset.f;
    if (f === "volume") { tr.volume = t.value / 100; strip.querySelector(".val").textContent = "VOL " + t.value; }
    else if (f === "instrument" && e.type === "change") tr.instrument = t.value;
    else if ((f === "mute" || f === "solo") && e.type === "click") { tr[f] = !tr[f]; t.classList.toggle("on", tr[f]); }
    else return;
    applyMix();
  }

  /* ---------- Audio / Transport ---------- */
  function ensureEngine() {
    if (S.eng) { if (S.ctx.state === "suspended") S.ctx.resume(); return S.eng; }
    if (!has("Engine", "create")) throw new Error("Audio-Engine (IG.Engine) nicht geladen.");
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) throw new Error("Dieser Browser unterstützt die Web Audio API nicht.");
    S.ctx = new AC();
    S.eng = IG.Engine.create(S.ctx);
    S.eng.setSong(S.song);
    S.eng.onStep = onStep;
    S.eng.onEnd = onEnd;
    checkPm();
    // Klangmodelle (AudioWorklets) laden; Wiedergabe wartet darauf
    if (typeof S.eng.ready === "function") {
      S.readyDone = false;
      status("LADE KLANGMODELLE …", "warn");
      Promise.resolve().then(() => S.eng.ready())
        .catch((e) => { S.readyErr = true; fail(e); })
        .then(() => {
          S.readyDone = true;
          const m = S.pendingPlay;
          S.pendingPlay = null;
          if (m) { try { play(m); } catch (e) { fail(e); } }
          else if (!S.readyErr) status("KLANGMODELLE BEREIT", "");
        });
    }
    if (has("Visualizer", "create") && S.eng.analyser) {
      try { S.vis = IG.Visualizer.create($("vis"), S.eng.analyser); } catch (e) { fail(e); }
    }
    return S.eng;
  }
  // Hinweis, wenn physikalische Simulation nicht verfügbar (z.B. file://)
  function checkPm() {
    const el = $("pmHint");
    if (!el) return;
    if (!IG.PM) { el.hidden = true; return; }
    let ok = location.protocol !== "file:";
    if (S.ctx && typeof IG.PM.supported === "function") { try { ok = !!IG.PM.supported(S.ctx); } catch (e) { ok = false; } }
    el.hidden = ok;
  }
  function play(mode) {
    const eng = ensureEngine();
    if (!S.readyDone) { S.pendingPlay = mode; status("LADE KLANGMODELLE …", "warn"); return; }
    if (eng.isPlaying) eng.stop();
    clearPlayUI();
    const a = S.song.arrangement[S.section];
    if (mode === "song") eng.play({ mode: "song", section: S.section, pattern: a ? a.pattern : S.pat });
    else eng.play({ mode: "loop", section: S.section, pattern: S.pat });
    S.playMode = mode;
    $("btnPlaySong").classList.toggle("on", mode === "song");
    $("btnPlayLoop").classList.toggle("on", mode === "loop");
    if (S.vis) S.vis.start();
    status(mode === "song" ? "WIEDERGABE: SONG AB ABSCHNITT " + (S.section + 1) : "WIEDERGABE: LOOP PATTERN " + S.pat, "");
  }
  function clearPlayUI() {
    S.playMode = null;
    if (S.playSec >= 0 && $("timeline").children[S.playSec]) $("timeline").children[S.playSec].classList.remove("playing");
    S.playSec = -1;
    if (S.ph) S.ph.classList.remove("vis");
    $("btnPlaySong").classList.remove("on");
    $("btnPlayLoop").classList.remove("on");
    $("posDisplay").textContent = "— gestoppt —";
  }
  function stopPlay() {
    if (S.eng && S.eng.isPlaying) S.eng.stop();
    if (S.vis) S.vis.stop();
    clearPlayUI();
  }
  function onEnd() {
    if (S.vis) S.vis.stop();
    clearPlayUI();
    status("WIEDERGABE BEENDET", "");
  }
  function onStep(info) {
    if (!info || !S.song) return;
    const tl = $("timeline").children;
    if (info.mode === "song" && info.section !== S.playSec) {
      if (tl[S.playSec]) tl[S.playSec].classList.remove("playing");
      if (tl[info.section]) tl[info.section].classList.add("playing");
      S.playSec = info.section;
    }
    const bar = Math.floor(info.step / 16) + 1;
    $("posDisplay").textContent = info.mode === "song"
      ? `Abschnitt ${info.section + 1}/${S.song.arrangement.length} · Takt ${info.section * 2 + bar} · Pattern ${info.pattern}`
      : `Loop Pattern ${info.pattern} · Takt ${bar}/2 · Schritt ${info.step + 1}`;
    if (S.ph) {
      if (info.pattern === S.pat) { S.ph.style.left = (info.step / steps()) * 100 + "%"; S.ph.classList.add("vis"); }
      else S.ph.classList.remove("vis");
    }
  }

  /* ---------- Export / Import ---------- */
  const fileBase = () => (S.song.title || "irongrid").replace(/[^\wäöüÄÖÜß\- ]+/g, "").trim().replace(/\s+/g, "_") || "irongrid";
  function downloadBlob(blob, name) {
    if (has("Wav", "download")) return IG.Wav.download(blob, name);
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob); a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }
  async function exportWav() {
    if (S.exporting) return;
    if (!has("Engine", "renderOffline")) throw new Error("IG.Engine.renderOffline nicht verfügbar.");
    if (!has("Wav", "encode")) throw new Error("WAV-Encoder (IG.Wav) nicht geladen.");
    const btn = $("btnWav"), bar = $("wavProg");
    S.exporting = true; btn.disabled = true; bar.style.width = "0%";
    status("RENDERE WAV …", "warn");
    try {
      const buf = await IG.Engine.renderOffline(S.song, (p) => {
        p = +p || 0; if (p > 1) p /= 100;
        bar.style.width = Math.round(Math.min(1, p) * 100) + "%";
        status("RENDERE WAV … " + Math.round(Math.min(1, p) * 100) + "%", "warn");
      });
      bar.style.width = "100%";
      const blob = IG.Wav.encode(buf);
      downloadBlob(blob, fileBase() + ".wav");
      status("WAV EXPORTIERT // " + fileBase() + ".wav (" + fmtTime(buf.duration) + ")", "");
    } catch (e) { fail(e); }
    finally { S.exporting = false; btn.disabled = false; setTimeout(() => (bar.style.width = "0%"), 1500); }
  }
  function saveJson() {
    downloadBlob(new Blob([JSON.stringify(S.song, null, 1)], { type: "application/json" }), fileBase() + ".json");
    status("SONG ALS JSON GESPEICHERT", "");
  }
  function loadJson(file) {
    if (!file) return;
    const rd = new FileReader();
    rd.onerror = () => fail(new Error("Datei konnte nicht gelesen werden."));
    rd.onload = guard(() => {
      let s;
      try { s = JSON.parse(rd.result); } catch (e) { throw new Error("Keine gültige JSON-Datei."); }
      if (!s || typeof s !== "object" || !s.patterns || !s.arrangement) throw new Error("JSON enthält keinen IRONGRID-Song (patterns/arrangement fehlen).");
      setSong(s);
      if (s.seed) $("inSeed").value = s.seed;
      if (s.style && [...$("selStyle").options].some((o) => o.value === s.style)) $("selStyle").value = s.style;
      status("SONG GELADEN // " + s.title, "");
    });
    rd.readAsText(file);
  }
  function copyLink() {
    const url = location.href;
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(url).then(() => status("LINK KOPIERT (Seed + Parameter; Editierungen nur per JSON)", ""), () => status("Link: " + url, "warn"));
    } else status("Link: " + url, "warn");
  }

  /* ---------- Initialisierung ---------- */
  function bind() {
    const on = (id, ev, fn) => $(id).addEventListener(ev, guard(fn));
    on("btnGen", "click", generate);
    on("btnDice", "click", () => { $("inSeed").value = randSeed(); generate(); });
    on("inSeed", "keydown", (e) => { if (e.key === "Enter") generate(); });
    on("rngTempo", "input", () => { $("chkAuto").checked = false; syncOutputs(); });
    ["chkAuto", "rngInt", "rngDark", "rngAc"].forEach((id) => on(id, "input", syncOutputs));
    on("chkAuto", "change", syncOutputs);

    on("btnPlaySong", "click", () => play("song"));
    on("btnPlayLoop", "click", () => play("loop"));
    on("btnStop", "click", stopPlay);

    on("timeline", "click", (e) => { const b = e.target.closest(".blk"); if (b) selectSection(+b.dataset.i); });
    ["click", "input", "change"].forEach((ev) => on("secDetail", ev, onSecDetail));

    on("patTabs", "click", (e) => { const b = e.target.closest(".tab"); if (b) openPattern(b.dataset.p); });
    on("trackTabs", "click", (e) => {
      const b = e.target.closest(".tab");
      if (!b || b.dataset.t === S.track) return;
      S.track = b.dataset.t; renderTrackTabs(); buildGrid();
      if (IG.UIDev) IG.UIDev.onTrack();           // Live-Spiel-Zielspur folgt dem Editor
    });
    on("btnDupPat", "click", duplicatePattern);
    on("btnReroll", "click", rerollTrack);
    on("btnClear", "click", clearTrack);
    on("selLen", "change", () => { S.lastLen[S.track] = +$("selLen").value; });
    on("selArt", "change", () => { S.art[S.track] = $("selArt").value; });

    on("grid", "mousedown", onGridDown);
    on("grid", "mouseover", onGridOver);
    document.addEventListener("mouseup", guard(onGridUp));
    $("grid").addEventListener("contextmenu", (e) => e.preventDefault());

    ["input", "change", "click"].forEach((ev) => on("mixer", ev, onMixer));

    on("btnWav", "click", () => { exportWav(); });
    on("btnSaveJson", "click", saveJson);
    on("btnLoadJson", "click", () => $("fileJson").click());
    on("fileJson", "change", (e) => { loadJson(e.target.files[0]); e.target.value = ""; });
    on("btnLink", "click", copyLink);

    window.addEventListener("hashchange", guard(() => {
      const h = location.hash.replace(/^#/, "");
      if (h && h !== S.lastHash && readHash()) generate();
    }));
    window.addEventListener("resize", () => { if (S.vis && S.vis.resize) S.vis.resize(); });

    // Leertaste = Play/Stop (nicht in Textfeldern)
    document.addEventListener("keydown", guard((e) => {
      if (e.code !== "Space" && e.key !== " ") return;
      const tg = e.target, tag = tg && tg.tagName;
      if (tag === "TEXTAREA" || tag === "SELECT" || (tag === "INPUT" && /^(text|number|search)$/i.test(tg.type))) return;
      if (tg && tg.closest && tg.closest("#devPanel")) return;   // im Geräte-Panel bedient Leertaste die Elemente
      e.preventDefault();
      if (S.eng && S.eng.isPlaying) stopPlay(); else play("song");
    }));
  }

  function init() {
    const missing = ["Music", "Wav", "Visualizer", "FX", "Devices", "Engine", "Generator"].filter((m) => !IG[m]);
    buildStyleSelect();
    bind();
    IG.UI.ready = true;
    checkPm();
    if (IG.UIDev) { try { IG.UIDev.init(); } catch (e) { fail(e); } }
    const fromHash = readHash();
    if (!fromHash) $("inSeed").value = randSeed();
    syncOutputs();
    try {
      if (has("Generator", "generate")) generate();
      else setSong(fallbackSong($("inSeed").value));
    } catch (e) {
      fail(e);
      if (!S.song) { try { setSong(fallbackSong($("inSeed").value)); } catch (e2) { fail(e2); } }
    }
    if (missing.length) status("WARNUNG: Module fehlen: " + missing.map((m) => "IG." + m).join(", ") + " – Funktionen eingeschränkt.", "err");
  }

  // Schnittstelle für js/ui-devices.js
  IG.UI = {
    ready: false, TRACK_NAMES, DRUM_LABELS,
    song: () => S.song, getSong: () => S.song, setSong: (s) => setSong(s),
    eng: () => S.eng, ensureEngine, play, stop: stopPlay,
    track: () => S.track, pat: () => S.pat, drumRows,
    status, fail, guard, applyMix, renderMixer, refreshTrack, downloadBlob,
    art: curArt, syncArt, pmLimited: () => { const el = $("pmHint"); return !!(el && !el.hidden); }
  };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init();
})();
