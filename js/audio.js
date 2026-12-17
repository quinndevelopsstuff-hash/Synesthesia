// ─────────────────────────────────────────────
// Audio pipeline + analysis.
// <video> element → MediaElementSourceNode → AnalyserNode → destination
// ─────────────────────────────────────────────

export const SPECTRUM_BANDS = 64;
const WAVE_SIZE = 512;

const BASS = [20, 250];
const MID = [250, 2000];
const TREBLE = [2000, 12000];

/**
 * The shared per-frame data object every preset receives.
 * Values are 0–1 unless noted.
 */
export function createAudioData(binCount = 1024) {
  return {
    freq: new Float32Array(binCount),        // smoothed linear frequency bins, 0–1
    spectrum: new Float32Array(SPECTRUM_BANDS), // smoothed log-spaced bands (~30 Hz–16 kHz), 0–1
    wave: new Float32Array(WAVE_SIZE),       // time-domain waveform, -1–1
    volume: 0,     // overall loudness
    bass: 0,
    mid: 0,
    treble: 0,
    centroid: 0,   // "dominant pitch": spectral centroid on a log scale, 0 = low, 1 = high
    beat: false,   // true only on the frame a beat is detected
    beatPulse: 0,  // 1 on a beat, decays toward 0
    time: 0,       // seconds (playback position)
  };
}

/** Frame-rate-independent smoothing coefficient. */
const k = (rate, dt) => 1 - Math.exp(-rate * dt);

const smooth = (current, target, dt, attack = 28, release = 7) =>
  current + (target - current) * k(target > current ? attack : release, dt);

export class AudioEngine {
  constructor(media) {
    this.media = media;
    this.ctx = null;
    this.analyser = null;
    this.url = null;
    this.data = createAudioData();

    // beat detector state
    this._bassAvg = 0;
    this._prevBass = 0;
    this._sinceBeat = 10;
  }

