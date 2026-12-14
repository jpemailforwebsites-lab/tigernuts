import { formatDecimal, formatFlex, parseLocaleNumber } from "./format.ts";
import { unitSystem } from "./runtime.ts";

/** International avoirdupois pound. Same constant as grape-metrics. */
export const KG_PER_LB = 0.45359237;
export const HA_PER_ACRE = 0.40468564224;
export const M_PER_FT = 0.3048;
export const L_PER_GAL = 3.785411784;
export const MM_PER_IN = 25.4;
export const LB_PER_SHORT_TON = 2000;
export const KG_PER_SHORT_TON = LB_PER_SHORT_TON * KG_PER_LB;
export const TONNE_PER_SHORT_TON = KG_PER_SHORT_TON / 1000;

/** Multiply a canonical US rate to get the metric display rate. Divide to store. */
export const LB_PER_AC_TO_KG_PER_HA = KG_PER_LB / HA_PER_ACRE;
export const T_PER_AC_TO_T_PER_HA = TONNE_PER_SHORT_TON / HA_PER_ACRE;
export const GAL_PER_AC_TO_L_PER_HA = L_PER_GAL / HA_PER_ACRE;
export const GAL_PER_AC_TO_M3_PER_HA = GAL_PER_AC_TO_L_PER_HA / 1000;
export const OZ_PER_AC_TO_KG_PER_HA = (KG_PER_LB / 16) / HA_PER_ACRE;
export const G_PER_AC_TO_KG_PER_HA = (1 / 1000) / HA_PER_ACRE;
/** lb per short ton -> kg per metric tonne. Exactly 1/2 when the ton constants match. */
export const LB_PER_TON_TO_KG_PER_T = KG_PER_LB / TONNE_PER_SHORT_TON;

export function lbPerAcToKgPerHa(lbPerAc: number): number {
  return lbPerAc * LB_PER_AC_TO_KG_PER_HA;
}
export function kgPerHaToLbPerAc(kgPerHa: number): number {
  return kgPerHa / LB_PER_AC_TO_KG_PER_HA;
}
export function shortTonPerAcToTonnePerHa(tAc: number): number {
  return tAc * T_PER_AC_TO_T_PER_HA;
}
export function tonnePerHaToShortTonPerAc(tHa: number): number {
  return tHa / T_PER_AC_TO_T_PER_HA;
}
export function ftToM(ft: number): number {
  return ft * M_PER_FT;
}
export function mToFt(m: number): number {
  return m / M_PER_FT;
}
export function galToL(gal: number): number {
  return gal * L_PER_GAL;
}
export function lToGal(liters: number): number {
  return liters / L_PER_GAL;
}
export function galPerAcToLPerHa(galPerAc: number): number {
  return galPerAc * GAL_PER_AC_TO_L_PER_HA;
}
export function lPerHaToGalPerAc(lPerHa: number): number {
  return lPerHa / GAL_PER_AC_TO_L_PER_HA;
}
export function galPerAcToM3PerHa(galPerAc: number): number {
  return galPerAc * GAL_PER_AC_TO_M3_PER_HA;
}
export function m3PerHaToGalPerAc(m3: number): number {
  return m3 / GAL_PER_AC_TO_M3_PER_HA;
}
export function inToMm(inches: number): number {
  return inches * MM_PER_IN;
}
export function mmToIn(mm: number): number {
  return mm / MM_PER_IN;
}
export const KM_PER_MILE = 1.609344;
export function mphToKmh(mph: number): number {
  return mph * KM_PER_MILE;
}
export function kmhToMph(kmh: number): number {
  return kmh / KM_PER_MILE;
}
export function fToC(f: number): number {
  return ((f - 32) * 5) / 9;
}
export function lbPerGalToKgPerL(lbPerGal: number): number {
  return lbPerGal * (KG_PER_LB / L_PER_GAL);
}
export function kgPerLToLbPerGal(kgPerL: number): number {
  return kgPerL / (KG_PER_LB / L_PER_GAL);
}

export function metricActive(): boolean {
  return unitSystem() === "metric";
}

/** English text unchanged. Metric rewrites unit tokens and the numbers on them. */
export function presentAgronomicText(text: string): string {
  if (!metricActive() || !text) return text;
  return rewriteUnits(text);
}

function num(text: string): string {
  const n = Number(text.replace(/,/g, ""));
  if (!Number.isFinite(n)) return text;
  return formatFlex(n, Math.abs(n) >= 100 ? 1 : 2);
}

