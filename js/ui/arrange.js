window.IG = window.IG || {};
/* IRONGRID UI v2 – Arrangement: Spurköpfe, Lineal (Takte/Marker/Tempo/Tonart/Loop), Clip-Canvas, Automationsspuren, Automation-Tab */
(function () {
  "use strict";
  const IG = window.IG, UI = IG.UI, S = UI.S, $ = UI.$, esc = UI.esc, clamp = UI.clamp;
  const Song = () => IG.Song;
  const RULER_H = 34, AUTO_H = 64, MASTER_H = 30, EDGE = 7;
  const MASTER_FIELDS = [["drive", "Drive"], ["reverb", "Hall"], ["delay", "Echo"], ["grit", "Dreck"], ["tape", "Band"], ["width", "Breite"], ["pump", "Pumpen"], ["humanize", "Menschlich"]];
  S.autoCurve = "lin";
  UI.clipboard = null;

  /* ---------- Zeit <-> Pixel ---------- */
  const pps = () => S.pxPerStep;
  const tToX = (t) => (t - S.scrollX) * pps();
  const xToT = (x) => S.scrollX + x / pps();
  UI.snapT = (t, mode) => {
    if (!(S.snap > 0)) return Math.max(0, t);
    const f = mode === "floor" ? Math.floor : mode === "ceil" ? Math.ceil : Math.round;
    return Math.max(0, f(t / S.snap) * S.snap);
  };
  const totalSteps = () => (S.song ? Song().lengthSteps(S.song) : 0) + UI.SPB() * 8;

  /* ---------- Zeilen-Layout (Spuren + Automationsspuren + Master) ---------- */
  function layout() {
    const rows = [];
    let y = 0;
    (S.song.tracks || []).forEach((tr) => {
      rows.push({ type: "track", tr, id: tr.id, y, h: S.trackH }); y += S.trackH;
      if (S.autoOpen[tr.id]) { rows.push({ type: "auto", owner: tr, id: tr.id, target: S.autoOpen[tr.id], y, h: AUTO_H }); y += AUTO_H; }
    });
    rows.push({ type: "master", id: "master", y, h: MASTER_H }); y += MASTER_H;
    if (S.autoOpen.master) { rows.push({ type: "auto", owner: S.song.master, id: "master", master: true, target: S.autoOpen.master, y, h: AUTO_H }); y += AUTO_H; }
    return { rows, total: y };
  }
  let L = { rows: [], total: 0 };
  const rowAt = (y) => L.rows.find((r) => y >= r.y && y < r.y + r.h);
  const ownerOf = (id) => (id === "master" ? S.song.master : UI.track(id));

  /* ---------- Automationsziele ---------- */
  UI.autoTargets = function (owner, isMaster) {
    const out = [];
    if (isMaster) {
      out.push(["volume", "Lautstärke"]);
      MASTER_FIELDS.forEach((f) => out.push(f));
    } else if (owner) {
      out.push(["volume", "Lautstärke"], ["pan", "Panorama"], ["send.hall", "Send Hall"], ["send.echo", "Send Echo"]);
      const T = IG.Devices && IG.Devices.TYPES && IG.Devices.TYPES[owner.device];
      if (T) (T.params || []).filter((p) => p.type === "range" || !p.type).forEach((p) => out.push(["param:" + p.id, (T.label || "Gerät") + " · " + (p.group ? p.group + " " : "") + p.label]));
      (owner.fx || []).forEach((m, i) => {
        const FT = IG.FX && IG.FX.TYPES && IG.FX.TYPES[m.type];
        if (FT) (FT.params || []).filter((p) => p.type === "range" || !p.type).forEach((p) => out.push(["fx:" + i + ":" + p.id, "FX " + (i + 1) + " " + (FT.label || m.type) + " · " + p.label]));
      });
    }
    ((owner && owner.automation) || []).forEach((l) => { if (!out.some((o) => o[0] === l.target)) out.push([l.target, l.target]); });
    return out;
  };
  UI.autoLabel = (owner, isMaster, target) => { const f = UI.autoTargets(owner, isMaster).find((o) => o[0] === target); return f ? f[1] : target; };
  const laneOf = (owner, target) => (owner && Song().lane ? Song().lane(owner, target, false) : null);

  /* ---------- Spurköpfe (DOM) ---------- */
  const meterEls = new Map();
  function renderHeads() {
    const box = $("headsIn");
    meterEls.clear();
    let h = "";
    L.rows.forEach((r) => {
      if (r.type === "track") {
        const tr = r.tr, sel = tr.id === S.selTrack;
        const T = IG.Devices && IG.Devices.TYPES && IG.Devices.TYPES[tr.device];
        h += `<div class="th${sel ? " sel" : ""}${S.trackH < 46 ? " compact" : ""}" data-tid="${esc(tr.id)}" style="height:${r.h}px;--tc:${esc(UI.trackColor(tr))}">` +
          `<label class="th-color" title="Spurfarbe"><input type="color" data-a="color" value="${esc(UI.trackColor(tr))}" aria-label="Spurfarbe"></label>` +
          `<div class="th-main"><div class="th-r1"><span class="th-grip" data-a="grip" title="Ziehen zum Umsortieren">⋮⋮</span>` +
          `<input class="th-name" data-a="name" value="${esc(tr.name || "")}" aria-label="Spurname" spellcheck="false">` +
          `<span class="th-meter" title="Pegel"><i></i><b></b></span></div>` +
          `<div class="th-r2"><button class="tb m${tr.mute ? " on" : ""}" data-a="mute" title="Stumm (M)" aria-pressed="${!!tr.mute}">M</button>` +
          `<button class="tb s${tr.solo ? " on" : ""}" data-a="solo" title="Solo (S)" aria-pressed="${!!tr.solo}">S</button>` +
          `<button class="tb r${S.rec && sel ? " on" : ""}" data-a="arm" title="Für Live-Aufnahme wählen">●</button>` +
          `<button class="tb a${S.autoOpen[tr.id] ? " on" : ""}" data-a="auto" title="Automation ein-/ausklappen">A</button>` +
          `<button class="th-dev" data-a="dev" title="Gerät & Rack öffnen">${esc(T ? T.label : tr.device || "–")}${tr.preset ? " · " + esc(tr.preset) : ""}</button></div></div></div>`;
      } else if (r.type === "master") {
        h += `<div class="th master" data-tid="master" style="height:${r.h}px"><span class="th-mname">Master</span><span class="th-meter" title="Pegel"><i></i><b></b></span>` +
          `<button class="tb a${S.autoOpen.master ? " on" : ""}" data-a="auto" title="Master-Automation">A</button></div>`;
      } else {
        const opts = UI.autoTargets(r.owner, r.master).map((o) => `<option value="${esc(o[0])}"${o[0] === r.target ? " selected" : ""}>${laneOf(r.owner, o[0]) ? "● " : ""}${esc(o[1])}</option>`).join("");
        h += `<div class="ah" data-tid="${esc(r.id)}" style="height:${r.h}px"><select data-a="target" aria-label="Automationsziel">${opts}</select>` +
          `<div class="ah-r"><select data-a="curve" title="Kurventyp für neue Punkte" aria-label="Kurventyp"><option value="lin"${S.autoCurve === "lin" ? " selected" : ""}>Linear</option><option value="exp"${S.autoCurve === "exp" ? " selected" : ""}>Exponentiell</option><option value="hold"${S.autoCurve === "hold" ? " selected" : ""}>Halten</option></select>` +
          `<button class="ib sm" data-a="clear" title="Automation dieses Ziels löschen" aria-label="Automation löschen">${UI.ico("trash")}</button></div></div>`;
      }
    });
    h += `<div class="th-pad"></div>`;
    box.innerHTML = h;
    box.querySelectorAll("[data-tid]").forEach((el) => { const m = el.querySelector(".th-meter"); if (m) meterEls.set(el.dataset.tid, { i: m.querySelector("i"), b: m.querySelector("b"), pk: 0, pt: 0 }); });
  }
  UI.on("levels", (lv) => {
    const now = performance.now();
    meterEls.forEach((m, id) => {
      const v = id === "master" ? lv.master : lv.tracks && lv.tracks[id];
      const pk = v ? clamp(v.peak || 0, 0, 1.2) : 0, rms = v ? clamp(v.rms || 0, 0, 1) : 0;
      m.i.style.transform = `scaleX(${Math.min(1, Math.sqrt(rms * 1.4))})`;
      if (pk >= m.pk || now - m.pt > 1500) { m.pk = pk; m.pt = now; }
      m.b.style.left = Math.min(100, Math.sqrt(m.pk) * 100) + "%";
      m.b.classList.toggle("clip", m.pk >= 1);
    });
  });
  function headAction(e) {
    const el = e.target.closest("[data-tid]");
    if (!el) return;
    const id = el.dataset.tid, a = e.target.closest("[data-a]") && e.target.closest("[data-a]").dataset.a;
    const tr = UI.track(id);
    if (e.type === "click") {
      if (tr && id !== S.selTrack && a !== "color") UI.selectTrack(id);
      if (!a) return;
      if (a === "mute" || a === "solo") UI.edit(a === "mute" ? "Stumm" : "Solo", () => { tr[a] = !tr[a]; }, { views: ["heads", "mixer"] });
      else if (a === "arm") { UI.selectTrack(id); UI.setRec(!S.rec); }
      else if (a === "auto") { toggleAuto(id); }
      else if (a === "dev") { UI.selectTrack(id); UI.showDock("device"); }
      else if (a === "clear") {
        const owner = ownerOf(id), target = S.autoOpen[id];
        if (laneOf(owner, target)) UI.edit("Automation löschen", () => Song().removeLane(owner, target), { views: ["arrange", "heads", "auto"] });
      }
    } else if (e.type === "change") {
      if (a === "name" && tr) UI.edit("Spur umbenennen", () => { tr.name = e.target.value.trim() || tr.name; }, { views: ["heads", "mixer", "device", "scenes"], mix: false });
      else if (a === "target") { S.autoOpen[id] = e.target.value; UI.invalidate("arrange", "heads", "auto"); }
      else if (a === "curve") { S.autoCurve = e.target.value; }
    } else if (e.type === "input" && a === "color" && tr) {
      UI.edit("Spurfarbe", () => { tr.color = e.target.value; }, { key: "color" + id, views: ["arrange", "mixer", "scenes"], mix: false });
      el.style.setProperty("--tc", e.target.value);
    }
  }
  function toggleAuto(id) {
    if (S.autoOpen[id]) delete S.autoOpen[id];
    else {
      const owner = ownerOf(id), ex = owner && owner.automation && owner.automation[0];
      S.autoOpen[id] = ex ? ex.target : "volume";
    }
    UI.invalidate("arrange", "heads");
  }
  UI.selectTrack = function (id) {
    if (!UI.track(id)) return;
    S.selTrack = id;
    UI.emit("select");
    UI.invalidate("heads", "arrange", "device", "mixer", "auto");
  };
  // Spur-Kontextmenü
  function headMenu(e, id) {
    const tr = UI.track(id);
    if (!tr) return;
    UI.selectTrack(id);
    const s = S.song, idx = s.tracks.indexOf(tr);
    const groups = (s.groups || []).map((g) => ({ label: "Ausgang → " + g.name + (tr.out === g.id ? " ✓" : ""), act: () => UI.edit("Ausgang", () => { tr.out = g.id; }, { views: ["mixer"] }) }));
    UI.menu(e.clientX, e.clientY, [
      { label: "Umbenennen", act: async () => { const n = await UI.ask("Spur umbenennen", "Name", tr.name); if (n) UI.edit("Spur umbenennen", () => { tr.name = n; }, { mix: false }); } },
      { label: "Duplizieren", icon: "copy", act: () => UI.edit("Spur duplizieren", () => { const t = Song().duplicateTrack(s, id); if (t) S.selTrack = t.id; }) },
      { label: "Nach oben", disabled: idx <= 0, act: () => UI.edit("Spur verschieben", () => Song().moveTrack(s, id, idx - 1)) },
      { label: "Nach unten", disabled: idx >= s.tracks.length - 1, act: () => UI.edit("Spur verschieben", () => Song().moveTrack(s, id, idx + 1)) },
      { sep: true },
      { label: "Spur neu würfeln", icon: "dice", disabled: !(IG.Generator && IG.Generator.regenerate), act: () => UI.regen({ track: id, mode: "new" }, "Spur neu würfeln") },
      { label: "Spur variieren", disabled: !(IG.Generator && IG.Generator.regenerate), act: () => UI.regen({ track: id, mode: "variation" }, "Spur variieren") },
      { label: "Automation " + (S.autoOpen[id] ? "einklappen" : "zeigen"), icon: "auto", act: () => toggleAuto(id) },
      { sep: true },
      { label: "Ausgang → Master" + (tr.out === "master" || !tr.out ? " ✓" : ""), act: () => UI.edit("Ausgang", () => { tr.out = "master"; }, { views: ["mixer"] }) }
    ].concat(groups, [{ sep: true },
      { label: "Spur löschen", icon: "trash", act: async () => {
        if ((tr.clips || []).length && !(await UI.confirm("Spur löschen", `„${tr.name}“ mit ${tr.clips.length} Clip(s) löschen? (Rückgängig möglich)`, "Löschen"))) return;
        UI.edit("Spur löschen", () => Song().removeTrack(s, id));
      } }]));
  }
  // Neu würfeln / Variation über den Generator
  UI.regen = function (o, label) {
    if (!(IG.Generator && typeof IG.Generator.regenerate === "function")) throw new Error("IG.Generator.regenerate nicht verfügbar.");
    const seed = IG.Generator.randomSeed ? IG.Generator.randomSeed() : Math.random().toString(36).slice(2, 8);
    UI.edit(label, (s) => IG.Generator.regenerate(s, Object.assign({ seed }, o)));
    UI.status(label + " (Seed " + seed + ")");
  };
  // Umsortieren per Griff
  let grip = null;
  function gripDown(e) {
    const g = e.target.closest('[data-a="grip"]');
    if (!g) return;
    e.preventDefault();
    const id = g.closest("[data-tid]").dataset.tid;
    grip = { id, pid: e.pointerId, idx: S.song.tracks.findIndex((t) => t.id === id), to: null };
    g.setPointerCapture(e.pointerId);
    document.body.classList.add("dragging");
  }
  function gripMove(e) {
    if (!grip || e.pointerId !== grip.pid) return;
    const r = $("heads").getBoundingClientRect(), y = e.clientY - r.top + S.scrollY;
    const trRows = L.rows.filter((x) => x.type === "track");
    let to = trRows.length - 1;
    for (let i = 0; i < trRows.length; i++) if (y < trRows[i].y + trRows[i].h / 2) { to = i; break; }
    grip.to = to;
    const ind = $("headsIn").querySelector(".th-drop") || $("headsIn").appendChild(Object.assign(document.createElement("div"), { className: "th-drop" }));
    ind.style.top = (trRows[to] ? trRows[to].y : L.total) + "px";
  }
  function gripUp(e) {
    if (!grip || e.pointerId !== grip.pid) return;
    const g = grip; grip = null;
    document.body.classList.remove("dragging");
    const ind = $("headsIn").querySelector(".th-drop"); if (ind) ind.remove();
    if (g.to != null && g.to !== g.idx) UI.edit("Spur verschieben", () => Song().moveTrack(S.song, g.id, g.to));
  }
  UI.addTrackMenu = function (x, y) {
    const roles = ["drums", "perc", "bass", "riff", "lead", "pad", "vox", "fx"];
    UI.menu(x, y, roles.map((role) => ({ label: UI.ROLE_DE[role] + "-Spur", act: () => UI.edit("Spur hinzufügen", (s) => {
      const tr = Song().addTrack(s, { name: UI.ROLE_DE[role], role, kind: role === "drums" || role === "perc" ? "drums" : "notes", index: S.selTrack ? s.tracks.findIndex((t) => t.id === S.selTrack) + 1 : undefined });
      if (tr) { if (UI.initDevice) UI.initDevice(tr); S.selTrack = tr.id; }
    }) })));
  };

  /* ---------- Lineal ---------- */
  function drawRuler() {
    const cv = $("cvRuler"), { c, w, h } = UI.fitCanvas(cv);
    c.fillStyle = UI.col("panel2"); c.fillRect(0, 0, w, h);
    const spb = UI.SPB(), barPx = spb * pps();
    let every = 1; while (barPx * every < 44) every *= 2;
    const t0 = S.scrollX, t1 = xToT(w);
    // Loop-Bereich
    if (S.loop.end > S.loop.start) {
      const x0 = tToX(S.loop.start), x1 = tToX(S.loop.end);
      c.fillStyle = S.loop.on ? UI.alpha(UI.col("accent-hex"), 0.45) : "rgba(255,255,255,0.10)";
      c.fillRect(x0, 17, x1 - x0, h - 17);
    }
    c.font = "11px " + UI.col("mono");
    c.textBaseline = "middle";
    for (let b = Math.floor(t0 / spb); b * spb <= t1; b++) {
      const x = Math.round(tToX(b * spb)) + 0.5;
      const major = b % every === 0;
      c.strokeStyle = major ? UI.col("line-strong") : UI.col("line");
      c.beginPath(); c.moveTo(x, major ? 18 : h - 6); c.lineTo(x, h); c.stroke();
      if (major) { c.fillStyle = UI.col("text-dim"); c.fillText(String(b + 1), x + 4, 26); }
    }
    // Marker, Tempo, Tonart (obere Zeile)
    const s = S.song;
    c.font = "11px " + UI.col("sans");
    (s.markers || []).forEach((m) => {
      const x = tToX(m.t); if (x < -200 || x > w) return;
      const lbl = m.label || m.kind || "Marker", tw = c.measureText(lbl).width + 10;
      c.fillStyle = UI.alpha(markerCol(m.kind), 0.9); UI.roundRect(c, x, 1, tw, 15, 3); c.fill();
      c.fillStyle = "#101114"; c.fillText(lbl, x + 5, 9);
    });
    c.font = "10px " + UI.col("mono");
    (s.tempo || []).forEach((p, i) => { if (!i) return; const x = tToX(p.t); if (x < 0 || x > w) return; c.fillStyle = UI.col("warn"); c.fillText("♩" + Math.round(p.bpm) + (p.ramp ? "↗" : ""), x + 3, 26); c.fillRect(x, 17, 1.5, h - 17); });
    (s.keys || []).forEach((k, i) => { if (!i) return; const x = tToX(k.t); if (x < 0 || x > w) return; c.fillStyle = UI.col("info"); c.fillText(UI.keyLabel(k), x + 3, h - 4); c.fillRect(x, 17, 1.5, h - 17); });
    c.fillStyle = UI.col("line-strong"); c.fillRect(0, h - 1, w, 1);
  }
  const MCOL = { intro: "#7fb3ff", build: "#ffc65c", main: "#6ee7a8", break: "#c9a7ff", solo: "#ff9f7a", peak: "#ff6b8a", outro: "#9fb0c3" };
  const markerCol = (k) => MCOL[k] || "#b9c2cf";

  let rd = null;
  function rulerDown(e) {
    if (e.button === 2) return;
    const r = e.currentTarget.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
    if (y < 17) {   // Markerzeile: Klick springt zum Marker bzw. setzt Cursor
      const m = markerHit(x);
      UI.seek(m ? m.t : UI.snapT(xToT(x)));
      return;
    }
    e.currentTarget.setPointerCapture(e.pointerId);
    rd = { x0: x, t0: UI.snapT(xToT(x)), moved: false, pid: e.pointerId };
  }
  function rulerMove(e) {
    if (!rd || e.pointerId !== rd.pid) return;
    const r = e.currentTarget.getBoundingClientRect(), x = e.clientX - r.left;
    if (!rd.moved && Math.abs(x - rd.x0) < 4) return;
    rd.moved = true;
    const t = UI.snapT(xToT(x));
    S.loop.start = Math.min(rd.t0, t); S.loop.end = Math.max(rd.t0, t);
    S.loop.on = S.loop.end > S.loop.start;
    drawRuler(); drawMain();
  }
  function rulerUp(e) {
    if (!rd || e.pointerId !== rd.pid) return;
    const d = rd; rd = null;
    if (d.moved) UI.setLoop(S.loop.on, S.loop.start, S.loop.end);
    else UI.seek(d.t0);
  }
  function markerHit(x) {
    const c = $("cvRuler").getContext("2d");
    c.font = "11px " + UI.col("sans");
    return (S.song.markers || []).find((m) => { const mx = tToX(m.t); return x >= mx && x <= mx + c.measureText(m.label || m.kind || "Marker").width + 10; });
  }
  function rulerMenu(e) {
    e.preventDefault();
    const r = e.currentTarget.getBoundingClientRect(), x = e.clientX - r.left, t = UI.snapT(xToT(x)), s = S.song;
    const m = markerHit(x);
    UI.menu(e.clientX, e.clientY, [
      { label: "Marker hier einfügen", act: async () => { const n = await UI.ask("Marker", "Bezeichnung", "Teil"); if (n) UI.edit("Marker einfügen", () => { s.markers = s.markers || []; s.markers.push({ t, label: n, kind: "main" }); s.markers.sort((a, b) => a.t - b.t); }, { mix: false }); } },
      m && { label: "Marker „" + (m.label || "") + "“ umbenennen", act: async () => { const n = await UI.ask("Marker umbenennen", "Bezeichnung", m.label); if (n) UI.edit("Marker umbenennen", () => { m.label = n; }, { mix: false }); } },
      m && { label: "Marker löschen", icon: "trash", act: () => UI.edit("Marker löschen", () => { s.markers.splice(s.markers.indexOf(m), 1); }, { mix: false }) },
      { sep: true },
      { label: "Tempowechsel hier …", act: () => UI.editTempo(t) },
      { label: "Tonartwechsel hier …", act: () => UI.editKey(t) },
      { sep: true },
      { label: "Loop-Bereich: 4 Takte ab hier", act: () => UI.setLoop(true, t, t + UI.SPB() * 4) },
      { label: "Szene aus Loop-Bereich", icon: "scenes", disabled: !(S.loop.end > S.loop.start), act: () => UI.sceneFromLoop() },
      { label: "Songlänge …", act: async () => { const n = await UI.ask("Songlänge", "Takte", String(s.lengthBars || 64)); const b = parseInt(n, 10); if (b > 0) UI.edit("Songlänge", () => Song().setLength(s, b)); } }
    ]);
  }
  UI.sceneFromLoop = async function () {
    if (!(S.loop.end > S.loop.start)) return UI.status("Erst einen Loop-Bereich im Lineal aufziehen.", "warn");
    const n = await UI.ask("Szene aus Bereich", "Name der Szene", "Szene " + ((S.song.scenes || []).length + 1));
    if (n) UI.edit("Szene erzeugen", (s) => Song().sceneFromRange(s, S.loop.start, S.loop.end, n), { views: ["scenes"] });
  };

  /* ---------- Haupt-Canvas ---------- */
  function drawMain() {
    const cv = $("cvArr"), { c, w, h } = UI.fitCanvas(cv);
    const s = S.song, spb = UI.SPB(), p = pps();
    c.fillStyle = UI.col("bg"); c.fillRect(0, 0, w, h);
    const t0 = S.scrollX, t1 = xToT(w), lenT = Song().lengthSteps(s);
    // Zeilenhintergründe
    L.rows.forEach((r) => {
      const y = r.y - S.scrollY; if (y > h || y + r.h < 0) return;
      c.fillStyle = r.type === "track" ? (r.id === S.selTrack ? UI.col("row-sel") : UI.col("row")) : UI.col("row-alt");
      c.fillRect(0, y, w, r.h);
      c.fillStyle = UI.col("line"); c.fillRect(0, y + r.h - 1, w, 1);
    });
    // Songende abdunkeln
    const xe = tToX(lenT);
    if (xe < w) { c.fillStyle = "rgba(0,0,0,0.28)"; c.fillRect(Math.max(0, xe), 0, w, h); }
    // Raster
    const lines = (step, col) => { if (step * p < 6) return; c.fillStyle = col; for (let t = Math.ceil(t0 / step) * step; t <= t1; t += step) c.fillRect(Math.round(tToX(t)), 0, 1, h); };
    if (S.snap > 0 && S.snap < 4) lines(S.snap, UI.col("grid-fine"));
    lines(4, UI.col("grid"));
    lines(spb, UI.col("line-strong"));
    // Loop-Bereich
    if (S.loop.on) { c.fillStyle = UI.alpha(UI.col("accent-hex"), 0.06); c.fillRect(tToX(S.loop.start), 0, (S.loop.end - S.loop.start) * p, h); }
    // Marker-Linien
    c.fillStyle = "rgba(255,255,255,0.08)";
    (s.markers || []).forEach((m) => { const x = tToX(m.t); if (x >= 0 && x <= w) c.fillRect(Math.round(x), 0, 1, h); });
    // Clips + Automation
    const D = drag && drag.moved ? drag : null;
    L.rows.forEach((r) => {
      const y = r.y - S.scrollY; if (y > h || y + r.h < 0) return;
      if (r.type === "track") drawTrackClips(c, r, y, w, t0, t1, D);
      else if (r.type === "auto") drawLane(c, laneOf(r.owner, r.target), y + 2, r.h - 4, w, r.master ? UI.col("accent-hex") : UI.trackColor(r.owner), tToX, xToT, r);
      else if (r.type === "master") { c.fillStyle = UI.col("text-faint"); c.font = "11px " + UI.col("sans"); c.textBaseline = "middle"; c.fillText("Master-Automation über „A“ im Spurkopf", 8, y + r.h / 2); }
    });
    if (D && (D.kind === "move" || D.kind === "resize")) drawGhosts(c, D);
    // Auswahlrechteck
    if (drag && drag.kind === "marquee" && drag.moved) {
      const x = Math.min(drag.x0, drag.x1), y = Math.min(drag.y0, drag.y1);
      c.fillStyle = UI.alpha(UI.col("accent-hex"), 0.12); c.strokeStyle = UI.col("accent-hex");
      c.fillRect(x, y, Math.abs(drag.x1 - drag.x0), Math.abs(drag.y1 - drag.y0));
      c.strokeRect(x + 0.5, y + 0.5, Math.abs(drag.x1 - drag.x0), Math.abs(drag.y1 - drag.y0));
    }
  }
  function drawTrackClips(c, r, y, w, t0, t1, D) {
    const tr = r.tr, clips = tr.clips || [];
    if (!clips.length) return;
    let evs = [];
    try { evs = Song().eventsBetween(S.song, tr, Math.max(0, t0), t1); } catch (e) { /* Vorschau optional */ }
    const byClip = new Map();
    evs.forEach((ev) => { const id = ev.clip && ev.clip.id ? ev.clip.id : ev.clip; if (!byClip.has(id)) byClip.set(id, []); byClip.get(id).push(ev); });
    clips.forEach((cl) => {
      if (cl.start > t1 || cl.start + cl.len < t0) return;
      const ghosted = D && D.ids && D.ids.has(cl.id) && !D.alt;
      drawClip(c, tr, cl, tToX(cl.start), y + 1, cl.len * pps(), r.h - 3, byClip.get(cl.id) || [], ghosted ? 0.35 : 1);
    });
  }
  function drawClip(c, tr, cl, x, y, w, h, evs, alpha) {
    const col = UI.trackColor(tr), sel = S.selClips.has(cl.id), pool = S.song.pool[cl.pool];
    const editing = S.edit && S.edit.clipId === cl.id;
    c.save();
    c.globalAlpha = alpha;
    UI.roundRect(c, x + 0.5, y + 0.5, Math.max(2, w - 1), h - 1, 4);
    c.fillStyle = UI.alpha(col, 0.22); c.fill();
    c.lineWidth = sel ? 1.6 : 1;
    c.strokeStyle = sel ? "#ffffff" : UI.alpha(col, 0.75); c.stroke();
    c.save(); c.clip();
    const hh = Math.min(15, h * 0.35);
    c.fillStyle = UI.alpha(col, sel ? 0.95 : 0.75); c.fillRect(x, y, w, hh);
    // Loop-Grenzen
    if (pool && pool.len > 0 && cl.len > pool.len) {
      c.fillStyle = "rgba(0,0,0,0.35)";
      for (let k = pool.len - (cl.offset || 0) % pool.len; k < cl.len; k += pool.len) c.fillRect(x + k * pps(), y + hh, 1, h - hh);
    }
    // Name + Verknüpfung
    if (w > 18 && hh >= 9) {
      const users = UI.poolUsers(cl.pool);
      c.fillStyle = "#0e0f12"; c.font = (hh >= 13 ? "11px " : "9px ") + UI.col("sans"); c.textBaseline = "middle";
      c.fillText((users > 1 ? "⧉ " : "") + (cl.name || UI.poolName(cl.pool)), x + 5, y + hh / 2 + 0.5);
    }
    // Mini-Notenvorschau
    const by = y + hh + 2, bh = h - hh - 4;
    if (bh > 4 && evs.length) {
      let lo = 127, hi = 0;
      const drum = UI.isDrum(tr);
      if (drum) { lo = 0; hi = 5; } else evs.forEach((ev) => { lo = Math.min(lo, ev.note); hi = Math.max(hi, ev.note); });
      if (hi - lo < 6) { const m = (hi + lo) / 2; lo = m - 3; hi = m + 3; }
      const nh = Math.max(1.5, Math.min(4, bh / (hi - lo + 1)));
      c.fillStyle = UI.alpha("#ffffff", 0.82);
      evs.forEach((ev) => {
        const nx = tToX(ev.t), nw = Math.max(1.5, (ev.len || 0.25) * pps() - 0.5);
        const ny = by + (1 - (ev.note - lo) / (hi - lo)) * (bh - nh);
        c.globalAlpha = alpha * (0.45 + 0.55 * clamp(ev.vel == null ? 1 : ev.vel, 0, 1));
        c.fillRect(nx, ny, drum ? Math.min(nw, 3) : nw, nh);
      });
    }
    c.restore();
    if (editing) { c.strokeStyle = UI.col("accent-hex"); c.setLineDash([3, 3]); c.strokeRect(x + 2.5, y + 2.5, w - 5, h - 5); c.setLineDash([]); }
    c.restore();
  }
  function drawGhosts(c, D) {
    D.items.forEach((it) => {
      const cl = it.clip;
      let st = cl.start, len = cl.len, ri = it.row;
      if (D.kind === "move") { st = cl.start + D.dt; ri = it.row + (D.dRow || 0); }
      else if (D.edge === "l") { st = Math.min(cl.start + D.dt, cl.start + cl.len - 1); len = cl.len - (st - cl.start); }
      else len = Math.max(1, cl.len + D.dt);
      const tRows = L.rows.filter((x) => x.type === "track"), r = tRows[clamp(ri, 0, tRows.length - 1)];
      if (!r) return;
      const y = r.y - S.scrollY;
      drawClip(c, r.tr, cl, tToX(st), y + 1, len * pps(), r.h - 3, [], 0.85);
    });
  }
  // Automationskurve (gemeinsam für Arrangement und Automation-Tab)
  function drawLane(c, lane, y, h, w, col, tX, xT, r) {
    c.save();
    c.beginPath(); c.rect(0, y, w, h); c.clip();
    c.fillStyle = "rgba(255,255,255,0.04)"; c.fillRect(0, y + h / 2, w, 1);
    if (!lane || !lane.points || !lane.points.length) {
      c.fillStyle = UI.col("text-faint"); c.font = "11px " + UI.col("sans"); c.textBaseline = "middle";
      c.fillText("Klicken, um Automationspunkte zu setzen · " + (r ? UI.autoLabel(r.owner, r.master, r.target) : ""), 8, y + h / 2);
      c.restore(); return;
    }
    const vy = (v) => y + 3 + (1 - clamp(v, 0, 1)) * (h - 6);
    c.beginPath();
    for (let x = 0; x <= w + 3; x += 3) { const v = Song().autoValue(lane, xT(x)); x ? c.lineTo(x, vy(v)) : c.moveTo(x, vy(v)); }
    c.strokeStyle = col; c.lineWidth = 1.6; c.stroke();
    c.lineTo(w + 3, y + h); c.lineTo(0, y + h); c.closePath();
    c.fillStyle = UI.alpha(col, 0.12); c.fill();
    lane.points.forEach((pt) => {
      const x = tX(pt.t); if (x < -6 || x > w + 6) return;
      c.beginPath(); c.arc(x, vy(pt.v), pt === selPt ? 5 : 3.5, 0, Math.PI * 2);
      c.fillStyle = pt === selPt ? "#ffffff" : col; c.fill();
      c.strokeStyle = "#0e0f12"; c.lineWidth = 1; c.stroke();
    });
    c.restore();
  }
  UI.drawLane = drawLane;
  let selPt = null;
  // Lane-Bedienung: Punkt setzen/ziehen/löschen
  function ptAt(lane, ctx) {
    if (!lane || !lane.points) return null;
    const vy = (v) => ctx.top + 3 + (1 - v) * (ctx.h - 6);
    let best = null, bd = 10;
    lane.points.forEach((p) => { const d = Math.hypot(ctx.tX(p.t) - ctx.x, vy(p.v) - ctx.y); if (d < bd) { bd = d; best = p; } });
    return best;
  }
  function laneValue(y, top, h) { return clamp(1 - (y - top - 3) / (h - 6), 0, 1); }
  UI.laneDown = function (e, ctx) {   // ctx: { owner, target, top, h, x, y, tX, xT }
    const lane = laneOf(ctx.owner, ctx.target);
    const pt = ptAt(lane, ctx);
    if (e.button === 2 || (pt && e.altKey)) {
      if (pt && e.altKey) { UI.edit("Punkt löschen", () => Song().removePoint(lane, pt), { views: ["arrange", "auto"] }); return null; }
      return null;
    }
    if (pt) { selPt = pt; return { kind: "pt", lane, pt, ctx, moved: false }; }
    let np = null;
    UI.edit("Automationspunkt", () => { const ln = Song().lane(ctx.owner, ctx.target, true); np = Song().setPoint(ln, UI.snapT(ctx.xT(ctx.x)), laneValue(ctx.y, ctx.top, ctx.h), S.autoCurve); }, { views: ["arrange", "heads", "auto"] });
    selPt = np;
    return np ? { kind: "pt", lane: laneOf(ctx.owner, ctx.target), pt: np, ctx, moved: true, created: true } : null;
  };
  UI.laneMove = function (d, x, y, fine) {
    const ctx = d.ctx;
    const t = fine ? Math.max(0, ctx.xT(x)) : UI.snapT(ctx.xT(x)), v = laneValue(y, ctx.top, ctx.h);
    UI.edit("Automationspunkt ziehen", () => {
      Song().removePoint(d.lane, d.pt);
      d.pt = Song().setPoint(d.lane, t, v, d.pt.curve);
    }, { key: "ptdrag", views: ["arrange", "auto"] });
    selPt = d.pt; d.moved = true;
  };
  UI.laneMenu = function (e, ctx) {
    const lane = laneOf(ctx.owner, ctx.target);
    if (!lane) return;
    const pt = ptAt(lane, ctx);
    if (!pt) return UI.menu(e.clientX, e.clientY, [{ label: "Alle Punkte dieses Ziels löschen", icon: "trash", act: () => UI.edit("Automation löschen", () => Song().removeLane(ctx.owner, ctx.target), { views: ["arrange", "heads", "auto"] }) }]);
    const setC = (cv) => () => UI.edit("Kurventyp", () => { pt.curve = cv; }, { views: ["arrange", "auto"] });
    UI.menu(e.clientX, e.clientY, [
      { label: "Kurve: Linear" + ((pt.curve || "lin") === "lin" ? " ✓" : ""), act: setC("lin") },
      { label: "Kurve: Exponentiell" + (pt.curve === "exp" ? " ✓" : ""), act: setC("exp") },
      { label: "Kurve: Halten" + (pt.curve === "hold" ? " ✓" : ""), act: setC("hold") },
      { sep: true },
      { label: "Punkt löschen", icon: "trash", act: () => UI.edit("Punkt löschen", () => Song().removePoint(lane, pt), { views: ["arrange", "auto"] }) }
    ]);
  };

  /* ---------- Overlay: Abspielmarke + Cursor ---------- */
  function drawOverlay() {
    const cv = $("cvArrOv"), { c, w, h } = UI.fitCanvas(cv);
    c.clearRect(0, 0, w, h);
    const xc = tToX(S.cursor);
    if (xc >= 0 && xc <= w) {
      c.fillStyle = UI.alpha(UI.col("accent-hex"), 0.9);
      c.beginPath(); c.moveTo(xc - 5, 18); c.lineTo(xc + 5, 18); c.lineTo(xc, 25); c.closePath(); c.fill();
      c.fillStyle = UI.alpha(UI.col("accent-hex"), 0.35); c.fillRect(Math.round(xc), RULER_H, 1, h);
    }
    const p = S.pos;
    if (S.playing && p && p.t != null && (S.mode === "song" || S.mode === "scene")) {
      const x = tToX(p.t);
      if (x >= 0 && x <= w) { c.fillStyle = UI.col("playhead"); c.fillRect(Math.round(x) - 0.5, 0, 1.5, h); }
    }
  }
  UI.on("pos", (p) => {
    if (S.view !== "arrange" || !$("cvArrOv")) return;
    // Mitlaufen: Seite weiterblättern
    if (S.playing && p && p.t != null && S.mode === "song" && !drag) {
      const w = $("cvArr").clientWidth, x = tToX(p.t);
      if (x > w * 0.92 || x < 0) { setScrollX(p.t - (w * 0.08) / pps()); }
    }
    drawOverlay();
  });
  UI.on("cursor", () => { drawOverlay(); });

  /* ---------- Scrollen / Zoomen ---------- */
  let syncingScroll = false;
  function setScrollX(t) {
    S.scrollX = Math.max(0, Math.min(t, totalSteps()));
    syncHScroll();
    UI.invalidate("arrange", "auto");
  }
  function syncHScroll() {
    const hs = $("hScroll"); if (!hs) return;
    $("hScrollIn").style.width = Math.ceil(totalSteps() * pps() + hs.clientWidth) + "px";
    syncingScroll = true;
    hs.scrollLeft = S.scrollX * pps();
    requestAnimationFrame(() => { syncingScroll = false; });
  }
  function setScrollY(y) {
    const max = Math.max(0, L.total + 40 - $("cvArr").clientHeight);
    S.scrollY = clamp(y, 0, max);
    $("heads").scrollTop = S.scrollY;
    UI.invalidate("arrange");
  }
  UI.zoomX = function (f, anchorX) {
    const w = $("cvArr").clientWidth, ax = anchorX == null ? w / 2 : anchorX, ta = xToT(ax);
    S.pxPerStep = clamp(S.pxPerStep * f, 0.4, 80);
    S.scrollX = Math.max(0, ta - ax / pps());
    syncHScroll();
    UI.invalidate("arrange", "auto");
  };
  UI.zoomY = function (f) { S.trackH = clamp(Math.round(S.trackH * f), 30, 160); UI.invalidate("arrange", "heads"); };
  UI.scrollToTime = (t) => setScrollX(t);
  function onWheel(e) {
    e.preventDefault();
    const r = $("cvArr").getBoundingClientRect();
    if (e.ctrlKey || e.metaKey) UI.zoomX(Math.exp(-e.deltaY * 0.0022), e.clientX - r.left);
    else if (e.altKey) UI.zoomY(Math.exp(-e.deltaY * 0.002));
    else if (e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) setScrollX(S.scrollX + (e.deltaX || e.deltaY) / pps());
    else setScrollY(S.scrollY + e.deltaY);
  }

  /* ---------- Clip-Bedienung ---------- */
  let drag = null;
  const pointers = new Map();
  let pinch = null;
  const trackRows = () => L.rows.filter((r) => r.type === "track");
  function hitClip(x, y) {
    const r = rowAt(y + S.scrollY);
    if (!r) return { row: null };
    if (r.type !== "track") return { row: r };
    const t = xToT(x);
    const cl = (r.tr.clips || []).find((c) => t >= c.start && t < c.start + c.len);
    let edge = null;
    if (cl) {
      const x0 = tToX(cl.start), x1 = tToX(cl.start + cl.len);
      if (x1 - x0 > 18) { if (x - x0 < EDGE) edge = "l"; else if (x1 - x < EDGE) edge = "r"; }
    }
    return { row: r, clip: cl, edge, t };
  }
  function localXY(e) { const r = $("cvArr").getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; }
  function arrDown(e) {
    S.focus = "arrange";
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size === 2) {   // Pinch-Zoom
      const [a, b] = [...pointers.values()];
      pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), pps: S.pxPerStep, mid: (a.x + b.x) / 2 };
      drag = null; UI.invalidate("arrange");
      return;
    }
    if (e.button === 1) return;
    const { x, y } = localXY(e);
    const h = hitClip(x, y);
    $("cvArr").focus({ preventScroll: true });
    try { $("cvArr").setPointerCapture(e.pointerId); } catch (x2) { /* */ }
    if (h.row && h.row.type === "auto") {
      if (e.button === 2) return;
      const top = h.row.y - S.scrollY;
      const d = UI.laneDown(e, { owner: h.row.owner, target: h.row.target, top, h: h.row.h, x, y, tX: tToX, xT: xToT });
      if (d) drag = Object.assign(d, { pid: e.pointerId });
      UI.invalidate("arrange");
      return;
    }
    if (e.button === 2) {
      if (h.clip && !S.selClips.has(h.clip.id)) { S.selClips.clear(); S.selClips.add(h.clip.id); UI.invalidate("arrange"); }
      return;
    }
    if (h.row && h.row.type === "track" && h.row.id !== S.selTrack) UI.selectTrack(h.row.id);
    if (h.clip) {
      const multi = e.shiftKey || e.ctrlKey || e.metaKey;
      let toggleOff = false;
      if (multi) { if (S.selClips.has(h.clip.id)) toggleOff = true; else S.selClips.add(h.clip.id); }
      else if (!S.selClips.has(h.clip.id)) { S.selClips.clear(); S.selClips.add(h.clip.id); }
      const tRows = trackRows();
      const items = [...S.selClips].map((id) => { const f = Song().findClip(S.song, id); return f ? { clip: f.clip, tr: f.track, row: tRows.findIndex((r) => r.id === f.track.id) } : null; }).filter(Boolean);
      drag = { kind: h.edge ? "resize" : "move", edge: h.edge, clip: h.clip, ids: new Set(items.map((i) => i.clip.id)), items, x0: x, y0: y, t0: xToT(x), dt: 0, dRow: 0,
        row0: tRows.findIndex((r) => r.id === h.row.id), alt: e.altKey, moved: false, toggleOff, pid: e.pointerId, touch: e.pointerType === "touch" };
      UI.emit("clipsel");
      UI.invalidate("arrange");
      return;
    }
    // leere Fläche
    if (!(e.shiftKey || e.ctrlKey || e.metaKey) && S.selClips.size) { S.selClips.clear(); UI.emit("clipsel"); }
    drag = e.pointerType === "touch"
      ? { kind: "pan", x0: e.clientX, y0: e.clientY, sx: S.scrollX, sy: S.scrollY, moved: false, pid: e.pointerId, t: UI.snapT(xToT(x)) }
      : { kind: "marquee", x0: x, y0: y, x1: x, y1: y, moved: false, pid: e.pointerId, t: UI.snapT(xToT(x)), base: new Set(S.selClips) };
    UI.invalidate("arrange");
  }
  function arrMove(e) {
    if (pointers.has(e.pointerId)) pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinch && pointers.size >= 2) {
      const [a, b] = [...pointers.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      const r = $("cvArr").getBoundingClientRect();
      const ta = xToT(pinch.mid - r.left);
      S.pxPerStep = clamp(pinch.pps * (d / Math.max(10, pinch.d)), 0.4, 80);
      S.scrollX = Math.max(0, ta - (pinch.mid - r.left) / pps());
      syncHScroll(); UI.invalidate("arrange", "auto");
      return;
    }
    const cv = $("cvArr");
    const { x, y } = localXY(e);
    if (!drag || e.pointerId !== drag.pid) {   // Cursor-Form
      const h = hitClip(x, y);
      cv.style.cursor = h.row && h.row.type === "auto" ? "crosshair" : h.edge ? "ew-resize" : h.clip ? "grab" : "default";
      return;
    }
    if (!drag.moved && Math.hypot(x - (drag.x0 || x), y - (drag.y0 || y)) < 4 && drag.kind !== "pt" && drag.kind !== "pan") return;
    if (drag.kind === "pt") { UI.laneMove(drag, x, y, e.shiftKey); return; }
    if (drag.kind === "pan") {
      const dx = e.clientX - drag.x0, dy = e.clientY - drag.y0;
      if (!drag.moved && Math.hypot(dx, dy) < 6) return;
      drag.moved = true;
      S.scrollX = Math.max(0, drag.sx - dx / pps()); syncHScroll();
      setScrollY(drag.sy - dy);
      return;
    }
    drag.moved = true;
    if (drag.kind === "marquee") {
      drag.x1 = x; drag.y1 = y;
      const ta = xToT(Math.min(drag.x0, x)), tb = xToT(Math.max(drag.x0, x));
      const ya = Math.min(drag.y0, y) + S.scrollY, yb = Math.max(drag.y0, y) + S.scrollY;
      S.selClips = new Set(drag.base);
      L.rows.forEach((r) => {
        if (r.type !== "track" || r.y + r.h < ya || r.y > yb) return;
        (r.tr.clips || []).forEach((cl) => { if (cl.start < tb && cl.start + cl.len > ta) S.selClips.add(cl.id); });
      });
      UI.invalidate("arrange");
      return;
    }
    const raw = xToT(x) - drag.t0;
    drag.dt = S.snap > 0 ? Math.round(raw / S.snap) * S.snap : raw;
    if (drag.kind === "move") {
      const minStart = Math.min.apply(null, drag.items.map((i) => i.clip.start));
      if (minStart + drag.dt < 0) drag.dt = -minStart;
      if (drag.items.length === 1) {
        const r = rowAt(y + S.scrollY), tRows = trackRows();
        const ri = r && r.type === "track" ? tRows.findIndex((q) => q.id === r.id) : -1;
        const src = drag.items[0];
        drag.dRow = ri >= 0 && tRows[ri].tr.kind === src.tr.kind ? ri - src.row : 0;
      }
      drag.alt = e.altKey || drag.alt;
    }
    UI.invalidate("arrange");
  }
  function arrUp(e) {
    pointers.delete(e.pointerId);
    if (pinch) { if (pointers.size < 2) pinch = null; return; }
    if (!drag || e.pointerId !== drag.pid) return;
    const d = drag; drag = null;
    const s = S.song;
    if (d.kind === "pt") { UI.invalidate("arrange", "auto"); return; }
    if (d.kind === "pan") { if (!d.moved) UI.seek(d.t); return; }
    if (d.kind === "marquee") { if (!d.moved) UI.seek(d.t); UI.emit("clipsel"); UI.invalidate("arrange"); return; }
    if (!d.moved) {
      if (d.toggleOff) { S.selClips.delete(d.clip.id); UI.emit("clipsel"); }
      else if (!(e.shiftKey || e.ctrlKey || e.metaKey) && S.selClips.size > 1) { S.selClips.clear(); S.selClips.add(d.clip.id); UI.emit("clipsel"); }
      UI.openClip(d.clip.id, true);
      UI.invalidate("arrange");
      return;
    }
    if (!d.dt && !d.dRow) { UI.invalidate("arrange"); return; }
    if (d.kind === "move") {
      const tRows = trackRows();
      const order = d.items.slice().sort((a, b) => (d.dt > 0 ? b.clip.start - a.clip.start : a.clip.start - b.clip.start));
      UI.edit(d.alt ? "Clips kopieren" : "Clips verschieben", () => {
        const newSel = new Set();
        order.forEach((it) => {
          const target = d.dRow ? tRows[it.row + d.dRow] : null;
          const o = { start: Math.max(0, it.clip.start + d.dt) };
          if (target && target.id !== it.tr.id) o.trackId = target.id;
          if (d.alt) { const nc = Song().duplicateClip(s, it.clip.id, Object.assign({ linked: true }, o)); if (nc) newSel.add(nc.id); }
          else { Song().moveClip(s, it.clip.id, o); newSel.add(it.clip.id); }
        });
        S.selClips = newSel;
      }, { views: ["arrange", "scenes"] });
    } else {
      const cl = d.clip;
      UI.edit("Clip-Länge", () => {
        if (d.edge === "l") { const st = Math.min(cl.start + d.dt, cl.start + cl.len - 1); Song().resizeClip(s, cl.id, { start: Math.max(0, st), len: cl.len - (Math.max(0, st) - cl.start) }); }
        else Song().resizeClip(s, cl.id, { len: Math.max(S.snap > 0 ? S.snap : 1, cl.len + d.dt) });
      }, { views: ["arrange", "piano"] });
    }
  }
  function arrDbl(e) {
    const { x, y } = localXY(e), h = hitClip(x, y);
    if (h.clip) { UI.openClip(h.clip.id); UI.showDock("piano"); return; }
    if (h.row && h.row.type === "track") newClipAt(h.row.tr, xToT(x));
  }
  function newClipAt(tr, t) {
    const spb = UI.SPB(), st = Math.floor(t / spb) * spb;
    let cl = null;
    UI.edit("Neuer Clip", () => { cl = Song().addClip(S.song, tr.id, { start: st, len: spb * 2 }); }, { views: ["arrange", "scenes"] });
    if (cl) { S.selClips = new Set([cl.id]); UI.openClip(cl.id); UI.showDock("piano"); }
  }
  UI.openClip = function (clipId, quiet) {
    const f = Song().findClip(S.song, clipId);
    if (!f) return;
    S.edit = { trackId: f.track.id, poolId: f.clip.pool, clipId };
    if (S.selTrack !== f.track.id) { S.selTrack = f.track.id; UI.emit("select"); UI.invalidate("heads", "device", "mixer"); }
    UI.emit("edit");
    UI.invalidate("piano", "arrange");
    if (!quiet) UI.status("Clip „" + (f.clip.name || f.clip.pool) + "“ im Piano-Roll");
  };
  function arrMenu(e) {
    e.preventDefault();
    const { x, y } = localXY(e), h = hitClip(x, y);
    if (h.row && h.row.type === "auto") return UI.laneMenu(e, { owner: h.row.owner, target: h.row.target, top: h.row.y - S.scrollY, h: h.row.h, x, y, tX: tToX, xT: xToT });
    clipMenu(e.clientX, e.clientY, h);
  }
  function clipMenu(cx, cy, h) {
    const s = S.song, hasGen = !!(IG.Generator && IG.Generator.regenerate);
    if (h.clip) {
      if (!S.selClips.has(h.clip.id)) { S.selClips = new Set([h.clip.id]); UI.invalidate("arrange"); }
      const cl = h.clip, linked = UI.poolUsers(cl.pool) > 1, tSplit = UI.snapT(h.t);
      UI.menu(cx, cy, [
        { label: "Im Piano-Roll öffnen", icon: "piano", act: () => { UI.openClip(cl.id); UI.showDock("piano"); } },
        { label: "Hier teilen", key: "Strg+E", disabled: !(tSplit > cl.start && tSplit < cl.start + cl.len), act: () => UI.edit("Clip teilen", () => Song().splitClip(s, cl.id, tSplit)) },
        { label: "Duplizieren", icon: "copy", key: "Strg+D", act: duplicateSel },
        { label: "Kopieren", key: "Strg+C", act: copySel },
        { label: "Eigenständig machen", icon: "link", disabled: !linked, act: () => UI.edit("Eigenständig machen", () => Song().unlinkClip(s, cl.id)) },
        { sep: true },
        { label: "Neu würfeln", icon: "dice", disabled: !hasGen, act: () => UI.regen({ track: h.row.id, clip: cl.id, mode: "new" }, "Clip neu würfeln") },
        { label: "Variation", disabled: !hasGen, act: () => UI.regen({ track: h.row.id, clip: cl.id, mode: "variation" }, "Clip-Variation") },
        { label: "Als Szene", icon: "scenes", act: () => UI.edit("Szene aus Clip", () => Song().sceneFromRange(s, cl.start, cl.start + cl.len, cl.name || "Szene " + ((s.scenes || []).length + 1)), { views: ["scenes"] }) },
        { label: "Loop über Clip", icon: "loop", act: () => UI.setLoop(true, cl.start, cl.start + cl.len) },
        { label: "Umbenennen", act: async () => { const n = await UI.ask("Clip umbenennen", "Name", cl.name || ""); if (n != null) UI.edit("Clip umbenennen", () => { cl.name = n || undefined; }, { mix: false }); } },
        { sep: true },
        { label: "Löschen", icon: "trash", key: "Entf", act: deleteSel }
      ]);
    } else if (h.row && h.row.type === "track") {
      const t = UI.snapT(h.t, "floor");
      UI.menu(cx, cy, [
        { label: "Neuer Clip hier", icon: "plus", act: () => newClipAt(h.row.tr, t) },
        { label: "Einfügen", key: "Strg+V", disabled: !UI.clipboard, act: () => { UI.seek(t); paste(); } },
        { sep: true },
        { label: "Bereich neu würfeln (Loop)", icon: "dice", disabled: !hasGen || !(S.loop.end > S.loop.start), act: () => UI.regen({ track: h.row.id, range: { t0: S.loop.start, t1: S.loop.end }, mode: "new" }, "Bereich neu würfeln") },
        { label: "Szene aus Loop-Bereich", icon: "scenes", disabled: !(S.loop.end > S.loop.start), act: UI.sceneFromLoop }
      ]);
    }
  }
  /* ---------- Clip-Befehle (Tastatur + Menü) ---------- */
  function selItems() {
    return [...S.selClips].map((id) => Song().findClip(S.song, id)).filter(Boolean);
  }
  function deleteSel() {
    const it = selItems(); if (!it.length) return;
    UI.edit(it.length > 1 ? it.length + " Clips löschen" : "Clip löschen", () => { it.forEach((f) => Song().removeClip(S.song, f.clip.id)); S.selClips.clear(); }, { views: ["arrange", "scenes", "piano"] });
  }
  function duplicateSel() {
    const it = selItems(); if (!it.length) return;
    const a = Math.min.apply(null, it.map((f) => f.clip.start)), b = Math.max.apply(null, it.map((f) => f.clip.start + f.clip.len)), span = b - a;
    UI.edit("Duplizieren", () => {
      const ns = new Set();
      it.sort((x, y) => y.clip.start - x.clip.start).forEach((f) => { const c = Song().duplicateClip(S.song, f.clip.id, { start: f.clip.start + span, linked: true }); if (c) ns.add(c.id); });
      S.selClips = ns;
    }, { views: ["arrange", "scenes"] });
  }
  function copySel() {
    const it = selItems(); if (!it.length) return;
    const a = Math.min.apply(null, it.map((f) => f.clip.start));
    UI.clipboard = { type: "clips", items: it.map((f) => ({ trackId: f.track.id, kind: f.track.kind, pool: f.clip.pool, len: f.clip.len, offset: f.clip.offset || 0, name: f.clip.name, rel: f.clip.start - a })) };
    UI.status(it.length + " Clip(s) kopiert");
  }
  function paste() {
    const cb = UI.clipboard; if (!cb || cb.type !== "clips") return;
    const s = S.song, at = UI.snapT(S.cursor);
    const single = new Set(cb.items.map((i) => i.trackId)).size === 1;
    UI.edit("Einfügen", () => {
      const ns = new Set();
      cb.items.forEach((i) => {
        let tid = single && S.selTrack ? S.selTrack : i.trackId;
        const tr = UI.track(tid);
        if (!tr || tr.kind !== i.kind || !s.pool[i.pool]) tid = UI.track(i.trackId) ? i.trackId : null;
        if (!tid) return;
        const c = Song().addClip(s, tid, { pool: i.pool, start: at + i.rel, len: i.len, offset: i.offset, name: i.name });
        if (c) ns.add(c.id);
      });
      S.selClips = ns;
    }, { views: ["arrange", "scenes"] });
  }
  function splitAtCursor() {
    const it = selItems().filter((f) => S.cursor > f.clip.start && S.cursor < f.clip.start + f.clip.len);
    if (!it.length) return UI.status("Cursor liegt in keinem gewählten Clip.", "warn");
    UI.edit("Clip teilen", () => it.forEach((f) => Song().splitClip(S.song, f.clip.id, S.cursor)));
  }

  /* ---------- Automation-Tab (größerer Kurveneditor) ---------- */
  const A = { owner: null, target: "volume" };
  function buildAutoPane() {
    $("paneAuto").innerHTML = `<div class="pane-tb"><label class="fld-i">Quelle <select id="autoOwner" aria-label="Spur"></select></label>` +
      `<label class="fld-i">Ziel <select id="autoTarget" aria-label="Automationsziel"></select></label>` +
      `<label class="fld-i">Neue Punkte <select id="autoCurve"><option value="lin">Linear</option><option value="exp">Exponentiell</option><option value="hold">Halten</option></select></label>` +
      `<button class="btn sm" id="autoShow" data-ico="arrange">Im Arrangement zeigen</button>` +
      `<button class="btn sm" id="autoClear" data-ico="trash">Löschen</button>` +
      `<span class="hint">Klick: Punkt setzen · Ziehen: verschieben (Shift: frei) · Alt+Klick: löschen · Rechtsklick: Kurventyp</span></div>` +
      `<div class="auto-wrap"><canvas id="cvAuto" tabindex="0" aria-label="Automationskurve"></canvas></div>`;
    UI.fillIcons($("paneAuto"));
    const on = (id, ev, fn) => $(id).addEventListener(ev, UI.guard(fn));
    on("autoOwner", "change", (e) => { A.owner = e.target.value; A.target = (ownerOf(A.owner).automation || [])[0] ? ownerOf(A.owner).automation[0].target : "volume"; renderAuto(); });
    on("autoTarget", "change", (e) => { A.target = e.target.value; renderAuto(); });
    on("autoCurve", "change", (e) => { S.autoCurve = e.target.value; });
    on("autoShow", "click", () => { S.autoOpen[A.owner] = A.target; UI.showView("arrange"); UI.invalidate("arrange", "heads"); });
    on("autoClear", "click", () => { const o = ownerOf(A.owner); if (laneOf(o, A.target)) UI.edit("Automation löschen", () => Song().removeLane(o, A.target), { views: ["auto", "arrange", "heads"] }); });
    const cv = $("cvAuto");
    let ad = null;
    const ctxFor = (e) => { const r = cv.getBoundingClientRect(); return { owner: ownerOf(A.owner), target: A.target, top: 4, h: cv.clientHeight - 8, x: e.clientX - r.left, y: e.clientY - r.top, tX: tToX, xT: xToT }; };
    cv.addEventListener("pointerdown", UI.guard((e) => {
      if (e.button === 2) return;
      cv.setPointerCapture(e.pointerId);
      const d = UI.laneDown(e, ctxFor(e));
      ad = d ? Object.assign(d, { pid: e.pointerId }) : null;
      renderAuto();
    }));
    cv.addEventListener("pointermove", UI.guard((e) => { if (ad && e.pointerId === ad.pid) { const c = ctxFor(e); UI.laneMove(ad, c.x, c.y, e.shiftKey); } }));
    cv.addEventListener("pointerup", () => { ad = null; });
    cv.addEventListener("contextmenu", (e) => { e.preventDefault(); UI.laneMenu(e, ctxFor(e)); });
    cv.addEventListener("wheel", (e) => { if (e.ctrlKey || e.metaKey) { e.preventDefault(); const r = cv.getBoundingClientRect(); UI.zoomX(Math.exp(-e.deltaY * 0.0022), e.clientX - r.left); } else if (Math.abs(e.deltaX) > Math.abs(e.deltaY) || e.shiftKey) { e.preventDefault(); setScrollX(S.scrollX + (e.deltaX || e.deltaY) / pps()); } }, { passive: false });
    UI.longPress(cv, (e) => UI.laneMenu(e, ctxFor(e)));
  }
  function renderAuto() {
    if (!$("autoOwner")) buildAutoPane();
    const s = S.song;
    if (!A.owner || !ownerOf(A.owner)) A.owner = S.selTrack || "master";
    $("autoOwner").innerHTML = s.tracks.map((t) => `<option value="${esc(t.id)}"${t.id === A.owner ? " selected" : ""}>${(t.automation || []).length ? "● " : ""}${esc(t.name)}</option>`).join("") +
      `<option value="master"${A.owner === "master" ? " selected" : ""}>${(s.master.automation || []).length ? "● " : ""}Master</option>`;
    const owner = ownerOf(A.owner), isM = A.owner === "master";
    $("autoTarget").innerHTML = UI.autoTargets(owner, isM).map((o) => `<option value="${esc(o[0])}"${o[0] === A.target ? " selected" : ""}>${laneOf(owner, o[0]) ? "● " : ""}${esc(o[1])}</option>`).join("");
    $("autoCurve").value = S.autoCurve;
    const cv = $("cvAuto"), { c, w, h } = UI.fitCanvas(cv);
    c.fillStyle = UI.col("bg"); c.fillRect(0, 0, w, h);
    const spb = UI.SPB(), t0 = S.scrollX, t1 = xToT(w);
    let every = 1; while (spb * pps() * every < 44) every *= 2;
    c.font = "10px " + UI.col("mono"); c.textBaseline = "top";
    for (let b = Math.floor(t0 / spb); b * spb <= t1; b++) {
      const x = Math.round(tToX(b * spb)) + 0.5;
      c.fillStyle = b % every ? UI.col("grid") : UI.col("line-strong"); c.fillRect(x, 0, 1, h);
      if (b % every === 0) { c.fillStyle = UI.col("text-faint"); c.fillText(String(b + 1), x + 3, 3); }
    }
    drawLane(c, laneOf(owner, A.target), 4, h - 8, w, isM ? UI.col("accent-hex") : UI.trackColor(owner), tToX, xToT, { owner, master: isM, target: A.target });
    if (S.playing && S.pos && S.pos.t != null) { c.fillStyle = UI.col("playhead"); c.fillRect(tToX(S.pos.t), 0, 1.5, h); }
  }
  UI.on("select", () => { A.owner = S.selTrack; });

  /* ---------- Registrierung / Init ---------- */
  UI.view("heads", { visible: () => S.view === "arrange" && !$("arrangeView").hidden, render: () => { L = layout(); renderHeads(); $("heads").scrollTop = S.scrollY; } });
  UI.view("arrange", {
    visible: () => S.view === "arrange" && !$("mainArea").hidden && $("cvArr").clientWidth > 0,
    render: () => { L = layout(); drawRuler(); drawMain(); drawOverlay(); syncHScroll(); }
  });
  UI.view("auto", { visible: () => UI.dockVisible && UI.dockVisible("auto"), render: renderAuto });
  UI.arrangeKey = function (e) {
    const k = e.key, mod = e.ctrlKey || e.metaKey;
    if (k === "Delete" || k === "Backspace") { deleteSel(); return true; }
    if (mod && k.toLowerCase() === "d") { duplicateSel(); return true; }
    if (mod && k.toLowerCase() === "c") { copySel(); return true; }
    if (mod && k.toLowerCase() === "v") { paste(); return true; }
    if (mod && k.toLowerCase() === "e") { splitAtCursor(); return true; }
    if (mod && k.toLowerCase() === "a") { S.selClips = new Set(); S.song.tracks.forEach((t) => (t.clips || []).forEach((c) => S.selClips.add(c.id))); UI.invalidate("arrange"); return true; }
    if (k === "Escape" && S.selClips.size) { S.selClips.clear(); UI.invalidate("arrange"); return true; }
    if (k === "ArrowLeft" || k === "ArrowRight") { UI.seek(S.cursor + (k === "ArrowLeft" ? -1 : 1) * (S.snap > 0 ? S.snap : 1) * (e.shiftKey ? 4 : 1)); return true; }
    return false;
  };
  UI.initArrange = function () {
    const cv = $("cvArr"), ru = $("cvRuler"), g = UI.guard;
    cv.addEventListener("pointerdown", g(arrDown));
    cv.addEventListener("pointermove", g(arrMove));
    cv.addEventListener("pointerup", g(arrUp));
    cv.addEventListener("pointercancel", (e) => { pointers.delete(e.pointerId); pinch = null; drag = null; UI.invalidate("arrange"); });
    cv.addEventListener("dblclick", g(arrDbl));
    cv.addEventListener("contextmenu", g(arrMenu));
    cv.addEventListener("wheel", g(onWheel), { passive: false });
    UI.longPress(cv, (e) => { if (drag && drag.moved) return; drag = null; const { x, y } = localXY(e); const h = hitClip(x, y); if (h.row && h.row.type === "auto") return; clipMenu(e.clientX, e.clientY, h); });
    ru.addEventListener("pointerdown", g(rulerDown));
    ru.addEventListener("pointermove", g(rulerMove));
    ru.addEventListener("pointerup", g(rulerUp));
    ru.addEventListener("contextmenu", g(rulerMenu));
    ru.addEventListener("wheel", g(onWheel), { passive: false });
    UI.longPress(ru, (e) => rulerMenu(Object.assign({ preventDefault() {}, currentTarget: ru }, { clientX: e.clientX, clientY: e.clientY })));
    const hd = $("headsIn");
    ["click", "change", "input"].forEach((ev) => hd.addEventListener(ev, g(headAction)));
    hd.addEventListener("pointerdown", g(gripDown));
    hd.addEventListener("pointermove", g(gripMove));
    hd.addEventListener("pointerup", g(gripUp));
    hd.addEventListener("contextmenu", g((e) => { const el = e.target.closest(".th[data-tid]"); if (!el || el.dataset.tid === "master" || e.target.closest("input")) return; e.preventDefault(); headMenu(e, el.dataset.tid); }));
    UI.longPress(hd, (e) => { const el = e.target.closest(".th[data-tid]"); if (el && el.dataset.tid !== "master") headMenu(e, el.dataset.tid); });
    $("heads").addEventListener("scroll", () => { if (Math.abs($("heads").scrollTop - S.scrollY) > 1) { S.scrollY = $("heads").scrollTop; UI.invalidate("arrange"); } });
    $("heads").addEventListener("wheel", (e) => { if (e.ctrlKey || e.altKey) { e.preventDefault(); UI.zoomY(Math.exp(-e.deltaY * 0.002)); } }, { passive: false });
    $("hScroll").addEventListener("scroll", () => { if (syncingScroll) return; S.scrollX = $("hScroll").scrollLeft / pps(); UI.invalidate("arrange", "auto"); });
    $("btnAddTrack").addEventListener("click", g((e) => { const r = e.currentTarget.getBoundingClientRect(); UI.addTrackMenu(r.left, r.bottom + 4); }));
    if (window.ResizeObserver) new ResizeObserver(() => UI.invalidate("arrange", "auto")).observe($("arrRight"));
  };
})();
