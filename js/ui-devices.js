window.IG = window.IG || {};
/* IRONGRID – Ausbaustufe 2: Geräte-Panel (Knobs aus Schema), Presets, Effekt-Rack, Live-Spiel (Klaviatur/Pads, Tastatur, MIDI, Aufnahme) */
(function () {
  "use strict";
  const IG = window.IG;
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const clone = (o) => (o == null ? o : JSON.parse(JSON.stringify(o)));
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const U = () => IG.UI;                         // API aus ui.js
  const status = (m, k) => U().status(m, k);
  const fail = (e) => U().fail(e);
  const LS_KEY = "irongrid.presets";
  const MAX_FX = 6;
  const ARC = 2 * Math.PI * 18 * 0.75;           // Knob-Bogen (r=18, 270°)
  const DEF_OCT = { bass: 36, riff: 48, lead: 60, pad: 48 };
  const FAMILY_DE = { pluck: "Gezupft / Angeschlagen", bow: "Gestrichen", wind: "Geblasen", perc: "Schlagwerk", other: "Weitere" };
  const VOX_LABELS = ["Phrase 1", "Phrase 2", "Phrase 3", "Phrase 4", "Phrase 5", "Phrase 6"];

  const hasDev = () => !!(IG.Devices && IG.Devices.TYPES);
  const hasFx = () => !!(IG.FX && IG.FX.TYPES);
  const song = () => U() && U().song();
  const track = (id) => { const s = song(); return s ? s.tracks.find((t) => t.id === id) : null; };
  const tname = (id) => (U().TRACK_NAMES && U().TRACK_NAMES[id]) || id;
  let inited = false;
  const dirty = {};                              // trackId -> Preset verändert

  /* ---------- Applymix gedrosselt (max. 1x pro Frame) ---------- */
  let mixRaf = 0;
  function scheduleMix() {
    if (mixRaf) return;
    mixRaf = requestAnimationFrame(() => { mixRaf = 0; try { U().applyMix(); } catch (e) { fail(e); } });
  }

  /* ---------- Defaults / Resolve ---------- */
  const schemaDefaults = (params) => { const o = {}; (params || []).forEach((p) => (o[p.id] = p.def)); return o; };
  function devDefaults(type) {
    if (IG.Devices && typeof IG.Devices.defaults === "function") { try { const d = IG.Devices.defaults(type); if (d) return clone(d); } catch (e) { fail(e); } }
    return schemaDefaults(hasDev() && IG.Devices.TYPES[type] ? IG.Devices.TYPES[type].params : []);
  }
  function fxDefaults(type) {
    if (IG.FX && typeof IG.FX.defaults === "function") { try { const d = IG.FX.defaults(type); if (d) return clone(d); } catch (e) { fail(e); } }
    return schemaDefaults(hasFx() && IG.FX.TYPES[type] ? IG.FX.TYPES[type].params : []);
  }
  function ensureResolved(tr) {
    if (!tr) return;
    if (!tr.device && IG.Devices && typeof IG.Devices.resolve === "function") { try { IG.Devices.resolve(tr); } catch (e) { fail(e); } }
    if (!tr.params || typeof tr.params !== "object") tr.params = {};
    if (!Array.isArray(tr.fx)) tr.fx = [];
  }
  const devTypesFor = (tid) => (hasDev() ? Object.keys(IG.Devices.TYPES).filter((k) => (IG.Devices.TYPES[k].tracks || []).includes(tid)) : []);

  /* ---------- Presets (Werk + Nutzer in localStorage) ---------- */
  const factory = (type) => (IG.Devices && IG.Devices.PRESETS && IG.Devices.PRESETS[type]) || {};
  function userAll() {
    try { const o = JSON.parse(localStorage.getItem(LS_KEY) || "{}"); return o && typeof o === "object" ? o : {}; } catch (e) { return {}; }
  }
  function userWrite(o) {
    try { localStorage.setItem(LS_KEY, JSON.stringify(o)); return true; }
    catch (e) { status("Presets konnten nicht gespeichert werden (Browser-Speicher nicht verfügbar).", "err"); return false; }
  }
  const userOf = (type) => userAll()[type] || {};
  function presetKey(tr) {
    if (!tr.preset) return "";
    if (factory(tr.device)[tr.preset]) return "f:" + tr.preset;
    return (userOf(tr.device)[tr.preset] ? "u:" : "f:") + tr.preset;
  }
  function presetOptions(type, cur) {
    const f = Object.keys(factory(type)), fs = new Set(f);
    const u = Object.keys(userOf(type)).filter((n) => !fs.has(n));
    const opt = (k, n) => `<option value="${esc(k)}"${k === cur ? " selected" : ""}>${esc(n)}</option>`;
    let h = "";
    if (!cur || ![...f.map((n) => "f:" + n), ...u.map((n) => "u:" + n)].includes(cur)) h += `<option value="${esc(cur)}" selected>${cur ? esc(cur.slice(2)) : "— eigene Einstellung —"}</option>`;
    if (f.length) h += `<optgroup label="Werk">${f.map((n) => opt("f:" + n, n)).join("")}</optgroup>`;
    if (u.length) h += `<optgroup label="Eigene">${u.map((n) => opt("u:" + n, n)).join("")}</optgroup>`;
    return h;
  }
  function applyPresetTo(tr, type, key) {
    const kind = key ? key.slice(0, 1) : "", name = key ? key.slice(2) : "";
    if (kind === "u") {
      const up = userOf(type)[name];
      if (!up) throw new Error("Preset nicht gefunden: " + name);
      tr.device = type; tr.preset = name;
      tr.params = Object.assign(devDefaults(type), clone(up.params || {}));
      if (Array.isArray(up.fx)) tr.fx = clone(up.fx).slice(0, MAX_FX);
    } else if (kind === "f" && IG.Devices && typeof IG.Devices.applyPreset === "function") {
      IG.Devices.applyPreset(tr, type, name);
    } else {
      tr.device = type; tr.preset = ""; tr.params = devDefaults(type);
    }
    ensureResolved(tr);
    dirty[tr.id] = false;
    scheduleMix();
    if (U().syncArt) U().syncArt();
  }

  /* ---------- Mixer-Streifen (von ui.js eingebunden) ---------- */
  function stripHtml(tr) {
    if (!hasDev()) return null;                  // ui.js zeigt dann das alte Instrument-Dropdown
    ensureResolved(tr);
    const dopts = devTypesFor(tr.id).map((k) => `<option value="${esc(k)}"${k === tr.device ? " selected" : ""}>${esc(IG.Devices.TYPES[k].label || k)}</option>`).join("");
    return `<select data-dev="device" title="Gerät" aria-label="Gerät">${dopts}</select>` +
      `<select data-dev="preset" title="Preset" aria-label="Preset">${presetOptions(tr.device, presetKey(tr))}</select>` +
      `<button class="btn sm" data-dev="open">Gerät öffnen</button>`;
  }
  function onMixer(e, tr) {
    const t = e.target, f = t.dataset.dev;
    if (f === "open" && e.type === "click") return openPanel(tr.id, "dev");
    if (e.type !== "change") return;
    if (f === "device") {
      const first = Object.keys(factory(t.value))[0];
      applyPresetTo(tr, t.value, first ? "f:" + first : "");
      status("SPUR " + tname(tr.id).toUpperCase() + ": GERÄT " + (IG.Devices.TYPES[t.value].label || t.value).toUpperCase(), "");
    } else if (f === "preset") {
      applyPresetTo(tr, tr.device, t.value);
      status("PRESET GELADEN: " + (tr.preset || "Standard"), "");
    } else return;
    U().renderMixer();
    refreshPanel(tr.id);
  }

  /* ---------- Knob-Mathematik ---------- */
  const isLog = (p) => p.curve === "log" && p.min > 0 && p.max > p.min;
  function toNorm(p, v) {
    v = +v; if (!isFinite(v)) v = +p.def || 0;
    if (p.max === p.min) return 0;
    const n = isLog(p) ? Math.log(v / p.min) / Math.log(p.max / p.min) : (v - p.min) / (p.max - p.min);
    return clamp(n, 0, 1);
  }
  function fromNorm(p, n) {
    n = clamp(n, 0, 1);
    let v = isLog(p) ? p.min * Math.pow(p.max / p.min, n) : p.min + n * (p.max - p.min);
    if (p.step) v = Math.round((v - p.min) / p.step) * p.step + p.min;
    return +clamp(v, p.min, p.max).toFixed(6);
  }
  function fmt(p, v) {
    const u = p.unit || ""; v = +v;
    if (!isFinite(v)) return "–";
    if (u === "%") return Math.round(p.max <= 1 ? v * 100 : v) + "%";
    if (u === "Hz" && Math.abs(v) >= 1000) return (v / 1000).toFixed(v >= 10000 ? 1 : 2) + " kHz";
    if (u === "ms" && Math.abs(v) >= 1000) return (v / 1000).toFixed(2) + " s";
    const a = Math.abs(v), d = p.step >= 1 ? 0 : a >= 100 ? 0 : a >= 10 ? 1 : 2;
    return (u === "st" && v > 0 ? "+" : "") + v.toFixed(d) + (u ? " " + u : "");
  }

  /* ---------- Bedienelemente aus Schema ---------- */
  function ctlAttrs(scope, fx, p) { return `data-scope="${scope}" data-fx="${fx}" data-pid="${esc(p.id)}"`; }
  function knobHtml(p, v, attrs) {
    const n = toNorm(p, v);
    return `<div class="ctl knob" tabindex="0" role="slider" aria-label="${esc(p.label)}" aria-valuemin="${p.min}" aria-valuemax="${p.max}" aria-valuenow="${v}" ${attrs}>` +
      `<svg viewBox="0 0 48 48" aria-hidden="true"><circle class="kb-trk" cx="24" cy="24" r="18" stroke-dasharray="${ARC} 200" transform="rotate(135 24 24)"/>` +
      `<circle class="kb-val" cx="24" cy="24" r="18" stroke-dasharray="${n * ARC} 200" transform="rotate(135 24 24)"/>` +
      `<circle class="kb-cap" cx="24" cy="24" r="13"/><line class="kb-ptr" x1="24" y1="24" x2="24" y2="12" transform="rotate(${-135 + 270 * n} 24 24)"/></svg>` +
      `<span class="cl">${esc(p.label)}</span><span class="cv">${fmt(p, v)}</span></div>`;
  }
  function ctlHtml(p, vals, scope, fx) {
    const v = vals[p.id] !== undefined ? vals[p.id] : p.def, a = ctlAttrs(scope, fx, p);
    if (p.type === "select") {
      const opt = (o) => `<option value="${esc(o.value)}"${String(o.value) === String(v) ? " selected" : ""}>${esc(o.label)}</option>`;
      const PMM = IG.PM && IG.PM.MODELS;
      if (scope === "dev" && p.id === "model" && PMM) {
        // Modellwahl nach Familien gruppiert
        const list = p.options && p.options.length ? p.options : Object.keys(PMM).map((k) => ({ value: k, label: PMM[k].label || k }));
        const groups = new Map();
        list.forEach((o) => { const f = (PMM[o.value] && PMM[o.value].family) || "other"; if (!groups.has(f)) groups.set(f, []); groups.get(f).push(o); });
        let h = "";
        groups.forEach((os, f) => { h += `<optgroup label="${esc(FAMILY_DE[f] || f)}">${os.map(opt).join("")}</optgroup>`; });
        return `<label class="ctl csel model"><span class="cl">${esc(p.label)}</span><select ${a}>${h}</select></label>`;
      }
      return `<label class="ctl csel"><span class="cl">${esc(p.label)}</span><select ${a}>${(p.options || []).map(opt).join("")}</select></label>`;
    }
    if (p.type === "toggle") return `<button class="ctl ctog${+v ? " on" : ""}" ${a} aria-pressed="${!!+v}"><span class="led"></span><span class="cl">${esc(p.label)}</span></button>`;
    return knobHtml(p, v, a);
  }
  // Nur Regler zeigen, die zum gewählten Modell (Parameter "model") bzw. dessen Familie passen
  function visibleParams(schema, vals) {
    const model = vals && vals.model;
    if (model === undefined || !(IG.PM && IG.PM.MODELS)) return schema || [];
    const fam = IG.PM.MODELS[model] ? IG.PM.MODELS[model].family : undefined;
    return (schema || []).filter((p) => (!p.families || p.families.includes(fam)) && (!p.models || p.models.includes(model)));
  }
  function paramsHtml(schema, vals, scope, fx) {
    const groups = new Map();
    (scope === "dev" ? visibleParams(schema, vals) : schema || []).forEach((p) => { const g = p.group || "Allgemein"; if (!groups.has(g)) groups.set(g, []); groups.get(g).push(p); });
    let h = "";
    groups.forEach((ps, g) => { h += `<section class="dsec"><h3>${esc(g)}</h3><div class="ctrls">${ps.map((p) => ctlHtml(p, vals, scope, fx)).join("")}</div></section>`; });
    return h || `<p class="hint">Keine Parameter.</p>`;
  }
  // Ziel-Objekt + Schema-Eintrag eines Bedienelements
  function ctlRef(el) {
    const tr = track(P.tid);
    if (!tr) return null;
    let obj, schema;
    if (el.dataset.scope === "fx") {
      const m = tr.fx[+el.dataset.fx];
      if (!m) return null;
      obj = m.params || (m.params = {});
      schema = hasFx() && IG.FX.TYPES[m.type] ? IG.FX.TYPES[m.type].params : [];
    } else {
      obj = tr.params || (tr.params = {});
      schema = hasDev() && IG.Devices.TYPES[tr.device] ? IG.Devices.TYPES[tr.device].params : [];
    }
    const p = (schema || []).find((x) => x.id === el.dataset.pid);
    return p ? { tr, obj, p } : null;
  }
  function setCtl(el, v) {
    const r = ctlRef(el);
    if (!r) return;
    r.obj[r.p.id] = v;
    if (el.classList.contains("knob")) {
      const n = toNorm(r.p, v);
      el.querySelector(".kb-val").setAttribute("stroke-dasharray", n * ARC + " 200");
      el.querySelector(".kb-ptr").setAttribute("transform", `rotate(${-135 + 270 * n} 24 24)`);
      el.querySelector(".cv").textContent = fmt(r.p, v);
      el.setAttribute("aria-valuenow", v);
    }
    markDirty(r.tr);
    scheduleMix();
    if (el.dataset.scope === "dev" && r.p.id === "model") {   // Modellwechsel: Panel neu filtern, Spielweisen anpassen
      renderPanel();
      if (U().syncArt) U().syncArt();
    }
  }
  function markDirty(tr) {
    if (!dirty[tr.id]) { dirty[tr.id] = true; renderSub(tr); }
  }

  /* ---------- Geräte-Panel ---------- */
  const P = { open: false, tid: null, tab: "dev", prevFocus: null, kdrag: null, lastTap: { el: null, t: 0 } };
  function openPanel(tid, tab) {
    if (!track(tid)) return;
    P.tid = tid; P.tab = tab || "dev";
    if (!P.open) P.prevFocus = document.activeElement;
    P.open = true;
    $("devPanel").hidden = false;
    document.body.classList.add("modal-open");
    renderPanel();
    $("devClose").focus();
  }
  function closePanel() {
    if (!P.open) return;
    P.open = false; P.kdrag = null;
    $("devPanel").hidden = true;
    document.body.classList.remove("modal-open");
    if (P.prevFocus && P.prevFocus.focus && document.contains(P.prevFocus)) P.prevFocus.focus();
  }
  function refreshPanel(tid) { if (P.open && (!tid || tid === P.tid)) renderPanel(); }
  function renderSub(tr) {
    const sub = $("devSub");
    if (sub) sub.textContent = `SPUR ${tname(tr.id).toUpperCase()} · ${tr.preset || "eigene Einstellung"}${dirty[tr.id] ? " (geändert)" : ""}`;
  }
  function renderPanel() {
    const tr = track(P.tid);
    if (!tr) return closePanel();
    ensureResolved(tr);
    const T = hasDev() ? IG.Devices.TYPES[tr.device] : null;
    $("devSheet").className = "dev-sheet dev-" + (tr.device || "none").replace(/[^\w-]/g, "");
    $("devTitle").textContent = T ? (T.label || tr.device).toUpperCase() : "KEIN GERÄT";
    renderSub(tr);
    [...$("devTabs").children].forEach((b) => b.classList.toggle("sel", b.dataset.tab === P.tab));
    const fxTab = $("devTabs").querySelector('[data-tab="fx"]');
    if (fxTab) fxTab.textContent = "EFFEKT-RACK (" + tr.fx.length + "/" + MAX_FX + ")";
    // Preset-Leiste
    const pk = presetKey(tr);
    $("devPresetBar").innerHTML = hasDev()
      ? `<label class="cl">PRESET <select data-pb="sel" aria-label="Preset">${presetOptions(tr.device, pk)}</select></label>` +
        `<button class="btn sm" data-pb="save">Speichern unter…</button>` +
        `<button class="btn sm warn" data-pb="del"${pk.startsWith("u:") ? "" : " disabled"}>Löschen</button>` +
        `<button class="btn sm" data-pb="reset">Zurücksetzen</button>` +
        `<button class="btn sm" data-pb="exp">Export</button><button class="btn sm" data-pb="imp">Import</button>`
      : "";
    const body = $("devBody");
    const pmNote = tr.device === "acoustic" && U().pmLimited && U().pmLimited()
      ? `<p class="hint">Hinweis: Die physikalische Simulation läuft nur über https:// oder localhost – hier erklingt ein vereinfachter Klang.</p>` : "";
    if (P.tab === "fx") body.innerHTML = rackHtml(tr);
    else body.innerHTML = T ? pmNote + paramsHtml(T.params, tr.params, "dev", -1)
      : `<p class="hint">Geräte-Modul (IG.Devices) nicht geladen – Bedienfeld nicht verfügbar.</p>`;
  }

  // Effekt-Rack
  function rackHtml(tr) {
    if (!hasFx()) return `<p class="hint">Effekt-Modul (IG.FX) nicht geladen – Rack nicht verfügbar.</p>`;
    const T = IG.FX.TYPES, full = tr.fx.length >= MAX_FX;
    const add = `<div class="rack-add"><select id="fxAddSel" aria-label="Effekt wählen">${Object.keys(T).map((k) => `<option value="${esc(k)}">${esc(T[k].label || k)}</option>`).join("")}</select>` +
      `<button class="btn sm" data-rk="add"${full ? " disabled" : ""}>+ Modul</button><span class="hint">${tr.fx.length}/${MAX_FX} Module · Reihenfolge = Signalfluss</span></div>`;
    const mods = tr.fx.map((m, i) => {
      const on = m.on !== false, FT = T[m.type];
      return `<div class="fxmod${on ? "" : " off"}"><div class="fxhead"><span class="fxn">${i + 1}. ${esc(FT ? FT.label || m.type : m.type)}</span>` +
        `<button class="tgl${on ? " on" : ""}" data-rk="on" data-i="${i}" aria-pressed="${on}">${on ? "AN" : "AUS"}</button>` +
        `<button class="btn sm" data-rk="up" data-i="${i}"${i === 0 ? " disabled" : ""} aria-label="Nach oben">▲</button>` +
        `<button class="btn sm" data-rk="down" data-i="${i}"${i === tr.fx.length - 1 ? " disabled" : ""} aria-label="Nach unten">▼</button>` +
        `<button class="btn sm warn" data-rk="del" data-i="${i}" aria-label="Entfernen">✕</button></div>` +
        (FT ? paramsHtml(FT.params, m.params || {}, "fx", i) : `<p class="hint">Unbekannter Effekt-Typ „${esc(m.type)}“.</p>`) + `</div>`;
    }).join("");
    return add + (mods || `<p class="hint">Kein Effekt – das Signal geht direkt zum Spur-Fader.</p>`);
  }
  function onRack(btn) {
    const tr = track(P.tid), act = btn.dataset.rk, i = +btn.dataset.i;
    if (!tr) return;
    if (act === "add") {
      if (tr.fx.length >= MAX_FX) return status("Maximal " + MAX_FX + " Effekte pro Spur.", "warn");
      const type = $("fxAddSel").value;
      tr.fx.push({ type, on: true, params: fxDefaults(type) });
    } else if (act === "on") tr.fx[i].on = tr.fx[i].on === false;
    else if (act === "up" && i > 0) tr.fx.splice(i - 1, 0, tr.fx.splice(i, 1)[0]);
    else if (act === "down" && i < tr.fx.length - 1) tr.fx.splice(i + 1, 0, tr.fx.splice(i, 1)[0]);
    else if (act === "del") tr.fx.splice(i, 1);
    else return;
    dirty[tr.id] = true;
    renderPanel();
    scheduleMix();
  }

  // Preset-Leiste
  function onPresetBar(e) {
    const t = e.target, tr = track(P.tid);
    if (!tr || !t.dataset.pb) return;
    const pb = t.dataset.pb;
    if (pb === "sel") { if (e.type !== "change") return; applyPresetTo(tr, tr.device, t.value); }
    else if (e.type !== "click") return;
    else if (pb === "save") {
      let name = (window.prompt("Name für das eigene Preset:", tr.preset ? tr.preset + " (eigen)" : "Mein Preset") || "").trim().slice(0, 40);
      if (!name) return;
      if (factory(tr.device)[name]) name += " (eigen)";
      const all = userAll(), bucket = all[tr.device] || (all[tr.device] = {});
      if (bucket[name] && !window.confirm(`Preset „${name}“ überschreiben?`)) return;
      bucket[name] = { params: clone(tr.params), fx: clone(tr.fx || []) };
      if (!userWrite(all)) return;
      tr.preset = name; dirty[tr.id] = false;
      status("PRESET GESPEICHERT: " + name, "");
    } else if (pb === "del") {
      const k = presetKey(tr);
      if (!k.startsWith("u:")) return;
      const name = k.slice(2);
      if (!window.confirm(`Eigenes Preset „${name}“ endgültig löschen?`)) return;
      const all = userAll();
      if (all[tr.device]) delete all[tr.device][name];
      if (!userWrite(all)) return;
      tr.preset = ""; dirty[tr.id] = true;
      status("PRESET GELÖSCHT: " + name, "warn");
    } else if (pb === "reset") {
      applyPresetTo(tr, tr.device, presetKey(tr));
      status("GERÄT ZURÜCKGESETZT" + (tr.preset ? " auf " + tr.preset : " auf Standardwerte"), "");
    } else if (pb === "exp") {
      const blob = new Blob([JSON.stringify({ irongridPresets: 1, presets: userAll() }, null, 1)], { type: "application/json" });
      U().downloadBlob(blob, "irongrid-presets.json");
      status("EIGENE PRESETS EXPORTIERT", "");
      return;
    } else if (pb === "imp") { $("filePresets").click(); return; }
    else return;
    renderPanel();
    U().renderMixer();
  }
  function importPresets(file) {
    if (!file) return;
    const rd = new FileReader();
    rd.onerror = () => fail(new Error("Preset-Datei konnte nicht gelesen werden."));
    rd.onload = U().guard(() => {
      let o;
      try { o = JSON.parse(rd.result); } catch (e) { throw new Error("Keine gültige JSON-Datei."); }
      const src = o && o.presets && typeof o.presets === "object" ? o.presets : o;
      if (!src || typeof src !== "object") throw new Error("Keine Presets in der Datei gefunden.");
      const all = userAll();
      let n = 0;
      Object.keys(src).forEach((type) => {
        if (hasDev() && !IG.Devices.TYPES[type]) return;
        const b = src[type];
        if (!b || typeof b !== "object") return;
        all[type] = all[type] || {};
        Object.keys(b).forEach((name) => { if (b[name] && typeof b[name].params === "object") { all[type][name] = { params: b[name].params, fx: Array.isArray(b[name].fx) ? b[name].fx : [] }; n++; } });
      });
      if (!n) throw new Error("Keine gültigen Presets in der Datei gefunden.");
      if (userWrite(all)) status(n + " PRESET(S) IMPORTIERT", "");
      renderPanel(); U().renderMixer();
    });
    rd.readAsText(file);
  }

  // Knob-Interaktion: vertikal ziehen (Shift = fein), Doppelklick/-tipp = Default, Pfeiltasten
  function knobDown(e) {
    const el = e.target.closest(".knob");
    if (!el || (e.pointerType === "mouse" && e.button !== 0)) return;
    e.preventDefault();
    const r = ctlRef(el);
    if (!r) return;
    const now = performance.now();
    if (P.lastTap.el === el && now - P.lastTap.t < 320) {
      P.lastTap.el = null;
      setCtl(el, r.p.def);
      return;
    }
    P.lastTap = { el, t: now };
    try { el.setPointerCapture(e.pointerId); } catch (x) { /* egal */ }
    P.kdrag = { el, id: e.pointerId, y: e.clientY, n: toNorm(r.p, r.obj[r.p.id] !== undefined ? r.obj[r.p.id] : r.p.def), p: r.p };
    el.classList.add("act");
    el.focus({ preventScroll: true });
  }
  function knobMove(e) {
    const d = P.kdrag;
    if (!d || e.pointerId !== d.id) return;
    e.preventDefault();
    const sens = e.shiftKey ? 700 : 180;
    const v = fromNorm(d.p, d.n + (d.y - e.clientY) / sens);
    const r = ctlRef(d.el);
    if (r && r.obj[d.p.id] !== v) setCtl(d.el, v);
  }
  function knobUp(e) {
    const d = P.kdrag;
    if (!d || e.pointerId !== d.id) return;
    d.el.classList.remove("act");
    P.kdrag = null;
  }
  function knobKey(e) {
    const el = e.target.closest && e.target.closest(".knob");
    if (!el) return;
    const r = ctlRef(el);
    if (!r) return;
    const cur = toNorm(r.p, r.obj[r.p.id] !== undefined ? r.obj[r.p.id] : r.p.def);
    const fine = r.p.step ? Math.max(0.01, toNorm(r.p, r.p.min + r.p.step)) : 0.01;
    const m = { ArrowUp: fine, ArrowRight: fine, ArrowDown: -fine, ArrowLeft: -fine, PageUp: 0.1, PageDown: -0.1 }[e.key];
    let v;
    if (m !== undefined) v = fromNorm(r.p, cur + m * (e.shiftKey ? 0.2 : 1));
    else if (e.key === "Home") v = r.p.min;
    else if (e.key === "End") v = r.p.max;
    else if (e.key === "Delete" || e.key === "Backspace") v = r.p.def;
    else return;
    e.preventDefault();
    setCtl(el, v);
  }
  function onBodyClick(e) {
    const rk = e.target.closest("[data-rk]");
    if (rk) return onRack(rk);
    const tg = e.target.closest(".ctog");
    if (tg) {
      const r = ctlRef(tg);
      if (!r) return;
      const v = +r.obj[r.p.id] ? 0 : 1;
      tg.classList.toggle("on", !!v); tg.setAttribute("aria-pressed", !!v);
      setCtl(tg, v);
    }
  }
  function onBodyChange(e) {
    const t = e.target;
    if (t.tagName === "SELECT" && t.dataset.pid) setCtl(t, t.value);
  }

  /* ---------- Live-Spiel ---------- */
  const L = { open: false, oct: Object.assign({}, DEF_OCT), lock: false, rec: false, held: new Map(), noteCount: new Map(), ptr: new Set(), take: null, lastTake: null, midi: null };
  const KEYMAP = { KeyZ: 0, KeyS: 1, KeyX: 2, KeyD: 3, KeyC: 4, KeyV: 5, KeyG: 6, KeyB: 7, KeyH: 8, KeyN: 9, KeyJ: 10, KeyM: 11, Comma: 12, KeyL: 13, Period: 14, Semicolon: 15, Slash: 16,
    KeyQ: 12, Digit2: 13, KeyW: 14, Digit3: 15, KeyE: 16, KeyR: 17, Digit5: 18, KeyT: 19, Digit6: 20, KeyY: 21, Digit7: 22, KeyU: 23, KeyI: 24, Digit9: 25, KeyO: 26, Digit0: 27, KeyP: 28 };
  const PADMAP = { KeyZ: 0, KeyX: 1, KeyC: 2, KeyV: 3, KeyB: 4, KeyN: 5, KeyA: 0, KeyS: 1, KeyD: 2, KeyF: 3, KeyG: 4, KeyH: 5, Digit1: 0, Digit2: 1, Digit3: 2, Digit4: 3, Digit5: 4, Digit6: 5 };
  const liveTrack = () => U().track();
  const isPadTrack = (t) => t === "drums" || t === "vox";
  const drumRows = () => U().drumRows();
  function inScale(m) {
    const s = song();
    const sc = s && IG.Music && IG.Music.SCALES && IG.Music.SCALES[s.scale];
    if (!sc) return true;
    return sc.includes((((m - s.root) % 12) + 12) % 12);
  }
  const noteName = (m) => (IG.Music && typeof IG.Music.noteName === "function" ? IG.Music.noteName(m) : String(m));

  function buildKeys() {
    if (!inited) return;
    releaseAll();
    const t = liveTrack(), box = $("liveKeys");
    $("liveTarget").textContent = tname(t).toUpperCase();
    $("octWrap").style.visibility = isPadTrack(t) ? "hidden" : "";
    $("lockWrap").style.visibility = isPadTrack(t) ? "hidden" : "";
    if (isPadTrack(t)) {
      const labels = t === "drums" ? drumRows().map((r) => (U().DRUM_LABELS && U().DRUM_LABELS[r]) || r) : VOX_LABELS;
      const keys = t === "drums" ? drumRows() : [0, 1, 2, 3, 4, 5];
      box.className = "livekeys pads";
      box.innerHTML = keys.map((k, i) => `<div class="key pad" data-note="${esc(k)}"><b>${esc(labels[i])}</b><small>${"YXCVBN"[i] || ""}</small></div>`).join("");
      return;
    }
    const base = L.oct[t] || 48;
    $("octLbl").textContent = noteName(base) + "–" + noteName(base + 24);
    const BLACK = [1, 3, 6, 8, 10];
    let whites = "", blacks = "", wi = 0;
    const nW = 15;
    for (let m = base; m <= base + 24; m++) {
      const dis = L.lock && !inScale(m) ? " dis" : "";
      if (BLACK.includes(((m % 12) + 12) % 12)) {
        blacks += `<div class="key bk${dis}" data-note="${m}" style="left:${(wi / nW) * 100}%;width:${(100 / nW) * 0.62}%"></div>`;
      } else {
        whites += `<div class="key wk${dis}" data-note="${m}">${m % 12 === 0 ? `<small>${esc(noteName(m))}</small>` : ""}</div>`;
        wi++;
      }
    }
    box.className = "livekeys piano";
    box.innerHTML = `<div class="wrow">${whites}</div>${blacks}`;
  }
  function keyNoteValue(el) {
    const v = el.dataset.note;
    return liveTrack() === "drums" ? v : +v;
  }
  function highlight(note, on) {
    const k = String(note), c = (L.noteCount.get(k) || 0) + (on ? 1 : -1);
    if (c <= 0) L.noteCount.delete(k); else L.noteCount.set(k, c);
    const box = $("liveKeys");
    if (!box) return;
    box.querySelectorAll(`[data-note="${CSS && CSS.escape ? CSS.escape(k) : k}"]`).forEach((el) => el.classList.toggle("down", c > 0));
  }
  function noteOn(src, note, vel) {
    const tid = liveTrack();
    if (L.held.has(src)) noteOff(src);
    if (!isPadTrack(tid) && L.lock && !inScale(note)) return;
    let eng;
    try { eng = U().ensureEngine(); } catch (e) { return fail(e); }
    const art = !isPadTrack(tid) && U().art ? U().art() : "norm";
    try {
      if (typeof eng.noteOn === "function") { if (art !== "norm") eng.noteOn(tid, note, vel, art); else eng.noteOn(tid, note, vel); }
      else if (typeof eng.preview === "function") eng.preview(tid, note, vel);
    } catch (e) { fail(e); }
    const h = { tid, note, vel, art, t0: performance.now(), rec: null };
    try { h.rec = recStart(tid, note, vel, art); } catch (e) { fail(e); }
    L.held.set(src, h);
    highlight(note, true);
  }
  function noteOff(src) {
    const h = L.held.get(src);
    if (!h) return;
    L.held.delete(src);
    const eng = U().eng();
    try { if (eng && typeof eng.noteOff === "function") eng.noteOff(h.tid, h.note); } catch (e) { fail(e); }
    if (h.rec) { try { recEnd(h); } catch (e) { fail(e); } }
    highlight(h.note, false);
  }
  function releaseAll() {
    [...L.held.keys()].forEach(noteOff);
    L.ptr.clear();
    const eng = U() && U().eng();
    try { if (eng && typeof eng.allNotesOff === "function") eng.allNotesOff(); } catch (e) { fail(e); }
  }
  // Pointer: Multi-Touch + Glissando
  function keyAt(x, y) {
    const el = document.elementFromPoint(x, y);
    const k = el && el.closest ? el.closest("#liveKeys .key") : null;
    return k && !k.classList.contains("dis") ? k : null;
  }
  function velFor(k, y) {
    const r = k.getBoundingClientRect();
    return +(0.35 + 0.65 * clamp((y - r.top) / Math.max(1, r.height), 0, 1)).toFixed(2);
  }
  function keysDown(e) {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    e.preventDefault();
    try { $("liveKeys").setPointerCapture(e.pointerId); } catch (x) { /* egal */ }
    L.ptr.add(e.pointerId);
    const k = keyAt(e.clientX, e.clientY);
    if (k) noteOn("p" + e.pointerId, keyNoteValue(k), velFor(k, e.clientY));
  }
  function keysMove(e) {
    if (!L.ptr.has(e.pointerId)) return;
    const k = keyAt(e.clientX, e.clientY), src = "p" + e.pointerId, h = L.held.get(src);
    const nv = k ? keyNoteValue(k) : null;
    if (h && h.note === nv) return;
    if (h) noteOff(src);
    if (k) noteOn(src, nv, velFor(k, e.clientY));
  }
  function keysUp(e) {
    if (!L.ptr.has(e.pointerId)) return;
    L.ptr.delete(e.pointerId);
    noteOff("p" + e.pointerId);
  }
  // Computertastatur (Layout-unabhängig über event.code)
  function typingTarget(t) {
    if (!t || !t.tagName) return false;
    const tag = t.tagName;
    return t.isContentEditable || tag === "TEXTAREA" || tag === "SELECT" || (tag === "INPUT" && !/^(range|checkbox|radio|button)$/i.test(t.type));
  }
  function codeToNote(code) {
    const t = liveTrack();
    if (isPadTrack(t)) {
      const i = PADMAP[code];
      if (i === undefined) return undefined;
      return t === "drums" ? drumRows()[i] : i;
    }
    const o = KEYMAP[code];
    return o === undefined ? undefined : (L.oct[t] || 48) + o;
  }
  function onKeyDown(e) {
    if (e.key === "Escape" && P.open) { e.preventDefault(); closePanel(); return; }
    if (!L.open || P.open || e.code === "Space" || e.ctrlKey || e.metaKey || e.altKey || typingTarget(e.target)) return;
    const note = codeToNote(e.code);
    if (note === undefined) return;
    e.preventDefault();
    if (e.repeat || L.held.has("k" + e.code)) return;
    noteOn("k" + e.code, note, 0.85);
  }
  function onKeyUp(e) { if (L.held.has("k" + e.code)) noteOff("k" + e.code); }

  // Web MIDI
  function setMidiStat(txt) { const el = $("midiStat"); if (el) el.textContent = "MIDI: " + txt; }
  async function connectMidi() {
    if (typeof navigator.requestMIDIAccess !== "function") {
      setMidiStat("nicht unterstützt");
      throw new Error("Web MIDI wird von diesem Browser nicht unterstützt (z.B. iOS/Safari). Bitte Chrome, Edge oder Firefox am Desktop/Android nutzen.");
    }
    try { U().ensureEngine(); } catch (e) { fail(e); }
    setMidiStat("verbinde …");
    try {
      L.midi = await navigator.requestMIDIAccess({ sysex: false });
    } catch (e) {
      setMidiStat("verweigert");
      throw new Error("MIDI-Zugriff nicht möglich: " + (e && e.message ? e.message : e));
    }
    bindMidi();
    L.midi.onstatechange = () => bindMidi();
    $("btnMidi").classList.add("on");
  }
  function bindMidi() {
    const names = [];
    L.midi.inputs.forEach((inp) => { inp.onmidimessage = onMidi; names.push(inp.name || "MIDI-Eingang"); });
    setMidiStat(names.length ? names.join(", ") : "kein Gerät gefunden");
    status(names.length ? "MIDI VERBUNDEN: " + names.join(", ") : "MIDI BEREIT – kein Eingangsgerät gefunden", names.length ? "" : "warn");
  }
  function mapMidi(n) {
    const t = liveTrack();
    if (t === "drums") {
      const rows = drumRows();
      const idx = [35, 36].includes(n) ? 0 : [37, 38, 39, 40].includes(n) ? 1 : [42, 44].includes(n) ? 2 : n === 46 ? 3 : [41, 43, 45, 47, 48, 50].includes(n) ? 4 : 5;
      return rows[idx];
    }
    if (t === "vox") return (((n - 36) % 6) + 6) % 6;
    return n;
  }
  function onMidi(ev) {
    try {
      const d = ev.data;
      if (!d || d.length < 2) return;
      const st = d[0] & 0xf0, n = d[1], v = d.length > 2 ? d[2] : 0;
      if (st === 0x90 && v > 0) noteOn("m" + n, mapMidi(n), +(v / 127).toFixed(3));
      else if (st === 0x80 || (st === 0x90 && v === 0)) noteOff("m" + n);
      else if (st === 0xb0 && (n === 120 || n === 123)) releaseAll();
      else if (st === 0xb0 && n === 1) setExpr({ vibrato: v / 127 });       // Modulationsrad
      else if (st === 0xb0 && n === 11) setExpr({ pressure: v / 127 });     // Expression
      else if (st === 0xb0 && n === 74) setExpr({ bright: v / 127 });       // Helligkeit
      else if (st === 0xd0) setExpr({ pressure: n / 127 });                 // Kanal-Aftertouch
      else if (st === 0xa0) setExpr({ pressure: v / 127 });                 // polyphoner Aftertouch
    } catch (e) { fail(e); }
  }

  // Ausdruck (X/Y-Feld: X = Position, Y = Druck; bleibt stehen) + Vibrato/Helligkeit -> eng.setExpression
  const X = { pressure: 0.7, position: 0.3, vibrato: 0, bright: 0.5, raf: 0, ptr: null };
  function drawExpr() {
    const dot = $("xyDot");
    if (dot) { dot.style.left = X.position * 100 + "%"; dot.style.top = (1 - X.pressure) * 100 + "%"; }
    const vb = $("rngVib"), br = $("rngBright");
    if (vb) vb.value = Math.round(X.vibrato * 100);
    if (br) br.value = Math.round(X.bright * 100);
  }
  function sendExpr() {
    if (X.raf) return;
    X.raf = requestAnimationFrame(() => {
      X.raf = 0;
      const eng = U().eng();
      if (!eng || typeof eng.setExpression !== "function") return;
      try { eng.setExpression(liveTrack(), { pressure: X.pressure, vibrato: X.vibrato, bright: X.bright, position: X.position }); } catch (e) { fail(e); }
    });
  }
  function setExpr(o) {
    Object.keys(o).forEach((k) => (X[k] = +clamp(o[k], 0, 1).toFixed(3)));
    drawExpr();
    sendExpr();
  }
  function xyFromEvent(e) {
    const r = $("xyPad").getBoundingClientRect();
    setExpr({ position: (e.clientX - r.left) / Math.max(1, r.width), pressure: 1 - (e.clientY - r.top) / Math.max(1, r.height) });
  }
  function xyDown(e) {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    e.preventDefault();
    try { U().ensureEngine(); } catch (x) { /* Engine fehlt: Ausdruck nur optisch */ }
    try { $("xyPad").setPointerCapture(e.pointerId); } catch (x) { /* egal */ }
    X.ptr = e.pointerId;
    xyFromEvent(e);
  }
  function xyMove(e) { if (X.ptr === e.pointerId) xyFromEvent(e); }
  function xyUp(e) { if (X.ptr === e.pointerId) X.ptr = null; }

  // Live-Aufnahme
  function snapshot(pid, tid) {
    const s = song(), pat = s.patterns[pid];
    const take = L.take || (L.take = { snaps: new Map() });
    const k = pid + "\u0000" + tid;
    if (!take.snaps.has(k)) take.snaps.set(k, clone(tid === "drums" ? pat.drums : pat[tid]));
    L.lastTake = take;
    $("btnUndoRec").disabled = false;
  }
  function recStart(tid, note, vel, art) {
    if (!L.rec) return null;
    const eng = U().eng();
    if (!eng || typeof eng.getPosition !== "function") { status("Aufnahme nicht möglich: Engine ohne getPosition().", "err"); return null; }
    const pos = eng.getPosition();
    if (!pos || !pos.playing) return null;
    const s = song(), n = s.steps || 32, pat = s.patterns[pos.pattern];
    if (!pat) return null;
    let step = Math.round((+pos.step || 0) + (+pos.frac || 0));
    if (step >= n) step -= n;                      // Quantisierung über das Pattern-Ende: Anfang
    snapshot(pos.pattern, tid);
    vel = +clamp(vel, 0.05, 1).toFixed(2);
    if (tid === "drums") {
      const row = typeof note === "number" ? drumRows()[note] : note;
      if (!pat.drums[row]) return null;
      pat.drums[row][step] = vel;
      U().refreshTrack(pos.pattern, tid);
      return null;
    }
    const arr = pat[tid] || (pat[tid] = []);
    for (let i = arr.length - 1; i >= 0; i--) if (arr[i].step === step && arr[i].note === note) arr.splice(i, 1);
    const ev = { step, len: 1, note, vel };
    if (art && art !== "norm") ev.art = art;
    arr.push(ev);
    arr.sort((a, b) => a.step - b.step || a.note - b.note);
    U().refreshTrack(pos.pattern, tid);
    return { pid: pos.pattern, ev, stepMs: 60000 / (s.bpm || 120) / 4, n };
  }
  function recEnd(h) {
    const r = h.rec;
    r.ev.len = Math.max(1, Math.min(r.n - r.ev.step, Math.round((performance.now() - h.t0) / r.stepMs)));
    U().refreshTrack(r.pid, h.tid);
  }
  function toggleRec() {
    L.rec = !L.rec;
    L.take = null;
    $("btnRec").classList.toggle("on", L.rec);
    $("btnRec").setAttribute("aria-pressed", L.rec);
    if (L.rec) {
      const eng = U().ensureEngine();
      if (typeof eng.getPosition !== "function") status("Hinweis: Engine ohne getPosition() – Aufnahme nicht möglich.", "err");
      if (!eng.isPlaying) U().play("loop");
      status("● REC – gespielte Noten werden ins klingende Pattern (" + tname(liveTrack()) + ") geschrieben", "warn");
    } else status("AUFNAHME BEENDET", "");
  }
  function undoRec() {
    const take = L.lastTake, s = song();
    if (!take || !s) return;
    take.snaps.forEach((data, k) => {
      const [pid, tid] = k.split("\u0000"), pat = s.patterns[pid];
      if (!pat) return;
      if (tid === "drums") pat.drums = data; else pat[tid] = data;
      U().refreshTrack(pid, tid);
    });
    L.lastTake = null;
    if (L.take === take) L.take = null;
    $("btnUndoRec").disabled = true;
    status("LETZTE AUFNAHME RÜCKGÄNGIG GEMACHT", "warn");
  }

  // Leiste auf-/zuklappen; Höhe als CSS-Variable, damit nichts verdeckt wird
  function syncLiveHeight() {
    const bar = $("liveBar");
    if (bar) document.documentElement.style.setProperty("--live-h", bar.offsetHeight + "px");
  }
  function toggleLive(force) {
    L.open = typeof force === "boolean" ? force : !L.open;
    $("liveInner").hidden = !L.open;
    $("liveToggle").setAttribute("aria-expanded", L.open);
    $("liveToggle").textContent = (L.open ? "▼" : "▲") + " LIVE-SPIEL";
    $("liveBar").classList.toggle("open", L.open);
    if (L.open) buildKeys(); else releaseAll();
    requestAnimationFrame(syncLiveHeight);
  }
  function shiftOct(d) {
    const t = liveTrack();
    if (isPadTrack(t)) return;
    L.oct[t] = clamp((L.oct[t] || 48) + d * 12, 12, 96);
    buildKeys();
  }

  /* ---------- Init / Hooks für ui.js ---------- */
  function init() {
    if (inited || !U()) return;
    inited = true;
    const g = U().guard, on = (id, ev, fn, opt) => { const el = $(id); if (el) el.addEventListener(ev, g(fn), opt); };
    // Panel
    on("devClose", "click", closePanel);
    on("devPanel", "click", (e) => { if (e.target === $("devPanel")) closePanel(); });
    on("devTabs", "click", (e) => { const b = e.target.closest("[data-tab]"); if (b) { P.tab = b.dataset.tab; renderPanel(); } });
    ["click", "change"].forEach((ev) => on("devPresetBar", ev, onPresetBar));
    on("filePresets", "change", (e) => { importPresets(e.target.files[0]); e.target.value = ""; });
    on("devBody", "pointerdown", knobDown);
    on("devBody", "pointermove", knobMove);
    ["pointerup", "pointercancel", "lostpointercapture"].forEach((ev) => on("devBody", ev, knobUp));
    on("devBody", "keydown", knobKey);
    on("devBody", "click", onBodyClick);
    on("devBody", "change", onBodyChange);
    // Live-Leiste
    on("liveToggle", "click", () => toggleLive());
    on("octDown", "click", () => shiftOct(-1));
    on("octUp", "click", () => shiftOct(1));
    on("chkLock", "change", (e) => { L.lock = e.target.checked; buildKeys(); });
    on("btnRec", "click", toggleRec);
    on("btnUndoRec", "click", undoRec);
    on("btnMidi", "click", () => { connectMidi().catch(fail); });
    on("liveKeys", "pointerdown", keysDown);
    on("liveKeys", "pointermove", keysMove);
    ["pointerup", "pointercancel", "lostpointercapture"].forEach((ev) => on("liveKeys", ev, keysUp));
    $("liveKeys").addEventListener("contextmenu", (e) => e.preventDefault());
    on("xyPad", "pointerdown", xyDown);
    on("xyPad", "pointermove", xyMove);
    ["pointerup", "pointercancel", "lostpointercapture"].forEach((ev) => on("xyPad", ev, xyUp));
    on("rngVib", "input", (e) => setExpr({ vibrato: e.target.value / 100 }));
    on("rngBright", "input", (e) => setExpr({ bright: e.target.value / 100 }));
    drawExpr();
    document.addEventListener("keydown", g(onKeyDown));
    document.addEventListener("keyup", g(onKeyUp));
    window.addEventListener("blur", g(releaseAll));
    document.addEventListener("visibilitychange", g(() => { if (document.hidden) releaseAll(); }));
    window.addEventListener("resize", () => requestAnimationFrame(syncLiveHeight));
    buildKeys();
    syncLiveHeight();
    if (song()) U().renderMixer();               // Mixer-Streifen mit Geräte-Auswahl neu zeichnen
    // fehlende Module meldet ui.js beim Start in der Statuszeile
  }
  function onSong() {
    if (!inited) return;
    L.take = null; L.lastTake = null;
    const b = $("btnUndoRec"); if (b) b.disabled = true;
    Object.keys(dirty).forEach((k) => delete dirty[k]);
    buildKeys();
    if (P.open) { if (track(P.tid)) renderPanel(); else closePanel(); }
  }
  function onTrack() { if (inited) { buildKeys(); sendExpr(); } }

  IG.UIDev = { init, stripHtml, onMixer, onSong, onTrack, openPanel, closePanel, isPanelOpen: () => P.open };
  if (IG.UI && IG.UI.ready) init();               // falls ui.js schon initialisiert hat
})();
