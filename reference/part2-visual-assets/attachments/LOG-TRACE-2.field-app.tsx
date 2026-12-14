import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  ArrowLeft,
  ArrowLeftRight,
  ArrowRight,
  BarChart3,
  Check,
  Cherry,
  ChevronDown,
  ClipboardList,
  CloudUpload,
  Droplets,
  Eraser,
  Eye,
  Expand,
  FileText,
  FolderDown,
  Footprints,
  Grape,
  History,
  House,
  Info,
  Layers,
  LayoutGrid,
  Lock,
  MoreHorizontal,
  Pencil,
  Package,
  Scan,
  Scissors,
  Settings,
  Shield,
  Shovel,
  SprayCan,
  Sprout,
  SquareDashed,
  SquarePlus,
  Triangle,
  Trash2,
  Undo2,
  Users,
  Wheat,
  Wrench,
  X,
} from "lucide-react";
import { GROK_PROVIDERS, getBearerToken, signIn, signOut } from "@/lib/auth/client";
import { clearDeviceUser } from "@/lib/field/device-user";
import { hasGateSessionMarker } from "@/lib/auth/gate-session-marker";
import { censusToCsv, fieldFromCsv, fieldFromJson, fieldToCsv, hoursToCsv } from "@/lib/field/csv";
import { withClimate } from "@/lib/field/climate";
import { activeValves, activeVarietals, blankField, cellIds, expandField, propertyLabel, renumberWarning, stateAt, valveName } from "@/lib/field/doc";
import { countsTowardWaiting, waitingChangeCount } from "@/lib/field/pre-gate-queue";
import { cellKey, countCells, displayAcres, formatFixed, inField, isFieldSpace, isPlanted, parseCellKey, percentOf, selectionAcres, selectionCensus, tallyField, vineCount } from "@/lib/field/math";
import { summarizeOp } from "@/lib/field/ops";
import { freshVarietal } from "@/lib/field/season";
import { acceptShare, fieldHistory, inviteMember, removeAccess, setMemberRole } from "@/lib/field/server";
import { fromTransfer, toTransfer } from "@/lib/field/transfer";
import { firstWalkCell, nextWalkCell, prevWalkCell, type WalkDir } from "@/lib/field/walk";
import { postHint, postHintLabel } from "@/lib/field/posts";
import { BOOK_ROLES, CAT_COLORS, DEFAULT_DRIP, MAP_COLORS, type BookRole, type BookSettings, type CellState, type Edge, type FieldDoc, type MetaPatch, type Op, type WeatherPoint } from "@/lib/field/types";
import { acresToArea, areaSuffix, displayValveName, fieldZone, formatClock, formatDay, formatWhen, hourInZone, todayInZone } from "@/lib/field/units";
import { MapCanvas, type MapCanvasHandle, type MapTool, type MapView } from "./map-canvas";
import { BuildSheet } from "./build-sheet";
import { InfoSheet, type InfoScope } from "./info-sheet";
import { LabelPopover, type LabelAnchor } from "./label-popover";
import { WarnLine } from "./warn-sheet";
import { topFrost, topSoon, topWarning, useWarn } from "./use-warnings";
import { HoursForm as PostLaborSheet, NewIssueSheet } from "./labor-sheet";
import {
  CountSheet,
  EdgesSheet,
  PendingSheet,
  PlaceFields,
  SettingsPanel,
  Sheet,
  Confirm,
  Hint,
  VineSheet,
  Wizard,
  type PlaceDraft,
} from "./panels";
import { makeBlockSample } from "@/lib/field/sample";
import { fieldSummary, useBook } from "./use-book";
import { WaterSheet } from "./water-panel";
import { gddReport, resolveDays, toWaterDays } from "@/lib/field/weather";
import { useWeather } from "./use-weather";
import { WarnProvider } from "./use-warnings";
import { WarnSheet } from "./warn-sheet";
import { WeatherSheet } from "./weather-panel";
import { AddSheet, type AddKind, type QuickKind } from "./screens";
import { FocusHost, type FxRoute } from "./focus";
import { NutrientScreen } from "./nutrient-screen";
import { SoilScreen } from "./soil-screen";
import { sendImportOps } from "@/lib/field/sends";
import type { Nutrient } from "@/lib/field/budget";
import { ensureSoilRun } from "@/lib/field/soil-unit";
import { listenSoil, readBook, seedSample } from "@/lib/field/soil-status";
import { GRAPE_PACK } from "@/lib/field/crop-pack";
import { testLogEntries } from "@/lib/field/test-log";
import { StockScreen } from "./stock-screen";
import { readTabHash, useBackLayer, writeTabHash } from "./use-back";
import { NewFieldSheet } from "./new-field-sheet";
import { LaborBook } from "./labor-panel";
import { SprayDiary } from "./spray-panel";
import { registerShellWorker } from "@/lib/field/cache-policy";
import { peekDevice } from "@/lib/sync/local";
import type { RejectedEdit } from "@/lib/sync/local";
import { HarvestSheet, LogSheet, PhenologySheet, RipenessSheet, SeasonMenu, SoilSheet, VarietalSheet } from "./season-panel";
import { ReportSheet } from "./report-panel";

const PAINTS: CellState[] = ["live", "dead", "baby", "vacant", "black"];
const STATE_LABEL: Record<CellState, string> = {
  live: "Live",
  dead: "Dead",
  baby: "Young",
  vacant: "Empty",
  black: "Not counted",
};
type Tab = "home" | "field" | "stock" | "apply" | "soil" | "data";
const TABS: { id: Tab; label: string }[] = [
  { id: "home", label: "Home" },
  { id: "field", label: "Field" },
  { id: "stock", label: "Stock" },
  { id: "apply", label: "Apply" },
  { id: "soil", label: "Soil" },
  { id: "data", label: "Data" },
];
const ROLE_LABEL: Record<BookRole, string> = { viewer: "Viewer", editor: "Editor", admin: "Admin" };
type WalkPhase = "along" | "done";
type WalkStep = { kind: "paint" | "skip"; cell: { r: number; v: number }; dir: 1 | -1; phase: WalkPhase; state?: CellState; before?: CellState };
type BoxMode = "replace" | "add" | "cut" | "scatter";
type ExpandDraft = { kind: "rows" | "vines" | null; where: "top" | "bottom" | "start" | "end"; count: number; review: boolean };

function expandSpec(draft: ExpandDraft) {
  const n = Math.max(0, Math.floor(draft.count));
  if (draft.kind === "rows") return { top: draft.where === "top" ? n : 0, bottom: draft.where === "bottom" ? n : 0, start: 0, end: 0 };
  if (draft.kind === "vines") return { top: 0, bottom: 0, start: draft.where === "start" ? n : 0, end: draft.where === "end" ? n : 0 };
  return { top: 0, bottom: 0, start: 0, end: 0 };
}

function acreText(field: FieldDoc, settings: BookSettings) {
  const shown = displayAcres(field);
  return `${formatFixed(acresToArea(shown.acres, settings.areaUnit), 2)} ${areaSuffix(settings.areaUnit)}`;
}

function expandBandLabel(doc: FieldDoc, draft: ExpandDraft) {
  const n = Math.max(0, Math.floor(draft.count));
  if (!draft.kind || n < 1) return "";
  if (draft.kind === "rows") {
    if (draft.where === "top") return `R1–${n}`;
    return `R${doc.rows + 1}–${doc.rows + n}`;
  }
  if (draft.where === "start") return `V1–${n}`;
  return `V${doc.vinesPerRow + 1}–${doc.vinesPerRow + n}`;
}

function expandSpots(doc: FieldDoc, draft: ExpandDraft) {
  const n = Math.max(0, Math.floor(draft.count));
  if (!draft.kind || n < 1) return 0;
  return draft.kind === "rows" ? n * doc.vinesPerRow : n * doc.rows;
}

function expandWhere(draft: ExpandDraft) {
  if (draft.kind === "vines") return draft.where === "start" ? "at the start" : "at the end";
  return draft.where === "top" ? "at the top" : "at the bottom";
}

function expandNoun(draft: ExpandDraft) {
  const n = Math.max(0, Math.floor(draft.count));
  const one = n === 1;
  return draft.kind === "vines" ? (one ? "vine" : "vines") : (one ? "row" : "rows");
}

function expandAcres(before: FieldDoc, after: FieldDoc, settings: BookSettings) {
  const unit = areaSuffix(settings.areaUnit);
  const b = acresToArea(displayAcres(before).acres, settings.areaUnit);
  const a = acresToArea(displayAcres(after).acres, settings.areaUnit);
  const d = a - b;
  const sign = d < 0 ? "-" : "+";
  const delta = `${sign}${formatFixed(Math.abs(d), 2)} ${unit}`;
  return { delta, line: `${delta} (${formatFixed(b, 2)} → ${formatFixed(a, 2)})` };
}

function expandBandOf(doc: FieldDoc, draft: ExpandDraft) {
  if (!draft.kind || draft.count < 1) return null;
  if (draft.kind === "rows") {
    if (draft.where === "top") return { r0: 1 - draft.count, r1: 0, v0: 1, v1: doc.vinesPerRow };
    return { r0: doc.rows + 1, r1: doc.rows + draft.count, v0: 1, v1: doc.vinesPerRow };
  }
  if (draft.where === "start") return { r0: 1, r1: doc.rows, v0: 1 - draft.count, v1: 0 };
  return { r0: 1, r1: doc.rows, v0: doc.vinesPerRow + 1, v1: doc.vinesPerRow + draft.count };
}

function compactCount(n: number) {
  if (n >= 10000) {
    const k = Math.round(n / 100) / 10;
    return `${k}k`;
  }
  return n.toLocaleString("en-US");
}

function fieldMenuMeta(field: FieldDoc, settings: BookSettings) {
  const shown = displayAcres(field);
  const area = acresToArea(shown.acres, settings.areaUnit);
  const acres = area >= 10 ? formatFixed(area, 1) : formatFixed(area, 2);
  const vines = vineCount(tallyField(field));
  return `${acres} ${areaSuffix(settings.areaUnit)} · ${vines.toLocaleString("en-US")} vines`;
}

function shortLabel(name: string, fallback: string) {
  const text = name.trim() || fallback;
  return text.length > 12 ? `${text.slice(0, 11)}…` : text;
}

function comma(n: number) {
  return n.toLocaleString("en-US");
}

function BoxKeyButton({
  pressed,
  marked,
  count,
  chips,
  onArm,
  onChips,
}: {
  pressed: boolean;
  marked: boolean;
  count?: number;
  chips: boolean;
  onArm: () => void;
  onChips: () => void;
}) {
  return (
    <span className="tool-slot">
      <button
        type="button"
        className={`tool-main is-box${marked && !pressed ? " has-box" : ""}`}
        aria-pressed={pressed}
        aria-expanded={chips}
        onClick={onArm}
      >
        <span className="tool-ico">
          <SquareDashed size={18} />
        </span>
        Box
      </button>
      {marked ? (
        <button
          type="button"
          className="box-mini"
          aria-pressed={chips}
          aria-label={chips ? "Hide cut and add" : "Cut and add"}
          onPointerDown={(event) => event.stopPropagation()}
          onClick={(event) => {
            event.stopPropagation();
            onChips();
          }}
        >
          <SquarePlus size={10} strokeWidth={2.5} aria-hidden="true" />
          <Scissors size={10} strokeWidth={2.5} aria-hidden="true" />
        </button>
      ) : null}
    </span>
  );
}

function DockClose({ label, onClick, children }: { label: string; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" className="dock-close" aria-label={label} onClick={onClick}>
      {children}
      <X className="dock-x" size={10} strokeWidth={3} aria-hidden="true" />
    </button>
  );
}

function ChipLine({ zig }: { zig?: boolean }) {
  return zig ? (
    <svg className="chip-line" viewBox="0 0 22 8" aria-hidden="true">
      <line x1="1" y1="4" x2="8" y2="4" stroke="currentColor" strokeWidth="3" strokeLinecap="butt" />
      <line x1="12" y1="4" x2="21" y2="4" stroke="currentColor" strokeWidth="3" strokeLinecap="butt" />
    </svg>
  ) : (
    <svg className="chip-line" viewBox="0 0 22 8" aria-hidden="true">
      <line x1="1" y1="4" x2="21" y2="4" stroke="currentColor" strokeWidth="3" />
    </svg>
  );
}

function rowCensus(doc: FieldDoc, row: number) {
  const edge = doc.edges[row - 1];
  const tally = { live: 0, dead: 0, baby: 0, vacant: 0 };
  if (!edge) return tally;
  for (let v = 1; v <= doc.vinesPerRow; v += 1) {
    if (!inField(edge, v)) continue;
    const state = stateAt(doc, row, v);
    if (state === "live") tally.live += 1;
    else if (state === "dead") tally.dead += 1;
    else if (state === "baby") tally.baby += 1;
    else if (state === "vacant") tally.vacant += 1;
  }
  return tally;
}

const recentPaint = { key: "", at: 0 };

function repeatMark(sig: string): boolean {
  const now = Date.now();
  if (recentPaint.key === sig && now - recentPaint.at < 800) return true;
  recentPaint.key = sig;
  recentPaint.at = now;
  return false;
}

function entityKeys(doc: FieldDoc, kind: "valve" | "varietal", id: string) {
  const ids = kind === "valve" ? doc.valveIds : doc.varietalIds;
  const keys: string[] = [];
  for (let i = 0; i < ids.length; i += 1) {
    if (ids[i] !== id) continue;
    keys.push(cellKey(Math.floor(i / doc.vinesPerRow) + 1, (i % doc.vinesPerRow) + 1));
  }
  return keys;
}

