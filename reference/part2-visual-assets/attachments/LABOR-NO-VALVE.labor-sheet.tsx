import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import {
  Bug,
  Compass,
  Droplets,
  FlaskConical,
  Grape,
  Scissors,
  Sprout,
  Trash2,
  Upload,
  Wrench,
  X,
  ChevronRight,
  MapPin,
} from "lucide-react";
import { activeProjects, activeValves, activeVarietals, allProjects, completedProjects, draftProjects, openIssues, resolvedIssues } from "@/lib/field/doc";
import { isBoardIssue, issueCategory, issueSeverity, issueTitle, LABOR_CATEGORY_COLOR, LABOR_CATEGORY_LABEL, LABOR_CATEGORY_META, laborCategory, NOTE_PRESETS, projectLaborStats } from "@/lib/field/labor";
import { laborTemplateCsv, parseLaborFile, type LaborImport } from "@/lib/field/labor-import";
import { useBackLayer } from "./use-back";
import { ScopeChip, ScopeRow } from "./scope-chip";
import { MAP_COLORS, type FieldDoc, type LaborCategory, type LaborEntry, type Op, type ProjectEntry, type ScoutLog } from "@/lib/field/types";
import { freshVarietal } from "@/lib/field/season";
import { formatDay, parseHours } from "@/lib/field/units";
import { addDays } from "@/lib/field/water";
import { WarnLine } from "./warn-sheet";
import { topSoon, useWarn } from "./use-warnings";

const CAT_ICON = {
  field: Compass,
  canopy: Scissors,
  irrigation: Droplets,
  fertilizer: FlaskConical,
  pest: Bug,
  plant: Sprout,
  harvest: Grape,
  misc: Wrench,
} as const;

const HOUR_PRESETS = [0.5, 1, 2, 4, 8, 16, 24];
const TARGET_PRESETS = [8, 16, 24, 40];
const TITLE_CHIPS = ["Nets", "Pruning", "Suckering", "Shoot thinning", "Leaf pulling", "Weed control", "Trellis repair", "Harvest"];
const VARIETAL_CHIPS = ["Syrah", "Grenache", "Mourvèdre", "Tempranillo", "Cabernet", "Merlot", "Zinfandel", "Malvasia", "Viognier"];
const ISSUE_CHIPS = ["Emitter plugged", "Mainline leak", "Trunk damage", "Replant", "Other"];

function uid() {
  return crypto.randomUUID();
}

function showFloatToast(text: string) {
  if (typeof document === "undefined") return;
  const el = document.createElement("div");
  el.className = "toast";
  el.setAttribute("role", "status");
  el.setAttribute("aria-live", "polite");
  el.style.zIndex = "130";
  el.textContent = text;
  document.body.appendChild(el);
  window.setTimeout(() => el.remove(), 2200);
}

function num1(n: number) {
  const text = (Math.round((n + Number.EPSILON) * 100) / 100).toFixed(1);
  return text.replace(/\.0$/, "");
}

export function canWriteBook(editor: boolean, signedIn?: boolean) {
  return Boolean(editor || !signedIn);
}

export function commitProjectStatus(
  doc: FieldDoc,
  project: ProjectEntry,
  nextStatus: "active" | "done",
  onCommit: (op: Op) => { ok: boolean; reason?: string },
): { ok: boolean; reason?: string } {
  const now = new Date().toISOString();
  return onCommit({
    id: uid(),
    fieldId: doc.id,
    type: "project.upsert",
    baseVersion: doc.version,
    at: now,
    project: {
      ...project,
      status: nextStatus,
      completedAt: nextStatus === "done" ? now : null,
      updatedAt: now,
      deletedAt: project.deletedAt ?? null,
    },
  });
}

export function resolveIssue(
  doc: FieldDoc,
  issue: ScoutLog,
  onCommit: (op: Op) => { ok: boolean; reason?: string },
) {
  return onCommit({
    id: uid(),
    fieldId: doc.id,
    type: "scout.upsert",
    baseVersion: doc.version,
    log: {
      ...issue,
      replant: issue.kind === "replant" ? "done" : issue.replant,
      resolvedAt: new Date().toISOString(),
    },
  });
}

export function reopenProblem(
  doc: FieldDoc,
  log: ScoutLog,
  onCommit: (op: Op) => { ok: boolean; reason?: string },
) {
  return onCommit({
    id: uid(),
    fieldId: doc.id,
    type: "scout.upsert",
    baseVersion: doc.version,
    log: {
      ...log,
      replant: log.kind === "replant" ? "needed" : log.replant,
      resolvedAt: null,
    },
  });
}

