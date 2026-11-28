// WAV-Export: AudioBuffer -> 16-bit PCM Stereo, Download.
(function (g) {
  g.IG = g.IG || {};
  var IG = g.IG;

  function writeString(view, offset, str) {
    for (var i = 0; i < str.length; i++) view.setUint8(offset + i, str.charCodeAt(i));
  }

  IG.Wav = {
    encode: function (audioBuffer) {
      var frames = audioBuffer.length;
      var sampleRate = audioBuffer.sampleRate;
      var channels = 2;
      var bytesPerSample = 2;
      var dataSize = frames * channels * bytesPerSample;

      var buffer = new ArrayBuffer(44 + dataSize);
      var view = new DataView(buffer);

      writeString(view, 0, "RIFF");
      view.setUint32(4, 36 + dataSize, true);
      writeString(view, 8, "WAVE");
      writeString(view, 12, "fmt ");
      view.setUint32(16, 16, true);                       // fmt-Chunk-Größe
      view.setUint16(20, 1, true);                        // PCM
      view.setUint16(22, channels, true);
      view.setUint32(24, sampleRate, true);
      view.setUint32(28, sampleRate * channels * bytesPerSample, true);
      view.setUint16(32, channels * bytesPerSample, true);
      view.setUint16(34, 16, true);                       // Bits pro Sample
      writeString(view, 36, "data");
      view.setUint32(40, dataSize, true);

      // Kanäle: Mono wird auf Stereo dupliziert
      var left = audioBuffer.getChannelData(0);
      var right = audioBuffer.numberOfChannels > 1 ? audioBuffer.getChannelData(1) : left;

      var offset = 44;
      for (var i = 0; i < frames; i++) {
        view.setInt16(offset, toInt16(left[i]), true);
        view.setInt16(offset + 2, toInt16(right[i]), true);
        offset += 4;
      }

      return new Blob([buffer], { type: "audio/wav" });
    },

    download: function (blob, filename) {
      var name = sanitize(filename || "song.wav");
      if (!/\.wav$/i.test(name)) name += ".wav";

      var url = URL.createObjectURL(blob);
      var a = document.createElement("a");
      a.href = url;
      a.download = name;
      a.style.display = "none";
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      // Kurz warten, damit der Browser den Download sicher starten kann
      setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
    }
  };

  // Clipping-Schutz: auf [-1,1] begrenzen, dann auf 16 Bit skalieren
  function toInt16(s) {
    if (s > 1) s = 1; else if (s < -1) s = -1;
    return s < 0 ? Math.round(s * 0x8000) : Math.round(s * 0x7fff);
  }

  function sanitize(name) {
    var clean = String(name).replace(/[\\\/:*?"<>|\x00-\x1f]/g, "_").replace(/^\s+|\s+$/g, "");
    return clean || "song.wav";
  }
})(typeof window !== "undefined" ? window : globalThis);
