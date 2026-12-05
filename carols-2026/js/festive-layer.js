export const FESTIVE_PATTERNS = Object.freeze(["snowflake", "holly", "candy-stripe", "stars", "none"]);
export const FESTIVE_SCENES = Object.freeze(["rooftops", "fairy-lights", "tinsel", "moon-horizon", "none"]);

const warnedFestive = new Set();

function warnOnce(message) {
  if (warnedFestive.has(message)) return;
  warnedFestive.add(message);
  console.warn(message);
}

function hexChannels(value, fallback = "#02101E") {
  const text = String(value || "").trim();
  const match = text.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
  const hex = match ? match[1] : fallback.slice(1);
  const full = hex.length === 3 ? hex.split("").map(ch => ch + ch).join("") : hex;
  return [0, 2, 4].map(index => parseInt(full.slice(index, index + 2), 16));
}

function shade(value, amount) {
  const channels = hexChannels(value);
  const mixed = channels.map(channel => {
    const target = amount >= 0 ? 255 : 0;
    return Math.round(channel + (target - channel) * Math.abs(amount));
  });
  return `#${mixed.map(channel => channel.toString(16).padStart(2, "0")).join("")}`;
}

function patternMarkup(name, ground) {
  const dark = shade(ground, -0.12);
  const light = shade(ground, 0.01);
  const warm = shade(ground, 0.015);
  if (name === "snowflake") {
    return `<pattern id="festive-pattern" width="84" height="84" patternUnits="userSpaceOnUse">
      <g stroke="${dark}" stroke-width="3" fill="none" stroke-linecap="round" transform="translate(2,2)"><path d="M42 14v56M14 42h56M22 22l40 40M62 22l-40 40"/></g>
      <g stroke="${light}" stroke-width="2.4" fill="none" stroke-linecap="round"><path d="M42 14v56M14 42h56M22 22l40 40M62 22l-40 40"/></g>
    </pattern>`;
  }
  if (name === "holly") {
    return `<pattern id="festive-pattern" width="90" height="90" patternUnits="userSpaceOnUse">
      <g transform="translate(2,2)"><path d="M28 46q10-18 17 0q7-18 17 0q-11 7-17 18q-6-11-17-18z" fill="${dark}"/><circle cx="45" cy="43" r="4" fill="#592424"/></g>
      <path d="M28 46q10-18 17 0q7-18 17 0q-11 7-17 18q-6-11-17-18z" fill="${light}"/><circle cx="45" cy="43" r="4" fill="#6a2a2a"/>
    </pattern>`;
  }
  if (name === "candy-stripe") {
    return `<pattern id="festive-pattern" width="76" height="76" patternUnits="userSpaceOnUse" patternTransform="rotate(35)">
      <rect width="38" height="76" fill="${light}"/><rect x="38" width="38" height="76" fill="${dark}"/><rect x="35" width="5" height="76" fill="${warm}"/>
    </pattern>`;
  }
  if (name === "stars") {
    return `<pattern id="festive-pattern" width="90" height="90" patternUnits="userSpaceOnUse">
      <path d="M45 25l5 15 15 5-15 5-5 15-5-15-15-5 15-5z" fill="${dark}" transform="translate(2,2)"/>
      <path d="M45 25l5 15 15 5-15 5-5 15-5-15-15-5 15-5z" fill="${light}"/>
      <circle cx="14" cy="76" r="2" fill="${light}"/><circle cx="75" cy="13" r="1.7" fill="${dark}"/>
    </pattern>`;
  }
  return "";
}

