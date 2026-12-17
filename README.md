# Synesthesia

Turn any song into light. Drop in an audio or video file, pick a style, and Synesthesia plays a full-screen visual that moves with the music.

Your file never leaves your device. It plays from a local `blob:` URL and nothing is uploaded.

> **Status:** Phase 1. The onboarding, the audio pipeline, immersive mode and the **Halo** preset are built. **Warp** and **Terrain** are coming next.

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
js/presets/halo.js      Halo preset
```

## Keyboard (desktop)

| Key | Action |
| --- | --- |
| Space | Play / pause |
| F | Fullscreen |
| 1 / 2 / 3 | Switch preset |
| ← / → | Seek 5 s |

Full deploy steps will be added in Phase 3.
