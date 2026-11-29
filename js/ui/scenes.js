window.IG = window.IG || {};
/* IRONGRID UI v2 – Szenen-Matrix (Session): Spuren als Spalten, Szenen als Zeilen, Slots starten/stoppen */
(function () {
  "use strict";
  const IG = window.IG, UI = IG.UI, S = UI.S, $ = UI.$, esc = UI.esc;
  const Song = () => IG.Song;
  const playingSlots = {};   // trackId -> poolId (von der UI gestartet)
  let playingScene = null;

  function render() {
    const s = S.song, box = $("scenesView");
    const tracks = s.tracks || [], scenes = s.scenes || [];
    let h = `<div class="sc-tb"><button class="btn sm" data-a="fromLoop" data-ico="plus" title="Szene aus dem Loop-Bereich der Zeitleiste">Szene aus Loop-Bereich</button>` +
      `<button class="btn sm" data-a="empty" data-ico="plus">Leere Szene</button>` +
      `<button class="btn sm" data-a="stopAll" data-ico="stop">Alle Slots stoppen</button>` +
      `<span class="hint">Klick auf Slot: starten/stoppen · Doppelklick: im Piano-Roll öffnen · Rechtsklick: Optionen</span></div>`;
    h += `<div class="sc-grid" style="--cols:${tracks.length}"><div class="sc-corner">Szene</div>`;
    tracks.forEach((t) => {
      h += `<div class="sc-th${t.id === S.selTrack ? " sel" : ""}" data-tid="${esc(t.id)}" style="--tc:${esc(UI.trackColor(t))}"><span>${esc(t.name)}</span>` +
        `<button class="ib sm" data-a="stopTrack" title="Spur stoppen" aria-label="Spur stoppen">${UI.ico("stop")}</button></div>`;
    });
    if (!scenes.length) h += `<div class="sc-empty" style="grid-column:1 / span ${tracks.length + 1}">Noch keine Szenen. Lege einen Loop-Bereich im Arrangement fest und erzeuge daraus eine Szene.</div>`;
    scenes.forEach((sc) => {
      const on = playingScene === sc.id;
      h += `<div class="sc-name${on ? " on" : ""}" data-sid="${esc(sc.id)}"><button class="ib play" data-a="launchScene" title="Szene starten" aria-label="Szene starten">${UI.ico("play")}</button>` +
        `<span class="sc-n" title="${esc(sc.name)}">${esc(sc.name)}</span><span class="sc-bars">${sc.bars || "–"} T</span></div>`;
      tracks.forEach((t) => {
        const pid = sc.slots && sc.slots[t.id], pool = pid && s.pool[pid];
        const run = pid && playingSlots[t.id] === pid;
        h += pool
          ? `<button class="slot full${run ? " run" : ""}" data-sid="${esc(sc.id)}" data-tid="${esc(t.id)}" style="--tc:${esc(UI.trackColor(t))}" title="${esc(UI.poolName(pid))} – ${Math.round((pool.len || 0) / UI.SPB())} Takte">` +
            `<span class="sl-ico">${UI.ico(run ? "stop" : "play")}</span><span class="sl-n">${esc(UI.poolName(pid))}</span><span class="sl-prog"><i></i></span></button>`
          : `<button class="slot" data-sid="${esc(sc.id)}" data-tid="${esc(t.id)}" title="Leer – Rechtsklick zum Belegen"></button>`;
      });
    });
    h += `</div>`;
    box.innerHTML = h;
    UI.fillIcons(box);
  }
  function launchSlot(tid, pid) {
    const eng = UI.ensureEngine();
    if (typeof eng.launchSlot !== "function") throw new Error("Engine ohne launchSlot().");
    if (S.playing && S.mode !== "scene") UI.stop(true);   // aus Song-/Clip-Wiedergabe in die Session wechseln
    eng.launchSlot(tid, pid, { quantizeBars: 1 });          // startet bei Stillstand selbst im Szenen-Modus
    if (pid) playingSlots[tid] = pid; else delete playingSlots[tid];
    S.playing = true; S.mode = S.mode || "scene";
    UI.emit("transport");
    render();
  }
  function launchScene(sid) {
    const eng = UI.ensureEngine();
    const sc = (S.song.scenes || []).find((x) => x.id === sid);
    if (!sc) return;
    if (S.playing && S.mode === "scene" && typeof eng.launchScene === "function") eng.launchScene(sid, { quantizeBars: 1 });
    else UI.play({ mode: "scene", scene: sid });
    playingScene = sid;
    Object.keys(playingSlots).forEach((k) => delete playingSlots[k]);
    Object.keys(sc.slots || {}).forEach((tid) => { if (sc.slots[tid]) playingSlots[tid] = sc.slots[tid]; });
    render();
  }
  function onClick(e) {
    const a = e.target.closest("[data-a]"), s = S.song;
    if (a) {
      const act = a.dataset.a;
      if (act === "fromLoop") return UI.sceneFromLoop();
      if (act === "empty") return UI.edit("Szene anlegen", () => Song().addScene(s, { name: "Szene " + ((s.scenes || []).length + 1), bars: 4, slots: {} }), { views: ["scenes"], mix: false });
      if (act === "stopAll") { Object.keys(playingSlots).forEach((tid) => { try { S.eng && S.eng.launchSlot && S.eng.launchSlot(tid, null); } catch (x) { /* */ } delete playingSlots[tid]; }); playingScene = null; UI.stop(true); return render(); }
      if (act === "stopTrack") return launchSlot(a.closest("[data-tid]").dataset.tid, null);
      if (act === "launchScene") return launchScene(a.closest("[data-sid]").dataset.sid);
    }
    const th = e.target.closest(".sc-th");
    if (th) return UI.selectTrack(th.dataset.tid);
    const sl = e.target.closest(".slot.full");
    if (sl) {
      const sc = s.scenes.find((x) => x.id === sl.dataset.sid), pid = sc.slots[sl.dataset.tid];
      UI.selectTrack(sl.dataset.tid);
      launchSlot(sl.dataset.tid, playingSlots[sl.dataset.tid] === pid ? null : pid);
    }
  }
  function onDbl(e) {
    const sl = e.target.closest(".slot.full");
    if (!sl) { const n = e.target.closest(".sc-name"); if (n) renameScene(n.dataset.sid); return; }
    const sc = S.song.scenes.find((x) => x.id === sl.dataset.sid);
    S.edit = { trackId: sl.dataset.tid, poolId: sc.slots[sl.dataset.tid], clipId: null };
    UI.emit("edit"); UI.showDock("piano"); UI.invalidate("piano");
  }
  async function renameScene(sid) {
    const sc = S.song.scenes.find((x) => x.id === sid); if (!sc) return;
    const n = await UI.ask("Szene umbenennen", "Name", sc.name);
    if (n) UI.edit("Szene umbenennen", () => { sc.name = n; }, { views: ["scenes"], mix: false });
  }
  function onMenu(e) {
    const s = S.song, nm = e.target.closest(".sc-name"), sl = e.target.closest(".slot");
    if (!nm && !sl) return;
    if (e.preventDefault) e.preventDefault();
    if (nm) {
      const sc = s.scenes.find((x) => x.id === nm.dataset.sid);
      return UI.menu(e.clientX, e.clientY, [
        { label: "Szene starten", icon: "play", act: () => launchScene(sc.id) },
        { label: "Ins Arrangement am Cursor schreiben", icon: "arrange", act: () => UI.edit("Szene ins Arrangement", () => Song().sceneToArrangement(s, sc.id, UI.snapT(S.cursor, "floor"), sc.bars), { views: ["arrange", "scenes"] }) },
        { label: "Umbenennen", act: () => renameScene(sc.id) },
        { label: "Länge (Takte) …", act: async () => { const n = parseInt(await UI.ask("Szenenlänge", "Takte", String(sc.bars || 4)), 10); if (n > 0) UI.edit("Szenenlänge", () => { sc.bars = n; }, { views: ["scenes"], mix: false }); } },
        { sep: true },
        { label: "Szene löschen", icon: "trash", act: () => UI.edit("Szene löschen", () => Song().removeScene(s, sc.id), { views: ["scenes"], mix: false }) }
      ]);
    }
    const sc = s.scenes.find((x) => x.id === sl.dataset.sid), tid = sl.dataset.tid, tr = UI.track(tid);
    // belegbare Inhalte: Pool-Einträge, die auf dieser Spur verwendet werden
    const used = [...new Set((tr.clips || []).map((c) => c.pool))].filter((p) => s.pool[p]);
    const assign = used.slice(0, 16).map((p) => ({ label: "Belegen: " + UI.poolName(p), act: () => UI.edit("Slot belegen", () => { sc.slots = sc.slots || {}; sc.slots[tid] = p; }, { views: ["scenes"], mix: false }) }));
    UI.menu(e.clientX, e.clientY, [
      sc.slots && sc.slots[tid] && { label: "Im Piano-Roll öffnen", icon: "piano", act: () => onDbl({ target: sl }) },
      sc.slots && sc.slots[tid] && { label: "Slot leeren", icon: "trash", act: () => UI.edit("Slot leeren", () => { delete sc.slots[tid]; }, { views: ["scenes"], mix: false }) },
      { label: "Neuer leerer Clip", icon: "plus", act: () => UI.edit("Slot belegen", () => { sc.slots = sc.slots || {}; sc.slots[tid] = Song().addPool(s, { len: (sc.bars || 4) * UI.SPB(), kind: tr.kind === "drums" ? "drums" : "notes", notes: [] }); }, { views: ["scenes"], mix: false }) }
    ].concat(assign.length ? [{ sep: true }] : [], assign));
  }
  // Fortschritt laufender Slots
  UI.on("pos", (p) => {
    if (S.view !== "scenes" || !p) return;
    $("scenesView").querySelectorAll(".slot.run").forEach((el) => {
      const pool = S.song.pool[playingSlots[el.dataset.tid]];
      if (!pool || !pool.len) return;
      const t = p.t != null ? p.t : 0;
      el.querySelector(".sl-prog i").style.transform = `scaleX(${((t % pool.len) + pool.len) % pool.len / pool.len})`;
    });
  });
  UI.on("transport", () => {
    if (!S.playing) { Object.keys(playingSlots).forEach((k) => delete playingSlots[k]); playingScene = null; if (S.view === "scenes") UI.invalidate("scenes"); }
  });
  UI.view("scenes", { visible: () => S.view === "scenes" && !$("scenesView").hidden, render });
  UI.initScenes = function () {
    const b = $("scenesView"), g = UI.guard;
    b.addEventListener("click", g(onClick));
    b.addEventListener("dblclick", g(onDbl));
    b.addEventListener("contextmenu", g(onMenu));
    UI.longPress(b, (e) => onMenu(e));
  };
})();
