import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { CircleAlert, Droplet, Flag, Search, X } from "lucide-react";
import { cellIds, stateAt, valveName, varietalName } from "@/lib/field/doc";
import { savedFlagReports } from "@/lib/field/flag-walk";
import { ISSUE_CHIPS, issueTitle } from "@/lib/field/labor";
import { CELL_STATES, type BookSettings, type CellState, type FieldDoc, type ScoutLog } from "@/lib/field/types";
import { displayValveName, formatDay } from "@/lib/field/units";
import { planWaterBounds } from "@/lib/field/water";
import {
  blockYearOf,
  flagCardCopy,
  openVineIssues,
  issueAgeLabel,
  plantedIsoAt,
  reportTitle,
  vineHistory,
  vineIssues,
  vineReportCards,
  vineWaterSummary,
  type VineReportCard,
} from "@/lib/field/vine-tray";
import { t, tx } from "@/i18n/runtime";
import { stateBtnLabel, stateLabel } from "@/lib/field/state-labels";


const STATES: CellState[] = [...CELL_STATES];
// labels via stateLabel / stateBtnLabel at render
const STATE_COLOR: Record<CellState, string> = {
  live: "#3E9A62",
  dead: "#C45A4A",
  baby: "#5B8FD4",
  stunted: "#E0B15A",
  vacant: "#8a8478",
  black: "#6a6456",
};

function trayLabel(state: string): string {
  return (CELL_STATES as readonly string[]).includes(state) ? stateLabel(state as CellState) : tx("Empty");
}

function trayColor(state: string): string {
  return (CELL_STATES as readonly string[]).includes(state) ? STATE_COLOR[state as CellState] : STATE_COLOR.vacant;
}

export type TrayPanel = "info" | "issue" | "flag" | "water";

