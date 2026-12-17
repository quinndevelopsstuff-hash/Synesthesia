// ─────────────────────────────────────────────
// Synesthesia — app entry: onboarding flow + hand-off to immersive mode.
// ─────────────────────────────────────────────

import { AudioEngine } from './audio.js';
import { Stage } from './stage.js';
import { FakeSignal } from './fake-signal.js';
import { Immersive } from './immersive.js';
import { PRESETS, getPreset, loadPreset } from './presets/index.js';
import { $, $$, formatTime, wait } from './util.js';

const AUDIO_EXT = /\.(mp3|m4a|aac|wav|wave|aif|aiff|flac|ogg|oga|opus|weba|caf)$/i;
const VIDEO_EXT = /\.(mp4|m4v|mov|webm|ogv|3gp)$/i;

const state = {
  step: 0,
  file: null,
  preset: 'halo',
};

const media = $('#media');
const engine = new AudioEngine(media);

const stageEl = $('#stage');
const stage = new Stage(stageEl, (dt) => engine.analyze(dt));

const onboarding = $('#onboarding');
const steps = $$('.step', onboarding);

const immersive = new Immersive({
  engine,
  stageEl,
  onPreset: (id) => {
    const previous = stage.presetId;
    state.preset = id;
    stage.setPreset(id).catch((err) => {
      console.error(err);
      // Couldn't load (offline / no WebGL): stay on what's playing.
      state.preset = previous;
      immersive.setPreset(previous);
      immersive.toast(`Couldn't load ${getPreset(id).name}. Check your connection.`);
    });
  },
  onNewFile: () => exitImmersive(),
});

// ───────────── Step navigation ─────────────

function goTo(index) {
  state.step = index;
  steps.forEach((el, i) => {
    el.classList.toggle('is-active', i === index);
    el.classList.toggle('is-before', i < index);
    el.setAttribute('aria-hidden', String(i !== index));
    el.inert = i !== index;
  });
  if (index === 1) startPreviews(); else stopPreviews();
  if (index === 2) prepareStart();
}

$$('[data-back]').forEach((b) => b.addEventListener('click', () => goTo(Math.max(0, state.step - 1))));

// ───────────── Step 1: Drop ─────────────

const dropzone = $('#dropzone');
const fileInput = $('#file-input');
const fileInfo = $('#file-info');
const fileName = $('#file-name');
const fileDuration = $('#file-duration');
const fileNote = $('#file-note');
const dropError = $('#drop-error');
const toStyle = $('#to-style');

function isPlayable(file) {
  if (!file) return false;
  if (file.type.startsWith('audio/') || file.type.startsWith('video/')) return true;
  return AUDIO_EXT.test(file.name) || VIDEO_EXT.test(file.name);
}

async function acceptFile(file) {
  dropError.textContent = '';
  if (!isPlayable(file)) {
    dropError.textContent = "That doesn't look like an audio or video file.";
    return;
  }
  state.file = null;
  toStyle.disabled = true;
  fileName.textContent = file.name;
  fileDuration.textContent = 'Loading…';
  fileNote.hidden = !(file.type.startsWith('video/') || VIDEO_EXT.test(file.name));
  fileInfo.hidden = false;
  dropzone.classList.add('has-file');

  try {
    const { duration } = await engine.load(file);
    state.file = file;
    fileDuration.textContent = duration ? formatTime(duration) : 'Ready';
    toStyle.disabled = false;
    toStyle.focus({ preventScroll: true });
  } catch (err) {
    fileInfo.hidden = true;
    dropzone.classList.remove('has-file');
    dropError.textContent = err.message;
  }
}

function resetDrop() {
  state.file = null;
  fileInput.value = '';
  fileInfo.hidden = true;
  dropzone.classList.remove('has-file', 'is-dragover');
  dropError.textContent = '';
  toStyle.disabled = true;
}

fileInput.addEventListener('change', () => acceptFile(fileInput.files[0]));

dropzone.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fileInput.click(); }
});

// Drag & drop: the whole window is a target while step 1 is showing.
let dragDepth = 0;
window.addEventListener('dragenter', (e) => {
  if (state.step !== 0 || !onboardingVisible()) return;
  e.preventDefault();
  dragDepth++;
  dropzone.classList.add('is-dragover');
});
window.addEventListener('dragleave', () => {
  dragDepth = Math.max(0, dragDepth - 1);
  if (!dragDepth) dropzone.classList.remove('is-dragover');
});
window.addEventListener('dragover', (e) => {
  e.preventDefault(); // otherwise the browser navigates to the file
  if (e.dataTransfer) e.dataTransfer.dropEffect = state.step === 0 && onboardingVisible() ? 'copy' : 'none';
});
window.addEventListener('drop', (e) => {
  e.preventDefault();
  dragDepth = 0;
  dropzone.classList.remove('is-dragover');
  if (state.step !== 0 || !onboardingVisible()) return;
  const file = e.dataTransfer?.files?.[0];
  if (file) acceptFile(file);
});

