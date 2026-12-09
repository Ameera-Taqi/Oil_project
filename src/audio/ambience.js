import * as THREE from 'three';
import { mulberry32 } from '../environment/noise.js';
import { WIND } from '../environment/wind.js';

/**
 * Procedural site audio (no audio files). Nothing is created before a user
 * gesture: the AudioContext is built on the first click / key press (or the
 * Enter VR click). Sources:
 *   wind        non-positional ambient bed, gain follows the shared wind gusts
 *   pumpjacks   positional, one per unit, loop length = one stroke, synced to its animation phase
 *   process     positional hum/flow at the gathering-centre pumps and separators
 *   electrical  positional transformer hum at the GC-1 electrical skid
 *   flare       positional combustion roar at the flare tip, loudness follows flame size
 */

const TAU = Math.PI * 2;

function onePole(data, cutoff, sr, high = false) {
  const a = Math.exp((-TAU * cutoff) / sr);
  let y = 0;
  for (let i = 0; i < data.length; i++) {
    const x = data[i];
    y = (1 - a) * x + a * y;
    data[i] = high ? x - y : y;
  }
  return data;
}

function band(src, lo, hi, sr) {
  return onePole(onePole(Float32Array.from(src), hi, sr), lo, sr, true);
}

function noise(n, rnd) {
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) out[i] = rnd() * 2 - 1;
  return out;
}

function brown(n, rnd) {
  const out = new Float32Array(n);
  let v = 0;
  for (let i = 0; i < n; i++) {
    v = (v + (rnd() * 2 - 1) * 0.02) * 0.998;
    out[i] = v * 3.5;
  }
  return out;
}

function normalize(data, peak = 0.9) {
  let m = 1e-6;
  for (const v of data) m = Math.max(m, Math.abs(v));
  for (let i = 0; i < data.length; i++) data[i] *= peak / m;
  return data;
}

/** Make a buffer loop seamlessly by cross-fading the extra tail into the head. */
function toLoop(ctx, data, loopLen, fade) {
  const out = new Float32Array(loopLen);
  out.set(data.subarray(0, loopLen));
  for (let i = 0; i < fade; i++) {
    const t = i / fade;
    out[i] = out[i] * Math.sqrt(t) + data[loopLen + i] * Math.sqrt(1 - t);
  }
  const buf = ctx.createBuffer(1, loopLen, ctx.sampleRate);
  buf.copyToChannel(out, 0);
  return buf;
}

function windBuffer(ctx) {
  const sr = ctx.sampleRate;
  const len = Math.round(sr * 12);
  const fade = Math.round(sr * 1.5);
  const rnd = mulberry32(3);
  const n = len + fade;
  const low = onePole(brown(n, rnd), 380, sr);
  const hiss = band(noise(n, rnd), 900, 3500, sr);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const t = i / sr;
    const swell = 0.6 + 0.4 * Math.sin((t / 12) * TAU * 2 + Math.sin(t * 0.9));
    out[i] = low[i] * swell + hiss[i] * 0.05 * swell * swell;
  }
  return toLoop(ctx, normalize(out, 0.8), len, fade);
}

