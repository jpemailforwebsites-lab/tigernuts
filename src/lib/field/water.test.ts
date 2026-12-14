import assert from "node:assert/strict";
import test from "node:test";
import { blankField } from "./doc.ts";
import { applyOp } from "./ops.ts";
import { makeSample } from "./sample.ts";
import { freshVarietal, varietalIssues } from "./season.ts";
import type { FieldDoc, Op, Schedule, Valve, WaterRun } from "./types.ts";
import { formatFixed } from "./math.ts";
import {
  applicationInHr,
  demandGalPerVine,
  galPerVineDay,
  hoursToMeet,
  kcFor,
  monthInRange,
  nominalGph,
  parseOpenMeteo,
  perVineInHr,
  plannedMinutes,
  precipInches,
  rainPeak,
  runGallons,
  runGalPerVine,
  scheduleOn,
  seasonStart,
  settingsOn,
  stageForMonth,
  sumGalPerVine,
  valveApplicationInHr,
  varietalGalPerVine,
  vinesOnValve,
  readDripPair,
} from "./water.ts";
import { setLocaleForTests } from "../../i18n/runtime.ts";
import { kmhToMph, lToGal } from "../../i18n/measure.ts";

function grid(): FieldDoc {
  const doc = blankField({
    id: "f1",
    name: "North",
    rows: 2,
    vinesPerRow: 4,
    vineFt: 3,
    rowFt: 8,
    headlandFt: 12,
    lat: null,
    lon: null,
    weatherZip: null,
    now: "2026-03-01T00:00:00.000Z",
  });
  doc.states = doc.states.map(() => "live");
  return doc;
}

function valve(partial?: Partial<Valve>): Valve {
  return {
    id: "v1",
    name: "Set A",
    color: "#7d9a78",
    notes: "",
    deletedAt: null,
    settings: [{ emitters: 1, gph: 0.5, from: "2026-01-01" }],
    ...partial,
  };
}

test("one emitter at 0.5 gph on 3 by 8 ft is 0.033 in/hr", () => {
  const inches = perVineInHr(1, 0.5, 3, 8);
  assert.ok(inches != null);
  assert.equal(formatFixed(inches, 3), "0.033");
  assert.ok(Math.abs(inches - (0.5 * 1.6046) / 24) < 1e-12);
  const doc = grid();
  doc.valves = [valve()];
  doc.valveIds = doc.valveIds.map(() => "v1");
  const rate = valveApplicationInHr(doc, doc.valves[0], "2026-06-01");
  assert.equal(formatFixed(rate ?? 0, 3), "0.033");
  assert.equal(applicationInHr(nominalGph(doc, doc.valves[0], "2026-06-01"), 8 * 3 * 8)?.toFixed(6), rate?.toFixed(6));
});

test("nominal flow counts dead and vacant field spaces and skips black", () => {
  const doc = grid();
  doc.states[0] = "dead";
  doc.states[1] = "baby";
  doc.states[2] = "vacant";
  doc.states[3] = "black";
  doc.edges[1] = { start: 1, end: 0, startLocked: false, endLocked: false };
  doc.valves = [valve({ settings: [{ emitters: 2, gph: 0.5, from: "2026-01-01" }] })];
  doc.valveIds = doc.valveIds.map((_, index) => (index < 4 ? "v1" : ""));
  assert.equal(vinesOnValve(doc, "v1").planted, 2);
  assert.equal(nominalGph(doc, doc.valves[0], "2026-06-01"), 3);
});

