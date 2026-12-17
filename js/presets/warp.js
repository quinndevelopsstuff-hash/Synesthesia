// ─────────────────────────────────────────────
// Warp — neon & trippy.
// Flying down a bending neon tunnel. Speed follows the energy and the beat,
// colour follows the dominant pitch, every beat sends a bright ripple
// racing away down the tunnel. Three.js + one ShaderMaterial.
// ─────────────────────────────────────────────

import * as THREE from 'three';
import { createRenderer, disposeAll, lerpRate } from './three-utils.js';

const LENGTH = 90;
const RADIUS = 3;
const RIPPLES = 4;
const SPEC = 64;

const COMMON = /* glsl */ `
  uniform float uTime;
  uniform float uBend;
  vec2 bendAt(float d) {
    return vec2(sin(d * 0.045 + uTime * 0.31), cos(d * 0.037 + uTime * 0.23)) * d * d * 0.0028 * uBend;
  }
`;

const TUNNEL_VERT = /* glsl */ `
  ${COMMON}
  uniform float uSquash;
  uniform sampler2D uSpectrum;
  varying vec2 vUv;
  varying float vDepth;
  void main() {
    vUv = uv;
    vec3 p = position;
    float d = -p.z;
    // walls breathe inward with the bass, ripple slightly with the spectrum
    float sx = abs(uv.x * 2.0 - 1.0);
    float s = texture2D(uSpectrum, vec2(0.04 + sx * 0.7, 0.5)).r;
    p.xy *= 1.0 - uSquash * 0.16 - s * 0.06 * smoothstep(2.0, 12.0, d);
    p.xy += bendAt(max(d, 0.0));
    vDepth = d;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
  }
`;

const TUNNEL_FRAG = /* glsl */ `
  uniform float uTravel;
  uniform float uHue;
  uniform float uEnergy;
  uniform float uSpin;
  uniform float uRipple[${RIPPLES}];
  uniform float uRippleAmp[${RIPPLES}];
  uniform sampler2D uSpectrum;
  varying vec2 vUv;
  varying float vDepth;

  vec3 hsv2rgb(vec3 c) {
    vec3 p = abs(fract(c.xxx + vec3(0.0, 2.0 / 3.0, 1.0 / 3.0)) * 6.0 - 3.0);
    return c.z * mix(vec3(1.0), clamp(p - 1.0, 0.0, 1.0), c.y);
  }

  void main() {
    // rings along the tunnel
    float rz = (vDepth + uTravel) * 0.42;
    float dr = abs(fract(rz + 0.5) - 0.5);
    float wr = fwidth(rz);
    float ring = smoothstep(wr * 1.6, 0.0, dr) + exp(-dr * 14.0) * 0.4;

    // lines running down the tunnel
    float ax = (vUv.x + uSpin) * 18.0;
    float da = abs(fract(ax + 0.5) - 0.5);
    float wa = fwidth(ax);
    float lines = smoothstep(wa * 1.6, 0.0, da) + exp(-da * 11.0) * 0.22;

    float sx = abs(vUv.x * 2.0 - 1.0);
    float spec = texture2D(uSpectrum, vec2(0.04 + sx * 0.7, 0.5)).r;

    float hue = uHue + vDepth * 0.006 + sx * 0.06;
    vec3 colA = hsv2rgb(vec3(hue, 0.85, 1.0));
    vec3 colB = hsv2rgb(vec3(hue + 0.17, 0.75, 1.0));

    float ripple = 0.0;
    for (int i = 0; i < ${RIPPLES}; i++) {
      float d = vDepth - uRipple[i];
      ripple += exp(-d * d * 0.06) * uRippleAmp[i];
    }

    vec3 c = colA * ring * (0.35 + spec * 1.5 + uEnergy * 0.6)
           + colB * lines * (0.22 + spec * 0.9);
    c += mix(colA, vec3(1.0), 0.45) * ripple * (0.15 + ring * 1.2 + lines * 0.8);
    c += colA * 0.035;

    float fade = exp(-vDepth * 0.042);
    float nearFade = smoothstep(0.0, 2.5, vDepth);
    gl_FragColor = vec4(c * fade * nearFade, 1.0);
  }
`;

const GLOW_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
`;
const GLOW_FRAG = /* glsl */ `
  uniform vec3 uColor;
  uniform float uIntensity;
  varying vec2 vUv;
  void main() {
    float d = length(vUv - 0.5) * 2.0;
    float g = exp(-d * d * 5.0) * uIntensity;
    gl_FragColor = vec4(uColor * g, 1.0);
  }
