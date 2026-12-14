import assert from "node:assert/strict";
import test from "node:test";
import { budgetRow, MACRO, MICRO } from "./budget.ts";
import { makeBlockSample, makeSample } from "./sample.ts";
import { appliedFromDoc, mixNutrients } from "./sends.ts";
import { sampleBottles } from "./stock.ts";

const NOW = "2026-11-01T12:00:00.000Z";
const ALL = [...MACRO, ...MICRO];

test("LT1 sample field Soil Applied is the logged compost: 10 lb N/ac x field acres, nothing else", () => {
  const doc = makeBlockSample(NOW);
  const ids = doc.varietals.map((item) => item.id);
  const acres = doc.acresOverride ?? 0;
  assert.equal(acres, 1.82);
  assert.equal(doc.fertilizers.length, 1);
  const fert = doc.fertilizers[0]!;
  assert.equal(fert.product, "Compost");
  assert.equal(fert.lbNPerAcre, 10);
  assert.equal(fert.varietalId, "");
  for (const n of ALL) assert.equal(appliedFromDoc(doc, "soil", ids, n), n === "N" ? 18.2 : 0, n);
  const row = budgetRow("soil", "Pre-bud", "N", acres, appliedFromDoc(doc, "soil", ids, "N"));
  assert.equal(row.applied, 18.2);
  assert.equal(Math.round(row.left * 1000) / 1000, 36.4);
});

test("LT1 sample field Foliar Applied is the logged kelp send at the Apply defaults", () => {
  const doc = makeBlockSample(NOW);
  const ids = doc.varietals.map((item) => item.id);
  const acres = doc.acresOverride ?? 0;
  assert.equal(doc.sprays.length, 1);
  const spray = doc.sprays[0]!;
  const kelp = sampleBottles(NOW).find((item) => item.id === "sample-bottle-kelp")!;
  const mix = mixNutrients({ kind: "foliar", bottle: kelp, amount: 50 * acres, dilution: 200 });
  assert.equal(spray.bottleId, kelp.id);
  assert.equal(spray.rate, "1:200");
  assert.equal(spray.volumeGal, 91);
  assert.equal(spray.nutrients?.K, Math.round(mix.nutrients.K * 1000) / 1000);
  assert.equal(spray.nutrients?.K, 17.749);
  for (const n of ALL) assert.equal(appliedFromDoc(doc, "foliar", ids, n), n === "K" ? 17.749 : 0, n);
  // One varietal scope still sees the field-wide sends.
  assert.equal(appliedFromDoc(doc, "foliar", [ids[0]!], "K"), 17.749);
  assert.equal(appliedFromDoc(doc, "soil", [ids[1]!], "N"), 18.2);
});

test("LT1 sends have a nutrient total, so Data logs list them", () => {
  const doc = makeBlockSample(NOW);
  const total = (v: Record<string, number> | undefined) => Object.values(v ?? {}).reduce((a, b) => a + b, 0);
  assert.equal(doc.fertilizers.filter((row) => total(row.nutrients) > 0).length, 1);
  assert.equal(doc.sprays.filter((row) => total(row.nutrients) > 0).length, 1);
});

test("LT1 the fixed demo block is unchanged", () => {
  const doc = makeSample(NOW);
  assert.equal(doc.fertilizers[0]?.nutrients, undefined);
  assert.equal(doc.sprays[0]?.nutrients, undefined);
});
