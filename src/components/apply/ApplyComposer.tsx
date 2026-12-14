/**
 * Record one use. Preview does not write history.
 * Commit stores the full nutrient mass once, snapshots varietal shares, and deducts each product once.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { allocateSend } from "@/lib/stock/fefo";
import { onHand, openingCounted, type Lot, type Movement } from "@/lib/stock/ledger";
import { activeVarietals } from "@/lib/field/doc";
import { PLAN_NUTRIENTS, buildApplicationRecords, eventRecorded, formatPlanLb, nutrientEffect, planSoilWarnings, scopeSummary, sendPaceNotes, sendRecordId } from "@/lib/field/season-plan";
import { isChlorideProduct, SALTY_WARNING } from "@/lib/field/soil-class";
import { allocateTotal, sharesOf, type SplitRecipient } from "@/lib/field/apply-split";
import { formatFixed } from "@/lib/field/math";
import { acresToArea, areaSuffix, timeInZone } from "@/lib/field/units";
import { basisForProduct, type StockBottle } from "@/lib/field/stock";
import { capBlocksSend, capView, missingAnalysisBlocks, needsCopperPercent, readMceCu } from "@/lib/field/caps";
import { GRAMS_PER_LB } from "@/lib/field/grape-metrics";
import { enteredDensityToLbPerGal, weightUnitLabel } from "@/lib/field/liquid-density";
import { lastLicense, stampOnto, stampSendRecord, sendNoteWithUser } from "@/lib/field/send-record";
import { rainFreeLabel } from "@/lib/field/rei-phi";
import { rainFreeWarning, type SprayHour } from "@/lib/field/spray-window";
import { useGridForecast } from "@/components/field/use-forecast";
import type { BookSettings, FieldCaps, FieldDoc, NutrientVector, Op } from "@/lib/field/types";
import { seasonOf } from "@/lib/field/budget";
import type { Nutrient } from "@/lib/field/budget";
import { viewSeason, fieldStage, isDisplayStage, type DisplayStage } from "@/lib/field/phenology";
import { blockPlanStage, blockTimingStage, earliestNow, effectiveAge, isBaby, oneDecimal, ozNPerVine, ozVineText, productLb } from "@/lib/field/baby-block";
import { canConvert, convertMass, convertVolume, type MassUnit, type VolumeUnit } from "@/lib/units";
import { FoliarBudget } from "./FoliarBudget";
import { VarietalChips } from "@/components/field/varietal-chips";
import { APPLY_TIPS, TipsButton } from "@/components/field/tips-sheet";
import { PageTitle } from "@/components/field/page-title";
import { SetupFieldCard } from "@/components/field/setup-field-card";
import { commitSendPair, sendFromEntry } from "@/lib/field/send-log";
import { ShortfallBlock, type ShortItem } from "./ShortfallBlock";
import { readApplyScope, writeApplyScope } from "@/lib/field/apply-scope";
import { readApplyDraft, writeApplyDraft, type ApplyMethod } from "@/lib/field/apply-draft";
import { VIEW_ONLY } from "@/lib/field/write-gate";
import { tx } from "@/i18n/runtime";


function planStagesFor(field: FieldDoc, ids: readonly string[], season: number): Record<string, string> {
  const fieldNow = fieldStage(field, season);
  const targets = ids.length ? ids : activeVarietals(field).map((item) => item.id);
  const out: Record<string, string> = {};
  for (const id of targets) {
    const varietal = field.varietals.find((item) => item.id === id && !item.deletedAt);
    if (!varietal) continue;
    out[id] = blockPlanStage(varietal, season, fieldNow);
  }
  return out;
}

function ledgerAmount(bottle: StockBottle, movements: Movement[] | undefined): { amount: number; unit: string; kind: "mass" | "volume" } {
  const rows = movements ?? [];
  const raw = bottle.onHand * bottle.size;
  const base = bottle.form === "dry"
    ? { amount: raw, unit: bottle.unit, kind: "mass" as const }
    : bottle.unit === "qt"
      ? { amount: raw * 0.25, unit: "gal", kind: "volume" as const }
      : { amount: raw, unit: bottle.unit, kind: "volume" as const };
  if (!rows.some((row) => row.productId === bottle.id)) return base;
  return { ...base, amount: onHand(rows, bottle.id) };
}

/** Loaded quantity in the same unit allocateSend will draw. Null when the units cannot convert. */
function neededInStock(amount: number, fromUnit: string, stock: { unit: string; kind: "mass" | "volume" }): { amount: number; unit: string } | null {
  const from = fromUnit === "qt" ? "gal" : fromUnit;
  const qty = fromUnit === "qt" ? amount * 0.25 : amount;
  if (from === stock.unit) return { amount: qty, unit: stock.unit };
  if (stock.kind === "mass" && canConvert(from, stock.unit, "mass")) {
    return { amount: convertMass(qty, from as MassUnit, stock.unit as MassUnit), unit: stock.unit };
  }
  if (stock.kind === "volume" && canConvert(from, stock.unit, "volume")) {
    return { amount: convertVolume(qty, from as VolumeUnit, stock.unit as VolumeUnit), unit: stock.unit };
  }
  return null;
}