test("dated settings stay with the run and cannot move backward", () => {
  const doc = grid();
  doc.valves = [
    valve({
      settings: [
        { emitters: 1, gph: 0.5, from: "2026-01-01" },
        { emitters: 2, gph: 1, from: "2026-06-01" },
      ],
    }),
  ];
  assert.equal(settingsOn(doc.valves[0], "2026-05-01").gph, 0.5);
  assert.equal(settingsOn(doc.valves[0], "2026-06-01").emitters, 2);
  const early: WaterRun = { id: "r1", valveId: "v1", date: "2026-05-01", time: "05:00", minutes: 60, status: "ran", note: "" };
  assert.equal(runGalPerVine(doc.valves[0], early), 0.5);
  const skipped: WaterRun = { ...early, id: "r2", status: "skipped" };
  assert.equal(runGalPerVine(doc.valves[0], skipped), 0);
  assert.equal(runGallons(doc, doc.valves[0], skipped), 0);
  doc.valveIds = doc.valveIds.map(() => "v1");
  const back: Op = {
    id: "p",
    fieldId: doc.id,
    type: "valve.patch",
    valveId: "v1",
    baseVersion: 0,
    settings: { emitters: 4, gph: 1, from: "2026-03-01" },
  };
  assert.equal(applyOp(doc, back).ok, false);
  const same: Op = {
    ...back,
    id: "p2",
    settings: { emitters: 2, gph: 0.75, from: "2026-06-01" },
  };
  const replaced = applyOp(doc, same);
  assert.equal(replaced.ok, true);
  if (!replaced.ok) return;
  assert.equal(settingsOn(replaced.doc.valves[0], "2026-06-01").gph, 0.75);
  assert.equal(replaced.doc.valves[0].settings.length, 2);
});

test("runs record, edit, delete, and survive valve removal", () => {
  const doc = grid();
  doc.valves = [valve()];
  doc.valveIds[0] = "v1";
  const run: WaterRun = { id: "r1", valveId: "v1", date: "2026-04-02", time: "06:15", minutes: 30, status: "ran", note: "rain" };
  const added = applyOp(doc, { id: "a", fieldId: doc.id, type: "run.upsert", baseVersion: 0, run });
  assert.equal(added.ok, true);
  if (!added.ok) return;
  assert.equal(runGallons(added.doc, added.doc.valves[0], run), nominalGph(added.doc, added.doc.valves[0], run.date) * 0.5);
  const edited = applyOp(added.doc, {
    id: "b",
    fieldId: doc.id,
    type: "run.upsert",
    baseVersion: 0,
    run: { ...run, minutes: 45, status: "skipped" },
  });
  assert.equal(edited.ok, true);
  if (!edited.ok) return;
  assert.equal(edited.doc.runs[0].minutes, 45);
  assert.equal(edited.doc.runs[0].status, "skipped");
  const removed = applyOp(edited.doc, { id: "c", fieldId: doc.id, type: "entity.delete", kind: "valve", entityId: "v1", baseVersion: 0 });
  assert.equal(removed.ok, true);
  if (!removed.ok) return;
  assert.equal(removed.doc.runs.length, 1);
  assert.equal(removed.doc.valveIds[0], "");
  const again = applyOp(removed.doc, { id: "d", fieldId: doc.id, type: "run.delete", baseVersion: 0, runId: "missing" });
  assert.equal(again.ok, true);
  const blocked = applyOp(removed.doc, {
    id: "e",
    fieldId: doc.id,
    type: "run.upsert",
    baseVersion: 0,
    run: { ...run, id: "r2" },
  });
  assert.equal(blocked.ok, false);
  const names = applyOp(doc, {
    id: "n",
    fieldId: doc.id,
    type: "valve.create",
    baseVersion: 0,
    valve: valve({ id: "v2", name: "set a" }),
    cells: [{ r: 1, v: 2, before: "" }],
  });
  assert.equal(names.ok, false);
});

test("varietal gallons weight each valve and count dead vines", () => {
  const doc = grid();
  doc.states[0] = "dead";
  doc.valves = [
    valve(),
    valve({ id: "v2", name: "Set B", settings: [{ emitters: 1, gph: 1, from: "2026-01-01" }] }),
  ];
  doc.varietals = [freshVarietal({ id: "g", name: "Grenache", color: "#6e7f99", berry: "red" })];
  doc.valveIds = ["v1", "v1", "v2", "v2", "", "", "", ""];
  doc.varietalIds = ["g", "g", "g", "g", "", "", "", ""];
  const runs: WaterRun[] = [
    { id: "a", valveId: "v1", date: "2026-05-01", time: "05:00", minutes: 60, status: "ran", note: "" },
    { id: "b", valveId: "v2", date: "2026-05-02", time: "05:00", minutes: 60, status: "ran", note: "" },
    { id: "c", valveId: "v2", date: "2026-05-03", time: "05:00", minutes: 60, status: "skipped", note: "" },
  ];
  const gal = varietalGalPerVine(doc, "g", runs);
  assert.ok(gal != null);
  assert.ok(Math.abs(gal - (2 * 0.5 + 2 * 1) / 4) < 1e-12);
  assert.equal(sumGalPerVine(doc, "v1", runs), 0.5);
});