/** One pumping stroke: motor/gearbox hum + belt flutter, load swell, clunks at the reversals. */
function pumpjackBuffer(ctx, cycle, reversals) {
  const sr = ctx.sampleRate;
  const len = Math.round(sr * cycle);
  const fade = Math.round(sr * 0.25);
  const n = len + fade;
  const rnd = mulberry32(11);
  const out = new Float32Array(n);
  const rumble = onePole(brown(n, rnd), 160, sr);
  const grit = band(noise(n, rnd), 300, 1400, sr);
  for (let i = 0; i < n; i++) {
    const t = i / sr;
    const ph = (t / cycle) % 1;
    const load = 0.75 + 0.25 * Math.sin(ph * TAU - 0.6);
    const hum = Math.sin(TAU * 100 * t) * 0.5 + Math.sin(TAU * 200 * t) * 0.18 + Math.sin(TAU * 300 * t) * 0.08;
    const belt = 0.7 + 0.3 * Math.sin(TAU * 11.5 * t);
    out[i] = hum * 0.14 * load + rumble[i] * 0.45 * load * belt + grit[i] * 0.05 * load;
  }
  // stroke reversal: dull clunk in the bearings and a short metallic ring
  for (const r of reversals) {
    const start = Math.round(r * len);
    const dur = Math.round(sr * 0.5);
    const thud = onePole(noise(dur, rnd), 260, sr);
    for (let k = 0; k < dur; k++) {
      const i = (start + k) % n;
      const e = Math.exp(-k / (sr * 0.06));
      const ring = (Math.sin(TAU * 820 * k / sr) * 0.5 + Math.sin(TAU * 1310 * k / sr) * 0.3) * Math.exp(-k / (sr * 0.03));
      out[i] += thud[k] * 2.4 * e + ring * 0.08;
    }
    // friction creak on the way up the stroke
    const cs = Math.round((r + 0.18) * len);
    const cd = Math.round(sr * 0.45);
    for (let k = 0; k < cd; k++) {
      const i = (cs + k) % n;
      const env = Math.sin((k / cd) * Math.PI) ** 2;
      const f = 420 + 160 * (k / cd);
      out[i] += Math.sin(TAU * f * k / sr + Math.sin(TAU * 31 * k / sr) * 2) * 0.035 * env;
    }
  }
  return toLoop(ctx, normalize(out, 0.85), len, fade);
}

function processBuffer(ctx) {
  const sr = ctx.sampleRate;
  const len = Math.round(sr * 8);
  const fade = Math.round(sr * 1);
  const n = len + fade;
  const rnd = mulberry32(21);
  const flow = band(noise(n, rnd), 500, 2200, sr);
  const rumble = onePole(brown(n, rnd), 120, sr);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const t = i / sr;
    const motor = Math.sin(TAU * 49.6 * t) * 0.3 + Math.sin(TAU * 99.2 * t) * 0.25 + Math.sin(TAU * 1488 * t) * 0.015;
    out[i] = motor * 0.25 + flow[i] * (0.32 + 0.05 * Math.sin(t * 1.7)) + rumble[i] * 0.5;
  }
  return toLoop(ctx, normalize(out, 0.8), len, fade);
}

function humBuffer(ctx) {
  const sr = ctx.sampleRate;
  const len = Math.round(sr * 2);
  const out = new Float32Array(len);
  for (let i = 0; i < len; i++) {
    const t = i / sr;
    out[i] = Math.sin(TAU * 100 * t) * 0.6 + Math.sin(TAU * 200 * t) * 0.25 + Math.sin(TAU * 300 * t) * 0.12 + Math.sin(TAU * 400 * t) * 0.05;
  }
  const buf = ctx.createBuffer(1, len, sr);
  buf.copyToChannel(normalize(out, 0.7), 0);
  return buf;
}

function flareBuffer(ctx) {
  const sr = ctx.sampleRate;
  const len = Math.round(sr * 10);
  const fade = Math.round(sr * 1.5);
  const n = len + fade;
  const rnd = mulberry32(31);
  const roar = onePole(brown(n, rnd), 220, sr);
  const jet = band(noise(n, rnd), 700, 2600, sr);
  const flutter = onePole(noise(n, rnd), 6, sr);
  normalize(flutter, 1);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) out[i] = roar[i] * (0.8 + 0.35 * flutter[i]) + jet[i] * 0.1;
  return toLoop(ctx, normalize(out, 0.85), len, fade);
}