export function VineTray({
  doc,
  cell,
  editor,
  today,
  settings,
  planSeason,
  panel,
  report,
  onClose,
  onPick,
  onStartFlag,
  onOpenReport,
  onState,
  onPlantedDate,
  onSaveNote,
  onOpenVarietal,
  onOpenValve,
  onLogRun,
  onPostIssue,
  onResolve,
}: {
  doc: FieldDoc;
  cell: { r: number; v: number };
  editor: boolean;
  today: string;
  settings: BookSettings;
  planSeason: number;
  panel: TrayPanel | null;
  report: { name: string; date: string; member: boolean } | null;
  onClose: () => void;
  onPick: (panel: TrayPanel) => void;
  onStartFlag?: () => void;
  onOpenReport?: (id: string) => void;
  onState: (state: CellState) => void;
  onPlantedDate: (iso: string) => void;
  onSaveNote: (note: string) => void;
  onOpenVarietal: (id: string) => void;
  onOpenValve: (id: string) => void;
  onLogRun: () => void;
  onPostIssue: (title: string, note: string) => void;
  onResolve: (log: ScoutLog) => void;
}) {
  const rootRef = useRef<HTMLElement>(null);
  const state = stateAt(doc, cell.r, cell.v);
  const ids = cellIds(doc, cell.r, cell.v);
  const varietal = ids.varietalId ? doc.varietals.find((item) => item.id === ids.varietalId && !item.deletedAt) : undefined;
  const varietalText = ids.varietalId ? (varietal?.name || varietalName(doc, ids.varietalId)) : "";
  const valveText = ids.valveId ? displayValveName(valveName(doc, ids.valveId)) : "";
  const plantedIso = plantedIsoAt(doc, cell.r, cell.v);
  const history = vineHistory(plantedIso, blockYearOf(doc, ids.varietalId));
  const reports = vineReportCards(doc, cell.r, cell.v);
  const saved = savedFlagReports(doc.scouts);
  const savedNote = doc.scouts.filter((log) => log.kind === "event" && log.note && !log.title && log.cells.some((item) => item.r === cell.r && item.v === cell.v)).at(-1)?.note ?? "";
  const [noteText, setNoteText] = useState(savedNote);
  const [statusOpen, setStatusOpen] = useState(false);
  const [issueTitlePick, setIssueTitlePick] = useState<string>(ISSUE_CHIPS[0]);
  const [issueNote, setIssueNote] = useState("");
  const openIssues = openVineIssues(doc, cell.r, cell.v);
  const historyIssues = vineIssues(doc, cell.r, cell.v).slice().reverse().slice(0, 4);
  const bounds = planWaterBounds(planSeason, today, settings.waterSeasonStart);
  const water = vineWaterSummary(doc.runs, planSeason, bounds.start, bounds.end, ids.valveId);
  const quote = savedNote.trim();

  useEffect(() => {
    setNoteText(savedNote);
    setStatusOpen(false);
    setIssueNote("");
    setIssueTitlePick(ISSUE_CHIPS[0]);
  }, [cell.r, cell.v, doc.id, savedNote]);

  useLayoutEffect(() => {
    const node = rootRef.current?.querySelector(".vt-panel");
    if (node) node.scrollTop = 0;
  }, [panel]);

  const saveNote = () => {
    const trimmed = noteText.trim();
    if (trimmed && trimmed !== savedNote.trim()) onSaveNote(trimmed);
  };

  return (
    <section ref={rootRef} className={panel ? "vine-tray is-open" : "vine-tray"} aria-label={`${tx("Row")} ${cell.r} · ${tx("Vine")} ${cell.v}`}>
      <header className="vt-head">
        <h2>{tx("Row")} {cell.r} {tx("· Vine")} {cell.v}</h2>
        <button type="button" className="vt-x" aria-label={tx("Close")} onClick={onClose}><X size={18} /></button>
      </header>
      <p className="vt-status">
        <i className="vt-dot" style={{ background: trayColor(state) }} />
        <button type="button" className="vt-link" disabled={!editor} onClick={() => setStatusOpen((open) => !open)}>{trayLabel(state)}</button>
        <span aria-hidden="true">·</span>
        {ids.varietalId ? (
          <button type="button" className="vt-link" onClick={() => onOpenVarietal(ids.varietalId)}>{varietalText}</button>
        ) : <span>{tx("No varietal")}</span>}
        <span aria-hidden="true">·</span>
        {ids.valveId ? (
          <button type="button" className="vt-link" onClick={() => onOpenValve(ids.valveId)}>{valveText}</button>
        ) : <span>{tx("No valve")}</span>}
      </p>
      {statusOpen ? (
        <div className="vt-states" role="group" aria-label={tx("Vine status")}>
          {STATES.map((item) => (
            <button key={item} type="button" className={item === state ? "is-on" : ""} aria-pressed={item === state} onClick={() => { onState(item); setStatusOpen(false); }}>
              <i style={{ background: STATE_COLOR[item] }} />
              {stateBtnLabel(item)}
            </button>
          ))}
        </div>
      ) : null}
      {openIssues.length === 1 ? (
        <p className="vt-open">
          <button type="button" onClick={() => onPick("issue")}>{issueTitle(openIssues[0]!)} · {issueAgeLabel(openIssues[0]!.date, today)}</button>
          <button type="button" className="vt-resolve" disabled={!editor} onClick={() => onResolve(openIssues[0]!)}>{tx("Resolve")}</button>
        </p>
      ) : openIssues.length > 1 ? (
        <button type="button" className="vt-open" onClick={() => onPick("issue")}>{openIssues.length} {tx("open issues")}</button>
      ) : null}
      {panel ? (
        <div className="vt-panel" data-panel={panel}>
          {panel === "water" ? (
            <WaterPanel valve={valveText} count={water.count} last={water.last} onOpenValve={ids.valveId ? () => onOpenValve(ids.valveId) : undefined} onLog={onLogRun} />
          ) : null}
          {panel === "flag" ? (
            report ? <FlagPanel report={report} /> : <FlagStart reports={saved} onOpen={onOpenReport} onStart={onStartFlag} />
          ) : null}
          {panel === "issue" ? (
            <IssuePanel
              editor={editor}
              issues={openIssues}
              title={issueTitlePick}
              note={issueNote}
              onTitle={setIssueTitlePick}
              onNote={setIssueNote}
              onPost={() => {
                if (!editor) return;
                onPostIssue(issueTitlePick, issueNote);
                setIssueNote("");
              }}
              onResolve={onResolve}
            />
          ) : null}
          {panel === "info" ? (
            <InfoPanel
              editor={editor}
              reports={reports}
              quote={quote}
              note={noteText}
              history={history}
              plantedIso={plantedIso}
              issues={historyIssues}
              onNote={setNoteText}
              onSaveNote={saveNote}
              onPlantedDate={onPlantedDate}
              onOpenReport={onOpenReport}
            />
          ) : null}
        </div>
      ) : null}
      <div className="vt-icons" role="tablist" aria-label={tx("Vine")}>
        <TrayIcon name="info" label={tx("Info")} on={panel === "info"} onClick={() => onPick("info")}><Search size={22} /></TrayIcon>
        <TrayIcon name="issue" label={tx("Issue")} on={panel === "issue"} onClick={() => onPick("issue")}><CircleAlert size={22} /></TrayIcon>
        <TrayIcon name="flag" label={tx("Flag")} on={panel === "flag"} onClick={() => onPick("flag")}><Flag size={22} /></TrayIcon>
        <TrayIcon name="water" label={tx("Water")} on={panel === "water"} onClick={() => onPick("water")}><Droplet size={22} /></TrayIcon>
      </div>
    </section>
  );
}

