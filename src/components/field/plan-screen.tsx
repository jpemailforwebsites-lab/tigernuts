/**
 * Season plan. Acreage, crop, and stage come from Field and Data.
 * Planned / Applied / Left come from the shared season ledger.
 * Choosing a stage here only previews it.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ElementMark, ELEMENT_COLOR } from "./element-mark";
import { HeatStrip, MetRead } from "./heat-strip";
import { suggestedSoilMethod, soilReportMethod, soilResultMethod, soilResultText, SOIL_METHOD_PICKS } from "@/lib/field/soil-class";
import { readBook, writeBook, type SoilTestResult } from "@/lib/field/soil-status";
import { elementLabel } from "@/lib/field/element-label";
import { seasonOf, sendSeason, seasonYear, seasonLabel, type Nutrient } from "@/lib/field/budget";
import { acresToArea, areaSuffix, formatDay } from "@/lib/field/units";
import { formatFixed } from "@/lib/field/math";
import { activeVarietals, fieldLabel } from "@/lib/field/doc";
import { nextStrip, planYieldChip, soilFact, testChips, theoryAcres as theoryAcreNumber, theoryLine, type TestChip, type TheoryLine } from "@/lib/field/plan-basis";
import { planSeasonYears, viewSeason, fieldStage } from "@/lib/field/phenology";
import { chooseSeasonOp, StageBar } from "./stage-bar";
import { VarietalChips } from "./varietal-chips";
import { Sheet } from "./panels";
import { PLAN_TIPS, TipsButton } from "./tips-sheet";
import { PageTitle } from "./page-title";
import { SetupFieldCard } from "./setup-field-card";
import {
  formatPlanLb,
  formatPlanShown,
  formattedExceeds,
  formatScopeTotal,
  metParts,
  overPrints,
  shownMet,
  planCue,
  planSoilWarnings,
  rowMemo,
  scopeCrop,
  stageLine,
  stripModel,
  foliarSentLine,
  type StripModel,
  planYieldLine,
  missingYields,
  parseYieldText,
  saveSeasonTarget,
  withSeasonYield,
  markYieldFieldMigrated,
  yieldBoxText,
  scopeSummary,
  seasonRunsNote,
  seasonTable,
  soilPicture,
  PACE,
  planQuietLine,
  planMixLine,
  vineUseLine,
  type PlanFact,
} from "@/lib/field/season-plan";
import { formatMass, seasonScopeFigures } from "@/lib/field/nutrient-ledger";
import { deleteJarDraft, deleteReport, jarDraft, jarTextureRecord, layerPercents, listenEvidence, reportTitle, reportsFor, saveJarDraft, saveReport, type JarDraft, type LabReport } from "@/lib/field/plan-evidence";
import { getLabFile } from "@/lib/field/device-sync";
import type { BookSettings, FieldDoc, Op } from "@/lib/field/types";
import type { StockBottle } from "@/lib/field/stock";
import { vigorPromptOf } from "@/lib/field/vigor";
import { VigorCaptureSheet, VigorCheckCard } from "./vigor-sheet";
import { WaterHome } from "./water-home";
import { irrigationCredit, nitrogenLeftAfterWater } from "@/lib/field/water-credit";
import type { ResolvedDay } from "@/lib/field/weather";
import { FinishToast } from "@/components/home/FinishToast";
import { AgeHeader, BabyRows, GrowCheck, GrowLine, QuietLines } from "./baby-plan";
import { blockStageOf, effectiveAge, isBaby } from "@/lib/field/baby-block";
import { formatFlex } from "@/i18n/format";
import { lbPerAcFromKgHaText, lbPerAcToKgPerHa, metricActive, presentAgronomicText, tonsPerAcFromHaText, formatTonnesPerHa } from "@/i18n/measure";
import { t, tx } from "@/i18n/runtime";


type Page = "plan" | "tests" | "lab" | "jar" | "texture" | "report";
type SheetName = "soil" | "yield" | "petiole";
type PlanSide = "nutrients" | "water";

const NUTRIENTS: Nutrient[] = ["N", "P", "K", "Ca", "Mg", "S", "Zn", "B", "Mn", "Fe", "Cu"];
const PLAN_SIDE_KEY = "fv.plan.side";
/** Requests already applied. Plan unmounts off this tab, so a ref inside it cannot see a new open. */
let appliedWaterAsk = 0;

function readPlanSide(): PlanSide {
  try {
    return localStorage.getItem(PLAN_SIDE_KEY) === "water" ? "water" : "nutrients";
  } catch {
    return "nutrients";
  }
}

