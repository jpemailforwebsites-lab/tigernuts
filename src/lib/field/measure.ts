import { metricActive } from "../../i18n/runtime.ts";

/** 1 lb/ac ≈ 1.12085116 kg/ha. */
export const LB_PER_AC_TO_KG_PER_HA = 1.12085116;

export function lbPerAcToKgPerHa(lb: number): number {
  return lb * LB_PER_AC_TO_KG_PER_HA;
}

export function kgPerHaToLbPerAc(kg: number): number {
  return kg / LB_PER_AC_TO_KG_PER_HA;
}

/** lb N per short ton → kg N per t. Factor is 1/2. */
export const LB_PER_TON_TO_KG_PER_T = 0.5;

export function lbPerTonToKgPerT(lb: number): number {
  return lb * LB_PER_TON_TO_KG_PER_T;
}

export function kgPerTToLbPerTon(kg: number): number {
  return kg / LB_PER_TON_TO_KG_PER_T;
}

export function fToC(f: number): number {
  return ((f - 32) * 5) / 9;
}

export function cToF(c: number): number {
  return (c * 9) / 5 + 32;
}

export function parseLocaleNumber(raw: string): number | null {
  const text = raw.trim().replace(",", ".");
  if (!text) return null;
  const n = Number(text);
  return Number.isFinite(n) ? n : null;
}

export function displayFixedRate(lb: number): string {
  if (!metricActive()) return String(lb);
  if (lb === 2) return "2,2";
  if (lb === 2.8) return "1,4";
  if (lb === 18) return "20";
  if (lb === 35) return "39";
  return String(Math.round(lbPerAcToKgPerHa(lb)));
}

export function displayFixedTemp(f: number): string {
  if (!metricActive()) return String(f);
  if (f === 50) return "10";
  if (f === 86) return "30";
  return String(Math.round(fToC(f)));
}

export function displayFixedIn(inches: number): string {
  if (!metricActive()) return String(inches);
  if (inches === 0.05) return "1,3";
  if (inches === 0.01) return "0,25";
  return String(inches);
}

export function miToKm(mi: number): number {
  return mi * 1.609344;
}

export function kmToMi(km: number): number {
  return km / 1.609344;
}
