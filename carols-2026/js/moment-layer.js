/* The big-moment takeover layer (C35, December 2026): one showpiece
   animation per event mood, keyed off `festive.moments` in the theme. The
   layer covers .ng-shell completely and opaquely for `duration_seconds`
   while the card rotation holds; the engine (nextgen-foyer.html) schedules
   moments on the mood clock, holds the dwell timer, suppresses the fly-by,
   and resumes the rotation afterwards.

   Every moment is CSS/SVG only - no per-frame JS layout - so it holds frame
   rate on the OBS browser source. Reduced motion never animates: each
   kind's markup is written so its BASE styles are the end frame (windows
   lit, cracker burst, Godiva home, video poster), with `animation: none`
   under body.motion-reduced leaving that still up for the duration. */

import { crackerHalf, crackerStarPoints, CRACKER_CONFETTI_COLOURS } from "./slide-templates.js";
import { coventrySceneMarkup, godivaSvg, skylineLighting, applySkylineLighting } from "./festive-layer.js";

export const MOMENT_KINDS = Object.freeze(["coventry-lights", "video", "great-cracker", "godiva-ride"]);
export const MOMENT_SOUNDS = Object.freeze(["sleigh-bells", "cracker-bang", "hooves", "chime", "fanfare"]);

/* `festive.audio` windows are ["HH:MM","HH:MM"] local-clock ranges; a window
   may cross midnight. Returns true when audio is enabled and `nowMs` falls
   inside a window. The caller supplies `nowMs`: this module must not invent
   evening time from the real clock under a simulated-clock page. */
export function audioWindowOpen(audio, nowMs) {
  if (audio?.enabled !== true) {
    return false;
  }
  const now = new Date(nowMs);
  const minutes = now.getHours() * 60 + now.getMinutes();
  for (const pair of audio.windows || []) {
    const [sh, sm] = String(pair[0]).split(":").map(Number);
    const [eh, em] = String(pair[1]).split(":").map(Number);
    const start = sh * 60 + sm;
    const end = eh * 60 + em;
    if (start <= end ? (minutes >= start && minutes < end)
                     : (minutes >= start || minutes < end)) {
      return true;
    }
  }
  return false;
}

// ---------------------------------------------------------------------------
// Synthesized cues (no sound files - nothing to license). Each plays through
// the shared AudioContext at the theme's `festive.audio.volume`, and each is
// under four seconds. window.__momentAudioRequests records every cue actually
// attempted so the acceptance tests can assert the gating.
// ---------------------------------------------------------------------------
let momentAudioContext = null;

function getAudioContext() {
  if (!momentAudioContext) {
    const Ctor = window.AudioContext || window.webkitAudioContext;
    if (!Ctor) {
      return null;
    }
    momentAudioContext = new Ctor();
  }
  if (momentAudioContext.state === "suspended") {
    momentAudioContext.resume().catch(() => {});
  }
  return momentAudioContext;
}

function bell(ctx, out, at, freq, seconds = 1.5, level = 0.5) {
  const osc = ctx.createOscillator();
  const overtone = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = "sine";
  osc.frequency.value = freq;
  overtone.type = "sine";
  overtone.frequency.value = freq * 2.76; // bell partial
  const gain2 = ctx.createGain();
  gain2.gain.value = 0.22;
  gain.gain.setValueAtTime(0, at);
  gain.gain.linearRampToValueAtTime(level, at + 0.012);
  gain.gain.exponentialRampToValueAtTime(0.001, at + seconds);
  osc.connect(gain);
  overtone.connect(gain2);
  gain2.connect(gain);
  gain.connect(out);
  osc.start(at);
  overtone.start(at);
  osc.stop(at + seconds + 0.05);
  overtone.stop(at + seconds + 0.05);
}

function noiseBurst(ctx, out, at, seconds, filterFreq, level, type = "bandpass", q = 1) {
  const frames = Math.max(1, Math.ceil(ctx.sampleRate * seconds));
  const buffer = ctx.createBuffer(1, frames, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < frames; i += 1) {
    data[i] = (Math.random() * 2 - 1) * (1 - i / frames);
  }
  const source = ctx.createBufferSource();
  source.buffer = buffer;
  const filter = ctx.createBiquadFilter();
  filter.type = type;
  filter.frequency.value = filterFreq;
  filter.Q.value = q;
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(level, at);
  gain.gain.exponentialRampToValueAtTime(0.001, at + seconds);
  source.connect(filter);
  filter.connect(gain);
  gain.connect(out);
  source.start(at);
  source.stop(at + seconds + 0.02);
}

