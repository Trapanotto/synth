// Visualizer: Spektrum-Balken (log. Verteilung, Peak-Marker) + Wellenform auf Canvas.
(function (g) {
  g.IG = g.IG || {};
  var IG = g.IG;

  var BANDS = 48;
  var PEAK_DECAY = 0.006;   // pro Frame, normiert 0..1
  var SPLIT = 0.62;         // Anteil der Höhe für das Spektrum

  function cssColor(styles, name, fallback) {
    var v = styles.getPropertyValue(name).trim();
    return v || fallback;
  }

  IG.Visualizer = {
    create: function (canvas, analyserNode) {
      var ctx = canvas.getContext("2d");
      var freq = new Uint8Array(analyserNode.frequencyBinCount);
      var time = new Uint8Array(analyserNode.fftSize);
      var peaks = new Float32Array(BANDS);
      var cssW = 0, cssH = 0;
      var running = false;
      var raf = 0;

      // Log-verteilte Bandgrenzen (in FFT-Bins)
      var minBin = 1, maxBin = freq.length;
      var edges = [];
      for (var b = 0; b <= BANDS; b++) {
        edges.push(Math.max(minBin, Math.floor(minBin * Math.pow(maxBin / minBin, b / BANDS))));
      }

      function resize() {
        var dpr = window.devicePixelRatio || 1;
        cssW = canvas.clientWidth;
        cssH = canvas.clientHeight;
        var pw = Math.max(1, Math.round(cssW * dpr));
        var ph = Math.max(1, Math.round(cssH * dpr));
        if (canvas.width !== pw) canvas.width = pw;
        if (canvas.height !== ph) canvas.height = ph;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      }

      function drawGrid(colors) {
        var specH = cssH * SPLIT;
        ctx.save();
        ctx.strokeStyle = colors.grid;
        ctx.globalAlpha = 0.5;
        ctx.lineWidth = 1;
        ctx.beginPath();
        for (var i = 1; i < 4; i++) {          // horizontale Linien im Spektrum
          var y = Math.round(specH * i / 4) + 0.5;
          ctx.moveTo(0, y); ctx.lineTo(cssW, y);
        }
        for (var x = 1; x < 16; x++) {         // vertikale Linien
          var gx = Math.round(cssW * x / 16) + 0.5;
          ctx.moveTo(gx, 0); ctx.lineTo(gx, cssH);
        }
        ctx.stroke();
        ctx.restore();
      }

      // silent = true: Ruhe-Frame ohne Daten
      function draw(silent) {
        if (!cssW || !cssH) resize();
        var styles = getComputedStyle(canvas);
        var colors = {
          accent: cssColor(styles, "--accent", "#ffb000"),
          accent2: cssColor(styles, "--accent2", "#39ff14"),
          grid: cssColor(styles, "--grid", "#223")
        };

        if (!silent) {
          analyserNode.getByteFrequencyData(freq);
          analyserNode.getByteTimeDomainData(time);
        }

        ctx.clearRect(0, 0, cssW, cssH);
        drawGrid(colors);

        var specH = cssH * SPLIT;
        var gap = 2;
        var barW = cssW / BANDS;

        ctx.fillStyle = colors.accent;
        for (var i = 0; i < BANDS; i++) {
          var lo = edges[i], hi = Math.max(edges[i + 1], lo + 1);
          var sum = 0, n = 0;
          if (!silent) {
            for (var k = lo; k < hi && k < freq.length; k++) { sum += freq[k]; n++; }
          }
          var val = n ? sum / n / 255 : 0;
          peaks[i] = Math.max(val, peaks[i] - PEAK_DECAY);
          if (silent) peaks[i] = 0;

          var bx = i * barW + gap / 2;
          var bw = Math.max(1, barW - gap);
          var h = val * specH;
          ctx.globalAlpha = 0.9;
          ctx.fillStyle = colors.accent;
          ctx.fillRect(bx, specH - h, bw, h);

          var py = specH - peaks[i] * specH;
          ctx.globalAlpha = 1;
          ctx.fillStyle = colors.accent2;
          ctx.fillRect(bx, py - 2, bw, 2);
        }
        ctx.globalAlpha = 1;

        // Wellenform im unteren Bereich
        var top = specH + 6, waveH = cssH - top - 4;
        var mid = top + waveH / 2;
        ctx.strokeStyle = colors.accent2;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        var len = time.length;
        for (var j = 0; j < len; j++) {
          var s = silent ? 0 : (time[j] - 128) / 128;
          var x2 = (j / (len - 1)) * cssW;
          var y2 = mid - s * (waveH / 2);
          if (j === 0) ctx.moveTo(x2, y2); else ctx.lineTo(x2, y2);
        }
        ctx.stroke();
      }

      function loop() {
        if (!running) return;
        draw(false);
        raf = requestAnimationFrame(loop);
      }

      window.addEventListener("resize", function () { resize(); });
      resize();

      return {
        start: function () {
          if (running) return;
          running = true;
          raf = requestAnimationFrame(loop);
        },
        stop: function () {
          running = false;
          cancelAnimationFrame(raf);
          draw(true);
        },
        resize: resize
      };
    }
  };
})(typeof window !== "undefined" ? window : globalThis);