  /** Load a File into the media element. Resolves with { duration } (seconds or null). */
  load(file) {
    if (this.url) URL.revokeObjectURL(this.url);
    this.url = URL.createObjectURL(file);

    const m = this.media;
    m.pause();
    m.src = this.url;
    m.load();

    return new Promise((resolve, reject) => {
      let settled = false;
      const finish = (fn, v) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        m.removeEventListener('loadedmetadata', onMeta);
        m.removeEventListener('error', onError);
        fn(v);
      };
      const onMeta = () => finish(resolve, { duration: Number.isFinite(m.duration) ? m.duration : null });
      const onError = () => finish(reject, new Error("This file can't be played in this browser. Try an MP3, M4A, WAV or MP4."));
      // Some browsers (notably iOS) are lazy about metadata; don't block the flow forever.
      const timer = setTimeout(() => finish(resolve, { duration: null }), 8000);
      m.addEventListener('loadedmetadata', onMeta);
      m.addEventListener('error', onError);
    });
  }

  /**
   * Create/resume the AudioContext and start playback.
   * MUST be called synchronously inside a user gesture (iOS Safari).
   */
  start() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      this.ctx = new AC();
      this.source = this.ctx.createMediaElementSource(this.media);
      this.analyser = this.ctx.createAnalyser();
      this.analyser.fftSize = 2048;
      this.analyser.smoothingTimeConstant = 0.55;
      this.analyser.minDecibels = -90;
      this.analyser.maxDecibels = -22;
      this.source.connect(this.analyser);
      this.analyser.connect(this.ctx.destination);

      // iOS suspends ("interrupts") the context on screen lock, calls, Siri…
      // The media element would keep running silently, so pause it to stay in sync.
      this.ctx.addEventListener('statechange', () => {
        if (this.ctx.state !== 'running' && !this.media.paused) this.media.pause();
      });

      const bins = this.analyser.frequencyBinCount;
      this._bytes = new Uint8Array(bins);
      this._waveBytes = new Uint8Array(this.analyser.fftSize);
      this.data = createAudioData(bins);
      this._buildRanges();
    }

    // iOS 16.4+: play through the ringer/silent switch like a media app.
    try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch { /* ignore */ }

    // Both calls are made synchronously, inside the gesture.
    const resumed = this.ctx.state !== 'running' ? this.ctx.resume() : Promise.resolve();
    const played = this.media.play();
    return Promise.all([resumed, played]);
  }

  play() {
    // Resume first (synchronously, still inside the tap) after an interruption.
    if (this.ctx && this.ctx.state !== 'running') this.ctx.resume().catch(() => {});
    return this.media.play();
  }
  pause() { this.media.pause(); }
  get paused() { return this.media.paused; }

  seek(t) {
    const d = this.media.duration;
    if (!Number.isFinite(d)) return;
    this.media.currentTime = Math.max(0, Math.min(d - 0.05, t));
  }

  _buildRanges() {
    const sr = this.ctx.sampleRate;
    const bins = this.analyser.frequencyBinCount;
    const hzPerBin = sr / 2 / bins;
    const toBin = (hz) => Math.max(1, Math.min(bins - 1, Math.round(hz / hzPerBin)));
    this._range = {
      bass: [toBin(BASS[0]), toBin(BASS[1])],
      mid: [toBin(MID[0]), toBin(MID[1])],
      treble: [toBin(TREBLE[0]), toBin(TREBLE[1])],
    };
    // log-spaced spectrum bands
    const lo = Math.log(30), hi = Math.log(16000);
    this._bandEdges = new Uint16Array(SPECTRUM_BANDS + 1);
    for (let i = 0; i <= SPECTRUM_BANDS; i++) {
      this._bandEdges[i] = toBin(Math.exp(lo + (hi - lo) * (i / SPECTRUM_BANDS)));
    }
    this._hzPerBin = hzPerBin;
  }

  _avg(a, b) {
    const bytes = this._bytes;
    let s = 0;
    for (let i = a; i < b; i++) s += bytes[i];
    return s / Math.max(1, b - a) / 255;
  }

  /** Analyse the current frame and return the shared data object. */
  analyze(dt) {
    const d = this.data;
    d.time = this.media.currentTime || 0;
    d.beat = false;
    dt = Math.min(dt, 0.1);

    if (!this.analyser) return d;

    const bytes = this._bytes;
    this.analyser.getByteFrequencyData(bytes);
    this.analyser.getByteTimeDomainData(this._waveBytes);

    // Frequency bins (smoothed) + spectral centroid
    const freq = d.freq;
    let wSum = 0, mSum = 0;
    for (let i = 0; i < bytes.length; i++) {
      const v = bytes[i] / 255;
      freq[i] = smooth(freq[i], v, dt, 30, 10);
      wSum += v * i;
      mSum += v;
    }

    // Log-spaced spectrum
    const edges = this._bandEdges;
    for (let i = 0; i < SPECTRUM_BANDS; i++) {
      const a = edges[i], b = Math.max(edges[i + 1], a + 1);
      d.spectrum[i] = smooth(d.spectrum[i], this._avg(a, b), dt, 30, 8);
    }

    // Waveform (decimated to WAVE_SIZE) + RMS volume
    const wb = this._waveBytes;
    const step = wb.length / WAVE_SIZE;
    let rms = 0;
    for (let i = 0; i < WAVE_SIZE; i++) {
      const v = (wb[(i * step) | 0] - 128) / 128;
      d.wave[i] = v;
      rms += v * v;
    }
    rms = Math.sqrt(rms / WAVE_SIZE);

    // Band energies
    const r = this._range;
    const bassRaw = this._avg(r.bass[0], r.bass[1]);
    const midRaw = Math.min(1, this._avg(r.mid[0], r.mid[1]) * 1.25);
    const trebleRaw = Math.min(1, this._avg(r.treble[0], r.treble[1]) * 1.8);

    d.bass = smooth(d.bass, bassRaw, dt, 30, 6);
    d.mid = smooth(d.mid, midRaw, dt, 24, 6);
    d.treble = smooth(d.treble, trebleRaw, dt, 36, 9);
    d.volume = smooth(d.volume, Math.min(1, rms * 3.2), dt, 20, 5);

    // Centroid → log-scaled 0–1 between ~80 Hz and ~6 kHz
    if (mSum > 0.5) {
      const hz = (wSum / mSum) * this._hzPerBin;
      const c = (Math.log(Math.max(hz, 80)) - Math.log(80)) / (Math.log(6000) - Math.log(80));
      d.centroid = smooth(d.centroid, Math.max(0, Math.min(1, c)), dt, 3, 3);
    }

    // Beat detection: bass vs. running average, rising edge, with cooldown.
    this._sinceBeat += dt;
    this._bassAvg += (bassRaw - this._bassAvg) * k(2.2, dt);
    const rising = bassRaw > this._prevBass;
    if (
      rising &&
      bassRaw > 0.28 &&
      bassRaw > this._bassAvg * 1.18 + 0.03 &&
      this._sinceBeat > 0.28 &&
      !this.media.paused
    ) {
      d.beat = true;
      this._sinceBeat = 0;
    }
    this._prevBass = bassRaw;
    d.beatPulse = d.beat ? 1 : d.beatPulse * Math.exp(-dt * 5);

    return d;
  }
}
