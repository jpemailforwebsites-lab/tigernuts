import assert from "node:assert/strict";
import test from "node:test";
import { GRAPE_PACK, type CropPack } from "./crop-pack.ts";
import { normalizeDoc } from "./doc.ts";
import { applyOp, summarizeOp } from "./ops.ts";
import { makeBlockSample } from "./sample.ts";
import { acceptSuggestion, addReading, readBook, seedSample, writeBook } from "./soil-status.ts";
import { testLogEntries, testLogId } from "./test-log.ts";
import type { FieldDoc, Op, SoilEntry } from "./types.ts";

const TODAY = "2026-11-01";
const NOW = "2026-11-01T12:00:00.000Z";

function memWindow() {
  const store = new Map<string, string>();
  const win = Object.assign(new EventTarget(), {
    localStorage: {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => void store.set(key, value),
      removeItem: (key: string) => void store.delete(key),
    },
  });
  (globalThis as { window?: unknown }).window = win;
}

function fresh(): FieldDoc {
  memWindow();
  const created = makeBlockSample(NOW);
  const result = applyOp(null, { id: "c", fieldId: created.id, type: "field.create", doc: created, baseVersion: 0 });
  assert.equal(result.ok, true);
  return (result as { doc: FieldDoc }).doc;
}

/** What field-app does on the fv-soil signal: one soil.upsert per missing row. */
function sync(doc: FieldDoc, pack: CropPack = GRAPE_PACK): { doc: FieldDoc; ops: Op[] } {
  const ops: Op[] = testLogEntries(doc, readBook(), TODAY, pack).map((entry, i) => ({ id: `op-${i}`, fieldId: doc.id, type: "soil.upsert", entry, baseVersion: doc.version }));
  let next = doc;
  for (const op of ops) {
    const result = applyOp(next, op);
    assert.equal(result.ok, true, (result as { reason?: string }).reason);
    next = (result as { doc: FieldDoc }).doc;
  }
  return { doc: next, ops };
}

const testRows = (doc: FieldDoc) => doc.soils.filter((entry) => entry.testId);

test("LT2 addReading writes one soil.upsert test-<readingId> that names the test, reading and caps", () => {
  let doc = fresh();
  addReading({ fieldId: doc.id, zoneId: "", side: "soil", element: "K", value: 40, method: "Kit", date: TODAY, test: "kit", lockedLab: false });
  const reading = readBook().readings.at(-1)!;
  const run = sync(doc);
  doc = run.doc;
  assert.equal(run.ops.length, 1);
  const row = testRows(doc)[0]!;
  assert.equal(row.id, testLogId(reading.id));
  assert.equal(row.id, `test-${reading.id}`);
  assert.equal(row.testId, reading.id);
  assert.equal(row.test, "kit");
  assert.equal(row.method, "Kit");
  assert.equal(row.element, "K");
  assert.equal(row.value, 40);
  assert.equal(row.kind, "soil");
  assert.equal(row.route, "soil");
  assert.equal(row.capBefore, 1);
  assert.equal(row.capAfter, 1);
  assert.equal(row.note, "cap x1 to x1");
  assert.equal(summarizeOp(run.ops[0]!), "Logged test K · cap x1 to x1");
});

test("LT2 a second run writes no duplicate", () => {
  let doc = fresh();
  addReading({ fieldId: doc.id, zoneId: "", side: "plant", element: "N", value: 900, method: "Meter", date: TODAY, test: "nitrate", lockedLab: false });
  doc = sync(doc).doc;
  const again = sync(doc);
  assert.equal(again.ops.length, 0);
  assert.equal(testRows(again.doc).length, 1);
  assert.equal(testRows(again.doc)[0]!.kind, "petiole");
  assert.equal(testRows(again.doc)[0]!.route, "foliar");
});

test("LT2 a suggested reading is not logged until accepted; accept logs it with the new value", () => {
  let doc = fresh();
  addReading({ fieldId: doc.id, zoneId: "", side: "soil", element: "P", value: 90, method: "Kit", date: TODAY, test: "kit", lockedLab: true });
  const reading = readBook().readings.at(-1)!;
  assert.equal(reading.status, "suggested");
  doc = sync(doc).doc;
  assert.equal(testRows(doc).length, 0);
  acceptSuggestion(reading.id);
  const accepted = readBook().readings.find((item) => item.id === reading.id)!;
  doc = sync(doc).doc;
  assert.equal(testRows(doc).length, 1);
  assert.equal(testRows(doc)[0]!.value, accepted.value);
});