export function exportLaborCsv(doc: FieldDoc, entries: LaborEntry[]) {
  const cell = (value: string) => `"${value.replace(/"/g, '""')}"`;
  const header = "date,project,category,task,hours,crew,workers,varietal,valve,note";
  const lines = entries.map((entry) => {
    const project = entry.projectName || doc.projects?.find((item) => item.id === entry.projectId)?.name || "";
    const varietal = doc.varietals.find((item) => item.id === entry.varietalId)?.name || "";
    const valve = doc.valves.find((item) => item.id === entry.valveId)?.name || "";
    return [entry.date, project, laborCategory(entry, doc.projects), entry.task, String(entry.hours), String(entry.crew), entry.workers ?? "", varietal, valve, entry.note ?? ""].map(cell).join(",");
  });
  const blob = new Blob([[header, ...lines].join("\n")], { type: "text/csv" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `${doc.name.toLowerCase().replace(/\s+/g, "-")}-labor.csv`;
  link.click();
  URL.revokeObjectURL(url);
}

function projectTarget(doc: FieldDoc, project: ProjectEntry) {
  if (project.varietalId) return doc.varietals.find((item) => item.id === project.varietalId)?.name || doc.name;
  if (project.valveId) return doc.valves.find((item) => item.id === project.valveId)?.name || doc.name;
  return doc.name;
}

function resolveOrCreateVarietal(
  doc: FieldDoc,
  rawName: string,
  fallbackId: string,
  onCommit: (op: Op) => { ok: boolean; reason?: string },
  setError: (message: string) => void,
): string | null {
  const trimmed = rawName.trim().slice(0, 40);
  if (!trimmed) return fallbackId || null;
  const found = activeVarietals(doc).find((item) => item.name.trim().toLowerCase() === trimmed.toLowerCase());
  if (found) return found.id;
  const newVarId = uid();
  const color = MAP_COLORS[activeVarietals(doc).length % MAP_COLORS.length] ?? "#7B2D43";
  const createRes = onCommit({
    id: uid(),
    fieldId: doc.id,
    type: "varietal.create",
    baseVersion: doc.version,
    varietal: freshVarietal({ id: newVarId, name: trimmed, color }),
    cells: [],
  });
  if (!createRes.ok) {
    setError(createRes.reason ?? "Could not add varietal.");
    return null;
  }
  return newVarId;
}

function SpecificVarietalField(props: {
  doc: FieldDoc;
  varietalId: string;
  customName: string;
  showCustom: boolean;
  onVarietalId: (id: string) => void;
  onCustomName: (name: string) => void;
  onShowCustom: (on: boolean) => void;
  onUse: () => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const varietals = activeVarietals(props.doc);
  const customOn = props.showCustom || varietals.length === 0;
  const allOn = props.varietalId === "" && !props.customName.trim();
  return (
    <div>
      <p className="fx-k">Specific varietal (or entire field)</p>
      <ScopeRow label="Varietal">
        <ScopeChip label={`All of ${props.doc.name}`} pressed={allOn} onClick={() => { props.onVarietalId(""); props.onShowCustom(false); props.onCustomName(""); }} />
        {varietals.map((item) => (
          <ScopeChip key={item.id} label={item.name} color={item.color} dot pressed={props.varietalId === item.id && !props.showCustom} onClick={() => { props.onVarietalId(item.id); props.onShowCustom(false); props.onCustomName(""); }} />
        ))}
        <ScopeChip label="+ Specific varietal" pressed={props.showCustom} onClick={() => { props.onShowCustom(true); props.onVarietalId(""); window.setTimeout(() => inputRef.current?.focus(), 0); }} />
      </ScopeRow>
      {customOn ? (
        <>
          <label className="fx-field fx-varietal-row">
            <input ref={inputRef} aria-label="Specific varietal" maxLength={40} value={props.customName} placeholder="Specify varietal (e.g. Syrah, Grenache, Cabernet, Mourvèdre…)" onChange={(event) => { props.onShowCustom(true); props.onCustomName(event.target.value); props.onVarietalId(""); }} />
            <button type="button" className="fx-btn-gold-line" onClick={props.onUse}>Use varietal</button>
          </label>
          <div className="fx-pills">
            {VARIETAL_CHIPS.map((chip) => (
              <button key={chip} type="button" aria-pressed={props.customName.trim().toLowerCase() === chip.toLowerCase()} onClick={() => {
                const found = varietals.find((item) => item.name.trim().toLowerCase() === chip.toLowerCase());
                if (found) {
                  props.onVarietalId(found.id);
                  props.onShowCustom(false);
                  props.onCustomName("");
                  return;
                }
                props.onShowCustom(true);
                props.onCustomName(chip);
                props.onVarietalId("");
              }}>{chip}</button>
            ))}
          </div>
        </>
      ) : null}
    </div>
  );
}

export function CategoryGrid(props: {
  value: LaborCategory;
  onChange: (cat: LaborCategory) => void;
  disabled?: boolean;
  label?: string;
}) {
  return (
    <div className="fx-cat-block">
      <div className="fx-cat-head">
        <span className="fx-k">{props.label ?? "Category"}</span>
      </div>
      <div className="fx-cat-grid" role="group" aria-label={props.label ?? "Category"}>
        {LABOR_CATEGORY_META.map((cat) => {
          const Icon = CAT_ICON[cat.id];
          const active = props.value === cat.id;
          return (
            <button
              key={cat.id}
              type="button"
              className={`fx-cat-tile${active ? " is-on" : ""}`}
              aria-pressed={active}
              disabled={props.disabled}
              style={active ? { borderColor: cat.color, background: `${cat.color}24`, color: cat.color } : undefined}
              onClick={() => props.onChange(cat.id)}
            >
              <Icon size={18} strokeWidth={1.9} />
              <i style={{ background: cat.color }} />
              <span>{cat.label}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

export function HoursForm(props: {
  doc: FieldDoc | null;
  today: string;
  editor: boolean;
  signedIn?: boolean;
  entryId?: string;
  varietalId?: string;
  projectId?: string;
  initialCategory?: LaborCategory;
  initialTask?: string;
  initialValveId?: string;
  initialNote?: string;
  issueId?: string;
  boxCells?: string[];
  personName?: string;
  onBack: () => void;
  onSaved: () => void;
  onCommit: (op: Op) => { ok: boolean; reason?: string };
}) {
  useBackLayer("sheet", !!props.doc, props.onBack);
  const doc = props.doc;
  const existing = doc?.labor.find((entry) => entry.id === props.entryId && !entry.deletedAt);
  const warn = useWarn();
  const soon = !existing ? topSoon(warn.active, props.today) : null;
  const projects = doc ? allProjects(doc) : [];
  const seedProject = existing?.projectId || props.projectId || "";
  const project0 = projects.find((item) => item.id === seedProject) ?? null;
  const [projectId, setProjectId] = useState(project0?.id ?? "");
  const [category, setCategory] = useState<LaborCategory>(existing ? laborCategory(existing) : props.initialCategory ?? project0?.category ?? "field");
  const [target, setTarget] = useState(existing?.varietalId || props.varietalId || project0?.varietalId || "");
  const [valve, setValve] = useState(existing?.valveId || props.initialValveId || project0?.valveId || "");
  const [hours, setHours] = useState(existing?.hours ?? 4);
  const [crew, setCrew] = useState(existing?.crew && existing.crew > 0 ? existing.crew : 1);
  const [date, setDate] = useState(existing?.date ?? props.today);
  const [task, setTask] = useState(existing?.task ?? props.initialTask ?? "");
  const [note, setNote] = useState(existing?.note ?? props.initialNote ?? "");
  const [resolveOnSave, setResolveOnSave] = useState(Boolean(props.issueId));
  const [customVarietalName, setCustomVarietalName] = useState("");
  const [showCustomVarietal, setShowCustomVarietal] = useState(false);
  const [toast, setToast] = useState("");
  const [ask, setAsk] = useState(false);
  const [busy, setBusy] = useState(false);
  const [localHours, setLocalHours] = useState(0);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const trashRef = useRef<HTMLButtonElement>(null);
  const canWrite = canWriteBook(props.editor, props.signedIn);
  useEffect(() => {
    if (!ask) return;
    cancelRef.current?.focus();
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === "Escape") {
        ev.preventDefault();
        ev.stopPropagation();
        setAsk(false);
      }
    };
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("keydown", onKey, true);
      trashRef.current?.focus();
    };
  }, [ask]);
  useBackLayer("pop", ask && !!existing, () => setAsk(false));

  if (!doc) return null;
  const project = projects.find((item) => item.id === projectId) ?? null;
  const stats = project ? projectLaborStats(doc, project) : null;
  const logged = (stats?.hours ?? 0) + localHours;
  const valves = activeValves(doc);
  const ready = canWrite && hours >= 0.25 && hours <= 24 && !!date && crew >= 1;
  const postLabel = project ? `Post labor · ${num1(hours)} h to ${project.name}` : `Post labor · ${num1(hours)} h`;
  const who = (props.personName && props.personName !== "Sign in" ? props.personName : "Me").trim() || "Me";
  const yesterday = addDays(props.today, -1);
  const lockReason = canWrite
    ? ""
    : props.signedIn
      ? "View only: ask an Admin to set your role to Editor to delete hours."
      : "Sign in to delete hours.";

  const pickProject = (next: ProjectEntry | null) => {
    setProjectId(next?.id ?? "");
    if (!next) return;
    setCategory(next.category);
    if (next.varietalId) setTarget(next.varietalId);
    if (next.category === "irrigation") setValve(next.valveId ?? "");
    if (!task.trim()) setTask(next.notes || next.name);
  };

  const finishLinked = () => {
    if (!project || project.status !== "active" || !canWrite) return;
    commitProjectStatus(doc, project, "done", props.onCommit);
    props.onSaved();
  };

  const save = (again: boolean, finish = false) => {
    if (busy || !canWrite) return;
    if (!ready) {
      if (finish) finishLinked();
      return;
    }
    const chosen = projects.find((item) => item.id === projectId) ?? null;
    let varietalForEntry = target;
    if (customVarietalName.trim()) {
      const created = resolveOrCreateVarietal(doc, customVarietalName, target, props.onCommit, setToast);
      if (!created) return;
      varietalForEntry = created;
    }
    const writtenCategory = chosen ? chosen.category : category;
    const written = task.trim() || chosen?.notes || chosen?.name || LABOR_CATEGORY_LABEL[writtenCategory];
    const entry: LaborEntry = {
      id: again ? uid() : (existing?.id ?? uid()),
      date,
      task: written.slice(0, 80),
      crew,
      workers: existing?.workers ?? "",
      hours,
      category: writtenCategory,
      varietalId: varietalForEntry,
      valveId: valve,
      projectId: chosen?.id ?? null,
      projectName: chosen?.name ?? null,
      note: note.trim().slice(0, 200),
    };
    setBusy(true);
    const result = props.onCommit({
      id: uid(),
      clientId: entry.id,
      fieldId: doc.id,
      type: "labor.upsert",
      baseVersion: doc.version,
      entry,
    });
    setBusy(false);
    if (!result.ok) {
      setToast(result.reason || "Could not save labor.");
      return;
    }
    if (resolveOnSave && props.issueId) {
      const issue = doc.scouts.find((item) => item.id === props.issueId);
      if (issue && !issue.resolvedAt) resolveIssue(doc, issue, props.onCommit);
    }
    if (finish && chosen?.status === "active") {
      commitProjectStatus(doc, chosen, "done", props.onCommit);
      props.onSaved();
      return;
    }
    if (!again) {
      props.onSaved();
      return;
    }
    setLocalHours((value) => value + hours);
    setTask("");
    setNote("");
    setHours(4);
    setToast("Saved · ready for next entry");
    window.setTimeout(() => setToast(""), 1600);
  };

  const confirmDelete = () => {
    if (!existing || !canWrite) return;
    const res = props.onCommit({
      id: uid(),
      fieldId: doc.id,
      type: "labor.delete",
      entryId: existing.id,
      baseVersion: doc.version,
    });
    setAsk(false);
    if (res.ok) {
      showFloatToast("Hours removed");
      props.onSaved();
    } else {
      setToast(res.reason || "Could not delete hours.");
    }
  };

  return (
    <>
    <div className="scrim is-open" onClick={props.onBack} role="presentation">
      <div className="fv-sheet is-open fx-post-sheet fx-labor-compact" role="dialog" aria-modal="true" aria-label={existing ? "Edit labor" : "Post labor"} onClick={(event) => event.stopPropagation()}>
        <div className="fv-sheet-handle" />
        <header className="fx-post-head">
          <h2>{existing ? "Edit labor" : "Post labor"}</h2>
          {project ? <span className="fx-proj-pill" style={{ color: LABOR_CATEGORY_COLOR[project.category], borderColor: LABOR_CATEGORY_COLOR[project.category] }}>Project: {project.name}{project.targetHours ? ` · ${num1(logged)} / ${num1(project.targetHours)} h` : ` · ${num1(logged)} h`}</span> : null}
          {existing ? (
            <button
              ref={trashRef}
              type="button"
              className="fx-post-close"
              aria-label="Delete labor"
              disabled={!canWrite}
              title={lockReason || "Delete labor"}
              aria-describedby={lockReason ? "fx-labor-lock" : undefined}
              onClick={() => setAsk(true)}
            >
              <Trash2 size={16} />
            </button>
          ) : null}
          <button type="button" className="fx-post-close" aria-label="Close" onClick={props.onBack}><X size={18} /></button>
        </header>
        <div className="fv-sheet-body fx-post-body">
          <p className="fx-me" role="note">{who} · posting as me</p>
          {soon ? <div className="fx-wlabor"><WarnLine finding={soon} compact onOpen={() => warn.open(soon.key)} /></div> : null}
          {existing && lockReason ? (
            <p id="fx-labor-lock" className="fx-k" role="note">{lockReason}</p>
          ) : null}
          <ScopeRow label="Project">
            <span className="fx-k">Project</span>
            <ScopeChip label="None" pressed={!projectId} onClick={() => { if (canWrite) pickProject(null); }} />
            {projects.map((item) => (
              <ScopeChip key={item.id} label={item.status === "done" ? `✓ ${item.name}` : item.status === "draft" ? `Draft · ${item.name}` : item.name} pressed={projectId === item.id} onClick={() => { if (canWrite) pickProject(item); }} />
            ))}
          </ScopeRow>
          {props.issueId ? (
            <label className="fx-check">
              <input type="checkbox" checked={resolveOnSave} disabled={!canWrite} onChange={(event) => setResolveOnSave(event.target.checked)} />
              ✓ Mark problem resolved when saved
            </label>
          ) : null}
          <SpecificVarietalField
            doc={doc}
            varietalId={target}
            customName={customVarietalName}
            showCustom={showCustomVarietal}
            onVarietalId={setTarget}
            onCustomName={setCustomVarietalName}
            onShowCustom={setShowCustomVarietal}
            onUse={() => {
              const created = resolveOrCreateVarietal(doc, customVarietalName, target, props.onCommit, setToast);
              if (!created) return;
              setTarget(created);
              setCustomVarietalName("");
              setShowCustomVarietal(false);
            }}
          />
          {category === "irrigation" ? <p className="fx-k">Valve</p> : null}
          {category === "irrigation" ? (
            <ScopeRow label="Valve worked">
              <ScopeChip label="Whole field" pressed={!valve} onClick={() => { if (canWrite) setValve(""); }} />
              {valves.map((item) => <ScopeChip key={item.id} label={item.name} pressed={valve === item.id} onClick={() => { if (canWrite) setValve(item.id); }} />)}
            </ScopeRow>
          ) : null}
          {project ? (
            <p className="fx-k">Category <em className="fx-catpill" style={{ color: LABOR_CATEGORY_COLOR[project.category], borderColor: LABOR_CATEGORY_COLOR[project.category] }}>{LABOR_CATEGORY_LABEL[project.category]}</em></p>
          ) : (
            <CategoryGrid value={category} disabled={!canWrite} label="Category" onChange={setCategory} />
          )}
          <div className="fx-post-split">
            <label>
              <span className="fx-k">Hours</span>
              <span className="fx-stepper">
                <button type="button" aria-label="Less hours" disabled={!canWrite} onClick={() => setHours((value) => Math.min(24, Math.max(0.25, Math.round((value - 0.5) * 100) / 100)))}>−</button>
                <input inputMode="decimal" aria-label="Hours" disabled={!canWrite} value={`${num1(hours)} h`} onChange={(event) => {
                  const next = parseHours(Number(event.target.value.replace(/h/gi, "").trim()));
                  if (next != null) setHours(Math.min(24, Math.max(0.25, next)));
                }} />
                <button type="button" aria-label="More hours" disabled={!canWrite} onClick={() => setHours((value) => Math.min(24, Math.max(0.25, Math.round((value + 0.5) * 100) / 100)))}>+</button>
              </span>
            </label>
            <label>
              <span className="fx-k">Crew</span>
              <span className="fx-stepper">
                <button type="button" aria-label="Fewer crew" disabled={!canWrite} onClick={() => setCrew((value) => Math.max(1, value - 1))}>−</button>
                <input inputMode="numeric" aria-label="Crew" disabled={!canWrite} value={String(crew)} onChange={(event) => {
                  const next = Number(event.target.value);
                  if (Number.isInteger(next)) setCrew(Math.min(200, Math.max(1, next)));
                }} />
                <button type="button" aria-label="More crew" disabled={!canWrite} onClick={() => setCrew((value) => Math.min(200, value + 1))}>+</button>
              </span>
            </label>
          </div>
          <div className="fx-pills" role="group" aria-label="Hour presets">
            {HOUR_PRESETS.map((value) => <button key={value} type="button" aria-pressed={hours === value} disabled={!canWrite} onClick={() => setHours(value)}>{num1(value)}h</button>)}
          </div>
          <div className="fx-post-split">
            <label>
              <span className="fx-k">Date</span>
              <input type="date" aria-label="Date" disabled={!canWrite} value={date} onChange={(event) => event.target.value && setDate(event.target.value)} />
            </label>
            <div className="fx-pills fx-date-pills">
              <button type="button" aria-pressed={date === props.today} disabled={!canWrite} onClick={() => setDate(props.today)}>Today</button>
              <button type="button" aria-pressed={date === yesterday} disabled={!canWrite} onClick={() => setDate(yesterday)}>Yesterday</button>
            </div>
          </div>
          <div className="fx-post-split">
            <label className="fx-field">
              <span className="fx-k">Task description</span>
              <input aria-label="Task description" maxLength={80} disabled={!canWrite} value={task} placeholder={project ? `e.g. ${project.notes || project.name}` : "e.g. Bird netting · R13–R24"} onChange={(event) => setTask(event.target.value)} />
            </label>
            <label className="fx-field">
              <span className="fx-k">Note (optional)</span>
              <input aria-label="Note" maxLength={200} disabled={!canWrite} value={note} placeholder="e.g. Crew of 2 · west side" onChange={(event) => setNote(event.target.value)} />
            </label>
          </div>
          {props.boxCells && props.boxCells.length > 0 ? (
            <button type="button" className="fx-link" onClick={() => {
              const cells = props.boxCells!.flatMap((key) => {
                const [r, v] = key.split(":").map(Number);
                return Number.isInteger(r) && Number.isInteger(v) ? [{ r, v }] : [];
              });
              if (cells.length === 0) return;
              const rMin = Math.min(...cells.map((c) => c.r));
              const rMax = Math.max(...cells.map((c) => c.r));
              const vMin = Math.min(...cells.map((c) => c.v));
              const vMax = Math.max(...cells.map((c) => c.v));
              const label = cells.length === 1 ? `Row ${rMin} · Vine ${vMin}` : `Row ${rMin}–${rMax} · Vine ${vMin}–${vMax}`;
              setNote((value) => (value.includes(label) ? value : `${value}${value ? " · " : ""}${label}`.slice(0, 200)));
            }}>Pin boxed vines ({props.boxCells.length})</button>
          ) : null}
          {toast ? <p className="fx-toast" role="status">{toast}</p> : null}
        </div>
        <footer className="fx-post-foot">
          <button type="button" className="fx-btn-ghost" disabled={!ready || busy} onClick={() => save(true)}>Save & +1</button>
          {project && project.status === "active" ? (
            <button type="button" className="fx-proj-finish" disabled={!canWrite || busy} onClick={() => save(false, true)}>✓ Finish project (→ Data)</button>
          ) : null}
          <button type="button" className="fx-btn-gold" disabled={!ready || busy} onClick={() => save(false)}>{existing ? "Save labor" : postLabel}</button>
        </footer>
      </div>
    </div>
    {ask && existing
      ? createPortal(
          <div
            className="scrim is-open"
            role="presentation"
            onClick={(ev) => { ev.stopPropagation(); setAsk(false); }}
          >
            <div
              className="dialog"
              role="alertdialog"
              aria-modal="true"
              aria-label="Delete this entry?"
              onClick={(ev) => ev.stopPropagation()}
            >
              <h2>Delete this entry?</h2>
              <div className="dialog-foot">
                <button
                  ref={cancelRef}
                  type="button"
                  className="btn btn-ghost btn-lg"
                  onClick={() => setAsk(false)}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  className="btn btn-destructive btn-lg"
                  disabled={!canWrite}
                  onClick={confirmDelete}
                >
                  Delete
                </button>
              </div>
            </div>
          </div>,
          document.body,
        )
      : null}
    </>
  );
}

export function ProjectFormSheet(props: {
  doc: FieldDoc;
  projectId?: string;
  editor: boolean;
  signedIn?: boolean;
  onClose: () => void;
  onCommit: (op: Op) => { ok: boolean; reason?: string };
}) {
  useBackLayer("sheet", true, props.onClose);
  const existing = (props.doc.projects ?? []).find((item) => item.id === props.projectId && !item.deletedAt);
  const titleInputRef = useRef<HTMLInputElement>(null);
  const [name, setName] = useState(existing?.name ?? "");
  const [category, setCategory] = useState<LaborCategory>(existing?.category ?? "canopy");
  const [varietalId, setVarietalId] = useState(existing?.varietalId ?? "");
  const [valveId, setValveId] = useState(existing?.valveId ?? "");
  const [targetHours, setTargetHours] = useState(existing?.targetHours ? String(existing.targetHours) : "");
  const [startDate, setStartDate] = useState(existing?.startDate ?? "");
  const [dueDate, setDueDate] = useState(existing?.dueDate ?? "");
  const [peopleText, setPeopleText] = useState((existing?.people ?? []).join(", "));
  const [notes, setNotes] = useState(existing?.notes ?? "");
  const [customVarietalName, setCustomVarietalName] = useState("");
  const [showCustomVarietal, setShowCustomVarietal] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const canWrite = canWriteBook(props.editor, props.signedIn);
  const valves = activeValves(props.doc);
  const save = (status: "draft" | "active") => {
    const finalTitle = name.trim();
    if (!finalTitle) {
      setErrorMsg("Please enter a project title at the top (or tap a preset like Nets or Pruning).");
      titleInputRef.current?.focus();
      titleInputRef.current?.scrollIntoView({ block: "center" });
      return;
    }
    let finalVarietalId = varietalId || null;
    if (customVarietalName.trim()) {
      const created = resolveOrCreateVarietal(props.doc, customVarietalName, varietalId, props.onCommit, setErrorMsg);
      if (!created) return;
      finalVarietalId = created;
    }
    const hours = targetHours.trim() ? Number(targetHours) : null;
    const now = new Date().toISOString();
    const people = peopleText.split(",").map((item) => item.trim()).filter(Boolean).slice(0, 12);
    const project: ProjectEntry = {
      id: existing?.id ?? uid(),
      name: finalTitle.slice(0, 80),
      category,
      targetHours: hours != null && Number.isFinite(hours) && hours > 0 ? Math.round(hours * 100) / 100 : null,
      varietalId: finalVarietalId,
      valveId: category === "irrigation" && valveId ? valveId : null,
      notes: notes.trim().slice(0, 120),
      status,
      completedAt: null,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
      deletedAt: null,
      startDate: startDate || null,
      dueDate: dueDate || null,
      people,
    };
    const result = props.onCommit({ id: uid(), fieldId: props.doc.id, type: "project.upsert", baseVersion: props.doc.version, at: now, project });
    if (result.ok) props.onClose();
    else setErrorMsg(result.reason ?? "Could not post project.");
  };
  const archive = () => {
    if (!existing || !canWrite) return;
    const result = props.onCommit({ id: uid(), fieldId: props.doc.id, type: "project.delete", baseVersion: props.doc.version, projectId: existing.id });
    if (result.ok) props.onClose();
  };
  return (
    <div className="scrim is-open" onClick={props.onClose} role="presentation">
      <div className="fv-sheet is-open fx-post-sheet" role="dialog" aria-modal="true" aria-label={existing ? "Edit project" : "Post project"} onClick={(event) => event.stopPropagation()}>
        <div className="fv-sheet-handle" />
        <header className="fx-post-head">
          <h2>{existing ? "Edit project" : "Post project"}</h2>
          <button type="button" className="fx-post-close" aria-label="Close" onClick={props.onClose}><X size={18} /></button>
        </header>
        <div className="fv-sheet-body fx-post-body">
          <label className="fx-field">
            <span className="fx-k">Project title</span>
            <input
              ref={titleInputRef}
              type="text"
              aria-label="Project title"
              maxLength={80}
              value={name}
              placeholder="Enter project title (e.g. Nets, Pruning, Suckering…)"
              onChange={(event) => {
                setName(event.target.value);
                if (errorMsg) setErrorMsg(null);
              }}
            />
          </label>
          <div className="fx-pills" role="group" aria-label="Project title presets">
            {TITLE_CHIPS.map((chip) => (
              <button key={chip} type="button" aria-pressed={name === chip} onClick={() => { setName(chip); setErrorMsg(null); }}>{chip}</button>
            ))}
          </div>
          <CategoryGrid value={category} label="Category" onChange={setCategory} />
          <SpecificVarietalField
            doc={props.doc}
            varietalId={varietalId}
            customName={customVarietalName}
            showCustom={showCustomVarietal}
            onVarietalId={setVarietalId}
            onCustomName={(value) => { setCustomVarietalName(value); if (errorMsg) setErrorMsg(null); }}
            onShowCustom={setShowCustomVarietal}
            onUse={() => {
              const created = resolveOrCreateVarietal(props.doc, customVarietalName, varietalId, props.onCommit, setErrorMsg);
              if (!created) return;
              setVarietalId(created);
              setCustomVarietalName("");
              setShowCustomVarietal(false);
            }}
          />
          <label className="fx-field">
            <span className="fx-k">Target hours (optional)</span>
            <input aria-label="Target hours" inputMode="decimal" value={targetHours} placeholder="16" onChange={(event) => setTargetHours(event.target.value)} />
          </label>
          <div className="fx-pills" role="group" aria-label="Target hour presets">
            {TARGET_PRESETS.map((value) => <button key={value} type="button" aria-pressed={Number(targetHours) === value} onClick={() => setTargetHours(String(value))}>{value}h</button>)}
          </div>
          <div className="fx-post-split">
            <label className="fx-field">
              <span className="fx-k">Start</span>
              <input type="date" aria-label="Start" value={startDate} onChange={(event) => setStartDate(event.target.value)} />
            </label>
            <label className="fx-field">
              <span className="fx-k">Due</span>
              <input type="date" aria-label="Due" value={dueDate} onChange={(event) => setDueDate(event.target.value)} />
            </label>
          </div>
          <label className="fx-field">
            <span className="fx-k">People</span>
            <input aria-label="Assigned people" value={peopleText} placeholder="Names, separated by commas" onChange={(event) => setPeopleText(event.target.value)} />
          </label>
          {category === "irrigation" ? (
            <>
              <p className="fx-k">Irrigation valve</p>
              <div className="fx-pills">
                <button type="button" aria-pressed={!valveId} onClick={() => setValveId("")}>None</button>
                {valves.map((item) => <button key={item.id} type="button" aria-pressed={valveId === item.id} onClick={() => setValveId(item.id)}>{item.name}</button>)}
              </div>
            </>
          ) : null}
          <label className="fx-field"><span className="fx-k">Scope / notes</span><input aria-label="Notes" maxLength={120} value={notes} placeholder="Bird netting R1–R24" onChange={(event) => setNotes(event.target.value)} /></label>
          {existing ? <button type="button" className="fx-link" disabled={!canWrite} onClick={archive}>Archive</button> : null}
          {errorMsg ? <p className="fx-text-danger" role="alert">{errorMsg}</p> : null}
        </div>
        <footer className="fx-post-foot">
          {existing?.status === "done" ? (
            <button type="button" className="fx-btn-gold" disabled={!canWrite} onClick={() => save("active")}>Reactivate</button>
          ) : (
            <>
              <button type="button" className="fx-btn-ghost" disabled={!canWrite} onClick={() => save("draft")}>Save draft</button>
              <button type="button" className="fx-btn-gold" disabled={!canWrite} onClick={() => save("active")}>Activate</button>
            </>
          )}
        </footer>
      </div>
    </div>
  );
}

export type CreatedIssue = {
  id: string;
  category: LaborCategory;
  title: string;
  valveId: string;
  varietalId: string;
};

export function ResolvedIssuesSheet(props: {
  doc: FieldDoc;
  initialIssueId?: string;
  editor: boolean;
  signedIn: boolean;
  onClose: () => void;
  onCommit: (op: Op) => { ok: boolean; reason?: string };
  onLogFix?: (info: CreatedIssue) => void;
}) {
  useBackLayer("sheet", true, props.onClose);
  const allResolved = resolvedIssues(props.doc);
  const [catFilter, setCatFilter] = useState<"all" | LaborCategory>("all");
  const [expandedId, setExpandedId] = useState(props.initialIssueId || allResolved[0]?.id || "");
  const counts = new Map<LaborCategory, number>();
  for (const issue of allResolved) {
    const cat = issueCategory(issue);
    counts.set(cat, (counts.get(cat) ?? 0) + 1);
  }
  const filtered = catFilter === "all" ? allResolved : allResolved.filter((issue) => issueCategory(issue) === catFilter);
  return (
    <div className="scrim is-open" onClick={props.onClose} role="presentation">
      <div className="fv-sheet is-open fx-post-sheet" role="dialog" aria-modal="true" aria-label="Resolved issues" onClick={(event) => event.stopPropagation()}>
        <div className="fv-sheet-handle" />
        <header className="fx-post-head">
          <h2>Resolved issues · {props.doc.name} ({allResolved.length})</h2>
          <button type="button" className="fx-post-close" aria-label="Close" onClick={props.onClose}><X size={18} /></button>
        </header>
        <div className="fv-sheet-body fx-post-body">
          <div className="fx-pills" role="group" aria-label="Resolved category">
            <button type="button" aria-pressed={catFilter === "all"} onClick={() => setCatFilter("all")}>All ({allResolved.length})</button>
            {LABOR_CATEGORY_META.filter((cat) => (counts.get(cat.id) ?? 0) > 0).map((cat) => (
              <button key={cat.id} type="button" aria-pressed={catFilter === cat.id} onClick={() => setCatFilter(cat.id)}>
                <i style={{ background: cat.color }} /> {cat.label} ({counts.get(cat.id)})
              </button>
            ))}
          </div>
          {filtered.length === 0 ? <p className="fx-quiet">No resolved issues in this category.</p> : filtered.map((issue) => {
            const cat = issueCategory(issue);
            const sev = issueSeverity(issue);
            const title = issueTitle(issue);
            const isExpanded = expandedId === issue.id;
            const loc = [
              issue.valveId ? props.doc.valves.find((item) => item.id === issue.valveId)?.name : "",
              issue.varietalId ? props.doc.varietals.find((item) => item.id === issue.varietalId)?.name : "",
              issue.rowNum ? `Row ${issue.rowNum}` : "",
              issue.vineNum ? `Vine ${issue.vineNum}` : "",
            ].filter(Boolean).join(" · ") || props.doc.name;
            const needle = title.toLowerCase().slice(0, 18);
            const linkedLabor = props.doc.labor.filter((entry) => !entry.deletedAt && ((issue.projectId && entry.projectId === issue.projectId) || (needle.length > 0 && entry.task.toLowerCase().includes(needle))));
            return (
              <div key={issue.id} className="fx-problem-card" style={{ borderLeftColor: "#5FA85A" }}>
                <button type="button" className="fx-problem-top" style={{ background: "none", border: 0, color: "inherit", width: "100%", textAlign: "left", padding: 0 }} onClick={() => setExpandedId(isExpanded ? "" : issue.id)}>
                  <b>✓ {title}</b>
                  <small>Resolved {formatDay((issue.resolvedAt ?? issue.date).slice(0, 10))}</small>
                </button>
                <p className="fx-problem-meta">
                  <i style={{ background: LABOR_CATEGORY_COLOR[cat] }} /> {LABOR_CATEGORY_LABEL[cat]} · {loc} · Reported {formatDay(issue.date)} ({sev})
                </p>
                {isExpanded ? (
                  <>
                    {issue.note ? <p style={{ fontSize: 13, color: "var(--text)", margin: "6px 0" }}>{issue.note}</p> : null}
                    {linkedLabor.length > 0 ? (
                      <p style={{ fontSize: 12, color: "#E0B84C", margin: "4px 0" }}>
                        Linked fix labor: {linkedLabor.reduce((sum, entry) => sum + entry.hours, 0)} h logged ({linkedLabor.map((entry) => `${entry.hours}h on ${formatDay(entry.date)}`).join(", ")})
                      </p>
                    ) : null}
                    <div className="fx-problem-actions">
                      <button type="button" className="fx-prob-fix-btn" onClick={() => reopenProblem(props.doc, issue, props.onCommit)}>↺ Reopen issue</button>
                      {props.onLogFix ? (
                        <button type="button" className="fx-prob-resolve-btn" onClick={() => {
                          props.onClose();
                          props.onLogFix?.({ id: issue.id, category: cat, title, valveId: issue.valveId || "", varietalId: issue.varietalId || "" });
                        }}>+ Log follow-up labor</button>
                      ) : null}
                    </div>
                  </>
                ) : null}
              </div>
            );
          })}
        </div>
        <footer className="fx-post-foot">
          <button type="button" className="fx-btn-gold" onClick={props.onClose}>Done</button>
        </footer>
      </div>
    </div>
  );
}

export type IssuePin = {
  label: string;
  row?: number;
  vine?: number;
  varietalId?: string;
  valveId?: string;
  cells?: { r: number; v: number }[];
};

function shrinkIssuePhoto(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("That photo could not be read."));
    reader.onload = () => {
      const image = new Image();
      image.onerror = () => reject(new Error("That photo could not be read."));
      image.onload = () => {
        const scale = Math.min(1, 800 / Math.max(image.width, image.height));
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(image.width * scale));
        canvas.height = Math.max(1, Math.round(image.height * scale));
        const ctx = canvas.getContext("2d");
        if (!ctx) { reject(new Error("This phone could not shrink the photo.")); return; }
        ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
        const data = canvas.toDataURL("image/jpeg", 0.6);
        if (!data.startsWith("data:image/jpeg") || data.length > 180_000) reject(new Error("That photo is still too large."));
        else resolve(data);
      };
      image.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

function issueAge(iso: string, today = new Date().toISOString().slice(0, 10)): string {
  const a = Date.parse(`${iso.slice(0, 10)}T00:00:00Z`);
  const b = Date.parse(`${today.slice(0, 10)}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return formatDay(iso);
  const days = Math.round((b - a) / 86400000);
  if (days <= 0) return "Today";
  if (days < 7) return `${days}d`;
  const weeks = Math.round(days / 7);
  if (weeks < 8) return `${weeks}w`;
  return formatDay(iso);
}

export function NewIssueSheet(props: {
  doc: FieldDoc;
  today: string;
  editor: boolean;
  signedIn?: boolean;
  defaultCategory?: LaborCategory;
  initialVarietalId?: string;
  initialValveId?: string;
  place?: string;
  row?: number;
  vine?: number;
  cells?: { r: number; v: number }[];
  initialNote?: string;
  onPickOnMap?: (apply: (pin: IssuePin) => void) => void;
  onClose: () => void;
  onCommit: (op: Op) => { ok: boolean; reason?: string };
  onSaved?: () => void;
  onLogFix?: (issue: CreatedIssue) => void;
}) {
  useBackLayer("sheet", true, props.onClose);
  const canWrite = canWriteBook(props.editor, props.signedIn);
  const [title, setTitle] = useState(ISSUE_CHIPS[0]);
  const [note, setNote] = useState(props.initialNote ?? "");
  const [noteTag, setNoteTag] = useState("");
  const [date, setDate] = useState(props.today);
  const [photo, setPhoto] = useState("");
  const [pin, setPin] = useState<IssuePin | null>(null);
  const [err, setErr] = useState("");
  const fromVine = props.row != null && props.vine != null;
  const vinePlace = fromVine ? (props.place || `Row ${props.row} · Vine ${props.vine}`) : "";
  const pinLabel = pin?.label || "";
  const save = () => {
    const cleanTitle = title.trim();
    if (!cleanTitle) {
      setErr("Pick an issue type.");
      return;
    }
    const row = pin?.row ?? props.row;
    const vine = pin?.vine ?? props.vine;
    const varietalId = pin?.varietalId || props.initialVarietalId || "";
    const valveId = pin?.valveId || props.initialValveId || "";
    const cells = pin?.cells ?? props.cells ?? (row && vine ? [{ r: row, v: vine }] : []);
    const replant = cleanTitle === "Replant";
    const log: ScoutLog = {
      id: uid(),
      kind: replant ? "replant" : "watch",
      date,
      scope: cells.length ? "vines" : valveId ? "valve" : varietalId ? "varietal" : "field",
      varietalId,
      valveId,
      cells,
      note: note.trim().slice(0, 500),
      photos: photo ? [photo] : [],
      pest: "",
      pestOther: cleanTitle.slice(0, 80),
      severityMode: "",
      incidencePct: null,
      severityPct: null,
      scale: null,
      replant: replant ? "needed" : "",
      title: cleanTitle.slice(0, 100),
      category: replant ? "plant" : (valveId || /emitter|leak|mainline/i.test(cleanTitle)) ? "irrigation" : "field",
      rowNum: row ?? null,
      vineNum: vine ?? null,
      resolvedAt: null,
      projectId: null,
    };
    const res = props.onCommit({ id: uid(), fieldId: props.doc.id, type: "scout.upsert", baseVersion: props.doc.version, log });
    if (!res.ok) {
      setErr(res.reason ?? "Could not save issue.");
      return;
    }
    props.onSaved?.();
    props.onClose();
  };
  return (
    <div className="scrim is-open" onClick={props.onClose} role="presentation">
      <div className="fv-sheet is-open fx-post-sheet" role="dialog" aria-modal="true" aria-label="Post issue" onClick={(event) => event.stopPropagation()}>
        <div className="fv-sheet-handle" />
        <header className="fx-post-head">
          <h2>Post issue</h2>
          <button type="button" className="fx-post-close" aria-label="Close" onClick={props.onClose}><X size={18} /></button>
        </header>
        <div className="fv-sheet-body fx-post-body">
          {vinePlace ? <p className="vn-loc"><MapPin size={16} /> {vinePlace}</p> : null}
          <p className="hb-k">Type</p>
          <ScopeRow label="Type">
            {ISSUE_CHIPS.map((chip) => (
              <ScopeChip key={chip} label={chip} color="#d7d0c0" pressed={title === chip} onClick={() => { if (canWrite) { setTitle(chip); setErr(""); } }} />
            ))}
          </ScopeRow>
          <p className="hb-k">Note</p>
          {fromVine ? (
            <ScopeRow label="Note">
              {NOTE_PRESETS.map((chip) => (
                <ScopeChip key={chip} label={chip} pressed={noteTag === chip} onClick={() => {
                  if (!canWrite) return;
                  setNoteTag(chip);
                  setNote((prev) => (prev.trim() ? prev : chip));
                }} />
              ))}
            </ScopeRow>
          ) : null}
          <textarea className="vn-note" aria-label="Note" maxLength={500} rows={3} disabled={!canWrite} value={note} placeholder={fromVine ? "" : "What the crew needs..."} onChange={(event) => setNote(event.target.value)} />
          <label className="vn-row">
            <b>Add photo</b>
            <span>{photo ? "Added" : "Optional"}</span>
            <ChevronRight size={16} />
            <input type="file" accept="image/*" hidden disabled={!canWrite} onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = "";
              if (!file) return;
              void shrinkIssuePhoto(file).then(setPhoto).catch((error: Error) => setErr(error.message));
            }} />
          </label>
          {!fromVine && props.onPickOnMap ? (
            <button type="button" className="vn-row" onClick={() => props.onPickOnMap?.((next) => { setPin(next); setErr(""); })}>
              <b>Pin on map</b>
              <span className={pinLabel ? "is-gold" : ""}>{pinLabel || "Vine or zone"}</span>
              <ChevronRight size={16} />
            </button>
          ) : null}
          {props.doc.property === "Sample data" ? <p className="hb-sample">Sample data · example only</p> : null}
          {err ? <p className="fx-text-danger">{err}</p> : null}
        </div>
        <footer className="fx-post-foot">
          <button type="button" className="fx-btn-text" onClick={props.onClose}>Cancel</button>
          <button type="button" className="fx-btn-gold" onClick={save}>Post issue</button>
        </footer>
      </div>
    </div>
  );
}

export function IssuesSheet(props: {
  doc: FieldDoc;
  fields?: FieldDoc[];
  editor: boolean;
  signedIn?: boolean;
  onClose: () => void;
  onCommit: (op: Op) => { ok: boolean; reason?: string };
}) {
  useBackLayer("sheet", true, props.onClose);
  const fields = (props.fields?.length ? props.fields : [props.doc]).filter((field) => !field.deletedAt);
  const [fieldId, setFieldId] = useState("");
  const [varietalId, setVarietalId] = useState("");
  const pool = fieldId ? fields.filter((field) => field.id === fieldId) : fields;
  const varietals = pool.flatMap((field) => activeVarietals(field));
  const take = (pick: (field: FieldDoc) => ScoutLog[]) => pool.flatMap((field) =>
    pick(field).filter((log) => isBoardIssue(log) && (!varietalId || log.varietalId === varietalId)).map((log) => ({ field, log })),
  );
  const open = take(openIssues);
  const resolved = take(resolvedIssues);
  const meta = (field: FieldDoc, log: ScoutLog) => {
    const cell = log.cells?.[0];
    const vine = log.rowNum && log.vineNum ? `Row ${log.rowNum} · Vine ${log.vineNum}` : cell ? `Row ${cell.r} · Vine ${cell.v}` : "";
    const varietal = log.varietalId ? field.varietals.find((item) => item.id === log.varietalId)?.name ?? "" : "";
    return [field.name, vine, issueAge(log.date), varietal].filter(Boolean).join(" · ");
  };
  return (
    <div className="scrim is-open" onClick={props.onClose} role="presentation">
      <div className="fv-sheet is-open fx-post-sheet" role="dialog" aria-modal="true" aria-label="Open issues" onClick={(event) => event.stopPropagation()}>
        <div className="fv-sheet-handle" />
        <header className="fx-post-head">
          <h2>Open issues · {open.length}</h2>
          <button type="button" className="fx-post-close" aria-label="Close" onClick={props.onClose}><X size={18} /></button>
        </header>
        <div className="fv-sheet-body fx-post-body">
          <p className="hb-k">Field</p>
          <ScopeRow label="Field">
            <ScopeChip label="All fields" pressed={fieldId === ""} onClick={() => { setFieldId(""); setVarietalId(""); }} />
            {fields.map((field) => (
              <ScopeChip key={field.id} label={field.name} color="#d7d0c0" pressed={fieldId === field.id} onClick={() => { setFieldId(field.id); setVarietalId(""); }} />
            ))}
          </ScopeRow>
          <p className="hb-k">Varietal</p>
          <ScopeRow label="Varietal">
            <ScopeChip label="All" pressed={varietalId === ""} onClick={() => setVarietalId("")} />
            {varietals.map((item) => (
              <ScopeChip key={item.id} label={item.name} color={item.color} dot pressed={varietalId === item.id} onClick={() => setVarietalId(item.id)} />
            ))}
          </ScopeRow>
          {open.length === 0 ? <p className="fx-quiet">No open issues.</p> : (
            <div className="hb-issue-sheet">
              {open.map(({ field, log }) => (
                <article key={log.id} className="hb-issue-line">
                  <i />
                  <span>
                    <b>{issueTitle(log)}</b>
                    <small>{meta(field, log)}</small>
                  </span>
                  <button type="button" className="hb-resolve" onClick={() => resolveIssue(field, log, props.onCommit)}>Resolve</button>
                </article>
              ))}
            </div>
          )}
          <p className="hb-k">Resolved · {resolved.length}</p>
          {resolved.map(({ field, log }) => (
            <p key={log.id} className="hb-resolved"><b>{issueTitle(log)}</b><small>{meta(field, log)}</small></p>
          ))}
          {props.doc.property === "Sample data" ? <p className="hb-sample">Sample data · example only</p> : null}
        </div>
        <footer className="fx-post-foot">
          <button type="button" className="fx-btn-text" onClick={props.onClose}>Back</button>
        </footer>
      </div>
    </div>
  );
}

export function UploadLaborSheet(props: {
  doc: FieldDoc;
  editor: boolean;
  signedIn?: boolean;
  onClose: () => void;
  onCommit: (op: Op) => { ok: boolean; reason?: string };
}) {
  useBackLayer("sheet", true, props.onClose);
  const canWrite = canWriteBook(props.editor, props.signedIn);
  const [fileName, setFileName] = useState("");
  const [fileSize, setFileSize] = useState("");
  const [parsed, setParsed] = useState<LaborImport | null>(null);
  const [error, setError] = useState("");
  const ready = useMemo(() => (parsed?.rows ?? []).filter((row) => row.ok && !row.duplicate && row.entry), [parsed]);
  const errors = (parsed?.rows ?? []).filter((row) => !row.ok).length;
  const dups = (parsed?.rows ?? []).filter((row) => row.duplicate).length;
  const totalHours = ready.reduce((sum, row) => sum + (row.entry?.hours ?? 0), 0);
  const load = async (file: File | undefined) => {
    if (!file) return;
    setError("");
    setFileName(file.name);
    setFileSize(file.size < 1024 ? `${file.size} B` : `${Math.round(file.size / 1024)} KB`);
    try {
      setParsed(await parseLaborFile(file, props.doc));
    } catch (err) {
      setParsed(null);
      setError(err instanceof Error ? err.message : "That file could not be read.");
    }
  };
  const download = () => {
    const blob = new Blob([laborTemplateCsv(props.doc.name)], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${props.doc.name.toLowerCase().replace(/\s+/g, "-")}-labor-template.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };
  const commit = () => {
    if (!canWrite) return;
    const entries = ready.flatMap((row) => row.entry ? [row.entry] : []);
    if (!entries.length) return;
    const names = new Map<string, LaborEntry>();
    for (const entry of entries) {
      const named = (entry.projectName ?? "").trim();
      if (named) names.set(named.toLowerCase(), entry);
    }
    const known = new Set(allProjects(props.doc).map((item) => item.name.trim().toLowerCase()));
    const projects: ProjectEntry[] = [];
    for (const [key, entry] of names) {
      if (known.has(key)) continue;
      projects.push({
        id: uid(),
        name: (entry.projectName ?? "").trim(),
        category: entry.category ?? "field",
        targetHours: null,
        varietalId: entry.varietalId || null,
        valveId: entry.category === "irrigation" ? (entry.valveId || null) : null,
        notes: "",
        status: "active",
        completedAt: null,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        deletedAt: null,
      });
    }
    const result = props.onCommit({
      id: uid(),
      fieldId: props.doc.id,
      type: "labor.bulkAdd",
      baseVersion: props.doc.version,
      entries,
      projects,
    });
    if (result.ok) props.onClose();
  };
  const chips = parsed ? [
    ["Date", parsed.mapped.date],
    ["Project / Task", parsed.mapped.project || parsed.mapped.task],
    ["Category", parsed.mapped.category],
    ["Hours", parsed.mapped.hours],
    ["Target", parsed.mapped.target],
  ] as const : [];
  return (
    <div className="scrim is-open" onClick={props.onClose} role="presentation">
      <div className="fv-sheet is-open fx-upload-sheet" role="dialog" aria-modal="true" aria-label="Upload labor" onClick={(event) => event.stopPropagation()}>
        <div className="fv-sheet-handle" />
        <header className="fx-post-head">
          <h2>Upload labor</h2>
          <small>CSV or Excel (.xlsx) · auto-matched to {props.doc.name}</small>
          <button type="button" className="fx-post-close" aria-label="Close" onClick={props.onClose}><X size={18} /></button>
        </header>
        <div className="fv-sheet-body fx-post-body">
          <div className="fx-drop" onDragOver={(event) => event.preventDefault()} onDrop={(event) => { event.preventDefault(); void load(event.dataTransfer.files[0]); }}>
            <div>
              <b>{fileName ? fileName : "Select or drop a .csv / .tsv / .xlsx file"}</b>
              <small>{parsed ? `${fileSize} · ${parsed.rows.length} rows detected · UTF-8` : "Choose a labor sheet"}</small>
            </div>
            <label className="fx-btn-ghost">{fileName ? "Change file" : "Choose file"}<input type="file" accept=".csv,.tsv,.xlsx,text/csv,text/tab-separated-values,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" onChange={(event) => void load(event.target.files?.[0])} /></label>
            <button type="button" className="fx-btn-ghost" onClick={download}>Template .csv</button>
          </div>
          {error ? <p className="fx-text-danger">{error}</p> : null}
          {parsed ? (
            <>
              <p className="fx-k">Column mapping <b className="is-ok">Auto-matched {parsed.matched}/{parsed.expected}</b></p>
              <div className="fx-map-chips">{chips.map(([label, on]) => <span key={label}>{on ? "✓" : "–"} {label}</span>)}</div>
              <p className="fx-k">Preview · {parsed.rows.length} rows · {num1(totalHours)} h</p>
              <div className="fx-preview">
                <div className="fx-preview-head"><span>Date</span><span>Task / project</span><span>Category</span><span>Hrs</span><span>Target</span></div>
                {parsed.rows.map((row) => (
                  <div key={row.line} className={row.ok && !row.duplicate ? "" : "is-bad"}>
                    <span>{row.dateLabel}</span>
                    <span><b>{row.task}</b>{row.projectName ? <small>Project: {row.projectName}</small> : null}</span>
                    <span>{row.category ? <em style={{ color: LABOR_CATEGORY_COLOR[row.category] }}>{LABOR_CATEGORY_LABEL[row.category]}</em> : row.error}</span>
                    <span>{row.hours == null ? "–" : num1(row.hours)}</span>
                    <span>{row.targetLabel}</span>
                  </div>
                ))}
              </div>
              <p className="fx-valid">✓ {ready.length} of {parsed.rows.length} rows ready · {errors} errors · {dups} duplicates</p>
            </>
          ) : null}
        </div>
        <footer className="fx-post-foot">
          <button type="button" className="fx-btn-ghost" onClick={props.onClose}>Cancel</button>
          <button type="button" className="fx-btn-gold" disabled={!canWrite || ready.length === 0} onClick={commit}><Upload size={16} /> Import {ready.length} entries ({num1(totalHours)} h)</button>
        </footer>
      </div>
    </div>
  );
}

export function DraftProjectList(props: {
  doc: FieldDoc;
  onActivate: (project: ProjectEntry) => void;
  onEdit?: (projectId: string) => void;
}) {
  const projects = draftProjects(props.doc);
  if (projects.length === 0) return null;
  return (
    <div className="fx-done-list">
      {projects.map((project) => (
        <article key={project.id} className="fx-done-card">
          <div className="fx-done-copy">
            <b>{project.name}</b>
            <small>{LABOR_CATEGORY_LABEL[project.category]}</small>
          </div>
          <button type="button" className="fx-done-reopen-btn" onClick={() => props.onActivate(project)}>Activate</button>
          <button type="button" className="fx-done-edit-btn" onClick={() => props.onEdit?.(project.id)}>Edit</button>
        </article>
      ))}
    </div>
  );
}

export function ProjectDetailSheet(props: {
  doc: FieldDoc;
  projectId: string;
  onClose: () => void;
  onPost: () => void;
  onFinish: () => void;
  onReactivate: () => void;
  onActivate: () => void;
}) {
  useBackLayer("sheet", true, props.onClose);
  const project = (props.doc.projects ?? []).find((item) => item.id === props.projectId && !item.deletedAt);
  if (!project) return null;
  const stats = projectLaborStats(props.doc, project);
  const byPerson = new Map<string, number>();
  for (const entry of stats.entries) {
    const who = entry.savedBy?.trim() || "Me";
    byPerson.set(who, (byPerson.get(who) ?? 0) + entry.hours);
  }
  return (
    <div className="scrim is-open" onClick={props.onClose} role="presentation">
      <div className="fv-sheet is-open fx-post-sheet" role="dialog" aria-modal="true" aria-label={project.name} onClick={(event) => event.stopPropagation()}>
        <div className="fv-sheet-handle" />
        <header className="fx-post-head">
          <h2>{project.name}</h2>
          <button type="button" className="fx-post-close" aria-label="Close" onClick={props.onClose}><X size={18} /></button>
        </header>
        <div className="fv-sheet-body fx-post-body">
          {project.status === "done" ? <p className="fx-me">Finished</p> : null}
          {project.status === "draft" ? <p className="fx-k">Draft</p> : null}
          <p className="fx-live"><b>{num1(stats.hours)}</b>{project.targetHours ? ` / ${num1(project.targetHours)} h` : " h"}</p>
          <p className="fx-k">{LABOR_CATEGORY_LABEL[project.category]}{(project.people ?? []).length ? ` · ${(project.people ?? []).join(", ")}` : ""}</p>
          {[...byPerson.entries()].map(([name, hours]) => (
            <p key={name} className="fx-line"><span>{name}</span><b>{num1(hours)} h</b></p>
          ))}
          {stats.entries.length === 0 ? <p className="fx-quiet">No hours posted yet.</p> : stats.entries.slice(0, 8).map((entry) => (
            <p key={entry.id} className="fx-line"><span>{entry.savedBy?.trim() || "Me"} · {entry.task}</span><b>{num1(entry.hours)} h</b></p>
          ))}
        </div>
        <footer className="fx-post-foot">
          {project.status === "active" ? <button type="button" className="fx-proj-finish" onClick={props.onFinish}>✓ Finish</button> : null}
          {project.status === "done" ? <button type="button" className="fx-btn-gold" onClick={props.onReactivate}>Reactivate</button> : null}
          {project.status === "draft" ? <button type="button" className="fx-btn-gold" onClick={props.onActivate}>Activate</button> : null}
          <button type="button" className="fx-btn-gold" onClick={props.onPost}>+ Post hours</button>
        </footer>
      </div>
    </div>
  );
}

export function ProjectList(props: {
  doc: FieldDoc;
  board?: boolean;
  before?: ReactNode;
  after?: ReactNode;
  onPost: (projectId: string) => void;
  onOpen?: (projectId: string) => void;
  onFinish?: (project: ProjectEntry) => void;
  onEdit?: (projectId: string) => void;
}) {
  const projects = activeProjects(props.doc);
  if (projects.length === 0 && !props.before && !props.after) {
    return <p className="fx-proj-empty">No active projects yet — tap + Post project to track multi-day work like Nets or Pruning.</p>;
  }
  return (
    <div className={props.board ? "fx-proj-grid is-board" : "fx-proj-grid"}>
      {props.before}
      {projects.length === 0 ? <p className="fx-proj-empty">No active projects yet — tap + Post project to track multi-day work like Nets or Pruning.</p> : null}
      {projects.map((project) => {
        const stats = projectLaborStats(props.doc, project);
        const color = LABOR_CATEGORY_COLOR[project.category];
        const Icon = CAT_ICON[project.category];
        const target = projectTarget(props.doc, project);
        return (
          <article key={project.id} className="fx-proj-card" style={{ borderLeftColor: color }} onClick={() => (props.onOpen ? props.onOpen(project.id) : props.onPost(project.id))}>
            <span className="fx-proj-top">
              <b>{project.name}</b>
              <strong>{project.targetHours ? <><i>{num1(stats.hours)}</i> / {num1(project.targetHours)} h</> : <><i>{num1(stats.hours)}</i> h</>}</strong>
            </span>
            <span className="fx-proj-bar"><i style={{ width: `${stats.progressPct}%`, background: color }} /></span>
            <span className="fx-proj-meta">
              <em className="fx-catpill" style={{ color, borderColor: color }}><Icon size={12} /> {LABOR_CATEGORY_LABEL[project.category]}</em>
              {(project.people ?? []).length > 0 ? (
                <span className="fx-avatars" aria-hidden="true">{(project.people ?? []).slice(0, 3).map((name) => <i key={name}>{name.slice(0, 1).toUpperCase()}</i>)}</span>
              ) : null}
              <small>{stats.entryCount} {stats.entryCount === 1 ? "entry" : "entries"} · {target}</small>
            </span>
            {project.notes && !props.board ? <small className="fx-proj-notes">{project.notes}</small> : null}
            <span className="fx-proj-actions">
              <button type="button" className="fx-proj-post" onClick={(event) => { event.stopPropagation(); props.onPost(project.id); }}>+ Post my hours</button>
              <button type="button" className="fx-proj-finish" onClick={(event) => { event.stopPropagation(); props.onFinish?.(project); }}>✓ Finish</button>
              <button type="button" className="fx-proj-edit" onClick={(event) => { event.stopPropagation(); props.onEdit?.(project.id); }}>Edit</button>
            </span>
          </article>
        );
      })}
      {props.after}
    </div>
  );
}

export function CompletedProjectList(props: {
  doc: FieldDoc;
  onPost: (projectId: string) => void;
  onReopen: (project: ProjectEntry) => void;
  onEdit?: (projectId: string) => void;
}) {
  const projects = completedProjects(props.doc);
  if (projects.length === 0) return null;
  return (
    <div className="fx-done-list">
      {projects.map((project) => {
        const stats = projectLaborStats(props.doc, project);
        const color = LABOR_CATEGORY_COLOR[project.category];
        const when = (project.completedAt ?? project.updatedAt).slice(0, 10);
        return (
          <article key={project.id} className="fx-done-card">
            <span className="fx-done-check" aria-hidden="true">✓</span>
            <div className="fx-done-copy">
              <b>{project.name} · {num1(stats.hours)} h</b>
              <small style={{ color }}>{LABOR_CATEGORY_LABEL[project.category]} · {projectTarget(props.doc, project)} · {stats.entryCount} {stats.entryCount === 1 ? "entry" : "entries"} · {when}</small>
            </div>
            <button type="button" className="fx-done-post-btn" onClick={() => props.onPost(project.id)}>+ Post labor</button>
            <button type="button" className="fx-done-reopen-btn" onClick={() => props.onReopen(project)}>Reactivate</button>
            <button type="button" className="fx-done-edit-btn" onClick={() => props.onEdit?.(project.id)}>Edit</button>
          </article>
        );
      })}
    </div>
  );
}

/** Home and labor still import this name. */
export function ProjectCards(props: {
  doc: FieldDoc;
  compact?: boolean;
  onPost: (projectId: string) => void;
  onEdit?: (projectId: string) => void;
  onFinish?: (project: ProjectEntry) => void;
}) {
  return <ProjectList doc={props.doc} onPost={props.onPost} onEdit={props.onEdit} onFinish={props.onFinish} />;
}