function sceneMarkup(name, ground) {
  if (name === "rooftops") {
    return `<svg class="festive-scene festive-scene-rooftops" viewBox="0 0 1920 1080" aria-hidden="true" focusable="false">
      <path d="M0 900h210v-92l70-60 70 60v92h170v-140h150v140h220l90-82 90 82h250v-108h180v108h420v180H0z" fill="${shade(ground, -0.48)}"/>
      <g fill="#f2c46a">
        <rect class="festive-window" x="250" y="842" width="22" height="28"/><rect class="festive-window festive-window-b" x="560" y="806" width="20" height="30"/>
        <rect class="festive-window festive-window-c" x="1090" y="850" width="24" height="28"/><rect class="festive-window festive-window-b" x="1400" y="870" width="20" height="26"/>
        <rect class="festive-window festive-window-c" x="1665" y="842" width="22" height="28"/>
      </g>
      <path d="M0 990q240-50 480 0t480 0t480 0t480 0v90H0z" fill="#e9eef6"/>
    </svg>`;
  }
  if (name === "fairy-lights") {
    const bulbs = [];
    const colours = ["#e9c46a", "#ff4d4d", "#7ee08a", "#7fb6ff"];
    for (let i = 0; i < 26; i += 1) {
      const x = 35 + i * 74;
      const y = 91 + Math.sin((i / 25) * Math.PI) * 42;
      bulbs.push(`<circle class="festive-bulb festive-bulb-${i % 4}" cx="${x}" cy="${y}" r="10" fill="${colours[i % colours.length]}"/>`);
    }
    return `<svg class="festive-scene festive-scene-fairy-lights" viewBox="0 0 1920 1080" aria-hidden="true" focusable="false">
      <path d="M0 82Q480 158 960 88T1920 82" stroke="${shade(ground, -0.45)}" stroke-width="7" fill="none"/>
      ${bulbs.join("")}
    </svg>`;
  }
  if (name === "tinsel") {
    return `<svg class="festive-scene festive-scene-tinsel" viewBox="0 0 1920 1080" aria-hidden="true" focusable="false">
      <path d="M0 30q24 18 48 0t48 0t48 0t48 0t48 0t48 0t48 0t48 0t48 0t48 0t48 0t48 0t48 0t48 0t48 0t48 0t48 0t48 0t48 0t48 0t48 0t48 0t48 0t48 0t48 0t48 0t48 0t48 0t48 0t48 0t48 0t48 0t48 0t48 0t48 0t48 0t48 0t48 0t48 0t48 0" stroke="#e9c46a" stroke-width="10" fill="none" stroke-dasharray="1 18" stroke-linecap="round"/>
      <path d="M0 1050q24-18 48 0t48 0t48 0t48 0t48 0t48 0t48 0t48 0t48 0t48 0t48 0t48 0t48 0t48 0t48 0t48 0t48 0t48 0t48 0t48 0t48 0t48 0t48 0t48 0t48 0t48 0t48 0t48 0t48 0t48 0t48 0t48 0t48 0t48 0t48 0t48 0t48 0t48 0t48 0t48 0" stroke="#e9c46a" stroke-width="10" fill="none" stroke-dasharray="1 18" stroke-linecap="round"/>
    </svg>`;
  }
  if (name === "moon-horizon") {
    return `<svg class="festive-scene festive-scene-moon" viewBox="0 0 1920 1080" aria-hidden="true" focusable="false">
      <circle cx="1640" cy="145" r="76" fill="#f4e7b5"/><circle cx="1668" cy="128" r="68" fill="${ground}"/>
      <g fill="#dbe4ff">
        <circle class="festive-star" cx="1440" cy="100" r="4"/><circle class="festive-star festive-star-b" cx="1780" cy="250" r="3.4"/>
        <circle class="festive-star festive-star-c" cx="1535" cy="230" r="3"/><circle class="festive-star festive-star-b" cx="1840" cy="115" r="3"/>
      </g>
      <path d="M0 990q240-48 480 0t480 0t480 0t480 0v90H0z" fill="#dfe6f2"/>
    </svg>`;
  }
  return "";
}

function snowlineMarkup() {
  const scallops = [];
  for (let x = -20; x < 1980; x += 72) {
    scallops.push(`<circle cx="${x}" cy="58" r="38"/>`);
  }
  return `<svg class="festive-snowline" viewBox="0 0 1920 1080" preserveAspectRatio="none" aria-hidden="true" focusable="false"><g fill="#fbfdff"><rect x="0" y="0" width="1920" height="54"/>${scallops.join("")}</g></svg>`;
}

