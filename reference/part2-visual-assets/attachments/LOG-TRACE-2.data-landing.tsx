import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  ChevronDown,
  ChevronRight,
  Droplets,
  Flower2,
  Grape,
  Hourglass,
  Leaf,
  Moon,
  Scissors,
  Snowflake,
  Sprout,
  Sun,
  Wrench,
} from "lucide-react";
import { BUDGET, MACRO, MICRO, budgetRow, formatBudget, mapBudgetGroups, type BudgetKind, type Nutrient } from "@/lib/field/budget";
import { readBudgetStage, writeBudgetStage } from "@/lib/field/budget-stage";
import { activeValves, activeVarietals } from "@/lib/field/doc";
import { hoursTotal, laborInSpan } from "@/lib/field/labor";
import { displayAcres, formatFixed } from "@/lib/field/math";
import { STOCK_NUTRIENTS } from "@/lib/field/stock";
import type { BookSettings, FieldDoc, LaborEntry } from "@/lib/field/types";
import { acresToArea, areaSuffix, formatDay, ftToLength, galToVolume, lengthSuffix, timeInZone, volumeSuffix } from "@/lib/field/units";
import { addDays, nextRun, runGallons, runsInRange, valveFlow, vinesOnValveAndVarietal, weekdayUTC } from "@/lib/field/water";
import { capFactor, listenSoil } from "@/lib/field/soil-status";
import { appliedFromDoc } from "@/lib/field/sends";
import { ElementGroup, ElementMark } from "./element-mark";
import { Sheet } from "./panels";
import { ScopeChip, ScopeRow } from "./scope-chip";
import { useBackLayer } from "./use-back";

const SNAPSHOT: Nutrient[] = ["N", "P", "K", "Ca", "Mg", "S", "Zn", "B"];
const ENTER_NUTS: Nutrient[] = ["Mn", "Fe", "Cu"];
/* Collapse is the reverse of expand: fade the table layer fully out, clip the
   card, then move the shared rows with transforms only, then fade the bars in.
   The table layer (stage chips, numbers, extra rows) never shares a frame with
   the move, and nothing paints outside the card. */
const HIDE_MS = 140;
const MOVE_MS = 240;
const SHOW_MS = 110;
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const STAGE_ICON: Record<string, typeof Leaf> = {
  Dormant: Moon,
  Budbreak: Sprout,
  Shoot: Leaf,
  Bloom: Flower2,
  Set: Grape,
  Lag: Hourglass,
  Veraison: Sun,
  Harvest: Scissors,
  Post: Leaf,
  "Pre-bud": Snowflake,
  Flush: Droplets,
  Repair: Wrench,
};

type SendLog = {
  id: string;
  date: string;
  title: string;
  kind: "Foliar" | "Soil";
  varietal: string;
  total: number;
  unit: "g" | "lb";
  note: string;
  bottle: string;
  containers: number;
  nutrients: Partial<Record<Nutrient, number>>;
  /** LOG-TRACE-2. Set on a test log row (no nutrients, total 0). */
  test?: { value: number | null; method: string };
};

type FlipPin = { key: string; left: number; top: number; w: number; h: number };
type FlipJob = { first: Map<string, DOMRect>; firstH: number; morphH: number; pins: FlipPin[]; opening: boolean; scrollTop: number };

function clearFlipStyles(root: ParentNode) {
  root.querySelectorAll<HTMLElement>("[data-flip], .dt-extra, .el-mark").forEach((el) => {
    el.style.transition = "";
    el.style.transform = "";
    el.style.transformOrigin = "";
    el.style.opacity = "";
    el.style.position = "";
    el.style.left = "";
    el.style.top = "";
    el.style.width = "";
    el.style.height = "";
    el.style.margin = "";
    el.style.overflow = "";
    el.style.pointerEvents = "";
    el.style.zIndex = "";
    el.style.removeProperty("--d");
  });
}