export function PlanScreen(props: {
  doc: FieldDoc | null;
  fields: FieldDoc[];
  settings: BookSettings;
  today: string;
  bottles?: StockBottle[];
  onActive: (id: string) => void;
  onGap?: (nutrient: Nutrient) => void;
  onPostLabor?: (varietalId?: string) => void;
  onOpenPlace?: (place: "field" | "data") => void;
  onCommit?: (op: Op) => unknown;
  /** Set when Data opens Plan on a chip. Cleared by onScopeApplied. */
  scopeRequest?: string | null;
  onScopeApplied?: () => void;
  days?: ResolvedDay[];
  editor?: boolean;
  signedIn?: boolean;
  /** Increments when Field or Data asks for Water. The choice then persists on this device. */
  waterRequest?: number;
  onOpenValve?: (id: string) => void;
  onOpenVarietal?: (id: string) => void;
  onNewField?: () => void;
}) {
  const { doc } = props;
  const [scope, setScope] = useState(() => props.scopeRequest || "field");
  const [season, setSeason] = useState(() => Number(props.today.slice(0, 4)) || 2026);
  const [open, setOpen] = useState<Nutrient | null>(null);
  const [page, setPage] = useState<Page>("plan");
  const [sheet, setSheet] = useState<SheetName | null>(null);
  const [vigorFor, setVigorFor] = useState<string | null>(null);
  const [growOpen, setGrowOpen] = useState(false);
  const waterRequest = props.waterRequest ?? 0;
  const [side, setSide] = useState<PlanSide>(() => (waterRequest > appliedWaterAsk ? "water" : readPlanSide()));
  const [labKind, setLabKind] = useState<"soil" | "tissue">("soil");
  const [labTissue, setLabTissue] = useState<"" | "petiole" | "blade">("");
  const [labBack, setLabBack] = useState<Page>("tests");
  const [reportId, setReportId] = useState<string | null>(null);
  const [reportFrom, setReportFrom] = useState<Page>("tests");
  const [tick, setTick] = useState(0);
  type EvidenceUndo =
    | { kind: "report"; id: string; label: string; report: LabReport }
    | { kind: "jar"; id: string; label: string; draft: JarDraft; result: SoilTestResult | null };
  const [undo, setUndo] = useState<EvidenceUndo | null>(null);
  const undoRef = useRef<EvidenceUndo | null>(null);
  undoRef.current = undo;
  const clearUndo = useCallback(() => setUndo(null), []);
  const undoDelete = useCallback((id: string) => {
    const current = undoRef.current;
    if (!current || current.id !== id) return;
    if (current.kind === "report") saveReport(current.report);
    if (current.kind === "jar") {
      saveJarDraft(current.draft);
      if (current.result) {
        const book = readBook();
        const results = book.results ?? [];
        if (!results.some((row) => row.id === current.result!.id)) writeBook({ ...book, results: [...results, current.result] });
      }
    }
    setUndo(null);
    setTick((value) => value + 1);
  }, []);

  useEffect(() => listenEvidence(() => setTick((value) => value + 1)), []);

  useEffect(() => {
    if (!props.scopeRequest) return;
    setScope(props.scopeRequest);
    props.onScopeApplied?.();
  }, [props.scopeRequest]);

  useEffect(() => {
    try { localStorage.setItem(PLAN_SIDE_KEY, side); } catch { /* this device keeps the last choice in memory */ }
  }, [side]);

  useEffect(() => {
    if (waterRequest > appliedWaterAsk) {
      appliedWaterAsk = waterRequest;
      setSide("water");
    }
  }, [waterRequest]);

  useEffect(() => {
    if (doc) setSeason(viewSeason(doc, props.today));
  }, [doc?.id, doc?.seasonView, props.today, doc?.lat]);

  const summary = doc ? scopeSummary(doc, scope === "field" || activeVarietals(doc).some((item) => item.id === scope) ? scope : "field") : null;
  const rows = useMemo(() => (doc && summary ? seasonTable(doc, summary.id, season) : []), [doc, summary?.id, season, tick]);
  const reports = doc && summary ? reportsFor(doc.id, summary.id) : [];
  const theory = doc && summary ? theoryLine(doc, summary.id, season) : null;
  const theoryArea = theory ? acresToArea(theory.acres, props.settings.areaUnit) : 0;
  const theoryAcres = `${formatFixed(theoryArea, theoryArea >= 10 ? 1 : 2)} ${areaSuffix(props.settings.areaUnit)} planted`;
  const chipSettings = useMemo(() => {
    if (!doc || !summary) return { soilRetestYears: null as number | null, labReports: [] as LabReport[], jarTexture: null as string | null };
    const own = jarDraft(doc.id, summary.id);
    const block = summary.id === "field" ? null : jarDraft(doc.id, "field");
    const jarTexture = (own?.status === "saved" && own.texture) || (block?.status === "saved" && block.texture) || null;
    return { soilRetestYears: null, labReports: reportsFor(doc.id, summary.id), jarTexture, today: props.today, vigorPrompt: vigorPromptOf(props.settings) };
  }, [doc, summary?.id, tick, props.today, props.settings]);
  const chips = doc && summary ? testChips(doc, summary.id, season, chipSettings).map((chip) => chip.id === "yield" ? planYieldChip(doc, summary.id, season, chipSettings) : chip) : [];
  const soil = doc && summary ? soilFact(doc, summary.id, season, chipSettings) : null;
  const vigor = doc && summary
    ? (summary.id === "field" ? activeVarietals(doc) : activeVarietals(doc).filter((item) => item.id === summary.id)).map((item) => ({
        id: item.id,
        name: item.name,
        state: testChips(doc, item.id, season, chipSettings).find((chip) => chip.id === "vigor")!.state,
      }))
    : [];
  const strip = theory ? nextStrip({ scopeId: summary?.id ?? "field", vigor, theoryMissing: theory.missing, soil: chips.find((chip) => chip.id === "soil")?.state ?? "missing" }) : null;

  if (!doc || !summary) {
    return <SetupFieldCard title={tx("Plan")} onNewField={props.onNewField} signedIn={props.signedIn} />;
  }

  const scopeName = summary.id === "field" ? "Whole field" : summary.name;
  const planVarietal = summary.id === "field" ? null : doc.varietals.find((item) => item.id === summary.id && !item.deletedAt) ?? null;
  const ageCls = planVarietal ? effectiveAge(planVarietal, season) : null;
  const babyCls = ageCls && isBaby(ageCls) ? ageCls : null;
  const babyStage = planVarietal && babyCls ? blockStageOf(planVarietal, season, fieldStage(doc, season)) : null;
  const carried = chips.filter((chip) => chip.group === "carried" && !(babyCls && chip.id === "yield"));
  const seasonChips = chips.filter((chip) => chip.group === "season");
  const yieldChip = chips.find((chip) => chip.id === "yield");
  const yieldSeason = yieldChip ? Number(yieldChip.name.replace("Yield ", "")) : season - 1;
  const petioleRows = [
    ...doc.soils.filter((row) => row.kind === "petiole" && row.date && seasonOf(row.date, doc.lat) === season && (summary.id === "field" || !row.varietalId || row.varietalId === summary.id)).map((row) => ({ id: row.id, date: row.date, label: "Petiole", sub: "" })),
    ...reports.filter((row) => row.kind === "tissue" && (row.tissue === "petiole" || row.tissue === "blade") && row.date && seasonOf(row.date, doc.lat) === season).map((row) => ({
      id: row.id,
      date: row.date,
      label: row.tissue === "blade" ? "Leaf blade" : "Petiole",
      sub: row.timing === "bloom" ? "Bloom" : row.timing === "veraison" ? "Veraison" : "",
    })),
  ];

  function openLab(kind: "soil" | "tissue", back: Page, tissue: "" | "petiole" | "blade" = "") {
    setSheet(null);
    setLabKind(kind);
    setLabTissue(tissue);
    setLabBack(back);
    setPage("lab");
  }

  return (
    <section className="sp-page" aria-label={tx("Plan")}>
      <header className="sp-head">
        <div>
          {page === "plan" && theory && !theory.missing.includes("crop") ? <p className="sp-kicker">{theory.cropLabel}</p> : null}
          <div className="sp-title-line">
            <PageTitle>{page === "plan" ? tx("Plan") : page === "tests" ? tx("Tests") : page === "report" ? (reports.find((row) => row.id === reportId) ? reportTitle(reports.find((row) => row.id === reportId)!) : tx("Lab report")) : page === "lab" ? tx("Lab") : page === "jar" ? tx("Jar texture") : tx("Texture")}</PageTitle>
            {page === "plan" ? <TipsButton tab="Plan" tips={PLAN_TIPS} /> : null}
          </div>
          {page === "plan" && seasonRunsNote(doc.lat) ? <p className="sp-meta">{seasonRunsNote(doc.lat)}</p> : null}
        </div>
        <label>
          <span className="sr-only">{tx("Season")}</span>
          <select className="sp-select sp-year" aria-label={tx("Season")} value={season} onChange={(event) => {
            const year = Number(event.target.value);
            if (!props.onCommit) { setSeason(year); return; }
            props.onCommit(chooseSeasonOp(doc, year, props.today));
            setSeason(year);
          }}>
            {planSeasonYears(seasonYear(props.today, doc.lat), season).map((year) => (
              <option key={year} value={year}>{seasonLabel(year)}</option>
            ))}
          </select>
        </label>
      </header>
      {page === "plan" ? (
        <div className="wh-side" role="tablist" aria-label={tx("Plan view")}>
          <button type="button" role="tab" aria-selected={side === "nutrients"} onClick={() => setSide("nutrients")}>{tx("Nutrients")}</button>
          <button type="button" role="tab" aria-selected={side === "water"} onClick={() => setSide("water")}>
            <svg className="wh-drop" viewBox="0 0 16 16" aria-hidden="true"><path fill="currentColor" d="M8 1.4c2.4 2.8 4.4 5.2 4.4 7.6A4.4 4.4 0 1 1 3.6 9C3.6 6.6 5.6 4.2 8 1.4z" /></svg>
            {tx("Water")}
          </button>
        </div>
      ) : null}
      {page === "plan" && side === "water" ? (
        <WaterHome
          doc={doc}
          settings={props.settings}
          today={props.today}
          season={season}
          days={props.days ?? []}
          editor={!!props.editor}
          signedIn={props.signedIn}
          onCommit={props.onCommit}
          onOpenValve={(id) => props.onOpenValve?.(id)}
          onOpenVarietal={(id) => props.onOpenVarietal?.(id)}
          onShowNutrients={() => setSide("nutrients")}
        />
      ) : (
      <>
      <VarietalChips
        doc={doc}
        mode="single"
        selected={summary.id}
        onSelect={(id) => { setScope(id); setOpen(null); setSheet(null); }}
      />
      {theory ? (
        theory.missing.length > 0 ? (
          <button
            type="button"
            className="sp-theory is-open"
            onClick={() => {
              if (theory.missing.includes("crop") || theory.missing.includes("acres")) props.onOpenPlace?.("field");
              else if (theory.missing.some((gap) => gap !== "stage")) props.onOpenPlace?.("data");
            }}
          >
            <TheoryText theory={theory} acres={theoryAcres} />
          </button>
        ) : (
          <p className="sp-theory">
            <TheoryText theory={theory} acres={theoryAcres} />
            <span className="sp-theory-ok" aria-hidden="true">✓</span>
          </p>
        )
      ) : null}
      {page === "plan" ? <StageBar doc={doc} season={season} today={props.today} onCommit={props.onCommit} varietalId={planVarietal?.id ?? null} onGrow={() => setGrowOpen(true)} /> : null}
      {props.fields.length > 1 ? (
        <label className="sp-meta sp-field">
          {tx("Field")}
          <select className="sp-select" aria-label={tx("Field")} value={doc.id} onChange={(event) => props.onActive(event.target.value)}>
            {props.fields.map((field) => <option key={field.id} value={field.id}>{fieldLabel(field)}</option>)}
          </select>
        </label>
      ) : (
        <p className="sp-meta">{fieldLabel(doc)}</p>
      )}

      {page === "plan" ? (
        <>
          <div className="sp-tests">
            <div>
              <p className="sp-test-label">{tx("Carried in")}</p>
              <div className="sp-test-row">
                {carried.map((chip) => (
                  <TestChipButton key={chip.id} chip={chip} onOpen={() => setSheet(chip.id === "soil" ? "soil" : "yield")} />
                ))}
              </div>
            </div>
            <div>
              <p className="sp-test-label">{tx("This season")}</p>
              <div className="sp-test-row">
                {seasonChips.map((chip) => (
                  <TestChipButton
                    key={chip.id}
                    chip={chip}
                    onOpen={chip.id === "petiole" ? () => setSheet("petiole") : chip.id === "vigor" && chip.state !== "missing" ? () => {
                      const pool = summary.id === "field" ? vigor : vigor.filter((item) => item.id === summary.id);
                      const hit = pool.find((item) => item.state === "due") ?? pool.find((item) => item.state === "done");
                      if (hit) setVigorFor(hit.id);
                    } : undefined}
                  />
                ))}
              </div>
            </div>
          </div>
          <VigorCheckCard doc={doc} season={season} today={props.today} settings={props.settings} selectedId={summary.id} onRate={(id) => setVigorFor(id)} />
          {strip && strip.action !== "Add" && !(strip.action === "Fix" && strip.label === "Theory · stage") ? (
            <button
              type="button"
              className="sp-next"
              onClick={() => {
                if (strip.action === "Rate") {
                  const pool = summary.id === "field" ? vigor : vigor.filter((item) => item.id === summary.id);
                  const hit = pool.find((item) => item.state === "due");
                  if (hit) setVigorFor(hit.id);
                }
                else if (strip.action === "Fix" && theory) props.onOpenPlace?.(theory.missing.includes("crop") || theory.missing.includes("acres") ? "field" : "data");
              }}
            >
              <span><em>{tx("Next")}</em> {strip.label}</span>
              <b>{strip.action}</b>
            </button>
          ) : null}
          {!soil?.present ? (
            <EvidenceStrip lead="Upload your soil lab report" note="Until then, numbers are research baselines." action="Upload" onOpen={() => openLab("soil", "plan")} />
          ) : null}
          {babyCls ? null : <YieldStrip doc={doc} season={season} scope={summary.id} onOpen={() => setSheet("yield")} />}
          {chips.find((chip) => chip.id === "petiole")?.state === "missing" ? (
            <EvidenceStrip lead="Upload your bloom petiole report" action="Upload" onOpen={() => openLab("tissue", "plan", "petiole")} />
          ) : null}
          {rows.some((row) => row.nutrient === "N" && row.nHold) ? (
            <p className="sp-hold" role="status">
              <b>{tx("Vigor says vigorous")}</b>
              <span>{tx("1 row changed")}</span>
            </p>
          ) : null}
          {planSoilWarnings(doc, summary.id).map((text) => <p key={text} className="sp-meta">{text}</p>)}
          {soilPicture(doc, summary.id).nitrate ? <p className="sp-meta">{soilPicture(doc, summary.id).nitrate}</p> : null}
          {planVarietal && ageCls ? (
            <AgeHeader doc={doc} varietal={planVarietal} season={season} cls={ageCls} vines={summary.vines} acres={summary.acres} onCommit={props.onCommit} />
          ) : null}
          <QuietLines doc={doc} varietal={planVarietal} season={season} stage={babyStage ?? fieldStage(doc, season) ?? ""} />
          {babyCls && planVarietal && babyStage ? (
            <GrowLine doc={doc} varietal={planVarietal} cls={babyCls} season={season} stage={babyStage} vines={summary.vines} onAnswer={() => setGrowOpen(true)} onCommit={props.onCommit} />
          ) : null}
          {babyCls && planVarietal && babyStage ? (
            <BabyRows doc={doc} varietal={planVarietal} cls={babyCls} season={season} stage={babyStage} vines={summary.vines} lowN={rows.some((row) => row.nutrient === "N" && row.plan.level === "Low")} />
          ) : (
          <>
          <div className="sp-label">
            <span>{tx("Season")}</span>
            <span>{tx("Planned")}</span>
            <span>{tx("Applied")}</span>
            <span>{tx("Left")}</span>
            <span />
          </div>
          {rows.map((row) => {
            const figures = seasonScopeFigures(doc, "soil", summary.id, season, row.plannedLb, row.nHold?.recordId ? 0 : row.plan.lbPerAc, row.nutrient);
            const planned = figures.planned;
            const unit = "lb";
            const shown = (value: number | null) => {
              const us = formatPlanShown(value, row.nutrient);
              if (!metricActive() || value == null || !Number.isFinite(value)) return us;
              return formatFlex(lbPerAcToKgPerHa(value), 2);
            };
            const appliedText = shown(figures.applied);
            const plannedText = shown(planned);
            const name = elementLabel(row.nutrient);
            const held = row.nutrient === "N" && row.nHold?.recordId ? row.nHold : null;
            const was = held && held.wasLb != null && summary.acres > 0 ? held.wasLb / summary.acres : null;
            const stageName = fieldStage(doc, season);
            const staged = stageName ? stageLine(doc, summary.id, season, stageName, row.nutrient) : null;
            const baseLine = staged?.memo || planCue(doc, summary.id, season, row.nutrient).line;
            const line = rowMemo(row, baseLine);
            const foliar = line === baseLine ? staged?.foliar ?? null : null;
            const overShown = planned != null && figures.over != null && formattedExceeds(appliedText, plannedText);
            const dustOver = (planned ?? 0) > 1e-9 && (figures.left ?? 1) <= 1e-9 && (row.overLb ?? 0) > 0 && !overPrints(row.overLb);
            const met = shownMet(planned, figures.left, row.nutrient, figures.applied) || dustOver;
            const overLook = !met && overShown && overPrints(row.overLb) && planned != null && planned > 1e-9;
            const metRead = met || overLook ? metParts(row.appliedLb, row.nutrient, summary.acres) : null;
            const rawStrip = stripModel(row, stageName ?? "", scopeCrop(doc, summary.id));
            const strip = rawStrip ? { ...rawStrip, met, fill: met || overLook ? 1 : rawStrip.fill } : rawStrip;
            const overPlan = line === "over plan";
            const estimate = !held && planned != null && row.plan.source === "estimate";
            const low = row.plan.level === "Low";
            const waterN = row.nutrient === "N" ? irrigationCredit(doc, summary.id, season, theoryAcreNumber(doc, summary.id)) : null;
            const waterRate = waterN?.status === "credit" ? waterN.lbPerAc : null;
            const leftAfter = nitrogenLeftAfterWater(figures.left, waterRate);
            const opened = open === row.nutrient;
            const planClass = planned == null ? "sp-num is-unset" : estimate ? "sp-num is-est" : "sp-num is-plan";
            return (
              <div key={row.nutrient} className={opened ? "sp-open" : undefined}>
                <button type="button" className={held ? "sp-row is-n-held" : "sp-row"} aria-expanded={opened} onClick={() => setOpen(open === row.nutrient ? null : row.nutrient)}>
                  <span className="sp-name">
                    <ElementMark nutrient={row.nutrient} />
                    <span>
                      <span className="sp-title">
                        <b>{name}</b>
                        {estimate ? <em className="sp-default">{tx("default")}</em> : null}
                        {low ? <em className="sp-low">{tx("Low")}</em> : null}
                      </span>
                      <small className={met ? "is-met" : line === "Skip" || line === tx("Skip") ? "is-skip" : row.nHold ? "is-hold" : undefined} title={met ? "Met" : overPlan ? "over plan" : line}>
                        {met ? "Met" : overPlan ? <em className="is-overplan">{tx("over plan")}</em> : presentAgronomicText(line)}
                      </small>
                      {foliar != null ? <small className="sp-foliar">{tx("Foliar ·")} <b>{tx("Spray now")}</b>{foliar ? ` · ${foliar}` : ""}</small> : null}
                    </span>
                  </span>
                  <span className={planClass}>
                    {planned == null ? "—" : plannedText}
                    {was != null ? <small className="sp-was">{tx("was")} {formatMass(was, unit)}</small> : null}
                  </span>
                  <span className={overPlan ? "sp-num is-overplan" : "sp-num"}>{appliedText}</span>
                  <span className="sp-left">
                    {metRead ? (
                      <span className="met-stack">
                        <MetRead amount={metRead.amount} place={metRead.place} color={ELEMENT_COLOR[row.nutrient]} />
                        {overLook ? <small className="sp-over">+{formatPlanShown(row.overLb, row.nutrient)} {tx("over")}</small> : null}
                      </span>
                    ) : planned == null ? <span className="sp-num is-unset">—</span> : overShown ? <span className="sp-num is-over">+{shown(figures.over)} {tx("over")}</span> : leftAfter === 0 ? <span className="sp-num is-zero">0</span> : <span className="sp-num is-left">{shown(leftAfter)}</span>}
                  </span>
                  <span className="sp-chev" aria-hidden="true">{opened ? "⌄" : "›"}</span>
                  {strip && !opened ? <span className="sp-heat"><HeatStrip model={strip} stage={stageName} height={8} /></span> : null}
                </button>
                {opened && held ? (
                  <NitrogenHoldNote
                    name={summary.name}
                    recordId={held.recordId!}
                    onDelete={(recordId) => {
                      props.onCommit?.({
                        id: crypto.randomUUID(),
                        fieldId: doc.id,
                        type: "vigor.delete",
                        baseVersion: doc.version,
                        recordId,
                      });
                      setTick((value) => value + 1);
                    }}
                  />
                ) : opened ? (
                  <PlanFold
                    docId={doc.id}
                    season={season}
                    scopeId={summary.id}
                    acres={summary.acres}
                    nutrient={row.nutrient}
                    name={name}
                    planned={planned}
                    plannedTotal={row.plannedLb}
                    applied={figures.applied}
                    plan={row.plan}
                    petiole={petioleRows[0]?.date ? monthYear(petioleRows[0].date) : null}
                    soilWhen={soil?.present ? monthYear(soil.date) : null}
                    onPetiole={() => petioleRows.length ? setSheet("petiole") : openLab("tissue", "plan")}
                    onSoil={() => soil?.present ? setSheet("soil") : openLab("soil", "plan")}
                    onYield={() => setSheet("yield")}
                    onSaved={() => setTick((value) => value + 1)}
                    strip={strip}
                    stage={stageName}
                    foliarSent={foliarSentLine(doc, summary.id, season, row.nutrient)}
                    sentLine={row.nutrient === "N" && (nSendCount(doc, summary.id, season) > 0 || waterRate != null) ? { count: nSendCount(doc, summary.id, season), amount: appliedText } : null}
                    waterLine={waterRate != null ? shown(waterRate) : null}
                  />
                ) : null}
              </div>
            );
          })}
          </>
          )}
          <div className="sp-foot">
            <button type="button" className="sp-link" onClick={() => setPage("tests")}>{tx("Tests & reports")}</button>
          </div>
        </>
      ) : null}

      {page === "tests" ? (
        <TestsHub
          reports={reports}
          onBack={() => setPage("plan")}
          onOpen={(id) => { setReportId(id); setReportFrom("tests"); setPage("report"); }}
          onLab={(kind) => { setLabTissue(""); setLabBack("tests"); setLabKind(kind); setPage("lab"); }}
          onJar={() => { setLabBack("tests"); setPage("jar"); }}
        />
      ) : null}
      {page === "report" ? (
        <ReportDetail
          key={reportId ?? "gone"}
          report={reports.find((row) => row.id === reportId) ?? null}
          onBack={() => setPage("tests")}
          onDeleted={(report) => {
            deleteReport(report.id);
            setUndo({ kind: "report", id: report.id, label: `${reportTitle(report)} deleted`, report });
            setReportId(null);
            setSheet(null);
            setPage(reportFrom === "plan" ? "plan" : "tests");
            setTick((value) => value + 1);
          }}
        />
      ) : null}
      {page === "lab" ? (
        <LabEntry
          key={`${labKind}-${labTissue}-${summary.id}`}
          doc={doc}
          scopeId={summary.id}
          season={season}
          today={props.today}
          initialKind={labKind}
          initialTissue={labTissue}
          backLabel={labBack === "tests" ? "‹ Tests & reports" : "‹ Plan"}
          onBack={() => setPage(labBack)}
          onSaved={() => { setTick((value) => value + 1); setPage(labBack === "plan" ? "plan" : "tests"); }}
        />
      ) : null}
      {page === "jar" ? (
        <JarCapture
          doc={doc}
          scopeId={summary.id}
          today={props.today}
          backLabel={labBack === "tests" ? "‹ Tests & reports" : "‹ Plan"}
          onBack={() => setPage(labBack)}
          onSaved={() => { setTick((value) => value + 1); setPage("texture"); }}
        />
      ) : null}
      {page === "texture" ? (
        <TextureReview
          doc={doc}
          scopeId={summary.id}
          onEdit={() => setPage("jar")}
          onBack={() => setPage("plan")}
          onRemoved={(payload) => {
            setUndo({
              kind: "jar",
              id: `${payload.draft.fieldId}:${payload.draft.scopeId}`,
              label: `${payload.draft.texture || "Jar texture"} deleted`,
              draft: payload.draft,
              result: payload.result,
            });
            setPage("plan");
            setTick((value) => value + 1);
          }}
        />
      ) : null}
      {sheet === "soil" && soil ? (
        <Sheet title={`Soil · ${scopeName} · one test that lasts years`} onClose={() => setSheet(null)} hug readOnly className="sp-soil-sheet">
          <div className="sp-soil-head">
            {soil.present ? <span className="sp-aging">{tx("Aging")}</span> : null}
          </div>
          {soil.present ? (
            <article className="sp-card">
              <header className="sp-card-head"><b>{soil.title || (soil.year ? `Lab report ${soil.year}` : "Lab report")}</b><span>{soil.year}</span></header>
              <p>{monthYear(soil.date)}{soil.depth ? ` · ${soil.depth}` : ""} · {soil.values} {soil.values === 1 ? "value" : "values"}</p>
              <div className={soil.state === "stale" ? "sp-age is-stale" : "sp-age"} aria-hidden="true"><i style={{ width: `${ageWidth(soil.seasonsOld)}%` }} /></div>
              <p className="sp-age-line"><span>{ageLine(soil.seasonsOld)}</span></p>
              {soil.nutrients.length ? <p><b>{tx("Soil says")}</b> {soil.nutrients.join(", ")}</p> : null}
            </article>
          ) : <p>{tx("No soil report yet.")}</p>}
          <article className="sp-card">
            <header className="sp-card-head"><b>{tx("Texture")}</b>{soil.year ? <span>{soil.year}</span> : null}</header>
            <p>{soil.texture ? soil.texture : "No texture yet"}{soil.textureFrom === "lab" ? " · from the lab report" : soil.textureFrom === "jar" ? " · jar test" : ""}</p>
            {soil.texture ? <div className="sp-age is-short" aria-hidden="true"><i style={{ width: "22%" }} /></div> : null}
            <p className="sp-meta">{tx("Texture rarely changes")}</p>
          </article>
          <div className="sp-jar-row">
            <span><b>{tx("Jar test")}</b> {tx("· texture only, if no lab report")}</span>
            <button type="button" className="sp-link" onClick={() => { setSheet(null); setLabBack("plan"); setPage("jar"); }}>{tx("Add")}</button>
          </div>
          <button type="button" className="sp-primary sp-block" onClick={() => openLab("soil", "plan")}>{tx("Add a new soil report")}</button>
          <p className="sp-meta sp-center">{tx("Upload PDF or photo, confirm each value")}</p>
        </Sheet>
      ) : null}
      {sheet === "yield" ? (
        <YieldSheet doc={doc} season={season} yieldSeason={yieldSeason} scopeId={summary.id} onClose={() => setSheet(null)} onSaved={() => setTick((value) => value + 1)} onCommit={props.onCommit} />
      ) : null}
      {sheet === "petiole" ? (
        <Sheet title={tx("Petiole")} onClose={() => setSheet(null)} hug readOnly>
          <p className="sp-meta">{tx("This season. Read only.")}</p>
          {petioleRows.length === 0 ? <p>{tx("at bloom")}</p> : petioleRows.map((row) => (
            <p key={row.id}><b>{row.label}</b> <span className="sp-meta">{[formatDay(row.date), row.sub].filter(Boolean).join(" · ")}</span></p>
          ))}
        </Sheet>
      ) : null}
      {vigorFor ? (
        <VigorCaptureSheet
          key={vigorFor}
          doc={doc}
          varietalId={vigorFor}
          season={season}
          today={props.today}
          settings={props.settings}
          onClose={() => setVigorFor(null)}
          onCommit={props.onCommit}
        />
      ) : null}
      {growOpen && babyCls && planVarietal ? (
        <GrowCheck doc={doc} varietal={planVarietal} cls={babyCls} season={season} vines={summary.vines} onClose={() => setGrowOpen(false)} onCommit={props.onCommit} />
      ) : null}
      </>
      )}
      {undo ? <FinishToast projectId={undo.id} tone="bar" label={undo.label} onUndo={undoDelete} onExpire={clearUndo} /> : null}
    </section>
  );
}