test("season, schedule, and ET demand follow the published factors", () => {
  assert.equal(seasonStart("2026-03-02", "01-01"), "2026-01-01");
  assert.equal(seasonStart("2026-02-01", "03-01"), "2025-03-01");
  assert.equal(stageForMonth(1), "dormant");
  assert.equal(stageForMonth(3), "bud");
  assert.equal(stageForMonth(7), "veraison");
  assert.equal(stageForMonth(10), "post");
  const doc = makeSample();
  assert.equal(kcFor(doc.water, "2026-07-15"), 0.75);
  const canopy = kcFor({ ...doc.water, canopyPct: 50 }, "2026-07-15");
  assert.ok(Math.abs(canopy - 0.85) < 1e-12);
  const day = galPerVineDay(25.4, 0.6, 3, 8, 0.9);
  assert.ok(day != null);
  assert.ok(Math.abs(day - (0.6 * 0.6234 * 3 * 8) / 0.9) < 1e-12);
  const hours = hoursToMeet(day, 1, 0.5);
  assert.ok(hours != null);
  assert.ok(Math.abs(hours - day / 0.5) < 1e-12);
  const demand = demandGalPerVine(doc, doc.water, [
    { date: "2026-07-15", et0Mm: 25.4, precipMm: 0 },
    { date: "2026-07-16", et0Mm: null, precipMm: 2 },
  ]);
  const one = galPerVineDay(25.4, 0.75, doc.vineFt, doc.rowFt, 0.9);
  assert.equal(demand, one);
  assert.equal(monthInRange(12, 11, 2), true);
  assert.equal(monthInRange(6, 11, 2), false);
  const schedule: Schedule = {
    id: "s",
    valveId: "sample-valve",
    monthFrom: 11,
    monthTo: 2,
    mode: "weekdays",
    weekdays: [0, 1, 2, 3, 4, 5, 6],
    everyN: 1,
    anchor: "2026-01-01",
    startTime: "05:30",
    minutes: 90,
    active: true,
    reason: "",
  };
  assert.equal(scheduleOn(schedule, "2026-12-15"), true);
  assert.equal(scheduleOn(schedule, "2026-06-15"), false);
  assert.equal(scheduleOn({ ...schedule, weekdays: [1], monthFrom: 1, monthTo: 12 }, "2026-03-02"), true);
  assert.equal(scheduleOn({ ...schedule, weekdays: [1], monthFrom: 1, monthTo: 12 }, "2026-03-03"), false);
  const every: Schedule = { ...schedule, mode: "every", everyN: 2, anchor: "2026-03-01", monthFrom: 1, monthTo: 12 };
  assert.equal(scheduleOn(every, "2026-03-01"), true);
  assert.equal(scheduleOn(every, "2026-03-02"), false);
  assert.equal(scheduleOn(every, "2026-03-03"), true);
  assert.equal(plannedMinutes([every], "sample-valve", "2026-03-01", "2026-03-03"), 180);
  const parsed = parseOpenMeteo({
    daily: { time: ["2026-10-01", "2026-10-02"], et0_fao_evapotranspiration: [4, null], precipitation_sum: [2, 0] },
  });
  assert.equal(parsed.length, 2);
  assert.ok(Math.abs(precipInches(2) - 2 / 25.4) < 1e-12);
  const peak = rainPeak(parsed, "2026-10-01");
  assert.equal(peak?.kind, "recorded");
  assert.ok((peak?.inches ?? 0) >= 0.05);
  const old = rainPeak(
    [{ date: "2026-09-20", et0Mm: 1, precipMm: 40 }, { date: "2026-10-02", et0Mm: 1, precipMm: 0 }],
    "2026-10-01",
  );
  assert.equal(old?.date, "2026-10-02");
  assert.equal(old?.kind, "forecast");
});

