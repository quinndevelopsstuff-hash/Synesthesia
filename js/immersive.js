// ─────────────────────────────────────────────
// Immersive mode: auto-hiding control bar, keyboard shortcuts,
// fullscreen, scrubbing and the end-of-song prompt.
// ─────────────────────────────────────────────

import { PRESETS } from './presets/index.js';
import { $, formatTime } from './util.js';

const IDLE_MS = 2500;

export class Immersive {
  /**
   * @param {{ engine, stageEl: HTMLElement, onPreset: (id:string)=>void, onNewFile: ()=>void }} opts
   */
  constructor({ engine, stageEl, onPreset, onNewFile }) {
    this.engine = engine;
    this.media = engine.media;
    this.stageEl = stageEl;
    this.onPreset = onPreset;
    this.onNewFile = onNewFile;

    this.root = $('#immersive');
    this.controls = $('#controls');
    this.btnPlay = $('#btn-play');
    this.btnFs = $('#btn-fs');
    this.scrub = $('#scrub');
    this.timeCur = $('#time-cur');
    this.timeDur = $('#time-dur');
    this.nowPlaying = $('#now-playing');
    this.endCard = $('#end-card');
    this.presetSwitch = $('#preset-switch');
    this.toastEl = $('#toast');

    this.active = false;
    this.ended = false;
    this.scrubbing = false;
    this.overControls = false;
    this._idleTimer = 0;
    this._raf = 0;

    this._buildPresetSwitch();
    this._bind();
    this._setupFullscreen();
  }

  // ── lifecycle ──

  show(fileName, presetId) {
    this.active = true;
    this._clearEnded();
    this.nowPlaying.textContent = fileName || '';
    this.setPreset(presetId);
    this.root.hidden = false;
    this._syncPlay();
    this.wake();
    this._loop();
  }

  hide() {
    this.active = false;
    this.root.hidden = true;
    this._clearEnded();
    clearTimeout(this._idleTimer);
    cancelAnimationFrame(this._raf);
    this._raf = 0;
  }

  setPreset(id) {
    for (const b of this.presetSwitch.children) {
      const on = b.dataset.preset === id;
      b.classList.toggle('is-active', on);
      b.setAttribute('aria-checked', String(on));
    }
  }

  /** Brief message at the top of the screen. */
  toast(message) {
    const el = this.toastEl;
    el.textContent = message;
    el.classList.add('is-visible');
    clearTimeout(this._toastTimer);
    this._toastTimer = setTimeout(() => el.classList.remove('is-visible'), 3500);
  }

  // ── idle handling ──

  wake() {
    if (!this.active) return;
    this.root.classList.remove('is-idle');
    clearTimeout(this._idleTimer);
    this._idleTimer = setTimeout(() => this._maybeIdle(), IDLE_MS);
    this._loop();
  }

  _maybeIdle() {
    // Stay visible while paused, scrubbing, or hovering the bar (unless the song ended).
    if (!this.ended && (this.media.paused || this.scrubbing || this.overControls)) {
      this._idleTimer = setTimeout(() => this._maybeIdle(), IDLE_MS);
      return;
    }
    this.sleep();
  }

  sleep() {
    clearTimeout(this._idleTimer);
    this.root.classList.add('is-idle');
    if (this.root.contains(document.activeElement)) document.activeElement.blur();
  }

  get idle() { return this.root.classList.contains('is-idle'); }

  // ── per-frame UI (only while the bar is visible) ──

  _loop() {
    if (this._raf || !this.active) return;
    const tick = () => {
      this._raf = 0;
      if (!this.active) return;
      this._updateTime();
      if (!this.idle) this._raf = requestAnimationFrame(tick);
    };
    this._raf = requestAnimationFrame(tick);
  }

  _updateTime() {
    const d = this.media.duration;
    const t = this.media.currentTime || 0;
    const finite = Number.isFinite(d) && d > 0;
    if (!this.scrubbing) {
      const p = finite ? t / d : 0;
      this.scrub.value = String(Math.round(p * 1000));
      this.scrub.style.setProperty('--p', `${p * 100}%`);
      this.timeCur.textContent = formatTime(t);
    }
    this.timeDur.textContent = finite ? formatTime(d) : '—';
    this.scrub.disabled = !finite;
  }

  _syncPlay() {
    const paused = this.media.paused;
    this.btnPlay.classList.toggle('is-paused', paused);
    this.btnPlay.setAttribute('aria-label', paused ? 'Play' : 'Pause');
  }

  // ── actions ──

  togglePlay() {
    if (this.ended) { this.replay(); return; }
    if (this.media.paused) this.engine.play().catch(() => {});
    else this.engine.pause();
    this.wake();
  }

  seekBy(sec) {
    if (this.ended) return;
    this.engine.seek((this.media.currentTime || 0) + sec);
    this.wake();
  }

  replay() {
    this._clearEnded();
    this.media.currentTime = 0;
    this.engine.play().catch(() => {});
    this.wake();
  }

  _onEnded() {
    if (!this.active) return;
    this.ended = true;
    this.stageEl.classList.add('is-dimmed');
    this.endCard.hidden = false;
    this.root.classList.add('is-ended'); // swap the bar for the prompt
    this.root.classList.remove('is-idle');
    clearTimeout(this._idleTimer);
  }

  _clearEnded() {
    this.ended = false;
    this.endCard.hidden = true;
    this.root.classList.remove('is-ended');
    this.stageEl.classList.remove('is-dimmed');
  }