function monthYear(iso: string): string {
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const year = Number(iso.slice(0, 4));
  const month = Number(iso.slice(5, 7));
  if (!months[month - 1] || !year) return iso;
  return `${months[month - 1]} ${year}`;
}

function nSendCount(doc: FieldDoc, scopeId: string, season: number): number {
  const seen = new Set<string>();
  let count = 0;
  for (const row of doc.fertilizers) {
    if (!row.id || seen.has(row.id) || !row.date) continue;
    seen.add(row.id);
    if (sendSeason(row, doc.lat) !== season) continue;
    if (!((row.nutrients?.N ?? 0) > 0)) continue;
    if (scopeId !== "field" && row.varietalId && row.varietalId !== scopeId) continue;
    count += 1;
  }
  return count;
}

function ageLine(age: number | null): string {
  if (age == null) return "";
  if (age === 0) return "This season";
  if (age === 1) return "1 season old";
  return `${age} seasons old`;
}

function ageWidth(age: number | null): number {
  if (age == null) return 0;
  return Math.max(8, Math.min(100, (age / 8) * 100));
}

const MICRO = new Set<Nutrient>(["Zn", "B", "Mn", "Fe", "Cu"]);

function rateUnit(nutrient: Nutrient): string {
  if (metricActive()) return "kg/ha";
  return MICRO.has(nutrient) ? "oz/ac" : "lb/ac";
}

