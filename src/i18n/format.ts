import { formatDay } from "../lib/field/units.ts";
import { activeLocale, numberStyle } from "./runtime.ts";

/** Grouped count. English matches `n.toLocaleString("en-US")`. */
export function formatCount(n: number): string {
  if (numberStyle() === "legacy") return n.toLocaleString("en-US");
  return new Intl.NumberFormat(activeLocale().intl, { maximumFractionDigits: 0 }).format(n);
}

/**
 * Fixed fraction digits. `legacy` is `toFixed` (English). `intl` is the
 * locale's grouping, so es and pt-BR both print 1.234,5.
 */
export function formatDecimal(n: number, digits: number): string {
  if (!Number.isFinite(n)) return "–";
  if (numberStyle() === "legacy") return n.toFixed(digits);
  return new Intl.NumberFormat(activeLocale().intl, {
    useGrouping: true,
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(n);
}

/** Up to `maxDigits` fraction digits, trailing zeros dropped. */
export function formatFlex(n: number, maxDigits: number): string {
  if (!Number.isFinite(n)) return "–";
  if (numberStyle() === "legacy") {
    const text = n.toFixed(maxDigits);
    return text.replace(/\.?0+$/, "");
  }
  return new Intl.NumberFormat(activeLocale().intl, {
    useGrouping: true,
    minimumFractionDigits: 0,
    maximumFractionDigits: maxDigits,
  }).format(n);
}

/**
 * Accepts 4.6 and 4,6 in every locale.
 * 1,234.5 and 1.234,5 follow whichever mark is last.
 * A lone group of three (1,234 or 1.234) follows the active number style:
 * legacy treats comma as thousands, intl treats dot as thousands.
 */
export function parseLocaleNumber(raw: string): number | null {
  let text = raw.trim().replace(/[\s\u00a0]/g, "");
  if (!text) return null;
  let neg = false;
  if (text.startsWith("+")) text = text.slice(1);
  else if (text.startsWith("-")) {
    neg = true;
    text = text.slice(1);
  }
  if (!text || /[.,]$/.test(text)) return null;
  const lastComma = text.lastIndexOf(",");
  const lastDot = text.lastIndexOf(".");
  let normal: string;
  if (lastComma >= 0 && lastDot >= 0) {
    normal = lastComma > lastDot ? text.replace(/\./g, "").replace(",", ".") : text.replace(/,/g, "");
  } else if (lastComma >= 0) normal = fromComma(text);
  else if (lastDot >= 0) normal = fromDot(text);
  else normal = text;
  if (!/^\d+(\.\d+)?$/.test(normal)) return null;
  const n = Number(normal);
  if (!Number.isFinite(n)) return null;
  return neg ? -n : n;
}

function thousandsGroups(parts: string[]): boolean {
  return parts.length >= 2 && parts[0].length >= 1 && parts[0].length <= 3 && parts.slice(1).every((part) => /^\d{3}$/.test(part));
}

function fromComma(text: string): string {
  const parts = text.split(",");
  if (parts.length > 2 && thousandsGroups(parts)) return parts.join("");
  if (parts.length === 2 && thousandsGroups(parts) && numberStyle() === "legacy") return parts.join("");
  if (parts.length === 2 && /^\d+$/.test(parts[0]) && /^\d+$/.test(parts[1])) return `${parts[0]}.${parts[1]}`;
  return text;
}

function fromDot(text: string): string {
  const parts = text.split(".");
  if (parts.length > 2 && thousandsGroups(parts)) return parts.join("");
  if (parts.length === 2 && thousandsGroups(parts) && numberStyle() === "intl") return parts.join("");
  return text;
}

/** English keeps formatDay. Other builds use DD/MM/YYYY. */
export function presentDay(iso: string, nowYear?: number): string {
  if (activeLocale().dateStyle === "legacy") return nowYear == null ? formatDay(iso) : formatDay(iso, nowYear);
  const dateOnly = iso.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateOnly)) return nowYear == null ? formatDay(iso) : formatDay(iso, nowYear);
  const [y, m, d] = dateOnly.split("-");
  return `${d}/${m}/${y}`;
}

/** Stored MM-DD shown as DD-MM when dateStyle is dmy; otherwise unchanged. */
export function displayMonthDay(stored: string): string {
  if (activeLocale().dateStyle === "dmy" && /^\d{2}-\d{2}$/.test(stored)) {
    const [m, d] = stored.split("-");
    return `${d}-${m}`;
  }
  return stored;
}

/** Display text (DD-MM or MM-DD) parsed to stored MM-DD. Null if not NN-NN. */
export function parseMonthDay(display: string): string | null {
  if (!/^\d{2}-\d{2}$/.test(display)) return null;
  if (activeLocale().dateStyle !== "dmy") return display;
  const [d, m] = display.split("-");
  return `${m}-${d}`;
}
