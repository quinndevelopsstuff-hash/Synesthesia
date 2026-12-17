// ─────────────────────────────────────────────
// Terrain — cinematic 3D.
// A wireframe landscape built from the frequency history. Each new spectrum
// snapshot becomes a ridge on the horizon and rolls toward the camera;
// loud moments rise into mountains. Golden-hour sky, fog, a slow camera.
// Three.js.
// ─────────────────────────────────────────────

import * as THREE from 'three';
import { createRenderer, disposeAll, hexVec, lerpRate } from './three-utils.js';

const COLS = 200;
const ROWS = 100;
const WIDTH = 160;
const DEPTH = 84;
const ROW_SPACING = DEPTH / (ROWS - 1);
const NEAR_Z = 4;

const PALETTE = {
  skyTop: '#0d0820',
  skyMid: '#3c1a49',
  horizon: '#f08a5d',
  sun: '#ffd59a',
  fill: '#0a0611',
  lineLow: '#b23a72',
  lineHigh: '#ffcf7d',
};

const TERRAIN_VERT = /* glsl */ `
  varying vec2 vGrid;
  varying float vH;
  varying float vDist;
  void main() {
    vGrid = vec2(uv.x * ${COLS - 1}.0, uv.y * ${ROWS - 1}.0);
    vH = position.y;
    vec4 world = modelMatrix * vec4(position, 1.0);
    vDist = length(world.xyz - cameraPosition);
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;

const TERRAIN_FRAG = /* glsl */ `
  uniform vec3 uFog;
  uniform vec3 uFill;
  uniform vec3 uLineLow;
  uniform vec3 uLineHigh;
  uniform float uGlow;
  varying vec2 vGrid;
  varying float vH;
  varying float vDist;
  void main() {
    vec2 g = abs(fract(vGrid - 0.5) - 0.5) / (fwidth(vGrid) * 1.15);
    float line = 1.0 - min(min(g.x, g.y), 1.0);
    float h = clamp(vH / 10.0, 0.0, 1.0);
    vec3 lc = mix(uLineLow, uLineHigh, smoothstep(0.05, 0.75, h)) * (0.75 + uGlow * 0.6);
    vec3 col = mix(uFill, lc, line);
    float f = smoothstep(14.0, ${(DEPTH - 6).toFixed(1)}, vDist);
    col = mix(col, uFog, f * f * (3.0 - 2.0 * f));
    gl_FragColor = vec4(col, 1.0);
  }
