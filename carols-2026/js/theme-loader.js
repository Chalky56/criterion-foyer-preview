import { getActiveShow } from "./show-resolver.js";

// Complete house tokens mean a missing show token never reveals a previous
// production's palette or artwork.
export const HOUSE_THEME = Object.freeze({
  schema_version: 1,
  colours: { ground: "#02101E", accent: "#C7A45A", secondary: "#6BA5C4", text: "#F3EFD2", muted_text: "#C7BE9E" },
  fonts: { headline: "Oswald", body: "Inter", eyebrow: "JetBrains Mono", handwriting: "Inter", body_weight: 400 },
  headline_case: "upper",
  watermark: { image: "assets/criterion-roof-mark-outline.svg", opacity: 0.12, position: "bottom-right" },
  texture: { image: null, opacity: 0 },
  // The house default for `marks` is none (foyer-surfaces.md rule 6): a
  // pack without the key renders exactly as before.
  marks: {},
  poster_frame: "mat",
  phase_intensity: { preshow: 1, interval: 0.9, postshow: 0.65, holding: 0.4 },
  motion: { photos: true, particles: false },
  // Opt-in event decoration. Null is the complete house default: a theme
  // without the block draws no festive layer at all.
  festive: null,
});

const APPROVED_FONTS = new Set([
  "Anton",
  "Bebas Neue",
  "Caveat",
  "Fredoka",
  "Homemade Apple",
  "IM Fell English",
  "Inter",
  "JetBrains Mono",
  "Mountains of Christmas",
  "Oswald",
  "Rye",
]);
const FONT_GENERIC_FALLBACKS = {
  "Anton": "sans-serif",
  "Bebas Neue": "sans-serif",
  "Caveat": "cursive",
  "Fredoka": "sans-serif",
  "Homemade Apple": "cursive",
  "IM Fell English": "serif",
  "Inter": "sans-serif",
  "JetBrains Mono": "monospace",
  "Mountains of Christmas": "cursive",
  "Oswald": "sans-serif",
  "Rye": "serif",
};
const POSTER_FRAMES = new Set(["mat", "mount", "flush"]);
const HEADLINE_CASES = new Set(["upper", "as_written"]);

/* Theme `marks` (C23): small motif images hung off engine anchor points
   (the SiL heart before the eyebrow, the ink-dot full stop after the
   title). `colour` names a theme colour token and resolves to its value;
   an unknown name falls back to `text` with one console warning, and a
   mark with no image is dropped with one warning. Warn-once per distinct
   fault, the warnedClips pattern in slide-templates.js. */
const MARK_COLOUR_TOKENS = new Set(["secondary", "text", "accent", "muted_text"]);
const warnedMarks = new Set();

function warnMarkOnce(message) {
  if (warnedMarks.has(message)) {
    return;
  }
  warnedMarks.add(message);
  console.warn(message);
}

function markImageUrl(image, brandingBase) {
  const file = String(image || "");
  if (!file) return "";
  if (file.startsWith("assets/")) return file;
  return brandingBase ? `${brandingBase.replace(/\/+$/, "")}/${file}` : file;
}

function normalizeMarks(marks, colours, brandingBase) {
  const out = {};
  for (const [key, mark] of Object.entries(marks || {})) {
    if (!mark || typeof mark !== "object") {
      continue;
    }
    if (!mark.image) {
      warnMarkOnce(`Theme mark '${key}' names no image - the mark is skipped.`);
      continue;
    }
    let colourName = mark.colour || "text";
    if (!MARK_COLOUR_TOKENS.has(colourName)) {
      warnMarkOnce(`Theme mark '${key}' names unknown colour '${mark.colour}' - falling back to 'text'.`);
      colourName = "text";
    }
    out[key] = {
      image: String(mark.image),
      url: markImageUrl(mark.image, brandingBase),
      colour: colours[colourName] || colours.text,
      templates: Array.isArray(mark.templates) ? mark.templates.map(String) : [],
    };
  }
  return out;
}

/* A mark image that does not serve draws nothing - a CSS mask with a dead
   URL paints empty, never a broken-image box - but it must not go quietly:
   drop it here, one console warning each, so the card carries no empty
   span and the missing file is visible in the log. */
