import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { seasonOf } from "./budget.ts";
import { stageOf } from "./budget-stage.ts";
import { blankField, normalizeDoc } from "./doc.ts";
import { applyOp } from "./ops.ts";
import { testChips } from "./plan-basis.ts";
import { varietalDisplayStage } from "./phenology.ts";
import { freshVarietal } from "./season.ts";
import { seasonTable } from "./season-plan.ts";
import { makeBlockSample } from "./sample.ts";
import { fieldFromJson, fieldToJson } from "./csv.ts";
import { DEFAULT_SETTINGS, DEFAULT_VIGOR_PROMPT, type FieldDoc, type Op, type VigorRecord } from "./types.ts";
import { formatDay } from "./units.ts";
import {
  keepVigorPrompt,
  vigorCardLine,
  vigorClassLabel,
  vigorDue,
  vigorFollowSub,
  vigorOpen,
  vigorPromptOf,
  vigorQueueLine,
  vigorRecord,
  vigorScopeChip,
  vigorStatus,
} from "./vigor.ts";

function step(doc: FieldDoc | null, op: Op): FieldDoc {
  const next = applyOp(doc, op);
  if (!next.ok) throw new Error(`${op.type}: ${next.reason}`);
  return next.doc;
}

function block(lat: number | null = 34): FieldDoc {
  const seed = blankField({
    id: "f", name: "Block", rows: 2, vinesPerRow: 4, vineFt: 6, rowFt: 10, headlandFt: 0,
    lat, lon: -120, elevationFt: 100, weatherZip: "93446", timezone: "America/Los_Angeles", property: "Ranch", now: "2026-06-01T12:00:00.000Z",
  });
  let doc = step(null, { id: "create", fieldId: "f", type: "field.create", doc: seed, baseVersion: 0 });
  doc = step(doc, {
    id: "cab", fieldId: "f", type: "varietal.create", baseVersion: 0,
    varietal: freshVarietal({ id: "cab", name: "Cabernet", color: "#7a1f2b" }),
    cells: [{ r: 1, v: 1, before: "" }, { r: 1, v: 2, before: "" }],
  });
  doc = step(doc, {
    id: "psy", fieldId: "f", type: "varietal.create", baseVersion: 0,
    varietal: freshVarietal({ id: "psy", name: "Petite Syrah", color: "#5a2a44" }),
    cells: [{ r: 2, v: 1, before: "" }],
  });
  return doc;
}

function stage(doc: FieldDoc, id: string, name: string, season: number): FieldDoc {
  doc.varietals = doc.varietals.map((item) => item.id === id
    ? { ...item, stage: { name, season, setAt: "2026-05-01T00:00:00.000Z", setBy: "user" as const } }
    : item);
  return doc;
}

function budbreak(doc: FieldDoc, id: string, date: string): FieldDoc {
  return step(doc, {
    id: `pheno-${id}-${date}`,
    fieldId: doc.id,
    type: "pheno.upsert",
    baseVersion: doc.version,
    entry: { id: `bb-${id}-${date}`, varietalId: id, kind: "budbreak", date, note: "" },
  });
}

function record(partial: Partial<VigorRecord> & Pick<VigorRecord, "id" | "varietalId" | "read" | "vigor">): VigorRecord {
  return {
    season: 2026,
    date: "2026-05-20",
    tips: null,
    laterals: null,
    canopy: null,
    photos: [],
    note: "",
    savedAt: "2026-05-20T12:00:00.000Z",
    ...partial,
  };
}

const bloom = { vigorPrompt: DEFAULT_VIGOR_PROMPT };
const days = { vigorPrompt: { stage: "Bloom" as const, daysAfterBudbreak: 10, veraisonRead: false } };