function TrayIcon({ name, label, on, onClick, children }: { name: string; label: string; on: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" className={on ? "vt-icon is-on" : "vt-icon"} role="tab" aria-selected={on} aria-label={label} data-tray={name} onClick={onClick}>
      {children}
      <span>{label}</span>
    </button>
  );
}

function WaterPanel({ valve, count, last, onOpenValve, onLog }: { valve: string; count: number; last: string | null; onOpenValve?: () => void; onLog: () => void }) {
  const title = valve || tx("No valve");
  const body = valve ? `${t("field.this-vine-is-watered-with")} ${valve}.` : t("field.this-vine-has-no-valve");
  return (
    <div className="vt-water">
      <p className="vt-kicker">{tx("WATER")}</p>
      <button type="button" className="vt-card vt-valve" onClick={onOpenValve} disabled={!onOpenValve}>
        <b>{title}</b>
        <span>{body}</span>
      </button>
      <div className="vt-pair">
        <div className="vt-card">
          <span>{tx("This season")}</span>
          <b>{count} {count === 1 ? t("field.run-one") : t("home.runs")}</b>
        </div>
        <div className="vt-card">
          <span>{tx("Last run")}</span>
          <b>{last ? formatDay(last) : "—"}</b>
        </div>
      </div>
      <button type="button" className="vt-log" onClick={onLog}>{tx("Log a run")}</button>
    </div>
  );
}

function FlagStart({ reports, onOpen, onStart }: { reports: { id: string; name: string; count: number; date: string }[]; onOpen?: (id: string) => void; onStart?: () => void }) {
  const recent = reports.slice(0, 4);
  return (
    <div className="vt-flag" data-panel="flag">
      {recent.length === 0 ? (
        <div className="vt-card">
          <b>{tx("No report open")}</b>
          <span>{tx("Start a flag walk from this vine. The map stays where it is.")}</span>
        </div>
      ) : recent.map((item) => (
        <button key={item.id} type="button" className="vt-card" onClick={() => onOpen?.(item.id)}>
          <b>{item.name}</b>
          <span>{item.count} {tx("flagged ·")} {formatDay(item.date)}</span>
        </button>
      ))}
      {onStart ? <button type="button" className="vt-log" onClick={onStart}>{tx("New report")}</button> : null}
    </div>
  );
}

function FlagPanel({ report }: { report: { name: string; date: string; member: boolean } }) {
  const copy = flagCardCopy(report.name, formatDay(report.date), report.member);
  return (
    <div className="vt-flag">
      <div className="vt-card">
        <b>{copy.title}</b>
        <span>{copy.body}</span>
        {report.member ? null : <em>{tx("Tap Flag to add this vine.")}</em>}
      </div>
    </div>
  );
}