function reindeerSvg(x, y, lead = false) {
  // One reindeer facing right (the direction of travel): body, pale belly and rump,
  // raised neck, muzzle, ear, branched antlers, galloping legs, harness bells.
  // Revised 5 Dec 2026 (David): left-to-right travel, reindeer-shaped, team in front.
  const leg = (d, dark, alt) =>
    `<path class="festive-reindeer-leg${alt ? " festive-reindeer-leg-alt" : ""}" d="${d}" stroke="${dark ? "#4a2f1a" : "#5a3a22"}" stroke-width="5" fill="none" stroke-linecap="round"/>`;
  return `<g class="festive-reindeer${lead ? " festive-reindeer-lead" : ""}" transform="translate(${x},${y})">
      ${leg("M30 52L12 62L2 60", true, false)}${leg("M36 54L18 70L10 70", false, true)}
      ${leg("M70 54L92 60L100 54", true, true)}${leg("M74 52L94 66L104 64", false, false)}
      <ellipse cx="52" cy="44" rx="33" ry="15" fill="#8a5a2b"/>
      <ellipse cx="54" cy="52" rx="24" ry="6" fill="#c9a27a"/>
      <ellipse cx="21" cy="40" rx="7" ry="8" fill="#efe3c8"/>
      <path d="M16 34q-6-2-8 2q4 2 8 2z" fill="#efe3c8"/>
      <path d="M68 46L74 32L88 10L97 14L86 44z" fill="#8a5a2b"/>
      <path d="M74 40L86 18L90 20L82 42z" fill="#efe3c8"/>
      <ellipse cx="96" cy="10" rx="12" ry="7" fill="#8a5a2b" transform="rotate(-18 96 10)"/>
      <ellipse cx="107" cy="7" rx="5" ry="4" fill="#a8774a" transform="rotate(-18 107 7)"/>
      <circle cx="111" cy="5" r="2.2" fill="#2b1a10"/><circle cx="97" cy="7" r="1.6" fill="#1a1a1a"/>
      <path d="M89 4q-6-6-4-10q4 2 6 8z" fill="#6e4524"/>
      <g stroke="#ecdcb4" stroke-width="2.6" fill="none" stroke-linecap="round"><path d="M92 2Q86-12 74-20"/><path d="M84-10L76-8"/><path d="M80-16L82-26"/><path d="M96 1Q98-14 90-26"/><path d="M96-12L104-18"/><path d="M93-20L98-28"/></g>
      <path d="M70 34Q78 44 84 50" stroke="#e9c46a" stroke-width="4" fill="none"/>
      <circle cx="80" cy="47" r="3.2" fill="#e9c46a"/><circle cx="74" cy="41" r="3.2" fill="#e9c46a"/>
    </g>`;
}

function flybySvg() {
  // Travels left to right: sleigh at the back (left), the reindeer team in front (right).
  // The lead reindeer carries a glowing gold lantern (deliberately not a red nose).
  return `<svg viewBox="0 -40 470 190" aria-hidden="true" focusable="false">
    <path d="M150 92L300 70M150 96L410 52" stroke="#e9c46a" stroke-width="2"/>
    <g class="festive-reindeer-team">${reindeerSvg(200, 34)}${reindeerSvg(318, 10, true)}
      <line x1="429" y1="20" x2="438" y2="40" stroke="#e9c46a" stroke-width="2"/>
      <circle class="festive-lantern-glow" cx="440" cy="47" r="15" fill="#ffe08a"/>
      <rect x="432" y="39" width="16" height="18" rx="3" fill="#f7d46b" stroke="#8a5a1a" stroke-width="2"/><path d="M432 39l8-6 8 6" fill="#8a5a1a"/>
    </g>
    <g class="festive-sleigh">
      <path d="M20 74h112q22 0 26-28l10 2q-4 42-36 44h-100q-14 0-14-12z" fill="#c0262f" stroke="#7a1420" stroke-width="3"/>
      <path d="M10 104h134q20 0 24-16" stroke="#e9c46a" stroke-width="5" fill="none" stroke-linecap="round"/>
      <path d="M40 86h80" stroke="#e9c46a" stroke-width="3"/>
      <ellipse cx="38" cy="60" rx="22" ry="20" fill="#8a5a2b"/><path d="M24 44q14-14 30 0" stroke="#6b4420" stroke-width="3" fill="none"/>
      <rect x="74" y="42" width="34" height="34" rx="10" fill="#c0262f"/><rect x="72" y="64" width="38" height="7" fill="#f7f0dc"/>
      <circle cx="91" cy="32" r="13" fill="#f2c9a5"/><path d="M78 36q13 22 26 0q-4 16-13 16q-9 0-13-16z" fill="#fbfdff"/>
      <path d="M107 26q-14-26-30-4l-6-2 4-6q14-18 32 8z" fill="#c0262f"/><circle cx="70" cy="16" r="5" fill="#fbfdff"/>
      <rect x="78" y="24" width="30" height="6" rx="3" fill="#fbfdff"/><path d="M104 50l20-18" stroke="#c0262f" stroke-width="7" stroke-linecap="round"/><circle cx="126" cy="30" r="5" fill="#fbfdff"/>
    </g>
    <g class="festive-greeting"><rect x="120" y="-34" width="82" height="30" rx="12" fill="#fbfdff"/><path d="M134-6l-6 10 14-9z" fill="#fbfdff"/><text x="161" y="-14" text-anchor="middle" font-size="15" fill="#7a1420" font-family="Fredoka, sans-serif" font-weight="600">Ho ho ho!</text></g>
  </svg>`;
}