test("no default day count is stored or invented", () => {
  assert.equal(DEFAULT_VIGOR_PROMPT.daysAfterBudbreak, null);
  assert.equal(DEFAULT_VIGOR_PROMPT.veraisonRead, false);
  assert.equal(vigorPromptOf(null).daysAfterBudbreak, null);
  assert.equal(vigorPromptOf({ vigorPrompt: { stage: "Bloom", daysAfterBudbreak: 14.5, veraisonRead: false } }).daysAfterBudbreak, null);
  assert.equal(vigorPromptOf({ vigorPrompt: { stage: "Bloom", daysAfterBudbreak: 400, veraisonRead: false } }).daysAfterBudbreak, null);
  assert.equal(vigorPromptOf({ vigorPrompt: { stage: "Bloom", daysAfterBudbreak: -1, veraisonRead: false } }).daysAfterBudbreak, null);
  assert.equal(vigorPromptOf({ vigorPrompt: { stage: "Bloom", daysAfterBudbreak: 0, veraisonRead: false } }).daysAfterBudbreak, 0);
  const src = ["vigor.ts", "types.ts"].map((path) => readFileSync(new URL(`./${path}`, import.meta.url), "utf8")).join("\n");
  assert.equal(/\bdaysAfterBudbreak:\s*\d/.test(src), false);
  assert.equal(vigorFollowSub(bloom), "at Bloom");
  assert.equal(vigorFollowSub(days), "10 days after each budbreak");
});

test("Bloom on the rail makes only that varietal due, and a budbreak date does nothing while days are empty", () => {
  let doc = stage(block(), "cab", "Bloom", 2026);
  doc = stage(doc, "psy", "Budbreak", 2026);
  doc = budbreak(doc, "cab", "2026-03-18");
  assert.equal(vigorDue(doc, "cab", 2026, bloom, "2026-03-19"), true);
  assert.equal(vigorDue(doc, "psy", 2026, bloom, "2026-05-20"), false);
  assert.equal(vigorStatus(doc, "cab", 2026, bloom, "2026-05-20").state, "due");
  assert.equal(vigorScopeChip(doc, "cab", 2026, bloom, "2026-05-20").sub, "due now");
  assert.equal(vigorScopeChip(doc, "field", 2026, bloom, "2026-05-20").sub, "1 due");
  assert.equal(vigorCardLine(doc, "cab", 2026, bloom, "2026-05-20"), "Cabernet · Bloom");
  assert.equal(vigorQueueLine(doc, "psy", 2026, bloom, "2026-05-20"), "at its bloom");
  assert.equal(vigorDue(doc, "cab", 2025, bloom, "2026-05-20"), false);
  doc = stage(doc, "cab", "Dormant", 2026);
  assert.equal(vigorDue(doc, "cab", 2026, bloom, "2026-05-20"), false);
});

test("a set day count is due on budbreak plus N, and a varietal with no date waits", () => {
  let doc = stage(block(), "cab", "Budbreak", 2026);
  doc = stage(doc, "psy", "Budbreak", 2026);
  doc = budbreak(doc, "cab", "2026-03-18");
  assert.equal(vigorDue(doc, "cab", 2026, days, "2026-03-27"), false);
  assert.equal(vigorDue(doc, "cab", 2026, days, "2026-03-28"), true);
  assert.equal(vigorDue(doc, "psy", 2026, days, "2026-06-01"), false);
  assert.equal(vigorQueueLine(doc, "psy", 2026, days, "2026-03-28"), "after its budbreak");
  assert.equal(vigorQueueLine(doc, "cab", 2026, days, "2026-03-25"), "in 3 days");
  assert.equal(vigorCardLine(doc, "cab", 2026, days, "2026-03-28"), `Cabernet · budbreak ${formatDay("2026-03-18")} · 10 days after`);
  const zero = { vigorPrompt: { stage: "Bloom" as const, daysAfterBudbreak: 0, veraisonRead: false } };
  assert.equal(vigorDue(doc, "cab", 2026, zero, "2026-03-18"), true);
  assert.equal(vigorDue(doc, "cab", 2026, zero, "2026-03-17"), false);
});