function thump(ctx, out, at, freq = 95, seconds = 0.34, level = 0.9) {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = "sine";
  osc.frequency.setValueAtTime(freq * 1.6, at);
  osc.frequency.exponentialRampToValueAtTime(freq, at + 0.08);
  gain.gain.setValueAtTime(level, at);
  gain.gain.exponentialRampToValueAtTime(0.001, at + seconds);
  osc.connect(gain);
  gain.connect(out);
  osc.start(at);
  osc.stop(at + seconds + 0.05);
}

const CUE_PLAYERS = {
  // Warm bell arpeggio - the warm-up's Coventry lights.
  "chime": (ctx, out, t) => {
    [587.33, 739.99, 880, 1174.66].forEach((freq, i) => bell(ctx, out, t + i * 0.19, freq, 1.6, 0.42));
  },
  // Short brass-like chord, two hits - the arrivals film sting.
  "fanfare": (ctx, out, t) => {
    for (const hit of [0, 0.42]) {
      [261.63, 329.63, 392, 523.25].forEach(freq => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        const filter = ctx.createBiquadFilter();
        osc.type = "sawtooth";
        osc.frequency.value = freq;
        filter.type = "lowpass";
        filter.frequency.value = 1600;
        const a = t + hit;
        gain.gain.setValueAtTime(0, a);
        gain.gain.linearRampToValueAtTime(0.16, a + 0.045);
        gain.gain.setValueAtTime(0.16, a + 0.26);
        gain.gain.exponentialRampToValueAtTime(0.001, a + 0.42);
        osc.connect(filter);
        filter.connect(gain);
        gain.connect(out);
        osc.start(a);
        osc.stop(a + 0.5);
      });
    }
  },
  // Filtered noise burst plus a low thump - the cracker going off.
  "cracker-bang": (ctx, out, t) => {
    noiseBurst(ctx, out, t, 0.2, 950, 0.9, "bandpass", 0.7);
    noiseBurst(ctx, out, t + 0.02, 0.5, 3400, 0.3, "highpass", 0.5);
    thump(ctx, out, t, 90, 0.4, 1);
  },
  // Clip-clop pairs easing off - Godiva riding home.
  "hooves": (ctx, out, t) => {
    for (let i = 0; i < 5; i += 1) {
      const a = t + i * 0.42;
      noiseBurst(ctx, out, a, 0.05, i % 2 ? 1150 : 1450, 0.6, "bandpass", 4);
      noiseBurst(ctx, out, a + 0.13, 0.05, i % 2 ? 1450 : 1150, 0.45, "bandpass", 4);
      thump(ctx, out, a, 130, 0.09, 0.35);
    }
  },
  // Jingle shimmer - pairs of bright metallic shakes.
  "sleigh-bells": (ctx, out, t) => {
    for (let i = 0; i < 6; i += 1) {
      const a = t + i * 0.22;
      for (const freq of [6400, 8100, 5300]) {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = "triangle";
        osc.frequency.value = freq * (1 + (i % 2) * 0.02);
        gain.gain.setValueAtTime(0.16, a);
        gain.gain.exponentialRampToValueAtTime(0.001, a + 0.16);
        osc.connect(gain);
        gain.connect(out);
        osc.start(a);
        osc.stop(a + 0.2);
      }
    }
  },
};

/* Play a synthesized cue. Called only after the caller's gating (audio
   enabled, inside a window, unmuted, preview sound armed). The request is
   recorded whether or not an AudioContext exists so tests see intent. */
export function playMomentCue(name, volume = 0.5) {
  if (!MOMENT_SOUNDS.includes(name)) {
    return false;
  }
  window.__momentAudioRequests = window.__momentAudioRequests || [];
  // This timestamp is a test request log, not evening time: it stays real.
  window.__momentAudioRequests.push({ cue: name, at: Date.now() });
  const ctx = getAudioContext();
  if (!ctx) {
    return true;
  }
  const master = ctx.createGain();
  master.gain.value = Math.max(0, Math.min(1, Number(volume) || 0.5));
  master.connect(ctx.destination);
  CUE_PLAYERS[name](ctx, master, ctx.currentTime + 0.02);
  return true;
}

/* Called from the preview's "Sound on" button (a user gesture): primes the
   shared AudioContext so the first cue can actually sound. */
export function primeMomentAudio() {
  getAudioContext();
}

// ---------------------------------------------------------------------------
// Markup
// ---------------------------------------------------------------------------
function assetUrl(ctx, path) {
  const base = (ctx?.foyerPackBase || "").replace(/\/$/, "");
  return `${base}/${String(path || "").replace(/^\//, "")}`;
}

/* Extra terrace windows for coventry-lights: a second, denser row across the
   rooftops so the left-to-right switch-on reads at distance. Delays are in
   seconds via --d; the scene's own six windows and the cathedral glass
   animate in with the same keyframes by CSS order. */
