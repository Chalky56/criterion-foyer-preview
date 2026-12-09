/*
  slide-templates.js — Foyer live-HTML slide registry (FOY-01).

  Single source of truth for foyer slide DESIGN. Each entry maps a template
  key -> a pure function (item, ctx) => HTMLString that returns the INNER
  markup of a `.slide` (the renderer wraps it in `<div class="slide active">`).

  Ported from shows/popcorn-2026/foyer-pack/popcorn-foyer.html
  (sections P01-P13, I01-I03, X01-X10, XP1-XP2). That signed-off file is the content/design reference;
  this registry is the production rendering implementation.

  ctx shape (loaded once in nextgen-foyer.html buildScheduler()):
    {
      show:            <show.json>,
      nextProductions: <next_productions.json>,
      archiveMemories: <archive_memories.json>,
      countdown:       { minutes, state },
      foyerPackBase:   "<origin>/shows/<id>/foyer-pack"   // real <img> base
    }

  Real images (posters/people/archive) MUST resolve against foyerPackBase,
  not the page origin, and keep the preview's graceful onerror fallback.
*/

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const ASSET_CACHE = "20261210lights"; // bumped 10 Dec 2026 (skyline lighting, Godiva visibility and quiz advent door, C38; was 20261209clock): every ?v= tag in nextgen-foyer.html must equal this - test_foyer_framed_cracker.py checks

/* Stage geometry is written against the 1920x1080 .ng-shell canvas, which
   is a size query container (C34). Plain inline declarations get a cq twin
   after the vw one (e.g. font-size:11vw;font-size:11cqw;) - the vw form is
   the fallback where container units are unknown (OBS's CEF may be old),
   and at 1920x1080 the two are identical. Custom properties cannot twin
   the same way - a second --x: declaration always wins, supported or not -
   so their values are picked here at runtime instead: cqmin where
   supported (resolves against .ng-shell where the var is used), vmin
   elsewhere (identical on the foyer screen). */
const CANVAS_MIN = (typeof CSS !== "undefined" && CSS.supports &&
                    CSS.supports("width", "1cqmin")) ? "cqmin" : "vmin";

function asset(ctx, path) {
  if (!path) {
    return "";
  }
  const base = (ctx && ctx.foyerPackBase) ? ctx.foyerPackBase.replace(/\/$/, "") : "";
  const suffix = ASSET_CACHE ? `?v=${ASSET_CACHE}` : "";
  return `${base}/${String(path).replace(/^\//, "")}${suffix}`;
}

function motionEnabled(ctx, itemOverride) {
  if (typeof itemOverride === "boolean") return itemOverride;
  return ctx.theme?.motion?.photos !== false;
}

function particlesEnabled(ctx, itemOverride) {
  if (itemOverride === false) return false;
  if (itemOverride === true) return ctx.theme?.motion?.particles !== false;
  return ctx.theme?.motion?.particles === true;
}