test("veraison is a second read and does not replace the bloom record", () => {
  let doc = stage(block(), "cab", "Veraison", 2026);
  const bloomRecord = record({ id: "b1", varietalId: "cab", read: "bloom", vigor: "medium" });
  doc = step(doc, { id: "u1", fieldId: "f", type: "vigor.upsert", baseVersion: 0, record: bloomRecord });
  assert.equal(vigorDue(doc, "cab", 2026, bloom, "2026-07-01"), false);
  const second = { vigorPrompt: { stage: "Bloom" as const, daysAfterBudbreak: null, veraisonRead: true } };
  assert.equal(vigorOpen(doc, "cab", 2026, second, "2026-07-01")?.read, "veraison");
  assert.equal(vigorCardLine(doc, "cab", 2026, second, "2026-07-01"), "Cabernet · Veraison");
  doc = step(doc, {
    id: "u2", fieldId: "f", type: "vigor.upsert", baseVersion: 0,
    record: record({ id: "v1", varietalId: "cab", read: "veraison", vigor: "vigorous", savedAt: "2026-07-02T00:00:00.000Z" }),
  });
  assert.equal(doc.vigor.length, 2);
  assert.equal(vigorRecord(doc, "cab", 2026, "bloom")?.vigor, "medium");
  assert.equal(vigorRecord(doc, "cab", 2026, "veraison")?.vigor, "vigorous");
  assert.equal(vigorStatus(doc, "cab", 2026, second, "2026-07-02").label, "Vigorous");
  assert.equal(vigorDue(doc, "cab", 2026, second, "2026-07-02"), false);
});

test("one record per varietal, season, and read; delete removes it; a photo does not move the table", () => {
  let doc = stage(block(), "cab", "Bloom", 2026);
  const before = seasonTable(doc, "cab", 2026);
  const fert = structuredClone(doc.fertilizers);
  const sprays = structuredClone(doc.sprays);
  const photo = "data:image/jpeg;base64,aaaa";
  doc = step(doc, {
    id: "u1", fieldId: "f", type: "vigor.upsert", baseVersion: 0,
    record: record({ id: "a", varietalId: "cab", read: "bloom", vigor: "vigorous", photos: [photo], tips: "growing" }),
  });
  doc = step(doc, {
    id: "u2", fieldId: "f", type: "vigor.upsert", baseVersion: 0,
    record: record({ id: "b", varietalId: "cab", read: "bloom", vigor: "medium", savedAt: "2026-05-21T00:00:00.000Z" }),
  });
  assert.equal(doc.vigor.length, 1);
  assert.equal(doc.vigor[0].id, "a");
  assert.equal(doc.vigor[0].vigor, "medium");
  assert.equal(vigorClassLabel(doc.vigor[0].vigor), "Medium");
  assert.equal(vigorScopeChip(doc, "cab", 2026, bloom, "2026-05-21").sub, "Medium");
  assert.deepEqual(seasonTable(doc, "cab", 2026), before);
  assert.deepEqual(doc.fertilizers, fert);
  assert.deepEqual(doc.sprays, sprays);
  doc = step(doc, { id: "del", fieldId: "f", type: "vigor.delete", baseVersion: 0, recordId: "a" });
  assert.deepEqual(doc.vigor, []);
  assert.equal(vigorDue(doc, "cab", 2026, bloom, "2026-05-21"), true);
});

