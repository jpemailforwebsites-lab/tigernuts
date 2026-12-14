/**
 * Plan-owned evidence. A jar records texture only.
 * It does not change a nutrient budget by itself.
 * The rows are still read from this phone. A signed-in editor copies them up.
 */
import { classifyUSDA } from "./soil-texture.ts";
import { noteDeviceWrite } from "./device-queue.ts";
import { tx } from "../../i18n/runtime.ts";


/** Readers still use this device key. A signed-in editor also copies each row up. */
const KEY = "fv.plan.evidence.v1";

export type LabResult = {
  nutrient: string;
  value: string;
  unit: string;
  /** Set on a soil row when the grower picks a method. Older rows omit it and use the report method. */
  method?: string;
};

export type LabReport = {
  id: string;
  fieldId: string;
  scopeId: string;
  kind: "soil" | "tissue";
  tissue: "petiole" | "blade" | "";
  /** Blank when the report does not name bloom or veraison. Older rows omit it. */
  timing?: "bloom" | "veraison" | "";
  date: string;
  lab: string;
  method: string;
  depth: string;
  fileName: string;
  fileData: string;
  /** True when the file lives on the server and not in this copy. */
  hasFile?: boolean;
  results: LabResult[];
  savedAt: string;
};

/** Entered lab name, or "Lab report {year}" when the name was left blank. */
export function reportTitle(report: { lab?: string; date?: string }): string {
  const name = report.lab?.trim() ?? "";
  if (name) return name;
  const year = (report.date ?? "").slice(0, 4);
  return /^\d{4}$/.test(year) ? `Lab report ${year}` : "Lab report";
}

export type JarDraft = {
  fieldId: string;
  scopeId: string;
  unit: "%" | "cm" | "in" | "mm";
  sand: string;
  silt: string;
  clay: string;
  note: string;
  started: string;
  clear: boolean;
  status: "waiting" | "saved";
  texture?: string;
  sandPct?: number;
  siltPct?: number;
  clayPct?: number;
  savedAt?: string;
};

type Book = { reports: LabReport[]; jars: JarDraft[] };

function empty(): Book {
  return { reports: [], jars: [] };
}

function read(): Book {
  if (typeof localStorage === "undefined") return empty();
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || "null") as Book | null;
    if (!raw || !Array.isArray(raw.reports) || !Array.isArray(raw.jars)) return empty();
    return raw;
  } catch {
    return empty();
  }
}

function write(book: Book) {
  if (typeof localStorage === "undefined") return;
  localStorage.setItem(KEY, JSON.stringify(book));
  noteDeviceWrite();
  if (typeof window !== "undefined") window.dispatchEvent(new Event("fv-plan-evidence"));
}

export function reportsFor(fieldId: string, scopeId: string): LabReport[] {
  return read().reports.filter((row) => row.fieldId === fieldId && (scopeId === "field" || row.scopeId === scopeId || row.scopeId === "field"));
}

export function allReports(): LabReport[] {
  return read().reports.slice();
}

export function saveReport(report: LabReport) {
  const book = read();
  book.reports = [report, ...book.reports.filter((row) => row.id !== report.id)];
  write(book);
}

/** Removes one saved lab report. Jars and every other store stay. False when the id is not there. */
export function deleteReport(id: string): boolean {
  const text = id.trim();
  if (!text) return false;
  const book = read();
  if (!book.reports.some((row) => row.id === text)) return false;
  write({ ...book, reports: book.reports.filter((row) => row.id !== text) });
  return true;
}

export function listenEvidence(onChange: () => void): () => void {
  if (typeof window === "undefined") return () => undefined;
  window.addEventListener("fv-plan-evidence", onChange);
  return () => window.removeEventListener("fv-plan-evidence", onChange);
}

export function jarDraft(fieldId: string, scopeId: string): JarDraft | null {
  return read().jars.find((row) => row.fieldId === fieldId && row.scopeId === scopeId) ?? null;
}

export function saveJarDraft(draft: JarDraft) {
  const book = read();
  book.jars = [draft, ...book.jars.filter((row) => !(row.fieldId === draft.fieldId && row.scopeId === draft.scopeId))];
  write(book);
}

/** Removes the jar for this field and scope. Returns the same record, or null when there was none. */
export function deleteJarDraft(fieldId: string, scopeId: string): JarDraft | null {
  const book = read();
  const draft = book.jars.find((row) => row.fieldId === fieldId && row.scopeId === scopeId) ?? null;
  if (!draft) return null;
  write({ ...book, jars: book.jars.filter((row) => !(row.fieldId === fieldId && row.scopeId === scopeId)) });
  return draft;
}

export function layerPercents(sand: string, silt: string, clay: string): { ok: true; sand: number; silt: number; clay: number; texture: string } | { ok: false; reason: string } {
  const values = [sand, silt, clay].map((item) => Number(item));
  if (values.some((item) => !Number.isFinite(item) || item < 0)) return { ok: false, reason: tx("Each layer needs a number that is zero or more.") };
  const total = values[0] + values[1] + values[2];
  if (!(total > 0)) return { ok: false, reason: tx("The layers need a total above zero.") };
  const pct = values.map((item) => (item / total) * 100);
  const texture = classifyUSDA(pct[0], pct[1], pct[2]);
  if (!texture || texture === "Unknown") return { ok: false, reason: tx("Those thicknesses do not land in a USDA class.") };
  return { ok: true, sand: pct[0], silt: pct[1], clay: pct[2], texture };
}

/** The jar record a finished entry writes. One record per field and scope. Status is saved. */
export function jarTextureRecord(input: {
  fieldId: string;
  scopeId: string;
  unit: JarDraft["unit"];
  sand: string;
  silt: string;
  clay: string;
  note: string;
  today: string;
}): { ok: true; draft: JarDraft } | { ok: false; reason: string } {
  const parsed = layerPercents(input.sand, input.silt, input.clay);
  if (!parsed.ok) return parsed;
  return {
    ok: true,
    draft: {
      fieldId: input.fieldId,
      scopeId: input.scopeId,
      unit: input.unit,
      sand: input.sand,
      silt: input.silt,
      clay: input.clay,
      note: input.note,
      started: input.today,
      clear: true,
      status: "saved",
      texture: parsed.texture,
      sandPct: parsed.sand,
      siltPct: parsed.silt,
      clayPct: parsed.clay,
      savedAt: input.today,
    },
  };
}