function lightsExtraWindows() {
  const windows = [];
  for (let i = 0; i < 16; i += 1) {
    const x = 120 + i * 112 + (i % 3) * 14;
    const y = 918 + (i % 2) * 26;
    const d = (0.7 + i * 0.22).toFixed(2);
    windows.push(`<rect class="moment-window" style="--d:${d}s" x="${x}" y="${y}" width="15" height="21" fill="#f2c46a"/>`);
  }
  return `<svg class="moment-window-row" viewBox="0 0 1920 1080" aria-hidden="true" focusable="false">${windows.join("")}</svg>`;
}

function captionMarkup(config) {
  const text = config.caption;
  if (!text) {
    return "";
  }
  const safe = String(text).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  return `<div class="moment-caption" aria-hidden="true"><p class="moment-caption-text">${safe}</p></div>`;
}

function coventryLightsMarkup(config, mood, lighting = null) {
  const ground = mood?.ground || "#1f2d4f";
  const moon = mood?.scene === "coventry-moon";
  return `<div class="moment-scene">${coventrySceneMarkup(ground, moon, lighting)}</div>
    ${lighting ? "" : lightsExtraWindows()}
    <div class="moment-spotlight" aria-hidden="true"></div>
    ${captionMarkup({ caption: config.caption || "Welcome to the Christmas Cracker" })}`;
}

function videoMarkup(config, ctx, reduced) {
  const src = assetUrl(ctx, config.video || "videos/casper-live.webm");
  const poster = src.replace(/\.(webm|mp4)($|\?)/i, ".jpg");
  if (reduced) {
    return `<img class="moment-video moment-video-still" src="${poster}" alt="" aria-hidden="true">`;
  }
  return `<video class="moment-video" src="${src}" poster="${poster}" autoplay muted playsinline aria-hidden="true"></video>`;
}

/* The great cracker at screen size: the card's halves, starburst, crown and
   confetti art redrawn bigger, a confetti storm, and a screen shake at the
   bang. play() adds .bang ~2.6 s in; under reduced motion .bang is there
   from the first frame - which is also the still end frame. */
function greatCrackerMarkup(config) {
  const pieces = [];
  for (let i = 0; i < 64; i += 1) {
    const angle = Math.random() * Math.PI * 2;
    const dist = 240 + Math.random() * 560;
    const size = 10 + Math.random() * 14;
    const shape = Math.random() < 0.5
      ? `<circle r="${(size / 2).toFixed(1)}"/>`
      : `<rect x="${(-size / 2).toFixed(1)}" y="${(-size / 3).toFixed(1)}" width="${size.toFixed(1)}" height="${(size * 0.66).toFixed(1)}" rx="1.5"/>`;
    pieces.push(`<g class="moment-piece" style="--cx:${(Math.cos(angle) * dist).toFixed(0)}px;--cy:${(Math.sin(angle) * dist).toFixed(0)}px;--cr:${Math.round(Math.random() * 540)}deg;--cd:${(1.8 + Math.random() * 1.4).toFixed(2)}s;--cl:${(Math.random() * 0.3).toFixed(2)}s;" fill="${CRACKER_CONFETTI_COLOURS[i % CRACKER_CONFETTI_COLOURS.length]}">${shape}</g>`);
  }
  return `<div class="moment-cracker" aria-hidden="true">
    <svg viewBox="0 0 640 240" focusable="false">
      <defs><linearGradient id="cracker-red" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#8f1622"/><stop offset=".28" stop-color="#e0393f"/><stop offset=".5" stop-color="#c8262f"/><stop offset="1" stop-color="#6e101b"/></linearGradient></defs>
      <g class="moment-half moment-half-l"><g class="moment-tug">${crackerHalf(false)}</g></g>
      <g class="moment-half moment-half-r"><g class="moment-tug">${crackerHalf(true)}</g></g>
      <g class="moment-bang">
        <polygon points="${crackerStarPoints(320, 120, 16, 190, 70)}" fill="#f7da8a" stroke="#c89a2c" stroke-width="4"/>
        <text x="320" y="136" text-anchor="middle" class="moment-bang-word">BANG!</text>
      </g>
      <g class="moment-crown"><path d="M266 108l20-64 34 44 18-62 18 62 34-44 20 64z" fill="#f7da8a" stroke="#c89a2c" stroke-width="2.5"/></g>
      <g class="moment-storm">${pieces.join("")}</g>
    </svg>
  </div>
  ${captionMarkup({ caption: config.caption || "And now... the Golden Gaffer Tape Awards" })}`;
}

