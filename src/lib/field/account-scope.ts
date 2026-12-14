import { DEVICE_KEY_LIST } from "./device-records.ts";
import { PHONE_JOURNAL_KEY } from "../sync/phone-keep.ts";

/** Farm copies that must not leak across accounts. The live UI still uses the base key. */
export const FARM_CACHE_KEYS = [
  PHONE_JOURNAL_KEY,
  "fv.activePick",
  "fieldview.sends.v1",
  "fieldview.stock.ledger.v1",
  "fieldview.stock.lots.v1",
  "fv.budgetStage.v1",
  "fieldview.nutrient.v1",
  "fv.home.card.v1",
  "fv.warn.snooze",
  "fv.plan.side",
  ...DEVICE_KEY_LIST,
];

export function scopedStorageKey(base: string, accountId: string): string {
  return `${base}::${accountId}`;
}

export function readPhoneAccount(): string | null {
  if (typeof localStorage === "undefined") return null;
  try {
    const raw = JSON.parse(localStorage.getItem("fv.lastUser") || "null") as { id?: unknown } | null;
    return raw && typeof raw.id === "string" && raw.id ? raw.id : null;
  } catch {
    return null;
  }
}

/** Move the live farm keys into this account's slot. Does not delete the live keys. */
export function stashFarmCache(accountId: string): void {
  if (typeof localStorage === "undefined" || !accountId) return;
  try {
    for (const base of FARM_CACHE_KEYS) {
      const value = localStorage.getItem(base);
      const slot = scopedStorageKey(base, accountId);
      if (value == null) localStorage.removeItem(slot);
      else localStorage.setItem(slot, value);
    }
  } catch {
    /* private mode */
  }
}

/** Put this account's slot back into the live keys. An empty slot clears the live key. */
export function restoreFarmCache(accountId: string): void {
  if (typeof localStorage === "undefined" || !accountId) return;
  try {
    for (const base of FARM_CACHE_KEYS) {
      const value = localStorage.getItem(scopedStorageKey(base, accountId));
      if (value == null) localStorage.removeItem(base);
      else localStorage.setItem(base, value);
    }
  } catch {
    /* private mode */
  }
}

/** Drop the live farm keys so a signed-out screen cannot show them. Scoped slots stay. */
export function blankLiveFarmCache(): void {
  if (typeof localStorage === "undefined") return;
  try {
    for (const base of FARM_CACHE_KEYS) localStorage.removeItem(base);
  } catch {
    /* private mode */
  }
}