function PlanFold(props: {
  docId: string;
  season: number;
  scopeId: string;
  acres: number;
  nutrient: Nutrient;
  name: string;
  planned: number | null;
  plannedTotal: number | null;
  applied: number | null;
  plan: PlanFact;
  petiole: string | null;
  soilWhen: string | null;
  onPetiole: () => void;
  onSoil: () => void;
  onYield: () => void;
  onSaved: () => void;
  strip: StripModel | null;
  stage: string | null;
  foliarSent: string | null;
  sentLine?: { count: number; amount: string } | null;
  waterLine?: string | null;
}) {
  const [target, setTarget] = useState(false);
  const plan = props.plan;
  const micro = MICRO.has(props.nutrient);
  const unit = rateUnit(props.nutrient);
  const number = props.planned == null ? "—" : formatPlanShown(props.planned, props.nutrient);
  const estimate = plan.source === "estimate" && props.planned != null;
  const total = props.planned == null || Math.abs(props.planned) < 5e-7
    ? "nothing to add yet"
    : formatScopeTotal(props.plannedTotal, props.nutrient, props.acres);
  const removal = plan.removalPerTon;
  const usesRemoval = plan.source !== "own" && removal != null && plan.yieldTons != null && plan.lbPerAc != null
    && Math.abs(plan.lbPerAc - removal * plan.yieldTons) < 1e-6;
  const mixLine = planMixLine(props.nutrient, plan, props.planned);
  const vine = vineUseLine(props.nutrient);
  const cropSays = tx("Crop says");
  const sentence = plan.sentence.startsWith("Crop says:")
    ? { lead: "Crop says:", rest: plan.sentence.slice("Crop says:".length).trim() }
    : plan.sentence.startsWith(`${cropSays}:`)
      ? { lead: `${cropSays}:`, rest: plan.sentence.slice(cropSays.length + 1).trim() }
      : null;
  const firmTitle = micro ? "What would change this" : "What would firm this up";
  const firms = plan.firm.map((kind) => {
    if (kind === "petiole") {
      const judged = props.nutrient === "K" ? "K is judged by tissue" : props.petiole ? `${props.petiole} · see its ${props.name.toLowerCase()} line` : "not yet";
      return { key: kind, title: props.nutrient === "K" ? "Bloom or veraison petiole" : "Bloom petiole", note: judged, action: props.petiole ? "Open" : "Add", onClick: props.onPetiole };
    }
    if (kind === "soil") {
      const little = props.nutrient === "Zn" || props.nutrient === "Cu" ? `of little value for ${props.nutrient} in old vines` : props.soilWhen ?? "not yet";
      const soilTitle = micro ? "Soil test" : "Soil test + jar texture";
      return { key: kind, title: soilTitle, note: little, action: props.soilWhen ? "Open" : "Add", onClick: props.onSoil };
    }
    const yieldNote = plan.yieldLabel.startsWith("3 t/ac") ? "using 3 t/ac" : plan.yieldLabel;
    return { key: kind, title: "This season's yield", note: yieldNote, action: "Set", onClick: props.onYield };
  });
  return (
    <div className="sp-fold sp-detail">
      {props.sentLine || props.waterLine ? (
        <div className="sp-water-account">
          {props.sentLine ? <p><span>{tx("Sent")}</span><small>{props.sentLine.count} {props.sentLine.count === 1 ? "send" : "sends"}</small><b>{props.sentLine.amount}</b></p> : null}
          {props.waterLine ? <p><span className="sp-water-name"><svg className="wh-drop" viewBox="0 0 16 16" aria-hidden="true"><path fill="#7eb6d8" d="M8 1.4c2.4 2.8 4.4 5.2 4.4 7.6A4.4 4.4 0 1 1 3.6 9C3.6 6.6 5.6 4.2 8 1.4z" /></svg>{tx("Water")}</span><small>{tx("counted from Plan · Water")}</small><b>{props.waterLine}</b></p> : null}
        </div>
      ) : null}
      <div className="sp-big">
        <strong className={estimate ? "is-est" : undefined}>
          {number} {props.planned == null ? "" : unit}
        </strong>
        <em>{presentAgronomicText(total)}</em>
      </div>
      {props.strip ? <HeatStrip model={props.strip} stage={props.stage} height={12} caption /> : null}
      <p className="sp-tap">{PACE[props.nutrient].tap}</p>
      {props.foliarSent ? <p className="sp-foliar-sent">{props.foliarSent}</p> : null}
      {sentence ? <p className="sp-sentence"><b>{sentence.lead}</b> <span>{presentAgronomicText(sentence.rest)}</span></p> : <p className="sp-sentence"><span>{presentAgronomicText(plan.sentence)}</span></p>}
      {(usesRemoval || mixLine) && (mixLine || plan.equation) ? (
        <div className="sp-math">
          <div><span>{tx("Expected yield")}</span><b>{presentAgronomicText(plan.yieldLabel)}</b></div>
          <div><span>{tx("Fruit takes")}</span><b>{removal == null ? "—" : presentAgronomicText(`${removal.toFixed(1)} lb ${props.nutrient} per ton · WSU 2026`)}</b></div>
          <div><span>{tx("Plan")}</span><b>{presentAgronomicText(mixLine ?? plan.equation ?? "")}</b></div>
        </div>
      ) : null}
      {plan.would.length ? (
        <div className="sp-math">
          {plan.would.map((line) => (
            <div key={line.label}><span>{presentAgronomicText(line.label)}</span><b>{presentAgronomicText(line.text)}</b></div>
          ))}
        </div>
      ) : null}
      <div className="sp-math">
        <div><span>{tx("Vine uses")}</span><b>{presentAgronomicText(vine)}</b></div>
        {micro ? <div><span>{tx("Applied this season")}</span><b>{props.applied == null ? "—" : `${formatPlanShown(props.applied, props.nutrient)} ${unit}`}</b></div> : null}
      </div>
      <p className="sp-quiet">{planQuietLine(props.nutrient)}</p>
      <div className="sp-firm">
        <h3>{firmTitle}</h3>
        {firms.map((row) => (
          <div key={row.key} className="sp-firm-row">
            <b>{row.title}</b>
            <span>{row.note}</span>
            <button type="button" className="sp-link" onClick={row.onClick}>{row.action}</button>
          </div>
        ))}
      </div>
      <div className="sp-fold-actions">
        <button type="button" className="sp-link" onClick={() => setTarget((value) => !value)}>{tx("Set my own target")}</button>
      </div>
      {target ? <TargetLine docId={props.docId} season={props.season} scopeId={props.scopeId} nutrient={props.nutrient} onSaved={props.onSaved} /> : null}
      {plan.links.length ? (
        <div className="sp-sources">
          {plan.links.map((link) => <a key={link.href} href={link.href} target="_blank" rel="noreferrer">{link.label}</a>)}
        </div>
      ) : null}
    </div>
  );
}