export function createFestiveLayer(ambient) {
  const root = document.createElement("div");
  root.className = "festive-layer";
  root.setAttribute("aria-hidden", "true");
  const staticRoot = document.createElement("div");
  staticRoot.className = "festive-static";
  root.appendChild(staticRoot);
  const canvas = document.createElement("canvas");
  canvas.className = "festive-snow-canvas";
  root.appendChild(canvas);
  ambient.appendChild(root);

  let config = null;
  let moodId = null;
  let phase = null;
  let reduced = false;
  let staticKey = "";
  let snowFrame = null;
  let flakes = [];
  let lastSnowTick = 0;
  let flybyActive = null;
  let lastFlybyAt = 0;

  function currentMoodConfig() {
    if (!config || phase !== "event" || !moodId) return null;
    return config.moods?.[moodId] || null;
  }

  function validMotifs(mood) {
    const pattern = mood?.pattern || "none";
    const scene = mood?.scene || "none";
    if (!FESTIVE_PATTERNS.includes(pattern)) {
      warnOnce(`festive mood '${moodId}' names unknown pattern '${pattern}' - no pattern is drawn.`);
      return { pattern: "none", scene: FESTIVE_SCENES.includes(scene) ? scene : "none" };
    }
    if (!FESTIVE_SCENES.includes(scene)) {
      warnOnce(`festive mood '${moodId}' names unknown scene '${scene}' - no scene is drawn.`);
      return { pattern, scene: "none" };
    }
    return { pattern, scene };
  }

  function renderStatic() {
    if (!config) {
      staticRoot.innerHTML = "";
      staticKey = "empty";
      return;
    }
    const mood = currentMoodConfig();
    const motifs = validMotifs(mood);
    const ground = mood?.ground || "#02101E";
    const key = JSON.stringify({ moodId, phase, mood, snowline: config.snowline === true });
    if (key === staticKey) return;
    staticKey = key;
    staticRoot.innerHTML = "";
    if (mood?.ground) {
      const groundEl = document.createElement("div");
      groundEl.className = "festive-ground";
      groundEl.style.background = mood.ground;
      staticRoot.appendChild(groundEl);
    }
    const pattern = patternMarkup(motifs.pattern, ground);
    if (pattern) {
      const holder = document.createElement("div");
      holder.className = "festive-pattern-layer";
      holder.dataset.pattern = motifs.pattern;
      holder.innerHTML = `<svg viewBox="0 0 1920 1080" preserveAspectRatio="none" aria-hidden="true" focusable="false"><defs>${pattern}</defs><rect width="1920" height="1080" fill="url(#festive-pattern)"/></svg>`;
      staticRoot.appendChild(holder);
    }
    const scene = sceneMarkup(motifs.scene, ground);
    if (scene) {
      const holder = document.createElement("div");
      holder.className = "festive-scene-layer";
      holder.dataset.scene = motifs.scene;
      holder.innerHTML = scene;
      staticRoot.appendChild(holder);
    }
    if (config.snowline === true) {
      const holder = document.createElement("div");
      holder.className = "festive-snowline-layer";
      holder.innerHTML = snowlineMarkup();
      staticRoot.appendChild(holder);
    }
  }

  function stopSnow() {
    if (snowFrame) cancelAnimationFrame(snowFrame);
    snowFrame = null;
    flakes = [];
    lastSnowTick = 0;
    const context = canvas.getContext("2d");
    context?.clearRect(0, 0, canvas.width, canvas.height);
    canvas.hidden = true;
  }

  function snowTick(now) {
    if (!snowFrame) return;
    const dt = Math.min(50, now - (lastSnowTick || now)) / 1000;
    lastSnowTick = now;
    const context = canvas.getContext("2d");
    if (!context) return;
    context.clearRect(0, 0, canvas.width, canvas.height);
    context.fillStyle = "rgba(251,253,255,0.86)";
    for (const flake of flakes) {
      flake.y += flake.speed * dt;
      flake.x += Math.sin(now / 1000 * flake.swaySpeed + flake.phase) * flake.drift * dt;
      if (flake.y > canvas.height + 12) {
        flake.y = -12;
        flake.x = Math.random() * canvas.width;
      }
      if (flake.x < -12) flake.x = canvas.width + 10;
      if (flake.x > canvas.width + 12) flake.x = -10;
      context.globalAlpha = flake.alpha;
      context.beginPath();
      context.arc(flake.x, flake.y, flake.radius, 0, Math.PI * 2);
      context.fill();
    }
    context.globalAlpha = 1;
    snowFrame = requestAnimationFrame(snowTick);
  }

  function configureSnow() {
    stopSnow();
    if (!config || reduced) return;
    const mood = currentMoodConfig();
    const density = mood?.snow ?? config.snow?.density ?? 0;
    if (!(density > 0)) return;
    canvas.width = 1920;
    canvas.height = 1080;
    const count = Math.max(1, Math.round(120 * Math.min(1, density)));
    flakes = Array.from({ length: count }, () => ({
      x: Math.random() * canvas.width,
      y: Math.random() * canvas.height,
      radius: 1.4 + Math.random() * 3.4,
      speed: 24 + Math.random() * 42,
      drift: 8 + Math.random() * 22,
      swaySpeed: 0.35 + Math.random() * 0.55,
      phase: Math.random() * Math.PI * 2,
      alpha: 0.42 + Math.random() * 0.46,
    }));
    canvas.hidden = false;
    snowFrame = requestAnimationFrame(snowTick);
  }

  function revealPending() {
    return Boolean(document.querySelector("#stage .two-beat-reveal[hidden]"));
  }

  function removeFlyby() {
    flybyActive?.remove();
    flybyActive = null;
  }

  function startFlyby(force = false) {
    if (!config?.flyby || reduced || flybyActive) return false;
    const allowedMoods = config.flyby.moods || [];
    if (!moodId || !allowedMoods.includes(moodId)) return false;
    if (revealPending()) return false;
    const now = Date.now();
    const everyMs = Math.max(1, Number(config.flyby.every_seconds) || 180) * 1000;
    if (!force && lastFlybyAt && now - lastFlybyAt < everyMs) return false;
    lastFlybyAt = now;
    const node = document.createElement("div");
    node.className = "festive-flyby";
    node.dataset.direction = "left-to-right";
    node.innerHTML = `<div class="festive-flyby-bob">${flybySvg()}</div>`;
    node.addEventListener("animationend", removeFlyby, { once: true });
    root.appendChild(node);
    flybyActive = node;
    window.setTimeout(() => {
      if (flybyActive === node) removeFlyby();
    }, 9600);
    return true;
  }

  const flybyTimer = window.setInterval(() => startFlyby(false), 1000);

  return {
    update({ theme, mood = null, phase: nextPhase = null, reducedMotion = false } = {}) {
      config = theme?.festive || null;
      moodId = mood;
      phase = nextPhase;
      reduced = reducedMotion === true;
      document.body.classList.toggle("festive-snowline-active", config?.snowline === true);
      staticKey = "";
      renderStatic();
      configureSnow();
      if (!config?.flyby || reduced) removeFlyby();
    },
    noteCard(entry) {
      renderStatic();
      if (revealPending()) removeFlyby();
      if (!config?.flyby || reduced) return;
      if (entry?.template === "festive-banner" && config.flyby.greeting_cards === true) {
        startFlyby(true);
      }
    },
    flybyActive() {
      return Boolean(flybyActive);
    },
    destroy() {
      window.clearInterval(flybyTimer);
      stopSnow();
      removeFlyby();
      root.remove();
    },
  };
}
