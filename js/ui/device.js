window.IG = window.IG || {};
/* IRONGRID UI v2 – Gerät & Rack: Bedienfeld aus Schema (Knobs, Select, Toggle, families/models-Filter), Presets, Effekt-Rack */
(function () {
  "use strict";
  const IG = window.IG, UI = IG.UI, S = UI.S, $ = UI.$, esc = UI.esc, clamp = UI.clamp;
  const clone = UI.clone;
  const LS_KEY = "irongrid.presets", MAX_FX = 6, ARC = 2 * Math.PI * 18 * 0.75;
  const FAMILY_DE = { pluck: "Gezupft / Angeschlagen", bow: "Gestrichen", wind: "Geblasen", perc: "Schlagwerk", other: "Weitere" };
  const hasDev = () => !!(IG.Devices && IG.Devices.TYPES);
  const hasFx = () => !!(IG.FX && IG.FX.TYPES);
  const D = { tab: "dev", kdrag: null, lastTap: { el: null, t: 0 }, dirty: {} };
  UI.openDevice = function (tid, tab) { if (tid) UI.selectTrack(tid); if (tab) D.tab = tab; UI.showDock("device"); UI.invalidate("device"); };

  /* ---------- Defaults / erlaubte Geräte ---------- */
  const schemaDefaults = (params) => { const o = {}; (params || []).forEach((p) => (o[p.id] = p.def)); return o; };
  function devDefaults(type) {
    if (IG.Devices && typeof IG.Devices.defaults === "function") { try { const d = IG.Devices.defaults(type); if (d) return clone(d); } catch (e) { UI.fail(e); } }
    return schemaDefaults(hasDev() && IG.Devices.TYPES[type] ? IG.Devices.TYPES[type].params : []);
  }
  function fxDefaults(type) {
    if (IG.FX && typeof IG.FX.defaults === "function") { try { const d = IG.FX.defaults(type); if (d) return clone(d); } catch (e) { UI.fail(e); } }
    return schemaDefaults(hasFx() && IG.FX.TYPES[type] ? IG.FX.TYPES[type].params : []);
  }
  function devTypesFor(tr) {
    if (!hasDev() || !tr) return [];
    const T = IG.Devices.TYPES, keys = Object.keys(T);
    if (tr.kind === "drums") return keys.filter((k) => k === "drum");
    const role = tr.role === "fx" ? "lead" : tr.role === "perc" ? "drums" : tr.role;
    const l = keys.filter((k) => (T[k].tracks || []).includes(role));
    return l.length ? l : keys.filter((k) => k !== "drum" && k !== "vox");
  }
  function ensureResolved(tr) {
    if (!tr) return;
    if (!tr.device && IG.Devices && typeof IG.Devices.resolve === "function") { try { IG.Devices.resolve(tr); } catch (e) { UI.fail(e); } }
    if (!tr.params || typeof tr.params !== "object") tr.params = {};
    if (!Array.isArray(tr.fx)) tr.fx = [];
  }
  // Neue Spur: erstes erlaubtes Gerät mit erstem Werks-Preset
  UI.initDevice = function (tr) {
    if (tr.device || !hasDev()) return ensureResolved(tr);
    const type = devTypesFor(tr)[0];
    if (!type) return ensureResolved(tr);
    const first = Object.keys(factory(type))[0];
    applyPresetTo(tr, type, first ? "f:" + first : "");
  };

  /* ---------- Presets ---------- */
  const factory = (type) => (IG.Devices && IG.Devices.PRESETS && IG.Devices.PRESETS[type]) || {};
  function userAll() { try { const o = JSON.parse(localStorage.getItem(LS_KEY) || "{}"); return o && typeof o === "object" ? o : {}; } catch (e) { return {}; } }
  function userWrite(o) { try { localStorage.setItem(LS_KEY, JSON.stringify(o)); return true; } catch (e) { UI.status("Presets konnten nicht gespeichert werden (Browser-Speicher nicht verfügbar).", "err"); return false; } }
  const userOf = (type) => userAll()[type] || {};
  function presetKey(tr) {
    if (!tr.preset) return "";
    if (factory(tr.device)[tr.preset]) return "f:" + tr.preset;
    return (userOf(tr.device)[tr.preset] ? "u:" : "f:") + tr.preset;
  }
  function presetOptions(type, cur) {
    const f = Object.keys(factory(type)), fs = new Set(f), u = Object.keys(userOf(type)).filter((n) => !fs.has(n));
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
    } else if (kind === "f" && IG.Devices && typeof IG.Devices.applyPreset === "function") IG.Devices.applyPreset(tr, type, name);
    else { tr.device = type; tr.preset = ""; tr.params = devDefaults(type); }
    ensureResolved(tr);
    D.dirty[tr.id] = false;
  }

  /* ---------- Knob-Mathematik ---------- */
  const isLog = (p) => p.curve === "log" && p.min > 0 && p.max > p.min;
  function toNorm(p, v) {
    v = +v; if (!isFinite(v)) v = +p.def || 0;
    if (p.max === p.min) return 0;
    return clamp(isLog(p) ? Math.log(v / p.min) / Math.log(p.max / p.min) : (v - p.min) / (p.max - p.min), 0, 1);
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
  UI.paramNorm = toNorm; UI.paramFromNorm = fromNorm; UI.paramFmt = fmt;

  /* ---------- Bedienelemente ---------- */
  const ctlAttrs = (scope, fx, p) => `data-scope="${scope}" data-fx="${fx}" data-pid="${esc(p.id)}"`;
  function knobHtml(p, v, attrs) {
    const n = toNorm(p, v);
    return `<div class="ctl knob" tabindex="0" role="slider" aria-label="${esc(p.label)}" aria-valuemin="${p.min}" aria-valuemax="${p.max}" aria-valuenow="${v}" title="${esc(p.label)} – ziehen; Doppelklick: Standard" ${attrs}>` +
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
  function ctlRef(el) {
    const tr = UI.selTrack();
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
    const isModel = el.dataset.scope === "dev" && r.p.id === "model";
    UI.edit((r.p.label || r.p.id), () => { r.obj[r.p.id] = v; }, { key: "p" + r.tr.id + el.dataset.scope + el.dataset.fx + r.p.id, views: isModel ? ["device", "piano"] : [] });
    if (el.classList.contains("knob")) {
      const n = toNorm(r.p, v);
      el.querySelector(".kb-val").setAttribute("stroke-dasharray", n * ARC + " 200");
      el.querySelector(".kb-ptr").setAttribute("transform", `rotate(${-135 + 270 * n} 24 24)`);
      el.querySelector(".cv").textContent = fmt(r.p, v);
      el.setAttribute("aria-valuenow", v);
    }
    if (!D.dirty[r.tr.id]) { D.dirty[r.tr.id] = true; renderSub(r.tr); }
  }

  /* ---------- Rendern ---------- */
  function build() {
    $("paneDevice").innerHTML = `<div class="pane-tb">` +
      `<span class="pr-title" id="devTrack"></span>` +
      `<label class="fld-i">Gerät <select id="devType" aria-label="Gerät"></select></label>` +
      `<label class="fld-i">Preset <select id="devPreset" data-pb="sel" aria-label="Preset"></select></label>` +
      `<button class="btn sm" data-pb="save" data-ico="save">Speichern unter…</button>` +
      `<button class="btn sm" data-pb="del" data-ico="trash">Löschen</button>` +
      `<button class="btn sm" data-pb="reset">Zurücksetzen</button>` +
      `<button class="btn sm" data-pb="exp" data-ico="export" title="Eigene Presets als JSON exportieren">Export</button>` +
      `<button class="btn sm" data-pb="imp" data-ico="open" title="Presets aus JSON importieren">Import</button>` +
      `<span class="tb-sp"></span><div class="seg" id="devTabs" role="tablist"><button data-tab="dev" role="tab">Gerät</button><button data-tab="fx" role="tab">Effekt-Rack</button></div></div>` +
      `<div class="dev-scroll"><div class="dev-sheet" id="devSheet"><div class="plate"><span class="screw"></span><div><div class="dev-title" id="devTitle"></div><div class="dev-sub" id="devSub"></div></div><span class="screw"></span></div>` +
      `<div class="devbody" id="devBody"></div></div></div>`;
    UI.fillIcons($("paneDevice"));
    const g = UI.guard, pane = $("paneDevice"), body = $("devBody");
    pane.querySelector(".pane-tb").addEventListener("click", g(onBar));
    pane.querySelector(".pane-tb").addEventListener("change", g(onBar));
    $("devTabs").addEventListener("click", g((e) => { const b = e.target.closest("[data-tab]"); if (b) { D.tab = b.dataset.tab; render(); } }));
    body.addEventListener("pointerdown", g(knobDown));
    body.addEventListener("pointermove", g(knobMove));
    ["pointerup", "pointercancel", "lostpointercapture"].forEach((ev) => body.addEventListener(ev, g(knobUp)));
    body.addEventListener("keydown", g(knobKey));
    body.addEventListener("click", g(onBodyClick));
    body.addEventListener("change", g(onBodyChange));
    $("filePresets").addEventListener("change", g((e) => { importPresets(e.target.files[0]); e.target.value = ""; }));
  }
  function renderSub(tr) {
    const sub = $("devSub");
    if (sub) sub.textContent = `${tr.name} · ${tr.preset || "eigene Einstellung"}${D.dirty[tr.id] ? " (geändert)" : ""}`;
  }
  function render() {
    if (!$("devBody")) build();
    const tr = UI.selTrack();
    if (!tr) { $("devBody").innerHTML = `<p class="hint">Keine Spur gewählt.</p>`; return; }
    ensureResolved(tr);
    const T = hasDev() ? IG.Devices.TYPES[tr.device] : null;
    $("devTrack").innerHTML = `<i class="dot" style="background:${esc(UI.trackColor(tr))}"></i>${esc(tr.name)}`;
    $("devType").innerHTML = devTypesFor(tr).map((k) => `<option value="${esc(k)}"${k === tr.device ? " selected" : ""}>${esc(IG.Devices.TYPES[k].label || k)}</option>`).join("") || `<option>${esc(tr.device || "–")}</option>`;
    const pk = presetKey(tr);
    $("devPreset").innerHTML = hasDev() ? presetOptions(tr.device, pk) : "";
    $("paneDevice").querySelector('[data-pb="del"]').disabled = !pk.startsWith("u:");
    [...$("devTabs").children].forEach((b) => { b.classList.toggle("on", b.dataset.tab === D.tab); b.setAttribute("aria-selected", b.dataset.tab === D.tab); });
    $("devTabs").querySelector('[data-tab="fx"]').textContent = "Effekt-Rack (" + tr.fx.length + "/" + MAX_FX + ")";
    $("devSheet").className = "dev-sheet dev-" + (tr.device || "none").replace(/[^\w-]/g, "") + (D.tab === "fx" ? " rack" : "");
    $("devTitle").textContent = D.tab === "fx" ? "EFFEKT-RACK" : T ? (T.label || tr.device).toUpperCase() : "KEIN GERÄT";
    renderSub(tr);
    const pmNote = tr.device === "acoustic" && UI.pmLimited() ? `<p class="hint note">Hinweis: Die physikalische Simulation läuft nur über https:// oder localhost – hier erklingt ein vereinfachter Klang.</p>` : "";
    $("devBody").innerHTML = D.tab === "fx" ? rackHtml(tr)
      : T ? pmNote + paramsHtml(T.params, tr.params, "dev", -1) : `<p class="hint">Geräte-Modul (IG.Devices) nicht geladen – Bedienfeld nicht verfügbar.</p>`;
  }
  function rackHtml(tr) {
    if (!hasFx()) return `<p class="hint">Effekt-Modul (IG.FX) nicht geladen – Rack nicht verfügbar.</p>`;
    const T = IG.FX.TYPES, full = tr.fx.length >= MAX_FX;
    const add = `<div class="rack-add"><select id="fxAddSel" aria-label="Effekt wählen">${Object.keys(T).map((k) => `<option value="${esc(k)}">${esc(T[k].label || k)}</option>`).join("")}</select>` +
      `<button class="btn sm" data-rk="add"${full ? " disabled" : ""}>${UI.ico("plus")} Modul</button><span class="hint">${tr.fx.length}/${MAX_FX} Module · Reihenfolge = Signalfluss</span></div>`;
    const mods = tr.fx.map((m, i) => {
      const on = m.on !== false, FT = T[m.type];
      return `<div class="fxmod${on ? "" : " off"}"><div class="fxhead"><span class="fxn">${i + 1}. ${esc(FT ? FT.label || m.type : m.type)}</span>` +
        `<button class="tgl${on ? " on" : ""}" data-rk="on" data-i="${i}" aria-pressed="${on}">${on ? "An" : "Aus"}</button>` +
        `<button class="ib sm" data-rk="up" data-i="${i}"${i === 0 ? " disabled" : ""} aria-label="Nach oben" title="Nach oben">▲</button>` +
        `<button class="ib sm" data-rk="down" data-i="${i}"${i === tr.fx.length - 1 ? " disabled" : ""} aria-label="Nach unten" title="Nach unten">▼</button>` +
        `<button class="ib sm" data-rk="del" data-i="${i}" aria-label="Entfernen" title="Entfernen">${UI.ico("close")}</button></div>` +
        (FT ? paramsHtml(FT.params, m.params || {}, "fx", i) : `<p class="hint">Unbekannter Effekt-Typ „${esc(m.type)}“.</p>`) + `</div>`;
    }).join("");
    return add + (mods || `<p class="hint">Kein Effekt – das Signal geht direkt zum Spur-Fader.</p>`);
  }
  function onRack(btn) {
    const tr = UI.selTrack(), act = btn.dataset.rk, i = +btn.dataset.i;
    if (!tr) return;
    const labels = { add: "Effekt hinzufügen", on: "Effekt an/aus", up: "Effekt verschieben", down: "Effekt verschieben", del: "Effekt entfernen" };
    if (act === "add" && tr.fx.length >= MAX_FX) return UI.status("Maximal " + MAX_FX + " Effekte pro Spur.", "warn");
    UI.edit(labels[act] || "Rack", () => {
      if (act === "add") { const type = $("fxAddSel").value; tr.fx.push({ type, on: true, params: fxDefaults(type) }); }
      else if (act === "on") tr.fx[i].on = tr.fx[i].on === false;
      else if (act === "up" && i > 0) tr.fx.splice(i - 1, 0, tr.fx.splice(i, 1)[0]);
      else if (act === "down" && i < tr.fx.length - 1) tr.fx.splice(i + 1, 0, tr.fx.splice(i, 1)[0]);
      else if (act === "del") tr.fx.splice(i, 1);
    }, { views: ["device", "mixer"] });
    D.dirty[tr.id] = true;
  }
  async function onBar(e) {
    const t = e.target.closest("[data-pb], #devType"), tr = UI.selTrack();
    if (!t || !tr) return;
    if (t.id === "devType") {
      if (e.type !== "change") return;
      const first = Object.keys(factory(t.value))[0];
      UI.edit("Gerät wechseln", () => applyPresetTo(tr, t.value, first ? "f:" + first : ""), { views: ["device", "heads", "mixer", "piano"] });
      return UI.status("Gerät: " + (IG.Devices.TYPES[t.value].label || t.value));
    }
    const pb = t.dataset.pb;
    if (pb === "sel") { if (e.type === "change") UI.edit("Preset laden", () => applyPresetTo(tr, tr.device, t.value), { views: ["device", "heads", "mixer", "piano"] }); return; }
    if (e.type !== "click") return;
    if (pb === "save") {
      let name = ((await UI.ask("Preset speichern", "Name für das eigene Preset", tr.preset ? tr.preset + " (eigen)" : "Mein Preset")) || "").slice(0, 40);
      if (!name) return;
      if (factory(tr.device)[name]) name += " (eigen)";
      const all = userAll(), bucket = all[tr.device] || (all[tr.device] = {});
      if (bucket[name] && !(await UI.confirm("Preset überschreiben", `Preset „${name}“ überschreiben?`, "Überschreiben"))) return;
      bucket[name] = { params: clone(tr.params), fx: clone(tr.fx || []) };
      if (!userWrite(all)) return;
      UI.edit("Preset speichern", () => { tr.preset = name; }, { views: ["device", "heads"], mix: false });
      D.dirty[tr.id] = false;
      UI.status("Preset gespeichert: " + name);
    } else if (pb === "del") {
      const k = presetKey(tr);
      if (!k.startsWith("u:")) return;
      const name = k.slice(2);
      if (!(await UI.confirm("Preset löschen", `Eigenes Preset „${name}“ endgültig löschen?`, "Löschen"))) return;
      const all = userAll();
      if (all[tr.device]) delete all[tr.device][name];
      if (!userWrite(all)) return;
      UI.edit("Preset löschen", () => { tr.preset = ""; }, { views: ["device", "heads"], mix: false });
      UI.status("Preset gelöscht: " + name, "warn");
    } else if (pb === "reset") {
      UI.edit("Gerät zurücksetzen", () => applyPresetTo(tr, tr.device, presetKey(tr)), { views: ["device", "mixer", "piano"] });
      UI.status("Gerät zurückgesetzt" + (tr.preset ? " auf " + tr.preset : " auf Standardwerte"));
    } else if (pb === "exp") {
      UI.download(new Blob([JSON.stringify({ irongridPresets: 1, presets: userAll() }, null, 1)], { type: "application/json" }), "irongrid-presets.json");
      UI.status("Eigene Presets exportiert");
    } else if (pb === "imp") $("filePresets").click();
  }
  function importPresets(file) {
    if (!file) return;
    const rd = new FileReader();
    rd.onerror = () => UI.fail(new Error("Preset-Datei konnte nicht gelesen werden."));
    rd.onload = UI.guard(() => {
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
      if (userWrite(all)) UI.status(n + " Preset(s) importiert");
      render();
    });
    rd.readAsText(file);
  }

  /* ---------- Knob-Bedienung ---------- */
  function knobDown(e) {
    const el = e.target.closest(".knob");
    if (!el || (e.pointerType === "mouse" && e.button !== 0)) return;
    e.preventDefault();
    const r = ctlRef(el);
    if (!r) return;
    const now = performance.now();
    if (D.lastTap.el === el && now - D.lastTap.t < 320) { D.lastTap.el = null; setCtl(el, r.p.def); return; }
    D.lastTap = { el, t: now };
    try { el.setPointerCapture(e.pointerId); } catch (x) { /* */ }
    D.kdrag = { el, id: e.pointerId, y: e.clientY, n: toNorm(r.p, r.obj[r.p.id] !== undefined ? r.obj[r.p.id] : r.p.def), p: r.p };
    el.classList.add("act");
    el.focus({ preventScroll: true });
  }
  function knobMove(e) {
    const d = D.kdrag;
    if (!d || e.pointerId !== d.id) return;
    e.preventDefault();
    const v = fromNorm(d.p, d.n + (d.y - e.clientY) / (e.shiftKey ? 700 : 180));
    const r = ctlRef(d.el);
    if (r && r.obj[d.p.id] !== v) setCtl(d.el, v);
  }
  function knobUp(e) { const d = D.kdrag; if (d && e.pointerId === d.id) { d.el.classList.remove("act"); D.kdrag = null; } }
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
    e.preventDefault(); e.stopPropagation();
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
  function onBodyChange(e) { const t = e.target; if (t.tagName === "SELECT" && t.dataset.pid) setCtl(t, t.value); }

  UI.view("device", { visible: () => UI.dockVisible && UI.dockVisible("device"), render });
})();