function NitrogenHoldNote(props: { name: string; recordId: string; onDelete: (recordId: string) => void }) {
  const [ask, setAsk] = useState(false);
  return (
    <div className="sp-fold sp-n-hold">
      <p>{tx("No more soil N this season for")} {props.name}{tx(". Vigorous vines don't get N even if a petiole reads low.")}</p>
      <div className="sp-n-src">
        <p>
          <b>{tx("Source")}</b> CDFA vigor table · Oregon State
        </p>
        {ask ? (
          <span className="sp-undo-ask">
            <span>{tx("Delete this vigor class?")}</span>
            <button type="button" onClick={() => props.onDelete(props.recordId)}>{tx("Delete")}</button>
            <button type="button" onClick={() => setAsk(false)}>{tx("Cancel")}</button>
          </span>
        ) : (
          <button type="button" className="sp-undo" onClick={() => setAsk(true)}>{tx("Undo")}</button>
        )}
      </div>
    </div>
  );
}

function TestChipButton(props: { chip: TestChip; onOpen?: () => void }) {
  const body = (
    <>
      <ChipGlyph id={props.chip.id} />
      <span>
        <b>{props.chip.name}</b>
        <small>{props.chip.sub}</small>
      </span>
      {props.chip.state === "done" ? <i className="sp-chip-check" aria-hidden="true">✓</i> : null}
    </>
  );
  if (!props.onOpen) {
    return <div className={`sp-chip is-${props.chip.state}`} aria-label={`${props.chip.name}, ${props.chip.sub}`}>{body}</div>;
  }
  return (
    <button type="button" className={`sp-chip is-${props.chip.state}`} onClick={props.onOpen} aria-label={`${props.chip.name}, ${props.chip.sub}`}>
      {body}
    </button>
  );
}

function ChipGlyph(props: { id: TestChip["id"] }) {
  if (props.id === "yield") {
    return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v3M8 21h8M9 6h6l1 8a4 4 0 0 1-8 0z" /></svg>;
  }
  if (props.id === "petiole") {
    return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 19c8-1 12-8 14-14-6 2-13 6-14 14zM9 14c2-2 4-3 7-4" /></svg>;
  }
  if (props.id === "vigor") {
    return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 21V10M12 14c-4-1-6-4-6-8 5 0 8 3 8 8M12 12c3-2 6-2 8-1-1 5-4 7-8 7" /></svg>;
  }
  return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 3h6M10 3v5l-4 8a4 4 0 0 0 3.5 6h5a4 4 0 0 0 3.5-6l-4-8V3" /></svg>;
}

function ReportLine(props: { report: LabReport; onOpen: () => void }) {
  return (
    <button type="button" onClick={props.onOpen}>
      <b>{reportTitle(props.report)}</b>
      <span className="sp-meta">{props.report.date ? formatDay(props.report.date) : "—"} · {reportKind(props.report)}{props.report.fileName ? ` · ${props.report.fileName}` : ""}</span>
    </button>
  );
}

function reportKind(report: LabReport): string {
  if (report.kind === "soil") return "Soil";
  if (report.tissue === "blade") return "Crop";
  return "Petiole";
}

function OriginalReport(props: { report: LabReport }) {
  if (props.report.fileData) {
    return <a href={props.report.fileData} download={props.report.fileName || "report"}>{tx("Original report")}</a>;
  }
  return (
    <a
      href="#report"
      download={props.report.fileName || "report"}
      onClick={(event) => {
        event.preventDefault();
        void getLabFile({ data: { reportId: props.report.id } }).then((file) => {
          if (!file.ok || !file.data) return;
          const link = document.createElement("a");
          link.href = file.data;
          link.download = file.fileName || props.report.fileName || "report";
          link.click();
        });
      }}
    >
      {tx("Original report")}
    </a>
  );
}

function ReportDetail(props: { report: LabReport | null; onBack: () => void; onDeleted: (report: LabReport) => void }) {
  const [ask, setAsk] = useState(false);
  const report = props.report;
  if (!report) {
    return (
      <div>
        <button type="button" className="sp-link" onClick={props.onBack}>{tx("‹ Tests & reports")}</button>
        <p>—</p>
      </div>
    );
  }
  const results = report.results ?? [];
  return (
    <div>
      <button type="button" className="sp-link" onClick={props.onBack}>{tx("‹ Tests & reports")}</button>
      <article className="sp-card">
        <header className="sp-card-head"><b>{reportTitle(report)}</b><span>{reportKind(report)}</span></header>
        <p>{report.date ? formatDay(report.date) : "—"}{report.timing === "bloom" ? " · Bloom" : report.timing === "veraison" ? " · Veraison" : ""}</p>
        <p>{tx("Method ·")} {report.method.trim() || "—"}</p>
        <p>{tx("Depth ·")} {report.depth.trim() || "—"}</p>
        {results.length === 0 ? <p>—</p> : results.map((row) => (
          report.kind === "soil" ? (
            <p key={`${row.nutrient}-${row.value}-${row.unit}`}>{soilResultText({ nutrient: row.nutrient, value: row.value, unit: row.unit, method: row.method?.trim() || report.method })}</p>
          ) : (
            <p key={`${row.nutrient}-${row.value}-${row.unit}`}><b>{row.nutrient || "—"}</b> {row.value.trim() || "—"} {row.unit.trim()}</p>
          )
        ))}
        {report.fileData || report.fileName || report.hasFile ? <OriginalReport report={report} /> : null}
      </article>
      {ask ? (
        <div className="sp-card">
          <p>{tx("Delete this lab report?")}</p>
          <div className="sp-foot">
            <button type="button" className="sp-link" onClick={() => setAsk(false)}>{tx("Cancel")}</button>
            <button type="button" className="sp-primary" onClick={() => props.onDeleted(report)}>{tx("Delete")}</button>
          </div>
        </div>
      ) : (
        <button type="button" className="sp-link" onClick={() => setAsk(true)}>{tx("Delete")}</button>
      )}
    </div>
  );
}

