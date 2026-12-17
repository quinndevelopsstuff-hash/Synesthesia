# Synesthesia

Turn any song into light. Drop in an audio or video file, pick a style, and Synesthesia plays a full-screen visual that moves with the music.

Your file never leaves your device. It plays from a local `blob:` URL and nothing is uploaded.

> **Status:** Phase 2. All three presets (**Halo**, **Warp**, **Terrain**) are built and switching between them crossfades. The Phase 3 polish is next.

## Run locally

It's a static site with no build step. Serve the folder with any static server, because ES modules don't load from `file://`:

```bash
python3 -m http.server 8000
```

Then open http://localhost:8000.

## Project layout

```
index.html              markup, PWA meta tags, Three.js import map
manifest.webmanifest    Home Screen / PWA manifest
css/style.css           all styles
icons/                  app icons
js/app.js               onboarding flow and hand-off to immersive mode
js/audio.js             Web Audio pipeline and per-frame analysis
js/stage.js             render loop and preset host (also used for card previews)
js/immersive.js         control bar, auto-hide, keyboard shortcuts, fullscreen, end of song
js/fake-signal.js       procedural audio signal for the style-card previews
js/presets/index.js     preset registry
js/presets/halo.js      Halo: 2D canvas ring
js/presets/warp.js      Warp: Three.js neon tunnel
js/presets/terrain.js   Terrain: Three.js wireframe landscape
js/presets/three-utils.js  shared renderer / disposal helpers
```

Three.js (r170) loads from jsDelivr through the import map in `index.html`, so Warp and Terrain need a network connection the first time they load.

## Keyboard (desktop)

| Key | Action |
| --- | --- |
| Space | Play / pause |
| F | Fullscreen |
| 1 / 2 / 3 | Switch preset |
| ← / → | Seek 5 s |

Full deploy steps will be added in Phase 3.
