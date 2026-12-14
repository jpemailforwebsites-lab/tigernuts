import assert from "node:assert/strict";
import test from "node:test";
import { dataSeasonYears, planSeasonYears } from "./phenology.ts";
import { seasonOf, seasonYear, seasonLabel } from "./budget.ts";
import { setLocaleForTests, t } from "../../i18n/runtime.ts";

test("Data's year list includes every year Plan offers", () => {
  const plan = planSeasonYears(2026);
  assert.deepEqual(plan, [2027, 2026, 2025]);
  const data = dataSeasonYears(2026, [2026]);
  for (const year of plan) assert.equal(data.includes(year), true, String(year));
  assert.deepEqual(data[0], 2027);
  assert.deepEqual(dataSeasonYears(2026, [2024, 2026]), [2027, 2026, 2025, 2024]);
  assert.deepEqual(planSeasonYears(2026, 2028), [2028, 2027, 2026, 2025]);
  assert.equal(dataSeasonYears(2026, [2024]).includes(2028), false);
  const wider = dataSeasonYears(2026, [2024]);
  for (const year of planSeasonYears(2026, 2026)) assert.equal(wider.includes(year), true);
});

test("en seasonOf and label stay calendar year", () => {
  setLocaleForTests(null);
  assert.equal(seasonOf("2026-06-30", null), 2026);
  assert.equal(seasonOf("2026-06-30", -33), 2025);
  assert.equal(seasonOf("2026-07-01", -33), 2026);
  assert.equal(seasonLabel(2026), "2026");
  assert.equal(seasonLabel(2026, true), "2026");
  assert.equal(t("field.this-year"), "This year");
  assert.equal(t("data.no-water-recorded-this-year"), "No water recorded this year.");
  assert.equal(t("weather.no-stored-days-for-this-year"), "No stored days for this year yet.");
  assert.equal(t("shared.month-table-no-phenology-log-this"), "Month table. No phenology log this year and no degree days. This is not your harvest window.");
});

test("es lat null uses south cut and Temporada label", () => {
  setLocaleForTests("es");
  try {
    assert.equal(seasonYear("2026-06-30", null), 2025);
    assert.equal(seasonYear("2026-07-01", null), 2026);
    assert.equal(seasonLabel(2026), "Temporada 2026-2027");
    assert.equal(seasonLabel(2026, true), "2026-27");
    assert.equal(t("field.this-year"), "Temporada");
    assert.equal(t("data.no-water-recorded-this-year"), "Sin riego registrado esta temporada.");
    assert.equal(t("weather.no-stored-days-for-this-year"), "Aún no hay días guardados para esta temporada.");
    assert.equal(t("shared.month-table-no-phenology-log-this"), "Tabla mensual. Sin registro fenológico esta temporada ni grados día. Esta no es tu ventana de cosecha.");
  } finally {
    setLocaleForTests(null);
  }
});
