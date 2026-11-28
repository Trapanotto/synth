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
