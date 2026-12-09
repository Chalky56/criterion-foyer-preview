export const FESTIVE_PATTERNS = Object.freeze(["snowflake", "holly", "candy-stripe", "stars", "none"]);
export const FESTIVE_SCENES = Object.freeze(["rooftops", "coventry", "coventry-moon", "fairy-lights", "tinsel", "moon-horizon", "none"]);

/* C38 approved skyline lighting order (docs/plans/2026-12-08-carols-skyline-lighting-concept.html).
   [x, y] in the 1920x1080 scene; index is the order the windows light. */
export const SKYLINE_WINDOWS = Object.freeze([[520, 942], [1252, 902], [60, 940], [880, 944], [1612, 904], [1822, 940], [702, 900], [420, 944], [1380, 942], [1012, 906]]);
export const SKYLINE_OFF_ORDER = Object.freeze([6, 2, 9, 4, 0, 7, 3, 5]);
const SKYLINE_GLASS_COLOURS = Object.freeze(["#f2c46a", "#7fb6ff", "#ff7a6b", "#f2c46a", "#7ee08a", "#7fb6ff", "#f2c46a", "#ff7a6b"]);

function lightingPair(lighting, key, fallback) {
  const pair = Array.isArray(lighting?.[key]) ? lighting[key] : fallback;
  return { from: Number(pair?.[0]), to: Number(pair?.[1]) };
}

/* The evening's skyline as a pure function of minutes from curtain. The
   returned arrays are booleans in lighting order (windows) and pane order
   (glass); `glass` and `moon` are 0..1 intensities. Invalid input is
   deliberately inert rather than a guessed halfway state. */
export function skylineLighting(lighting, minutesFromCurtain) {
  const count = Math.max(1, Math.min(16, Math.trunc(Number(lighting?.windows) || 0)));
  const keepOn = Math.max(0, Math.min(count, Math.trunc(Number(lighting?.keep_on) || 0)));
  const minutes = Number(minutesFromCurtain);
  const empty = {
    windowsOn: Array(count).fill(false),
    panesOn: Array(8).fill(false),
    glass: 0,
    pulse: false,
    moon: 0,
  };
  if (!lighting || !Number.isFinite(minutes) || !count) {
    return empty;
  }
  const on = lightingPair(lighting, "windows_on", [-60, -15]);
  const off = lightingPair(lighting, "windows_off", [150, 180]);
  const glassOn = lightingPair(lighting, "glass_on", [-60, -15]);
  const glassPulse = lightingPair(lighting, "glass_pulse", [45, 150]);
  const glassOff = lightingPair(lighting, "glass_off", [150, 180]);
  const moonRise = lightingPair(lighting, "moon_rise", [150, 180]);
  if (minutes <= on.from) {
    return empty;
  }

  // The approved order names the eight early extinguishments; any indexes it
  // does not name (for Carols, 1 and 8) are the keepers. Appending missing
  // indexes keeps the same answer for Carols while making the rule total for
  // the schema's 1..16 range.
  const sequence = [...SKYLINE_OFF_ORDER];
  for (let i = 0; i < count; i += 1) {
    if (!sequence.includes(i)) sequence.push(i);
  }
  const earlyOffCount = Math.max(0, count - keepOn);
  const windowsOn = Array.from({ length: count }, (_, i) => {
    const onAt = on.from + (i + 0.5) * (on.to - on.from) / count;
    let lit = minutes >= onAt;
    const offIndex = sequence.indexOf(i);
    if (offIndex >= 0 && offIndex < earlyOffCount) {
      const offAt = off.from + (offIndex + 0.5) * (off.to - off.from) / earlyOffCount;
      if (minutes >= offAt) lit = false;
    }
    return lit;
  });

  const paneSpan = glassOn.to - glassOn.from;
  const panesOn = Array.from({ length: 8 }, (_, i) =>
    minutes >= glassOn.from + (i + 0.5) * paneSpan / 8
  );
  let glass = 1;
  if (minutes >= glassOff.to) {
    glass = 0;
  } else if (minutes >= glassOff.from) {
    glass = Math.max(0, Math.min(1, 1 - (minutes - glassOff.from) / (glassOff.to - glassOff.from)));
  }
  const pulse = minutes >= glassPulse.from && minutes < glassPulse.to;
  let moon = 0;
  if (minutes >= moonRise.to) {
    moon = 1;
  } else if (minutes >= moonRise.from) {
    moon = Math.max(0, Math.min(1, (minutes - moonRise.from) / (moonRise.to - moonRise.from)));
  }
  return {
    windowsOn,
    panesOn: panesOn.map(lit => lit && glass > 0),
    glass,
    pulse,
    moon,
  };
}