test("dripper flow 0 and 76 L/h accepted as gal/hr in es; 76.1 rejected; en 0 and 20", () => {
  const vine = (gph: number) => {
    const varietal = freshVarietal({ id: "v", name: "Syrah", color: "#6b2d3c" });
    varietal.gph = gph;
    return varietal;
  };
  setLocaleForTests("es");
  const zero = vine(0);
  assert.equal(varietalIssues(zero, []), null);
  assert.equal(zero.gph, 0);
  const at76 = vine(76);
  assert.equal(varietalIssues(at76, []), null);
  assert.equal(at76.gph, 20);
  const over = vine(76.1);
  assert.equal(varietalIssues(over, []), "El caudal del gotero va de 0 a 76 litros por hora.");
  assert.equal(readDripPair("1", "0").ok, false);
  assert.equal(readDripPair("1", "0,3").ok, false);
  const pair = readDripPair("1", "0,4");
  assert.equal(pair.ok, true);
  if (pair.ok && "gph" in pair) assert.ok(Math.abs(pair.gph - 0.1) < 1e-4);
  const pair76 = readDripPair("1", "76");
  assert.equal(pair76.ok, true);
  if (pair76.ok && "gph" in pair76) assert.equal(pair76.gph, 20);
  assert.equal(readDripPair("1", "76.1").ok, false);
  setLocaleForTests("en");
  const enZero = vine(0);
  assert.equal(varietalIssues(enZero, []), null);
  assert.equal(enZero.gph, 0);
  const enTwenty = vine(20);
  assert.equal(varietalIssues(enTwenty, []), null);
  assert.equal(enTwenty.gph, 20);
  assert.equal(varietalIssues(vine(20.1), []), "Dripper flow is from 0 to 20 gallons per hour.");
  assert.equal(readDripPair("1", "0").ok, false);
  const en20 = readDripPair("1", "20");
  assert.equal(en20.ok, true);
  if (en20.ok && "gph" in en20) assert.equal(en20.gph, 20);
  assert.equal(readDripPair("1", "20.1").ok, false);
  setLocaleForTests(null);
});

test("0,4 and 76 L/h on 0.1–20 pair accepted in es; 0,3 rejected; drippers 1/20 ok both; 0/21 rejected", () => {
  setLocaleForTests("es");
  const ok04 = readDripPair("1", "0,4");
  assert.equal(ok04.ok, true);
  if (ok04.ok && "gph" in ok04) assert.ok(Math.abs(ok04.gph - 0.1) < 1e-4);
  const ok76 = readDripPair("20", "76");
  assert.equal(ok76.ok, true);
  if (ok76.ok && "gph" in ok76) assert.equal(ok76.gph, 20);
  const bad03 = readDripPair("1", "0,3");
  assert.equal(bad03.ok, false);
  const bad0 = readDripPair("0", "1");
  assert.equal(bad0.ok, false);
  const bad21 = readDripPair("21", "1");
  assert.equal(bad21.ok, false);
  setLocaleForTests("en");
  const en1 = readDripPair("1", "0.1");
  assert.equal(en1.ok, true);
  const en20 = readDripPair("20", "20");
  assert.equal(en20.ok, true);
  setLocaleForTests(null);
});

