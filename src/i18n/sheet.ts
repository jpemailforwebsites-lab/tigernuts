import { en, type MessageKey } from "./en.ts";
import { LOCALES, type LocaleDefinition } from "./locales.ts";
import { contextNotes } from "./notes.ts";

const SCREEN_ORDER = ["home", "field", "stock", "apply", "plan", "data", "weather", "settings", "sign-in", "shared"];

export function csvHeader(locales: readonly { id: string; sheetColumn: string }[] = LOCALES): string[] {
  return ["key", "english", "context", ...locales.filter((locale) => locale.id !== "en").map((locale) => locale.sheetColumn)];
}

function screenOf(key: string): string {
  return key.split(".")[0] || "shared";
}

export function catalogRows(): { key: string; english: string; context: string }[] {
  const keys = Object.keys(en) as MessageKey[];
  keys.sort((a, b) => {
    const as = SCREEN_ORDER.indexOf(screenOf(a));
    const bs = SCREEN_ORDER.indexOf(screenOf(b));
    const ao = as < 0 ? SCREEN_ORDER.length : as;
    const bo = bs < 0 ? SCREEN_ORDER.length : bs;
    if (ao !== bo) return ao - bo;
    return a < b ? -1 : a > b ? 1 : 0;
  });
  return keys.map((key) => ({
    key,
    english: en[key],
    context: contextNotes[key] ?? `${screenOf(key)} · ${key}`,
  }));
}

export function csvCell(value: string): string {
  if (/[",\n\r]/.test(value)) return `"${value.replace(/"/g, '""')}"`;
  return value;
}

/** One column per non-English locale. Spanish is blank until es.ts is filled. */
export function buildStringsCsv(locales: readonly LocaleDefinition[] = LOCALES): string {
  const header = csvHeader(locales);
  const lines = [header.join(",")];
  for (const row of catalogRows()) {
    const cells = [row.key, row.english, row.context];
    for (const locale of locales) {
      if (locale.id === "en") continue;
      const value = locale.catalog?.[row.key as MessageKey];
      cells.push(typeof value === "string" ? value : "");
    }
    lines.push(cells.map(csvCell).join(","));
  }
  return `${lines.join("\n")}\n`;
}
