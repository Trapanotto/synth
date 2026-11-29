window.IG = window.IG || {};
/* IRONGRID UI v2 – Piano-Roll (Canvas): Klaviatur, Raster inkl. Triolen, Noten zeichnen/verschieben/längen, Velocity, Spielweise, Drum-Raster */
(function () {
  "use strict";
  const IG = window.IG, UI = IG.UI, S = UI.S, $ = UI.$, esc = UI.esc, clamp = UI.clamp;
  const Song = () => IG.Song;
  const ARTS = [["norm", "Normal", ""], ["legato", "Legato", "L"], ["stacc", "Staccato", "St"], ["pizz", "Pizzicato", "Pz"], ["trem", "Tremolo", "Tr"],
    ["mute", "Gedämpft", "M"], ["harm", "Flageolett", "H"], ["slide", "Slide", "Sl"], ["accent", "Akzent", "A"]];
  const ART_K = Object.fromEntries(ARTS.map((a) => [a[0], a[2]]));
  const GRIDS = [["4", "1/4"], ["2", "1/8"], ["1", "1/16"], ["0.5", "1/32"], ["1.3333333", "1/8 T"], ["0.6666667", "1/16 T"], ["0.3333333", "1/32 T"]];
  const P = { pps: 18, rowH: 14, scrollT: 0, topP: 84, grid: 1, newLen: 0, art: "norm", sel: new Set(), drag: null, views: {} };
  const dims = () => ({ KW: S.mobile ? 44 : 58, RH: 20, VH: S.mobile ? 44 : 60 });

  const ctxInfo = () => {
    const e = S.edit; if (!e || !S.song) return null;
    const pool = S.song.pool[e.poolId], tr = UI.track(e.trackId);
    if (!pool || !tr) return null;
    const f = e.clipId ? Song().findClip(S.song, e.clipId) : null;
    return { pool, tr, clip: f ? f.clip : null, drum: pool.kind === "drums" || tr.kind === "drums" };
  };
  const keyNow = (ci) => (Song().keyAt ? Song().keyAt(S.song, ci && ci.clip ? ci.clip.start : 0) : null);
  const allowedArts = (tr) => {
    const m = tr && tr.device === "acoustic" && IG.PM && IG.PM.MODELS && tr.params ? IG.PM.MODELS[tr.params.model] : null;
    return m && Array.isArray(m.arts) ? ARTS.filter((a) => a[0] === "norm" || m.arts.includes(a[0])) : ARTS;
  };
  UI.currentArt = () => P.art;
  UI.artKey = (a) => ART_K[a] || "";

  /* ---------- Werkzeugleiste ---------- */
  function build() {
    const pane = $("panePiano");
    pane.innerHTML = `<div class="pane-tb" id="prTb">` +
      `<span class="pr-title" id="prTitle"></span>` +
      `<label class="fld-i">Raster <select id="prGrid">${GRIDS.map((g) => `<option value="${g[0]}">${g[1]}</option>`).join("")}</select></label>` +
      `<label class="fld-i">Länge <select id="prLen"><option value="0">= Raster</option><option value="1">1/16</option><option value="2">1/8</option><option value="4">1/4</option><option value="8">1/2</option><option value="16">1 Takt</option></select></label>` +
      `<label class="fld-i" id="prArtWrap">Spielweise <select id="prArt"></select></label>` +
      `<label class="fld-i">Clip-Länge <input id="prPoolLen" type="number" min="1" max="64" step="1" inputmode="numeric"> Takte</label>` +
      `<button class="btn sm" id="prPlay" data-ico="loop" title="Clip im Loop abspielen">Clip loopen</button>` +
      `<button class="btn sm" id="prQuant" title="Auswahl (oder alle) auf Raster quantisieren (Q)">Quantisieren</button>` +
      `<button class="btn sm" id="prUnlink" data-ico="link" title="Verknüpfte Kopie zu eigenständigem Inhalt machen">Eigenständig</button>` +
      `<span class="tb-sp"></span><button class="ib sm" id="prZo" data-ico="zout" title="Verkleinern"></button><button class="ib sm" id="prZi" data-ico="zin" title="Vergrößern"></button></div>` +
      `<div class="pr-wrap"><canvas id="cvPiano" tabindex="0" aria-label="Piano-Roll"></canvas><div class="pr-empty" id="prEmpty" hidden></div></div>`;
    UI.fillIcons(pane);
    const on = (id, ev, fn) => $(id).addEventListener(ev, UI.guard(fn));
    on("prGrid", "change", (e) => { P.grid = +e.target.value; render(); });
    on("prLen", "change", (e) => { P.newLen = +e.target.value; });
    on("prArt", "change", (e) => {
      P.art = e.target.value;
      if (P.sel.size) UI.edit("Spielweise", () => P.sel.forEach((n) => { if (P.art === "norm") delete n.art; else n.art = P.art; }), { views: ["piano"], mix: false });
    });
    on("prPoolLen", "change", (e) => {
      const ci = ctxInfo(), b = parseInt(e.target.value, 10);
      if (ci && b > 0) UI.edit("Clip-Länge (Inhalt)", () => { ci.pool.len = b * UI.SPB(); }, { views: ["piano", "arrange"] });
    });
    on("prPlay", "click", () => {
      const ci = ctxInfo(); if (!ci) return;
      if (S.playing && S.mode === "clip") return UI.stop(true);
      UI.play({ mode: "clip", track: S.edit.trackId, pool: S.edit.poolId });
    });
    on("prQuant", "click", quantize);
    on("prUnlink", "click", () => {
      const ci = ctxInfo(); if (!ci || !ci.clip) return;
      let np = null;
      UI.edit("Eigenständig machen", () => { np = Song().unlinkClip(S.song, ci.clip.id); });
      if (np) { S.edit.poolId = np; P.sel.clear(); render(); }
    });
    on("prZo", "click", () => zoom(1 / 1.3));
    on("prZi", "click", () => zoom(1.3));
    const cv = $("cvPiano");
    cv.addEventListener("pointerdown", UI.guard(down));
    cv.addEventListener("pointermove", UI.guard(move));
    cv.addEventListener("pointerup", UI.guard(up));
    cv.addEventListener("pointercancel", () => { P.drag = null; ptrs.clear(); pinch = null; render(); });
    cv.addEventListener("dblclick", UI.guard(dbl));
    cv.addEventListener("contextmenu", UI.guard(menu));
    cv.addEventListener("wheel", UI.guard(wheel), { passive: false });
    UI.longPress(cv, (e) => { P.drag = null; menu(e); });
    if (window.ResizeObserver) new ResizeObserver(() => UI.invalidate("piano")).observe(cv.parentNode);
  }

  /* ---------- Koordinaten ---------- */
  function geo() {
    const cv = $("cvPiano"), w = cv.clientWidth, h = cv.clientHeight, d = dims(), ci = ctxInfo();
    const gh = h - d.RH - d.VH;
    const rowH = ci && ci.drum ? Math.max(22, Math.min(40, gh / 6)) : P.rowH;
    return { w, h, ...d, gx: d.KW, gy: d.RH, gw: w - d.KW, gh, rowH, drum: ci && ci.drum };
  }
  const tX = (g, t) => g.gx + (t - P.scrollT) * P.pps;
  const xT = (g, x) => P.scrollT + (x - g.gx) / P.pps;
  const pY = (g, p) => (g.drum ? g.gy + p * g.rowH : g.gy + (P.topP - p) * g.rowH);
  const yP = (g, y) => (g.drum ? Math.floor((y - g.gy) / g.rowH) : Math.ceil(P.topP - (y - g.gy) / g.rowH));
  const snap = (t, f) => { const gd = P.grid; return Math.max(0, (f || Math.round)(t / gd + 1e-6) * gd); };

  /* ---------- Zeichnen ---------- */
  function render() {
    if (!$("cvPiano")) build();
    const ci = ctxInfo();
    // Auto-Auswahl: Clip der gewählten Spur am Cursor
    if (!ci && S.song && S.selTrack) {
      const tr = UI.track(S.selTrack);
      const cl = tr && ((Song().clipAt && Song().clipAt(tr, S.cursor)) || (tr.clips || [])[0]);
      if (cl) { S.edit = { trackId: tr.id, poolId: cl.pool, clipId: cl.id }; return render(); }
    }
    syncTb(ci);
    $("prEmpty").hidden = !!ci;
    if (!ci) {
      const tr = UI.selTrack();
      $("prEmpty").innerHTML = `<p>Kein Clip geöffnet.</p><p class="hint">Doppelklick auf einen Clip im Arrangement öffnet ihn hier.</p>` +
        (tr ? `<button class="btn primary" id="prNew">${UI.ico("plus")} Neuen Clip auf „${esc(tr.name)}“ am Cursor</button>` : "");
      const b = $("prNew");
      if (b) b.onclick = UI.guard(() => {
        let cl = null;
        const spb = UI.SPB();
        UI.edit("Neuer Clip", () => { cl = Song().addClip(S.song, tr.id, { start: Math.floor(S.cursor / spb) * spb, len: spb * 2 }); });
        if (cl) UI.openClip(cl.id);
      });
      const { c, w, h } = UI.fitCanvas($("cvPiano")); c.fillStyle = UI.col("bg"); c.fillRect(0, 0, w, h);
      return;
    }
    const pv = P.views[S.edit.poolId];
    if (!pv) initView(ci); else { P.topP = pv.topP; P.scrollT = pv.scrollT; }
    const cv = $("cvPiano"), { c, w, h } = UI.fitCanvas(cv), g = geo();
    const pool = ci.pool, len = pool.len || UI.SPB() * 2, col = UI.trackColor(ci.tr), k = keyNow(ci);
    c.fillStyle = UI.col("bg"); c.fillRect(0, 0, w, h);
    // Zeilen
    c.save(); c.beginPath(); c.rect(g.gx, g.gy, g.gw, g.gh); c.clip();
    if (g.drum) {
      for (let i = 0; i < 6; i++) { c.fillStyle = i % 2 ? UI.col("row") : UI.col("row-alt"); c.fillRect(g.gx, pY(g, i), g.gw, g.rowH); }
    } else {
      const pTop = Math.ceil(P.topP), pBot = Math.floor(P.topP - g.gh / g.rowH) - 1;
      for (let p = pTop; p >= pBot; p--) {
        const y = pY(g, p), pc = ((p % 12) + 12) % 12;
        const inS = UI.inScale(p, k), root = k && ((p - k.root) % 12 + 12) % 12 === 0;
        c.fillStyle = root ? UI.alpha(UI.col("accent-hex"), 0.10) : inS ? UI.col("row") : UI.col("bg");
        c.fillRect(g.gx, y, g.gw, g.rowH);
        if (pc === 0) { c.fillStyle = UI.col("line-strong"); c.fillRect(g.gx, y + g.rowH - 1, g.gw, 1); }
        else { c.fillStyle = UI.col("grid-fine"); c.fillRect(g.gx, y + g.rowH - 1, g.gw, 1); }
      }
    }
    // Senkrechte Linien
    const t0 = P.scrollT, t1 = xT(g, w);
    const vl = (step, cs) => { if (step * P.pps < 5) return; c.fillStyle = cs; for (let t = Math.ceil(t0 / step - 1e-6) * step; t <= t1; t += step) c.fillRect(Math.round(tX(g, t)), g.gy, 1, g.gh); };
    vl(P.grid, UI.col("grid-fine")); vl(4, UI.col("grid")); vl(UI.SPB(), UI.col("line-strong"));
    // Bereich hinter dem Clip-Inhalt
    const xe = tX(g, len);
    if (xe < w) { c.fillStyle = "rgba(0,0,0,0.38)"; c.fillRect(Math.max(g.gx, xe), g.gy, w, g.gh); c.fillStyle = UI.col("accent-hex"); c.fillRect(xe, g.gy, 1.5, g.gh); }
    // Noten
    const D = P.drag && P.drag.moved && (P.drag.kind === "move" || P.drag.kind === "resize") ? P.drag : null;
    (pool.notes || []).forEach((n) => {
      let t = n.t, nl = n.len, p = n.note;
      if (D && P.sel.has(n)) {
        if (D.kind === "move") { t = Math.max(0, n.t + D.dt); p = g.drum ? clamp(n.note + D.dp, 0, 5) : clamp(n.note + D.dp, 0, 127); }
        else nl = Math.max(P.grid / 2, n.len + D.dt);
        if (D.alt && D.kind === "move") drawNote(c, g, n, n.t, n.len, n.note, col, false, 0.4);
      }
      drawNote(c, g, n, t, nl, p, col, P.sel.has(n), 1);
    });
    // Auswahlrechteck
    if (P.drag && P.drag.kind === "marquee" && P.drag.moved) {
      const d = P.drag, x = Math.min(d.x0, d.x1), y = Math.min(d.y0, d.y1);
      c.fillStyle = UI.alpha(UI.col("accent-hex"), 0.12); c.fillRect(x, y, Math.abs(d.x1 - d.x0), Math.abs(d.y1 - d.y0));
      c.strokeStyle = UI.col("accent-hex"); c.strokeRect(x + 0.5, y + 0.5, Math.abs(d.x1 - d.x0), Math.abs(d.y1 - d.y0));
    }
    c.restore();
    // Lineal
    c.fillStyle = UI.col("panel2"); c.fillRect(g.gx, 0, g.gw, g.RH);
    c.font = "10px " + UI.col("mono"); c.textBaseline = "middle";
    for (let t = Math.floor(t0 / 4) * 4; t <= t1; t += 4) {
      const x = Math.round(tX(g, t)) + 0.5; if (x < g.gx) continue;
      const bar = t % UI.SPB() === 0;
      c.fillStyle = bar ? UI.col("line-strong") : UI.col("grid"); c.fillRect(x, bar ? 4 : 12, 1, g.RH);
      if (bar || P.pps * 4 > 36) { c.fillStyle = bar ? UI.col("text-dim") : UI.col("text-faint"); c.fillText(bar ? String(t / UI.SPB() + 1) : (t / UI.SPB() + 1 | 0) + "." + ((t % UI.SPB()) / 4 + 1), x + 3, 10); }
    }
    // Velocity-Spur
    const vy0 = g.gy + g.gh;
    c.fillStyle = UI.col("panel2"); c.fillRect(g.gx, vy0, g.gw, g.VH);
    c.fillStyle = UI.col("line-strong"); c.fillRect(0, vy0, w, 1);
    (pool.notes || []).forEach((n) => {
      const x = tX(g, n.t); if (x < g.gx - 4 || x > w) return;
      const vh = (g.VH - 8) * clamp(n.vel == null ? 0.8 : n.vel, 0, 1);
      c.fillStyle = P.sel.has(n) ? "#ffffff" : col;
      c.fillRect(x, vy0 + g.VH - 3 - vh, 3, vh);
      c.fillRect(x - 2, vy0 + g.VH - 3 - vh, 7, 2);
    });
    c.fillStyle = UI.col("text-faint"); c.font = "9px " + UI.col("sans"); c.fillText("Velocity", 4, vy0 + 10);
    // Klaviatur / Drum-Namen
    c.fillStyle = UI.col("panel"); c.fillRect(0, g.gy, g.KW, g.gh);
    c.save(); c.beginPath(); c.rect(0, g.gy, g.KW, g.gh); c.clip();
    if (g.drum) {
      c.font = "11px " + UI.col("sans");
      for (let i = 0; i < 6; i++) { const y = pY(g, i); c.fillStyle = UI.col("text-dim"); c.fillText(UI.DRUM_DE[i], 6, y + g.rowH / 2); c.fillStyle = UI.col("line"); c.fillRect(0, y + g.rowH - 1, g.KW, 1); }
    } else {
      const pTop = Math.ceil(P.topP), pBot = Math.floor(P.topP - g.gh / g.rowH) - 1;
      for (let p = pTop; p >= pBot; p--) {
        const y = pY(g, p), pc = ((p % 12) + 12) % 12, black = [1, 3, 6, 8, 10].includes(pc);
        c.fillStyle = black ? "#22252b" : "#d9dce2"; c.fillRect(0, y, g.KW - 1, g.rowH - 1);
        if (UI.inScale(p, k) && k) { c.fillStyle = UI.col("accent-hex"); c.fillRect(g.KW - 5, y + 2, 3, g.rowH - 5); }
        if (pc === 0 && g.rowH >= 9) { c.fillStyle = "#2a2d33"; c.font = "9px " + UI.col("sans"); c.fillText(UI.noteName(p), 4, y + g.rowH / 2); }
      }
    }
    c.restore();
    c.fillStyle = UI.col("panel2"); c.fillRect(0, 0, g.KW, g.RH); c.fillRect(0, vy0, g.KW, g.VH);
    drawPlayhead();
  }
  function drawNote(c, g, n, t, len, p, col, sel, a) {
    const x = tX(g, t), w = Math.max(3, len * P.pps - 1), y = pY(g, p) + 1, h = g.rowH - 2;
    if (x > g.gx + g.gw || x + w < g.gx) return;
    c.globalAlpha = a * (0.55 + 0.45 * clamp(n.vel == null ? 0.8 : n.vel, 0, 1));
    UI.roundRect(c, x, y, w, h, 2.5);
    c.fillStyle = col; c.fill();
    c.globalAlpha = a;
    c.lineWidth = sel ? 1.6 : 1; c.strokeStyle = sel ? "#ffffff" : "rgba(0,0,0,0.55)"; c.stroke();
    if (n.art && n.art !== "norm" && w > 12 && h >= 9) { c.fillStyle = "#0e0f12"; c.font = "bold 9px " + UI.col("sans"); c.textBaseline = "middle"; c.fillText(ART_K[n.art] || "•", x + 3, y + h / 2); }
    c.globalAlpha = 1;
  }
  // Abspielmarke (über eigene Zeichnung, nur Linie)
  let lastPh = null;
  function drawPlayhead() {
    const ci = ctxInfo(); if (!ci) return;
    const p = S.pos; lastPh = null;
    if (!S.playing || !p || p.t == null) return;
    const len = ci.pool.len || 32;
    let lt = null;
    if (S.mode === "clip") lt = ((p.t % len) + len) % len;
    else if (S.mode === "song" && ci.clip && p.t >= ci.clip.start && p.t < ci.clip.start + ci.clip.len) lt = ((p.t - ci.clip.start + (ci.clip.offset || 0)) % len + len) % len;
    if (lt == null) return;
    const g = geo(), x = tX(g, lt);
    if (x < g.gx || x > g.w) return;
    const c = $("cvPiano").getContext("2d");
    c.fillStyle = UI.col("playhead"); c.fillRect(x, 0, 1.5, g.h);
    lastPh = lt;
  }
  UI.on("pos", () => { if (UI.views.piano.visible()) render(); });
  UI.on("song", () => { P.sel.clear(); });
  UI.on("edit", () => { P.sel.clear(); });

  function initView(ci) {
    const notes = ci.pool.notes || [];
    if (ci.drum) P.topP = 0;
    else {
      let mid = { bass: 40, perc: 60 }[ci.tr.role] || 62;
      if (notes.length) mid = notes.reduce((a, n) => a + n.note, 0) / notes.length;
      const g = geo();
      P.topP = Math.round(mid + g.gh / P.rowH / 2);
    }
    P.scrollT = 0;
    P.views[S.edit.poolId] = { topP: P.topP, scrollT: 0 };
  }
  const saveView = () => { if (S.edit) P.views[S.edit.poolId] = { topP: P.topP, scrollT: P.scrollT }; };
  function syncTb(ci) {
    const has = !!ci;
    ["prQuant", "prPlay", "prPoolLen"].forEach((id) => ($(id).disabled = !has));
    const tr = ci && ci.tr;
    const arts = allowedArts(tr);
    if (!arts.some((a) => a[0] === P.art)) P.art = "norm";
    $("prArt").innerHTML = arts.map((a) => `<option value="${a[0]}"${a[0] === P.art ? " selected" : ""}>${a[1]}</option>`).join("");
    $("prArtWrap").hidden = !!(ci && ci.drum);
    $("prGrid").value = String(GRIDS.find((x) => Math.abs(+x[0] - P.grid) < 1e-3)[0]);
    $("prPlay").classList.toggle("on", S.playing && S.mode === "clip");
    if (!ci) { $("prTitle").textContent = "Piano-Roll"; $("prUnlink").hidden = true; return; }
    const users = UI.poolUsers(S.edit.poolId);
    $("prTitle").innerHTML = `<i class="dot" style="background:${esc(UI.trackColor(tr))}"></i>${esc(tr.name)} · ${esc((ci.clip && ci.clip.name) || UI.poolName(S.edit.poolId))}` +
      (users > 1 ? ` <span class="badge" title="Änderungen wirken auf alle verknüpften Clips">verknüpft ×${users}</span>` : "");
    $("prUnlink").hidden = !(users > 1 && ci.clip);
    if (document.activeElement !== $("prPoolLen")) $("prPoolLen").value = Math.max(1, Math.round((ci.pool.len || 32) / UI.SPB()));
    $("dockCtx") && UI.dockVisible("piano") && ($("dockCtx").textContent = tr.name);
  }

  /* ---------- Bedienung ---------- */
  const ptrs = new Map();
  let pinch = null;
  function local(e) { const r = $("cvPiano").getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; }
  function noteAt(g, x, y) {
    const ci = ctxInfo(); if (!ci) return null;
    const t = xT(g, x), p = yP(g, y);
    const ns = (ci.pool.notes || []).filter((n) => n.note === p && t >= n.t && t < n.t + Math.max(n.len, 0.25));
    const n = ns[ns.length - 1];
    if (!n) return null;
    const xr = tX(g, n.t + n.len);
    return { n, edge: xr - x < 7 && n.len * P.pps > 10 ? "r" : null };
  }
  function preview(note, vel) {
    const ci = ctxInfo(); if (!ci) return;
    let eng; try { eng = UI.ensureEngine(); } catch (e) { return; }
    try { if (typeof eng.preview === "function") eng.preview(ci.tr.id, note, vel || 0.8); } catch (e) { UI.fail(e); }
  }
  function down(e) {
    S.focus = "piano";
    const ci = ctxInfo(); if (!ci) return;
    ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (ptrs.size === 2) { const [a, b] = [...ptrs.values()]; pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), pps: P.pps }; P.drag = null; return; }
    const cv = $("cvPiano"); cv.focus({ preventScroll: true });
    const g = geo(), { x, y } = local(e);
    try { cv.setPointerCapture(e.pointerId); } catch (x2) { /* */ }
    if (x < g.KW && y > g.gy && y < g.gy + g.gh) { preview(g.drum ? yP(g, y) : yP(g, y), 0.85); return; }
    if (y > g.gy + g.gh && x > g.gx) { P.drag = { kind: "vel", pid: e.pointerId }; velAt(g, x, y); return; }
    if (y < g.gy || x < g.gx || e.button === 2) return;
    const h = noteAt(g, x, y);
    if (h) {
      if (e.shiftKey || e.ctrlKey || e.metaKey) { if (P.sel.has(h.n)) P.sel.delete(h.n); else P.sel.add(h.n); }
      else if (!P.sel.has(h.n)) { P.sel.clear(); P.sel.add(h.n); }
      if (h.n.art) P.art = h.n.art;
      P.drag = { kind: h.edge ? "resize" : "move", n: h.n, x0: x, y0: y, t0: xT(g, x), p0: yP(g, y), dt: 0, dp: 0, moved: false, alt: e.altKey, pid: e.pointerId };
      preview(h.n.note, h.n.vel);
      render();
      return;
    }
    if (!(e.shiftKey || e.ctrlKey || e.metaKey)) P.sel.clear();
    P.drag = e.pointerType === "touch"
      ? { kind: "pan", x0: e.clientX, y0: e.clientY, st: P.scrollT, tp: P.topP, moved: false, pid: e.pointerId, cx: x, cy: y }
      : { kind: "marquee", x0: x, y0: y, x1: x, y1: y, moved: false, pid: e.pointerId, base: new Set(P.sel) };
    render();
  }
  function move(e) {
    if (ptrs.has(e.pointerId)) ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinch && ptrs.size >= 2) { const [a, b] = [...ptrs.values()]; P.pps = clamp(pinch.pps * Math.hypot(a.x - b.x, a.y - b.y) / Math.max(10, pinch.d), 3, 120); render(); return; }
    const g = geo(), { x, y } = local(e), d = P.drag, cv = $("cvPiano");
    if (!d || d.pid !== e.pointerId) {
      if (y > g.gy && y < g.gy + g.gh && x > g.gx) { const h = noteAt(g, x, y); cv.style.cursor = h ? (h.edge ? "ew-resize" : "grab") : "crosshair"; }
      else cv.style.cursor = x < g.KW ? "pointer" : "default";
      return;
    }
    if (d.kind === "vel") return velAt(g, x, y);
    if (d.kind === "pan") {
      const dx = e.clientX - d.x0, dy = e.clientY - d.y0;
      if (!d.moved && Math.hypot(dx, dy) < 7) return;
      d.moved = true;
      P.scrollT = Math.max(0, d.st - dx / P.pps);
      if (!g.drum) P.topP = clamp(d.tp + dy / g.rowH, 12, 127);
      saveView(); render(); return;
    }
    if (!d.moved && Math.hypot(x - d.x0, y - d.y0) < 4) return;
    d.moved = true;
    if (d.kind === "marquee") {
      d.x1 = x; d.y1 = y;
      const ta = xT(g, Math.min(d.x0, x)), tb = xT(g, Math.max(d.x0, x)), ya = Math.min(d.y0, y), yb = Math.max(d.y0, y);
      P.sel = new Set(d.base);
      (ctxInfo().pool.notes || []).forEach((n) => { const ny = pY(g, n.note); if (n.t < tb && n.t + n.len > ta && ny + g.rowH > ya && ny < yb) P.sel.add(n); });
      render(); return;
    }
    const raw = xT(g, x) - d.t0;
    d.dt = e.shiftKey ? raw : Math.round(raw / P.grid) * P.grid;
    if (d.kind === "move") {
      const minT = Math.min.apply(null, [...P.sel].map((n) => n.t));
      if (minT + d.dt < 0) d.dt = -minT;
      const np = yP(g, y);
      if (np !== d.p0 + d.dp) { d.dp = np - d.p0; preview(clamp(d.n.note + d.dp, 0, 127), d.n.vel); }
    }
    d.alt = d.alt || e.altKey;
    render();
  }
  function up(e) {
    ptrs.delete(e.pointerId);
    if (pinch) { if (ptrs.size < 2) pinch = null; saveView(); return; }
    const d = P.drag;
    if (!d || d.pid !== e.pointerId) return;
    P.drag = null;
    const ci = ctxInfo(); if (!ci) return;
    const g = geo(), notes = ci.pool.notes || (ci.pool.notes = []);
    if (d.kind === "vel") { UI.changed(["piano", "arrange"], false); return; }
    if (d.kind === "marquee" || d.kind === "pan") {
      if (!d.moved) {   // Klick/Tippen auf leere Fläche: Note setzen
        const x = d.kind === "pan" ? d.cx : d.x0, y = d.kind === "pan" ? d.cy : d.y0;
        const t = snap(xT(g, x), Math.floor), p = yP(g, y);
        if (g.drum && (p < 0 || p > 5)) return render();
        const ln = P.newLen > 0 ? P.newLen : P.grid;
        const n = { t, len: g.drum ? Math.min(ln, 1) : ln, note: p, vel: 0.8 };
        if (!g.drum && P.art !== "norm") n.art = P.art;
        if (t >= (ci.pool.len || 32)) { UI.status("Außerhalb des Clip-Inhalts – erst die Clip-Länge erhöhen.", "warn"); return render(); }
        UI.edit("Note setzen", () => { notes.push(n); sortNotes(ci.pool); }, { views: ["piano", "arrange"], mix: false });
        P.sel = new Set([n]);
        preview(p, n.vel);
      }
      return render();
    }
    if (!d.moved) { if (!(e.shiftKey || e.ctrlKey || e.metaKey) && P.sel.size > 1) P.sel = new Set([d.n]); return render(); }
    if (!d.dt && !d.dp) return render();
    const sel = [...P.sel];
    if (d.kind === "move") {
      UI.edit(d.alt ? "Noten kopieren" : "Noten verschieben", () => {
        const ns = new Set();
        sel.forEach((n) => {
          const tgt = d.alt ? Object.assign({}, n) : n;
          tgt.t = Math.max(0, n.t + d.dt);
          tgt.note = g.drum ? clamp(n.note + d.dp, 0, 5) : clamp(n.note + d.dp, 0, 127);
          if (d.alt) notes.push(tgt);
          ns.add(tgt);
        });
        sortNotes(ci.pool);
        P.sel = ns;
      }, { views: ["piano", "arrange"], mix: false });
    } else {
      UI.edit("Notenlänge", () => sel.forEach((n) => { n.len = Math.max(P.grid / 2, n.len + d.dt); }), { views: ["piano", "arrange"], mix: false });
      if (!g.drum) P.newLen = Math.max(P.grid / 2, d.n.len);
    }
    render();
  }
  function velAt(g, x, y) {
    const ci = ctxInfo(); if (!ci) return;
    const v = +clamp(1 - (y - (g.gy + g.gh) - 3) / (g.VH - 8), 0.02, 1).toFixed(2);
    const cand = (ci.pool.notes || []).filter((n) => Math.abs(tX(g, n.t) - x) < 6);
    const tgt = cand.filter((n) => P.sel.has(n)).length ? cand.filter((n) => P.sel.has(n)) : cand;
    if (!tgt.length) return;
    UI.edit("Velocity", () => tgt.forEach((n) => { n.vel = v; }), { key: "vel", views: ["piano"], mix: false });
    render();
  }
  function dbl(e) {
    const ci = ctxInfo(); if (!ci) return;
    const g = geo(), { x, y } = local(e), h = noteAt(g, x, y);
    if (h) { UI.edit("Note löschen", () => { const a = ci.pool.notes; a.splice(a.indexOf(h.n), 1); }, { views: ["piano", "arrange"], mix: false }); P.sel.delete(h.n); render(); }
  }
  function menu(e) {
    if (e.preventDefault) e.preventDefault();
    const ci = ctxInfo(); if (!ci) return;
    const g = geo(), { x, y } = local(e), h = noteAt(g, x, y);
    if (h && !P.sel.has(h.n)) { P.sel = new Set([h.n]); render(); }
    const sel = [...P.sel];
    const setArt = (a) => () => UI.edit("Spielweise", () => sel.forEach((n) => { if (a === "norm") delete n.art; else n.art = a; }), { views: ["piano"], mix: false });
    const setVel = (v) => () => UI.edit("Velocity", () => sel.forEach((n) => { n.vel = v; }), { views: ["piano"], mix: false });
    UI.menu(e.clientX, e.clientY, [
      { label: "Löschen", icon: "trash", key: "Entf", disabled: !sel.length, act: delSel },
      { label: "Duplizieren", icon: "copy", key: "Strg+D", disabled: !sel.length, act: dupSel },
      { label: "Kopieren", key: "Strg+C", disabled: !sel.length, act: copySel },
      { label: "Einfügen", key: "Strg+V", disabled: !(UI.clipboard && UI.clipboard.type === "notes"), act: () => paste(snap(xT(g, x), Math.floor)) },
      { label: "Quantisieren", key: "Q", act: quantize },
      { sep: true },
      { label: "Velocity 50 %", disabled: !sel.length, act: setVel(0.5) },
      { label: "Velocity 80 %", disabled: !sel.length, act: setVel(0.8) },
      { label: "Velocity 100 %", disabled: !sel.length, act: setVel(1) }
    ].concat(g.drum ? [] : [{ sep: true }].concat(allowedArts(ci.tr).map((a) => ({ label: "Spielweise: " + a[1], disabled: !sel.length, act: setArt(a[0]) })))));
  }
  function wheel(e) {
    e.preventDefault();
    const g = geo(), { x } = local(e);
    if (e.ctrlKey || e.metaKey) { const ta = xT(g, x); P.pps = clamp(P.pps * Math.exp(-e.deltaY * 0.0022), 3, 120); P.scrollT = Math.max(0, ta - (x - g.gx) / P.pps); }
    else if (e.altKey) { P.rowH = clamp(P.rowH * Math.exp(-e.deltaY * 0.002), 7, 30); }
    else if (e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) P.scrollT = Math.max(0, P.scrollT + (e.deltaX || e.deltaY) / P.pps);
    else if (!g.drum) P.topP = clamp(P.topP - e.deltaY / g.rowH, 12, 127);
    saveView(); render();
  }
  function zoom(f) { P.pps = clamp(P.pps * f, 3, 120); render(); }
  const sortNotes = (pool) => pool.notes.sort((a, b) => a.t - b.t || a.note - b.note);
  function delSel() {
    const ci = ctxInfo(); if (!ci || !P.sel.size) return;
    UI.edit("Noten löschen", () => { ci.pool.notes = ci.pool.notes.filter((n) => !P.sel.has(n)); }, { views: ["piano", "arrange"], mix: false });
    P.sel.clear(); render();
  }
  function dupSel() {
    const ci = ctxInfo(); if (!ci || !P.sel.size) return;
    const sel = [...P.sel], a = Math.min.apply(null, sel.map((n) => n.t)), b = Math.max.apply(null, sel.map((n) => n.t + n.len));
    const span = Math.ceil((b - a) / P.grid) * P.grid;
    UI.edit("Noten duplizieren", () => { const ns = sel.map((n) => Object.assign({}, n, { t: n.t + span })); ci.pool.notes.push.apply(ci.pool.notes, ns); sortNotes(ci.pool); P.sel = new Set(ns); }, { views: ["piano", "arrange"], mix: false });
    render();
  }
  function copySel() {
    if (!P.sel.size) return;
    const sel = [...P.sel], a = Math.min.apply(null, sel.map((n) => n.t));
    UI.clipboard = { type: "notes", items: sel.map((n) => Object.assign({}, n, { t: n.t - a })) };
    UI.status(sel.length + " Note(n) kopiert");
  }
  function paste(at) {
    const ci = ctxInfo(), cb = UI.clipboard; if (!ci || !cb || cb.type !== "notes") return;
    if (at == null) at = lastPh != null ? snap(lastPh, Math.floor) : P.sel.size ? Math.max.apply(null, [...P.sel].map((n) => n.t + n.len)) : 0;
    UI.edit("Noten einfügen", () => { const ns = cb.items.map((n) => Object.assign({}, n, { t: n.t + at })); ci.pool.notes.push.apply(ci.pool.notes, ns); sortNotes(ci.pool); P.sel = new Set(ns); }, { views: ["piano", "arrange"], mix: false });
    render();
  }
  function quantize() {
    const ci = ctxInfo(); if (!ci) return;
    const tgt = P.sel.size ? [...P.sel] : ci.pool.notes;
    UI.edit("Quantisieren", () => { tgt.forEach((n) => { n.t = snap(n.t); }); sortNotes(ci.pool); }, { views: ["piano", "arrange"], mix: false });
    render();
  }
  UI.pianoKey = function (e) {
    const ci = ctxInfo(); if (!ci) return false;
    const k = e.key, mod = e.ctrlKey || e.metaKey, sel = [...P.sel];
    if (k === "Delete" || k === "Backspace") { delSel(); return true; }
    if (mod && k.toLowerCase() === "a") { P.sel = new Set(ci.pool.notes); render(); return true; }
    if (mod && k.toLowerCase() === "c") { copySel(); return true; }
    if (mod && k.toLowerCase() === "v") { paste(); return true; }
    if (mod && k.toLowerCase() === "d") { dupSel(); return true; }
    if (!mod && k.toLowerCase() === "q") { quantize(); return true; }
    if (k === "Escape") { P.sel.clear(); render(); return true; }
    if (!sel.length) return false;
    if (k === "ArrowUp" || k === "ArrowDown") {
      const dp = (k === "ArrowUp" ? 1 : -1) * (e.shiftKey && !ci.drum ? 12 : 1);
      UI.edit("Transponieren", () => sel.forEach((n) => { n.note = ci.drum ? clamp(n.note - dp, 0, 5) : clamp(n.note + dp, 0, 127); }), { key: "transp", views: ["piano", "arrange"], mix: false });
      preview(sel[0].note, sel[0].vel); render(); return true;
    }
    if (k === "ArrowLeft" || k === "ArrowRight") {
      const dt = (k === "ArrowLeft" ? -1 : 1) * P.grid * (e.shiftKey ? 4 : 1);
      UI.edit("Noten verschieben", () => { sel.forEach((n) => { n.t = Math.max(0, n.t + dt); }); sortNotes(ci.pool); }, { key: "nudge", views: ["piano", "arrange"], mix: false });
      render(); return true;
    }
    return false;
  };
  UI.refreshPiano = () => UI.invalidate("piano");
  UI.view("piano", { visible: () => UI.dockVisible && UI.dockVisible("piano"), render });
})();
