async function fetchJson(url) {
  const response = await fetch(url, { cache: "no-store" });
  if (!response.ok) {
    throw new Error(`Failed to load ${url}: ${response.status}`);
  }
  return response.json();
}

function cloneEntry(entry) {
  return { ...entry };
}

function referenceId(reference) {
  if (typeof reference !== "string" || !reference.includes("#")) {
    return null;
  }
  return reference.split("#").pop() || null;
}

const DEFAULT_BURST_CAP = 4;

/* One weight coercion for wildcards AND anchors (C5), so the two can never
   drift: "2" -> 2, 2.7 -> 2, and 0, -1, null, "abc" or a missing key -> 1. */
function entryWeight(entry) {
  return Math.max(1, Math.floor(Number(entry?.weight) || 1));
}

export class Scheduler {
  constructor(playlist, options = {}) {
    this.playlist = playlist || { items: [] };
    const requestedDwell = Number(options.dwellSeconds);
    this.dwellSeconds = Number.isFinite(requestedDwell)
      && requestedDwell >= 2
      && requestedDwell <= 120
      ? requestedDwell
      : null;
    this.position = 0;
    this.lastKey = null;
    this.anchors = [];
    this.anchorCursor = 0;
    this.onceQueue = [];
    this.parkedOnce = [];
    this.activeTriggers = new Set(options.activeTriggers || []);
    this.wildcardTemplates = [];
    this.bag = [];
    this.wildcardGroups = [];
    this.groupIndex = 0;
    this.burstQueue = [];
    // C35: a moment's then_group forces the next pick from a named group.
    this.pendingGroupTag = null;
    this.canRender = typeof options.canRender === "function"
      ? options.canRender
      : () => true;
    this.fallbackEntry = null;
  }

  async init() {
    let firstEntry = null;
    for (const item of this.playlist.items || []) {
      const entries = await this.#entriesForItem(item);
      if (!firstEntry && entries.length) {
        firstEntry = cloneEntry(entries[0]);
      }
      // Accept the playlist's "one-shot" kind, keeping "once" as an alias.
      if (item.kind === "anchor") {
        this.anchors.push(...entries.filter(entry => this.canRender(entry)));
      } else if (item.kind === "one-shot" || item.kind === "once") {
        for (const entry of entries) {
          if (!this.canRender(entry)) {
            continue;
          }
          if (entry.trigger && !this.activeTriggers.has(entry.trigger)) {
            this.parkedOnce.push(entry);
          } else {
            this.onceQueue.push(entry);
          }
        }
      } else if (item.kind === "wildcard") {
        this.wildcardTemplates.push(...entries.filter(entry => this.canRender(entry)));
      }
    }
    this.#buildAnchorCycle();
    if (this.#groupRotationTags().length) {
      this.#buildWildcardGroups();
    } else {
      this.#refillBag();
    }
    const hasRenderable = this.anchors.length
      || this.onceQueue.length
      || this.wildcardTemplates.length
      || this.wildcardGroups.length;
    if (!hasRenderable && firstEntry) {
      this.fallbackEntry = firstEntry;
    }
  }

