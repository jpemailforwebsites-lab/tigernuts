import type { MessageKey } from "./en.ts";
import { activeLocale, t } from "./runtime.ts";

/** Sunday = 0, matching `Date.getUTCDay()` and stored schedule weekdays. */
const SHORT = [
  "week.short.0",
  "week.short.1",
  "week.short.2",
  "week.short.3",
  "week.short.4",
  "week.short.5",
  "week.short.6",
] as const;

const ABBR = [
  "week.abbr.0",
  "week.abbr.1",
  "week.abbr.2",
  "week.abbr.3",
  "week.abbr.4",
  "week.abbr.5",
  "week.abbr.6",
] as const;

export function firstDayOfWeek(): 0 | 1 {
  return activeLocale().firstDayOfWeek;
}

/** Seven JS weekdays beginning at the locale's week start. */
export function weekOrder(start: number = firstDayOfWeek()): number[] {
  const at = ((start % 7) + 7) % 7;
  return Array.from({ length: 7 }, (_, index) => (at + index) % 7);
}

/** `short` is the two-letter home calendar. `abbr` is Sun/Mon on English screens. */
export function weekdayName(day: number, style: "short" | "abbr" = "abbr"): string {
  const keys = style === "short" ? SHORT : ABBR;
  const index = ((day % 7) + 7) % 7;
  return t(keys[index] as MessageKey);
}

export function weekLabels(style: "short" | "abbr" = "short", start: number = firstDayOfWeek()): string[] {
  return weekOrder(start).map((day) => weekdayName(day, style));
}

/** Blank cells before day 1 of a month, for a grid that starts on `start`. */
export function monthLead(jsWeekdayOfFirst: number, start: number = firstDayOfWeek()): number {
  return (jsWeekdayOfFirst - (((start % 7) + 7) % 7) + 7) % 7;
}