function rewriteUnits(text: string): string {
  let out = text;
  out = out.replace(/(-?\d[\d,]*(?:\.\d+)?)\s*lb\/ac/gi, (_, raw: string) => `${num(String(lbPerAcToKgPerHa(Number(raw.replace(/,/g, "")))))} kg/ha`);
  out = out.replace(/(-?\d[\d,]*(?:\.\d+)?)\s*oz\/ac/gi, (_, raw: string) => `${num(String(Number(raw.replace(/,/g, "")) * OZ_PER_AC_TO_KG_PER_HA))} kg/ha`);
  out = out.replace(/(-?\d[\d,]*(?:\.\d+)?)\s*g\/ac/gi, (_, raw: string) => `${num(String(Number(raw.replace(/,/g, "")) * G_PER_AC_TO_KG_PER_HA))} kg/ha`);
  out = out.replace(/(-?\d[\d,]*(?:\.\d+)?)\s*t\/ac/gi, (_, raw: string) => `${num(String(shortTonPerAcToTonnePerHa(Number(raw.replace(/,/g, "")))))} t/ha`);
  out = out.replace(/(-?\d[\d,]*(?:\.\d+)?)\s*lb(?:\s+[A-Za-z0-9]+)?\s+per ton/gi, (full: string, raw: string) => {
    const kg = Number(raw.replace(/,/g, "")) * LB_PER_TON_TO_KG_PER_T;
    return full.replace(raw, num(String(kg))).replace(/lb/i, "kg").replace(/per ton/i, "per t");
  });
  out = out.replace(/(-?\d[\d,]*(?:\.\d+)?)\s*gal\/ac/gi, (_, raw: string) => `${num(String(galPerAcToLPerHa(Number(raw.replace(/,/g, "")))))} L/ha`);
  out = out.replace(/(-?\d[\d,]*(?:\.\d+)?)\s*gal\/vine/gi, (_, raw: string) => `${num(String(galToL(Number(raw.replace(/,/g, "")))))} L/vine`);
  out = out.replace(/(-?\d[\d,]*(?:\.\d+)?)\s*gal\/hr/gi, (_, raw: string) => `${num(String(galToL(Number(raw.replace(/,/g, "")))))} L/h`);
  out = out.replace(/(-?\d[\d,]*(?:\.\d+)?)\s*ft\b/gi, (_, raw: string) => `${num(String(ftToM(Number(raw.replace(/,/g, "")))))} m`);
  out = out.replace(/(-?\d[\d,]*(?:\.\d+)?)\s*in\b/gi, (_, raw: string) => `${num(String(inToMm(Number(raw.replace(/,/g, "")))))} mm`);
  out = out.replace(/(-?\d[\d,]*(?:\.\d+)?)\s*oz on (-?\d[\d,]*(?:\.\d+)?) ac\b/gi, (_, amt: string, ac: string) => {
    const kg = Number(amt.replace(/,/g, "")) * (KG_PER_LB / 16);
    const ha = Number(ac.replace(/,/g, "")) * HA_PER_ACRE;
    return `${num(String(kg))} kg on ${formatDecimal(ha, 2)} ha`;
  });
  out = out.replace(/(-?\d[\d,]*(?:\.\d+)?)\s*lb on (-?\d[\d,]*(?:\.\d+)?) ac\b/gi, (_, amt: string, ac: string) => {
    const kg = Number(amt.replace(/,/g, "")) * KG_PER_LB;
    const ha = Number(ac.replace(/,/g, "")) * HA_PER_ACRE;
    return `${num(String(kg))} kg on ${formatDecimal(ha, 2)} ha`;
  });
  out = out.replace(/(-?\d[\d,]*(?:\.\d+)?)\s*ac\b/gi, (_, raw: string) => `${formatDecimal(Number(raw.replace(/,/g, "")) * HA_PER_ACRE, 2)} ha`);
  out = out.replace(/(-?\d[\d,]*(?:\.\d+)?)\s*°?\s*F\b/g, (_, raw: string) => `${num(String(fToC(Number(raw.replace(/,/g, "")))))} °C`);
  out = out.replace(/\blb\/ac\b/g, "kg/ha");
  out = out.replace(/\boz\/ac\b/g, "kg/ha");
  out = out.replace(/\bg\/ac\b/g, "kg/ha");
  out = out.replace(/\bt\/ac\b/g, "t/ha");
  out = out.replace(/\bgal\/ac\b/g, "L/ha");
  out = out.replace(/\bgal\/vine\b/g, "L/vine");
  out = out.replace(/\bgal\/hr\b/g, "L/h");
  out = out.replace(/\blb\/gal\b/g, "kg/L");
  return out;
}

export function formatMetersFromFt(ft: number): string {
  return formatFlex(ftToM(ft), 2);
}

export function formatHaFromAcres(acres: number): string {
  return formatDecimal(acres * HA_PER_ACRE, 2);
}

export function formatTonnesPerHa(shortTonsPerAc: number): string {
  return formatFlex(shortTonPerAcToTonnePerHa(shortTonsPerAc), 2);
}

/** Re-saving the value on screen keeps the stored feet. A new entry converts meters to feet. */
export function spacingFtFromMeters(text: string, storedFt: number): { ok: true; ft: number } | { ok: false } {
  if (text.trim() === formatMetersFromFt(storedFt)) return { ok: true, ft: storedFt };
  const meters = parseLocaleNumber(text);
  if (meters == null) return { ok: false };
  const ft = Math.round((mToFt(meters) + Number.EPSILON) * 10) / 10;
  if (ft < 1 || ft > 30) return { ok: false };
  return { ok: true, ft };
}

export function acresFromHaText(text: string, storedAcres: number | null): number | null {
  if (storedAcres != null && text.trim() === formatHaFromAcres(storedAcres)) return storedAcres;
  const ha = parseLocaleNumber(text);
  if (ha == null) return null;
  return ha / HA_PER_ACRE;
}

export function feetFromMetersText(text: string, storedFt: number | null): number | null {
  if (storedFt != null && text.trim() === formatMetersFromFt(storedFt)) return storedFt;
  const meters = parseLocaleNumber(text);
  if (meters == null) return null;
  return mToFt(meters);
}

export function tonsPerAcFromHaText(text: string, storedTonsPerAc: number | null): number | null {
  if (storedTonsPerAc != null && text.trim() === formatTonnesPerHa(storedTonsPerAc)) return storedTonsPerAc;
  const tHa = parseLocaleNumber(text);
  if (tHa == null || tHa < 0) return null;
  return tonnePerHaToShortTonPerAc(tHa);
}

export function lbPerAcFromKgHaText(text: string, storedLbPerAc: number | null): number | null {
  if (storedLbPerAc != null && text.trim() === formatFlex(lbPerAcToKgPerHa(storedLbPerAc), 2)) return storedLbPerAc;
  const kg = parseLocaleNumber(text);
  if (kg == null || kg < 0) return null;
  return kgPerHaToLbPerAc(kg);
}