toStyle.addEventListener('click', () => { if (state.file) goTo(1); });

// ───────────── Step 2: Style ─────────────

const cardsEl = $('#cards');
const previews = new Map(); // id → { stage, signal }

PRESETS.forEach((p, i) => {
  const card = document.createElement('button');
  card.className = 'card';
  card.dataset.preset = p.id;
  card.setAttribute('role', 'radio');
  card.disabled = !p.available;
  card.innerHTML = `
    <div class="card-preview">${p.available ? '' : '<span class="card-soon">Coming soon</span>'}</div>
    <span class="card-body">
      <span class="card-name">${p.name}</span>
      <span class="card-tagline">${p.tagline}</span>
    </span>
    <span class="card-check" aria-hidden="true">
      <svg viewBox="0 0 24 24" width="14" height="14"><path d="m5 12.5 4.5 4.5L19 7.5" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>
    </span>`;
  card.addEventListener('click', () => selectPreset(p.id));
  cardsEl.appendChild(card);

  if (p.available) {
    const signal = new FakeSignal({ seed: i * 3, bpm: 112 + i * 8 });
    const stage = new Stage(card.querySelector('.card-preview'), (dt) => signal.update(dt), { preview: true });
    previews.set(p.id, { stage, ready: false });
  }
});

function selectPreset(id) {
  if (!getPreset(id)?.available) return;
  state.preset = id;
  $$('.card', cardsEl).forEach((c) => {
    const on = c.dataset.preset === id;
    c.classList.toggle('is-selected', on);
    c.setAttribute('aria-checked', String(on));
  });
}
selectPreset(state.preset);

function startPreviews() {
  for (const [id, pv] of previews) {
    if (!pv.ready) {
      pv.ready = true;
      pv.stage.setPreset(id).catch(console.error);
    }
    pv.stage.start();
  }
}
function stopPreviews() {
  // Dispose (not just pause) so preview WebGL contexts are released.
  for (const pv of previews.values()) {
    pv.stage.stop();
    pv.stage.clear();
    pv.ready = false;
  }
}

$('#to-start').addEventListener('click', () => goTo(2));

// ───────────── Step 3: Start ─────────────

const startBtn = $('#start-btn');
const startSummary = $('#start-summary');

function prepareStart() {
  const p = getPreset(state.preset);
  startSummary.innerHTML = '';
  const strong = document.createElement('strong');
  strong.textContent = p.name;
  startSummary.append(strong, ` · ${state.file?.name ?? ''}`);
  // Warm the preset module so the visual appears instantly.
  loadPreset(state.preset).catch(() => {});
}

startBtn.addEventListener('click', () => {
  if (!state.file) { goTo(0); return; }
  // Inside the user gesture: create/resume the AudioContext and start playback (iOS requirement).
  engine.start().catch((err) => console.warn('Playback did not start automatically:', err));
  startBtn.classList.add('is-launching');
  enterImmersive();
});

// ───────────── Immersive hand-off ─────────────

const onboardingVisible = () => !onboarding.hidden;

async function enterImmersive() {
  stopPreviews();
  try {
    await stage.setPreset(state.preset);
  } catch (err) {
    console.error(err);
    if (state.preset !== 'halo') {
      immersive.toast(`Couldn't load ${getPreset(state.preset).name}. Showing Halo instead.`);
      state.preset = 'halo';
      await stage.setPreset('halo');
    }
  }
  stage.start();
  stageEl.classList.add('is-visible');
  onboarding.classList.add('is-leaving');
  immersive.show(state.file.name, state.preset);
  await wait(900);
  if (onboarding.classList.contains('is-leaving')) onboarding.hidden = true;
}

async function exitImmersive() {
  engine.pause();
  immersive.hide();
  stageEl.classList.remove('is-visible');
  resetDrop();
  startBtn.classList.remove('is-launching');
  goTo(0);
  onboarding.hidden = false;
  // next frame so the fade-in transition runs
  requestAnimationFrame(() => requestAnimationFrame(() => onboarding.classList.remove('is-leaving')));
  await wait(1200);
  if (!stageEl.classList.contains('is-visible')) stage.stop();
}

goTo(0);