  // Dedup/repeat key: HTML slides have no media source, so fall back to the
  // template (then tag) so consecutive-repeat avoidance still works.
  #key(entry) {
    return entry.source || entry.template || entry.tag || null;
  }

  async #entriesForItem(item) {
    const sources = [];
    if (item.source) {
      sources.push(item.source);
    }
    if (item.glob) {
      const payload = await fetchJson(`api/files?glob=${encodeURIComponent(item.glob)}`);
      for (const file of payload.files || []) {
        sources.push(file);
      }
    }
    const dwell = this.dwellSeconds
      || item.dwell_seconds
      || this.playlist.policy?.min_dwell_seconds
      || 5;
    const productionId = item.production_id || referenceId(item.production_ref);
    // Template-driven HTML slide (no media source/glob): one entry per item.
    if (!sources.length) {
      return [{
        ...item,
        production_id: productionId,
        weight: item.weight || 1,
        tag: item.tag || null,
        source: null,
        dwell_seconds: dwell,
        template: item.template || null,
      }];
    }
    return sources.map(source => ({
      ...item,
      production_id: productionId,
      weight: item.weight || 1,
      tag: item.tag || null,
      source,
      dwell_seconds: dwell,
      template: item.template || null,
    }));
  }

  #refillBag() {
    this.bag = this.wildcardTemplates.map(cloneEntry);
    this.#shuffle(this.bag);
  }

  #shuffle(entries) {
    for (let idx = entries.length - 1; idx > 0; idx -= 1) {
      const swapIdx = Math.floor(Math.random() * (idx + 1));
      [entries[idx], entries[swapIdx]] = [entries[swapIdx], entries[idx]];
    }
  }

  #groupRotationTags() {
    const configured = this.playlist.policy?.group_rotation;
    if (!Array.isArray(configured)) {
      return [];
    }
    return [...new Set(configured.filter(tag => typeof tag === "string" && tag.length))];
  }

  #buildWildcardGroups() {
    const tags = this.#groupRotationTags();
    const listed = new Set(tags);
    const groups = tags.map(tag => ({
      tag,
      entries: this.wildcardTemplates.filter(entry => entry.tag === tag),
    }));
    const unlisted = this.wildcardTemplates.filter(entry => !listed.has(entry.tag));
    if (unlisted.length) {
      groups.push({ tag: null, entries: unlisted });
    }
    this.wildcardGroups = groups
      .filter(group => group.entries.length)
      .map(group => ({
        tag: group.tag,
        entries: group.entries,
        bag: [],
        lastKey: null,
      }));
    for (const group of this.wildcardGroups) {
      this.#refillGroupBag(group);
    }
  }

  #refillGroupBag(group) {
    group.bag = [];
    for (const entry of group.entries) {
      for (let count = 0; count < entryWeight(entry); count += 1) {
        group.bag.push(cloneEntry(entry));
      }
    }
    this.#shuffle(group.bag);
  }

  // Expands this.anchors into the weighted cycle (C5). With no weights the
  // list is left untouched, so pre-C5 packs behave exactly as before.
  // Copies are spread by ideal-position + forward nudge in pass one, which
  // keeps first copies at their playlist positions; if that still leaves
  // same-anchor neighbours (e.g. a heavy anchor listed last), pass two
  // rebuilds order-free by descending weight into even-then-odd slots,
  // which is non-adjacent whenever the largest weight is at most half the
  // cycle. Deterministic: no Math.random().
  #buildAnchorCycle() {
    const weights = this.anchors.map(entryWeight);
    if (weights.every(w => w === 1)) {
      return;
    }
    const total = weights.reduce((sum, w) => sum + w, 0);
    this.anchors = this.#spreadAnchorCycle(this.anchors, weights, total)
      || this.#packedAnchorCycle(this.anchors, weights, total);
  }

  #spreadAnchorCycle(anchors, weights, total) {
    const cycle = new Array(total).fill(-1);
    const adjacentTo = (slot, idx) => (
      cycle[(slot + total - 1) % total] === idx
      || cycle[(slot + 1) % total] === idx
    );
    for (let idx = 0; idx < anchors.length; idx += 1) {
      for (let copy = 0; copy < weights[idx]; copy += 1) {
        const desired = Math.round(idx + copy * total / weights[idx]) % total;
        let slot = -1;
        for (let step = 0; step < total && slot === -1; step += 1) {
          const candidate = (desired + step) % total;
          if (cycle[candidate] === -1 && !adjacentTo(candidate, idx)) {
            slot = candidate;
          }
        }
        if (slot === -1) {
          for (let step = 0; step < total && slot === -1; step += 1) {
            const candidate = (desired + step) % total;
            if (cycle[candidate] === -1) {
              slot = candidate;
            }
          }
        }
        if (slot === -1) {
          return null;
        }
        cycle[slot] = idx;
      }
    }
    const wrapped = cycle.some((idx, slot) => (
      cycle[(slot + total - 1) % total] === idx
    ));
    return wrapped ? null : cycle.map(idx => anchors[idx]);
  }

  #packedAnchorCycle(anchors, weights, total) {
    const order = anchors
      .map((_, idx) => idx)
      .sort((a, b) => weights[b] - weights[a] || a - b);
    const slots = [];
    for (let slot = 0; slot < total; slot += 2) {
      slots.push(slot);
    }
    for (let slot = 1; slot < total; slot += 2) {
      slots.push(slot);
    }
    const cycle = new Array(total);
    let cursor = 0;
    for (const idx of order) {
      for (let copy = 0; copy < weights[idx]; copy += 1) {
        cycle[slots[cursor]] = anchors[idx];
        cursor += 1;
      }
    }
    return cycle;
  }

  #pickNonRepeating(entries) {
    for (const entry of entries) {
      if (this.#key(entry) !== this.lastKey) {
        return entry;
      }
    }
    return entries[0] || null;
  }

  #pickAnchor() {
    const anchorSlot = this.anchors.some(entry => (
      entry.every_n
      && this.position % Number(entry.every_n) === 0
    ));
    if (!anchorSlot || !this.anchors.length) {
      return null;
    }
    // The lastKey skip only makes sense when a different key exists to pick;
    // a lone anchor (or one weighted to fill the whole cycle) would otherwise
    // starve. Before C5 this was `this.anchors.length === 1`.
    const allSameKey = this.anchors.every(entry => (
      this.#key(entry) === this.#key(this.anchors[0])
    ));
    for (let offset = 0; offset < this.anchors.length; offset += 1) {
      const index = (this.anchorCursor + offset) % this.anchors.length;
      const entry = this.anchors[index];
      if (this.#key(entry) !== this.lastKey || allSameKey) {
        this.anchorCursor = (index + 1) % this.anchors.length;
        return cloneEntry(entry);
      }
    }
    return null;
  }

  #pickOnce() {
    if (!this.onceQueue.length) {
      return null;
    }
    const pick = this.#pickNonRepeating(this.onceQueue);
    const idx = this.onceQueue.indexOf(pick);
    this.onceQueue.splice(idx, 1);
    return cloneEntry(pick);
  }

  #burstConfig(tag) {
    const configs = this.playlist.policy?.group_burst;
    if (!tag || !configs || typeof configs !== "object" || Array.isArray(configs)) {
      return null;
    }
    const config = configs[tag];
    if (!config || typeof config !== "object" || Array.isArray(config)) {
      return null;
    }
    if (typeof config.intro_template !== "string" || !config.intro_template.length) {
      return null;
    }
    return config;
  }

  #burstLimit(config, bagLength) {
    if (config.max_per_burst === null) {
      return bagLength;
    }
    const requested = Number(config.max_per_burst);
    if (Number.isFinite(requested) && requested >= 0) {
      return Math.min(Math.floor(requested), bagLength);
    }
    return Math.min(DEFAULT_BURST_CAP, bagLength);
  }

  #pickFromGroupBag(group, avoidKey = this.lastKey) {
    let pickIdx = group.bag.findIndex(entry => (
      this.#key(entry) !== group.lastKey
      && this.#key(entry) !== avoidKey
    ));
    if (pickIdx === -1) {
      pickIdx = group.bag.findIndex(entry => this.#key(entry) !== group.lastKey);
    }
    if (pickIdx === -1) {
      pickIdx = 0;
    }
    const [pick] = group.bag.splice(pickIdx, 1);
    group.lastKey = this.#key(pick);
    return pick;
  }

  #buildBurst(group, config) {
    const limit = this.#burstLimit(config, group.bag.length);
    const picks = [];
    let previousKey = this.lastKey;
    while (picks.length < limit && group.bag.length) {
      const pick = this.#pickFromGroupBag(group, previousKey);
      picks.push(pick);
      previousKey = this.#key(pick);
    }
    const dwell = group.entries[0]?.dwell_seconds
      || this.dwellSeconds
      || this.playlist.policy?.min_dwell_seconds
      || 5;
    const intro = {
      template: config.intro_template,
      source: null,
      tag: group.tag,
      dwell_seconds: dwell,
      _burst_intro: true,
    };
    return [intro, ...picks];
  }

  releaseTrigger(trigger) {
    if (!trigger || this.activeTriggers.has(trigger)) {
      return 0;
    }
    this.activeTriggers.add(trigger);
    const released = [];
    const parked = [];
    for (const entry of this.parkedOnce) {
      if (entry.trigger === trigger) {
        released.push(entry);
      } else {
        parked.push(entry);
      }
    }
    this.parkedOnce = parked;
    this.onceQueue.push(...released);
    return released.length;
  }

  #pickWildcard() {
    if (this.wildcardGroups.length) {
      const group = this.wildcardGroups[this.groupIndex];
      if (!group.bag.length) {
        this.#refillGroupBag(group);
      }
      const burstConfig = this.#burstConfig(group.tag);
      if (burstConfig) {
        const burst = this.#buildBurst(group, burstConfig);
        const [pick, ...queued] = burst;
        this.burstQueue.push(...queued);
        this.groupIndex = (this.groupIndex + 1) % this.wildcardGroups.length;
        return pick;
      }
      const pick = this.#pickFromGroupBag(group);
      this.groupIndex = (this.groupIndex + 1) % this.wildcardGroups.length;
      return pick;
    }
    if (!this.wildcardTemplates.length) {
      return null;
    }
    if (!this.bag.length) {
      this.#refillBag();
    }
    if (!this.bag.length) {
      return null;
    }
    let pickIdx = this.bag.findIndex(entry => this.#key(entry) !== this.lastKey);
    if (pickIdx === -1) {
      pickIdx = 0;
    }
    const [pick] = this.bag.splice(pickIdx, 1);
    if (!this.bag.length) {
      this.#refillBag();
    }
    return pick;
  }

  /* C35: a moment's then_group names a group_rotation tag; the next card
     after the moment must come from that group ("and now... the awards").
     The forced pick bypasses anchors/one-shots for that one boundary only -
     the moment itself consumed the slot - but draws through the group's own
     bag like any normal pick, so the group's rotation order is untouched.
     Unknown tags are ignored and false is returned. */
  jumpToGroup(tag) {
    const index = this.wildcardGroups.findIndex(group => group.tag === tag);
    if (index === -1) {
      return false;
    }
    this.burstQueue = [];
    this.pendingGroupTag = tag;
    this.groupIndex = index;
    return true;
  }

  next() {
    this.position += 1;
    let pick = null;
    if (this.pendingGroupTag) {
      const group = this.wildcardGroups.find(entry => entry.tag === this.pendingGroupTag);
      this.pendingGroupTag = null;
      if (group) {
        if (!group.bag.length) {
          this.#refillGroupBag(group);
        }
        pick = this.#pickFromGroupBag(group);
        this.groupIndex = (this.wildcardGroups.indexOf(group) + 1) % this.wildcardGroups.length;
      }
    }
    pick = pick || (this.burstQueue.length
      ? this.burstQueue.shift()
      : (this.#pickAnchor() || this.#pickOnce() || this.#pickWildcard()));
    if (!pick && this.fallbackEntry) {
      pick = cloneEntry(this.fallbackEntry);
    }
    if (!pick) {
      return null;
    }
    this.lastKey = this.#key(pick);
    return pick;
  }

  previewNext() {
    const snapshot = {
      position: this.position,
      lastKey: this.lastKey,
      anchorCursor: this.anchorCursor,
      onceQueue: this.onceQueue.map(cloneEntry),
      parkedOnce: this.parkedOnce.map(cloneEntry),
      activeTriggers: new Set(this.activeTriggers),
      bag: this.bag.map(cloneEntry),
      groupIndex: this.groupIndex,
      pendingGroupTag: this.pendingGroupTag,
      burstQueue: this.burstQueue.map(cloneEntry),
      wildcardGroups: this.wildcardGroups.map(group => ({
        tag: group.tag,
        entries: group.entries.map(cloneEntry),
        bag: group.bag.map(cloneEntry),
        lastKey: group.lastKey,
      })),
    };
    const preview = this.next();
    this.position = snapshot.position;
    this.lastKey = snapshot.lastKey;
    this.anchorCursor = snapshot.anchorCursor;
    this.onceQueue = snapshot.onceQueue;
    this.parkedOnce = snapshot.parkedOnce;
    this.activeTriggers = snapshot.activeTriggers;
    this.bag = snapshot.bag;
    this.groupIndex = snapshot.groupIndex;
    this.pendingGroupTag = snapshot.pendingGroupTag;
    this.burstQueue = snapshot.burstQueue;
    this.wildcardGroups = snapshot.wildcardGroups;
    return preview;
  }
}
