import { t, type MessageKey } from "./runtime.ts";

/** Blank for an index outside 0–11 so date formatters can keep their old fallback. */
export function shortMonth(index: number): string {
  if (!Number.isInteger(index) || index < 0 || index > 11) return "";
  return t(`month.short.${index}` as MessageKey);
}

export function fullMonth(index: number): string {
  if (!Number.isInteger(index) || index < 0 || index > 11) return "";
  return t(`month.full.${index}` as MessageKey);
}
