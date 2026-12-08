/* The foyer engine's one time-of-day clock (C37, December 2026).
   With no `clock` URL parameter `now()` is exactly Date.now() - a call
   through, never a cached value. With `clock=HH:MM[:SS]` the clock starts at
   that local time on `date=YYYY-MM-DD` (or the caller's defaultDate) and may
   be advanced by `speed=N` (1..60). Nothing persists the override: it exists
   only while `clock` is in the page URL. */

function localDateKey(ms) {
  const value = new Date(ms);
  return [
    value.getFullYear(),
    String(value.getMonth() + 1).padStart(2, "0"),
    String(value.getDate()).padStart(2, "0"),
  ].join("-");
}

function realClock(warning = null) {
  return {
    now: () => Date.now(),
    simulated: false,
    startLabel: null,
    speed: 1,
    warning,
    describe: () => "real clock",
  };
}

function validDateParts(text) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(text || ""));
  if (!match) {
    return null;
  }
  const [, yearText, monthText, dayText] = match;
  const year = Number(yearText);
  const month = Number(monthText);
  const day = Number(dayText);
  const probe = new Date(year, month - 1, day);
  if (probe.getFullYear() !== year || probe.getMonth() !== month - 1 || probe.getDate() !== day) {
    return null;
  }
  return { year, month, day, key: `${yearText}-${monthText}-${dayText}` };
}

function warnIgnored(reason) {
  const warning = `foyer clock override ignored: ${reason}`;
  console.warn(warning);
  return realClock(warning);
}

export function createClock(searchParams, { defaultDate } = {}) {
  const hasClock = typeof searchParams?.has === "function" && searchParams.has("clock");
  if (!hasClock) {
    return realClock();
  }

  const clockText = String(searchParams.get("clock") || "").trim();
  const clockMatch = /^([01]\d|2[0-3]):([0-5]\d)(?::([0-5]\d))?$/.exec(clockText);
  if (!clockMatch) {
    return warnIgnored(`clock '${clockText}' is not HH:MM or HH:MM:SS in the 24-hour day`);
  }

  const hasDate = typeof searchParams?.has === "function" && searchParams.has("date");
  const explicitDate = hasDate ? String(searchParams.get("date") || "").trim() : "";
  const fallbackDate = defaultDate instanceof Date
    ? localDateKey(defaultDate.getTime())
    : String(defaultDate || "").trim();
  if (hasDate && !explicitDate) {
    return warnIgnored("date is present but empty");
  }
  const dateText = explicitDate || fallbackDate || localDateKey(Date.now());
  const date = validDateParts(dateText);
  if (!date) {
    return warnIgnored(`date '${dateText}' is not a real YYYY-MM-DD date`);
  }

  const hasSpeed = typeof searchParams?.has === "function" && searchParams.has("speed");
  const speedText = hasSpeed ? String(searchParams.get("speed") || "").trim() : "";
  if (hasSpeed && !speedText) {
    return warnIgnored("speed is present but empty");
  }
  const speed = speedText === "" ? 1 : Number(speedText);
  if (!Number.isFinite(speed) || speed < 1 || speed > 60) {
    return warnIgnored(`speed '${speedText}' is not a number from 1 to 60`);
  }

  const hour = Number(clockMatch[1]);
  const minute = Number(clockMatch[2]);
  const second = Number(clockMatch[3] || 0);
  const simStart = new Date(date.year, date.month - 1, date.day, hour, minute, second, 0).getTime();
  const realStart = Date.now();
  const startLabel = `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}:${String(second).padStart(2, "0")}`;
  const speedLabel = speed === 1 ? "" : ` x${speed}`;
  return {
    now: () => simStart + (Date.now() - realStart) * speed,
    simulated: true,
    startLabel,
    speed,
    warning: null,
    describe: () => `simulated clock starting ${date.key} ${startLabel}${speedLabel}`,
  };
}