`;

const SKY_VERT = /* glsl */ `
  varying vec3 vDir;
  void main() {
    vDir = normalize(position);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const SKY_FRAG = /* glsl */ `
  uniform vec3 uTop;
  uniform vec3 uMid;
  uniform vec3 uHorizon;
  uniform vec3 uSun;
  uniform vec3 uSunDir;
  uniform float uSunGlow;
  varying vec3 vDir;
  void main() {
    vec3 d = normalize(vDir);
    float y = d.y;
    vec3 col = mix(uHorizon, uMid, smoothstep(0.0, 0.16, y));
    col = mix(col, uTop, smoothstep(0.12, 0.55, y));
    col = mix(col, uHorizon * 0.55, smoothstep(0.0, -0.08, y)); // below the horizon
    float s = max(dot(d, normalize(uSunDir)), 0.0);
    col += uSun * smoothstep(0.9984, 0.9991, s);                // disc
    col += uSun * pow(s, 90.0) * (0.3 + uSunGlow * 0.45);       // halo
    col += uHorizon * pow(s, 8.0) * 0.25;
    gl_FragColor = vec4(col, 1.0);
  }
`;

// small deterministic value noise for the base hills
function hash(x, y) {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return s - Math.floor(s);
}
function noise(x, y) {
  const xi = Math.floor(x), yi = Math.floor(y);
  const xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const a = hash(xi, yi), b = hash(xi + 1, yi), c = hash(xi, yi + 1), d = hash(xi + 1, yi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

const smoothstep = (a, b, x) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

export default function createTerrain() {
  let renderer, scene, camera, mesh, sky, geo;
  let preview = false;
  let t = 0, progress = 0, rowCounter = 0, rate = 10, lift = 0;
  const heights = new Float32Array(ROWS * COLS); // row 0 = far (newest)
  const colSpec = new Float32Array(COLS);        // spectrum position per column
  const colValley = new Float32Array(COLS);
  const sunDir = new THREE.Vector3(0, 0.06, -1).normalize();

  function init(container, opts) {
    preview = !!opts.preview;
    renderer = createRenderer(container, opts);
    scene = new THREE.Scene();
    camera = new THREE.PerspectiveCamera(55, 1, 0.1, 400);

    // Per-column mapping (in world units from the centre line): a valley down the
    // middle carries the quiet highs, the sides rise with the mids and bass, and
    // the far edges settle back down so the land never ends in a visible cliff.
    for (let c = 0; c < COLS; c++) {
      const x = Math.abs((c / (COLS - 1)) * 2 - 1) * (WIDTH / 2);
      colValley[c] = smoothstep(1.5, 11, x) * (1 - 0.65 * smoothstep(48, 78, x));
      colSpec[c] = (1 - Math.min(1, Math.max(0, (x - 3) / 40))) * 0.74; // 0.74 at centre … 0 (bass) from 43 units out
    }

    geo = new THREE.PlaneGeometry(WIDTH, DEPTH, COLS - 1, ROWS - 1);
    geo.rotateX(-Math.PI / 2);                     // row 0 ends up at the far edge
    geo.translate(0, 0, -DEPTH / 2 + NEAR_Z);

    mesh = new THREE.Mesh(geo, new THREE.ShaderMaterial({
      vertexShader: TERRAIN_VERT,
      fragmentShader: TERRAIN_FRAG,
      uniforms: {
        uFog: { value: hexVec(PALETTE.horizon) },
        uFill: { value: hexVec(PALETTE.fill) },
        uLineLow: { value: hexVec(PALETTE.lineLow) },
        uLineHigh: { value: hexVec(PALETTE.lineHigh) },
        uGlow: { value: 0 },
      },
    }));
    mesh.frustumCulled = false;
    scene.add(mesh);

    sky = new THREE.Mesh(
      new THREE.SphereGeometry(300, 48, 24),
      new THREE.ShaderMaterial({
        vertexShader: SKY_VERT,
        fragmentShader: SKY_FRAG,
        side: THREE.BackSide,
        depthWrite: false,
        uniforms: {
          uTop: { value: hexVec(PALETTE.skyTop) },
          uMid: { value: hexVec(PALETTE.skyMid) },
          uHorizon: { value: hexVec(PALETTE.horizon) },
          uSun: { value: hexVec(PALETTE.sun) },
          uSunDir: { value: sunDir },
          uSunGlow: { value: 0 },
        },
      }),
    );
    sky.renderOrder = -1;
    scene.add(sky);

    // start with gentle hills rather than a flat plane
    for (let r = ROWS - 1; r >= 0; r--) pushRow(null);
    writeHeights();

    resize(opts.width, opts.height, opts.dpr);
  }

  function resize(width, height, dpr) {
    renderer.setPixelRatio(dpr);
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.fov = camera.aspect < 1 ? 72 : 55;
    camera.updateProjectionMatrix();
  }

  /** Shift history one row toward the camera and add a new ridge at the horizon. */
  function pushRow(d) {
    heights.copyWithin(COLS, 0, (ROWS - 1) * COLS);
    const spec = d?.spectrum;
    const n = spec ? spec.length : 0;
    rowCounter++;
    for (let c = 0; c < COLS; c++) {
      const base = 0.35 + noise(c * 0.11, rowCounter * 0.09) * 1.6 + noise(c * 0.37, rowCounter * 0.31) * 0.4;
      let h = base * (0.3 + colValley[c]);
      if (spec) {
        const x = colSpec[c] * (n - 1);
        const i = Math.floor(x), f = x - i;
        const s = spec[i] * (1 - f) + spec[Math.min(n - 1, i + 1)] * f;
        h += colValley[c] * Math.pow(s, 1.5) * 11;
      }
      // blend with the previous ridge so the land stays smooth
      heights[c] = heights[COLS + c] ? heights[COLS + c] * 0.35 + h * 0.65 : h;
    }
  }

  function writeHeights() {
    const pos = geo.attributes.position.array;
    for (let i = 0; i < ROWS * COLS; i++) pos[i * 3 + 1] = heights[i];
    geo.attributes.position.needsUpdate = true;
  }

  function update(d, dt) {
    dt = Math.min(dt, 0.1);
    t += dt;

    // scroll: steady, a touch faster when it's loud
    const target = 9 + d.volume * 7;
    rate += (target - rate) * lerpRate(1.5, dt);
    progress += rate * dt;
    let shifted = false;
    while (progress >= 1) {
      progress -= 1;
      pushRow(d);
      shifted = true;
    }
    if (shifted) writeHeights();
    mesh.position.z = progress * ROW_SPACING;

    mesh.material.uniforms.uGlow.value = d.volume * 0.6 + d.beatPulse * 0.4;
    sky.material.uniforms.uSunGlow.value = d.bass;

    // slow, smooth camera drift
    lift += (d.volume - lift) * lerpRate(0.6, dt);
    const sway = Math.sin(t * 0.06);
    camera.position.set(sway * 3, 4.4 + Math.sin(t * 0.045) * 0.6 + lift * 0.8, 8);
    camera.lookAt(Math.sin(t * 0.06 + 0.7) * 2.2, 2.6 + lift * 0.5, -40);
    camera.rotation.z += sway * -0.025;
    sky.position.copy(camera.position);

    renderer.render(scene, camera);
  }

  function dispose() {
    disposeAll(scene, renderer);
    renderer = scene = camera = mesh = sky = geo = null;
  }

  return { init, resize, update, dispose };
}