function mondayWeek(anchor: string) {
  const dow = weekdayUTC(anchor);
  const start = addDays(anchor, dow === 0 ? -6 : 1 - dow);
  return { start, end: addDays(start, 6) };
}

function areaLabel(acres: number, settings: BookSettings) {
  const shown = acresToArea(acres, settings.areaUnit);
  return `${formatFixed(shown, shown >= 10 ? 1 : 2)} ${areaSuffix(settings.areaUnit)}`;
}

function clockShort(hm: string) {
  const [hStr, mStr] = (hm || "00:00").split(":");
  const h = Number(hStr) || 0;
  const m = Number(mStr) || 0;
  const suffix = h >= 12 ? "p" : "a";
  const h12 = h % 12 || 12;
  return `${h12}:${String(m).padStart(2, "0")}${suffix}`;
}

function num1(n: number) {
  return formatFixed(n, Number.isInteger(Math.round(n * 10) / 10) && Math.abs(n - Math.round(n)) < 0.05 ? 0 : 1);
}

export function DataLanding(props: {
  doc: FieldDoc;
  fields: FieldDoc[];
  settings: BookSettings;
  today: string;
  zone: string;
  onActive: (id: string) => void;
  onInfoField: () => void;
  onInfoVarietal: (id: string) => void;
  onValve: (id: string) => void;
  onAddValve: () => void;
  onAddVarietal: () => void;
  onPostLabor: (varietalId?: string) => void;
  onOpenLabor?: () => void;
  onExportCsv: () => void;
  onExportJson: () => void;
  footer?: ReactNode;
}) {
  const { doc, settings, today } = props;
  const [open, setOpen] = useState(false);
  const [scope, setScope] = useState<string>("field");
  const [kind, setKind] = useState<BudgetKind>("foliar");
  const [logsOn, setLogsOn] = useState(false);
  const [logId, setLogId] = useState<string | null>(null);
  const [full, setFull] = useState(false);
  const [phase, setPhase] = useState<"idle" | "hide" | "move" | "show">("idle");
  const cardRef = useRef<HTMLElement>(null);
  const morphRef = useRef<HTMLDivElement>(null);
  const flipJob = useRef<FlipJob | null>(null);
  const dirRef = useRef<"open" | "close">("open");
  const [soilRev, setSoilRev] = useState(0);
  const [stageByKind, setStageByKind] = useState<Record<BudgetKind, string>>(() => ({
    foliar: readBudgetStage(doc.id, "foliar"),
    soil: readBudgetStage(doc.id, "soil"),
  }));
  useBackLayer("pop", open, () => setOpen(false));
  useEffect(() => listenSoil(() => setSoilRev((n) => n + 1)), []);
  useEffect(() => {
    if (phase !== "hide") return;
    const card = cardRef.current;
    const morph = morphRef.current;
    if (card) {
      card.style.overflow = "hidden";
      card.style.flexShrink = "0";
    }
    if (morph) morph.style.overflow = "hidden";
    const timer = window.setTimeout(() => {
      const host = cardRef.current;
      const root = morphRef.current;
      if (!host || !root) {
        setPhase("idle");
        return;
      }
      const first = new Map<string, DOMRect>();
      root.querySelectorAll<HTMLElement>("[data-flip]").forEach((el) => {
        if (el.classList.contains("is-enter")) return;
        const rect = el.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) first.set(el.dataset.flip || "", rect);
      });
      const scroller = host.closest(".fx-body");
      /* Lock the card before the layout switch so the page does not jump and
         the measured origins stay valid for the transform-only move. */
      host.style.overflow = "hidden";
      host.style.flexShrink = "0";
      host.style.height = `${host.getBoundingClientRect().height}px`;
      root.style.overflow = "hidden";
      root.style.minHeight = `${root.getBoundingClientRect().height}px`;
      flipJob.current = {
        first,
        firstH: host.getBoundingClientRect().height,
        morphH: root.getBoundingClientRect().height,
        pins: [],
        opening: dirRef.current === "open",
        scrollTop: scroller instanceof HTMLElement ? scroller.scrollTop : 0,
      };
      setFull(dirRef.current === "open");
      setPhase("move");
    }, HIDE_MS);
    return () => window.clearTimeout(timer);
  }, [phase]);
  useLayoutEffect(() => {
    const card = cardRef.current;
    const morph = morphRef.current;
    const job = flipJob.current;
    if (phase !== "move" || !job || !card || !morph) return;
    clearFlipStyles(morph);
    const scroller = card.closest(".fx-body");
    if (scroller instanceof HTMLElement) scroller.scrollTop = job.scrollTop;
    card.style.overflow = "hidden";
    card.style.flexShrink = "0";
    card.style.transition = "none";
    morph.style.overflow = "hidden";
    morph.style.transition = "none";
    const rows = [...morph.querySelectorAll<HTMLElement>("[data-flip]")].filter((el) => !el.classList.contains("is-enter"));
    const last = new Map<string, DOMRect>();
    rows.forEach((el) => last.set(el.dataset.flip || "", el.getBoundingClientRect()));
    const morphBox = morph.getBoundingClientRect();
    let contentBottom = morphBox.top;
    last.forEach((rect) => {
      if (rect.height > 0) contentBottom = Math.max(contentBottom, rect.bottom);
    });
    morph.querySelectorAll<HTMLElement>(".dt-extra, .dt-band").forEach((el) => {
      const rect = el.getBoundingClientRect();
      if (rect.height > 0) contentBottom = Math.max(contentBottom, rect.bottom);
    });
    const naturalMorph = Math.max(1, Math.round(contentBottom - morphBox.top));
    const naturalH = Math.max(1, Math.round(job.firstH - job.morphH + naturalMorph));
    const clipH = Math.max(job.firstH, naturalH);
    const clipMorph = Math.max(job.morphH, naturalMorph);
    card.style.height = `${clipH}px`;
    morph.style.minHeight = `${clipMorph}px`;
    rows.forEach((el) => {
      const from = job.first.get(el.dataset.flip || "");
      const to = last.get(el.dataset.flip || "");
      if (!from || !to) return;
      el.style.transition = "none";
      el.style.transform = `translate(${from.left - to.left}px, ${from.top - to.top}px)`;
    });
    void card.offsetHeight;
    rows.forEach((el) => {
      if (!job.first.has(el.dataset.flip || "")) return;
      el.style.transition = `transform ${MOVE_MS}ms linear`;
      el.style.transform = "translate(0px, 0px)";
    });
    let settle = 0;
    const timer = window.setTimeout(() => {
      card.style.transition = `height ${SHOW_MS}ms linear`;
      morph.style.transition = `min-height ${SHOW_MS}ms linear`;
      card.style.height = `${naturalH}px`;
      morph.style.minHeight = `${naturalMorph}px`;
      settle = window.setTimeout(() => {
        card.style.height = "";
        card.style.flexShrink = "";
        card.style.transition = "";
        morph.style.minHeight = "";
        morph.style.overflow = "";
        morph.style.transition = "";
        clearFlipStyles(morph);
        flipJob.current = null;
        setPhase("show");
      }, SHOW_MS + 30);
    }, MOVE_MS + 20);
    return () => {
      window.clearTimeout(timer);
      window.clearTimeout(settle);
    };
  }, [phase, full]);
  useEffect(() => {
    if (phase !== "show") return;
    const timer = window.setTimeout(() => {
      const card = cardRef.current;
      if (card) {
        card.style.overflow = "";
        card.style.flexShrink = "";
      }
      setPhase("idle");
    }, SHOW_MS + 30);
    return () => window.clearTimeout(timer);
  }, [phase]);
  const toggleFull = () => {
    if (phase !== "idle") return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduce) {
      setFull((value) => !value);
      return;
    }
    dirRef.current = full ? "close" : "open";
    const card = cardRef.current;
    if (card) {
      card.style.overflow = "hidden";
      card.style.flexShrink = "0";
    }
    setPhase("hide");
  };
  useEffect(() => {
    setScope("field");
    setLogId(null);
    setStageByKind({
      foliar: readBudgetStage(doc.id, "foliar"),
      soil: readBudgetStage(doc.id, "soil"),
    });
  }, [doc.id]);
  const rememberStage = (name: string) => {
    writeBudgetStage(doc.id, kind, name);
    setStageByKind((current) => ({ ...current, [kind]: name }));
  };

  const varietals = activeVarietals(doc);
  const groups = useMemo(() => mapBudgetGroups(doc), [doc]);
  const varietal = scope === "field" ? null : varietals.find((item) => item.id === scope) ?? null;
  const scopeAcres = varietal
    ? groups.find((group) => group.id === `varietal:${varietal.id}`)?.acres ?? 0
    : displayAcres(doc).acres;
  const spec = BUDGET[kind];
  const stages = spec.stages as readonly string[];
  const stage = stages.includes(stageByKind[kind]) ? stageByKind[kind] : stages[0];
  const stageIndex = stages.indexOf(stage);
  const zoneId = varietal?.id ?? "";
  const varietalIds = zoneId ? [zoneId] : varietals.map((item) => item.id);
  const mulFor = (nutrient: Nutrient) => {
    void soilRev;
    return capFactor(doc.id, kind, zoneId, nutrient, today, varietalIds);
  };
  const year = today.slice(0, 4);
  const visible = props.fields.filter((field) => !field.deletedAt && (!field.archivedAt || field.id === doc.id));
  const week = mondayWeek(today);
  const nowTime = timeInZone(props.zone);
  const valves = activeValves(doc).filter((valve) => !varietal || vinesOnValveAndVarietal(doc, valve.id, varietal.id) > 0);
  const valveIds = new Set(valves.map((valve) => valve.id));
  const weekRows = laborInSpan(doc.labor, week.start, week.end, "all", "all", doc.projects).filter((entry) => inScope(entry, varietal?.id ?? "", valveIds));
  const hours = hoursTotal(weekRows);
  const gallons = valves.map((valve) => ({
    valve,
    gal: runsInRange(doc.runs, week.start, week.end, valve.id).reduce((sum, run) => sum + runGallons(doc, valve, run), 0),
    next: nextRun(doc.schedules, valve.id, today, nowTime),
    names: valveFlow(doc, valve, today).lines.map((line) => line.name).filter((name) => !varietal || name === varietal.name),
  }));
  const logs = kind === "foliar" ? foliarLogs(doc, varietal?.id ?? "") : soilLogs(doc, varietal?.id ?? "");
  const picked = logs.find((item) => item.id === logId) ?? null;
  const sendCount = logs.filter((item) => !item.test).length;
  const rowLength = Math.round(ftToLength(doc.vinesPerRow * doc.vineFt, settings.lengthUnit));
  const facts = varietal
    ? `${varietal.rootstock.trim() || "—"} · ${varietal.yearPlanted ?? "—"} · ${areaLabel(scopeAcres, settings)}`
    : `${areaLabel(scopeAcres, settings)} · ${doc.rows} rows · ${rowLength} ${lengthSuffix(settings.lengthUnit)} · ZIP ${doc.weatherZip || "—"}`;

  const pickScope = (id: string) => {
    setScope(id);
    setLogId(null);
  };

  return (
    <section className="fx-page dt-page" aria-label="Data">
      <header className="dt-top">
        <h1>Data</h1>
      </header>
      <div className="fx-body">
        <div className="dt-switch">
          <button type="button" className="dt-field" aria-expanded={open} aria-haspopup="listbox" onClick={() => setOpen((value) => !value)}>
            <b>{doc.name}</b>
            <ChevronDown size={22} />
          </button>
          <div className="dt-year" aria-label={`Year ${year}`}>{year}</div>
        </div>
        {open ? (
          <div className="dt-menu" role="listbox" aria-label="Fields">
            {visible.map((field) => (
              <button key={field.id} type="button" role="option" aria-selected={field.id === doc.id} onClick={() => { props.onActive(field.id); setOpen(false); }}>
                {field.name}
              </button>
            ))}
          </div>
        ) : null}

        <ScopeRow label="Scope">
          <ScopeChip label="Whole field" pressed={!varietal} onClick={() => pickScope("field")} />
          {varietals.map((item) => (
            <ScopeChip key={item.id} label={item.name} color={item.color} dot pressed={varietal?.id === item.id} onClick={() => pickScope(item.id)} />
          ))}
          {varietals.length === 0 ? (
            <button type="button" className="dt-add-pill" onClick={props.onAddVarietal}>Add varietal</button>
          ) : null}
        </ScopeRow>

        <article className={`dt-card${phase !== "idle" ? " is-anim" : ""}`} ref={cardRef}>
          <header className="dt-card-head">
            <h2>{varietal ? varietal.name : doc.name}</h2>
            <button type="button" className="dt-info" onClick={() => (varietal ? props.onInfoVarietal(varietal.id) : props.onInfoField())}>Info</button>
          </header>
          <p className="dt-facts">{facts}</p>
          <div className="dt-tools">
            <div className="dt-seg" role="group" aria-label="Budget">
              <button type="button" aria-pressed={kind === "foliar"} onClick={() => { setKind("foliar"); setLogId(null); }}>Foliar (g)</button>
              <button type="button" aria-pressed={kind === "soil"} onClick={() => { setKind("soil"); setLogId(null); }}>Soil (lb)</button>
            </div>
            <button type="button" className="dt-logs-toggle" aria-pressed={logsOn} onClick={() => setLogsOn((value) => !value)}>
              {kind === "foliar" ? "Foliar logs" : "Soil logs"}
            </button>
          </div>
          {logsOn ? (
            <ul className="dt-logs">
              {logs.length === 0 ? <li className="dt-quiet">No sends yet. Sends are logged on Apply.</li> : logs.map((log) => (
                <li key={log.id}>
                  <button type="button" className={log.id === logId ? "is-on" : ""} aria-pressed={log.id === logId} onClick={() => setLogId((current) => current === log.id ? null : log.id)}>
                    <b>{log.title}</b>
                    <small>{log.test ? `${formatDay(log.date)} · Test · ${log.varietal}${log.note ? ` · ${log.note}` : ""}` : `${formatDay(log.date)} · ${log.kind} · ${log.varietal} · ${formatBudget(log.total)} ${log.unit}${log.note ? ` · ${log.note}` : ""}`}</small>
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
          <div className={`dt-morph${full ? " is-full" : ""}${phase === "hide" ? " is-hide" : ""}${phase === "move" ? " is-move" : ""}${phase === "show" ? " is-show" : ""}`} ref={morphRef}>
            <div className="dt-extra" data-extra="lead" inert={!full}>
              <div className="dt-rail" role="group" aria-label="Stage">
                {stages.map((name) => {
                  const Icon = STAGE_ICON[name] ?? Leaf;
                  return (
                    <button key={name} type="button" aria-pressed={name === stage} onClick={() => rememberStage(name)}>
                      <Icon size={18} />
                      {name}
                    </button>
                  );
                })}
              </div>
              <button
                type="button"
                className="dt-advance"
                disabled={stageIndex >= stages.length - 1}
                onClick={() => {
                  const next = stages[stageIndex + 1];
                  if (next) rememberStage(next);
                }}
              >
                Advance stage
              </button>
              <h3>Budget</h3>
              <div className="dt-thead">
                <span />
                <span>Applied</span>
                <span>Expected</span>
                <span>Cap</span>
                <span>Left</span>
                <span>In tank</span>
              </div>
              <p className="dt-send-foot">{sendCount} {sendCount === 1 ? "send" : "sends"}</p>
            </div>
            <div className="dt-band dt-extra" data-extra="macro"><ElementGroup>Macro</ElementGroup></div>
            {MACRO.map((nutrient) => {
              const applied = appliedFromDoc(doc, kind, varietalIds, nutrient);
              const row = budgetRow(kind, stage, nutrient, scopeAcres, applied, theoryMul(mulFor(nutrient)));
              const send = picked?.nutrients[nutrient] ?? 0;
              return <MorphRow key={nutrient} nutrient={nutrient} applied={row.applied} expected={row.expected} cap={row.cap} left={row.left} send={send} showNums={full} />;
            })}
            <div className="dt-band dt-extra" data-extra="micro"><ElementGroup>Micro</ElementGroup></div>
            {(["Zn", "B"] as const).map((nutrient) => {
              const applied = appliedFromDoc(doc, kind, varietalIds, nutrient);
              const row = budgetRow(kind, stage, nutrient, scopeAcres, applied, theoryMul(mulFor(nutrient)));
              const send = picked?.nutrients[nutrient] ?? 0;
              return <MorphRow key={nutrient} nutrient={nutrient} applied={row.applied} expected={row.expected} cap={row.cap} left={row.left} send={send} showNums={full} />;
            })}
            {ENTER_NUTS.map((nutrient) => {
              const applied = appliedFromDoc(doc, kind, varietalIds, nutrient);
              const row = budgetRow(kind, stage, nutrient, scopeAcres, applied, theoryMul(mulFor(nutrient)));
              return <MorphRow key={nutrient} nutrient={nutrient} applied={row.applied} expected={row.expected} cap={row.cap} left={row.left} send={0} showNums={full} enter />;
            })}
          </div>
          <button type="button" className="dt-fold" aria-expanded={full} onClick={() => toggleFull()}>
            <span>{full ? "Snapshot" : "Full table"}</span>
            <ChevronDown size={15} className={full ? "is-flip" : ""} aria-hidden="true" />
          </button>
        </article>

        <div className="dt-sec">
          <h2>VALVES</h2>
          <span>{valves.length} · water this week</span>
        </div>
        <div className="dt-valves">
          {gallons.length === 0 ? (
            <div className="dt-valve dt-valve-empty">
              <span>
                <b>No valves yet</b>
              </span>
              <button type="button" className="dt-add" onClick={props.onAddValve}>Add valve</button>
            </div>
          ) : gallons.map(({ valve, gal, next, names }) => {
            const shown = galToVolume(gal, settings.volumeUnit);
            const when = next ? `Next ${WEEKDAYS[weekdayUTC(next.date)]} ${clockShort(next.time)}` : "No run set";
            return (
              <button key={valve.id} type="button" className="dt-valve" onClick={() => props.onValve(valve.id)}>
                <i className="dt-vdot" style={{ background: valve.color }} />
                <span className="dt-vname">
                  <b>{valve.name}</b>
                  <small>{when}{names.length ? ` · ${names.join(" · ")}` : ""}</small>
                </span>
                <span className="dt-gal">{Math.round(shown).toLocaleString("en-US")} {volumeSuffix(settings.volumeUnit)}</span>
                <ChevronRight size={16} />
              </button>
            );
          })}
          {gallons.length > 0 ? (
            <button type="button" className="dt-add-row" onClick={props.onAddValve}>+ Add valve</button>
          ) : null}
        </div>

        <div className="dt-sec">
          <h2>LABOR</h2>
        </div>
        <article className={hours > 0 ? "dt-labor" : "dt-labor is-empty"}>
          <button type="button" className="dt-labor-open" onClick={() => props.onOpenLabor?.()} aria-label={hours > 0 ? `${num1(hours)} hours this week. Open labor` : "No hours this week. Open labor"}>
            <span className="dt-labor-num">
              {hours > 0 ? <b>{num1(hours)} h</b> : null}
              <small>{hours > 0 ? "this week" : "No hours this week"}</small>
            </span>
          </button>
          <button type="button" className="dt-post" onClick={() => props.onPostLabor(varietal?.id)}>Post labor</button>
        </article>
        {props.footer}
        <div className="dt-exports">
          <button type="button" onClick={props.onExportCsv}>Export CSV</button>
          <button type="button" onClick={props.onExportJson}>Backup JSON</button>
        </div>
      </div>
      {picked ? (
        <Sheet title={picked.title} hug readOnly onClose={() => setLogId(null)}>
          <p className="dt-log-line">{formatDay(picked.date)} · {picked.kind} · {picked.varietal}</p>
          {picked.test ? (
            <>
              <p className="dt-log-line">Reading · <b>{picked.test.value ?? "—"}</b> · {picked.test.method || "—"}</p>
              <p className="dt-log-line">Cap · {picked.note.replace(/^cap /, "") || "—"}</p>
            </>
          ) : (<>
          <p className="dt-log-line"><b>{formatBudget(picked.total)} {picked.unit}</b> total</p>
          <ul className="dt-log-els">
            {STOCK_NUTRIENTS.filter((key) => (picked.nutrients[key] ?? 0) > 0).map((key) => (
              <li key={key}>
                <ElementMark nutrient={key} />
                <span>{key}</span>
                <b>{formatBudget(picked.nutrients[key] ?? 0)} {picked.unit}</b>
              </li>
            ))}
          </ul>
          <p className="dt-log-line">Stock bottle · {picked.bottle || "—"}{drawnLabel(picked.containers)}</p>
          <p className="dt-log-line">Notes · {picked.note || "—"}</p>
          </>)}
        </Sheet>
      ) : null}
    </section>
  );
}

function inScope(entry: LaborEntry, varietalId: string, valveIds: Set<string>) {
  if (!varietalId) return true;
  if (entry.varietalId) return entry.varietalId === varietalId;
  if (entry.valveId) return valveIds.has(entry.valveId);
  return true;
}

function varietalName(doc: FieldDoc, id: string): string {
  if (!id) return "Whole field";
  return doc.varietals.find((item) => item.id === id)?.name || "Varietal";
}

function vectorOf(raw: Partial<Record<Nutrient, number>> | undefined): Partial<Record<Nutrient, number>> {
  const nutrients: Partial<Record<Nutrient, number>> = {};
  if (!raw) return nutrients;
  for (const key of STOCK_NUTRIENTS) {
    const value = raw[key] ?? 0;
    if (value > 0) nutrients[key] = value;
  }
  return nutrients;
}

function sumVector(nutrients: Partial<Record<Nutrient, number>>): number {
  return STOCK_NUTRIENTS.reduce((sum, key) => sum + (nutrients[key] ?? 0), 0);
}

function drawnLabel(n: number): string {
  if (!(n > 0)) return "";
  const rounded = Math.round(n * 1000) / 1000;
  if (rounded <= 0) return "";
  const text = rounded >= 10
    ? formatBudget(rounded)
    : String(rounded).replace(/(\.\d*?)0+$/, "$1").replace(/\.$/, "");
  return ` · ${text} drawn`;
}

function plainNote(note: string): string {
  if (/fvsend\s+[0-9.,\s]+/.test(note)) return "";
  return note.trim();
}

function foliarLogs(doc: FieldDoc, varietalId: string): SendLog[] {
  return doc.sprays
    .filter((spray) => !varietalId || !spray.varietalId || spray.varietalId === varietalId)
    .map((spray): SendLog => {
      const nutrients = vectorOf(spray.nutrients);
      return {
        id: spray.id,
        date: spray.date,
        title: spray.product || "Spray",
        kind: "Foliar" as const,
        varietal: varietalName(doc, spray.varietalId),
        total: sumVector(nutrients),
        unit: "g" as const,
        note: plainNote(spray.note),
        bottle: spray.bottleName || "",
        containers: spray.containers ?? 0,
        nutrients,
      };
    })
    .filter((log) => log.total > 0)
    .concat(testLogs(doc, varietalId, "petiole"))
    .sort((a, b) => (a.date < b.date ? 1 : -1));
}

/** LOG-TRACE-2. Test logs (soil.upsert with testId): soil side in Soil logs, plant side in Foliar logs. */
function testLogs(doc: FieldDoc, varietalId: string, kind: "soil" | "petiole"): SendLog[] {
  return doc.soils
    .filter((entry) => !!entry.testId && entry.kind === kind && (!varietalId || !entry.varietalId || entry.varietalId === varietalId))
    .map((entry) => ({
      id: entry.id,
      date: entry.date,
      title: `Test: ${entry.test ?? ""} ${entry.element ?? ""}`.replace(/\s+/g, " ").trim(),
      kind: kind === "soil" ? "Soil" as const : "Foliar" as const,
      varietal: varietalName(doc, entry.varietalId),
      total: 0,
      unit: kind === "soil" ? "lb" as const : "g" as const,
      note: entry.note,
      bottle: "",
      containers: 0,
      nutrients: {},
      test: { value: entry.value ?? null, method: entry.method ?? "" },
    }));
}

function soilLogs(doc: FieldDoc, varietalId: string): SendLog[] {
  return doc.fertilizers
    .filter((row) => !varietalId || !row.varietalId || row.varietalId === varietalId)
    .map((row): SendLog => {
      const nutrients = vectorOf(row.nutrients);
      return {
        id: row.id,
        date: row.date,
        title: row.product || "Fertilizer",
        kind: "Soil" as const,
        varietal: varietalName(doc, row.varietalId),
        total: sumVector(nutrients),
        unit: "lb" as const,
        note: plainNote(row.note),
        bottle: row.bottleName || "",
        containers: row.containers ?? 0,
        nutrients,
      };
    })
    .filter((log) => log.total > 0)
    .concat(testLogs(doc, varietalId, "soil"))
    .sort((a, b) => (a.date < b.date ? 1 : -1));
}

function theoryMul(mul: number): number {
  return Number.isFinite(mul) && mul >= 0 ? mul : 1;
}

function MorphRow(props: { nutrient: Nutrient; applied: number; expected: number; cap: number; left: number; send: number; showNums: boolean; enter?: boolean }) {
  const cap = props.cap > 0 ? props.cap : 0;
  const figure = props.applied > 0 ? props.applied : props.expected;
  const appliedPct = cap > 0 ? Math.min(100, (props.applied / cap) * 100) : 0;
  const sendPct = cap > 0 ? Math.min(100 - appliedPct, (Math.max(0, props.send) / cap) * 100) : 0;
  const pacePct = cap > 0 ? Math.min(100, (Math.max(props.expected, 0) / cap) * 100) : 0;
  const fillPct = props.applied > 0 || props.send > 0 ? appliedPct : pacePct;
  return (
    <div className={props.enter ? "dt-row dt-nut is-enter" : "dt-row dt-nut"} data-flip={props.nutrient}>
      <ElementMark nutrient={props.nutrient} />
      <span className="dt-track" aria-hidden="true">
        <i className="dt-fill" style={{ width: `${fillPct}%` }} />
        {sendPct > 0 ? <i className="dt-send" style={{ left: `${appliedPct}%`, width: `${sendPct}%` }} /> : null}
        {pacePct > 0 ? <i className="dt-tick" style={{ left: `${pacePct}%` }} /> : null}
      </span>
      <b className="dt-snap-num">{formatBudget(figure)}</b>
      <span className="dt-nums" aria-hidden={!props.showNums}>
        <span>{formatBudget(props.applied)}</span>
        <span>{formatBudget(props.expected)}</span>
        <span>{formatBudget(props.cap)}</span>
        <span>{formatBudget(props.left)}</span>
        <span>–</span>
      </span>
    </div>
  );
}
