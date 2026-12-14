import { en, type MessageKey } from "./en.ts";
import { LOCALES, localeById, type LocaleDefinition, type NumberStyle, type UnitSystem } from "./locales.ts";

export type { MessageKey };

type Vars = Record<string, string | number>;

let testLocale: string | null = null;
const warned = { done: false };
const missingLiterals = new Set<string>();

/** Tests only. Production locale comes from VITE_APP_LOCALE at build time. */
export function setLocaleForTests(id: string | null): void {
  testLocale = id;
  warned.done = false;
}

function configuredRaw(): string | undefined {
  const vite = import.meta.env && import.meta.env.VITE_APP_LOCALE;
  if (typeof vite === "string" && vite.trim()) return vite.trim();
  if (typeof process !== "undefined" && typeof process.env?.VITE_APP_LOCALE === "string" && process.env.VITE_APP_LOCALE.trim()) {
    return process.env.VITE_APP_LOCALE.trim();
  }
  return undefined;
}

export function configuredLocaleId(): string {
  if (testLocale) return localeById(testLocale)?.id ?? "en";
  const raw = configuredRaw();
  if (!raw) return "en";
  if (localeById(raw)) return raw;
  return "en";
}

export function activeLocale(): LocaleDefinition {
  return localeById(configuredLocaleId()) ?? LOCALES[0];
}

export function unitSystem(): UnitSystem {
  return activeLocale().unitSystem;
}

export function metricActive(): boolean {
  return unitSystem() === "metric";
}

export function numberStyle(): NumberStyle {
  return activeLocale().numberStyle;
}

export function localeHtml(): string {
  return activeLocale().id === "en" ? "en" : activeLocale().id;
}

const byValue = new Map<string, MessageKey>();
for (const key of Object.keys(en) as MessageKey[]) {
  const value = en[key];
  if (!byValue.has(value)) byValue.set(value, key);
}

function interpolate(template: string, vars?: Vars): string {
  if (!vars) return template;
  return template.replace(/\{(\w+)\}/g, (_, name: string) => (vars[name] == null ? "" : String(vars[name])));
}

function catalogValue(key: string): string | undefined {
  const locale = activeLocale();
  if (!locale.catalog) return undefined;
  const value = locale.catalog[key as MessageKey];
  if (typeof value === "string" && value.length > 0) return value;
  return undefined;
}

export function t(key: MessageKey, vars?: Vars): string {
  let chosen: string = key;
  if (vars && typeof vars.count === "number") {
    const rule = pluralCategory(vars.count);
    const pluralKey = `${key}.${rule}`;
    if (pluralKey in en) {
      chosen = pluralKey;
    } else if (rule === "many" && `${key}.other` in en) {
      chosen = `${key}.other`;
    }
  }
  const localized = catalogValue(chosen) ?? (chosen !== key ? catalogValue(key) : undefined);
  const template = localized ?? (en[chosen as MessageKey] ?? en[key]);
  return interpolate(template, vars);
}

/** Look up a catalog entry by its English source. Unknown text stays English. */
export function tx(english: string, vars?: Vars): string {
  const key = byValue.get(english);
  if (!key) {
    missingLiterals.add(english);
    return interpolate(english, vars);
  }
  return t(key, vars);
}

export function pluralCategory(count: number, intl = activeLocale().intl): Intl.LDMLPluralRule {
  return new Intl.PluralRules(intl).select(count);
}

/**
 * Pick the CLDR form, then translate that English string.
 * `many` matters for Portuguese; it falls back to `other` when omitted.
 */
export function plural(
  count: number,
  forms: Partial<Record<Intl.LDMLPluralRule, string>> & { other: string },
  vars?: Vars,
): string {
  const rule = pluralCategory(count);
  const english = forms[rule] ?? forms.other;
  return tx(english, { ...vars, count });
}

export function missingTranslationKeys(): MessageKey[] {
  const locale = activeLocale();
  if (!locale.catalog) return [];
  return (Object.keys(en) as MessageKey[]).filter((key) => {
    const value = locale.catalog?.[key];
    return typeof value !== "string" || value.length === 0;
  });
}

/** Dev-only list of catalog keys the active build has not translated yet. */
export function warnMissingKeys(): string[] {
  const missing = missingTranslationKeys();
  const dev = import.meta.env && import.meta.env.DEV;
  if (dev && missing.length && !warned.done) {
    warned.done = true;
    console.warn(`[i18n] ${activeLocale().id} is missing ${missing.length} keys:\n${missing.join("\n")}`);
  }
  return missing;
}

export function unknownLiterals(): string[] {
  return [...missingLiterals];
}
