// ─────────────────────────────────────────────
// A procedural "song" that fills the same data object the real analyser does.
// Used for the live previews on the style cards, so nothing has to play yet.
// ─────────────────────────────────────────────

import { createAudioData, SPECTRUM_BANDS } from './audio.js';

export class FakeSignal {
  constructor({ bpm = 118, seed = 0 } = {}) {
    this.bpm = bpm;
    this.t = seed * 1.37;
    this.data = createAudioData(256);
    this._lastBeat = -1;
  }

  update(dt) {
    dt = Math.min(dt, 0.1);
    const t = (this.t += dt);
    const d = this.data;
    const beatLen = 60 / this.bpm;
    const beatIndex = Math.floor(t / beatLen);
    const phase = (t / beatLen) % 1;

    // 8-bar "song sections" so the preview breathes
    const section = 0.55 + 0.45 * Math.sin(t * 0.18) ** 2;

    const kick = Math.exp(-phase * 7);
    const hat = Math.exp(-(((phase + 0.5) % 1) * 18));
    const wobble = 0.5 + 0.5 * Math.sin(t * 0.9) * Math.sin(t * 0.37 + 1.3);

    d.bass = Math.min(1, (0.25 + 0.65 * kick) * section);
    d.mid = Math.min(1, (0.3 + 0.35 * wobble) * section);
    d.treble = Math.min(1, (0.15 + 0.45 * hat + 0.15 * Math.sin(t * 5.3) ** 2) * section);
    d.volume = Math.min(1, 0.4 * d.bass + 0.4 * d.mid + 0.2 * d.treble + 0.1);
    d.centroid = 0.5 + 0.35 * Math.sin(t * 0.11);
    d.time = t;

    d.beat = beatIndex !== this._lastBeat && section > 0.6;
    this._lastBeat = beatIndex;
    d.beatPulse = d.beat ? 1 : d.beatPulse * Math.exp(-dt * 5);

    // Spectrum: bass hump + mid bell + treble shelf + shimmer
    for (let i = 0; i < SPECTRUM_BANDS; i++) {
      const x = i / (SPECTRUM_BANDS - 1);
      const low = d.bass * Math.exp(-((x - 0.08) ** 2) / 0.012);
      const mid = d.mid * 0.8 * Math.exp(-((x - 0.42) ** 2) / 0.03);
      const high = d.treble * 0.7 * Math.exp(-((x - 0.78) ** 2) / 0.04);
      const shimmer = 0.06 * (0.5 + 0.5 * Math.sin(t * (3 + i * 0.4) + i * 1.7));
      d.spectrum[i] = Math.min(1, low + mid + high + shimmer * section);
    }

    // Linear bins: stretch the spectrum
    const n = d.freq.length;
    for (let i = 0; i < n; i++) {
      const x = Math.pow(i / n, 0.5) * (SPECTRUM_BANDS - 1);
      d.freq[i] = d.spectrum[Math.min(SPECTRUM_BANDS - 1, Math.round(x))];
    }

    // Waveform
    const w = d.wave;
    for (let i = 0; i < w.length; i++) {
      const p = (i / w.length) * Math.PI * 2;
      w[i] = d.volume * 0.6 * (Math.sin(p * 2 + t * 4) * d.bass + Math.sin(p * 9 + t * 9) * d.mid * 0.4 + Math.sin(p * 31 + t * 21) * d.treble * 0.2);
    }

    return d;
  }
}