/* The crackerHalf art paints with fill="url(#cracker-red)"; the moment svg
   re-declares that same gradient id so the card art colours identically. */
function godivaRideMarkup(config, mood, lighting = null) {
  const ground = mood?.ground || "#0b1630";
  const moon = mood?.scene === "coventry-moon";
  return `<div class="moment-scene">${coventrySceneMarkup(ground, moon, lighting)}</div>
    <div class="moment-godiva-flight" aria-hidden="true"><div class="moment-godiva-bob">
      <svg viewBox="-140 -180 280 220" focusable="false">${godivaSvg("#f4e7b5", 0, 0, 1.35)}</svg>
    </div></div>
    ${captionMarkup({ caption: config.caption || "Last orders! Time to head home... preferably dressed." })}`;
}

/* Kind markup signatures differ (scene kinds need the mood palette, the
   video needs ctx+reduced) - one dispatch keeps play() readable. */
function buildMarkup(kind, config, moodConfig, ctx, reduced, lighting = null) {
  if (kind === "coventry-lights") {
    return coventryLightsMarkup(config, moodConfig, lighting);
  }
  if (kind === "godiva-ride") {
    return godivaRideMarkup(config, moodConfig, lighting);
  }
  if (kind === "video") {
    return videoMarkup(config, ctx, reduced);
  }
  if (kind === "great-cracker") {
    return greatCrackerMarkup(config);
  }
  return "";
}

export function createMomentLayer(shell) {
  const root = document.createElement("div");
  root.className = "moment-layer";
  root.setAttribute("aria-hidden", "true");
  root.hidden = true;
  shell.appendChild(root);

  let active = null;
  let phaseTimer = null;
  let lightingTimer = null;

  /* Begins the takeover. `options`: { config, moodConfig, ctx, reduced,
     soundAllowed, lightingMinutes }. Returns the media element when the kind
     is video so the caller may wire `ended` -> early finish. */
  function play({ config, moodConfig = null, ctx = null, reduced = false, soundAllowed = false, lightingMinutes = null } = {}) {
    end();
    const kind = config?.kind;
    if (!MOMENT_KINDS.includes(kind)) {
      return null;
    }
    active = kind;
    root.dataset.moment = kind;
    root.className = `moment-layer moment-${kind}`;
    // Opaque takeover: the mood's own ground behind the scene art, plain
    // black behind the video letterbox.
    root.style.background = kind === "video" ? "#000" : (moodConfig?.ground || "#02101e");
    const lighting = ctx?.theme?.festive?.lighting || null;
    root.innerHTML = buildMarkup(kind, config, moodConfig, ctx, reduced, lighting);
    if (lighting && (kind === "coventry-lights" || kind === "godiva-ride")) {
      const applyLighting = () => {
        const minutes = typeof lightingMinutes === "function" ? lightingMinutes() : lightingMinutes;
        if (!Number.isFinite(Number(minutes))) {
          return;
        }
        applySkylineLighting(root, skylineLighting(lighting, Number(minutes)));
      };
      applyLighting();
      lightingTimer = window.setInterval(applyLighting, 1000);
    }
    // The cracker's bang is a timed second beat; under reduced motion the
    // still is the burst frame, so it starts already banged.
    if (kind === "great-cracker" && !reduced) {
      phaseTimer = window.setTimeout(() => {
        root.classList.add("bang", "shake");
      }, 2600);
    }
    if (kind === "great-cracker" && reduced) {
      root.classList.add("bang");
    }
    if (kind === "godiva-ride" && !reduced) {
      root.classList.add("riding");
      const flight = root.querySelector(".moment-godiva-flight");
      // She is back on her plinth as the crossing ends - the scene's own
      // godiva group returns when .riding lifts.
      flight?.addEventListener("animationend", () => root.classList.remove("riding"), { once: true });
    }
    if (reduced) {
      root.classList.add("moment-still");
    }
    root.hidden = false;
    if (soundAllowed && config?.sound) {
      const audio = ctx?.theme?.festive?.audio || {};
      playMomentCue(config.sound, audio.volume);
    }
    return root.querySelector("video");
  }

  function end() {
    if (phaseTimer) {
      window.clearTimeout(phaseTimer);
      phaseTimer = null;
    }
    if (lightingTimer) {
      window.clearInterval(lightingTimer);
      lightingTimer = null;
    }
    active = null;
    root.hidden = true;
    root.innerHTML = "";
    root.className = "moment-layer";
    root.style.background = "";
    delete root.dataset.moment;
  }

  return {
    play,
    end,
    active() {
      return Boolean(active);
    },
    kind() {
      return active;
    },
    destroy() {
      end();
      root.remove();
    },
  };
}
