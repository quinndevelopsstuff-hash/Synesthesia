# Synesthesia

Turn any song into light. Drop in an audio or video file, pick a style, press Start, and Synesthesia plays a full-screen visual that moves with the music.

**Your file never leaves your device.** It plays from a local `blob:` URL. Nothing is uploaded and there is no backend. For video files only the sound is used; the picture is never shown.

## Styles

| | Style | What it does |
| --- | --- | --- |
| 1 | **Halo** (clean & minimal) | A thin glowing ring on black. The bass makes it breathe, the treble adds a fine flickering edge, and beats release faint echo rings. Uses a 2D canvas. |
| 2 | **Warp** (neon & trippy) | You fly down a bending neon tunnel. Speed follows the energy and the beat, colour follows the dominant pitch, and beats send ripples down the tunnel. Uses Three.js. |
| 3 | **Terrain** (cinematic 3D) | A wireframe landscape built from the recent frequencies, rolling toward a golden-hour horizon. Loud moments rise into mountains. Uses Three.js. |

Switching styles mid-song crossfades between them.

## Controls

Move the mouse or tap the screen to bring back the control bar. It fades out again after about 2.5 seconds. On a phone, tapping the visual while the bar is showing hides it.

| Key (desktop) | Action |
| --- | --- |
| Space | Play / pause (or play again at the end) |
| F | Fullscreen (where supported) |
| 1 / 2 / 3 | Halo / Warp / Terrain |
| ← / → | Seek 5 seconds |

## Run locally

It's a static site with no build step and no npm. Serve the folder with any static server, because ES modules don't load from `file://`:

```bash
python3 -m http.server 8000
```

Then open http://localhost:8000.

To try it on an iPhone, the easiest route is deploying to Vercel (below) and opening the preview URL.

## Deploy to Vercel

The repo is served exactly as it is. There's no framework, no build command and no output directory.

### Option A: Vercel dashboard

1. Push this repo to GitHub.
2. In Vercel, choose **Add New… → Project** and import the `synesthesia` repository.
3. Under **Framework Preset** choose **Other**. Leave **Build Command** and **Output Directory** empty, and leave **Root Directory** as `./`.
4. Click **Deploy**.

After that, every push to the default branch deploys to production, and every other branch or pull request gets its own preview URL.

### Option B: Vercel CLI

Install the CLI once:

```bash
npm i -g vercel
```

Deploy a preview from the repo root (the first run links the folder to a Vercel project):

```bash
vercel
```

Then deploy to production:

```bash
vercel --prod
```

### On the iPhone

Open the deployed URL in Safari, tap **Share → Add to Home Screen**, and launch Synesthesia from the new icon. It opens without Safari's address bar. The PWA tags (`apple-mobile-web-app-capable`, `viewport-fit=cover`, theme colour, manifest) and safe-area insets keep it edge to edge, with the controls clear of the notch and home indicator. iPhone Safari has no Fullscreen API, so the fullscreen button is hidden there. Adding to the Home Screen is the iPhone's full-screen mode.

## How it works

```
<video playsinline> (hidden) ─▶ MediaElementSourceNode ─▶ AnalyserNode ─▶ speakers
                                                              │
                                              per-frame audio data object
                                                              │
                                     Stage (render loop) ─▶ preset.update(data, dt)
```

- **Audio.** A hidden `<video>` element is the source, so both audio and video files work. The `AudioContext` is created and resumed inside the Start tap, which iOS Safari requires. On iOS 16.4 and later, `navigator.audioSession.type = 'playback'` makes it play like a media app even with the silent switch on. If iOS interrupts audio (screen lock, a call), playback pauses so the picture and sound stay in sync. Tap play to continue.
- **Analysis.** Every frame, each preset gets the same object:
  - `freq`: smoothed frequency bins
  - `spectrum`: 64 log-spaced bands
  - `wave`: the waveform
  - `volume`, `bass`, `mid`, `treble`: each 0–1
  - `centroid`: the dominant pitch, 0–1
  - `beat` / `beatPulse`: a beat detector that compares bass energy with its running average, with a cooldown
- **Presets.** Each preset is a module whose default export is a factory returning `{ init(container, {width, height, dpr, preview}), resize(width, height, dpr), update(data, dt), dispose() }`. Each one draws into its own layer, so the Stage can crossfade two presets and then dispose the old one. The Three.js presets free their geometries, materials, textures and GL context when disposed.
- **Performance.**
  - The device pixel ratio is capped at 2.
  - Rendering pauses while the tab is hidden.
  - If the full-screen visual drops below about 45 fps, it steps down its render resolution automatically.
  - Card previews are torn down when you leave the style step.
  - The screen stays awake while music plays (Screen Wake Lock API, where supported).
- **Card previews.** The previews on the style cards run the real presets on a procedural fake signal (`js/fake-signal.js`), so nothing has to play yet.

## Project layout

```
index.html                 markup, PWA meta tags, Three.js import map
manifest.webmanifest       Home Screen / PWA manifest
css/style.css              all styles
icons/                     app icons (SVG + PNG)
js/app.js                  onboarding flow and hand-off to immersive mode
js/audio.js                Web Audio pipeline and per-frame analysis
js/stage.js                render loop, preset host, crossfades, adaptive quality
js/immersive.js            control bar, auto-hide, keys, fullscreen, wake lock, end of song
js/fake-signal.js          procedural signal for the card previews
js/util.js                 small helpers
js/presets/index.js        preset registry (add new presets here)
js/presets/halo.js         Halo
js/presets/warp.js         Warp
js/presets/terrain.js      Terrain
js/presets/three-utils.js  shared Three.js renderer / disposal helpers
```

### Adding a preset

1. Create `js/presets/yourpreset.js` with a default-exported factory that implements the interface above. The existing presets are short and a good starting point.
2. Add an entry to `PRESETS` in `js/presets/index.js`.

The style card, its live preview, the switcher button and the number-key shortcut all come from that list. Keys go up to 3 at the moment; extend `_onKey` in `immersive.js` for more.

## Notes

- Three.js (r170) loads from jsDelivr through the import map in `index.html`. Warp and Terrain need a connection the first time they load. If one can't load, the app says so and stays on, or falls back to, Halo.
- Formats are whatever the browser can decode. MP3, M4A/AAC, WAV, MP4 and MOV (H.264/AAC) work in Safari and Chrome.
