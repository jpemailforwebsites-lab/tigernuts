import assert from "node:assert/strict";
import test from "node:test";
import { nutrientEffect } from "./season-plan.ts";
import { basisForProduct, bottleSize, emptyDraft, normalizeBottles, nutrientSummary, readBottle, sampleBottles, seedSampleBottles, type StockBottle } from "./stock.ts";

test("blank analysis is 0 and percents stay in range", () => {
  const draft = emptyDraft();
  draft.name = "Kelp extract";
  draft.size = "2.5";
  draft.onHand = "3";
  draft.analysis.K = "1";
  draft.density = "8.6";
  const saved = readBottle(draft, "b1", "2026-01-01T00:00:00.000Z");
  assert.equal(saved.ok, true);
  if (!saved.ok) return;
  assert.equal(saved.bottle.analysis.N, 0);
  assert.equal(saved.bottle.analysis.K, 1);
  assert.equal(saved.bottle.density, 8.6);
  assert.equal(nutrientSummary(saved.bottle), "0-0-1");
  assert.equal(bottleSize(saved.bottle), "2.5 gal · 3 on hand");
  draft.analysis.Zn = "101";
  const high = readBottle(draft, "b1", "2026-01-01T00:00:00.000Z");
  assert.equal(high.ok, false);
  draft.analysis.Zn = "-1";
  const low = readBottle(draft, "b1", "2026-01-01T00:00:00.000Z");
  assert.equal(low.ok, false);
});

test("sample load seeds the shelf once", () => {
  const now = "2026-01-01T00:00:00.000Z";
  const first = seedSampleBottles([], now);
  assert.deepEqual(first.map((bottle) => bottle.name), ["Kelp extract", "Gypsum", "Fish hydrolysate", "Solubor", "Calcium nitrate"]);
  assert.ok(first.every((bottle) => bottle.sample && bottle.brand === "Sample"));
  assert.equal(nutrientSummary(first[1]!), "Ca 23% · S 18%");
  const again = seedSampleBottles(first, now);
  assert.equal(again, first);
  assert.equal(sampleBottles(now).length, 5);
});

test("a saved oxide basis credits P times 0.437 and K times 0.830, and no basis credits neither", () => {
  const draft = emptyDraft();
  draft.name = "Fish";
  draft.size = "1";
  draft.onHand = "1";
  draft.analysis.P = "10";
  draft.analysis.K = "10";
  draft.analysis.N = "2";
  const missing = readBottle(draft, "b", "2026-01-01T00:00:00.000Z");
  assert.equal(missing.ok, true);
  if (!missing.ok) return;
  assert.equal(missing.bottle.pkBasis, undefined);
  const none = nutrientEffect({
    form: "dry", unit: "lb", amount: 100, density: null, analysis: missing.bottle.analysis, pkBasis: basisForProduct(missing.bottle.pkBasis), route: "soil",
  });
  assert.equal(none.nutrients.P, undefined);
  assert.equal(none.nutrients.K, undefined);
  assert.equal(none.nutrients.N, 2);
  draft.pkBasis = "oxide";
  const saved = readBottle(draft, "b", "2026-01-01T00:00:00.000Z");
  assert.equal(saved.ok && saved.bottle.pkBasis, "oxide");
  if (!saved.ok) return;
  const oxide = nutrientEffect({
    form: "dry", unit: "lb", amount: 100, density: null, analysis: saved.bottle.analysis, pkBasis: basisForProduct(saved.bottle.pkBasis), route: "soil",
  });
  assert.equal(oxide.nutrients.P, 4.37);
  assert.equal(oxide.nutrients.K, 8.3);
  const round = normalizeBottles([saved.bottle]);
  assert.equal(round[0]?.pkBasis, "oxide");
  const dropped = normalizeBottles([{ ...saved.bottle, pkBasis: "nope" } as unknown as StockBottle]);
  assert.equal(dropped[0]?.pkBasis, undefined);
});