function EvidenceStrip(props: { lead: string; note?: string; action: string; onOpen: () => void }) {
  return (
    <button type="button" className="sp-evidence" onClick={props.onOpen}>
      <span>
        <b>{props.lead}</b>
        {props.note ? <small>{props.note}</small> : null}
      </span>
      <em>{props.action}</em>
    </button>
  );
}

function YieldStrip(props: { doc: FieldDoc; season: number; scope: string | readonly string[]; onOpen: () => void }) {
  const missing = missingYields(props.doc, props.scope, props.season);
  if (missing.length === 0) return null;
  const lead = missing.length === 1
    ? `Enter last season's ${missing[0]!.name} yield`
    : `Enter last season's yield · ${missing.length} varietals`;
  return <EvidenceStrip lead={lead} action="Enter" onOpen={props.onOpen} />;
}

export function YieldSheet(props: {
  doc: FieldDoc;
  season: number;
  yieldSeason: number;
  scopeId: string;
  scopeIds?: readonly string[];
  onClose: () => void;
  onSaved: () => void;
  onCommit?: (op: Op) => unknown;
}) {
  const ids = props.scopeIds?.length ? props.scopeIds : null;
  const rows = props.doc.harvests.filter((row) => {
    if (!row.date || seasonOf(row.date, props.doc.lat) !== props.yieldSeason) return false;
    if (ids) return ids.includes(row.varietalId);
    if (props.scopeId === "field") return true;
    return row.varietalId === props.scopeId;
  });
  return (
    <Sheet title={`Yield ${props.yieldSeason}`} onClose={props.onClose} hug readOnly>
      <p className="sp-meta">{t("plan.saved-picks", { season: props.yieldSeason })}</p>
      {rows.length === 0 ? <p>{tx("not saved")}</p> : rows.map((row) => (
        <p key={row.id}><b>{row.tons} t</b> <span className="sp-meta">{formatDay(row.date)} · {row.varietalId ? (activeVarietals(props.doc).find((item) => item.id === row.varietalId)?.name || "Varietal") : "Whole field"}{row.note ? ` · ${row.note}` : ""}</span></p>
      ))}
      <YieldEntryForm doc={props.doc} season={props.season} scopeId={props.scopeId} scopeIds={props.scopeIds} onSaved={props.onSaved} onCommit={props.onCommit} />
    </Sheet>
  );
}

function YieldEntryForm(props: { doc: FieldDoc; season: number; scopeId: string; scopeIds?: readonly string[]; onSaved: () => void; onCommit?: (op: Op) => unknown }) {
  const varietals = props.scopeId === "field" ? activeVarietals(props.doc) : [];
  const ids = props.scopeIds?.length ? [...props.scopeIds] : varietals.length ? varietals.map((item) => item.id) : [props.scopeId];
  return (
    <>
      {ids.map((id) => {
        const line = planYieldLine(props.doc, id, props.season);
        if (!line.canEnter) return null;
        const name = id === "field" ? "Whole field" : (activeVarietals(props.doc).find((item) => item.id === id)?.name || "Varietal");
        return (
          <YieldTonsInput
            key={id}
            doc={props.doc}
            season={props.season}
            scopeId={id}
            entered={line.entered}
            label={presentAgronomicText(line.prompt ?? `Last season's tons/ac for ${name}`)}
            onSaved={props.onSaved}
            onCommit={props.onCommit}
          />
        );
      })}
    </>
  );
}

function YieldTonsInput(props: { doc: FieldDoc; season: number; scopeId: string; entered: number | null; label: string; onSaved: () => void; onCommit?: (op: Op) => unknown }) {
  const [text, setText] = useState(props.entered == null ? "" : metricActive() ? formatTonnesPerHa(props.entered) : String(props.entered));
  const [note, setNote] = useState("");
  const [focused, setFocused] = useState(false);
  const [dirty, setDirty] = useState(false);
  useEffect(() => {
    const stored = props.entered == null ? "" : metricActive() ? formatTonnesPerHa(props.entered) : String(props.entered);
    if (dirty && !focused && stored === text) {
      setDirty(false);
      return;
    }
    const next = yieldBoxText({ text, focused, dirty }, props.entered);
    if (next !== text) setText(next);
  }, [props.entered, focused, dirty, text]);
  function commit(tons: number | null) {
    const next = withSeasonYield(props.doc, props.scopeId, props.season, tons, new Date().toISOString());
    markYieldFieldMigrated(props.doc.id);
    if (props.scopeId !== "field") {
      const varietal = next.varietals.find((item) => item.id === props.scopeId);
      if (varietal) props.onCommit?.({ id: crypto.randomUUID(), fieldId: props.doc.id, type: "varietal.patch", varietal, baseVersion: props.doc.version });
    }
    const patch: { yieldMigrated: true; lastYield?: FieldDoc["lastYield"] | null } = { yieldMigrated: true };
    if (props.scopeId === "field") patch.lastYield = next.lastYield ?? null;
    props.onCommit?.({ id: crypto.randomUUID(), fieldId: props.doc.id, type: "field.meta", patch, baseVersion: props.doc.version });
  }
  return (
    <form onSubmit={(event) => {
      event.preventDefault();
      const trimmed = text.trim();
      if (trimmed === "") {
        setNote("Type tons per acre. Clear removes a saved yield.");
        return;
      }
      const parsed = parseYieldText(trimmed);
      if (!parsed.ok) {
        setNote(parsed.reason);
        return;
      }
      const tons = metricActive() ? tonsPerAcFromHaText(trimmed, props.entered) : parsed.tons;
      if (tons == null) {
        setNote("Use a number like 4.5.");
        return;
      }
      commit(tons);
      setText(String(parsed.tons));
      setDirty(true);
      setNote("Saved");
      props.onSaved();
    }}>
      <label className="sp-meta">
        {props.label}
        <input
          className="sp-input"
          inputMode="decimal"
          aria-label={props.label}
          value={text}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          onChange={(event) => { setText(event.target.value); setDirty(true); setNote(""); }}
          placeholder={metricActive() ? "t/ha" : tx("tons/ac")}
        />
      </label>
      <button type="submit" className="sp-link">{tx("Save yield")}</button>
      <button type="button" className="sp-link" onClick={() => { commit(null); setText(""); setDirty(true); setNote(tx("Cleared")); props.onSaved(); }}>{tx("Clear")}</button>
      {note ? <p className="sp-meta">{note}</p> : null}
    </form>
  );
}

function TargetLine(props: { docId: string; season: number; scopeId: string; nutrient: Nutrient; onSaved: () => void }) {
  const [text, setText] = useState("");
  return (
    <form onSubmit={(event) => {
      event.preventDefault();
      const value = text.trim() === "" ? null : metricActive() ? lbPerAcFromKgHaText(text, null) : Number(text);
      if (value != null && (!Number.isFinite(value) || value < 0)) return;
      saveSeasonTarget(props.docId, props.season, props.scopeId, props.nutrient, value);
      props.onSaved();
      setText("");
    }}>
      <label className="sp-meta">
        {tx("Season target, lb/ac. Blank does not invent one.")}
        <input className="sp-input" inputMode="decimal" aria-label={tx("Season target pounds per acre")} value={text} onChange={(event) => setText(event.target.value)} placeholder={tx("Only if you are setting one")} />
      </label>
      <button type="submit" className="sp-link">{tx("Save target")}</button>
    </form>
  );
}

function TestsHub(props: { reports: LabReport[]; onBack: () => void; onOpen: (id: string) => void; onLab: (kind: "soil" | "tissue") => void; onJar: () => void }) {
  return (
    <div className="sp-list">
      <p>{tx("All evidence for this scope, in one place. Soil lab, tissue lab, and jar texture. No home nutrient kit.")}</p>
      <button type="button" onClick={() => props.onLab("soil")}><b>{tx("Soil lab")}</b><span className="sp-meta">{tx("Nutrients and texture from your lab.")}</span></button>
      <button type="button" onClick={() => props.onLab("tissue")}><b>{tx("Petiole / crop lab")}</b><span className="sp-meta">{tx("Tissue results, with sample stage.")}</span></button>
      <button type="button" onClick={props.onJar}><b>{tx("Jar texture")}</b><span className="sp-meta">{tx("Soil texture only. No nutrient reading.")}</span></button>
      <h2>{tx("Saved evidence")}</h2>
      {props.reports.length === 0 ? <p>{tx("No lab reports saved for this scope yet.")}</p> : props.reports.map((report) => <ReportLine key={report.id} report={report} onOpen={() => props.onOpen(report.id)} />)}
      <button type="button" className="sp-link" onClick={props.onBack}>{tx("Back to season plan")}</button>
    </div>
  );
}

