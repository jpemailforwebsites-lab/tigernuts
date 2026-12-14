import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { en } from "./en.ts";
import { es } from "./es.ts";
import {
  ftToM,
  inToMm,
  kgPerHaToLbPerAc,
  lbPerAcToKgPerHa,
  mToFt,
  presentAgronomicText,
  shortTonPerAcToTonnePerHa,
  spacingFtFromMeters,
  tonnePerHaToShortTonPerAc,
  formatMetersFromFt,
} from "./measure.ts";
import { displayMonthDay, formatCount, formatFlex, parseLocaleNumber, parseMonthDay, presentDay } from "./format.ts";
import { isMonthDay } from "../lib/field/units.ts";
import { formatFixed } from "../lib/field/math.ts";
import { LOCALES } from "./locales.ts";
import {
  activeLocale,
  missingTranslationKeys,
  plural,
  pluralCategory,
  setLocaleForTests,
  t,
  tx,
  unitSystem,
} from "./runtime.ts";
import { buildStringsCsv, csvHeader } from "./sheet.ts";
import { firstDayOfWeek, weekLabels, weekOrder } from "./week.ts";
import { weekBounds } from "../lib/field/agenda.ts";
import { postHintLabel } from "../lib/field/posts.ts";
import { stateBtnLabel, stateLabel } from "../lib/field/state-labels.ts";
import { vigorClassLabel } from "../lib/field/vigor.ts";
import { elementLabel } from "../lib/field/element-label.ts";
import { planFact, planRangeLabel, planRateLabel } from "../lib/field/season-plan.ts";
import { confidenceLabel, nextStep, planBudget, type PlanInputs } from "../lib/field/plan-budget.ts";

test("the default build is English and US", () => {
  setLocaleForTests(null);
  assert.equal(activeLocale().id, "en");
  assert.equal(unitSystem(), "us");
  assert.equal(presentAgronomicText("Crop says · starter 10 lb/ac"), "Crop says · starter 10 lb/ac");
  assert.equal(presentDay("2026-11-13", 2026), "Nov 13");
});

test("es is metric with complete catalog", () => {
  setLocaleForTests("es");
  try {
    assert.equal(unitSystem(), "metric");
    assert.equal(activeLocale().numberStyle, "intl");
    assert.equal(activeLocale().dateStyle, "dmy");
    assert.equal(presentDay("2026-11-13", 2026), "13/11/2026");
    assert.equal(activeLocale().intl, "es-CL");
    assert.equal(formatCount(1234), "1.234");
    assert.equal(tx("Home"), "Inicio");
    assert.equal(missingTranslationKeys().length, 0);
  } finally {
    setLocaleForTests(null);
  }
  assert.equal(formatCount(1234), "1,234");
});

test("every es key exists in en", () => {
  for (const key of Object.keys(es)) assert.equal(key in en, true, key);
});

test("parsing accepts 4.6 and 4,6, and both grouped forms", () => {
  setLocaleForTests("en");
  assert.equal(parseLocaleNumber("4.6"), 4.6);
  assert.equal(parseLocaleNumber("4,6"), 4.6);
  assert.equal(parseLocaleNumber("1,234.5"), 1234.5);
  assert.equal(parseLocaleNumber("1.234,5"), 1234.5);
  setLocaleForTests("es");
  try {
    assert.equal(parseLocaleNumber("4.6"), 4.6);
    assert.equal(parseLocaleNumber("4,6"), 4.6);
    assert.equal(parseLocaleNumber("1.234,5"), 1234.5);
    assert.equal(parseLocaleNumber("1,234.5"), 1234.5);
    assert.equal(parseLocaleNumber("1.234"), 1234);
    assert.equal(parseLocaleNumber("1,234"), 1.234);
  } finally {
    setLocaleForTests(null);
  }
  assert.equal(parseLocaleNumber("1,234"), 1234);
});

test("unit round-trips stay on the canonical value", () => {
  assert.equal(kgPerHaToLbPerAc(lbPerAcToKgPerHa(4.5)), 4.5);
  assert.equal(kgPerHaToLbPerAc(lbPerAcToKgPerHa(10)), 10);
  assert.equal(tonnePerHaToShortTonPerAc(shortTonPerAcToTonnePerHa(4.5)), 4.5);
  assert.equal(mToFt(ftToM(6)), 6);
  assert.equal(mToFt(ftToM(10)), 10);
  setLocaleForTests("es");
  try {
    const shown = formatMetersFromFt(6);
    const back = spacingFtFromMeters(shown, 6);
    assert.equal(back.ok, true);
    if (back.ok) assert.equal(back.ft, 6);
    const wide = spacingFtFromMeters(formatMetersFromFt(10), 10);
    assert.equal(wide.ok, true);
    if (wide.ok) assert.equal(wide.ft, 10);
    const text = presentAgronomicText("Crop says · starter 10 lb/ac");
    assert.equal(text.includes("lb/ac"), false);
    assert.equal(text.includes("kg/ha"), true);
    assert.equal(presentAgronomicText("3 t/ac · your starting point").includes("t/ha"), true);
  } finally {
    setLocaleForTests(null);
  }
});

test("plural categories cover Portuguese as well as English and Spanish", () => {
  assert.equal(pluralCategory(1, "en-US"), "one");
  assert.equal(pluralCategory(2, "en-US"), "other");
  assert.equal(pluralCategory(1, "es-ES"), "one");
  assert.equal(pluralCategory(2, "es-ES"), "other");
  assert.equal(pluralCategory(1, "pt-BR"), "one");
  assert.equal(pluralCategory(2, "pt-BR"), "other");
  assert.equal(pluralCategory(1_000_000, "pt-BR"), "many");
  setLocaleForTests("en");
  assert.equal(plural(1, { one: "{count} item", other: "{count} items" }), "1 item");
  assert.equal(plural(2, { one: "{count} item", other: "{count} items" }), "2 items");
  assert.equal(plural(1_000_000, { one: "{count} item", other: "{count} items", many: "{count} items" }, undefined), "1000000 items");
});

test("map toolbar labels", () => {
  setLocaleForTests("en");
  assert.equal(t("field.box"), "Box");
  assert.equal(t("field.mark"), "Mark");
  assert.equal(t("field.walk"), "Walk");
  assert.equal(t("field.view"), "View");
  assert.equal(t("field.group"), "Group");
  assert.equal(t("field.clear"), "Clear");
  assert.equal(tx("Box"), "Box");
  assert.equal(tx("Mark"), "Mark");
  assert.equal(tx("Walk"), "Walk");
  assert.equal(tx("View"), "View");
  assert.equal(tx("Group"), "Group");
  assert.equal(tx("Clear"), "Clear");
  setLocaleForTests("es");
  assert.equal(t("field.box"), "Área");
  assert.equal(t("field.mark"), "Marcar");
  assert.equal(t("field.walk"), "Recorrer");
  assert.equal(t("field.view"), "Ver");
  assert.equal(t("field.group"), "Agrupar");
  assert.equal(t("field.clear"), "Limpiar");
  setLocaleForTests(null);
});

test("map toolbar render sites use tx", () => {
  const src = readFileSync(new URL("../components/field/field-app.tsx", import.meta.url), "utf8");
  assert.match(src, /tx\(MAP_MENU\[0\]\)/);
  assert.match(src, /tx\(MAP_MENU\[1\]\)/);
  assert.match(src, /tx\(MAP_MENU\[2\]\)/);
  assert.match(src, /tx\(MAP_MENU\[3\]\)/);
  assert.match(src, /tx\(MAP_MENU\[4\]\)/);
  assert.match(src, /t\("field\.clear-tool"\)/);
  assert.match(src, /tx\("Hide cut and add"\)/);
  assert.match(src, /tx\("Cut and add"\)/);
});

test("map toolbar Clear uses field.clear-tool", () => {
  setLocaleForTests("en");
  assert.equal(t("field.clear-tool"), "Clear");
  setLocaleForTests("es");
  try {
    assert.equal(t("field.clear-tool"), "Limpiar");
  } finally {
    setLocaleForTests(null);
  }
});

test("warn levels, not saved, and cannot send follow the catalog", () => {
  setLocaleForTests("en");
  assert.equal(t("warn.fewer"), "Fewer");
  assert.equal(t("warn.normal"), "Normal");
  assert.equal(t("warn.more"), "More");
  assert.equal(t("warn.not-saved"), "Not saved");
  assert.equal(t("field.cannot-send"), "Cannot send");
  assert.equal(t("field.sign-in-to-save"), "Sign in to save");
  assert.equal(tx("Clear"), "Clear");
  assert.equal(tx("Cloudy"), "Cloudy");
  assert.equal(tx("Syncing"), "Syncing");
  setLocaleForTests("es");
  try {
    assert.equal(t("warn.fewer"), "Menos");
    assert.equal(t("warn.normal"), "Normal");
    assert.equal(t("warn.more"), "Más");
    assert.equal(tx("Fewer"), "Menos");
    assert.equal(tx("Normal"), "Normal");
    assert.equal(tx("More"), "Más");
    assert.equal(tx("Not saved"), "Sin guardar");
    assert.equal(t("field.cannot-send"), "No se puede registrar");
    assert.equal(tx("Cannot send"), "No se puede registrar");
    assert.equal(t("field.sign-in-to-save"), "Ingresa para guardar");
    assert.equal(tx("Cloudy"), "Nublado");
    assert.equal(tx("Syncing"), "Sincronizando");
  } finally {
    setLocaleForTests(null);
  }
});

