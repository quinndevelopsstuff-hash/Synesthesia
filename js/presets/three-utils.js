// Shared helpers for the Three.js presets.

import * as THREE from 'three';

/** A WebGL renderer whose canvas fills `container`. Throws if WebGL is unavailable. */
export function createRenderer(container, { width, height, dpr, preview }) {
  const renderer = new THREE.WebGLRenderer({
    antialias: !preview && dpr < 2, // at 2× the pixels are small enough without MSAA
    alpha: false,
    powerPreference: 'high-performance',
    preserveDrawingBuffer: false,
  });
  renderer.setClearColor(0x000000, 1);
  renderer.setPixelRatio(dpr);
  renderer.setSize(width, height, false);
  container.appendChild(renderer.domElement);
  return renderer;
}

/**
 * Hex colour → raw Vector3 (no colour-space conversion).
 * Our ShaderMaterials write colours straight to the screen, so we keep sRGB values as-is.
 */
export function hexVec(hex) {
  const n = typeof hex === 'string' ? parseInt(hex.replace('#', ''), 16) : hex;
  return new THREE.Vector3(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
}

/** Free every geometry, material and texture in a scene, then the renderer and its GL context. */
export function disposeAll(scene, renderer, extra = []) {
  scene?.traverse((obj) => {
    obj.geometry?.dispose();
    const mats = Array.isArray(obj.material) ? obj.material : obj.material ? [obj.material] : [];
    for (const m of mats) {
      for (const v of Object.values(m.uniforms ?? {})) v?.value?.isTexture && v.value.dispose();
      m.dispose();
    }
  });
  for (const x of extra) x?.dispose?.();
  if (renderer) {
    renderer.dispose();
    renderer.forceContextLoss(); // release the context now; iOS caps how many can exist
    renderer.domElement.width = renderer.domElement.height = 0;
    renderer.domElement.remove();
  }
}

export const lerpRate = (rate, dt) => 1 - Math.exp(-rate * dt);