function IssuePanel({
  editor,
  issues,
  title,
  note,
  onTitle,
  onNote,
  onPost,
  onResolve,
}: {
  editor: boolean;
  issues: ScoutLog[];
  title: string;
  note: string;
  onTitle: (title: string) => void;
  onNote: (note: string) => void;
  onPost: () => void;
  onResolve: (log: ScoutLog) => void;
}) {
  return (
    <div className="vt-issue-panel">
      {issues.map((log) => (
        <div key={log.id} className="vt-card vt-issue">
          <div>
            <b>{issueTitle(log)}</b>
            <span>{tx("Open ·")} {formatDay(log.date)}</span>
          </div>
          <button type="button" className="vt-resolve" disabled={!editor} onClick={() => onResolve(log)}>{tx("Resolve")}</button>
        </div>
      ))}
      <div className="vt-chips" role="group" aria-label={tx("Issue type")}>
        {ISSUE_CHIPS.map((chip) => (
          <button key={chip} type="button" className={chip === title ? "is-on" : ""} aria-pressed={chip === title} disabled={!editor} onClick={() => onTitle(chip)}>{chip}</button>
        ))}
      </div>
      <textarea
        className="vt-note"
        aria-label={tx("Issue note")}
        maxLength={500}
        rows={2}
        disabled={!editor}
        value={note}
        autoFocus={false}
        onChange={(event) => onNote(event.target.value)}
        onFocus={() => {
          const x = window.scrollX;
          const y = window.scrollY;
          requestAnimationFrame(() => window.scrollTo(x, y));
        }}
      />
      <button type="button" className="vt-post" disabled={!editor} onClick={onPost}>{tx("Post issue")}</button>
      <p className="vt-help">{tx("Resolve clears the yellow circle on the map.")}</p>
    </div>
  );
}

function InfoPanel({
  editor,
  reports,
  quote,
  note,
  history,
  plantedIso,
  issues,
  onNote,
  onSaveNote,
  onPlantedDate,
  onOpenReport,
}: {
  editor: boolean;
  reports: VineReportCard[];
  quote: string;
  note: string;
  history: ReturnType<typeof vineHistory>;
  plantedIso: string;
  issues: ScoutLog[];
  onNote: (note: string) => void;
  onSaveNote: () => void;
  onPlantedDate: (iso: string) => void;
  onOpenReport?: (id: string) => void;
}) {
  return (
    <div className="vt-info">
      <p className="vt-kicker">{tx("NOTES & REPORTS")}</p>
      {reports.length === 0 ? <p className="vt-quiet">{tx("No reports on this vine yet.")}</p> : null}
      {reports.map((item) => (
        <button key={item.id} type="button" className="vt-card" onClick={() => onOpenReport?.(item.id)}>
          <b>{tx("Included in:")} {reportTitle(item.name)}</b>
          <span>{formatDay(item.date)}</span>
          {quote ? <q>{quote}</q> : null}
        </button>
      ))}
      <label className="vt-note-line">
        <span>{tx("VINE NOTE")}</span>
        <input
          aria-label={tx("Vine note")}
          maxLength={500}
          disabled={!editor}
          value={note}
          onChange={(event) => onNote(event.target.value)}
          onBlur={onSaveNote}
        />
      </label>
      <p className="vt-kicker">{tx("HISTORY")}</p>
      <div className="vt-card vt-planted">
        <b>{history.title}</b>
        <span>
          {history.line}
          {history.kind === "replant" && editor ? (
            <input
              type="date"
              className="vn-planted-picker"
              aria-label={tx("Planted date")}
              value={plantedIso}
              onChange={(event) => {
                const value = event.target.value;
                if (/^\d{4}-\d{2}-\d{2}$/.test(value) && value !== plantedIso) onPlantedDate(value);
              }}
            />
          ) : null}
        </span>
        {history.kind === "original" ? <em>{history.body}</em> : null}
      </div>
      {issues.map((log) => (
        <div key={log.id} className="vt-card vt-hist">
          <b>{issueTitle(log)}</b>
          <span>{log.resolvedAt ? `Resolved · ${formatDay(log.resolvedAt)}` : `Open · ${formatDay(log.date)}`}</span>
        </div>
      ))}
    </div>
  );
}