export async function verifyMarkImages(marks) {
  const entries = Object.entries(marks || {});
  if (!entries.length) {
    return {};
  }
  const checked = await Promise.all(entries.map(async ([key, mark]) => {
    try {
      const response = await fetch(mark.url, { method: "HEAD", cache: "no-store" });
      if (response.ok) {
        return [key, mark];
      }
    } catch (error) {
      // fall through to the warn below
    }
    warnMarkOnce(`Theme mark '${key}' image '${mark.image}' did not serve - the mark is skipped.`);
    return null;
  }));
  return Object.fromEntries(checked.filter(Boolean));
}

function fontToken(value, fallback) {
  if (!APPROVED_FONTS.has(value)) {
    return fallback;
  }
  return `'${value}', ${FONT_GENERIC_FALLBACKS[value] || "sans-serif"}`;
}
function assetUrl(image, brandingBase, fallback) {
  if (!image) return fallback;
  return image.startsWith("assets/") ? `url('${image}')` : `url('${brandingBase}/${image}')`;
}

function finiteClamp(value, min, max) {
  const number = Number(value);
  if (!Number.isFinite(number)) return null;
  return Math.max(min, Math.min(max, number));
}

/* The festive block is opt-in decoration, not a partial repaint of the house
   theme. Normalisation copies only values the engine understands; unknown
   pattern/scene names are deliberately preserved so the layer and the render
   check can warn about them rather than silently mistyping a different motif. */
function normalizeFestive(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return null;
  }
  const out = {};
  if (raw.snowline === true) out.snowline = true;
  const snowDensity = finiteClamp(raw.snow?.density, 0, 1);
  if (snowDensity !== null && snowDensity > 0) out.snow = { density: snowDensity };
  if (raw.flyby && typeof raw.flyby === "object") {
    const every = Number(raw.flyby.every_seconds);
    out.flyby = {
      every_seconds: Number.isFinite(every) && every > 0 ? every : 180,
      moods: Array.isArray(raw.flyby.moods) ? raw.flyby.moods.map(String) : [],
      greeting_cards: raw.flyby.greeting_cards === true,
    };
  }
  if (raw.default_layout === "full-bleed" || raw.default_layout === "framed") {
    out.default_layout = raw.default_layout;
  }
  if (raw.joke_prop === "cracker") out.joke_prop = "cracker";
  if (raw.quiz_prop === "advent-door") out.quiz_prop = "advent-door";
  /* C38: skyline lighting is all-or-nothing. A partial or malformed block
     must not invent a half-lit state, so every required pair and count is
     validated before any of it reaches the layer; invalid means the pack
     keeps the pre-C38 flickering windows. */
  if (raw.lighting && typeof raw.lighting === "object" && !Array.isArray(raw.lighting)) {
    const source = raw.lighting;
    const pairKeys = ["windows_on", "windows_off", "glass_on", "glass_pulse", "glass_off", "moon_rise"];
    const windows = Number(source.windows);
    const keepOn = Number(source.keep_on);
    const pairsValid = pairKeys.every(key => {
      const pair = source[key];
      return Array.isArray(pair) && pair.length >= 2
        && Number.isFinite(Number(pair[0])) && Number.isFinite(Number(pair[1]))
        && Number(pair[0]) < Number(pair[1]);
    });
    if (pairsValid
      && Number.isInteger(windows) && windows >= 1 && windows <= 16
      && Number.isInteger(keepOn) && keepOn >= 0 && keepOn <= windows) {
      out.lighting = {
        windows,
        keep_on: keepOn,
        ...Object.fromEntries(pairKeys.map(key => [key, [Number(source[key][0]), Number(source[key][1])]])),
      };
    }
  }
  if (raw.moods && typeof raw.moods === "object" && !Array.isArray(raw.moods)) {
    const moods = {};
    for (const [id, mood] of Object.entries(raw.moods)) {
      if (!mood || typeof mood !== "object") continue;
      const entry = {};
      if (typeof mood.ground === "string" && mood.ground.trim()) entry.ground = mood.ground.trim();
      if (typeof mood.pattern === "string" && mood.pattern.trim()) entry.pattern = mood.pattern.trim();
      if (typeof mood.scene === "string" && mood.scene.trim()) entry.scene = mood.scene.trim();
      const moodSnow = finiteClamp(mood.snow, 0, 1);
      if (moodSnow !== null) entry.snow = moodSnow;
      if (Object.keys(entry).length) moods[id] = entry;
    }
    if (Object.keys(moods).length) out.moods = moods;
  }
  /* C35: festive.moments - one takeover per mood, keyed by mood id. Values
     are copied untyped (kind included) so the render check can warn on an
     unknown kind rather than have the normaliser silently drop it. */
  if (raw.moments && typeof raw.moments === "object" && !Array.isArray(raw.moments)) {
    const moments = {};
    for (const [moodId, moment] of Object.entries(raw.moments)) {
      if (!moment || typeof moment !== "object" || Array.isArray(moment)) continue;
      const entry = { kind: typeof moment.kind === "string" ? moment.kind.trim() : "" };
      for (const key of ["first_at_minutes", "every_minutes", "duration_seconds"]) {
        const value = Number(moment[key]);
        if (Number.isFinite(value) && value > 0) entry[key] = value;
      }
      for (const key of ["video", "then_group", "sound", "caption"]) {
        if (typeof moment[key] === "string" && moment[key].trim()) {
          entry[key] = moment[key].trim();
        }
      }
      moments[moodId] = entry;
    }
    if (Object.keys(moments).length) out.moments = moments;
  }
  /* C35: festive.audio - synthesized Web Audio cues on the moments only.
     Windows are ["HH:MM","HH:MM"] clock ranges (local time, may cross
     midnight); a moment plays its sound only inside one. */
  if (raw.audio && typeof raw.audio === "object" && !Array.isArray(raw.audio)) {
    const volume = finiteClamp(raw.audio.volume, 0, 1);
    const windows = (Array.isArray(raw.audio.windows) ? raw.audio.windows : [])
      .filter(pair => Array.isArray(pair) && pair.length >= 2
        && /^\d{2}:\d{2}$/.test(String(pair[0])) && /^\d{2}:\d{2}$/.test(String(pair[1])))
      .map(pair => [String(pair[0]), String(pair[1])]);
    out.audio = { enabled: raw.audio.enabled === true, volume: volume ?? 0.5, windows };
  }
  return Object.keys(out).length ? out : null;
}

