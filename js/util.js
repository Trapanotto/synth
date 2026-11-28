// Hilfsfunktionen: deterministischer PRNG und Musiktheorie.
(function (g) {
  g.IG = g.IG || {};
  var IG = g.IG;
  globalThis.IG = IG;

  // xmur3: String -> 32-Bit-Hash-Generator (Seed-Erzeugung)
  function xmur3(str) {
    var h = 1779033703 ^ str.length;
    for (var i = 0; i < str.length; i++) {
      h = Math.imul(h ^ str.charCodeAt(i), 3432918353);
      h = (h << 13) | (h >>> 19);
    }
    return function () {
      h = Math.imul(h ^ (h >>> 16), 2246822507);
      h = Math.imul(h ^ (h >>> 13), 3266489909);
      return (h ^= h >>> 16) >>> 0;
    };
  }

  // mulberry32: kleiner, schneller PRNG, liefert [0,1)
  function mulberry32(a) {
    return function () {
      a = (a + 0x6d2b79f5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  IG.rng = function (seedString) {
    var seed = xmur3(String(seedString))();
    var r = mulberry32(seed);
    r.int = function (a, b) {
      var lo = Math.floor(Math.min(a, b)), hi = Math.floor(Math.max(a, b));
      return lo + Math.floor(r() * (hi - lo + 1));
    };
    r.pick = function (arr) {
      return arr[Math.floor(r() * arr.length)];
    };
    r.chance = function (p) {
      return r() < p;
    };
    r.shuffle = function (arr) {
      var a = arr.slice();
      for (var i = a.length - 1; i > 0; i--) {
        var j = Math.floor(r() * (i + 1));
        var t = a[i]; a[i] = a[j]; a[j] = t;
      }
      return a;
    };
    return r;
  };

  var NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];

  var SCALES = {
    minor: [0, 2, 3, 5, 7, 8, 10],
    phrygian: [0, 1, 3, 5, 7, 8, 10],
    dorian: [0, 2, 3, 5, 7, 9, 10],
    harmonicMinor: [0, 2, 3, 5, 7, 8, 11],
    minorPent: [0, 3, 5, 7, 10],
    blues: [0, 3, 5, 6, 7, 10],
    locrian: [0, 1, 3, 5, 6, 8, 10]
  };

  function scaleOf(name) {
    return SCALES[name] || SCALES.minor;
  }

  IG.Music = {
    SCALES: SCALES,

    midiToFreq: function (m) {
      return 440 * Math.pow(2, (m - 69) / 12);
    },

    // MIDI 60 = "C4"
    noteName: function (m) {
      var octave = Math.floor(m / 12) - 1;
      return NAMES[((m % 12) + 12) % 12] + octave;
    },

    // Alle Skalentöne im Bereich [lowMidi, highMidi], aufsteigend
    scaleNotes: function (root, scaleName, lowMidi, highMidi) {
      var steps = scaleOf(scaleName);
      var out = [];
      for (var m = Math.ceil(lowMidi); m <= highMidi; m++) {
        var rel = (((m - root) % 12) + 12) % 12;
        if (steps.indexOf(rel) !== -1) out.push(m);
      }
      return out;
    },

    // Stufe -> MIDI; deg darf negativ oder > Skalenlänge sein (Oktavumbruch)
    degree: function (root, scaleName, deg) {
      var steps = scaleOf(scaleName);
      var n = steps.length;
      var octave = Math.floor(deg / n);
      var idx = ((deg % n) + n) % n;
      return root + 12 * octave + steps[idx];
    }
  };
})(typeof window !== "undefined" ? window : globalThis);