test("emitter flow and spray volume convert liters in es; English gallons stay", () => {
  const doc = grid();
  doc.version = 1;
  doc.valves = [valve()];
  const spray = (volumeGal: number | null, windMph: number | null) => ({
    id: "sp",
    date: "2026-05-01",
    time: "06:00",
    product: "Sulfur",
    target: "",
    phiDays: 0,
    reiHours: 0,
    varietalId: "",
    note: "",
    volumeGal,
    windMph,
  });
  setLocaleForTests("es");
  try {
    const flow = applyOp(doc, {
      id: "flow",
      fieldId: doc.id,
      type: "valve.patch",
      valveId: "v1",
      baseVersion: 1,
      settings: { emitters: 1, gph: 3785, from: "2026-06-01" },
    });
    assert.equal(flow.ok, true);
    if (flow.ok) assert.ok(Math.abs(flow.doc.valves[0].settings.at(-1)!.gph - lToGal(3785)) < 1e-6);
    const over = applyOp(doc, {
      id: "flow2",
      fieldId: doc.id,
      type: "valve.patch",
      valveId: "v1",
      baseVersion: 1,
      settings: { emitters: 1, gph: 3785.1, from: "2026-06-02" },
    });
    assert.equal(over.ok, false);
    if (!over.ok) assert.equal(over.reason, "El caudal del emisor debe ser mayor que 0 y como máximo 3.785 L/h.");
    const saved = applyOp(doc, { id: "sp", fieldId: doc.id, type: "spray.upsert", baseVersion: 1, spray: spray(378500, 160) });
    assert.equal(saved.ok, true);
    if (saved.ok) {
      assert.ok(Math.abs((saved.doc.sprays[0]?.volumeGal ?? 0) - lToGal(378500)) < 1e-4);
      assert.ok(Math.abs((saved.doc.sprays[0]?.windMph ?? 0) - kmhToMph(160)) < 1e-6);
    }
    const tooMuch = applyOp(doc, { id: "sp2", fieldId: doc.id, type: "spray.upsert", baseVersion: 1, spray: spray(378500.1, null) });
    assert.equal(tooMuch.ok, false);
    if (!tooMuch.ok) assert.equal(tooMuch.reason, "El volumen es en litros de 0 a 378.500, o vacío.");
    const windBad = applyOp(doc, { id: "sp3", fieldId: doc.id, type: "spray.upsert", baseVersion: 1, spray: spray(null, 160.1) });
    assert.equal(windBad.ok, false);
    if (!windBad.ok) assert.equal(windBad.reason, "El viento es en km/h de 0 a 160, o vacío.");
  } finally {
    setLocaleForTests(null);
  }
  const enFlow = applyOp(doc, {
    id: "enflow",
    fieldId: doc.id,
    type: "valve.patch",
    valveId: "v1",
    baseVersion: 1,
    settings: { emitters: 1, gph: 1000, from: "2026-07-01" },
  });
  assert.equal(enFlow.ok, true);
  if (enFlow.ok) assert.equal(enFlow.doc.valves[0].settings.at(-1)!.gph, 1000);
  const enOver = applyOp(doc, {
    id: "enflow2",
    fieldId: doc.id,
    type: "valve.patch",
    valveId: "v1",
    baseVersion: 1,
    settings: { emitters: 1, gph: 1000.1, from: "2026-07-02" },
  });
  assert.equal(enOver.ok, false);
  if (!enOver.ok) assert.equal(enOver.reason, "Emitter flow must be above 0 and at most 1000 gal/hr.");
  const enVol = applyOp(doc, { id: "ensp", fieldId: doc.id, type: "spray.upsert", baseVersion: 1, spray: spray(100000, 100) });
  assert.equal(enVol.ok, true);
  if (enVol.ok) {
    assert.equal(enVol.doc.sprays[0]?.volumeGal, 100000);
    assert.equal(enVol.doc.sprays[0]?.windMph, 100);
  }
  const enVolBad = applyOp(doc, { id: "ensp2", fieldId: doc.id, type: "spray.upsert", baseVersion: 1, spray: spray(100000.1, null) });
  assert.equal(enVolBad.ok, false);
  if (!enVolBad.ok) assert.equal(enVolBad.reason, "Volume is gallons from 0 to 100,000, or blank.");
  const enWindBad = applyOp(doc, { id: "ensp3", fieldId: doc.id, type: "spray.upsert", baseVersion: 1, spray: spray(null, 100.1) });
  assert.equal(enWindBad.ok, false);
  if (!enWindBad.ok) assert.equal(enWindBad.reason, "Wind is miles per hour from 0 to 100, or blank.");
});
