window.IG = window.IG || {};
/* IRONGRID UI v2 – Mixer-Konsole: Kanalzüge (Spuren, Gruppen, Returns, Master), Fader in dB, Pan, Sends, Pegel mit Peak-Hold, Rack-Übersicht */
(function () {
  "use strict";
  const IG = window.IG, UI = IG.UI, S = UI.S, $ = UI.$, esc = UI.esc, clamp = UI.clamp;
  const Song = () => IG.Song;
  const MASTER_FX = [["drive", "Drive"], ["grit", "Dreck"], ["tape", "Band"], ["width", "Breite"], ["pump", "Pumpen"], ["humanize", "Menschlich"]];

  // Fader-Kennlinie: Position 0..1 <-> Verstärkung 0..2 (−60 dB … +6 dB, linear in dB; Engine: volume 0..2)
  const posToGain = (p) => (p <= 0.001 ? 0 : Math.pow(10, (66 * p - 60) / 20));
  const gainToPos = (g) => (g <= 0.001 ? 0 : clamp((20 * Math.log10(g) + 60) / 66, 0, 1));
  const dbText = (g) => (g <= 0.001 ? "−∞" : (20 * Math.log10(g)).toFixed(1));

  // Ziel-Objekt eines Kanalzugs
  function chan(kind, id) {
    const s = S.song;
    if (kind === "track") return UI.track(id);
    if (kind === "group") return (s.groups || []).find((g) => g.id === id);
    if (kind === "master") return s.master;
    return s.master;   // returns: Werte liegen im Master (reverb/delay)
  }
  function volOf(kind, id) {
    const o = chan(kind, id), m = S.song.master;
    if (kind === "return") return id === "hall" ? m.reverb : m.delay;
    return o && o.volume != null ? o.volume : kind === "master" ? 0.85 : 0.8;
  }
  function setVol(kind, id, g) {
    const o = chan(kind, id), m = S.song.master;
    if (kind === "return") { if (id === "hall") m.reverb = g; else m.delay = g; } else o.volume = g;
  }

  function faderHtml(kind, id) {
    const g = volOf(kind, id), p = gainToPos(g);
    const ticks = [6, 0, -6, -12, -24, -48].map((db) => `<i style="bottom:${((db + 60) / 66) * 100}%"><span>${db > 0 ? "+" + db : db}</span></i>`).join("");
    return `<div class="fd-wrap"><div class="fader" tabindex="0" role="slider" aria-label="Lautstärke" aria-valuemin="0" aria-valuemax="1" aria-valuenow="${g.toFixed(2)}" data-k="${kind}" data-id="${esc(id)}">` +
      `<div class="fd-scale">${ticks}</div><div class="fd-track"></div><div class="fd-thumb" style="bottom:${p * 100}%"></div></div>` +
      `<div class="meter" data-mk="${kind}:${esc(id)}"><div class="mt-bar"><i></i></div><b></b></div></div>` +
      `<div class="fd-val mono" data-dbv>${dbText(g)} dB</div>`;
  }
  function stripHtml(kind, id, o) {
    const isTr = kind === "track", s = S.song;
    const col = isTr ? UI.trackColor(o) : kind === "master" ? "#e8eaee" : kind === "group" ? "#a8b3c2" : "#6f7b8c";
    const name = kind === "master" ? "Master" : kind === "return" ? (id === "hall" ? "Hall" : "Echo") : o.name;
    let h = `<div class="strip ${kind}${isTr && id === S.selTrack ? " sel" : ""}" data-k="${kind}" data-id="${esc(id)}" style="--tc:${esc(col)}">`;
    h += `<div class="st-name" title="${esc(name)}">${esc(name)}</div>`;
    if (isTr) {
      const T = IG.Devices && IG.Devices.TYPES && IG.Devices.TYPES[o.device];
      h += `<button class="st-dev" data-a="dev" title="Gerät & Rack öffnen">${esc(T ? T.label : o.device || "Gerät")}</button>`;
      h += `<div class="st-rack">${(o.fx || []).map((m, i) => { const FT = IG.FX && IG.FX.TYPES && IG.FX.TYPES[m.type]; return `<button class="chip${m.on === false ? "" : " on"}" data-a="fxon" data-i="${i}" title="${esc(FT ? FT.label : m.type)} an/aus">${esc((FT ? FT.label : m.type).slice(0, 7))}</button>`; }).join("")}` +
        `<button class="chip add" data-a="rack" title="Effekt-Rack öffnen">${(o.fx || []).length ? "Rack" : "+ FX"}</button></div>`;
      const sends = o.sends || {};
      h += `<label class="st-send" title="Send Hall">Hall<input type="range" min="0" max="100" value="${Math.round((sends.hall || 0) * 100)}" data-a="send" data-s="hall"></label>`;
      h += `<label class="st-send" title="Send Echo">Echo<input type="range" min="0" max="100" value="${Math.round((sends.echo || 0) * 100)}" data-a="send" data-s="echo"></label>`;
    } else if (kind === "group") {
      h += `<div class="st-rack"><span class="hint">${(o.fx || []).length} FX</span><button class="chip" data-a="delGroup" title="Gruppe löschen">${UI.ico("trash")}</button></div>`;
    } else if (kind === "master") {
      h += `<div class="st-mfx">${MASTER_FX.map((f) => `<label title="${f[1]}">${f[1]}<input type="range" min="0" max="100" value="${Math.round((s.master[f[0]] != null ? s.master[f[0]] : 0) * 100)}" data-a="mfx" data-f="${f[0]}"></label>`).join("")}` +
        `<label title="Swing">Swing<input type="range" min="0" max="50" value="${Math.round((s.swing || 0) * 100)}" data-a="swing"></label></div>`;
    } else {
      h += `<div class="st-rack"><span class="hint">Return</span></div>`;
    }
    if (isTr || kind === "group") h += `<label class="st-pan" title="Panorama (Doppelklick: Mitte)"><span>Pan</span><input type="range" min="-100" max="100" value="${Math.round((o.pan || 0) * 100)}" data-a="pan"></label>`;
    h += faderHtml(kind, id);
    if (isTr || kind === "group") {
      h += `<div class="st-ms"><button class="tb m${o.mute ? " on" : ""}" data-a="mute" aria-pressed="${!!o.mute}" title="Stumm">M</button><button class="tb s${o.solo ? " on" : ""}" data-a="solo" aria-pressed="${!!o.solo}" title="Solo">S</button></div>`;
      const outs = [["master", "Master"]].concat((s.groups || []).filter((g) => g.id !== id).map((g) => [g.id, g.name]));
      h += `<select class="st-out" data-a="out" title="Ausgang" aria-label="Ausgang">${outs.map((x) => `<option value="${esc(x[0])}"${(o.out || "master") === x[0] ? " selected" : ""}>→ ${esc(x[1])}</option>`).join("")}</select>`;
    }
    return h + `</div>`;
  }
  function render() {
    const s = S.song, box = $("paneMixer");
    let h = `<div class="mx">`;
    (s.tracks || []).forEach((t) => { h += stripHtml("track", t.id, t); });
    h += `<div class="mx-sep"></div>`;
    (s.groups || []).forEach((g) => { h += stripHtml("group", g.id, g); });
    h += `<button class="mx-add" data-a="addGroup" title="Gruppe hinzufügen">${UI.ico("plus")}<span>Gruppe</span></button><div class="mx-sep"></div>`;
    h += stripHtml("return", "hall", null) + stripHtml("return", "echo", null);
    h += `<div class="mx-sep"></div>` + stripHtml("master", "master", s.master);
    box.innerHTML = h + `</div>`;
    meters.clear();
    box.querySelectorAll(".meter").forEach((m) => meters.set(m.dataset.mk, { i: m.querySelector("i"), b: m.querySelector("b"), pk: 0, pt: 0 }));
  }
  const meters = new Map();
  UI.on("levels", (lv) => {
    if (!UI.views.mixer.visible()) return;
    const now = performance.now();
    meters.forEach((m, key) => {
      const [k, id] = key.split(":");
      const v = k === "master" ? lv.master : k === "track" ? lv.tracks && lv.tracks[id] : k === "group" ? lv.groups && lv.groups[id] : null;
      const pk = v ? clamp(v.peak || 0, 0, 1.4) : 0, rms = v ? clamp(v.rms || 0, 0, 1.4) : 0;
      const toP = (a) => (a <= 0.001 ? 0 : clamp(1 + (20 * Math.log10(a)) / 60, 0, 1.05));
      m.i.style.transform = `scaleY(${Math.min(1, toP(rms * 1.4))})`;
      if (pk >= m.pk || now - m.pt > 1500) { m.pk = pk; m.pt = now; }
      m.b.style.bottom = Math.min(100, toP(m.pk) * 100) + "%";
      m.b.classList.toggle("clip", m.pk >= 1);
    });
  });

  /* ---------- Bedienung ---------- */
  function stripOf(el) { const st = el.closest(".strip"); return st ? { st, kind: st.dataset.k, id: st.dataset.id, o: chan(st.dataset.k, st.dataset.id) } : null; }
  function onInput(e) {
    const t = e.target, a = t.dataset.a, c = stripOf(t);
    if (!a || !c) return;
    const v = +t.value / 100;
    if (a === "send") UI.edit("Send", () => { c.o.sends = c.o.sends || {}; c.o.sends[t.dataset.s] = v; }, { key: "send" + c.id + t.dataset.s, views: [] });
    else if (a === "pan") UI.edit("Panorama", () => { c.o.pan = v; }, { key: "pan" + c.id, views: [] });
    else if (a === "mfx") UI.edit("Master " + t.dataset.f, () => { S.song.master[t.dataset.f] = v; }, { key: "mfx" + t.dataset.f, views: [] });
    else if (a === "swing") UI.edit("Swing", () => { S.song.swing = v; }, { key: "swing", views: [] });
  }
  function onChange(e) {
    const t = e.target, c = stripOf(t);
    if (t.dataset.a === "out" && c) UI.edit("Ausgang", () => { c.o.out = t.value; }, { views: ["mixer"] });
  }
  function onClick(e) {
    const b = e.target.closest("[data-a]");
    if (b && b.dataset.a === "addGroup") return UI.edit("Gruppe hinzufügen", (s) => Song().addGroup(s, { name: "Gruppe " + ((s.groups || []).length + 1) }), { views: ["mixer"] });
    const c = stripOf(e.target);
    if (!c) return;
    if (c.kind === "track" && c.id !== S.selTrack && !(b && /fxon|mute|solo/.test(b.dataset.a))) UI.selectTrack(c.id);
    if (!b) return;
    const a = b.dataset.a;
    if (a === "mute" || a === "solo") {
      UI.edit(a === "mute" ? "Stumm" : "Solo", () => { c.o[a] = !c.o[a]; }, { views: ["heads"] });
      b.classList.toggle("on", !!c.o[a]); b.setAttribute("aria-pressed", !!c.o[a]);
    } else if (a === "dev") { UI.selectTrack(c.id); UI.openDevice(c.id, "dev"); }
    else if (a === "rack") { UI.selectTrack(c.id); UI.openDevice(c.id, "fx"); }
    else if (a === "fxon") {
      const m = c.o.fx[+b.dataset.i];
      UI.edit("Effekt an/aus", () => { m.on = m.on === false; }, { views: ["device"] });
      b.classList.toggle("on", m.on !== false);
    } else if (a === "delGroup") UI.edit("Gruppe löschen", (s) => Song().removeGroup(s, c.id), { views: ["mixer"] });
  }
  function onDbl(e) {
    const t = e.target;
    if (t.dataset.a === "pan") { t.value = 0; onInput({ target: t }); return; }
    const f = t.closest(".fader");
    if (f) setFader(f, gainToPos(0.8));
  }
  let fd = null;
  function setFader(f, p) {
    const kind = f.dataset.k, id = f.dataset.id, g = +posToGain(clamp(p, 0, 1)).toFixed(4);
    UI.edit("Lautstärke", () => setVol(kind, id, g), { key: "vol" + kind + id, views: [] });
    f.querySelector(".fd-thumb").style.bottom = gainToPos(g) * 100 + "%";
    f.setAttribute("aria-valuenow", g.toFixed(2));
    f.closest(".strip").querySelector("[data-dbv]").textContent = dbText(g) + " dB";
  }
  function fdDown(e) {
    const f = e.target.closest(".fader");
    if (!f || (e.pointerType === "mouse" && e.button !== 0)) return;
    e.preventDefault();
    f.setPointerCapture(e.pointerId); f.focus({ preventScroll: true });
    const r = f.getBoundingClientRect();
    fd = { f, pid: e.pointerId, y: e.clientY, p: gainToPos(volOf(f.dataset.k, f.dataset.id)), h: r.height };
    if (!e.target.closest(".fd-thumb")) { fd.p = clamp(1 - (e.clientY - r.top) / r.height, 0, 1); setFader(f, fd.p); }
    f.classList.add("act");
  }
  function fdMove(e) {
    if (!fd || e.pointerId !== fd.pid) return;
    const p = fd.p + ((fd.y - e.clientY) / fd.h) * (e.shiftKey ? 0.25 : 1);
    setFader(fd.f, p);
  }
  function fdUp(e) { if (fd && e.pointerId === fd.pid) { fd.f.classList.remove("act"); fd = null; } }
  function fdKey(e) {
    const f = e.target.closest && e.target.closest(".fader");
    if (!f) return;
    const d = { ArrowUp: 0.02, ArrowDown: -0.02, PageUp: 0.1, PageDown: -0.1 }[e.key];
    if (d === undefined) return;
    e.preventDefault();
    setFader(f, gainToPos(volOf(f.dataset.k, f.dataset.id)) + d);
  }
  UI.view("mixer", { visible: () => UI.dockVisible && UI.dockVisible("mixer"), render });
  UI.initMixer = function () {
    const b = $("paneMixer"), g = UI.guard;
    b.addEventListener("input", g(onInput));
    b.addEventListener("change", g(onChange));
    b.addEventListener("click", g(onClick));
    b.addEventListener("dblclick", g(onDbl));
    b.addEventListener("pointerdown", g(fdDown));
    b.addEventListener("pointermove", g(fdMove));
    b.addEventListener("pointerup", g(fdUp));
    b.addEventListener("pointercancel", g(fdUp));
    b.addEventListener("keydown", g(fdKey));
  };
})();