export function FieldApp({ seed }: { seed: { settings: BookSettings; fields: FieldDoc[] } }) {
  const book = useBook(seed);
  const doc = book.active;
  const mapRef = useRef<MapCanvasHandle>(null);
  /** qa-E: pan/zoom from just before Walk started; put back when Walk ends (End walk, Walk toggle, Clear, any exit). */
  const preWalk = useRef<{ view: MapView | null } | null>(null);
  const walkFramed = useRef(false);
  const boxHist = useRef<string[][]>([]);
  const [tool, setTool] = useState<MapTool>("vine");
  const [tab, setTab] = useState<Tab>("home");
  const [focusFieldId, setFocusFieldId] = useState<string | null>(null);
  const [mapOn, setMapOn] = useState(false);
  const [showValves, setShowValves] = useState(false);
  const [showVarietals, setShowVarietals] = useState(false);
  const [selection, setSelection] = useState<string[]>([]);
  const [cursor, setCursor] = useState<{ r: number; v: number } | null>(null);
  const [sheet, setSheet] = useState<string | null>(null);
  const [signInAsk, setSignInAsk] = useState(false);
  const [seedDate, setSeedDate] = useState<string | null>(null);
  const [compose, setCompose] = useState<{ date: string; kind: AddKind } | null>(null);
  const [boxMode, setBoxMode] = useState<BoxMode>("replace");
  const [boxMenu, setBoxMenu] = useState(false);
  const [boxUndo, setBoxUndo] = useState(0);
  const [areaEdit, setAreaEdit] = useState<null | { kind: "valve" | "varietal"; id: string; name: string; baseline: string[] }>(null);
  const [areaHist, setAreaHist] = useState<string[][]>([]);
  const [holdRoute, setHoldRoute] = useState(false);
  const [boxCells, setBoxCells] = useState<string[]>([]);
  const [openRoute, setOpenRoute] = useState<FxRoute | null>(null);
  const [homeSoilRun, setHomeSoilRun] = useState<string | null>(null);
  const areaEditRef = useRef(areaEdit);
  areaEditRef.current = areaEdit;
  const selectionRef = useRef(selection);
  selectionRef.current = selection;
  const keepBoxRef = useRef(false);
  const priorSelection = useRef<string[]>([]);
  const overlayWas = useRef({ valves: false, varietals: false });
  const [snake, setSnakeState] = useState(true);
  const setSnake = (on: boolean) => {
    setSnakeState(on);
    try { window.localStorage.setItem("fv.walkSnake.v2", on ? "1" : "0"); } catch {}
  };
  const [walkDir, setWalkDir] = useState<WalkDir>(1);
  const [walkBox, setWalkBox] = useState<string[] | null>(null);
  const [previewEdges, setPreviewEdges] = useState<Edge[] | null>(null);
  const [notice, setNotice] = useState("");
  const [noticeUndo, setNoticeUndo] = useState(false);
  const [purgeId, setPurgeId] = useState<string | null>(null);
  const [vine, setVine] = useState<{ r: number; v: number } | null>(null);
  const [history, setHistory] = useState<{ op_id: string; actor_name: string; summary: string; created_at: string }[]>([]);
  const [groupKind, setGroupKind] = useState<"valve" | "varietal">("valve");
  const [groupName, setGroupName] = useState("");
  const [groupColor, setGroupColor] = useState<string>(CAT_COLORS[0]);
  const [armed, setArmed] = useState<CellState | null>(null);
  const [boxPick, setBoxPick] = useState<CellState | null>(null);
  const [bulkUndo, setBulkUndo] = useState<null | { kind: "mark" | "assign"; count: number }>(null);
  const [markHold, setMarkHold] = useState(false);
  const [signOutAsk, setSignOutAsk] = useState(false);
  const [popover, setPopover] = useState<null | "field" | "key" | "walkmenu" | "note" | "vartest">(null);
  const [showCounts, setShowCounts] = useState(false);
  const [showMini, setShowMini] = useState(false);
  const [expand, setExpand] = useState<ExpandDraft | null>(null);
  const [expandText, setExpandText] = useState("1");
  const [rowPhase, setRowPhase] = useState<WalkPhase>("along");
  const [walked, setWalked] = useState<string[]>([]);
  const [lastMark, setLastMark] = useState<{ r: number; v: number; state: CellState } | null>(null);
  const [walkNotes, setWalkNotes] = useState<Record<string, string>>({});
  const [noteDraft, setNoteDraft] = useState("");
  const [walkHist, setWalkHist] = useState<WalkStep[]>([]);
  const [walkMode, setWalkMode] = useState<"walk" | "flag">("walk");
  const [flagKeys, setFlagKeys] = useState<string[]>([]);
  const [flagSaveOpen, setFlagSaveOpen] = useState(false);
  const [flagTitle, setFlagTitle] = useState("");
  const [mapFlaggedKeys, setMapFlaggedKeys] = useState<string[]>([]);
  const [mapFlaggedTitle, setMapFlaggedTitle] = useState<string | null>(null);
  const [waterValve, setWaterValve] = useState<string | null>(null);
  const [labelTap, setLabelTap] = useState<{ kind: "valve" | "varietal"; id: string; at: LabelAnchor } | null>(null);
  const [soilFocus, setSoilFocus] = useState<{ zoneId: string; nonce: number } | null>(null);
  const [applyFocus, setApplyFocus] = useState<{ nutrient: Nutrient; nonce: number } | null>(null);
  useEffect(() => {
    if (tab !== "soil") setSoilFocus(null);
    if (tab !== "apply") setApplyFocus(null);
  }, [tab]);
  const [dropVarietal, setDropVarietal] = useState<{ id: string; name: string } | null>(null);
  const [infoScope, setInfoScope] = useState<InfoScope | null>(null);
  const [labelPost, setLabelPost] = useState<{ kind: "labor" | "issue"; varietalId: string; valveId: string; row?: number; vine?: number; label?: string; note?: string } | null>(null);
  const [mapPick, setMapPick] = useState<((pin: { label: string; row?: number; vine?: number; varietalId?: string; valveId?: string; cells?: { r: number; v: number }[] }) => void) | null>(null);
  const [mapPin, setMapPin] = useState<{ label: string; row?: number; vine?: number; varietalId?: string; valveId?: string; cells?: { r: number; v: number }[] } | null>(null);
  const [waterRecord, setWaterRecord] = useState(false);
  const [logCells, setLogCells] = useState<{ r: number; v: number }[]>([]);
  const weather = useWeather(doc, { ...book.settings, timezone: fieldZone(doc, book.settings) });
  const [clock, setClock] = useState(() => new Date());
  const [gate, setGate] = useState(false);
  const [shareOnly, setShareOnly] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    registerShellWorker();
    setGate(hasGateSessionMarker());
    try { setShareOnly(new URLSearchParams(window.location.search).get("share") != null); } catch { setShareOnly(false); }
  }, []);

  useEffect(() => {
    if (!doc || !expand?.kind || expand.count < 1 || tab !== "field") return;
    const band = expandBandOf(doc, expand);
    if (!band) return;
    const rMin = Math.min(1, band.r0, band.r1);
    const rMax = Math.max(doc.rows, band.r0, band.r1);
    const vMin = Math.min(1, band.v0, band.v1);
    const vMax = Math.max(doc.vinesPerRow, band.v0, band.v1);
    mapRef.current?.frame(
      { r: (rMin + rMax) / 2, v: (vMin + vMax) / 2 },
      vMax - vMin + 3,
      rMax - rMin + 2,
    );
  }, [doc, expand, tab]);

  useEffect(() => {
    if (!cursor || tab !== "field") return;
    if (tool === "walk") {
      if (!walkFramed.current) {
        mapRef.current?.frame(cursor, 30, 20);
        walkFramed.current = true;
      } else mapRef.current?.reveal(cursor);
      return;
    }
    walkFramed.current = false;
    mapRef.current?.reveal(cursor);
  }, [cursor, tab, tool, doc?.id]);

  useEffect(() => {
    if (tool === "walk" || !preWalk.current) return;
    const saved = preWalk.current.view;
    preWalk.current = null;
    mapRef.current?.restore(saved);
  }, [tool]);

  useEffect(() => {
    if (tool !== "edges") setPreviewEdges(null);
  }, [tool]);

  useEffect(() => {
    if (tool !== "box") setBoxMenu(false);
  }, [tool]);

  useEffect(() => {
    if (!book.user) return;
    const token = new URLSearchParams(window.location.search).get("share");
    if (!token) return;
    void acceptShare({ data: { token } }).then((result) => {
      if (!result.ok) setNotice(result.reason);
      else void book.refreshMembers();
    }).catch(() => setNotice("That link is not valid."));
  }, [book.user]);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => { setNotice(""); setNoticeUndo(false); }, 6000);
    return () => window.clearTimeout(timer);
  }, [notice]);

  useEffect(() => {
    const timer = window.setInterval(() => setClock(new Date()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    const standalone = window.matchMedia("(display-mode: standalone)").matches
      || (navigator as Navigator & { standalone?: boolean }).standalone === true;
    const orientation = screen.orientation as ScreenOrientation & { lock?: (type: string) => Promise<void> };
    if (!standalone || !orientation?.lock) return;
    void orientation.lock("portrait").catch(() => undefined);
  }, []);

  useEffect(() => {
    if (tab === "field") setMapOn(true);
  }, [tab]);

  useEffect(() => {
    setShowMini(window.localStorage.getItem("fv.miniMap") === "1");
  }, []);

  useEffect(() => {
    try { setSnakeState(window.localStorage.getItem("fv.walkSnake.v2") !== "0"); } catch {}
  }, []);

  useEffect(() => {
    if (tab === "field" || !holdRoute) return;
    const timer = window.setTimeout(() => setHoldRoute(false), 0);
    return () => window.clearTimeout(timer);
  }, [tab, holdRoute]);

  useEffect(() => {
    setSelection([]);
    setAreaEdit(null);
    setPreviewEdges(null);
    setCursor(doc ? { r: 1, v: 1 } : null);
  }, [doc?.id]);

  const askedNew = useRef(false);
  useEffect(() => {
    if (!book.hydrated || !book.editor) return;
    if (book.realFields.length > 0) {
      if (askedNew.current) setSheet((current) => (current === "newfield" ? null : current));
      return;
    }
    if (askedNew.current) return;
    askedNew.current = true;
    setSheet("newfield");
  }, [book.hydrated, book.editor, book.realFields.length]);
  useEffect(() => {
    if (book.needsSignIn) setSignInAsk(true);
  }, [book.needsSignIn]);
  useEffect(() => {
    if (book.foreignNote > 0) setNotice("Updated from other device");
  }, [book.foreignNote]);
  useEffect(() => {
    if (tab !== "field" || areaEditRef.current) return;
    if (keepBoxRef.current) {
      keepBoxRef.current = false;
      return;
    }
    setSelection([]);
    setBoxPick(null);
    setBoxMenu(false);
    setMarkHold(false);
    setBulkUndo(null);
  }, [tab]);

  const fail = (result: { ok: boolean; reason?: string }) => {
    if (!result.ok && result.reason !== "Sign in to save") setNotice(result.reason ?? "Not saved");
  };
  const applyLocal = book.applyLocal;
  const commit = (op: Op) => {
    const result = applyLocal(op);
    if (!result.ok) {
      if (result.reason) setNotice(result.reason);
      return result;
    }
    if (op.type.endsWith("delete") || op.type === "entity.delete" || op.type === "field.delete") {
      setNoticeUndo(true);
      setNotice(op.type === "field.delete" ? "Moved to trash" : "Removed");
    }
    return result;
  };
  const importKey = doc ? `${doc.id}:${doc.sprays.some((item) => /fvsend/.test(item.note) && !item.nutrients) ? "note" : "clean"}:${doc.version}` : "";
  useEffect(() => {
    if (!doc) return;
    const ops = sendImportOps(doc);
    if (ops.length === 0) return;
    for (const op of ops) commit(op);
    window.dispatchEvent(new Event("fv-soil"));
  }, [importKey]);
  const loadSample = () => {
    const created = withClimate(makeBlockSample(new Date().toISOString()));
    fail(commit({ id: crypto.randomUUID(), fieldId: created.id, type: "field.create", doc: created, baseVersion: 0 }));
    book.addSampleBottles();
  };

  const resizeBoxStart = () => {
    boxHist.current = [...boxHist.current.slice(-40), selectionRef.current];
    setBoxUndo(boxHist.current.length);
  };

  const resizeBox = (keys: string[]) => {
    if (keys.length === 0) return;
    setSelection(keys);
  };

  const onMapSelect = (keys: string[]) => {
    if (areaEditRef.current) {
      const prev = selectionRef.current;
      setAreaHist((list) => [...list.slice(-40), prev]);
    } else {
      boxHist.current = [...boxHist.current.slice(-40), selectionRef.current];
      setBoxUndo(boxHist.current.length);
    }
    setSelection(keys);
  };

  const beginArea = (kind: "valve" | "varietal", id: string) => {
    if (!doc) return;
    const keys = id ? entityKeys(doc, kind, id) : boxCells;
    const list = kind === "valve" ? doc.valves : doc.varietals;
    const found = list.find((item) => item.id === id);
    overlayWas.current = { valves: showValves, varietals: showVarietals };
    priorSelection.current = selectionRef.current;
    setAreaEdit({ kind, id, name: found?.name || "New", baseline: keys });
    setAreaHist([]);
    setSelection(keys);
    setShowValves(kind === "valve");
    setShowVarietals(kind === "varietal");
    setBoxMode("replace");
    setTool("box");
    setPopover(null);
    setHoldRoute(true);
    setTab("field");
  };

  const finishArea = () => {
    setSelection(priorSelection.current);
    setAreaEdit(null);
    setAreaHist([]);
    setTool("vine");
    setShowValves(overlayWas.current.valves);
    setShowVarietals(overlayWas.current.varietals);
    setHoldRoute(true);
    setTab("data");
  };

  const discardArea = () => {
    const edit = areaEditRef.current;
    if (edit && !edit.id) setBoxCells(edit.baseline);
    finishArea();
  };

  const saveArea = () => {
    const edit = areaEditRef.current;
    if (!doc || !edit) return;
    const chosen = selectionRef.current;
    if (!edit.id) {
      setBoxCells(chosen);
      finishArea();
      return;
    }
    const next = new Set(chosen);
    const base = new Set(edit.baseline);
    const removed = edit.baseline.filter((key) => !next.has(key));
    const added = chosen.filter((key) => !base.has(key));
    const cellsOf = (keys: string[]) => keys.flatMap((key) => {
      const cell = parseCellKey(key);
      if (!cell) return [];
      const index = (cell.r - 1) * doc.vinesPerRow + (cell.v - 1);
      const ids = edit.kind === "valve" ? doc.valveIds : doc.varietalIds;
      return [{ r: cell.r, v: cell.v, before: ids[index] ?? "" }];
    });
    if (removed.length) {
      const result = commit({ id: crypto.randomUUID(), fieldId: doc.id, type: "assign", kind: edit.kind, targetId: "", baseVersion: doc.version, cells: cellsOf(removed) });
      if (!result.ok) return;
    }
    if (added.length) {
      const result = commit({ id: crypto.randomUUID(), fieldId: doc.id, type: "assign", kind: edit.kind, targetId: edit.id, baseVersion: doc.version, cells: cellsOf(added) });
      if (!result.ok) return;
    }
    finishArea();
  };

  const openNewFromBox = (kind: "valve" | "varietal") => {
    if (selectionRef.current.length === 0) {
      setNotice("Select vines first.");
      return;
    }
    setBoxCells(selectionRef.current);
    setOpenRoute(kind === "valve" ? { name: "newvalve" } : { name: "newvar" });
    setTool("vine");
    setPopover(null);
    setHoldRoute(true);
    setTab("data");
  };

  const openCreate = (kind: "valve" | "varietal") => {
    setBoxCells([]);
    setOpenRoute(kind === "valve" ? { name: "newvalve", back: "hub" } : { name: "newvar", back: "hub" });
    setHoldRoute(true);
    setTab("data");
  };

  const showKeysOnMap = (keys: string[], opts?: { showValves?: boolean; showVarietals?: boolean; flagTitle?: string }) => {
    if (!doc || keys.length === 0) return;
    setMapOn(true);
    if (opts?.showValves != null) setShowValves(opts.showValves);
    if (opts?.showVarietals != null) setShowVarietals(opts.showVarietals);
    if (opts?.flagTitle) {
      setMapFlaggedKeys(keys);
      setMapFlaggedTitle(opts.flagTitle);
    } else {
      setMapFlaggedKeys([]);
      setMapFlaggedTitle(null);
    }
    setShowCounts(true);
    setTool("box");
    setBoxMenu(false);
    setPopover(null);
    setSheet(null);
    keepBoxRef.current = true;
    setSelection(keys);
    setTab("field");
    window.setTimeout(() => {
      setSelection(keys);
      const cells = keys.flatMap((k) => {
        const c = parseCellKey(k);
        return c ? [c] : [];
      });
      if (cells.length === 1) {
        setCursor(cells[0]);
        mapRef.current?.frame(cells[0], 12, 10);
      } else if (cells.length > 1) {
        let rMin = Infinity;
        let rMax = -Infinity;
        let vMin = Infinity;
        let vMax = -Infinity;
        for (const c of cells) {
          if (c.r < rMin) rMin = c.r;
          if (c.r > rMax) rMax = c.r;
          if (c.v < vMin) vMin = c.v;
          if (c.v > vMax) vMax = c.v;
        }
        mapRef.current?.frame(
          { r: (rMin + rMax) / 2, v: (vMin + vMax) / 2 },
          Math.max(12, vMax - vMin + 6),
          Math.max(10, rMax - rMin + 6),
        );
      }
    }, 30);
  };

  const openIssueFromBox = () => {
    if (selectionRef.current.length === 0) {
      setNotice("Select vines first.");
      return;
    }
    setBoxCells(selectionRef.current);
    setOpenRoute({ name: "issue" });
    setTool("vine");
    setPopover(null);
    setHoldRoute(true);
    setTab("data");
  };

  const openQuick = (kind: QuickKind, date: string) => {
    if (kind === "log") {
      setSeedDate(date);
      setLogCells([]);
      setSheet("logs");
      return;
    }
    if (kind === "ripeness") {
      setSeedDate(date);
      setSheet("ripeness");
      return;
    }
    setCompose({ date, kind });
  };

  const rejectedSource = (item: RejectedEdit): string => {
    const op = item.op;
    if (!op) return "Unknown field";
    const known = book.fields.find((f) => f.id === op.fieldId);
    let line = `${known ? known.name : "Unknown field"} · ${op.fieldId.slice(0, 8)}`;
    if (op.type === "paint" && op.cells.length) {
      let lo = op.cells[0].r, hi = op.cells[0].r;
      for (const c of op.cells) { if (c.r < lo) lo = c.r; if (c.r > hi) hi = c.r; }
      const rows = lo === hi ? `Row ${lo}` : `Rows ${lo}–${hi}`;
      line += ` · ${rows} · ${op.cells.length} ${op.cells.length === 1 ? "vine" : "vines"}`;
    }
    return line;
  };

  const applyRejectedHere = (item: RejectedEdit): string | null => {
    const src = item.op;
    if (!doc || doc.deletedAt) return "Open a field first.";
    if (!src || src.type !== "paint") return "Only painted vines can be applied.";
    if (src.cells.length === 0) return "Nothing to paint.";
    const states = new Set(["live", "dead", "baby", "vacant", "black"]);
    for (const c of src.cells) {
      const fits = Number.isInteger(c.r) && Number.isInteger(c.v)
        && c.r >= 1 && c.v >= 1 && c.r <= doc.rows && c.v <= doc.vinesPerRow
        && states.has(c.state);
      if (!fits) {
        const msg = `This change doesn't fit ${doc.name} (row ${c.r} vine ${c.v}).`;
        setNotice(msg);
        return msg;
      }
    }
    const cells = src.cells.map((c) => ({ r: c.r, v: c.v, state: c.state, before: stateAt(doc, c.r, c.v) }));
    const clientId = crypto.randomUUID();
    const op: Op = {
      id: clientId,
      clientId,
      fieldId: doc.id,
      type: "paint",
      baseVersion: doc.version,
      cells,
      proofKind: cells.length > 1 ? "box_mark" : "mark",
    };
    const result = commit(op);
    if (!result.ok) return result.reason ?? "That change did not apply.";
    book.pushMarkUndo({ id: op.id, fieldId: doc.id, count: cells.length,
      cells: cells.map((c) => ({ r: c.r, v: c.v, state: c.before })) });
    book.dismissRejected(item.id);
    setNotice(`Applied ${cells.length} ${cells.length === 1 ? "vine" : "vines"} to ${doc.name}`);
    return null;
  };

  const paintKeys = (keys: string[], state: CellState) => {
    if (!doc || keys.length === 0) {
      setNotice("Select vines first.");
      return false;
    }
    const cells = keys.flatMap((key) => {
      const cell = parseCellKey(key);
      if (!cell) return [];
      return [{ r: cell.r, v: cell.v, state, before: stateAt(doc, cell.r, cell.v) }];
    });
    if (cells.length === 0) {
      setNotice("Select vines first.");
      return false;
    }
    const sig = `${doc.id}|${state}|${keys.slice().sort().join(",")}`;
    if (repeatMark(sig)) return false;
    const clientId = crypto.randomUUID();
    const op: Op = {
      id: clientId,
      clientId,
      fieldId: doc.id,
      type: "paint",
      baseVersion: doc.version,
      cells,
      proofKind: keys.length > 1 ? "box_mark" : "mark",
    };
    const result = commit(op);
    if (!result.ok) return false;
    book.pushMarkUndo({
      id: op.id,
      fieldId: doc.id,
      count: cells.length,
      cells: cells.map((cell) => ({ r: cell.r, v: cell.v, state: cell.before })),
    });
    return true;
  };

  const canMark = book.editor || (!book.user && !book.isPending);
  const onTap = (cell: { r: number; v: number }) => {
    if (!doc) return;
    if (mapPick) {
      const ids = cellIds(doc, cell.r, cell.v);
      setCursor(cell);
      setMapPin({
        label: `Row ${cell.r} · Vine ${cell.v}`,
        row: cell.r,
        vine: cell.v,
        varietalId: ids.varietalId,
        valveId: ids.valveId,
        cells: [{ r: cell.r, v: cell.v }],
      });
      return;
    }
    setCursor(cell);
    if (tool === "mark" && canMark) {
      if (selection.length > 0) return;
      if (!armed) { setNotice("Pick a mark first."); return; }
      paintKeys([cellKey(cell.r, cell.v)], armed);
      return;
    }
    if (tool === "walk") {
      setCursor(cell);
      setRowPhase("along");
      if (walkMode === "flag" && !flagSaveOpen) {
        const k = cellKey(cell.r, cell.v);
        setFlagKeys((prev) => (prev.includes(k) ? prev.filter((item) => item !== k) : [...prev, k]));
      }
      return;
    }
    if (tool === "group" || tool === "edges" || areaEdit) return;
    if (tool === "box" && selection.length > 0) return;
    setVine(cell);
    setSheet("vine");
  };

  const advanceWalk = (cell: { r: number; v: number }) => {
    if (!doc) return;
    const next = nextWalkCell(doc, cell, walkDir, snake, walkBox);
    if (!next) {
      setRowPhase("done");
      return;
    }
    setWalkDir(next.dir);
    setCursor({ r: next.r, v: next.v });
    setRowPhase("along");
  };

  const recordWalk = (state: CellState) => {
    if (!doc || !cursor || !canMark || rowPhase === "done") return;
    const cell = cursor;
    const before = stateAt(doc, cell.r, cell.v);
    if (!paintKeys([cellKey(cell.r, cell.v)], state)) return;
    setLastMark({ r: cell.r, v: cell.v, state });
    setWalked((list) => [...list, cellKey(cell.r, cell.v)]);
    setWalkHist((list) => [...list, { kind: "paint", cell, dir: walkDir, phase: rowPhase, state, before }]);
    advanceWalk(cell);
  };

  const skipWalk = () => {
    if (!doc || !cursor || rowPhase === "done") return;
    setWalkHist((list) => [...list, { kind: "skip", cell: cursor, dir: walkDir, phase: rowPhase }]);
    setWalked((list) => [...list, cellKey(cursor.r, cursor.v)]);
    setLastMark(null);
    advanceWalk(cursor);
  };

  const prevWalk = () => {
    if (!doc || !cursor) return;
    setLastMark(null);
    setRowPhase("along");
    const prev = prevWalkCell(doc, cursor, walkDir, snake, walkBox);
    if (!prev) return;
    setWalkDir(prev.dir);
    setCursor({ r: prev.r, v: prev.v });
  };

  const undoWalk = () => {
    if (!doc) return;
    const last = walkHist[walkHist.length - 1];
    if (!last) return;
    if (last.kind === "paint") {
      const top = book.markUndo[book.markUndo.length - 1];
      const same = top && top.cells.length === 1 && top.cells[0].r === last.cell.r && top.cells[0].v === last.cell.v;
      if (same) book.undoMark();
      else if (last.before && stateAt(doc, last.cell.r, last.cell.v) !== last.before) {
        commit({
          id: crypto.randomUUID(),
          fieldId: doc.id,
          type: "paint",
          baseVersion: doc.version,
          cells: [{ r: last.cell.r, v: last.cell.v, state: last.before, before: stateAt(doc, last.cell.r, last.cell.v) }],
        });
      }
    }
    const next = walkHist.slice(0, -1);
    setWalkHist(next);
    setWalked((list) => list.slice(0, -1));
    setCursor(last.cell);
    setWalkDir(last.dir);
    setRowPhase(last.phase);
    let mark: { r: number; v: number; state: CellState } | null = null;
    for (let i = next.length - 1; i >= 0; i -= 1) {
      const step = next[i];
      if (step.kind === "paint" && step.state) {
        mark = { r: step.cell.r, v: step.cell.v, state: step.state };
        break;
      }
    }
    setLastMark(mark);
  };

  const endWalk = () => {
    setPopover(null);
    setTool("vine");
    setRowPhase("along");
    setWalked([]);
    setWalkBox(null);
    setLastMark(null);
    setWalkHist([]);
    setFlagSaveOpen(false);
  };

  const flagCurrentPlant = () => {
    if (!doc || !cursor) return;
    const k = cellKey(cursor.r, cursor.v);
    setFlagKeys((prev) => (prev.includes(k) ? prev : [...prev, k]));
    setWalked((list) => [...list, k]);
    if (rowPhase !== "done") advanceWalk(cursor);
  };

  const unflagCurrentPlant = () => {
    if (!doc || !cursor) return;
    const k = cellKey(cursor.r, cursor.v);
    setFlagKeys((prev) => prev.filter((item) => item !== k));
  };

  const saveFlagWalkReport = () => {
    if (!doc) return;
    const cells = flagKeys
      .map((k) => parseCellKey(k))
      .filter((c): c is { r: number; v: number } => c != null);
    if (cells.length === 0) {
      setNotice("Flag at least 1 plant before saving a report.");
      return;
    }
    const title = flagTitle.trim() || "Flag walk";
    const log = {
      id: crypto.randomUUID(),
      kind: "event" as const,
      date: today,
      scope: "vines" as const,
      varietalId: "",
      valveId: "",
      cells,
      note: title,
      photos: [],
      pest: "",
      pestOther: "flag_walk",
      severityMode: "" as const,
      incidencePct: null,
      severityPct: null,
      scale: null,
      replant: "" as const,
    };
    const result = commit({
      id: crypto.randomUUID(),
      fieldId: doc.id,
      type: "scout.upsert",
      baseVersion: doc.version,
      log,
    });
    fail(result);
    if (!result.ok) return;
    setFlagKeys([]);
    setFlagTitle("");
    setFlagSaveOpen(false);
    endWalk();
    setOpenRoute({ name: "field", id: doc.id });
    setHoldRoute(true);
    setTab("data");
    setNotice(`Saved "${title}" (${cells.length} plants) to Data › Field`);
  };

  const closeTool = () => {
    setPopover(null);
    setBulkUndo(null);
    setMarkHold(false);
    setTool("vine");
  };

  const tabRestored = useRef(false);
  const tabScrollRef = useRef<HTMLDivElement>(null);
  const pageScrollRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (tabScrollRef.current) tabScrollRef.current.scrollTop = 0;
    if (pageScrollRef.current) pageScrollRef.current.scrollTop = 0;
  }, [tab]);
  useEffect(() => {
    if (!tabRestored.current) {
      const saved = readTabHash(["home", "field", "stock", "foliar", "apply", "soil", "data"] as const);
      const next = (saved === "foliar" ? "apply" : saved) as Tab | null;
      if (next && next !== tab) {
        setTab(next);
        return;
      }
      tabRestored.current = true;
    }
    writeTabHash(tab);
  }, [tab]);
  useBackLayer("tab", tab !== "home", () => setTab("home"));
  useBackLayer("page", tab === "field" && !!areaEdit, discardArea);
  useBackLayer("page", tab === "field" && !areaEdit && ["group", "view", "mark", "edges"].includes(tool), closeTool);
  useBackLayer("sheet", !!labelPost, () => setLabelPost(null));
  useBackLayer("pop", !!labelTap, () => setLabelTap(null));
  useBackLayer("pop", popover !== null, () => setPopover(null));
  useBackLayer("pop", boxMenu, () => setBoxMenu(false));

  const resetBoxHist = () => {
    boxHist.current = [];
    setBoxUndo(0);
  };

  const armBox = () => {
    setPopover(null);
    setBulkUndo(null);
    if (tool === "box") {
      if (boxMenu) {
        setBoxMenu(false);
        setBoxMode("replace");
        return;
      }
      setTool("vine");
      return;
    }
    setBoxMode("replace");
    setBoxMenu(false);
    setTool("box");
  };

  const toggleBoxChips = () => {
    setPopover(null);
    setBulkUndo(null);
    if (tool !== "box") {
      setBoxMode("replace");
      setTool("box");
      setBoxMenu(true);
      return;
    }
    setBoxMenu((open) => !open);
    setBoxMode("replace");
  };

  const undoBox = () => {
    const prev = boxHist.current.pop();
    setBoxUndo(boxHist.current.length);
    if (prev) setSelection(prev);
  };

  const clearBox = () => {
    setSelection([]);
    setBulkUndo(null);
    setBoxPick(null);
    setBoxMenu(false);
    setBoxMode("replace");
    resetBoxHist();
  };

  const clearMap = () => {
    if (tab !== "field") return;
    clearBox();
    setMarkHold(false);
    setCursor(null);
    setVine(null);
    setPopover(null);
    setSheet(null);
    setExpand(null);
    setPreviewEdges(null);
    setShowValves(false);
    setShowVarietals(false);
    setShowCounts(false);
    setRowPhase("along");
    setWalked([]);
    setWalkBox(null);
    setLastMark(null);
    setWalkHist([]);
    setWalkNotes({});
    setMapFlaggedKeys([]);
    setMapFlaggedTitle(null);
    setTool("vine");
  };

  const saveEdges = () => {
    if (!doc || !previewEdges) return;
    const rows = previewEdges.flatMap((edge, index) => {
      const before = doc.edges[index];
      if (!before || (before.start === edge.start && before.end === edge.end)) return [];
      return [{ row: index + 1, before, after: edge }];
    });
    if (rows.length) fail(commit({ id: crypto.randomUUID(), fieldId: doc.id, type: "edges", baseVersion: doc.version, rows }));
    setPreviewEdges(null);
  };

  const beginWalk = () => {
    if (tool === "walk") {
      endWalk();
      return;
    }
    preWalk.current = { view: mapRef.current?.view() ?? null };
    setTool("walk");
    setPopover(null);
    setRowPhase("along");
    setWalked([]);
    setLastMark(null);
    setWalkNotes({});
    setWalkHist([]);
    setWalkDir(1);
    const box = selection.length > 0 ? [...selection] : null;
    setWalkBox(box);
    if (box && doc) {
      const start = firstWalkCell(doc, box, 1);
      if (start) setCursor(start);
    } else if (!cursor) setCursor((doc && firstWalkCell(doc, null, 1)) ?? { r: 1, v: 1 });
  };

  const pickGroup = (kind: "valve" | "varietal") => {
    if (!doc) return;
    const list = kind === "valve" ? activeValves(doc) : activeVarietals(doc);
    if (groupKind !== kind) {
      setGroupKind(kind);
      setGroupName(list[0]?.name ?? "");
      if (list[0]) setGroupColor(list[0].color);
      return;
    }
    const names = ["", ...list.map((item) => item.name)];
    const idx = names.indexOf(groupName);
    const next = names[(idx + 1) % names.length] ?? "";
    setGroupName(next);
    const found = list.find((item) => item.name === next);
    if (found) setGroupColor(found.color);
    else setGroupColor(CAT_COLORS[list.length % CAT_COLORS.length]);
  };

  const saveGroup = (nameInput?: string, keep = false) => {
    const name = (nameInput ?? groupName).trim();
    if (!doc || !name || selection.length === 0) {
      setNotice("Select vines first.");
      return false;
    }
    const cells = selection.flatMap((key) => {
      const cell = parseCellKey(key);
      if (!cell) return [];
      const index = (cell.r - 1) * doc.vinesPerRow + (cell.v - 1);
      const before = groupKind === "valve" ? doc.valveIds[index] ?? "" : doc.varietalIds[index] ?? "";
      return [{ r: cell.r, v: cell.v, before }];
    });
    const color = groupColor || CAT_COLORS[(groupKind === "valve" ? doc.valves.length : doc.varietals.length) % CAT_COLORS.length];
    const existing = (groupKind === "valve" ? activeValves(doc) : activeVarietals(doc)).find((item) => item.name === name);
    const op: Op = existing
      ? {
          id: crypto.randomUUID(),
          fieldId: doc.id,
          type: "assign",
          kind: groupKind,
          targetId: existing.id,
          baseVersion: doc.version,
          cells,
        }
      : groupKind === "valve"
        ? {
            id: crypto.randomUUID(),
            fieldId: doc.id,
            type: "valve.create",
            baseVersion: doc.version,
            valve: {
              id: crypto.randomUUID(),
              name,
              color,
              notes: "",
              deletedAt: null,
              settings: [{ emitters: DEFAULT_DRIP.emitters, gph: DEFAULT_DRIP.gph, from: todayInZone(zone) }],
            },
            cells,
          }
        : {
            id: crypto.randomUUID(),
            fieldId: doc.id,
            type: "varietal.create",
            baseVersion: doc.version,
            varietal: freshVarietal({ id: crypto.randomUUID(), name, color }),
            cells,
          };
    const result = commit(op);
    if (!result.ok) return false;
    if (keep) {
      setBulkUndo({ kind: "assign", count: cells.length });
      return true;
    }
    setGroupName("");
    setSelection([]);
    setSheet(null);
    if (!existing && groupKind === "varietal") setTool("vine");
    return true;
  };

  const assignGroup = () => {
    if (!doc || selection.length === 0) {
      setNotice("Select vines first.");
      return;
    }
    if (!book.editor) {
      setNotice("View only.");
      return;
    }
    const name = groupName.trim() || (groupKind === "valve" ? `Valve ${activeValves(doc).length + 1}` : `Varietal ${activeVarietals(doc).length + 1}`);
    saveGroup(name, true);
  };

  const markBox = () => {
    if (!boxPick || selection.length === 0) return;
    if (paintKeys(selection, boxPick)) setMarkHold(true);
  };

  const undoMarked = () => {
    setMarkHold(book.undoMark() > 0);
  };

  const summary = doc ? fieldSummary(doc, book.settings) : "No field yet";
  const markSnaps = doc ? book.markUndo.filter((snap) => snap.fieldId === doc.id) : [];
  const markSnap = markSnaps.length > 0 ? markSnaps[markSnaps.length - 1] : null;
  const showMarkUndo = markHold && markSnap != null;
  const zone = fieldZone(doc, book.settings);
  const viewSettings = { ...book.settings, timezone: zone };
  const boxCensus = doc && selection.length > 0 ? selectionCensus(doc, selection) : null;
  const boxPlanted = boxCensus ? boxCensus.live + boxCensus.dead + boxCensus.baby + boxCensus.vacant : 0;
  const boxArea = useMemo(() => {
    if (!doc || !showCounts) return null;
    const rawAcres = selection.length > 0 ? selectionAcres(doc, selection) : displayAcres(doc).acres;
    return `${formatFixed(acresToArea(rawAcres, viewSettings.areaUnit), 2)} ${areaSuffix(viewSettings.areaUnit)}`;
  }, [doc, showCounts, selection, viewSettings.areaUnit]);
  const boxGroupBreakdown = useMemo(() => {
    if (!doc || !showCounts || selection.length === 0) return { valves: [] as { id: string; name: string; color: string; count: number }[], varietals: [] as { id: string; name: string; color: string; count: number }[] };
    const valveCounts = new Map<string, number>();
    const varietalCounts = new Map<string, number>();
    for (const key of selection) {
      const cell = parseCellKey(key);
      if (!cell || cell.r < 1 || cell.r > doc.rows || cell.v < 1 || cell.v > doc.vinesPerRow) continue;
      const edge = doc.edges[cell.r - 1];
      if (!edge || !inField(edge, cell.v)) continue;
      const idx = (cell.r - 1) * doc.vinesPerRow + (cell.v - 1);
      const st = doc.states[idx] ?? "vacant";
      if (!isPlanted(st)) continue;
      const vId = doc.valveIds[idx];
      if (vId) valveCounts.set(vId, (valveCounts.get(vId) ?? 0) + 1);
      const varId = doc.varietalIds[idx];
      if (varId) varietalCounts.set(varId, (varietalCounts.get(varId) ?? 0) + 1);
    }
    const valves = activeValves(doc)
      .map((item) => ({ id: item.id, name: displayValveName(item.name), color: item.color, count: valveCounts.get(item.id) ?? 0 }))
      .filter((item) => item.count > 0);
    const varietals = activeVarietals(doc)
      .map((item) => ({ id: item.id, name: item.name, color: item.color, count: varietalCounts.get(item.id) ?? 0 }))
      .filter((item) => item.count > 0);
    return { valves, varietals };
  }, [doc, showCounts, selection]);
  const expandGrown = doc && expand?.kind && expand.count >= 1 ? expandField(doc, expandSpec(expand)) : null;
  const expandSpotsN = doc && expand ? expandSpots(doc, expand) : 0;
  const expandAcre = doc && expand && expandGrown?.ok ? expandAcres(doc, expandGrown.doc, viewSettings) : null;
  const expandHead = expandAcre && expandSpotsN > 0 ? `Expand +${expandSpotsN.toLocaleString("en-US")} spots · ${expandAcre.delta}` : "Expand";
  const expandWarn = expand ? renumberWarning(expandSpec(expand)) : null;
  const vineyardName = doc ? propertyLabel(doc) : "";
  const menuFields = useMemo(() => {
    const pool = [...book.realFields];
    if (doc && !pool.some((field) => field.id === doc.id)) pool.unshift(doc);
    pool.sort((a, b) => {
      const ag = propertyLabel(a) === vineyardName ? 0 : 1;
      const bg = propertyLabel(b) === vineyardName ? 0 : 1;
      if (ag !== bg) return ag - bg;
      return a.name.localeCompare(b.name);
    });
    return pool;
  }, [book.realFields, doc, vineyardName]);
  const today = todayInZone(zone, clock);
  useEffect(() => {
    if (doc?.property === "Sample data") seedSample(doc.id, today);
  }, [doc?.id, doc?.property, today]);
  // LOG-TRACE-2. Every reading that feeds the Cap gets a soil.upsert "test-<readingId>" field log.
  const [soilTick, setSoilTick] = useState(0);
  useEffect(() => listenSoil(() => setSoilTick((value) => value + 1)), []);
  useEffect(() => {
    if (!doc) return;
    for (const entry of testLogEntries(doc, readBook(), today, GRAPE_PACK)) {
      applyLocal({ id: crypto.randomUUID(), fieldId: doc.id, type: "soil.upsert", entry, baseVersion: doc.version });
    }
  }, [doc?.id, doc?.version, today, soilTick]);
  const hour = hourInZone(zone, clock);
  const resolvedWeather = useMemo(
    () => (doc ? resolveDays(weather.snapshot?.days ?? [], doc.weatherBook.manuals) : []),
    [doc, weather.snapshot],
  );
  const gdd = doc ? gddReport(resolvedWeather, doc.weatherBook, today, hour) : null;
  const waterDays = weather.snapshot ? toWaterDays(resolvedWeather) : null;
  const weatherNote = [weather.snapshot?.label, weather.note].filter(Boolean).join(" ");
  const spokenValve = doc && cursor ? valveName(doc, doc.valveIds[(cursor.r - 1) * doc.vinesPerRow + (cursor.v - 1)] ?? "") : "";
  const spoken = doc && cursor
    ? `Row ${cursor.r}, vine ${cursor.v}, ${STATE_LABEL[stateAt(doc, cursor.r, cursor.v)]}, ${spokenValve ? displayValveName(spokenValve) : "no valve"}`
    : summary;
  const pendingCount = waitingChangeCount(book.ops, book.fields) + book.rejected.filter((item) => countsTowardWaiting(item.reason)).length;
  const offline = book.status === "offline";
  const waiting = !offline && pendingCount > 0 && book.editor;
  const statusText = offline
    ? "Local · saved on device"
    : waiting
      ? (pendingCount === 1 ? "Syncing · 1 local edit" : `Syncing · ${pendingCount} local edits`)
      : book.user
        ? "Synced"
        : "Local · saved on device";
  const syncShort = offline
    ? "Local"
    : waiting
      ? `Syncing (${pendingCount})`
      : book.user
        ? "Synced"
        : "Local";
  const fieldTally = doc ? tallyField(doc) : null;
  const activeCountTally = showCounts && fieldTally
    ? countCells(doc, selection.length > 0 ? selection : undefined)
    : null;
  const postCount = doc ? doc.edges.filter((edge) => edge.end >= edge.start).length * 2 : 0;
  const walkRow = doc && cursor ? rowCensus(doc, cursor.r) : null;
  const walkPost = doc && cursor ? postHint(doc, cursor, walkDir) : null;
  const skipLabel = !doc || !cursor ? "Skip vine" : rowPhase === "done" ? "Finish" : "Skip vine";
  const valvesNow = doc ? activeValves(doc) : [];
  const varietalsNow = doc ? activeVarietals(doc) : [];
  const valveChip = groupKind === "valve" ? (groupName || "Valve") : (valvesNow[0]?.name || "Valve");
  const varietalChip = groupKind === "varietal" ? (groupName || "Varietal") : (varietalsNow[0]?.name || "Varietal");
  const valveColor = groupKind === "valve" ? groupColor : (valvesNow[0]?.color || "#7d9a78");
  const varietalColor = groupKind === "varietal" ? groupColor : (varietalsNow[0]?.color || "#6e7f99");
  const actionOn = tab === "field" && tool !== "vine";
  const tallBar = tool === "box" || tool === "walk" || tool === "mark";
  const barsClass = tab !== "field" ? "" : areaEdit ? " is-bars-area" : actionOn ? (tallBar ? " is-bars-tall" : " is-bars-mid") : "";
  const bookTabRef = useRef<"home" | "data">("home");
  if (tab === "home" || tab === "data") bookTabRef.current = tab;
  const bookOn = tab === "home" || tab === "data";

  const shellClass = tab === "field" ? `app-shell is-field${barsClass}` : "app-shell";
  const exportJson = () => {
    if (!doc) return;
    const saveLocal = () => download(`${doc.name}.json`, JSON.stringify(toTransfer(doc), null, 2), "application/json");
    const headers = new Headers();
    const token = getBearerToken();
    if (token) headers.set("authorization", `Bearer ${token}`);
    const device = peekDevice();
    if (device) {
      headers.set("x-fv-device", device.id);
      headers.set("x-fv-device-label", device.label);
    }
    void fetch(`/api/export?field=${encodeURIComponent(doc.id)}`, { headers, credentials: "include" })
      .then(async (response) => {
        if (response.status === 401) {
          setSignInAsk(true);
          return;
        }
        if (!response.ok) {
          saveLocal();
          return;
        }
        const body = await response.json();
        download(`${doc.name}.json`, JSON.stringify(body, null, 2), "application/json");
      })
      .catch(() => saveLocal());
  };

  return (
    <WarnProvider doc={doc} settings={book.settings} zone={fieldZone(doc, book.settings)}>
    <main className={shellClass}>
      {signInAsk ? (
        <Sheet
          title="Sign in to save"
          short
          onClose={() => setSignInAsk(false)}
          footer={<button type="button" className="btn btn-ghost btn-lg" onClick={() => setSignInAsk(false)}>Back</button>}
        >
          {GROK_PROVIDERS.map((provider) => (
            <button
              key={provider.providerId}
              type="button"
              className="btn btn-primary btn-lg"
              onClick={() => void signIn(provider.providerId, { callbackURL: "/" })}
            >
              Continue with {provider.label}
            </button>
          ))}
        </Sheet>
      ) : null}
      {shareOnly && !book.user ? (
        <p className="banner">This link is view only. Sign in with Google or X to open the book.</p>
      ) : null}
      {book.needsSignIn ? (
        <p className="banner">Sign in to save. Changes on this phone are still waiting. <button type="button" className="text-btn" onClick={() => { window.location.assign("/login"); }}>Sign in</button></p>
      ) : null}
      {notice && notice !== "You are offline" ? (
        <p className="toast" role="status">
          {notice}
          {noticeUndo ? <button type="button" className="text-btn" onClick={() => { book.undo(); setNotice(""); setNoticeUndo(false); }}>Undo</button> : null}
        </p>
      ) : null}
      <div ref={tabScrollRef} className={bookOn ? "tab-scroll" : "tab-scroll is-off"}>
      <div className={bookOn ? "fx-hold" : "fx-hold is-off"}>
        <FocusHost
          visible={bookOn}
          tab={tab === "field" ? (holdRoute ? "data" : "home") : bookOn ? tab : bookTabRef.current}
          doc={doc}
          fields={book.fields.filter((field) => !field.purgedAt)}
          settings={viewSettings}
          today={today}
          zone={zone}
          editor={book.editor}
          admin={book.admin}
          role={book.roleReady ? book.role : null}
          userName={book.user ? personLabel(book.user.displayName ?? "", book.user.primaryEmail ?? "") : "Sign in"}
          userEmail={book.user?.primaryEmail ?? ""}
          signedIn={!!book.user}
          members={book.members}
          invites={book.invites}
          ops={book.ops}
          trash={book.trash}
          days={resolvedWeather}
          currentF={weather.snapshot?.currentF ?? null}
          station={weather.snapshot?.label ?? ""}
          syncLabel={syncShort}
          onSync={() => setSheet("pending")}
          offline={offline}
          waiting={waiting}
          openFieldId={focusFieldId}
          onOpenFieldConsumed={() => setFocusFieldId(null)}
          onCommit={commit}
          onActive={book.selectField}
          onNewField={() => setSheet("newfield")}
          onLoadSample={loadSample}
          onSettings={(next) => { void book.updateSettings(next); }}
          onRefreshPeople={() => { void book.refreshMembers(); }}
          onRestore={(id) => {
            const field = book.trash.find((item) => item.id === id);
            if (!field) return;
            fail(commit({ id: crypto.randomUUID(), fieldId: id, type: "field.restore", baseVersion: field.version }));
          }}
          onExportJson={exportJson}
          onExportCsv={() => { if (doc) download(`${doc.name}.csv`, fieldToCsv(doc), "text/csv"); }}
          onImport={() => fileRef.current?.click()}
          onSignOut={() => {
            if (waitingChangeCount(book.ops, book.fields) > 0) setSignOutAsk(true);
            else {
              clearDeviceUser();
              void signOut("/login");
            }
          }}
          onSignIn={() => { window.location.assign("/login"); }}
          onEnsureYear={weather.ensureYear}
          holdRoute={holdRoute}
          openRoute={openRoute}
          onOpenRouteConsumed={() => setOpenRoute(null)}
          seedVarietalId={
            areaEdit?.kind === "varietal"
              ? areaEdit.id
              : doc && showVarietals && cursor
                ? (cellIds(doc, cursor.r, cursor.v).varietalId || undefined)
                : undefined
          }
          boxCells={boxCells}
          onOpenMap={() => setTab("field")}
          onPickOnMap={(apply: (pin: { label: string; row?: number; vine?: number; varietalId?: string; valveId?: string; cells?: { r: number; v: number }[] }) => void) => {
            setMapPin(null);
            setMapPick(() => (pin: { label: string; row?: number; vine?: number; varietalId?: string; valveId?: string; cells?: { r: number; v: number }[] }) => {
              apply(pin);
              setMapPick(null);
              setMapPin(null);
              setTab("home");
            });
            setTab("field");
          }}
          onEditArea={beginArea}
          onShowOnMap={(keys, opts) => showKeysOnMap(keys, opts)}
          onExportLaborCsv={() => { if (doc) download(`${doc.name}-labor.csv`, hoursToCsv(doc), "text/csv"); }}
          onExportCensusCsv={() => { if (doc) download(`${doc.name}-census.csv`, censusToCsv(doc), "text/csv"); }}
          onAddValve={() => openCreate("valve")}
          onAddVarietal={() => openCreate("varietal")}
          onTestVarietal={(id) => { setSoilFocus({ zoneId: id, nonce: Date.now() }); setTab("soil"); }}
          soilRunId={homeSoilRun}
          onSoilRunConsumed={() => setHomeSoilRun(null)}
          shellTab={tab}
        />
      </div>
      </div>
      <div className={tab === "field" ? "field-pane" : "field-pane is-hidden"}>
        <div
          className="map-frame vine-map"
          tabIndex={0}
          role="application"
          aria-roledescription="vine map"
          aria-keyshortcuts="ArrowUp ArrowDown ArrowLeft ArrowRight Enter"
          aria-describedby="map-keys"
          aria-label={doc ? `${propertyLabel(doc)}. ${summary}` : summary}
          onKeyDown={(event) => {
            if (event.altKey || event.ctrlKey || event.metaKey) return; // qa-D3: Alt+Left / Cmd+[ are the browser's Back
            if (!doc) return;
            const current = cursor ?? { r: 1, v: 1 };
            let { r, v } = current;
            if (event.key === "ArrowUp") r -= 1;
            else if (event.key === "ArrowDown") r += 1;
            else if (event.key === "ArrowLeft") v -= 1;
            else if (event.key === "ArrowRight") v += 1;
            else if (event.key === "Enter") {
              event.preventDefault();
              if (!cursor) { setCursor(current); return; }
              if (tool === "mark" && canMark && selection.length === 0) armed ? paintKeys([cellKey(cursor.r, cursor.v)], armed) : setNotice("Pick a mark first.");
              else if (tool === "walk" && canMark && rowPhase !== "done") recordWalk(armed ?? "live");
              return;
            } else return;
            event.preventDefault();
            r = Math.min(doc.rows, Math.max(1, r));
            v = Math.min(doc.vinesPerRow, Math.max(1, v));
            setCursor({ r, v });
          }}
        >
          {mapPick ? (
            <div className="fv-pick" role="status">
              <span><b>Pick location</b> · tap a vine or zone</span>
              <button type="button" onClick={() => { setMapPick(null); setMapPin(null); setTab("home"); }}>Cancel</button>
            </div>
          ) : null}
          {mapPick && mapPin ? (
            <button type="button" className="fv-pick-use" onClick={() => mapPick(mapPin)}>Use {mapPin.label}</button>
          ) : null}
          {mapOn && doc ? (
            <MapCanvas
              ref={mapRef}
              doc={doc}
              tool={tool}
              showValves={showValves}
              showVarietals={showVarietals}
              showCounts={showCounts}
              showMini={showMini}
              selection={selection}
              cursor={cursor}
              previewEdges={previewEdges}
              walk={tool === "walk" ? cursor : null}
              walkDir={walkDir}
              snake={snake}
              walkTurn={rowPhase === "done"}
              walked={walked}
              walkBox={tool === "walk" ? walkBox : null}
              flagged={tool === "walk" && walkMode === "flag" ? flagKeys : mapFlaggedKeys}
              boxGesture={
                areaEdit
                  ? (boxMode === "cut" || boxMode === "add" ? boxMode : selection.length === 0 ? "draw" : "pan")
                  : tool === "box" && boxMenu && (boxMode === "cut" || boxMode === "add" || boxMode === "scatter")
                    ? boxMode
                    : tool === "box" && selection.length === 0
                      ? "draw"
                      : "pan"
              }
              boxLive={selection.length > 0}
              expandBand={expand ? expandBandOf(doc, expand) : null}
              onTap={onTap}
              onSelect={onMapSelect}
              onResizeStart={resizeBoxStart}
              onResize={resizeBox}
              onClearBox={clearBox}
              onEdgeDrag={book.editor ? setPreviewEdges : undefined}
              onEdgeReject={(reason) => setNotice(reason)}
              onLabelTap={(kind, id, at) => {
                if (mapPick && doc) {
                  const name = kind === "varietal"
                    ? (doc.varietals.find((item) => item.id === id)?.name || "Zone")
                    : (doc.valves.find((item) => item.id === id)?.name || "Zone");
                  setMapPin({
                    label: name,
                    varietalId: kind === "varietal" ? id : "",
                    valveId: kind === "valve" ? id : "",
                    cells: [],
                  });
                  return;
                }
                setLabelTap({ kind, id, at });
              }}
              labelOpen={!!labelTap}
              onLabelClose={() => setLabelTap(null)}
              rulerOn={sheet == null && !areaEdit}
              onRulerCommit={() => { setTool("box"); setBoxMenu(false); setPopover(null); }}
            />
          ) : (
            <div className="empty">
              <h3>No field yet</h3>
              {book.editor ? (
                <button type="button" className="btn btn-primary" onClick={() => setSheet("newfield")}>New field</button>
              ) : (
                <p>View only until an editor adds a field.</p>
              )}
              <button type="button" className="btn secondary" onClick={loadSample}>Load sample field</button>
              <p>Sample data, saved on this phone.</p>
            </div>
          )}
          <header className="fv-float">
            {areaEdit ? (
              <div className="area-banner" role="status">
                <i className={`area-mark ${areaEdit.kind === "varietal" ? "is-zig" : "is-line"}`} />
                <span>Editing {areaEdit.kind === "valve" ? "Valve" : "Varietal"}: <b>{areaEdit.name}</b></span>
                <button type="button" aria-label="Discard" onClick={discardArea}><X size={18} /></button>
              </div>
            ) : (
              <FieldNameHit
                doc={doc}
                editor={book.editor}
                statusText={statusText}
                open={popover === "field"}
                onToggle={() => setPopover(popover === "field" ? null : "field")}
                offline={offline}
                waiting={waiting}
                syncShort={syncShort}
                onPending={() => setSheet("pending")}
              />
            )}
            {!areaEdit && fieldTally ? (
              <button
                type="button"
                className="fv-hit"
                aria-expanded={popover === "key"}
                aria-label={`${comma(fieldTally.live)} live, ${comma(fieldTally.dead)} dead. Key`}
                onClick={() => setPopover(popover === "key" ? null : "key")}
              >
                <span className={`fv-cap fv-counts${popover === "key" ? " is-on" : ""}`}>
                  <i className="swatch swatch-live" />
                  <b>{compactCount(fieldTally.live)}</b>
                  <i className="swatch swatch-dead" />
                  <b>{compactCount(fieldTally.dead)}</b>
                </span>
              </button>
            ) : null}
            <button type="button" className="fv-fit" aria-label="Fit field" onClick={() => mapRef.current?.fit()}><Scan size={18} /></button>
          </header>
          <MapFrostNote hidden={!!areaEdit || popover != null} />
          {popover === "field" ? (
            <div className="fv-pop is-fields" role="dialog" aria-label="Fields">
              <div className="fv-fieldlist">
                {menuFields.map((field) => {
                  const current = field.id === doc?.id;
                  return (
                    <button
                      key={field.id}
                      type="button"
                      className="fv-fieldrow"
                      aria-current={current ? "true" : undefined}
                      onClick={() => {
                        book.selectField(field.id);
                        setPopover(null);
                      }}
                    >
                      <span>
                        <strong>{field.name}</strong>
                        <span className="t-caption">{fieldMenuMeta(field, viewSettings)}</span>
                      </span>
                      {current ? <Check size={18} aria-hidden="true" /> : null}
                    </button>
                  );
                })}
              </div>
              {book.editor ? (
                <button type="button" className="fv-newfield" onClick={() => { setPopover(null); setSheet("newfield"); }}>+ New field</button>
              ) : null}
              <button type="button" className="menu-row" aria-pressed={showMini} disabled={!doc} onClick={() => {
                const next = !showMini;
                setShowMini(next);
                window.localStorage.setItem("fv.miniMap", next ? "1" : "0");
              }}>
                <LayoutGrid size={18} aria-hidden="true" /> Mini map
              </button>
              {book.editor ? (
                <button type="button" className="menu-row" disabled={!doc} onClick={() => {
                  setPopover(null);
                  setBoxMenu(false);
                  if (tool === "walk") endWalk();
                  setExpand({ kind: "rows", where: "bottom", count: 1, review: false });
                  setExpandText("1");
                }}>
                  <Expand size={18} aria-hidden="true" /> Expand field
                </button>
              ) : null}
              <button type="button" className="menu-row" aria-pressed={tool === "edges"} disabled={!doc} onClick={() => { setPopover(null); setTool("edges"); }}>
                <ArrowLeftRight size={18} aria-hidden="true" /> Move row ends (Edges)
              </button>
            </div>
          ) : null}
          {popover === "key" && fieldTally ? (
            <div className="fv-pop is-key" role="dialog" aria-label="Key">
              {PAINTS.map((state) => (
                <p key={state}><i className={`swatch swatch-${state}`} />{STATE_LABEL[state]}<b>{comma(fieldTally[state])}</b></p>
              ))}
              <p><i className="post-ico" />Post<b>{comma(postCount)}</b></p>
            </div>
          ) : null}
          {activeCountTally && tool !== "walk" && !expand ? (
            <aside className="map-count" aria-label={selection.length > 0 ? "Box count" : "Field count"}>
              <div className="map-count-head">
                <div>
                  <strong>{selection.length > 0 ? "Box count" : "Field count"}</strong>
                  {boxArea ? <small>{boxArea}</small> : null}
                </div>
                <button type="button" className="map-count-close" aria-label="Close count" onClick={() => setShowCounts(false)}>
                  <X size={16} />
                </button>
              </div>
              <div className="map-count-totals">
                <div className="map-count-hero">
                  <span>Spaces</span>
                  <b>{comma(activeCountTally.spaces)}</b>
                </div>
                <div className="map-count-sub">
                  <span>Vines (Live+Dead+Young)</span>
                  <b>{comma(activeCountTally.vines)}</b>
                </div>
              </div>
              {doc && selection.length > 0 ? (() => {
                const vIds = new Set<string>();
                const varIds = new Set<string>();
                for (const key of selection) {
                  const c = parseCellKey(key);
                  if (!c) continue;
                  if (!isFieldSpace(doc, c.r, c.v)) continue;
                  const ids = cellIds(doc, c.r, c.v);
                  if (ids.valveId) vIds.add(ids.valveId);
                  if (ids.varietalId) varIds.add(ids.varietalId);
                }
                const boxValves = activeValves(doc).filter((v) => vIds.has(v.id));
                const boxVars = activeVarietals(doc).filter((v) => varIds.has(v.id));
                if (boxValves.length === 0 && boxVars.length === 0) return null;
                return (
                  <div className="map-count-groups" style={{ marginTop: 6, paddingTop: 6, borderTop: "1px solid rgba(255,255,255,0.12)", display: "flex", flexWrap: "wrap", gap: 4 }}>
                    {boxValves.map((v) => (
                      <button
                        key={v.id}
                        type="button"
                        className="dock-toggle"
                        style={{ fontSize: 11, padding: "2px 6px" }}
                        onClick={() => showKeysOnMap(entityKeys(doc, "valve", v.id), { showValves: true })}
                      >
                        {v.name}
                      </button>
                    ))}
                    {boxVars.map((v) => (
                      <button
                        key={v.id}
                        type="button"
                        className="dock-toggle"
                        style={{ fontSize: 11, padding: "2px 6px" }}
                        onClick={() => showKeysOnMap(entityKeys(doc, "varietal", v.id), { showVarietals: true })}
                      >
                        {v.name}
                      </button>
                    ))}
                  </div>
                );
              })() : null}
              <div className="map-count-list" role="list" aria-label="Count by category">
                {([
                  { key: "live", label: "Live", count: activeCountTally.live, share: `${percentOf(activeCountTally.live, activeCountTally.vines)}%` },
                  { key: "dead", label: "Dead", count: activeCountTally.dead, share: `${percentOf(activeCountTally.dead, activeCountTally.vines)}%` },
                  { key: "baby", label: "Young", count: activeCountTally.young, share: `${percentOf(activeCountTally.young, activeCountTally.vines)}%` },
                  { key: "vacant", label: "Empty", count: activeCountTally.empty, share: `${percentOf(activeCountTally.empty, activeCountTally.spaces)}% of spaces` },
                ] as const).map((row) => (
                    <p key={row.key} role="listitem">
                      <i className={`swatch swatch-${row.key}`} />
                      <span>{row.label}</span>
                      <em>{row.share}</em>
                      <b>{comma(row.count)}</b>
                    </p>
                ))}
                {activeCountTally.black > 0 ? (
                  <p role="listitem" className="is-muted">
                    <i className="swatch swatch-black" />
                    <span>Not counted</span>
                    <em>—</em>
                    <b>{comma(activeCountTally.black)}</b>
                  </p>
                ) : null}
                {activeCountTally.outside > 0 ? (
                  <p role="listitem" className="is-muted">
                    <i className="swatch swatch-black" />
                    <span>Outside row edges</span>
                    <em>—</em>
                    <b>{comma(activeCountTally.outside)}</b>
                  </p>
                ) : null}
              </div>
              {boxGroupBreakdown.varietals.length > 0 ? (
                <div className="map-count-groups">
                  <span className="map-count-sect">Varietals in this box</span>
                  {boxGroupBreakdown.varietals.map((item) => (
                    <p key={item.id}>
                      <i className="swatch" style={{ background: item.color }} />
                      <span>{item.name}</span>
                      <b>{comma(item.count)}</b>
                    </p>
                  ))}
                </div>
              ) : null}
              {boxGroupBreakdown.valves.length > 0 ? (
                <div className="map-count-groups">
                  <span className="map-count-sect">Valves in this box</span>
                  {boxGroupBreakdown.valves.map((item) => (
                    <p key={item.id}>
                      <i className="swatch" style={{ background: item.color }} />
                      <span>{item.name}</span>
                      <b>{comma(item.count)}</b>
                    </p>
                  ))}
                </div>
              ) : null}
            </aside>
          ) : null}
          {doc && expand && tool !== "walk" && !areaEdit ? (
            <section className="xp" aria-label="Expand field">
              <header className="xp-head">
                <span>{expandHead}</span>
                {expand.review ? (
                  <button type="button" className="xp-back" onClick={() => setExpand({ ...expand, review: false })}>Back</button>
                ) : (
                  <button type="button" className="xp-review" disabled={!expandGrown?.ok} onClick={() => setExpand({ ...expand, review: true })}>Review</button>
                )}
                <button type="button" className="xp-x" aria-label="Close expand" onClick={() => setExpand(null)}><X size={18} /></button>
              </header>
              {expand.review && expand.kind && expandGrown?.ok && expandAcre ? (
                <>
                  <p className="xp-q">Add {expand.count} {expandNoun(expand)} {expandWhere(expand)}?</p>
                  <p className="xp-body">Adds {expandSpotsN.toLocaleString("en-US")} vine spots · {expandAcre.line}</p>
                  <p className="xp-body">New cells start Empty. Existing data untouched.</p>
                  {expandWarn ? <p className="xp-body">{expandWarn}</p> : null}
                  <p className="xp-note">To shorten rows, place Edges.</p>
                  <button type="button" className="xp-go" disabled={!book.editor} onClick={() => {
                    const spec = expandSpec(expand);
                    const result = commit({ id: crypto.randomUUID(), fieldId: doc.id, type: "field.expand", baseVersion: doc.version, ...spec });
                    if (result.ok) setExpand(null);
                  }}>Add {expand.count} {expandNoun(expand)}</button>
                  <p className="xp-size">{expand.kind === "vines" ? `${doc.vinesPerRow} → ${doc.vinesPerRow + expand.count} vines` : `${doc.rows} → ${doc.rows + expand.count} rows`}</p>
                </>
              ) : (
                <>
                  <div className="xp-seg" role="group" aria-label="What to add">
                    <button type="button" aria-pressed={expand.kind === "rows"} onClick={() => setExpand({ ...expand, kind: "rows", where: expand.where === "top" || expand.where === "bottom" ? expand.where : "bottom" })}>Add rows</button>
                    <button type="button" aria-pressed={expand.kind === "vines"} onClick={() => setExpand({ ...expand, kind: "vines", where: expand.where === "start" || expand.where === "end" ? expand.where : "end" })}>Add vines</button>
                  </div>
                  <div className="xp-seg" role="group" aria-label="Where">
                    {expand.kind === "vines" ? (
                      <>
                        <button type="button" aria-pressed={expand.where === "start"} onClick={() => setExpand({ ...expand, where: "start" })}>At the start</button>
                        <button type="button" aria-pressed={expand.where === "end"} onClick={() => setExpand({ ...expand, where: "end" })}>At the end</button>
                      </>
                    ) : (
                      <>
                        <button type="button" aria-pressed={expand.where === "top"} onClick={() => setExpand({ ...expand, where: "top" })}>At the top</button>
                        <button type="button" aria-pressed={expand.where === "bottom"} onClick={() => setExpand({ ...expand, where: "bottom" })}>At the bottom</button>
                      </>
                    )}
                  </div>
                  <div className="xp-count">
                    <span>Count</span>
                    <button type="button" aria-label="Fewer" onClick={() => {
                      const cap = expand.kind === "vines" ? Math.max(1, 500 - doc.vinesPerRow) : Math.max(1, 400 - doc.rows);
                      const next = Math.min(cap, Math.max(1, (Number(expandText) || expand.count || 1) - 1));
                      setExpandText(String(next));
                      setExpand({ ...expand, count: next });
                    }}>−</button>
                    <input
                      aria-label="Count"
                      inputMode="decimal"
                      value={expandText}
                      onChange={(event) => {
                        const digits = event.target.value.replace(/\D/g, "").slice(0, 3);
                        setExpandText(digits);
                        const n = digits === "" ? 0 : Number(digits);
                        const cap = expand.kind === "vines" ? Math.max(1, 500 - doc.vinesPerRow) : Math.max(1, 400 - doc.rows);
                        setExpand({ ...expand, count: n >= 1 && n <= cap ? n : 0 });
                      }}
                    />
                    <button type="button" aria-label="More" onClick={() => {
                      const cap = expand.kind === "vines" ? Math.max(1, 500 - doc.vinesPerRow) : Math.max(1, 400 - doc.rows);
                      const next = Math.min(cap, Math.max(1, (Number(expandText) || 0) + 1));
                      setExpandText(String(next));
                      setExpand({ ...expand, count: next });
                    }}>+</button>
                  </div>
                  <p className="xp-status">Preview · cyan = new {expandBandLabel(doc, expand) || "—"}<br /><em>not saved yet</em></p>
                </>
              )}
            </section>
          ) : null}
          {doc && tool === "walk" && cursor ? (
            <section className="walk-panel" aria-label="Walk">
              {walkMode === "flag" && flagSaveOpen ? (
                <div className="flag-save-sheet">
                  <div className="flag-save-top">
                    <b>Save flag walk report</b>
                    <span><i className="swatch swatch-flag-dot" />{flagKeys.length} {flagKeys.length === 1 ? "plant" : "plants"} flagged · {formatDay(today)}</span>
                  </div>
                  <input
                    type="text"
                    className="flag-save-input"
                    aria-label="Report title"
                    placeholder="Report title (e.g. Leafhopper check, Weak trunks)…"
                    maxLength={60}
                    value={flagTitle}
                    onChange={(event) => setFlagTitle(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter") {
                        event.preventDefault();
                        saveFlagWalkReport();
                      }
                    }}
                  />
                  <div className="flag-save-actions">
                    <button type="button" className="flag-back-btn" onClick={() => setFlagSaveOpen(false)}>Keep walking</button>
                    <button type="button" className="flag-confirm-btn" onClick={saveFlagWalkReport}>Save to Data › Field</button>
                  </div>
                </div>
              ) : (
                <>
                  <div className="walk-row1">
                    <button type="button" className="walk-x" aria-label="End walk" onClick={endWalk}><X size={20} /></button>
                    <div className="walk-where">
                      {rowPhase === "done" ? (
                        <p>Row {cursor.r} done <Check size={14} aria-hidden="true" /></p>
                      ) : (
                        <p>Row {cursor.r}/{doc.rows} · Vine {cursor.v}/{doc.vinesPerRow}</p>
                      )}
                      {walkMode === "flag" ? (
                        <p className="walk-dots">
                          <i className="swatch swatch-flag-dot" />{flagKeys.length} {flagKeys.length === 1 ? "plant" : "plants"} flagged
                        </p>
                      ) : walkRow ? (
                        <p className="walk-dots">
                          <i className="swatch swatch-live" />{walkRow.live}
                          <i className="swatch swatch-dead" />{walkRow.dead}
                          {walkRow.baby ? <><i className="swatch swatch-baby" />{walkRow.baby}</> : null}
                          {walkRow.vacant ? <><i className="swatch swatch-vacant" />{walkRow.vacant}</> : null}
                        </p>
                      ) : null}
                      {walkPost ? (
                        <p className="walk-post">
                          <i className="tp-glyph" aria-hidden="true" />
                          <b>{postHintLabel(walkPost)}</b>·<span>vine {walkPost.vine} after post</span>
                        </p>
                      ) : null}
                    </div>
                    <div className="walk-mode-seg" role="group" aria-label="Walk mode">
                      <button type="button" aria-pressed={walkMode === "walk"} onClick={() => { setWalkMode("walk"); setFlagSaveOpen(false); }}>Walk</button>
                      <button type="button" aria-pressed={walkMode === "flag"} onClick={() => setWalkMode("flag")}>Flag</button>
                    </div>
                    {walkMode === "walk" ? (
                      <button type="button" className="walk-x" aria-label="Walk options" aria-expanded={popover === "walkmenu"} onClick={() => setPopover(popover === "walkmenu" ? null : "walkmenu")}><MoreHorizontal size={20} /></button>
                    ) : null}
                  </div>
                  {walkMode === "flag" ? (
                    <div className="flag-action-row">
                      <button type="button" className="flag-main-btn" onClick={flagCurrentPlant}>
                        <i className="swatch swatch-flag-dot" />Flag plant →
                      </button>
                      <button
                        type="button"
                        className="flag-unflag-btn"
                        disabled={!flagKeys.includes(cellKey(cursor.r, cursor.v))}
                        onClick={unflagCurrentPlant}
                      >
                        Unflag
                      </button>
                    </div>
                  ) : (
                    <div className="walk-tiles">
                      {(["live", "dead", "baby", "vacant"] as const).map((state) => (
                        <button key={state} type="button" className={`walk-tile tile-${state}`} disabled={!canMark || rowPhase === "done"} onClick={() => recordWalk(state)}>
                          <i className={`swatch swatch-${state}`} />
                          {STATE_LABEL[state]}
                        </button>
                      ))}
                    </div>
                  )}
                  <div className="walk-row3">
                    <button type="button" className="walk-prev" aria-label="Previous" onClick={prevWalk}><ArrowLeft size={20} /></button>
                    <div className="walk-dir" role="group" aria-label="Walk direction">
                      <button type="button" aria-pressed={walkDir < 0} aria-label="Walk left" onClick={() => { setWalkDir(-1); setRowPhase("along"); }}><ArrowLeft size={20} /></button>
                      <button type="button" aria-pressed={walkDir > 0} aria-label="Walk right" onClick={() => { setWalkDir(1); setRowPhase("along"); }}><ArrowRight size={20} /></button>
                    </div>
                    {walkMode === "flag" ? (
                      <button
                        type="button"
                        className="walk-save-report"
                        disabled={flagKeys.length === 0}
                        onClick={() => {
                          if (!flagTitle.trim()) setFlagTitle("");
                          setFlagSaveOpen(true);
                        }}
                      >
                        Save report
                      </button>
                    ) : walkHist.length > 0 ? (
                      <p className="walk-pill">
                        {lastMark ? (
                          <>
                            <i className={`swatch swatch-${lastMark.state}`} />
                            <span>Vine {lastMark.v}: {STATE_LABEL[lastMark.state]}</span>
                          </>
                        ) : null}
                        <button type="button" onClick={undoWalk}>Undo</button>
                      </p>
                    ) : null}
                    <button type="button" className={`walk-skip${walkMode === "flag" || lastMark ? "" : " is-wide"}`} onClick={skipWalk}>
                      {skipLabel}{rowPhase === "done" ? "" : " →"}
                    </button>
                  </div>
                </>
              )}
            </section>
          ) : null}
          {doc && areaEdit ? (
            <nav className="map-dock is-area" aria-label="Edit area">
              <button type="button" className="tool-main" aria-pressed={boxMode === "replace"} onClick={() => setBoxMode("replace")}>
                <span className="tool-ico"><SquareDashed size={18} />{selection.length ? <i className="tool-badge">{compactCount(selection.length)}</i> : null}</span>
                Box
              </button>
              <button type="button" className="tool-main" aria-pressed={boxMode === "add"} onClick={() => setBoxMode("add")}><SquarePlus size={18} />Add</button>
              <button type="button" className="tool-main" aria-pressed={boxMode === "cut"} onClick={() => setBoxMode("cut")}><Scissors size={18} />Cut</button>
              <button type="button" className="tool-main" disabled={areaHist.length === 0} onClick={() => {
                const prev = areaHist[areaHist.length - 1];
                if (!prev) return;
                setAreaHist((list) => list.slice(0, -1));
                setSelection(prev);
              }}><Undo2 size={18} />Undo</button>
              <button type="button" className="area-save" onClick={saveArea}>Save area</button>
            </nav>
          ) : null}
          {doc && tool !== "walk" && !areaEdit ? (
            <nav className={`map-dock${tool === "vine" || tool === "box" ? "" : " is-tool"}${tool === "mark" && selection.length > 0 ? " is-tight" : ""}`} aria-label="Map tools">
              {tool === "box" && boxMenu ? (
                <>
                  <BoxKeyButton pressed chips={true} marked={selection.length > 0} count={boxPlanted || selection.length} onArm={armBox} onChips={toggleBoxChips} />
                  <button type="button" className="tool-main" aria-pressed={boxMode === "cut"} onClick={() => setBoxMode("cut")}><Scissors size={18} />Cut</button>
                  <button type="button" className="tool-main" aria-pressed={boxMode === "add"} onClick={() => setBoxMode("add")}><SquarePlus size={18} />Add</button>
                  <button type="button" className="tool-main" aria-pressed={boxMode === "scatter"} onClick={() => setBoxMode("scatter")}>
                    <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true"><circle cx="5" cy="5" r="1.7" fill="currentColor" /><circle cx="13" cy="5" r="1.7" fill="currentColor" /><circle cx="5" cy="13" r="1.7" fill="currentColor" /><circle cx="13" cy="13" r="1.7" fill="currentColor" /></svg>
                    Scatter
                  </button>
                  <button type="button" className="tool-main" disabled={boxUndo === 0} onClick={undoBox}><Undo2 size={18} />Undo</button>
                  <button type="button" className="tool-main" onClick={clearMap}><Eraser size={18} />Clear</button>
                </>
              ) : null}
              {tool === "vine" || (tool === "box" && !boxMenu) ? (
                <>
                  <BoxKeyButton pressed={tool === "box"} marked={selection.length > 0} count={boxPlanted || selection.length} chips={false} onArm={armBox} onChips={toggleBoxChips} />
                  <button type="button" className="tool-main" aria-pressed={false} onClick={() => { setPopover(null); setBoxPick(null); setBulkUndo(null); setArmed(null); setTool("mark"); }}><Pencil size={18} />Mark</button>
                  <button type="button" className="tool-main" aria-pressed={false} onClick={beginWalk}><Footprints size={18} />Walk</button>
                  <button type="button" className="tool-main" aria-pressed={showValves || showVarietals || showCounts} onClick={() => {
                    setPopover(null);
                    setTool("view");
                  }}><Eye size={18} />View</button>
                  <button type="button" className="tool-main" aria-pressed={false} onClick={() => {
                    setPopover(null);
                    setBulkUndo(null);
                    if (!groupName.trim()) {
                      const first = groupKind === "varietal" ? varietalsNow[0] : valvesNow[0];
                      if (first) {
                        setGroupName(first.name);
                        setGroupColor(first.color);
                      }
                    }
                    setTool("group");
                  }}><Users size={18} />Group</button>
                  <button type="button" className="tool-main" onClick={clearMap}><Eraser size={18} />Clear</button>
                </>
              ) : null}
              {tool === "mark" && selection.length > 0 ? (
                <>
                  <DockClose label="Close mark" onClick={closeTool}><Pencil size={18} /></DockClose>
                  {PAINTS.map((state) => (
                    <button key={state} type="button" className={`dock-dot dot-${state}`} aria-label={STATE_LABEL[state]} aria-pressed={boxPick === state} disabled={!canMark} onClick={() => { setBoxPick(state); setMarkHold(false); }} />
                  ))}
                  <button type="button" className="dock-apply" disabled={!canMark || (!showMarkUndo && boxPick == null)} onClick={() => { if (showMarkUndo) undoMarked(); else markBox(); }}>
                    {showMarkUndo && markSnap ? `Undo ${compactCount(markSnap.count)}` : `Mark ${compactCount(boxCensus?.total ?? selection.length)}`}
                  </button>
                </>
              ) : null}
              {tool === "mark" && selection.length === 0 ? (
                <>
                  <DockClose label="Close mark" onClick={closeTool}><Pencil size={18} /></DockClose>
                  {PAINTS.map((state) => (
                    <button key={state} type="button" className={`dock-dot dot-${state}`} aria-label={STATE_LABEL[state]} aria-pressed={armed === state} disabled={!canMark} onClick={() => setArmed(state)} />
                  ))}
                  <button type="button" className="dock-icon dock-end" aria-label="Undo" onClick={() => { if (book.markUndo.length > 0) undoMarked(); else book.undo(); }} disabled={!book.editor || (book.markUndo.length === 0 && book.ops.length === 0)}><Undo2 size={18} /></button>
                </>
              ) : null}
              {tool === "group" && selection.length === 0 ? (
                <>
                  <DockClose label="Close group" onClick={closeTool}><Users size={18} /></DockClose>
                  <span className="dock-hint">Select vines first</span>
                  <button type="button" className="dock-apply dock-pulse" onClick={armBox}>Box</button>
                  <button type="button" className="dock-toggle" onClick={clearMap}>Clear</button>
                </>
              ) : null}
              {tool === "group" && selection.length > 0 ? (
                <>
                  <DockClose label="Close group" onClick={closeTool}><Users size={18} /></DockClose>
                  <button type="button" className="dock-toggle" onClick={() => openNewFromBox("valve")}>Valve</button>
                  <button type="button" className="dock-toggle" onClick={() => openNewFromBox("varietal")}>Varietal</button>
                  <button type="button" className="dock-toggle" onClick={openIssueFromBox}>Post issue</button>
                  <button type="button" className="dock-toggle" onClick={clearMap}>Clear</button>
                </>
              ) : null}
              {tool === "view" ? (
                <>
                  <DockClose label="Close view" onClick={() => { setShowValves(false); setShowVarietals(false); setShowCounts(false); closeTool(); }}><Eye size={18} /></DockClose>
                  <button type="button" className="dock-toggle" aria-pressed={showValves} onClick={() => setShowValves((on) => !on)}>Valves</button>
                  <button type="button" className="dock-toggle" aria-pressed={showVarietals} onClick={() => setShowVarietals((on) => !on)}>Varietals</button>
                  <button type="button" className="dock-toggle" aria-pressed={popover === "vartest"} onClick={() => setPopover(popover === "vartest" ? null : "vartest")}>Test</button>
                  <button type="button" className="dock-toggle" aria-pressed={sheet === "boxinfo"} onClick={() => { setInfoScope(null); setSheet("boxinfo"); }}>Info</button>
                  {selection.length > 0 ? (
                    <button type="button" className="dock-toggle" aria-pressed={sheet === "build"} onClick={() => setSheet("build")}>Build</button>
                  ) : null}
                  <button type="button" className="dock-toggle" onClick={clearMap}>Clear</button>
                </>
              ) : null}
              {tool === "edges" ? (
                <>
                  <DockClose label="Close edges" onClick={closeTool}><ArrowLeftRight size={18} /></DockClose>
                  <button type="button" className="dock-icon" aria-label="Undo" onClick={() => { if (previewEdges) setPreviewEdges(null); else book.undo(); }} disabled={!book.editor}><Undo2 size={18} /></button>
                  <button type="button" className="dock-go dock-end" aria-label="Save" disabled={!book.editor || !previewEdges} onClick={saveEdges}><Check size={18} /></button>
                </>
              ) : null}
            </nav>
          ) : null}
          {popover === "walkmenu" && cursor ? (
            <div className="fv-pop is-walkmenu" role="dialog" aria-label="Walk options">
              <button type="button" className="menu-row" onClick={() => { setNoteDraft(walkNotes[cellKey(cursor.r, cursor.v)] ?? ""); setPopover("note"); }}>Note</button>
              <div className="fv-seg" role="group" aria-label="Walk pattern">
                <button type="button" aria-pressed={snake} onClick={() => setSnake(true)}>Snake</button>
                <button type="button" aria-pressed={!snake} onClick={() => setSnake(false)}>Step</button>
              </div>
            </div>
          ) : null}
          {popover === "note" && cursor ? (
            <div className="fv-pop is-note" role="dialog" aria-label="Note">
              <label className="stack">
                <span className="field-label">Note for vine {cursor.v}</span>
                <input className="field-input" maxLength={80} value={noteDraft} onChange={(event) => setNoteDraft(event.target.value)} />
              </label>
              <button type="button" className="btn btn-primary" onClick={() => { setWalkNotes((notes) => ({ ...notes, [cellKey(cursor.r, cursor.v)]: noteDraft.trim() })); setPopover(null); }}>Keep</button>
            </div>
          ) : null}
          {popover === "vartest" && doc ? (
            <div className="fv-pop is-vartest" role="menu" aria-label="Varietal test">
              {varietalsNow.length === 0 ? <p>No varietal yet</p> : varietalsNow.map((item) => (
                <button key={item.id} type="button" className="menu-row" onClick={() => {
                  setSoilFocus({ zoneId: item.id, nonce: Date.now() });
                  setPopover(null);
                  setTab("soil");
                }}>
                  <i className="swatch" style={{ background: item.color }} />
                  {item.name}
                  <b>Test</b>
                </button>
              ))}
            </div>
          ) : null}
          {popover ? <button type="button" className="fv-scrim" aria-label="Close" onClick={() => setPopover(null)} /> : null}
        </div>
        <p id="map-keys" className="sr-only">Arrow keys move between vines. Enter marks the vine when Mark or Walk is on.</p>
        <p className="sr-only" aria-live="polite">{spoken}</p>
      </div>
      <div ref={pageScrollRef} className={tab === "apply" || tab === "soil" || tab === "stock" ? "tab-scroll" : "tab-scroll is-off"}>
      {tab === "apply" ? <NutrientScreen doc={doc} settings={viewSettings} bottles={book.bottles} onStock={book.setStock} onCommit={commit} today={today} onAddVarietal={() => openCreate("varietal")} focus={applyFocus} /> : null}
      {tab === "soil" && doc ? <SoilScreen doc={doc} fields={book.fields.filter((field) => !field.purgedAt)} settings={viewSettings} today={today} bottles={book.bottles} focus={soilFocus} onActive={book.selectField} onGap={(nutrient) => { setApplyFocus({ nutrient, nonce: Date.now() }); setTab("apply"); }} onPostLabor={(varietalId) => setLabelPost({ kind: "labor", varietalId: varietalId ?? "", valveId: "" })} onAddVarietal={() => openCreate("varietal")} onStartJar={(zoneId) => { setHomeSoilRun(ensureSoilRun(doc.id, zoneId, "jar", new Date().toISOString())); setTab("home"); }} onStartTest={(zoneId, test) => { setHomeSoilRun(ensureSoilRun(doc.id, zoneId, test, new Date().toISOString())); setTab("home"); }} /> : null}
      {tab === "soil" && !doc ? <SoilScreen doc={null} fields={[]} settings={viewSettings} today={today} onActive={book.selectField} onPostLabor={() => undefined} /> : null}
      {tab === "stock" ? <StockScreen bottles={book.bottles} onChange={book.setStock} /> : null}
      </div>
      <nav className="tabs" aria-label="Sections">
        {TABS.map((item) => (
          <button key={item.id} type="button" className="tab" aria-current={tab === item.id ? "page" : undefined} onClick={() => {
            if (areaEdit) {
              if (!areaEdit.id) setBoxCells(areaEdit.baseline);
              setSelection(priorSelection.current);
              setAreaEdit(null);
              setAreaHist([]);
              setTool("vine");
              setShowValves(overlayWas.current.valves);
              setShowVarietals(overlayWas.current.varietals);
              setHoldRoute(item.id === "data");
            }
            setTab(item.id);
          }}>
            <TabIcon name={item.id} />
            <span>{item.label}</span>
          </button>
        ))}
      </nav>

      {sheet === "wizard" && book.editor ? (
        <Wizard
          settings={viewSettings}
          onCancel={() => setSheet(null)}
          onCreate={(input) => {
            const created = withClimate(blankField({ ...input, id: crypto.randomUUID(), now: new Date().toISOString() }));
            const op: Op = { id: crypto.randomUUID(), fieldId: created.id, type: "field.create", doc: created, baseVersion: 0 };
            fail(commit(op));
            setSheet(null);
            setTab("field");
          }}
        />
      ) : null}
      {sheet === "newfield" && book.editor ? (
        <NewFieldSheet
          doc={doc}
          settings={viewSettings}
          onCancel={() => setSheet(null)}
          onCreate={(input) => {
            const created = withClimate(blankField({ ...input, id: crypto.randomUUID(), now: new Date().toISOString() }));
            const result = commit({ id: crypto.randomUUID(), fieldId: created.id, type: "field.create", doc: created, baseVersion: 0 });
            fail(result);
            setSheet(null);
            if (!result.ok) return;
            setTab("field");
          }}
        />
      ) : null}
      {sheet === "settings" ? (
        <SettingsPanel settings={book.settings} editor={book.editor} onClose={() => setSheet(null)} onSave={(next) => void book.updateSettings(next).then(() => setSheet(null))} />
      ) : null}
      {sheet === "vine" && doc && vine ? (
        <VineSheet
          doc={doc}
          cell={vine}
          editor={canMark}
          today={today}
          onClose={() => setSheet(null)}
          onState={(state) => { paintKeys([cellKey(vine.r, vine.v)], state); }}
          onSaveNote={(noteText) => {
            const ids = cellIds(doc, vine.r, vine.v);
            const log = {
              id: crypto.randomUUID(),
              kind: "event" as const,
              date: today,
              scope: "vines" as const,
              varietalId: ids.varietalId,
              valveId: ids.valveId,
              cells: [{ r: vine.r, v: vine.v }],
              note: noteText,
              photos: [],
              pest: "",
              pestOther: "",
              severityMode: "" as const,
              incidencePct: null,
              severityPct: null,
              scale: null,
              replant: "" as const,
            };
            const result = commit({ id: crypto.randomUUID(), fieldId: doc.id, type: "scout.upsert", baseVersion: doc.version, log });
            fail(result);
            if (result.ok) setNotice(`Saved note on Row ${vine.r} · Vine ${vine.v}`);
          }}
          onDeleteNote={(logId) => {
            const result = commit({ id: crypto.randomUUID(), fieldId: doc.id, type: "scout.delete", baseVersion: doc.version, logId });
            fail(result);
          }}
          onShowGroupOnMap={(kind, id) => showKeysOnMap(entityKeys(doc, kind, id), kind === "valve" ? { showValves: true } : { showVarietals: true })}
          onOpenWater={() => {
            const valveId = doc.valveIds[(vine.r - 1) * doc.vinesPerRow + (vine.v - 1)] ?? "";
            setWaterValve(valveId || null);
            setSheet("water");
          }}
          onPostIssue={(note) => {
            const ids = cellIds(doc, vine.r, vine.v);
            setLabelPost({ kind: "issue", varietalId: ids.varietalId, valveId: ids.valveId, row: vine.r, vine: vine.v, label: `Row ${vine.r} · Vine ${vine.v}`, note });
          }}
          onToggleFlag={(label, raise) => {
            const ids = cellIds(doc, vine.r, vine.v);
            const log = {
              id: crypto.randomUUID(),
              kind: "watch" as const,
              date: today,
              scope: "vines" as const,
              varietalId: ids.varietalId,
              valveId: ids.valveId,
              cells: [{ r: vine.r, v: vine.v }],
              note: raise ? `${label} raised` : `${label} cleared`,
              photos: [],
              pest: "",
              pestOther: raise ? `flag:${label}` : `flag:${label}:off`,
              severityMode: "" as const,
              incidencePct: null,
              severityPct: null,
              scale: null,
              replant: "" as const,
              title: raise ? `${label} raised` : `${label} cleared`,
            };
            fail(commit({ id: crypto.randomUUID(), fieldId: doc.id, type: "scout.upsert", baseVersion: doc.version, log }));
          }}
        />
      ) : null}
      {sheet === "edges" && doc ? (
        <EdgesSheet
          doc={doc}
          editor={book.editor}
          preview={previewEdges}
          onPreview={setPreviewEdges}
          onClose={() => { setPreviewEdges(null); setSheet(null); }}
          onSavePreview={() => {
            if (!previewEdges) return;
            const rows = previewEdges.flatMap((edge, index) => {
              const before = doc.edges[index];
              if (before.start === edge.start && before.end === edge.end) return [];
              return [{ row: index + 1, before, after: edge }];
            });
            if (rows.length) {
              const op: Op = { id: crypto.randomUUID(), fieldId: doc.id, type: "edges", baseVersion: doc.version, rows };
              fail(commit(op));
            }
            setPreviewEdges(null);
          }}
          onEdge={(row, patch) => {
            const before = doc.edges[row - 1];
            const after = { ...before, ...patch };
            const op: Op = { id: crypto.randomUUID(), fieldId: doc.id, type: "edges", baseVersion: doc.version, rows: [{ row, before, after }] };
            const result = commit(op);
            return result.ok ? null : result.reason ?? "Not saved";
          }}
        />
      ) : null}
      {sheet === "weather" && doc ? (
        <WeatherSheet
          doc={doc}
          editor={book.editor}
          settings={viewSettings}
          today={today}
          hour={hour}
          days={resolvedWeather}
          currentF={weather.snapshot?.currentF ?? null}
          stations={weather.snapshot?.stations ?? []}
          label={weather.snapshot?.label ?? ""}
          note={weather.note}
          loading={weather.loading}
          onClose={() => setSheet(null)}
          onRefresh={weather.refresh}
          onOp={(op) => commit(op)}
        />
      ) : null}
      {sheet === "water" && doc ? (
        <WaterSheet
          doc={doc}
          editor={book.editor}
          settings={viewSettings}
          focusValveId={waterValve}
          days={waterDays}
          weatherNote={weatherNote}
          startRecord={waterRecord}
          onClose={() => { setWaterRecord(false); setSheet(null); }}
          onOp={(op) => commit(op)}
        />
      ) : null}
      {sheet === "count" && doc ? <CountSheet doc={doc} keys={selection} settings={book.settings} onClose={() => setSheet(null)} /> : null}
      {sheet === "build" && doc && selection.length > 0 ? (
        <BuildSheet
          doc={doc}
          keys={selection}
          today={today}
          settings={book.settings}
          onClose={() => setSheet(null)}
          onDownload={(name, body) => download(name, body, "text/csv;charset=utf-8")}
        />
      ) : null}
      {sheet === "boxinfo" && doc ? (
        <InfoSheet doc={doc} keys={selection} today={today} settings={book.settings} only={infoScope ?? undefined} onClose={() => { setInfoScope(null); setSheet(null); }} />
      ) : null}
      {labelTap && doc ? (
        <LabelTapCard
          doc={doc}
          tap={labelTap}
          today={today}
          onClose={() => setLabelTap(null)}
          onInfo={(kind, id, name) => { setInfoScope({ kind, id, name }); setSheet("boxinfo"); }}
          onLogRun={(id) => { setWaterValve(id); setWaterRecord(true); setSheet("water"); }}
          onLabor={(varietalId) => setLabelPost({ kind: "labor", varietalId, valveId: "" })}
          onIssue={(varietalId, valveId) => setLabelPost({ kind: "issue", varietalId, valveId })}
          onTest={(varietalId) => {
            setSoilFocus({ zoneId: varietalId, nonce: Date.now() });
            setLabelTap(null);
            setTab("soil");
          }}
          onDelete={(id, name) => setDropVarietal({ id, name })}
        />
      ) : null}
      {dropVarietal && doc ? (
        <Confirm
          title={`Delete ${dropVarietal.name}?`}
          body="Its vines become unassigned. It leaves Data, Apply and Soil."
          confirm="Delete"
          onCancel={() => setDropVarietal(null)}
          onConfirm={() => {
            const result = commit({ id: crypto.randomUUID(), fieldId: doc.id, type: "entity.delete", kind: "varietal", entityId: dropVarietal.id, baseVersion: doc.version });
            fail(result);
            setDropVarietal(null);
          }}
        />
      ) : null}
      {labelPost?.kind === "labor" && doc ? (
        <PostLaborSheet doc={doc} today={today} editor={book.editor} signedIn={!!book.user} personName={book.user ? personLabel(book.user.displayName ?? "", book.user.primaryEmail ?? "") : "Me"} varietalId={labelPost.varietalId}
          onBack={() => setLabelPost(null)} onSaved={() => setLabelPost(null)} onCommit={commit} />
      ) : null}
      {labelPost?.kind === "issue" && doc ? (
        <NewIssueSheet doc={doc} today={today} editor={book.editor} signedIn={!!book.user}
          initialVarietalId={labelPost.varietalId} initialValveId={labelPost.valveId}
          place={labelPost.label} row={labelPost.row} vine={labelPost.vine} initialNote={labelPost.note}
          onClose={() => setLabelPost(null)} onSaved={() => setLabelPost(null)} onCommit={commit} />
      ) : null}
      {signOutAsk ? (
        <Confirm
          title="Changes are still waiting"
          body="They stay on this phone. Sign in again to send them. Nothing is thrown away."
          confirm="Sign out"
          onCancel={() => setSignOutAsk(false)}
          onConfirm={() => {
            setSignOutAsk(false);
            clearDeviceUser();
            void signOut("/login");
          }}
        />
      ) : null}
      {sheet === "pending" ? (
        <PendingSheet
          ops={book.ops.map((op) => ({ id: op.id, summary: summarizeOp(op) }))}
          rejected={book.rejected}
          paused={book.paused}
          reason="A change was refused. It is still listed here."
          labels={(id) => book.ops.find((op) => op.id === id) ? summarizeOp(book.ops.find((op) => op.id === id)!) : id}
          onRetry={book.retrySync}
          onDiscard={() => void book.discardPending()}
          onDismiss={book.dismissRejected}
          sourceLabel={rejectedSource}
          applyTarget={doc && !doc.deletedAt && book.editor ? { name: doc.name } : null}
          onApplyHere={applyRejectedHere}
          onClose={() => setSheet(null)}
        />
      ) : null}
      {sheet === "tools" ? (
        <Sheet title="Tools" onClose={() => setSheet(null)} backOnly>
          <button type="button" className="card is-nav" onClick={() => { setTool("edges"); setSheet(null); }}>
            <Scan size={24} /><span><strong>Edges</strong><span className="t-caption">Move the first and last vine of each row</span></span>
          </button>
          <button type="button" className="card is-nav" onClick={() => { setTool("group"); setSheet(null); }}>
            <Wrench size={24} /><span><strong>Group</strong><span className="t-caption">Put a valve or a varietal on the vines you select</span></span>
          </button>
        </Sheet>
      ) : null}
      {sheet === "key" ? (
        <Sheet title="Key" short onClose={() => setSheet(null)} backOnly>
          {PAINTS.map((state) => (
            <p key={state} className="spread"><span><i className={`swatch swatch-${state}`} /> {STATE_LABEL[state]}</span></p>
          ))}
          <p className="t-caption">Empty is one hollow ring, including spots past the posts. Not counted is a vine spot left out of vine counts and acreage.</p>
        </Sheet>
      ) : null}
      {sheet === "states" && book.editor ? (
        <Sheet
          title={tool === "mark" ? "State" : "Set state"}
          short
          onClose={() => setSheet(null)}
          footer={
            <>
              <button type="button" className="btn btn-ghost btn-lg" onClick={() => setSheet(null)}>Back</button>
              <button type="button" className="btn btn-primary btn-lg" disabled={tool !== "mark" && selection.length === 0} onClick={() => { if (tool !== "mark") paintKeys(selection, armed); setSheet(null); }}>Save</button>
            </>
          }
        >
          <div className="seg-grid">
            {PAINTS.map((state) => (
              <button key={state} type="button" aria-pressed={armed === state} className={armed === state ? "on" : ""} onClick={() => setArmed(state)}>
                <i className={`swatch swatch-${state}`} />{STATE_LABEL[state]}
              </button>
            ))}
          </div>
        </Sheet>
      ) : null}
      {sheet === "groupform" && doc ? (
        <Sheet
          title="Group"
          onClose={() => setSheet(null)}
          footer={
            <>
              <button type="button" className="btn btn-ghost btn-lg" onClick={() => setSheet(null)}>Back</button>
              <button type="button" className="btn btn-primary btn-lg" onClick={() => saveGroup()}>Save</button>
            </>
          }
        >
          <div className="seg">
            <button type="button" aria-pressed={groupKind === "valve"} className={groupKind === "valve" ? "on" : ""} onClick={() => setGroupKind("valve")}>Valve</button>
            <button type="button" aria-pressed={groupKind === "varietal"} className={groupKind === "varietal" ? "on" : ""} onClick={() => setGroupKind("varietal")}>Varietal</button>
          </div>
          <label className="stack">
            <span className="field-label">Name</span>
            <input className="field-input" maxLength={40} value={groupName} onChange={(event) => setGroupName(event.target.value)} />
          </label>
          <ul className="plain">
            {(groupKind === "valve" ? activeValves(doc) : activeVarietals(doc)).map((item) => (
              <li key={item.id}><button type="button" className="card is-nav" onClick={() => setGroupName(item.name)}>{item.name}</button></li>
            ))}
          </ul>
          <div className="color-row" role="group" aria-label="Outline color">
            {CAT_COLORS.map((swatch, index) => (
              <button key={swatch} type="button" className={groupColor === swatch ? "on" : ""} style={{ background: swatch }} aria-pressed={groupColor === swatch} aria-label={`Color ${index + 1}`} onClick={() => setGroupColor(swatch)} />
            ))}
          </div>
        </Sheet>
      ) : null}
      {sheet === "export" && doc ? (
        <Sheet title="Export and import" onClose={() => setSheet(null)} backOnly>
          <button type="button" className="card is-nav" onClick={exportJson}>Export JSON</button>
          <button type="button" className="card is-nav" onClick={() => download(`${doc.name}.csv`, fieldToCsv(doc), "text/csv")}>Export CSV</button>
          <button type="button" className="card is-nav" onClick={() => fileRef.current?.click()}>Import</button>
        </Sheet>
      ) : null}
      {doc && sheet === "report" ? (
        <ReportSheet doc={doc} settings={viewSettings} today={today} gdd={gdd?.total ?? null} onClose={() => setSheet(null)} />
      ) : null}
      {doc && sheet === "season" ? <SeasonMenu onClose={() => setSheet(null)} onOpen={setSheet} /> : null}
      {doc && sheet === "varietals" ? <VarietalSheet doc={doc} editor={book.editor} onClose={() => setSheet(null)} onOp={(op) => { const result = commit(op); fail(result); return result; }} /> : null}
      {doc && sheet === "phenology" ? <PhenologySheet doc={doc} editor={book.editor} today={today} onClose={() => setSheet(null)} onOp={(op) => { const result = commit(op); fail(result); return result; }} /> : null}
      {doc && sheet === "ripeness" ? <RipenessSheet doc={doc} editor={book.editor} today={today} seedDate={seedDate ?? undefined} onClose={() => { setSheet(null); setSeedDate(null); }} onOp={(op) => { const result = commit(op); fail(result); return result; }} /> : null}
      {doc && sheet === "harvest" ? <HarvestSheet doc={doc} editor={book.editor} today={today} onClose={() => setSheet(null)} onOp={(op) => { const result = commit(op); fail(result); return result; }} /> : null}
      {doc && sheet === "logs" ? (
        <LogSheet
          doc={doc}
          editor={book.editor}
          today={today}
          seedDate={seedDate ?? undefined}
          cells={logCells.length ? logCells : selection.flatMap((key) => { const cell = parseCellKey(key); return cell ? [cell] : []; })}
          onClose={() => { setSheet(null); setSeedDate(null); }}
          onOp={(op) => { const result = commit(op); fail(result); return result; }}
        />
      ) : null}
      {doc && sheet === "logbook" ? (
        <LogSheet
          records
          doc={doc}
          editor={book.editor}
          today={today}
          cells={[]}
          onClose={() => setSheet(null)}
          onOp={(op) => { const result = commit(op); fail(result); return result; }}
        />
      ) : null}
      {doc && sheet === "soil" ? <SoilSheet doc={doc} editor={book.editor} today={today} onClose={() => setSheet(null)} onOp={(op) => { const result = commit(op); fail(result); return result; }} /> : null}
      {doc && sheet === "laborbook" ? (
        <LaborBook
          doc={doc}
          settings={viewSettings}
          today={today}
          editor={book.editor}
          onClose={() => setSheet(null)}
          onDelete={(entryId) => {
            const result = commit({ id: crypto.randomUUID(), fieldId: doc.id, type: "labor.delete", baseVersion: doc.version, entryId });
            fail(result);
            if (result.ok) { setNoticeUndo(true); setNotice("Hours removed"); }
          }}
        />
      ) : null}
      {doc && sheet === "sprays" ? (
        <SprayDiary doc={doc} editor={book.editor} days={resolvedWeather} onClose={() => setSheet(null)} onOp={(op) => { const result = commit(op); fail(result); return result; }} />
      ) : null}
      {doc && compose ? (
        <AddSheet
          doc={doc}
          date={compose.date}
          kind={compose.kind}
          editor={book.editor}
          onClose={() => setCompose(null)}
          cells={selection.flatMap((key) => { const cell = parseCellKey(key); return cell ? [cell] : []; })}
          onOp={(op) => { const result = commit(op); fail(result); return result; }}
          onLog={() => { const date = compose.date; setCompose(null); openQuick("log", date); }}
          onRipeness={() => { const date = compose.date; setCompose(null); openQuick("ripeness", date); }}
        />
      ) : null}
      {sheet === "info" && doc ? (
        <FieldInfo
          doc={doc}
          editor={book.editor}
          settings={viewSettings}
          onClose={() => setSheet(null)}
          onMeta={(patch) => {
            const op: Op = { id: crypto.randomUUID(), fieldId: doc.id, type: "field.meta", baseVersion: doc.version, patch };
            const result = commit(op);
            fail(result);
            return result;
          }}
          onPoint={(point) => {
            const op: Op = { id: crypto.randomUUID(), fieldId: doc.id, type: "weather.point", baseVersion: doc.version, point };
            const result = commit(op);
            fail(result);
            return result;
          }}
          onClimate={() => {
            const next = withClimate({ ...doc });
            fail(commit({
              id: crypto.randomUUID(),
              fieldId: doc.id,
              type: "weather.prefs",
              baseVersion: doc.version,
              gddMode: doc.weatherBook.gddMode,
              gddModified: doc.weatherBook.gddModified,
              budBreak: doc.weatherBook.budBreak,
              stageMode: doc.weatherBook.stageMode,
              thresholds: next.weatherBook.thresholds,
              winklerContext: next.weatherBook.winklerContext,
            }));
            fail(commit({
              id: crypto.randomUUID(),
              fieldId: doc.id,
              type: "water.prefs",
              baseVersion: doc.version,
              prefs: next.water,
            }));
          }}
          onContext={(winklerContext) => {
            fail(commit({
              id: crypto.randomUUID(),
              fieldId: doc.id,
              type: "weather.prefs",
              baseVersion: doc.version,
              gddMode: doc.weatherBook.gddMode,
              gddModified: doc.weatherBook.gddModified,
              budBreak: doc.weatherBook.budBreak,
              stageMode: doc.weatherBook.stageMode,
              thresholds: doc.weatherBook.thresholds,
              winklerContext,
            }));
          }}
          onDelete={() => {
            const op: Op = { id: crypto.randomUUID(), fieldId: doc.id, type: "field.delete", baseVersion: doc.version };
            fail(commit(op));
            setSheet(null);
          }}
          boxDrawn={selection.length > 0}
          onCount={() => (selection.length > 0 ? (setInfoScope(null), setSheet("boxinfo")) : setSheet("count"))}
        />
      ) : null}
      {sheet === "switcher" ? (
        <Sheet title="Vineyards" onClose={() => setSheet(null)} backOnly>
          {book.realFields.length === 0 ? <p className="note">No field of your own yet.</p> : (
            <VineyardList
              fields={book.realFields}
              settings={viewSettings}
              activeId={doc?.id ?? ""}
              onPick={(id) => { book.selectField(id); setSheet(null); }}
            />
          )}
          {book.editor ? <button type="button" className="btn btn-primary btn-lg" onClick={() => setSheet("newfield")}>New field</button> : null}
        </Sheet>
      ) : null}
      {sheet === "history" && doc ? (
        <HistorySheet
          fieldId={doc.id}
          timezone={zone}
          pending={book.ops.filter((op) => op.fieldId === doc.id).map((op) => summarizeOp(op))}
          rows={history}
          onOpen={() => {
            void fieldHistory({ data: doc.id }).then(setHistory).catch(() => setHistory([]));
          }}
          onClose={() => setSheet(null)}
        />
      ) : null}
      {sheet === "trash" ? (
        <Sheet title="Trash" onClose={() => setSheet(null)} backOnly>
          {book.trash.length === 0 ? (
            <div className="empty">
              <Trash2 size={48} strokeWidth={1.75} aria-hidden="true" />
              <h3>Trash is empty</h3>
              <p>Deleted fields stay here until you restore them or delete them forever.</p>
            </div>
          ) : book.trash.map((field) => (
            <article key={field.id} className="rowcard">
              <strong>{field.name}</strong>
              <span className="t-caption">Field · {field.deletedAt ? formatDay(field.deletedAt.slice(0, 10)) : "Deleted"}</span>
              {book.editor ? (
                <div className="spread">
                  <button type="button" className="btn secondary" onClick={() => fail(commit({ id: crypto.randomUUID(), fieldId: field.id, type: "field.restore", baseVersion: field.version }))}>
                    Restore
                  </button>
                  <button type="button" className="btn btn-destructive" onClick={() => setPurgeId(field.id)}>Delete forever</button>
                </div>
              ) : null}
            </article>
          ))}
          {purgeId ? (
            <Confirm
              title="Delete forever?"
              body="This removes the field and its records. It cannot be undone."
              confirm="Delete forever"
              onCancel={() => setPurgeId(null)}
              onConfirm={() => {
                const field = book.trash.find((item) => item.id === purgeId);
                setPurgeId(null);
                if (!field) return;
                fail(commit({ id: crypto.randomUUID(), fieldId: field.id, type: "field.purge", baseVersion: field.version }));
              }}
            />
          ) : null}
        </Sheet>
      ) : null}
      {sheet === "account" ? (
        <Sheet title="Account" onClose={() => setSheet(null)} backOnly>
          {book.user ? (
            <>
              <p>{personLabel(book.user.displayName ?? "", book.user.primaryEmail ?? "")}</p>
              {book.roleReady && book.role ? <p className="note">{ROLE_LABEL[book.role]}</p> : null}
              {book.admin ? (
                <PeopleEditor
                  members={book.members}
                  invites={book.invites}
                  onNotice={setNotice}
                  onRefresh={() => void book.refreshMembers()}
                />
              ) : (
                <p className="note">An admin adds people by email and sets Viewer, Editor, or Admin.</p>
              )}
              {book.user && !gate ? (
                <button type="button" className="btn secondary" onClick={() => {
                  if (waitingChangeCount(book.ops, book.fields) > 0) setSignOutAsk(true);
                  else {
                    clearDeviceUser();
                    void signOut("/login");
                  }
                }}>
                  Sign out
                </button>
              ) : null}
            </>
          ) : (
            <div className="stack">
              <p className="note">Sign in to save. The first person in becomes the admin.</p>
              {GROK_PROVIDERS.map((provider) => (
                <button
                  key={provider.providerId}
                  type="button"
                  className="btn btn-primary btn-lg"
                  onClick={() => void signIn(provider.providerId, { callbackURL: "/" })}
                >
                  Continue with {provider.label}
                </button>
              ))}
            </div>
          )}
        </Sheet>
      ) : null}
      <input
        ref={fileRef}
        type="file"
        accept="application/json,text/csv,.json,.csv"
        hidden
        suppressHydrationWarning
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (!file || !book.editor) return;
          void file.text().then((text) => {
            const now = new Date().toISOString();
            const csv = file.name.endsWith(".csv") || text.startsWith("fieldview,");
            if (!csv) {
              try {
                const raw = JSON.parse(text) as unknown;
                if (raw && typeof raw === "object" && "plotSize" in raw && Array.isArray((raw as { marks?: unknown }).marks)) {
                  const imported = fromTransfer(raw, { id: crypto.randomUUID(), now });
                  imported.version = 0;
                  const op: Op = { id: crypto.randomUUID(), fieldId: imported.id, type: "field.create", doc: imported, baseVersion: 0, proofKind: "import" };
                  fail(commit(op));
                  book.selectField(imported.id);
                  setSheet(null);
                  return;
                }
              } catch (err) {
                setNotice(err instanceof Error ? err.message : "That field could not be read.");
                return;
              }
            }
            const parsed = csv
              ? fieldFromCsv(text, crypto.randomUUID(), now)
              : fieldFromJson(text, now);
            if (!parsed.ok) {
              setNotice(parsed.reason);
              return;
            }
            const imported = { ...parsed.doc, id: crypto.randomUUID(), version: 0 };
            const op: Op = { id: crypto.randomUUID(), fieldId: imported.id, type: "field.create", doc: imported, baseVersion: 0, proofKind: "import" };
            fail(commit(op));
            book.selectField(imported.id);
            setSheet(null);
          });
        }}
      />
    </main>
    <WarnSheet />
    </WarnProvider>
  );
}

