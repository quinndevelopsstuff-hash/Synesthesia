// ─────────────────────────────────────────────
// Stage: hosts presets inside a container, owns the render loop,
// keeps sizes in sync, crossfades between presets and pauses while
// the tab is hidden.
// Used for both the full-screen visual and the small card previews.
// ─────────────────────────────────────────────

import { createPreset } from './presets/index.js';

const MAX_DPR = 2;
const FADE_SECONDS = 1.2;

export const currentDpr = (cap = MAX_DPR) => Math.min(window.devicePixelRatio || 1, cap);

const easeInOut = (x) => x * x * (3 - 2 * x);

export class Stage {
  /**
   * @param {HTMLElement} container
   * @param {(dt:number) => object} getData  returns the shared audio data object for this frame
   * @param {{ preview?: boolean, dprCap?: number }} [opts]
   */
  constructor(container, getData, opts = {}) {
    this.container = container;
    this.getData = getData;
    this.preview = !!opts.preview;
    this.dprCap = opts.dprCap ?? MAX_DPR;

    this.current = null;   // { id, instance, layer, fade }
    this.outgoing = null;  // the layer being faded out (at most one)
    this.running = false;
    this._raf = 0;
    this._last = 0;
    this._token = 0;

    this._frame = this._frame.bind(this);
    this._onVisibility = () => {
      if (document.hidden) this._cancel();
      else if (this.running) this._schedule();
    };
    document.addEventListener('visibilitychange', this._onVisibility);

    this._ro = new ResizeObserver(() => this._resize());
    this._ro.observe(container);
    // devicePixelRatio can change without a size change (window moved to another display)
    this._onWinResize = () => this._resize();
    window.addEventListener('resize', this._onWinResize);
  }

  get presetId() { return this.current?.id ?? null; }

  _size() {
    const r = this.container.getBoundingClientRect();
    return { width: Math.max(1, Math.round(r.width)), height: Math.max(1, Math.round(r.height)), dpr: currentDpr(this.dprCap) };
  }

  /**
   * Switch to a preset. While the loop is running the new preset fades in
   * over the old one, which is then disposed; otherwise the switch is instant.
   */
  async setPreset(id) {
    if (this.current?.id === id) return;
    const token = ++this._token;
    const instance = await createPreset(id);
    if (token !== this._token) return; // a newer request won (nothing was initialised yet)

    const layer = document.createElement('div');
    layer.className = 'stage-layer';
    const animate = this.running && !!this.current && !document.hidden;
    layer.style.opacity = animate ? '0' : '1';
    this.container.appendChild(layer);
    try {
      instance.init(layer, { ...this._size(), preview: this.preview });
    } catch (err) {
      try { instance.dispose(); } catch { /* ignore */ }
      layer.remove();
      throw err;
    }

    // Only ever keep two presets alive: drop anything still fading out.
    if (this.outgoing) this._disposeEntry(this.outgoing);
    this.outgoing = null;

    if (this.current) {
      if (animate) {
        this.outgoing = this.current;
        // If the previous switch was mid-fade, keep the composite stable:
        // the outgoing layer becomes fully opaque underneath the new one.
        this.outgoing.layer.style.opacity = '1';
      } else {
        this._disposeEntry(this.current);
      }
    }
    this.current = { id, instance, layer, fade: animate ? 0 : 1 };
  }

  /** Dispose every preset (keeps the stage itself usable). */
  clear() {
    this._token++;
    if (this.outgoing) this._disposeEntry(this.outgoing);
    if (this.current) this._disposeEntry(this.current);
    this.outgoing = this.current = null;
  }

  _disposeEntry(entry) {
    try { entry.instance.dispose(); } catch (err) { console.error(err); }
    entry.layer.remove();
  }

  start() {
    if (this.running) return;
    this.running = true;
    this._last = performance.now();
    if (!document.hidden) this._schedule();
  }

  stop() {
    this.running = false;
    this._cancel();
    // Don't leave a half-finished crossfade behind.
    if (this.outgoing) { this._disposeEntry(this.outgoing); this.outgoing = null; }
    if (this.current) { this.current.fade = 1; this.current.layer.style.opacity = '1'; }
  }

  _schedule() {
    if (!this._raf) {
      this._last = performance.now();
      this._raf = requestAnimationFrame(this._frame);
    }
  }
  _cancel() {
    if (this._raf) cancelAnimationFrame(this._raf);
    this._raf = 0;
  }

  _frame(now) {
    this._raf = 0;
    if (!this.running) return;
    const dt = Math.min(0.1, Math.max(0, (now - this._last) / 1000));
    this._last = now;
    const data = this.getData(dt);

    if (this.outgoing) this.outgoing.instance.update(data, dt);
    const cur = this.current;
    if (cur) {
      cur.instance.update(data, dt);
      if (cur.fade < 1) {
        cur.fade = Math.min(1, cur.fade + dt / FADE_SECONDS);
        cur.layer.style.opacity = String(easeInOut(cur.fade));
        if (cur.fade >= 1 && this.outgoing) {
          this._disposeEntry(this.outgoing);
          this.outgoing = null;
        }
      }
    }
    this._schedule();
  }

  _resize() {
    const { width, height, dpr } = this._size();
    for (const e of [this.current, this.outgoing]) if (e) e.instance.resize(width, height, dpr);
  }

  dispose() {
    this.stop();
    this.clear();
    this._ro.disconnect();
    window.removeEventListener('resize', this._onWinResize);
    document.removeEventListener('visibilitychange', this._onVisibility);
  }
}