  // ── wiring ──

  _buildPresetSwitch() {
    PRESETS.forEach((p, i) => {
      const b = document.createElement('button');
      b.className = 'preset-pill';
      b.dataset.preset = p.id;
      b.setAttribute('role', 'radio');
      b.textContent = p.name;
      b.title = p.available ? `${p.name} (${i + 1})` : `${p.name} — coming soon`;
      b.disabled = !p.available;
      b.addEventListener('click', () => this._choosePreset(p.id));
      this.presetSwitch.appendChild(b);
    });
  }

  _choosePreset(id) {
    const p = PRESETS.find((x) => x.id === id);
    if (!p || !p.available) return;
    this.setPreset(id);
    this.onPreset(id);
    this.wake();
  }

  _bind() {
    const m = this.media;
    m.addEventListener('play', () => this._syncPlay());
    m.addEventListener('pause', () => { this._syncPlay(); if (this.active && !this.ended) this.wake(); });
    m.addEventListener('ended', () => this._onEnded());

    this.btnPlay.addEventListener('click', () => this.togglePlay());
    $('#btn-new').addEventListener('click', () => this.onNewFile());
    $('#btn-new-end').addEventListener('click', () => this.onNewFile());
    $('#btn-replay').addEventListener('click', () => this.replay());

    // Scrubbing
    const s = this.scrub;
    const previewScrub = () => {
      const d = m.duration;
      const p = Number(s.value) / 1000;
      s.style.setProperty('--p', `${p * 100}%`);
      if (Number.isFinite(d)) this.timeCur.textContent = formatTime(p * d);
    };
    s.addEventListener('pointerdown', () => { this.scrubbing = true; });
    s.addEventListener('input', () => {
      this.scrubbing = true;
      previewScrub();
      this.wake();
    });
    s.addEventListener('change', () => {
      const d = m.duration;
      if (Number.isFinite(d)) this.engine.seek((Number(s.value) / 1000) * d);
      this.scrubbing = false;
      if (this.ended) { this._clearEnded(); this.engine.play().catch(() => {}); }
    });
    const endScrub = () => { this.scrubbing = false; };
    s.addEventListener('pointerup', endScrub);
    s.addEventListener('pointercancel', endScrub);

    this.controls.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse') this.overControls = true; });
    this.controls.addEventListener('pointerleave', () => { this.overControls = false; });

    // Any input wakes the UI.
    const root = this.root;
    root.addEventListener('pointermove', (e) => {
      // ignore synthetic zero-movement events some browsers fire
      if (e.pointerType === 'mouse' && e.movementX === 0 && e.movementY === 0) return;
      this.wake();
    });
    root.addEventListener('pointerdown', (e) => {
      const onBackground = e.target === root || e.target === this.nowPlaying;
      // On touch, tapping the bare visual toggles the bar.
      if (onBackground && e.pointerType !== 'mouse' && !this.idle && !this.ended) { this.sleep(); return; }
      this.wake();
    });

    window.addEventListener('keydown', (e) => this._onKey(e));
    window.addEventListener('keyup', (e) => {
      if (this.active && e.code === 'Space') e.preventDefault();
    });
  }

  _onKey(e) {
    if (!this.active || e.metaKey || e.ctrlKey || e.altKey) return;
    switch (e.code) {
      case 'Space':
        e.preventDefault();
        this.togglePlay();
        break;
      case 'KeyF':
        if (this.canFullscreen) { e.preventDefault(); this.toggleFullscreen(); }
        break;
      case 'ArrowLeft':
        e.preventDefault();
        this.seekBy(-5);
        break;
      case 'ArrowRight':
        e.preventDefault();
        this.seekBy(5);
        break;
      case 'Digit1': case 'Digit2': case 'Digit3':
      case 'Numpad1': case 'Numpad2': case 'Numpad3': {
        const p = PRESETS[Number(e.code.slice(-1)) - 1];
        if (p) { e.preventDefault(); this._choosePreset(p.id); }
        break;
      }
      case 'Escape':
        break; // browser handles exiting fullscreen
      default:
        this.wake();
    }
  }

  // ── fullscreen ──

  _setupFullscreen() {
    const el = document.documentElement;
    const enabled = document.fullscreenEnabled || document.webkitFullscreenEnabled;
    const request = el.requestFullscreen || el.webkitRequestFullscreen;
    this.canFullscreen = !!(enabled && request);
    this.btnFs.hidden = !this.canFullscreen;
    if (!this.canFullscreen) return;

    this.btnFs.addEventListener('click', () => this.toggleFullscreen());
    const sync = () => {
      const on = !!(document.fullscreenElement || document.webkitFullscreenElement);
      this.btnFs.classList.toggle('is-full', on);
      this.btnFs.setAttribute('aria-label', on ? 'Exit fullscreen' : 'Fullscreen');
    };
    document.addEventListener('fullscreenchange', sync);
    document.addEventListener('webkitfullscreenchange', sync);
  }

  toggleFullscreen() {
    if (!this.canFullscreen) return;
    const el = document.documentElement;
    const isFull = document.fullscreenElement || document.webkitFullscreenElement;
    try {
      if (isFull) {
        (document.exitFullscreen || document.webkitExitFullscreen).call(document);
      } else {
        const r = (el.requestFullscreen || el.webkitRequestFullscreen).call(el);
        if (r && r.catch) r.catch(() => {});
      }
    } catch { /* ignore */ }
    this.wake();
  }
}