function FieldNameHit({ doc, editor, statusText, open, onToggle, offline, waiting, syncShort, onPending }: {
  doc: FieldDoc | null;
  editor: boolean;
  statusText: string;
  open: boolean;
  onToggle: () => void;
  offline: boolean;
  waiting: boolean;
  syncShort: string;
  onPending: () => void;
}) {
  const warning = topWarning(useWarn().active);
  const base = doc ? `${doc.name}. ${editor ? statusText : `View only. ${statusText}`}` : "No field";
  return (
    <button
      type="button"
      className="fv-hit fv-fieldhit"
      aria-expanded={open}
      aria-label={warning ? `${base}. ${warning.title} ${warning.when}` : base}
      onClick={onToggle}
    >
      <span className={`fv-cap fv-fieldcap${open ? " is-on" : ""}`}>
        {warning ? <i className="fx-wdot" aria-hidden="true" /> : null}
        <span className="fv-fname">{doc ? doc.name : "No field"}</span>
        <ChevronDown size={16} aria-hidden="true" />
        <i className="fv-div" aria-hidden="true" />
        <span
          className={`fv-sync${offline ? " is-offline" : waiting ? " is-waiting" : ""}`}
          role="button"
          tabIndex={0}
          onClick={(event) => { event.stopPropagation(); event.preventDefault(); onPending(); }}
          onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.stopPropagation(); event.preventDefault(); onPending(); } }}
        >
          {editor ? null : <Lock size={14} aria-hidden="true" />}
          <i className="led" />
          {syncShort}
        </span>
      </span>
    </button>
  );
}