test("season boundaries, including a southern July–June season, follow seasonOf", () => {
  let doc = stage(block(-35), "cab", "Bloom", 2026);
  assert.equal(seasonOf("2026-08-01", -35), 2026);
  assert.equal(seasonOf("2026-03-01", -35), 2025);
  assert.equal(vigorDue(doc, "cab", 2026, bloom, "2026-08-01"), true);
  assert.equal(vigorDue(doc, "cab", 2025, bloom, "2026-03-01"), false);
  doc = budbreak(doc, "cab", "2026-06-01");
  const timed = { vigorPrompt: { stage: "Bloom" as const, daysAfterBudbreak: 5, veraisonRead: false } };
  doc = stage(doc, "cab", "Budbreak", 2026);
  assert.equal(vigorDue(doc, "cab", 2026, timed, "2026-09-01"), false);
  doc = budbreak(doc, "cab", "2026-09-01");
  assert.equal(vigorDue(doc, "cab", 2026, timed, "2026-09-05"), false);
  assert.equal(vigorDue(doc, "cab", 2026, timed, "2026-09-06"), true);
});

test("an older doc with no vigor array loads as an empty list and round-trips", () => {
  const seed = blankField({
    id: "f", name: "Block", rows: 1, vinesPerRow: 1, vineFt: 6, rowFt: 10, headlandFt: 0,
    lat: 34, lon: -120, weatherZip: null, now: "2026-01-01T00:00:00.000Z",
  });
  const raw = { ...seed } as FieldDoc;
  delete (raw as { vigor?: unknown }).vigor;
  const loaded = normalizeDoc(raw);
  assert.deepEqual(loaded.vigor, []);
  const photo = normalizeDoc({
    ...seed,
    vigor: [
      { id: "ok", varietalId: "cab", season: 2026, date: "2026-05-01", read: "bloom", vigor: "weak", tips: "nope", laterals: null, canopy: null, photos: ["data:image/jpeg;base64,aa", "nope"], note: "n", savedAt: "2026-05-01T00:00:00.000Z" },
      { id: "bad", varietalId: "cab", season: 2026, date: "2026-05-02", read: "bloom", vigor: "tall", photos: [], note: "", savedAt: "2026-05-02T00:00:00.000Z" },
    ],
  } as unknown as FieldDoc);
  assert.equal(photo.vigor.length, 1);
  assert.equal(photo.vigor[0].vigor, "weak");
  assert.equal(photo.vigor[0].tips, null);
  assert.deepEqual(photo.vigor[0].photos, ["data:image/jpeg;base64,aa"]);
  const junk = normalizeDoc({
    ...seed,
    vigor: [
      { id: "ok", varietalId: "cab", season: 2026, date: "2026-05-01", read: "bloom", vigor: "weak", photos: [], note: "", savedAt: "2026-05-01T00:00:00.000Z" },
      { id: "later", varietalId: "cab", season: 2026, date: "2026-05-03", read: "bloom", vigor: "medium", photos: ["data:image/jpeg;base64,bb"], note: "", savedAt: "2026-05-03T00:00:00.000Z" },
    ],
  } as unknown as FieldDoc);
  assert.equal(junk.vigor.length, 1);
  assert.equal(junk.vigor[0].id, "ok");
  assert.equal(junk.vigor[0].vigor, "medium");
  assert.deepEqual(junk.vigor[0].photos, ["data:image/jpeg;base64,bb"]);
  const back = fieldFromJson(fieldToJson(junk), "2026-06-01T00:00:00.000Z");
  assert.equal(back.ok, true);
  if (back.ok) assert.equal(back.doc.vigor[0].vigor, "medium");
  const kept = keepVigorPrompt({ ...DEFAULT_SETTINGS, vigorPrompt: undefined }, {
    vigorPrompt: { stage: "Bloom", daysAfterBudbreak: 12, veraisonRead: true },
  });
  assert.equal(kept.vigorPrompt?.daysAfterBudbreak, 12);
  assert.equal(kept.vigorPrompt?.veraisonRead, true);
});