/* Apply a skylineLighting() state to an already-drawn Coventry scene. This
   deliberately mutates the existing nodes: the card-to-card continuity rule
   is that the scene is not rebuilt just because a light changes. */
export function applySkylineLighting(root, state) {
  if (!root || !state) {
    return;
  }
  const scope = root instanceof SVGElement || root instanceof HTMLElement ? root : null;
  if (!scope) {
    return;
  }
  scope.querySelectorAll("[data-skyline-window]").forEach(node => {
    const index = Number(node.dataset.skylineWindow);
    const lit = state.windowsOn[index] === true;
    node.dataset.lit = lit ? "true" : "false";
    node.style.opacity = lit ? "1" : "0";
  });
  scope.querySelectorAll("[data-skyline-pane]").forEach(node => {
    const index = Number(node.dataset.skylinePane);
    const lit = state.panesOn[index] === true;
    node.dataset.lit = lit ? "true" : "false";
    node.style.opacity = lit ? String(Math.max(0, Math.min(1, 0.9 * state.glass))) : "0";
  });
  scope.querySelectorAll("[data-skyline-glass]").forEach(node => {
    node.classList.toggle("festive-glass-pulse", state.pulse === true);
    node.dataset.glass = String(state.glass);
  });
  scope.querySelectorAll("[data-skyline-moon]").forEach(node => {
    const moon = Math.max(0, Math.min(1, state.moon));
    const drop = Math.round((1 - moon) * 760);
    node.dataset.moon = String(state.moon);
    node.style.transform = `translateY(${drop}px)`;
    node.style.display = moon > 0 ? "inline" : "none";
  });
}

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

const HOLLY_LEAF_PATH = "M0 0 L7.7 -4.0 L15.3 -11.3 L23.0 -8.1 L30.7 -11.3 L38.3 -4.0 L46.0 -0.0 L38.3 4.0 L30.7 11.3 L23.0 8.1 L15.3 11.3 L7.7 4.0 L0.0 0.0Z";
const HOLLY_SPRIGS = Object.freeze([
  [247, 137, 53, 1.06], [457, 86, 125, 0.88], [383, 274, 44, 0.93],
  [77, 365, 358, 1.17], [312, 569, 174, 0.98], [665, 70, 37, 0.79],
  [589, 225, 95, 0.92], [78, 172, 58, 1.16], [548, 487, 342, 0.76],
  [454, 676, 53, 1.01], [56, 600, 10, 1.02],
]);
const HOLLY_LOOSE_BERRIES = Object.freeze([
  ["380", "705", "2.8"], ["501", "188", "2.1"], ["120", "556", "2.3"],
  ["561", "237", "1.8"], ["584", "709", "2.8"], ["580", "589", "2.6"],
  ["163", "373", "2.0"], ["21", "20", "1.9"], ["187", "499", "2.9"],
  ["322", "675", "3.0"], ["688", "263", "1.8"], ["163", "142", "1.8"],
  ["449", "648", "2.8"], ["345", "470", "2.7"], ["61", "476", "2.9"],
  ["563", "540", "2.2"], ["129", "568", "2.0"], ["577", "700", "2.1"],
  ["289", "682", "2.6"], ["122", "91", "1.7"], ["651", "581", "1.7"],
  ["595", "706", "2.5"], ["252", "395", "1.7"], ["10", "699", "2.5"],
  ["379", "672", "2.2"], ["628", "595", "1.8"],
]);