function MapFrostNote({ hidden }: { hidden: boolean }) {
  const warn = useWarn();
  const finding = topFrost(warn.active);
  const show = !!finding && !hidden;
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const frame = ref.current?.closest(".map-frame");
    if (!frame || !show) return;
    frame.classList.add("has-wnote");
    return () => frame.classList.remove("has-wnote");
  }, [show]);
  if (!show || !finding) return <div ref={ref} hidden />;
  return (
    <div ref={ref} className="fx-wmapnote">
      <WarnLine finding={finding} compact onOpen={() => warn.open(finding.key)} />
    </div>
  );
}

function LabelTapCard({ doc, tap, today, onClose, onInfo, onLogRun, onLabor, onIssue, onTest, onDelete }: {
  doc: FieldDoc;
  tap: { kind: "valve" | "varietal"; id: string; at: LabelAnchor };
  today: string;
  onClose: () => void;
  onInfo: (kind: "valve" | "varietal", id: string, name: string) => void;
  onLogRun: (id: string) => void;
  onLabor: (varietalId: string) => void;
  onIssue: (varietalId: string, valveId: string) => void;
  onTest: (varietalId: string) => void;
  onDelete: (varietalId: string, name: string) => void;
}) {
  const warn = useWarn();
  const valve = tap.kind === "valve";
  const item = (valve ? activeValves(doc) : activeVarietals(doc)).find((row) => row.id === tap.id);
  if (!item) return null;
  const name = item.name || (valve ? "Valve" : "Varietal");
  const soon = valve ? topSoon(warn.active, today) : null;
  const info = { label: "Info", onClick: () => onInfo(tap.kind, item.id, name) };
  const menu = valve
    ? [info, { label: "Log run", onClick: () => onLogRun(item.id) }, { label: "Post issue", onClick: () => onIssue("", item.id) }]
    : [info, { label: "Post labor", onClick: () => onLabor(item.id) }, { label: "Post issue", onClick: () => onIssue(item.id, "") }, { label: "Test", onClick: () => onTest(item.id) }, { label: "Delete varietal", onClick: () => onDelete(item.id, name) }];
  return (
    <LabelPopover
      key={`${tap.kind}:${item.id}`}
      name={name}
      color={item.color || "var(--gold)"}
      at={tap.at}
      onClose={onClose}
      note={soon ? { finding: soon, onOpen: () => { onClose(); warn.open(soon.key); } } : undefined}
      actions={menu}
    />
  );
}