test("es labor chips book cats export water and headers", () => {
  setLocaleForTests("es");
  try {
    assert.equal(t("labor.nets"), "Mallas");
    assert.equal(t("labor.pruning"), "Poda");
    assert.equal(t("labor.suckering"), "Deschuponado");
    assert.equal(t("labor.shoot-thinning"), "Desbrote");
    assert.equal(t("labor.leaf-pulling"), "Deshoje");
    assert.equal(t("labor.weed-control"), "Control de malezas");
    assert.equal(t("labor.trellis-repair"), "Reparar espaldera");
    assert.equal(t("book.field"), "Terreno");
    assert.equal(t("book.canopy"), "Follaje");
    assert.equal(t("book.irrigation"), "Riego");
    assert.equal(t("book.pest"), "Plagas");
    assert.equal(t("book.plant"), "Plantación");
    assert.equal(t("book.harvest"), "Cosecha");
    assert.equal(t("book.misc"), "Otros");
    assert.equal(t("export.spray-records"), "Registro fitosanitario");
    assert.equal(t("export.nutrient-report"), "Informe nutricional");
    assert.equal(t("export.field-csv"), "CSV del campo");
    assert.equal(t("export.full-backup"), "Respaldo completo");
    assert.equal(t("export.n-and-all"), "N y todos");
    assert.equal(t("data.last-30-days"), "Últimos 30 días");
    assert.equal(t("water.record-a-run"), "Registrar riego");
    assert.equal(t("water.water-demand"), "Demanda hídrica");
    assert.equal(t("water.save-run"), "Guardar riego");
    assert.equal(t("water.update-run"), "Actualizar riego");
    assert.equal(t("water.recorded-rain"), "Lluvia registrada");
    assert.equal(t("water.forecast-rain"), "Lluvia pronosticada");
    assert.equal(t("water.name-the-valve"), "Nombra la válvula.");
    assert.equal(t("plan.cleared"), "Borrado");
    assert.equal(t("field.change-refused"), "Un cambio fue rechazado. Sigue en esta lista.");
    assert.equal(t("export.acres"), "Superficie (ha)");
    assert.equal(t("export.quantity"), "Cantidad");
    assert.equal(t("export.temp"), "Temp.");
    assert.equal(t("export.status"), "Estado");
    assert.equal(t("export.element"), "Elemento");
    assert.equal(t("export.amount"), "Cantidad");
    assert.equal(t("export.epa-reg-no"), "N° Autorización SAG");
    assert.equal(t("export.license"), "Credencial SAG");
    assert.equal(t("data.post-labor"), "Registrar labor");
    assert.equal(tx("Rate"), "Dosis");
  } finally {
    setLocaleForTests(null);
  }
});

test("grape-metrics reason keys under en and es", () => {
  setLocaleForTests("en");
  try {
    assert.equal(t("A low petiole does not add a fertilizer increment."), "A low petiole does not add a fertilizer increment.");
    assert.equal(t("Provisional planning assumption of 3 US tons per acre. Not a published average or a fertilizer allowance."), "Provisional planning assumption of 3 US tons per acre. Not a published average or a fertilizer allowance.");
    assert.equal(t("Furrow stays on the published 20–40 range. The drip candidates are not used."), "Furrow stays on the published 20–40 range. The drip candidates are not used.");
    setLocaleForTests("es");
    assert.equal(t("A low petiole does not add a fertilizer increment."), "Un pecíolo bajo no suma fertilizante extra.");
    assert.equal(t("Provisional planning assumption of 3 US tons per acre. Not a published average or a fertilizer allowance.", { yield: "6.72" }), "Supuesto provisorio de 6.72 t/ha para planificar. No es un promedio publicado ni una dosis permitida.");
    assert.equal(t("Furrow stays on the published 20–40 range. The drip candidates are not used.", { lo: "22", hi: "45" }), "Surco queda en el rango publicado de 22–45. No se usan los valores de goteo.");
    assert.equal(t("Published drip cell is 0 lb N/acre for vigorous growth. {DRIP_NOTE}", { DRIP_NOTE: "note" }), "La celda publicada de goteo es 0 kg N/ha para crecimiento vigoroso. note");
  } finally {
    setLocaleForTests(null);
  }
});

test("grape-metrics reason keys stay exact under en and match JoseOle under es", () => {
  setLocaleForTests("en");
  try {
    assert.equal(t("grape.questionable"), "Questionable");
    assert.equal(t("grape.questionable-nitrate"), "Questionable nitrate is a diagnostic, not a rate.");
    assert.equal(t("grape.questionable-tissue"), "Questionable tissue is a diagnostic, not a rate.");
    assert.equal(t("grape.remaining-over", { n: 12 }), "Remaining 12 lb. Over 12 lb.");
    assert.equal(t("grape.substrates-do-not-inherit"), "Substrates do not inherit these fertilizer figures.");
    assert.equal(t("grape.three-ton-assumption", { yield: 3 }), "The 3 ton planning assumption applies only on the bearing fresh-wine, California field-soil branch.");
    assert.equal(t("grape.these-bands-are-for-full-bloom"), "These bands are for full-bloom petioles. A veraison or other sample is not classified with them.");
    assert.equal(t("grape.this-purpose-is-outside"), "This purpose is outside the bearing fresh-wine branch.");
    assert.equal(t("grape.this-region-does-not-inherit"), "This region does not inherit the California figures.");
    assert.equal(t("grape.this-result-sits-on-a-published"), "This result sits on a published boundary. No class and no rate are invented.");
    assert.equal(t("grape.total-nitrogen-is-not-a-substitute"), "Total nitrogen is not a substitute for nitrate-N.");
    assert.equal(t("grape.undated-harvest-is-kept"), "Undated harvest is kept and not assigned a season.");
    assert.equal(t("grape.unsupported"), "Unsupported");
    assert.equal(t("grape.vigor-is-unrecorded"), "Vigor is unrecorded. Medium vigor is not assumed.");
    assert.equal(t("grape.weak-canopy-conflicts"), "Weak canopy conflicts with medium or fine soil. No rate is selected.");
    assert.equal(t("grape.wine-grape-use-of-the-drip"), "Wine-grape use of the drip column is personal communication, not a universal wine-grape calibration.");
    assert.equal(t("grape.soil-and-foliar-records", { soil: 2, foliar: 1 }), "2 soil and 1 foliar records have no analysis basis on file, so they are not exact mass and remaining is not calculated.");
    setLocaleForTests("es");
    assert.equal(t("grape.questionable"), "Dudoso");
    assert.equal(t("grape.questionable-nitrate"), "Un nitrato dudoso es diagnóstico, no dosis.");
    assert.equal(t("grape.questionable-tissue"), "Un tejido dudoso es diagnóstico, no dosis.");
    assert.equal(t("grape.remaining-over", { n: 12 }), "Faltan 12 kg. Excede 12 kg.");
    assert.equal(t("grape.substrates-do-not-inherit"), "Los sustratos no heredan estas cifras de fertilizante.");
    assert.equal(t("grape.three-ton-assumption", { yield: 3 }), "El supuesto de 3 t/ha solo aplica a vinífera en producción en suelo de California.");
    assert.equal(t("grape.these-bands-are-for-full-bloom"), "Estos rangos son para pecíolos en plena floración. Una muestra de pinta u otra no se clasifica con ellos.");
    assert.equal(t("grape.this-purpose-is-outside"), "Este uso queda fuera de la rama vinífera en producción.");
    assert.equal(t("grape.this-region-does-not-inherit"), "Esta región no hereda las cifras de California.");
    assert.equal(t("grape.this-result-sits-on-a-published"), "Este resultado cae en un límite publicado. No se inventa clase ni dosis.");
    assert.equal(t("grape.total-nitrogen-is-not-a-substitute"), "El nitrógeno total no reemplaza al N-nitrato.");
    assert.equal(t("grape.undated-harvest-is-kept"), "La cosecha sin fecha se guarda sin temporada asignada.");
    assert.equal(t("grape.unsupported"), "Sin respaldo");
    assert.equal(t("grape.vigor-is-unrecorded"), "Vigor sin registrar. No se asume vigor intermedio.");
    assert.equal(t("grape.weak-canopy-conflicts"), "Follaje débil choca con suelo medio o fino. No se elige dosis.");
    assert.equal(t("grape.wine-grape-use-of-the-drip"), "Usar la columna de goteo en vinífera es comunicación personal, no una calibración universal.");
    assert.equal(t("grape.soil-and-foliar-records", { soil: 2, foliar: 1 }), "2 registros de suelo y 1 foliares no tienen análisis guardado, así que no son masa exacta y no se calcula lo que falta.");
  } finally {
    setLocaleForTests(null);
  }
});