function hollyPatternMarkup(dark, light) {
  const sprigs = [];
  for (const [x, y, angle, scale] of HOLLY_SPRIGS) {
    for (const dx of [-720, 0, 720]) {
      for (const dy of [-720, 0, 720]) {
        sprigs.push(`<g transform="translate(${x + dx} ${y + dy}) rotate(${angle}) scale(${scale})"><path d="${HOLLY_LEAF_PATH}" fill="${light}" transform="rotate(-28)"/><path d="${HOLLY_LEAF_PATH}" fill="${light}" transform="rotate(28) scale(.92)"/><path d="${HOLLY_LEAF_PATH}" fill="${dark}" transform="rotate(180) scale(.6)" opacity=".8"/><circle cx="-4" cy="-3" r="6" fill="#6a2a2a"/><circle cx="5" cy="2" r="6" fill="#6a2a2a"/><circle cx="-3" cy="7" r="5.5" fill="#6a2a2a"/></g>`);
      }
    }
  }
  const loose = HOLLY_LOOSE_BERRIES.map(([x, y, radius]) =>
    `<circle cx="${x}" cy="${y}" r="${radius}" fill="#6a2a2a" opacity=".55"/>`
  ).join("");
  return `<pattern id="festive-pattern" width="720" height="720" patternUnits="userSpaceOnUse">${sprigs.join("")}${loose}</pattern>`;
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
    return hollyPatternMarkup(dark, light);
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

/* Coventry skyline (6 Dec 2026, David): replaces the generic rooftops with the
   city - left to right: Lady Godiva on her plinth (after the Broadgate statue,
   drawn as a plain silhouette: horse walking right, long hair as her cloak),
   Christ Church's lone spire, Holy Trinity with its pinnacled tower, St
   Michael's tower and spire (the tallest of the three spires), the ruined nave
   with open gothic arches, and the new cathedral's saw-tooth flank, slender
   fleche and coloured glass. Earlsdon-style terraces run along the front. */
function archWindows(x0, x1, ytop, ybot, w, gap) {
  let d = "";
  for (let x = x0; x + w <= x1; x += w + gap) {
    const cx = x + w / 2;
    d += `M${x} ${ybot}V${ytop + w * 0.7}Q${x} ${ytop} ${cx} ${ytop - w * 0.35}Q${x + w} ${ytop} ${x + w} ${ytop + w * 0.7}V${ybot}Z`;
  }
  return d;
}

/* Godiva splits into plinth / rider / legs classes (C35, godiva-ride): the
   moment lifts the rider group off its plinth and cycles the legs, while an
   ambient copy can hide the rider and keep the empty plinth. */
export function godivaSvg(fill, x, y, s) {
  return `<g class="festive-godiva" transform="translate(${x} ${y}) scale(${s})" fill="${fill}">
        <g class="festive-godiva-plinth"><path d="M-46 0h92v6h-6v34h-80V6h-6z"/></g>
        <g class="festive-godiva-rider">
        <path d="M-34 -63 C-12 -68 10 -68 24 -68 C32 -76 40 -88 48 -94 L50 -101 L54 -94 C62 -88 70 -80 74 -72 C74 -68 70 -66 66 -67 C62 -69 58 -71 55 -71 C52 -64 48 -56 45 -49 C44 -42 40 -37 34 -36 L-24 -36 C-34 -37 -42 -44 -42 -52 C-42 -58 -39 -62 -34 -63Z"/>
        <path d="M-40 -56 C-52 -52 -55 -36 -52 -16 C-49 -28 -46 -38 -40 -46Z"/>
        <g class="festive-godiva-legs"><path d="M-36 -40 L-38 0 L-31 0 L-27 -38Z M-22 -38 L-19 0 L-12 0 L-14 -38Z M22 -38 L23 0 L30 0 L30 -38Z M34 -40 L46 -24 L41 -6 L47 -6 L53 -24 L42 -44Z"/></g>
        <path d="M-6 -64 C-6 -78 -4 -90 0 -97 L8 -97 C10 -90 10 -78 10 -64Z"/>
        <circle cx="4" cy="-104" r="7"/>
        <path d="M-1 -110 C-12 -104 -18 -88 -20 -70 C-22 -60 -25 -52 -30 -46 C-19 -50 -10 -58 -6 -66 C-4 -78 -2 -92 4 -106Z"/>
        <path d="M8 -90 C18 -84 28 -78 38 -76 L39 -72 C28 -73 16 -78 6 -83Z"/>
        </g>
      </g>`;
}

/* Exported for the moment layer (C35): the coventry-lights and godiva-ride
   moments repaint this skyline across the whole stage. */
export function coventrySceneMarkup(ground, moon = false, lighting = null) {
  const dark = shade(ground, -0.48);
  const mid = shade(ground, -0.3);
  const spires = [
    "M396 900V728h16v-10h28v10h16V900Z M404 718L426 520L448 718Z",                       // Christ Church
    "M728 900V700h64V900Z M724 700l6-26 6 26Z M784 700l6-26 6 26Z M736 700L760 468L784 700Z", // Holy Trinity
    "M1058 900V660h12v-12h60v12h12V900Z M1074 648V606h52v42Z M1078 606L1100 392L1122 606Z M1050 900V770h8V900Z M1142 900V770h8V900Z", // St Michael's
  ].join(" ");
  const ruin = "M1150 900V806l20-6 14 8 30-4 22 10 40-8 26 6 34-6 30 8 28-6 26 6 30-4 22 8 18-6V900Z" + archWindows(1170, 1450, 838, 892, 30, 26);
  let saw = "";
  for (let i = 0; i < 8; i += 1) saw += `M${1508 + i * 28} 900l14-60 14 60Z`;
  const cathedral = `M1500 900V744l230-14v170Z${saw}M1512 744L1517 606L1522 744Z`;
  const widths = [80, 70, 90, 80, 90, 70, 80, 90, 70, 80];
  const heights = [42, 36, 48, 42, 36, 48, 42];
  let terraces = "";
  for (let x = 0, i = 0; x < 1920; i += 1) {
    const w = widths[i % widths.length];
    const h = heights[i % heights.length];
    // Leave an open square (x 130-350) so Lady Godiva stands against the sky.
    if (x + w <= 130 || x >= 350) terraces += `M${x} 1020V${930 - h}l${w / 2} -26l${w / 2} 26V1020Z`;
    x += w;
  }
  terraces += "M130 1020V938h220V1020Z";
  const lightingActive = Boolean(lighting);
  const glassColours = SKYLINE_GLASS_COLOURS;
  const glass = lightingActive
    ? glassColours.map((c, i) => `<rect class="festive-glass-pane" data-skyline-pane="${i}" x="${1530 + i * 24}" y="760" width="6" height="64" fill="${c}" style="color:${c}" opacity="0"/>`).join("")
    : glassColours.map((c, i) => `<rect x="${1530 + i * 24}" y="760" width="6" height="64" fill="${c}" opacity="0.85"/>`).join("");
  const windowSpots = [[60, 904, ""], [520, 908, " festive-window-b"], [880, 902, " festive-window-c"], [1240, 906, ""], [1610, 900, " festive-window-b"], [1820, 904, " festive-window-c"]];
  const windows = lightingActive
    ? SKYLINE_WINDOWS.slice(0, Math.max(1, Math.min(SKYLINE_WINDOWS.length, Number(lighting.windows) || SKYLINE_WINDOWS.length)))
      .map(([x, y], i) => `<rect class="festive-skyline-window" data-skyline-window="${i}" x="${x}" y="${y}" width="16" height="20" opacity="0"/>`).join("")
    : windowSpots.map(([x, y, cls]) => `<rect class="festive-window${cls}" x="${x}" y="${y}" width="16" height="20"/>`).join("");
  // coventry-moon (last orders): the moon-horizon crescent and stars above the spires.
  const stars = moon ? `<g fill="#dbe4ff"><circle class="festive-star" cx="1440" cy="130" r="4"/><circle class="festive-star festive-star-b" cx="1780" cy="280" r="3.4"/>
        <circle class="festive-star festive-star-c" cx="1535" cy="260" r="3"/><circle class="festive-star festive-star-b" cx="1840" cy="140" r="3"/>
        <circle class="festive-star festive-star-c" cx="1250" cy="200" r="3"/></g>` : "";
  const sky = lightingActive
    ? `<defs><clipPath id="festive-sky-clip"><rect x="0" y="0" width="1920" height="900"/></clipPath></defs><g clip-path="url(#festive-sky-clip)"><g class="festive-moon-group" data-skyline-moon style="transform:translateY(760px);display:none"><circle class="festive-moon" cx="1640" cy="170" r="76" fill="#f4e7b5"/><circle cx="1668" cy="153" r="68" fill="${ground}"/></g></g>${stars}`
    : (moon ? `<circle class="festive-moon" cx="1640" cy="170" r="76" fill="#f4e7b5"/><circle cx="1668" cy="153" r="68" fill="${ground}"/>
      ${stars}` : "");
  return `<svg class="festive-scene festive-scene-coventry${moon ? " festive-scene-coventry-moon" : ""}" viewBox="0 0 1920 1080" aria-hidden="true" focusable="false">
      ${sky}
      <path d="M0 900V836h90v-30h40V900Z M330 900V836h80v44h60V900Z M1780 900v-70h60v-24h80V900Z" fill="${mid}"/>
      <path class="festive-spires" d="${spires} ${cathedral}" fill="${dark}"/>
      <path class="festive-ruins" fill-rule="evenodd" d="${ruin}" fill="${dark}"/>
      <path d="${terraces}" fill="${dark}"/>
      ${godivaSvg(dark, 236, 880, 1.5)}
      <g class="festive-glass"${lightingActive ? " data-skyline-glass" : ""}>${glass}</g>
      <g fill="#f2c46a">${windows}</g>
      <path d="M0 1015q240-50 480 0t480 0t480 0t480 0v65H0z" fill="#e9eef6"/>
    </svg>`;
}

function sceneMarkup(name, ground, lighting = null) {
  if (name === "coventry" || name === "coventry-moon") {
    return coventrySceneMarkup(ground, name === "coventry-moon", lighting);
  }
  if (name === "rooftops") {
    return `<svg class="festive-scene festive-scene-rooftops" viewBox="0 0 1920 1080" aria-hidden="true" focusable="false">
      <path d="M0 900h210v-92l70-60 70 60v92h170v-140h150v140h220l90-82 90 82h250v-108h180v108h420v180H0z" fill="${shade(ground, -0.48)}"/>
      <g fill="#f2c46a">
        <rect class="festive-window" x="250" y="842" width="22" height="28"/><rect class="festive-window festive-window-b" x="560" y="806" width="20" height="30"/>
        <rect class="festive-window festive-window-c" x="1090" y="850" width="24" height="28"/><rect class="festive-window festive-window-b" x="1400" y="870" width="20" height="26"/>
        <rect class="festive-window festive-window-c" x="1665" y="842" width="22" height="28"/>
      </g>
      <path d="M0 1015q240-50 480 0t480 0t480 0t480 0v65H0z" fill="#e9eef6"/>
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
  // 6 Dec 2026 (David): the lead reindeer holds its head up high, with no glow.
  const leg = (d, dark, alt) =>
    `<path class="festive-reindeer-leg${alt ? " festive-reindeer-leg-alt" : ""}" d="${d}" stroke="${dark ? "#4a2f1a" : "#5a3a22"}" stroke-width="5" fill="none" stroke-linecap="round"/>`;
  return `<g class="festive-reindeer${lead ? " festive-reindeer-lead" : ""}" transform="translate(${x},${y})">
      ${leg("M30 52L12 62L2 60", true, false)}${leg("M36 54L18 70L10 70", false, true)}
      ${leg("M70 54L92 60L100 54", true, true)}${leg("M74 52L94 66L104 64", false, false)}
      <ellipse cx="52" cy="44" rx="33" ry="15" fill="#8a5a2b"/>
      <ellipse cx="54" cy="52" rx="24" ry="6" fill="#c9a27a"/>
      <ellipse cx="21" cy="40" rx="7" ry="8" fill="#efe3c8"/>
      <path d="M16 34q-6-2-8 2q4 2 8 2z" fill="#efe3c8"/>
      <g class="festive-reindeer-head"${lead ? ' transform="rotate(-16 74 42)"' : ""}>
      <path d="M68 46L74 32L88 10L97 14L86 44z" fill="#8a5a2b"/>
      <path d="M74 40L86 18L90 20L82 42z" fill="#efe3c8"/>
      <ellipse cx="96" cy="10" rx="12" ry="7" fill="#8a5a2b" transform="rotate(-18 96 10)"/>
      <ellipse cx="107" cy="7" rx="5" ry="4" fill="#a8774a" transform="rotate(-18 107 7)"/>
      <circle cx="111" cy="5" r="2.2" fill="#2b1a10"/><circle cx="97" cy="7" r="1.6" fill="#1a1a1a"/>
      <path d="M89 4q-6-6-4-10q4 2 6 8z" fill="#6e4524"/>
      <g stroke="#ecdcb4" stroke-width="2.6" fill="none" stroke-linecap="round"><path d="M92 2Q86-12 74-20"/><path d="M84-10L76-8"/><path d="M80-16L82-26"/><path d="M96 1Q98-14 90-26"/><path d="M96-12L104-18"/><path d="M93-20L98-28"/></g>
      </g>
      <path d="M70 34Q78 44 84 50" stroke="#e9c46a" stroke-width="4" fill="none"/>
      <circle cx="80" cy="47" r="3.2" fill="#e9c46a"/><circle cx="74" cy="41" r="3.2" fill="#e9c46a"/>
    </g>`;
}

function flybySvg() {
  // Travels left to right: sleigh at the back (left), the reindeer team in front (right).
  // The lead reindeer holds its head up high (David, 6 Dec 2026): nothing glowing,
  // and never a red nose (a protected character).
  return `<svg viewBox="0 -40 470 190" aria-hidden="true" focusable="false">
    <path d="M150 92L300 70M150 96L410 52" stroke="#e9c46a" stroke-width="2"/>
    <g class="festive-reindeer-team">${reindeerSvg(200, 34)}${reindeerSvg(318, 10, true)}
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
  // The fly-by must be able to stack above the stage. It cannot do that from
  // inside .ng-ambient (z-index 1, with opacity forming a stacking context),
  // so only the airborne overlay is reparented to the shell; the skyline,
  // pattern and snow stay ambient as before.
  const flybyHost = ambient.closest?.(".ng-shell") || ambient;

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
  // C35: a big moment suppresses fly-by starts for its run plus 30 s either
  // side; suppressFlyby(ms) extends the blackout window.
  let flybyBlockedUntil = 0;
  // C38: minutes-from-curtain is owned by the engine (it knows preview pins
  // and the simulated clock). The layer only reads the callback once a
  // second and mutates the existing skyline nodes.
  let lightingMinutesSource = null;

  function currentLightingState() {
    if (!config?.lighting) {
      return null;
    }
    const minutes = typeof lightingMinutesSource === "function"
      ? lightingMinutesSource()
      : lightingMinutesSource;
    if (!Number.isFinite(Number(minutes))) {
      return null;
    }
    return skylineLighting(config.lighting, Number(minutes));
  }

  function applyLightingState() {
    const state = currentLightingState();
    if (state) {
      applySkylineLighting(staticRoot, state);
    }
  }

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
    const key = JSON.stringify({ moodId, phase, mood, snowline: config.snowline === true, lighting: Boolean(config.lighting) });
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
    const scene = sceneMarkup(motifs.scene, ground, config.lighting || null);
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
    const lighting = currentLightingState();
    if (lighting) {
      applySkylineLighting(staticRoot, lighting);
    }
  }

  function lightingTick() {
    const lighting = currentLightingState();
    if (lighting) {
      applySkylineLighting(staticRoot, lighting);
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
    // Fly-by cadence and suppression are pacing, not time of day: they stay
    // on the real clock even under a `clock=` override.
    const now = Date.now();
    if (now < flybyBlockedUntil) return false;
    const everyMs = Math.max(1, Number(config.flyby.every_seconds) || 180) * 1000;
    if (!force && lastFlybyAt && now - lastFlybyAt < everyMs) return false;
    lastFlybyAt = now;
    const node = document.createElement("div");
    node.className = "festive-flyby";
    node.dataset.direction = "left-to-right";
    node.innerHTML = `<div class="festive-flyby-bob">${flybySvg()}</div>`;
    node.addEventListener("animationend", removeFlyby, { once: true });
    flybyHost.appendChild(node);
    flybyActive = node;
    window.setTimeout(() => {
      if (flybyActive === node) removeFlyby();
    }, 9600);
    return true;
  }

  const flybyTimer = window.setInterval(() => startFlyby(false), 1000);
  const lightingTimer = window.setInterval(lightingTick, 1000);

  return {
    update({ theme, mood = null, phase: nextPhase = null, reducedMotion = false, lightingMinutes = null } = {}) {
      config = theme?.festive || null;
      moodId = mood;
      phase = nextPhase;
      reduced = reducedMotion === true;
      lightingMinutesSource = lightingMinutes;
      document.body.classList.toggle("festive-snowline-active", config?.snowline === true);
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
    // C35 moment gates: the takeover reuses the two-beat check, and the
    // scheduler suppresses fly-bys around each moment.
    revealPending,
    suppressFlyby(ms) {
      // The suppression window is a duration measured in real elapsed time,
      // deliberately unaffected by the simulated time-of-day clock.
      const until = Date.now() + Math.max(0, Number(ms) || 0);
      flybyBlockedUntil = Math.max(flybyBlockedUntil, until);
      // Nothing may cross inside the blackout window - one already in
      // flight comes down too.
      removeFlyby();
    },
    destroy() {
      window.clearInterval(flybyTimer);
      window.clearInterval(lightingTimer);
      stopSnow();
      removeFlyby();
      root.remove();
    },
  };
}