function LabEntry(props: { doc: FieldDoc; scopeId: string; season: number; today: string; initialKind?: "soil" | "tissue"; initialTissue?: "" | "petiole" | "blade"; backLabel: string; onBack: () => void; onSaved: () => void }) {
  const [kind, setKind] = useState<"soil" | "tissue">(props.initialKind ?? "soil");
  const [tissue, setTissue] = useState<"" | "petiole" | "blade">(props.initialTissue ?? "");
  const [timing, setTiming] = useState<"" | "bloom" | "veraison">("");
  const [date, setDate] = useState("");
  const [lab, setLab] = useState("");
  const [method, setMethod] = useState("");
  const [depth, setDepth] = useState("");
  const [fileName, setFileName] = useState("");
  const [fileData, setFileData] = useState("");
  const [rows, setRows] = useState([{ nutrient: "K", value: "", unit: "", method: "" }]);
  const [review, setReview] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const dirty = !!(date || lab || fileData || rows.some((row) => row.value));
  const ready = !!date && (kind === "soil" || tissue !== "") && (!!fileData || rows.some((row) => row.value.trim() && row.unit.trim()));

  function back() {
    if (dirty && !confirmDiscard) {
      setConfirmDiscard(true);
      return;
    }
    props.onBack();
  }

  function save() {
    const reportMethod = kind === "soil" ? soilReportMethod(method, rows.map((row) => row.method)) : method.trim();
    const report: LabReport = {
      id: crypto.randomUUID(),
      fieldId: props.doc.id,
      scopeId: props.scopeId,
      kind,
      tissue: kind === "tissue" ? tissue : "",
      timing: kind === "tissue" ? timing : "",
      date,
      lab: lab.trim(),
      method: reportMethod,
      depth: depth.trim(),
      fileName,
      fileData,
      results: rows.filter((row) => row.value.trim()).map((row) => {
        const resultMethod = kind === "soil" ? soilResultMethod(reportMethod, row.method) : "";
        return {
          nutrient: row.nutrient,
          value: row.value.trim(),
          unit: row.unit.trim(),
          ...(resultMethod ? { method: resultMethod } : {}),
        };
      }),
      savedAt: new Date().toISOString(),
    };
    saveReport(report);
    props.onSaved();
  }

  if (review) {
    const shownMethod = kind === "soil" ? soilReportMethod(method, rows.map((row) => row.method)) : method.trim();
    const shownDepth = depth.trim();
    return (
      <div>
        <h2>{tx("Review results")}</h2>
        <p className="sp-meta">{kind} · {date} · {reportTitle({ lab, date })} {tx("· scope")} {props.scopeId === "field" ? "Whole field" : props.scopeId}</p>
        {fileName ? <p>{tx("Original file kept:")} {fileName}{tx(". Unread files are not turned into numbers.")}</p> : <p>{tx("No file attached. Only the values you typed are saved.")}</p>}
        <p>{tx("Method ·")} {shownMethod || "—"}</p>
        <p>{tx("Depth ·")} {shownDepth || "—"}</p>
        {rows.filter((row) => row.value.trim()).map((row) => (
          <p key={`${row.nutrient}-${row.value}`}>
            {kind === "soil"
              ? soilResultText({ nutrient: row.nutrient, value: row.value, unit: row.unit, method: soilResultMethod(shownMethod, row.method), missingUnit: true })
              : `${row.nutrient} ${row.value} ${row.unit || "unit missing"}`}
          </p>
        ))}
        <p className="sp-meta">{tx("Saving stores the report. It does not calculate a fertilizer rate.")}</p>
        <button type="button" className="sp-primary" onClick={save}>{tx("Save results")}</button>
        <button type="button" className="sp-link" onClick={() => setReview(false)}>{tx("Back to entry")}</button>
      </div>
    );
  }

  return (
    <div>
      <button type="button" className="sp-link" onClick={back}>{props.backLabel}</button>
      {confirmDiscard ? (
        <p className="sp-card">{tx("Discard this draft?")}
          <button type="button" className="sp-link" onClick={props.onBack}>{tx("Discard")}</button>
          <button type="button" className="sp-link" onClick={() => setConfirmDiscard(false)}>{tx("Keep editing")}</button>
        </p>
      ) : null}
      <div className="sp-says">
        <button type="button" className={kind === "soil" ? "is-on" : ""} onClick={() => setKind("soil")}>{tx("Soil lab")}</button>
        <button type="button" className={kind === "tissue" ? "is-on" : ""} onClick={() => setKind("tissue")}>{tx("Petiole / crop lab")}</button>
      </div>
      {kind === "tissue" ? (
        <>
          <label className="sp-meta">{tx("Tissue")}
            <select className="sp-select" aria-label={tx("Tissue subtype")} value={tissue} onChange={(event) => setTissue(event.target.value as "" | "petiole" | "blade")}>
              <option value="">{tx("Choose petiole or leaf blade")}</option>
              <option value="petiole">{tx("Petiole")}</option>
              <option value="blade">{tx("Leaf blade")}</option>
            </select>
          </label>
          <label className="sp-meta">{tx("Timing")}
            <select className="sp-select" aria-label={tx("Sample timing")} value={timing} onChange={(event) => setTiming(event.target.value as "" | "bloom" | "veraison")}>
              <option value="">{tx("Not on the report")}</option>
              <option value="bloom">{tx("Bloom")}</option>
              <option value="veraison">{tx("Veraison")}</option>
            </select>
          </label>
        </>
      ) : null}
      <label className="sp-meta">{tx("Sample date")}
        <input className="sp-input" type="date" aria-label={tx("Sample date")} value={date} onChange={(event) => setDate(event.target.value)} />
      </label>
      <label className="sp-meta">{tx("Lab / report name")}
        <input className="sp-input" aria-label={tx("Lab name")} value={lab} onChange={(event) => setLab(event.target.value)} placeholder={tx("Enter lab name")} />
      </label>
      <label className="sp-upload">
        <span>{tx("Upload report")}</span>
        <input aria-label={tx("Upload report")} type="file" accept="application/pdf,image/*" onChange={(event) => {
          const file = event.target.files?.[0];
          if (!file) return;
          if (file.size > 1_500_000) {
            setFileName("");
            setFileData("");
            return;
          }
          const reader = new FileReader();
          reader.onload = () => {
            setFileName(file.name);
            setFileData(typeof reader.result === "string" ? reader.result : "");
          };
          reader.readAsDataURL(file);
        }} />
        <span className="sp-meta">{fileName || "PDF or photo. The original is kept with the results. Files over 1.5 MB need a smaller copy."}</span>
      </label>
      <p>{tx("Or enter results. Nothing is inferred from an unread report.")}</p>
      {rows.map((row, index) => (
        <div key={index} className="sp-lab-grid">
          <select className="sp-select" aria-label={tx("Nutrient")} value={row.nutrient} onChange={(event) => setRows(rows.map((item, at) => at === index ? { ...item, nutrient: event.target.value } : item))}>
            {NUTRIENTS.map((nutrient) => <option key={nutrient} value={nutrient}>{elementLabel(nutrient)}</option>)}
          </select>
          <input className="sp-input" aria-label={tx("Result")} inputMode="decimal" placeholder={tx("Value")} value={row.value} onChange={(event) => setRows(rows.map((item, at) => at === index ? { ...item, value: event.target.value } : item))} />
          <input className="sp-input" aria-label={tx("Unit")} placeholder={tx("Unit")} list={kind === "soil" ? "soil-result-units" : undefined} value={row.unit} onChange={(event) => setRows(rows.map((item, at) => at === index ? { ...item, unit: event.target.value } : item))} />
          {kind === "soil" ? (
            <select className="sp-select sp-lab-method" aria-label={tx("Result method")} value={row.method || suggestedSoilMethod(method)} onChange={(event) => setRows(rows.map((item, at) => at === index ? { ...item, method: event.target.value } : item))}>
              <option value="">{tx("Report method")}</option>
              {SOIL_METHOD_PICKS.map((item) => <option key={item} value={item}>{item}</option>)}
            </select>
          ) : null}
        </div>
      ))}
      {kind === "soil" ? (
        <datalist id="soil-result-units">
          <option value="ppm" />
          <option value="mg/kg" />
          <option value="meq/100g" />
        </datalist>
      ) : null}
      <button type="button" className="sp-link" onClick={() => setRows([...rows, { nutrient: "N", value: "", unit: "", method: "" }])}>{tx("Add another result")}</button>
      <label className="sp-meta">{tx("Method")}
        <input className="sp-input" aria-label={tx("Method")} value={method} onChange={(event) => setMethod(event.target.value)} placeholder={tx("As printed on the report")} />
      </label>
      <label className="sp-meta">{tx("Sample depth")}
        <input className="sp-input" aria-label={tx("Sample depth")} value={depth} onChange={(event) => setDepth(event.target.value)} placeholder={tx("As printed on the report")} />
      </label>
      <button type="button" className="sp-primary" disabled={!ready} onClick={() => setReview(true)}>{tx("Review results")}</button>
      {!ready ? <p className="sp-meta">{tx("Add the date, tissue type when needed, and a file or a result with its unit. A blank name is saved as Lab report and the year.")}</p> : null}
      <p className="sp-meta">{tx("Season")} {props.season}{tx(". Today is")} {props.today}{tx(". A matched soil result can change this season's Planned number.")}</p>
    </div>
  );
}