test("LT2 a rewritten value upserts the same id, not a new row", () => {
  let doc = fresh();
  addReading({ fieldId: doc.id, zoneId: "", side: "soil", element: "K", value: 40, method: "Kit", date: TODAY, test: "kit", lockedLab: false });
  doc = sync(doc).doc;
  const book = readBook();
  const reading = book.readings.at(-1)!;
  reading.value = 55;
  writeBook(book);
  const run = sync(doc);
  assert.equal(run.ops.length, 1);
  assert.equal(testRows(run.doc).length, 1);
  assert.equal(testRows(run.doc)[0]!.id, `test-${reading.id}`);
  assert.equal(testRows(run.doc)[0]!.value, 55);
});

test("LT2 a test that moves the Cap logs the cap before and after (stub Excess band)", () => {
  let doc = fresh();
  const pack: CropPack = structuredClone(GRAPE_PACK);
  pack.cap.category_bands = { ...pack.cap.category_bands, K: [{ cat: "Excess", from: 50, to: Number.POSITIVE_INFINITY }] };
  addReading({ fieldId: doc.id, zoneId: "", side: "soil", element: "K", value: 80, method: "Kit", date: TODAY, test: "kit", lockedLab: false });
  const run = sync(doc, pack);
  doc = run.doc;
  const row = testRows(doc)[0]!;
  assert.equal(row.capBefore, 1);
  assert.equal(row.capAfter, 0);
  assert.equal(row.note, "cap x1 to x0");
  assert.equal(summarizeOp(run.ops[0]!), "Logged test K · cap x1 to x0");
});

test("LT2 test-log fields survive cleanSoil and a doc reload; plain samples stay plain", () => {
  let doc = fresh();
  addReading({ fieldId: doc.id, zoneId: doc.varietals[0]!.id, side: "soil", element: "K", value: 40, method: "Lab", date: TODAY, test: "lab", lockedLab: false });
  doc = sync(doc).doc;
  const plain: SoilEntry = { id: "plain", date: TODAY, kind: "soil", varietalId: "", lab: "Valley lab", note: "" };
  doc = (applyOp(doc, { id: "p", fieldId: doc.id, type: "soil.upsert", entry: plain, baseVersion: doc.version }) as { doc: FieldDoc }).doc;
  const reloaded = normalizeDoc(JSON.parse(JSON.stringify(doc)));
  const row = testRows(reloaded)[0]!;
  assert.equal(row.varietalId, doc.varietals[0]!.id);
  assert.deepEqual(
    { testId: row.testId, test: row.test, method: row.method, element: row.element, value: row.value, route: row.route, capBefore: row.capBefore, capAfter: row.capAfter },
    { testId: testRows(doc)[0]!.testId, test: "lab", method: "Lab", element: "K", value: 40, route: "soil", capBefore: 1, capAfter: 1 },
  );
  assert.deepEqual(reloaded.soils.find((item) => item.id === "plain"), plain);
});

test("LT2 sample field: every seeded reading gets a test log; soil side Soil, plant side Foliar", () => {
  let doc = fresh();
  seedSample(doc.id, TODAY);
  const readings = readBook().readings.filter((item) => item.fieldId === doc.id && item.status !== "suggested" && item.status !== "skipped");
  assert.ok(readings.length >= 11);
  doc = sync(doc).doc;
  const rows = testRows(doc);
  assert.equal(rows.length, readings.length);
  assert.equal(rows.filter((row) => row.kind === "soil").length, readings.filter((item) => item.side === "soil").length);
  assert.equal(rows.filter((row) => row.kind === "petiole").length, readings.filter((item) => item.side === "plant").length);
  for (const reading of readings) assert.ok(rows.some((row) => row.id === `test-${reading.id}` && row.value === reading.value), reading.id);
  for (const row of rows) assert.equal(isFinite(row.capBefore!) && isFinite(row.capAfter!), true);
  // Applied does not move: test logs carry no nutrients.
  assert.equal(doc.fertilizers.length, 1);
  assert.equal(doc.sprays.length, 1);
  assert.equal(sync(doc).ops.length, 0);
});
