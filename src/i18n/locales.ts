import { es } from "./es.ts";
import type { MessageKey } from "./en.ts";

export type UnitSystem = "us" | "metric";
export type NumberStyle = "legacy" | "intl";
export type DateStyle = "legacy" | "dmy";
export type SeasonHemisphere = "north" | "south";

export type LocaleDefinition = {
  /** Build id, also the VITE_APP_LOCALE value. */
  id: string;
  /** BCP 47 tag for Intl plural, number, and date rules. */
  intl: string;
  /** Name shown if a build ever lists languages. Not a runtime picker. */
  nativeLabel: string;
  /** CSV column for this locale. English is the source column, not this. */
  sheetColumn: string;
  unitSystem: UnitSystem;
  numberStyle: NumberStyle;
  dateStyle: DateStyle;
  /**
   * JS weekday the week strip starts on: 0 Sunday, 1 Monday.
   * en is Sunday. es is Monday. pt-BR will be Sunday.
   */
  firstDayOfWeek: 0 | 1;
  /** "zip" for 5-digit US ZIP; "comuna" for free-text Chilean comuna. */
  placeKind: "zip" | "comuna";
  /** CSV separator for labor exports and templates. en ",", es ";". */
  csvSeparator: "," | ";";
  /** Prefer short sync pill labels (es: "Al día", "Sin señal"). */
  shortSyncPills: boolean;
  /** null for the source locale. */
  catalog: Partial<Record<MessageKey, string>> | null;
  /**
   * Northern or southern growing season. Gates season windows, budbreak months, and defaults.
   * en north, es south. pt-BR will be south.
   */
  seasonHemisphere: SeasonHemisphere;
  /**
   * US product catalog, EPA registration labels, and gauge labels in ga.
   * False for Chile es (SAG, mm wire). Gate on this field, never on "es".
   */
  usServices: boolean;
};

/**
 * Registered builds. A new language is a catalog file plus one object here.
 * pt-BR will be metric, intl numbers (1.234,5), and DMY dates, same as es.
 */
export const LOCALES = [
  {
    id: "en",
    intl: "en-US",
    nativeLabel: "English",
    sheetColumn: "english",
    unitSystem: "us",
    numberStyle: "legacy",
    dateStyle: "legacy",
    firstDayOfWeek: 0,
    placeKind: "zip",
    csvSeparator: ",",
    shortSyncPills: false,
    catalog: null,
    seasonHemisphere: "north",
    usServices: true,
  },
  {
    id: "es",
    intl: "es-CL",
    nativeLabel: "Español",
    sheetColumn: "spanish",
    unitSystem: "metric",
    numberStyle: "intl",
    dateStyle: "dmy",
    firstDayOfWeek: 1,
    placeKind: "comuna",
    csvSeparator: ";",
    shortSyncPills: true,
    catalog: es,
    seasonHemisphere: "south",
    usServices: false,
  },
] as const satisfies readonly LocaleDefinition[];

export type LocaleId = (typeof LOCALES)[number]["id"];

export function localeById(id: string): LocaleDefinition | undefined {
  return LOCALES.find((locale) => locale.id === id);
}