type Loaded = { id: string; qty: string };

export function ApplyComposer(props: {
  doc: FieldDoc | null;
  fields: FieldDoc[];
  bottles: StockBottle[];
  today: string;
  movements: Movement[];
  lots: Lot[];
  reiPhi: Record<string, { reiHours: number | null; phiDays: number | null; rainFreeHours?: number | null; epaRegNo?: string }>;
  onCommit: (op: Op) => { ok: boolean; reason?: string };
  onStock: (next: StockBottle[]) => void;
  onMoves: (moves: Movement[]) => void;
  settings: BookSettings;
  onFixBasis: (bottleId: string) => void;
  onFixCopper?: (bottleId: string) => void;
  onOpenProduct?: (productId: string) => void;
  zone?: string;
  applicatorName?: string;
  station?: { windMph?: number | null; windDir?: string | null; tempF?: number | null } | null;
  onNewField?: () => void;
  signedIn?: boolean;
  /** Set for a signed-in viewer. Tap explains why, and nothing is written. */
  writeBlocked?: string | null;
}) {
  const { doc } = props;
  const fieldId = doc?.id ?? "";
  const restored = fieldId ? readApplyScope(fieldId) : null;
  const [whole, setWhole] = useState(() => {
    const boot = readApplyDraft();
    if (boot.wholeForced) return true;
    return restored ? restored.whole : true;
  });
  const [picked, setPicked] = useState<string[]>(() => {
    const boot = readApplyDraft();
    if (boot.wholeForced) return [];
    return restored?.picked ?? [];
  });
  const [scopeField, setScopeField] = useState(fieldId);
  const [loaded, setLoaded] = useState<Loaded[]>(() => readApplyDraft().loaded);
  const [picker, setPicker] = useState(false);
  const [query, setQuery] = useState("");
  const [draftQty, setDraftQty] = useState<Record<string, string>>({});
  const [method, setMethod] = useState<ApplyMethod>(() => readApplyDraft().method);
  const [userNote, setUserNote] = useState("");
  const [message, setMessage] = useState("");
  const [densityFor, setDensityFor] = useState<string | null>(null);
  const [densityText, setDensityText] = useState("");
  const [looking, setLooking] = useState<DisplayStage | null>(null);
  const [ozText, setOzText] = useState("");
  const eventId = useRef("");

  useEffect(() => {
    if (!fieldId || fieldId === scopeField) return;
    const next = readApplyScope(fieldId);
    setWhole(next ? next.whole : true);
    setPicked(next ? [...next.picked] : []);
    setScopeField(fieldId);
  }, [fieldId, scopeField]);

  useEffect(() => {
    if (!fieldId || fieldId !== scopeField) return;
    const live = new Set(doc ? activeVarietals(doc).map((item) => item.id) : []);
    const pickedLive = picked.filter((id) => live.has(id));
    writeApplyScope(fieldId, { whole, picked: pickedLive });
  }, [fieldId, scopeField, whole, picked, doc]);

  useEffect(() => {
    const prev = readApplyDraft();
    writeApplyDraft({
      token: prev.token,
      fieldId,
      loaded,
      method,
      whole,
      picked,
      wholeForced: false,
    });
  }, [fieldId, loaded, method, whole, picked]);

  const mixKey = loaded.map((item) => `${item.id}:${item.qty}`).join("|");
  const scopeKey = `${fieldId ?? ""}|${whole ? "field" : picked.join(",")}|${method}`;
  const statusHold = useRef(false);
  const seenMix = useRef(mixKey);
  const seenScope = useRef(scopeKey);
  useEffect(() => {
    const mixChanged = seenMix.current !== mixKey;
    const scopeChanged = seenScope.current !== scopeKey;
    seenMix.current = mixKey;
    seenScope.current = scopeKey;
    if (!mixChanged && !scopeChanged) return;
    if (statusHold.current) {
      statusHold.current = false;
      return;
    }
    setMessage("");
  }, [mixKey, scopeKey]);

  const route = method === "foliar" ? "foliar" : "soil";
  const zone = props.zone || "America/Phoenix";
  const forecast = useGridForecast(doc?.lat ?? null, doc?.lon ?? null, zone);
  const sprayHours: SprayHour[] = forecast && (forecast.status === "ok" || forecast.status === "stale")
    ? forecast.hours.map((hour) => ({ at: hour.t, tempF: hour.f, windMph: hour.gust, wetBulbF: hour.wetBulbF, rainChancePct: hour.pop, rainIn: hour.pin, gustMph: hour.gustMph }))
    : [];
  const plannedAt = `${props.today}T${timeInZone(zone)}`;
  const varietals = doc ? activeVarietals(doc) : [];
  const chosen: SplitRecipient[] = !doc ? [] : whole ? [{
    key: `field:${doc.id}`,
    fieldId: doc.id,
    varietalId: "",
    name: scopeSummary(doc, "field").name || doc.name || "Field",
    acres: scopeSummary(doc, "field").acres,
  }] : picked.flatMap((id) => {
    const item = varietals.find((row) => row.id === id);
    if (!item) return [];
    return [{
      key: `var:${doc.id}:${id}`,
      fieldId: doc.id,
      varietalId: id,
      name: item.name,
      acres: scopeSummary(doc, id).acres,
    }];
  });
  const split = sharesOf(chosen);
  const noRecipient = !doc || (!whole && picked.length === 0);
  const salty = route === "soil" && !!doc && (whole || picked.length === 0 ? ["field"] : picked).some((id) => planSoilWarnings(doc, id).includes(SALTY_WARNING));

  const lines = useMemo(() => loaded.flatMap((item) => {
    const bottle = props.bottles.find((row) => row.id === item.id);
    const amount = Number(item.qty);
    if (!bottle || !(amount > 0)) return [];
    const stock = ledgerAmount(bottle, props.movements);
    const effect = nutrientEffect({
      form: bottle.form,
      unit: bottle.unit,
      amount,
      density: bottle.density,
      analysis: bottle.analysis,
      pkBasis: basisForProduct(bottle.pkBasis),
      route,
      mceCu: readMceCu(bottle),
    });
    return [{ bottle, amount, stock, effect, unit: bottle.unit }];
  }), [loaded, props.bottles, props.movements, route]);

  const mixShort: ShortItem[] = lines.flatMap((line) => {
    const converted = neededInStock(line.amount, line.bottle.unit, line.stock);
    if (!converted || !(converted.amount > line.stock.amount + 1e-6)) return [];
    return [{
      name: line.bottle.name,
      needed: converted.amount,
      onHand: line.stock.amount,
      short: converted.amount - line.stock.amount,
      unit: converted.unit,
    }];
  });

  const pendingByNutrient: Partial<Record<Nutrient, number>> = {};
  if (split.ok) {
    for (const line of lines) {
      for (const nutrient of PLAN_NUTRIENTS) {
        const raw = line.effect.nutrients[nutrient] ?? 0;
        if (raw > 0) pendingByNutrient[nutrient] = (pendingByNutrient[nutrient] ?? 0) + raw;
      }
    }
  }

  function toggleVarietal(id: string) {
    setWhole(false);
    setPicked((current) => current.includes(id) ? current.filter((item) => item !== id) : [...current, id]);
    touchDraft();
  }

  function setDesignation(next: "fertigation" | "broadcast" | "foliar") {
    const flip = (method === "foliar") !== (next === "foliar");
    setMethod(next);
    if (flip) touchDraft();
  }

  function touchDraft() {
    const id = eventId.current;
    if (!id) return;
    if (!props.fields.some((field) => eventRecorded(field, id))) eventId.current = "";
  }

  function openPicker() {
    const seed: Record<string, string> = {};
    for (const item of loaded) seed[item.id] = item.qty;
    setDraftQty(seed);
    setQuery("");
    setPicker(true);
  }

  function babyQty(bottleId: string, qty: string, text = ozText): string {
    if (!baby || !doc || !babyVarietal || route === "foliar") return qty;
    const bottle = props.bottles.find((row) => row.id === bottleId);
    const pct = bottle?.analysis.N ?? 0;
    const unit = (bottle?.unit || "").toLowerCase();
    if (unit !== "lb" && unit !== "lbs") return qty;
    const oz = Number(text);
    if (!bottle || !(pct > 0) || !(oz >= 0) || text.trim() === "") return qty;
    const vines = scopeSummary(doc, babyVarietal.id).vines;
    const lb = productLb(oz, vines, pct);
    if (lb == null) return qty;
    return oneDecimal(Math.round(lb * 10) / 10);
  }

  function applyOz(text: string) {
    setOzText(text);
    setLoaded((rows) => rows.map((row) => ({ ...row, qty: babyQty(row.id, row.qty, text) })));
  }

  function keepPicker() {
    const next = props.bottles.flatMap((bottle) => {
      if (salty && isChlorideProduct(bottle.name)) return [];
      const qty = baby && route !== "foliar" && (bottle.analysis.N ?? 0) > 0 && ozText.trim()
        ? babyQty(bottle.id, (draftQty[bottle.id] ?? "").trim())
        : (draftQty[bottle.id] ?? "").trim();
      return Number(qty) > 0 ? [{ id: bottle.id, qty }] : [];
    });
    setLoaded(next);
    setPicker(false);
    touchDraft();
  }

  function record() {
    if (props.writeBlocked) {
      setMessage(props.writeBlocked);
      return;
    }
    if (!doc) {
      setMessage("Open a field first.");
      return;
    }
    if (loaded.length === 0) {
      setMessage("Load at least one product and enter its quantity.");
      return;
    }
    if (salty && loaded.some((item) => isChlorideProduct(props.bottles.find((row) => row.id === item.id)?.name ?? ""))) {
      setMessage(SALTY_WARNING);
      return;
    }
    if (lines.length !== loaded.length) {
      setMessage("Enter a quantity for every loaded product.");
      return;
    }
    if (!split.ok) {
      setMessage(split.reason);
      return;
    }
    const blocked = lines.find((line) => {
      const stopping = line.effect.unresolved.filter((reason) => !reason.includes("stays off the plan"));
      if (stopping.length > 0) return true;
      return missingAnalysisBlocks(Object.keys(line.effect.nutrients).length, line.bottle);
    });
    if (blocked) {
      const stopping = blocked.effect.unresolved.filter((reason) => !reason.includes("stays off the plan"));
      setMessage(stopping[0] || blocked.effect.unresolved[0] || `${blocked.bottle.name} has no usable analysis or density. Nothing was recorded.`);
      return;
    }
    if (!eventId.current) eventId.current = crypto.randomUUID();
    const sendId = eventId.current;
    const probed = drawStock(props.movements, sendId, false);
    if (!probed.ok) {
      setMessage(`${probed.message} Nothing was recorded.`);
      return;
    }
    const methodName = route === "foliar" ? "Spray" : method === "fertigation" ? "Fertigation" : "Broadcast";
    const recipients = [...split.shares].sort((a, b) => Number(a.fieldId === doc.id) - Number(b.fieldId === doc.id));
    const weights = recipients.map((row) => row.share);
    const portions = lines.map((line) => {
      const columns = PLAN_NUTRIENTS.map((nutrient) => allocateTotal(line.effect.nutrients[nutrient] ?? 0, weights));
      const containers = allocateTotal(line.amount / (line.bottle.size || 1), weights);
      const quantities = allocateTotal(line.amount, weights);
      return recipients.map((_, index) => {
        const nutrients: NutrientVector = {};
        PLAN_NUTRIENTS.forEach((nutrient, nutrientIndex) => {
          const value = columns[nutrientIndex]?.[index] ?? 0;
          if (value > 0) nutrients[nutrient] = value;
        });
        return { nutrients, containers: containers[index] ?? 0, quantity: quantities[index] ?? 0 };
      });
    });
    let failed = "";
    const paired: ReturnType<typeof sendFromEntry>[] = [];
    recipients.forEach((recipient, recipientIndex) => {
      if (failed) return;
      const field = recipient.fieldId === doc.id ? doc : props.fields.find((item) => item.id === recipient.fieldId);
      if (!field) {
        failed = "A receiving field is not on this phone.";
        return;
      }
      const pendingLines = lines.flatMap((line, lineIndex) => {
        const id = sendRecordId(sendId, line.bottle.id, recipient.varietalId);
        if (field.fertilizers.some((row) => row.id === id) || field.sprays.some((row) => row.id === id)) return [];
        const portion = portions[lineIndex]?.[recipientIndex];
        return [{
          id: line.bottle.id,
          productId: line.bottle.id,
          product: line.bottle.name,
          nutrients: portion?.nutrients ?? {},
          containers: portion?.containers ?? 0,
          quantity: portion?.quantity ?? line.amount,
          reiHours: props.reiPhi[line.bottle.id]?.reiHours ?? 0,
          phiDays: props.reiPhi[line.bottle.id]?.phiDays ?? 0,
          amount: line.amount,
          unit: line.unit,
        }];
      });
      if (pendingLines.length === 0) return;
      const who = props.applicatorName?.trim() ?? "";
      const stamp = stampSendRecord({
        time: timeInZone(props.zone || "UTC"),
        method: methodName,
        applicator: who,
        license: lastLicense([...field.sprays, ...field.fertilizers], who),
        products: pendingLines.map((line) => ({
          epaRegNo: props.reiPhi[line.productId]?.epaRegNo ?? null,
          reiHours: props.reiPhi[line.productId]?.reiHours ?? null,
          phiDays: props.reiPhi[line.productId]?.phiDays ?? null,
        })),
        station: props.station ?? null,
      });
      const built = buildApplicationRecords({
        eventId: sendId,
        doc: field,
        route,
        date: props.today,
        varietalIds: recipient.varietalId ? [recipient.varietalId] : [],
        lines: pendingLines,
        planSeason: season,
        planStages: planStagesFor(field, recipient.varietalId ? [recipient.varietalId] : [], season),
      });
      if (!built.ok) {
        failed = built.reason;
        return;
      }
      const noteFor = (amount: number, unit: string) => sendNoteWithUser(
        `${methodName} · ${formatPlanLb(amount)} ${unit} total · ${recipient.name} ${formatFixed(recipient.acres, recipient.acres >= 10 ? 1 : 2)} ac · ${Math.round(recipient.share * 1000) / 10}%`,
        userNote,
      );
      for (const entry of built.fertilizers) {
        const source = pendingLines.find((line) => line.productId === entry.bottleId);
        const id = sendRecordId(sendId, entry.bottleId || source?.productId || entry.id, recipient.varietalId);
        const result = props.onCommit({
          id: `fert-${id}`,
          fieldId: field.id,
          type: "fert.upsert",
          entry: stampOnto({
            ...entry,
            id,
            varietalId: recipient.varietalId,
            note: noteFor(source?.amount ?? 0, source?.unit ?? ""),
          }, stamp),
          baseVersion: field.version,
        });
        if (!result.ok) failed = result.reason || "The application was not saved.";
        else paired.push(sendFromEntry(field.id, "soil", stampOnto({
          ...entry,
          id,
          varietalId: recipient.varietalId,
          note: noteFor(source?.amount ?? 0, source?.unit ?? ""),
        }, stamp), sendId));
      }
      for (const spray of built.sprays) {
        const source = pendingLines.find((line) => line.productId === spray.bottleId);
        const id = sendRecordId(sendId, spray.bottleId || source?.productId || spray.id, recipient.varietalId);
        const result = props.onCommit({
          id: `spray-${id}`,
          fieldId: field.id,
          type: "spray.upsert",
          spray: stampOnto({
            ...spray,
            id,
            varietalId: recipient.varietalId,
            target: methodName,
            note: noteFor(source?.amount ?? 0, source?.unit ?? ""),
          }, stamp),
          baseVersion: field.version,
        });
        if (!result.ok) failed = result.reason || "The application was not saved.";
        else paired.push(sendFromEntry(field.id, "foliar", stampOnto({
          ...spray,
          id,
          varietalId: recipient.varietalId,
          target: methodName,
          note: noteFor(source?.amount ?? 0, source?.unit ?? ""),
        }, stamp), sendId));
      }
    });
    if (failed) {
      setMessage(`${failed} The draft is still here. Send again to finish the same application.`);
      return;
    }
    const drawn = drawStock(props.movements, sendId, true);
    if (!drawn.ok) {
      setMessage(`${drawn.message} The application is saved. Send again to deduct stock. Nothing new was deducted.`);
      return;
    }
    if (paired.length) commitSendPair(paired, drawn.created);
    const fresh = new Set(drawn.created.filter((row) => row.type === "Used").map((row) => row.productId));
    if (drawn.created.length) props.onMoves(drawn.created);
    if (fresh.size) {
      props.onStock(props.bottles.map((bottle) => {
        if (!fresh.has(bottle.id)) return bottle;
        const line = lines.find((item) => item.bottle.id === bottle.id);
        if (!line) return bottle;
        const used = bottle.size > 0 ? line.amount / bottle.size : 0;
        return { ...bottle, onHand: Math.max(0, bottle.onHand - used), updatedAt: new Date().toISOString() };
      }));
    }
    statusHold.current = true;
    setMessage(`Recorded one ${methodName.toLowerCase()} for ${split.shares.map((row) => row.name).join(", ")}. Stock was deducted once.`);
    setLoaded([]);
    setUserNote("");
    eventId.current = "";
  }

  function drawStock(source: Movement[], sendId: string, keep: boolean): { ok: true; created: Movement[] } | { ok: false; message: string } {
    let ledger = source;
    const created: Movement[] = [];
    for (const line of lines) {
      if (ledger.some((row) => row.sourceId === sendId && row.productId === line.bottle.id && row.type === "Used")) continue;
      if (!ledger.some((row) => row.productId === line.bottle.id)) {
        const opening = openingCounted(line.bottle.id, line.stock.amount, line.stock.unit);
        ledger = [...ledger, opening];
        if (keep) created.push(opening);
      }
      const converted = neededInStock(line.amount, line.bottle.unit, line.stock);
      if (!converted) return { ok: false, message: `${line.bottle.name}: ${line.bottle.unit} does not convert to ${line.stock.unit}.` };
      const draw = allocateSend(line.bottle.id, converted.amount, converted.unit, sendId, props.lots, ledger);
      if (draw.short > 0) return { ok: false, message: `${line.bottle.name} is short ${formatPlanLb(draw.short)} ${converted.unit}.` };
      if (keep) created.push(...draw.movements);
      ledger = [...ledger, ...draw.movements];
    }
    return { ok: true, created };
  }

  const scopeIds = doc ? (whole ? activeVarietals(doc).map((item) => item.id) : picked) : [];
  const babyVarietal = doc && !whole && picked.length === 1 ? doc.varietals.find((item) => item.id === picked[0] && !item.deletedAt) ?? null : null;
  const babyCls = doc && babyVarietal ? effectiveAge(babyVarietal, viewSeason(doc, props.today)) : null;
  const baby = babyVarietal && babyCls && isBaby(babyCls) ? babyCls : null;
  const scopeAcres = !doc ? 0 : whole ? scopeSummary(doc, "field").acres : scopeIds.reduce((sum, id) => sum + scopeSummary(doc, id).acres, 0);
  const scopeArea = acresToArea(scopeAcres, props.settings.areaUnit);
  const scopeNames = !doc ? "" : whole ? "Whole field" : (scopeIds.length ? scopeIds.map((id) => scopeSummary(doc, id).name).filter(Boolean).join(", ") : "No varietal");
  const scopeText = !doc ? "" : baby && babyVarietal ? `${babyVarietal.name} · baby` : scopeNames ? `${scopeNames} · ${formatFixed(scopeArea, scopeArea >= 10 ? 1 : 2)} ${areaSuffix(props.settings.areaUnit)}` : "";
  const season = doc ? viewSeason(doc, props.today) : seasonOf(props.today, null);
  const fieldNow = doc ? fieldStage(doc, season) : "Dormant";
  const singleId = !whole && picked.length === 1 ? picked[0]! : "";
  const single = doc && singleId ? doc.varietals.find((item) => item.id === singleId && !item.deletedAt) ?? null : null;
  const scopedNow = single ? blockTimingStage(single, season, fieldNow) : (doc ? earliestNow(doc, season, fieldNow) : "Dormant");
  const nowStage: DisplayStage = isDisplayStage(scopedNow) ? scopedNow : "Dormant";
  const viewed = looking ?? nowStage;
  function onView(stage: DisplayStage) {
    setLooking((current) => {
      const active = current ?? nowStage;
      if (stage === active || stage === nowStage) return null;
      return stage;
    });
  }
  const shown = props.bottles.filter((bottle) => bottle.name.toLowerCase().includes(query.trim().toLowerCase()));
  const paceNotes = doc && !noRecipient
    ? sendPaceNotes(doc, whole ? "field" : picked, season, route, nowStage, pendingByNutrient)
    : [];
  const capPending = lines.flatMap((line) => {
    const cu = route === "foliar" ? (line.effect.nutrients.Cu ?? 0) : (line.effect.nutrients.Cu ?? 0) * GRAMS_PER_LB;
    const b = route === "foliar" ? (line.effect.nutrients.B ?? 0) : (line.effect.nutrients.B ?? 0) * GRAMS_PER_LB;
    return cu > 0 || b > 0 ? [{ product: line.bottle.name, route, cuG: cu, bG: b }] : [];
  });
  const capScope = !doc || whole ? "field" as const : picked;
  const tankLines = doc ? (["Cu", "B"] as const).flatMap((element) => {
    const view = capView({
      doc,
      bottles: props.bottles,
      element,
      scope: capScope,
      asOf: props.today,
      stage: nowStage,
      pending: capPending.flatMap((row) => {
        const grams = element === "Cu" ? row.cuG : row.bG;
        return grams > 0 ? [{ product: row.product, route, grams }] : [];
      }),
    });
    return view.tankText ? [view.tankText] : [];
  }) : [];
  const tankSummary = loaded.flatMap((item) => {
    const bottle = props.bottles.find((row) => row.id === item.id);
    return bottle && Number(item.qty) > 0 ? [`${bottle.name} ${item.qty} ${bottle.unit}`] : [];
  }).join(" · ");

  if (!doc) {
    return <SetupFieldCard title={tx("Apply")} onNewField={props.onNewField} signedIn={props.signedIn} />;
  }

  return (
    <section className="ap-page" aria-label={tx("Apply")}>
      <header className="ap-head">
        <div className="fb-title">
          <PageTitle>{tx("Apply")}</PageTitle>
          {scopeText ? <p className="fb-scope">{scopeText}</p> : null}
        </div>
        <TipsButton tab="Apply" tips={APPLY_TIPS} />
      </header>
      <div className="ap-selects">
        <div className="ap-method" role="group" aria-label={tx("Send as")}>
          <button type="button" className={method === "fertigation" ? "is-on" : ""} onClick={() => setDesignation("fertigation")}>{tx("Fertigation")}</button>
          <button type="button" className={method === "broadcast" ? "is-on" : ""} onClick={() => setDesignation("broadcast")}>{tx("Broadcast")}</button>
          <button type="button" className={method === "foliar" ? "is-on" : ""} onClick={() => setDesignation("foliar")}>{tx("Foliar")}</button>
        </div>
        {doc ? (
          <VarietalChips
            doc={doc}
            mode="multi"
            selected={whole ? "field" : picked}
            onSelect={(id) => {
              if (id === "field") {
                setWhole(true);
                setPicked([]);
                touchDraft();
              } else toggleVarietal(id);
            }}
          />
        ) : null}
      </div>
      {doc ? (
        <FoliarBudget
          kind="soil"
          designation={route}
          doc={doc}
          scope={whole ? "field" : picked}
          varietalIds={scopeIds}
          acres={scopeAcres}
          today={props.today}
          season={season}
          pending={pendingByNutrient}
          viewed={viewed}
          nowStage={nowStage}
          onView={onView}
          bottles={props.bottles}
          capPending={capPending}
          onSaveCaps={(caps: FieldCaps) => {
            props.onCommit({ id: crypto.randomUUID(), fieldId: doc.id, type: "field.meta", baseVersion: doc.version, patch: { caps } });
          }}
        />
      ) : null}
      {picker ? (
        <div className="ap-picker" aria-label={tx("Load stock")}>
          <div className="ap-picker-head">
            <button type="button" onClick={() => setPicker(false)}>{tx("Back")}</button>
            <h2>{tx("Load stock")}</h2>
          </div>
          <input className="ap-input" aria-label={tx("Search stock")} placeholder={tx("Search stock")} value={query} onChange={(event) => setQuery(event.target.value)} />
          <p className="ap-meta">{tx("All cabinets. Each product keeps its own unit.")}</p>
          {salty ? <p className="ap-meta">{SALTY_WARNING}</p> : null}
          <div className="sp-list">
            {shown.map((bottle) => {
              const stock = ledgerAmount(bottle, props.movements);
              const qty = draftQty[bottle.id] ?? "";
              const blocked = salty && isChlorideProduct(bottle.name);
              return (
                <label key={bottle.id} className="ap-product">
                  <span style={{ flex: 1 }}>
                    <b>{bottle.name}</b>
                    <span className="ap-meta">{blocked ? SALTY_WARNING : `${formatPlanLb(stock.amount)} ${stock.unit} on hand`}</span>
                  </span>
                  <input className="ap-input" style={{ width: 84 }} inputMode="decimal" aria-label={`${bottle.name} quantity`} placeholder="0" value={blocked ? "" : qty} disabled={blocked} onChange={(event) => setDraftQty({ ...draftQty, [bottle.id]: event.target.value })} />
                  <span className="ap-meta">{bottle.unit}</span>
                </label>
              );
            })}
          </div>
          <div className="ap-actions">
            <button type="button" className="ap-primary" onClick={keepPicker}>{tx("Add to mix")}</button>
          </div>
        </div>
      ) : (
        <>
          <div className="ap-block">
            <div className="ap-block-head"><b>{tx("Stock mix")}</b>{baby ? <span> · {method === "fertigation" ? "Fertigation" : method === "broadcast" ? "Broadcast" : "Foliar"}</span> : null}{loaded.length ? <button type="button" onClick={openPicker}>{tx("Edit")}</button> : null}</div>
            {baby && route !== "foliar" && babyVarietal ? (
              <label className="ap-meta">
                {tx("oz N per vine")}
                <input className="ap-input" inputMode="decimal" aria-label={tx("Ounces of nitrogen per vine")} placeholder="0.25" value={ozText} onChange={(event) => applyOz(event.target.value)} />
              </label>
            ) : null}
            {loaded.length === 0 ? <p className="ap-meta">{tx("No products loaded")}</p> : loaded.map((item) => {
              const bottle = props.bottles.find((row) => row.id === item.id);
              if (!bottle) return null;
              const needsBasis = (bottle.analysis.P > 0 || bottle.analysis.K > 0) && basisForProduct(bottle.pkBasis) === "unknown";
              const amount = Number(item.qty);
              const stock = ledgerAmount(bottle, props.movements);
              const converted = amount > 0 ? neededInStock(amount, bottle.unit, stock) : null;
              const shortBy = converted && converted.amount > stock.amount + 1e-6 ? converted.amount - stock.amount : 0;
              return (
              <div key={item.id} className="ap-loaded">
                <span>
                  <b>{bottle.name}</b>
                  <small>{bottle.unit}{rainFreeLabel(props.reiPhi[item.id]?.rainFreeHours)}</small>
                  {baby && babyVarietal && (bottle.analysis.N ?? 0) > 0 && (bottle.unit || "").toLowerCase().startsWith("lb") ? <small>{ozVineText(ozNPerVine(Number(item.qty), bottle.analysis.N ?? 0, scopeSummary(doc!, babyVarietal.id).vines))} {tx("oz N/vine ·")} {scopeSummary(doc!, babyVarietal.id).vines} {tx("vines ·")} {item.qty} lb</small> : null}
                  {(() => {
                    const rainFree = props.reiPhi[item.id]?.rainFreeHours;
                    if (rainFree == null) {
                      return <button type="button" className="ap-rainlink" onClick={() => props.onOpenProduct?.(bottle.id)}>{tx("Set rain-free time")}</button>;
                    }
                    const line = rainFreeWarning(sprayHours, plannedAt, rainFree);
                    return line ? <span className="ap-rainwarn">{line}</span> : null;
                  })()}
                  {shortBy > 0 && converted ? <span className="ap-short" style={{ display: "block", color: "#c45c4a", fontWeight: 750 }}>{tx("Short")} {formatPlanLb(shortBy)} {converted.unit}</span> : null}
                  {needsBasis ? <button type="button" className="ap-fix" onClick={() => props.onFixBasis(bottle.id)}>{tx("Set P and K basis")}</button> : null}
                  {needsCopperPercent(bottle) ? <button type="button" className="ap-fix" onClick={() => props.onFixCopper?.(bottle.id)}>{tx("Set copper %")}</button> : null}
                </span>
                <input className="ap-input" inputMode="decimal" aria-label={`${bottle.name} quantity`} value={item.qty} onChange={(event) => { setLoaded((rows) => rows.map((row) => row.id === item.id ? { ...row, qty: event.target.value } : row)); touchDraft(); }} />
                <button type="button" aria-label={`Remove ${bottle.name}`} onClick={() => { setLoaded((rows) => rows.filter((row) => row.id !== item.id)); touchDraft(); }}>{tx("Remove")}</button>
              </div>
              );
            })}
            <button type="button" className="ap-load" onClick={openPicker}>{tx("+ Load stock")}</button>
            {mixShort.length > 0 ? <ShortfallBlock items={mixShort} /> : null}
            <label className="ap-note">
              <span>{tx("Note (optional)")}</span>
              <input className="ap-input" aria-label={tx("Note")} maxLength={80} value={userNote} placeholder={tx("Optional")} onChange={(event) => setUserNote(event.target.value)} />
            </label>
          </div>
          {!split.ok && !noRecipient ? <p className="ap-meta">{split.reason}</p> : null}
          {message && message.includes("product density") ? (
            <div>
              <button type="button" className="ap-fix" onClick={() => {
                const line = lines.find((item) => item.bottle.form === "liquid" && !(item.bottle.density != null && item.bottle.density > 0));
                setDensityFor(line?.bottle.id ?? null);
                setDensityText("");
              }}>{message}</button>
              {densityFor ? (
                <label className="ap-meta">
                  {tx("Weight per gallon (")}{weightUnitLabel(props.settings.volumeUnit === "L" || props.settings.lengthUnit === "m")})
                  <input
                    className="ap-input"
                    inputMode="decimal"
                    aria-label={tx("Weight per gallon")}
                    placeholder={weightUnitLabel(props.settings.volumeUnit === "L" || props.settings.lengthUnit === "m")}
                    value={densityText}
                    onChange={(event) => setDensityText(event.target.value)}
                  />
                  <button type="button" onClick={() => {
                    if (props.writeBlocked) { setMessage(props.writeBlocked); return; }
                    const metric = props.settings.volumeUnit === "L" || props.settings.lengthUnit === "m";
                    const lb = enteredDensityToLbPerGal(densityText, metric);
                    if (lb == null || !densityFor) return;
                    props.onStock(props.bottles.map((bottle) => bottle.id === densityFor ? { ...bottle, density: lb } : bottle));
                    setDensityFor(null);
                    setDensityText("");
                    setMessage("");
                  }}>{tx("Save weight")}</button>
                </label>
              ) : null}
            </div>
          ) : message ? <p role="status">{message}</p> : null}
          {doc && !noRecipient && paceNotes.length ? (
            <div className="ap-pace" role="status">
              {paceNotes.map((text) => <p key={text}><i aria-hidden="true" />{text}</p>)}
            </div>
          ) : null}
          <div className={tankSummary ? "ap-actions ap-send" : "ap-actions"}>
            {tankSummary ? (
              <div className="ap-send-copy">
                <b>{tankSummary}</b>
                {tankLines.map((text) => <small key={text}>{text}</small>)}
              </div>
            ) : null}
            <button type="button" className="ap-primary" aria-disabled={!!props.writeBlocked || noRecipient || capBlocksSend()} onClick={() => { if (props.writeBlocked) { setMessage(VIEW_ONLY); return; } record(); }}>{scopeNames && scopeNames !== "No varietal" ? `Send to ${scopeNames}` : route === "foliar" ? "Send application" : "Send soil application"}</button>
          </div>
        </>
      )}
    </section>
  );
}
