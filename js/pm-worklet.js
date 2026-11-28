/* IRONGRID – Physical-Modelling-Worklet "ig-pm"
   Eigenständig (keine Imports). Alle Modelle, Stimmenverwaltung, Korpus, Mitschwingen, Mikrofon, Raum (FDN).
   Verfahren: Waveguide-Saiten (Lagrange-3-Bruchteilverzögerung, Verlust-Tiefpass, Dispersions-Allpässe),
   Hammer-Filz-Kontaktmodell, Bogen-Reibungskennlinie, Lippen-/Blatt-/Jet-Oszillatoren mit Bohrungs-Waveguide,
   Modalsynthese (Bessel-/Balken-/Platten-Moden), Korpus als Modalbank, Feedback-Delay-Network-Raum. */
'use strict';
(function () {
  const M_ = Math;
  const SR = sampleRate;
  const PI = M_.PI, TAU = 2 * M_.PI;
  const BLOCK = 128;
  function nextPow2(n) { let p = 1; while (p < n) p <<= 1; return p; }
  const LEN = nextPow2(M_.ceil(SR / 13) + 16), MASK = LEN - 1;          // Saiten-/Bohrungsleitungen
  const FLEN = nextPow2(M_.ceil(SR * 0.1) + 16), FMASK = FLEN - 1;      // Raum-FDN
  const MAXU = 6;            // Einheiten (Saiten/Spieler/Bohrungen) je Stimme
  const MAXM = 64;           // Moden je Perkussionsstimme
  const MAXB = 32;           // Korpusmoden je Seite
  const NSYM = 12;           // Sympathiesaiten
  const MAXAP = 12;          // Dispersions-Allpässe je Saite
  const SMK = 1 - M_.exp(-BLOCK / (0.035 * SR));   // Parameterglättung je Block

  const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
  const mtof = (m) => 440 * M_.pow(2, (m - 69) / 12);
  const isNum = (x) => typeof x === 'number' && x === x && x !== Infinity && x !== -Infinity;

  // ---------- Zufall ----------
  let grs = 0x9e3779b9 | 0;
  function grnd() { grs ^= grs << 13; grs ^= grs >>> 17; grs ^= grs << 5; return (grs >>> 0) / 4294967296; }
  function gauss() { return (grnd() + grnd() + grnd() + grnd() - 2) * 1.732; }

  // ---------- Bruchteil-Lesen ----------
  // Lagrange 3. Ordnung, Verzögerung D >= 2 (Phasenverzögerung tieffrequent exakt D)
  function lag3(buf, w, D) {
    const i = D | 0, f = D - i;
    let k = (w - i + 1) & MASK;
    const y0 = buf[k]; k = (k - 1) & MASK;
    const y1 = buf[k]; k = (k - 1) & MASK;
    const y2 = buf[k]; k = (k - 1) & MASK;
    const y3 = buf[k];
    const fm1 = f - 1, fm2 = f - 2, fp1 = f + 1;
    return (-f * fm1 * fm2 * y0 + fp1 * f * fm1 * y3) * 0.16666666666666666 + (fp1 * fm1 * fm2 * y1 - fp1 * f * fm2 * y2) * 0.5;
  }
  function linr(buf, w, D) {
    const i = D | 0, f = D - i;
    const a = buf[(w - i) & MASK], b = buf[(w - i - 1) & MASK];
    return a + f * (b - a);
  }
  // ---------- Filter-Analyse (Stimmungskompensation) ----------
  function pdOnePole(a, w) { return w > 0 ? M_.atan2(a * M_.sin(w), 1 - a * M_.cos(w)) / w : a / (1 - a); }
  function pdAllpass(c, w) {
    if (w <= 0) return (1 - c) / (1 + c);
    const num = M_.atan2(-M_.sin(w), c + M_.cos(w)), den = M_.atan2(-c * M_.sin(w), 1 + c * M_.cos(w));
    let ph = num - den; while (ph > 0) ph -= TAU; while (ph < -TAU) ph += TAU;
    return -ph / w;
  }
  function pdDC(R, w) { // H = (1 - z^-1)/(1 - R z^-1)
    const nr = 1 - M_.cos(w), ni = M_.sin(w), dr = 1 - R * M_.cos(w), di = R * M_.sin(w);
    return -(M_.atan2(ni, nr) - M_.atan2(di, dr)) / w;
  }
  // Einpol-Tiefpass y = (1-a)x + a y: a so, dass |H(w)| = rho
  function onePoleForMag(rho, w) {
    if (!(rho < 0.9999)) return 0;
    if (rho < 0.02) rho = 0.02;
    const r2 = rho * rho, A = 1 - r2 * M_.cos(w), B = 1 - r2;
    const d = A * A - B * B;
    const a = (A - M_.sqrt(d > 0 ? d : 0)) / B;
    return clamp(a, 0, 0.97);
  }

  // ---------- Bessel / Modenformen ----------
  function besselJ(m, x) {
    const N = 96; let s = 0;
    for (let k = 0; k < N; k++) { const t = (k + 0.5) * PI / N; s += M_.cos(m * t - x * M_.sin(t)); }
    return s / N;
  }
  function besselZero(m, n) {
    let x = 0.3 + m * 0.5, prev = besselJ(m, x), cnt = 0;
    for (; x < 60; x += 0.05) {
      const v = besselJ(m, x + 0.05);
      if ((prev <= 0 && v > 0) || (prev >= 0 && v < 0)) {
        if (++cnt === n) {
          let lo = x, hi = x + 0.05;
          for (let it = 0; it < 40; it++) { const mid = 0.5 * (lo + hi); const vm = besselJ(m, mid); if ((besselJ(m, lo) <= 0) === (vm <= 0)) lo = mid; else hi = mid; }
          return 0.5 * (lo + hi);
        }
      }
      prev = v;
    }
    return x;
  }
  // Kreismembran: Moden (m,n) aufsteigend
  const MEMB = (function () {
    const list = [];
    for (let m = 0; m <= 9; m++) for (let n = 1; n <= 4; n++) list.push({ m, n, j: besselZero(m, n) });
    list.sort((a, b) => a.j - b.j);
    const j01 = list[0].j;
    for (const e of list) {
      e.ratio = e.j / j01;
      let mx = 1e-9; for (let r = 0; r <= 1; r += 0.02) mx = M_.max(mx, M_.abs(besselJ(e.m, e.j * r)));
      e.norm = mx;
      e.tab = new Float64Array(101); for (let k = 0; k <= 100; k++) e.tab[k] = besselJ(e.m, e.j * k / 100) / mx;
    }
    return list.slice(0, 30);
  })();
  function membWeight(e, r) { const x = clamp(r, 0, 1) * 100, i = M_.min(99, x | 0), f = x - i; return e.tab[i] + f * (e.tab[i + 1] - e.tab[i]); }
  // Pauke: luftbelastete Moden [m, n, Verhältnis zu (1,1), T60-Faktor] (nach Rossing)
  const TIMP = [[1, 1, 1.0, 1.0], [2, 1, 1.50, 0.85], [3, 1, 1.98, 0.7], [4, 1, 2.44, 0.55], [5, 1, 2.89, 0.45], [6, 1, 3.33, 0.38], [0, 1, 0.86, 0.1], [0, 2, 1.72, 0.08], [1, 2, 2.27, 0.25], [2, 2, 2.80, 0.22], [3, 2, 3.30, 0.2], [0, 3, 2.60, 0.06], [1, 3, 3.50, 0.15], [7, 1, 3.77, 0.3], [4, 2, 3.78, 0.18], [8, 1, 4.20, 0.25]]
    .map((t) => { const e = MEMB.find((x) => x.m === t[0] && x.n === t[1]) || MEMB[0]; return { e, ratio: t[2], tf: t[3], m: t[0] }; });
  // gelagerte Rechteckplatte: Moden (a,b) sortiert, zwei Seitenverhältnisse
  function plateModes(asp) {
    const list = [];
    for (let a = 1; a <= 9; a++) for (let b = 1; b <= 9; b++) list.push([(a * a + (b * b) / (asp * asp)) / (1 + 1 / (asp * asp)), a, b]);
    list.sort((p, q) => p[0] - q[0]);
    return list;
  }
  const PLATE = plateModes(1.37), ANVIL = plateModes(1.9);
  // Becken: feste Zufallsfolge (Modenstreuung)
  const CYM = (function () { const r = new Float64Array(200); let s = 777; for (let i = 0; i < 200; i++) { s = (s * 1103515245 + 12345) & 0x7fffffff; r[i] = s / 0x7fffffff; } return r; })();
  // frei-freier Balken
  const BEAM_K = [4.7300408, 7.8532046, 10.9956078, 14.1371655, 17.2787597, 20.4203522, 23.5619449, 26.7035376, 29.8451302, 32.9867229];
  function beamShape(n, x) {
    const k = BEAM_K[n], s = (M_.cosh(k) - M_.cos(k)) / (M_.sinh(k) - M_.sin(k));
    return (M_.cosh(k * x) + M_.cos(k * x) - s * (M_.sinh(k * x) + M_.sin(k * x))) * 0.5;
  }

  // ---------- Modelle ----------
  const F_PLUCK = 0, F_BOW = 1, F_WIND = 2, F_PERC = 3;
  const MODELS = {
    guitar_nylon: F_PLUCK, guitar_steel: F_PLUCK, guitar_electric: F_PLUCK, bass_upright: F_PLUCK, bass_electric: F_PLUCK, harp: F_PLUCK, piano: F_PLUCK,
    violin: F_BOW, viola: F_BOW, cello: F_BOW, contrabass: F_BOW, strings_ens: F_BOW,
    trumpet: F_WIND, trombone: F_WIND, horn: F_WIND, clarinet: F_WIND, sax: F_WIND, flute: F_WIND,
    timpani: F_PERC, marimba: F_PERC, tubular: F_PERC, plate: F_PERC, kit: F_PERC
  };
  const ART = { norm: 0, legato: 1, stacc: 2, pizz: 3, trem: 4, mute: 5, harm: 6, slide: 7, accent: 8 };
  // Ausgangsangleichung je Modell (ff-Spitze ~0.3–0.5), per Test kalibriert
  const MGAIN = {
    guitar_nylon: 1.24, guitar_steel: 1.2, guitar_electric: 0.147, bass_upright: 1.4, bass_electric: 0.135, harp: 0.97, piano: 0.42,
    violin: 0.42, viola: 0.34, cello: 0.34, contrabass: 0.5, strings_ens: 0.24,
    trumpet: 1.65, trombone: 2.1, horn: 2.0, clarinet: 2.6, sax: 0.34, flute: 0.45,
    timpani: 0.37, marimba: 2.2, tubular: 1.6, plate: 0.48, kit: 0.32
  };
  // Pegelausgleich über den Tonumfang (dB/Oktave ab Bezugston)
  const TILT = {
    guitar_nylon: [40, 1.6], guitar_steel: [40, 1.0], guitar_electric: [40, 0.5], bass_upright: [28, 1.0], bass_electric: [28, 2.5], harp: [24, 0.8], piano: [21, 1.0],
    violin: [55, 0.8], trombone: [40, -1.5], horn: [36, -1.5], sax: [49, 1.0], timpani: [38, 4.0], marimba: [45, 2.4], tubular: [60, 1.5], plate: [36, 2.2]
  };
  const KITG = [1.0, 0.9, 4.0, 3.5, 0.95, 11];
  function tiltAmp(model, midi) { const t = TILT[model]; return t ? M_.pow(10, t[1] * (midi - t[0]) / 12 / 20) : 1; }
  // Restkorrektur der Stimmung nichtlinearer Oszillatoren (Cent, linear über MIDI), per Test ermittelt
  const TUNEFIX = {
    violin: [-0.95, -0.109], viola: [0, 0], cello: [0, 0], contrabass: [0, 0], strings_ens: [-3.9, -0.075],
    trumpet: [-42.4, 0.343], trombone: [-39.9, -0.253], horn: [-49.5, -0.505], clarinet: [0, 0], sax: [0, 0], flute: [25.3, -0.73]
  };
  // tanh-Näherung (Padé), |Fehler| < 0.003, ausreichend glatt für Kennlinien
  function ftanh(x) { if (x > 3) return 1; if (x < -3) return -1; const x2 = x * x; return x * (27 + x2) / (27 + 9 * x2); }
  function tuneFix(model, midi) { const t = TUNEFIX[model]; return t ? t[0] + t[1] * (midi - 60) : 0; }

  // Saitenmaterial: T60-Faktor, Höhen-T60-Verhältnis, Steifigkeitsfaktor, Anregungsrauschen
  const MAT = {
    nylon: { t: 1.0, hi: 0.30, B: 0.4, nz: 0.6 }, stahl: { t: 1.25, hi: 0.55, B: 1.0, nz: 1.0 }, darm: { t: 0.75, hi: 0.25, B: 0.5, nz: 0.8 },
    umsponnen: { t: 1.15, hi: 0.45, B: 1.5, nz: 1.2 }, flatwound: { t: 0.85, hi: 0.18, B: 1.3, nz: 0.4 }
  };
  // Zupf-Grunddaten: T60 [tief, hoch] über [m0,m1], Höhenverhältnis, Steifigkeit B (bei m0), Allpässe
  const PL = {
    guitar_nylon: { m0: 40, m1: 84, T: [6.0, 1.6], hi: 0.30, B: 1.2e-5, M: 2, units: 2, rel: 0.14, body: 1, dry: 0.22 },
    guitar_steel: { m0: 40, m1: 86, T: [8.0, 2.2], hi: 0.50, B: 2.5e-5, M: 3, units: 2, rel: 0.12, body: 1, dry: 0.28 },
    guitar_electric: { m0: 40, m1: 88, T: [9.0, 2.6], hi: 0.55, B: 2.0e-5, M: 3, units: 2, rel: 0.10, body: 0, dry: 1 },
    bass_upright: { m0: 28, m1: 67, T: [3.2, 1.2], hi: 0.16, B: 4.0e-5, M: 4, units: 2, rel: 0.16, body: 1, dry: 0.18 },
    bass_electric: { m0: 28, m1: 67, T: [7.0, 2.6], hi: 0.40, B: 8.0e-5, M: 4, units: 2, rel: 0.12, body: 0, dry: 1 },
    harp: { m0: 24, m1: 103, T: [12, 0.9], hi: 0.28, B: 8.0e-6, M: 2, units: 2, rel: 2.5, body: 1, dry: 0.2 },
    piano: { m0: 21, m1: 108, T: [24, 1.0], hi: 0.30, B: 1.0e-4, M: 8, units: 3, rel: 0.22, body: 1, dry: 0.3 },
    violin: { m0: 55, m1: 100, T: [1.4, 0.4], hi: 0.30, B: 2e-5, M: 2, units: 2, rel: 0.25, body: 1, dry: 0.15 },
    viola: { m0: 48, m1: 88, T: [1.6, 0.5], hi: 0.28, B: 2e-5, M: 2, units: 2, rel: 0.25, body: 1, dry: 0.15 },
    cello: { m0: 36, m1: 76, T: [2.4, 0.8], hi: 0.25, B: 3e-5, M: 3, units: 2, rel: 0.3, body: 1, dry: 0.15 },
    contrabass: { m0: 28, m1: 67, T: [3.0, 1.1], hi: 0.18, B: 4e-5, M: 3, units: 2, rel: 0.3, body: 1, dry: 0.15 },
    strings_ens: { m0: 28, m1: 100, T: [2.8, 0.5], hi: 0.28, B: 2e-5, M: 2, units: 2, rel: 0.3, body: 1, dry: 0.15 }
  };
  // Bogen-Grunddaten: T60 der freien Saite, Höhenverhältnis, Vibrato-Grundtiefe (Cent)
  const BW = {
    violin: { m0: 55, m1: 100, T: [1.6, 0.6], hi: 0.35, vib: 22 }, viola: { m0: 48, m1: 88, T: [1.9, 0.7], hi: 0.33, vib: 20 },
    cello: { m0: 36, m1: 76, T: [2.6, 1.0], hi: 0.30, vib: 18 }, contrabass: { m0: 28, m1: 67, T: [3.2, 1.3], hi: 0.25, vib: 14 },
    strings_ens: { m0: 28, m1: 100, T: [2.2, 0.7], hi: 0.32, vib: 16 }
  };
  // Korpus-Modentabellen [f, Q, Amplitude] (Literaturwerte genähert: A0, T1/B1, Steghügel …)
  const VIOLIN_BODY = [[275, 18, 0.9], [405, 22, 0.6], [465, 22, 0.9], [540, 20, 1.0], [700, 25, 0.55], [860, 28, 0.5], [1030, 30, 0.45], [1300, 30, 0.45], [1650, 25, 0.5], [2050, 15, 0.75], [2450, 14, 0.85], [2850, 15, 0.7], [3300, 18, 0.5], [4000, 20, 0.35], [5000, 22, 0.25]];
  const CELLO_BODY = [[98, 14, 0.9], [175, 18, 0.75], [205, 18, 0.9], [290, 20, 0.7], [380, 22, 0.6], [480, 24, 0.55], [600, 26, 0.5], [750, 28, 0.45], [950, 25, 0.45], [1200, 18, 0.6], [1450, 16, 0.6], [1800, 18, 0.45], [2300, 20, 0.35], [3000, 22, 0.25]];
  const scaleBody = (t, k, q) => t.map((e) => [e[0] * k, e[1] * (q || 1), e[2]]);
  const BODY = {
    guitar_nylon: [[96, 16, 1.0], [198, 22, 0.9], [228, 25, 0.55], [385, 30, 0.5], [442, 30, 0.45], [560, 35, 0.38], [650, 35, 0.3], [780, 40, 0.28], [925, 40, 0.25], [1100, 45, 0.22], [1320, 45, 0.2], [1550, 50, 0.17]],
    guitar_steel: [[104, 18, 1.0], [185, 25, 0.85], [240, 25, 0.6], [370, 30, 0.5], [475, 30, 0.48], [580, 35, 0.42], [690, 35, 0.36], [830, 40, 0.33], [1000, 40, 0.3], [1200, 45, 0.28], [1450, 45, 0.26], [1750, 50, 0.24], [2100, 50, 0.22]],
    bass_upright: [[57, 14, 1.0], [98, 18, 0.8], [136, 20, 0.7], [190, 25, 0.55], [255, 25, 0.45], [330, 30, 0.4], [420, 30, 0.33], [540, 35, 0.28], [700, 35, 0.24], [900, 40, 0.2]],
    harp: [[85, 12, 0.9], [150, 15, 0.9], [230, 18, 0.8], [320, 20, 0.7], [410, 22, 0.6], [520, 25, 0.5], [650, 28, 0.45], [800, 30, 0.4], [980, 30, 0.35], [1200, 35, 0.3]],
    piano: [[52, 8, 0.8], [90, 10, 0.9], [132, 11, 0.9], [185, 12, 0.85], [245, 13, 0.8], [320, 14, 0.75], [410, 15, 0.7], [520, 16, 0.65], [660, 17, 0.6], [830, 18, 0.55], [1040, 19, 0.5], [1300, 20, 0.45], [1620, 20, 0.4], [2000, 20, 0.35], [2500, 20, 0.3], [3100, 20, 0.25]],
    violin: VIOLIN_BODY, viola: scaleBody(VIOLIN_BODY, 0.8), cello: CELLO_BODY, contrabass: scaleBody(CELLO_BODY, 0.55),
    strings_ens: scaleBody(VIOLIN_BODY, 0.75, 0.6)
  };
  const WOOD = { fichte: { q: 1.0, hi: 1.0 }, zeder: { q: 0.85, hi: 0.8 }, ahorn: { q: 1.15, hi: 1.1 }, laminat: { q: 0.6, hi: 0.7 } };
  // offene Saiten (Mitschwingen)
  const SYMS = {
    guitar_nylon: [40, 45, 50, 55, 59, 64], guitar_steel: [40, 45, 50, 55, 59, 64], guitar_electric: [40, 45, 50, 55, 59, 64],
    bass_upright: [28, 33, 38, 43], bass_electric: [28, 33, 38, 43], harp: [36, 40, 43, 47, 48, 52, 55, 59, 60, 64, 67, 71],
    piano: [28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39], violin: [55, 62, 69, 76], viola: [48, 55, 62, 69],
    cello: [36, 43, 50, 57], contrabass: [28, 33, 38, 43], strings_ens: [36, 43, 48, 55, 62, 69]
  };
  const WIND = { // Typ, Tonumfang-Bezug, Grundwerte
    trumpet: { type: 0, bell: 1.0, lipQ: 14, lipK: 2.0 }, trombone: { type: 0, bell: 0.75, lipQ: 12, lipK: 2.0 }, horn: { type: 0, bell: 0.5, lipQ: 12, lipK: 2.0 },
    clarinet: { type: 1 }, sax: { type: 2 }, flute: { type: 3 }
  };

  // ---------- Stimmen ----------
  class Unit {
    constructor() {
      this.a = new Float32Array(LEN); this.b = new Float32Array(LEN);
      this.apx = new Float64Array(MAXAP); this.apy = new Float64Array(MAXAP);
      this.clear();
    }
    clear() {
      this.a.fill(0); this.b.fill(0); this.apx.fill(0); this.apy.fill(0);
      this.wa = 0; this.wb = 0;
      this.L = 10; this.Lt = 10; this.La = 5; this.Lb = 5; this.Lat = 5; this.Lbt = 5;
      this.g = 0.99; this.gT = 0.99; this.ca = 0.1; this.caT = 0.1; this.lp = 0; this.lp2 = 0;
      this.M = 0; this.cd = 0; this.exG = 1; this.outG = 1; this.pl = 1; this.pr = 1;
      this.det = 0; this.beta = 0.12; this.onset = 0; this.vph = 0; this.vrate = 0; this.env = 0; this.velS = 1;
      this.dx = 0; this.dy = 0; this.z1 = 0; this.z2 = 0; this.b0 = 0; this.a1 = 0; this.a2 = 0; this.x1 = 0; this.x2 = 0;
      this.bc = 0; this.f = 440; this.rs = (grnd() * 4294967295) | 1;
      this.Ltot = 10; this.T60 = 1; this.hiR = 0.3; this.Bc = 0; this.dcR = 0.995;
    }
  }
  class Voice {
    constructor() {
      this.u = []; for (let i = 0; i < MAXU; i++) this.u.push(new Unit());
      this.hist = new Float32Array(LEN); this.ohist = new Float32Array(LEN);
      this.mw = new Float64Array(MAXM); this.mr = new Float64Array(MAXM); this.mc = new Float64Array(MAXM); this.ms = new Float64Array(MAXM);
      this.mre = new Float64Array(MAXM); this.mim = new Float64Array(MAXM); this.mg = new Float64Array(MAXM);
      this.state = 0; this.key = null; this.id = 0;
      this.reset();
    }
    reset() {
      this.state = 0; this.key = null; this.fam = 0; this.model = ''; this.art = 0; this.midi = 60; this.vel = 0.8;
      this.start = 0; this.offAt = -1; this.relAt = -1; this.fade = 1; this.fadeStep = 0; this.peak = 0; this.quiet = 0; this.age = 0;
      this.nu = 1; this.amp = 1; this.pl = 1; this.pr = 1; this.bodyS = 1; this.dryS = 1; this.glk = 1;
      this.exOn = false; this.exN = 0; this.exLen = 1; this.exAmp = 0; this.exNz = 0; this.exA = 0; this.exLp = 0; this.exTail = 0;
      this.combD = 2; this.combG = 0; this.hw = 0; this.ow = 0; this.puD = 0; this.puD2 = 0; this.pu = 0;
      this.hOn = false; this.yh = 0; this.vh = 0; this.ys = 0; this.hK = 0; this.hp = 2.5; this.hR = 0; this.hDr = 1; this.hn = 0; this.hMax = 0; this.hNorm = 1; this.thump = 0; this.thLp = 0;
      this.retrig = 0; this.retrigN = 0; this.trph = 0; this.trrate = 0;
      this.vibDel = 0; this.vibRamp = 0; this.vibA = 0; this.vibBase = 0;
      this.benv = 0; this.bT = 0; this.bAtk = 0.01; this.bRel = 0.01; this.contact = 1; this.cT = 1; this.acc = 0; this.accK = 0;
      this.vmax = 0.1; this.slope = 3; this.bnoise = 0; this.mute = 0; this.mlp = 0; this.mlpL = 0; this.mlpA = 0;
      this.wtype = 0; this.wenv = 0; this.wT = 0; this.wAtk = 0.01; this.wRel = 0.01; this.wOS = 0; this.wOSk = 0; this.tng = 0; this.tngK = 0;
      this.nzLp = 0; this.flut = 0; this.radLp = 0; this.radA = 0; this.mq1 = 0; this.mq2 = 0; this.mb0 = 0; this.mb1 = 0; this.mb2 = 0; this.ma1 = 0; this.ma2 = 0; this.mx1 = 0; this.mx2 = 0; this.my1 = 0; this.my2 = 0; this.muteOn = 0;
      this.nm = 0; this.pn = 0; this.plen = 1; this.pamp = 0; this.pq = 1.5; this.drop = 0; this.dropE = 0; this.dropK = 0; this.cnt = 0;
      this.nAmp = 0; this.nEnv = 0; this.nDec = 0; this.nHp = 0; this.nLp = 0; this.nLp2 = 0; this.nHpA = 0; this.nLpA = 0; this.snare = 0; this.rattle = 0; this.coup = 0; this.cEnv = 0;
      this.reso = 0; this.rre = 0; this.rim = 0; this.rc = 0; this.rs2 = 0; this.rg = 0; this.kitPiece = -1; this.choke = 0;
      this.rs = (grnd() * 4294967295) | 1; this.ensN = 1;
      this.jetU = 0.9; this.rollK = 0.8; this.pamp0 = 0; this.cents = 0; this.dynV = 1; this.dynW = 1; this.cntD = 0; this.vph = 0;
    }
  }

  class PMProcessor extends AudioWorkletProcessor {
    constructor(options) {
      super();
      const o = (options && options.processorOptions) || {};
      this.P = {};
      this.model = 'piano';
      this.ex = { pressure: 0.5, vibrato: -1, bright: 0.5, position: 0.5 };
      this.busL = new Float32Array(BLOCK); this.busR = new Float32Array(BLOCK);
      this.bodL = new Float32Array(BLOCK); this.bodR = new Float32Array(BLOCK);
      this.voices = []; this.maxV = 10; this.vid = 0;
      // Glättung
      this.sm = new Float64Array(24); this.tg = new Float64Array(24); this.smInit = false;
      // Korpus (Stereo)
      this.bN = 0; this.bc = new Float64Array(MAXB * 2); this.bs = new Float64Array(MAXB * 2); this.bg = new Float64Array(MAXB * 2);
      this.bre = new Float64Array(MAXB * 2); this.bim = new Float64Array(MAXB * 2); this.hasBody = false;
      // Mitschwingen
      this.sym = []; for (let i = 0; i < NSYM; i++) this.sym.push(new Float32Array(LEN));
      this.symL = new Float64Array(NSYM); this.symG = new Float64Array(NSYM); this.symLp = new Float64Array(NSYM); this.symA = 0.3; this.symN = 0; this.symW = 0; this.symC = 0;
      // FDN
      this.fd = []; for (let i = 0; i < 8; i++) this.fd.push(new Float32Array(FLEN));
      this.fl = new Int32Array(8); this.fg = new Float64Array(8); this.fs = new Float64Array(8); this.fw = 0; this.fdc = 0.3; this.fSize = -1;
      this.fv = new Float64Array(8);
      // Mikrofon-/Post-Filter-Zustände
      this.mz = new Float64Array(16);
      this.pq = new Float64Array(10); this.puOn = false;
      this.q = []; this.qh = 0; this.seq = 0;
      this.alive = true; this.idle = 0; this.blocks = 0; this.dirty = false; this.dirtyBow = false; this.dirtyWind = false;
      if (o.params && typeof o.params === 'object') this.setParams(o.params, true);
      if (o.model && MODELS[o.model] !== undefined) this.model = o.model;
      if (isNum(o.maxVoices)) this.P.voices = o.maxVoices;
      this.derive();
      if (Array.isArray(o.events)) for (let i = 0; i < o.events.length; i++) this.onMsg(o.events[i]);
      this.port.onmessage = (e) => this.onMsg(e.data);
    }
    // ---------- Parameter ----------
    pv(id, d) { const v = this.P[id]; return v === undefined || v === null || (typeof v === 'number' && !isNum(v)) ? d : v; }
    setParams(p, quiet) {
      for (const k in p) { const v = p[k]; if (typeof v === 'number' ? isNum(v) : typeof v === 'string') this.P[k] = v; }
      if (!quiet) this.derive();
    }
    growPool(n) { while (this.voices.length < n) { const v = new Voice(); this.voices.push(v); } }
    derive() {
      const P = this, m = this.model, fam = MODELS[m];
      this.maxV = clamp(M_.round(this.pv('voices', 10)), 1, 32);
      this.growPool(this.maxV + 6);
      const ex = this.ex, tg = this.tg;
      const exP = clamp(isNum(ex.pressure) ? ex.pressure : 0.5, 0, 1) - 0.5;
      tg[0] = clamp(this.pv('bow.force', 0.5) + exP * 0.8, 0, 1);
      tg[1] = clamp(this.pv('bow.speed', 0.5) + exP * 0.8, 0, 1);
      tg[2] = clamp(this.pv('bow.pos', 0.11) * M_.pow(2, ((isNum(ex.position) ? ex.position : 0.5) - 0.5) * 1.5), 0.03, 0.35);
      tg[3] = clamp(this.pv('wind.pressure', 0.6) + exP * 0.9, 0, 1);
      tg[4] = clamp(this.pv('wind.emb', 0.5), 0, 1);
      tg[5] = clamp(this.pv('wind.noise', 0.25), 0, 1);
      tg[6] = clamp(isNum(ex.vibrato) && ex.vibrato >= 0 ? ex.vibrato : this.pv('vib.depth', 0.4), 0, 1);
      tg[7] = clamp(this.pv('vib.rate', 5.5), 2, 10);
      tg[8] = clamp(isNum(ex.bright) ? ex.bright : 0.5, 0, 1);
      const dist = clamp(this.pv('mic.dist', 0.3), 0, 1);
      tg[9] = 1.25 / (0.6 + 2.2 * dist);                                  // Direktanteil
      tg[10] = clamp(this.pv('room.mix', 0.25), 0, 1) * (0.35 + 1.3 * dist); // Raumanteil
      const fcAir = 19000 * (1 - 0.72 * dist);
      tg[11] = M_.exp(-TAU * M_.min(fcAir, SR * 0.45) / SR);
      tg[12] = M_.pow(1 - dist, 4) * 1.2;                                // Nahbesprechung
      tg[13] = (clamp(this.pv('mic.pos', 0.5), 0, 1) - 0.5) * 1.6;        // Achse: dunkel..hell
      const pan = clamp(this.pv('st.pan', 0), -1, 1), pa = (pan + 1) * PI / 4;
      tg[14] = M_.cos(pa) * M_.SQRT2; tg[15] = M_.sin(pa) * M_.SQRT2;
      tg[16] = clamp(this.pv('st.width', 0.6), 0, 1);
      tg[17] = M_.pow(10, clamp(this.pv('out.level', 0), -60, 24) / 20) * (MGAIN[m] || 1);
      tg[18] = clamp(this.pv('bow.noise', 0.3), 0, 1);
      tg[19] = clamp(isNum(ex.position) ? ex.position : 0.5, 0, 1);
      tg[20] = clamp(this.pv('body.mix', 0.7), 0, 1);
      tg[21] = clamp(this.pv('sym.amount', 0.3), 0, 1);
      if (!this.smInit) { this.sm.set(tg); this.smInit = true; }
      // Korpus
      this.setupBody(m, fam);
      this.setupSym(m, fam);
      this.setupRoom();
      // E-Gitarre/-Bass: Pickup-Resonanz (LCR-Tiefpass)
      this.puOn = m === 'guitar_electric' || m === 'bass_electric';
      if (this.puOn) {
        const tone = clamp(this.pv('pu.tone', 0.5), 0, 1);
        const f = (m === 'bass_electric' ? 1800 : 2600) + 3200 * tone, Q = 0.9 + 2.2 * tone;
        const w = TAU * M_.min(f, SR * 0.45) / SR, al = M_.sin(w) / (2 * Q), cw = M_.cos(w), a0 = 1 + al;
        this.pq[0] = (1 - cw) / 2 / a0; this.pq[1] = (1 - cw) / a0; this.pq[2] = (1 - cw) / 2 / a0; this.pq[3] = -2 * cw / a0; this.pq[4] = (1 - al) / a0;
      }
      this.dirty = true;
    }
    setupBody(m, fam) {
      const tab = BODY[m];
      this.hasBody = !!tab && !(m === 'guitar_electric' || m === 'bass_electric');
      if (!this.hasBody) { this.bN = 0; return; }
      const wood = WOOD[this.pv('body.wood', 'fichte')] || WOOD.fichte;
      const size = clamp(this.pv('body.size', 0.5), 0, 1), res = clamp(this.pv('body.res', 0.5), 0, 1);
      const fk = 1.3 - 0.6 * size, qk = (0.4 + 1.2 * res) * wood.q;
      // Tabelle + generierte dichtere Hochmoden
      let n = 0; let rs = 12345;
      const rnd = () => { rs = (rs * 1103515245 + 12345) & 0x7fffffff; return rs / 0x7fffffff; };
      const put = (f, Q, a) => {
        if (n >= MAXB || f > SR * 0.45) return;
        for (let s = 0; s < 2; s++) {
          const ff = f * (s ? 1 + 0.012 * (rnd() - 0.3) : 1), aa = a * (s ? 0.8 + 0.4 * rnd() : 1);
          const r = M_.exp(-PI * ff / (Q * SR)), w = TAU * ff / SR, j = n * 2 + s;
          this.bc[j] = r * M_.cos(w); this.bs[j] = r * M_.sin(w); this.bg[j] = 2 * (1 - r) * aa;
        }
        n++;
      };
      let lastF = 0, lastA = 0.3;
      for (const e of tab) { const hiK = e[0] > 1000 ? wood.hi : 1; put(e[0] * fk, e[1] * qk, e[2] * hiK); lastF = e[0] * fk; lastA = e[2]; }
      let f = lastF;
      while (n < MAXB && f < 7000) { f *= 1.12 + 0.12 * rnd(); lastA *= 0.9; put(f, (26 + 14 * rnd()) * qk, M_.max(0.05, lastA * wood.hi)); }
      if (this.bN !== n) { this.bre.fill(0); this.bim.fill(0); }
      this.bN = n;
    }
    setupSym(m, fam) {
      const list = SYMS[m];
      if (!list) { this.symN = 0; return; }
      const n = M_.min(NSYM, list.length);
      if (n !== this.symN) for (let i = 0; i < NSYM; i++) { this.sym[i].fill(0); this.symLp[i] = 0; }
      this.symN = n;
      const tune = clamp(this.pv('tune.fine', 0), -100, 100);
      for (let i = 0; i < n; i++) {
        const f = mtof(list[i] + tune / 100);
        const T60 = m === 'piano' ? 6 : 2.5;
        this.symG[i] = M_.pow(10, -3 / (T60 * f));
        this.symL[i] = clamp(SR / f - 0.5, 2, LEN - 8);   // Tiefpass a=0.3 → ~0.43 Abtastwerte
      }
    }
    setupRoom() {
      const size = clamp(this.pv('room.size', 0.4), 0, 1), damp = clamp(this.pv('room.damp', 0.5), 0, 1);
      const base = [29.7, 37.1, 41.1, 43.7, 47.9, 53.3, 59.9, 67.3];
      const k = 0.3 + size * 1.05;
      const T60 = 0.25 + size * 2.3;
      for (let i = 0; i < 8; i++) {
        const L = clamp(M_.round(base[i] * k * SR / 1000), 16, FLEN - 4);
        if (M_.abs(size - this.fSize) > 0.01) this.fl[i] = L;
        this.fg[i] = M_.min(0.999, M_.pow(10, -3 * this.fl[i] / (T60 * SR)));
      }
      if (M_.abs(size - this.fSize) > 0.01) this.fSize = size;
      this.fdc = 0.1 + 0.75 * damp * M_.min(1, 44100 / SR * 1.0);
    }
    // ---------- Nachrichten ----------
    onMsg(d) {
      if (!d) return;
      if (Array.isArray(d)) { for (let i = 0; i < d.length; i++) this.onMsg(d[i]); return; }
      switch (d.t) {
        case 'model': if (MODELS[d.id] !== undefined && d.id !== this.model) { this.model = d.id; this.derive(); } break;
        case 'params': if (d.p) this.setParams(d.p); break;
        case 'dispose': this.alive = false; break;
        case 'on': case 'off': case 'expr': case 'alloff': this.enqueue(d); break;
      }
      if (this.qh > 64) { this.q.splice(0, this.qh); this.qh = 0; }
    }
    enqueue(d) {
      const tm = +d.time;
      const f = isNum(tm) && tm > 0 ? M_.round(tm * SR) : -1;
      const ev = { f: f, s: this.seq++, d: d };
      const q = this.q;
      let i = q.length;
      while (i > this.qh && (q[i - 1].f > f || (q[i - 1].f === f && q[i - 1].s > ev.s))) i--;
      q.splice(i, 0, ev);
    }
    exec(d, frame) {
      switch (d.t) {
        case 'on': this.noteOn(d, frame); break;
        case 'off': this.noteOff(d.key, frame); break;
        case 'expr': {
          const e = d.e || {};
          for (const k of ['pressure', 'vibrato', 'bright', 'position']) if (isNum(e[k])) this.ex[k] = clamp(e[k], 0, 1);
          this.derive(); break;
        }
        case 'alloff': for (const v of this.voices) if (v.state === 1 || v.state === 2) this.kill(v, 0.04); break;
      }
    }
    // ---------- Stimmenverwaltung ----------
    kill(v, sec) { v.state = 3; v.fadeStep = 1 / M_.max(1, sec * SR); }
    alloc(frame) {
      let active = 0, free = null;
      for (const v of this.voices) { if (v.state === 1 || v.state === 2) active++; else if (v.state === 0 && !free) free = v; }
      if (active >= this.maxV) {
        // Klau: zuerst losgelassene (älteste), sonst leiseste/älteste gehaltene
        let best = null, bs = Infinity;
        for (const v of this.voices) {
          if (v.state !== 1 && v.state !== 2) continue;
          const ageS = (frame - v.start) / SR;
          const sc = (v.state === 2 ? 0 : 10) + v.peak * 4 - M_.min(ageS, 30) * 0.05;
          if (sc < bs) { bs = sc; best = v; }
        }
        if (best) this.kill(best, 0.006);
      }
      if (!free) {
        let best = null, bf = Infinity;
        for (const v of this.voices) if (v.state === 3 && v.fade < bf) { bf = v.fade; best = v; }
        if (!best) best = this.voices[0];
        free = best;
      }
      free.reset();
      free.id = ++this.vid;
      return free;
    }
    findLegato(fam, frame) {
      let best = null, bt = -Infinity;
      for (const v of this.voices) {
        if (v.fam !== fam || v.model !== this.model) continue;
        if (v.state === 1 || (v.state === 2 && frame - v.relAt < 0.12 * SR)) { if (v.start > bt) { bt = v.start; best = v; } }
      }
      return best;
    }
    noteOff(key, frame) {
      for (const v of this.voices) if (v.state === 1 && v.key === key) this.release(v, frame);
    }
    release(v, frame) {
      v.state = 2; v.relAt = frame;
      switch (v.fam) {
        case F_PLUCK: this.relPluck(v); break;
        case F_BOW: // Bogen setzt ab; gegriffene Saite klingt kurz nach (Finger/Bogenhaare dämpfen)
          v.bT = 0;
          for (let i = 0; i < v.nu; i++) { const u = v.u[i]; u.gT = M_.min(u.gT, M_.pow(10, -3 / (M_.min(u.T60, 0.7) * u.f))); }
          break;
        case F_WIND: v.wT = 0; break;
        case F_PERC: this.relPerc(v); break;
      }
    }
    // ---------- Note an ----------
    noteOn(d, frame) {
      let midi = +d.midi; if (!isNum(midi)) return;
      let vel = +d.vel; if (!isNum(vel)) vel = 0.8; if (vel > 1.0001) vel /= 127; vel = clamp(vel, 0, 1);
      if (vel <= 0) { this.noteOff(d.key, frame); return; }
      const model = this.model, fam = MODELS[model];
      let art = ART[d.art] || 0;
      const fr = frame < 0 ? 0 : frame;
      // Legato / Slide ohne Neuanschlag
      if ((art === ART.legato || art === ART.slide) && fam !== F_PERC && model !== 'piano' && model !== 'harp') {
        const lv = this.findLegato(fam, fr);
        if (lv) { this.legatoTo(lv, d, midi, vel, art, fr); this.autoOff(d, fr, art); return; }
      }
      // Wiederanschlag derselben Taste: alte Stimme kurz ausblenden (keine Verdopplung)
      for (const v of this.voices) if ((v.state === 1) && v.key === d.key) this.kill(v, 0.01);
      const v = this.alloc(fr);
      v.state = 1; v.key = d.key; v.fam = fam; v.model = model; v.art = art; v.midi = midi; v.vel = vel; v.start = fr;
      const hum = clamp(this.pv('hum.amount', 0.3), 0, 1);
      const cents = clamp(this.pv('tune.fine', 0), -100, 100) + gauss() * hum * 1.5;
      v.cents = cents;
      if (fam === F_PLUCK || (fam === F_BOW && art === ART.pizz)) this.startPluck(v, midi, vel, art, hum, cents);
      else if (fam === F_BOW) this.startBow(v, midi, vel, art, hum, cents);
      else if (fam === F_WIND) this.startWind(v, midi, vel, art, hum, cents);
      else this.startPerc(v, midi, vel, art, hum, cents);
      v.amp = model === "kit" ? 1 : tiltAmp(model, midi);
      this.autoOff(d, fr, art);
    }
    autoOff(d, fr, art) {
      let len = +d.len; if (!isNum(len) || len <= 0) len = 0;
      if (art === ART.stacc) len = len > 0 ? M_.min(len, 0.11) : 0.11;
      if (len > 0) this.enqueue({ t: 'off', key: d.key, time: (fr + len * SR) / SR });
    }
    legatoTo(v, d, midi, vel, art, fr) {
      const oldMidi = v.midi;
      v.key = d.key; v.midi = midi; v.state = 1; v.relAt = -1; v.start = fr;
      const glide = art === ART.slide ? clamp(this.pv('tech.slide', 120), 5, 2000) / 1000 : (v.fam === F_PLUCK ? 0.004 : 0.03);
      v.glk = 1 - M_.exp(-1 / (glide * 0.33 * SR));
      const cents = v.cents || 0;
      if (v.fam === F_PLUCK) {
        this.pluckPitch(v, midi, cents, false);
        if (art === ART.legato) { this.pluckExcite(v, vel * 0.35, 0); } // Hammer-on
        this.dirtyPluckLoss(v, false);
      } else if (v.fam === F_BOW) {
        this.bowPitch(v, midi, cents); v.bT = 1; v.cT = 1; v.vel = 0.5 * (v.vel + vel);
        this.bowDyn(v);
      } else if (v.fam === F_WIND) {
        this.windPitch(v, midi, cents); v.wT = 1; v.vel = vel; this.windDyn(v);
      }
      void oldMidi;
    }

    // ================= ZUPFEN / ANSCHLAGEN =================
    startPluck(v, midi, vel, art, hum, cents) {
      const m = v.model, C = PL[m] || PL.guitar_nylon;
      v.fam = F_PLUCK;
      const isPiano = m === 'piano';
      let nu = C.units;
      if (isPiano) {
        nu = midi < 28 ? 1 : midi < 40 ? 2 : 3;
        if (this.pv('pno.unacorda', 0) >= 0.5 && nu > 1) nu--;
      }
      v.nu = nu;
      for (let i = 0; i < nu; i++) v.u[i].clear();
      v.hist.fill(0); v.ohist.fill(0); v.hw = 0; v.ow = 0;
      v.mute = art === ART.mute ? clamp(this.pv('tech.mute', 0.6), 0, 1) : 0;
      if (art === ART.accent) vel = M_.min(1, vel * 1.2 + 0.1);
      v.vel = vel;
      // Verstimmung der Saiten (Chor / Polarisationen)
      const det = clamp(this.pv('str.detune', 0.3), 0, 1);
      for (let i = 0; i < nu; i++) {
        const u = v.u[i];
        if (isPiano) u.det = (nu === 1 ? 0 : (i - (nu - 1) / 2) * det * 2.2) + gauss() * 0.25 * hum;
        else u.det = i === 0 ? 0 : (0.15 + det * 1.2) * (1 + 0.3 * gauss() * hum);
        u.outG = isPiano ? 1 / M_.sqrt(nu) : (i === 0 ? 1 : 0.85);
      }
      this.pluckPitch(v, midi, cents, true);
      this.dirtyPluckLoss(v, true);
      // Pan: Klavier nach Tonhöhe
      const w = clamp(this.pv('st.width', 0.6), 0, 1);
      let pan = isPiano ? clamp((midi - 64) / 44, -1, 1) * 0.6 * w : gauss() * 0.04;
      const pa = (clamp(pan, -1, 1) + 1) * PI / 4; v.pl = M_.cos(pa) * M_.SQRT2; v.pr = M_.sin(pa) * M_.SQRT2;
      v.bodyS = C.body ? 1 : 0; v.dryS = C.dry;
      // Pickup
      v.pu = 0;
      if (m === 'guitar_electric' || m === 'bass_electric') {
        const pp = clamp(this.pv('pu.pos', 0.12), 0.02, 0.45);
        v.pu = this.pv('pu.type', 'single') === 'humbucker' ? 2 : 1;
        const P = SR / v.u[0].f;
        v.puD = clamp(pp * P, 1, LEN - 4); v.puD2 = clamp((pp + 0.035) * P, 1, LEN - 4);
      }
      if (art === ART.trem) { v.retrig = 1; v.retrigN = M_.round(SR / clamp(this.pv('tech.trem', 11), 2, 30)); v.cnt = v.retrigN; }
      if (isPiano) this.startHammer(v, midi, vel, hum);
      else this.pluckExcite(v, vel, hum);
    }
    pluckPitch(v, midi, cents, immediate) {
      const m = v.model, C = PL[m] || PL.guitar_nylon;
      const mat = MAT[this.pv('str.material', m === 'piano' ? 'stahl' : 'nylon')] || MAT.nylon;
      const stiff = clamp(this.pv('str.stiff', 0.5), 0, 1);
      const isPiano = m === 'piano';
      for (let i = 0; i < v.nu; i++) {
        const u = v.u[i];
        const f = mtof(midi + (cents + u.det) / 100);
        u.f = f;
        // Inharmonizität
        let B = C.B * M_.pow(2, (midi - C.m0) / 12 * (isPiano ? 0.85 : 0.6)) * mat.B * M_.pow(4, (stiff - 0.5) * 2);
        if (v.art === ART.harm) B *= 0.2;
        u.Bc = B;
        u.M = 0;
        u.Lt = clamp(SR / f, 3, LEN - 8);
      }
      if (immediate) for (let i = 0; i < v.nu; i++) v.u[i].L = v.u[i].Lt;
    }
    // Verlustfilter + Dispersion entwerfen, Leitungslänge so, dass die Grundfrequenz exakt stimmt
    designString(v, u, T60, hiR) {
      const f = u.f, P = SR / f, w0 = TAU * f / SR;
      const g = M_.min(0.99995, M_.pow(10, -3 / (T60 * f)));
      let fh = M_.max(3000, f * 2.2); fh = M_.min(fh, SR * 0.42);
      let a = 0;
      if (fh > f * 1.3) {
        const wh = TAU * fh / SR;
        const T60h = M_.max(0.005, T60 * hiR);
        const rho = M_.pow(10, -3 / f * (1 / T60h - 1 / T60));
        a = onePoleForMag(rho, wh);
      }
      const tlp = pdOnePole(a, w0);
      // Dispersion: M identische Allpässe, Koeffizient per Bisektion für Teilton n
      let M = 0, cd = 0;
      const B = u.Bc || 0;
      const Mmax = (PL[v.model] && PL[v.model].M) || 0;
      if (B > 1e-7 && Mmax > 0) {
        M = Mmax;
        const avail = P - tlp - 4;
        if (avail > M * 1.05) {
          let n = M_.max(3, M_.min(24, M_.round(2500 / f)));
          while (n > 2 && n * f * M_.sqrt(1 + B * n * n) > SR * 0.4) n--;
          const fn = n * f * M_.sqrt((1 + B * n * n) / (1 + B)), wn = TAU * fn / SR;
          const t = avail / M; const cmin = M_.max(-0.97, (1 - t) / (1 + t));
          const Fc = (c) => P - tlp - M * pdAllpass(c, w0) + pdOnePole(a, wn) + M * pdAllpass(c, wn) - n * SR / fn;
          let lo = cmin, hi = 0;
          if (Fc(hi) > 0 && Fc(lo) < 0) {
            for (let it = 0; it < 30; it++) { const mid = 0.5 * (lo + hi); if (Fc(mid) > 0) hi = mid; else lo = mid; }
            cd = 0.5 * (lo + hi);
          } else if (Fc(lo) >= 0) cd = lo; else { M = 0; }
        } else M = 0;
      }
      const L = P - tlp - (M ? M * pdAllpass(cd, w0) : 0);
      return { g, a, M, cd, L: clamp(L, 2.2, LEN - 8) };
    }
    dirtyPluckLoss(v, init) {
      const m = v.model, C = PL[m] || PL.guitar_nylon;
      const mat = MAT[this.pv('str.material', m === 'piano' ? 'stahl' : 'nylon')] || MAT.nylon;
      const damp = clamp(this.pv('str.damp', 0.35), 0, 1);
      const bright = clamp(this.pv('str.bright', 0.5), 0, 1) + (this.sm[8] - 0.5) * 0.6;
      const tk = clamp((v.midi - C.m0) / (C.m1 - C.m0), -0.3, 1.3);
      let T60 = C.T[0] * M_.pow(C.T[1] / C.T[0], tk) * mat.t * M_.pow(2.6, (0.35 - damp) * 2.2);
      let hiR = C.hi * M_.pow(2.2, (bright - 0.5) * 2) * (mat.hi / 0.4);
      if (v.mute > 0) { T60 = M_.min(T60, 0.09 + (1 - v.mute) * 0.6); hiR *= 0.25; }
      if (v.art === ART.harm) { hiR = M_.min(0.95, hiR * 2.2); }
      if (v.fam === F_PLUCK && MODELS[m] === F_BOW) { T60 *= 0.8; } // Pizzicato: Darmsaite, Fingerkuppe
      hiR = clamp(hiR, 0.02, 0.95);
      for (let i = 0; i < v.nu; i++) {
        const u = v.u[i];
        const k = i === 0 ? 1 : (m === 'piano' ? 1 + 0.08 * (i - 1) : 0.65);   // 2. Polarisation klingt schneller ab
        const D = this.designString(v, u, T60 * k, hiR);
        u.gT = D.g; u.caT = D.a; u.M = D.M; u.cd = D.cd; u.Lt = D.L;
        if (init) { u.g = D.g; u.ca = D.a; u.L = D.L; }
        u.T60 = T60 * k; u.hiR = hiR;
      }
    }
    relPluck(v) {
      const m = v.model, C = PL[m] || PL.guitar_nylon;
      let relT = C.rel;
      if (m === 'piano') {
        const ped = clamp(this.pv('pno.pedal', 0), 0, 1);
        if (v.midi > 88) return;  // keine Dämpfer im Diskant
        relT = 0.25 * M_.pow(2, -(v.midi - 40) / 30) + 0.05;
        if (ped > 0.02) relT = relT + (v.u[0].T60 - relT) * M_.pow(ped, 0.7);
      }
      for (let i = 0; i < v.nu; i++) {
        const u = v.u[i];
        const T = M_.min(u.T60, relT);
        u.gT = M_.min(0.99995, M_.pow(10, -3 / (T * u.f)));
        // Dämpfer/Finger: zusätzlich dunkler (Phasenänderung vernachlässigbar)
        if (T < u.T60 * 0.9) u.caT = M_.min(0.9, u.caT + 0.25);
      }
      v.retrig = 0;
    }
    pluckExcite(v, vel, hum) {
      const m = v.model;
      let type = this.pv('exc.type', 'finger');
      if (MODELS[m] === F_BOW) type = 'finger';
      const hard = clamp(this.pv('exc.hard', 0.5) + gauss() * 0.05 * hum, 0, 1);
      let ms = type === 'plektrum' ? 0.25 + 0.6 * (1 - hard) : type === 'nagel' ? 0.4 + 0.6 * (1 - hard) : 1.2 + 2.6 * (1 - hard);
      if (v.art === ART.harm) ms *= 1.6;
      if (v.mute > 0) ms *= 1.5;
      ms *= 1.15 - 0.3 * vel;
      const P = SR / v.u[0].f;
      v.exLen = clamp(M_.round(ms * 0.001 * SR), 2, M_.max(2, M_.floor(P * 0.9)));
      v.exN = 0; v.exOn = true; v.exTail = 0;
      v.exAmp = 0.5 * M_.pow(0.08 + 0.92 * vel, 1.3);
      const nz = clamp(this.pv('exc.noise', 0.3), 0, 1) * ((MAT[this.pv('str.material', 'nylon')] || MAT.nylon).nz);
      v.exNz = nz * (type === 'plektrum' ? 0.5 : type === 'nagel' ? 0.35 : 0.12);
      let fc = (type === 'plektrum' ? 3500 : type === 'nagel' ? 2800 : 1200) + 9000 * hard * vel;
      if (v.mute > 0) fc *= 0.4;
      if (v.art === ART.harm) fc *= 0.5;
      fc *= M_.pow(2, (this.sm[8] - 0.5) * 1.5);
      v.exA = M_.exp(-TAU * M_.min(fc, SR * 0.45) / SR);
      // Anschlagposition → Kammfilter
      const exP = this.sm[19];
      let pos = clamp(this.pv('exc.pos', 0.18) * M_.pow(2, (exP - 0.5) * 1.2) * (1 + gauss() * 0.04 * hum), 0.02, 0.5);
      if (MODELS[m] === F_BOW) pos = 0.22;
      v.combD = clamp(pos * P, 1, LEN - 4); v.combG = 0.97;
      // Polarisationswinkel
      const th = 0.45 + 0.35 * grnd() * (0.4 + hum);
      if (v.nu >= 2) { v.u[0].exG = M_.cos(th); v.u[1].exG = M_.sin(th); }
      else v.u[0].exG = 1;
    }
    startHammer(v, midi, vel, hum) {
      const hard = clamp(this.pv('exc.hard', 0.5) + gauss() * 0.04 * hum, 0, 1);
      const mass = clamp(this.pv('pno.hammer', 0.5), 0, 1);
      const una = this.pv('pno.unacorda', 0) >= 0.5;
      // Kontaktzeit (Referenz bei voller Velocity) – Bass lang, Diskant kurz
      const Tc = 0.0032 * M_.pow(2, -(midi - 21) / 36) * (0.75 + 0.5 * mass) * (1.35 - 0.7 * hard) * (una ? 1.25 : 1);
      const Tn = M_.max(6, Tc * SR);
      const p = 2.2 + 1.1 * clamp((midi - 21) / 87, 0, 1);  // Filz-Exponent
      const v0ref = 3 / Tn;                                 // → Kompression ~1 bei vel 1
      v.hp = p; v.hK = (p + 1) * v0ref * v0ref / 2;
      v.hR = 0.55 * v0ref / v.hK;                            // Nachgiebigkeit der Saite
      v.vh = v0ref * (0.06 + 0.94 * M_.pow(vel, 1.25)); v.yh = 0; v.ys = 0; v.hn = 0; v.hOn = true;
      const P = SR / v.u[0].f;
      const exP = this.sm[19];
      const pos = clamp(this.pv('exc.pos', 0.12) * M_.pow(2, (exP - 0.5) * 1.0) * (1 + gauss() * 0.03 * hum), 0.03, 0.4);
      v.hDr = clamp(M_.round(2 * pos * P), 1, LEN - 4);
      v.hMax = M_.round(Tn * 8 + v.hDr * 3 + 64);
      v.hNorm = 1.3 / v0ref;
      v.combD = clamp(pos * P, 1, LEN - 4); v.combG = 0.9;
      v.thump = clamp(this.pv('exc.noise', 0.3), 0, 1) * 0.5;
      for (let i = 0; i < v.nu; i++) v.u[i].exG = 1;
      v.exOn = false;
    }
    renderPluck(v, s, e) {
      const nu = v.nu, U = v.u, hist = v.hist, oh = v.ohist;
      const busL = this.busL, busR = this.busR, bodL = this.bodL, bodR = this.bodR;
      const bodyS = v.bodyS * (0.4 + 1.2 * this.sm[20]), dryS = v.dryS;
      const glk = v.glk;
      let peak = v.peak;
      for (let i = s; i < e; i++) {
        // --- Anregung ---
        let ex = 0;
        if (v.hOn) {
          const c = v.yh - v.ys;
          const F = c > 0 ? v.hK * M_.pow(c, v.hp) : 0;
          const fr = F * v.hR;
          oh[v.ow] = fr;
          const refl = -0.92 * oh[(v.ow - v.hDr) & MASK];
          v.ow = (v.ow + 1) & MASK;
          v.ys += fr + refl;
          v.vh -= F; v.yh += v.vh;
          ex = fr * v.hNorm;
          if (++v.hn > v.hMax || (v.hn > 16 && F === 0 && v.vh < 0 && c < 0)) v.hOn = false;
          // Tastengeräusch/Resonanzbodenstoß
          v.thLp += (F * v.hNorm * v.hR * 3 - v.thLp) * 0.05;
        } else if (v.exOn) {
          if (v.exN < v.exLen) {
            const t = v.exN / v.exLen;
            const sh = M_.sin(PI * t);
            let r = v.rs; r ^= r << 13; r ^= r >>> 17; r ^= r << 5; v.rs = r;
            ex = v.exAmp * (sh * sh + v.exNz * (r * 4.656612873e-10) * (1 - t));
          } else if (++v.exTail > 64) v.exOn = false;
          v.exN++;
          v.exLp = ex + v.exA * (v.exLp - ex);
          ex = v.exLp;
        }
        if (v.retrig && --v.cnt <= 0) { v.cnt = v.retrigN; this.pluckExcite(v, v.vel * (0.75 + 0.25 * grnd()), 0.3); }
        hist[v.hw] = ex;
        const exc = ex - v.combG * linr(hist, v.hw, v.combD);
        v.hw = (v.hw + 1) & MASK;
        // --- Saiten ---
        let sum = 0;
        for (let k = 0; k < nu; k++) {
          const u = U[k];
          if (u.L !== u.Lt) { u.L += (u.Lt - u.L) * glk; if (M_.abs(u.L - u.Lt) < 1e-6) u.L = u.Lt; }
          const x = lag3(u.a, u.wa, u.L);
          u.g += (u.gT - u.g) * 0.003; u.ca += (u.caT - u.ca) * 0.003;
          let y = u.lp = u.g * (1 - u.ca) * x + u.ca * u.lp;
          const M = u.M;
          if (M) {
            const cd = u.cd, ax = u.apx, ay = u.apy;
            for (let j = 0; j < M; j++) { const o = cd * (y - ay[j]) + ax[j]; ax[j] = y; ay[j] = o; y = o; }
          }
          y += exc * u.exG;
          u.a[u.wa] = y; u.wa = (u.wa + 1) & MASK;
          sum += y * u.outG;
        }
        let out = sum;
        if (v.pu) {
          oh[v.ow] = sum;
          out = sum - linr(oh, v.ow, v.puD);
          if (v.pu === 2) out = 0.5 * (out + sum - linr(oh, v.ow, v.puD2));
          v.ow = (v.ow + 1) & MASK;
        }
        if (v.state === 3) { v.fade -= v.fadeStep; if (v.fade <= 0) { v.fade = 0; } }
        out *= v.fade * v.amp;
        const ao = out < 0 ? -out : out; if (ao > peak) peak = ao;
        const d = out * dryS, b = out * bodyS + v.thLp * v.thump;
        busL[i] += d * v.pl; busR[i] += d * v.pr;
        bodL[i] += b * v.pl; bodR[i] += b * v.pr;
      }
      v.peak = peak;
    }

    // ================= GESTRICHEN =================
    startBow(v, midi, vel, art, hum, cents) {
      const m = v.model;
      v.fam = F_BOW;
      const ens = m === 'strings_ens';
      const np = ens ? clamp(M_.round(this.pv('ens.players', 4)), 1, MAXU) : 1;
      v.nu = np; v.ensN = np;
      const det = ens ? clamp(this.pv('ens.detune', 0.4), 0, 1) * 9 : 0;
      const dtime = ens ? clamp(this.pv('ens.time', 30), 0, 200) / 1000 : 0;
      const width = ens ? clamp(this.pv('ens.width', 0.8), 0, 1) : 0;
      const vr = clamp(this.pv('vib.rate', 5.5), 2, 10);
      for (let i = 0; i < np; i++) {
        const u = v.u[i]; u.clear();
        u.det = ens ? (np === 1 ? 0 : gauss() * det * 0.6 + (i - (np - 1) / 2) / M_.max(1, np - 1) * det) : 0;
        u.onset = ens ? M_.round(grnd() * dtime * SR) : 0;
        u.vrate = TAU * vr * (1 + (ens ? 0.12 : 0.03) * gauss()) / SR;
        u.vph = grnd() * TAU;
        u.velS = ens ? 0.8 + 0.4 * grnd() : 1;
        u.beta = (ens ? 0.85 + 0.3 * grnd() : 1 + 0.05 * gauss() * hum);
        const pan = ens ? (np === 1 ? 0 : ((i / (np - 1)) * 2 - 1) * width * 0.9 + gauss() * 0.05) : 0;
        const pa = (clamp(pan, -1, 1) + 1) * PI / 4; u.pl = M_.cos(pa) * M_.SQRT2; u.pr = M_.sin(pa) * M_.SQRT2;
        u.outG = 1 / M_.sqrt(np);
        u.env = 0;
      }
      v.pl = 1; v.pr = 1;
      v.mute = art === ART.mute ? 1 : 0;
      v.bodyS = 1; v.dryS = (PL[m] || PL.violin).dry;
      v.cents = cents;
      this.bowPitch(v, midi, cents);
      for (let i = 0; i < np; i++) { const u = v.u[i]; u.La = u.Lat; u.Lb = u.Lbt; u.g = u.gT; u.ca = u.caT; }
      // Hüllkurve
      const atk = clamp(this.pv('bow.attack', 80), 3, 3000) / 1000 * (art === ART.stacc ? 0.3 : art === ART.accent ? 0.5 : 1);
      const rel = clamp(this.pv('bow.release', 200), 10, 5000) / 1000 * (art === ART.stacc ? 0.4 : 1);
      v.bAtk = 1 - M_.exp(-1 / (atk * 0.33 * SR)); v.bRel = 1 - M_.exp(-1 / (rel * 0.33 * SR));
      v.bT = 1; v.benv = 0; v.contact = 1; v.cT = 1;
      v.acc = art === ART.accent ? 0.7 : art === ART.stacc ? 0.3 : 0; v.accK = M_.exp(-1 / (0.12 * SR));
      // Vibrato mit verzögertem Einsatz
      v.vibDel = M_.round(clamp(this.pv('vib.delay', 350), 0, 5000) / 1000 * SR);
      v.vibRamp = 1 / (0.35 * SR); v.vibA = 0;
      v.vibBase = (BW[m] || BW.violin).vib;
      // Tremolo
      v.trrate = art === ART.trem ? TAU * clamp(this.pv('tech.trem', 11), 2, 30) / SR : 0; v.trph = 0;
      v.mlpA = M_.exp(-TAU * 1300 / SR); v.mlp = 0; v.mlpL = 0;
      this.bowDyn(v);
    }
    bowDyn(v) {
      v.dynV = (0.3 + 0.7 * v.vel);
    }
    bowPitch(v, midi, cents) {
      const m = v.model, C = BW[m] || BW.violin;
      const mat = MAT[this.pv('str.material', 'darm')] || MAT.darm;
      const damp = clamp(this.pv('str.damp', 0.35), 0, 1);
      const bright = clamp(this.pv('str.bright', 0.5), 0, 1);
      const tk = clamp((midi - C.m0) / (C.m1 - C.m0), -0.3, 1.3);
      const T60 = C.T[0] * M_.pow(C.T[1] / C.T[0], tk) * mat.t * M_.pow(2.2, (0.35 - damp) * 2);
      let hiR = clamp(C.hi * M_.pow(2, (bright - 0.5) * 2) * (mat.hi / 0.3), 0.04, 0.9);
      if (v.art === ART.harm) hiR = M_.min(0.95, hiR * 2);
      const fix = tuneFix(m, midi);
      for (let i = 0; i < v.nu; i++) {
        const u = v.u[i];
        const f = mtof(midi + (cents + u.det + fix) / 100);
        u.f = f;
        const P = SR / f, w0 = TAU * f / SR;
        const g = M_.min(0.9999, M_.pow(10, -3 / (T60 * f)));
        let fh = M_.min(M_.max(3000, f * 2.2), SR * 0.42), a = 0;
        if (fh > f * 1.3) { const rho = M_.pow(10, -3 / f * (1 / M_.max(0.005, T60 * hiR) - 1 / T60)); a = onePoleForMag(rho, TAU * fh / SR); }
        u.gT = g; u.caT = a; u.T60 = T60;
        u.Ltot = clamp(P - pdOnePole(a, w0), 5, LEN - 8);
        u.Lt = u.Ltot;
        this.bowSplit(v, u);
      }
    }
    bowSplit(v, u) {
      let beta = this.sm[2] * u.beta;
      if (v.art === ART.harm) beta *= 0.55;
      const L = u.Ltot;
      beta = clamp(beta, 2.3 / L, 0.45);
      u.Lbt = L * beta; u.Lat = L - u.Lbt;
    }
    renderBow(v, s, e) {
      const nu = v.nu, U = v.u;
      const busL = this.busL, busR = this.busR, bodL = this.bodL, bodR = this.bodR;
      const sm = this.sm;
      const force = clamp(sm[0] * (0.75 + 0.35 * v.vel), 0, 1.1);
      const slope = clamp(5.2 - 4 * force, 1.1, 5.2);
      const vmaxBase = (0.05 + 0.22 * sm[1]) * v.dynV;
      const bn = sm[18] * 0.6;
      const vibD = sm[6] * v.vibBase / 1200 * M_.LN2;   // ~ Anteil der Periode
      const bodyS = v.bodyS * (0.4 + 1.2 * sm[20]), dryS = v.dryS;
      const glk = v.glk;
      // Bogenposition live
      if (this.dirtyBow) for (let k = 0; k < nu; k++) this.bowSplit(v, U[k]);
      let peak = v.peak;
      for (let i = s; i < e; i++) {
        v.benv += (v.bT - v.benv) * (v.bT > v.benv ? v.bAtk : v.bRel);
        if (v.state === 2 && v.benv < 0.02) v.cT = 0;
        v.contact += (v.cT - v.contact) * 0.002;
        v.acc *= v.accK;
        let tr = 1;
        if (v.trrate) { v.trph += v.trrate; if (v.trph > TAU) v.trph -= TAU; const sn = M_.sin(v.trph); tr = sn * (1.5 - 0.5 * sn * sn) * 1.15; }
        if (v.vibDel > 0) v.vibDel--; else if (v.vibA < 1) v.vibA = M_.min(1, v.vibA + v.vibRamp);
        const vmax = vmaxBase * (1 + v.acc) * tr;
        let out = 0, oL = 0, oR = 0;
        for (let k = 0; k < nu; k++) {
          const u = U[k];
          if (u.onset > 0) { u.onset--; continue; }
          u.env += (v.benv - u.env) * 0.02;
          if (u.Lat !== u.La) { u.La += (u.Lat - u.La) * glk; u.Lb += (u.Lbt - u.Lb) * glk; }
          u.vph += u.vrate; if (u.vph > TAU) u.vph -= TAU;
          const vm = 1 - vibD * v.vibA * M_.sin(u.vph);
          let r = u.rs; r ^= r << 13; r ^= r >>> 17; r ^= r << 5; u.rs = r;
          const nz = r * 4.656612873e-10;
          u.lp2 += (nz - u.lp2) * 0.25;
          const vb = vmax * u.env * u.velS * (1 + bn * u.lp2);
          const bOut = lag3(u.b, u.wb, u.Lb * vm);
          const nOut = lag3(u.a, u.wa, u.La * vm);
          u.g += (u.gT - u.g) * 0.003; u.ca += (u.caT - u.ca) * 0.003;
          u.lp = u.g * (1 - u.ca) * bOut + u.ca * u.lp;
          const br = -u.lp, nr = -nOut;
          const dv = vb - (br + nr);
          let t = dv * slope; t = (t < 0 ? -t : t) + 0.75; t *= t; t = 1 / (t * t); if (t > 1) t = 1;
          const nv = dv * t * v.contact;
          u.a[u.wa] = br + nv; u.wa = (u.wa + 1) & MASK;
          u.b[u.wb] = nr + nv; u.wb = (u.wb + 1) & MASK;
          const o = bOut * u.outG;
          oL += o * u.pl; oR += o * u.pr; out += o;
        }
        if (v.state === 3) { v.fade -= v.fadeStep; if (v.fade < 0) v.fade = 0; }
        const fd = v.fade * 2.5 * v.amp;
        oL *= fd; oR *= fd;
        if (v.mute) { // Dämpfer (con sordino): Stegmasse → Tiefpass, leiser
          v.mlp += (oL - v.mlp) * (1 - v.mlpA); v.mlpL += (oR - v.mlpL) * (1 - v.mlpA);
          oL = v.mlp * 0.7; oR = v.mlpL * 0.7;
        }
        const ao = M_.abs(oL) + M_.abs(oR); if (ao * 0.5 > peak) peak = ao * 0.5;
        busL[i] += oL * dryS; busR[i] += oR * dryS;
        bodL[i] += oL * bodyS; bodR[i] += oR * bodyS;
      }
      v.peak = peak;
    }

    // ================= GEBLASEN =================
    startWind(v, midi, vel, art, hum, cents) {
      const m = v.model, W = WIND[m] || WIND.trumpet;
      v.fam = F_WIND; v.wtype = W.type; v.nu = 1;
      const u = v.u[0]; u.clear();
      v.cents = cents;
      if (art === ART.accent) vel = M_.min(1, vel * 1.15 + 0.1);
      v.vel = vel;
      this.windPitch(v, midi, cents);
      u.L = u.Lt; u.La = u.Lat; u.Lb = u.Lbt;
      const atk = clamp(this.pv('wind.attack', 40), 2, 2000) / 1000 * (art === ART.stacc ? 0.5 : art === ART.legato ? 1.5 : 1);
      const rel = clamp(this.pv('wind.release', 90), 5, 3000) / 1000 * (art === ART.stacc ? 0.5 : 1);
      v.wAtk = 1 - M_.exp(-1 / (atk * 0.33 * SR)); v.wRel = 1 - M_.exp(-1 / (rel * 0.33 * SR));
      v.wenv = 0; v.wT = 1;
      const tongue = art === ART.legato ? 0 : clamp(this.pv('wind.tongue', 0.5), 0, 1) * (art === ART.accent ? 1.6 : art === ART.stacc ? 1.3 : 1);
      v.wOS = 0.35 * tongue; v.wOSk = M_.exp(-1 / (0.07 * SR));
      v.tng = 0.5 * tongue; v.tngK = M_.exp(-1 / (0.012 * SR));
      v.vibDel = M_.round(clamp(this.pv('vib.delay', 350), 0, 5000) / 1000 * SR);
      v.vibRamp = 1 / (0.4 * SR); v.vibA = 0;
      v.vph = grnd() * TAU; u.vrate = TAU * clamp(this.pv('vib.rate', 5.5), 2, 10) / SR;
      v.flut = art === ART.trem ? TAU * clamp(this.pv('tech.trem', 11), 2, 30) * 2 / SR : 0; v.trph = 0;
      v.pl = 1; v.pr = 1; v.bodyS = 0; v.dryS = 1;
      // Dämpfer (Blech)
      v.muteOn = 0;
      if (art === ART.mute && W.type === 0) this.setBrassMute(v);
      this.windDyn(v);
    }
    windDyn(v) { v.dynW = 0.55 + 0.45 * v.vel; }
    setBrassMute(v) {
      const t = this.pv('brass.mute', 'straight');
      let f = 1800, Q = 1.6, g = 1;
      if (t === 'cup') { f = 900; Q = 1.2; g = 1.2; } else if (t === 'harmon') { f = 1500; Q = 4; g = 1.1; }
      const w = TAU * M_.min(f, SR * 0.45) / SR, al = M_.sin(w) / (2 * Q), a0 = 1 + al;
      v.mb0 = al / a0 * g * 2; v.mb1 = 0; v.mb2 = -al / a0 * g * 2; v.ma1 = -2 * M_.cos(w) / a0; v.ma2 = (1 - al) / a0;
      v.mx1 = v.mx2 = v.my1 = v.my2 = 0; v.muteOn = 1;
    }
    windPitch(v, midi, cents) {
      const m = v.model, W = WIND[m] || WIND.trumpet, u = v.u[0];
      const f = mtof(midi + (cents + tuneFix(m, midi)) / 100);
      u.f = f;
      const P = SR / f, w0 = TAU * f / SR;
      const loss = clamp(this.pv('bore.loss', 0.4), 0, 1), bell = clamp(this.pv('bore.bell', 0.5), 0, 1);
      if (W.type === 0) {
        // Blech: Bohrung 2 Perioden, Lippe auf f, Schalltrichter-Tiefpass in der Reflexion
        const fb = (900 + 2600 * bell) * W.bell * (f > 500 ? f / 500 : 1);
        u.bc = M_.exp(-TAU * M_.min(fb, SR * 0.4) / SR);
        u.dcR = 1 - 2 * PI * 25 / SR;
        u.g = 0.85 + 0.12 * (1 - loss) * 0.5;
        u.Lt = clamp(2 * P - pdOnePole(u.bc, w0) - pdDC(u.dcR, w0), 4, LEN - 8);
        this.lipTune(v);
      } else if (W.type === 1) {
        // Klarinette: zylindrisch, Rückwurf invertiert, Periode = 2 Umläufe
        const fb = (1400 + 3500 * bell) * (1 - 0.3 * loss);
        u.bc = M_.exp(-TAU * M_.min(M_.max(fb, f * 3), SR * 0.4) / SR);
        u.g = 0.97 - 0.06 * loss;
        u.Lt = clamp(P / 2 - pdOnePole(u.bc, w0), 3, LEN - 8);
      } else if (W.type === 2) {
        // Saxophon: konisch (zwei Leitungen um das Blatt)
        const fb = (1600 + 3800 * bell) * (1 - 0.3 * loss);
        u.bc = M_.exp(-TAU * M_.min(M_.max(fb, f * 3), SR * 0.4) / SR);
        u.g = 0.97 - 0.06 * loss;
        const L = clamp(P - pdOnePole(u.bc, w0), 6, LEN - 8);
        u.Ltot = L; const pos = 0.38;
        u.Lat = L * (1 - pos); u.Lbt = L * pos; u.Lt = L;
      } else {
        // Flöte: Bohrung + Jet-Verzögerung
        const fb = (2200 + 4000 * bell) * (1 - 0.3 * loss);
        u.bc = M_.exp(-TAU * M_.min(M_.max(fb, f * 3), SR * 0.4) / SR);
        u.dcR = 1 - 2 * PI * 30 / SR;
        u.g = 0.98 - 0.08 * loss;
        u.Lt = clamp(P - pdOnePole(u.bc, w0) - pdDC(u.dcR, w0), 4, LEN - 8);
        u.Ltot = P;
      }
    }
    lipTune(v) {
      const u = v.u[0], W = WIND[v.model] || WIND.trumpet;
      const emb = this.sm[4];
      const press = this.sm[3];
      const fl = u.f * M_.pow(2, (emb - 0.5) * 0.08 + M_.max(0, press - 0.85) * 0.25);   // Lippenspannung, Überblas-Tendenz
      // Lippe als Masse-Feder-Resonator: Nachgiebigkeit (DC-Verstärkung) kdc, Güte Q
      const w = TAU * M_.min(fl, SR * 0.45) / SR, r = M_.exp(-PI * (fl / W.lipQ) / SR);
      u.a1 = -2 * r * M_.cos(w); u.a2 = r * r; u.b0 = W.lipK * (1 + u.a1 + u.a2);
    }
    renderWind(v, s, e) {
      const u = v.u[0], busL = this.busL, busR = this.busR, sm = this.sm;
      const type = v.wtype;
      const press = sm[3], emb = sm[4], noiseA = sm[5] * (type === 3 ? 0.5 : 0.25);
      const vibD = sm[6] * (type === 3 ? 18 : type === 0 ? 12 : 10) / 1200 * M_.LN2;
      const bright = sm[8];
      const glk = v.glk;
      if (type === 0 && this.dirtyWind) this.lipTune(v);
      // Druckskalierung je Typ (Schwellwert … Sättigung)
      let pMax;
      if (type === 0) pMax = (0.35 + 0.75 * press) * v.dynW;
      else if (type === 1) pMax = (0.36 + 0.5 * press) * (0.8 + 0.2 * v.dynW);
      else if (type === 2) pMax = (0.36 + 0.5 * press) * (0.8 + 0.2 * v.dynW);
      else pMax = (0.55 + 0.6 * press) * (0.75 + 0.25 * v.dynW);
      // Blatt-/Jet-Kennlinie
      const rOff = 0.7 + (emb - 0.5) * 0.12, rSl = -0.3 - (emb - 0.5) * 0.1;
      const jetR = 0.5 * M_.pow(2, (emb - 0.5) * 0.4);
      const radK = 0.35 + 0.65 * bright;
      let peak = v.peak;
      for (let i = s; i < e; i++) {
        v.wenv += (v.wT - v.wenv) * (v.wT > v.wenv ? v.wAtk : v.wRel);
        v.wOS *= v.wOSk; v.tng *= v.tngK;
        if (v.vibDel > 0) v.vibDel--; else if (v.vibA < 1) v.vibA = M_.min(1, v.vibA + v.vibRamp);
        v.vph += u.vrate; if (v.vph > TAU) v.vph -= TAU;
        const vs = M_.sin(v.vph) * v.vibA;
        let r = u.rs; r ^= r << 13; r ^= r >>> 17; r ^= r << 5; u.rs = r;
        const nz = r * 4.656612873e-10;
        v.nzLp += (nz - v.nzLp) * 0.35;
        let fl = 1;
        if (v.flut) { v.trph += v.flut; if (v.trph > TAU) v.trph -= TAU; fl = 0.75 + 0.25 * M_.sin(v.trph) + 0.1 * v.nzLp; }
        const env = v.wenv * (1 + v.wOS) * fl;
        let breath = pMax * env * (1 + vs * 0.03 + noiseA * v.nzLp) + v.tng * v.nzLp * pMax;
        if (u.L !== u.Lt) u.L += (u.Lt - u.L) * glk;
        const vm = 1 - vibD * vs;
        let out;
        if (type === 0) {
          // Blech: Lippenventil (massebehafteter Resonator) + Bohrung + Trichter
          const bo = lag3(u.a, u.wa, u.L * vm);
          u.lp = (1 - u.bc) * bo + u.bc * u.lp;           // reflektierter (tiefer) Anteil
          const bore = u.g * u.lp;
          const mouth = 0.3 * breath;
          const dp = mouth - bore;
          const ly = u.b0 * dp - u.a1 * u.z1 - u.a2 * u.z2;
          u.z2 = u.z1; u.z1 = ly;
          let x = ly * ly; if (x > 1) x = 1;
          let y = x * mouth + (1 - x) * bore;
          const dcy = y - u.dx + u.dcR * u.dy; u.dx = y; u.dy = dcy;
          u.a[u.wa] = dcy; u.wa = (u.wa + 1) & MASK;
          out = (bo - u.lp) * radK + bo * (1 - radK) * 0.3;   // Abstrahlung (Hochpass-Anteil des Trichters)
          out *= 2.2;
        } else if (type === 1) {
          // Klarinette: Blattkennlinie
          const bo = lag3(u.a, u.wa, u.L * vm);
          u.lp = (1 - u.bc) * bo + u.bc * u.lp;
          const refl = -u.g * u.lp;
          const pd = refl - breath;
          let rr = rOff + rSl * pd; if (rr > 1) rr = 1; else if (rr < -1) rr = -1;
          const y = breath + pd * rr;
          u.a[u.wa] = y; u.wa = (u.wa + 1) & MASK;
          out = (bo - u.lp) * radK + bo * (1 - radK) * 0.5;
          out *= 1.4;
        } else if (type === 2) {
          // Saxophon (konisch): Blatt zwischen zwei Leitungen
          if (u.La !== u.Lat) { u.La += (u.Lat - u.La) * glk; u.Lb += (u.Lbt - u.Lb) * glk; }
          const d0 = lag3(u.a, u.wa, u.La * vm), d1 = lag3(u.b, u.wb, u.Lb * vm);
          u.lp = (1 - u.bc) * d0 + u.bc * u.lp;
          const temp = -u.g * u.lp;
          const o = temp - d1;
          const pd = breath - o;
          let rr = 0.7 + (emb - 0.5) * 0.12 + 0.3 * pd; if (rr > 1) rr = 1; else if (rr < -1) rr = -1;
          u.b[u.wb] = temp; u.wb = (u.wb + 1) & MASK;
          u.a[u.wa] = breath - pd * rr - temp; u.wa = (u.wa + 1) & MASK;
          out = o * 0.9 + (d0 - u.lp) * radK * 0.6;
        } else {
          // Flöte: Jet mit Laufzeit + Sigmoid-Ablenkung, Bohrung
          // offen-offenes Rohr (Umlauf ohne Vorzeichenwechsel), Jet mit Laufzeit ≈ P/2 und fallender Sigmoid-Kennlinie
          const bo = lag3(u.a, u.wa, u.L * vm);
          u.lp = (1 - u.bc) * bo + u.bc * u.lp;
          let temp = u.g * u.lp;
          const dcy = temp - u.dx + u.dcR * u.dy; u.dx = temp; u.dy = dcy; temp = dcy;
          const uj = M_.sqrt(breath > 0 ? breath : 0);
          // Strahl-Laufzeit ~ 1/Strahlgeschwindigkeit: schneller Strahl → kürzer → Überblas-Tendenz bei hohem Druck
          v.jetU += (uj - v.jetU) * 0.002;
          const Lj = clamp(jetR * u.Ltot * M_.sqrt(0.95 / M_.max(0.3, v.jetU * v.jetU)), 0.3 * u.Ltot, 0.8 * u.Ltot);
          const eta = temp + noiseA * 0.4 * v.nzLp * uj;
          u.b[u.wb] = eta; u.wb = (u.wb + 1) & MASK;
          const jd = lag3(u.b, u.wb, Lj + 1);   // +1: gerade geschriebener Wert hat Alter 0
          const q = uj * (ftanh(-3.2 * jd + 0.25) - 0.24491866);   // Sigmoid (Strahlablenkung an der Schneide), ohne Gleichanteil
          u.a[u.wa] = q + 0.6 * temp + breath * noiseA * 0.12 * v.nzLp; u.wa = (u.wa + 1) & MASK;
          out = (bo - u.lp) * radK * 0.8 + bo * 0.5;
          out *= 0.55;
        }
        if (v.muteOn) {
          const y = v.mb0 * out + v.mb1 * v.mx1 + v.mb2 * v.mx2 - v.ma1 * v.my1 - v.ma2 * v.my2;
          v.mx2 = v.mx1; v.mx1 = out; v.my2 = v.my1; v.my1 = y; out = y * 0.8;
        }
        if (v.state === 3) { v.fade -= v.fadeStep; if (v.fade < 0) v.fade = 0; }
        out *= v.fade * v.amp;
        const ao = out < 0 ? -out : out; if (ao > peak) peak = ao;
        busL[i] += out; busR[i] += out;
      }
      v.peak = peak;
    }

    // ================= SCHLAGWERK =================
    addMode(v, f, T60, g) {
      if (v.nm >= MAXM || f <= 0 || f > SR * 0.46 || !(g === g)) return;
      const k = v.nm++;
      const w = TAU * f / SR, r = M_.exp(-6.907755 / (M_.max(0.005, T60) * SR));
      v.mw[k] = w; v.mr[k] = r; v.mc[k] = r * M_.cos(w); v.ms[k] = r * M_.sin(w); v.mre[k] = 0; v.mim[k] = 0; v.mg[k] = g;
    }
    startPerc(v, midi, vel, art, hum, cents) {
      const m = v.model;
      v.fam = F_PERC; v.nu = 0; v.nm = 0; v.pl = 1; v.pr = 1; v.bodyS = 0; v.dryS = 1;
      if (art === ART.accent) vel = M_.min(1, vel * 1.2 + 0.1);
      v.vel = vel;
      const hard = clamp(this.pv('perc.hard', 0.5) + gauss() * 0.05 * hum, 0, 1);
      const pos0 = clamp(this.pv('perc.pos', 0.5) * M_.pow(2, (this.sm[19] - 0.5)) + gauss() * 0.03 * hum, 0, 1);
      const dec = M_.pow(3, (clamp(this.pv('perc.decay', 0.5), 0, 1) - 0.5) * 2);
      const mat = this.pv('perc.material', m === 'marimba' ? 'holz' : m === 'tubular' ? 'messing' : 'stahl');
      const ftune = M_.pow(2, cents / 1200);
      let f0 = mtof(midi) * ftune;
      // Kontaktdauer (Hertz-Kontakt ~ v^-0.2)
      let Tc = 0.001 * (0.4 + 3.2 * M_.pow(1 - hard, 1.5)) * M_.pow(0.2 + vel, -0.2) * clamp(M_.pow(f0 / 200, -0.5), 0.25, 1.6);
      v.pq = 1.5; v.drop = 0; v.dropE = 0; v.nAmp = 0; v.snare = 0; v.coup = 0; v.reso = 0; v.kitPiece = -1; v.cnt = 0;
      v.nHpA = 0; v.nLpA = 0;
      let amp = 0.3 * M_.pow(0.1 + 0.9 * vel, 1.4);
      if (m === 'timpani') {
        // luftbelastete Membran: (m,1)-Moden nahezu harmonisch, (0,n) stark gedämpft
        const r = 0.35 + 0.55 * pos0;
        const T11 = 3.2 * dec * M_.pow(2, -(midi - 45) / 24);
        for (let i = 0; i < TIMP.length; i++) {
          const t = TIMP[i];
          this.addMode(v, f0 * t.ratio, T11 * t.tf, membWeight(t.e, r) * (t.m === 0 ? 0.6 : 1));
        }
        v.drop = 0.008 * clamp(this.pv('perc.tension', 0.5), 0, 1) * vel * 2; v.dropK = M_.exp(-32 / (0.12 * SR));
        Tc *= 1.6; amp *= 1.1;
        v.nAmp = 0.015 * hard; v.nDec = M_.exp(-1 / (0.008 * SR)); this.noiseBand(v, 300, 3000);
      } else if (m === 'marimba') {
        // abgestimmter Balken 1:4:10 (+ Torsions-/höhere Moden), Resonatorrohr
        const wood = mat === 'synth' ? 1.8 : 1;
        const x = 0.5 - 0.46 * pos0;
        const R = [[1, 0], [3.99, 1], [9.85, 2], [15.8, 3], [23.0, 4]];
        const T1 = 1.6 * dec * wood * M_.pow(2, -(midi - 45) / 20);
        for (let i = 0; i < R.length; i++) {
          const fr = f0 * R[i][0];
          const wgt = beamShape(R[i][1], x) * (i === 0 ? 1 : 0.7 / (1 + i * 0.4));
          this.addMode(v, fr, T1 * M_.pow(R[i][0], -0.75), wgt);
        }
        this.addMode(v, f0 * 2.6, T1 * 0.2, 0.08 * (pos0 + 0.2)); this.addMode(v, f0 * 5.4, T1 * 0.1, 0.05 * (pos0 + 0.2));
        const reso = clamp(this.pv('perc.reso', 0.6), 0, 1);
        if (reso > 0.01) {
          v.reso = reso; const rf = f0 * 1.003, rr = M_.exp(-PI * rf / (38 * SR)), rw = TAU * rf / SR;
          v.rc = rr * M_.cos(rw); v.rs2 = rr * M_.sin(rw); v.rg = (1 - rr) * 3.5 * reso; v.rre = 0; v.rim = 0;
        }
        Tc *= 1.2;
      } else if (m === 'tubular') {
        // frei-freie Röhre: Schlagton ≈ halbe Frequenz der 4. Mode
        const R = [1, 2.756, 5.404, 8.933, 13.344, 18.637, 24.812, 31.87, 39.81];
        const base = 2 * f0 / 8.933;
        const metK = mat === 'stahl' ? 1.2 : mat === 'bronze' ? 1.1 : 1;
        const x = 0.02 + 0.2 * pos0;
        for (let i = 0; i < R.length; i++) {
          const T = 9 * dec * metK * M_.pow(R[i] / 8.933, -0.6) * M_.pow(2, -(midi - 60) / 24);
          this.addMode(v, base * R[i], T, beamShape(i, x) * (i < 3 ? 0.35 : 1) / (1 + i * 0.1));
        }
        Tc *= 0.9; amp *= 0.9;
      } else if (m === 'plate') {
        // frei gelagerte Rechteckplatte (Metallplatte) / Amboss
        const amb = mat === 'amboss';
        const nmax = amb ? 14 : 44;
        const x0 = 0.5 - 0.38 * pos0, y0 = 0.43 - 0.28 * pos0;
        const list = amb ? ANVIL : PLATE;
        const metK = mat === 'messing' ? 0.8 : mat === 'bronze' ? 1.1 : 1;
        for (let i = 0; i < M_.min(nmax, list.length); i++) {
          const e2 = list[i];
          const fr = f0 * (amb ? M_.pow(e2[0], 0.8) : e2[0]);
          const T = (amb ? 6 : 4) * dec * metK * M_.pow(e2[0], -0.45);
          const wgt = M_.sin(e2[1] * PI * x0) * M_.sin(e2[2] * PI * y0);
          this.addMode(v, fr, T, wgt * (amb ? 1.2 : 0.8));
        }
        Tc *= 0.7;
        v.coup = amb ? 0 : 0.2; v.nAmp = 0.01; v.nDec = M_.exp(-1 / (0.05 * SR)); this.noiseBand(v, 2500, 12000);
      } else {
        this.startKit(v, midi, vel, hard, pos0, dec, hum);
        Tc = v.plen / SR; amp = v.pamp;
      }
      // Kraftstoß: Fläche = Impuls (unabhängig von der Kontaktdauer), Form Halbsinus^1.5
      v.plen = M_.max(2, M_.round(Tc * SR)); v.pn = 0; v.pamp0 = amp; v.pamp = amp / (0.719 * v.plen);
      if (art === ART.trem) { v.retrig = 1; v.retrigN = M_.round(SR / clamp(this.pv('tech.trem', 11), 2, 30) * 0.5); v.cnt = v.retrigN; v.rollK = m === 'tubular' ? 0.3 : m === 'plate' ? 0.4 : m === 'timpani' ? 0.6 : 0.8; }
      if (art === ART.mute) { v.muteOn = 1; }
      v.dropE = 1; v.cntD = 0;
      if (v.drop > 0) this.percCoef(v, 1 + v.drop);
    }
    noiseBand(v, lo, hi) {
      v.nHpA = M_.exp(-TAU * M_.min(lo, SR * 0.45) / SR); v.nLpA = M_.exp(-TAU * M_.min(hi, SR * 0.45) / SR);
      v.nHp = 0; v.nLp = 0; v.nLp2 = 0; v.nEnv = 1;
    }
    startKit(v, midi, vel, hard, pos0, dec, hum) {
      let piece = M_.round(midi);
      if (piece > 5) { // GM-Zuordnung
        const g = piece;
        piece = (g === 35 || g === 36) ? 0 : (g === 37 || g === 38 || g === 40) ? 1 : (g === 42 || g === 44) ? 2 : g === 46 ? 3 : (g >= 41 && g <= 50) ? 4 : 5;
      }
      piece = clamp(piece, 0, 5);
      v.kitPiece = piece;
      const tune = M_.pow(2, clamp(this.pv('kit.tune', 0), -24, 24) / 12);
      const tens = clamp(this.pv('perc.tension', 0.5), 0, 1);
      const names = ['kit.kick', 'kit.snare', 'kit.hat', 'kit.hat', 'kit.tom', 'kit.perc'];
      const lvl = clamp(this.pv(names[piece], 0.8), 0, 1.5) * 1.25 * KITG[piece];
      let Tc = 0.0005, amp = 0.3 * M_.pow(0.1 + 0.9 * vel, 1.3) * lvl;
      const r = clamp(pos0 * 0.85, 0, 0.9);
      if (piece === 0 || piece === 1 || piece === 4) {
        const f0 = (piece === 0 ? 52 : piece === 1 ? 182 : 105) * tune * (0.85 + 0.3 * tens);
        const nm = piece === 0 ? 10 : piece === 1 ? 18 : 14;
        const T0 = (piece === 0 ? 0.42 : piece === 1 ? 0.45 : 0.9) * dec;
        for (let i = 0; i < nm; i++) {
          const e = MEMB[i];
          const T = T0 * M_.pow(e.ratio, piece === 0 ? -1.3 : -0.8) * (e.m === 0 && i > 0 ? 0.6 : 1);
          this.addMode(v, f0 * e.ratio * (1 + 0.004 * e.ratio * e.ratio), T, membWeight(e, piece === 0 ? r * 0.4 : r) * (piece === 0 && i === 0 ? 1.6 : 1));
        }
        v.drop = (piece === 0 ? 0.55 : piece === 1 ? 0.06 : 0.18) * (0.4 + tens) * vel; v.dropK = M_.exp(-32 / ((piece === 0 ? 0.045 : 0.08) * SR));
        if (piece === 0) {
          Tc = 0.001 * (0.6 + 1.6 * (1 - hard)); amp *= 1.3;
          v.nAmp = 0.06 * (0.3 + hard) * vel; v.nDec = M_.exp(-1 / (0.004 * SR)); this.noiseBand(v, 1500, 9000);
        } else if (piece === 1) {
          Tc = 0.0004 + 0.0008 * (1 - hard);
          v.snare = clamp(this.pv('perc.snare', 0.7), 0, 1); v.nAmp = 0.04 * vel; v.nDec = M_.exp(-1 / (0.006 * SR)); this.noiseBand(v, 1800, 9500);
          v.rattle = 0;
        } else {
          Tc = 0.0006 + 0.001 * (1 - hard);
          v.nAmp = 0.015 * vel; v.nDec = M_.exp(-1 / (0.004 * SR)); this.noiseBand(v, 800, 6000);
        }
      } else if (piece === 2 || piece === 3) {
        // Becken: dichte inharmonische Modenverteilung + gekoppeltes Hochband-Rauschen
        const open = piece === 3;
        // offene Hi-Hat wird von geschlossener abgestoppt
        if (!open) for (const o of this.voices) if (o !== v && (o.state === 1 || o.state === 2) && o.kitPiece === 3) this.chokeVoice(o);
        const N = 46, flo = 330 * tune, fhi = M_.min(16000, SR * 0.44);
        for (let i = 0; i < N; i++) {
          const fr = flo * M_.pow(fhi / flo, i / (N - 1)) * (1 + 0.06 * (CYM[i * 3] - 0.5));
          const T = (open ? 1.1 : 0.09) * dec * M_.pow(2000 / fr, open ? 0.35 : 0.15) * (0.7 + 0.6 * CYM[i * 3 + 1]);
          this.addMode(v, fr, T, (0.3 + 0.7 * i / N) * (CYM[i * 3 + 2] < 0.5 ? -1 : 1) * 0.5);
        }
        Tc = 0.0003 + 0.0004 * (1 - hard);
        v.nAmp = 0.05 * vel; v.nDec = M_.exp(-1 / ((open ? 0.5 : 0.04) * dec * SR)); this.noiseBand(v, 6500, 15000);
        v.coup = clamp(this.pv('perc.noise', 0.5), 0, 1) * 1.6; amp *= 0.7;
      } else {
        // Holzblock (Balkenmoden)
        const f0 = 820 * tune;
        const R = [1, 2.43, 3.71, 5.1, 6.9];
        for (let i = 0; i < R.length; i++) this.addMode(v, f0 * R[i], 0.12 * dec * M_.pow(R[i], -0.6), beamShape(i, 0.5 - 0.4 * pos0) / (1 + i * 0.3));
        Tc = 0.0004 + 0.0006 * (1 - hard); amp *= 0.8;
      }
      v.plen = M_.max(2, M_.round(Tc * SR)); v.pamp = amp;
    }
    chokeVoice(o) {
      const k = M_.exp(-6.907755 / (0.05 * SR));
      for (let i = 0; i < o.nm; i++) { if (o.mr[i] > k) { const s = k / o.mr[i]; o.mr[i] = k; o.mc[i] *= s; o.ms[i] *= s; } }
      o.nDec = M_.min(o.nDec, M_.exp(-1 / (0.02 * SR)));
      o.choke = 1;
    }
    relPerc(v) {
      // Schlagwerk klingt frei aus; bei "mute" Abdämpfen mit der Hand
      // Röhrenglocken/Platte: Dämpferpedal bzw. Handdämpfung beim Loslassen
      const damp = v.muteOn ? 0.12 : (v.model === 'tubular' || v.model === 'plate') ? 1.4 : 0;
      if (damp > 0) {
        const k = M_.exp(-6.907755 / (damp * SR));
        for (let i = 0; i < v.nm; i++) if (v.mr[i] > k) { const s = k / v.mr[i]; v.mr[i] = k; v.mc[i] *= s; v.ms[i] *= s; }
      }
      v.retrig = 0;
    }
    percCoef(v, mul) {
      for (let k = 0; k < v.nm; k++) { const w = v.mw[k] * mul, r = v.mr[k]; v.mc[k] = r * M_.cos(w); v.ms[k] = r * M_.sin(w); }
    }
    renderPerc(v, s, e) {
      const busL = this.busL, busR = this.busR;
      const nm = v.nm, mc = v.mc, ms = v.ms, mre = v.mre, mim = v.mim, mg = v.mg;
      let peak = v.peak;
      for (let i = s; i < e; i++) {
        // Anschlagkraft (Hertz-Kontakt, Halbsinus^1.5)
        let x = 0;
        if (v.pn < v.plen) { const sn = M_.sin(PI * v.pn / v.plen); x = v.pamp * sn * M_.sqrt(sn); v.pn++; }
        if (v.retrig && --v.cnt <= 0) { v.cnt = M_.round(v.retrigN * (0.85 + 0.3 * grnd())); v.pn = 0; v.pamp = v.pamp0 * v.rollK * (0.7 + 0.3 * grnd()) / (0.719 * v.plen); v.nEnv = M_.max(v.nEnv, 0.5); }
        // Tonhöhenabfall (Fellspannung ~ Amplitude)
        if (v.drop > 0 && ++v.cntD >= 32) { v.cntD = 0; v.dropE *= v.dropK; this.percCoef(v, 1 + v.drop * v.dropE); }
        let sum = 0, low = 0;
        for (let k = 0; k < nm; k++) {
          const re = mre[k], im = mim[k];
          const nre = mc[k] * re - ms[k] * im + mg[k] * x;
          const nim = ms[k] * re + mc[k] * im;
          mre[k] = nre; mim[k] = nim; sum += nim;
          if (k < 3) low += nim;
        }
        let out = sum;
        // Rauschanteile
        if (v.nAmp > 0 || v.snare > 0 || v.coup > 0) {
          let r = v.rs; r ^= r << 13; r ^= r >>> 17; r ^= r << 5; v.rs = r;
          const nz = r * 4.656612873e-10;
          v.nEnv *= v.nDec;
          let drive = v.nAmp * v.nEnv;
          if (v.snare > 0) { // Snare-Teppich: rasselt, solange das Resonanzfell weit genug auslenkt
            const al = low < 0 ? -low : low;
            v.rattle += ((al > 0.004 ? al - 0.004 : 0) * 6 - v.rattle) * 0.02;
            drive += v.rattle * v.snare;
          }
          if (v.coup > 0) { // nichtlineare Kopplung: Energie wandert ins Hochband
            const as = sum < 0 ? -sum : sum;
            v.cEnv += (as - v.cEnv) * 0.0015;
            drive += v.cEnv * v.coup;
          }
          const xn = nz * drive;
          v.nLp = xn + v.nLpA * (v.nLp - xn);
          v.nHp = v.nHpA * (v.nHp + v.nLp - v.nLp2); v.nLp2 = v.nLp;
          out += v.nHp;
        }
        if (v.reso > 0) { // Resonatorrohr, angeregt durch die Grundmode
          const re = v.rre, im = v.rim;
          v.rre = v.rc * re - v.rs2 * im + v.rg * mim[0]; v.rim = v.rs2 * re + v.rc * im;
          out += v.rim;
        }
        if (v.state === 3) { v.fade -= v.fadeStep; if (v.fade < 0) v.fade = 0; }
        out *= v.fade * v.amp;
        const ao = out < 0 ? -out : out; if (ao > peak) peak = ao;
        busL[i] += out; busR[i] += out;
      }
      v.peak = peak;
    }

    // ================= Block-Verarbeitung =================
    renderSeg(s, e) {
      if (e <= s) return;
      for (const v of this.voices) {
        if (v.state === 0) continue;
        switch (v.fam) {
          case F_PLUCK: this.renderPluck(v, s, e); break;
          case F_BOW: this.renderBow(v, s, e); break;
          case F_WIND: this.renderWind(v, s, e); break;
          default: this.renderPerc(v, s, e);
        }
      }
    }
    post(n) {
      const busL = this.busL, busR = this.busR, bodL = this.bodL, bodR = this.bodR, sm = this.sm, mz = this.mz;
      const nb = this.bN, bc = this.bc, bs = this.bs, bg = this.bg, bre = this.bre, bim = this.bim;
      const symOn = this.symN > 0 && sm[21] > 0.005;
      let symC = sm[21] * 0.012;
      if (this.model === 'piano') symC *= clamp(this.pv('pno.pedal', 0), 0, 1);
      const symOut = symC * 12;
      const dirG = sm[9], roomS = sm[10], air = sm[11], prox = sm[12], tilt = sm[13];
      const gL = sm[14] * sm[17], gR = sm[15] * sm[17], width = sm[16];
      const fl = this.fl, fg = this.fg, fd = this.fd, fdc = this.fdc, fs = this.fs, fv = this.fv;
      const proxA = M_.exp(-TAU * 160 / SR), tiltA = M_.exp(-TAU * 1500 / SR);
      const pq = this.pq, puOn = this.puOn;
      const bodyOut = 0.6;
      for (let i = 0; i < n; i++) {
        let xl = bodL[i], xr = bodR[i];
        // Mitschwingen: offene Saiten, gespeist vom Stegsignal
        if (symOn) {
          const w = this.symW; let so = 0; const inp = (xl + xr) * 0.5 * symC;
          for (let k = 0; k < this.symN; k++) {
            const buf = this.sym[k];
            const y = linr(buf, w, this.symL[k]);
            const lp = this.symLp[k] = 0.7 * y + 0.3 * this.symLp[k];
            buf[w] = lp * this.symG[k] + inp;
            so += y;
          }
          this.symW = (w + 1) & MASK;
          xl += so * symOut; xr += so * symOut;
        }
        let L = busL[i], R = busR[i];
        if (nb > 0) {
          let sl = 0, sr = 0;
          for (let k = 0; k < nb; k++) {
            let j = k * 2;
            let re = bre[j], im = bim[j];
            bre[j] = bc[j] * re - bs[j] * im + bg[j] * xl; bim[j] = bs[j] * re + bc[j] * im; sl += bim[j];
            j++; re = bre[j]; im = bim[j];
            bre[j] = bc[j] * re - bs[j] * im + bg[j] * xr; bim[j] = bs[j] * re + bc[j] * im; sr += bim[j];
          }
          L += (sl + xl * 0.08) * bodyOut; R += (sr + xr * 0.08) * bodyOut;
        } else { L += xl; R += xr; }
        if (puOn) { // Pickup-LCR-Resonanz
          const yl = pq[0] * L + pq[1] * mz[8] + pq[2] * mz[9] - pq[3] * mz[10] - pq[4] * mz[11];
          mz[9] = mz[8]; mz[8] = L; mz[11] = mz[10]; mz[10] = yl; L = yl;
          const yr = pq[0] * R + pq[1] * mz[12] + pq[2] * mz[13] - pq[3] * mz[14] - pq[4] * mz[15];
          mz[13] = mz[12]; mz[12] = R; mz[15] = mz[14]; mz[14] = yr; R = yr;
        }
        // Mikrofon: Nahbesprechung, Achse (Höhen), Luftdämpfung
        mz[0] = L + proxA * (mz[0] - L); mz[1] = R + proxA * (mz[1] - R);
        L += prox * mz[0]; R += prox * mz[1];
        mz[2] = L + tiltA * (mz[2] - L); mz[3] = R + tiltA * (mz[3] - R);
        L += tilt * (L - mz[2]); R += tilt * (R - mz[3]);
        mz[4] = L + air * (mz[4] - L); mz[5] = R + air * (mz[5] - R);
        L = mz[4]; R = mz[5];
        // Raum (8-fach FDN, Hadamard, Verluste < 1)
        const w = this.fw;
        for (let k = 0; k < 8; k++) { const y = fd[k][(w - fl[k]) & FMASK]; fs[k] = (1 - fdc) * y + fdc * fs[k]; }
        let a0 = fs[0] + fs[1], a1 = fs[0] - fs[1], a2 = fs[2] + fs[3], a3 = fs[2] - fs[3], a4 = fs[4] + fs[5], a5 = fs[4] - fs[5], a6 = fs[6] + fs[7], a7 = fs[6] - fs[7];
        let b0 = a0 + a2, b1 = a1 + a3, b2 = a0 - a2, b3 = a1 - a3, b4 = a4 + a6, b5 = a5 + a7, b6 = a4 - a6, b7 = a5 - a7;
        const hs = 0.35355339059327373;
        fv[0] = (b0 + b4) * hs; fv[1] = (b1 + b5) * hs; fv[2] = (b2 + b6) * hs; fv[3] = (b3 + b7) * hs;
        fv[4] = (b0 - b4) * hs; fv[5] = (b1 - b5) * hs; fv[6] = (b2 - b6) * hs; fv[7] = (b3 - b7) * hs;
        const inL = L * roomS, inR = R * roomS;
        for (let k = 0; k < 8; k++) fd[k][w] = fg[k] * fv[k] + ((k & 1) ? inR : inL) * (k & 2 ? -0.5 : 0.5);
        this.fw = (w + 1) & FMASK;
        const wl = (fs[0] - fs[2] + fs[4] - fs[6]) * 0.5, wr = (fs[1] - fs[3] + fs[5] - fs[7]) * 0.5;
        L = L * dirG + wl; R = R * dirG + wr;
        // Stereo-Breite + Platz
        const mid = (L + R) * 0.5, side = (L - R) * 0.5 * (0.2 + 1.3 * width);
        busL[i] = (mid + side) * gL; busR[i] = (mid - side) * gR;
      }
    }
    smooth() {
      const sm = this.sm, tg = this.tg;
      let ch = false;
      for (let i = 0; i < 22; i++) { const d = tg[i] - sm[i]; if (d !== 0) { if (M_.abs(d) < 1e-7) sm[i] = tg[i]; else sm[i] += d * SMK; ch = true; } }
      this.dirtyBow = ch; this.dirtyWind = ch;
    }
    process(inputs, outputs) {
      const out = outputs[0];
      if (!this.alive) return false;
      const oL = out && out[0], oR = out && out[1];
      const n = oL ? oL.length : BLOCK;
      const busL = this.busL, busR = this.busR, bodL = this.bodL, bodR = this.bodR;
      busL.fill(0); busR.fill(0); bodL.fill(0); bodR.fill(0);
      const cf = typeof currentFrame === 'number' ? currentFrame : M_.round(currentTime * SR);
      this.smooth();
      // Ereignisse sample-genau einsortiert abarbeiten
      let s = 0;
      const q = this.q;
      while (this.qh < q.length && q[this.qh].f < cf + n) {
        const ev = q[this.qh++];
        const off = ev.f < cf ? 0 : ev.f - cf;
        if (off > s) { this.renderSeg(s, off); s = off; }
        this.exec(ev.d, cf + off);
      }
      this.renderSeg(s, n);
      // Stimmen-Verwaltung: Ausklingen erkennen
      let act = 0;
      for (const v of this.voices) {
        if (v.state === 0) continue;
        act++;
        if (v.state === 3 && v.fade <= 0) { v.state = 0; continue; }
        const busy = v.hOn || v.exOn || (v.fam === F_PERC && v.pn < v.plen) || (v.fam === F_BOW && v.state === 1) || (v.fam === F_WIND && v.state === 1) || v.retrig;
        if (!busy && v.peak < 2e-5) { if (++v.quiet > 24) { v.state = 0; continue; } } else v.quiet = 0;
        v.peak = 0;
        v.age += n;
        if (v.age > SR * 180 && v.state !== 3) this.kill(v, 0.5);  // Sicherheitsgrenze
      }
      // Leerlauf: Raum/Korpus noch ausklingen lassen, dann Zustände nullen
      if (act === 0 && this.qh >= q.length) {
        if (++this.idle > M_.ceil(SR * 8 / BLOCK)) {
          if (this.idle === M_.ceil(SR * 8 / BLOCK) + 1) this.flush();
          if (oL) { oL.fill(0); if (oR) oR.fill(0); }
          return true;
        }
      } else this.idle = 0;
      this.post(n);
      // NaN/Inf-Schutz + weiche Begrenzung
      let bad = false;
      for (let i = 0; i < n; i++) {
        let l = busL[i], r = busR[i];
        if (!(l === l) || !(r === r) || l > 1e6 || l < -1e6 || r > 1e6 || r < -1e6) { bad = true; l = 0; r = 0; }
        const al = l < 0 ? -l : l, ar = r < 0 ? -r : r;
        if (al > 0.9) l = (l < 0 ? -1 : 1) * (0.9 + 0.1 * M_.tanh((al - 0.9) * 10));
        if (ar > 0.9) r = (r < 0 ? -1 : 1) * (0.9 + 0.1 * M_.tanh((ar - 0.9) * 10));
        busL[i] = l; busR[i] = r;
      }
      if (bad) { busL.fill(0); busR.fill(0); this.panic(); }
      if (oL) {
        if (oR) { oL.set(busL.subarray(0, n)); oR.set(busR.subarray(0, n)); }
        else for (let i = 0; i < n; i++) oL[i] = 0.5 * (busL[i] + busR[i]);
      }
      this.blocks++;
      return true;
    }
    flush() {
      this.bre.fill(0); this.bim.fill(0);
      for (let i = 0; i < NSYM; i++) { this.sym[i].fill(0); this.symLp[i] = 0; }
      for (let i = 0; i < 8; i++) this.fd[i].fill(0);
      this.fs.fill(0); this.mz.fill(0);
    }
    panic() {
      for (const v of this.voices) v.state = 0;
      this.flush();
    }
  }
  try { registerProcessor('ig-pm', PMProcessor); } catch (e) { /* bereits registriert */ }
})();
