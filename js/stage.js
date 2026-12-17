// ─────────────────────────────────────────────
// Stage: hosts a preset inside a container, owns the render loop,
// keeps sizes in sync and pauses while the tab is hidden.
// Used for both the full-screen visual and the small card previews.
// ─────────────────────────────────────────────

import { createPreset } from './presets/index.js';

const MAX_DPR = 2;
export const currentDpr = (cap = MAX_DPR) => Math.min(window.devicePixelRatio || 1, cap);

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

    this.current = null;   // { id, instance, layer }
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

  async setPreset(id) {
    if (this.current?.id === id) return;
    const token = ++this._token;
    const instance = await createPreset(id);
    if (token !== this._token) { return; } // a newer request won

    const layer = document.createElement('div');
    layer.className = 'stage-layer';
    this.container.appendChild(layer);
    instance.init(layer, { ...this._size(), preview: this.preview });

    const old = this.current;
    this.current = { id, instance, layer };
    if (old) {
      old.instance.dispose();
      old.layer.remove();
    }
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
    if (this.current) this.current.instance.update(data, dt);
    this._schedule();
  }

  _resize() {
    if (!this.current) return;
    const { width, height, dpr } = this._size();
    this.current.instance.resize(width, height, dpr);
  }

  dispose() {
    this.stop();
    this._token++;
    this._ro.disconnect();
    window.removeEventListener('resize', this._onWinResize);
    document.removeEventListener('visibilitychange', this._onVisibility);
    if (this.current) {
      this.current.instance.dispose();
      this.current.layer.remove();
      this.current = null;
    }
  }
}
