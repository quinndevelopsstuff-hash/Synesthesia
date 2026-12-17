// ─────────────────────────────────────────────
// Preset registry.
//
// Every preset module's default export is a factory: create() → instance with
//   init(container, { width, height, dpr, preview })  – build canvas/resources inside `container`
//   resize(width, height, dpr)                       – CSS pixels + capped device pixel ratio
//   update(audioData, dt)                            – draw one frame (dt in seconds)
//   dispose()                                        – free everything, remove the canvas
// To add a preset: write a module with that shape and add an entry below.
// ─────────────────────────────────────────────

export const PRESETS = [
  {
    id: 'halo',
    name: 'Halo',
    tagline: 'Clean & minimal',
    available: true,
    load: () => import('./halo.js'),
  },
  {
    id: 'warp',
    name: 'Warp',
    tagline: 'Neon & trippy',
    available: true,
    load: () => import('./warp.js'),
  },
  {
    id: 'terrain',
    name: 'Terrain',
    tagline: 'Cinematic 3D',
    available: true,
    load: () => import('./terrain.js'),
  },
];

export const getPreset = (id) => PRESETS.find((p) => p.id === id);

const cache = new Map();

/** Load (and cache) a preset module without creating an instance. */
export function loadPreset(id) {
  const meta = getPreset(id);
  if (!meta || !meta.available) return Promise.reject(new Error(`Preset "${id}" is not available yet.`));
  if (!cache.has(id)) {
    // Don't cache a failed load (e.g. the CDN was unreachable) so it can be retried.
    cache.set(id, meta.load().catch((err) => { cache.delete(id); throw err; }));
  }
  return cache.get(id);
}

/** Load a preset module and return a fresh instance. */
export async function createPreset(id) {
  const mod = await loadPreset(id);
  return mod.default();
}
