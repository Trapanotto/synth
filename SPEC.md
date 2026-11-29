# IRONGRID – Browser-Song-Generator (Schnittstellen-Vertrag)

Original-App: erzeugt per Seed neue, eigenständige Songs im Geist von 90er-Industrial-Game-Soundtracks
(Industrial Metal March, Industrial Techno/EBM, Funk/Hip-Hop-Groove, Dark Ambient).
KEINE Nachbauten existierender Stücke, keine Marken-/Spielnamen, keine Originalsamples. Alles rein synthetisch (Web Audio API).

## Technik
- Läuft per Doppelklick auf `index.html` (file://). Deshalb: KEINE ES-Module, kein Build, keine externen Libs/CDNs/Fonts.
- Klassische `<script>`-Tags, ein globaler Namespace `window.IG`. Jede Datei beginnt mit `window.IG = window.IG || {};` und ist eine IIFE.
- Ladereihenfolge: `js/util.js`, `js/wav.js`, `js/visualizer.js`, `js/engine.js`, `js/generator.js`, `js/ui.js`.
- UI-Sprache: Deutsch. Code-Kommentare knapp.

## Dateien / Zuständigkeit
| Datei | Inhalt |
|---|---|
| `js/util.js` | `IG.rng`, `IG.Music` |
| `js/wav.js` | `IG.Wav` |
| `js/visualizer.js` | `IG.Visualizer` |
| `js/engine.js` | `IG.Engine` (Klangerzeugung, Mixer, Transport, Offline-Render) |
| `js/generator.js` | `IG.Generator` (Komposition) |
| `index.html`, `css/style.css`, `js/ui.js` | Oberfläche |

## Song-Datenmodell (reines JSON, live editierbar)
```js
song = {
  title: "…",                 // generierter Name
  seed: "abc123",
  style: "march" | "techno" | "funk" | "ambient",
  bpm: 124,
  swing: 0,                   // 0..0.5: Verzögerung ungerader 16tel als Anteil eines 16tels
  root: 38,                   // MIDI-Note Grundton (Bassregister, z.B. 38 = D2)
  scale: "minor",             // Schlüssel aus IG.Music.SCALES
  steps: 32,                  // Schritte pro Pattern = 2 Takte 16tel (fix)
  master: { drive: 0.3, reverb: 0.25 },   // je 0..1
  tracks: [                   // immer genau diese 6 ids in dieser Reihenfolge
    { id:"drums", name:"Drums", instrument:"industrial", volume:0.9, mute:false, solo:false },
    { id:"bass",  name:"Bass",  instrument:"synthbass",  volume:0.8, mute:false, solo:false },
    { id:"riff",  name:"Riff",  instrument:"guitar",     volume:0.7, mute:false, solo:false },
    { id:"lead",  name:"Lead",  instrument:"sawlead",    volume:0.6, mute:false, solo:false },
    { id:"pad",   name:"Pad",   instrument:"choir",      volume:0.5, mute:false, solo:false },
    { id:"vox",   name:"Vox",   instrument:"robot",      volume:0.6, mute:false, solo:false }
  ],
  patterns: {                 // beliebige String-ids ("A","B","A2",…)
    A: {
      drums: { kick:[32 Zahlen 0..1], snare:[…], hat:[…], ohat:[…], tom:[…], perc:[…] }, // 0 = aus, sonst Velocity
      bass: [ { step:0, len:2, note:38, vel:0.9 }, … ],   // step 0..31, len in Schritten, note = MIDI
      riff: [ … ],   // Akkorde/Powerchords = mehrere Events am selben step
      lead: [ … ],
      pad:  [ … ],
      vox:  [ { step:0, len:4, note:2, vel:1 } ]          // note = Phrasen-Index 0..5 (kein MIDI)
    }
  },
  arrangement: [              // ein Eintrag = ein Pattern-Durchlauf (2 Takte)
    { pattern:"A", label:"Intro", active:["drums","pad"] }   // active = Spuren, die in diesem Abschnitt spielen
  ]
}
```

## Instrumentnamen (Engine MUSS alle können, Generator darf NUR diese verwenden)
- drums (Kits): `industrial`, `techno`, `break`, `ambient` — Zeilen: `kick, snare, hat, ohat, tom, perc`
- bass: `synthbass`, `ebmbass`, `slapbass`, `subbass`
- riff: `guitar` (verzerrt, Palm-Mute-Charakter bei kurzen Noten), `stab`, `clav`, `drone`
- lead: `sawlead`, `squarelead`, `bell`, `orchhit`
- pad: `choir`, `strings`, `darkpad`
- vox: `robot` (Formant-/Vocoder-artige Kommando-Rufe, 6 unterschiedliche Phrasen 0..5, frei erfundene Silbenfolgen)

`IG.Engine.INSTRUMENTS = { drums:[…], bass:[…], riff:[…], lead:[…], pad:[…], vox:[…] }` exportiert genau diese Listen.
`IG.Engine.DRUM_ROWS = ["kick","snare","hat","ohat","tom","perc"]`.

## API

### util.js
```js
IG.rng(seedString) -> r        // deterministischer PRNG (z.B. xmur3 + mulberry32)
  r()            // float [0,1)
  r.int(a,b)     // ganzzahlig inkl. a und b
  r.pick(arr)
  r.chance(p)    // boolean
  r.shuffle(arr) // neue, gemischte Kopie
IG.Music.SCALES = { minor:[0,2,3,5,7,8,10], phrygian:[0,1,3,5,7,8,10], dorian:[0,2,3,5,7,9,10],
                    harmonicMinor:[0,2,3,5,7,8,11], minorPent:[0,3,5,7,10], blues:[0,3,5,6,7,10], locrian:[0,1,3,5,6,8,10] }
IG.Music.midiToFreq(m)
IG.Music.noteName(m)                       // "D2", "F#3"
IG.Music.scaleNotes(root, scaleName, lowMidi, highMidi) -> aufsteigendes Array aller Skalentöne im Bereich
IG.Music.degree(root, scaleName, deg)      // deg darf negativ / >6 sein (Oktavumbruch) -> MIDI
```

### wav.js
```js
IG.Wav.encode(audioBuffer) -> Blob   // 16-bit PCM, Stereo, mit Clipping-Schutz
IG.Wav.download(blob, filename)
```

### visualizer.js
```js
IG.Visualizer.create(canvas, analyserNode) -> { start(), stop(), resize() }
// Spektrum-Balken + Wellenform, Farben aus CSS-Variablen --accent / --accent2 / --grid des canvas lesen (getComputedStyle), HiDPI-fähig.
```

### engine.js
```js
const eng = IG.Engine.create(audioCtx)   // baut Mixer: pro Spur Gain -> Master (Drive/Waveshaper, Reverb-Send, Kompressor/Limiter) -> destination
eng.ctx, eng.analyser                    // AnalyserNode nach dem Master
eng.setSong(song)                        // Referenz halten; Song wird bei jedem Schritt LIVE gelesen (Edits/Mixer wirken sofort)
eng.play({ mode:"song"|"loop", section:0, pattern:"A" })
        // "song": ab arrangement[section] durchspielen, am Ende stoppen
        // "loop": pattern endlos wiederholen, alle Spuren aktiv
eng.stop()
eng.isPlaying
eng.onStep = (info) => {}                // info = { mode, section, pattern, step } – zeitnah zum hörbaren Schritt (per setTimeout/rAF-Queue)
eng.onEnd = () => {}
eng.applyMix()                           // volume/mute/solo/master aus song sofort übernehmen (UI ruft das nach Regleränderung)
eng.preview(trackId, noteOrRow, vel)     // Einzelton zum Vorhören beim Klicken im Raster (drums: Zeilenname)
IG.Engine.renderOffline(song, onProgress?) -> Promise<AudioBuffer>   // ganzer Song via OfflineAudioContext, 44100 Hz Stereo, + 2 s Ausklang
IG.Engine.songDuration(song) -> Sekunden
```
Scheduler: Lookahead (25 ms Timer, ~120 ms Vorlauf) auf `ctx.currentTime`. Dieselbe Scheduling-Funktion für Live und Offline verwenden.
Solo-Logik: gibt es mind. eine Solo-Spur, sind nur Solo-Spuren hörbar. Im Song-Modus zusätzlich nur Spuren aus `active`.

### generator.js
```js
IG.Generator.STYLES = { march:{label:"Industrial Metal March", bpm:[108,128]}, techno:{label:"Industrial Techno / EBM", bpm:[126,140]},
                        funk:{label:"Funk / Hip-Hop Groove", bpm:[90,108]}, ambient:{label:"Dark Ambient", bpm:[70,96]} }
IG.Generator.generate({ seed, style, bpm?, intensity=0.6, darkness=0.6 }) -> song     // style "random" erlaubt; deterministisch pro Parametersatz
IG.Generator.regenerateTrack(song, patternId, trackId, seed) -> void                  // ersetzt nur diese Spur in diesem Pattern, passend zu Tonart/Stil
IG.Generator.randomSeed() -> kurzer String
```

---

# Ausbaustufe 2: Geräte (VST-artig), Effekt-Rack, Live-Spiel

Ziel: Instrumente sind eigenständige „Geräte“ mit vollem Bedienfeld und Presets; jede Spur hat ein Effekt-Rack; Instrumente sind live spielbar
(Bildschirm-Klaviatur/Pads, Computertastatur, Web MIDI) inkl. Live-Aufnahme ins Pattern. Weiterhin rein synthetisch, keine Samples, keine
Marken-/Produktnamen (generische Namen wie „Drum-Machine“, „Röhren-Amp“), kein AudioWorklet, kein Build, läuft unter file://.

## Ladereihenfolge (neu)
`js/util.js`, `js/wav.js`, `js/visualizer.js`, `js/fx.js`, `js/devices.js`, `js/engine.js`, `js/generator.js`, `js/ui.js`
- `js/fx.js` → `IG.FX` (Effekt-Typen: Schema + Fabrik), `js/devices.js` → `IG.Devices` (Geräte-Typen: Schema, Presets, Stimmen), `js/engine.js` → Mixer/Transport wie bisher.

## Parameter-Schema (gilt für Geräte und Effekte; die UI baut Bedienfelder NUR daraus)
```js
{ id:"amp.gain", label:"Gain", group:"Verstärker", type:"range"|"select"|"toggle",
  min:0, max:1, def:0.5, step?:0.01, unit?:"Hz"|"ms"|"dB"|"%"|"st"|"", curve?:"lin"|"log",
  options?:[{ value:"saw", label:"Säge" }] }            // nur bei type "select"; toggle = 0/1
```
`group` ergibt die Sektionen des Panels (Reihenfolge = erstes Auftreten). Werte sind immer Zahlen, außer bei select (String).

## Geräte
```js
IG.Devices.TYPES = {
  drum:     { label:"Drum-Machine",  tracks:["drums"], params:[…] },   // pro Stimme (kick,snare,hat,ohat,tom,perc) Gruppe mit Tune/Decay/Tone/Drive/Level/Pan + globale Parameter
  guitar:   { label:"Gitarren-Rig",  tracks:["bass","riff","lead","pad"], params:[…] }, // Saite (Karplus-Strong/Osc), Pickup, Amp (Gain, Bass, Mid, Treble, Presence), Box, Palm-Mute, Doubling
  synth:    { label:"Analog-Synth",  tracks:[…wie guitar], params:[…] }, // 3 Osc + Sub + Noise, Filter (LP/BP/HP, Reso, Drive, Keytrack), Filter-/Amp-ADSR, LFO, Glide, Unison
  rompler:  { label:"Workstation",   tracks:[…], params:[…] },           // 90er-ROMpler-Charakter: Klangquelle (orchhit, choir, strings, slapbass, bell, clav, organ, brass …), Lo-Fi (Bit/Rate), Hüllkurve, Filter
  acoustic: { label:"Akustik-Modell",tracks:[…], params:[…] },           // „echte“ Instrumente per Physical Modelling: piano, epiano, kontrabass/fingerbass, akustikgitarre, harfe/zupf, streicher solo, blech, flöte, marimba/röhrenglocken, pauke
  vox:      { label:"Robot-Stimme",  tracks:["vox"], params:[…] }
}
IG.Devices.PRESETS = { drum:{ "industrial":{ params:{…}, fx:[…]? }, … }, guitar:{…}, … }   // mind. 6 Werks-Presets je Gerät (drum: mind. die 4 bisherigen Kits + akustisches Kit)
IG.Devices.LEGACY  = { bass:{ synthbass:{device:"synth",preset:"…"}, … }, … }              // ALLE bisherigen Instrumentnamen aus Teil 1 abgebildet
IG.Devices.resolve(track) -> track      // füllt fehlende Felder (device, preset, params vollständig, fx) aus instrument/LEGACY/Preset/Defaults; idempotent
IG.Devices.applyPreset(track, deviceType, presetName) -> track   // setzt device, preset, params (vollständig), fx (falls Preset welche hat)
IG.Devices.defaults(deviceType) -> params
```
Spur-Modell (Erweiterung, abwärtskompatibel – der Generator liefert weiter nur `instrument`):
```js
track = { id, name, instrument, volume, mute, solo,
          device:"synth", preset:"Knurr-Bass", params:{ "osc1.wave":"saw", … },
          fx:[ { type:"dist", on:true, params:{…} }, … ] }      // max. 6 Module, Reihenfolge = Signalfluss (Insert vor dem Spur-Fader)
```
Die Engine ruft selbst `IG.Devices.resolve` auf, wenn `device` fehlt. `drums` nur Gerät `drum`, `vox` nur `vox`, übrige Spuren jedes der vier Melodie-Geräte.

## Effekte
```js
IG.FX.TYPES = { dist:{label:"Verzerrer", params:[…]}, amp:…, eq:…(3-Band), comp:…, chorus:…, flanger:…, phaser:…, tremolo:…, delay:…(tempo-sync Option),
                reverb:…(Raum/Halle/Platte/Gated), crush:…(Bitcrusher), ringmod:…, filter:…(Auto-Filter/Wah), widener:… }
IG.FX.defaults(type) -> params
```
Jede Rückkopplung (Delay, Flanger, Phaser) MUSS Schleifenverstärkung < 1 haben (auch mit Verzerrung im Feedback: Kleinsignal-Steigung der Kurve einrechnen),
damit Fahnen immer ausklingen. Die bisherigen globalen Master-Effekte/Sends (reverb, delay, drive, tape, width, pump, grit, humanize) bleiben erhalten.

## Engine-Erweiterungen
```js
eng.noteOn(trackId, note, vel)    // gehaltene Note live spielen (drums: Zeilenname/Index 0..5; vox: Phrase 0..5); nutzt Gerät + Rack der Spur
eng.noteOff(trackId, note)
eng.allNotesOff()
eng.getPosition() -> { playing, mode, section, pattern, step, frac }   // frac 0..1 innerhalb des Schritts, für Live-Aufnahme
eng.applyMix()                    // übernimmt zusätzlich Geräte-Parameter und Rack-Änderungen (Module hinzu/entfernt/umsortiert/on-off) ohne Knackser
```
Parameter werden beim Anschlagen einer Note gelesen (kein Neuaufbau nötig); dauerhafte Ketten (Amp, Rack) gleicht `applyMix()` ab.

## UI-Zuständigkeit (Presets, Spielen)
- Nutzer-Presets liegen in `localStorage["irongrid.presets"] = { [deviceType]: { [name]: { params, fx } } }`, try/catch, App läuft auch ohne Storage.
- Web MIDI nur wenn `navigator.requestMIDIAccess` existiert und erst nach Klick auf „MIDI verbinden“.

---

# Ausbaustufe 3: Physikalische Simulation akustischer Instrumente (IG.PM)

Ziel: Das Gerät `acoustic` (und das akustische Drum-Kit) wird durch echte Physical-Modelling-Synthese in Echtzeit ersetzt – maximal detailliert.
Technik: AudioWorklet (läuft auf https/localhost; unter file:// nicht verfügbar → dort Rückfall auf die einfache Nachbildung aus Stufe 2 + Hinweis).
Weiterhin keine Samples, keine externen Libs. Der Worklet-Code ist EINE eigenständige Datei ohne Imports.

## Dateien
- `js/pm-worklet.js` – AudioWorkletProcessor `ig-pm` (alle Modelle, Stimmenverwaltung, Raum/Mikrofon). Wird NICHT per <script> geladen, sondern per `audioWorklet.addModule("js/pm-worklet.js")`.
- `js/pm.js` – Hauptthread-Hülle `IG.PM` (klassisches Script, vor `js/devices.js` laden).

## Modelle (ids sind fix – Engine, Generator und UI verwenden genau diese)
| Familie | ids |
|---|---|
| `pluck` gezupft/angeschlagen | `guitar_nylon`, `guitar_steel`, `guitar_electric`, `bass_upright`, `bass_electric`, `harp`, `piano` |
| `bow` gestrichen | `violin`, `viola`, `cello`, `contrabass`, `strings_ens` (mehrere Spieler pro Note) |
| `wind` geblasen | `trumpet`, `trombone`, `horn`, `clarinet`, `sax`, `flute` |
| `perc` Schlagwerk | `timpani`, `marimba`, `tubular`, `plate` (Metallplatte/Amboss), `kit` (Trommeln+Becken: Noten 0..5 = kick,snare,hat,ohat,tom,perc) |

Spielweisen (`art`, optional je Note; unbekannt/fehlend = `norm`): `norm`, `legato`, `stacc`, `pizz`, `trem`, `mute` (Palm-Mute/Dämpfer/con sordino), `harm` (Flageolett), `slide`, `accent`.
Noten-Event-Erweiterung (abwärtskompatibel): `{ step, len, note, vel, art?:"legato" }`.

## API
```js
IG.PM.MODELS = { cello:{ label:"Cello", family:"bow", range:[36,76], arts:["norm","legato","stacc","pizz","trem","mute","harm"] }, … }
IG.PM.PARAMS = [ Schema-Einträge wie in Stufe 2, zusätzlich optional families:["bow"] bzw. models:["piano"] ]   // UI zeigt nur passende
        // enthält u.a.: Material/Steifigkeit, Dämpfung, Anschlag-/Bogen-/Anblasposition, Härte (Plektrum/Hammer/Schlägel), Korpusgröße/-resonanz,
        // Bogendruck/-geschwindigkeit, Blasdruck/Ansatz, Rauschanteil, Vibrato (Tiefe/Rate/Einsatz), Mitschwingen (Pedal/Sympathiesaiten),
        // Mikrofon (Abstand, Position), Raum (Größe, Anteil), Stereo-Platz, Spieleranzahl (Ensemble), Verstimmung/Humanize
IG.PM.defaults(modelId) -> params            // physikalisch sinnvolle Voreinstellung je Modell
IG.PM.supported(ctx) -> boolean              // ctx.audioWorklet vorhanden und Seite nicht file://
IG.PM.load(ctx) -> Promise<void>             // addModule, pro Kontext nur einmal; funktioniert auch mit OfflineAudioContext
IG.PM.create(ctx, { model, params }) -> inst // ein AudioWorkletNode je Spur, Stereo-Ausgang
  inst.node                                   // -> ins Rack/den Spurkanal verbinden
  inst.noteOn(time, key, midi, vel, art?, lenSec?)   // time in ctx.currentTime-Sekunden (sample-genau im Worklet eingeplant); key = eindeutige Noten-Id
  inst.noteOff(time, key)
  inst.setModel(modelId), inst.setParams(params)     // wirken sofort auf klingende Töne, soweit physikalisch sinnvoll
  inst.setExpression({ pressure?, vibrato?, bright?, position? }, time?)   // je 0..1: Bogen-/Blasdruck, Vibrato, Helligkeit, Anschlag-/Bogenposition
  inst.allOff(time?), inst.dispose()
```
## Engine-Anbindung
- Gerät `acoustic`: Parameter `model` (select aus IG.PM.MODELS) + IG.PM.PARAMS. Ist `IG.PM.supported(ctx)`, läuft die Spur über `IG.PM`; sonst einfache Nachbildung.
- `eng.setExpression(trackId, { pressure?, vibrato?, bright?, position? })` – reicht an das PM-Instrument der Spur durch (bei anderen Geräten sinnvoll abbilden oder ignorieren).
- `eng.ready() -> Promise` – wartet auf geladene Worklets; `renderOffline` lädt das Worklet im Offline-Kontext selbst.

---

# Ausbaustufe 4: DAW-Aufbau (Clips, Szenen, Automation, freie Spuren)

Ziel: weg vom Tracker-Gefühl (feste 2-Takt-Patterns, 6 feste Spuren) hin zu einer DAW: Clips beliebiger Länge auf einer Zeitleiste, Szenen-Matrix,
Automation, frei viele Spuren, Formteile mit Kontrast (Tonart-/Tempowechsel, Halftime, Breaks), ständige Variation statt exakter Wiederholung.
Wird NACH Stufe 2/3 umgesetzt; Geräte, Rack, IG.PM, Live-Spiel bleiben und werden an das neue Songmodell angebunden.

## Neue Datei `js/song.js` → `IG.Song` (reine Datenlogik, kein DOM/Audio, in Node testbar; nach util.js laden)

## Songmodell v2 (Zeit-Einheit überall: 16tel-Schritt ab Songanfang, Kommazahlen erlaubt; Takt = 16 Schritte, 4/4)
```js
song = {
  version: 2, title, seed, style, swing, gen:{…},
  lengthBars: 96,
  tempo: [ { t:0, bpm:124 }, { t:1024, bpm:112, ramp:true } ],       // ramp = linear vom vorigen Punkt
  keys:  [ { t:0, root:38, scale:"minor" }, { t:768, root:41, scale:"phrygian" } ],
  markers: [ { t:0, label:"Intro", kind:"intro"|"build"|"main"|"break"|"solo"|"peak"|"outro" } ],
  master: { …wie bisher…, automation:[ Automationsspur ] },
  tracks: [ {
    id:"t3", name:"Rhythmusgitarre L", role:"drums"|"perc"|"bass"|"riff"|"lead"|"pad"|"vox"|"fx", kind:"drums"|"notes",
    device, preset, params, fx,                                         // wie Stufe 2/3
    volume:0.8, pan:0, mute:false, solo:false, sends:{ hall:0.2, echo:0 }, out:"master"|"<groupId>", color:"#…",
    clips: [ { id:"c12", pool:"p7", start:64, len:64, offset:0, name?:"Riff A'" } ],   // len > Pool-Länge => Inhalt loopt; Clips einer Spur überlappen nicht
    automation: [ { target:"volume"|"pan"|"send.hall"|"send.echo"|"param:<paramId>"|"fx:<index>:<paramId>",
                    points:[ { t:0, v:0.2, curve?:"lin"|"hold"|"exp" } ] } ]            // v normiert 0..1 über den Parameterbereich
  } ],
  groups: [ { id:"g1", name:"Drums", volume, pan, mute, solo, fx, out:"master" } ],
  pool: { p7: { len:32, kind:"notes"|"drums", notes:[ { t:0, len:2, note:50, vel:0.9, art?:"mute" } ] } },   // drums: note = 0..5 (kick,snare,hat,ohat,tom,perc)
  scenes: [ { id:"s1", name:"Hauptteil", bars:4, slots:{ t1:"p3", t3:"p7" } } ]            // Session-Matrix: Spur -> Pool-Clip (oder nicht belegt)
}
```
Mehrere Clips dürfen denselben Pool-Eintrag nutzen (verknüpft); „eigenständig machen“ kopiert den Pool-Eintrag.

## IG.Song (Auszug)
```js
IG.Song.create(), IG.Song.migrate(v1) -> v2 (alte Songs/JSON bleiben ladbar), IG.Song.validate(song) -> [Fehlertexte]
IG.Song.lengthSteps(song), IG.Song.stepToSec(song, t), IG.Song.secToStep(song, s), IG.Song.bpmAt(song, t), IG.Song.keyAt(song, t)
IG.Song.eventsBetween(song, track, t0, t1) -> [{ t, len, note, vel, art, clip }]   // Clips+Loop+Offset aufgelöst; einzige Quelle für Engine & Vorschau
IG.Song.autoValue(lane, t) -> v | undefined
IG.Song.addTrack/removeTrack/addClip/moveClip/resizeClip/splitClip/duplicateClip/unlinkClip/removeClip(…), IG.Song.uid(prefix)
```
## Engine v2
```js
eng.play({ mode:"song", from:t, loop?:{ start, end } })     // Zeitleiste
eng.play({ mode:"scene", scene:"s1" }); eng.launchScene(id, { quantizeBars:1 }); eng.launchSlot(trackId, poolId|null)   // Session-Ansicht
eng.play({ mode:"clip", track:"t3", pool:"p7" })            // Clip im Piano-Roll loopen
eng.seek(t); eng.getPosition() -> { playing, mode, t, bar, beat, scene? }; eng.onPos = (pos) => {}   // ersetzt onStep
eng.getLevels() -> { master:{peak,rms}, tracks:{ t3:{peak,rms} }, groups:{…} }                      // Pegelanzeigen
```
Automation, Tempo- und Tonartwechsel werden sample-nah umgesetzt (Param-Rampen); Spuren/Gruppen/Sends dynamisch auf-/abbaubar; Offline-Render identisch.
## Generator v2
`generate(opts)` liefert direkt Songmodell v2: Formplan mit Kontrasten (Tonart-/Tempowechsel, Halftime, Break, Solo, Steigerungen mit Riser/Impact auf einer fx-Spur),
Clips unterschiedlicher Länge, Variation statt Kopie (jeder Durchlauf eigener Pool-Eintrag, wenn verändert; echte Wiederholungen verknüpft), Automation
(Filterfahrten, Aufbauten, Fades), 8–14 Spuren je nach Stil, Szenen aus den Formteilen. Teil-Generierung:
`regenerate(song, { track?, clip?, range?:{t0,t1}, mode:"new"|"variation", seed })`.
## UI v2
Arrangement-Ansicht (Spuren × Zeit, Clips mit Mini-Vorschau, Zoom, Abspielmarke, Loop-Bereich, Marker), Szenen-Matrix, Piano-Roll je Clip (Raster 1/4–1/32 + Triolen,
Velocity-Balken, Mehrfachauswahl, Spielweise), Mixer-Konsole (Fader, Pan, Pegel, Sends, Rack, Gruppen, Returns, Master), ausklappbare Automationsspuren. Mobil bedienbar.
### UI v2 – Anspruch: professionelle DAW-Oberfläche (Nutzervorgabe)
- Wirkt wie ein professionelles Musikprogramm, nicht wie ein Retro-Spielzeug: ruhige, dunkle, neutrale Flächen, klare Typo-Hierarchie (System-Sans für UI, Monospace nur für Zahlen/Zeit),
  dezente Akzentfarbe, Spurfarben als Ordnungssystem, konsistentes 4/8-px-Raster, keine Scanlines/Nieten/Deko im Arbeitsbereich (Industrie-Charakter höchstens im Logo und in Geräte-Frontplatten).
- Feste App-Aufteilung ohne Seiten-Scroll: Kopfleiste (Transport, Zeit/Takt, Tempo, Tonart, Loop, Metronom, CPU-/Pegelanzeige) · links Spurköpfe/Browser · Mitte Arrangement bzw. Szenen ·
  unten andockbarer Bereich (Piano-Roll / Mixer / Gerät+Rack / Automation als Tabs, Höhe ziehbar) · Statuszeile.
- Canvas-gerenderte Zeitleiste und Piano-Roll (flüssig bei 14 Spuren × 100+ Takten), Zoom/Scroll mit Mausrad+Ctrl bzw. Pinch, Lineal mit Takten/Markern, Raster-Snap, Auswahlrechteck.
- Übliche Bedienung: Drag & Drop, Griffe zum Skalieren, Kontextmenüs, Undo/Redo (Ctrl+Z/Y) für ALLE Bearbeitungen, Copy/Paste/Duplizieren (Ctrl+C/V/D), Entf, Tastenkürzel-Übersicht,
  Tooltips, Doppelklick öffnet Clip im Piano-Roll, Spur-Kopf mit M/S/Aufnahme/Automation-Schalter, Pegelanzeigen mit Peak-Hold.
- Zustände sichtbar: Hover, Fokus, Auswahl, aktiv, deaktiviert; weiche, kurze Übergänge; nichts springt im Layout. Autosave in localStorage + Projekt als Datei speichern/laden.
- Mobil: eigene kompakte Anordnung (Ansichten als Tabs, Transport unten), Touch-Gesten; kein bloßes Verkleinern der Desktop-Ansicht.

## Stufe 4 – verbindliche Details (Umsetzung gestartet)

### IG.Song – vollständige API (alle Funktionen mutieren `song` direkt, sofern nicht anders angegeben; Zeiten in Schritten)
```js
IG.Song.STEPS_PER_BAR = 16
IG.Song.uid(prefix) -> "t7"/"c12"/"p3"…            // eindeutig innerhalb der Sitzung; normalize() stellt Eindeutigkeit im Song sicher
IG.Song.create({ title?, bpm?, root?, scale?, lengthBars? }) -> song v2 (ohne Spuren)
IG.Song.migrate(any) -> song v2                    // v1 (patterns/arrangement, 6 Spuren, active) -> Clips; v2 wird nur normalisiert. Wirft Error bei Unbrauchbarem
IG.Song.normalize(song) -> song                    // füllt Defaults (ids, Arrays, sends, pan, color, out, automation, scenes, groups, master.automation), sortiert Clips/Noten/Punkte
IG.Song.validate(song) -> string[]                 // leer = gültig (Überlappungen, fehlende Pool-Einträge, Bereiche, doppelte ids …)
IG.Song.clone(song) -> tiefe Kopie
// Zeit
IG.Song.lengthSteps(song); IG.Song.duration(song) -> Sekunden
IG.Song.bpmAt(song, t); IG.Song.stepToSec(song, t); IG.Song.secToStep(song, s)      // exakt inkl. Rampen (Integral), monoton
IG.Song.keyAt(song, t) -> { root, scale }; IG.Song.markerAt(song, t) -> marker|null
// Abfragen
IG.Song.track(song, id); IG.Song.findClip(song, clipId) -> { track, clip, index } | null; IG.Song.clipAt(track, t) -> clip|null
IG.Song.eventsBetween(song, track, t0, t1) -> [{ t, len, note, vel, art?, clip, pool }]   // halboffen [t0,t1), absolute t, aufsteigend; Loop/Offset aufgelöst; len am Clip-Ende gekappt
IG.Song.poolEventsBetween(song, poolId, p0, p1) -> […]                                     // dasselbe innerhalb eines Pool-Eintrags (für Clip-/Szenen-Loop), t relativ, Loop über len
// Automation (Lane = { target, points:[{t,v,curve}] }, owner = track | group | song.master)
IG.Song.lane(owner, target, create?) -> lane|null; IG.Song.autoValue(lane, t) -> v|undefined   // vor dem ersten Punkt: dessen Wert; nach dem letzten: dessen Wert
IG.Song.setPoint(lane, t, v, curve?) -> point; IG.Song.removePoint(lane, point); IG.Song.removeLane(owner, target)
// Master-Lane-Targets: "volume" sowie jedes Master-Feld ("drive","reverb","delay","grit","tape","width","pump","humanize")
// Bearbeiten
IG.Song.addTrack(song, { name, role, kind, device?, preset?, params?, fx?, color?, index? }) -> track
IG.Song.removeTrack(song, id); IG.Song.moveTrack(song, id, index); IG.Song.duplicateTrack(song, id) -> track
IG.Song.addGroup(song, { name }) -> group; IG.Song.removeGroup(song, id)            // Spuren mit out=id fallen auf "master" zurück
IG.Song.addPool(song, { len, kind, notes? }) -> poolId; IG.Song.gcPool(song)        // entfernt unbenutzte Einträge (weder Clip noch Szene)
IG.Song.addClip(song, trackId, { pool?, start, len, offset?, name? }) -> clip       // ohne pool: neuer leerer Pool-Eintrag mit len; verdrängt/kappt überlappende Clips der Spur
IG.Song.moveClip(song, clipId, { start?, trackId? }) -> clip                        // nur auf Spur gleicher kind; verdrängt Überlappungen
IG.Song.resizeClip(song, clipId, { start?, len? }) -> clip                          // linke Kante: offset mitführen
IG.Song.splitClip(song, clipId, t) -> [a, b]; IG.Song.duplicateClip(song, clipId, { start?, trackId?, linked?:true }) -> clip
IG.Song.unlinkClip(song, clipId) -> poolId; IG.Song.removeClip(song, clipId)
IG.Song.setLength(song, bars)                                                         // kappt Clips/Punkte dahinter
// Szenen
IG.Song.addScene(song, { name, bars, slots? }) -> scene; IG.Song.removeScene(song, id)
IG.Song.sceneFromRange(song, t0, t1, name) -> scene       // nimmt je Spur den Clip-Inhalt des Bereichs (ggf. neuer Pool-Eintrag aus dem Ausschnitt)
IG.Song.sceneToArrangement(song, sceneId, t, bars?)       // schreibt die Szene als Clips auf die Zeitleiste
```
### Rollen statt fester Spur-ids
`track.role` ersetzt die alten festen ids: Humanize-Profil, Standard-Sends, Sidechain (role drums/perc mit Kick = Note 0 löst Pumpen aus; geduckt werden bass/riff/pad)
und erlaubte Geräte (`IG.Devices.TYPES[x].tracks` wird als Rollenliste gelesen; `kind:"drums"` ⇒ Gerät `drum`; role `vox` ⇒ `vox`; role `fx`/`perc` wie Melodie- bzw. Drum-Spur).
Neue Songs setzen `device`+`preset` direkt (kein `instrument` mehr nötig). Engine-Methoden mit `trackId` (noteOn, preview, setExpression …) akzeptieren beliebige Spur-ids.
### Engine v2 – Ergänzungen
`eng.setSong(song)` akzeptiert v1 oder v2 (ruft `IG.Song.migrate`); `IG.Engine.renderOffline(song)`/`songDuration(song)` ebenso. `eng.metronome = true|false`. `eng.onPos` ca. 30×/s.
`eng.onStep` entfällt. Swing wirkt auf ungerade 16tel-Rasterpositionen (Events mit gebrochenem t unverändert).
### Dateien Stufe 4
`js/song.js` (IG.Song) · `js/engine.js`, `js/devices.js`, `js/fx.js` (Engine-Agent) · `js/generator.js` · Oberfläche: `index.html`, `css/*.css`, `js/ui*.js` bzw. `js/ui/*.js` (UI-Agent, darf frei aufteilen).
Ladereihenfolge: util, song, wav, visualizer, fx, pm, devices, engine, generator, danach UI-Dateien.