function TheoryText(props: { theory: TheoryLine; acres: string }) {
  const { theory } = props;
  return (
    <>
      <span className="sp-theory-mark" aria-hidden="true">
        <svg viewBox="0 0 16 16" width="13" height="13">
          <g fill="currentColor">
            <circle cx="8" cy="2.6" r="1.35" />
            <circle cx="8" cy="13.4" r="1.35" />
            <circle cx="2.6" cy="8" r="1.35" />
            <circle cx="13.4" cy="8" r="1.35" />
            <circle cx="4.4" cy="4.4" r="1.05" />
            <circle cx="11.6" cy="4.4" r="1.05" />
            <circle cx="4.4" cy="11.6" r="1.05" />
            <circle cx="11.6" cy="11.6" r="1.05" />
            <circle cx="8" cy="8" r="1.15" />
          </g>
        </svg>
      </span>
      <span>
        {tx("Theory")}
        {" · "}
        <span className={theory.missing.includes("crop") ? "is-miss" : ""}>{theory.cropLabel}</span>
        {" · "}
        <span className={theory.missing.includes("acres") ? "is-miss" : ""}>{props.acres}</span>
        {" · "}
        <span className={theory.missing.includes("stage") ? "is-miss" : ""}>
          {theory.stageDots && theory.stageDots.length > 0 ? (
            <span className="sp-stage-dots" aria-label={theory.stageDots.map((dot) => `${dot.name} ${dot.stage}`).join(", ")}>
              {theory.stageDots.map((dot) => <i key={dot.id || dot.name} style={{ background: dot.color }} />)}
            </span>
          ) : (theory.stage || "Dormant")}
        </span>
        {" · "}
        <span>{theory.sends === 1 ? "1 send" : `${theory.sends} sends`}</span>
      </span>
    </>
  );
}

function JarCapture(props: { doc: FieldDoc; scopeId: string; today: string; backLabel: string; onBack: () => void; onSaved: () => void }) {
  const existing = jarDraft(props.doc.id, props.scopeId);
  const saved = existing?.status === "saved" ? existing : null;
  const [unit, setUnit] = useState<JarDraft["unit"]>(saved?.unit ?? "%");
  const [sand, setSand] = useState(saved?.sand ?? "");
  const [silt, setSilt] = useState(saved?.silt ?? "");
  const [clay, setClay] = useState(saved?.clay ?? "");
  const [note, setNote] = useState(saved?.note ?? "");
  const parsed = layerPercents(sand, silt, clay);

  function save() {
    const built = jarTextureRecord({
      fieldId: props.doc.id,
      scopeId: props.scopeId,
      unit, sand, silt, clay, note,
      today: props.today,
    });
    if (!built.ok) return;
    saveJarDraft(built.draft);
    const book = readBook();
    book.results = [...(book.results ?? []), {
      id: crypto.randomUUID(),
      fieldId: props.doc.id,
      zoneId: props.scopeId === "field" ? "" : props.scopeId,
      test: "jar",
      date: props.today,
      method: "jar",
      sand: built.draft.sandPct,
      silt: built.draft.siltPct,
      clay: built.draft.clayPct,
      texture: built.draft.texture,
    }];
    writeBook(book);
    props.onSaved();
  }

  return (
    <div>
      <button type="button" className="sp-link" onClick={props.onBack}>{props.backLabel}</button>
      <h2>{tx("Jar texture")}</h2>
      <p className="sp-meta">{tx("Enter your jar readings. Texture only, no nutrients.")}</p>
      <label className="sp-meta">{tx("Readings in")}
        <select className="sp-select" aria-label={tx("Readings in")} value={unit} onChange={(event) => setUnit(event.target.value as JarDraft["unit"])}>
          <option value="%">%</option>
          <option value="cm">{tx("cm")}</option>
          <option value="mm">mm</option>
          <option value="in">in</option>
        </select>
      </label>
      <label className="sp-meta">{tx("Sand")} <input className="sp-input" aria-label={tx("Sand")} inputMode="decimal" value={sand} onChange={(event) => setSand(event.target.value)} /></label>
      <label className="sp-meta">{tx("Silt")} <input className="sp-input" aria-label={tx("Silt")} inputMode="decimal" value={silt} onChange={(event) => setSilt(event.target.value)} /></label>
      <label className="sp-meta">{tx("Clay")} <input className="sp-input" aria-label={tx("Clay")} inputMode="decimal" value={clay} onChange={(event) => setClay(event.target.value)} /></label>
      <label className="sp-meta">{tx("Sample note (optional)")} <input className="sp-input" aria-label={tx("Sample note")} value={note} onChange={(event) => setNote(event.target.value)} /></label>
      <p className="sp-meta">{parsed.ok ? `${parsed.texture} · ${formatPlanLb(parsed.sand)}% sand · ${formatPlanLb(parsed.silt)}% silt · ${formatPlanLb(parsed.clay)}% clay` : parsed.reason}</p>
      <button type="button" className="sp-primary" disabled={!parsed.ok} onClick={save}>{tx("Save texture")}</button>
    </div>
  );
}

function takeJarResult(fieldId: string, scopeId: string, draft: JarDraft): SoilTestResult | null {
  const book = readBook();
  const zone = scopeId === "field" ? "" : scopeId;
  const results = book.results ?? [];
  let found: SoilTestResult | null = null;
  const next: SoilTestResult[] = [];
  for (let index = results.length - 1; index >= 0; index -= 1) {
    const row = results[index]!;
    const match = !found && row.fieldId === fieldId && row.test === "jar" && (row.zoneId || "") === zone && row.texture === draft.texture && row.date === (draft.savedAt || draft.started);
    if (match) {
      found = row;
      continue;
    }
    next.push(row);
  }
  next.reverse();
  if (found) writeBook({ ...book, results: next });
  return found;
}

function TextureReview(props: { doc: FieldDoc; scopeId: string; onEdit: () => void; onBack: () => void; onRemoved: (payload: { draft: JarDraft; result: SoilTestResult | null }) => void }) {
  const draft = jarDraft(props.doc.id, props.scopeId);
  const saved = draft?.status === "saved" ? draft : null;
  const parsed = saved ? layerPercents(saved.sand, saved.silt, saved.clay) : { ok: false as const, reason: "No saved texture." };
  const [ask, setAsk] = useState(false);
  if (!saved || !parsed.ok) {
    return <div><p>{parsed.ok ? "" : parsed.reason}</p><button type="button" className="sp-link" onClick={props.onBack}>{tx("Back to Plan")}</button></div>;
  }
  function remove() {
    const gone = deleteJarDraft(props.doc.id, props.scopeId);
    if (!gone) return;
    const result = takeJarResult(props.doc.id, props.scopeId, gone);
    props.onRemoved({ draft: gone, result });
  }
  return (
    <div>
      <h2>{parsed.texture}</h2>
      <p className="sp-meta">{formatPlanLb(parsed.sand)}{tx("% sand ·")} {formatPlanLb(parsed.silt)}{tx("% silt ·")} {formatPlanLb(parsed.clay)}{tx("% clay")}</p>
      <p className="sp-meta">{saved.unit === "%" ? "entered as %" : `from ${saved.sand}/${saved.silt}/${saved.clay} ${saved.unit}`}</p>
      {saved.note ? <p className="sp-meta">{saved.note}</p> : null}
      <TextureDot sand={parsed.sand} silt={parsed.silt} clay={parsed.clay} />
      <p className="sp-meta">
        {tx("Classified with the USDA texture rules.")}
        {" "}
        <a href="https://www.nrcs.usda.gov/resources/education-and-teaching-materials/soil-texture-calculator" target="_blank" rel="noreferrer">{tx("USDA soil texture calculator")}</a>
      </p>
      {ask ? (
        <div className="sp-card">
          <p>{tx("Delete this jar record?")}</p>
          <div className="sp-foot">
            <button type="button" className="sp-link" onClick={() => setAsk(false)}>{tx("Cancel")}</button>
            <button type="button" className="sp-primary" onClick={remove}>{tx("Delete")}</button>
          </div>
        </div>
      ) : (
        <button type="button" className="sp-link" onClick={() => setAsk(true)}>{tx("Delete")}</button>
      )}
      <button type="button" className="sp-link" onClick={props.onEdit}>{tx("Edit")}</button>
      <button type="button" className="sp-link" onClick={props.onBack}>{tx("Back to Plan")}</button>
    </div>
  );
}

function TextureDot(props: { sand: number; silt: number; clay: number }) {
  const x = 20 + (props.silt + props.clay / 2) * 1.6;
  const y = 180 - props.clay * 1.6;
  return (
    <svg viewBox="0 0 200 200" width="220" height="200" role="img" aria-label={tx("Texture triangle")}>
      <polygon points="100,16 16,180 184,180" fill="#182118" stroke="#e0b84c" strokeWidth="2" />
      <circle cx={x} cy={y} r="6" fill="#e0b84c" />
      <text x="100" y="14" textAnchor="middle" fill="#9caf88" fontSize="11">{tx("Clay")}</text>
      <text x="8" y="196" fill="#9caf88" fontSize="11">{tx("Sand")}</text>
      <text x="150" y="196" fill="#9caf88" fontSize="11">{tx("Silt")}</text>
    </svg>
  );
}