/** Phases (0..1) of the rod-string top and bottom in the pumpjack clip, for the clunk cues. */
function strokeReversals(clip) {
  const track = clip?.tracks.find((t) => /RodString.*position/.test(t.name));
  if (!track) return [0, 0.5];
  let lo = 0;
  let hi = 0;
  for (let i = 0; i < track.times.length; i++) {
    if (track.values[i * 3 + 1] < track.values[lo * 3 + 1]) lo = i;
    if (track.values[i * 3 + 1] > track.values[hi * 3 + 1]) hi = i;
  }
  return [track.times[lo] / clip.duration, track.times[hi] / clip.duration];
}

const VOLUME_KEY = 'ecooil.volume';
const FADE = 0.35; // s, time constant for mute / unmute / volume ramps

export function createAmbience({ camera, renderer, scene, emitters, clip, flare, getTime, mount = null }) {
  let listener = null;
  let started = false;
  let muted = false;
  let volume = THREE.MathUtils.clamp(parseFloat(localStorage.getItem(VOLUME_KEY) ?? '0.7'), 0, 1);
  if (!Number.isFinite(volume)) volume = 0.7;
  const sources = { wind: null, pumpjacks: [], flare: null, other: [] };

  // standalone panel, or controls placed into a host element (the presentation overlay)
  const panel = mount ?? document.createElement('div');
  if (!mount) {
    panel.id = 'sound-panel';
    Object.assign(panel.style, {
      position: 'fixed', left: '12px', bottom: '12px', zIndex: 10, display: 'flex', alignItems: 'center', gap: '10px',
      padding: '6px 10px', borderRadius: '6px', border: '1px solid rgba(255,255,255,0.35)', background: 'rgba(8,12,20,0.72)',
      color: '#d6e2ee', font: '13px/1.2 system-ui, sans-serif',
    });
  }
  const button = document.createElement('button');
  button.id = 'sound-toggle';
  if (!mount) {
    Object.assign(button.style, {
      padding: '2px 4px', border: 'none', background: 'transparent', color: 'inherit', font: 'inherit', cursor: 'pointer',
    });
  }
  const slider = document.createElement('input');
  slider.id = 'sound-volume';
  slider.type = 'range';
  slider.min = '0';
  slider.max = '100';
  slider.value = String(Math.round(volume * 100));
  slider.title = 'Master volume';
  slider.setAttribute('data-tip', 'Adjust master ambient volume');
  slider.setAttribute('aria-label', 'Master volume');
  if (!mount) slider.style.width = '96px';
  panel.append(button, slider);
  if (!mount) document.body.appendChild(panel);
  const label = () => {
    if (mount) {
      button.textContent = !started ? 'Sound off' : muted ? 'Muted' : 'Sound on';
      const tip = !started ? 'Enable ambient sound (M)' : muted ? 'Unmute ambient sound (M)' : 'Mute ambient sound (M)';
      button.title = tip;
      button.setAttribute('data-tip', tip);
    } else {
      button.textContent = !started ? 'Sound: off (click to enable)' : muted ? 'Sound: muted (M)' : 'Sound: on (M to mute)';
      button.setAttribute('data-tip', button.textContent);
    }
    button.setAttribute('aria-pressed', String(started && !muted));
    slider.style.opacity = started && !muted ? '1' : '0.5';
  };
  label();

  /** Ramp the master gain smoothly (no clicks): target is 0 when muted, else the volume. */
  function applyGain() {
    if (!listener) return;
    const g = listener.gain.gain;
    const now = listener.context.currentTime;
    g.cancelScheduledValues(now);
    g.setValueAtTime(g.value, now);
    g.setTargetAtTime(muted ? 0 : volume, now, FADE / 3);
  }

  const cycle = clip?.duration ?? 6;

  function positional(buffer, position, { ref = 5, rolloff = 1, volume = 1, model = 'HRTF' } = {}) {
    const a = new THREE.PositionalAudio(listener);
    a.setBuffer(buffer);
    a.setLoop(true);
    a.setRefDistance(ref);
    a.setRolloffFactor(rolloff);
    a.setDistanceModel('inverse');
    a.setVolume(volume);
    a.panner.panningModel = model;
    a.position.copy(position);
    scene.add(a);
    return a;
  }

  function syncPumpjacks() {
    const t = getTime();
    for (const { audio, speed, phase } of sources.pumpjacks) {
      if (audio.isPlaying) audio.stop();
      audio.offset = (((t * speed) / cycle + phase) % 1) * cycle;
      audio.play();
    }
  }

  function start() {
    if (started) return;
    started = true;
    listener = new THREE.AudioListener();
    camera.add(listener);
    const ctx = listener.context;
    if (ctx.state === 'suspended') ctx.resume();
    // fade in from silence instead of starting at full level
    listener.gain.gain.setValueAtTime(0, ctx.currentTime);

    sources.wind = new THREE.Audio(listener);
    sources.wind.setBuffer(windBuffer(ctx));
    sources.wind.setLoop(true);
    sources.wind.setVolume(0.18);
    sources.wind.play();

    const pj = pumpjackBuffer(ctx, cycle, strokeReversals(clip));
    for (const e of emitters.pumpjacks) {
      const audio = positional(pj, e.position, { ref: 3, rolloff: 1.4, volume: 0.9 });
      audio.setPlaybackRate(e.speed);
      sources.pumpjacks.push({ audio, speed: e.speed, phase: e.phase });
    }
    syncPumpjacks();

    const proc = processBuffer(ctx);
    for (const p of emitters.process) sources.other.push(positional(proc, p, { ref: 6, rolloff: 1.1, volume: 0.6 }));
    const hum = humBuffer(ctx);
    if (emitters.electrical[0]) sources.other.push(positional(hum, emitters.electrical[0], { ref: 1.5, rolloff: 1.8, volume: 0.35, model: 'equalpower' }));
    for (const s of sources.other) s.play();

    sources.flare = positional(flareBuffer(ctx), flare.position, { ref: 22, rolloff: 1, volume: 0.9 });
    sources.flare.play();
    setMuted(muted);
    label();
  }

  function setMuted(v) {
    muted = v;
    applyGain();
    label();
  }

  function setVolume(v) {
    volume = THREE.MathUtils.clamp(v, 0, 1);
    localStorage.setItem(VOLUME_KEY, volume.toFixed(2));
    slider.value = String(Math.round(volume * 100));
    applyGain();
  }

  function toggle() {
    if (!started) start();
    else setMuted(!muted);
  }

  button.addEventListener('click', (e) => {
    e.stopPropagation();
    toggle();
  });
  slider.addEventListener('input', (e) => {
    e.stopPropagation();
    setVolume(slider.valueAsNumber / 100);
    if (!started) start();
    else if (muted && volume > 0) setMuted(false);
  });
  // keep orbit controls from reacting to slider drags
  for (const ev of ['pointerdown', 'wheel']) slider.addEventListener(ev, (e) => e.stopPropagation());
  window.addEventListener('keydown', (e) => {
    if (e.key === 'm' || e.key === 'M') toggle();
  });
  // Entering VR is a user gesture: start audio there, since the DOM button is not reachable in the headset.
  document.addEventListener('click', (e) => {
    if (e.target?.id === 'VRButton') start();
  }, true);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && started) syncPumpjacks();
  });

  let lastY = false;
  return {
    get started() {
      return started;
    },
    get muted() {
      return muted;
    },
    get status() {
      if (!started) return 'off (click / M)';
      return muted ? 'muted' : `on  volume ${Math.round(volume * 100)}%`;
    },
    toggle,
    setVolume,
    update() {
      const session = renderer.xr.getSession();
      if (session) {
        for (const src of session.inputSources) {
          if (src.handedness !== 'left' || !src.gamepad) continue;
          const pressed = !!src.gamepad.buttons[5]?.pressed;
          if (pressed && !lastY) toggle();
          lastY = pressed;
        }
      }
      if (!started) return;
      sources.wind.setVolume(0.08 + 0.2 * WIND.strength);
      sources.flare.setVolume(0.35 + 0.05 * flare.length);
    },
  };
}