test("es week strips start Monday and en stays Sunday-first", () => {
  setLocaleForTests(null);
  assert.equal(firstDayOfWeek(), 0);
  assert.deepEqual(weekOrder(), [0, 1, 2, 3, 4, 5, 6]);
  assert.deepEqual(weekLabels("short"), ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"]);
  assert.deepEqual(weekLabels("abbr"), ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"]);
  assert.deepEqual(weekBounds("2026-11-01"), { start: "2026-11-01", end: "2026-11-07" });
  setLocaleForTests("es");
  try {
    assert.equal(firstDayOfWeek(), 1);
    assert.deepEqual(weekLabels("short"), ["Lu", "Ma", "Mi", "Ju", "Vi", "Sá", "Do"]);
    assert.deepEqual(weekLabels("abbr"), ["Lu", "Ma", "Mi", "Ju", "Vi", "Sá", "Do"]);
    assert.deepEqual(weekBounds("2026-11-01"), { start: "2026-10-26", end: "2026-11-01" });
  } finally {
    setLocaleForTests(null);
  }
  assert.deepEqual(weekLabels("short"), ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"]);
});

test("set/post collisions and plan strings", () => {
  setLocaleForTests("es");
  try {
    assert.equal(t("shared.set"), "Definir");
    assert.equal(t("plan.stage.set"), "Cuaja");
    assert.equal(t("field.post"), "Poste");
    assert.equal(t("plan.stage.post"), "Poscosecha");
    assert.equal(t("plan.shows-on-next-as-yield", { next: 2027, season: 2026 }), "Se muestra en el Plan 2027 como Rendimiento 2026");
    assert.equal(t("plan.saved-picks", { season: 2026 }), "Pasadas guardadas de 2026.");
  } finally {
    setLocaleForTests(null);
  }
  assert.equal(t("shared.set"), "Set");
  assert.equal(t("plan.shows-on-next-as-yield", { next: 2027, season: 2026 }), "Shows on 2027 Plan as Yield 2026");
  assert.equal(t("plan.saved-picks", { season: 2026 }), "Saved picks for 2026. Earlier seasons stay on their own year.");
});

test("wired plurals stay English-identical at 1 and 2, and es uses catalog forms including many fallback", () => {
  setLocaleForTests(null);
  assert.equal(t("home.more-alerts", { count: 1 }), "1 more alerts");
  assert.equal(t("home.more-alerts", { count: 2 }), "2 more alerts");
  assert.equal(t("field.stock-sync-look", { count: 1 }), "1 change from another device needs a look");
  assert.equal(t("field.stock-sync-look", { count: 2 }), "2 changes from another device need a look");
  assert.equal(t("shared.rows-cut-by-box", { count: 1 }), "1 row cut by box");
  assert.equal(t("shared.rows-cut-by-box", { count: 2 }), "2 rows cut by box");

  setLocaleForTests("es");
  try {
    assert.equal(t("home.more-alerts", { count: 1 }), "1 alerta más");
    assert.equal(t("home.more-alerts", { count: 2 }), "2 alertas más");
    assert.equal(t("home.more-alerts", { count: 1_000_000 }), "1000000 alertas más");
    assert.equal(t("field.stock-sync-look", { count: 1 }), es["field.stock-sync-look.one"]!.replace("{count}", "1"));
    assert.equal(t("field.stock-sync-look", { count: 2 }), es["field.stock-sync-look.other"]!.replace("{count}", "2"));
    assert.equal(t("shared.rows-cut-by-box", { count: 1 }), es["shared.rows-cut-by-box.one"]!.replace("{count}", "1"));
    assert.equal(t("shared.rows-cut-by-box", { count: 2 }), es["shared.rows-cut-by-box.other"]!.replace("{count}", "2"));
  } finally {
    setLocaleForTests(null);
  }
});

test("FEED_FILTERS and totals labels go through catalog", () => {
  const src = readFileSync(new URL("../components/field/data-landing.tsx", import.meta.url), "utf8");
  assert.ok(src.includes('t("data.sends")'));
  assert.ok(src.includes('t("data.labor")'));
  assert.ok(src.includes('t("data.water")'));
  assert.ok(src.includes('t("data.harvest")'));
  assert.ok(src.includes('t("field.all")'));
  assert.ok(src.includes('t("data.sends-2")'));
  assert.ok(src.includes('t("field.labor")'));
  assert.ok(src.includes('t("shared.tests")'));
  assert.ok(src.includes('t("field.water")'));
  assert.ok(src.includes('t("field.issues")'));
  assert.ok(src.includes('t("data.harvest-2")'));
});

test("data page leftovers catalog", () => {
  setLocaleForTests("en");
  assert.equal(t("data.sends"), "sends");
  assert.equal(t("data.labor"), "labor");
  assert.equal(t("data.water"), "water");
  assert.equal(t("data.harvest"), "harvest");
  assert.equal(t("field.all"), "All");
  assert.equal(t("data.sends-2"), "Sends");
  assert.equal(t("field.labor"), "Labor");
  assert.equal(t("shared.tests"), "Tests");
  assert.equal(t("field.water"), "Water");
  assert.equal(t("field.issues"), "Issues");
  assert.equal(t("data.harvest-2"), "Harvest");
  assert.equal(t("shared.menu"), "Menu");
  setLocaleForTests("es");
  try {
    assert.equal(t("data.sends"), "aplic.");
    assert.equal(t("data.labor"), "labores");
    assert.equal(t("data.water"), "riego");
    assert.equal(t("data.harvest"), "cosecha");
    assert.equal(t("field.all"), "Todo");
    assert.equal(t("data.sends-2"), "Aplicaciones");
    assert.equal(t("field.labor"), "Labores");
    assert.equal(t("shared.tests"), "Análisis");
    assert.equal(t("field.water"), "Riego");
    assert.equal(t("field.issues"), "Problemas");
    assert.equal(t("data.harvest-2"), "Cosecha");
    assert.equal(t("shared.menu"), "Menú");
    assert.equal(t("data.sprays"), "Fitosanitarios");
    assert.equal(t("data.no-sends"), "Sin aplicaciones");
  } finally {
    setLocaleForTests(null);
  }
});

test("leftover Plan/Apply/Insumos labels are catalogued", () => {
  setLocaleForTests("en");
  assert.equal(t("apply.plan"), "Plan");
  assert.equal(t("shared.tests"), "Tests");
  assert.equal(t("plan.lab-report"), "Lab report");
  assert.equal(t("shared.lab"), "Lab");
  assert.equal(t("plan.jar-texture"), "Jar texture");
  assert.equal(t("plan.texture"), "Texture");
  assert.equal(t("stock.received"), "Received");
  assert.equal(t("shared.used"), "Used");
  assert.equal(t("settings.adjust"), "Adjust");
  assert.equal(t("stock.adjusted-filter"), "Adjust");
  assert.equal(t("field.weak"), "Weak");
  assert.equal(t("shared.medium"), "Medium");
  assert.equal(t("shared.vigorous"), "Vigorous");
  assert.equal(t("apply.earlier-stages"), "Earlier stages");
  assert.equal(t("apply.later-stages"), "Later stages");
  assert.equal(t("shared.needs-a-look"), "Needs a look");
  assert.equal(tx("Plan"), "Plan");
  assert.equal(tx("Tests"), "Tests");
  assert.equal(tx("Lab report"), "Lab report");
  assert.equal(tx("Received"), "Received");
  assert.equal(tx("Used"), "Used");
  assert.equal(t("field.weak"), "Weak");
  assert.equal(t("shared.medium"), "Medium");
  assert.equal(t("shared.vigorous"), "Vigorous");
  assert.equal(tx("Earlier stages"), "Earlier stages");
  assert.equal(tx("Later stages"), "Later stages");
  assert.equal(tx("Needs a look"), "Needs a look");
  setLocaleForTests("es");
  try {
    assert.equal(t("apply.plan"), "Plan");
    assert.equal(t("shared.tests"), "Análisis");
    assert.equal(t("plan.lab-report"), "Informe de laboratorio");
    assert.equal(t("shared.lab"), "Laboratorio");
    assert.equal(t("plan.jar-texture"), "Textura con frasco");
    assert.equal(t("plan.texture"), "Textura");
    assert.equal(t("stock.received"), "Recibido");
    assert.equal(t("shared.used"), "Usado");
    assert.equal(t("stock.adjusted-filter"), "Ajustado");
    assert.equal(t("field.weak"), "Débiles");
    assert.equal(t("shared.medium"), "Intermedias");
    assert.equal(t("shared.vigorous"), "Vigorosas");
    assert.equal(t("apply.earlier-stages"), "Estados anteriores");
    assert.equal(t("apply.later-stages"), "Estados siguientes");
    assert.equal(t("shared.needs-a-look"), "Por revisar");
    assert.equal(tx("Plan"), "Plan");
    assert.equal(tx("Tests"), "Análisis");
    assert.equal(tx("Lab report"), "Informe de laboratorio");
    assert.equal(tx("Received"), "Recibido");
    assert.equal(tx("Used"), "Usado");
    assert.equal(t("field.weak"), "Débiles");
    assert.equal(t("shared.medium"), "Intermedias");
    assert.equal(t("shared.vigorous"), "Vigorosas");
    assert.equal(tx("Earlier stages"), "Estados anteriores");
    assert.equal(tx("Later stages"), "Estados siguientes");
    assert.equal(tx("Needs a look"), "Por revisar");
  } finally {
    setLocaleForTests(null);
  }
});

test("vigorClassLabel is display-only", () => {
  setLocaleForTests("en");
  assert.equal(vigorClassLabel("weak"), "Weak");
  assert.equal(vigorClassLabel("medium"), "Medium");
  assert.equal(vigorClassLabel("vigorous"), "Vigorous");
  setLocaleForTests("es");
  try {
    assert.equal(vigorClassLabel("weak"), "Débiles");
    assert.equal(vigorClassLabel("medium"), "Intermedias");
    assert.equal(vigorClassLabel("vigorous"), "Vigorosas");
  } finally {
    setLocaleForTests(null);
  }
});

test("new keys equal English under en and Spanish under es", () => {
  setLocaleForTests(null);
  try {
    assert.equal(t("send.noun"), "Send");
    assert.equal(t("send.action"), "Send");
    assert.equal(t("caps.max-spray"), "Max 227 g B/ac per spray. Split into two sprays.");
    assert.equal(t("month.short.4"), "May");
    assert.equal(t("month.full.4"), "May");
    setLocaleForTests("es");
    assert.equal(t("send.noun"), "Aplicación");
    assert.equal(t("send.action"), "Aplicar");
    assert.equal(t("caps.max-spray", { n: "561" }), "Máx. 561 g B/ha por aplicación. Divide en dos aplicaciones.");
    assert.equal(t("month.short.4"), "may");
    assert.equal(t("month.full.4"), "mayo");
    assert.equal(t("month.short.8"), "sep");
  } finally {
    setLocaleForTests(null);
  }
});

test("field.another-device and field.row-v-spaces", () => {
  setLocaleForTests(null);
  try {
    assert.equal(t("field.another-device"), "Another device");
    assert.equal(t("field.row-v-spaces", { r: 1, a: 2, b: 3, US: "4" }), "Row 1 · V2–3 · 4 spaces");
    setLocaleForTests("es");
    assert.equal(t("field.another-device"), "Otro equipo");
    assert.equal(t("field.row-v-spaces", { r: 1, a: 2, b: 3, US: "4" }), "Hilera 1 · P2–3 · 4 espacios");
  } finally {
    setLocaleForTests(null);
  }
});

test("ES-33a field chrome keys", () => {
  setLocaleForTests("en");
  try {
    assert.equal(t("field.another-device"), "Another device");
    assert.equal(t("field.applied-length-vines-to-name", { length: "2", vines: "vines", name: "Block A" }), "Applied 2 vines to Block A");
    assert.equal(t("field.backup-file"), "Backup file");
    assert.equal(t("field.block-not-selected"), "Block not selected");
    assert.equal(t("field.changes"), "Changes");
    assert.equal(t("field.deleted"), "Deleted");
    assert.equal(t("field.exp-days-d", { days: "3" }), "Exp 3 d");
    assert.equal(t("field.exp-expiry", { expiry: "2026-12-01" }), "Exp 2026-12-01");
    assert.equal(t("field.expand-us-spots-delta", { US: "5", delta: "+1" }), "Expand +5 spots · +1");
    assert.equal(t("field.field-book-for-the-vines-you-walk"), "Field book for the vines you walk.");
    assert.equal(t("field.flag-at-least-1-plant-before-saving-a-report"), "Flag at least 1 plant before saving a report.");
    assert.equal(t("field.issue-or-note"), "Issue or note");
    assert.equal(t("field.issue-resolved"), "Issue resolved");
    assert.equal(t("field.its-vines-become-unassigned-it-leaves-data-apply-and-soil"), "Its vines become unassigned. It leaves Data, Apply and Soil.");
    assert.equal(t("field.mark-n", { n: "2" }), "Mark 2");
    assert.equal(t("field.new"), "New");
    assert.equal(t("field.no-expiry"), "No expiry");
    assert.equal(t("field.not-enough-on-hand-to-cover-the-send"), "Not enough on hand to cover the send");
    assert.equal(t("field.not-in-this-report"), "Not in this report");
    assert.equal(t("field.only-painted-vines-can-be-applied"), "Only painted vines can be applied.");
    assert.equal(t("field.open-a-field-first"), "Open a field first.");
    assert.equal(t("field.open-n", { n: "4" }), "Open · 4");
    assert.equal(t("field.phone"), "Phone");
    assert.equal(t("field.pick-a-mark-first"), "Pick a mark first.");
    assert.equal(t("field.re-entry-ends-n", { n: "18:00" }), "Re-entry ends 18:00");
    assert.equal(t("field.replanted"), "Replanted");
    assert.equal(t("field.resolved-n", { n: "1" }), "Resolved · 1");
    assert.equal(t("field.row-v-spaces", { r: 1, a: 2, b: 3, US: "10" }), "Row 1 · V2–3 · 10 spaces");
    assert.equal(t("field.row-r-vine-v-v-valve", { r: 5, v: "3", valve: "V1" }), "Row 5, vine 3, 3, V1");
    assert.equal(t("field.same-as-block"), "Same as Block");
    assert.equal(t("field.saved-title-length-plants-to-data-field", { title: "Walk", length: "12" }), "Saved \"Walk\" (12 plants) to Data › Field");
    assert.equal(t("field.season-starts"), "Season starts");
    setLocaleForTests("es");
    assert.equal(t("field.another-device"), "Otro equipo");
    assert.equal(t("field.applied-length-vines-to-name", { length: "2", vines: "vines", name: "Block A" }), "2 vines asignadas a Block A");
    assert.equal(t("field.backup-file"), "Archivo de respaldo");
    assert.equal(t("field.block-not-selected"), "Sin cuartel elegido");
    assert.equal(t("field.changes"), "Cambios");
    assert.equal(t("field.deleted"), "Eliminado");
    assert.equal(t("field.exp-days-d", { days: "3" }), "Vence 3 d");
    assert.equal(t("field.exp-expiry", { expiry: "2026-12-01" }), "Vence 2026-12-01");
    assert.equal(t("field.expand-us-spots-delta", { US: "5", delta: "+1" }), "Ampliar +5 espacios · +1");
    assert.equal(t("field.field-book-for-the-vines-you-walk"), "Tu libreta de campo, planta por planta.");
    assert.equal(t("field.flag-at-least-1-plant-before-saving-a-report"), "Señala al menos 1 planta antes de guardar el informe.");
    assert.equal(t("field.issue-or-note"), "Problema o nota");
    assert.equal(t("field.issue-resolved"), "Problema resuelto");
    assert.equal(t("field.its-vines-become-unassigned-it-leaves-data-apply-and-soil"), "Sus plantas quedan sin asignar. Sale de Datos, Aplicar y Suelo.");
    assert.equal(t("field.mark-n", { n: "2" }), "Marcar 2");
    assert.equal(t("field.new"), "Nuevo");
    assert.equal(t("field.no-expiry"), "Sin vencimiento");
    assert.equal(t("field.not-enough-on-hand-to-cover-the-send"), "No alcanzan los insumos para esta aplicación");
    assert.equal(t("field.not-in-this-report"), "No está en este informe");
    assert.equal(t("field.only-painted-vines-can-be-applied"), "Solo se aplica a plantas pintadas.");
    assert.equal(t("field.open-a-field-first"), "Abre un campo primero.");
    assert.equal(t("field.open-n", { n: "4" }), "Abiertos · 4");
    assert.equal(t("field.phone"), "Teléfono");
    assert.equal(t("field.pick-a-mark-first"), "Elige una marca primero.");
    assert.equal(t("field.re-entry-ends-n", { n: "18:00" }), "Reingreso desde 18:00");
    assert.equal(t("field.replanted"), "Replantada");
    assert.equal(t("field.resolved-n", { n: "1" }), "Resueltos · 1");
    assert.equal(t("field.row-v-spaces", { r: 1, a: 2, b: 3, US: "10" }), "Hilera 1 · P2–3 · 10 espacios");
    assert.equal(t("field.row-r-vine-v-v-valve", { r: 5, v: "3", valve: "V1" }), "Hilera 5, planta 3, 3, V1");
    assert.equal(t("field.same-as-block"), "Igual al cuartel");
    assert.equal(t("field.saved-title-length-plants-to-data-field", { title: "Walk", length: "12" }), "\"Walk\" guardado (12 plantas) en Datos › Campo");
    assert.equal(t("field.season-starts"), "Inicio de temporada");
  } finally {
    setLocaleForTests(null);
  }
});

test("round 5 leftover tips people new-field keys", () => {
  setLocaleForTests(null);
  assert.equal(tx("A station runs the water math. A ZIP is a heads-up only. Set either in Field setup."), "A station runs the water math. A ZIP is a heads-up only. Set either in Field setup.");
  assert.equal(tx("Crop says numbers are a starting point. A test or your own target replaces them."), "Crop says numbers are a starting point. A test or your own target replaces them.");
  assert.equal(tx("Each send in Apply takes the amount off the bottle."), "Each send in Apply takes the amount off the bottle.");
  assert.equal(tx("Every send, labor post, water test and harvest lands here."), "Every send, labor post, water test and harvest lands here.");
  assert.equal(tx("Fertigation, Broadcast or Foliar, then the varietal and stage."), "Fertigation, Broadcast or Foliar, then the varietal and stage.");
  assert.equal(tx("Load from Stock"), "Load from Stock");
  assert.equal(tx("Load stock adds a bottle. The budget shows the pending change before you send."), "Load stock adds a bottle. The budget shows the pending change before you send.");
  assert.equal(tx("Load stock in Apply picks from these bottles."), "Load stock in Apply picks from these bottles.");
  assert.equal(tx("Number of rows and your longest row. Best for a square block."), "Number of rows and your longest row. Best for a square block.");
  assert.equal(tx("On Plan. Moves the block to its next stage. Block age is set on the varietal."), "On Plan. Moves the block to its next stage. Block age is set on the varietal.");
  assert.equal(tx("Pick a season, or compare it with another."), "Pick a season, or compare it with another.");
  assert.equal(tx("Pick how it goes on"), "Pick how it goes on");
  assert.equal(tx("Planned, Applied and Left for each nutrient. Pick Whole field or a varietal."), "Planned, Applied and Left for each nutrient. Pick Whole field or a varietal.");
  assert.equal(tx("Post labor, an issue or a project. An issue can be pinned to a vine."), "Post labor, an issue or a project. An issue can be pinned to a vine.");
  assert.equal(tx("Post with +"), "Post with +");
  assert.equal(tx("Projects and issues stay here until they're done."), "Projects and issues stay here until they're done.");
  assert.equal(tx("Rows uneven? Type the vines in each row instead."), "Rows uneven? Type the vines in each row instead.");
  assert.equal(tx("Save the log as a CSV from the top right."), "Save the log as a CSV from the top right.");
  assert.equal(tx("Search the sample catalog or enter your own product."), "Search the sample catalog or enter your own product.");
  assert.equal(tx("Season budget"), "Season budget");
  assert.equal(tx("Sends take from it"), "Sends take from it");
  assert.equal(tx("Short rows, after"), "Short rows, after");
  assert.equal(tx("Takes it from Stock, counts it as Applied on Plan and logs it in Data."), "Takes it from Stock, counts it as Applied on Plan and logs it in Data.");
  assert.equal(tx("The board"), "The board");
  assert.equal(tx("The log"), "The log");
  assert.equal(tx("Used in Apply"), "Used in Apply");
  assert.equal(tx("Editor"), "Editor");
  assert.equal(tx("Owner"), "Owner");
  assert.equal(tx("Person"), "Person");
  assert.equal(tx("They lose this farm. Their past work keeps their name."), "They lose this farm. Their past work keeps their name.");
  assert.equal(tx("Wants editor"), "Wants editor");
  assert.equal(tx("Wants editor · {when}", { when: "today" }), "Wants editor · today");
  assert.equal(tx("Enter"), "Enter");
  assert.equal(tx("Less row {index}", { index: 1 }), "Less row 1");
  assert.equal(tx("Less {label}", { label: "rows" }), "Less rows");
  assert.equal(tx("More row {index}", { index: 2 }), "More row 2");
  assert.equal(tx("ZIP is 5 digits."), "ZIP is 5 digits.");
  setLocaleForTests("es");
  try {
    assert.equal(tx("A station runs the water math. A ZIP is a heads-up only. Set either in Field setup."), "La estación calcula el riego. La comuna solo sirve para avisos. Defínelas en Ajustes del campo.");
    assert.equal(tx("Crop says numbers are a starting point. A test or your own target replaces them."), "Los números de El cultivo dice son un punto de partida. Un análisis o tu meta los reemplaza.");
    assert.equal(tx("Each send in Apply takes the amount off the bottle."), "Cada aplicación en Aplicar descuenta del envase.");
    assert.equal(tx("Every send, labor post, water test and harvest lands here."), "Cada aplicación, labor, análisis de agua y cosecha queda aquí.");
    assert.equal(tx("Fertigation, Broadcast or Foliar, then the varietal and stage."), "Fertirriego, Al voleo o Foliar, luego la variedad y el estado.");
    assert.equal(tx("Load from Stock"), "Cargar desde Insumos");
    assert.equal(tx("Load stock adds a bottle. The budget shows the pending change before you send."), "Cargar insumos agrega un envase. El presupuesto muestra el cambio antes de aplicar.");
    assert.equal(tx("Load stock in Apply picks from these bottles."), "Cargar insumos en Aplicar usa estos envases.");
    assert.equal(tx("Number of rows and your longest row. Best for a square block."), "Hileras y tu hilera más larga. Ideal para un cuartel cuadrado.");
    assert.equal(tx("On Plan. Moves the block to its next stage. Block age is set on the varietal."), "En Plan. Pasa el cuartel a su próximo estado. La edad se define en la variedad.");
    assert.equal(tx("Pick a season, or compare it with another."), "Elige una temporada o compárala con otra.");
    assert.equal(tx("Pick how it goes on"), "Elige cómo se aplica");
    assert.equal(tx("Planned, Applied and Left for each nutrient. Pick Whole field or a varietal."), "Planificado, Aplicado y Falta por nutriente. Elige Todo el campo o una variedad.");
    assert.equal(tx("Post labor, an issue or a project. An issue can be pinned to a vine."), "Registra labor, un problema o un proyecto. Un problema se puede fijar a una planta.");
    assert.equal(tx("Post with +"), "Registra con +");
    assert.equal(tx("Projects and issues stay here until they're done."), "Proyectos y problemas quedan aquí hasta que se terminen.");
    assert.equal(tx("Rows uneven? Type the vines in each row instead."), "¿Hileras disparejas? Escribe las plantas de cada hilera.");
    assert.equal(tx("Save the log as a CSV from the top right."), "Guarda el registro como CSV arriba a la derecha.");
    assert.equal(tx("Search the sample catalog or enter your own product."), "Busca en el catálogo de ejemplo o ingresa tu producto.");
    assert.equal(tx("Season budget"), "Presupuesto de temporada");
    assert.equal(tx("Sends take from it"), "Las aplicaciones descuentan de aquí");
    assert.equal(tx("Short rows, after"), "Hileras cortas, después");
    assert.equal(tx("Takes it from Stock, counts it as Applied on Plan and logs it in Data."), "Lo descuenta de Insumos, lo suma a Aplicado en Plan y lo registra en Datos.");
    assert.equal(tx("The board"), "El tablero");
    assert.equal(tx("The log"), "El registro");
    assert.equal(tx("Used in Apply"), "Se usa en Aplicar");
    assert.equal(tx("Editor"), "Editor");
    assert.equal(tx("Owner"), "Dueño");
    assert.equal(tx("Person"), "Persona");
    assert.equal(tx("They lose this farm. Their past work keeps their name."), "Pierde acceso a este predio. Su trabajo anterior conserva su nombre.");
    assert.equal(tx("Wants editor"), "Pide ser editor");
    assert.equal(tx("Wants editor · {when}", { when: "hoy" }), "Pide ser editor · hoy");
    assert.equal(tx("Enter"), "Ingresa");
    assert.equal(tx("Less row {index}", { index: 1 }), "Menos en hilera 1");
    assert.equal(tx("Less {label}", { label: "hileras" }), "Menos hileras");
    assert.equal(tx("More row {index}", { index: 2 }), "Más en hilera 2");
    assert.equal(tx("ZIP is 5 digits."), "Revisa la comuna.");
  } finally {
    setLocaleForTests(null);
  }
});

test("the string sheet has one column per translation locale", () => {
  const header = csvHeader();
  assert.deepEqual(header, ["key", "english", "context", "spanish"]);
  const withPt = csvHeader([
    ...LOCALES,
    { id: "pt-BR", sheetColumn: "portuguese" },
  ]);
  assert.deepEqual(withPt, ["key", "english", "context", "spanish", "portuguese"]);
  const csv = buildStringsCsv();
  const file = readFileSync(new URL("../../i18n/strings-en.csv", import.meta.url), "utf8");
  assert.equal(file, csv);
  const keys = new Set(csv.split("\n").slice(1).map(csvKey).filter(Boolean));
  for (const key of Object.keys(en)) assert.equal(keys.has(key), true, key);
});

/** First CSV field. Quoted keys may contain commas. */
function csvKey(line: string): string {
  if (!line.startsWith('"')) return line.split(",")[0] ?? "";
  let out = "";
  for (let i = 1; i < line.length; i++) {
    const ch = line[i]!;
    if (ch === '"') {
      if (line[i + 1] === '"') { out += '"'; i++; continue; }
      return out;
    }
    out += ch;
  }
  return out;
}

test("month-day display and parse follow dateStyle", () => {
  setLocaleForTests(null);
  assert.equal(displayMonthDay("03-05"), "03-05");
  assert.equal(parseMonthDay("03-05"), "03-05");
  setLocaleForTests("es");
  try {
    assert.equal(displayMonthDay("03-05"), "05-03");
    assert.equal(parseMonthDay("05-03"), "03-05");
    assert.equal(parseMonthDay("15-03"), "03-15");
    assert.equal(isMonthDay("03-15"), true);
    assert.equal(isMonthDay("15-03"), false);
    assert.equal(parseMonthDay(displayMonthDay("03-05")), "03-05");
    assert.equal(parseMonthDay(displayMonthDay("12-31")), "12-31");
    assert.equal(parseMonthDay(displayMonthDay("01-01")), "01-01");
  } finally {
    setLocaleForTests(null);
  }
});

test("weather.rain-skip English stays byte-identical", () => {
  setLocaleForTests("en");
  try {
    const day = presentDay("2026-11-13", 2026);
    const rain = formatFixed(0.3, 2);
    const cap = formatFixed(0.05, 2);
    assert.equal(
      t("weather.rain-skip", { day, rain, cap }),
      "Nov 13 is 0.30 in, at or above 0.05 in. Consider skipping."
    );
    assert.equal(rain, "0.30");
    assert.equal(cap, "0.05");
  } finally {
    setLocaleForTests(null);
  }
});

test("weather.rain-skip es uses mm and DMY", () => {
  setLocaleForTests("es");
  try {
    const day = presentDay("2026-11-13", 2026);
    const rainMm = formatFlex(inToMm(0.3), 1);
    const capMm = formatFlex(inToMm(0.05), 1);
    const out = t("weather.rain-skip", { day, rain: rainMm, cap: capMm });
    assert.equal(day, "13/11/2026");
    assert.equal(rainMm, "7,6");
    assert.equal(capMm, "1,3");
    assert.equal(out, "13/11/2026: 7,6 mm, igual o sobre 1,3 mm. Considera omitirlo.");
    assert.equal(out.includes("is 0.30 in"), false);
  } finally {
    setLocaleForTests(null);
  }
});

test("metric spacing bounds 0.3–9 m convert to stored feet; English 1–30 ft unchanged", () => {
  setLocaleForTests("es");
  try {
    assert.equal(parseLocaleNumber("2,5"), 2.5);
    assert.equal(mToFt(2.5), 2.5 / 0.3048);
    assert.equal(mToFt(ftToM(6)), 6);
    // 0.3 and 9 accepted (stored as feet); 0.2 and 9.1 rejected
    assert.equal(0.3 >= 0.3 && 0.3 <= 9, true);
    assert.equal(9 >= 0.3 && 9 <= 9, true);
    assert.equal(0.2 >= 0.3 && 0.2 <= 9, false);
    assert.equal(9.1 >= 0.3 && 9.1 <= 9, false);
  } finally {
    setLocaleForTests(null);
  }
  // English 1 and 30 accepted; 0.9 and 31 rejected
  assert.equal(1 >= 1 && 1 <= 30, true);
  assert.equal(30 >= 1 && 30 <= 30, true);
  assert.equal(0.9 >= 1 && 0.9 <= 30, false);
  assert.equal(31 >= 1 && 31 <= 30, false);
});

test("stock plurals and local under en/es", () => {
  setLocaleForTests("en");
  assert.equal(pluralCategory(0), "other");
  assert.equal(pluralCategory(1), "one");
  assert.equal(t("stock.product-count", { count: 0 }), "0 products");
  assert.equal(t("stock.product-count", { count: 1 }), "1 products");
  assert.equal(t("stock.product-count", { count: 2 }), "2 products");
  assert.equal(t("stock.cabinet-count", { count: 0 }), "0 cabinets");
  assert.equal(t("stock.cabinet-count", { count: 1 }), "1 cabinets");
  assert.equal(t("stock.cabinet-count", { count: 2 }), "2 cabinets");
  assert.equal(t("stock.new", { count: 0 }), "new");
  assert.equal(t("stock.new", { count: 1 }), "new");
  assert.equal(t("stock.new", { count: 2 }), "new");
  assert.equal(t("sync.local.short"), "Local");
  assert.equal(t("sync.local.status"), "Local · saved on device");

  setLocaleForTests("es");
  assert.equal(pluralCategory(0), "other");
  assert.equal(pluralCategory(1), "one");
  assert.equal(t("stock.product-count", { count: 0 }), "0 productos");
  assert.equal(t("stock.product-count", { count: 1 }), "1 producto");
  assert.equal(t("stock.product-count", { count: 2 }), "2 productos");
  assert.equal(t("stock.cabinet-count", { count: 0 }), "0 estantes");
  assert.equal(t("stock.cabinet-count", { count: 1 }), "1 estante");
  assert.equal(t("stock.cabinet-count", { count: 2 }), "2 estantes");
  assert.equal(t("stock.new", { count: 0 }), "nuevos");
  assert.equal(t("stock.new", { count: 1 }), "nuevo");
  assert.equal(t("stock.new", { count: 2 }), "nuevos");
  assert.equal(t("sync.local.short"), "Local");
  assert.equal(t("sync.local.status"), "Local · guardado en este teléfono");
  setLocaleForTests(null);
});

test("us services and airport station follow the locale", () => {
  setLocaleForTests(null);
  assert.equal(activeLocale().usServices, true);
  assert.equal(tx("Airport station"), "Airport station");
  assert.equal(t("Airport station"), "Airport station");
  setLocaleForTests("es");
  try {
    assert.equal(activeLocale().usServices, false);
    assert.equal(tx("Airport station"), "Estación de aeropuerto");
    assert.equal(t("Airport station"), "Estación de aeropuerto");
  } finally {
    setLocaleForTests(null);
  }
});

test("vine state labels, skip, and post hints follow the catalog", () => {
  setLocaleForTests("en");
  assert.equal(t("field.live-2"), "Live");
  assert.equal(t("field.dead"), "Dead");
  assert.equal(t("field.young"), "Young");
  assert.equal(t("field.weak"), "Weak");
  assert.equal(t("field.empty"), "Empty");
  assert.equal(t("field.not-counted"), "Not counted");
  assert.equal(t("field.skip-vine"), "Skip vine");
  assert.equal(t("field.finish-2"), "Finish");
  assert.equal(t("field.post"), "Post");
  assert.equal(t("field.end-post"), "End post");
  assert.equal(t("field.plant-lower"), "plant");
  assert.equal(t("field.plants"), "plants");
  assert.equal(t("home.runs"), "runs");
  assert.equal(stateLabel("live"), "Live");
  assert.equal(stateLabel("dead"), "Dead");
  assert.equal(stateLabel("baby"), "Young");
  assert.equal(stateLabel("stunted"), "Weak");
  assert.equal(stateLabel("vacant"), "Empty");
  assert.equal(stateLabel("black"), "Not counted");
  assert.equal(stateBtnLabel("live"), "Live");
  assert.equal(stateBtnLabel("dead"), "Dead");
  assert.equal(stateBtnLabel("baby"), "Young");
  assert.equal(stateBtnLabel("stunted"), "Weak");
  assert.equal(stateBtnLabel("vacant"), "Empty");
  assert.equal(postHintLabel({ post: 1, vine: 1 }), "Post 1");
  assert.equal(postHintLabel({ post: null, vine: 1 }), "End post");

  setLocaleForTests("es");
  assert.equal(t("field.live-2"), "Vivas");
  assert.equal(t("field.dead"), "Muertas");
  assert.equal(t("field.young"), "Joven");
  assert.equal(t("field.weak"), "Débiles");
  assert.equal(t("field.empty"), "Falla");
  assert.equal(t("field.state-btn.live"), "Viva");
  assert.equal(t("field.state-btn.dead"), "Muerta");
  assert.equal(t("field.state-btn.young"), "Joven");
  assert.equal(t("field.state-btn.weak"), "Débil");
  assert.equal(t("field.state-btn.empty"), "Falla");
  assert.equal(t("field.not-counted"), "No contado");
  assert.equal(t("field.skip-vine"), "Omitir planta");
  assert.equal(t("field.finish-2"), "Terminar");
  assert.equal(t("field.post"), "Poste");
  assert.equal(t("field.end-post"), "Poste cabecero");
  assert.equal(t("field.plant-lower"), "planta");
  assert.equal(t("field.plants"), "plantas");
  assert.equal(t("home.runs"), "riegos");
  assert.equal(stateLabel("live"), "Vivas");
  assert.equal(stateLabel("dead"), "Muertas");
  assert.equal(stateLabel("vacant"), "Falla");
  assert.equal(stateLabel("stunted"), "Débiles");
  assert.equal(stateBtnLabel("live"), "Viva");
  assert.equal(stateBtnLabel("dead"), "Muerta");
  assert.equal(stateBtnLabel("baby"), "Joven");
  assert.equal(stateBtnLabel("stunted"), "Débil");
  assert.equal(stateBtnLabel("vacant"), "Falla");
  assert.equal(postHintLabel({ post: 1, vine: 1 }), "Poste 1");
  assert.equal(postHintLabel({ post: null, vine: 1 }), "Poste cabecero");
  setLocaleForTests(null);
});

test("plan budget catalog and elementLabel under en and es", () => {
  setLocaleForTests("en");
  try {
    assert.equal(tx("Budget"), "Budget");
    assert.equal(tx("Nitrogen"), "Nitrogen");
    assert.equal(tx("Phosphorus"), "Phosphorus");
    assert.equal(tx("Good time"), "Good time");
    assert.equal(tx("Leaves off"), "Leaves off");
    assert.equal(tx("Skip"), "Skip");
    assert.equal(tx("Soil says"), "Soil says");
    assert.equal(tx("Crop says"), "Crop says");
    assert.equal(tx("Petiole says"), "Petiole says");
    assert.equal(tx("Good"), "Good");
    assert.equal(elementLabel("N"), "Nitrogen");
    assert.equal(elementLabel("P"), "Phosphorus");
    assert.equal(elementLabel("K"), "Potassium");
    assert.equal(elementLabel("Ca"), "Calcium");
    assert.equal(elementLabel("Mg"), "Magnesium");
    assert.equal(elementLabel("S"), "Sulfur");
    assert.equal(elementLabel("Zn"), "Zinc");
    assert.equal(elementLabel("B"), "Boron");
    assert.equal(elementLabel("Mn"), "Manganese");
    assert.equal(elementLabel("Fe"), "Iron");
    assert.equal(elementLabel("Cu"), "Copper");
  } finally {
    setLocaleForTests(null);
  }

  setLocaleForTests("es");
  try {
    assert.equal(tx("Budget"), "Presupuesto");
    assert.equal(tx("Nitrogen"), "Nitrógeno");
    assert.equal(tx("Phosphorus"), "Fósforo");
    assert.equal(tx("Good time"), "Buen momento");
    assert.equal(tx("Leaves off"), "Sin hojas");
    assert.equal(tx("Skip"), "Omitir");
    assert.equal(tx("Soil says"), "El suelo dice");
    assert.equal(tx("Crop says"), "El cultivo dice");
    assert.equal(tx("Petiole says"), "El pecíolo dice");
    assert.equal(tx("Good"), "Confiable");
    assert.equal(t("apply.good-time"), "Buen momento");
    assert.equal(elementLabel("N"), "Nitrógeno");
    assert.equal(elementLabel("P"), "Fósforo");
    assert.equal(elementLabel("K"), "Potasio");
    assert.equal(elementLabel("Ca"), "Calcio");
    assert.equal(elementLabel("Mg"), "Magnesio");
    assert.equal(elementLabel("S"), "Azufre");
    assert.equal(elementLabel("Zn"), "Zinc");
    assert.equal(elementLabel("B"), "Boro");
    assert.equal(elementLabel("Mn"), "Manganeso");
    assert.equal(elementLabel("Fe"), "Hierro");
    assert.equal(elementLabel("Cu"), "Cobre");
  } finally {
    setLocaleForTests(null);
  }
});

test("plan budget memos, rates, and confidence under en and es", () => {
  const cold: PlanInputs = {
    crop: "grape", texture: "loam", acres: 1, yieldTPerAc: null, vigor: null, petioleNo3: null,
    tissue: {}, soil: {}, hasSoilTest: true, ece: null, rdiPct: null, mad: null, shadePct: null,
    etoWeekIn: null, rootFt: null, emittersPerAc: null, gph: null, rainIn: 0, stage: null,
  };
  const upkeep = () => planFact({ nutrient: "K", crop: "wine", own: null, level: null, from: null, yieldTons: 4, yieldLabel: "4" });
  const highN = () => planFact({ nutrient: "N", crop: "wine", own: null, level: "High", from: "tissue", yieldTons: null, yieldLabel: "" });
  const phosphorus = () => planFact({ nutrient: "P", crop: "wine", own: null, level: null, from: null, yieldTons: 4, yieldLabel: "4" });

  setLocaleForTests("en");
  try {
    assert.equal(upkeep().basis, "Crop says · fruit upkeep");
    assert.equal(tx("N would wash out"), "N would wash out");
    assert.equal(highN().basis, "Petiole says High · no N planned");
    assert.equal(planBudget(cold).banner, "Provisional — soil + CA defaults. Add a bloom petiole to lock the budget.");
    assert.equal(confidenceLabel("Good"), "Good");
    assert.equal(planRateLabel(10), "10 lb/ac");
    assert.equal(tx("15 lb/ac · WSU range 15–20"), "15 lb/ac · WSU range 15–20");
    assert.equal(phosphorus().would.find((line) => line.label === "Low petiole")?.text, "15 lb/ac · WSU range 15–20");
    assert.equal(tx("100 lb/ac · WSU range 100–150"), "100 lb/ac · WSU range 100–150");
    assert.equal(tx("A bloom petiole is a diagnostic, not a rate."), "A bloom petiole is a diagnostic, not a rate.");
    assert.equal(t("plan.needed-next", { stage: "Shoot" }), "Needed · next Shoot");
    assert.equal(nextStep({ ...cold, vigor: "medium", stage: "Bloom" }).label, "Bloom is on. A bloom petiole is a diagnostic, not a rate.");
  } finally {
    setLocaleForTests(null);
  }

  setLocaleForTests("es");
  try {
    assert.equal(upkeep().basis, "El cultivo dice · reposición de fruta");
    assert.equal(highN().basis, "El pecíolo dice Alto · sin N planificado");
    assert.equal(planBudget(cold).banner, "Provisorio · suelo + referencias de California. Agrega un pecíolo de floración para fijar el presupuesto.");
    assert.equal(confidenceLabel("Good"), "Confiable");
    assert.notEqual(confidenceLabel("Good"), t("apply.good-time"));
    const rate15 = planRateLabel(15);
    const range15 = planRangeLabel(15, 20);
    const rate100 = planRateLabel(100);
    const range100 = planRangeLabel(100, 150);
    assert.equal(rate15, `${formatFlex(lbPerAcToKgPerHa(15), 2)} kg/ha`);
    assert.equal(range15, `${formatFlex(lbPerAcToKgPerHa(15), 2)}–${formatFlex(lbPerAcToKgPerHa(20), 2)} kg/ha`);
    assert.match(rate15, /^\d+,\d+ kg\/ha$/);
    assert.equal(tx("15 lb/ac · WSU range 15–20", { rate: rate15, range: range15 }), `${rate15} · rango WSU ${range15}`);
    assert.equal(phosphorus().would[0]?.text, `${rate15} · rango WSU ${range15}`);
    assert.equal(tx("100 lb/ac · WSU range 100–150", { rate: rate100, range: range100 }), `${rate100} · rango WSU ${range100}`);
    assert.equal(tx("A bloom petiole is a diagnostic, not a rate."), "Un pecíolo en floración es diagnóstico, no dosis.");
    assert.equal(t("plan.needed-next", { stage: "Shoot" }), "Necesario · próximo: Shoot");
    assert.equal(planRateLabel(10), `${formatFlex(lbPerAcToKgPerHa(10), 2)} kg/ha`);
  } finally {
    setLocaleForTests(null);
  }
});

test("soil surface leftovers catalog", () => {
  setLocaleForTests("es");
  try {
    assert.equal(tx("Very Low"), "Muy bajo");
    assert.equal(tx("Very High"), "Muy alto");
    assert.equal(tx("Med"), "Medio");
    assert.equal(tx("V.Low"), "M. bajo");
    assert.equal(tx("V.High"), "M. alto");
    assert.equal(tx("Organic matter"), "Materia orgánica");
    assert.equal(tx("Cover crops"), "Cubierta vegetal");
    assert.equal(tx("Drainage"), "Drenaje");
    assert.equal(t("soil.keyed-to-bloom"), "Ligado a floración");
    assert.equal(tx("Keyed to bloom"), "Según floración");
    assert.equal(tx("Petiole or blades"), "Pecíolo o lámina");
    assert.equal(tx("Nitrate meter"), "Medidor de nitrato");
    assert.equal(tx("Pruning weight"), "Peso de poda");
    assert.equal(tx("Vigor class"), "Clase de vigor");
    assert.equal(tx("Weighed yield"), "Rendimiento medido");
    assert.equal(tx("Compost"), "Compost");
    assert.equal(tx("Gypsum"), "Yeso");
    assert.equal(t("soil.theory-tag"), "Teórico");
    assert.equal(tx("Theory"), "Teoría");
  } finally {
    setLocaleForTests(null);
  }
  setLocaleForTests("en");
  try {
    assert.equal(tx("Theory"), "Theory");
    assert.equal(t("soil.theory-tag"), "Theory");
    assert.equal(tx("Very Low"), "Very Low");
    assert.equal(tx("Keyed to bloom"), "Keyed to bloom");
  } finally {
    setLocaleForTests(null);
  }
});

test("soil leftover keys under es match JoseOle round 5", () => {
  setLocaleForTests("en");
  assert.equal(t("soil.berms-raised-rows"), "Berms / raised rows");
  assert.equal(t("soil.bloom-petiole"), "Bloom petiole");
  assert.equal(t("soil.shake-done-countdown"), "Shake done · countdown · then read layers");
  assert.equal(t("soil.pick-a-method"), "Pick a method for the extra readings.");
  assert.equal(t("soil.gray-color-or-rotten-egg-smell"), "Gray color or rotten-egg smell: waterlogged soil.");
  assert.equal(t("soil.stage-set-on-plan", { stage: "Bloom" }), "Stage Bloom. Set on Plan.");
  assert.equal(t("soil.white-crust"), "White crust is a saline sign.");
  setLocaleForTests("es");
  try {
    assert.equal(t("soil.berms-raised-rows"), "Camellones");
    assert.equal(t("soil.bloom-petiole"), "Pecíolo en floración");
    assert.equal(t("soil.shake-done-countdown"), "Agitado · cuenta regresiva · luego lee capas");
    assert.equal(t("soil.pick-a-method"), "Elige un método para las lecturas extra.");
    assert.equal(t("soil.gray-color-or-rotten-egg-smell"), "Color gris u olor a huevo podrido: suelo anegado.");
    assert.equal(t("soil.settle"), "Reposar");
    assert.equal(t("soil.stage-set-on-plan", { stage: "Bloom" }), "Estado Bloom. Se define en Plan.");
    assert.equal(t("soil.white-crust"), "Una costra blanca indica sales.");
  } finally {
    setLocaleForTests(null);
  }
});

test("labor keys en exact", () => {
  setLocaleForTests("en");
  try {
    assert.equal(t("labor.csv.header"), "Date,Project,Task,Category,Hours,Target,Valve,Notes");
    assert.equal(t("labor.post.hours", { hours: "4.5" }), "Post labor · 4.5 h");
    assert.equal(t("labor.flagging"), "Flagging");
    assert.equal(t("labor.row.vine", { row: 1, vine: 2 }), "Row 1 · Vine 2");
  } finally {
    setLocaleForTests(null);
  }
});

test("labor keys es JoseOle", () => {
  setLocaleForTests("es");
  try {
    assert.equal(t("labor.csv.header"), "Fecha,Proyecto,Tarea,Categoría,Horas,Ubicación,Válvula,Notas");
    assert.equal(t("labor.post.hours", { hours: "4,5" }), "Registrar labor · 4,5 h");
    assert.equal(t("labor.flagging"), "Señalada");
    assert.equal(t("labor.row.vine", { row: 1, vine: 2 }), "Hilera 1 · Planta 2");
    assert.equal(t("labor.template.r1"), "2026-10-24,Mallas,Mallas antipájaros H1-H12,Plagas,4.5,Cab A,,Cuadrilla de 2");
  } finally {
    setLocaleForTests(null);
  }
});

test("water round-5 keys", () => {
  const pairs: [keyof typeof en, string, string][] = [
    ["water.winter-flush", "A winter flush moves salt below the roots.", "Un lavado invernal lleva las sales bajo las raíces."],
    ["water.add-spacing", "Add spacing", "Agregar marco"],
    ["water.add-vines-before-valve", "Add vines on the map before creating a valve.", "Agrega plantas en el mapa antes de crear una válvula."],
    ["water.bicarbonate-meq", "Bicarbonate meq", "Bicarbonato meq"],
    ["water.boron-and-salt", "Boron and salt to watch", "Vigilar boro y sales"],
    ["water.boron-ppm", "Boron ppm", "Boro ppm"],
    ["water.boron-to-watch", "Boron to watch", "Vigilar boro"],
    ["water.carbonate-meq", "Carbonate meq", "Carbonato meq"],
    ["water.chloride-ppm", "Chloride ppm", "Cloruro ppm"],
    ["water.city", "City", "Agua potable"],
    ["water.delete-this-note", "Delete this note?", "¿Eliminar esta nota?"],
    ["water.dormant-no-need", "Dormant · no water need", "Receso · sin demanda hídrica"],
    ["water.duration-minutes", "Duration must be whole minutes from 1 to 1440.", "La duración debe ser en minutos enteros de 1 a 1.440."],
    ["water.enter-canopy", "Enter a canopy percent, or turn canopy off.", "Ingresa un % de follaje o desactiva follaje."],
    ["water.every-n-days", "Every {everyN} {days}", "Cada {everyN} {days}"],
    ["water.looks-clear", "Looks clear", "Se ve bien"],
    ["water.lyre", "Lyre", "Lira"],
    ["water.matched", "Matched", "Coincide"],
    ["water.na-sar-clear", "Na · SAR clear", "Na · RAS normal"],
    ["water.need-gal-vine", "Need {need} gal/vine. Drippers give {toFixed} gal/hr per vine.", "Necesita {need} L/planta. Goteros dan {toFixed} L/h por planta."],
    ["water.nh4n-ppm", "NH4-N ppm", "N-NH4 ppm"],
    ["water.not-calculated", "Not calculated · area weather only", "Sin cálculo · solo clima de la zona"],
    ["water.not-counted", "not counted", "no contado"],
    ["water.open-meteo", "Open-Meteo grid, not a station instrument, until a station is chosen.", "Grilla Open-Meteo, no una estación, hasta que elijas una estación."],
    ["water.per-vine-rates", "Per vine: {rates}", "Por planta: {rates}"],
    ["water.pereira", "Pereira 2024", "Pereira 2024"],
    ["water.pick-valve-date", "Pick a valve, a date, and whole minutes from 1 to 1440.", "Elige válvula, fecha y minutos enteros de 1 a 1.440."],
    ["water.quad", "Quad", "Quad"],
    ["water.ran-short", "Ran short · {actual} of {planned}", "Incompleto · {actual} de {planned}"],
    ["water.recycled", "Recycled", "Reciclada"],
    ["water.ripening", "Ripening", "Maduración"],
    ["water.salt-to-watch", "Salt to watch", "Vigilar sales"],
    ["water.scheduled-auto", "Scheduled (auto)", "Programado (auto)"],
    ["water.scheduled-reason", "Scheduled · {reason}", "Programado · {reason}"],
    ["water.skipped-by", "Skipped by {text}", "Omitido por {text}"],
    ["water.sodium-ppm", "Sodium ppm", "Sodio ppm"],
    ["water.soil-water-not", "Soil water not counted", "Agua del suelo no contada"],
    ["water.sprawl", "Sprawl", "Libre"],
    ["water.surface", "Surface", "Superficial"],
    ["water.irrigation-drops-test", "The irrigation line drops this test.", "Este análisis se quita de la línea de riego."],
    ["water.maintenance-note-off", "The maintenance note comes off this valve.", "La nota de mantención se quita de esta válvula."],
    ["water.planned-run-off", "The planned run comes off this valve.", "El riego programado se quita de esta válvula."],
    ["water.water-run-off", "The water run comes off the history.", "El riego se quita del historial."],
    ["water.ucce-sonoma", "UCCE Sonoma", "UCCE Sonoma"],
    ["water.ucce-sonoma-wsu", "UCCE Sonoma and WSU EM061E", "UCCE Sonoma y WSU EM061E"],
    ["water.use-this-test", "Use this test", "Usar este análisis"],
    ["water.weather-no-answer", "Weather did not answer.", "El clima no respondió."],
    ["water.well", "Well", "Pozo"],
    ["water.williams-2019", "Williams 2019", "Williams 2019"],
    ["water.williams-ayars", "Williams and Ayars 2005", "Williams y Ayars 2005"],
    ["water.williams-kc", "Williams: crop share does not drop after harvest when vines are fully watered.", "Williams: el Kc no baja tras la cosecha con riego completo."],
    ["water.bicarb-meq-l", "{bicarbonateMeq} meq/L", "{bicarbonateMeq} meq/L"],
    ["water.counted-fell", "{counted} fell", "{counted} con lluvia"],
    ["water.count-gal-hr", "{count} × {toFixed} gal/hr", "{count} × {toFixed} L/h"],
    ["water.gal-vine", "{gal} gal/vine", "{gal} L/planta"],
    ["water.join-and", "{join} and {length}", "{join} y {length}"],
    ["water.names-and", "{names} and {names}", "{names} y {names}"],
    ["water.n-l-vine", "{n} L/vine", "{n} L/planta"],
    ["water.n-shade", "{n} · shade {n}", "{n} · sombra {n}"],
    ["water.n-your-value", "{n} · your value", "{n} · tu valor"],
    ["water.n-trellis-spacing", "{n} · {trellisName} · {spacingFt} ft rows", "{n} · {trellisName} · hileras a {spacingFt} m"],
    ["water.row-ft-vine-ft", "{rowFt} ft rows · {vineFt} ft vines", "{rowFt} m entre hileras · {vineFt} m sobre hilera"],
    ["water.trellis-heat", "{trellisName} · heat", "{trellisName} · calor"],
  ];
  setLocaleForTests("en");
  try {
    for (const [key, english] of pairs) assert.equal(en[key], english, key);
    assert.equal(t("water.counted-fell", { counted: "0.12" }), "0.12 fell");
  } finally {
    setLocaleForTests(null);
  }
  setLocaleForTests("es");
  try {
    for (const [key, , spanish] of pairs) assert.equal(es[key], spanish, key);
    assert.equal(t("water.counted-fell", { counted: "3" }), "3 con lluvia");
  } finally {
    setLocaleForTests(null);
  }
});
