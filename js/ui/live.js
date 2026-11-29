window.IG = window.IG || {};
/* IRONGRID UI v2 – Live-Spiel: Bildschirm-Klaviatur/Pads (Multi-Touch, Glissando), Computertastatur, Web MIDI, X/Y-Ausdruck, Live-Aufnahme in Clips */
(function () {
  "use strict";
  const IG = window.IG, UI = IG.UI, S = UI.S, $ = UI.$, esc = UI.esc, clamp = UI.clamp;
  const Song = () => IG.Song;
  const DEF_OCT = { bass: 36, riff: 48, lead: 60, pad: 48, fx: 60, vox: 48 };
  const KEYMAP = { KeyZ: 0, KeyS: 1, KeyX: 2, KeyD: 3, KeyC: 4, KeyV: 5, KeyG: 6, KeyB: 7, KeyH: 8, KeyN: 9, KeyJ: 10, KeyM: 11, Comma: 12, KeyL: 13, Period: 14, Semicolon: 15, Slash: 16,
    KeyQ: 12, Digit2: 13, KeyW: 14, Digit3: 15, KeyE: 16, KeyR: 17, Digit5: 18, KeyT: 19, Digit6: 20, KeyY: 21, Digit7: 22, KeyU: 23, KeyI: 24, Digit9: 25, KeyO: 26, Digit0: 27, KeyP: 28 };
  const PADMAP = { KeyZ: 0, KeyX: 1, KeyC: 2, KeyV: 3, KeyB: 4, KeyN: 5, KeyA: 0, KeyS: 1, KeyD: 2, KeyF: 3, KeyG: 4, KeyH: 5, Digit1: 0, Digit2: 1, Digit3: 2, Digit4: 3, Digit5: 4, Digit6: 5 };
  const L = { oct: {}, lock: false, held: new Map(), cnt: new Map(), ptr: new Set(), midi: null, take: 0 };
  const X = { pressure: 0.7, position: 0.3, vibrato: 0, bright: 0.5, raf: 0, ptr: null };
  const tr = () => UI.selTrack();
  const isPad = (t) => !!t && (t.kind === "drums" || t.role === "vox");
  const curKey = () => (Song() && Song().keyAt && S.song ? Song().keyAt(S.song, S.pos && S.pos.t != null ? S.pos.t : S.cursor) : null);

  function build() {
    $("paneLive").innerHTML = `<div class="pane-tb">` +
      `<span class="pr-title" id="liveTarget"></span>` +
      `<span class="inline" id="octWrap"><button class="ib sm" id="octDown" title="Oktave tiefer" aria-label="Oktave tiefer">−</button><span id="octLbl" class="mono oct-lbl"></span><button class="ib sm" id="octUp" title="Oktave höher" aria-label="Oktave höher">+</button></span>` +
      `<label class="chk" id="lockWrap"><input type="checkbox" id="chkLock"> Skala einrasten</label>` +
      `<button class="btn sm rec" id="liveRec" data-ico="rec" aria-pressed="false" title="Live-Aufnahme in den Clip unter der Abspielmarke">Aufnahme</button>` +
      `<button class="btn sm" id="liveUndo" data-ico="undo" title="Letzte Bearbeitung/Aufnahme rückgängig">Rückgängig</button>` +
      `<button class="btn sm" id="btnMidi" data-ico="midi">MIDI verbinden</button><span class="hint" id="midiStat">MIDI: aus</span></div>` +
      `<div class="live-play"><div id="liveKeys" class="livekeys"></div>` +
      `<div class="expr"><div id="xyPad" class="xy" role="slider" aria-label="Ausdruck: X = Position, Y = Druck"><span class="ax y">Druck</span><span class="ax x">Position</span><span id="xyDot" class="dot"></span></div>` +
      `<div class="ex-sl"><label>Vibrato<input id="rngVib" type="range" min="0" max="100" value="0"></label><label>Helligkeit<input id="rngBright" type="range" min="0" max="100" value="50"></label></div></div></div>` +
      `<div class="hint live-help">Tastatur (wenn dieser Tab offen ist): untere Reihe Y/Z X C V B N M = weiße Tasten, S D G H J = schwarze · obere Reihe Q W E … = eine Oktave höher · Pads: Y/Z X C V B N oder 1–6</div>`;
    UI.fillIcons($("paneLive"));
    const g = UI.guard, on = (id, ev, fn) => $(id).addEventListener(ev, g(fn));
    on("octDown", "click", () => shiftOct(-1));
    on("octUp", "click", () => shiftOct(1));
    on("chkLock", "change", (e) => { L.lock = e.target.checked; buildKeys(); });
    on("liveRec", "click", () => UI.setRec(!S.rec));
    on("liveUndo", "click", () => UI.undo());
    on("btnMidi", "click", () => { connectMidi().catch(UI.fail); });
    const k = $("liveKeys");
    k.addEventListener("pointerdown", g(keysDown));
    k.addEventListener("pointermove", g(keysMove));
    ["pointerup", "pointercancel", "lostpointercapture"].forEach((ev) => k.addEventListener(ev, g(keysUp)));
    k.addEventListener("contextmenu", (e) => e.preventDefault());
    on("xyPad", "pointerdown", xyDown);
    on("xyPad", "pointermove", (e) => { if (X.ptr === e.pointerId) xyFrom(e); });
    ["pointerup", "pointercancel", "lostpointercapture"].forEach((ev) => on("xyPad", ev, (e) => { if (X.ptr === e.pointerId) X.ptr = null; }));
    on("rngVib", "input", (e) => setExpr({ vibrato: e.target.value / 100 }));
    on("rngBright", "input", (e) => setExpr({ bright: e.target.value / 100 }));
    drawExpr();
  }
  function render() {
    if (!$("liveKeys")) build();
    const t = tr(), sig = t ? [t.id, t.kind, t.role, t.name, t.color, L.oct[t.id], L.lock, UI.keyLabel(curKey())].join("|") : "";
    if (sig !== L.sig || !L.held.size) { L.sig = sig; buildKeys(); }   // gehaltene Töne nicht durch Neuzeichnen abschneiden
    $("liveRec").classList.toggle("on", S.rec);
    $("liveRec").setAttribute("aria-pressed", S.rec);
  }
  function buildKeys() {
    const t = tr(), box = $("liveKeys");
    if (!box) return;
    releaseAll();
    $("liveTarget").innerHTML = t ? `<i class="dot" style="background:${esc(UI.trackColor(t))}"></i>Ziel: ${esc(t.name)}` : "Keine Spur";
    const pad = isPad(t);
    $("octWrap").style.visibility = pad ? "hidden" : "";
    $("lockWrap").style.visibility = pad ? "hidden" : "";
    if (!t) { box.innerHTML = ""; return; }
    if (pad) {
      const labels = t.kind === "drums" ? UI.DRUM_DE : ["Phrase 1", "Phrase 2", "Phrase 3", "Phrase 4", "Phrase 5", "Phrase 6"];
      box.className = "livekeys pads";
      box.innerHTML = labels.map((l, i) => `<div class="key pad" data-note="${i}"><b>${esc(l)}</b><small>${"YXCVBN"[i]}</small></div>`).join("");
      return;
    }
    const base = L.oct[t.id] || DEF_OCT[t.role] || 48, k = curKey(), BLACK = [1, 3, 6, 8, 10], nW = 15;
    $("octLbl").textContent = UI.noteName(base) + "–" + UI.noteName(base + 24);
    let whites = "", blacks = "", wi = 0;
    for (let m = base; m <= base + 24; m++) {
      const dis = L.lock && !UI.inScale(m, k) ? " dis" : "";
      if (BLACK.includes(((m % 12) + 12) % 12)) blacks += `<div class="key bk${dis}" data-note="${m}" style="left:${(wi / nW) * 100}%;width:${(100 / nW) * 0.62}%"></div>`;
      else { whites += `<div class="key wk${dis}" data-note="${m}">${m % 12 === 0 ? `<small>${esc(UI.noteName(m))}</small>` : ""}</div>`; wi++; }
    }
    box.className = "livekeys piano";
    box.innerHTML = `<div class="wrow">${whites}</div>${blacks}`;
  }
  function shiftOct(d) { const t = tr(); if (!t || isPad(t)) return; L.oct[t.id] = clamp((L.oct[t.id] || DEF_OCT[t.role] || 48) + d * 12, 12, 96); buildKeys(); }
  function highlight(note, on) {
    const k = String(note), c = (L.cnt.get(k) || 0) + (on ? 1 : -1);
    if (c <= 0) L.cnt.delete(k); else L.cnt.set(k, c);
    const box = $("liveKeys"); if (!box) return;
    box.querySelectorAll(`[data-note="${k}"]`).forEach((el) => el.classList.toggle("down", c > 0));
  }

  /* ---------- Spielen ---------- */
  function noteOn(src, note, vel) {
    const t = tr(); if (!t) return;
    if (L.held.has(src)) noteOff(src);
    if (!isPad(t) && L.lock && !UI.inScale(note, curKey())) return;
    let eng;
    try { eng = UI.ensureEngine(); } catch (e) { return UI.fail(e); }
    const art = !isPad(t) && UI.currentArt ? UI.currentArt() : "norm";
    try {
      if (typeof eng.noteOn === "function") { if (art !== "norm") eng.noteOn(t.id, note, vel, art); else eng.noteOn(t.id, note, vel); }
      else if (typeof eng.preview === "function") eng.preview(t.id, note, vel);
    } catch (e) { UI.fail(e); }
    const h = { tid: t.id, note, vel, art, t0: performance.now(), rec: null };
    try { h.rec = recStart(t, note, vel, art); } catch (e) { UI.fail(e); }
    L.held.set(src, h);
    highlight(note, true);
  }
  function noteOff(src) {
    const h = L.held.get(src); if (!h) return;
    L.held.delete(src);
    const eng = S.eng;
    try { if (eng && typeof eng.noteOff === "function") eng.noteOff(h.tid, h.note); } catch (e) { UI.fail(e); }
    if (h.rec) { try { recEnd(h); } catch (e) { UI.fail(e); } }
    highlight(h.note, false);
  }
  function releaseAll() {
    [...L.held.keys()].forEach(noteOff);
    L.ptr.clear();
    try { if (S.eng && typeof S.eng.allNotesOff === "function") S.eng.allNotesOff(); } catch (e) { UI.fail(e); }
  }
  function keyAt(x, y) {
    const el = document.elementFromPoint(x, y), k = el && el.closest ? el.closest("#liveKeys .key") : null;
    return k && !k.classList.contains("dis") ? k : null;
  }
  const velFor = (k, y) => { const r = k.getBoundingClientRect(); return +(0.35 + 0.65 * clamp((y - r.top) / Math.max(1, r.height), 0, 1)).toFixed(2); };
  function keysDown(e) {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    e.preventDefault();
    try { $("liveKeys").setPointerCapture(e.pointerId); } catch (x) { /* */ }
    L.ptr.add(e.pointerId);
    const k = keyAt(e.clientX, e.clientY);
    if (k) noteOn("p" + e.pointerId, +k.dataset.note, velFor(k, e.clientY));
  }
  function keysMove(e) {
    if (!L.ptr.has(e.pointerId)) return;
    const k = keyAt(e.clientX, e.clientY), src = "p" + e.pointerId, h = L.held.get(src), nv = k ? +k.dataset.note : null;
    if (h && h.note === nv) return;
    if (h) noteOff(src);
    if (k) noteOn(src, nv, velFor(k, e.clientY));
  }
  function keysUp(e) { if (!L.ptr.has(e.pointerId)) return; L.ptr.delete(e.pointerId); noteOff("p" + e.pointerId); }
  function codeToNote(code) {
    const t = tr(); if (!t) return undefined;
    if (isPad(t)) return PADMAP[code];
    const o = KEYMAP[code];
    return o === undefined ? undefined : (L.oct[t.id] || DEF_OCT[t.role] || 48) + o;
  }
  // von shell.js aufgerufen (nur wenn Live-Tab sichtbar und kein Eingabefeld fokussiert)
  UI.liveKeyDown = function (e) {
    if (e.ctrlKey || e.metaKey || e.altKey || e.code === "Space") return false;
    const n = codeToNote(e.code);
    if (n === undefined) return false;
    if (!e.repeat && !L.held.has("k" + e.code)) noteOn("k" + e.code, n, 0.85);
    return true;
  };
  document.addEventListener("keyup", (e) => { if (L.held.has("k" + e.code)) noteOff("k" + e.code); });
  window.addEventListener("blur", () => releaseAll());
  document.addEventListener("visibilitychange", () => { if (document.hidden) releaseAll(); });

  /* ---------- MIDI ---------- */
  const setMidiStat = (t) => { const el = $("midiStat"); if (el) el.textContent = "MIDI: " + t; };
  async function connectMidi() {
    if (typeof navigator.requestMIDIAccess !== "function") { setMidiStat("nicht unterstützt"); throw new Error("Web MIDI wird von diesem Browser nicht unterstützt (z. B. iOS/Safari). Bitte Chrome, Edge oder Firefox am Desktop/Android nutzen."); }
    try { UI.ensureEngine(); } catch (e) { UI.fail(e); }
    setMidiStat("verbinde …");
    try { L.midi = await navigator.requestMIDIAccess({ sysex: false }); }
    catch (e) { setMidiStat("verweigert"); throw new Error("MIDI-Zugriff nicht möglich: " + (e && e.message ? e.message : e)); }
    bindMidi();
    L.midi.onstatechange = () => bindMidi();
    $("btnMidi").classList.add("on");
  }
  function bindMidi() {
    const names = [];
    L.midi.inputs.forEach((inp) => { inp.onmidimessage = onMidi; names.push(inp.name || "MIDI-Eingang"); });
    setMidiStat(names.length ? names.join(", ") : "kein Gerät gefunden");
    UI.status(names.length ? "MIDI verbunden: " + names.join(", ") : "MIDI bereit – kein Eingangsgerät gefunden", names.length ? "" : "warn");
  }
  function mapMidi(n) {
    const t = tr(); if (!t) return n;
    if (t.kind === "drums") return [35, 36].includes(n) ? 0 : [37, 38, 39, 40].includes(n) ? 1 : [42, 44].includes(n) ? 2 : n === 46 ? 3 : [41, 43, 45, 47, 48, 50].includes(n) ? 4 : 5;
    if (t.role === "vox") return (((n - 36) % 6) + 6) % 6;
    return n;
  }
  function onMidi(ev) {
    try {
      const d = ev.data; if (!d || d.length < 2) return;
      const st = d[0] & 0xf0, n = d[1], v = d.length > 2 ? d[2] : 0;
      if (st === 0x90 && v > 0) noteOn("m" + n, mapMidi(n), +(v / 127).toFixed(3));
      else if (st === 0x80 || (st === 0x90 && v === 0)) noteOff("m" + n);
      else if (st === 0xb0 && (n === 120 || n === 123)) releaseAll();
      else if (st === 0xb0 && n === 1) setExpr({ vibrato: v / 127 });
      else if (st === 0xb0 && n === 11) setExpr({ pressure: v / 127 });
      else if (st === 0xb0 && n === 74) setExpr({ bright: v / 127 });
      else if (st === 0xd0) setExpr({ pressure: n / 127 });
      else if (st === 0xa0) setExpr({ pressure: v / 127 });
    } catch (e) { UI.fail(e); }
  }

  /* ---------- Ausdruck ---------- */
  function drawExpr() {
    const dot = $("xyDot");
    if (dot) { dot.style.left = X.position * 100 + "%"; dot.style.top = (1 - X.pressure) * 100 + "%"; }
    if ($("rngVib")) $("rngVib").value = Math.round(X.vibrato * 100);
    if ($("rngBright")) $("rngBright").value = Math.round(X.bright * 100);
  }
  function sendExpr() {
    if (X.raf) return;
    X.raf = requestAnimationFrame(() => {
      X.raf = 0;
      const t = tr();
      if (!S.eng || !t || typeof S.eng.setExpression !== "function") return;
      try { S.eng.setExpression(t.id, { pressure: X.pressure, vibrato: X.vibrato, bright: X.bright, position: X.position }); } catch (e) { UI.fail(e); }
    });
  }
  function setExpr(o) { Object.keys(o).forEach((k) => (X[k] = +clamp(o[k], 0, 1).toFixed(3))); drawExpr(); sendExpr(); }
  function xyFrom(e) { const r = $("xyPad").getBoundingClientRect(); setExpr({ position: (e.clientX - r.left) / Math.max(1, r.width), pressure: 1 - (e.clientY - r.top) / Math.max(1, r.height) }); }
  function xyDown(e) {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    e.preventDefault();
    try { UI.ensureEngine(); } catch (x) { /* nur optisch */ }
    try { $("xyPad").setPointerCapture(e.pointerId); } catch (x) { /* */ }
    X.ptr = e.pointerId; xyFrom(e);
  }

  /* ---------- Live-Aufnahme in Clips ---------- */
  UI.setRec = function (on) {
    S.rec = !!on;
    L.take++;
    if (S.rec) {
      const eng = UI.ensureEngine();
      if (typeof eng.getPosition !== "function") UI.status("Engine ohne getPosition() – Aufnahme nicht möglich.", "err");
      if (!S.playing) {
        if (UI.dockVisible("piano") && S.edit) UI.play({ mode: "clip", track: S.edit.trackId, pool: S.edit.poolId });
        else UI.play({ mode: "song", from: S.cursor });
      }
      const t = tr();
      UI.status("● Aufnahme – gespielte Noten werden in " + (t ? "„" + t.name + "“" : "die gewählte Spur") + " geschrieben", "warn");
    } else UI.status("Aufnahme beendet");
    UI.emit("transport");
    UI.invalidate("live", "heads");
  };
  function recStart(t, note, vel, art) {
    if (!S.rec) return null;
    const eng = S.eng;
    if (!eng || typeof eng.getPosition !== "function") return null;
    const pos = eng.getPosition();
    if (!pos || !pos.playing || pos.t == null) return null;
    const s = S.song;
    let poolId = null, local = 0;
    const key = "take:" + L.take;
    if (pos.mode === "clip" && S.edit && S.edit.trackId === t.id) {
      poolId = S.edit.poolId;
      const len = (s.pool[poolId] && s.pool[poolId].len) || 32;
      local = ((pos.t % len) + len) % len;
    } else {
      let clip = Song().clipAt(t, pos.t);
      if (!clip) {   // kein Clip unter der Abspielmarke: 4-Takt-Clip anlegen
        const spb = UI.SPB();
        UI.edit("Live-Aufnahme", () => { clip = Song().addClip(s, t.id, { start: Math.floor(pos.t / (spb * 4)) * spb * 4, len: spb * 4 }); }, { key, views: ["arrange"], mix: false });
        if (!clip) return null;
      }
      poolId = clip.pool;
      const len = (s.pool[poolId] && s.pool[poolId].len) || clip.len;
      local = (((pos.t - clip.start + (clip.offset || 0)) % len) + len) % len;
    }
    const pool = s.pool[poolId];
    if (!pool) return null;
    let st = Math.round(local);
    if (st >= pool.len) st -= pool.len;
    const ev = { t: st, len: 1, note, vel: +clamp(vel, 0.05, 1).toFixed(2) };
    if (!isPad(t) && art && art !== "norm") ev.art = art;
    UI.edit("Live-Aufnahme", () => {
      pool.notes = (pool.notes || []).filter((n) => !(Math.abs(n.t - st) < 0.01 && n.note === note));
      pool.notes.push(ev);
      pool.notes.sort((a, b) => a.t - b.t || a.note - b.note);
    }, { key, views: ["piano", "arrange"], mix: false });
    if (t.kind === "drums") return null;
    const bpm = Song().bpmAt ? Song().bpmAt(s, pos.t) : 120;
    return { ev, pool, stepMs: 60000 / bpm / 4 };
  }
  function recEnd(h) {
    const r = h.rec;
    r.ev.len = Math.max(1, Math.min(r.pool.len - r.ev.t, Math.round((performance.now() - h.t0) / r.stepMs)));
    UI.changed(["piano", "arrange"], false);
  }

  UI.on("select", () => { if (UI.dockVisible && UI.dockVisible("live")) buildKeys(); sendExpr(); });
  UI.on("transport", () => { if ($("liveRec")) { $("liveRec").classList.toggle("on", S.rec); $("liveRec").setAttribute("aria-pressed", S.rec); } });
  UI.view("live", { visible: () => UI.dockVisible && UI.dockVisible("live"), render });
  UI.liveRelease = releaseAll;
})();
