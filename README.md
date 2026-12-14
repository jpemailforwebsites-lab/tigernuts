# FieldView

FieldView is the field book. English and Spanish are **two apps**, built from this repo and deployed separately. They share one data format. A Spanish device shows metric units and Spanish copy. An English device stays on US units and the English copy. Nothing in the farm record stores the language.

## Locale

Set `VITE_APP_LOCALE` when you build. The default is `en`.

| App | Build | Units | Numbers | Dates |
| --- | --- | --- | --- | --- |
| English | `npm run build` | acres, lb, ft, gal, inches, °F | 1,234.5 | Nov 16 |
| Spanish | `VITE_APP_LOCALE=es npm run build` | ha, kg/ha, t/ha, L/ha, m³/ha, mm, meters, kg/L, °C | 1.234,5 | 16/11/2026 |

Week strips follow the locale. English keeps Sunday first (`Su Mo Tu We Th Fr Sa`, and `Sun`–`Sat` where that screen already used three letters). Spanish starts Monday with `Lu Ma Mi Ju Vi Sá Do`. Portuguese, when added, starts Sunday with `Dom Seg Ter Qua Qui Sex Sáb`. The start day is `firstDayOfWeek` on the locale. The labels are catalog keys `week.short.0`–`6` and `week.abbr.0`–`6` (Sunday is 0, the same numbering schedules already store).

`npm run dev` follows the same variable. Leave it unset for the English app.

Deploy each build to its own host. On the Spanish project, set `VITE_APP_LOCALE` to `es` in the host's environment. Do not set it on the English project. Do not add a language switch in the app.

Strings that are still empty in `src/i18n/es.ts` show the English text. A development build prints the missing keys in the console. Production does not.

## Adding Portuguese

1. Add `src/i18n/pt-BR.ts` with the same keys as `src/i18n/en.ts` (empty values fall back to English).
2. Add one object to `LOCALES` in `src/i18n/locales.ts`: `id: "pt-BR"`, `intl: "pt-BR"`, `unitSystem: "metric"`, `numberStyle: "intl"`, `dateStyle: "dmy"`, and `catalog` pointing at that file.

Portuguese then uses the same metric units, `1.234,5` numbers, and `DD/MM/YYYY` dates. Plurals go through `Intl.PluralRules`, including Portuguese `one`, `other`, and `many`. Build with `VITE_APP_LOCALE=pt-BR`.

Regenerate the translator sheet after catalog changes:

```bash
node --experimental-strip-types scripts/extract-i18n.mjs
```

`i18n/strings-en.csv` columns are `key`, `english`, `context`, then one column per translation locale (`spanish` today). A Portuguese locale adds a `portuguese` column. The sheet is grouped by screen: Home, Field, Stock, Apply, Plan, Data, Weather, Settings, Sign-in, shared.

## What stays in English units in the file

Rates, spacing, yield, weather, and stock amounts are stored in the existing US units (acres, pounds, feet, gallons, inches, °F). The Spanish app converts when it draws a number and when it reads a typed number. Saving the value already on screen does not round-trip through the rounded display.