function seededRandom(seed) {
  // Mulberry32 PRNG. Seed should be a stable string/number per slide.
  let t = Number(seed);
  if (Number.isNaN(t)) {
    for (let i = 0; i < String(seed).length; i += 1) {
      t = (t * 31 + String(seed).charCodeAt(i)) >>> 0;
    }
  }
  return function next() {
    t += 0x6D2B79F5;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

/* Inline emphasis convention: {word} in show copy renders the braced word in the
   theme's emphasis colour. The swap happens AFTER toUpperCase() - braces are
   unaffected by it - so no HTML ever lives in the show JSON. plain() strips the
   braces for the handful of places the same string is used as plain text.
   Added 2026-09-10 for Underdog's "THIS IS {NOT} A STORY..." headline. */
const EM_BRACES = /\{([^{}]*)\}/g;

function emphasise(text) {
  return String(text ?? "").replace(EM_BRACES, '<span class="hl-em">$1</span>');
}

function plain(text) {
  return String(text ?? "").replace(EM_BRACES, "$1");
}

/* headline_case theme token ("upper" | "as_written"), applied by theme-loader.js
   as <html data-headline-case>. upper() is the ONE switch: every headline-tier
   string goes through it, so "as_written" renders titles and headlines in the
   pack's own casing, {braces} emphasis still applied. caps() never reads the
   token - eyebrows, credits, badges and fallback placeholder labels are
   small-caps design elements, not headlines, and stay in capitals either way.
   No document (node render check, tests) reads as the "upper" default. */
function headlineAsWritten() {
  return typeof document !== "undefined"
    && document.documentElement?.dataset?.headlineCase === "as_written";
}

/* HTML entities must survive the capitals pass: "&mdash;".toUpperCase() is
   "&MDASH;", which is not an entity and would render as literal text. The
   capitals run segment-wise between entities so "Phones off &mdash;" becomes
   "PHONES OFF &mdash;" - byte-identical to writing the caps by hand (C20). */
const HTML_ENTITY = /&(?:#[0-9]+|#[xX][0-9a-fA-F]+|[a-zA-Z][a-zA-Z0-9]*);/g;

function caps(value) {
  const text = String(value || "");
  let out = "";
  let last = 0;
  for (const match of text.matchAll(HTML_ENTITY)) {
    out += text.slice(last, match.index).toUpperCase() + match[0];
    last = match.index + match[0].length;
  }
  return emphasise(out + text.slice(last).toUpperCase());
}

function upper(value) {
  return headlineAsWritten() ? emphasise(String(value || "")) : caps(value);
}

/* Theme `marks` (C23, October 2026 - schema: THEME-SCHEMA.md). A show may
   hang a small motif image off two engine anchor points: `eyebrow` draws
   before the eyebrow text, `title_end` sits after the title's last word
   like a full stop. The mark is a CSS mask over a block of the resolved
   theme colour, so the SVG's own fill never matters - the SiL heart is
   `secondary`, a mark colour that must never carry text
   (foyer-surfaces.md rule 3). theme.marks is normalised by
   theme-loader.js (missing images already dropped there); a theme without
   the key resolves marks to {} and every call returns "". */
function themeMark(ctx, markKey, templateKey) {
  const mark = ctx?.theme?.marks?.[markKey];
  if (!mark || !mark.url || !(mark.templates || []).includes(templateKey)) {
    return "";
  }
  // Show-authored fields land in a style attribute: strip the characters
  // that could break out of it. A mark never carries text (foyer rule 3).
  const url = String(mark.url).replace(/["'\\<>`()]/g, "");
  const colour = String(mark.colour || "").replace(/["'\\<>`;()]/g, "");
  const cls = String(markKey).replace(/_/g, "-");
  return `<span class="mark mark-${cls}" data-mark="${markKey}" style="--mark-image:url('${url}');--mark-colour:${colour}" aria-hidden="true"></span>`;
}

/* `title_end` is a full stop: it must never wrap onto a line of its own,
   so it rides inside a nowrap span with the title's last word. The split
   happens on the RAW title, before upper()/caps() turns it into markup,
   at the last space outside {braces} emphasis - a title ending in a braced
   word keeps the whole word inside the tail. */
function titleWithEndMark(title, markHtml) {
  const text = String(title || "").replace(/\s+$/, "");
  let depth = 0;
  let cut = -1;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (ch === "{") {
      depth += 1;
    } else if (ch === "}") {
      depth = Math.max(0, depth - 1);
    } else if (ch === " " && depth === 0) {
      cut = i;
    }
  }
  const lead = cut === -1 ? "" : text.slice(0, cut);
  const last = cut === -1 ? text : text.slice(cut + 1);
  if (!last) {
    return `${upper(text)}${markHtml}`;
  }
  return `${lead ? `${upper(lead)} ` : ""}<span class="title-tail">${upper(last)}${markHtml}</span>`;
}

function parseDate(iso) {
  if (!iso) {
    return null;
  }
  const parts = String(iso).split("-").map(Number);
  if (parts.length < 3 || parts.some(Number.isNaN)) {
    return null;
  }
  return new Date(parts[0], parts[1] - 1, parts[2]);
}

function formatDay(iso) {
  const date = parseDate(iso);
  if (!date) {
    return String(iso || "");
  }
  return `${WEEKDAYS[date.getDay()]} ${date.getDate()} ${MONTHS[date.getMonth()]}`;
}

/* Run-date range for the footline. Reads as a run, not a machine interval:
   the year prints once when both ends share it, an en dash (not the "/"
   separator used elsewhere) joins the ends, a one-day or one-sided run
   prints a single date, and no usable dates prints nothing - callers must
   not wrap an empty result in a <p class="footline">. */
function formatRange(first, last) {
  const start = parseDate(first);
  const end = parseDate(last);
  if (start && end && start.getTime() !== end.getTime()) {
    if (start.getFullYear() === end.getFullYear()) {
      return `${formatDay(first)} &ndash; ${formatDay(last)} ${end.getFullYear()}`;
    }
    return `${formatDay(first)} ${start.getFullYear()} &ndash; ${formatDay(last)} ${end.getFullYear()}`;
  }
  const single = start || end;
  return single ? `${formatDay(start ? first : last)} ${single.getFullYear()}` : "";
}

function minutesToText(minutes) {
  const total = Number(minutes) || 0;
  const hours = Math.floor(total / 60);
  const mins = total % 60;
  const parts = [];
  if (hours) {
    parts.push(`${hours} hour${hours > 1 ? "s" : ""}`);
  }
  if (mins) {
    parts.push(`${mins} minute${mins > 1 ? "s" : ""}`);
  }
  return parts.join(" ") || "0 minutes";
}

function posterFrame(ctx, { src, alt = "", classes = "", fallback }) {
  if (ctx?.phase === "event") {
    return "";
  }
  return `<div class="poster-frame ${classes}">
      <img src="${asset(ctx, src)}" alt="${alt}" onerror="this.parentElement.classList.add('missing')">
      <div class="fallback">${fallback}</div>
    </div>`;
}

/* Inline SVG marks, not raster icons: they take the theme's accent token, stay
   crisp at any size on a 1920x1080 foyer screen, and cannot 404 at curtain-up.
   Stroke widths are set for legibility at 3-8 metres. Added 2026-09-10. */
function warningIcon() {
  return `<svg class="slide-icon" viewBox="0 0 64 58" aria-hidden="true" focusable="false">
      <path d="M32 3.5 L61.5 54.5 H2.5 Z" fill="none" stroke="currentColor" stroke-width="5" stroke-linejoin="round"/>
      <line x1="32" y1="22" x2="32" y2="38" stroke="currentColor" stroke-width="5.5" stroke-linecap="round"/>
      <circle cx="32" cy="46.5" r="3.2" fill="currentColor"/>
    </svg>`;
}

function phonesOffIcon() {
  return `<svg class="slide-icon" viewBox="0 0 64 64" aria-hidden="true" focusable="false">
      <rect x="19" y="5" width="26" height="54" rx="5" fill="none" stroke="currentColor" stroke-width="4.5"/>
      <line x1="27.5" y1="13" x2="36.5" y2="13" stroke="currentColor" stroke-width="3.5" stroke-linecap="round"/>
      <circle cx="32" cy="50" r="2.8" fill="currentColor"/>
      <line x1="9" y1="59" x2="55" y2="5" stroke="var(--colour-background)" stroke-width="11" stroke-linecap="round"/>
      <line x1="9" y1="59" x2="55" y2="5" stroke="currentColor" stroke-width="5.5" stroke-linecap="round"/>
    </svg>`;
}

function particleOverlay(item, ctx, { seed = "foyer", count = 15 } = {}) {
  if (item?.sales_intent !== true || !particlesEnabled(ctx)) {
    return "";
  }
  const rand = seededRandom(seed);
  const motes = [];
  for (let i = 0; i < count; i += 1) {
    // Keep motes in spare margins (top/bottom bands and left/right strips),
    // avoiding the central text/price/QR focus area.
    const edge = rand();
    let left;
    let top;
    if (edge < 0.25) {
      left = 2 + rand() * 18;
      top = 2 + rand() * 96;
    } else if (edge < 0.5) {
      left = 80 + rand() * 18;
      top = 2 + rand() * 96;
    } else if (edge < 0.75) {
      left = 2 + rand() * 96;
      top = 2 + rand() * 18;
    } else {
      left = 2 + rand() * 96;
      top = 80 + rand() * 18;
    }
    const size = 4 + Math.round(rand() * 8); // 4-12 px
    const opacity = 0.45 + rand() * 0.3; // Visible at foyer distance, no flashing.
    const duration = 16 + Math.round(rand() * 14); // 16-30 s
    const delay = -Math.round(rand() * duration);
    const driftX = -30 + Math.round(rand() * 60);
    const driftY = -60 + Math.round(rand() * 120);
    const style = `--gd-left:${left.toFixed(2)}%;--gd-top:${top.toFixed(2)}%;--gd-size:${size}px;--gd-opacity:${opacity.toFixed(3)};--gd-duration:${duration}s;--gd-delay:${delay}s;--gd-drift-x:${driftX}px;--gd-drift-y:${driftY}px;`;
    motes.push(`<span style="${style}" data-mote="${i}"></span>`);
  }
  return `<div class="gold-dust" aria-hidden="true" data-particle-seed="${seed}">${motes.join("")}</div>`;
}

function photoFrame(ctx, { src, alt = "", classes = "", fallback, motion = null, cover = false, style = "", panel = false }) {
  if (panel && ctx?.phase === "event") {
    return "";
  }
  const url = asset(ctx, src);
  const wantsMotion = motionEnabled(ctx, motion);
  const motionAttr = wantsMotion ? "true" : "false";
  const modeClass = cover ? "cover" : "contain";
  const extraClasses = String(classes).split(/\s+/).filter(name => name && name !== "cover" && name !== "contain").join(" ");
  const safeFallback = fallback || `<strong>IMAGE</strong><span>pending</span>`;
  return `<div class="photo-presentation ${modeClass}${extraClasses ? ` ${extraClasses}` : ""}" data-motion="${motionAttr}"${style ? ` style="${style}"` : ""}>
      <div class="photo-window"><img class="photo-fg" src="${url}" alt="${alt}" onerror="this.closest('.photo-presentation').classList.add('missing')"></div>
      <div class="photo-fallback">${safeFallback}</div>
    </div>`;
}

/* In-card clips (Shakespeare in Love prop-making shorts, C15 October 2026).
   A short silent loop inside a card, not a full-frame media item. The video
   sits on top of its poster still inside the same .photo-presentation frame
   a photo gets, so the poster is doing three jobs at once: it paints while
   the clip loads, it becomes the photo (Ken Burns allowed) when the clip
   cannot load or play, and a missing poster degrades the same frame to the
   shared .photo-fallback. Both dead ends therefore land on the placeholder -
   never a black box or a broken-media icon (foyer rule 9). The element is
   always muted and never carries controls or audio (foyer rule 7).
   Only .webm and .mp4 are accepted in a card: both were proven looping in
   OBS 32.1.2 on AURORA, 9 October 2026 (tools/obs-video-spike/README.md).
   Anything else renders the poster as an ordinary photo and warns once. */
const warnedClips = new Set();

function warnClipOnce(message) {
  if (warnedClips.has(message)) {
    return;
  }
  warnedClips.add(message);
  console.warn(message);
}

function videoFrame(ctx, { video, poster, alt = "", classes = "", fallback, motion = null, cover = false, style = "" }) {
  const clip = String(video || "");
  const ext = clip.split(/[?#]/)[0].split(".").pop().toLowerCase();
  if (ext !== "webm" && ext !== "mp4") {
    warnClipOnce(`Foyer clip '${clip}' is not .webm or .mp4 - rendering its poster as a photo.`);
    return photoFrame(ctx, { src: poster, alt, classes, fallback, motion, cover, style });
  }
  const url = asset(ctx, clip);
  const posterUrl = asset(ctx, poster);
  const wantsMotion = motionEnabled(ctx, motion);
  const motionAttr = wantsMotion ? "true" : "false";
  const modeClass = cover ? "cover" : "contain";
  const extraClasses = String(classes).split(/\s+/).filter(name => name && name !== "cover" && name !== "contain").join(" ");
  const safeFallback = fallback || `<strong>CLIP</strong><span>pending</span>`;
  return `<div class="photo-presentation video-presentation ${modeClass}${extraClasses ? ` ${extraClasses}` : ""}" data-motion="${motionAttr}"${style ? ` style="${style}"` : ""}>
      <div class="photo-window"><img class="photo-fg" src="${posterUrl}" alt="${alt}" onerror="this.classList.add('poster-gone'); if(this.parentElement.querySelector('.video-fg.failed')){this.closest('.photo-presentation').classList.add('missing');}"><video class="video-fg" src="${url}" poster="${posterUrl}" muted autoplay loop playsinline preload="auto" onerror="this.classList.add('failed'); if(this.parentElement.querySelector('.photo-fg.poster-gone')){this.closest('.photo-presentation').classList.add('missing');}"></video></div>
      <div class="photo-fallback">${safeFallback}</div>
    </div>`;
}

function findProduction(ctx, id, index = 0) {
  const list = (ctx && ctx.nextProductions && ctx.nextProductions.productions) || [];
  return (id ? list.find(prod => prod.id === id) : null) || list[index] || null;
}

function findMemory(ctx, source, memoryId) {
  const list = (ctx && ctx.archiveMemories && ctx.archiveMemories.memories) || [];
  const sourceToMemory = {
    "slides/archive-crime-and-punishment-1971.png": "crime-and-punishment-1971-nails",
    "slides/archive-single-spies-2012.png": "single-spies-2012-snowstorm",
    "slides/archive-funny-peculiar-1981.png": "funny-peculiar-1981-ice-water",
    "slides/archive-arsenic-and-old-lace-1997.png": "arsenic-and-old-lace-1997-countries",
    "slides/archive-babes-in-the-wood-1988.png": "babes-in-the-wood-1988-ironing-fairy",
    "slides/archive-guys-and-dolls-1973.png": "guys-and-dolls-1973-ring-box",
    "slides/archive-inherit-the-wind-1962.png": "inherit-the-wind-1962-first-visit",
    "slides/archive-return-to-forbidden-planet-2005.png": "return-to-forbidden-planet-2005-wardrobe",
  };
  const id = memoryId || sourceToMemory[source];
  return list.find(memory => memory.id === id || memory.image_local === source) || null;
}

function productionYear(production) {
  const match = String(production || "").match(/\((\d{4})\)\s*$/);
  return match ? match[1] : "";
}

function productionTitle(production) {
  return String(production || "").replace(/\s*\(\d{4}\)\s*$/, "");
}

/* Archive cards (C33): a look back must be unmistakable at a glance - during
   Shakespeare in Love two people read an archive card as being about
   tonight's show. An item is an archive card on an archive template
   (archive-intro/-memory/-postcard) or when it carries "archive": true,
   which is how archive-sourced cards on general templates (feature,
   photo-set, did-you-know*, wildcards that resolve to archive productions)
   opt in (FOYER-PACK-CONTRACT.md). renderSlideHTML wraps them once, so no
   pack can switch the treatment off. */
const ARCHIVE_TEMPLATES = new Set(["archive-intro", "archive-memory", "archive-postcard"]);

export function isArchiveItem(item) {
  if (!item) return false;
  return item.archive === true || ARCHIVE_TEMPLATES.has(item.template);
}

/* The strap's year: content.year wins, else the production's "(YYYY)" -
   from content.production first, then the resolved memory record, matching
   the archive templates' own resolution order. "" when nothing gives one. */
export function archiveYear(item, ctx) {
  const content = (item && item.content) || {};
  const direct = String(content.year ?? "").trim();
  if (direct) return direct;
  let production = String(content.production || "").trim();
  if (!production) {
    const memory = findMemory(ctx, item && item.source, item && item.memory_id);
    production = String(memory?.production || "").trim();
  }
  return productionYear(production);
}

function titleFromAsset(path) {
  const filename = String(path || "").split("/").pop() || "";
  return filename
    .replace(/\.[^.]+$/, "")
    .replace(/[_-]+/g, " ")
    .replace(/\s+\d+\s+\d+$/, "")
    .replace(/\s+cover$/i, "")
    .trim();
}

function tbcLabel(warning) {
  const key = Object.keys(warning).find(name => name.startsWith("_TBC_from_"));
  if (!key) {
    return "tbc";
  }
  const who = key.replace("_TBC_from_", "");
  return `tbc with ${who.charAt(0).toUpperCase()}${who.slice(1)}`;
}

function warningLine(warning) {
  const pill = warning.confidence && warning.confidence !== "high"
    ? `&nbsp;<span class="pill">${tbcLabel(warning)}</span>`
    : "";
  return `<p class="body small"><b style="color:var(--poster-yellow);">${warning.headline}.</b> ${warning.detail}${pill}</p>`;
}

function ticketUrl(prod, ctx) {
  return String((prod && prod.tickets_url) || (ctx && ctx.show && ctx.show.tickets_url) || "")
    .replace(/^https?:\/\//, "");
}

function ticketCta(prod, ctx) {
  const url = ticketUrl(prod, ctx);
  return url ? `<p class="ticket-cta">${url}</p>` : "";
}

function bookQr(ctx) {
  return `<div class="book-qr">
        <div class="book-qr-frame">
          <img src="${asset(ctx, "assets/images/tickets-qr.png")}" alt="Scan to book tickets" onerror="this.style.display='none'; this.parentElement.innerHTML='<span class=&quot;book-qr-fallback&quot;>QR</span>';">
        </div>
        <div class="book-qr-caption">Scan to book</div>
      </div>`;
}

// Coming-up booking block: only advertise a QR + ticket link when the
// production is actually on sale. Otherwise show a muted holding line so we
// never promote a booking route we can't fulfil.
function bookBlock(prod, ctx) {
  if (prod && prod.tickets_on_sale === true) {
    return `<div class="book-row">
            ${bookQr(ctx)}
            ${ticketCta(prod, ctx)}
          </div>`;
  }
  return `<p class="tickets-pending">Tickets on sale nearer the date</p>`;
}

function storyMontage(item, ctx) {
  const show = ctx.show || {};
  const content = item.content || {};
  const packCopy = item.story_key && show.foyer_content?.story_montages?.[item.story_key]
    ? show.foyer_content.story_montages[item.story_key]
    : {};
  const frames = (content.frames && content.frames.length ? content.frames : packCopy.frames) || [];
  const usableFrames = frames.filter(f => f && (f.source || f.video));
  if (!usableFrames.length) {
    return `<p class="eyebrow alert">Story montage</p>
      <h2 class="headline small">MISSING FRAMES</h2>
      <p class="body">No usable frames for ${content.headline || item.story_key || "this story"}.</p>`;
  }
  const eyebrow = content.eyebrow || packCopy.eyebrow || "Behind the scenes";
  const headline = content.headline || packCopy.headline || titleFromAsset(usableFrames[0].source || usableFrames[0].video);
  const body = content.body || packCopy.body || "";
  const footline = content.footline || packCopy.footline || "";
  const credit = content.credit || packCopy.credit || "";
  const reviewStatus = item.review_status || content.review_status || "";
  const draftOwner = reviewStatus === "draft"
    ? (content.draft_owner || packCopy.draft_owner || item.draft_owner || "Department")
    : "";
  const draftLabel = reviewStatus === "draft"
    ? (content.draft_label || item.draft_label || packCopy.draft_label || `for ${draftOwner}'s approval`)
    : "";
  const dwell = Math.max(9, Math.min(120, Number(item.dwell_seconds) || 21));
  const count = usableFrames.length;
  const frameClass = count === 2 ? "story-frames-2" : (count === 1 ? "story-frames-1" : "story-frames-3");
  /* At most one clip per montage: a second <video> would compete for the
     eye the card is supposed to share. Extra video frames still contribute
     their poster still rather than being dropped silently. */
  let clipUsed = false;
  const framesHtml = usableFrames.map((frame, idx) => {
    const alt = frame.alt || frame.caption || "";
    const isClip = Boolean(frame.video);
    const useVideo = isClip && !clipUsed;
    if (isClip && clipUsed) {
      warnClipOnce(`Story montage '${item.id || item.story_key || "?"}' carries more than one video frame - extra clips render as their poster stills.`);
    }
    clipUsed = clipUsed || useVideo;
    const frameInner = useVideo
      ? videoFrame(ctx, {
          video: frame.video,
          poster: frame.poster,
          alt,
          classes: "story-photo",
          fallback: `<strong>FRAME ${idx + 1}</strong><span>${frame.caption || "clip pending"}</span>`,
          motion: frame.motion,
          cover: frame.cover === true,
        })
      : photoFrame(ctx, {
          src: isClip ? frame.poster : frame.source,
          alt,
          classes: "story-photo",
          fallback: `<strong>FRAME ${idx + 1}</strong><span>${frame.caption || "image pending"}</span>`,
          motion: frame.motion,
          cover: frame.cover === true,
        });
    return `<div class="story-frame" data-frame="${idx}">
        <div class="story-frame-photo">
          ${frameInner}
        </div>
        ${frame.caption ? `<p class="frame-caption">${frame.caption}</p>` : ""}
      </div>`;
  }).join("\n        ");
  const badge = reviewStatus === "draft"
    ? `<p class="review-badge">Draft — ${draftLabel}</p>`
    : "";
  const salesClass = item?.sales_intent === true ? " sales-card" : "";
  return `<div class="story-montage ${frameClass}${salesClass}" data-story-count="${count}" data-dwell="${dwell}" style="--story-dwell:${dwell}s;">
      ${particleOverlay(item, ctx, { seed: item.id || "story-montage", count: 15 })}
      <div class="story-heading">
        <p class="eyebrow calm">${eyebrow}</p>
        <h2 class="headline tiny">${upper(headline)}</h2>
        ${body ? `<p class="body story-body">${body}</p>` : ""}
      </div>
      <div class="story-stage">
        ${framesHtml}
      </div>
      <div class="story-credit">
        ${footline ? `<p class="footline">${footline}</p>` : ""}
        ${credit ? `<p class="footline">${credit}</p>` : ""}
        ${badge}
      </div>
    </div>`;
}

/* `layout: "framed"` (C30a, December 2026 - sketch:
   docs/plans/2026-12-04-carols-festive-concepts.html section 6). The event-
   phase default under a festive theme: the picture keeps its own recorded
   shape (photo-sizes.json; a clip sizes from its poster) inside a gilt
   moulding, tilted a degree and a half with alternating sign, snow on the
   top edge when festive.snowline is on, a holly sprig on a bottom corner.
   The caption rides a ribbon banner over the frame's lower edge; when it
   would not fit within the type floors it moves to a column beside the
   frame instead - the layout guard forbids clipping. */

export const FRAMED_MAX_OUTER_W = 0.62 * 1920;   // 1190.4 px
export const FRAMED_MAX_OUTER_H = 0.64 * 1080;   // 691.2 px
export const FRAMED_GILT_PX = 30;                // moulding width each side
export const FRAMED_PRINT_GILT_PX = 22;          // smaller moulding on prints
const FRAMED_PRINT_TILT_DEG = 3;
const FRAMED_PRINT_OVERLAP_PX = 36;
const FRAMED_PRINT_TEXT_PX = 0.36 * 1920;        // reserved column for event photo-set

/* Pure sizing for a framed picture: the media is contained inside the caps
   (never cropped, never letterboxed - the moulding hugs its own aspect) and
   the OUTER box lands at or under ~62% x ~64% of the 1920x1080 card. Null
   for an unrecorded shape; the caller falls back to a default CSS box and
   warns, so a missing photo-sizes entry is loud rather than wrong. */
export function framedPicturePlan(recordedW, recordedH, gilt = FRAMED_GILT_PX, reserveH = 0) {
  const w = Number(recordedW);
  const h = Number(recordedH);
  if (!(w > 0) || !(h > 0)) return null;
  const mediaW = Math.min(
    FRAMED_MAX_OUTER_W - 2 * gilt,
    (FRAMED_MAX_OUTER_H - reserveH - 2 * gilt) * (w / h),
  );
  const mediaH = mediaW * h / w;
  return {
    mediaW,
    mediaH,
    outerW: mediaW + 2 * gilt,
    outerH: mediaH + 2 * gilt,
    aspect: w / h,
  };
}

/* The caption's fit is decided here, deterministically, because the layout
   guard forbids clipping rather than negotiating space: the slim ribbon
   carries the eyebrow and the headline only (the eyebrow runs ~60
   characters a line, the headline ~34 and may take two); the body and
   footline join into one short line below the frame, ~50 characters at
   the body size. Past any of that the copy moves to a column beside the
   frame - the ribbon never holds the body. */
export function framedCaptionPlan({ eyebrow = "", headline = "", body = "", footline = "" } = {}) {
  const len = (text) => String(text || "").trim().length;
  const underLen = [body, footline]
    .map((t) => String(t || "").trim()).filter(Boolean).join(" - ").length;
  return len(eyebrow) <= 60 && len(headline) <= 68 && underLen <= 50
    ? "ribbon" : "side";
}

/* Deterministic tilt sign from the item id (seededRandom's first draw), so
   a run of framed cards does not look stamped out. */
function framedTilt(id) {
  return (seededRandom(String(id || "framed"))() < 0.5 ? -1 : 1) * 1.5;
}

/* Snow settling on a frame's top moulding (C30b, December 2026): the C30a
   cap read as a thin white strip floating above the frame (card 088 of the
   card sheet). The replacement sits ON the moulding - the drift's base is
   drawn ~6px below the frame's top edge so there is never a gap, a pale
   blue-grey shade line gives the underside body, and the detail (drips,
   icicles, a robin, holly, fairy lights) hangs a little over the front
   edge. The svg is generated to the frame's own pixel width, so ornaments
   keep their shape on any recorded aspect. Five variants; snowCapVariant()
   picks deterministically from the item id and walks the playlist's earlier
   capped cards so two consecutive framed cards never match. */
export const SNOW_CAP_VARIANTS = Object.freeze(["pillow", "icicles", "robin", "holly", "lights"]);

const SNOW_FILL = "#f4f7fb";
const SNOW_SHADE = "#c9d6e8";

function snowDriftPath(span, rise) {
  // Scalloped drift: bumps up to ~90% of the rise; base ~6px below the
  // frame's top edge (the element's y=rise line), underside ~11px lower.
  const base = rise + 6;
  const bumps = Math.max(5, Math.round(span / 96));
  const step = (span + 8) / bumps;
  let d = `M-4 ${base}`;
  for (let i = 0; i < bumps; i += 1) {
    const x0 = -4 + i * step;
    const peak = rise * (0.3 + ((i * 37) % 5) * 0.12);
    d += ` Q${(x0 + step / 2).toFixed(1)} ${(2 * peak - base).toFixed(1)} ${(x0 + step).toFixed(1)} ${base}`;
  }
  d += ` L${span + 4} ${base + 6}`;
  for (let i = bumps; i > 0; i -= 1) {
    const x0 = -4 + i * step;
    d += ` Q${(x0 - step / 2).toFixed(1)} ${base + 15} ${(x0 - step).toFixed(1)} ${base + 6}`;
  }
  return `${d} Z`;
}

function snowShadePath(span, rise) {
  const y = rise + 12;
  const bumps = Math.max(5, Math.round(span / 96));
  const step = (span + 8) / bumps;
  let d = `M-4 ${y}`;
  for (let i = 0; i < bumps; i += 1) {
    const x0 = -4 + i * step;
    d += ` Q${(x0 + step / 2).toFixed(1)} ${y + 7} ${(x0 + step).toFixed(1)} ${y}`;
  }
  return d;
}

function snowDrips(span, rise, over) {
  const count = 2 + Math.floor(span / 240) % 2; // two or three
  const drips = [];
  for (let i = 0; i < count; i += 1) {
    const cx = span * (0.18 + i * 0.3 + ((i * 13) % 7) * 0.01);
    const rx = 11 + ((i * 7) % 3) * 4;
    const ry = over * 0.55 + ((i * 5) % 3) * 3;
    drips.push(`<ellipse cx="${cx.toFixed(1)}" cy="${(rise + 12 + ry * 0.3).toFixed(1)}" rx="${rx}" ry="${ry.toFixed(1)}" fill="${SNOW_FILL}"/>`);
  }
  return drips.join("");
}

function snowIcicles(span, rise, over) {
  const out = [];
  for (let i = 0; i < 6; i += 1) {
    const x = span * (0.1 + i * 0.16) + ((i * 11) % 5) * 3;
    const len = 8 + ((i * 17) % 4) * ((over - 9) / 3.2);
    const w = 5 - (i % 2);
    out.push(`<path d="M${x.toFixed(1)} ${rise + 13}h${w}l${(-w / 2).toFixed(1)} ${len.toFixed(1)}z" fill="#cfe3f2"/>`);
  }
  return out.join("");
}

function snowRobin(x, feetY) {
  return `<g class="snow-robin" transform="translate(${x.toFixed(1)},${(feetY - 15).toFixed(1)})">
    <path d="M-8 12L-20 16L-9 5z" fill="#5a3a22"/>
    <ellipse cx="0" cy="4" rx="11" ry="8" fill="#7a4a2b"/>
    <ellipse cx="5" cy="6" rx="6" ry="5.5" fill="#c0392b"/>
    <circle cx="8" cy="-3" r="5.5" fill="#7a4a2b"/>
    <circle cx="9.5" cy="-4" r="1.2" fill="#101010"/>
    <path d="M13-3l6 1.5-6 2.5z" fill="#e8a13a"/>
    <path d="M-2 11v4M3 11v4" stroke="#5a3a22" stroke-width="1.6" stroke-linecap="round"/>
  </g>`;
}

function snowHollySprig(x, y) {
  return `<g class="snow-holly" transform="translate(${x.toFixed(1)},${y.toFixed(1)})">
    <path d="M-14 8q4-14 13-7q3-12 13-3q-8 5-11 12q-6-7-15-2z" fill="#2f6b45"/>
    <circle cx="1" cy="9" r="4" fill="#c0262f"/>
    <circle cx="8" cy="12" r="3.4" fill="#d8323b"/>
    <circle cx="-4" cy="14" r="3" fill="#b0202a"/>
  </g>`;
}

function snowLights(span, rise, over) {
  const y0 = rise + 9;
  const yc = rise + over + 10;
  const wire = `M8 ${y0}Q${(span / 2).toFixed(1)} ${yc} ${span - 8} ${y0}`;
  const count = Math.max(6, Math.round(span / 110));
  const colours = ["#e9c46a", "#d8323b", "#7ee08a", "#7fb6ff"];
  const bulbs = [];
  for (let i = 1; i < count; i += 1) {
    const t = i / count;
    const x = 8 + t * (span - 16);
    const y = (1 - t) * (1 - t) * y0 + 2 * (1 - t) * t * yc + t * t * y0;
    bulbs.push(`<g class="snow-bulb snow-bulb-${i % 4}" transform="translate(${x.toFixed(1)},${y.toFixed(1)})"><rect x="-1.4" y="0" width="2.8" height="3" rx="1" fill="#4a4a4a"/><ellipse cx="0" cy="6.5" rx="3.4" ry="4.6" fill="${colours[i % 4]}"/></g>`);
  }
  return `<path d="${wire}" stroke="#3c4638" stroke-width="2" fill="none"/>${bulbs.join("")}`;
}

/* The cap. `span` is the element's pixel width (frame outer width + the 16px
   side overhang), `rise` the height climbed above the frame's top edge
   (~7.5% of the frame height, per the design note's 6-9%), `over` how far
   the detail may hang below the frame's top edge on the moulding's face.
   viewBox equals element px, so nothing is rescaled. */
function framedSnowCap(variant = "pillow", { span = 660, rise = 46, over = 20 } = {}) {
  if (!SNOW_CAP_VARIANTS.includes(variant)) variant = "pillow";
  const base = rise + 6;
  let detail = "";
  if (variant === "pillow") detail = snowDrips(span, rise, over);
  else if (variant === "icicles") detail = snowIcicles(span, rise, over);
  else if (variant === "robin") detail = snowRobin(span * 0.86, rise * 0.42);
  else if (variant === "holly") detail = snowHollySprig(span * 0.13, base - 2);
  else if (variant === "lights") detail = snowLights(span, rise, over);
  return `<svg class="framed-snow framed-snow--${variant}" viewBox="0 0 ${Math.round(span)} ${rise + over}" preserveAspectRatio="none" style="top:-${rise}px;height:${rise + over}px;" aria-hidden="true" focusable="false">
    <path d="${snowDriftPath(span, rise)}" fill="${SNOW_FILL}"/>
    <path d="${snowShadePath(span, rise)}" stroke="${SNOW_SHADE}" stroke-width="3" fill="none" stroke-linecap="round"/>
    ${detail}
  </svg>`;
}

/* Which playlist items draw a snow cap: framed pictures, the festive
   event-phase photo-set prints, and the archive postcard. The variant walk
   compares only these peers, so uncapped cards between two capped cards do
   not break the no-repeat rule. */
function snowCapPeers(ctx) {
  const items = ctx?.eventPlaylist?.items || [];
  const festive = ctx?.theme?.festive;
  return items.filter((it) => {
    if (!it || !it.id) return false;
    if (it.template === "archive-postcard") return true;
    if (it.template === "photo-set") return ctx?.phase === "event" && Boolean(festive);
    if (it.template === "feature" || it.template === "popcorn-feature") {
      const layout = String(
        it.content?.layout || it.layout
        || (ctx?.phase === "event" ? festive?.default_layout : "")
        || "");
      return layout === "framed";
    }
    return false;
  });
}

function snowCapVariantIndex(item, ctx) {
  const count = SNOW_CAP_VARIANTS.length;
  const base = Math.floor(seededRandom(String(item?.id || "snow-cap"))() * count) % count;
  const peers = snowCapPeers(ctx);
  const index = peers.findIndex((peer) => peer === item || peer.id === item?.id);
  if (index <= 0) return base;
  return base === snowCapVariantIndex(peers[index - 1], ctx) ? (base + 1) % count : base;
}

/* The variant for a card, plus an optional offset so the prints inside one
   photo-set card step through the sequence too. */
export function snowCapVariant(item, ctx, offset = 0) {
  const count = SNOW_CAP_VARIANTS.length;
  return SNOW_CAP_VARIANTS[(snowCapVariantIndex(item, ctx) + offset) % count];
}

/* Two leaves, three berries, on a bottom corner; the corner alternates with
   the tilt. */
function framedHolly(corner) {
  return `<svg class="framed-holly framed-holly-${corner}" viewBox="0 0 60 50" aria-hidden="true" focusable="false">
    <path d="M10 32q7-16 18-6 5-15 17-4-8 5-12 14-7-7-23-4z" fill="#2f6b45"/>
    <circle cx="30" cy="32" r="4.6" fill="#c0262f"/>
    <circle cx="37" cy="36" r="4" fill="#d8323b"/>
    <circle cx="26" cy="38" r="3.6" fill="#b0202a"/>
  </svg>`;
}

/* The slim ribbon banner: dark ground panel with a pale-gold rule and red
   swallowtail ends, carrying the eyebrow and the headline only. It straddles
   the frame's lower edge (its top edge sits 12% of the frame height up from
   the bottom, via .framed-stack's negative margin), so the layout guard's
   OVERLAP check treats ribbon-over-frame the way it already treats
   fullbleed-banner-over-fullbleed-media. Body and footline never ride the
   ribbon - they drop to .framed-under below it. */
function framedRibbonHtml({ eyebrow, title }) {
  const tail = (cls, d) =>
    `<svg class="framed-ribbon-tail ${cls}" viewBox="0 0 40 62" preserveAspectRatio="none" aria-hidden="true" focusable="false"><path d="${d}" fill="#8c1a27"/></svg>`;
  return `<div class="framed-ribbon">
    ${tail("framed-ribbon-tail-l", "M40 4H8L26 31 8 58H40Z")}
    <div class="framed-ribbon-panel">
      ${eyebrow ? `<p class="eyebrow calm">${eyebrow}</p>` : ""}
      <h2 class="headline framed-headline">${upper(title)}</h2>
    </div>
    ${tail("framed-ribbon-tail-r", "M0 4h32L14 31l18 27H0Z")}
  </div>`;
}

/* The framed picture itself: gilt moulding around the media box, tilted,
   with the optional snow cap and the holly sprig. Prints set
   framed-moulding--print for the smaller border. */
function framedPictureHtml({ media, mediaStyle, tilt, snowline, hollyCorner, print = false, snowVariant = "pillow", snowSpan = 660, frameH = 600 }) {
  const cap = snowline ? framedSnowCap(snowVariant, {
    span: snowSpan,
    /* The drift's height above the frame top is budgeted, not just scaled:
       the SNOWLINE guard wants the cap's top - the highest painted pixel -
       at least 24px clear of the snowline band, and carols-2026's tightest
       framed cards sit ~30px under it. */
    rise: Math.max(print ? 16 : 24, Math.min(34, Math.round(frameH * 0.055))),
    over: print ? 14 : 18,
  }) : "";
  /* The corner sprig stays on framed pictures except where the snow cap is
     itself the holly variant - two sprigs on one frame is one too many. */
  const holly = snowVariant === "holly" ? "" : framedHolly(hollyCorner);
  return `<div class="framed-picture${print ? " framed-print" : ""}" style="--framed-tilt:${tilt}deg;">
      <div class="framed-moulding${print ? " framed-moulding--print" : ""}">
        <div class="framed-media" style="${mediaStyle}">${media}</div>
      </div>
      ${cap}
      ${holly}
    </div>`;
}

// Generic large-image-with-caption feature slide.
// The image is the hero; the text is a caption. Landscape sources are
// presented landscape (no portrait poster letterboxing). `popcorn-feature`
// is a thin alias for backward compatibility with the existing Popcorn pack.
function featureTemplate(item, ctx) {
  const show = ctx.show || {};
  const content = item.content || {};
  const titleFromFile = titleFromAsset(item.source || item.video) || "Feature";
  const title = content.headline || titleFromFile;
  const featureKey = titleFromFile.toLowerCase().replace(/\s+/g, "-");
  const showContent = show.foyer_content?.features?.[featureKey] || {};
  const eyebrow = content.eyebrow || showContent.eyebrow || "From tonight's production";
  const body = content.body || showContent.body || show.synopsis || "";
  // An explicit empty footline ("") means no footline at all (David, 9 Dec 2026:
  // the Carols award cards); only an absent one falls back to the default.
  const explicitNoFootline = content.footline === "" || (content.footline === undefined && showContent.footline === "");
  const customFootline = content.footline || showContent.footline;
  const footline = explicitNoFootline ? "" : (customFootline || "Production feature");
  const reviewStatus = item.review_status || content.review_status || "";
  const draftOwner = reviewStatus === "draft"
    ? (content.draft_owner || item.draft_owner || showContent.draft_owner || "Department")
    : "";
  const draftLabel = reviewStatus === "draft"
    ? (content.draft_label || item.draft_label || `for ${draftOwner}'s approval`)
    : "";
  const badge = reviewStatus === "draft"
    ? `<p class="review-badge">Draft \u2014 ${draftLabel}</p>`
    : "";
  const salesClass = item?.sales_intent === true ? " sales-card" : "";
  const defaultLayout = ctx?.phase === "event" ? ctx?.theme?.festive?.default_layout : null;
  const layout = String(content.layout || item.layout || defaultLayout || "");
  const fullBleed = layout === "full-bleed";
  const framed = layout === "framed";
  const focus = String(content.focus || "").trim();
  const focusStyle = focus && /^[a-z0-9\s%.,-]+$/i.test(focus) ? `--photo-focus:${focus};` : "";
  const frame = item.video
    ? videoFrame(ctx, {
        video: item.video,
        poster: item.poster,
        alt: `${title} clip`,
        classes: fullBleed ? "feature feature-hero fullbleed-media" : "feature feature-hero contain",
        fallback: `<strong>${caps(title)}</strong><span>${eyebrow}</span>`,
        cover: fullBleed,
        style: focusStyle,
      })
    : photoFrame(ctx, {
        src: item.source,
        alt: `${title} image`,
        classes: fullBleed ? "feature feature-hero fullbleed-media" : "feature feature-hero contain",
        fallback: `<strong>${caps(title)}</strong><span>${eyebrow}</span>`,
        cover: fullBleed,
        motion: fullBleed ? "drift" : null,
        style: focusStyle,
      });
  if (fullBleed) {
    return `<div class="feature-layout fullbleed-layout${salesClass}">
      ${frame}
      <div class="feature-caption fullbleed-banner">
        <p class="eyebrow calm">${eyebrow}</p>
        <h2 class="headline small" style="color:var(--poster-yellow);">${upper(title)}</h2>
        <p class="body" style="max-width:none;">${body}</p>
        ${badge}
      </div>
    </div>`;
  }
  if (framed) {
    /* The frame hugs the picture's recorded shape (photo-sizes.json; a clip
       sizes from its poster), capped at ~62% x ~64% of the card. */
    const mediaKey = String(item.video ? (item.poster || item.video) : (item.source || ""));
    const recorded = (ctx?.photoSizes?.sizes || {})[mediaKey];
    const foot = ctx?.cleanPreview === true && !customFootline ? "" : footline;
    let mode = framedCaptionPlan({ eyebrow, headline: plain(title), body, footline: foot });
    const under = mode === "ribbon"
      ? [body, foot].map((t) => String(t || "").trim()).filter(Boolean).join(" \u2014 ")
      : "";
    /* The ribbon straddles the frame's lower ~12% and hangs below it, with
       the under-line below that - so the picture leaves room. The ribbon's
       height depends on the frame's width (headline line count), so the
       reserve converges over a few passes. If the headline would need more
       than two lines, or the whole stack cannot fit the slide's content
       band (~700px within the slide's own 9%/10% padding), the copy moves
       to the side column - a smaller frame before a taller ribbon. */
    let plan = null;
    if (recorded && mode === "ribbon") {
      let reserve = 0;
      const titleLen = plain(title).trim().length;
      for (let i = 0; i < 4 && !plan; i += 1) {
        const p = framedPicturePlan(recorded[0], recorded[1], FRAMED_GILT_PX, reserve);
        if (!p) break;
        const panelW = Math.min(1440, p.outerW + 80) - 80;
        const headLines = Math.max(1, Math.ceil(titleLen / Math.max(6, Math.floor(panelW / 40))));
        if (headLines > 2) { mode = "side"; break; }
        const ribbonH = (eyebrow ? 52 : 0) + headLines * 74 + 30;
        const next = Math.max(0, ribbonH - 0.12 * p.outerH) + (under || badge ? 92 : 0);
        if (Math.abs(next - reserve) < 2) {
          if (p.outerH + next <= 700) plan = p;
          else mode = "side";
          break;
        }
        reserve = next;
      }
      if (!plan) mode = "side";
    }
    if (!plan && recorded) plan = framedPicturePlan(recorded[0], recorded[1]);
    if (!plan) {
      warnClipOnce(`feature '${item.id || mediaKey}' has no recorded size for '${mediaKey}' (photo-sizes.json) - the framed picture falls back to a default box.`);
    }
    const dwell = Math.max(4, Math.min(120, Number(item.dwell_seconds) || 14));
    const tilt = framedTilt(item.id || mediaKey);
    const mediaStyle = `${plan
      ? `--framed-w:${plan.mediaW.toFixed(1)}px;--framed-h:${plan.mediaH.toFixed(1)}px;`
      : mode === "ribbon" ? `--framed-w:52${CANVAS_MIN};--framed-h:32${CANVAS_MIN};` : ""}--framed-dwell:${dwell}s;`;
    const framedMedia = item.video
      ? videoFrame(ctx, {
          video: item.video,
          poster: item.poster,
          alt: `${title} clip`,
          classes: "framed-media-frame",
          fallback: `<strong>${caps(title)}</strong><span>${eyebrow}</span>`,
        })
      : photoFrame(ctx, {
          src: item.source,
          alt: `${title} image`,
          classes: "framed-media-frame",
          fallback: `<strong>${caps(title)}</strong><span>${eyebrow}</span>`,
        });
    const picture = framedPictureHtml({
      media: framedMedia,
      mediaStyle,
      tilt,
      snowline: ctx?.theme?.festive?.snowline === true,
      hollyCorner: tilt < 0 ? "right" : "left",
      snowVariant: snowCapVariant(item, ctx),
      snowSpan: plan ? plan.outerW + 16 : 640,
      frameH: plan ? plan.outerH : 620,
    });
    if (mode === "side") {
      return `<div class="feature-layout framed-layout framed-layout--side${salesClass}">
      ${particleOverlay(item, ctx, { seed: item.id || "feature", count: 15 })}
      <div class="framed-caption">
        <p class="eyebrow calm">${eyebrow}</p>
        <h2 class="headline small">${upper(title)}</h2>
        <p class="body" style="max-width:none;">${body}</p>
        ${foot ? `<p class="footline">${foot}</p>` : ""}
        ${badge}
      </div>
      <div class="framed-hero">${picture}</div>
    </div>`;
    }
    /* --framed-pic-w/-h let the ribbon span the frame's width and overlap
       exactly its lower 12%; the under-line flows below the ribbon. */
    const picVars = `--framed-pic-w:${plan ? `${plan.outerW.toFixed(1)}px` : `calc(52${CANVAS_MIN} + 60px)`};--framed-pic-h:${plan ? `${plan.outerH.toFixed(1)}px` : `calc(32${CANVAS_MIN} + 60px)`};`;
    return `<div class="feature-layout framed-layout${salesClass}">
      ${particleOverlay(item, ctx, { seed: item.id || "feature", count: 15 })}
      <div class="framed-stack" style="${picVars}">
        ${picture}
        ${framedRibbonHtml({ eyebrow, title })}
        ${under || badge ? `<div class="framed-under">${under ? `<p class="body">${under}</p>` : ""}${badge}</div>` : ""}
      </div>
    </div>`;
  }
  return `<div class="feature-layout${salesClass}">
      ${particleOverlay(item, ctx, { seed: item.id || "feature", count: 15 })}
      <div class="feature-hero">
        ${frame}
      </div>
      <div class="feature-caption">
        <p class="eyebrow calm">${eyebrow}</p>
        <h2 class="headline small" style="color:var(--poster-yellow);">${upper(title)}</h2>
        <p class="body" style="max-width:none;">${body}</p>
        ${(ctx?.cleanPreview === true && !customFootline) || !footline ? "" : `<p class="footline">${footline}</p>`}
        ${badge}
      </div>
    </div>`;
}

function aboutWriterTemplate(item, ctx) {
  const show = ctx.show || {};
  const content = item.content || {};
  const writer = show.foyer_content?.writer || {};
  const body = content.body || writer.body || show.author_note || `Writer of ${show.title || "tonight's production"}.`;
  const footline = content.footline || writer.footline;
  const image_local = content.image_local || writer.image_local;
  return `<div class="${splitLayoutClass(ctx)}">
        <div class="split-text">
          <p class="eyebrow">About the writer</p>
          <h2 class="headline small">${upper(show.author || "The writer")}</h2>
          <p class="body" style="max-width:none;">
            ${body}
          </p>
          ${footline ? `<p class="footline">${footline}</p>` : ""}
        </div>
        ${photoFrame(ctx, {
          src: image_local,
          alt: show.author || "",
          classes: "contain",
          panel: true,
          fallback: `<strong>${caps(show.author) || "WRITER"}</strong><span>Photo pending</span>`,
        })}
      </div>`;
}

function gallerySources(item, fallbackPattern) {
  if (Array.isArray(item.sources) && item.sources.length) {
    return item.sources;
  }
  if (item.glob) {
    // The engine expects globs to be expanded into an explicit sources list
    // before rendering (e.g. by the export step). Without one, fall back.
    return [];
  }
  if (typeof fallbackPattern === "function") {
    const count = Number(item.fallback_count) ||
      Math.max(3, (Number(item.offset) || 0) + (Number(item.limit) || 3));
    return Array.from({ length: count }, (_, i) => fallbackPattern(i + 1));
  }
  return [];
}

function paginateSources(sources, item) {
  const offset = Math.max(0, Number(item.offset) || 0);
  if (offset >= sources.length) {
    return [];
  }
  const limit = item.limit != null ? Number(item.limit) : null;
  const end = limit != null ? offset + Math.max(0, limit) : undefined;
  return sources.slice(offset, end);
}

function galleryFrame(ctx, src, { title = "", note = "", muted = false } = {}) {
  return photoFrame(ctx, {
    src,
    alt: title || "",
    classes: `contain${muted ? " muted" : ""}`.trim(),
    fallback: `<strong>${caps(title) || "PHOTO"}</strong><span>${note || "production image"}</span>`,
  });
}

function castGallery(item, ctx) {
  const show = ctx.show || {};
  const content = item.content || {};
  const packCopy = show.foyer_content?.cast_gallery || {};
  const sourcePattern = content.source_pattern || packCopy.source_pattern || "assets/photos/performance-0N.jpg";
  const sources = gallerySources(item, n => String(sourcePattern).replace(/0N/, String(n).padStart(2, "0")));
  const page = paginateSources(sources, { offset: item.offset, limit: item.limit != null ? item.limit : 3 });
  if (!page.length) {
    return "";
  }
  const eyebrow = content.eyebrow || packCopy.eyebrow || "Tonight's company";
  const headline = content.headline || packCopy.headline || (show.title ? `The cast of ${show.title}` : "Tonight's company");
  const footline = content.footline || packCopy.footline || "";
  const cellNote = content.note || packCopy.note || "cast in performance";
  const gridClass = `photo-grid${item.portrait ? " portrait-safe" : ""}`;
  const cells = page.map(src => galleryFrame(ctx, src, {
    title: titleFromAsset(src),
    note: cellNote,
    muted: true,
  })).join("\n        ");
  return `<p class="eyebrow calm">${eyebrow}</p>
      <h2 class="headline small">${upper(headline)}</h2>
      <div class="${gridClass}">
        ${cells}
      </div>${footline ? `<p class="footline">${footline}</p>` : ""}`;
}

function productionGallery(item, ctx) {
  const show = ctx.show || {};
  const content = item.content || {};
  const packCopy = show.foyer_content?.production_gallery || {};
  const sourcePattern = content.source_pattern || packCopy.source_pattern || "assets/photos/rehearsal-0N.jpg";
  const sources = gallerySources(item, n => String(sourcePattern).replace(/0N/, String(n).padStart(2, "0")));
  const page = paginateSources(sources, { offset: item.offset, limit: item.limit != null ? item.limit : 3 });
  if (!page.length) {
    return "";
  }
  const eyebrow = content.eyebrow || packCopy.eyebrow || "In rehearsal";
  const headline = content.headline || packCopy.headline || (show.title || "Production gallery");
  const footline = content.footline || packCopy.footline || "";
  const cellNote = content.note || packCopy.note || "rehearsal shot";
  const gridClass = `photo-grid${item.portrait ? " portrait-safe" : ""}`;
  const cells = page.map(src => galleryFrame(ctx, src, {
    title: titleFromAsset(src),
    note: cellNote,
  })).join("\n        ");
  return `<p class="eyebrow">${eyebrow}</p>
      <h2 class="headline small">${upper(headline)}</h2>
      <div class="${gridClass}">
        ${cells}
      </div>${footline ? `<p class="footline">${footline}</p>` : ""}`;
}

/* Holding-phase helpers (added 15 September 2026). The pack owns the wording;
   the engine owns the clock, computed at render time so the 60-second re-render
   actually advances it.
   - `sub_countdown` substitutes {countdown} with H:MM until the earliest future
     performance's house_opens ("Underdog preshow display starts in 14:27").
   - `sub_final` applies once no future performance remains.
   - A plain `sub` renders as written in either case.
   - performances.json absent or unparseable -> the card renders `message`
     alone; the state is unknown, so guessing at countdown vs final wording
     would risk lying to the foyer.
   `show_when` on a playlist item ("countdown" / "final" / "always") selects
   which items belong to the current case; canRenderSlide applies it so the
   scheduler skips cards meant for the other state. */
function holdingPerformances(ctx) {
  const list = ctx?.performances?.performances;
  return Array.isArray(list) ? list : null;
}

/* The wall clock for holding maths. ctx.now (an ms epoch, a Date, or - in
   the browser engine - the shared clock's now function) overrides it so
   tools/foyer-pack-render-check.mjs --today and `clock=` URLs can exercise
   the countdown and calendar branches on a fixed date; when it is absent,
   behaviour is exactly the wall clock as before. */
export function ctxNow(ctx) {
  const value = ctx?.now;
  if (typeof value === "function") {
    const read = value();
    if (typeof read === "number" && Number.isFinite(read)) {
      return read;
    }
  }
  if (typeof value === "number" && Number.isFinite(value)) {
    return value;
  }
  if (value instanceof Date) {
    return value.getTime();
  }
  return Date.now();
}

function performanceMoment(dateText, timeText) {
  const day = parseDate(dateText);
  if (!day || !/^\d{2}:\d{2}$/.test(timeText || "")) {
    return null;
  }
  const [hour, minute] = timeText.split(":").map(Number);
  return new Date(day.getFullYear(), day.getMonth(), day.getDate(), hour, minute, 0, 0);
}

// Earliest performance whose house_opens is still ahead of right now.
function nextHouseOpen(ctx) {
  const list = holdingPerformances(ctx);
  if (!list) {
    return null;
  }
  const now = ctxNow(ctx);
  let next = null;
  for (const entry of list) {
    const at = performanceMoment(entry?.date, entry?.house_opens);
    if (at && at.getTime() > now && (!next || at < next.at)) {
      next = { performance: entry, at };
    }
  }
  return next;
}

function itemShowWhenApplies(item, ctx) {
  const when = item?.show_when;
  if (!when || when === "always") {
    return true;
  }
  if (!holdingPerformances(ctx)) {
    return false; // cannot tell countdown from final - show neither guess
  }
  const hasNext = Boolean(nextHouseOpen(ctx));
  if (when === "countdown") {
    return hasNext;
  }
  if (when === "final") {
    return !hasNext;
  }
  return true; // unrecognised value: keep the item rather than drop it
}

// Remaining time with units, never a bare H:MM: the gap from bar close to the
// next house opening runs 17 to 47 hours, so "20:00" on a foyer screen at
// midnight reads as a clock time, not a duration. "43m" under an hour,
// "20h 00m" under a day, "1d 22h 30m" beyond. Floored to whole minutes,
// clamped at 0m.
function holdingCountdownText(at, now) {
  const totalMinutes = Math.max(0, Math.floor((at.getTime() - now) / 60000));
  const days = Math.floor(totalMinutes / 1440);
  const hours = Math.floor((totalMinutes % 1440) / 60);
  const minutes = totalMinutes % 60;
  if (days) {
    return `${days}d ${hours}h ${String(minutes).padStart(2, "0")}m`;
  }
  if (hours) {
    return `${hours}h ${String(minutes).padStart(2, "0")}m`;
  }
  return `${minutes}m`;
}

/* ---- HOLDING in three states (C9, October 2026) ---------------------------
   Design: docs/design/2026-09-25-foyer-holding-three-states-design.md.
   The HOLDING phase runs from bar close until PRESHOW. Inside it the engine
   picks one of three states from the clock and the pack - never from when
   HOLDING was pressed, so a reload, an OBS cache refresh or a hand-fired
   cue always lands in the right state:
     wind-down  holding_start -> holding_start + policy.wind_down_minutes
     overnight  everything else - the pre-existing unbranded line (E2)
     wake-up    house_open - policy.wake_up_minutes -> curtain
   A state exists only when the pack opts in twice: policy.<x>_minutes AND at
   least one item carrying holding_state: "<x>". Either half missing means the
   window is empty and the phase stays overnight - so a pack written before
   this feature behaves exactly as it always has. */

const WEEKDAYS_FULL = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTHS_FULL = ["January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December"];

/* The windows a holding playlist opens, in minutes. policy.<state>_minutes
   sets the length but an item must also select the state, otherwise the
   window is empty and would only darken the overnight card's surroundings
   for no visible gain. */
export function holdingWindows(playlist) {
  const policy = playlist?.policy || {};
  const items = Array.isArray(playlist?.items) ? playlist.items : [];
  const minutes = (value) => {
    const n = Number(value);
    return Number.isFinite(n) && n > 0 ? n : 0;
  };
  const selects = (state) => items.some(item => item?.holding_state === state);
  return {
    wind_down_minutes: selects("wind-down") ? minutes(policy.wind_down_minutes) : 0,
    wake_up_minutes: selects("wake-up") ? minutes(policy.wake_up_minutes) : 0,
  };
}

/* showday.json step offsets anchor at "curtain": "curtain+225", "curtain-70".
   Returns the signed minute offset, or null when the file or step is absent -
   ruling 2: showday.json is optional. */
function showdayStepOffset(showday, stepId) {
  const steps = Array.isArray(showday?.steps) ? showday.steps : [];
  const step = steps.find(s => s && s.id === stepId && typeof s.at === "string");
  const match = step ? step.at.trim().match(/^curtain\s*([+-])\s*(\d+)$/) : null;
  return match ? (match[1] === "-" ? -1 : 1) * Number(match[2]) : null;
}

/* The three clock times every performance carries for the holding states:
   house_open, curtain, and holding_start (bar_close, else the showday
   `holding` step's curtain offset, else curtain + 210 minutes - the value
   every Underdog night already used). Entries that cannot give house_open
   and curtain are skipped. */
function holdingMoments(ctx) {
  const list = holdingPerformances(ctx);
  if (!list) {
    return null;
  }
  const moments = [];
  for (const entry of list) {
    const houseOpen = performanceMoment(entry?.date, entry?.house_opens);
    const curtain = performanceMoment(entry?.date, entry?.curtain);
    if (!houseOpen || !curtain) {
      continue;
    }
    let holdingStart = performanceMoment(entry?.date, entry?.bar_close);
    if (!holdingStart) {
      const offset = showdayStepOffset(ctx?.showday, "holding") ?? 210;
      holdingStart = new Date(curtain.getTime() + offset * 60000);
    }
    moments.push({ entry, houseOpen, curtain, holdingStart });
  }
  return moments;
}

/* The moment a pinned holding state stands in for: the performance the
   event phase would select (today, else the next future date, else the
   last entry), so &holding= previews fill the same placeholders the night
   itself would. */
function holdingSelectedMoment(ctx, moments) {
  const list = Array.isArray(moments) ? moments : [];
  if (!list.length) {
    return null;
  }
  const selected = eventSelectedPerformance(ctx);
  return list.find(m => m.entry === selected)
    || list.find(m => m.entry?.date === selected?.date && m.entry?.curtain === selected?.curtain)
    || list[list.length - 1];
}

/* The one pure state function (design section 2). Returns
   { state: "wake-up" | "wind-down" | "overnight", performance, variant,
   moments, windows } - wake-up is checked first so it wins any overlap
   (two shows in one day), and a missing or unreadable performances.json
   fails safe to overnight, which is today's behaviour. */
export function holdingState(ctx) {
  const now = ctxNow(ctx);
  const windows = ctx?.holdingWindows || {};
  const wakeMin = Number(windows.wake_up_minutes) || 0;
  const windMin = Number(windows.wind_down_minutes) || 0;
  const moments = holdingMoments(ctx);
  /* Preview-only pin (&holding=, C36): the review bar's Part picker and the
     index's Safe home / Overnight links set ctx.holdingStatePin. Broadcast
     never sets it, so the clock path below is unchanged. The pin answers
     with the selected performance's moment so wind-down and wake-up cards
     fill the same placeholders they would on the night; an overnight pin
     keeps the natural overnight shape (no performance). Unrecognised
     values are not pins and fall through to the clock. */
  const pin = typeof ctx?.holdingStatePin === "string" ? ctx.holdingStatePin.trim() : "";
  if (pin === "wind-down" || pin === "overnight" || pin === "wake-up") {
    const pinned = holdingSelectedMoment(ctx, moments);
    if (pin === "overnight" || !pinned) {
      return { state: pin, performance: null, moments: null, windows };
    }
    if (pin === "wind-down") {
      const isLast = !moments.some(other => (
        other !== pinned && other.curtain.getTime() > pinned.curtain.getTime()
      ));
      const variant = pinned.entry?.dress_rehearsal === true
        ? "dress"
        : (isLast ? "final" : "normal");
      return { state: "wind-down", performance: pinned.entry, variant, moments: pinned, windows };
    }
    return { state: "wake-up", performance: pinned.entry, moments: pinned, windows };
  }
  if (!moments) {
    return { state: "overnight", performance: null, moments: null, windows };
  }
  if (wakeMin > 0) {
    for (const m of moments) {
      const wakeStart = m.houseOpen.getTime() - wakeMin * 60000;
      if (wakeStart <= now && now < m.curtain.getTime()) {
        return { state: "wake-up", performance: m.entry, moments: m, windows };
      }
    }
  }
  if (windMin > 0) {
    for (const m of moments) {
      const start = m.holdingStart.getTime();
      if (start <= now && now < start + windMin * 60000) {
        const isLast = !moments.some(other => (
          other !== m && other.curtain.getTime() > m.curtain.getTime()
        ));
        const variant = m.entry?.dress_rehearsal === true
          ? "dress"
          : (isLast ? "final" : "normal");
        return { state: "wind-down", performance: m.entry, variant, moments: m, windows };
      }
    }
  }
  return { state: "overnight", performance: null, moments: null, windows };
}

/* Item selection by holding_state / variant (design section 6). An item
   with no holding_state applies in every state - that is what keeps old
   packs identical. "overnight" items render in the overnight state only. */
function holdingItemApplies(item, ctx) {
  const want = item?.holding_state;
  if (!want || want === "always") {
    return true;
  }
  const info = holdingState(ctx);
  if (info.state !== want) {
    return false;
  }
  if (want === "wind-down") {
    return (item.variant || "normal") === (info.variant || "normal");
  }
  return true;
}


/* ---- event moods (C29): clock windows inside the event phase ---- */

function eventPlaylistFrom(source) {
  if (source && Array.isArray(source.items)) {
    return source;
  }
  if (source?.eventPlaylist && Array.isArray(source.eventPlaylist.items)) {
    return source.eventPlaylist;
  }
  if (source?.playlist && Array.isArray(source.playlist.items)) {
    return source.playlist;
  }
  return null;
}

/* The pack's ordered mood windows, normalised but otherwise unopinionated:
   overlaps and gaps are render-check errors, while the resolver below still
   has to answer something sensible if a broken pack reaches the screen. */
export function eventMoodWindows(source) {
  const playlist = eventPlaylistFrom(source);
  const raw = playlist?.policy?.moods;
  if (!Array.isArray(raw)) {
    return [];
  }
  const out = [];
  for (const entry of raw) {
    const id = typeof entry?.id === "string" ? entry.id.trim() : "";
    const from = Number(entry?.from_minutes);
    const to = Number(entry?.to_minutes);
    if (!id || !Number.isFinite(from) || !Number.isFinite(to) || from >= to) {
      continue;
    }
    const mood = { id, from_minutes: from, to_minutes: to };
    const dwell = Number(entry?.dwell_seconds);
    if (Number.isFinite(dwell) && dwell > 0) {
      mood.dwell_seconds = dwell;
    }
    out.push(mood);
  }
  return out;
}

function eventPerformanceList(ctx) {
  const list = ctx?.performances?.performances;
  return Array.isArray(list) ? list.filter(p => p && p.date && p.curtain) : [];
}

/* The browser passes the exact performance selectPerformance() chose. The
   pure/render-check path reproduces the same rule against ctx.now: today,
   else the next future date, else the last entry in the file. */
function eventSelectedPerformance(ctx) {
  if (ctx?.performance && ctx.performance.date && ctx.performance.curtain) {
    return ctx.performance;
  }
  const list = eventPerformanceList(ctx);
  if (!list.length) {
    return null;
  }
  const day = ctx?.day || performanceDayKey(ctxNow(ctx));
  return list.find(p => p.date === day)
    || list.find(p => p.date > day)
    || list[list.length - 1];
}

/* Resolve the current event mood. Windows are half-open [from,to), clamped
   outside the ends, so a valid policy always has a mood. A broken internal
   gap holds the previous mood; before the first window the first mood and
   after the last the last mood are explicit specification. The preview pin
   is honoured here; an unknown pin is marked so the caller can show an error
   rather than silently fall back. */
export function eventMood(ctx) {
  const moods = eventMoodWindows(ctx);
  const performance = eventSelectedPerformance(ctx);
  const curtain = performanceMoment(performance?.date, performance?.curtain);
  if (!moods.length) {
    return {
      id: null, state: null, mood: null, moods, performance, curtain,
      minutes: null, dwell_seconds: null, pinned: false, unknown: false,
    };
  }
  const pin = typeof ctx?.eventMoodPin === "string" && ctx.eventMoodPin.trim()
    ? ctx.eventMoodPin.trim() : null;
  if (pin) {
    const pinned = moods.find(m => m.id === pin) || null;
    return {
      id: pinned ? pinned.id : pin,
      state: pinned ? pinned.id : pin,
      mood: pinned,
      moods,
      performance,
      curtain,
      minutes: null,
      dwell_seconds: pinned?.dwell_seconds ?? null,
      pinned: true,
      unknown: !pinned,
    };
  }
  if (!curtain) {
    const mood = moods[0];
    return {
      id: mood.id, state: mood.id, mood, moods, performance, curtain,
      minutes: null, dwell_seconds: mood.dwell_seconds ?? null,
      pinned: false, unknown: false,
    };
  }
  const minutes = (ctxNow(ctx) - curtain.getTime()) / 60000;
  let mood = null;
  if (minutes < moods[0].from_minutes) {
    mood = moods[0];
  } else if (minutes >= moods[moods.length - 1].to_minutes) {
    mood = moods[moods.length - 1];
  } else {
    mood = moods.find(m => minutes >= m.from_minutes && minutes < m.to_minutes) || null;
    if (!mood) {
      for (let i = moods.length - 1; i >= 0; i--) {
        if (moods[i].to_minutes <= minutes) {
          mood = moods[i];
          break;
        }
      }
      mood = mood || moods[0];
    }
  }
  return {
    id: mood.id, state: mood.id, mood, moods, performance, curtain, minutes,
    dwell_seconds: mood.dwell_seconds ?? null, pinned: false, unknown: false,
  };
}

/* C35: one mood's "big moment" showings, computed on the same curtain clock
   as the mood windows themselves. Theme `festive.moments[moodId]` carries
   first_at_minutes (from the mood's start) and every_minutes; showings stop
   at the window's end. Returns [{minutes, at}] - `at` is the absolute Date
   against the selected performance's curtain, or null when no curtain is
   known (the render check still prints the minute offsets). */
export function eventMomentSchedule(ctx, moodId) {
  const config = ctx?.theme?.festive?.moments?.[moodId];
  if (!config?.kind) {
    return [];
  }
  const mood = eventMoodWindows(ctx).find(entry => entry.id === moodId);
  if (!mood) {
    return [];
  }
  const first = Number(config.first_at_minutes) || 0;
  const every = Math.max(0, Number(config.every_minutes) || 0);
  const performance = eventSelectedPerformance(ctx);
  const curtain = performanceMoment(performance?.date, performance?.curtain);
  const times = [];
  for (let at = mood.from_minutes + first; at < mood.to_minutes; at += every) {
    times.push({
      minutes: at,
      at: curtain ? new Date(curtain.getTime() + at * 60000) : null,
    });
    if (!every) {
      break;
    }
  }
  return times;
}

/* Item mood selection: absent means every mood; a string or list selects the
   named mood(s). The unpinned preview deliberately admits everything so a
   reviewer sees the whole event in one pass. */
export function eventItemMoods(item) {
  const raw = item?.mood;
  if (raw == null) {
    return null;
  }
  const values = Array.isArray(raw) ? raw : [raw];
  return values.filter(v => typeof v === "string" && v.trim()).map(v => v.trim());
}

function eventItemApplies(item, ctx) {
  const moods = eventMoodWindows(ctx);
  if (!moods.length) {
    return true;
  }
  const wanted = eventItemMoods(item);
  if (!wanted || ctx?.eventPreviewAll === true) {
    return true;
  }
  if (!wanted.length) {
    return false;
  }
  const current = eventMood(ctx).id;
  return wanted.includes(current);
}

/* The overnight {countdown} target: the next wake-up start
   (house_open - wake_up_minutes), not house_open itself, because the display
   now genuinely resumes at the wake-up (design section 2). A pack with no
   wake-up window has wakeMin 0, which lands exactly on house_open - the old
   behaviour. */
function nextWakeStart(ctx) {
  const moments = holdingMoments(ctx);
  if (!moments) {
    return null;
  }
  const wakeMin = Number(ctx?.holdingWindows?.wake_up_minutes) || 0;
  const now = ctxNow(ctx);
  let next = null;
  for (const m of moments) {
    const at = new Date(m.houseOpen.getTime() - wakeMin * 60000);
    if (at.getTime() > now && (!next || at.getTime() < next.at.getTime())) {
      next = { performance: m.entry, at };
    }
  }
  return next;
}

function fillHoldingSubText(text, showTitle) {
  if (text == null) {
    return "";
  }
  const out = String(text).replaceAll("{show}", showTitle);
  return showTitle || !out.includes("{show}") ? out : null;
}

function holdingSubLine(item, ctx) {
  if (!holdingPerformances(ctx)) {
    return "";
  }
  const showTitle = plain(ctx?.show?.title || "");
  const next = nextWakeStart(ctx);
  if (next) {
    if (item?.sub_countdown) {
      const filled = fillHoldingSubText(item.sub_countdown, showTitle);
      if (filled === null) {
        return "";
      }
      return filled.replaceAll("{countdown}", holdingCountdownText(next.at, ctxNow(ctx)));
    }
    const sub = fillHoldingSubText(item?.sub, showTitle);
    return sub === null ? "" : sub;
  }
  const finalText = fillHoldingSubText(item?.sub_final ?? item?.sub, showTitle);
  return finalText === null ? "" : finalText;
}

/* ---- wind-down / wake-up formatting helpers (house style: 7.30pm, 5pm,
   never 19:30; "c. 8.30" on estimates; weekday names in full) ---- */

function startOfDayMs(date) {
  const d = new Date(date);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

function daysBetween(fromMs, date) {
  return Math.round((startOfDayMs(date) - startOfDayMs(new Date(fromMs))) / 86400000);
}

/* "19:30" -> "7.30pm"; "17:00" -> "5pm" */
function houseTime(timeText) {
  const m = /^(\d{2}):(\d{2})$/.exec(String(timeText || ""));
  if (!m) {
    return "";
  }
  const suffix = Number(m[1]) >= 12 ? "pm" : "am";
  const hour = Number(m[1]) % 12 || 12;
  return m[2] === "00" ? `${hour}${suffix}` : `${hour}.${m[2]}${suffix}`;
}

/* Timeline style: "19:00" -> "7.00", "20:30" -> "8.30" - 12-hour, no suffix,
   the minutes always shown (mock-ups 08-12). */
function timelineTime(timeText) {
  const m = /^(\d{2}):(\d{2})$/.exec(String(timeText || ""));
  if (!m) {
    return "";
  }
  return `${Number(m[1]) % 12 || 12}.${m[2]}`;
}

function hhmm(date) {
  return `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
}

function performanceStartKey(entry) {
  const at = performanceMoment(entry?.date, entry?.curtain)
    || performanceMoment(entry?.date, entry?.house_opens)
    || parseDate(entry?.date);
  return at ? at.getTime() : 0;
}

// The performance after `perf` in the file (which is chronological).
function nextPerformanceAfter(ctx, perf) {
  const list = holdingPerformances(ctx) || [];
  const key = performanceStartKey(perf);
  return list.find(entry => entry !== perf && performanceStartKey(entry) > key) || null;
}

// The first non-dress performance - the night a dress-night card calls
// "Opening night" (D7).
function firstNonDress(ctx) {
  const list = holdingPerformances(ctx) || [];
  return list.find(entry => entry?.dress_rehearsal !== true && performanceStartKey(entry)) || null;
}

/* {next_when}: next day -> "Tomorrow, 7.30pm"; within six days ->
   "Tuesday, 7.30pm" (how the dark Monday reads); otherwise a full date,
   "Saturday 26 September, 7.30pm". */
function formatNextWhen(nowMs, perf) {
  const day = parseDate(perf?.date);
  const time = houseTime(perf?.curtain);
  if (!day || !time) {
    return null;
  }
  const gap = daysBetween(nowMs, day);
  if (gap === 1) {
    return `Tomorrow, ${time}`;
  }
  if (gap > 1 && gap <= 6) {
    return `${WEEKDAYS_FULL[day.getDay()]}, ${time}`;
  }
  return `${WEEKDAYS_FULL[day.getDay()]} ${day.getDate()} ${MONTHS_FULL[day.getMonth()]}, ${time}`;
}

/* {opening_when}: the named landmark keeps its weekday even when it is
   tomorrow - mock-up 06 says "Opening night: Saturday, 7.30pm" for the
   Friday dress, not "Tomorrow". Beyond six days, the full date. */
function formatOpeningWhen(nowMs, perf) {
  const day = parseDate(perf?.date);
  const time = houseTime(perf?.curtain);
  if (!day || !time) {
    return null;
  }
  const gap = daysBetween(nowMs, day);
  if (gap <= 6) {
    return `${WEEKDAYS_FULL[day.getDay()]}, ${time}`;
  }
  return `${WEEKDAYS_FULL[day.getDay()]} ${day.getDate()} ${MONTHS_FULL[day.getMonth()]}, ${time}`;
}

/* {run_end}: "Saturday 3 October" from show.json run_dates.last, falling
   back to the last performance date when the pack carries no run_dates. */
function formatRunEnd(ctx) {
  const last = parseDate(ctx?.show?.run_dates?.last);
  if (last) {
    return `${WEEKDAYS_FULL[last.getDay()]} ${last.getDate()} ${MONTHS_FULL[last.getMonth()]}`;
  }
  const list = holdingPerformances(ctx) || [];
  const latest = list
    .map(entry => parseDate(entry?.date))
    .filter(Boolean)
    .sort((a, b) => b - a)[0];
  return latest
    ? `${WEEKDAYS_FULL[latest.getDay()]} ${latest.getDate()} ${MONTHS_FULL[latest.getMonth()]}`
    : null;
}

/* {next_production_dates}: mock-up 05's "5 - 12 December" - day and month
   names in full, the shared month printed once, years only when they differ. */
function nextProductionDatesText(prod) {
  const first = parseDate(prod?.run_dates?.first);
  const last = parseDate(prod?.run_dates?.last);
  if (first && last && first.getTime() !== last.getTime()) {
    if (first.getFullYear() === last.getFullYear()) {
      if (first.getMonth() === last.getMonth()) {
        return `${first.getDate()} &ndash; ${last.getDate()} ${MONTHS_FULL[first.getMonth()]}`;
      }
      return `${first.getDate()} ${MONTHS_FULL[first.getMonth()]} &ndash; ${last.getDate()} ${MONTHS_FULL[last.getMonth()]}`;
    }
    return `${first.getDate()} ${MONTHS_FULL[first.getMonth()]} ${first.getFullYear()} &ndash; ${last.getDate()} ${MONTHS_FULL[last.getMonth()]} ${last.getFullYear()}`;
  }
  const single = first || last;
  return single
    ? `${single.getDate()} ${MONTHS_FULL[single.getMonth()]} ${single.getFullYear()}`
    : null;
}

/* The placeholder vocabulary of the wind-down cards (design section 3).
   {show} and {next_production} are audience-recognisable names and the
   design paints them in the theme's ACCENT colour (mock-ups 01/04/05) -
   not in .hl-em's emphasis colour, which a pack may map to a dimmer tone
   (Underdog's poster_red sits under the 7:1 accent-as-text floor). They
   come back wrapped in \x01..\x02 sentinels so caps()/upper()/emphasise()
   leave them alone; holdingNames() turns the sentinels into .hold-name
   spans after those passes. A pack author's own braces still take .hl-em.
   Any key that cannot resolve returns null, which drops the card rather
   than paint a literal brace (rule 9). */
const HOLDING_PLACEHOLDERS = /\{(show|next_when|opening_when|run_end|next_production|next_production_dates)\}/g;
const HOLDING_NAME = /\x01([^\x02]+)\x02/g;

function holdingPlaceholderValues(ctx, perf) {
  const showTitle = plain(ctx?.show?.title || "");
  const prod = findProduction(ctx, null, 0);
  const now = ctxNow(ctx);
  return {
    show: showTitle ? `\x01${showTitle}\x02` : null,
    next_when: formatNextWhen(now, nextPerformanceAfter(ctx, perf) || {}),
    opening_when: formatOpeningWhen(now, firstNonDress(ctx) || {}),
    run_end: formatRunEnd(ctx),
    next_production: prod?.title ? `\x01${prod.title}\x02` : null,
    next_production_dates: prod ? nextProductionDatesText(prod) : null,
  };
}

function fillHoldingCopy(text, values) {
  const source = String(text ?? "");
  let failed = false;
  const out = source.replace(HOLDING_PLACEHOLDERS, (match, key) => {
    const value = values[key];
    if (value == null || value === "") {
      failed = true;
      return match;
    }
    return value;
  });
  return failed ? null : out;
}

function holdingNames(html) {
  return String(html ?? "").replace(HOLDING_NAME, '<span class="hold-name">$1</span>');
}

/* Wake-up context line (mock-ups 08-12). Dress rehearsals do not count in
   "Performance N of M" (D5) - numbering counts non-dress entries only, in
   date order. On a dress night the screen says "Rehearsal", never "Dress"
   (D7). */
function wakeUpContext(ctx, perf) {
  const list = holdingPerformances(ctx) || [];
  if (perf?.dress_rehearsal === true) {
    return `<b>Rehearsal</b> tonight`;
  }
  const key = performanceStartKey(perf);
  const isLast = !list.some(entry => performanceStartKey(entry) > key);
  if (isLast) {
    return `<b>Final performance</b> tonight`;
  }
  const nonDress = list.filter(entry => entry?.dress_rehearsal !== true && performanceStartKey(entry));
  const n = nonDress.findIndex(entry => entry === perf) + 1;
  const m = nonDress.length;
  if (perf?.matinee === true) {
    return `<b>Matinee</b> - ${n} of ${m}`;
  }
  return `<b>Performance ${n}</b> of ${m}`;
}

/* The "Tonight" timeline (design section 4): scheduled facts only (D3).
   Interval and end are estimates (c. prefix, muted); a row whose source is
   missing is left out, never guessed. */
function wakeUpTimeline(ctx, perf, moments) {
  const rows = [
    { label: "Doors open", at: moments.houseOpen, est: false },
    { label: "Curtain up", at: moments.curtain, est: false },
  ];
  const intervalAt = performanceMoment(perf?.date, perf?.interval_at_estimated)
    || (showdayStepOffset(ctx?.showday, "interval") != null
      ? new Date(moments.curtain.getTime() + showdayStepOffset(ctx.showday, "interval") * 60000)
      : null);
  if (intervalAt) {
    rows.push({ label: "Interval", at: intervalAt, est: true });
  }
  const finishAt = performanceMoment(perf?.date, perf?.estimated_finish);
  if (finishAt) {
    rows.push({ label: "The end", at: finishAt, est: true });
  }
  rows.push({ label: "Bar closes", at: moments.holdingStart, est: false });
  return rows.sort((a, b) => a.at - b.at);
}

/* The countdown formats (design section 4): whole minutes rounded UP above
   15 minutes (so it never says 0 MIN early), mm:ss ticking in the last 15,
   NOW under "Doors are open" at or after house open. The initial render
   uses the same shapes the 1-second ticker rewrites in place. */
function wakeUpCountdownParts(remainingMs, leadOverride) {
  if (remainingMs <= 0) {
    return { lead: "Doors are open", count: "NOW" };
  }
  const lead = leadOverride || "Doors open in";
  if (remainingMs <= 15 * 60000) {
    const totalSec = Math.ceil(remainingMs / 1000);
    const mins = Math.floor(totalSec / 60);
    const secs = totalSec % 60;
    return { lead, count: `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}` };
  }
  return { lead, count: `${Math.ceil(remainingMs / 60000)}<small>MIN</small>` };
}

/* ---- PERFORMANCE (C21, October 2026) --------------------------------------
   Design: docs/design/2026-10-12-foyer-performance-card-and-pip-design.md.
   The performance phase runs while an act is on stage - the foyer card that
   says where the evening is. Like the holding states (C9) it is derived
   from the clock and the pack per render, never from when the cue was
   pressed, so a reload or a hand-fired cue lands right:
     act-one   before the interval estimate
     act-two   the act-two estimate until the finish estimate
     running   everything else: the gap between the two estimates (the
               interval is late or early and INTERVAL may not be up, so
               "Act Two" might not be true), the time after the finish
               estimate, a day with no performance, a performance with no
               estimates, a one-act show.
   The fail-safe is the plain "under way" card - never a wrong time, never
   a wrong act. */

/* The local date "YYYY-MM-DD" a wall-clock moment falls on - the field
   performances.json keys on. */
function performanceDayKey(ms) {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/* Today's performance: the entry whose date is today. A double bill takes
   the show most recently started (still on stage); before the day's first
   curtain it takes the next to start. */
function todaysPerformance(ctx, now) {
  const list = holdingPerformances(ctx);
  if (!list) {
    return null;
  }
  const dayKey = performanceDayKey(now);
  const todays = list.filter(entry => entry && entry.date === dayKey);
  if (!todays.length) {
    return null;
  }
  const byStart = (a, b) => performanceStartKey(a) - performanceStartKey(b);
  const started = todays.filter(entry => performanceStartKey(entry) <= now).sort(byStart);
  if (started.length) {
    return started[started.length - 1];
  }
  return [...todays].sort(byStart)[0];
}

/* The three times the state machine and the card placeholders read
   (design section 3). Each falls back through its chain - the C9 pattern;
   showday.json is optional. Times are Date objects or null. */
function performanceTimes(ctx, perf) {
  const empty = { curtain: null, interval_at: null, act_two_at: null, finish_at: null };
  if (!perf) {
    return empty;
  }
  const curtain = performanceMoment(perf.date, perf.curtain);
  const offset = (id) => curtain == null ? null : showdayStepOffset(ctx?.showday, id);
  const plusMinutes = (at, minutes) => at == null ? null : new Date(at.getTime() + minutes * 60000);
  const interval_at = performanceMoment(perf.date, perf.interval_at_estimated)
    || (offset("interval") != null ? plusMinutes(curtain, offset("interval")) : null);
  const intervalMinutes = Number(ctx?.show?.interval_minutes);
  const act_two_at = performanceMoment(perf.date, perf.act_2_at_estimated)
    || (offset("act-two") != null ? plusMinutes(curtain, offset("act-two")) : null)
    || (interval_at && Number.isFinite(intervalMinutes) && intervalMinutes > 0
      ? plusMinutes(interval_at, intervalMinutes)
      : null);
  const runningMinutes = Number(ctx?.show?.running_time_minutes);
  const finish_at = performanceMoment(perf.date, perf.estimated_finish)
    || (offset("postshow") != null ? plusMinutes(curtain, offset("postshow")) : null)
    || (curtain && Number.isFinite(runningMinutes) && runningMinutes > 0
      ? plusMinutes(curtain, runningMinutes + (Number.isFinite(intervalMinutes) ? intervalMinutes : 0))
      : null);
  return { curtain, interval_at, act_two_at, finish_at };
}

/* The one pure state function (design section 3). Returns
   { state: "act-one" | "act-two" | "running", performance, interval_at,
   act_two_at, finish_at }. Missing or unreadable performances.json fails
   safe to running; an explicit one-act show (interval_minutes: 0) is always
   running, however complete its estimates. */
export function performanceState(ctx) {
  const now = ctxNow(ctx);
  const perf = todaysPerformance(ctx, now);
  const times = performanceTimes(ctx, perf);
  const result = { state: "running", performance: perf, ...times };
  // interval_minutes === 0 marks a declared one-act show; null (unknown) is
  // not zero - SiL ships null until the running time is confirmed.
  if (!perf || (ctx?.show?.interval_minutes != null
    && Number(ctx.show.interval_minutes) === 0)) {
    return result;
  }
  if (times.interval_at && now < times.interval_at.getTime()) {
    result.state = "act-one";
    return result;
  }
  if (times.act_two_at && now >= times.act_two_at.getTime()
    && (!times.finish_at || now < times.finish_at.getTime())) {
    result.state = "act-two";
  }
  return result;
}

/* Item selection by performance_state (design section 4). An item with no
   performance_state applies in every state. Preview ignores the clock for
   this phase (ruling 4): every state card renders so the reviewer can step
   act one -> act two -> running. */
function performanceItemApplies(item, ctx) {
  const want = item?.performance_state;
  if (!want || want === "always") {
    return true;
  }
  if (ctx?.performancePreview === true) {
    return true;
  }
  return performanceState(ctx).state === want;
}

/* The placeholder vocabulary of the performance cards (design section 4):
   {show}, {interval_at}, {finish_at}. Resolved times ride through
   caps()/upper() inside \x03..\x04 sentinels (the holding \x01..\x02
   pattern) so the markup lands after the case pass; the preview pending
   chip is a bare \x05\x06 for the same reason - caps() would otherwise
   mangle the span's attributes. Any key that cannot resolve fails the
   field, which drops the card rather than paint a literal brace (rule 9);
   in preview an unworkable TIME is the pending chip instead (rule 9: the
   pending state is visible). {show} still drops the card in preview - it
   is a name, not a pending time. */
const PERFORMANCE_PLACEHOLDERS = /\{(show|interval_at|finish_at)\}/g;
const PERFORMANCE_MARK = /\x03([^\x04]*)\x04|\x05\x06/g;
const PERFORMANCE_PENDING = "\x05\x06";
const PERFORMANCE_PENDING_CHIP = '<span class="perf-pending">time to be confirmed</span>';

function performancePlaceholderValues(ctx, times, pendingChips) {
  const showTitle = plain(ctx?.show?.title || "");
  const at = (date) => date
    ? `\x03${houseTime(hhmm(date))}\x04`
    : (pendingChips ? PERFORMANCE_PENDING : null);
  return {
    show: showTitle || null,
    interval_at: at(times?.interval_at),
    finish_at: at(times?.finish_at),
  };
}

function fillPerformanceCopy(text, values) {
  const source = String(text ?? "");
  let failed = false;
  const out = source.replace(PERFORMANCE_PLACEHOLDERS, (match, key) => {
    const value = values[key];
    if (value == null || value === "") {
      failed = true;
      return match;
    }
    return value;
  });
  return failed ? null : out;
}

/* Sentinels -> markup, after the case pass: times read in the muted tone
   with italics (the mock-up's "8.45pm"), the pending marker becomes the
   dashed chip. */
function performanceMarks(html) {
  return String(html ?? "").replace(PERFORMANCE_MARK, (match, time) => (
    time !== undefined ? `<span class="perf-time">${time}</span>` : PERFORMANCE_PENDING_CHIP
  ));
}

/* The built-in default playlist (ruling 5): the design section 4 wording
   with {show} as the eyebrow and without the bar sentence. A pack writes
   playlists/performance.json only to change the words. Kept as one
   constant beside the template, not scattered. */
export const PERFORMANCE_DEFAULT_ITEMS = [
  {
    kind: "anchor",
    id: "perf-act-one",
    template: "performance-card",
    performance_state: "act-one",
    dwell_seconds: 60,
    eyebrow: "{show}",
    headline: "Act One is under way",
    body: "The interval is at about {interval_at}. Latecomers will be shown in at a suitable moment.",
  },
  {
    kind: "anchor",
    id: "perf-act-two",
    template: "performance-card",
    performance_state: "act-two",
    dwell_seconds: 60,
    eyebrow: "{show}",
    headline: "Act Two is under way",
    body: "The performance ends at about {finish_at}.",
  },
  {
    kind: "anchor",
    id: "perf-running",
    template: "performance-card",
    performance_state: "running",
    dwell_seconds: 60,
    eyebrow: "{show}",
    headline: "The performance is under way",
    body: "Latecomers will be shown in at a suitable moment.",
  },
];

export function performanceDefaultPlaylist() {
  return {
    schema_version: 1,
    phase: "performance",
    items: PERFORMANCE_DEFAULT_ITEMS.map(item => ({ ...item })),
  };
}

/* Preview times come from the NEXT performance (design section 6): the
   earliest entry dated today or later, so a review on any afternoon shows
   tonight's times rather than a stale card. With the whole run past, the
   last entry stands in. */
function performancePreviewPerformance(ctx) {
  const list = (holdingPerformances(ctx) || [])
    .filter(entry => entry && typeof entry.date === "string")
    .sort((a, b) => performanceStartKey(a) - performanceStartKey(b));
  if (!list.length) {
    return null;
  }
  const dayKey = performanceDayKey(ctxNow(ctx));
  return list.find(entry => entry.date >= dayKey) || list[list.length - 1];
}

/* The preview stand-in for the picture window (design section 6): a drawn
   stage - proscenium and parted curtain - in the theme's muted tone at low
   contrast, labelled so nobody reads it as a dead camera. Inline SVG,
   nothing fetched (rule 7). Outside preview the window is a shade darker
   than the ground with nothing in it. */
function performanceStandIn() {
  return `<svg class="perf-standin-art" viewBox="0 0 720 405" aria-hidden="true">
      <rect x="96" y="84" width="528" height="290" fill="none" stroke-width="6" />
      <rect x="72" y="58" width="576" height="34" fill="none" stroke-width="6" />
      <path d="M96 84 C 210 148, 236 236, 236 374 L 96 374 Z" fill="none" stroke-width="5" />
      <path d="M624 84 C 510 148, 484 236, 484 374 L 624 374 Z" fill="none" stroke-width="5" />
      <line x1="72" y1="388" x2="648" y2="388" stroke-width="4" />
    </svg>
    <p class="perf-standin-label">Live stage picture</p>`;
}

/* The performance card (design sections 4-6). The text block is the
   wind-down card's shape: eyebrow, headline, rule, body, footline. With
   ctx.pip the text sits in a left column and the card carries the fixed
   picture window + caption - OBS fills the window with the stage camera at
   the published rectangle. */
function performanceCardTemplate(item, ctx) {
  if (!performanceItemApplies(item, ctx)) {
    return null;
  }
  const previewMode = ctx?.performancePreview === true;
  const perf = previewMode
    ? performancePreviewPerformance(ctx)
    : performanceState(ctx).performance;
  const values = performancePlaceholderValues(ctx, performanceTimes(ctx, perf), previewMode);
  const eyebrow = fillPerformanceCopy(item.eyebrow, values);
  const headline = fillPerformanceCopy(item.headline, values);
  const body = fillPerformanceCopy(item.body, values);
  const footline = fillPerformanceCopy(item.footline, values);
  if (eyebrow === null || headline === null || body === null || footline === null) {
    return null;
  }
  const textBlock = `${eyebrow ? `<p class="eyebrow">${themeMark(ctx, "eyebrow", "performance-card")}${performanceMarks(caps(eyebrow))}</p>` : ""}
      ${headline ? `<h2 class="headline small">${performanceMarks(upper(headline))}</h2>` : ""}
      ${headline ? `<div class="perf-rule"></div>` : ""}
      ${body ? `<p class="body">${performanceMarks(body)}</p>` : ""}
      ${footline ? `<p class="footline">${performanceMarks(caps(footline))}</p>` : ""}`;
  if (ctx?.pip === true) {
    return `<div class="perf-card perf-pip">
        <div class="perf-text">${textBlock}</div>
        <div class="perf-pip-frame"><div class="perf-pip-window">${previewMode ? performanceStandIn() : ""}</div></div>
        <p class="perf-pip-caption">Live from the stage</p>
      </div>`;
  }
  return `<div class="perf-card">${textBlock}</div>`;
}

/* photo-set (C18, October 2026 - design note docs/design/2026-10-10-foyer-photo-set-design.md):
   1-4 photos shown at their own recorded aspect ratios - nothing is cropped
   at rest, no landscape template letterboxes a portrait. The layout is
   planned from photo-sizes.json (tools/foyer-photo-sizes.py), never from a
   loading image. */

export const PHOTO_SET_LIMIT = 4;
export const PHOTO_SET_GAP_PX = 40;
export const PHOTO_SET_ROW_FLOOR_PX = 380;

// transform-origin for the zoom, constrained to real CSS values so pack
// content can never inject a declaration into the inline style.
const PHOTO_SET_FOCUS_RE =
  /^(left|right|center|top|bottom|\d+(?:\.\d+)?%|\d+(?:\.\d+)?px)(\s+(left|right|center|top|bottom|\d+(?:\.\d+)?%|\d+(?:\.\d+)?px))?$/i;

/* Card geometry at the 1920x1080 design canvas. rowWidth and contentHeight
   follow the decided padding (5% 8%; CSS vertical padding resolves against
   the canvas WIDTH). rowMax is the height a justified row gets below the
   eyebrow + headline.tiny + footline text block - the mock-ups measured
   about 640px, and the expression below reproduces that from the CSS rules
   themselves (34px eyebrow, min(4.2vw,6vh) Anton headline at 0.92
   line-height, min(2.27vw,3.15vh) footline, plus their margins). The DOM
   still caps frames at the real remaining height via
   height: min(--ps-h, 100%), so this figure feeds the width-fit term and
   the render check's floor - it never paints a size on its own. */
export function photoSetGeometry() {
  const rowWidth = 1920 - 2 * 0.08 * 1920;
  const contentHeight = 1080 - 2 * 0.05 * 1920;
  const eyebrow = 34 * 1.2 + 22;              // foyer-small + margin-bottom
  const headline = Math.min(0.042 * 1920, 0.06 * 1080) * 0.92 + 24;
  const footline = Math.min(0.0227 * 1920, 0.0315 * 1080) * 1.2 + 32;
  return {
    rowWidth,
    contentHeight,
    rowMax: contentHeight - eyebrow - headline - footline,
  };
}

/* Pure layout plan, shared with tools/foyer-pack-render-check.mjs: given the
   declared photos and the recorded sizes map, report the layout, the common
   frame height h, the uncapped width-fit height, and which photos could not
   be placed (missing from photo-sizes.json or beyond the four-frame limit).
   photos[0..n].frameW/frameH give each frame's rendered box. */
export function photoSetPlan(photos, sizes) {
  const declared = Array.isArray(photos) ? photos : [];
  const usable = [];
  const missing = [];
  for (const photo of declared.slice(0, PHOTO_SET_LIMIT)) {
    const key = String((photo && (photo.source || photo.poster)) || "");
    const size = key && sizes ? sizes[key] : null;
    const w = Array.isArray(size) ? Number(size[0]) : NaN;
    const h = Array.isArray(size) ? Number(size[1]) : NaN;
    if (w > 0 && h > 0) usable.push({ photo, key, w, h, aspect: w / h });
    else missing.push(photo);
  }
  const plan = {
    photos: usable,
    missing,
    overflow: Math.max(0, declared.length - PHOTO_SET_LIMIT),
    layout: null,
    singleLandscape: false,
    h: 0,
    widthFit: 0,
    rowMax: photoSetGeometry().rowMax,
  };
  if (!usable.length) return plan;
  const allPortrait = usable.every(p => p.h > p.w);
  if (usable.length === 1 && allPortrait) plan.layout = "one-portrait";
  else if (usable.length === 2 && allPortrait) plan.layout = "two-portraits";
  else {
    plan.layout = "row";
    plan.singleLandscape = usable.length === 1;
  }
  const geom = photoSetGeometry();
  if (plan.layout === "row") {
    const sumAspect = usable.reduce((total, p) => total + p.aspect, 0);
    plan.widthFit =
      (geom.rowWidth - PHOTO_SET_GAP_PX * (usable.length - 1)) / sumAspect;
    plan.h = Math.min(geom.rowMax, plan.widthFit);
  } else {
    plan.h = geom.contentHeight;
  }
  for (const p of usable) {
    p.frameW = plan.h * p.aspect;
    p.frameH = plan.h;
  }
  return plan;
}

// "Star turn" flourish for photo-set (SiL Casper card, 28 Nov 2026):
// content.flourish = "stars" adds a few hand-placed four-point stars that
// twinkle round the photo, and a gold glow that pulses round it. Positions are fixed
// (not random) so the card looks the same every night; stars stay clear
// of the text column. Reduced motion shows them still.
const STAR_TURN_STARS = [
  // left%, top%, size px, delay s, duration s
  [53, 12, 64, 0.0, 3.2], [94, 16, 42, 1.1, 2.6], [56, 82, 48, 0.6, 3.6],
  [96, 66, 70, 1.8, 3.0], [50, 46, 30, 2.4, 2.8], [90, 93, 34, 0.9, 3.4],
  [73, 3, 36, 2.0, 2.9], [8, 14, 38, 1.4, 3.3], [42, 88, 28, 0.3, 2.7],
  [27, 9, 24, 1.6, 3.1], [99, 40, 28, 0.4, 2.5],
];
function starTurnOverlay() {
  const path = "M12 0 L14.6 9.4 L24 12 L14.6 14.6 L12 24 L9.4 14.6 L0 12 L9.4 9.4 Z";
  const stars = STAR_TURN_STARS.map(([left, top, size, delay, dur], i) =>
    `<svg class="star-turn-star" viewBox="0 0 24 24" style="--st-left:${left}%;--st-top:${top}%;--st-size:${size}px;--st-delay:${delay}s;--st-dur:${dur}s;" data-star="${i}"><path d="${path}"/></svg>`
  );
  return `<div class="star-turn" aria-hidden="true">${stars.join("")}</div>`;
}

function photoSetTemplate(item, ctx) {
  const content = item.content || {};
  const id = item.id || item.tag || "photo-set";
  const declared = Array.isArray(content.photos) ? content.photos : [];
  if (!declared.length) {
    console.warn(`photo-set '${id}' carries no photos - skipped.`);
    return null;
  }
  const sizes = (ctx && ctx.photoSizes && ctx.photoSizes.sizes) || {};
  const plan = photoSetPlan(declared, sizes);
  if (plan.overflow) {
    console.warn(`photo-set '${id}' carries ${declared.length} photos - only the first ${PHOTO_SET_LIMIT} are shown.`);
  }
  if (!plan.photos.length) {
    console.warn(`photo-set '${id}' has no recorded sizes in photo-sizes.json (run tools/foyer-photo-sizes.py) - skipped.`);
    return null;
  }
  if (plan.missing.length) {
    const names = plan.missing.map(p => (p && (p.source || p.poster)) || "?").join(", ");
    console.warn(`photo-set '${id}' drops ${plan.missing.length} photo(s) with no recorded size: ${names}.`);
  }
  if (plan.singleLandscape) {
    console.warn(`photo-set '${id}' holds a single landscape photo - the 'feature' template is the better card for it.`);
  }
  const dwell = Math.max(4, Math.min(120, Number(item.dwell_seconds) || 20));
  const eyebrow = content.eyebrow || "";
  const headline = content.headline || titleFromAsset(plan.photos[0].key);
  const body = plan.layout === "one-portrait" ? content.body || "" : "";
  const footline = content.footline || "";
  const starTurn = content.flourish === "stars";
  const flourish = starTurn ? starTurnOverlay() : "";
  const starClass = starTurn ? " photo-set--star" : "";
  // content.align = "centre" centres a row that does not fill the card
  // (default stays left-aligned, decision 2 of the photo-set design).
  const centre = /^cent(re|er)$/i.test(String(content.align || "")) ? " photo-set-row--centre" : "";
  const framesHtml = plan.photos.map((entry, i) => {
    const photo = entry.photo;
    const alt = photo.alt || titleFromAsset(entry.key);
    const focus = PHOTO_SET_FOCUS_RE.test(String(photo.focus || "").trim())
      ? String(photo.focus).trim()
      : "";
    const style = `--ps-aspect:${entry.w}/${entry.h};--ps-i:${i};${focus ? `--ps-focus:${focus};` : ""}`;
    const fallback = `<strong>${caps(alt) || "PHOTO"}</strong><span>${entry.key.split("/").pop() || "image pending"}</span>`;
    return photo.video
      ? videoFrame(ctx, { video: photo.video, poster: photo.poster, alt, classes: "photo-set-frame", style, fallback })
      : photoFrame(ctx, { src: photo.source, alt, classes: "photo-set-frame", style, fallback });
  }).join("\n        ");
  /* Event phase under a festive theme (C30a): the photos become framed
     prints - the same gilt moulding as layout:"framed", smaller, tilted
     about +/-3 degrees and overlapping slightly in a pair. The text keeps
     a reserved column of at least 36% of the frame width that photos may
     never enter. Outside the event phase, or with no festive block,
     photo-set is byte-identical to before. */
  const festivePrints = ctx?.phase === "event" && Boolean(ctx?.theme?.festive);
  if (festivePrints) {
    const geom = photoSetGeometry();
    const n = plan.photos.length;
    const sumAspect = plan.photos.reduce((total, p) => total + p.aspect, 0);
    const snowline = ctx?.theme?.festive?.snowline === true;
    const tiltFor = i => (i % 2 === 0 ? -1 : 1) * FRAMED_PRINT_TILT_DEG;
    const printFor = (entry, i, mediaW, mediaH) => {
      const photo = entry.photo;
      const alt = photo.alt || titleFromAsset(entry.key);
      const fallback = `<strong>${caps(alt) || "PHOTO"}</strong><span>${entry.key.split("/").pop() || "image pending"}</span>`;
      const mediaStyle = `--framed-w:${mediaW.toFixed(1)}px;--framed-h:${mediaH.toFixed(1)}px;--framed-dwell:${dwell}s;`;
      const media = photo.video
        ? videoFrame(ctx, { video: photo.video, poster: photo.poster, alt, classes: "framed-media-frame", fallback })
        : photoFrame(ctx, { src: photo.source, alt, classes: "framed-media-frame", fallback });
      const tilt = tiltFor(i);
      return framedPictureHtml({
        media, mediaStyle, tilt, snowline,
        hollyCorner: tilt < 0 ? "right" : "left", print: true,
        snowVariant: snowCapVariant(item, ctx, i),
        snowSpan: mediaW + 2 * FRAMED_PRINT_GILT_PX + 16,
        frameH: mediaH + 2 * FRAMED_PRINT_GILT_PX,
      });
    };
    if (plan.layout !== "row") {
      // Side layouts: text column (>=36% of the 1920 frame) + prints beside it.
      const printsAreaW = geom.rowWidth - FRAMED_PRINT_TEXT_PX - 48 - 44;
      const overlap = n === 2 ? FRAMED_PRINT_OVERLAP_PX : 0;
      const printsH = Math.min(
        geom.contentHeight - 56,
        (printsAreaW + overlap * (n - 1) - 2 * FRAMED_PRINT_GILT_PX * n) / sumAspect,
      );
      const printsHtml = plan.photos
        .map((entry, i) => printFor(entry, i, printsH * entry.aspect, printsH))
        .join("\n        ");
      return `<div class="photo-set photo-set-event${starClass}" style="--ps-dwell:${dwell}s;">
      ${flourish}
      <div class="photo-set-text">
        ${eyebrow ? `<p class="eyebrow">${eyebrow}</p>` : ""}
        <h2 class="headline tiny">${upper(headline)}</h2>
        ${body ? `<p class="body" style="max-width:none;">${body}</p>` : ""}
        ${footline ? `<p class="footline">${footline}</p>` : ""}
      </div>
      <div class="photo-set-prints${n === 2 ? " photo-set-prints--pair" : ""}">
        ${printsHtml}
      </div>
    </div>`;
    }
    // Row layouts keep the justified row; each photo just gains the frame.
    // The moulding adds 2*gilt + tilt clearance outside the media, so it
    // comes off plan.h's content-height share as well as off the row width.
    const rowH = Math.min(
      plan.h - 2 * FRAMED_PRINT_GILT_PX - 34,
      (geom.rowWidth - PHOTO_SET_GAP_PX * (n - 1) - 2 * FRAMED_PRINT_GILT_PX * n) / sumAspect,
    );
    const printsHtml = plan.photos
      .map((entry, i) => printFor(entry, i, rowH * entry.aspect, rowH))
      .join("\n        ");
    return `<div class="photo-set photo-set-rows photo-set-event${starClass}" style="--ps-dwell:${dwell}s;">
    ${flourish}
    <div class="photo-set-head">
      ${eyebrow ? `<p class="eyebrow">${eyebrow}</p>` : ""}
      <h2 class="headline tiny">${upper(headline)}</h2>
    </div>
    <div class="photo-set-row photo-set-prints${centre}" style="--ps-h:${Math.round(rowH)}px;">
      ${printsHtml}
    </div>
    ${footline ? `<p class="footline">${footline}</p>` : ""}
  </div>`;
  }
  if (plan.layout !== "row") {
    return `<div class="photo-set photo-set-side${starClass}" style="--ps-dwell:${dwell}s;">
      ${flourish}
      <div class="photo-set-text">
        ${eyebrow ? `<p class="eyebrow">${eyebrow}</p>` : ""}
        <h2 class="headline tiny">${upper(headline)}</h2>
        ${body ? `<p class="body" style="max-width:none;">${body}</p>` : ""}
        ${footline ? `<p class="footline">${footline}</p>` : ""}
      </div>
      <div class="photo-set-side-photos">
        ${framesHtml}
      </div>
    </div>`;
  }
  // --ps-h carries the width-fit term only; height: min(--ps-h, 100%) lets
  // the DOM cap the row at the real remaining height above the footline.
  return `<div class="photo-set photo-set-rows${starClass}" style="--ps-dwell:${dwell}s;">
    ${flourish}
    <div class="photo-set-head">
      ${eyebrow ? `<p class="eyebrow">${eyebrow}</p>` : ""}
      <h2 class="headline tiny">${upper(headline)}</h2>
    </div>
    <div class="photo-set-row${centre}" style="--ps-h:${Math.round(plan.widthFit)}px;">
      ${framesHtml}
    </div>
    ${footline ? `<p class="footline">${footline}</p>` : ""}
  </div>`;
}

function splitLayoutClass(ctx, extra = "") {
  return `split-layout${extra ? ` ${extra}` : ""}${ctx?.phase === "event" ? " event-no-panel" : ""}`;
}

/* The cracker pull (C30a, December 2026 - sketch: concepts page section 7).
   Replaces C30's arrow-shaped crackerProp with a proper pull: a red tube
   with gold bands and frilled end-caps, gripped by two green-gloved hands,
   whole and still while the setup is read. The hands tug in out-of-step
   wobbles from ~1 s before the reveal (the engine sets --cracker-lead on
   the card when it arms the reveal timer); at the reveal the halves fly
   apart, a BANG! starburst and confetti burst out, a paper crown pops up,
   and the joke slip - which IS the .two-beat-reveal element - unrolls where
   the cracker was, so the reveal timer, the preview pause and the fly-by
   revealPending gate all keep working unchanged. */
/* Exported for the great-cracker moment (C35), which reuses the same art at
   screen size. */
export const CRACKER_CONFETTI_COLOURS = ["#f7da8a", "#fbfdff", "#7ee08a", "#7fb6ff", "#d8323b"];

/* One half of a conventional Christmas cracker (6 Dec 2026, David: "hard to
   see it's a cracker" - no hands now). Drawn as the LEFT half - frilled end,
   end tube with a gold band, gathered neck tied in gold, then half the fat
   middle with two gold stripes and a star - and mirrored about x=320 for the
   right half. The two halves meet at x=320, where the cracker splits. */
export function crackerHalf(mirror) {
  const body = `<path d="M108 78 L116 90 L106 100 L118 110 L106 120 L118 130 L106 140 L116 150 L108 162 L148 146 L148 94 Z" fill="url(#cracker-red)" stroke="#6e101b" stroke-width="2.5" stroke-linejoin="round"/>
    <rect x="146" y="97" width="44" height="46" rx="5" fill="url(#cracker-red)" stroke="#6e101b" stroke-width="2.5"/>
    <rect x="158" y="97" width="7" height="46" fill="#f7da8a"/>
    <path d="M188 99 C198 104 202 110 206 112 L206 128 C202 130 198 136 188 141 Z" fill="url(#cracker-red)" stroke="#6e101b" stroke-width="2.5" stroke-linejoin="round"/>
    <path d="M192 103 L196 137 M199 108 L200 132" stroke="#6e101b" stroke-width="1.6" opacity=".55"/>
    <rect x="199" y="108" width="9" height="24" rx="3" fill="#f7da8a" stroke="#c89a2c" stroke-width="1.5"/>
    <path d="M206 112 C212 104 214 94 220 90 L320 90 L320 150 L220 150 C214 146 212 136 206 128 Z" fill="url(#cracker-red)" stroke="#6e101b" stroke-width="2.5" stroke-linejoin="round"/>
    <rect x="236" y="90" width="10" height="60" fill="#f7da8a"/>
    <rect x="296" y="90" width="10" height="60" fill="#f7da8a"/>
    <path d="M271 104 l3.5 7.5 8 .8 -6 5.3 1.8 7.9 -7.3 -4.2 -7.3 4.2 1.8 -7.9 -6 -5.3 8 -.8z" fill="#f7da8a"/>
    <rect x="220" y="96" width="100" height="7" fill="#ffffff" opacity=".18"/>`;
  return `<g class="cracker-body"${mirror ? ' transform="translate(640 0) scale(-1 1)"' : ""}>
    ${body}
  </g>`;
}

/* Points for a `spikes`-point star centred at (cx,cy). */
export function crackerStarPoints(cx, cy, spikes, outerR, innerR) {
  const pts = [];
  for (let i = 0; i < spikes * 2; i += 1) {
    const r = i % 2 === 0 ? outerR : innerR;
    const a = -Math.PI / 2 + (i * Math.PI) / spikes;
    pts.push(`${(cx + Math.cos(a) * r).toFixed(1)},${(cy + Math.sin(a) * r).toFixed(1)}`);
  }
  return pts.join(" ");
}

function crackerPull(item) {
  const rand = seededRandom(String(item?.id || "cracker"));
  const pieces = [];
  for (let i = 0; i < 36; i += 1) {
    const angle = rand() * Math.PI * 2;
    const dist = 80 + rand() * 140;
    const size = 8 + rand() * 3;
    const shape = rand() < 0.5
      ? `<circle r="${(size / 2).toFixed(1)}"/>`
      : `<rect x="${(-size / 2).toFixed(1)}" y="${(-size / 3).toFixed(1)}" width="${size.toFixed(1)}" height="${(size * 0.66).toFixed(1)}" rx="1"/>`;
    pieces.push(`<g class="cracker-piece" style="--cx:${(Math.cos(angle) * dist).toFixed(0)}px;--cy:${(Math.sin(angle) * dist).toFixed(0)}px;--cr:${Math.round(rand() * 360)}deg;--cd:${(1.5 + rand() * 0.3).toFixed(2)}s;--cl:${(rand() * 0.18).toFixed(2)}s;" fill="${CRACKER_CONFETTI_COLOURS[i % CRACKER_CONFETTI_COLOURS.length]}">${shape}</g>`);
  }
  return `<div class="cracker-pull" aria-hidden="true">
    <svg viewBox="0 0 640 240" focusable="false">
      <defs><linearGradient id="cracker-red" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#8f1622"/><stop offset=".28" stop-color="#e0393f"/><stop offset=".5" stop-color="#c8262f"/><stop offset="1" stop-color="#6e101b"/></linearGradient></defs>
      <g class="cracker-half cracker-half-l"><g class="cracker-tug">
        ${crackerHalf(false)}
      </g></g>
      <g class="cracker-half cracker-half-r"><g class="cracker-tug">
        ${crackerHalf(true)}
      </g></g>
      <g class="cracker-crown"><path d="M266 108l20-64 34 44 18-62 18 62 34-44 20 64z" fill="#f7da8a" stroke="#c89a2c" stroke-width="2.5"/></g>
      <g class="cracker-bang">
        <polygon points="${crackerStarPoints(320, 120, 12, 150, 60)}" fill="#f7da8a" stroke="#c89a2c" stroke-width="3"/>
        <text x="320" y="132" text-anchor="middle" class="cracker-bang-word">BANG!</text>
      </g>
      <g class="cracker-confetti">${pieces.join("")}</g>
    </svg>
  </div>`;
}

/* The festive banner's copy sits inside a real bordered box (C30b): the old
   ::before frame was a fixed inset while the subline set its own width, so
   a long subline painted straight through the dotted border (cards 004/005
   of the card sheet). Every line now wraps inside the border with at least
   ~4% inner padding; the subline drops one size step when it would need
   more than two lines, and the border grows toward the card's safe area
   before the type ever nears its floor. festiveBannerPlan decides the two
   switches deterministically, like framedCaptionPlan. */
export const BANNER_BOX_W_PCT = 0.89;      // matches the old inset look
export const BANNER_BOX_W_GROW_PCT = 0.96; // the grow step, inside the card
const BANNER_SUBLINE_PX = 70;              // clamp(46px,3.7vw,70px) at 1920
const BANNER_SUBLINE_SMALL_PX = 60;        // one step down, above the 56px floor
const BANNER_CARD_W = 1920 * (1 - 2 * 0.08); // the slide's content width
const BANNER_INNER_PAD = 0.04 * BANNER_CARD_W;

export function festiveBannerPlan({ subline = "" } = {}) {
  const len = String(subline || "").trim().length;
  const innerW = (pct) => pct * BANNER_CARD_W - 2 * BANNER_INNER_PAD - 10;
  // ~0.55em average advance for the body face at these sizes.
  const lines = (px, w) => Math.max(1, Math.ceil(len / Math.max(1, Math.floor(w / (px * 0.55)))));
  if (lines(BANNER_SUBLINE_PX, innerW(BANNER_BOX_W_PCT)) <= 2) {
    return { sublineSize: "default", grow: false };
  }
  return {
    sublineSize: "small",
    grow: lines(BANNER_SUBLINE_SMALL_PX, innerW(BANNER_BOX_W_PCT)) > 2,
  };
}

export const slideTemplates = {
  // P01 — welcome / tonight
  "welcome": (item, ctx) => {
    const show = ctx.show || {};
    const venue = show.venue || "Criterion Theatre";
    const subtitle = show.subtitle || "";
    const runDates = formatRange(show.run_dates && show.run_dates.first, show.run_dates && show.run_dates.last);
    const titleMark = themeMark(ctx, "title_end", "welcome");
    const title = titleMark ? titleWithEndMark(show.title, titleMark) : upper(show.title);
    return `<div class="${splitLayoutClass(ctx)}">
        <div class="split-text">
          <p class="eyebrow">${themeMark(ctx, "eyebrow", "welcome")}Tonight at ${venue}</p>
          <h2 class="headline" style="font-size:11vw;font-size:11cqw;">${title}</h2>
          ${subtitle ? `<p class="subtitle">${subtitle}</p>` : ""}
          <p class="author">BY ${caps(show.author)}</p>
          ${runDates ? `<p class="footline" style="margin-top:32px;">${runDates}</p>` : ""}
        </div>
        ${posterFrame(ctx, {
          src: show.image_local,
          alt: `${show.title || ""} poster`,
          fallback: `<strong>${caps(show.title)}</strong><span>Poster asset not yet downloaded.<br>Run <code style="color:var(--cream-2)">download-assets.py</code></span>`,
        })}
      </div>`;
  },

  // P02 — tonight, show info
  "show-info": (item, ctx) => {
    const show = ctx.show || {};
    const content = item.content || {};
    const packCopy = show.foyer_content?.show_info || {};
    const performance = ctx.performance || {};
    const curtain = performance.curtain || show.curtain || "";
    const houseOpens = performance.house_opens || "";
    const intervalAt = performance.interval_at_estimated || "";
    const descriptor = content.descriptor || packCopy.descriptor
      || (show.author || show.director
        ? `A play by ${show.author || ""}${show.director ? ` &mdash; directed by ${show.director}` : ""}`
        : "");
    const hasRuntime = Number(show.running_time_minutes) > 0;
    const hasInterval = Number.isFinite(Number(show.interval_minutes)) && Number(show.interval_minutes) > 0;
    const isDraft = item.review_status === "draft" || content.review_status === "draft";
    const draftBadge = isDraft
      ? `<p class="review-badge">Draft &mdash; ${item.draft_label || content.draft_label || (item.draft_owner ? `for ${item.draft_owner}'s approval` : "for approval")}</p>`
      : "";
    const timingBody = hasRuntime
      ? `<p class="body">
            Running time approximately <b>${minutesToText(show.running_time_minutes)}</b>${
              hasInterval
                ? ` including one <b>${Number(show.interval_minutes)}-minute interval</b>`
                : `, <b>straight through with no interval</b>`
            }${curtain ? `. Curtain at <b>${curtain}</b>` : ""}.
          </p>`
      : `<p class="body">
            Running time and interval are <b>not yet confirmed</b>. Please check back nearer the performance, or ask front-of-house.
          </p>`;
    return `<div class="${splitLayoutClass(ctx)}">
        <div class="split-text">
          <p class="eyebrow">Tonight's production</p>
          <h2 class="headline medium">${upper(show.title)}</h2>
          ${descriptor ? `<p class="subhead">${descriptor}</p>` : ""}
          ${timingBody}
          <p class="footline">${houseOpens ? `House opens ${houseOpens}` : "House opening time at the box office"}${curtain ? ` <span class="sep">&#8226;</span> Curtain ${curtain}` : ""}${intervalAt ? ` <span class="sep">&#8226;</span> Interval ~${intervalAt}` : ""}</p>
          ${draftBadge}
        </div>
        ${posterFrame(ctx, {
          src: show.image_local,
          alt: "",
          fallback: `<strong>${caps(show.title)}</strong><span>poster</span>`,
        })}
      </div>`;
  },

  // P03 — tonight's cast
  "cast": (item, ctx) => {
    // item.limit / item.offset split a long cast across cards (SiL, 22 rows,
    // 27 Nov 2026). Without them the whole cast renders, as before.
    const cast = paginateSources((ctx.show && ctx.show.cast) || [], item);
    if (!cast.length && item.offset) return "";
    const rows = cast.map(member => `<div class="cast-row"><span class="cast-role">${member.role}</span><span class="cast-actor">${member.actor}</span></div>`).join("\n          ");
    return `<p class="eyebrow">Tonight's cast</p>
      <h2 class="headline small">${upper("The company")}</h2>
      <div class="two-col">
          ${rows}
      </div>`;
  },

  // P04 — content warnings, rolling top three
  "warning-top3": (item, ctx) => {
    const tops = ((ctx.show && ctx.show.content_warnings) || []).filter(warning => warning.tier === "top");
    const rows = tops.map(warning => `<div class="warning-tag">${warning.headline}</div>
          <div class="warning-detail">${warning.detail}</div>`).join("\n          ");
    return `<p class="eyebrow warn">Content Notice</p>
      <h2 class="headline small">${upper("Before you take your seat")}</h2>
      <div class="warning-list" style="margin-top:18px;">
          ${rows}
      </div>`;
  },

  // P05 — full content advisory (house-open one-shot)
  "warning-full": (item, ctx) => {
    const all = (ctx.show && ctx.show.content_warnings) || [];
    const content = item.content || {};
    const warningsById = new Map(all.map(warning => [warning.id, warning]));
    const selected = Array.isArray(content.warning_ids)
      ? content.warning_ids.map(id => warningsById.get(id)).filter(Boolean)
      : all;
    const half = Math.ceil(selected.length / 2);
    const col1 = selected.slice(0, half).map(warningLine).join("\n            ");
    const col2 = selected.slice(half).map(warningLine).join("\n            ");
    const eyebrow = content.eyebrow || "Full Content Advisory";
    const headline = content.headline || "Content &amp; accessibility";
    return `${warningIcon()}
      <p class="eyebrow warn">${eyebrow}</p>
      <h2 class="headline small">${upper(headline)}</h2>
      <p class="body${content.body ? '' : ' small'}">${content.body || "This production contains the following. Please speak to a member of front-of-house if you have any concerns."}</p>
      <div class="two-col" style="margin-top:14px;">
          <div>
            ${col1}
          </div>
          <div>
            ${col2}
          </div>
      </div>`;
  },

  // P05b — explicit content-advice gap. Does not import warnings from any
  // previous show; simply tells the audience that advice is pending.
  "content-advice-gap": (item, ctx) => {
    const content = item.content || {};
    const draftBadge = item.review_status === "draft"
      ? `<p class="review-badge">Draft &mdash; ${item.draft_label || (item.draft_owner ? `for ${item.draft_owner}'s approval` : "for approval")}</p>`
      : "";
    return `<p class="eyebrow warn">Content notice</p>
      <h2 class="headline small">${upper("Content advice to be confirmed")}</h2>
      <p class="body" style="max-width:none;">${content.body || "Age guidance, themes and other content information for this production have not been confirmed. Please speak to front-of-house if you have any concerns."}</p>
      ${draftBadge}`;
  },

  // P06 — safety: phones, photography, fire exits
  "safety": () => `${phonesOffIcon()}
      <p class="eyebrow">Before curtain</p>
      <h2 class="headline small">${upper("Phones off &mdash; no photography")}</h2>
      <p class="body">
        Please silence your phones completely &mdash; vibrate is loud on stage.
        Photography and recording are not permitted during the performance.
      </p>
      <p class="body" style="color:var(--lavender);">
        Fire exits are clearly marked. In an emergency, follow the staff and leave by the nearest exit.
      </p>`,

  // P07 — about the writer
  "about-writer": aboutWriterTemplate,

  // P07 legacy alias — kept for existing packs.
  "about-ben": aboutWriterTemplate,

  // P08 — about the play
  "about-play": (item, ctx) => {
    const show = ctx.show || {};
    return `<div class="${splitLayoutClass(ctx)}">
        <div class="split-text">
          <p class="eyebrow">About the play</p>
          <h2 class="headline small">${upper(show.tagline) || upper(show.title)}</h2>
          <p class="body" style="max-width:none;">
            ${show.synopsis || ""}
          </p>
        </div>
        ${posterFrame(ctx, {
          src: show.image_local,
          alt: "",
          fallback: `<strong>${caps(show.title)}</strong><span>poster</span>`,
        })}
      </div>`;
  },

  // P09 — director's note
  "director-quote": (item, ctx) => {
    const show = ctx.show || {};
    const packContent = show.foyer_content?.director || {};
    const itemContent = item.content || {};
    const isDraft = item.review_status === "draft" || itemContent.review_status === "draft";
    const quote = itemContent.quote || packContent.quote || plain(show.tagline) || `Welcome to ${show.title || "tonight's production"}.`;
    const draftOwner = isDraft ? (itemContent.draft_owner || packContent.draft_owner || show.director || "Director") : "";
    const draftLabel = isDraft ? (itemContent.draft_label || packContent.draft_label || `for ${draftOwner}'s approval`) : "";
    const bodyCopy = isDraft
      ? `<p class="body" style="font-style:italic; color:var(--cream); max-width:none;">${quote}</p>`
      : `<p class="body" style="font-style:italic; color:var(--cream); max-width:none;">
            &ldquo;${quote}&rdquo;
          </p>`;
    return `<div class="${splitLayoutClass(ctx)}">
        <div class="split-text">
          <p class="eyebrow calm">From the director</p>
          <h2 class="headline small outline">${upper("Director's note")}</h2>
          ${bodyCopy}
          <p class="footline">${show.director || "Director"} <span class="sep">&#8226;</span> Director</p>
          ${isDraft ? `<p class="review-badge">Draft — ${draftLabel}</p>` : ""}
        </div>
        ${photoFrame(ctx, {
          src: itemContent.image_local || packContent.image_local,
          alt: show.director || "Director",
          classes: "contain",
          panel: true,
          fallback: `<strong>${caps(show.director) || "DIRECTOR"}</strong><span>Director</span>`,
        })}
      </div>`;
  },

  // P09b — Chris Firth publicity-film placeholder. No blank video source;
  // shows an intentional review card until the actual film is supplied.
  "publicity-film-placeholder": (item, ctx) => {
    const content = item.content || {};
    const show = ctx.show || {};
    const phase = content.phase || "Preshow";
    const draftBadge = item.review_status === "draft"
      ? `<p class="review-badge">Draft &mdash; ${item.draft_label || (item.draft_owner ? `for ${item.draft_owner}'s approval` : "for approval")}</p>`
      : "";
    return `<div class="${splitLayoutClass(ctx)}">
        <div class="split-text">
          <p class="eyebrow">${phase} film</p>
          <h2 class="headline small">${upper("Publicity film")}</h2>
          <p class="body" style="max-width:none;">${content.body || "A short publicity film for Underdog will appear here once Chris Firth supplies the approved footage. No old-show footage or invented running time is used."}</p>
          ${draftBadge}
        </div>
        ${posterFrame(ctx, {
          src: show.image_local,
          alt: `${show.title || "Show"} poster placeholder`,
          classes: "muted",
          fallback: `<strong>${caps(show.title) || "PUBLICITY FILM"}</strong><span>Poster placeholder</span>`,
        })}
      </div>`;
  },

  // P10 — show-specific context/trivia
  "did-you-know": (item, ctx) => {
    const content = item.content || {};
    const trivia = ctx.show?.foyer_content?.trivia || {};
    const headline = content.headline || trivia.headline;
    const body = content.body || trivia.body || ctx.show?.synopsis || "";
    const image_local = content.image_local || trivia.image_local;
    const eyebrow = content.eyebrow || trivia.eyebrow || "Did you know";
    return `<div class="${splitLayoutClass(ctx)}">
        <div class="split-text">
          <p class="eyebrow">${eyebrow}</p>
          <h2 class="headline small">${upper(headline) || upper(ctx.show?.title)}</h2>
          <p class="body" style="max-width:none;">
            ${body}
          </p>
        </div>
        ${photoFrame(ctx, {
          src: image_local,
          alt: headline || ctx.show?.title || "",
          classes: "contain",
          panel: true,
          fallback: `<strong>${caps(ctx.show?.title) || "DID YOU KNOW"}</strong><span>Production context</span>`,
        })}
      </div>`;
  },

  // P10b — venue context
  "did-you-know-criterion": (item, ctx) => {
    const content = item.content || {};
    const venue = ctx.show?.foyer_content?.venue || {};
    const headline = content.headline || venue.headline || ctx.show?.venue || "Our theatre";
    const body = content.body || venue.body || "This production is made possible by the people who support and volunteer at our theatre.";
    const footline = content.footline || venue.footline;
    const image_local = content.image_local || venue.image_local;
    // Configurable so a service card can say what it is. "Did you know" over
    // "Act II will resume shortly" framed an instruction as trivia. 2026-09-10.
    const eyebrow = content.eyebrow || venue.eyebrow || "Did you know";
    const text = `<p class="eyebrow">${eyebrow}</p>
      <h2 class="headline small">${upper(headline)}</h2>
      <p class="body">${body}</p>
      ${footline ? `<p class="footline">${footline}</p>` : ""}`;
    if (!image_local) {
      return text;
    }
    return `<div class="${splitLayoutClass(ctx)}">
        <div class="split-text">
          ${text}
        </div>
        ${photoFrame(ctx, {
          src: image_local,
          alt: headline,
          classes: "contain",
          panel: true,
          fallback: `<strong>${caps(headline)}</strong><span>Our theatre</span>`
        })}
      </div>`;
  },

  // P11 — immediate next production
  "next-production": (item, ctx) => {
    const prod = findProduction(ctx, item.production_id) || {};
    const runDates = formatRange(prod.run_dates && prod.run_dates.first, prod.run_dates && prod.run_dates.last);
    return `<div class="${splitLayoutClass(ctx, "sales-card")}">
        ${particleOverlay(item, ctx, { seed: item.id || "next-production", count: 15 })}
        <div class="split-text">
          <p class="eyebrow calm">Coming up next at ${ctx.show?.venue || "our theatre"}</p>
          <h2 class="headline small cyan">${upper(prod.title || "Coming soon")}</h2>
          <p class="subhead cyan" style="font-size:2.2vw;font-size:2.2cqw; letter-spacing:3px;">${prod.subtitle || ""}</p>
          <p class="body" style="max-width:none;">
            ${prod.synopsis_short || prod.synopsis_full || ""}
          </p>
          ${runDates ? `<p class="footline">${runDates}</p>` : ""}
          ${bookBlock(prod, ctx)}
        </div>
        ${posterFrame(ctx, {
          src: prod.image_local,
          alt: `${prod.title || "Coming soon"} poster`,
          classes: "cyan",
          fallback: `<strong>${caps(prod.title) || "COMING SOON"}</strong><span>poster pending</span>`,
        })}
      </div>`;
  },

  // P11b — later production
  "next-production-2": (item, ctx) => {
    const prod = findProduction(ctx, item.production_id, 1) || {};
    const credit = [prod.author, prod.adapter ? `adapted by ${prod.adapter}` : null]
      .filter(Boolean)
      .join(", ");
    const director = prod.director ? ` Directed by ${prod.director}.` : "";
    const runDates = formatRange(prod.run_dates && prod.run_dates.first, prod.run_dates && prod.run_dates.last);
    return `<div class="${splitLayoutClass(ctx)}">
        <div class="split-text">
          <p class="eyebrow calm">And coming later</p>
          <h2 class="headline small cyan">${upper(prod.title || "Coming soon")}</h2>
          <p class="body" style="max-width:none; margin-top:18px;">
            ${prod.synopsis_short || prod.synopsis_full || ""}
          </p>
          <p class="body small" style="color:var(--cream-2);">By ${credit}.${director}</p>
          ${runDates ? `<p class="footline">${runDates}</p>` : ""}
          ${bookBlock(prod, ctx)}
        </div>
        ${posterFrame(ctx, {
          src: prod.image_local,
          alt: `${prod.title || "Coming soon"} poster`,
          classes: "cyan",
          fallback: `<strong>${caps(prod.title) || "COMING SOON"}</strong><span>poster pending</span>`,
        })}
      </div>`;
  },

  // P12 — volunteer call
  "volunteer": (item, ctx) => `<p class="eyebrow">Join us</p>
      <h2 class="headline small">${upper(`Volunteer at ${ctx.show?.venue || "our theatre"}`)}</h2>
      <p class="body">
        ${item.content?.body || ctx.show?.foyer_content?.volunteer?.body || "Speak to the front-of-house team to find out how to take part on stage, backstage, or around the building."}
      </p>
      ${(item.content?.footline || ctx.show?.foyer_content?.volunteer?.footline) ? `<p class="footline">${item.content?.footline || ctx.show.foyer_content.volunteer.footline}</p>` : ""}`,

  // P13 — tickets & walk-ins. Carries the tickets QR beside the price tiers
  // (destination not yet live — keep the "(QR not yet live)" caption).
  "tickets-walkins": (item, ctx) => {
    const prices = (ctx.show && ctx.show.ticket_prices) || {};
    return `<div class="sales-card">
        ${particleOverlay(item, ctx, { seed: item.id || "tickets-walkins", count: 15 })}
        <p class="eyebrow">Tickets &amp; walk-ins</p>
        <h2 class="headline small">${upper(`Tickets from ${prices.under_25 || "&pound;10"}`)}</h2>
        <div class="walkins-grid">
          <div class="walkins-tiers">
            <div class="price-tier secondary">
              <div class="price-label">Standard</div>
              <div class="price-amount">${prices.non_member || "&pound;15"}</div>
            </div>
            <div class="price-tier accent">
              <div class="price-label">Member</div>
              <div class="price-amount">${prices.member || "&pound;12.50"}</div>
            </div>
            <div class="price-tier muted">
              <div class="price-label">Under 25</div>
              <div class="price-amount">${prices.under_25 || "&pound;10"}</div>
            </div>
          </div>
          <div class="walkins-qr">
            <div class="qr-card">
              <img src="${asset(ctx, "assets/images/tickets-qr.png")}" alt="Scan to book tickets" onerror="this.style.display='none'; this.parentElement.innerHTML='<span class=&quot;qr-fallback&quot;>QR</span>'">
            </div>
            <div class="qr-caption">Scan to book</div>
          </div>
        </div>
        <p class="body small" style="margin-top:20px; color:var(--lavender);">
          Ask front-of-house about availability for tonight.
          ${ctx.show?.tickets_url ? `Book online: <b style="color:var(--cream-2);">${ticketUrl(null, ctx)}</b>.` : ""}
        </p>
      </div>`;
  },

  // P13b — preshow ticket-sales anchor when prices/times are not confirmed.
  // No invented stock status or price; points people to front-of-house.
  "ticket-sales-anchor": (item, ctx) => {
    const content = item.content || {};
    const body = content.body || "Tickets for tonight? Ask front-of-house about availability.";
    const footline = content.footline || ctx.show?.venue || "Criterion Theatre";
    return `<div class="sales-card">
        ${particleOverlay(item, ctx, { seed: item.id || "ticket-sales-anchor", count: 15 })}
        <p class="eyebrow">Tickets</p>
        <h2 class="headline small">${upper(body)}</h2>
        <p class="body">Ask a front-of-house team member about availability for tonight's performance. No price or stock status is shown until it is confirmed.</p>
        <p class="footline">${footline}</p>
      </div>`;
  },

  // I01 — interval bar spotlight (carries the real foyer-bar photo)
  "bar-spotlight": (item, ctx) => {
    const show = ctx.show || {};
    const content = item.content || {};
    const packCopy = show.foyer_content?.bar_spotlight || {};
    const eyebrow = content.eyebrow || packCopy.eyebrow || "At the bar tonight";
    const body = content.body || packCopy.body || "Beers, wines, soft drinks and snacks are being served now in the foyer bar.";
    const barImage = content.image_local || packCopy.image_local || "assets/images/bar-foyer.jpg";
    return `<div class="${splitLayoutClass(ctx, "sales-card")}">
        ${particleOverlay(item, ctx, { seed: item.id || "bar-spotlight", count: 15 })}
        <div class="split-text">
          <p class="eyebrow">${eyebrow}</p>
          <h2 class="headline medium cyan">${upper("The bar is open")}</h2>
          <p class="body" style="max-width:none;">
            ${body}
          </p>
        </div>
        ${posterFrame(ctx, {
          src: barImage,
          alt: "The Criterion foyer bar",
          classes: "cyan",
          fallback: `<strong>THE BAR</strong><span>foyer bar photo</span>`,
        })}
      </div>`;
  },

  // I01b — interval ice creams. Exact wording supplied by David.
  "ice-cream": (item, ctx) => {
    const content = item.content || {};
    const headline = content.headline || "Interval ice creams";
    const body = content.body || "Ice creams are available in the foyer during the interval.";
    return `<div class="sales-card">
        ${particleOverlay(item, ctx, { seed: item.id || "ice-cream", count: 15 })}
        <p class="eyebrow">During the interval</p>
        <h2 class="headline small cyan">${upper(headline)}</h2>
        <p class="body" style="max-width:none;">${body}</p>
      </div>`;
  },

  // I02 — live interval countdown; nextgen-foyer updates the data fields in place.
  "countdown": (item, ctx) => {
    const countdown = (ctx && ctx.countdown) || { minutes: null, state: "clear" };
    const intervalMinutes = Number(ctx && ctx.countdownWindowMinutes)
      || Number(ctx && ctx.show && ctx.show.interval_minutes)
      || 20;
    const value = countdown.state === "counting"
      ? `${countdown.minutes} MIN`
      : (countdown.state === "now" ? "ACT II" : `~${intervalMinutes} MIN INTERVAL`);
    const caption = countdown.state === "counting"
      ? "Please make your way back to your seats when you hear the bell."
      : (countdown.state === "now"
        ? "Please take your seats. Act II is about to begin."
        : "Please enjoy the interval.");
    const labelClass = countdown.state === "clear" ? " is-label" : "";
    return `<p class="eyebrow">Interval</p>
      <h2 class="headline small cyan">${upper("Act II begins in")}</h2>
      <div class="countdown-display${labelClass}" id="countdown-display">${value}</div>
      <p class="body countdown-caption" id="countdown-caption">${caption}</p>`;
  },

  // I03 — next production, interval treatment
  "next-production-interval": (item, ctx) => {
    const prod = findProduction(ctx, item.production_id) || {};
    const runDates = formatRange(prod.run_dates && prod.run_dates.first, prod.run_dates && prod.run_dates.last);
    return `<div class="${splitLayoutClass(ctx, "sales-card")}">
        ${particleOverlay(item, ctx, { seed: item.id || "next-production-interval", count: 15 })}
        <div class="split-text">
          <p class="eyebrow calm">Coming next</p>
          <h2 class="headline small cyan">${upper(prod.title || "Coming soon")}</h2>
          <p class="subhead cyan" style="font-size:var(--foyer-small-size); letter-spacing:3px;">${prod.subtitle || ""}</p>
          <p class="body" style="max-width:none;">
            ${prod.synopsis_short || prod.synopsis_full || ""}
          </p>
          ${runDates ? `<p class="footline">${runDates}</p>` : ""}
          ${bookBlock(prod, ctx)}
        </div>
        ${posterFrame(ctx, {
          src: prod.image_local,
          alt: `${prod.title || "Coming soon"} poster`,
          classes: "cyan",
          fallback: `<strong>${caps(prod.title) || "COMING SOON"}</strong><span>poster pending</span>`,
        })}
      </div>`;
  },

  "criterion-charity": (item, ctx) => {
    const content = item.content || {};
    const packCopy = ctx.show?.foyer_content?.criterion_charity || {};
    const body = content.body || packCopy.body
      || "Every production is made by volunteers, and every ticket helps keep live theatre thriving in Earlsdon.";
    return `<p class="eyebrow">Did you know</p>
      <h2 class="headline small cyan">${upper("The Criterion is a charity")}</h2>
      <p class="body">
        ${body}
      </p>
      <p class="footline">${content.footline || packCopy.footline || "Registered charity 1161430"}</p>`;
  },

  // X01 — postshow bar (carries the real foyer-bar photo, muted frame)
  "bar-stays-open": (item, ctx) => {
    const show = ctx.show || {};
    const content = item.content || {};
    const packCopy = show.foyer_content?.bar || {};
    const barClose = (ctx.performance && ctx.performance.bar_close) || "";
    const hasTime = /^\d{1,2}:\d{2}$/.test(barClose);
    const providedBody = content.body || packCopy.body;
    const bodyCopy = providedBody
      ? String(providedBody).replace(/\{\{bar_close\}\}/g, barClose)
      : (hasTime
        ? `The bar is open until <b>${barClose}</b>. Ask our staff for tonight's last orders.`
        : "The bar stays open after the show. Ask our staff for tonight's last orders.");
    const footline = hasTime
      ? `Tonight <span class="sep">&#8226;</span> ${barClose} close`
      : `Tonight <span class="sep">&#8226;</span> the bar is open`;
    const barImage = content.image_local || packCopy.image_local || "assets/images/bar-foyer.jpg";
    return `<div class="${splitLayoutClass(ctx, "sales-card")}">
        ${particleOverlay(item, ctx, { seed: item.id || "bar-stays-open", count: 15 })}
        <div class="split-text">
          <p class="eyebrow calm">Thank you for being with us</p>
          <h2 class="headline small">${upper("The bar stays open")}</h2>
          <p class="body" style="max-width:none;">
            ${bodyCopy}
          </p>
          <p class="footline">${footline}</p>
        </div>
        ${posterFrame(ctx, {
          src: barImage,
          alt: "The Criterion foyer bar",
          classes: "muted",
          fallback: `<strong>THE BAR</strong><span>foyer bar photo</span>`,
        })}
      </div>`;
  },

  // X02 — postshow thanks
  /* Per-item content wins, then the pack's own copy, then a neutral default.
     The previous default was Popcorn's June-2026 heatwave apology, hard-coded
     here: it rendered on every show's postshow regardless of season or company. */
  "thank-you": (item, ctx) => {
    const content = item.content || {};
    const packCopy = ctx.show?.foyer_content?.thank_you || {};
    const eyebrow = content.eyebrow || packCopy.eyebrow || `From everyone at ${ctx.show?.venue || "the theatre"}`;
    const headline = content.headline || packCopy.headline || "Thank you";
    const body = content.body || packCopy.body
      || "For making the journey to Earlsdon, and for giving us your evening.";
    const footline = content.footline || packCopy.footline || "";
    return `<p class="eyebrow calm">${eyebrow}</p>
      <h2 class="headline medium">${upper(headline)}</h2>
      <p class="body">${body}</p>${footline ? `<p class="footline">${footline}</p>` : ""}`;
  },

  "archive-intro": () => `<p class="eyebrow calm">From the theatre archive</p>
      <h2 class="headline medium outline">${upper("From the archives")}</h2>
      <p class="body">Seven decades of first nights, near-disasters and standing ovations &mdash; a few
        favourites from the Criterion's history.</p>`,

  // X03/X06-X10 plus additional archive pool entries
  "archive-memory": (item, ctx) => {
    const content = item.content || {};
    let memory = findMemory(ctx, item.source, item.memory_id);
    // Per-item content can override or stand in for a shared memory record.
    if (!memory && content.production) {
      memory = {
        production: content.production,
        quote: content.quote || "",
        author: content.author || "",
        role: content.role || "",
        image_local: content.image_local || item.source,
      };
    }
    if (!memory) {
      return `<p class="eyebrow calm">From the theatre archive</p>
        <h2 class="headline small outline">${upper("A life in the theatre")}</h2>
        <p class="body">Stories from the actors, makers and volunteers who built this theatre's history.</p>`;
    }
    const year = productionYear(memory.production);
    const title = productionTitle(memory.production);
    const draftBadge = item.review_status === "draft"
      ? `<p class="review-badge">Draft &mdash; ${item.draft_label || (item.draft_owner ? `for ${item.draft_owner}'s approval` : "for approval")}</p>`
      : "";
    return `<div class="archive-vignette">
        <p class="eyebrow calm">From the theatre archive</p>
        <h2 class="headline small outline">${year} &mdash; ${upper(title)}</h2>
        <div class="archive-thumb-wrap">
          <div class="archive-text">
            <p class="body">&ldquo;${memory.quote}&rdquo;</p>
            <p class="archive-attribution"><span class="attr-name">${memory.author}</span> &mdash; ${memory.role}</p>
            ${draftBadge}
          </div>
          ${posterFrame(ctx, {
            src: memory.image_local,
            alt: memory.production,
            classes: "muted contain",
            fallback: `<strong>${year}</strong><span>poster</span>`,
          })}
        </div>
      </div>`;
  },

  // C29 — a joke or quiz in two beats. The setup stays fixed; the engine
  // reveals the second line after content.reveal_after_seconds. Missing either
  // beat returns empty markup, so the scheduler drops the card (rule 9).
  "two-beat": (item, ctx) => {
    const content = item.content || {};
    const setup = String(content.setup || "").trim();
    const reveal = String(content.reveal || "").trim();
    if (!setup || !reveal) {
      return "";
    }
    const eyebrow = String(content.eyebrow || "").trim();
    const footline = String(content.footline || "").trim();
    const reduced = ctx?.reducedMotion === true;
    const source = footline
      ? `<p class="footline two-beat-source"${reduced ? "" : " hidden"}>${footline}</p>`
      : "";
    if (ctx?.phase === "event") {
      const quizProp = String(ctx?.theme?.festive?.quiz_prop || "").trim();
      if (quizProp === "advent-door" && item?.tag === "quiz") {
        const doorValue = Number(content.door);
        const doorNumber = Number.isFinite(doorValue) && doorValue > 0 ? String(Math.trunc(doorValue)) : "";
        const answerSize = reveal.length > 80 ? "xlong" : (reveal.length > 55 ? "long" : (reveal.length > 32 ? "medium" : "short"));
        return `<div class="two-beat-card two-beat-event two-beat-advent">
        <div class="two-beat-copy">
          ${eyebrow ? `<p class="eyebrow calm">${eyebrow}</p>` : ""}
          <p class="two-beat-setup">${setup}</p>
        </div>
        <div class="advent-stage">
          <div class="advent-frame">
            <div class="advent-inside">
              <p class="two-beat-reveal advent-answer advent-answer-${answerSize}"${reduced ? "" : " hidden"}>${reveal}</p>
            </div>
            <div class="advent-door">
              <svg class="advent-holly" viewBox="0 0 92 72" aria-hidden="true" focusable="false">
                <path d="M15 45C10 29 22 15 43 13C38 24 40 34 50 41C37 43 27 47 15 45Z" fill="#2f7d46"/>
                <path d="M77 45C82 29 70 15 49 13C54 24 52 34 42 41C55 43 65 47 77 45Z" fill="#1d5a3a"/>
                <circle cx="43" cy="49" r="7" fill="#b71c2b"/><circle cx="55" cy="47" r="6" fill="#d42a35"/><circle cx="48" cy="59" r="6" fill="#8f1622"/>
              </svg>
              ${doorNumber ? `<span class="advent-number">${doorNumber}</span>` : ""}
              <span class="advent-knob" aria-hidden="true"></span>
            </div>
          </div>
        </div>
        ${source}
      </div>`;
      }
      const prop = String(ctx?.theme?.festive?.joke_prop || "").trim();
      const hasProp = prop === "cracker";
      if (hasProp) {
        // The slip IS the reveal element: unhidden by the existing reveal
        // timer, so the preview pause and the fly-by gate keep working.
        return `<div class="two-beat-card two-beat-event two-beat-cracker">
        <div class="two-beat-copy">
          ${eyebrow ? `<p class="eyebrow calm">${eyebrow}</p>` : ""}
          <p class="two-beat-setup">${setup}</p>
        </div>
        <div class="cracker-stage">
          ${crackerPull(item)}
          <p class="two-beat-reveal cracker-slip"${reduced ? "" : " hidden"}>${reveal}</p>
        </div>
        ${source}
      </div>`;
      }
      return `<div class="two-beat-card two-beat-event two-beat-no-prop">
        <div class="two-beat-copy">
          ${eyebrow ? `<p class="eyebrow calm">${eyebrow}</p>` : ""}
          <p class="two-beat-setup">${setup}</p>
          <p class="two-beat-reveal"${reduced ? "" : " hidden"}>${reveal}</p>
          ${source}
        </div>
      </div>`;
    }
    return `<div class="two-beat-card">
        ${eyebrow ? `<p class="eyebrow calm">${eyebrow}</p>` : ""}
        <p class="two-beat-setup">${setup}</p>
        <p class="two-beat-reveal"${reduced ? "" : " hidden"}>${reveal}</p>
        ${source}
      </div>`;
  },

  "archive-postcard": (item, ctx) => {
    const content = item.content || {};
    let memory = findMemory(ctx, item.source, item.memory_id);
    if (!memory && (content.production || content.quote || content.image_local)) {
      memory = {
        production: content.production || "",
        quote: content.quote || "",
        author: content.author || "",
        role: content.role || "",
        image_local: content.image_local || item.source,
      };
    }
    const photo = String(memory?.image_local || "").trim();
    const quote = String(memory?.quote || "").trim();
    const author = String(memory?.author || "").trim();
    const role = String(memory?.role || "").trim();
    if (!photo || !quote || !author) {
      return "";
    }
    const postmark = String(content.postmark || "").trim();
    const production = String(memory?.production || "").trim();
    const year = productionYear(production);
    const title = productionTitle(production);
    const productionLine = production ? `${title}${year ? ` &mdash; ${year}` : ""}` : "";
    /* C33: the postcard no longer carries its own snow cap - with the
       snowline on, the cap settles on the enclosing archive folder instead
       (archiveWrap), the postcard lying inside it like a document in a
       file. The stamp keeps its z-index regardless. */
    return `<div class="archive-postcard">
      <div class="postcard-photo-wrap">
        <div class="postcard-stamp"><svg viewBox="0 0 90 90" aria-hidden="true" focusable="false"><path d="M45 12l18 24h-10l16 22H21l16-22H27z" fill="#2f7d46"/><rect x="40" y="58" width="10" height="14" fill="#6b4420"/><path d="M18 78h54" stroke="#fbfdff" stroke-width="5" stroke-linecap="round"/></svg></div>
        ${postmark ? `<div class="postmark-cluster"><div class="postcard-postmark" aria-hidden="true"><svg class="postmark-waves" viewBox="0 0 116 76" focusable="false"><path d="M-4 27q10-8 20 0t20 0t20 0t20 0t20 0t20 0" fill="none" stroke="rgba(38,52,68,0.42)" stroke-width="3" stroke-linecap="round"/><path d="M-4 51q10-8 20 0t20 0t20 0t20 0t20 0t20 0" fill="none" stroke="rgba(38,52,68,0.42)" stroke-width="3" stroke-linecap="round"/></svg></div><span class="postcard-postmark-label">${postmark}</span></div>` : ""}
        ${photoFrame(ctx, {
          src: photo,
          alt: `${author} archive photograph`,
          classes: "postcard-photo contain",
          motion: false,
          fallback: `<strong>ARCHIVE</strong><span>photograph pending</span>`,
        })}
      </div>
      <div class="postcard-text">
        ${productionLine ? `<p class="postcard-production">${productionLine}</p>` : ""}
        <p class="postcard-quote">${quote}</p>
        <p class="postcard-author">${author}${role ? `, ${role}` : ""}</p>
      </div>
    </div>`;
  },

  "festive-banner": (item, ctx) => {
    const content = item.content || {};
    const headline = String(content.headline || "").trim();
    if (!headline) {
      return "";
    }
    const eyebrow = String(content.eyebrow || "").trim();
    const subline = String(content.subline || "").trim();
    const plan = festiveBannerPlan({ subline });
    const sublineClass = plan.sublineSize === "small" ? " festive-banner-subline--small" : "";
    return `<div class="festive-banner-card${plan.grow ? " festive-banner-card--wide" : ""}">
      <div class="festive-banner-box">
        ${eyebrow ? `<p class="festive-banner-eyebrow">${eyebrow}</p>` : ""}
        <h2 class="festive-banner-headline">${headline}</h2>
        ${subline ? `<p class="festive-banner-subline${sublineClass}">${subline}</p>` : ""}
      </div>
    </div>`;
  },

  // Generic large-image feature slide (image is the point, text is caption).
  "feature": (item, ctx) => featureTemplate(item, ctx),

  // P14 / XP1-XP3 — Popcorn pack alias for the generic feature template.
  "popcorn-feature": (item, ctx) => featureTemplate(item, ctx),

  // Generic animated story montage: pack-authored ordered frames with stable
  // headline, caption, credit and review status. No show-specific filenames here.
  "story-montage": storyMontage,

  // Generic aspect-aware photo card (C18): 1-4 photos at their own recorded
  // shapes from photo-sizes.json - side layouts for portraits, a justified
  // row for three or four. Nothing cropped at rest.
  "photo-set": photoSetTemplate,

  // P16 — rehearsal-photo gallery (preshow). Auto-fills from
  // assets/photos/rehearsal-0N.jpg; styled "photo pending" fallback per cell.
  "production-gallery": productionGallery,

  // X11 — cast-in-performance montage (postshow). Auto-fills from
  // assets/photos/performance-0N.jpg; muted frames + "photo pending" fallback.
  "cast-gallery": castGallery,

  // X05 — immediate next production, postshow treatment
  "next-production-postshow": (item, ctx) => {
    const prod = findProduction(ctx, item.production_id) || {};
    const runDates = formatRange(prod.run_dates && prod.run_dates.first, prod.run_dates && prod.run_dates.last);
    return `<div class="${splitLayoutClass(ctx, "sales-card")}">
        ${particleOverlay(item, ctx, { seed: item.id || "next-production-postshow", count: 15 })}
        <div class="split-text">
          <p class="eyebrow calm">Book your next visit</p>
          <h2 class="headline small cyan">${upper(prod.title || "Coming soon")}</h2>
          <p class="subhead" style="color:var(--lavender); font-size:1.9vw;font-size:1.9cqw;">${prod.subtitle || ""}${prod.author ? ` &mdash; by ${prod.author}` : ""}</p>
          <p class="review-quote">${prod.synopsis_short || ""}</p>
          ${runDates ? `<p class="footline">${runDates}</p>` : ""}
          ${bookBlock(prod, ctx)}
        </div>
        ${posterFrame(ctx, {
          src: prod.image_local,
          alt: `${prod.title || "Coming soon"} poster`,
          classes: "cyan",
          fallback: `<strong>${caps(prod.title) || "COMING SOON"}</strong><span>poster pending</span>`,
        })}
      </div>`;
  },

  // X05b — later production, postshow treatment
  "next-production-christmas": (item, ctx) => {
    const prod = findProduction(ctx, item.production_id, 1) || {};
    const review = (prod.reviews && prod.reviews[0]) || {};
    const runDates = formatRange(prod.run_dates && prod.run_dates.first, prod.run_dates && prod.run_dates.last);
    // The "/" separator between the dates and "Directed by" is the footline's
    // own punctuation, not the old range separator - it stays.
    const directedBy = prod.director ? `Directed by ${prod.director}` : "";
    const footline = [runDates, directedBy].filter(Boolean).join(` <span class="sep">/</span> `);
    return `<div class="${splitLayoutClass(ctx)}">
        <div class="split-text">
          <p class="eyebrow calm">Coming later at ${ctx.show?.venue || "our theatre"}</p>
          <h2 class="headline small cyan">${upper(prod.title || "Coming soon")}</h2>
          <p class="subhead" style="color:var(--lavender); font-size:var(--foyer-small-size);">${prod.author || ""}${prod.adapter ? ` &mdash; adapted by ${prod.adapter}` : ""}</p>
          <p class="review-quote">&ldquo;${review.quote || prod.synopsis_short || ""}&rdquo;<span class="source">${review.source || ""}</span></p>
          ${footline ? `<p class="footline">${footline}</p>` : ""}
          ${bookBlock(prod, ctx)}
        </div>
        ${posterFrame(ctx, {
          src: prod.image_local,
          alt: `${prod.title || "Coming soon"} poster`,
          classes: "cyan",
          fallback: `<strong>${caps(prod.title) || "COMING SOON"}</strong><span>poster pending</span>`,
        })}
      </div>`;
  },

  // Visiting company profile — reusable for any guest company.
  "company-profile": (item, ctx) => {
    const show = ctx.show || {};
    const vc = ctx.visitingCompany || {};
    const name = upper(vc.name || show.author || "Our guest company");
    const nameCaps = caps(vc.name) || caps(show.author) || "OUR GUEST COMPANY";
    const body = vc.body || (show.author && show.venue
      ? `A visiting production by ${show.author} at ${show.venue}.`
      : `A visiting production at ${show.venue || "Criterion Theatre"}.`);
    const footline = vc.footline || plain(show.tagline) || "";
    return `<div class="${splitLayoutClass(ctx)}">
        <div class="split-text">
          <p class="eyebrow">Visiting company</p>
          <h2 class="headline small">${name}</h2>
          <p class="body" style="max-width:none;">${body}</p>
          ${footline ? `<p class="footline">${footline}</p>` : ""}
        </div>
        ${posterFrame(ctx, {
          src: vc.logo_local,
          alt: vc.name || "Company logo",
          classes: "contain",
          fallback: `<strong>${nameCaps}</strong><span>Company logo</span>`,
        })}
      </div>`;
  },

  // Visiting company production gallery — capped at six entries, paginable.
  "company-productions": (item, ctx) => {
    const show = ctx.show || {};
    const vc = ctx.visitingCompany || {};
    const name = upper(vc.name || show.author || "Visiting company");
    const allProductions = vc.productions || [];
    const offset = Math.max(0, Number(item.offset) || 0);
    const limit = item.limit != null ? Number(item.limit) : 6;
    if (!allProductions.length) {
      return `<p class="eyebrow">Visiting company</p>
      <h2 class="headline small">${name}</h2>
      ${vc.website ? `<p class="body" style="font-family:'JetBrains Mono',monospace; color:var(--cream-2);">${vc.website}</p>` : ""}`;
    }
    const productions = allProductions.slice(offset, offset + Math.max(0, limit));
    if (!productions.length) {
      return "";
    }
    const content = item.content || {};
    const eyebrow = content.eyebrow || "Productions";
    const footline = content.footline || "";
    const gridClass = `photo-grid${item.portrait ? " portrait-safe" : ""}`;
    const cells = productions.map(p => galleryFrame(ctx, p.image_local, {
      title: p.title,
      note: p.note || "Production image",
    })).join("\n        ");
    return `<p class="eyebrow">${eyebrow}</p>
      <h2 class="headline small">${name}</h2>
      <div class="${gridClass}">
        ${cells}
      </div>${footline ? `<p class="footline">${footline}</p>` : ""}`;
  },

  // Visiting company tour — suppresses itself when no tour data.
  "company-tour": (item, ctx) => {
    const vc = ctx.visitingCompany || {};
    const tour = vc.tour || {};
    const dates = (tour.dates || []).slice(0, 8);
    if (!dates.length) {
      return null;
    }
    let highlighted = false;
    const listItems = dates.map((d) => {
      const isHighlight = !highlighted && d.highlight;
      if (isHighlight) {
        highlighted = true;
      }
      const cls = isHighlight ? ' class="highlight"' : "";
      return `<li${cls}><span class="tour-when">${d.when || ""}</span><span class="tour-venue">${d.venue || ""}</span></li>`;
    }).join("\n        ");
    return `<p class="eyebrow">${caps(tour.intro) || "ON TOUR"}</p>
      <h2 class="headline small">${upper(vc.name || "Visiting company")}</h2>
      <ul class="tour-list">
        ${listItems}
      </ul>
      ${tour.footline ? `<p class="footline">${tour.footline}</p>` : ""}`;
  },

  /* Generic dated list card (C17, October 2026 - written for R15,
     "2027 at the Criterion"). company-tour only reads visiting_company.json,
     forces the company name as headline and sets rows under the 56px floor;
     date-list is the in-house equivalent: pack-authored eyebrow, headline
     (headline_case honoured like the other templates) and rows at the
     running-copy size. Content shape:
       { eyebrow, headline, footline?,
         rows: [ { when, title, highlight? } ] }
     At most six rows - extra rows are dropped with one console warning.
     No rows -> null, so the scheduler skips the item rather than painting
     an empty list (same contract as company-tour). */
  "date-list": (item, ctx) => {
    const content = item.content || {};
    const allRows = Array.isArray(content.rows) ? content.rows : [];
    if (!allRows.length) {
      return null;
    }
    const rows = allRows.slice(0, 6);
    if (allRows.length > rows.length) {
      console.warn(`date-list '${item.id || item.tag || "?"}' carries ${allRows.length} rows - only the first ${rows.length} are shown.`);
    }
    const listItems = rows.map((row) => {
      const cls = row && row.highlight === true ? ' class="highlight"' : "";
      return `<li${cls}><span class="date-list-when">${(row && row.when) || ""}</span><span class="date-list-title">${(row && row.title) || ""}</span></li>`;
    }).join("\n        ");
    const eyebrow = content.eyebrow || "Coming up";
    const headline = content.headline || ctx.show?.venue || "At our theatre";
    const footline = content.footline || "";
    return `<p class="eyebrow">${eyebrow}</p>
      <h2 class="headline small">${upper(headline)}</h2>
      <ul class="date-list">
        ${listItems}
      </ul>
      ${footline ? `<p class="footline">${footline}</p>` : ""}`;
  },

  // Holding card — the overnight state, and deliberately not a display. The
  // foyer screen is visible from the street long after the building is locked,
  // so this renders one small white status line in the top-left of an otherwise
  // black screen: no venue, no show title, no brand mark. A lit, branded screen
  // at two in the morning advertises an empty building. The wording lives in the
  // playlist so it can be changed without touching the engine, and the countdown
  // value is recomputed on every render, so the playlist's re-dwell ticks it.
  // The blackout itself is CSS, on body[data-phase="holding"].
  "holding": (item, ctx) => {
    const line = holdingSubLine(item, ctx) || item?.message || "";
    return `<div class="holding-slide">
        ${line ? `<p class="holding-status">${line}</p>` : ""}
      </div>`;
  },

  // The wind-down state: an audience-facing goodbye card themed like the rest
  // of the foyer. eyebrow/headline/body/footline fill the six holding
  // placeholders; variant "normal" | "final" | "dress" picks which copy
  // applies to the night that just ended. image:"next_production" puts the
  // next production's poster in a split layout - absent or missing it
  // collapses to the text card, never an empty frame (D8).
  "holding-card": (item, ctx) => {
    if (!holdingItemApplies(item, ctx)) {
      return null;
    }
    const info = holdingState(ctx);
    const values = holdingPlaceholderValues(ctx, info.performance);
    const eyebrow = fillHoldingCopy(item.eyebrow, values);
    const headline = fillHoldingCopy(item.headline, values);
    const body = fillHoldingCopy(item.body, values);
    const footline = fillHoldingCopy(item.footline, values);
    if (eyebrow === null || headline === null || body === null || footline === null) {
      return null;
    }
    const textBlock = `${eyebrow ? `<p class="eyebrow">${holdingNames(caps(eyebrow))}</p>` : ""}
        ${headline ? `<h2 class="headline small">${holdingNames(upper(headline))}</h2>` : ""}
        ${headline ? `<div class="holding-rule"></div>` : ""}
        ${body ? `<p class="body">${holdingNames(body)}</p>` : ""}
        ${footline ? `<p class="footline">${holdingNames(caps(footline))}</p>` : ""}`;
    const prodRef = item.production_id
      || (item.production_ref ? String(item.production_ref).replace(/^[^#]*#/, "") : null);
    const prod = item.image === "next_production" ? findProduction(ctx, prodRef, 0) : null;
    const src = prod?.image_local || "";
    if (!src) {
      return `<div class="holding-wind-down">${textBlock}</div>`;
    }
    return `<div class="${splitLayoutClass(ctx, "holding-wind-down")}">
        <div class="split-text">
          ${textBlock}
        </div>
        <div class="poster-frame">
          <img src="${asset(ctx, src)}" alt="${prod.title || "Next production"} poster" onerror="this.closest('.holding-wind-down').classList.add('no-image')">
        </div>
      </div>`;
  },

  // The PERFORMANCE phase card (C21): eyebrow/headline/body/footline with
  // the {show} / {interval_at} / {finish_at} placeholders; performance_state
  // picks which clock state shows it. See the PERFORMANCE block above.
  "performance-card": performanceCardTemplate,

  // The wake-up state: context line, show title, a live countdown to
  // house_open, and the "Tonight" timeline with the next upcoming row
  // highlighted. data-house-open + per-row data-at feed the one-second
  // ticker in nextgen-foyer.html, which rewrites the countdown and the
  // highlight without re-rendering the card.
  "holding-wake-up": (item, ctx) => {
    if (!holdingItemApplies(item, ctx)) {
      return null;
    }
    const info = holdingState(ctx);
    const perf = info.performance;
    const moments = info.moments;
    const showTitle = plain(ctx?.show?.title || "");
    if (!perf || !moments || !showTitle) {
      return null;
    }
    const now = ctxNow(ctx);
    const { lead, count } = wakeUpCountdownParts(
      moments.houseOpen.getTime() - now, item.lead);
    let nextMarked = false;
    const rowsHtml = wakeUpTimeline(ctx, perf, moments).map(row => {
      const isNext = !nextMarked && row.at.getTime() > now;
      if (isNext) {
        nextMarked = true;
      }
      return `<div class="wu-row${isNext ? " next" : ""}" data-at="${row.at.getTime()}"><span class="wu-t${row.est ? " est" : ""}">${row.est ? "c. " : ""}${timelineTime(hhmm(row.at))}</span><span class="wu-w">${row.label}</span></div>`;
    }).join("");
    return `<div class="holding-wake-up" data-house-open="${moments.houseOpen.getTime()}" data-lead="${String(item.lead || "Doors open in").replaceAll('"', "&quot;")}">
        <div class="wu-left">
          <p class="wu-context">${wakeUpContext(ctx, perf)}</p>
          <h2 class="wu-show">${upper(showTitle)}</h2>
          <p class="wu-lead">${lead}</p>
          <p class="wu-count">${count}</p>
        </div>
        <div class="wu-right">
          <h3 class="wu-heading">Tonight</h3>
          ${rowsHtml}
        </div>
      </div>`;
  },
};

// Clearly-marked fallback so an unknown template renders a card, never black.
export function fallbackSlide(item) {
  const key = (item && (item.template || item.tag || item.source)) || "unknown";
  return `<p class="eyebrow alert">Template not found</p>
      <h2 class="headline small">SLIDE UNAVAILABLE</h2>
      <p class="body">No registered template for <b style="color:var(--poster-yellow);">${key}</b>. Check the playlist <code>template</code> key against <code>slide-templates.js</code>.</p>`;
}

/* The archive wrap (C33): the "combination" treatment from
   docs/plans/2026-12-06-archive-card-concepts.html, applied once around the
   template's own output so every pack gets it. The strap is fixed engine
   text - "NOT TONIGHT'S SHOW", or "A LOOK BACK" in a kind:"event" pack where
   there is no tonight's show - with the year dropped when unknown (never an
   empty dot). The snow cue moves up a level when the festive snowline is
   on: the cap settles on the folder's top edge, not on a document inside it
   (the postcard's own cap was removed for this); the variant still comes
   from the item, so the no-repeat walk is unchanged. */
function archiveWrap(inner, item, ctx) {
  const year = archiveYear(item, ctx);
  const tail = ctx?.show?.kind === "event" ? "A LOOK BACK" : "NOT TONIGHT'S SHOW";
  const strap = ["FROM THE CRITERION ARCHIVE", year, tail].filter(Boolean).join(" &middot; ");
  const cap = ctx?.theme?.festive?.snowline === true
    ? framedSnowCap(snowCapVariant(item, ctx), { span: 1660, rise: 30, over: 18 })
    : "";
  return `<p class="archive-strap">${strap}</p>
    <div class="archive-pull">
      <div class="archive-tab" aria-hidden="true">ARCHIVE</div>
      <div class="archive-folder${year ? " archive-has-year" : ""}">
        ${year ? `<p class="archive-year" aria-hidden="true">${year}</p>` : ""}
        <div class="archive-card">${inner}</div>
      </div>
      ${cap}
      <div class="archive-stamp" aria-hidden="true">ARCHIVE</div>
    </div>`;
}

export function renderSlideHTML(item, ctx) {
  const template = item && item.template ? slideTemplates[item.template] : null;
  const inner = template ? template(item, ctx) : fallbackSlide(item);
  const kind = item && item.template ? ` data-kind="${item.template}"` : "";
  if (isArchiveItem(item)) {
    return `<div class="slide active is-archive"${kind}>${archiveWrap(inner, item, ctx)}</div>`;
  }
  return `<div class="slide active"${kind}>${inner}</div>`;
}

// A template may declare itself unrenderable for the current data by returning
// null, undefined or an empty string. The scheduler uses this to skip items that
// would otherwise produce an empty card (e.g. a tour slide with no dates).
export function canRenderSlide(item, ctx) {
  if (!itemShowWhenApplies(item, ctx)) {
    return false;
  }
  if (!holdingItemApplies(item, ctx)) {
    return false;
  }
  if (!performanceItemApplies(item, ctx)) {
    return false;
  }
  if (!eventItemApplies(item, ctx)) {
    return false;
  }
  const template = item && item.template ? slideTemplates[item.template] : null;
  if (!template) {
    return true;
  }
  const result = template(item, ctx);
  return result != null && String(result).trim().length > 0;
}