test("the whole-field chip counts due varietals, then done of total", () => {
  let doc = stage(block(), "cab", "Bloom", 2026);
  doc = stage(doc, "psy", "Budbreak", 2026);
  assert.equal(testChips(doc, "field", 2026, { soilRetestYears: null, today: "2026-05-20" }).find((chip) => chip.id === "vigor")?.sub, "1 due");
  assert.equal(testChips(doc, "psy", 2026, { soilRetestYears: null, today: "2026-05-20" }).find((chip) => chip.id === "vigor")?.sub, "at bloom");
  doc = step(doc, {
    id: "u", fieldId: "f", type: "vigor.upsert", baseVersion: 0,
    record: record({ id: "a", varietalId: "cab", read: "bloom", vigor: "weak" }),
  });
  assert.equal(vigorScopeChip(doc, "field", 2026, bloom, "2026-05-20").sub, "1 of 2");
  doc = stage(doc, "psy", "Bloom", 2026);
  doc = step(doc, {
    id: "u2", fieldId: "f", type: "vigor.upsert", baseVersion: 0,
    record: record({ id: "b", varietalId: "psy", read: "bloom", vigor: "medium" }),
  });
  assert.equal(vigorScopeChip(doc, "field", 2026, bloom, "2026-05-20").sub, "2 of 2");
});

test("a stage Data shows is due when it was migrated or tagged with another season", () => {
  let doc = block();
  doc.varietals = doc.varietals.map((item) => item.id === "cab"
    ? { ...item, stage: { name: "Veraison", season: 2027, setAt: "2026-08-01T00:00:00.000Z", setBy: "migration" as const } }
    : item);
  assert.equal(stageOf(doc, "cab"), "Veraison");
  assert.equal(vigorDue(doc, "cab", 2026, bloom, "2026-11-09"), true);
  assert.equal(vigorScopeChip(doc, "cab", 2026, bloom, "2026-11-09").sub, "due now");
  doc.varietals = doc.varietals.map((item) => item.id === "cab"
    ? { ...item, stage: { name: "Veraison", season: 2024, setAt: "2024-08-01T00:00:00.000Z", setBy: "user" as const } }
    : item);
  assert.equal(stageOf(doc, "cab"), "Veraison");
  assert.equal(doc.varietals.find((item) => item.id === "cab")?.stage?.season, 2024);
  assert.equal(vigorDue(doc, "cab", 2026, bloom, "2026-11-09"), true);
  doc.varietals = doc.varietals.map((item) => item.id === "cab"
    ? { ...item, stage: { name: "Budbreak", season: 2024, setAt: "2024-03-01T00:00:00.000Z", setBy: "migration" as const } }
    : item);
  assert.equal(stageOf(doc, "cab"), "Budbreak");
  assert.equal(vigorDue(doc, "cab", 2026, bloom, "2026-11-09"), false);
});

test("the sample book Data shows past Bloom is due, and a day count still waits for budbreak", () => {
  const doc = makeBlockSample("2026-11-09T15:00:00.000Z");
  const today = "2026-11-09";
  const shown: Record<string, string> = { Cabernet: "Veraison", "Petite Syrah": "Lag", Carignan: "Set", "Petite Verdot": "Bloom" };
  const before = seasonTable(doc, "field", 2026);
  for (const item of doc.varietals) {
    assert.equal(item.stage, undefined, item.name);
    assert.equal(varietalDisplayStage(doc, item.id), shown[item.name], item.name);
    assert.equal(vigorDue(doc, item.id, 2026, bloom, today), true, item.name);
    assert.equal(vigorQueueLine(doc, item.id, 2026, bloom, today), "due now");
    assert.equal(vigorDue(doc, item.id, 2026, days, today), false, item.name);
  }
  const cab = doc.varietals.find((item) => item.name === "Cabernet")!;
  assert.equal(vigorScopeChip(doc, "field", 2026, bloom, today).sub, "4 due");
  assert.equal(vigorScopeChip(doc, cab.id, 2026, bloom, today).sub, "due now");
  assert.equal(vigorCardLine(doc, cab.id, 2026, bloom, today), "Cabernet · Bloom");
  assert.deepEqual(seasonTable(doc, "field", 2026), before);
});