export function normalizeTheme(theme = {}, brandingBase = "") {
  const colours = theme.colours || {};
  const resolvedColours = {
    ground: colours.ground || colours.gradient || colours.background || colours.ink || HOUSE_THEME.colours.ground,
    accent: colours.accent || colours.poster_yellow || HOUSE_THEME.colours.accent,
    secondary: colours.secondary || colours.neon_cyan || colours.primary || HOUSE_THEME.colours.secondary,
    text: colours.text || colours.background_text || colours.primary_text || colours.cream || HOUSE_THEME.colours.text,
    muted_text: colours.muted_text || colours.cream_2 || colours.lavender || HOUSE_THEME.colours.muted_text,
  };
  return {
    schemaVersion: theme.schema_version === 1 ? 1 : HOUSE_THEME.schema_version,
    colours: resolvedColours,
    fonts: {
      headline: theme.fonts?.headline || HOUSE_THEME.fonts.headline,
      body: theme.fonts?.body || HOUSE_THEME.fonts.body,
      eyebrow: theme.fonts?.eyebrow || HOUSE_THEME.fonts.eyebrow,
      handwriting: theme.fonts?.handwriting || theme.fonts?.body || HOUSE_THEME.fonts.handwriting,
      // C30b: 400 or 600 (Fredoka semibold under festive themes); anything
      // else resolves to the 400 default so existing packs never change.
      bodyWeight: Number(theme.fonts?.body_weight) === 600 ? 600 : HOUSE_THEME.fonts.body_weight,
    },
    watermark: { ...HOUSE_THEME.watermark, ...(theme.watermark || {}) },
    texture: { ...HOUSE_THEME.texture, ...(theme.texture || {}) },
    posterFrame: POSTER_FRAMES.has(theme.poster_frame) ? theme.poster_frame : HOUSE_THEME.poster_frame,
    headlineCase: HEADLINE_CASES.has(theme.headline_case) ? theme.headline_case : HOUSE_THEME.headline_case,
    phaseIntensity: { ...HOUSE_THEME.phase_intensity, ...(theme.phase_intensity || {}) },
    motion: { ...HOUSE_THEME.motion, ...(theme.motion || {}) },
    marks: normalizeMarks(theme.marks, resolvedColours, brandingBase),
    festive: normalizeFestive(theme.festive),
  };
}