`;

// keep in sync with bendAt() in the shader
const bendAt = (d, t, out) => {
  const k = d * d * 0.0028;
  out.x = Math.sin(d * 0.045 + t * 0.31) * k;
  out.y = Math.cos(d * 0.037 + t * 0.23) * k;
  return out;
};

const hsl = new THREE.Color();

export default function createWarp() {
  let renderer, scene, camera, tunnel, glow, specTex;
  const specData = new Uint8Array(SPEC);
  let t = 0, travel = 0, speed = 6, hue = 0.8, spin = 0;
  const ripples = Array.from({ length: RIPPLES }, () => ({ depth: 0, amp: 0 }));
  const tmp = { x: 0, y: 0 }, tmp2 = { x: 0, y: 0 };

  function init(container, opts) {
    renderer = createRenderer(container, opts);
    scene = new THREE.Scene();
    camera = new THREE.PerspectiveCamera(75, 1, 0.05, 200);

    specTex = new THREE.DataTexture(specData, SPEC, 1, THREE.RedFormat, THREE.UnsignedByteType);
    specTex.magFilter = specTex.minFilter = THREE.LinearFilter;
    specTex.needsUpdate = true;

    const geo = new THREE.CylinderGeometry(RADIUS, RADIUS, LENGTH, 72, 180, true);
    geo.rotateX(-Math.PI / 2);          // axis along z, uv.y runs down the tunnel
    geo.translate(0, 0, -LENGTH / 2 + 1); // spans z = +1 … -(LENGTH-1)

    tunnel = new THREE.Mesh(geo, new THREE.ShaderMaterial({
      vertexShader: TUNNEL_VERT,
      fragmentShader: TUNNEL_FRAG,
      side: THREE.BackSide,
      uniforms: {
        uTime: { value: 0 },
        uBend: { value: 1 },
        uSquash: { value: 0 },
        uTravel: { value: 0 },
        uHue: { value: hue },
        uEnergy: { value: 0 },
        uSpin: { value: 0 },
        uRipple: { value: new Array(RIPPLES).fill(0) },
        uRippleAmp: { value: new Array(RIPPLES).fill(0) },
        uSpectrum: { value: specTex },
      },
    }));
    tunnel.frustumCulled = false; // vertices are moved in the shader
    scene.add(tunnel);

    // light at the end of the tunnel
    glow = new THREE.Mesh(
      new THREE.PlaneGeometry(26, 26),
      new THREE.ShaderMaterial({
        vertexShader: GLOW_VERT,
        fragmentShader: GLOW_FRAG,
        uniforms: { uColor: { value: new THREE.Vector3(1, 0.4, 1) }, uIntensity: { value: 0.3 } },
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false, // depth-tested, so the walls hide it when the tunnel bends away
      }),
    );
    scene.add(glow);

    resize(opts.width, opts.height, opts.dpr);
  }

  function resize(width, height, dpr) {
    renderer.setPixelRatio(dpr);
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.fov = camera.aspect < 1 ? 92 : 75; // wider in portrait so the walls don't crowd
    camera.updateProjectionMatrix();
  }

  function update(d, dt) {
    dt = Math.min(dt, 0.1);
    t += dt;

    // speed: energy + a kick on every beat
    const target = 5 + d.volume * 12 + d.bass * 6 + d.beatPulse * 16;
    speed += (target - speed) * lerpRate(target > speed ? 8 : 2, dt);
    travel += speed * dt;

    // colour follows pitch: low → magenta, high → cyan, plus a slow drift
    const hueTarget = 0.86 - d.centroid * 0.42 + t * 0.006;
    hue += (hueTarget - hue) * lerpRate(1.2, dt);
    spin += (0.01 + d.mid * 0.05) * dt;

    // ripples
    if (d.beat) {
      let slot = ripples[0];
      for (const r of ripples) if (r.amp < slot.amp) slot = r;
      slot.depth = 2.5;
      slot.amp = 0.6 + d.beatPulse * 0.6;
    }
    const u = tunnel.material.uniforms;
    ripples.forEach((r, i) => {
      r.depth += (22 + speed * 1.2) * dt;
      r.amp *= Math.exp(-dt * 1.1);
      if (r.depth > LENGTH) r.amp = 0;
      u.uRipple.value[i] = r.depth;
      u.uRippleAmp.value[i] = r.amp;
    });

    for (let i = 0; i < SPEC; i++) specData[i] = Math.min(255, d.spectrum[i] * 255);
    specTex.needsUpdate = true;

    u.uTime.value = t;
    u.uTravel.value = travel;
    u.uHue.value = hue;
    u.uEnergy.value = d.volume;
    u.uSquash.value = d.bass;
    u.uSpin.value = spin;

    // the far glow sits where the bent tunnel ends up
    bendAt(58, t, tmp);
    glow.position.set(tmp.x, tmp.y, -58);
    hsl.setHSL(((hue % 1) + 1) % 1, 0.9, 0.6);
    glow.material.uniforms.uColor.value.set(hsl.r, hsl.g, hsl.b);
    glow.material.uniforms.uIntensity.value = 0.25 + d.volume * 0.5 + d.beatPulse * 0.3;

    // camera looks slightly into the bend and rolls lazily
    bendAt(14, t, tmp2);
    camera.position.set(0, 0, 0);
    camera.lookAt(tmp2.x * 0.6, tmp2.y * 0.6, -14);
    camera.rotation.z += Math.sin(t * 0.13) * 0.35 + t * 0.03;

    renderer.render(scene, camera);
  }

  function dispose() {
    disposeAll(scene, renderer, [specTex]);
    renderer = scene = camera = tunnel = glow = specTex = null;
  }

  return { init, resize, update, dispose };
}
