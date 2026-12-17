// ─────────────────────────────────────────────
// Halo — clean & minimal.
// A thin glowing ring on black. Bass breathes its size; treble adds a fine,
// flickering corona around the edge; beats release a faint echo ring.
// Plain 2D canvas.
// ─────────────────────────────────────────────

const TAU = Math.PI * 2;
const POINTS = 192;

export default function createHalo() {
  let canvas, ctx;
  let W = 0, H = 0, DPR = 1;
  let preview = false;
  let t = 0;

  // spring-smoothed radius scale
  let scale = 1, scaleVel = 0;
  const echoes = [];

  // precomputed unit circle
  const cos = new Float32Array(POINTS);
  const sin = new Float32Array(POINTS);
  for (let i = 0; i < POINTS; i++) {
    const a = (i / POINTS) * TAU - Math.PI / 2;
    cos[i] = Math.cos(a);
    sin[i] = Math.sin(a);
  }
  const radii = new Float32Array(POINTS);

  function init(container, opts) {
    preview = !!opts.preview;
    canvas = document.createElement('canvas');
    ctx = canvas.getContext('2d', { alpha: false });
    container.appendChild(canvas);
    resize(opts.width, opts.height, opts.dpr);
  }

  function resize(width, height, dpr) {
    W = Math.max(1, width);
    H = Math.max(1, height);
    DPR = dpr;
    canvas.width = Math.round(W * DPR);
    canvas.height = Math.round(H * DPR);
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  }

  function ringPath(cx, cy) {
    ctx.beginPath();
    for (let i = 0; i <= POINTS; i++) {
      const j = i % POINTS;
      const x = cx + cos[j] * radii[j];
      const y = cy + sin[j] * radii[j];
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.closePath();
  }

  function update(d, dt) {
    dt = Math.min(dt, 0.1);
    t += dt;

    const cx = W / 2, cy = H / 2;
    const base = Math.min(W, H) * (preview ? 0.3 : 0.24);
    const lw = preview ? 0.75 : 1; // line-weight factor

    // Spring toward the bass-driven target — soft, organic breathing.
    const target = 1 + d.bass * 0.2 + d.beatPulse * 0.045;
    const stiffness = 140, damping = 18;
    scaleVel += ((target - scale) * stiffness - scaleVel * damping) * dt;
    scale += scaleVel * dt;
    const R = base * scale;

    // Glow tint drifts gently with pitch (violet ↔ cool blue).
    const hue = 252 - (d.centroid - 0.5) * 50;

    // Background
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, W, H);

    // Very faint inner light
    const inner = ctx.createRadialGradient(cx, cy, 0, cx, cy, R * 1.1);
    inner.addColorStop(0, `hsla(${hue}, 70%, 60%, ${0.025 + d.volume * 0.05})`);
    inner.addColorStop(1, 'hsla(0, 0%, 0%, 0)');
    ctx.fillStyle = inner;
    ctx.fillRect(cx - R * 1.2, cy - R * 1.2, R * 2.4, R * 2.4);

    // Ring shape: near-perfect circle with slow, subtle lobes from the mids.
    const lobe = base * (0.006 + d.mid * 0.018);
    for (let i = 0; i < POINTS; i++) {
      const a = (i / POINTS) * TAU;
      radii[i] = R
        + lobe * Math.sin(a * 3 + t * 0.35)
        + lobe * 0.6 * Math.sin(a * 5 - t * 0.27 + 1.1);
    }

    ctx.globalCompositeOperation = 'lighter';
    ctx.lineJoin = 'round';

    // Echo rings released on beats
    if (d.beat && echoes.length < 5) echoes.push({ r: R, life: 1 });
    for (let i = echoes.length - 1; i >= 0; i--) {
      const e = echoes[i];
      e.life -= dt / 1.6;
      e.r += base * 0.22 * dt * (0.4 + e.life);
      if (e.life <= 0) { echoes.splice(i, 1); continue; }
      ctx.strokeStyle = `hsla(${hue}, 80%, 80%, ${e.life * e.life * 0.22})`;
      ctx.lineWidth = 1 * lw;
      ctx.beginPath();
      ctx.arc(cx, cy, e.r, 0, TAU);
      ctx.stroke();
    }

    // Glow: wide soft passes, then the crisp core.
    ringPath(cx, cy);
    const glow = 0.05 + d.volume * 0.07 + d.beatPulse * 0.05;
    ctx.strokeStyle = `hsla(${hue}, 85%, 65%, ${glow})`;
    ctx.lineWidth = 18 * lw;
    ctx.stroke();
    ctx.strokeStyle = `hsla(${hue}, 85%, 72%, ${glow * 1.8})`;
    ctx.lineWidth = 7 * lw;
    ctx.stroke();
    ctx.strokeStyle = `hsla(${hue}, 90%, 82%, ${0.35 + glow})`;
    ctx.lineWidth = 3 * lw;
    ctx.stroke();
    ctx.strokeStyle = `rgba(250, 248, 255, ${0.85 + d.beatPulse * 0.15})`;
    ctx.lineWidth = 1.25 * lw;
    ctx.stroke();

    // Corona: fine radial ticks driven by the upper spectrum × treble, re-jittered every frame.
    const spec = d.spectrum;
    const n = spec.length;
    const lo = Math.floor(n * 0.4);
    const span = n - lo - 1;
    const tre = d.treble;
    if (tre > 0.02) {
      const maxLen = base * (preview ? 0.16 : 0.13);
      ctx.lineWidth = 0.8 * lw;
      for (let pass = 0; pass < 2; pass++) {
        ctx.beginPath();
        ctx.strokeStyle = pass === 0
          ? `hsla(${hue}, 60%, 85%, ${0.12 + tre * 0.25})`
          : `rgba(255, 255, 255, ${0.2 + tre * 0.45})`;
        for (let i = pass; i < POINTS; i += 2) {
          // mirror around the ring so left/right are symmetric
          const m = Math.abs((i / POINTS) * 2 - 1);
          const s = spec[lo + Math.round(m * span)];
          const len = maxLen * s * s * tre * (0.25 + Math.random() * 0.95) * (pass ? 0.7 : 1);
          if (len < 0.6) continue;
          const r0 = radii[i] + 3 * lw;
          ctx.moveTo(cx + cos[i] * r0, cy + sin[i] * r0);
          ctx.lineTo(cx + cos[i] * (r0 + len), cy + sin[i] * (r0 + len));
        }
        ctx.stroke();
      }

      // A few sparks just outside the ring
      const sparks = Math.floor(tre * tre * (preview ? 10 : 26));
      ctx.fillStyle = `rgba(255, 255, 255, ${0.35 + tre * 0.4})`;
      for (let i = 0; i < sparks; i++) {
        const j = (Math.random() * POINTS) | 0;
        const r = radii[j] + 6 * lw + Math.random() * maxLen * 1.4;
        const size = (0.6 + Math.random() * 0.9) * lw;
        ctx.fillRect(cx + cos[j] * r, cy + sin[j] * r, size, size);
      }
    }

    ctx.globalCompositeOperation = 'source-over';
  }

  function dispose() {
    if (canvas) {
      canvas.width = canvas.height = 0;
      canvas.remove();
    }
    canvas = ctx = null;
    echoes.length = 0;
  }

  return { init, resize, update, dispose };
}