function VineyardList({
  fields,
  settings,
  activeId,
  onPick,
}: {
  fields: FieldDoc[];
  settings: BookSettings;
  activeId: string;
  onPick: (id: string) => void;
}) {
  const groups = new Map<string, FieldDoc[]>();
  for (const field of fields) {
    const name = propertyLabel(field);
    const list = groups.get(name) ?? [];
    list.push(field);
    groups.set(name, list);
  }
  const active = fields.find((field) => field.id === activeId);
  const [open, setOpen] = useState(active ? propertyLabel(active) : ([...groups.keys()][0] ?? ""));
  const many = groups.size > 1;
  return (
    <div className="stack">
      {[...groups.entries()].map(([name, rows]) => {
        const shown = !many || open === name;
        return (
          <div key={name}>
            <button
              type="button"
              className="card is-nav"
              aria-expanded={shown}
              onClick={() => setOpen(shown && many ? "" : name)}
            >
              <span>
                <strong>{name}</strong>
                <span className="t-caption">{rows.length === 1 ? "1 field" : `${rows.length} fields`}</span>
              </span>
            </button>
            {shown ? (
              <ul className="plain nest">
                {rows.map((field) => (
                  <li key={field.id}>
                    <button
                      type="button"
                      className={field.id === activeId ? "card is-nav on" : "card is-nav"}
                      aria-current={field.id === activeId ? "true" : undefined}
                      onClick={() => onPick(field.id)}
                    >
                      <span>
                        <strong>{field.name}</strong>
                        <span className="t-caption">{fieldSummary(field, settings)}</span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}

function FieldInfo({
  doc,
  editor,
  settings,
  onClose,
  onMeta,
  onPoint,
  onClimate,
  onContext,
  onDelete,
  onCount,
  boxDrawn,
}: {
  doc: FieldDoc;
  editor: boolean;
  settings: BookSettings;
  onClose: () => void;
  onMeta: (patch: MetaPatch) => { ok: boolean; reason?: string };
  onPoint: (point: WeatherPoint) => { ok: boolean; reason?: string };
  onClimate: () => void;
  onContext: (note: string) => void;
  onDelete: () => void;
  onCount: () => void;
  boxDrawn?: boolean;
}) {
  const [name, setName] = useState(doc.name);
  const [property, setProperty] = useState(doc.property ?? "");
  const [place, setPlace] = useState<PlaceDraft>({
    lat: doc.lat == null ? "" : String(doc.lat),
    lon: doc.lon == null ? "" : String(doc.lon),
    zip: doc.weatherZip ?? "",
    elevation: doc.elevationFt == null ? "" : String(doc.elevationFt),
    timezone: doc.timezone,
    stationId: doc.weatherPoint.kind === "azmet" ? doc.weatherPoint.id : "",
  });
  const [override, setOverride] = useState(doc.acresOverride == null ? "" : String(doc.acresOverride));
  const [context, setContext] = useState(doc.weatherBook.winklerContext);
  const [askTrash, setAskTrash] = useState(false);
  const shown = fieldSummary(doc, settings);
  const savePlace = () => {
    const elevation = place.elevation.trim() === "" ? null : Number(place.elevation);
    const result = onMeta({
      weatherZip: place.zip.trim() ? place.zip.trim() : null,
      lat: place.lat.trim() ? Number(place.lat) : null,
      lon: place.lon.trim() ? Number(place.lon) : null,
      elevationFt: elevation,
      timezone: place.timezone.trim(),
    });
    if (!result.ok) return;
    const point: WeatherPoint = place.stationId ? { kind: "azmet", id: place.stationId } : { kind: "grid" };
    onPoint(point);
  };
  return (
    <Sheet
      title="Field details"
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn btn-ghost btn-lg" onClick={onClose}>Back</button>
          {editor ? <button type="button" className="btn btn-primary btn-lg" onClick={() => { onMeta({ name, property }); savePlace(); onContext(context); onMeta({ acresOverride: override.trim() === "" ? null : Number(override) }); }}>Save</button> : null}
        </>
      }
    >
      <p className="t-caption">Kept apart from the fields you add.</p>
      <article className="rowcard">
        <strong>{shown}</strong>
        <button type="button" className="btn secondary" onClick={onCount}>{boxDrawn ? "Box info" : "Count field"}</button>
      </article>
      <article className="card">
        <h3 className="section">Location</h3>
        <label className="stack">
          <span className="field-label">Name</span>
          <input className="field-input" maxLength={40} disabled={!editor} value={name} onChange={(event) => setName(event.target.value)} />
        </label>
        <label className="stack">
          <span className="field-label">Vineyard</span>
          <input className="field-input" maxLength={40} disabled={!editor} value={property} onChange={(event) => setProperty(event.target.value)} />
        </label>
        <PlaceFields draft={place} onChange={setPlace} disabled={!editor} />
      </article>
      {editor ? <button type="button" className="btn secondary" onClick={onClimate}>Reset frost, Kc, and Winkler from this site</button> : null}
      <label className="stack">
        <span className="field-label">Winkler context</span>
        <input
          className="field-input"
          maxLength={180}
          disabled={!editor}
          value={context}
          onChange={(event) => setContext(event.target.value)}
        />
      </label>
      <label className="stack">
        <span className="field-label">Acre override (blank uses the map)</span>
        <input className="field-input" inputMode="decimal" disabled={!editor} value={override} onChange={(event) => setOverride(event.target.value)} />
      </label>
      {doc.acresOverride != null ? <p className="note">Override. Every per-acre rate uses this number, not the map.</p> : <p className="note">Map acres skip Not counted spots. Empty spots still count.</p>}
      <p className="spread"><span className="t-caption">Rows</span><span>{doc.rows}</span></p>
      <p className="spread"><span className="t-caption">Vines per row</span><span>{doc.vinesPerRow}</span></p>
      {editor ? <button type="button" className="btn btn-destructive" onClick={() => setAskTrash(true)}><Trash2 size={18} aria-hidden="true" />Move to trash</button> : null}
      {askTrash ? (
        <Confirm
          title="Move this field to trash?"
          body="You can restore it from Trash. Delete forever is a separate step."
          confirm="Move to trash"
          onCancel={() => setAskTrash(false)}
          onConfirm={() => { setAskTrash(false); onDelete(); }}
        />
      ) : null}
    </Sheet>
  );
}

function PeopleEditor({
  members,
  invites,
  onNotice,
  onRefresh,
}: {
  members: { user_id: string; role: string; display_name: string; email: string }[];
  invites: { email: string; role: string }[];
  onNotice: (message: string) => void;
  onRefresh: () => void;
}) {
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<BookRole>("viewer");
  const [ask, setAsk] = useState<string | null>(null);
  const done = (result: { ok: boolean; reason?: string }) => {
    if (!result.ok) onNotice(result.reason ?? "Not saved");
    else onRefresh();
  };
  return (
    <div className="stack">
      <h3 className="section">People</h3>
      <ul className="plain">
        {members.map((member) => (
          <li key={member.user_id} className="stack">
            <span>{personLabel(member.display_name, member.email)}</span>
            {member.email.includes("@") && !isHiddenMail(member.email) && personLabel(member.display_name, member.email) !== member.email ? <span className="t-caption">{member.email}</span> : null}
            <div className="spread">
              <select
                className="field-input"
                value={member.role}
                onChange={(event) => {
                  const next = event.target.value as BookRole;
                  void setMemberRole({ data: { userId: member.user_id, role: next } }).then(done);
                }}
              >
                {BOOK_ROLES.map((item) => <option key={item} value={item}>{ROLE_LABEL[item]}</option>)}
              </select>
              <button type="button" className="btn btn-destructive people-remove" onClick={() => setAsk(member.user_id)}><Trash2 size={18} aria-hidden="true" />Remove</button>
            </div>
          </li>
        ))}
      </ul>
      {invites.length ? (
        <>
          <h3 className="section">Waiting on sign-in</h3>
          <ul className="plain">
            {invites.map((invite) => (
              <li key={invite.email} className="spread">
                <span>{isHiddenMail(invite.email) ? "Invited person" : invite.email} · {ROLE_LABEL[invite.role as BookRole] ?? invite.role}</span>
                <button type="button" className="btn btn-destructive people-remove" onClick={() => setAsk(invite.email)}><Trash2 size={18} aria-hidden="true" />Remove</button>
              </li>
            ))}
          </ul>
        </>
      ) : null}
      <label className="stack">
        <span>Add by email</span>
        <input className="field-input" type="email" inputMode="email" autoComplete="off" value={email} onChange={(event) => setEmail(event.target.value)} />
      </label>
      <select className="field-input" value={role} onChange={(event) => setRole(event.target.value as BookRole)}>
        {BOOK_ROLES.map((item) => <option key={item} value={item}>{ROLE_LABEL[item]}</option>)}
      </select>
      <button
        type="button"
        className="btn"
        onClick={() => {
          void inviteMember({ data: { email, role } }).then((result) => {
            done(result);
            if (result.ok) setEmail("");
          });
        }}
      >
        Invite
      </button>
      <p className="note">They get this role the next time they sign in with Google. One admin always stays.</p>
      {ask ? (
        <Confirm
          title="Remove access?"
          body="This person loses the book. One Admin always stays."
          confirm="Remove"
          onCancel={() => setAsk(null)}
          onConfirm={() => {
            const id = ask;
            setAsk(null);
            if (id.includes("@")) void removeAccess({ data: { email: id } }).then(done);
            else void removeAccess({ data: { userId: id } }).then(done);
          }}
        />
      ) : null}
    </div>
  );
}

function MorePage({ admin, editor, pending, onOpen }: { admin: boolean; editor: boolean; pending: number; onOpen: (id: string) => void }) {
  const row = (id: string, title: string, caption: string) => (
    <button key={id} type="button" className="card is-nav" onClick={() => onOpen(id)}>
      <MoreGlyph id={id} />
      <span><strong>{title}</strong><span className="t-caption">{caption}</span></span>
    </button>
  );
  return (
    <section className="page" aria-label="More">
      <h2 className="page-title">More</h2>
      <p className="t-eyebrow group-label">Records</p>
      {row("ripeness", "Ripeness", "Samples and the Brix chart")}
      {row("phenology", "Phenology", "Bud break through harvest")}
      {row("harvest", "Harvest", "Picks and tons")}
      {row("logbook", "Logs", "Watch, disease, frost, replant, events")}
      {row("sprays", "Spray diary", "Products, wait times, scouting")}
      <p className="t-eyebrow group-label">Field</p>
      {row("info", "Field details", "Name, location, elevation")}
      {row("varietals", "Varietals", "One varietal per vine")}
      {row("expand", "Expand", "Add rows or vines")}
      {row("report", "Report", "Print this field or this season")}
      <p className="t-eyebrow group-label">Sync</p>
      {row("pending", "Pending changes", pending ? `${pending} ${pending === 1 ? "change" : "changes"} waiting` : "Nothing waiting")}
      {row("history", "History", "What changed")}
      {row("trash", "Trash", "Restore a field")}
      {editor || admin ? (
        <>
          <p className="t-eyebrow group-label">Admin</p>
          {editor ? row("settings", "Settings", "Units, season, reminders") : null}
          {editor ? row("export", "Export and import", "JSON and CSV") : null}
          {admin ? row("account", "Account and people", "Roles and access") : null}
        </>
      ) : null}
      <a className="card is-nav" href="/privacy"><Shield size={22} strokeWidth={1.75} aria-hidden="true" /><span><strong>Privacy</strong><span className="t-caption">This phone, sign-out, and caches</span></span></a>
    </section>
  );
}

function MoreGlyph({ id }: { id: string }) {
  const props = { size: 22, strokeWidth: 1.75, "aria-hidden": true as const };
  if (id === "ripeness") return <Grape {...props} />;
  if (id === "phenology") return <Sprout {...props} />;
  if (id === "harvest") return <Wheat {...props} />;
  if (id === "logbook") return <ClipboardList {...props} />;
  if (id === "sprays") return <SprayCan {...props} />;
  if (id === "soil") return <Shovel {...props} />;
  if (id === "info") return <Info {...props} />;
  if (id === "varietals") return <Cherry {...props} />;
  if (id === "expand") return <Expand {...props} />;
  if (id === "report") return <FileText {...props} />;
  if (id === "pending") return <CloudUpload {...props} />;
  if (id === "history") return <History {...props} />;
  if (id === "trash") return <Trash2 {...props} />;
  if (id === "settings") return <Settings {...props} />;
  if (id === "export") return <FolderDown {...props} />;
  if (id === "account") return <Users {...props} />;
  return <Layers {...props} />;
}

function TabIcon({ name }: { name: Tab }) {
  const props = { size: 24, strokeWidth: 1.75, "aria-hidden": true as const };
  if (name === "home") return <House {...props} />;
  if (name === "field") return <LayoutGrid {...props} />;
  if (name === "stock") return <Package {...props} />;
  if (name === "apply") return <Droplets {...props} />;
  if (name === "soil") return <Triangle {...props} />;
  return <BarChart3 {...props} />;
}

function HistorySheet({
  fieldId,
  timezone,
  pending,
  rows,
  onOpen,
  onClose,
}: {
  fieldId: string;
  timezone: string;
  pending: string[];
  rows: { op_id: string; actor_name: string; summary: string; created_at: string }[];
  onOpen: () => void;
  onClose: () => void;
}) {
  useEffect(() => { onOpen(); }, [fieldId]);
  const merged: { key: string; summary: string; when: string; who: string; count: number; stamp: number | null }[] = [];
  for (const row of rows) {
    const when = formatWhen(row.created_at, timezone);
    const who = personLabel(row.actor_name, "");
    const summary = row.summary.trim();
    const stamp = historyStamp(row.created_at);
    const last = merged[merged.length - 1];
    if (
      last &&
      last.summary === summary &&
      last.who === who &&
      last.stamp != null &&
      stamp != null &&
      Math.abs(stamp - last.stamp) <= 60_000
    ) {
      last.count += 1;
      continue;
    }
    merged.push({ key: row.op_id, summary, when, who, count: 1, stamp });
  }
  return (
    <Sheet title="History" onClose={onClose} backOnly>
      {pending.length ? <p className="note">On this phone: {pending.join(", ")}</p> : null}
      {merged.length === 0 ? (
        <div className="empty">
          <h3>No history yet</h3>
          <p>Changes show here after they sync.</p>
        </div>
      ) : (
        <ul className="plain">
          {merged.map((row) => (
            <li key={row.key} className="rowcard">
              <strong>{row.count > 1 ? `${row.summary} x${row.count}` : row.summary}</strong>
              <span className="t-caption">{row.when} · {row.who}</span>
            </li>
          ))}
        </ul>
      )}
    </Sheet>
  );
}

function historyStamp(iso: string): number | null {
  const trimmed = iso.trim();
  if (!/\d{4}-\d{2}-\d{2}/.test(trimmed)) return null;
  let normalized = trimmed.includes("T") ? trimmed : trimmed.replace(" ", "T");
  normalized = normalized.replace(/([+-]\d{2})(\d{2})$/, "$1:$2").replace(/([+-]\d{2})$/, "$1:00");
  const date = new Date(normalized);
  return Number.isNaN(date.getTime()) ? null : date.getTime();
}

function personLabel(name: string, email: string): string {
  const clean = (name ?? "").trim();
  const badName = !clean || /^grok user$/i.test(clean) || /^[0-9a-f-]{16,}$/i.test(clean) || isHiddenMail(clean);
  if (!badName) return clean;
  const mail = (email ?? "").trim();
  if (mail && !isHiddenMail(mail) && mail.includes("@")) return mail;
  return "Invited person";
}

function isHiddenMail(mail: string): boolean {
  return /@viewer\.grok\.invalid$/i.test(mail) || /^[0-9a-f-]{8,}@/i.test(mail);
}

function download(name: string, body: string, type: string) {
  const blob = new Blob([body], { type });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  URL.revokeObjectURL(url);
}
