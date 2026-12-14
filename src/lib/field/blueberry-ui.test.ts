// UI contract: blueberry adds metrics, not a new main-flow surface.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { en } from "../../i18n/en.ts";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");

test("navigation and map surfaces do not gain a blueberry section", () => {
  const app = read("../../components/field/field-app.tsx");
  const tabRe = /\{\s*id:\s*"([a-z]+)",\s*label:\s*"([a-z0-9.\-]+)"\s*\}/g;
  const tabs: { id: string; key: string }[] = [];
  let m: RegExpExecArray | null;
  while ((m = tabRe.exec(app)) !== null) {
    tabs.push({ id: m[1], key: m[2] });
  }
  const expectedIds = ["home", "field", "stock", "apply", "soil", "data"];
  assert.deepEqual(tabs.map((t) => t.id), expectedIds);
  for (const t of tabs) {
    assert.ok(!t.id.toLowerCase().includes("blue"), `id ${t.id} contains blue`);
    assert.ok(!t.key.toLowerCase().includes("blue"), `key ${t.key} contains blue`);
  }
  const expectedEn = ["Home", "Field", "Stock", "Apply", "Plan", "Data"];
  for (let i = 0; i < tabs.length; i++) {
    assert.equal(en[tabs[i].key as keyof typeof en], expectedEn[i], `en[${tabs[i].key}] should be ${expectedEn[i]}`);
  }
  const soil = tabs.find((t) => t.id === "soil");
  assert.ok(soil);
  assert.equal(en[soil!.key as keyof typeof en], "Plan");
  assert.match(app, /t\(item\.label\)/);
  const map = read("../../components/field/map-canvas.tsx");
  assert.doesNotMatch(map, /blueberry/);
  assert.doesNotMatch(app, /Houses · bays|NewSiteSheet|GreenhouseCanvas/);
});

test("plan keeps one sheet and does not add a blueberry surface", () => {
  const plan = read("../../components/field/plan-screen.tsx");
  assert.match(plan, /aria-label=\{tx\("Plan"\)\}/);
  assert.match(plan, /seasonTable/);
  assert.match(plan, /VarietalChips/);
  assert.match(plan, /theoryLine/);
  assert.equal(plan.split("<section").length - 1, 1);
  const setup = read("../../components/field/setup-field-card.tsx");
  assert.equal(setup.split("<section").length - 1, 1);
  assert.doesNotMatch(plan, /blueberry-dashboard|method wizard|Method selector/i);
});

test("grape stage advance and stock cabinets stay in place", () => {
  const plan = read("../../components/field/stage-bar.tsx");
  assert.match(plan, /Advance stage/);
  assert.match(plan, /Step back/);
  const data = read("../../components/field/data-landing.tsx");
  assert.doesNotMatch(data, /Advance stage/);
  assert.doesNotMatch(data, /Full table/);
  assert.doesNotMatch(data, /Season plan/);
  assert.match(data, /Reports/);
  assert.doesNotMatch(data, /Budget in Plan/);
  const stock = read("../stock/cabinets.ts");
  assert.match(stock, /fieldview\.stock\.cabinets/);
});