export function applyThemeTokens(theme, brandingBase = "") {
  const root = document.documentElement;
  const resolved = normalizeTheme(theme, brandingBase);
  const tokens = {
    "--colour-background": resolved.colours.ground,
    "--colour-primary": resolved.colours.secondary,
    "--colour-primary-text": resolved.colours.text,
    "--colour-accent": resolved.colours.accent,
    "--colour-background-text": resolved.colours.text,
    "--ink": resolved.colours.ground,
    "--ink-2": resolved.colours.ground,
    "--ink-3": resolved.colours.ground,
    "--neon-magenta": resolved.colours.accent,
    "--neon-cyan": resolved.colours.secondary,
    "--poster-yellow": resolved.colours.accent,
    "--cream": resolved.colours.text,
    "--cream-2": resolved.colours.muted_text,
    "--lavender": resolved.colours.muted_text,
    "--font-headline": fontToken(resolved.fonts.headline, "'Oswald', sans-serif"),
    "--font-body": fontToken(resolved.fonts.body, "'Inter', sans-serif"),
    "--font-eyebrow": fontToken(resolved.fonts.eyebrow, "'JetBrains Mono', monospace"),
    "--font-handwriting": fontToken(resolved.fonts.handwriting, "'Inter', sans-serif"),
    "--font-body-weight": String(resolved.fonts.bodyWeight),
    "--watermark-image": assetUrl(resolved.watermark.image, brandingBase, "url('assets/criterion-roof-mark-outline.svg')"),
    "--watermark-opacity": String(resolved.watermark.opacity),
    "--texture-image": assetUrl(resolved.texture.image, brandingBase, "none"),
    "--texture-opacity": String(resolved.texture.opacity),
    "--phase-intensity-preshow": String(resolved.phaseIntensity.preshow),
    "--phase-intensity-interval": String(resolved.phaseIntensity.interval),
    "--phase-intensity-postshow": String(resolved.phaseIntensity.postshow),
    "--phase-intensity-holding": String(resolved.phaseIntensity.holding),
  };
  Object.entries(tokens).forEach(([key, value]) => root.style.setProperty(key, value));
  // Legacy show packs retain their signed-off palette names. They are scoped
  // show data, not engine defaults, so Popcorn can still render historically.
  const legacyPalette = {
    "--ink": "ink", "--ink-2": "ink_2", "--ink-3": "ink_3",
    "--neon-magenta": "neon_magenta", "--neon-cyan": "neon_cyan",
    "--neon-violet": "neon_violet", "--poster-yellow": "poster_yellow",
    "--poster-red": "poster_red", "--cream": "cream", "--cream-2": "cream_2",
    "--lavender": "lavender", "--white": "white", "--dim": "dim",
  };
  Object.entries(legacyPalette).forEach(([token, key]) => {
    if (theme.colours?.[key]) root.style.setProperty(token, theme.colours[key]);
  });
  root.dataset.posterFrame = resolved.posterFrame;
  root.dataset.headlineCase = resolved.headlineCase;
  root.dataset.watermarkPosition = resolved.watermark.position;
  root.dataset.themeSchema = String(resolved.schemaVersion);
  return resolved;
}

export async function loadTheme() {
  const activeShow = await getActiveShow();
  let resolved = applyThemeTokens(HOUSE_THEME);
  if (!activeShow?.paths?.branding) return resolved;
  try {
    const response = await fetch(`${activeShow.paths.branding}/theme.json?t=${Date.now()}`, { cache: "no-store" });
    if (!response.ok) return resolved;
    const theme = await response.json();
    resolved = applyThemeTokens(theme, activeShow.paths.branding);
    resolved.marks = await verifyMarkImages(resolved.marks);
    return resolved;
  } catch (error) {
    console.warn("Theme unavailable; using Criterion house theme:", error);
    return resolved;
  }
}
